// server/sim/content/bands/meta.js — prep side of the 40 official strategies (bands, data/bands.json).
//
// Every band handler is assembled from the band's buffs by their official buff key (numbers from bb / bbStr, never
// hard-coded); keys that only act in battle (env_gbuff_new_with_verify, auto_chess_change_map) live in battle.js.
// Starting LP (totalHp) and 坎诺特's leftover funds are the match's own rules.
// 管理员 (the one hand-authored strategy, tools/build-data.mjs CUSTOM_BANDS) is match-side for the same reason: its
// `band_hex_extra_pick_r1 {count}` is a second 协议源石 GAIN in round 1, and only the match's hex draft
// (server/match/match/hexDraft.js `_hexExtraPicksFor`) may deal one. It therefore has no handler here and
// `REG.has('band:band_admin')` stays false — see test/content/bands.test.js 「bands.js wires both parts」.
// (The old `band_hex_copy_once` + `applyBandHexCopy` remain as a workshop-facing seam only; 业主 2026-10-25 moved the
// copy out of the strategy and into the 2阶 hex card 「复制」.)
//
//   prep_finish_char_bond_add_layer {layer}            华法琳   prep end: per distinct board tier, 1 random op → its bonds +layer (无需激活)
//   band_first_self_refresh_present_char {count,bond}  杜遥夜   first 2 manual refreshes/round: ≥count <bond> chess (tier ≤ shop level)
//   band_shop_refresh_copy_max_lv_char {count}         梓兰     every manual refresh: highest-tier shop chess copied into another slot, copy frozen
//   preparation_start_gain_chess_from_round {round}    梓兰/小贾斯汀/昆图斯/马克维茨/变形者集群/Pith/夕/杰西卡/缪尔赛思/芬  prep start of `round`: bbStr.chess
//   preparation_start_gain_chess_every_n_round {round} 杜宾     prep start, every `round` rounds (round % n = 0): bbStr.chess
//   give_coin_in_round {round,coin}                    老鲤     income of round `round` = coin (R1/R2 0, R3 15)
//   prep_start_gain_chess_from_pool_in_round {round}   老鲤     prep start of `round`: 1 chess of pool
//   band_coin_cost_gain_random_char_by_shop_level      绮良     every coin_cnt funds spent → count random chess ≤ shop level
//   up_shop_next_refresh_must_present_bond_char        佩佩     level-up to a level of lvlist → the next manual refresh (its usual
//                                                               price) prefers <bond>
//   gain_bond_char_per_round {round,preround,bond}     哈洛德   rounds round, round+preround, …: a <bond> chess (≤ shop level, else any tier)
//   first_buy_in_round_char_price_change {price,bond}  休露丝   first <bond> chess of the round costs `price` (bought in the
//                                                               shop: onBuy — a free pick / grant never uses it up)
//   band_cost_coin_reach_cnt_gain_chess_from_pool      潘格尼尼 once coin_cnt funds spent in total: 1 chess of pool (elite 拉特兰 ≥ T4)
//   round_start_bond_check_gain_layer                  余       round start of `round`: exactly factioncount active bonds → +count1, else each active +count2
//                                                               — never to a bond without layers (noStack; the owner's decision of 2026-10-08)
//   up_shop_add_special_goods {count,choice,pool}      凯瑟琳   every level-up: pick 1 of `count` items of pool (free)
//   coin_carry_over {capital,interest,max}             坎诺特   leftover ≥ capital at round start → +min(max, ⌊left/capital⌋×interest) income
//   round_start_all_player_change_enemy_2              鸭爵     global: every alive player's battle from `round` (own + teammates;
//                                                                normal, Final Assault, Hidden Core — on the player's half of a
//                                                                pair field): 0–2 ground enemies → enemylist
//   round_start_activate_char_chess_effect_in_board    铃兰     round start: 获得时 traits of the right-most (then bottom-most) board op with one
//   first_sell_char_chess_exchange_char_chess_in_shop  巫恋     first sale of a normal op per round: swapped with a random shop chess (no funds)
//   round_start_gain_char_chess_in_shop_every_n_round  松桐     prep start, round % n = 0: a random shop chess for free (its slot empties)
//   round_start_gain_coin_by_bond_char_chess_buy       玛恩纳   each <bond> chess bought → +count funds next round (≤ max_count / round)
//   refresh_shop_count_gain_coin_bond_char_chess       贾维     every refresh_count manual refreshes (match total) → <bond> chess ≤ shop level (≤ max_count / round)
//   preparation_start_add_special_goods_every_n_round  娜仁图亚 prep start, round % n = 0: pick choice_cnt of refresh_cnt items of pool (free)
// "进入休整期时" / "休整期开始时" = onPrepStart: after the round's 机变 phase (research 01 §5: the 机变 choice is step 4, the
// 「进入休整期时」 effects step 6, i.e. official 「进入此阶段时，触发<进入休整期时>的效果」 of the 休整期). The five keys above
// whose text or key says so (老鲤 「第3回合进入休整期时」 including its prep_start_gain_chess_from_pool_in_round, 松桐 「偶数回合的
// 休整期开始时」, 娜仁图亚 / 小贾斯汀 / 杰西卡 「进入休整期时」, the preparation_start_* keys of the rest) run there — GitHub #851:
// 老鲤's R3 operators showed before the R3 draft. The whole key moves, so 缪尔赛思's 「在第1回合开始时」 and the texts with no
// time (「第3回合获得」, 「每5回合获得」) follow their key [ASSUMED]. A 机变 round meets 老鲤 / 昆图斯 at R3 and the even-round
// ones (杜宾, 松桐, 娜仁图亚) at R6; elsewhere only the order around the round start changes. "回合开始时" (余, 铃兰) and
// 哈洛德's gain_bond_char_per_round stay onRoundStart. The operators' 「<进入休整期时>」 traits (SERVER_PREP_START garrisons:
// 缄默德克萨斯's free refresh, 余, 铃兰, 白面鸮) run on onPrepStart too — server/match/effectsMeta.js GARRISON_HOOK.

