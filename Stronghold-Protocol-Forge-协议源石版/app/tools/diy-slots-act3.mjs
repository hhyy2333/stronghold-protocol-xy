#!/usr/bin/env node
// tools/diy-slots-act3.mjs — 把自选槽位从「盟约的 4 个（5阶×2、6阶×2）」扩到「规程的 12 个（5阶×6、6阶×6）」，
// 并按 0.4.0 的「选择自编」写入 data/config.json 的两个数据闸门：
//   * timers.enterSteps 里加 `{ step: 'CUSTOM_CHECK', time: 30, hint: 10, title: '选择自编' }`
//   * diyBringLimits: { '5': 2, '6': 2 }
//   * version.rules.bondDraw: 'regulation'（灰卡判据：核心盟约全灰才算灰，官方录像 BV1hmWL6fEmQ 00:13 / 01:20）
//
// 为什么是**就地补进**而不是重跑 build-data：build-data 以官方当季表为唯一输入，重跑会把效果 / 棋子 / 策略 / 敌人
// 条目整体换成当季对应物，连带 golden、插件边界、工坊包兼容一起位移（tools/merge-act3.mjs 的头注释同一条理由）。
// 本脚本沿用 merge-act3 的做法：读现有 data/，只补差异，幂等（已有 key 一律不覆盖）。
//
// 调用：
//   node tools/diy-slots-act3.mjs [--dry-run] [--out <dir>]
//   import { mergeDiySlots } from './diy-slots-act3.mjs'; mergeDiySlots({ out });
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT = path.join(HERE, '..', 'data');

/** 每阶的槽位数（官方 act3 diyChessDict / constData.diyCharLimitForLevels）与每阶带入上限。 */
export const DIY_SLOTS_PER_TIER = 6;
export const DIY_BRING_LIMITS = Object.freeze({ 5: 2, 6: 2 });

const TIERS = [5, 6];
/** 新槽位的 identifier：A 的 chess 已占到 363，且 266–269 空着但属于另一段区间，统一从 364 起给。 */
const IDENTIFIER_BASE = 364;
/** 新槽位的 shopSortId：A 的 1–27 全被占，从 28 起。 */
const SHOP_SORT_BASE = 28;

export const slotId = (tier, n) => `chess_char_${tier}_diy${n}_a`;
export const goldenIdOf = (id) => id.replace(/_a$/, '_b');

/**
 * @param {{ out?: string, dryRun?: boolean, quiet?: boolean }} [o]
 * @returns {{ addedSlots: string[], addedChess: number, configPatched: string[], detail: string }}
 */
