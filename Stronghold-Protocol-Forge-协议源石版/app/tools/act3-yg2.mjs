#!/usr/bin/env node
// tools/act3-yg2.mjs — 业主 2026-11-17 的内容指定（第二批）
//
// 需求逐字（业主原话）：
//   1. 「删除断崖银灰伊内丝」            → 断崖 char_294_ayer / 银灰 char_172_svrash / 伊内丝 char_4087_ines 整卡下线
//   2. 「华法琳怎么没有灵巧盟约」         → 华法琳 4_26 补【灵巧】skillfulShip
//   3. 「五阶圣约送葬人添加远见盟约」     → chess_char_5_01 补【远见】visiShip
//   4. 「史尔特尔改成4.0的」              → 5 阶 → 6 阶，盟约 + 不屈，特质换 act3 的 117
//   5. 「溯光星源改成4.0的」              → 6 阶 → 5 阶，特质换 act3 的 121（去掉【灵巧】、加 18 层上限）
//   6. 「凛御银灰改成4.0的」              → 同阶，特质换 act3 的 226 + 227
//   7. 「魔王和缪尔赛斯改成4.0的」        → 魔王 4→6 阶、盟约换【调和】、特质 230；缪尔赛思 6 阶不变、盟约换【协防】、特质 197
//   8. 「莫斯提马添加奥术」                → chess_char_4_02 补【奥术】arcaneShip
//   9. 「能天使添加奇迹」                  → chess_char_3_01 补【奇迹】miraShip
//  10. 「添加罗比菈塔」                    → 新造 chess_char_3_86（tier 3，坚守 + 助力，trait garrison_425）
//
// 「改成 4.0 的」= 按官方 act3（v0.4.0 的 data/versions/act3autochess-v3_1）对齐 阶 + 盟约 + 特质 三件，
// 与 tools/act3-bonds.mjs 的 ACT3_OPERATOR_ALIGN 同一套口径；不动 chessId（本树号段是 act2 的，
// 改 id 会让 kits/index.js 与所有按 id 写的测试同时掉线 —— 同 ACT3_TIER_OVERRIDES 已在案的取舍）。
//
// 与 tools/act3-yg.mjs 的分工：那个模块做 2026-11-16 的上一批四项；本模块只做这次点名的十项，
// 在 applyAct3Yg 之后跑（act3-bonds.mjs 的 applyAct3Bonds 末尾），因此能看到已完成对齐的行。
//
// 特质一律新造：本树 garrison 号段与官方 act3 不是同一套，同 id 常常是别人的效果 ——
// 实测 garrison_107 在本树是史尔特尔自己的【突袭】+8，而 act3 的 117 才是「击倒叠加【突袭】【不屈】」；
// garrison_72 在本树是华法琳的，act3 的 121 在本树是溯光星源的【灵巧】【奥术】—— 照抄 id 会串效果。
//
// 用法（由 tools/act3-bonds.mjs 的 applyAct3Bonds 末尾调用，不单独运行）：
//   import { applyAct3Yg2 } from './act3-yg2.mjs';
//   applyAct3Yg2(ctx);

