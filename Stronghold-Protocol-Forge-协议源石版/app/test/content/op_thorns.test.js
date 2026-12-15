// test/content/op_thorns.test.js — the operator kit of 棘刺 (char_293_thorns, 6★ 领主; kit
// server/sim/content/kits/ops/op-thorns.js), fielded the production way through his own shop chess rows (data/chess.json
// through simdata getChess, the way test/content/chess_char_5_61-*.test.js does it): chess_char_5_61_a (E2 Lv1, skill
// rank 4, no module) and chess_char_5_61_b (E2 Lv60, rank 7, equipLevel 3) with no module, LOR-X “盐与沙” or LOR-Δ “沙蚀”.
//
// Route note (the shop chess content; 棘刺's row predates the 盟约 batch): 棘刺 is a SHOP chess — build-data's legal6
// (tools/build-data.mjs 1418–1438) keeps every 6★ that has a charShopChessDatas row out of `diy.ownedPool`, so
// data/backups.json carries no `units[THORNS]` and the 自选 route of this file (a DIY slot + its `diy` pick, simdata
// getDiy) can no longer field him. The floor that follows: the 自选 slot's status picked the form (tier 5 → module stage 1,
// tier 6 → stage 3, the slot's 特质-free bonds); the shop row has ONE status (E2 Lv60, rank 7, equipLevel 3, so LOR-X and
// LOR-Δ already carry their stage-3 talent changes — the stage-1 readings 140 / one layer of LOR-X are not part of it) plus
// the row's own bonds / 特质. Every number below is read back from that row; the fidelity checklist of kits/README.md.
// Run: node --test test/content/op_thorns.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { KITTED_CHARS, OPERATOR_KITS, KITS } from '../../server/sim/content/kits/index.js';
import { diyPool } from '../../shared/diy.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), 'utf8'));
const CHESS = load('chess');
const BACKUPS = load('backups');
const THORNS = 'char_293_thorns';
const A = 'chess_char_5_61_a', B = 'chess_char_5_61_b';   // the shop rows: normal / elite
const LORX = 'uniequip_002_thorns', LORD = 'uniequip_003_thorns';
const S1 = 'skcom_atk_up[3]', S2 = 'skchr_thorns_2', S3 = 'skchr_thorns_3';
const rec = (id) => CHESS[id];
/** The shop row of a form: `_a` normal (E2 Lv1 rank 4, no module) / `_b` elite (E2 Lv60 rank 7). */
const rowOf = (elite) => rec(elite ? B : A);
const skillOf = (elite, id) => rowOf(elite).skills.find((s) => s.skillId === id);
/** The elite row's module (its status is equipLevel 3, so the row's module data IS the stage-3 one). */
const modOf = (elite, mod) => (elite && mod ? (rowOf(true).modules ?? []).find((m) => m.uniEquipId === mod) : null);
/** The row's talents / stats without the module (build-data writes the elite row's `*Base` fields). */
const talentsOf = (elite) => rowOf(elite).talentsBase ?? rowOf(elite).talents;
const statsOf = (elite) => rowOf(elite).statsBase ?? rowOf(elite).stats;
/** Talent 0's blackboard of a form with its module (the module talent change merged over the base). */
const t0Of = (elite, mod) => {
  const base = talentsOf(elite).find((t) => t.index === 0).bb;
  const ch = modOf(elite, mod)?.talentChanges.find((t) => t.talentIndex === 0) ?? null;
  return { ...base, ...(ch?.bb ?? {}) };
};
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const dummy = (key, o = {}) => enemyRec({ key, hp: 1e9, speed: 0, mass: 0, ...o });
const ENEMIES = {
  enemy_dummy: dummy('enemy_dummy'),
  enemy_fly: dummy('enemy_fly', { motion: 'FLY' }),
  enemy_ranged: dummy('enemy_ranged', { applyWay: 'RANGED' }),
  enemy_both: dummy('enemy_both', { applyWay: 'ALL' }),
  // a stationary ranged attacker: 100 ATK every second on whoever stands within 2.5
  enemy_shooter: dummy('enemy_shooter', { atk: 100, range: 2.5, bat: 1 }),
};
/** Every form he can be fielded in: [elite, module]. */
const FORMS_ALL = [{ elite: false }, { elite: true }, { elite: true, mod: LORX }, { elite: true, mod: LORD }];
const label = ({ elite, mod }) => `${elite ? 'elite' : 'normal'} ${mod ? (mod === LORX ? 'LOR-X' : 'LOR-Δ') : 'no module'}`;

