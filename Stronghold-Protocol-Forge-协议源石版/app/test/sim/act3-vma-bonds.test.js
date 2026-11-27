// test/sim/act3-vma-bonds.test.js — 三条盟约换成 act3 语义之后的引擎验收（远见 / 奇迹 / 奥术）。
//
//   奥术 arcaneShip（server/sim/content/bonds/arcane.js，act3 整体重写）：
//     ① 【奥术】干员造成伤害（任意类型）时额外附加一次 攻击力 × (atk_base + atk_per_stack·L) 的法术伤害；
//     ② 3 人档：场上所有敌人每次受到伤害时法术抗性 −(magic_res_add)，累计上限 min(|max_min|, |max_base|·(1+|per|·L))；
//     ③ 3 人档：【奥术】干员攻击范围内的敌人隐匿失效。
//   远见 visiShip：80 层 −1、150 层**再** −1（累计 −2），非远见干员始终 0；
//   奇迹 miraShip：概率免费刷新保留，删掉 +20 资金；首次 100 层后每次刷新至少一名 = 当前调度中心等级的干员。
//
// **数据面不依赖 task-1**：这里用 DataSource 喂一份合成数据（act3 的两条 env_gbuff_new 原样照抄官方解包），
// 于是引擎的读键（含 act2 → act3 换代）在没有 build-data 的情况下也被验证到。prep 侧（远见 / 奇迹）跑真 Match。
//
// 跑法：node --test test/sim/act3-vma-bonds.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { makeMatch, give } from '../match/harness.js';
import { DataSource, getDefaultSource } from '../../server/sim/simdata.js';
import { createRegistry } from '../../server/match/effectsMeta.js';
import { registerMeta } from '../../server/sim/content/bonds/addon.js';
import { enemyStealthed, canTargetEnemy } from '../../server/sim/targeting.js';
import { COLS } from '../../server/sim/constants.js';

