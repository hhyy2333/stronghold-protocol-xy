// server/match/match/phases.js — Match methods: the round flow up to the prep — INFO_CHECK, the strategy draft
// (BAND_DRAFT: one countdown of BAND_TURN_SECONDS per turn, the highlighted strategy on a timeout, skips, and the
// duplicate switch — 多人可选同一个策略 unless data/config.json bandDraft.duplicatesAllowed says otherwise; see
// Match.bandTaken), BATTLE_CHECK and ROUND_START (the round's enemies — a normal wave or the boss pairing — planned
// before the players' round start).
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { PHASE, ERR } from '../../../shared/constants.js';
import { msg } from '../../../shared/i18n.js';
import { buildNormalWave, buildBossWave, withExtraBoss } from '../waves.js';
import { protocolLevelExtraBossAt } from '../../../shared/protocolLevels.js';
import { pairPlayers } from '../finalAssault.js';
import { createRng, deriveSeed } from '../../sim/rng.js';
import { botPickBand } from '../bot.js';
import { OK, fail, DELAYS, BAND_TURN_SECONDS } from './common.js';
// 选择自编（规程）：校验 / 缺省 / 机器人排序都在 shared/diyBring.js，两端共读。
import { checkDiyBring, defaultDiyBring, botPickDiy } from '../../../shared/diyBring.js';
import { diySlot, diySlotIds } from '../../../shared/diy.js';

/**
 * The seed salt of a boss round's pairing draw: the Final Assault's 'boss-pairs' (unchanged since 0.2.5), the Hidden
 * Core a stream of its own, 'boss-pairs:<round>' — it draws its pairs anew (GitHub #845 / upstream Forge 0.3.2 §37.27,
 * superseding the 「kept partners」 reading of §32.12).
 */
export function bossPairSalt(gd, round) {
  return round === gd.hiddenRound && round !== gd.bossRound ? 'boss-pairs:' + round : 'boss-pairs';
}

/**
 * 「试玩时直接发到手上」—— 哪些干员要在第一回合进手牌（业主 2026-10-08 提的开关）。
 *
 * 为什么只在试玩里生效：工坊干员的正规来路是**商店**（0.5.0 起「不白送」），直接把牌塞进手里会让正式对局的
 * 规则变形。作者真正要的是「试玩时立刻拿它开一局」，所以这里读的是编辑器
 * spawn 出来的那个一次性服务器进程的环境变量（`SP_PLAYTEST=1`，editor/playtest.mjs 设的）：
 * **正式服务器一个都不发** —— 即使装了一个声明了这个开关的包，`SP_PLAYTEST` 也不是 `1`。
 *
 * 名单是**两个来源的并集**：
 *   ① 记录里自带 `directToHand: true` 的（非覆盖的工坊件；今天的写法，向后兼容，一个字都没改）；
 *   ② `pack.json.playtest.directToHand` 声明的（覆盖模式靠这条 —— 覆盖时记录必须与官方同形，
 *      `directToHand` 那个键写不进去，见 editor/server.mjs 的 `stripEditorOnlyKeys`）。
 * ②由编辑器在 `/api/playtest/start` 算出来，经 `SP_DIRECT_TO_HAND=<逗号分隔 id>` 交给子进程（与 `SP_STAGE` 同一条路）。
 *
 * 名单里一个 `visibleChess` 里没有的 id 只是**不出现在结果里**，不抛错：那是声明侧该拦的事
 * （`PLAYTEST_UNKNOWN_CHESS`），引擎不该为了一个坏 id 把一局打不开。
 *
 * 取牌走 `PlayerState.poolOf` —— 唯一分派点（design-level A, docs/PS100-MIGRATION.md §10-A）：`≤ MAX_SEATS` 时它就是共享池
 * （同一个 `m.pool` 对象），座位变体打开时是本玩家自己的池。两种情况下「池里那一份」都是真的被拿走的 —— 与开局礼包不同，
 * 这里不会凭空多出一份拷贝。
 * @param {object} gd 这一局的 GameData
 * @param {Record<string, string|undefined>} [env] 默认 `process.env`（单测直接喂一个假环境）
 * @returns {string[]} 可见、非精锐、且被两个来源之一点名的干员 id
 */
