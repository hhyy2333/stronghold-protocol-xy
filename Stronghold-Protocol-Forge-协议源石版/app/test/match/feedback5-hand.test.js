// GitHub #82 (second part): the hand rules of PRTS 卫戍协议/帮助 §手牌区 — 「手牌区域分为10个常规手牌区和5个临时手牌区。当
// 常规手牌区全满无空位时，玩家将无法执行使手牌溢出的操作」 and 「溢出单位会自动进入临时手牌区，常规手牌区出现空位时自动移入」.
//
// act3（业主 2026-11-11）之后，**手牌区只放干员**：官方教程 key_auto_chess_hand_equip_tile「这里是**装备专用**的整备区，
// 我们获得的所有装备都会首先放置在这里。」⇒ 装备住 itemBench（可见 5 格）+ itemTemp（无界队列），
//   * 「手牌满」只拦**干员**的购买 / 奖励选择（以及会合成干员的那些）；装备的购买 / 奖励 / 合成**不占手牌位**，也不拦；
//   * 空出来的手牌位只由**干员**填充（temp 的干员从右往左移入）；装备的销毁 / 装备上手都不再腾出手牌位。
// 本文件据此改写，每条断言都钉住件数 / 件 id / 区域。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERR } from '../../shared/constants.js';
import { DATA, makeMatch, give, giveItem, checkInvariants, chessOfTier, legalTileFor } from './harness.js';

/** 装备（无装备副作用、互不相同）：用来填**装备整备区**。 */
const PLAIN = Object.values(DATA.items)
  .filter((i) => i.itemType === 'EQUIP' && !i.isGolden && i.kind === 'passive')
  .map((i) => i.itemId ?? i.id).filter(Boolean);

/** Solo 标准 (untimed) PREP R1 with an empty board and hand, 100 funds, a known stage. */
function prep(seed) {
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', seed }).start();
  h.toPrep(1);
  h.setStage('act2autochess_m04');
  const ps = h.ps('p_0');
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  ps.hand.fill(null);
  ps.recompute();
  ps.funds = 100;
  return { h, m: h.m, ps };
}

/**
 * 用**棋子**塞满常规手牌（装备不再住 hand / temp —— act3 语义 1）。同 base id 的棋子会两两合成、把手牌位还回来，
 * 所以每个 id 只放一次。
 */
function fillHand(ps, m, skip = []) {
  const ids = [...chessOfTier(1), ...chessOfTier(2), ...chessOfTier(3)]
    .filter((id) => !skip.includes(id) && m.pool.has(id) && !m.gd.placeableTokens(id).length);
  for (const id of ids) {
    if (!ps.hand.some((x) => x == null)) break;
    if (ps.hand.some((p) => p && m.gd.baseIdOf(p.id) === m.gd.baseIdOf(id))) continue;
    give(m, ps, id, 'hand');
  }
  assert.ok(ps.hand.every(Boolean), '干员手牌塞满');
}

const mergeable = (m) => chessOfTier(1, (c) => c.position === 'MELEE').find((id) => m.pool.has(id) && m.gd.mergeCount(id) === 3);

