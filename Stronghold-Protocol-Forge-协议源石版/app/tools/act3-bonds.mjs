#!/usr/bin/env node
// tools/act3-bonds.mjs — 官方 act3autochess 的两条盟约【乌萨斯】ursusShip /【莱塔尼亚】lethaniaShip
//
// 为什么要有这一份：本树的数据源是 act2autochess（tools/build-data.mjs 的 SEASON），这两条盟约只存在于
// 下一季 act3autochess 的表里。全部字段逐字取自官方解包（一个字节不改）：
//   * …/data/autochess/bonds.json          盟约本体 seasonInfo / globalInfo、effectInfo.effectDesc、descriptionScaling
//   * …/data/autochess/V3_1/charChessDataDict.json + charShopChessDatas.json
//                                          棋子的 chessLevel / shopLevelSortId / defaultSkillIndex /
//                                          defaultUniEquipId / bondIds / garrisonIds / status
//   * …/data/autochess/V3_1/garrisonDataDict.json
//                                          特质的 garrisonDesc 与 blackboard
// 落地方式与【伊比利亚】（tools/custom-ops.mjs 的 IBERIA_*）同一条通道：由 applyCustomOps 调用，
// 把行合并进**内存里的**官方表，再交给 build-data 正常生成 —— data/*.json 一律不手改。
//
// ⚠ 五处一起写才不会静默失效（见 custom-ops.mjs 里 IBERIA_BOND_ID 的注释）：
//   bondInfoDict（盟约本体）· effectInfoDataDict（文本）· effectBuffInfoDataDict（黑板 bb）
//   + chess 侧的 charChessDataDict · charShopChessDatas · chessNormalIdLookupDict
//
// ⚠ 号段（Lead 定，见 .scratch/act3-bonds-contract/ID-MAP.json）：官方 act3 的 chessId 与 act2 **不是同一套**
// （act2 的 chess_char_1_01_a 是隐现、折桠在 act2 里是 chess_char_2_17_a），所以新棋子按
// chess_char_<tier>_<7x>_a/_b 自建，identifier 接在【伊比利亚】的 281 之后从 282 起顺序排；_b 的
// chessNormalIdLookupDict 指回 _a。
// ⚠ 同理 act3 的 garrisonId 在 act2 里是**别的意思**（garrison_13_a / garrison_21_a … 都已被 act2 的别家干员占用），
// 所以新造 garrison_301…315 段，garrisonDesc 与 blackboard 一字不改地抄官方原文，只把 blackboard 里的
// 自引用（garrison_key）改成本行自己的新 id。
//
// ⚠ 已在卡池里的 5 名干员（折桠 / 地灵 / 卡涅利安 / 纯烬艾雅法拉 / 锏）**不新造棋子行**：给现有行追加盟约归属，
// 并把它们的 _a/_b 写进新盟约的 chessIdList（照 custom-ops.mjs 的 OFFICIAL_IBERIA_CHESS 做法）。
// 新棋子除主盟约外还挂着官方给的次要盟约（indomShip / docShip / raidShip / arcaneShip / miraShip /
// swiftShip / siracusaShip / steadShip / preciShip / emptyShip / kazimierzShip / skillfulShip）——
// ACT3_EXTRA_BOND_MEMBERS 把它们也写进那些盟约的 chessIdList，否则 build-data 的
// 「每条 chess 的 bonds 都能在 members 里找到」会报错（test/data.test.js:175）。
//
// 用法（由 tools/custom-ops.mjs 的 applyCustomOps 调用，不单独运行）：
//   import { applyAct3Bonds, ACT3_BOND_IDS, ACT3_CHESS_IDS, ACT3_VISIBLE_CHESS_IDS, ACT3_NEW_EFFECT_KEYS } from './act3-bonds.mjs';
//   applyAct3Bonds(ctx);   // ctx = loadContext() 的返回值，就地修改

/** 两条盟约的 id（与官方 act3autochess 逐字一致；data/bonds.json 的键、图标名、i18n key 都用它）。 */
export const URSUS_BOND_ID = 'ursusShip';
export const LETHANIA_BOND_ID = 'lethaniaShip';
/** 第 27 条盟约：聚合（act3 的常规盟约，isCore **false**，与拉特兰**并存** —— 业主 2026-11-11 第六轮）。 */
export const DOC_BOND_ID = 'docShip';

// 两条额外的接入（业主 2026-11-15 远见/奇迹/奥术换 act3）：
//   applyAct3Vma —— 三条盟约的 act3 版本在 tools/act3-vma.mjs（一个主题一个模块）；
//   VMA_RESIDUAL_* —— 上一轮叙拉古 / 卡西米尔 / 萨尔贡的对齐行（那个文件的第 6 节）。
import { applyAct3Vma } from './act3-vma.mjs';
// 业主 2026-11-16 的四项内容指定（阿米娅换 act3 / 谢拉格换 act3 / 维多利亚增删 / 维娜改 act3）。
// 放在 applyAct3Bonds 的**最后**跑，好让它看到上面已建好、已对齐的所有行。
import { applyAct3Yg } from './act3-yg.mjs';
import { applyAct3Yg2, YG2_NEW_CHESS, YG2_RETIRE_VISIBLE } from './act3-yg2.mjs';

export const ACT3_BOND_IDS = Object.freeze([URSUS_BOND_ID, LETHANIA_BOND_ID, DOC_BOND_ID]);

/**
 * 盟约本体 + 文本 + 黑板（官方原文）。
 *
 * desc / effectDesc 里的 <@ba.vup>…</> 是官方富文本标记，交给 build-data 的 textPair 剥成 desc / descRaw；
 * effectDesc 的 {0}/{1}/… 是 positional 占位符，由 descParamBaseList / descParamPerStackList 取 bb 里的键，
 * 数值 = bb[base] + bb[perStack] × 层数（buildBonds 的 effectDescParams）。两处原样照抄官方 descriptionScaling：
 *   乌萨斯  {0}=atk_base+atk_per_stack×层  {1}=hp_base+hp_per_stack×层
 *           {2}=damage_one_minus_base+…×层  {3}=atk_scale_base+atk_scale_per_stack×层
 *   莱塔尼亚 {0}=atk_base+atk_per_stack×层  {1}=big_prob_base+big_prob_per_stack×层
 * bb 数值取官方表的十进制口径（官方 json 里是 float32 的 0.3499999940395355，这里写成 0.35；
 * 与 Lead 的契约表逐键一致）。power_bond_char_cnt 6 = <在场6名不同干员> 档位的来源
 * （buildBonds 从 BOND_COUNT_KEYS 派生 thresholds → [3, 6]，即官方 bondPhaseCountList）。
 */
export const ACT3_BONDS = Object.freeze({
  ursusShip: {
    name: '乌萨斯',
    effectId: 'bondeffect_ursus',
    activeCount: 3,
    desc: '【乌萨斯】干员<@ba.vup>攻击力</>和<@ba.vup>生命值</>提升<@autochess.gray>（受层数影响）</>，【乌萨斯】干员击倒其他单位时为【乌萨斯】叠加<@ba.vup>2</>层临时层数\n<在场<@autochess.dgreen>6</>名不同【乌萨斯】干员>【乌萨斯】干员所受伤害的一定比例<@autochess.gray>（受层数影响）</>转化为持续10秒的生命流失，当伤害来源被击倒时不再流失生命；阻挡敌人期间，敌人每秒受到该干员攻击力一定比例的法术伤害<@autochess.gray>（受层数影响）</>；【乌萨斯】干员击倒其他单位时叠加的临时层数提升至<@ba.vup>4</>层',
    effectDesc: '【乌萨斯】干员攻击力<@ba.vup>+{0:0%}</><@ba.acrem>（受层数影响）</>，生命值<@ba.vup>+{1:0%}</><@ba.acrem>（受层数影响）</>，【乌萨斯】干员击倒其他单位时为【乌萨斯】叠加2层临时层数\n<在场<@ba.vup>6</>名不同的【乌萨斯】干员>【乌萨斯】干员受到伤害的<@ba.vup>{2:0%}</><@ba.acrem>（受层数影响）</>转化为10秒的生命流失，当伤害来源被击倒时不再流失生命；阻挡敌人期间，敌人每秒受到相当于攻击力<@ba.vup>{3:0%}</><@ba.acrem>（受层数影响）</>的法术伤害；【乌萨斯】干员击倒其他单位时叠加的临时层数提升至4层',
    bbKey: 'act3autochess_bond_eff_ursus',
    bb: {
      atk_base: 0.35,
      atk_per_stack: 0.0075,
      hp_base: 0.1,
      hp_per_stack: 0.003,
      power_bond_char_cnt: 6,
      temp_bond_stack_cnt: 2,
      "temp_bond_stack_cnt[power]": 4,
      atk_scale_per_stack: 0.0025,
      atk_scale_base: 0.5,
      damage_one_minus_base: 0.15,
      damage_one_minus_per_stack: 0.0005,
      damage_one_minus_max: 1,
      bleed_duration: 10,
    },
    descParamBaseList: ['atk_base', 'hp_base', 'damage_one_minus_base', 'atk_scale_base'],
    descParamPerStackList: ['atk_per_stack', 'hp_per_stack', 'damage_one_minus_per_stack', 'atk_scale_per_stack'],
  },
  lethaniaShip: {
    name: '莱塔尼亚',
    effectId: 'bondeffect_lethania',
    activeCount: 3,
    desc: '【莱塔尼亚】干员和召唤物攻击力<@ba.vup>提升</><@autochess.gray>（受层数影响）</>，场上敌方单位被击倒时在附近召唤<@ba.vup>“一个小节”</><@autochess.gray>（场上最多存在10个）</>\n<在场<@autochess.dgreen>6</>名不同【莱塔尼亚】干员>召唤<@ba.vup>“一个小节”</>时有一定概率<@autochess.gray>（受层数影响）</>改为召唤<@ba.vup>“一个乐部”</>，在场时使【莱塔尼亚】干员<@ba.vup>攻击速度</>提升，场上【莱塔尼亚】召唤物上限提升至<@ba.vup>20</>个；场上我方干员被击倒时会额外召唤<@ba.vup>“一个小节”</>',
    effectDesc: '【莱塔尼亚】干员和召唤物攻击力<@ba.vup>+{0:0%}</><@ba.acrem>（受层数影响）</>，场上敌人被击倒时在附近召唤“一个小节”（场上最多存在10个）\n<在场<@ba.vup>6</>名不同的【莱塔尼亚】干员>召唤“一个小节”时<@ba.vup>{1:0%}概率</><@ba.acrem>（受层数影响）</>改为召唤“一个乐部”，在场时使【莱塔尼亚】干员攻速+20；场上【莱塔尼亚】召唤物上限提升至20；场上我方干员被击倒时会额外召唤“一个小节”',
    bbKey: 'act3autochess_bond_eff_lethania',
    bb: {
      atk_per_stack: 0.01,
      atk_base: 0.3,
      power_bond_char_cnt: 6,
      summon_cnt_max_1: 10,
      summon_cnt_max_2: 20,
      summon_prob_base: 1,
      summon_prob_per_stack: 0,
      summon_prob_max: 1,
      big_prob_base: 0.3,
      big_prob_per_stack: 0.001,
      big_prob_max: 1,
    },
    descParamBaseList: ['atk_base', 'big_prob_base'],
    descParamPerStackList: ['atk_per_stack', 'big_prob_per_stack'],
  },
  docShip: {
    name: '聚合',
    effectId: 'bondeffect_doc',
    activeCount: 2,
    desc: '【聚合】干员攻击范围内的我方单位每秒回复相当于该干员一定比例攻击力的<@ba.vup>生命值</>和一定比例攻击力的<@ba.vup>元素损伤</><@autochess.gray>（受层数影响）</>\n<在场<@autochess.dgreen>3</>名【聚合】干员>【聚合】干员攻击范围内的所有干员获得一定比例的<@ba.vup>庇护</><@autochess.gray>（受层数影响）</>',
    effectDesc: '【聚合】干员攻击范围内的我方单位每秒回复攻击力<@ba.vup>{0:0.0%}</><@ba.acrem>（受层数影响）</>的生命值和攻击力<@ba.vup>{1:0.0%}</><@ba.acrem>（受层数影响）</>的元素损伤\n<在场<@ba.vup>3</>名【聚合】干员>【聚合】干员攻击范围内的所有干员获得<@ba.vup>{2:0.0%}</><@ba.acrem>（受层数影响）</>的庇护',
    bbKey: 'act3autochess_bond_eff_doc',
    bb: {
      heal_per_stack: 0.0012,
      heal_base: 0.16,
      power_bond_char_cnt: 3,
      damage_res_per_stack: 0.0008,
      damage_res_base: 0.15,
      ep_heal_per_stack: 0.0006,
      ep_heal_base: 0.08,
    },
    descParamBaseList: ['heal_base', 'ep_heal_base', 'damage_res_base'],
    descParamPerStackList: ['heal_per_stack', 'ep_heal_per_stack', 'damage_res_per_stack'],
  },
});

/**
 * 新棋子行（15 名 × 普通/精锐 = 30 行）。`a` 行是商店行的本体，`b` 是精锐（只进 charChessDataDict，
 * 由 chessNormalIdLookupDict 指回 `a`）。字段口径：
 *   tier / shopSortId / defaultSkillIndex / defaultUniEquipId / bondIds / status  官方 V3_1 行原值
 *   chessType = 'PRESET' 与 backupCharId = charId                                   [ASSUMED] 与 IBERIA_CHESS 同口径：
 *     官方这 15 行里有 7 行是 NORMAL（带补位干员：赫拉格 → char_601_cguard、怒潮凛冬 → char_617_sharp2、
 *     塔露拉 → char_609_acguad、黑键 → char_612_accast、艾雅法拉 → char_604_ccast、薇薇安娜 → char_608_acpion、
 *     冻河 → char_611_acnipe）。本作不做补位，棋子永远是本人 —— 写成 PRESET（自身即补位）后
 *     shared/plugins/validate.js 的 NORMAL 补位链不再要求 backups.json 里多出一份单位形态，
 *     data/backups.json 的 diy.prototypes / ownedPool 也不因这 7 行而变。这是有意的取舍，记在案。
 *   bondIds                                              官方原值，**减掉 docShip**：act2 的 23 条盟约里没有
 *     聚合（docShip，act3 才新增），本模块只注入这两条核心盟约，所以乌啾的 docShip 归属暂时不上线，
 *     等他季表跟上再补（否则 validateReferences 会报 chess ...: bond docShip missing）。
 */
export const ACT3_NEW_CHESS = Object.freeze({
  chess_char_1_70_a: {
    charId: 'char_194_leto',
    tier: 1,
    identifier: 282,
    shopSortId: 16,
    chessType: 'PRESET',
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_002_leto',
    bondIds: ['ursusShip'],
    garrisonIds: ['garrison_301_a'],
    status: {
      evolvePhase: 'PHASE_1',
      charLevel: 55,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_1_70_b: {
    identifier: 283,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 50,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_301_b'],
  },
  chess_char_2_70_a: {
    charId: 'char_195_glassb',
    tier: 2,
    identifier: 284,
    shopSortId: 21,
    chessType: 'PRESET',
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_002_glassb',
    bondIds: ['ursusShip'],
    garrisonIds: ['garrison_302_a'],
    status: {
      evolvePhase: 'PHASE_1',
      charLevel: 60,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_2_70_b: {
    identifier: 285,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 55,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_302_b'],
  },
  chess_char_3_70_a: {
    charId: 'char_4224_turdus',
    tier: 3,
    identifier: 286,
    shopSortId: 3,
    chessType: 'PRESET',
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_002_turdus',
    bondIds: ['ursusShip'],
    garrisonIds: ['garrison_303_a'],
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 1,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_3_70_b: {
    identifier: 287,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 60,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_303_b'],
  },
  chess_char_3_71_a: {
    charId: 'char_4245_alga',
    tier: 3,
    identifier: 288,
    shopSortId: 26,
    chessType: 'PRESET',
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_002_alga',
    bondIds: ['ursusShip', 'skillfulShip'],
    garrisonIds: ['garrison_304_a'],
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 1,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_3_71_b: {
    identifier: 289,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 60,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_304_b'],
  },
  chess_char_4_70_a: {
    charId: 'char_188_helage',
    tier: 4,
    identifier: 290,
    shopSortId: 3,
    chessType: 'PRESET',
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_002_helage',
    bondIds: ['ursusShip', 'raidShip'],
    garrisonIds: ['garrison_305_a'],
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 1,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_4_70_b: {
    identifier: 291,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 60,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_305_b'],
  },
  chess_char_4_71_a: {
    charId: 'char_4226_veen',
    tier: 4,
    identifier: 292,
    shopSortId: 4,
    chessType: 'PRESET',
    defaultSkillIndex: 2,
    defaultUniEquipId: 'uniequip_002_veen',
    bondIds: ['ursusShip', 'arcaneShip'],
    garrisonIds: ['garrison_306_a'],
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 1,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_4_71_b: {
    identifier: 293,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 60,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_306_b'],
  },
  chess_char_5_70_a: {
    charId: 'char_1051_headb2',
    tier: 5,
    identifier: 294,
    shopSortId: 2,
    chessType: 'PRESET',
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_002_headb2',
    bondIds: ['ursusShip', 'miraShip'],
    garrisonIds: ['garrison_307_a'],
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 1,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_5_70_b: {
    identifier: 295,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 60,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_307_b'],
  },
  chess_char_5_71_a: {
    charId: 'char_4244_tocka',
    tier: 5,
    identifier: 296,
    shopSortId: 25,
    chessType: 'PRESET',
    defaultSkillIndex: 2,
    defaultUniEquipId: null,
    bondIds: ['ursusShip', 'swiftShip'],
    garrisonIds: ['garrison_308_a'],
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 1,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_5_71_b: {
    identifier: 297,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 60,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_308_b'],
  },
  chess_char_6_70_a: {
    charId: 'char_4247_oxi',
    tier: 6,
    identifier: 298,
    shopSortId: 16,
    chessType: 'PRESET',
    defaultSkillIndex: 2,
    defaultUniEquipId: null,
    bondIds: ['ursusShip', 'arcaneShip', 'emptyShip'],
    garrisonIds: ['garrison_309_a'],
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 1,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_6_70_b: {
    identifier: 299,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 60,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 3,
    },
    garrisonIds: ['garrison_309_b'],
  },
  chess_char_2_71_a: {
    charId: 'char_499_kaitou',
    tier: 2,
    identifier: 300,
    shopSortId: 1,
    chessType: 'PRESET',
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_002_kaitou',
    bondIds: ['lethaniaShip'],
    garrisonIds: ['garrison_310_a'],
    status: {
      evolvePhase: 'PHASE_1',
      charLevel: 60,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_2_71_b: {
    identifier: 301,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 55,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_310_b'],
  },
  chess_char_2_72_a: {
    charId: 'char_4031_liesel',
    tier: 2,
    identifier: 302,
    shopSortId: 7,
    chessType: 'PRESET',
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_002_liesel',
    bondIds: ['lethaniaShip', 'siracusaShip', 'miraShip'],
    garrisonIds: ['garrison_311_a'],
    status: {
      evolvePhase: 'PHASE_1',
      charLevel: 60,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_2_72_b: {
    identifier: 303,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 55,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_311_b'],
  },
  chess_char_3_72_a: {
    charId: 'char_4047_pianst',
    tier: 3,
    identifier: 304,
    shopSortId: 1,
    chessType: 'PRESET',
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_002_pianst',
    bondIds: ['lethaniaShip', 'steadShip'],
    garrisonIds: ['garrison_312_a'],
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 1,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_3_72_b: {
    identifier: 305,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 60,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_312_b'],
  },
  chess_char_4_72_a: {
    charId: 'char_4046_ebnhlz',
    tier: 4,
    identifier: 306,
    shopSortId: 1,
    chessType: 'PRESET',
    defaultSkillIndex: 1,
    defaultUniEquipId: 'uniequip_004_ebnhlz',
    bondIds: ['lethaniaShip', 'preciShip'],
    garrisonIds: ['garrison_313_a'],
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 1,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_4_72_b: {
    identifier: 307,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 60,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_313_b'],
  },
  chess_char_4_73_a: {
    charId: 'char_180_amgoat',
    tier: 4,
    identifier: 308,
    shopSortId: 2,
    chessType: 'PRESET',
    defaultSkillIndex: 2,
    defaultUniEquipId: 'uniequip_002_amgoat',
    bondIds: ['lethaniaShip', 'arcaneShip'],
    garrisonIds: ['garrison_314_a'],
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 1,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_4_73_b: {
    identifier: 309,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 60,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_314_b'],
  },
  chess_char_5_72_a: {
    charId: 'char_4098_vvana',
    tier: 5,
    identifier: 310,
    shopSortId: 11,
    chessType: 'PRESET',
    defaultSkillIndex: 2,
    defaultUniEquipId: 'uniequip_002_vvana',
    bondIds: ['lethaniaShip', 'kazimierzShip', 'arcaneShip'],
    garrisonIds: ['garrison_315_a'],
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 1,
      skillLevel: 4,
      favorPoint: 0,
      equipLevel: 0,
    },
  },
  chess_char_5_72_b: {
    identifier: 311,
    isGolden: true,
    status: {
      evolvePhase: 'PHASE_2',
      charLevel: 60,
      skillLevel: 7,
      favorPoint: 0,
      equipLevel: 1,
    },
    garrisonIds: ['garrison_315_b'],
  },
});

/**
 * 已在卡池、只追加盟约归属的 5 名干员：新盟约 id → [{ charId, chessId: [_a, _b] }]。
 * 用 fork 现用的 chessId（与官方 act3 的 id 不同号）。
 */
export const ACT3_SHARED_CHESS = Object.freeze({
  ursusShip: Object.freeze([
    Object.freeze({ charId: 'char_4207_branch', chessId: Object.freeze(['chess_char_2_17_a', 'chess_char_2_17_b']) }), // 折桠
  ]),
  lethaniaShip: Object.freeze([
    Object.freeze({ charId: 'char_183_skgoat', chessId: Object.freeze(['chess_char_1_11_a', 'chess_char_1_11_b']) }),  // 地灵
    Object.freeze({ charId: 'char_426_billro', chessId: Object.freeze(['chess_char_4_24_a', 'chess_char_4_24_b']) }),  // 卡涅利安
    Object.freeze({ charId: 'char_1016_agoat2', chessId: Object.freeze(['chess_char_6_20_a', 'chess_char_6_20_b']) }), // 纯烬艾雅法拉
    Object.freeze({ charId: 'char_4116_blkkgt', chessId: Object.freeze(['chess_char_6_19_a', 'chess_char_6_19_b']) }),  // 锏
  ]),
  // 【聚合】的 8 名共享成员（业主：「并存」—— 只在 chess 行**追加** docShip，不动她们原有的盟约）。
  // 另外 4 名（风絮 / 遥 / 夜莺 / 褐果）是 ACT3_DOC_CHESS 里的新棋子行。
  docShip: Object.freeze([
    Object.freeze({ charId: 'char_1016_agoat2', chessId: Object.freeze(['chess_char_6_20_a', 'chess_char_6_20_b']) }), // 纯烬艾雅法拉
    Object.freeze({ charId: 'char_4224_turdus', chessId: Object.freeze(['chess_char_3_70_a', 'chess_char_3_70_b']) }), // 乌啾
    Object.freeze({ charId: 'char_4042_lumen', chessId: Object.freeze(['chess_char_6_14_a', 'chess_char_6_14_b']) }),  // 流明
    Object.freeze({ charId: 'char_4139_papyrs', chessId: Object.freeze(['chess_char_2_06_a', 'chess_char_2_06_b']) }), // 莎草
    Object.freeze({ charId: 'char_1012_skadi2', chessId: Object.freeze(['chess_char_6_04_a', 'chess_char_6_04_b']) }), // 浊心斯卡蒂
    Object.freeze({ charId: 'char_258_podego', chessId: Object.freeze(['chess_char_1_13_a', 'chess_char_1_13_b']) }),  // 波登可
    Object.freeze({ charId: 'char_4163_rosesa', chessId: Object.freeze(['chess_char_4_08_a', 'chess_char_4_08_b']) }), // 瑰盐
    Object.freeze({ charId: 'char_171_bldsk', chessId: Object.freeze(['chess_char_4_26_a', 'chess_char_4_26_b']) }),   // 华法琳
  ]),
});

/**
 * 共享成员按官方 act3 对齐**盟约归属**（业主 2026-11-11 第四轮「以 act3 为准」）。
 *
 * 每条 = 一名已在卡池的干员：`from` 是 fork（act2）里她挂的、act3 里没有的盟约，`to` 是 act3 官方那一行
 * 的完整盟约列表（含本轮注入的 ursusShip / lethaniaShip）。
 *
 * **两侧一起改**才成立（这是本表存在的理由，别把逻辑散进循环里）：
 *   * chess 行（普通 + 精锐）的 `bondIds` → 直接写成 `to`；
 *   * 每一条相关盟约的 `chessIdList` → 退出的 `from` 要删掉这两条 chess id，进入的 `to` 要补上。
 * 只改一头，build-data 的 validateReferences「每条 chess 的 bonds 都能在 members 里找到」与
 * test/data.test.js「每个成员都在盟约名单里」必有一头不成立（静默地少一层 / 界面显示无成员）。
 *
 * 对照（fork → act3）：
 *   折桠     steadShip + soloShip            → ursusShip + indomShip
 *   地灵     miraShip + visiShip             → lethaniaShip + soloShip
 *   卡涅利安 sargonShip + deputShip          → lethaniaShip + sargonShip + swiftShip
 *   锏       kjeragShip + kazimierzShip + swiftShip → kazimierzShip + kjeragShip + lethaniaShip
 * 纯烬艾雅法拉**不在本表里**：act3 给她 docShip（聚合）+ lethaniaShip + visiShip，而本仓库没有「聚合」这条盟约
 * （act2 的 23 条用 lateranoShip 占着同一位置），要对齐就得引入第 27 条盟约 —— 等业主定。
 */
export const ACT3_SHARED_ALIGNMENT = Object.freeze([
  Object.freeze({ charId: 'char_4207_branch', chessId: Object.freeze(['chess_char_2_17_a', 'chess_char_2_17_b']),
    from: Object.freeze(['steadShip', 'soloShip']), to: Object.freeze(['ursusShip', 'indomShip']) }),
  Object.freeze({ charId: 'char_183_skgoat', chessId: Object.freeze(['chess_char_1_11_a', 'chess_char_1_11_b']),
    from: Object.freeze(['miraShip', 'visiShip']), to: Object.freeze(['lethaniaShip', 'soloShip']) }),
  Object.freeze({ charId: 'char_426_billro', chessId: Object.freeze(['chess_char_4_24_a', 'chess_char_4_24_b']),
    from: Object.freeze(['sargonShip', 'deputShip']), to: Object.freeze(['lethaniaShip', 'sargonShip', 'swiftShip']) }),
  Object.freeze({ charId: 'char_4116_blkkgt', chessId: Object.freeze(['chess_char_6_19_a', 'chess_char_6_19_b']),
    from: Object.freeze(['swiftShip']), to: Object.freeze(['kazimierzShip', 'kjeragShip', 'lethaniaShip']) }),
]);

/**
 * 新干员的「休整期特质」：garrison_301…315（普通 _a / 精锐 _b），官方 act3 的 garrisonDataDict 原文照抄。
 *
 * 为什么新造 id：act2 的 garrison_13_a / 21_a / 05_a … 都是别家干员的特质（同号不同义），直接引用会把
 * 别人的效果装到这 15 人身上。黑板的 `key`（= effectKey）与 eventType/effectType 原样保留 ——
 * 引擎侧尚未实现的那几个 key（act3autochess_gar_event_battlestart / …_ursusexbondcnt / …_bondstackmax、
 * effectType SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR）在 sim 里是惰性的，见 ACT3_NEW_EFFECT_KEYS。
 *
 * 薇薇安娜官方有两条（garrison_152_a 触发 → garrison_156_a 生效），本作「每人恰好一条」，取**生效**那条
 * 156 的原文（自包含：blackboard 自己带 act3autochess_gar_effect_bondstackmax + max_add）；
 * 152（另一条给「同盟约干员叠层上限 +7」的触发器）记在案不上线。
 */
export const ACT3_GARRISONS = Object.freeze({
  garrison_301_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗开始时>使已激活的【乌萨斯】临时层数<@ba.vup>+4</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act3autochess_gar_event_battlestart',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_301_a',
      },
      {
        key: 'garrison_event_key',
        value: 0,
        valueStr: 'gar_event_battlestart',
      },
      {
        key: 'garrison_type',
        value: 0,
        valueStr: 'garrison_add_bond',
      },
      {
        key: 'bond_type',
        value: 0,
        valueStr: 'bond_by_id',
      },
      {
        key: 'bond_add_type',
        value: 0,
        valueStr: 'by_count',
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'ursusShip',
      },
      {
        key: 'bond_add_count',
        value: 4,
        valueStr: null,
      },
      {
        key: 'bond_add_as_tmp',
        value: 1,
        valueStr: null,
      },
    ],
  },
  garrison_301_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗开始时>使已激活的【乌萨斯】临时层数<@ba.vup>+8</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act3autochess_gar_event_battlestart',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_301_b',
      },
      {
        key: 'garrison_event_key',
        value: 0,
        valueStr: 'gar_event_battlestart',
      },
      {
        key: 'garrison_type',
        value: 0,
        valueStr: 'garrison_add_bond',
      },
      {
        key: 'bond_type',
        value: 0,
        valueStr: 'bond_by_id',
      },
      {
        key: 'bond_add_type',
        value: 0,
        valueStr: 'by_count',
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'ursusShip',
      },
      {
        key: 'bond_add_count',
        value: 8,
        valueStr: null,
      },
      {
        key: 'bond_add_as_tmp',
        value: 1,
        valueStr: null,
      },
    ],
  },
  garrison_302_a: {
    eventType: 'SERVER_PRICE',
    eventTypeDesc: '整备能力',
    eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_CHESS_PRICE',
    battleRuneKey: null,
    charLevel: 0,
    desc: '购买价格为<@ba.vup>1</>',
    blackboard: [
      {
        key: 'price',
        value: 2,
        valueStr: null,
      },
    ],
  },
  garrison_302_b: {
    eventType: 'SERVER_PRICE',
    eventTypeDesc: '整备能力',
    eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_CHESS_PRICE',
    battleRuneKey: null,
    charLevel: 0,
    desc: '购买价格为<@ba.vup>1</>',
    blackboard: [
      {
        key: 'price',
        value: 2,
        valueStr: null,
      },
    ],
  },
  garrison_303_a: {
    eventType: 'SERVER_BATTLE_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<进入休整期时>场上每有一名【乌萨斯】干员，转化<@ba.vup>1</>层【乌萨斯】临时层数为固定层数',
    blackboard: [
      {
        key: 'bond',
        value: 0,
        valueStr: 'ursusShip',
      },
      {
        key: 'bond2',
        value: 0,
        valueStr: 'ursusShip',
      },
      {
        key: 'count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_303_b: {
    eventType: 'SERVER_BATTLE_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<进入休整期时>场上每有一名【乌萨斯】干员，转化<@ba.vup>2</>层【乌萨斯】临时层数为固定层数',
    blackboard: [
      {
        key: 'bond',
        value: 0,
        valueStr: 'ursusShip',
      },
      {
        key: 'bond2',
        value: 0,
        valueStr: 'ursusShip',
      },
      {
        key: 'count',
        value: 2,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_304_a: {
    eventType: 'SERVER_GAIN',
    eventTypeDesc: '整备能力',
    eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_GAIN_EQUIP',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<获得时>获得一件乌萨斯呼吸器',
    blackboard: [
      {
        key: 'chess',
        value: 0,
        valueStr: 'chess_item_3_18_e_a',
      },
      {
        key: 'count',
        value: 1,
        valueStr: null,
      },
    ],
  },
  garrison_304_b: {
    eventType: 'SERVER_GAIN',
    eventTypeDesc: '整备能力',
    eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_GAIN_EQUIP',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<获得时>获得两件乌萨斯呼吸器',
    blackboard: [
      {
        key: 'chess',
        value: 0,
        valueStr: 'chess_item_3_18_e_a',
      },
      {
        key: 'count',
        value: 2,
        valueStr: null,
      },
    ],
  },
  garrison_305_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>部署时使已激活的【乌萨斯】【突袭】层数<@ba.vup>+4</>（每场战斗至多叠加12层）',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act2autochess_gar_event_onstart',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_305_a',
      },
      {
        key: 'garrison_event_key',
        value: 0,
        valueStr: 'gar_event_onstart',
      },
      {
        key: 'garrison_type',
        value: 0,
        valueStr: 'garrison_add_bond',
      },
      {
        key: 'bond_type',
        value: 0,
        valueStr: 'bond_by_id',
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'ursusShip,raidShip',
      },
      {
        key: 'bond_add_type',
        value: 0,
        valueStr: 'by_count',
      },
      {
        key: 'bond_add_count',
        value: 4,
        valueStr: null,
      },
      {
        key: 'max_add_count_per_battle',
        value: 12,
        valueStr: null,
      },
    ],
  },
  garrison_305_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>部署时使已激活的【乌萨斯】【突袭】层数<@ba.vup>+8</>（每场战斗至多叠加24层）',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act2autochess_gar_event_onstart',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_305_b',
      },
      {
        key: 'garrison_event_key',
        value: 0,
        valueStr: 'gar_event_onstart',
      },
      {
        key: 'garrison_type',
        value: 0,
        valueStr: 'garrison_add_bond',
      },
      {
        key: 'bond_type',
        value: 0,
        valueStr: 'bond_by_id',
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'ursusShip,raidShip',
      },
      {
        key: 'bond_add_type',
        value: 0,
        valueStr: 'by_count',
      },
      {
        key: 'bond_add_count',
        value: 8,
        valueStr: null,
      },
      {
        key: 'max_add_count_per_battle',
        value: 24,
        valueStr: null,
      },
    ],
  },
  garrison_306_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>【乌萨斯】每叠加2层，本干员攻击速度<@ba.vup>+1</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_eff_attrByBond',
      },
      {
        key: 'divide_num',
        value: 2,
        valueStr: null,
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'ursusShip',
      },
      {
        key: 'attack_speed',
        value: 1,
        valueStr: null,
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_306_a',
      },
    ],
  },
  garrison_306_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>【乌萨斯】每叠加1层，本干员攻击速度<@ba.vup>+1</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_eff_attrByBond',
      },
      {
        key: 'divide_num',
        value: 1,
        valueStr: null,
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'ursusShip',
      },
      {
        key: 'attack_speed',
        value: 1,
        valueStr: null,
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_306_b',
      },
    ],
  },
  garrison_307_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>【乌萨斯】【奇迹】每叠加10层，本干员技力自然回复速度<@ba.vup>+0.1</>/秒，攻击力<@ba.vup>+1%</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_eff_attrByBond',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_307_a',
      },
      {
        key: 'divide_num',
        value: 10,
        valueStr: null,
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'ursusShip,miraShip',
      },
      {
        key: 'atk',
        value: 0.009999999776482582,
        valueStr: null,
      },
      {
        key: 'sp_recovery_per_sec',
        value: 0.10000000149011612,
        valueStr: null,
      },
    ],
  },
  garrison_307_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>【乌萨斯】【奇迹】每叠加10层，本干员技力自然回复速度<@ba.vup>+0.2</>/秒，攻击力<@ba.vup>+2%</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_eff_attrByBond',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_307_b',
      },
      {
        key: 'divide_num',
        value: 10,
        valueStr: null,
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'ursusShip,miraShip',
      },
      {
        key: 'atk',
        value: 0.019999999552965164,
        valueStr: null,
      },
      {
        key: 'sp_recovery_per_sec',
        value: 0.20000000298023224,
        valueStr: null,
      },
    ],
  },
  garrison_308_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND',
    battleRuneKey: 'char_dynamic_ability_new',
    charLevel: 0,
    desc: '<战斗中>攻击范围内每有一名敌人被击倒使已激活的【乌萨斯】【迅捷】层数<@ba.vup>+1</>（每场战斗至多叠加16层）',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_event_enemykilled_inrange',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_308_a',
      },
      {
        key: 'garrison_event_key',
        value: 0,
        valueStr: 'gar_event_enemykilled_inrange',
      },
      {
        key: 'garrison_type',
        value: 0,
        valueStr: 'garrison_add_bond',
      },
      {
        key: 'bond_type',
        value: 0,
        valueStr: 'bond_by_id',
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'ursusShip,swiftShip',
      },
      {
        key: 'bond_add_type',
        value: 0,
        valueStr: 'by_count',
      },
      {
        key: 'bond_add_count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'max_add_count_per_battle',
        value: 16,
        valueStr: null,
      },
      {
        key: 'kill_count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'at_root',
        value: 1,
        valueStr: null,
      },
    ],
  },
  garrison_308_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND',
    battleRuneKey: 'char_dynamic_ability_new',
    charLevel: 0,
    desc: '<战斗中>攻击范围内每有一名敌人被击倒使已激活的【乌萨斯】【迅捷】层数<@ba.vup>+2</>（每场战斗至多叠加32层）',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_event_enemykilled_inrange',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_308_b',
      },
      {
        key: 'garrison_event_key',
        value: 0,
        valueStr: 'gar_event_enemykilled_inrange',
      },
      {
        key: 'garrison_type',
        value: 0,
        valueStr: 'garrison_add_bond',
      },
      {
        key: 'bond_type',
        value: 0,
        valueStr: 'bond_by_id',
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'ursusShip,swiftShip',
      },
      {
        key: 'bond_add_type',
        value: 0,
        valueStr: 'by_count',
      },
      {
        key: 'bond_add_count',
        value: 2,
        valueStr: null,
      },
      {
        key: 'max_add_count_per_battle',
        value: 32,
        valueStr: null,
      },
      {
        key: 'kill_count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'at_root',
        value: 1,
        valueStr: null,
      },
    ],
  },
  garrison_309_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>【乌萨斯】盟约获得强化：击倒单位时叠加的临时层数提升至4层；在场6名不同【乌萨斯】干员时，提升至6层',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act3autochess_gar_effect_ursusexbondcnt',
      },
      {
        key: 'ex_bond_cnt',
        value: 2,
        valueStr: null,
      },
      {
        key: 'ex_bond_cnt[power]',
        value: 2,
        valueStr: null,
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_309_a',
      },
    ],
  },
  garrison_309_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>【乌萨斯】盟约获得强化：击倒单位时叠加的临时层数提升至6层；在场6名不同【乌萨斯】干员时，提升至8层',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act3autochess_gar_effect_ursusexbondcnt',
      },
      {
        key: 'ex_bond_cnt',
        value: 4,
        valueStr: null,
      },
      {
        key: 'ex_bond_cnt[power]',
        value: 4,
        valueStr: null,
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_309_b',
      },
    ],
  },
  garrison_310_a: {
    eventType: 'SERVER_PREP_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<休整期结束时>使已激活的【莱塔尼亚】层数<@ba.vup>+4</>',
    blackboard: [
      {
        key: 'bond',
        value: 0,
        valueStr: 'lethaniaShip',
      },
      {
        key: 'count',
        value: 4,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_310_b: {
    eventType: 'SERVER_PREP_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<休整期结束时>使已激活的【莱塔尼亚】层数<@ba.vup>+8</>',
    blackboard: [
      {
        key: 'bond',
        value: 0,
        valueStr: 'lethaniaShip',
      },
      {
        key: 'count',
        value: 8,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_311_a: {
    eventType: 'SERVER_REFRESH_SHOP',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<刷新时>若为本回合首次主动刷新，使已激活的【莱塔尼亚】【叙拉古】层数<@ba.vup>+2</>（此干员在整备区也生效）',
    blackboard: [
      {
        key: 'refresh_cnt',
        value: 1,
        valueStr: null,
      },
      {
        key: 'bond',
        value: 0,
        valueStr: 'siracusaShip,lethaniaShip',
      },
      {
        key: 'layer',
        value: 2,
        valueStr: null,
      },
    ],
  },
  garrison_311_b: {
    eventType: 'SERVER_REFRESH_SHOP',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<刷新时>若为本回合首次主动刷新，使已激活的【叙拉古】【莱塔尼亚】层数<@ba.vup>+4</>（此干员在整备区也生效）',
    blackboard: [
      {
        key: 'refresh_cnt',
        value: 1,
        valueStr: null,
      },
      {
        key: 'bond',
        value: 0,
        valueStr: 'siracusaShip,lethaniaShip',
      },
      {
        key: 'layer',
        value: 4,
        valueStr: null,
      },
    ],
  },
  garrison_312_a: {
    eventType: 'SERVER_GAIN',
    eventTypeDesc: '整备能力',
    eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_GAIN_EQUIP',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<获得时>获得一件“莱塔尼亚小鼓”',
    blackboard: [
      {
        key: 'chess',
        value: 0,
        valueStr: 'chess_item_4_16_e_a',
      },
      {
        key: 'count',
        value: 1,
        valueStr: null,
      },
    ],
  },
  garrison_312_b: {
    eventType: 'SERVER_GAIN',
    eventTypeDesc: '整备能力',
    eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_GAIN_EQUIP',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<获得时>获得两件“莱塔尼亚小鼓”',
    blackboard: [
      {
        key: 'chess',
        value: 0,
        valueStr: 'chess_item_4_16_e_a',
      },
      {
        key: 'count',
        value: 2,
        valueStr: null,
      },
    ],
  },
  garrison_313_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND',
    battleRuneKey: 'char_dynamic_ability_new',
    charLevel: 0,
    desc: '<战斗中>攻击范围内每有一名敌人被击倒使已激活的【莱塔尼亚】【精准】层数<@ba.vup>+1</>（每回合至多叠加8层）',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_event_enemykilled_inrange',
      },
      {
        key: 'kill_count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'bond_type',
        value: 0,
        valueStr: 'bond_by_id',
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'lethaniaShip,preciShip',
      },
      {
        key: 'bond_add_count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'bond_add_type',
        value: 0,
        valueStr: 'by_count',
      },
      {
        key: 'max_add_count_per_battle',
        value: 8,
        valueStr: null,
      },
      {
        key: 'bond_use_char_range',
        value: 1,
        valueStr: null,
      },
      {
        key: 'garrison_type',
        value: 0,
        valueStr: 'garrison_add_bond',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_313_a',
      },
      {
        key: 'garrison_event_key',
        value: 0,
        valueStr: 'gar_event_enemykilled_inrange',
      },
    ],
  },
  garrison_313_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND',
    battleRuneKey: 'char_dynamic_ability_new',
    charLevel: 0,
    desc: '<战斗中>攻击范围内每有一名敌人被击倒使已激活的【莱塔尼亚】【精准】层数<@ba.vup>+2</>（每回合至多叠加16层）',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_event_enemykilled_inrange',
      },
      {
        key: 'kill_count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'bond_type',
        value: 0,
        valueStr: 'bond_by_id',
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'lethaniaShip,preciShip',
      },
      {
        key: 'bond_add_count',
        value: 2,
        valueStr: null,
      },
      {
        key: 'bond_add_type',
        value: 0,
        valueStr: 'by_count',
      },
      {
        key: 'max_add_count_per_battle',
        value: 16,
        valueStr: null,
      },
      {
        key: 'bond_use_char_range',
        value: 1,
        valueStr: null,
      },
      {
        key: 'garrison_type',
        value: 0,
        valueStr: 'garrison_add_bond',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_313_b',
      },
      {
        key: 'garrison_event_key',
        value: 0,
        valueStr: 'gar_event_enemykilled_inrange',
      },
    ],
  },
  garrison_314_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>【莱塔尼亚】【奥术】每叠加2层，本干员技力自然回复速度<@ba.vup>+0.02</>/秒，攻击力<@ba.vup>+1%</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_eff_attrByBond',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_314_a',
      },
      {
        key: 'divide_num',
        value: 2,
        valueStr: null,
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'lethaniaShip,arcaneShip',
      },
      {
        key: 'atk',
        value: 0.009999999776482582,
        valueStr: null,
      },
      {
        key: 'sp_recovery_per_sec',
        value: 0.019999999552965164,
        valueStr: null,
      },
    ],
  },
  garrison_314_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>【莱塔尼亚】【奥术】每叠加1层，本干员技力自然回复速度<@ba.vup>+0.02</>/秒，攻击力<@ba.vup>+1%</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_eff_attrByBond',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_314_b',
      },
      {
        key: 'divide_num',
        value: 1,
        valueStr: null,
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'lethaniaShip,arcaneShip',
      },
      {
        key: 'atk',
        value: 0.009999999776482582,
        valueStr: null,
      },
      {
        key: 'sp_recovery_per_sec',
        value: 0.019999999552965164,
        valueStr: null,
      },
    ],
  },
  garrison_315_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>场上其他与自身拥有相同盟约的干员在本回合战斗期的叠层上限<@ba.vup>+7</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act3autochess_gar_effect_bondstackmax',
      },
      {
        key: 'max_add',
        value: 7,
        valueStr: null,
      },
      {
        key: 'use_global_range',
        value: 1,
        valueStr: null,
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_315_a',
      },
      {
        key: 'filter_bond_by_self',
        value: 1,
        valueStr: null,
      },
    ],
  },
  garrison_315_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>场上其他与自身拥有相同盟约的干员在本回合战斗期的叠层上限<@ba.vup>+14</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act3autochess_gar_effect_bondstackmax',
      },
      {
        key: 'max_add',
        value: 14,
        valueStr: null,
      },
      {
        key: 'use_global_range',
        value: 1,
        valueStr: null,
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_315_b',
      },
      {
        key: 'filter_bond_by_self',
        value: 1,
        valueStr: null,
      },
    ],
  },
});

