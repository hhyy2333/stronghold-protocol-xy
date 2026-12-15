// test/content/kits_ctrail.test.js — 云迹 (chess_char_2_81) kit, ported from v0.4.0's ops/ver-ctrail.js.
//
// 业主 2026-11-19「云迹起飞还能阻挡地面敌人有问题」：她此前**从没有 kit**（KIT_FILES 里没有这个文件），
// 于是 skills 走通用 kit —— 起飞只读了攻击力，没有挂 `liftoff` / `blockFly` 旗标，她照样挡地面敌人，
// 也不挡飞行敌人。v0.4.0 有一份完整的 ver-ctrail.js；本测试钉住它移植过来之后的四条可观测事实。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';
import { KITS } from '../../server/sim/content/index.js';

const CTRAIL = 'chess_char_2_81_a';
const CTRAIL_B = 'chess_char_2_81_b';

const field = (units, o = {}) => makeBattle({
  units,
  enemies: [{ key: 'enemy_1422_lrsldr', time: 0, route: 0 }],
  seed: 7,
  ...o,
});

test('云迹 有自带的 kit（不是通用 kit），两个形态落到同一个键', () => {
  assert.equal(typeof KITS[CTRAIL], 'function', 'ops/chess_char_2_81-ctrail.js 必须注册在 KIT_FILES');
  const h = field([{ chessId: CTRAIL, row: 10, col: 5 }]);
  h.step(0.2);
  const w = h.battle.allyUnits.find((u) => u.def.id.startsWith('chess_char_2_81'));
  assert.deepEqual(Object.keys(w.kit.skills).sort(), ['skchr_ctrail_1', 'skchr_ctrail_2'], '两个技能都由 kit 建 spec');
  // 精锐按 baseId 落到同一个键（kitKeyOf）
  assert.equal(h.battle.data.getChess(CTRAIL_B).baseId, CTRAIL);
});

test('起飞（liftoff + blockFly）后不阻挡地面敌人；落地后恢复', () => {
  const h = field([{ chessId: CTRAIL, row: 10, col: 5 }]);
  h.step(0.2);
  const b = h.battle;
  const w = b.allyUnits.find((u) => u.def.id.startsWith('chess_char_2_81'));
  const foe = () => b.enemies.find((e) => e.alive);
  assert.equal(!!w.s.flags.liftoff, false, '部署时还在地面');
  assert.equal(b._blockerFor(w, foe(), 1), true, '地面形态挡地面敌人');

  const sk = w.skill;
  sk.gainSp(99, 'test');
  h.step(0.1);
  sk.activate('test');
  h.step(0.1);
  assert.equal(sk.active, true);
  assert.equal(!!w.s.flags.liftoff, true, '起飞旗标');
  assert.equal(!!w.s.flags.blockFly, true, '空中阻挡旗标');
  assert.equal(b._blockerFor(w, foe(), 1), false, '起飞后挡不到地面敌人（对地规避）');
  assert.equal(w.s.blockCnt, 2, '阻挡数仍是 2 —— 但换成了空中阻挡（特性「起飞后能够阻挡2个飞行敌人」）');
});

test('特性低空乱流：地面 +防御，起飞后撤掉', () => {
  const h = field([{ chessId: CTRAIL, row: 10, col: 5 }]);
  h.step(0.3);
  const b = h.battle;
  const w = b.allyUnits.find((u) => u.def.id.startsWith('chess_char_2_81'));
  assert.ok(w.findBuff('ctrail:ground'), '地面时挂着 ctrail:ground');
  assert.ok(w.s.def > w.base.def, `地面 +防御（${w.base.def} → ${w.s.def}）`);

  const sk = w.skill;
  sk.gainSp(99, 'test');
  h.step(0.1);
  sk.activate('test');
  h.step(0.1);
  assert.equal(w.findBuff('ctrail:ground'), null, '起飞后撤掉地面的 +防御');
  assert.equal(w.s.def, w.base.def, '防御回到基础值');
  assert.equal(w.s.flags.liftoff, true);
});

test('掠空飞翎 S2：地面目标上限 max_walk_target=2，飞行目标补足到 max_target=3', () => {
  const h = field([{ chessId: CTRAIL, row: 10, col: 5 }]);
  h.step(0.2);
  const b = h.battle;
  const w = b.allyUnits.find((u) => u.def.id.startsWith('chess_char_2_81'));
  const s2 = w.kit.skills.skchr_ctrail_2;
  assert.equal(s2.kind, 'duration');
  assert.deepEqual(s2.flags, { liftoff: true, blockFly: true });
  assert.equal(s2.targeting.maxTargets, 3, 'attack@max_target');
  assert.equal(s2.duration, 30, 'skchr_ctrail_2 的时长（普通 Lv4）');
});