/** A battle with 棘刺 as uid 1 at (row, col) facing RIGHT. */
function field({ elite = false, mod = null, skill = 0, row = 10, col = 5, seed = 5, others = [] } = {}) {
  const unit = { uid: 1, chessId: elite ? B : A, skillIndex: skill, row, col };
  if (elite) unit.moduleId = mod ?? 'none';
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 600, autoFinish: false, seed,
    flags: { dpPerSec: 0, dpMax: 999 }, hooks: ['damaged', 'skillStart', 'skillEnd', 'attack'], captureNoisy: true,
    units: [unit, ...others],
  });
  h.step();
  return { h, u: h.unit(1) };
}
const from = (h, u, pred = () => true) => h.hooksOf('damaged').filter((c) => c.source === u && pred(c));
const tagged = (c, t) => (c.dmg?.tags || []).includes(t);
function done(h) {
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
}

test('棘刺 in every form of his shop row: his operator kit (all three skills authored), the stats of the row + module attributes, 3-12, blocks 2, a 领主 hitting air, physical, 【伊比利亚】/【秘术】 bonds and his 特质, no summons', () => {
  assert.equal(OPERATOR_KITS[THORNS], KITS[THORNS]);
  for (const f of FORMS_ALL) {
    const { elite, mod } = f;
    for (const skill of [0, 1, 2]) {
      const { h, u } = field({ elite, mod, skill });
      const row = rowOf(elite), m = modOf(elite, mod), base = statsOf(elite);
      assert.deepEqual([u.def.charId, u.def.id, u.skill.id, !!u.kit.generic, u.kit.skillSource], [THORNS, elite ? B : A, row.skills[skill].skillId, false, 'skills'], label(f));
      assert.deepEqual([u.base.maxHp, u.base.atk, u.base.def, u.base.aspd], [base.maxHp + (m?.attr.maxHp ?? 0), base.atk + (m?.attr.atk ?? 0), base.def + (m?.attr.def ?? 0), 100 + (m?.attr.aspd ?? 0)], `${label(f)}: stats`);
      assert.deepEqual([u.s.blockCnt, u.profile.sub, u.profile.attack, u.profile.canHitFly, u.profile.dmgType, u.base.bat, u.profile.rangedScale], [2, 'lord', 'ranged', true, 'phys', 1.3, 0.8], `${label(f)}: 领主`);
      assert.deepEqual(u.liveRangeGrid, row.rangeGrid, `${label(f)}: 3-12`);
      assert.deepEqual([row.tokens ?? [], row.displayTokens ?? [], u.def.raw.tokens], [[], [], []], `${label(f)}: no summons`);
      assert.deepEqual([u.def.bonds, u.def.raw.garrisonIds], [['iberiaShip', 'arcaneShip'], [elite ? 'garrison_167_b' : 'garrison_167_a']], `${label(f)}: bonds / 特质`);
      assert.ok(!u.s.flags.liftoff && !u.s.camou && !u.s.flags.stealth, `${label(f)}: ground enemies target him`);
      done(h);
    }
  }
  // the numbers of the rows (zh_CN): E2 Lv1 2063 / 601 / 333, E2 Lv60 2427 / 691 / 379; LOR-X +160 / +39 / +5 → +260 / +55 / +7,
  // LOR-Δ +80 / +60 / +5 → +150 / +75 / +7 (HP / ATK / ASPD), the row's stage-3 data
  assert.deepEqual([rec(A).stats.maxHp, rec(A).stats.atk, statsOf(true).maxHp, statsOf(true).atk], [2063, 601, 2427, 691]);
  assert.deepEqual([modOf(true, LORX).attr, modOf(true, LORD).attr],
    [{ maxHp: 260, atk: 55, aspd: 7 }, { maxHp: 150, atk: 75, aspd: 7 }]);
});

