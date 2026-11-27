// server/sim/content/kits/ops/chess_char_6_81-logos.js — 转发 kit：把逻各斯（chess_char_6_81_a）指到她的
// 官方实现（[op-logos.js](./op-logos.js)，注册键 char_4133_logos）。
//
// 为什么需要它：kitKeyOf 的查找键是 baseId / id / 裸 id，只有「补位」「自选」两种 def 才按 charId 回落
// （server/sim/content/index.js kitKeyOf）。业主 2026-11-14「把逻各斯、黍按 act3 的加入」之后，她们原本只在
// 自选池里（按 charId 注册）变成**店铺棋子**，baseId 变成自己，三个键都命中不了 ⇒ 会静默掉到通用 kit，
// 技能全变通用实现（同 chess_char_4_81-heyak.js / chess_char_5_72-vvana.js 的先例）。
//
// 直接 import 那个 kit 文件而不是从 ../index.js 取 KITS：后者会让 index.js → ops/*.js → index.js 成环，
// 顶层 await 永远等不到（实测报 "unsettled top-level await"）。
//
// 棋子行（chess_char_6_81_a，tier 6，奥术 + 远见，官方 act3 的 chess_char_6_08_a，defaultSkillIndex 2）由
// tools/act3-bonds.mjs 的 ACT3_ALIGN_NEW_CHESS 注入；精锐 equipLevel 3 ⇒ 模组第 3 阶，op-logos.js 按模组阶读，
// 无需第二份实现。

import official from './op-logos.js';

export default {
  chess_char_6_81_a: (bb, chess, def) => official['char_4133_logos'](bb, chess, def),
};
