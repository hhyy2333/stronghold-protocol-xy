// test/content/items_act3fusion.test.js — act3 合成族（融合）装备的战斗面
// （server/sim/content/items/act3fusion.js，13 件：五族的 8 件原料 + 5 件成品）。
// 数值一律从 data/items.json 的**具体记录**读期望值（不写死记忆里的数）；prob 用固定 rng（items.test.js 的 forceRng）。
// 合成规则本身（什么时候两件变一件）不在这里测 —— 那是 shared/itemMerge.js 与 match 侧的事；这里只测「带在身上时做什么」。
// 跑：node --test test/content/items_act3fusion.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, chessRec, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { hasBattleEffect } from '../../server/sim/content/items/battle.js';

const ITEMS = JSON.parse(readFileSync(new URL('../../data/items.json', import.meta.url), 'utf8'));
const A = (k) => `chess_item_${k}_e_a`;
/** 一件装备记录里的某条 buff（`{ ...bb, ...bbStr }`），按 bbStr.key 查 —— 与 battle.js bp 同一口径。 */
function bbOf(id, bbKey) {
  const rec = ITEMS[id];
  assert.ok(rec, `no record ${id}`);
  for (const b of rec.buffs ?? []) {
    if (b && b.bbStr && b.bbStr.key === bbKey) return { ...(b.bb || {}), ...b.bbStr };
  }
  return null;
}
const close = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} != ${b}`);

/** 合成算子：2000 HP / 500 ATK / 200 DEF / 10 RES / ASPD 100 / 1 s 攻击 / 20 s 再部署 / 时间技力 1 每秒。 */
function op(id, o = {}) {
  return chessRec({
    id, profession: o.profession ?? 'WARRIOR', bonds: o.bonds ?? [], tier: 1,
    rangeGrid: o.range ?? [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]],
    stats: { maxHp: 2000, atk: 500, def: 200, res: 10, aspd: 100, bat: 1, respawnTime: 20, spRecovery: 1, blockCnt: 2, ...(o.stats || {}) },
    skill: { spCost: 60, duration: 5, initSp: 0, ...(o.skill || {}) },
  });
}
const DUMMY = (key = 'e_d', o = {}) => enemyRec({ key, hp: 1e7, speed: 0, ...o });

/** 一场只有 t_op（可带装备）与若干静止木桩的战斗。 */
function fight({ ops = { t_op: op('t_op') }, units, foes = [], enemies = {}, kits, setup } = {}) {
  return makeBattle({
    defs: { chess: ops, enemies: { e_d: DUMMY(), ...enemies } }, units, kits, setup,
    enemies: foes.map(([r, c, key]) => ({ key: key ?? 'e_d', pos: [r, c] })),
    timeLimit: 999, autoFinish: false, hooks: ['damaged', 'attack', 'heal', 'skillStart', 'skillEnd', 'statusApplied'], captureNoisy: true,
  });
}
/** 把 battle.rng() 固定成常量 v（rng.pick 之类的辅助仍走原来的种子流）。 */
function forceRng(h, v) { const orig = h.b.rng; h.b.rng = Object.assign(() => v, orig); }
/** 从 src 打给 tgt 的真实伤害；返回实际掉血量。 */
const hitTrue = (h, src, tgt, amount) => h.b.dealDamage(src, tgt, { amount, type: 'true', canDodge: false });
const foe = (h, i = 0) => h.b.enemies.filter((e) => e.alive)[i];
const done = (h) => { checkInvariants(h.b); assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0])); };

// ======================================================================================================================
// 数据事实：五件成品「只有一件、不能再合」，八件原料各自指向自己的成品

const FUSIONS = [A('6_16'), A('6_17'), A('6_18'), A('6_19'), A('6_12')];
const PARTS = [
  [A('4_18'), A('5_12'), A('6_16')], // 驱逐者
  [A('3_16'), A('5_11'), A('6_17')], // 不退者
  [A('4_13'), A('6_13'), A('6_18')], // 动能
  [A('4_14'), A('6_14'), A('6_19')], // 汲取者
  [A('6_01'), A('5_09'), A('6_12')], // 天马之耀（原料的行为在 battle.js，早就有）
];

test('data: the five fusion results are final (canFuse / mergeable false), every part points at its result, every one of the 13 has a battle part', () => {
  for (const [a, b, out] of PARTS) {
    for (const [part, other] of [[a, b], [b, a]]) {
      const rec = ITEMS[part];
      assert.equal(rec.canFuse, true, `${part} is a part`);
      assert.equal(rec.fuseWith, other, `${part} fuses with ${other}`);
      assert.equal(rec.fuseResult, out, `${part} -> ${out}`);
      assert.ok(hasBattleEffect(rec), `${part} has a battle part`);
    }
    const fin = ITEMS[out];
    assert.equal(fin.canFuse, false, `${out}: no recipe of its own`);
    assert.equal(fin.mergeable, false, `${out}: cannot be merged further`);
    assert.equal(fin.fuseWith, null, `${out}: fuseWith`);
    assert.equal(fin.fuseResult, null, `${out}: fuseResult`);
    assert.ok(hasBattleEffect(fin), `${out} has a battle part`);
  }
  assert.equal(FUSIONS.length, 5);
});

// ======================================================================================================================
// A. 驱逐者族 —— 异常状态

test('驱逐者警棍: damage against an enemy under 晕眩 / 冻结 / 恐惧 … is x damage_scale, plain enemies unchanged', () => {
  const id = A('4_18');
  const sc = bbOf(id, 'act3autochess_equip_acarm144_global_buff').damage_scale;
  const h = fight({ units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }], foes: [[9, 9], [9, 8]] });
  h.step(1);
  const u = h.unit('t_op');
  const [plain, hit] = [foe(h, 0), foe(h, 1)];
  close(hitTrue(h, u, plain, 1000), 1000, 'no abnormal effect: full damage');
  assert.equal(h.b.applyStatus(hit, 'stun', { duration: 5, source: u }), true);
  close(hitTrue(h, u, hit, 1000), 1000 * sc, 'stunned target');
  // 恐惧 is named by the text and is not in the engine immunity catalogue -> included here
  assert.equal(h.b.applyStatus(plain, 'fear', { duration: 5, source: u }), true);
  close(hitTrue(h, u, plain, 1000), 1000 * sc, 'frightened target');
  // 寒冷 is not a 特殊状态 (buffs.js) and keeps the plain number
  const cold = foe(h, 0);
  h.b.removeBuff(cold, 'fear');
  h.b.applyStatus(cold, 'cold', { duration: 5, source: u });
  close(hitTrue(h, u, cold, 1000), 1000, '寒冷 is not a 异常效果');
  done(h);
});

test('驱逐者瓦斯: an enemy inside the carrier range keeps a 100 % longer 特殊状态, one outside keeps its own time', () => {
  const id = A('5_12');
  const plus = bbOf(id, 'act3autochess_equip_acarm143_ability').one_minus_status_resistance;
  const h = fight({ units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }], foes: [[9, 9], [9, 1]] });
  h.step(1);
  const [inside, outside] = [foe(h, 0), foe(h, 1)];
  assert.equal(h.b.applyStatus(inside, 'stun', { duration: 2 }), true);
  close(inside.findBuff('stun').timeLeft, 2 * (1 + plus), 'in range: extended');
  assert.equal(h.b.applyStatus(outside, 'freeze', { duration: 2 }), true);
  close(outside.findBuff('freeze').timeLeft, 2, 'out of range: unchanged');
  // 寒冷 不在这一族里，照旧
  assert.equal(h.b.applyStatus(inside, 'cold', { duration: 2 }), true);
  close(inside.findBuff('cold').timeLeft, 2, '寒冷 not extended');
  done(h);
});

test('驱逐者防暴装备: both halves, plus (in a skill) a 50 % pass of the status to another enemy near the carrier for 3 s', () => {
  const id = A('6_16');
  const dmg = bbOf(id, 'act3autochess_equip_acarm144_global_buff').damage_scale;
  const plus = bbOf(id, 'act3autochess_equip_acarm143_ability').one_minus_status_resistance;
  const pass = bbOf(id, 'act3autochess_equip_acarm145_ability');
  const kit = { t_op: () => ({ skill: { kind: 'duration', duration: 30 } }) };
  const ops = { t_op: op('t_op', { skill: { spCost: 60, initSp: 60, duration: 30, trigger: { rule: 'NEVER' } } }) };
  for (const [rngV, expected] of [[0, true], [0.99, false]]) {
    const h = fight({ ops, kits: kit, units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }], foes: [[9, 9], [9, 7]] });
    h.step(1);
    forceRng(h, rngV);
    const u = h.unit('t_op');
    const [target, near] = [foe(h, 0), foe(h, 1)];
    // 警棍 + 瓦斯 两半都在
    assert.equal(h.b.applyStatus(target, 'stun', { duration: 2, source: u }), true);
    close(target.findBuff('stun').timeLeft, 2 * (1 + plus), `${id} duration`);
    close(hitTrue(h, u, target, 1000), 1000 * dmg, `${id} damage`);
    // 不在技能里：不传递
    assert.equal(near.findBuff('stun'), null, `${id} rng ${rngV}: no pass outside a skill`);
    u.skill.activate('test');
    h.step();
    assert.equal(h.b.applyStatus(target, 'freeze', { duration: 2, source: u }), true);
    const got = near.findBuff('freeze');
    if (expected) {
      assert.ok(got, `${id} rng ${rngV}: passed on`);
      close(got.timeLeft, pass.ab_buff_duration, `${id}: the pass lasts ab_buff_duration`);
    } else assert.equal(got, null, `${id} rng ${rngV}: no pass`);
    done(h);
  }
});

// ======================================================================================================================
// B. 不退者族

test('不退者之盾: immune to 特殊状态 (hp_ratio 0 = always), 寒冷 still lands', () => {
  const id = A('3_16');
  assert.equal(bbOf(id, 'act1autochess_equip_acarm059_global_buff').hp_ratio, 0, 'hp_ratio 0: no threshold');
  const h = fight({ units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }] });
  h.step(1);
  const u = h.unit('t_op');
  for (const k of ['stun', 'freeze', 'sleep', 'levitate', 'palsy']) {
    assert.equal(h.b.applyStatus(u, k, { duration: 3 }), false, `${id} ${k}`);
  }
  assert.equal(h.b.applyStatus(u, 'cold', { duration: 3 }), true, '寒冷 is not a 特殊状态');
  assert.equal(h.b.applyStatus(u, 'fear', { duration: 3 }), true, '恐惧 is not in the immunity catalogue');
  done(h);
});

test('不退者力场: block count +2, and max HP / DEF +20 % per unit blocked (0 / 1 / 2 blocked)', () => {
  const id = A('5_11');
  const p = bbOf(id, 'act3autochess_equip_acarm147_global_buff');
  const walker = () => enemyRec({ key: 'e_w', hp: 1e7, speed: 4 });
  // 0 blocked: the stats are the record's own
  const h0 = fight({ units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }] });
  h0.step(1);
  const u0 = h0.unit('t_op');
  close(u0.s.blockCnt, 2 + p.block_cnt, 'block count +2');
  close(u0.s.maxHp, 2000, 'nothing blocked: max HP');
  close(u0.s.def, 200, 'nothing blocked: DEF');
  done(h0);
  // 1 blocked
  const h1 = makeBattle({
    defs: { chess: { t_op: op('t_op') }, enemies: { e_w: walker() } },
    units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }], enemies: [{ key: 'e_w', route: 0 }],
    timeLimit: 999, autoFinish: false,
  });
  const u1 = h1.unit('t_op');
  assert.ok(h1.runUntil(() => u1.blocking.length >= 1, 20), 'blocks the walker');
  h1.run(0.3);                                   // 每 0.1 s 重算一次
  close(u1.blocking.length, 1, 'one blocker');
  close(u1.s.maxHp, 2000 * (1 + p.hp_cell), 'max HP at one blocker');
  close(u1.s.def, 200 * (1 + p.def_cell), 'DEF at one blocker');
  done(h1);
  // 2 blocked: two lanes meet on the goal column
  const h2 = makeBattle({
    defs: { chess: { t_op: op('t_op') }, enemies: { e_w: walker() } },
    units: [{ chessId: 't_op', row: 9, col: 2, items: [id] }], enemies: [{ key: 'e_w', route: 0 }, { key: 'e_w', route: 1 }],
    timeLimit: 999, autoFinish: false,
  });
  const u2 = h2.unit('t_op');
  assert.ok(h2.runUntil(() => u2.blocking.length >= 2, 30), 'blocks both walkers');
  h2.run(0.3);
  close(u2.blocking.length, 2, 'two blockers');
  close(u2.s.maxHp, 2000 * (1 + 2 * p.hp_cell), 'max HP at two blockers');
  close(u2.s.def, 200 * (1 + 2 * p.def_cell), 'DEF at two blockers');
  done(h2);
});

test('不退者卫护系统: shield immunity + block stats + one 诱导 of the enemies around the carrier on every skill start', () => {
  const id = A('6_17');
  const atk = bbOf(id, 'act3autochess_equip_acarm148_global_buff');
  const kit = { t_op: () => ({ skill: { kind: 'duration', duration: 30 } }) };
  const ops = { t_op: op('t_op', { skill: { spCost: 60, initSp: 60, duration: 30, trigger: { rule: 'NEVER' } } }) };
  const h = fight({ ops, kits: kit, units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }], foes: [[9, 7], [9, 12]] });
  h.step(1);
  const u = h.unit('t_op');
  const [nearE, farE] = [foe(h, 0), foe(h, 1)];
  // 盾那一半
  assert.equal(h.b.applyStatus(u, 'stun', { duration: 3 }), false, 'immune');
  // 力场那一半（没阻挡时只有阻挡数）
  close(u.s.blockCnt, 4, 'block count');
  // 开技：周围 range_radius 内的敌人诱导 attract_duration 秒
  u.skill.activate('test');
  h.step();
  const got = nearE.findBuff('attract');
  assert.ok(got, 'the close enemy is pulled');
  close(got.timeLeft, atk.attract_duration, 'for attract_duration s', 0.05);   // one tick has passed
  assert.equal(farE.findBuff('attract'), null, 'beyond range_radius: untouched');
  done(h);
});

// ======================================================================================================================
// C. 动能族

test('动能单手弩: prob x atk_scale on the damage instance (rng pinned both ways)', () => {
  const id = A('4_13');
  const p = bbOf(id, 'act3autochess_equip_acarm150_global_buff');
  for (const [rngV, mul] of [[0, p.atk_scale], [0.99, 1]]) {
    const h = fight({ units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }], foes: [[9, 9]] });
    h.step(1);
    forceRng(h, rngV);
    aclose(hitTrue(h, h.unit('t_op'), foe(h), 1000), 1000 * mul, `rng ${rngV}`);
    done(h);
  }
  function aclose(a, b, msg) { close(a, b, `${id} ${msg}`); }
});

test('动能加速器: +attack_speed per attack or heal, capped at layer_max layers', () => {
  const id = A('6_13');
  const p = bbOf(id, 'act3autochess_equip_acarm149_global_buff');
  const h = fight({ units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }], foes: [[9, 9]] });
  h.step(1);
  const u = h.unit('t_op');
  const at = () => u.stats.attacks;
  close(u.s.aspd, 100 + at() * p.attack_speed, 'one layer per attack so far');
  assert.ok(at() >= 1, 'the opening attack happened');
  assert.ok(h.runUntil(() => u.stats.attacks >= 3, 10), 'three attacks');
  close(u.s.aspd, 100 + at() * p.attack_speed, 'one layer per attack');
  // 治疗后也叠一层（同 tick 的多目标治疗只算一次）
  const before = u.s.aspd;
  assert.ok(h.b.heal(u, u, 10, { self: true }) > 0 || true);
  close(u.s.aspd, before + p.attack_speed, 'a heal adds one layer');
  assert.ok(h.runUntil(() => at() >= p.layer_max + 4, 120), 'reaches the cap');
  close(u.s.aspd, 100 + p.layer_max * p.attack_speed, 'capped at layer_max layers');
  done(h);
});

test('动能轰击弩: both halves, and once the layers are capped every attack may splash (prob, splash_cd) for atk_scale x ATK', () => {
  const id = A('6_18');
  const p = bbOf(id, 'act3autochess_equip_acarm149_global_buff');
  const ops = { t_op: op('t_op', { stats: { bat: 0.2 } }) };   // 0.2 s between attacks: the cap comes quickly
  const h = fight({ ops, units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }], foes: [[9, 8], [9, 9]] });
  h.step(1);
  const u = h.unit('t_op');
  const bolts = () => h.hooksOf('damaged').filter((c) => c.dmg && Array.isArray(c.dmg.tags) && c.dmg.tags.includes('item:fusion_bolt'));
  forceRng(h, 0);
  h.run(1.5);                                                   // below the cap: no bolt yet
  assert.ok((u.findBuff(`item:${id}:layers`)?.stacks ?? 0) < p.layer_max, 'not capped yet');
  close(bolts().length, 0, 'no splash before the cap');
  assert.ok(h.runUntil(() => (u.findBuff(`item:${id}:layers`)?.stacks ?? 0) >= p.layer_max, 40), 'layers capped');
  close(u.s.aspd, 100 + p.layer_max * p.attack_speed, 'capped ASPD');
  h.runUntil(() => bolts().length > 0, 5);
  const bolt = bolts()[0];
  assert.ok(bolt, 'a bolt landed');
  close(bolt.dmg.amount, u.s.atk * p.atk_scale, 'bolt damage = atk_scale x ATK');
  // splash_cd: two attacks in one tick produce at most one bolt
  const n = bolts().length;
  u.mem.fusionBoltAt = h.b.time;                                // 刚触发过 ⇒ 冷却中
  h.b.forceAttack(u);
  h.b.forceAttack(u);
  h.step();
  assert.equal(bolts().length, n, 'splash_cd holds: no second bolt inside 0.5 s');
  done(h);
});

// ======================================================================================================================
// D. 汲取者族

test('汲取者之喙: every damage instance heals the carrier heal_scale of the damage dealt', () => {
  const id = A('4_14');
  const p = bbOf(id, 'act3autochess_equip_acarm152_global_buff');
  const h = fight({ units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }], foes: [[9, 9]] });
  h.step(1);
  const u = h.unit('t_op');
  u.hp = u.s.maxHp * 0.5;
  const hp0 = u.hp;
  const n0 = h.hooksOf('heal').length;
  hitTrue(h, u, foe(h), 1000);
  const heal = h.hooksOf('heal').slice(n0).filter((c) => c.source === u && c.target === u && !(c.opts && c.opts.regen));
  assert.equal(heal.length, 1, 'one heal per damage instance');
  close(heal[0].amount, 1000 * p.heal_scale, 'heal_scale x damage dealt');
  close(u.hp - hp0, 1000 * p.heal_scale, 'the HP came back');
  done(h);
});

test('汲取者之心: ATK +atk%, ASPD +attack_speed, and 1 % max HP lost per second — never down to 0', () => {
  const id = A('6_14');
  const p = bbOf(id, 'act3autochess_equip_acarm153_global_buff');
  const h = fight({ units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }] });
  h.step(1);
  const u = h.unit('t_op');
  close(u.s.atk, 500 * (1 + p.atk), 'ATK +atk% (直接乘算)');
  close(u.s.aspd, 100 + p.attack_speed, 'ASPD +attack_speed');
  const perSec = u.s.maxHp * p.hp_ratio_base;
  u.hp = u.s.maxHp;
  h.run(1.1);
  close(u.s.maxHp - u.hp, perSec, 'one second of drain', 1e-6 * perSec + 1e-6);
  // 「不会降至 0」: the drain stops at 1 HP
  u.hp = 5;
  h.run(3);
  close(u.hp, 1, 'drained down to 1 HP, never 0');
  assert.ok(u.alive, 'still alive');
  done(h);
});

test('汲取者之镰: 喙 + 之心; inside a skill both double and the carrier cannot be healed', () => {
  const id = A('6_19');
  const beak = bbOf(id, 'act3autochess_equip_acarm152_global_buff');
  const heart = bbOf(id, 'act3autochess_equip_acarm153_global_buff');
  assert.equal(beak.can_double, 1, 'can_double on the beak half');
  const kit = { t_op: () => ({ skill: { kind: 'duration', duration: 30 } }) };
  const ops = { t_op: op('t_op', { skill: { spCost: 60, initSp: 60, duration: 30, trigger: { rule: 'NEVER' } } }) };
  const h = fight({ ops, kits: kit, units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }], foes: [[9, 9]] });
  h.step(1);
  const u = h.unit('t_op');
  // 「上述效果翻倍」= 加成翻倍（攻击力 +30 % → +60 %、攻速 +30 → +60），不是面板翻倍
  close(u.s.atk, 500 * (1 + heart.atk), 'outside a skill: ATK');
  close(u.s.aspd, 100 + heart.attack_speed, 'outside a skill: ASPD');
  u.hp = u.s.maxHp * 0.5;
  const healOutside = () => { const n = h.hooksOf('heal').length; hitTrue(h, u, foe(h), 1000); return h.hooksOf('heal').slice(n).filter((c) => c.source === u && c.target === u); };
  let got = healOutside();
  assert.equal(got.length, 1);
  close(got[0].amount, 1000 * beak.heal_scale, 'outside a skill: heal_scale');
  assert.ok(h.b.heal(u, u, 50, { self: true }) > 0, 'outside a skill: heals land');
  // 技能期间
  u.skill.activate('test');
  h.run(0.2);                                        // 0.1 s 的同步 tick
  close(u.s.atk, 500 * (1 + 2 * heart.atk), 'in a skill: the ATK bonus is doubled');
  close(u.s.aspd, 100 + 2 * heart.attack_speed, 'in a skill: the ASPD bonus is doubled');
  // 技能期间「无法被治疗」：喙那半边的吸血清零（禁疗连自己的治疗也挡，damage.js heal 的 healFree）
  u.hp = u.s.maxHp * 0.4;
  const hpBefore = u.hp, n1 = h.hooksOf('heal').length;
  hitTrue(h, u, foe(h), 1000);
  assert.equal(h.hooksOf('heal').length, n1, 'in a skill: the lifesteal lands nowhere');
  close(u.hp, hpBefore, 'in a skill: no HP came back');
  assert.equal(h.b.heal(u, u, 50, { self: true }), 0, 'in a skill: 无法被治疗 (禁疗 also stops its own heals)');
  close(u.s.flags.healFree, true, 'the 禁疗 flag is on');
  // 翻倍的另外半边：每秒流失从 1 % 变 2 %
  const perSec = u.s.maxHp * heart.hp_ratio_base * 2;
  u.hp = u.s.maxHp;
  h.run(1.1);
  close(u.s.maxHp - u.hp, perSec, 'in a skill: the drain is doubled too', 1.5);
  done(h);
});

// ======================================================================================================================
// E. 天马之耀（成品接管 天马之枪 / 天马之盔 两条）

test('天马之耀: max HP +max_hp%, ATK +atk%, 8 % max HP per second as 生命回复速度, and atk_scale x ATK true damage on every hit', () => {
  const id = A('6_12');
  const stat = bbOf(id, 'attr_common_global_buff');
  const p = bbOf(id, 'act3autochess_equip_acarm156_global_buff');
  const h = fight({ units: [{ chessId: 't_op', row: 9, col: 6, items: [id] }], foes: [[9, 9]] });
  h.step(1);
  const u = h.unit('t_op');
  close(u.s.atk, 500 * (1 + stat.atk), 'ATK +atk%');
  close(u.s.maxHp, 2000 * (1 + stat.max_hp), 'max HP +max_hp%');
  // 生命回复速度: 8 % of max HP per second (an hpRegenRatio attribute, not a 治疗)
  close(u.s.hpRegen, u.s.maxHp * p.hp_recovery_per_sec_by_max_hp_ratio, 'hpRegen = 8 % max HP / s');
  u.hp = u.s.maxHp * 0.5;
  const hp0 = u.hp;
  h.run(1);
  close(u.hp - hp0, u.s.maxHp * p.hp_recovery_per_sec_by_max_hp_ratio, 'one second of the attribute', 1.5);
  // 「造成伤害时额外造成攻击力 atk_scale 的真实伤害」: the extra rides on every damage instance
  const e = foe(h);
  const before = e.hp;
  hitTrue(h, u, e, 1000);
  close(before - e.hp, 1000 + u.s.atk * p.atk_scale, 'main hit + atk_scale x ATK true damage');
  done(h);
});

