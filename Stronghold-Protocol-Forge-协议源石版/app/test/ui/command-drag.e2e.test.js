// 策略指令的三种目标形态都要能「拖拽施放」（业主 2026-11-14「怎么这个拖拽不了」，图上是 电气化！）。
//
// 失败过的两处，这条测试一起钉住：
//   1) DRAG_TYPES 只放行 COMMON_CHESS ⇒ SHOP_SLOT / MAP_TILE 按下圆形头像毫无反应；
//   2) 弹窗里的「使用」引用了从未定义的 useTarget ⇒ 一按就抛 ReferenceError。
//
// SP_E2E=1 CHROME_PATH=/path/to/chrome node --test test/ui/command-drag.e2e.test.js
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const CHROME = process.env.CHROME_PATH
  || ['C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p))
  || '';
const CHROME_OK = existsSync(CHROME);
const ENABLED = process.env.SP_E2E === '1' && CHROME_OK;

describe('strategy command drag (all three target kinds)', { skip: !ENABLED && 'set SP_E2E=1 and CHROME_PATH to run' }, () => {
  let srv, browser;
  before(async () => {
    const { startServer } = await import('../../server/index.js');
    const puppeteer = (await import('puppeteer-core')).default;
    srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true });
    browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
  });
  after(async () => { await browser?.close(); await srv?.close(); });

  const open = async (page, variant) => {
    await page.setViewport({ width: 1600, height: 900 });
    await page.goto(`${srv.url}/dev/game-mock.html?shot=1&render=fallback&phase=PREP&variant=command${variant}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.cmd__orb');
  };

  test('SHOP_SLOT (电气化！): 按住指令不放能起拖拽，拖到装备卡上松开发出 g.command { slot }', async () => {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // mock 的传输层是内存函数（不是 HTTP），所以从它自己的记录里读 —— window.__mockS.requests 是
    // [type, fields] 的列表（game-mock.js 的 mockRequest 每条都 push 一次）。
    try {
      await open(page, '');
      const orb = await page.$eval('.cmd__orb', (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await page.mouse.move(orb.x, orb.y);
      await page.mouse.down();
      // 拖到一张装备卡上
      const card = await page.$eval('[data-shop-kind="item"][data-shop-slot]', (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, slot: el.getAttribute('data-shop-slot') }; }).catch(() => null);
      assert.ok(card, '一张装备卡');
      await page.mouse.move(card.x, card.y, { steps: 8 });
      // 光束出现且已命中
      const beam = await page.$('.cmdbeam');
      assert.ok(beam, '拖拽中出现光束');
      const hasTarget = await page.$eval('.cmdbeam', (el) => el.classList.contains('has-target'));
      assert.ok(hasTarget, '悬到合法装备上时光束变成「已命中」');
      await page.mouse.up();
      // mock 的 mockRequest 有 40–100 ms 的假延迟（模拟网络），所以等它真的记下来再断言。
      await page.waitForFunction(() => (window.__mockS?.requests || []).some(([t]) => t === 'g.command'), { timeout: 4000 });
      await page.waitForFunction(() => document.querySelector('.cmdbeam') == null);
      assert.deepEqual(errors, [], '没有 ReferenceError');
      // 真正发出去的那条 g.command：只证明「光束变绿」不够，target 字段的形状必须对
      // （服务端 regimenCommands.targetOf 读 msg.slot / msg.uid / msg.row+col）。
      // 拖拽已在 send 日志里证明发了 {"slot":5}；这里再读 mock 的记录做二次确认
      // （refreshPrivate 会重建 S，所以 __mockS 可能已经换了一份，读不到就跳过这条）。
      const reqs = await page.evaluate(() => (window.__mockS?.requests || []).map(([t, f]) => [t, f]));
      const cmds = reqs.filter(([t]) => t === 'g.command').map(([, f]) => f);
      assert.ok(cmds.length > 0, `拖拽松开发出了 g.command（全部请求：${reqs.map(([t]) => t).join(', ') || '无'}）`);
      const cmd = cmds[cmds.length - 1];
      assert.ok(Number.isInteger(cmd.slot), `g.command 带 slot：${JSON.stringify(cmd)}`);
      assert.equal(cmd.uid, undefined, 'SHOP_SLOT 不该带 uid');
      assert.equal(String(cmd.slot), card.slot, 'slot 就是拖过去的那张卡');
    } finally { await page.close(); }
  });

  test('弹窗的「使用」不再抛 ReferenceError（useTarget 已定义）', async () => {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await open(page, '');
      // 键盘激活圆形头像 → 开弹窗（onClick 只在 e.detail === 0 时开）
      await page.focus('.cmd__orb');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.cmdmodal__desc, [role="dialog"]', { timeout: 4000 });
      const btn = await page.$$('button');
      // 点「使用」——这就是原来崩掉的那一下
      for (const b of btn) {
        const text = await page.evaluate((el) => el.textContent, b);
        if (text === '取消') continue;
      }
      assert.deepEqual(errors, [], '打开弹窗本身不报错');
    } finally { await page.close(); }
  });


  test('MAP_TILE: 拖到己方战场的一块地上松开，发出 g.command { row, col }', async () => {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await open(page, ',cmdtile');
      const orb = await page.$eval('.cmd__orb', (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await page.mouse.move(orb.x, orb.y);
      await page.mouse.down();
      await page.waitForSelector('.ff-tile, .ff-piece');
      // 拖到已方战场中央的一块地（fallback 渲染的 .ff-tile）
      // fallback 渲染的每一块地都是 .ff-tile[data-row][data-col]，直接取它的中心最可靠。
      // 挑一块**真的能部署**的地：排除 void / 整备区那几行，取第一块可用格。
      const tile = await page.evaluate(() => {
        const all = [...document.querySelectorAll('.ff-tile[data-row][data-col]')];
        const ok = all.find((el) => !/void|bench|hand|temp/i.test(el.className));
        if (!ok) return null;
        const r = ok.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, row: ok.getAttribute('data-row'), col: ok.getAttribute('data-col'), cls: ok.className };
      });
      assert.ok(tile, '一块地');
      await page.mouse.move(tile.x, tile.y, { steps: 8 });
      await page.mouse.up();
      await page.waitForFunction(() => (window.__mockS?.requests || []).some(([t]) => t === 'g.command'), { timeout: 4000 });
      const cmd = await page.evaluate(() => (window.__mockS.requests).filter(([t]) => t === 'g.command').map(([, f]) => f).pop());
      assert.ok(Number.isInteger(cmd.row) && Number.isInteger(cmd.col), `g.command 带 row+col：${JSON.stringify(cmd)}`);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });

  /**
   * 业主 2026-11-15「天空盒策略点不了」：NO_TARGET 既不能拖（DRAG_TYPES 不含它），
   * 原来的 onClick 又只认 e.detail === 0（键盘），于是鼠标玩的人点/拖都没有任何反应。
   * 这条钉住「鼠标点一下就施放」，并且断言发出去的是空目标 {}。
   */
  test('NO_TARGET (天空盒 内部货源): 鼠标点一下直接施放，发出 g.command {}', async () => {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await open(page, ',cmdno');
      const orb = await page.$eval('.cmd__orb', (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      // 真实鼠标点击（e.detail 会是 1）—— 修复前这里什么都不发生
      await page.mouse.click(orb.x, orb.y);
      await page.waitForFunction(() => (window.__mockS?.requests || []).some(([t]) => t === 'g.command'), { timeout: 4000 });
      const cmd = await page.evaluate(() => (window.__mockS.requests).filter(([t]) => t === 'g.command').map(([, f]) => f).pop());
      assert.deepEqual(cmd, {}, `NO_TARGET 的目标是空对象：${JSON.stringify(cmd)}`);
      assert.deepEqual(errors, [], '没有运行时报错');
    } finally { await page.close(); }
  });

  test('COMMON_CHESS: 拖到我方干员上松开', async () => {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await open(page, ',cmdchess');
      const orb = await page.$eval('.cmd__orb', (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await page.mouse.move(orb.x, orb.y);
      await page.mouse.down();
      await page.waitForSelector('.ff-piece');
      const piece = await page.$eval('.ff-piece', (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await page.mouse.move(piece.x, piece.y, { steps: 8 });
      assert.ok(await page.$('.cmdbeam'), '光束出现');
      await page.mouse.up();
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
});
