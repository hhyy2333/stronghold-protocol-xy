// act3 装备合成（融合）：两件**异名**装备 → 一件成品。规则在 shared/itemMerge.js，prep 侧在
// server/match/player/{acquire,items}.js，五对配方在 tools/act3-items.mjs（数据）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemMergeRecipe, itemFusionRecipe } from '../../shared/itemMerge.js';
import { DATA, makeMatch, give, giveItem, checkInvariants, chessOfTier, withoutHextech } from './harness.js';

// 五对（本作 id）。A/B 是原料，R 是成品。
const PAIRS = [
  ['chess_item_4_18_e_a', 'chess_item_5_12_e_a', 'chess_item_6_16_e_a'], // 驱逐者警棍 + 瓦斯 → 防暴装备
  ['chess_item_3_16_e_a', 'chess_item_5_11_e_a', 'chess_item_6_17_e_a'], // 不退者之盾 + 力场 → 卫护系统
  ['chess_item_4_13_e_a', 'chess_item_6_13_e_a', 'chess_item_6_18_e_a'], // 动能单手弩 + 加速器 → 轰击弩
  ['chess_item_4_14_e_a', 'chess_item_6_14_e_a', 'chess_item_6_19_e_a'], // 汲取者之喙 + 心 → 镰
  ['chess_item_6_01_e_a', 'chess_item_5_09_e_a', 'chess_item_6_12_e_a'], // 天马之枪 + 盔 → 天马之耀
];

function prep(seed = 21) {
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', seed, fake: true, data: withoutHextech() }).start();
  h.toPrep(1);
  h.setStage('act2autochess_m04');
  const ps = h.ps('p_0');
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  ps.hand.fill(null);
  ps.temp.fill(null);
  ps.recompute();
  ps.funds = 100;
  return { h, m: h.m, ps };
}

/** A deployed operator to equip onto. */
function carrier(h, ps, tile = [9, 3]) {
  const id = chessOfTier(1, (c) => c.position === 'MELEE').find((x) => h.m.pool.has(x));
  const p = give(h.m, ps, id, 'board', tile);
  p.dir = 'UP';
  ps.recompute();
  return p;
}
// 装备住在【装备专用整备区】（业主 2026-11-11）：可见格 itemBench + 溢出队列 itemTemp；hand / temp 里没有装备
const bench = (ps) => [...ps.itemBench, ...ps.itemTemp].filter((p) => p && p.kind === 'item');
const held = (ps, id) => bench(ps).filter((p) => p.id === id).length;

test('五对配方的数据形状：互为搭档、同一件成品、成品是装备且自己不再参与合成', () => {
  for (const [a, b, r] of PAIRS) {
    for (const [id, mate] of [[a, b], [b, a]]) {
      const rec = DATA.items[id];
      assert.ok(rec, id + ' 在 data/items.json 里');
      assert.equal(rec.canFuse, true, id + ' 可融合');
      assert.equal(rec.fuseWith, mate, id + ' 的搭档');
      assert.equal(rec.fuseResult, r, id + ' 的成品');
      const out = DATA.items[r];
      assert.ok(out, r + ' 在 data/items.json 里');
      assert.equal(out.itemType, 'EQUIP', r + ' 是装备');
      assert.equal(out.canFuse, false, r + ' 自己不再融合');
      assert.equal(out.mergeable, false, r + ' 不再参与同名合流');
      assert.equal(out.isGolden, true, r + ' 是成品（精锐品质）');
      assert.equal(out.price, 6, r + ' 的定价是 6 阶惯例价');
    }
    assert.equal(DATA.items[r].fuseWith, null, r + ' 没有搭档');
    assert.equal(DATA.items[r].fuseResult, null, r + ' 没有成品');
  }
});

