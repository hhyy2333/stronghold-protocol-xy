// test/content/items_act3_meta.test.js — the act3 equipment's PREP side (server/sim/content/items/meta.js), through the
// real registry + dispatcher (createRegistry + makeMatch + g.equip), the way test/content/items.test.js does its meta
// section: 卫戍推荐信 (prep_end_act_bond), 驮兽储蓄罐 (equip_destory_gain_random_coin — the engine built-in, pinned here,
// not re-implemented), 一次性促销券 (use_equip_spe_goods_equip), 投机骰子 (equip_destory_skill_pool) and 人事部记录
// (equip_use_main_bond). Numbers come from the concrete records (data/items.json params), never hard-coded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, give, giveItem, DATA, legalTileFor, withoutHextech } from '../match/harness.js';
import { createRegistry } from '../../server/match/effectsMeta.js';
// 投机骰子换的策略指令在 match 侧（server/match/regimenCommands.js）；看「当前指令」用它。
import { commandView } from '../../server/match/regimenCommands.js';

const QUIET = { warn() {}, error() {}, info() {} };
const REG = createRegistry({ log: QUIET });
const OK = { ok: true };
const IT = {
  letter: 'chess_item_2_08_e_a', letterG: 'chess_item_2_08_e_b',
  piggy: 'chess_item_3_17_e_a', piggyG: 'chess_item_3_17_e_b',
  coupon: 'chess_item_4_15_e_a', couponG: 'chess_item_4_15_e_b',
  dice: 'chess_item_5_13_e_a',
  record: 'chess_item_5_16_e_a',
  bank: 'chess_item_3_15_e_a',
};
const paramsOf = (id) => DATA.items[id].params;

/** A clean solo match in PREP (the items.test.js helper): no board, no hand, 50 funds, no band, no hex draft. */
function setup({ seed = 41 } = {}) {
  const h = makeMatch({ mode: 'solo', humans: 1, seed, registry: REG, fake: true, data: withoutHextech() }).start();
  h.toPrep(1);
  const m = h.m;
  for (const ps of m.players.values()) {
    for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean), ...ps.temp.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
    ps.board.clear(); ps.hand.fill(null); ps.temp.fill(null); ps.offers.length = 0;
    ps.funds = 50; ps.layers = {}; ps.pendingFunds = 0; ps.shop.freeRefreshes = 0;
    ps.bandId = null;
    ps.recompute();
  }
  const ps = h.ps('p_0');
  const equip = (item, target) => m.handle('p_0', { t: 'g.equip', itemUid: item.uid, targetUid: target.uid });
  return { h, m, ps, equip };
}
/** Visible normal chess whose 特质 are all IN_BATTLE (no prep-side side effects), filtered. */
const plain = (pred = () => true) => Object.values(DATA.chess)
  .filter((c) => c.visible && !c.isGolden && (c.garrisonIds || []).every((g) => DATA.garrisons[g].eventType === 'IN_BATTLE') && pred(c))
  .map((c) => c.chessId).sort();
/** Every owned piece of a kind: the equipment bench (整备区), the hand and the overflow temp queue. */
const ownedIds = (ps, kind) => [...(ps.itemBench || []), ...ps.hand, ...ps.temp].filter((p) => p && (!kind || p.kind === kind)).map((p) => p.id);

// ---------------------------------------------------------------------------------------------------------------
// 卫戍推荐信 — prep_end_act_bond {count}: 休整期结束时，携带者所属的已激活盟约层数+N

