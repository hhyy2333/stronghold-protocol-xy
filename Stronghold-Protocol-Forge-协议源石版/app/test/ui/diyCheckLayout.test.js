// test/ui/diyCheckLayout.test.js — 选择自编（CUSTOM_CHECK）：「干员显示不全」不许再回来。
//
// 症状（业主截图，2560×1440）：5 阶那一排被挤到屏幕右半边，6 阶整排掉到第二行并被页脚压住，最后一行干员看不见。
// 根因不是数据也不是图标，是这一屏借用了 briefing.css 给「确认本局信息」的 .brief__main ——
// 那是 `grid-template-columns: 6.2rem 1fr` 的两栏网格，本屏只有一条名册列表：
//   第 1 个子元素（说明文字）占第 1 栏 → 5 阶进第 2 栏 → 6 阶落到第 2 行；
// 而 .screen 是 `overflow: hidden`，第 2 行既没有滚动条也没有高度，直接被页脚盖掉。
//
// 这份测试钉住三件事：本屏用自己的单列滚动容器、不再引用 .brief__main、卡片尺码有下限且不被 1fr 拉伸。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const CSS = read('public/css/screens/diy-check.css');
const JS = read('public/js/screens/diyCheck.js');
const rule = (selector) => {
  const m = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(CSS);
  return m ? m[1] : null;
};

test('本屏用自己的单列容器，不借用 briefing 的两栏 .brief__main', () => {
  assert.ok(!/<main class="brief__main">/.test(JS), 'DiyCheckScreen must not borrow the briefing two-column grid');
  assert.match(JS, /<main class="diy-check__main">/, 'it renders its own main element');
  // .brief__main 是 6.2rem + 1fr 的两栏：套上去就会把 6 阶挤到第二行（见文件头）
  assert.match(read('public/css/screens/briefing.css'), /\.brief__main\s*\{[^}]*grid-template-columns:\s*6\.2rem 1fr/,
    'the briefing grid is still the two-column one this screen must not reuse');
});

test('.diy-check__main 自己滚动，并被页脚以外的空间撑满', () => {
  const body = rule('.diy-check__main');
  assert.ok(body, '.diy-check__main must exist');
  assert.match(body, /display:\s*flex/, 'a single column');
  assert.match(body, /flex-direction:\s*column/);
  assert.match(body, /flex:\s*1/, 'it takes the space between the step header and the footer');
  assert.match(body, /min-height:\s*0/, 'min-height 0 is what lets a flex child actually scroll');
  assert.match(body, /overflow(-y)?:\s*auto/, 'without this the second row is clipped by .screen overflow:hidden');
});

test('卡片有像素下限、也不被 1fr 拉成一屏宽', () => {
  const grid = rule('.diy-check__grid');
  assert.ok(grid, '.diy-check__grid must exist');
  assert.match(grid, /repeat\(auto-fill,\s*minmax\(/, 'auto-fill keeps every card of a tier on screen');
  assert.ok(!/minmax\([^)]*,\s*1fr\)/.test(grid), 'a 1fr track stretches two tier-6 cards across the whole row');
  assert.match(grid, /minmax\(max\([^)]*px\)/, 'the track keeps a px floor so phones do not collapse the cards');
  assert.match(grid, /justify-content:\s*start/, 'left-aligned: the tier count sits next to its own cards');
});
