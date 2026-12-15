// server/match/player/acquire.js — PlayerState methods: gains and merges — copy counts, acquireChess (hand, overflow
// temp queue) and the chess merge (3 copies → the elite, on a consumed deployed copy's tile or in the hand;
// the reward offer), promotion, transformation (突变细胞: a destroy, then a gain), item upgrades, reward / item offers,
// acquireItem and the item merges (2 identical → the golden item; deferred merges at the next prep start).
// Installed on PlayerState.prototype by server/match/PlayerState.js (a method container: never instantiated; `this` is
// the player state).

import { pieceDir, parseDir, mergeTile } from '../board.js';
import { matchSlotPolicy } from '../../../shared/morph.js';
import { itemMergeRecipe, itemFusionRecipe } from '../../../shared/itemMerge.js';
import { MAX_OFFER_SLOTS } from './common.js';
import { onMerge } from '../botEmotes.js';

export class PlayerAcquire {
  /** Normal copies of a base chess currently owned (board/hand/temp). */
  countCopies(baseId) {
    let n = 0;
    for (const loc of this._chessLocations()) {
      const p = loc.piece;
      if (!this.gd.isGolden(p.id) && this.gd.baseIdOf(p.id) === baseId) n++;
    }
    return n;
  }

  /** Would acquiring one more normal copy of `chessId` complete a merge? */
  completesChessMerge(chessId) {
    const rec = this.gd.chess(chessId);
    if (!rec || rec.isGolden) return false;
    const need = this.gd.mergeCount(chessId);
    if (!(need > 1) || !this.gd.goldenIdOf(chessId)) return false;
    return this.countCopies(this.gd.baseIdOf(chessId)) + 1 >= need;
  }

  /**
   * Acquire a chess (buy, reward, effect grant). Takes pool copies (normal 1, elite goldenCopies) when available,
   * merges immediately when it completes a set, otherwise stows it (hand, overflow temp). Fires onGain (for the
   * elite when a merge happened, research 01 §7 "1+1+2"). Returns the owned piece (the elite after a merge) or null.
   * @param {string} chessId
   * @param {{ source?: string, toTemp?: boolean, fromPool?: boolean, silent?: boolean }} [opts]
   */
  acquireChess(chessId, { source = 'grant', toTemp = false, fromPool = true, silent = false } = {}) {
    const rec = this.gd.chess(chessId);
    // a DIY slot is only ever this player's own 自选 piece: a slot it has not filled has no body (甄选干员) to gain
    if (!rec || (rec.isDiy && !rec.diyFor)) return null;
    const base = this.gd.baseIdOf(chessId);
    const need = rec.isGolden ? this.gd.goldenCopies : 1;
    // the shared pool, or this player's stock of a slotted 自选 piece (player/diy.js poolOf)
    const taken = fromPool ? this.poolOf(base).take(base, need, { overdraw: true }) : 0;
    const piece = this.newPiece('chess', chessId, { poolCopies: taken });
    this.round.gainedChess++;
    let owned = piece;
    if (!rec.isGolden && this.completesChessMerge(chessId)) {
      owned = this._mergeChess(base, piece);
      if (!owned) return null;
    } else {
      this.stow(piece, { allowTemp: true, toTemp });
    }
    this.recompute();
    if (!silent) this.m.dispatch(this, 'onGain', { piece: owned, kind: 'chess', source });
    this.recompute();
    return owned;
  }

