#!/usr/bin/env node
// tools/custom-ops.mjs — 自制/联动干员（fix-up 进官方表的那几个）
//
// 目的：本树的《明日方舟》官方表里**已经有**结城理（char_4217_makoto）与丰川祥子（char_4182_oblvns）
// 这两名联动干员的角色、技能（各 10 级）、天赋与模组数据 —— 他们缺的不是数据，而是「进对局」的那几行：
//   * charChessDataDict / charShopChessDatas —— 商店里那一行（普通 + 精锐两条记录）；
//   * chessNormalIdLookupDict —— 精锐 → 普通；
//   * bondInfoDict.<核心盟约>.chessIdList —— 盟约成员（否则盟约人数永远差他们一个）；
//   * character_table 里的召唤物（结城理的人格面具 俄耳甫斯 / 塔纳托斯，官方表把它们放在角色 prefab 里，
//     没有独立 character 记录，而本引擎的召唤物必须是一条 character 记录）。
//
// 这里声明这些行，由 tools/build-data.mjs 在 buildChess / buildBackups / buildBonds 之前合并进
// （内存里的）官方表。数据本身一个字节不改：属性、技能、天赋、模组全部照官方表的原值走。
//
// 用法（由 tools/build-data.mjs 调用，不单独运行）：
//   import { applyCustomOps, FIXED_CHESS_IDS, FIXED_OP_IDS } from './custom-ops.mjs';
//   applyCustomOps(ctx);   // ctx = loadContext() 的返回值，就地修改
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyAct3Bonds, ACT3_OWNS_IBERIA } from './act3-bonds.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'gamedata', 'excel');

/**
 * 两个联动干员的商店行（业主 2026-10-25：「把结城理和丰川祥子的完整技能补全」）。
 *
 * 数值全部来自官方 character_table / skill_table / uniequip_table：
 *   结城理 6★ 特种·傀儡师（dollkeeper），攻击 1-1、阻挡 2、部署费用 16（满潜 14），
 *     特性「受到致命伤时不撤退，切换成<替身>作战（替身阻挡数为 0），持续 20 秒后自身再次替换<替身>」，
 *     天赋 1 不羁之力（替身状态下 +攻击力 / 攻击间隔、切换时停顿附近敌人）、天赋 2 S.E.E.S.队长
 *     （替身结束后的总攻击），模组 PUM-Y 彼此的声音（替身生命上限 +20%）。
 *   丰川祥子 6★ 近卫·领主（lord），近战但可远程（远程攻击力 80%）、阻挡 2、部署费用 20（满潜 18），
 *     天赋 1 颂乐音符（持续攻击 + 音符穿透）、天赋 2 毋畏遗忘（造成伤害时 Fever+、范围内攻速+），
 *     模组 LOR-Y 无言的约定（攻击范围内 2 名以上敌人时攻速 +12）。
 *
 * 商店行本身没有「平衡」判断：tier / price / sortId 是业主口径（两人都是 6 阶、4 费），
 * 与同阶官方干员一致（data/chess.json 里 20 + 2 个六阶都是 4 费）。
 */
/**
 * 店铺行开关（业主 2026-11-13：「把丰川祥子/结城理去除店铺棋子」）。
 *
 * `false` = 两人的 `chess_char_6_21_*` / `chess_char_6_22_*` 行**不再注入**活动表 ⇒ 商店里抽不到他们，
 * `data/chess.json` 里没有这两条，盟约成员名单也不含他们。
 *
 * ⚠ 只关"商店行"，**不关名字以外的任何东西**：
 *   * 他们仍是「自选编队」候选（`data/backups.json` 的 `diy.ownedPool`，见 build-data 的 `DIY_ALSO_OWNED`）——
 *     自选走的是 DIY 槽的合成记录 + kit 注册表，**不依赖 chess 行**；
 *   * kit（`server/sim/content/kits/ops/chess_char_6_21-makoto.js` / `..._6_22-oblvns.js`）与素材仍然保留，
 *     否则自选到他们时会掉到通用 kit。
 * 所以这个开关只影响"商店抽不抽得到"，不影响"能不能自选到"。
 */
export const FIXED_CHESS_ENABLED = false;

const FIXED_CHESS_ROWS = Object.freeze({
  // 结城理 —— chess_char_6_21_a/_b（identifier 266 / 267，接在官方 265 之后）
  chess_char_6_21_a: Object.freeze({
    charId: 'char_4217_makoto', name: '结城理', tier: 6, price: 4, sellPrice: 1, shopSortId: 21, identifier: 266,
    bondIds: ['lateranoShip'], garrisonIds: [], defaultSkillIndex: 0, defaultUniEquipId: 'uniequip_002_makoto',
  }),
  chess_char_6_21_b: Object.freeze({ charId: 'char_4217_makoto', eliteOf: 'chess_char_6_21_a', identifier: 267 }),
  // 丰川祥子 —— chess_char_6_22_a/_b（identifier 268 / 269）
  chess_char_6_22_a: Object.freeze({
    charId: 'char_4182_oblvns', name: '丰川祥子', tier: 6, price: 4, sellPrice: 1, shopSortId: 22, identifier: 268,
    bondIds: ['miraShip'], garrisonIds: [], defaultSkillIndex: 0, defaultUniEquipId: 'uniequip_002_oblvns',
  }),
  chess_char_6_22_b: Object.freeze({ charId: 'char_4182_oblvns', eliteOf: 'chess_char_6_22_a', identifier: 269 }),
});

/** 真正会注入的店铺行：开关关着时是空对象。下面所有循环都读它，读不到就不注入。 */
export const FIXED_CHESS = FIXED_CHESS_ENABLED ? FIXED_CHESS_ROWS : Object.freeze({});

export const FIXED_CHESS_IDS = Object.freeze(Object.keys(FIXED_CHESS).sort());
export const FIXED_OP_IDS = Object.freeze([...new Set(Object.values(FIXED_CHESS).map((c) => c.charId))].sort());
/** 他们的「休整期特质」行：本树不提供（两人都没有官方特质），build-data 会按空数组处理。 */
export const FIXED_GARRISON_IDS = Object.freeze([]);

