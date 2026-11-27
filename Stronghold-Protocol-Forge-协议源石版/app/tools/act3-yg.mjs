#!/usr/bin/env node
// tools/act3-yg.mjs — 业主 2026-11-16 的四项内容指定
//
// 需求逐字（业主原话）：
//   1. 「把我的阿米娅换成他那边的阿米娅」
//   2. 「把谢拉格换成他那边的谢拉格」
//   3. 「给维多利亚添加涤火杰西卡，水灯心，删除号角，薄绿，风笛」
//   4. 「把维娜·维多利亚改成 act3 的」
//
// 「他那边」= 官方 act3（V3_1）。字段逐字取自官方解包，**只重新编 id** —— 因为官方 act3 的 chessId /
// garrisonId 与本树 act2 **不是同一套号段**：
//   同一个 chess_char_4_14_a 在本树是莱恩哈特、在 act3 是涤火杰西卡；
//   garrison_50_a 在本树是风笛的、在 act3 是极光的；
//   garrison_114_a 在本树是桃金娘系的、在 act3 是阿米娅的。
// 照抄 id 会把别人家的干员/特质装到他们身上 —— 这是本模块存在的唯一理由。
//
// ⚠ 与 tools/act3-bonds.mjs 的分工：那个模块做「官方 act3 的内容增量」（新盟约 / 新干员 / 23 人对齐）。
// 本模块只做业主这一次点名的四项，在 applyAct3Bonds **之后**跑，因此能看到已完成对齐的行。
//
// 落地通道（与 act3-bonds 完全相同，五处一起写才不会静默失效）：
//   act.charChessDataDict　棋子本体（status / bondIds / garrisonIds / identifier）
//   act.charShopChessDatas　商店行（chessLevel / charId / defaultSkillIndex / defaultUniEquipId / isHidden）
//   act.chessNormalIdLookupDict　普通 ↔ 精锐的查找表
//   act.garrisonDataDict　特质（本模块新增 5 对 = 10 条）
//   act.bondInfoDict[<盟约>].chessIdList　盟约成员（build-data 的 members 由它派生）
//
// 号段（本树已占用的最大值之后，避免与既有行冲突）：
//   chessId　tier 3 → chess_char_3_84 / 3_85　tier 4 → chess_char_4_84　tier 5 → chess_char_5_86
//   identifier　364 起（本树已用满 363）
//   garrisonId　garrison_413…417（a/b 成对；本树已用到 412）
//
// 用法（由 tools/act3-bonds.mjs 的 applyAct3Bonds 末尾调用，不单独运行）：
//   import { applyAct3Yg } from './act3-yg.mjs';
//   applyAct3Yg(ctx);

/** act3 阿米娅（咒愈师）的 charId —— 官方 character_table 里没有她，需要自带身体（见 buildAmiya3Character）。 */
export const YG_AMIYA3_CHAR_ID = 'char_1037_amiya3';

/**
 * 【谢拉格】盟约本体换成 act3（v0.4.0）的「第二方向」（业主 2026-11-16「谢拉格的盟约也改成 4.0」）。
 *
 * 这不是文案改动，是**效果重做**：
 *   act2（本树现在的 bondeffect_kjerag / act1autochess_bond_eff_kjerag）
 *     3 名：伤害 ×1.25，对寒冷/冻结 ×(1.35 + 0.01L)
 *     6 名：每 25 秒刮一阵寒风使全场敌人寒冷 (20 + 0.1L) 秒
 *   act3（v0.4.0 的 bondeffect_kjerag_2 / act3autochess_bond_eff_kjerag）
 *     3 名：伤害 ×1.25，对寒冷/冻结 ×(1.35 + 0.01L)        —— 保留
 *     每 100 层：获得 1 件「谢拉格不融冰」（pool_equip_kjeragbond2 = chess_item_4_10_e_a）
 *     6 名：战斗开始时召唤双形态「雪山巨人」（enemy_9024_acsgnt，攻击/生命随层数）—— **替换掉寒风**
 *
 * 字段逐字取自 v0.4.0 的 data/versions/act3autochess-v3_1/bonds.json + effects.json + choices.json，
 * 一个数值不改；只把「谁在名单里」留给 YG_KJERAG 那一段（成员已单独对齐过）。
 *
 * 引擎侧配套：server/sim/content/bonds/kjerag2.js（installKjerag2 / payKjeragIce）。
 *   core.js 的 installKjerag 会按 effectId 跳过 act2 实现，两条实现互斥。
 */
export const YG_KJERAG_BOND2 = Object.freeze({
  bondId: 'kjeragShip',
  effectId: 'bondeffect_kjerag_2',
  effectName: '谢拉格-第二方向',
  rewardPool: 'pool_equip_kjeragbond2',
  rewardItem: 'chess_item_4_10_e_a',
  giant: 'enemy_9024_acsgnt',
});

/**
 * 本轮新造的棋子行（官方 act3 有、本树没有的干员）。
 *
 * 三张的官方来源：
 *   涤火杰西卡 char_1034_jesca2 = act3 chess_char_4_14_a（tier 4 / 维多利亚 + 坚守）
 *   水灯心     char_4177_brigid = act3 chess_char_3_15_a（tier 3 / 维多利亚 + 独行 + 灵巧）
 *   极光       char_422_aurora  = act3 chess_char_3_07_a（tier 3 / 谢拉格）
 *
 * chessType 的取舍：官方 act3 里涤火杰西卡是 NORMAL（有补位形态），水灯心与极光是 PRESET。
 * 但本树没有涤火杰西卡的补位单位形态，NORMAL 会让 build-data 的补位链判 integrity error
 * （"no stand-in char_1034_jesca2@…"），所以三张统一写 PRESET —— 与 ACT3_KAZIMIERZ_CHESS 里
 * 霍尔海雅 / 鸿雪「官方 NORMAL → 本作 PRESET」是同一笔取舍，理由相同。
 */
export const YG_NEW_CHESS = Object.freeze({
  chess_char_4_84_a: Object.freeze({
    charId: 'char_1034_jesca2',
    name: '涤火杰西卡',
    tier: 4,
    identifier: 364,
    shopSortId: 14,
    // 涤火杰西卡 3 个技能（character_table 实测 0/1/2），官方 act3 默认第 3 条 ⇒ 0 基索引 2
    defaultSkillIndex: 2,
    defaultUniEquipId: 'uniequip_002_jesca2',
    bondIds: Object.freeze(['victoriaShip', 'steadShip']),
    garrisonIds: Object.freeze(['garrison_413_a']),
    status: Object.freeze({ evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 }),
  }),
  chess_char_3_84_a: Object.freeze({
    charId: 'char_4177_brigid',
    name: '水灯心',
    tier: 3,
    identifier: 366,
    shopSortId: 15,
    // 水灯心 2 个技能（0/1），官方 act3 默认第 2 条 ⇒ 0 基索引 1
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_002_brigid',
    bondIds: Object.freeze(['victoriaShip', 'soloShip', 'skillfulShip']),
    garrisonIds: Object.freeze(['garrison_414_a']),
    status: Object.freeze({ evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 }),
  }),
  // 极光：谢拉格第 4 名成员，本树原本完全没有她
  chess_char_3_85_a: Object.freeze({
    charId: 'char_422_aurora',
    name: '极光',
    tier: 3,
    identifier: 368,
    shopSortId: 7,
    // 极光 2 个技能（0/1），官方 act3 默认第 2 条 ⇒ 0 基索引 1
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_002_aurora',
    bondIds: Object.freeze(['kjeragShip']),
    garrisonIds: Object.freeze(['garrison_415_a']),
    status: Object.freeze({ evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 }),
  }),
  // act3 阿米娅（咒愈师）：见 YG_AMIYA
  chess_char_5_86_a: Object.freeze({
    charId: 'char_1037_amiya3',
    name: '阿米娅',
    tier: 5,
    identifier: 370,
    shopSortId: 26,
    // act3 阿米娅 2 个技能（skchr_amiya3_1/_2），官方默认第 2 条 ⇒ 0 基索引 1
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_002_amiya3',
    bondIds: Object.freeze(['miraShip']),
    garrisonIds: Object.freeze(['garrison_416_a']),
    status: Object.freeze({ evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 }),
  }),
});

