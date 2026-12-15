// test/data.test.js — integrity tests for the generated game data (data/*.json, task F1).
//
// Loads every file produced by tools/build-data.mjs and checks shapes, counts and cross-file
// referential integrity (bonds ↔ chess, garrisons, items/bands ↔ effects, wave spawns ↔ enemies,
// config rounds ↔ waves, stages 19×21, finite numbers…), plus regression tests for defects found in
// review (module token parts, enemy rangeRadius/undefined-field semantics, token sources).
// When the official-data cache (.cache/gamedata) is present, two more suites run: an independent
// re-derivation of every chess/enemy stat from the raw tables, and an offline rebuild that must
// reproduce data/ byte-for-byte (catches a stale data/ after a build-script change).
// Run: node --test test/data.test.js (build first with `node tools/build-data.mjs` if data/ is missing).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FIXED_CHESS_IDS, IBERIA_CHESS_IDS, UNHIDDEN_VISIBLE, IBERIA_TIER_OVERRIDES, CUSTOM_EFFECT_KEYS } from '../tools/custom-ops.mjs';
// 官方 act3 里不在 character_table 的两名特殊棋子（暴躁铁皮 chess_char_5_80_a/_b）：tools/special-operators.mjs 的 ACRBOT
import { ACRBOT } from '../tools/special-operators.mjs';
// 官方 act3autochess 的两条盟约与 15 名新干员（tools/act3-bonds.mjs）：计数从那个模块算，不写死。
import { VMA_RESIDUAL_CHESS } from '../tools/act3-vma.mjs';
import { ACT3_CHESS_IDS, ACT3_VISIBLE_CHESS_IDS, ACT3_UNHIDDEN_VISIBLE, ACT3_TIER_OVERRIDES, ACT3_NEW_EFFECT_KEYS, ACT3_BOND_ENEMY_KEYS, ACT3_RETIRED_CHESS, ACT3_RETIRED_ALREADY_HIDDEN } from '../tools/act3-bonds.mjs';
// 业主 2026-11-16 的四项内容指定（tools/act3-yg.mjs）：新造 4 张棋子、退役 4 张、两条盟约改名册。
import { YG_NEW_CHESS, YG_VICTORIA, YG_AMIYA, YG_NEW_EFFECT_KEYS, YG_KJERAG_TIER } from '../tools/act3-yg.mjs';
import { YG2_NEW_CHESS, YG2_RETIRE_VISIBLE, YG2_RETIRE_COUNT, YG2_NEW_EFFECT_KEYS, YG2_LOST_EFFECT_KEYS, YG2_ALIGN4, YG2_RETIRE_TIER, YG2_ROBRTA_TIER } from '../tools/act3-yg2.mjs';
// act3 的 47 件装备（tools/act3-items.mjs）：条数从那个模块算，不写死 173（同 test/content/items.test.js）。
import { ACT3_ITEM_IDS } from '../tools/act3-items.mjs';
import { stripPotential } from '../shared/potential.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// DATA_DIR lets the suite validate an alternative build output (e.g. `--out /tmp/x`).
const DATA = process.env.DATA_DIR || join(ROOT, 'data');
const CACHE = join(ROOT, '.cache', 'gamedata');
const HAS_CACHE = ['excel/activity_table.json', 'excel/character_table.json', 'excel/skill_table.json', 'excel/battle_equip_table.json',
  'levels/enemydata/enemy_database.json', 'levels/activities/act1autochess/level_autochess_enemy_data.json']
  .every((rel) => existsSync(join(CACHE, rel)));
const FILES = ['config', 'chess', 'bonds', 'garrisons', 'items', 'bands', 'effects', 'choices', 'enemies', 'factions', 'waves', 'stages', 'bosses', 'tokens', 'backups'];

/** Load one data file (fails with a helpful message when the build has not run). */
function load(name) {
  const p = join(DATA, `${name}.json`);
  assert.ok(existsSync(p), `data/${name}.json missing — run: node tools/build-data.mjs`);
  return JSON.parse(readFileSync(p, 'utf8'));
}
const D = Object.fromEntries(FILES.map((f) => [f, load(f)]));
const { config, chess, bonds, garrisons, items, bands, effects, choices, enemies, factions, waves, stages, bosses, tokens } = D;

const isFiniteNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isInt = (v) => Number.isInteger(v);
const isPair = (p) => Array.isArray(p) && p.length === 2 && p.every(isInt);
const normalChess = Object.values(chess).filter((c) => !c.isGolden);
const visible = normalChess.filter((c) => c.visible);

/** Every number reachable in an object is finite (JSON cannot hold NaN, but null stats would slip). */
function assertStatsFinite(stats, label, keys) {
  assert.ok(stats && typeof stats === 'object', `${label}: stats missing`);
  for (const k of keys) assert.ok(isFiniteNum(stats[k]), `${label}: stats.${k} = ${stats[k]}`);
}

// 6 MB → 8 MB：与 tools/build-data.mjs 自己的上限一致（agent 加进来的 act3 内容 —— 两条盟约 + 19 名干员的棋子行 ——
// 把 bundle 推到 6.29 MB；build-data 的守卫在 0.2.5 就已经抬到 8 MB）。
test('all data files load and are non-empty; total size < 8 MB', () => {
  let total = 0;
  for (const f of FILES) {
    total += statSync(join(DATA, `${f}.json`)).size;
    assert.ok(Object.keys(D[f]).length > 0, `${f} is empty`);
  }
  assert.ok(total < 8 * 1024 * 1024, `total ${total} bytes`);
});

