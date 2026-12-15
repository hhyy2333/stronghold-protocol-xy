// test/content/kits_ebnhlz.test.js — 黑键 (chess_char_4_72_a / _b, char_4046_ebnhlz, 4★ 秘术师; the chess row's forwarding
// kit server/sim/content/kits/ops/chess_char_4_72-ebnhlz.js → the operator's implementation op-ebnhlz.js), fielded the
// production way: the row wires the official operator to a shop chess, so this file proves the wiring and the one thing a
// wrong wiring would lose — the S2 荒芜回响 summon 旧日残影 (token_10024_ebnhlz_rcube) with its own kit and blast.
// The full skill / talent / module checklist for the operator lives in test/content/op_ebnhlz.test.js.
// Every number is read back from data/chess.json. Run: node --test test/content/kits_ebnhlz.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), 'utf8'));
const CHESS = load('chess').chess ?? load('chess');
const NORMAL = 'chess_char_4_72_a', ELITE = 'chess_char_4_72_b';
const S1 = 'skchr_ebnhlz_1', S2 = 'skchr_ebnhlz_2', S3 = 'skchr_ebnhlz_3';
const REMNANT = 'token_10024_ebnhlz_rcube';
const REC = { [NORMAL]: CHESS[NORMAL], [ELITE]: CHESS[ELITE] };
const skillIndex = (id, sid) => REC[id].skills.findIndex((s) => s.skillId === sid);
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const ENEMIES = { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0, def: 0, res: 0 }) };

function field({ id = NORMAL, sid = null, row = 10, col = 5, seed = 3 } = {}) {
  const entry = { uid: 1, chessId: id, row, col };
  if (sid) entry.skillIndex = skillIndex(id, sid);
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 600, autoFinish: false, seed,
    flags: { dpPerSec: 0, dpMax: 999 },
    hooks: ['damaged', 'skillStart', 'skillEnd'], captureNoisy: true,
    units: [entry],
  });
  h.step();
  return { h, u: h.unit(1) };
}
function done(h) {
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
}

test('黑键 both forms: the shop chess runs the operator\'s own kit — all three skills, the 秘术师 trait and the MSC-Δ record', () => {
  for (const id of [NORMAL, ELITE]) {
    const { h, u } = field({ id });
    const rec = REC[id];
    assert.deepEqual([u.def.charId, u.def.baseId], ['char_4046_ebnhlz', NORMAL], id);
    assert.deepEqual([!!u.kit.generic, u.kit.skillSource], [false, 'skills'], `${id}: the forwarded operator kit`);
    assert.deepEqual(Object.keys(u.kit.skills).sort(), [S1, S2, S3].sort(), `${id}: every skill of the operator`);
    assert.deepEqual([u.skill.id, rec.skill.skillId], [S2, S2], `${id}: S2 荒芜回响 is the record's default`);
    assert.deepEqual([u.base.atk, u.base.maxHp, u.base.bat], [rec.stats.atk, rec.stats.maxHp, rec.stats.bat], `${id}: stats`);
    assert.deepEqual([u.def.profession, u.profile.attack, u.profile.canHitFly], ['CASTER', 'ranged', true], `${id}: 秘术师`);
    assert.deepEqual(u.liveRangeGrid, rec.rangeGrid, `${id}: 3-14`);
    assert.deepEqual(rec.trait.bb, id === ELITE ? { times: 3 } : { times: 3 }, `${id}: 秘���师 stores 3 energies`);
    assert.deepEqual(u.def.raw.talents[0].bb, rec.talents[0].bb, `${id}: 强弱法`);
    assert.deepEqual([rec.module.active, rec.module.level], [id === ELITE, id === ELITE ? 1 : 0], `${id}: MSC-Δ 朽坏传承`);
    done(h);
  }
  assert.deepEqual([REC[NORMAL].talents[0].bb.atk_scale, REC[NORMAL].talents[0].bb.times_2], [1.35, 1]);
});

test('S2 荒芜回响: at full SP it summons 旧日残影 on the free tiles of his range, and one blasts its neighbours for 170 % of his ATK', () => {
  const bb = REC[NORMAL].skills.find((s) => s.skillId === S2).bb;
  const { h, u } = field();
  u.skill.gainSp(999);
  assert.ok(h.runUntil(() => u.skill.activations >= 1, 5), 'cast at full SP (no enemy needed — its own condition)');
  const remnants = h.b.allyUnits.filter((t) => t.alive && t.defId === REMNANT && t.ownerUnit === u);
  assert.ok(remnants.length >= 1, `the remnant is on the field (${remnants.length})`);
  assert.equal(!!remnants[0].kit?.generic, false, 'the remnant carries its own kit');
  const token = remnants[0];
  const victim = h.spawn('enemy_dummy', { pos: [Math.round(token.y), Math.round(token.x)] });
  // 闪回: 0.93 s after an enemy comes within 1.35 it blasts for 黑键's ATK × atk_scale and withdraws
  assert.ok(h.runUntil(() => h.hooksOf('damaged').some((c) => c.source === token), 4), 'the remnant fires');
  const blast = h.hooksOf('damaged').find((c) => c.source === token && c.dmg?.tags?.includes('ebnhlz:flashback'));
  assert.ok(blast, 'its blast carries the flashback tag');
  approx(blast.amount, u.s.atk * bb.atk_scale, '170 % of the holder\'s ATK');
  assert.equal(blast.target, victim);
  h.run(0.5);
  assert.equal(token.alive, false, 'it withdraws after the blast');
  done(h);
});