  /**
   * Merge `need` normal copies of `baseId` (the incoming, not yet stowed piece first, then temp, hand, board) into
   * the elite — PRTS 卫戍协议/帮助 §干员的获得与精锐化: "发送1名【精锐】状态的该干员至手牌区（若消耗已部署至作战区的干员，
   * 则发送至作战区对应位置）" (the user's playtest #6 follow-up confirms it). The tile (`mergeTile`): when a consumed copy
   * stood on the board the elite takes its tile and facing — of several, the one that deploys first (the left board
   * column first, top to bottom within a column — Battle.start's order) [ASSUMED]. The incoming copy is never deployed (a 突变细胞 transformation
   * destroyed its carrier before the gain: that tile is no copy's). It replaces a deployed copy, so the deploy count
   * never grows. Otherwise the elite goes to the hand, overflow temp — outside PREP too (a SETTLE merge's elite waits in
   * temp through the next prep, tempDue). The copies' equipment returns to the hand ("干员晋级后已配发装备会回收至整备区";
   * overflowing into the expandable temp queue) and an identical normal pair among it merges like any gain
   * (checkItemMerges); their summons are removed, and an elite on the board
   * gets its own summon stack (grantTokensFor: its loadout, like any deployment). Returns the elite piece,
   * or null when the recipe is invalid or there are too few normal copies.
   * @param {string} baseId
   * @param {any} incoming the acquired, not yet stowed copy (null: only owned copies)
   */
  _mergeChess(baseId, incoming) {
    const need = this.gd.mergeCount(baseId);
    const goldenId = this.gd.goldenIdOf(baseId);
    if (!(need > 1) || !goldenId) return null;
    const locs = this._chessLocations().filter((l) => !this.gd.isGolden(l.piece.id) && this.gd.baseIdOf(l.piece.id) === baseId);
    const consumed = [];
    if (incoming) consumed.push({ piece: incoming, area: 'new' });
    for (const l of locs) { if (consumed.length >= need) break; consumed.push(l); }
    if (consumed.length < need) return null;
    let copies = 0;
    const items = [];
    for (const l of consumed) {
      copies += l.piece.poolCopies || 0;
      if (l.area !== 'new') this._detach(l);
      this.removeTokensOf(l.piece.uid);
      for (const it of l.piece.items || []) items.push(it);
      l.piece.items = [];
    }
    // a new piece: this round's per-piece counters start at 0, none is carried over from the copies — a newly merged
    // elite 拉普兰德 is a new 拉普兰德 and fires +8 on its own first manual refresh this round (GitHub #169; the owner's
    // decision of 2026-10-06; pieceRoundCount)
    copies += this.poolOf(baseId).take(baseId, Math.max(0, this.gd.goldenCopies - copies), { overdraw: true });
    const elite = this.newPiece('chess', goldenId, { poolCopies: copies });
    // D13（裁定：取上游 0.3.0 的写法）：精英与返还装备都只走 `stow(..., { allowTemp: true })`。
    // 我们 0.2.x 那两条兜底（「塞不下就挂到精锐身上」/「手牌+临时都满则退池 + toast」）**已核为不可达的死代码**：
    // `pieces.js:84` 只在 `allowTemp: false` 时返回 null，而临时队列是**无界**的（`:86-90` 逐字写着 "Five visible
    // slots are a window, not a capacity limit"），`_putTemp` 只做 `temp[i] = piece`（空位或追加，永不覆盖）
    // ⇒ 每件返还装备必然落在 手牌 或 临时队列，**不会丢件**。`matchSlotPolicy`（第 7 段）的能力仍在 bot.js 那条线上。
    for (const l of consumed) if (l.area !== 'new') l.piece.mergedInto = elite.uid;
    const deployed = consumed.filter((l) => l.key && !this.board.has(l.key)).map((l) => ({ key: l.key, dir: pieceDir(l.piece) }));
    const toTile = (t) => { elite.dir = parseDir(t.dir) || 'RIGHT'; this.board.set(t.key, elite); return 'board'; };
    const tile = mergeTile(deployed, (r, c) => this._legal(elite, r, c));
    let where = tile ? toTile(tile) : this.stow(elite, { allowTemp: true });
    // hand and temp full and no deployed tile legal for it (a terrain change not re-checked yet): it stays on the first
    // deployed copy's tile rather than being lost, like a piece _evictIllegal finds no room for
    if (!where && deployed.length) where = toTile(mergeTile(deployed));
    for (const it of items) {
      if (this.stow(it, { allowTemp: true })) continue;
      // 「还放得下吗」由这一局的装备位策略回答（第 7 段）：缺省档逐字就是 `elite.items.length < equipPerChess`，
      // `plus` 档下变形同构体不占位、且每名干员最多一件（`shared/morph.js`）。
      const policy = matchSlotPolicy(this.m);
      if (where && policy.canHold(elite.items, this.gd.item(it.id), this.equipCap(elite), (id) => this.gd.item(id))) { elite.items.push(it); continue; }
      this.m.log.warn?.(`[match ${this.m.roomCode}] ${this.playerId}: returned item ${it.id} destroyed (no space)`);
    }
    // the returned equipment follows the auto-merge rule like any other gain ("已拥有2件同一初始装备时…自动合并")
    this.checkItemMerges();
    // deployed like any operator placed by hand: its manually deployable summons join the hand (after the returned
    // equipment, which would be lost in temp — a summon stack removed there comes back at the next round start)
    if (where === 'board') this.grantTokensFor(elite);
    this.stats.merges++;
    this.pushRewardOffer('merge');
    // (named as everyone sees the elite: a chess this player fields as its stand-in by the stand-in's name — 0.2.0 补位,
    // the owner's recall of the official mode, 2026-10-06 [ASSUMED for the ticker])
    const rec = this.gd.chess(goldenId);
    const shown = rec ? this.fieldRecord(rec) || rec : null;
    this.m.tickerFor('GOLDEN_CHAR', [this.name, shown ? shown.name : goldenId], { playerId: this.playerId });
    this.m.dispatch(this, 'onMerge', { kind: 'chess', piece: elite, baseId, consumed: consumed.map((l) => l.piece.uid), area: where });
    onMerge(this.m, this, { kind: 'chess' }); // AI bot says "害怕" on its 3rd chess merge of a round (enabled by default; SP_BOT_EMOTES=0 silences it)
    return elite;
  }

