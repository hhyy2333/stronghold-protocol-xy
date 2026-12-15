#!/usr/bin/env node
// tools/act3-vma.mjs — 【远见】visiShip /【奇迹】miraShip /【奥术】arcaneShip 三条盟约的 **act3（规程 V3_1）**版本。
//
// 业主 2026-11-15：「远见奇迹奥术盟约改成 act3 的」「按 act3 删除调香师、增加云迹」。
//
// 为什么单独一份：tools/act3-bonds.mjs 已 5000+ 行、承担乌萨斯/莱塔尼亚/聚合/卡西米尔/叙拉古/伊比利亚六轮注入。
// 这一轮的三条盟约 + 7 张新棋子 + 名单重排再塞进去会到 6000 行。所以按「一个主题一个模块」拆开，由
// applyAct3Bonds 末尾调用 applyAct3Vma(ctx)（与 tools/act3-items.mjs、tools/act3-bands.mjs 同一条通道）。
//
// 数据来源（逐字取自官方解包，一个字节不改）：
//   * 卫戍协议规程_完整解包/…/data/autochess/V3_1/bondInfoDict.json     盟约本体 / desc / chessIdList
//   * …/V3_1/effectInfoDataDict.json                                    effectDesc（含 {0}/{1} 占位符）
//   * …/V3_1/effectBuffInfoDataDict.json                                每条 buff 的 blackboard（bb / bbStr）
//   * …/V3_1/charShopChessDatas.json + charChessDataDict.json           7 名新干员的棋子行与特质归属
//   * …/V3_1/garrisonDataDict.json                                      这 7 人 + 风丸的特质原文
//
// ⚠ 号段（与 ACT3_NEW_CHESS / ACT3_KAZIMIERZ_CHESS 同一条理由）：官方 act3 给这 7 人的 chessId 在本作
//   **都已被别人占用**（2_17 = 折桠 / 2_19 = 锡人 / 2_09 = 休谟斯 / 3_17 = 流星 / 3_18 = 忍冬 / 1_09 = 跃跃），
//   照抄会把「渡桥」写成「折桠」。所以另开 chess_char_<tier>_8x 段（1_85 / 2_84 / 2_85 / 2_86 / 3_82 / 3_83 / 5_85），
//   identifier 接在本作上限 349 之后从 350 起。特质同理新造 garrison_398…411（7 对）+ garrison_412（风丸），
//   官方原文照抄、只改自引用 garrison_key（同号在本作是别家的效果，例如 garrison_124 是「【卡西米尔】+5 层」）。
//
// ⚠ 五处一起写才不会静默失效（见 act3-bonds.mjs 里 ACT3_IBERIA 的注释）：bondInfoDict（本体 + 计数方式）
//   · effectInfoDataDict（effectDesc）· effectBuffInfoDataDict（bb / bbStr）· chess 侧 bondIds
//   · 每条盟约的 chessIdList（成员表由它派生）。

import { ACT3_RETIRED_CHESS } from './act3-bonds.mjs';

/** 三条盟约的 id（与官方 act3 逐字一致；data/bonds.json 的键、图标名都用它）。 */
export const VMA_BOND_IDS = Object.freeze(['visiShip', 'miraShip', 'arcaneShip']);


// ==============================================================================================================
// 1. 三条盟约的本体（bondInfoDict 字段 + effectDesc + 每条 buff 的 bb/bbStr）
// ==============================================================================================================
export const VMA_BONDS = Object.freeze({
  "visiShip": {
    "name": "远见",
    "identifier": 16,
    "countMode": "BOARD_AND_DECK",
    "activeType": "ALL",
    "isCore": false,
    "bondType": "REGULAR",
    "activeCount": 2,
    "thresholds": [
      2
    ],
    "weight": 10,
    "bondOrder": 2,
    "desc": "<每叠加10层>获得一次2资金\n<首次达到80层>所有【远见】干员购买价格永久-1资金\n<首次达到150层>所有【远见】干员购买价格额外永久-1资金\n（整备区的【远见】干员也可用于激活盟约）",
    "descRaw": "<每叠加<@autochess.dgreen>10</>层>获得一次<@ba.vup>2</>资金\n<首次达到<@autochess.dgreen>80</>层>所有【远见】干员购买价格<@ba.vup>永久-1</>资金\n<首次达到<@autochess.dgreen>150</>层>所有【远见】干员购买价格<@ba.vup>额外永久-1</>资金\n<@autochess.gray>（整备区的【远见】干员也可用于激活盟约）</>",
    "effectId": "bondeffect_visi",
    "effectDesc": "<每叠加10层>获得一次2资金\n<首次到达80层>所有【远见】干员购买价格永久-1资金\n<首次到达150层>所有【远见】干员购买价格额外永久-1资金\n整备区的【远见】干员也可用于激活盟约",
    "effectDescRaw": "<每叠加<@ba.vup>10</>层>获得一次<@ba.vup>2</>资金\n<首次到达<@ba.vup>80</>层>所有【远见】干员购买价格永久-1资金\n<首次到达<@ba.vup>150</>层>所有【远见】干员购买价格额外永久-1资金\n整备区的【远见】干员也可用于激活盟约",
    "baseParams": [],
    "perStackParams": [],
    "bb": {
      "layer": 10,
      "count": 2,
      "layer1": 80,
      "discount": 1,
      "layer2": 150
    },
    "bbStr": {
      "bond": "visiShip"
    },
    "buffs": [
      {
        "key": "bond_layer_gain_coin",
        "bb": {
          "layer": 10,
          "count": 2
        },
        "bbStr": {}
      },
      {
        "key": "bond_multi_layer_char_goods_price_bond_discount",
        "bb": {
          "layer1": 80,
          "discount": 1,
          "layer2": 150
        },
        "bbStr": {
          "bond": "visiShip"
        }
      }
    ],
    "members": [
      "chess_char_2_84_a",
      "chess_char_3_21_a",
      "chess_char_3_81_a",
      "chess_char_4_11_a",
      "chess_char_5_21_a",
      "chess_char_5_22_a",
      "chess_char_5_82_a",
      "chess_char_6_20_a",
      "chess_char_6_81_a"
    ],
    "milestones": [
      {
        "layer": 10,
        "mode": "every",
        "effect": "bond_layer_gain_coin"
      },
      {
        "layer": 80,
        "mode": "first",
        "effect": "bond_multi_layer_char_goods_price_bond_discount"
      },
      {
        "layer": 150,
        "mode": "first",
        "effect": "bond_multi_layer_char_goods_price_bond_discount"
      }
    ]
  },
  "miraShip": {
    "name": "奇迹",
    "identifier": 17,
    "countMode": "BOARD_AND_DECK",
    "activeType": "ALL",
    "isCore": false,
    "bondType": "REGULAR",
    "activeCount": 2,
    "thresholds": [
      2
    ],
    "weight": 10,
    "bondOrder": 2,
    "desc": "刷新调度中心时，有概率使下次刷新不消耗资金（受层数影响）\n<首次达到100层>调度中心刷新时至少出现一名等同于当前调度中心等级的干员\n（整备区的【奇迹】干员也可用于激活盟约）",
    "descRaw": "刷新调度中心时，有概率使下次刷新<@ba.vup>不消耗资金</><@autochess.gray>（受层数影响）</>\n<首次达到<@autochess.dgreen>100</>层>调度中心刷新时至少出现一名等同于当前调度中心等级的干员\n<@autochess.gray>（整备区的【奇迹】干员也可用于激活盟约）</>",
    "effectId": "bondeffect_mira",
    "effectDesc": "刷新调度中心时，有{0:0%}（受层数影响）概率使下次刷新不消耗资金\n<首次到达100层>调度中心刷新时至少出现一名等同于当前调度中心等级的干员\n整备区的【奇迹】干员也可用于激活盟约",
    "effectDescRaw": "刷新调度中心时，有<@ba.vup>{0:0%}</><@ba.acrem>（受层数影响）</>概率使下次刷新不消耗资金\n<首次到达<@ba.vup>100</>层>调度中心刷新时至少出现一名等同于当前调度中心等级的干员\n整备区的【奇迹】干员也可用于激活盟约",
    "baseParams": [
      "baseprob"
    ],
    "perStackParams": [
      "prob"
    ],
    "bb": {
      "probk": 0.3,
      "prob": 0.003,
      "baseprob": 0.18,
      "layer": 100
    },
    "bbStr": {},
    "buffs": [
      {
        "key": "bond_refresh_shop_next_free",
        "bb": {
          "probk": 0.3,
          "prob": 0.003,
          "baseprob": 0.18
        },
        "bbStr": {}
      },
      {
        "key": "bond_layer_shop_same_tier",
        "bb": {
          "layer": 100
        },
        "bbStr": {}
      }
    ],
    "members": [
      "chess_char_2_72_a",
      "chess_char_2_81_a",
      "chess_char_2_85_a",
      "chess_char_3_20_a",
      "chess_char_3_82_a",
      "chess_char_5_20_a",
      "chess_char_5_70_a",
      "chess_char_5_85_a",
      "chess_char_6_07_a",
      "chess_char_6_80_a"
    ],
    "milestones": [
      {
        "layer": 100,
        "mode": "first",
        "effect": "bond_layer_shop_same_tier"
      }
    ]
  },
  "arcaneShip": {
    "name": "奥术",
    "identifier": 26,
    "countMode": "BOARD",
    "activeType": "BATTLE",
    "isCore": false,
    "bondType": "REGULAR",
    "activeCount": 2,
    "thresholds": [
      2,
      3
    ],
    "weight": 10,
    "bondOrder": 2,
    "desc": "【奥术】干员造成伤害时，额外附加一次一定攻击力的法术伤害（受层数影响）\n<在场3名不同【奥术】干员>场上所有敌人每次受到伤害时法术抗性降低（上限受层数影响）；【奥术】干员攻击范围内敌人的隐匿效果失效",
    "descRaw": "【奥术】干员造成伤害时，额外附加一次一定攻击力的<@ba.vup>法术伤害</><@autochess.gray>（受层数影响）</>\n<在场<@autochess.dgreen>3</>名不同【奥术】干员>场上所有敌人每次受到伤害时<@ba.vup>法术抗性降低</><@autochess.gray>（上限受层数影响）</>；【奥术】干员攻击范围内敌人的隐匿效果<@ba.vup>失效</>",
    "effectId": "bondeffect_arcane",
    "effectDesc": "【奥术】干员造成伤害时额外附加一次{0:0%}（受层数影响）攻击力的法术伤害\n<在场3名不同【奥术】干员>场上所有敌人每次受到伤害时法术抗性-1（至多{1:0}）（受层数影响）；【奥术】干员攻击范围内的敌人隐匿效果失效",
    "effectDescRaw": "【奥术】干员造成伤害时额外附加一次<@ba.vup>{0:0%}</><@ba.acrem>（受层数影响）</>攻击力的法术伤害\n<在场<@ba.vup>3</>名不同【奥术】干员>场上所有敌人每次受到伤害时法术抗性-1（至多<@ba.vup>{1:0}</>）<@ba.acrem>（受层数影响）</>；【奥术】干员攻击范围内的敌人<$ba.invisible>隐匿</>效果失效",
    "baseParams": [
      "atk_base",
      "magic_res_max_base"
    ],
    "perStackParams": [
      "atk_per_stack",
      "magic_res_max_per_stack"
    ],
    "bb": {
      "atk_per_stack": 0.004,
      "atk_base": 0.2,
      "power_bond_char_cnt": 3,
      "magic_res_max_per_stack": -0.05,
      "magic_res_max_base": -30,
      "magic_res_add": -1,
      "magic_res_max_min": -100
    },
    "bbStr": {
      "key": "act3autochess_bond_eff_arcane"
    },
    "buffs": [
      {
        "key": "env_gbuff_new",
        "bb": {
          "atk_per_stack": 0.004,
          "atk_base": 0.2,
          "power_bond_char_cnt": 3
        },
        "bbStr": {
          "key": "act3autochess_bond_eff_arcane"
        }
      },
      {
        "key": "env_gbuff_new",
        "bb": {
          "power_bond_char_cnt": 3,
          "magic_res_max_per_stack": -0.05,
          "magic_res_max_base": -30,
          "magic_res_add": -1,
          "magic_res_max_min": -100
        },
        "bbStr": {
          "key": "act3autochess_bond_eff_arcane_power[enemy]"
        }
      }
    ],
    "members": [
      "chess_char_1_85_a",
      "chess_char_2_86_a",
      "chess_char_3_83_a",
      "chess_char_4_71_a",
      "chess_char_4_73_a",
      "chess_char_4_81_a",
      "chess_char_5_12_a",
      "chess_char_5_61_a",
      "chess_char_5_72_a",
      "chess_char_6_02_a",
      "chess_char_6_05_a",
      "chess_char_6_16_a",
      "chess_char_6_70_a",
      "chess_char_6_81_a"
    ],
    "milestones": []
  }
});