import { GEO } from '../../../../shared/constants.js';
import { bbCap } from '../../../../shared/plugins/officialBounds.js';
import { burstLimit } from '../../../../shared/plugins/steps.js';
import { createRng } from '../../rng.js';
import { buffsOf, num, bandRecord, gameData } from '../support/index.js';
import { metaBonds } from '../support/meta.js';
import * as garrisons from '../garrisons.js';

const int = (v, d = 0) => Math.trunc(num(v, d));
// [ASSUMED] DESIGN §34.5: bb.count grant and slot loops share the official `count` cap. Read at call time.
const timesOf = (v, d = 1) => Math.min(bbCap('count'), Math.max(1, int(v, d)));
const list = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const hasBond = (ctx, id, bond) => { const c = ctx.gd.chess(id); return !!(c && Array.isArray(c.bonds) && c.bonds.includes(bond)); };
const isNormalChess = (ctx, id) => { const c = ctx.gd.chess(id); return !!(c && !c.isGolden); };

/** Per-round counter: reset lazily when the round changes. */
function roundCounter(ctx, key) {
  if (ctx.counter(`${key}:r`) !== ctx.round) { ctx.setCounter(`${key}:r`, ctx.round); ctx.setCounter(key, 0); }
  return ctx.counter(key);
}
const bumpRound = (ctx, key, n = 1) => { roundCounter(ctx, key); return ctx.incCounter(key, n); };

/** Grant a chess or an item by id. */
function grant(ctx, id, opts = {}) {
  if (ctx.gd.item(id)) return ctx.grantItem(id, opts);
  if (ctx.gd.chess(id)) return ctx.grantChess(id, opts);
  return null;
}

/** Indices of unsold chess slots of the shop. */
const chessSlots = (ctx) => ctx.shopSlots().map((s, i) => (s && s.kind === 'chess' && !s.sold ? i : -1)).filter((i) => i >= 0);

/** Up to `n` distinct item ids of an equip pool, never one of `exclude` (a later draw keeps the count). */
function rollItems(ctx, poolId, n, exclude = null) {
  const skip = Array.isArray(exclude) && exclude.length ? new Set(exclude) : null;
  const out = [];
  for (let k = 0; k < n * 6 && out.length < n; k++) {
    const r = ctx.rollPool(poolId);
    if (!r || r.kind !== 'item') break;
    if (skip && skip.has(r.id)) continue;
    if (!out.includes(r.id)) out.push(r.id);
  }
  return out;
}

/**
 * 突变细胞's official effect (data/items.json `chess_item_5_08_e_a`; `_b` is its golden record). 凯瑟琳 【定向投放】 gives it at
 * most once per player per match (official play memory, GitHub #677; upstream Forge 0.3.1 §36.22). Read through the
 * data's effect id, never a hard-coded item id, so a regenerated table keeps working.
 */
const MUTATION_CELL_EFFECT = 'eff_acarm072';
/** Is `id` a 突变细胞 the allowance counts? [ASSUMED] the GOLDEN record is not counted — the allowance is about 「一块突变细胞」. */
const isMutationCell = (gd, id) => { const it = gd.item(id); return !!(it && it.effectId === MUTATION_CELL_EFFECT && !it.isGolden); };
/** Every counted 突变细胞 id of this data set. */
const mutationCellIds = (gd) => Object.keys((gd.raw && gd.raw.items) || {}).filter((id) => isMutationCell(gd, id));

/** Random chess of `bond`, tier ≤ shop level (fallback: any tier when `anyTier`). */
function rollBond(ctx, bond, { anyTier = false } = {}) {
  return ctx.rollChess({ bond, maxTier: Math.max(1, ctx.shopLevel()) }) || (anyTier ? ctx.rollChess({ bond, maxTier: 6 }) : null);
}

// ---------------------------------------------------------------------------------------------------------------
// buff key → (params[], bandId) → hooks

const K = {};

K.prep_finish_char_bond_add_layer = (ps) => ({
  onPrepEnd(ctx) {
    const n = int(ps[0].layer, 0);
    if (n <= 0) return;
    const byTier = new Map();
    for (const p of ctx.board()) {
      if (!p || p.kind !== 'chess') continue;
      const t = p.tier ?? ctx.gd.tierOf(p.id);
      if (!byTier.has(t)) byTier.set(t, []);
      byTier.get(t).push(p);
    }
    for (const t of [...byTier.keys()].sort((a, b) => a - b)) {
      const p = ctx.rng.pick(byTier.get(t));
      for (const b of metaBonds(ctx, p)) ctx.addLayers(b, n, { requireActive: false, reason: 'band' });
    }
  },
});

K.band_first_self_refresh_present_char = (ps) => ({
  onRefresh(ctx) {
    const p = ps[0];
    if ((ctx.roundStats().refreshes || 0) > 2) return;
    const need = timesOf(p.count, 1);
    const idx = chessSlots(ctx);
    const slots = ctx.shopSlots();
    let have = idx.filter((i) => hasBond(ctx, slots[i].id, p.bond)).length;
    const others = ctx.rng.shuffle(idx.filter((i) => !hasBond(ctx, slots[i].id, p.bond)));
    for (const i of others) {
      if (have >= need) break;
      const id = rollBond(ctx, p.bond);
      if (!id) break;
      ctx.setShopSlot(i, { kind: 'chess', id });
      have++;
    }
  },
});