export const YG2_GARRISONS = Object.freeze({
  // 史尔特尔（官方 garrison_117：每击倒一名敌人使【突袭】【不屈】层数 +N）
  garrison_419_a: Object.freeze({
    from: 'garrison_117_a',
    desc: '<战斗中>每击倒一名敌人使已激活的【突袭】【不屈】层数<@ba.vup>+4</>（每回合至多叠加16层）',
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', effectKey: 'act1autochess_gar_event_selfkillenemy',
    battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    bb: Object.freeze({ check_cnt: 1, bond_add_count: 4, max_add_count_per_battle: 16 }),
    bbStr: Object.freeze({
      key: 'act1autochess_gar_event_selfkillenemy', garrison_event_key: 'gar_event_selfkillenemy',
      garrison_type: 'garrison_add_bond', bond_type: 'bond_by_id', bond_id: 'raidShip,indomShip',
      bond_add_type: 'by_count', garrison_key: 'garrison_419_a',
    }),
  }),
  garrison_419_b: Object.freeze({
    from: 'garrison_117_b',
    desc: '<战斗中>每击倒一名敌人使已激活的【突袭】【不屈】层数<@ba.vup>+8</>（每回合至多叠加32层）',
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', effectKey: 'act1autochess_gar_event_selfkillenemy',
    battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    bb: Object.freeze({ check_cnt: 1, bond_add_count: 8, max_add_count_per_battle: 32 }),
    bbStr: Object.freeze({
      key: 'act1autochess_gar_event_selfkillenemy', garrison_event_key: 'gar_event_selfkillenemy',
      garrison_type: 'garrison_add_bond', bond_type: 'bond_by_id', bond_id: 'raidShip,indomShip',
      bond_add_type: 'by_count', garrison_key: 'garrison_419_b',
    }),
  }),
  // 溯光星源（官方 garrison_121：只叠【奥术】，带 18 层上限）
  garrison_420_a: Object.freeze({
    from: 'garrison_121_a',
    desc: '<休整期结束时>本回合每消耗3资金(已消耗{showtag_value_1}资金)，使已激活的【奥术】层数<@ba.vup>+2</>（每回合至多叠加18层）',
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_ROUND_COIN_COST', effectKey: 'SERVER_ADD_BOND_ROUND_COIN_COST',
    battleRuneKey: null, charLevel: 0,
    bb: Object.freeze({ layer: 2, count: 3, max: 18 }),
    bbStr: Object.freeze({ bond: 'arcaneShip', conditionkey: 'character_target_inboard' }),
  }),
  garrison_420_b: Object.freeze({
    from: 'garrison_121_b',
    desc: '<休整期结束时>本回合每消耗3资金(已消耗{showtag_value_1}资金)，使已激活的【奥术】层数<@ba.vup>+4</>（每回合至多叠加18层）',
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_ROUND_COIN_COST', effectKey: 'SERVER_ADD_BOND_ROUND_COIN_COST',
    battleRuneKey: null, charLevel: 0,
    bb: Object.freeze({ layer: 4, count: 3, max: 18 }),
    bbStr: Object.freeze({ bond: 'arcaneShip', conditionkey: 'character_target_inboard' }),
  }),
  // 凛御银灰（官方 garrison_226 触发 garrison_227：身前一格【谢拉格】【灵巧】叠层上限 +75%）
  garrison_421_a: Object.freeze({
    from: 'garrison_226_a',
    desc: '<战斗中>身前一格【谢拉格】【灵巧】干员每场战斗的叠层上限<@ba.vup>+75%</>',
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', effectKey: 'act3autochess_gar_event_battlestart',
    battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    bb: Object.freeze({ garrison_executed_on_start: 1 }),
    bbStr: Object.freeze({
      key: 'act3autochess_gar_event_battlestart', garrison_key: 'garrison_421_a',
      garrison_event_key: 'gar_event_battlestart', garrison_type: 'garrison_trigger_buff',
      garrison_trigger_buff_garrison_key: 'garrison_422_a',
      garrison_trigger_buff_key: 'act3autochess_gar_effect_bondstackmax',
    }),
  }),
  garrison_421_b: Object.freeze({
    from: 'garrison_226_b',
    desc: '<战斗中>身前一格【谢拉格】【灵巧】干员每场战斗的叠层上限<@ba.vup>+150%</>',
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', effectKey: 'act3autochess_gar_event_battlestart',
    battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    bb: Object.freeze({ garrison_executed_on_start: 1 }),
    bbStr: Object.freeze({
      key: 'act3autochess_gar_event_battlestart', garrison_key: 'garrison_421_b',
      garrison_event_key: 'gar_event_battlestart', garrison_type: 'garrison_trigger_buff',
      garrison_trigger_buff_garrison_key: 'garrison_422_b',
      garrison_trigger_buff_key: 'act3autochess_gar_effect_bondstackmax',
    }),
  }),
  garrison_422_a: Object.freeze({
    from: 'garrison_227_a',
    desc: '<战斗中>身前一格【谢拉格】【灵巧】干员每场战斗的叠层上限<@ba.vup>+75%</>',
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', effectKey: 'act3autochess_gar_effect_bondstackmax',
    battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    bb: Object.freeze({ max_factor: 0.75 }),
    bbStr: Object.freeze({
      key: 'act3autochess_gar_effect_bondstackmax', range_id: '1-1', garrison_key: 'garrison_422_a',
      filter_bond_ids: 'kjeragShip,skillfulShip', conditionkey: 'character_target_inboard',
    }),
  }),
  // 官方 act3 里 garrison_227_b 不存在（226_b 直接指向 228_b），所以这一条是官方的 228_b 原文。
  garrison_422_b: Object.freeze({
    from: 'garrison_228_b',
    desc: '<战斗中>身前一格【谢拉格】【灵巧】干员每场战斗的叠层上限<@ba.vup>+150%</>',
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', effectKey: 'act3autochess_gar_effect_bondstackmax',
    battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    bb: Object.freeze({ max_factor: 1.5 }),
    bbStr: Object.freeze({
      key: 'act3autochess_gar_effect_bondstackmax', range_id: '1-1', garrison_key: 'garrison_422_b',
      filter_bond_ids: 'kjeragShip,skillfulShip', conditionkey: 'character_target_inboard',
    }),
  }),
  // 魔王（官方 garrison_230：休整期结束时核心盟约层数 +N）
  garrison_423_a: Object.freeze({
    from: 'garrison_230_a',
    desc: '<休整期结束时>使已激活的核心盟约层数<@ba.vup>+10</>',
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND', effectKey: 'SERVER_ADD_BOND', battleRuneKey: null, charLevel: 0,
    bb: Object.freeze({ count: 10 }),
    bbStr: Object.freeze({
      bond: 'yanShip,kjeragShip,victoriaShip,sargonShip,ursusShip,kazimierzShip,egirShip,iberiaShip,lethaniaShip,siracusaShip',
      conditionkey: 'character_target_inboard',
    }),
  }),
  garrison_423_b: Object.freeze({
    from: 'garrison_230_b',
    desc: '<休整期结束时>使已激活的核心盟约层数<@ba.vup>+20</>',
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND', effectKey: 'SERVER_ADD_BOND', battleRuneKey: null, charLevel: 0,
    bb: Object.freeze({ count: 20 }),
    bbStr: Object.freeze({
      bond: 'yanShip,kjeragShip,victoriaShip,sargonShip,ursusShip,kazimierzShip,egirShip,iberiaShip,lethaniaShip,siracusaShip',
      conditionkey: 'character_target_inboard',
    }),
  }),
  // 缪尔赛思（官方 garrison_197：获得时给 1 个「变形同构体」）
  //
  // ⚠ **装备 id 必须按本作的号段写，不能照抄 act3**（业主 2026-11-30「缪尔赛斯怎么不发同构异形体」）：
  //   act3   chess_item_6_03_e_a = 变形同构体   chess_item_6_09_e_a = 汲取者之心
  //   本作   chess_item_6_03_e_a = 天师古鼎     chess_item_6_09_e_a = 变形同构体
  // 照抄 act3 的 6_03 会让「获得一个变形同构体」发出**天师古鼎** —— 数据里 bbStr 一切正常，
  // 只是那件装备根本不是同构体，于是缪尔赛思看起来「不发同构异形体」。
  // 判据：data/items.json 里 name === '变形同构体' 的那一对（本作 = chess_item_6_09_e_a/_b）。
  garrison_424_a: Object.freeze({
    from: 'garrison_197_a',
    desc: '<获得时>获得一个“变形同构体”',
    eventType: 'SERVER_GAIN', eventTypeDesc: '整备能力', eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_GAIN_EQUIP', effectKey: 'SERVER_GAIN_EQUIP', battleRuneKey: null, charLevel: 0,
    bb: Object.freeze({ count: 1 }),
    bbStr: Object.freeze({ chess: 'chess_item_6_09_e_a' }),
  }),
  garrison_424_b: Object.freeze({
    from: 'garrison_197_b',
    desc: '<获得时>获得两个“变形同构体”',
    eventType: 'SERVER_GAIN', eventTypeDesc: '整备能力', eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_GAIN_EQUIP', effectKey: 'SERVER_GAIN_EQUIP', battleRuneKey: null, charLevel: 0,
    bb: Object.freeze({ count: 2 }),
    bbStr: Object.freeze({ chess: 'chess_item_6_09_e_a' }),
  }),
  // 罗比菈塔（官方 garrison_110：同一行每有 1 名干员，使【坚守】【助力】层数 +N）
  garrison_425_a: Object.freeze({
    from: 'garrison_110_a',
    desc: '<休整期结束时>同一行每有1名干员，使已激活的【坚守】【助力】层数<@ba.vup>+2</>',
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_METHOD', effectKey: 'SERVER_ADD_BOND_METHOD', battleRuneKey: null, charLevel: 0,
    bb: Object.freeze({ multi: 2 }),
    bbStr: Object.freeze({ add_method: 'same_row', bond: 'steadShip,deputShip', conditionkey: 'character_target_inboard' }),
  }),
  garrison_425_b: Object.freeze({
    from: 'garrison_110_b',
    desc: '<休整期结束时>同一行每有1名干员，使已激活的【坚守】【助力】层数<@ba.vup>+4</>',
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_METHOD', effectKey: 'SERVER_ADD_BOND_METHOD', battleRuneKey: null, charLevel: 0,
    bb: Object.freeze({ multi: 4 }),
    bbStr: Object.freeze({ add_method: 'same_row', bond: 'steadShip,deputShip', conditionkey: 'character_target_inboard' }),
  }),
});

