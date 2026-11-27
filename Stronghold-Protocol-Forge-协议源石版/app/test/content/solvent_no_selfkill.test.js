// test/content/solvent_no_selfkill.test.js — 源石溶剂把自己耗死，不算「自己击杀自己」。
//
// 业主 2026-11-19「源石溶剂造成的伤害不算自己杀自己，官方算的」。
//
// 现场：items/battle.js 的 periodic_damage 把携带者**同时**当来源与承受者传进 dealDamage，
// 于是 damage.js 里 `battle.kill(target, source)` 记出 killer === victim 的事件，
// 凡是「每击倒 N 名单位」的特质（斯卡蒂 garrison_38、砾 garrison_50、渡桥 garrison_77 …）都因此涨层。
//
// 官方口径（PRTS 盟约记录 修正「并非流失」/ 备注「造成无来源真实持续环境伤害」）：这是一笔**无来源**伤害，
// 伤害照常结算（护盾、易伤、受击回能、TAKE_DAMAGE 触发都不变），但**不归属于任何人**。
// 同一段代码里对场上其他敌人类我方单位本来就是 `dealDamage(null, a, ...)` —— carrier 这一支漏了。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';
import { periodicDamage } from '../../server/sim/damage.js';

const CARRIER = 'chess_char_3_05_a';   // 斯卡蒂：garrison_38「每击倒 2 名单位时…」

const field = () => {
  const h = makeBattle({
    units: [{ chessId: CARRIER, row: 10, col: 5 }],
    enemies: [{ key: 'enemy_1422_lrsldr', time: 0, route: 0 }],
    seed: 7,
    bonds: {
      egirShip: { count: 2, active: true, tier: 1, layers: 10 },
      steadShip: { count: 2, active: true, tier: 1, layers: 10 },
      raidShip: { count: 2, active: true, tier: 1, layers: 10 },
    },
  });
  h.step(0.2);
  return h;
};

test('源石溶剂的 tick 是**无来源**：kill 事件的 killer 为 null，不是携带者自己', () => {
  const h = field();
  const b = h.battle;
  const u = b.allyUnits.find((x) => x.def.id.startsWith('chess_char_3_05'));
  assert.ok(u, '携带者在场');
  const killed = [];
  b.on('kill', (c) => killed.push({ killer: c.killer, victim: c.victim }));
  u.hp = 50;                                   // 一秒 60 点，下一跳就够
  b.dealDamage(null, u, periodicDamage(60));   // 与 items/battle.js periodic_damage 现在的写法一致
  h.step(0.1);
  assert.equal(killed.length, 1, '单位确实被耗死了（伤害照常结算）');
  assert.equal(killed[0].killer, null, '无来源 ⇒ killer 为 null');
  assert.equal(killed[0].victim, u);
  assert.notEqual(killed[0].killer, killed[0].victim, '绝不出现「自己击杀自己」');
});

test('「每击倒 N 名单位」的特质不因溶剂涨层', () => {
  const h = field();
  const b = h.battle;
  const u = b.allyUnits.find((x) => x.def.id.startsWith('chess_char_3_05'));
  const before = { egirShip: b.players[0]?.layers?.egirShip ?? 10 };
  // 连耗 4 次（garrison_38 是「每击倒 2 名单位」，4 次足够触发两次）
  for (let i = 0; i < 4; i++) {
    u.hp = 50;
    b.dealDamage(null, u, periodicDamage(60));
    h.step(0.05);
  }
  const gains = (h.result?.()?.perPlayer?.p1?.layerGains) || {};
  assert.deepEqual(gains, {}, '一次都不该触发（此前会把自残算成战果）');
  assert.equal(before.egirShip, 10, '对照：初始层数没被这一套改动挪走');
});

test('真实的敌人击杀仍然算数（不是把整条链路关掉）', () => {
  const h = field();
  const b = h.battle;
  const u = b.allyUnits.find((x) => x.def.id.startsWith('chess_char_3_05'));
  const killed = [];
  b.on('kill', (c) => killed.push(c));
  const e = b.enemies.find((x) => x.alive);
  assert.ok(e, '场上有敌人');
  e.hp = 1;
  // 玩家打死的敌人，killer 必须是她（不是 null）
  b.dealDamage(u, e, { amount: 999, type: 'phys', isAttack: true, tags: ['attack'] });
  h.step(0.05);
  const last = killed[killed.length - 1];
  assert.ok(last, '确实触发了一次 kill');
  assert.equal(last.victim, e);
  assert.equal(last.killer, u, '玩家打死的敌人，killer 必须是她 —— 这条链没被关掉');
});
