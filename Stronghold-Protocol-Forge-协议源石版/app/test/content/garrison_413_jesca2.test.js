// test/content/garrison_413_jesca2.test.js — 涤火杰西卡 garrison_413 / 413_b 的特质
// （「<休整期结束时>场上每有一名携带装备的干员，使已激活的【维多利亚】【坚守】层数 +2 / +4」）。
//
// 为什么单独一份：这条 effectKey（SERVER_ADD_BOND_BOARD_EQUIP_CHAR）在本树**从来没有 handler** ——
// tools/act3-yg.mjs 只把它登记成「本树此前没有的一条新键」，数据侧有、实现没有 ⇒ dispatcher 直接 continue，
// 特质静默什么也不做（业主 2026-11-21「涤火杰西卡的特质失效」）。garrisons_meta.test.js 里那批既有红与它无关，
// 所以这一条单独钉在这里。
//
// 五条性质：
//   1. 没有携带装备的干员 ⇒ 一点不加；
//   2. 场上有 N 名携带装备的干员 ⇒ 每条已激活盟约 +N × bb.count（普通 2 / 精锐 4）；
//   3. 只在**棋盘**上数：整备区 / 手牌里带装备的干员不算；
//   4. 一名干员穿两件仍只算一名（数的是干员，不是装备）；
//   5. 盟约没激活 ⇒ 不加（记录写的是「使**已激活的**…」）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, give, giveItem, DATA } from '../match/harness.js';
import { createRegistry } from '../../server/match/effectsMeta.js';

const QUIET = { warn() {}, error() {}, info() {} };
const REG = createRegistry({ log: QUIET });
const GARRISON = 'garrison_413';
const CHESS_A = 'chess_char_4_84_a';
const CHESS_B = 'chess_char_4_84_b';
const BONDS = ['victoriaShip', 'steadShip'];

/** A clean prep board: no pieces, both bonds activated through a member-count bonus, isolated from the band. */
function setup() {
  const h = makeMatch({ mode: 'solo', seed: 70, registry: REG, fake: true }).start();
  h.toPrep(1);
  const m = h.m;
  const ps = h.ps('p_0');
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  ps.hand.fill(null);
  ps.temp.fill(null);
  ps.offers.length = 0;
  ps.funds = 50;
  ps.layers = {};
  ps.bandId = null;
  for (const b of BONDS) ps.bondCountBonus[b] = 20;
  ps.recompute();
  const prepEnd = () => m.dispatch(ps, 'onPrepEnd', { round: m.round });
  const equip = (uid, itemId = 'chess_item_1_01_e_a') => {
    const it = giveItem(m, ps, itemId);
    assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: it.uid, targetUid: uid }), { ok: true });
    return it;
  };
  const L = (b) => ps.layers[b] || 0;
  return { h, m, ps, prepEnd, equip, L };
}

test('数据面：garrison_413 就是涤火杰西卡那条，effectKey 有 handler 了', () => {
  const a = DATA.garrisons[GARRISON + '_a'];
  const b = DATA.garrisons[GARRISON + '_b'];
  assert.equal(a.effectKey, 'SERVER_ADD_BOND_BOARD_EQUIP_CHAR');
  assert.equal(a.eventType, 'SERVER_PREP_FIN');
  assert.equal(a.bb.count, 2, '普通 +2');
  assert.equal(b.bb.count, 4, '精锐 +4');
  assert.equal(a.bbStr.bond, 'victoriaShip,steadShip');
  // 两条棋子行各自挂着普通 / 精锐那一份
  assert.deepEqual(DATA.chess[CHESS_A].garrisonIds, [GARRISON + '_a']);
  assert.deepEqual(DATA.chess[CHESS_B].garrisonIds, [GARRISON + '_b']);
  // registry 认得这个 key（改前这里是 undefined ⇒ 特质静默不生效）
  assert.ok(REG.get('garrison:SERVER_ADD_BOND_BOARD_EQUIP_CHAR'), 'registry 里必须有 handler');
});

test('场上没有携带装备的干员 ⇒ 一点不加', () => {
  const s = setup();
  give(s.m, s.ps, CHESS_A, 'board', [10, 4]);
  s.prepEnd();
  assert.deepEqual([s.L('victoriaShip'), s.L('steadShip')], [0, 0]);
});

test('场上有 N 名携带装备的干员 ⇒ 每条已激活盟约 +N × bb.count（普通 2）', () => {
  const s = setup();
  const a = give(s.m, s.ps, CHESS_A, 'board', [10, 4]);
  const b = give(s.m, s.ps, 'chess_char_1_01_a', 'board', [10, 6]);
  s.equip(a.uid);
  s.equip(b.uid, 'chess_item_1_02_e_a');
  s.prepEnd();
  assert.deepEqual([s.L('victoriaShip'), s.L('steadShip')], [4, 4], '2 名 × 2 层');
});

test('精锐那一条是 +4：一名携带装备的干员就 +4', () => {
  const s = setup();
  const a = give(s.m, s.ps, CHESS_B, 'board', [10, 4]);
  s.equip(a.uid);
  s.prepEnd();
  assert.deepEqual([s.L('victoriaShip'), s.L('steadShip')], [4, 4]);
});

test('只在棋盘上数：整备区 / 手牌里带装备的干员不算，且持有者不在场也不触发', () => {
  const s = setup();
  const board = give(s.m, s.ps, CHESS_A, 'board', [10, 4]);
  s.equip(board.uid);
  const hand = give(s.m, s.ps, 'chess_char_1_01_a', 'hand');
  s.equip(hand.uid, 'chess_item_1_02_e_a');
  s.prepEnd();
  assert.deepEqual([s.L('victoriaShip'), s.L('steadShip')], [2, 2], '棋盘上只有 1 名携带者');

  // 连持有者都不在场时整条特质不跑（conditionkey character_target_inboard）
  const t = setup();
  const inHand = give(t.m, t.ps, CHESS_A, 'hand');
  t.equip(inHand.uid);
  t.prepEnd();
  assert.deepEqual([t.L('victoriaShip'), t.L('steadShip')], [0, 0]);
});

test('一名干员穿两件仍只算一名（数的是干员，不是装备）', () => {
  const s = setup();
  const a = give(s.m, s.ps, CHESS_A, 'board', [10, 4]);
  s.equip(a.uid, 'chess_item_1_01_e_a');
  s.equip(a.uid, 'chess_item_1_02_e_a');
  s.prepEnd();
  assert.deepEqual([s.L('victoriaShip'), s.L('steadShip')], [2, 2], '1 名 × 2 层，不是 2 名');
});

test('盟约没激活 ⇒ 不加（记录写的是「使已激活的…」）', () => {
  const s = setup();
  s.ps.bondCountBonus = {};
  s.ps.layers = {};
  s.ps.recompute();
  const a = give(s.m, s.ps, CHESS_A, 'board', [10, 4]);
  s.equip(a.uid);
  s.prepEnd();
  assert.deepEqual([s.L('victoriaShip'), s.L('steadShip')], [0, 0], '两条盟约都未激活');
});
