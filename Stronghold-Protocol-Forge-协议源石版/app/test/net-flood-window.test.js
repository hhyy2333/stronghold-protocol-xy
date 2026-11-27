// test/net-flood-window.test.js — 单连接「这段时间交了多少字节」的限流（2026-11-07 21:06 那次 526 MB 风暴）。
//
// 事故：`[match SRGH] b1 R15: server takeover (disconnect)` 之后，那条房间的 7 个人在两分钟内共收了 **526 MB**，
// 其中一个人单条 socket **286.9 MB**。整台机器出网约 1 MB/s，那一分钟跑了 **8.4 倍超载** —— 所有人跟着卡，
// 重连从 1–2 次/分钟涨到 7–14 次/分钟。
//
// 为什么原有的两道闸门都没拦住：它们看的是 `bufferedAmount`（这条 socket 自己还有多少没排掉）。
// 而队列**一直在排空** —— 链路饱和时它根本不需要涨到 8 MB，掉线的却是所有人。
//
// 这一份钉住新增的第三道闸门 `NET_DEFAULTS.sendFloodBytes`：
//   1. 一个窗口内超过额度后，**只丢 droppable（b.snap）**，控制帧一个都不许丢；
//   2. 窗口是滑动的，跨窗口自动复原（重连的客户端不该被上一轮的额度饿死）；
//   3. 计数器 `floodSkipped` / `peakWindowBytes` 能在背压统计里看到；
//   4. 正常量级（每秒几十帧、每帧几百字节～十几 KB）永远碰不到它。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NET_DEFAULTS, sendRaw, isDroppable, backpressureStats, resetBackpressureStats } from '../server/net.js';

const quiet = { info() {}, warn() {}, error() {}, debug() {} };

/** Minimal ws: records frames, `bufferedAmount` stays 0 (the link saturated, the queue drained — the incident's shape). */
function openWs() {
  const ws = {
    readyState: 1,
    bufferedAmount: 0,
    frames: [],
    terminated: false,
    send(data) { this.frames.push(data); },
    terminate() { this.terminated = true; this.readyState = 3; },
  };
  return ws;
}

/** A snapshot-sized frame (droppable) and a control frame (never droppable). */
const snap = (n = 16 * 1024) => 'x'.repeat(n);
const ctrl = (n = 200) => 'y'.repeat(n);

test('额度内：droppable 帧照常发出', () => {
  resetBackpressureStats();
  const ws = openWs();
  // 4 MB 额度里放 100 个 16 KB 帧 = 1.6 MB，远没到线
  for (let i = 0; i < 100; i++) assert.equal(sendRaw(ws, snap(), { droppable: true }), true);
  assert.equal(ws.frames.length, 100);
  assert.equal(backpressureStats().floodSkipped, 0);
});

test('超额度：droppable 帧被跳过，战斗不中断（客户端只是少收几帧）', () => {
  resetBackpressureStats();
  const ws = openWs();
  const per = 16 * 1024;
  const allowed = Math.floor(NET_DEFAULTS.sendFloodBytes / per);
  for (let i = 0; i < allowed; i++) sendRaw(ws, snap(per), { droppable: true });
  const sentBefore = ws.frames.length;
  // 再灌 50 帧：全都该被丢
  let dropped = 0;
  for (let i = 0; i < 50; i++) if (!sendRaw(ws, snap(per), { droppable: true })) dropped++;
  assert.equal(dropped, 50, '越过窗口额度的快照必须被跳过');
  assert.equal(ws.frames.length, sentBefore, '一帧都没多发');
  assert.equal(ws.terminated, false, '限流不是断线：battle 继续跑');
  assert.equal(backpressureStats().floodSkipped, 50);
});

test('控制帧永远不为限流让路（否则客户端会停在旧画面上）', () => {
  resetBackpressureStats();
  const ws = openWs();
  // 先把快照额度耗尽
  for (let i = 0; i < 400; i++) sendRaw(ws, snap(), { droppable: true });
  const before = ws.frames.length;
  // 现在发非 droppable 的控制帧：必须全部送到
  for (let i = 0; i < 20; i++) {
    assert.equal(sendRaw(ws, ctrl(), { droppable: false }), true, '控制帧不许被丢');
  }
  assert.equal(ws.frames.length, before + 20);
});

test('只有 b.snap 是可丢的（isDroppable 是这条闸门的准入判据）', () => {
  assert.equal(isDroppable({ t: 'b.snap' }), true);
  for (const t of ['m.public', 'm.private', 'm.result', 'b.ev', 'b.start', 'b.end', 'g.watch']) {
    assert.equal(isDroppable({ t }), false, `${t} 不该是可丢帧`);
  }
});

test('窗口会自己滚过去：下一个窗口额度复原（重连的客户端不被上一轮饿死）', async () => {
  resetBackpressureStats();
  const ws = openWs();
  for (let i = 0; i < 400; i++) sendRaw(ws, snap(), { droppable: true });
  assert.ok(backpressureStats().floodSkipped > 0, '这一窗口已经超额');

  // 窗口是 1 s（NET_DEFAULTS.floodWindowMs）；等它过去
  await new Promise((r) => setTimeout(r, NET_DEFAULTS.floodWindowMs + 50));
  const before = ws.frames.length;
  assert.equal(sendRaw(ws, snap(), { droppable: true }), true, '新窗口的第一帧必须放行');
  assert.equal(ws.frames.length, before + 1);
});

test('正常量级永远碰不到：一个 15.8 KB 帧 × 10 fps × 60 秒 = 9.5 MB，但那是 60 个窗口', () => {
  // 这条是文档性的断言：把「为什么 4 MB/秒 不会误伤」钉在测试里。
  const perFrame = 15782;            // 线上实测的 10 人观战整帧
  const fps = 10;
  const perSecond = perFrame * fps;  // 157.8 KB/s
  assert.ok(perSecond < NET_DEFAULTS.sendFloodBytes,
    `正常观战 ${(perSecond / 1024).toFixed(0)} KB/s 必须远低于 ${(NET_DEFAULTS.sendFloodBytes / 1024).toFixed(0)} KB/s 额度`);
  assert.ok(NET_DEFAULTS.sendFloodBytes / perSecond > 10,
    '额度至少给正常观战留 10 倍余量（事故时是 1875 倍超额，所以这个下限足够抓它）');
});

test('peakWindowBytes 记下见过的最坏窗口（下次故障一眼看出量级）', () => {
  resetBackpressureStats();
  const ws = openWs();
  for (let i = 0; i < 400; i++) sendRaw(ws, snap(), { droppable: true });
  const peak = backpressureStats().peakWindowBytes;
  // 额度是按「尝试发出去多少」记的，不是「成功送出去多少」—— 被丢的帧也算，否则一个疯狂重放的窗口会因为
  // 「反正都丢了」而永远看不出真实压力。这也正是这个计数器存在的意义：事后能回答「当时到底想发多少」。
  assert.ok(peak > NET_DEFAULTS.sendFloodBytes, '峰值应超过额度');
  assert.ok(peak > 400 * 16 * 1024 * 0.9, `峰值应反映全部尝试量（实际 ${(peak / 1024 / 1024).toFixed(2)} MB）`);
});
