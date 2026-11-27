// test/content/bonds_iberia.test.js — 官方 act3 核心盟约【伊比利亚】（iberiaShip）的验收测试。
//
// 语义照参照实现 regimen-code bonds/regimen.js 的 iberia()（296–334 行）：
//   · 每次造成伤害 → 目标挂「每秒 攻击力 × (dot_atk_scale_base .11 + per_stack .0006×层数) × dot层数」的持续法术伤害，
//     至多 10 层、持续 10 秒；同一来源 0.2 秒内只叠一次；
//   · 6 人档：dot ×2（同一条 buff 数值翻倍）、叠减速（-4%/层，最多 20 层 ⇒ -80%，10 秒）、每次伤害按概率弹射；
//   · 弹射伤害不能再弹射（tag iberia_p_damage），但仍照常刷 dot；
//   · 触发通道是 damaged（结算后），来源按 source → credit 回落；来源离线后按缓存的攻击力继续结算。
// 数据（data/bonds.json 的官方键）还没落地时，模块走 DEFAULTS = 官方值，所以这份测试不依赖数据侧。
// 跑法：node --test test/content/bonds_iberia.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, chessRec, enemyRec, checkInvariants, ALL_HOOKS } from '../helpers/battleHarness.js';

const BOND_ID = 'iberiaShip';
const SPEED_MOVE = 'act3autochess_bond_eff_iberia[enemy][speed].move_speed';
const SPEED_DURATION = 'act3autochess_bond_eff_iberia[enemy][speed].speed_duration';
const SPEED_MAX_STACK = 'act3autochess_bond_eff_iberia[enemy][speed].max_stack_cnt';
const OFFICIAL = {
  dot_duration: 10, dot_atk_scale_base: 0.11, dot_atk_scale_per_stack: 0.0006,
  power_bond_char_cnt: 6, prob_base: 0.2, prob_per_stack: 0, range_radius: 1.7, atk_scale: 3,
  [SPEED_MOVE]: -0.04, [SPEED_DURATION]: 10, [SPEED_MAX_STACK]: 20,
};
const DATA = JSON.parse(readFileSync(new URL('../../data/bonds.json', import.meta.url), 'utf8'));
const BOND = DATA[BOND_ID] ?? null;
const close = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} expected ${b}, got ${a}`);

const MOD = await import(new URL('../../server/sim/content/bonds/iberia.js', import.meta.url));
const withRoll = (value, fn) => { MOD.deps.roll = typeof value === 'function' ? value : () => value; try { return fn(); } finally { MOD.deps.roll = null; } };

const op = (id, extra = {}) => chessRec({
  id, bonds: [BOND_ID], profession: 'WARRIOR', skill: null, rangeGrid: [[0, 0], [0, 1]], ...extra,
  stats: { atk: 1000, maxHp: 10000, def: 0, res: 0, blockCnt: 2, ...(extra.stats || {}) },
});
const dummy = enemyRec({ key: 'e_dummy', hp: 1e8, speed: 0, def: 0, res: 0 });
const B = (count, layers = 0) => ({ count, active: count >= 3, tier: count >= 6 ? 2 : 1, layers });

function field({ members = 3, layers = 0, enemies = 1, atk = 1000 } = {}) {
  const chess = {};
  const units = [];
  for (let i = 0; i < members; i++) {
    const id = `ib${i}_a`;
    chess[id] = op(id, { stats: { atk, maxHp: 10000, def: 0, res: 0, blockCnt: 2 } });
    units.push({ chessId: id, row: 12, col: 2 + i });
  }
  const h = makeBattle({
    defs: { chess, enemies: { e_dummy: dummy } },
    units,
    bonds: { [BOND_ID]: B(members, layers) },
    enemies: Array.from({ length: enemies }, (_, i) => ({ key: 'e_dummy', time: 0, pos: [10, 4 + i] })),
    hooks: [...ALL_HOOKS],
    captureNoisy: true,
    timeLimit: 120, autoFinish: false, seed: 31,
    flags: { dpPerSec: 0, dpMax: 999 },
  });
  h.step(1);
  return h;
}

const member = (h, id = 'ib0_a') => h.b.allyUnits.find((u) => u.defId === id) ?? null;
const foes = (h) => h.b.units.filter((u) => u.side === 'enemy' && u.alive);
const DOT_KEY = (id) => 'bond:iberia:dot:' + id;
const dotOn = (e, sourceId) => e.buffs.find((b) => b.key === DOT_KEY(sourceId)) ?? null;
const slowOn = (e) => e.buffs.find((b) => b.key === 'bond:iberia:slow') ?? null;
const hit = (h, source, target, amount = 100, type = 'phys', extra = {}) => h.b.dealDamage(source, target, { amount, type, canDodge: false, ...extra });

test('数据落地后自动生效：官方键（dot_atk_scale_base / prob_base / 速度三键 / 阈值 3-6）与官方一致', () => {
  if (!BOND || typeof BOND.bb?.dot_atk_scale_base !== 'number') return;
  assert.deepEqual(BOND.thresholds, [3, 6], '官方 bondPhaseCountList [3,6]');
  for (const [k, v] of Object.entries(OFFICIAL)) assert.equal(BOND.bb[k], v, `bb.${k}`);
});

test('一档（3 人）：每次造成伤害挂 dot —— 每层每秒 = 攻击力 × (base + per×层数)，10 秒', () => {
  const h = field({ members: 3, layers: 0 });
  const src = member(h), e = foes(h)[0];
  hit(h, src, e);
  const dot = dotOn(e, src.id);
  assert.ok(dot, '挂上 dot');
  assert.equal(dot.stacks, 1, '第一次 = 1 层');
  assert.equal(dot.maxStacks, 10, '至多 10 层');
  assert.equal(dot.duration, OFFICIAL.dot_duration, '持续 10 秒');
  const hp0 = e.hp;
  h.run(1.2);
  const perTick = 1000 * (OFFICIAL.dot_atk_scale_base + OFFICIAL.dot_atk_scale_per_stack * 0) * 1;
  close(hp0 - e.hp, perTick, 0.02, '1 秒一跳 = 攻击力 × 比例 × 层数');
  h.run(10);
  assert.equal(dotOn(e, src.id), null, '10 秒后 dot 到期');
  checkInvariants(h.b);
});

test('层数随命中累加（至多 10 层），10 层时每秒伤害 = 比例 × 10', () => {
  const h = field({ members: 3, layers: 0 });
  const src = member(h), e = foes(h)[0];
  for (let i = 0; i < 5; i++) { hit(h, src, e); h.run(0.25); }
  assert.equal(dotOn(e, src.id).stacks, 5, '5 次命中 = 5 层');
  for (let i = 0; i < 20; i++) { hit(h, src, e); h.run(0.25); }
  assert.equal(dotOn(e, src.id).stacks, 10, '封顶 10 层');
  const hp0 = e.hp;
  h.run(1.05);
  const per = 1000 * (OFFICIAL.dot_atk_scale_base + OFFICIAL.dot_atk_scale_per_stack * 0) * 10;
  close(hp0 - e.hp, per, 0.02, '10 层的每秒伤害 = 比例 × 10');
});

test('同一来源 0.2 秒内只叠一次（原生 :cd: 防刷），不同来源各一条 dot', () => {
  const h = field({ members: 3 });
  const a = member(h, 'ib0_a'), b = member(h, 'ib1_a'), e = foes(h)[0];
  hit(h, a, e); hit(h, a, e); hit(h, a, e);
  assert.equal(dotOn(e, a.id).stacks, 1, '同源同 0.2 秒 = 1 层');
  hit(h, b, e);
  assert.ok(dotOn(e, b.id), '另一个来源自己一条 dot（key 带来源 id）');
  assert.equal(dotOn(e, a.id).stacks, 1);
});

test('6 人档：dot ×2（同一条 buff，不是额外一条）+ 叠减速 -4%/层（最多 -80%，10 秒）', () => {
  const h = field({ members: 6, layers: 0 });
  const src = member(h), e = foes(h)[0];
  hit(h, src, e);
  assert.equal(e.buffs.filter((x) => String(x.key).indexOf('bond:iberia:dot:') === 0).length, 1, '仍然只有一条 dot');
  const hp0 = e.hp;
  h.run(1.05);
  const per = 1000 * (OFFICIAL.dot_atk_scale_base + OFFICIAL.dot_atk_scale_per_stack * 0) * 1 * 2;
  close(hp0 - e.hp, per, 0.02, '6 人档：dot ×2');
  const slow1 = slowOn(e);
  assert.ok(slow1, '6 人档叠减速');
  close(slow1.mods.moveMul, 1 + OFFICIAL[SPEED_MOVE] * 1, 1e-9, '第 1 层');
  for (let i = 0; i < 30; i++) { hit(h, src, e); h.run(0.25); }
  const slow = slowOn(e);
  assert.equal(slow.data.count, OFFICIAL[SPEED_MAX_STACK], '减速层数封顶 20');
  close(slow.mods.moveMul, 0.2, 1e-9, '最慢 -80%');
  assert.equal(slow.duration, OFFICIAL[SPEED_DURATION], '持续 10 秒');
});

test('弹射：prob_base .20 × 层数 → 弹到 range_radius 内的另一个敌人，atk × atk_scale 法术；不命中时不弹', () => {
  const h = field({ members: 6, enemies: 3 });
  const src = member(h), e = foes(h)[0];
  withRoll(0.99, () => hit(h, src, e));
  assert.equal(h.hooksOf('damaged').filter((c) => (c.dmg?.tags ?? []).includes('iberia_p_damage')).length, 0, '没进概率则不弹');
  h.run(0.25); // 同源 0.2 秒去重会连弹射一起挡掉，所以隔开再打（参照实现的 :cd: 也是整条 handler 的门）
  withRoll(0, () => hit(h, src, e));
  const bounces = h.hooksOf('damaged').filter((c) => (c.dmg?.tags ?? []).includes('iberia_p_damage'));
  assert.equal(bounces.length, 1, '弹射一次');
  const c = bounces[0];
  assert.equal(c.type, 'arts', '法术伤害');
  close(c.amount, 1000 * OFFICIAL.atk_scale, 0.02, '攻击力 × atk_scale');
  assert.notEqual(c.target, e, '弹到别的敌人');
});

test('弹射伤害不能再弹射（tag iberia_p_damage 挡住），但仍照常刷 dot', () => {
  const h = field({ members: 6, enemies: 3 });
  const src = member(h), e = foes(h)[0];
  withRoll(0, () => hit(h, src, e));
  const bounces = h.hooksOf('damaged').filter((c) => (c.dmg?.tags ?? []).includes('iberia_p_damage'));
  assert.equal(bounces.length, 1, '只弹了一次（弹射伤害本身没有再弹）');
  const bounced = bounces[0].target;
  assert.ok(dotOn(bounced, src.id), '被弹射的目标也吃到了 dot（它进 handler 后只跳过「再弹」）');
  assert.ok(bounced.hp < 1e8, '被弹到的目标掉了血');
});

test('来源离线后 dot 继续按缓存的攻击力结算；来源在第一次结算前就死则不结算', () => {
  const h = field({ members: 3 });
  const src = member(h), e = foes(h)[0];
  hit(h, src, e);
  h.run(1.05);
  assert.equal(dotOn(e, src.id).data.atkCache, 1000, '第一跳缓存了攻击力');
  h.b.kill(src, null);
  const hp0 = e.hp;
  h.run(1.05);
  const per = 1000 * (OFFICIAL.dot_atk_scale_base + OFFICIAL.dot_atk_scale_per_stack * 0) * 1;
  close(hp0 - e.hp, per, 0.05, '来源离线后仍按缓存攻击力跳');
  const h2 = field({ members: 3 });
  const src2 = member(h2), e2 = foes(h2)[0];
  hit(h2, src2, e2);
  h2.b.kill(src2, null);
  const hp20 = e2.hp;
  h2.run(1.2);
  assert.equal(h2.hooksOf('damaged').filter((c) => c.target === e2 && (c.dmg?.tags ?? []).includes('dot')).length, 0, '没有缓存 ⇒ 不结算');
  close(e2.hp, hp20, 1e-9);
});

test('排除：addition / hpLoss 的伤害与 element 类型不触发；无来源伤害按 credit 回落', () => {
  const h = field({ members: 3 });
  const src = member(h), e = foes(h)[0];
  hit(h, src, e, 100, 'phys', { tags: ['addition'] });
  assert.equal(dotOn(e, src.id), null, 'addition 不触发');
  hit(h, src, e, 100, 'phys', { tags: ['hpLoss'] });
  assert.equal(dotOn(e, src.id), null, 'hpLoss 不触发');
  hit(h, src, e, 100, 'element');
  assert.equal(dotOn(e, src.id), null, 'element 不触发');
  hit(h, src, e, 100, 'arts', { sourceless: true });
  assert.ok(dotOn(e, src.id), 'credit 回落：仍按这名成员挂 dot');
});
