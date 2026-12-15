// test/content/bonds_doc.test.js — 官方 act3 核心盟约【聚合】（docShip）的验收测试。
//
// 语义照参照实现 regimen-code bonds/regimen.js 的 doc()（351–384 行）：成员的攻击范围内，每名我方单位（含队友的干员）
// 每秒回复「攻击力 × (heal_base + heal_per_stack×层数)」的生命、同比例的 攻击力 × ep_heal 的元素损伤；
// 3 人档再给这些单位 (damage_res_base + per×层数) 的庇护（物理 / 法术同时 ×(1 - res)）。
// **每名成员各自一份光环**（参照实现：key 里带成员 id），所以两名成员覆盖同一目标时：生命回复相加、减伤相乘。
// 数据（data/bonds.json 的 docShip）落地前，模块用官方解包值兜底，所以这份测试不依赖数据侧。
// 跑法：node --test test/content/bonds_doc.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, checkInvariants, ALL_HOOKS } from '../helpers/battleHarness.js';

const BOND_ID = 'docShip';
/** 官方黑板（解包 autochess/bonds.json · docShip）：数据未落地时模块就用这份兜底。 */
const BB = { heal_base: 0.16, heal_per_stack: 0.0012, ep_heal_base: 0.08, ep_heal_per_stack: 0.0006, damage_res_base: 0.15, damage_res_per_stack: 0.0008 };
const close = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} expected ${b}, got ${a}`);

/** 成员：攻击范围 = 自身格 + 身前 2 格 + 上下各 1 格（方向 RIGHT）。 */
const RANGE = [[0, 0], [0, 1], [0, 2], [-1, 0], [1, 0]];
const op = (id, extra = {}) => chessRec({
  id, bonds: [BOND_ID], profession: 'WARRIOR', skill: null, rangeGrid: RANGE, ...extra,
  stats: { atk: 1000, maxHp: 100000, def: 0, res: 0, blockCnt: 2, ...(extra.stats || {}) },
});
const bystander = (id, extra = {}) => chessRec({
  id, bonds: [], profession: 'WARRIOR', skill: null, rangeGrid: [[0, 0]], ...extra,
  stats: { atk: 0, maxHp: 100000, def: 0, res: 0, blockCnt: 0, ...(extra.stats || {}) },
});
const B = (count, layers = 0) => ({ count, active: count >= 2, tier: count >= 3 ? 2 : count >= 2 ? 1 : 0, layers });

/**
 * 一个战场。默认布局（`tiles`）：成员 (11,2) / (11,8) / (11,9) —— 只有 0 号成员的射程覆盖 (11,4)，
 * 所以目标 `ally` 恰好只吃**一份**光环；`out` 摆 (9,4)（谁的范围都不在）用来验「范围外没有」。
 */
function field({ members = 2, layers = 0, atk = 1000, tiles = null } = {}) {
  const spots = (tiles ?? [[11, 2], [11, 8], [11, 9]]).slice(0, members);
  const chess = {};
  const units = [];
  for (let i = 0; i < members; i++) {
    const id = `doc${i}_a`;
    chess[id] = op(id, { stats: { atk, maxHp: 100000, def: 0, res: 0, blockCnt: 2 } });
    units.push({ chessId: id, row: spots[i][0], col: spots[i][1] });
  }
  chess.ally_a = bystander('ally_a');
  chess.out_a = bystander('out_a');
  units.push({ chessId: 'ally_a', row: 11, col: 4 });
  units.push({ chessId: 'out_a', row: 9, col: 4 });
  const h = makeBattle({
    defs: { chess },
    units,
    bonds: { [BOND_ID]: B(members, layers) },
    hooks: [...ALL_HOOKS],
    captureNoisy: true,
    timeLimit: 120, autoFinish: false, seed: 23,
    flags: { dpPerSec: 0, dpMax: 999 },
  });
  h.step(2);
  return h;
}

const unit = (h, id) => h.b.allyUnits.find((u) => u.defId === id) ?? null;
const auras = (u) => (u && u.buffs ? u.buffs.filter((b) => String(b.key).startsWith('bond:doc:aura')) : []);
const keyOf = (member, target) => `bond:doc:aura:${member.id}:${target.id}`;

test('2 人档：成员攻击范围内的我方单位每秒回复 攻击力 × heal_base 的生命（hpRegen，不走治疗流程）', () => {
  const h = field({ members: 2, layers: 0, atk: 1000 });
  const m = unit(h, 'doc0_a'), a = unit(h, 'ally_a'), out = unit(h, 'out_a');
  const buff = a.findBuff(keyOf(m, a));
  assert.ok(buff, '范围内目标应挂着这名成员的光环');
  close(buff.mods.hpRegen, 1000 * BB.heal_base, 1e-9, '每秒回复 = 攻击力 × heal_base');
  close(a.s.hpRegen, 1000 * BB.heal_base, 1e-9, '结算后的每秒回复');
  assert.equal(auras(out).length, 0, '范围外没有光环');
  // 掉血之后看回复：1 秒 ≈ hpRegen
  a.hp = 50000;
  const hp0 = a.hp;
  h.run(1);
  close(a.hp - hp0, 1000 * BB.heal_base, 0.05, '1 秒回复量');
  // 治疗流程之外：禁疗也照回（hpRegen 是属性再生，不是治疗）
  h.b.addBuff(a, { key: 'test:healFree', flags: { healFree: true }, persist: true, allowDead: true });
  const hp1 = a.hp;
  h.run(1);
  assert.ok(a.hp > hp1, '禁疗不影响属性再生');
  // 两名成员都覆盖同一目标时：生命回复相加（各自一份光环，参照实现的 key 带成员 id）
  const two = field({ members: 2, tiles: [[11, 2], [11, 3]] });
  const a2 = unit(two, 'ally_a');
  close(a2.s.hpRegen, 2 * 1000 * BB.heal_base, 1e-9, '两份光环的生命回复相加');
  checkInvariants(h.b);
});

test('回复量随层数：L 层的每秒回复 = 攻击力 × (heal_base + heal_per_stack×L)', () => {
  for (const L of [0, 10, 50]) {
    const h = field({ members: 2, layers: L });
    const m = unit(h, 'doc0_a'), a = unit(h, 'ally_a');
    close(a.findBuff(keyOf(m, a)).mods.hpRegen, 1000 * (BB.heal_base + BB.heal_per_stack * L), 1e-9, `${L} 层`);
  }
});

test('3 人档：范围内干员获得 (damage_res_base + per×层数) 的庇护，物理 / 法术同时 ×(1 - res)；范围外没有', () => {
  const h = field({ members: 3, layers: 20 });
  const m = unit(h, 'doc0_a'), a = unit(h, 'ally_a'), out = unit(h, 'out_a');
  const res = BB.damage_res_base + BB.damage_res_per_stack * 20;
  close(a.s.physTakenMul, 1 - res, 1e-9, '物理减免');
  close(a.s.artsTakenMul, 1 - res, 1e-9, '法术减免');
  assert.ok(a.findBuff(keyOf(m, a)), '范围内有光环');
  assert.equal(auras(out).length, 0, '范围外没有光环（也不吃庇护）');
  close(out.s.physTakenMul, 1, 1e-9, '范围外物理不变');
  // 2 人档没有庇护（只有回复）
  const two = field({ members: 2, layers: 20 });
  const a2 = unit(two, 'ally_a'), m2 = unit(two, 'doc0_a');
  const buff2 = a2.findBuff(keyOf(m2, a2));
  assert.ok(buff2, '2 人档也有光环');
  assert.equal(buff2.mods.physTakenMul, undefined, '2 人档不给庇护');
  close(a2.s.physTakenMul, 1, 1e-9, '2 人档物理不变');
});

test('元素损伤恢复：每秒恢复 攻击力 × (ep_heal_base + per×层数)，走 reduceElement（绕过禁疗 / 治疗倍率）', () => {
  const h = field({ members: 2, layers: 0, atk: 10 });
  const a = unit(h, 'ally_a');
  a.elem.burn = 0.5;
  h.run(0.5);
  const perSecond = 10 * BB.ep_heal_base;
  close(0.5 - a.elem.burn, perSecond * 0.5, 0.08, '0.5 秒恢复 = ep × 0.5');
  // 层数：10 层（0.08 + 0.0006×10 = 0.086 /层 ⇒ 10 攻 ⇒ 0.86/s）
  const hi = field({ members: 2, layers: 10, atk: 10 });
  const a2 = unit(hi, 'ally_a');
  a2.elem.burn = 0.5;
  hi.run(0.5);
  close(0.5 - a2.elem.burn, 10 * (BB.ep_heal_base + BB.ep_heal_per_stack * 10) * 0.5, 0.08, '10 层的 0.5 秒恢复');
});

test('成员撤场即撤光环（不再回复、也不再有庇护）', () => {
  const h = field({ members: 3, layers: 0 });
  const m0 = unit(h, 'doc0_a'), a = unit(h, 'ally_a');
  assert.ok(a.findBuff(keyOf(m0, a)), '撤场前：0 号成员的光环在');
  assert.notEqual(a.s.physTakenMul, 1, '撤场前：3 人档的庇护在');
  h.b.kill(m0, null); // 成员退场
  h.step(2);
  assert.equal(a.findBuff(keyOf(m0, a)), null, '撤场后：那条光环被撤掉');
  assert.equal(auras(a).length, 0, '其他成员不覆盖这个目标 ⇒ 没有别的光环');
  // 只剩 2 名成员 → 掉回 2 人档：庇护也随之撤掉
  close(a.s.physTakenMul, 1, 1e-9, '掉档后没有庇护');
  checkInvariants(h.b);
});

test('目标离开范围：那条光环撤掉；回到范围再加回来', () => {
  const h = field({ members: 2, layers: 0 });
  const m = unit(h, 'doc0_a'), a = unit(h, 'ally_a');
  assert.ok(a.findBuff(keyOf(m, a)));
  // 把目标挪出射程（relocate 只换格子，不触发部署）
  h.b.relocate(a, 9, 6); // 空着的格子（(9,4) 是 out_a 的）且不在任何成员射程内
  h.step(2);
  assert.equal(a.findBuff(keyOf(m, a)), null, '离开范围 → 撤掉');
  h.b.relocate(a, 11, 4);
  h.step(2);
  assert.ok(a.findBuff(keyOf(m, a)), '回到范围 → 加回来');
});

test('两名玩家互不干扰：一个玩家的成员撤场只撤自己的光环', () => {
  // boss 场的两名玩家共用一张占位表，所以这里统一用**绝对战场坐标**摆位：
  // p1 成员 (3,2)/(3,5)、目标 (3,3)；p2 成员 (3,12) LEFT /(3,1)、目标 (3,10)（LEFT 的成员覆盖 12/11/10）。
  const chess = {};
  const units = { p1: [], p2: [] };
  let uid = 0;
  const LAYOUT = {
    p1: { members: [[3, 2], [3, 5]], target: [3, 3], dir: 'RIGHT' },
    p2: { members: [[3, 12], [3, 1]], target: [3, 10], dir: 'LEFT' },
  };
  for (const pid of ['p1', 'p2']) {
    const lay = LAYOUT[pid];
    for (let i = 0; i < 2; i++) {
      const id = `${pid}_m${i}_a`;
      chess[id] = op(id);
      units[pid].push({ uid: ++uid, kind: 'chess', chessId: id, row: lay.members[i][0], col: lay.members[i][1], abs: true, dir: lay.dir });
    }
    const t = `${pid}_t_a`;
    chess[t] = bystander(t);
    units[pid].push({ uid: ++uid, kind: 'chess', chessId: t, row: lay.target[0], col: lay.target[1], abs: true });
  }
  const h = makeBattle({
    kind: 'boss', defs: { chess },
    players: [
      { playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: units.p1, bonds: { [BOND_ID]: B(2) } },
      { playerId: 'p2', seat: 1, side: 'R', colOffset: 0, units: units.p2, bonds: { [BOND_ID]: B(2) } },
    ],
    timeLimit: 120, autoFinish: false, seed: 23, flags: { dpPerSec: 0, dpMax: 999 },
  });
  h.step(2);
  const find = (id) => h.b.allyUnits.find((u) => u.defId === id);
  const m1 = find('p1_m0_a'), t1 = find('p1_t_a');
  const m2 = find('p2_m0_a'), t2 = find('p2_t_a');
  assert.ok(t1.findBuff(keyOf(m1, t1)), 'p1 自己的光环在');
  assert.ok(t2.findBuff(keyOf(m2, t2)), 'p2 自己的光环在');
  // p2 的两名成员撤场 → 只影响 p2
  for (const u of h.b.allyUnits.filter((x) => x.ownerId === 'p2' && x.kind === 'op' && /_m\d_a$/.test(String(x.defId)))) h.b.kill(u, null);
  h.step(2);
  assert.equal(t2.findBuff(keyOf(m2, t2)), null, 'p2 的光环撤掉');
  assert.ok(t1.findBuff(keyOf(m1, t1)), 'p1 的光环不受影响');
  checkInvariants(h.b);
});