K.band_shop_refresh_copy_max_lv_char = () => ({
  onRefresh(ctx) {
    const slots = ctx.shopSlots();
    const idx = chessSlots(ctx);
    if (idx.length < 2) return;
    let best = -1;
    for (const i of idx) best = Math.max(best, ctx.gd.tierOf(slots[i].id));
    const src = ctx.rng.pick(idx.filter((i) => ctx.gd.tierOf(slots[i].id) === best));
    const dst = ctx.rng.pick(idx.filter((i) => i !== src));
    ctx.setShopSlot(dst, { kind: 'chess', id: slots[src].id, frozen: true });
  },
});

/**
 * 「追随者们」band_random · 好多委托！ `gain_band_skill_from_pool_in_prep {choice_event: skill_change_2}`
 * （业主 2026-11-13「策略追随者们不生效」—— 这条 key 在本树里一直没有 handler）。
 *
 * 官方原文：「每次进入休整期时，从 2 个随机指令中选择 1 个并替换当前指令」。
 * 候选池与替换动作在 match 侧（server/match/regimenCommands.js commandChoiceCandidates / applyCommandChoice），
 * 通过 ctx.offerCommandChoice 打开（同一条 personalChoice 通道：Ready 阻塞、超时自动选、快照与 invariants 都复用）。
 * 每回合只开一次：personalChoice 已存在时 offerCommandChoice 直接返回 OK 不夺走它。
 *
 * 为什么必须在 onPrepStart 而不是别处：原文是「进入休整期时」，而 ctx 在这个钩子里才拿到 ps 与 round。
 */
K.gain_band_skill_from_pool_in_prep = (ps) => ({
  onPrepStart(ctx) {
    if (typeof ctx.offerCommandChoice !== 'function') return;
    // 这张策略自己就一条 buff（skill_change_2 = 2 张候选）；有重复项时按第一个取。
    const n = int(ps[0]?.count, 2) || 2;
    ctx.offerCommandChoice(n);
  },
});

K.preparation_start_gain_chess_from_round = (ps) => ({
  onPrepStart(ctx) {
    for (const p of ps) {
      const id = p.chess ?? p.chess_id;
      if (ctx.round !== int(p.round, -1) || !id) continue;
      for (let k = 0; k < timesOf(p.count, 1); k++) grant(ctx, id, { requirePool: false, source: 'band' });
    }
  },
});

K.preparation_start_gain_chess_every_n_round = (ps) => ({
  onPrepStart(ctx) {
    for (const p of ps) {
      const n = int(p.round, 0);
      const id = p.chess ?? p.chess_id;
      if (n <= 0 || ctx.round % n !== 0 || !id) continue;
      for (let k = 0; k < timesOf(p.count, 1); k++) grant(ctx, id, { source: 'band' });
    }
  },
});

K.give_coin_in_round = (ps) => ({
  onIncome(ctx, ev) {
    for (const p of ps) if (ctx.round === int(p.round, -1)) ev.income = Math.max(0, int(p.coin, 0));
  },
});

K.prep_start_gain_chess_from_pool_in_round = (ps) => ({
  onPrepStart(ctx) {
    for (const p of ps) {
      if (ctx.round !== int(p.round, -1)) continue;
      for (let k = 0; k < timesOf(p.count, 1); k++) {
        const r = ctx.rollPool(p.pool);
        if (r) grant(ctx, r.id, { source: 'band' });
      }
    }
  },
});

K.band_coin_cost_gain_random_char_by_shop_level = (ps) => ({
  onSpend(ctx, ev) {
    const p = ps[0];
    const step = int(p.coin_cnt, 0);
    if (step <= 0 || !(ev.amount > 0)) return;
    let acc = ctx.incCounter('band:kirara:acc', ev.amount);
    let guard = 0;
    const limit = burstLimit(10000); // [ASSUMED] one spend cannot grant more than this many shop rolls
    while (acc >= step && guard++ < limit) { // loop-cap: coin_cnt
      acc = ctx.incCounter('band:kirara:acc', -step);
      for (let k = 0; k < timesOf(p.count, 1); k++) {
        const id = ctx.rollChess({ maxTier: Math.max(1, ctx.shopLevel()) });
        if (id) ctx.grantChess(id, { source: 'band' });
      }
    }
  },
});

// 佩佩 博学多通 "升级调度中心至2、4和6级后，获得1次特殊刷新：此次刷新出现的干员优先为<萨尔贡>干员": the special refresh is the
// player's next manual refresh, paid as usual — the text gives no 免费 (德克萨斯's trait says 「获得1次免费刷新」 for a free
// one), and the community report of 2026-10-06 「佩佩策略的特殊刷新也是要花钱的，不是免费」. Until 0.2.0 a free refresh came
// with it (blackboard `price` 0 read as its price) [ASSUMED: `cnt` / `price` 0 change nothing].
// ---------------------------------------------------------------------------------------------------------------
// act3（V3_1）改名的等价 key：官方下一季把同一批机制换了 buff key 名（参数名也跟着改），语义逐条对应，
// 所以这里**复用同一份实现**，只把参数映射过去 —— 两份实现会在某一天悄悄分叉，是这个仓库最不想要的那种重复。
//
//   shop_up_bond_refresh_once                  佩佩   升级到 lvlist 的某一级 → 下一次刷新必出 <bond>（原来是 cnt 次，act3 是 1 次）
//   round_buy_bond_char_price              {n}  休露丝 每回合前 n 次买 <bond> 干员价 = price
//   sell_char_swap_shop_char               {count} 巫恋  每回合前 count 次卖普通干员 → 与调度中心随机一格交换
//   buy_bond_char_gain_coin                {count,max_count} 玛恩纳 每买 1 名 <bond> 干员 → 下回合 +count（每回合至多 max_count）
//   refresh_shop_count_gain_coin_bond_char_chess {refresh_count,max_count} 贾维 每 refresh_count 次手动刷新 → 1 名 <bond> 干员
//   gain_bond_cnt_shop_up_discount         {count,value} 娜仁图亚 升级时已激活 <bond> 层数 ≥ count → 下次升级打折 value
// 参数名映射在每条别名里就地写清楚（左侧 act3 名，右侧 act2 名）。

