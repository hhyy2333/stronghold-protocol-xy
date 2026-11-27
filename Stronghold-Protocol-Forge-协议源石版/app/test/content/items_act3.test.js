// test/content/items_act3.test.js — act3 装备的战斗面（server/sim/content/items/act3.js，11 件）。
//
// 每件都用**合成干员 + 木桩敌人**断言具体数字（不是「有生效」）；另外覆盖三件同场、普通 + 精锐同时带、
// 以及「卸下再装」（installItem / grant.dispose / 再 installItem）三条交叉场景。
// 跑法：node --test test/content/items_act3.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { installItem } from '../../server/sim/content/items/battle.js';
import { tempLayersOf } from '../../server/sim/content/bonds/ursus.js';

const A_id = (k) => `chess_item_${k}_e_a`;
const B_id = (k) => `chess_item_${k}_e_b`;
const close = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} ≠ ${b}`);

/** 合成干员：2000 HP / 500 ATK / 200 DEF / 10 RES / ASPD 100 / 1 s 攻击 / 射程 身前 2 格。 */
function op(id, o = {}) {
  return chessRec({
    id, profession: o.profession ?? 'WARRIOR', bonds: o.bonds ?? [], tier: o.tier ?? 1, golden: !!o.golden,
    rangeGrid: o.range ?? [[0, 0], [0, 1], [0, 2]],
    stats: { maxHp: 2000, atk: 500, def: 200, res: 10, aspd: 100, bat: 1, respawnTime: 20, spRecovery: 1, blockCnt: 2, ...(o.stats || {}) },
    skill: o.skill === null ? null : { spCost: 60, duration: 5, initSp: 0, ...(o.skill || {}) },
  });
}
const dummy = (key = 'e_d', o = {}) => enemyRec({ key, hp: 1e7, speed: 0, ...o });

function fight({ ops = { t_op: op('t_op') }, units, foes = [], enemies = {}, bonds, setup } = {}) {
  const h = makeBattle({
    defs: { chess: ops, enemies: { e_d: dummy(), ...enemies } },
    units, bonds, setup,
    enemies: foes.map(([r, c, key]) => ({ key: key ?? 'e_d', pos: [r, c] })),
    timeLimit: 999, autoFinish: false,
  });
  h.step(1); // 初始部署（技能运行时 / 部署类装备 / 敌人都在这一步就位）
  return h;
}
const unit = (h, id = 't_op') => h.b.allyUnits.find((u) => u.defId === id) ?? null;
const foe = (h, i = 0) => h.b.enemies.filter((e) => e.alive)[i];
const hitTrue = (h, src, tgt, amount) => h.b.dealDamage(src, tgt, { amount, type: 'true', canDodge: false });

// ---------------------------------------------------------------------------------------------------------------------
// 1_06 虹彩活血饮料：无法被治疗 + 每秒回 value

test('1_06 虹彩活血饮料：携带者禁疗（healFree），自己每秒按属性再生回 value（75 / 150）', () => {
  for (const [id, value] of [[A_id('1_06'), 75], [B_id('1_06'), 150]]) {
    const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [id] }] });
    const u = unit(h);
    assert.equal(u.s.flags.healFree, true, `${id}: 禁疗`);
    assert.equal(u.findBuff('item:' + id + ':noheal') != null, true, `${id}: 禁疗 buff 在位`);
    close(u.s.hpRegen, value, `${id}: 每秒再生`, 1e-9);
    // 属性再生：跑 2 秒回 2×value
    u.hp = 1000;
    const hp0 = u.hp;
    h.run(2);
    close(u.hp - hp0, value * 2, `${id}: 2 秒再生量`, 0.5);
    // 治疗对携带者无效（healFree：连自己的治疗也不吃）
    const before = u.hp;
    h.b.heal(u, u, 500, { self: true });
    close(u.hp, before, `${id}: 治疗被禁疗挡掉`, 1e-9);
    checkInvariants(h.b);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 1_07 雪祀之衣：maxHp +15/25 %、嘲讽 -1、阻挡 -1

test('1_07 雪祀之衣：生命上限 +15/25 %、阻挡数 -1、嘲讽 -1', () => {
  for (const [id, hpPct] of [[A_id('1_07'), 0.15], [B_id('1_07'), 0.25]]) {
    const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [id] }] });
    const u = unit(h);
    close(u.s.maxHp, 2000 * (1 + hpPct), `${id}: 生命上限`, 1e-6);
    assert.equal(u.s.blockCnt, 1, `${id}: 阻挡数 2 - 1`);
    assert.equal(u.s.taunt, -1, `${id}: 嘲讽 -1`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 2_09 聚合急救箱：射程内友方首次低于 50 % → 立刻治疗 hp_ratio × 最大生命值（每人每场一次）

test('2_09 聚合急救箱：射程内每名友方首次跌破 50 % 时治疗 35/50 % 最大生命值，每场一次', () => {
  for (const [id, ratio] of [[A_id('2_09'), 0.35], [B_id('2_09'), 0.5]]) {
    const h = fight({
      ops: { t_op: op('t_op'), ally: op('ally'), far: op('far') },
      units: [
        { chessId: 't_op', row: 10, col: 4, items: [id] },
        { chessId: 'ally', row: 10, col: 5 },   // 在 t_op 的射程里（身前 2 格）
        { chessId: 'far', row: 12, col: 2 },    // 射程外
      ],
    });
    const a = unit(h, 'ally'), far = unit(h, 'far');
    a.hp = 100;   // 5 %
    far.hp = 100;
    h.run(0.3);
    close(a.hp, 100 + 2000 * ratio, `${id}: 射程内友方被治疗`, 1e-6);
    close(far.hp, 100, `${id}: 射程外不治疗`, 1e-9);
    // 再掉血：同一名干员每场只触发一次
    a.hp = 100;
    h.run(0.5);
    close(a.hp, 100, `${id}: 每场一次`, 1e-9);
    checkInvariants(h.b);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 2_10 灵巧涡轮手套：每秒 +2/3 ASPD（≤20 层），受伤清零

test('2_10 灵巧涡轮手套：每秒 +2/3 攻速（上限 20 层），受到伤害清零后继续叠', () => {
  for (const [id, per] of [[A_id('2_10'), 2], [B_id('2_10'), 3]]) {
    const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [id] }], foes: [[10, 8]] });
    const u = unit(h);
    h.run(3);
    close(u.s.aspd, 100 + per * 3, `${id}: 3 秒后 +${per * 3}`, 1e-9);
    hitTrue(h, foe(h, 0), u, 100);   // 受到伤害 → 清零
    h.step(1);
    close(u.s.aspd, 100, `${id}: 受伤后清零`, 1e-9);
    h.run(2);
    close(u.s.aspd, 100 + per * 2, `${id}: 继续叠`, 1e-9);
    h.run(30);
    close(u.s.aspd, 100 + per * 20, `${id}: 封顶 20 层`, 1e-9);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 3_18 乌萨斯呼吸器：阻挡 +1、攻击力 +20/30 %，每次再部署叠一层（≤2/3）

test('3_18 乌萨斯呼吸器：初始部署 = 1 层（阻挡 +1 / 攻击 +20 %），再部署叠层到上限', () => {
  for (const [id, atkCell, cap] of [[A_id('3_18'), 0.2, 2], [B_id('3_18'), 0.3, 3]]) {
    const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [id] }] });
    const u = unit(h);
    close(u.s.atk, 500 * (1 + atkCell), `${id}: 第 1 层攻击力`, 1e-6);
    assert.equal(u.s.blockCnt, 3, `${id}: 第 1 层阻挡 2+1`);
    for (let n = 2; n <= cap; n++) {
      h.b.retreat(u, { reason: 'retreat' });
      assert.ok(h.b.redeploy(u, { free: true }), `${id}: 第 ${n} 次部署`);
      h.step(1);
      close(u.s.atk, 500 * (1 + atkCell * n), `${id}: 第 ${n} 层攻击力`, 1e-6);
      assert.equal(u.s.blockCnt, 2 + n, `${id}: 第 ${n} 层阻挡`);
    }
    h.b.retreat(u, { reason: 'retreat' });
    assert.ok(h.b.redeploy(u, { free: true }), `${id}: 再部署超过上限`);
    h.step(1);
    close(u.s.atk, 500 * (1 + atkCell * cap), `${id}: 封顶 ${cap} 层`, 1e-6);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 3_13 多功能补剂：每次造成伤害 → 乌萨斯临时层数 +1/2（每场 ≤12/24）

test('3_13 多功能补剂：每次造成伤害给携带者的【乌萨斯】+1/2 层临时层数，每场封顶 12/24', () => {
  for (const [id, add, cap] of [[A_id('3_13'), 1, 12], [B_id('3_13'), 2, 24]]) {
    const h = fight({
      ops: { t_op: op('t_op', { bonds: ['ursusShip'] }) },
      units: [{ chessId: 't_op', row: 10, col: 4, items: [id] }],
      foes: [[10, 8]],
      bonds: { ursusShip: { count: 3, active: true, tier: 1, layers: 0 } },
    });
    const u = unit(h);
    const e = foe(h, 0);
    hitTrue(h, u, e, 10);
    assert.equal(tempLayersOf(h.b, 'p1'), add, `${id}: 一次伤害 +${add}`);
    for (let i = 0; i < 40; i++) hitTrue(h, u, e, 10);
    assert.equal(tempLayersOf(h.b, 'p1'), cap, `${id}: 封顶 ${cap}`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 3_14 伊比利亚骨刺刀：每次造成伤害额外 (double_damage+1) 次 25 % 攻击力法术

test('3_14 伊比利亚骨刺刀：每次造成伤害额外打 1 / 2 次 25 % 攻击力法术（带 proc tag，不递归）', () => {
  for (const [id, extra] of [[A_id('3_14'), 1], [B_id('3_14'), 2]]) {
    const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [id] }], foes: [[10, 8]] });
    const u = unit(h);
    const e = foe(h, 0);
    const proc = [];
    h.b.on('damaged', (c) => { if (c.dmg && Array.isArray(c.dmg.tags) && c.dmg.tags.indexOf('item:spur') >= 0) proc.push(c); });
    hitTrue(h, u, e, 100);
    assert.equal(proc.length, extra, `${id}: 额外 ${extra} 次`);
    for (const c of proc) {
      assert.equal(c.type, 'arts', `${id}: 法术伤害`);
      close(c.amount, 500 * 0.25, `${id}: 25 % 攻击力`, 1e-6);
    }
    // 不递归：那几次额外伤害不会再生出更多 proc
    assert.equal(proc.length, extra);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 4_16 莱塔尼亚小鼓：攻击范围内有单位被击倒 → 回 2/4 技力

test('4_16 莱塔尼亚小鼓：攻击范围内每有一次击倒回 2/4 技力，范围外不回', () => {
  for (const [id, sp] of [[A_id('4_16'), 2], [B_id('4_16'), 4]]) {
    const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [id] }], foes: [[10, 5], [12, 9]] });
    const u = unit(h);
    u.skill.sp = 0;
    h.b.kill(foe(h, 0), u);   // (10,5) 在射程里
    assert.equal(Math.round(u.skill.sp), sp, `${id}: 射程内 +${sp}`);
    u.skill.sp = 0;
    h.b.kill(foe(h, 0), u);   // (12,9) 不在射程里
    assert.equal(Math.round(u.skill.sp), 0, `${id}: 射程外不回`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 4_17 可靠怀表：技能技力 ×0.8/0.6（下限 3），技能期间攻速 -25 %

test('4_17 可靠怀表：技能技力 60 → 48/36（下限 3），技能期间攻击间隔 ×(1/0.75)', () => {
  for (const [id, scale, cost] of [[A_id('4_17'), 0.8, 48], [B_id('4_17'), 0.6, 36]]) {
    const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [id] }], foes: [[10, 5]] }); // 敌人在射程里，DEFAULT 触发才有目标
    const u = unit(h);
    assert.equal(u.skill.spCost, cost, `${id}: 技力 ${cost}`);
    assert.ok(scale > 0);
    u.skill.sp = u.skill.spCost;
    assert.ok(h.runUntil(() => u.skill.active, 5), `${id}: 技能开启`);
    close(u.s.interval, u.base.bat * (1 / 0.75) * 100 / u.base.aspd, `${id}: 技能期间攻击间隔`, 1e-6);
    h.runUntil(() => !u.skill.active, 10);
    close(u.s.interval, u.base.bat * 100 / u.base.aspd, `${id}: 技能结束后恢复`, 1e-6);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 5_15 佣兵名牌：每种激活盟约 +6/12 % 攻击力与生命上限（上限 8 种）

test('5_15 佣兵名牌：每有一种激活盟约 → 攻击力 / 生命上限 +6/12 %（最多 8 种）', () => {
  const ALL = ['yanShip', 'sargonShip', 'victoriaShip', 'kjeragShip', 'lateranoShip', 'egirShip', 'siracusaShip', 'kazimierzShip', 'iberiaShip'];
  const bondsOf = (n) => Object.fromEntries(ALL.slice(0, n).map((b) => [b, { count: 3, active: true, tier: 1, layers: 0 }]));
  for (const [id, pct] of [[A_id('5_15'), 0.06], [B_id('5_15'), 0.12]]) {
    const two = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [id] }], bonds: bondsOf(2) });
    close(unit(two).s.atk, 500 * (1 + pct * 2), `${id}: 2 种盟约攻击力`, 1e-6);
    close(unit(two).s.maxHp, 2000 * (1 + pct * 2), `${id}: 2 种盟约生命上限`, 1e-6);
    const many = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [id] }], bonds: bondsOf(9) });
    close(unit(many).s.atk, 500 * (1 + pct * 8), `${id}: 上限 8 种`, 1e-6);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 5_10 瓶装烈性反应：对处于元素爆发的敌人伤害 ×1.3 / 1.5

test('5_10 瓶装烈性反应：对处于元素爆发（burstLock）的敌人伤害 ×1.3/1.5，平时不放大', () => {
  for (const [id, scale] of [[A_id('5_10'), 1.3], [B_id('5_10'), 1.5]]) {
    const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [id] }], foes: [[10, 8]] });
    const u = unit(h);
    const e = foe(h, 0);
    const plain = e.hp;
    hitTrue(h, u, e, 100);
    close(plain - e.hp, 100, `${id}: 平常不放大`, 1e-6);
    h.b.addBuff(e, { key: 'burnBurst', flags: { burstLock: true }, duration: 5, visible: true });
    const hp0 = e.hp;
    hitTrue(h, u, e, 100);
    close(hp0 - e.hp, 100 * scale, `${id}: 元素爆发期间 ×${scale}`, 1e-6);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 交叉场景：三件同场 / 普通 + 精锐同时带 / 卸下再装

test('三件装备同场（1_06 + 2_10 + 3_14）：互不干扰，各自的数字都对', () => {
  const h = fight({
    units: [{ chessId: 't_op', row: 10, col: 4, items: [A_id('1_06'), A_id('2_10'), A_id('3_14')] }],
    foes: [[10, 8]],
  });
  const u = unit(h);
  assert.equal(u.s.flags.healFree, true, '1_06 禁疗');
  close(u.s.hpRegen, 75, '1_06 再生', 1e-9);
  h.run(3);
  close(u.s.aspd, 106, '2_10 3 秒 +6', 1e-9);
  const e = foe(h, 0);
  const proc = [];
  h.b.on('damaged', (c) => { if (c.dmg && Array.isArray(c.dmg.tags) && c.dmg.tags.indexOf('item:spur') >= 0) proc.push(c); });
  hitTrue(h, u, e, 100);
  assert.equal(proc.length, 1, '3_14 额外一次');
  checkInvariants(h.b);
});

test('普通 + 精锐同时带（同一件装备的两档分别在两名干员身上）：两份各自生效', () => {
  const h = fight({
    ops: { a_op: op('a_op'), b_op: op('b_op') },
    units: [
      { chessId: 'a_op', row: 10, col: 4, items: [A_id('1_07')] },
      { chessId: 'b_op', row: 10, col: 6, items: [B_id('1_07')] },
    ],
  });
  close(unit(h, 'a_op').s.maxHp, 2000 * 1.15, '普通 +15 %', 1e-6);
  close(unit(h, 'b_op').s.maxHp, 2000 * 1.25, '精锐 +25 %', 1e-6);
  assert.equal(unit(h, 'a_op').s.blockCnt, 1);
  assert.equal(unit(h, 'b_op').s.blockCnt, 1);
});

test('卸下再装：installItem → dispose 后效果消失，再 installItem 又回来', () => {
  const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4 }] });
  const u = unit(h);
  close(u.s.hpRegen, 0, '初始没有再生', 1e-9);
  const first = installItem(h.b, u, A_id('1_06'));
  assert.ok(first, '装上');
  close(u.s.hpRegen, 75, '装上后再生 75', 1e-9);
  first.dispose();
  h.step(1); // s.flags / s.hpRegen 是聚合缓存，dispose 后下一个 tick 才重算
  close(u.s.hpRegen, 0, '卸下后再生消失', 1e-9);
  assert.ok(!u.s.flags.healFree, '禁疗也撤掉');
  const again = installItem(h.b, u, B_id('1_06'));
  assert.ok(again, '再装上');
  close(u.s.hpRegen, 150, '精锐的 150', 1e-9);
  assert.equal(u.s.flags.healFree, true, '禁疗回来');
  h.run(2);
  checkInvariants(h.b);
});