// ==============================================================================================================
// 2. 已在卡池的 25 名成员：每人完整的 act3 bondIds（两侧一起写，见 applyAct3Vma 的注释）
// ==============================================================================================================
export const VMA_ALIGN = Object.freeze({
  "char_4147_mitm": {
    "chessId": [
      "chess_char_2_84_a",
      "chess_char_2_84_b"
    ],
    "bondIds": [
      "visiShip"
    ]
  },
  "char_332_archet": {
    "chessId": [
      "chess_char_3_21_a",
      "chess_char_3_21_b"
    ],
    "bondIds": [
      "preciShip",
      "visiShip",
      "lateranoShip"
    ]
  },
  "char_1036_fang2": {
    "chessId": [
      "chess_char_3_81_a",
      "chess_char_3_81_b"
    ],
    "bondIds": [
      "kazimierzShip",
      "visiShip"
    ]
  },
  "char_4162_cathy": {
    "chessId": [
      "chess_char_4_11_a",
      "chess_char_4_11_b"
    ],
    "bondIds": [
      "victoriaShip",
      "visiShip"
    ]
  },
  "char_341_sntlla": {
    "chessId": [
      "chess_char_5_21_a",
      "chess_char_5_21_b"
    ],
    "bondIds": [
      "visiShip"
    ]
  },
  "char_4146_nymph": {
    "chessId": [
      "chess_char_5_22_a",
      "chess_char_5_22_b"
    ],
    "bondIds": [
      "swiftShip",
      "visiShip"
    ]
  },
  "char_2025_shu": {
    "chessId": [
      "chess_char_5_82_a",
      "chess_char_5_82_b"
    ],
    "bondIds": [
      "yanShip",
      "visiShip"
    ]
  },
  "char_1016_agoat2": {
    "chessId": [
      "chess_char_6_20_a",
      "chess_char_6_20_b"
    ],
    "bondIds": [
      "deputShip",
      "lethaniaShip",
      "docShip",
      "visiShip"
    ]
  },
  "char_4133_logos": {
    "chessId": [
      "chess_char_6_81_a",
      "chess_char_6_81_b"
    ],
    "bondIds": [
      "arcaneShip",
      "visiShip"
    ]
  },
  "char_4031_liesel": {
    "chessId": [
      "chess_char_2_72_a",
      "chess_char_2_72_b"
    ],
    "bondIds": [
      "lethaniaShip",
      "siracusaShip",
      "miraShip"
    ]
  },
  "char_4165_ctrail": {
    "chessId": [
      "chess_char_2_81_a",
      "chess_char_2_81_b"
    ],
    "bondIds": [
      "skillfulShip",
      "miraShip"
    ]
  },
  "char_274_astesi": {
    "chessId": [
      "chess_char_2_85_a",
      "chess_char_2_85_b"
    ],
    "bondIds": [
      "miraShip"
    ]
  },
  "char_4013_kjera": {
    "chessId": [
      "chess_char_3_20_a",
      "chess_char_3_20_b"
    ],
    "bondIds": [
      "kjeragShip",
      "miraShip"
    ]
  },
  "char_4203_kichi": {
    "chessId": [
      "chess_char_3_82_a",
      "chess_char_3_82_b"
    ],
    "bondIds": [
      "miraShip"
    ]
  },
  "char_291_aglina": {
    "chessId": [
      "chess_char_5_20_a",
      "chess_char_5_20_b"
    ],
    "bondIds": [
      "siracusaShip",
      "miraShip"
    ]
  },
  "char_1051_headb2": {
    "chessId": [
      "chess_char_5_70_a",
      "chess_char_5_70_b"
    ],
    "bondIds": [
      "ursusShip",
      "miraShip"
    ]
  },
  "char_002_amiya": {
    "chessId": [
      "chess_char_5_85_a",
      "chess_char_5_85_b"
    ],
    "bondIds": [
      "miraShip"
    ]
  },
  "char_1019_siege2": {
    "chessId": [
      "chess_char_6_07_a",
      "chess_char_6_07_b"
    ],
    "bondIds": [
      "victoriaShip",
      "miraShip"
    ]
  },
  "char_4202_haruka": {
    "chessId": [
      "chess_char_6_80_a",
      "chess_char_6_80_b"
    ],
    "bondIds": [
      "docShip",
      "miraShip"
    ]
  },
  "char_328_cammou": {
    "chessId": [
      "chess_char_1_85_a",
      "chess_char_1_85_b"
    ],
    "bondIds": [
      "arcaneShip"
    ]
  },
  "char_4198_christ": {
    "chessId": [
      "chess_char_2_86_a",
      "chess_char_2_86_b"
    ],
    "bondIds": [
      "victoriaShip",
      "arcaneShip"
    ]
  },
  "char_355_ethan": {
    "chessId": [
      "chess_char_3_83_a",
      "chess_char_3_83_b"
    ],
    "bondIds": [
      "arcaneShip",
      "raidShip"
    ]
  },
  "char_4226_veen": {
    "chessId": [
      "chess_char_4_71_a",
      "chess_char_4_71_b"
    ],
    "bondIds": [
      "ursusShip",
      "arcaneShip"
    ]
  },
  "char_180_amgoat": {
    "chessId": [
      "chess_char_4_73_a",
      "chess_char_4_73_b"
    ],
    "bondIds": [
      "lethaniaShip",
      "arcaneShip"
    ]
  },
  "char_4027_heyak": {
    "chessId": [
      "chess_char_4_81_a",
      "chess_char_4_81_b"
    ],
    "bondIds": [
      "arcaneShip",
      "preciShip"
    ]
  },
  "char_2015_dusk": {
    "chessId": [
      "chess_char_5_12_a",
      "chess_char_5_12_b"
    ],
    "bondIds": [
      "yanShip",
      "arcaneShip"
    ]
  },
  "char_293_thorns": {
    "chessId": [
      "chess_char_5_61_a",
      "chess_char_5_61_b"
    ],
    "bondIds": [
      "iberiaShip",
      "arcaneShip"
    ]
  },
  "char_4098_vvana": {
    "chessId": [
      "chess_char_5_72_a",
      "chess_char_5_72_b"
    ],
    "bondIds": [
      "lethaniaShip",
      "kazimierzShip",
      "arcaneShip"
    ]
  },
  "char_1046_sbell2": {
    "chessId": [
      "chess_char_6_02_a",
      "chess_char_6_02_b"
    ],
    "bondIds": [
      "kjeragShip",
      "arcaneShip"
    ]
  },
  "char_472_pasngr": {
    "chessId": [
      "chess_char_6_05_a",
      "chess_char_6_05_b"
    ],
    "bondIds": [
      "sargonShip",
      "arcaneShip"
    ]
  },
  "char_1047_halo2": {
    "chessId": [
      "chess_char_6_16_a",
      "chess_char_6_16_b"
    ],
    "bondIds": [
      "arcaneShip"
    ]
  },
  "char_4247_oxi": {
    "chessId": [
      "chess_char_6_70_a",
      "chess_char_6_70_b"
    ],
    "bondIds": [
      "ursusShip",
      "arcaneShip",
      "emptyShip"
    ]
  }
});