export const ELITE_STATUS_2 = Object.freeze({ evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 });

export const YG2_ROBRTA = Object.freeze({
  chessId: 'chess_char_3_86_a',
  charId: 'char_484_robrta',
  name: '罗比菈塔',
  tier: 3,
  identifier: 390,
  shopSortId: 19,
  defaultSkillIndex: 1,
  defaultUniEquipId: 'uniequip_002_robrta',
  bondIds: Object.freeze(['steadShip', 'deputShip']),
  garrisonIds: Object.freeze(['garrison_425_a']),
  status: Object.freeze({ evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 }),
});

export const YG2_RETIRE = Object.freeze([
  Object.freeze({ charId: 'char_294_ayer', name: '断崖', chessId: Object.freeze(['chess_char_3_02_a', 'chess_char_3_02_b']) }),
  Object.freeze({ charId: 'char_172_svrash', name: '银灰', chessId: Object.freeze(['chess_char_4_22_a', 'chess_char_4_22_b']) }),
  Object.freeze({ charId: 'char_4087_ines', name: '伊内丝', chessId: Object.freeze(['chess_char_4_04_a', 'chess_char_4_04_b']) }),
]);

export const YG2_ADD_BOND = Object.freeze([
  Object.freeze({ charId: 'char_171_bldsk', name: '华法琳', bondId: 'skillfulShip', chessId: Object.freeze(['chess_char_4_26_a', 'chess_char_4_26_b']) }),
  Object.freeze({ charId: 'char_1032_excu2', name: '圣约送葬人', bondId: 'visiShip', chessId: Object.freeze(['chess_char_5_01_a', 'chess_char_5_01_b']) }),
  Object.freeze({ charId: 'char_213_mostma', name: '莫斯提马', bondId: 'arcaneShip', chessId: Object.freeze(['chess_char_4_02_a', 'chess_char_4_02_b']) }),
  Object.freeze({ charId: 'char_103_angel', name: '能天使', bondId: 'miraShip', chessId: Object.freeze(['chess_char_3_01_a', 'chess_char_3_01_b']) }),
]);

