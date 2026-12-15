// test/content/op_veen.test.js — the operator kit of 维伊 (char_4226_veen, 6★ 秘术师; kit
// server/sim/content/kits/ops/op-veen.js), fielded the production way through her own shop chess rows (data/chess.json
// through simdata getChess, the way test/content/chess_char_4_71-veen.test.js does it): chess_char_4_71_a (E2 Lv1, skill
// rank 4, no module) and chess_char_4_71_b (E2 Lv60, rank 7) with no module or MSC-Y “军械库” at stage 1 (the module of
// the row's own status) / stage 3 (data/moduleLevels.json, 【特限恢复】: `moduleLevel: 3`).
//
// Route note (the 盟约 content): 维伊 is a SHOP chess now — build-data's legal6 (tools/build-data.mjs 1418–1438) keeps
// every 6★ that has a charShopChessDatas row out of `diy.ownedPool`, so data/backups.json carries no `units[VEEN]` and
// the 自选 route of this file (a DIY slot + its `diy` pick, simdata getDiy) can no longer field her. The floor that
// follows: the 自选 slot's status picked the form (tier 5 → module stage 1, tier 6 → stage 3, and the slot's 特质-free
// bonds); the shop row has ONE status (E2 Lv60, rank 7, module stage 1) plus the row's own bonds / 特质, and stage 3 is
// asked for explicitly. Every number below is read back from the row / data/moduleLevels.json; the skill numbers are the
// same data at skill rank 4 / 7. The fidelity checklist of kits/README.md, item by item.
// Run: node --test test/content/op_veen.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { KITTED_CHARS, OPERATOR_KITS, KITS } from '../../server/sim/content/kits/index.js';
import { diyPool } from '../../shared/diy.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), 'utf8'));
const CHESS = load('chess');
const BACKUPS = load('backups');
const MODLEVELS = load('moduleLevels');
const VEEN = 'char_4226_veen';
const A = 'chess_char_4_71_a', B = 'chess_char_4_71_b';   // the shop rows: normal / elite
const MSCY = 'uniequip_002_veen';
const S1 = 'skchr_veen_1', S2 = 'skchr_veen_2', S3 = 'skchr_veen_3';
const rec = (id) => CHESS[id];
/** The shop row of a form: `_a` normal (E2 Lv1 rank 4, no module) / `_b` elite (E2 Lv60 rank 7). */
const rowOf = (elite) => rec(elite ? B : A);
const skillOf = (elite, id) => rowOf(elite).skills.find((s) => s.skillId === id);
/** The elite row's module at stage 1 (the data of the row's own status) or 3 (data/moduleLevels.json). */
const modOf = (elite, mod, lv = 1) => {
  if (!elite || !mod) return null;
  const m = (rowOf(true).modules ?? []).find((x) => x.uniEquipId === mod);
  if (!m || lv === 1) return m;
  const up = MODLEVELS[mod];
  return up ? { ...m, attr: up.attr, talentChanges: up.talentChanges } : m;
};
/** The row's talents / trait / stats without the module (build-data writes the elite row's `*Base` fields). */
const talentsOf = (elite) => rowOf(elite).talentsBase ?? rowOf(elite).talents;
const statsOf = (elite) => rowOf(elite).statsBase ?? rowOf(elite).stats;
const talentOf = (elite, mod, lv, i) => {
  const m = modOf(elite, mod, lv);
  return m?.talentChanges.find((t) => t.talentIndex === i)?.bb ?? talentsOf(elite).find((t) => t.index === i).bb;
};
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const dummy = (key, o = {}) => enemyRec({ key, hp: 1e9, speed: 0, mass: 0, ...o });
const ENEMIES = { enemy_dummy: dummy('enemy_dummy'), enemy_fly: dummy('enemy_fly', { motion: 'FLY' }) };
const ALL_MODS = [null, MSCY];
/** Every form she can be fielded in: [elite, module, module stage]. */
const FORMS_ALL = [
  { elite: false }, { elite: true },
  ...[1, 3].flatMap((lv) => ALL_MODS.filter(Boolean).map((mod) => ({ elite: true, mod, modLv: lv }))),
];
const label = ({ elite, mod, modLv = 1 }) => `${elite ? 'elite' : 'normal'} ${mod ? `MSC-Y@${modLv}` : 'no module'}`;

