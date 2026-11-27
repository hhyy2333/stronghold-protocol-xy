// server/match/match/spDraft.js — Match methods: the 机变 draft (SP_DRAFT: turn order, timers, AI picks, the card applied
// by choices.js applyCard), the personal bounty choice of the Art 教鞭 (offerBountyChoice / pickPersonalChoice /
// autoPickPersonalChoice: held by the player inside PREP — no phase, no timer of its own) and the rolls the meta effects
// ask for — bounties (addBounty), item ids (rollItemId) and choices.json pools (rollPool).
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { PHASE, ERR } from '../../../shared/constants.js';
import { generateDraft, applyCard, bountyBattles, isMultiRoundBounty, bountyCard } from '../choices.js';
import { onPickCard } from '../botEmotes.js';
import { weightedPick } from '../waves.js';
import { botPickCard } from '../bot.js';
import { OK, fail, DELAYS } from './common.js';
import { applyCommandChoice } from '../regimenCommands.js';
import { msg } from '../../../shared/i18n.js';

/** Cards of the personal choice (PRTS 卫戍协议：盟约 下半 §法术 教鞭: "于3个战术特训的悬赏任务中选择一项"). */
const PERSONAL_OFFER_SIZE = 3;

/**
 * 破财消灾 (业主 2026-10-25「悬赏加个可被多人选择的－1块钱选项」): on a 悬赏决策 round an extra option lets a player pay
 * 1 资金 to take NO bounty this round — so no bounty enemies join their next battle.
 *
 * It is NOT one of the drafted cards: those are dealt once and `taken[idx]` makes them unique, while this one must stay
 * available to EVERY player at the table (「可被多人选择」). It therefore rides beside the cards as a fixed pseudo-card
 * with a negative index — `SP_PAYOFF_IDX` — so no card index can collide with it and `taken` never touches it.
 *
 * 业主 2026-10-30「扣1块钱是在下回合开始时扣」/「没钱也能选，下回合从收入里扣」: the pick checks and moves NO money — it books
 * `ps.payoffDue`, and the NEXT round's start collects it (`settleSpPayoffs`) out of the income that just arrived. An empty
 * purse may take it too: the debt is paid by the round that follows, not by the purse the player picked with.
 */
const SP_PAYOFF_IDX = -1;
const SP_PAYOFF_COST = 1;

export class MatchSpDraft {
  enterSpDraft() {
    const alive = this.alivePlayers();
    // 人数一起传进去（业主 2026-10-16）：卡数至少要等于存活人数，否则 7 人以上时排在后面的几位一张都拿不到。
    const draft = generateDraft(this.gd, this.rngDraft, this.round, { stageId: this.stageId, bondAvailable: (bondId) => this.bondLive(bondId), itemAvailable: id => this.itemPool.canGain(id), players: alive.length });
    if (!draft || !alive.length) { this.enterPrep(); return; }
    this.phase = PHASE.SP_DRAFT;
    let order = alive.map((p) => p.playerId);
    if (!this.isSolo) this.rngDraft.shuffle(order);
    // 「AI 队友最后选择」 (GitHub #338): humans before AI seats, after the same shuffle (MatchPhases.humansFirst)
    order = this.humansFirst(order);
    // untimed: solo and any single-human match (soloUntimed); the co-op order / 6 cards stay
    const untimed = this.soloUntimed;
    // 破财消灾 rides beside the cards on a 悬赏决策 round only (业主 2026-10-25), and is never taken
    const payoff = draft.family === 'bounty' ? { idx: SP_PAYOFF_IDX, cost: SP_PAYOFF_COST } : null;
    this.sp = { ...draft, order, idx: 0, picks: {}, taken: {}, untimed, turnDeadline: 0, payoff };
    this.setDeadline(0);
    this.startSpTurn();
    this.markPublic();
  }

  /** The 破财消灾 pseudo-card this draft offers, or null (not a 悬赏 round). */
  spPayoff() {
    return (this.sp && this.sp.payoff) || null;
  }

  spTurn() {
    const s = this.sp;
    if (!s) return null;
    return s.order[s.idx] ?? null;
  }

  spCardAvailable(card) { return !!card && this.sp?.taken[card.idx] == null && (card.kind !== 'item' || this.itemPool.canGain(card.id)); }

