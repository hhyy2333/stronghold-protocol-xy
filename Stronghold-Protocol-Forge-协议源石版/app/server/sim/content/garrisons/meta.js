// server/sim/content/garrisons/meta.js — prep-side ("SERVER_*") 特质 (docs/META.md §2.3).
//
// One registry handler per effectKey (`garrison:<effectKey>`); the dispatcher calls it on the garrison's eventType hook
// with ctx.source = { piece, garrisonId, garrison, bb, bbStr, where }. Numbers come from the garrison's own bb / bbStr
// (normal `_a` and elite `_b` records). Layer wording: "（无需激活盟约）" → requireActive false; "已激活" / "激活且" →
// requireActive true. The dispatcher already repeats onGain garrisons ×2 / ×3 under 投资人 and skips hand pieces for
// conditionkey character_target_inboard.
//
// Re-triggers (铃兰 SERVER_TRIGGER_*, 瑰盐, 塞雷娅 / 白面鸮 "特质与其相同") go through the engine's
// ctx.triggerGarrisons (same handlers, 投资人 repeat, per-handler isolation, shared depth cap).
// triggerGainEffects(ctx, piece) is exported for 铃兰-style effects of other modules (bands.js 铃兰 御守之力).
//
// Decisions (documented, see research 02 §4 / 03 §5.5):
//   * "同一行有3名干员" / "同一行每有1名干员" count the trait's owner (board chess of that row, self included).
//   * POSITION "使自身及身后/身前一格干员的已激活盟约分别各层数+N": per target operator (a shared bond gets +N twice).
//   * 瑰盐 "优先…更靠上的和更靠右的": highest row first (DESIGN §3: row 0 is the bottom), then highest column.
//   * 购买价格为N (SERVER_CHESS_PRICE): bb.price is a discount off the tier price — 至简 (Ⅲ, 3) has 2 → 1, 红豆 (Ⅰ, 2)
//     has 1 → 1, exactly the N both official texts give (user playtest #5: 至简 costs 1). The dispatcher runs it before
//     every other onPrice modifier, so 远见's discount (to 0 at 150 layers since 0.1.3) and strategy caps act on the
//     lowered price.
//   * [ASSUMED] 余 SERVER_MOST_BOND: ties between most-member bonds are shuffled; the chess is a copy-weighted pool roll
//     of any tier (the text gives no tier cap); a bond without an available chess falls through to the next tied one.
//   * [ASSUMED] 松果: the "免费特殊招募" is a free pick-one offer of `rewardOffer.count` (3) chess of the pool's tier.
//   * 拉普兰德 SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT "若为本回合首次主动刷新": per copy — the first manual refresh this
//     operator witnesses in the round (players' report after 0.1.0); an elite merged this round is a new 拉普兰德 and
//     fires +8 on its own first one (GitHub #169, the owner's decision of 2026-10-06); [ASSUMED] a copy bought after
//     selling one this round is a new copy (fires on its own first refresh).
//     "本回合每刷新过1次" (SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER, 阿罗玛 / 安洁莉娜 / 售出时)
//     fires on another event and reads the player's refreshes of the round (roundStats), like 本回合每获得过 / 每花费.

import { metaBonds, frontPiece, behindPiece, distinctTiers } from '../support/meta.js';

const ids = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : d);

/** "（无需激活盟约）" → false; "使已激活的…" / "当前激活且…" / "自身已激活的盟约" → true. */
export function requireActiveOf(g) {
  const d = (g && g.desc) || '';
  if (d.includes('无需激活')) return false;
  return /已激活|激活且/.test(d);
}

const bondOrder = (ctx) => (Array.isArray(ctx.gd && ctx.gd.bondIds) ? ctx.gd.bondIds : Object.keys(ctx.data.bonds || {}));

/** Active bond with the most layers (ties → bond data order), or null. */
export function topActiveBondMeta(ctx) {
  let best = null, bl = -1;
  for (const id of bondOrder(ctx)) {
    if (!ctx.bondActive(id)) continue;
    const l = ctx.layers(id);
    if (l > bl) { bl = l; best = id; }
  }
  return best;
}

/** Fresh view of the source piece (with row/col on the board). */
function selfView(ctx) {
  const p = ctx.source && ctx.source.piece;
  if (!p) return null;
  const v = Number.isInteger(p.uid) && p.uid > 0 ? ctx.piece(p.uid) : null;
  return v || p;
}
const onBoard = (v) => !!v && v.area === 'board' && Number.isInteger(v.row);
const chessOnBoard = (ctx) => ctx.board().filter((p) => p && p.kind === 'chess');

function addAll(ctx, bonds, n, requireActive) {
  let total = 0;
  if (!(n > 0)) return 0;
  for (const b of bonds) if (b) total += ctx.addLayers(b, n, { requireActive });
  return total;
}

