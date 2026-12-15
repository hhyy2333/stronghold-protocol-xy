// test/match/ws-fanout-bench.mjs — 快照扇出的离线基准（不是测试；`node test/match/ws-fanout-bench.mjs` 手动跑）。
//
// 为什么要它：线上 10 人房一个战场每 10 帧/秒、每帧 15.8 KB，扇到 10 个 watcher 就是 1.58 MB/s payload；
// 而这 10 份内容**完全相同**。改动前 `FieldRunner._emit` 对每个 watcher 走一遍
// `Match.sendTo → lobby.sendToPlayer → sendSession → send() → JSON.stringify`，同一帧被序列化 10 次。
//
// 这里用**真的** `FieldRunner._emit` 跑两种接线：
//   * `noEncoded`  —— 只给 opts.send（改动前 / 测试夹具 / StubMatch 的接线），编码在下游每个接收者一次；
//   * `encoded`    —— 另给 opts.sendEncoded（lobby 接上 sendRaw 之后的接线），一帧只编码一次。
// 两者的 send/sendEncoded 都落到同一个假 socket 上（真的 `encode()` + `sendRaw()` + 背压判定），所以 payload
// 字节与线上可比，只有 CPU 那一列会不同。
//
// 用法：`node test/match/ws-fanout-bench.mjs [watchers] [emits] [units]`，默认 10 / 60 / 350（≈15.8 KB 一帧）。
import { FieldRunner } from '../../server/match/fields.js';
import { encode, sendEncoded } from '../../server/net.js';
import { MatchMessaging } from '../../server/match/match/messaging.js';

const WATCHERS = Number(process.argv[2]) || 10;
const EMITS = Number(process.argv[3]) || 60;
/** 单位数：线上实测一帧 15.8 KB，按这里的元组形状约 45 B/单位 ⇒ 350 个单位复现同一个量级。 */
const UNITS = Number(process.argv[4]) || 350;

/** 单位元组（`server/sim/snapshot.js snapshotUnits` 的 9 元 + elem 5 元）：15.8 KB 一帧的来源。 */
function unitsAt(t) {
  const out = [];
  for (let i = 0; i < UNITS; i++) {
    out.push([
      1000 + i,
      Math.round((i * 1.37 + t * 0.6) * 100) / 100,
      Math.round((i * 0.83 - t * 0.2) * 100) / 100,
      Math.round(1000 - (i * 13.7 + t) * 10) / 10,
      1200,
      Math.round((t * 2.5) % 40),
      40,
      i % 3,
      i % 5,
      'burn', Math.round(t * 0.1 * 100) / 100, t, 3,
    ]);
  }
  return out;
}

/** A Battle-shaped stand-in: 只有 `_emit` 会读的那几个成员。 */
function makeBattle(fieldId) {
  let ticks = 0;
  return {
    fieldId,
    time: 0,
    finished: false,
    _ev: [],
    step() {
      ticks++;
      this.time = ticks * (1 / 30);
      if (ticks % 2 === 0) this._ev.push(['atk', 1000 + (ticks % 40), 1000 + ((ticks + 7) % 40), Math.round(this.time * 1000) / 1000]);
      if (ticks % 9 === 0) this._ev.push(['dmg', 1000 + (ticks % 40), 137, Math.round(this.time * 1000) / 1000]);
    },
    drainEvents() { const e = this._ev; this._ev = []; return e; },
    snapshot() {
      return { fieldId, t: Math.round(this.time * 1000) / 1000, units: unitsAt(this.time), dp: 42, killed: 17, total: 64, resolved: 21 };
    },
  };
}

/**
 * 生产路径的最小复刻。`channel`：
 *   'noEncoded' — Match 只有 opts.send（编码在下游，每个接收者一次）
 *   'encoded'   — 另有 opts.sendEncoded（编码在 `_emit` 里一次）
 *
 * `sendToMany` **直接用生产的 MatchMessaging 实现**（只借它的两个方法），所以量的就是上线那条代码路径。
 */