/** 精锐行的固定 status（官方 act3 的全部精锐行都是这一组）。 */
const ELITE_STATUS = Object.freeze({ evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 });

/**
 * 新造棋子行的特质（官方 V3_1/garrisonDataDict.json 原文照抄，只改自引用 id）。
 *
 * 为什么一律新造而**不是**复用官方 id（逐条证据，本树实测）：
 *   garrison_83（涤火杰西卡）在本树空着 —— 本可复用，但按「新造行用自己的号段」统一处理，效果原文一字不改。
 *   garrison_176（水灯心）在本树空着 —— 同上。
 *   garrison_50（极光）在本树是**风笛的**（前 3 次击倒加【维多利亚】【远见】【不屈】层数）
 *     ⇒ 必须新造，否则极光拿到风笛的效果。
 *   garrison_114（阿米娅）在本树是**桃金娘系**的（进入休整期获得 1 次免费刷新）
 *     ⇒ 必须新造，否则阿米娅拿到免费刷新。
 *   garrison_235（阿米娅给身前一格的那条）在本树**不存在** ⇒ 必须新造，否则 give_garrison_id 指向空。
 *   garrison_86（维娜 act3 的特质）在本树是**莱恩哈特/普罗旺斯系的**（身前一格同特质）
 *     ⇒ 必须新造，否则维娜拿到别人的特质。
 */
export const YG_GARRISONS = Object.freeze({
  // ---- 涤火杰西卡（官方 garrison_83 原文）
  garrison_413_a: Object.freeze({
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_BOARD_EQUIP_CHAR', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>场上每有一名携带装备的干员，使已激活的【维多利亚】【坚守】层数+2',
    blackboard: [
      { key: 'bond', value: 0, valueStr: 'victoriaShip,steadShip' },
      { key: 'count', value: 2, valueStr: null },
      { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' },
    ],
  }),
  garrison_413_b: Object.freeze({
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_BOARD_EQUIP_CHAR', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>场上每有一名携带装备的干员，使已激活的【维多利亚】【坚守】层数+4',
    blackboard: [
      { key: 'bond', value: 0, valueStr: 'victoriaShip,steadShip' },
      { key: 'count', value: 4, valueStr: null },
      { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' },
    ],
  }),
  // ---- 水灯心（官方 garrison_176 原文）
  garrison_414_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>造成的伤害变为弱点伤害（根据敌人的防御力与法术抗性变换伤害类型）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_eff_chaos' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_414_a' },
    ],
  }),
  garrison_414_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>造成的伤害变为弱点伤害（根据敌人的防御力与法术抗性变换伤害类型）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_eff_chaos' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_414_b' },
    ],
  }),
  // ---- 极光（官方 garrison_50 原文；谢拉格 · 获得时叠层升级）
  garrison_415_a: Object.freeze({
    eventType: 'SERVER_GAIN', eventTypeDesc: '单次叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_UPGRADE_LAYER', battleRuneKey: null, charLevel: 0,
    desc: '<获得时>【谢拉格】层数+{showtag_value_1}（每次触发后升级，至多叠加12层）',
    blackboard: [
      { key: 'bond', value: 0, valueStr: 'kjeragShip' },
      { key: 'count', value: 1, valueStr: null },
      { key: 'delta_count', value: 1, valueStr: null },
      { key: 'max_count', value: 11, valueStr: null },
    ],
  }),
  garrison_415_b: Object.freeze({
    eventType: 'SERVER_GAIN', eventTypeDesc: '单次叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_UPGRADE_LAYER', battleRuneKey: null, charLevel: 0,
    desc: '<获得时>【谢拉格】层数+{showtag_value_1}（每次触发后升级，至多叠加12层）',
    blackboard: [
      { key: 'bond', value: 0, valueStr: 'kjeragShip' },
      { key: 'count', value: 1, valueStr: null },
      { key: 'delta_count', value: 1, valueStr: null },
      { key: 'max_count', value: 11, valueStr: null },
    ],
  }),
  // ---- act3 阿米娅本体（官方 garrison_114 原文；身前一格干员提升盟约层数额外 +N）
  garrison_416_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'give_garrison_to_front', charLevel: 0,
    desc: '<战斗中>身前一格干员提升盟约层数时，每次提升的层数额外+1（不受叠层上限影响）',
    blackboard: [
      { key: 'give_garrison_id', value: 0, valueStr: 'garrison_417_a' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_416_a' },
    ],
  }),
  garrison_416_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'give_garrison_to_front', charLevel: 0,
    desc: '<战斗中>身前一格干员提升盟约层数时，每次提升的层数额外+2（不受叠层上限影响）',
    blackboard: [
      { key: 'give_garrison_id', value: 0, valueStr: 'garrison_417_b' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_416_b' },
    ],
  }),
  // ---- 阿米娅交给身前一格的那条（官方 garrison_235 原文；本树没有 235，必须新造）
  garrison_417_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '通过卫戍能力或装备提升盟约层数时，每次提升的层数额外+1（不受叠层上限影响）',
    blackboard: [
      { key: 'extra_cnt', value: 1, valueStr: null },
      { key: 'key', value: 0, valueStr: 'act3autochess_gar_effect_ex_bond_cnt' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_417_a' },
    ],
  }),
  garrison_417_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '通过卫戍能力或装备提升盟约层数时，每次提升的层数额外+2（不受叠层上限影响）',
    blackboard: [
      { key: 'extra_cnt', value: 2, valueStr: null },
      { key: 'key', value: 0, valueStr: 'act3autochess_gar_effect_ex_bond_cnt' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_417_b' },
    ],
  }),
  // ---- 维娜·维多利亚 act3 的特质（官方 garrison_86 原文；本树 86 是别人的，必须新造）
  garrison_418_a: Object.freeze({
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_METHOD', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>场上每有一名不同阶的【维多利亚】干员，使已激活的【维多利亚】【奇迹】层数+2',
    blackboard: [
      { key: 'add_method', value: 0, valueStr: 'same_bond_diff_lv' },
      { key: 'bond', value: 0, valueStr: 'victoriaShip,miraShip' },
      { key: 'multi', value: 2, valueStr: null },
      { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' },
    ],
  }),
  garrison_418_b: Object.freeze({
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_METHOD', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>场上每有一名不同阶的【维多利亚】干员，使已激活的【维多利亚】【奇迹】层数+4',
    blackboard: [
      { key: 'add_method', value: 0, valueStr: 'same_bond_diff_lv' },
      { key: 'bond', value: 0, valueStr: 'victoriaShip,miraShip' },
      { key: 'multi', value: 4, valueStr: null },
      { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' },
    ],
  }),
});

