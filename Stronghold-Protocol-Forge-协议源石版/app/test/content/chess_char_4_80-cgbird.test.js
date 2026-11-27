// test/content/chess_char_4_80-cgbird.test.js — 夜莺 (char_179_cgbird) as the 【聚合】docShip chess chess_char_4_80_a
// (kit server/sim/content/kits/ops/chess_char_4_80-cgbird.js), fielded the production way (data/chess.json through simdata
// getChess): normal (E2 Lv1, rank 4) and elite (E2 Lv60, rank 7, RIN-X 封闭的希望 stage 1). The kit is the 自选 builder of the
// same operator (README.md "One character, one implementation"): this test proves the chess key serves it — every skill
// authored under `skills`, the row's default skill is the official defaultSkillIndex 2 one, and a battle of it runs clean.
// The per-skill numbers are covered by test/content/op_cgbird.test.js.
// Run: node --test test/content/chess_char_4_80-cgbird.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants, ALL_HOOKS } from '../helpers/battleHarness.js';
import { KITS } from '../../server/sim/content/kits/index.js';
import kitFile from '../../server/sim/content/kits/ops/chess_char_4_80-cgbird.js';
import operatorKit from '../../server/sim/content/kits/ops/op-cgbird.js';
import { normalizeChess } from '../../server/sim/simdata.js';

const CHESS = JSON.parse(readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8'));
const A = 'chess_char_4_80_a', B = 'chess_char_4_80_b';
const CHAR = 'char_179_cgbird';
const S3 = 'skchr_cgbird_3';
const DEFAULT_INDEX = 2;                          // the official row's defaultSkillIndex (S3 圣域)
const ENEMIES = { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0 }) };
const rec = (id) => CHESS[id];
const skillRec = (id, skillId) => rec(id).skills.find((s) => s.skillId === skillId);
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

function field({ id = A, skillIndex = null, seed = 5 } = {}) {
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 600, autoFinish: false, seed,
    flags: { dpPerSec: 0, dpMax: 999 }, hooks: ['damaged', 'skillStart', 'skillEnd', 'attack', 'heal'], captureNoisy: true,
    enemies: [{ key: 'enemy_dummy', time: 0, route: 0, pos: [10, 6] }],
    units: [{ uid: 1, chessId: id, ...(skillIndex == null ? {} : { skillIndex }), row: 10, col: 5 }],
  });
  h.step();
  return { h, u: h.unit(1) };
}
const done = (h) => { checkInvariants(h.b); assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0])); };

test('the chess row runs the 自选 kit of the same operator: every skill authored, S3 is the row\'s default skill', () => {
  assert.equal(KITS[A], kitFile[A]);
  // one character, one implementation: the chess builder delegates to the 自选 kit of the same operator
  const bbD = rec(A).skills[DEFAULT_INDEX].bb;
  const mine = kitFile[A](bbD, rec(A), normalizeChess(rec(A)));
  const theirs = operatorKit[CHAR](bbD, rec(A), normalizeChess(rec(A)));
  assert.deepEqual(Object.keys(mine.skills).sort(), Object.keys(theirs.skills).sort(), 'the same skills');
  assert.deepEqual(Object.keys(mine), Object.keys(theirs), 'the same kit shape');
  assert.equal(rec(A).charId, CHAR);
  assert.equal(rec(B).baseId, A);
  assert.deepEqual(rec(A).bonds, ['docShip', 'emptyShip']);
  for (const id of [A, B]) {
    assert.equal(rec(id).skills.length, 3, `${id}: the record carries every skill`);
    for (const [i, s] of rec(id).skills.entries()) {
      const { h, u } = field({ id, skillIndex: i });
      assert.deepEqual([u.def.charId, u.skill.id, !!u.kit.generic, u.kit.skillSource], [CHAR, s.skillId, false, 'skills'], `${id} ${i}`);
      done(h);
    }
    assert.equal(rec(id).skill.skillId, rec(id).skills[DEFAULT_INDEX].skillId, `${id}: defaultSkillIndex ${DEFAULT_INDEX}`);
  }
});

