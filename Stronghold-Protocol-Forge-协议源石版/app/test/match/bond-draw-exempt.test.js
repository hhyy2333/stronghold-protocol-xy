// test/match/bond-draw-exempt.test.js — 灰卡的点名豁免（业主 2026-11-21「让空弦在拉特兰被禁时不会被禁」）。
//
// 规程赛季的灰卡判据（server/match/gamedata.js bondsExclude）只看核心盟约：一条核心盟约被灰，
// 这名干员就整只被禁。空弦 chess_char_3_21 的盟约是【精准】【远见】【拉特兰】，拉特兰是其中唯一的核心 ⇒
// 拉特兰一灰她就永远上不了场。shared/bondDrawExempt.js 用一张「chessId 前缀 → 允许无视的盟约」表放行她。
//
// 这里钉住五条性质：
//   1. 表是数据和前缀：普通 / 精锐两行都命中，且键在 data/chess.json 里真实存在；
//   2. 拉特兰被禁 ⇒ 空弦**不**被禁（本条的由来）；
//   3. 只在**原因整批**被豁免时才放行：别的一条核心盟约被禁仍禁她；
//   4. 表里没有的干员逐字不变（对照组）；
//   5. 盟约赛季（bondDraw !== 'regulation'）那条判据一个字不动。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameData } from '../../server/match/gamedata.js';
import { DATA } from './harness.js';
import { BOND_DRAW_EXEMPT, bondDrawExemptOf, bondDrawExemptAll, chessPrefixOf } from '../../shared/bondDrawExempt.js';

const gd = new GameData(DATA, 'mode_multi_hard');
const ARCHET_A = 'chess_char_3_21_a';
const ARCHET_B = 'chess_char_3_21_b';

test('表是「chessId 前缀 → 允许无视的盟约」，键在 data/chess.json 里真实存在', () => {
  assert.deepEqual(Object.keys(BOND_DRAW_EXEMPT).sort(), ['chess_char_3_21']);
  assert.deepEqual([...BOND_DRAW_EXEMPT.chess_char_3_21], ['lateranoShip']);
  for (const prefix of Object.keys(BOND_DRAW_EXEMPT)) {
    assert.ok(DATA.chess[prefix + '_a'], `${prefix}_a 不存在`);
    assert.ok(DATA.chess[prefix + '_b'], `${prefix}_b 不存在`);
  }
  // 前缀判据对三种来源都成立：棋盘行（chessId）、baseId、自选合成记录（diyFor）
  assert.equal(chessPrefixOf({ chessId: ARCHET_B }), 'chess_char_3_21');
  assert.equal(chessPrefixOf({ baseId: ARCHET_A }), 'chess_char_3_21');
  assert.equal(chessPrefixOf(null), '');
});

test('拉特兰被禁：空弦的普通与精锐都不算被禁（本条的由来）', () => {
  const off = new Set(['lateranoShip']);
  for (const id of [ARCHET_A, ARCHET_B]) {
    const rec = gd.chess(id);
    assert.ok(rec.bonds.includes('lateranoShip'), `${id}: 前提是她确实带拉特兰`);
    assert.equal(gd.bondsExclude(rec, off), false, `${id}: 拉特兰被禁时不该禁她`);
  }
  // 她的核心盟约确实只有拉特兰 —— 这条豁免之所以必要，就是因为这一点
  const core = gd.chess(ARCHET_A).bonds.filter((b) => gd.bond(b)?.isCore);
  assert.deepEqual(core, ['lateranoShip']);
});

test('只在「原因整批」都被豁免时才放行：另一条核心盟约也被禁时，她照样被禁', () => {
  const rec = gd.chess(ARCHET_A);
  const off = new Set(['lateranoShip', 'egirShip']);
  // 直接问「导致被禁的那几条」：拉特兰在表里，阿戈尔不在 ⇒ 整批没被覆盖
  assert.equal(bondDrawExemptAll(rec, ['lateranoShip', 'egirShip']), false);
  assert.equal(bondDrawExemptAll(rec, ['lateranoShip']), true);
  assert.equal(bondDrawExemptAll(rec, []), false, '没有原因就谈不上豁免');
  // gd 那一层：引擎的 relevant 只取核心盟约，两个核心都灰时才轮到豁免判断
  const both = { ...rec, bonds: ['preciShip', 'lateranoShip', 'egirShip'] };
  assert.equal(gd.bondsExclude(both, off), true);
});

test('对照组：表里没有的干员逐字不变', () => {
  const cases = [
    ['chess_char_5_71_a', ['ursusShip']],      // 冻河：核心乌萨斯被禁 ⇒ 仍禁
    ['chess_char_2_12_a', ['kazimierzShip']],  // 砾：核心卡西米尔被禁 ⇒ 仍禁
  ];
  for (const [id, banned] of cases) {
    const rec = gd.chess(id);
    const off = new Set(banned);
    assert.equal(bondDrawExemptOf(rec).length, 0, `${id}: 不该在豁免表里`);
    assert.equal(gd.bondsExclude(rec, off), true, `${id}: 核心盟约被禁时仍应被禁`);
  }
});

test('盟约赛季（bondDraw !== regulation）那条判据一个字不动', () => {
  const data = JSON.parse(JSON.stringify(DATA));
  delete data.config.version.rules.bondDraw;
  const gdOld = new GameData(data, 'mode_multi_hard');
  assert.equal(gdOld.regulationBondDraw, false);
  const rec = gdOld.chess(ARCHET_A);
  // 老判据：所有盟约都灰才算灰 —— 只灰拉特兰时她本来就不被禁（与她是不是点名豁免无关）
  assert.equal(gdOld.bondsExclude(rec, new Set(['lateranoShip'])), false);
  // 三条全灰 ⇒ 老判据禁她，而且这条路径**不读**豁免表
  const all = new Set(['preciShip', 'visiShip', 'lateranoShip']);
  assert.equal(gdOld.bondsExclude(rec, all), true, '老赛季仍按「全部盟约都灰」判，豁免不介入');
});
