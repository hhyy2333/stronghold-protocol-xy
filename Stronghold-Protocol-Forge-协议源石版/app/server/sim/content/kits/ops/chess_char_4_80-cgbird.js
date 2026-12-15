// server/sim/content/kits/ops/chess_char_4_80-cgbird.js — 夜莺 (char_179_cgbird) kit, tier 4 (【聚合】docShip act3 chess).
// Conventions of the tier-4 kits: ../shared/tier4.js; kit contract and rules: ../README.md.
//
// The official act3 V3_1 row (tools/act3-bonds.mjs ACT3_NEW_CHESS, identifier 316/317): tier 4, PRESET, defaultSkillIndex 2
// (S3 skchr_cgbird_3 圣域), defaultUniEquipId uniequip_002_cgbird (RIN-X 封闭的希望 at stage 1 on the elite), bonds
// [docShip, emptyShip].
//
// One character, one implementation (README.md "One character, one implementation"): the 自选 kit `op-cgbird.js` already
// authors every skill, both talents, the trait (the RIN-Y heal count / RIN-X range) and her 幻影 summon — this chess row runs
// that same builder, so the two registries (the chess key and the 自选 charId key) can never drift apart. Everything the kit
// reads comes from the record the battle composes (bb / talents / trait.bb / module), so the row's level (E2 Lv1 rank 4 normal,
// E2 Lv60 rank 7 elite) and its module stage resolve on their own; the numbers of test/content/op_cgbird.test.js cover it.
import operatorKit from './op-cgbird.js';

export default {
  chess_char_4_80_a: (bb, chess, def) => operatorKit.char_179_cgbird(bb, chess, def),
};
