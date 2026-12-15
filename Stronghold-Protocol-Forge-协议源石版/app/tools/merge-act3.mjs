#!/usr/bin/env node
// tools/merge-act3.mjs — 把 act3（规程 V3_1）的新敌人、新地图、新首领、新波次、新敌人类型**增量**合并进 data/。
//
// 为什么是增量而不是重跑 build-data：build-data 以本季官方表为唯一输入，重跑会把效果 / 棋子 / 策略 / 敌人条目
// 全部换成当季的对应物，连带 golden、插件边界、工坊包兼容一起位移。而这里要的是「加入新地图和新敌人」——
// 旧的内容全部保留，新的追加进去。
//
//   * 输入：r3 的 data/regimen/*.json（act3 官方表生成好的成品，字段与 data/ 同构）
//   * 输出：就地补进 {enemies,stages,bosses,waves,factions,config,assets}.json
//   * 幂等：已有的 key 一律不覆盖（旧值优先）；act3 的十张图会**重刷**内容（几何归一化只做一次，重跑必须一致）
//
// 两个调用方式：
//   node tools/merge-act3.mjs [--dry-run] [--src <dir>] [--out <dir>]
//   import { mergeAct3 } from './merge-act3.mjs';  mergeAct3({ out, quiet })
// build-data 在写盘之后调用它（否则下一次 build 会把合并结果抹掉）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_SRC = 'C:/Users/hhyyl/Downloads/01_游戏项目/Stronghold-Protocol-regimen-code-20261111-r3/data/regimen';

/** act3 十张图的玩家可见名（官方 stageDatasDict 没有本地化名，name 就是 id）。 */
/**
 * 不搬的 act3 地图。
 *
 * 业主 2026-11-12：「456711删除……他们只是老地图的重构」—— act3 的 m04 活性源石 / m05 涨潮 / m06 沙尘 /
 * m09 树丛 / m10 沼泽 / m11 格栅 与本作已有的旧图是**同一个战场**（机制名一一对应：旧 m04 活性源石、
 * act1 m05 涨潮、act1 m06 沙尘、act1 m07 树丛、act2 m02 沼泽、act2 m03 格栅），几何相似度 70–78%，
 * 只是当季重做了一遍。留着它们会让图池里出现两张"看起来一样"的战场。
 *
 * 只排除**地图记录**：act3 的波次模板与首领仍然依赖 act3autochess_h07_* / h08_*（七个新首领的每个模板都在
 * 这些波次里），删掉它们会让首领关开不出来。所以 stage 删、wave 留，配置里那些 stage id 也随之剔除。
 *
 * 业主 2026-11-14：「删除123」—— 再追加 m01 起点 / m02 荒原 / m03 峡口：这三张只有道路和围栏，
 * 与前两赛季的老图看不出区别。**保留 m12 深水**（唯一带加速地板的图）。
 */
const SKIP_STAGES = Object.freeze(new Set([
  'act3autochess_m01', 'act3autochess_m02', 'act3autochess_m03',
  'act3autochess_m04', 'act3autochess_m05', 'act3autochess_m06',
  'act3autochess_m09', 'act3autochess_m10', 'act3autochess_m11',
]));

const ACT3_STAGE_NAMES = Object.freeze({
  act3autochess_m01: '战场#01 规程·起点',
  act3autochess_m02: '战场#02 规程·荒原',
  act3autochess_m03: '战场#03 规程·峡口',
  act3autochess_m04: '战场#04 规程·活性源石',
  act3autochess_m05: '战场#05 规程·涨潮',
  act3autochess_m06: '战场#06 规程·沙尘',
  act3autochess_m09: '战场#09 规程·树丛',
  act3autochess_m10: '战场#10 规程·沼泽',
  act3autochess_m11: '战场#11 规程·格栅',
  act3autochess_m12: '战场#12 规程·深水',
});