// ==============================================================================================================
// 3. 7 名 act3 新干员的棋子行（官方 V3_1 行原值，号段 chess_char_<tier>_8x）
// ==============================================================================================================
export const VMA_NEW_CHESS = Object.freeze({
  "chess_char_1_85_a": {
    "charId": "char_328_cammou",
    "name": "卡达",
    "tier": 1,
    "identifier": 360,
    "bonds": [
      "arcaneShip"
    ],
    "garrisonIds": [
      "garrison_403_a"
    ],
    "shopSortId": 9,
    "module": {
      "id": "uniequip_002_cammou",
      "name": "大菲林脱敏实验",
      "type": "FUN-Y",
      "level": 0,
      "active": false
    },
    "skills": [
      {
        "index": 0,
        "skillId": "skcom_atk_up[2]",
        "name": "攻击力强化·β型",
        "isDefault": false
      },
      {
        "index": 1,
        "skillId": "skchr_cammou_2",
        "name": "同步索敌攻击",
        "isDefault": true
      }
    ]
  },
  "chess_char_1_85_b": {
    "tier": 1,
    "identifier": 361,
    "bonds": [
      "arcaneShip"
    ],
    "garrisonIds": [
      "garrison_403_b"
    ]
  },
  "chess_char_2_84_a": {
    "charId": "char_4147_mitm",
    "name": "渡桥",
    "tier": 2,
    "identifier": 350,
    "bonds": [
      "visiShip"
    ],
    "garrisonIds": [
      "garrison_398_a"
    ],
    "shopSortId": 17,
    "module": {
      "id": "uniequip_002_mitm",
      "name": "内敛锋芒",
      "type": "TAC-Y",
      "level": 0,
      "active": false
    },
    "skills": [
      {
        "index": 0,
        "skillId": "skchr_mitm_1",
        "name": "遥控解体",
        "isDefault": false
      },
      {
        "index": 1,
        "skillId": "skchr_mitm_2",
        "name": "承压功率",
        "isDefault": true
      }
    ]
  },
  "chess_char_2_84_b": {
    "tier": 2,
    "identifier": 351,
    "bonds": [
      "visiShip"
    ],
    "garrisonIds": [
      "garrison_398_b"
    ]
  },
  "chess_char_2_85_a": {
    "charId": "char_274_astesi",
    "name": "星极",
    "tier": 2,
    "identifier": 352,
    "bonds": [
      "miraShip"
    ],
    "garrisonIds": [
      "garrison_399_a"
    ],
    "shopSortId": 19,
    "module": {
      "id": "uniequip_002_astesi",
      "name": "未卜星图",
      "type": "AFT-Y",
      "level": 0,
      "active": false
    },
    "skills": [
      {
        "index": 0,
        "skillId": "skchr_astesi_1",
        "name": "星座守护",
        "isDefault": false
      },
      {
        "index": 1,
        "skillId": "skchr_astesi_2",
        "name": "星辉剑",
        "isDefault": true
      }
    ]
  },
  "chess_char_2_85_b": {
    "tier": 2,
    "identifier": 353,
    "bonds": [
      "miraShip"
    ],
    "garrisonIds": [
      "garrison_399_b"
    ]
  },
  "chess_char_2_86_a": {
    "charId": "char_4198_christ",
    "name": "Miss.Christine",
    "tier": 2,
    "identifier": 354,
    "bonds": [
      "victoriaShip",
      "arcaneShip"
    ],
    "garrisonIds": [
      "garrison_400_a"
    ],
    "shopSortId": 9,
    "module": {
      "id": "uniequip_002_christ",
      "name": "“黑色”贩卖机",
      "type": "PRI-X",
      "level": 0,
      "active": false
    },
    "skills": [
      {
        "index": 0,
        "skillId": "skchr_christ_1",
        "name": "自由用餐礼仪",
        "isDefault": false
      },
      {
        "index": 1,
        "skillId": "skchr_christ_2",
        "name": "狂饮之宴",
        "isDefault": true
      }
    ]
  },
  "chess_char_2_86_b": {
    "tier": 2,
    "identifier": 355,
    "bonds": [
      "victoriaShip",
      "arcaneShip"
    ],
    "garrisonIds": [
      "garrison_400_b"
    ]
  },
  "chess_char_3_82_a": {
    "charId": "char_4203_kichi",
    "name": "吉星",
    "tier": 3,
    "identifier": 356,
    "bonds": [
      "miraShip"
    ],
    "garrisonIds": [
      "garrison_401_a"
    ],
    "shopSortId": 17,
    "module": {
      "id": "uniequip_002_kichi",
      "name": "可疑的宣传页",
      "type": "RPR-X",
      "level": 0,
      "active": false
    },
    "skills": [
      {
        "index": 0,
        "skillId": "skchr_kichi_1",
        "name": "欢迎您来！",
        "isDefault": false
      },
      {
        "index": 1,
        "skillId": "skchr_kichi_2",
        "name": "吉星高照！",
        "isDefault": true
      }
    ]
  },
  "chess_char_3_82_b": {
    "tier": 3,
    "identifier": 357,
    "bonds": [
      "miraShip"
    ],
    "garrisonIds": [
      "garrison_401_b"
    ]
  },
  "chess_char_3_83_a": {
    "charId": "char_355_ethan",
    "name": "伊桑",
    "tier": 3,
    "identifier": 358,
    "bonds": [
      "arcaneShip",
      "raidShip"
    ],
    "garrisonIds": [
      "garrison_402_a"
    ],
    "shopSortId": 18,
    "module": {
      "id": "uniequip_002_ethan",
      "name": "超级喷漆套装",
      "type": "AMB-X",
      "level": 0,
      "active": false
    },
    "skills": [
      {
        "index": 0,
        "skillId": "skchr_ethan_1",
        "name": "花式回旋",
        "isDefault": false
      },
      {
        "index": 1,
        "skillId": "skchr_ethan_2",
        "name": "十字悬挂",
        "isDefault": true
      }
    ]
  },
  "chess_char_3_83_b": {
    "tier": 3,
    "identifier": 359,
    "bonds": [
      "arcaneShip",
      "raidShip"
    ],
    "garrisonIds": [
      "garrison_402_b"
    ]
  },
  "chess_char_5_85_a": {
    "charId": "char_002_amiya",
    "name": "阿米娅",
    "tier": 5,
    "identifier": 362,
    "bonds": [
      "miraShip"
    ],
    "garrisonIds": [
      "garrison_404_a"
    ],
    "shopSortId": 26,
    "module": {
      "id": "uniequip_002_amiya",
      "name": "DWDB-221E",
      "type": "CCR-Y",
      "level": 0,
      "active": false
    },
    "skills": [
      {
        "index": 0,
        "skillId": "skcom_magic_rage[3]",
        "name": "战术咏唱·γ型",
        "isDefault": false
      },
      {
        "index": 1,
        "skillId": "skchr_amiya_2",
        "name": "精神爆发",
        "isDefault": true
      },
      {
        "index": 2,
        "skillId": "skchr_amiya_3",
        "name": "奇美拉",
        "isDefault": false
      }
    ]
  },
  "chess_char_5_85_b": {
    "tier": 5,
    "identifier": 363,
    "bonds": [
      "miraShip"
    ],
    "garrisonIds": [
      "garrison_404_b"
    ]
  }
});