export const YG2_ALIGN4 = Object.freeze([
  Object.freeze({
    charId: 'char_350_surtr', name: '史尔特尔',
    chessId: Object.freeze(['chess_char_5_07_a', 'chess_char_5_07_b']),
    fromTier: 5, toTier: 6,
    bondIds: Object.freeze(['raidShip', 'indomShip']),
    garrisonIds: Object.freeze(['garrison_419_a']),
    eliteGarrisonIds: Object.freeze(['garrison_419_b']),
  }),
  Object.freeze({
    charId: 'char_1047_halo2', name: '溯光星源',
    chessId: Object.freeze(['chess_char_6_16_a', 'chess_char_6_16_b']),
    fromTier: 6, toTier: 5,
    bondIds: Object.freeze(['arcaneShip']),
    garrisonIds: Object.freeze(['garrison_420_a']),
    eliteGarrisonIds: Object.freeze(['garrison_420_b']),
  }),
  Object.freeze({
    charId: 'char_1045_svash2', name: '凛御银灰',
    chessId: Object.freeze(['chess_char_5_14_a', 'chess_char_5_14_b']),
    fromTier: 5, toTier: 5,
    bondIds: Object.freeze(['kjeragShip', 'skillfulShip', 'investShip']),
    garrisonIds: Object.freeze(['garrison_421_a']),
    eliteGarrisonIds: Object.freeze(['garrison_421_b']),
    extraGarrisonIds: Object.freeze(['garrison_422_a']),
    extraEliteGarrisonIds: Object.freeze(['garrison_422_b']),
  }),
  Object.freeze({
    charId: 'char_4134_cetsyr', name: '魔王',
    chessId: Object.freeze(['chess_char_4_25_a', 'chess_char_4_25_b', 'chess_char_5_09_a', 'chess_char_5_09_b']),
    fromTier: 4, toTier: 6,
    fromTiers: Object.freeze({ chess_char_4_25_a: 4, chess_char_4_25_b: 4, chess_char_5_09_a: 5, chess_char_5_09_b: 5 }),
    toTiers: Object.freeze({ chess_char_4_25_a: 6, chess_char_4_25_b: 6, chess_char_5_09_a: 6, chess_char_5_09_b: 6 }),
    bondIds: Object.freeze(['maniShip']),
    garrisonIds: Object.freeze(['garrison_423_a']),
    eliteGarrisonIds: Object.freeze(['garrison_423_b']),
  }),
  Object.freeze({
    charId: 'char_249_mlyss', name: '缪尔赛思',
    chessId: Object.freeze(['chess_char_6_11_a', 'chess_char_6_11_b']),
    fromTier: 6, toTier: 6,
    bondIds: Object.freeze(['emptyShip']),
    garrisonIds: Object.freeze(['garrison_424_a']),
    eliteGarrisonIds: Object.freeze(['garrison_424_b']),
  }),
]);