/**
 * 官方表里没有独立记录、但本引擎必须有的召唤物：结城理的人格面具。
 *
 * 为什么必须补：官方把「替身状态下召唤俄耳甫斯 / 塔纳托斯」写在技能描述里，角色 prefab 直接引用一个
 * 召唤物 prefab；而本引擎的 spawnToken 只认 character_table 的记录（data/tokens.json 由它生成）。
 * 没有这两条，结城理的 S1/S2/S3 只能做成「自己打」，人格式神就完全不存在。
 *
 * 数值口径：基础值取自《明日方舟》同名召唤物（攻击 677 / 生命 1000 / 攻击间隔 1.1 s / 占 9 格近战位、
 * 可对空、法术伤害），与 gamepress / PRTS 的「人格面具」条目一致。天赋 damage_scale 1.5（俄耳甫斯）
 * 由 kit 实现，不写进这条记录。
 */
export const CUSTOM_TOKENS = Object.freeze({
  token_makoto_orpheus: Object.freeze({
    name: '俄耳甫斯', appellation: 'Orpheus', owner: 'char_4217_makoto', maxHp: 1000, atk: 677, def: 0, res: 0,
    bat: 1.1, blockCnt: 0, rangeGrid: 'melee9', dmgType: 'arts', canHitFly: true,
  }),
  token_makoto_thanatos: Object.freeze({
    name: '塔纳托斯', appellation: 'Thanatos', owner: 'char_4217_makoto', maxHp: 1000, atk: 677, def: 0, res: 0,
    bat: 1.1, blockCnt: 0, rangeGrid: 'melee9', dmgType: 'arts', canHitFly: true,
  }),
});
export const CUSTOM_TOKEN_IDS = Object.freeze(Object.keys(CUSTOM_TOKENS).sort());

/**
 * 【伊比利亚】干员的「休整期特质」（garrison）。
 *
 * 为什么放在这里：特质由 build-data 从官方 `garrisonDataDict` 读，**只收被某条 chess 的
 * `garrisonIds` 引用到的那些**（build-data.mjs buildGarrisons）。伊比利亚是自制盟约，官方表里没有
 * 对应干员的特质行，所以必须在官方表被消费**之前**把记录塞进 `ctx.act.garrisonDataDict`，
 * 再由 chess 侧的 `garrisonIds` 指过来 —— 少做后者，记录根本不会进 data/garrisons.json；
 * 少做前者，build-data 只会 warn 一句然后静默跳过（build-data.mjs:2139）。
 *
 * 全部复用**现有 effectKey**，不新增任何引擎 handler（新增 effectKey 会触发
 * test/data.test.js 的「43 个 distinct effectKey」硬断言，还要补覆盖率用例）：
 *   `act1autochess_gar_eff_attrByBond`  每叠加 N 层 → 本干员属性按 bb 线性增长（哈洛德同款）
 *   `GAIN_BUFF` + `char_attribute_mul`  纯乘法属性加成
 *
 * ⚠ 数值是 [ASSUMED]：官方还没发布这一季的干员特质。等级 a/b（普通/精锐）成对存在，
 * 与官方「精锐数值翻倍」的惯例一致（见 garrison_03_a/b、garrison_05_a/b 等）。
 */