  startSpTurn() {
    const s = this.sp;
    this.cancel(this._turnTimer);
    this._turnTimer = null;
    while (s.idx < s.order.length) { // loop-cap: draft order
      const ps = this.players.get(s.order[s.idx]);
      if (ps && ps.alive && s.picks[ps.playerId] == null) break;
      s.idx++;
    }
    const available = s.cards.filter(c => this.spCardAvailable(c)).map(c => c.idx);
    // 破财消灾 keeps the turn alive when every card is already taken: a 悬赏 round whose cards all went to earlier
    // players still offers 「花 1 块跳过」 to the rest, instead of ending the draft early.
    const payoffLeft = !!this.spPayoff() && s.payoff.idx === SP_PAYOFF_IDX;
    if (s.idx >= s.order.length || (!available.length && !payoffLeft)) { this.setDeadline(0); this.later(0, () => this.finishSpDraft()); return; }
    const token = ++this._turnToken;
    if (!s.untimed) {
      const first = s.idx === 0;
      const secs = first ? this.gd.timer('spFirst') : this.gd.timer('spTurn');
      this.setDeadline(secs, () => {
        if (this.phase !== PHASE.SP_DRAFT || token !== this._turnToken) return;
        const ps = this.players.get(this.spTurn());
        if (!ps) return;
        const avail = s.cards.filter(c => this.spCardAvailable(c)).map(c => c.idx);
        if (!avail.length) { this.finishSpDraft(); return; }
        this._applyCard(ps, avail[Math.floor(this.rngDraft() * avail.length)]);
      });
      s.turnDeadline = this.deadline;
    } else {
      this.setDeadline(0);
    }
    const cur = this.players.get(this.spTurn());
    if (cur && cur.botControlled) this.scheduleSpBot();
    this.markPublic();
  }

  scheduleSpBot() {
    const token = this._turnToken;
    this.later(this.scaled(DELAYS.BOT_ACTION), () => {
      if (this.phase !== PHASE.SP_DRAFT || token !== this._turnToken || !this.sp) return;
      const ps = this.players.get(this.spTurn());
      if (!ps || !ps.botControlled) return;
      const avail = this.sp.cards.filter(c => this.spCardAvailable(c)).map(c => c.idx);
      if (!avail.length) return;
      this._applyCard(ps, botPickCard(this, ps, this.sp.cards, avail));
    });
  }

  /**
   * Choose card `idx`, or 破财消灾 with `idx === SP_PAYOFF_IDX`.
   *
   * 业主 2026-10-25「悬赏加个可被多人选择的－1块钱选项」: the payoff is NOT unique — `taken` never holds it, so every
   * player in turn may take it. It costs `SP_PAYOFF_COST` 资金 — charged at the NEXT round's start, not here (业主
   * 2026-10-30「扣1块钱是在下回合开始时扣」) — and gives up this round's bounty (no card is taken). 业主 2026-10-30
   * 「没钱也能选，下回合从收入里扣」: there is NO funds gate on the pick. An empty purse may take it too; the debt is
   * collected from the income the next round opens with (which lands before the settle), and only a round that opens
   * with no income at all leaves it unpaid (written off, never a negative balance).
   */
  pickCard(ps, idx) {
    if (this.phase !== PHASE.SP_DRAFT || !this.sp) return fail(ERR.WRONG_PHASE);
    if (!ps.alive) return fail(ERR.ELIMINATED);
    if (this.sp.picks[ps.playerId] != null) return fail(ERR.ALREADY);
    if (this.spTurn() !== ps.playerId) return fail(ERR.NOT_YOUR_TURN);
    if (idx === SP_PAYOFF_IDX) {
      if (!this.spPayoff()) return fail(ERR.BAD_TARGET);
      this._applyPayoff(ps);
      return OK;
    }
    if (!Number.isInteger(idx) || idx < 0 || idx >= this.sp.cards.length) return fail(ERR.BAD_TARGET);
    if (!this.spCardAvailable(this.sp.cards[idx])) return fail(ERR.SOLD_OUT);
    this._applyCard(ps, idx);
    return OK;
  }