  /** Promote a normal chess piece to its elite in place (升华, 博士投影). Takes extra pool copies when available. */
  promote(piece) {
    if (!piece || piece.kind !== 'chess' || this.gd.isGolden(piece.id)) return false;
    const goldenId = this.gd.goldenIdOf(piece.id);
    if (!goldenId) return false;
    const base = this.gd.baseIdOf(piece.id);
    const extra = Math.max(0, this.gd.goldenCopies - (piece.poolCopies || 0));
    piece.poolCopies = (piece.poolCopies || 0) + this.poolOf(base).take(base, extra, { overdraw: true });
    piece.id = goldenId;
    this.recompute();
    // an elite on the board tops its summon stacks up to the elite's deploy limit, like an elite merged onto a tile
    // (_mergeChess → grantTokensFor): 麦哲伦 / 令 3 → 4, 望 6 → 7 with their modules (0.2.0 review round 17)
    if ([...this.board.values()].includes(piece)) this.grantTokensFor(piece);
    return true;
  }

  /**
   * Transformation (突变细胞 "战斗结束后，装备者替换为高一阶的随机干员"; PRTS 卫戍协议：盟约 下半/PRTS盟约记录 备注 "生效时，原
   * 干员销毁，获得一名高一阶的随机初始干员（最高六阶）"): a destroy followed by a gain. The carrier is destroyed wherever it
   * stands — a board tile is freed (the deploy count drops), its summons are removed, its pool copies return. Its
   * equipment, the cell included, comes off first (PRTS 卫戍协议/帮助 "在失去该干员（干员出售、销毁、合并等）…时自动卸除"): to
   * the hand, overflowing into temp, auto-merging like any gain. Then `newId` is gained like any other gained operator
   * (acquireChess, onGain source 'transform'): the hand, then the expandable temp queue; it gets no summon card in the hand (only a deployment
   * brings one), and a merge it completes follows the ordinary rule (_mergeChess: the elite on a consumed deployed copy's
   * tile, else the hand — the carrier's freed tile is no copy's). Returned equipment waits in the same queue.
   * Official footage (bilibili BV1vzyVBuEN9, BV1Qkw1zMEoR; pointed out in PR #2): at the
   * next prep the carrier's tile is empty, one more deployment is left and the new operator waits in the 整备区.
   * @param {any} piece the carrier (an owned chess piece)
   * @param {string} newId chess id gained in its place
   * @returns {any} the gained piece (the elite when it completed a merge) or null
   */
  transformChess(piece, newId) {
    const loc = this.find(piece.uid);
    if (!loc || loc.piece.kind !== 'chess' || !this.gd.chess(newId)) return null;
    // 原干员销毁: off its tile / slot, its summons removed, its copies back to the pool
    this._detach(loc);
    this.removeTokensOf(piece.uid);
    const items = piece.items || [];
    piece.items = [];
    this.returnCopies(piece);
    // its equipment comes off first (the returned pair auto-merges, which may free a slot for the gain).
    // D13：同 merge 那条 —— 只 `stow(..., { allowTemp: true })`，每条装备的归宿是 手牌 或 无界临时队列，不丢件。
    const left = items.filter((it) => !this.stow(it, { allowTemp: true }));
    this.checkItemMerges();
    // 获得一名…干员: gained like any other gained operator
    const np = this.acquireChess(newId, { source: 'transform' });
    for (const it of left) {
      if (this.stow(it, { allowTemp: true })) continue;
      const policy = matchSlotPolicy(this.m);
      if (np && this.find(np.uid) && policy.canHold(np.items, this.gd.item(it.id), this.equipCap(np), (id) => this.gd.item(id))) { np.items.push(it); continue; }
      this.m.log.warn?.(`[match ${this.m.roomCode}] ${this.playerId}: returned item ${it.id} destroyed (no space)`);
    }
    if (left.length) this.checkItemMerges();
    this.recompute();
    return np;
  }

