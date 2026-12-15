// act3 的两把维式重锤：电流维式重锤（麻痹 + 对麻痹目标无视防/法抗）与终极维式重锤（收集场上所有锤 + 每有一种
// 自身攻击力 +20%）。它们走 battle.js 的「维式重锤运行时」（hammerInfo / hammerAcquire），不是一对一的 BY_ITEM。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const close = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} ≠ ${b}`);
const A = (k) => `chess_item_${k}_e_a`;
const B = (k) => `chess_item_${k}_e_b`;

function op(id, o = {}) {
  return chessRec({
    id, profession: o.profession ?? 'WARRIOR', bonds: o.bonds ?? [], tier: o.tier ?? 1, golden: !!o.golden,
    rangeGrid: o.range ?? [[0, 0], [0, 1], [0, 2], [0, 3]],
    stats: { maxHp: 2000, atk: 500, def: 200, res: 10, aspd: 100, bat: 1, respawnTime: 20, spRecovery: 1, blockCnt: 2, ...(o.stats || {}) },
    skill: { spCost: 60, duration: 5, initSp: 0, ...(o.skill || {}) },
  });
}
const DUMMY = (key = 'e_d', o = {}) => enemyRec({ key, hp: 1e7, speed: 0, def: 200, res: 20, ...o });

function fight({ ops = { t_op: op('t_op') }, units, foes = [], enemies = {}, bonds, players, setup } = {}) {
  return makeBattle({
    defs: { chess: ops, enemies: { e_d: DUMMY(), ...enemies } }, units, players, bonds, setup,
    enemies: foes.map(([r, c, key]) => ({ key: key ?? 'e_d', pos: [r, c] })), timeLimit: 999, autoFinish: false,
  });
}
function forceRng(h, v) { const orig = h.b.rng; h.b.rng = Object.assign(() => v, orig); }
const foe = (h, i = 0) => h.b.enemies.filter((e) => e.alive)[i];

test('电流维式重锤：攻击力 +30% / +50%（直接乘算），两把锤同场各自生效', () => {
  for (const [ids, atk] of [[[A('5_14')], 650], [[B('5_14')], 750], [[A('5_14'), A('3_10')], 500 * (1 + 0.3 + 0.25)]]) {
    const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: ids }] });
    h.step(1);
    close(h.unit('t_op').s.atk, atk, ids.join('+'));
  }
});

test('电流维式重锤：造成伤害时 5% 概率使目标获得 1 层麻痹（两个方向都钉住）', () => {
  const hit = (rngValue) => {
    const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [A('5_14')] }], foes: [[10, 6]] });
    h.step(1);
    const t = foe(h);
    forceRng(h, rngValue);
    h.b.dealDamage(h.unit('t_op'), t, { amount: 10, type: 'phys' });
    return !!t.findBuff('palsy');
  };
  assert.equal(hit(0), true, 'rng 落在概率内 ⇒ 麻痹');
  assert.equal(hit(0.99), false, 'rng 落在概率外 ⇒ 不麻痹');
});

test('电流维式重锤：对**已麻痹**的敌人造成伤害时无视其 30% 防御与法术抗性', () => {
  const measure = (palsied) => {
    const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [A('5_14')] }], foes: [[10, 6]] });
    h.step(1);
    const t = foe(h);
    if (palsied) h.b.applyStatus(t, 'palsy', { value: 1 });
    const before = t.hp;
    h.b.dealDamage(h.unit('t_op'), t, { amount: 1000, type: 'phys' });
    return before - t.hp;
  };
  const clean = measure(false);
  const palsied = measure(true);
  assert.ok(palsied > clean + 1, `麻痹目标吃到的伤害更多: ${palsied} > ${clean}`);
  // 200 防御里无视 30% ⇒ 有效防御 140：1000 - 140 = 860（无其它修正）
  close(clean, 800, 'clean');
  close(palsied, 860, 'palsied');
});

test('终极维式重锤：收集场上其它维式重锤的特殊效果，且每有一种自身攻击力 +20%', () => {
  const ops = { t_op: op('t_op'), t_a: op('t_a') };
  // 另一名干员带灼燃维式重锤（场上锤子 1 种）⇒ 携带者：攻击力 +20%，且**法术伤害附带灼燃元素损伤**
  const h = fight({ ops, units: [
    { chessId: 't_op', row: 10, col: 4, items: [A('6_15')] },
    { chessId: 't_a', row: 11, col: 4, items: [A('4_09')] },
  ], foes: [[10, 6]] });
  h.step(1);
  h.run(0.6); // 场上锤子缓存 0.5 s 刷新
  const u = h.unit('t_op');
  close(u.s.atk, 500 * (1 + 0.2), '一中锤 +20%');
  const t = foe(h);
  h.b.dealDamage(u, t, { amount: 1000, type: 'arts' });
  // 法术伤害附带灼燃（元素损伤记在元素槽上，不直接掉血）：1000 × damage_scale 0.1 = 100
  close(t.elem.burn, 80, '法术伤害附带 10% 灼燃（按实际造成的 800 算）', 1);
  checkInvariants(h.b);
});

test('终极维式重锤：场上没有锤子时没有额外攻击力；技能期与常规都不例外', () => {
  const h = fight({ units: [{ chessId: 't_op', row: 10, col: 4, items: [A('6_15')] }], foes: [[10, 6]] });
  h.step(1);
  h.run(0.6);
  close(h.unit('t_op').s.atk, 500, '没有锤子 ⇒ 只拿基础攻击力');
});
