// test/content/kits_pianst.test.js — 车尔尼 (chess_char_3_72_a / _b, char_4047_pianst, 3★ 法盾; kit
// server/sim/content/kits/ops/chess_char_3_72-pianst.js), fielded the production way (data/chess.json row, its own default
// skill S2 曲惊四座 and the non-default S1 纷飞十指): the fidelity checklist of kits/README.md item by item — 法盾's arts
// conversion only while a skill runs, 回声 (RES + counter), the S2 stacks + end burst, the AST-X “日复一日” module, the
// auto-cast (the data's TAKE_DAMAGE row for 重装) and melee ground-only targeting. Every number is read back from
// data/chess.json. Run: node --test test/content/kits_pianst.test.js
//
// His range is 0-1 (his own tile) and a stationary enemy is never blocked, so an attack of his own is made with
// `battle.forceAttack(unit, [enemy])` — the engine's own API for an immediate attack (docs/SIM.md §6).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), 'utf8'));
const CHESS = load('chess').chess ?? load('chess');
const NORMAL = 'chess_char_3_72_a', ELITE = 'chess_char_3_72_b';
const S1 = 'skchr_pianst_1', S2 = 'skchr_pianst_2';
const REC = { [NORMAL]: CHESS[NORMAL], [ELITE]: CHESS[ELITE] };
const skillOf = (id, sid) => REC[id].skills.find((s) => s.skillId === sid);
const skillIndex = (id, sid) => REC[id].skills.findIndex((s) => s.skillId === sid);
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
/** A harmless target, and an arts attacker standing 1 tile away (his 回声 / the stack source). */
const ENEMIES = {
  enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0, def: 0, res: 0 }),
  enemy_arts: enemyRec({ key: 'enemy_arts', hp: 1e9, speed: 0, mass: 0, def: 0, res: 0, atk: 200, range: 1, dmgType: 'arts', aspd: 20 }),
  // a fast arts attacker that barely hurts (for the S2 stacks: several hits inside the 20 s window)
  enemy_volley: enemyRec({ key: 'enemy_volley', hp: 1e9, speed: 0, mass: 0, def: 0, res: 0, atk: 20, range: 1, dmgType: 'arts', aspd: 100 }),
};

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
const attacksOn = (h, u) => hits(h, u).filter((c) => c.dmg && c.dmg.isAttack);
const counters = (h, u) => hits(h, u).filter((c) => Array.isArray(c.dmg?.tags) && c.dmg.tags.includes('pianst:echo'));
const modExtra = (h, u) => hits(h, u).filter((c) => Array.isArray(c.dmg?.tags) && c.dmg.tags.includes('pianst:aft'));
function done(h) {
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
}

test('车尔尼 both forms: its own kit (both skills authored), 法盾 body (melee, ground-only, blocks 3), 回声 and the AST-X record', () => {
  for (const id of [NORMAL, ELITE]) {
    const { h, u } = field({ id });
    const rec = REC[id];
    assert.deepEqual([u.def.charId, u.def.baseId], ['char_4047_pianst', NORMAL], id);
    assert.deepEqual([!!u.kit.generic, u.kit.skillSource], [false, 'skills'], `${id}: the operator kit`);
    assert.deepEqual(Object.keys(u.kit.skills).sort(), [S1, S2].sort(), `${id}: both skills authored`);
    assert.deepEqual([u.skill.id, rec.skill.skillId, u.skill.rule], [S2, S2, 'TAKE_DAMAGE'], `${id}: the record's default skill and the 重装 trigger`);
    assert.deepEqual([u.base.maxHp, u.base.atk, u.base.def, u.base.res], [rec.stats.maxHp, rec.stats.atk, rec.stats.def, rec.stats.res], `${id}: stats`);
    assert.deepEqual([u.profile.attack, u.profile.canHitFly, u.s.blockCnt], ['melee', false, 3], `${id}: melee ground-only, blocks 3`);
    assert.deepEqual(u.liveRangeGrid, rec.rangeGrid, `${id}: 0-1`);
    assert.deepEqual(u.def.raw.talents[0].bb, rec.talents[0].bb, `${id}: 回声`);
    assert.deepEqual([rec.module.active, rec.module.level], [id === ELITE, id === ELITE ? 1 : 0], `${id}: module`);
    assert.deepEqual(rec.trait.bb, id === ELITE ? { atk_scale: 0.1 } : {}, `${id}: the AST-X trait blackboard`);
    done(h);
  }
  // the record's numbers: 回声 atk_scale 0.85 (E2 full potential) / magic_resistance 10
  assert.deepEqual([REC[NORMAL].talents[0].bb.atk_scale, REC[NORMAL].talents[0].bb.magic_resistance], [0.85, 10]);
});

test('T1 回声: RES +10 flat, and every enemy arts hit on him answers with 85 % ATK arts on that enemy — a physical attacker draws nothing', () => {
  const bb = REC[NORMAL].talents[0].bb;
  {
    const { h, u } = field();
    h.spawn('enemy_arts', { pos: [10, 4] });
    approx(u.s.res, u.base.res + bb.magic_resistance, 'RES +10');
    assert.ok(h.runUntil(() => counters(h, u).length > 0, 8), 'the counter fires');
    const c = counters(h, u)[0];
    approx(c.amount, u.s.atk * bb.atk_scale, '85 % ATK arts back');
    assert.deepEqual([c.type, c.target.defId], ['arts', 'enemy_arts']);
    done(h);
  }
  {
    const phys = enemyRec({ key: 'enemy_phys', hp: 1e9, speed: 0, mass: 0, def: 0, res: 0, atk: 200, range: 1, aspd: 20 });
    const h = makeBattle({
      defs: { enemies: { enemy_phys: phys } }, timeLimit: 600, autoFinish: false, seed: 3,
      flags: { dpPerSec: 0, dpMax: 999 }, hooks: ['damaged'], captureNoisy: true,
      units: [{ uid: 1, chessId: NORMAL, row: 10, col: 5 }],
    });
    h.step();
    const u = h.unit(1);
    h.spawn('enemy_phys', { pos: [10, 4] });
    h.run(10);
    assert.ok(h.hooksOf('damaged').some((c) => c.target === u && c.type === 'phys'), 'the physical attacker does hit him');
    assert.equal(counters(h, u).length, 0, 'no counter against a physical attacker');
    done(h);
  }
});

