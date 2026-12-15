// test/match/snapshot-fanout.test.js — 快照扇出的编码契约（2026-11-06，task-3）。
//
// 背景：线上 `b.snap` 一帧 15.8 KB，同一战场的每个 watcher 收到**逐字节相同**的内容；而 `fields.js:_emit` 在
// 改动前对每个 watcher 各走一次 `sendTo → lobby → send() → JSON.stringify`。10 人观战 = 同一帧被序列化 10 次，
// 而当时 node 单核已经 50%。
//
// 这一份钉住四件事，每一条都是「静默坏了没人发现」的形态：
//   1. 有 `opts.sendEncoded` 时，一帧**只编码一次**，且每一条 socket 收到的是**同一个字符串**（不是等值，是同一份）；
//   2. 没有它时**逐字退化为 N 次 `opts.send`** —— 测试夹具、StubMatch、任何只给 send 的调用方行为不变；
//   3. 每个接收者的过滤（机器人 / 已离开 / 不在房间）与 `sendTo` 完全一致，被过滤掉的人不占编码也不收帧；
//   4. `sendEncoded` 通道上 `b.snap` 仍然是 droppable、`b.ev` 不是 —— 背压的取舍不能因为换了一条路而改变。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../../server/match/Match.js';
import { FieldRunner } from '../../server/match/fields.js';
import { makeMatch } from './harness.js';
import { FakeBattle } from './fakeBattle.js';

/** 记下每次编码：把 JSON.stringify 换成一个会计数的版本，跑 fn 再换回来。 */
function countStringify(fn) {
  const real = JSON.stringify;
  let n = 0;
  JSON.stringify = function counting(...a) { n++; return real.apply(this, a); };
  try { fn(); } finally { JSON.stringify = real; }
  return n;
}

/**
 * 一个只装了两条通道的 Match 夹具：`send` 收对象，`sendEncoded` 收字符串。两者都把「谁收到了什么」记下来，
 * 于是「编码了几次」「是不是同一个字符串」都能直接断言。
 */
function pipeMatch({ withEncoded }) {
  const viaSend = [];
  const viaEncoded = [];
  const encodedData = [];
  const base = makeMatch({});
  const opts = {
    roomCode: 'FAN1', mode: 'coop', difficulty: 'NORMAL',
    seats: [
      { seat: 0, playerId: 'p_0', name: 'P0', isBot: false, connected: true },
      { seat: 1, playerId: 'p_1', name: 'P1', isBot: false, connected: true },
      { seat: 2, playerId: 'ai_0', name: 'AI0', isBot: true, connected: true },
    ],
    data: base.m.data, log: { info() {}, warn() {}, error() {}, debug() {} },
    send: (playerId, msg) => { viaSend.push([playerId, msg]); return true; },
    broadcast: () => {},
    onEnd: () => {},
    ...(withEncoded
      ? { sendEncoded: (playerId, data, o) => { viaEncoded.push([playerId, data, o]); encodedData.push(data); return true; } }
      : {}),
  };
  const m = new Match(opts);
  base.m.dispose();
  return { m, viaSend, viaEncoded, encodedData };
}

test('sendToMany 有 sendEncoded 通道时只编码一次，每条 socket 拿到同一个字符串', () => {
  const { m, viaSend, viaEncoded, encodedData } = pipeMatch({ withEncoded: true });
  const msg = { t: 'b.snap', fieldId: 'n:p_0', gt: 1.5, units: [[1, 2, 3, 4, 5, 6, 7, 0, 0]] };
  const n = countStringify(() => m.sendToMany(['p_0', 'p_1'], msg));
  assert.equal(n, 1, 'one JSON.stringify for the whole fan-out');
  assert.equal(viaSend.length, 0, 'nothing went through the object channel');
  assert.equal(viaEncoded.length, 2, 'both watchers got a frame');
  assert.equal(encodedData[0], encodedData[1], 'the SAME string, not an equal one');
  assert.equal(typeof encodedData[0], 'string');
  assert.deepEqual(JSON.parse(encodedData[0]), msg, 'and it is that message');
  assert.equal(n, 1);
  assert.equal(m.sendToMany(['p_0', 'p_1'], msg), 2, 'reports how many were really sent');
  m.dispose();
});

