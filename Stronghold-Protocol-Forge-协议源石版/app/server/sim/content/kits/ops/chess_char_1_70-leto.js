// server/sim/content/kits/ops/chess_char_1_70-leto.js — 烈夏 (char_194_leto) kit, tier 1 (乌萨斯).
// Conventions of the tier-1 kits: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table (zh_CN, .cache/gamedata/excel), the official act3 row
// (.scratch/act3-bonds-contract/official-rows.json: defaultSkillIndex 1 = 一呼百应, defaultUniEquipId
// uniequip_002_leto), PRTS 烈夏 / 分支特性信息 领主.
// - Trait 领主 "可以进行远程攻击，但此时攻击力降低至80%" (trait bb atk_scale 0.8): professions.js `lord` (rangedScale) —
//   the engine's own rule, block 2, canHitFly; no kit code.
// - Module 旧衣服 (uniequip_002_leto, ADVANCED) carries attributes only (stage 1 +40 ATK / +25 DEF, 2 +52 / +39,
//   3 +59 / +50) — data/chess.json `modules[].attr`; no trait override, no talent change, nothing for the kit.
// - T1 学生自治团 "开启技能时，【乌萨斯学生自治团】干员攻击速度+10，持续至技能结束" (PHASE_1 +10, PHASE_2 +21; potential 4
//   +3): every activation of a 学生自治团 operator (herself included) grants that operator `attack_speed` for as long as
//   its skill runs — refresh 直接加算 (a buff `aspd`), one instance per unit (key per unit, so two operators' skills do
//   not cancel each other). The faction is character_table `teamId: 'student'` (character_table carries no team in a
//   chess record, so the code names are listed): 古米 196_sunbr, 凛冬 115_headbr, 烈夏 194_leto, 苦艾 405_absin,
//   真理 195_glassb, 早露 197_poca, 怒潮凛冬 1051_headb2. [ASSUMED] PRTS gives no 备注 for this talent: "开启技能时" is
//   read as the activating operator itself (not every ally), and the ASPD window as that skill's own duration.
// - S1 (skcom_quickattack[3]) 迅捷打击·γ型: MANUAL, time SP, 35 s — ATK +atk%, ASPD +attack_speed (bb).
// - S2 (skchr_leto_2) 一呼百应: MANUAL, time SP, 25 s — ATK +atk%, 额外攻击一个目标 (attack@max_target 2 ⇒ maxTargets 2),
//   远程攻击不再降低攻击力 (the 领主 ranged penalty removed while it runs: `attack.dmgMul` = 1, melee already 1), and
//   "立刻使技能就绪的【乌萨斯学生自治团】干员同时开启技能": every other 学生自治团 operator whose SP is full (its skill
//   ready, not active) activates it at once. [ASSUMED] "技能就绪" = its SP bar full (`skill.sp >= skill.spCost`), cast
//   through SkillRuntime.activate ('talent') so its own trigger / cost / cooldown rules still apply; PRTS gives no note.

import { num, talentBb, skillRec } from '../shared/tier1.js';

const S1 = 'skcom_quickattack[3]';
const S2 = 'skchr_leto_2';

/** 【乌萨斯学生自治团】 (character_table `teamId: 'student'`) — the faction her talent and S2 name. */
const STUDENTS = new Set([
  'char_196_sunbr', 'char_115_headbr', 'char_194_leto', 'char_405_absin', 'char_195_glassb', 'char_197_poca', 'char_1051_headb2',
]);
const isStudent = (u) => !!u && u.side === 'ally' && STUDENTS.has(u.def?.charId);

export default {
  chess_char_1_70_a: (bb, chess) => {
    const aspd = num(talentBb(chess, 0).attack_speed);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    return {
      skills: {
        [S1]: { kind: 'duration', mods: { atkPct: num(b1.atk), aspd: num(b1.attack_speed) } },
        [S2]: {
          kind: 'duration',
          mods: { atkPct: num(b2.atk) },
          targeting: { maxTargets: Math.max(1, Math.floor(num(b2['attack@max_target'], 1))) },
          attack: { dmgMul: () => 1 }, // 远程攻击不再降低攻击力 (领主 rangedScale 0.8 → 1; melee is 1 anyway)
          onStart({ battle, unit }) {
            for (const a of battle.allyUnits) {
              if (a === unit || !a.alive || !a.deployed || !isStudent(a)) continue;
              const sk = a.skill;
              if (!sk || sk.noSkill || sk.active || sk.sp + 1e-9 < sk.spCost) continue;
              sk.activate('talent');
            }
          },
        },
      },
      talents: [{
        install(battle, unit) {
          if (!(aspd > 0)) return;
          const keyOf = (u) => `talent:leto:studentAspd:${u.id}`;
          battle.on('skillStart', ({ unit: u, skill }) => {
            if (!isStudent(u) || !skill) return;
            const dur = Number.isFinite(skill.timeLeft) && skill.timeLeft > 0 ? skill.timeLeft : 0;
            if (!(dur > 0)) return;
            battle.addBuff(u, { key: keyOf(u), duration: dur, mods: { aspd }, source: unit, tags: ['talent'] });
          }, { owner: unit });
          battle.on('skillEnd', ({ unit: u }) => { if (isStudent(u)) battle.removeBuff(u, keyOf(u)); }, { owner: unit });
        },
      }],
    };
  },
};