test('a shop chess: 棘刺 has no 自选 pick any more (his charShopChessDatas row keeps him out of diy.ownedPool), and the kit he fields with is still registered', () => {
  const data = { chess: CHESS, backups: BACKUPS };
  assert.ok(KITTED_CHARS.includes(THORNS));
  for (const t of [5, 6]) assert.ok(!diyPool(t, { data, kitted: KITTED_CHARS }).includes(THORNS), `tier ${t}`);
  assert.equal(BACKUPS.units[THORNS], undefined, 'build-data legal6: a shop chess carries no 自选 form');
  assert.deepEqual([rec(A).charId, rec(B).charId, rec(B).baseId], [THORNS, THORNS, A]);
});

test('trait 领主: a ranged attack on an enemy two tiles ahead deals 80 % ATK, one on the tile in front 100 %; he hits a flyer', () => {
  for (const elite of [false, true]) {
    const { h, u } = field({ elite, skill: 0 });
    const lb = elite ? 'elite' : 'normal';
    u.skill.sp = 0; // keep S1 off
    const far = h.spawn('enemy_dummy', { pos: [10, 7] });
    h.runUntil(() => from(h, u, (c) => c.dmg.isAttack && c.target === far).length > 0, 5);
    approx(from(h, u, (c) => c.dmg.isAttack && c.target === far)[0].amount, u.s.atk * 0.8, `${lb}: two tiles ahead`);
    h.b.kill(far, null);
    const near = h.spawn('enemy_dummy', { pos: [10, 6] });
    h.runUntil(() => from(h, u, (c) => c.dmg.isAttack && c.target === near).length > 0, 5);
    approx(from(h, u, (c) => c.dmg.isAttack && c.target === near)[0].amount, u.s.atk, `${lb}: the tile in front`);
    h.b.kill(near, null);
    const fly = h.spawn('enemy_fly', { pos: [11, 6] });
    assert.ok(h.runUntil(() => from(h, u, (c) => c.dmg.isAttack && c.target === fly).length > 0, 5), `${lb}: a flyer`);
    done(h);
  }
});

test('S1 攻击力强化·γ型 (MANUAL, data DEFAULT): ATK +45 % / +60 % for 30 s with an enemy in range', () => {
  for (const elite of [false, true]) {
    const sk = skillOf(elite, S1);
    const { h, u } = field({ elite, skill: 0 });
    const lb = elite ? 'elite' : 'normal';
    assert.deepEqual([u.skill.rule, sk.duration, sk.bb.atk, u.skill.spCost, sk.initSp], ['DEFAULT', 30, elite ? 0.6 : 0.45, elite ? 35 : 37, elite ? 10 : 5], lb);
    u.skill.gainSp(999);
    h.run(2);
    assert.equal(u.skill.activations, 0, `${lb}: no enemy, no cast`);
    h.spawn('enemy_dummy', { pos: [10, 7] });
    assert.ok(h.runUntil(() => u.skill.active, 3), `${lb}: cast`);
    approx(u.s.atk, u.base.atk * (1 + sk.bb.atk), `${lb}: ATK`);
    approx(u.skill.timeLeft, 30, `${lb}: 30 s`, 0.01);
    h.runUntil(() => !u.skill.active, 31);
    approx(u.s.atk, u.base.atk, `${lb}: back`);
    done(h);
  }
});