/**
 * 共享成员的特质按 act3 补齐（业主 2026-11-11 第五轮）。
 *
 * 核过四名共享成员（判据：**特质是不是挂在已退出的盟约上**）：
 *   折桠   garrison_69 = `bond=steadShip, count=4` —— 她已退出坚守 ⇒ **死效果**，换成 act3 的 184（本节）。
 *   地灵   garrison_25 = `SERVER_ADD_BOND_CHESS_ALL, count=2`（自身所属盟约 +2，与具体盟约无关）⇒ 不是死效果，**保留**。
 *           （act3 给的是 garrison_01「莱塔尼亚圈内击杀 +1/+2」，属换效果而非修死效果，留给业主定。）
 *   卡涅利安 garrison_49 = `SERVER_GAIN_EQUIP → chess_item_3_05_e_a`（发一件「迅捷作战粮」，与盟约无关）⇒ **保留**。
 *
 * ⚠ **装备 id 必须换成本作的号**（2026-11-12，业主实测「买车尼尔不给鼓、奥尔佳没发呼吸器」）：act3 按 identifier 重新
 * 编了装备号，同一件装备两季的 `chess_item_<阶>_<序>_e` 不同。照抄 act3 号会安静地发成**另一件装备**：
 *   奥尔佳 garrison_304 想发「乌萨斯呼吸器」= act3 `3_12`，本作是 `chess_item_3_18_e_a`（`3_12` 在本作是骑士储蓄罐）；
 *   车尔尼 garrison_312 想发「莱塔尼亚小鼓」= act3 `4_09`，本作是 `chess_item_4_16_e_a`（`4_09` 在本作是灼燃维式重锤）。
 * 全量对照表见 tools/act3-items.mjs 的 `ACT3_ITEM_ID_MAP`；`test/data.test.js` 现在会守这条（发装备的 garrison 目标
 * 必须是它名义上那件）。
 *           （act3 的 garrison_07 也是发「迅捷作战粮」，但物品 id 不同：3_04 vs 3_05 —— 同样留给业主。）
 *   锏     garrison_155（`bond_type=bond_self`，部署/获得时自身盟约 +8，至多 24）+ garrison_65
 *          （`SERVER_ADD_BOND_CHESS_ALL, count=8`）—— 都跟具体盟约无关 ⇒ **保留**（两条是 act2 原样，
 *          与 act3「一条 garrison_232」的差别记在案，不在本轮动）。
 *
 * 号段：184 在 act2 里没人用（act2 的 garrisonDataDict 只到 160 且 184 不存在）⇒ 直接复用官方 id，
 * 语义与官方逐字一致；不新造 316 这类 id，也不与 garrison_303（乌啾的
 * SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR，「场上每有一名乌萨斯干员转 N 层」）重复 —— 84 是**固定 N 层**，
 * effectType 也不同（SERVER_CONVERT_TEMP_BOND）。
 */
export const ACT3_SHARED_GARRISONS = Object.freeze({
  garrison_184_a: Object.freeze({
    eventType: 'SERVER_BATTLE_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_CONVERT_TEMP_BOND', battleRuneKey: null, charLevel: 0,
    desc: '<进入休整期时>转化<@ba.vup>2</>层【乌萨斯】临时层数为固定层数',
    blackboard: [
      { key: 'bond', value: 0, valueStr: 'ursusShip' },
      { key: 'count', value: 2, valueStr: null },
      { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' },
    ],
  }),
  garrison_184_b: Object.freeze({
    eventType: 'SERVER_BATTLE_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_CONVERT_TEMP_BOND', battleRuneKey: null, charLevel: 0,
    desc: '<进入休整期时>转化<@ba.vup>4</>层【乌萨斯】临时层数为固定层数',
    blackboard: [
      { key: 'bond', value: 0, valueStr: 'ursusShip' },
      { key: 'count', value: 4, valueStr: null },
      { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' },
    ],
  }),
});

/**
 * 共享成员按 act3 换特质（业主 2026-11-12：「地灵特质不正确，奶羊特质不正确把他们特质改成 act3 的」）。
 *
 * 三条都是 act2 的旧 id 号段（地灵 1_11、奶羊 6_20），官方 act3 把它们重编成 1_19 / 5_01，特质也换了一套：
 *   地灵   garrison_25（获得时自身盟约 +2）      → act3 garrison_01「攻击范围内每有一名敌人被击倒使已激活的
 *          【莱塔尼亚】层数 +1/+2（每回合至多叠加 1/2 层）」
 *   奶羊   garrison_140（开技能时最强盟约 +3）   → act3 garrison_10「攻击范围内每有一名敌人被击倒使已激活的
 *          【莱塔尼亚】【聚合】层数 +2/+4（每场战斗至多叠加 20/40 层）」
 * 原文、blackboard（含 kill_count / bond_id / bond_add_type / max_add_count_per_battle / at_root）逐字照抄
 * V3_1/garrisonDataDict.json 的 garrison_01_a/_b 与 garrison_10_a/_b；官方 id 在本作 act2 里已被别家占用
 * （garrison_01 是弱点伤害、garrison_10 是核心盟约每 3 层加属性）⇒ 新造 341…344。
 *
 * 战斗侧不用新写：effectType ADD_BOND + blackboard.key = act1autochess_gar_event_enemykilled_inrange 正是
 * server/sim/content/garrisons/battle.js 已经实现的那一条（冻河 308 / 黑键 313 / 聚合 317 同一条），
 * 「圈内击杀 → fireGain」的加层与每场上限全走既有路径。
 */
export const ACT3_ACT3_GARRISONS = Object.freeze({
  garrison_341_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'char_dynamic_ability_new', charLevel: 0,
    desc: '<战斗中>攻击范围内每有一名敌人被击倒使已激活的【莱塔尼亚】层数<@ba.vup>+1</>（每回合至多叠加1层）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_enemykilled_inrange' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_enemykilled_inrange' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_341_a' },
      { key: 'kill_count', value: 1, valueStr: null },
      { key: 'bond_type', value: 0, valueStr: 'bond_by_id' },
      { key: 'bond_id', value: 0, valueStr: 'lethaniaShip' },
      { key: 'bond_add_count', value: 1, valueStr: null },
      { key: 'bond_add_type', value: 0, valueStr: 'by_count' },
      { key: 'max_add_count_per_battle', value: 1, valueStr: null },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_add_bond' },
      { key: 'use_attack_range', value: 1, valueStr: null },
    ],
  }),
  garrison_341_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'char_dynamic_ability_new', charLevel: 0,
    desc: '<战斗中>攻击范围内每有一名敌人被击倒使已激活的【莱塔尼亚】层数<@ba.vup>+2</>（每回合至多叠加2层）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_enemykilled_inrange' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_enemykilled_inrange' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_341_b' },
      { key: 'kill_count', value: 1, valueStr: null },
      { key: 'bond_type', value: 0, valueStr: 'bond_by_id' },
      { key: 'bond_id', value: 0, valueStr: 'lethaniaShip' },
      { key: 'bond_add_count', value: 2, valueStr: null },
      { key: 'bond_add_type', value: 0, valueStr: 'by_count' },
      { key: 'max_add_count_per_battle', value: 2, valueStr: null },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_add_bond' },
      { key: 'use_attack_range', value: 1, valueStr: null },
    ],
  }),
  garrison_342_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'char_dynamic_ability_new', charLevel: 0,
    desc: '<战斗中>攻击范围内每有一名敌人被击倒使已激活的【莱塔尼亚】【聚合】层数<@ba.vup>+2</>（每场战斗至多叠加20层）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_enemykilled_inrange' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_342_a' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_enemykilled_inrange' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_add_bond' },
      { key: 'bond_type', value: 0, valueStr: 'bond_by_id' },
      { key: 'bond_id', value: 0, valueStr: 'lethaniaShip,docShip' },
      { key: 'bond_add_type', value: 0, valueStr: 'by_count' },
      { key: 'bond_add_count', value: 2, valueStr: null },
      { key: 'max_add_count_per_battle', value: 20, valueStr: null },
      { key: 'kill_count', value: 1, valueStr: null },
      { key: 'at_root', value: 1, valueStr: null },
    ],
  }),
  garrison_342_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'char_dynamic_ability_new', charLevel: 0,
    desc: '<战斗中>攻击范围内每有一名敌人被击倒使已激活的【莱塔尼亚】【聚合】层数<@ba.vup>+4</>（每场战斗至多叠加40层）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_enemykilled_inrange' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_342_b' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_enemykilled_inrange' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_add_bond' },
      { key: 'bond_type', value: 0, valueStr: 'bond_by_id' },
      { key: 'bond_id', value: 0, valueStr: 'lethaniaShip,docShip' },
      { key: 'bond_add_type', value: 0, valueStr: 'by_count' },
      { key: 'bond_add_count', value: 4, valueStr: null },
      { key: 'max_add_count_per_battle', value: 40, valueStr: null },
      { key: 'kill_count', value: 1, valueStr: null },
      { key: 'at_root', value: 1, valueStr: null },
    ],
  }),
});

/** 共享成员 → 新特质（棋子 id → garrison id），普通与精锐各一条。 */
export const ACT3_ACT3_TRAIT_OF = Object.freeze({
  chess_char_1_11_a: 'garrison_341_a',   // 地灵 普通：莱塔尼亚圈内击杀 +1（每回合至多 1 层）
  chess_char_1_11_b: 'garrison_341_b',   // 地灵 精锐：+2（每回合至多 2 层）
  chess_char_6_20_a: 'garrison_342_a',   // 纯烬艾雅法拉 普通：莱塔尼亚/聚合圈内击杀 +2（每战至多 20 层）
  chess_char_6_20_b: 'garrison_342_b',   // 纯烬艾雅法拉 精锐：+4（每战至多 40 层）
});

/** 哪名共享成员挂哪条（每人恰好一条：普通 _a / 精锐 _b，替换掉旧的那条）。 */
export const ACT3_SHARED_TRAIT_OF = Object.freeze({
  // 折桠：garrison_69（坚守向，已退出坚守）→ garrison_184（act3 原文）
  char_4207_branch: Object.freeze({
    chessId: Object.freeze(['chess_char_2_17_a', 'chess_char_2_17_b']),
    garrisonId: Object.freeze(['garrison_184_a', 'garrison_184_b']),
  }),
});

/**
 * 【莱塔尼亚】盟约的两条召唤物 —— 它们**不是** token，是官方 act3 的特殊敌人（业主 2026-11-11 第四轮：
 * 召唤物表现不对、不该占格）。原文取自参考实现 `data/regimen/enemies.json` 的两条
 * （对应客户端 enemy_database 的 enemy_9025_aclts / enemy_9026_acltm 那一批），数值与文本一个字节不改。
 *
 *   enemy_9025_aclts「一个小节」NORMAL / MELEE：HP 2350 / ATK 450 / DEF 0 / RES 0 / 移动 0.7 / 攻击间隔 3 /
 *     阻挡 1 / 射程 0.5 / 法术 / WALK / 质量 1；天赋 Bleeding.hp_ratio 0.1 + Bleeding.interval 1（自身缓慢流失生命）
 *   enemy_9026_acltm「一个乐部」ELITE / RANGED：HP 8500 / ATK 950 / DEF 450 / RES 30 / 移动 0.5 / 攻击间隔 3 /
 *     阻挡 2 / 射程 2.4 / 法术 / WALK / 质量 3；天赋 Aura.stackStep 10 + Aura.base_attack_speed 20 +
 *     Aura.attack_speed_per_stack 0 + 同一套 Bleeding；带一个 Sk1（spCost 3，INCREASE_WHEN_ATTACK，maxSp 3）
 *
 * 落地三处（都不是「棋子 / token」那一套）：
 *   ctx.enemyDb（levels/enemydata/enemy_database.json 的内存表）  ← 属性 / 天赋 / 技能 / 文本
 *   ctx.handbook.enemyData（enemy_handbook_table）              ← 图鉴名 / 编号 SP32·SP33 / 能力文本 / 伤害类型
 *   ctx.ac.randomEnemyAttributeDict                             ← enemyBattleEffectivenessFactor 0.5
 *     （be 与 attrPower 交给 buildEnemies 自己的公式：be = (hp·1 + atk·5 + def·3 + res·3) / beFactor
 *      ⇒ 9200 / 29380，attrPower 4600 / 14690，与参考实现逐值相同）
 *
 * 它们**不进** act.enemyInfoDict / specialEnemyInfoDict（⇒ acTypes 空、acType null）、不在任何 wave / boss 池里；
 * build-data 的 collectEnemyKeys 在 `direct` 快照**之后**才收它们 ⇒ tokenOnly = true
 * （与「炎佑」同一条路：只在战斗里由盟约效果生成，联防按 token action 路由）。
 */
export const ACT3_BOND_ENEMIES = Object.freeze({
  enemy_9025_aclts: Object.freeze({
    key: 'enemy_9025_aclts', name: '“一个小节”', rank: 'NORMAL', handbookIndex: 'SP32',
    desc: '【莱塔尼亚】盟约的召唤物，可以阻挡1个敌人；自身缓慢流失生命',
    abilities: ['可以阻挡1个敌人', '自身缓慢流失生命'],
    applyWay: 'MELEE', rangeRadius: 0.5, motion: 'WALK', levelType: 'NORMAL',
    maxHp: 2350, atk: 450, def: 0, res: 0, moveSpeed: 0.7, bat: 3, aspd: 100, blockCnt: 1, massLevel: 1, lpr: 0,
    hitRatePhys: 1, hitRateArts: 1, enemyTags: ['originiumartscraft'],
    talents: { 'Bleeding.hp_ratio': 0.1, 'Bleeding.interval': 1 },
    skills: [], sp: null,
  }),
  enemy_9026_acltm: Object.freeze({
    key: 'enemy_9026_acltm', name: '“一个乐部”', rank: 'ELITE', handbookIndex: 'SP33',
    desc: '【莱塔尼亚】盟约的召唤物，可以阻挡2个敌人；造成3次攻击后下一次攻击进行2连击；自身缓慢流失生命',
    abilities: ['可以阻挡2个敌人；进行远程法术攻击', '攻击3次后，下次攻击进行二连击', '自身缓慢流失生命'],
    applyWay: 'RANGED', rangeRadius: 2.4, motion: 'WALK', levelType: 'ELITE',
    maxHp: 8500, atk: 950, def: 450, res: 30, moveSpeed: 0.5, bat: 3, aspd: 100, blockCnt: 2, massLevel: 3, lpr: 0,
    hitRatePhys: 1, hitRateArts: 1, enemyTags: ['originiumartscraft'],
    talents: { 'Aura.stackStep': 10, 'Aura.base_attack_speed': 20, 'Aura.attack_speed_per_stack': 0, 'Bleeding.hp_ratio': 0.1, 'Bleeding.interval': 1 },
    skills: [{ prefabKey: 'Sk1', spCost: 3 }],
    sp: { spType: 'INCREASE_WHEN_ATTACK', maxSp: 3, initSp: 0, increment: 1 },
  }),
});
export const ACT3_BOND_ENEMY_KEYS = Object.freeze(Object.keys(ACT3_BOND_ENEMIES));

/**
 * 【聚合】的 4 名**新**干员棋子行（业主 2026-11-11 第六轮）：官方 act3 的 `chess_char_1_15_a` / `3_06_a` /
 * `4_22_a` / `6_11_a`，按 fork 的号段重建为 `chess_char_<tier>_80_a/_b`（identifier 312–319，
 * 接在 15 名乌萨斯/莱塔尼亚干员的 311 之后）。字段口径与 ACT3_ALL_CHESS 完全一致（PRESET + 自身补位）。
 */
export const ACT3_DOC_CHESS = Object.freeze({
  chess_char_1_80_a: Object.freeze({ charId: 'char_4041_chnut', tier: 1, identifier: 312, shopSortId: 15, chessType: 'PRESET', defaultSkillIndex: 0, defaultUniEquipId: 'uniequip_002_chnut', bondIds: ['docShip'], garrisonIds: ['garrison_319_a'], status: { evolvePhase: 'PHASE_1', charLevel: 55, skillLevel: 4, favorPoint: 0, equipLevel: 0 } }),
  chess_char_1_80_b: Object.freeze({ identifier: 313, isGolden: true, status: { evolvePhase: 'PHASE_2', charLevel: 50, skillLevel: 7, favorPoint: 0, equipLevel: 1 }, garrisonIds: ['garrison_319_b'] }),
  chess_char_3_80_a: Object.freeze({ charId: 'char_4222_taraxa', tier: 3, identifier: 314, shopSortId: 6, chessType: 'PRESET', defaultSkillIndex: 1, defaultUniEquipId: null, bondIds: ['yanShip', 'docShip'], garrisonIds: ['garrison_316_a'], status: { evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 } }),
  chess_char_3_80_b: Object.freeze({ identifier: 315, isGolden: true, status: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 }, garrisonIds: ['garrison_316_b'] }),
  chess_char_4_80_a: Object.freeze({ charId: 'char_179_cgbird', tier: 4, identifier: 316, shopSortId: 22, chessType: 'PRESET', defaultSkillIndex: 2, defaultUniEquipId: 'uniequip_002_cgbird', bondIds: ['docShip', 'emptyShip'], garrisonIds: ['garrison_318_a'], status: { evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 } }),
  chess_char_4_80_b: Object.freeze({ identifier: 317, isGolden: true, status: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 }, garrisonIds: ['garrison_318_b'] }),
  chess_char_6_80_a: Object.freeze({ charId: 'char_4202_haruka', tier: 6, identifier: 318, shopSortId: 11, chessType: 'PRESET', defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_002_haruka', bondIds: ['docShip', 'miraShip'], garrisonIds: ['garrison_317_a'], status: { evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 } }),
  chess_char_6_80_b: Object.freeze({ identifier: 319, isGolden: true, status: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 3 }, garrisonIds: ['garrison_317_b'] }),
});

/**
 * 【聚合】4 名新干员的休整期特质（官方 V3_1 的 garrison_36 / 113 / 163 / 115 原文照抄）。
 * 号段沿用 316…319（act2 的 garrisonDataDict 只到 160，但这几个官方 id 在 act2 里**已被别人占用**
 * —— 例如 garrison_163 是【伊比利亚】海沫的 —— 所以照旧新造 id、原文一字不改）。
 */