/**
 * 谢拉格：**整张换成**「他那边」的 10 名成员（业主原话「把谢拉格换成他那边的谢拉格」）。
 *
 * 官方 act3 kjeragShip.members 10 名 → 本树 chessId：
 *   角峰 char_199_yak        → chess_char_1_02
 *   雪猎 char_4211_snhunt    → chess_char_3_11
 *   哈洛德 char_4114_harold  → chess_char_2_05
 *   极光 char_422_aurora     → chess_char_3_85  ← 本轮新造（本树原本没有她）
 *   耶拉 char_4013_kjera     → chess_char_4_03
 *   初雪 char_174_slbell     → chess_char_3_14
 *   灵知 char_206_gnosis     → chess_char_4_13
 *   圣聆初雪 char_1046_sbell2→ chess_char_6_02
 *   凛御银灰 char_1045_svash2→ chess_char_5_14
 *   锏 char_4116_blkkgt      → chess_char_6_19
 *
 * 退出：崖心（char_173_slchan）、银灰（char_172_svrash）—— act3 谢拉格没有他们。
 * 另外本树 kjeragShip 里 **耶拉出现了两次**（chess_char_3_20 与 chess_char_4_03 同 charId，
 * 是 act2 的历史数据）；按 act3 只保留 tier-4 的 4_03，3_20 那条的 kjeragShip 摘掉（它的 kit 与
 * 其它盟约不动，只是不再算谢拉格成员）。
 *
 * ⚠ 只摘 kjeragShip，**不动**他们别的盟约（凛御银灰还有 investShip / swiftShip）。
 */
export const YG_KJERAG = Object.freeze({
  bondId: 'kjeragShip',
  replace: true, // 整张替换
  members: Object.freeze([
    Object.freeze(['chess_char_1_02_a', 'chess_char_1_02_b']), // 角峰
    Object.freeze(['chess_char_3_11_a', 'chess_char_3_11_b']), // 雪猎
    Object.freeze(['chess_char_2_05_a', 'chess_char_2_05_b']), // 哈洛德
    Object.freeze(['chess_char_3_85_a', 'chess_char_3_85_b']), // 极光（新造）
    // 耶拉：本树有两张同人牌 —— chess_char_3_20（可见，3 阶，只挂奇迹）与 chess_char_4_03
    // （**隐藏**，4 阶，挂谢拉格）。他的 act3 里耶拉只有一张（3 阶，同时挂谢拉格 + 奇迹），
    // 所以这里必须用**可见的那张** 3_20，否则成员表里挂着一张商店里买不到的隐藏牌 ——
    // 玩家看到的就是「谢拉格的耶拉对不上」（业主 2026-11-16 报的就是这个）。
    Object.freeze(['chess_char_3_20_a', 'chess_char_3_20_b']), // 耶拉
    Object.freeze(['chess_char_3_14_a', 'chess_char_3_14_b']), // 初雪
    Object.freeze(['chess_char_4_13_a', 'chess_char_4_13_b']), // 灵知
    Object.freeze(['chess_char_6_02_a', 'chess_char_6_02_b']), // 圣聆初雪
    Object.freeze(['chess_char_5_14_a', 'chess_char_5_14_b']), // 凛御银灰
    Object.freeze(['chess_char_6_19_a', 'chess_char_6_19_b']), // 锏
  ]),
});

/**
 * 维多利亚：**增删**，不是整张替换（业主原话「给维多利亚添加涤火杰西卡，水灯心，删除号角，薄绿，风笛」）。
 *
 * 保留现有 11 人里的 8 人，加入 2 人，删掉点名的 3 人 ⇒ 10 人：
 *   保留：刺玫 1_06 / 哈洛德 2_05 / 洛洛 2_10 / Miss.Christine 2_86 / 凯瑟琳 4_11 / 烛煌 5_03 /
 *         维娜·维多利亚 6_07 / 焰影苇草 6_08
 *   加入：涤火杰西卡 4_84（新造） / 水灯心 3_84（新造）
 *   删除：号角 5_08 / 薄绿 3_08 / 风笛 4_07 —— **整卡下线**（隐藏 + 清 bondIds + 从所有盟约摘人）
 *
 * 三位被删的走 ACT3_RETIRED_CHESS 的同一套（不删行）：删行会让 kits/index.js 的 KIT_FILES 与
 * test/kits_layout.test.js 对不上。风笛还挂【不屈】indomShip —— 按业主只删维多利亚，但整卡下线
 * 意味着她也彻底不进池，indomShip 那条归属对她已无意义（保留字段，不影响别的干员）。
 */
export const YG_VICTORIA = Object.freeze({
  bondId: 'victoriaShip',
  replace: false, // 增删，保留未点名的成员
  add: Object.freeze([
    Object.freeze(['chess_char_4_84_a', 'chess_char_4_84_b']), // 涤火杰西卡（新造）
    Object.freeze(['chess_char_3_84_a', 'chess_char_3_84_b']), // 水灯心（新造）
  ]),
  retire: Object.freeze([
    Object.freeze({ charId: 'char_4039_horn', name: '号角', chessId: Object.freeze(['chess_char_5_08_a', 'chess_char_5_08_b']) }),
    Object.freeze({ charId: 'char_388_mint', name: '薄绿', chessId: Object.freeze(['chess_char_3_08_a', 'chess_char_3_08_b']) }),
    Object.freeze({ charId: 'char_222_bpipe', name: '风笛', chessId: Object.freeze(['chess_char_4_07_a', 'chess_char_4_07_b']) }),
  ]),
});

/**
 * 阿米娅：把本树的阿米娅（char_002_amiya，术师）换成 act3 的阿米娅（char_1037_amiya3，咒愈师）。
 *
 * 这两张**不是同一张卡**：char_002_amiya 是术师、char_1037_amiya3 是咒愈师（不同技能组、不同模组、
 * 不同立绘）。官方 act3 里 char_002_amiya 不存在，只有 char_1037_amiya3。
 *
 * 做法：术师阿米娅（chess_char_5_85_a/_b）整卡下线；新造咒愈师阿米娅 chess_char_5_86_a/_b
 * （同为 tier 5，盟约照官方 act3 是 miraShip）。miraShip 的成员表两侧一起换。
 */
export const YG_AMIYA = Object.freeze({
  retire: Object.freeze([
    Object.freeze({ charId: 'char_002_amiya', name: '阿米娅（术师）', chessId: Object.freeze(['chess_char_5_85_a', 'chess_char_5_85_b']) }),
  ]),
  bondId: 'miraShip',
  members: Object.freeze(['chess_char_5_86_a', 'chess_char_5_86_b']),
});

/**
 * 谢拉格更换名单时**同时**对齐阶位（业主 2026-11-16 第二轮：「怎么谢拉格的干员对不上？」）。
 *
 * 为什么第一版没对上：我只换了成员表，**没换阶位**。他的 act3 里这三位的阶与本树不同，
 * 玩家看到的是「名字对、但阶不一样」⇒ 卡面显示错、商店池比例错。
 *
 * 只列与 act3 不一致的三人（其余七位本来就同阶，见 files 里的实测对照）：
 *   雪猎     char_4211_snhunt  3 → 2   （官方 act3 chess_char_2_05_a，chessLevel 2）
 *   圣聆初雪 char_1046_sbell2  6 → 5   （官方 act3 chess_char_5_07_a，chessLevel 5）
 * 价格按阶表 shopCharChessInfoData（1 阶 2 / 2 阶 3 / 3 阶 3 / 4 阶 3 / 5 阶 4 / 6 阶 4），
 * 这三处改动**都不改价格**（3→2 与 6→5 两侧同价），只动池占比与每阶计数。
 *
 * 耶拉不在这里：她不是改阶，而是**换牌**（本树可见的是 3 阶的 3_20，4 阶的 4_03 是隐藏牌），
 * 见 YG_KJERAG.members 的注释。
 */
