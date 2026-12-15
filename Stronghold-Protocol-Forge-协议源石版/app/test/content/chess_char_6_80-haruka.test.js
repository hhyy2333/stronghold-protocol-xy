// test/content/chess_char_6_80-haruka.test.js — 遥 (char_4202_haruka) as the 【聚合】docShip chess chess_char_6_80_a
// (kit server/sim/content/kits/ops/chess_char_6_80-haruka.js), fielded the production way (data/chess.json through simdata
// getChess): normal (E2 Lv1, rank 4) and elite (E2 Lv60, rank 7, BLS-Y 迟来的纪念 stage 1). The kit is the 自选 builder of the
// same operator (README.md "One character, one implementation"): this test proves the chess key serves it — every skill
// authored under `skills`, the row's default skill is the official defaultSkillIndex 1 one, and a battle of it runs clean.
// The per-skill numbers are covered by test/content/op_haruka.test.js.
// Run: node --test test/content/chess_char_6_80-haruka.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { KITS } from '../../server/sim/content/kits/index.js';
import kitFile from '../../server/sim/content/kits/ops/chess_char_6_80-haruka.js';
import operatorKit, { BUBBLE } from '../../server/sim/content/kits/ops/op-haruka.js';
import { normalizeChess } from '../../server/sim/simdata.js';

const CHESS = JSON.parse(readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8'));
const A = 'chess_char_6_80_a', B = 'chess_char_6_80_b';
const CHAR = 'char_4202_haruka';
const S2 = 'skchr_haruka_2';
const DEFAULT_INDEX = 1;                          // the official row's defaultSkillIndex (S2 幽隙栖萤)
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

test('the chess row runs the 自选 kit of the same operator: every skill authored, S2 is the row\'s default skill', () => {
  assert.equal(KITS[A], kitFile[A]);
  // one character, one implementation: the chess builder delegates to the 自选 kit of the same operator
  const bbD = rec(A).skills[DEFAULT_INDEX].bb;
  const mine = kitFile[A](bbD, rec(A), normalizeChess(rec(A)));
  const theirs = operatorKit[CHAR](bbD, rec(A), normalizeChess(rec(A)));
  assert.deepEqual(Object.keys(mine.skills).sort(), Object.keys(theirs.skills).sort(), 'the same skills');
  assert.deepEqual(Object.keys(mine), Object.keys(theirs), 'the same kit shape');
  assert.equal(rec(A).charId, CHAR);
  assert.equal(rec(B).baseId, A);
  assert.deepEqual(rec(A).bonds, ['docShip', 'miraShip']);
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

test('S2 幽隙栖萤: the first use keeps her ATK (haruka_s_2[first].atk 0), heals and bubbles; the second adds +atk', () => {
  for (const id of [A, B]) {
    const atk = rec(id).stats.atk;
    const b2 = skillRec(id, S2).bb;
    const healScale = rec(id).trait.bb.heal_scale;      // 护佑者 "治疗量相当于75%攻击力"
    const { h, u } = field({ id });
    assert.equal(u.skill.id, S2);
    u.hp = 100;
    u.skill.sp = u.skill.spCost;
    assert.ok(h.runUntil(() => u.skill.active, 5), `${id}: S2 started`);
    assert.ok(near(u.s.atk, atk * (1 + b2['haruka_s_2[first].atk']), 1e-6), `${id}: first use, ATK ${u.s.atk}`);
    // 浮光泡影: the healed ally of her range holds a 浮泡 (the talent's own effect key)
    h.run(1.2);
    const heals = h.hooksOf('heal').filter((c) => c.source === u);
    assert.ok(heals.length >= 1, `${id}: she healed`);
    assert.ok(heals.some((c) => near(c.amount, atk * healScale, 1e-6)), `${id}: heal = ATK × ${healScale} (${heals.map((c) => Math.round(c.amount)).join(',')})`);
    assert.ok(u.findBuff(BUBBLE), `${id}: 浮光泡影's 浮泡`);
    // 第二次及以后使用时攻击力+atk
    assert.ok(h.runUntil(() => !u.skill.active, 40), `${id}: the first use ended`);
    u.skill.sp = u.skill.spCost;
    assert.ok(h.runUntil(() => u.skill.active, 10), `${id}: the second use started`);
    assert.ok(near(u.s.atk, atk * (1 + b2.atk), 1e-6), `${id}: second use, ATK ${u.s.atk} vs ${atk * (1 + b2.atk)}`);
    done(h);
  }
});