test('itemFusionRecipe 的防御：单向 / 指向自己 / 成品不是装备 / 指尖锐件 都不算配方', () => {
  const base = {
    a: { id: 'a', itemType: 'EQUIP', canFuse: true, fuseWith: 'b', fuseResult: 'r' },
    b: { id: 'b', itemType: 'EQUIP', canFuse: false },
    r: { id: 'r', itemType: 'EQUIP' },
  };
  const get = (tbl) => (id) => tbl[id] || null;
  assert.deepEqual(itemFusionRecipe('a', get(base)), { partnerId: 'b', resultId: 'r' });
  // 单向后另一半也声明了 canFuse，但指向别处 ⇒ 两条声明不一致，谁都不合
  assert.equal(itemFusionRecipe('a', get({ ...base, b: { ...base.b, canFuse: true, fuseWith: 'a', fuseResult: 'zzz' } })), null);
  // 指向自己
  assert.equal(itemFusionRecipe('a', get({ ...base, a: { ...base.a, fuseWith: 'a' } })), null);
  // 成品不是装备
  assert.equal(itemFusionRecipe('a', get({ ...base, r: { id: 'r', itemType: 'MAGIC' } })), null);
  // 自己不是装备
  assert.equal(itemFusionRecipe('a', get({ ...base, a: { ...base.a, itemType: 'MAGIC' } })), null);
  // 搭档不存在
  assert.equal(itemFusionRecipe('a', get({ a: base.a, r: base.r })), null);
  // partnerId 过滤
  assert.equal(itemFusionRecipe('a', get(base), 'zzz'), null);
  assert.deepEqual(itemFusionRecipe('a', get(base), 'b'), { partnerId: 'b', resultId: 'r' });
  // 同名合流不吃融合件（join 件 mergeable:false）
  assert.equal(itemMergeRecipe('a', get(base)), null);
});

test('手里拿到另一半：当场合成，成品进手牌，两半都消失，池子与不变量都干净', () => {
  for (const [a, b, r] of PAIRS) {
    const { m, ps } = prep();
    // acquireItem 是真实的路（买 / 发牌 / 道具补给都走它）；giveItem 是测试用的直塞，绕过合成
    const first = ps.acquireItem(a);
    assert.ok(first, a + ' 拿到了');
    assert.equal(held(ps, a), 1, a + ' 先进手牌');
    assert.equal(held(ps, r), 0, '没有成品');
    ps.acquireItem(b);
    assert.equal(held(ps, a), 0, a + ' 被吃掉');
    assert.equal(held(ps, b), 0, b + ' 被吃掉');
    assert.equal(held(ps, r), 1, r + ' 在手牌');
    assert.equal(ps.stats.itemMerges, 1, '记一次合成');
    checkInvariants(m);
  }
});

test('装备时与目标身上已有的另一半合成：成品留在那个装备位，不占第二格', () => {
  const { m, ps } = prep();
  const op = carrier({ m }, ps);
  const a = giveItem(m, ps, 'chess_item_3_16_e_a');   // 不退者之盾
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: a.uid, targetUid: op.uid }), { ok: true });
  const b = giveItem(m, ps, 'chess_item_5_11_e_a');   // 不退者力场
  assert.equal(op.items.length, 1, '盾在装备位上');
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: b.uid, targetUid: op.uid }), { ok: true });
  assert.equal(op.items.length, 1, '合成之后仍然只有一件');
  assert.equal(op.items[0].id, 'chess_item_6_17_e_a', '卫护系统接替了那个装备位');
  assert.equal(held(ps, 'chess_item_6_17_e_a'), 0, '成品不在手牌');
  checkInvariants(m);
});

test('两半分开戴在两名干员身上：不合成（官方的融合不扒别人的装备）', () => {
  const { m, ps } = prep();
  const op1 = carrier({ m }, ps, [9, 3]);
  const op2 = carrier({ m }, ps, [9, 5]);
  // 一件一件来：先发再装，否则第二件到手的瞬间就会和手里的第一件合成（那是对的，见上一个用例）
  const a = giveItem(m, ps, 'chess_item_4_13_e_a');   // 动能单手弩
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: a.uid, targetUid: op1.uid }), { ok: true });
  const b = giveItem(m, ps, 'chess_item_6_13_e_a');   // 动能加速器
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: b.uid, targetUid: op2.uid }), { ok: true });
  assert.equal(op1.items[0].id, 'chess_item_4_13_e_a');
  assert.equal(op2.items[0].id, 'chess_item_6_13_e_a');
  assert.equal(held(ps, 'chess_item_6_18_e_a'), 0, '没有成品');
  checkInvariants(m);
});