/** act3 key → { base: act2 key, params(act3 参数) → act2 参数 }。 */
const ACT3_KEY_ALIASES = Object.freeze({
  shop_up_bond_refresh_once: {
    base: 'up_shop_next_refresh_must_present_bond_char',
    params: (p) => ({ ...p, lvlist: p.lvlist ?? '2,4,6' }),
  },
  round_buy_bond_char_price: {
    base: 'first_buy_in_round_char_price_change',
    params: (p) => ({ ...p, price: p.price ?? 1 }),
  },
  sell_char_swap_shop_char: {
    base: 'first_sell_char_chess_exchange_char_chess_in_shop',
    params: (p) => ({ ...p, count: p.count ?? 1 }),
  },
  buy_bond_char_gain_coin: {
    base: 'round_start_gain_coin_by_bond_char_chess_buy',
    params: (p) => ({ ...p, count: p.count ?? 1, max_count: p.max_count ?? 3 }),
  },
  refresh_shop_count_gain_coin_bond_char_chess: {
    base: 'refresh_shop_count_gain_coin_bond_char_chess',
    params: (p) => ({ ...p, refresh_count: p.refresh_count ?? 4, max_count: p.max_count ?? 1 }),
  },
});

K.up_shop_next_refresh_must_present_bond_char = (ps) => ({
  onLevelUp(ctx, ev) {
    const p = ps[0];
    if (!list(p.lvlist).map(Number).includes(ev.level)) return;
    ctx.incCounter('band:pepe:special', 1);
  },
  onRefresh(ctx) {
    if (ctx.counter('band:pepe:special') <= 0) return;
    ctx.incCounter('band:pepe:special', -1);
    const bond = ps[0].bond;
    const slots = ctx.shopSlots();
    for (const i of chessSlots(ctx)) {
      if (hasBond(ctx, slots[i].id, bond)) continue;
      const id = rollBond(ctx, bond);
      if (!id) break;
      ctx.setShopSlot(i, { kind: 'chess', id });
    }
  },
});

K.gain_bond_char_per_round = (ps) => ({
  onRoundStart(ctx) {
    const p = ps[0];
    const r0 = int(p.round, 1), every = Math.max(1, int(p.preround, 1));
    if (ctx.round < r0 || (ctx.round - r0) % every !== 0) return;
    for (let k = 0; k < timesOf(p.count, 1); k++) {
      const id = rollBond(ctx, p.bond, { anyTier: true });
      if (id) ctx.grantChess(id, { source: 'band' });
    }
  },
});

K.first_buy_in_round_char_price_change = (ps) => ({
  onPrice(ctx, ev) {
    const p = ps[0];
    if (ev.kind !== 'chess' || !hasBond(ctx, ev.id, p.bond)) return;
    if (ctx.counter('band:sciurus:r') === ctx.round) return;
    ctx.setPrice(Math.min(num(ev.price, 0), int(p.price, 1)));
  },
  onBuy(ctx, ev) {
    if (ev.kind === 'chess' && hasBond(ctx, ev.slot.id, ps[0].bond)) ctx.setCounter('band:sciurus:r', ctx.round);
  },
});

K.band_cost_coin_reach_cnt_gain_chess_from_pool = (ps) => ({
  onSpend(ctx, ev) {
    const p = ps[0];
    if (ctx.counter('band:paganini:done') > 0) return;
    const spent = ctx.incCounter('band:paganini:spent', Math.max(0, int(ev.amount, 0)));
    if (spent < int(p.coin_cnt, 0)) return;
    const r = ctx.rollPool(p.pool);
    if (r && grant(ctx, r.id, { source: 'band' })) ctx.setCounter('band:paganini:done', 1);
  },
});

/**
 * 余 【文火慢炖】 「第8回合开始时，若仅激活了1个盟约，使其增加36层；否则使所有已激活盟约增加12层」. The owner's decision of 2026-10-08
 * overrides PRTS here (下半/PRTS盟约记录: layers of a bond that shows none 「仍然对其生效」): a bond without layers — bonds.json
 * `noStack`: 绝技, 独行, 调和, 协防干员 — gets none. The count stays the sentence's (every active bond), so one active bond
 * that is such a bond means nothing is added, and with two active bonds a layered one still gets count2. Only this
 * strategy: 协防's 「使所有已激活的盟约层数」 (bonds/addon/meta.js) and 华法琳's 【重点监护】 keep adding to every bond they name.
 */
K.round_start_bond_check_gain_layer = (ps) => ({
  onRoundStart(ctx) {
    const p = ps[0];
    if (ctx.round !== int(p.round, -1)) return;
    const active = Object.entries(ctx.bonds()).filter(([, b]) => b && b.active).map(([id]) => id);
    const n = active.length === int(p.factioncount, 1) ? int(p.count1, 0) : int(p.count2, 0);
    for (const b of active) {
      if (ctx.gd.bond(b)?.noStack) continue;
      ctx.addLayers(b, n, { requireActive: true, reason: 'band' });
    }
  },
});