  /** Normal item → golden version in place (整备). A golden occupies two shared copies and this piece
   * already occupies one, so the upgrade waits when no second copy is free. The caller keeps its charge. */
  upgradeItem(piece) {
    const rec = this.gd.item(piece.id);
    if (!rec || rec.isGolden) return false;
    const gid = rec.upgradeChessId || rec.goldenId;
    if (!gid || !this.gd.item(gid)) return false;
    if (this.m.itemPool.left(piece.id) < 1) return false;
    piece.id = gid;
    this.recompute();
    return true;
  }

  /**
   * Queue a reward offer: `count` DIFFERENT chess of tier min(level + offset, maxTier) at price 0 (pick 1). Each is a
   * copy-weighted roll from the shared pool excluding the ones already drawn; a tier left without another chess tops
   * up from the tier below (user playtest #6 item 19: the official promotion reward never offers one operator twice —
   * the user's first-hand report; the normal shop's slots may repeat). The offer reserves no copies (the pick takes one).
   * The player's slotted 自选 pieces of the reward tier join the draw (player/diy.js diyStockEntries: copies left, then
   * the roll's tier — not the ordinary shop's shopLevel gate). 卫戍协议/帮助 干员晋升 names one temporary refresh one tier
   * above the 调度中心 and no separate pool; the owner decided on 2026-10-12 that the refresh includes 自选 of the newly
   * reached tier. 0.2.0 had [ASSUMED] the shop-level gate on this refresh too (DESIGN §25); §32.23 reverses that.
   * An offer built from explicit `ids` does not roll.
   */
  pushRewardOffer(source = 'merge', { tier = null, ids = null, label = null, picks = null } = {}) {
    const ro = this.gd.rewardOffer();
    const t = Number.isInteger(tier) ? tier : Math.min(this.shop.level + ro.tierOffset, ro.maxTier);
    // an offer never shows one operator twice, whoever built the list (user playtest #6 item 19)
    let list = Array.isArray(ids) ? [...new Set(ids)].filter((id) => this.gd.chess(id)) : null;
    if (!list) {
      list = [];
      const fresh = (id) => !list.includes(id);
      for (let i = 0; i < ro.count; i++) { // loop-cap: rewardOffer().count ≤ MAX_OFFER_SLOTS
        let id = null;
        for (let tt = t; tt >= 1 && !id; tt--) id = this.mainPool().roll(this.m.rngShop, { tier: tt, filter: fresh, extra: this.diyStockEntries() });
        if (id) list.push(id);
      }
    }
    if (!list.length) return null;
    const offer = { tier: t, source, label: typeof label === 'string' && label ? label : null, slots: list.slice(0, MAX_OFFER_SLOTS).map((id) => ({ kind: 'chess', id, price: ro.price, sold: false })) };
    // 0.4.0（业主 2026-11-17「把寻呼模块改成4.0的」）：一份 offer 可以命中多格。
    // 缺省（无 picks / picks ≤ 1）是历来的一选即关；picks > 1 时取满这么多格或取空才关（prep.js 的 multi 分支）。
    if (Number.isInteger(picks) && picks > 1) offer.picks = Math.min(picks, offer.slots.length);
    this.offers.push(offer);
    this.dirty();
    return offer;
  }

