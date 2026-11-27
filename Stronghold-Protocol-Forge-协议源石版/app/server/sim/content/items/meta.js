// server/sim/content/items/meta.js — prep side of the items (docs/META.md registry API).
//
// The engine built-ins (server/match/builtinMeta.js) already implement most consume-on-equip items and Arts from the
// concrete item's params; they are reviewed and kept (盟约之币, 骑士储蓄罐, 随身身份牌, 精打细算玩偶, 简易通讯机 (tier ≤
// shop level), 见钱眼开玩偶, 人事部文档 (cap 9), 博士投影 (golden now / normal at the next round start), 拟态物质, 信标,
// 商业包装方案 (count from the concrete record: 8 / golden 7), 突变细胞 (after the battle the carrier is destroyed, its
// equipment — the cell too, which is not consumed (player feedback after 0.1.0) — returns to the hand, then a NORMAL
// random tier+1 operator, max 6, is gained into the hand, not onto the carrier's tile (PR #2)). The Arts' rangeGrid
// (画卷 = placed tile + the tile in front) and the per-round limit are engine rules.
// Overridden / added here (a built-in, when present, is wrapped — never re-implemented):
//   画卷         the copy keeps the target's items; a copied normal item that pairs with an owned one merges and the
//               golden stays in the hand (the built-in equipped the merged golden on the copy, and its live loop over
//               the target's items skipped the item after a merge)
//   紧急调度券   a shop operator leaves its slot only when it was actually granted (built-in cleared the slot first)
//   寻呼模块     the special refresh shows `refresh_cnt` DIFFERENT operators (fewer when the pool has no more)
//   教鞭       trap_create_self_choice {choice_event: hunter_band_1, choiceType PERSONAL_CHOOSE}: a personal choice of
//               one of THREE 战术特训 cards (choices.json cards.bounty payout `perfect`, e.g. 战术特训·飞行I "若各自行动阶段就
//               达成完美作战，获得1资金") whose enemy the mode can field — PRTS 卫戍协议：盟约 下半/PRTS盟约记录 §法术 教鞭
//               "使用后销毁，于3个战术特训的悬赏任务中选择一项", §机变阶段 "※以下悬赏任务仅由法术教鞭生成", and 杜宾 加练！
//               "<教鞭>：使用后为下场战斗添加额外敌人，若自身战斗完美作战可获得资金". onArt → ctx.offerBountyChoice
//               (Match.offerBountyChoice): the three cards go to the owner alone, who confirms one inside the PREP
//               (g.choice with the offer's id); the prep's deadline or an AI seat resolves it (docs/META.md §2.5). Until
//               0.2.2 the engine took one of the three at random (user playtest #6 item 4 review; the built-in drew any
//               tier ≤ II kill bounty, and research 04 §7 [ASSUMED] the band family `enemyeffect_b_*`).
//   “神秘顾客”  the same trap_create_self_choice ("选择一项特殊悬赏任务"; no band grants it in act2, research 04, and PRTS
//               lists no pool): still [ASSUMED simplification] 3 band bounties `enemyeffect_b_*` (research 04 §7 [ASSUMED]:
//               "adds 1 enemy to your next battle, killer gets `coin` funds") whose enemy can appear in the mode, one of them
//               taken at random; the built-in runs when the family is empty.
//   “神秘顾客”  trap_disney_special: when actively destroyed, +count funds and the Art passes to the next alive player
//               (seat order, cyclic)
//   天师古鼎     equip_with_another_gain_coin_when_gain_char: a 【炎】 carrier also holding 炎国短刀 (either quality)
//               gains `count` funds every time the player gains an operator, at most `max` times per round per item

import { itemKeyOf, isCoreBond } from '../support/index.js';
import { metaBonds } from '../support/meta.js';
import { msg, dn } from '../../../../shared/i18n.js';

const int = (v, d = 0) => (Number.isFinite(v) ? Math.trunc(v) : d);

/** Params `{ ...bb, ...bbStr }` of the concrete record's buff with official key `key` (null when absent). */
function buffP(ctx, itemId, key) {
  const rec = itemId ? ctx.gd.item(itemId) : null;
  for (const b of (rec && Array.isArray(rec.buffs) ? rec.buffs : [])) if (b && b.key === key) return { ...(b.bb || {}), ...(b.bbStr || {}) };
  return null;
}