export function mergeDiySlots({ out = DEFAULT_OUT, dryRun = false, quiet = false } = {}) {
  const log = (...a) => { if (!quiet) console.log(...a); };
  const read = (n) => JSON.parse(fs.readFileSync(path.join(out, n + '.json'), 'utf8'));

  const chess = read('chess');
  const backups = read('backups');
  const config = read('config');

  // ---- 1. 复制模板记录：每个 tier 以 diy1 为模板（官方 12 个槽位的记录除 id / 编号以外逐字同形） ----
  const addedSlots = [];
  let addedChess = 0;
  let nextIdentifier = IDENTIFIER_BASE;
  let nextSort = SHOP_SORT_BASE;
  const usedIdentifiers = new Set(Object.values(chess).map((c) => c.identifier).filter(Number.isInteger));
  const bumpIdentifier = () => { while (usedIdentifiers.has(nextIdentifier)) nextIdentifier++; const v = nextIdentifier++; usedIdentifiers.add(v); return v; };

  for (const tier of TIERS) {
    const templateId = slotId(tier, 1);
    const template = chess[templateId];
    const templateGolden = chess[goldenIdOf(templateId)];
    if (!template || !templateGolden) throw new Error(`data/chess.json: missing the tier-${tier} DIY slot template (${templateId})`);
    for (let n = 2; n <= DIY_SLOTS_PER_TIER; n++) {
      const id = slotId(tier, n);
      const gid = goldenIdOf(id);
      if (chess[id] && chess[gid]) continue;   // 幂等：已经有就跳过
      for (const [sid, golden] of [[id, false], [gid, true]]) {
        if (chess[sid]) continue;
        const src = golden ? templateGolden : template;
        const rec = JSON.parse(JSON.stringify(src));
        rec.chessId = sid;
        rec.baseId = id;
        rec.goldenId = gid;
        rec.isGolden = golden;
        rec.identifier = bumpIdentifier();
        rec.shopSortId = nextSort;
        rec.upgradeChessId = golden ? null : gid;
        rec.upgradeNum = golden ? 0 : src.upgradeNum;
        chess[sid] = rec;
        addedChess++;
      }
      nextSort++;
      addedSlots.push(id);
    }
  }

  // ---- 2. data/backups.json 的 diy.slots：补齐 12 条（顺序 = 数据顺序 = 选择自编的缺省带入顺序） ----
  const diy = backups.diy && typeof backups.diy === 'object' ? backups.diy : null;
  if (!diy || typeof diy.slots !== 'object') throw new Error('data/backups.json: diy.slots missing');
  const wanted = [];
  for (const tier of TIERS) for (let n = 1; n <= DIY_SLOTS_PER_TIER; n++) wanted.push(slotId(tier, n));
  const orderedSlots = {};
  for (const id of wanted) {
    const existing = diy.slots[id];
    if (existing) { orderedSlots[id] = existing; continue; }
    orderedSlots[id] = { tier: Number(id.split('_')[2]), goldenId: goldenIdOf(id), shopLevel: Number(id.split('_')[2]), requirement: 'TIER_6' };
  }
  // 保留任何本脚本不认识的槽位（向后兼容一个手写的槽位）
  for (const [id, s] of Object.entries(diy.slots)) if (!Object.hasOwn(orderedSlots, id)) orderedSlots[id] = s;
  diy.slots = orderedSlots;

  // ---- 3. data/config.json 的两个数据闸门 + 灰卡判据 ----
  const configPatched = [];
  if (!Array.isArray(config.timers?.enterSteps)) throw new Error('data/config.json: timers.enterSteps missing');
  if (!config.timers.enterSteps.some((s) => s && s.step === 'CUSTOM_CHECK')) {
    const at = config.timers.enterSteps.findIndex((s) => s && s.step === 'BATTLE_CHECK');
    const step = { step: 'CUSTOM_CHECK', time: 30, hint: 10, title: '选择自编' };
    if (at >= 0) config.timers.enterSteps.splice(at, 0, step);
    else config.timers.enterSteps.push(step);
    configPatched.push('timers.enterSteps += CUSTOM_CHECK');
  }
  if (!config.diyBringLimits) {
    config.diyBringLimits = { ...DIY_BRING_LIMITS };
    configPatched.push('diyBringLimits');
  }
  const rules = config.version && typeof config.version === 'object' ? config.version : (config.version = {});
  const ruleSet = rules.rules && typeof rules.rules === 'object' ? rules.rules : (rules.rules = {});
  if (ruleSet.bondDraw !== 'regulation') {
    ruleSet.bondDraw = 'regulation';
    configPatched.push('version.rules.bondDraw');
  }

  const detail = `diy slots ${Object.keys(diy.slots).length} (+${addedSlots.length}) chess+${addedChess} config: ${configPatched.join(', ') || 'unchanged'}`;
  if (dryRun) { log(detail, '(dry-run: 未写盘)'); return { addedSlots, addedChess, configPatched, detail }; }

  const write = (n, obj) => fs.writeFileSync(path.join(out, n + '.json'), JSON.stringify(obj));
  write('chess', chess);
  write('backups', backups);
  write('config', config);
  log('diy slots: ' + detail);
  return { addedSlots, addedChess, configPatched, detail };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const args = process.argv.slice(2);
  const argOf = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  try {
    mergeDiySlots({ dryRun: args.includes('--dry-run'), out: argOf('--out') || undefined });
  } catch (e) {
    console.error(e && e.stack ? e.stack : e);
    process.exitCode = 1;
  }
}
