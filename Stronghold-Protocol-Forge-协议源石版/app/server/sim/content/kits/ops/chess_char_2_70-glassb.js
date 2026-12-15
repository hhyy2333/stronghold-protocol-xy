// server/sim/content/kits/ops/chess_char_2_70-glassb.js — 真理 (char_195_glassb) kit, tier 2 (乌萨斯).
// Conventions of the tier-2 kits: ../shared/tier2.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table (zh_CN), the official act3 row (defaultSkillIndex 1 =
// 文学风暴, defaultUniEquipId uniequip_002_glassb), PRTS 真理 / 分支特性信息 减速者 / 减速辅助.
// - Trait 减速者 "攻击造成法术伤害，并对敌人造成短暂的停顿" (trait bb sluggish 0.8): professions.js `slower`
//   (onHitStatus sluggish, duration from the trait bb) — the engine's own rule; no kit code.
// - Module 读书笔记 (uniequip_002_glassb, ADVANCED) carries attributes only (stage 1 +80 HP / +3 ASPD, 2 +120 / +4,
//   3 +160 / +5) — data/chess.json `modules[].attr`; nothing for the kit.
// - T1 探知者 "防御力-35%，但攻击速度+18" (PHASE_2 only, so the normal form — PHASE_1 — carries no talent at all; the elite
//   has +18, potential 4 +21). A permanent self stat buff: `defPct` −0.35 (直接乘算, the official negative percentage)
//   and `aspd` +attack_speed.
// - S1 (skchr_glassb_1) 专心致志: MANUAL, time SP, 23 s (elite 26 s) — 攻击间隔大幅缩短, the blackboard's
//   `base_attack_time` −0.9 s (elite −1 s) as a FLAT change of the base attack time (kits/shared/tier1.js `batMod`).
// - S2 (skchr_glassb_2) 文学风暴: MANUAL, time SP, 22 s (elite 25 s) — ATK +atk%, 攻击范围扩大 (the record's own skill
//   range x-2, `skills[].rangeGrid`), 额外攻击两个目标 (`attack@max_target` 3 ⇒ maxTargets 3).

import { num, talentBb, skillRec, batMod, statBuff } from '../shared/tier1.js';

const S1 = 'skchr_glassb_1';
const S2 = 'skchr_glassb_2';

export default {
  chess_char_2_70_a: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const grid = skillRec(chess, S2)?.rangeGrid ?? null;
    return {
      skills: {
        [S1]: { kind: 'duration', mods: { batPct: batMod(b1.base_attack_time, chess) } },
        [S2]: {
          kind: 'duration',
          mods: { atkPct: num(b2.atk) },
          targeting: {
            ...(grid ? { rangeGrid: grid } : {}),
            maxTargets: Math.max(1, Math.floor(num(b2['attack@max_target'], 1))),
          },
        },
      },
      install(battle, unit) {
        // 探知者: DEF −35 %, ASPD +18 (elite +18; the normal form has the talent locked)
        statBuff(battle, unit, 'talent:glassb', { defPct: num(t0.def), aspd: num(t0.attack_speed) });
      },
    };
  },
};