test('S2 护身尖刺 (MANUAL, 技能范围 3-1, data SKILL_RANGE): no attack, ATK / DEF up; an enemy\'s 普通伤害 sets off up to 4 spikes 0.5 s later on the 3-1 (air too) for 80 % ATK physical, at most every 0.8 / 0.75 s; his range stays 3-12', () => {
  for (const elite of [false, true]) {
    const sk = skillOf(elite, S2);
    const lb = elite ? 'elite' : 'normal';
    const { h, u } = field({ elite, skill: 1 });
    assert.deepEqual([u.skill.rule, sk.rangeId, sk.duration, sk.bb.atk, sk.bb.def, sk.bb.cooldown, sk.bb.max_target],
      ['SKILL_RANGE', '3-1', elite ? 36 : 33, elite ? 0.4 : 0.3, elite ? 0.7 : 0.55, elite ? 0.75 : 0.8, 4], lb);
    u.skill.gainSp(999);
    h.run(1);
    assert.equal(u.skill.activations, 0, `${lb}: nobody on the 3-1`);
    // targets on the 3-1: (9,7) (11,7) (10,8) a flyer at (11,6); one outside it at (10,9)
    const shooter = h.spawn('enemy_shooter', { pos: [10, 7] });
    const a = h.spawn('enemy_dummy', { pos: [9, 7] }), b = h.spawn('enemy_dummy', { pos: [11, 7] });
    const fly = h.spawn('enemy_fly', { pos: [11, 6] }), out = h.spawn('enemy_dummy', { pos: [10, 9] });
    assert.ok(h.runUntil(() => u.skill.active, 2), `${lb}: cast with an enemy on the 3-1`);
    approx(u.s.atk, u.base.atk * (1 + sk.bb.atk), `${lb}: ATK`);
    approx(u.s.def, u.base.def * (1 + sk.bb.def), `${lb}: DEF`);
    assert.deepEqual(u.liveRangeGrid, rowOf(elite).rangeGrid, `${lb}: the card keeps his 3-12`);
    const n0 = from(h, u).length, cast = h.b.time;
    h.run(6);
    assert.equal(from(h, u, (c) => c.dmg.isAttack && c.t >= cast).length, 0, `${lb}: 停止攻击`);
    const hurt = h.hooksOf('damaged').filter((c) => c.target === u && c.source === shooter);
    const spikes = from(h, u, (c) => tagged(c, 'thorns:spike')).filter((c) => from(h, u).indexOf(c) >= n0);
    assert.ok(hurt.length >= 4, `${lb}: ${hurt.length} hits from the shooter`);
    // each shooter hit (1 s apart, cooldown < 1 s) ⇒ one volley of 4 spikes on the four nearest 3-1 enemies, 0.5 s later
    const volleys = new Map();
    for (const c of spikes) volleys.set(c.t, [...(volleys.get(c.t) ?? []), c]);
    assert.ok(volleys.size >= hurt.length - 1, `${lb}: ${volleys.size} volleys for ${hurt.length} hits`);
    for (const [t, v] of volleys) {
      assert.equal(v.length, 4, `${lb}: 4 spikes at ${t}`);
      assert.ok(v.every((c) => c.target !== out), `${lb}: (10,9) is off the 3-1`);
      for (const c of v) { approx(c.amount, u.s.atk * 0.8, `${lb}: 80 % ATK`); assert.deepEqual([c.type, c.dmg.isSkill, !!c.dmg.isAttack], ['phys', true, false]); }
      assert.ok(hurt.some((x) => Math.abs(x.t + 0.5 - t) < 0.05), `${lb}: a hit 0.5 s before ${t}`);
    }
    assert.ok(spikes.some((c) => c.target === fly) && spikes.some((c) => c.target === a) && spikes.some((c) => c.target === b), `${lb}: the flyer and the dummies`);
    done(h);
  }
});

