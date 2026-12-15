// test/content/hextech.test.js — 海克斯 (Hextech) content and rolls (DESIGN §29).
//
// Covers: data/hextech.json is exactly what tools/build-hextech.mjs generates, the roster's invariants (52 hexes, known
// rarities, an icon per hex, bounded enemy multipliers), that every player hex has a `hex:<id>` handler registered
// (including the `tier: 'level'` operator grants of 量产线 / 精锐预兆), and the pure draft rolls of shared/hextech.js
// (weighted, no repeats, adjacent-rarity fallback).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DATA } from '../match/harness.js';
import { getDefaultRegistry } from '../../server/match/effectsMeta.js';
import { buildHextech, hextechText, validateHextech, OUT_FILE } from '../../tools/build-hextech.mjs';
import { hexIds, battleModsOf, BATTLE_SPEC_KEYS, hasBattlePart, HEX_SCRIPT_KEYS } from '../../server/sim/content/hextech.js';
import { applyEnemyHexes, enemyHexPayout, enemyHexPayoutFor, gainTraitExtraOf, bondNeedBonusOf, hexAvailableTo, FORGE_ITEM_ID } from '../../server/match/hextech.js';
import {
  rollOffers, pickEnemyRarity, pickEnemyHex, sumEnemyMods, rarityFallbackOrder, RARITY_ORDER, HEX_ROUNDS, hexEffectKey,
  ENEMY_VERBS,
} from '../../shared/hextech.js';
import { createRng } from '../../server/sim/rng.js';
import { tierFor } from '../../server/match/bondsMeta.js';
import { hasBattleEffect } from '../../server/sim/content/items/battle.js';

const HEXTECH = DATA.hextech;
const PLAYER = Object.values(HEXTECH.playerHexes);
const ENEMY = Object.values(HEXTECH.enemyHexes);

test('data/hextech.json is what tools/build-hextech.mjs generates (run: node tools/build-hextech.mjs)', () => {
  assert.equal(fs.readFileSync(OUT_FILE, 'utf8'), hextechText(buildHextech()));
});

test('roster: 124 player + 42 enemy hexes, unique ids, known rarities and an effect each (no art named)', () => {
  assert.deepEqual(validateHextech(buildHextech()), []);
  // tenth batch (the owner's list of 2026-10-15): 11 more player cards (79 -> 90) — 反击装甲 and 紧急拨款 are
  // REBALANCES of existing records, not additions, so they do not move the count.
  // thirteenth batch (业主 2026-10-19): 10 more player cards (90 -> 100).
  // fourteenth batch (业主 2026-10-19): 8 more player cards (100 -> 108).
  // fifteenth batch (业主 2026-10-21): 3 more player cards (108 -> 111).
  // sixteenth batch (业主 2026-10-24): 11 more player cards (111 -> 122).
  // seventeenth batch (业主 2026-10-24): 1 more — 核心盟约专属协议·维多利亚·锻炉 (122 -> 123).
  // eighteenth batch (业主 2026-10-25): 1 more — 协议源石「复制」(123 -> 124).
  // nineteenth batch (业主 2026-10-26): 7 more — 其余 7 个核心盟约的专属协议 (124 -> 131); 锻炉 itself is the 17th batch's 1.
  // twentieth batch (业主 2026-10-31): 2 more — 2 阶专属协议 维多利亚【衰朽的骄矜】/ 炎【炎百兽】 (131 -> 133).
  // twenty-first batch (业主 2026-10-31): 1 more — 2 阶专属协议 谢拉格【困毙之雪】 (133 -> 134).
  // twenty-second batch (业主 2026-10-31): 1 more — 2 阶专属协议 卡西米尔【骑士金神】 (134 -> 135).
  // twenty-third batch (业主 2026-10-31): 2 more — 普通卡 3 阶【突破极限】/ 2 阶【特限恢复】 (135 -> 137).
  // twenty-fourth batch (业主 2026-10-31): 1 more — 3 阶普通卡【死亡之舞】 (137 -> 138).
  assert.equal(PLAYER.length, 138);
  // ninth batch (the same list): 14 more enemy cards. 24 -> 38.
  // fourteenth batch (业主 2026-10-19): 5 more enemy cards. 38 -> 43.
  // 0.19.55 (业主 2026-11-16「删除协议源石情报部抑制」): 情报部抑制 ehex_mosaic is gone. 43 -> 42.
  assert.equal(ENEMY.length, 42);
  const ids = new Set([...PLAYER, ...ENEMY].map((h) => h.id));
  assert.equal(ids.size, 180);
  const rarities = new Set(HEXTECH.rarities.map((r) => r.id));
  assert.deepEqual([...rarities], [...RARITY_ORDER]);
  for (const h of PLAYER) {
    assert.ok(rarities.has(h.rarity), h.id);
    // the roster names no art: the third-party rune icons were removed on 2026-10-12 (the card face is the tier art)
    assert.equal(h.icon, undefined, `${h.id} must not name a rune`);
    // any effect key counts: the third batch has ownership-only cards (`bondShare`, `killGift`, `bountyMul`, …) next to
    // the hook-driven ones (onPick / onRoundStart / onBuy / …)
    assert.ok(h.effect && Object.keys(h.effect).length > 0, `${h.id} has an effect`);
  }
  for (const h of ENEMY) {
    assert.ok(rarities.has(h.rarity), h.id);
    // an enemy hex is EITHER a wave-scale `mods` card OR a `verb` script (docs/META.md 协议源石) — the third batch added verbs,
    // so `mods` alone is no longer required (and a verb card needs no `mods` at all)
    const verb = typeof h.verb === 'string' ? h.verb : '';
    assert.ok(verb || Object.keys(h.mods || {}).length, `${h.id} needs mods or a verb`);
    if (verb) assert.ok(ENEMY_VERBS.includes(verb), `${h.id}: unknown verb ${verb}`);
    for (const [k, v] of Object.entries(h.mods || {})) {
      assert.ok(['hpMul', 'atkMul', 'defMul', 'resMul', 'speedMul', 'supplyHpMul', 'countAdd', 'countSub'].includes(k), `${h.id}: ${k}`);
      // countAdd / countSub are absolute bodies; the multipliers are trade-offs now, so < 1 is allowed
      if (k === 'countAdd' || k === 'countSub') assert.ok(Number.isInteger(v) && v >= 1 && v <= 3, `${h.id}: ${k} = ${v}`);
      // move speed is its own axis (tools/build-hextech.mjs carries the reasoning): ±50 % is the owner's own number
      else if (k === 'speedMul') assert.ok(v > 0.25 && v <= 2, `${h.id}: ${k} = ${v}`);
      else assert.ok(v > 0.5 && v <= 1.35, `${h.id}: ${k} = ${v}`);
    }
    if (h.payout) assert.ok(Number.isInteger(h.payout.perLeak) && h.payout.perLeak >= 1, `${h.id}: payout.perLeak`);
  }
  // every verb of the shared vocabulary is exercised by the roster (a dead id in ENEMY_VERBS is a lie the sim tells
  // itself: `installEnemyVerbs` would look it up and find nothing)
  assert.deepEqual([...new Set(ENEMY.filter((h) => h.verb).map((h) => h.verb))].sort(), [...ENEMY_VERBS].sort());
  // the schedule the engine reads (config-style round list)
  assert.deepEqual(HEXTECH.format.rounds, [...HEX_ROUNDS]);
  assert.equal(HEXTECH.format.offer, 3);
  assert.equal(HEXTECH.format.rerolls, 1);
  assert.equal(HEXTECH.format.enemyPerDraw, 1);
});

test('every player hex has a registered hex: handler with onHexPick and onRoundStart (choices.test.js style)', () => {
  const reg = getDefaultRegistry();
  const ids = hexIds();
  assert.equal(ids.length, 138);
  for (const id of ids) {
    const h = reg.get(hexEffectKey(id));
    assert.ok(h, `hex:${id} handler`);
    assert.equal(typeof h.onHexPick, 'function', `${id}.onHexPick`);
    assert.equal(typeof h.onRoundStart, 'function', `${id}.onRoundStart`);
  }
});

/** A ctx stub for the prep-side spec branches (only what each branch touches). */
function ctxStub(over = {}) {
  const s = {
    funds: 0, pending: 0, counters: {}, effects: {}, slot: null, bonuses: {}, ev: null, lp: 12, price: null, promoted: [],
    round: 3,
    addFunds(n) { s.funds += n; }, addPendingFunds(n) { s.pending += n; },
    grantFreeRefresh(n = 1) { s.freeRefresh = (s.freeRefresh || 0) + n; return s.freeRefresh; },
    spendLp(n) { s.lp = Math.max(1, s.lp - n); return s.lp; },
    incCounter(k, n = 1) { s.counters[k] = (s.counters[k] || 0) + n; return s.counters[k]; },
    counter: (k) => s.counters[k] || 0,
    setCounter(k, n) { s.counters[k] = n; return n; },
    effect: (id) => s.effects[id] || null,
    addEffect(ref) { s.effects[ref.id] = { ...(s.effects[ref.id] || {}), ...ref }; return s.effects[ref.id]; },
    setShopSlot(i, slot) { s.slot = { i, slot }; return true; },
    setBondCountBonus(bondId, n) { s.bonuses[bondId] = n; },
    modifyPrice(delta) { if (s.ev) s.ev.price = Math.max(0, (s.ev.price || 0) + delta); s.price = s.ev ? s.ev.price : null; return s.price; },
    promote(uid) { s.promoted.push(uid); return true; },
    bondActive: () => false,
    chessRecord: () => null,
    board: () => [{ kind: 'chess', id: 'chess_char_1_01' }],
    rng: () => 0,
    shopLevel: () => 3,
    event: () => s.ev,
    bonds: () => ({}),
    gd: DATA,
    ...over,
  };
  return s;
}

test('骑士金神: 本回合每消耗 3 金，所有干员伤害 +20%（params.battle.dmgPct），新回合清零', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_kazimierz_knightgold'));
  const ref = { id: 'hex:hex_kazimierz_knightgold', params: { kazimierzKnightGold: {}, battle: { dmgPct: 0 } } };
  const ctx = ctxStub({ effect: (id) => (id === ref.id ? ref : null), source: { ref } });
  ctx.ev = { amount: 3 };
  h.onSpend(ctx);
  assert.equal(ctx.effects[ref.id].params.battle.dmgPct, 20, '3 金 → +20%');
  ctx.ev = { amount: 7 };
  h.onSpend(ctx); // 累计 10 金 → floor(10/3)×20 = 60
  assert.equal(ctx.effects[ref.id].params.battle.dmgPct, 60, '累计 10 金 → +60%');
  assert.equal(ctx.counter('hex:hex_kazimierz_knightgold:goldspent'), 10, '本回合累计消费');
  h.onRoundStart(ctx);
  assert.equal(ctx.effects[ref.id].params.battle.dmgPct, 0, '新回合清零');
  assert.equal(ctx.counter('hex:hex_kazimierz_knightgold:goldspent'), 0, '计数器也清零');
});

test('源石红利: it accrues what the round spends and pays 1 per 5 at the next round start (remainder kept)', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_dividend'));
  const ctx = ctxStub();
  ctx.ev = { amount: 7, reason: 'refresh' };
  h.onSpend(ctx);
  ctx.ev = { amount: 5, reason: 'levelUp' };
  h.onSpend(ctx);
  assert.equal(ctx.counter('hex:hex_dividend:spent'), 12);
  h.onRoundStart(ctx);
  assert.equal(ctx.funds, 2, '12 spent → 2 funds');
  assert.equal(ctx.counter('hex:hex_dividend:spent'), 2, 'the remainder carries over');
  h.onRoundStart(ctx);
  assert.equal(ctx.funds, 2, 'less than 5 spent pays nothing');
});

test('调度直播: it rewrites the first shop slot with a random own-board operator', () => {
  const reg = getDefaultRegistry();
  const ctx = ctxStub({ board: () => [{ kind: 'chess', id: 'chess_char_1_01' }, { kind: 'token', id: 't' }] });
  reg.get(hexEffectKey('hex_broadcast')).onRoundStart(ctx);
  assert.deepEqual(ctx.slot, { i: 0, slot: { kind: 'chess', id: 'chess_char_1_01' } });
  const empty = ctxStub({ board: () => [] });
  reg.get(hexEffectKey('hex_broadcast')).onRoundStart(empty);
  assert.equal(empty.slot, null, 'an empty board writes nothing');
});

test('传承: every GAIN adds +1 % to the bonds of the gained operator, on the hex’s own ref', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_heritage'));
  const chess = Object.values(DATA.chess).find((c) => Array.isArray(c.bonds) && c.bonds.length === 2);
  assert.ok(chess, 'a two-bond operator exists');
  const ctx = ctxStub({ gd: { chess: (id) => DATA.chess[id] || null } });
  ctx.effect('hex:hex_heritage');
  ctx.effects['hex:hex_heritage'] = { id: 'hex:hex_heritage', params: {} };
  ctx.ev = { piece: { kind: 'chess', id: chess.chessId } };
  // 业主 2026-10-21: the trigger moved from a SALE to a GAIN and the step is 1 % (was 2 % on a sale).
  assert.equal(typeof h.onGain, 'function', 'the card declares the onGain hook');
  assert.equal(h.onSold, undefined, 'and no longer hooks a sale');
  h.onGain(ctx);
  h.onGain(ctx);
  const acc = ctx.effects['hex:hex_heritage'].params.battle.bondAtk;
  for (const b of chess.bonds) assert.equal(acc[b], 2, `${b} accumulated twice`);
});