test('同一名干员身上本来就戴着两件：装第三件时的那一轮合成检查也会把它们合掉', () => {
  const { m, ps } = prep();
  const op = carrier({ m }, ps);
  // 直接塞进装备位（绕过 equip 的合成时机），复现「提前戴好 / 卸下再戴」这种状态
  op.items = [{ uid: 90001, kind: 'item', id: 'chess_item_4_14_e_a' }, { uid: 90002, kind: 'item', id: 'chess_item_6_14_e_a' }];
  ps.checkItemMerges();
  ps.recompute();
  assert.equal(op.items.length, 1, '合成之后只剩成品');
  assert.equal(op.items[0].id, 'chess_item_6_19_e_a', '汲取者之镰');
  checkInvariants(m);
});

test('链：A 与 B 合成 C，C 又参与下一次合成（每轮只做一件事，但会从头再来）', () => {
  // 五对互不相连，所以这里验的是「一次拿到两对原料时，四件都各自合成掉」
  const { m, ps } = prep();
  ps.acquireItem('chess_item_3_16_e_a');
  ps.acquireItem('chess_item_5_11_e_a');
  ps.acquireItem('chess_item_4_13_e_a');
  ps.acquireItem('chess_item_6_13_e_a');
  assert.equal(held(ps, 'chess_item_6_17_e_a'), 1, '不退者卫护系统');
  assert.equal(held(ps, 'chess_item_6_18_e_a'), 1, '动能轰击弩');
  assert.equal(ps.stats.itemMerges, 2, '两次合成');
  checkInvariants(m);
});

test('天马族：act2 那两件本来就有「同时装备」的组合，融成天马之耀之后组合由成品接管', () => {
  const { m, ps } = prep();
  const op = carrier({ m }, ps);
  const lance = giveItem(m, ps, 'chess_item_6_01_e_a');   // 天马之枪
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: lance.uid, targetUid: op.uid }), { ok: true });
  const helm = giveItem(m, ps, 'chess_item_5_09_e_a');    // 天马之盔
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: helm.uid, targetUid: op.uid }), { ok: true });
  assert.equal(op.items.length, 1);
  assert.equal(op.items[0].id, 'chess_item_6_12_e_a', '天马之耀');
  checkInvariants(m);
});

test('商店与池子：成品是进阶品质（isGolden）⇒ 不进任何商店抽池；原料按自己阶位可售', () => {
  for (const [a, b, r] of PAIRS) {
    assert.equal(DATA.items[r].isGolden, true, r + ' 是进阶品质（isShopItem 要求 !isGolden）');
    for (const id of [a, b]) {
      const rec = DATA.items[id];
      assert.equal(rec.isGolden, false, id + ' 是普通件');
      assert.equal(rec.shopExcluded, false, id + ' 是可售商品');
      assert.ok(Number.isInteger(rec.tier), id + ' 有阶位');
    }
  }
});

test('EQUIP 只有装备能进合成：Arts（MAGIC）与协议源石自制件不碰这两条配方', () => {
  const magic = Object.values(DATA.items).find((it) => it.itemType === 'MAGIC');
  assert.ok(magic, '数据里有法术');
  for (const it of Object.values(DATA.items)) {
    if (it.itemType === 'MAGIC') {
      assert.equal(itemFusionRecipe(it.id, (x) => DATA.items[x]), null);
      assert.equal(itemMergeRecipe(it.id, (x) => DATA.items[x]), null);
    }
  }
  // 自制件（价格 0 / 从不出售的那些）里，只有尸山声明了 mergeInto（同名合流），没有一件声明融合
  for (const it of Object.values(DATA.items)) {
    if (typeof it.id === 'string' && /^chess_item_9_/.test(it.id)) assert.ok(!it.canFuse, it.id + ' 不参与融合');
  }
});