test('S2: the cooldown (0.8 s) holds a second hit back; 持续 / 溅射 / element / 流失 / 无来源 damage and an ally\'s set nothing off; a stunned 棘刺 casts none', () => {
  const { h, u } = field({ skill: 1 });
  const e = h.spawn('enemy_dummy', { pos: [10, 6] });
  u.skill.gainSp(999);
  assert.ok(h.runUntil(() => u.skill.active, 2));
  const spikes = () => from(h, u, (c) => tagged(c, 'thorns:spike')).length;
  const hit = (o) => h.b.dealDamage(e, u, { amount: 1, type: 'phys', ...o });
  hit({ tags: ['dot'] }); hit({ tags: ['periodic'] }); hit({ isSplash: true }); hit({ sourceless: true });
  h.b.dealDamage(e, u, { type: 'element', element: 'burn', amount: 10 });
  h.b.loseHp(u, 1, { source: e });
  h.b.dealDamage(u, u, { amount: 1, type: 'phys' });
  h.run(1);
  assert.equal(spikes(), 0, 'none of those is an enemy\'s 普通伤害');
  hit({});
  h.run(0.3);
  hit({});
  h.run(1);
  assert.equal(spikes(), 1, 'the second hit fell inside the 0.8 s cooldown');
  hit({});
  h.b.applyStatus(u, 'stun', { duration: 1, source: e });
  h.run(0.8);
  assert.equal(spikes(), 1, 'stunned before the spikes landed: none');
  h.run(1);
  hit({});
  h.run(0.6);
  assert.equal(spikes(), 2, 'after the stun: a volley again');
  done(h);
});

test('S3 至高之术 (MANUAL, attack SP, data ACTIVE_RANGE on 3-3): 30 s of range 3-3, ATK +33 % / +40 %, ASPD +14 / +16, no 80 % on ranged attacks; the second use of a deployment doubles both and never ends; a redeploy starts the count again', () => {
  for (const elite of [false, true]) {
    const sk = skillOf(elite, S3);
    const lb = elite ? 'elite' : 'normal';
    const { h, u } = field({ elite, skill: 2 });
    assert.deepEqual([u.skill.rule, sk.rangeId, sk.spType, sk.spCost, sk.duration, sk.bb.atk, sk.bb.attack_speed, sk.bb['thorns_s_3[b].atk'], sk.bb['thorns_s_3[b].attack_speed'], sk.bb['thorns_s_3[b].duration']],
      ['ACTIVE_RANGE', '3-3', 'INCREASE_WHEN_ATTACK', 15, 30, elite ? 0.4 : 0.33, elite ? 16 : 14, elite ? 0.8 : 0.66, elite ? 32 : 28, -1], lb);
    u.skill.gainSp(999);
    const e = h.spawn('enemy_dummy', { pos: [11, 8] });   // on the 3-3, off the 3-12
    assert.ok(h.runUntil(() => u.skill.active, 2), `${lb}: an enemy on the 3-3 casts it`);
    assert.deepEqual(u.liveRangeGrid, sk.rangeGrid, `${lb}: range 3-3`);
    approx(u.s.atk, u.base.atk * (1 + sk.bb.atk), `${lb}: ATK`);
    assert.equal(u.s.aspd, u.base.aspd + sk.bb.attack_speed, `${lb}: ASPD`);
    approx(u.skill.timeLeft, 30, `${lb}: 30 s`, 0.01);
    h.runUntil(() => from(h, u, (c) => c.dmg.isAttack && c.target === e).length > 0, 3);
    approx(from(h, u, (c) => c.dmg.isAttack && c.target === e)[0].amount, u.s.atk, `${lb}: full ATK at range`);
    h.runUntil(() => !u.skill.active, 31);
    assert.deepEqual([u.liveRangeGrid, u.s.aspd], [rowOf(elite).rangeGrid, u.base.aspd], `${lb}: back after 30 s`);
    u.skill.gainSp(999);
    assert.ok(h.runUntil(() => u.skill.active, 4), `${lb}: the second use`);
    approx(u.s.atk, u.base.atk * (1 + sk.bb['thorns_s_3[b].atk']), `${lb}: ATK ×2`);
    assert.equal(u.s.aspd, u.base.aspd + sk.bb['thorns_s_3[b].attack_speed'], `${lb}: ASPD ×2`);
    h.run(120);
    assert.ok(u.skill.active, `${lb}: 持续时间无限`);
    // knocked out and back: the count restarts
    h.b.kill(u, null);
    h.step();
    assert.ok(h.b.redeploy(u) && u.alive && u.deployed, `${lb}: redeployed`);
    u.skill.gainSp(999);
    assert.ok(h.runUntil(() => u.skill.active, 4), `${lb}: cast again`);
    approx(u.s.atk, u.base.atk * (1 + sk.bb.atk), `${lb}: the first-use numbers again`);
    approx(u.skill.timeLeft, 30, `${lb}: 30 s again`, 0.05);
    done(h);
  }
});

