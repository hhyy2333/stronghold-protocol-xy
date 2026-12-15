// server/sim/content/bonds/addon/meta.js — prep side of the add-on bonds (research 02 §3.14–§3.17, §3.20).
//
//   助力 deputShip  onPrepEnd: every currently active bond +`layer` (tier 2 = 3 助力 by name or elite state:
//                  +`more_layer`) — buff bond_activated_add_layer
//   远见 visiShip   **act3 语义**（卫戍协议规程 V3_1 · bondInfoDict.visiShip.desc 逐字）：
//                    · <每叠加10层> 获得一次 2 资金（bond_layer_gain_coin）
//                    · <首次达到80层> 所有【远见】干员购买价格 永久 -1 资金
//                    · <首次达到150层> 所有【远见】干员购买价格 **额外** 永久 -1 资金（累计 -2）
//                  ⇒ onPrice 只给【远见】干员打折，减 **discount × t**（t = 已达成档数 0/1/2）；
//                    **非远见干员始终 0 折**。act2 的「150 层改为调度中心内所有干员 -1（替换 80 层那档）」
//                    已作废（见 onPrice 的注释）。
//   奇迹 miraShip   **act3 语义**（bondInfoDict.miraShip.desc）：
//                    · 刷新调度中心时有 p = min(1, baseprob + prob·L) 概率使下次刷新不消耗资金
//                      （bond_refresh_shop_next_free；prob 由数据层换成 0.003）
//                    · <首次达到100层> 调度中心刷新时**至少出现一名等同于当前调度中心等级**的干员
//                      （bond_layer_shop_same_tier { layer: 100 }）
//                  ⇒ 旧的「每 100 层 +20 资金」（bond_layer_gain_coin）**已删除**：act3 的奇迹没有这条。
//   投资人          ×2 / ×3 "获得时" garrisons: EffectDispatcher.investRepeat (server/match/effectsMeta.js).
//   调和            +1 member count for core bonds: server/match/bondsMeta.js.
//
// Milestones read the persistent layers and pay only while the bond is active; payouts owed for layers gained while it
// was inactive ("无需激活" sources) are caught up as soon as it lights up (research 02 §8 Q7 [ASSUMED]): the onActiveBonds
// hook of the recompute that activated it — a hand gain, a temp → hand move, an effect — like 维多利亚's hammers (the
// maintainer's report of 2026-10-15 for the hammer; [ASSUMED] the same timing for these funds and 远见's discount latch,
// which share its rule), and the other hooks below catch up anything a capped nested dispatch skipped.
// Funds earned after the prep phase ended (助力 / 寒檀 / 号角 … prep-end layers — the match wipes leftover funds right
// after onPrepEnd) are paid as pending funds, credited at the next round start, so "获得…资金" is never silently lost
// [ASSUMED]; `global:bondaddon_prepend` (first in every dispatch) marks the round whose prep has ended.
// 远见's −1 (「购买价格永久-1资金」) has no floor but 0: a price of 1 (至简 / 红豆's 购买价格为1 特质, run first on onPrice;
// 休露丝's first 谢拉格) becomes 0 — the text names none (owner's decision 2026-10-04; before 0.1.3 research 02 §3.15
// assumed 1).
// Latched state lives in player counters (prefix `bondaddon:`); onPrice only reads them (pure).

import { msg, dn } from '../../../../../shared/i18n.js';

const C_VISI_PAID = 'bondaddon:visi:paid';
/** 远见折扣已达成档数 0/1/2（80 层第一档、150 层第二档）。hextech 的远见透支也读它。 */
const C_VISI_DISC = 'bondaddon:visi:disc';
const C_PREP_ENDED = 'bondaddon:prepEndedRound';
/** Hooks on which owed milestones are caught up (besides the bond's own onLayers): onActiveBonds when the bond lights up. */
const SETTLE_HOOKS = Object.freeze(['onActiveBonds', 'onRoundStart', 'onPrepStart', 'onPrepEnd', 'onBuy', 'onGain', 'onSold', 'onMerge']);

const n = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** `{ ...bb, ...bbStr }` of a bond buff from the match data (ctx.data), or {}. */
function buff(ctx, bondId, key) {
  const rec = ctx.data && ctx.data.bonds ? ctx.data.bonds[bondId] : null;
  for (const b of (rec && Array.isArray(rec.buffs) ? rec.buffs : [])) {
    if (b && b.key === key) return { ...(b.bb || {}), ...(b.bbStr || {}) };
  }
  return {};
}