test('numbers: every stats/bb/enemyScale object holds only finite numbers (no null/NaN leaks)', () => {
  const bad = [];
  const walk = (x, path) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach((v, i) => walk(v, `${path}[${i}]`)); return; }
    for (const [k, v] of Object.entries(x)) {
      if ((k === 'stats' || k === 'bb' || k === 'enemyScale') && v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [sk, sv] of Object.entries(v)) {
          if (sv === null || (typeof sv === 'number' && !Number.isFinite(sv))) bad.push(`${path}.${k}.${sk}`);
        }
      }
      walk(v, `${path}.${k}`);
    }
  };
  for (const f of FILES) walk(D[f], f);
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} bad numeric fields`);
});

test('chess: the official 266 records plus the hand-authored ones, 112 official visible (16/17/19/22/19/19 per tier)', () => {
  // every FIXED operator (tools/custom-ops.mjs) adds one normal + one elite chess: an original operator in the pool
  // 【伊比利亚】（tools/custom-ops.mjs 的 IBERIA_CHESS）也各加一条普通 + 一条精锐
  // 官方 act3 的 15 名新干员（tools/act3-bonds.mjs 的 ACT3_NEW_CHESS）同样各加一条普通 + 一条精锐
  // + 官方 act3 里不在 character_table 的两名特殊棋子（tools/special-operators.mjs，各普通+精锐 2 条）
const SPECIAL_CHESS_IDS = [ACRBOT.chessA, ACRBOT.chessB];
  // + 业主 2026-11-16 点名的 4 张新棋子（tools/act3-yg.mjs 的 YG_NEW_CHESS：涤火杰西卡 / 水灯心 / 极光 /
  //   act3 阿米娅），各普通 + 精锐 = 8 条。
  const YG_CHESS_IDS = Object.keys(YG_NEW_CHESS);
  // 规程的「选择自编」（tools/diy-slots-act3.mjs）把自选槽位 4 → 12：每个新槽位两条棋盘行（普通 + 精锐），
  // 条数**从 data/backups.json 的 diy.slots 算**，不写死 —— 与 test/backups.test.js 同一口径。
  const diyRows = Object.keys(D.backups.diy.slots).length * 2 - 4 * 2;   // 基线 266 里已含盟约的 4 个槽位（8 条）
  // + 业主 2026-11-17 新造的 1 张（tools/act3-yg2.mjs 的 YG2_NEW_CHESS：罗比菈塔），普通 + 精锐 = 2 条。
  const YG2_CHESS_IDS = Object.keys(YG2_NEW_CHESS);
  assert.equal(Object.keys(chess).length, 266 + FIXED_CHESS_IDS.length + IBERIA_CHESS_IDS.length + ACT3_CHESS_IDS.length + SPECIAL_CHESS_IDS.length + Object.keys(VMA_RESIDUAL_CHESS).length + YG_CHESS_IDS.length * 2 + YG2_CHESS_IDS.length * 2 + diyRows);
  const fixedVisible = FIXED_CHESS_IDS.filter((id) => !/_b$/.test(id)).length;
  // + 伊比利亚的棋子行 + 被放开的官方隐藏棋子（瑰盐）
  const iberiaVisible = IBERIA_CHESS_IDS.filter((id) => !/_b$/.test(id)).length + UNHIDDEN_VISIBLE.length;
  // + act3 的两条盟约带来的 15 名可见普通形态（精锐不计，visible 本来就只数普通）
  // + 被放开的官方藏棋（地灵 chess_char_1_11_a，ACT3_UNHIDDEN_VISIBLE）
  // 暴躁铁皮不算：它 isHidden（不进商店），见下面 112 行处的说明
  // 卡西米尔换 act3（tools/act3-bonds.mjs 的 ACT3_KAZIMIERZ_CHESS，6 名）已经并进 ACT3_VISIBLE_CHESS_IDS。
  // 上一轮叙拉古 / 卡西米尔 / 萨尔贡对齐时新造的 4 张行（tools/act3-vma.mjs 第 6 节）经 applyAct3Vma 直接写进
  // ctx，不在 ACT3_ALL_CHESS 里，所以单独加。
  const VMA_RESIDUAL_VISIBLE_IDS = Object.keys(VMA_RESIDUAL_CHESS).filter((id) => !/_b$/.test(id));
  const act3Visible = ACT3_VISIBLE_CHESS_IDS.length + ACT3_UNHIDDEN_VISIBLE.length + VMA_RESIDUAL_VISIBLE_IDS.length;
  // 业主 2026-11-16：本轮新造 4 张（都是可见普通形态）+ 退役 4 张（号角 / 薄绿 / 风笛 / 术师阿米娅）。
  // 退役的走 ACT3_RETIRED_CHESS 同一套隐藏，新造的走 YG_NEW_CHESS，两者都在每阶分布里各占一格。
  const ygVisibleIds = Object.keys(YG_NEW_CHESS).filter((id) => !/_b$/.test(id));
  // 退出 act3 的 5 张 act2 棋子（ACT3_RETIRED_CHESS）被隐藏：它们原本算在官方 112 里，现在不进商店池。
  // 只减**原本可见**的那些（ACT3_RETIRED_ALREADY_HIDDEN 的两张本来就不在 112 里），与 build-data 的 validateAll 同一判据。
  const retiredVisible = ACT3_RETIRED_CHESS.length - ACT3_RETIRED_ALREADY_HIDDEN.length;
  // 业主 2026-11-16：退役 4 张（原本可见）+ 新造 4 张可见。
  const ygRetiredVisible = [...YG_VICTORIA.retire, ...YG_AMIYA.retire].length;
  // 业主 2026-11-17（tools/act3-yg2.mjs）：删 3 张可见（断崖 / 银灰 / 伊内丝）、加 1 张（罗比菈塔）。
  // 两张清单都从模块读，不写死数字。
  const yg2RetiredVisible = YG2_RETIRE_VISIBLE;
  const yg2NewVisible = Object.keys(YG2_NEW_CHESS).length;
  assert.equal(visible.length, 112 - retiredVisible - ygRetiredVisible - yg2RetiredVisible + fixedVisible + iberiaVisible + act3Visible + ygVisibleIds.length + yg2NewVisible);
  const perTier = {};
  for (const c of visible) perTier[c.tier] = (perTier[c.tier] || 0) + 1;
  // a fixed operator joins its own tier (妮娅: tier 3), so the official distribution shifts by its count
  const fixedPerTier = {};
  for (const id of FIXED_CHESS_IDS) if (!/_b$/.test(id) && chess[id]) fixedPerTier[chess[id].tier] = (fixedPerTier[chess[id].tier] || 0) + 1;
  // 伊比利亚的棋子行 + 瑰盐（tier 4）也各有自己的阶
  for (const id of IBERIA_CHESS_IDS) if (!/_b$/.test(id) && chess[id]) fixedPerTier[chess[id].tier] = (fixedPerTier[chess[id].tier] || 0) + 1;
  for (const id of UNHIDDEN_VISIBLE) if (chess[id]) fixedPerTier[chess[id].tier] = (fixedPerTier[chess[id].tier] || 0) + 1;
  // act3 的 15 名新干员按自己的阶进分布（tier 1–6 都有）
  for (const id of [...ACT3_VISIBLE_CHESS_IDS, ...VMA_RESIDUAL_VISIBLE_IDS]) if (chess[id]) fixedPerTier[chess[id].tier] = (fixedPerTier[chess[id].tier] || 0) + 1;
  // 暴躁铁皮（chess_char_5_80_a/_b，tools/special-operators.mjs）**不进商店**（业主 2026-11-12：
  // 「暴躁的铁皮不应该出现在商店，它是策略的特殊干员」；官方 r3 同样是 isHidden: true / visible: false），
  // 所以不算进「可见棋子的每阶分布」。它仍由森蚺 band_mech 第 1 回合发放（ctx.grantChess，不查 visible）。
  // 被放开的官方藏棋（地灵，tier 1）也进分布
  for (const id of ACT3_UNHIDDEN_VISIBLE) if (chess[id]) fixedPerTier[chess[id].tier] = (fixedPerTier[chess[id].tier] || 0) + 1;
  // 官方基线的每阶分布；引星棘刺被业主指定改成 6 阶（见 tools/custom-ops.mjs 的 tier override），
  // 所以在下面按 IBERIA_TIER_OVERRIDES 再挪一次。
  const want = { 1: 16, 2: 17, 3: 19, 4: 22, 5: 19, 6: 19 };
  // 逐张减掉被隐藏的 act2 棋子（按它们自己的阶；数量与阶都从数据算，不写死 1/2/2）。
  // ⚠ 只减**原本可见**的那些：ACT3_RETIRED_ALREADY_HIDDEN 里的两张（4_15_a / 5_18_a）本来就不在 112 里
  // （它们的同卡另一阶才是可见的那张），减了会把每阶分布算小。
  for (const id of ACT3_RETIRED_CHESS) {
    if (ACT3_RETIRED_ALREADY_HIDDEN.includes(id)) continue;
    const t = chess[id]?.tier; if (t) want[t] -= 1;
  }
  // 业主 2026-11-16 的本轮改动：退役 4 张按它们自己的阶各减 1，新造 4 张按自己的阶各加 1。
  // 阶从**数据**读（不写死），与 ACT3_RETIRED_CHESS 那段的判据一致。
  // ⚠ 退役的按「**改前的阶**」减（维娜 6→5 与退役在同一次改动里，退役的 5 阶号角/5 阶术师阿米娅
  //   与降阶后的维娜都落在 5 阶，所以两处都必须用改前的快照，否则 5/6 阶各差 1）。
  for (const r of [...YG_VICTORIA.retire, ...YG_AMIYA.retire]) {
    const t = chess[r.chessId[0]]?.tier; if (t) want[t] -= 1;
  }
  // 业主 2026-11-16「把维娜·维多利亚改成 act3 的」：6 → 5 阶（官方 act3 是 chessLevel 5）。
  want[6] -= 1; want[5] += 1;
  // 业主 2026-11-16 第二轮「谢拉格的干员对不上」：雪猎 3→2、圣聆初雪 6→5（tools/act3-yg.mjs 的 YG_KJERAG_TIER）。
  // 阶从表里读，不写死 —— 下次再对齐时只改那张表。
  for (const [, from, to] of YG_KJERAG_TIER) { want[from] -= 1; want[to] += 1; }
  // 业主 2026-11-17（tools/act3-yg2.mjs）：
  //   删 3 张可见（断崖 3 阶 / 银灰 4 阶 / 伊内丝 4 阶）—— 按**改前的阶**减，阶从数据快照读不到（行还在但已隐藏），
  //   所以用 YG2_RETIRE_TIER 那张表；
  //   史尔特尔 5→6、溯光星源 6→5、魔王 4→6 —— 从 YG2_ALIGN4 的 fromTier / toTier 读（只数普通形态）；
  //   罗比菈塔 tier 3 +1（ygVisibleIds 之外，单独加）。
  for (const [tier, n] of Object.entries(YG2_RETIRE_TIER)) want[tier] -= n;
  for (const spec of YG2_ALIGN4) { if (spec.fromTier !== spec.toTier) { want[spec.fromTier] -= 1; want[spec.toTier] += 1; } }
  want[YG2_ROBRTA_TIER] = (want[YG2_ROBRTA_TIER] || 0) + yg2NewVisible;
  for (const id of ygVisibleIds) { const t = chess[id]?.tier; if (t) want[t] = (want[t] || 0) + 1; }
  for (const [t, n] of Object.entries(fixedPerTier)) want[t] = (want[t] || 0) + n;
  // 官方棋子被改阶的（引星棘刺 5→6）：从原阶减 1、新阶加 1
  // 官方棋子被改阶的（引星棘刺 5→6）：从原阶减 1、新阶加 1。
  // 瑰盐（4→2）跳過：她在基线的「可见」分布里本来是隐藏的、没被计过，而新阶的 +1 由固定棋子表按当前阶补上。
  for (const [id, from, to] of IBERIA_TIER_OVERRIDES) { if (UNHIDDEN_VISIBLE.includes(id)) continue; want[from] -= 1; want[to] += 1; }
  // act3 的阶覆盖（纯烬艾雅法拉 6→5，tools/act3-bonds.mjs 的 ACT3_TIER_OVERRIDES）：同一套挪法。
  // 她本来就在基线的可见分布里（tier 6），所以 from 那一阶要减 1、to 那一阶加 1。
  for (const [id, from, to] of ACT3_TIER_OVERRIDES) { if (ACT3_UNHIDDEN_VISIBLE.includes(id)) continue; want[from] -= 1; want[to] += 1; }
  // 业主 2026-11-15「远见/奇迹/奥术换 act3」：风丸按官方 act3 从 2 阶升到 3 阶
  // （tools/act3-vma.mjs 的 VMA_REBOND，官方行 chess_char_3_24_a 是 chessLevel 3）。她本来在基线的可见分布里，
  // 所以 tier 2 减 1、tier 3 加 1。
  want[2] -= 1; want[3] += 1;
  assert.deepEqual(perTier, want);
  // 自选槽位 4 → 12（tools/diy-slots-act3.mjs）：条数从 data/backups.json 的 diy.slots 算，不写死。
  assert.equal(normalChess.filter((c) => c.isDiy).length, Object.keys(D.backups.diy.slots).length);
  // 16 → 15：地灵 chess_char_1_11_a 被放开（tools/act3-bonds.mjs 的 ACT3_UNHIDDEN_VISIBLE，业主 2026-11-11 第三轮）
  // + 暴躁铁皮：不进商店（业主 2026-11-12），所以计入 isHidden
  // + 退出 act3 的 5 张 act2 棋子（ACT3_RETIRED_CHESS，隐藏但不删行）
  // 退役的那批里，ACT3_RETIRED_ALREADY_HIDDEN 的两张**本来就在**基线那 16 条里（它们的同卡另一阶才是可见的），
  // 再算一次会多 2。
  assert.equal(normalChess.filter((c) => c.isHidden).length,
    16 - ACT3_UNHIDDEN_VISIBLE.length + SPECIAL_CHESS_IDS.filter((id) => !/_b$/.test(id)).length
      + ACT3_RETIRED_CHESS.length - ACT3_RETIRED_ALREADY_HIDDEN.length
      // 业主 2026-11-16：再退役 4 张（号角 / 薄绿 / 风笛 / 术师阿米娅，tools/act3-yg.mjs），全部原本可见。
      + YG_VICTORIA.retire.length + YG_AMIYA.retire.length
      // 业主 2026-11-17：再退役 3 张（断崖 / 银灰 / 伊内丝，tools/act3-yg2.mjs），全部原本可见。
      + YG2_RETIRE_COUNT);
});

test('chess: ids, golden pairs and references resolve', () => {
  for (const [id, c] of Object.entries(chess)) {
    assert.equal(c.chessId, id);
    assert.ok(chess[c.baseId], `${id}: baseId`);
    assert.equal(chess[c.baseId].isGolden, false, `${id}: baseId must be normal`);
    assert.ok(c.goldenId && chess[c.goldenId]?.isGolden, `${id}: goldenId`);
    assert.equal(c.tier, chess[c.baseId].tier, `${id}: tier differs from base`);
    assert.ok(c.tier >= 1 && c.tier <= 6);
    for (const b of c.bonds) assert.ok(bonds[b], `${id}: bond ${b}`);
    for (const g of c.garrisonIds) assert.ok(garrisons[g], `${id}: garrison ${g}`);
    for (const t of c.tokens) assert.ok(tokens[t], `${id}: token ${t}`);
    assert.ok(isFiniteNum(c.price) && isFiniteNum(c.sellPrice), `${id}: price`);
  }
  assert.equal(chess.chess_char_2_11_a.upgradeNum, 2, '风丸 merges with 2 copies');
});

test('chess: every non-DIY chess has stats, range, classification and a resolvable skill', () => {
  const statKeys = ['maxHp', 'atk', 'def', 'res', 'cost', 'blockCnt', 'bat', 'aspd', 'respawnTime', 'spRecovery', 'moveSpeed', 'tauntLevel', 'massLevel'];
  for (const c of Object.values(chess)) {
    if (c.isDiy) { assert.equal(c.visible, false); continue; }
    assertStatsFinite(c.stats, c.chessId, statKeys);
    assert.ok(c.stats.maxHp > 0 && c.stats.bat > 0 && c.stats.aspd > 0, `${c.chessId}: positive stats`);
    assert.ok(Array.isArray(c.rangeGrid) && c.rangeGrid.every(isPair), `${c.chessId}: rangeGrid`);
    assert.ok(['phys', 'arts', 'heal', 'true'].includes(c.dmgType), `${c.chessId}: dmgType ${c.dmgType}`);
    assert.ok(['melee', 'ranged', 'heal', 'none'].includes(c.attackKind), `${c.chessId}: attackKind`);
    // 'note' = 丰川祥子的音符弹道（server/sim/constants.js PROJECTILE_SPEEDS，build-data PROJECTILE_VISUAL_OVERRIDES）
    assert.ok(['arrow', 'bolt', 'orb', 'note', 'none'].includes(c.projectile), `${c.chessId}: projectile`);
    assert.equal(typeof c.canHitFly, 'boolean');
    assert.ok(c.skill && typeof c.skill.skillId === 'string', `${c.chessId}: skill`);
    assert.ok(c.skill.level === (c.isGolden ? 7 : 4), `${c.chessId}: skill level ${c.skill.level}`);
    assert.ok(typeof c.skill.trigger?.rule === 'string', `${c.chessId}: trigger`);
    assert.ok(typeof c.skill.desc === 'string' && !/\{[a-z_@.\[\]]+(:[0-9.%]+)?\}/i.test(c.skill.desc), `${c.chessId}: unresolved skill placeholder`);
    for (const [k, v] of Object.entries(c.skill.bb)) assert.ok(isFiniteNum(v), `${c.chessId}: skill bb ${k}`);
    assert.ok(c.trait && typeof c.trait.desc === 'string', `${c.chessId}: trait`);
    assert.ok(Array.isArray(c.talents));
    assert.ok(c.assets && c.assets.avatar && c.assets.spine, `${c.chessId}: assets`);
    // 模组：要么没有记录，要么是**默认**（active），要么只是「列出来但没选」（id 为空）；暴躁铁皮的 uniequip 记录没被选成默认
    if (c.isGolden) assert.equal(c.module ? (c.module.active || c.module.id === null) : true, true, `${c.chessId}: module ${JSON.stringify(c.module)}`);
  }
  // Spot checks against official numbers (隐现 E1 Lv55: HP 1123, ATK 399 + 攻击力+23 at full potential = 422; cost 15 − 3).
  assert.equal(chess.chess_char_1_01_a.stats.maxHp, 1123);
  assert.equal(chess.chess_char_1_01_a.stats.atk, 422);
  assert.equal(chess.chess_char_1_01_a.stats.cost, 12);
  assert.equal(chess.chess_char_1_01_a.targetPriority, 'fly');
});

test('bonds: 26 bonds with valid members, thresholds and effects', () => {
  // 23 官方 + 【伊比利亚】+ act3 的三条（【乌萨斯】ursusShip /【莱塔尼亚】lethaniaShip /【聚合】docShip）= 27。
  // docShip 是 isCore **false** 的常规盟约（业主 2026-11-11 第六轮），所以核心仍是 11 条（8 官方 + 伊比利亚 + 乌萨斯 + 莱塔尼亚）。
  assert.equal(Object.keys(bonds).length, 23 + 4);
  assert.equal(Object.values(bonds).filter((b) => b.isCore).length, 8 + 3);
  const modes = new Set(['BOARD', 'BOARD_AND_DECK', 'BOARD_ALL_CHESS']);
  for (const b of Object.values(bonds)) {
    assert.ok(modes.has(b.countMode), `${b.bondId}: countMode ${b.countMode}`);
    assert.ok(b.thresholds.length >= 1, `${b.bondId}: thresholds`);
    for (let i = 0; i < b.thresholds.length; i++) {
      assert.ok(isInt(b.thresholds[i]) && b.thresholds[i] > 0);
      if (i) assert.ok(b.thresholds[i] > b.thresholds[i - 1], `${b.bondId}: ascending`);
    }
    for (const m of b.members) {
      assert.ok(chess[m] && !chess[m].isGolden, `${b.bondId}: member ${m}`);
      assert.ok(chess[m].bonds.includes(b.bondId), `${b.bondId}: member ${m} lacks bond`);
    }
    assert.ok(effects[b.effectId], `${b.bondId}: effect`);
  }
  assert.deepEqual(bonds.yanShip.thresholds, [3, 6, 9]);
  assert.deepEqual(bonds.egirShip.thresholds, [3, 5]);
  assert.deepEqual(bonds.suntShip.thresholds, [2, 5]);
  assert.equal(bonds.soloShip.maxCount, 1);
  // Every chess bond membership is mirrored in the bond member list.
  for (const c of normalChess) for (const b of c.bonds) assert.ok(bonds[b].members.includes(c.chessId), `${c.chessId} not in ${b}.members`);
});

test('garrisons: 发装备的特质，granted id 必须是它 desc 里点名的那件（装备两季换号，别照抄 act3 的号）', () => {
  // act3 按 identifier 重新编了装备号，同一件装备两季的 `chess_item_<阶>_<序>_e` 不同（炎国短刀 act3 = 3_03，本作 = 3_04）。
  // 2026-11-12 业主实测「买车尔尼不给鼓、奥尔佳没发呼吸器」：garrison_312/304 照抄了 act3 的 4_09 / 3_12，
  // 而本作这两个号是**别的装备**（灼燃维式重锤 / 骑士储蓄罐）。这条守卫把「desc 点名的装备 = 实际发的 id」钉住。
  const QUOTED = /[“「]([^”」]+)[”」]/;
  for (const g of Object.values(garrisons)) {
    const target = g.bbStr && g.bbStr.chess;
    if (!target) continue;
    const m = String(g.desc || '').replace(/<[^>]+>/g, '').match(QUOTED);
    if (!m) continue;
    const rec = items[target];
    assert.ok(rec, `${g.garrisonId}: 发的 ${target} 不在 items.json 里`);
    assert.equal(rec.name, m[1], `${g.garrisonId}: desc 点名「${m[1]}」，实际发的是 ${target}（${rec.name}）`);
  }
});

test('garrisons: all referenced exist; 60 distinct effect keys', () => {
  const keys = new Set(Object.values(garrisons).map((g) => g.effectKey));
  // + act3 那 15 条新特质首次引进 data 的 effectKey（tools/act3-bonds.mjs 的 ACT3_NEW_EFFECT_KEYS，实测清单）
  // 43 → 48：伊比利亚换成官方 act3 版后，自造的 4 个 custom_iberia_* 全部下线（CUSTOM_EFFECT_KEYS 清空）、
  // 官方 act3 的特质又带进 5 个非 act3 专属的 key ⇒ 非 act3 基线实测 48。act3 专属的 6 个见 ACT3_NEW_EFFECT_KEYS。
  //
  // 2026-11-14「卡西米尔 / 萨尔贡 / 迷迭香等换成 act3 的」之后基线从 48 降到 45：这 23 名干员换掉旧特质时，
  // 有 3 个 key **再没有别的行引用**（SERVER_MOST_BOND / act2autochess_gar_eff_ab_damageScaleByBond /
  // act1autochess_gar_eff_respawnTimeByBond —— 原本只挂在野鬃、瑕光、远牙旧特质上）。新换上的 act3 特质带来
  // 2 个 act3 专属 key，已列进 ACT3_NEW_EFFECT_KEYS。45 + 2 = 47 非 act3 基线 + 10 条 act3 专属 = 55。
  // 2026-11-15「叙拉古干员等阶特质都改成 act3 的」之后基线 45 → 46：安洁莉娜换掉旧特质以后，
  // SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER 的**持有者变多**（阿罗玛已退役不再持有它，但 act3 的
  // garrison_393/395 接管了），它对 45 那批而言是**既有关键字**、不是 act3 新引入的，所以进基线而不是进
  // ACT3_NEW_EFFECT_KEYS。忍冬带来的 SERVER_GAIN_FREE_REFRESH_UPGRADE_COUNT 才是真·新 key（已列进那张表）。
  // 2026-11-15「远见/奇迹/奥术换 act3」这一轮又把 SERVER_MOST_BOND 挪回 ACT3_NEW_EFFECT_KEYS（残差行与它同为
  // act3-vma.mjs 的第 6 节），所以基线回到 45。
  // 业主 2026-11-16：本轮 5 对特质（tools/act3-yg.mjs）带进 3 个基线里没有的 effectKey。
  // 业主 2026-11-17（tools/act3-yg2.mjs）：12 条新特质只用了**基线里已有**的 effectKey（ADD_BOND /
  // SERVER_ADD_BOND / SERVER_ADD_BOND_ROUND_COIN_COST / SERVER_GAIN_EQUIP / SERVER_ADD_BOND_METHOD），
  // 没有引进新 key —— 所以 YG2_NEW_EFFECT_KEYS 是空表（留着这张表，下一批真引进时往里加即可）。
  // 反过来，删掉伊内丝让 SERVER_ADD_BOND_CHESS_ALL 失去唯一持有者（garrison_104），基线要减 1。
  assert.equal(keys.size, 45 - YG2_LOST_EFFECT_KEYS.length + CUSTOM_EFFECT_KEYS.length + ACT3_NEW_EFFECT_KEYS.length + YG_NEW_EFFECT_KEYS.length + YG2_NEW_EFFECT_KEYS.length);
  for (const g of Object.values(garrisons)) {
    assert.ok(typeof g.eventType === 'string' && typeof g.desc === 'string', g.garrisonId);
    for (const o of g.owners) assert.ok(chess[o], `${g.garrisonId}: owner ${o}`);
  }
});

test('items: 173 item chess (126 + the 47 act3 pieces) with valid effects, bonds and golden links', () => {
  // 业主 2026-11-11 act3（tools/act3-items.mjs ACT3_ITEM_IDS）：47 件 = 27 普通件 + 15 精锐件 + 5 件异名融合成品
  // （成品 isGolden、mergeable false，配方见 shared/itemMerge.js itemFusionRecipe）。基数 126 是 act3 之前的整套；
  // 条数从那个模块算，不写死 173。
  assert.equal(Object.keys(items).length, 126 + ACT3_ITEM_IDS.length);
  for (const id of ACT3_ITEM_IDS) assert.ok(items[id], `act3 item ${id} is in the data`);
  // 非精锐 EQUIP：act3 之前 67 件 + act3 的 27 件普通件（融合原料也在其中）
  assert.equal(Object.values(items).filter((i) => i.itemType === 'EQUIP' && !i.isGolden).length, 67 + 27);
  assert.equal(Object.values(items).filter((i) => i.itemType === 'MAGIC').length, 3);
  // 没有精锐形态的件：10 件协议源石自制装备（幽魂 / 恶魔之契 / 残光 / 加护 / 万物归虚 / 尸山·极 / 心之钢 / 百变 /
  // 骑士徽章 / 不屈余烬，tools/build-data.mjs CUSTOM_ITEMS）+ act3 的 12 件（五对融合的两半 + 定期存折 / 投机骰子 /
  // 人事部记录 / 终极维式重锤：它们本来就没有精锐件，融合成品是单独的记录）
  assert.equal(Object.values(items).filter((i) => i.itemType === 'EQUIP' && !i.isGolden && !i.goldenId).length, 10 + 12,
    'the golden-less pieces are the 协议源石 items and the act3 fusion parts');
  assert.equal(items.chess_item_9_95_e_a.goldenId, 'chess_item_9_95_e_b', '尸山 → 尸山·极（自制件：成品不是 isGolden 记录）');
  for (const it of Object.values(items)) {
    assert.ok(effects[it.effectId], `${it.id}: effect ${it.effectId}`);
    // 精锐件的目标必须在表里、且是装备。协议源石自制的尸山（chess_item_9_95_e_a）是唯一例外：build-data 的
    // CUSTOM_ITEMS 用 mergeInto 指向「尸山·极」（chess_item_9_95_e_b），那一件是独立记录、没有 isGolden 标记
    // （两件的名字与链接就钉在下面一行）。
    if (it.goldenId) {
      const g = items[it.goldenId];
      assert.ok(g && g.itemType === 'EQUIP', `${it.id}: merge target ${it.goldenId}`);
      if (it.id !== 'chess_item_9_95_e_a') assert.ok(g.isGolden, `${it.id}: ${it.goldenId} is the golden form`);
    }
    if (it.giveBondId) assert.ok(bonds[it.giveBondId], `${it.id}: giveBond`);
    for (const id of Array.isArray(it.grantsBonds) ? it.grantsBonds : []) assert.ok(bonds[id], `${it.id}: grantsBond ${id}`);
    if (it.requiresBondId) assert.ok(bonds[it.requiresBondId], `${it.id}: requiresBond`);
    assert.ok(isInt(it.tier) && it.tier >= 1 && it.tier <= 6, `${it.id}: tier`);
    assert.ok(isFiniteNum(it.price), `${it.id}: price`);
    assert.ok(typeof it.trapId === 'string' && it.iconId === it.trapId);
  }
});

test('bands: 75 strategies (61 act3 rows + 10 act2-only + 管理员 / 管理员2 / 管理员3 / 普瑞赛斯) with effects and starting LP', () => {
  // act3（V3_1）的 61 条策略并进 Table（tools/act3-bands.mjs；业主 2026-11-12「同名的用新的替换旧的」）：
  //   其中 30 条按**名字**替换了 act2 的同名策略（沿用 act2 的 bandId，内容整份换成 act3 的，标 replacedAct2），
  //   31 条是新 id 新增；act2 独有的 10 条保留 ⇒ 71 条官方 + 4 条手写 = 75
  //   （管理员 / 管理员2 / 管理员3 / 普瑞赛斯，业主 2026-11-16「增加策略普瑞赛斯」）。
  assert.equal(Object.keys(bands).length, 75);
  const act3Rows = Object.values(bands).filter((b) => b.act3BandId);
  const pureRows = Object.values(bands).filter((b) => !b.act3BandId);
  assert.equal(act3Rows.length, 61, 'act3 的 61 条');
  assert.equal(pureRows.filter((b) => !/^band_(admin|priestess)/.test(b.bandId)).length, 10, 'act2 独有的 10 条');
  assert.equal(pureRows.filter((b) => /^band_admin/.test(b.bandId)).length, 3, '三条管理员');
  assert.equal(pureRows.filter((b) => /^band_priestess/.test(b.bandId)).length, 1, '普瑞赛斯（业主 2026-11-16）');
  for (const b of Object.values(bands)) {
    assert.ok(effects[b.effectId], `${b.bandId}: effect`);
    assert.ok(isInt(b.totalHp) && b.totalHp >= 20 && b.totalHp <= 45, `${b.bandId}: totalHp`);
    assert.ok(b.name && b.iconId);
  }
  // act3 的 61 条都带技能链（act2 的数据没有 skillInfo / relatedSkills），链首就是它自己的 effectId
  for (const b of act3Rows) {
    assert.ok(b.skillInfo && b.skillInfo.effectId === b.effectId, `${b.bandId}: skillInfo 链首`);
    assert.ok(Object.keys(b.relatedSkills || {}).length >= 1, `${b.bandId}: relatedSkills`);
  }
  // 华法琳：act3 的名字对上了 band_takecare ⇒ 沿用 band_bldsk 这个 id，起始 LP 从 act2 的 28 变成 act3 的 24
  assert.equal(bands.band_bldsk.act3BandId, 'band_takecare');
  assert.equal(bands.band_bldsk.totalHp, 24);
  assert.equal(bands.band_bldsk.replacedAct2, true);
  // 业主 2026-10-26: the hand-authored strategy (tools/build-data.mjs CUSTOM_BANDS) is built like an official one
  assert.equal(bands.band_admin.name, '管理员');
  assert.equal(bands.band_admin.effectId, 'aceffect_band_admin');
  // 业主 2026-10-25: 管理员's copy became 「第一回合多选一次」; the buff key is the round-1 extra pick now
  assert.deepEqual(bands.band_admin.buffs, [{ key: 'band_hex_extra_pick_r1', bb: { count: 1 }, bbStr: {} }]);
  assert.deepEqual(bands.band_admin.modeTypeList, ['LOCAL', 'SINGLE', 'MULTI']);
});

test('effects: every buff has a key and finite numeric blackboard', () => {
  for (const e of Object.values(effects)) {
    for (const b of e.buffs) {
      assert.equal(typeof b.key, 'string', e.effectId);
      for (const [k, v] of Object.entries(b.bb)) assert.ok(isFiniteNum(v), `${e.effectId}.${k}`);
    }
  }
});

test('enemies: stats are finite and motion/dmgType valid', () => {
  for (const e of Object.values(enemies)) {
    assertStatsFinite(e.stats, e.key, ['maxHp', 'atk', 'def', 'res', 'moveSpeed', 'bat', 'aspd', 'rangeRadius', 'blockCnt', 'massLevel', 'lpr', 'hpRecoveryPerSec', 'tauntLevel']);
    assert.ok(['WALK', 'FLY'].includes(e.stats.motion), `${e.key}: motion ${e.stats.motion}`);
    assert.ok(['phys', 'arts', 'true', 'heal', 'none', 'element'].includes(e.stats.dmgType), `${e.key}: dmgType ${e.stats.dmgType}`);
    for (const s of e.summons) assert.ok(enemies[s], `${e.key}: summon ${s}`);
  }
});

/** The fork's own wave templates — neither official nor a hand-added leader's clone. `custom_dummy` is the round-16
 *  training dummy (docs/research/17-dummy-round.json). */
const FORK_WAVES = Object.keys(waves).filter((id) => id === 'custom_dummy');

/** The extra boss waves the fork clones for its hand-added leaders (docs/research/15-extra-bosses.json): 38 official
 *  templates + two per custom leader (the multiplayer wave and its `_s` solo twin). */
const CUSTOM_BOSS_WAVES = Object.keys(waves).filter((id) => /^custom_boss_\d+(_s)?$/.test(id));
const extraBosses = Object.values(bosses).filter((b) => /^custom_boss_/.test(Object.values(b.templates || {})[0]?.template || ''));
const officialWaves = Object.keys(waves).length - CUSTOM_BOSS_WAVES.length - FORK_WAVES.length;

test('waves: every template resolves spawns, routes and enemies', () => {
  assert.equal(officialWaves + CUSTOM_BOSS_WAVES.length + FORK_WAVES.length, Object.keys(waves).length);
  assert.equal(CUSTOM_BOSS_WAVES.length, extraBosses.length * 2, `${extraBosses.length} hand-added leaders × 2 wave variants`);
  assert.equal(FORK_WAVES.length, 1, 'the round-16 dummy wave');
  // 38 = act1/act2 的官方模板；act3 的 47 个（act3autochess_01…h08_06 与其 _s 单人变体）作为**追加**并入，
  // 旧模板一个字节未动。合并脚本见 tools/merge-act3.mjs。
  const ACT3_WAVES = Object.keys(waves).filter((id) => id.startsWith('act3autochess_')).length;
  assert.equal(officialWaves, 38 + ACT3_WAVES, `38 official templates + ${ACT3_WAVES} act3 templates`);
  for (const w of Object.values(waves)) {
    assert.ok(w.routes.length > 0, `${w.id}: routes`);
    for (const r of [...w.routes, ...w.extraRoutes]) {
      if (!r) continue;
      assert.ok(isPair(r.start) && isPair(r.end), `${w.id}: route endpoints`);
      for (const p of r.checkpoints) assert.ok(isPair(p), `${w.id}: checkpoint`);
    }
    for (const sp of w.spawns) {
      assert.ok(isFiniteNum(sp.time) && sp.time >= 0, `${w.id}: time`);
      assert.ok(isInt(sp.count) && sp.count >= 1, `${w.id}: count`);
      assert.ok(isFiniteNum(sp.interval) && sp.interval >= 0, `${w.id}: interval`);
      if (sp.action) continue;
      assert.ok(enemies[sp.key], `${w.id}: enemy ${sp.key}`);
      assert.ok(w.routes[sp.routeIndex], `${w.id}: route ${sp.routeIndex}`);
    }
    for (const [bn, phases] of Object.entries(w.branches)) {
      for (const sp of phases.flat()) {
        if (sp.action) continue;
        assert.ok(enemies[sp.key], `${w.id}/${bn}: enemy ${sp.key}`);
        assert.ok(w.extraRoutes[sp.routeIndex], `${w.id}/${bn}: extraRoute ${sp.routeIndex}`);
      }
    }
    for (const k of Object.keys(w.overrides)) assert.ok(enemies[k], `${w.id}: override ${k}`);
    if (w.kind === 'normal') assert.ok(isFiniteNum(w.maxPlayTime) && w.maxPlayTime > 0);
  }
});

test('config: modes, rounds and templates', () => {
  const inScope = Object.values(config.modes).filter((m) => m.inScope);
  assert.equal(inScope.length, 8);
  for (const m of Object.values(config.modes)) {
    for (const [r, rd] of Object.entries(m.rounds)) {
      const tpls = rd.template ? [rd.template] : Object.values(rd.bossTemplates || {});
      assert.ok(tpls.length > 0, `${m.modeId} r${r}: template`);
      for (const t of tpls) assert.ok(waves[t], `${m.modeId} r${r}: ${t}`);
      if (!rd.isBoss) assert.ok(isFiniteNum(rd.combatTimeLimit), `${m.modeId} r${r}: combatTimeLimit`);
      if (m.type === 'SINGLE') assert.equal(rd.prepTime, null, `${m.modeId}: solo prep untimed`);
      if (m.type === 'MULTI') assert.ok(isFiniteNum(rd.prepTime), `${m.modeId} r${r}: prepTime`);
      const es = m.enemyScale[r];
      assert.ok(es && isFiniteNum(es.atk) && isFiniteNum(es.hp) && isFiniteNum(es.speed), `${m.modeId} r${r}: enemyScale`);
    }
    for (const b of [...m.activeBondIds, ...m.inactiveBondIds]) assert.ok(bonds[b], `${m.modeId}: bond ${b}`);
    for (const s of m.stages) assert.ok(stages[s]?.active, `${m.modeId}: stage ${s}`);
    if (m.inScope) {
      assert.equal(m.upgradePrices.length, 5);
      assert.ok(m.stages.length > 0);
    }
  }
  const M = config.modes;
  assert.equal(M.mode_single_funny.lastRound, 9);
  assert.equal(M.mode_single_funny.hiddenRound, null);
  assert.equal(M.mode_multi_funny.lastRound, 14);
  assert.equal(M.mode_multi_funny.hiddenRound, null);
  for (const id of ['mode_single_normal', 'mode_single_hard', 'mode_single_abyss', 'mode_multi_normal', 'mode_multi_hard', 'mode_multi_abyss']) {
    assert.equal(M[id].lastRound, 14, id);
    assert.equal(M[id].hiddenRound, 15, id);
  }
  assert.deepEqual(M.mode_multi_hard.spRounds, [3, 9, 11]);
  assert.deepEqual(M.mode_multi_normal.upgradePrices, [5, 8, 11, 12, 13]);
  assert.equal(config.economy.income[1], 4);
  assert.equal(config.economy.income[3], 6);
  assert.equal(config.economy.benchSize, 10);
  assert.equal(config.economy.deployCap, 8);
  assert.equal(config.economy.mergeCountOverrides.chess_char_2_11_a, 2);
  // 0.2.4 replaced the single 缪尔赛思 override with the measured low-tier identity table, and gave the shared pool
  // and the shop equipment their own stock settings (economy.coopPoolMultiplier / itemPoolCopies)
  assert.equal(config.economy.poolCopiesOverrides.chess_char_6_11_a, undefined, 'the 缪尔赛思 4 override is gone');
  assert.equal(config.economy.poolCopiesOverrides.chess_char_1_07_a, 10);
  assert.equal(config.economy.coopPoolMultiplier, 2);
  // 装备共享库存**故意不限**（tools/build-data.mjs：null ⇒ SharedItemPool.left() = Infinity ⇒ canGain 恒真）。
  // 要恢复官方档（{1:4,2:6,3:7,4:8,5:7,6:3} + itemStock overrides）就改 build-data 那两行。
  assert.equal(config.economy.itemPoolCopies, null, '装备共享库存不限（刻意）');
  assert.equal(config.economy.itemPoolCopiesOverrides, null);
  assert.deepEqual(config.hiddenCore.single, 350);
  assert.deepEqual(config.hiddenCore.multi, 1200);
  assert.equal(config.titles.length, 6);
});

test('stages: 19 rows × 21 cols with known glyphs; paths are contiguous', () => {
  // act3 的十张图新增了 B(可部署高地) h/u/v(地形变体)；旧图一个不落
  const glyphs = new Set('#XrRfphbaASEIOmgdiBhuv'.split(''));
  for (const s of Object.values(stages)) {
    assert.equal(s.rows.length, 19, `${s.id}: rows`);
    for (const row of s.rows) {
      assert.equal(row.length, 21, `${s.id}: cols`);
      for (const ch of row) assert.ok(glyphs.has(ch), `${s.id}: glyph ${ch}`);
    }
    assert.equal(s.rows[9][2], 'E', `${s.id}: objective at (9,2)`);
    assert.equal(s.rows[9][10], 'S', `${s.id}: gate at (9,10)`);
    for (const paths of [s.groundPaths, s.groundPathsWithDevices]) {
      for (const [k, p] of Object.entries(paths)) {
        for (let i = 1; i < p.length; i++) {
          const dr = Math.abs(p[i][0] - p[i - 1][0]), dc = Math.abs(p[i][1] - p[i - 1][1]);
          assert.ok(dr <= 1 && dc <= 1 && dr + dc > 0, `${s.id} ${k}: step ${i}`);
          const g = s.rows[p[i][0]][p[i][1]];
          assert.ok(s.tiles[g]?.groundPassable, `${s.id} ${k}: impassable ${g}`);
        }
      }
    }
    assert.ok(s.groundPaths['9,10->9,2'], `${s.id}: lower gate path`);
  }
  // act3 只保留 1 张（m12 深水：唯一带加速地板的图）。
  // m04/m05/m06/m09/m10/m11 是老图的重构版（业主 2026-11-12 删除）；m01/m02/m03 只有道路和围栏。
  // （业主 2026-11-14「删除123」）。8（旧图 active）+ 1（act3）= 9
  const act3Active = Object.keys(stages).filter((id) => /^act3autochess_m/.test(id)).length;
  assert.equal(act3Active, 1, 'act3 保留一张：m12 深水');
  assert.deepEqual(Object.keys(stages).filter((id) => /^act3autochess_m/.test(id)), ['act3autochess_m12']);
  assert.equal(Object.values(stages).filter((s) => s.active).length, 8 + act3Active);
});

test('bosses, factions, tokens and choices resolve', () => {
  // The 10 official leaders + the fork's hand-added ones (docs/research/15-extra-bosses.json: boss_11 黑蛇 … boss_14
  // 曼弗雷德). A hand-added leader is the one whose wave template is a `custom_boss_*` clone, so the count follows the
  // research file instead of a number that has to be bumped on every addition.
  const handAdded = Object.values(bosses).filter((b) => /^custom_boss_/.test(Object.values(b.templates || {})[0]?.template || ''));
  // act3 追加了七个新首领：boss_15..21（假想敌：械 / 茧 / 鳍 的普通与隐秘形态，加矩兽）。
  // 它们在本作占 boss_15..21，因为 boss_11..14 已经是手加的黑蛇 / 梅菲斯特 / 大锁 / 曼弗雷德。
  const act3Bosses = Object.keys(bosses).filter((id) => /^boss_(1[5-9]|2[01])$/.test(id));
  assert.equal(Object.keys(bosses).length, 10 + handAdded.length + act3Bosses.length, `10 official + ${handAdded.length} hand-added + ${act3Bosses.length} act3`);
  for (const b of Object.values(bosses)) {
    assert.ok(enemies[b.enemyKey], `${b.bossId}: enemy`);
    for (const v of Object.values(b.bloodPoint)) assert.ok(isFiniteNum(v) && v > 0, `${b.bossId}: bloodPoint`);
    for (const t of Object.values(b.templates)) assert.ok(waves[t.template], `${b.bossId}: ${t.template}`);
  }
  // 隐秘首领：官方三个（boss_8/9/10）+ act3 的三个（boss_18/19/20，r3 的 boss_14/15/16）
  assert.equal(Object.values(bosses).filter((b) => b.hidden).length, 3 + 3);
  assert.equal(bosses.boss_11.enemyKey, 'enemy_1515_bsnake');
  assert.deepEqual(bosses.boss_11.bloodPoint, { FUNNY: 277500, NORMAL: 787500, HARD: 2000000, ABYSS: 4000000 });
  // the stats the research file hands the leader (docs/research/15-extra-bosses.json `stats`): the data row of 黑蛇
  // is capped at atk 600 there — the assertion used to say 1000 and had been red since the 0.2.5 port.
  assert.deepEqual([enemies.enemy_1515_bsnake.stats.maxHp, enemies.enemy_1515_bsnake.stats.atk, enemies.enemy_1515_bsnake.stats.def], [240000, 600, 1000]);
  assert.ok(waves.custom_boss_11 && waves.custom_boss_11_s, 'boss_11 boss waves');
  assert.equal(waves.custom_boss_11.branches.boss_battle_multi_player[0][0].key, 'enemy_1515_bsnake', 'boss_11 的双人镜像也是黑蛇');
  assert.equal(bosses.boss_12.enemyKey, 'enemy_1507_mephi');
  assert.deepEqual(bosses.boss_12.bloodPoint, { FUNNY: 277500, NORMAL: 787500, HARD: 2000000, ABYSS: 4000000 });
  assert.deepEqual([enemies.enemy_1507_mephi.stats.maxHp, enemies.enemy_1507_mephi.stats.atk, enemies.enemy_1507_mephi.stats.def], [200000, 1000, 800]);
  assert.ok(waves.custom_boss_12 && waves.custom_boss_12_s, 'boss_12 boss waves');
  assert.equal(waves.custom_boss_12.branches.boss_battle_multi_player[0][0].key, 'enemy_1507_mephi', 'boss_12 的双人镜像也是梅菲斯特');
  assert.deepEqual([...new Set(waves.custom_boss_12.spawns.filter((s) => s.tag !== 'boss').map((s) => s.key))].sort(),
    ['enemy_1043_zomsbr', 'enemy_1061_zomshd'], 'boss_12 escorts = the 宿主 units');

  // act3 追加 26 条：CRITIC 12 + REBORN 12 + INVISIBLE 1（enemy_9034_acblk）+ REFLECTION 1（enemy_9039_acrefm）
  assert.equal(Object.keys(factions.entries).length, 67 + 26);
  for (const e of Object.values(factions.entries)) {
    assert.equal(typeof e.fly, 'boolean', `faction ${e.key}: fly`);
    assert.ok(!('kS' in e), `faction ${e.key}: no k copies (research 08 §7-1)`);
    for (const x of [{ key: e.key }, ...e.N, ...e.E]) {
      assert.ok(enemies[x.key], `faction ${e.key}: ${x.key}`);
      assert.ok(!('k' in x), `faction ${e.key}: ${x.key} has no k`);
      assert.equal(enemies[x.key].isFlyEnemy, e.fly, `faction ${e.key}: ${x.key} shares the entry's movement class`);
    }
  }
  for (const k of Object.values(factions.templateSlots)) assert.ok(enemies[k], `template slot ${k}`);
  // the official generator's parameters (research 08 §2)
  const g = factions.generation;
  assert.equal(g.maxLevelCnt, 15);
  assert.equal(g.specialEnemyNum, 3);
  assert.equal(g.fillType, 'SPECIAL');
  assert.deepEqual([g.minReplacedEnemyCount, g.maxReplacedEnemyCount, g.firstHalfMaxRound, g.minActionIntervalRatio], [1, 5, 7, 0.05]);
  // act3 追加 CRITIC / REBORN 两个 involveRandom 类型，各 3 槽；开局组合数 C(6,3)=20 → C(8,3)=56
  assert.deepEqual(Object.values(g.typeSlots), [3, 3, 3, 3, 3, 3, 3, 3]);
  assert.deepEqual(Object.values(g.placeholders).map((p) => p.slot).sort(), ['E', 'EF', 'N', 'NF', 'S', 'SF'], 'T / TF are tokens, not placeholders');
  assert.ok(!('kFormula' in g));

  for (const t of Object.values(tokens)) {
    assertStatsFinite(t.stats, t.tokenId, ['maxHp', 'atk', 'def', 'res', 'bat', 'aspd']);
    for (const o of t.owners) assert.ok(chess[o]?.tokens.includes(t.tokenId), `${t.tokenId}: owner ${o}`);
  }
  assert.ok(tokens.enemy_9012_acloon, '炎佑 present');

  assert.equal(Object.keys(choices.events).length, 109);
  for (const s of Object.values(choices.schedule)) {
    for (const r of Object.values(s.rounds)) {
      assert.ok(r.families.length > 0);
      for (const ids of Object.values(r.events)) for (const id of ids) assert.ok(choices.events[id], `event ${id}`);
    }
  }
  for (const c of choices.cards.bounty) {
    // a fork card (choices.json `fork: true`, tools/build-data.mjs customBounties) is declared by
    // docs/research/16-extra-enemies.json instead of an official ENEMY_GAIN effect row, so there is no `effects` entry
    // to resolve — its enemy and its shape are what it has to get right.
    if (!c.fork) assert.ok(effects[c.effectId]);
    for (const a of c.adds) assert.ok(enemies[a.enemyKey], `bounty ${c.effectId}: ${a.enemyKey}`);
    assert.ok([1, 2, 3].includes(c.tier));
  }
  for (const c of choices.cards.tactic) assert.ok(effects[c.effectId]);
  for (const [id, p] of Object.entries(choices.pools)) {
    for (const x of [...(p.items || []), ...(p.weighted || []).map((w) => w[0])]) assert.ok(items[x] || chess[x], `pool ${id}: ${x}`);
  }
});