  /**
   * 破财消灾: book the price, take no card. 业主 2026-10-30「扣1块钱是在下回合开始时扣」— the pick moves NO money: it adds
   * to `ps.payoffDue`, and the next round's start collects it (`settleSpPayoffs`), out of the income that just arrived.
   * The pick is recorded with the pseudo index so the turn advances and `views` can show that this player sat the round
   * out; `taken` is untouched, which is what keeps the option open for everyone else.
   */
  _applyPayoff(ps) {
    const s = this.sp;
    if (!s || s.picks[ps.playerId] != null) return;
    ps.payoffDue = Math.max(0, Math.trunc(ps.payoffDue || 0)) + 1;
    s.picks[ps.playerId] = SP_PAYOFF_IDX;
    ps.dirty();
    this.markPrivate(ps);
    this.markPublic();
    this.startSpTurn();
  }

  /**
   * 破财消灾's other half (业主 2026-10-30「扣1块钱是在下回合开始时扣」): collect every debt booked by the PREVIOUS round's
   * 悬赏决策. Called by MatchPhases.startRound once the round's income and every <每回合开始时> effect have landed, so the
   * 1 资金 comes out of the money that just arrived instead of out of the purse the player picked with.
   *
   * It is a real payment, not a raw subtraction: `ps.spend()` + `_afterSpend` like a shop purchase, so it counts in the
   * 战绩's 花费 and fires onSpend (源石红利「每消耗 5 资金」). The pick itself never checked the purse (业主 2026-10-30
   * 「没钱也能选，下回合从收入里扣」), so this is the only place the money is looked at: a round that opens with income
   * pays the 1 资金, and one that opens with nothing pays what it has — the rest is written off, the balance never goes
   * negative, and the debt never rolls into the round after.
   *
   * @param {import('../PlayerState.js').PlayerState[]} [alive] the seats starting this round
   */
  settleSpPayoffs(alive) {
    for (const ps of alive || this.alivePlayers()) {
      const due = Math.max(0, Math.trunc(ps.payoffDue || 0));
      if (!due) continue;
      ps.payoffDue = 0;
      const affordable = Math.floor(Math.max(0, ps.funds) / SP_PAYOFF_COST);
      const amount = Math.min(due, affordable) * SP_PAYOFF_COST;
      if (amount > 0 && ps.spend(amount)) {
        ps._afterSpend(amount, 'payoff');
        this.toast(ps, 'warn', msg('破财消灾：本回合开始支付 {cost} 资金', { cost: amount }));
      }
      ps.dirty();
    }
  }

  _applyCard(ps, idx) {
    const s = this.sp;
    if (!s || s.picks[ps.playerId] != null || !this.spCardAvailable(s.cards[idx])) return;
    const card = s.cards[idx];
    if (!card) return;
    s.picks[ps.playerId] = idx;
    s.taken[idx] = ps.playerId;
    try { applyCard(this, ps, card); } catch (e) { this.reportError(`applyCard ${card.id}`, e); }
    this.markPrivate(ps);
    this.markPublic();
    onPickCard(this, ps, card); // AI bots say "思考" when they take a bounty (enabled by default; SP_BOT_EMOTES=0 silences it)
    this.startSpTurn();
  }

  finishSpDraft() {
    if (this.phase !== PHASE.SP_DRAFT) return;
    this.cancel(this._turnTimer);
    this._turnTimer = null;
    this.enterPrep();
  }

