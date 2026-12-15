// test/content/bonds_ursus.test.js — 官方 act3 核心盟约【乌萨斯】（ursusShip）的验收测试。
//
// 数据面 + 战斗面两层（照 bonds_iberia.test.js 的写法）。战斗逻辑在 server/sim/content/bonds/ursus.js，
// 由 content/bonds.js 的 PARTS 经 bonds/act3.js 装载；数据来自 data/bonds.json（tools/custom-ops.mjs 注入官方表后经
//  build-data 生成）。
// 跑法：node --test test/content/bonds_ursus.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, chessRec, enemyRec, checkInvariants, ALL_HOOKS } from '../helpers/battleHarness.js';

const BOND_ID = 'ursusShip';
/** 模块的伤害 tag（④ 的每秒伤害带 dot、③ 的流失带 hpLoss）。 */
const BOND_TAG = 'bond:ursus';

/** 官方黑板值（解包 autochess/bonds.json · ursusShip）：模块的 DEFAULTS 与它逐字一致，缺数据时两边同一份。 */
const OFFICIAL = {
  atk_base: 0.35, atk_per_stack: 0.0075, hp_base: 0.10, hp_per_stack: 0.003,
  power_bond_char_cnt: 6, temp_bond_stack_cnt: 2, 'temp_bond_stack_cnt[power]': 4,
  atk_scale_base: 0.5, atk_scale_per_stack: 0.0025,
  damage_one_minus_base: 0.15, damage_one_minus_per_stack: 0.0005, damage_one_minus_max: 1.0,
  bleed_duration: 10,
};