export const ACT3_DOC_GARRISONS = Object.freeze({
  garrison_316_a: Object.freeze({ eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond', effectType: 'SERVER_ADD_BOND_METHOD', battleRuneKey: null, charLevel: 0, desc: '<休整期结束时>本回合每获得过一名干员，使已激活的【炎】【聚合】层数<@ba.vup>+2</>（每回合至多叠加16层）', blackboard: [{ key: 'add_method', value: 0, valueStr: 'round_gain_char' }, { key: 'bond', value: 0, valueStr: 'yanShip,docShip' }, { key: 'multi', value: 2, valueStr: null }, { key: 'max', value: 16, valueStr: null }, { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' }] }),
  garrison_316_b: Object.freeze({ eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond', effectType: 'SERVER_ADD_BOND_METHOD', battleRuneKey: null, charLevel: 0, desc: '<休整期结束时>本回合每获得过一名干员，使已激活的【炎】【聚合】层数<@ba.vup>+4</>（每回合至多叠加32层）', blackboard: [{ key: 'add_method', value: 0, valueStr: 'round_gain_char' }, { key: 'bond', value: 0, valueStr: 'yanShip,docShip' }, { key: 'multi', value: 4, valueStr: null }, { key: 'max', value: 32, valueStr: null }, { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' }] }),
  garrison_317_a: Object.freeze({ eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond', effectType: 'ADD_BOND', battleRuneKey: 'char_dynamic_ability_new', charLevel: 0, desc: '<战斗中>攻击范围内每有一名敌人被击倒使已激活的【聚合】【奇迹】层数<@ba.vup>+1</>（每回合至多叠加12层）', blackboard: [{ key: 'key', value: 0, valueStr: 'act1autochess_gar_event_enemykilled_inrange' }, { key: 'garrison_key', value: 0, valueStr: 'garrison_317_a' }, { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_enemykilled_inrange' }, { key: 'kill_count', value: 1, valueStr: null }, { key: 'bond_type', value: 0, valueStr: 'bond_by_id' }, { key: 'bond_id', value: 0, valueStr: 'docShip,miraShip' }, { key: 'bond_add_type', value: 0, valueStr: 'by_count' }, { key: 'bond_add_count', value: 1, valueStr: null }, { key: 'max_add_count_per_battle', value: 12, valueStr: null }] }),
  garrison_317_b: Object.freeze({ eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond', effectType: 'ADD_BOND', battleRuneKey: 'char_dynamic_ability_new', charLevel: 0, desc: '<战斗中>攻击范围内每有一名敌人被击倒使已激活的【聚合】【奇迹】层数<@ba.vup>+2</>（每回合至多叠加24层）', blackboard: [{ key: 'key', value: 0, valueStr: 'act1autochess_gar_event_enemykilled_inrange' }, { key: 'garrison_key', value: 0, valueStr: 'garrison_317_b' }, { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_enemykilled_inrange' }, { key: 'kill_count', value: 1, valueStr: null }, { key: 'bond_type', value: 0, valueStr: 'bond_by_id' }, { key: 'bond_id', value: 0, valueStr: 'docShip,miraShip' }, { key: 'bond_add_type', value: 0, valueStr: 'by_count' }, { key: 'bond_add_count', value: 2, valueStr: null }, { key: 'max_add_count_per_battle', value: 24, valueStr: null }] }),
  garrison_318_a: Object.freeze({ eventType: 'SERVER_BATTLE_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond', effectType: 'SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR', battleRuneKey: null, charLevel: 0, desc: '<战斗结束时>每有一名存活的我方干员，使自身已激活的盟约层数<@ba.vup>+1</>', blackboard: [{ key: 'bond', value: 0, valueStr: 'SELF' }, { key: 'count', value: 1, valueStr: null }, { key: 'max_count', value: 9, valueStr: null }, { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' }] }),
  garrison_318_b: Object.freeze({ eventType: 'SERVER_BATTLE_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond', effectType: 'SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR', battleRuneKey: null, charLevel: 0, desc: '<战斗结束时>每有一名存活的我方干员，使自身已激活的盟约层数<@ba.vup>+2</>', blackboard: [{ key: 'bond', value: 0, valueStr: 'SELF' }, { key: 'count', value: 2, valueStr: null }, { key: 'max_count', value: 18, valueStr: null }, { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' }] }),
  garrison_319_a: Object.freeze({ eventType: 'SERVER_GAIN', eventTypeDesc: '单次叠加', eventTypeIcon: 'icon_bond', effectType: 'SERVER_ADD_BOND', battleRuneKey: null, charLevel: 0, desc: '<获得时>【聚合】层数<@ba.vup>+2</>', blackboard: [{ key: 'bond', value: 0, valueStr: 'docShip' }, { key: 'count', value: 2, valueStr: null }] }),
  garrison_319_b: Object.freeze({ eventType: 'SERVER_GAIN', eventTypeDesc: '单次叠加', eventTypeIcon: 'icon_bond', effectType: 'SERVER_ADD_BOND', battleRuneKey: null, charLevel: 0, desc: '<获得时>【聚合】层数<@ba.vup>+4</>', blackboard: [{ key: 'bond', value: 0, valueStr: 'docShip' }, { key: 'count', value: 4, valueStr: null }] }),
});

/**
 * 【卡西米尔】整体换 act3（业主 2026-11-13）：6 张**新**棋子行（普通 + 精锐 = 12 行）。
 *
 * 来源：参照实现 data/regimen/chess.json 的 chess_char_1_07 / 2_11 / 2_14 / 4_18 / 5_23 / 3_21
 * （3_21 是 r3 的历阵锐枪芬 —— act3【卡西米尔】10 名成员里唯一本作还没有的那位）。
 *
 * ⚠ 号段（与 ACT3_NEW_CHESS 的「act2 号段」同一条理由）：官方 act3 这 6 个 chessId 在本作**都已被别人占用**
 *   chess_char_1_07 = 普罗旺斯 / 2_11 = 风丸 / 2_14 = 调香师 / 4_18 = 泥岩（本轮被隐藏的那张）/ 5_23 = 录武官 /
 *   3_21 = 空弦。照抄官方 id 会把「灰喉」写成「普罗旺斯」。所以另开 chess_char_<tier>_8x 段
 *   （1_81 / 2_81 / 2_82 / 3_81 / 4_81 / 5_81，tier 2 有两名所以吃两个号），
 *   identifier 接在本作当前上限 321 之后从 322 起顺序排；_b 的 chessNormalIdLookupDict 指回 _a。
 *
 * 字段口径与 ACT3_NEW_CHESS 完全一致（官方 V3_1 行原值）：
 *   tier / shopSortId / defaultSkillIndex / defaultUniEquipId / bondIds / status  照 r3 行
 *   chessType —— 霍尔海雅与鸿雪官方是 NORMAL（补位干员 char_612_accast / char_611_acnipe），
 *     本作不做补位（与 ACT3_NEW_CHESS 那 7 行同一条取舍）⇒ 写成 PRESET（自身即补位），
 *     否则 shared/plugins/validate.js 的 NORMAL 补位链会要求 data/backups.json 里多出两份单位形态。
 *
 * 这 6 张里**只有历阵锐枪芬**是【卡西米尔】**成员**（见 ACT3_KAZIMIERZ_MEMBERS）；另外 5 张按 r3 挂在
 * 精准 / 灵巧 / 奇迹 / 奥术 / 萨尔贡上，由 ACT3_EXTRA_BOND_MEMBERS 自动写进那些盟约的 chessIdList。
 */
export const ACT3_KAZIMIERZ_CHESS = Object.freeze({
  // 灰喉 char_367_swllow：r3 chess_char_1_07（tier 1 / 精准）
  chess_char_1_81_a: Object.freeze({
    charId: 'char_367_swllow', tier: 1, identifier: 322, shopSortId: 7, chessType: 'PRESET',
    defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_002_swllow', bondIds: ['preciShip'],
    garrisonIds: ['garrison_206_a'],
    status: { evolvePhase: 'PHASE_1', charLevel: 55, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_1_81_b: Object.freeze({
    identifier: 323, isGolden: true, garrisonIds: ['garrison_206_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 50, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  // 云迹 char_4165_ctrail：r3 chess_char_2_11（tier 2 / 灵巧 + 奇迹），官方没有专属模组
  chess_char_2_81_a: Object.freeze({
    charId: 'char_4165_ctrail', tier: 2, identifier: 324, shopSortId: 11, chessType: 'PRESET',
    defaultSkillIndex: 1, defaultUniEquipId: null, bondIds: ['skillfulShip', 'miraShip'],
    garrisonIds: ['garrison_344_a'],
    status: { evolvePhase: 'PHASE_1', charLevel: 60, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_2_81_b: Object.freeze({
    identifier: 325, isGolden: true, garrisonIds: ['garrison_344_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 55, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  // 承曦格雷伊 char_1027_greyy2：r3 chess_char_2_14（tier 2 / 精准 + 灵巧）
  chess_char_2_82_a: Object.freeze({
    charId: 'char_1027_greyy2', tier: 2, identifier: 326, shopSortId: 14, chessType: 'PRESET',
    defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_002_greyy2', bondIds: ['preciShip', 'skillfulShip'],
    garrisonIds: ['garrison_345_a'],
    status: { evolvePhase: 'PHASE_1', charLevel: 60, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_2_82_b: Object.freeze({
    identifier: 327, isGolden: true, garrisonIds: ['garrison_345_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 55, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  // 历阵锐枪芬 char_1036_fang2：r3 chess_char_3_21（tier 3 / 卡西米尔 + 远见），官方 4 条特质
  chess_char_3_81_a: Object.freeze({
    charId: 'char_1036_fang2', tier: 3, identifier: 328, shopSortId: 21, chessType: 'PRESET',
    defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_002_fang2', bondIds: ['kazimierzShip', 'visiShip'],
    garrisonIds: ['garrison_170_a', 'garrison_171_a', 'garrison_223_a', 'garrison_224_a'],
    status: { evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_3_81_b: Object.freeze({
    identifier: 329, isGolden: true,
    garrisonIds: ['garrison_170_b', 'garrison_171_b', 'garrison_223_b', 'garrison_224_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  // 霍尔海雅（业主简称「雅雅」）char_4027_heyak：r3 chess_char_4_18（tier 4 / 奥术 + 精准）。官方 NORMAL → 本作 PRESET
  chess_char_4_81_a: Object.freeze({
    charId: 'char_4027_heyak', tier: 4, identifier: 330, shopSortId: 18, chessType: 'PRESET',
    defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_002_heyak', bondIds: ['arcaneShip', 'preciShip'],
    garrisonIds: ['garrison_346_a'],
    status: { evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_4_81_b: Object.freeze({
    identifier: 331, isGolden: true, garrisonIds: ['garrison_346_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  // 鸿雪 char_4055_bgsnow：r3 chess_char_5_23（tier 5 / 萨尔贡 + 精准）。官方 NORMAL → 本作 PRESET
  chess_char_5_81_a: Object.freeze({
    charId: 'char_4055_bgsnow', tier: 5, identifier: 332, shopSortId: 23, chessType: 'PRESET',
    defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_003_bgsnow', bondIds: ['sargonShip', 'preciShip'],
    garrisonIds: ['garrison_347_a'],
    status: { evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_5_81_b: Object.freeze({
    identifier: 333, isGolden: true, garrisonIds: ['garrison_347_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
});

/**
 * 上面 6 张的特质（V3_1/garrisonDataDict.json 原文照抄，只改自引用）。
 *
 * 号段的取舍：
 *   garrison_206_a/_b（灰喉：获得时精准 +2/+4）在本作 act2 的 garrisonDataDict 里**空着** ⇒ 直接复用官方 id。
 *   garrison_104 / 119 / 101 / 47（云迹 / 承曦格雷伊 / 霍尔海雅 / 鸿雪）在 act2 里是**别家干员**的特质
 *   （104 = 休整期结束自身盟约 +5、119 = 炎/奥术按获得人数加层、101 = 炎/突袭束缚增伤、47 = 自身及身后一格 +3），
 *   照抄 id 会把别人家的效果装到她们身上 ⇒ 新造 garrison_344…347（a/b 成对，共 8 条）。
 *   （业主给的段是 344…353；这里只需要 4 对 = 8 条，因此只用到 344–347，348–353 留空 —— [ASSUMED]。）
 *   garrison_170 / 171 / 223 / 224（历阵锐枪芬：击倒离场召唤整备区最右侧卡西米尔干员）在 act2 里同样空着 ⇒ 复用官方 id。
 *   blackboard 里自引用 garrison_key 与指向配对特质的 garrison_trigger_buff_garrison_key 都写成本行的新 id，
 *   与 ACT3_GARRISONS 的同一写法（自引用必须指向自己，否则引擎按 id 查不到效果）。
 *
 * 引擎侧：344…347 全是 act2 已有的 key（act1autochess_gar_event_useskill / SERVER_ADD_BOND / SERVER_GAIN_EQUIP），
 * 走既有 handler；170/223 的 key 是 act1autochess_gar_event_selfdead（已有）；
 * 171/224 引用 act3 的两个新 key（act3autochess_gar_effect_minus_respawn / …switchcharinhand[trigger]），
 * 引擎里还没有 handler ⇒ 惰性，但仍按官方原文写（写别的 key 等于换掉她的特质），已记入 ACT3_NEW_EFFECT_KEYS。
 */
export const ACT3_KAZIMIERZ_GARRISONS = Object.freeze({
  garrison_206_a: Object.freeze({
    eventType: 'SERVER_GAIN', eventTypeDesc: '单次叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND', battleRuneKey: null, charLevel: 0,
    desc: '<获得时>【精准】层数<@ba.vup>+2</>',
    blackboard: [
      { key: 'bond', value: 0, valueStr: 'preciShip' },
      { key: 'count', value: 2, valueStr: null },
    ],
  }),
  garrison_206_b: Object.freeze({
    eventType: 'SERVER_GAIN', eventTypeDesc: '单次叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND', battleRuneKey: null, charLevel: 0,
    desc: '<获得时>【精准】层数<@ba.vup>+4</>',
    blackboard: [
      { key: 'bond', value: 0, valueStr: 'preciShip' },
      { key: 'count', value: 4, valueStr: null },
    ],
  }),
  garrison_344_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>每次开启技能时使自身已激活的盟约层数<@ba.vup>+3</>（每回合至多叠加6层）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_useskill' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_useskill' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_add_bond' },
      { key: 'bond_type', value: 0, valueStr: 'bond_self' },
      { key: 'bond_add_type', value: 0, valueStr: 'by_count' },
      { key: 'bond_add_count', value: 3, valueStr: null },
      { key: 'max_add_count_per_battle', value: 6, valueStr: null },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_344_a' },
    ],
  }),
  garrison_344_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>每次开启技能时使自身已激活的盟约层数<@ba.vup>+6</>（每回合至多叠加12层）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_useskill' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_useskill' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_add_bond' },
      { key: 'bond_type', value: 0, valueStr: 'bond_self' },
      { key: 'bond_add_type', value: 0, valueStr: 'by_count' },
      { key: 'bond_add_count', value: 6, valueStr: null },
      { key: 'max_add_count_per_battle', value: 12, valueStr: null },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_344_b' },
    ],
  }),
  garrison_345_a: Object.freeze({
    eventType: 'SERVER_GAIN', eventTypeDesc: '整备能力', eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_GAIN_EQUIP', battleRuneKey: null, charLevel: 0,
    desc: '<获得时>获得一件精准狙击镜',
    blackboard: [
      { key: 'chess', value: 0, valueStr: 'chess_item_3_02_e_a' },
      { key: 'count', value: 1, valueStr: null },
    ],
  }),
  garrison_345_b: Object.freeze({
    eventType: 'SERVER_GAIN', eventTypeDesc: '整备能力', eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_GAIN_EQUIP', battleRuneKey: null, charLevel: 0,
    desc: '<获得时>获得两件精准狙击镜',
    blackboard: [
      { key: 'chess', value: 0, valueStr: 'chess_item_3_02_e_a' },
      { key: 'count', value: 2, valueStr: null },
    ],
  }),
  garrison_346_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>每次开启技能时使自身已激活的盟约层数<@ba.vup>+4</>（每场战斗至多叠加12层）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_useskill' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_useskill' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_add_bond' },
      { key: 'bond_type', value: 0, valueStr: 'bond_self' },
      { key: 'bond_add_type', value: 0, valueStr: 'by_count' },
      { key: 'bond_add_count', value: 4, valueStr: null },
      { key: 'max_add_count_per_battle', value: 12, valueStr: null },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_346_a' },
    ],
  }),
  garrison_346_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>每次开启技能时使自身已激活的盟约层数<@ba.vup>+8</>（每场战斗至多叠加24层）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_useskill' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_useskill' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_add_bond' },
      { key: 'bond_type', value: 0, valueStr: 'bond_self' },
      { key: 'bond_add_type', value: 0, valueStr: 'by_count' },
      { key: 'bond_add_count', value: 8, valueStr: null },
      { key: 'max_add_count_per_battle', value: 24, valueStr: null },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_346_b' },
    ],
  }),
  garrison_347_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>每次开启技能时使已激活的【萨尔贡】【精准】层数<@ba.vup>+4</>（每回合至多叠加16层）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_useskill' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_useskill' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_add_bond' },
      { key: 'bond_type', value: 0, valueStr: 'bond_by_id' },
      { key: 'bond_id', value: 0, valueStr: 'sargonShip,preciShip' },
      { key: 'bond_add_type', value: 0, valueStr: 'by_count' },
      { key: 'bond_add_count', value: 4, valueStr: null },
      { key: 'max_add_count_per_battle', value: 16, valueStr: null },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_347_a' },
    ],
  }),
  garrison_347_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>每次开启技能时使已激活的【萨尔贡】【精准】层数<@ba.vup>+8</>（每回合至多叠加32层）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_useskill' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_useskill' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_add_bond' },
      { key: 'bond_type', value: 0, valueStr: 'bond_by_id' },
      { key: 'bond_id', value: 0, valueStr: 'sargonShip,preciShip' },
      { key: 'bond_add_type', value: 0, valueStr: 'by_count' },
      { key: 'bond_add_count', value: 8, valueStr: null },
      { key: 'max_add_count_per_battle', value: 32, valueStr: null },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_347_b' },
    ],
  }),
  garrison_170_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>被击倒时召唤整备区的一名【卡西米尔】干员（优先选择最右侧）上场，并使整备区干员的当前再部署时间<@ba.vup>-30%</>',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_selfdead' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_170_a' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_selfdead' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_trigger_buff' },
      { key: 'garrison_trigger_buff_garrison_key', value: 0, valueStr: 'garrison_171_a' },
      { key: 'garrison_trigger_buff_key', value: 0, valueStr: 'act3autochess_gar_effect_minus_respawn' },
    ],
  }),
  garrison_170_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>被击倒时召唤整备区的一名【卡西米尔】干员（优先选择最右侧）上场，并使整备区干员的当前再部署时间<@ba.vup>-60%</>',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_selfdead' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_170_b' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_selfdead' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_trigger_buff' },
      { key: 'garrison_trigger_buff_garrison_key', value: 0, valueStr: 'garrison_171_b' },
      { key: 'garrison_trigger_buff_key', value: 0, valueStr: 'act3autochess_gar_effect_minus_respawn' },
    ],
  }),
  garrison_171_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '整备区干员的当前再部署时间<@ba.vup>-30%</>',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act3autochess_gar_effect_minus_respawn' },
      { key: 'use_to_hand', value: 1, valueStr: null },
      { key: 'use_to_attackrange', value: 0, valueStr: null },
      { key: 'is_ratio', value: 1, valueStr: null },
      { key: 'remaining_respawn_time', value: 0.7, valueStr: null },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_171_a' },
    ],
  }),
  garrison_171_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '整备区干员的当前再部署时间<@ba.vup>-60%</>',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act3autochess_gar_effect_minus_respawn' },
      { key: 'use_to_hand', value: 1, valueStr: null },
      { key: 'use_to_attackrange', value: 0, valueStr: null },
      { key: 'is_ratio', value: 1, valueStr: null },
      { key: 'remaining_respawn_time', value: 0.4, valueStr: null },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_171_b' },
    ],
  }),
  garrison_223_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>被击倒时召唤整备区的一名【卡西米尔】干员（优先选择最右侧）上场',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_selfdead' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_223_a' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_trigger_buff' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_selfdead' },
      { key: 'garrison_trigger_buff_key', value: 0, valueStr: 'act3autochess_gar_effect_switchcharinhand[trigger]' },
      { key: 'garrison_trigger_buff_garrison_key', value: 0, valueStr: 'garrison_224_a' },
    ],
  }),
  garrison_223_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>被击倒时召唤整备区的一名【卡西米尔】干员（优先选择最右侧）上场',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_selfdead' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_223_b' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_trigger_buff' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_selfdead' },
      { key: 'garrison_trigger_buff_key', value: 0, valueStr: 'act3autochess_gar_effect_switchcharinhand[trigger]' },
      { key: 'garrison_trigger_buff_garrison_key', value: 0, valueStr: 'garrison_224_b' },
    ],
  }),
  garrison_224_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '召唤整备区的一名【卡西米尔】干员（优先选择最右侧）上场',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act3autochess_gar_effect_switchcharinhand[trigger]' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_224_a' },
      { key: 'switch_bond_id', value: 0, valueStr: 'kazimierzShip' },
    ],
  }),
  garrison_224_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '召唤整备区的一名【卡西米尔】干员（优先选择最右侧）上场',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act3autochess_gar_effect_switchcharinhand[trigger]' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_224_b' },
      { key: 'switch_bond_id', value: 0, valueStr: 'kazimierzShip' },
    ],
  }),
});

/**
 * 官方 act3 的【卡西米尔】kazimierzShip（参照实现 data/regimen/bonds.json 逐字）。
 *
 * 与 fork（act2）自制版的差别：
 *   阈值同样是 [3,6]；identifier 8 → **7**（bondOrder 2、isCore true、weight 10 不变）
 *   powerIdList ['kazimierz','pinus'] 照旧
 *   effectId bondeffect_kazimierz → **bondeffect_kazimierz_2**（官方 act3 的第二方向）
 *   bb 换成 act3 八键：atk_when_born .2 / base_max_atk_when_born .5 / max_atk_when_born_per_stack .01 /
 *      power_bond_char_cnt 6 / ex_damage_duration 30 / ex_atk_scale_base .65 / ex_atk_scale_per_stack 0 /
 *      ex_atk_scale_max 20
 *   正文换成 act3 的：一档「每次部署 → 攻击力提升（上限受层数影响）」；二档「被击倒离场 + 召唤整备区最右
 *      卡西米尔干员（不改变激活状态）；开技能或部署后 30 秒内攻击附带 65% 攻击力真实伤害」。
 *      act2 的「阻挡每 2 秒 120% 真伤 + 晕眩」整段下线（那是 act2 的第二方向，不是这一条）。
 *
 * ⚠ 战斗侧：server/sim/content/bonds/core.js 的 BUFF_KEYS.kazimierzShip 目前仍指向 act2 的
 *   act2autochess_bond_eff_kazimierz，与这里的 act3autochess_bond_eff_kazimierz 不同 ⇒ 那边换实现时
 *   必须同步改那一行（本模块只负责写数据，不改 core.js —— installKazimierz 由另一名队友改）。
 */
export const ACT3_KAZIMIERZ = Object.freeze({
  bondId: 'kazimierzShip', name: '卡西米尔', identifier: 7, bondOrder: 2, activeCount: 3, weight: 10,
  powerIdList: Object.freeze(['kazimierz', 'pinus']),
  effectId: 'bondeffect_kazimierz_2', bbKey: 'act3autochess_bond_eff_kazimierz',
  isCore: true,
  desc: '每次有干员部署时，【卡西米尔】干员攻击力<@ba.vup>提升</>持续至战斗结束<@autochess.gray>（上限受层数影响）</>\n<在场<@autochess.dgreen>6</>名不同【卡西米尔】干员>【卡西米尔】地面干员被击倒时离场，并召唤整备区最右侧的【卡西米尔】干员上场<@autochess.gray>（不改变当前盟约的激活状态）</>；【卡西米尔】干员开启技能或部署后<@ba.vup>30</>秒内攻击时附带攻击力<@ba.vup>65%</>的真实伤害',
  effectDesc: '每次有干员部署时【卡西米尔】干员攻击力+20%（至多<@ba.vup>+{0:0%}</>），持续至战斗结束<@ba.acrem>（受层数影响）</>\n<在场<@ba.vup>6</>名不同的【卡西米尔】干员>【卡西米尔】地面干员被击倒时离场并召唤整备区最右侧【卡西米尔】干员加入战斗（不改变当前盟约的激活状态）；【卡西米尔】干员开启技能或部署后30秒内攻击时附带攻击力<@ba.vup>65%</>的真实伤害',
  bb: Object.freeze({
    atk_when_born: 0.2, base_max_atk_when_born: 0.5, max_atk_when_born_per_stack: 0.01,
    power_bond_char_cnt: 6, ex_damage_duration: 30,
    ex_atk_scale_base: 0.65, ex_atk_scale_per_stack: 0, ex_atk_scale_max: 20,
  }),
  descParamBaseList: Object.freeze(['base_max_atk_when_born']),
  descParamPerStackList: Object.freeze(['max_atk_when_born_per_stack']),
});

/**
 * act3【卡西米尔】的 10 名成员（顺序照抄 r3 bonds.json 的 kazimierzShip.members）：用**本作**的 chessId
 * （官方 act3 与 act2 不是同一套号段）。历阵锐枪芬是本轮新造的第 6 张棋子（chess_char_3_81）。
 */
export const ACT3_KAZIMIERZ_MEMBERS = Object.freeze([
  Object.freeze({ charId: 'char_237_gravel', chessId: Object.freeze(['chess_char_2_12_a', 'chess_char_2_12_b']) }),   // 砾
  Object.freeze({ charId: 'char_496_wildmn', chessId: Object.freeze(['chess_char_1_19_a', 'chess_char_1_19_b']) }),   // 野鬃
  Object.freeze({ charId: 'char_423_blemsh', chessId: Object.freeze(['chess_char_3_12_a', 'chess_char_3_12_b']) }),   // 瑕光
  Object.freeze({ charId: 'char_430_fartth', chessId: Object.freeze(['chess_char_4_20_a', 'chess_char_4_20_b']) }),   // 远牙
  Object.freeze({ charId: 'char_4064_mlynar', chessId: Object.freeze(['chess_char_5_19_a', 'chess_char_5_19_b']) }),  // 玛恩纳
  Object.freeze({ charId: 'char_1014_nearl2', chessId: Object.freeze(['chess_char_6_17_a', 'chess_char_6_17_b']) }), // 耀骑士临光
  Object.freeze({ charId: 'char_4098_vvana', chessId: Object.freeze(['chess_char_5_72_a', 'chess_char_5_72_b']) }),   // 薇薇安娜
  Object.freeze({ charId: 'char_4116_blkkgt', chessId: Object.freeze(['chess_char_6_19_a', 'chess_char_6_19_b']) }),  // 锏
  Object.freeze({ charId: 'char_1036_fang2', chessId: Object.freeze(['chess_char_3_81_a', 'chess_char_3_81_b']) }),   // 历阵锐枪芬（新）
  Object.freeze({ charId: 'char_420_flamtl', chessId: Object.freeze(['chess_char_4_19_a', 'chess_char_4_19_b']) }),   // 焰尾
]);

/**
 * act2 名单里、act3 没有的两名（从 kazimierzShip 退出：chess 行摘掉 bondIds + 每条盟约的 chessIdList 摘人）。
 * 流星同时也挂 soloShip（那条保留，只摘 kazimierzShip）；灰毫另挂 steadShip（同样保留）。
 */
export const ACT3_KAZIMIERZ_DROPPED = Object.freeze([
  Object.freeze({ charId: 'char_199_yak', chessId: Object.freeze(['chess_char_3_17_a', 'chess_char_3_17_b']) }),     // 流星
  Object.freeze({ charId: 'char_272_strong', chessId: Object.freeze(['chess_char_2_18_a', 'chess_char_2_18_b']) }), // 灰毫
]);

/**
 * 退出 act3 的 5 张 act2 棋子（业主 2026-11-13：把 act2 的 5 张换成 act3 的 5 张）。
 *
 *   chess_char_1_09_a 跃跃 / chess_char_2_13_a 蒂比 / chess_char_2_09_a 休谟斯 /
 *   chess_char_4_18_a 泥岩 / chess_char_4_06_a 寒芒克洛丝
 *
 * 为什么**隐藏**而不是删行：这 5 条 chess 行仍被 kit 引用（server/sim/content/kits/index.js 的 KIT_FILES 里
 * 有 chess_char_1_09-caper.js 等 5 个文件，kits_layout.test.js 会核对「每个文件对应一条数据行」），
 * 删掉行会让 build-data / 测试报缺。isHidden = true 之后 data/chess.json 的 visible 为 false，
 * gamedata.js 的 visibleChess 就不再收它们 ⇒ 不进商店池（visible 读的是 shop.isHidden，两处都要写）。
 *
 * 同时从**所有**盟约的 chessIdList 里摘掉（照 ACT3_IBERIA_MEMBERS 那段「每一条盟约的 chessIdList 两侧一起改」
 * 的写法），并清空它们的 bondIds —— 只摘 chessIdList 不清 bondIds，data.test.js 的
 * 「每条 chess 的 bonds 都能在 members 里找到」会红（成员表由 chessIdList 派生）。
 */
export const ACT3_RETIRED_CHESS = Object.freeze([
  'chess_char_1_09_a',   // 跃跃（tier 1，精准）
  'chess_char_2_13_a',   // 蒂比（tier 2，迅捷 / 灵巧）
  'chess_char_2_09_a',   // 休谟斯（tier 2，突袭）
  'chess_char_4_18_a',   // 泥岩（tier 4，独行）
  'chess_char_4_06_a',   // 寒芒克洛丝（tier 4，精准）
  // 业主 2026-11-14「删除干员灰毫」：灰毫（char_431_ashlok，tier 2，只挂【坚守】）整张卡下线。
  'chess_char_2_18_a',   // 灰毫（tier 2，坚守）
  // 业主 2026-11-14「删除干员流星」：流星（char_126_shotst，tier 3，只挂【独行】）整张卡下线。
  'chess_char_3_17_a',   // 流星（tier 3，独行）
  // 业主 2026-11-14 第二轮「移除星熊，录武官，百炼嘉维尔，菲莱」：
  //   · 星熊（char_136_hsguma，tier 4，只挂【炎】）—— 摘掉之后没有盟约；
  //   · 录武官（char_4196_reckpr）—— 本作两张行（tier 4 隐藏 + tier 5 可见）一起下线；
  //   · 百炼嘉维尔（char_1026_gvial2）—— 两张行（tier 4 可见 + tier 5 隐藏）一起下线；
  //   · 菲莱（char_4148_philae，tier 3，萨尔贡）—— act3 里没有她，摘掉后【萨尔贡】正好是 act3 那 10 人。
  // 都是「隐藏 + 摘出所有盟约」（与上面同一套写法），行本身留着：kit 文件与 golden 仍按 id 引用。
  'chess_char_4_17_a',   // 星熊（tier 4，炎）
  'chess_char_4_15_a',   // 录武官（tier 4，隐藏行）
  'chess_char_5_23_a',   // 录武官（tier 5，可见行）
  'chess_char_4_23_a',   // 百炼嘉维尔（tier 4，可见行）
  'chess_char_5_18_a',   // 百炼嘉维尔（tier 5，隐藏行）
  'chess_char_3_06_a',   // 菲莱（tier 3，萨尔贡）
  // 业主 2026-11-15「把叙拉古干员换成 act3 的」：act3 的【叙拉古】10 人里没有这 5 位（他们只出现在 act2 的 12 人名单上）。
  // 都是「隐藏 + 摘出所有盟约」，行本身留着（kit 与 golden 仍按 id 引用）。
  //   · 普罗旺斯 char_145_prove（tier 1，只挂叙拉古）—— 退掉之后没有盟约；
  //   · 德克萨斯 char_102_texas（tier 1，独行 + 叙拉古）—— 保留【独行】，只退叙拉古；
  //   · 巫恋 char_254_vodfox（tier 3，叙拉古 + 助力）—— 隐藏行，退叙拉古；
  //   · 阿罗玛 char_446_aroma（tier 4，叙拉古 + 奥术）—— 退叙拉古；
  //   · 缄默德克萨斯 char_1028_texas2（tier 4，叙拉古 + 突袭）—— 退叙拉古。
  'chess_char_1_07_a',   // 普罗旺斯（tier 1，叙拉古）
  'chess_char_1_08_a',   // 德克萨斯（tier 1，独行 + 叙拉古）
  'chess_char_3_15_a',   // 巫恋（tier 3，隐藏行：叙拉古 + 助力）
  'chess_char_4_10_a',   // 阿罗玛（tier 4，叙拉古 + 奥术）
  'chess_char_4_16_a',   // 缄默德克萨斯（tier 4，叙拉古 + 突袭）
  // 业主 2026-11-15「删除调香师」+ 三条盟约换 act3：
  //   · 调香师 char_181_flower（tier 2）—— act3 的 26 条盟约名单里都没有她；
  //   · 赫默 char_108_silent（tier 2，只挂【远见】）—— 退出远见后一条盟约都不剩。
  // 「一条盟约都不剩」为什么要下线：server/match/pool.js 的禁用判据是 bonds.length > 0 && 全部在禁用集里，
  // 空 bonds 的干员永远禁不到 —— 等于一张没有归属的白卡。行本身留着（kit / golden 仍按 id 引用）。
  // ⚠ 风丸 char_4016_kazema 不在这里：act3 里她是正常可抽的（不屈），走 ACT3_VMA_REBOND。
  'chess_char_2_14_a',   // 调香师（tier 2）
  'chess_char_2_02_a',   // 赫默（tier 2，远见）
]);

/**
 * ACT3_RETIRED_CHESS 里**本来就不可见**的那些（官方 act2 里 isHidden 已经是 true）。
 *
 * 为什么要单列：build-data 的可见数校验是「112 − 退役数 + …」，而退役**不会**让这几位从 112 里掉出去 ——
 * 它们本来就没在里面。不单列会把期望值算小 2（2026-11-14 第二轮实测：136 vs 138）。
 * 未单列的条目一律按「原本可见」计。
 */
export const ACT3_RETIRED_ALREADY_HIDDEN = Object.freeze([
  'chess_char_4_15_a',   // 录武官的 tier-4 行：官方 act2 里就是隐藏的（可见的是 tier-5 那张）
  'chess_char_5_18_a',   // 百炼嘉维尔的 tier-5 行：同上（可见的是 tier-4 那张）
  'chess_char_3_15_a',   // 巫恋：官方 act2 里就是隐藏行（2026-11-15 退叙拉古时一并下线）
]);



// =====================================================================================================================
// 业主 2026-11-14「把卡西米尔干员的等阶和特质都改成 act3 的；把萨尔贡改成 act3 的；
//              迷迭香，仇白，烛煌，余，夕改成 act3 的；把逻各斯，黍按 act3 的加入」
// =====================================================================================================================

/*
 * 这一段的做法与前面【卡西米尔】那次（ACT3_KAZIMIERZ_*）同一条通道，只是覆盖面更大：
 *
 *   · 卡西米尔 10 名 + 萨尔贡 10 名 → **等阶 + 特质 + 盟约归属**全按 act3；
 *   · 迷迭香 / 仇白 / 烛煌 / 余 / 夕 5 名 → 同上（她们不属于这两条盟约，但业主点名要一起对齐）；
 *   · 逻各斯 / 黍 2 名 → 本作没有，按 act3 **新造棋子行**（ACT3_ALIGN_NEW_CHESS）；
 *   · 森蚺 / 真言 2 名 → 萨尔贡 act3 名单里本作缺的那两位，同样新造棋子行；
 *   · 伺夜 1 名 → 只换盟约与特质（行已在卡池，阶与 act3 一致）。
 *
 * 与【卡西米尔】上一轮的关键差别：那一轮给 6 名新干员**新造**了 chess_char_<阶>_8x 行（本作没有那几位）。
 * 这一轮多数**已在卡池**，所以不新造行，只改现有行的 bondIds / garrisonIds + charShopChessDatas 的 chessLevel。
 * 改 chessId 会连带掉线 kit（server/sim/content/kits/ops/chess_char_6_12-rosmon.js 等按 id 索引）与所有按 id 写的
 * 测试 —— 与 ACT3_TIER_OVERRIDES 那里「只改阶、不改 id」是同一条取舍，记在案。
 */

/**
 * act3 对齐引入的**新特质行**（官方 V3_1/garrisonDataDict.json 原文照抄，只改自引用与装备名）。
 *
 * 号段 348…：本作 act2 的 garrisonDataDict 只到 347，而官方 act3 那些 id 在 act2 里大都被别家干员占着 ——
 * garrison_67 是格雷伊、garrison_94 是佩佩、garrison_41 是崖心、garrison_38 是斯卡蒂 —— 照抄 id 会把别人的
 * 特质装到这些人身上。因此只对**文本与 fork 已有行逐字相同**的那 8 条（历阵锐枪芬的 170/171/223/224）原样复用，
 * 其余全部新造。
 *
 * blackboard 里两处必须改：
 *   1) garrison_key 自引用指向本行自己的新 id（引擎按 id 查效果，指错就静默失效）；
 *   2) chess（发放的装备）换成**本作**同名的哪一件 —— 两季按 identifier 重编了装备号，
 *      迅捷作战粮 act3=chess_item_3_04_e_a、本作=chess_item_3_05_e_a（3_04 在本作是炎国短刀）。
 *      守卫见 test/data.test.js「发装备的特质，granted id 必须是它 desc 里点名的那件」。
 */