test('法盾 trait: outside a skill his attack is physical, while S1 纷飞十指 runs it is arts — ATK +35 %, 法术抗性 +65 %', () => {
  const bb = skillOf(NORMAL, S1).bb;
  const { h, u } = field({ sid: S1 });
  const dummy = h.spawn('enemy_dummy', { pos: [10, 6] });
  assert.equal(h.b.forceAttack(u, [dummy]), true);
  assert.equal(attacksOn(h, u)[0].type, 'phys', 'plain 重装 attack outside a skill');
  // S1 is a MANUAL skill on the data's TAKE_DAMAGE row: an arts attacker 1 tile away makes it cast
  h.spawn('enemy_arts', { pos: [10, 4] });
  u.skill.gainSp(999);
  assert.ok(h.runUntil(() => u.skill.active, 20), 'the TAKE_DAMAGE row casts it once he is hit');
  approx(u.s.atk, u.base.atk * (1 + bb.atk), 'ATK +35 %');
  approx(u.s.res, (u.base.res + 10) * (1 + bb.magic_resistance), '法术抗性 +65 % on top of 回声');
  const n0 = attacksOn(h, u).length;
  assert.equal(h.b.forceAttack(u, [dummy]), true);
  assert.equal(attacksOn(h, u).length, n0 + 1, 'one attack');
  assert.equal(attacksOn(h, u)[n0].type, 'arts', 'arts while the skill runs');
  done(h);
});

test('S2 曲惊四座: HP +50 %, 嘲讽 +1, one ATK stack per hit taken (+20 %, at most 10), and at its end 170 % ATK arts on the 3×3 around him', () => {
  const bb = skillOf(NORMAL, S2).bb;
  const { h, u } = field();
  const near = h.spawn('enemy_dummy', { pos: [10, 6] });   // inside the 3×3, never attacks
  const archer = h.spawn('enemy_volley', { pos: [10, 4] });
  u.skill.gainSp(999);
  assert.ok(h.runUntil(() => u.skill.active, 20), 'the TAKE_DAMAGE row casts it once he is hit');
  approx(u.s.maxHp, u.base.maxHp * (1 + bb.max_hp), '生命上限 +50 %');
  approx(u.s.taunt ?? 0, u.base.tauntLevel + bb.taunt_level, '嘲讽 +1');
  approx(u.s.atk, u.base.atk, 'no stack yet');
  assert.ok(h.runUntil(() => (u.findBuff('skill:pianst:encore')?.stacks ?? 0) >= 3, 60), 'three hits taken ⇒ three stacks');
  const stacks = u.findBuff('skill:pianst:encore').stacks;
  approx(u.s.atk, u.base.atk * (1 + bb.atk * stacks), `ATK +${bb.atk} per stack`);
  h.b.applyStatus(archer, 'stun', { duration: 60, source: null });   // freeze the stack source before the end
  const atk = u.s.atk, n0 = hits(h, u).length;
  assert.ok(h.runUntil(() => !u.skill.active, 40), 'the skill runs out');
  const burst = hits(h, u).slice(n0).filter((c) => Array.isArray(c.dmg?.tags) && c.dmg.tags.includes('pianst:s2'));
  assert.ok(burst.length >= 1, `the 3×3 burst hits the enemy around him (${burst.length} instance(s))`);
  for (const c of burst) approx(c.amount, atk * bb.atk_scale, '170 % ATK arts at the end');
  assert.ok(burst.some((c) => c.target === near), 'the neighbour in the ring is hit');
  assert.equal(u.findBuff('skill:pianst:encore'), null, 'the stacks go with the skill');
  done(h);
});

test('AST-X “日复一日” (elite): while a skill runs his attacks and the damage he takes deal 10 % ATK extra arts', () => {
  const { h, u } = field({ id: ELITE, sid: S1 });
  assert.equal(u.def.raw.trait.bb.atk_scale, 0.1);
  const dummy = h.spawn('enemy_dummy', { pos: [10, 6] });
  const archer = h.spawn('enemy_arts', { pos: [10, 4] });
  u.skill.gainSp(999);
  assert.ok(h.runUntil(() => u.skill.active, 20), 'the skill opens');
  assert.equal(h.b.forceAttack(u, [dummy]), true);
  const onAttack = modExtra(h, u).filter((c) => c.target === dummy);
  assert.equal(onAttack.length, 1, 'his attack carries the extra damage');
  approx(onAttack[0].amount, u.s.atk * 0.1, '10 % ATK extra arts');
  assert.ok(h.runUntil(() => modExtra(h, u).some((c) => c.target === archer), 20), 'a hit he takes carries it too, on its source');
  for (const c of modExtra(h, u)) {
    approx(c.amount, u.s.atk * 0.1, '10 % ATK extra arts');
    assert.equal(c.type, 'arts');
    assert.equal(c.target.side, 'enemy');
  }
  done(h);
});
