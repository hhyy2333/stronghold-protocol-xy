// test/match/e2e-wire-bench.mjs — 真实服务器上的端到端 ws 测量（不是测试；手动跑）。
//
// 为什么要它：离线基准（ws-fanout-bench.mjs）证明「编码次数」掉了 90%，但它量不到两件只有真服务器能回答的事：
//   1. **改完的线上字节数有没有变**（单次编码如果实现错了，比如把对象塞进 sendRaw，线上就是 `[object Object]`，
//      而且字节数会明显变小——所以这条必须有）；
//   2. 真实 socket、真实 permessage-deflate、真实 `traffic` 计数器下的 msg/s、payload KB/s、wire KB/s、每帧字节。
//
// 做法：起真 `startServer`，用 test/helpers/wsClient.js 连 10 个人 + 1 个观战席，进一场 server-run 战斗
// （`SP_COMBAT=server` 那条路——只有它才推 `b.snap`），读 `/healthz?traffic=1` 前后差值。
//
// ⚠️ 这个脚本自己**不改** lobby：`opts.sendEncoded` 的装配点在 lobby.js（不在本任务的写作用域）。所以它量的是
// **回落接线**（每个接收者一次 encode）下的线上字节——那正是「改动前后字节必须一致」的对照值。
//
// 用法：`node test/match/e2e-wire-bench.mjs`（约 40 s）。
import { startServer } from '../../server/index.js';
import { Match } from '../../server/match/Match.js';
import { FakeBattle } from './fakeBattle.js';
import { TestClient } from '../helpers/wsClient.js';
import http from 'node:http';

const HUMANS = 10;
const SPECTATORS = 1;
const COMBAT_MS = 6000;

/** server-run 战斗（`SP_COMBAT=server` 那条路才推 b.snap）；战斗跑 5 分钟，好让整段采样都在 COMBAT 里。 */
class ServerCombatMatch extends Match {
  constructor(o) { super({ ...o, timerScale: 0.02, BattleClass: FakeBattle, clientCombat: false }); }
}

const get = (port, p) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: p, agent: false }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString())));
  });
  req.on('error', reject);
  req.end();
});

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const clients = [];
let srv = null;

async function main() {
  srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, MatchClass: ServerCombatMatch, seedFn: () => 7 });
  const url = `ws://127.0.0.1:${srv.port}/ws`;

  // 房主 + 9 个队友
  const ids = [];
  for (let i = 0; i < HUMANS; i++) {
    const c = await TestClient.connect(url);
    clients.push(c);
    const w = await c.hello(`玩家${i}`);
    c.id = w.playerId;
    ids.push(c.id);
  }
  const host = clients[0];
  const created = await host.request({ t: 'room.create', mode: 'coop', difficulty: 'NORMAL' });
  if (created.t !== 'ok') throw new Error(`room.create: ${JSON.stringify(created)}`);
  const state = await host.waitFor('room.state', (s) => !!s.code);
  const code = state.code;
  for (let i = 1; i < HUMANS; i++) {
    const r = await clients[i].request({ t: 'room.join', code });
    if (r.t !== 'ok') throw new Error(`room.join ${i}: ${JSON.stringify(r)}`);
  }
  for (let i = 0; i < SPECTATORS; i++) {
    const c = await TestClient.connect(url);
    clients.push(c);
    const w = await c.hello(`观战${i}`);
    c.id = w.playerId;
    const r = await c.request({ t: 'room.spectate', code });
    if (r.t !== 'ok') throw new Error(`room.spectate: ${JSON.stringify(r)}`);
  }
  // 除房主外，每个真人必须先 room.ready（lobby.start 的 NOT_READY 闸门）
  for (let i = 1; i < HUMANS; i++) {
    const r = await clients[i].request({ t: 'room.ready', ready: true });
    if (r.t !== 'ok') throw new Error(`room.ready ${i}: ${JSON.stringify(r)}`);
  }
  const started = await host.request({ t: 'room.start' });
  if (started.t !== 'ok') throw new Error(`room.start: ${JSON.stringify(started)}`);

  // 把整局推过 INFO_CHECK / BAND_DRAFT / HEX_DRAFT / PREP，进 COMBAT（server-run，于是有 b.snap 流）
  const deadline = Date.now() + 60_000;
  let inCombat = false;
  while (Date.now() < deadline && !inCombat) {
    await delay(100);
    const pub = [...host.log].reverse().find((m) => m.t === 'm.public');
    if (!pub) continue;
    if (pub.phase === 'INFO_CHECK') { for (const c of clients) c.request({ t: 'g.infoReady' }).catch(() => {}); }
    if (pub.phase === 'BAND_DRAFT' && pub.draft) {
      const turn = pub.draft.turn;
      const c = clients.find((x) => x.id === turn);
      if (c) c.request({ t: 'g.band', bandId: 'band_bldsk' }).catch(() => {});
    }
    if (pub.phase === 'HEX_DRAFT' && pub.hex) {
      for (const c of clients) if (pub.hex.picks && pub.hex.picks[c.id] == null) c.request({ t: 'g.hex', idx: 0 }).catch(() => {});
    }
    if (pub.phase === 'PREP') {
      for (const c of clients) if (c.id !== ids[0] || true) c.request({ t: 'g.ready', ready: true }).catch(() => {});
    }
    inCombat = pub.phase === 'COMBAT';
  }
  if (!inCombat) throw new Error('never reached COMBAT');

  // 采样窗口：稳定后取 /healthz?traffic=1 的前后差
  await delay(500);
  const before = (await get(srv.port, '/healthz?traffic=1')).traffic;
  const t0 = Date.now();
  const snapCountsBefore = clients.map((c) => c.log.filter((m) => m.t === 'b.snap').length);
  await delay(COMBAT_MS);
  const after = (await get(srv.port, '/healthz?traffic=1')).traffic;
  const secs = (Date.now() - t0) / 1000;
  const snapCountsAfter = clients.map((c) => c.log.filter((m) => m.t === 'b.snap').length);

  const d = (k) => after.ws[k] - before.ws[k];
  const msgOut = d('messagesOut');
  const payloadOut = d('payloadOut');
  const wireOut = d('wireOut');
  const frames = snapCountsAfter.reduce((n, v, i) => n + (v - snapCountsBefore[i]), 0);
  const snapBytes = payloadOut; // 这一段里 payload 几乎全是 b.snap

  console.log(`\n真实服务器端到端（${HUMANS} 人类 + ${SPECTATORS} 观战，server-run 战斗，采样 ${secs.toFixed(1)} s）`);
  console.log(`  ws msg/s              : ${(msgOut / secs).toFixed(1)}`);
  console.log(`  ws payload            : ${(payloadOut / secs / 1024).toFixed(1)} KB/s`);
  console.log(`  ws wire（压缩后）      : ${(wireOut / secs / 1024).toFixed(1)} KB/s`);
  console.log(`  压缩率                : ${(100 - (wireOut / Math.max(1, payloadOut)) * 100).toFixed(1)}%`);
  console.log(`  b.snap 帧总数          : ${frames}（${(frames / secs).toFixed(1)} 帧/s）`);
  console.log(`  平均每帧（payload）    : ${(snapBytes / Math.max(1, frames)).toFixed(0)} B`);
  console.log('  backpressure          :', JSON.stringify(after.backpressure));

  await srv.close();
  srv = null;
  for (const c of clients) await c.terminate().catch(() => {});
}

main().then(() => process.exit(0), async (e) => {
  console.error('e2e bench failed:', e);
  for (const c of clients) await c.terminate().catch(() => {});
  if (srv) await srv.close().catch(() => {});
  process.exit(1);
});