export const CUSTOM_GARRISONS = Object.freeze({
  // 蓝毒 —— ⚔️ 作战能力：每 3 层攻速 +1 / +2（速射手样本：隐现同型）
  garrison_162_a: Object.freeze({ eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF', effectKey: 'act1autochess_gar_eff_attrByBond', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '【伊比利亚】每叠加3层，本干员攻击速度+1',
    blackboard: [{ key: 'key', value: 0, valueStr: 'act1autochess_gar_eff_attrByBond' }, { key: 'bond_id', value: 0, valueStr: 'iberiaShip' },
      { key: 'divide_num', value: 3 }, { key: 'attack_speed', value: 1 }] }),
  garrison_162_b: Object.freeze({ eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF', effectKey: 'act1autochess_gar_eff_attrByBond', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '【伊比利亚】每叠加3层，本干员攻击速度+2',
    blackboard: [{ key: 'key', value: 0, valueStr: 'act1autochess_gar_eff_attrByBond' }, { key: 'bond_id', value: 0, valueStr: 'iberiaShip' },
      { key: 'divide_num', value: 3 }, { key: 'attack_speed', value: 2 }] }),
  // 海沫 —— ♾ 持续叠加（休整期结束时）：场上每有 1 名**不同阶**的【伊比利亚】干员，
  // 使已激活的【伊比利亚】层数 +3。计数条件由引擎新加的 it.bbStr.count_distinct_tier 驱动
  // （custom-ops 的 applyCustomOps 之外，读点在 garrisons/meta.js 的 SERVER_ADD_BOND_DISTINCT_TIER）。
  garrison_163_a: Object.freeze({ eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_DISTINCT_TIER', effectKey: 'SERVER_ADD_BOND_DISTINCT_TIER', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>场上每有1名不同阶的【伊比利亚】干员，使已激活的【伊比利亚】层数+3',
    blackboard: [{ key: 'bond_id', value: 0, valueStr: 'iberiaShip' }, { key: 'count_add', value: 3 }] }),
  garrison_163_b: Object.freeze({ eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_DISTINCT_TIER', effectKey: 'SERVER_ADD_BOND_DISTINCT_TIER', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>场上每有1名不同阶的【伊比利亚】干员，使已激活的【伊比利亚】层数+3',
    blackboard: [{ key: 'bond_id', value: 0, valueStr: 'iberiaShip' }, { key: 'count_add', value: 3 }] }),
  // 旅骨 —— ⚔️ 作战能力：每 5 层攻击 +2% / +4%
  garrison_164_a: Object.freeze({ eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF', effectKey: 'act1autochess_gar_eff_attrByBond', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '【伊比利亚】每叠加5层，本干员攻击力+2%',
    blackboard: [{ key: 'key', value: 0, valueStr: 'act1autochess_gar_eff_attrByBond' }, { key: 'bond_id', value: 0, valueStr: 'iberiaShip' },
      { key: 'divide_num', value: 5 }, { key: 'atk', value: 0.02 }] }),
  garrison_164_b: Object.freeze({ eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF', effectKey: 'act1autochess_gar_eff_attrByBond', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '【伊比利亚】每叠加5层，本干员攻击力+4%',
    blackboard: [{ key: 'key', value: 0, valueStr: 'act1autochess_gar_eff_attrByBond' }, { key: 'bond_id', value: 0, valueStr: 'iberiaShip' },
      { key: 'divide_num', value: 5 }, { key: 'atk', value: 0.04 }] }),
  // 温蒂 —— ♾ 持续叠加：自身周围 4 格的干员开启技能时，使自己已激活盟约的层数 +1。
  // 「周围4格」= 曼哈顿距离 1（正交四邻，正好 4 格），与艾丽妮「周围12格」= 距离 2 同一套读法。
  // bond_type: 'bond_self' 让 fireGain 推向持有者自己的已激活盟约；effectKey 是引擎自制。
  garrison_165_a: Object.freeze({ eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND_LAYER', effectKey: 'custom_iberia_ally_skill_gain', battleRuneKey: 'char_dynamic_ability_new', charLevel: 0,
    desc: '<战斗中>自身周围4格的干员开启技能时，使自身已激活盟约的层数+1（每场作战至多30层）',
    blackboard: [{ key: 'key', value: 0, valueStr: 'custom_iberia_ally_skill_gain' },
      { key: 'bond_type', value: 0, valueStr: 'bond_self' }, { key: 'bond_add_count', value: 1 }, { key: 'radius', value: 1 },
      { key: 'max_add_count_per_battle', value: 30 }] }),
  garrison_165_b: Object.freeze({ eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND_LAYER', effectKey: 'custom_iberia_ally_skill_gain', battleRuneKey: 'char_dynamic_ability_new', charLevel: 0,
    desc: '<战斗中>自身周围4格的干员开启技能时，使自身已激活盟约的层数+1（每场作战至多30层）',
    blackboard: [{ key: 'key', value: 0, valueStr: 'custom_iberia_ally_skill_gain' },
      { key: 'bond_type', value: 0, valueStr: 'bond_self' }, { key: 'bond_add_count', value: 1 }, { key: 'radius', value: 1 },
      { key: 'max_add_count_per_battle', value: 30 }] }),
  // 艾丽妮 —— ⚔️ 作战能力：周围 12 格每有一名敌人被击倒，自身回复 3 点技力。
  // 「周围12格」按曼哈顿距离 2 以内（不含自身）实现：|dr|+|dc|=1 有 4 格、=2 有 8 格，合计正好 12。
  // effectKey 是引擎自制（custom_ 前缀），实现在 garrisons/battle.js 的 INSTALLERS 里。
  garrison_166_a: Object.freeze({ eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_SP_ON_KILL', effectKey: 'custom_iberia_sp_on_kill', battleRuneKey: 'char_dynamic_ability_new', charLevel: 0,
    desc: '<战斗中>周围12格每有一名敌人被击倒自身回复3点技力',
    blackboard: [{ key: 'key', value: 0, valueStr: 'custom_iberia_sp_on_kill' }, { key: 'sp', value: 3 }, { key: 'radius', value: 2 }] }),
  garrison_166_b: Object.freeze({ eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_SP_ON_KILL', effectKey: 'custom_iberia_sp_on_kill', battleRuneKey: 'char_dynamic_ability_new', charLevel: 0,
    desc: '<战斗中>周围12格每有一名敌人被击倒自身回复3点技力',
    blackboard: [{ key: 'key', value: 0, valueStr: 'custom_iberia_sp_on_kill' }, { key: 'sp', value: 3 }, { key: 'radius', value: 2 }] }),
  // 棘刺 —— ♾ 持续叠加（休整期结束时）：叠加等同于场上所有干员售出价格之和的层数（每回合至多 12 层）
  garrison_167_a: Object.freeze({ eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_BOARD_PRICE', effectKey: 'SERVER_ADD_BOND_BOARD_PRICE', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>使已激活的【伊比利亚】叠加等同于场上所有干员购买价格的层数（每回合至多叠加12层）',
    blackboard: [{ key: 'bond_id', value: 0, valueStr: 'iberiaShip' }, { key: 'max_layer', value: 12 }] }),
  garrison_167_b: Object.freeze({ eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_BOARD_PRICE', effectKey: 'SERVER_ADD_BOND_BOARD_PRICE', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>使已激活的【伊比利亚】叠加等同于场上所有干员购买价格的层数（每回合至多叠加12层）',
    blackboard: [{ key: 'bond_id', value: 0, valueStr: 'iberiaShip' }, { key: 'max_layer', value: 12 }] }),
});
export const CUSTOM_GARRISON_IDS = Object.freeze(Object.keys(CUSTOM_GARRISONS).sort());

/**
 * 本文件引入的、**官方数据里没有**的 effectKey（都在引擎侧有 handler）。
 * data.test.js 的「distinct effectKey 数」断言按官方 43 条 + 这个长度算。
 */
export const CUSTOM_EFFECT_KEYS = Object.freeze([
  // 空：这四条（custom_iberia_sp_on_kill / custom_iberia_ally_skill_gain / SERVER_ADD_BOND_DISTINCT_TIER /
  // SERVER_ADD_BOND_BOARD_PRICE）原本只被自造的伊比利亚特质 162–167 引用。业主 2026-11-11 第七轮把伊比利亚
  // 换成官方 act3 版后，那 6 条特质连同这 4 个 effectKey 一起下线（handler 仍在 server/sim 里，未删）。
]);

/**
 * 【伊比利亚】的**自建**棋子挂哪条特质（按 charId，普通/精锐各一）。
 * 强调「自建」：三名官方棋子（深靛 / 引星棘刺 / 流明）已经自带一条官方特质，
 * 不再追加 —— 每人恰好一条。
 */
export const IBERIA_TRAIT_OF = Object.freeze({
  // 瑰盐**不加**：她自带官方特质 garrison_82_a（特异化），再加一条就有 2 条，违反「每人恰好一条」。
  char_129_bluep: ['garrison_162_a', 'garrison_162_b'],     // 蓝毒   ⚔️
  char_4066_highmo: ['garrison_163_a', 'garrison_163_b'],   // 海沫   ⚔️
  char_4232_hbound: ['garrison_164_a', 'garrison_164_b'],   // 旅骨   ⚔️
  char_400_weedy: ['garrison_165_a', 'garrison_165_b'],     // 温蒂   ♾
  char_4009_irene: ['garrison_166_a', 'garrison_166_b'],    // 艾丽妮 ♾
  char_293_thorns: ['garrison_167_a', 'garrison_167_b'],    // 棘刺   ♾
});