test('战损回收: 2 funds per LP charged (cap 12) + 2 on the battle’s first leak', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_recovery'));
  const leak = (counted) => ({ enemyKey: 'e', counted });
  const twoLeaks = [leak(true), leak(true)];
  // Owner's decision 2026-10-18: the card pays for the damage TAKEN — 2 per LP, cap 12. 业主 2026-10-21 adds ONE
  // extra 2-fund payout on the battle's first counted leak (on top of the LP half).
  const at = (lpLoss, leaked = twoLeaks) => {
    const ctx = ctxStub();
    ctx.ev = { result: { leaked }, lpLoss };
    h.onBattleResult(ctx);
    return ctx.pending;
  };
  assert.equal(at(1), 4, '1 LP × 2 + the first-leak 2');
  assert.equal(at(2), 6, '2 LP × 2 + the first-leak 2');
  assert.equal(at(3), 8, '3 LP × 2 + the first-leak 2');
  // the LP cap is per round, unchanged at 12; the first-leak half is outside that cap
  assert.equal(at(5), 12);
  assert.equal(at(6), 14, '6 LP × 2 = 12 (cap) + 2');
  assert.equal(at(9), 14, '9 LP × 2 = 18 is capped at 12 + 2');
  // nothing charged and nothing leaked ⇒ nothing paid (a perfect round, or a 联防 that held)
  assert.equal(at(0, []), 0, 'no LP charged and no leak pays nothing');
  assert.equal(at(undefined, []), 0, 'an event without lpLoss or leaks pays nothing');
  // a 0-LP battle that still leaked (a 联防 held off the helpers) pays the first-leak 2 only
  const leakOnly = ctxStub();
  leakOnly.ev = { result: { leaked: Array.from({ length: 9 }, () => leak(true)) }, lpLoss: 0 };
  h.onBattleResult(leakOnly);
  assert.equal(leakOnly.pending, 2, 'the first leak pays 2 once, LP or no LP');
  // an uncounted leak (a 联防 helper's) is not the player's first leak
  assert.equal(at(1, [leak(false), leak(true)]), 4, 'the uncounted leak does not consume the payout');
  // the bundled card carries both halves
  const decl = HEXTECH.playerHexes.hex_recovery;
  assert.deepEqual(decl.effect.onBattleResult, { perLpLoss: 2, cap: 12, firstLeak: 2 });
  assert.ok(!('perLeak' in decl.effect.onBattleResult), 'the old leak-counting keys stay gone from the bundled card');
});

test('盟约之主: the most numerous bond needs 1 fewer operator, and the bonus follows the board', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_overlord'));
  const ids = DATA.config ? Object.keys(DATA.bonds).slice(0, 3) : [];
  const counts = { [ids[0]]: 1, [ids[1]]: 4, [ids[2]]: 2 };
  const ctx = ctxStub({ bonds: () => counts, bond: (id) => ({ count: counts[id] || 0, active: true }), gd: { ...DATA, bondIds: ids } });
  h.onRoundStart(ctx);
  assert.deepEqual(ctx.bonuses, { [ids[1]]: 1 }, 'the 4-operator bond is the main one');
  counts[ids[2]] = 6;
  h.onRoundStart(ctx);
  assert.deepEqual(ctx.bonuses, { [ids[1]]: 0, [ids[2]]: 1 }, 'the old bonus is cleared when the main bond moves');
});

// 业主 2026-10-20「这个盟约之主减少所需人数的判定是不是有问题」：两处错。
//   1) 它会挑到机制盟约 —— 调和(maniShip) 门槛 [1]，减 1 之后**0 人就算激活**，而调和一激活就给每个有人的核心盟约 +1 人，
//      等于这张卡白送所有核心盟约一档；独行(soloShip) 是「恰好一人」的向下盟约，减它没有意义。
//   2) 「人数最多」用的是 `count`，而 `count` 已含调和给核心盟约的 +1 ⇒ 3 人的核心盟约显示成 4 人，会和真正 4 人的
//      附加盟约打平，平手按数据顺序取第一个 —— 玩家看到的就是「不是人数最多的那个拿到了减免」。
test('盟约之主: 机制盟约(调和/独行)不吃这份减免，且「人数最多」按真实人数比（扣掉调和的 +1）', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_overlord'));
  const ids = Object.keys(DATA.bonds);
  const mk = (rows) => {
    const bonuses = {};
    const counters = {};
    const ctx = ctxStub({
      counter: (k) => counters[k] || 0,
      setCounter: (k, n) => { counters[k] = n; return n; },
      setBondCountBonus: (id, n) => { bonuses[id] = n; },
      bond: (id) => (rows[id] ? { count: rows[id].count, active: true, ...(rows[id].harmony ? { harmony: rows[id].harmony } : {}) } : null),
      bonds: () => ({}),
      gd: { ...DATA, bondIds: ids },
    });
    h.onRoundStart(ctx);
    return bonuses;
  };
  // 1) 调和 5 人、炎 3 人：减免给炎，不给调和（否则调和 0 人激活）
  assert.deepEqual(mk({ maniShip: { count: 5 }, yanShip: { count: 3 } }), { yanShip: 1 }, '调和 is never the target');
  // 2) 独行 4 人、炎 3 人：同理
  assert.deepEqual(mk({ soloShip: { count: 4 }, yanShip: { count: 3 } }), { yanShip: 1 }, '独行 is never the target');
  // 3) 只有机制盟约有人时一个都不发（不能凭空给）
  assert.deepEqual(mk({ maniShip: { count: 6 }, soloShip: { count: 6 } }), {}, 'no real bond -> no bonus at all');
  // 4) 调和把 3 人核心盟约显示成 4 人：真人数 3 < 迅捷的 4 ⇒ 给迅捷
  assert.deepEqual(mk({ yanShip: { count: 4, harmony: 1 }, swiftShip: { count: 4 } }), { swiftShip: 1 }, 'real member count wins the tie');
  // 5) 真人数确实更多时照常给它
  assert.deepEqual(mk({ yanShip: { count: 6 }, swiftShip: { count: 4 } }), { yanShip: 1 }, 'the genuinely biggest bond still wins');
});

// ---- third batch (0.3.0 playtest #3): the prep-side specs -------------------------------------------------------------

test('因小失大: 附加盟约 need one fewer member, 核心盟约 one more (调和 and 独行 left out)', () => {
  const reg = getDefaultRegistry();
  const bonds = {
    yanShip: { bondId: 'yanShip', isCore: true },
    preciShip: { bondId: 'preciShip', isCore: false },
    maniShip: { bondId: 'maniShip', isCore: false },
    soloShip: { bondId: 'soloShip', isCore: false },
  };
  const ctx = ctxStub({ gd: { bondIds: Object.keys(bonds), bond: (id) => bonds[id] || null } });
  reg.get(hexEffectKey('hex_pyrrhic')).onHexPick(ctx);
  assert.deepEqual(ctx.bonuses, { yanShip: -1, preciShip: 1 }, 'core −1 member (harder), add-on +1 (easier)');
});

test('层数转移: battle start moves half the lowest active bond’s layers to the highest one', () => {
  const reg = getDefaultRegistry();
  const ctx = ctxStub();
  ctx.ev = { input: { bonds: { yanShip: { active: true, layers: 10 }, preciShip: { active: true, layers: 31 }, dead: { active: false, layers: 99 } } } };
  reg.get(hexEffectKey('hex_layershift')).onBattleStart(ctx);
  assert.equal(ctx.ev.input.bonds.yanShip.layers, 5, 'the lowest (10 → 5) pays half into the highest');
  assert.equal(ctx.ev.input.bonds.preciShip.layers, 36, '31 + 5');
  assert.equal(ctx.ev.input.bonds.dead.layers, 99, 'an inactive bond never takes part');
  const solo = ctxStub();
  solo.ev = { input: { bonds: { yanShip: { active: true, layers: 9 } } } };
  reg.get(hexEffectKey('hex_layershift')).onBattleStart(solo);
  assert.equal(solo.ev.input.bonds.yanShip.layers, 9, 'one active bond: nothing to transfer');
});

test('商店契约: free refreshes, and the first operator after a refresh costs 1 less', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_shopcontract'));
  const ctx = ctxStub();
  h.onHexPick(ctx);
  assert.equal(ctx.counter('hex:hex_shopcontract:armed'), 0, 'nothing is armed before a refresh');
  ctx.ev = { kind: 'chess', price: 4, slot: { id: 'chess_char_1_01' } };
  h.onPrice(ctx);
  assert.equal(ctx.ev.price, 4, 'no discount without a refresh');
  ctx.ev = { slots: [], free: false, price: 1 };
  h.onRefresh(ctx);
  ctx.ev = { kind: 'chess', price: 4, slot: { id: 'chess_char_1_01' } };
  h.onPrice(ctx);
  assert.equal(ctx.ev.price, 3, 'the first operator after the refresh is 1 cheaper');
  ctx.ev = { piece: { kind: 'chess', uid: 1 }, slot: { id: 'chess_char_1_01' }, price: 3, kind: 'chess' };
  h.onBuy(ctx);
  ctx.ev = { kind: 'chess', price: 4, slot: { id: 'chess_char_2_01' } };
  h.onPrice(ctx);
  assert.equal(ctx.ev.price, 4, 'only the first purchase is discounted');
});

test('精英共鸣: 5 % per elite on the board promotes the operator just bought', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_eliteresonance'));
  const board = [{ kind: 'chess', golden: true }, { kind: 'chess', golden: true }, { kind: 'chess', golden: false }];
  const hit = ctxStub({ board: () => board, rng: () => 0.05 });
  hit.ev = { kind: 'chess', piece: { kind: 'chess', uid: 7 } };
  h.onBuy(hit);
  assert.deepEqual(hit.promoted, [7], '2 elites → 10 %; the roll 0.05 promotes');
  const miss = ctxStub({ board: () => board, rng: () => 0.5 });
  miss.ev = { kind: 'chess', piece: { kind: 'chess', uid: 8 } };
  h.onBuy(miss);
  assert.deepEqual(miss.promoted, [], '0.5 ≥ 10 %: no promotion');
  const none = ctxStub({ board: () => board, rng: () => 0 });
  const noBoard = ctxStub({ board: () => [], rng: () => 0 });
  noBoard.ev = { kind: 'chess', piece: { kind: 'chess', uid: 9 } };
  h.onBuy(noBoard);
  assert.deepEqual(noBoard.promoted, [], 'no elite on the board: 0 %');
  void none;
});

test('装备转化: a discarded (player) item pays its price back; a replaced one does not', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_itemrefund'));
  const gd = { ...DATA, itemPrice: () => 2 };
  const ctx = ctxStub({ gd });
  ctx.ev = { item: { kind: 'item', id: 'chess_item_1_01_e_a' }, reason: 'player' };
  h.onDestroy(ctx);
  assert.equal(ctx.funds, 2, 'the price comes back');
  const replace = ctxStub({ gd });
  replace.ev = { item: { kind: 'item', id: 'chess_item_1_01_e_a' }, reason: 'replace' };
  h.onDestroy(replace);
  assert.equal(replace.funds, 0, 'a replaced item is not a discard');
});

test('远见透支: a 远见-discounted purchase costs 1 life', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_foresightdebt'));
  const data = { bonds: { visiShip: { buffs: [{ key: 'bond_multi_layer_char_goods_price_bond_discount', bb: { discount: 1, bond: 'visiShip' } }] } } };
  const ctx = ctxStub({
    data, bondActive: (id) => id === 'visiShip', chessRecord: () => ({ bonds: ['visiShip'] }),
    counters: { 'bondaddon:visi:disc': 1 },
  });
  ctx.ev = { kind: 'chess', price: 2, slot: { id: 'chess_char_1_01' } };
  h.onBuy(ctx);
  assert.equal(ctx.lp, 11, '1 life paid');
  const other = ctxStub({
    data, bondActive: (id) => id === 'visiShip', chessRecord: () => ({ bonds: ['yanShip'] }),
    counters: { 'bondaddon:visi:disc': 1 },
  });
  other.ev = { kind: 'chess', price: 3, slot: { id: 'chess_char_2_01' } };
  h.onBuy(other);
  assert.equal(other.lp, 12, 'tier 1 only discounts 远见 operators: someone else pays nothing');
});

// 业主 2026-11-22「协议源石孤注一掷增加效果获得4块钱」：卡面多了一笔「获得时」的钱（`effect.onPick.funds`，
// 与战备津贴同一种写法，走 ctx.addFunds 的 'hex' 通道 ⇒ 不占 n19 的一回合获得上限），战斗半段一字未动。
test('孤注一掷: the data declares a four-round battle passive (the ref carries the expiry) and a 4-fund pick', () => {
  const reg = getDefaultRegistry();
  assert.equal(typeof reg.get(hexEffectKey('hex_allin')).onHexPick, 'function');
  const rec = HEXTECH.playerHexes.hex_allin;
  assert.deepEqual(rec.effect.battleForRounds, { rounds: 4, battle: { atkPct: 200 } });
  assert.deepEqual(rec.effect.onPick, { funds: 4 }, '获得时立即得到 4 资金');
  assert.ok(rec.desc.startsWith('获得时立即得到 4 资金；'), '卡面先写钱，再写 4 回合的加成');
});

test('chess grants: `tier: \'level\'` draws the current 调度中心 level tier (量产线 / 精锐预兆)', () => {
  const reg = getDefaultRegistry();
  /** A ctx stub recording the tiers and how many operators were asked for. */
  const ctxAt = (level) => {
    const rolls = [];
    const grants = [];
    return {
      rolls, grants, level,
      shopLevel: () => level,
      rollChess: ({ tier }) => { rolls.push(tier); return `chess_char_${tier}_01`; },
      grantChess: (id) => { grants.push(id); return { id }; },
    };
  };
  for (const level of [1, 3, 6]) {
    const mass = ctxAt(level);
    reg.get(hexEffectKey('hex_massprod')).onRoundStart(mass);
    assert.deepEqual(mass.rolls, [level], `量产线 at level ${level}`);
    assert.equal(mass.grants.length, 1);
    // 精锐预兆 grants three copies of ONE operator (同名 3 张 → it merges on the spot)
    const recruit = ctxAt(level);
    const h = reg.get(hexEffectKey('hex_recruit'));
    h.onHexPick(recruit);
    assert.deepEqual(recruit.rolls, [level], `精锐预兆 rolls once at level ${level}`);
    assert.deepEqual(recruit.grants, [`chess_char_${level}_01`, `chess_char_${level}_01`, `chess_char_${level}_01`], 'three copies of the same operator');
    recruit.rolls.length = 0;
    h.onRoundStart(recruit);
    assert.deepEqual(recruit.rolls, [], '精锐预兆 has no per-round part any more');
  }
});

test('rollOffers: 3 distinct hexes the player does not own, drawn by rarity weight', () => {
  const rng = createRng(4242);
  const weights = Object.fromEntries(HEXTECH.rarities.map((r) => [r.id, r.weight]));
  const first = rollOffers(rng, { pool: PLAYER, weights, owned: [], count: 3 });
  assert.equal(first.length, 3);
  assert.equal(new Set(first).size, 3);
  for (const id of first) assert.ok(PLAYER.some((h) => h.id === id), id);
  // owned hexes are never offered again
  const again = rollOffers(rng, { pool: PLAYER, weights, owned: first, count: 3 });
  for (const id of again) assert.ok(!first.includes(id), `${id} was already owned`);
  // the weights favour silver over prismatic (seeded, deterministic)
  const rng2 = createRng(7);
  let silver = 0;
  let prismatic = 0;
  for (let i = 0; i < 200; i++) {
    for (const id of rollOffers(rng2, { pool: PLAYER, weights, owned: [], count: 3 })) {
      const h = PLAYER.find((x) => x.id === id);
      if (h.rarity === 'silver') silver++;
      else if (h.rarity === 'prismatic') prismatic++;
    }
  }
  assert.ok(silver > prismatic * 2, `silver ${silver} vs prismatic ${prismatic}`);
  // an exhausted pool gives fewer than `count`
  assert.equal(rollOffers(rng, { pool: PLAYER.slice(0, 2), weights, owned: [], count: 3 }).length, 2);
});