function field({ elite = false, mod = null, modLv = 1, skill = 0, row = 10, col = 5, others = [], seed = 5 } = {}) {
  const unit = { uid: 1, chessId: elite ? B : A, skillIndex: skill, row, col };
  if (elite) {
    unit.moduleId = mod ?? 'none';
    if (mod && modLv === 3) unit.moduleLevel = 3;
  }
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 900, autoFinish: false, seed,
    flags: { dpPerSec: 0 }, hooks: ['damaged', 'skillStart', 'skillEnd', 'attack', 'ammoUsed'], captureNoisy: true,
    units: [unit, ...others],
  });
  h.step();
  return { h, u: h.unit(1) };
}
const atkHits = (h, u) => h.hooksOf('damaged').filter((c) => c.source === u && c.dmg?.isAttack);
const warTicks = (h, u, e) => h.hooksOf('damaged').filter((c) => c.source === u && c.target === e && (c.dmg?.tags || []).includes('veenWar'));
const stored = (u) => ({ s: u.trait.veen?.s ?? 0, t: u.trait.veen?.t ?? 0 });
function done(h) {
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
}
/** Run until she holds `t` 转置能量 and `s` stored energies (no enemy on the field). */
function storeUp(h, u, t, s) {
  assert.ok(h.runUntil(() => stored(u).t === t && stored(u).s === s, 60), `stores up to ${t}/${s}`);
}

test('维伊 in every form of her shop row: her operator kit (all three skills authored), the stats of the row + MSC-Y attributes, 3-14 range, ranged arts every 3 s that hits air units, targetable by ground enemies, 【乌萨斯】/【秘术】 bonds and her 特质, no summons', () => {
  assert.equal(OPERATOR_KITS[VEEN], KITS[VEEN]);
  for (const f of FORMS_ALL) {
    const { elite, mod, modLv } = f;
    for (const skill of [0, 1, 2]) {
      const { h, u } = field({ elite, mod, modLv, skill });
      const row = rowOf(elite), m = modOf(elite, mod, modLv ?? 1), base = statsOf(elite);
      assert.deepEqual([u.def.charId, u.def.id, u.skill.id, !!u.kit.generic, u.kit.skillSource], [VEEN, elite ? B : A, row.skills[skill].skillId, false, 'skills'], label(f));
      assert.deepEqual([u.base.maxHp, u.base.atk, u.base.def], [base.maxHp + (m?.attr.maxHp ?? 0), base.atk + (m?.attr.atk ?? 0), base.def + (m?.attr.def ?? 0)], `${label(f)}: stats`);
      assert.deepEqual([u.s.blockCnt, u.profile.attack, u.profile.dmgType, u.profile.canHitFly, u.base.bat, u.base.cost], [1, 'ranged', 'arts', true, 3, 24], `${label(f)}: 秘术师`);
      assert.deepEqual(u.liveRangeGrid, row.rangeGrid, `${label(f)}: 3-14`);
      assert.deepEqual([u.def.bonds, u.def.raw.garrisonIds], [['ursusShip', 'arcaneShip'], [elite ? 'garrison_306_b' : 'garrison_306_a']], `${label(f)}: bonds / 特质`);
      assert.ok(!u.s.flags.liftoff && !u.s.camou && !u.s.flags.stealth, `${label(f)}: ground enemies target her`);
      assert.deepEqual(u.def.raw.tokens, [], `${label(f)}: no summons`);
      done(h);
    }
  }
  assert.deepEqual([rec(A).stats.atk, statsOf(true).atk, rowOf(true).trait.bb], [1142, 1320, { times: 9, merge_cnt: 3 }]);
  assert.deepEqual([modOf(true, MSCY, 1).attr, modOf(true, MSCY, 3).attr], [{ maxHp: 80, atk: 85 }, { maxHp: 190, atk: 120 }]);
});