test('卫戍推荐信: at the prep end the CARRIER\'s ACTIVE bonds gain +count layers (+1 / golden +2), inactive ones nothing', () => {
  for (const [itemId, n] of [[IT.letter, 1], [IT.letterG, 2]]) {
    assert.equal(paramsOf(itemId).count, n, itemId);
    const { m, ps, equip } = setup({ seed: 3 });
    // a carrier with two bonds; b0 is activated by fielding activeCount(b0) of its members, b1 is only the carrier\'s
    const carrierId = plain((c) => c.bonds.length >= 2)[0];
    const b0 = DATA.chess[carrierId].bonds[0];
    const b1 = DATA.chess[carrierId].bonds[1];
    const need = DATA.bonds[b0].activeCount;
    const members = plain((c) => c.bonds.includes(b0) && !c.bonds.includes(b1));
    assert.ok(members.length >= need - 1, 'enough members of the first bond to field');
    for (let i = 0; i < need - 1; i++) {
      const cid = members[i];
      const tile = legalTileFor(m, ps, cid);
      assert.ok(tile, `a legal tile for ${cid}`);
      give(m, ps, cid, 'board', tile);
    }
    const carrier = give(m, ps, carrierId, 'board', legalTileFor(m, ps, carrierId));
    ps.recompute();
    assert.equal(ps.bonds[b0].active, true, `the first bond (${b0}) is active`);
    assert.notEqual(ps.bonds[b1] && ps.bonds[b1].active, true, `the second bond (${b1}) is not`);
    // control: what the match itself pays at a prep end, without the letter
    const before = ps.layers[b0] || 0;
    m.dispatch(ps, 'onPrepEnd', { round: m.round });
    const control = (ps.layers[b0] || 0) - before;
    const inactiveBefore = ps.layers[b1] || 0;
    const item = giveItem(m, ps, itemId);
    assert.deepEqual(equip(item, carrier), OK, itemId);
    const l0 = ps.layers[b0] || 0;
    m.dispatch(ps, 'onPrepEnd', { round: m.round });
    assert.equal((ps.layers[b0] || 0) - l0, control + n, `${itemId}: the active bond gains exactly its count`);
    assert.equal(ps.layers[b1] || 0, inactiveBefore, `${itemId}: the inactive bond gains nothing`);
    assert.ok(ps.find(item.uid), `${itemId}: a passive item stays equipped`);
    // it is a passive (kind null), so it pays again at the next prep end
    const l1 = ps.layers[b0] || 0;
    m.dispatch(ps, 'onPrepEnd', { round: m.round });
    assert.equal((ps.layers[b0] || 0) - l1, control + n, `${itemId}: every prep end`);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// 驮兽储蓄罐 — equip_destory_gain_random_coin {min,max}: the ENGINE built-in already does it; pinned, not re-implemented

test('驮兽储蓄罐: the engine built-in pays min..max funds (1–6 normal, 2–12 golden), both ends reachable, the item is consumed', () => {
  for (const [itemId, lo, hi] of [[IT.piggy, 1, 6], [IT.piggyG, 2, 12]]) {
    const p = paramsOf(itemId);
    assert.deepEqual([p.min, p.max], [lo, hi], itemId);
    assert.equal(DATA.items[itemId].kind, 'consume_on_equip', itemId);
    const seen = new Set();
    for (let s = 0; s < 12; s++) {
      const { m, ps, equip } = setup({ seed: 100 + s });
      const target = give(m, ps, plain((c) => c.tier === 1)[0], 'hand');
      for (let k = 0; k < 6; k++) {
        const f0 = ps.funds;
        const item = giveItem(m, ps, itemId);
        assert.deepEqual(equip(item, target), OK, itemId);
        const got = ps.funds - f0;
        assert.ok(got >= lo && got <= hi, `${itemId}: ${got} funds`);
        assert.equal(ps.find(item.uid), null, `${itemId}: consumed`);
        assert.equal(ps.find(target.uid).piece.items.length, 0, `${itemId}: takes no slot`);
        seen.add(got);
      }
    }
    assert.equal(seen.size, hi - lo + 1, `${itemId}: covers ${lo}..${hi}`);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// 一次性促销券 — use_equip_spe_goods_equip {option_count, select_count}

test('一次性促销券: one free pick out of option_count EQUIP offers of tier <= shop level (golden: 6 offers, 2 picks)', () => {
  for (const [itemId, options, picks] of [[IT.coupon, 3, 1], [IT.couponG, 6, 2]]) {
    const p = paramsOf(itemId);
    assert.deepEqual([p.option_count, p.select_count], [options, picks], itemId);
    const { m, ps, equip } = setup({ seed: 7 });
    ps.shop.level = 3;
    const target = give(m, ps, plain((c) => c.tier === 1)[0], 'hand');
    const item = giveItem(m, ps, itemId);
    assert.deepEqual(equip(item, target), OK, itemId);
    assert.equal(ps.offers.length, picks, `${itemId}: one bar per pick (the bar is pick-one)`);
    for (const offer of ps.offers) {
      const ids = offer.slots.map((s) => s.id);
      assert.equal(ids.length, options, `${itemId}: ${options} pieces shown`);
      assert.equal(new Set(ids).size, ids.length, `${itemId}: different pieces`);
      for (const id of ids) {
        const rec = DATA.items[id];
        assert.equal(rec.itemType, 'EQUIP', `${id}: an equipment`);
        assert.ok(rec.tier <= 3, `${id}: tier ${rec.tier} <= shop level 3`);
      }
      for (const slot of offer.slots) assert.equal(slot.price, 0, `${itemId}: free`);
    }
    assert.equal(ps.find(item.uid), null, `${itemId}: consumed`);
    // a free take: the pick lands in the hand and costs nothing
    const shown = ps.offers[0].slots.map((s) => s.id);
    const f0 = ps.funds;
    assert.deepEqual(m.handle('p_0', { t: 'g.reward', idx: 1 }), OK);
    assert.equal(ps.funds, f0, `${itemId}: free`);
    const gained = [shown[1], DATA.items[shown[1]].goldenId].filter(Boolean);
    assert.ok(ownedIds(ps, 'item').some((id) => gained.includes(id)), `${itemId}: ${shown[1]} gained`);
    assert.equal(ps.offers.length, picks - 1, `${itemId}: the picked bar is gone`);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// 投机骰子 — equip_destory_skill_pool {choice_event: skill_change_1}: 「装备时销毁，从3个指令中选择1个替换当前指令」
//
// 业主 2026-11-18「投机骰子有bug不会刷新策略」：旧实现把它接成了**战术特训悬赏卡**（ctx.offerBountyChoice），
// 骰子用掉了、策略却没变。正确通道是策略指令替换（同「追随者们」band_random 的 ctx.offerCommandChoice）：
// 卡是 kind 'command'，选完写进 ps.regimenCommand，界面上「当前指令」真的换掉。

test('投机骰子: three 指令 are offered and the confirmed one REPLACES the current command', () => {
  const { m, ps, equip } = setup({ seed: 5 });
  // setup() 清掉了 bandId（其余用例不需要策略）；指令替换必须有「当前指令」才能换，所以这里放回去。
  // 用数据里第一条带 ACTIVE 指令的策略，而不是写死 band_bldsk。
  ps.bandId = DATA.bands ? Object.keys(DATA.bands).find((b) => DATA.bands[b]?.skillInfo?.skillType === 'ACTIVE') : null;
  assert.ok(ps.bandId, 'a strategy with an ACTIVE command exists');
  ps.regimenCommand = { bandId: ps.bandId, effectId: DATA.bands[ps.bandId].skillInfo.effectId, round: m.round, roundUses: 0, totalUses: 0, cooldownUntil: 0, costBonus: 0, costReduction: 0, discounts: [], marks: [], extraTraits: [], heals: [], lastPrepEnd: -1 };
  ps.recompute();
  assert.deepEqual(paramsOf(IT.dice).choice_event, 'skill_change_1');
  const before = commandView(ps);
  const target = give(m, ps, plain((c) => c.tier === 1)[0], 'hand');
  const item = giveItem(m, ps, IT.dice);
  assert.deepEqual(equip(item, target), OK);
  assert.equal(ps.find(item.uid), null, 'consumed on equip');
  const pending = ps.personalChoice;
  assert.ok(pending, 'a 3-choose-1 choice is open');
  assert.equal(pending.kind, 'command', 'the cards are 策略指令, not 悬赏');
  assert.equal(pending.cards.length, 3);
  assert.equal(new Set(pending.cards.map((c) => c.effectId)).size, 3, 'three different instructions');
  for (const c of pending.cards) assert.equal(c.kind, 'command', `${c.effectId}: a command card`);
  // 选第 2 张：当前指令被换成它
  const picked = pending.cards[2];
  assert.deepEqual(m.handle('p_0', { t: 'g.choice', idx: 2, choiceId: pending.id }), OK);
  assert.equal(ps.personalChoice, null);
  assert.equal(ps.bounties.length, 0, 'no bounty is added — this is a command swap');
  assert.equal(ps.regimenCommand?.effectId, picked.effectId, 'the picked command replaced the current one');
  const after = commandView(ps);
  assert.ok(after, 'the player now has a command');
  assert.equal(after.effectId, picked.effectId, 'the UI shows the new command');
  assert.notEqual(before?.effectId, after.effectId, 'the command actually changed');
  // 一张骰子只开一张选择卡；同一回合再装一张不会夺走它
  const second = giveItem(m, ps, IT.dice);
  assert.deepEqual(equip(second, target), OK);
  assert.equal(ps.personalChoice, null, '一回合只开一次指令选择（commandChoiceRound）');
});

// ---------------------------------------------------------------------------------------------------------------
// 人事部记录 — equip_use_main_bond {}: a special shop refresh preferring the carrier\'s FIRST bond

test('人事部记录: the unsold operator slots are re-rolled, first-bond operators first, all of tier <= shop level', () => {
  const { m, ps, equip } = setup({ seed: 11 });
  ps.shop.level = 2;
  const carrierId = plain((c) => c.bonds.length && c.tier === 1)[0];
  const bond = DATA.chess[carrierId].bonds[0];
  const target = give(m, ps, carrierId, 'hand');
  // four operator slots: three unsold operators of OTHER bonds, one already sold
  const others = plain((c) => c.tier <= 2 && !c.bonds.includes(bond)).slice(0, 3);
  const sold = plain((c) => c.tier <= 2 && !c.bonds.includes(bond))[5];
  ps.shop.slots = [...others, sold].map((cid, i) => ({ kind: 'chess', id: cid, basePrice: 2, frozen: false, sold: i === 3 }));
  const before = ps.shop.slots.map((s) => s && s.id);
  const item = giveItem(m, ps, IT.record);
  assert.deepEqual(equip(item, target), OK);
  assert.equal(ps.find(item.uid), null, 'consumed on equip');
  const after = ps.shop.slots.map((s) => s && s.id);
  assert.equal(after[3], before[3], 'a SOLD slot is never touched');
  assert.equal(ps.shop.slots[3].sold, true);
  const refreshed = after.slice(0, 3);
  for (const id of refreshed) assert.ok(id && id !== null, 'every unsold operator slot is refilled');
  assert.equal(new Set(refreshed).size, 3, 'three different operators');
  for (const id of refreshed) assert.ok(DATA.chess[id].tier <= 2, `${id}: tier ${DATA.chess[id].tier} <= shop level 2`);
  const preferred = refreshed.filter((id) => DATA.chess[id].bonds.includes(bond));
  assert.ok(preferred.length >= 1, `at least one carries the first bond (${bond}): ${refreshed}`);
  for (const s of ps.shop.slots.slice(0, 3)) assert.equal(s.sold, false, 'refilled slots are for sale again');
});
// ---------------------------------------------------------------------------------------------------------------
// 定期存折 — equip_destory_gain_coin {value, n, delta}: 装备时销毁，获得 value 资金（持有时每回合 +delta）

test('定期存折: equipping pays its record\'s value and destroys it (no slot taken), nothing while it is fresh', () => {
  const p = paramsOf(IT.bank);
  assert.deepEqual([p.value, p.delta], [0, 1], 'value / delta of the concrete record');
  const { m, ps, equip } = setup({ seed: 13 });
  const target = give(m, ps, plain((c) => c.tier === 1)[0], 'hand');
  const item = giveItem(m, ps, IT.bank);
  assert.equal(item.boughtRound, m.round, 'gained this round');
  const f0 = ps.funds;
  assert.deepEqual(equip(item, target), OK);
  assert.equal(ps.funds - f0, p.value, `value: ${p.value} funds`);
  assert.equal(ps.find(item.uid), null, 'consumed on equip');
  assert.deepEqual(ps.find(target.uid).piece.items.map((x) => x.id), [], 'takes no slot');
});

test('定期存折: every round it waits in the 装备整备区 adds delta to what it pays (settled from boughtRound)', () => {
  const p = paramsOf(IT.bank);
  const { h, m, ps, equip } = setup({ seed: 17 });
  const target = give(m, ps, plain((c) => c.tier === 1)[0], 'hand');
  const item = giveItem(m, ps, IT.bank);
  const boughtAt = m.round;
  assert.equal(boughtAt, 1);
  // hold it through two round starts: it is still on the bench, untouched
  h.toPrep(3);
  assert.equal(m.round, boughtAt + 2, 'two rounds later');
  assert.ok(ps.find(item.uid), 'still held');
  assert.equal(ps.find(item.uid).area === 'itembench' || ps.find(item.uid).area === 'itemtemp', true, 'on the equipment bench');
  const f0 = ps.funds;
  assert.deepEqual(equip(item, target), OK);
  const held = m.round - boughtAt;
  assert.equal(held, 2);
  assert.equal(ps.funds - f0, p.value + p.delta * held, `value + delta × ${held} = ${p.value + p.delta * held} funds`);
  assert.ok(ps.funds - f0 > p.value, 'it grew while it was held');
  assert.equal(ps.find(item.uid), null, 'consumed on equip');
});
