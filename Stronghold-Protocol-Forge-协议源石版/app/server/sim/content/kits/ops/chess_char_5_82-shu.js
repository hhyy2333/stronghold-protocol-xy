// server/sim/content/kits/ops/chess_char_5_82-shu.js — 转发 kit：把黍（chess_char_5_82_a）指到她的
// 官方实现（[op-shu.js](./op-shu.js)，注册键 char_2025_shu）。
//
// 同 chess_char_6_81-logos.js：她们原本只在自选池里（按 charId 注册），业主 2026-11-14 把她们按 act3
// 做成店铺棋子之后 baseId 变成自己，kitKeyOf 的三个键都命中不了 ⇒ 会静默掉到通用 kit。
//
// 棋子行（chess_char_5_82_a，tier 5，炎 + 远见，官方 act3 的 chess_char_5_05_a，defaultSkillIndex 2）由
// tools/act3-bonds.mjs 的 ACT3_ALIGN_NEW_CHESS 注入。

import official from './op-shu.js';

export default {
  chess_char_5_82_a: (bb, chess, def) => official['char_2025_shu'](bb, chess, def),
};