test('T1 神经腐蚀: an attack poisons its target — 3 ticks of 140 arts (280 on an enemy that attacks at range: RANGED / ALL), the first a second in, 持续伤害; a new hit refreshes it without a second instance', () => {
  for (const elite of [false, true]) {
    const t0 = t0Of(elite, null), lb = elite ? 'elite' : 'normal';
    assert.deepEqual([t0['damage[normal]'], t0['damage[ranged]'], t0.duration], [140, 280, 3]);
    for (const [key, dmg] of [['enemy_dummy', 140], ['enemy_ranged', 280], ['enemy_both', 280]]) {
      const { h, u } = field({ elite, skill: 0 });
      u.skill.sp = 0;
      const e = h.spawn(key, { pos: [10, 6] });
      h.runUntil(() => from(h, u, (c) => c.dmg.isAttack).length > 0, 3);
      const hitT = h.b.time;
      u.atkCd = 99; // no further attack
      h.run(4);
      const ticks = from(h, u, (c) => tagged(c, 'thorns:poison'));
      assert.equal(ticks.length, 3, `${lb} ${key}: 3 ticks`);
      approx(ticks[0].t - hitT, 1, `${lb} ${key}: the first a second in`, 0.05);
      for (const c of ticks) {
        approx(c.amount, dmg, `${lb} ${key}: ${dmg} arts`);
        assert.deepEqual([c.type, c.dmg.canDodge, tagged(c, 'dot'), c.target], ['arts', false, true, e]);
      }
      done(h);
    }
    // refreshed by every hit: one poison per 棘刺, ticking once a second while he keeps attacking
    const { h, u } = field({ elite, skill: 0 });
    u.skill.sp = 0;
    const e = h.spawn('enemy_dummy', { pos: [10, 6] });
    h.run(10.05);
    assert.equal(e.buffs.filter((b) => b.key === `thorns:poison:${u.id}`).length, 1, `${lb}: one instance`);
    const ticks = from(h, u, (c) => tagged(c, 'thorns:poison'));
    assert.ok(ticks.length >= 8 && ticks.length <= 10, `${lb}: ${ticks.length} ticks in 10 s`);
    assert.ok(ticks.every((c) => Math.abs(c.amount - 140) < 1e-6), `${lb}: the value never changes`);
    done(h);
  }
});