  /**
   * 教鞭 (content/items/meta.js, ctx.offerBountyChoice): the Art opens a PERSONAL choice (act2autochess choice event
   * `hunter_band_1`, choiceType PERSONAL_CHOOSE) between up to three of `candidates` — drawn once from the meta rng, kept in
   * `ps.personalChoice` (m.private only) until the owner confirms one with `g.choice { idx, choiceId }`. It lives inside
   * PREP: no phase of its own and no timer — the prep's deadline resolves it (prepDeadline), Ready is refused while it is
   * pending (PlayerPrep.setReady). Refused — before an rng draw or an id is used, so the Art stays in the hand — when it
   * is not the player's PREP, a choice is already open or no card is left to offer.
   * @param {import('../PlayerState.js').PlayerState} ps @param {any[]} candidates cards.bounty entries
   * @param {string} sourceItemId the Art
   */
  offerBountyChoice(ps, candidates, sourceItemId) {
    if (this.phase !== PHASE.PREP) return fail(ERR.WRONG_PHASE);
    if (!ps.alive) return fail(ERR.ELIMINATED);
    if (ps.ready) return fail(ERR.WRONG_PHASE, 'ready');
    if (ps.personalChoice) return fail(ERR.BAD_TARGET, '请先完成当前教鞭选择'); // i18n-ignore: developer error detail
    if (!candidates.length) return fail(ERR.BAD_TARGET, '当前没有可用的战术特训'); // i18n-ignore: developer error detail
    const cards = this.rngMeta.shuffle(candidates.slice()).slice(0, PERSONAL_OFFER_SIZE);
    ps.personalChoice = { id: `${this.battlePrefix}.choice.${this.nextUid()}`, round: this.round, sourceItemId, cards };
    ps.dirty();
    return OK;
  }

/**
 * “追随者们” band_random 的 `gain_band_skill_from_pool_in_prep`（业主 2026-11-13「策略追随者们不生效」）：
 * 每次进入休整期，从候选里抽 `count` 张**指令卡**让玩家选一张，选中即替换当前指令。
 *
 * 复用教鞭那条 personalChoice 通道（同一份 reconnect / 超时 / Ready 阻塞语义），只多一个 kind='command'：
 *   · 与教鞭的区别在卡片形状与「选完做什么」，不在通道 —— 于是 ready 阻塞、超时自动选、invariants、快照全都不用第二套；
 *   · 同一回合只开一次（`choiceRound` 记在 personalChoice 上，band 的 onPrepStart 每回合会调进来）。
 * @param {import('../PlayerState.js').PlayerState} ps @param {any[]} candidates commandChoiceCandidates(ps) @param {number} count
 */
  offerCommandChoice(ps, candidates, count = 2) {
    if (this.phase !== PHASE.PREP) return fail(ERR.WRONG_PHASE);
    if (!ps.alive) return fail(ERR.ELIMINATED);
    if (ps.ready) return fail(ERR.WRONG_PHASE, 'ready');
    if (ps.personalChoice) return OK;                       // 已经有一张（教鞭或本回合的指令）在等，不夺走它
    // 「每次进入休整期时」**一回合一次**：onPrepStart 在同一回合里还会被别的路径重放
    // （例如 dispatch 的预览/重放、测试里的显式派发），不记这一笔就会在一回合里连开好几张。
    if (ps.commandChoiceRound === this.round) return OK;
    const list = Array.isArray(candidates) ? candidates.filter((c) => c && c.kind === 'command') : [];
    if (!list.length) return fail(ERR.BAD_TARGET, '当前没有可替换的指令'); // i18n-ignore: developer error detail
    const k = Math.max(1, Math.min(list.length, Math.trunc(Number(count) || 2)));
    const cards = this.rngMeta.shuffle(list.slice()).slice(0, k);
    ps.personalChoice = { id: `${this.battlePrefix}.choice.${this.nextUid()}`, round: this.round, sourceItemId: null, kind: 'command', cards };
    ps.commandChoiceRound = this.round;
    ps.dirty();
    return OK;
  }

  /** g.choice { idx, choiceId }: the owner's pick of its open personal choice — the card becomes a bounty on its next battles. */
  pickPersonalChoice(ps, idx, choiceId) {
    if (this.phase !== PHASE.PREP) return fail(ERR.WRONG_PHASE);
    if (!ps.alive) return fail(ERR.ELIMINATED);
    if (ps.ready) return fail(ERR.WRONG_PHASE, 'ready');
    const pending = ps.personalChoice;
    if (!pending || pending.id !== choiceId || pending.round !== this.round) return fail(ERR.BAD_TARGET);
    if (!Number.isInteger(idx) || idx < 0 || idx >= pending.cards.length) return fail(ERR.BAD_TARGET);
    const card = pending.cards[idx];
    // 「追随者们」的指令卡：换掉当前指令，不是加悬赏。
    if (card && card.kind === 'command') {
      const done = applyCommandChoice(ps, card.effectId);
      if (!done.ok) return done;
      ps.personalChoice = null;
      ps.dirty();
      return OK;
    }
    if (!this.addBounty(ps, card)) return fail(ERR.BAD_TARGET);
    ps.personalChoice = null;
    ps.dirty();
    return OK;
  }