// ---- regression tests for review findings -------------------------------------------------------

test('chess: module parts flagged isToken upgrade the summon, never the operator', () => {
  // 缪尔赛思 golden: talent 0 keeps her own text/token/cnt; the 流形 upgrades live on the token variant.
  const mlyss = chess.chess_char_6_11_b;
  assert.equal(mlyss.talents[0].name, '净水即生命');
  assert.equal(mlyss.talents[0].tokenKey, 'token_10030_mlyss_wtrman');
  assert.equal(mlyss.talents[0].bb.cnt, 1);
  assert.ok(!('scale' in mlyss.talents[0].bb), 'token-only blackboard leaked into the operator talent');
  assert.ok(!mlyss.talents.some((t) => t.bb.damage_scale !== undefined || t.bb.sp === 5), 'token talents attached to operator');
  const wtr = tokens.token_10030_mlyss_wtrman.variants;
  assert.equal(wtr.chess_char_6_11_a.talents[0].bb.scale, 0.9);
  assert.equal(wtr.chess_char_6_11_b.talents[0].bb.scale, 1);
  assert.ok(wtr.chess_char_6_11_b.talents.some((t) => t.bb.damage_scale === 0.85));
  assert.equal(wtr.chess_char_6_11_b.count, 1);

  // 浊心斯卡蒂 golden: operator talent 0 still sends 1 海嗣; the 30 s duration belongs to the 海嗣.
  const skadi = chess.chess_char_6_04_b;
  assert.equal(skadi.talents[0].tokenKey, 'token_10017_skadi2_dedant');
  assert.equal(skadi.talents[0].bb.cnt, 1);
  assert.ok(!('duration' in skadi.talents[0].bb));
  const dedant = tokens.token_10017_skadi2_dedant.variants;
  assert.equal(dedant.chess_char_6_04_a.talents[0].bb.duration, 25);
  assert.equal(dedant.chess_char_6_04_b.talents[0].bb.duration, 30);
  assert.equal(dedant.chess_char_6_04_b.stats.respawnTime, dedant.chess_char_6_04_a.stats.respawnTime - 5, 'module token attribute');

  // 伺夜 golden: the wolves' damage reduction is on the wolf, not on 伺夜.
  assert.ok(!chess.chess_char_3_19_b.talents.some((t) => t.bb.damage_scale !== undefined));
  assert.ok(tokens.token_10028_vigil_wolf.variants.chess_char_3_19_b.talents.some((t) => t.bb.damage_scale === 0.85));
  assert.ok(!tokens.token_10028_vigil_wolf.variants.chess_char_3_19_a.talents.some((t) => t.bb.damage_scale !== undefined));

  // 耀骑士临光 golden: “耀阳” gets the module trait upgrade.
  assert.equal(tokens.token_10019_nearl2_sword.variants.chess_char_6_17_b.trait.bb.atk_scale, 1.15);
  assert.equal(tokens.token_10019_nearl2_sword.variants.chess_char_6_17_a.trait.bb.atk_scale, undefined);

  // Module talent overrides keep base keys the upgrade does not restate (宴: +100 aspd at 70% HP lost).
  assert.equal(chess.chess_char_1_18_b.talents[0].bb.min_attack_speed, 100);
  assert.equal(chess.chess_char_1_18_b.talents[0].bb.damage_resistance, 0.25);
});

