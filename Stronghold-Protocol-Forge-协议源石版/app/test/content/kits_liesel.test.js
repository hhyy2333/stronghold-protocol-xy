// test/content/kits_liesel.test.js — 复奏 (chess_char_2_72_a / _b, char_4031_liesel, 2★ 扩散术师; kit
// server/sim/content/kits/ops/chess_char_2_72-liesel.js), fielded the production way (data/chess.json row, its own default
// skill S2 直到终曲 and the non-default S1 合奏起拍): the fidelity checklist of kits/README.md item by item — the two skills,
// the talent 执棒素养, the splash radius (profession 1.1 / the skills' enlarged 1.5 [ASSUMED]), the DoT and the module
// (SPC-Y “暮约”: 部署费用 / talent upgrade, both data). Every number is read back from data/chess.json.
// Run: node --test test/content/kits_liesel.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), 'utf8'));
const CHESS = load('chess').chess ?? load('chess');
const NORMAL = 'chess_char_2_72_a', ELITE = 'chess_char_2_72_b';
const S1 = 'skchr_liesel_1', S2 = 'skchr_liesel_2';
const REC = { [NORMAL]: CHESS[NORMAL], [ELITE]: CHESS[ELITE] };
const skillOf = (id, sid) => REC[id].skills.find((s) => s.skillId === sid);
const skillIndex = (id, sid) => REC[id].skills.findIndex((s) => s.skillId === sid);
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const dummy = (key, o = {}) => enemyRec({ key, hp: 1e9, speed: 0, mass: 0, def: 0, res: 0, ...o });
const ENEMIES = { enemy_dummy: dummy('enemy_dummy') };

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
const hits = (h, u) => h.hooksOf('damaged').filter((c) => c.source === u);
const attacks = (h, u) => hits(h, u).filter((c) => c.dmg && c.dmg.isAttack);
const tagged = (h, u, tag) => hits(h, u).filter((c) => Array.isArray(c.dmg?.tags) && c.dmg.tags.includes(tag));
function done(h) {
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
}

test('复奏 both forms: its own kit (both skills authored), 扩散术师 body, 执棒素养 and the SPC-Y “暮约” record', () => {
  for (const id of [NORMAL, ELITE]) {
    const { h, u } = field({ id });
    const rec = REC[id];
    assert.deepEqual([u.def.charId, u.def.baseId], ['char_4031_liesel', NORMAL], id);
    assert.deepEqual([!!u.kit.generic, u.kit.skillSource], [false, 'skills'], `${id}: the operator kit`);
    assert.deepEqual(Object.keys(u.kit.skills).sort(), [S1, S2].sort(), `${id}: both skills authored`);
    assert.deepEqual([u.skill.id, rec.skill.skillId], [S2, S2], `${id}: S2 is the record's default`);
    assert.deepEqual([u.base.maxHp, u.base.atk, u.base.bat], [rec.stats.maxHp, rec.stats.atk, rec.stats.bat], `${id}: stats`);
    assert.deepEqual([u.def.profession, u.profile.attack, u.profile.canHitFly, u.s.blockCnt], ['CASTER', 'ranged', true, 1], `${id}: 扩散术师`);
    assert.deepEqual(u.liveRangeGrid, rec.rangeGrid, `${id}: 3-6`);
    assert.deepEqual(u.def.raw.talents[0].bb, rec.talents[0].bb, `${id}: 执棒素养`);
    assert.deepEqual([rec.module.active, rec.module.level], [id === ELITE, id === ELITE ? 1 : 0], `${id}: module`);
    done(h);
  }
  // the record's numbers: 执棒素养 1.15 (E1 full potential) / 1.25 (E2 full potential — SPC-Y “暮约” stage 1 only cuts the
  // deployment cost; its talent upgrade starts at stage 2), min_target_cnt 3
  assert.deepEqual([REC[NORMAL].talents[0].bb.damage_scale, REC[ELITE].talents[0].bb.damage_scale, REC[ELITE].talents[0].bb.min_target_cnt], [1.15, 1.25, 3]);
});