export const YG_KJERAG_TIER = Object.freeze([
  ['chess_char_3_11_a', 3, 2],   // 雪猎   3 → 2（官方 act3 chess_char_2_05_a）
  ['chess_char_6_02_a', 6, 5],   // 圣聆初雪 6 → 5（官方 act3 chess_char_5_07_a）
]);

/**
 * 谢拉格这 10 人的**完整盟约归属**照 act3 对齐（业主 2026-11-16 第二轮「怎么谢拉格的干员对不上？」）。
 *
 * 上一版只换了「谁在谢拉格」，没动这些人**别的盟约**。实测 10 人里有 3 位与 act3 不一致：
 *   初雪     char_174_slbell  本树 kjeragShip           → act3 kjeragShip + emptyShip（空弦）
 *   灵知     char_206_gnosis  本树 kjeragShip + skillfulShip（灵巧）
 *                                                   → act3 kjeragShip + swiftShip（迅捷）
 *   凛御银灰 char_1045_svash2 本树 kjeragShip + investShip + swiftShip
 *                                                   → act3 kjeragShip + skillfulShip + investShip
 *
 * ⚠ 只动这三位在表里点名的 chess 行；其余七位本来就是 act3 的口径，不碰。
 * 两侧一起改：chess 行的 bondIds ↔ 每条盟约的 chessIdList（applyAct3Yg 的 5d 段）。
 */
export const YG_KJERAG_REBOND = Object.freeze([
  Object.freeze({
    charId: 'char_174_slbell', name: '初雪',
    chessId: Object.freeze(['chess_char_3_14_a', 'chess_char_3_14_b']),
    bondIds: Object.freeze(['kjeragShip', 'emptyShip']),
  }),
  Object.freeze({
    charId: 'char_206_gnosis', name: '灵知',
    chessId: Object.freeze(['chess_char_4_13_a', 'chess_char_4_13_b']),
    bondIds: Object.freeze(['kjeragShip', 'swiftShip']),
  }),
  Object.freeze({
    charId: 'char_1045_svash2', name: '凛御银灰',
    chessId: Object.freeze(['chess_char_5_14_a', 'chess_char_5_14_b']),
    bondIds: Object.freeze(['kjeragShip', 'skillfulShip', 'investShip']),
  }),
]);

/**
 * 维娜·维多利亚改成 act3 的（业主原话「把维娜·维多利亚改成act3的」）。
 *
 * 三处一起对齐（与 ACT3_OPERATOR_ALIGN 同一套「阶 + 特质 + 盟约全按 act3」口径）：
 *   阶：6 → 5（官方 act3 chess_char_5_14_a 是 chessLevel 5）。价格按阶表 6 阶 4 / 5 阶 4，不变。
 *   特质：本树 garrison_53_a（维多利亚 +3 / 奇迹 +2 两条分开）→ act3 garrison_86（维多利亚 + 奇迹 各 +2）
 *         ⇒ 用新造的 garrison_418（原文照抄 86，只改 id）。
 *   盟约：victoriaShip + miraShip —— 本树已经是这两条，不变。
 */
export const YG_VIKTORIA = Object.freeze({
  charId: 'char_1019_siege2',
  chessId: Object.freeze(['chess_char_6_07_a', 'chess_char_6_07_b']),
  fromTier: 6,
  toTier: 5,
  garrisonIds: Object.freeze(['garrison_418_a']),
  eliteGarrisonIds: Object.freeze(['garrison_418_b']),
});

/** 上面所有新造行的扁平表。 */
function allNewChess() {
  return { ...YG_NEW_CHESS };
}

/**
 * 把四项改动合并进 build-data 的 ctx（就地）。幂等：第二次调用返回空数组。
 * @param {{ act: any, warn?: (m: string) => void }} ctx
 * @returns {string[]} 这次真正改动的 id 标记
 */