/** Pay "every `layer` layers +`count` funds" up to the current layers (only while active). */
function settleCoins(ctx, bondId, counterKey, label) {
  if (!ctx.bondActive(bondId)) return 0;
  const p = buff(ctx, bondId, 'bond_layer_gain_coin');
  const step = n(p.layer), count = n(p.count);
  if (!(step > 0) || !(count > 0)) return 0;
  const due = Math.floor(ctx.layers(bondId) / step);
  const paid = ctx.counter(counterKey);
  if (due <= paid) return 0;
  ctx.setCounter(counterKey, due);
  const gain = (due - paid) * count;
  if (prepEnded(ctx)) {
    ctx.addPendingFunds(gain);
    ctx.toast(msg('【{label}】层数达成，下回合开始时获得{gain}资金', { label: dn(label), gain }), 'info');
  } else {
    ctx.addFunds(gain, `bond:${bondId}`);
    ctx.toast(msg('【{label}】层数达成，获得{gain}资金', { label: dn(label), gain }), 'info');
  }
  return gain;
}

/** True between this round's onPrepEnd and the end of its PREP phase (leftover funds are about to be wiped). */
const prepEnded = (ctx) => ctx.phase === 'PREP' && ctx.counter(C_PREP_ENDED) === ctx.round;

/**
 * 远见的折扣档位（act3）：80 层第一档、150 层第二档，**只在跨过时 latch 一次**（永久）。
 * 与 act2 的差别：150 层不再是「改为全体干员 -1」，而是「【远见】干员再 -1」 ⇒ 这里只记**档数**（0/1/2），
 * 折扣怎么用是 onPrice 的事（见那里）。两档的文案也各自写清「额外」。
 */
function latchVisiDiscount(ctx) {
  if (!ctx.bondActive('visiShip')) return;
  const p = buff(ctx, 'visiShip', 'bond_multi_layer_char_goods_price_bond_discount');
  const L = ctx.layers('visiShip');
  const cur = ctx.counter(C_VISI_DISC);
  const t = L >= n(p.layer2, Infinity) ? 2 : L >= n(p.layer1, Infinity) ? 1 : 0;
  if (t > cur) {
    ctx.setCounter(C_VISI_DISC, t);
    ctx.toast(t >= 2 ? '【远见】远见干员购买价格额外永久降低' : '【远见】远见干员购买价格永久降低', 'info');
  }
}

function visiSettle(ctx) {
  settleCoins(ctx, 'visiShip', C_VISI_PAID, '远见');
  latchVisiDiscount(ctx);
}

/**
 * 奇迹的「同阶保底」（act3「<首次达到100层>调度中心刷新时至少出现一名等同于当前调度中心等级的干员」）。
 *
 * 落点：onRefresh —— 就是「刷新调度中心」这一刻（economy.js refresh() 在 rollShop 之后派发它）。引擎里原先没有
 * 任何「保底某阶」的通道（builtinMeta.js 的 rollSameBond 是**同盟约**，不是同阶），所以这里补一条受控的：
 *   1. 先把本次货架上**未售出**的干员槽读出来；
 *   2. 只要其中已经有一名 `tierOf(id) === shopLevel` 的干员就什么都不做（「至少一名」不是「每次都塞一名」）；
 *   3. 否则用**同一个 rng、同一份池、同样的可见/库存过滤**抽一名该阶干员 —— 即 ctx.rollChess({ tier })，
 *      与商店自己那一抽（PlayerState.`_rollChessSlot` → `pool.roll(rngShop, { maxTier })`）走同一条
 *      SharedPool.`roll`（含玩家自己的自选库存 extra，DRY：池里该阶没货就抽不到，返回 null ⇒ 这一档不保底）；
 *      **不碰 Math.random**（ctx.rng 就是本局的 meta 流）；
 *   4. 替换掉一个槽：ctx.setShopSlot —— 与 band_shop_refresh_copy_max_lv_char / 寻呼模块 同一条写槽原语
 *      （basePrice 由 GameData 按 id 重算，sold 复位，frozen 跟随当次刷新）。
 * 多出来的槽位替换是**确定性的**：被换掉的槽由 ctx.rng.pick 在未售出干员槽里选（同一个 rng，可复现）。
 *
 * [ASSUMED] ① 只认**手动/免费刷新**（onRefresh 这一刻）；回合开始的那次 rollShop 不是玩家做的「刷新」，
 * 不派发 onRefresh，所以不保底。② 「等同于当前调度中心等级」= tierOf(id) === shop.level（官方
 * shopLevelDataDict 的阶就是干员 tier）。③ 被替换的是随机一个未售出干员槽（官方没给挑槽规则）。
 * @returns {boolean} 是否替换了货架上的一个槽
 */
