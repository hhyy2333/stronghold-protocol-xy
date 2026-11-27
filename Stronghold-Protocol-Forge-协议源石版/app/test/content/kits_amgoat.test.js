// test/content/kits_amgoat.test.js — 艾雅法拉 (chess_char_4_73_a / _b, char_180_amgoat, 4★ 中坚术师; the chess row's
// forwarding kit server/sim/content/kits/ops/chess_char_4_73-amgoat.js → the operator's implementation op-amgoat.js),
// fielded the production way: the row wires the official operator to a shop chess, so this file proves the wiring and its
// S3 火山 (range + attack interval + multi-target volley) and 乱火 (the deployment SP draw). The full checklist for the
// operator lives in test/content/op_amgoat.test.js. Numbers are read back from data/chess.json.
// Run: node --test test/content/kits_amgoat.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), 'utf8'));
const CHESS = load('chess').chess ?? load('chess');
const NORMAL = 'chess_char_4_73_a', ELITE = 'chess_char_4_73_b';
const S1 = 'skchr_amgoat_1', S2 = 'skchr_amgoat_2', S3 = 'skchr_amgoat_3';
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

test('艾雅法拉 both forms: the shop chess runs the operator\'s own kit — all three skills, the 中坚术师 body and CCR-X', () => {
  for (const id of [NORMAL, ELITE]) {
    const { h, u } = field({ id });
    const rec = REC[id];
    assert.deepEqual([u.def.charId, u.def.baseId], ['char_180_amgoat', NORMAL], id);
    assert.deepEqual([!!u.kit.generic, u.kit.skillSource], [false, 'skills'], `${id}: the forwarded operator kit`);
    assert.deepEqual(Object.keys(u.kit.skills).sort(), [S1, S2, S3].sort(), `${id}: every skill of the operator`);
    assert.deepEqual([u.skill.id, rec.skill.skillId, u.skill.rule], [S3, S3, 'ACTIVE_RANGE'], `${id}: S3 火山 is the record's default`);
    assert.deepEqual([u.base.atk, u.base.maxHp, u.base.bat], [rec.stats.atk, rec.stats.maxHp, rec.stats.bat], `${id}: stats`);
    assert.deepEqual([u.def.profession, u.profile.attack, u.profile.canHitFly], ['CASTER', 'ranged', true], `${id}: 中坚术师`);
    assert.deepEqual(u.liveRangeGrid, rec.rangeGrid, `${id}: 3-1`);
    assert.deepEqual(u.def.raw.talents[0].bb, rec.talents[0].bb, `${id}: 炎息`);
    assert.deepEqual([rec.module.active, rec.module.level], [id === ELITE, id === ELITE ? 1 : 0], `${id}: CCR-X “错过的声音”`);
    done(h);
  }
  assert.deepEqual([REC[NORMAL].talents[0].bb.atk, REC[NORMAL].talents[1].bb.sp_min, REC[NORMAL].talents[1].bb.sp_max], [0.16, 10, 20]);
});

test('T2 乱火: the 10–19 SP draw on top of the skill\'s own initial SP', () => {
  const bb = REC[NORMAL].talents[1].bb;
  const initSp = REC[NORMAL].skill.initSp;
  for (const seed of [1, 2, 3, 4, 5]) {
    const { h, u } = field({ seed });
    const draw = u.skill.sp - initSp;
    assert.ok(draw >= bb.sp_min - 0.05 && draw < bb.sp_max, `seed ${seed}: draw ${draw} in [${bb.sp_min}, ${bb.sp_max})`);
    done(h);
  }
});

test('S3 火山 (MANUAL, 15 s): ATK +70 %, the x-3 range while it runs, a much shorter interval, and up to 4 targets per volley', () => {
  const sk = skillOf(NORMAL, S3), bb = sk.bb;
  const { h, u } = field();
  assert.equal(u.skill.id, S3);
  approx(u.s.interval, u.base.bat, 'own interval before the skill');
  // seven enemies across x-3 (5 of them also in her own 3-1): every enemy of the range is a candidate
  const spots = [[10, 6], [9, 7], [11, 7], [10, 8], [8, 5], [12, 5], [10, 2]];
  const foes = spots.map((pos) => h.spawn('enemy_dummy', { pos }));
  u.skill.gainSp(999);
  assert.ok(h.runUntil(() => u.skill.active, 5), 'cast (ACTIVE_RANGE on the x-3)');
  // 炎息 (T1) is an additive ATK % on every 【术师】 of the field, her included
  const aura = REC[NORMAL].talents[0].bb.atk;
  approx(u.s.atk, u.base.atk * (1 + aura + bb.atk), `ATK +70 % on top of 炎息 +${aura * 100} %`);
  assert.ok(u.s.interval < u.base.bat * 0.6, `interval ${u.s.interval}`);
  assert.deepEqual(u.liveRangeGrid, sk.rangeGrid, 'the skill range x-3');
  assert.ok(sk.rangeGrid.length > REC[NORMAL].rangeGrid.length, 'x-3 is wider than 3-1');
  const n0 = h.hooksOf('damaged').filter((c) => c.source === u && c.dmg?.isAttack).length;
  h.run(3);
  const hit = h.hooksOf('damaged').filter((c) => c.source === u && c.dmg?.isAttack).slice(n0);
  const volleys = new Map();
  for (const c of hit) volleys.set(c.dmg.attackId, (volleys.get(c.dmg.attackId) ?? []).concat([c.target]));
  assert.ok(volleys.size >= 2, `${volleys.size} attacks in 3 s at a 0.5 s interval`);
  for (const [, ts] of volleys) {
    assert.ok(ts.length >= 1 && ts.length <= bb['attack@max_target'], `${ts.length} targets ≤ ${bb['attack@max_target']}`);
    assert.ok(ts.every((t) => foes.includes(t)), 'only enemies of the range');
  }
  assert.ok([...volleys.values()].some((ts) => ts.length > 1), 'a volley takes several enemies at once');
  done(h);
});