test('enemy draws: one hex of the picked rarity, never a repeat, adjacent rarity when that pool is empty', () => {
  const rng = createRng(99);
  assert.equal(pickEnemyRarity(rng, ['gold', 'silver', 'gold']), pickEnemyRarity(createRng(99), ['gold', 'silver', 'gold']), 'deterministic');
  const rarity = pickEnemyRarity(rng, ['silver']);
  assert.equal(rarity, 'silver');
  const first = pickEnemyHex(rng, { pool: ENEMY, owned: [], rarity: 'silver' });
  assert.equal(ENEMY.find((h) => h.id === first).rarity, 'silver');
  // every silver hex owned → falls through to the adjacent rarity instead of repeating
  const allSilver = ENEMY.filter((h) => h.rarity === 'silver').map((h) => h.id);
  const next = pickEnemyHex(rng, { pool: ENEMY, owned: allSilver, rarity: 'silver' });
  assert.ok(next && !allSilver.includes(next), `fell back to ${next}`);
  // the whole pool owned → null
  assert.equal(pickEnemyHex(rng, { pool: ENEMY, owned: ENEMY.map((h) => h.id), rarity: 'prismatic' }), null);
  assert.deepEqual(rarityFallbackOrder('prismatic'), ['prismatic', 'gold', 'silver']);
  assert.deepEqual(rarityFallbackOrder('silver'), ['silver', 'gold', 'prismatic']);
});

test('sumEnemyMods multiplies the owned hexes, with the cumulative bound kept sane', () => {
  // a verb card carries no `mods` at all (docs/META.md 协议源石), so the HP sweep only looks at the multiplier cards
  const hp = ENEMY.filter((h) => h.mods && h.mods.hpMul).sort((a, b) => b.mods.hpMul - a.mods.hpMul);
  const merged = sumEnemyMods(hp.slice(0, 3));
  // The worst three draws. The history of this number, so the next data change cannot move it silently:
  //   2.025  (1.35 × 1.25 × 1.20: 巨兽之魂 / 深渊灌注 / 过路费) with a 2.05 ceiling;
  //   2.19375 (精英化 enters at +30 % HP on 2026-10-15 — 1.35 × 1.30 × 1.25) with a 2.20 ceiling. That widening was
  //           DELIBERATE: 精英化 was given as "+30 % ATK / DEF / HP" and pays for it with 10 % fewer bodies (countSub),
  //           exactly the trade 虫群 makes in the other direction;
  //   2.2815 (1.35 × 1.30 × 1.30) now — 过路费's HP half moved 20 % → 30 % (业主 2026-10-20: 「生命提升改成30%」), so the
  //           worst three are 巨兽之魂 / 精英化 / 过路费. Same rule: the ceiling follows the data, it is not a budget the
  //           card had to fit into — it exists so an accidental extra +HP card shows up here instead of in a match.
  assert.ok(merged.hpMul > 1 && merged.hpMul <= 2.29, `three HP hexes = ${merged.hpMul}`);
  assert.deepEqual(sumEnemyMods([]), {});
  assert.deepEqual(sumEnemyMods([{ mods: { atkMul: 1.1 } }, { mods: { atkMul: 1.2, speedMul: 1.1 } }]), { atkMul: 1.32, speedMul: 1.1 });
  // A verb card CAN carry a small trade-off multiplier (the ninth batch's 物转法 −30 % ATK, 势不可挡 −50 % speed), so
  // the check is not "verbs are empty" — it is the thing that actually matters: a verb card can never move the HP
  // ceiling. (It used to read `deepEqual(sumEnemyMods(verbs), {})`, which the new cards made false without any
  // balance meaning: no HP multiplier is involved.)
  const verbs = ENEMY.filter((h) => h.verb);
  assert.ok(verbs.length > 0, 'the roster has verb cards');
  assert.deepEqual(sumEnemyMods(verbs).hpMul, undefined, 'a verb card carries no HP multiplier');
});

test('the battle part of a hex ref becomes operator mods (directMods vocabulary)', () => {
  // the fifth batch (2026-10-11) put a script key beside the passive: `drill` / `armor` are BATTLE_SPEC_KEYS, not mods,
  // so battleModsOf keeps reading only the `battle` half (a script key that leaked into `mods` would corrupt the stats).
  assert.deepEqual(battleModsOf({ battle: { atkPct: 20, aspd: 10 }, drill: { atkPerRound: 5, aspdPerRound: 4 } }), { atkPct: 0.2, aspd: 10 });
  // the v0.3.0 name of the ASPD field is still read (an already-built data set)
  assert.deepEqual(battleModsOf({ battle: { atkPct: 10, aspdPct: 8 } }), { atkPct: 0.1, aspd: 8 });
  assert.deepEqual(battleModsOf({ battle: { defPct: 18, resFlat: 10 }, armor: { defRatio: 100 } }), { defPct: 0.18, resFlat: 10 });
  assert.deepEqual(battleModsOf({ battle: { maxHpPct: 12, firstLeakFree: true } }), { hpPct: 0.12 });
  assert.equal(battleModsOf({}), null);
  assert.equal(battleModsOf(null), null);
});

test('虫群 (countAdd) adds enemies to the normal groups and keeps the leader alone', () => {
  const spawns = [
    { enemyKey: 'e1', count: 4, tag: null, mods: { hpMul: 1.1, slot: 'N' } },
    { enemyKey: 'boss', count: 1, tag: 'boss', mods: { atkMul: 1.1, slot: 'N' } },
  ];
  const out = applyEnemyHexes(spawns, { countAdd: 1, hpMul: 0.92 });
  assert.equal(out[0].count, 5, 'one more of the normal group');
  assert.ok(Math.abs(out[0].mods.hpMul - 1.1 * 0.92) < 1e-9, 'the trade-off multiplier rides along');
  assert.equal(out[1].count, 1, 'the leader is never multiplied out');
  assert.equal(out[1].mods.atkMul, 1.1, 'and keeps the leader mod set (no hpMul)');
  assert.equal(spawns[0].count, 4, 'copy-on-write: the shared wave spec is untouched');
  // no hex at all: the same array comes back
  assert.equal(applyEnemyHexes(spawns, null), spawns);
});

test('enemyHexPayout reads the enemy side’s paying hex (过路费), capped at 5 a battle', () => {
  const m = { gd: { hex: (id) => HEXTECH.enemyHexes[id] || null }, enemyHexes: [{ id: 'ehex_toll' }] };
  // 业主 2026-10-20: 「给加钱加上限5」 — the record carries the cap now, so the reader hands it back
  assert.deepEqual(enemyHexPayout(m), { perLeak: 1, cap: 5 });
  assert.equal(enemyHexPayout({ ...m, enemyHexes: [{ id: 'ehex_fury' }] }), null);
  assert.equal(enemyHexPayout({ ...m, enemyHexes: [] }), null);
});

test('enemyHexPayoutFor turns a battle’s own leaks into coins, capped and uncounted-leak-free', () => {
  const m = { gd: { hex: (id) => HEXTECH.enemyHexes[id] || null }, enemyHexes: [{ id: 'ehex_toll' }] };
  const leak = (n, counted = true) => Array.from({ length: n }, () => ({ enemyKey: 'e1', counted }));
  assert.equal(enemyHexPayoutFor(m, leak(3)), 3, '1 fund per counted leak');
  assert.equal(enemyHexPayoutFor(m, leak(12)), 5, 'capped at 5 a battle');
  assert.equal(enemyHexPayoutFor(m, leak(3, false)), 0, 'a leak that costs no LP buys no funds');
  assert.equal(enemyHexPayoutFor(m, leak(4).concat(leak(3, false))), 4, 'only the counted ones pay');
  assert.equal(enemyHexPayoutFor(m, []), 0, 'a perfect battle pays nothing');
  assert.equal(enemyHexPayoutFor({ ...m, enemyHexes: [] }, leak(3)), 0, 'no card, no money');
});

// ---- fourth batch (the owner's review of 2026-10-09): the 13 new player hexes ----------------------------------------

test('战功簿: funds per 5 knock-outs, capped a round (the mirror of 战损回收)', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_merit'));
  const at = (killed) => {
    const ctx = ctxStub();
    ctx.ev = { result: { killed, leaked: [], perfect: true } };
    h.onBattleResult(ctx);
    return ctx.pending;
  };
  assert.equal(at(4), 0, 'below the step pays nothing');
  assert.equal(at(5), 1, 'exactly 5 → 1');
  assert.equal(at(14), 2, 'floor(14/5) = 2');
  assert.equal(at(100), 4, 'capped at 4 a round');
  assert.equal(at(0), 0, 'a battle without kills pays nothing');
});

test('配给制: a sale pays +1, at most 5 a round, and the cap resets with the round', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_rationing'));
  const ctx = ctxStub();
  ctx.ev = { piece: { kind: 'chess', id: 'chess_char_1_01_a' }, gain: 1 };
  for (let i = 0; i < 6; i++) h.onSold(ctx);
  assert.equal(ctx.funds, 5, 'five sales pay, the sixth is capped');
  // an item is never a sale of an operator
  const items = ctxStub();
  items.ev = { piece: { kind: 'item', id: 'chess_item_1_01_e_a' }, gain: 1 };
  h.onSold(items);
  assert.equal(items.funds, 0, 'an item sale pays nothing');
  // the counter is keyed by the round: the next round pays again
  ctx.round = 4;
  h.onSold(ctx);
  assert.equal(ctx.funds, 6, 'a new round resets the cap');
});

test('军需官: a level-up refunds half the price paid (floored)', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_quartermaster'));
  const at = (price) => {
    const ctx = ctxStub();
    ctx.ev = { level: 4, price };
    h.onLevelUp(ctx);
    return ctx.funds;
  };
  assert.equal(at(8), 4, '8 → 4');
  assert.equal(at(5), 2, '5 → floor(2.5) = 2');
  assert.equal(at(0), 0, 'a free level-up refunds nothing');
  assert.equal(at(undefined), 0, 'no price in the event → nothing');
});

test('军械库: the item spec names a choices.json pool, not a tier (the pool carries "≤ shop level")', () => {
  const rec = HEXTECH.playerHexes.hex_arsenal;
  assert.deepEqual(rec.effect.onRoundStart, { item: { pool: 'pool_equip_normal', count: 1 } });
  // the pool the card names is the shop-eligible one capped at the shop level
  const pool = DATA.choices.pools.pool_equip_normal;
  assert.ok(pool, 'pool_equip_normal exists');
  assert.equal(pool.kind, 'equip');
  assert.equal(pool.maxTier, 'shopLevel', 'the pool itself is what caps the tier at the 调度中心 level');
});

test('军械库 through the real ctx: the pool branch rolls and grants; 后勤整备 walks the 进阶 tier ladder', () => {
  const reg = getDefaultRegistry();
  // a ctx recording whether the pool path was taken and what was granted
  const rolls = [];
  const grants = [];
  const ctx = ctxStub({
    rollPool: (poolId) => { rolls.push(poolId); return { kind: 'item', id: 'chess_item_2_01_e_a' }; },
    rollItem: () => 'chess_item_1_01_e_a',
    grantItem: (id) => { grants.push(id); return { id }; },
  });
  reg.get(hexEffectKey('hex_arsenal')).onRoundStart(ctx);
  assert.deepEqual(rolls, ['pool_equip_normal'], 'the pool branch is taken');
  assert.deepEqual(grants, ['chess_item_2_01_e_a'], 'the rolled item is granted');
  // 后勤整备 (2026-10-12 rebalance) takes NEITHER branch: it grants a GOLDEN (进阶) item, and the every-2-rounds half
  // asks for one tier above the last one it actually granted (x = 上次获得装备阶级)
  const asked = [];
  const golden = [];
  const ladder = ctxStub({
    rollPool: () => { throw new Error('后勤整备 must not use the pool path'); },
    rollItem: () => { throw new Error('后勤整备 must not use the base-item path'); },
    rollGoldenItem: ({ tier }) => { asked.push(tier); return `golden_t${tier}`; },
    grantItem: (id) => { golden.push(id); return { id }; },
  });
  reg.get(hexEffectKey('hex_logistics')).onHexPick(ladder);
  assert.deepEqual(asked, [1], 'the pick grants a 1 阶进阶装备');
  assert.deepEqual(golden, ['golden_t1'], 'the golden item is granted');
  reg.get(hexEffectKey('hex_logistics')).onRoundStart(ladder);
  assert.deepEqual(asked, [1, 2], 'x = 上次获得装备阶级 + 1');
  assert.deepEqual(golden, ['golden_t1', 'golden_t2']);
  // a golden takes TWO spare copies of its base item out of the shared stock, so a round with none grants nothing and
  // does NOT advance the ladder — the next scheduled round asks for the same tier again
  const dry = [];
  const barren = ctxStub({
    rollGoldenItem: ({ tier }) => { dry.push(tier); return null; },
    grantItem: () => { throw new Error('a null roll grants nothing'); },
  });
  barren.counters['hex:hex_logistics:goldenTier'] = 3;
  reg.get(hexEffectKey('hex_logistics')).onRoundStart(barren);
  assert.deepEqual(dry, [4], 'the tier is asked for again');
  assert.equal(barren.counters['hex:hex_logistics:goldenTier'], 3, 'a failed roll leaves the ladder where it was');
});

test('battle mods of the fourth batch: blockCnt / spRecoveryFlat / spCostFlat pass through verbatim', () => {
  assert.deepEqual(battleModsOf({ battle: { blockCnt: 1, maxHpPct: 20 } }), { hpPct: 0.2, blockCnt: 1 });
  assert.deepEqual(battleModsOf({ battle: { spRecoveryFlat: 0.15 } }), { spRecoveryFlat: 0.15 });
  assert.deepEqual(battleModsOf({ battle: { spCostFlat: -3 } }), { spCostFlat: -3 });
  // unchanged behaviour for the first three batches
  assert.deepEqual(battleModsOf({ battle: { atkPct: 16 } }), { atkPct: 0.16 });
});