/** 本轮新造的棋子行（a 行 id 列表）—— build-data 的可见数与 test/data.test.js 的行数都从这里读。 */
export const YG2_NEW_CHESS = Object.freeze([YG2_ROBRTA.chessId]);

/**
 * 业主 2026-11-17「把简易通讯机和寻呼模块改成4.0的」：两件 RECRUIT 装备按 v0.4.0 的
 * data/versions/act3autochess-v3_1/items.json 原文对齐。
 *
 * 这不是纯文案改动，两件都换了**语义**：
 *   简易通讯机  盟约季「与该干员有相同盟约」（任一条）→ 规程季「该干员的第一盟约」。
 *               effectKey 不变，所以分流做在引擎侧（server/match/builtinMeta.js 按 gd.regulationBondDraw
 *               取 pieceBonds()[0]）；数据这一侧只跟文案与 duration。
 *   寻呼模块    effectKey 换成 use_equip_spe_goods_first_bond，params 换成 option_count / select_count。
 *               引擎侧新增同名分支，并给 reward offer 加 picks 支持（可选多格）。
 *
 * 数值全部照 v0.4.0 原文，一个不改。
 */
export const YG2_ITEM_PATCH = Object.freeze({
  // 简易通讯机（tier 2）：文案 + duration + **buff key** 一起换（v0.4.0 是 equip_destory_first_bond_char）
  chess_item_2_06_e_a: Object.freeze({
    duration: 0,
    desc: '装备时销毁，随机获得1名拥有该干员第一盟约的干员',
    descRaw: '<@ba.vdown>装备时销毁</>，随机获得<@ba.vup>1</>名拥有该干员第一盟约的干员',
    buffs: Object.freeze([
      Object.freeze({ key: 'equip_destory_first_bond_char', countType: 'NONE', bb: Object.freeze({ count: 1 }) }),
    ]),
  }),
  chess_item_2_06_e_b: Object.freeze({
    duration: 0,
    desc: '装备时销毁，随机获得2名拥有该干员第一盟约的干员',
    descRaw: '<@ba.vdown>装备时销毁</>，随机获得<@ba.vup>2</>名拥有该干员第一盟约的干员',
    buffs: Object.freeze([
      Object.freeze({ key: 'equip_destory_first_bond_char', countType: 'NONE', bb: Object.freeze({ count: 2 }) }),
    ]),
  }),
  // 寻呼模块（tier 4，普通件 = v0.4.0 原文）
  chess_item_4_01_e_a: Object.freeze({
    duration: 0,
    upgradeNum: 0,
    desc: '装备时销毁，在调度中心出现至多3名拥有该干员第一盟约的干员，免费获取其中1名（不高于当前调度中心等级）',
    descRaw: '<@ba.vdown>装备时销毁</>，在调度中心出现至多3名拥有该干员第一盟约的干员，免费获取其中1名（不高于当前调度中心等级）',
    params: Object.freeze({ option_count: 3, select_count: 1 }),
    buffs: Object.freeze([
      Object.freeze({ key: 'use_equip_spe_goods_first_bond', countType: 'NONE', bb: Object.freeze({ option_count: 3, select_count: 1 }) }),
    ]),
  }),
  // 精锐件：v0.4.0 没有这一格（本作还有，价格 5）。文案与参数照普通件，只保留它自己的 id / price；
  // 顺手把本作旧的 upgradeNum=100（可无限合成）落成 0，与本作其余不可合成的装备一致。
  chess_item_4_01_e_b: Object.freeze({
    duration: 0,
    upgradeNum: 0,
    desc: '装备时销毁，在调度中心出现至多3名拥有该干员第一盟约的干员，免费获取其中1名（不高于当前调度中心等级）',
    descRaw: '<@ba.vdown>装备时销毁</>，在调度中心出现至多3名拥有该干员第一盟约的干员，免费获取其中1名（不高于当前调度中心等级）',
    params: Object.freeze({ option_count: 3, select_count: 1 }),
    buffs: Object.freeze([
      Object.freeze({ key: 'use_equip_spe_goods_first_bond', countType: 'NONE', bb: Object.freeze({ option_count: 3, select_count: 1 }) }),
    ]),
  }),
});

