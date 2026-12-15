// server/match/match/intents.js — Match methods: the g.* / b.* intent router (_handle: the prep intents go to
// PlayerState, the drafts, watching, the pause and the battle reports to the match), emotes, AI 托管 (setAutoplay,
// kickBot) and g.unitStats (the stats the board's units start their next battle with: a preview battle, started, read
// and dropped).
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { unitStatsEntry } from '../../../shared/protocol.js';
import { PHASE, ERR, EMOTES, EMOTE_COOLDOWN_MS, GEO } from '../../../shared/constants.js';
import { CUSTOM_EMOTES } from '../../../shared/customEmotes.js';
import { deriveSeed } from '../../sim/rng.js';
import { OK, fail } from './common.js';
import { onHumanEmote } from '../botEmotes.js';
// 记录部抑制 (the owner's list of 2026-10-15): the prep-phase LP cost of a deploy. A pure reader — the mutation lives
// in `_moveWithDeployCost` below, which is also where the LP floor and the "did a deploy happen" question live.
import { enemyPrepLpCost } from '../hextech.js';
// 记录部抑制 triggers a toast, so its text goes out as a msgid + params (docs/I18N.md) like every other server text.
// Aliased: the intent methods below take an argument named `msg` (the wire frame), which would shadow the import.
import { msg as wireMsg } from '../../../shared/i18n.js';