/** r3 的模式名 → 本作的模式名（r3 的单人 R1..R20 本作没有，按强度落到四档）。 */
const MODE_MAP = Object.freeze({
  mode_multi_funny: 'mode_multi_funny', mode_multi_normal: 'mode_multi_normal',
  mode_multi_hard: 'mode_multi_hard', mode_multi_abyss: 'mode_multi_abyss',
  mode_single_funny: 'mode_single_funny', mode_single_normal: 'mode_single_normal',
  mode_single_hard: 'mode_single_hard', mode_single_abyss: 'mode_single_abyss',
  mode_single_1: 'mode_single_funny', mode_single_2: 'mode_single_funny',
  mode_single_3: 'mode_single_normal', mode_single_4: 'mode_single_normal',
  mode_single_5: 'mode_single_normal', mode_single_6: 'mode_single_normal',
  mode_single_7: 'mode_single_hard', mode_single_8: 'mode_single_hard',
  mode_single_9: 'mode_single_hard', mode_single_10: 'mode_single_hard',
  mode_single_11: 'mode_single_abyss', mode_single_12: 'mode_single_abyss',
  mode_single_13: 'mode_single_abyss', mode_single_14: 'mode_single_abyss',
  mode_single_15: 'mode_single_abyss', mode_single_16: 'mode_single_abyss',
  mode_single_17: 'mode_single_abyss', mode_single_18: 'mode_single_abyss',
  mode_single_19: 'mode_single_abyss', mode_single_20: 'mode_single_abyss',
});

/** 两个新类型图标（解包 ui/decoded/06070_[uc]autochessouter/sprites/）。 */
const TYPE_ICONS = Object.freeze({
  'enemyTypeIcon/critic_icon': '/assets/ui/enemyTypeIcon/critic_icon.png',
  'enemyTypeIcon/reborn_icon': '/assets/ui/enemyTypeIcon/reborn_icon.png',
});

/**
 * 增量合并 act3 数据。
 * @param {{ out?: string, src?: string, dryRun?: boolean, quiet?: boolean }} [opts]
 * @returns {{ added: number, refreshed: number, skipped: object, detail: string, report: object }}
 */
