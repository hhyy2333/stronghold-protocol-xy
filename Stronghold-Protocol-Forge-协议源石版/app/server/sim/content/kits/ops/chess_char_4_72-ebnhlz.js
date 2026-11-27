// server/sim/content/kits/ops/chess_char_4_72-ebnhlz.js — 转发 kit：把黑键（chess_char_4_72_a）指到他的
// 官方实现（[op-ebnhlz.js](./op-ebnhlz.js)，注册键 char_4046_ebnhlz）。
//
// 为什么需要它：kitKeyOf 的查找键是 baseId / id / 裸 id，只有「补位」「自选」两种 def 才按 charId 回落
// （server/sim/content/index.js kitKeyOf）。这名干员原本只在自选池里（按 charId 注册），做成店铺棋子后 baseId
// 变成自己，三个键都命中不了 ⇒ 会静默掉到通用 kit，技能全变通用实现（同 chess_char_4_60-weedy.js 的先例）。
//
// 直接 import 那个 kit 文件而不是从 ../index.js 取 KITS：后者会让 index.js → ops/*.js → index.js 成环，顶层 await
// 永远等不到（实测报 "unsettled top-level await"）。
//
// 棋子行（chess_char_4_72_a，tier 4，莱塔尼亚 + 精准，官方格 chess_char_4_01_a，defaultSkillIndex 1 = S2 荒芜回响）由
// data executor 生成；精英 equipLevel 1 ⇒ MSC-Δ 朽坏传承模组第 1 阶（trait 附加 8% 凋亡损伤），op-ebnhlz.js 按模组阶读，
// 无需第二份实现。棋子行与自选形态的差别只有「棋子 id 与等级档」，op kit 全部数值走 skillRec / talentBb / traitBb /
// moduleBb，读的是 loadout 解析后的记录，因此同一份代码直接生效。
// S2 的召唤物 旧日残影（token_10024_ebnhlz_rcube）在 data/tokens.json 里已经有 chess_char_4_72_a / _b 两条 variants；
// 若数据层重建 tokens 时丢掉这两条，spawnToken 会回落到别的 variant（simdata getToken 的兄弟/任意回落），数值可能不对。

import official from './op-ebnhlz.js';

export default {
  chess_char_4_72_a: (bb, chess, def) => official['char_4046_ebnhlz'](bb, chess, def),
};
