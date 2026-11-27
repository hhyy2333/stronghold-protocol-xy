// test/content/chess_char_3_80-taraxa.test.js — 风絮 (char_4222_taraxa) as the 【聚合】docShip chess chess_char_3_80_a
// (kit server/sim/content/kits/ops/chess_char_3_80-taraxa.js), fielded the production way (data/chess.json through simdata
// getChess): normal (E2 Lv1, rank 4) and elite (E2 Lv60, rank 7, no module). Every number is read from the record.
// Run: node --test test/content/chess_char_3_80-taraxa.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { KITS } from '../../server/sim/content/kits/index.js';
import kitFile from '../../server/sim/content/kits/ops/chess_char_3_80-taraxa.js';

const CHESS = JSON.parse(readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8'));
const A = 'chess_char_3_80_a', B = 'chess_char_3_80_b';
const CHAR = 'char_4222_taraxa';
const S1 = 'skchr_taraxa_1', S2 = 'skchr_taraxa_2';
const DEFAULT_INDEX = 1;                          // the official row's defaultSkillIndex (S2 定风·长行)
const ENEMIES = { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0 }) };
const rec = (id) => CHESS[id];
const skillRec = (id, skillId) => rec(id).skills.find((s) => s.skillId === skillId);
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

function field({ id = A, skillIndex = null, seed = 5, ally = null } = {}) {
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 600, autoFinish: false, seed,
    flags: { dpPerSec: 0, dpMax: 999 }, hooks: ['damaged', 'skillStart', 'skillEnd', 'attack', 'heal'], captureNoisy: true,
    enemies: [{ key: 'enemy_dummy', time: 0, route: 0, pos: [10, 6] }],
    units: [
      { uid: 1, chessId: id, ...(skillIndex == null ? {} : { skillIndex }), row: 10, col: 5 },
      ...(ally == null ? [] : [{ uid: 2, chessId: ally, row: 10, col: 6 }]),
    ],
  });
  h.step();
  return { h, u: h.unit(1) };
}
const done = (h) => { checkInvariants(h.b); assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0])); };

test('the chess row runs the operator\'s own kit: every skill authored, S2 is the row\'s default skill', () => {
  assert.equal(KITS[A], kitFile[A]);
  assert.equal(rec(A).charId, CHAR);
  assert.equal(rec(B).baseId, A);
  assert.deepEqual(rec(A).bonds, ['yanShip', 'docShip']);
  for (const id of [A, B]) {
    assert.equal(rec(id).skills.length, 2, `${id}: the record carries both skills`);
    for (const [i, s] of rec(id).skills.entries()) {
      const { h, u } = field({ id, skillIndex: i });
      assert.deepEqual([u.def.charId, u.skill.id, !!u.kit.generic, u.kit.skillSource], [CHAR, s.skillId, false, 'skills'], `${id} ${i}`);
      done(h);
    }
    assert.equal(rec(id).skill.skillId, rec(id).skills[DEFAULT_INDEX].skillId, `${id}: defaultSkillIndex ${DEFAULT_INDEX}`);
  }
});

test('S1 定风: takes off (起飞), the attack interval ×0.2, each heal ATK × attack@heal_scale, 定风絮 on herself', () => {
  for (const id of [A, B]) {
    const atk = rec(id).stats.atk;
    const bat = rec(id).stats.bat;
    const b1 = skillRec(id, S1).bb;
    const t1 = rec(id).talents[0].bb;
    const { h, u } = field({ id, skillIndex: 0 });
    u.hp = 100;
    u.skill.sp = u.skill.spCost;
    assert.ok(h.runUntil(() => u.skill.active, 5), `${id}: S1 started`);
    // 起飞: no ground enemy blocks her or selects her, she blocks flyers (gamedata_const ba.liftoff)
    assert.ok(u.s.flags.liftoff && u.s.flags.blockFly, `${id}: airborne`);
    // "攻击间隔大幅度缩短": attack@base_attack_time 0.2 = the new interval ratio on her 2.85 s (shared/tier1.js batMod)
    assert.ok(near(u.s.interval, bat * b1['attack@base_attack_time'], 1e-9), `${id}: interval ${u.s.interval}`);
    h.run(0.6);   // 定风絮 refreshes every 0.5 s: the talent's hold lands on its first aura tick
    // 定风絮: the airborne flight leader herself holds 庇护 damage_resistance and block count +block_cnt
    const prot = u.findBuff('protect');
    assert.ok(prot && near(prot.mods.physTakenMul, 1 - t1.damage_resistance, 1e-9) && near(prot.mods.artsTakenMul, 1 - t1.damage_resistance, 1e-9),
      `${id}: 庇护 ${JSON.stringify(prot && prot.mods)}`);
    assert.equal(u.findBuff('talent:taraxa:protect')?.mods?.blockCnt, t1.block_cnt, `${id}: 阻挡数+${t1.block_cnt}`);
    // every attack heals one injured ally of her range for ATK × attack@heal_scale
    h.run(0.9);
    const heals = h.hooksOf('heal').filter((c) => c.source === u);
    assert.ok(heals.length >= 2, `${id}: the shortened interval heals repeatedly`);
    for (const c of heals) assert.ok(near(c.amount, atk * b1['attack@heal_scale'], 1e-6), `${id}: heal ${c.amount} vs ${atk * b1['attack@heal_scale']}`);
    // landing: the flags and the talent's hold go with the skill
    assert.ok(h.runUntil(() => !u.skill.active, 60), `${id}: S1 ends`);
    h.run(1.2);
    assert.ok(!u.s.flags.liftoff && !u.s.flags.blockFly, `${id}: landed`);
    assert.equal(u.findBuff('protect'), null, `${id}: no 庇护 after landing`);
    done(h);
  }
});

test('S2 定风·长行: takes off, ATK +attack@atk, and each healed target splashes attack@heal_scale_2 × ATK', () => {
  for (const id of [A, B]) {
    const baseAtk = rec(id).stats.atk;
    const b2 = skillRec(id, S2).bb;
    // a second, injured ally next to her: the splash heal of her heal target reaches it
    const { h, u } = field({ id, skillIndex: 1, ally: 'chess_char_1_02_a' });
    const a2 = h.unit(2);
    u.hp = 100; a2.hp = 100;
    u.skill.sp = u.skill.spCost;
    assert.ok(h.runUntil(() => u.skill.active, 5), `${id}: S2 started`);
    assert.ok(u.s.flags.liftoff, `${id}: airborne`);
    assert.ok(near(u.s.atk, baseAtk * (1 + b2['attack@atk']), 1e-6), `${id}: ATK +${b2['attack@atk']} → ${u.s.atk}`);
    h.run(1.5);
    const heals = h.hooksOf('heal').filter((c) => c.source === u);
    const atk = u.s.atk;
    assert.ok(heals.some((c) => near(c.amount, atk, 1e-6)), `${id}: the heal itself ATK × attack@heal_scale (${heals.map((c) => Math.round(c.amount)).join(',')})`);
    assert.ok(heals.some((c) => near(c.amount, atk * b2['attack@heal_scale_2'], 1e-6)), `${id}: the splash heal attack@heal_scale_2`);
    done(h);
  }
});
