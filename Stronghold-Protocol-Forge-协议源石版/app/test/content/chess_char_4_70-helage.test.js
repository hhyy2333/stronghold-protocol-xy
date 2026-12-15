// test/content/chess_char_4_70-helage.test.js — 赫拉格 (char_188_helage) as the 乌萨斯 chess chess_char_4_70_a (kit server/sim/content/kits/ops/chess_char_4_70-helage.js),
// fielded the production way (data/chess.json through simdata getChess): normal (E2 Lv1, rank 4) and elite (E2 Lv60,
// rank 7, its module). The kit is the 自选 builder of the same operator (README.md "One character, one implementation"):
// this test proves the chess key serves it — every skill authored under `skills`, the row's default skill is the
// official defaultSkillIndex 1 one, and a battle of it runs clean. The per-skill numbers are covered by
// test/content/op_helage.test.js.
// Run: node --test test/content/chess_char_4_70-helage.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { KITS } from '../../server/sim/content/kits/index.js';
import kitFile from '../../server/sim/content/kits/ops/chess_char_4_70-helage.js';

const CHESS = JSON.parse(readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8'));
const A = 'chess_char_4_70_a', B = 'chess_char_4_70_b';
const CHAR = 'char_188_helage';
const DEFAULT_INDEX = 1;                     // the official row's defaultSkillIndex
const ENEMIES = { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0 }) };
const rec = (id) => CHESS[id];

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

test('the chess row runs the operator\'s own kit: every skill authored, the row\'s default skill selected', () => {
  assert.equal(KITS[A], kitFile[A]);
  assert.equal(rec(B).baseId, A);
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

test('the default skill casts and the battle stays consistent', () => {
  const { h, u } = field();
  u.skill.sp = u.skill.spCost;
  h.run(14);
  assert.ok(h.hooksOf('skillStart').length >= 1, 'the default skill cast');
  assert.ok(h.hooksOf('damaged').some((c) => c.source === u && c.amount > 0), 'it dealt damage');
  done(h);
});
test('the default skill is 弦月 S2: ATK +atk%, 二连击, 物理闪避 prob (the 自选 builder\'s numbers)', () => {
  const { h, u } = field();
  const b2 = rec(A).skills.find((s) => s.skillId === 'skchr_helage_2').bb;
  const baseAtk = u.s.atk;
  u.skill.sp = u.skill.spCost;
  assert.ok(h.runUntil(() => u.skill.active, 5), 'S2 started');
  assert.ok(Math.abs(u.s.atk - baseAtk * (1 + b2.atk)) < 1e-6, `ATK +atk%: ${u.s.atk} vs ${baseAtk * (1 + b2.atk)}`);
  assert.equal(h.b.effectiveProfile(u).hits, 2, '二连击');
  assert.ok(Math.abs(u.s.dodgePhys - b2.prob) < 1e-9, '物理闪避');
  done(h);
});