// ==============================================================================================================
// 4. 这些人的特质（V3_1/garrisonDataDict.json 原文照抄，只改自引用 garrison_key）
// ==============================================================================================================
export const VMA_GARRISONS = Object.freeze({
  "garrison_398_a": {
    "srcId": "garrison_138_a",
    "desc": "<休整期结束时>使自身及身前一格干员已激活的盟约层数<@ba.vup>+2</>",
    "eventType": "SERVER_PREP_FIN",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_BOND_POSITION",
    "battleRuneKey": null,
    "charLevel": 0,
    "blackboard": [
      {
        "key": "dir",
        "value": 0,
        "valueStr": "front"
      },
      {
        "key": "count",
        "value": 2,
        "valueStr": null
      },
      {
        "key": "conditionkey",
        "value": 0,
        "valueStr": "character_target_inboard"
      }
    ]
  },
  "garrison_398_b": {
    "srcId": "garrison_138_b",
    "desc": "<休整期结束时>使自身及身前一格干员已激活的盟约层数<@ba.vup>+4</>",
    "eventType": "SERVER_PREP_FIN",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_BOND_POSITION",
    "battleRuneKey": null,
    "charLevel": 0,
    "blackboard": [
      {
        "key": "dir",
        "value": 0,
        "valueStr": "front"
      },
      {
        "key": "count",
        "value": 4,
        "valueStr": null
      },
      {
        "key": "conditionkey",
        "value": 0,
        "valueStr": "character_target_inboard"
      }
    ]
  },
  "garrison_399_a": {
    "srcId": "garrison_103_a",
    "desc": "只需两名本干员即可合成精锐",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "作战能力",
    "eventTypeIcon": "icon_battle",
    "effectType": "NONE",
    "battleRuneKey": "无",
    "charLevel": 0,
    "blackboard": [
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_103_a"
      }
    ]
  },
  "garrison_399_b": {
    "srcId": "garrison_103_b",
    "desc": "只需两名本干员即可合成精锐",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "作战能力",
    "eventTypeIcon": "icon_battle",
    "effectType": "NONE",
    "battleRuneKey": "无",
    "charLevel": 0,
    "blackboard": [
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_103_b"
      }
    ]
  },
  "garrison_400_a": {
    "srcId": "garrison_82_a",
    "desc": "<休整期结束时>使已激活的【维多利亚】【奥术】层数<@ba.vup>+3</>",
    "eventType": "SERVER_PREP_FIN",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_BOND",
    "battleRuneKey": null,
    "charLevel": 0,
    "blackboard": [
      {
        "key": "bond",
        "value": 0,
        "valueStr": "victoriaShip,arcaneShip"
      },
      {
        "key": "count",
        "value": 3,
        "valueStr": null
      },
      {
        "key": "conditionkey",
        "value": 0,
        "valueStr": "character_target_inboard"
      }
    ]
  },
  "garrison_400_b": {
    "srcId": "garrison_82_b",
    "desc": "<休整期结束时>使已激活的【维多利亚】【奥术】层数<@ba.vup>+6</>",
    "eventType": "SERVER_PREP_FIN",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_BOND",
    "battleRuneKey": null,
    "charLevel": 0,
    "blackboard": [
      {
        "key": "bond",
        "value": 0,
        "valueStr": "victoriaShip,arcaneShip"
      },
      {
        "key": "count",
        "value": 6,
        "valueStr": null
      },
      {
        "key": "conditionkey",
        "value": 0,
        "valueStr": "character_target_inboard"
      }
    ]
  },
  "garrison_401_a": {
    "srcId": "garrison_98_a",
    "desc": "<售出时>进行一次<@ba.vup>I阶</>干员的免费特殊招募\n本干员合成为精锐状态后，上述特殊招募变为<@ba.vup>V阶</>干员",
    "eventType": "SERVER_CHESS_SOLD",
    "eventTypeDesc": "整备能力",
    "eventTypeIcon": "icon_gold",
    "effectType": "SERVER_SELL_CHESS_GAIN_SPECIAL_GOODS",
    "battleRuneKey": null,
    "charLevel": 0,
    "blackboard": [
      {
        "key": "pool1",
        "value": 0,
        "valueStr": "pool_chess_shop_1_reward"
      },
      {
        "key": "pool2",
        "value": 0,
        "valueStr": "pool_chess_shop_1_reward"
      },
      {
        "key": "pool3",
        "value": 0,
        "valueStr": "pool_chess_shop_1_reward"
      },
      {
        "key": "pool4",
        "value": 0,
        "valueStr": "pool_chess_shop_1_reward"
      },
      {
        "key": "pool5",
        "value": 0,
        "valueStr": "pool_chess_shop_1_reward"
      },
      {
        "key": "pool6",
        "value": 0,
        "valueStr": "pool_chess_shop_1_reward"
      },
      {
        "key": "max_pool",
        "value": 0,
        "valueStr": "pool_chess_shop_1_reward"
      }
    ]
  },
  "garrison_401_b": {
    "srcId": "garrison_98_b",
    "desc": "<售出时>进行一次<@ba.vup>V阶</>干员的免费特殊招募",
    "eventType": "SERVER_CHESS_SOLD",
    "eventTypeDesc": "整备能力",
    "eventTypeIcon": "icon_gold",
    "effectType": "SERVER_SELL_CHESS_GAIN_SPECIAL_GOODS",
    "battleRuneKey": null,
    "charLevel": 0,
    "blackboard": [
      {
        "key": "pool1",
        "value": 0,
        "valueStr": "pool_chess_shop_5_reward"
      },
      {
        "key": "pool2",
        "value": 0,
        "valueStr": "pool_chess_shop_5_reward"
      },
      {
        "key": "pool3",
        "value": 0,
        "valueStr": "pool_chess_shop_5_reward"
      },
      {
        "key": "pool4",
        "value": 0,
        "valueStr": "pool_chess_shop_5_reward"
      },
      {
        "key": "pool5",
        "value": 0,
        "valueStr": "pool_chess_shop_5_reward"
      },
      {
        "key": "pool6",
        "value": 0,
        "valueStr": "pool_chess_shop_5_reward"
      },
      {
        "key": "max_pool",
        "value": 0,
        "valueStr": "pool_chess_shop_5_reward"
      }
    ]
  },
  "garrison_402_a": {
    "srcId": "garrison_200_a",
    "desc": "<售出时>随机获得一名当前人数最多盟约的干员（不高于当前调度中心等级；无法获得自身）",
    "eventType": "SERVER_CHESS_SOLD",
    "eventTypeDesc": "整备能力",
    "eventTypeIcon": "icon_gold",
    "effectType": "SERVER_MOST_BOND",
    "battleRuneKey": null,
    "charLevel": 0,
    "blackboard": []
  },
  "garrison_402_b": {
    "srcId": "garrison_200_b",
    "desc": "<售出时>随机获得一名当前人数最多盟约的干员（不高于当前调度中心等级；无法获得自身）",
    "eventType": "SERVER_CHESS_SOLD",
    "eventTypeDesc": "整备能力",
    "eventTypeIcon": "icon_gold",
    "effectType": "SERVER_MOST_BOND",
    "battleRuneKey": null,
    "charLevel": 0,
    "blackboard": []
  },
  "garrison_403_a": {
    "srcId": "garrison_108_a",
    "desc": "<休整期结束时>使已激活的【奥术】层数<@ba.vup>+1</>",
    "eventType": "SERVER_PREP_FIN",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_BOND",
    "battleRuneKey": null,
    "charLevel": 0,
    "blackboard": [
      {
        "key": "bond",
        "value": 0,
        "valueStr": "arcaneShip"
      },
      {
        "key": "count",
        "value": 1,
        "valueStr": null
      },
      {
        "key": "conditionkey",
        "value": 0,
        "valueStr": "character_target_inboard"
      }
    ]
  },
  "garrison_403_b": {
    "srcId": "garrison_108_b",
    "desc": "<休整期结束时>使已激活的【奥术】层数<@ba.vup>+2</>",
    "eventType": "SERVER_PREP_FIN",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_BOND",
    "battleRuneKey": null,
    "charLevel": 0,
    "blackboard": [
      {
        "key": "bond",
        "value": 0,
        "valueStr": "arcaneShip"
      },
      {
        "key": "count",
        "value": 2,
        "valueStr": null
      },
      {
        "key": "conditionkey",
        "value": 0,
        "valueStr": "character_target_inboard"
      }
    ]
  },
  "garrison_404_a": {
    "srcId": "garrison_114_a",
    "desc": "<战斗中>身前一格干员提升盟约层数时，每次提升的层数额外<@ba.vup>+1</>（不受叠层上限影响）",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "ADD_BOND",
    "battleRuneKey": "give_garrison_to_front",
    "charLevel": 0,
    "blackboard": [
      {
        "key": "give_garrison_id",
        "value": 0,
        "valueStr": "garrison_235_a"
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_114_a"
      }
    ]
  },
  "garrison_404_b": {
    "srcId": "garrison_114_b",
    "desc": "<战斗中>身前一格干员提升盟约层数时，每次提升的层数额外<@ba.vup>+2</>（不受叠层上限影响）",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "ADD_BOND",
    "battleRuneKey": "give_garrison_to_front",
    "charLevel": 0,
    "blackboard": [
      {
        "key": "give_garrison_id",
        "value": 0,
        "valueStr": "garrison_235_b"
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_114_b"
      }
    ]
  },
  "garrison_412_a": {
    "srcId": "garrison_124_a",
    "desc": "<战斗中>自身被击倒或与傀儡发生替换时使已激活的【不屈】层数<@ba.vup>+2</>（每回合至多叠加10层）",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "ADD_BOND",
    "battleRuneKey": "env_gbuff_new_with_verify",
    "charLevel": 0,
    "blackboard": [
      {
        "key": "key",
        "value": 0,
        "valueStr": "act1autochess_gar_event_selfdead"
      },
      {
        "key": "garrison_event_key",
        "value": 0,
        "valueStr": "gar_event_selfdead"
      },
      {
        "key": "garrison_type",
        "value": 0,
        "valueStr": "garrison_add_bond"
      },
      {
        "key": "bond_type",
        "value": 0,
        "valueStr": "bond_by_id"
      },
      {
        "key": "bond_id",
        "value": 0,
        "valueStr": "indomShip"
      },
      {
        "key": "bond_add_type",
        "value": 0,
        "valueStr": "by_count"
      },
      {
        "key": "bond_add_count",
        "value": 2,
        "valueStr": null
      },
      {
        "key": "max_add_count_per_battle",
        "value": 10,
        "valueStr": null
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_124_a"
      }
    ]
  },
  "garrison_412_b": {
    "srcId": "garrison_124_b",
    "desc": "<战斗中>自身被击倒或与傀儡发生替换时使已激活的【不屈】层数<@ba.vup>+4</>（每回合至多叠加20层）",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "ADD_BOND",
    "battleRuneKey": "env_gbuff_new_with_verify",
    "charLevel": 0,
    "blackboard": [
      {
        "key": "key",
        "value": 0,
        "valueStr": "act1autochess_gar_event_selfdead"
      },
      {
        "key": "garrison_event_key",
        "value": 0,
        "valueStr": "gar_event_selfdead"
      },
      {
        "key": "garrison_type",
        "value": 0,
        "valueStr": "garrison_add_bond"
      },
      {
        "key": "bond_type",
        "value": 0,
        "valueStr": "bond_by_id"
      },
      {
        "key": "bond_id",
        "value": 0,
        "valueStr": "indomShip"
      },
      {
        "key": "bond_add_type",
        "value": 0,
        "valueStr": "by_count"
      },
      {
        "key": "bond_add_count",
        "value": 4,
        "valueStr": null
      },
      {
        "key": "max_add_count_per_battle",
        "value": 20,
        "valueStr": null
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_124_b"
      }
    ]
  }
});
// =====================================================================================================================
// 5. 落地：applyAct3Vma(ctx) —— 由 applyAct3Bonds 的末尾调用（act3-bonds.mjs），就地修改 loadContext() 的 ctx
// =====================================================================================================================

/**
 * 退役名单：本模块要**额外**下线的 act2 棋子（调香师 / 赫默）。
 *
 * 为什么写在两份里：act3-bonds.mjs 的 ACT3_RETIRED_CHESS 是「退役」的唯一真相（build-data 的可见数校验按它的
 * 长度算），但那份文件 5000+ 行，本轮改动只在它那一条数组里加两行 + 在 applyAct3Bonds 末尾加一句
 * `applyAct3Vma(ctx)`。这两位的隐藏与摘人由那边的 8f 段统一处理，这里只做登记与幂等校验。
 */
export const VMA_RETIRED = Object.freeze(['chess_char_2_14_a', 'chess_char_2_02_a']);