test('T1 执棒素养: with 3 enemies in the splash area of the struck target the whole attack is ×1.15 — with one enemy it is not', () => {
  const bb = REC[NORMAL].talents[0].bb;
  // a 2×2 block of enemies: whichever one an attack strikes has 3 enemies inside its 1.1 splash radius
  const shot = (crowd) => {
    const { h, u } = field();
    const block = crowd ? [[10, 6], [10, 7], [11, 6], [11, 7]].map((pos) => h.spawn('enemy_dummy', { pos })) : [h.spawn('enemy_dummy', { pos: [10, 6] })];
    assert.ok(h.runUntil(() => attacks(h, u).some((c) => !c.dmg.isSplash), 6), 'an attack lands');
    const hit = attacks(h, u).find((c) => !c.dmg.isSplash);
    assert.ok(block.includes(hit.target), 'the main hit strikes one of them');
    done(h);
    return { amount: hit.amount, atk: u.s.atk };
  };
  const alone = shot(false), crowded = shot(true);
  approx(alone.amount, alone.atk, 'one enemy: 100 % ATK');
  approx(crowded.amount, crowded.atk * bb.damage_scale, `3 in the splash area: ×${bb.damage_scale}`);
  assert.equal(bb.min_target_cnt, 3);
});

test('S1 合奏起拍 (AUTO, charges): the next attack is 150 % ATK and its splash reaches 1.5 tiles — a neighbour 1.41 tiles off is hit only then', () => {
  const bb = skillOf(NORMAL, S1).bb;
  {
    const { h, u } = field({ sid: S1 });
    const main = h.spawn('enemy_dummy', { pos: [10, 6] });
    const far = h.spawn('enemy_dummy', { pos: [9, 7] });   // 1.41 tiles from the main target: outside 1.1, inside 1.5
    assert.ok(h.runUntil(() => attacks(h, u).some((c) => c.target === main), 6), 'a plain attack lands');
    assert.equal(attacks(h, u).filter((c) => c.target === far).length, 0, 'the 1.1 splash does not reach it');
    u.skill.gainSp(999);
    const n0 = attacks(h, u).length;
    assert.ok(h.runUntil(() => attacks(h, u).length > n0, 6), 'the charged attack lands');
    const id = attacks(h, u)[n0].dmg.attackId;
    const volley = attacks(h, u).slice(n0).filter((c) => c.dmg.attackId === id);
    assert.deepEqual(volley.map((c) => c.target).sort((a, b) => a.id - b.id), [main, far].sort((a, b) => a.id - b.id), 'main + the widened splash');
    for (const c of volley) approx(c.amount, u.s.atk * bb.atk_scale, `${bb.atk_scale * 100} % ATK`);
    assert.equal(u.skill.charges, 0, 'the charge is spent');
    done(h);
  }
});

test('S2 直到终曲 (MANUAL): 130 % ATK on up to 3 targets with the widened splash, then 15 % ATK arts per second for 6 s on every enemy hit', () => {
  const bb = skillOf(NORMAL, S2).bb;
  const { h, u } = field();
  const foes = [[9, 5], [9, 7], [11, 5], [10, 6]].map((pos) => h.spawn('enemy_dummy', { pos }));
  u.skill.gainSp(999);
  assert.ok(h.runUntil(() => u.skill.activations === 1, 3), 'the skill casts (data trigger DEFAULT, an enemy in range)');
  const burst = tagged(h, u, 'liesel:s2');
  assert.equal(burst.length, foes.length, 'one instance per enemy, no double hit');
  for (const c of burst) {
    approx(c.amount, u.s.atk * bb.atk_scale, `${bb.atk_scale * 100} % ATK`);
    assert.equal(c.type, 'arts');
  }
  assert.deepEqual(burst.map((c) => c.target).sort((a, b) => a.id - b.id), foes.slice().sort((a, b) => a.id - b.id));
  const n0 = tagged(h, u, 'liesel:dot').length;
  h.run(Math.round(bb['liesel_s_2[dot].duration']) + 2);
  const ticks = tagged(h, u, 'liesel:dot');
  for (const e of foes) {
    const mine = ticks.filter((c) => c.target === e);
    assert.equal(mine.length, bb['liesel_s_2[dot].duration'], `${e.id}: ${bb['liesel_s_2[dot].duration']} ticks`);
    for (const c of mine) approx(c.amount, u.s.atk * bb['liesel_s_2[dot].atk_scale'], '15 % ATK per second');
  }
  assert.ok(ticks.length > n0);
  done(h);
});