/**
 * 自制核心盟约【伊比利亚】（iberiaShip）。
 *
 * 官方 act2autochess 只有 23 条盟约，这是第 24 条。落地要同时写三处官方表结构：
 *   bondInfoDict          盟约本体（名字、图标、势力标签、是否核心、排序）
 *   effectInfoDataDict    盟约文本（effectId → effectName / effectDesc）
 *   effectBuffInfoDataDict 盟约黑板（effectId → buffs[].blackboard，build-data 从这儿读 bb）
 * 只写 bondInfoDict 的话，build-data 会 warn「effect missing」并把 bb 全成空 —— 静默失效。
 *
 * 数值见 IBERIA_BOND_BB；文本是玩家提供的一手截图逐字（含 {0:0%} 这类占位符，
 * 由 build-data 的 resolvePlaceholders 按 effectDescParams 替换）。
 */
export const IBERIA_BOND_ID = 'iberiaShip';

export const IBERIA_BOND_BB = Object.freeze({
  dot_per_stack: 0.1, dot_per_layer: 0.005, dot_max_stacks: 10, dot_duration: 10,
  tier2_dot_scale: 2, slow_per_stack: 0.04, slow_max: 0.8, slow_duration: 10,
  bounce_prob: 0.3, bounce_radius: 1.5, bounce_atk_scale: 3,
});

const IBERIA_BOND_DESC = [
  '【伊比利亚】干员或炼金单元每次造成伤害时，使目标每秒受到该单位攻击力一定比例的持续法术伤害（受层数影响），至多叠加10次，持续10秒',
  '<在场5名不同【伊比利亚】干员>【伊比利亚】干员或炼金单元造成伤害时附带的持续法术伤害提升至2倍，并使目标移动速度-4%（至多-80%），持续10秒；【伊比利亚】干员或炼金单元每次造成伤害时，有一定概率使该次伤害弹射至周围一定范围内的敌人，造成300%攻击力的法术伤害',
].join('\n');

const IBERIA_BOND_EFFECT_DESC = [
  '【伊比利亚】干员或炼金单元每次造成伤害时，使目标每秒受到该单位攻击力{0:0%}的持续法术伤害（受层数影响），至多叠加10次，持续10秒',
  '<在场5名不同【伊比利亚】干员>持续法术伤害提升至2倍，并使目标移动速度-4%（至多-80%），持续10秒；每次造成伤害时，有{1:0%}概率使该次伤害弹射至周围一定范围内的敌人，造成{2:0%}攻击力的法术伤害',
].join('\n');

/**
 * 【伊比利亚】的棋子行（引擎内容，与 FIXED_CHESS 同一条通道）。
 *
 * A 类（本作卡池里没有的）：蓝毒 / 海沫 / 旅骨。
 * B 类（自选池 → 店铺棋子）：艾丽妮 / 温蒂 / 棘刺 —— 写进 charShopChessDatas 之后，
 *   buildBackups 的 roster 判断会自动把他们排除出 ownedPool，等价于工坊包的 diyPoolOverlap=strip。
 *
 * 编号：官方 chessId 数字段 == tier（131 条实测 100% 一致），沿用；identifier 接在官方 269 之后。
 */
export const IBERIA_CHESS = Object.freeze({
  chess_char_2_20_a: Object.freeze({ charId: 'char_129_bluep', tier: 2, identifier: 270, shopSortId: 20, bondIds: ['iberiaShip', 'preciShip'], garrisonIds: ['garrison_162_a'], defaultSkillIndex: 0, defaultUniEquipId: 'uniequip_002_bluep' }),
  chess_char_2_20_b: Object.freeze({ charId: 'char_129_bluep', eliteOf: 'chess_char_2_20_a', identifier: 271 }),
  chess_char_3_90_a: Object.freeze({ charId: 'char_4066_highmo', tier: 3, identifier: 272, shopSortId: 22, bondIds: ['iberiaShip'], garrisonIds: ['garrison_163_a'], defaultSkillIndex: 0, defaultUniEquipId: 'uniequip_002_highmo' }),
  chess_char_3_90_b: Object.freeze({ charId: 'char_4066_highmo', eliteOf: 'chess_char_3_90_a', identifier: 273 }),
  chess_char_3_91_a: Object.freeze({ charId: 'char_4232_hbound', tier: 3, identifier: 274, shopSortId: 23, bondIds: ['iberiaShip'], garrisonIds: ['garrison_164_a'], defaultSkillIndex: 0, defaultUniEquipId: 'uniequip_002_hbound' }),
  chess_char_3_91_b: Object.freeze({ charId: 'char_4232_hbound', eliteOf: 'chess_char_3_91_a', identifier: 275 }),
  chess_char_4_60_a: Object.freeze({ charId: 'char_400_weedy', tier: 4, identifier: 276, shopSortId: 27, bondIds: ['iberiaShip', 'skillfulShip'], garrisonIds: [], defaultSkillIndex: 0, defaultUniEquipId: 'uniequip_002_weedy' }),
  chess_char_4_60_b: Object.freeze({ charId: 'char_400_weedy', eliteOf: 'chess_char_4_60_a', identifier: 277 }),
  chess_char_5_60_a: Object.freeze({ charId: 'char_4009_irene', tier: 5, identifier: 278, shopSortId: 24, bondIds: ['iberiaShip'], garrisonIds: [], defaultSkillIndex: 0, defaultUniEquipId: 'uniequip_002_irene' }),
  chess_char_5_60_b: Object.freeze({ charId: 'char_4009_irene', eliteOf: 'chess_char_5_60_a', identifier: 279 }),
  chess_char_5_61_a: Object.freeze({ charId: 'char_293_thorns', tier: 5, identifier: 280, shopSortId: 25, bondIds: ['iberiaShip', 'arcaneShip'], garrisonIds: [], defaultSkillIndex: 0, defaultUniEquipId: 'uniequip_002_thorns' }),
  chess_char_5_61_b: Object.freeze({ charId: 'char_293_thorns', eliteOf: 'chess_char_5_61_a', identifier: 281 }),
});
export const IBERIA_CHESS_IDS = Object.freeze(Object.keys(IBERIA_CHESS).sort());

