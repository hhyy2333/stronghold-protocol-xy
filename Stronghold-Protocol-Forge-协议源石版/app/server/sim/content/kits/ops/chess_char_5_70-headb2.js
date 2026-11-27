// server/sim/content/kits/ops/chess_char_5_70-char_1051_headb2.js — 怒潮凛冬 (char_1051_headb2) kit, tier 5 (乌萨斯).
// Conventions of the tier-5 kits: ../shared/tier5.js; kit contract and rules: ../README.md.
//
// One character, one implementation (README.md "One character, one implementation"): the 自选 kit `op-headb2.js` already
// authors every skill, every talent, the trait and the module of 怒潮凛冬 — this chess row runs that same builder, so the
// two registries (the chess key and the 自选 charId key) can never drift apart. Everything the kit reads comes from the
// record the battle composes (bb / talents / trait.bb / module), so the chess row's level, potential and module stage
// resolve on their own.
// Official act3 row: defaultSkillIndex 1 = S2, defaultUniEquipId uniequip_002_headb2 (the act3 row is NORMAL with the
// 补位 stand-in char_617_sharp2; the generated row here is PRESET, so no stand-in path runs for it). She is also
// 【乌萨斯学生自治团】 (character_table teamId 'student'), which 烈夏's talent and S2 (chess_char_1_70-leto.js) act on.
import operatorKit from './op-headb2.js';

export default {
  chess_char_5_70_a: (bb, chess, def) => operatorKit.char_1051_headb2(bb, chess, def),
};
