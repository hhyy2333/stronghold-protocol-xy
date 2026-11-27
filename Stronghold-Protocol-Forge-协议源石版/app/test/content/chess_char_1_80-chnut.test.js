// test/content/chess_char_1_80-chnut.test.js — 褐果 (char_4041_chnut) as the 【聚合】docShip chess chess_char_1_80_a (kit
// server/sim/content/kits/ops/chess_char_1_80-chnut.js), fielded the production way (data/chess.json through simdata
// getChess): normal (E1 Lv55, rank 4) and elite (E2 Lv60, rank 7, WDM-X 地上巡旅纪念灯). Every number is read from the
// record, never from memory.
// Run: node --test test/content/chess_char_1_80-chnut.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { KITS } from '../../server/sim/content/kits/index.js';
import kitFile from '../../server/sim/content/kits/ops/chess_char_1_80-chnut.js';

const CHESS = JSON.parse(readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8'));
const A = 'chess_char_1_80_a', B = 'chess_char_1_80_b';
const CHAR = 'char_4041_chnut';
const S1 = 'skchr_chnut_1', S2 = 'skchr_chnut_2';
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

test('the chess row runs the operator\'s own kit: every skill authored, S1 is the row\'s default skill', () => {
  assert.equal(KITS[A], kitFile[A]);
  assert.equal(rec(A).charId, CHAR);
  assert.equal(rec(B).baseId, A);
  assert.deepEqual(rec(A).bonds, ['docShip']);
  for (const id of [A, B]) {
    assert.equal(rec(id).skills.length, 2, `${id}: the record carries both skills`);
    for (const [i, s] of rec(id).skills.entries()) {
      const { h, u } = field({ id, skillIndex: i });
      assert.deepEqual([u.def.charId, u.skill.id, !!u.kit.generic, u.kit.skillSource], [CHAR, s.skillId, false, 'skills'], `${id} ${i}`);
      done(h);
    }
    assert.equal(rec(id).skill.skillId, S1, `${id}: the row\'s default skill (defaultSkillIndex 0)`);
  }
});

test('S1 元素回复: an immediate heal of ATK × 100 %, its element recovery ×trait_scale (脚踏实地的 ep_heal_scale on top)', () => {
  for (const id of [A, B]) {
    const atk = rec(id).stats.atk;
    const ratio = rec(id).trait.bb.ep_heal_ratio;
    const epScale = rec(id).talents[0].bb.ep_heal_scale;
    const traitScale = skillRec(id, S1).bb.trait_scale;
    const { h, u } = field({ id });
    h.run(0.1);
    u.hp = 200;
    // every recovery the kit asks for, in order (a test instrument: gauge capacity cannot hide an amount then)
    const asked = [];
    const orig = h.b.reduceElement.bind(h.b);
    h.b.reduceElement = (target, amount, el) => { asked.push(amount); return orig(target, amount, el); };
    u.skill.sp = u.skill.spCost;
    assert.ok(h.runUntil(() => u.skill.activations === 1, 5), `${id}: S1 cast`);
    h.run(0.2);
    // the cast's own recovery: ratio × ATK × trait_scale, ×ep_heal_scale for a ground target (herself)
    const want = atk * ratio * traitScale * epScale;
    assert.ok(asked.some((v) => near(v, want, 1e-6 + want * 1e-9)),
      `${id}: the cast's element recovery ${want} among ${asked.join(', ')}`);
    // the cast heal itself: ATK × 100 % (the cast's heal carries chnutTopUp, so 脚踏实地 stays out of it)
    const castHeal = h.hooksOf('heal').filter((c) => c.opts?.chnutTopUp);
    assert.equal(castHeal.length, 1, `${id}: one cast heal`);
    assert.ok(near(castHeal[0].amount, atk, 1e-6), `${id}: the cast heal ${castHeal[0].amount} vs ${atk}`);
    assert.equal(u.skill.maxCharges, skillRec(id, S1).maxChargeTime, `${id}: 可充能N次 comes from the record`);
    done(h);
  }
});

test('S2 连续治疗同一目标: ASPD +attack_speed, the 3-2 range, and ×heal_continuously_scale on a repeated patient', () => {
  for (const id of [A, B]) {
    const atk = rec(id).stats.atk;
    const b2 = skillRec(id, S2).bb;
    const grid = skillRec(id, S2).rangeGrid;
    const { h, u } = field({ id, skillIndex: 1 });
    const baseInterval = u.s.interval;
    u.hp = 1;
    u.skill.sp = u.skill.spCost;
    assert.ok(h.runUntil(() => u.skill.active, 5), `${id}: S2 started`);
    assert.ok(near(u.s.interval, baseInterval * 100 / (100 + b2.attack_speed), 1e-9), `${id}: ASPD +${b2.attack_speed}`);
    assert.equal(u.rangeKeys.length, grid.length, `${id}: the skill\'s own 3-2 range`);
    h.run(8);
    const heals = h.hooksOf('heal').filter((c) => c.source === u);
    assert.ok(heals.length >= 3, `${id}: S2 healed repeatedly`);
    // every heal after the first patient repeats: the engine\'s amount plus the kit\'s top-up of ×(scale − 1)
    const top = heals.filter((c) => Math.abs(c.amount - atk * (b2['attack@heal_continuously_scale'] - 1)) < 1e-6);
    assert.ok(top.length >= 1, `${id}: the repeat top-up appeared (${heals.map((c) => Math.round(c.amount)).join(',')})`);
    assert.ok(u.mem.chnutRepeat, `${id}: healing the same patient again`);
    done(h);
  }
});