/**
 * 把上面这张表覆盖进 build-data 的 items（就地）。幂等。
 * @param {Record<string, any>} items data/items.json 的形状
 * @returns {string[]} 这次真正改动的 id
 */
export function applyYg2Items(items) {
  const changed = [];
  for (const [id, patch] of Object.entries(YG2_ITEM_PATCH)) {
    const rec = items[id];
    if (!rec) continue;
    const { buffs, params, ...rest } = patch;
    Object.assign(rec, JSON.parse(JSON.stringify(rest)));
    if (params) rec.params = JSON.parse(JSON.stringify(params));
    if (buffs) rec.buffs = JSON.parse(JSON.stringify(buffs));
    changed.push(id);
  }
  return changed;
}

/** 这 12 条新特质用到的 effectKey —— 全部是基线里已有的那几个（见 test/data.test.js 的说明）。 */
export const YG2_NEW_EFFECT_KEYS = Object.freeze([]);

/**
 * 本轮「整卡下线」让哪些 effectKey **失去了唯一持有者**（test/data.test.js 的 distinct-key 计数从基线里减）。
 *
 * 只有一条：伊内丝的 garrison_104（SERVER_ADD_BOND_CHESS_ALL）。断崖的 garrison_47、银灰的 garrison_28
 * 各自还有别人在用，所以不掉。这张表是构建后实测出来的，不写死猜测。
 */
export const YG2_LOST_EFFECT_KEYS = Object.freeze(['SERVER_ADD_BOND_CHESS_ALL']);

/** 罗比菈塔的阶（test/data.test.js 的每阶分布从它读）。 */
export const YG2_ROBRTA_TIER = YG2_ROBRTA.tier;

/**
 * 被删的 3 张可见卡**改前**的阶（test/data.test.js 的每阶分布从它减）。
 * 行本身留着（隐藏），data/chess.json 里读到的 tier 仍是原值，但那里是「隐藏行」，分布表只数可见的，
 * 所以单独列一张表，不靠读数据。
 */
export const YG2_RETIRE_TIER = Object.freeze({ 3: 1, 4: 2 });

/** 被删的可见张数（== YG2_RETIRE 的普通形态条数）。 */
export const YG2_RETIRE_COUNT = YG2_RETIRE.length;

