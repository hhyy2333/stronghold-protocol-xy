// server/sim/content/kits/ops/chess_char_2_72-liesel.js — 复奏 (char_4031_liesel) kit, tier 2.
// Conventions of the tier-2 kits: ../shared/tier2.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table / uniequip_table (zh_CN, this checkout's
// .cache/gamedata/excel), PRTS 复奏 / 扩散术师, and the profession row of docs/SIM.md §8 (扩散术师 splash 1.1 tiles at full
// damage). The chess row (chess_char_2_72_a, tier 2, 莱塔尼亚) is built by the data executor from the official act3 row
// chess_char_2_07_a (ID-MAP.json); the kit is keyed by the chess id, the operator's official default skill is S2
// (defaultSkillIndex 1).
// - Trait (扩散术师) "攻击造成群体法术伤害": the profession (professions.js splashcaster: 1.1-tile splash around the struck
//   target at full damage, hits air units, blocks 1) — nothing of it in this kit.
// - T1 执棒素养 "攻击溅射范围内有大于或等于3个敌人时，使当次攻击造成的伤害提升至110%" (E1 1.10 / E2 1.20, full potential
//   1.25; bb damage_scale, min_target_cnt 3): counted per attack, in the splash area of the attack's MAIN target (中点判定,
//   the same radius the splash itself uses), at the attack's start (`beforeAttack`) — every damage instance of that attack
//   (main + splash) ×damage_scale, as "当次攻击造成的伤害" says [ASSUMED: the count is taken before the hits resolve; an
//   enemy felled by the main hit still counted, the official roll is per attack]. Her own element damage does not exist, so
//   no other instance is affected.
// - S1 合奏起拍 (AUTO, instant / 可充能 1 at Lv4, 2 at Lv7 — the data's maxChargeTime; SP 9 / 8): the next attack's splash area
//   is enlarged and it deals attack@atk_scale × ATK arts (150 % / 180 %). The enlarged radius is not in the blackboard:
//   1.5 tiles [ASSUMED, the same constant as 迷迭香 S2's "溅射范围扩大" (kits/ops/chess_char_6_12-rosmon.js); PRTS
//   溅射半径一览 documents no row for it].
// - S2 直到终曲 (MANUAL, instant, SP 15 / 13): enlarged splash and immediately atk_scale × ATK (130 % / 160 %) arts to up to
//   max_target_cnt (3) targets of her attack range — the best of them in her target order [ASSUMED: the official selector is
//   not in the data, the engine's 仇恨值 order is used, as for every multi-target skill] — each hit splashing at full damage
//   over the enlarged radius (扩散术师 splash), and every enemy hit (splash included) then taking
//   liesel_s_2[dot].atk_scale × ATK (15 % / 30 %) arts per second for liesel_s_2[dot].duration (6 s). One damage instance
//   per enemy (the primaries are not hit twice by each other's splash). The DoT's first tick lands one second after the
//   cast [ASSUMED: PRTS prints "每秒受到", no landing offset]; it belongs to the enemies, so it outlives her.
// - Module SPC-Y “暮约” (uniequip_002_liesel): trait "部署费用减少" (a stat, data) and, from stage 2, an upgraded 执棒素养
//   (damage_scale 1.30 / 1.35) — both come in through the record's stats and talent blackboard, nothing to code.

import { num, talentBb, skillRec, enemiesInGrid } from '../shared/tier1.js';
import { hasHp } from '../../../damage.js';

const S1 = 'skchr_liesel_1';   // 合奏起拍
const S2 = 'skchr_liesel_2';   // 直到终曲
/** 扩散术师 splash (docs/SIM.md §8, PRTS 溅射半径一览): 1.1 tiles at full damage. */
const SPLASH = 1.1;
/** "溅射范围扩大" — [ASSUMED] 1.5 tiles, no key in the data (the 迷迭香 S2 constant of this repository). */
const WIDE_SPLASH = 1.5;
/** Charges: the data's maxChargeTime (S1) rather than a guess. */
const kindOf = (rec) => ((num(rec?.maxChargeTime, 1) > 1) ? 'charges' : 'instant');

