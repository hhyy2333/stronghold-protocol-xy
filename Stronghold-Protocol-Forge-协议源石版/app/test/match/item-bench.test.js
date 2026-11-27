// test/match/item-bench.test.js — 装备整备区（act3，业主 2026-11-11：装备有专门的放置区，不再与干员共用存放区）
//
// 服务端契约（Lead 2026-11-11，PlayerState / pieces.js）：
//   * `itemBench` 可见 5 格（GEO.ITEM_SIZE），`itemTemp` 无界溢出队列；
//   * `stow(piece)` 按 kind 分流、`find(uid)` 认得 'itembench' / 'itemtemp'；
//   * `recompute()` 调 `_fillItemBenchFromTemp()`，腾出格子后队列自动移入；
//   * 干员手牌（hand / temp）永远不出现 item。
// 这份测试钉住的是**规则**，不碰战斗侧：第 6 件进队列、腾格子自动移入、溢出不拦 Ready、
// 干员手牌不含装备、池子 held 把队列算进去、`g.equip` 能直接装备还在队列里的件。
// Run: node --test test/match/item-bench.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, give, checkInvariants, DATA } from './harness.js';

const ITEMS = Object.values(DATA.items)
  .filter((i) => !i.isGolden && i.itemType === 'EQUIP' && !i.shopExcluded)
  .map((i) => i.id)
  .sort();

const benchItems = (ps) => ps.itemBench.filter((p) => p && p.kind === 'item');
const queuedItems = (ps) => ps.itemTemp.filter((p) => p && p.kind === 'item');
const handItems = (ps) => [...ps.hand, ...ps.temp].filter((p) => p && p.kind === 'item');

function started(seed = 11) {
  const h = makeMatch({ humans: 1, bots: 1, seed }).start();
  return { h, m: h.m, ps: h.ps('p_0') };
}

test('装备整备区：可见 5 格，第 6 件进溢出队列，腾出格子后自动移入', () => {
  const { h, m, ps } = started();
  assert.equal(ps.itemBench.length, 5, 'GEO.ITEM_SIZE = 5 个可见格');
  assert.equal(ps.itemBench.filter(Boolean).length, 0);
  for (let i = 0; i < 5; i++) ps.acquireItem(ITEMS[i], { source: 'grant' });
  assert.equal(benchItems(ps).length, 5, '前 5 件都在可见格');
  assert.equal(queuedItems(ps).length, 0, '还没溢出');
  const sixth = ps.acquireItem(ITEMS[5], { source: 'grant' });
  assert.equal(benchItems(ps).length, 5, '可见格仍是 5');
  assert.equal(queuedItems(ps).length, 1, '第 6 件进队列');
  assert.ok(!benchItems(ps).includes(sixth) && queuedItems(ps).includes(sixth));
  assert.deepEqual(ps.find(sixth.uid)?.area, 'itemtemp', 'find 认得队列区');
  // 腾一个格子：销毁第一件 → recompute 把队列里那件移进来
  const first = benchItems(ps)[0];
  assert.deepEqual(ps.find(first.uid)?.area, 'itembench');
  h.toPrep(1); // 销毁 / 出售只在整备期
  assert.deepEqual(ps.destroy(first.uid), { ok: true }, '销毁一件');
  ps.recompute();
  assert.equal(benchItems(ps).length, 5, '队列那件补进可见格');
  assert.equal(queuedItems(ps).length, 0);
  assert.deepEqual(ps.find(sixth.uid)?.area, 'itembench');
  checkInvariants(m);
});

test('装备永远不进干员手牌 / temp；干员手牌满了也照收装备', () => {
  const { h, m, ps } = started(12);
  // 干员手牌塞满
  const chessIds = Object.values(DATA.chess).filter((c) => c.visible && !c.isGolden).map((c) => c.chessId).sort();
  let n = 0;
  for (const id of chessIds) {
    if (ps.hand.every(Boolean)) break;
    give(m, ps, id, 'hand');
    n++;
  }
  assert.ok(ps.hand.every(Boolean), `干员手牌已满（${n} 件）`);
  for (let i = 0; i < 7; i++) ps.acquireItem(ITEMS[i % ITEMS.length], { source: 'grant' });
  assert.equal(handItems(ps).length, 0, '手牌 / temp 里没有装备');
  assert.equal(benchItems(ps).length, 5);
  assert.equal(queuedItems(ps).length, 2, '溢出两件都在队列');
  // 溢出**不拦** Ready
  h.toPrep(1);
  assert.deepEqual(ps.setReady(true), { ok: true }, '队列里还有溢出装备也能 Ready');
  checkInvariants(m);
});

test('池子 held 把溢出队列算进去（6 个不同件：5 可见 + 1 队列）', () => {
  const { h, m, ps } = started(13);
  const ids = ITEMS.slice(0, 6);
  assert.equal(new Set(ids).size, 6, '六件互不相同（同件会合成，干扰计数）');
  const pieces = ids.map((id) => ps.acquireItem(id, { source: 'grant' }));
  const queued = pieces[5];
  assert.ok(queuedItems(ps).includes(queued), '第 6 件在队列里');
  assert.equal(benchItems(ps).length, 5);
  for (const id of ids) assert.equal(m.itemPool.held(id), 1, `池子 held(${id}) 把队列里那件也算进去`);
  // 溢出那件被装备（离开队列）后 held 仍是 1（装备在干员身上也占份额）
  const carrier = give(m, ps, chessIdsOf(m)[0], 'board', [10, 4]);
  h.toPrep(1);
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: queued.uid, targetUid: carrier.uid }), { ok: true });
  checkInvariants(m);
});

test('g.equip 能直接装备还在队列里的那件', () => {
  const { h, m, ps } = started(14);
  for (let i = 0; i < 6; i++) ps.acquireItem(ITEMS[i % ITEMS.length], { source: 'grant' });
  const queued = queuedItems(ps)[0];
  assert.ok(queued, '队列里有一件');
  const carrier = give(m, ps, chessIdsOf(m)[0], 'board', [10, 4]);
  h.toPrep(1);
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: queued.uid, targetUid: carrier.uid }), { ok: true });
  assert.equal(carrier.items.length, 1, '装上了');
  assert.equal(queuedItems(ps).length, 0, '队列少一件（补位不受影响）');
  checkInvariants(m);
});

function chessIdsOf(m) {
  return Object.values(DATA.chess).filter((c) => c.visible && !c.isGolden && !c.isDiy).map((c) => c.chessId).sort();
}