/** 被删的**可见**卡数（只数 a 行；三张都是官方 act2 的可见卡）。build-data / test 的可见数校验从这里减。 */
export const YG2_RETIRE_VISIBLE = YG2_RETIRE.reduce((n, r) => n + r.chessId.filter((id) => !/_b$/.test(id)).length, 0);

function allNewChess() {
  return { [YG2_ROBRTA.chessId]: YG2_ROBRTA };
}

function ownersOf(act, gid) {
  const out = [];
  for (const [chessId, row] of Object.entries(act.charChessDataDict)) {
    if (!row || !Array.isArray(row.garrisonIds)) continue;
    if (row.garrisonIds.includes(gid)) out.push(chessId);
  }
  return out;
}

function retireChess(act, ids, warn, changed) {
  const set = new Set(ids);
  for (const id of ids) {
    const shop = act.charShopChessDatas[id];
    if (shop) shop.isHidden = true;
    const row = act.charChessDataDict[id];
    if (!row) {
      if (!shop) warn('act3-yg2 retired ' + id + ': no chess row');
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

export function applyAct3Yg2(ctx) {
  const changed = [];
  const act = ctx && ctx.act;
  if (!act) throw new Error('applyAct3Yg2: needs ctx.act');
  const warn = ctx.warn || (() => {});
  act.charChessDataDict = act.charChessDataDict || {};
  act.charShopChessDatas = act.charShopChessDatas || {};
  act.chessNormalIdLookupDict = act.chessNormalIdLookupDict || {};
  act.bondInfoDict = act.bondInfoDict || {};
  act.garrisonDataDict = act.garrisonDataDict || {};

  // bb / bbStr → 官方的 blackboard 数组。
  //
  // ⚠ **必须转，不能只写 bb/bbStr**（业主 2026-11-30「缪尔赛斯怎么不发同构异形体」那轮查明）：
  // tools/build-data.mjs 的 buildGarrisons 是 `const { bb, bbStr } = flattenBB(g.blackboard, …)` ——
  // 它**只认 g.blackboard**（官方 garrisonDataDict 的 [{ key, value, valueStr }] 形状），
  // 完全不读我们写在反序列化对象上的 bb/bbStr。于是注入的 bb/bbStr 在产出时被整体覆盖成 {}，
  // 效果键（例如 SERVER_GAIN_EQUIP 要的 bbStr.chess = 变形同构体）全部丢失 ——
  // 数据看着「有 desc、有 effectKey」，运行时却什么都没发。
  const toBlackboard = (bb = {}, bbStr = {}) => {
    const out = [];
    for (const [key, value] of Object.entries(bb)) {
      out.push({ key, value, valueStr: Object.prototype.hasOwnProperty.call(bbStr, key) ? String(bbStr[key]) : null });
    }
    for (const [key, valueStr] of Object.entries(bbStr)) {
      if (Object.prototype.hasOwnProperty.call(bb, key)) continue;
      out.push({ key, value: 0, valueStr: String(valueStr) });
    }
    return out;
  };

  for (const [gid, spec] of Object.entries(YG2_GARRISONS)) {
    if (act.garrisonDataDict[gid]) continue;
    const rest = { ...spec };
    delete rest.from;
    delete rest.bb;
    delete rest.bbStr;
    act.garrisonDataDict[gid] = {
      ...rest,
      garrisonId: gid,
      garrisonDesc: spec.desc,
      blackboard: toBlackboard(spec.bb, spec.bbStr),
    };
    changed.push(gid);
  }

  for (const [chessId, spec] of Object.entries(allNewChess())) {
    const eliteId = chessId.replace(/_a$/, '_b');
    if (!act.charChessDataDict[chessId]) {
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
        chessType: 'PRESET',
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
        status: { ...ELITE_STATUS_2 },
        upgradeChessId: null,
        upgradeNum: 0,
        bondIds: [...spec.bondIds],
        garrisonIds: spec.garrisonIds.map((g) => g.replace(/_a$/, '_b')),
      };
      act.chessNormalIdLookupDict[eliteId] = chessId;
      changed.push(chessId, eliteId);
    }
    for (const bondId of spec.bondIds) {
      const bond = act.bondInfoDict[bondId];
      if (!bond) { warn('act3-yg2: bond ' + bondId + ' missing for ' + chessId); continue; }
      bond.chessIdList = Array.isArray(bond.chessIdList) ? bond.chessIdList : [];
      for (const id of [chessId, eliteId]) {
        if (!bond.chessIdList.includes(id)) { bond.chessIdList.push(id); changed.push(bondId + ':+' + id); }
      }
    }
  }

  for (const spec of YG2_ADD_BOND) {
    const bond = act.bondInfoDict[spec.bondId];
    if (!bond) { warn('act3-yg2: bond ' + spec.bondId + ' missing'); continue; }
    bond.chessIdList = Array.isArray(bond.chessIdList) ? bond.chessIdList : [];
    for (const id of spec.chessId) {
      const row = act.charChessDataDict[id];
      if (!row) { warn('act3-yg2 add ' + id + ': no chess row'); continue; }
      row.bondIds = Array.isArray(row.bondIds) ? row.bondIds : [];
      if (!row.bondIds.includes(spec.bondId)) { row.bondIds.push(spec.bondId); changed.push(id + ':+' + spec.bondId); }
      if (!bond.chessIdList.includes(id)) { bond.chessIdList.push(id); changed.push(spec.bondId + ':+' + id); }
    }
  }

  for (const spec of YG2_ALIGN4) {
    for (const id of spec.chessId) {
      const shop = act.charShopChessDatas[id];
      if (!shop) { warn('act3-yg2 tier ' + id + ': no shop row'); continue; }
      const want = spec.toTiers ? spec.toTiers[id] : spec.toTier;
      const from = spec.fromTiers ? spec.fromTiers[id] : spec.fromTier;
      if (want == null) continue;
      if (shop.chessLevel !== want) {
        if (shop.chessLevel !== from) warn('act3-yg2 tier ' + id + ': expected ' + from + ' but found ' + shop.chessLevel);
        shop.chessLevel = want;
        changed.push(id + ':tier' + want);
      }
    }
    const mine = new Set(spec.chessId);
    const want = new Set(spec.bondIds);
    for (const [bondId, bond] of Object.entries(act.bondInfoDict)) {
      if (!bond) continue;
      bond.chessIdList = Array.isArray(bond.chessIdList) ? bond.chessIdList : [];
      const has = [...mine].some((id) => bond.chessIdList.includes(id));
      if (want.has(bondId)) {
        if (!has) {
          for (const id of mine) {
            if (!bond.chessIdList.includes(id)) { bond.chessIdList.push(id); changed.push(bondId + ':+' + id); }
          }
        }
      } else if (has) {
        bond.chessIdList = bond.chessIdList.filter((id) => !mine.has(id));
        changed.push(bondId + ':-' + spec.charId);
      }
    }
    for (const id of spec.chessId) {
      const row = act.charChessDataDict[id];
      if (!row) { warn('act3-yg2 rebond ' + id + ': no chess row'); continue; }
      row.bondIds = [...spec.bondIds];
    }
    const setGar = (id, list) => {
      const row = act.charChessDataDict[id];
      if (!row) { warn('act3-yg2 ' + id + ': no chess row'); return; }
      row.garrisonIds = [...list];
      changed.push(id + ':traits');
    };
    setGar(spec.chessId[0], [...spec.garrisonIds, ...(spec.extraGarrisonIds || [])]);
    if (spec.chessId[1]) setGar(spec.chessId[1], [...spec.eliteGarrisonIds, ...(spec.extraEliteGarrisonIds || [])]);
    for (let i = 2; i < spec.chessId.length; i += 2) {
      setGar(spec.chessId[i], [...spec.garrisonIds, ...(spec.extraGarrisonIds || [])]);
      if (spec.chessId[i + 1]) setGar(spec.chessId[i + 1], [...spec.eliteGarrisonIds, ...(spec.extraEliteGarrisonIds || [])]);
    }
  }

  for (const r of YG2_RETIRE) retireChess(act, r.chessId, warn, changed);

  for (const gid of Object.keys(YG2_GARRISONS)) {
    const row = act.garrisonDataDict[gid];
    if (row) row.owners = ownersOf(act, gid);
  }

  return changed;
}