  /**
   * Queue a free pick-one offer of items (凯瑟琳 定向投放, 娜仁图亚 见者有份); shown as shop.rewardOffer with slots of kind
   * 'item' under its `label` (the effect's name; player report #6 after 0.1.0).
   */
  pushItemOffer(ids, { source = 'effect', tier = null, label = null, picks = null } = {}) {
    const list = [...new Set(Array.isArray(ids) ? ids : [])].filter((id) => this.gd.item(id) && this.m.itemPool.canGain(id)).slice(0, MAX_OFFER_SLOTS);
    if (!list.length) return null;
    const offer = { tier: Number.isInteger(tier) ? tier : null, source, label: typeof label === 'string' && label ? label : null, slots: list.map((id) => ({ kind: 'item', id, price: 0, sold: false })) };
    if (Number.isInteger(picks) && picks > 1) offer.picks = Math.min(picks, offer.slots.length);
    this.offers.push(offer);
    this.dirty();
    return offer;
  }

  /** 同名合流的候选：普通件、`mergeable`、有精锐件。判据在 shared/itemMerge.js（与融合共用一份）。 */
  _itemMergeable(id) {
    return !!itemMergeRecipe(id, (x) => this.gd.item(x), this.gd.itemMergeCount);
  }

  /**
   * 这一件（含已装备的）现在在场的所有位置 —— 同名合流会把干员身上的也算进来（research 04 §2）。
   * act3 之后未装备的装备只住在【装备专用整备区】（itemBench + itemTemp，业主 2026-11-11），hand / temp 里
   * 不再有装备；两处都扫着是为了让旧状态（迁移前的存档 / 测试里的直塞）也能被合掉。
   */
  _itemLocations(id) {
    const out = [];
    for (let i = 0; i < this.itemTemp.length; i++) if (this.itemTemp[i] && this.itemTemp[i].id === id) out.push({ piece: this.itemTemp[i], area: 'itemtemp', idx: i });
    for (let i = 0; i < this.itemBench.length; i++) if (this.itemBench[i] && this.itemBench[i].id === id) out.push({ piece: this.itemBench[i], area: 'itembench', idx: i });
    for (let i = 0; i < this.temp.length; i++) if (this.temp[i] && this.temp[i].kind === 'item' && this.temp[i].id === id) out.push({ piece: this.temp[i], area: 'temp', idx: i });
    for (let i = 0; i < this.hand.length; i++) if (this.hand[i] && this.hand[i].kind === 'item' && this.hand[i].id === id) out.push({ piece: this.hand[i], area: 'hand', idx: i });
    for (const holder of this.allChess()) for (const it of holder.items || []) if (it.id === id) out.push({ piece: it, area: 'equipped', holder });
    return out;
  }

  /**
   * 融合（异名合成）能取用的位置：**只有手牌与整备区**。官方的融合不会把干员身上的一件扒下来去凑另一件，
   * 「同一名干员身上两件」那一种由 checkItemMerges 单独处理（_fuseItem 的 equipped 参数）。
   */
  _fuseLocations(id) {
    const out = [];
    for (let i = 0; i < this.itemBench.length; i++) if (this.itemBench[i] && this.itemBench[i].id === id) out.push({ piece: this.itemBench[i], area: 'itembench', idx: i });
    for (let i = 0; i < this.itemTemp.length; i++) if (this.itemTemp[i] && this.itemTemp[i].id === id) out.push({ piece: this.itemTemp[i], area: 'itemtemp', idx: i });
    for (let i = 0; i < this.temp.length; i++) if (this.temp[i] && this.temp[i].kind === 'item' && this.temp[i].id === id) out.push({ piece: this.temp[i], area: 'temp', idx: i });
    for (let i = 0; i < this.hand.length; i++) if (this.hand[i] && this.hand[i].kind === 'item' && this.hand[i].id === id) out.push({ piece: this.hand[i], area: 'hand', idx: i });
    return out;
  }

