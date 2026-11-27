// server/sim/content/kits/ops/chess_char_6_80-haruka.js — 遥 (char_4202_haruka) kit, tier 6 (【聚合】docShip act3 chess).
// Conventions of the tier-6 kits: ../shared/tier6.js; kit contract and rules: ../README.md.
//
// The official act3 V3_1 row (tools/act3-bonds.mjs ACT3_NEW_CHESS, identifier 318/319): tier 6, PRESET, defaultSkillIndex 1
// (S2 skchr_haruka_2 幽隙栖萤), defaultUniEquipId uniequip_002_haruka (BLS-Y 迟来的纪念 — equipLevel 1 on the elite, 3 on the
// 自选 tier-6 pick), bonds [docShip, miraShip].
//
// One character, one implementation (README.md "One character, one implementation"): the 自选 kit `op-haruka.js` already
// authors all three skills, both talents (浮光泡影 / 扶摇花火 — the bubble buff, its break and its heal) and her module — this
// chess row runs that same builder, so the two registries (the chess key and the 自选 charId key) can never drift apart.
// Everything the kit reads comes from the record the battle composes (bb / talents / trait.bb / module), so the row's level,
// potential and module stage resolve on their own; test/content/op_haruka.test.js covers the numbers.
import operatorKit from './op-haruka.js';

export default {
  chess_char_6_80_a: (bb, chess, def) => operatorKit.char_4202_haruka(bb, chess, def),
};
