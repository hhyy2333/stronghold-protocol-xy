// test/custom-art.test.js — 自制干员素材入口的**现状守卫**。
//
// 这份测试原先是 2026-10 那一版「public/assets/local/char/<charId>/ 自动收成 data/assets.json 的 *Local 覆盖层」
// 架构的验收（tools/custom-spine.mjs + tools/custom-assets.mjs 可编程 API：customCharArt / applyCustomCharArt /
// addCustomArtEntries / applyAllCustomArt / ART_ALIAS_IDS …）。
//
// 那些符号**在本仓库里一个都不存在**，而且 tools/custom-spine.mjs 在 git 全历史里**从未出现过**：
// 这份测试从源码树搬进来的那一天起就跑不起来（ERR_MODULE_NOT_FOUND）。
//
// 现状：素材清单由两个**纯 CLI** 写（都不导出 API）：
//   tools/custom-op-art.mjs — 结城理 / 丰川祥子（workshop/makoto-yuki、ave-mujica 的素材）；
//   tools/custom-assets.mjs — 娅娜（需要 --from 指向另一棵树的正本）。
// 两者都只写 data/assets.json + data/local-assets.json，URL 永远不进提交进仓库的清单。
//
// 所以这里守的是**现在成立的约定**：URL 不进清单、*Local 只放元数据、local-assets.json 才是 URL 的通道。
// Run: node --test test/custom-art.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (f) => JSON.parse(readFileSync(join(ROOT, 'data', `${f}.json`), 'utf8'));
const ASSETS = load('assets');
const HAS_LOCAL = existsSync(join(ROOT, 'data', 'local-assets.json'));
const LOCAL = HAS_LOCAL ? load('local-assets') : { groups: {}, count: 0 };

test('提交进仓库的清单里没有任何本机路径：URL 只走 git-ignored 的 data/local-assets.json', () => {
  const bad = [];
  const walk = (v, p) => {
    if (typeof v === 'string') { if (v.includes('/assets/local/')) bad.push(`${p} = ${v}`); return; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${p}.${k}`);
  };
  walk(ASSETS, 'assets');
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} 处把本机路径写进了 data/assets.json`);
});

test('自制干员的 *Local 只是元数据（{ group, name }），不是 URL', () => {
  const locals = [];
  for (const [charId, c] of Object.entries(ASSETS.chars || {})) {
    for (const key of ['avatarLocal', 'portraitLocal', 'avatarE2Local', 'portraitE2Local']) {
      if (c[key]) locals.push([charId, key, c[key]]);
    }
    if (c.spineLocal) locals.push([charId, 'spineLocal', c.spineLocal]);
  }
  assert.ok(locals.length > 0, '至少有一名自制干员用了 *Local（否则这条守卫没有意义）');
  for (const [charId, key, v] of locals) {
    if (key === 'spineLocal') {
      assert.equal(typeof v, 'object', `${charId}.spineLocal 应当是对象`);
      assert.ok(!JSON.stringify(v).includes('/assets/'), `${charId}.spineLocal 不能是 URL`);
      continue;
    }
    assert.equal(typeof v.group, 'string', `${charId}.${key}.group`);
    assert.equal(typeof v.name, 'string', `${charId}.${key}.name`);
    assert.ok(!v.name.includes('/'), `${charId}.${key}.name 是文件名，不是路径`);
  }
});

test('local-assets.json 的 count 与它自己的 groups 一致（CLI 写盘时维护的那条不变量）', () => {
  if (!HAS_LOCAL) return;   // 没跑过素材工具时这个文件不存在：不算失败
  const total = Object.values(LOCAL.groups || {}).reduce((n, g) => n + Object.keys(g).length, 0);
  assert.equal(LOCAL.count, total, 'count = 所有 group 的条目数之和');
});

test('两个素材 CLI 都是纯脚本：不导出可编程 API（这是它们从库改成 CLI 之后的事实）', () => {
  // ⚠ 用源码扫描而不是 import：这两个文件在模块顶层读 process.argv 并直接执行 CLI 逻辑，
  // import 它们会真的跑一遍（输出「no icon in the workshop packs」、还会因为缺正本而 process.exit）。
  // 这正是它们从「库」改成「CLI」的代价，也是为什么历史上 fetch-assets.mjs 不能再 import 它们。
  for (const f of ['custom-op-art.mjs', 'custom-assets.mjs']) {
    const src = readFileSync(join(ROOT, 'tools', f), 'utf8');
    const exported = [...src.matchAll(/^export\s+(?:const|function|class|default|async)\s*([A-Za-z_$][\w$]*)?/gm)].map((m) => m[1] ?? 'default');
    assert.deepEqual(exported, [], `${f} 不应再导出任何符号（现状：命令行工具）`);
    assert.match(src, /process\.argv/, `${f}: 顶层读 argv —— 这就是它不能再被 import 的原因`);
  }
});