export class MatchIntents {
  _handle(ps, msg) {
    switch (msg.t) {
      case 'g.infoReady':
        if (this.phase !== PHASE.INFO_CHECK) return fail(ERR.WRONG_PHASE);
        if ((msg.setupRevision ?? 0) !== this.setupRevision) return fail(ERR.BAD_TARGET, 'setup changed; confirm the current revision');
        if (!ps.infoReady) { ps.infoReady = true; this.markPublic(); this.maybeEndInfo(); }
        return OK;
      case 'g.band': return this.pickBand(ps, msg.bandId);
      // 规程 选择自编：本局带哪些槽位（上限 / 灰名单 / 名册由 confirmDiyBring 复检）
      case 'g.diyBring': return this.confirmDiyBring(ps, msg.slots);
      case 'g.bandSkip': return this.skipBand(ps);
      // the strategy highlighted in the draft screen (what a timed-out turn takes, timeoutBand)
      case 'g.bandFocus': return this.bandFocus(ps, msg.bandId ?? null);
      case 'g.buy': return ps.buy(msg.slot);
      // 策略指令（策略指令）：目标形态由策略自己判，见 server/match/regimenCommands.js
      case 'g.command': return ps.useCommand(msg);
      case 'g.refresh': return ps.refresh();
      case 'g.freeze': return ps.freeze();
      case 'g.levelUp': return ps.levelUp();
      case 'g.sell': return ps.sell(msg.uid);
      // dir: the deploy wheel's facing (DESIGN §3; absent ⇒ PlayerState reads to.dir, then RIGHT)
      case 'g.move': return this._moveWithDeployCost(ps, msg);
      case 'g.equip': return ps.equip(msg.itemUid, msg.targetUid, msg.replaceUid ?? null);
      case 'g.art': return ps.useArt(msg.itemUid, msg.row, msg.col, msg.dir);
      case 'g.destroy': return ps.destroy(msg.uid);
      case 'g.reward': return ps.pickReward(msg.idx);
      // 教鞭 (0.2.2): choiceId present ⇒ the personal 战术特训 offer; absent ⇒ the public draft
      case 'g.choice': return msg.choiceId !== undefined
        ? this.pickPersonalChoice(ps, msg.idx, msg.choiceId)
        : this.pickCard(ps, msg.idx);
      case 'g.hex': return this.pickHex(ps, msg.idx);
      case 'g.hexReroll': return this.rerollHex(ps, msg.idx);
      // 第 6 回合的「舍弃换随机」(业主 2026-10-30「在第6回合玩家可以舍弃1-2个协议源石随机获得相同数量的协议源石」):
      // 休整期里自愿用、每局一次；受理条件与换牌规则都在 hexDraft.js recycleHex（阶段 / 回合 / 未准备 / 未用过 / 拥有）。
      case 'g.hexRecycle': return this.recycleHex(ps, msg.ids);
      // 测试场 (opts.test, the owner's request of 2026-10-11): the test panel's intents — accepted in a test field in
      // ANY phase (the tester changes the field while watching), refused with WRONG_PHASE everywhere else. The two
      // `testEnemyHex*` ones also require a single human seat: the enemy side is match-global state (testField.js).
      case 'g.testFunds': return this.testFunds(ps, msg.amount);
      case 'g.testHex': return this.testHex(ps, msg.hexId);
      case 'g.testHexClear': return this.testHexClear(ps);
      case 'g.testEnemyHex': return this.testEnemyHex(ps, msg.hexId);
      case 'g.testEnemyHexClear': return this.testEnemyHexClear(ps);
      // 测试场 (业主 2026-10-21「测试场可以直接到 boss 战」): jump to the leader round's prep, optionally naming the leader
      case 'g.testBoss': return this.testBoss(ps, msg.bossId);
      // 测试场 买任何干员（业主 2026-10-26「在测试场增加功能可以购买任何干员」）：按阶级价买一名商店这次没摇到的干员，
      // 走与 g.buy 同一条购买路径（testField.js testChess → PlayerState._buyChessSlot）。PREP、未准备时受理。
      case 'g.testChess': return this.testChess(ps, msg.chessId);
      // 休整期自由更换技能 / 模组 (the owner's request of 2026-10-12): a per-operator increment merged into the seat's
      // 配发 — and, for a 自选编队 slot the player filled, an update of that slot's pick (platform.js setPrepLoadout)
      case 'g.loadout': return this.setPrepLoadout(ps.playerId, msg.entries);
      case 'g.ready': return ps.setReady(!!msg.ready);
      case 'g.emote': return this.emote(ps, msg.id);
      // `g.publicFull` — 「我这边状态坏了，重发一份完整的给我」（DESIGN §8.2 增量帧的自愈路径；客户端在增量帧合并
      // 失败、或者待操作的阶段却缺自己的私有视图时发）。**这条 case 以前漏了**：`resendPublic` 写好了却没人调，
      // 于是客户端每次自愈请求都拿到 `BAD_MSG`、服务端一帧也不补 —— 只剩「房间每 32 帧一次全帧」这一条兜底。
      // 业主 2026-10-21 玩家反馈「选悬赏 页面直接没了，只能看着场地发呆」正是这条路径不通的表现。
      case 'g.publicFull': return this.resendPublic(ps.playerId);
      // `g.unequip`（行为开关 `unequip: "allow"`，DESIGN §28.43.1）：把已装备的装备取回手上。`PlayerState.unequip`
      // 早就写好了，**这条 case 也漏了** —— 开关打开的房间点「卸下」只会拿到 `BAD_MSG`。默认档下它照旧回
      // 「equipped items are locked」，与从前一字不差（unimplemented 的开关不该表现成「按钮没反应」）。
      case 'g.unequip': return ps.unequip(msg.itemUid);
      // playerId: the player tapped (a shared field names two) — the watch preference (item 56)
      case 'g.watch': return this.watch(ps, msg.fieldId, msg.playerId ?? null);
      case 'g.autoplay': return this.setAutoplay(ps, !!msg.on);
      case 'g.pause': return this.setPause(ps, !!msg.on);
      // the stats the board's units start their next battle with (the detail card in prep, user playtest #4 item 7)
      case 'g.unitStats': return this.unitStats(ps, msg.seq ?? null);
      case 'g.leave': this.onLeave(ps.playerId); return OK;
      case 'b.progress': return this._onProgress(ps, msg);
      case 'b.result': return this._onResult(ps, msg);
      // the host's answer to a delegated bot layout rehearsal (DESIGN §14): a report, never an error — an unknown,
      // expired or foreign task is ignored (MatchRehearsal._onRehearsalResult)
      case 'b.rehearsalResult': this._onRehearsalResult(ps, msg); return OK;
      default: return fail(ERR.BAD_MSG);
    }
  }

  emote(ps, id) {
    // the official 36 ids and this fork's own 18 (shared/customEmotes.js) — both relayed as m.emote
    if (!EMOTES.includes(id) && !CUSTOM_EMOTES.includes(id)) return fail(ERR.BAD_MSG, 'unknown emote');
    const now = this.sched.now();
    if (now - ps.lastEmoteAt < EMOTE_COOLDOWN_MS) return fail(ERR.RATE);
    ps.lastEmoteAt = now;
    this.broadcast({ t: 'm.emote', playerId: ps.playerId, id });
    // an AI teammate can react to a human's emote (enabled by default: server/match/botEmotes.js, SP_BOT_EMOTES=0 silences it)
    onHumanEmote(this, ps.playerId, id);
    return OK;
  }

  setAutoplay(ps, on) {
    if (ps.autoplay === on) return OK;
    ps.autoplay = on;
    this.markPublic();
    if (on) this.kickBot(ps);
    return OK;
  }