  /**
   * The pick made for a player who did not make it. 'bot': an AI seat or a human under AI 托管 — the bounty scorer of the
   * 机变 draft (bot.js botPickCard: the expected pay minus the expected LP lost against the own board, the bots' seeded rng
   * only breaks ties); 'random': the prep's deadline and a seat the engine finishes by other means — one of the cards at
   * random from the meta rng, like a 机变 turn that runs out. Nothing pending: nothing happens, no rng draw.
   */
  autoPickPersonalChoice(ps, mode) {
    const pending = ps.personalChoice;
    if (!pending) return undefined;
    const indices = pending.cards.map((c, i) => i);
    const idx = mode === 'bot'
      ? botPickCard(this, ps, pending.cards.map((c) => bountyCard(this.gd, c)), indices)
      : this.rngMeta.pick(indices);
    return this.pickPersonalChoice(ps, idx, pending.id);
  }

  addBounty(ps, card) {
    if (!ps || !card || !this.gd.enemy(card.enemyKey)) return null;
    // a multi-round card lasts MULTI_ROUND_BOUNTY_BATTLES battles (choices.js; the user's call after playtest #6)
    const rounds = bountyBattles(card);
    const b = {
      id: `bounty:${this.nextUid()}`,
      card: { effectId: card.effectId ?? card.id ?? null, name: card.name ?? '悬赏', desc: card.desc ?? '', tier: card.tier ?? 1, coin: Math.max(0, Math.trunc(Number(card.coin) || 0)), payout: card.payout === 'perfect' ? 'perfect' : 'kill', rounds, multiRound: isMultiRoundBounty(card), enemyKey: card.enemyKey, count: Math.max(1, Math.min(20, Number.isInteger(card.count) ? card.count : 1)) }, // i18n-ignore: a data-less card's fallback name
      roundsLeft: rounds,
    };
    ps.bounties.push(b);
    ps.dirty();
    return b.id;
  }

  /** Random item id: a choices.json server pool ({ pool }), a tier, or ≤ maxTier shop-eligible items.
   * `also` (pool_equip_kathe: 突变细胞) joins the draw even though it is shopExcluded. The shop item slot does not
   * read it. `pick` still drops ids that `canGain` refuses, so an empty shop item stays out and an uncapped `also`
   * id can still be drawn. */
  rollItemId({ pool = null, tier = null, maxTier = 6, shopLevel = 6 } = {}) {
    const pools = this.gd.choices.pools && typeof this.gd.choices.pools === 'object' ? this.gd.choices.pools : {};
    const p = typeof pool === 'string' && Object.hasOwn(pools, pool) ? pools[pool] : null;
    const rng = this.rngMeta;
    const tierList = (lo, hi) => { const out = []; for (let t = lo; t <= hi; t++) for (const id of this.gd.shopItemsByTier[t] || []) out.push(id); return out; };
    const also = p && Array.isArray(p.also) ? p.also.filter((id) => typeof id === 'string' && this.gd.item(id)) : [];
    const withAlso = (list) => {
      const out = list.slice();
      for (const id of also) if (!out.includes(id)) out.push(id);
      return out;
    };
    if (p && p.kind === 'equip') {
      if (Array.isArray(p.weighted) && p.weighted.length) {
        const pairs = p.weighted.filter((x) => Array.isArray(x) && this.gd.item(x[0]) && this.itemPool.canGain(x[0]));
        for (const id of also) if (!pairs.some((x) => x[0] === id)) pairs.push([id, 1]);
        return this.itemPool.pick(rng, pairs.map(x => x[0]), new Map(pairs));
      }
      if (Array.isArray(p.items) && p.items.length) {
        const items = p.items.filter((id) => this.gd.item(id));
        return this.itemPool.pick(rng, withAlso(items));
      }
      let list;
      if (Array.isArray(p.tiers) && p.tiers.length) list = p.tiers.flatMap((t) => this.gd.shopItemsByTier[t] || []);
      else list = tierList(1, p.maxTier === 'shopLevel' ? Math.max(1, Math.min(6, shopLevel)) : 6);
      return this.itemPool.pick(rng, withAlso(list));
    }
    const list = Number.isInteger(tier) ? tierList(tier, tier) : tierList(1, Math.max(1, Math.min(6, maxTier)));
    return this.itemPool.pick(rng, list);
  }

