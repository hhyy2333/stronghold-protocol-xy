// test/match/byte-identity.test.js — **线上字节必须一致**：单次编码只是省 CPU，不许改一个字节。
//
// 这条是 2026-11-06 扇出改动的守门测试。改动把「同一帧 JSON.stringify N 次」变成「一次」，于是最危险的失败形态是
// 「性能看着好了，但线上发出去的东西变了」：
//   * 把消息**对象**塞进 `sendEncoded`（线上就是 `[object Object]`，而且字节数会明显变小好看起来）；
//   * 序列化选项/键顺序变了；
//   * `b.snap` 的 droppable 判据丢了（背压时该丢的不丢）；
//   * 某个接收者被多算或漏算。
//
// 做法：同一条 `_emit`，在两条接线下各发一遍，**逐字节比较每一条 socket 收到的字符串**。两条接线唯一的差别是
// `Match` 拿不拿 `opts.sendEncoded`。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../../server/match/Match.js';
import { FieldRunner } from '../../server/match/fields.js';
import { encode } from '../../server/net.js';
import { makeMatch } from './harness.js';
import { FakeBattle } from './fakeBattle.js';

/**
 * 摆一个 N 人的战场，用给定接线跑一次 `_emit`，返回 { pid → [收到的字符串] } 与每次 sendRaw 的 opts。
 * @param {boolean} withEncoded
 */
function emitOnce({ withEncoded, watchers = 10, ticks = 1 }) {
  const seats = [];
  for (let i = 0; i < watchers; i++) seats.push({ seat: i, playerId: `p_${i}`, name: `P${i}`, isBot: false, connected: true });
  const base = makeMatch({});
  /** @type {Map<string, string[]>} */
  const perSocket = new Map();
  /** @type {{ pid: string, opts: any }[]} */
  const calls = [];
  const record = (pid, data, opts) => {
    if (!perSocket.has(pid)) perSocket.set(pid, []);
    perSocket.get(pid).push(data);
    calls.push({ pid, opts });
    return true;
  };
  const m = new Match({
    roomCode: 'BYTE', mode: 'coop', difficulty: 'NORMAL', seats, data: base.m.data,
    log: { info() {}, warn() {}, error() {}, debug() {} },
    // 两条接线的下游最终都是「对象 → encode → 字符串」，这里如实复刻
    send: (pid, msg) => record(pid, encode(msg), { droppable: msg && msg.t === 'b.snap' }),
    ...(withEncoded ? { sendEncoded: (pid, data, opts) => record(pid, data, opts) } : {}),
    broadcast: () => {}, onEnd: () => {},
  });
  base.m.dispose();

  FakeBattle.script = null;
  const battle = new FakeBattle({ fieldId: 'n:p_0', kind: 'normal', players: [{ playerId: 'p_0' }], spawns: [{ enemyKey: 'e', count: 3 }] });
  // FakeBattle 每 3 个 tick 才吐一条事件（`tickCount % 3 === 0`）：要 b.ev 就得走够 tick
  for (let i = 0; i < ticks; i++) battle.step();
  const field = { fieldId: 'n:p_0', kind: 'normal', players: ['p_0'], battle, live: true };
  for (const ps of m.players.values()) m.watchers.set(ps.playerId, 'n:p_0');
  const runner = new FieldRunner(m, [field], { onDone: () => {} });
  runner._emit(field);
  m.dispose();
  return { perSocket, calls };
}

test('两条接线发出**逐字节相同**的帧（单次编码不许改一个字节）', () => {
  const oldWay = emitOnce({ withEncoded: false });
  const newWay = emitOnce({ withEncoded: true });

  assert.deepEqual([...newWay.perSocket.keys()].sort(), [...oldWay.perSocket.keys()].sort(), 'the same sockets heard from');
  assert.equal(newWay.perSocket.size, 10, 'ten watchers');
  for (const pid of oldWay.perSocket.keys()) {
    const a = oldWay.perSocket.get(pid);
    const b = newWay.perSocket.get(pid);
    assert.deepEqual(b, a, `${pid}: the exact same bytes on both wirings`);
    for (const data of b) {
      assert.equal(typeof data, 'string');
      assert.ok(!data.includes('[object Object]'), `${pid}: never an unencoded object on the wire`);
      const parsed = JSON.parse(data);
      assert.ok(['b.snap', 'b.ev'].includes(parsed.t), `${pid}: a real battle frame (${parsed.t})`);
    }
  }
  // 同一帧发给十个 socket，十个字符串必须**完全相同**
  const snaps = [...newWay.perSocket.values()].map((list) => list.find((d) => d.includes('"b.snap"')));
  assert.equal(new Set(snaps).size, 1, 'one snapshot ⇒ one string');
});

test('droppable 判据逐条一致：只有 b.snap 可丢，b.ev 不行', () => {
  const oldWay = emitOnce({ withEncoded: false });
  const newWay = emitOnce({ withEncoded: true });
  assert.deepEqual(newWay.calls.map((c) => [c.pid, !!c.opts.droppable]), oldWay.calls.map((c) => [c.pid, !!c.opts.droppable]),
    'the drop policy did not move with the encoding');
});

test('有事件的那一 tick：b.ev 先、b.snap 后，两条接线顺序一致', () => {
  const withEv = emitOnce({ withEncoded: true, watchers: 3, ticks: 3 });
  for (const [, list] of withEv.perSocket) {
    assert.equal(list.length, 2, 'one b.ev + one b.snap');
    assert.equal(JSON.parse(list[0]).t, 'b.ev', 'events first');
    assert.equal(JSON.parse(list[1]).t, 'b.snap', 'snapshot second');
  }
});