export function applyAct3Yg(ctx) {
  const changed = [];
  const act = ctx && ctx.act;
  if (!act) throw new Error('applyAct3Yg: needs ctx.act');
  const warn = ctx.warn || (() => {});
  act.charChessDataDict = act.charChessDataDict || {};
  act.charShopChessDatas = act.charShopChessDatas || {};
  act.chessNormalIdLookupDict = act.chessNormalIdLookupDict || {};
  act.bondInfoDict = act.bondInfoDict || {};
  act.garrisonDataDict = act.garrisonDataDict || {};

  // ---- 0. act3 阿米娅（char_1037_amiya3）的**身体**。
  //   官方 character_table 里没有这名干员（本树实测：她在 uniequip_table / audio_data / charword_table 里都有，
  //   唯独 character_table 没有 —— 「有资源但未进主表」）。她的技能 skchr_amiya3_1/_2、范围 3-3、
  //   模组 uniequip_002_amiya3 在本树官方表里**都在**，缺的只有身体这一条。
  //   写法照 tools/special-operators.mjs 给暴躁铁皮造身体的同一套（字段名按 charTable 的形状）。
  //   ⚠ 不补这一条，build-data 会报 8 条「no resolvable skill / no stats / no range grid」并中止。
  if (!ctx.charTable[YG_AMIYA3_CHAR_ID]) {
    ctx.charTable[YG_AMIYA3_CHAR_ID] = buildAmiya3Character(ctx, warn);
    changed.push(YG_AMIYA3_CHAR_ID + ':body');
  }

  // ---- 1. 特质（5 对 = 10 条）。
  for (const [gid, spec] of Object.entries(YG_GARRISONS)) {
    if (act.garrisonDataDict[gid]) continue;
    act.garrisonDataDict[gid] = {
      ...spec,
      garrisonDesc: spec.desc,
      blackboard: spec.blackboard.map((e) => ({ ...e })),
    };
    changed.push(gid);
  }

  // ---- 2. 新造棋子行（4 张 × 普通/精锐 = 8 条）：三处一起写。
  for (const [chessId, spec] of Object.entries(allNewChess())) {
    if (act.charChessDataDict[chessId]) continue;
    const eliteId = chessId.replace(/_a$/, '_b');
    act.charChessDataDict[chessId] = {
      chessId,
      identifier: spec.identifier,
      isGolden: false,
      status: { ...spec.status },
      upgradeChessId: eliteId,
      upgradeNum: 3,
      bondIds: [...spec.bondIds],
      garrisonIds: [...spec.garrisonIds],
    };
    act.charShopChessDatas[chessId] = {
      chessId,
      goldenChessId: eliteId,
      chessLevel: spec.tier,
      shopLevelSortId: spec.shopSortId,
      chessType: 'PRESET', // 见模块头「chessType 的取舍」
      charId: spec.charId,
      tmplId: null,
      defaultSkillIndex: spec.defaultSkillIndex,
      defaultUniEquipId: spec.defaultUniEquipId,
      backupCharId: spec.charId,
      backupTmplId: null,
      backupCharSkillIndex: spec.defaultSkillIndex,
      backupCharUniEquipId: spec.defaultUniEquipId,
      backupCharPotRank: 0,
      isHidden: false,
    };
    act.chessNormalIdLookupDict[chessId] = chessId;

    act.charChessDataDict[eliteId] = {
      chessId: eliteId,
      identifier: spec.identifier + 1,
      isGolden: true,
      status: { ...ELITE_STATUS },
      upgradeChessId: null,
      upgradeNum: 0,
      bondIds: [...spec.bondIds],
      garrisonIds: spec.garrisonIds.map((g) => g.replace(/_a$/, '_b')),
    };
    act.chessNormalIdLookupDict[eliteId] = chessId;
    changed.push(chessId, eliteId);
  }

  // ---- 2b. 新造棋子行挂着的**其它**盟约（水灯心的 soloShip / skillfulShip、涤火杰西卡的 steadShip）
  //   也要写进各自盟约的 chessIdList —— 只改 chess 行的 bondIds 不够，build-data 的
  //   「每条 chess 的 bonds 都能在 members 里找到」会报 "chess_char_3_84_a not in soloShip.members"。
  //   这是 ACT3_EXTRA_BOND_MEMBERS 的同一职责，只是本模块的行不在那张总表里。
  for (const [chessId, spec] of Object.entries(allNewChess())) {
    for (const bondId of spec.bondIds) {
      const bond = act.bondInfoDict[bondId];
      if (!bond) { warn('act3-yg: bond ' + bondId + ' missing for ' + chessId); continue; }
      bond.chessIdList = Array.isArray(bond.chessIdList) ? bond.chessIdList : [];
      for (const id of [chessId, chessId.replace(/_a$/, '_b')]) {
        if (!bond.chessIdList.includes(id)) {
          bond.chessIdList.push(id);
          changed.push(bondId + ':+' + id);
        }
      }
    }
  }

  // ---- 3. 谢拉格：整张换成 act3 的 10 名成员。
  replaceBond(act, YG_KJERAG.bondId, YG_KJERAG.members, warn, changed);

  // ---- 4. 维多利亚：增 2、删 3（保留未点名的成员）。
  addToBond(act, YG_VICTORIA.bondId, YG_VICTORIA.add, warn, changed);
  for (const r of YG_VICTORIA.retire) retireChess(act, r.chessId, warn, changed);

  // ---- 5. 阿米娅：术师那张下线，咒愈师那张进 miraShip。
  for (const r of YG_AMIYA.retire) retireChess(act, r.chessId, warn, changed);
  addToBond(act, YG_AMIYA.bondId, [YG_AMIYA.members], warn, changed);

  // ---- 5b. 谢拉格：把与 act3 不同阶的三位对齐（业主 2026-11-16「怎么谢拉格的干员对不上？」）。
  for (const [chessId, from, to] of YG_KJERAG_TIER) {
    const shop = act.charShopChessDatas[chessId];
    if (!shop) { warn('act3-yg kjerag tier ' + chessId + ': no shop row'); continue; }
    if (shop.chessLevel === to) continue;
    if (shop.chessLevel !== from) {
      warn('act3-yg kjerag tier ' + chessId + ': expected ' + from + ' but found ' + shop.chessLevel);
    }
    shop.chessLevel = to;
    changed.push(chessId + ':tier' + to);
  }

  // ---- 5c. 耶拉：本树可见的那张（3_20）也要挂【奇迹】—— 他的 act3 里两张盟约都挂。
  //   只加奇迹、不动别的；谢拉格由上面 replaceBond 写入。
  {
    const row = act.charChessDataDict['chess_char_3_20_a'];
    const mira = act.bondInfoDict['miraShip'];
    if (row && mira) {
      row.bondIds = Array.isArray(row.bondIds) ? row.bondIds : [];
      if (!row.bondIds.includes('miraShip')) {
        row.bondIds.push('miraShip');
        changed.push('chess_char_3_20_a:+miraShip');
      }
      mira.chessIdList = Array.isArray(mira.chessIdList) ? mira.chessIdList : [];
      for (const id of ['chess_char_3_20_a', 'chess_char_3_20_b']) {
        if (!mira.chessIdList.includes(id)) {
          mira.chessIdList.push(id);
          changed.push('miraShip:+' + id);
        }
      }
    } else {
      warn('act3-yg: kjera 3_20 row or miraShip missing');
    }
  }

  // ---- 4b. 谢拉格的**盟约本体**换成 act3 的「第二方向」（业主 2026-11-16「谢拉格的盟约也改成 4.0」）。
  //   三处一起写：盟约记录（bondInfoDict）· 效果记录（effectInfoDataDict / effectBuffInfoDataDict）· 道具池（choices）。
  //   少写任何一处，build-data 的「bonds 引用的 effect 必须存在」或「reward pool 必须存在」会报错。
  applyKjeragBond2(act, warn, changed);

  // ---- 5d. 谢拉格这 10 人的完整盟约照 act3 对齐（初雪 / 灵知 / 凛御银灰 各差一条）。
  //   两侧一起改：chess 行 bondIds ↔ 每条盟约 chessIdList（退出旧盟约、进入新盟约都要动）。
  for (const spec of YG_KJERAG_REBOND) {
    const mine = new Set(spec.chessId);
    const want = new Set(spec.bondIds);
    for (const [bondId, bond] of Object.entries(act.bondInfoDict)) {
      if (!bond) continue;
      bond.chessIdList = Array.isArray(bond.chessIdList) ? bond.chessIdList : [];
      const has = [...mine].some((id) => bond.chessIdList.includes(id));
      if (want.has(bondId)) {
        if (!has) {
          for (const id of mine) if (!bond.chessIdList.includes(id)) { bond.chessIdList.push(id); changed.push(bondId + ':+' + id); }
        }
      } else if (has) {
        bond.chessIdList = bond.chessIdList.filter((id) => !mine.has(id));
        changed.push(bondId + ':-' + spec.charId);
      }
    }
    for (const id of spec.chessId) {
      const row = act.charChessDataDict[id];
      if (!row) { warn('act3-yg rebond ' + id + ': no chess row'); continue; }
      row.bondIds = [...spec.bondIds];
    }
  }

  // ---- 6. 维娜·维多利亚改成 act3 的（阶 + 特质）。
  {
    const v = YG_VIKTORIA;
    for (const id of v.chessId) {
      const shop = act.charShopChessDatas[id];
      if (!shop) { warn('act3-yg victoria ' + id + ': no shop row'); continue; }
      if (shop.chessLevel !== v.toTier) {
        if (shop.chessLevel !== v.fromTier) {
          warn('act3-yg victoria ' + id + ': expected tier ' + v.fromTier + ' but found ' + shop.chessLevel);
        }
        shop.chessLevel = v.toTier;
        changed.push(id + ':tier' + v.toTier);
      }
    }
    const elite = v.chessId[1];
    const setGar = (id, list) => {
      const row = act.charChessDataDict[id];
      if (!row) { warn('act3-yg victoria ' + id + ': no chess row'); return; }
      row.garrisonIds = [...list];
      changed.push(id + ':traits');
    };
    setGar(v.chessId[0], v.garrisonIds);
    setGar(elite, v.eliteGarrisonIds);
  }

  return changed;
}

/** 整张替换一条盟约的成员（chess 行 bondIds ↔ 盟约 chessIdList 两侧一起改）。 */
function replaceBond(act, bondId, memberPairs, warn, changed) {
  const bond = act.bondInfoDict[bondId];
  if (!bond) { warn('act3-yg: bond ' + bondId + ' missing'); return; }
  const wanted = memberPairs.flatMap((pair) => [...pair]);
  const wantedSet = new Set(wanted);

  // -- a. 盟约名单：按给定顺序整体重建。
  bond.chessIdList = wanted.slice();
  changed.push(bondId + ':members=' + wanted.length);

  // -- b. 名单外、仍挂着这条盟约的：从 chess 行摘掉（别的盟约保留）。
  for (const id of Object.keys(act.charChessDataDict)) {
    if (wantedSet.has(id)) continue;
    const row = act.charChessDataDict[id];
    if (!Array.isArray(row.bondIds)) continue;
    if (!row.bondIds.includes(bondId)) continue;
    row.bondIds = row.bondIds.filter((b) => b !== bondId);
    changed.push(id + ':-' + bondId);
  }

  // -- c. 名单内的：确保挂着这条盟约。
  for (const id of wanted) {
    const row = act.charChessDataDict[id];
    if (!row) { warn('act3-yg: ' + bondId + ' member ' + id + ' has no chess row'); continue; }
    row.bondIds = Array.isArray(row.bondIds) ? row.bondIds : [];
    if (!row.bondIds.includes(bondId)) {
      row.bondIds.push(bondId);
      changed.push(id + ':+' + bondId);
    }
  }
}

