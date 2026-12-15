// test/content/kits_vvana.test.js — 薇薇安娜 (chess_char_5_72_a / _b, char_4098_vvana, 5★ 术战者; the chess row's
// forwarding kit server/sim/content/kits/ops/chess_char_5_72-vvana.js → the operator's implementation op-vvana.js),
// fielded the production way: the row wires the official operator to a shop chess, so this file proves the wiring and S3
// “明灭” (interval / stats / two hits). The full checklist for the operator lives in test/content/op_vvana.test.js.
// Numbers are read back from data/chess.json. Run: node --test test/content/kits_vvana.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), 'utf8'));
const CHESS = load('chess').chess ?? load('chess');
const NORMAL = 'chess_char_5_72_a', ELITE = 'chess_char_5_72_b';
const S1 = 'skchr_vvana_1', S2 = 'skchr_vvana_2', S3 = 'skchr_vvana_3';
const REC = { [NORMAL]: CHESS[NORMAL], [ELITE]: CHESS[ELITE] };
const skillOf = (id, sid) => REC[id].skills.find((s) => s.skillId === sid);
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const ENEMIES = { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0, def: 0, res: 0 }) };

function field({ id = NORMAL, row = 10, col = 5, seed = 3 } = {}) {
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 600, autoFinish: false, seed,
    flags: { dpPerSec: 0, dpMax: 999 },
    hooks: ['damaged', 'skillStart', 'skillEnd'], captureNoisy: true,
    units: [{ uid: 1, chessId: id, row, col }],
  });
  h.step();
  return { h, u: h.unit(1) };
}
function done(h) {
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
}

test('薇薇安娜 both forms: the shop chess runs the operator\'s own kit — all three skills, the 术战者 body, 燃烛施明 / 散华 and AFT-D', () => {
  for (const id of [NORMAL, ELITE]) {
    const { h, u } = field({ id });
    const rec = REC[id];
    assert.deepEqual([u.def.charId, u.def.baseId], ['char_4098_vvana', NORMAL], id);
    assert.deepEqual([!!u.kit.generic, u.kit.skillSource], [false, 'skills'], `${id}: the forwarded operator kit`);
    assert.deepEqual(Object.keys(u.kit.skills).sort(), [S1, S2, S3].sort(), `${id}: every skill of the operator`);
    assert.deepEqual([u.skill.id, rec.skill.skillId], [S3, S3], `${id}: S3 “明灭” is the record's default`);
    assert.deepEqual([u.base.atk, u.base.def, u.base.bat], [rec.stats.atk, rec.stats.def, rec.stats.bat], `${id}: stats`);
    assert.deepEqual([u.def.profession, u.profile.attack, u.profile.canHitFly], ['WARRIOR', 'melee', false], `${id}: 术战者`);
    assert.deepEqual(u.liveRangeGrid, rec.rangeGrid, `${id}: 1-1`);
    assert.deepEqual(u.def.raw.talents[0].bb, rec.talents[0].bb, `${id}: 燃烛施明`);
    assert.deepEqual(u.def.raw.talents[1].bb, rec.talents[1].bb, `${id}: 散华`);
    assert.deepEqual([rec.module.active, rec.module.level], [id === ELITE, id === ELITE ? 1 : 0], `${id}: AFT-D 目不能及之处`);
    done(h);
  }
  assert.deepEqual([REC[NORMAL].talents[0].bb.damage_scale_m, REC[NORMAL].talents[1].bb.prob], [0.09, 0.2]);
});

test('T1 燃烛施明: 法术伤害 +9 %, 受到的物理和法术伤害 −9 % (and ×2 with an elite or leader enemy in range)', () => {
  const bb = REC[NORMAL].talents[0].bb;
  const { h, u } = field();
  h.run(0.5);
  const buff = u.findBuff('talent:vvana:candle');
  assert.ok(buff, 'the talent buff is on');
  approx(buff.mods.artsDealtMul, 1 + bb.damage_scale_m, '法术伤害 +9 %');
  approx(buff.mods.physTakenMul, 1 - bb.damage_resistance_pm, '物理伤害 −9 %');
  approx(buff.mods.artsTakenMul, 1 - bb.damage_resistance_pm, '法术伤害 −9 %');
  done(h);
});

test('S3 “明灭” (MANUAL, 15 s): interval 1.25 → 1.75 s, ATK +55 %, DEF +40 %, RES +15, and two hits per attack', () => {
  const bb = skillOf(NORMAL, S3).bb;
  const { h, u } = field();
  const foe = h.spawn('enemy_dummy', { pos: [10, 6] });
  assert.ok(h.runUntil(() => h.hooksOf('damaged').some((c) => c.source === u && c.dmg?.isAttack), 6), 'she attacks');
  const plain = h.hooksOf('damaged').filter((c) => c.source === u && c.dmg?.isAttack)[0];
  approx(plain.amount, u.s.atk * (1 + REC[NORMAL].talents[0].bb.damage_scale_m), '100 % ATK × 燃烛施明\'s +9 %');
  approx(u.s.interval, u.base.bat, 'own interval');
  u.skill.gainSp(999);
  assert.ok(h.runUntil(() => u.skill.active, 5), 'cast (an enemy in her range)');
  approx(u.s.interval, u.base.bat + bb.base_attack_time, 'interval +0.5 s');
  approx(u.s.atk, u.base.atk * (1 + bb.atk), 'ATK +55 %');
  approx(u.s.def, u.base.def * (1 + bb.def), 'DEF +40 %');
  approx(u.s.res, u.base.res + bb.magic_resistance, 'RES +15');
  const n0 = h.hooksOf('damaged').filter((c) => c.source === u && c.dmg?.isAttack).length;
  assert.ok(h.runUntil(() => h.hooksOf('damaged').filter((c) => c.source === u && c.dmg?.isAttack).length >= n0 + 2, 6), 'a doubled attack lands');
  const hits2 = h.hooksOf('damaged').filter((c) => c.source === u && c.dmg?.isAttack).slice(n0);
  const id = hits2[0].dmg.attackId;
  assert.equal(hits2.filter((c) => c.dmg.attackId === id).length, 2, 'two hits per attack');
  assert.ok(hits2.filter((c) => c.dmg.attackId === id).every((c) => c.target === foe));
  done(h);
});
