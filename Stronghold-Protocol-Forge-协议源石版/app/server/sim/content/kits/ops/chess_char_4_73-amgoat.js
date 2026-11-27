// server/sim/content/kits/ops/chess_char_4_73-amgoat.js — 转发 kit：把艾雅法拉（chess_char_4_73_a）指到她的
// 官方实现（[op-amgoat.js](./op-amgoat.js)，注册键 char_180_amgoat）。
//
// 为什么需要它：kitKeyOf 的查找键是 baseId / id / 裸 id，只有「补位」「自选」两种 def 才按 charId 回落
// （server/sim/content/index.js kitKeyOf）。这名干员原本只在自选池里（按 charId 注册），做成店铺棋子后 baseId
// 变成自己，三个键都命中不了 ⇒ 会静默掉到通用 kit，技能全变通用实现（同 chess_char_4_60-weedy.js 的先例）。
//
// 直接 import 那个 kit 文件而不是从 ../index.js 取 KITS：后者会让 index.js → ops/*.js → index.js 成环，顶层 await
// 永远等不到（实测报 "unsettled top-level await"）。
//
// 棋子行（chess_char_4_73_a，tier 4，莱塔尼亚 + 奥术，官方格 chess_char_4_02_a，defaultSkillIndex 2 = S3 火山）由 data
// executor 生成；精英 equipLevel 1 ⇒ CCR-X “错过的声音”第 1 阶（trait 附加 无视目标10点法术抗性），op-amgoat.js 按 trait.bb /
// 模组天赋读，无需第二份实现。

import official from './op-amgoat.js';

export default {
  chess_char_4_73_a: (bb, chess, def) => official['char_180_amgoat'](bb, chess, def),
};