export default {
  chess_char_2_72_a: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const r1 = skillRec(chess, S1);
    const r2 = skillRec(chess, S2);
    const b1 = r1?.bb ?? {};
    const b2 = r2?.bb ?? {};
    const dmgScale = Math.max(1, num(t0.damage_scale, 1));
    const needCnt = Math.max(1, Math.floor(num(t0.min_target_cnt, 3)));
    /** The splash radius the attack currently uses (its own skill may widen it). */
    const splashOf = (unit) => {
      const id = unit.skill?.active ? unit.skill.id : null;
      return (id === S1 || id === S2) ? WIDE_SPLASH : SPLASH;
    };

    return {
      skills: {
        [S1]: {
          kind: kindOf(r1),
          attack: { atkScale: num(b1.atk_scale, 1), splashRadius: WIDE_SPLASH },
        },
        [S2]: {
          kind: 'instant',
          onStart({ battle, unit }) {
            const scale = num(b2.atk_scale, 1);
            const maxN = Math.max(1, Math.floor(num(b2.max_target_cnt, 3)));
            const primaries = enemiesInGrid(battle, unit, null, { n: maxN });
            if (!primaries.length) return;
            // one instance per enemy: the primaries are not hit twice by each other's splash
            const hit = new Set(primaries);
            for (const p of primaries) for (const e of battle.foesInRadius(p.x, p.y, WIDE_SPLASH, true)) hit.add(e);
            for (const e of hit) {
              if (!e.alive) continue;
              battle.dealDamage(unit, e, {
                amount: unit.s.atk * scale, type: 'arts', isSkill: true,
                isSplash: primaries.indexOf(e) < 0, tags: ['skill', 'liesel:s2'],
              });
            }
            for (const p of primaries) battle.fx('zone', { x: p.x, y: p.y, radius: WIDE_SPLASH, dur: 0.4, id: unit.id, skill: 'liesel_2' });
            // 每秒受到 atk_scale % of her ATK, liesel_s_2[dot].duration s
            const per = num(b2['liesel_s_2[dot].atk_scale']);
            const dur = Math.max(1, Math.round(num(b2['liesel_s_2[dot].duration'], 6)));
            if (!(per > 0)) return;
            const victims = [...hit];
            let n = 0;
            // owned by the enemies, not by her: the DoT outlives her (as its official wording has no owner condition)
            battle.every(1, (b, sc) => {
              n += 1;
              for (const e of victims) {
                if (!e.alive || !hasHp(e)) continue;
                b.dealDamage(unit, e, { amount: unit.s.atk * per, type: 'arts', isSkill: true, canDodge: false, tags: ['skill', 'dot', 'liesel:dot'] });
              }
              if (n >= dur) sc.cancel();
            });
          },
        },
      },
      talents: [{
        install(battle, unit) {
          // 执棒素养: ≥ min_target_cnt enemies in the splash area of the attack's main target ⇒ the whole attack ×damage_scale
          if (!(dmgScale > 1)) return;
          battle.on('beforeAttack', (ctx) => {
            if (ctx.attacker !== unit) return;
            const main = Array.isArray(ctx.targets) ? ctx.targets[0] : null;
            const r = splashOf(unit);
            const n = main && main.side === 'enemy' ? battle.foesInRadius(main.x, main.y, r, true).length : 0;
            unit.mem.lieselScale = n >= needCnt ? dmgScale : 1;
          }, { owner: unit });
          battle.on('hit', (ctx) => {
            const s = num(unit.mem.lieselScale, 1);
            // the attack's own instances only (`isAttack`: main + splash of an attack, never an instant skill's or a DoT's)
            if (ctx.source !== unit || !(s > 1) || !ctx.dmg || !ctx.dmg.isAttack || ctx.dmg.type === 'element') return;
            ctx.dmg.mul *= s;
          }, { owner: unit, priority: 50 });
        },
      }],
    };
  },
};
