// test/sim/spring-counter-loop.test.js — 「碎铳之簧」的反击不得触发受击反伤干员的反伤（防 ping-pong）。
//
// 2026-11-05 线上事故：JCTK 十人房第 7/8 回合，两次战斗被 `MAX_BATTLE_ERRORS` 强停：
//
//   [sim] hookDepth:damaged failed: hook nesting deeper than 32; handlers skipped
//         chain: hit(chess_char_5_diy1_b→enemy_9021_acduml) > damaged(…) ×N > damaged
//   [sim] battle force-ended as a timeout: 20001 handler errors (cap 20000)
//
// 根因是一条**引擎层**的 ping-pong（与 DIY 槽本身无关，defId 只是恰好显示成 `_diy1_b`）：
//
//   干员打簧 → 簧 `kitSpring.hitIn` 的法术反击 `hurt(...)`  → 干员 `damaged`
//     → 干员的反伤（`byEnemyAttack` 判定通过）→ 再打簧 → 簧反击 → …
//
// `byEnemyAttack`（kits/shared/tier1.js）的注释写明它**就是要挡掉 ping-pong**：「another counter / reflection
// (tags 'counter' / 'reflect': no ping-pong)」。但 `kitSpring.hitIn` 的反击只带 `tags: ['springCounter']`，
// **不在那份排除名单里** —— 于是这道防线对簧漏了一个口子。
//
// 修法（server/sim/content/bosses.js `kitSpring.hitIn`）：反击同时带 `'counter'`，与 `op-judge` /
// `op-hsgma2` / `spring` 自己的分担标记（`SPRING_SHARE_TAG`）等既有写法一致。**这不改变任何官方机制的数值**——
// 官方反伤本来就只在「受到攻击」时触发，而簧的反击是一次**反击**（PRTS 的反伤判定不吃反伤，正是
// `byEnemyAttack` 注释里那句 no ping-pong）。
//
// 本文件钉两件事：
//   1. 修复前那个必炸的组合（泡泡 × 法术簧）现在 errorCount 为 0；
//   2. 正常反伤仍然有效 —— 敌人**普通攻击**打泡泡照样反伤（别把 `byEnemyAttack` 关死）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

/** 2026-11-05 线上那条环的最小复现：泡泡（受击反伤）× 法术簧（enemy_9018_actrpa，反击带 springCounter）。 */
function bubbleVsArtsSpring() {
  const h = makeBattle({
    modeId: 'mode_multi_abyss', round: 15, waveId: 'act1autochess_h08_02',
    units: [{ chessId: 'chess_char_2_08_a', row: 9, col: 6 }],
    enemies: [{ key: 'enemy_9018_actrpa', time: 0, pos: [9, 8] }],
    autoFinish: false, timeLimit: 120,
  });
  h.run(120);
  return h;
}

test('泡泡 × 法术簧：不再撞递归闸门（线上 errorCount=20001 的那条环）', () => {
  const h = bubbleVsArtsSpring();
  const b = h.battle;
  const depthErrors = (b.errors || []).filter((e) => String(e.label).startsWith('hookDepth'));
  assert.equal(depthErrors.length, 0,
    `钩子嵌套闸门不该被触发；实际 chain: ${depthErrors[0]?.message?.slice(0, 200) || '(none)'}`);
  assert.equal(b.errorCount, 0, '这条环一次内容错误都不该产生');
});

test('泡泡 × 法术簧：战斗仍正常结束，泡泡活着并真的打出了伤害', () => {
  const h = bubbleVsArtsSpring();
  const b = h.battle;
  const op = b.allyUnits.find((u) => String(u.defId).startsWith('chess_char_2_08_a'));
  assert.ok(op, '泡泡在场');
  // 反伤链条被打断不等于「泡泡不打了」：她照样对簧输出（只是簧的反击不再反过来触发她的反伤）
  assert.ok(op.stats.dmg > 0, `泡泡仍造成伤害（实际 ${op.stats.dmg}）`);
});

test('反伤没有关死：敌人普通攻击打泡泡，泡泡照样反伤回去', () => {
  const h = makeBattle({
    content: 'full', autoFinish: false, timeLimit: 30,
    units: [{ chessId: 'chess_char_2_08_a', row: 9, col: 6 }],
    // 一个普通的近战敌人（不是簧）：它的普通攻击是「受到攻击」，必须触发反伤
    enemies: [{ key: 'enemy_1007_slime', time: 0, pos: [9, 7] }],
  });
  const b = h.battle;
  const op = b.allyUnits.find((u) => String(u.defId).startsWith('chess_char_2_08_a'));
  const before = op.stats.dmg;
  h.run(20);
  assert.ok(op.stats.dmg > before, `普通敌人打她 → 她反伤回去（${before} → ${op.stats.dmg}）`);
  assert.equal((b.errors || []).filter((e) => String(e.label).startsWith('hookDepth')).length, 0,
    '普通攻击这条路径本来就不该有闸门告警');
});
