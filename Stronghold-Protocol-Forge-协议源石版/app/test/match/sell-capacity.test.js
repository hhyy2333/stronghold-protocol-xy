// 卖出一名带装备的干员：**装备回到装备专用整备区**，不占干员手牌位。
//
// 官方教程 key_auto_chess_hand_equip_tile：「这里是**装备专用**的整备区，我们获得的所有装备都会首先放置在这里。」
// 业主 2026-11-11：「act3的装备有个专门的装备放置区，不再与干员共用一个存放区。」⇒
//   * 干员只住 hand / temp，装备只住 itemBench（可见 5 格）/ itemTemp（无界队列）；
//   * 卖出 / 晋级回收的装备回 itemBench（满了进 itemTemp），**不再占干员手牌位**
//     ⇒ 卖出**不会**因为手牌/temp 没地方放装备而被拒绝（本文件旧版整份建立在「用释放出来的手牌位装装备」上，已作废）。
// 本文件钉住：件数、件 id、落点区域（itembench / itemtemp）、资金、池子归还、召唤物栈的格子去向。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, legalTileFor, checkInvariants, chessOfTier } from './harness.js';

const SILENCE = 'chess_char_2_02_a';
const CATHY = 'chess_char_4_11_a';
const EQUIPMENT = 'chess_item_1_02_e_b'; // Elite equipment does not merge.

function setup(t) {
  const h = makeMatch({ mode: 'solo', difficulty: 'FUNNY', seed: 1, fake: true }).start();
  t.after(() => h.m.dispose());
  h.toPrep(1);
  return { h, m: h.m, ps: h.ps('p_0') };
}

function deploy(m, ps, piece, chessId = piece.id) {
  const tile = legalTileFor(m, ps, chessId);
  assert.ok(tile);
  assert.deepEqual(m.handle(ps.playerId, { t: 'g.move', uid: piece.uid, to: { area: 'board', row: tile[0], col: tile[1] } }), { ok: true });
}

function equip(m, ps, owner, count) {
  return Array.from({ length: count }, () => {
    const item = ps.acquireItem(EQUIPMENT, { silent: true });
    assert.ok(item);
    assert.deepEqual(m.handle(ps.playerId, { t: 'g.equip', itemUid: item.uid, targetUid: owner.uid }), { ok: true });
    return item;
  });
}

/**
 * 把**装备整备区**（itemBench 可见格 + itemTemp 队列）填满：之后回收的装备只能进 itemTemp。
 * 每件装备都有每局共享库存（config.economy.itemPoolCopies），所以按阶走商店装备、让 acquireItem 自己拒绝超库存的那几件。
 * 注：装备不再住 hand / temp（act3 语义 1），这里只填 itemBench / itemTemp。
 */
function fillItemStorage(ps, extra = 3) {
  const ids = [];
  for (let t = 1; t <= 6; t++) for (const id of ps.gd.shopItemsByTier[t] || []) ids.push(id);
  let i = 0;
  const want = () => ps.itemBench.some((p) => p === null) || ps.itemTemp.filter(Boolean).length < extra;
  while (want()) {
    let placed = false;
    while (i < ids.length) { if (ps.acquireItem(ids[i++], { silent: true })) { placed = true; break; } }
    assert.ok(placed, '整备区能在共享库存里填满');
  }
  assert.equal(ps.itemBench.filter(Boolean).length, ps.itemBench.length, '装备整备区 5 格已满');
  assert.ok(ps.itemTemp.filter(Boolean).length >= extra, 'itemTemp 里已有溢出');
}

const handOrTempItems = (ps) => [...ps.hand, ...ps.temp].filter((p) => p && p.kind === 'item');
const inventory = (ps) => [...ps.hand, ...ps.temp, ...ps.itemBench, ...ps.itemTemp, ...ps.board.values()].filter(Boolean);
const tokensOf = (ps, owner) => inventory(ps).filter((p) => p.kind === 'token' && p.ownerUid === owner.uid);

/** 干员手牌先塞满棋子（干员只住 hand / temp；装备不占这些格子）。 */
function fillHand(ps) {
  const fillers = [...chessOfTier(1), ...chessOfTier(2)].filter((id) => !ps.gd.placeableTokens(id).length);
  for (let i = 0; ps.hand.some((p) => p === null) && i < fillers.length; i++) ps.acquireChess(fillers[i], { silent: true });
  assert.ok(ps.hand.every(Boolean), '干员手牌塞满');
}