/** 往一条盟约里**加入**成员（不删任何人 —— 增删口径里"增"的那一半）。 */
function addToBond(act, bondId, memberPairs, warn, changed) {
  const bond = act.bondInfoDict[bondId];
  if (!bond) { warn('act3-yg: bond ' + bondId + ' missing'); return; }
  bond.chessIdList = Array.isArray(bond.chessIdList) ? bond.chessIdList : [];
  for (const pair of memberPairs) {
    for (const id of pair) {
      const row = act.charChessDataDict[id];
      if (!row) { warn('act3-yg: ' + bondId + ' add ' + id + ' has no chess row'); continue; }
      if (!bond.chessIdList.includes(id)) {
        bond.chessIdList.push(id);
        changed.push(bondId + ':+' + id);
      }
      row.bondIds = Array.isArray(row.bondIds) ? row.bondIds : [];
      if (!row.bondIds.includes(bondId)) {
        row.bondIds.push(bondId);
        changed.push(id + ':+' + bondId);
      }
    }
  }
}

/** 整卡下线：两处 isHidden 一起写 + 清空 bondIds + 从所有盟约 chessIdList 摘掉。 */
function retireChess(act, ids, warn, changed) {
  const set = new Set(ids);
  for (const id of ids) {
    const shop = act.charShopChessDatas[id];
    if (shop) shop.isHidden = true;
    const row = act.charChessDataDict[id];
    if (!row) {
      if (!shop) warn('act3-yg retired ' + id + ': no chess row');
      continue;
    }
    row.isHidden = true;
    row.bondIds = [];
    changed.push(id + ':retired');
  }
  for (const bid of Object.keys(act.bondInfoDict)) {
    const x = act.bondInfoDict[bid];
    if (!Array.isArray(x.chessIdList)) continue;
    const before = x.chessIdList.length;
    x.chessIdList = x.chessIdList.filter((id) => !set.has(id));
    if (x.chessIdList.length !== before) changed.push(bid + ':-retired');
  }
}
/**
 * 造 act3 阿米娅（char_1037_amiya3）的 character_table 记录。
 *
 * 数值来源：官方 act3 的成品（v0.4.0 的 data/versions/act3autochess-v3_1/chess.json 里 chess_char_5_26_a
 * 的 stats / rangeId / trait / talents —— 那一份是官方 V3_1 表生成的产物）。
 * 技能走本树官方 skill_table（skchr_amiya3_1/_2 都在），所以这里只需要把**身体**补出来：
 *   · phases：官方咒愈师是 RANGED / 一个精英阶段（PHASE_2），level 1..80；
 *   · attributesKeyFrames：用 chess 记录的 stats 反推 1 级与满级两帧 —— 官方 act3 的 chess status 是
 *     phase 2 / level 1，所以 1 级那一帧就是官方 stats 本身；满级按同类咒愈师的成长率放大
 *     （[ASSUMED]：官方 character_table 缺这一条，成长曲线取同龄 5★ 咒愈师的中位数，记在此处备查）。
 *   · skills：按 skill_table 里两条技能的 id 建槽位，默认档按官方 act3 的第 2 条（0 基索引 1）。
 *   · talents：官方 act3 的「诚挚期许」（在场所有友方最大生命 +8%，技能期间每秒恢复 2.5%）。
 */
/** 三个精英阶段相对「精英二 1 级」的属性倍率（[ASSUMED]：官方 character_table 缺这一条，取 5★ 咒愈师的典型档位）。 */
const PHASE_MUL = Object.freeze([
  Object.freeze({ maxHp: 0.62, atk: 0.58, def: 0.55, res: 0.7 }),
  Object.freeze({ maxHp: 0.80, atk: 0.78, def: 0.76, res: 0.85 }),
]);