test('a shop chess: 维伊 has no 自选 pick any more (her charShopChessDatas row keeps her out of diy.ownedPool), and the kit she fields with is still registered', () => {
  const data = { chess: CHESS, backups: BACKUPS };
  assert.ok(KITTED_CHARS.includes(VEEN));
  for (const t of [5, 6]) assert.ok(!diyPool(t, { data, kitted: KITTED_CHARS }).includes(VEEN), `tier ${t}`);
  assert.equal(BACKUPS.units[VEEN], undefined, 'build-data legal6: a shop chess carries no 自选 form');
  assert.deepEqual([rec(A).charId, rec(B).charId, rec(B).baseId], [VEEN, VEEN, A]);
});

test('trait + T1: with no target her attack check stores one energy (an attack action: the interval restarts — PRTS 分支特性信息), 3 merge into a 转置能量, at most 3 of those (then she stops); ATK +12 % while she holds one, ASPD +15 while she holds none; MSC-Y: ASPD +30 while she holds any energy', () => {
  for (const f of FORMS_ALL) {
    const { elite, mod, modLv } = f;
    const t0 = talentOf(elite, mod, modLv, 0);
    assert.deepEqual(t0, { atk: 0.12, attack_speed: 15 }, label(f));
    const msc = elite && mod === MSCY ? 30 : 0;
    const { h, u } = field({ elite, mod, modLv, skill: 0 });
    u.skill.sp = 0;
    assert.deepEqual(stored(u), { s: 1, t: 0 }, `${label(f)}: her first attack check (at deployment) stores at once`);
    approx(u.s.aspd, 100 + 15 + msc, `${label(f)}: no 转置能量: ASPD +15 (MSC-Y +30 while holding)`);
    approx(u.s.atk, u.base.atk, `${label(f)}: no ATK bonus`);
    const t1 = h.b.time;
    h.runUntil(() => stored(u).s === 2, 10);
    approx(h.b.time - t1, 3 * 100 / 115, `${label(f)}: the next one an attack interval later (set at the store, before MSC-Y)`, 0.03);
    const t2 = h.b.time;
    h.runUntil(() => stored(u).t === 1, 10);
    approx(h.b.time - t2, 3 * 100 / (115 + msc), `${label(f)}: then at the interval of ASPD ${115 + msc}`, 0.03);
    storeUp(h, u, 1, 0);
    approx(u.s.aspd, 100 + msc, `${label(f)}: a 转置能量: the ASPD +15 goes`);
    approx(u.s.atk, u.base.atk * 1.12, `${label(f)}: ATK +12 %`);
    storeUp(h, u, 3, 0);
    h.run(30);
    assert.deepEqual(stored(u), { s: 0, t: 3 }, `${label(f)}: no more storing at 3 转置能量`);
    done(h);
  }
});

test('the volley: 转置能量 first (300 % ATK each), the main attack (100 %), then the stored energies (100 %) — one target, all landing together, each with the ATK it left with (+12 % while a 转置能量 was held)', () => {
  for (const elite of [false, true]) {
    const { h, u } = field({ elite, skill: 1 });
    u.skill.sp = 0;
    storeUp(h, u, 1, 2);
    const atk = u.s.atk;
    approx(atk, u.base.atk * 1.12, `${elite ? 'elite' : 'normal'}: holding a 转置能量`);
    const e = h.spawn('enemy_fly', { pos: [10, 7] });
    const a0 = atkHits(h, u).length;
    h.runUntil(() => atkHits(h, u).length > a0, 4);
    h.step();
    const hits = atkHits(h, u).slice(a0);
    assert.deepEqual(hits.map((c) => Math.round(c.amount / atk * 100) / 100), [3, 1, 1, 1], `${elite ? 'elite' : 'normal'}: 300 % + 100 % + 2 × 100 % at the cached ATK`);
    assert.ok(hits.every((c) => c.target === e && c.t === hits[0].t && c.dmg.attackId === hits[0].dmg.attackId && c.type === 'arts'), `${elite ? 'elite' : 'normal'}: one attack, one target (a flyer), together`);
    assert.deepEqual(stored(u), { s: 0, t: 0 }, `${elite ? 'elite' : 'normal'}: spent`);
    h.run(0.2);
    approx(u.s.atk, u.base.atk, `${elite ? 'elite' : 'normal'}: the ATK bonus gone after the volley`);
    done(h);
  }
});