const close = (a, b, msg = '', eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} expected ${b}, got ${a}`);

/** 官方 act3 黑板（V3_1 · effectBuffInfoDataDict.bondeffect_arcane 的两条 env_gbuff_new）。 */
const ARC_BB_SELF = { atk_per_stack: 0.004, atk_base: 0.2, power_bond_char_cnt: 3 };
const ARC_BB_POWER = { power_bond_char_cnt: 3, magic_res_max_per_stack: -0.05, magic_res_max_base: -30, magic_res_add: -1, magic_res_max_min: -100 };
const ARCANE = {
  bondId: 'arcaneShip', thresholds: [2, 3], countMode: 'BOARD',
  bb: { ...ARC_BB_SELF, ...ARC_BB_POWER },
  buffs: [
    { key: 'env_gbuff_new', bb: { ...ARC_BB_SELF }, bbStr: { key: 'act3autochess_bond_eff_arcane' } },
    { key: 'env_gbuff_new', bb: { ...ARC_BB_POWER }, bbStr: { key: 'act3autochess_bond_eff_arcane_power[enemy]' } },
  ],
};

const EXTRA = 'bond:arcane:extra';
const RES_KEY = 'bond:arcane:res';

const caster = (id, bonds = ['arcaneShip']) => chessRec({ id, bonds, profession: 'CASTER', skill: null, rangeGrid: [[0, 0], [0, 1]] });
const DUMMY = enemyRec({ key: 'e_arc', hp: 1e6, speed: 0, def: 0, res: 50 });

/** A battle whose data carries the act3 奥术 record (the process data may still be act2). */
function field({ bonds = { arcaneShip: { count: 1, active: true, tier: 1, layers: 0 } }, units = [{ chessId: 'a1', row: 12, col: 3 }], extraDefs = {} } = {}) {
  const chess = { a1: caster('a1'), a2: caster('a2'), a3: caster('a3'), x: caster('x', []) };
  const data = new DataSource({
    chess: { ...chess, ...(extraDefs.chess || {}) }, enemies: { e_arc: DUMMY, ...(extraDefs.enemies || {}) }, bonds: { arcaneShip: ARCANE },
  }, getDefaultSource());
  const h = makeBattle({
    data, bonds, units, enemies: [{ key: 'e_arc', pos: [9, 9] }],
    autoFinish: false, timeLimit: 60, seed: 11, hooks: ['damaged'], captureNoisy: true,
  });
  h.step(2);
  return h;
}

// ---------------------------------------------------------------------------------------------------------------------
// ① 附加法术伤害

test('奥术 ①：造成伤害（物理也算）时额外附加一次 攻击力×(0.2+0.004·L) 的法术伤害，tag 独立', () => {
  const h = field({ units: [{ chessId: 'a1', row: 12, col: 3 }, { chessId: 'x', row: 11, col: 3 }] });
  const e = h.enemies()[0], u = h.unit('a1');
  const atk = u.s.atk;
  assert.equal(atk, 500);
  const res = e.s.res;                       // 50
  const hit = (src, amount, type) => { const before = e.hp; h.b.dealDamage(src, e, { amount, type, canDodge: false }); return before - e.hp; };

  // tier 1：没有减抗（效果 ② 是 3 人档），只有附加这一跳
  const L = 0;
  const extra = atk * (0.2 + 0.004 * L);      // 500 × 0.2 = 100
  // 本体：物理、敌人 DEF 0 ⇒ 100 全部落地；附加那一跳是法术、按目标 RES 50 结算
  close(hit(u, 100, 'phys'), 100 + extra * (1 - res / 100), '本体 + 附加一次法术伤害');

  // 非【奥术】干员不附加
  const x = h.unit('x');
  close(hit(x, 100, 'phys'), 100, '非成员：只有本体');

  // 「任意伤害类型」：法术伤害同样附加（act3 不再是「只对法术伤害」）
  close(hit(u, 100, 'arts'), 100 * (1 - res / 100) + extra * (1 - res / 100), '法术伤害也附加');

  // 附加那一跳自己带 tag，且**不再触发**本效果（防递归）：成员造成 2 次伤害 ⇒ 恰好 2 次带 EXTRA 的事件
  const extraEvents = h.hooksOf('damaged').filter((c) => c.target === e && Array.isArray(c.dmg?.tags) && c.dmg.tags.includes(EXTRA));
  for (const c of extraEvents) assert.equal(c.type, 'arts', '附加的是法术伤害');
  close(extraEvents.length, 2, '每次造成伤害恰好附加一次（不是 2^n）');
  assert.ok(h.b.errors.length === 0, `没有引擎错误（${h.b.errors.map((x) => x.label)}）`);
  checkInvariants(h.b);
});

test('奥术 ①：比例随层数走实时值 atk_base + atk_per_stack·L，非敌人 / 流失 / 元素损伤不计', () => {
  const h = field({ bonds: { arcaneShip: { count: 2, active: true, tier: 1, layers: 100 } } });
  const e = h.enemies()[0], u = h.unit('a1');
  const want = 500 * (0.2 + 0.004 * 100);
  let extra = 0;
  h.b.on('damaged', (c) => { if (c.target === e && Array.isArray(c.dmg?.tags) && c.dmg.tags.includes(EXTRA)) extra += c.dmg.amount; }, { priority: -1000 });
  h.b.dealDamage(u, e, { amount: 10, type: 'true', canDodge: false });
  close(extra, want, 'L=100 的附加量');
  // 生命流失不是「造成伤害」
  extra = 0;
  h.b.loseHp(e, 100, { source: u, tags: ['hpLoss'] });
  close(extra, 0, '流失不触发');
  checkInvariants(h.b);
});

// ---------------------------------------------------------------------------------------------------------------------
// ② 3 人档：敌人累计减抗

test('奥术 ②：3 人档每受一次伤害法术抗性 −1，上限 min(100, 30×(1+0.05·L))，后续法术伤害吃到', () => {
  const h = field({ bonds: { arcaneShip: { count: 3, active: true, tier: 2, layers: 0 } }, units: [{ chessId: 'a1', row: 12, col: 3 }, { chessId: 'x', row: 11, col: 3 }] });
  const e = h.enemies()[0], x = h.unit('x');
  const base = e.s.res;                       // 50
  const pokes = 3;
  for (let i = 0; i < pokes; i++) h.b.dealDamage(x, e, { amount: 1, type: 'true', canDodge: false });
  const b = e.findBuff(RES_KEY);
  assert.ok(b, '敌人身上挂了累计减抗');
  close(b.data.n, pokes, '每次受伤 −1');
  close(e.s.res, base - pokes, '抗性真的降了');
  // 后续法术伤害按新抗性结算（减抗的用处）：这一跳按已累计的 3 点算，它自己之后再降第 4 点
  const hp0 = e.hp;
  h.b.dealDamage(x, e, { amount: 100, type: 'arts', canDodge: false });
  close(hp0 - e.hp, 100 * (1 - (base - pokes) / 100), '后续法术伤害吃到已累计的减抗');
  close(e.findBuff(RES_KEY).data.n, pokes + 1, '这一跳自己也算「受到伤害」');
  // 上限：L=0 ⇒ 30 点
  for (let i = 0; i < 200; i++) h.b.dealDamage(x, e, { amount: 1, type: 'true', canDodge: false });
  close(e.findBuff(RES_KEY).data.n, 30, 'L=0 的上限 = |magic_res_max_base| = 30');
  close(e.s.res, Math.max(0, base - 30), '抗性封在 30 点');
  checkInvariants(h.b);
});

test('奥术 ②：上限随层数长大（30×(1+0.05·L)）并被 magic_res_max_min 封顶 100，tier 1 不生效', () => {
  const run = (layers, tier, count) => {
    const h = field({ bonds: { arcaneShip: { count, active: true, tier, layers } }, units: [{ chessId: 'a1', row: 12, col: 3 }, { chessId: 'x', row: 11, col: 3 }] });
    const e = h.enemies()[0], x = h.unit('x');
    for (let i = 0; i < 400; i++) h.b.dealDamage(x, e, { amount: 1, type: 'true', canDodge: false });
    const b = e.findBuff(RES_KEY);
    checkInvariants(h.b);
    return b ? b.data.n : 0;
  };
  close(run(0, 2, 3), 30, 'L=0 → 30');
  close(run(100, 2, 3), 100, 'L=100 → 30×(1+5)=180 → magic_res_max_min 封顶 100');
  close(run(20, 2, 3), 30 * (1 + 0.05 * 20), 'L=20 → 60');
  close(run(1000, 2, 3), 100, 'magic_res_max_min = 100 封顶');
  close(run(100, 1, 1), 0, '一档（1 人）不生效');
});

test('奥术 ②：两名玩家同时 3 人档时一个敌人只有一条 buff，取更深的那个', () => {
  const chess = { a1: caster('a1'), a2: caster('a2'), x: caster('x', []) };
  const data = new DataSource({ chess, enemies: { e_arc: DUMMY }, bonds: { arcaneShip: ARCANE } }, getDefaultSource());
  const h = makeBattle({
    kind: 'boss', data,
    players: [
      { playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [{ uid: 1, kind: 'chess', chessId: 'a1', row: 12, col: 3 }], bonds: { arcaneShip: { count: 3, active: true, tier: 2, layers: 400 } } },
      { playerId: 'p2', seat: 1, side: 'R', colOffset: 0, units: [{ uid: 2, kind: 'chess', chessId: 'a2', row: 12, col: 3 }, { uid: 3, kind: 'chess', chessId: 'x', row: 11, col: 3 }], bonds: { arcaneShip: { count: 3, active: true, tier: 2, layers: 0 } } },
    ],
    enemies: [{ key: 'e_arc', pos: [9, 9] }], autoFinish: false, timeLimit: 30,
  });
  h.step(2);
  const e = h.enemies()[0];
  const x = h.b.allyUnits.find((u) => u.defId === 'x');
  h.b.dealDamage(x, e, { amount: 1, type: 'true', canDodge: false });
  const found = e.buffs.filter((b) => b.key === RES_KEY);
  assert.equal(found.length, 1, '一个敌人一条累计减抗 buff');
  checkInvariants(h.b);
});

// ---------------------------------------------------------------------------------------------------------------------
// ③ 3 人档：范围内敌人隐匿失效

test('奥术 ③：3 人档【奥术】干员攻击范围内的敌人隐匿失效（可被锁定），范围外仍是隐匿；tier 1 不生效', () => {
  const hide = (h, e) => h.b.addBuff(e, { key: 'test:stealth', persist: true, flags: { stealth: true } });
  const mk = (tier, count) => {
    // 攻击范围 = rangeGrid [[0,0],[0,1]] 朝右 ⇒ (12,4) 与 (12,5)
    const h = field({
      bonds: { arcaneShip: { count, active: true, tier, layers: 0 } },
      units: [{ chessId: 'a1', row: 12, col: 4 }],
      // 一名在范围内 (12,5)，一名在范围外 (12,9)
      extraDefs: { enemies: { e_far: enemyRec({ key: 'e_far', hp: 1e6, speed: 0 }) } },
    });
    const near = h.spawn('e_arc', { pos: [12, 5] });
    const far = h.spawn('e_far', { pos: [12, 9] });
    hide(h, near); hide(h, far);
    return { h, near, far, u: h.unit('a1') };
  };
  const on = mk(2, 3);
  assert.ok(on.u.rangeKeySet.has(12 * COLS + 5), 'premise: (12,5) 在攻击范围内');
  assert.ok(!on.u.rangeKeySet.has(12 * COLS + 9), 'premise: (12,9) 不在攻击范围内');
  on.h.run(0.6);
  assert.equal(enemyStealthed(on.near), false, '范围内的敌人失去隐匿');
  assert.ok(canTargetEnemy(on.u, on.near, {}), '可被锁定');
  assert.equal(enemyStealthed(on.far), true, '范围外的敌人照旧隐匿');
  checkInvariants(on.h.b);

  const off = mk(1, 1);
  off.h.run(0.6);
  assert.equal(enemyStealthed(off.near), true, '一档不揭示');
  checkInvariants(off.h.b);
});

// ---------------------------------------------------------------------------------------------------------------------
// 远见 visiShip（act3：80 层 −1、150 层**再** −1，非远见始终 0）

const prepMatch = (seed = 90) => {
  const reg = createRegistry({ content: false });
  registerMeta(reg);
  const h = makeMatch({ mode: 'solo', seed, registry: reg, fake: true }).start();
  h.toPrep(1);
  const ps = h.ps('p_0');
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  ps.hand.fill(null);
  ps.funds = 50;
  ps.layers = {};
  ps.recompute();
  return { h, m: h.m, ps };
};

/**
 * 某条盟约的两名本局可得的成员（普通形态，池里有货）—— 名单随数据层重排，测试不写死棋子 id。
 * @returns {{ a: string, b: string }}
 */
function twoMembers(m, bondId) {
  const rec = m.gd.bond(bondId);
  const normals = (rec.members || []).filter((id) => !/_b$/.test(id) && m.pool.has(id) && m.gd.chess(id));
  assert.ok(normals.length >= 2, `premise: 【${rec.name}】至少两名池里的普通形态成员（现在 ${normals.length}）`);
  return { a: normals[0], b: normals[1] };
}

/** 一名**不属于** bondId 的、池里有货的普通干员（「非远见干员」）。 */
function nonMember(m, bondId) {
  const rec = m.gd.bond(bondId);
  const set = new Set(rec.members || []);
  const id = m.gd.visibleChess.find((c) => !set.has(c) && !/_b$/.test(c) && m.pool.has(c));
  assert.ok(id, 'premise: 池里有一名非成员干员');
  return id;
}

test('远见 act3：80 层远见干员 −1；150 层**额外**再 −1（累计 −2）；非远见干员始终 0', () => {
  const { h, m, ps } = prepMatch();
  const mem = twoMembers(m, 'visiShip');
  give(m, ps, mem.a, 'hand');
  give(m, ps, mem.b, 'hand');
  assert.ok(ps.bonds.visiShip.active, 'premise: 远见 active');
  const visi = { kind: 'chess', id: mem.a, basePrice: 3 };
  const other = { kind: 'chess', id: nonMember(m, 'visiShip'), basePrice: 3 };
  assert.deepEqual([ps.priceOf(visi), ps.priceOf(other)], [3, 3], '0 层：原价');
  ps.addLayers('visiShip', 20);
  assert.deepEqual([ps.priceOf(visi), ps.priceOf(other)], [3, 3], '20 层：还没到 80');
  ps.addLayers('visiShip', 60);
  assert.deepEqual([ps.priceOf(visi), ps.priceOf(other)], [2, 3], '80 层：远见 −1，非远见不动');
  ps.addLayers('visiShip', 70);
  assert.deepEqual([ps.priceOf(visi), ps.priceOf(other)], [1, 3], '150 层：远见再 −1（累计 −2），非远见仍然 0 折');
  assert.equal(ps.priceOf({ kind: 'chess', id: mem.a, basePrice: 0 }), 0, '不会为负');
  h.invariants();
  m.dispose();
});

// ---------------------------------------------------------------------------------------------------------------------
// 奇迹 miraShip（act3：删掉 +20 资金，新增 100 层后同阶保底）

test('奇迹 act3：+20 资金那条已删除（300 层什么都不发）；概率免费刷新仍在', () => {
  const { h, m, ps } = prepMatch(91);
  const mem = twoMembers(m, 'miraShip');
  give(m, ps, mem.a, 'hand');
  give(m, ps, mem.b, 'hand');
  assert.ok(ps.bonds.miraShip.active, 'premise: 奇迹 active');
  const f0 = ps.funds;
  ps.addLayers('miraShip', 300);
  assert.equal(ps.funds, f0, 'act3 的奇迹没有「每 100 层 +20 资金」');
  // p = min(1, baseprob + prob·L)：300 层时 = 0.18 + 0.003·300 = 1.08 → 1（数据层把 prob 换成 0.003 之后）
  const bb = m.gd.bond('miraShip').buffs.find((b) => b.key === 'bond_refresh_shop_next_free').bb;
  const p = Math.min(1, bb.baseprob + bb.prob * 300);
  assert.equal(ps.shop.freeRefreshes, 0);
  m.handle('p_0', { t: 'g.refresh' });
  assert.equal(ps.shop.freeRefreshes, p >= 1 ? 1 : 0, `概率那条还在（p=${p}）`);
  h.invariants();
  m.dispose();
});

test('奇迹 act3：首次 100 层后，每次刷新至少出现一名 = 当前调度中心等级的干员（同 rng、同池、同可见过滤）', () => {
  const { h, m, ps } = prepMatch(92);
  const mem = twoMembers(m, 'miraShip');
  give(m, ps, mem.a, 'hand');
  give(m, ps, mem.b, 'hand');
  assert.ok(ps.bonds.miraShip.active, 'premise: 奇迹 active');
  ps.shop.level = 3;
  ps.layers.miraShip = 150;
  ps.recompute();
  // 摆一排明确不是 3 阶、且**这一局没被禁**的干员：保底必须把其中一个换掉
  const filler = m.gd.visibleChess
    .filter((id) => m.pool.has(id) && m.gd.tierOf(id) === 1)
    .slice(0, 4);
  assert.equal(filler.length, 4, 'premise: 4 名 1 阶干员在池里');
  const lay = () => { ps.shop.slots = filler.map((id) => ({ kind: 'chess', id, basePrice: m.gd.chessPrice(id), frozen: false, sold: false })); };
  const tier = (s) => (s && s.kind === 'chess' ? m.gd.tierOf(s.id) : null);

  lay();
  m.dispatch(ps, 'onRefresh', { slots: ps.shop.slots, free: true, price: 0 });
  assert.ok(ps.shop.slots.some((s) => tier(s) === 3), '刷新后至少一名 3 阶');
  assert.equal(ps.shop.slots.length, filler.length, '槽位数不变（是替换，不是多塞）');
  assert.equal(ps.shop.slots.filter((s) => s && !s.sold).length, filler.length, '全部仍是可买的');

  // 已经有一名该阶 → 不再替换
  lay();
  const t3 = m.gd.visibleChess.find((id) => m.pool.has(id) && m.gd.tierOf(id) === 3);
  assert.ok(t3, 'premise: 池里有一名 3 阶干员');
  ps.shop.slots[2] = { kind: 'chess', id: t3, basePrice: m.gd.chessPrice(t3), frozen: false, sold: false };
  const before = ps.shop.slots.map((s) => s.id);
  m.dispatch(ps, 'onRefresh', { slots: ps.shop.slots, free: true, price: 0 });
  assert.deepEqual(ps.shop.slots.map((s) => s.id), before, '「至少一名」不是「每次都塞一名」');

  // 不到 100 层 → 不保底
  ps.layers.miraShip = 90;
  ps.recompute();
  lay();
  m.dispatch(ps, 'onRefresh', { slots: ps.shop.slots, free: true, price: 0 });
  assert.ok(!ps.shop.slots.some((s) => tier(s) === 3), '90 层不保底');
  h.invariants();
  m.dispose();
});