export function mergeAct3(opts = {}) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const DRY = opts.dryRun === true;
  const SRC = opts.src || DEFAULT_SRC;
  const OUT = path.resolve(opts.out || path.join(ROOT, 'data'));
  const log = opts.quiet ? () => {} : (m) => console.log(m);

  const readSrc = (name) => JSON.parse(fs.readFileSync(path.join(SRC, name + '.json'), 'utf8'));
  const readOut = (name) => JSON.parse(fs.readFileSync(path.join(OUT, name + '.json'), 'utf8'));

  const added = { enemies: [], stages: [], bosses: [], waves: [], factionEntries: [], factionTypes: [] };
  const skipped = { enemies: 0, stages: 0, bosses: 0, waves: 0 };
  const modes = {};

  /** 只补缺：已有的 key 保留旧值。 */
  const addMissing = (dst, src, label) => {
    for (const [k, v] of Object.entries(src)) {
      if (Object.hasOwn(dst, k)) { skipped[label]++; continue; }
      dst[k] = v;
      added[label].push(k);
    }
  };

  // ---- 敌人 -----------------------------------------------------------------------------------
  const enemies = readOut('enemies');
  addMissing(enemies, readSrc('enemies'), 'enemies');

  // ---- 地图：act3 的十张（重刷内容），旧赛季的一张不碰 -----------------------------------------
  const stages = readOut('stages');
  const srcStages = readSrc('stages');
  const remapModes = (list) => [...new Set((Array.isArray(list) ? list : []).map((m) => MODE_MAP[m]).filter(Boolean))].sort();
  for (const [k, v] of Object.entries(srcStages)) {
    if (SKIP_STAGES.has(k)) continue;
    const existed = Object.hasOwn(stages, k);
    const rec = { ...v };
    rec.modes = remapModes(v.modes);
    // r3 把「不可通行格」写成 Unicode 私用区字符 U+E000，本作一律用 'X'（TILE_LEGEND 的键）
    rec.rows = (Array.isArray(v.rows) ? v.rows : []).map((row) => row.replace(/\uE000/g, 'X'));
    if (rec.tiles && Object.hasOwn(rec.tiles, '\uE000')) {
      rec.tiles = { ...rec.tiles, X: rec.tiles['\uE000'] };
      delete rec.tiles['\uE000'];
    }
    // 三个 act3 专属字段不进数据：scene 走独立的场景包，battleVariants / runesByField 是 r3 的运行时分段机制
    delete rec.scene;
    delete rec.battleVariants;
    delete rec.runesByField;
    if (ACT3_STAGE_NAMES[k]) rec.name = ACT3_STAGE_NAMES[k];
    stages[k] = rec;
    if (existed) skipped.stages++; else added.stages.push(k);
  }

  // ---- 首领 -----------------------------------------------------------------------------------
  // 编号撞车：r3 的 boss_11..17 是 act3 官方的七个新首领（假想敌：械 / 茧 / 鳍 的普通与隐秘形态 + 矩兽），
  // 而本作 boss_11..14 是手加的黑蛇 / 梅菲斯特 / 大锁 / 曼弗雷德 —— **两边是不同的首领、共用同一批编号**。
  //
  // 判重合的键是 enemyKey 而不是 bossId：
  //   * 同一个敌人（boss_1..10、boss_17 的矩兽）⇒ 同一个首领，跳过；
  //   * 同一个编号但敌人不同 ⇒ 是另一个首领，给 act3 的挪到本作最大编号之后。
  const bosses = readOut('bosses');
  const srcBosses = readSrc('bosses');
  const BOSS_ALIAS = {};                                  // r3 的 bossId → 本作最终用的 bossId
  const ownByEnemy = new Map(Object.entries(bosses).map(([k, v]) => [v.enemyKey, k]));
  let nextBossNo = Math.max(0, ...Object.keys(bosses).map((k) => Number(String(k).split('_')[1]) || 0)) + 1;
  for (const [k, v] of Object.entries(srcBosses).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const sameEnemy = ownByEnemy.get(v.enemyKey);
    if (sameEnemy) { BOSS_ALIAS[k] = sameEnemy; skipped.bosses++; continue; }
    // 敌人不同 ⇒ 新首领。编号空着就用原号，被占就挪到后面。
    const alias = Object.hasOwn(bosses, k) ? `boss_${nextBossNo++}` : k;
    BOSS_ALIAS[k] = alias;
    const rec = { ...v, bossId: alias };
    // templates / bloodPointByMode 的键是模式名（r3 的 mode_single_1..20 本作没有），按 MODE_MAP 重映射
    for (const field of ['templates', 'bloodPointByMode']) {
      const src2 = rec[field];
      if (!src2 || typeof src2 !== 'object') continue;
      const out2 = {};
      for (const [m, val] of Object.entries(src2)) {
        const mine = MODE_MAP[m];
        if (mine) out2[mine] = val;
      }
      rec[field] = out2;
    }
    bosses[alias] = rec;
    ownByEnemy.set(v.enemyKey, alias);
    added.bosses.push(alias === k ? k : `${k}→${alias}`);
  }

  // ---- 波次模板 -------------------------------------------------------------------------------
  const waves = readOut('waves');
  addMissing(waves, readSrc('waves'), 'waves');

  // ---- 敌人类型：CRITIC / REBORN + 新增 entries / pool -----------------------------------------
  const factions = readOut('factions');
  const srcFactions = readSrc('factions');
  for (const [k, v] of Object.entries(srcFactions.types)) {
    if (!Object.hasOwn(factions.types, k)) { factions.types[k] = v; added.factionTypes.push(k); }
  }
  for (const [k, v] of Object.entries(srcFactions.entries)) {
    if (!Object.hasOwn(factions.entries, k)) { factions.entries[k] = v; added.factionEntries.push(k); }
  }
  // 已有类型的 pool / entries 列表跟着长（否则图鉴与占位替换都看不见新条目）
  for (const [k, v] of Object.entries(srcFactions.types)) {
    const mine = factions.types[k];
    if (!mine) continue;
    mine.entries = mine.entries || [];
    mine.pool = mine.pool || [];
    for (const e of v.entries || []) if (!mine.entries.includes(e)) mine.entries.push(e);
    for (const p of v.pool || []) if (!mine.pool.includes(p)) mine.pool.push(p);
  }
  const gen = factions.generation;
  for (const [t, c] of Object.entries(srcFactions.generation.typeSlots)) {
    if (!Object.hasOwn(gen.typeSlots, t)) gen.typeSlots[t] = c;
  }
  if (gen.specialEnemyNumSingle == null) gen.specialEnemyNumSingle = srcFactions.generation.specialEnemyNumSingle;

  // ---- 模式：新图挂进已有模式的图池，首领权重按 act3 的并进来 --------------------------------
  // 上一次运行留下的、现已列入 SKIP_STAGES 的地图要从数据里清掉（幂等：删过的再跑一次还是删）
  for (const id of SKIP_STAGES) {
    if (Object.hasOwn(stages, id)) { delete stages[id]; added.stages.push('- ' + id); }
  }
  const config = readOut('config');
  const srcConfig = readSrc('config');
  const act3StageIds = Object.keys(srcStages).sort();
  // r3 的模式表只有 mode_multi_* 与 mode_single_funny 用本作同样的名字，单人四档是 mode_single_1..20
  // ⇒ 本作的 mode_single_normal / hard / abyss 在 r3 里**没有同名的行**，以前直接 continue 掉了，
  // 于是单人模式一张 act3 地图都拿不到、新首领权重也一条没并进来（业主 2026-11-12「怎么刷不到新地图和新boss」）。
  // 这里按 MODE_MAP 反查：本作模式 ← r3 里映射到它的那批 mode_single_N（取并集，权重取最大）。
  const r3ModesFor = (modeId) => {
    const same = srcConfig.modes[modeId] ? [modeId] : [];
    const mapped = Object.keys(srcConfig.modes).filter((m) => MODE_MAP[m] === modeId);
    if (same.length) return same.map((m) => srcConfig.modes[m]);
    return mapped.sort().map((m) => srcConfig.modes[m]);
  };
  for (const [modeId, mode] of Object.entries(config.modes)) {
    // 已被 SKIP_STAGES 排除的 act3 图（老图重构版）先从图池里清掉 —— 幂等，删过的再跑一次还是删
    if (Array.isArray(mode.stages)) mode.stages = mode.stages.filter((s) => !SKIP_STAGES.has(s));
    const srcMods = r3ModesFor(modeId);
    const srcMode = srcMods[0];
    if (!srcMode) continue;
    const mine = Array.isArray(mode.stages) ? mode.stages : [];
    const add = [];
    for (const sm of srcMods) {
      for (const st of (Array.isArray(sm.stages) ? sm.stages : [])) {
        if (act3StageIds.includes(st) && !mine.includes(st) && !add.includes(st) && !SKIP_STAGES.has(st)) add.push(st);
      }
    }
    if (add.length) { mode.stages = [...mine, ...add]; modes[modeId] = add; }
    for (const field of ['bossWeights', 'hiddenBossWeights']) {
      if (!mode[field] || typeof mode[field] !== 'object') mode[field] = {};
      for (const sm of srcMods) {
        const sw = sm[field];
        if (!sw || typeof sw !== 'object') continue;
        for (const [b, w] of Object.entries(sw)) {
          // 撞车挪号的首领，权重表里也要跟着用新号；否则权重指向一个不存在的 bossId
          const target = BOSS_ALIAS[b] || b;
          const cur = mode[field][target];
          if (cur == null || (Number.isFinite(w) && w > Number(cur))) mode[field][target] = w;
        }
      }
    }
  }

  // ---- 图标登记 -------------------------------------------------------------------------------
  const A_PATH = path.join(OUT, 'assets.json');
  let assets = null;
  try { assets = JSON.parse(fs.readFileSync(A_PATH, 'utf8')); } catch { /* 无 assets.json 时跳过 */ }
  let iconsAdded = 0;
  if (assets && assets.ui) {
    for (const [k, v] of Object.entries(TYPE_ICONS)) {
      if (!Object.hasOwn(assets.ui, k)) { assets.ui[k] = v; iconsAdded++; }
    }
  }

  let bossRehung = 0;
  // ---- 波次的 bossId 重挂 ---------------------------------------------------------------------
  // r3 的 boss_11..17 是 act3 的首领，本树 boss_11..14 已被**自制首领**（黑蛇 / 梅菲斯特 / 大锁 / 曼弗雷德）占用，
  // 所以 act3 那几条落到本作更大的编号（见上面的 BOSS_ALIAS）。但波次里的 `bossId` 是逐字抄 r3 的
  // ⇒ 演出的 act3 首领变成了自制黑蛇，出场点 / routes 全对不上（业主 2026-11-12「新boss移动路径有问题」）。
  // 这里按「波次模板 → 首领」（templates[].template === 波次 id）重挂，不信编号约定；幂等。
  {
    const byTemplate = new Map();
    for (const [bid, b] of Object.entries(bosses)) {
      for (const t of Object.values(b.templates || {})) {
        if (t && typeof t.template === 'string' && !byTemplate.has(t.template)) byTemplate.set(t.template, bid);
      }
    }
    let rehung = 0;
    for (const [wid, wv] of Object.entries(waves)) {
      if (!wv || typeof wv.bossId !== 'string') continue;
      const want = byTemplate.get(wid);
      if (!want || want === wv.bossId) continue;
      wv.bossId = want;
      rehung++;
    }
    bossRehung = rehung;
  }

  // ---- 报告 / 写盘 ----------------------------------------------------------------------------
  const report = {
    bossIdRehung: bossRehung,
    enemies: added.enemies.length, stages: added.stages.length, bosses: added.bosses.length,
    waves: added.waves.length, factionTypes: added.factionTypes, factionEntries: added.factionEntries.length,
    modes, iconsAdded, skipped,
  };
  const addedTotal = report.enemies + report.stages + report.bosses + report.waves + report.factionEntries;
  const detail = `enemies+${report.enemies} stages+${report.stages} bosses+${report.bosses} waves+${report.waves} entries+${report.factionEntries} icons+${iconsAdded}`;

  if (DRY) {
    log(JSON.stringify(report, null, 1));
    log('--dry-run：未写盘');
    return { added: 0, refreshed: 0, skipped, detail: 'dry-run', report };
  }

  const write = (name, obj) => fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(obj));
  write('enemies', enemies);
  write('stages', stages);
  write('bosses', bosses);
  write('waves', waves);
  write('factions', factions);
  write('config', config);
  if (assets) write('assets', assets);
  log(`act3 merge: ${detail}`);
  return { added: addedTotal, refreshed: skipped.stages, skipped, detail, report };
}

// CLI：直接跑这个文件时才执行（被 build-data import 时不动）
const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const args = process.argv.slice(2);
  const argOf = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  try {
    mergeAct3({ dryRun: args.includes('--dry-run'), src: argOf('--src') || undefined, out: argOf('--out') || undefined });
  } catch (e) {
    console.error(e && e.stack ? e.stack : e);
    process.exitCode = 1;
  }
}