test('T1 + LOR-X stage 3 "可叠加4次": the tick is 150 × the hits so far (≤ 4), 300 on a ranged enemy — the row carries the module at stage 3; a dodged hit poisons nothing', () => {
  const t03 = t0Of(true, LORX);
  assert.deepEqual([t03['damage[normal]'], t03['damage[ranged]'], t03.max_cnt], [150, 300, 4]);
  // the 自选 tier-5 form's stage-1 reading (140, one layer) is not part of the shop row: equipLevel 3 only
  assert.equal(modOf(true, LORX).talentChanges[0].bb.max_cnt, 4);
  {
    const { h, u } = field({ elite: true, mod: LORX, skill: 0 });
    u.skill.sp = 0;
    h.spawn('enemy_dummy', { pos: [10, 6] });
    h.run(12);
    const amounts = from(h, u, (c) => tagged(c, 'thorns:poison')).map((c) => c.amount);
    assert.ok(amounts.length >= 9, `${amounts.length} ticks`);
    assert.equal(Math.max(...amounts), 150 * 4, 'up to 4 layers');
    assert.ok(amounts.every((a) => a % 150 === 0 && a <= 150 * 4), 'multiples of 150');
    // a hit every 1.3 × 100 / 107 s, a tick every second: one layer more per tick until the cap
    assert.deepEqual(amounts.slice(0, 4), [150, 300, 450, 600], 'growing');
    done(h);
  }
  // a dodged attack: no poison
  const { h, u } = field({ skill: 0 });
  u.skill.sp = 0;
  const e = h.spawn('enemy_dummy', { pos: [10, 6] });
  h.b.addBuff(e, { key: 'test:dodge', mods: { dodgePhys: 1 } });
  h.run(5);
  assert.ok(h.hooksOf('attack').some((c) => c.attacker === u), 'he attacked');
  assert.equal(e.findBuff(`thorns:poison:${u.id}`), null, 'nothing hit, nothing poisoned');
  done(h);
});

test('LOR-X “盐与沙”: every attack hit adds 10 % ATK arts (附加伤害); none without it', () => {
  for (const f of FORMS_ALL) {
    const { elite, mod } = f;
    const { h, u } = field({ elite, mod, skill: 0 });
    u.skill.sp = 0;
    h.spawn('enemy_dummy', { pos: [10, 6] });
    h.run(4);
    const atks = from(h, u, (c) => c.dmg.isAttack), adds = from(h, u, (c) => tagged(c, 'thorns:lorx'));
    const on = elite && mod === LORX;
    assert.equal(adds.length, on ? atks.length : 0, `${label(f)}: ${adds.length} additions for ${atks.length} hits`);
    if (on) {
      assert.deepEqual(u.def.raw.trait.bb, { atk_scale: 0.8, atk_scale_m: 0.1 }, label(f));
      for (const c of adds) { approx(c.amount, u.s.atk * 0.1, `${label(f)}: 10 % ATK`); assert.deepEqual([c.type, tagged(c, 'addition')], ['arts', true]); }
    }
    done(h);
  }
});