/**
 * 把三条盟约、25 名在池成员、7 张新棋子、16 条特质合并进 build-data 的 ctx（就地）。幂等：第二次调用返回空数组。
 *
 * 五处一起写（少任何一处都是静默失效）：
 *   1) bondInfoDict          —— 盟约本体（identifier / activeCondition / activeParamList / descParam*）
 *   2) effectInfoDataDict    —— effectDesc（{0}/{1} 占位符换成本段的 bb 键）
 *   3) effectBuffInfoDataDict —— 每条 buff 的 blackboard（bbStr 走 valueStr、bb 走 value）
 *   4) chess 侧 bondIds      —— 每人的完整 act3 归属（VMA_ALIGN / VMA_NEW_CHESS / 风丸的换盟约）
 *   5) 每条盟约的 chessIdList —— 成员表由它派生（build-data 的 members），两侧必须同向
 *
 * 退出这三条的人（诗怀雅 / 初雪 / 伊内丝 / 风笛 / 圣约送葬人 / 能天使 / 华法琳 / 洛洛 / 协律 / 海霓 / 莫斯提马 /
 * 史尔特尔）只摘这三条的归属，其它盟约保留；摘完一条不剩的两位（调香师 / 赫默）由 act3-bonds.mjs 的
 * ACT3_RETIRED_CHESS 统一隐藏。
 *
 * @param {{ act: any, ac: any, charTable: any, enemyDb?: Map<string, any>, handbook?: any, warn?: (m: string) => void }} ctx
 * @returns {string[]} 这次真正加进去的 id
 */
export function applyAct3Vma(ctx) {
  const added = [];
  const act = ctx && ctx.act;
  const ac = ctx && ctx.ac;
  if (!act) throw new Error('applyAct3Vma: needs ctx.act');
  const warn = ctx.warn || (() => {});
  for (const k of ['charChessDataDict', 'charShopChessDatas', 'chessNormalIdLookupDict', 'bondInfoDict', 'garrisonDataDict', 'effectInfoDataDict', 'effectBuffInfoDataDict']) {
    act[k] = act[k] || {};
  }

  /** 官方 activeCondition → 本作的 activeConditionTemplate / activeParamList。 */
  const activeTemplate = (b) => 'count_threshold_upward';

  // ---- 1. 三条盟约的本体 ----------------------------------------------------------------
  for (const bondId of VMA_BOND_IDS) {
    const b = VMA_BONDS[bondId];
    const bond = act.bondInfoDict[bondId] || {};
    const next = {
      ...bond,
      bondId,
      // ⚠ name / desc 只在有名值时才覆盖：VMA_BONDS 是数据驱动的常量表，漏一个字段就会把盟约原名抹成 undefined
      // （2026-11-15 实测：三条盟约的 name 全空，商店与详情卡上只剩图标）。
      ...(b.name ? { name: b.name } : {}),
      ...((b.descRaw || b.desc) ? { desc: b.descRaw || b.desc } : {}),
      iconId: 'icon_' + bondId,
      activeCount: b.activeCount, activeCondition: b.countMode,
      activeConditionTemplate: activeTemplate(b), activeParamList: [String(b.activeCount)],
      effectId: b.effectId, activeType: b.activeType,
      identifier: b.identifier, weight: b.weight, bondOrder: b.bondOrder,
      isActiveInDeck: false, maxInactiveBondCount: -1,
      descParamBaseList: [...(b.baseParams || [])], descParamPerStackList: [...(b.perStackParams || [])],
      noStack: false,
      chessIdList: Array.isArray(bond.chessIdList) ? bond.chessIdList : [],
    };
    const changed = JSON.stringify({ ...bond, chessIdList: null }) !== JSON.stringify({ ...next, chessIdList: null });
    act.bondInfoDict[bondId] = next;
    if (changed) added.push(bondId + ':vma');

    // effectDesc 与官方原文一致；{0}/{1} 由 descParamBaseList/PerStackList 指到 bb 键
    act.effectInfoDataDict[b.effectId] = {
      ...(act.effectInfoDataDict[b.effectId] || {}),
      effectId: b.effectId, effectType: 'BOND', effectCounterType: 'NONE', continuedRound: -1,
      ...(b.name ? { effectName: b.name } : {}),
      ...((b.effectDescRaw || b.effectDesc) ? { effectDesc: b.effectDescRaw || b.effectDesc } : {}),
      effectDecoIconId: null,
      enemyPrice: 0, showTag: null, displayInHUD: false,
    };

    // buffs 逐条照官方原序（奥术两条都叫 env_gbuff_new，靠 bbStr.key 区分；奇迹的两条是
    // bond_refresh_shop_next_free + bond_layer_shop_same_tier —— 后者是本轮新增的 layerMilestone 键）
    act.effectBuffInfoDataDict[b.effectId] = (b.buffs || []).map((x) => ({
      key: x.key,
      blackboard: [
        ...Object.entries(x.bbStr || {}).map(([k, v]) => ({ key: k, value: 0, valueStr: v })),
        ...Object.entries(x.bb || {}).map(([k, v]) => ({ key: k, value: v, valueStr: null })),
      ],
      countType: 'NONE',
    }));

    if (ac && ac.bondInfoDict) {
      ac.bondInfoDict[bondId] = {
        ...(ac.bondInfoDict[bondId] || {}),
        bondId, bondType: b.bondType, powerIdList: [], ...(b.name ? { name: b.name } : {}), icon: 'icon_' + bondId,
        isPower: b.isCore, bondOrder: b.bondOrder, isHiddenCharList: false,
      };
    }
  }

  // ---- 2. 特质：官方原文照抄，自引用换成本行 id ------------------------------------------
  for (const [gid, spec] of Object.entries(VMA_GARRISONS)) {
    if (act.garrisonDataDict[gid]) continue;
    act.garrisonDataDict[gid] = {
      eventType: spec.eventType,
      eventTypeDesc: spec.eventTypeDesc,
      eventTypeIcon: spec.eventTypeIcon,
      effectType: spec.effectType,
      battleRuneKey: spec.battleRuneKey === '无' ? null : spec.battleRuneKey,
      charLevel: spec.charLevel || 0,
      garrisonDesc: spec.desc,
      blackboard: spec.blackboard.map((e) => ({
        key: e.key,
        value: e.value,
        valueStr: typeof e.valueStr === 'string' ? e.valueStr.replace(/garrison_\d+_[ab]$/, gid) : e.valueStr,
      })),
    };
    added.push(gid);
  }

  // ---- 3. 7 名 act3 新干员的棋子行（普通 + 精锐成对写） -----------------------------------
  for (const [chessId, spec] of Object.entries(VMA_NEW_CHESS)) {
    if (spec.charId) {
      // 普通行
      if (act.charChessDataDict[chessId]) continue;
      const eliteId = chessId.replace(/_a$/, '_b');
      const elite = VMA_NEW_CHESS[eliteId];
      act.charChessDataDict[chessId] = {
        chessId, identifier: spec.identifier, isGolden: false,
        status: { evolvePhase: spec.tier <= 2 ? 'PHASE_1' : 'PHASE_2', charLevel: spec.tier <= 2 ? 60 : 1, skillLevel: 4, favorPoint: 0, equipLevel: 0 },
        upgradeChessId: elite ? eliteId : null, upgradeNum: elite ? 3 : 0,
        bondIds: [...spec.bonds], garrisonIds: [...spec.garrisonIds],
      };
      act.charShopChessDatas[chessId] = {
        chessId, goldenChessId: elite ? eliteId : null, chessLevel: spec.tier,
        shopLevelSortId: spec.shopSortId ?? spec.tier, chessType: 'PRESET', charId: spec.charId, tmplId: null,
        defaultSkillIndex: (spec.skills || []).find((s) => s.isDefault)?.index ?? 0,
        defaultUniEquipId: spec.module && spec.module !== 'none' ? spec.module : null,
        backupCharId: spec.charId, backupTmplId: null,
        backupCharSkillIndex: (spec.skills || []).find((s) => s.isDefault)?.index ?? 0,
        backupCharUniEquipId: spec.module && spec.module !== 'none' ? spec.module : null,
        backupCharPotRank: 0, isHidden: false,
      };
      act.chessNormalIdLookupDict[chessId] = chessId;
      added.push(chessId);
    } else {
      // 精锐行
      if (act.charChessDataDict[chessId]) continue;
      const normal = VMA_NEW_CHESS[chessId.replace(/_b$/, '_a')];
      if (!normal) { warn('act3 vma chess ' + chessId + ': normal row missing'); continue; }
      act.charChessDataDict[chessId] = {
        chessId, identifier: spec.identifier, isGolden: true,
        status: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, favorPoint: 0, equipLevel: 1 },
        upgradeChessId: null, upgradeNum: 0,
        bondIds: [...normal.bonds], garrisonIds: [...spec.garrisonIds],
      };
      act.chessNormalIdLookupDict[chessId] = chessId.replace(/_b$/, '_a');
      added.push(chessId);
    }
  }

  // ---- 4. 25 名在池成员：每人完整 bondIds，两侧一起改 ------------------------------------
  const touched = new Map();   // chessId -> 新的 bondIds
  for (const [charId, spec] of Object.entries(VMA_ALIGN)) {
    for (const chessId of spec.chessId) {
      const row = act.charChessDataDict[chessId];
      if (!row) { warn('act3 vma align ' + charId + ': chess ' + chessId + ' missing'); continue; }
      row.bondIds = [...spec.bondIds];
      touched.set(chessId, [...spec.bondIds]);
    }
  }
  // 退出这三条的：只摘这三条，其它盟约保留
  for (const [chessId, row] of Object.entries(act.charChessDataDict)) {
    if (!Array.isArray(row.bondIds)) continue;
    if (!row.bondIds.some((x) => VMA_BOND_IDS.includes(x))) continue;
    if (touched.has(chessId)) continue;
    const next = row.bondIds.filter((x) => !VMA_BOND_IDS.includes(x));
    row.bondIds = next;
    touched.set(chessId, next);
  }
  // 风丸 rebond：act3 里她是官方 chess_char_3_24_a（tier 3、只挂【不屈】、特质 garrison_412）
  {
    for (const [chessId, gid] of [['chess_char_2_11_a', 'garrison_412_a'], ['chess_char_2_11_b', 'garrison_412_b']]) {
      const row = act.charChessDataDict[chessId];
      if (!row) { warn('act3 vma rebond: chess ' + chessId + ' missing'); continue; }
      row.bondIds = ['indomShip'];
      row.garrisonIds = [gid];
      touched.set(chessId, ['indomShip']);
      const shop = act.charShopChessDatas[chessId];
      if (shop && shop.chessLevel !== 3) { shop.chessLevel = 3; added.push(chessId + ':tier'); }
    }
  }
  // 先全摘，再按新的 bondIds 收回（出一头进一头都不会漏）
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

  added.push(...applyVmaResidual(ctx));

  return added;
}