/** 【X】盟约干员 on the prep side: own bonds + 变形同构体 grants, or 调和 (maniShip) members while both bonds are active. */
function pieceIsMember(ctx, piece, bondId) {
  const bonds = metaBonds(ctx, piece);
  if (bonds.includes(bondId)) return true;
  return bonds.includes('maniShip') && isCoreBond(bondId) && ctx.bondActive('maniShip') && ctx.bondActive(bondId);
}

/** Cards drawn before “神秘顾客” takes one at random. */
const OFFER_SIZE = 3;
/** cards.bounty entries matching `test` whose enemy can appear in this mode. */
function bountyCards(ctx, test) {
  const all = ctx.data && ctx.data.choices && ctx.data.choices.cards && Array.isArray(ctx.data.choices.cards.bounty) ? ctx.data.choices.cards.bounty : [];
  const inactive = ctx.gd.inactiveEnemies instanceof Set ? ctx.gd.inactiveEnemies : new Set();
  return all.filter((c) => c && test(c) && ctx.gd.enemy(c.enemyKey) && !inactive.has(c.enemyKey));
}
/** The 战术特训 cards (perfect payout: the chooser's own phase perfect) — what 教鞭 offers. */
const isTraining = (c) => c.payout === 'perfect';
/** The band bounty family `enemyeffect_b_*` — what “神秘顾客” offers [ASSUMED]. */
const isBandBounty = (c) => /^enemyeffect_b_\d+$/.test(String(c.effectId));

function wrap(registry, key, hooks) {
  const base = registry.get(`item:${key}`) || {};
  registry.item(key, { ...base, ...hooks(base) });
}