/**
 * 自制棋子额外挂的**官方**盟约：bondId → [chess base id]。
 * 只改 chess 的 bondIds 还不够 —— 目标盟约的 chessIdList 也要收他们，否则 build-data 的
 * 「每条 chess 的 bonds 都能在 members 里找到」会报错，界面上也会显示成无成员。
 */
export const EXTRA_BOND_MEMBERS = Object.freeze({
  arcaneShip: ['chess_char_5_61_a'],      // 棘刺  → 奥术
  skillfulShip: ['chess_char_4_60_a'],    // 温蒂  → 灵巧
  preciShip: ['chess_char_2_20_a'],       // 蓝毒  → 精准
});

/** 被改过阶的**官方**棋子：[id, 原阶, 新阶] —— 目前只有引星棘刺 5→6。 */
export const IBERIA_TIER_OVERRIDES = Object.freeze([
  ['chess_char_5_15_a', 5, 6],   // 引星棘刺 5 → 6
  ['chess_char_4_08_a', 4, 2],   // 瑰盐 4 → 2
]);

/**
 * **官方已有的**【伊比利亚】棋子（普通 + 精锐）：它们本来就在数据里，不需要新造棋子行，
 * 只要追加盟约归属 iberiaShip，并把它们放进盟约的 chessIdList。
 * 深靛 / 瑰盐 / 引星棘刺 / 流明 —— 四名，加上 6 名自建 = 10 名成员。
 */
export const OFFICIAL_IBERIA_CHESS = Object.freeze([
  'chess_char_1_17_a', 'chess_char_1_17_b',   // 深靛
  'chess_char_4_08_a', 'chess_char_4_08_b',   // 瑰盐
  'chess_char_5_15_a', 'chess_char_5_15_b',   // 引星棘刺
  'chess_char_6_14_a', 'chess_char_6_14_b',   // 流明
]);

/** 被本引擎放开的官方隐藏棋子（瑰盐）：它们原本 isHidden，放开后计入可见棋子数。 */
export const UNHIDDEN_VISIBLE = Object.freeze(['chess_char_4_08_a']);

/** 九格近战范围（row, col，朝右）。 */
const MELEE9 = Object.freeze([[1, -1], [1, 0], [1, 1], [0, -1], [0, 0], [0, 1], [-1, -1], [-1, 0], [-1, 1]]);

const load = (f) => (existsSync(join(CACHE, f + '.json')) ? JSON.parse(readFileSync(join(CACHE, f + '.json'), 'utf8')) : null);

/** 一个合成召唤物的 character_table 记录（照 token_10022_kazema_shadow 的形状，字段全给）。 */
function tokenChar(spec) {
  const level = (hp, atk) => ({
    level: 1, data: {
      maxHp: hp, atk, def: spec.def, magicResistance: spec.res, cost: 0, blockCnt: spec.blockCnt, moveSpeed: 1,
      attackSpeed: 100, baseAttackTime: spec.bat, respawnTime: 70, hpRecoveryPerSec: 0, spRecoveryPerSec: 1,
      maxDeployCount: 1, maxDeckStackCnt: 0, tauntLevel: 0, massLevel: 0, baseForceLevel: 0,
      stunImmune: false, silenceImmune: false, sleepImmune: false, frozenImmune: false, levitateImmune: false,
      disarmedCombatImmune: false, fearedImmune: false, palsyImmune: false, attractImmune: false, teleportImmune: false,
      groundBoundImmune: false,
    },
  });
  return {
    name: spec.name, description: null, sortIndex: 0, spTargetType: 'NONE', spTargetId: null,
    canUseGeneralPotentialItem: false, canUseActivityPotentialItem: false, potentialItemId: null,
    activityPotentialItemId: null, classicPotentialItemId: null, nationId: null, groupId: null, teamId: null,
    // position ALL + 特性写「法术伤害」：classifyToken 会把这种「近战位但能打远处」的召唤物判成
    // arts / ranged / canHitFly（人格面具在游戏里就是能对空的法术攻击）
    mainPower: null, subPower: null, displayNumber: null, appellation: spec.appellation, position: 'ALL',
    tagList: null, itemUsage: null, itemDesc: null, itemObtainApproach: null, isNotObtainable: false, isSpChar: false,
    maxPotentialLevel: 0, rarity: 'TIER_6', profession: 'TOKEN', subProfessionId: 'notchar1',
    trait: { candidates: [{ unlockCondition: { phase: 'PHASE_0', level: 1 }, requiredPotentialRank: 0, blackboard: [], overrideDescripton: '不阻挡敌人，攻击造成法术伤害', prefabKey: null, rangeId: null }] },
    phases: [
      { characterPrefabKey: null, rangeId: 'x-4', maxLevel: 50, attributesKeyFrames: [level(spec.maxHp, spec.atk), level(spec.maxHp, spec.atk)] },
      { characterPrefabKey: null, rangeId: 'x-4', maxLevel: 80, attributesKeyFrames: [level(spec.maxHp, spec.atk), level(spec.maxHp, spec.atk)] },
      { characterPrefabKey: null, rangeId: 'x-4', maxLevel: 90, attributesKeyFrames: [level(spec.maxHp, spec.atk), level(spec.maxHp, spec.atk)] },
    ],
    skills: [null, null],
    displayTokenDict: null,
    talents: [],
    potentialRanks: [],
    favorKeyFrames: [],
    allSkillLvlup: [],
  };
}

/**
 * 把 FIXED_CHESS / CUSTOM_TOKENS 合并进 build-data 的 ctx（就地）。幂等：第二次调用返回空数组。
 * @param {{ act: any, charTable: any }} ctx
 * @returns {string[]} 这次真正加进去的 id
 */