test('T2 战争技艺: each hit adds a stack (a 转置能量 3) of 90 arts / s for 5 s, at most 3 (MSC-Y stage 3: 120 / s, at most 4); she never targets a marked enemy — with only marked ones in range she stores energy', () => {
  for (const f of [{ elite: false }, { elite: true, mod: MSCY, modLv: 1 }, { elite: true, mod: MSCY, modLv: 3 }]) {
    const { elite, mod, modLv } = f;
    const t1 = talentOf(elite, mod, modLv, 1);
    const s3m = elite && mod === MSCY && modLv === 3;
    assert.deepEqual(t1, s3m ? { 'attack@duration': 5, 'attack@value': 120, 'attack@max_stack_cnt': 4 } : { 'attack@duration': 5, 'attack@value': 90, 'attack@max_stack_cnt': 3 }, label(f));
    const { h, u } = field({ elite, mod, modLv, skill: 0 });
    u.skill.sp = 0;
    h.run(3.1);
    u.trait.veen = null;   // (start the check with nothing stored)
    const a = h.spawn('enemy_dummy', { pos: [10, 7] });
    h.runUntil(() => atkHits(h, u).length > 0, 4);
    h.step();
    const war = a.findBuff(`veen:war:${u.id}`);
    assert.ok(war && war.stacks === 1, `${label(f)}: 1 stack`);
    h.run(1.02);
    const ticks = warTicks(h, u, a);
    assert.equal(ticks.length, 1, `${label(f)}: a tick per second`);
    approx(ticks[0].amount, t1['attack@value'], `${label(f)}: ${t1['attack@value']} arts`);
    // marked: not targeted — she stores instead while it is her only enemy in range
    const n0 = atkHits(h, u).length;
    h.run(2.9);
    assert.equal(atkHits(h, u).length, n0, `${label(f)}: no attack on a marked enemy`);
    assert.ok(stored(u).s >= 1, `${label(f)}: her next attack check stored an energy instead`);
    // another enemy: targeted at once; the mark lapses 5 s after the last stack
    const b = h.spawn('enemy_dummy', { pos: [9, 7] });
    h.runUntil(() => atkHits(h, u).length > n0, 4);
    assert.ok(atkHits(h, u).slice(n0).every((c) => c.target === b), `${label(f)}: the unmarked one`);
    assert.ok(h.runUntil(() => !a.findBuff(`veen:war:${u.id}`), 6), `${label(f)}: 5 s`);
    assert.equal(warTicks(h, u, a).length, 5, `${label(f)}: 5 ticks`);
    done(h);
  }
  // a 转置能量 gives 3 stacks; the cap
  for (const [mod, modLv, cap] of [[null, 1, 3], [MSCY, 3, 4]]) {
    const { h, u } = field({ elite: true, mod, modLv, skill: 0 });
    u.skill.sp = 0;
    storeUp(h, u, 2, 0);
    const e = h.spawn('enemy_dummy', { pos: [10, 7] });
    h.runUntil(() => atkHits(h, u).length >= 3, 4);
    h.step();
    assert.equal(e.findBuff(`veen:war:${u.id}`).stacks, cap, `${mod ?? 'none'}: 2 × 3 + 1 stacks capped at ${cap}`);
    h.run(1.02);
    approx(warTicks(h, u, e)[0].amount, talentOf(true, mod, modLv, 1)['attack@value'] * cap, `${cap} stacks`);
    done(h);
  }
});