export function registerMeta(registry) {
  // 紧急调度券 — use_equip_reward_random_char_chess_in_shop {count}
  wrap(registry, 'chess_item_2_02_e', () => ({
    onEquip(ctx, ev) {
      const p = buffP(ctx, ev.item && ev.item.id, 'use_equip_reward_random_char_chess_in_shop') || {};
      const n = Math.max(1, int(p.count, 1));
      const tried = new Set();
      for (let k = 0; k < n; k++) {
        const slots = ctx.shopSlots();
        const idx = slots.map((s, i) => (s && s.kind === 'chess' && !s.sold && !tried.has(i) ? i : -1)).filter((i) => i >= 0);
        if (!idx.length) break;
        const i = ctx.rng.pick(idx);
        const got = ctx.grantChess(slots[i].id);
        if (got) ctx.setShopSlot(i, null);
        else { tried.add(i); k--; }
      }
    },
  }));

  // 寻呼模块 — use_equip_reward_special_goods_char_chess {refresh_cnt, choice_cnt}
  wrap(registry, 'chess_item_4_01_e', () => ({
    onEquip(ctx, ev) {
      const p = buffP(ctx, ev.item && ev.item.id, 'use_equip_reward_special_goods_char_chess') || {};
      const n = Math.max(1, int(p.refresh_cnt, 3));
      const bonds = new Set(ctx.pieceBonds(ev.target.uid));
      const maxTier = ctx.shopLevel();
      const shares = (id) => { const c = ctx.gd.chess(id); return !!(c && Array.isArray(c.bonds) && c.bonds.some((b) => bonds.has(b))); };
      const ids = [];
      for (let k = 0; k < n; k++) {
        // never the same operator twice (user playtest #6 item 19): fewer cards when the pool has no other one
        const id = ctx.rollChess({ maxTier, filter: (x) => shares(x) && !ids.includes(x) });
        if (id) ids.push(id);
      }
      if (ids.length) ctx.offerChess(ids, { source: 'item' });
      // nothing to offer (e.g. 缪尔赛思's 调和 below shop level 6): still destroyed — say why (GitHub #401, builtinMeta toastNothing)
      else ctx.toast(msg('{who}：没有可获得的同盟约干员', { who: dn(ctx.gd.item(ev.item?.id)?.name || '') }), 'warn');
    },
  }));

  // 教鞭 — trap_create_self_choice {choice_event}: the server keeps the offered 战术特训 cards until confirmed.
  wrap(registry, 'chess_item_6_03_m', () => ({
    onArt(ctx, ev) {
      const result = ctx.offerBountyChoice(bountyCards(ctx, isTraining), ev.item.id);
      if (!result.ok) { ev.error = result.error; ev.detail = result.detail; }
    },
  }));

  // “神秘顾客” — a random band bounty (enemyeffect_b_*).
  wrap(registry, 'chess_item_6_01_m', (base) => ({
    onArt(ctx, ev) {
      const cards = bountyCards(ctx, isBandBounty);
      if (!cards.length) { if (typeof base.onArt === 'function') base.onArt.call(base, ctx, ev); return; }
      const offer = ctx.rng.shuffle(cards.slice()).slice(0, OFFER_SIZE);
      const card = ctx.rng.pick(offer);
      if (!card || !ctx.addBounty(card)) { ev.error = 'BAD_TARGET'; ev.detail = 'no bounty available'; }
    },
  }));

  // 画卷 — trap_copy_front_char: copy the operator in range (elite status included) and its equipment. The copied items
  // are gained unequipped, like any gained item — the hand, overflow temp, destroyed with the usual toast when both are
  // full — never put on the copy (PRTS 画卷 备注 "使用后销毁，获得的装备为未装备状态"; until 0.2.2 a copied item that did
  // not merge was equipped onto the copy). A copied normal item that completes a pair with an owned one merges at once,
  // the golden in the hand (research 04 addendum "两个同名道具（无论是否被装备）会自动合并…并自动返回整备区"). A copy that
  // completes a three-copy merge (GitHub #389, PR #390): the promotion returns the copies' equipment to the hand too
  // (PRTS 帮助 "在失去该干员（…合并等）…时自动卸除"), so the elite wears nothing and a copied normal item merges with the
  // returned original.
  wrap(registry, 'chess_item_6_02_m', () => ({
    onArt(ctx, ev) {
      const target = (ev.targets || []).find((p) => p && p.kind === 'chess');
      if (!target) { ev.error = 'BAD_TARGET'; ev.detail = 'no operator in range'; return; }
      // snapshot before the gain: a gain that completes a merge consumes the target and empties `target.items`, and an
      // item merge detaches the original's copy from `target.items` while we iterate (the built-in's live loop then
      // skipped the next item)
      const itemIds = (target.items || []).map((it) => it.id);
      const copy = ctx.grantChess(target.id, { requirePool: false, source: 'item:chess_item_6_02_m' });
      if (!copy) { ev.error = 'HAND_FULL'; return; }
      for (const itemId of itemIds) ctx.grantItem(itemId, { source: 'item:chess_item_6_02_m' });
    },
  }));

  // “神秘顾客” — trap_create_self_choice (bounty above) + trap_disney_special {count}
  wrap(registry, 'chess_item_6_01_m', () => ({
    onDestroy(ctx, ev) {
      if (!ev || ev.reason !== 'player') return;
      const item = ev.item || ctx.source.piece;
      const p = buffP(ctx, item && item.id, 'trap_disney_special') || {};
      const n = int(p.count, 1);
      if (n > 0) ctx.addFunds(n, 'item');
      const mates = ctx.teammates();
      if (!mates.length || !item) return;
      const seat = Number.isInteger(ctx.seat) ? ctx.seat : 0;
      const dist = (t) => { const s = Number.isInteger(t.seat) ? t.seat : 0; return ((s - seat) % 64 + 64) % 64 || 64; };
      const next = mates.slice().sort((a, b) => dist(a) - dist(b))[0];
      if (next) next.grantItem(item.id, { source: 'item' });
    },
  }));

  // 天师古鼎 — equip_with_another_gain_coin_when_gain_char {count, max} {other_equip, bond}
  wrap(registry, 'chess_item_6_03_e', (base) => ({
    onGain(ctx, ev) {
      if (typeof base.onGain === 'function') base.onGain.call(base, ctx, ev);
      if (!ev || ev.kind !== 'chess' || !ev.piece) return;
      const { piece, holder } = ctx.source;
      if (!piece || !holder) return;
      const p = buffP(ctx, piece.id, 'equip_with_another_gain_coin_when_gain_char');
      if (!p) return;
      const bond = typeof p.bond === 'string' && p.bond ? p.bond : 'yanShip';
      const others = String(p.other_equip || '').split(',').map((s) => itemKeyOf(s.trim())).filter(Boolean);
      const fresh = ctx.piece(holder.uid) || holder;
      const carries = (fresh.items || []).some((it) => it && it.uid !== piece.uid && others.includes(itemKeyOf(it.id)));
      if (!carries || !pieceIsMember(ctx, fresh, bond)) return;
      const k = `cauldron:${piece.uid}:${ctx.round}`;
      if (ctx.counter(k) >= Math.max(0, int(p.max, 3))) return;
      ctx.incCounter(k);
      ctx.addFunds(int(p.count, 2), 'item');
    },
  }));
  // ---------------------------------------------------------------------------------------------------------------
  // act3 (the 47 equipment of tools/act3-items.mjs, merged into data/items.json / data/effects.json; 业主 2026-11-11
  // 「新增act3的装备，和装备合成」). Four prep-side behaviours; 驮兽储蓄罐 (chess_item_3_17_e) is NOT here — its buff key
  // equip_destory_gain_random_coin is the engine built-in's (server/match/builtinMeta.js, 骑士储蓄罐's line: min..max
  // from the concrete record), which the test pins instead of re-implementing.

  // 卫戍推荐信 — prep_end_act_bond {count}: 「休整期结束时，使携带者所属的已激活盟约层数+N」. The CARRIER's own bonds only
  // (ctx.pieceBonds: its record's plus the 变形同构体 grants, like every other 「所属」 rule of this file), and only the ones
  // this match has ACTIVATED (ctx.bondActive; requireActive makes ps.addLayers refuse an inactive one, so a bond that is
  // not active gains nothing). The item is a passive (kind null) and stays on the carrier, so it pays at every prep end.
  wrap(registry, 'chess_item_2_08_e', () => ({
    onPrepEnd(ctx) {
      const { piece, holder } = ctx.source;
      if (!piece || !holder) return;
      const p = buffP(ctx, piece.id, 'prep_end_act_bond');
      const n = int(p && p.count, 1);
      if (n <= 0) return;
      for (const bondId of new Set(ctx.pieceBonds(holder.uid))) {
        if (ctx.bondActive(bondId)) ctx.addLayers(bondId, n, { requireActive: true, reason: 'item' });
      }
    },
  }));

  // 一次性促销券 — use_equip_spe_goods_equip {option_count, select_count}: 「装备时销毁，在调度中心出现N件装备，免费获取
  // 其中M件（不高于当前调度中心等级）」. option_count shop-eligible EQUIP items of tier <= ctx.shopLevel(), all different;
  // they are shown as the reward bar (shop.rewardOffer, the bar 寻呼模块's operator offer uses too — ctx.offerItems is its
  // equipment counterpart). [ASSUMED] M: the bar hands out ONE pick per offer (player/prep.js pickReward shifts the offer
  // after a pick), so select_count > 1 queues select_count bars over the same option_count candidates — the official
  // 「N 件中取 M 件」 has no multi-pick bar in this engine.
  wrap(registry, 'chess_item_4_15_e', () => ({
    onEquip(ctx, ev) {
      const p = buffP(ctx, ev.item && ev.item.id, 'use_equip_spe_goods_equip') || {};
      const options = Math.max(1, int(p.option_count, 3));
      const picks = Math.max(1, int(p.select_count, 1));
      const maxTier = ctx.shopLevel();
      const ids = [];
      // loop-cap: options x 8 draws settle a want of that many distinct items even when the tier is thin
      for (let tries = 0; tries < options * 8 && ids.length < options; tries++) {
        const id = ctx.rollItem({ maxTier });
        if (!id || ids.includes(id)) continue;
        const rec = ctx.gd.item(id);
        if (!rec || rec.itemType !== 'EQUIP') continue;
        ids.push(id);
      }
      if (!ids.length) return; // nothing of tier <= the shop level left in stock: the ticket is still spent
      for (let k = 0; k < picks; k++) ctx.offerItems(ids.slice(), { source: 'item' });
    },
  }));

  // 投机骰子 — equip_destory_skill_pool {choice_event: skill_change_1}: 「装备时销毁，从3个指令中选择1个替换当前指令」.
  //
  // 业主 2026-11-18「投机骰子有bug不会刷新策略」——旧实现走错了通道：它把这件事当成**悬赏任务**
  // （ctx.offerBountyChoice 发 3 张战术特训卡），而官方说的「指令」是本树的**策略指令**（band skill）。
  // 于是骰子用掉了、却没有换掉玩家当前的策略 —— 表现就是「不会刷新策略」。
  //
  // 正确通道在本树里早就有，就是「追随者们」band_random 用的那一条（bands/meta.js 的
  // gain_band_skill_from_pool_in_prep → ctx.offerCommandChoice）：
  //   候选池  server/match/regimenCommands.js commandChoiceCandidates(ps)
  //           —— 当前模式里可用的 ACTIVE 策略指令，排除自己当前这条、排除会自引的两条。
  //   替换    server/match/regimenCommands.js applyCommandChoice(ps, effectId)
  //   界面    spDraft.offerCommandChoice：走 personalChoice 通道（Ready 阻塞、超时自动选、快照/不变量全复用）。
  //
  // 数量照官方 choice_event = skill_change_1：**3 个指令里选 1 个**（「追随者们」那条是 skill_change_2 = 2 个）。
  // 候选不足 3 个时 offerCommandChoice 自己按实际数量出卡；一个候选都没有（这局没有别的 ACTIVE 指令）时
  // 它返回 OK 但不开卡 —— 骰子照样消耗，与官方「装备时销毁」一致。
  wrap(registry, 'chess_item_5_13_e', () => ({
    onEquip(ctx, ev) {
      if (typeof ctx.offerCommandChoice !== 'function') return;
      // 张数按官方文案「从**3**个指令中选择1个」取 3；choice_event 只是事件名，不编码张数
      // （「追随者们」的 skill_change_2 是 2，同样是文案给的，见 bands/meta.js）。
      const result = ctx.offerCommandChoice(3);
      if (result && !result.ok) { ev.error = result.error; ev.detail = result.detail; }
    },
  }));

  // 人事部记录 — equip_use_main_bond {}: 「装备时销毁，立刻特殊刷新1次调度中心，优先出现拥有该干员第一盟约的干员（不高于
  // 当前调度中心等级）」. A special refresh touches only the UNSOLD operator slots (寻呼模块 / 紧急调度券 read them the same
  // way): each is re-rolled to an operator sharing the carrier's FIRST bond (its record's bonds[0]) of tier <=
  // ctx.shopLevel(); when that pool is exhausted the slot takes an ordinary roll of the same tier cap, so the refresh
  // always replaces what it can. 已售出的棋位 (sold) and the equipment slot are left alone.
  wrap(registry, 'chess_item_5_16_e', () => ({
    onEquip(ctx, ev) {
      const target = ev.target;
      if (!target) return;
      const rec = ctx.gd.chess(target.id);
      const first = rec && Array.isArray(rec.bonds) && typeof rec.bonds[0] === 'string' ? rec.bonds[0] : null;
      const maxTier = ctx.shopLevel();
      const used = new Set();
      const slots = ctx.shopSlots();
      for (let i = 0; i < slots.length; i++) { // loop-cap: the shop has a fixed number of slots (gamedata shopSlots)
        const s = slots[i];
        if (!s || s.kind !== 'chess' || s.sold) continue;
        let id = null;
        if (first) {
          id = ctx.rollChess({ maxTier, filter: (x) => !used.has(x) && ((ctx.gd.chess(x) || {}).bonds || []).includes(first) });
        }
        if (!id) id = ctx.rollChess({ maxTier, filter: (x) => !used.has(x) });
        if (!id) continue;
        used.add(id);
        ctx.setShopSlot(i, { kind: 'chess', id });
      }
    },
  }));
  // 定期存折 — equip_destory_gain_coin {value, n, delta}: 「装备时销毁，获得{showtag_value_1}资金（持有时每回合+1）」.
  // The key is generic (any record may carry it), so both numbers come from THIS record's params via buffP, never from
  // constants: `value` = what equipping it pays, `delta` = what it grew for every round it waited in the 装备整备区.
  //
  // [ASSUMED] there is no per-round channel for a piece waiting on the bench: the dispatcher hands every non-item hook
  // (onRoundStart included) only to items EQUIPPED on an owned operator (effectsMeta.js dispatch step 5), and ctx exposes
  // no bench enumeration — so nothing can grow the piece while it sits. The growth is settled LAZILY where it is cashed
  // out, from the piece's own `boughtRound` (pieces.js newPiece writes it on every piece; bot.js reads the same field for
  // 「本回合才到的」): paid = value + delta × (this round − boughtRound), never negative. No new state is invented, and the
  // observable rule matches the official text: 买在 R 回合、R+n 回合装上去，到手就是 value + n × delta. `n` (the countType's
  // stack count, 1 on this record) takes no part.
  wrap(registry, 'chess_item_3_15_e', () => ({
    onEquip(ctx, ev) {
      const p = buffP(ctx, ev.item && ev.item.id, 'equip_destory_gain_coin');
      if (!p) return;
      const base = int(p.value, 0);
      const delta = int(p.delta, 0);
      const from = ev.item && Number.isInteger(ev.item.boughtRound) ? ev.item.boughtRound : ctx.round;
      const held = Math.max(0, (ctx.round || from) - from);
      const amount = Math.max(0, base + delta * held);
      if (amount > 0) ctx.addFunds(amount, 'item');
    },
  }));
}
