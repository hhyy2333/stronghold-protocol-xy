// test/content/chess_char_2_70-glassb.test.js — 真理 (char_195_glassb) as the 乌萨斯 chess chess_char_2_70_a
// (kit server/sim/content/kits/ops/chess_char_2_70-glassb.js), fielded the production way (data/chess.json through
// simdata getChess): normal (E1 Lv60, rank 4, no module — and the talent 探知者 is PHASE_2, so this form carries none)
// and elite (E2 Lv55, rank 7, module 读书笔记 stage 1). Numbers come from the record; kits/README.md checklist.
// Run: node --test test/content/chess_char_2_70-glassb.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { KITS } from '../../server/sim/content/kits/index.js';
import kitFile from '../../server/sim/content/kits/ops/chess_char_2_70-glassb.js';

const CHESS = JSON.parse(readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8'));
const A = 'chess_char_2_70_a', B = 'chess_char_2_70_b';
const CHAR = 'char_195_glassb';
const S1 = 'skchr_glassb_1', S2 = 'skchr_glassb_2';
const ENEMIES = { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0 }) };
const rec = (id) => CHESS[id];
const sk = (id, sid) => rec(id).skills.find((s) => s.skillId === sid);
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);

function field({ id = A, skillIndex = 1, row = 10, col = 5, seed = 5 } = {}) {
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 600, autoFinish: false, seed,
    flags: { dpPerSec: 0, dpMax: 999 }, hooks: ['damaged', 'skillStart', 'skillEnd', 'attack', 'statusApplied'], captureNoisy: true,
    enemies: [{ key: 'enemy_dummy', time: 0, route: 0, pos: [10, 6] }],
    units: [{ uid: 1, chessId: id, skillIndex, row, col }],
  });
  h.step();
  return { h, u: h.unit(1) };
}
const done = (h) => { checkInvariants(h.b); assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0])); };

test('the chess row runs its own kit: 减速者 (arts + 停顿), 文学风暴 as the default skill, both skills authored', () => {
  assert.equal(KITS[A], kitFile[A]);
  assert.equal(rec(B).baseId, A);
  for (const id of [A, B]) {
    for (const [i, s] of rec(id).skills.entries()) {
      const { h, u } = field({ id, skillIndex: i });
      assert.deepEqual([u.def.charId, u.skill.id, !!u.kit.generic, u.kit.skillSource], [CHAR, s.skillId, false, 'skills'], `${id} ${i}`);
      assert.deepEqual([u.profile.dmgType, u.profile.onHitStatus], ['arts', { key: 'sluggish', duration: rec(id).trait.bb.sluggish }], `${id}: 减速者`);
      done(h);
    }
    assert.equal(rec(id).skill.skillId, S2, 'defaultSkillIndex 1 = 文学风暴');
  }
});

test('探知者 is the elite\'s only talent: DEF −35 % and ASPD +21 (the normal form has neither)', () => {
  const { h, u } = field({ id: A });
  assert.deepEqual(rec(A).talents, [], 'the normal form carries no talent');
  assert.ok(!u.findBuff('talent:glassb'));
  approx(u.s.aspd, rec(A).stats.aspd, 'no talent: the record ASPD');
  done(h);
  const e = field({ id: B });
  const t0 = rec(B).talents[0].bb;
  approx(e.u.s.aspd, rec(B).stats.aspd + t0.attack_speed, 'ASPD +attack_speed');
  approx(e.u.s.def, rec(B).stats.def * (1 + t0.def), 'DEF −35 %');
  assert.ok(e.u.findBuff('talent:glassb'));
  done(e.h);
});

test('S1 专心致志 shortens the base attack time by base_attack_time seconds; S2 文学风暴 adds ATK, its own range and two extra targets', () => {
  const { h, u } = field({ skillIndex: 0 });
  const b1 = sk(A, S1).bb;
  u.skill.sp = u.skill.spCost;
  assert.ok(h.runUntil(() => u.skill.active, 5), 'S1 started');
  approx(u.s.interval, (rec(A).stats.bat + b1.base_attack_time) * 100 / u.s.aspd, 'attack interval');
  done(h);
  const s = field({ skillIndex: 1 });
  const b2 = sk(A, S2).bb;
  const grid = sk(A, S2).rangeGrid;
  const baseAtk = s.u.s.atk;
  s.u.skill.sp = s.u.skill.spCost;
  assert.ok(s.h.runUntil(() => s.u.skill.active, 5), 'S2 started');
  approx(s.u.s.atk, baseAtk * (1 + b2.atk), 'ATK +atk%');
  assert.deepEqual(s.u.liveRangeGrid, grid, 'the skill range 扩大');
  assert.equal(s.h.b.effectiveProfile(s.u).maxTargets, Math.floor(b2['attack@max_target']), '额外攻击两个目标');
  done(s.h);
  // the 减速者 停顿 lands on the struck enemy for the trait's duration
  assert.ok(s.h.runUntil(() => s.h.hooksOf('damaged').some((c) => c.source === s.u), 10), 'she attacked');
  const e = s.h.enemy('enemy_dummy');
  const st = s.h.hooksOf('statusApplied').filter((c) => c.target === e && c.status === 'sluggish');
  assert.ok(st.length >= 1, 'sluggish on hit');
  approx(st[0].duration, rec(A).trait.bb.sluggish, 'sluggish duration');
});
