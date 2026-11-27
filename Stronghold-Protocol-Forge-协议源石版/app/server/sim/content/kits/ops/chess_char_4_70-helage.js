// server/sim/content/kits/ops/chess_char_4_70-char_188_helage.js — 赫拉格 (char_188_helage) kit, tier 4 (乌萨斯).
// Conventions of the tier-4 kits: ../shared/tier4.js; kit contract and rules: ../README.md.
//
// One character, one implementation (README.md "One character, one implementation"): the 自选 kit `op-helage.js` already
// authors every skill, every talent, the trait and the module of 赫拉格 — this chess row runs that same builder, so the
// two registries (the chess key and the 自选 charId key) can never drift apart. Everything the kit reads comes from the
// record the battle composes (bb / talents / trait.bb / module), so the chess row's level, potential and module stage
// resolve on their own.
// Official act3 row (official-rows.json): defaultSkillIndex 1 = 弦月 S2, defaultUniEquipId uniequip_002_helage. The act3
// row is NORMAL with the 补位 stand-in char_601_cguard; the generated data/chess.json row in this fork is PRESET with the
// backup pointing at him, so no stand-in path runs for it (were it NORMAL, ops/standin-accast.js would serve the stand-in).
// [ASSUMED] The 自选 kit is built for the DIY forms at full potential (潜能 6, the owner's decision of 2026-10-07); the
// chess row's own potential rides in the record's talent blackboards, and the kit reads them from there, so nothing here
// hard-codes a form.
import operatorKit from './op-helage.js';

export default {
  chess_char_4_70_a: (bb, chess, def) => operatorKit.char_188_helage(bb, chess, def),
};
