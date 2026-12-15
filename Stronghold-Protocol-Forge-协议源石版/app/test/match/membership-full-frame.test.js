// test/match/membership-full-frame.test.js — 「一次雪崩里 5 个人掉线 = 5 次全房全帧」是不是真的？（2026-11-06，task-3 #5）
//
// task-3 的清单第 5 条假设：`markMembershipChanged()` 让整房下一帧变全帧，所以「一次雪崩里 5 个人掉线 = 5 次全房全帧」，
// 并建议「500 ms 内多次 membership 变化只触发一次全帧」。
//
// 读代码的结论是**它已经是合并的**：`markMembershipChanged` 只做两件事——把 `_pubFull` 与 `_pubDirty` 两个**布尔标记**
// 置真（messaging.js）。真正发帧的 `_maybeSendPublic` 在发出后把 `_pubFull` 清掉，并且受 `DELAYS.PUBLIC_THROTTLE`
// （100 ms）节流。于是同一窗口内任意多次成员变化**只买一帧全量**，不是每次一帧。
//
// 这一份把这个结论钉成断言，免得以后有人「优化」出一份每次变化一帧的实现，也免得下次排障再按错误的假设去改。
// 它同样钉住真正的放大点在哪：不是全量帧的**数量**，而是 (a) 每次 `g.publicFull` 的单播全量帧、(b) 每帧的字节数
// （40 座房 17 KB）——后者正是 `_emit` 单次编码与背压红线要处理的那一半。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DELAYS } from '../../server/match/match/common.js';
import { makeMatch } from './harness.js';

/** 一帧 m.public 是不是全量帧（增量帧带 `delta: true`，全量帧不带）。 */
const isFullPublic = (msg) => msg && msg.t === 'm.public' && msg.delta !== true;

test('同一节流窗口内多次成员变化只买一帧全量 m.public（标记是布尔量，不是计数器）', () => {
  const h = makeMatch({ mode: 'coop', humans: 4, seed: 4101, fake: true });
  const m = h.m;
  m.start();
  h.toPrep(1);
  h.flushAll();

  const before = h.bc.filter((x) => x.t === 'm.public').length;
  // 五个成员在同一个 100 ms 窗口内先后「变了」——一个雪崩的形状。
  // 注意：`_maybeSendPublic` 对「内容没变的全量帧」也会去重（`_lastPubJson`），所以这里必须**真的让视图变一下**，
  // 否则测到的是去重而不是节流。改一个真实字段（重连 / 掉线会改 `connected`，正是这条路径的来源）。
  for (let i = 0; i < 4; i++) m.players.get(`p_${i}`).connected = false;
  for (let i = 0; i < 5; i++) m.markMembershipChanged();
  assert.equal(m._pubFull, true, 'the mark is a flag…');
  assert.equal(m._pubDirty, true);
  h.sched.advance(DELAYS.PUBLIC_THROTTLE + 1);
  m.flush();

  const frames = h.bc.filter((x) => x.t === 'm.public').slice(before);
  const fulls = frames.filter(isFullPublic);
  assert.equal(fulls.length, 1, `five membership changes bought ONE full frame, got ${fulls.length} (of ${frames.length} m.public frames)`);
  assert.equal(m._pubFull, false, 'and the flag is cleared by sending it');
  m.dispose();
});

test('全房全量帧买不到两帧：紧接着再标一次，仍受 100 ms 节流约束', () => {
  const h = makeMatch({ mode: 'coop', humans: 3, seed: 4102, fake: true });
  const m = h.m;
  m.start();
  h.toPrep(1);
  h.flushAll();

  const before = h.bc.filter((x) => x.t === 'm.public').length;
  m.players.get('p_0').connected = false;
  m.markMembershipChanged();
  h.sched.advance(DELAYS.PUBLIC_THROTTLE + 1);
  m.flush();
  // 立刻再来一次（同一个节流窗口），并且这一次视图也真的变了
  m.players.get('p_1').connected = false;
  m.markMembershipChanged();
  m.flush();
  h.sched.advance(10);
  m.flush();

  const fulls = h.bc.filter((x) => x.t === 'm.public').slice(before).filter(isFullPublic);
  assert.equal(fulls.length, 1, 'the second change inside the same 100 ms window waited its turn, it did not buy a frame');
  m.dispose();
});

test('真正的放大点是每次 g.publicFull 的单播全量帧（不是全量帧的数量）', () => {
  // 这条不是要改的行为，是把「放大在哪」写成证据：N 次 g.publicFull ⇒ N 份单播全量帧。
  // 限流在 server/net.js 的 HEAVY_TYPES（heavyPerSec 2 / burst 6），客户端自己的闸门是 PUBLIC_FULL_ASK_MS=2000。
  const h = makeMatch({ mode: 'coop', humans: 4, seed: 4103, fake: true });
  const m = h.m;
  m.start();
  h.toPrep(1);
  h.flushAll();

  const me = 'p_0';
  const before = h.allTo(me, 'm.public').length;
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(m.handle(me, { t: 'g.publicFull' }), { ok: true });
    h.sched.advance(DELAYS.PUBLIC_THROTTLE + 1);
    m.flush();
  }
  const got = h.allTo(me, 'm.public').slice(before);
  assert.ok(got.length >= 3, `three asks ⇒ at least three unicast full frames (saw ${got.length})`);
  assert.ok(got.every(isFullPublic), 'each one is a FULL frame (that is the 17 KB in a 40-seat room)');
  m.dispose();
});