test('S1 “自呼号生发” (AUTO): ASPD +60 / +75 for 18 s, cast as soon as its SP is full (31 / 29 from 7 / 9) — no enemy needed', () => {
  for (const elite of [false, true]) {
    const sk = skillOf(elite, S1);
    const { h, u } = field({ elite, skill: 0 });
    assert.deepEqual([u.skill.rule, u.skill.spCost, sk.initSp, sk.duration, sk.bb.attack_speed], ['SP_FULL', elite ? 29 : 31, elite ? 9 : 7, 18, elite ? 75 : 60], elite ? 'elite' : 'normal');
    h.run(sk.spCost - sk.initSp - 0.5);
    assert.equal(u.skill.activations, 0);
    assert.ok(h.runUntil(() => u.skill.active, 1), `${elite ? 'elite' : 'normal'}: at full SP, no enemy`);
    const base = u.s.aspd - sk.bb.attack_speed;
    assert.ok(base === 115 || base === 100, `${elite ? 'elite' : 'normal'}: +${sk.bb.attack_speed} on top of ${base}`);
    approx(u.skill.timeLeft, 18, `${elite ? 'elite' : 'normal'}: 18 s`, 0.01);
    done(h);
  }
});

test('S2 “以鲜血洗去” (MANUAL, data DEFAULT): 28 s, attack interval 3.0 − 0.5 s; each released shot +9 % / +11 % ATK and +6 / +7 ASPD (a 转置能量 3 stacks), at most 8 / 9 — later shots of a volley carry the stacks of the earlier ones', () => {
  for (const elite of [false, true]) {
    const sk = skillOf(elite, S2);
    const b = sk.bb;
    const per = b['attack@veen_s_2_buff[stack].atk'], perAs = b['attack@veen_s_2_buff[stack].attack_speed'], max = b['attack@veen_s_2_buff[stack].max_stack_cnt'];
    assert.deepEqual([sk.duration, b.base_attack_time, per, perAs, max], [28, -0.5, elite ? 0.11 : 0.09, elite ? 7 : 6, elite ? 9 : 8], elite ? 'elite' : 'normal');
    const { h, u } = field({ elite, skill: 1 });
    assert.equal(u.skill.rule, 'DEFAULT');
    u.skill.sp = 0;
    storeUp(h, u, 1, 1);
    const base = u.base.atk;
    u.skill.gainSp(999);
    const e = h.spawn('enemy_dummy', { pos: [10, 7] });
    assert.ok(h.runUntil(() => u.skill.active, 4), `${elite ? 'elite' : 'normal'}: cast as she attacks`);
    h.step(2);
    approx(u.s.interval, 2.5 * 100 / u.s.aspd, `${elite ? 'elite' : 'normal'}: base interval 2.5 s`);
    const hits = atkHits(h, u);
    h.runUntil(() => atkHits(h, u).length >= 3, 4);
    const v = atkHits(h, u).slice(0, 3);
    // 转置能量 (0 stacks, +12 %), main (3 stacks), stored (4 stacks) — every one +12 % (a 转置能量 was held)
    approx(v[0].amount, base * (1 + 0.12) * 3, `${elite ? 'elite' : 'normal'}: 转置能量 before any stack`);
    approx(v[1].amount, base * (1 + 0.12 + 3 * per), `${elite ? 'elite' : 'normal'}: the main shot after 3`);
    approx(v[2].amount, base * (1 + 0.12 + 4 * per), `${elite ? 'elite' : 'normal'}: the stored one after 4`);
    assert.ok(hits.length <= 3);
    approx(u.s.aspd, 100 + 15 + 5 * perAs, `${elite ? 'elite' : 'normal'}: 5 stacks of ASPD (and T1's +15 again)`);
    h.run(25);
    assert.equal(u.findBuff('veen:s2stack').mods.atkPct, per * max, `${elite ? 'elite' : 'normal'}: at most ${max}`);
    h.runUntil(() => !u.skill.active, 10);
    assert.equal(u.findBuff('veen:s2stack'), null, `${elite ? 'elite' : 'normal'}: gone with the skill`);
    void e;
    done(h);
  }
});