  /** 这一件的融合配方（没有就是 null）。 */
  _fusionOf(id) {
    return itemFusionRecipe(id, (x) => this.gd.item(x));
  }

  /**
   * 再拿到一件 `id` 会不会当场合成？—— **融合先判**（异名两件 → 成品），再判同名合流。
   * 融合优先于「装上去」：官方 equip 也是先看搭档（player/items.js）。
   */
  completesItemMerge(id, { ignoreDeferred = false, wornOnly = false } = {}) {
    const fusion = this._fusionOf(id);
    if (fusion && this._fuseLocations(fusion.partnerId).length) return true;
    if (!this._itemMergeable(id)) return false;
    const recipe = itemMergeRecipe(id, (x) => this.gd.item(x), this.gd.itemMergeCount);
    const locs = this._itemLocations(id);
    // `ignoreDeferred`（equip 用）：`deferMerge` 标记的件是「休整期结束时刚到手、这一场先别合」的那一种
    // （acquireItem deferMerge；业主 2026-10-04 关于维多利亚发锤的决定）—— 装上另一件同名件时不能因为它而
    // 把这次装备吞成一次合流，那会让干员空手进场。它照旧在下个休整期开始时由 checkItemMerges 合掉。
    // `wornOnly`（equip 用）：只认**穿在干员身上**（以及旧兼容的 hand/temp）的同一件。整备区里的孪生件不算 ——
    // 官方「两个同名道具会自动合并」是**到手那一刻**就合的（acquireItem 的 completesItemMerge），真到不了「整备区一件 +
    // 手里一件」这个状态；把它算进来只会让一次装备被静默改写成一次合流，干员空手进场（feedback3-prep-end-item ①）。
    const keep = (l) => (!ignoreDeferred || !l.piece.deferMerge)
      && (!wornOnly || l.area === 'equipped' || l.area === 'hand' || l.area === 'temp');
    const n = locs.filter(keep).length;
    return n + 1 >= recipe.count;
  }

  /**
   * Acquire an item (buy, supply card, grant). Merges with an identical normal copy (hand/temp/equipped) into the
   * golden item (to the hand). Returns the owned piece or null.
   * `deferMerge` (effectsMeta, while onPrepEnd is on the stack): stow it — hand, else temp — and do not merge in this
   * call, even when an identical normal copy is already owned. The next prep's start runs checkItemMerges. Nothing
   * already equipped is taken off for the fight about to start. Overflow waits in the expandable temp queue.
   * [ASSUMED] every prep-end item grant, not only Victoria's hammer (owner's decision 2026-10-04).
   * `displayed` (a shop slot or a reward offer already on screen, #624): skip the stock refusal and, once the piece
   * is actually kept, record the copies that did not fit (`need` minus `left` before the gain). A failed stow or
   * merge records nothing. Fixed gift families stay unlimited without a debt entry. Every other grant still refuses.
   */
  acquireItem(itemId, { source = 'grant', toTemp = false, silent = false, deferMerge = false, requirePool = true, displayed = false } = {}) {
    const rec = this.gd.item(itemId);
    if (!rec) return null;
    // Only the fixed operator-gift families can overdraw. Several unrelated strategy grants also pass
    // requirePool:false; they must retain their stock limit (for example commercial packaging).
    const unlimitedGift = !requirePool && this.gd.isUnlimitedGiftItem(itemId);
    const pool = this.m.itemPool;
    const leftBefore = pool.left(itemId);
    const need = pool.need(itemId);
    if (!unlimitedGift && !displayed && !pool.canGain(itemId)) {
      this.m.toast(this, 'warn', '装备库存不足，未获得该装备');
      return null;
    }
    let piece = this.newPiece('item', itemId);
    // A prep-end grant may sit beside an identical copy until the next prep. The invariant counts only copies
    // without this mark, so the fight that is about to start is not reported as a missed merge.
    if (deferMerge) piece.deferMerge = true;
    // 融合（异名合成，act3）先于同名合流：拿到「另一半」时当场变成成品，成品进手牌（或由干员的装备位接管）
    const fused = deferMerge ? null : this._fuseItem(itemId, piece);
    if (fused) piece = fused;
    else if (!deferMerge && this.completesItemMerge(itemId)) {
      piece = this._mergeItem(itemId, piece);
      if (!piece) return null;
    } else {
      this.stow(piece, { allowTemp: true, toTemp });
    }
    if (displayed && !unlimitedGift) {
      const shortfall = leftBefore === Infinity ? 0 : Math.max(0, need - leftBefore);
      if (shortfall > 0) pool.owe(itemId, shortfall);
    }
    this.recompute();
    if (!silent) this.m.dispatch(this, 'onGain', { piece, kind: 'item', source });
    return piece;
  }