export function directToHandIds(gd, env = process.env) {
  if (String((env && env.SP_PLAYTEST) || '') !== '1') return [];
  const fromEnv = new Set(
    String((env && env.SP_DIRECT_TO_HAND) || '').split(',').map((s) => s.trim()).filter(Boolean),
  );
  return ((gd && gd.visibleChess) || []).filter((id) => {
    const rec = gd.chess(id);
    if (!rec || rec.isGolden) return false;
    return rec.directToHand === true || fromEnv.has(id);
  });
}

export class MatchPhases {
  enterInfoCheck() {
    this.phase = PHASE.INFO_CHECK;
    for (const ps of this.order) if (ps.botControlled) ps.infoReady = true;
    // solo: no time limit (the player confirms); co-op: the official 25 s guard
    this.setDeadline(this.soloUntimed ? 0 : this.gd.timer('infoCheck'), () => this.enterBandDraft());
    this.markPublic();
    for (const ps of this.order) this.markPrivate(ps);
    this.flush(true);
    this.maybeEndInfo();
  }

  maybeEndInfo() {
    if (this.phase !== PHASE.INFO_CHECK || this._infoAdvanceTimer) return;
    if (this.order.every((p) => p.isBot || p.left || p.infoReady)) {
      this.setDeadline(0);
      this._infoAdvanceTimer = this.later(0, () => {
        this._infoAdvanceTimer = null;
        if (this.phase === PHASE.INFO_CHECK) this.enterBandDraft();
      });
    }
  }

  /**
   * The strategy draft (user playtest #4 item 4): ONE countdown — every turn has the same clock, BAND_TURN_SECONDS, and
   * m.public.deadline is the current turn's end (= draft.turnDeadline; the step header and the turn indicator show the
   * same number). No separate step cap: the turns bound the step (≤ (seats + skips) × turn). AI seats pick at once. A
   * turn that runs out takes the strategy the player has highlighted (g.bandFocus) while it is free, else the default
   * (timeoutBand). Solo, and any single-human match (soloUntimed): untimed. Solo also keeps seat order and has no skip.
   */
  enterBandDraft() {
    if (this.phase !== PHASE.INFO_CHECK) return;
    this.phase = PHASE.BAND_DRAFT;
    let order = this.order.map((p) => p.playerId);
    if (!this.isSolo) this.rngDraft.shuffle(order);
    order = this.humansFirst(order);
    const skips = this.isSolo ? 0 : this.gd.bandDraft.skipsPerPlayer;
    const untimed = this.soloUntimed;
    this.draft = {
      order, idx: 0, picks: {}, skipsLeft: Object.fromEntries(order.map((pid) => [pid, skips])), untimed, turnDeadline: 0,
      /** playerId → the strategy highlighted in the draft screen (g.bandFocus) */
      focus: new Map(),
    };
    this.setDeadline(0);
    this.startDraftTurn();
    this.markPublic();
  }

  /**
   * The co-op room option 「AI 队友最后选择」 (this.aiPicksLast, GitHub #338): every human seat before every AI seat, each
   * group in the order the draft drew (a stable partition applied AFTER the shuffle — no extra random draw: the order
   * with the option off is unchanged, and with it on every random stream stands where it would without it; only the
   * picks made in the new order can differ). A human is any seat that is not an AI seat (room.addBot): under AI 托管,
   * disconnected or departed it still counts as a human. Used by the strategy draft and the 机变 draft
   * (MatchSpDraft.enterSpDraft).
   * @param {string[]} order playerIds in drawn order
   * @returns {string[]}
   */
  humansFirst(order) {
    if (!this.aiPicksLast) return order;
    const bot = (pid) => !!this.players.get(pid)?.isBot;
    return [...order.filter((pid) => !bot(pid)), ...order.filter(bot)];
  }

  draftTurn() {
    const d = this.draft;
    if (!d) return null;
    return d.order[d.idx] ?? null;
  }

  /** Real ms of one strategy-draft turn (BAND_TURN_SECONDS × timerScale). */
  bandTurnMs() { return this.scaled(BAND_TURN_SECONDS * 1000); }

  startDraftTurn() {
    const d = this.draft;
    this.cancel(this._turnTimer);
    this._turnTimer = null;
    while (d.idx < d.order.length && d.picks[d.order[d.idx]]) d.idx++; // loop-cap: draft order
    if (d.idx >= d.order.length) {
      d.turnDeadline = 0;
      this.deadline = 0;
      this.later(0, () => this.finishBandDraft(false));
      return;
    }
    const token = ++this._turnToken;
    if (!d.untimed) {
      const ms = this.bandTurnMs();
      d.turnDeadline = this.sched.now() + ms;
      // the step's countdown IS the turn's (one number everywhere)
      this.deadline = d.turnDeadline;
      this._turnTimer = this.later(ms, () => {
        if (this.phase !== PHASE.BAND_DRAFT || token !== this._turnToken) return;
        const pid = this.draftTurn();
        if (pid) this._applyBand(this.players.get(pid), this.timeoutBand(pid));
      });
    } else {
      d.turnDeadline = 0;
      this.deadline = 0;
    }
    const cur = this.players.get(this.draftTurn());
    if (cur && cur.botControlled) this.scheduleBandBot();
    this.markPublic();
  }

