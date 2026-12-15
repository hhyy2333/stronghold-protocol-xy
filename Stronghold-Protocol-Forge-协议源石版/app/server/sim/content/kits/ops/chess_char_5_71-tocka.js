// server/sim/content/kits/ops/chess_char_5_71-char_4244_tocka.js — 冻河 (char_4244_tocka) kit, tier 5 (乌萨斯).
// Conventions of the tier-5 kits: ../shared/tier5.js; kit contract and rules: ../README.md.
//
// One character, one implementation (README.md "One character, one implementation"): the 自选 kit `op-tocka.js` already
// authors every skill, every talent, the trait and the module of 冻河 — this chess row runs that same builder, so the
// two registries (the chess key and the 自选 charId key) can never drift apart. Everything the kit reads comes from the
// record the battle composes (bb / talents / trait.bb / module), so the chess row's level, potential and module stage
// resolve on their own.
// Official act3 row: defaultSkillIndex 2 = S3, no module (defaultUniEquipId null — the operator has none). The act3 row
// is NORMAL with the 补位 stand-in char_611_acnipe; the generated row here is PRESET, so no stand-in path runs for it.
import operatorKit from './op-tocka.js';

export default {
  chess_char_5_71_a: (bb, chess, def) => operatorKit.char_4244_tocka(bb, chess, def),
};
