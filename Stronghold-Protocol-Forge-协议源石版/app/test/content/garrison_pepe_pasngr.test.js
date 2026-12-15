// test/content/garrison_pepe_pasngr.test.js — 佩佩 与 异客 的两条 act3 特质。
//
// 业主 2026-11-19 一次报了两个：
//   「佩佩只能叠自己的层身后的没起效」 —— 佩佩携带 garrison_357（bond_self，自身）与 garrison_378
//     （bond_allinrange，**身后一格**）。后者本树从来没实现：fireGain 只改**持有者自己**的层数，
//     于是「使身后一格干员…+1」这句话完全没生效。
//   「异客的特质没给东西」 —— 异客的 garrison_371 是 SERVER_POOL_EQUIP，抽的是 choices.json 的
//     pool_equip_pasngr，而**这条池整个不存在**（build-data 里没有），rollPool 返回 null ⇒ 静默什么都不发。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle } from '../helpers/battleHarness.js';
import * as S from '../../server/sim/content/support/index.js';

const bond = (count, layers, tier = 1) => ({ count, active: true, tier, layers });
const PEPE = 'chess_char_6_06_a';
const PASS = 'chess_char_6_05_a';
const FAR = 'chess_char_3_01_a';
const BONDS = ['sargonShip', 'arcaneShip', 'skillfulShip', 'miraShip'];

/** 佩佩朝右站在 (10,5)；「身后一格」= (10,4)；远处的干员在 (3,3)，八格之外。 */
const pepeField = () => makeBattle({
  units: [
    { chessId: PEPE, row: 10, col: 5 },
    { chessId: PASS, row: 10, col: 4 },
    { chessId: FAR, row: 3, col: 3 },
  ],
  enemies: [{ key: 'enemy_1422_lrsldr', time: 0, route: 0 }],
  seed: 7,
  bonds: { sargonShip: bond(2, 10), arcaneShip: bond(2, 10), skillfulShip: bond(2, 10), miraShip: bond(2, 10) },
});
const layers = (b) => BONDS.map((x) => S.bondLayers(b, 'p1', x));
const snap = (b) => layers(b).join(',');

test('佩佩 garrison_378：晕眩「身后一格」的干员，那名干员自己的盟约也加层', () => {
  const h = pepeField();
  h.step(0.2);
  const b = h.battle;
  const pepe = b.allyUnits.find((u) => u.def.id.startsWith('chess_char_6_06'));
  const behind = b.allyUnits.find((u) => u.def.id.startsWith('chess_char_6_05'));
  assert.deepEqual(pepe.def.raw.garrisonIds, ['garrison_357_a', 'garrison_378_a']);
  assert.equal(behind.tileR, 10);
  assert.equal(behind.tileC, 4, '身后一格 = (10,4)（佩佩朝右）');

  const before = layers(b);
  b.applyStatus(behind, 'stun', { duration: 1, source: pepe });
  h.step(0.1);
  const after = layers(b);
  // 357（自身，bond_self）给佩佩自己的 萨尔贡 / 灵巧；378（bond_allinrange）给身后那个人的 萨尔贡 / 奥术。
  // 合起来 萨尔贡两个人各 +1 = +2；奥术 +1；灵巧 +1；远见没有人有 ⇒ 不动。
  assert.equal(after[0] - before[0], 2, `萨尔贡 +2（佩佩 +1、身后 +1），实际 ${before[0]} → ${after[0]}`);
  assert.equal(after[1] - before[1], 1, '奥术 +1（身后那个人的）');
  assert.equal(after[2] - before[2], 1, '灵巧 +1（佩佩的）');
  assert.equal(after[3] - before[3], 0, '远见没人有 ⇒ 不加');
});

test('佩佩：晕眩的对象必须在「周围八格」(x-4) 内 —— 远处干员不触发', () => {
  const h = pepeField();
  h.step(0.2);
  const b = h.battle;
  const pepe = b.allyUnits.find((u) => u.def.id.startsWith('chess_char_6_06'));
  const far = b.allyUnits.find((u) => u.def.id.startsWith('chess_char_3_01'));
  const before = snap(b);
  b.applyStatus(far, 'stun', { duration: 1, source: pepe });
  h.step(0.1);
  assert.equal(snap(b), before, '八格之外不触发（此前只判 S.inRange，近战的她根本读不到「周围八格」）');
});

test('佩佩：晕眩八格内的敌人也触发（敌人与干员同一口径）', () => {
  const h = pepeField();
  h.step(0.2);
  const b = h.battle;
  const pepe = b.allyUnits.find((u) => u.def.id.startsWith('chess_char_6_06'));
  const e = b.enemies.find((x) => x.alive);
  assert.ok(e, '有敌人');
  // 把敌人挪到佩佩身边（八格之内）
  e.x = pepe.x + 0.3; e.y = pepe.y; e.tileR = pepe.tileR; e.tileC = pepe.tileC + 1;
  const before = snap(b);
  b.applyStatus(e, 'stun', { duration: 1, source: pepe });
  h.step(0.1);
  assert.notEqual(snap(b), before, '八格内的敌人被晕眩 ⇒ 加层');
});

test('异客 garrison_371：进入休整期时发 1 件「盟约之币 / 萨尔贡浓茶 / 拟态物质」', () => {
  // 数据层：池必须存在，且内容就是那三件
  const choices = JSON.parse(readFileSync(new URL('../../data/choices.json', import.meta.url), 'utf8'));
  const pool = choices.pools['pool_equip_pasngr'];
  assert.ok(pool, 'pool_equip_pasngr 必须在 choices.json 里（缺了它 SERVER_POOL_EQUIP 静默不发东西）');
  assert.equal(pool.kind, 'equip');
  const items = JSON.parse(readFileSync(new URL('../../data/items.json', import.meta.url), 'utf8'));
  const names = pool.weighted.map(([id]) => items[id] && items[id].name).sort();
  assert.deepEqual(names, ['拟态物质', '盟约之币', '萨尔贡浓茶'].sort(), 'v0.4.0 同名池的原文内容');
});