export const ACT3_ALIGN_GARRISONS = Object.freeze({
  garrison_348_a: Object.freeze({
    eventType: "SERVER_GAIN", eventTypeDesc: "整备能力", eventTypeIcon: "icon_gold",
    effectType: "SERVER_GAIN_EQUIP", battleRuneKey: null, charLevel: 0,
    desc: "<获得时>获得一件“迅捷作战粮”",
    blackboard: [
      { key: "chess", value: 0, valueStr: "chess_item_3_05_e_a" },
      { key: "count", value: 1, valueStr: null },
    ],
  }),
  garrison_348_b: Object.freeze({
    eventType: "SERVER_GAIN", eventTypeDesc: "整备能力", eventTypeIcon: "icon_gold",
    effectType: "SERVER_GAIN_EQUIP", battleRuneKey: null, charLevel: 0,
    desc: "<获得时>获得两件“迅捷作战粮”",
    blackboard: [
      { key: "chess", value: 0, valueStr: "chess_item_3_05_e_a" },
      { key: "count", value: 2, valueStr: null },
    ],
  }),
  garrison_366_a: Object.freeze({
    eventType: "SERVER_PREP_FIN", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND_METHOD", battleRuneKey: null, charLevel: 0,
    desc: "<休整期结束时>整备区每有一名干员，使已激活的【卡西米尔】【迅捷】层数<@ba.vup>+1</>",
    blackboard: [
      { key: "add_method", value: 0, valueStr: "hand_count" },
      { key: "bond", value: 0, valueStr: "swiftShip,kazimierzShip" },
      { key: "multi", value: 1, valueStr: null },
      { key: "conditionkey", value: 0, valueStr: "character_target_inboard" },
    ],
  }),
  garrison_366_b: Object.freeze({
    eventType: "SERVER_PREP_FIN", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND_METHOD", battleRuneKey: null, charLevel: 0,
    desc: "<休整期结束时>整备区每有一名干员，使已激活的【卡西米尔】【迅捷】层数<@ba.vup>+2</>",
    blackboard: [
      { key: "add_method", value: 0, valueStr: "hand_count" },
      { key: "bond", value: 0, valueStr: "swiftShip,kazimierzShip" },
      { key: "multi", value: 2, valueStr: null },
      { key: "conditionkey", value: 0, valueStr: "character_target_inboard" },
    ],
  }),
  garrison_367_a: Object.freeze({
    eventType: "SERVER_PREP_FIN", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND_METHOD", battleRuneKey: null, charLevel: 0,
    desc: "<休整期结束时>本回合每获得过一名干员<@ba.vup>(已获得{showtag_value_1}名)</>，使已激活的【炎】【奥术】层数<@ba.vup>+2</>（每回合至多叠加24层）",
    blackboard: [
      { key: "add_method", value: 0, valueStr: "round_gain_char" },
      { key: "bond", value: 0, valueStr: "yanShip,arcaneShip" },
      { key: "multi", value: 2, valueStr: null },
      { key: "max", value: 24, valueStr: null },
      { key: "conditionkey", value: 0, valueStr: "character_target_inboard" },
    ],
  }),
  garrison_367_b: Object.freeze({
    eventType: "SERVER_PREP_FIN", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND_METHOD", battleRuneKey: null, charLevel: 0,
    desc: "<休整期结束时>本回合每获得过一名干员<@ba.vup>(已获得{showtag_value_1}名)</>，使已激活的【炎】【奥术】层数<@ba.vup>+4</>（每回合至多叠加48层）",
    blackboard: [
      { key: "add_method", value: 0, valueStr: "round_gain_char" },
      { key: "bond", value: 0, valueStr: "yanShip,arcaneShip" },
      { key: "multi", value: 4, valueStr: null },
      { key: "max", value: 48, valueStr: null },
      { key: "conditionkey", value: 0, valueStr: "character_target_inboard" },
    ],
  }),
  garrison_368_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "攻击范围内及整备区干员的再部署时间-3秒",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_effect_minus_respawn" },
      { key: "use_to_hand", value: 1, valueStr: null },
      { key: "use_to_attackrange", value: 1, valueStr: null },
      { key: "remaining_respawn_time", value: 3, valueStr: null },
      { key: "is_ratio", value: 0, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_368_a" },
    ],
  }),
  garrison_368_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "攻击范围内及整备区干员的再部署时间-6秒",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_effect_minus_respawn" },
      { key: "use_to_hand", value: 1, valueStr: null },
      { key: "use_to_attackrange", value: 1, valueStr: null },
      { key: "remaining_respawn_time", value: 6, valueStr: null },
      { key: "is_ratio", value: 0, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_368_b" },
    ],
  }),
  garrison_369_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>场上其他与自身拥有相同盟约的干员在本回合战斗期的叠层上限<@ba.vup>+7</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_event_battlestart" },
      { key: "garrison_key", value: 0, valueStr: "garrison_369_a" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_battlestart" },
      { key: "garrison_type", value: 0, valueStr: "garrison_trigger_buff" },
      { key: "garrison_trigger_buff_key", value: 0, valueStr: "act3autochess_gar_effect_bondstackmax" },
      { key: "garrison_trigger_buff_garrison_key", value: 0, valueStr: "garrison_156_a" },
      { key: "garrison_executed_on_start", value: 1, valueStr: null },
    ],
  }),
  garrison_369_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>场上其他与自身拥有相同盟约的干员在本回合战斗期的叠层上限<@ba.vup>+14</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_event_battlestart" },
      { key: "garrison_key", value: 0, valueStr: "garrison_369_b" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_battlestart" },
      { key: "garrison_type", value: 0, valueStr: "garrison_trigger_buff" },
      { key: "garrison_trigger_buff_key", value: 0, valueStr: "act3autochess_gar_effect_bondstackmax" },
      { key: "garrison_trigger_buff_garrison_key", value: 0, valueStr: "garrison_156_b" },
      { key: "garrison_executed_on_start", value: 1, valueStr: null },
    ],
  }),
  garrison_370_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>场上其他与自身拥有相同盟约的干员在本回合战斗期的叠层上限<@ba.vup>+7</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_effect_bondstackmax" },
      { key: "max_add", value: 7, valueStr: null },
      { key: "use_global_range", value: 1, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_370_a" },
      { key: "filter_bond_by_self", value: 1, valueStr: null },
    ],
  }),
  garrison_370_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>场上其他与自身拥有相同盟约的干员在本回合战斗期的叠层上限<@ba.vup>+14</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_effect_bondstackmax" },
      { key: "max_add", value: 14, valueStr: null },
      { key: "use_global_range", value: 1, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_370_b" },
      { key: "filter_bond_by_self", value: 1, valueStr: null },
    ],
  }),
  garrison_371_a: Object.freeze({
    eventType: "SERVER_PREP_START", eventTypeDesc: "整备能力", eventTypeIcon: "icon_gold",
    effectType: "SERVER_POOL_EQUIP", battleRuneKey: null, charLevel: 0,
    desc: "<进入休整期时>获得1件“盟约之币”或“萨尔贡浓茶”，有小概率发现“拟态物质”",
    blackboard: [
      { key: "pool", value: 0, valueStr: "pool_equip_pasngr" },
      { key: "count", value: 1, valueStr: null },
      { key: "conditionkey", value: 0, valueStr: "character_target_inboard" },
    ],
  }),
  garrison_371_b: Object.freeze({
    eventType: "SERVER_PREP_START", eventTypeDesc: "整备能力", eventTypeIcon: "icon_gold",
    effectType: "SERVER_POOL_EQUIP", battleRuneKey: null, charLevel: 0,
    desc: "<进入休整期时>获得2件“盟约之币”或“萨尔贡浓茶”，有小概率发现“拟态物质”",
    blackboard: [
      { key: "pool", value: 0, valueStr: "pool_equip_pasngr" },
      { key: "count", value: 2, valueStr: null },
      { key: "conditionkey", value: 0, valueStr: "character_target_inboard" },
    ],
  }),
  garrison_372_a: Object.freeze({
    eventType: "SERVER_GAIN", eventTypeDesc: "单次叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND", battleRuneKey: null, charLevel: 0,
    desc: "<获得时>【炎】层数<@ba.vup>+8</>，【远见】层数<@ba.vup>+4</>",
    blackboard: [
      { key: "bond", value: 0, valueStr: "yanShip" },
      { key: "count", value: 8, valueStr: null },
    ],
  }),
  garrison_372_b: Object.freeze({
    eventType: "SERVER_GAIN", eventTypeDesc: "单次叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND", battleRuneKey: null, charLevel: 0,
    desc: "<获得时>【炎】层数<@ba.vup>+16</>，【远见】层数<@ba.vup>+8</>",
    blackboard: [
      { key: "bond", value: 0, valueStr: "yanShip" },
      { key: "count", value: 16, valueStr: null },
    ],
  }),
  garrison_373_a: Object.freeze({
    eventType: "SERVER_GAIN", eventTypeDesc: "单次叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND", battleRuneKey: null, charLevel: 0,
    desc: "<获得时>【远见】层数<@ba.vup>+5</>",
    blackboard: [
      { key: "bond", value: 0, valueStr: "visiShip" },
      { key: "count", value: 5, valueStr: null },
    ],
  }),
  garrison_373_b: Object.freeze({
    eventType: "SERVER_GAIN", eventTypeDesc: "单次叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND", battleRuneKey: null, charLevel: 0,
    desc: "<获得时>【远见】层数<@ba.vup>+10</>",
    blackboard: [
      { key: "bond", value: 0, valueStr: "visiShip" },
      { key: "count", value: 10, valueStr: null },
    ],
  }),
  garrison_374_a: Object.freeze({
    eventType: "SERVER_GAIN", eventTypeDesc: "单次叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND", battleRuneKey: null, charLevel: 0,
    desc: "<获得时>【远见】层数<@ba.vup>+4</>",
    blackboard: [
      { key: "bond", value: 0, valueStr: "visiShip" },
      { key: "count", value: 4, valueStr: null },
    ],
  }),
  garrison_374_b: Object.freeze({
    eventType: "SERVER_GAIN", eventTypeDesc: "单次叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND", battleRuneKey: null, charLevel: 0,
    desc: "<获得时>【远见】层数<@ba.vup>+8</>",
    blackboard: [
      { key: "bond", value: 0, valueStr: "visiShip" },
      { key: "count", value: 8, valueStr: null },
    ],
  }),
  garrison_375_a: Object.freeze({
    eventType: "SERVER_GAIN", eventTypeDesc: "单次叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND", battleRuneKey: null, charLevel: 0,
    desc: "<获得时>【奥术】层数<@ba.vup>+10</>",
    blackboard: [
      { key: "bond", value: 0, valueStr: "arcaneShip" },
      { key: "count", value: 10, valueStr: null },
    ],
  }),
  garrison_375_b: Object.freeze({
    eventType: "SERVER_GAIN", eventTypeDesc: "单次叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND", battleRuneKey: null, charLevel: 0,
    desc: "<获得时>【奥术】层数<@ba.vup>+20</>",
    blackboard: [
      { key: "bond", value: 0, valueStr: "arcaneShip" },
      { key: "count", value: 20, valueStr: null },
    ],
  }),
  garrison_376_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>【卡西米尔】【谢拉格】【莱塔尼亚】每叠加6层，本干员技力自然回复速度<@ba.vup>+0.01</>/秒，生命上限<@ba.vup>+1%</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_eff_attrByBond" },
      { key: "garrison_key", value: 0, valueStr: "garrison_376_a" },
      { key: "divide_num", value: 6, valueStr: null },
      { key: "bond_id", value: 0, valueStr: "lethaniaShip,kjeragShip,kazimierzShip" },
      { key: "sp_recovery_per_sec", value: 0.009999999776482582, valueStr: null },
      { key: "max_hp", value: 0.009999999776482582, valueStr: null },
    ],
  }),
  garrison_376_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>【卡西米尔】【谢拉格】【莱塔尼亚】每叠加3层，本干员技力自然回复速度<@ba.vup>+0.01</>/秒，生命上限<@ba.vup>+1%</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_eff_attrByBond" },
      { key: "garrison_key", value: 0, valueStr: "garrison_376_b" },
      { key: "divide_num", value: 3, valueStr: null },
      { key: "bond_id", value: 0, valueStr: "lethaniaShip,kjeragShip,kazimierzShip" },
      { key: "sp_recovery_per_sec", value: 0.009999999776482582, valueStr: null },
      { key: "max_hp", value: 0.009999999776482582, valueStr: null },
    ],
  }),
  garrison_377_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "使身前一格干员回复<@ba.vup>2</>点技力",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_effect_addsp_inrange" },
      { key: "garrison_key", value: 0, valueStr: "garrison_377_a" },
      { key: "sp", value: 2, valueStr: null },
      { key: "range_id", value: 0, valueStr: "1-5" },
      { key: "use_attack_range", value: 0, valueStr: null },
    ],
  }),
  garrison_377_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "使身前一格干员回复<@ba.vup>4</>点技力",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_effect_addsp_inrange" },
      { key: "garrison_key", value: 0, valueStr: "garrison_377_b" },
      { key: "sp", value: 4, valueStr: null },
      { key: "range_id", value: 0, valueStr: "1-5" },
      { key: "use_attack_range", value: 0, valueStr: null },
    ],
  }),
  garrison_378_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "char_dynamic_ability_new", charLevel: 0,
    desc: "<战斗中>周围八格每有一名敌人或干员进入沉睡或眩晕时使身后一格干员已激活的盟约层数<@ba.vup>+1</>（每回合至多叠加9层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_event_allyenemy_sleepstun_inrange" },
      { key: "garrison_key", value: 0, valueStr: "garrison_378_a" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_allyenemy_sleepstun_inrange" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_allinrange" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 1, valueStr: null },
      { key: "max_add_count_per_battle", value: 9, valueStr: null },
      { key: "range_id", value: 0, valueStr: "x-4" },
      { key: "bond_range_id", value: 0, valueStr: "b-4" },
    ],
  }),
  garrison_378_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "char_dynamic_ability_new", charLevel: 0,
    desc: "<战斗中>周围八格每有一名敌人或干员进入沉睡或眩晕时使自身及身后一格干员已激活的盟约层数<@ba.vup>+2</>（每回合至多叠加18层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_event_allyenemy_sleepstun_inrange" },
      { key: "garrison_key", value: 0, valueStr: "garrison_378_b" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_allyenemy_sleepstun_inrange" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_allinrange" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 2, valueStr: null },
      { key: "max_add_count_per_battle", value: 18, valueStr: null },
      { key: "range_id", value: 0, valueStr: "x-4" },
      { key: "bond_range_id", value: 0, valueStr: "b-4" },
    ],
  }),
  // 森蚺 / 真言（业主 2026-11-14「把萨尔贡改成 act3 的」）：官方 act3 的 garrison_162 / garrison_48 原文，
  // 号段 379 / 380（本作没有这两条同名特质，而官方 act3 的号在 act2 里是别家的 ⇒ 新造）。
  garrison_379_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>部署时使已激活的【萨尔贡】【不屈】盟约层数+4（每回合至多叠加12层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_event_onstart" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_onstart" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "sargonShip,indomShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 4, valueStr: null },
      { key: "max_add_count_per_battle", value: 12, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_379_a" },
    ],
  }),
  garrison_379_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>部署时使已激活的【萨尔贡】【不屈】盟约层数+8（每回合至多叠加24层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_event_onstart" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_onstart" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "sargonShip,indomShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 8, valueStr: null },
      { key: "max_add_count_per_battle", value: 24, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_379_b" },
    ],
  }),
  garrison_380_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>【萨尔贡】每叠加5层，本干员攻击力<@ba.vup>+1%</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_eff_attrByBond" },
      { key: "divide_num", value: 5, valueStr: null },
      { key: "bond_id", value: 0, valueStr: "sargonShip" },
      { key: "atk", value: 0.01, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_380_a" },
    ],
  }),
  garrison_380_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>【萨尔贡】每叠加5层，本干员攻击力<@ba.vup>+2%</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_eff_attrByBond" },
      { key: "divide_num", value: 5, valueStr: null },
      { key: "bond_id", value: 0, valueStr: "sargonShip" },
      { key: "atk", value: 0.02, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_380_b" },
    ],
  }),
  // 业主 2026-11-15「叙拉古干员等阶特质都改成 act3 的」：6 条 act3 特质（各带精锐档），号段 387…398。
  // 拉普兰德 获得时【叙拉古】+2 · 忍冬 获得时 免费刷新升级计数 · 伺夜 击杀 +2（第二条）·
  // 安洁莉娜 休整期结束 刷新次数→【叙拉古】/→【奇迹】 · 荒芜拉普兰德 击杀 +2（上限 20，精锐给全体）。


  // 业主 2026-11-15「按 act3 加入可露希尔」「把叙拉古干员换成 act3 的」：可露希尔 / 奥斯塔 / 贝洛内 / 斥罪 的特质，
  // 号段 383…386。本作这几条官方 id 都已被别人占着（125 = 萨草的金色档、73/78/90 是别家干员），所以新造。


  // 伺夜（业主 2026-11-14 第二轮「伺夜的盟约和特质改成 act3」）：官方 act3 的 garrison_75 / garrison_76，
  // 号段 381 / 382。两条都**必须新造 id** —— 本作的 garrison_75 是「部署时【卡西米尔】+1 / 被击倒时【不屈】+2」
  // （就是他原来那条），garrison_76 是「获得时获得变形同构体」（chess_char_6_11 的）。
  garrison_381_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>造成的伤害变为弱点伤害（根据敌人的防御力与法术抗性变换伤害类型）；\n每击倒一名敌人使已激活的【叙拉古】【精准】层数<@ba.vup>+2</>（每回合至多叠加8层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_eff_chaos" },
      { key: "garrison_key", value: 0, valueStr: "garrison_381_a" },
    ],
  }),
  garrison_381_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>造成的伤害变为弱点伤害（根据敌人的防御力与法术抗性变换伤害类型）；\n每击倒一名敌人使已激活的【叙拉古】【精准】层数<@ba.vup>+4</>（每回合至多叠加16层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_eff_chaos" },
      { key: "garrison_key", value: 0, valueStr: "garrison_381_b" },
    ],
  }),
  garrison_382_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>每击倒一名敌人使已激活的【叙拉古】【精准】层数<@ba.vup>+2</>（每回合至多叠加8层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_event_selfkillenemy" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_selfkillenemy" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "check_cnt", value: 1, valueStr: null },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "siracusaShip,preciShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 2, valueStr: null },
      { key: "max_add_count_per_battle", value: 8, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_382_a" },
    ],
  }),
  garrison_382_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>每击倒一名敌人使已激活的【叙拉古】【精准】层数<@ba.vup>+4</>（每回合至多叠加16层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_event_selfkillenemy" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_selfkillenemy" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "check_cnt", value: 1, valueStr: null },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "siracusaShip,preciShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 4, valueStr: null },
      { key: "max_add_count_per_battle", value: 16, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_382_b" },
    ],
  }),
  garrison_349_a: Object.freeze({
    eventType: "SERVER_GAIN", eventTypeDesc: "单次叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND", battleRuneKey: null, charLevel: 0,
    desc: "<获得时>【炎】【灵巧】层数<@ba.vup>+6</>",
    blackboard: [
      { key: "bond", value: 0, valueStr: "yanShip,skillfulShip" },
      { key: "count", value: 6, valueStr: null },
    ],
  }),
  garrison_349_b: Object.freeze({
    eventType: "SERVER_GAIN", eventTypeDesc: "单次叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND", battleRuneKey: null, charLevel: 0,
    desc: "<获得时>【炎】【灵巧】层数<@ba.vup>+12</>",
    blackboard: [
      { key: "bond", value: 0, valueStr: "yanShip,skillfulShip" },
      { key: "count", value: 12, valueStr: null },
    ],
  }),
  garrison_350_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "char_dynamic_ability_new", charLevel: 0,
    desc: "<战斗中>周围八格每有一名敌人触发元素损伤爆发使自身已激活的盟约层数<@ba.vup>+1</>（每回合至多叠加8层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_event_enemy_epbreak_inrange" },
      { key: "at_root", value: 1, valueStr: null },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_enemy_epbreak_inrange" },
      { key: "garrison_prob_key", value: 1, valueStr: null },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_self" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 1, valueStr: null },
      { key: "max_add_count_per_battle", value: 8, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_350_a" },
      { key: "range_id", value: 0, valueStr: "x-4" },
    ],
  }),
  garrison_350_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "char_dynamic_ability_new", charLevel: 0,
    desc: "<战斗中>周围八格每有一名敌人触发元素损伤爆发使自身已激活的盟约层数<@ba.vup>+2</>（每回合至多叠加16层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_event_enemy_epbreak_inrange" },
      { key: "at_root", value: 1, valueStr: null },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_enemy_epbreak_inrange" },
      { key: "garrison_prob_key", value: 1, valueStr: null },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_self" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 2, valueStr: null },
      { key: "max_add_count_per_battle", value: 16, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_350_b" },
      { key: "range_id", value: 0, valueStr: "x-4" },
    ],
  }),
  garrison_351_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "char_dynamic_ability_new", charLevel: 0,
    desc: "<战斗中>攻击范围内每有一名敌人触发元素损伤爆发使已激活的【炎】【维多利亚】层数<@ba.vup>+1</>（每回合至多叠加12层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_event_enemy_epbreak_inrange" },
      { key: "at_root", value: 1, valueStr: null },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_enemy_epbreak_inrange" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "yanShip,victoriaShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 1, valueStr: null },
      { key: "max_add_count_per_battle", value: 12, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_351_a" },
    ],
  }),
  garrison_351_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "char_dynamic_ability_new", charLevel: 0,
    desc: "<战斗中>攻击范围内每有一名敌人触发元素损伤爆发使已激活的【炎】【维多利亚】层数<@ba.vup>+2</>（每回合至多叠加24层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_event_enemy_epbreak_inrange" },
      { key: "at_root", value: 1, valueStr: null },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_enemy_epbreak_inrange" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "yanShip,victoriaShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 2, valueStr: null },
      { key: "max_add_count_per_battle", value: 24, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_351_b" },
    ],
  }),
  garrison_352_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>每次开启技能时使已激活的【萨尔贡】层数<@ba.vup>+1</>（每回合至多叠加2层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_event_useskill" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_useskill" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "sargonShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 1, valueStr: null },
      { key: "max_add_count_per_battle", value: 2, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_352_a" },
    ],
  }),
  garrison_352_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>每次开启技能时使已激活的【萨尔贡】层数<@ba.vup>+2</>（每回合至多叠加4层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_event_useskill" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_useskill" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "sargonShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 2, valueStr: null },
      { key: "max_add_count_per_battle", value: 4, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_352_b" },
    ],
  }),
  garrison_353_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>每次开启技能时使已激活的【萨尔贡】【坚守】层数<@ba.vup>+2</>（每回合至多叠加4层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_event_useskill" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_useskill" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "sargonShip,steadShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 2, valueStr: null },
      { key: "max_add_count_per_battle", value: 4, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_353_a" },
    ],
  }),
  garrison_353_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>每次开启技能时使已激活的【萨尔贡】【坚守】层数<@ba.vup>+4</>（每回合至多叠加8层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_event_useskill" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_useskill" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "sargonShip,steadShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 4, valueStr: null },
      { key: "max_add_count_per_battle", value: 8, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_353_b" },
    ],
  }),
  garrison_354_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>每次开启技能时使身前一格干员回复<@ba.vup>2</>点技力",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_event_useskill" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_useskill" },
      { key: "garrison_key", value: 0, valueStr: "garrison_354_a" },
      { key: "garrison_type", value: 0, valueStr: "garrison_trigger_buff" },
      { key: "garrison_trigger_buff_garrison_key", value: 0, valueStr: "garrison_233_a" },
      { key: "garrison_trigger_buff_key", value: 0, valueStr: "act3autochess_gar_effect_addsp_inrange" },
    ],
  }),
  garrison_354_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>每次开启技能时使身前一格干员回复<@ba.vup>4</>点技力",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_event_useskill" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_useskill" },
      { key: "garrison_key", value: 0, valueStr: "garrison_354_b" },
      { key: "garrison_type", value: 0, valueStr: "garrison_trigger_buff" },
      { key: "garrison_trigger_buff_garrison_key", value: 0, valueStr: "garrison_233_b" },
      { key: "garrison_trigger_buff_key", value: 0, valueStr: "act3autochess_gar_effect_addsp_inrange" },
    ],
  }),
  garrison_355_a: Object.freeze({
    eventType: "SERVER_PRICE", eventTypeDesc: "整备能力", eventTypeIcon: "icon_gold",
    effectType: "SERVER_CHESS_PRICE", battleRuneKey: null, charLevel: 0,
    desc: "购买价格为<@ba.vup>1</>",
    blackboard: [
      { key: "price", value: 2, valueStr: null },
    ],
  }),
  garrison_355_b: Object.freeze({
    eventType: "SERVER_PRICE", eventTypeDesc: "整备能力", eventTypeIcon: "icon_gold",
    effectType: "SERVER_CHESS_PRICE", battleRuneKey: null, charLevel: 0,
    desc: "购买价格为<@ba.vup>1</>",
    blackboard: [
      { key: "price", value: 2, valueStr: null },
    ],
  }),
  garrison_356_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>每次开启技能时使已激活的【萨尔贡】【精准】层数<@ba.vup>+4</>（每回合至多叠加16层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_event_useskill" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_useskill" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "sargonShip,preciShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 4, valueStr: null },
      { key: "max_add_count_per_battle", value: 16, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_356_a" },
    ],
  }),
  garrison_356_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>每次开启技能时使已激活的【萨尔贡】【精准】层数<@ba.vup>+8</>（每回合至多叠加32层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_event_useskill" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_useskill" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "sargonShip,preciShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 8, valueStr: null },
      { key: "max_add_count_per_battle", value: 32, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_356_b" },
    ],
  }),
  garrison_357_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "char_dynamic_ability_new", charLevel: 0,
    desc: "<战斗中>周围八格每有一名敌人或干员进入沉睡或眩晕时使自身及身后一格干员已激活的盟约层数<@ba.vup>+1</>（每回合至多叠加9层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_event_allyenemy_sleepstun_inrange" },
      { key: "garrison_key", value: 0, valueStr: "garrison_357_a" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_allyenemy_sleepstun_inrange" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_self" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 1, valueStr: null },
      { key: "max_add_count_per_battle", value: 9, valueStr: null },
      { key: "range_id", value: 0, valueStr: "x-4" },
    ],
  }),
  garrison_357_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "char_dynamic_ability_new", charLevel: 0,
    desc: "<战斗中>周围八格每有一名敌人或干员进入沉睡或眩晕时使自身及身后一格干员已激活的盟约层数<@ba.vup>+2</>（每回合至多叠加18层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_event_allyenemy_sleepstun_inrange" },
      { key: "garrison_key", value: 0, valueStr: "garrison_357_b" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_allyenemy_sleepstun_inrange" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_self" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 2, valueStr: null },
      { key: "max_add_count_per_battle", value: 18, valueStr: null },
      { key: "range_id", value: 0, valueStr: "x-4" },
    ],
  }),
  garrison_358_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>被击倒时召唤整备区最右侧的【卡西米尔】【突袭】干员上场，并使自身及被召唤干员已激活的盟约层数<@ba.vup>+6</>（每名干员每回合至多叠加12层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_effect_switchhand_triggergar" },
      { key: "garrison_key", value: 0, valueStr: "garrison_358_a" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_self" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 6, valueStr: null },
      { key: "max_add_count_per_battle", value: 12, valueStr: null },
      { key: "switch_bond_id", value: 0, valueStr: "kazimierzShip,raidShip" },
    ],
  }),
  garrison_358_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>被击倒时召唤整备区最右侧的【卡西米尔】【突袭】干员上场，并使自身及被召唤干员已激活的盟约层数<@ba.vup>+12</>（每名干员每回合至多叠加24层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act3autochess_gar_effect_switchhand_triggergar" },
      { key: "garrison_key", value: 0, valueStr: "garrison_358_b" },
      { key: "switch_bond_id", value: 0, valueStr: "kazimierzShip,raidShip" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_self" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 12, valueStr: null },
      { key: "max_add_count_per_battle", value: 24, valueStr: null },
    ],
  }),
  garrison_359_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>部署时使已激活的【卡西米尔】【不屈】层数<@ba.vup>+2</>（每场战斗至多叠加12层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_event_onstart" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_onstart" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "kazimierzShip,indomShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 2, valueStr: null },
      { key: "max_add_count_per_battle", value: 12, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_359_a" },
    ],
  }),
  garrison_359_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>部署时使已激活的【卡西米尔】【不屈】层数<@ba.vup>+4</>（每场战斗至多叠加24层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_event_onstart" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_onstart" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "kazimierzShip,indomShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 4, valueStr: null },
      { key: "max_add_count_per_battle", value: 24, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_359_b" },
    ],
  }),
  garrison_360_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>部署时使已激活的【卡西米尔】层数<@ba.vup>+1</>（每回合至多叠加2层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_event_onstart" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_onstart" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "kazimierzShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 1, valueStr: null },
      { key: "max_add_count_per_battle", value: 2, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_360_a" },
    ],
  }),
  garrison_360_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>部署时使已激活的【卡西米尔】层数<@ba.vup>+2</>（每回合至多叠加4层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_event_onstart" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_onstart" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_by_id" },
      { key: "bond_id", value: 0, valueStr: "kazimierzShip" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 2, valueStr: null },
      { key: "max_add_count_per_battle", value: 4, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_360_b" },
    ],
  }),
  garrison_361_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>部署时使自身已激活的盟约层数<@ba.vup>+3</>（每场战斗至多叠加9层）\n",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_event_onstart" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_onstart" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_self" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 3, valueStr: null },
      { key: "max_add_count_per_battle", value: 9, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_361_a" },
    ],
  }),
  garrison_361_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>部署时使自身已激活的盟约层数<@ba.vup>+6</>（每场战斗至多叠加18层）",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_event_onstart" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_onstart" },
      { key: "garrison_type", value: 0, valueStr: "garrison_add_bond" },
      { key: "bond_type", value: 0, valueStr: "bond_self" },
      { key: "bond_add_type", value: 0, valueStr: "by_count" },
      { key: "bond_add_count", value: 6, valueStr: null },
      { key: "max_add_count_per_battle", value: 18, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_361_b" },
    ],
  }),
  garrison_362_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "char_dynamic_ability_new", charLevel: 0,
    desc: "<战斗中>攻击范围内每有一名敌人被击倒使攻击范围内及整备区中的干员再部署时间<@ba.vup>-3秒</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_event_enemykilled_inrange" },
      { key: "garrison_key", value: 0, valueStr: "garrison_362_a" },
      { key: "garrison_type", value: 0, valueStr: "garrison_trigger_buff" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_enemykilled_inrange" },
      { key: "kill_count", value: 1, valueStr: null },
      { key: "garrison_trigger_buff_key", value: 0, valueStr: "act3autochess_gar_effect_minus_respawn" },
      { key: "garrison_trigger_buff_garrison_key", value: 0, valueStr: "garrison_150_a" },
    ],
  }),
  garrison_362_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "char_dynamic_ability_new", charLevel: 0,
    desc: "<战斗中>攻击范围内每有一名敌人被击倒使攻击范围内及整备区中的干员再部署时间<@ba.vup>-6秒</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_event_enemykilled_inrange" },
      { key: "garrison_key", value: 0, valueStr: "garrison_362_b" },
      { key: "garrison_type", value: 0, valueStr: "garrison_trigger_buff" },
      { key: "garrison_event_key", value: 0, valueStr: "gar_event_enemykilled_inrange" },
      { key: "kill_count", value: 1, valueStr: null },
      { key: "garrison_trigger_buff_key", value: 0, valueStr: "act3autochess_gar_effect_minus_respawn" },
      { key: "garrison_trigger_buff_garrison_key", value: 0, valueStr: "garrison_150_b" },
    ],
  }),
  garrison_363_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>【卡西米尔】每叠加5层，本干员部署后100秒内基础攻击力<@ba.vup>+10</>、基础生命上限<@ba.vup>+50</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_eff_attrByBond_add_onstart" },
      { key: "divide_num", value: 5, valueStr: null },
      { key: "bond_id", value: 0, valueStr: "kazimierzShip" },
      { key: "atk", value: 10, valueStr: null },
      { key: "max_hp", value: 50, valueStr: null },
      { key: "duration", value: 100, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_363_a" },
    ],
  }),
  garrison_363_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "作战能力", eventTypeIcon: "icon_battle",
    effectType: "GAIN_BUFF", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<战斗中>【卡西米尔】每叠加5层，本干员部署后100秒内基础攻击力<@ba.vup>+20</>、基础生命上限<@ba.vup>+100</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act2autochess_gar_eff_attrByBond_add_onstart" },
      { key: "divide_num", value: 5, valueStr: null },
      { key: "bond_id", value: 0, valueStr: "kazimierzShip" },
      { key: "atk", value: 20, valueStr: null },
      { key: "max_hp", value: 100, valueStr: null },
      { key: "duration", value: 100, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_363_b" },
    ],
  }),
  garrison_364_a: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<获得时>【奥术】层数<@ba.vup>+10</>，【远见】层数<@ba.vup>+5</>\n<战斗中>【奥术】【远见】每叠加3层，本干员攻击速度<@ba.vup>+1</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_eff_attrByBond" },
      { key: "divide_num", value: 3, valueStr: null },
      { key: "bond_id", value: 0, valueStr: "arcaneShip,visiShip" },
      { key: "attack_speed", value: 1, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_364_a" },
    ],
  }),
  garrison_364_b: Object.freeze({
    eventType: "IN_BATTLE", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "ADD_BOND", battleRuneKey: "env_gbuff_new_with_verify", charLevel: 0,
    desc: "<获得时>【奥术】层数<@ba.vup>+20</>，【远见】层数<@ba.vup>+10</>\n<战斗中>【奥术】【远见】每叠加3层，本干员攻击速度<@ba.vup>+2</>",
    blackboard: [
      { key: "key", value: 0, valueStr: "act1autochess_gar_eff_attrByBond" },
      { key: "divide_num", value: 3, valueStr: null },
      { key: "bond_id", value: 0, valueStr: "arcaneShip,visiShip" },
      { key: "attack_speed", value: 2, valueStr: null },
      { key: "garrison_key", value: 0, valueStr: "garrison_364_b" },
    ],
  }),
  garrison_365_a: Object.freeze({
    eventType: "SERVER_PREP_FIN", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND", battleRuneKey: null, charLevel: 0,
    desc: "<休整期结束时>使已激活的【精准】【助力】层数<@ba.vup>+10</>",
    blackboard: [
      { key: "bond", value: 0, valueStr: "preciShip,deputShip" },
      { key: "count", value: 10, valueStr: null },
      { key: "conditionkey", value: 0, valueStr: "character_target_inboard" },
    ],
  }),
  garrison_365_b: Object.freeze({
    eventType: "SERVER_PREP_FIN", eventTypeDesc: "持续叠加", eventTypeIcon: "icon_bond",
    effectType: "SERVER_ADD_BOND", battleRuneKey: null, charLevel: 0,
    desc: "<休整期结束时>使已激活的【精准】【助力】层数<@ba.vup>+20</>",
    blackboard: [
      { key: "bond", value: 0, valueStr: "preciShip,deputShip" },
      { key: "count", value: 20, valueStr: null },
      { key: "conditionkey", value: 0, valueStr: "character_target_inboard" },
    ],
  }),
});

/**
 * act3 对齐：已在卡池的 23 名干员的**盟约归属 + 特质**（阶位另见 ACT3_TIER_OVERRIDES）。
 *
 * chessId 用**本作**现用的 id（官方 act3 与 act2 不是同一套号段），只换 bondIds / garrisonIds ——
 * 不新造棋子行，不动 skill / module / stats。
 * 两侧一起改才成立：这里的 bondIds 与每条盟约的 chessIdList 必须同向（applyAct3Bonds 的 9b 段做另一半），
 * 只改一头会踩 data.test.js 的「每条 chess 的 bonds 都能在 members 里找到」与「每个成员都在盟约名单里」。
 */
