// test/custom-ops.test.js — 自制干员管线的**现状守卫**。
//
// 这份测试原先是 2026-10 那一版「自选干员（结城理 / 丰川祥子）+ 素材别名」架构的验收，
// 它 import 的 CUSTOM_OP_IDS / customArt / fixedArt / applyFixedChess / customArtEntries /
// addCustomArtEntries / missingCustomArt / applyCustomArt / ART_ALIAS_IDS **在本仓库里一个都不存在**
// （git log 全历史都没有过：这些符号从源码树搬进来的那一天起就是缺的）。
//
// 现状（业主 2026-11-12 起）：
//   · tools/custom-ops.mjs 的 FIXED_CHESS_ENABLED = false —— 结城理 / 丰川祥子的**商店行**不再注入活动表；
//     他们仍是「自选编队」候选（data/backups.json 的 diy.ownedPool，build-data 的 DIY_ALSO_OWNED），
//     kit 与素材都保留（否则自选到他们会掉到通用 kit）。
//   · tools/custom-assets.mjs 改成**纯 CLI**（只给娅娜写清单条目），不再导出可编程 API；
//     素材清单走 tools/custom-op-art.mjs（结城理 / 丰川祥子）+ tools/custom-assets.mjs（娅娜），
//     两者都是命令行工具、只写 data/assets.json 与 data/local-assets.json。
//
// 所以这里守的是**现在成立的事实**，而不是那份已经下线的 API 的形状。
// Run: node --test test/custom-ops.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FIXED_CHESS_ENABLED, FIXED_CHESS, FIXED_CHESS_IDS, FIXED_OP_IDS, FIXED_GARRISON_IDS,
  applyCustomOps, IBERIA_CHESS_IDS, IBERIA_BOND_ID,
} from '../tools/custom-ops.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (f) => JSON.parse(readFileSync(join(ROOT, 'data', `${f}.json`), 'utf8'));
const BACKUPS = load('backups');
const CHESS = load('chess');

test('结城理 / 丰川祥子的商店行是**关着**的：FIXED_CHESS_ENABLED = false ⇒ 三张表都不含这两条', () => {
  assert.equal(FIXED_CHESS_ENABLED, false, '业主 2026-11-12「把丰川祥子/结城理去除店铺棋子」');
  assert.deepEqual(Object.keys(FIXED_CHESS), [], 'FIXED_CHESS 为空视图');
  assert.deepEqual(FIXED_CHESS_IDS, [], '因此没有棋子的 id');
  assert.deepEqual(FIXED_OP_IDS, [], '也没有干员的 charId');
  assert.deepEqual(FIXED_GARRISON_IDS, [], '并且本树不为他们提供特质行');
  // 数据侧跟着成立：data/chess.json 里没有这两条行
  assert.equal(CHESS.chess_char_6_21_a, undefined, '结城理的棋子行不注入');
  assert.equal(CHESS.chess_char_6_22_a, undefined, '丰川祥子的棋子行不注入');
});

test('但两人仍在「自选编队」池里（关的是商店行，不是自选）', () => {
  const owned = BACKUPS.diy.ownedPool;
  for (const id of ['char_4217_makoto', 'char_4182_oblvns']) {
    assert.ok(owned.includes(id), `${id} 仍在 diy.ownedPool`);
  }
  // 自选走 DIY 槽的合成记录 + kit 注册表，不依赖 chess 行 ⇒ 他们必须留有形态与 kit
  for (const id of ['char_4217_makoto', 'char_4182_oblvns']) {
    assert.ok(BACKUPS.units[id], `${id}: backups.json 里有形态`);
  }
});

test('applyCustomOps 仍然幂等，且【伊比利亚】的棋子行照旧注入', () => {
  // 只验「调用不炸 + 第二次是 no-op」：完整的官方表上下文由 test/data.test.js 的构建校验覆盖。
  const ctx = { act: { charChessDataDict: {}, charShopChessDatas: {}, chessNormalIdLookupDict: {}, garrisonDataDict: {}, bondInfoDict: {} }, charTable: {}, skillTable: {}, rangeTable: {}, uniequip: { charEquip: {}, equipDict: {} }, battleEquip: {} };
  const first = applyCustomOps(ctx);
  assert.ok(Array.isArray(first), '返回新增条目数组');
  assert.deepEqual(applyCustomOps(ctx), [], '第二次调用是 no-op');
  // 【伊比利亚】的棋子行确实被建出来了（与 FIXED_CHESS 同一条通道，仍在生效）
  assert.ok(IBERIA_CHESS_IDS.length > 0, '伊比利亚棋子行仍在注入');
  for (const id of IBERIA_CHESS_IDS) assert.ok(ctx.act.charChessDataDict[id], `${id}: 建出来了`);
  assert.ok(ctx.act.bondInfoDict[IBERIA_BOND_ID], '伊比利亚盟约本体也在');
});