  /** Let the bot act for a (newly) bot-controlled seat in the current phase. */
  kickBot(ps) {
    if (!ps.botControlled || this.ended) return;
    if (this.phase === PHASE.INFO_CHECK && !ps.infoReady) { ps.infoReady = true; this.markPublic(); this.maybeEndInfo(); }
    else if (this.phase === PHASE.BAND_DRAFT && this.draftTurn() === ps.playerId) this.scheduleBandBot();
    // 选择自编：在阶段中途转成托管的座位（AI 接替）像阶段开始时那样立刻确认
    else if (this.phase === PHASE.CUSTOM_CHECK && ps.diyBring == null) { this._applyDiyBring(ps, this._diyChoice(ps)); this.markPublic(); this.maybeEndCustom(); }
    else if (this.phase === PHASE.SP_DRAFT && this.spTurn() === ps.playerId) this.scheduleSpBot();
    else if (this.phase === PHASE.HEX_DRAFT && ps.alive && this.hex && this.hex.picks[ps.playerId] == null) this.scheduleHexBot(ps);
    else if (this.phase === PHASE.PREP && ps.alive && !ps.ready) this.scheduleBotPrep(ps, 0);
  }

  /**
   * g.move, with the enemy side's PREP-phase costs applied (记录部抑制, the owner's list of 2026-10-15).
   *
   * The card is the first enemy hex that acts OUTSIDE a battle: 「每 4 回合，修整期部署干员时减少 1 点策略生命」。
   * The engine had no prep-side hook for an enemy card at all (every previous enemy hex was a wave multiplier or a
   * battle verb), so this wrapper is the seam. It runs the move first and charges only when the move actually LANDED.
   *
   * WHY AFTER, NOT BEFORE: a refused move (illegal tile, board full, bad uid) must not cost LP — charging first would
   * turn a misclick into damage. `OK` is the same sentinel `_handle` returns to the client, so the refusal path is
   * untouched.
   *
   * WHAT COUNTS AS A 部署 (业主 2026-10-15 实测口径「部署扣 1 LP，但移动/重定向/被拒的部署都不扣」; 2026-11-05
   * 「有时候生效有时候不生效」): a **干员** (chess) that was OFF the board (hand / temp) and is ON it after the move.
   * The first implementation asked the board instead — "did a new tile key appear?" — and was wrong in BOTH directions:
   * moving an already-deployed operator to another empty tile adds a key (a 移动 charged), while deploying onto a tile
   * that already holds a piece keeps the key set unchanged (a swap 部署 charged nothing). The piece's own origin answers
   * the question exactly: a board → board reposition, an in-place re-orientation and a withdrawal to the hand all start
   * on the board and cost nothing; a hand / temp → board placement is a 部署 whatever tile it lands on.
   *
   * The kind matters too: the card says 「部署干员」, so a 召唤物 (token) placed from the hand is NOT a charge. Summons
   * are re-placed routinely — moving their owner sends them back to the hand (player/placement.js _liftTokensOf), and
   * the AI lifts and re-places every summon of the board on each arrangement (bot.js liftTokens / placeTokensSteps) —
   * charging those would tax something the card never names. The engine already draws the same line in `deployCount`
   * (player/basics.js: chess only), which is what the deploy cap counts.
   *
   * The LP floor is 1 (the same rule 远见透支 follows): an operator deploy is never lethal, because a player at 0 LP
   * outside SETTLE is an invariant violation (server/match/invariants.js) and elimination is not what the card means.
   * @param {PlayerState} ps @param {{ uid: number, to: object, dir?: string }} msg
   */
  _moveWithDeployCost(ps, msg) {
    // where the piece stands BEFORE the move (hand / temp ⇒ this move deploys it; board ⇒ it is a move / re-orientation)
    const from = ps.find(msg.uid);
    const r = ps.move(msg.uid, msg.to, msg.dir);
    if (!r || r.ok !== true) return r;
    const landed = ps.find(msg.uid);
    const deployed = !!(from && landed && from.piece && from.piece.kind === 'chess'
      && from.area !== 'board' && landed.area === 'board');
    if (!deployed) return r;
    const cost = enemyPrepLpCost(this, this.round);
    if (cost > 0 && ps.lp > 1) {
      ps.lp = Math.max(1, ps.lp - cost);
      ps.dirty();
      // 业主 2026-10-24「记录部抑制触发时给个明显提示」: the charge used to be invisible — the seat's LP just went down
      // between two m.private frames, with no line anywhere on screen. It now gets a toast of the `hex` kind
      // (ui/toasts.js: the loud one, held longer) which also flashes the screen and the LP tower (ui/hexHit.js),
      // and `hex: 'ehex_records'` names the card so a future client can show its own icon. An old client that does not
      // know `kind: 'hex'` falls back to `info` and still reads the text.
      this.toast(ps, 'hex', wireMsg('记录部抑制：部署干员消耗 {n} 点策略生命（剩余 {rest}）', { n: cost, rest: ps.lp }), { hex: 'ehex_records' });
      this.log?.info?.(`[match ${this.roomCode}] 记录部抑制: ${ps.playerId} 部署扣 ${cost} LP (剩 ${ps.lp})`);
    }
    return r;
  }

