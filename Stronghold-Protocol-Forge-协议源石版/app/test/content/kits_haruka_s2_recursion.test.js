// test/content/kits_haruka_s2_recursion.test.js — 遥 S2「幽隙栖萤」不会与「受伤回血」形成 heal ⇄ damaged 环。
//
// 现场（2026-11-19，golden 场景 coop2-ABYSS-10-boosted，LP 400 + 每条盟约 300 层）：
//   heal(遥) > damaged(敌) > heal(遥) > damaged(敌) > … 一路撞到引擎的 32 层 hook 深度闸门，
//   20001 条 handler errors，战斗被强制超时结束（golden 里 50058 条 sim error）。
//
// 环的形状：S2 把「每一点治疗量」折成 1.7 格内的法术伤害；而那笔法术伤害被 盾墙 / 坚盾 一类卡折成
// 相邻坦克的回血；那条回血又满足「遥造成的治疗」⇒ 再一次 S2 伤害。三个模块各自都只防住了**自己的**通道。
//
// 口径：S2 派生出来的那一笔伤害不再回头生成治疗（与 shieldwall.js rule 15 的 hexShellHeal 同一条纪律）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

const HARUKA = 'chess_char_6_80_b';

test('遥 S2：heal → S2 伤害 不再回头生成治疗（不会撞上 hook 深度闸门）', () => {
  const h = makeBattle({
    units: [
      { chessId: HARUKA, row: 10, col: 5 },
      { chessId: 'chess_char_1_20_a', row: 10, col: 4 },   // 一名可被治疗的友方
    ],
    enemies: [{ key: 'enemy_1422_lrsldr', time: 0, route: 0 }],
    seed: 7,
    bonds: { docShip: { count: 2, active: true, tier: 1, layers: 300 }, miraShip: { count: 2, active: true, tier: 1, layers: 300 } },
  });
  const b = h.battle;
  h.step(0.2);
  const u = b.allyUnits.find((x) => x.def.id === HARUKA);
  assert.ok(u, '遥在场');
  // 开 S2
  const sk = u.skill;
  sk.gainSp(999, 'test');
  h.step(0.05);
  assert.equal(sk.ready, true);
  sk.activate('test');
  h.step(0.05);
  assert.equal(sk.active, true, 'S2 已开启');
  // 关键断言：把整场跑完，不出现 hook 深度闸门
  h.runToEnd(60);
  const depthErrs = (b.errors || []).filter((e) => /hook nesting deeper/.test(e && e.message ? e.message : ''));
  assert.deepEqual(depthErrs, [], '不该有 hookDepth 错误（此前 20001 条）');
  assert.equal(b.errorCount, 0, '也没有别的引擎错误');
});

test('遥 S2：治疗量按实际回血算，满血目标不产生伤害（业主 2026-11-12 那条）', () => {
  const h = makeBattle({
    units: [
      { chessId: HARUKA, row: 10, col: 5 },
      { chessId: 'chess_char_1_20_a', row: 10, col: 4 },
    ],
    enemies: [{ key: 'enemy_1422_lrsldr', time: 0, route: 0 }],
    seed: 7,
  });
  const b = h.battle;
  h.step(0.2);
  const u = b.allyUnits.find((x) => x.def.id === HARUKA);
  const ally = b.allyUnits.find((x) => x.def.id.startsWith('chess_char_1_20'));
  ally.hp = ally.s.maxHp;                       // 满血
  const before = (b.enemies || []).map((e) => e.hp);
  b.heal(u, ally, 500);
  h.step(0.05);
  const after = (b.enemies || []).map((e) => e.hp);
  assert.deepEqual(after, before, '满血友方的治疗量是 0 ⇒ 不产生 S2 伤害');
});