// 凯瑟琳 【定向投放】: "每次升级调度中心时，在调度中心刷新随机3件装备，可以选择并获得其中1件" (official activity_table
// aceffect_band_26: count 3, choice 1, pool pool_equip_kathe). The data exposes no cell limit; the once-per-match
// allowance is the official play behaviour (GitHub #677, upstream Forge 0.3.1 §36.22): once the player HAS a 突变细胞,
// this strategy's offers leave it out and keep their other choices (no shrinking the offer) — the take that sets the
// counter is server/match/player/prep.js pickReward. [ASSUMED] only a taken cell counts (shown / skipped ones do not),
// and 昆图斯's own grant is outside this allowance (it is not this strategy's pool).
K.up_shop_add_special_goods = (ps, bandId) => ({
  onLevelUp(ctx) {
    const p = ps[0];
    const cathy = bandId === 'band_cathy';
    const exclude = cathy && ctx.counter('band:cathy:cellTaken') ? mutationCellIds(ctx.gd) : null;
    const ids = rollItems(ctx, p.pool, timesOf(p.count, 3), exclude);
    if (ids.length) ctx.offerItems(ids, { source: cathy ? 'band:band_cathy' : 'band' });
  },
});

/**
 * 复奏 band_bonus · 二重奏 `promote_char_extra_award {n, count}`
 * （业主 2026-11-13「策略复奏也不生效」）：
 * 「每回合首次晋升精锐干员时，获得 1 次额外的晋升奖励」。
 *
 * 触发点：`onMerge`（干员晋升为精锐时 match 侧 dispatch 的那条），每回合只算**首次**（roundCounter）。
 * 「额外的晋升奖励」= 再开一次奖励选卡（pushRewardOffer），与晋升自己那次同一条通道 —— 于是 UI / 快照 / 冷却全一致。
 * n / count 官方都写 1：n = 每次给几份奖励卡，count = 每回合触发几次。
 */
K.promote_char_extra_award = (ps) => ({
  onMerge(ctx, ev) {
    if (!ev || ev.kind !== 'chess') return;
    const p = ps[0];
    const times = Math.max(1, int(p.count, 1));
    if (bumpRound(ctx, 'band:bonus:award') > times) return;
    for (let i = 0; i < Math.max(1, int(p.n, 1)); i++) ctx.pushRewardOffer('merge');
  },
});

/**
 * 全力熔铸 band_smith · 奥达 `prep_start_random_equip_in_round {round}`
 * （业主 2026-11-13 顺查发现本树没有实现）：
 * 「在第 3、6、9、12、14 回合进入休整期时获得 1 件当前调度中心等级的随机装备」。
 *
 * bb 只给了一个 round（3），其余回合写在官方描述里 —— 按描述列成 [round, 2×round, …] 直到 14：
 * 3 / 6 / 9 / 12 是 round 的倍数，14 是末回合（官方原文明确列出）。「当前调度中心等级」= ctx.shopLevel()。
 */
K.prep_start_random_equip_in_round = (ps) => ({
  onPrepStart(ctx) {
    // 数据里这条 key 是**五条** buff（round 3 / 6 / 9 / 12 / 14），每条带自己的 round ——
    // 所以按每条各自的 round 判，命中哪条就发几次（不是「由 3 推倍数」）。
    let n = 0;
    for (const p of ps) if (int(p.round, -1) === ctx.round) n++;
    if (!n) return;
    const lv = Math.max(1, int(ctx.shopLevel(), 1));
    for (let i = 0; i < n; i++) {
      const id = ctx.rollItem({ maxTier: lv, shopLevel: lv });
      if (id) ctx.grantItem(id, { source: 'band' });
    }
  },
});

/**
 * 量体裁衣 band_siracusa · 裁度 `n_round_refresh_cnt_gain_coin {round, refresh_count, coin}`
 * 「每回合首次主动刷新后获得 1 资金」。
 * round 在这里是「每 n 回合一次」的 n（官方 bb: round 1 = 每回合），refresh_count = 第几次刷新算数。
 */
K.n_round_refresh_cnt_gain_coin = (ps) => ({
  onRefresh(ctx) {
    const p = ps[0];
    const every = Math.max(1, int(p.round, 1));
    if (ctx.round % every !== 0) return;
    const need = Math.max(1, int(p.refresh_count, 1));
    if (bumpRound(ctx, 'band:siracusa:refresh') > need) return;
    const coin = int(p.coin, 0);
    if (coin > 0) ctx.addFunds(coin);
  },
});

/**
 * 自发制造 band_victoria · 洛洛 `buy_bond_char_cnt_gain_equip {count, count2} + bbStr.bond`
 * 「每购买 3 名【维多利亚】干员，获得 1 件随机装备（等阶不高于当前调度中心）」。
 * count = 每买几名给一次，count2 = 给几件。
 */
K.buy_bond_char_cnt_gain_equip = (ps) => ({
  onBuy(ctx, ev) {
    const p = ps[0];
    const bond = p.bond || 'victoriaShip';
    const id = ev && ev.piece ? ev.piece.id : null;
    if (!id || !hasBond(ctx, id, bond)) return;
    const need = Math.max(1, int(p.count, 1));
    if (bumpRound(ctx, 'band:victoria:bought') % need !== 0) return;
    const n = Math.max(1, int(p.count2, 1));
    const lv = Math.max(1, int(ctx.shopLevel(), 1));
    // 同一次购买只会走到这里一次，但**同一 tick 里的合并**（第 3 张凑齐 → 晋升）会让 onBuy 再看一遍，
    // 于是同一笔「每 3 名」的奖励会发两轮。用这个 key 记住「这一次计数已经发过」，保证每 3 名只给一次。
    const mark = `band:victoria:paid:${Math.floor(ctx.counter('band:victoria:bought') / need)}`;
    if (ctx.counter(mark) >= 1) return;
    ctx.setCounter(mark, 1);
    for (let i = 0; i < n; i++) {
      const got = ctx.rollItem({ maxTier: lv, shopLevel: lv });
      if (got) ctx.grantItem(got, { source: 'band' });
    }
  },
});