function sameRowCount(ctx, me) {
  if (!onBoard(me)) return 0;
  return chessOnBoard(ctx).filter((p) => p.row === me.row).length;
}
function rowCondition(ctx, me) {
  const { bb, bbStr } = ctx.source;
  // Maintainer 2026-10-10, #473's official-game recording: Ptilopsis's copied Gladiia / Yu prep-start gifts skip
  // the three-in-a-row gate. This is not a general change to copying or to either original operator's condition.
  const from = ctx.source.copiedFrom;
  if (from && ctx.source.garrison?.eventType === 'SERVER_PREP_START'
    && ctx.chessRecord(me?.id)?.charId === 'char_128_plosis'
    && ['char_474_glady', 'char_2026_yu'].includes(ctx.chessRecord(from.id)?.charId)) return true;
  if (bbStr.conditionkey === 'character_same_row') return sameRowCount(ctx, me) >= num(bb.check_count, 0);
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// handlers

const H = {};

H.SERVER_ADD_BOND = {
  run(ctx) {
    const { bb, bbStr, garrison, piece } = ctx.source;
    const bonds = ids(bbStr.bond);
    // 录武官 (hidden 4_15) carries garrison_157 (【奇迹】+3) next to garrison_156 (【炎】+6、【奇迹】+3) with the same text:
    // the text grants 奇迹 once, so a bond already covered by the piece's SERVER_ADD_MULTIPLE_BOND is skipped.
    const rec = piece ? ctx.chessRecord(piece.id) : null;
    const covered = new Set();
    for (const gid of (rec && Array.isArray(rec.garrisonIds) ? rec.garrisonIds : [])) {
      const g = ctx.gd.garrison(gid);
      if (g && g !== garrison && g.effectType === 'SERVER_ADD_MULTIPLE_BOND' && g.eventType === garrison.eventType && g.desc === garrison.desc) for (const b of ids(g.bbStr && g.bbStr.bond)) covered.add(b);
    }
    addAll(ctx, bonds.filter((b) => !covered.has(b)), num(bb.count), requireActiveOf(garrison));
  },
};

H.SERVER_ADD_BOND_CHESS_ALL = {
  run(ctx) {
    const { bb, garrison } = ctx.source;
    addAll(ctx, metaBonds(ctx, ctx.source.piece), num(bb.count), requireActiveOf(garrison));
  },
};

/**
 * 记录里的「每回合至多」上限键：316（风絮 round_gain_char）写的是 `max`，同族的另外两条写 `max_layer`
 * （SERVER_ADD_BOND_BOARD_PRICE 167 / SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER 122·147），战斗侧的 318 写
 * `max_count`。三种都认，取第一个 > 0 的。
 */
function roundCapOf(bb) {
  for (const k of ['max', 'max_layer', 'max_count']) if (num(bb[k], 0) > 0) return num(bb[k]);
  return 0;
}

/** 本回合每条盟约已由 SERVER_ADD_BOND_METHOD 给过的层数（per-piece 的本回合计数器，换回合自动归零）。 */
const METHOD_ROUND_KEY = 'garrison:SERVER_ADD_BOND_METHOD:layers';

/**
 * 「每回合每获得过一名干员 / 每有 N 张手牌 / 同一行有 N 名干员…，使已激活的【X】层数+N（每回合至多 M 层）」。
 *
 * **上限是按「本回合累计」判的，不是单次**：raw 本身是「本回合的一次性快照」（已获得干员数 / 手牌数 / 同行人数…），
 * 所以每条盟约记住本回合已经给过多少（ctx.pieceCounter = piece.meta.round，换回合自动清零），
 * 这次只补「min(raw, cap) − 已给过」的差额。这样同一回合重复触发（铃兰 / 塞雷娅的「特质相同」复制、rerun hooks）
 * 也不会把总数推过上限。缺上限键时按原样加（老行为）。
 */
H.SERVER_ADD_BOND_METHOD = {
  run(ctx) {
    const { bb, bbStr, garrison, piece } = ctx.source;
    const multi = num(bb.multi, 1);
    const bonds = ids(bbStr.bond);
    const ra = requireActiveOf(garrison);
    const me = selfView(ctx);
    const cap = roundCapOf(bb);
    const uid = piece && piece.uid != null ? piece.uid : null;
    /** 给一条盟约加「本回合累计至多 cap」的剩余部分；返回实际加上的层数。 */
    const add = (b, value) => {
      if (!b || !(value > 0)) return 0;
      let n = value;
      const key = `${METHOD_ROUND_KEY}:${b}`;
      if (cap > 0) {
        const used = uid != null ? ctx.pieceCounter(uid, key) : 0;
        n = Math.min(value, cap) - used;
      }
      if (!(n > 0)) return 0;
      const added = ctx.addLayers(b, n, { requireActive: ra });
      if (added > 0 && cap > 0 && uid != null) ctx.incPieceCounter(uid, key, n);
      return added;
    };
    const addList = (value) => { for (const b of bonds) add(b, value); };
    switch (bbStr.add_method) {
      case 'shoplv': addList(ctx.shopLevel() * multi); break;
      case 'round_gain_char': addList((ctx.roundStats().gainedChess | 0) * multi); break;
      case 'hand_count': addList(ctx.hand().filter((p) => p && p.kind === 'chess').length * multi); break;
      case 'same_row': addList(sameRowCount(ctx, me) * multi); break;
      case 'same_bond_diff_lv':
        for (const b of bonds) add(b, distinctTiers(ctx, (p) => metaBonds(ctx, p).includes(b)).size * multi);
        break;
      default: break;
    }
  },
};

H.SERVER_ADD_MULTIPLE_BOND = {
  run(ctx) {
    const { bbStr, garrison } = ctx.source;
    const bonds = ids(bbStr.bond);
    const counts = ids(bbStr.count).map((x) => num(x));
    bonds.forEach((b, i) => addAll(ctx, [b], counts[i] ?? counts[counts.length - 1] ?? 0, requireActiveOf(garrison)));
  },
};

H.SERVER_ADD_BOND_ACTIVATED_MOST_LAYER = {
  run(ctx) {
    const b = topActiveBondMeta(ctx);
    if (b) ctx.addLayers(b, num(ctx.source.bb.count), { requireActive: true });
  },
};

H.SERVER_ADD_ACT_BOND_DIFF_LV_MOST_LAYER = {
  run(ctx) {
    const b = topActiveBondMeta(ctx);
    if (!b) return;
    const n = distinctTiers(ctx, (p) => metaBonds(ctx, p).includes(b)).size;
    ctx.addLayers(b, n * num(ctx.source.bb.multi, 1), { requireActive: true });
  },
};

H.SERVER_ADD_BOND_IN_HAND = {
  run(ctx) {
    const n = num(ctx.source.bb.count);
    for (const p of ctx.hand()) {
      if (!p || p.kind !== 'chess') continue;
      for (const b of metaBonds(ctx, p)) if (ctx.bondActive(b)) ctx.addLayers(b, n, { requireActive: true });
    }
  },
};

// "使自身及身后/身前一格干员的已激活盟约分别各层数+N": the trait's 付与对象 are two operators (PRTS 下半 更新记录 on
// 断崖: "自身外的付与对象从 身前一格干员 调整至 身后一格干员"); each target's active bonds get +N, so a bond both
// operators share gets +N twice (same per-operator reading as 流明 "每名干员所在的已激活盟约分别层数+N").
H.SERVER_ADD_BOND_POSITION = {
  run(ctx) {
    const { bb, bbStr } = ctx.source;
    const me = selfView(ctx);
    if (!onBoard(me)) return;
    const other = bbStr.dir === 'behind' ? behindPiece(ctx, me) : frontPiece(ctx, me);
    const targets = [me];
    if (other && other.kind === 'chess' && other.uid !== me.uid) targets.push(other);
    for (const t of targets) for (const b of metaBonds(ctx, t)) if (ctx.bondActive(b)) ctx.addLayers(b, num(bb.count), { requireActive: true });
  },
};

/** 该棋子的售出价格（经济表 chessSell；本作每阶都是 1，但这里不写死，走 gamedata 的口径）。 */
const sellPriceOf = (ctx, id) => num(typeof ctx.gd?.sellPrice === 'function' ? ctx.gd.sellPrice(id) : NaN, 1);

/**
 * SERVER_SELF_SELL_PRICE_DELTA —— 海沫 garrison_322：「<休整期结束时>自身售出价格 +bb.count（每次叠加，
 * 自身售出价格至多为 bb.max + 基础价）」——322_a：+1、上限 3 ⇒ 最高 1+3=4；精锐：+2、上限 7 ⇒ 最高 8。
 *
 * 累计的加价记在棋子自己的 `piece.meta.sellDelta` 上（跟着这名干员走：卖之前一直有效），
 * 卖出的那一刻（onSold）把它加到 ev.gain 上；bb.max 是**加价**的上限（不是价格的绝对值，价格的绝对值由 desc 的
 * 「至多为4/8」与基础价 1 一起给出）。
 */
H.SERVER_SELF_SELL_PRICE_DELTA = {
  garrisonHooks() { return ['onPrepEnd', 'onSold']; },
  onPrepEnd(ctx) {
    const { bb, piece } = ctx.source;
    if (!piece || piece.kind !== 'chess') return;
    const count = Math.max(0, Math.floor(num(bb.count, 0)));
    if (!(count > 0)) return;
    const cap = num(bb.max, Infinity);
    if (!piece.meta || typeof piece.meta !== 'object') piece.meta = {};
    const cur = num(piece.meta.sellDelta, 0);
    const next = Math.min(cap, cur + count);
    if (next > cur) piece.meta.sellDelta = next;
  },
  onSold(ctx, ev) {
    const d = num(ctx.source.piece && ctx.source.piece.meta && ctx.source.piece.meta.sellDelta, 0);
    if (d > 0 && ev && Number.isFinite(ev.gain)) ev.gain += d;
  },
};

/**
 * SERVER_SELF_SELL_PRICE_FIXED —— 温蒂 garrison_326：「售出价格为 bb.price」（3 / 精锐 6）。
 * 记录挂在 SERVER_GAIN（获得时）上，但它的语义是「这名干员的售出价格固定」⇒ 卖出那一刻（onSold）改写 ev.gain。
 */
H.SERVER_SELF_SELL_PRICE_FIXED = {
  garrisonHooks() { return ['onSold']; },
  onSold(ctx, ev) {
    const price = num(ctx.source.bb && ctx.source.bb.price, 0);
    if (!(price > 0) || !ev) return;
    ev.gain = price;
  },
};

/**
 * SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE —— 旅骨 garrison_324：「<休整期结束时>使自身及身前一格干员已激活的盟约
 * 叠加等同于**其售出价格** × bb.multi 的层数」（_a multi 1、精锐 2）。
 *
 * 「自身及身前一格」= 两个付与对象，各按**自己**的售出价格算（与 SERVER_ADD_BOND_POSITION 同一条读法：
 * 共享的盟约各自加一次）；身前一格没有人就只加自己；两人都不在棋盘上 ⇒ 什么也不加。
 */
H.SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE = {
  run(ctx) {
    const { bb, bbStr } = ctx.source;
    const me = selfView(ctx);
    if (!onBoard(me)) return;
    const other = bbStr.dir === 'behind' ? behindPiece(ctx, me) : frontPiece(ctx, me);
    const targets = [me];
    if (other && other.kind === 'chess' && other.uid !== me.uid) targets.push(other);
    const multi = num(bb.multi, 1);
    for (const t of targets) {
      const n = sellPriceOf(ctx, t.id) * num(bb.count, 1) * multi;
      if (!(n > 0)) continue;
      for (const b of metaBonds(ctx, t)) if (ctx.bondActive(b)) ctx.addLayers(b, n, { requireActive: true });
    }
  },
};

/**
 * SERVER_ADD_BOND_BOARD_SELL_PRICE —— 棘刺 garrison_332：「<休整期结束时>使已激活的【伊比利亚】叠加等同于场上所有
 * 干员**售出价格之和** × bb.multi 的层数（每回合至多 bb.max：12 / 精锐 24）」。
 *
 * 与 SERVER_ADD_BOND_METHOD 同一套「每回合累计 ≤ 上限」：per-piece 的本回合计数器（ctx.pieceCounter）记住本回合已经给过
 * 多少，这次只补差额，重复触发也不会超过 bb.max。
 */
H.SERVER_ADD_BOND_BOARD_SELL_PRICE = {
  run(ctx) {
    const { bb, bbStr, garrison, piece } = ctx.source;
    let sum = 0;
    for (const p of chessOnBoard(ctx)) sum += sellPriceOf(ctx, p.id);
    const value = sum * num(bb.multi, 1);
    if (!(value > 0)) return;
    const cap = num(bb.max, 0) > 0 ? num(bb.max) : 0;
    const uid = piece && piece.uid != null ? piece.uid : null;
    const bonds = ids(bbStr.bond);
    const ra = requireActiveOf(garrison);
    for (const b of bonds) {
      const key = `garrison:SERVER_ADD_BOND_BOARD_SELL_PRICE:${b}`;
      let n = value;
      if (cap > 0 && uid != null) n = Math.min(value, cap) - ctx.pieceCounter(uid, key);
      else if (cap > 0) n = Math.min(value, cap);
      if (!(n > 0)) continue;
      const added = ctx.addLayers(b, n, { requireActive: ra });
      if (added > 0 && cap > 0 && uid != null) ctx.incPieceCounter(uid, key, n);
    }
  },
};
/**
 * SERVER_ADD_BOND_BOARD_EQUIP_CHAR —— 涤火杰西卡 garrison_413：「<休整期结束时>场上每有一名**携带装备的干员**，
 * 使已激活的【维多利亚】【坚守】层数 +2（精锐 +4）」。
 *
 * 本树此前**没有这个 effectKey 的 handler**（tools/act3-yg.mjs 把它记成「本树此前没有」的一条新键，却只登记了
 * 数据侧，没写实现）⇒ registry.get('garrison:SERVER_ADD_BOND_BOARD_EQUIP_CHAR') 是 undefined，
 * dispatcher 在 effectsMeta.js `_garrisons` 里直接 continue ⇒ 这条特质**静默什么也不做**，不报错、不写日志。
 *
 * 口径：
 *   * 「场上」= 棋盘（board），手牌 / 整备区里带装备的干员不算 —— 与记录自己的 conditionkey
 *     character_target_inboard（持有者必须在场）以及同批 SERVER_* 特质的「board only」一致；
 *   * 「携带装备的干员」按**干员**计数，一名干员穿两件仍只算一名；
 *   * 每一名 × bb.count（普通 2 / 精锐 4），一次加到 bbStr.bond 列出的每一条**已激活**盟约上
 *     （「已激活」⇒ requireActive，与 SERVER_ADD_BOND 同一条读法）。
 *
 * 没有穿着装备的干员时什么也不加（0 × count），所以空场 / 全裸装的对局逐字节不变。
 */
H.SERVER_ADD_BOND_BOARD_EQUIP_CHAR = {
  run(ctx) {
    const { bb, bbStr, garrison } = ctx.source;
    const per = num(bb.count, 0);
    if (!(per > 0)) return;
    let carriers = 0;
    for (const p of chessOnBoard(ctx)) {
      // pieceView 的 items 是 [{ uid, id, merged? }]；百变（锻炉）也是**一件**，仍然只算这名干员携带了装备。
      if (Array.isArray(p.items) && p.items.length > 0) carriers++;
    }
    if (!(carriers > 0)) return;
    addAll(ctx, ids(bbStr.bond), carriers * per, requireActiveOf(garrison));
  },
};

H.SERVER_ADD_BOND_ROUND_COIN_COST = {
  run(ctx) {
    const { bb, bbStr, garrison } = ctx.source;
    const per = Math.max(1, num(bb.count, 1));
    addAll(ctx, ids(bbStr.bond), Math.floor((ctx.roundStats().spent | 0) / per) * num(bb.layer), requireActiveOf(garrison));
  },
};

H.SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER = {
  run(ctx) {
    const { bb, bbStr, garrison } = ctx.source;
    let n = (ctx.roundStats().refreshes | 0) * num(bb.multiplier);
    if (num(bb.max_layer, 0) > 0) n = Math.min(n, num(bb.max_layer));
    addAll(ctx, ids(bbStr.bond), n, requireActiveOf(garrison));
  },
};

// 拉普兰德 "<刷新时>若为本回合首次主动刷新…，此干员在整备区时也有效": the refresh count is the operator's own — the manual
// refreshes this copy witnessed this round (board or hand), so a 拉普兰德 bought after the round's first refresh still
// fires on the next one (players' report after 0.1.0: "获得该干员后该回合的首次刷新" also stacks — the official behaviour;
// read as each trait instance counting its own SERVER_REFRESH_SHOP triggers against bb.refresh_cnt). A re-triggered trait
// (ev.trigger) is no manual refresh: it neither fires nor counts. A new copy (bought, granted) starts at 0, and so does
// an elite merged this round: a new 拉普兰德, its own first manual refresh this round adds +8 even when its copies
// already fired (GitHub #169; the owner's decision of 2026-10-06 — PlayerState._mergeChess carries no counter over).
// A copy gained by a refresh's own effects (贾维's gift on every 6th refresh, or the elite that gift completes) did not
// witness that refresh: the dispatcher runs the chess that stood there when it happened (effectsMeta.js onRefresh), so
// her first is the next manual refresh (PR #196). [ASSUMED]: a copy bought after selling one this round is a new copy — "获得该干员后" — and fires on its own first
// refresh (the server cannot tell it from any other copy; each such +4 costs her price + a refresh − the 1-fund refund,
// and needs her in the shop again).
const REFRESH_CNT_KEY = 'garrison:SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT:refreshes'; // per-piece counter (module-prefixed)
H.SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT = {
  onRefresh(ctx, ev) {
    if (ev && ev.trigger) return;
    const { bb, bbStr, garrison, piece } = ctx.source;
    if (!piece || !Number.isInteger(piece.uid) || piece.uid <= 0) return;
    if (ctx.incPieceCounter(piece.uid, REFRESH_CNT_KEY) !== num(bb.refresh_cnt, 1)) return;
    addAll(ctx, ids(bbStr.bond), num(bb.layer), requireActiveOf(garrison));
  },
};

// "购买价格为N": bb.price is the discount off the chess's tier price — 至简 (Ⅲ, 3 资金) carries 2 and 红豆 (Ⅰ, 2 资金)
// carries 1, and both texts say 购买价格为1 (read as the new price, 至简 cost 2; user playtest #5). The dispatcher runs
// this first on onPrice (effectsMeta.js), so bonds (远见 −1: 1 → 0) and strategies see the lowered price.
H.SERVER_CHESS_PRICE = {
  onPrice(ctx, ev) {
    const p = ctx.source.bb.price;
    if (!Number.isFinite(p) || !ev) return;
    ctx.modifyPrice(-p);
  },
};

/**
 * SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR —— 乌啾 garrison_303：「<进入休整期时>场上每有一名【乌萨斯】干员，转化
 * bb.count 层【乌萨斯】临时层数为固定层数」。
 *
 * 这里只**注册**，不搬层：临时层数只活在那一场战斗里（bonds/ursus.js 的 battle-scoped store，从不写进
 * player.bonds[id].layers），备战侧的 ctx 根本读不到它。真正的转化在战斗收尾时由 bonds/ursus.js 的
 * convertTempAtBattleEnd 做（battleEnd：临时层 → battle.addLayers，reason 'garrison'），这里再搬一次就是双算。
 * 另外本引擎的 GARRISON_HOOK（server/match/effectsMeta.js）没有 SERVER_BATTLE_FIN 这一档，这条记录在当前派发链上
 * 本来也不会被调用；注册它的意义是「数据里每个 SERVER_* effectKey 都有归属」这条不变量
 * （test/content/garrisons_meta.test.js 的 coverage）。
 */
H.SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR = {
  run() { /* 战斗侧已完成：bonds/ursus.js convertTempAtBattleEnd */ },
};

/**
 * SERVER_CONVERT_TEMP_BOND —— 折桠 garrison_184：「<进入休整期时>转化 bb.count 层（精锐 2×）【乌萨斯】临时层数为
 * 固定层数」。
 *
 * 与上面 303（SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR）**语义不同**，不要合并：303 是「场上每有一名【乌萨斯】干员
 * 转化 N 层」（人数 × count），184 是固定的 count 层。
 *
 * 和 303 同样只**注册**、不搬层：临时层数只活在战斗里（bonds/ursus.js 的 battle-scoped store），备战侧的 ctx 读不到；
 * 真正的转化在战斗收尾时由 bonds/ursus.js 的 convertTempAtBattleEnd 做（battleEnd：临时层 → battle.addLayers，
 * 不足 count 按实际值转），这里再搬一次就是双算。本引擎的 GARRISON_HOOK 也没有 SERVER_BATTLE_FIN 这一档，
 * 注册它的意义是「数据里每个 SERVER_* effectKey 都有归属」这条不变量（test/content/garrisons_meta.test.js 的 coverage）。
 */
H.SERVER_CONVERT_TEMP_BOND = {
  run() { /* 战斗侧已完成：bonds/ursus.js convertTempAtBattleEnd */ },
};

/**
 * SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR —— 夜莺 garrison_318：「<战斗结束时>每有一名存活的我方干员，使自身已激活
 * 的盟约层数 +bb.count（每场至多 bb.max_count 层）」。
 *
 * 这里只**注册**、不加层：加层的条数取决于「战斗结束时还活着几名我方干员」，那是战斗侧的事实；实现在
 * garrisons/battle.js 的 installBattleFin（battleEnd → addLayers，reason 'garrison'），这里再算一次就是双算。
 * 本引擎的 GARRISON_HOOK 也没有 SERVER_BATTLE_FIN 这一档；注册它的意义是「数据里每个 SERVER_* effectKey 都有归属」
 * 这条不变量（test/content/garrisons_meta.test.js）。
 */
H.SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR = {
  run() { /* 战斗侧已完成：garrisons/battle.js installBattleFin */ },
};

H.SERVER_GAIN_EQUIP = {
  run(ctx) {
    const { bb, bbStr } = ctx.source;
    if (!ctx.gd.item(bbStr.chess)) return;
    for (let i = 0; i < Math.min(10, num(bb.count, 1)); i++) ctx.grantItem(bbStr.chess, { requirePool: false });
  },
};

H.SERVER_GAIN_FREE_REFRESH_COUNT = {
  run(ctx) { ctx.grantFreeRefresh(num(ctx.source.bb.count, 1)); },
};

/**
 * 忍冬 garrison_74（act3）：「<获得时>获得 N 次免费刷新（**触发 2 次后升级**，至多获得 3 次免费刷新）」。
 *
 * 业主 2026-11-15 纠正的口径：这是**两级递进**，不是「前 2 次给 1、之后一直给 2」——
 *   第 1、2 次触发 → 每次获得 **1** 次免费刷新；
 *   第 3、4 次触发 → 每次获得 **2** 次（升了一级）；
 *   第 5 次起     → 每次获得 **3** 次（再升一级，**封顶**）。
 * 也就是「每 n 次触发升一级，每级 count + delta_count，最高 max_count」：等级 = floor((次数-1)/n)，封顶 max_count。
 *
 * 数据的 bb（照记录读，不写死）：count=1（0 级时给几次）· n=2（升一级要触发几次）· delta_count=1（每级加几次）·
 * max_count=2（最高等级**索引**，所以最高发放 = count + max_count*delta_count = 1 + 2*1 = 3）。
 *
 * 计数器按**棋子**记（每名忍冬各一份），用 uid 区分普通 / 精锐。
 */
H.SERVER_GAIN_FREE_REFRESH_UPGRADE_COUNT = {
  run(ctx) {
    const { bb, piece, garrisonId } = ctx.source;
    const base = Math.max(1, Math.trunc(num(bb.count, 1)));
    const per = Math.max(1, Math.trunc(num(bb.n, 2)));
    const delta = Math.max(0, Math.trunc(num(bb.delta_count, 1)));
    const topLevel = Math.max(0, Math.trunc(num(bb.max_count, 2)));
    const uid = piece && Number.isInteger(piece.uid) ? piece.uid : 0;
    const key = `gar:refreshUpgrade:${garrisonId}:${uid}`;
    // 这次是第几次触发（1 起）
    const seen = (typeof ctx.incCounter === 'function' ? ctx.incCounter(key, 1) : 1);
    const level = Math.min(topLevel, Math.floor((Math.max(1, seen) - 1) / per));
    ctx.grantFreeRefresh(base + level * delta);
  },
};

/**
 * SERVER_ADD_BOND_UPGRADE_LAYER —— 极光 garrison_415：「<获得时>【谢拉格】层数+{showtag_value_1}
 * （**每次触发后升级**，至多叠加 12 层）」。
 *
 * 与涤火杰西卡 garrison_413 同一个问题：这个 effectKey 是 act3 引进来的（tools/act3-yg.mjs 的 YG_GARRISONS
 * 有数据、YG_NEW_EFFECT_KEYS 也登记了），但**没有实现** ⇒ registry 里查不到 ⇒ dispatcher 直接 continue ⇒ 静默不生效。
 *
 * 阶梯照数据读（不写死；官方 V3_1 garrison_50_a/b 的 blackboard 与这里逐字一致）：
 *   bbStr.bond = 'kjeragShip'（【谢拉格】）
 *   bb.count = 1        第 1 次触发给几层
 *   bb.delta_count = 1  每升一级多给几层
 *   bb.max_count = 11   最高等级**索引** ⇒ 单次发放上限 = count + max_count × delta = 1 + 11 = **12 层**
 *   bb.n（缺省 **1**）   升一级要触发几次 —— 极光的记录里没有这个键，而它的 desc 是「**每次**触发后升级」，
 *                       所以缺省按 1（忍冬 garrison_389 那条显式写 n=2、desc 写「触发2次后升级」，两者对得上）
 *
 * 计数器是**玩家级、跨回合持久**（ctx.incCounter）而不是逐棋子：desc 的「至多叠加12层」要和 count=1 一起成立，
 * 阶梯就必须跨「同名的多次获得」累计 —— 逐棋子的话每一份新极光都从 0 级开始，永远只给 1 层。
 * 键里的 garrisonId **抹掉 _a / _b 后缀**：普通 415_a 与精锐 415_b 是同一个人的同一条特质，共用一条阶梯 ——
 * 否则「3 份普通合出精锐」那一步会另起一条从 0 级开始的阶梯，玩家看到的加成会突然掉回 1 层。
 *
 * 「【谢拉格】层数+」没有「已激活」三个字 ⇒ requireActive false（与 SERVER_ADD_BOND 同一条读法）。
 */
H.SERVER_ADD_BOND_UPGRADE_LAYER = {
  run(ctx) {
    const { bb, bbStr, garrisonId } = ctx.source;
    const base = Math.max(0, Math.trunc(num(bb.count, 1)));
    const delta = Math.max(0, Math.trunc(num(bb.delta_count, 0)));
    const per = Math.max(1, Math.trunc(num(bb.n, 1)));
    const topLevel = Math.max(0, Math.trunc(num(bb.max_count, 0)));
    const key = `gar:addBondUpgrade:${String(garrisonId).replace(/_[ab]$/, "")}`;
    // 这次是第几次触发（1 起）；每 per 次升一级，封顶 topLevel。
    const seen = (typeof ctx.incCounter === 'function' ? ctx.incCounter(key, 1) : 1);
    const level = Math.min(topLevel, Math.floor((Math.max(1, seen) - 1) / per));
    const n = base + level * delta;
    if (!(n > 0)) return;
    addAll(ctx, ids(bbStr.bond), n, requireActiveOf(ctx.source.garrison));
  },
};

H.SERVER_GAIN_RANDOM_EQUIP_CHESS_IN_POOL = {
  run(ctx) {
    const { bb, bbStr } = ctx.source;
    const rounds = ids(bbStr.round_list).map((x) => num(x, -1));
    if (rounds.length && !rounds.includes(ctx.round)) return;
    for (let i = 0; i < Math.min(10, num(bb.count, 1)); i++) {
      const r = ctx.rollPool(bbStr.pool);
      const id = r && r.kind === 'item' ? r.id : ctx.rollItem({ maxTier: ctx.shopLevel() });
      if (id) ctx.grantItem(id);
    }
  },
};

/** Weighted item roll of an equip pool; elite garrisons use the pool's `goldenWeights` when present. */
function rollEquip(ctx, poolId, golden) {
  const pool = ctx.data.choices && ctx.data.choices.pools ? ctx.data.choices.pools[poolId] : null;
  if (golden && pool && Array.isArray(pool.weighted) && Array.isArray(pool.goldenWeights) && pool.goldenWeights.length === pool.weighted.length) {
    const pairs = pool.weighted.map((x, i) => [x[0], Math.max(0, num(pool.goldenWeights[i]))]).filter(([id, w]) => w > 0 && ctx.gd.item(id));
    let total = 0;
    for (const [, w] of pairs) total += w;
    if (total > 0) {
      let r = ctx.rng() * total;
      for (const [id, w] of pairs) { r -= w; if (r < 0) return id; }
      return pairs[pairs.length - 1][0];
    }
  }
  const r = ctx.rollPool(poolId);
  return r && r.kind === 'item' ? r.id : null;
}

H.SERVER_POOL_EQUIP = {
  run(ctx) {
    const { bb, bbStr, garrisonId } = ctx.source;
    const golden = /_b$/.test(garrisonId);
    for (let i = 0; i < Math.min(10, num(bb.count, 1)); i++) {
      const id = rollEquip(ctx, bbStr.pool, golden);
      if (id) ctx.grantItem(id);
    }
  },
};

H.SERVER_POOL_CHAR = {
  run(ctx) {
    const { bb, bbStr } = ctx.source;
    if (!rowCondition(ctx, selfView(ctx))) return;
    for (let i = 0; i < Math.min(10, num(bb.count, 1)); i++) {
      const r = ctx.rollPool(bbStr.pool);
      if (r && r.kind === 'chess') ctx.grantChess(r.id, { golden: !!r.golden });
    }
  },
};

H.SERVER_MOST_BOND = {
  run(ctx) {
    if (!rowCondition(ctx, selfView(ctx))) return;
    let best = [], bc = 0;
    for (const id of bondOrder(ctx)) {
      const c = ctx.bondCount(id);
      if (c > bc) { bc = c; best = [id]; } else if (c === bc && c > 0) best.push(id);
    }
    const order = best.length > 1 ? ctx.rng.shuffle(best.slice()) : best;
    for (const bond of order) {
      const id = ctx.rollChess({ bond, maxTier: 6 });
      if (id && ctx.grantChess(id)) return;
    }
  },
};

H.SERVER_ONCE_GOLD = {
  run(ctx) { ctx.addPendingFunds(num(ctx.source.bb.count)); },
};

H.SERVER_ONCE_GOLD_WITH_BOND_CONDITION = {
  run(ctx) {
    const { bb, bbStr, where } = ctx.source;
    if (where === 'hand' && !ids(bbStr.bond).some((b) => ctx.bondActive(b))) return;
    ctx.addPendingFunds(num(bb.count));
  },
};

H.SERVER_SELL_CHESS_GAIN_SPECIAL_GOODS = {
  onSold(ctx) {
    const { bbStr } = ctx.source;
    const poolId = bbStr[`pool${ctx.shopLevel()}`] || bbStr.max_pool;
    const pool = ctx.data.choices && ctx.data.choices.pools ? ctx.data.choices.pools[poolId] : null;
    const tier = pool && Number.isInteger(pool.tier) ? pool.tier : null;
    const count = Math.max(1, num(ctx.gd.rewardOffer ? ctx.gd.rewardOffer().count : 3, 3));
    const list = [];
    for (let i = 0; i < count * 4 && list.length < count; i++) { // loop-cap: 4 × rewardOffer().count (≤ MAX_OFFER_SLOTS)
      const r = ctx.rollPool(poolId);
      if (r && r.kind === 'chess' && !list.includes(r.id)) list.push(r.id);
    }
    if (list.length) ctx.offerChess(list, { tier });
    else if (tier) ctx.offerChess(null, { tier });
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// re-triggers — through the engine's ctx.triggerGarrisons (dispatcher: same handlers, 投资人 repeat for SERVER_GAIN,
// per-handler error isolation, shared depth cap)

const garrisonsOfPiece = (ctx, piece) => {
  const rec = piece ? ctx.chessRecord(piece.id) : null;
  return (rec && Array.isArray(rec.garrisonIds) ? rec.garrisonIds : []).map((gid) => ctx.gd.garrison(gid)).filter(Boolean);
};
const hasEvent = (ctx, piece, eventType) => garrisonsOfPiece(ctx, piece).some((g) => g.eventType === eventType);

/**
 * Run the garrisons of the owned chess `piece` whose eventType is `eventType` once more (ctx.triggerGarrisons).
 * `asPiece` runs them as that piece's own trait (塞雷娅 / 白面鸮 "特质与其相同"). SERVER_GAIN repeats ×投资人.
 * Returns the number of garrison effects run.
 */
export function runGarrisonsOf(ctx, piece, eventType, { asPiece = null } = {}) {
  if (!ctx || typeof ctx.triggerGarrisons !== 'function' || !piece || piece.kind !== 'chess' || !Number.isInteger(piece.uid)) return 0;
  const opts = asPiece && Number.isInteger(asPiece.uid) ? { asUid: asPiece.uid } : {};
  return ctx.triggerGarrisons(piece.uid, eventType, opts) | 0;
}

/** Run the 获得时 (SERVER_GAIN) garrisons of an owned chess piece once more (×投资人). Returns the effects run. */
export function triggerGainEffects(ctx, piece) {
  const p = piece && Number.isInteger(piece.uid) && piece.uid > 0 ? (ctx.piece(piece.uid) || piece) : piece;
  if (!p || p.kind !== 'chess') return 0;
  return runGarrisonsOf(ctx, p, 'SERVER_GAIN');
}

// 铃兰 60_a: "<进入休整期时>触发身前一格的其他干员的“获得时”类效果" (scope front)
// 瑰盐 82: "<售出时>触发场上一名拥有“休整期结束时”的干员的特质（优先触发部署位置更靠上的和更靠右的）" (scope farright).
// DESIGN §3: row 0 is the bottom, so "更靠上" = the highest row; then the highest column ("更靠右").
H.SERVER_TRIGGER_ANOTHER = {
  run(ctx) {
    const { bbStr } = ctx.source;
    const event = bbStr.event || 'SERVER_GAIN';
    const self = selfView(ctx);
    if (bbStr.scope === 'front') {
      if (!onBoard(self)) return;
      const f = frontPiece(ctx, self);
      if (f && f.kind === 'chess' && f.uid !== self.uid) runGarrisonsOf(ctx, f, event);
      return;
    }
    const cands = chessOnBoard(ctx).filter((p) => (!self || p.uid !== self.uid) && hasEvent(ctx, p, event));
    cands.sort((a, b) => (b.row - a.row) || (b.col - a.col));
    if (cands.length) runGarrisonsOf(ctx, cands[0], event);
  },
};

// 铃兰 60_b: "<进入休整期时>触发身前两格的其他干员的“获得时”类效果" (the two tiles in front, nearest first)
H.SERVER_TRIGGER_FRONT_COUNT = {
  run(ctx) {
    const { bb, bbStr } = ctx.source;
    const self = selfView(ctx);
    if (!onBoard(self)) return;
    for (let k = 1; k <= Math.min(8, num(bb.count, 1)); k++) {
      const f = frontPiece(ctx, self, k);
      if (f && f.kind === 'chess' && f.uid !== self.uid) runGarrisonsOf(ctx, f, bbStr.event || 'SERVER_GAIN');
    }
  },
};

// 塞雷娅 / 白面鸮: "身前一格干员若为“X”特质，本干员的特质与其相同" — the front operator's X garrisons run as the copier's
// own (self-relative effects use the copier's tile / bonds). A copier of the same kind in front copies what that one
// copies (the chain is followed, bounded).
function copyFront(ctx, eventType, selfKey) {
  const self = selfView(ctx);
  if (!onBoard(self)) return;
  let target = frontPiece(ctx, self);
  for (let i = 0; i < 8 && target && target.kind === 'chess'; i++) {
    const gs = garrisonsOfPiece(ctx, target).filter((g) => g.eventType === eventType);
    if (!gs.length) return;
    if (!gs.every((g) => g.effectKey === selfKey)) break;
    target = frontPiece(ctx, target);
  }
  if (!target || target.kind !== 'chess' || target.uid === self.uid) return;
  runGarrisonsOf(ctx, target, eventType, { asPiece: self });
}

H.SERVER_FRONT_SAME_EFFECT_PREP_FIN = {
  run(ctx) { copyFront(ctx, 'SERVER_PREP_FIN', 'SERVER_FRONT_SAME_EFFECT_PREP_FIN'); },
};
H.SERVER_FRONT_SAME_EFFECT_PREP_START = {
  run(ctx) { copyFront(ctx, 'SERVER_PREP_START', 'SERVER_FRONT_SAME_EFFECT_PREP_START'); },
};


/** effectKey → handler (the registered objects). */
export const HANDLERS = Object.freeze(H);

export function registerMeta(registry) {
  for (const [key, h] of Object.entries(H)) registry.garrison(key, h);
}
