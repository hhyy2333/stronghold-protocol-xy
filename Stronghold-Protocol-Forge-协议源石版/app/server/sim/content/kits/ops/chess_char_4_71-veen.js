// server/sim/content/kits/ops/chess_char_4_71-char_4226_veen.js — 维伊 (char_4226_veen) kit, tier 4 (乌萨斯).
// Conventions of the tier-4 kits: ../shared/tier4.js; kit contract and rules: ../README.md.
//
// One character, one implementation (README.md "One character, one implementation"): the 自选 kit `op-veen.js` already
// authors every skill, every talent, the trait and the module of 维伊 — this chess row runs that same builder, so the
// two registries (the chess key and the 自选 charId key) can never drift apart. Everything the kit reads comes from the
// record the battle composes (bb / talents / trait.bb / module), so the chess row's level, potential and module stage
// resolve on their own.
// Official act3 row: defaultSkillIndex 2 = S3, defaultUniEquipId uniequip_002_veen.
import operatorKit from './op-veen.js';

export default {
  chess_char_4_71_a: (bb, chess, def) => operatorKit.char_4226_veen(bb, chess, def),
};