test('chess/tokens: talent tokens resolve and every token variant says where it comes from', () => {
  for (const c of Object.values(chess)) {
    for (const t of c.talents) if (t.tokenKey) {
      assert.ok(c.tokens.includes(t.tokenKey) && tokens[t.tokenKey], `${c.chessId}: talent token ${t.tokenKey}`);
    }
  }
  // 凛御银灰: the talent's container id maps onto the default skill's token (S2 → eagle2).
  const svash = chess.chess_char_5_14_a;
  assert.equal(svash.talents[0].tokenKey, 'token_10057_svash2_eagle2');
  assert.equal(svash.talents[0].containerTokenKey, 'token_10057_svash2_eagle');
  assert.equal(svash.skill.overrideTokenKey, 'token_10057_svash2_eagle2');
  const allowed = new Set(['talent', 'skill', 'display']);
  for (const t of Object.values(tokens)) {
    for (const [owner, v] of Object.entries(t.variants)) {
      assert.ok(Array.isArray(v.sources) && v.sources.length && v.sources.every((s) => allowed.has(s)), `${t.tokenId}@${owner}: sources`);
      // 业主 2026-11-12「两个自制干员放到自选干员里」：结城理 / 丰川祥子 现在**同时**是店铺棋子与自选候选，
      // 所以同一件召唤物既有 `chess_char_*` 变体、也有自选形态的 `charId@<status>` 变体（buildDiyTokens）。
      // 后者不是棋子的 id，按 charId 前缀认领。
      const ownerCharId = owner.includes('@') ? owner.slice(0, owner.indexOf('@')) : null;
      const ownsIt = ownerCharId
        ? Object.values(chess).some((c) => c.charId === ownerCharId && (c.tokens || []).includes(t.tokenId))
        : chess[owner]?.tokens.includes(t.tokenId);
      assert.ok(ownsIt, `${t.tokenId}: owner ${owner}`);
    }
  }
  assert.deepEqual(tokens.token_10057_svash2_eagle1.variants.chess_char_5_14_a.sources, ['display']);
  // 夕's skill "cnt" is a charge count, not a token count.
  assert.equal(tokens.token_10015_dusk_drgn.variants.chess_char_5_12_a.count, null);
  // Placeable (hand) tokens = the manually deployable summons (PRTS 卫戍协议/帮助 §战斗部署; user playtest #6): shop
  // state DEFAULT or no shop-state entry (凯瑟琳's device), never HIDDEN, made by some owner loadout (talent or skill) —
  // 赫默's 医疗探机 and 巫恋's 诅咒娃娃 included (in battle they wait on their tile for the skill).
  const makes = (list) => list.includes('talent') || list.includes('skill');
  for (const t of Object.values(tokens)) {
    if (t.kind !== 'summon') continue;
    const made = Object.values(t.variants).some((v) => makes(v.sources) || Object.values(v.bySkill || {}).some((b) => makes(b.sources)));
    assert.equal(t.placeable, t.displayType !== 'HIDDEN' && made, `${t.tokenId} (${t.name}): placeable`);
  }
  assert.deepEqual(Object.values(tokens).filter((t) => t.placeable).map((t) => t.name).sort(),
    // 工程蓄水炮 = 温蒂的召唤物：她现在是店铺棋子（【伊比利亚】），技能可制造它 ⇒ 可部署
    // 幻影 = 夜莺（【聚合】新干员 chess_char_4_80）的召唤物，第三天赋给的，可手动部署
    // 打字机 = 承曦格雷伊（卡西米尔换 act3 的新棋子 chess_char_2_82，天赋召唤）—— 她的行进了池子之后才出现
    // 2026-11-15 贝洛内（chess_char_5_84）的 S3 overrideTokenKey 带出「指挥中心」（token_10065_demetr_dmtpos）。
    // 2026-11-15 渡桥（chess_char_2_84，三条盟约换 act3 时新加的干员）的天赋 summon 带出「樱桃三号」
    // （token_10037_mitm_trshrb，talent + display ⇒ 可部署）。
  // 2026-11-16 业主「给维多利亚添加涤火杰西卡」：她的召唤物「机动盾牌」（token_10032_jesca2_jckshd，
  // talent + display ⇒ 可手动部署）随她进池而出现。
  // 2026-11-17 业主「添加罗比菈塔」（tools/act3-yg2.mjs 的 chess_char_3_86）：她的「全自动造型仪」
  // （token_10018_robrta_mach，talent + display ⇒ 可手动部署）随她进池而出现。
  ['医疗探机', '诅咒娃娃', '斯卡蒂的海嗣', '流形', '狼群', '爬行号·防护单元', '工程蓄水炮', '幻影', '“打字机”', '指挥中心', '樱桃三号', '机动盾牌', '全自动造型仪'].sort());
  assert.equal(tokens.enemy_9012_acloon.stats.deployLimit, tokens.enemy_9012_acloon.deployLimit);
});