test('LOR-Δ “沙蚀”: every damage instance he deals carries 10 % of it as 神经损伤; the row carries stage 3 — poison ×2.5 元素伤害 in a 神经 burst, and S2\'s spikes poison no more', () => {
  {
    const { h, u } = field({ elite: true, mod: LORD, skill: 0 });
    assert.deepEqual(u.def.raw.trait.bb, { atk_scale: 0.8, ep_damage_ratio: 0.1 });
    u.skill.sp = 0;
    h.spawn('enemy_dummy', { pos: [10, 6] });
    h.run(6);
    const dealt = from(h, u, (c) => c.type !== 'element' && c.amount > 0);
    const fills = from(h, u, (c) => c.type === 'element' && c.dmg.element === 'neural');
    assert.ok(dealt.length > 3 && fills.length === dealt.length, `one fill per damage instance (${fills.length} / ${dealt.length})`);
    for (let i = 0; i < 3; i++) approx(fills[i].dmg.amount, dealt[i].amount * 0.1, '10 %');
    done(h);
  }
  // stage 3: the poison on an enemy in its 神经 burst
  const t03 = t0Of(true, LORD);
  assert.deepEqual([t03['damage[normal]'], t03['damage[ranged]'], t03.ep_break_multi], [315, 630, 2.5]);
  {
    const { h, u } = field({ elite: true, mod: LORD, skill: 0 });
    u.skill.sp = 0;
    const e = h.spawn('enemy_dummy', { pos: [10, 6] });
    h.b.addBuff(e, { key: 'neuralBurst', duration: 30, flags: { burstLock: true } });
    h.run(4);
    const ticks = from(h, u, (c) => tagged(c, 'thorns:poison'));
    assert.ok(ticks.length >= 2, 'ticks');
    for (const c of ticks) { approx(c.amount, 315 * 2.5, '×2.5'); assert.deepEqual([c.type, c.dmg.element], ['elemental', 'neural']); }
    // thorns_e_003_t has no independentCharacterSource: one poison per enemy, not one per 棘刺
    assert.deepEqual([!!e.findBuff('thorns:poison'), !!e.findBuff(`thorns:poison:${u.id}`)], [true, false], 'the shared poison');
    done(h);
  }
  // S2 spikes: they never poison at LOR-Δ stage 3 (the 自选 stage-1 reading did)
  for (const [mod, poisons] of [[LORD, false], [LORX, true], [null, true]]) {
    const { h, u } = field({ elite: true, mod, skill: 1 });
    const shooter = h.spawn('enemy_shooter', { pos: [10, 7] });
    u.skill.gainSp(999);
    h.run(4);
    assert.ok(from(h, u, (c) => tagged(c, 'thorns:spike')).length > 0, `${mod ?? 'none'}: spikes`);
    assert.equal(!!(shooter.findBuff(`thorns:poison:${u.id}`) || shooter.findBuff('thorns:poison')), poisons, `${mod ?? 'none'}: spikes poison`);
    done(h);
  }
});

test('T2 故土潮声: 生命回复速度 +4 % max HP/s (an hpRegenRatio buff, no 治疗: 禁疗 does not stop it) once his last attack is 2 s old — off while he attacks; S2\'s spikes are no 主动攻击', () => {
  for (const f of [{ elite: false }, { elite: true, mod: LORX }]) {
    const { elite, mod } = f;
    const { h, u } = field({ elite, mod, skill: 0 });
    const r = talentsOf(elite).find((t) => t.index === 1).bb;
    assert.deepEqual([r.delay, r.hp_recovery_per_sec_by_max_hp_ratio], [2, 0.04]);
    assert.deepEqual(u.findBuff('talent:thorns:tide')?.mods, { hpRegenRatio: 0.04 }, `${label(f)}: on from the deployment`);
    approx(u.s.hpRegen, u.s.maxHp * 0.04, `${label(f)}: 4 % max HP / s`);
    u.skill.sp = 0;
    const e = h.spawn('enemy_dummy', { pos: [10, 6] });
    h.runUntil(() => h.hooksOf('attack').some((c) => c.attacker === u), 3);
    h.step();
    assert.equal(u.findBuff('talent:thorns:tide'), null, `${label(f)}: off while attacking`);
    h.b.kill(e, null);
    h.run(1.9);
    assert.equal(u.findBuff('talent:thorns:tide'), null, `${label(f)}: not yet`);
    h.run(0.2);
    assert.ok(u.findBuff('talent:thorns:tide'), `${label(f)}: 2 s after his last attack`);
    // 禁疗 (flag healFree) keeps heals off, not the regeneration attribute
    h.b.addBuff(u, { key: 'test:healFree', flags: { healFree: true, noHeal: true } });
    u.hp = u.s.maxHp * 0.5;
    h.run(1);
    approx(u.hp, u.s.maxHp * (0.5 + 0.04), `${label(f)}: +4 % in a second under 禁疗`, 0.01);
    done(h);
  }
  // S2: the spikes keep the regeneration on
  const { h, u } = field({ skill: 1 });
  h.spawn('enemy_shooter', { pos: [10, 7] });
  u.skill.gainSp(999);
  h.run(5);
  assert.ok(from(h, u, (c) => tagged(c, 'thorns:spike')).length > 0, 'spikes');
  assert.ok(u.findBuff('talent:thorns:tide'), 'still on');
  done(h);
});