test('every fourth-batch card that acts in battle declares a BATTLE_SPEC_KEYS key (the 装甲破坏 regression gate)', () => {
  const reg = getDefaultRegistry();
  const BATTLE = ['hex_holdline', 'hex_firingline', 'hex_laststand', 'hex_overdrive', 'hex_fieldhospital', 'hex_lossamp'];
  for (const id of BATTLE) {
    const rec = HEXTECH.playerHexes[id];
    const spec = Object.keys(rec.effect);
    assert.ok(spec.some((k) => BATTLE_SPEC_KEYS.includes(k)), `${id} (${spec.join(',')}) must be declared in BATTLE_SPEC_KEYS`);
    // and the registered handler exists
    assert.ok(reg.get(hexEffectKey(id)), `hex:${id} handler`);
  }
  // the `battle`-only cards of the batch need no extra key (教官批注; 盾墙 / 战争机器 grew a script key in the fifth batch
  // and are covered by the gate below, so they are asserted to carry their passive here and their key there)
  for (const id of ['hex_shieldwall', 'hex_drillsergeant', 'hex_warmachine']) {
    assert.ok(HEXTECH.playerHexes[id].effect.battle, `${id} carries a battle passive`);
  }
});

test('every fifth-batch card that acts in battle declares a BATTLE_SPEC_KEYS key (2026-10-11 gate)', () => {
  const reg = getDefaultRegistry();
  // the four cards of the owner's 2026-10-11 review, with the script key each one's module reads
  const BATTLE = {
    hex_drill: 'drill', hex_armor: 'armor', hex_shieldwall: 'shieldwall', hex_warmachine: 'warmachine',
  };
  for (const [id, key] of Object.entries(BATTLE)) {
    const rec = HEXTECH.playerHexes[id];
    assert.ok(rec, `${id} is in the roster`);
    assert.ok(Object.keys(rec.effect).includes(key), `${id} declares the ${key} script key`);
    // the gate itself: a script key not declared in BATTLE_SPEC_KEYS makes the ref `battle: false` and the module never
    // runs (the §29.8 trap) — hasBattlePart is what addHexRef asks
    assert.ok(BATTLE_SPEC_KEYS.includes(key), `${key} must be declared in BATTLE_SPEC_KEYS`);
    assert.ok(hasBattlePart(rec.effect), `${id}: the ref must reach the battle`);
    assert.ok(rec.effect.battle, `${id} keeps its static passive alongside the script`);
    assert.ok(reg.get(hexEffectKey(id)), `hex:${id} handler`);
  }
});

test('every sixth-batch card that acts in battle declares a BATTLE_SPEC_KEYS key (the owner’s 2026-10-11 list)', () => {
  const reg = getDefaultRegistry();
  // 雷区 / 破隐 are 1阶, 近大远小 / 神经毒素 / 跳弹 2阶 and 人祭 / 债务 3阶 — the owner's tiers, verbatim. 债务 is the only
  // card of the batch with no battle part at all (its watcher is a prep-phase `effect:hexdebt` ref on the teammate).
  const BATTLE = {
    hex_humanrite: 'humanRite',
    hex_rangedist: 'rangedist',
    hex_minefield: 'minefield',
    hex_breaker: 'breaker',
    hex_neurotoxin: 'neurotoxin',
    hex_ricochet: 'ricochet',
  };
  for (const [id, key] of Object.entries(BATTLE)) {
    const rec = HEXTECH.playerHexes[id];
    assert.ok(rec, `${id} is in the roster`);
    assert.ok(Object.keys(rec.effect).includes(key), `${id} declares the ${key} script key`);
    // the gate itself: a script key not declared in BATTLE_SPEC_KEYS makes the ref `battle: false` and the module never
    // runs (§29.8) — hasBattlePart is what addHexRef asks
    assert.ok(BATTLE_SPEC_KEYS.includes(key), `${key} must be declared in BATTLE_SPEC_KEYS`);
    assert.ok(hasBattlePart(rec.effect), `${id}: the ref must reach the battle`);
    assert.ok(reg.get(hexEffectKey(id)), `hex:${id} handler`);
  }
  // 债务 and the tiers/rarities the owner gave
  const tiers = {
    hex_humanrite: 'prismatic', hex_debt: 'prismatic', hex_rangedist: 'gold', hex_minefield: 'silver',
    hex_breaker: 'silver', hex_neurotoxin: 'gold', hex_ricochet: 'gold',
  };
  for (const [id, rarity] of Object.entries(tiers)) {
    assert.equal(HEXTECH.playerHexes[id].rarity, rarity, `${id} is ${rarity}`);
  }
  assert.equal(hasBattlePart(HEXTECH.playerHexes.hex_debt.effect), false, '债务 never reaches a battle');
  assert.ok(reg.get(hexEffectKey('hex_debt')), 'hex:hex_debt handler');
});

test('幽魂形态: the item spec names ONE items.json record — the remake’s own 幽魂, and the id branch grants it', () => {
  const rec = HEXTECH.playerHexes.hex_ghostform;
  // 业主 2026-10-24:「幽魂形态，加个转职球效果然后发两件」 — two copies, and the item itself is a 变形同构体 carrier.
  assert.deepEqual(rec.effect.onPick, { item: { id: 'chess_item_9_90_e_a', count: 2 } });
  // the id must resolve in the GENERATED data (the roster cannot check that itself, so the test does)
  const item = DATA.items['chess_item_9_90_e_a'];
  assert.ok(item, 'the id resolves in data/items.json');
  assert.equal(item.name, '幽魂');
  assert.equal(item.itemType, 'EQUIP');
  assert.equal(item.shopExcluded, true, 'no shop / 道具补给 / pool_equip_* draw can offer it');
  assert.equal(item.mergeable, false, 'and it never merges');
  assert.equal(item.upgradeNum, 100, 'the official "never merges" marker (突变细胞)');
  assert.equal(item.params.dmgCap, 100, 'the battle half reads this number (items/battle.js BY_ITEM)');
  assert.equal(hasBattlePart(rec.effect), false, 'the card itself never reaches a battle — its ITEM does');
  // the real ctx: the id branch grants exactly that record and rolls nothing
  const reg = getDefaultRegistry();
  const grants = [];
  const ctx = ctxStub({
    rollPool: () => { throw new Error('an explicit id must not roll a pool'); },
    rollItem: () => { throw new Error('an explicit id must not roll a base item'); },
    grantItem: (id) => { grants.push(id); return { id }; },
  });
  reg.get(hexEffectKey('hex_ghostform')).onHexPick(ctx);
  assert.deepEqual(grants, ['chess_item_9_90_e_a', 'chess_item_9_90_e_a'], 'the record the card names is what lands in the hand — twice');
  assert.ok(reg.get(hexEffectKey('hex_ghostform')), 'hex:hex_ghostform handler');
});

test('every tenth-batch card that acts in battle declares a BATTLE_SPEC_KEYS key (the owner’s 2026-10-12 list)', () => {
  const reg = getDefaultRegistry();
  // 逻各斯 / 你我一体 are 3阶, the owner's tiers verbatim. Both act ONLY in battle: 逻各斯 is an aura over every own
  // operator's range, 你我一体 a shared HP pool + a focus-fire multiplier. Neither carries a `params.battle` passive, so
  // each is exactly the §29.8 trap the BATTLE_SPEC_KEYS declaration exists to close.
  const BATTLE = { hex_logos: 'logos', hex_onebody: 'oneBody' };
  for (const [id, key] of Object.entries(BATTLE)) {
    const rec = HEXTECH.playerHexes[id];
    assert.ok(rec, `${id} is in the roster`);
    assert.equal(rec.rarity, 'prismatic', `${id} is 3阶`);
    assert.ok(Object.keys(rec.effect).includes(key), `${id} declares the ${key} script key`);
    assert.ok(BATTLE_SPEC_KEYS.includes(key), `${key} must be declared in BATTLE_SPEC_KEYS`);
    assert.ok(hasBattlePart(rec.effect), `${id}: the ref must reach the battle`);
    assert.equal(rec.effect.battle, undefined, `${id} is an ownership-only mechanic (no static passive)`);
    assert.ok(reg.get(hexEffectKey(id)), `hex:${id} handler`);
  }
  // the owner's numbers, verbatim: 120 % of ATK / 9999999, and ×1.5
  assert.deepEqual(HEXTECH.playerHexes.hex_logos.effect.logos, { atkPct: 120, damage: 9999999 });
  // 业主 2026-10-24: the duplicate-count + ATK half joined the shared pool / focus fire.
  assert.deepEqual(HEXTECH.playerHexes.hex_onebody.effect.oneBody, { dmgPct: 150, atkPerCopyPct: 50 });
});

// 业主 2026-10-26：「敌方协议亡语，120%的数值降低到50%。悬赏倍增，加个对悬赏怪增加30%伤害的效果。」 The two records plus
// the battle-side declaration each of them needs (a spec key missing from BATTLE_SPEC_KEYS makes the ref prep-only and
// the card silently inert).
test('2026-10-26 rebalance: 亡语 120 % → 50 %, and 悬赏倍增 grows the 对悬赏怪 +30 % damage half', () => {
  // 亡语: the record is what the script reads (`pnum(p.ratio…)`), and the card face says the same number
  const rattle = HEXTECH.enemyHexes.ehex_deathrattle;
  assert.equal(rattle.params.ratio, 0.5, 'the blast is 50 % of the enemy ATK now');
  assert.equal(rattle.params.shape, 'plus', 'the four surrounding tiles are unchanged');
  assert.equal(rattle.params.radius, 1);
  assert.ok(!rattle.desc.includes('120'), `the card text no longer says 120 %: ${rattle.desc}`);
  assert.match(rattle.desc, /50%/, 'and it states 50 % instead');
  // 悬赏倍增: the money half stays, the new damage half is a battle mechanic
  const bounty = HEXTECH.playerHexes.hex_bountytriple;
  assert.equal(bounty.effect.bountyMul, 3, 'the bounty income is still ×3');
  assert.deepEqual(bounty.effect.bountyDamage, { pct: 30 }, 'the new half: +30 % to a bounty enemy');
  assert.match(bounty.desc, /悬赏资金 ×3/, 'the text keeps the money half');
  assert.match(bounty.desc, /30%/, 'and states the new damage half');
  // without the declaration the ref is stored with `battle: false` and battleInput drops it — the §29.8 trap
  assert.ok(BATTLE_SPEC_KEYS.includes('bountyDamage'), 'bountyDamage must be in BATTLE_SPEC_KEYS');
  assert.equal(hasBattlePart(bounty.effect), true, 'the card is battle-visible now');
  assert.ok(getDefaultRegistry().get(hexEffectKey('hex_bountytriple')), 'hex:hex_bountytriple handler');
});

// =====================================================================================================================
// §29.34 — the eleventh batch (the owner's own list of 2026-10-13): 13 cards, driven here through their REAL handlers
// with the ctx stub (the fast half; the match-level behaviour is in test/match/hextech.test.js).

test('the eleventh batch: 79 player hexes, the owner’s names and tiers verbatim', () => {
  const names = {
    hex_covenantecho: ['圣约回响', 'prismatic'], hex_meterflip: ['电表倒转·改', 'gold'],
    hex_bondprism: ['盟约棱镜', 'gold'], hex_emergencygrant: ['紧急拨款', 'gold'],
    hex_bondequalize: ['均衡盟约', 'gold'], hex_lastditch: ['背水一战', 'gold'],
    hex_bondparasite: ['盟约寄生', 'silver'], hex_tripleoverdraft: ['三连透支', 'gold'],
    hex_upgraderefresh: ['升级刷新', 'gold'], hex_mastermorph: ['转职大师', 'gold'],
    hex_mastergamble: ['赌狗大师', 'gold'], hex_hrsupply: ['人力部资源', 'gold'], hex_docproject: ['博士投影', 'gold'],
  };
  for (const [id, [name, rarity]] of Object.entries(names)) {
    const rec = HEXTECH.playerHexes[id];
    assert.ok(rec, `${id} is in the roster`);
    assert.equal(rec.name, name, `${id} name`);
    assert.equal(rec.rarity, rarity, `${id} tier`);
  }
  assert.equal(Object.keys(HEXTECH.playerHexes).length, 138, '138 player hexes after the twenty-fourth batch');
});


// =====================================================================================================================
// thirteenth batch (业主 2026-10-19): ten player cards whose whole mechanic is a battle script. What this block pins is
// the INTEGRATION (the scripts themselves are driven on the real sim in hexcards-14a / hexcards-14b):
//   * the record carries its spec key (a missing key gates the script off — silently);
//   * the key is declared in BATTLE_SPEC_KEYS (without it, addHexRef marks the ref prep-only and the battle never sees it);
//   * the id is wired in HEX_SCRIPT_KEYS to that same key (a typo there is the same silent no-op).
test('the thirteenth batch: ten battle-script cards are wired end to end (record → BATTLE_SPEC_KEYS → HEX_SCRIPT_KEYS)', () => {
  const BATCH = {
    hex_untouchable: ['你摸不到', 'prismatic', 'untouchable'],
    hex_pearlglove: ['珠光护手', 'prismatic', 'pearlglove'],
    hex_physarts: ['物法皆修', 'prismatic', 'physarts'],
    hex_quantum: ['量子计算', 'prismatic', 'quantum'],
    hex_tapdance: ['踢踏舞', 'prismatic', 'tapdance'],
    hex_ultrefresh: ['终极刷新', 'prismatic', 'ultrefresh'],
    hex_omenpact: ['不祥契约', 'prismatic', 'omenpact'],
    hex_proteinshake: ['蛋白粉奶昔', 'prismatic', 'proteinshake'],
    hex_frostghost: ['冰霜幽灵', 'silver', 'frostghost'],
    hex_heavyhitter: ['重量级打击手', 'silver', 'heavyhitter'],
  };
  for (const [id, [name, rarity, key]] of Object.entries(BATCH)) {
    const rec = HEXTECH.playerHexes[id];
    assert.ok(rec, id + ' is in the roster');
    assert.equal(rec.name, name, id + ' name');
    assert.equal(rec.rarity, rarity, id + ' tier');
    assert.ok(rec.effect && rec.effect[key] !== undefined, id + ` record carries the '${key}' spec`);
    assert.ok(BATTLE_SPEC_KEYS.includes(key), key + ' is declared in BATTLE_SPEC_KEYS');
    assert.equal(HEX_SCRIPT_KEYS[id], key, id + ' is wired to its script key');
    assert.ok(hasBattlePart(rec.effect), id + ' is battle-visible (hasBattlePart)');
  }
  // the card text itself (owner's wording) — a rewrite of the roster must not silently change it
  assert.equal(HEXTECH.playerHexes.hex_frostghost.desc, '每 12 秒束缚全场敌人 3 秒。');
  assert.equal(HEXTECH.playerHexes.hex_heavyhitter.desc, '作战中，己方干员的攻击额外造成相当于自身最大生命值 20% 的法术伤害。');
});