// ---- operator loadouts: selectable skills & modules (DESIGN §16) ------------------------------------

test('chess: skills[] = every skill unlocked at the status, at the chess skill level; exactly one default = skill', () => {
  for (const c of Object.values(chess)) {
    if (c.isDiy) { assert.equal(c.skills, undefined, `${c.chessId}: DIY has no skills`); continue; }
    assert.ok(Array.isArray(c.skills) && c.skills.length >= 1 && c.skills.length <= 3, `${c.chessId}: skills`);
    const idx = c.skills.map((s) => s.index);
    assert.deepEqual(idx, [...idx].sort((a, b) => a - b), `${c.chessId}: skills ordered by index`);
    assert.equal(new Set(idx).size, idx.length, `${c.chessId}: unique skill indices`);
    // E1 unlocks S1–S2, E2 S1–S3 (tier 1–2 normal chess are E1)
    assert.ok(idx.every((i) => i <= c.status.phase), `${c.chessId}: skill ${idx} locked at E${c.status.phase}`);
    const defs = c.skills.filter((s) => s.isDefault);
    assert.equal(defs.length, 1, `${c.chessId}: one default skill`);
    const { isDefault, ...d } = defs[0];
    assert.deepEqual(d, c.skill, `${c.chessId}: default entry = skill (back-compat shape)`);
    for (const s of c.skills) {
      assert.equal(s.level, c.status.skillLevel, `${c.chessId} ${s.skillId}: level`);
      assert.equal(typeof s.isDefault, 'boolean');
      assert.ok(typeof s.skillId === 'string' && typeof s.iconId === 'string' && typeof s.name === 'string', `${c.chessId}: skill ids`);
      assert.ok(typeof s.trigger?.rule === 'string', `${c.chessId} ${s.skillId}: trigger`);
      assert.ok(s.rangeGrid === null || s.rangeGrid.every(isPair), `${c.chessId} ${s.skillId}: rangeGrid`);
      assert.ok(!/\{[a-z_@.\[\]]+(:[0-9.%]+)?\}/i.test(s.desc), `${c.chessId} ${s.skillId}: unresolved placeholder`);
      for (const [k, v] of Object.entries(s.bb)) assert.ok(isFiniteNum(v), `${c.chessId} ${s.skillId}: bb ${k}`);
      assert.ok(s.overrideTokenKey === null || c.tokens.includes(s.overrideTokenKey), `${c.chessId} ${s.skillId}: token ${s.overrideTokenKey} listed`);
    }
    if (c.tier <= 2 && !c.isGolden) assert.ok(idx.length <= 2, `${c.chessId}: E1 chess has no S3`);
  }
  // Triggers per skill (PRTS 卫戍协议/帮助 技能策略; tools/build-data.mjs resolveTrigger): the class rows cover every MANUAL
  // skill of the class and no AUTO one; a MANUAL skill with a 技能范围 of its own (not an attack-range change) is SKILL_RANGE.
  const rules = (id) => chess[id].skills.map((s) => s.trigger.rule);
  const raws = (id) => chess[id].skills.map((s) => s.trigger.rawRule);
  assert.deepEqual(rules('chess_char_1_02_a'), ['TAKE_DAMAGE', 'TAKE_DAMAGE']);         // 角峰 (重装, both MANUAL)
  assert.deepEqual(rules('chess_char_1_10_b'), ['DEFAULT', 'TAKE_DAMAGE']);             // 古米 (S1 自动触发)
  assert.deepEqual(rules('chess_char_3_08_a'), ['ACTIVE_RANGE', 'SEARCH']);             // 薄绿 (阵法术师: the default S2 too; S1's x-2: the owner's rule)
  assert.deepEqual(raws('chess_char_3_08_a'), ['SEARCH', 'SEARCH']);
  assert.deepEqual(rules('chess_char_3_19_a'), ['DEFAULT', 'DEFAULT', 'SP_FULL']);      // 伺夜 (战术家: S1/S2 are AUTO)
  assert.deepEqual(rules('chess_char_6_11_b'), ['MLYSS_WTRMAN', 'MLYSS_WTRMAN', 'MLYSS_WTRMAN']); // 缪尔赛思 (charId row −1)
  assert.deepEqual(rules('chess_char_1_08_a'), ['DEFAULT', 'SKILL_RANGE']);             // 德克萨斯 S2 剑雨: 对周围所有敌人
  assert.deepEqual(chess.chess_char_1_08_a.skills[1].trigger.customRangeGrid, chess.chess_char_1_08_a.skills[1].rangeGrid);
  assert.deepEqual(rules('chess_char_4_22_a'), ['DEFAULT', 'DEFAULT', 'ACTIVE_RANGE']); // 银灰: "攻击范围缩小 / 扩大" = attack range
  assert.deepEqual(rules('chess_char_3_18_a'), ['DEFAULT', 'SKILL_RANGE', 'ACTIVE_RANGE']); // 忍冬: S2 对周围…, S3 攻击距离+1
  // the deliberate deviation from the 重装 row (DESIGN §21.29, the owner's decision; tools/build-data.mjs
  // TRIGGER_DEVIATIONS, per chess): six skills cast with an enemy in range, rawRule keeps the official TAKE_DAMAGE
  for (const id of ['chess_char_1_04_a', 'chess_char_1_04_b']) {                       // 深巡: S1 keeps the row, S2 deviates
    assert.deepEqual(rules(id), ['TAKE_DAMAGE', 'ACTIVE_RANGE']);                      // (S2: and the owner's ACTIVE_RANGE on top)
    assert.deepEqual(raws(id), ['TAKE_DAMAGE', 'TAKE_DAMAGE']);
  }
  for (const id of ['chess_char_1_20_a', 'chess_char_1_20_b']) {                       // 雷蛇: S1 AUTO, S2 deviates
    assert.deepEqual(rules(id), ['DEFAULT', 'DEFAULT']);
    assert.deepEqual(raws(id), ['DEFAULT', 'TAKE_DAMAGE']);
  }
  for (const id of ['chess_char_5_08_a', 'chess_char_5_08_b']) {                       // 号角: S1 AUTO, S2 / S3 deviate
    assert.deepEqual(rules(id), ['DEFAULT', 'DEFAULT', 'DEFAULT']);
    assert.deepEqual(raws(id), ['DEFAULT', 'TAKE_DAMAGE', 'TAKE_DAMAGE']);
  }
  for (const id of ['chess_char_2_18_a', 'chess_char_2_18_b']) {                       // 灰毫: S1 (generic skcom_atk_up[3]) and S2
    assert.deepEqual(rules(id), ['DEFAULT', 'DEFAULT']);
    assert.deepEqual(raws(id), ['TAKE_DAMAGE', 'TAKE_DAMAGE']);
  }
  // 余 S2 厚礼上宾 (DESIGN §22.10, the owner's decision of 2026-10-04): SKILL_RANGE on its own x-1, S1 keeps the row, S3 its
  // official charId row
  for (const id of ['chess_char_6_03_a', 'chess_char_6_03_b']) {
    assert.deepEqual(rules(id), ['TAKE_DAMAGE', 'SKILL_RANGE', 'CUSTOM_RANGE']);
    assert.deepEqual(raws(id), ['TAKE_DAMAGE', 'TAKE_DAMAGE', 'CUSTOM_RANGE_SEARCH_ENEMY']);
    assert.deepEqual(chess[id].skills[1].trigger.customRangeGrid, chess[id].skills[1].rangeGrid);
  }
  // the owner's rule of 2026-10-05 (a deliberate deviation): a MANUAL skill on the basic strategy (DEFAULT by no row or by
  // a deviation: 深巡 S2) or on the SEARCH row whose running attack range strictly contains the operator's own range is
  // ACTIVE_RANGE on that range (rawRule keeps the official row)
  const tiles = (g) => new Set((g || []).map(([r, c]) => `${r},${c}`));
  const wider = (a, b) => { const A = tiles(a), B = tiles(b); return A.size > B.size && [...B].every((k) => A.has(k)); };
  const active = Object.values(chess).flatMap((c) => (c.skills || []).filter((s) => s.trigger.rule === 'ACTIVE_RANGE').map((s) => [c, s]));
  for (const [c, s] of active) {
    assert.equal(s.skillType, 'MANUAL', `${c.chessId} ${s.skillId}`);
    const dev = c.baseId === 'chess_char_1_04_a' && s.skillId === 'skchr_udflow_2';
    assert.equal(s.trigger.rawRule, dev ? 'TAKE_DAMAGE' : s.trigger.rawRule === 'SEARCH' ? 'SEARCH' : 'DEFAULT', `${c.chessId} ${s.skillId}: only the basic strategy / SEARCH`);
    assert.ok(wider(s.trigger.customRangeGrid, c.rangeGrid), `${c.chessId} ${s.skillId}: its running range strictly contains ${c.rangeId}`);
    if (s.rangeGrid) assert.deepEqual(s.trigger.customRangeGrid, s.rangeGrid, `${c.chessId} ${s.skillId}: the skill's own grid`);
  }
  // 固定干员（tools/custom-ops.mjs）也会带自己的 ACTIVE_RANGE 技能：官方 39 条之外按实际记录补上
  const fixedActive = [...FIXED_CHESS_IDS, ...IBERIA_CHESS_IDS, ...ACT3_CHESS_IDS, ...Object.keys(VMA_RESIDUAL_CHESS)].flatMap((id) => (chess[id]?.skills || []).filter((s) => s.trigger.rule === 'ACTIVE_RANGE').map((s) => `${chess[id].baseId} ${s.skillId}`));
  assert.equal(active.length, 78 + fixedActive.length, '39 skills, normal + elite (+ the fixed and 伊比利亚 operators\')');
  assert.equal(new Set(active.map(([c, s]) => `${c.baseId} ${s.skillId}`)).size, 39 + new Set(fixedActive).size);
  // from the SEARCH row (解放者 / 阵法术师 / 安洁莉娜) and 深巡 S2's deviation: the owner's decisions of 2026-10-05
  const fromSearch = active.filter(([, s]) => s.trigger.rawRule === 'SEARCH').map(([c, s]) => `${c.baseId} ${s.skillId}`);
  assert.deepEqual([...new Set(fromSearch)].sort(), ['chess_char_3_08_a skchr_mint_1', 'chess_char_4_05_a skchr_beewax_1', 'chess_char_4_24_a skchr_billro_3', 'chess_char_5_19_a skchr_mlynar_2', 'chess_char_5_20_a skchr_aglina_3']);
  assert.equal(fromSearch.length, 10);
  // the SEARCH skills whose range does not grow keep the row (薄绿 / 蜜蜡 S2, 卡涅利安 S1 / S2, 玛恩纳 S1, 安洁莉娜 S2, 圣聆初雪 S1)
  const search = Object.values(chess).flatMap((c) => (c.skills || []).filter((s) => s.trigger.rule === 'SEARCH').map((s) => `${c.baseId} ${s.skillId}`));
  assert.deepEqual([...new Set(search)].sort(), ['chess_char_3_08_a skchr_mint_2', 'chess_char_4_05_a skchr_beewax_2', 'chess_char_4_24_a skchr_billro_1', 'chess_char_4_24_a skchr_billro_2', 'chess_char_5_19_a skchr_mlynar_1', 'chess_char_5_20_a skchr_aglina_2', 'chess_char_6_02_a skchr_sbell2_1']);
  const grown = (id, sid) => chess[id].skills.find((s) => s.skillId === sid).trigger;
  assert.deepEqual(grown('chess_char_5_07_a', 'skchr_surtr_3').customRangeGrid.length, chess.chess_char_5_07_a.rangeGrid.length + 2, '史尔特尔 S3 攻击距离+2: 1-1 grown by 2');
  assert.equal(grown('chess_char_5_03_a', 'skchr_blaze2_3').rule, 'DEFAULT', '烛煌 S3: 4-11 does not contain her 3-1');
  assert.deepEqual(grown('chess_char_1_04_a', 'skchr_udflow_2'), { rule: 'ACTIVE_RANGE', rawRule: 'TAKE_DAMAGE', customRangeGrid: [[0, 0], [0, 1], [0, 2], [0, 3]] }, '深巡 S2: its 3-2 over her 2-2, on top of the §21.29 deviation');
  assert.equal(grown('chess_char_3_08_a', 'skchr_mint_1').rawRule, 'SEARCH', '薄绿 S1: its official 阵法术师 row stays the rawRule');
  assert.equal(grown('chess_char_5_15_a', 'skchr_thorn2_3').rule, 'DEFAULT', '引星棘刺 S3: 被动效果：攻击范围扩大 is her own range');
  const deviated = Object.values(chess).flatMap((c) => (c.skills || []).filter((s) => s.trigger.rawRule === 'TAKE_DAMAGE' && s.trigger.rule !== 'TAKE_DAMAGE').map((s) => `${c.baseId} ${s.skillId}`));
  assert.equal(deviated.length, 18, 'exactly the six skills of §21.29, 余 S2, 黍 S2 and 暴躁铁皮 S1 (the 重装 exception), normal + elite');
  assert.deepEqual([...new Set(deviated)].sort(), ['chess_char_1_04_a skchr_udflow_2', 'chess_char_1_20_a skchr_liskam_2', 'chess_char_2_18_a skchr_ashlok_2', 'chess_char_2_18_a skcom_atk_up[3]', 'chess_char_5_08_a skchr_horn_2', 'chess_char_5_08_a skchr_horn_3', 'chess_char_5_80_a skchr_acrbot_1', 'chess_char_5_82_a skchr_shu_2', 'chess_char_6_03_a skchr_yu_2']);
  for (const c of Object.values(chess)) {
    for (const s of c.skills || []) {
      // 例外：技能原文自己写着「受到攻击后触发」（塔露拉 S2 阘断骤雪，AUTO 可充能 5 次）——
      // 那是官方技能的类型与规则，不是一条策略行，来自 tools/build-data.mjs 的 UNIT_TRIGGER_CORRECTIONS
      // （两条路线共用一张表：店铺棋子行与自选 / 补位 units 形态解得同一条规则）。
      const selfTakeDamage = /受到攻击后触发/.test(s.desc || '');
      const noStrategyRow = selfTakeDamage ? ['SEARCH', 'SKILL_RANGE'] : ['TAKE_DAMAGE', 'SEARCH', 'SKILL_RANGE'];
      if (s.skillType !== 'MANUAL') assert.ok(!noStrategyRow.includes(s.trigger.rule), `${c.chessId} ${s.skillId}: an AUTO / PASSIVE skill takes no strategy row`);
      if (s.trigger.rule === 'SKILL_RANGE') assert.ok(s.rangeGrid && s.skillType === 'MANUAL' && !/攻击(范围|距离)(与溅射范围)?(扩大|改变|缩小|缩短|加长|增加|\+)/.test(s.desc), `${c.chessId} ${s.skillId}: SKILL_RANGE only for a 技能范围`);
    }
  }
  assert.deepEqual(chess.chess_char_1_01_a.skills.map((s) => [s.skillId, s.level, s.spCost, s.isDefault]),
    [['skchr_inside_1', 4, 14, false], ['skchr_inside_2', 4, 24, true]]);             // 隐现 Lv4 (default S2)
  const sw = chess.chess_char_3_04_b;                                                    // 琳琅诗怀雅: S2 makes the 香槟
  assert.deepEqual(sw.skills.map((s) => s.overrideTokenKey), [null, 'token_10031_swire2_gdtrap', null]);
});