// =====================================================================================================================
// 6. 残差：上一轮（2026-11-14 卡西米尔 / 萨尔贡对齐、2026-11-15 叙拉古换 act3）的注入。
// =====================================================================================================================
//
// ⚠ 为什么在这一份里：本轮改动 act3-bonds.mjs 时那份文件被读-改-写且只写回了前 2000 行，git index 里留下的
// 版本又早于那两轮 —— 叙拉古 / 卡西米尔 / 萨尔贡的对齐行一起丢了。这里按**已验证构建产物**（data/ 快照）
// 逐字段补齐：棋子行的 bondIds / garrisonIds / tier / visible / upgradeNum，与 4 张新行、22 条特质。
// 特质原文一律取自 V3_1/garrisonDataDict.json（每条都核到同文的官方 id，见行内 srcId 注释）。

export const VMA_RESIDUAL_ROWS = Object.freeze({
  "chess_char_1_07_a": {
    "bonds": [],
    "visible": false,
    "isHidden": true
  },
  "chess_char_1_07_b": {
    "bonds": [],
    "visible": false,
    "isHidden": true
  },
  "chess_char_1_08_a": {
    "bonds": [],
    "visible": false,
    "isHidden": true
  },
  "chess_char_1_08_b": {
    "bonds": [],
    "visible": false,
    "isHidden": true
  },
  "chess_char_2_16_a": {
    "garrisonIds": [
      "garrison_387_a"
    ],
    "tier": 1
  },
  "chess_char_2_16_b": {
    "garrisonIds": [
      "garrison_387_b"
    ],
    "tier": 1
  },
  "chess_char_3_15_a": {
    "bonds": []
  },
  "chess_char_3_15_b": {
    "bonds": []
  },
  "chess_char_3_18_a": {
    "garrisonIds": [
      "garrison_389_a"
    ]
  },
  "chess_char_3_18_b": {
    "garrisonIds": [
      "garrison_389_b"
    ]
  },
  "chess_char_4_10_a": {
    "bonds": [],
    "visible": false,
    "isHidden": true
  },
  "chess_char_4_10_b": {
    "bonds": [],
    "visible": false,
    "isHidden": true
  },
  "chess_char_4_16_a": {
    "bonds": [],
    "visible": false,
    "isHidden": true
  },
  "chess_char_4_16_b": {
    "bonds": [],
    "visible": false,
    "isHidden": true
  },
  "chess_char_5_10_a": {
    "bonds": [
      "siracusaShip"
    ]
  },
  "chess_char_5_10_b": {
    "bonds": [
      "siracusaShip"
    ]
  },
  "chess_char_5_20_a": {
    "garrisonIds": [
      "garrison_393_a",
      "garrison_395_a"
    ],
    "tier": 4
  },
  "chess_char_5_20_b": {
    "garrisonIds": [
      "garrison_393_b",
      "garrison_395_b"
    ],
    "tier": 4
  },
  "chess_char_6_18_a": {
    "garrisonIds": [
      "garrison_397_a"
    ]
  },
  "chess_char_6_18_b": {
    "garrisonIds": [
      "garrison_397_b"
    ]
  }
});

export const VMA_RESIDUAL_CHESS = Object.freeze({
  "chess_char_2_83_a": {
    "charId": "char_346_aosta",
    "name": "奥斯塔",
    "tier": 2,
    "identifier": 344,
    "bonds": [
      "siracusaShip"
    ],
    "garrisonIds": [
      "garrison_384_a"
    ]
  },
  "chess_char_2_83_b": {
    "charId": "char_346_aosta",
    "name": "奥斯塔",
    "tier": 2,
    "identifier": 345,
    "bonds": [
      "siracusaShip"
    ],
    "garrisonIds": [
      "garrison_384_b"
    ]
  },
  "chess_char_4_83_a": {
    "charId": "char_4065_judge",
    "name": "斥罪",
    "tier": 4,
    "identifier": 348,
    "bonds": [
      "siracusaShip",
      "indomShip"
    ],
    "garrisonIds": [
      "garrison_386_a"
    ]
  },
  "chess_char_4_83_b": {
    "charId": "char_4065_judge",
    "name": "斥罪",
    "tier": 4,
    "identifier": 349,
    "bonds": [
      "siracusaShip",
      "indomShip"
    ],
    "garrisonIds": [
      "garrison_386_b"
    ]
  },
  "chess_char_5_83_a": {
    "charId": "char_4228_closur",
    "name": "可露希尔",
    "tier": 5,
    "identifier": 342,
    "bonds": [
      "investShip"
    ],
    "garrisonIds": [
      "garrison_383_a"
    ]
  },
  "chess_char_5_83_b": {
    "charId": "char_4228_closur",
    "name": "可露希尔",
    "tier": 5,
    "identifier": 343,
    "bonds": [
      "investShip"
    ],
    "garrisonIds": [
      "garrison_383_b"
    ]
  },
  "chess_char_5_84_a": {
    "charId": "char_4037_demetr",
    "name": "贝洛内",
    "tier": 5,
    "identifier": 346,
    "bonds": [
      "siracusaShip",
      "raidShip"
    ],
    "garrisonIds": [
      "garrison_385_a"
    ]
  },
  "chess_char_5_84_b": {
    "charId": "char_4037_demetr",
    "name": "贝洛内",
    "tier": 5,
    "identifier": 347,
    "bonds": [
      "siracusaShip",
      "raidShip"
    ],
    "garrisonIds": [
      "garrison_385_b"
    ]
  }
});

/** 4 张残差行的技能 / 模组 / 补位（取自快照 data，逐字段实证）。 */
const FIX = {
  "chess_char_2_83_a": {
    "default": 1,
    "uni": "uniequip_002_aosta",
    "bk": "char_346_aosta",
    "bkIdx": 1,
    "bkUni": "uniequip_002_aosta",
    "upgrade": 3,
    "preset": true
  },
  "chess_char_4_83_a": {
    "default": 1,
    "uni": "uniequip_002_judge",
    "bk": "char_610_acfend",
    "bkIdx": 2,
    "bkUni": "uniequip_002_acfend",
    "upgrade": 3
  },
  "chess_char_5_83_a": {
    "default": 2,
    "uni": "uniequip_002_closur",
    "bk": "char_608_acpion",
    "bkIdx": 2,
    "bkUni": "uniequip_002_acpion",
    "upgrade": 3
  },
  "chess_char_5_84_a": {
    "default": 1,
    "uni": "uniequip_002_demetr",
    "bk": "char_609_acguad",
    "bkIdx": 2,
    "bkUni": "uniequip_002_acguad",
    "upgrade": 3
  }
};