test('手牌满时：会合成**干员**的购买 / 奖励仍被拒绝；**装备**的购买不受手牌影响（在整备区里合成），钱只花在成功的买上', () => {
  const { m, ps } = prep(8201);
  const id = mergeable(m);
  give(m, ps, id, 'hand', 0);
  give(m, ps, id, 'hand', 1);
  fillHand(ps, m);
  assert.ok(ps.completesChessMerge(id));
  // 装备整备区里放一件 twin（act3：装备只住 itemBench / itemTemp）
  const twin = PLAIN[0];
  const twinPiece = giveItem(m, ps, twin, 'itembench', 0);
  assert.equal(ps.find(twinPiece.uid).area, 'itembench');
  assert.ok(ps.completesItemMerge(twin));
  ps.shop.slots[0] = { kind: 'chess', id, basePrice: m.gd.chessPrice(id), frozen: false, sold: false };
  const itemSlot = ps.shop.slots.findIndex((s, i) => i > 0 && s && s.kind === 'item');
  ps.shop.slots[itemSlot] = { kind: 'item', id: twin, basePrice: 2, frozen: false, sold: false };
  const left = m.pool.left(id);
  // 干员：手牌满 ⇒ 拒绝，钱不花、池子不动
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { error: ERR.HAND_FULL }, '第三张干员 = 会合成，手牌满 ⇒ 拒绝');
  assert.equal(ps.funds, 100, '没花任何钱');
  assert.equal(m.pool.left(id), left, '没取走干员池的一份');
  // 装备：手牌满**不拦**（装备住装备整备区，act3 语义 4）—— 买下来在整备区里合成金装
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: itemSlot }), { ok: true }, '装备购买不受手牌满限制');
  assert.equal(ps.funds, 98, '花了装备价 2');
  const golden = m.gd.goldenIdOf(twin);
  const inBench = [...ps.itemBench, ...ps.itemTemp].filter((x) => x && x.id === golden);
  assert.equal(inBench.length, 1, '两件白装在整备区里合成一件金装');
  assert.ok(![...ps.itemBench, ...ps.itemTemp].some((x) => x && x.id === twin), '白装不再剩下');
  assert.equal([...ps.hand, ...ps.temp].filter((x) => x && x.kind === 'item').length, 0, '装备不进干员手牌');
  // 干员的奖励选择同理：会合成就会被拒绝
  ps.pushRewardOffer('merge', { ids: [id] });
  assert.deepEqual(m.handle('p_0', { t: 'g.reward', idx: 0 }), { error: ERR.HAND_FULL }, '会合成的干员奖励仍拒绝');
  assert.equal(ps.countCopies(m.gd.baseIdOf(id)), 2, 'no merge');
  // 腾出一个手牌位（**卖掉**一张干员；g.destroy 只收装备）后，买那张干员就通过并合成：精英进手牌
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: ps.hand[9].uid }), { ok: true });
  assert.equal(ps.funds, 99, '卖回 1 资金');
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  assert.ok(ps.hand.some((p) => p && p.id === m.gd.goldenIdOf(id)), 'the elite in the hand');
  assert.equal(ps.hand.filter(Boolean).length, 8, '10 − 1 destroyed − 2 copies + the elite');
  checkInvariants(m);
  m.dispose();
});

test('手牌满时卖出**干员**：腾出的格子由 temp 的干员从右往左补上；Ready 跟着变', () => {
  const { m, ps } = prep(8202);
  const sold = give(m, ps, chessOfTier(2).find((x) => m.pool.has(x)), 'hand', 4);
  fillHand(ps, m);
  const ids = chessOfTier(3).filter((x) => m.pool.has(x));
  const first = give(m, ps, ids[0], 'temp', 4); // the first overflow takes the rightmost temp slot (stow → freeSlot)
  const second = give(m, ps, ids[1], 'temp', 3);
  assert.ok(ps.temp.includes(first) && ps.temp.includes(second), 'a full hand: both wait in temp');
  assert.equal(ps.privateView().canReady, false);
  checkInvariants(m);
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: sold.uid }), { ok: true });
  assert.equal(ps.hand[4], first, 'the rightmost temp piece moves into the freed slot');
  assert.ok(ps.temp.includes(second) && !ps.temp.includes(first));
  assert.equal(ps._tempDue.has(first.uid), false, 'no longer due at the prep deadline');
  assert.equal(ps.privateView().canReady, false, 'one left in temp');
  checkInvariants(m);
  // 第二次腾位也是**干员**（卖掉它；装备不在手牌里，`g.destroy` 本来也只收装备）
  assert.equal(ps.hand[7].kind, 'chess');
  const fundsBefore = ps.funds;
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: ps.hand[7].uid }), { ok: true });
  assert.equal(ps.funds, fundsBefore + 1);
  assert.equal(ps.hand[7], second);
  assert.ok(ps.tempEmpty);
  assert.equal(ps.privateView().canReady, true);
  assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: true }), { ok: true });
  checkInvariants(m);
  m.dispose();
});

