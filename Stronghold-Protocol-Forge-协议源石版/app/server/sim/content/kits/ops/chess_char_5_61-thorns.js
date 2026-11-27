// server/sim/content/kits/ops/chess_char_5_61-thorns.js — 转发 kit：把【伊比利亚】的自制棋子
// （chess_char_5_61_a，棘刺）指到她的官方 kit（[op-thorns.js](./op-thorns.js)）。
//
// 为什么需要它：kitKeyOf 的查找键是 baseId / id / 裸 id，只有「补位」「自选」两种 def 才按 charId 回落
// （server/sim/content/index.js:88-99）。这几名干员原本是自选池干员（按 charId 注册），
// 做成店铺棋子后 baseId 变成自己，三个键都命中不了 ⇒ 会静默掉到通用 kit，技能全变通用实现。
//
// 直接 import 那个 kit 文件而不是从 ../index.js 取 KITS：后者会让 index.js → ops/*.js → index.js
// 成环，顶层 await 永远等不到（实测报 "unsettled top-level await"）。

import official from './op-thorns.js';

export default {
  chess_char_5_61_a: (bb, chess, def) => official['char_293_thorns'](bb, chess, def),
};
