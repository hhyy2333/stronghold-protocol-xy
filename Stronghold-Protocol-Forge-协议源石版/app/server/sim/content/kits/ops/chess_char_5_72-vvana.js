// server/sim/content/kits/ops/chess_char_5_72-vvana.js — 转发 kit：把薇薇安娜（chess_char_5_72_a）指到她的
// 官方实现（[op-vvana.js](./op-vvana.js)，注册键 char_4098_vvana）。
//
// 为什么需要它：kitKeyOf 的查找键是 baseId / id / 裸 id，只有「补位」「自选」两种 def 才按 charId 回落
// （server/sim/content/index.js kitKeyOf）。这名干员原本只在自选池里（按 charId 注册），做成店铺棋子后 baseId
// 变成自己，三个键都命中不了 ⇒ 会静默掉到通用 kit，技能全变通用实现（同 chess_char_4_60-weedy.js 的先例）。
//
// 直接 import 那个 kit 文件而不是从 ../index.js 取 KITS：后者会让 index.js → ops/*.js → index.js 成环，顶层 await
// 永远等不到（实测报 "unsettled top-level await"）。
//
// 棋子行（chess_char_5_72_a，tier 5，莱塔尼亚 + 卡西米尔 + 奥术，官方格 chess_char_5_11_a，defaultSkillIndex 2 = S3 “明灭”）
// 由 data executor 生成；精英 equipLevel 1 ⇒ AFT-D 目不能及之处第 1 阶（trait 附加 灼燃爆发目标 +15% 攻击力元素伤害），
// op-vvana.js 按 trait.bb 读，无需第二份实现。
// 注意：官方 act3 的薇薇安娜有两条特质（garrison_152_a / garrison_156_a），fork 规矩每人一条 —— 特质是棋子行的事，
// 与 kit 无关；kit 只管技能/天赋/模组。

import official from './op-vvana.js';

export default {
  chess_char_5_72_a: (bb, chess, def) => official['char_4098_vvana'](bb, chess, def),
};