test('chess: golden modules[] (+ statsBase/traitBase/talentsBase) compose back to the default record', async () => {
  const { composeStats, composeTalents } = await import('../server/sim/simdata.js');
  const statKeys = ['maxHp', 'atk', 'def', 'res', 'aspd', 'cost', 'blockCnt', 'respawnTime', 'bat', 'deployLimit', 'deckStack'];
  let nMods = 0;
  for (const c of Object.values(chess)) {
    if (c.isDiy) continue;
    if (!c.isGolden || !(c.status.equipLevel > 0)) {
      for (const k of ['modules', 'statsBase', 'traitBase', 'talentsBase']) assert.equal(c[k], undefined, `${c.chessId}: normal chess has no ${k}`);
      continue;
    }
    assert.ok(Array.isArray(c.modules), `${c.chessId}: modules`);
    const defs = c.modules.filter((m) => m.isDefault);
    assert.equal(defs.length, c.module?.active ? 1 : 0, `${c.chessId}: default module iff module active`);
    if (defs.length) assert.equal(defs[0].uniEquipId, c.module.id);
    const dm = defs[0] ?? null;
    // default loadout = the record's own stats / trait / talents
    assert.deepEqual(composeStats(c.statsBase, dm?.attr), c.stats, `${c.chessId}: statsBase + default attr = stats`);
    assert.deepEqual(dm?.traitOverride ?? c.traitBase, c.trait, `${c.chessId}: trait`);
    // (the record's own lists chain their lower-potential entries — shared/potential.js; a composed list carries none)
    assert.deepEqual(composeTalents(c.talentsBase, dm?.talentChanges), stripPotential(c.talents), `${c.chessId}: talents`);
    assert.equal(new Set(c.modules.map((m) => m.uniEquipId)).size, c.modules.length);
    for (const m of c.modules) {
      nMods++;
      assert.match(m.uniEquipId, /^uniequip_\d{3}_/, `${c.chessId}: module id`);
      assert.ok(!/^uniequip_001_/.test(m.uniEquipId), `${c.chessId}: INITIAL (no module) is not a module choice`);
      assert.ok(typeof m.name === 'string' && typeof m.typeName === 'string' && m.typeName.length > 0, `${m.uniEquipId}: name/type`);
      assert.equal(m.level, c.status.equipLevel, `${m.uniEquipId}: level`);
      for (const [k, v] of Object.entries(m.attr)) assert.ok(statKeys.includes(k) && isFiniteNum(v), `${m.uniEquipId}: attr ${k}`);
      assert.ok(m.traitOverride === null || (typeof m.traitOverride.desc === 'string' && m.traitOverride.bb), `${m.uniEquipId}: traitOverride`);
      for (const t of m.talentChanges) assert.ok(Number.isInteger(t.talentIndex) && t.bb && typeof t.hidden === 'boolean', `${m.uniEquipId}: talentChanges`);
      // every choice composes into complete stats
      assertStatsFinite(composeStats(c.statsBase, m.attr), `${c.chessId}+${m.uniEquipId}`, statKeys);
    }
  }
  assert.ok(nMods >= 170, `module choices: ${nMods}`);  // 184 ADVANCED modules over 129 goldens
  // 缪尔赛思 精锐 (E2 60, module Lv3): 梳妆流形 (default) / 落叶四季 / 缪尔赛思和朋友们（act3 的 TAC-D，
  // data/moduleLevels.json 里有一份完整的三级记录）
  const m = chess.chess_char_6_11_b;
  assert.deepEqual(m.modules.map((x) => [x.uniEquipId, x.typeName, x.isDefault]),
    [['uniequip_002_mlyss', 'TAC-X', true], ['uniequip_003_mlyss', 'TAC-Y', false], ['uniequip_004_mlyss', 'TAC-D', false]]);
  assert.deepEqual(m.modules[1].attr, { maxHp: 170, atk: 28, def: 28 });
  assert.deepEqual([m.statsBase.maxHp, m.statsBase.atk, m.statsBase.def], [1703, 492, 111]);   // ATK 467 + 攻击力+25 (full potential)
  // 凛御银灰 精锐：act3 给它记了一件 CSR-X（邀约 uniequip_002_svash2），但本作**没有**把它选成默认模组
  // （module.active false / module.id null，DATA.md §2 的说法是「有模组记录、没选」）⇒ modules[] 只有这一条非默认
  // 选择、statsBase 仍是 stats；它的召唤物也因此不带 byModule 变体（build-data 的 moduleAlts 只在有默认模组时生成，
  // 业主 2026-11-12 的裁决）。
  assert.deepEqual(chess.chess_char_5_14_b.modules.map((x) => [x.uniEquipId, x.typeName, x.isDefault]), [['uniequip_002_svash2', 'CSR-X', false]]);
  assert.equal(chess.chess_char_5_14_b.module.active, false, 'no default module');
  assert.deepEqual(chess.chess_char_5_14_b.statsBase, chess.chess_char_5_14_b.stats);
});

test('tokens: owner loadout variants (bySkill per non-default owner skill, byModule per other module / none)', () => {
  const allowed = new Set(['talent', 'skill', 'display']);
  for (const t of Object.values(tokens)) {
    for (const [owner, v] of Object.entries(t.variants || {})) {
      // 自选形态的变体（`charId@<status>`，业主 2026-11-12 让两个自制干员同时进自选池后出现）没有 chess 行：
      // 它们的 bySkill / byModule 由 buildDiyTokens 按那个形态自己的记录给出 ⇒ 这一层只校验棋子行的变体。
      const o = chess[owner];
      if (!o) continue;
      const alt = o.skills.filter((s) => !s.isDefault).map((s) => String(s.index));
      assert.deepEqual(Object.keys(v.bySkill || {}), alt, `${t.tokenId}@${owner}: bySkill keys`);
      for (const b of Object.values(v.bySkill || {})) {
        assert.ok(Array.isArray(b.sources) && b.sources.every((x) => allowed.has(x)), `${t.tokenId}@${owner}: bySkill sources`);
        assert.ok(b.count === null || isInt(b.count), `${t.tokenId}@${owner}: bySkill count`);
      }
      const mods = o.isGolden && o.module?.active ? [...o.modules.filter((m) => !m.isDefault).map((m) => m.uniEquipId), 'none'] : [];
      assert.deepEqual(Object.keys(v.byModule || {}), mods, `${t.tokenId}@${owner}: byModule keys`);
      for (const b of Object.values(v.byModule || {})) assert.ok(b.stats && b.trait && Array.isArray(b.talents), `${t.tokenId}@${owner}: byModule shape`);
    }
  }
  const w = tokens.token_10030_mlyss_wtrman.variants.chess_char_6_11_b;
  assert.equal(w.skill.skillId, 'sktok_mlyss_wtrman_3');                         // default S3
  assert.equal(w.bySkill[0].skill.skillId, 'sktok_mlyss_wtrman_1');              // 流形 follows the owner's skill slot
  assert.equal(w.byModule.none.talents[0].bb.scale, 0.9);                        // no module: 90% copy
  assert.ok(!w.byModule.none.talents.some((x) => x.bb.damage_scale !== undefined));
  assert.deepEqual(tokens.token_10022_kazema_shadow.variants.chess_char_2_11_a.bySkill[0].sources, [], '风丸 S1 makes no 纸偶');
  assert.deepEqual(tokens.token_10057_svash2_eagle1.variants.chess_char_5_14_a.bySkill[0].sources, ['talent', 'skill', 'display'], '凛御银灰 S1: talent eagle = eagle1');
});

test('enemies: rangeRadius contract (MELEE ⇒ 0) and undefined-field defaults', () => {
  for (const e of Object.values(enemies)) {
    const s = e.stats;
    assert.ok(s.rangeRadius >= 0, `${e.key}: rangeRadius ${s.rangeRadius}`);
    if (e.applyWay === 'MELEE') assert.equal(s.rangeRadius, 0, `${e.key}: MELEE enemy must not attack at range`);
    assert.ok(isFiniteNum(s.rawRangeRadius), `${e.key}: rawRangeRadius`);
    if (e.applyWay !== 'MELEE') assert.equal(s.rangeRadius, Math.max(0, s.rawRangeRadius), `${e.key}: rangeRadius`);
    assert.ok(s.maxHp > 0 && s.bat > 0 && s.moveSpeed >= 0 && s.lpr >= 0, `${e.key}: core stats`);
  }
  // Only three skill-driven leaders have an official (defined) attack speed of 0.
  const zeroAspd = Object.values(enemies).filter((e) => e.stats.aspd === 0).map((e) => e.key).sort();
  // act3 追加了 enemy_9038_achest（宝箱，官方攻击速度为 0 —— 它不攻击）
  assert.deepEqual(zeroAspd, ['enemy_9017_achunt', 'enemy_9017_achunt_2', 'enemy_9021_acduml', 'enemy_9021_acduml_2', 'enemy_9022_acdumm', 'enemy_9038_achest']);
  assert.equal(enemies.enemy_1045_hammer.stats.rangeRadius, 0);         // 粉碎攻坚手: MELEE, official 2.5
  assert.equal(enemies.enemy_1045_hammer.stats.rawRangeRadius, 2.5);
  assert.equal(enemies.enemy_1305_mhslim.stats.rangeRadius, 1.8);       // 灼热源石虫: RANGED keeps its radius
  assert.equal(enemies.enemy_2016_csphtm.stats.aspd, 100);              // 卢西恩: undefined attackSpeed → 100
  assert.equal(enemies.enemy_1269_nhfly.stats.bat, 1);                  // 枯朽之种: undefined bat → 1
  assert.equal(enemies.enemy_1229_darmy.stats.lpr, 1);                  // 萨卡兹王庭军战士: undefined lpr → 1
  assert.equal(enemies.enemy_10067_ftsjc.stats.atk, 400);               // 灼藤: season override ATK 400
  for (const w of Object.values(waves)) {
    for (const [k, o] of Object.entries(w.overrides)) {
      if (o.stats && 'rangeRadius' in o.stats && (o.applyWay || enemies[k].applyWay) === 'MELEE') assert.equal(o.stats.rangeRadius, 0, `${w.id}: ${k}`);
    }
  }
});