export const VMA_RESIDUAL_GARRISONS = Object.freeze({
  "garrison_124_a": {
    "srcId": "garrison_144_a",
    "desc": "【阿戈尔】盟约每叠加20层，使自身及周围四格的干员攻击力+1%，持续30秒",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "作战能力",
    "eventTypeIcon": "icon_battle",
    "effectType": "GAIN_BUFF",
    "battleRuneKey": "env_gbuff_new_with_verify",
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "key",
        "value": 0,
        "valueStr": "act3autochess_gar_effect_attrbybond_inrange"
      },
      {
        "key": "bond_id",
        "value": 0,
        "valueStr": "egirShip"
      },
      {
        "key": "denominator",
        "value": 20,
        "valueStr": null
      },
      {
        "key": "use_global_range",
        "value": 0,
        "valueStr": null
      },
      {
        "key": "attr_duration",
        "value": 30,
        "valueStr": null
      },
      {
        "key": "range_id",
        "value": 0,
        "valueStr": "x-5"
      },
      {
        "key": "atk_base",
        "value": 0.009999999776482582,
        "valueStr": null
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_144_a"
      }
    ]
  },
  "garrison_124_b": {
    "srcId": "garrison_144_b",
    "desc": "【阿戈尔】盟约每叠加10层，使自身及周围四格的干员攻击力+1%，持续30秒",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "作战能力",
    "eventTypeIcon": "icon_battle",
    "effectType": "GAIN_BUFF",
    "battleRuneKey": "env_gbuff_new_with_verify",
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "key",
        "value": 0,
        "valueStr": "act3autochess_gar_effect_attrbybond_inrange"
      },
      {
        "key": "bond_id",
        "value": 0,
        "valueStr": "egirShip"
      },
      {
        "key": "denominator",
        "value": 10,
        "valueStr": null
      },
      {
        "key": "use_global_range",
        "value": 0,
        "valueStr": null
      },
      {
        "key": "attr_duration",
        "value": 30,
        "valueStr": null
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_144_b"
      },
      {
        "key": "atk_base",
        "value": 0.009999999776482582,
        "valueStr": null
      },
      {
        "key": "range_id",
        "value": 0,
        "valueStr": "x-5"
      }
    ]
  },
  "garrison_144_a": {
    "srcId": "garrison_144_a",
    "desc": "【阿戈尔】盟约每叠加20层，使自身及周围四格的干员攻击力+1%，持续30秒",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "作战能力",
    "eventTypeIcon": "icon_battle",
    "effectType": "GAIN_BUFF",
    "battleRuneKey": "env_gbuff_new_with_verify",
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "key",
        "value": 0,
        "valueStr": "act3autochess_gar_effect_attrbybond_inrange"
      },
      {
        "key": "bond_id",
        "value": 0,
        "valueStr": "egirShip"
      },
      {
        "key": "denominator",
        "value": 20,
        "valueStr": null
      },
      {
        "key": "use_global_range",
        "value": 0,
        "valueStr": null
      },
      {
        "key": "attr_duration",
        "value": 30,
        "valueStr": null
      },
      {
        "key": "range_id",
        "value": 0,
        "valueStr": "x-5"
      },
      {
        "key": "atk_base",
        "value": 0.009999999776482582,
        "valueStr": null
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_144_a"
      }
    ]
  },
  "garrison_145_a": {
    "srcId": "garrison_145_a",
    "desc": "<战斗中>使已激活的【叙拉古】层数+4（每场战斗至多叠加40层）",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "ADD_BOND",
    "battleRuneKey": "env_gbuff_new_with_verify",
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "key",
        "value": 0,
        "valueStr": "act1autochess_gar_event_selfkillenemy"
      },
      {
        "key": "garrison_event_key",
        "value": 0,
        "valueStr": "gar_event_selfkillenemy"
      },
      {
        "key": "garrison_type",
        "value": 0,
        "valueStr": "garrison_add_bond"
      },
      {
        "key": "check_cnt",
        "value": 1,
        "valueStr": null
      },
      {
        "key": "bond_type",
        "value": 0,
        "valueStr": "bond_by_id"
      },
      {
        "key": "bond_add_type",
        "value": 0,
        "valueStr": "by_count"
      },
      {
        "key": "max_add_count_per_battle",
        "value": 40,
        "valueStr": null
      },
      {
        "key": "bond_id",
        "value": 0,
        "valueStr": "siracusaShip"
      },
      {
        "key": "bond_add_count",
        "value": 4,
        "valueStr": null
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_145_a"
      }
    ]
  },
  "garrison_383_a": {
    "srcId": "garrison_125_a",
    "desc": "<休整期结束时>本回合每获得过一名干员，使已激活的【投资人】层数<@ba.vup>+2</><@ba.vup>(已获得{showtag_value_1}名)</>（每回合至多叠加16层）",
    "eventType": "SERVER_PREP_FIN",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_BOND_METHOD",
    "battleRuneKey": null,
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "add_method",
        "value": 0,
        "valueStr": "round_gain_char"
      },
      {
        "key": "bond",
        "value": 0,
        "valueStr": "investShip"
      },
      {
        "key": "multi",
        "value": 2,
        "valueStr": null
      },
      {
        "key": "max",
        "value": 16,
        "valueStr": null
      },
      {
        "key": "conditionkey",
        "value": 0,
        "valueStr": "character_target_inboard"
      }
    ]
  },
  "garrison_383_b": {
    "srcId": "garrison_125_b",
    "desc": "<休整期结束时>本回合每获得过一名干员，使已激活的【投资人】层数<@ba.vup>+4</><@ba.vup>(已获得{showtag_value_1}名)</>（每回合至多叠加32层）",
    "eventType": "SERVER_PREP_FIN",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_BOND_METHOD",
    "battleRuneKey": null,
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "add_method",
        "value": 0,
        "valueStr": "round_gain_char"
      },
      {
        "key": "bond",
        "value": 0,
        "valueStr": "investShip"
      },
      {
        "key": "multi",
        "value": 4,
        "valueStr": null
      },
      {
        "key": "max",
        "value": 32,
        "valueStr": null
      },
      {
        "key": "conditionkey",
        "value": 0,
        "valueStr": "character_target_inboard"
      }
    ]
  },
  "garrison_384_a": {
    "srcId": "garrison_73_a",
    "desc": "<获得时>获得一次免费刷新",
    "eventType": "SERVER_GAIN",
    "eventTypeDesc": "整备能力",
    "eventTypeIcon": "icon_gold",
    "effectType": "SERVER_GAIN_FREE_REFRESH_COUNT",
    "battleRuneKey": null,
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "count",
        "value": 1,
        "valueStr": null
      }
    ]
  },
  "garrison_384_b": {
    "srcId": "garrison_73_b",
    "desc": "<获得时>获得两次免费刷新",
    "eventType": "SERVER_GAIN",
    "eventTypeDesc": "整备能力",
    "eventTypeIcon": "icon_gold",
    "effectType": "SERVER_GAIN_FREE_REFRESH_COUNT",
    "battleRuneKey": null,
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "count",
        "value": 2,
        "valueStr": null
      }
    ]
  },
  "garrison_385_a": {
    "srcId": "garrison_78_a",
    "desc": "<战斗中>【叙拉古】【突袭】每叠加3层，本干员攻击力<@ba.vup>+1%</>",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "作战能力",
    "eventTypeIcon": "icon_battle",
    "effectType": "GAIN_BUFF",
    "battleRuneKey": "env_gbuff_new_with_verify",
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "key",
        "value": 0,
        "valueStr": "act1autochess_gar_eff_attrByBond"
      },
      {
        "key": "divide_num",
        "value": 3,
        "valueStr": null
      },
      {
        "key": "bond_id",
        "value": 0,
        "valueStr": "siracusaShip,raidShip"
      },
      {
        "key": "atk",
        "value": 0.009999999776482582,
        "valueStr": null
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_78_a"
      }
    ]
  },
  "garrison_385_b": {
    "srcId": "garrison_78_b",
    "desc": "<战斗中>【叙拉古】【突袭】每叠加3层，本干员攻击力<@ba.vup>+2%</>",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "作战能力",
    "eventTypeIcon": "icon_battle",
    "effectType": "GAIN_BUFF",
    "battleRuneKey": "env_gbuff_new_with_verify",
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "key",
        "value": 0,
        "valueStr": "act1autochess_gar_eff_attrByBond"
      },
      {
        "key": "divide_num",
        "value": 3,
        "valueStr": null
      },
      {
        "key": "bond_id",
        "value": 0,
        "valueStr": "siracusaShip,raidShip"
      },
      {
        "key": "atk",
        "value": 0.019999999552965164,
        "valueStr": null
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_78_b"
      }
    ]
  },
  "garrison_386_a": {
    "srcId": "garrison_90_a",
    "desc": "<战斗中>【叙拉古】【不屈】每叠加3层，本干员攻击力<@ba.vup>+1%</>",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "作战能力",
    "eventTypeIcon": "icon_battle",
    "effectType": "GAIN_BUFF",
    "battleRuneKey": "env_gbuff_new_with_verify",
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "key",
        "value": 0,
        "valueStr": "act1autochess_gar_eff_attrByBond"
      },
      {
        "key": "divide_num",
        "value": 3,
        "valueStr": null
      },
      {
        "key": "bond_id",
        "value": 0,
        "valueStr": "siracusaShip,indomShip"
      },
      {
        "key": "atk",
        "value": 0.009999999776482582,
        "valueStr": null
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_90_a"
      }
    ]
  },
  "garrison_386_b": {
    "srcId": "garrison_90_b",
    "desc": "<战斗中>【叙拉古】【不屈】每叠加3层，本干员攻击力<@ba.vup>+2%</>",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "作战能力",
    "eventTypeIcon": "icon_battle",
    "effectType": "GAIN_BUFF",
    "battleRuneKey": "env_gbuff_new_with_verify",
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "key",
        "value": 0,
        "valueStr": "act1autochess_gar_eff_attrByBond"
      },
      {
        "key": "divide_num",
        "value": 3,
        "valueStr": null
      },
      {
        "key": "bond_id",
        "value": 0,
        "valueStr": "siracusaShip,indomShip"
      },
      {
        "key": "atk",
        "value": 0.019999999552965164,
        "valueStr": null
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_90_b"
      }
    ]
  },
  "garrison_387_a": {
    "srcId": "garrison_211_a",
    "desc": "<获得时>【叙拉古】层数<@ba.vup>+2</>",
    "eventType": "SERVER_GAIN",
    "eventTypeDesc": "单次叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_BOND",
    "battleRuneKey": null,
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "bond",
        "value": 0,
        "valueStr": "siracusaShip"
      },
      {
        "key": "count",
        "value": 2,
        "valueStr": null
      }
    ]
  },
  "garrison_387_b": {
    "srcId": "garrison_211_b",
    "desc": "<获得时>【叙拉古】层数<@ba.vup>+4</>",
    "eventType": "SERVER_GAIN",
    "eventTypeDesc": "单次叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_BOND",
    "battleRuneKey": null,
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "bond",
        "value": 0,
        "valueStr": "siracusaShip"
      },
      {
        "key": "count",
        "value": 4,
        "valueStr": null
      }
    ]
  },
  "garrison_389_a": {
    "srcId": "garrison_74_a",
    "desc": "<获得时>获得<@ba.vup>{showtag_value_1}</>次免费刷新（触发2次后升级，至多获得3次免费刷新）",
    "eventType": "SERVER_GAIN",
    "eventTypeDesc": "整备能力",
    "eventTypeIcon": "icon_gold",
    "effectType": "SERVER_GAIN_FREE_REFRESH_UPGRADE_COUNT",
    "battleRuneKey": null,
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "count",
        "value": 1,
        "valueStr": null
      },
      {
        "key": "n",
        "value": 2,
        "valueStr": null
      },
      {
        "key": "delta_count",
        "value": 1,
        "valueStr": null
      },
      {
        "key": "max_count",
        "value": 2,
        "valueStr": null
      }
    ]
  },
  "garrison_389_b": {
    "srcId": "garrison_74_b",
    "desc": "<获得时>获得<@ba.vup>{showtag_value_1}</>次免费刷新（触发2次后升级，至多获得3次免费刷新）",
    "eventType": "SERVER_GAIN",
    "eventTypeDesc": "整备能力",
    "eventTypeIcon": "icon_gold",
    "effectType": "SERVER_GAIN_FREE_REFRESH_UPGRADE_COUNT",
    "battleRuneKey": null,
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "count",
        "value": 1,
        "valueStr": null
      },
      {
        "key": "n",
        "value": 2,
        "valueStr": null
      },
      {
        "key": "delta_count",
        "value": 1,
        "valueStr": null
      },
      {
        "key": "max_count",
        "value": 2,
        "valueStr": null
      }
    ]
  },
  "garrison_393_a": {
    "srcId": "garrison_91_a",
    "desc": "<休整期结束时>本回合每进行过1次刷新<@ba.vup>(已刷新{showtag_value_1}次)</>，使已激活的【叙拉古】层数<@ba.vup>+2</>（每回合至多叠加8层），【奇迹】层数<@ba.vup>+1</>（每回合至多叠加4层）",
    "eventType": "SERVER_PREP_FIN",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER",
    "battleRuneKey": null,
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "bond",
        "value": 0,
        "valueStr": "siracusaShip"
      },
      {
        "key": "multiplier",
        "value": 2,
        "valueStr": null
      },
      {
        "key": "max_layer",
        "value": 8,
        "valueStr": null
      },
      {
        "key": "conditionkey",
        "value": 0,
        "valueStr": "character_target_inboard"
      }
    ]
  },
  "garrison_393_b": {
    "srcId": "garrison_91_b",
    "desc": "<休整期结束时>本回合每进行过1次刷新<@ba.vup>(已刷新{showtag_value_1}次)</>，使已激活的【叙拉古】层数<@ba.vup>+4</>（每回合至多叠加16层），【奇迹】层数<@ba.vup>+2</>（每回合至多叠加8层）",
    "eventType": "SERVER_PREP_FIN",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER",
    "battleRuneKey": null,
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "bond",
        "value": 0,
        "valueStr": "siracusaShip"
      },
      {
        "key": "multiplier",
        "value": 4,
        "valueStr": null
      },
      {
        "key": "max_layer",
        "value": 16,
        "valueStr": null
      },
      {
        "key": "conditionkey",
        "value": 0,
        "valueStr": "character_target_inboard"
      }
    ]
  },
  "garrison_395_a": {
    "srcId": "garrison_236_a",
    "desc": "<休整期结束时>本回合每进行过1次刷新<@ba.vup>(已刷新{showtag_value_1}次)</>，使已激活的【奇迹】层数<@ba.vup>+1</>（每回合至多叠加4层）",
    "eventType": "SERVER_PREP_FIN",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER",
    "battleRuneKey": null,
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "bond",
        "value": 0,
        "valueStr": "miraShip"
      },
      {
        "key": "multiplier",
        "value": 1,
        "valueStr": null
      },
      {
        "key": "max_layer",
        "value": 4,
        "valueStr": null
      },
      {
        "key": "conditionkey",
        "value": 0,
        "valueStr": "character_target_inboard"
      }
    ]
  },
  "garrison_395_b": {
    "srcId": "garrison_236_b",
    "desc": "<休整期结束时>本回合每进行过1次刷新<@ba.vup>(已刷新{showtag_value_1}次)</>，使已激活的【奇迹】层数<@ba.vup>+2</>（每回合至多叠加8层）",
    "eventType": "SERVER_PREP_FIN",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER",
    "battleRuneKey": null,
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "bond",
        "value": 0,
        "valueStr": "miraShip"
      },
      {
        "key": "multiplier",
        "value": 2,
        "valueStr": null
      },
      {
        "key": "max_layer",
        "value": 8,
        "valueStr": null
      },
      {
        "key": "conditionkey",
        "value": 0,
        "valueStr": "character_target_inboard"
      }
    ]
  },
  "garrison_397_a": {
    "srcId": "garrison_79_a",
    "desc": "<战斗中>每击倒一名敌人使已激活的【叙拉古】层数<@ba.vup>+2</>（每场战斗至多叠加20层）\n<@ba.acrem>（晋升为精锐状态时，使所有【叙拉古】干员获得此效果）</>",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "ADD_BOND",
    "battleRuneKey": "env_gbuff_new_with_verify",
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "key",
        "value": 0,
        "valueStr": "act1autochess_gar_event_selfkillenemy"
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_79_a"
      },
      {
        "key": "garrison_event_key",
        "value": 0,
        "valueStr": "gar_event_selfkillenemy"
      },
      {
        "key": "garrison_type",
        "value": 0,
        "valueStr": "garrison_add_bond"
      },
      {
        "key": "check_cnt",
        "value": 1,
        "valueStr": null
      },
      {
        "key": "bond_type",
        "value": 0,
        "valueStr": "bond_by_id"
      },
      {
        "key": "bond_id",
        "value": 0,
        "valueStr": "siracusaShip"
      },
      {
        "key": "bond_add_type",
        "value": 0,
        "valueStr": "by_count"
      },
      {
        "key": "bond_add_count",
        "value": 2,
        "valueStr": null
      },
      {
        "key": "max_add_count_per_battle",
        "value": 20,
        "valueStr": null
      }
    ]
  },
  "garrison_397_b": {
    "srcId": "garrison_79_b",
    "desc": "<战斗中>所有【叙拉古】干员每击倒一名敌人使已激活的【叙拉古】层数<@ba.vup>+4</>（每场战斗至多叠加40层）",
    "eventType": "IN_BATTLE",
    "eventTypeDesc": "持续叠加",
    "eventTypeIcon": "icon_bond",
    "effectType": "ADD_BOND",
    "battleRuneKey": "give_garrison_to_all",
    "bb": null,
    "bbStr": null,
    "blackboard": [
      {
        "key": "check_bond_id",
        "value": 0,
        "valueStr": "siracusaShip"
      },
      {
        "key": "give_garrison_id",
        "value": 0,
        "valueStr": "garrison_145_a"
      },
      {
        "key": "garrison_key",
        "value": 0,
        "valueStr": "garrison_79_b"
      }
    ]
  }
});