test('S3 “用赤铁铭记” (MANUAL, data DEFAULT): 18 / 21 bullets, ASPD +110 / +140; an attack spends 1 bullet per stored energy and 3 per 转置能量 (none without), its stored shots deal nothing and its main hit bounces that many times — every 0.5 s within 1.7 tiles, a new enemy first — for 130 % / 140 % of the cached ATK, each with a 战争技艺 stack', () => {
  for (const elite of [false, true]) {
    const sk = skillOf(elite, S3);
    const b = sk.bb;
    assert.deepEqual([b['attack@trigger_time'], b.attack_speed, b['attack@bounce_atk_scale'], b['attack@base_atk_scale']], [elite ? 21 : 18, elite ? 140 : 110, elite ? 1.4 : 1.3, 1], elite ? 'elite' : 'normal');
    const { h, u } = field({ elite, skill: 2 });
    assert.equal(u.skill.rule, 'DEFAULT');
    u.skill.sp = 0;
    storeUp(h, u, 1, 1);
    const atk = u.s.atk;
    u.skill.gainSp(999);
    const e = h.spawn('enemy_dummy', { pos: [10, 7] });
    const near = h.spawn('enemy_fly', { pos: [10, 8.2] });
    const far = h.spawn('enemy_dummy', { pos: [10, 12] });   // out of her range and 3.8 from the target
    assert.ok(h.runUntil(() => u.skill.active, 4), `${elite ? 'elite' : 'normal'}: cast as she attacks`);
    assert.deepEqual([u.skill.kind, u.skill.ammoMax], ['ammo', b['attack@trigger_time']], `${elite ? 'elite' : 'normal'}: ammo`);
    approx(u.s.aspd, 100 + b.attack_speed + 15, `${elite ? 'elite' : 'normal'}: ASPD (+ T1's 15: the volley spent the 转置能量)`, 1e-9);
    h.run(2.2);
    // the first attack: 1 + 3 = 4 bullets, the main hit then 4 bounces (e ↔ near: a new enemy first, then back)
    assert.equal(u.skill.ammoLeft, b['attack@trigger_time'] - 4, `${elite ? 'elite' : 'normal'}: 4 bullets`);
    assert.equal(h.hooksOf('ammoUsed').filter((c) => c.unit === u).length, 4);
    const hits = atkHits(h, u);
    const id = hits[0].dmg.attackId;
    const of = hits.filter((c) => c.dmg.attackId === id);
    assert.equal(of.length, 5, `${elite ? 'elite' : 'normal'}: main + 4 bounces, no stored-shot damage`);
    approx(of[0].amount, atk * b['attack@base_atk_scale'], `${elite ? 'elite' : 'normal'}: the main hit`);
    assert.deepEqual(of.map((c) => c.target.id), [e.id, near.id, e.id, near.id, e.id], `${elite ? 'elite' : 'normal'}: a new enemy first, then between them`);
    for (const c of of.slice(1)) approx(c.amount, atk * b['attack@bounce_atk_scale'], `${elite ? 'elite' : 'normal'}: bounce at the cached ATK`);
    for (let i = 2; i < of.length; i++) approx(of[i].t - of[i - 1].t, 0.5, `${elite ? 'elite' : 'normal'}: 0.5 s apart`, 0.08);
    assert.ok(!of.some((c) => c.target === far), `${elite ? 'elite' : 'normal'}: 1.7 tiles at most`);
    assert.equal(near.findBuff(`veen:war:${u.id}`).stacks, 2, `${elite ? 'elite' : 'normal'}: a 战争技艺 stack per bounce`);
    // attacks without stored energy spend nothing; the skill ends when the bullets run out
    const left = u.skill.ammoLeft;
    h.run(1.5);
    assert.ok(u.skill.ammoLeft <= left);
    h.runUntil(() => !u.skill.active, 300);
    assert.equal(u.skill.ammoLeft, 0, `${elite ? 'elite' : 'normal'}: ended out of bullets`);
    assert.equal(h.hooksOf('skillEnd').filter((c) => c.unit === u)[0].reason, 'ammo');
    done(h);
  }
});