export const ACT3_OPERATOR_ALIGN = Object.freeze({
  "char_237_gravel": Object.freeze({ // 砾
    chessId: Object.freeze(["chess_char_2_12_a", "chess_char_2_12_b"]),
    bondIds: Object.freeze(["kazimierzShip", "indomShip"]),
    garrisonIds: Object.freeze(["garrison_359_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_359_b"]),
  }),
  "char_496_wildmn": Object.freeze({ // 野鬃
    chessId: Object.freeze(["chess_char_1_19_a", "chess_char_1_19_b"]),
    bondIds: Object.freeze(["kazimierzShip", "deputShip"]),
    garrisonIds: Object.freeze(["garrison_360_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_360_b"]),
  }),
  "char_423_blemsh": Object.freeze({ // 瑕光
    chessId: Object.freeze(["chess_char_3_12_a", "chess_char_3_12_b"]),
    bondIds: Object.freeze(["kazimierzShip", "raidShip"]),
    garrisonIds: Object.freeze(["garrison_361_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_361_b"]),
  }),
  "char_430_fartth": Object.freeze({ // 远牙
    chessId: Object.freeze(["chess_char_4_20_a", "chess_char_4_20_b"]),
    bondIds: Object.freeze(["kazimierzShip", "preciShip"]),
    garrisonIds: Object.freeze(["garrison_362_a", "garrison_368_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_362_b", "garrison_368_b"]),
  }),
  "char_4064_mlynar": Object.freeze({ // 玛恩纳
    chessId: Object.freeze(["chess_char_5_19_a", "chess_char_5_19_b"]),
    bondIds: Object.freeze(["kazimierzShip"]),
    garrisonIds: Object.freeze(["garrison_363_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_363_b"]),
  }),
  "char_1014_nearl2": Object.freeze({ // 耀骑士临光
    chessId: Object.freeze(["chess_char_6_17_a", "chess_char_6_17_b"]),
    bondIds: Object.freeze(["kazimierzShip", "raidShip"]),
    garrisonIds: Object.freeze(["garrison_358_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_358_b"]),
  }),
  "char_4098_vvana": Object.freeze({ // 薇薇安娜
    chessId: Object.freeze(["chess_char_5_72_a", "chess_char_5_72_b"]),
    bondIds: Object.freeze(["lethaniaShip", "kazimierzShip", "arcaneShip"]),
    garrisonIds: Object.freeze(["garrison_369_a", "garrison_370_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_369_b", "garrison_370_b"]),
  }),
  "char_4116_blkkgt": Object.freeze({ // 锏
    chessId: Object.freeze(["chess_char_6_19_a", "chess_char_6_19_b"]),
    bondIds: Object.freeze(["kazimierzShip", "kjeragShip", "lethaniaShip"]),
    garrisonIds: Object.freeze(["garrison_376_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_376_b"]),
  }),
  "char_1036_fang2": Object.freeze({ // 历阵锐枪芬
    chessId: Object.freeze(["chess_char_3_81_a", "chess_char_3_81_b"]),
    bondIds: Object.freeze(["kazimierzShip", "visiShip"]),
    garrisonIds: Object.freeze(["garrison_170_a", "garrison_171_a", "garrison_223_a", "garrison_224_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_170_b", "garrison_171_b", "garrison_223_b", "garrison_224_b"]),
  }),
  "char_420_flamtl": Object.freeze({ // 焰尾
    chessId: Object.freeze(["chess_char_4_19_a", "chess_char_4_19_b"]),
    bondIds: Object.freeze(["kazimierzShip", "swiftShip"]),
    garrisonIds: Object.freeze(["garrison_366_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_366_b"]),
  }),
  "char_426_billro": Object.freeze({ // 卡涅利安
    chessId: Object.freeze(["chess_char_4_24_a", "chess_char_4_24_b"]),
    bondIds: Object.freeze(["lethaniaShip", "sargonShip", "swiftShip"]),
    garrisonIds: Object.freeze(["garrison_348_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_348_b"]),
  }),
  "char_127_estell": Object.freeze({ // 艾丝黛尔
    chessId: Object.freeze(["chess_char_1_12_a", "chess_char_1_12_b"]),
    bondIds: Object.freeze(["sargonShip", "soloShip"]),
    garrisonIds: Object.freeze(["garrison_352_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_352_b"]),
  }),
  "char_381_bubble": Object.freeze({ // 泡泡
    chessId: Object.freeze(["chess_char_2_08_a", "chess_char_2_08_b"]),
    bondIds: Object.freeze(["sargonShip", "steadShip"]),
    garrisonIds: Object.freeze(["garrison_353_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_353_b"]),
  }),
  "char_4139_papyrs": Object.freeze({ // 莎草
    chessId: Object.freeze(["chess_char_2_06_a", "chess_char_2_06_b"]),
    bondIds: Object.freeze(["sargonShip", "docShip"]),
    garrisonIds: Object.freeze(["garrison_354_a", "garrison_377_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_354_b", "garrison_377_b"]),
  }),
  "char_4058_pepe": Object.freeze({ // 佩佩
    chessId: Object.freeze(["chess_char_6_06_a", "chess_char_6_06_b"]),
    bondIds: Object.freeze(["sargonShip", "skillfulShip"]),
    garrisonIds: Object.freeze(["garrison_357_a", "garrison_378_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_357_b", "garrison_378_b"]),
  }),
  "char_4055_bgsnow": Object.freeze({ // 鸿雪
    chessId: Object.freeze(["chess_char_5_81_a", "chess_char_5_81_b"]),
    bondIds: Object.freeze(["sargonShip", "preciShip"]),
    garrisonIds: Object.freeze(["garrison_356_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_356_b"]),
  }),
  "char_4054_malist": Object.freeze({ // 至简
    chessId: Object.freeze(["chess_char_3_13_a", "chess_char_3_13_b"]),
    bondIds: Object.freeze(["sargonShip"]),
    garrisonIds: Object.freeze(["garrison_355_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_355_b"]),
  }),
  "char_472_pasngr": Object.freeze({ // 异客
    chessId: Object.freeze(["chess_char_6_05_a", "chess_char_6_05_b"]),
    bondIds: Object.freeze(["sargonShip", "arcaneShip"]),
    garrisonIds: Object.freeze(["garrison_371_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_371_b"]),
  }),
  "char_391_rosmon": Object.freeze({ // 迷迭香
    chessId: Object.freeze(["chess_char_6_12_a", "chess_char_6_12_b"]),
    bondIds: Object.freeze(["preciShip", "deputShip"]),
    garrisonIds: Object.freeze(["garrison_365_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_365_b"]),
  }),
  "char_4082_qiubai": Object.freeze({ // 仇白
    chessId: Object.freeze(["chess_char_6_15_a", "chess_char_6_15_b"]),
    bondIds: Object.freeze(["yanShip", "skillfulShip"]),
    garrisonIds: Object.freeze(["garrison_349_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_349_b"]),
  }),
  "char_1040_blaze2": Object.freeze({ // 烛煌
    chessId: Object.freeze(["chess_char_5_03_a", "chess_char_5_03_b"]),
    bondIds: Object.freeze(["yanShip", "victoriaShip", "swiftShip"]),
    garrisonIds: Object.freeze(["garrison_351_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_351_b"]),
  }),
  "char_2026_yu": Object.freeze({ // 余
    chessId: Object.freeze(["chess_char_6_03_a", "chess_char_6_03_b"]),
    bondIds: Object.freeze(["yanShip", "steadShip"]),
    garrisonIds: Object.freeze(["garrison_350_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_350_b"]),
  }),
  "char_2015_dusk": Object.freeze({ // 夕
    chessId: Object.freeze(["chess_char_5_12_a", "chess_char_5_12_b"]),
    bondIds: Object.freeze(["yanShip", "arcaneShip"]),
    garrisonIds: Object.freeze(["garrison_367_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_367_b"]),
  }),
  // 业主 2026-11-14「把萨尔贡改成 act3 的」：官方 act3 名单里本作没有的两名萨尔贡干员（新棋子行，
  // 由 ACT3_ALIGN_NEW_CHESS 建行；这里只登记他们的盟约与特质）。
  "char_416_zumama": Object.freeze({ // 森蚺
    chessId: Object.freeze(["chess_char_4_82_a", "chess_char_4_82_b"]),
    bondIds: Object.freeze(["sargonShip", "indomShip"]),
    garrisonIds: Object.freeze(["garrison_379_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_379_b"]),
  }),
  "char_4204_mantra": Object.freeze({ // 真言
    chessId: Object.freeze(["chess_char_6_82_a", "chess_char_6_82_b"]),
    bondIds: Object.freeze(["sargonShip"]),
    garrisonIds: Object.freeze(["garrison_380_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_380_b"]),
  }),
  // 业主 2026-11-14 第二轮「伺夜的盟约和特质改成 act3」：官方 act3 把他放在 chess_char_3_14_a，
  // 盟约【叙拉古】【精准】（本作是【叙拉古】【奇迹】），特质换成 act3 的 garrison_75 / garrison_76（新造 381/382）。
  // 阶 3 与 act3 一致，不动。本作原来的三条（garrison_152/153 弱点伤害 + garrison_01 纯弱点伤害）随之摘掉。
  "char_427_vigil": Object.freeze({ // 伺夜
    chessId: Object.freeze(["chess_char_3_19_a", "chess_char_3_19_b"]),
    bondIds: Object.freeze(["siracusaShip", "preciShip"]),
    garrisonIds: Object.freeze(["garrison_381_a", "garrison_382_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_381_b", "garrison_382_b"]),
  }),
  // 业主 2026-11-15：官方 act3 名单里本作没有的 4 位（新棋子行，由 ACT3_ALIGN_NEW_CHESS 建行）。
  // 可露希尔只是「按 act3 加入」，不属于叙拉古换血；另三位是叙拉古 act3 名单的成员。
  "char_4228_closur": Object.freeze({ // 可露希尔
    chessId: Object.freeze(["chess_char_5_83_a", "chess_char_5_83_b"]),
    bondIds: Object.freeze(["investShip"]),
    garrisonIds: Object.freeze(["garrison_383_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_383_b"]),
  }),
  "char_346_aosta": Object.freeze({ // 奥斯塔
    chessId: Object.freeze(["chess_char_2_83_a", "chess_char_2_83_b"]),
    bondIds: Object.freeze(["siracusaShip"]),
    garrisonIds: Object.freeze(["garrison_384_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_384_b"]),
  }),
  "char_4037_demetr": Object.freeze({ // 贝洛内
    chessId: Object.freeze(["chess_char_5_84_a", "chess_char_5_84_b"]),
    bondIds: Object.freeze(["siracusaShip", "raidShip"]),
    garrisonIds: Object.freeze(["garrison_385_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_385_b"]),
  }),
  "char_4065_judge": Object.freeze({ // 斥罪
    chessId: Object.freeze(["chess_char_4_83_a", "chess_char_4_83_b"]),
    bondIds: Object.freeze(["siracusaShip", "indomShip"]),
    garrisonIds: Object.freeze(["garrison_386_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_386_b"]),
  }),
  // 业主 2026-11-15「叙拉古干员等阶特质都改成 act3 的」：剩下 6 位里有 4 位要换特质、2 位要换等阶。
  // （奥斯塔 / 贝洛内 / 斥罪 是这轮新建的行，已经直接是 act3 的口径，不在这里重复。）
  //   · 拉普兰德 2 阶 → **1 阶**（act3 chess_char_1_18_a）；特质 刷新+4 → 获得时【叙拉古】+2
  //   · 安洁莉娜 5 阶 → **4 阶**（act3 chess_char_4_25_a）；特质 刷新+4(上限12) → 刷新→【叙拉古】+2(上限8)+【奇迹】+1(上限4)
  //   · 忍冬：特质 所属盟约+6 → 获得时 免费刷新（2 次一升级，至多 3 次）
  //   · 伺夜：act3 有**两条**特质（garrison_75 弱点伤害、garrison_76 击杀+2）—— 上一轮只补了 75/76 的合成版本，
  //     这里按 act3 拆成两条，第二条是新造的 garrison_391
  //   · 铃兰：特质文本与 act3 逐字一致，不动
  //   · 荒芜拉普兰德：特质 击杀+2 → 击杀+2（**每场至多 20 层**），精锐给全体【叙拉古】→ 新造 397
  "char_140_whitew": Object.freeze({ // 拉普兰德
    chessId: Object.freeze(["chess_char_2_16_a", "chess_char_2_16_b"]),
    bondIds: Object.freeze(["siracusaShip"]),
    garrisonIds: Object.freeze(["garrison_387_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_387_b"]),
  }),
  "char_291_aglina": Object.freeze({ // 安洁莉娜
    chessId: Object.freeze(["chess_char_5_20_a", "chess_char_5_20_b"]),
    bondIds: Object.freeze(["siracusaShip", "miraShip"]),
    garrisonIds: Object.freeze(["garrison_393_a", "garrison_395_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_393_b", "garrison_395_b"]),
  }),
  "char_4026_vulpis": Object.freeze({ // 忍冬
    chessId: Object.freeze(["chess_char_3_18_a", "chess_char_3_18_b"]),
    bondIds: Object.freeze(["siracusaShip", "swiftShip"]),
    garrisonIds: Object.freeze(["garrison_389_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_389_b"]),
  }),
  "char_358_lisa": Object.freeze({ // 铃兰
    chessId: Object.freeze(["chess_char_5_10_a", "chess_char_5_10_b"]),
    bondIds: Object.freeze(["siracusaShip"]),
    garrisonIds: Object.freeze(["garrison_60_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_60_b"]),
  }),
  "char_1038_whitw2": Object.freeze({ // 荒芜拉普兰德
    chessId: Object.freeze(["chess_char_6_18_a", "chess_char_6_18_b"]),
    bondIds: Object.freeze(["siracusaShip"]),
    garrisonIds: Object.freeze(["garrison_397_a"]),
    eliteGarrisonIds: Object.freeze(["garrison_397_b"]),
  }),
});

/**
 * act3 里有、本作**还没有**的 2 名干员（业主 2026-11-14「把逻各斯、黍按 act3 的加入」）。
 *
 * 号段：chess_char_<阶>_82 / _81 接在卡西米尔那批 81/82 之后，identifier 334…337 接在本作上限 333 之后。
 * 字段口径与 ACT3_NEW_CHESS / ACT3_KAZIMIERZ_CHESS 完全一致（官方 V3_1 行原值）。
 * chessType 保持官方 NORMAL：官方的补位干员（char_612_accast / char_610_acfend / char_604_ccast）本作都已在
 * data/backups.json 里，NORMAL 的补位链可以直接接上（与 ACT3_KAZIMIERZ_CHESS 改成 PRESET 的理由不同 ——
 * 那几张官方补位是 char_61x_ac* 里本作没有的）。
 */