const DATA = JSON.parse(readFileSync(new URL('../../data/bonds.json', import.meta.url), 'utf8'));
const CHESS = JSON.parse(readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8'));
const BOND = DATA[BOND_ID] ?? null;
/** 盟约的成员在 bonds.json 里是一串棋子 id（`members`），干员的 charId 要从 data/chess.json 读。 */
const charIdsOf = (rec) => (rec.members ?? []).map((id) => (typeof id === 'string' ? (CHESS[id]?.charId ?? id) : id.charId));
/** 模块实际会读到的黑板：数据落地就用数据，没落地就是它自己的 DEFAULTS。 */
const BB = BOND && BOND.bb ? BOND.bb : OFFICIAL;
const N = (k) => (typeof BB[k] === 'number' ? BB[k] : OFFICIAL[k]);

const close = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} expected ${b}, got ${a}`);

/** 模块的自省接口（测试用；与实现同一个模块实例 —— 测试直接 import 那份文件）。 */
const MOD = await import(new URL('../../server/sim/content/bonds/ursus.js', import.meta.url));

// ---------------------------------------------------------------------------------------------------------------------
// A. 数据面（数据侧 task-1 落地后才有）

const needData = () => assert.ok(BOND, 'data/bonds.json 里没有 ursusShip —— 数据侧（task-1, data-bonds）还没落地');

test('bonds.json: 3 人激活 / 6 人二档 / 核心盟约 / 图标与 id 与官方逐字一致', () => {
  needData();
  assert.equal(BOND.bondId, BOND_ID);
  assert.equal(BOND.name, '乌萨斯');
  assert.equal(BOND.isCore, true);
  assert.equal(BOND.countMode, 'BOARD');
  assert.deepEqual(BOND.thresholds, [3, 6], 'bondPhaseCountList [3, 6]（power_bond_char_cnt 6）');
  assert.equal(BOND.iconId ?? BOND.icon, 'icon_ursusShip');
});

test('bonds.json: 黑板键齐全，取值与官方 effectBuffs[0].blackboard 一致', () => {
  needData();
  for (const key of Object.keys(OFFICIAL)) {
    assert.equal(typeof BOND.bb[key], 'number', `bb.${key} 缺失`);
    close(BOND.bb[key], OFFICIAL[key], 1e-6, `bb.${key}`);
  }
  const buff = BOND.buffs.find((b) => b.key === 'env_gbuff_new');
  assert.ok(buff, '必须有 env_gbuff_new（与官方 23 条的写法同形）');
  for (const key of Object.keys(OFFICIAL)) assert.equal(buff.bb[key], BOND.bb[key], `bb.${key} 两份对不上`);
});

test('bonds.json: 成员就是官方那 10 名干员（charId 逐个对得上）', () => {
  needData();
  const want = [
    ['折桠', 'char_4207_branch'], ['烈夏', 'char_194_leto'], ['真理', 'char_195_glassb'], ['乌啾', 'char_4224_turdus'],
    ['奥尔佳', 'char_4245_alga'], ['赫拉格', 'char_188_helage'], ['维伊', 'char_4226_veen'], ['怒潮凛冬', 'char_1051_headb2'],
    ['冻河', 'char_4244_tocka'], ['塔露拉', 'char_4247_oxi'],
  ];
  assert.equal(BOND.members.length, 10, '官方 10 名（普通形态各一个棋子）');
  assert.deepEqual(charIdsOf(BOND).slice().sort(), want.map((w) => w[1]).sort());
});

// ---------------------------------------------------------------------------------------------------------------------
// B. 战斗面

const RANGE = [[0, 0], [0, 1], [0, 2], [-1, 0], [-1, 1], [-1, 2], [1, 0], [1, 1], [1, 2]];
const op = (id, extra = {}) => chessRec({
  id, bonds: [BOND_ID], profession: 'WARRIOR', skill: null, rangeGrid: RANGE, ...extra,
  stats: { atk: 1000, maxHp: 10000, def: 0, res: 0, blockCnt: 2, ...(extra.stats || {}) },
});
/** 一个不会动、也不会打的假人（成员的攻击范围够不到第 10 行，所以没有人会自动打它）。 */
const dummy = enemyRec({ key: 'e_dummy', hp: 1e8, speed: 0, def: 0, res: 0 });
const DUMMY_TILE = [10, 5];
/** 第 12 行的一排 6 个格子：互相不抢格，攻击范围（身前 2 格）够不到 (10, 5)。 */
const MEMBER_TILES = [[12, 2], [12, 3], [12, 4], [12, 5], [12, 6], [12, 7]];

/**
 * 一个战场：`members` 名【乌萨斯】干员 + 1 名非成员（preciShip，用来断言“只对成员生效”）。
 * `layers` 是永久层数（临时层数由击倒叠加，测试里从 0 起）。
 */
function field({ members = 3, layers = 0, tiles = MEMBER_TILES, enemyPos = DUMMY_TILE, garrisons = [] } = {}) {
  const chess = {};
  const units = [];
  for (let i = 0; i < members; i++) {
    const id = `us${i}_a`;
    chess[id] = op(id);
    units.push({ chessId: id, row: tiles[i][0], col: tiles[i][1] });
  }
  // 特质（303 / 184 这类 SERVER_BATTLE_FIN 的转化件）挂到第 1 名成员身上：`u.def.raw.garrisonIds` 是战斗侧读的地方
  for (let i = 0; i < garrisons.length; i++) chess[`us${i}_a`].garrisonIds = [garrisons[i]];
  chess.out_a = op('out_a', { bonds: ['preciShip'] });
  units.push({ chessId: 'out_a', row: 12, col: 9 });
  const count = members;
  const tier = count >= 6 ? 2 : count >= 3 ? 1 : 0;
  const h = makeBattle({
    defs: { chess, enemies: { e_dummy: dummy } },
    units,
    bonds: { [BOND_ID]: { count, active: count >= 3, tier, layers } },
    enemies: [{ key: 'e_dummy', time: 0, pos: enemyPos }],
    hooks: [...ALL_HOOKS, 'hpDamage'],
    captureNoisy: true,
    timeLimit: 120, autoFinish: false, seed: 11,
    flags: { dpPerSec: 0, dpMax: 999 },
  });
  h.step(1);
  return h;
}

const ally = (h, chessId) => h.b.allyUnits.find((u) => u.defId === chessId) ?? null;
const foe = (h) => h.b.units.find((u) => u.side === 'enemy' && u.alive) ?? null;
/** 有效层数（模块的自省接口）：永久层数 + 临时层数。 */
const effLayers = (h) => MOD.effectiveLayers(h.b, 'p1');
const atkOf = (u) => u.s.atk;
const maxHpOf = (u) => u.s.maxHp;

test('① 一档（3 人）：攻击力 / 生命上限按 atk_base + atk_per_stack×层数 直接乘算', () => {
  const h = field({ members: 3, layers: 0 });
  const u = ally(h, 'us0_a');
  close(atkOf(u), 1000 * (1 + N('atk_base')), 1e-9, '0 层攻击力');
  close(maxHpOf(u), 10000 * (1 + N('hp_base')), 1e-9, '0 层生命上限');
  checkInvariants(h.b);
});

test('① 层数越高加成越高（同一名干员，10 层 vs 0 层）', () => {
  const low = field({ members: 3, layers: 0 });
  const high = field({ members: 3, layers: 10 });
  close(atkOf(ally(high, 'us0_a')) - atkOf(ally(low, 'us0_a')), 1000 * N('atk_per_stack') * 10, 1e-9, '攻击力随层数');
  close(maxHpOf(ally(high, 'us0_a')) - maxHpOf(ally(low, 'us0_a')), 10000 * N('hp_per_stack') * 10, 1e-9, '生命上限随层数');
});

test('非成员不吃①（只有【乌萨斯】干员）', () => {
  const h = field({ members: 3, layers: 5 });
  close(atkOf(ally(h, 'out_a')), 1000, 1e-9, '非成员攻击力保持 1000');
});

test('② 击倒其他单位 → 叠加 temp_bond_stack_cnt 层临时层数（一档 2 层），立刻反映到属性上', () => {
  const h = field({ members: 3, layers: 0 });
  const u = ally(h, 'us0_a');
  const before = atkOf(u);
  assert.equal(MOD.tempLayersOf(h.b, 'p1'), 0, '开战时应为 0');
  const e = foe(h);
  h.b.dealDamage(u, e, { amount: 1e9, type: 'true', canDodge: false });
  assert.equal(e.alive, false, '假人应被击倒（否则这条什么也没证明）');
  assert.equal(MOD.tempLayersOf(h.b, 'p1'), N('temp_bond_stack_cnt'), '一档 = temp_bond_stack_cnt 层');
  close(effLayers(h), N('temp_bond_stack_cnt'), 1e-9, '有效层数 = 临时层数');
  close(atkOf(u) - before, 1000 * N('atk_per_stack') * N('temp_bond_stack_cnt'), 1e-9, '临时层数立刻加成');
  // 临时层数不是永久层数：玩家身上的 bonds[id].layers 不动
  assert.equal(h.b.getPlayer('p1').bonds[BOND_ID].layers, 0, '临时层数不写进永久层数');
  checkInvariants(h.b);
});

test('② 六人档：叠的是 temp_bond_stack_cnt[power] 层（4 层）', () => {
  const h = field({ members: 6, layers: 0 });
  const u = ally(h, 'us0_a');
  const before = atkOf(u);
  h.b.dealDamage(u, foe(h), { amount: 1e9, type: 'true', canDodge: false });
  assert.equal(MOD.tempLayersOf(h.b, 'p1'), N('temp_bond_stack_cnt[power]'));
  close(atkOf(u) - before, 1000 * N('atk_per_stack') * N('temp_bond_stack_cnt[power]'), 1e-9, '4 层的加成');
});

test('② 非成员击倒不叠层', () => {
  const h = field({ members: 3, layers: 0 });
  h.b.dealDamage(ally(h, 'out_a'), foe(h), { amount: 1e9, type: 'true', canDodge: false });
  assert.equal(MOD.tempLayersOf(h.b, 'p1'), 0);
});

test('③ 六人档：成员受到的伤害按比例不立即结算，改为 10 秒生命流失（总量守恒）', () => {
  const h = field({ members: 6, layers: 0 });
  const u = ally(h, 'us0_a');
  const e = foe(h);
  const hp0 = u.hp;
  const amount = 1000;
  const ratio = N('damage_one_minus_base'); // 0 层 = 0.15
  h.b.dealDamage(e, u, { amount, type: 'phys', canDodge: false });
  const immediate = hp0 - u.hp;
  close(immediate, amount * (1 - ratio), 1e-6, '立刻结算的是 1 - 比例');
  h.run(N('bleed_duration') + 1);
  close(hp0 - u.hp, amount, 1e-3, '10 秒内总量等于原始伤害（守恒）');
  checkInvariants(h.b);
});

test('③ 层数越高，转化为流失的比例越高（封顶 damage_one_minus_max）', () => {
  const ratioAt = (layers) => {
    const h = field({ members: 6, layers });
    const u = ally(h, 'us0_a');
    const hp0 = u.hp;
    h.b.dealDamage(foe(h), u, { amount: 1000, type: 'phys', canDodge: false });
    return 1 - (hp0 - u.hp) / 1000;
  };
  const low = ratioAt(0), high = ratioAt(10);
  close(low, N('damage_one_minus_base'), 1e-6, '0 层');
  close(high, Math.min(N('damage_one_minus_max'), N('damage_one_minus_base') + N('damage_one_minus_per_stack') * 10), 1e-6, '10 层');
  assert.ok(high > low, '层数越高转化比例越高');
});

test('③ 伤害来源被击倒后不再流失生命', () => {
  const h = field({ members: 6, layers: 0 });
  const u = ally(h, 'us0_a');
  const e = foe(h);
  h.b.dealDamage(e, u, { amount: 1000, type: 'phys', canDodge: false });
  h.run(2); // 流失已经跑了几秒
  const mid = u.hp;
  assert.ok(mid < u.s.maxHp, '流失已经开始（否则这条什么也没证明）');
  // 用非成员补刀：成员补刀会触发②的临时层数，生命上限一变血量占比换算就会盖住流失的读数
  h.b.kill(e, ally(h, 'out_a')); // 伤害来源被击倒
  const afterKill = u.hp;
  const maxAfter = u.s.maxHp;
  h.run(6);
  close(u.s.maxHp, maxAfter, 1e-12, '生命上限在观察窗里没有变（否则读数会被换算盖住）');
  close(u.hp, afterKill, 1e-9, '来源倒下后剩余流失作废');
  assert.ok(afterKill >= mid);
});

test('③ true 伤害不转化（参照实现：c.dmg.type === \'true\' 直接跳过）', () => {
  const h = field({ members: 6, layers: 0 });
  const u = ally(h, 'us0_a');
  const hp0 = u.hp;
  h.b.dealDamage(foe(h), u, { amount: 1000, type: 'true', canDodge: false });
  close(hp0 - u.hp, 1000, 1e-9, 'true 伤害全额立刻结算');
  h.run(2);
  close(hp0 - u.hp, 1000, 1e-9, '之后也不补流失');
});

test('③ 每一笔伤害各自一条独立流失（refresh independent，不是共享队列）', () => {
  const h = field({ members: 6, layers: 0 });
  const u = ally(h, 'us0_a');
  const e = foe(h);
  const hp0 = u.hp;
  const ratio = N('damage_one_minus_base');
  h.b.dealDamage(e, u, { amount: 1000, type: 'phys', canDodge: false });
  h.b.dealDamage(e, u, { amount: 1000, type: 'phys', canDodge: false });
  close(hp0 - u.hp, 2 * 1000 * (1 - ratio), 1e-6, '两笔各自立刻结算 1−比例');
  const buffs = u.buffs.filter((b) => String(b.key).startsWith('bond:ursus:defer'));
  assert.ok(buffs.length >= 1, '同一来源的独立流失 buff（key 带来源 id）');
  h.run(N('bleed_duration') + 1);
  close(hp0 - u.hp, 2000, 1e-3, '两笔各自的流失都跑满 ⇒ 总量守恒');
});

test('③ 一档（3 人）没有这条效果：伤害全额立刻结算', () => {
  const h = field({ members: 3, layers: 0 });
  const u = ally(h, 'us0_a');
  const hp0 = u.hp;
  h.b.dealDamage(foe(h), u, { amount: 1000, type: 'phys', canDodge: false });
  close(hp0 - u.hp, 1000, 1e-9, '一档不转化');
});

test('③ 非成员受到的伤害不转化', () => {
  const h = field({ members: 6, layers: 0 });
  const out = ally(h, 'out_a');
  const hp0 = out.hp;
  h.b.dealDamage(foe(h), out, { amount: 1000, type: 'phys', canDodge: false });
  close(hp0 - out.hp, 1000, 1e-9, '非成员不转化');
});

test('④ 六人档：成员阻挡敌人期间，该敌人每秒受到 攻击力 ×(atk_scale_base + atk_scale_per_stack×层数) 法术伤害', () => {
  // 干员站在 (11, 5)，假人的位置压在它的格子边上，于是每 tick 都被判定为“被它阻挡”
  const h = makeBattle({
    defs: { chess: { us0_a: op('us0_a') }, enemies: { e_dummy: dummy } },
    units: [{ chessId: 'us0_a', row: 11, col: 5 }],
    bonds: { [BOND_ID]: { count: 6, active: true, tier: 2, layers: 0 } },
    enemies: [{ key: 'e_dummy', time: 0, pos: [10.55, 5] }],
    hooks: [...ALL_HOOKS, 'hpDamage'], captureNoisy: true,
    timeLimit: 120, autoFinish: false, seed: 11,
    flags: { dpPerSec: 0, dpMax: 999 },
  });
  h.step(1);
  const u = ally(h, 'us0_a');
  assert.ok(u.blocking && u.blocking.length > 0, '假人应被阻挡（否则这条什么也没证明）');
  h.run(4.5);
  const pulses = h.hooksOf('damaged').filter((c) => c.type === 'arts' && c.dmg && Array.isArray(c.dmg.tags) && c.dmg.tags.includes(BOND_TAG) && c.dmg.tags.includes('dot'));
  assert.ok(pulses.length >= 3, `每秒一次，4.5 秒至少 3 次，实际 ${pulses.length}`);
  const want = u.s.atk * (N('atk_scale_base') + N('atk_scale_per_stack') * 0);
  for (const c of pulses) close(c.amount, want, 0.02, '每次的伤害 = 攻击力 × 比例');
  checkInvariants(h.b);
});

test('④ 一档（3 人）没有这条效果', () => {
  const h = makeBattle({
    defs: { chess: { us0_a: op('us0_a') }, enemies: { e_dummy: dummy } },
    units: [{ chessId: 'us0_a', row: 11, col: 5 }],
    bonds: { [BOND_ID]: { count: 3, active: true, tier: 1, layers: 0 } },
    enemies: [{ key: 'e_dummy', time: 0, pos: [10.55, 5] }],
    hooks: [...ALL_HOOKS, 'hpDamage'], captureNoisy: true,
    timeLimit: 120, autoFinish: false, seed: 11,
    flags: { dpPerSec: 0, dpMax: 999 },
  });
  h.step(1);
  h.run(4.5);
  const pulses = h.hooksOf('damaged').filter((c) => c.type === 'arts' && c.dmg && Array.isArray(c.dmg.tags) && c.dmg.tags.includes(BOND_TAG) && c.dmg.tags.includes('dot'));
  assert.equal(pulses.length, 0, '一档不该有每秒法术伤害');
});

// ---------------------------------------------------------------------------------------------------------------------
// E. 战斗收尾：临时层数**不进永久层数**，只有 303 / 184 按 min(临时, 上限) 转（业主 2026-11-12 裁决）
//
// 业主实测「乌萨斯的临时层数怎么没有消失」——查清后是**误报**（裁决落在 ursus.js 的 install 注释里）：
//   · 临时层数只住本场战斗的 battleStore（随 battle 对象一起消失，Match 每场 new BattleClass ⇒ 不会跨回合残留）；
//   · 它**不进** player.bonds[id].layers、也不进 result.layerGains ⇒ 备战侧的层数一分不涨；
//   · 303/184 的转化是**故意**只搬 min(临时, 上限) 层（官方「转化 N 层」不是「清空」），剩下的留在这场战斗里。
// 下面三条守卫钉的就是这个口径（以前一条都没有，回归会静默）。

test('战斗结束后（不带 303/184）：永久层数一分不涨、layerGains 里没有乌萨斯（临时层数不外泄）', () => {
  const h = field({ members: 3, layers: 0 });
  const u = ally(h, 'us0_a');
  const before = h.b.getPlayer('p1').bonds[BOND_ID].layers;
  const temp = N('temp_bond_stack_cnt');
  h.b.dealDamage(u, foe(h), { amount: 1e9, type: 'true', canDodge: false });
  assert.equal(MOD.tempLayersOf(h.b, 'p1'), temp, '战斗中叠到临时层');
  close(effLayers(h), before + temp, 1e-9, '战斗中有效层数 = 永久 + 临时');
  h.b.forceEnd('forced');
  assert.equal(h.b.getPlayer('p1').bonds[BOND_ID].layers, before, '永久层数一分不涨');
  assert.equal((h.b.result().perPlayer.p1.layerGains || {})[BOND_ID] ?? 0, 0, 'layerGains 里没有乌萨斯');
  // 临时层数本身留在本场战斗的记账里（业主裁决：不清），但它不跨场：新的战斗从 0 起
  assert.equal(MOD.tempLayersOf(h.b, 'p1'), temp, '临时层数留在本场（不清）');
  const h2 = field({ members: 3, layers: before });
  assert.equal(MOD.tempLayersOf(h2.b, 'p1'), 0, '下一场战斗的临时层数从 0 起');
  checkInvariants(h.b);
  checkInvariants(h2.b);
});

test('战斗结束后（带 303 乌啾）：按 min(临时层数, 在场乌萨斯人数 × count) 转永久，layerGains 记这笔', () => {
  const h = field({ members: 3, layers: 0, garrisons: ['garrison_303_a'] });
  const u = ally(h, 'us0_a');
  // 直接灌 5 层临时层：可转化 = 3 名在场 × 1 = 3 ⇒ 只转 3 层
  MOD.addTempLayers(h.b, 'p1', 5);
  assert.equal(MOD.tempLayersOf(h.b, 'p1'), 5);
  h.b.forceEnd('forced');
  assert.equal(h.b.getPlayer('p1').bonds[BOND_ID].layers, 3, 'min(5, 3×1) = 3 层转永久');
  assert.equal((h.b.result().perPlayer.p1.layerGains || {})[BOND_ID], 3, 'layerGains 记这 3 层');
  assert.equal(MOD.tempLayersOf(h.b, 'p1'), 2, '转化后剩下的 2 层留在本场（不清，见业主裁决）');
  // 转化后：永久 3 层 + 没转走的 2 层临时 = 有效 5 层（①② 读的是有效层数）
  close(effLayers(h), 5, 1e-9, '有效层数 = 3 永久 + 2 临时');
  assert.ok(u);
  checkInvariants(h.b);
});

test('战斗结束后（带 184 折桠）：可转化层数是 count 本身（不乘人数）', () => {
  const h = field({ members: 3, layers: 0, garrisons: ['garrison_184_a'] });
  MOD.addTempLayers(h.b, 'p1', 5);
  h.b.forceEnd('forced');
  const count = 2; // garrison_184_a 的 bb.count
  assert.equal(h.b.getPlayer('p1').bonds[BOND_ID].layers, count, 'min(5, 2) = 2');
  assert.equal((h.b.result().perPlayer.p1.layerGains || {})[BOND_ID], count, 'layerGains 记 2 层');
  checkInvariants(h.b);
});