test('从手牌部署干员会腾出格子（temp 补进）；从**装备整备区**装上一件装备不占也不用干员手牌位', () => {
  const { m, ps } = prep(8203);
  const id = chessOfTier(1, (c) => c.position === 'MELEE' && !m.gd.placeableTokens(c.chessId).length).find((x) => m.pool.has(x));
  const card = give(m, ps, id, 'hand', 9);
  fillHand(ps, m);
  const t1 = give(m, ps, chessOfTier(2).find((x) => m.pool.has(x)), 'temp', 4);
  const t2 = give(m, ps, chessOfTier(2).filter((x) => m.pool.has(x) && x !== t1.id)[0], 'temp', 3);
  const [r, c] = legalTileFor(m, ps, id);
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: card.uid, to: { area: 'board', row: r, col: c } }), { ok: true });
  assert.equal(ps.hand[9], t1, 'the deployed card\'s slot took the temp piece');
  checkInvariants(m);
  // 装上一件装备：装备来自**装备整备区**，手牌与 temp 都不动（act3 语义 1 / 4）
  const item = giveItem(m, ps, PLAIN[0], 'itembench');
  const handBefore = ps.hand.slice();
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: item.uid, targetUid: card.uid }), { ok: true });
  assert.deepEqual(ps.hand, handBefore, '装装备不腾手牌位（装备不占手牌）');
  assert.deepEqual(ps.temp.filter(Boolean), [t2], 'temp 里剩下的干员不会被吸进来');
  assert.ok(card.items.some((it) => it.uid === item.uid), '装备在干员身上');
  assert.equal(ps.find(item.uid).area, 'equipped');
  checkInvariants(m);
  m.dispose();
});

test('获得一张会与手牌两张合成的干员：精英占一个新格子，另一个空位由 temp 补上', () => {
  const { m, ps } = prep(8204);
  const id = mergeable(m);
  give(m, ps, id, 'hand', 0);
  give(m, ps, id, 'hand', 1);
  fillHand(ps, m);
  const ids = chessOfTier(3).filter((x) => m.pool.has(x));
  const t1 = give(m, ps, ids[0], 'temp', 4);
  const t2 = give(m, ps, ids[1], 'temp', 3);
  const elite = ps.acquireChess(id, { source: 'grant' });
  assert.ok(elite && m.gd.isGolden(elite.id));
  assert.equal(ps.hand[1], elite, 'the elite: the hand\'s next free slot (right → left)');
  assert.equal(ps.hand[0], t1, 'the other freed slot: the rightmost temp piece');
  assert.deepEqual(ps.temp.filter(Boolean), [t2], 'the hand is full again: the other waits');
  checkInvariants(m);
  m.dispose();
});

test('卖出一名已部署的召唤师：它的召唤物栈离开手牌，那格由 temp 的干员补上', () => {
  const { m, ps } = prep(8205);
  const owner = Object.values(DATA.chess).find((c) => c.visible && !c.isGolden && m.pool.has(c.chessId) && m.gd.placeableTokens(c.chessId).length && legalTileFor(m, ps, c.chessId));
  assert.ok(owner, 'a chess with a manually deployable summon');
  const op = give(m, ps, owner.chessId, 'board', legalTileFor(m, ps, owner.chessId));
  const stackAt = ps.hand.findIndex((p) => p && p.kind === 'token' && p.ownerUid === op.uid);
  assert.ok(stackAt >= 0, 'its summon stack joined the hand');
  fillHand(ps, m);
  const t = give(m, ps, chessOfTier(2).find((x) => m.pool.has(x) && !m.gd.placeableTokens(x).length), 'temp', 4);
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: op.uid }), { ok: true });
  assert.equal(ps.hand[stackAt], t, 'the stack\'s slot took the temp piece');
  assert.ok(ps.tempEmpty);
  checkInvariants(m);
  m.dispose();
});