function miraSameTier(ctx) {
  if (!ctx.bondActive('miraShip')) return false;
  const need = n(buff(ctx, 'miraShip', 'bond_layer_shop_same_tier').layer, 100);
  if (!(ctx.layers('miraShip') >= need)) return false;
  const level = ctx.shopLevel();
  const slots = ctx.shopSlots();
  /** 未售出的干员槽下标。 */
  const idx = [];
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (s && s.kind === 'chess' && !s.sold) idx.push(i);
  }
  if (!idx.length) return false;
  if (idx.some((i) => ctx.gd.tierOf(slots[i].id) === level)) return false;
  const id = ctx.rollChess({ tier: level, filter: (x) => !!ctx.gd.chess(x) });
  if (!id) return false;
  const slot = ctx.rng.pick(idx);
  if (slot == null) return false;
  if (!ctx.setShopSlot(slot, { kind: 'chess', id })) return false;
  ctx.toast(msg('【奇迹】本次刷新出现一名{tier}阶干员', { tier: level }), 'info');
  return true;
}

/** A handler object running `fn(ctx)` on every catch-up hook and on the bond's own layer gains. */
function settler(bondId, fn) {
  const h = { onLayers(ctx, ev) { if (ev && ev.bondId === bondId) fn(ctx); } };
  for (const hook of SETTLE_HOOKS) h[hook] = (ctx) => fn(ctx);
  return h;
}

export function registerMeta(registry) {
  registry.global('bondaddon_prepend', {
    onPrepEnd(ctx) { ctx.setCounter(C_PREP_ENDED, ctx.round); },
  });

  registry.bond('deputShip', {
    onPrepEnd(ctx) {
      const me = ctx.bond('deputShip');
      if (!me || !me.active) return;
      const p = buff(ctx, 'deputShip', 'bond_activated_add_layer');
      const add = me.tier >= 2 ? n(p.more_layer, n(p.layer)) : n(p.layer);
      if (!(add > 0)) return;
      const active = Object.entries(ctx.bonds()).filter(([, b]) => b && b.active).map(([id]) => id);
      for (const id of active) ctx.addLayers(id, add, { requireActive: true, reason: 'bond:deputShip' });
    },
  });

  registry.bond('visiShip', {
    ...settler('visiShip', visiSettle),
    /**
     * act3：【远见】干员的购买价格永久 -1（80 层）／额外再 -1（150 层）⇒ 减 **discount × t**。
     *
     * 与 act2 的差别（本函数 2026-11-15 改）：act2 在 t ≥ 2 时把折扣扩大到**调度中心内所有干员**（替换掉 80 层那档），
     * act3 的 150 层是「所有【远见】干员的购买价格**额外**永久-1」—— 作用域一直是【远见】干员自己，只是再减 1。
     * ⇒ 非【远见】干员在任何档位都是 0 折；【远见】干员按 t 累计 -(discount × t)。
     * 这条是 server/sim/content/hextech.js 远见透支（foresightDebt）判「这笔购买真的吃到远见折扣了吗」的同一判据，
     * 那边也按 t ≥ 2 仍要求是远见成员（见那里的注释）。
     */
    onPrice(ctx, ev) {
      if (!ev || ev.kind !== 'chess') return;
      const t = ctx.counter(C_VISI_DISC);
      if (t <= 0) return;
      const p = buff(ctx, 'visiShip', 'bond_multi_layer_char_goods_price_bond_discount');
      const disc = n(p.discount);
      if (!(disc > 0)) return;
      const rec = ctx.chessRecord(ev.id);
      if (!rec || !Array.isArray(rec.bonds) || !rec.bonds.includes(p.bond || 'visiShip')) return; // 非远见干员：不打折
      ctx.modifyPrice(-disc * t); // never below 0 (ctx.modifyPrice); 1 → 0 like any price (owner's decision 2026-10-04)
    },
  });

  // act3 的奇迹没有资金里程碑（旧的 bond_layer_gain_coin / 「每 100 层 +20 资金」已删除），所以这里不再挂 settler。
  registry.bond('miraShip', {
    onRefresh(ctx, ev) {
      // ev.trigger = 特质触发的「特殊刷新」（SERVER_REFRESH_SHOP），不是玩家做的刷新：act3 的两条都不该吃它
      if (!ev || ev.trigger || !ctx.bondActive('miraShip')) return;
      const p = buff(ctx, 'miraShip', 'bond_refresh_shop_next_free');
      const chance = Math.max(0, Math.min(1, n(p.baseprob) + n(p.prob) * ctx.layers('miraShip')));
      if (ctx.grantFreeRefresh(0) <= 0 && ctx.rng() < chance) {
        ctx.grantFreeRefresh(1);
        ctx.toast('【奇迹】下次刷新不消耗资金', 'info');
      }
      // <首次达到100层>：本次货架至少一名 = 当前调度中心等级的干员
      miraSameTier(ctx);
    },
  });
}