function makeMatch(watchers, channel) {
  const stats = { frames: 0, payloadBytes: 0 };
  const sockets = new Map();
  for (const pid of watchers) {
    sockets.set(pid, {
      readyState: 1,
      bufferedAmount: 0,
      send(data) { stats.frames++; stats.payloadBytes += Buffer.byteLength(data); },
      terminate() {},
    });
  }
  const wire = (pid, data, opts) => {
    const ws = sockets.get(pid);
    if (!ws) return false;
    return sendEncoded(ws, data, opts);
  };
  const m = {
    watchersOf: (fieldId) => watchers.filter((pid) => m._watch.get(pid) === fieldId),
    _watch: new Map(watchers.map((pid) => [pid, 'n:p_0'])),
    players: new Map(watchers.map((pid) => [pid, { playerId: pid, isBot: false, left: false }])),
    spectators: new Map(),
    disposed: false,
    sendEncodedFn: channel === 'encoded' ? (pid, data, opts) => wire(pid, data, opts) : null,
    // 改动前的接线：`Match.sendTo → lobby → send() → encode()`，每个接收者各编码一次
    sendFn: (pid, msg) => {
      const data = encode(msg);
      if (data == null) return false;
      return wire(pid, data, { droppable: msg && msg.t === 'b.snap' });
    },
    sendTo(pid, msg) { return m.sendFn(pid, msg); },
    reportError(where) { throw new Error(`reportError: ${where}`); },
  };
  // 用生产的实现，而不是另写一份循环
  m.sendToMany = MatchMessaging.prototype.sendToMany.bind(m);
  return { m, stats };
}

/** 数 JSON.stringify 的真实调用次数。 */
function countStringify(fn) {
  const real = JSON.stringify;
  let n = 0;
  JSON.stringify = function counting(...a) { n++; return real.apply(this, a); };
  try { fn(); } finally { JSON.stringify = real; }
  return n;
}

function bench(channel) {
  const watchers = Array.from({ length: WATCHERS }, (_, i) => `p_${i}`);
  const { m, stats } = makeMatch(watchers, channel);
  const battle = makeBattle('n:p_0');
  const field = { fieldId: 'n:p_0', kind: 'normal', players: ['p_0'], battle, live: true };
  const runner = new FieldRunner(m, [field], { onDone: () => {} });

  // 热身：让 V8 编译热路径，不计入数字
  for (let i = 0; i < 20; i++) { battle.step(); runner._emit(field); }
  stats.frames = 0; stats.payloadBytes = 0;

  let stringify = 0;
  const t0 = process.hrtime.bigint();
  stringify += countStringify(() => {
    for (let i = 0; i < EMITS; i++) { battle.step(); runner._emit(field); }
  });
  const t1 = process.hrtime.bigint();
  const ms = Number(t1 - t0) / 1e6;

  const payloadKB = stats.payloadBytes / 1024;
  return {
    channel,
    stringifyCalls: stringify,
    frames: stats.frames,
    payloadKB,
    perFrame: stats.payloadBytes / Math.max(1, stats.frames),
    perEmit: payloadKB / EMITS,
    usPerEmit: (ms / EMITS) * 1000,
    msTotal: ms,
  };
}

const results = [bench('noEncoded'), bench('encoded')];
const [before, after] = results;

const pad = (s, n) => String(s).padEnd(n);
const num = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');

console.log(`watchers=${WATCHERS}  emits=${EMITS}  units=${UNITS}\n`);
console.log(`${pad('', 30)}${pad('改动前 (noEncoded)', 22)}${pad('改动后 (encoded)', 22)}变化`);
const row = (label, a, b, fmt = (v) => num(v), better = 'lower') => {
  const delta = typeof a === 'number' && typeof b === 'number' && a !== 0 ? ((b - a) / a) * 100 : NaN;
  const sign = Number.isFinite(delta) ? `${delta > 0 ? '+' : ''}${delta.toFixed(1)}%` : '—';
  console.log(`${pad(label, 30)}${pad(fmt(a), 22)}${pad(fmt(b), 22)}${sign}${Number.isFinite(delta) ? (better === 'lower' ? (delta < 0 ? ' ▼' : ' ▲') : '') : ''}`);
};
row('JSON.stringify / emit', before.stringifyCalls / EMITS, after.stringifyCalls / EMITS, (v) => num(v, 2));
row('payload / frame (B)', before.perFrame, after.perFrame, (v) => num(v, 0));
row('payload / emit (KB)', before.perEmit, after.perEmit);
row('_emit CPU (µs / emit)', before.usPerEmit, after.usPerEmit, (v) => num(v, 1));
console.log('');
console.log('—— 按线上口径推算（一个 10 watcher 的战场，10 帧/秒）——');
console.log(`  payload / s              : ${num(before.payloadKB / EMITS * 10, 0)} KB/s（两种接线相同：改的是 CPU，不是字节）`);
console.log(`  _emit CPU                : 改动前 ${num(before.usPerEmit * 10 / 1000, 2)} ms/s → 改动后 ${num(after.usPerEmit * 10 / 1000, 2)} ms/s`);
console.log(`  单核占比（每战场）        : 改动前 ${num(before.usPerEmit * 10 / 1000 / 10, 2)}% → 改动后 ${num(after.usPerEmit * 10 / 1000 / 10, 2)}%`);
console.log(`  5 个战场并行             : 改动前 ${num(before.usPerEmit * 10 / 1000 / 10 * 5, 2)}% → 改动后 ${num(after.usPerEmit * 10 / 1000 / 10 * 5, 2)}% 单核`);