test('转职大师 / 赌狗大师 / 人力部资源 / 博士投影: the four plain item grants name the owner’s items', () => {
  const reg = getDefaultRegistry();
  const grants = [];
  const ctx = ctxStub({ grantItem: (id, o) => { grants.push([id, o && o.source]); return { id }; } });
  const want = {
    hex_mastermorph: ['chess_item_6_09_e_a', 3], // 变形同构体, the item players call 转职球 (docs/history/0.1.1.md §21.7)
    hex_mastergamble: ['chess_item_5_05_e_a', 2], // 拟态物质
    hex_hrsupply: ['chess_item_6_08_e_a', 1], // 人事部文档 (「人事部档案」 is the owner's shorthand)
    hex_docproject: ['chess_item_5_06_e_a', 1], // 博士投影
  };
  for (const [id, [itemId, count]] of Object.entries(want)) {
    grants.length = 0;
    reg.get(hexEffectKey(id)).onHexPick(ctx);
    assert.deepEqual(grants, Array.from({ length: count }, () => [itemId, 'hex']), `${id} grants ${count} × ${itemId}`);
  }
});

test('盟约棱镜: each distinct NON-CORE bond on the board adds +3 layers to every CORE bond', () => {
  const reg = getDefaultRegistry();
  const gd = { bondIds: Object.keys(DATA.bonds), bond: (id) => DATA.bonds[id] || null };
  const cores = gd.bondIds.filter((id) => gd.bond(id).isCore);
  const nonCores = gd.bondIds.filter((id) => !gd.bond(id).isCore);
  const adds = [];
  const ctx = ctxStub({
    gd, addLayers: (b, n) => { adds.push([b, n]); return n; },
    board: () => [{ kind: 'chess', id: 'x' }, { kind: 'chess', id: 'y' }, { kind: 'token', id: 't' }],
    // two board pieces carrying three distinct non-core bonds between them (one is shared: it counts once)
    chessRecord: (id) => (id === 'x' ? { bonds: [nonCores[0], nonCores[1]] } : { bonds: [nonCores[1], nonCores[2]] }),
  });
  reg.get(hexEffectKey('hex_bondprism')).onRoundStart(ctx);
  assert.deepEqual(adds.map(([b]) => b), cores, 'every core bond got layers, in data order');
  for (const [, n] of adds) assert.equal(n, 9, 'three distinct non-core bonds × 3');
  const none = ctxStub({ gd, board: () => [], addLayers: (b, n) => { adds.push([b, n]); return n; } });
  adds.length = 0;
  reg.get(hexEffectKey('hex_bondprism')).onRoundStart(none);
  assert.deepEqual(adds, [], 'an empty board grants nothing');
});

test('紧急拨款: an ELITE sale pays 6 funds and arms the next refresh’s guaranteed slot; a normal sale pays nothing', () => {
  const reg = getDefaultRegistry();
  const gd = { isGolden: (id) => /_b$/.test(id) };
  const slots = [];
  const ctx = ctxStub({ gd, setShopSlot: (i, s) => { slots.push([i, s]); return true; }, topMemberBond: () => 'preciShip', rollChess: () => 'chess_char_1_01' });
  ctx.ev = { piece: { kind: 'chess', id: 'chess_char_1_01_a' }, gain: 1 };
  reg.get(hexEffectKey('hex_emergencygrant')).onSold(ctx);
  assert.equal(ctx.funds, 0, 'a normal operator pays nothing');
  ctx.ev = { piece: { kind: 'chess', id: 'chess_char_1_01_b' }, gain: 3 };
  reg.get(hexEffectKey('hex_emergencygrant')).onSold(ctx);
  // Owner's rebalance of 2026-10-15: the payout is 2 funds (was 6); 2026-10-31: 2 → 3.
  assert.equal(ctx.funds, 3, 'an elite sale pays the card’s 3 funds at once');
  assert.equal(ctx.counter('hex:hex_emergencygrant:nextTopBond'), 1, 'and arms the guarantee');
  reg.get(hexEffectKey('hex_emergencygrant')).onRefresh(ctx);
  assert.deepEqual(slots, [[0, { kind: 'chess', id: 'chess_char_1_01' }]], 'the next refresh writes slot 0 with the top bond’s operator');
  assert.equal(ctx.counter('hex:hex_emergencygrant:nextTopBond'), 0, 'the arm is spent');
  slots.length = 0;
  reg.get(hexEffectKey('hex_emergencygrant')).onRefresh(ctx);
  assert.deepEqual(slots, [], 'a later refresh writes nothing without an arm');
});

test('均衡盟约: every ACTIVE bond is set to the rounded-up average of the active total (向上取整)', () => {
  const reg = getDefaultRegistry();
  // a / b / c are LAYER bonds of the real roster, so the noStack guard lets them through
  const LAYERED = { a: 'yanShip', b: 'sargonShip', c: 'victoriaShip' };
  const sets = [];
  const ctx = ctxStub({
    bonds: () => ({ [LAYERED.a]: { active: true, layers: 10 }, [LAYERED.b]: { active: true, layers: 5 }, [LAYERED.c]: { active: true, layers: 0 }, kjeragShip: { active: false, layers: 99 } }),
    setLayers: (b, n) => { sets.push([b, n]); return n; },
  });
  reg.get(hexEffectKey('hex_bondequalize')).onRoundStart(ctx);
  assert.deepEqual(sets, [[LAYERED.a, 5], [LAYERED.b, 5], [LAYERED.c, 5]], '15 ÷ 3 = 5 for every active bond (the inactive one is untouched)');
  // 10 / 5 → ceil(7.5) = 8
  const sets2 = [];
  const two = ctxStub({ bonds: () => ({ [LAYERED.a]: { active: true, layers: 10 }, [LAYERED.b]: { active: true, layers: 5 } }), setLayers: (b, n) => { sets2.push([b, n]); return n; } });
  reg.get(hexEffectKey('hex_bondequalize')).onRoundStart(two);
  assert.deepEqual(sets2, [[LAYERED.a, 8], [LAYERED.b, 8]], '向上取整');
  const one = ctxStub({ bonds: () => ({ [LAYERED.a]: { active: true, layers: 10 } }), setLayers: () => { throw new Error('a single active bond needs no equalizing'); } });
  reg.get(hexEffectKey('hex_bondequalize')).onRoundStart(one);
});

// 业主 report 2026-10-14: 「均衡盟约不应该均衡绝技和独行这种层数没意义的」. 独行 / 绝技 (and 调和 / 协防干员) are bonds.json
// `noStack` bonds: the game never shows a layer count for them and no rule reads one, so a share handed to them is
// invisible AND unspendable — while their two sentences are trivially active on the boards the card is aimed at, so they
// used to eat most of the pool. They now take no part: not in the denominator, not in the payout.
test('均衡盟约: a noStack bond (独行 / 绝技 / 调和 / 协防干员) takes no part — it is never set and never counted', () => {
  const reg = getDefaultRegistry();
  // the data really marks the four as layer-less (the guard's premise)
  for (const id of ['soloShip', 'suntShip', 'maniShip', 'emptyShip']) {
    assert.equal(DATA.bonds[id].noStack, true, `premise: ${id} is a noStack bond`);
    assert.deepEqual(DATA.bonds[id].layerMilestones, [], `premise: ${id} has no layer milestone`);
  }
  const sets = [];
  // 独行 (solo, thresholds [1]) and 绝技 (sunt, [2,5]) are ACTIVE and hold layers the player can never spend; 精准 and
  // 迅捷 are real layer bonds. The pool is 20 + 10 = 30 over TWO bonds → 15 each; 独行 / 绝技 are never written.
  const ctx = ctxStub({
    bonds: () => ({
      soloShip: { active: true, layers: 40 },
      suntShip: { active: true, layers: 30 },
      preciShip: { active: true, layers: 20 },
      swiftShip: { active: true, layers: 10 },
    }),
    setLayers: (b, n) => { sets.push([b, n]); return n; },
  });
  reg.get(hexEffectKey('hex_bondequalize')).onRoundStart(ctx);
  assert.deepEqual(sets, [['preciShip', 15], ['swiftShip', 15]], 'only the layer bonds are set, to 30 ÷ 2');
  // … and they are out of the DENOMINATOR too: one layer bond plus two noStack bonds leaves nothing to redistribute
  const sets2 = [];
  const alone = ctxStub({
    bonds: () => ({ soloShip: { active: true, layers: 40 }, suntShip: { active: true, layers: 30 }, preciShip: { active: true, layers: 20 } }),
    setLayers: (b, n) => { sets2.push([b, n]); return n; },
  });
  reg.get(hexEffectKey('hex_bondequalize')).onRoundStart(alone);
  assert.deepEqual(sets2, [], 'a single layer-holding bond needs no equalizing (the noStack ones are not participants)');
});

test('背水一战: the card always arms the battle half, and the LP is SET to 1 on pick (业主 2026-10-24 rework)', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_lastditch'));
  // the battle arm the sim reads: the match stamps it ALWAYS (the card no longer waits for a low LP)
  const input = { playerEffects: [{ key: 'hex:hex_lastditch', data: { hexId: 'hex_lastditch' }, params: {} }] };
  const arm = ctxStub({});
  arm.effects['hex:hex_lastditch'] = { id: 'hex:hex_lastditch', params: {} };
  arm.ev = { input };
  h.onBattleStart(arm);
  assert.equal(arm.effects['hex:hex_lastditch'].params.lastDitch.active, true, 'the ref carries active: true');
  assert.equal(input.playerEffects[0].params.lastDitch.active, true, 'and the battle input’s own copy too');
  // the record itself: 「目标生命自动变为1然后锁血两回合。干员攻击力+50叠层+50%」
  const rec = HEXTECH.playerHexes.hex_lastditch;
  assert.equal(rec.effect.onPick.lpSet, 1, 'the pick sets the LP to 1');
  assert.equal(rec.effect.lastDitch.lockRounds, 2, 'LP loss is locked for two rounds');
  assert.equal(rec.effect.lastDitch.layerMul, 1.5, '叠层 +50%');
  assert.equal(rec.effect.battle.atkPct, 50, '干员攻击力 +50%');
});

/** `ctx.gd` for the two 主权 / 寄生 card tests: the raw data plus the two lookups the handlers ask for. */
const bondGd = () => ({
  bondIds: Object.keys(DATA.bonds),
  bond: (id) => DATA.bonds[id] || null,
});

test('盟约寄生: each round start splits the teammate’s new layers over the own ACTIVE stackable bonds (向上取整)', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_bondparasite'));
  const ref = { id: 'hex:hex_bondparasite', params: { parasite: { partnerId: 'p2', baseline: 10 } } };
  const adds = [];
  const updates = [];
  const partner = { rawLayers: () => ({ yanShip: 16, preciShip: 0, investShip: 0, maniShip: 99 }) };
  const ctx = ctxStub({
    gd: bondGd(),
    effect: (id) => (id === 'hex:hex_bondparasite' ? ref : null),
    player: (id) => (id === 'p2' ? partner : null),
    bonds: () => ({
      yanShip: { active: true, count: 3, layers: 0 },
      preciShip: { active: true, count: 2, layers: 0 },
      investShip: { active: false, count: 1, layers: 0 },
      maniShip: { active: true, count: 1, layers: 0 },   // noStack: never receives a share
    }),
    addLayers: (b, n, opts) => { adds.push([b, n, opts && opts.requireActive]); return n; },
    addEffect: (r) => { updates.push(r); ref.params = r.params; return r; },
  });
  h.onRoundStart(ctx);
  // teammate gained 6 layers (16 − baseline 10), two active stackable own bonds ⇒ ceil(6 / 2) = 3 each
  assert.deepEqual(adds, [['yanShip', 3, true], ['preciShip', 3, true]], 'only the active, stackable bonds, required active');
  assert.equal(updates.length, 1, 'the new total becomes the next baseline');
  assert.equal(updates[0].params.parasite.baseline, 16);
  assert.equal(updates[0].params.parasite.partnerId, 'p2');
  // no new layers ⇒ nothing to split, but the baseline still refreshes (a decrease must not be paid out later)
  adds.length = 0;
  partner.rawLayers = () => ({ yanShip: 12, maniShip: 99 });
  h.onRoundStart(ctx);
  assert.deepEqual(adds, [], 'a negative delta grants nothing');
  assert.equal(updates.at(-1).params.parasite.baseline, 12, 'and re-baselines downwards');
  // solo (no teammate) ⇒ the card is inert
  const solo = ctxStub({
    gd: bondGd(),
    effect: () => ({ id: 'hex:hex_bondparasite', params: { parasite: { partnerId: null, baseline: 0 } } }),
    player: () => null,
    addLayers: () => { throw new Error('no teammate ⇒ no layer gain'); },
  });
  h.onRoundStart(solo);
});

