// test/content/chess_char_3_70-turdus.test.js — 乌啾 (char_4224_turdus) as the 乌萨斯 chess chess_char_3_70_a
// (kit server/sim/content/kits/ops/chess_char_3_70-turdus.js), fielded the production way (data/chess.json through
// simdata getChess): normal (E2 Lv1, rank 4, no module) and elite (E2 Lv60, rank 7, module “睡前故事” stage 1).
// Numbers come from the record; kits/README.md checklist (skills, talent, module, range, trigger, healing, statuses).
// Run: node --test test/content/chess_char_3_70-turdus.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { KITS } from '../../server/sim/content/kits/index.js';
import kitFile from '../../server/sim/content/kits/ops/chess_char_3_70-turdus.js';

const CHESS = JSON.parse(readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8'));
const A = 'chess_char_3_70_a', B = 'chess_char_3_70_b';
const CHAR = 'char_4224_turdus';
const S1 = 'skchr_turdus_1', S2 = 'skchr_turdus_2';
const ENEMIES = { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0 }) };
const rec = (id) => CHESS[id];
const sk = (id, sid) => rec(id).skills.find((s) => s.skillId === sid);
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);

/** 乌啾 at (10,5) + the ally at row/col, hp lowered to `hurt` (null = full). */
function field({ id = A, skillIndex = 1, ally = { row: 9, col: 7, hurt: 0.3 }, seed = 5 } = {}) {
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 600, autoFinish: false, seed,
    flags: { dpPerSec: 0, dpMax: 999 }, hooks: ['damaged', 'skillStart', 'skillEnd', 'attack', 'heal'], captureNoisy: true,
    enemies: [],
    units: [{ uid: 1, chessId: id, skillIndex, row: 10, col: 5 }, { uid: 2, chessId: 'chess_char_1_01_a', row: ally.row, col: ally.col }],
  });
  h.step();
  const u = h.unit(1), a = h.unit(2);
  if (ally.hurt != null) a.hp = a.s.maxHp * ally.hurt;
  return { h, u, a };
}
const healsBy = (h, u, t = null) => h.hooksOf('heal').filter((c) => c.source === u && (!t || c.target === t));
const done = (h) => { checkInvariants(h.b); assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0])); };

test('the chess row runs its own kit: 链愈师 (chain heal, 3 units, 25 % falloff), “捉迷藏！” as the default skill', () => {
  assert.equal(KITS[A], kitFile[A]);
  assert.equal(rec(B).baseId, A);
  for (const id of [A, B]) {
    for (const [i, s] of rec(id).skills.entries()) {
      const { h, u } = field({ id, skillIndex: i });
      assert.deepEqual([u.def.charId, u.skill.id, !!u.kit.generic, u.kit.skillSource], [CHAR, s.skillId, false, 'skills'], `${id} ${i}`);
      const tb = rec(id).trait.bb;
      assert.deepEqual([u.profile.heal.mode, u.profile.heal.count], ['chain', tb['attack@chain.max_target']], `${id}: 链愈师`);
      approx(u.profile.heal.falloff, 1 - tb['attack@chain.atk_scale'], `${id}: chain falloff`);
      done(h);
    }
    assert.equal(rec(id).skill.skillId, S2, 'defaultSkillIndex 1 = “捉迷藏！”');
  }
});

test('T1 久病良医: a jump heal that lands on her is x attack@chain.atk_scale_2 and adds one full-strength jump', () => {
  const { h, u, a } = field({ ally: { row: 10, col: 6, hurt: 0.3 } });
  const ratio = rec(A).talents[0].bb['attack@chain.atk_scale_2'];
  u.hp = u.s.maxHp * 0.5;                                 // a heal needs room
  const before = u.hp, allyBefore = a.hp;
  const amount = h.b.heal(u, u, 100);                    // her own jump landing on her
  approx(amount, 100 * ratio, 'the self heal is scaled');
  approx(u.hp - before, 100 * ratio, 'her HP gains the scaled amount');
  approx(a.hp - allyBefore, 100 * ratio, 'one more full-strength jump, no falloff');
  assert.ok(healsBy(h, u, a).length >= 1);
  done(h);
});

test('S2 “捉迷藏！”: 15 % current HP lost, one immediate heal, then a per-second heal and 迷彩 on every healed target', () => {
  const { h, u, a } = field();
  const b2 = sk(A, S2).bb;
  const atk = u.s.atk;
  const hp0 = u.hp;
  u.skill.sp = u.skill.spCost;
  assert.ok(h.runUntil(() => h.hooksOf('skillStart').length > 0, 5), 'the skill cast (an injured ally in range)');
  approx(hp0 - u.hp, hp0 * b2['turdus_s2[self_damage].hp_ratio'], '15 % of the current HP lost');
  const first = healsBy(h, u, a);
  assert.ok(first.length >= 1, 'one immediate heal');
  approx(first[0].amount, atk, 'the chain main heal is ATK');
  assert.ok(a.s.flags.camou, '迷彩 on the healed target');
  const buff = a.findBuff('skill:turdus:s2');
  assert.ok(buff, 'the per-second heal buff');
  approx(buff.timeLeft, b2.bonus_duration, 'for bonus_duration s');
  const n0 = healsBy(h, u, a).length;
  assert.ok(h.runUntil(() => healsBy(h, u, a).length > n0, 3), 'the per-second heal ticked');
  approx(healsBy(h, u, a)[n0].amount, atk * b2['turdus_s2[continues_heal].heal_scale'], 'per second heal_scale x ATK');
  done(h);
});

test('S1 火钳秘咒: ASPD +attack_speed and one more chain link (attack@chain.extra_value)', () => {
  const { h, u } = field({ skillIndex: 0 });
  const b1 = sk(A, S1).bb;
  const base = u.s.aspd;
  u.skill.sp = u.skill.spCost;
  assert.ok(h.runUntil(() => u.skill.active, 5), 'S1 started');
  approx(u.s.aspd, base + b1.attack_speed, 'ASPD');
  assert.equal(h.b.effectiveProfile(u).heal.count, 3 + b1['attack@chain.extra_value'], 'one more link');
  done(h);
});