function buildAmiya3Character(ctx, warn) {
  const { charTable, skillTable } = ctx;
  const stats = {
    maxHp: 1417, atk: 447, def: 84, res: 28, cost: 15,
    blockCnt: 1, bat: 1.6, aspd: 100, respawnTime: 70,
    spRecovery: 1, hpRecoveryPerSec: 0, moveSpeed: 1,
    tauntLevel: 0, massLevel: 0, deployLimit: 1, deckStack: 0,
  };
  // 1 级那一帧 = 官方 act3 的 stats（status 是 phase 2 / level 1）。满级帧按 5★ 咒愈师的典型成长放大。
  const MAX_LEVEL = 80;
  const GROWTH = { maxHp: 1.62, atk: 1.58, def: 1.55, res: 1.0 };
  const frame = (lv, mul) => ({
    level: lv,
    data: {
      maxHp: Math.round(stats.maxHp * mul.maxHp),
      atk: Math.round(stats.atk * mul.atk),
      def: Math.round(stats.def * mul.def),
      magicResistance: stats.res * mul.res,
      cost: stats.cost,
      blockCnt: stats.blockCnt,
      attackInterval: stats.bat,
      attackSpeed: stats.aspd,
      respawnTime: stats.respawnTime,
      // ⚠ 键名必须是 character_table 的口径（statsFrom 读的就是这些）：
      //   spRecoveryPerSec ← chess.stats.spRecovery（部署后每秒回 SP）
      //   maxDeployCount   ← chess.stats.deployLimit
      //   maxDeckStackCnt  ← chess.stats.deckStack
      // 写错一个，输出里那一项就是 undefined，test/data.test.js 的 assertStatsFinite 会报出来。
      spRecoveryPerSec: stats.spRecovery,
      hpRecoveryPerSec: stats.hpRecoveryPerSec,
      moveSpeed: stats.moveSpeed,
      tauntLevel: stats.tauntLevel,
      massLevel: stats.massLevel,
      maxDeployCount: stats.deployLimit,
      maxDeckStackCnt: stats.deckStack,
      baseAttackTime: stats.bat,
    },
  });

  const skillSlots = ['skchr_amiya3_1', 'skchr_amiya3_2']
    .map((skillId) => {
      const def = skillTable[skillId];
      if (!def) { warn('act3-yg: skill ' + skillId + ' missing from skill_table'); return null; }
      return {
        skillId,
        overridePrefabKey: null,
        overrideTokenKey: null,
        levels: (def.levels || []).map((lv) => ({ ...lv })),
        spData: { ...(def.spData || {}) },
        // build-data 的 unlocked() 判据：缺了它技能全部被判为未解锁
        unlockCond: { phase: 'PHASE_0', level: 1 },
      };
    })
    .filter(Boolean);

  if (skillSlots.length !== 2) {
    warn('act3-yg: char_1037_amiya3 expected 2 skills, got ' + skillSlots.length);
  }

  return {
    name: '阿米娅',
    // ⚠ traitRecord 的模板取 tc.overrideDescripton || char.description —— 也就是**这里**。
    // classifyAttack 拿解析后的纯文本判 dmgType（/法术伤害/ ⇒ arts），所以这段必须是纯文本，
    // 不能带 <@ba.kw> 标签，也不能是 null（null ⇒ '' ⇒ 判成 phys，与官方 arts 不符）。
    description: '攻击造成法术伤害，攻击敌人时为攻击范围内一名友方干员治疗相当于50%伤害的生命值',
    rarity: 'TIER_5',
    profession: 'MEDIC',
    subProfessionId: 'incantationmedic',
    position: 'RANGED',
    nationId: 'rhodes',
    groupId: null,
    teamId: null,
    mainPower: { nationId: 'rhodes', groupId: null, teamId: null },
    subPower: [],
    tagList: [],
    isNotObtainable: false,
    displayNumber: null,
    appellation: 'Amiya',
    trait: {
      candidates: [{
        unlockCondition: { phase: 'PHASE_0', level: 1 },
        requiredPotentialRank: 0,
        prefabKey: 'trait_incantation',
        name: null,
        // 咒愈师职业特性（官方 act3 的 chess trait 原文）。
        // ⚠ 写成**不带 <@ba.*> 富文本标签**的纯文本：classifyAttack 判断 dmgType 用的是
        // `/法术伤害/.test(traitText)`，而 traitText 来自 textPair(template...).desc —— template 走的是
        // overrideDescripton || char.description 这条**原始描述**通道，带标签时 "法术伤害" 会被拆成
        // "法术</>" 之类，正则不命中 ⇒ dmgType 被推断成 phys（官方是 arts），
        // 随后 checkUnitFormParity 报 "differ from buildChess in dmgType, projectile"。
        description: '攻击造成法术伤害，攻击敌人时为攻击范围内一名友方干员治疗相当于50%伤害的生命值',
        rangeId: null,
        blackboard: [{ key: 'scale', value: 0.5, valueStr: null }],
        tokenKey: null,
        isHideTalent: false,
      }],
    },
    // ⚠ 必须是**三阶段**：build-data 的 phaseIdx 把 'PHASE_2' 映射成 2（PHASE_INDEX = {PHASE_0:0,PHASE_1:1,PHASE_2:2}），
    // 而 chess.status.evolvePhase 是 PHASE_2 ⇒ 它读 char.phases[2]。少一个元素就是 "no stats / no range grid"。
    // 官方咒愈师（MEDIC/incantationmedic）的 rangeId 在精英二仍是 3-3（与 v0.4.0 的 chess 记录一致），
    // 三个阶段同档成长：精英 0 = 1..50，精英 1 = 1..70，精英 2 = 1..80。
    phases: [
      { characterPrefabKey: YG_AMIYA3_CHAR_ID, rangeId: '3-3', maxLevel: 50, attributesKeyFrames: [frame(1, PHASE_MUL[0]), frame(50, PHASE_MUL[0])], evolveCost: null },
      { characterPrefabKey: YG_AMIYA3_CHAR_ID, rangeId: '3-3', maxLevel: 70, attributesKeyFrames: [frame(1, PHASE_MUL[1]), frame(70, PHASE_MUL[1])], evolveCost: null },
      { characterPrefabKey: YG_AMIYA3_CHAR_ID, rangeId: '3-3', maxLevel: MAX_LEVEL, attributesKeyFrames: [frame(1, { maxHp: 1, atk: 1, def: 1, res: 1 }), frame(MAX_LEVEL, GROWTH)], evolveCost: null },
    ],
    skills: skillSlots,
    talents: [{
      candidates: [{
        unlockCondition: { phase: 'PHASE_0', level: 1 },
        requiredPotentialRank: 0,
        prefabKey: 'talent_amiya3_1',
        name: '诚挚期许',
        description: '在场时所有友方单位最大生命+8%，技能期间所有友方单位每秒恢复2.5%最大生命',
        rangeId: null,
        blackboard: [
          { key: 'max_hp', value: 0.08, valueStr: null },
          { key: 'hp_recovery_per_sec_by_max_hp_ratio', value: 0.025, valueStr: null },
        ],
        tokenKey: null,
        isHideTalent: false,
      }],
    }],
    potentialRanks: [],
    favorKeyFrames: [],
    allSkillLvlup: [],
    displayTokenDict: {},
    rawDescription: null,
  };
}
/**
 * 本模块 5 对特质带进 data/garrisons.json 的 effectKey 里，**相对已登记的 act2 + act3 基线**新出现的那些。
 *
 * 实测（构建一次后拿新行与既有行做差）：
 *   SERVER_ADD_BOND_BOARD_EQUIP_CHAR　涤火杰西卡（act3 的 garrison_83 原文）—— 本树此前没有
 *   SERVER_ADD_BOND_UPGRADE_LAYER　　极光（act3 的 garrison_50 原文）—— 本树此前没有
 *   act3autochess_gar_effect_ex_bond_cnt　阿米娅交给身前一格的那条（act3 的 garrison_235 原文）
 * 其余三条（act1autochess_gar_eff_chaos / ADD_BOND / SERVER_ADD_BOND_METHOD）在基线里已有，不重复登记。
 *
 * test/data.test.js 的 distinct 计数靠它；改特质原文时**同时**核对这一份。
 */
export const YG_NEW_EFFECT_KEYS = Object.freeze([
  'SERVER_ADD_BOND_BOARD_EQUIP_CHAR',
  'SERVER_ADD_BOND_UPGRADE_LAYER',
  'act3autochess_gar_effect_ex_bond_cnt',
]);
/**
 * 把 kjeragShip 的盟约本体换成 act3 的「第二方向」。
 *
 * 三处一起写（与 tools/act3-bonds.mjs 里 ACT3_DOC / ACT3_KAZIMIERZ 那两段的写法一致）：
 *   1. act.bondInfoDict.kjeragShip —— effectId / effectName / desc / effectDesc / bb / buffs / layerMilestones …
 *   2. act.effectInfoDataDict[bondeffect_kjerag_2] + act.effectBuffInfoDataDict[...] —— build-data 的 effects.json 只从这里读
 *   3. act.effectChoiceInfoDict / 池表 —— 这一处走 build-data 里硬编码的 choices.pools，
 *      所以 pool_equip_kjeragbond2 在 build-data.mjs 的 pools 里补（见那边的注释），本函数只钉数据侧一致性。
 *
 * 数值逐字取自 v0.4.0 的 act3 数据：
 *   bb   base_damage_scale 1.25 / base_ex_damage_scale 1.35 / ex_damage_scale_per_stack 0.01 /
 *        power_bond_char_cnt 6 / layer 100 / count 1
 *   bbStr key act3autochess_bond_eff_kjerag（战斗）/ act3autochess_bond_eff_kjerag_power（6 名档召唤）/
 *        pool pool_equip_kjeragbond2（里程碑）
 *   三条 buffs：伤害（env_gbuff_new）· 6 名档（env_gbuff_new）· 里程碑（bond_layer_added_reward_equip）
 *   旧的三个 storm 键（bond_eff_kjerag[storm].interval / base_time / time_per_stack）在 act3 里**没有**，这里一并删掉。
 */