  /**
   * g.unitStats { seq? } (user playtest #4 item 7: the detail card showed fixed record stats): the stats every unit of
   * the player's board will fight with at the start of its next battle — equipment, bonds and their layers, 特质, the
   * band and 机变 effects — computed exactly by the shared sim. The player's battle input after the onBattleStart meta
   * handlers (`ev.preview: true`, no enemies — those handlers must not change the match for a preview) builds a Battle
   * of the battle's options that is started (initial deployment + battleStart hooks), read and dropped: it is never
   * stepped: deployment skills contribute their initial stats but their timers do not advance. No SP / skill timer is
   * sent, and the real battle gets fresh units. Pushed to the player as `m.unitStats { seq, round, units }`
   * (units: shared/protocol.js unitStatsEntry, board operators and summons by uid); cached per input (a build costs
   * ≈ 0.3–0.7 ms). Prep phases only (ROUND_START, 机变, PREP); a battle's live stats come from the browser's own sim.
   * @param {PlayerState} ps @param {number|null} seq echoed (the client keeps the newest answer)
   */
  unitStats(ps, seq = null) {
    if (!ps.alive) return fail(ERR.ELIMINATED);
    if (this.phase !== PHASE.ROUND_START && this.phase !== PHASE.SP_DRAFT && this.phase !== PHASE.HEX_DRAFT && this.phase !== PHASE.PREP) return fail(ERR.WRONG_PHASE);
    const units = this._unitStatsOf(ps);
    this.sendTo(ps.playerId, { t: 'm.unitStats', seq: Number.isInteger(seq) ? seq : null, round: this.round, units });
    return OK;
  }

  /** The start-of-battle stats of a player's board units (see unitStats); [] when the preview battle cannot be built. */
  _unitStatsOf(ps) {
    const input = ps.battleInput({ side: 'L', colOffset: 0 });
    const ev = { input, kind: 'normal', round: this.round, preview: true };
    this.dispatch(ps, 'onBattleStart', ev);
    const players = [ev.input && typeof ev.input === 'object' ? ev.input : input];
    let key = null;
    try { key = JSON.stringify([this.round, this.stageId, this.battleContent, players]); } catch { key = null; }
    if (!this._unitStatsCache) this._unitStatsCache = new WeakMap(); // PlayerState → { key, units } (the last preview)
    const cached = this._unitStatsCache.get(ps);
    if (key && cached && cached.key === key) return cached.units;
    const units = [];
    // the flags of the battle it previews: a normal round gains IN_BATTLE layers from its start (a <战斗开始时> layer gain
    // raises bond stats at t = 0 there too); the Final Assault / Hidden Core fight without (previewed as a normal field)
    const bossRound = this.round === this.gd.bossRound || this.round === this.gd.hiddenRound;
    const b = this.newBattle({
      seed: deriveSeed(this.seed, `preview:${this.round}:${ps.seat}`), kind: 'normal', modeId: this.modeId, round: this.round,
      stageId: this.stageId, rect: { ...GEO.NORMAL_RECT }, timeLimit: 60, players, spawns: [], routes: this.wave ? this.wave.routes : [],
      sharedBoss: null, flags: { layerGainsEnabled: !bossRound, ...this.gd.dp }, fieldId: `n:${ps.playerId}`, recordEvents: false,
    });
    try {
      if (typeof b.start === 'function') b.start();
      for (const u of Array.isArray(b.allyUnits) ? b.allyUnits : []) {
        if (u && Number.isInteger(u.uid) && (u.kind === 'op' || u.kind === 'token')) units.push(unitStatsEntry(u, u.s));
      }
    } catch (e) { this.reportError('unitStats', e); }
    this._unitStatsCache.set(ps, { key, units });
    return units;
  }
}