K.coin_carry_over = (ps) => ({
  onIncome(ctx, ev) {
    const p = ps[0];
    const cap = int(p.capital, 0), left = ctx.funds();
    if (cap <= 0 || left < cap) return;
    const bonus = Math.min(int(p.max, Infinity), Math.floor(left / cap) * int(p.interest, 0));
    if (bonus > 0) ev.income = int(ev.income, 0) + bonus;
  },
});

K.round_start_activate_char_chess_effect_in_board = (ps) => ({
  onRoundStart(ctx) {
    const p = ps[0];
    const event = p.event_type || 'SERVER_GAIN';
    const cands = ctx.board().filter((v) => v && v.kind === 'chess' && ctx.garrisonsOf(v.uid).some((g) => g.eventType === event));
    if (!cands.length) return;
    cands.sort((a, b) => (b.col - a.col) || (a.row - b.row));
    for (const v of cands.slice(0, timesOf(p.count, 1))) {
      if (event === 'SERVER_GAIN' && typeof garrisons.triggerGainEffects === 'function') garrisons.triggerGainEffects(ctx, v);
      else ctx.triggerGarrisons(v.uid, event);
    }
  },
});

K.first_sell_char_chess_exchange_char_chess_in_shop = (ps) => ({
  onSold(ctx, ev) {
    const piece = ev.piece;
    if (!piece || piece.kind !== 'chess' || !isNormalChess(ctx, piece.id)) return;
    if (roundCounter(ctx, 'band:vodfox') >= Math.max(1, int(ps[0].count, 1))) return;
    const slots = ctx.shopSlots();
    const idx = chessSlots(ctx);
    if (!idx.length) return;
    const i = ctx.rng.pick(idx);
    const got = ctx.grantChess(slots[i].id, { source: 'band' });
    if (!got) return;
    ctx.setShopSlot(i, { kind: 'chess', id: piece.id });
    ev.gain = 0;
    bumpRound(ctx, 'band:vodfox');
  },
});

K.round_start_gain_char_chess_in_shop_every_n_round = (ps) => ({
  onPrepStart(ctx) {
    const p = ps[0];
    const n = int(p.round, 0);
    if (n <= 0 || ctx.round % n !== 0) return;
    for (let k = 0; k < timesOf(p.count, 1); k++) {
      const idx = chessSlots(ctx);
      if (!idx.length) return;
      const i = ctx.rng.pick(idx);
      if (ctx.grantChess(ctx.shopSlots()[i].id, { source: 'band' })) ctx.setShopSlot(i, null);
    }
  },
});

K.round_start_gain_coin_by_bond_char_chess_buy = (ps) => ({
  onBuy(ctx, ev) {
    const p = ps[0];
    if (ev.kind !== 'chess' || !hasBond(ctx, ev.slot.id, p.bond)) return;
    const n = int(p.count, 1), max = int(p.max_count, Infinity);
    const used = roundCounter(ctx, 'band:mlynar');
    const add = Math.min(n, max - used);
    if (add <= 0) return;
    ctx.addPendingFunds(add);
    bumpRound(ctx, 'band:mlynar', add);
  },
});

K.refresh_shop_count_gain_coin_bond_char_chess = (ps) => ({
  onRefresh(ctx) {
    const p = ps[0];
    const every = int(p.refresh_count, 0);
    if (every <= 0) return;
    if (ctx.incCounter('band:chiave:refreshes', 1) % every !== 0) return;
    if (roundCounter(ctx, 'band:chiave') >= int(p.max_count, Infinity)) return;
    const id = rollBond(ctx, p.bond);
    if (id && ctx.grantChess(id, { source: 'band' })) bumpRound(ctx, 'band:chiave');
  },
});

K.preparation_start_add_special_goods_every_n_round = (ps) => ({
  onPrepStart(ctx) {
    const p = ps[0];
    const n = int(p.round, 0);
    if (n <= 0 || ctx.round % n !== 0) return;
    const ids = rollItems(ctx, p.pool, Math.min(bbCap('refresh_cnt'), Math.max(1, int(p.refresh_cnt, 2))));
    const choices = Math.min(bbCap('choice_cnt'), Math.max(1, int(p.choice_cnt, 1)));
    for (let k = 0; k < choices && ids.length; k++) ctx.offerItems(ids, { source: 'band' });
  },
});