/**
 * 在**手牌已满**时获得并部署某名干员：干员与它生成召唤物栈都落进 temp。
 * （旧版是「拿一件装备当填充、把栈换进 temp」—— 装备不再住 hand / temp ⇒ 改用棋子填手牌。）
 */
function ownerWithStackInTemp(m, ps, id) {
  fillHand(ps);
  const owner = ps.acquireChess(id, { silent: true });
  assert.equal(ps.find(owner.uid).area, 'temp', '干员落 temp');
  deploy(m, ps, owner);
  const [stack] = tokensOf(ps, owner);
  assert.equal(ps.find(stack.uid).area, 'temp', '召唤物栈也在 temp');
  return { owner, stack };
}

for (const area of ['hand', 'temp']) {
  for (const itemCount of [1, 2]) {
    test(`sale returns ${itemCount} equipment item(s) to the ITEM storage (bench full ⇒ itemTemp) — ${area} stack`, (t) => {
      const { h, m, ps } = setup(t);
      let owner, stack;
      if (area === 'temp') owner = ownerWithStackInTemp(m, ps, SILENCE).owner;
      else {
        owner = ps.acquireChess(SILENCE, { silent: true });
        deploy(m, ps, owner);
        [stack] = tokensOf(ps, owner);
        assert.equal(ps.find(stack.uid).area, 'hand');
      }
      const items = equip(m, ps, owner, itemCount);
      const other = ps.acquireChess(SILENCE, { silent: true });
      deploy(m, ps, other);
      fillItemStorage(ps);
      // 旧断言「用释放出来的手牌位装装备」不再成立：装备不占手牌位（act3 语义 3）
      assert.equal(handOrTempItems(ps).length, 0, '手牌 / temp 里没有装备');
      const handBefore = ps.hand.filter(Boolean).length;
      const tempBefore = ps.temp.filter(Boolean).length;
      const funds = ps.funds;
      const poolBefore = m.pool.left(SILENCE);
      const copies = owner.poolCopies;
      assert.deepEqual(m.handle(ps.playerId, { t: 'g.sell', uid: owner.uid }), { ok: true });
      assert.equal(ps.find(owner.uid), null);
      assert.deepEqual(tokensOf(ps, owner), []);
      assert.equal(ps.funds, funds + 1, '资金 +1');
      assert.equal(m.pool.left(SILENCE), poolBefore + copies, '池子归还');
      assert.deepEqual(owner.items, []);
      // 每件装备都回到**装备整备区**：visible bench 满 ⇒ itemTemp（件对象与 uid 不变）
      for (const item of items) {
        const loc = ps.find(item.uid);
        assert.equal(loc.piece, item, '同一件装备对象与 uid 回来');
        assert.equal(loc.area, 'itemtemp', 'visible 整备区已满 ⇒ 进 itemTemp');
      }
      assert.equal(ps.itemTemp.filter(Boolean).length, 3 + itemCount, 'itemTemp 多了这几件');
      // 召唤物栈原来的格子空出来，但**不会**被装备占用（装备在手牌/temp 里为 0 件）
      assert.equal(handOrTempItems(ps).length, 0);
      assert.equal(ps.hand.filter(Boolean).length, area === 'hand' ? handBefore - 1 : handBefore, 'hand 只少了那个栈');
      assert.equal(ps.temp.filter(Boolean).length, area === 'temp' ? tempBefore - 1 : tempBefore, 'temp 只少了那个栈');
      assert.deepEqual(h.logs.warn, []);
      checkInvariants(m);
    });
  }
}