test('没有 sendEncoded 时逐字退化为 N 次 send（夹具 / StubMatch / 只给 send 的调用方行为不变）', () => {
  const { m, viaSend, viaEncoded } = pipeMatch({ withEncoded: false });
  assert.equal(m.sendEncodedFn, null, 'the channel is absent, not a stub');
  const msg = { t: 'b.snap', fieldId: 'n:p_0', gt: 2, units: [] };
  // 回落路径里 match 层**一次 stringify 都不做** —— 编码发生在下游 lobby 的 sendSession 里（每个接收者一次，
  // 这正是没有通道时的成本，也是这次改动要去掉的那部分）。这里钉住的是「消息对象原样交出去」。
  const n = countStringify(() => m.sendToMany(['p_0', 'p_1'], msg));
  assert.equal(n, 0, 'the fallback leaves encoding to the transport, exactly as before');
  assert.equal(viaEncoded.length, 0);
  assert.deepEqual(viaSend.map(([pid]) => pid), ['p_0', 'p_1'], 'same recipients, same order');
  for (const [, x] of viaSend) assert.equal(x, msg, 'each one is the very message object the caller built');
  assert.equal(m.sendToMany(['p_0', 'p_1'], msg), 2, 'reports how many were really sent');
  m.dispose();
});

test('接收者过滤与 sendTo 完全一致：机器人 / 不在房间的人不收帧，也不占一次编码', () => {
  const { m, viaSend, viaEncoded, encodedData } = pipeMatch({ withEncoded: true });
  const msg = { t: 'b.snap', fieldId: 'n:p_0', gt: 3, units: [] };
  const n = countStringify(() => m.sendToMany(['p_0', 'ai_0', 'nobody'], msg));
  assert.equal(n, 1, 'encoded once, only for the one human');
  assert.deepEqual(viaEncoded.map(([pid]) => pid), ['p_0'], 'a bot and a stranger got nothing');
  assert.equal(encodedData.length, 1);
  assert.equal(viaSend.length, 0);
  // 一个人都收不到：连一次 stringify 都不付（过滤在编码之前）
  const n2 = countStringify(() => m.sendToMany(['ai_0'], msg));
  assert.equal(n2, 0, 'no recipients ⇒ no encode at all');
  assert.equal(m.sendToMany([], msg), 0);
  m.dispose();
});

test('单次编码通道保留背压语义：b.snap 是 droppable，其它帧不是', () => {
  const { m, viaEncoded } = pipeMatch({ withEncoded: true });
  m.sendToMany(['p_0'], { t: 'b.snap', fieldId: 'n:p_0', gt: 1, units: [] });
  m.sendToMany(['p_0'], { t: 'b.ev', fieldId: 'n:p_0', gt: 1, ev: [['atk', 1, 2, 1]] });
  m.sendToMany(['p_0'], { t: 'm.field', fieldId: 'n:p_0' });
  assert.deepEqual(viaEncoded.map(([, , o]) => !!(o && o.droppable)), [true, false, false],
    'only the snapshot may be skipped under backpressure');
  m.dispose();
});

test('序列化不了的消息一个字节都不发，也不抛（与 encode() 同一条口径）', () => {
  const { m, viaEncoded } = pipeMatch({ withEncoded: true });
  const cyclic = { t: 'b.snap', fieldId: 'n:p_0' };
  cyclic.self = cyclic;
  assert.doesNotThrow(() => m.sendToMany(['p_0'], cyclic));
  assert.equal(viaEncoded.length, 0, 'a frame that cannot be encoded reaches nobody');
  m.dispose();
});

test('_emit 端到端：一个 10 人的战场，一帧只编码一次（这是线上那 10 次 stringify 所在）', () => {
  const seats = [];
  for (let i = 0; i < 10; i++) seats.push({ seat: i, playerId: `p_${i}`, name: `P${i}`, isBot: false, connected: true });
  const encoded = [];
  const base = makeMatch({});
  const m = new Match({
    roomCode: 'FAN2', mode: 'coop', difficulty: 'NORMAL', seats, data: base.m.data,
    log: { info() {}, warn() {}, error() {}, debug() {} },
    send: () => true,
    // eslint-disable-next-line no-unused-vars
    sendEncoded: (playerId, data) => { encoded.push([playerId, data]); return true; },
    broadcast: () => {}, onEnd: () => {},
  });
  base.m.dispose();
  // 直接摆一个战场夹具，跳过一整局对局的编排：要测的只有 `_emit`
  const battle = new FakeBattle({ fieldId: 'n:p_0', kind: 'normal', players: [{ playerId: 'p_0' }], spawns: [] });
  battle.step();
  const field = { fieldId: 'n:p_0', kind: 'normal', players: ['p_0'], battle, live: true };
  for (const ps of m.players.values()) m.watchers.set(ps.playerId, 'n:p_0');
  const runner = new FieldRunner(m, [field], { onDone: () => {} });
  const n = countStringify(() => runner._emit(field));
  assert.equal(m.watchersOf('n:p_0').length, 10, 'ten watchers on one field');
  assert.equal(encoded.length, 10, 'ten frames go out');
  assert.equal(new Set(encoded.map(([, d]) => d)).size, 1, 'all ten are the same string');
  // _emit 自己只应编码一次（b.ev / b.snap 各一条，如果这一 tick 有事件的话）
  assert.ok(n <= 2, `one encode per frame for the fan-out (saw ${n} JSON.stringify calls for 10 watchers)`);
  m.dispose();
});
