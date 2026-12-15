// test/content/kits_kaitou.test.js — 折光 (chess_char_2_71_a / _b, char_499_kaitou, 2★ 本源术师; kit
// server/sim/content/kits/ops/chess_char_2_71-kaitou.js), fielded the production way (data/chess.json row, its own
// default skill S2 热处理变色 and the non-default S1 镭射穿凿): the fidelity checklist of kits/README.md item by item —
// both skills at the form's level, the talent, the PRF-X 凡石 module, damage typing (arts + 凋亡损伤 + 元素伤害) and the
// range. Every number is read back from data/chess.json, never from memory.
// Run: node --test test/content/kits_kaitou.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), 'utf8'));
const CHESS = load('chess').chess ?? load('chess');
const NORMAL = 'chess_char_2_71_a', ELITE = 'chess_char_2_71_b';
const S1 = 'skchr_kaitou_1', S2 = 'skchr_kaitou_2';
const REC = { [NORMAL]: CHESS[NORMAL], [ELITE]: CHESS[ELITE] };
const skillOf = (id, sid) => REC[id].skills.find((s) => s.skillId === sid);
const skillIndex = (id, sid) => REC[id].skills.findIndex((s) => s.skillId === sid);
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
/** A dummy that takes exactly the computed damage (DEF / RES 0) and never moves or hits back. */
const dummy = (key, o = {}) => enemyRec({ key, hp: 1e9, speed: 0, mass: 0, def: 0, res: 0, ...o });
const ENEMIES = { enemy_dummy: dummy('enemy_dummy') };

/** 折光 as uid 1 at (row, col), on `sid` (its default skill when omitted). */
function field({ id = NORMAL, sid = null, row = 10, col = 5, seed = 3 } = {}) {
  const entry = { uid: 1, chessId: id, row, col };
  if (sid) entry.skillIndex = skillIndex(id, sid);
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 600, autoFinish: false, seed,
    flags: { dpPerSec: 0, dpMax: 999 },
    hooks: ['damaged', 'skillStart', 'skillEnd', 'deploy'], captureNoisy: true,
    units: [entry],
  });
  h.step();
  return { h, u: h.unit(1) };
}
const hits = (h, u) => h.hooksOf('damaged').filter((c) => c.source === u);
const arts = (h, u) => hits(h, u).filter((c) => c.type === 'arts');
const elements = (h, u) => hits(h, u).filter((c) => c.type === 'element');
const elemental = (h, u) => hits(h, u).filter((c) => c.type === 'elemental');
function done(h) {
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
}
/** Put an enemy into its 凋亡 burst (the engine lock damage.js resolveBurst installs). */
const burst = (b, e, s = 15) => b.addBuff(e, { key: 'apoptosisBurst', duration: s, visible: true, flags: { burstLock: true } });

test('折光 both forms: its own kit (both skills authored), 本源术师 body, the talent and the PRF-X 凡石 module of the record', () => {
  for (const id of [NORMAL, ELITE]) {
    const { h, u } = field({ id });
    const rec = REC[id];
    assert.deepEqual([u.def.charId, u.def.baseId], ['char_499_kaitou', NORMAL], id);
    assert.deepEqual([!!u.kit.generic, u.kit.skillSource], [false, 'skills'], `${id}: the operator kit`);
    assert.deepEqual(Object.keys(u.kit.skills).sort(), [S1, S2].sort(), `${id}: both skills authored`);
    assert.deepEqual([u.skill.id, rec.skill.skillId], [S2, S2], `${id}: S2 is the record's default`);
    assert.deepEqual([u.base.maxHp, u.base.atk, u.base.def, u.base.res], [rec.stats.maxHp, rec.stats.atk, rec.stats.def, rec.stats.res], `${id}: stats`);
    assert.deepEqual([u.base.bat, u.s.blockCnt, u.profile.canHitFly, u.profile.attack], [rec.stats.bat, 1, true, 'ranged'], `${id}: 本源术师`);
    assert.deepEqual(u.liveRangeGrid, rec.rangeGrid, `${id}: 3-1`);
    assert.deepEqual(u.def.raw.talents[0].bb, rec.talents[0].bb, `${id}: 预先告知`);
    // the elite carries PRF-X 凡石 at equipLevel 1: 对处于元素爆发期间的敌人伤害提升至110%
    assert.deepEqual([rec.module.active, rec.module.level], [id === ELITE, id === ELITE ? 1 : 0], `${id}: module`);
    assert.deepEqual(rec.trait.bb, id === ELITE ? { damage_scale: 1.1 } : {}, `${id}: the module trait blackboard`);
    done(h);
  }
  // the numbers of the record (zh_CN at the row's status): E1 Lv60 496 ATK / talent +13 %, E2 Lv55 609 ATK / +21 %
  assert.deepEqual([REC[NORMAL].talents[0].bb.atk, REC[ELITE].talents[0].bb.atk], [0.13, 0.21]);
  assert.deepEqual([REC[NORMAL].stats.atk, REC[ELITE].stats.atk], [496, 609]);
});