test('三连透支: an elite merge grants an elite of the board’s most numerous bond, and the card lapses for THAT ROUND', () => {
  const reg = getDefaultRegistry();
  const got = [];
  const mk = (round) => ctxStub({
    round,
    topMemberBond: () => 'preciShip',
    rollChess: (o) => {
      assert.equal(o.bond, 'preciShip', 'rolled from the top bond');
      assert.equal(o.ignoreCounts, true, '库存为 0 也照样抽（不按库存校验）');
      return 'chess_char_1_01';
    },
    grantChess: (id, o) => {
      got.push([id, o && o.golden]);
      assert.equal(o && o.requirePool, false, 'grant 不看库存');
      assert.equal(o && o.fromPool, false, 'grant 不从池子扣（不会把 left 扣成负数）');
      return { id };
    },
    ev: { kind: 'chess', piece: { kind: 'chess', id: 'chess_char_1_01_b' }, baseId: 'chess_char_1_01' },
  });
  const h = reg.get(hexEffectKey('hex_tripleoverdraft'));
  // R3: the first elite merge pays…
  const r3 = mk(3);
  h.onMerge(r3);
  assert.deepEqual(got, [['chess_char_1_01', true]], 'an ELITE of the top bond');
  assert.equal(r3.counter('hex:hex_tripleoverdraft:eliteGrant:3'), 1, 'the card is spent FOR ROUND 3');
  // …a second merge in the SAME round pays nothing (本回合失效)…
  h.onMerge(r3);
  assert.equal(got.length, 1, 'a second merge in the same round grants nothing');
  // …but the NEXT round arms it again (the owner's 2026-10-14 wording replaced 「此后失效」 with 「然后本回合失效」)
  const r4 = mk(4);
  h.onMerge(r4);
  assert.deepEqual(got, [['chess_char_1_01', true], ['chess_char_1_01', true]], 'the next round pays once more');
  assert.equal(r4.counter('hex:hex_tripleoverdraft:eliteGrant:4'), 1, 'spent for round 4 too');
  h.onMerge(r4);
  assert.equal(got.length, 2, 'and only once per round');
  // the round-keyed cap is what re-arms it: a shot at a LATER round with no merge yet also pays
  const r9 = mk(9);
  h.onMerge(r9);
  assert.equal(got.length, 3, 'every round arms the card again');
  // an ITEM merge is not an elite operator merge
  const item = ctxStub({ ev: { kind: 'item', piece: { kind: 'item', id: 'x' } }, grantChess: () => { throw new Error('an item merge is not an elite operator merge'); } });
  h.onMerge(item);
});

test('升级刷新: every operator costs 1 less, and the round’s first refresh guarantees a slot of the top bond', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_upgraderefresh'));
  const price = ctxStub();
  price.ev = { kind: 'chess', price: 3 };
  h.onPrice(price);
  assert.equal(price.ev.price, 2, '3 − 1');
  const item = ctxStub();
  item.ev = { kind: 'item', price: 4 };
  h.onPrice(item);
  assert.equal(item.ev.price, 4, 'only operators are discounted');
  const slots = [];
  const ctx = ctxStub({
    roundStats: () => ({ refreshes: 1 }), topMemberBond: () => 'preciShip', rollChess: () => 'chess_char_1_01',
    setShopSlot: (i, s) => { slots.push([i, s]); return true; },
  });
  h.onRefresh(ctx);
  assert.deepEqual(slots, [[0, { kind: 'chess', id: 'chess_char_1_01' }]], 'the first refresh of the round writes slot 0');
  slots.length = 0;
  const later = ctxStub({
    roundStats: () => ({ refreshes: 2 }), topMemberBond: () => 'preciShip', rollChess: () => 'chess_char_1_01',
    setShopSlot: (i, s) => { slots.push([i, s]); return true; },
  });
  h.onRefresh(later);
  assert.deepEqual(slots, [], 'the second refresh of the round writes nothing');
});

test('电表倒转·改: on a FREE refresh the card has a 15 % chance to make this refresh’s operators cost 0', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_meterflip'));
  const hit = ctxStub({ rng: () => 0.1, freeShopChess: () => { hit.freed = true; return 4; } });
  hit.ev = { free: true, price: 0 };
  h.onRefresh(hit);
  assert.equal(hit.freed, true, 'a hit frees the operators');
  const miss = ctxStub({ rng: () => 0.9, freeShopChess: () => { miss.freed = true; return 4; } });
  miss.ev = { free: true, price: 0 };
  h.onRefresh(miss);
  assert.notEqual(miss.freed, true, 'a miss changes nothing');
  const paid = ctxStub({ rng: () => 0.1, freeShopChess: () => { paid.freed = true; return 4; } });
  paid.ev = { free: false, price: 3 };
  h.onRefresh(paid);
  assert.notEqual(paid.freed, true, 'a paid refresh is not 奇迹');
});



// =====================================================================================================================
// fifteenth batch (业主 2026-10-21): 盟约获得 · 投资天才 · 心之钢

test('盟约获得: floor(largest single-bond gain / 2) goes to every ACTIVE stackable bond', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_bondgain'));
  const adds = [];
  const ctx = ctxStub({
    gd: bondGd(),
    ev: { gainTraitAmount: 7 },
    bonds: () => ({
      yanShip: { active: true, count: 3, layers: 0 },
      preciShip: { active: true, count: 2, layers: 0 },
      investShip: { active: false, count: 1, layers: 0 }, // inactive: no share
      maniShip: { active: true, count: 1, layers: 0 },   // noStack: no share
    }),
    addLayers: (b, n, o) => { adds.push([b, n, o && o.requireActive]); return n; },
  });
  h.onGainTrait(ctx);
  assert.deepEqual(adds, [['yanShip', 3, true], ['preciShip', 3, true]], 'floor(7 / 2) = 3, only the active stackable bonds');
  // X = 1 halves to 0 ⇒ nothing; X = 0 (a trait that grants no layers) ⇒ nothing
  for (const amount of [1, 0]) {
    adds.length = 0;
    const c = ctxStub({
      gd: bondGd(), ev: { gainTraitAmount: amount },
      bonds: () => ({ yanShip: { active: true, count: 3, layers: 0 } }),
      addLayers: (b, n) => { adds.push([b, n]); return n; },
    });
    h.onGainTrait(c);
    assert.deepEqual(adds, [], `X = ${amount} grants nothing`);
  }
});

test('投资天才: 投资人 needs 1 fewer member, 获得时 traits fire once more, and every trigger banks +1 投资人', () => {
  const rec = HEXTECH.playerHexes.hex_investgenius;
  // 业主 2026-10-22「协议投资天才改成三阶」：三个效果一个字没动，换的只是抽取档位（2 阶 → 3 阶）。
  assert.equal(rec.rarity, 'prismatic', '投资天才 is 3阶 since 2026-10-22');
  assert.deepEqual(rec.effect.bondNeedBonus, { bondId: 'investShip', n: 1 });
  assert.equal(rec.effect.gainTraitExtra, 1);
  const ps = { effects: [{ params: rec.effect }] };
  assert.equal(gainTraitExtraOf(ps), 1);
  assert.equal(bondNeedBonusOf(ps, 'investShip'), 1);
  assert.equal(bondNeedBonusOf(ps, 'yanShip'), 0);
  // the need shift is applied to the TIER, not to the displayed member count
  const bond = DATA.bonds.investShip;
  assert.equal(tierFor(bond, 2), 0, '2 members are not enough at the data threshold (3)');
  assert.equal(tierFor(bond, 2, 1), 1, 'with 投资天才 they are');
  // every trigger banks one 投资人 layer (banked even while the bond is inactive)
  const reg = getDefaultRegistry();
  const adds = [];
  const ctx = ctxStub({ ev: {}, addLayers: (b, n, o) => { adds.push([b, n, o]); return n; } });
  reg.get(hexEffectKey('hex_investgenius')).onGainTrait(ctx);
  assert.deepEqual(adds, [['investShip', 1, { reason: 'hex' }]]);
});

test('心之钢: the card and its equipment are wired end to end, and the item grant stops at three', () => {
  const rec = HEXTECH.playerHexes.hex_heartsteel;
  assert.equal(rec.rarity, 'prismatic');
  // The four numbers stay on the card record as the documented copy; the battle reads the ITEM (items/protocol.js
  // chess_item_9_96_e, whose data/items.json params are empty and fall back to exactly these four values).
  assert.deepEqual(rec.effect.heartsteel, { every: 3, dmgMaxHpPct: 100, maxHpGain: 150, layerGain: 2 });
  // 业主 2026-10-26: the battle half is the EQUIPMENT's, so the card has no script key and its ref never has to reach a
  // battle — every source that hands the item out (神器整备 included) gets the behaviour.
  assert.equal(HEX_SCRIPT_KEYS.hex_heartsteel, undefined, 'no card-side battle script any more');
  assert.equal(BATTLE_SPEC_KEYS.includes('heartsteel'), false, 'and no battle spec key either');
  assert.equal(hasBattlePart(rec.effect), false, 'the ref is prep-only');
  assert.ok(getDefaultRegistry().get(hexEffectKey('hex_heartsteel')), 'hex:hex_heartsteel handler');
  const item = DATA.items['chess_item_9_96_e_a'];
  assert.ok(item, 'the id resolves in data/items.json');
  assert.equal(item.name, '心之钢');
  assert.deepEqual(item.grantsBonds, ['steadShip'], 'the carrier counts as a 坚守 member');
  assert.equal(item.shopExcluded, true);
  assert.equal(item.mergeable, false);
  // the pick grants one; the two scheduled round starts (every 2 rounds, first skipped) grant #2 and #3; then nothing
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_heartsteel'));
  const grants = [];
  const ctx = ctxStub({ ev: null, grantItem: (id) => { grants.push(id); return { id }; } });
  h.onHexPick(ctx);
  assert.equal(grants.length, 1, 'the pick grants the first');
  const round = () => h.onRoundStart(ctx);
  round();                                     // R1: skipFirst
  assert.equal(grants.length, 1, 'the pick round’s own round start is skipped');
  round();                                     // R2 (n = 2): (n − 1) % 2 ≠ 0
  assert.equal(grants.length, 1);
  round();                                     // R3 (n = 3): the first scheduled grant
  assert.equal(grants.length, 2);
  round(); round();                            // R5 (n = 5): the second scheduled grant
  round();                                     // R6
  assert.equal(grants.length, 3, 'three in total, then the `total` cap stops it');
  assert.ok(grants.every((id) => id === 'chess_item_9_96_e_a'));
});

// =====================================================================================================================
// §29.40 — the sixteenth batch (业主 2026-10-24): eleven new player cards + twelve rebalances.
// =====================================================================================================================

test('sixteenth batch: eleven new cards — tiers, spec keys and the battle wiring', () => {
  const BATTLE = {
    hex_adaptivegrowth: 'adaptiveGrowth', hex_drawblade: 'drawBlade', hex_pressurecooker: 'pressureCooker',
    hex_spellarcher: 'spellArcher', hex_soulbomb: 'soulBomb', hex_dread: 'dread',
    hex_infernalconduit: 'infernalConduit',
  };
  const tiers = {
    hex_selfless: 'prismatic', hex_dollwholesale: 'gold', hex_pager: 'gold', hex_adaptivegrowth: 'prismatic',
    hex_drawblade: 'prismatic', hex_pressurecooker: 'prismatic', hex_spellarcher: 'gold', hex_soulbomb: 'prismatic',
    hex_dread: 'silver', hex_infernalconduit: 'prismatic', hex_artifactkit: 'prismatic',
  };
  for (const [id, rarity] of Object.entries(tiers)) {
    const rec = HEXTECH.playerHexes[id];
    assert.ok(rec, `${id} is in the roster`);
    assert.equal(rec.rarity, rarity, `${id} tier`);
    assert.ok(rec.desc && rec.desc.length > 4, `${id} carries the owner’s text`);
  }
  for (const [id, key] of Object.entries(BATTLE)) {
    const rec = HEXTECH.playerHexes[id];
    assert.ok(Object.keys(rec.effect).includes(key), `${id} declares ${key}`);
    assert.ok(BATTLE_SPEC_KEYS.includes(key), `${key} must be in BATTLE_SPEC_KEYS`);
    assert.equal(HEX_SCRIPT_KEYS[id], key, `${id} is wired to its module`);
    assert.ok(hasBattlePart(rec.effect), `${id}: the ref must reach a battle`);
    assert.ok(getDefaultRegistry().get(hexEffectKey(id)), `hex:${id} handler`);
  }
  // 幽魂形态's SP-cut half joined the SAME card (no new record, a second script key)
  const echo = HEXTECH.playerHexes.hex_echoform;
  assert.ok(BATTLE_SPEC_KEYS.includes('echoForm'));
  assert.equal(HEX_SCRIPT_KEYS.hex_echoform, 'echoForm');
  assert.deepEqual(echo.effect.battle, { extraCharges: 1 }, 'the charge half is unchanged');
});

test('玩偶批发商 / 寻呼高手: the item grants of the sixteenth batch', () => {
  const reg = getDefaultRegistry();
  const dolls = reg.get(hexEffectKey('hex_dollwholesale'));
  const grants = [];
  // ctx.rng() = 0 ⇒ the FIRST id of the list
  const ctx = ctxStub({ grantItem: (id) => { grants.push(id); return { id }; }, rng: () => 0 });
  dolls.onRoundStart(ctx);
  assert.deepEqual(grants, ['chess_item_2_05_e_a'], 'the roll picks one of the two dolls');
  const r2 = [];
  dolls.onRoundStart(ctxStub({ grantItem: (id) => { r2.push(id); return { id }; }, rng: () => 0.99 }));
  assert.deepEqual(r2, ['chess_item_2_07_e_a'], 'and the other one at the other end of the stream');

  const pager = reg.get(hexEffectKey('hex_pager'));
  const got = [];
  const pctx = ctxStub({ grantItem: (id) => { got.push(id); return { id }; } });
  pager.onHexPick(pctx);
  assert.deepEqual(got, ['chess_item_4_01_e_a'], 'the pick hands one out at once');
  pager.onRoundStart(pctx);                    // n = 1: skipFirst
  assert.equal(got.length, 1, 'the first round start after the pick is skipped');
  pager.onRoundStart(pctx);                    // n = 2: (n − 1) % 2 ≠ 0
  assert.equal(got.length, 1);
  pager.onRoundStart(pctx);                    // n = 3: the first scheduled one
  assert.equal(got.length, 2, 'every two rounds after that');
});

// 业主 2026-10-24：「协议神器整备修改成获得1阶协议源石的装备2阶协议源石的装备3阶协议源石的装备」——追问里业主选的
// 是「A 只发凭证装备」＋「时机不变」，所以这里断言的是**发哪几件**，不再是之前那三阶「进阶装备」。
const ARTIFACT_T1 = 'chess_item_9_93_e_a';                    // 【加护】← 协议源石【加护】（1阶 silver）
const ARTIFACT_T2 = 'chess_item_9_92_e_a';                    // 【残光】← 协议源石【残光】（2阶 gold）
const ARTIFACT_T3 = [                                         // 五张 3阶（prismatic）源石的凭证，随机一件
  'chess_item_9_90_e_a',                                      // 【幽魂】← 幽魂形态
  'chess_item_9_91_e_a',                                      // 【恶魔之契】← 恶魔形态
  'chess_item_9_94_e_a',                                      // 【万物归虚】← 万物归虚
  'chess_item_9_95_e_a',                                      // 【尸山】← 尸山
  'chess_item_9_96_e_a',                                      // 【心之钢】← 心之钢
];