// 旧版这 4 条钉的是「手牌/temp 装不下就整笔拒绝（ERR.HAND_FULL）」；装备改住专用整备区后这条前提消失
// （act3 语义 3/4：回收与购买都不占干员手牌位）⇒ 现在应当**照常卖出**，装备进 itemTemp。
for (const { name, ownerId, area, itemCount, stackCount } of [
  { name: 'a full item bench cannot hold two returned items', ownerId: SILENCE, area: 'hand', itemCount: 2, stackCount: 1 },
  { name: 'the returned pair when the item queue is the only place left', ownerId: SILENCE, area: 'temp', itemCount: 2, stackCount: 1 },
  { name: 'a two-summon stack', ownerId: CATHY, area: 'hand', itemCount: 2, stackCount: 2 },
  { name: 'summons on the board', ownerId: SILENCE, area: 'board', itemCount: 1, stackCount: 1 },
]) {
  test(`sale still succeeds when ${name} (equipment needs no hand slot)`, (t) => {
    const { m, ps } = setup(t);
    let owner, stack;
    if (area === 'temp') ({ owner, stack } = ownerWithStackInTemp(m, ps, ownerId));
    else {
      owner = ps.acquireChess(ownerId, { silent: true });
      deploy(m, ps, owner);
      [stack] = tokensOf(ps, owner);
    }
    const items = equip(m, ps, owner, itemCount);
    const other = ps.acquireChess(SILENCE, { silent: true });
    deploy(m, ps, other);
    assert.equal(stack.count, stackCount);
    if (area === 'board') deploy(m, ps, stack, owner.id);
    assert.equal(ps.find(stack.uid).area, area);
    fillItemStorage(ps);
    const funds = ps.funds;
    const poolBefore = m.pool.left(ownerId);
    const copies = owner.poolCopies;
    // 关键：**不是** ERR.HAND_FULL —— 装备不需要手牌位
    assert.deepEqual(m.handle(ps.playerId, { t: 'g.sell', uid: owner.uid }), { ok: true });
    assert.equal(ps.find(owner.uid), null);
    assert.deepEqual(tokensOf(ps, owner), []);
    assert.equal(ps.funds, funds + 1);
    assert.equal(m.pool.left(ownerId), poolBefore + copies);
    for (const item of items) {
      assert.equal(ps.find(item.uid).piece, item);
      assert.equal(ps.find(item.uid).area, 'itemtemp', '装备回装备整备区（可见格满 ⇒ 队列）');
    }
    assert.equal(tokensOf(ps, other).length, 1, '别的干员的召唤物不受影响');
    checkInvariants(m);
  });
}

// 干员本身来自 hand / temp：它那格空出来，但装备依旧回 itemTemp（act3 语义 3：不占干员手牌位）
for (const area of ['hand', 'temp']) {
  test(`sale of a piece that sat in ${area}: that slot frees, the item goes to the item queue`, (t) => {
    const { m, ps } = setup(t);
    let owner;
    if (area === 'hand') {
      owner = ps.acquireChess(SILENCE, { silent: true });
      assert.equal(ps.find(owner.uid).area, 'hand');
    } else {
      const fillers = [...chessOfTier(1), ...chessOfTier(2)].filter((id) => !ps.gd.placeableTokens(id).length);
      for (let i = 0; ps.hand.some((p) => p === null) && i < fillers.length; i++) ps.acquireChess(fillers[i], { silent: true });
      assert.ok(ps.hand.every(Boolean), '干员手牌塞满');
      owner = ps.acquireChess(SILENCE, { silent: true });
      assert.equal(ps.find(owner.uid).area, 'temp');
    }
    const [item] = equip(m, ps, owner, 1);
    fillItemStorage(ps);
    const funds = ps.funds;
    const handBefore = ps.hand.filter(Boolean).length;
    const tempBefore = ps.temp.filter(Boolean).length;
    assert.deepEqual(m.handle(ps.playerId, { t: 'g.sell', uid: owner.uid }), { ok: true });
    assert.equal(ps.find(owner.uid), null);
    assert.equal(ps.find(item.uid).piece, item);
    assert.equal(ps.find(item.uid).area, 'itemtemp', '装备回装备整备区，不占干员那一格');
    assert.equal(ps.funds, funds + 1);
    assert.equal(ps.hand.filter(Boolean).length, area === 'hand' ? handBefore - 1 : handBefore);
    assert.equal(ps.temp.filter(Boolean).length, area === 'temp' ? tempBefore - 1 : tempBefore);
    assert.equal(handOrTempItems(ps).length, 0, '手牌 / temp 里始终没有装备');
    checkInvariants(m);
  });
}
