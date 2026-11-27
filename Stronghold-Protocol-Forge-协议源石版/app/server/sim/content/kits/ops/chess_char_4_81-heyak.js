// server/sim/content/kits/ops/chess_char_4_81-heyak.js — 转发 kit：把霍尔海雅（chess_char_4_81_a）指到她的
// 官方实现（[op-heyak.js](./op-heyak.js)，注册键 char_4027_heyak）。
//
// 为什么需要它：kitKeyOf 的查找键是 baseId / id / 裸 id，只有「补位」「自选」两种 def 才按 charId 回落
// （server/sim/content/index.js kitKeyOf）。这名干员原本只在自选池里（按 charId 注册），做成店铺棋子后 baseId
// 变成自己，三个键都命中不了 ⇒ 会静默掉到通用 kit，技能全变通用实现（同 chess_char_5_72-vvana.js 的先例）。
//
// 直接 import 那个 kit 文件而不是从 ../index.js 取 KITS：后者会让 index.js → ops/*.js → index.js 成环，顶层 await
// 永远等不到（实测报 "unsettled top-level await"）。
//
// 棋子行（chess_char_4_81_a，tier 4，奥术 + 精准，官方格 chess_char_4_18_a，defaultSkillIndex 1）由
// tools/act3-bonds.mjs 的 ACT3_KAZIMIERZ_CHESS 注入；精英 equipLevel 1 ⇒ 模组第 1 阶，op-heyak.js 按模组阶读，
// 无需第二份实现。

import official from './op-heyak.js';

export default {
  chess_char_4_81_a: (bb, chess, def) => official['char_4027_heyak'](bb, chess, def),
};