export function applyCustomOps(ctx) {
  const added = [];
  const act = ctx && ctx.act;
  const chars = ctx && ctx.charTable;
  if (!act || !chars) throw new Error('applyCustomOps: needs { act, charTable }');
  act.charChessDataDict = act.charChessDataDict || {};
  act.charShopChessDatas = act.charShopChessDatas || {};
  act.chessNormalIdLookupDict = act.chessNormalIdLookupDict || {};
  act.bondInfoDict = act.bondInfoDict || {};
  act.shopStateTokenDict = act.shopStateTokenDict || {};
  // 先普通后精锐：普通那条是「商店行」的本体（buildChess 用 baseId = chessNormalIdLookupDict[chessId]
  // 去 charShopChessDatas 找它，精锐的 baseId 指回普通）。
  for (const [chessId, spec] of Object.entries(FIXED_CHESS)) {
    if (spec.eliteOf) continue;   // elite rows are handled below, once their normal exists
    if (act.charChessDataDict[chessId]) continue;
    const eliteId = chessId.replace(/_a$/, '_b');
    const eliteSpec = FIXED_CHESS[eliteId];
    act.charChessDataDict[chessId] = {
      chessId, identifier: spec.identifier, isGolden: false,
      status: { evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
      upgradeChessId: eliteSpec ? eliteId : null, upgradeNum: eliteSpec ? 3 : 0,
      bondIds: [...spec.bondIds], garrisonIds: [...spec.garrisonIds],
    };
    act.charShopChessDatas[chessId] = {
      chessId, goldenChessId: eliteSpec ? eliteId : null, chessLevel: spec.tier, shopLevelSortId: spec.shopSortId,
      chessType: 'PRESET', charId: spec.charId, tmplId: null,
      defaultSkillIndex: spec.defaultSkillIndex, defaultUniEquipId: spec.defaultUniEquipId,
      backupCharId: spec.charId, backupTmplId: null, backupCharSkillIndex: spec.defaultSkillIndex,
      backupCharUniEquipId: spec.defaultUniEquipId, backupCharPotRank: 0, isHidden: false,
    };
    act.chessNormalIdLookupDict[chessId] = chessId;
    added.push(chessId);
  }
  for (const [chessId, spec] of Object.entries(FIXED_CHESS)) {
    if (!spec.eliteOf) continue;
    if (act.charChessDataDict[chessId]) continue;
    const normal = FIXED_CHESS[spec.eliteOf];
    act.charChessDataDict[chessId] = {
      chessId, identifier: spec.identifier, isGolden: true, charId: spec.charId,
      status: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 3 },
      upgradeChessId: null, upgradeNum: 0,
      bondIds: [...normal.bondIds],
      // 精锐只挂自己的 _b 特质：这里留空，由下面的 IBERIA_TRAIT_OF 循环按 isGolden 分配。
      // 若照抄普通行的 garrisonIds（_a），精锐就会同时拥有 _a 与 _b 两条 —— 违反「每人恰好一条」。
      garrisonIds: [],
    };
    act.chessNormalIdLookupDict[chessId] = spec.eliteOf;
    added.push(chessId);
  }
  // 核心盟约成员：官方成员的名单里普通与精锐两条都列（_b 也在），这里照做
  for (const [normalId, spec] of Object.entries(FIXED_CHESS)) {
    if (spec.eliteOf) continue;
    const eliteId = normalId.replace(/_a$/, '_b');
    for (const bondId of spec.bondIds) {
      const bond = act.bondInfoDict[bondId];
      if (!bond) continue;
      bond.chessIdList = bond.chessIdList || [];
      for (const id of [normalId, eliteId]) {
        if (FIXED_CHESS[id] && !bond.chessIdList.includes(id)) bond.chessIdList.push(id);
      }
    }
  }
  // 【伊比利亚】棋子行：与 FIXED_CHESS 同一个三段循环（charChessDataDict / charShopChessDatas /
  // chessNormalIdLookupDict）。写在盟约之前，后面的盟约成员与特质的挂载才能看到这些 chess id。
  for (const [chessId, spec] of Object.entries(IBERIA_CHESS)) {
    if (spec.eliteOf) continue;   // 精锐在下一段统一处理
    if (act.charChessDataDict[chessId]) continue;
    const eliteId = chessId.replace(/_a$/, '_b');
    const eliteSpec = IBERIA_CHESS[eliteId];
    act.charChessDataDict[chessId] = {
      chessId, identifier: spec.identifier, isGolden: false,
      status: { evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
      upgradeChessId: eliteSpec ? eliteId : null, upgradeNum: eliteSpec ? 3 : 0,
      bondIds: [...spec.bondIds], garrisonIds: [...spec.garrisonIds],
    };
    act.charShopChessDatas[chessId] = {
      chessId, goldenChessId: eliteSpec ? eliteId : null, chessLevel: spec.tier, shopLevelSortId: spec.shopSortId,
      chessType: 'PRESET', charId: spec.charId, tmplId: null,
      defaultSkillIndex: spec.defaultSkillIndex, defaultUniEquipId: spec.defaultUniEquipId,
      backupCharId: spec.charId, backupTmplId: null, backupCharSkillIndex: spec.defaultSkillIndex,
      backupCharUniEquipId: spec.defaultUniEquipId, backupCharPotRank: 0, isHidden: false,
    };
    act.chessNormalIdLookupDict[chessId] = chessId;
    added.push(chessId);
  }
  for (const [chessId, spec] of Object.entries(IBERIA_CHESS)) {
    if (!spec.eliteOf) continue;
    if (act.charChessDataDict[chessId]) continue;
    const normal = IBERIA_CHESS[spec.eliteOf];   // spec.eliteOf 是普通行的 id
    if (!normal || !Array.isArray(normal.bondIds)) { (ctx.warn || (() => {}))(`iberia chess ${chessId}: normal row missing`); continue; }
    act.charChessDataDict[chessId] = {
      chessId, identifier: spec.identifier, isGolden: true,
      status: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 3 },
      upgradeChessId: null, upgradeNum: 0,
      bondIds: [...normal.bondIds], garrisonIds: [...normal.garrisonIds],
    };
    act.chessNormalIdLookupDict[chessId] = spec.eliteOf;
    added.push(chessId);
  }
  // 瑰盐：官方把她设成隐藏棋子（isHidden），正常对局抽不到。她挂着【伊比利亚】盟约与特质，
  // 不放开就只有 6 名可招募成员。view/可见性由 charShopChessDatas + charChessDataDict 两处决定。
  {
    const shop = act.charShopChessDatas['chess_char_4_08_a'];
    if (shop) shop.isHidden = false;
    for (const id of ['chess_char_4_08_a', 'chess_char_4_08_b']) {
      const row = act.charChessDataDict[id];
      if (row) row.isHidden = false;
    }
  }
  // 引星棘刺：官方是 5 阶，业主指定改成 **6 阶**（价格按 6 阶惯例 4，官方原本也是 4）。
  // 他是官方棋子，**不能改 id**（kit 按 chess_char_5_15_a 注册，改 id 会掉到通用 kit），
  // 所以这里只改 tier / price，id 前缀与阶不再一致 —— 这是有意的取舍，记在案。
  for (const [baseId, , to] of IBERIA_TIER_OVERRIDES) {
    for (const id of [baseId, baseId.replace(/_a$/, '_b')]) {
      const shop = act.charShopChessDatas[id];
      if (shop) shop.chessLevel = to;
      const row = act.charChessDataDict[id];
      if (row) row.chessLevel = to;
    }
  }
  // 【伊比利亚】盟约本体 / 文本 / 黑板 / 成员名单：**官方 act3 版优先**（tools/act3-bonds.mjs 的 ACT3_IBERIA）。
  // 自制的这套（IBERIA_BOND_DESC / IBERIA_BOND_BB / IBERIA_BOND_EFFECT_DESC）只在这棵树的 act3 模块缺席时兜底，
  // 不同时写同一个 bond id。
  if (!ACT3_OWNS_IBERIA) {
    // 【伊比利亚】盟约本体 / 文本 / 黑板 / 成员名单：**官方 act3 版优先**（tools/act3-bonds.mjs 的 ACT3_IBERIA）。
  // 自制的这套（IBERIA_BOND_DESC / IBERIA_BOND_BB / IBERIA_BOND_EFFECT_DESC）只在这棵树的 act3 模块缺席时兜底，
  // 不同时写同一个 bond id。
  if (!ACT3_OWNS_IBERIA) {
    // 【伊比利亚】盟约：三处官方表结构一起写（见 IBERIA_BOND_ID 的注释）。
      if (!act.bondInfoDict[IBERIA_BOND_ID]) {
        // 赛季表这一份才是 build-data 的**唯一**读口（buildBonds 读 act.bondInfoDict），
        // 所以 effectId / activeParamList / 描述参数这些必须写在这里；autoChessData 那份只放展示元数据。
        act.bondInfoDict[IBERIA_BOND_ID] = {
          bondId: IBERIA_BOND_ID,
          name: '伊比利亚',
          desc: IBERIA_BOND_DESC,
          iconId: 'icon_iberiaShip',
          activeCount: 3,
          activeCondition: 'BOARD',
          activeConditionTemplate: 'count_threshold_upward',
          activeParamList: ['3'],
          effectId: 'bondeffect_iberia',
          activeType: 'BATTLE',
          identifier: 60,
          // 10 = 与官方 19 条核心/常规盟约同权重 → **参与**「本局禁用盟约」抽签（业主 2026-11-07 指定）。
          // 0 会让它永远不可禁用（投资人 / 调和 / 协防干员 / 绝技 那 4 条就是这种）。
          weight: 10,
          maxInactiveBondCount: -1,
          // effectDesc 里的 {0}/{1}/{2} 按位置取：数值 = bb[baseList[i]] + bb[perStackList[i]] × 层数。
          // 只有 {0}（持续伤害比例）是「受层数影响」的，所以给它配 dot_per_layer；
          // {1} 弹射概率、{2} 弹射倍率是固定值，perStack 留 null。
          descParamBaseList: ['dot_per_stack', 'bounce_prob', 'bounce_atk_scale'],
          descParamPerStackList: ['dot_per_layer', null, null],
          noStack: false,
          chessIdList: [],
        };
        added.push(IBERIA_BOND_ID);
      }
      // autoChessData 那份：isPower（核心盟约）/ powerIdList / bondOrder 从这里来
      act.bondInfoDict2 = act.bondInfoDict2 || null;
      if (ctx.ac && ctx.ac.bondInfoDict && !ctx.ac.bondInfoDict[IBERIA_BOND_ID]) {
        ctx.ac.bondInfoDict[IBERIA_BOND_ID] = {
          bondId: IBERIA_BOND_ID, bondType: 'SEASON', powerIdList: ['iberia'],
          name: '伊比利亚', icon: 'icon_iberiaShip', isPower: true, bondOrder: 60, isHiddenCharList: false,
        };
      }
      // 文本 + 黑板：effectId 取 bondeffect_iberia（与官方 bondeffect_<name> 的命名一致）
      act.effectInfoDataDict = act.effectInfoDataDict || {};
      act.effectBuffInfoDataDict = act.effectBuffInfoDataDict || {};
      const effId = 'bondeffect_iberia';
      if (!act.effectInfoDataDict[effId]) {
        act.effectInfoDataDict[effId] = {
          effectId: effId, effectType: 'BOND', effectCounterType: 'NONE', continuedRound: -1,
          effectName: '伊比利亚', effectDesc: IBERIA_BOND_EFFECT_DESC, effectDecoIconId: null, enemyPrice: 0,
        };
        added.push(effId);
      }
      if (!act.effectBuffInfoDataDict[effId]) {
        act.effectBuffInfoDataDict[effId] = [{
          key: 'env_gbuff_new',
          blackboard: [
            { key: 'key', value: 0, valueStr: 'act3autochess_bond_eff_iberia' },
            ...Object.entries(IBERIA_BOND_BB).map(([k, v]) => ({ key: k, value: v, valueStr: null })),
            { key: 'power_bond_char_cnt', value: 5, valueStr: null },
          ],
          countType: 'NONE',
        }];
        added.push(effId + ':bb');
      }

    }

    // 盟约成员 / 官方行追加 iberiaShip：官方 act3 的 ACT3_IBERIA_MEMBERS 接管（两侧一起改），这里只在缺席时兜底。
    if (!ACT3_OWNS_IBERIA) {
    
  }

  // 盟约成员：把伊比利亚干员的 chess id 写进 chessIdList（普通 + 精锐都列，与官方一致）
    {
      const bond = act.bondInfoDict[IBERIA_BOND_ID];
      bond.chessIdList = bond.chessIdList || [];
      // 普通 + 精锐都列（官方就是两条都进 chessIdList，buildBonds 再把 _b 过滤掉）。
      // 瑰盐是**官方棋子**（chess_char_4_08_a/b），不在 IBERIA_CHESS 里，单独补；
      // 她的 bondIds 也要追加 iberiaShip —— 官方记录里只有 emptyShip。
      // **官方棋子**也要追加盟约归属：深靛 / 瑰盐 / 引星棘刺 / 流明 原本不带 iberiaShip
      // （工坊包时代靠 overrides 做到这件事，搬进引擎后由这里补，否则盟约成员会只剩自制的那几名）。
      for (const chessId of [...IBERIA_CHESS_IDS, ...OFFICIAL_IBERIA_CHESS]) {
        if (!bond.chessIdList.includes(chessId)) bond.chessIdList.push(chessId);
      }
      for (const chessId of OFFICIAL_IBERIA_CHESS) {
        const row = act.charChessDataDict[chessId];
        if (!row) continue;
        row.bondIds = Array.isArray(row.bondIds) ? row.bondIds : [];
        if (!row.bondIds.includes(IBERIA_BOND_ID)) row.bondIds.push(IBERIA_BOND_ID);
      }
    }

  }
  // 棘刺额外挂【奥术】：他自己的 bondIds 加了 arcaneShip，官方那条盟约的 chessIdList 也要收他，
  // 否则 build-data 的「每条 chess 的 bonds 都能在 members 里找到」会报错，界面上也会显示成无成员。
  // 自制棋子的次要盟约：官方 act3 的【伊比利亚】成员由 ACT3_IBERIA_MEMBERS 接管（两侧一起改），
  // 这里只在 act3 模块不接管时兜底。
  if (!ACT3_OWNS_IBERIA) {
    // 自制棋子的次要盟约：官方 act3 的【伊比利亚】成员由 ACT3_IBERIA_MEMBERS 接管（两侧一起改），
  // 这里只在 act3 模块不接管时兜底。
  if (!ACT3_OWNS_IBERIA) {
    for (const [bondId, baseIds] of Object.entries(EXTRA_BOND_MEMBERS)) {
        const bond = act.bondInfoDict[bondId];
        if (!bond) continue;
        bond.chessIdList = bond.chessIdList || [];
        for (const base of baseIds) {
          for (const id of [base, base.replace(/_a$/, '_b')]) {
            if (!bond.chessIdList.includes(id)) bond.chessIdList.push(id);
          }
        }
      }

    }

  }
  // 【伊比利亚】干员的休整期特质：先塞进官方 garrisonDataDict（build-data 只从这里读），
  // 再由 chess 侧的 garrisonIds 指过来。两个方向都要做，只做一头就是静默失效。
  act.garrisonDataDict = act.garrisonDataDict || {};
  for (const [gid, spec] of Object.entries(CUSTOM_GARRISONS)) {
    if (act.garrisonDataDict[gid]) continue;
    act.garrisonDataDict[gid] = {
      ...spec,
      garrisonDesc: spec.desc,
      blackboard: spec.blackboard.map((e) => ({ ...e })),
    };
    added.push(gid);
  }
  // 把特质挂到对应干员的普通 / 精锐两条 chess 行上（charChessDataDict 可能已经被前面的
  // FIXED_CHESS 循环创建，也可能来自官方表）。
  for (const [charId, [gidNormal, gidElite]] of Object.entries(IBERIA_TRAIT_OF)) {
    for (const [chessId, rec] of Object.entries(act.charChessDataDict)) {
      const rec0 = act.charChessDataDict[chessId] || {};
      const cid = (act.charShopChessDatas[chessId] || {}).charId
        || rec0.charId
        // 精锐行没有 charShopChessDatas 条目：顺着 chessNormalIdLookupDict 回到普通行再取 charId
        || (act.charShopChessDatas[rec0.baseId || act.chessNormalIdLookupDict[chessId]] || {}).charId;
      if (cid !== charId) continue;
      const gid = rec && rec.isGolden ? gidElite : gidNormal;
      // 「每人恰好一条」：先把这一对（_a / _b）都清掉，再挂本行该有的那条。
      // 精锐行可能已经从普通行继承到 _a（build-data 的升级链会带过来），直接 push 会变成两条。
      rec.garrisonIds = (Array.isArray(rec.garrisonIds) ? rec.garrisonIds : []).filter((x) => x !== gidNormal && x !== gidElite);
      rec.garrisonIds.push(gid);
    }
  }
  // 召唤物的展示类型（HIDDEN：不手牌化，由技能直接生成）。表在 autoChessData（ctx.ac），不是赛季表。
  const tokenDicts = [act.shopStateTokenDict, ctx.ac && ctx.ac.shopStateTokenDict].filter(Boolean);
  for (const dict of tokenDicts) {
    for (const tokenId of Object.keys(CUSTOM_TOKENS)) {
      if (!dict[tokenId]) dict[tokenId] = { tokenId, tokenDisplayType: 'HIDDEN' };
    }
  }
  // 召唤物 character 记录
  for (const [tokenId, spec] of Object.entries(CUSTOM_TOKENS)) {
    if (chars[tokenId]) continue;
    chars[tokenId] = tokenChar(spec);
    added.push(tokenId);
    const owner = chars[spec.owner];
    if (owner) {
      owner.displayTokenDict = owner.displayTokenDict || {};
      owner.displayTokenDict[tokenId] = tokenId;
    }
  }
  // 官方 act3autochess 的两条盟约【乌萨斯】ursusShip /【莱塔尼亚】lethaniaShip 与 15 名新干员的棋子 / 特质 /
  // 召唤物：全部常量在 tools/act3-bonds.mjs（那边逐字照抄官方 V3_1 与 bonds.json）。放在最后调用，
  // 好让它看到上面已经建好的 FIXED_CHESS / IBERIA_CHESS 行与【伊比利亚】盟约。
  added.push(...applyAct3Bonds(ctx));
  return added;
}

/** 官方表里该角色是否真有 10 级技能数据（给测试/工具判断是否可用）。 */
export function hasOfficialRows(id) {
  const chars = load('character_table');
  const skills = load('skill_table');
  return !!(chars && chars[id] && (chars[id].skills || []).every((s) => !s || !s.skillId || (skills && skills[s.skillId])));
}
