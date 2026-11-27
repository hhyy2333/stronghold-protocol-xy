// test/content/garrison_415_yg_aurora.test.js — 极光 garrison_415 / 415_b 的特质
// （「<获得时>【谢拉格】层数+{showtag_value_1}（每次触发后升级，至多叠加12层）」）。
//
// 与涤火杰西卡 garrison_413 同一个病：effectKey SERVER_ADD_BOND_UPGRADE_LAYER 在 tools/act3-yg.mjs 里只登记了
// 数据侧、没有实现 ⇒ registry 查不到 ⇒ dispatcher 直接 continue ⇒ 特质静默不生效。
//
// 六条性质：
//   1. 数据面：garrison_415 就是极光那条，registry 认得这个 key；
//   2. 第 N 次获得给 N 层（每次触发后升级），第 12 次起封顶 12 层；
//   3. 阶梯是**玩家级、跨回合持久**的：换回合不清零（desc 的「至多叠加12层」要能和 count=1 一起成立）；
//   4. 普通 / 精锐共用一条阶梯（键抹掉 _a / _b）：合成精锐不会把加成打回 1 层；
//   5. 【谢拉格】没激活也照加（desc 没有「已激活」三个字）；
//   6. 一条与极光无关的普通棋子不触发这条阶梯。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, give, DATA } from '../match/harness.js';
import { createRegistry } from '../../server/match/effectsMeta.js';

const QUIET = { warn() {}, error() {}, info() {} };
const REG = createRegistry({ log: QUIET });
const KEY = 'SERVER_ADD_BOND_UPGRADE_LAYER';
const NORMAL = 'chess_char_3_85_a';
const ELITE = 'chess_char_3_85_b';

const setup = () => {
  const h = makeMatch({ mode: 'solo', seed: 70, registry: REG, fake: true }).start();
  h.toPrep(1);
  const m = h.m;
  const ps = h.ps('p_0');
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  ps.hand.fill(null);
  ps.temp.fill(null);
  ps.funds = 50;
  ps.layers = {};
  ps.bandId = null;
  ps.recompute();
  const L = () => ps.layers.kjeragShip || 0;
  /** 获得一份极光，返回这一份实际加了几层。 */
  const gainAurora = (id = NORMAL) => {
    const before = L();
    ps.acquireChess(id, { source: 'test' });
    return L() - before;
  };
  return { h, m, ps, L, gainAurora };
};

test('数据面：garrison_415 就是极光那条，effectKey 有 handler 了', () => {
  const a = DATA.garrisons.garrison_415_a;
  const b = DATA.garrisons.garrison_415_b;
  assert.equal(a.effectKey, KEY);
  assert.equal(a.eventType, 'SERVER_GAIN');
  assert.deepEqual([a.bb.count, a.bb.delta_count, a.bb.max_count], [1, 1, 11], '阶梯读数：1 起、每级 +1、最高等级 11');
  assert.equal(a.bbStr.bond, 'kjeragShip');
  assert.equal(a.bb.n, undefined, '记录里没有 n ⇒ 「每次触发后升级」按 n=1 读');
  assert.equal(b.bb.max_count, 11);
  assert.deepEqual(DATA.chess[NORMAL].garrisonIds, ['garrison_415_a']);
  assert.deepEqual(DATA.chess[ELITE].garrisonIds, ['garrison_415_b']);
  assert.ok(REG.get('garrison:' + KEY), 'registry 里必须有 handler');
});

test('第 N 次获得给 N 层，第 12 次起封顶 12 层', () => {
  const s = setup();
  const got = [];
  for (let i = 1; i <= 14; i++) got.push(s.gainAurora());
  assert.deepEqual(got.slice(0, 6), [1, 2, 3, 4, 5, 6], '前 6 次：逐次 +1');
  assert.deepEqual(got.slice(11), [12, 12, 12], '第 12 次起封顶 12');
  assert.equal(s.L(), 12 + 12 + 12 + (1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9 + 10 + 11), '累计到第 14 次');
});

test('阶梯住在玩家级计数器（跨回合持久），不是逐棋子的本回合计数器', () => {
  const s = setup();
  for (let i = 0; i < 3; i++) s.gainAurora();      // 1 + 2 + 3
  // 持久：写在 ps.counters 里（ctx.incCounter），而不是 pieceRoundCount（ctx.incPieceCounter）
  assert.equal(s.ps.counters['gar:addBondUpgrade:garrison_415'], 3, '计数器落在玩家 scope');
  // 卖掉再买一份 = 第 4 次，仍按阶梯给 4 —— 阶梯不跟着某一份棋子走
  const piece = [...s.ps.hand].find((p) => p && p.id === NORMAL);
  if (piece) s.ps.returnCopies(piece);
  assert.equal(s.gainAurora(), 4);
});

test('普通与精锐共用一条阶梯（键抹掉 _a / _b）', () => {
  const s = setup();
  assert.deepEqual([s.gainAurora(NORMAL), s.gainAurora(NORMAL)], [1, 2]);
  assert.equal(s.gainAurora(ELITE), 3, '合成精锐后是第 3 次，+3 而不是打回 1');
});

test('【谢拉格】没激活也照加（desc 没有「已激活」）', () => {
  const s = setup();
  assert.equal(!!(s.ps.bonds.kjeragShip && s.ps.bonds.kjeragShip.active), false, '前提：未激活');
  assert.equal(s.gainAurora(), 1);
  assert.equal(s.L(), 1);
});

test('别的棋子不推这条阶梯', () => {
  const s = setup();
  s.gainAurora();
  give(s.m, s.ps, 'chess_char_1_01_a', 'hand');
  give(s.m, s.ps, 'chess_char_2_12_a', 'hand');
  assert.equal(s.gainAurora(), 2, '只数极光自己的获得');
});