  /**
   * 融合（异名合成，act3 官方 itemFusionRecipe 的 prep 侧）：把 `itemId` 与它的搭档变成一件成品。
   *
   * 组合的两半从哪来（与官方同一套次序）：
   *   - `equipped` 给了就是「同一名干员身上的两件」—— 成品**留在这个装备位**（slot = 两件里较小的下标），
   *     这不是扒别人的装备，是那名干员自己穿戴的两件合成一件；
   *   - 否则另一半只能来自**手牌 / 整备区**（`_fuseLocations`），成品进手牌；
   *   - `incoming` 是「刚拿到、还没归宿」的那一件（acquireItem 的路）。
   * 失败（没有配方 / 另一半不在可取的池子里 / 成品拿不到库存 / 手牌与整备区都满）一律 **不吞件**：
   * 已经把两半摘下来的，按原下标、原 deadline 放回去。
   *
   * @param {string} itemId @param {any|null} incoming @param {{ piece: any, area: 'equipped', holder: any }|null} equipped
   * @returns {any|null} 成品 piece
   */
  _fuseItem(itemId, incoming = null, equipped = null) {
    const recipe = this._fusionOf(itemId);
    if (!recipe) return null;
    // `equipped` 是**位置**({ piece, area, holder })，不是那件装备本身
    const partner = (equipped && equipped.piece) ? equipped : this._fuseLocations(recipe.partnerId)[0];
    if (!partner || partner.piece.id !== recipe.partnerId) return null;
    const holder = (partner && partner.holder) || null;
    const ownEquipped = !incoming && holder && Array.isArray(holder.items) ? holder.items.find((p) => p.id === itemId) : null;
    const own = incoming ? { piece: incoming, area: 'new' }
      : ownEquipped ? { piece: ownEquipped, area: 'equipped', holder }
        : this._fuseLocations(itemId)[0];
    if (!own || own.piece.uid === partner.piece.uid) return null;
    if (!this.m.itemPool.canGain(recipe.resultId)) return null;
    const consumed = [own, partner];
    for (const loc of consumed) {
      if (loc.area === 'equipped') loc.idx = loc.holder.items.indexOf(loc.piece);
      if (loc.area === 'temp' && this._tempDue.has(loc.piece.uid)) loc.tempDue = this._tempDue.get(loc.piece.uid);
    }
    const slot = holder ? Math.min(...consumed.filter((l) => l.holder === holder).map((l) => l.idx)) : -1;
    for (const loc of consumed) if (loc.area !== 'new') this._detach(loc);
    const fused = this.newPiece('item', recipe.resultId);
    if (holder) holder.items.splice(Math.max(0, slot), 0, fused);
    else if (!this.stow(fused, { allowTemp: true })) {
      for (const loc of consumed.filter((l) => l.area !== 'new').sort((a, b) => a.idx - b.idx)) {
        if (loc.area === 'equipped') loc.holder.items.splice(Math.max(0, loc.idx), 0, loc.piece);
        else if (loc.area === 'itemtemp') this.itemTemp.splice(Math.max(0, Math.min(loc.idx, this.itemTemp.length)), 0, loc.piece);
        else this[loc.area][loc.idx] = loc.piece;
        if (loc.tempDue !== undefined) this._tempDue.set(loc.piece.uid, loc.tempDue);
      }
      return null;
    }
    this.stats.itemMerges++;
    this.m.dispatch(this, 'onMerge', { kind: 'item', fusion: true, piece: fused, itemId, consumed: consumed.map((l) => l.piece.uid), holderUid: holder ? holder.uid : null });
    return fused;
  }

