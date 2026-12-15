// server/sim/content/kits/ops/chess_char_5_81-bgsnow.js — 转发 kit：把鸿雪（chess_char_5_81_a）指到她的
// 官方实现（[op-bgsnow.js](./op-bgsnow.js)，注册键 char_4055_bgsnow）。
//
// 为什么需要它：同 chess_char_4_81-heyak.js —— 棋子做成店铺棋子后 baseId 变成自己，按 charId 注册的 op kit
// 三个查找键都命中不了，会静默掉到通用 kit。
//
// 棋子行（chess_char_5_81_a，tier 5，萨尔贡 + 精准，官方格 chess_char_5_23_a，defaultSkillIndex 1，
// 模组 uniequip_003_bgsnow）由 tools/act3-bonds.mjs 的 ACT3_KAZIMIERZ_CHESS 注入。

import official from './op-bgsnow.js';

export default {
  chess_char_5_81_a: (bb, chess, def) => official['char_4055_bgsnow'](bb, chess, def),
};