export const ACT3_ALIGN_NEW_CHESS = Object.freeze({
  chess_char_6_81_a: Object.freeze({ // 逻各斯
    charId: "char_4133_logos", tier: 6, identifier: 334, shopSortId: 8, chessType: "PRESET",
    defaultSkillIndex: 2, defaultUniEquipId: "uniequip_003_logos",
    bondIds: ["arcaneShip", "visiShip"],
    garrisonIds: ["garrison_364_a", "garrison_373_a", "garrison_375_a"],
    status: { evolvePhase: "PHASE_2", charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_6_81_b: Object.freeze({
    identifier: 335, isGolden: true,
    garrisonIds: ["garrison_364_b", "garrison_373_b", "garrison_375_b"],
    status: { evolvePhase: "PHASE_2", charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 3 },
  }),
  chess_char_5_82_a: Object.freeze({ // 黍
    charId: "char_2025_shu", tier: 5, identifier: 336, shopSortId: 5, chessType: "PRESET",
    defaultSkillIndex: 2, defaultUniEquipId: "uniequip_002_shu",
    bondIds: ["yanShip", "visiShip"],
    garrisonIds: ["garrison_372_a", "garrison_374_a"],
    status: { evolvePhase: "PHASE_2", charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_5_82_b: Object.freeze({
    identifier: 337, isGolden: true,
    garrisonIds: ["garrison_372_b", "garrison_374_b"],
    status: { evolvePhase: "PHASE_2", charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  // 业主 2026-11-14「把萨尔贡改成 act3 的」：官方 act3 【萨尔贡】10 名成员里本作只缺这两位 ——
  // 森蚺（官方 chess_char_4_08_a）/ 真言（官方 chess_char_6_09_a），一并补进来。

  // 业主 2026-11-14「把萨尔贡改成 act3 的」：官方 act3 【萨尔贡】10 名成员里本作只缺这两位 ——
  // 森蚺（官方 chess_char_4_08_a）/ 真言（官方 chess_char_6_09_a），一并补进来，萨尔贡才真是 act3 那 10 人。

  // 业主 2026-11-14「把萨尔贡改成 act3 的」：官方 act3 【萨尔贡】10 名成员里本作只缺这两位 ——
  // 森蚺（官方 chess_char_4_08_a）/ 真言（官方 chess_char_6_09_a），一并补进来。
  chess_char_4_82_a: Object.freeze({ // 森蚺
    charId: "char_416_zumama", tier: 4, identifier: 338, shopSortId: 8, chessType: "NORMAL",
    defaultSkillIndex: 2, defaultUniEquipId: "uniequip_002_zumama",
    backupCharId: "char_609_acguad", backupSkillIndex: 2, backupUniEquipId: "uniequip_002_acguad", backupPotRank: 0,
    bondIds: ["sargonShip", "indomShip"],
    garrisonIds: ["garrison_379_a"],
    status: { evolvePhase: "PHASE_2", charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_4_82_b: Object.freeze({
    identifier: 339, isGolden: true,
    garrisonIds: ["garrison_379_b"],
    status: { evolvePhase: "PHASE_2", charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  chess_char_6_82_a: Object.freeze({ // 真言
    charId: "char_4204_mantra", tier: 6, identifier: 340, shopSortId: 9, chessType: "NORMAL",
    defaultSkillIndex: 2, defaultUniEquipId: "uniequip_002_mantra",
    backupCharId: "char_604_ccast", backupSkillIndex: 2, backupUniEquipId: null, backupPotRank: 0,
    bondIds: ["sargonShip"],
    garrisonIds: ["garrison_380_a"],
    status: { evolvePhase: "PHASE_2", charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_6_82_b: Object.freeze({
    identifier: 341, isGolden: true,
    garrisonIds: ["garrison_380_b"],
    status: { evolvePhase: "PHASE_2", charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 3 },
  }),
  // 业主 2026-11-15「按 act3 加入可露希尔」「把叙拉古干员换成 act3 的」：
  // 官方 act3 里有、本作没有的 4 位 —— 可露希尔（投资人）+ 叙拉古的奥斯塔 / 贝洛内 / 斥罪。
  // 号段 chess_char_<阶>_8x 接在 5_82 之后；identifier 342…349 接在本作上限 341 之后。

});

/** 棋子行 / 特质表合并后的视图（applyAct3Bonds 与计数都读这个）。
 * 卡西米尔那 6 张、act3 对齐新增的 4 张都并进来：applyAct3Bonds 的写行循环只遍历这一份。 */

/**
 * 盟约权重覆盖（act3 口径）：**独行 soloShip weight 10 → 0** —— weight 0 = 不参与「本局禁用盟约」抽签
 * （data/config.json 的 bans 规则：addon = weight > 0 的盟约）。写在注入层，不手改 data。
 */
export const ACT3_BOND_WEIGHTS = Object.freeze({ soloShip: 0 });

/**
 * 官方 act3 的【伊比利亚】iberiaShip（业主 2026-11-11 第七轮：把伊比利亚搞成 act3 的）。
 *
 * 来源：参照实现 `data/regimen/bonds.json` 与 `V3_1/garrisonDataDict.json`。与 fork 自制版的差别：
 *   阈值 [3,5] → **[3,6]**（activeParamList ['3'] + bb `power_bond_char_cnt 6`）
 *   identifier 60 → **9**、bondOrder 2、isCore true、weight 10、powerIdList ['iberia']
 *   bb 十键：dot_atk_scale_base .11 / dot_atk_scale_per_stack .0006 / dot_duration 10 / prob_base .2 /
 *            prob_per_stack 0 / power_bond_char_cnt 6 / range_radius 1.7 / atk_scale 3
 *            + 三个扁平键 act3autochess_bond_eff_iberia[enemy][speed].{speed_duration 10, move_speed -.04, max_stack_cnt 20}
 *   正文用官方 effectDesc 原文（{0:0%} 对应 dot_atk_scale_base + per_stack）
 * 成员仍是这 10 名（都已在卡池，不需要新行），但**次要盟约按官方**（见 ACT3_IBERIA_MEMBERS），
 * 特质也换成 act3 官方的 garrisonIds（见 ACT3_IBERIA_GARRISONS，官方 id 大多在 act2 里被别人占用 ⇒ 新造 320…341 段）。
 * 自制的 IBERIA_* 注入在 tools/custom-ops.mjs 里由 `ACT3_OWNS_IBERIA` 关掉（官方优先，不同时写同一个 id）。
 */
export const ACT3_OWNS_IBERIA = true;

export const ACT3_IBERIA = Object.freeze({
  bondId: 'iberiaShip', name: '伊比利亚', identifier: 9, bondOrder: 2, activeCount: 3, weight: 10,
  powerIdList: Object.freeze(['iberia']), effectId: 'bondeffect_iberia', bbKey: 'act3autochess_bond_eff_iberia',
  desc: '【伊比利亚】干员或炼金单元每次造成伤害时，使目标每秒受到该单位攻击力一定比例的<@ba.vup>持续法术伤害</><@autochess.gray>（受层数影响）</>，至多叠加10次，持续10秒\n<在场<@autochess.dgreen>6</>名不同【伊比利亚】干员>【伊比利亚】干员或炼金单元造成伤害时附带的持续法术伤害<@ba.vup>提升至2倍</>，并使目标移动速度<@ba.vup>-4%</>（至多-80%），持续10秒；【伊比利亚】干员或炼金单元每次造成伤害时，有一定概率使该次伤害弹射至周围一定范围内的敌人，造成<@ba.vup>300%</>攻击力的法术伤害',
  effectDesc: '【伊比利亚】干员或炼金单元每次造成伤害时，使目标每秒受到<@ba.vup>{0:0%}</><@ba.acrem>（受层数影响）</>攻击力（至多叠加10次）的持续法术伤害，持续10秒\n<在场<@ba.vup>6</>名不同的【伊比利亚】干员>【伊比利亚】干员或炼金单元造成伤害时附带的持续法术伤害<@ba.vup>提升至2倍</>，并使目标移动速度<@ba.vup>-4%</>（至多-80%），持续10秒；【伊比利亚】干员或炼金单元每次造成伤害时有<@ba.vup>20%</>概率弹射到周围一定范围内的敌人造成<@ba.vup>300%</>攻击力的法术伤害',
  bb: Object.freeze({
    dot_duration: 10, dot_atk_scale_base: 0.11, dot_atk_scale_per_stack: 0.0006, power_bond_char_cnt: 6,
    prob_base: 0.2, prob_per_stack: 0,
    'act3autochess_bond_eff_iberia[enemy][speed].speed_duration': 10,
    'act3autochess_bond_eff_iberia[enemy][speed].move_speed': -0.04,
    'act3autochess_bond_eff_iberia[enemy][speed].max_stack_cnt': 20,
    range_radius: 1.7, atk_scale: 3,
  }),
  descParamBaseList: Object.freeze(['dot_atk_scale_base']),
  descParamPerStackList: Object.freeze(['dot_atk_scale_per_stack']),
});

/**
 * 10 名成员（act3 次要盟约 + 特质）。`secondary` 是**除 iberiaShip 之外**的盟约（官方 chess 行的 bondIds 去掉主盟约），
 * `garrisons` 是普通/精锐各自的特质 id（艾丽妮官方有两条）。
 */
export const ACT3_IBERIA_MEMBERS = Object.freeze([
  Object.freeze({ charId: 'char_129_bluep', chessId: ['chess_char_2_20_a', 'chess_char_2_20_b'], secondary: [], garrisons: ['garrison_320_a', 'garrison_320_b'] }),
  Object.freeze({ charId: 'char_4066_highmo', chessId: ['chess_char_3_90_a', 'chess_char_3_90_b'], secondary: ['indomShip'], garrisons: ['garrison_322_a', 'garrison_322_b'] }),
  Object.freeze({ charId: 'char_4232_hbound', chessId: ['chess_char_3_91_a', 'chess_char_3_91_b'], secondary: ['preciShip'], garrisons: ['garrison_324_a', 'garrison_324_b'] }),
  Object.freeze({ charId: 'char_400_weedy', chessId: ['chess_char_4_60_a', 'chess_char_4_60_b'], secondary: ['steadShip'], garrisons: ['garrison_326_a', 'garrison_326_b'] }),
  Object.freeze({ charId: 'char_4009_irene', chessId: ['chess_char_5_60_a', 'chess_char_5_60_b'], secondary: [], garrisons: [['garrison_328_a', 'garrison_330_a'], ['garrison_328_b', 'garrison_330_b']] }),
  Object.freeze({ charId: 'char_293_thorns', chessId: ['chess_char_5_61_a', 'chess_char_5_61_b'], secondary: ['arcaneShip'], garrisons: ['garrison_332_a', 'garrison_332_b'] }),
  Object.freeze({ charId: 'char_1039_thorn2', chessId: ['chess_char_5_15_a', 'chess_char_5_15_b'], secondary: ['swiftShip'], garrisons: ['garrison_334_a', 'garrison_334_b'] }),
  Object.freeze({ charId: 'char_469_indigo', chessId: ['chess_char_1_17_a', 'chess_char_1_17_b'], secondary: [], garrisons: ['garrison_336_a', 'garrison_336_b'] }),
  Object.freeze({ charId: 'char_4163_rosesa', chessId: ['chess_char_4_08_a', 'chess_char_4_08_b'], secondary: ['docShip'], garrisons: ['garrison_338_a', 'garrison_338_b'] }),
  Object.freeze({ charId: 'char_4042_lumen', chessId: ['chess_char_6_14_a', 'chess_char_6_14_b'], secondary: ['docShip'], garrisons: ['garrison_340_a', 'garrison_340_b'] }),
]);

/** 官方 act3 给这 10 名的特质（V3_1 原文照抄；官方 id 在 act2 里已被占用 ⇒ 新造 320…341）。 */
export const ACT3_IBERIA_GARRISONS = Object.freeze({
  garrison_320_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>【伊比利亚】每叠加2层，本干员攻击力<@ba.vup>+1%</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_eff_attrByBond',
      },
      {
        key: 'divide_num',
        value: 2,
        valueStr: null,
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'iberiaShip',
      },
      {
        key: 'atk',
        value: 0.01,
        valueStr: null,
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_320_a',
      },
    ],
  },
  garrison_320_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>【伊比利亚】每叠加1层，本干员攻击力<@ba.vup>+1%</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_eff_attrByBond',
      },
      {
        key: 'divide_num',
        value: 1,
        valueStr: null,
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'iberiaShip',
      },
      {
        key: 'atk',
        value: 0.01,
        valueStr: null,
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_320_b',
      },
    ],
  },
  garrison_322_a: {
    eventType: 'SERVER_PREP_FIN',
    eventTypeDesc: '整备能力',
    eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_SELF_SELL_PRICE_DELTA',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<休整期结束时>自身售出价格<@ba.vup>+1</>（自身售出价格至多为4）',
    blackboard: [
      {
        key: 'count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'max',
        value: 3,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_322_b: {
    eventType: 'SERVER_PREP_FIN',
    eventTypeDesc: '整备能力',
    eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_SELF_SELL_PRICE_DELTA',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<休整期结束时>自身售出价格<@ba.vup>+2</>（自身售出价格至多为8）',
    blackboard: [
      {
        key: 'count',
        value: 2,
        valueStr: null,
      },
      {
        key: 'max',
        value: 7,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_324_a: {
    eventType: 'SERVER_PREP_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<休整期结束时>使自身及身前一格干员已激活的盟约叠加等同于其售出价格的层数',
    blackboard: [
      {
        key: 'dir',
        value: 0,
        valueStr: 'front',
      },
      {
        key: 'count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'multi',
        value: 1,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_324_b: {
    eventType: 'SERVER_PREP_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<休整期结束时>使自身及身前一格干员已激活的盟约叠加等同于其售出价格2倍的层数',
    blackboard: [
      {
        key: 'dir',
        value: 0,
        valueStr: 'front',
      },
      {
        key: 'count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'multi',
        value: 2,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_326_a: {
    eventType: 'SERVER_GAIN',
    eventTypeDesc: '整备能力',
    eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_SELF_SELL_PRICE_FIXED',
    battleRuneKey: null,
    charLevel: 0,
    desc: '售出价格为<@ba.vup>3</>',
    blackboard: [
      {
        key: 'price',
        value: 3,
        valueStr: null,
      },
    ],
  },
  garrison_326_b: {
    eventType: 'SERVER_GAIN',
    eventTypeDesc: '整备能力',
    eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_SELF_SELL_PRICE_FIXED',
    battleRuneKey: null,
    charLevel: 0,
    desc: '售出价格为<@ba.vup>6</>',
    blackboard: [
      {
        key: 'price',
        value: 6,
        valueStr: null,
      },
    ],
  },
  garrison_328_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'char_dynamic_ability_new',
    charLevel: 0,
    desc: '<战斗中>周围12格每有一名敌人被击倒自身回复<@ba.vup>3</>点技力',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_event_enemykilled_inrange',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_328_a',
      },
      {
        key: 'garrison_event_key',
        value: 0,
        valueStr: 'gar_event_enemykilled_inrange',
      },
      {
        key: 'garrison_type',
        value: 0,
        valueStr: 'garrison_trigger_buff',
      },
      {
        key: 'use_attack_range',
        value: 0,
        valueStr: null,
      },
      {
        key: 'range_id',
        value: 0,
        valueStr: 'x-1',
      },
      {
        key: 'kill_count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'garrison_trigger_buff_garrison_key',
        value: 0,
        valueStr: 'garrison_169_a',
      },
      {
        key: 'garrison_trigger_buff_key',
        value: 0,
        valueStr: 'act3autochess_gar_effect_addsp_inrange',
      },
    ],
  },
  garrison_328_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'char_dynamic_ability_new',
    charLevel: 0,
    desc: '<战斗中>周围12格每有一名敌人被击倒自身回复<@ba.vup>6</>点技力',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_event_enemykilled_inrange',
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_328_b',
      },
      {
        key: 'garrison_event_key',
        value: 0,
        valueStr: 'gar_event_enemykilled_inrange',
      },
      {
        key: 'garrison_type',
        value: 0,
        valueStr: 'garrison_trigger_buff',
      },
      {
        key: 'use_attack_range',
        value: 0,
        valueStr: null,
      },
      {
        key: 'range_id',
        value: 0,
        valueStr: 'x-1',
      },
      {
        key: 'kill_count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'garrison_trigger_buff_garrison_key',
        value: 0,
        valueStr: 'garrison_169_b',
      },
      {
        key: 'garrison_trigger_buff_key',
        value: 0,
        valueStr: 'act3autochess_gar_effect_addsp_inrange',
      },
    ],
  },
  garrison_330_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>周围12格每有一名敌人被击倒自身回复3点技力',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act3autochess_gar_effect_addsp_inrange',
      },
      {
        key: 'sp',
        value: 3,
        valueStr: null,
      },
      {
        key: 'range_id',
        value: 0,
        valueStr: '0-1',
      },
      {
        key: 'garrison_event_key',
        value: 0,
        valueStr: 'gar_event_enemykilled_inrange',
      },
      {
        key: 'use_attack_range',
        value: 0,
        valueStr: null,
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_330_a',
      },
    ],
  },
  garrison_330_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>周围12格每有一名敌人被击倒自身回复6点技力',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act3autochess_gar_effect_addsp_inrange',
      },
      {
        key: 'sp',
        value: 6,
        valueStr: null,
      },
      {
        key: 'range_id',
        value: 0,
        valueStr: '0-1',
      },
      {
        key: 'garrison_event_key',
        value: 0,
        valueStr: 'gar_event_enemykilled_inrange',
      },
      {
        key: 'use_attack_range',
        value: 0,
        valueStr: null,
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_330_b',
      },
    ],
  },
  garrison_332_a: {
    eventType: 'SERVER_PREP_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_BOARD_SELL_PRICE',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<休整期结束时>使已激活的【伊比利亚】叠加等同于场上所有干员售出价格的层数（每回合至多叠加12层）',
    blackboard: [
      {
        key: 'bond',
        value: 0,
        valueStr: 'iberiaShip',
      },
      {
        key: 'multi',
        value: 1,
        valueStr: null,
      },
      {
        key: 'max',
        value: 12,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_332_b: {
    eventType: 'SERVER_PREP_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_BOARD_SELL_PRICE',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<休整期结束时>使已激活的【伊比利亚】叠加等同于场上所有干员售出价格2倍的层数（每回合至多叠加24层）',
    blackboard: [
      {
        key: 'bond',
        value: 0,
        valueStr: 'iberiaShip',
      },
      {
        key: 'multi',
        value: 2,
        valueStr: null,
      },
      {
        key: 'max',
        value: 24,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_334_a: {
    eventType: 'SERVER_PREP_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<休整期结束时>使已激活的【伊比利亚】【迅捷】层数<@ba.vup>+12</>',
    blackboard: [
      {
        key: 'bond',
        value: 0,
        valueStr: 'iberiaShip,swiftShip',
      },
      {
        key: 'count',
        value: 12,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_334_b: {
    eventType: 'SERVER_PREP_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<休整期结束时>使已激活的【伊比利亚】【迅捷】层数<@ba.vup>+24</>',
    blackboard: [
      {
        key: 'bond',
        value: 0,
        valueStr: 'iberiaShip,swiftShip',
      },
      {
        key: 'count',
        value: 24,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_336_a: {
    eventType: 'SERVER_PREP_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<休整期结束时>使已激活的【伊比利亚】层数+2',
    blackboard: [
      {
        key: 'count',
        value: 2,
        valueStr: null,
      },
      {
        key: 'bond',
        value: 0,
        valueStr: 'iberiaShip',
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_336_b: {
    eventType: 'SERVER_PREP_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<休整期结束时>使已激活的【伊比利亚】层数+4',
    blackboard: [
      {
        key: 'count',
        value: 4,
        valueStr: null,
      },
      {
        key: 'bond',
        value: 0,
        valueStr: 'iberiaShip',
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_338_a: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>【伊比利亚】每叠加3层，本干员攻击力<@ba.vup>+1%</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_eff_attrByBond',
      },
      {
        key: 'divide_num',
        value: 3,
        valueStr: null,
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'iberiaShip',
      },
      {
        key: 'atk',
        value: 0.01,
        valueStr: null,
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_338_a',
      },
    ],
  },
  garrison_338_b: {
    eventType: 'IN_BATTLE',
    eventTypeDesc: '作战能力',
    eventTypeIcon: 'icon_battle',
    effectType: 'GAIN_BUFF',
    battleRuneKey: 'env_gbuff_new_with_verify',
    charLevel: 0,
    desc: '<战斗中>【伊比利亚】每叠加3层，本干员攻击力<@ba.vup>+2%</>',
    blackboard: [
      {
        key: 'key',
        value: 0,
        valueStr: 'act1autochess_gar_eff_attrByBond',
      },
      {
        key: 'divide_num',
        value: 3,
        valueStr: null,
      },
      {
        key: 'bond_id',
        value: 0,
        valueStr: 'iberiaShip',
      },
      {
        key: 'atk',
        value: 0.02,
        valueStr: null,
      },
      {
        key: 'garrison_key',
        value: 0,
        valueStr: 'garrison_338_b',
      },
    ],
  },
  garrison_340_a: {
    eventType: 'SERVER_BATTLE_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<战斗结束时>每有一名存活的我方干员，使已激活的【伊比利亚】【聚合】层数<@ba.vup>+1</>',
    blackboard: [
      {
        key: 'bond',
        value: 0,
        valueStr: 'iberiaShip,docShip',
      },
      {
        key: 'count',
        value: 1,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
  garrison_340_b: {
    eventType: 'SERVER_BATTLE_FIN',
    eventTypeDesc: '持续叠加',
    eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR',
    battleRuneKey: null,
    charLevel: 0,
    desc: '<战斗结束时>每有一名存活的我方干员，使已激活的【伊比利亚】【聚合】层数<@ba.vup>+2</>',
    blackboard: [
      {
        key: 'bond',
        value: 0,
        valueStr: 'iberiaShip,docShip',
      },
      {
        key: 'count',
        value: 2,
        valueStr: null,
      },
      {
        key: 'conditionkey',
        value: 0,
        valueStr: 'character_target_inboard',
      },
    ],
  },
});

// =====================================================================================================================
// 业主 2026-11-15：把【远见】visiShip /【奇迹】miraShip /【奥术】arcaneShip **整体换成 act3**（契约 .scratch/act3-vma/CONTRACT.md）
// =====================================================================================================================
//
// 三条盟约一起换：本体（desc / effectDesc / bb / buffs / 阈值 / countMode / identifier）、成员名单、特质、战斗语义。
// 与【卡西米尔】（ACT3_KAZIMIERZ）/【伊比利亚】（ACT3_IBERIA）同一套写法 —— 三处一起写（bondInfoDict +
// effectInfoDataDict + effectBuffInfoDataDict），成员两侧一起改（chess 行的 bondIds ↔ 每条盟约的 chessIdList）。
//
// 号段：三条盟约的 identifier 用官方 act3 的值（远见 16 / 奇迹 17 / 奥术 26），本作原来是 15 / 16 / 12。
//   data/bonds.json 是按 identifier 排序的，所以远见 / 奇迹 / 奥术在界面上的位置会变 —— 这是有意的（以 act3 为准）。
// 新棋子：7 名 act3 干员本作没有，新造号段 chess_char_<阶>_8x（identifier 350…363，接本作上限 349）。
// 特质：官方给这 7 人的 garrison_138 / 103 / 82 / 98 / 200 / 108 / 114 在本作 act2 里已被别人占用，
//   新造 garrison_398…411（见 ACT3_VMA_GARRISONS）。
// 调香师（char_181_flower）：act3 里没有她 ⇒ 按 ACT3_RETIRED_CHESS 的同一套下线（隐藏 + 摘出所有盟约 + bondIds 清空）。

/**
 * 三条盟约的 act3 权威字段（逐字取自 V3_1/bondInfoDict.json 与 V3_1/effectInfoDataDict.json）。
 *
 * BUFFS 是**逐条**的黑板列表（每条自己一套 blackboard），与 ACT3_BONDS 的单条 bb 形状不同 ——
 * 因为这三条里远见 / 奇迹 / 奥术各自有**两条** buff，奥术的两条还都叫 env_gbuff_new（靠 bbStr.key 区分）。
 * 写进 effectBuffInfoDataDict 时按官方原序，一条一条来。
 */
export const ACT3_VMA_BONDS = Object.freeze({
  visiShip: Object.freeze({
    name: '远见', identifier: 16, bondOrder: 2, activeCount: 2, weight: 10, isCore: false, bondType: 'REGULAR',
    activeCondition: 'BOARD_AND_DECK', activeType: 'ALL',
    effectId: 'bondeffect_visi',
    desc: '<每叠加<@autochess.dgreen>10</>层>获得一次<@ba.vup>2</>资金\n<首次达到<@autochess.dgreen>80</>层>所有【远见】干员购买价格<@ba.vup>永久-1</>资金\n<首次达到<@autochess.dgreen>150</>层>所有【远见】干员购买价格<@ba.vup>额外永久-1</>资金\n<@autochess.gray>（整备区的【远见】干员也可用于激活盟约）</>',
    effectDesc: '<每叠加<@ba.vup>10</>层>获得一次<@ba.vup>2</>资金\n<首次到达<@ba.vup>80</>层>所有【远见】干员购买价格永久-1资金\n<首次到达<@ba.vup>150</>层>所有【远见】干员购买价格额外永久-1资金\n整备区的【远见】干员也可用于激活盟约',
    // 语义变化（契约 §二）：150 层过去是「改为调度中心内所有干员 −1」（替换 80 层那档）；
    // act3 是「【远见】干员**额外再** −1」⇒ 远见干员累计 −2，非远见干员 0。
    buffs: Object.freeze([
      Object.freeze({
        key: 'bond_layer_gain_coin',
        bb: Object.freeze({ layer: 10, count: 2 }),
        bbStr: Object.freeze({}),
      }),
      Object.freeze({
        key: 'bond_multi_layer_char_goods_price_bond_discount',
        bb: Object.freeze({ layer1: 80, discount: 1, layer2: 150 }),
        bbStr: Object.freeze({ bond: 'visiShip' }),
      }),
    ]),
    descParamBaseList: Object.freeze([]),
    descParamPerStackList: Object.freeze([]),
  }),
  miraShip: Object.freeze({
    name: '奇迹', identifier: 17, bondOrder: 2, activeCount: 2, weight: 10, isCore: false, bondType: 'REGULAR',
    activeCondition: 'BOARD_AND_DECK', activeType: 'ALL',
    effectId: 'bondeffect_mira',
    desc: '刷新调度中心时，有概率使下次刷新<@ba.vup>不消耗资金</><@autochess.gray>（受层数影响）</>\n<首次达到<@autochess.dgreen>100</>层>调度中心刷新时至少出现一名等同于当前调度中心等级的干员\n<@autochess.gray>（整备区的【奇迹】干员也可用于激活盟约）</>',
    effectDesc: '刷新调度中心时，有<@ba.vup>{0:0%}</><@ba.acrem>（受层数影响）</>概率使下次刷新不消耗资金\n<首次到达<@ba.vup>100</>层>调度中心刷新时至少出现一名等同于当前调度中心等级的干员\n整备区的【奇迹】干员也可用于激活盟约',
    // 语义变化（契约 §二）：**删掉**「每 100 层 +20 资金」（bond_layer_gain_coin 不再存在）；
    // 新增「首次 100 层后，每次刷新至少出现一名等同当前调度中心等级的干员」（bond_layer_shop_same_tier）。
    // ⚠ 官方 V3_1 的 prob 是 float32 的 0.0024999999441206455（= 0.0025），契约按 **0.003** 落盘（「本作 prob 0.0025 → 0.003」）。
    buffs: Object.freeze([
      Object.freeze({
        key: 'bond_refresh_shop_next_free',
        bb: Object.freeze({ probk: 0.3, prob: 0.003, baseprob: 0.18 }),
        bbStr: Object.freeze({}),
      }),
      Object.freeze({
        key: 'bond_layer_shop_same_tier',
        bb: Object.freeze({ layer: 100 }),
        bbStr: Object.freeze({}),
      }),
    ]),
    descParamBaseList: Object.freeze(['baseprob']),
    descParamPerStackList: Object.freeze(['prob']),
  }),
  arcaneShip: Object.freeze({
    name: '奥术', identifier: 26, bondOrder: 2, activeCount: 2, weight: 10, isCore: false, bondType: 'REGULAR',
    // BOARD（**不是** BOARD_AND_DECK）：官方 act3 的 activeCondition 是 BOARD，整备区不计。
    activeCondition: 'BOARD', activeType: 'BATTLE',
    effectId: 'bondeffect_arcane',
    desc: '【奥术】干员造成伤害时，额外附加一次一定攻击力的<@ba.vup>法术伤害</><@autochess.gray>（受层数影响）</>\n<在场<@autochess.dgreen>3</>名不同【奥术】干员>场上所有敌人每次受到伤害时<@ba.vup>法术抗性降低</><@autochess.gray>（上限受层数影响）</>；【奥术】干员攻击范围内敌人的隐匿效果<@ba.vup>失效</>',
    effectDesc: '【奥术】干员造成伤害时额外附加一次<@ba.vup>{0:0%}</><@ba.acrem>（受层数影响）</>攻击力的法术伤害\n<在场<@ba.vup>3</>名不同【奥术】干员>场上所有敌人每次受到伤害时法术抗性-1（至多<@ba.vup>{1:0}</>）<@ba.acrem>（受层数影响）</>；【奥术】干员攻击范围内的敌人<$ba.invisible>隐匿</>效果失效',
    // 两条 buff 都叫 env_gbuff_new，靠 bbStr.key 区分（官方原文）。
    // 第一条：造成伤害时额外附加攻击力 ×(atk_base + atk_per_stack×层) 的法术伤害。
    // 第二条：3 人档，场上所有敌人每次受到伤害时法术抗性 −1（magic_res_add），累计上限见 ACT3_VMA_ARCANE_CAP_NOTE。
    buffs: Object.freeze([
      Object.freeze({
        key: 'env_gbuff_new',
        bb: Object.freeze({ atk_per_stack: 0.004, atk_base: 0.2, power_bond_char_cnt: 3 }),
        bbStr: Object.freeze({ key: 'act3autochess_bond_eff_arcane' }),
      }),
      Object.freeze({
        key: 'env_gbuff_new',
        bb: Object.freeze({
          power_bond_char_cnt: 3, magic_res_max_per_stack: -0.05, magic_res_max_base: -30,
          magic_res_add: -1, magic_res_max_min: -100,
        }),
        bbStr: Object.freeze({ key: 'act3autochess_bond_eff_arcane_power[enemy]' }),
      }),
    ]),
    descParamBaseList: Object.freeze(['atk_base', 'magic_res_max_base']),
    descParamPerStackList: Object.freeze(['atk_per_stack', 'magic_res_max_per_stack']),
  }),
});

/**
 * 【奥术】3 人档的「法术抗性下降上限」怎么算 —— 契约 §二 第 2 条要的公式，写在这里当注释（数据侧只给 bb）。[ASSUMED]
 *
 * V3_1 给的 bb 是 magic_res_max_base **−30**（绝对点数）与 magic_res_max_per_stack **−0.05**（比例/层），
 * 单位不同，官方引擎里 per_stack 走的是百分比衰减。契约取：
 *     上限点数 = min(100, 30 × (1 + 0.05×L))     —— 与 magic_res_max_min = −100 一致（30×3.33 ≈ 100 封顶）
 * 另一种读法「|base + per_stack×L|」在 L 大时会爆到几百点，与 magic_res_max_min −100 自相矛盾，不采用。
 * 引擎侧（server/sim/content/bonds/arcane.js，另一名队友）按这个公式实现。
 */
export const ACT3_VMA_ARCANE_CAP_NOTE = 'cap = min(100, 30 * (1 + 0.05 * L))';

/**
 * 三条盟约的 act3 成员（契约 §二「成员」），每人给**本作**的 chessId（官方 act3 与 act2 不是同一套号段）。
 *
 * 两份名单一起用：本表管**成员归属**（chess 行的 bondIds + 每条盟约的 chessIdList 两侧一起改），
 * ACT3_VMA_ALIGN 管**每人的完整 bondIds**（含炎 / 谢拉格 / 卡西米尔 等其它盟约）。
 * 云迹 char_4165_ctrail 在奇迹名单里（业主原话「增加云迹」）—— 她的 chessId 与特质**都不动**。
 */
export const ACT3_VMA_MEMBERS = Object.freeze({
  visiShip: Object.freeze([
    Object.freeze({ charId: 'char_1016_agoat2', chessId: Object.freeze(['chess_char_6_20_a', 'chess_char_6_20_b']) }), // 纯烬艾雅法拉
    Object.freeze({ charId: 'char_2025_shu', chessId: Object.freeze(['chess_char_5_82_a', 'chess_char_5_82_b']) }),     // 黍
    Object.freeze({ charId: 'char_4133_logos', chessId: Object.freeze(['chess_char_6_81_a', 'chess_char_6_81_b']) }),    // 逻各斯
    Object.freeze({ charId: 'char_332_archet', chessId: Object.freeze(['chess_char_3_21_a', 'chess_char_3_21_b']) }),    // 空弦
    Object.freeze({ charId: 'char_4146_nymph', chessId: Object.freeze(['chess_char_5_22_a', 'chess_char_5_22_b']) }),    // 妮芙
    Object.freeze({ charId: 'char_1036_fang2', chessId: Object.freeze(['chess_char_3_81_a', 'chess_char_3_81_b']) }),    // 历阵锐枪芬
    Object.freeze({ charId: 'char_4147_mitm', chessId: Object.freeze(['chess_char_2_84_a', 'chess_char_2_84_b']) }),     // 渡桥（新）
    Object.freeze({ charId: 'char_4162_cathy', chessId: Object.freeze(['chess_char_4_11_a', 'chess_char_4_11_b']) }),    // 凯瑟琳
    Object.freeze({ charId: 'char_341_sntlla', chessId: Object.freeze(['chess_char_5_21_a', 'chess_char_5_21_b']) }),    // 寒檀
  ]),
  miraShip: Object.freeze([
    Object.freeze({ charId: 'char_1051_headb2', chessId: Object.freeze(['chess_char_5_70_a', 'chess_char_5_70_b']) }),   // 怒潮凛冬
    Object.freeze({ charId: 'char_4013_kjera', chessId: Object.freeze(['chess_char_3_20_a', 'chess_char_3_20_b']) }),    // 耶拉
    Object.freeze({ charId: 'char_4031_liesel', chessId: Object.freeze(['chess_char_2_72_a', 'chess_char_2_72_b']) }),   // 复奏
    Object.freeze({ charId: 'char_1019_siege2', chessId: Object.freeze(['chess_char_6_07_a', 'chess_char_6_07_b']) }),   // 维娜·维多利亚
    Object.freeze({ charId: 'char_4203_kichi', chessId: Object.freeze(['chess_char_3_82_a', 'chess_char_3_82_b']) }),     // 吉星（新）
    Object.freeze({ charId: 'char_4165_ctrail', chessId: Object.freeze(['chess_char_2_81_a', 'chess_char_2_81_b']) }),   // 云迹（已在卡池：id / 特质 / 数值都不动）
    Object.freeze({ charId: 'char_4202_haruka', chessId: Object.freeze(['chess_char_6_80_a', 'chess_char_6_80_b']) }),   // 遥
    Object.freeze({ charId: 'char_274_astesi', chessId: Object.freeze(['chess_char_2_85_a', 'chess_char_2_85_b']) }),    // 星极（新）
    Object.freeze({ charId: 'char_291_aglina', chessId: Object.freeze(['chess_char_5_20_a', 'chess_char_5_20_b']) }),    // 安洁莉娜
    Object.freeze({ charId: 'char_002_amiya', chessId: Object.freeze(['chess_char_5_85_a', 'chess_char_5_85_b']) }),      // 阿米娅（新）
  ]),
  arcaneShip: Object.freeze([
    Object.freeze({ charId: 'char_180_amgoat', chessId: Object.freeze(['chess_char_4_73_a', 'chess_char_4_73_b']) }),    // 艾雅法拉
    Object.freeze({ charId: 'char_4226_veen', chessId: Object.freeze(['chess_char_4_71_a', 'chess_char_4_71_b']) }),      // 维伊
    Object.freeze({ charId: 'char_293_thorns', chessId: Object.freeze(['chess_char_5_61_a', 'chess_char_5_61_b']) }),     // 棘刺
    Object.freeze({ charId: 'char_1046_sbell2', chessId: Object.freeze(['chess_char_6_02_a', 'chess_char_6_02_b']) }),    // 圣聆初雪
    Object.freeze({ charId: 'char_4098_vvana', chessId: Object.freeze(['chess_char_5_72_a', 'chess_char_5_72_b']) }),     // 薇薇安娜
    Object.freeze({ charId: 'char_4198_christ', chessId: Object.freeze(['chess_char_2_86_a', 'chess_char_2_86_b']) }),    // Miss.Christine（新）
    Object.freeze({ charId: 'char_4133_logos', chessId: Object.freeze(['chess_char_6_81_a', 'chess_char_6_81_b']) }),     // 逻各斯
    Object.freeze({ charId: 'char_4027_heyak', chessId: Object.freeze(['chess_char_4_81_a', 'chess_char_4_81_b']) }),     // 霍尔海雅
    Object.freeze({ charId: 'char_355_ethan', chessId: Object.freeze(['chess_char_3_83_a', 'chess_char_3_83_b']) }),      // 伊桑（新）
    Object.freeze({ charId: 'char_328_cammou', chessId: Object.freeze(['chess_char_1_85_a', 'chess_char_1_85_b']) }),     // 卡达（新）
    Object.freeze({ charId: 'char_1047_halo2', chessId: Object.freeze(['chess_char_6_16_a', 'chess_char_6_16_b']) }),     // 溯光星源
    Object.freeze({ charId: 'char_472_pasngr', chessId: Object.freeze(['chess_char_6_05_a', 'chess_char_6_05_b']) }),     // 异客
    Object.freeze({ charId: 'char_4247_oxi', chessId: Object.freeze(['chess_char_6_70_a', 'chess_char_6_70_b']) }),       // 塔露拉
    Object.freeze({ charId: 'char_2015_dusk', chessId: Object.freeze(['chess_char_5_12_a', 'chess_char_5_12_b']) }),      // 夕
  ]),
});


/**
 * 7 名 act3 新干员的棋子行（普通 + 精锐 = 14 行）。字段口径与 ACT3_ALIGN_NEW_CHESS 完全一致。
 *
 * 号段 chess_char_<阶>_8x（已核实空闲），identifier **350…363** 接在本作上限 349 之后（普通 / 精锐各一号）。
 * 官方的 act3 chessId（2_17 渡桥 / 2_19 星极 / 2_09 Christine / 3_17 吉星 / 3_18 伊桑 / 1_09 卡达 / 5_26 阿米娅）
 * 在本作**都已被别人占用**（2_17 折桠 / 2_19 锡人 / 2_09 休谟斯(已退役) / 3_17 流星(已退役) / 3_18 忍冬 /
 * 1_09 跃跃(已退役)），所以统一新造 8x 号段（契约 §三）。
 *
 * chessType 全部 **PRESET**（与 ACT3_ALIGN_NEW_CHESS 的取舍一致）：官方这 7 行本身也都是 PRESET（阿米娅带
 * tmplId char_1037_amiya3，本作 character_table 里没有那个模板；PRESET 走本体，不需要 backups.json 多形态）。
 * tier / shopSortId / defaultSkillIndex / defaultUniEquipId / status 逐字取 V3_1 行。
 */
export const ACT3_VMA_NEW_CHESS = Object.freeze({
  // ---- 渡桥 char_4147_mitm（官方 chess_char_2_17_a，tier 2，【远见】）
  chess_char_2_84_a: Object.freeze({
    charId: 'char_4147_mitm', tier: 2, identifier: 350, shopSortId: 17, chessType: 'PRESET',
    defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_002_mitm',
    bondIds: ['visiShip'],
    garrisonIds: ['garrison_398_a'],
    status: { evolvePhase: 'PHASE_1', charLevel: 60, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_2_84_b: Object.freeze({
    identifier: 351, isGolden: true,
    garrisonIds: ['garrison_398_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 55, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  // ---- 星极 char_274_astesi（官方 chess_char_2_19_a，tier 2，【奇迹】）
  chess_char_2_85_a: Object.freeze({
    charId: 'char_274_astesi', tier: 2, identifier: 352, shopSortId: 19, chessType: 'PRESET',
    // 官方 act3 的 upgradeNum 是 2（她的特质 garrison_103 就是「只需两名本干员即可合成精锐」）
    upgradeNum: 2,
    defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_002_astesi',
    bondIds: ['miraShip'],
    garrisonIds: ['garrison_399_a'],
    status: { evolvePhase: 'PHASE_1', charLevel: 60, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_2_85_b: Object.freeze({
    identifier: 353, isGolden: true,
    garrisonIds: ['garrison_399_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 55, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  // ---- Miss.Christine char_4198_christ（官方 chess_char_2_09_a，tier 2，【维多利亚】+【奥术】）
  chess_char_2_86_a: Object.freeze({
    charId: 'char_4198_christ', tier: 2, identifier: 354, shopSortId: 9, chessType: 'PRESET',
    defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_002_christ',
    bondIds: ['victoriaShip', 'arcaneShip'],
    garrisonIds: ['garrison_400_a'],
    status: { evolvePhase: 'PHASE_1', charLevel: 60, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_2_86_b: Object.freeze({
    identifier: 355, isGolden: true,
    garrisonIds: ['garrison_400_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 55, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  // ---- 吉星 char_4203_kichi（官方 chess_char_3_17_a，tier 3，【奇迹】）
  chess_char_3_82_a: Object.freeze({
    charId: 'char_4203_kichi', tier: 3, identifier: 356, shopSortId: 17, chessType: 'PRESET',
    defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_002_kichi',
    bondIds: ['miraShip'],
    garrisonIds: ['garrison_401_a'],
    status: { evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_3_82_b: Object.freeze({
    identifier: 357, isGolden: true,
    garrisonIds: ['garrison_401_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  // ---- 伊桑 char_355_ethan（官方 chess_char_3_18_a，tier 3，【奥术】+【突袭】）
  chess_char_3_83_a: Object.freeze({
    charId: 'char_355_ethan', tier: 3, identifier: 358, shopSortId: 18, chessType: 'PRESET',
    defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_002_ethan',
    bondIds: ['arcaneShip', 'raidShip'],
    garrisonIds: ['garrison_402_a'],
    status: { evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_3_83_b: Object.freeze({
    identifier: 359, isGolden: true,
    garrisonIds: ['garrison_402_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  // ---- 卡达 char_328_cammou（官方 chess_char_1_09_a，tier 1，【奥术】）
  chess_char_1_85_a: Object.freeze({
    charId: 'char_328_cammou', tier: 1, identifier: 360, shopSortId: 9, chessType: 'PRESET',
    defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_002_cammou',
    bondIds: ['arcaneShip'],
    garrisonIds: ['garrison_403_a'],
    status: { evolvePhase: 'PHASE_1', charLevel: 55, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_1_85_b: Object.freeze({
    identifier: 361, isGolden: true,
    garrisonIds: ['garrison_403_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 50, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
  // ---- 阿米娅 char_002_amiya（官方 chess_char_5_26_a，tier 5，【奇迹】）
  chess_char_5_85_a: Object.freeze({
    charId: 'char_002_amiya', tier: 5, identifier: 362, shopSortId: 26, chessType: 'PRESET',
    // ⚠ [ASSUMED] 官方 act3 的 chess_char_5_26_a 带 tmplId char_1037_amiya3（医疗型阿米娅模板），本作没有
    // 那个模板干员，PRESET 走本体 char_002_amiya（术师）；硬挂 amiya3 会让 buildChess 的模块表与激活
    // 模块对不上（integrity: inconsistent module choices / unit parity），改用术师阿米娅自己的
    // uniequip_002_amiya（CCR-Y，tmplId null）。技能 index 1 两边都是「意识帝国」，照官方不动。
    defaultSkillIndex: 1, defaultUniEquipId: 'uniequip_002_amiya',
    bondIds: ['miraShip'],
    garrisonIds: ['garrison_404_a'],
    status: { evolvePhase: 'PHASE_2', charLevel: 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
  }),
  chess_char_5_85_b: Object.freeze({
    identifier: 363, isGolden: true,
    garrisonIds: ['garrison_404_b'],
    status: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
  }),
});

/**
 * 已在卡池的 25 名 act3 成员：每人**完整**的 act3 bondIds（两侧一起写 —— chess 行的 bondIds 与
 * 每条盟约的 chessIdList）。**不动** chessId / 阶 / 技能 / 模组 / 数值 / 特质（业主：只换盟约与名单）。
 *
 * 与 ACT3_OPERATOR_ALIGN 的区别：那张表连特质一起换，这张只换盟约（契约 §四「已在本作的干员只改 bondIds」）。
 * 与 ACT3_SHARED_ALIGNMENT 的关系：那张表处理**非这三条**的盟约改写（乌萨斯 / 莱塔尼亚的成员），
 * 本表只处理远见 / 奇迹 / 奥术的进退。纯烬艾雅法拉在两张表里都出现（docShip / lethaniaShip 由那张管，
 * visiShip 由这张管），写的是同一份「完整 bondIds」，结果一致。
 *
 * ⚠ 每人只列**要改的那一对**（普通 + 精锐）。同卡还有隐藏副本行的，副本不动：
 *   妮芙 char_4146_nymph 的 6_10_a/b 是隐藏副本（只挂 swiftShip），耶拉 char_4013_kjera 的 4_03_a/b 同理
 *   （kjeragShip + deputShip）。把副本也写进 visiShip / miraShip 就会让「每条 chess 的 bonds 都能在
 *   members 里找到」掉红（副本不在成员表里），所以只改可见那张。
 */
export const ACT3_VMA_ALIGN = Object.freeze({
  // ---- 【远见】9 人（本作 8 人已在卡池，渡桥是新行）
  char_1016_agoat2: Object.freeze({ chessId: Object.freeze(['chess_char_6_20_a', 'chess_char_6_20_b']), bondIds: Object.freeze(['deputShip', 'lethaniaShip', 'docShip', 'visiShip']) }), // 纯烬艾雅法拉：act3 = docShip + lethaniaShip + visiShip
  char_2025_shu: Object.freeze({ chessId: Object.freeze(['chess_char_5_82_a', 'chess_char_5_82_b']), bondIds: Object.freeze(['yanShip', 'visiShip']) }),     // 黍
  char_4133_logos: Object.freeze({ chessId: Object.freeze(['chess_char_6_81_a', 'chess_char_6_81_b']), bondIds: Object.freeze(['arcaneShip', 'visiShip']) }), // 逻各斯
  char_332_archet: Object.freeze({ chessId: Object.freeze(['chess_char_3_21_a', 'chess_char_3_21_b']), bondIds: Object.freeze(['preciShip', 'visiShip']) }),  // 空弦
  char_4146_nymph: Object.freeze({ chessId: Object.freeze(['chess_char_5_22_a', 'chess_char_5_22_b']), bondIds: Object.freeze(['swiftShip', 'visiShip']) }),  // 妮芙
  char_1036_fang2: Object.freeze({ chessId: Object.freeze(['chess_char_3_81_a', 'chess_char_3_81_b']), bondIds: Object.freeze(['kazimierzShip', 'visiShip']) }), // 历阵锐枪芬
  char_4147_mitm: Object.freeze({ chessId: Object.freeze(['chess_char_2_84_a', 'chess_char_2_84_b']), bondIds: Object.freeze(['visiShip']) }),                // 渡桥（新）
  char_4162_cathy: Object.freeze({ chessId: Object.freeze(['chess_char_4_11_a', 'chess_char_4_11_b']), bondIds: Object.freeze(['victoriaShip', 'visiShip']) }), // 凯瑟琳
  char_341_sntlla: Object.freeze({ chessId: Object.freeze(['chess_char_5_21_a', 'chess_char_5_21_b']), bondIds: Object.freeze(['visiShip']) }),                // 寒檀
  // ---- 【奇迹】10 人（云迹已在卡池，id / 特质 / 数值都不动，只保证她在名单里）
  char_1051_headb2: Object.freeze({ chessId: Object.freeze(['chess_char_5_70_a', 'chess_char_5_70_b']), bondIds: Object.freeze(['ursusShip', 'miraShip']) }), // 怒潮凛冬
  char_4013_kjera: Object.freeze({ chessId: Object.freeze(['chess_char_3_20_a', 'chess_char_3_20_b']), bondIds: Object.freeze(['kjeragShip', 'miraShip']) }), // 耶拉
  char_4031_liesel: Object.freeze({ chessId: Object.freeze(['chess_char_2_72_a', 'chess_char_2_72_b']), bondIds: Object.freeze(['lethaniaShip', 'siracusaShip', 'miraShip']) }), // 复奏
  char_1019_siege2: Object.freeze({ chessId: Object.freeze(['chess_char_6_07_a', 'chess_char_6_07_b']), bondIds: Object.freeze(['victoriaShip', 'miraShip']) }), // 维娜·维多利亚
  char_4203_kichi: Object.freeze({ chessId: Object.freeze(['chess_char_3_82_a', 'chess_char_3_82_b']), bondIds: Object.freeze(['miraShip']) }),                 // 吉星（新）
  char_4165_ctrail: Object.freeze({ chessId: Object.freeze(['chess_char_2_81_a', 'chess_char_2_81_b']), bondIds: Object.freeze(['skillfulShip', 'miraShip']) }), // 云迹：act3 = skillfulShip + miraShip，与现状一致
  char_4202_haruka: Object.freeze({ chessId: Object.freeze(['chess_char_6_80_a', 'chess_char_6_80_b']), bondIds: Object.freeze(['docShip', 'miraShip']) }),   // 遥
  char_274_astesi: Object.freeze({ chessId: Object.freeze(['chess_char_2_85_a', 'chess_char_2_85_b']), bondIds: Object.freeze(['miraShip']) }),                 // 星极（新）
  char_291_aglina: Object.freeze({ chessId: Object.freeze(['chess_char_5_20_a', 'chess_char_5_20_b']), bondIds: Object.freeze(['siracusaShip', 'miraShip']) }), // 安洁莉娜
  char_002_amiya: Object.freeze({ chessId: Object.freeze(['chess_char_5_85_a', 'chess_char_5_85_b']), bondIds: Object.freeze(['miraShip']) }),                  // 阿米娅（新）
  // ---- 【奥术】14 人
  char_180_amgoat: Object.freeze({ chessId: Object.freeze(['chess_char_4_73_a', 'chess_char_4_73_b']), bondIds: Object.freeze(['lethaniaShip', 'arcaneShip']) }), // 艾雅法拉
  char_4226_veen: Object.freeze({ chessId: Object.freeze(['chess_char_4_71_a', 'chess_char_4_71_b']), bondIds: Object.freeze(['ursusShip', 'arcaneShip']) }),   // 维伊
  char_293_thorns: Object.freeze({ chessId: Object.freeze(['chess_char_5_61_a', 'chess_char_5_61_b']), bondIds: Object.freeze(['iberiaShip', 'arcaneShip']) }),  // 棘刺
  char_1046_sbell2: Object.freeze({ chessId: Object.freeze(['chess_char_6_02_a', 'chess_char_6_02_b']), bondIds: Object.freeze(['kjeragShip', 'arcaneShip']) }), // 圣聆初雪
  char_4098_vvana: Object.freeze({ chessId: Object.freeze(['chess_char_5_72_a', 'chess_char_5_72_b']), bondIds: Object.freeze(['lethaniaShip', 'kazimierzShip', 'arcaneShip']) }), // 薇薇安娜
  char_4198_christ: Object.freeze({ chessId: Object.freeze(['chess_char_2_86_a', 'chess_char_2_86_b']), bondIds: Object.freeze(['victoriaShip', 'arcaneShip']) }), // Miss.Christine（新）
  char_4027_heyak: Object.freeze({ chessId: Object.freeze(['chess_char_4_81_a', 'chess_char_4_81_b']), bondIds: Object.freeze(['arcaneShip', 'preciShip']) }),  // 霍尔海雅
  char_355_ethan: Object.freeze({ chessId: Object.freeze(['chess_char_3_83_a', 'chess_char_3_83_b']), bondIds: Object.freeze(['arcaneShip', 'raidShip']) }),    // 伊桑（新）
  char_328_cammou: Object.freeze({ chessId: Object.freeze(['chess_char_1_85_a', 'chess_char_1_85_b']), bondIds: Object.freeze(['arcaneShip']) }),                // 卡达（新）
  char_1047_halo2: Object.freeze({ chessId: Object.freeze(['chess_char_6_16_a', 'chess_char_6_16_b']), bondIds: Object.freeze(['arcaneShip']) }),                // 溯光星源（act3 只挂奥术）
  char_472_pasngr: Object.freeze({ chessId: Object.freeze(['chess_char_6_05_a', 'chess_char_6_05_b']), bondIds: Object.freeze(['sargonShip', 'arcaneShip']) }), // 异客
  char_4247_oxi: Object.freeze({ chessId: Object.freeze(['chess_char_6_70_a', 'chess_char_6_70_b']), bondIds: Object.freeze(['ursusShip', 'arcaneShip', 'emptyShip']) }), // 塔露拉
  char_2015_dusk: Object.freeze({ chessId: Object.freeze(['chess_char_5_12_a', 'chess_char_5_12_b']), bondIds: Object.freeze(['yanShip', 'arcaneShip']) }),     // 夕
});

/**
 * 从这三条盟约里**退出**的 act2 成员（act3 名单里没有他们）。只摘这三条的归属，其它盟约保留。
 *
 * strip = 要摘掉的盟约；摘完仍**一条不剩**的两位（赫默 / 风丸）列进 ACT3_VMA_RETIRED ——
 * 一个干员没有任何盟约时「本局禁用盟约」抽签永远禁不到他（server/match/pool.js：bonds.length > 0 才算），
 * 留着等于一张没有归属的白卡，所以按 ACT3_RETIRED_CHESS 的同一套下线（隐藏 + bondIds 清空）。
 *   * 赫默 char_108_silent（chess_char_2_02_a）act2 只挂【远见】；
 *   * 风丸 char_4016_kazema（chess_char_2_11_a）act2 只挂【奇迹】。
 * 其余 13 条 chess 行摘完还有别的盟约，保留行与可见性。
 * ⚠ 华法琳：可见行 4_26_a/b 摘掉【奇迹】后剩【聚合】docShip；隐藏副本 5_04_a/b 摘完为空 ——
 *   副本本来就不进商店池（isHidden），空 bonds 不触发任何校验，保持隐藏不动。
 */
export const ACT3_VMA_DROPPED = Object.freeze([
  Object.freeze({ charId: 'char_308_swire', chessId: Object.freeze(['chess_char_3_03_a', 'chess_char_3_03_b']), strip: Object.freeze(['visiShip']) }), // 诗怀雅 → 炎
  Object.freeze({ charId: 'char_174_slbell', chessId: Object.freeze(['chess_char_3_14_a', 'chess_char_3_14_b']), strip: Object.freeze(['visiShip']) }), // 初雪 → 谢拉格
  Object.freeze({ charId: 'char_4087_ines', chessId: Object.freeze(['chess_char_4_04_a', 'chess_char_4_04_b']), strip: Object.freeze(['visiShip']) }),  // 伊内丝 → 突袭
  Object.freeze({ charId: 'char_222_bpipe', chessId: Object.freeze(['chess_char_4_07_a', 'chess_char_4_07_b']), strip: Object.freeze(['visiShip']) }),   // 风笛 → 维多利亚 + 不屈
  Object.freeze({ charId: 'char_1032_excu2', chessId: Object.freeze(['chess_char_5_01_a', 'chess_char_5_01_b']), strip: Object.freeze(['visiShip']) }),  // 圣约送葬人 → 拉特兰
  Object.freeze({ charId: 'char_103_angel', chessId: Object.freeze(['chess_char_3_01_a', 'chess_char_3_01_b']), strip: Object.freeze(['miraShip']) }),   // 能天使 → 拉特兰
  Object.freeze({ charId: 'char_171_bldsk', chessId: Object.freeze(['chess_char_4_26_a', 'chess_char_4_26_b']), strip: Object.freeze(['miraShip']) }),  // 华法琳（可见行）→ 聚合
  Object.freeze({ charId: 'char_171_bldsk', chessId: Object.freeze(['chess_char_5_04_a', 'chess_char_5_04_b']), strip: Object.freeze(['miraShip']) }),  // 华法琳（隐藏副本）→ 空
  Object.freeze({ charId: 'char_4040_rockr', chessId: Object.freeze(['chess_char_2_10_a', 'chess_char_2_10_b']), strip: Object.freeze(['arcaneShip']) }), // 洛洛 → 维多利亚
  Object.freeze({ charId: 'char_4051_akkord', chessId: Object.freeze(['chess_char_2_15_a', 'chess_char_2_15_b']), strip: Object.freeze(['arcaneShip']) }), // 协律 → 协防干员
  Object.freeze({ charId: 'char_4079_haini', chessId: Object.freeze(['chess_char_3_09_a', 'chess_char_3_09_b']), strip: Object.freeze(['arcaneShip']) }),  // 海霓 → 阿戈尔
  Object.freeze({ charId: 'char_213_mostma', chessId: Object.freeze(['chess_char_4_02_a', 'chess_char_4_02_b']), strip: Object.freeze(['arcaneShip']) }),  // 莫斯提马 → 拉特兰
  Object.freeze({ charId: 'char_350_surtr', chessId: Object.freeze(['chess_char_5_07_a', 'chess_char_5_07_b']), strip: Object.freeze(['arcaneShip']) }),   // 史尔特尔 → 突袭
]);

/**
 * 退出这三条盟约、但在 act3 里**另有归属**的干员：换盟约 + 换特质，**不退役**。
 *
 * 为什么要单独一张表：ACT3_VMA_DROPPED 只摘归属、ACT3_RETIRED_CHESS 整张下线，两者都不够 ——
 * 风丸 char_4016_kazema 在 act3 是官方 chess_char_3_24_a（tier 3、只挂【不屈】、特质 garrison_124），
 * act2 的她是 chess_char_2_11_a（tier 2、只挂【奇迹】、特质 garrison_93 只需两名即可合成精锐）。
 * 直接退役会把她整张卡从商店池里拿掉，而 act3 里她是**正常可抽**的。
 *
 * 与 ACT3_OPERATOR_ALIGN 的区别：那张表是「阶 + 特质 + 盟约全按 act3」（业主点名的 25 位）；
 * 这张表只做本轮业主点名的这一位，字段口径相同（bondIds / garrisonIds / tier）。
 *
 * garrison_124 在本作 act2 的 garrisonDataDict 里**空着**（本作 garrison 号段只到 160 且 124 未被占用，
 * 实测 data/garrisons.json 里没有 garrison_124_a/_b），所以直接复用官方 id，原文照抄、只改自引用。
 */
export const ACT3_VMA_REBOND = Object.freeze({
  char_4016_kazema: Object.freeze({ // 风丸（官方 act3 chess_char_3_24_a）
    chessId: Object.freeze(['chess_char_2_11_a', 'chess_char_2_11_b']),
    bondIds: Object.freeze(['indomShip']),
    garrisonIds: Object.freeze(['garrison_124_a']),
    eliteGarrisonIds: Object.freeze(['garrison_124_b']),
    tier: 3,
  }),
});

/** 上面那张表要的特质行（官方 V3_1/garrisonDataDict.json 原文照抄，只改自引用）。 */
export const ACT3_VMA_REBOND_GARRISONS = Object.freeze({
  garrison_124_a: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>自身被击倒或与傀儡发生替换时使已激活的【不屈】层数<@ba.vup>+2</>（每回合至多叠加10层）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_selfdead' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_selfdead' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_add_bond' },
      { key: 'bond_type', value: 0, valueStr: 'bond_by_id' },
      { key: 'bond_id', value: 0, valueStr: 'indomShip' },
      { key: 'bond_add_type', value: 0, valueStr: 'by_count' },
      { key: 'bond_add_count', value: 2, valueStr: null },
      { key: 'max_add_count_per_battle', value: 10, valueStr: null },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_124_a' },
    ],
  }),
  garrison_124_b: Object.freeze({
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'env_gbuff_new_with_verify', charLevel: 0,
    desc: '<战斗中>自身被击倒或与傀儡发生替换时使已激活的【不屈】层数<@ba.vup>+4</>（每回合至多叠加20层）',
    blackboard: [
      { key: 'key', value: 0, valueStr: 'act1autochess_gar_event_selfdead' },
      { key: 'garrison_event_key', value: 0, valueStr: 'gar_event_selfdead' },
      { key: 'garrison_type', value: 0, valueStr: 'garrison_add_bond' },
      { key: 'bond_type', value: 0, valueStr: 'bond_by_id' },
      { key: 'bond_id', value: 0, valueStr: 'indomShip' },
      { key: 'bond_add_type', value: 0, valueStr: 'by_count' },
      { key: 'bond_add_count', value: 4, valueStr: null },
      { key: 'max_add_count_per_battle', value: 20, valueStr: null },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_124_b' },
    ],
  }),
});


/**
 * 7 名 act3 新干员的**特质的本作号段**：garrison_398…411（7 对 a/b）。
 *
 * 为什么新造：官方 act3 给这 7 人的 garrison_138 / 103 / 82 / 98 / 200 / 108 / 114 在本作 act2 里
 * **已被别家干员占用**（同号不同义），直接引用等于把别人的效果装到他们身上，与 ACT3_GARRISONS
 * 的取舍同一条。garrisonDesc 与 blackboard 逐字照抄 V3_1/garrisonDataDict.json，只把 blackboard 里的
 * 自引用 `garrison_key` 改成本行自己的新 id。
 *
 * ⚠ garrison_404（阿米娅，官方 garrison_114）的 blackboard 里 `give_garrison_id` 指向 garrison_235_a/b ——
 *   那是**别家**的特质（官方 act3 里它自己的 desc 是「通过卫戍能力或装备提升盟约层数时 +1/+2」）。
 *   本作 garrisonDataDict 里没有 garrison_235（act2 只到 garrison_160），所以 buildGarrisons 不会把它
 *   补进来；这里**保留官方原文**不改写。[ASSUMED]
 */
export const ACT3_VMA_GARRISONS = Object.freeze({
  garrison_398_a: Object.freeze({ // 渡桥 char_4147_mitm（官方 garrison_138：休整期结束时自身及身前一格 +2/+4 层）
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_POSITION', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>使自身及身前一格干员已激活的盟约层数<@ba.vup>+2</>',
    blackboard: [
      { key: 'dir', value: 0, valueStr: 'front' },
      { key: 'count', value: 2, valueStr: null },
      { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' },
    ],
  }),
  garrison_398_b: Object.freeze({ // 渡桥 char_4147_mitm（官方 garrison_138：休整期结束时自身及身前一格 +2/+4 层）
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND_POSITION', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>使自身及身前一格干员已激活的盟约层数<@ba.vup>+4</>',
    blackboard: [
      { key: 'dir', value: 0, valueStr: 'front' },
      { key: 'count', value: 4, valueStr: null },
      { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' },
    ],
  }),
  garrison_399_a: Object.freeze({ // 星极 char_274_astesi（官方 garrison_103：只需两名即可合成精锐）
    eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'NONE', battleRuneKey: null, charLevel: 0,
    desc: '只需两名本干员即可合成精锐',
    blackboard: [
      { key: 'garrison_key', value: 0, valueStr: 'garrison_399_a' },
    ],
  }),
  garrison_399_b: Object.freeze({ // 星极 char_274_astesi（官方 garrison_103：只需两名即可合成精锐）
    eventType: 'IN_BATTLE', eventTypeDesc: '作战能力', eventTypeIcon: 'icon_battle',
    effectType: 'NONE', battleRuneKey: null, charLevel: 0,
    desc: '只需两名本干员即可合成精锐',
    blackboard: [
      { key: 'garrison_key', value: 0, valueStr: 'garrison_399_b' },
    ],
  }),
  garrison_400_a: Object.freeze({ // Miss.Christine char_4198_christ（官方 garrison_82：休整期结束时【维多利亚】【奥术】+3/+6）
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>使已激活的【维多利亚】【奥术】层数<@ba.vup>+3</>',
    blackboard: [
      { key: 'bond', value: 0, valueStr: 'victoriaShip,arcaneShip' },
      { key: 'count', value: 3, valueStr: null },
      { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' },
    ],
  }),
  garrison_400_b: Object.freeze({ // Miss.Christine char_4198_christ（官方 garrison_82：休整期结束时【维多利亚】【奥术】+3/+6）
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>使已激活的【维多利亚】【奥术】层数<@ba.vup>+6</>',
    blackboard: [
      { key: 'bond', value: 0, valueStr: 'victoriaShip,arcaneShip' },
      { key: 'count', value: 6, valueStr: null },
      { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' },
    ],
  }),
  garrison_401_a: Object.freeze({ // 吉星 char_4203_kichi（官方 garrison_98：售出时特殊招募 I/V 阶）
    eventType: 'SERVER_CHESS_SOLD', eventTypeDesc: '整备能力', eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_SELL_CHESS_GAIN_SPECIAL_GOODS', battleRuneKey: null, charLevel: 0,
    desc: '<售出时>进行一次<@ba.vup>I阶</>干员的免费特殊招募\n本干员合成为精锐状态后，上述特殊招募变为<@ba.vup>V阶</>干员',
    blackboard: [
      { key: 'pool1', value: 0, valueStr: 'pool_chess_shop_1_reward' },
      { key: 'pool2', value: 0, valueStr: 'pool_chess_shop_1_reward' },
      { key: 'pool3', value: 0, valueStr: 'pool_chess_shop_1_reward' },
      { key: 'pool4', value: 0, valueStr: 'pool_chess_shop_1_reward' },
      { key: 'pool5', value: 0, valueStr: 'pool_chess_shop_1_reward' },
      { key: 'pool6', value: 0, valueStr: 'pool_chess_shop_1_reward' },
      { key: 'max_pool', value: 0, valueStr: 'pool_chess_shop_1_reward' },
    ],
  }),
  garrison_401_b: Object.freeze({ // 吉星 char_4203_kichi（官方 garrison_98：售出时特殊招募 I/V 阶）
    eventType: 'SERVER_CHESS_SOLD', eventTypeDesc: '整备能力', eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_SELL_CHESS_GAIN_SPECIAL_GOODS', battleRuneKey: null, charLevel: 0,
    desc: '<售出时>进行一次<@ba.vup>V阶</>干员的免费特殊招募',
    blackboard: [
      { key: 'pool1', value: 0, valueStr: 'pool_chess_shop_5_reward' },
      { key: 'pool2', value: 0, valueStr: 'pool_chess_shop_5_reward' },
      { key: 'pool3', value: 0, valueStr: 'pool_chess_shop_5_reward' },
      { key: 'pool4', value: 0, valueStr: 'pool_chess_shop_5_reward' },
      { key: 'pool5', value: 0, valueStr: 'pool_chess_shop_5_reward' },
      { key: 'pool6', value: 0, valueStr: 'pool_chess_shop_5_reward' },
      { key: 'max_pool', value: 0, valueStr: 'pool_chess_shop_5_reward' },
    ],
  }),
  garrison_402_a: Object.freeze({ // 伊桑 char_355_ethan（官方 garrison_200：售出时获得人数最多盟约的干员）
    eventType: 'SERVER_CHESS_SOLD', eventTypeDesc: '整备能力', eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_MOST_BOND', battleRuneKey: null, charLevel: 0,
    desc: '<售出时>随机获得一名当前人数最多盟约的干员（不高于当前调度中心等级；无法获得自身）',
    blackboard: [],
  }),
  garrison_402_b: Object.freeze({ // 伊桑 char_355_ethan（官方 garrison_200：售出时获得人数最多盟约的干员）
    eventType: 'SERVER_CHESS_SOLD', eventTypeDesc: '整备能力', eventTypeIcon: 'icon_gold',
    effectType: 'SERVER_MOST_BOND', battleRuneKey: null, charLevel: 0,
    desc: '<售出时>随机获得一名当前人数最多盟约的干员（不高于当前调度中心等级；无法获得自身）',
    blackboard: [],
  }),
  garrison_403_a: Object.freeze({ // 卡达 char_328_cammou（官方 garrison_108：休整期结束时【奥术】+1/+2）
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>使已激活的【奥术】层数<@ba.vup>+1</>',
    blackboard: [
      { key: 'bond', value: 0, valueStr: 'arcaneShip' },
      { key: 'count', value: 1, valueStr: null },
      { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' },
    ],
  }),
  garrison_403_b: Object.freeze({ // 卡达 char_328_cammou（官方 garrison_108：休整期结束时【奥术】+1/+2）
    eventType: 'SERVER_PREP_FIN', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'SERVER_ADD_BOND', battleRuneKey: null, charLevel: 0,
    desc: '<休整期结束时>使已激活的【奥术】层数<@ba.vup>+2</>',
    blackboard: [
      { key: 'bond', value: 0, valueStr: 'arcaneShip' },
      { key: 'count', value: 2, valueStr: null },
      { key: 'conditionkey', value: 0, valueStr: 'character_target_inboard' },
    ],
  }),
  garrison_404_a: Object.freeze({ // 阿米娅 char_002_amiya（官方 garrison_114：身前一格干员提升盟约层数额外 +1/+2）
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'give_garrison_to_front', charLevel: 0,
    desc: '<战斗中>身前一格干员提升盟约层数时，每次提升的层数额外<@ba.vup>+1</>（不受叠层上限影响）',
    blackboard: [
      { key: 'give_garrison_id', value: 0, valueStr: 'garrison_235_a' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_404_a' },
    ],
  }),
  garrison_404_b: Object.freeze({ // 阿米娅 char_002_amiya（官方 garrison_114：身前一格干员提升盟约层数额外 +1/+2）
    eventType: 'IN_BATTLE', eventTypeDesc: '持续叠加', eventTypeIcon: 'icon_bond',
    effectType: 'ADD_BOND', battleRuneKey: 'give_garrison_to_front', charLevel: 0,
    desc: '<战斗中>身前一格干员提升盟约层数时，每次提升的层数额外<@ba.vup>+2</>（不受叠层上限影响）',
    blackboard: [
      { key: 'give_garrison_id', value: 0, valueStr: 'garrison_235_b' },
      { key: 'garrison_key', value: 0, valueStr: 'garrison_404_b' },
    ],
  }),
});

export const ACT3_ALL_CHESS = Object.freeze({ ...ACT3_NEW_CHESS, ...ACT3_DOC_CHESS, ...ACT3_KAZIMIERZ_CHESS, ...ACT3_ALIGN_NEW_CHESS, ...ACT3_VMA_NEW_CHESS });
export const ACT3_ALL_GARRISONS = Object.freeze({ ...ACT3_GARRISONS, ...ACT3_DOC_GARRISONS, ...ACT3_KAZIMIERZ_GARRISONS, ...ACT3_ALIGN_GARRISONS, ...ACT3_VMA_GARRISONS, ...ACT3_VMA_REBOND_GARRISONS });

/** 新盟约的全部 chess id（普通 + 精锐），按 id 排序。 */
export const ACT3_CHESS_IDS = Object.freeze(Object.keys(ACT3_ALL_CHESS).sort());

/** 计入「可见棋子数」的那些：每条新棋子行的普通形态（精锐不计，build-data 的 visible 也只数 _a）。 */
export const ACT3_VISIBLE_CHESS_IDS = Object.freeze(ACT3_CHESS_IDS.filter((id) => !/_b$/.test(id)));

/**
 * 官方 act2 里被藏起来、但 act3 是正常可抽的**共享干员**棋子（照【伊比利亚】放开瑰盐的做法，见
 * tools/custom-ops.mjs 的 UNHIDDEN_VISIBLE）：地灵 chess_char_1_11_a/b。
 *
 * 为什么要放开：本树 act2 的 charShopChessDatas[chess_char_1_11_a].isHidden = true（正常对局抽不到），
 * 但【莱塔尼亚】的官方 act3 名单里她是第 10 名成员 —— 不放开就只有 9 名可见「对应干员」，界面上缺一人
 * （业主 2026-11-11 第三轮截图指出的就是这一条）。可见棋子数 136 → 137。
 */
export const ACT3_UNHIDDEN_VISIBLE = Object.freeze(['chess_char_1_11_a']);





/**
 * 阶位对齐官方 act3：[fork 现用 id, fork 现阶, act3 阶]。
 *
 * 为什么只改阶、不改 id：fork 的 chessId 号段是 act2 的（纯烬艾雅法拉 = chess_char_6_20_a），
 * 而官方 act3 把她放在 5 阶（chess_char_5_01_a，chessLevel 5）。改 id 会让 kit（server/sim/content/kits/
 * ops/chess_char_6_20-agoat2.js）与所有按 id 写的测试同时掉线 —— 与【伊比利亚】改引星棘刺 5→6 时
 * 「id 前缀与阶不再一致」是同一笔取舍，记在案。
 * 价格不变：shopCharChessInfoData 的 5 阶与 6 阶 purchasePrice 都是 4（sellPrice 都是 1），
 * 所以只影响池占比与每阶计数（test/data.test.js 的每阶分布、test/match/pool.test.js 的 tierShares）。
 *
 * 只覆盖每阶「与官方 act3 不一致」的两处中的**一项**：业主只批了纯烬艾雅法拉这一条。
 * 折桠（2 → act3 的 1，价格会从 3 变 2）与卡涅利安（4 → act3 的 3，价格不变）留待业主拍板，
 * 对齐时要改的断言清单见回报。
 */
export const ACT3_TIER_OVERRIDES = Object.freeze([
  ['chess_char_6_20_a', 6, 5],   // 纯烬艾雅法拉 6 → 5（官方 act3 chess_char_5_01_a）
  // 业主 2026-11-11 第四轮「以 act3 为准」：共享成员也对齐阶位。
  // 折桠 2 → 1：价格从 3 变 2（shopCharChessInfoData 1 阶 purchasePrice 2 / 2 阶 3），池副本上限也改用 1 阶（24）。
  ['chess_char_2_17_a', 2, 1],   // 折桠   （官方 act3 chess_char_1_01_a，chessLevel 1）
  // 卡涅利安 4 → 3：价格不变（4 阶与 3 阶都是 3），只动池占比与每阶计数。
  ['chess_char_4_24_a', 4, 3],   // 卡涅利安（官方 act3 chess_char_3_02_a，chessLevel 3）
  // 业主 2026-11-12「流明等阶也改成 act3 的 4 阶」：官方 act3 是 chess_char_4_06_a（chessLevel 4），
  // 本作 fork 把他放在 6 阶。价格 6→4 阶是 4 → 3（shopCharChessInfoData），池副本上限也改用 4 阶那一档。
  ['chess_char_6_14_a', 6, 4],   // 流明（官方 act3 chess_char_4_06_a）

  // ---- 业主 2026-11-14「把卡西米尔干员的等阶和特质都改成 act3 的；把萨尔贡改成 act3 的；
  //      迷迭香，仇白，烛煌，余，夕改成 act3 的」：23 名已在卡池的干员逐一对齐 chessLevel。
  // 只有这 9 位的阶与 act3 不一致（其余本来就对）；价格按阶查表 shopCharChessInfoData：
  //   1 阶 2 / 2 阶 3 / 3 阶 3 / 4 阶 3 / 5 阶 4 / 6 阶 4（sellPrice 全是 1），
  //   所以 5↔6 与 4↔5 的移动会改 price（4↔3 不会）。数据侧只管 chessLevel，price 由 build-data 按阶重算。
  ['chess_char_5_19_a', 5, 4],   // 玛恩纳 5 → 4（官方 act3 chess_char_4_13_a）
  ['chess_char_4_19_a', 4, 5],   // 焰尾   4 → 5（官方 act3 chess_char_5_24_a）
  ['chess_char_6_06_a', 6, 5],   // 佩佩   6 → 5（官方 act3 chess_char_5_06_a）
  ['chess_char_6_05_a', 6, 4],   // 异客   6 → 4（官方 act3 chess_char_4_24_a）
  ['chess_char_6_12_a', 6, 5],   // 迷迭香 6 → 5（官方 act3 chess_char_5_15_a）
  ['chess_char_6_15_a', 6, 4],   // 仇白   6 → 4（官方 act3 chess_char_4_23_a）
  ['chess_char_5_03_a', 5, 6],   // 烛煌   5 → 6（官方 act3 chess_char_6_02_a）
  ['chess_char_6_03_a', 6, 4],   // 余     6 → 4（官方 act3 chess_char_4_07_a）
  ['chess_char_5_12_a', 5, 6],   // 夕     5 → 6（官方 act3 chess_char_6_17_a）

  // ---- 业主 2026-11-15「叙拉古干员等阶特质都改成 act3 的」：10 名叙拉古成员里只有这 2 位的阶不一致。
  //   拉普兰德 2 → 1（价格 3 → 2）；安洁莉娜 5 → 4（价格 4 → 3）。其余 8 位本来就与 act3 同阶。
  ['chess_char_2_16_a', 2, 1],   // 拉普兰德（官方 act3 chess_char_1_18_a，chessLevel 1）
  ['chess_char_5_20_a', 5, 4],   // 安洁莉娜（官方 act3 chess_char_4_25_a，chessLevel 4）

  // 风丸的阶由 ACT3_VMA_REBOND 的 tier 字段负责（它同时改盟约与特质），不在本表重复登记。
]);

/**
 * 新棋子额外挂的**官方**盟约：bondId → [chess base id]（主盟约 ursusShip / lethaniaShip 不在这里，
 * 它们由 ACT3_ALL_CHESS 自己的 chessIdList 收人）。只改 chess 的 bondIds 不够 —— 目标盟约的 chessIdList
 * 也要收他们，否则 build-data 的「每条 chess 的 bonds 都能在 members 里找到」会报错。
 */
export const ACT3_EXTRA_BOND_MEMBERS = Object.freeze((() => {
  const out = {};
  for (const [chessId, spec] of Object.entries(ACT3_ALL_CHESS)) {
    if (spec.isGolden || !spec.bondIds) continue;
    for (const bondId of spec.bondIds) {
      if (ACT3_BOND_IDS.includes(bondId)) continue;
      (out[bondId] = out[bondId] || []).push(chessId);
    }
  }
  return out;
})());

/**
 * 本模块让 data/garrisons.json 里**第一次出现**的 effectKey（garrison 的 effectKey = bbStr.key || effectType），
 * 相对 act2 既有的 43 条 + CUSTOM_EFFECT_KEYS。清单是实测出来的（构建一次、拿新行与既有行做差），
 * test/data.test.js 的 distinct 计数靠它；改 garrison 原文时**同时**核对这一份。
 *
 * 三条 act3 新 key（引擎侧还没有 handler → 惰性，但仍是官方原文，不改写成别家的 key：改写等于把
 * 15 人的特质换成别人家的效果，比惰性更糟）：
 *   act3autochess_gar_event_battlestart      garrison_301（战斗开始时加临时层数）
 *   act3autochess_gar_effect_ursusexbondcnt  garrison_309（塔露拉：乌萨斯临时层数强化）
 *   act3autochess_gar_effect_bondstackmax    garrison_315（薇薇安娜：同盟约叠层上限 +7）
 * 两条**老 key、本季首次被引用**的：
 *   act1autochess_gar_event_enemykilled_inrange  garrison_308/313（范围击杀加层）
 *   SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR        garrison_303（按场上人数把临时层数转固定层数）
 *   SERVER_CONVERT_TEMP_BOND                     garrison_184（折桠：固定 2/4 层）
 *                                                —— 这两条服务端的 garrison meta 里都还没有 handler
 */
export const ACT3_NEW_EFFECT_KEYS = Object.freeze([
  // 官方 act3 内容带进 data 的、act2 基线里没有的 effectKey（实测清单：拿「只被 act3 特质引用」的 key 做差）
  'SERVER_ADD_BOND_BOARD_SELL_PRICE',            // 棘刺 garrison_332：按场上售出价格之和给【伊比利亚】加层
  'SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE',   // 旅骨 garrison_324：自身与身前一格按售出价格加层
  'SERVER_CONVERT_TEMP_BOND',                    // 折桠 garrison_184：固定 N 层临时层数 → 固定层数
  'SERVER_SELF_SELL_PRICE_DELTA',                // 海沫 garrison_322：自身售出价格 +1/+2
  'SERVER_SELF_SELL_PRICE_FIXED',                // 温蒂 garrison_326：售出价格固定 3/6
  'act3autochess_gar_effect_addsp_inrange',      // 艾丽妮 garrison_330：周围 12 格击杀回技力（第二条特质）
  // 卡西米尔换 act3：历阵锐枪芬的两条配对特质（官方原文，引擎侧尚无 handler ⇒ 惰性）
  'act3autochess_gar_effect_minus_respawn',       // 芬 garrison_171：整备区干员当前再部署时间 -30% / -60%
  'act3autochess_gar_effect_switchcharinhand[trigger]', // 芬 garrison_224：召唤整备区最右侧的【卡西米尔】干员上场
  // 业主 2026-11-14「卡西米尔 / 萨尔贡 / 迷迭香等换成 act3 的」：新特质又带进两个 act3 专属 key
  'act3autochess_gar_effect_switchhand_triggergar',     // 耀骑士临光 garrison_358：击倒时召唤 + 加层（引擎无 handler）
  'act3autochess_gar_event_enemy_epbreak_inrange',      // 烛煌 / 余 garrison_351 / 350：范围内元素损伤爆发加层（引擎无 handler）
  // 业主 2026-11-15「叙拉古干员等阶特质都改成 act3 的」：忍冬的 act3 特质带进一个新 key，
  // 引擎侧**有** handler（server/sim/content/garrisons/meta.js 的 SERVER_GAIN_FREE_REFRESH_UPGRADE_COUNT）。
  'SERVER_GAIN_FREE_REFRESH_UPGRADE_COUNT',             // 忍冬 garrison_389：获得时免费刷新（2 次一升级，至多 3 次）
  // 业主 2026-11-15「远见 / 奇迹 / 奥术换 act3」：伊桑的特质（官方 garrison_200 → 本作 garrison_402）
  // 引进 SERVER_MOST_BOND（引擎侧 server/sim/content/garrisons/meta.js 尚无 handler ⇒ 惰性）。
  'SERVER_MOST_BOND',                                  // 伊桑 garrison_402：售出时获得人数最多盟约的干员
  // ⚠ 另有两条 act3 的 key 因为也被非 act3 的特质用到，不在此列（不计入基线差）：
  //    act1autochess_gar_event_enemykilled_inrange / SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR
]);

/** enemy_database 的 MV 形状：{ m_defined, m_value }（build-data 的 mv() 读它）。 */
const mvVal = (v) => ({ m_defined: true, m_value: v });

/** 一条召唤物的 enemy_database `enemyData` 记录（字段名与官方 enemy_database 逐字一致）。 */
function bondEnemyData(key, spec) {
  const attributes = {
    maxHp: mvVal(spec.maxHp), atk: mvVal(spec.atk), def: mvVal(spec.def), magicResistance: mvVal(spec.res), cost: mvVal(0),
    blockCnt: mvVal(spec.blockCnt), moveSpeed: mvVal(spec.moveSpeed), attackSpeed: mvVal(spec.aspd),
    baseAttackTime: mvVal(spec.bat), respawnTime: mvVal(0), hpRecoveryPerSec: mvVal(0), spRecoveryPerSec: mvVal(1),
    maxDeployCount: mvVal(1), massLevel: mvVal(spec.massLevel), baseForceLevel: mvVal(0), tauntLevel: mvVal(0),
    epDamageResistance: mvVal(0), epResistance: mvVal(0),
    damageHitratePhysical: mvVal(spec.hitRatePhys), damageHitrateMagical: mvVal(spec.hitRateArts),
    epBreakRecoverSpeed: mvVal(0), blockVolume: mvVal(0),
    stunImmune: mvVal(false), silenceImmune: mvVal(false), sleepImmune: mvVal(false), frozenImmune: mvVal(false),
    levitateImmune: mvVal(false), disarmedCombatImmune: mvVal(false), fearedImmune: mvVal(false),
    palsyImmune: mvVal(false), attractImmune: mvVal(false), teleportImmune: mvVal(false), groundBoundImmune: mvVal(false),
  };
  return {
    // name / description 也是 MV（build-data 的 mv() 读 .m_value；直接放字符串会静默变 null）
    name: mvVal(spec.name), description: mvVal(spec.desc), prefabKey: key, attributes,
    applyWay: mvVal(spec.applyWay), motion: mvVal(spec.motion), enemyTags: [...(spec.enemyTags || [])],
    lifePointReduce: mvVal(spec.lpr || 0), levelType: mvVal(spec.levelType), rangeRadius: mvVal(spec.rangeRadius),
    numOfExtraDrops: mvVal(0), viewRadius: mvVal(1), notCountInTotal: mvVal(false),
    talentBlackboard: Object.entries(spec.talents).map(([k, v]) => ({ key: k, value: v, valueStr: null })),
    skills: (spec.skills || []).map((s) => ({
      prefabKey: s.prefabKey, priority: 0, cooldown: 0, initCooldown: 0, spCost: s.spCost, blackboard: [],
    })),
    ...(spec.sp
      ? { spData: { spType: spec.sp.spType, maxSp: spec.sp.maxSp, initSp: spec.sp.initSp, increment: spec.sp.increment } }
      : null),
  };
}

/** 一条召唤物的 enemy_handbook_table 记录（图鉴名 / 编号 / 能力文本 / 伤害类型）。 */
function bondEnemyHandbook(key, spec) {
  return {
    enemyId: key, enemyIndex: spec.handbookIndex, enemyTags: null, sortId: 0, name: spec.name,
    enemyLevel: spec.rank, description: spec.desc, attackType: null, ability: null, isInvalidKilled: false,
    overrideKillCntInfos: {}, // 图鉴里能查到（业主没要求隐藏），但 hideInStage：不经关卡生成
    hideInHandbook: false, hideInStage: true,
    abilityList: (spec.abilities || []).map((text) => ({ text, textFormat: 'NORMAL' })),
    linkEnemies: [], damageType: ['MAGIC'], invisibleDetail: false,
  };
}

/**
 * 把两条盟约、30 条棋子行、30 条特质、2 个召唤物合并进 build-data 的 ctx（就地）。幂等：第二次调用返回空数组。
 * @param {{ act: any, ac: any, charTable: any, warn?: (m: string) => void }} ctx
 * @returns {string[]} 这次真正加进去的 id
 */
export function applyAct3Bonds(ctx) {
  const added = [];
  const act = ctx && ctx.act;
  const ac = ctx && ctx.ac;
  const chars = ctx && ctx.charTable;
  if (!act) throw new Error('applyAct3Bonds: needs ctx.act');
  if (!chars) throw new Error('applyAct3Bonds: needs ctx.charTable');
  const warn = (ctx.warn || (() => {}));
  act.charChessDataDict = act.charChessDataDict || {};
  act.charShopChessDatas = act.charShopChessDatas || {};
  act.chessNormalIdLookupDict = act.chessNormalIdLookupDict || {};
  act.bondInfoDict = act.bondInfoDict || {};
  act.garrisonDataDict = act.garrisonDataDict || {};
  act.effectInfoDataDict = act.effectInfoDataDict || {};
  act.effectBuffInfoDataDict = act.effectBuffInfoDataDict || {};

  // ---- 1. 特质：先塞进官方 garrisonDataDict（build-data 只从这里读），再由 chess 侧的 garrisonIds 指过来。
  for (const [gid, spec] of Object.entries(ACT3_ALL_GARRISONS)) {
    if (act.garrisonDataDict[gid]) continue;
    act.garrisonDataDict[gid] = { ...spec, garrisonDesc: spec.desc, blackboard: spec.blackboard.map((e) => ({ ...e })) };
    added.push(gid);
  }

  // ---- 2. 棋子行：charChessDataDict / charShopChessDatas / chessNormalIdLookupDict 三处一起写。
  // 先普通后精锐（普通是商店行本体，精锐的 baseId 指回普通）。
  for (const [chessId, spec] of Object.entries(ACT3_ALL_CHESS)) {
    if (spec.isGolden) continue;
    if (act.charChessDataDict[chessId]) continue;
    const eliteId = chessId.replace(/_a$/, '_b');
    const eliteSpec = ACT3_ALL_CHESS[eliteId];
    act.charChessDataDict[chessId] = {
      chessId, identifier: spec.identifier, isGolden: false,
      status: { ...spec.status },
      // upgradeNum 默认 3（三张合一张）；星极的官方 act3 行是 **2**（她的特质就是「只需两名即可合成精锐」），
      // 所以允许 spec 覆盖，build-data 会写进 config.economy.mergeCountOverrides。
      upgradeChessId: eliteSpec ? eliteId : null, upgradeNum: spec.upgradeNum ?? (eliteSpec ? 3 : 0),
      bondIds: [...spec.bondIds], garrisonIds: [...spec.garrisonIds],
    };
    // 补位（backupCharId）默认是自己 —— 那等于「没有补位」，只对 PRESET 成立。NORMAL 行由 ACT3_ALIGN_NEW_CHESS
    // 显式带官方 act3 的 backupCharId / Skill / UniEquip，否则 build-data 的补位链会在 backups.json 里找不到形态、
    // 直接判 integrity error（"no stand-in char_x@…"）。
    const backupCharId = spec.backupCharId ?? spec.charId;
    const backupSkillIndex = spec.backupSkillIndex ?? spec.defaultSkillIndex;
    const backupUniEquipId = spec.backupUniEquipId !== undefined ? spec.backupUniEquipId : spec.defaultUniEquipId;
    act.charShopChessDatas[chessId] = {
      chessId, goldenChessId: eliteSpec ? eliteId : null, chessLevel: spec.tier, shopLevelSortId: spec.shopSortId,
      chessType: spec.chessType || 'PRESET', charId: spec.charId, tmplId: null,
      defaultSkillIndex: spec.defaultSkillIndex, defaultUniEquipId: spec.defaultUniEquipId,
      backupCharId, backupTmplId: null, backupCharSkillIndex: backupSkillIndex,
      backupCharUniEquipId: backupUniEquipId, backupCharPotRank: spec.backupPotRank ?? 0, isHidden: false,
    };
    act.chessNormalIdLookupDict[chessId] = chessId;
    added.push(chessId);
  }
  for (const [chessId, spec] of Object.entries(ACT3_ALL_CHESS)) {
    if (!spec.isGolden) continue;
    if (act.charChessDataDict[chessId]) continue;
    const normal = ACT3_ALL_CHESS[chessId.replace(/_b$/, '_a')];
    if (!normal) { warn('act3 chess ' + chessId + ': normal row missing'); continue; }
    act.charChessDataDict[chessId] = {
      chessId, identifier: spec.identifier, isGolden: true,
      status: { ...spec.status },
      upgradeChessId: null, upgradeNum: 0,
      bondIds: [...normal.bondIds], garrisonIds: [...spec.garrisonIds],
    };
    act.chessNormalIdLookupDict[chessId] = chessId.replace(/_b$/, '_a');
    added.push(chessId);
  }

  // ---- 3. 盟约本体（赛季表这一份是 build-data 的唯一读口）+ autoChessData 那份展示元数据。
  // identifier / bondOrder 接在【伊比利亚】的 60 之后（Lead 契约）：61 乌萨斯 / 62 莱塔尼亚。
  const BOND_EXTRA = {
    ursusShip: { identifier: 61, bondOrder: 61, powerIdList: ['ursus', 'student'] },
    lethaniaShip: { identifier: 62, bondOrder: 62, powerIdList: ['leithanien'] },
    // 第 27 条：聚合 —— act3 的**常规**盟约（isCore false、weight 10、identifier 25、bondOrder 2、无 powerIdList）
    docShip: { identifier: 25, bondOrder: 2, powerIdList: [], isCore: false, bondType: 'REGULAR' },
  };
  for (const bondId of ACT3_BOND_IDS) {
    const b = ACT3_BONDS[bondId];
    const extra = BOND_EXTRA[bondId];
    if (!act.bondInfoDict[bondId]) {
      act.bondInfoDict[bondId] = {
        bondId, name: b.name, desc: b.desc, iconId: 'icon_' + bondId,
        activeCount: b.activeCount, activeCondition: 'BOARD',
        activeConditionTemplate: 'count_threshold_upward', activeParamList: [String(b.activeCount)],
        effectId: b.effectId, activeType: 'BATTLE', identifier: extra.identifier,
        // 10 = 与官方核心/常规盟约同权重 → 参与「本局禁用盟约」抽签（与【伊比利亚】同口径）
        weight: 10, isActiveInDeck: false, maxInactiveBondCount: -1,
        descParamBaseList: [...b.descParamBaseList], descParamPerStackList: [...b.descParamPerStackList],
        noStack: false, chessIdList: [],
      };
      added.push(bondId);
    }
    if (ac && ac.bondInfoDict && !ac.bondInfoDict[bondId]) {
      ac.bondInfoDict[bondId] = {
        bondId, bondType: extra.bondType || 'SEASON', powerIdList: [...extra.powerIdList], name: b.name,
        icon: 'icon_' + bondId, isPower: extra.isCore !== false, bondOrder: extra.bondOrder, isHiddenCharList: false,
      };
    }
    // ---- 4. 文本 + 黑板（effectId bondeffect_ursus / bondeffect_lethania）
    if (!act.effectInfoDataDict[b.effectId]) {
      act.effectInfoDataDict[b.effectId] = {
        effectId: b.effectId, effectType: 'BOND', effectCounterType: 'NONE', continuedRound: -1,
        effectName: b.name, effectDesc: b.effectDesc, effectDecoIconId: null, enemyPrice: 0,
        showTag: null, displayInHUD: false,
      };
      added.push(b.effectId);
    }
    if (!act.effectBuffInfoDataDict[b.effectId]) {
      act.effectBuffInfoDataDict[b.effectId] = [{
        key: 'env_gbuff_new',
        blackboard: [
          { key: 'key', value: 0, valueStr: b.bbKey },
          ...Object.entries(b.bb).map(([k, v]) => ({ key: k, value: v, valueStr: null })),
        ],
        countType: 'NONE',
      }];
      added.push(b.effectId + ':bb');
    }
    // ---- 5. 盟约成员：新棋子（普通 + 精锐）+ 已在卡池的共享干员。
    const bond = act.bondInfoDict[bondId];
    bond.chessIdList = bond.chessIdList || [];
    const pushMember = (id) => { if (!bond.chessIdList.includes(id)) bond.chessIdList.push(id); };
    for (const chessId of Object.keys(ACT3_ALL_CHESS)) {
      const spec = ACT3_ALL_CHESS[chessId];
      if (!spec.bondIds || !spec.bondIds.includes(bondId)) continue;
      pushMember(chessId);
    }
    for (const s of ACT3_SHARED_CHESS[bondId] || []) for (const id of s.chessId) pushMember(id);
  }

  // ---- 6. 共享干员的**盟约归属**按 act3 对齐（ACT3_SHARED_ALIGNMENT）：chess 行的 bondIds 与
  // 每一条相关盟约的 chessIdList 两侧一起改（进新盟约、退旧盟约都要做），不新造棋子行、不动他们的特质。
  for (const a of ACT3_SHARED_ALIGNMENT) {
    for (const chessId of a.chessId) {
      const row = act.charChessDataDict[chessId];
      if (!row) { warn('act3 shared ' + a.charId + ': chess ' + chessId + ' missing'); continue; }
      row.bondIds = [...a.to];
    }
    for (const bondId of a.from) {
      const bond = act.bondInfoDict[bondId];
      if (!bond || !Array.isArray(bond.chessIdList)) continue;
      bond.chessIdList = bond.chessIdList.filter((id) => !a.chessId.includes(id));
    }
    for (const bondId of a.to) {
      const bond = act.bondInfoDict[bondId];
      if (!bond) { warn('act3 shared ' + a.charId + ': bond ' + bondId + ' missing from bondInfoDict'); continue; }
      bond.chessIdList = bond.chessIdList || [];
      for (const chessId of a.chessId) if (!bond.chessIdList.includes(chessId)) bond.chessIdList.push(chessId);
    }
  }

  // 不在对齐表里的共享干员（纯烬艾雅法拉）：只追加盟约归属 —— act3 那条要引入第 27 条盟约「聚合」(docShip)，
  // 本仓库还没有，等业主定（见 ACT3_SHARED_ALIGNMENT 的注释）。
  {
    const aligned = new Set(ACT3_SHARED_ALIGNMENT.flatMap((a) => a.chessId));
    for (const bondId of ACT3_BOND_IDS) {
      for (const s of ACT3_SHARED_CHESS[bondId] || []) {
        for (const chessId of s.chessId) {
          if (aligned.has(chessId)) continue;
          const row = act.charChessDataDict[chessId];
          if (!row) continue;
          row.bondIds = Array.isArray(row.bondIds) ? row.bondIds : [];
          if (!row.bondIds.includes(bondId)) row.bondIds.push(bondId);
        }
      }
    }
  }

  // ---- 6b. 阶位对齐官方 act3（ACT3_TIER_OVERRIDES）：只动 chessLevel，不改 id / 不动 price（价格按阶查表）。
  for (const [baseId, , to] of ACT3_TIER_OVERRIDES) {
    for (const id of [baseId, baseId.replace(/_a$/, '_b')]) {
      const shop = act.charShopChessDatas[id];
      if (shop) shop.chessLevel = to;
      const row = act.charChessDataDict[id];
      if (row) row.chessLevel = to;
    }
  }

  // ---- 6c. 放开官方藏起来的共享干员棋子（照 custom-ops 的 UNHIDDEN_VISIBLE）：两处一起放开，
  // view / 可见性由 charShopChessDatas + charChessDataDict 两处决定（见 custom-ops.mjs 那一段的注释）。
  for (const base of ACT3_UNHIDDEN_VISIBLE) {
    for (const id of [base, base.replace(/_a$/, '_b')]) {
      const shop = act.charShopChessDatas[id];
      if (shop) shop.isHidden = false;
      const row = act.charChessDataDict[id];
      if (row) row.isHidden = false;
    }
  }

  // ---- 6d-2. 业主 2026-11-14：已在卡池的干员按 act3 换**盟约归属 + 特质**（ACT3_OPERATOR_ALIGN）。
  // 与 6d/6e 同一写法，只是覆盖表更大、而且**每人可能有多条特质**（远牙 2 / 薇薇安娜 2 / 佩佩 2 / 伺夜 2 / 逻各斯 3）。
  // 两侧一起改：chess 行的 bondIds ↔ 每条盟约的 chessIdList（退出旧盟约、进入新盟约都要动），
  // 只改一头会踩 data.test.js 的「每条 chess 的 bonds 都能在 members 里找到」与「每个成员都在盟约名单里」。
  {
    const touched = new Map();   // chessId -> 新的 bondIds（等下面统一写进盟约名单）
    for (const [charId, spec] of Object.entries(ACT3_OPERATOR_ALIGN)) {
      const normal = act.charChessDataDict[spec.chessId[0]];
      const elite = act.charChessDataDict[spec.chessId[1]];
      if (!normal) { warn('act3 align ' + charId + ': chess ' + spec.chessId[0] + ' missing'); continue; }
      const oldBonds = normal.bondIds, oldGars = normal.garrisonIds;
      normal.bondIds = [...spec.bondIds];
      normal.garrisonIds = [...spec.garrisonIds];
      if (elite) {
        elite.bondIds = [...spec.bondIds];
        elite.garrisonIds = [...spec.eliteGarrisonIds];
      }
      for (const id of spec.chessId) touched.set(id, spec.bondIds);
      // ⚠ 只在**真的改了**什么时才登记：applyAct3Bonds 的调用方（custom-ops 的 applyCustomOps）以「返回空数组」
      // 表示「第二次调用是 no-op」，无条件 push 会让它永不幂等（实测第二次仍返回 5 条 :align）。
      if (JSON.stringify(oldBonds) !== JSON.stringify(spec.bondIds) || JSON.stringify(oldGars) !== JSON.stringify(spec.garrisonIds)) {
        added.push(charId + ':align');
      }
    }
    // 盟约名单：这些人先**从每一条盟约里全部摘掉**，再按新的 bondIds 收进该收的盟约。
    // 先全摘：退出某条盟约的情况在这里不是逐条列举的，全摘 + 重收等价且不会漏。
    // 退出三条盟约但在 act3 里另有归属的（风丸 → 不屈）：换盟约 + 换特质 + 对齐阶。
    for (const [gid, spec] of Object.entries(ACT3_VMA_REBOND_GARRISONS)) {
      if (act.garrisonDataDict[gid]) continue;
      act.garrisonDataDict[gid] = { ...spec, garrisonDesc: spec.desc, blackboard: spec.blackboard.map((e) => ({ ...e })) };
      added.push(gid);
    }
    for (const [charId, spec] of Object.entries(ACT3_VMA_REBOND)) {
      spec.chessId.forEach((chessId, i) => {
        const row = act.charChessDataDict[chessId];
        if (!row) { warn('act3 vma rebond ' + charId + ': chess ' + chessId + ' missing'); return; }
        row.bondIds = [...spec.bondIds];
        row.garrisonIds = [i === 0 ? spec.garrisonIds[0] : spec.eliteGarrisonIds[0]];
        touched.set(chessId, [...spec.bondIds]);
        const shop = act.charShopChessDatas[chessId];
        if (shop && shop.chessLevel !== spec.tier) {
          shop.chessLevel = spec.tier;
          added.push(chessId + ':tier');
        }
      });
    }
    const mine = new Set(touched.keys());
    for (const bid of Object.keys(act.bondInfoDict)) {
      const x = act.bondInfoDict[bid];
      if (!Array.isArray(x.chessIdList)) continue;
      x.chessIdList = x.chessIdList.filter((id) => !mine.has(id));
    }
    for (const [chessId, bondIds] of touched) {
      for (const bondId of bondIds) {
        const x = act.bondInfoDict[bondId];
        if (!x) { warn('act3 align ' + chessId + ': bond ' + bondId + ' missing'); continue; }
        x.chessIdList = x.chessIdList || [];
        if (!x.chessIdList.includes(chessId)) x.chessIdList.push(chessId);
      }
    }
  }

  // ---- 6d-2. 业主 2026-11-14：23 名已在卡池的干员按 act3 换**盟约归属 + 特质**（ACT3_OPERATOR_ALIGN）。
  // 与 6d/6e 同一写法，只是覆盖表更大、而且**每人可能有多条特质**（远牙 2 / 薇薇安娜 2 / 佩佩 2 / 苏芳 3）。
  // 两侧一起改：chess 行的 bondIds ↔ 每条盟约的 chessIdList（退出旧盟约、进入新盟约都要动），
  // 只改一头会踩 data.test.js 的「每条 chess 的 bonds 都能在 members 里找到」与「每个成员都在盟约名单里」。
  {
    const touched = new Map();   // chessId -> 新的 bondIds（等下面统一写进盟约名单）
    for (const [charId, spec] of Object.entries(ACT3_OPERATOR_ALIGN)) {
      const normal = act.charChessDataDict[spec.chessId[0]];
      const elite = act.charChessDataDict[spec.chessId[1]];
      if (!normal) { warn('act3 align ' + charId + ': chess ' + spec.chessId[0] + ' missing'); continue; }
      normal.bondIds = [...spec.bondIds];
      normal.garrisonIds = [...spec.garrisonIds];
      if (elite) {
        elite.bondIds = [...spec.bondIds];
        elite.garrisonIds = [...spec.eliteGarrisonIds];
      }
      const shop = act.charShopChessDatas[spec.chessId[0]];
      if (shop && Array.isArray(spec.bondIds)) shop.isHidden = shop.isHidden || false;
      for (const id of spec.chessId) touched.set(id, spec.bondIds);
      added.push(charId + ':align');
    }
    // 盟约名单：这 23 人的 _a/_b 先**从每一条盟约里全部摘掉**，再按新的 bondIds 收进该收的盟约。
    // 之所以先全摘：安柏/流星那批「退出某条盟约」的情况在这里不是逐条列举的，全摘 + 重收等价且不会漏。
    const mine = new Set(touched.keys());
    for (const bid of Object.keys(act.bondInfoDict)) {
      const x = act.bondInfoDict[bid];
      if (!Array.isArray(x.chessIdList)) continue;
      x.chessIdList = x.chessIdList.filter((id) => !mine.has(id));
    }
    for (const [chessId, bondIds] of touched) {
      for (const bondId of bondIds) {
        const x = act.bondInfoDict[bondId];
        if (!x) { warn('act3 align ' + chessId + ': bond ' + bondId + ' missing'); continue; }
        x.chessIdList = x.chessIdList || [];
        if (!x.chessIdList.includes(chessId)) x.chessIdList.push(chessId);
      }
    }
  }

  // ---- 6d-2. 业主 2026-11-14：已在卡池的干员按 act3 换**盟约归属 + 特质**（ACT3_OPERATOR_ALIGN）。
  // 与 6d/6e 同一写法，只是覆盖表更大、而且**每人可能有多条特质**（远牙 2 / 薇薇安娜 2 / 佩佩 2 / 伺夜 2 / 逻各斯 3）。
  // 两侧一起改：chess 行的 bondIds ↔ 每条盟约的 chessIdList（退出旧盟约、进入新盟约都要动），
  // 只改一头会踩 data.test.js 的「每条 chess 的 bonds 都能在 members 里找到」与「每个成员都在盟约名单里」。
  {
    const touched = new Map();   // chessId -> 新的 bondIds（等下面统一写进盟约名单）
    for (const [charId, spec] of Object.entries(ACT3_OPERATOR_ALIGN)) {
      const normal = act.charChessDataDict[spec.chessId[0]];
      const elite = act.charChessDataDict[spec.chessId[1]];
      if (!normal) { warn('act3 align ' + charId + ': chess ' + spec.chessId[0] + ' missing'); continue; }
      normal.bondIds = [...spec.bondIds];
      normal.garrisonIds = [...spec.garrisonIds];
      if (elite) {
        elite.bondIds = [...spec.bondIds];
        elite.garrisonIds = [...spec.eliteGarrisonIds];
      }
      for (const id of spec.chessId) touched.set(id, spec.bondIds);
      added.push(charId + ':align');
    }
    // 盟约名单：这些人先**从每一条盟约里全部摘掉**，再按新的 bondIds 收进该收的盟约。
    // 先全摘：退出某条盟约的情况在这里不是逐条列举的，全摘 + 重收等价且不会漏。
    const mine = new Set(touched.keys());
    for (const bid of Object.keys(act.bondInfoDict)) {
      const x = act.bondInfoDict[bid];
      if (!Array.isArray(x.chessIdList)) continue;
      x.chessIdList = x.chessIdList.filter((id) => !mine.has(id));
    }
    for (const [chessId, bondIds] of touched) {
      for (const bondId of bondIds) {
        const x = act.bondInfoDict[bondId];
        if (!x) { warn('act3 align ' + chessId + ': bond ' + bondId + ' missing'); continue; }
        x.chessIdList = x.chessIdList || [];
        if (!x.chessIdList.includes(chessId)) x.chessIdList.push(chessId);
      }
    }
  }

  // ---- 6d. 共享成员的特质按 act3 补齐（ACT3_SHARED_GARRISONS / ACT3_SHARED_TRAIT_OF）：
  // 旧那条挂在已退出盟约上的（折桠的坚守 69）换掉，每人恰好一条。
  for (const [gid, spec] of Object.entries(ACT3_ACT3_GARRISONS)) {
    if (act.garrisonDataDict[gid]) continue;
    act.garrisonDataDict[gid] = { ...spec, garrisonDesc: spec.desc, blackboard: spec.blackboard.map((e) => ({ ...e })) };
    added.push(gid);
  }
  for (const [gid, spec] of Object.entries(ACT3_SHARED_GARRISONS)) {
    if (act.garrisonDataDict[gid]) continue;
    act.garrisonDataDict[gid] = { ...spec, garrisonDesc: spec.desc, blackboard: spec.blackboard.map((e) => ({ ...e })) };
    added.push(gid);
  }
  for (const [charId, spec] of Object.entries(ACT3_SHARED_TRAIT_OF)) {
    spec.chessId.forEach((chessId, i) => {
      const row = act.charChessDataDict[chessId];
      if (!row) { warn('act3 shared trait ' + charId + ': chess ' + chessId + ' missing'); return; }
      row.garrisonIds = [spec.garrisonId[i]];
    });
  }
  // 6e. 共享成员的 act3 特质（业主 2026-11-12）：地灵 25 → 341、奶羊 140 → 342，各一条。
  for (const [chessId, gid] of Object.entries(ACT3_ACT3_TRAIT_OF)) {
    const row = act.charChessDataDict[chessId];
    if (!row) { warn('act3 trait swap: chess ' + chessId + ' missing'); continue; }
    row.garrisonIds = [gid];
  }

  // ---- 6b. 阶位对齐官方 act3（ACT3_TIER_OVERRIDES）：只动 chessLevel，不改 id / 不动 price（价格按阶查表）。
  for (const [baseId, , to] of ACT3_TIER_OVERRIDES) {
    for (const id of [baseId, baseId.replace(/_a$/, '_b')]) {
      const shop = act.charShopChessDatas[id];
      if (shop) shop.chessLevel = to;
      const row = act.charChessDataDict[id];
      if (row) row.chessLevel = to;
    }
  }

  // ---- 6c. 放开官方藏起来的共享干员棋子（照 custom-ops 的 UNHIDDEN_VISIBLE）：两处一起放开，
  // view / 可见性由 charShopChessDatas + charChessDataDict 两处决定（见 custom-ops.mjs 那一段的注释）。
  for (const base of ACT3_UNHIDDEN_VISIBLE) {
    for (const id of [base, base.replace(/_a$/, '_b')]) {
      const shop = act.charShopChessDatas[id];
      if (shop) shop.isHidden = false;
      const row = act.charChessDataDict[id];
      if (row) row.isHidden = false;
    }
  }

  // ---- 7. 次要盟约：新棋子挂的官方盟约也要把他们收进 chessIdList（普通 + 精锐都列，与官方一致）。
  for (const [bondId, baseIds] of Object.entries(ACT3_EXTRA_BOND_MEMBERS)) {
    const bond = act.bondInfoDict[bondId];
    if (!bond) { warn('act3 extra bond ' + bondId + ' missing from bondInfoDict'); continue; }
    bond.chessIdList = bond.chessIdList || [];
    for (const base of baseIds) {
      for (const id of [base, base.replace(/_a$/, '_b')]) {
        if (!bond.chessIdList.includes(id)) bond.chessIdList.push(id);
      }
    }
  }

  // ---- 8. 【莱塔尼亚】盟约召唤物：官方 act3 的两条特殊敌人（见 ACT3_BOND_ENEMIES 的注释）。
  // 三处一起写：敌人数据库（属性/天赋/技能/文本）、图鉴、随机敌人属性（be 系数）。
  if (ctx.enemyDb && typeof ctx.enemyDb.set === 'function') {
    for (const [key, spec] of Object.entries(ACT3_BOND_ENEMIES)) {
      if (ctx.enemyDb.has(key)) continue;
      ctx.enemyDb.set(key, [{ level: 0, enemyData: bondEnemyData(key, spec) }]);
      added.push(key);
    }
  } else {
    warn('act3 bond enemies: ctx.enemyDb is not a Map — skipped');
  }
  if (ctx.handbook && ctx.handbook.enemyData) {
    for (const [key, spec] of Object.entries(ACT3_BOND_ENEMIES)) {
      if (!ctx.handbook.enemyData[key]) ctx.handbook.enemyData[key] = bondEnemyHandbook(key, spec);
    }
  }
  if (ac) {
    ac.randomEnemyAttributeDict = ac.randomEnemyAttributeDict || {};
    for (const key of ACT3_BOND_ENEMY_KEYS) {
      if (!ac.randomEnemyAttributeDict[key]) {
        ac.randomEnemyAttributeDict[key] = {
          enemyKey: key, level: 0, extraEnemyIdentifier: 0, extraEnemyKeyList: null,
          isFlyEnemy: false, enemyBattleEffectivenessFactor: 0.5,
        };
      }
    }
  }

  // ---- 8b. 官方 act3 的【伊比利亚】（ACT3_IBERIA）：三处一起写，覆盖自制版（custom-ops 那边已由
  // ACT3_OWNS_IBERIA 关掉，不同时写同一个 id）。
  {
    const b = ACT3_IBERIA;
    const existing = act.bondInfoDict[b.bondId];
    const bond = existing || {};
    Object.assign(bond, {
      bondId: b.bondId, name: b.name, desc: b.desc, iconId: 'icon_' + b.bondId,
      activeCount: b.activeCount, activeCondition: 'BOARD', activeConditionTemplate: 'count_threshold_upward',
      activeParamList: [String(b.activeCount)], effectId: b.effectId, activeType: 'BATTLE',
      identifier: b.identifier, weight: b.weight, isActiveInDeck: false, maxInactiveBondCount: -1,
      descParamBaseList: [...b.descParamBaseList], descParamPerStackList: [...b.descParamPerStackList],
      noStack: false, chessIdList: Array.isArray(bond.chessIdList) ? bond.chessIdList : [],
    });
    act.bondInfoDict[b.bondId] = bond;
    act.effectInfoDataDict[b.effectId] = {
      effectId: b.effectId, effectType: 'BOND', effectCounterType: 'NONE', continuedRound: -1,
      effectName: b.name, effectDesc: b.effectDesc, effectDecoIconId: null, enemyPrice: 0,
      showTag: null, displayInHUD: false,
    };
    act.effectBuffInfoDataDict[b.effectId] = [{
      key: 'env_gbuff_new',
      blackboard: [
        { key: 'key', value: 0, valueStr: b.bbKey },
        ...Object.entries(b.bb).map(([k, v]) => ({ key: k, value: v, valueStr: null })),
      ],
      countType: 'NONE',
    }];
    if (ac && ac.bondInfoDict) {
      ac.bondInfoDict[b.bondId] = {
        bondId: b.bondId, bondType: 'SEASON', powerIdList: [...b.powerIdList], name: b.name,
        icon: 'icon_' + b.bondId, isPower: true, bondOrder: b.bondOrder, isHiddenCharList: false,
      };
    }
    // 特质：官方 garrisonIds（新造 320…341 段）
    for (const [gid, spec] of Object.entries(ACT3_IBERIA_GARRISONS)) {
      if (act.garrisonDataDict[gid]) continue;
      act.garrisonDataDict[gid] = { ...spec, garrisonDesc: spec.desc, blackboard: spec.blackboard.map((e) => ({ ...e })) };
      added.push(gid);
    }
    // 成员：chess 行的 bondIds + 特质，以及**每一条盟约**的 chessIdList 两侧一起改。
    const memberIds = new Set(ACT3_IBERIA_MEMBERS.flatMap((m) => m.chessId));
    for (const bid of Object.keys(act.bondInfoDict)) {
      const x = act.bondInfoDict[bid];
      if (Array.isArray(x.chessIdList)) x.chessIdList = x.chessIdList.filter((id) => !memberIds.has(id));
    }
    for (const m of ACT3_IBERIA_MEMBERS) {
      const bonds = [b.bondId, ...m.secondary];
      m.chessId.forEach((chessId, i) => {
        const row = act.charChessDataDict[chessId];
        if (!row) { warn('act3 iberia ' + m.charId + ': chess ' + chessId + ' missing'); return; }
        row.bondIds = [...bonds];
        const g = m.garrisons[i];
        row.garrisonIds = Array.isArray(g) ? [...g] : [g];
      });
      for (const bid of bonds) {
        const x = act.bondInfoDict[bid];
        if (!x) { warn('act3 iberia ' + m.charId + ': bond ' + bid + ' missing'); continue; }
        x.chessIdList = x.chessIdList || [];
        for (const chessId of m.chessId) if (!x.chessIdList.includes(chessId)) x.chessIdList.push(chessId);
      }
    }
  }

  // ---- 8c. 官方 act3 的【卡西米尔】（ACT3_KAZIMIERZ）：与 8b 同一套写法（三处一起写 + 成员两侧一起改）。
  {
    const b = ACT3_KAZIMIERZ;
    const bond = act.bondInfoDict[b.bondId] || {};
    Object.assign(bond, {
      bondId: b.bondId, name: b.name, desc: b.desc, iconId: 'icon_' + b.bondId,
      activeCount: b.activeCount, activeCondition: 'BOARD', activeConditionTemplate: 'count_threshold_upward',
      activeParamList: [String(b.activeCount)], effectId: b.effectId, activeType: 'BATTLE',
      identifier: b.identifier, weight: b.weight, isActiveInDeck: false, maxInactiveBondCount: -1,
      descParamBaseList: [...b.descParamBaseList], descParamPerStackList: [...b.descParamPerStackList],
      noStack: false, chessIdList: Array.isArray(bond.chessIdList) ? bond.chessIdList : [],
    });
    act.bondInfoDict[b.bondId] = bond;
    act.effectInfoDataDict[b.effectId] = {
      effectId: b.effectId, effectType: 'BOND', effectCounterType: 'NONE', continuedRound: -1,
      effectName: b.name, effectDesc: b.effectDesc, effectDecoIconId: null, enemyPrice: 0,
      showTag: null, displayInHUD: false,
    };
    act.effectBuffInfoDataDict[b.effectId] = [{
      key: 'env_gbuff_new',
      blackboard: [
        { key: 'key', value: 0, valueStr: b.bbKey },
        ...Object.entries(b.bb).map(([k, v]) => ({ key: k, value: v, valueStr: null })),
      ],
      countType: 'NONE',
    }];
    if (ac && ac.bondInfoDict) {
      ac.bondInfoDict[b.bondId] = {
        bondId: b.bondId, bondType: 'SEASON', powerIdList: [...b.powerIdList], name: b.name,
        icon: 'icon_' + b.bondId, isPower: b.isCore, bondOrder: b.bondOrder, isHiddenCharList: false,
      };
    }
    // 成员：新名单两侧一起改。先摘旧的（退出的两名 + 任何不在 act3 名单上的），再按 act3 名单重建。
    const kept = new Set(ACT3_KAZIMIERZ_MEMBERS.flatMap((m) => m.chessId));
    const dropped = new Set(ACT3_KAZIMIERZ_DROPPED.flatMap((m) => m.chessId));
    for (const bid of Object.keys(act.bondInfoDict)) {
      const x = act.bondInfoDict[bid];
      if (!Array.isArray(x.chessIdList)) continue;
      // 只对**退出卡西米尔**的两名动手：他们其它盟约（流星 soloShip / 灰毫 steadShip）的归属保留，
      // 所以这里是「从 kazimierzShip 的名单里删」而不是「从所有盟约里删」。
      if (bid === b.bondId) x.chessIdList = x.chessIdList.filter((id) => !dropped.has(id) && kept.has(id));
    }
    for (const m of ACT3_KAZIMIERZ_DROPPED) {
      for (const chessId of m.chessId) {
        const row = act.charChessDataDict[chessId];
        if (!row) { warn('act3 kazimierz dropped ' + m.charId + ': chess ' + chessId + ' missing'); continue; }
        row.bondIds = (Array.isArray(row.bondIds) ? row.bondIds : []).filter((x) => x !== b.bondId);
      }
    }
    for (const m of ACT3_KAZIMIERZ_MEMBERS) {
      for (const chessId of m.chessId) {
        const row = act.charChessDataDict[chessId];
        if (!row) { warn('act3 kazimierz ' + m.charId + ': chess ' + chessId + ' missing'); continue; }
        row.bondIds = Array.isArray(row.bondIds) ? row.bondIds : [];
        if (!row.bondIds.includes(b.bondId)) row.bondIds.push(b.bondId);
      }
    }
    // 名单顺序照官方（r3 bonds.json 的 members 顺序），普通 + 精锐都列。
    bond.chessIdList = ACT3_KAZIMIERZ_MEMBERS.flatMap((m) => m.chessId);
  }


  // ---- 8d. 业主 2026-11-15：官方 act3 的【远见】/【奇迹】/【奥术】（ACT3_VMA_BONDS）。
  // 与 8b【伊比利亚】/ 8c【卡西米尔】同一套写法：三处一起写（bondInfoDict + effectInfoDataDict +
  // effectBuffInfoDataDict）+ 成员两侧一起改（chess 行 bondIds 与每条盟约的 chessIdList）。
  // 这三条在 act2 数据里**已经存在**（是 23 条常规盟约之一），所以是覆盖写不是新建。
  {
    const VMA_IDS = Object.keys(ACT3_VMA_BONDS);
    // -- 三处一起写：本体 / 文本 / 黑板
    for (const bondId of VMA_IDS) {
      const b = ACT3_VMA_BONDS[bondId];
      const bond = act.bondInfoDict[bondId] || {};
      Object.assign(bond, {
        bondId, name: b.name, desc: b.desc, iconId: 'icon_' + bondId,
        // activeCondition 直接取官方（远见 / 奇迹 = BOARD_AND_DECK，奥术 = BOARD）
        activeCount: b.activeCount, activeCondition: b.activeCondition,
        activeConditionTemplate: 'count_threshold_upward',
        activeParamList: [String(b.activeCount)], effectId: b.effectId, activeType: b.activeType,
        identifier: b.identifier, weight: b.weight, isActiveInDeck: false, maxInactiveBondCount: -1,
        descParamBaseList: [...b.descParamBaseList], descParamPerStackList: [...b.descParamPerStackList],
        noStack: false, chessIdList: Array.isArray(bond.chessIdList) ? bond.chessIdList : [],
      });
      act.bondInfoDict[bondId] = bond;
      act.effectInfoDataDict[b.effectId] = {
        effectId: b.effectId, effectType: 'BOND', effectCounterType: 'NONE', continuedRound: -1,
        effectName: b.name, effectDesc: b.effectDesc, effectDecoIconId: null, enemyPrice: 0,
        showTag: null, displayInHUD: false,
      };
      // buffs 逐条照官方原序（奥术两条都叫 env_gbuff_new，靠 bbStr.key 区分；奇迹的两条是
      // bond_refresh_shop_next_free + bond_layer_shop_same_tier —— 后者是本轮新增的 layerMilestone 键）。
      act.effectBuffInfoDataDict[b.effectId] = b.buffs.map((x) => ({
        key: x.key,
        blackboard: [
          ...Object.entries(x.bbStr).map(([k, v]) => ({ key: k, value: 0, valueStr: v })),
          ...Object.entries(x.bb).map(([k, v]) => ({ key: k, value: v, valueStr: null })),
        ],
        countType: 'NONE',
      }));
      if (ac && ac.bondInfoDict) {
        ac.bondInfoDict[bondId] = {
          bondId, bondType: b.bondType, powerIdList: [], name: b.name,
          icon: 'icon_' + bondId, isPower: b.isCore, bondOrder: b.bondOrder, isHiddenCharList: false,
        };
      }
      added.push(bondId + ':vma');
    }

    // -- 成员两侧一起改。先算出「被本表动过的 chessId」全集，从**每一条**盟约的名单里摘掉，
    //    再按各自新的 bondIds 收回去（与 6d-2 ACT3_OPERATOR_ALIGN 的写法一致：出一头进一头都不会漏）。
    const touched = new Map();   // chessId -> 新的 bondIds
    for (const [charId, spec] of Object.entries(ACT3_VMA_ALIGN)) {
      let found = false;
      for (const chessId of spec.chessId) {
        const row = act.charChessDataDict[chessId];
        if (!row) { warn('act3 vma ' + charId + ': chess ' + chessId + ' missing'); continue; }
        found = true;
        row.bondIds = [...spec.bondIds];
        touched.set(chessId, [...spec.bondIds]);
      }
      if (!found) warn('act3 vma ' + charId + ': no chess row');
    }
    // 退出三条盟约的人：只摘这三条的归属，其它盟约保留。
    for (const spec of ACT3_VMA_DROPPED) {
      for (const chessId of spec.chessId) {
        const row = act.charChessDataDict[chessId];
        if (!row) { warn('act3 vma dropped ' + spec.charId + ': chess ' + chessId + ' missing'); continue; }
        const next = (Array.isArray(row.bondIds) ? row.bondIds : []).filter((x) => !spec.strip.includes(x));
        row.bondIds = next;
        touched.set(chessId, next);
      }
    }
    const mine = new Set(touched.keys());
    for (const bid of Object.keys(act.bondInfoDict)) {
      const x = act.bondInfoDict[bid];
      if (!Array.isArray(x.chessIdList)) continue;
      x.chessIdList = x.chessIdList.filter((id) => !mine.has(id));
    }
    for (const [chessId, bondIds] of touched) {
      for (const bondId of bondIds) {
        const x = act.bondInfoDict[bondId];
        if (!x) { warn('act3 vma ' + chessId + ': bond ' + bondId + ' missing'); continue; }
        x.chessIdList = x.chessIdList || [];
        if (!x.chessIdList.includes(chessId)) x.chessIdList.push(chessId);
      }
    }
    // -- 三条盟约的名单顺序照契约（ACT3_VMA_MEMBERS 的顺序），普通 + 精锐都列。
    //    ⚠ 这里在 8d（退役摘人）之前跑：退役的两位（赫默 / 风丸）与调香师随后由 8d 从**所有**名单里摘掉。
    for (const bondId of VMA_IDS) {
      act.bondInfoDict[bondId].chessIdList = ACT3_VMA_MEMBERS[bondId].flatMap((m) => [...m.chessId]);
    }
  }

  // ---- 8f. 退出 act3 的 5 张 act2 棋子（ACT3_RETIRED_CHESS）：隐藏 + 从所有盟约名单里摘掉。
  // 两处 isHidden 一起写（charShopChessDatas 决定 visible，charChessDataDict 也带上，与 ACT3_UNHIDDEN_VISIBLE
  // 的反向写法对称）；bondIds 清空，配合下面的「所有盟约 chessIdList 摘人」两侧一致。
  {
    const retired = new Set();
    for (const base of ACT3_RETIRED_CHESS) {
      for (const id of [base, base.replace(/_a$/, '_b')]) {
        retired.add(id);
        const shop = act.charShopChessDatas[id];
        if (shop) shop.isHidden = true;
        const row = act.charChessDataDict[id];
        if (!row) { if (!shop) warn('act3 retired ' + id + ': no chess row'); continue; }
        row.isHidden = true;
        row.bondIds = [];
      }
    }
    for (const bid of Object.keys(act.bondInfoDict)) {
      const x = act.bondInfoDict[bid];
      if (!Array.isArray(x.chessIdList)) continue;
      x.chessIdList = x.chessIdList.filter((id) => !retired.has(id));
    }
    // 被隐藏的棋子如果还挂着 traits 以外的东西（商店行），保持行本身不动 —— 只是不进池（见模块头）。
  }

  // ---- 8c. 官方 act3 的【卡西米尔】（ACT3_KAZIMIERZ）：与 8b 同一套写法（三处一起写 + 成员两侧一起改）。
  {
    const b = ACT3_KAZIMIERZ;
    const bond = act.bondInfoDict[b.bondId] || {};
    Object.assign(bond, {
      bondId: b.bondId, name: b.name, desc: b.desc, iconId: 'icon_' + b.bondId,
      activeCount: b.activeCount, activeCondition: 'BOARD', activeConditionTemplate: 'count_threshold_upward',
      activeParamList: [String(b.activeCount)], effectId: b.effectId, activeType: 'BATTLE',
      identifier: b.identifier, weight: b.weight, isActiveInDeck: false, maxInactiveBondCount: -1,
      descParamBaseList: [...b.descParamBaseList], descParamPerStackList: [...b.descParamPerStackList],
      noStack: false, chessIdList: Array.isArray(bond.chessIdList) ? bond.chessIdList : [],
    });
    act.bondInfoDict[b.bondId] = bond;
    act.effectInfoDataDict[b.effectId] = {
      effectId: b.effectId, effectType: 'BOND', effectCounterType: 'NONE', continuedRound: -1,
      effectName: b.name, effectDesc: b.effectDesc, effectDecoIconId: null, enemyPrice: 0,
      showTag: null, displayInHUD: false,
    };
    act.effectBuffInfoDataDict[b.effectId] = [{
      key: 'env_gbuff_new',
      blackboard: [
        { key: 'key', value: 0, valueStr: b.bbKey },
        ...Object.entries(b.bb).map(([k, v]) => ({ key: k, value: v, valueStr: null })),
      ],
      countType: 'NONE',
    }];
    if (ac && ac.bondInfoDict) {
      ac.bondInfoDict[b.bondId] = {
        bondId: b.bondId, bondType: 'SEASON', powerIdList: [...b.powerIdList], name: b.name,
        icon: 'icon_' + b.bondId, isPower: b.isCore, bondOrder: b.bondOrder, isHiddenCharList: false,
      };
    }
    // 成员：新名单两侧一起改。先摘旧的（退出的两名 + 任何不在 act3 名单上的），再按 act3 名单重建。
    const kept = new Set(ACT3_KAZIMIERZ_MEMBERS.flatMap((m) => m.chessId));
    const dropped = new Set(ACT3_KAZIMIERZ_DROPPED.flatMap((m) => m.chessId));
    for (const bid of Object.keys(act.bondInfoDict)) {
      const x = act.bondInfoDict[bid];
      if (!Array.isArray(x.chessIdList)) continue;
      // 只对**退出卡西米尔**的两名动手：他们其它盟约（流星 soloShip / 灰毫 steadShip）的归属保留，
      // 所以这里是「从 kazimierzShip 的名单里删」而不是「从所有盟约里删」。
      if (bid === b.bondId) x.chessIdList = x.chessIdList.filter((id) => !dropped.has(id) && kept.has(id));
    }
    for (const m of ACT3_KAZIMIERZ_DROPPED) {
      for (const chessId of m.chessId) {
        const row = act.charChessDataDict[chessId];
        if (!row) { warn('act3 kazimierz dropped ' + m.charId + ': chess ' + chessId + ' missing'); continue; }
        row.bondIds = (Array.isArray(row.bondIds) ? row.bondIds : []).filter((x) => x !== b.bondId);
      }
    }
    for (const m of ACT3_KAZIMIERZ_MEMBERS) {
      for (const chessId of m.chessId) {
        const row = act.charChessDataDict[chessId];
        if (!row) { warn('act3 kazimierz ' + m.charId + ': chess ' + chessId + ' missing'); continue; }
        row.bondIds = Array.isArray(row.bondIds) ? row.bondIds : [];
        if (!row.bondIds.includes(b.bondId)) row.bondIds.push(b.bondId);
      }
    }
    // 名单顺序照官方（r3 bonds.json 的 members 顺序），普通 + 精锐都列。
    bond.chessIdList = ACT3_KAZIMIERZ_MEMBERS.flatMap((m) => m.chessId);
  }

  // ---- 8d. 退出 act3 的 5 张 act2 棋子（ACT3_RETIRED_CHESS）：隐藏 + 从所有盟约名单里摘掉。
  // 两处 isHidden 一起写（charShopChessDatas 决定 visible，charChessDataDict 也带上，与 ACT3_UNHIDDEN_VISIBLE
  // 的反向写法对称）；bondIds 清空，配合下面的「所有盟约 chessIdList 摘人」两侧一致。
  {
    const retired = new Set();
    for (const base of ACT3_RETIRED_CHESS) {
      for (const id of [base, base.replace(/_a$/, '_b')]) {
        retired.add(id);
        const shop = act.charShopChessDatas[id];
        if (shop) shop.isHidden = true;
        const row = act.charChessDataDict[id];
        if (!row) { if (!shop) warn('act3 retired ' + id + ': no chess row'); continue; }
        row.isHidden = true;
        row.bondIds = [];
      }
    }
    for (const bid of Object.keys(act.bondInfoDict)) {
      const x = act.bondInfoDict[bid];
      if (!Array.isArray(x.chessIdList)) continue;
      x.chessIdList = x.chessIdList.filter((id) => !retired.has(id));
    }
    // 被隐藏的棋子如果还挂着 traits 以外的东西（商店行），保持行本身不动 —— 只是不进池（见模块头）。
  }

  // ---- 9. 盟约权重覆盖（act3 口径）：独行 weight 10 → 0（不参与「本局禁用盟约」抽签）。
  for (const [bondId, w] of Object.entries(ACT3_BOND_WEIGHTS)) {
    const bond = act.bondInfoDict[bondId];
    if (!bond) { warn('act3 bond weight ' + bondId + ' missing from bondInfoDict'); continue; }
    if (bond.weight !== w) { bond.weight = w; added.push(bondId + ':weight'); }
  }

  // ---- 10. 【远见】【奇迹】【奥术】换 act3（tools/act3-vma.mjs）。放在最后，好让它看到上面所有已建好的行。
  added.push(...applyAct3Vma(ctx));

  // ---- 11. 业主 2026-11-16 的四项内容指定（tools/act3-yg.mjs）。
  // 必须在 10 之后：这一步要在「已对齐 act3 的成员表」之上再改名册（谢拉格整张换、维多利亚增删）。
  added.push(...applyAct3Yg(ctx));

  // ---- 12. 业主 2026-11-17 的十项内容指定（tools/act3-yg2.mjs）。
  // 必须在 11 之后：它要在上一批的最终成员表之上再删除 / 补盟约 / 对齐阶与特质（史尔特尔、魔王…）。
  added.push(...applyAct3Yg2(ctx));

  return added;
}

/** 业主 2026-11-17 那批里「整卡下线」的可见张数 —— 单一来源在 tools/act3-yg2.mjs（这里只做再导出）。 */
export { YG2_RETIRE_VISIBLE } from './act3-yg2.mjs';

/** 业主 2026-11-17 新造的棋子行 —— 单一来源在 tools/act3-yg2.mjs（这里只做再导出）。 */
export { YG2_NEW_CHESS } from './act3-yg2.mjs';