test('神器整备: 按协议源石的阶位发装备 —— 1阶 on pick, 2阶 next round, 3阶 three rounds after', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_artifactkit'));
  const grants = [];
  let round = 5;
  // ctx.rng() = 0 ⇒ the FIRST id of every rung's own list
  const ctx = ctxStub({ round, rng: () => 0, grantItem: (id) => { grants.push(id); return { id }; } });
  h.onHexPick(ctx);
  assert.deepEqual(grants, [ARTIFACT_T1], 'the pick hands out 加护, the 1阶 stone equipment');
  ctx.round = 6;                                // the NEXT round
  h.onRoundStart(ctx);
  assert.deepEqual(grants, [ARTIFACT_T1, ARTIFACT_T2], 'and 残光, the 2阶 one, next round');
  ctx.round = 7;
  h.onRoundStart(ctx);
  assert.equal(grants.length, 2, 'round +2 pays nothing yet');
  ctx.round = 8;                                // three rounds after the pick
  h.onRoundStart(ctx);
  assert.equal(grants.length, 3, 'one 3阶 stone equipment three rounds after the pick');
  assert.ok(ARTIFACT_T3.includes(grants[2]), `the 3阶 rung grants one of the five (got ${grants[2]})`);
  ctx.round = 9;
  h.onRoundStart(ctx);
  assert.equal(grants.length, 3, 'then the ladder is spent');
  // the other end of the stream takes the LAST id of the 3阶 list — the roll really covers the whole pool
  const seen = [];
  const ctx2 = ctxStub({ round: 20, rng: () => 0.999, grantItem: (id) => { seen.push(id); return { id }; } });
  h.onHexPick(ctx2);
  ctx2.round = 24;                              // pick + 4 ≥ delta 3
  h.onRoundStart(ctx2);
  assert.deepEqual(seen, [ARTIFACT_T1, ARTIFACT_T2, ARTIFACT_T3[ARTIFACT_T3.length - 1]]);
});

test('神器整备 发的七件装备都是「装备驱动」的：卡没有战斗脚本，装备自己有 BY_ITEM 行为', () => {
  // 业主 2026-10-26「所有协议装备都依靠对应的协议源石生效的bug这个还没修」：神器整备 发的装备不带对应协议源石，所以那件
  // 装备的战斗效果必须是**装备自己**的。这条把两件事一起钉住：每件装备都有 BY_ITEM 行为，且发它的那张卡没有战斗脚本键
  // （谁要是把机制搬回卡里，这条立刻红）。
  const rec = HEXTECH.playerHexes.hex_artifactkit;
  const ids = [rec.effect.onPick.artifactKit.ids, ...rec.effect.onRoundStart.artifactStage.rungs.map((r) => r.ids)].flat();
  assert.equal(ids.length, 7);
  for (const id of ids) {
    const item = DATA.items[id];
    assert.ok(item, `${id} resolves in data/items.json`);
    assert.equal(hasBattleEffect(item), true, `${id}: the EQUIPMENT has the battle behaviour (items/battle.js BY_ITEM)`);
    const card = PLAYER.find((c) => c.effect && c.effect.onPick && c.effect.onPick.item && c.effect.onPick.item.id === id);
    assert.ok(card, `${id} is handed out by a 协议源石 card`);
    assert.equal(HEX_SCRIPT_KEYS[card.id], undefined, `${card.id}: no card-side battle script (the equipment owns it)`);
    assert.equal(hasBattlePart(card.effect), false, `${card.id}: the ref never has to reach a battle`);
  }
});

test('神器整备 的三档装备各自来自「对应阶位」的协议源石（反查 data/hextech.json）', () => {
  const rec = HEXTECH.playerHexes.hex_artifactkit;
  const rungs = rec.effect.onRoundStart.artifactStage.rungs;
  // item id → the card that hands it out: the 凭证 equipment is granted by its stone's own onPick.item
  const owner = new Map();
  for (const card of Object.values(HEXTECH.playerHexes)) {
    const it = card.effect && card.effect.onPick && card.effect.onPick.item;
    if (it && typeof it.id === 'string' && !owner.has(it.id)) owner.set(it.id, card);
  }
  const tierOf = { silver: 1, gold: 2, prismatic: 3 };
  const check = (ids, tier) => {
    for (const id of ids) {
      assert.ok(DATA.items[id], `${id} resolves in data/items.json`);
      const stone = owner.get(id);
      assert.ok(stone, `${id} is handed out by a 协议源石 card`);
      assert.equal(tierOf[stone.rarity], tier, `${id} must come from a ${tier} 阶 stone (its card is ${stone.id} / ${stone.rarity})`);
    }
  };
  check(rec.effect.onPick.artifactKit.ids, 1);
  check(rungs[0].ids, 2);
  check(rungs[1].ids, 3);
  // the timing the owner kept: 下一回合 = delta 1, 3 回合后 = delta 3
  assert.deepEqual(rungs.map((r) => r.delta), [1, 3]);
  // 【百变】(9_97) is 【锻炉】's FUSION product — it carries no effect of its own, so it never enters a rung
  const all = [rec.effect.onPick.artifactKit.ids, ...rungs.map((r) => r.ids)].flat();
  assert.ok(!all.includes('chess_item_9_97_e_a'), '百变 is a fusion product, not a stone grant');
});

// =====================================================================================================================
// §29.41 — 核心盟约专属协议 · 维多利亚 · 锻炉（业主 2026-10-24）
// =====================================================================================================================

test('锻炉 (专属·维多利亚): the card, its bond gate and the 百变 item record', () => {
  const rec = HEXTECH.playerHexes.hex_forge;
  assert.ok(rec, 'the card is in the roster');
  assert.equal(rec.rarity, 'gold', '2阶');
  assert.equal(rec.requiresBond, 'victoriaShip', 'only offered while 【维多利亚】 is active');
  assert.ok(DATA.bonds[rec.requiresBond], 'the gated bond resolves in data/bonds.json');
  assert.deepEqual(rec.effect.forge, { itemId: FORGE_ITEM_ID });
  assert.equal(hasBattlePart(rec.effect), false, 'the card itself never reaches a battle — its ITEM does');
  // the fused item
  const item = DATA.items[FORGE_ITEM_ID];
  assert.ok(item, 'the id resolves in data/items.json');
  assert.equal(item.name, '百变');
  assert.equal(item.itemType, 'EQUIP');
  assert.equal(item.mergeable, false, 'never re-merged by the 3-copy rule');
  assert.equal(item.upgradeNum, 100, 'the official "never merges" marker');
  assert.equal(item.shopExcluded, true, 'no shop / 道具补给 / pool draw can offer it');
  assert.equal(item.canGiveBond, false, '百变 itself is NOT a 变形同构体 — its components still are');
  assert.ok(DATA.effects[item.effectId], 'its effect record resolves (data integrity pass)');
  // the gate predicate: no field = everyone; an INACTIVE bond = nobody
  assert.equal(hexAvailableTo({ bonds: {} }, rec), false);
  assert.equal(hexAvailableTo({ bonds: { victoriaShip: { active: false } } }, rec), false);
  assert.equal(hexAvailableTo({ bonds: { victoriaShip: { active: true } } }, rec), true);
  // and every other card is untouched by the rule (no regression for the rest of the pool)
  assert.equal(hexAvailableTo({ bonds: {} }, HEXTECH.playerHexes.hex_stipend), true);
});


// =====================================================================================================================
// §29.42 — 第 7 回合：盟约专属协议 + 其余 7 个核心盟约的专属卡（业主 2026-10-26）
// =====================================================================================================================

test('第 7 回合是盟约专属协议回合：exclusiveRounds 与 HEX_ROUNDS 对齐，卡池只收 requiresBond', () => {
  assert.deepEqual(HEXTECH.format.rounds, [...HEX_ROUNDS]);
  assert.deepEqual(HEXTECH.format.exclusiveRounds, [7]);
  const exclusive = PLAYER.filter((h) => typeof h.requiresBond === 'string' && h.requiresBond);
  assert.ok(exclusive.length >= 8, '至少 8 张专属卡（维多利亚 + 其余 7 个核心盟约）');
  for (const h of exclusive) assert.ok(DATA.bonds[h.requiresBond], `${h.id}: requiresBond 能在 bonds.json 里解析`);
});

test('第十九批：7 张盟约专属协议 —— 名称/阶位/requiresBond/战斗脚本 key 全部接上', () => {
  const want = {
    hex_yan_ember: ['燎原', 'yanShip', 'yanEmber'],
    hex_sargon_oasis: ['绿洲', 'sargonShip', 'sargonOasis'],
    hex_kjerag_thaw: ['冰雪消融', 'kjeragShip', 'kjeragThaw'],
    hex_laterano_sanctuary: ['圣佑', 'lateranoShip', 'lateranoSanctuary'],
    hex_egir_symbiosis: ['协同进化', 'egirShip', 'egirSymbiosis'],
    hex_siracusa_godfather: ['教父', 'siracusaShip', 'siracusaGodfather'],
  };
  for (const [id, [name, bond, key]] of Object.entries(want)) {
    const rec = HEXTECH.playerHexes[id];
    assert.ok(rec, `${id} 在 roster 里`);
    assert.equal(rec.name, name, `${id} 名称`);
    assert.equal(rec.rarity, 'prismatic', `${id} 3 阶`);
    assert.equal(rec.requiresBond, bond, `${id} 专属盟约`);
    assert.equal(rec.effect[key] !== undefined, true, `${id} 带 ${key} 参数`);
    assert.ok(BATTLE_SPEC_KEYS.includes(key), `${id}: ${key} 必须进 BATTLE_SPEC_KEYS，否则 ref 不会进战斗`);
    assert.equal(HEX_SCRIPT_KEYS[id], key, `${id}: HEX_SCRIPT_KEYS 接线`);
  }
  // 骑士：卡只发装备，战斗行为在装备自己的 BY_ITEM 里
  const knight = HEXTECH.playerHexes.hex_kazimierz_knight;
  assert.ok(knight, '骑士 在 roster 里');
  assert.equal(knight.name, '骑士');
  assert.equal(knight.rarity, 'prismatic');
  assert.equal(knight.requiresBond, 'kazimierzShip');
  assert.deepEqual(knight.effect.onPick.item, { id: 'chess_item_9_98_e_a', count: 1 });
  const badge = DATA.items['chess_item_9_98_e_a'];
  assert.ok(badge, '骑士徽章 在 items.json 里');
  assert.equal(badge.name, '骑士徽章');
  assert.equal(badge.itemType, 'EQUIP');
  assert.equal(badge.mergeable, false);
  assert.equal(badge.shopExcluded, true);
  assert.ok(DATA.effects[badge.effectId], '骑士徽章 的 effect 记录能解析');
  assert.deepEqual(badge.params, { transferPct: 100, trueMul: 2, indomLayers: 5, lockSec: 5 });
  // 锻炉：获得时给涤火杰西卡（业主 2026-11-22 改动，原来给薄绿 + 洛洛）
  assert.deepEqual(HEXTECH.playerHexes.hex_forge.effect.onPick.chess.ids, ['chess_char_4_84_a']);
  // 绿洲 / 冰雪消融 的备战侧 spec 挂在会被注册的钩子名下
  assert.equal(HEXTECH.playerHexes.hex_sargon_oasis.effect.onLayers.layerGift.runOnPick, true);
  assert.equal(HEXTECH.playerHexes.hex_kjerag_thaw.effect.onPrice.bondPriceDiscount.delta, -1);
  // 指定干员/装备的 id 都存在
  for (const id of ['chess_char_4_84_a', 'chess_char_3_08_a', 'chess_char_2_10_a', 'chess_char_3_20_a', 'chess_char_5_20_a', 'chess_char_5_02_a', 'chess_item_6_07_e_a']) {
    assert.ok(DATA.chess[id] || DATA.items[id], `${id} 能在 data 里解析`);
  }
});

test('第二十批：2 张 2 阶盟约专属协议 —— 名称/阶位/requiresBond/战斗脚本 key 全部接上', () => {
  const want = {
    hex_victoria_decay: ['衰朽的骄矜', 'victoriaShip', 'victoriaDecay'],
    hex_yan_beasts: ['炎百兽', 'yanShip', 'yanBeasts'],
  };
  for (const [id, [name, bond, key]] of Object.entries(want)) {
    const rec = HEXTECH.playerHexes[id];
    assert.ok(rec, `${id} 在 roster 里`);
    assert.equal(rec.name, name, `${id} 名称`);
    assert.equal(rec.rarity, 'gold', `${id} 2 阶`);
    assert.equal(rec.requiresBond, bond, `${id} 专属盟约`);
    assert.ok(rec.effect[key] && typeof rec.effect[key] === 'object', `${id} 带 ${key} 参数`);
    assert.ok(BATTLE_SPEC_KEYS.includes(key), `${id}: ${key} 必须进 BATTLE_SPEC_KEYS，否则 ref 不会进战斗`);
    assert.equal(HEX_SCRIPT_KEYS[id], key, `${id}: HEX_SCRIPT_KEYS 接线`);
    assert.ok(rec.desc.includes('仅【'), `${id} 卡面写明只在对应盟约激活时出现`);
  }
  // 业主 2026-10-31 的每层增量写进卡面参数（调数只改数据，不改代码）
  const v = HEXTECH.playerHexes.hex_victoria_decay.effect.victoriaDecay;
  assert.deepEqual([v.hpFlat, v.hpPerLayer, v.defFlat, v.defPerLayer, v.atkFlat, v.atkPerLayer, v.aspd, v.aspdPerLayer], [50, 10, 50, 3, 100, 5, 7, 0.5]);
  const y = HEXTECH.playerHexes.hex_yan_beasts.effect.yanBeasts;
  assert.deepEqual([y.summonPct, y.summonPerLayerPct, y.regen, y.regenPerLayer, y.flameScale, y.flameScalePerLayer], [80, 0.4, 20, 0.5, 60, 0.2]);
});

