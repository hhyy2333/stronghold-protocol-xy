// test/net-backpressure.test.js — 背压红线与「被断的是谁」（2026-11-06，task-3 / 22:33 那次故障）。
//
// 改动前：`snapDropBytes` 1 MB、`hardBufferBytes` 16 MB，而且 terminate 时**什么都不记** —— 线上六条长连接在
// 三分钟内掉线，进程里没有任何一行能说出「哪个 playerId、哪个 IP、当时排了多少字节」。重连风暴看起来像客户端
// 的问题，实际是服务端自己的决定。
//
// 这一份钉住：
//   1. 两条红线的值（256 KB / 8 MB）与它们的**含义**：droppable 帧先被跳过，非 droppable 帧永远不为背压让路；
//   2. 越过硬上限必然 terminate，并且日志里点名 playerId / IP / 队列字节；
//   3. 计数器单调增，且经 `createTrafficCounter().snapshot().backpressure` 暴露给 `/healthz?traffic=1`；
//   4. `sendEncoded` 与 `send` 同一条背压路径（一个「只省 CPU」的改动不能顺手把保护绕过去）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NET_DEFAULTS, encode, send, sendRaw, sendEncoded, isDroppable,
  backpressureStats, resetBackpressureStats, Network, SessionRegistry,
} from '../server/net.js';
import { createTrafficCounter } from '../server/http/traffic.js';

const quiet = { info() {}, warn() {}, error() {}, debug() {} };

/** A fake ws that records what it was handed; `queued` is its bufferedAmount. Enough of the ws surface for Network. */
function fakeWs(queued = 0) {
  const handlers = new Map();
  const ws = {
    readyState: 1,
    bufferedAmount: queued,
    frames: [],
    terminated: false,
    send(data) { this.frames.push(data); },
    terminate() { this.terminated = true; },
    on(ev, fn) { (handlers.get(ev) || handlers.set(ev, []).get(ev)).push(fn); return this; },
    once(ev, fn) { return this.on(ev, fn); },
    off() { return this; },
    emit(ev, ...args) { for (const fn of handlers.get(ev) || []) fn(...args); },
    close() { this.readyState = 3; this.emit('close'); },
  };
  return ws;
}

test('the two red lines are what the incident review asked for', () => {
  assert.equal(NET_DEFAULTS.snapDropBytes, 256 << 10, '256 KB — drop b.snap earlier instead of letting it pile up');
  assert.equal(NET_DEFAULTS.hardBufferBytes, 8 << 20, '8 MB — half the old ceiling');
  assert.ok(NET_DEFAULTS.snapDropBytes < NET_DEFAULTS.hardBufferBytes, 'and there is still room between them');
});

test('droppable frames are skipped over snapDropBytes; a frame that may not be dropped never is', () => {
  resetBackpressureStats();
  // 挤在两条红线之间：droppable 该被丢，普通帧该照发
  const ws = fakeWs(NET_DEFAULTS.snapDropBytes + 1);
  assert.equal(sendRaw(ws, '{"t":"b.snap"}', { droppable: true }), false, 'b.snap is skipped');
  assert.equal(ws.frames.length, 0);
  assert.equal(backpressureStats().snapDropped, 1, 'and counted');
  assert.equal(sendRaw(ws, '{"t":"m.public"}', { droppable: false }), true, 'm.public must reach the client');
  assert.equal(ws.frames.length, 1);
  assert.equal(ws.terminated, false);
  // 同一帧在空闲 socket 上照发
  const idle = fakeWs(0);
  assert.equal(sendRaw(idle, '{"t":"b.snap"}', { droppable: true }), true);
  assert.equal(idle.frames.length, 1);
});

test('past the hard ceiling the socket is terminated AND the log names the player, the address and the queue', () => {
  resetBackpressureStats();
  const lines = [];
  const log = { info() {}, error() {}, debug() {}, warn: (m) => lines.push(m) };
  const ws = fakeWs(NET_DEFAULTS.hardBufferBytes + 1);
  // the Network registers the owner at connect time; here we drive that path directly
  const net = new Network({ registry: new SessionRegistry(), handler: { onMessage: () => undefined }, log, options: {} });
  net.handleConnection(ws, { socket: { remoteAddress: '203.0.113.7', remotePort: 5000 } });
  // bind a session so the log can name a playerId (the owner closure reads conn.session)
  const session = net.registry.create('被断的人');
  session.ws = ws;
  session.connected = true;
  const conn = net.conns.get(ws);
  conn.session = session;

  assert.equal(sendRaw(ws, '{"t":"b.snap"}', { droppable: true, log }), false);
  assert.equal(ws.terminated, true, 'past 8 MB the socket goes');
  assert.equal(lines.length, 1, 'and exactly one warning says so');
  assert.match(lines[0], new RegExp(session.playerId), 'the warning names the player');
  assert.match(lines[0], /203\.0\.113\.7/, 'and the address');
  assert.match(lines[0], new RegExp(`${Math.round((NET_DEFAULTS.hardBufferBytes + 1) / 1024)} KB queued`), 'and how much was queued');
  const bp = backpressureStats();
  assert.equal(bp.hardTerminated, 1);
  assert.equal(bp.lastTerminated.playerId, session.playerId);
  assert.equal(bp.lastTerminated.ip, '203.0.113.7');
  assert.equal(bp.lastTerminated.queued, NET_DEFAULTS.hardBufferBytes + 1);
  net.close();
});

