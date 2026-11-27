// test/content/layer_cap_by_chess.test.js — 按**干员**点名的叠层上限倍率
// （业主 2026-11-30「砾，霍尔海雅，冻河，奶羊的叠层上限限制*2」）。
//
// 与按盟约的 OPERATOR_LAYER_CAP_MUL（叙拉古 / 伊比利亚）并存，各管一摊：
//   盟约表 = 这一类干员；本表 = 逐个点名。两边都命中取较大值（不会乘成 4）。
// 只对本来就有上限（max_add_count_per_battle 有限）的干员生效，无上限的保持无上限。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';
import { operatorLayerCapMul, OPERATOR_LAYER_CAP_MUL_BY_CHESS } from '../../server/sim/content/garrisons/battle.js';
import { DATA } from '../match/harness.js';

const unitOf = (chessId) => {
  const h = makeBattle({ units: [{ chessId, row: 10, col: 5 }], autoFinish: false, timeLimit: 3 });
  h.step();
  return h.unit(chessId);
};

test('点名的四名干员：普通与精锐都按自己的 base cap ×mul', () => {
  // 霍尔海雅是 ×4（业主 2026-11-21「把霍尔海雅的叠层上限翻倍」，叠在 2026-11-30 的 ×2 之上）；
  // 其余三人仍是 ×2。倍率从表里读，不在测试里另抄一份。
  const cases = [
    ['chess_char_2_12', 12, 24, 2],   // 砾
    ['chess_char_4_81', 12, 24, 4],   // 霍尔海雅（12 → 48 / 24 → 96）
    ['chess_char_5_71', 16, 32, 2],   // 冻河
    ['chess_char_6_20', 20, 40, 2],   // 奶羊（纯烬艾雅法拉）
  ];
  for (const [prefix, baseA, baseB, want] of cases) {
    assert.equal(OPERATOR_LAYER_CAP_MUL_BY_CHESS[prefix], want, `${prefix}: 表里的倍率应是 ×${want}`);
    for (const [suffix, base] of [['_a', baseA], ['_b', baseB === undefined ? baseA * 2 : baseB]]) {
      const id = prefix + suffix;
      const u = unitOf(id);
      assert.equal(operatorLayerCapMul(u, base), want, `${id}: base ${base} 应 ×${want}`);
    }
  }
});

test('霍尔海雅：普通 12 → 48、精锐 24 → 96（翻倍之后的实际 caps）', () => {
  for (const [id, base, want] of [['chess_char_4_81_a', 12, 48], ['chess_char_4_81_b', 24, 96]]) {
    assert.equal(base * operatorLayerCapMul(unitOf(id), base), want, `${id}: cap 应是 ${want}`);
  }
});

test('不在这张表里的干员不受影响', () => {
  for (const id of ['chess_char_3_16_a', 'chess_char_5_11_a', 'chess_char_1_01_a']) {
    assert.equal(operatorLayerCapMul(unitOf(id), 10), 1, `${id} 不该被加倍`);
  }
});

test('无上限的干员保持无上限（Infinity 不参与倍率）', () => {
  assert.equal(operatorLayerCapMul(unitOf('chess_char_2_12_a'), Infinity), 1);
  assert.equal(operatorLayerCapMul(unitOf('chess_char_6_20_a'), Infinity), 1);
});

test('两张表同时命中时取较大值，不会相乘', () => {
  // 砾 属【卡西米尔】【不屈】，不在盟约表里；构造一个「既在盟约表又在干员表」的场景来验证取大值：
  // 直接把 unit.def.bonds 换成叙拉古（盟约表 = 2），干员表也是 2 ⇒ 结果必须是 2 而不是 4。
  const u = unitOf('chess_char_2_12_a');
  const patched = { ...u, def: { ...u.def, bonds: ['siracusaShip'] } };
  assert.equal(operatorLayerCapMul(patched, 10), 2, '两张表都是 2 ⇒ 仍是 2');
});

test('表里的键都是真实存在的 chessId 前缀', () => {
  for (const prefix of Object.keys(OPERATOR_LAYER_CAP_MUL_BY_CHESS)) {
    assert.ok(DATA.chess[prefix + '_a'], `${prefix}_a 不存在`);
    assert.ok(DATA.chess[prefix + '_b'], `${prefix}_b 不存在`);
  }
});