test('第二十一批：谢拉格【困毙之雪】—— 2 阶专属协议，霜寒/冰封的参数全部在卡面', () => {
  const rec = HEXTECH.playerHexes.hex_kjerag_frostdeath;
  assert.ok(rec, 'hex_kjerag_frostdeath 在 roster 里');
  assert.equal(rec.name, '困毙之雪');
  assert.equal(rec.rarity, 'gold', '2 阶');
  assert.equal(rec.requiresBond, 'kjeragShip', '专属盟约');
  assert.ok(rec.effect.kjeragFrostDeath && typeof rec.effect.kjeragFrostDeath === 'object', '带 kjeragFrostDeath 参数');
  assert.ok(BATTLE_SPEC_KEYS.includes('kjeragFrostDeath'), 'kjeragFrostDeath 必须进 BATTLE_SPEC_KEYS，否则 ref 不会进战斗');
  assert.equal(HEX_SCRIPT_KEYS.hex_kjerag_frostdeath, 'kjeragFrostDeath', 'HEX_SCRIPT_KEYS 接线');
  assert.ok(rec.desc.includes('仅【'), '卡面写明只在对应盟约激活时出现');
  // 业主 2026-11-01 改口径：霜寒上限 10 层（冰封 5 秒）；3 名档 = 冻结时全员 +1 层 + 冰封干员周围八格真伤（+40/层，
  // 击杀 +1 层）；6 名档 = 死亡移除 4 层 + 全员冰封 5 秒真伤窗口（+50/层 + 寒冷 5 秒，击杀 +2 层）
  const p = rec.effect.kjeragFrostDeath;
  assert.deepEqual([p.frostMax, p.sealSec, p.sealedAuraDmg, p.sealedAuraDmgPerLayer, p.sealedAuraRadius, p.sealedAuraKillLayers,
    p.allSealedDmg, p.allSealedDmgPerLayer, p.allSealedSec, p.allSealedColdSec, p.allSealedKillLayers, p.deathRemoveStacks],
  [10, 5, 100, 40, 1, 1, 100, 50, 5, 5, 2, 4]);
  // 旧 3 名档的三个参数已删除（业主 2026-11-01）：30% 施寒 / 解冻回层半径 1.5 / 冰封阻挡真伤；idleFrostUnconditional 也没了
  assert.deepEqual([p.coldChancePerStack, p.coldSec, p.freezeEndRadius, p.sealedBlockDmg, p.sealedBlockDmgPerLayer, p.idleFrostUnconditional],
    [undefined, undefined, undefined, undefined, undefined, undefined]);
});

test('第二十二批：卡西米尔【骑士金神】—— 2 阶专属协议，击杀金币 / 刷怪表 / 金币伤害全部在卡面', () => {
  const rec = HEXTECH.playerHexes.hex_kazimierz_knightgold;
  assert.ok(rec, 'hex_kazimierz_knightgold 在 roster 里');
  assert.equal(rec.name, '骑士金神');
  assert.equal(rec.rarity, 'gold', '2 阶');
  assert.equal(rec.requiresBond, 'kazimierzShip', '专属盟约');
  assert.ok(rec.effect.kazimierzKnightGold && typeof rec.effect.kazimierzKnightGold === 'object', '带 kazimierzKnightGold 参数');
  assert.ok(BATTLE_SPEC_KEYS.includes('kazimierzKnightGold'), 'kazimierzKnightGold 必须进 BATTLE_SPEC_KEYS');
  assert.equal(HEX_SCRIPT_KEYS.hex_kazimierz_knightgold, 'kazimierzKnightGold', 'HEX_SCRIPT_KEYS 接线');
  assert.ok(rec.desc.includes('仅【'), '卡面写明只在对应盟约激活时出现');
  // 业主 2026-10-31 确认的口径：4 杀 1 金、每场 min(9, 1+floor(L/50))；累计刷怪表；+30+1/L 与范围 +1；每 3 金 +20%
  const p = rec.effect.kazimierzKnightGold;
  assert.deepEqual([p.killStep, p.goldBase, p.goldPerLayer, p.goldCap, p.atkFlat, p.atkPerLayer, p.rangeExtend, p.highCount, p.sevenCount],
    [4, 1, 50, 9, 30, 1, 1, 5, 7]);
  assert.deepEqual(p.enemyTiers.map((t) => [t.min, t.key, t.count]), [
    [0, 'enemy_1183_mlasrt', 1], [50, 'enemy_1183_mlasrt', 1], [100, 'enemy_1184_cadkgt_3', 1],
    [200, 'enemy_1513_dekght', 1], [300, 'enemy_1513_dekght_2', 1],
  ]);
  assert.deepEqual(rec.effect.onSpend.goldDamage, { per: 3, pct: 20 }, '备战侧：每 3 金 +20%');
  assert.equal(rec.effect.onRoundStart.goldDamageReset, true, '备战侧：新回合清零');
});

test('第二十三批：普通协议源石【突破极限】【特限恢复】—— 卡面/阶位/接线/参数', () => {
  // 突破极限：3 阶普通卡，叠层上限 9999（备战/战斗/结算/客户端由 match 侧按玩家读 params.bondCap）
  const bl = HEXTECH.playerHexes.hex_break_limit;
  assert.ok(bl, 'hex_break_limit 在 roster 里');
  assert.equal(bl.name, '突破极限');
  assert.equal(bl.rarity, 'prismatic', '3 阶');
  assert.equal(bl.requiresBond, undefined, '普通卡（不限盟约）');
  // 业主 2026-11-01「联防也能叠层」：uniteLayers 开关进卡面，只有拥有者在联防里加层
  assert.deepEqual(bl.effect.bondCap, { cap: 9999, uniteLayers: true });
  // 特限恢复：2 阶普通卡，3 级模组 + ISW/SO/RA 特限模组效果 + 有特限模组的干员购买价 −2（最低 1）
  const mm = HEXTECH.playerHexes.hex_mode_modules;
  assert.ok(mm, 'hex_mode_modules 在 roster 里');
  assert.equal(mm.name, '特限恢复');
  assert.equal(mm.rarity, 'gold', '2 阶');
  assert.equal(mm.requiresBond, undefined, '普通卡（不限盟约）');
  assert.deepEqual(mm.effect.modeModules, { level: 3, types: ['ISW', 'SO', 'RA'] });
  assert.deepEqual(mm.effect.onPrice.specialLimitDiscount, { delta: -2, min: 1, types: ['ISW', 'SO', 'RA'] });
  assert.ok(BATTLE_SPEC_KEYS.includes('modeModules'), 'modeModules 必须进 BATTLE_SPEC_KEYS');
  assert.equal(HEX_SCRIPT_KEYS.hex_mode_modules, 'modeModules', 'HEX_SCRIPT_KEYS 接线');
  // 3 级模组数据文件存在且覆盖全部棋子的模组（data/moduleLevels.json 由 tools/build-data.mjs 生成）
  const levels = JSON.parse(fs.readFileSync('data/moduleLevels.json', 'utf8'));
  assert.ok(Object.keys(levels).length >= 170, `moduleLevels 覆盖 ${Object.keys(levels).length} 个模组`);
  for (const rec of Object.values(levels)) assert.equal(rec.level, 3, `${rec.uniEquipId} 是 3 级`);
});

test('第二十四批：新增【死亡之舞】+ 四张卡调整 —— 卡面/阶位/参数全部到位', () => {
  // 死亡之舞：3 阶普通卡，伤害延迟 3 秒 + 八格敌人死亡回 5% 最大生命
  const dd = HEXTECH.playerHexes.hex_deathdance;
  assert.ok(dd, 'hex_deathdance 在 roster 里');
  assert.equal(dd.name, '死亡之舞');
  assert.equal(dd.rarity, 'prismatic', '3 阶');
  assert.equal(dd.requiresBond, undefined, '普通卡（不限盟约）');
  assert.deepEqual(dd.effect.deathDance, { delaySec: 3, tickSec: 0.5, healPct: 5 });
  assert.ok(BATTLE_SPEC_KEYS.includes('deathDance'), 'deathDance 必须进 BATTLE_SPEC_KEYS');
  assert.equal(HEX_SCRIPT_KEYS.hex_deathdance, 'deathDance', 'HEX_SCRIPT_KEYS 接线');
  // 圣佑：弹药治疗 → 护盾 + 累计子弹狙击
  const san = HEXTECH.playerHexes.hex_laterano_sanctuary;
  assert.equal(san.effect.lateranoSanctuary.healPct, undefined, '旧的治疗参数已移除');
  assert.deepEqual(
    [san.effect.lateranoSanctuary.shieldPct, san.effect.lateranoSanctuary.snipeEvery, san.effect.lateranoSanctuary.snipePerAmmo],
    [5, 3, 325],
  );
  // 惊惧：地面干员开技能 → 周围八格战栗 3 秒
  assert.deepEqual(HEXTECH.playerHexes.hex_dread.effect.dread, { seconds: 3, radius: 1 });
  // 装甲破坏：−20 → −80
  assert.equal(HEXTECH.playerHexes.hex_armorbreak.effect.armorBreak.defFlat, 80);
  // 先锋之势：首次攻击秒杀（加钱保留），旧的 +30% 攻速 buff 参数已移除
  const vg = HEXTECH.playerHexes.hex_vanguard.effect.battle;
  assert.deepEqual(vg.firstKillBy, { profession: 'PIONEER', coins: 4 });
  assert.deepEqual(vg.firstAttackExecute, { profession: 'PIONEER' });
  assert.equal(vg.firstAttackBy, undefined, '旧的首次攻击加攻参数已移除');
});

test('第二十五批：七张卡调整 —— 卡面/参数全部到位', () => {
  // 重量级打击手：10% → 20%
  assert.equal(HEXTECH.playerHexes.hex_heavyhitter.effect.heavyhitter.maxHpPct, 20);
  // 蛋白粉奶昔：每 100 生命再加 +2% 受到治疗量
  assert.equal(HEXTECH.playerHexes.hex_proteinshake.effect.proteinshake.healTakenPct, 2);
  // 群蛇形态：本回合每卖 1 名 → 下场敌人 −10% 最大生命（封顶 50%），回合清零
  const sf = HEXTECH.playerHexes.hex_serpentform;
  assert.deepEqual(sf.effect.onSold.serpentHpLoss, { per: 10, cap: 50 });
  assert.equal(sf.effect.onRoundStart.serpentReset, true);
  assert.deepEqual(sf.effect.serpentHpLossPct, { pct: 0 }, '顶层的战斗可见参数（hasBattlePart）');
  assert.ok(BATTLE_SPEC_KEYS.includes('serpentHpLossPct'), 'serpentHpLossPct 必须进 BATTLE_SPEC_KEYS');
  // 紧急拨款：2 → 3 资金
  assert.equal(HEXTECH.playerHexes.hex_emergencygrant.effect.onSold.eliteGrant.funds, 3);
  // 赌狗大师：获得时 2 件，此后每 3 回合 1 件
  const mg = HEXTECH.playerHexes.hex_mastergamble;
  assert.deepEqual(mg.effect.onPick.item, { id: 'chess_item_5_05_e_a', count: 2 });
  assert.deepEqual(mg.effect.onRoundStart.item, { id: 'chess_item_5_05_e_a', count: 1 });
  assert.equal(mg.effect.onRoundStart.everyRounds, 3);
  assert.equal(mg.effect.onRoundStart.skipFirst, true);
  // 锻炉：自动进阶由代码实现（server/match/hextech.js applyForgeFusion），卡面仍指向 百变
  assert.equal(HEXTECH.playerHexes.hex_forge.effect.forge.itemId, 'chess_item_9_97_e_a');
  // 残光：装备记录带锁血参数
  const items = JSON.parse(fs.readFileSync('data/items.json', 'utf8'));
  assert.equal(items['chess_item_9_92_e_a'].params.lockSec, 5, '残光装备的锁血 5 秒');
});

test('第二十六批：十条 bug/增强 —— 卡面参数全部到位（业主 2026-11-01）', () => {
  // 量产线：获得时立即得到 1 名当前等级阶的干员（每回合那条不变）
  const mp = HEXTECH.playerHexes.hex_massprod;
  assert.deepEqual(mp.effect.onPick.chess, { tier: 'level', count: 1 });
  assert.deepEqual(mp.effect.onRoundStart.chess, { tier: 'level', count: 1 });
  // 困毙之雪：每 5 秒 +1 层霜寒是完全无条件的基础效果（不看在场人数、不看有没有冻结敌人；旧的 idleFrostUnconditional
  // 开关在 2026-11-01 改口径时删掉了）；6 名档真伤窗口同期由 15 秒改回 5 秒
  const fd = HEXTECH.playerHexes.hex_kjerag_frostdeath.effect.kjeragFrostDeath;
  assert.equal(fd.idleFrostSec, 5);
  assert.equal(fd.idleFrostUnconditional, undefined, '无条件叠层已归入基础效果，不再有开关参数');
  assert.equal(fd.allSealedSec, 5, '六人口真伤窗口 5 秒');
  assert.ok(HEXTECH.playerHexes.hex_kjerag_frostdeath.desc.includes('所有【谢拉格】干员每 5 秒获得 1 层霜寒'));
  // 炎百兽：生命共享双向（回血镜像）+ 炎佑 100% 继承防御力/法抗
  const yb = HEXTECH.playerHexes.hex_yan_beasts.effect.yanBeasts;
  assert.equal(yb.shareHealPct, 100);
  assert.equal(yb.inheritDefPct, 100);
  assert.equal(yb.inheritResPct, 100);
  assert.ok(HEXTECH.playerHexes.hex_yan_beasts.desc.includes('防御力与法术抗性与其对应干员相同'));
  // 突破极限：联防也能叠层
  assert.equal(HEXTECH.playerHexes.hex_break_limit.effect.bondCap.uniteLayers, true);
  // 特限恢复：有特限模组的干员购买价 −2、最低 1
  assert.deepEqual(HEXTECH.playerHexes.hex_mode_modules.effect.onPrice.specialLimitDiscount,
    { delta: -2, min: 1, types: ['ISW', 'SO', 'RA'] });
});

test('三连透支: a merge that cannot grant (no stock) does not spend the round', () => {
  const reg = getDefaultRegistry();
  const h = reg.get(hexEffectKey('hex_tripleoverdraft'));
  let calls = 0;
  const r = ctxStub({
    round: 5,
    topMemberBond: () => 'preciShip',
    rollChess: () => 'chess_char_1_01',
    grantChess: () => { calls += 1; return calls === 1 ? null : { id: 'chess_char_1_01_b' }; },
    ev: { kind: 'chess', piece: { kind: 'chess', id: 'chess_char_1_01_b' }, baseId: 'chess_char_1_01' },
  });
  h.onMerge(r);
  assert.equal(calls, 1);
  assert.equal(r.counter('hex:hex_tripleoverdraft:eliteGrant:5'), 0, 'a failed grant does not spend the round');
  h.onMerge(r);
  assert.equal(calls, 2, 'the next merge retries');
  assert.equal(r.counter('hex:hex_tripleoverdraft:eliteGrant:5'), 1, 'and spends it once it lands');
});