test('the default skill 圣域 casts: ATK +atk, the y-4 range, and RES ×(1 + magic_resistance) with dodgeArts prob', () => {
  for (const id of [A, B]) {
    const atk = rec(id).stats.atk;
    const b3 = skillRec(id, S3).bb;
    const grid = skillRec(id, S3).rangeGrid;
    const { h, u } = field({ id });
    assert.equal(u.skill.id, S3);
    const baseRes = u.s.res, baseRange = u.rangeKeys.length;
    u.hp = 100;
    u.skill.sp = u.skill.spCost;
    assert.ok(h.runUntil(() => u.skill.active, 5), `${id}: S3 started`);
    h.run(0.3);
    assert.ok(near(u.s.atk, atk * (1 + b3.atk), 1e-6), `${id}: ATK +atk → ${u.s.atk}`);
    assert.equal(u.rangeKeys.length, grid.length, `${id}: the skill's own range (${grid.length} tiles, was ${baseRange})`);
    // 攻击范围内的友方单位法术抗性+magic_resistance(×) 并获得 dodgeArts prob — the range aura
    const san = u.findBuff('skill:cgbird:sanctuary');
    assert.ok(san, `${id}: the 圣域 aura`);
    assert.ok(near(san.mods.resMul, 1 + b3.magic_resistance, 1e-9) && near(san.mods.dodgeArts, b3.prob, 1e-9), `${id}: ${JSON.stringify(san.mods)}`);
    assert.ok(near(u.s.res, baseRes * (1 + b3.magic_resistance), 1e-6), `${id}: RES ${u.s.res} vs ${baseRes * (1 + b3.magic_resistance)}`);
    // 群愈师: the heal itself ATK × 100 %
    h.run(0.6);
    const heals = h.hooksOf('heal').filter((c) => c.source === u);
    assert.ok(heals.length >= 1 && heals.every((c) => near(c.amount, u.s.atk, 1e-6)), `${id}: heals ${heals.map((c) => Math.round(c.amount)).join(',')} vs ${u.s.atk}`);
    done(h);
  }
});

test('幻影（token_10003_cgbird_bird）按生产路径部署：天赋照 op-cgbird 的口径生效（30% 物理闪避、每秒流失 3% 最大生命、不攻击不阻挡）', () => {
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 600, autoFinish: false, seed: 5,
    flags: { dpPerSec: 0, dpMax: 999 },
    hooks: [...ALL_HOOKS], captureNoisy: true,
    enemies: [{ key: 'enemy_dummy', time: 0, route: 0, pos: [10, 6] }],
    units: [
      { uid: 1, chessId: A, row: 10, col: 5 },
      // 幻影是玩家自己摆的召唤物（data placeable / deployLimit 3）：board piece，ownerUid 指向夜莺
      { uid: 2, kind: 'token', tokenId: 'token_10003_cgbird_bird', ownerUid: 1, row: 11, col: 5 },
    ],
  });
  h.step();
  const bird = h.b.allyUnits.find((u) => u.kind === 'token' && u.defId === 'token_10003_cgbird_bird');
  assert.ok(bird && bird.alive && bird.deployed, '幻影按生产路径部署上场');
  assert.equal(bird.ownerUnit, h.unit(1), '幻影挂在夜莺名下');
  // 面板来自数据：不攻击、不阻挡、RES 75
  assert.equal(bird.profile.noAttack, true, '不攻击（data atk 0）');
  assert.equal(bird.s.blockCnt, 0, '不阻挡（data blockCnt 0）');
  assert.equal(bird.base.res, 75, '基础 RES 75（data；夜莺的攻击范围光环会给范围内的它再加 RES，所以看 base）');
  // op-cgbird 的 deploy 钩子：转瞬即逝的幻影（talent bb：prob / hp_ratio）
  const bb = bird.def.talents?.[0]?.bb ?? {};
  assert.ok(bb.prob > 0 && bb.hp_ratio > 0, `幻影天赋黑板 ${JSON.stringify(bb)}`);
  const dodge = bird.findBuff('cgbird:phantomDodge');
  assert.ok(dodge, '物理闪避 buff 由 op-cgbird 挂上');
  assert.equal(dodge.mods.dodgePhys, bb.prob, '闪避概率 = talent bb.prob');
  assert.ok(bird.findBuff('cgbird:phantomDrain'), '每秒流失 buff 由 op-cgbird 挂上');
  // 流失：每秒 maxHp × hp_ratio（无来源的真实流失，silent）
  h.run(2.5);
  const drains = h.hooksOf('damaged').filter((c) => c.target === bird && (c.dmg?.tags ?? []).includes('cgbird:phantom'));
  assert.ok(drains.length >= 2, `流失触发了 ${drains.length} 次`);
  for (const c of drains) assert.ok(near(c.amount, bird.s.maxHp * bb.hp_ratio, 1e-6), `每次流失 ${c.amount} vs ${bird.s.maxHp * bb.hp_ratio}`);
  done(h);
});