test('stages: 下半 devices at match start = the non-hidden ones (act1 m02 has no crates); official helper lanes', () => {
  for (const s of Object.values(stages)) for (const d of s.devices) assert.equal(d.active, !d.hidden, `${s.id} ${d.alias}`);
  const m02 = stages.act1autochess_m02;
  for (const a of ['#001', '#002', '#003', '#004']) assert.equal(m02.devices.find((d) => d.alias === `trap_1105_accrate${a}`).active, false, `m02 crate ${a}`);
  // research 08 §3.2: upper gate of act1 m02 keeps the top road to col 3; act1 m04 stays on row 11 down to col 4
  const lane = (id, k = '12,10->9,2') => stages[id].groundPathsWithDevices[k].map((p) => p.join(',')).join(' ');
  assert.equal(lane('act1autochess_m02'), '12,10 12,9 12,8 12,7 12,6 12,5 12,4 12,3 11,3 10,3 9,3 9,2');
  assert.equal(lane('act1autochess_m04'), '12,10 12,9 11,9 11,8 11,7 11,6 11,5 11,4 10,4 9,4 9,3 9,2');
  assert.equal(lane('act2autochess_m02'), '12,10 12,9 12,8 12,7 11,7 10,7 9,7 9,6 9,5 9,4 9,3 9,2', 'crates on col 9: col 7 (mire)');
  assert.equal(lane('act2autochess_m02', '9,10->9,2'), '9,10 9,9 9,8 9,7 9,6 9,5 9,4 9,3 9,2');
});

test('stages: device rangeTiles are the direction-rotated range, inside the grid', () => {
  for (const s of Object.values(stages)) {
    for (const d of s.devices) {
      if (!d.rangeGrid) { assert.equal(d.rangeTiles ?? null, null, `${s.id} ${d.alias}`); continue; }
      assert.ok(Array.isArray(d.rangeTiles) && d.rangeTiles.length <= d.rangeGrid.length, `${s.id} ${d.alias}: rangeTiles`);
      for (const [r, c] of d.rangeTiles) assert.ok(r >= 0 && r < 19 && c >= 0 && c < 21, `${s.id} ${d.alias}: (${r},${c})`);
      assert.ok(d.rangeTiles.some(([r, c]) => r === d.pos[0] && c === d.pos[1]) || !d.rangeGrid.some(([a, b]) => a === 0 && b === 0), `${s.id} ${d.alias}: own tile`);
    }
  }
  // A blower on the row-13 separator facing DOWN blows into rows 12..10 of its column.
  const blower = stages.act2autochess_m01.devices.find((d) => d.key === 'trap_013_blower' && d.pos[0] === 13 && d.pos[1] === 5);
  assert.deepEqual(blower.rangeTiles, [[13, 5], [12, 5], [11, 5], [10, 5]]);
});

