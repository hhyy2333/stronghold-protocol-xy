// test/content/chess_char_1_70-leto.test.js — 烈夏 (char_194_leto) as the 乌萨斯 chess chess_char_1_70_a
// (kit server/sim/content/kits/ops/chess_char_1_70-leto.js), fielded the production way (data/chess.json through simdata
// getChess), normal (E1 Lv55, rank 4, no module) and elite (E2 Lv50, rank 7, module 旧衣服 stage 1). Every number is read
// back from the record (never from memory); the fidelity checklist of kits/README.md item by item, as far as this row goes.
// Run: node --test test/content/chess_char_1_70-leto.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { KITS } from '../../server/sim/content/kits/index.js';
import kitFile from '../../server/sim/content/kits/ops/chess_char_1_70-leto.js';

const CHESS = JSON.parse(readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8'));
const A = 'chess_char_1_70_a', B = 'chess_char_1_70_b';
const CHAR = 'char_194_leto';
const S1 = 'skcom_quickattack[3]', S2 = 'skchr_leto_2';
const ENEMIES = {
  enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0 }),
  enemy_far: enemyRec({ key: 'enemy_far', hp: 1e9, speed: 0, mass: 0 }),
};
const rec = (id) => CHESS[id];
const skillRecOf = (id, sid) => rec(id).skills.find((s) => s.skillId === sid);
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);

function field({ id = A, skillIndex = 1, row = 10, col = 5, others = [], enemies = [{ key: 'enemy_dummy', time: 0, route: 0, pos: [10, 6] }], seed = 5 } = {}) {
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 600, autoFinish: false, seed,
    flags: { dpPerSec: 0, dpMax: 999 }, hooks: ['damaged', 'skillStart', 'skillEnd', 'attack'], captureNoisy: true,
    enemies,
    units: [{ uid: 1, chessId: id, skillIndex, row, col }, ...others],
  });
  h.step();
  return { h, u: h.unit(1) };
}
const done = (h) => { checkInvariants(h.b); assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0])); };

test('the chess row runs its own kit: 领主 (ranged attacks at 80 %), 一呼百应 as the default skill, every skill authored', () => {
  assert.equal(KITS[A], kitFile[A]);
  assert.equal(rec(B).baseId, A, 'the elite record resolves the same builder through its baseId');
  for (const id of [A, B]) {
    for (const [i, sk] of rec(id).skills.entries()) {
      const { h, u } = field({ id, skillIndex: i });
      assert.deepEqual([u.def.charId, u.skill.id, !!u.kit.generic, u.kit.skillSource], [CHAR, sk.skillId, false, 'skills'], `${id} skill ${i}`);
      assert.deepEqual([u.profile.attack, u.profile.canHitFly, u.profile.rangedScale, u.s.blockCnt], ['ranged', true, 0.8, 2], `${id}: 领主`);
      assert.deepEqual([u.base.atk, u.base.maxHp], [rec(id).stats.atk, rec(id).stats.maxHp], `${id}: stats`);
      done(h);
    }
    assert.equal(rec(id).skill.skillId, S2, 'the row\'s default skill is 一呼百应 (defaultSkillIndex 1)');
  }
});

test('T1 快点快点！: a 学生自治团 operator that activates a skill (herself included) gains +attack_speed until the skill ends', () => {
  const { h, u } = field();
  const aspd = rec(A).talents[0].bb.attack_speed;         // 13 at this record's potential
  assert.ok(aspd > 0);
  const base = u.s.aspd;
  u.skill.sp = u.skill.spCost;
  assert.ok(h.runUntil(() => u.skill.active, 5), 'the skill started');
  approx(u.s.aspd, base + aspd, 'ASPD during the skill');
  assert.ok(u.findBuff(`talent:leto:studentAspd:${u.id}`), 'the buff is hers');
  assert.ok(h.runUntil(() => !u.skill.active, 40), 'the skill ended');
  h.step();
  approx(u.s.aspd, base, 'ASPD back after the skill');
  done(h);
});

test('S2 一呼百应: +atk%, a second target, and the 领主 ranged penalty removed; a ready 学生自治团 ally casts at once', () => {
  const ally = { uid: 2, chessId: 'chess_char_2_70_a', skillIndex: 1, row: 12, col: 5 };
  const { h, u } = field({ others: [ally] });
  const b2 = skillRecOf(A, S2).bb;
  const a2 = h.unit(2);
  assert.ok(a2 && a2.def.charId === 'char_195_glassb');
  const baseAtk = u.s.atk;
  // the 领主 ranged penalty holds outside the skill, on a target two tiles away (not adjacent, not blocked)
  const far = h.spawn('enemy_far', { pos: [10, 8] });
  const prof = h.b.effectiveProfile(u);
  approx(prof.dmgMul(h.b, u, far), 0.8, 'ranged attack at 80 % before the skill');
  a2.skill.sp = a2.skill.spCost;                       // 真理 is ready and cannot reach the enemy (out of her range)
  assert.ok(!a2.skill.active);
  assert.ok(!a2.rangeKeySet.has(10 * 33 + 6), 'no enemy in her range, she stays castable but idle');
  u.skill.sp = u.skill.spCost;
  assert.ok(h.runUntil(() => u.skill.active, 5), '一呼百应 started');
  approx(u.s.atk, baseAtk * (1 + b2.atk), 'ATK +atk%');
  const prof2 = h.b.effectiveProfile(u);
  assert.equal(prof2.maxTargets, Math.floor(b2['attack@max_target']), 'extra attack target');
  approx(prof2.dmgMul(h.b, u, far), 1, 'the ranged penalty is gone while the skill runs');
  h.step();
  assert.ok(a2.skill.active, 'the ready 学生自治团 ally cast at once');
  done(h);
});