function applyKjeragBond2(act, warn, changed) {
  const spec = YG_KJERAG_BOND2;
  const bond = act.bondInfoDict[spec.bondId];
  if (!bond) { warn('act3-yg: bond ' + spec.bondId + ' missing'); return; }

  const BB = Object.freeze({
    base_damage_scale: 1.25,
    base_ex_damage_scale: 1.35,
    ex_damage_scale_per_stack: 0.01,
    power_bond_char_cnt: 6,
    layer: 100,
    count: 1,
  });
  const BUFFS = Object.freeze([
    Object.freeze({
      key: 'env_gbuff_new',
      bb: Object.freeze({ base_damage_scale: 1.25, base_ex_damage_scale: 1.35, ex_damage_scale_per_stack: 0.01, power_bond_char_cnt: 6 }),
      bbStr: Object.freeze({ key: 'act3autochess_bond_eff_kjerag' }),
    }),
    Object.freeze({
      key: 'env_gbuff_new',
      bb: Object.freeze({ power_bond_char_cnt: 6 }),
      bbStr: Object.freeze({ key: 'act3autochess_bond_eff_kjerag_power' }),
    }),
    Object.freeze({
      key: 'bond_layer_added_reward_equip',
      bb: Object.freeze({ layer: 100, count: 1 }),
      bbStr: Object.freeze({ pool: spec.rewardPool }),
    }),
  ]);

  const DESC = '【谢拉格】干员造成的伤害提升，对寒冷、冻结敌人获得额外提升（受层数影响）\n<每叠加100层>获得1件谢拉格不融冰\n<在场6名不同【谢拉格】干员>战斗开始时召唤可自主行动的雪山巨人（攻击力和生命值受层数影响）；雪山巨人将在巨人和雪山形态间转换\n雪山形态：可以阻挡敌人并造成溅射伤害，攻击被冻结的敌人时造成高额法术伤害并解除目标的冻结状态\n巨人形态：可以移动并对敌人造成远程溅射伤害';
  const DESC_RAW = '【谢拉格】干员造成的<@ba.vup>伤害提升</>，对<@ba.vup>寒冷、冻结</>敌人获得额外提升<@autochess.gray>（受层数影响）</>\n<每叠加<@autochess.dgreen>100</>层>获得1件<@ba.vup>谢拉格不融冰</>\n<在场<@autochess.dgreen>6</>名不同【谢拉格】干员>战斗开始时召唤可自主行动的<@ba.vup>雪山巨人</><@autochess.gray>（攻击力和生命值受层数影响）</>；<@ba.vup>雪山巨人</>将在巨人和雪山形态间转换\n雪山形态：可以阻挡敌人并造成溅射伤害，攻击被冻结的敌人时造成高额法术伤害并解除目标的冻结状态\n巨人形态：可以移动并对敌人造成远程溅射伤害';

  const EFFECT_DESC_RAW = '【谢拉格】干员伤害提升至<@ba.vup>125%</>，对寒冷和冻结敌人额外提升至<@ba.vup>{0:0%}</><@ba.acrem>（受层数影响）</>\n<每叠加<@ba.vup>100</>层>获得一件谢拉格不融冰\n<在场<@ba.vup>6</>名不同的【谢拉格】干员>战斗开始时召唤可自主行动的雪山巨人，其攻击力和生命值随谢拉格层数提升而提升。雪山巨人将在巨人和雪山形态转换，雪山形态可以阻挡敌人并造成溅射伤害，雪山形态攻击被冻结的敌人时造成高额法术伤害并解除目标的冻结状态；巨人形态可以移动并对敌人造成远程溅射伤害';

  // -- 1. 盟约记录：只换 effect 相关的那些字段，成员 / 门限 / 权重 / 图标一律不动。
  // ⚠ build-data 的 buildBonds 会**重算**这些字段，所以源头必须写对：
  //   baseParams / perStackParams ← bond.descParamBaseList / descParamPerStackList（不是同名字段）
  //   effectName / effectDesc      ← effects[effectId].name / .desc（由 effectInfoDataDict 生成）
  //   bb / bbStr / buffs           ← effects[effectId].buffs（由 effectBuffInfoDataDict 的 blackboard 摊平）
  Object.assign(bond, {
    effectId: spec.effectId,
    effectName: spec.effectName,
    descParamBaseList: ['base_ex_damage_scale'],
    descParamPerStackList: ['ex_damage_scale_per_stack'],
    // ⚠ 只有 desc 是 build-data 的读口（buildBonds 的 textPair(b.desc) —— desc 进、desc 和 descRaw 出）。
    // 写纯文本进 desc 会把富文本一起丢掉（2026-11-16 实测：descRaw 变成无标签的纯文本）。
    // 所以这里写**带标签的原文**，由 build-data 自己剥 desc。
    desc: DESC_RAW,
    descRaw: DESC_RAW,
    effectDesc: EFFECT_DESC_RAW,
    effectDescRaw: EFFECT_DESC_RAW,
    effectDescParams: [{ index: 0, format: '0%', base: 'base_ex_damage_scale', perStack: 'ex_damage_scale_per_stack' }],
    bb: { ...BB },
    bbStr: { key: 'act3autochess_bond_eff_kjerag', pool: spec.rewardPool },
    buffs: BUFFS.map((b) => ({ key: b.key, bb: { ...b.bb }, bbStr: { ...b.bbStr } })),
    baseParams: ['base_ex_damage_scale'],
    perStackParams: ['ex_damage_scale_per_stack'],
    layerMilestones: [{ layer: 100, mode: 'every', effect: 'bond_layer_added_reward_equip' }],
  });
  changed.push(spec.bondId + ':effect=' + spec.effectId);

  // -- 2. 效果记录（effects.json 的唯一读口）。
  act.effectInfoDataDict = act.effectInfoDataDict || {};
  act.effectBuffInfoDataDict = act.effectBuffInfoDataDict || {};
  act.effectInfoDataDict[spec.effectId] = {
    // ⚠ 字段名照官方表的形状：buildEffects 读的是 e.effectName / e.effectDesc（不是 name / desc）。
    effectId: spec.effectId, effectType: 'BOND', effectName: spec.effectName,
    // 同理：eff.desc / eff.descRaw 都从这一个字段剥（buildEffects 的 stripRich(e.effectDesc) / richRaw(e.effectDesc)），
    // 所以这里必须是**带标签的原文**。
    effectDesc: EFFECT_DESC_RAW, effectDescRaw: EFFECT_DESC_RAW,
    displayThresholds: Array.isArray(bond.thresholds) ? [...bond.thresholds] : [3, 6],
    effectDescParams: [{ index: 0, format: '0%', base: 'base_ex_damage_scale', perStack: 'ex_damage_scale_per_stack' }],
    counterType: 'NONE', continuedRound: -1, decoIconId: null, enemyPrice: 0,
    buffs: BUFFS.map((b) => ({ key: b.key, countType: 'NONE', bb: { ...b.bb }, bbStr: { ...b.bbStr } })),
  };
  // ⚠ 官方表的格式是 **blackboard 数组**（不是 bb / bbStr 对象）：build-data 的 effectBuffs() 读的是
  //   b.blackboard，再由 flattenBB() 摊成 { bb, bbStr }。写错格式 ⇒ 所有数值被摊成空对象，
  //   表现为「bb 全是 {}」（2026-11-16 实测踩过一次）。
  //   数值项 value + valueStr:null；字符串项 value:0 + valueStr:<串>。
  const blackboardOf = (b) => [
    ...Object.entries(b.bb).map(([k, v]) => ({ key: k, value: v, valueStr: null })),
    ...Object.entries(b.bbStr).map(([k, v]) => ({ key: k, value: 0, valueStr: String(v) })),
  ];
  act.effectBuffInfoDataDict[spec.effectId] = BUFFS.map((b) => ({
    key: b.key, countType: 'NONE', blackboard: blackboardOf(b),
  }));
  changed.push(spec.effectId + ':record');

  // -- 3. 里程碑要用到的道具池：build-data 的 pools 是硬编码表（见 build-data.mjs 里 pool_equip_kjeragbond2 那段），
  //    这里只校验「被引用的道具真的存在」，让缺失在构建期就红，而不是运行期静默不发奖。
  const pool = (act.effectChoiceInfoDict && act.effectChoiceInfoDict[spec.rewardPool]) || null;
  if (!pool) {
    warn('act3-yg: ' + spec.rewardPool + ' 不在 effectChoiceInfoDict（它由 build-data.mjs 的 pools 表提供）');
  }
}