// ---------------------------------------------------------------------------------------------------------------
// 鸭爵 “神秘顾客”: "从第5回合起，你和队友遭遇的部分敌人可能会替换为<鸭爵><高普尼克><流泪小子><圆仔>，击倒这些敌人者获得1资金奖励
// （包括联防阶段）". A global handler rewrites the battle spawn list of every alive player while the band is held by that
// player or a teammate: from round `round`, in the normal battle, the Final Assault and the Hidden Core (PRTS 卫戍协议：盟约
// 下半/PRTS盟约记录 鸭爵 备注 "每回合将有0~2名敌人被替换为上述敌人之一…且在最终回合和隐秘核心回合中仍然生效"; the 联防 phase
// replaces nothing: its enemies are leaks, which keep their bounty). ONE draw per round for every player (GitHub #839:
// 「每回合…被替换」, the key's `all_player`): min..max (0–2, uniform [ASSUMED]) ground enemies of the round's OWN wave
// (bounty units left out — they differ per player) from the `minweight`–`maxweight` share of that wave's units in time
// order, the leader and its parts left out of the share too [ASSUMED reading of the two weights] — any wave enemy but
// the leader, its parts and uncounted units —, drawn from a stream of its own (`ctx.seedFor('duck:<round>')`, no
// player's meta stream, the same in the previews), so all four players get the same count, the same units and the same
// enemies [ASSUMED: the same enemy for every player — the report says the same enemy is swapped]. Elites are eligible
// too [ASSUMED: the text names no rank; one rule for every battle; about two thirds of the leader rounds' escorts in that
// share are elites, so a NORMAL-only rule would leave most Final Assault halves without a candidate — ≈ 80 % instead of
// ≈ 36 % of the R14 pair-field halves over 40 seeds]. Flyers are never swapped [ASSUMED: the four are ground units and a
// FLY action's route is a FLY route]. A swapped unit becomes a random enemylist enemy (the act2 `_2` versions) at the
// replaced unit's time and route, worth DUCK_COINS to its killer (bounty, also in 联防). A pair boss field has one spawn
// list that its two players' handlers edit in turn; each player's 0–2 come from the enemies whose route ends on that
// player's half (`ev.side` + `ev.routes`, the half rule of the field's bounties, server/match/waves.js routeByMotion), the
// share taken over that half [ASSUMED: "你和队友遭遇的敌人" — the enemies heading for the player's own protection point;
// each official client simulates its own battle, docs/research/08 appendix A]. The originals never exist, so none of
// their death / kill / leak effects happen. Reaching the protection point costs 1 LP ("但进入保护目标点将减少1点目标生命值":
// the enemies' data lpr, tools/build-data.mjs). The swaps carry the spawn tag 'duck': their 隐匿 (流泪小子) comes back no
// sooner than 1 s after a block ends, not the official 0 s (content/enemies/helpers.js DUCK_STEALTH_RESTORE — the owner's
// decision of 2026-10-07, a deliberate deviation).

export const DUCK_BAND = 'band_ducklord';
/** "击倒这些敌人者获得1资金奖励" (the blackboard's `count` is 1 too). */
export const DUCK_COINS = 1;
/** Battle kinds the swap applies to (PRTS: the Final Assault and the Hidden Core too). */
const DUCK_KINDS = new Set(['normal', 'boss', 'hidden']);
/** Boss-field column between the left ('L') and the right ('R') player's half (the goals are at cols 2–3 / 17). */
const BOSS_MID_COL = (GEO.BOSS_RECT.c0 + GEO.BOSS_RECT.c1) / 2;

function duckParams(bandId = DUCK_BAND) {
  for (const b of buffsOf(bandRecord(bandId))) if (b.key === 'round_start_all_player_change_enemy_2') return b.p;
  return null;
}

/**
 * The identity of a wave unit: its action (`actionIndex`, server/match/waves.js), else the spec's place among the list's
 * own specs. Two players' lists differ in their bounty units and in the re-timing around them, so the identity has to be
 * the action the wave sent, never a list position.
 */
const unitAction = (s, pos) => (Number.isInteger(s.actionIndex) ? s.actionIndex : '#' + pos);
/** A spawn the swap never counts as the wave's own: bounty units (one list per player) and earlier swaps. */
const notOwn = (s) => !s || s.tag === 'bounty' || s.tag === 'duck';

/**
 * The round's swaps (exported for tests): `{ action, k, enemyKey }` — the k-th unit of a wave action becomes enemyKey.
 * Drawn from `base`, the round's own wave (no bounty units: they differ per player), so every player who uses the same
 * `rng` stream on the same wave gets the same count, the same units and the same 鸭爵 enemies (GitHub #839). `side`
 * ('L' | 'R', a pair boss field) limits the draw to the units whose route (`routes[routeIndex]`) ends on that half.
 */
export function duckPicks(gd, rng, base, p, { routes = null, side = null } = {}) {
  const ducks = list(p.enemylist).filter((k) => gd.enemy(k));
  if (!ducks.length || !Array.isArray(base)) return [];
  const lo = Math.max(0, int(p.min, 0)), hi = Math.max(lo, int(p.max, lo));
  const want = lo + rng.int(hi - lo + 1);
  if (want <= 0) return [];
  const half = side === 'L' || side === 'R';
  const onHalf = (s) => {
    if (!half) return true;
    const r = Array.isArray(routes) ? routes[s.routeIndex] : null;
    const c = r && Array.isArray(r.end) ? Number(r.end[1]) : NaN;
    return side === 'R' ? c > BOSS_MID_COL : c < BOSS_MID_COL;
  };
  // one entry per enemy of the wave (split multi-count specs), in spawn-time order
  const flat = [];
  const seen = new Map();
  let pos = -1;
  for (let i = 0; i < base.length; i++) {
    const s = base[i];
    if (notOwn(s)) continue;
    pos++;
    const action = unitAction(s, pos);
    const cnt = Math.max(1, int(s.count, 1));
    const k0 = seen.get(action) ?? 0;
    seen.set(action, k0 + cnt);
    // the leader and its parts are not in the share either [ASSUMED: the client never sends the leader's action to the
    // server (waves.js templateSpawns), so a draw for every player sees the escorts only; it also keeps a pair field's
    // two halves alike — the leader's route ends on one of them]
    if (!onHalf(s) || s.tag === 'boss' || s.tag === 'part') continue;
    for (let k = 0; k < cnt; k++) flat.push({ i, action, k: k0 + k, t: num(s.time, 0) + k * num(s.interval, 0) });
  }
  flat.sort((a, b) => a.t - b.t || a.i - b.i || a.k - b.k);
  const w0 = num(p.minweight, 0), w1 = num(p.maxweight, 1);
  const n = flat.length;
  const ok = flat.filter((f, j) => {
    const s = base[f.i];
    const e = gd.enemy(s.enemyKey);
    const frac = n > 1 ? j / (n - 1) : 0;
    return !s.tag && s.countInTotal !== false && e && e.rank !== 'BOSS' && !e.notCountInTotal && e.stats?.motion !== 'FLY'
      && frac >= w0 - 1e-9 && frac <= w1 + 1e-9;
  });
  return rng.shuffle(ok).slice(0, want).map((f) => ({ action: f.action, k: f.k, enemyKey: rng.pick(ducks) }));
}

