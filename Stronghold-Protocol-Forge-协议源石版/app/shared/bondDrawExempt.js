// shared/bondDrawExempt.js — 「某个核心盟约本局被禁，但这名干员照样能出场」的点名豁免表。
// Pure ESM, shared by the server and the client. No Node APIs, no randomness.
//
// 为什么需要这一张表：规程赛季的灰卡判据（server/match/gamedata.js bondsExclude，业主 2026-11-17
// 「把我们的改成按规程赛季的禁用机制」）只看**核心盟约** —— 一条核心盟约被灰，这条棋子就整只被禁。
// 对只有一条核心盟约的干员，「这条盟约被禁」等于「这名干员永远上不了场」：
// 空弦 chess_char_3_21 的盟约是 【精准】【远见】【拉特兰】，而拉特兰是其中**唯一的核心**，
// 标准模式的 inactiveBondIds 又把拉特兰静态灰掉（bondLive 的注释同一句话）⇒ 她在标准对局里从来抽不到。
//
// 业主 2026-11-21：「让空弦在拉特兰被禁时不会被禁」。
//
// 口径（与「按干员点名的叠层上限」OPERATOR_LAYER_CAP_MUL_BY_CHESS 同一条思路，各管一摊）：
//   * 键是**本作的 chessId 前缀**（不含 _a / _b）：普通与精锐两行都命中；
//   * 值是这个干员**允许无视的盟约 id 列表** —— 不是「这名干员永不被禁」：
//     只在「导致他被禁的那几条盟约**全部**列在这里」时才放行。以后给某人列了 lateranoShip，
//     若他的另一条核心盟约（比如 阿戈尔）本局也被禁，他照样被禁；
//   * 只在**规程赛季**那条判据里生效（bondDraw === 'regulation'）：盟约的四个版本走「所有盟约都灰才算灰」，
//     本来就不会因为一条核心盟约被灰而禁人，加豁免只会把那个赛季的口径也改掉 —— 不动它。
//
// 这张表是**数据**，不是逻辑：往这里加一行就是业主点名一次，改判据的代码一个字都不用动。

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * chessId 前缀 → 允许无视的盟约 id。
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const BOND_DRAW_EXEMPT = Object.freeze({
  // 空弦（业主 2026-11-21「让空弦在拉特兰被禁时不会被禁」）：
  // 【精准】【远见】都是附加盟约，拉特兰是她唯一的核心盟约 ⇒ 拉特兰一灰她就整只被禁。
  chess_char_3_21: Object.freeze(['lateranoShip']),
});

/**
 * 一条棋子记录（data/chess.json 行、或 shared/diy.js 合成的自选记录）的 chessId 前缀（去掉 _a / _b）。
 * 自选记录没有 `chessId` 时退到 `baseId` / `diyFor`（三个字段在三种来源里各出现一次）。
 * @param {any} rec
 * @returns {string}
 */
export function chessPrefixOf(rec) {
  if (!isObj(rec)) return '';
  const id = rec.chessId || rec.baseId || rec.diyFor || '';
  return typeof id === 'string' ? id.replace(/_[ab]$/, '') : '';
}

/**
 * 这名干员允许无视哪些盟约的禁用；表里没有他时返回空数组。
 * @param {any} rec 棋子记录
 * @returns {readonly string[]}
 */
export function bondDrawExemptOf(rec) {
  const list = BOND_DRAW_EXEMPT[chessPrefixOf(rec)];
  return Array.isArray(list) ? list : [];
}

/**
 * 本局这一批被禁的盟约，是否已经**整批**被这名干员的豁免覆盖（true = 放行，不该判禁）。
 * 空集合返回 false：没有「导致被禁的盟约」就谈不上豁免，调用方那边本来也判不到这一步。
 * @param {any} rec 棋子记录
 * @param {Iterable<string>} bannedBonds 导致他被禁的那几条盟约（规程 = 他的核心盟约；无核心时 = 全部盟约）
 * @returns {boolean}
 */
export function bondDrawExemptAll(rec, bannedBonds) {
  const allow = bondDrawExemptOf(rec);
  if (!allow.length) return false;
  const set = new Set(allow);
  let any = false;
  for (const b of bannedBonds) {
    if (!set.has(b)) return false;
    any = true;
  }
  return any;
}