test('a terminated socket with no session still logs (an anonymous socket is the case that used to vanish)', () => {
  resetBackpressureStats();
  const lines = [];
  const log = { info() {}, error() {}, debug() {}, warn: (m) => lines.push(m) };
  const net = new Network({ registry: new SessionRegistry(), handler: { onMessage: () => undefined }, log, options: {} });
  const ws = fakeWs(NET_DEFAULTS.hardBufferBytes + 1);
  net.handleConnection(ws, { socket: { remoteAddress: '198.51.100.4', remotePort: 1234 } });
  sendRaw(ws, '{"t":"b.snap"}', { droppable: true, log });
  assert.equal(ws.terminated, true);
  assert.match(lines[0], /player \(none\)/, 'no session ⇒ says so rather than printing "undefined"');
  assert.match(lines[0], /198\.51\.100\.4/);
  net.close();
});

test('sendEncoded is the same backpressure path as send (only the CPU is saved, never the guard)', () => {
  resetBackpressureStats();
  const ws = fakeWs(NET_DEFAULTS.snapDropBytes + 1);
  assert.equal(sendEncoded(ws, '{"t":"b.snap"}', { droppable: true }), false, 'congested: skipped');
  assert.equal(sendEncoded(ws, '{"t":"b.snap"}', { droppable: false }), true, 'not droppable: sent');
  assert.equal(sendEncoded(ws, null), false, 'a non-string is never written to the wire');
  assert.equal(sendEncoded(ws, { t: 'b.snap' }), false, 'passing the OBJECT is the mistake this rejects');
  // …and `send` on the same socket behaves identically
  const other = fakeWs(NET_DEFAULTS.snapDropBytes + 1);
  assert.equal(send(other, { t: 'b.snap' }), false);
  assert.equal(send(other, { t: 'b.ev', ev: [] }), true);
});

test('the counters reach /healthz?traffic=1 through the traffic snapshot', () => {
  resetBackpressureStats();
  const tc = createTrafficCounter({ now: () => 1000 });
  assert.deepEqual(tc.snapshot().backpressure, { snapDropped: 0, hardTerminated: 0, lastTerminated: null },
    'a fresh process reports zeros, not an absent block');
  const ws = fakeWs(NET_DEFAULTS.snapDropBytes + 1);
  sendRaw(ws, 'x', { droppable: true });
  sendRaw(ws, 'x', { droppable: true });
  const bp = tc.snapshot().backpressure;
  assert.equal(bp.snapDropped, 2, 'drops are counted where the decision is made and published here');
  assert.equal(typeof bp.hardTerminated, 'number');
});

test('isDroppable still means exactly one frame type', () => {
  assert.equal(isDroppable({ t: 'b.snap' }), true);
  for (const t of ['b.ev', 'm.public', 'm.private', 'b.start', 'b.end', 'm.result']) assert.equal(isDroppable({ t }), false, t);
  assert.equal(isDroppable(null), false);
  assert.equal(encode({ t: 'b.snap' }), '{"t":"b.snap"}');
  assert.equal(encode({ a: 1n }), null, 'unserializable ⇒ null, never a throw');
});

test('an unreadable owner never costs the terminate: the guard is the important half', () => {
  resetBackpressureStats();
  const log = { info() {}, error() {}, debug() {}, warn: () => { throw new Error('the log itself blew up'); } };
  const ws = fakeWs(NET_DEFAULTS.hardBufferBytes + 1);
  assert.doesNotThrow(() => sendRaw(ws, 'x', { droppable: true, log }));
  assert.equal(ws.terminated, true, 'the socket is gone even though the log threw');
  assert.equal(backpressureStats().hardTerminated, 1, 'and the counter moved');
});