/**
 * Apply the round's swaps to a player's spawn list in place (exported for tests): the k-th own unit of each picked
 * action — counted over the list's own specs of that action in list order, so a run re-timed around bounty units
 * (server/match/waves.js withBounties) still finds it — becomes the swap at that player's own time and route. Returns
 * the swaps.
 */
export function applyDuckPicks(spawns, picks, ownerPlayerId) {
  if (!Array.isArray(spawns) || !picks.length) return [];
  const byAction = new Map();
  for (const pk of picks) { if (!byAction.has(pk.action)) byAction.set(pk.action, new Map()); byAction.get(pk.action).set(pk.k, pk.enemyKey); }
  const seen = new Map();
  const out = [];
  const next = [];
  let pos = -1;
  for (const s of spawns) {
    if (notOwn(s)) { if (s) next.push(s); continue; }
    pos++;
    const action = unitAction(s, pos);
    const cnt = Math.max(1, int(s.count, 1));
    const k0 = seen.get(action) ?? 0;
    seen.set(action, k0 + cnt);
    const ks = byAction.get(action);
    if (!ks || ![...ks.keys()].some((k) => k >= k0 && k < k0 + cnt)) { next.push(s); continue; }
    const one = (j) => ({ ...s, mods: s.mods ? { ...s.mods } : undefined, count: 1, interval: 0, time: num(s.time, 0) + j * num(s.interval, 0) });
    for (let j = 0; j < cnt; j++) {
      const key = ks.get(k0 + j);
      if (key == null) { next.push(one(j)); continue; } // the unreplaced copies of a multi-count spec, at their own times
      const d = { ...one(j), enemyKey: key, tag: 'duck', bounty: { coins: DUCK_COINS, ownerPlayerId } };
      if (d.mods) delete d.mods.slot;
      out.push(d);
    }
  }
  spawns.length = 0;
  spawns.push(...next, ...out);
  return out;
}

/**
 * Rewrite `spawns` in place (exported for tests): draw the swaps with `rng` (default `ctx.rng`) from `base` (default:
 * `spawns` without its bounty units and earlier swaps) and apply them. Returns the replaced spawn specs.
 */
export function duckReplace(ctx, spawns, p, ownerPlayerId, { routes = null, side = null, base = null, rng = ctx.rng } = {}) {
  if (!Array.isArray(spawns)) return [];
  const src = Array.isArray(base) ? base : spawns.filter((s) => !notOwn(s));
  return applyDuckPicks(spawns, duckPicks(ctx.gd, rng, src, p, { routes, side }), ownerPlayerId);
}

const duckGlobal = {
  onBattleStart(ctx, ev) {
    if (!ev || !DUCK_KINDS.has(ev.kind) || !Array.isArray(ev.spawns)) return;
    const holder = [ctx, ...ctx.teammates()].find(t => (t.gd.band(t.bandId())?.effectRef ?? t.bandId()) === DUCK_BAND);
    if (!holder) return;
    const p = duckParams(holder.bandId());
    if (!p || ctx.round < int(p.round, 1)) return;
    // ONE draw per round for every player (GitHub #839): a stream of its own from the match seed — no player's meta
    // stream, and the same in the stats preview and the bot rehearsals — over the round's own wave (`ev.waveSpawns` when
    // the field names it, else the list without its bounty units: they differ per player), so the whole team gets the
    // same count, the same units and the same 鸭爵 enemies.
    const rng = typeof ctx.seedFor === 'function' ? createRng(ctx.seedFor('duck:' + ctx.round)) : ctx.rng;
    duckReplace(ctx, ev.spawns, p, ctx.playerId, { routes: ev.routes, side: ev.side, base: Array.isArray(ev.waveSpawns) ? ev.waveSpawns : null, rng });
  },
};

// ---------------------------------------------------------------------------------------------------------------

/** Merge hook objects (same hook → called in order). */
function merge(parts) {
  const out = {};
  for (const h of parts) {
    for (const [name, fn] of Object.entries(h)) {
      if (typeof fn !== 'function') continue;
      const prev = out[name];
      out[name] = prev ? function merged(ctx, ev) { prev(ctx, ev); fn(ctx, ev); } : fn;
    }
  }
  return out;
}

/** Hooks of one band (null when it has no prep effect). */
export function bandMetaHandler(bandId) {
  const groups = new Map();
  for (const b of buffsOf(bandRecord(bandId))) {
    if (!b.key) continue;
    // act3 改名的等价 key：解析成 act2 的那一份实现，参数就地映射（见 ACT3_KEY_ALIASES）
    const alias = ACT3_KEY_ALIASES[b.key] || null;
    const impl = alias ? alias.base : b.key;
    if (!K[impl]) continue;
    if (!groups.has(impl)) groups.set(impl, []);
    groups.get(impl).push(alias ? alias.params(b.p) : b.p);
  }
  if (!groups.size) return null;
  return merge([...groups].map(([k, ps]) => K[k](ps, bandId)));
}

export function registerMeta(registry) {
  for (const id of Object.keys(gameData().bands || {})) {
    const h = bandMetaHandler(id);
    if (h) registry.band(id, h);
  }
  registry.global('bands_ducklord', duckGlobal);
}