  _mergeItem(itemId, incoming = null) {
    const rec = this.gd.item(itemId);
    const need = Number.isInteger(rec.upgradeNum) ? rec.upgradeNum : this.gd.itemMergeCount;
    const locs = this._itemLocations(itemId);
    const consumed = incoming ? [{ piece: incoming, area: 'new' }] : [];
    for (const l of locs) { if (consumed.length >= need) break; consumed.push(l); }
    if (consumed.length < need) return null;
    for (const l of consumed) if (l.area !== 'new') this._detach(l);
    const golden = this.newPiece('item', rec.upgradeChessId || rec.goldenId);
    this.stow(golden, { allowTemp: true });
    this.stats.itemMerges++;
    this.m.dispatch(this, 'onMerge', { kind: 'item', piece: golden, itemId, consumed: consumed.map((l) => l.piece.uid) });
    return golden;
  }

  /**
   * 每次装备位 / 手牌 / 整备区变动之后跑一遍合成。三条规则按**官方次序**各跑一轮：
   *   1. 手牌与整备区里的两件**异名**装备（融合）—— 取件只在这两个区里，不扒干员身上的；
   *   2. 同一名干员**自己穿戴**的两件（融合）—— 成品留在那个装备位；
   *   3. 同名合流（含干员身上与手牌/整备区合计件数的那条旧规则）。
   * 每轮只做一件事，做成之后从头再来，这样一轮里出现「A+B 合成 C，C 又和 D 合成 E」的链也能走到底。
   */
  checkItemMerges() {
    // Bound the work by the actual inventory, including hidden overflow and equipped items.
    // A fixed twenty-merge limit left large batches of deferred prep-end rewards unmerged.
    const limit = this.hand.length + this.temp.length + this.allChess().reduce((n, p) => n + (p.items || []).length, 0) + 1;
    for (let guard = 0; guard < limit; guard++) {
      let fused = false;
      // 装备住在【装备专用整备区】（itemBench 可见格 + itemTemp 队列）；hand / temp 只在旧状态/测试直塞里出现
      for (const p of [...this.itemBench, ...this.itemTemp, ...this.temp, ...this.hand]) {
        if (p && p.kind === 'item' && this._fuseItem(p.id)) { fused = true; break; }
      }
      if (fused) continue;
      for (const holder of this.allChess()) {
        const worn = holder.items || [];
        for (const it of worn) {
          const recipe = this._fusionOf(it.id);
          if (!recipe) continue;
          const partner = worn.find((x) => x.id === recipe.partnerId);
          if (partner && this._fuseItem(it.id, null, { piece: partner, area: 'equipped', holder })) { fused = true; break; }
        }
        if (fused) break;
      }
      if (fused) continue;
      const counts = new Map();
      const scan = (p) => { if (p && p.kind === 'item' && this._itemMergeable(p.id)) counts.set(p.id, (counts.get(p.id) || 0) + 1); };
      for (const p of this.itemBench) scan(p);
      for (const p of this.itemTemp) scan(p);
      for (const p of this.hand) scan(p);
      for (const p of this.temp) scan(p);
      for (const holder of this.allChess()) for (const it of holder.items || []) scan(it);
      let did = false;
      for (const [id, n] of counts) {
        const rec = this.gd.item(id);
        const need = Number.isInteger(rec.upgradeNum) ? rec.upgradeNum : this.gd.itemMergeCount;
        if (n >= need) { if (this._mergeItem(id, null)) did = true; break; }
      }
      if (!did) return;
    }
  }
}