/** 把残差写进 ctx（applyAct3Vma 的末尾调用；幂等）。 */
function applyVmaResidual(ctx) {
  const added = [];
  const act = ctx.act;
  const warn = ctx.warn || (() => {});
  for (const [gid, spec] of Object.entries(VMA_RESIDUAL_GARRISONS)) {
    if (act.garrisonDataDict[gid]) continue;
    act.garrisonDataDict[gid] = {
      eventType: spec.eventType, eventTypeDesc: spec.eventTypeDesc, eventTypeIcon: spec.eventTypeIcon,
      effectType: spec.effectType, battleRuneKey: spec.battleRuneKey === '无' ? null : spec.battleRuneKey,
      charLevel: 0, garrisonDesc: spec.desc,
      blackboard: spec.blackboard.map((e) => ({
        key: e.key,
        value: e.value,
        valueStr: typeof e.valueStr === 'string' ? e.valueStr.replace(/garrison_\d+_[ab]$/, gid) : e.valueStr,
      })),
    };
    added.push(gid);
  }
  for (const [chessId, row] of Object.entries(VMA_RESIDUAL_CHESS)) {
    if (act.charChessDataDict[chessId]) continue;
    const isElite = /_b$/.test(chessId);
    const eliteId = chessId.replace(/_a$/, '_b');
    const hasElite = Boolean(VMA_RESIDUAL_CHESS[eliteId]);
    act.charChessDataDict[chessId] = {
      chessId, identifier: row.identifier, isGolden: isElite,
      status: { evolvePhase: row.tier <= 2 ? 'PHASE_1' : 'PHASE_2', charLevel: row.tier <= 2 ? 60 : 1, skillLevel: isElite ? 7 : 4, favorPoint: 0, equipLevel: isElite ? 1 : 0 },
      upgradeChessId: isElite ? null : (hasElite ? eliteId : null), upgradeNum: isElite ? 0 : (hasElite ? (FIX[chessId] ? FIX[chessId].upgrade : 2) : 0),
      bondIds: [...(row.bonds || [])], garrisonIds: [...(row.garrisonIds || [])],
    };
    if (!isElite) {
      act.charShopChessDatas[chessId] = act.charShopChessDatas[chessId] || {
        chessId, goldenChessId: hasElite ? eliteId : null, chessLevel: row.tier, shopLevelSortId: row.tier,
        chessType: FIX[chessId] && FIX[chessId].preset ? 'PRESET' : 'NORMAL', charId: row.charId, tmplId: null,
        defaultSkillIndex: FIX[chessId].default, defaultUniEquipId: FIX[chessId].uni,
        backupCharId: FIX[chessId].preset ? row.charId : FIX[chessId].bk, backupTmplId: null,
        backupCharSkillIndex: FIX[chessId].bkIdx,
        backupCharUniEquipId: FIX[chessId].bkUni,
        backupCharPotRank: 0, isHidden: false,
      };
    }
    act.chessNormalIdLookupDict[chessId] = isElite ? chessId.replace(/_b$/, '_a') : chessId;
    added.push(chessId);
  }
  for (const [chessId, patch] of Object.entries(VMA_RESIDUAL_ROWS)) {
    const row = act.charChessDataDict[chessId];
    if (!row) { warn('act3 vma residual ' + chessId + ': no chess row'); continue; }
    if (patch.bonds) row.bondIds = [...patch.bonds];
    if (patch.garrisonIds) row.garrisonIds = [...patch.garrisonIds];
    if (patch.isHidden !== undefined) row.isHidden = patch.isHidden;
    if (patch.upgradeNum !== undefined) row.upgradeNum = patch.upgradeNum;
    const shop = act.charShopChessDatas[chessId];
    if (shop) {
      if (patch.tier !== undefined) shop.chessLevel = patch.tier;
      if (patch.visible !== undefined) shop.isHidden = !patch.visible;
    }
  }
  // 残差行的盟约归属：两侧一起改（chess 行已在上面写好，这里收进每条盟约的 chessIdList）。
  for (const [chessId, row] of Object.entries(VMA_RESIDUAL_CHESS)) {
    for (const bondId of row.bonds || []) {
      const x = act.bondInfoDict[bondId];
      if (!x) { warn('act3 vma residual ' + chessId + ': bond ' + bondId + ' missing'); continue; }
      x.chessIdList = x.chessIdList || [];
      if (!x.chessIdList.includes(chessId)) x.chessIdList.push(chessId);
    }
  }

  return added;
}