  /** An AI seat's (or an AI 托管 seat's) turn: it picks at once (user playtest #4 item 4 — nobody waits on the AI). */
  scheduleBandBot() {
    const token = this._turnToken;
    this.later(0, () => {
      if (this.phase !== PHASE.BAND_DRAFT || token !== this._turnToken) return;
      const ps = this.players.get(this.draftTurn());
      if (!ps || !ps.botControlled) return;
      // The loop below is DAY-ONE code, kept verbatim (the contract: the switch may not move the old path by a byte).
      // It reads bandTaken, the draft's one duplicate gate — so with the switch OFF it still re-draws, else takes the
      // first free strategy (队友已选), while with it ON (the default, bandDraft.duplicatesAllowed) that gate is always
      // false and the whole thing collapses to exactly one botPickBand call.
      let id = botPickBand(this, ps);
      for (let k = 0; k < 8 && this.bandTaken(id, ps.playerId); k++) id = botPickBand(this, ps);
      if (this.bandTaken(id, ps.playerId)) id = this.gd.bandIds().find((b) => !this.bandTaken(b, ps.playerId)) || id;
      this._applyBand(ps, id, { dedupe: true });
    });
  }

  /**
   * Whether `bandId` was already picked by another player of this draft — the draft's ONE duplicate gate.
   *
   * 多人可选同一个策略 is the official rule and the data's default (data/config.json bandDraft.duplicatesAllowed, read
   * through shared/bandDraft.js): with the switch ON this is always false, so two seats may take the same strategy.
   * With it OFF the old 「队友已选」 rule stands verbatim (research 09 §5): a teammate's pick cannot be chosen again, and
   * the automatic assignments — a turn that runs out and a departing seat — obey it too (timeoutBand / defaultBand).
   * @param {string} bandId
   * @param {string} playerId
   * @returns {boolean}
   */
  bandTaken(bandId, playerId) {
    if (this.gd.bandDraft.duplicatesAllowed) return false;
    const picks = this.draft?.picks || {};
    for (const [pid, id] of Object.entries(picks)) if (pid !== playerId && id === bandId) return true;
    return false;
  }

  /**
   * The strategy an automatic assignment gives `playerId` (a departing seat; a timed-out turn without a usable
   * highlight, timeoutBand) — the DAY-ONE rule, unedited, reading bandTaken.
   *
   * With duplicates allowed (the default, bandDraft.duplicatesAllowed) that gate is always false, so this returns the
   * official default 「华法琳」 (bandDraft.timeoutBandId) outright: a teammate holding it changes nothing and there is no
   * hunt for a free strategy. With the switch OFF it is the default while no teammate holds it, else the first strategy
   * of the mode (sortId order, gd.bandIds) that nobody else picked — never a duplicate (队友已选; the client shows the
   * same choice: public/js/screens/bandDraft.js timeoutBand). Solo drafts have no teammates, so it is the default anyway.
   * @param {string} playerId
   */
  defaultBand(playerId) {
    const def = this.gd.bandDraft.timeoutBandId;
    if (!this.bandTaken(def, playerId)) return def;
    return this.gd.bandIds().find((b) => !this.bandTaken(b, playerId)) || def;
  }

  /**
   * What a turn that runs out assigns (user playtest #4 item 4): the strategy the player has highlighted in the draft
   * screen (g.bandFocus — the detail pane's band, the one 确认选择 would take) while it is allowed and — only with the
   * duplicate switch OFF — no teammate holds it, else defaultBand. With duplicates allowed (the default) bandTaken is
   * always false, so a highlight stays assignable even when a teammate picked the same strategy.
   * @param {string} playerId
   */
  timeoutBand(playerId) {
    const f = this.draft && this.draft.focus instanceof Map ? this.draft.focus.get(playerId) : null;
    if (typeof f === 'string' && this.gd.bandAllowed(f) && !this.bandTaken(f, playerId)) return f;
    return this.defaultBand(playerId);
  }