test('stages: player-facing names are clean Chinese "战场#NN…" labels (no research annotations)', () => {
  // Regression: research 05 named act1 m01 '战场#01 (upper half #01)'; the English note reached the
  // briefing BATTLEFIELD row. Names come from research only, so the build must strip such notes.
  for (const s of Object.values(stages)) {
    if (s.kind === 'unite') continue; // the escaped levels' two maps: the remake's own label, checked in the test below
    assert.match(s.name, /^战场#\d{2}(?:\((?:上半|下半)\))?(?: \S.*)?$/, `${s.id}: name ${JSON.stringify(s.name)}`);
    assert.doesNotMatch(s.name, /[A-Za-z]/, `${s.id}: Latin text in name ${JSON.stringify(s.name)}`);
    assert.equal(s.name, s.name.trim().replace(/\s+/g, ' '), `${s.id}: stray whitespace in name`);
  }
  assert.equal(stages.act1autochess_m01.name, '战场#01');
  assert.equal(stages.act2autochess_m01.name, '战场#05(下半) 源石流发生装置');
});

test('stages: the escaped levels\' maps — one per helper count, never a match stage (and since 0.2.1 never the 联防 field)', () => {
  // act2autochess constData escapedBattleTemplateMapSinglePlayer / MultiPlayer → config.unite.templates { 1, 2 }. 0.2.0
  // fought the 联防 battle on these maps (GitHub #41); 联防 plays on the round's battlefield again (the owner's decision of
  // 2026-10-07, test/match/feedback5-unite-map.test.js) and the records stay as the official level data
  assert.deepEqual(config.unite.templates, { 1: 'act1autochess_escaped_single', 2: 'act1autochess_escaped_multi' });
  for (const [n, id] of Object.entries(config.unite.templates)) {
    const s = stages[id];
    assert.ok(s, id);
    assert.equal(s.kind, 'unite');
    assert.equal(s.helpers, Number(n));
    assert.equal(s.active, false);
    assert.equal(s.weight, 0);
    assert.deepEqual(s.modes, []);
    assert.ok(!Object.values(config.modes).some((m) => m.stages.includes(id)), `${id} in no mode's stage list`);
    assert.equal(s.name, `联防阵地（${n}名玩家）`);
    assert.deepEqual(s.devices, [], 'no crates, platforms or other devices');
    assert.deepEqual(s.special, {}, 'no water, mire, smog or infection');
    // the official level map (level_act1autochess_escaped_*.json): two road halves joined at col 10
    assert.deepEqual(s.rows.slice(9, 13), ['##ErrrrrrrSrrrrrrrS##', '###rrrrrrr#rrrrrrr###', '###rrrrrrr#rrrrrrr###', '###rrrrrrrSrrrrrrrS##']);
    for (let r = 9; r <= 12; r++) for (const c of [19, 20]) assert.equal(s.tiles[s.rows[r][c]].groundPassable, false, `${id} (${r},${c}) is no ground`);
    assert.ok(s.groundPaths['9,10->9,2'] && s.groundPaths['9,18->9,2'], 'walkable from both gates');
  }
  // the two maps are tile for tile the same: they differ in their routes (data/waves.json — 1 helper enters at col 10,
  // 2 helpers at col 18 through the checkpoint (9,10)), which the 联防 field follows on the round's stage (its gates
  // (9,10) / (12,10) and (9,18) / (12,18))
  assert.deepEqual(stages.act1autochess_escaped_single.rows, stages.act1autochess_escaped_multi.rows);
  assert.deepEqual(waves.act1autochess_escaped_single.routes.map((r) => r.start), [[9, 10], [9, 10], [12, 10], [9, 10], [9, 10], [9, 10], [9, 10], [9, 10]]);
  assert.deepEqual(waves.act1autochess_escaped_multi.routes.map((r) => r.start), [[9, 18], [9, 18], [12, 18], [9, 18], [9, 18], [9, 18], [9, 18], [9, 18]]);
  assert.deepEqual(waves.act1autochess_escaped_multi.routes[3].checkpoints, [[9, 10]]);
});

test('official spot checks (hard-coded values from the zh_CN client data)', () => {
  // at full potential (the owner's decision of 2026-10-07): the client's numbers plus each operator's potential steps
  const st = (id) => { const s = chess[id].stats; return [s.maxHp, s.atk, s.def, s.res, s.blockCnt, s.cost]; };
  assert.deepEqual(st('chess_char_6_11_b'), [1893, 517, 141, 0, 1, 13]);      // 缪尔赛思 精锐 (E2 60 + module Lv3): 492 + 25 ATK, 15 − 2 cost
  assert.deepEqual(st('chess_char_6_17_b'), [3593, 1143, 279, 0, 1, 17]);     // 耀骑士临光 精锐: 1108 + 35, 19 − 2
  assert.deepEqual(st('chess_char_3_08_a'), [1594, 629, 170, 15, 1, 22]);     // 薄绿 (E2 1): 25 − 3
  assert.deepEqual(st('chess_char_2_11_a'), [1816, 574, 254, 0, 2, 13]);      // 风丸 (E1 60): 547 + 27, 15 − 2
  assert.deepEqual(st('chess_char_4_07_b'), [2383, 629, 359, 0, 1, 11]);      // 风笛 精锐: 604 + 25, 13 − 2
  assert.equal(chess.chess_char_6_11_b.module.level, 3);
  assert.deepEqual([chess.chess_char_4_07_b.skill.skillId, chess.chess_char_4_07_b.skill.level, chess.chess_char_4_07_b.skill.spCost], ['skchr_bpipe_2', 7, 5]);
  const es = (k) => { const s = enemies[k].stats; return [s.maxHp, s.atk, s.def, s.res]; };
  assert.deepEqual(es('enemy_1422_lrsldr'), [4700, 300, 100, 40]);           // 萨卡兹枯朽前锋 (template N)
  assert.deepEqual(es('enemy_1427_lrnazg'), [15000, 900, 500, 50]);          // “灵幛” (template E)
  assert.deepEqual(es('enemy_1045_hammer'), [10000, 1000, 1000, 0]);         // 粉碎攻坚手
  assert.deepEqual(bosses.boss_1.bloodPoint, { FUNNY: 247500, NORMAL: 675000, HARD: 1800000, ABYSS: 3600000 });
  assert.deepEqual(bosses.boss_10.bloodPoint, { FUNNY: 825000, NORMAL: 1012500, HARD: 3800000, ABYSS: 7600000 });
  assert.deepEqual([items.chess_item_1_01_e_a.name, items.chess_item_1_01_e_a.price, items.chess_item_1_01_e_a.params.atk], ['维式重锤', 1, 0.15]);
  // act3 替换了这两行的数值（sarkazb 歌利亚 45 → 40；lisa 铃兰 仍是 20）
  // act3 替换了这两行的数值（sarkazb 歌利亚 45 → 40；lisa 铃兰 仍是 20）
  assert.deepEqual([bands.band_sarkazb.totalHp, bands.band_lisa.totalHp], [40, 20]);
  assert.deepEqual(config.modes.mode_multi_abyss.rounds['15'].prepTime, 215);
  assert.equal(config.modes.mode_multi_abyss.enemyScale['6'].hp, 2.239488);   // 1.2^4 × 1.08
});

test('a module trait part that only adds a display line writes that line only (GitHub #400): 圣约送葬人 REA-Y heals 50 per enemy hit, its line ASPD +12', () => {
  // official battle_equip_table uniequip_003_excu2: a DISPLAY part whose blackboard `value` 12 belongs to its own
  // 「攻击速度+{value}」; the class trait's 「回复自身{value}生命」 stays the base 50 (REA-X's TRAIT_DATA_ONLY part rewrites it: 60)
  const g = chess.chess_char_5_01_b;
  const y = g.modules.find((m) => m.uniEquipId === 'uniequip_003_excu2').traitOverride;
  assert.equal(y.desc, g.traitBase.desc, 'the class trait as without a module');
  assert.match(y.desc, /每攻击到一个敌人回复自身50生命/);
  assert.match(y.descRaw, /回复自身<@ba\.kw>50<\/>生命/);
  assert.equal(y.moduleDesc, '攻击范围内存在2名及以上敌人时攻击速度+12');
  assert.match(g.modules.find((m) => m.uniEquipId === 'uniequip_002_excu2').traitOverride.desc, /回复自身60生命/, 'REA-X');
  // no other module record carries a trait line that differs from its owner's class trait only in a number its own
  // display line uses (the class of this bug)
  const forms = [...Object.values(chess), ...Object.values(D.backups.units || {}).flatMap((u) => Object.values(u.forms || {}))];
  for (const f of forms) {
    for (const m of f.modules || []) {
      const o = m.traitOverride;
      if (!o?.moduleDesc || !f.traitBase?.desc || o.desc === f.traitBase.desc) continue;
      const nums = (t) => String(t).match(/\d+(?:\.\d+)?/g) || [];
      const sameWords = o.desc.replace(/\d+(?:\.\d+)?/g, '#') === f.traitBase.desc.replace(/\d+(?:\.\d+)?/g, '#');
      if (!sameWords) continue;
      const moved = nums(o.desc).filter((n, i) => n !== nums(f.traitBase.desc)[i]);
      assert.ok(!moved.every((n) => nums(o.moduleDesc).includes(n)), `${f.chessId || f.charId} ${m.uniEquipId}: ${o.desc} / ${o.moduleDesc}`);
    }
  }
});

/** Read an official cache file (only called when HAS_CACHE). */
const raw = (rel) => JSON.parse(readFileSync(join(CACHE, rel), 'utf8'));

test('independent re-derivation of every chess and enemy stat from the raw official tables', { skip: !HAS_CACHE && 'no .cache/gamedata' }, () => {
  const act = raw('excel/activity_table.json').activity.AUTOCHESS_SEASON.act2autochess;
  const CT = raw('excel/character_table.json'), BE = raw('excel/battle_equip_table.json'), ST = raw('excel/skill_table.json');
  const PH = { PHASE_0: 0, PHASE_1: 1, PHASE_2: 2 };
  let n = 0;
  for (const [id, cd] of Object.entries(act.charChessDataDict)) {
    const c = chess[id];
    if (!c || c.isDiy) continue;
    const shop = act.charShopChessDatas[act.chessNormalIdLookupDict[id] || id];
    const P = CT[shop.charId].phases[PH[cd.status.evolvePhase]];
    const k0 = P.attributesKeyFrames[0], k1 = P.attributesKeyFrames[P.attributesKeyFrames.length - 1];
    const t = (cd.status.charLevel - k0.level) / (k1.level - k0.level || 1);
    const f = (key) => k0.data[key] + (k1.data[key] - k0.data[key]) * t;
    const exp = { maxHp: f('maxHp'), atk: f('atk'), def: f('def'), res: f('magicResistance'), aspd: f('attackSpeed'), blockCnt: f('blockCnt'), cost: f('cost'), respawnTime: f('respawnTime') };
    const map = { max_hp: 'maxHp', atk: 'atk', def: 'def', magic_resistance: 'res', attack_speed: 'aspd', block_cnt: 'blockCnt', cost: 'cost', respawn_time: 'respawnTime' };
    // full potential (the owner's decision of 2026-10-07): every potentialRanks attribute step (all ADDITION)
    const POT = { MAX_HP: 'maxHp', ATK: 'atk', DEF: 'def', MAGIC_RESISTANCE: 'res', ATTACK_SPEED: 'aspd', COST: 'cost', RESPAWN_TIME: 'respawnTime' };
    for (const r of CT[shop.charId].potentialRanks || []) for (const m of r.buff?.attributes?.attributeModifiers || []) exp[POT[m.attributeType]] += m.value;
    if (cd.status.equipLevel > 0 && shop.defaultUniEquipId) {
      const mp = BE[shop.defaultUniEquipId]?.phases.find((p) => p.equipLevel === cd.status.equipLevel);
      for (const b of mp?.attributeBlackboard || []) if (map[b.key]) exp[map[b.key]] += b.value;
    }
    for (const [key, v] of Object.entries(exp)) assert.ok(Math.abs(v - c.stats[key]) <= 0.5 + 1e-9, `${id} ${c.name}: ${key} ${c.stats[key]} vs official ${v}`);
    const lv = ST[CT[shop.charId].skills[shop.defaultSkillIndex].skillId].levels[cd.status.skillLevel - 1];
    for (const e of lv.blackboard) if (!(e.valueStr && e.value === 0)) assert.ok(Math.abs(c.skill.bb[e.key] - e.value) < 1e-6, `${id}: skill bb ${e.key}`);
    assert.deepEqual([c.skill.spCost, c.skill.initSp, c.skill.duration], [lv.spData.spCost, lv.spData.initSp, lv.duration], `${id}: skill sp`);
    // every selectable skill (DESIGN §16) at the chess skill level
    const ph = PH[cd.status.evolvePhase];
    const unlockedIdx = CT[shop.charId].skills.map((s, i) => [s, i]).filter(([s, i]) => s.skillId && (i === shop.defaultSkillIndex || PH[s.unlockCond?.phase ?? 'PHASE_0'] <= ph)).map(([, i]) => i);
    assert.deepEqual(c.skills.map((s) => s.index), unlockedIdx, `${id}: unlocked skills`);
    for (const s of c.skills) {
      const sl = ST[CT[shop.charId].skills[s.index].skillId].levels[cd.status.skillLevel - 1];
      for (const e of sl.blackboard) if (!(e.valueStr && e.value === 0)) assert.ok(Math.abs(s.bb[e.key] - e.value) < 1e-6, `${id} S${s.index + 1}: bb ${e.key}`);
      assert.deepEqual([s.spCost, s.initSp, s.duration, s.name], [sl.spData.spCost, sl.spData.initSp, sl.duration, sl.name], `${id} S${s.index + 1}: sp`);
    }
    for (const m of c.modules || []) {
      // 合成模组（tools/custom-modules.mjs 注入、官方表里还没有的那几张 —— 号角特限证章 uniequip_004_horn ISW-A）
      // 不在原始 battle_equip_table 里，无从重算；它们的面板由 tools/custom-modules.mjs 的常量给出，
      // 生成结果由 test/content/custom-modules.test.js 断言。
      if (!BE[m.uniEquipId]) continue;
      const mp = BE[m.uniEquipId].phases.find((p) => p.equipLevel === cd.status.equipLevel);
      const exp = {};
      for (const b of mp.attributeBlackboard) exp[map[b.key] ?? b.key] = (exp[map[b.key] ?? b.key] || 0) + b.value;
      for (const [k, v] of Object.entries(exp)) {
        const f = { respawn_time: 'respawnTime', base_attack_time: 'bat', max_deploy_count: 'deployLimit', max_deck_stack_cnt: 'deckStack' }[k] ?? k;
        assert.ok(Math.abs(m.attr[f] - v) < 1e-6, `${id} ${m.uniEquipId}: attr ${k} ${m.attr[f]} vs official ${v}`);
      }
    }
    n++;
  }
  assert.equal(n, 258);

  const db = new Map(raw('levels/enemydata/enemy_database.json').enemies.map((e) => [e.Key, e.Value]));
  const ov = new Map((raw('levels/activities/act1autochess/level_autochess_enemy_data.json').enemyDbRefs || [])
    .filter((r) => r.overwrittenData).map((r) => [r.id, r.overwrittenData]));
  // the 鸭爵 strategy's swapped-in enemies cost 1 LP at the protection point (PRTS 卫戍协议：盟约 下半/PRTS盟约记录 鸭爵 备注
  // "但进入保护目标点将减少1点目标生命值"; the database's lifePointReduce 0 is the roguelike rule)
  const swapped = new Set(Object.values(act.effectBuffInfoDataDict).flat().filter((b) => b.key === 'round_start_all_player_change_enemy_2')
    .flatMap((b) => b.blackboard.filter((kv) => kv.key === 'enemylist').flatMap((kv) => kv.valueStr.split(','))));
  assert.equal(swapped.size, 4);
  // fork 自制领袖（docs/research/15-extra-bosses.json `bosses[].stats`，业主 2026-11-11）：官方 enemy_database 里没有
  // 它们的面板行（梅菲斯特在库里是 28 000，这里是自制行），数值由那份研究表给出 ⇒ 逐条钉死、和官方重推值分开比。
  /** act3 追加、act2 的 enemy_database 里没有行的 18 个敌人（召唤物与特殊单位）—— 面板只能来自 act3 官方表。 */
  const ACT3_NO_DB_ROW = new Set([
    'enemy_9024_acsgnt', 'enemy_9025_aclts', 'enemy_9026_acltm', 'enemy_9027_acfnca', 'enemy_9028_acfncb',
    'enemy_9029_acfnc', 'enemy_9029_acfnc_2', 'enemy_9030_acpara', 'enemy_9031_acrefd', 'enemy_9034_acblk',
    'enemy_9035_acspider', 'enemy_9035_acspider_2', 'enemy_9036_acweb', 'enemy_9037_aceel', 'enemy_9037_aceel_2',
    'enemy_9038_achest', 'enemy_9039_acrefm', 'enemy_9040_accrit',
  ]);
  const FORK_BOSS_STATS = new Map([
    ['enemy_1515_bsnake', { maxHp: 240000, atk: 600, def: 1000, res: 50 }],    // boss_11 “不死的黑蛇”
    ['enemy_1507_mephi', { maxHp: 200000, atk: 1000, def: 800, res: 60 }],     // boss_12 梅菲斯特
    ['enemy_2018_csdoll', { maxHp: 300000, atk: 800, def: 700, res: 60 }],     // boss_13 伤心的大锁
    ['enemy_1528_manfri', { maxHp: 40000, atk: 1000, def: 600, res: 40 }],     // boss_14 曼弗雷德
  ]);
  for (const key of FORK_BOSS_STATS.keys()) assert.ok(enemies[key], `${key}: a fork leader of docs/research/15-extra-bosses.json`);
  // act3 的**赛季覆盖**（tools/merge-act3.mjs 从 r3 的 data/regimen/enemies.json 取的新行）：这 5 行在 act2 的
  // enemy_database 里也有，但 act3 赛季把它们的攻击力 / 生命改了（官方 act3 表的 seasonOverride）。它们不是 fork 自制，
  // 是与 FORK_BOSS_STATS 同一种「本树的值来自 act3 官方表、不能拿 act2 的库行重推」⇒ 用同一张例外表逐条钉死。
  const ACT3_SEASON_STATS = new Map([
    ['enemy_1226_dklord', { maxHp: 14000, atk: 800 }],      // 萨卡兹子裔集恨者
    ['enemy_1226_dklord_2', { maxHp: 20000, atk: 950 }],    // 萨卡兹子裔集怒者
    ['enemy_1362_dfat', { maxHp: 25000, atk: 900 }],        // 萨卡兹子裔责罚者
    ['enemy_1362_dfat_2', { maxHp: 35000, atk: 1100 }],     // 萨卡兹子裔惩戒者
    ['enemy_10163_mnctur_2', { maxHp: 28000, atk: 1200 }],  // 神勇的帕拉杜利斯
  ]);
  for (const [key, want] of ACT3_SEASON_STATS) {
    assert.ok(enemies[key], `${key}: an act3 season row of tools/merge-act3.mjs`);
    for (const [f, v] of Object.entries(want)) assert.equal(enemies[key].stats[f], v, `${key}: act3 season ${f}`);
  }
  for (const e of Object.values(enemies)) {
    // 【莱塔尼亚】盟约召唤物（tools/act3-bonds.mjs 的 ACT3_BOND_ENEMIES，enemy_9025_aclts / enemy_9026_acltm）：
    // 客户端的 enemy_database 里没有这两行（本树 dump 早于 act3），面板由模块常量给出、没有官方原始行可重算。
    if (ACT3_BOND_ENEMY_KEYS.includes(e.key)) continue;
    // 木桩 enemy_9901_dummy（docs/research/17-dummy-round.json，业主 2026-10-29 的第 16 回合训练桩）：本仓库独有的行，
    // 官方 enemy_database 里没有它 ⇒ 面板由 tools/build-data.mjs 的 dummy 记录给出，无从重推。
    if (e.key === 'enemy_9901_dummy') continue;
    // act3 新的一批 `enemy_90xx_ac*`（tools/merge-act3.mjs 从 r3 的 data/regimen/enemies.json 追加的 18 行：
    // 召唤物 / 特殊单位，客户端 act2 的 enemy_database 里没有它们）⇒ 面板来自 act3 官方表，没有 act2 行可重推。
    // 名单 = 「本树有、act2 enemy_database 没有」的那 18 个，逐条列出来而不是一个前缀通配，
    // 这样将来真的忘了一行会红，而不是被 `^(90[0-9]{2})` 整片吞掉。
    if (ACT3_NO_DB_ROW.has(e.key)) continue;
    const rows = db.get(e.key);
    assert.ok(rows, `${e.key}: no official enemy_database row — a fork-only row needs its own skip above`);
    const base = rows.find((l) => l.level === 0).enemyData;
    const o = ov.get(e.key);
    // Season override if defined, else the base value if defined, else the documented default.
    const pick = (get, dflt) => {
      const x = o && get(o);
      if (x && x.m_defined) return x.m_value;
      const b = get(base);
      return b && b.m_defined ? b.m_value : dflt;
    };
    const exp = {
      maxHp: pick((x) => x.attributes?.maxHp, 0), atk: pick((x) => x.attributes?.atk, 0), def: pick((x) => x.attributes?.def, 0),
      res: pick((x) => x.attributes?.magicResistance, 0), moveSpeed: pick((x) => x.attributes?.moveSpeed, 1),
      bat: pick((x) => x.attributes?.baseAttackTime, 1), aspd: pick((x) => x.attributes?.attackSpeed, 100),
      lpr: swapped.has(e.key) ? 1 : pick((x) => x.lifePointReduce, 1), massLevel: pick((x) => x.attributes?.massLevel, 0),
      motion: pick((x) => x.motion, 'WALK'),
    };
    const fork = FORK_BOSS_STATS.get(e.key) || ACT3_SEASON_STATS.get(e.key) || null;
    for (const [key, v] of Object.entries(exp)) {
      const fromResearch = !!fork && Object.hasOwn(fork, key);
      const want = fromResearch ? fork[key] : v;
      const got = e.stats[key];
      assert.ok(typeof want === 'number' ? Math.abs(want - got) < 1e-6 : want === got,
        `${e.key} ${e.name}: ${key} ${got} vs ${fromResearch ? 'research 15-extra-bosses' : 'official'} ${want}`);
    }
    // official attribute power (RandomEnemyGenerater._GetEnemyAttrPower): DATABASE stats (no season override), float32
    const at = base.attributes;
    const f = Math.fround;
    const P = f(f(f(f(at.atk.m_value * 5) + f(at.maxHp.m_value)) + f(at.def.m_value * 3)) + f(3 * at.magicResistance.m_value));
    assert.equal(e.attrPower, P, `${e.key} ${e.name}: attrPower`);
  }
  // 灼藤 / 元核孽生者 count with their database ATK, not the season override 400 (research 08 §2.3)
  for (const k of ['enemy_10067_ftsjc', 'enemy_1439_dslntf']) {
    const e = enemies[k];
    assert.equal(e.stats.atk, 400, `${k}: spawned with the season ATK`);
    assert.notEqual(e.attrPower, e.stats.maxHp + 5 * e.stats.atk + 3 * e.stats.def + 3 * e.stats.res, `${k}: power from the database ATK`);
  }
});

test('offline rebuild reproduces data/ byte-for-byte (data/ is not stale)', { skip: (!HAS_CACHE && 'no .cache/gamedata') || (process.env.DATA_DIR && 'DATA_DIR set') }, (t) => {
  const out = mkdtempSync(join(tmpdir(), 'sp-data-'));
  try {
    const r = spawnSync(process.execPath, [join(ROOT, 'tools', 'build-data.mjs'), '--offline', '--quiet', '--out', out, '--report', join(out, 'report.json')], { encoding: 'utf8', timeout: 120_000 });
    // act3 的敌人 / 地图 / 首领是**增量**合并（tools/merge-act3.mjs：本树 build-data 以 act2 表为唯一输入，
    // 重建会把 act3 的 10 张图与 91 条敌人冲掉）⇒ 「data/ 是否过期」必须把这一步也算进去，否则每次重建都会红。
    const m = spawnSync(process.execPath, [join(ROOT, 'tools', 'merge-act3.mjs'), '--out', out], { encoding: 'utf8', timeout: 120_000 });
    assert.equal(m.status, 0, `merge-act3 failed: ${m.stderr}`);
    if (r.status !== 0 && /missing cached file/.test(r.stderr)) { t.skip('partial .cache/gamedata (run node tools/build-data.mjs once online)'); return; }
    assert.equal(r.status, 0, `build failed: ${r.stderr}`);
    for (const f of FILES) {
      assert.ok(readFileSync(join(out, `${f}.json`)).equals(readFileSync(join(DATA, `${f}.json`))), `data/${f}.json is stale — run: node tools/build-data.mjs`);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('build CLI rejects unknown options and missing values without writing anything', () => {
  for (const args of [['--bogus'], ['--out'], ['--out', '--offline'], ['--refresh', '--offline']]) {
    const r = spawnSync(process.execPath, [join(ROOT, 'tools', 'build-data.mjs'), ...args], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(r.status, 2, `${args.join(' ')}: exit ${r.status}`);
    assert.match(r.stderr, /usage:/);
  }
});