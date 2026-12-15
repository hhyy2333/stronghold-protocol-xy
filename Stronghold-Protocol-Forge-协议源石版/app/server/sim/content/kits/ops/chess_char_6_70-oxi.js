// server/sim/content/kits/ops/chess_char_6_70-char_4247_oxi.js — 塔露拉 (char_4247_oxi) kit, tier 6 (乌萨斯).
// Conventions of the tier-6 kits: ../shared/tier6.js; kit contract and rules: ../README.md.
//
// One character, one implementation (README.md "One character, one implementation"): the 自选 kit `op-oxi.js` already
// authors every skill, every talent, the trait and the module of 塔露拉 — this chess row runs that same builder, so the
// two registries (the chess key and the 自选 charId key) can never drift apart. Everything the kit reads comes from the
// record the battle composes (bb / talents / trait.bb / module), so the chess row's level, potential and module stage
// resolve on their own.
// Official act3 row: defaultSkillIndex 2 = S3, no module (defaultUniEquipId null — the operator has none). The act3 row
// is NORMAL with the 补位 stand-in char_609_acguad; the generated row here is PRESET, so no stand-in path runs for it.
// ⚠ Her 自选 kit documents ONE deliberate departure from PRTS 索敌: S2's splash reaches 隐匿 enemies
// (`foesInRadiusWithStealth`, the owner's request of 2026-11-04). A chess row that runs this builder inherits it — see
// op-oxi.js's header for the reasoning.
import operatorKit from './op-oxi.js';

export default {
  chess_char_6_70_a: (bb, chess, def) => operatorKit.char_4247_oxi(bb, chess, def),
};