  /**
   * g.bandFocus { bandId? }: the strategy the player highlights in the draft screen (any time before its pick; also
   * while waiting for its turn). A missing / null bandId clears it. Only a timed-out turn reads it (timeoutBand).
   */
  bandFocus(ps, bandId) {
    if (this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    const d = this.draft;
    if (d.picks[ps.playerId]) return fail(ERR.ALREADY);
    if (!(d.focus instanceof Map)) d.focus = new Map();
    if (bandId == null) { d.focus.delete(ps.playerId); return OK; }
    if (typeof bandId !== 'string' || !this.gd.bandAllowed(bandId)) return fail(ERR.BAD_TARGET);
    d.focus.set(ps.playerId, bandId);
    return OK;
  }

  pickBand(ps, bandId) {
    if (this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    if (this.draft.picks[ps.playerId]) return fail(ERR.ALREADY);
    if (this.draftTurn() !== ps.playerId) return fail(ERR.NOT_YOUR_TURN);
    if (typeof bandId !== 'string' || !this.gd.bandAllowed(bandId)) return fail(ERR.BAD_TARGET);
    // Only with the duplicate switch OFF (bandDraft.duplicatesAllowed false): 队友已选. Allowed (the default) ⇒ bandTaken
    // is always false, so two seats take the same strategy.
    if (this.bandTaken(bandId, ps.playerId)) return fail(ERR.BAD_TARGET, '队友已选'); // i18n-ignore: developer detail (players see ERR_TEXT)
    this._applyBand(ps, bandId);
    return OK;
  }

  /**
   * Seat `playerId` on `bandId` (its LP follows the strategy, gd.startLp). `dedupe` is the AI seat's own fallback
   * (scheduleBandBot): it re-checks the pick against bandTaken and takes the first free strategy instead. That gate is
   * the duplicate switch's single door, so with duplicates allowed (the default) it never fires.
   */
  _applyBand(ps, bandId, { dedupe = false } = {}) {
    const d = this.draft;
    if (!d || !ps || d.picks[ps.playerId]) return;
    let id = this.gd.bandAllowed(bandId) ? bandId : this.defaultBand(ps.playerId);
    if (dedupe && this.bandTaken(id, ps.playerId)) id = this.gd.bandIds().find((b) => !this.bandTaken(b, ps.playerId)) || id;
    d.picks[ps.playerId] = id;
    ps.bandId = id;
    ps.lp = this.gd.startLp(id);
    this.markPrivate(ps);
    this.markPublic();
    this.startDraftTurn();
  }

  skipBand(ps) {
    if (this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    const d = this.draft;
    if (this.isSolo) return fail(ERR.WRONG_PHASE, 'no skip in solo');
    if (d.picks[ps.playerId]) return fail(ERR.ALREADY);
    if (this.draftTurn() !== ps.playerId) return fail(ERR.NOT_YOUR_TURN);
    if (!(d.skipsLeft[ps.playerId] > 0)) return fail(ERR.ALREADY, 'no skip left');
    if (d.order.length - d.idx <= 1) return fail(ERR.BAD_TARGET, 'nobody to pass to');
    d.skipsLeft[ps.playerId]--;
    d.order.splice(d.idx, 1);
    // the skipper goes to the end; with 「AI 队友最后选择」 to the end of the humans still to pick — behind them, ahead of
    // the AI seats — and to the very end only when no other human is left to pass to [ASSUMED: the option's intent,
    // humans before AI, kept through a skip; no source, a remake option]
    let at = d.order.length;
    if (this.aiPicksLast) {
      for (let j = d.order.length - 1; j >= d.idx; j--) {
        if (!this.players.get(d.order[j])?.isBot) { at = j + 1; break; }
      }
    }
    d.order.splice(at, 0, ps.playerId);
    this.startDraftTurn();
    return OK;
  }

  finishBandDraft(timeout) {
    if (this.phase !== PHASE.BAND_DRAFT) return;
    this.cancel(this._turnTimer);
    this._turnTimer = null;
    for (const ps of this.order) {
      if (!this.draft.picks[ps.playerId]) {
        // one after another in seat order, so each default sees the ones assigned before it — with the duplicate switch
        // OFF that is what keeps the leftovers distinct (队友已选); allowed (the default) every leftover takes the default
        const id = this.defaultBand(ps.playerId);
        this.draft.picks[ps.playerId] = id;
        ps.bandId = id;
        ps.lp = this.gd.startLp(id);
      }
      this.markPrivate(ps);
    }
    void timeout;
    // 选择自编：规程有这一步（diyBringLimits），盟约的四个版本直接进协议启动。
    if (this.gd.diyBringLimits) this.enterCustomCheck();
    else this.enterBattleCheck();
  }

  /** 本局被关掉的盟约（抽到的禁 + 模式的静态名单）—— 灰卡与库存共用这一个集合。 */
  _diyOff() { return new Set([...this.disabledBonds, ...this.staticInactiveBonds]); }

  /** 这名玩家当前名册里「盟约本局被禁」的槽位 id（选择自编里要灰掉的那几张卡）。 */
  _diyBannedSlots(ps) {
    const off = this._diyOff();
    const banned = [];
    for (const slotId of Object.keys(ps?.diy || {})) {
      const rec = ps._diyRecords.get(slotId);
      if (rec && this.gd.bondsExclude(rec, off)) banned.push(slotId);
    }
    return banned;
  }

  /**
   * 一个座位没自己选时带什么：机器人按活跃盟约数排序，其它人按数据顺序取每阶前 N 个 [ASSUMED]。
   * 空名册的机器人在这里先现造一份（PlayerState.synthesizeBotRoster）。
   * @param {any} ps
   * @returns {string[]}
   */
  _diyChoice(ps) {
    const limits = this.gd.diyBringLimits;
    const off = this._diyOff();
    if (ps.isBot && Object.keys(ps.diy || {}).length === 0) ps.synthesizeBotRoster(off, limits);
    const data = this.gd.raw;
    const tierOf = (id) => diySlot(id, data)?.tier ?? null;
    const order = diySlotIds(data);
    const ctx = { roster: ps.diy || {}, banned: this._diyBannedSlots(ps), limits, tierOf };
    if (ps.isBot) {
      return botPickDiy(order, {
        ...ctx,
        rank: (id) => {
          const rec = ps._diyRecords.get(id);
          const bonds = Array.isArray(rec?.bonds) ? rec.bonds : [];
          return { count: bonds.filter((b) => !off.has(b)).length, charId: ps.diy[id]?.charId || '' };
        },
      });
    }
    return defaultDiyBring(order, ctx);
  }

  /** 落地一次带入确认：写进 PlayerState，并按新集合重算这一局该玩家的自选库存。 */
  _applyDiyBring(ps, slots) {
    if (!ps || ps.diyBring != null) return;
    ps.diyBring = Object.freeze([...slots]);
    const built = ps.buildDiyStock(this._diyOff());
    ps.diyStock = built.stock;
    ps.diyBanned = built.banned;
    this.markPrivate(ps);
  }

  /**
   * 选择自编（CUSTOM_CHECK）。托管座位立刻确认。
   * [ASSUMED] 单人与「只有一个真人」的对局不计时（与其它决策步骤同一条）；两人以上真人时用 enterSteps 的秒数（规程 30）。
   */
  enterCustomCheck() {
    if (!this.gd.diyBringLimits) { this.enterBattleCheck(); return; }
    this.phase = PHASE.CUSTOM_CHECK;
    for (const ps of this.order) {
      if (ps.botControlled) this._applyDiyBring(ps, this._diyChoice(ps));
    }
    this.setDeadline(this.soloUntimed ? 0 : this.gd.customCheckSeconds(), () => this.finishCustomCheck(true));
    this.markPublic();
    for (const ps of this.order) this.markPrivate(ps);
    this.flush(true);
    this.maybeEndCustom();
  }

  /**
   * g.diyBring { slots }：确认本局带哪些槽位。任何非法的一项都整份拒绝。空数组 = 禁用自选。
   * @param {any} ps @param {string[]} slots
   */
  confirmDiyBring(ps, slots) {
    if (this.phase !== PHASE.CUSTOM_CHECK || !this.gd.diyBringLimits) return fail(ERR.WRONG_PHASE);
    if (!ps || ps.left || ps.spectator || !this.players.has(ps.playerId)) return fail(ERR.NOT_IN_ROOM);
    if (ps.diyBring != null) return fail(ERR.ALREADY);
    const data = this.gd.raw;
    const res = checkDiyBring(slots, {
      roster: ps.diy || {},
      banned: this._diyBannedSlots(ps),
      limits: this.gd.diyBringLimits,
      tierOf: (id) => diySlot(id, data)?.tier ?? null,
    });
    if (!res.ok) return fail(res.error === 'BAD_MSG' ? ERR.BAD_MSG : ERR.BAD_TARGET, res.detail);
    this._applyDiyBring(ps, res.slots);
    this.markPublic();
    this.maybeEndCustom();
    return OK;
  }

  /** 全员都确认（或已离开）就前进。 */
  maybeEndCustom() {
    if (this.phase !== PHASE.CUSTOM_CHECK || this._diyAdvanceTimer) return;
    if (!this.order.every((p) => p.diyBring != null || p.left)) return;
    this.setDeadline(0);
    this._diyAdvanceTimer = this.later(0, () => {
      this._diyAdvanceTimer = null;
      if (this.phase === PHASE.CUSTOM_CHECK) this.finishCustomCheck(false);
    });
  }

  /** 超时 / 全员确认：没确认的走缺省，然后进协议启动。 */
  finishCustomCheck(timeout) {
    if (this.phase !== PHASE.CUSTOM_CHECK) return;
    this.cancel(this._diyAdvanceTimer);
    this._diyAdvanceTimer = null;
    void timeout;
    for (const ps of this.order) {
      if (ps.diyBring == null) this._applyDiyBring(ps, this._diyChoice(ps));
    }
    this.enterBattleCheck();
  }

  enterBattleCheck() {
    this.phase = PHASE.BATTLE_CHECK;
    this.setDeadline(this.gd.timer('battleCheck'), () => this.startRound(1), { silent: this.soloUntimed });
    this.markPublic();
  }

  startRound(r) {
    this.phase = PHASE.ROUND_START;
    this.round = r;
    // 协议等级 (owner 2026-10-22): 额外敌方协议源石按 1 / 3 / 5 回合分散发（业主「额外协议源石分散给，在1，3，5回合
    // 给额外的」）。在这里而不是开局一次发完，令 L18 的 R1/R3/R5 各拿 1 张；休整期之前敌方就拿到本轮该有的卡。
    this.applyProtocolLevelEnemyHexes(r);
    this.fields = [];
    this.watchers.clear();
    this.unitePlan = null;
    this.uniteResultView = null;
    this.sp = null;
    this.wave = null;
    this.bossWaves = null;
    const alive = this.alivePlayers();
    // the round's enemies (shared composition, generated now so the prep preview is exact). Planned BEFORE the players'
    // round start: its recompute() checks the board on the field the player deploys on this round (deployFieldOf reads
    // the boss pairing), so R14 → R15 never re-checks a boss-field board against the normal field (user playtest #5
    // item 7). rngWaves is used only here, so the order leaves every random stream unchanged.
    // 第16回合「木桩演练」: the owner's report 2026-10-30「16回合没有设置成boss回合，导致地图有问题」. It needs the boss
    // DEPLOY FIELD (the players stand on bossL / bossR halves, the dummy stands where a leader would), NOT the boss
    // FIGHT RULES: a real leader round would bring the shared pool (bloodPoint overrides the enemy row's maxHp), the
    // per-hit 限伤 BOSS_HIT_LIMIT 300000 (a hit ≥ 300 k is CANCELLED whole in a kind==='boss' battle — it would silently
    // eat every burst, which is the one thing this round exists to measure) and an end condition that only fires when
    // the pool empties (the 木桩 cannot be emptied at all — 锁血 + a full bar per second since 2026-10-31 ⇒ the round could
    // only end by the overtime LP drain, i.e. as a defeat on
    // the last round). So the round stays a NORMAL combat and only registers into `bossWaves` — see `_planDummyField`.
    // leader field, which is exactly what the round must not be.
    const isBoss = r === this.gd.bossRound || r === this.gd.hiddenRound;
    if (isBoss) {
      this._planBossWaves();
    } else {
      // stageId: a workshop stage may bind its own wave table to a round (shared/waveAuthoring.js; waves.js buildNormalWave)
      this.wave = buildNormalWave(this.gd, this.rngWaves, this.factions, r, this.stageId);
      // N18 R10 的彩蛋首领（业主 2026-10-22「n18难度增加第10回合会出现黑蛇或梅菲斯特」）：**普通回合里额外刷一只**。
      // 只在这一轮、只在这一级有；`null` ⇒ withExtraBoss 原样返回同一个对象，所以 0–17 级逐字节不变。
      // 抽签走种子哈希（protocolLevelExtraBossAt），**不消耗 rngWaves** —— R11–R14 的出怪表因此一动不动。
      const extraBoss = protocolLevelExtraBossAt(this.protocolLevel, r, this.difficulty, this.seed);
      if (extraBoss) this.wave = withExtraBoss(this.gd, this.wave, extraBoss, r);
      // 木桩演练：把这一组玩家登记成「boss 场地布阵」（只有布阵区，没有血池/限伤/加时）
      if (r === this.gd.dummyRound) this._planDummyField();
    }
    for (const ps of alive) ps.startRound(r);
    // 「试玩时直接发到手上」（记录里的 `directToHand`，或 `pack.json.playtest.directToHand`，业主 2026-10-08）：
    // 只有编辑器 spawn 的试玩服务器会发牌（见 directToHandIds）
    if (r === 1) this.grantDirectToHand(alive);
    for (const ps of alive) this.dispatch(ps, 'onRoundStart', { round: r });
    // 管理员2 / 管理员3 (业主 2026-10-25): the players' half — a strategy that pays 协议源石 on named rounds
    // (`hexDraft.js applyBandRoundHexes`). AFTER the round-start dispatch on purpose: a card gained this way is gained
    // at this round's start, so its own 每回合 part first ticks NEXT round — the same rule a draft pick follows.
    // A round with nothing due touches neither the state nor the RNG.
    this.applyBandRoundHexes(r);
    // an eliminated player's pending 信标 gift still goes to its teammate (effects flagged afterElimination; GitHub #86)
    for (const ps of this.order) {
      if (ps.alive) continue;
      try { this.dispatcher.dispatchEliminated(ps, 'onRoundStart', { round: r }); } catch (e) { this.reportError('dispatch onRoundStart (eliminated)', e); }
    }
    // 破财消灾 (业主 2026-10-30「扣1块钱是在下回合开始时扣」): LAST round's 悬赏决策 booked `ps.payoffDue`; it is collected here,
    // after the income of `ps.startRound` / the <每回合开始时> dispatch / 管理员's round hexes, so the 1 资金 comes out of the
    // money that just arrived. Before the prep, so the shop never sees money that is already owed.
    this.settleSpPayoffs(alive);
    for (const ps of alive) ps.recompute();
    this.setDeadline(DELAYS.ROUND_START / 1000, () => this.afterRoundStart(), { silent: this.soloUntimed });
    this.markPublic();
    // eliminated humans and spectator seats scout the board of the player they follow through the round's prep, not
    // their own empty board (community report of 2026-10-06, item 56; MatchWatch._followScout)
    for (const ps of this._viewers()) this._followScout(ps);
  }

  /**
   * @param {Array<object>} players 这一局的人类席位
   */
  grantDirectToHand(players) {
    const ids = directToHandIds(this.gd, process.env);
    if (!ids.length) return;
    for (const ps of players) {
      if (!ps || ps.isBot) continue;
      const got = [];
      for (const id of ids) {
        const slot = ps.hand.findIndex((x) => x == null);
        if (slot < 0) break;
        try {
          const rec = this.gd.chess(id);
          const base = this.gd.baseIdOf(id);
          // 份数走 `PlayerState.poolOf` —— 唯一分派点（design-level A, docs/PS100-MIGRATION.md §10-A）：自选槽走本人 stock、
          // 100 座变体走本玩家自己的池，≤ MAX_SEATS 时它就是 `this.pool` 本身（同一个对象上的同一条语句）。
          // 从共享目录直接 take 会让变体下的目录 `left < cap`，正是变体要消灭的东西。
          const taken = ps.poolOf(base).take(base, rec && rec.isGolden ? this.gd.goldenCopies : 1);
          ps.hand[slot] = ps.newPiece('chess', id, { poolCopies: taken });
          got.push(id);
        } catch (e) {
          this.reportError?.(`directToHand ${id}`, e);
        }
      }
      if (got.length) {
        // 让作者一眼看到「试玩直接发牌」生效了（试玩服务器是编辑器起的，不会有人误解成正式对局）
        this.toast(ps, 'ok', msg('试玩：标了「直接发到手上」的 {0} 名干员已进手牌', { 0: got.length }));
      }
      ps.recompute?.();
      ps.dirty?.();
    }
  }

  /** Stable per-match pairs and their templates, generated before the prep preview / board validation. */
  _planBossWaves() {
    // 木桩演练走自己的分支（见 _planDummyField）：不建血池、不抽首领、只用 this.wave
    if (this.round === this.gd.dummyRound && this.wave) return this._planDummyField();
    const r = this.round;
    const hidden = r === this.gd.hiddenRound && r !== this.gd.bossRound;
    const bossId = hidden ? this.hiddenBossId : this.bossId;
    // Pairing uses an independent seeded draw, consuming no shop, wave, draft or battle randomness. The Hidden Core
    // draws its pairs anew (GitHub #845 / upstream Forge 0.3.2 §37.27, superseding the 「kept partners」 reading): the
    // round's FIRST plan draws from a stream of its own (`boss-pairs:<round>`) and without `previous`, so R15's pairs are
    // not the Final Assault's — the Final Assault's own draw is unchanged (`boss-pairs`, `previous`). Only that first
    // plan: a re-plan after a departure in the same round (platform.js _quit → here, bossPairsRound === r) keeps the
    // intact pairs and re-pairs only the orphan, exactly as the Final Assault does.
    //
    // [DEV] 业主 2026-10-16 (finalAssault.js:63-84): this fork pairs by SEAT and never shuffles — the client's own
    // fallback when m.public.bossPairs is missing (public/js/ui/gameLogic/camera.js prepPair) pairs seat-adjacent seats
    // too, so a random draw would flip a player's half and look like 「boss 波摆人会卡回道中」. Upstream's other half of
    // #845 — 「重新抽左右」, a random side inside each pair — is therefore deliberately NOT ported: the seat decides L/R.
    const fresh = hidden && this.bossPairsRound !== r;
    const groups = pairPlayers(this.alivePlayers(), createRng(deriveSeed(this.seed, bossPairSalt(this.gd, r))), fresh ? null : this.bossPairs);
    this.bossPairs = groups.map(g => g.map(p => p.playerId));
    this.bossPairsRound = r;
    this.bossWaves = groups.map((g) => ({
      players: g.map((p) => p.playerId),
      wave: buildBossWave(this.gd, this.rngWaves, this.factions, r, { bossId, solo: this.isSolo || g.length === 1 }, this.stageId),
    }));
  }


  /**
   * 第16回合「木桩演练」的「boss 场地」：只把这一组玩家登记进 `bossWaves`，让 `deployFieldOf` 给出 bossL / bossR、
   * `m.public` 给出配对与预览，而这一场本身仍是 PHASE.COMBAT 的普通作战（敌人来自 `this.wave`）。
   *
   * **不**建共享血池（血条会来自 bosses.json 的 bloodPoint、把木桩那 20 亿覆写掉）、**不**跑 BOSS_HIT 限伤
   * （kind === 'boss' 的战场上单发 ≥ 30 万的伤害会被整段取消 —— 那正是这一回合要量到的东西）、**不**开加时扣 LP
   * （否则时间一到就判负，而这是最后一回合）。业主 2026-10-30「16回合没有设置成boss回合，导致地图有问题」要的
   * 只是地图与布阵区。
   */
  _planDummyField() {
    // 配对与首领回合同一个独立随机流，不消耗商店 / 出怪 / 抽卡的随机数。
    const groups = pairPlayers(this.alivePlayers(), createRng(deriveSeed(this.seed, 'boss-pairs')), this.bossPairs);
    this.bossPairs = groups.map((g) => g.map((p) => p.playerId));
    // 每一组用的都是同一份 this.wave：木桩只有一只，两个半场看到的是同一只。
    this.bossWaves = groups.map((g) => ({ players: g.map((p) => p.playerId), wave: this.wave }));
  }
  afterRoundStart() {
    // 协议源石 (Hextech) first (DESIGN §29): the draws of data/hextech.json format.rounds (1 / 3 / 6 / 11) happen before the
    // prep phase, so the round's enemy hex is already known when the players shop for it. enterHexDraft continues the
    // round itself (afterHexDraft → 机变 or prep) even when it has no pool to offer, so a data set whose hexes are empty
    // still reaches that round's 机变 — skipping straight to prep here would silently swallow it.
    //
    // 测试场 (opts.test, the owner's request of 2026-10-11): the draft never runs — the tester picks their 协议源石 from
    // the test panel instead (MatchTestField) — but the round still has to reach a same-round 机变, exactly as the
    // empty-pool path above does. So the branch falls through to the 机变 / prep choice rather than skipping the draft's
    // own continuation: `afterHexDraft` without a draft is precisely `机变 ? enterSpDraft() : enterPrep()`.
    if (!this.isTestField() && this.gd.hexRounds().includes(this.round)) this.enterHexDraft();
    else if (this.gd.spRounds().includes(this.round)) this.enterSpDraft();
    else this.enterPrep();
  }
}