  /**
   * A GOLDEN (进阶) item id of that tier, or null (协议源石 ctx.rollGoldenItem — 后勤整备, docs/META.md 协议源石).
   *
   * The shop's golden ladder differs from `rollItemId` in what it draws FROM: it maps every candidate of the tier to its
   * golden id (`gd.goldenIdOf`) and lets the shared stock decide — `SharedItemPool.canGain` needs TWO free copies of the
   * base item for a golden (pool.js need()), and the golden is granted AS IS — no merge step, so a golden is available
   * only while its base has two spare copies. Returns null when the tier has no golden version in stock.
   *
   * `tier` null draws from every tier up to `maxTier` (the 'next' ladder's fallback); an integer pins one tier.
   */
  rollGoldenItemId({ tier = null, maxTier = 6 } = {}) {
    const tierList = (lo, hi) => { const out = []; for (let t = lo; t <= hi; t++) for (const id of this.gd.shopItemsByTier[t] || []) out.push(id); return out; };
    const list = Number.isInteger(tier) ? tierList(tier, tier) : tierList(1, Math.max(1, Math.min(6, maxTier)));
    const goldens = [];
    for (const id of list) {
      const g = this.gd.goldenIdOf(id);
      if (g && this.gd.item(g) && !goldens.includes(g)) goldens.push(g);
    }
    return this.itemPool.pick(this.rngMeta, goldens);
  }

  /**
   * Roll a choices.json pool (ctx.rollPool). Equip pools → rollItemId. Chess pools: an `items` (uniform) or `weighted`
   * list — only chess with a free pool copy (or outside the pool) qualify — else a copy-weighted draw from the shared
   * pool filtered by `tier` / `minTier` / `maxTier` (number or 'shopLevel') / `bond`; `golden: true` yields the elite id.
   * `extra` (the drawing player's 自选 stock, player/diy.js diyStockEntries) joins that shared-pool draw, `chessOf` reads the
   * bonds (the player's data view: a slotted slot's operator) — 0.2.0 WE2. `pool` is the DRAW SOURCE: the match's shared
   * pool by default, the DRAWING player's own pool in the 100-seat variant (player/rules.js mainPool —
   * docs/PS100-MIGRATION.md §10-A; the identical object when the switch is off).
   * @returns {{ kind: 'item'|'chess', id: string, golden?: boolean } | null}
   */
  rollPool(poolId, { shopLevel = 6, extra = null, chessOf = null, pool = null } = {}) {
    const src = pool || this.pool;
    const pools = this.gd.choices.pools && typeof this.gd.choices.pools === 'object' ? this.gd.choices.pools : {};
    const p = typeof poolId === 'string' && Object.hasOwn(pools, poolId) ? pools[poolId] : null;
    if (!p || typeof p !== 'object') return null;
    const lvl = Math.max(1, Math.min(6, Number.isInteger(shopLevel) ? shopLevel : 6));
    if (p.kind === 'equip') {
      const id = this.rollItemId({ pool: poolId, shopLevel: lvl });
      return id ? { kind: 'item', id } : null;
    }
    if (p.kind !== 'chess') return null;
    const rng = this.rngMeta;
    const free = (id) => {
      if (typeof id !== 'string' || !this.gd.chess(id)) return false;
      const base = this.gd.baseIdOf(id);
      return !src.has(base) || src.left(base) > 0;
    };
    let id = null;
    if (Array.isArray(p.weighted) && p.weighted.length) {
      const pairs = p.weighted.filter((x) => Array.isArray(x) && free(x[0]));
      id = pairs.length ? weightedPick(rng, pairs) : null;
    } else if (Array.isArray(p.items) && p.items.length) {
      const list = p.items.filter(free);
      id = list.length ? list[Math.floor(rng() * list.length)] : null;
    } else {
      const maxTier = p.maxTier === 'shopLevel' ? lvl : Number.isInteger(p.maxTier) ? p.maxTier : 6;
      const minTier = Number.isInteger(p.minTier) ? p.minTier : 1;
      const bond = typeof p.bond === 'string' ? p.bond : null;
      const recOf = typeof chessOf === 'function' ? chessOf : (cid) => this.gd.chess(cid);
      id = src.roll(rng, {
        tier: Number.isInteger(p.tier) ? p.tier : null,
        maxTier,
        filter: (cid, e) => e.tier >= minTier && (!bond || (Array.isArray(recOf(cid)?.bonds) && recOf(cid).bonds.includes(bond))),
        extra,
      });
    }
    if (!id) return null;
    const golden = !!p.golden;
    return { kind: 'chess', id: golden ? this.gd.goldenIdOf(id) || id : id, golden };
  }
}