test('S1 镭射穿凿 (MANUAL, 20 s): ATK +60 %, the hit is arts, it attaches 10 % of the HP damage as 凋亡损伤, and an enemy in its 凋亡 burst takes +30 % ATK 元素伤害', () => {
  const bb = skillOf(NORMAL, S1).bb;
  {
    const { h, u } = field({ sid: S1 });
    assert.deepEqual([u.skill.id, u.skill.spCost, u.skill.initSp], [S1, skillOf(NORMAL, S1).spCost, skillOf(NORMAL, S1).initSp]);
    u.skill.gainSp(999);
    const e = h.spawn('enemy_dummy', { pos: [10, 6] });
    assert.ok(h.runUntil(() => u.skill.active, 3), 'cast with an enemy in range (the data trigger)');
    approx(u.s.atk, u.base.atk * (1 + bb.atk), 'ATK +60 %');
    const n0 = arts(h, u).length;
    assert.ok(h.runUntil(() => arts(h, u).length > n0, 5), 'an attack lands');
    const atk = u.s.atk;
    const first = arts(h, u)[n0];
    approx(first.amount, atk, 'the arts hit is 100 % ATK (the skill is a stat buff, not an attack scale)');
    assert.equal(first.type, 'arts');
    const ep = elements(h, u).filter((c) => c.target === e);
    assert.equal(ep.length, 1, 'one 凋亡损伤 fill per hit');
    approx(ep[0].amount, first.amount * bb['attack@ep_damage_ratio'], '10 % of the HP damage dealt');
    assert.equal(ep[0].dmg.element, 'apoptosis');
    assert.equal(elemental(h, u).length, 0, 'no 元素伤害 on a target outside its burst');
    assert.equal(u.findBuff('talent:kaitou:preempt'), null, 'the talent is off without a bursting enemy');
    done(h);
  }
  {
    // the burst case: the extra 元素伤害 of attack@extra_ep_damage_scale × ATK
    const { h, u } = field({ sid: S1 });
    u.skill.gainSp(999);
    const e = h.spawn('enemy_dummy', { pos: [10, 6] });
    burst(h.b, e);
    assert.ok(h.runUntil(() => u.skill.active, 3), 'cast');
    const n0 = elemental(h, u).length;
    assert.ok(h.runUntil(() => elemental(h, u).length > n0, 5), 'the 元素伤害 of the burst target');
    const extra = elemental(h, u)[n0];
    assert.equal(extra.target, e);
    approx(extra.amount, u.s.atk * bb['attack@extra_ep_damage_scale'], '+30 % ATK 元素伤害');
    // 预先告知 holds ATK +13 % while that enemy is in its burst
    assert.ok(u.findBuff('talent:kaitou:preempt'), 'the talent is on');
    approx(u.s.atk, u.base.atk * (1 + bb.atk + 0.13), 'the talent stacks with the skill');
    done(h);
  }
});

test('S2 热处理变色 (MANUAL, 30 s): ASPD +55, one extra attack target, and +50 % ATK 元素伤害 on a target in its 凋亡 burst', () => {
  const bb = skillOf(NORMAL, S2).bb;
  const { h, u } = field();   // the record's default skill
  assert.equal(u.skill.id, S2);
  u.skill.gainSp(999);
  const a = h.spawn('enemy_dummy', { pos: [10, 6] });
  const b = h.spawn('enemy_dummy', { pos: [10, 7] });
  burst(h.b, b);
  assert.ok(h.runUntil(() => u.skill.active, 3), 'cast');
  approx(u.s.aspd, u.base.aspd + bb.attack_speed, 'ASPD +55');
  const n0 = arts(h, u).length;
  assert.ok(h.runUntil(() => arts(h, u).length >= n0 + 2, 5), 'two targets per attack');
  const id = arts(h, u)[n0].dmg.attackId;
  const volley = arts(h, u).slice(n0).filter((c) => c.dmg.attackId === id);
  assert.deepEqual(volley.map((c) => c.target).sort((x, y) => x.id - y.id), [a, b].sort((x, y) => x.id - y.id), 'S2 hits both');
  const ex = elemental(h, u).filter((c) => c.target === b);
  assert.ok(ex.length >= 1, 'the burst target takes 元素伤害');
  approx(ex[0].amount, u.s.atk * bb['attack@extra_ep_damage_scale'], '+50 % ATK 元素伤害');
  assert.equal(elemental(h, u).filter((c) => c.target === a).length, 0, 'the other target takes none');
  done(h);
});

test('PRF-X 凡石 (elite): its damage against an enemy in an element burst is ×1.1, and 1.0 against one outside it', () => {
  const dmg = (inBurst) => {
    const { h, u } = field({ id: ELITE });
    assert.equal(u.def.raw.trait.bb.damage_scale, 1.1);
    const e = h.spawn('enemy_dummy', { pos: [10, 6] });
    if (inBurst) burst(h.b, e, 60);
    assert.ok(h.runUntil(() => arts(h, u).some((c) => c.target === e), 6), 'an attack lands');
    const hit = arts(h, u).find((c) => c.target === e);
    assert.equal(hit.dmg.type !== 'element', true, 'the 损伤 gauge fill is not scaled by the module');
    done(h);
    return { amount: hit.amount, atk: u.s.atk };
  };
  const plain = dmg(false), burning = dmg(true);
  approx(plain.amount, plain.atk, 'no burst ⇒ no bonus');
  approx(burning.amount, burning.atk * 1.1, 'in burst ⇒ ×1.1');
});
