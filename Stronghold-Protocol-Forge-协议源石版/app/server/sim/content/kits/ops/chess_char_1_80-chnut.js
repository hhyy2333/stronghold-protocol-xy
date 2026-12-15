// server/sim/content/kits/ops/chess_char_1_80-chnut.js — 褐果 (char_4041_chnut) kit, tier 1 (【聚合】docShip act3 chess).
// Conventions of the tier-1 kits: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// The official act3 V3_1 row (tools/act3-bonds.mjs ACT3_NEW_CHESS, identifier 312/313): tier 1, PRESET, defaultSkillIndex 0
// (S1 skchr_chnut_1), defaultUniEquipId uniequip_002_chnut (WDM-X 地上巡旅纪念灯), bonds [docShip]. No 自选 kit of 褐果
// exists (he is not an owned 6★), so this file is the operator's one implementation.
// Sources: character_table / skill_table (zh_CN, as built into data/chess.json — normal Lv4 / elite Lv7) and PRTS 褐果.
// - Trait 行医 "恢复友方单位生命，并回复相当于攻击力50%的元素损伤（可以回复未受伤友方单位的元素损伤）": the profession
//   (professions.js wandermedic: heal single + elementHealRatio = trait.bb ep_heal_ratio — 0.5 normal / 0.6 elite), and the
//   engine's heal selection already takes an uninjured ally whose element gauge is filled (injuredAlliesInKeys's third
//   argument). The trait's own 1× recovery happens inside an attack heal (ai.js doHeal); a skill's own cast heal does not
//   go through doHeal, so it brings the whole amount itself.
// - T1 脚踏实地 "治疗地面单位，元素损伤回复量提高20%" (elite 23%; bb ep_heal_scale 1.13 / 1.23): a heal of hers to a GROUND
//   ally recovers ep_heal_scale × the trait's ratio — the kit adds ratio × ATK × (ep_heal_scale − 1) beside what the
//   profession recovered. A top-up heal the skills make for their own multiplier carries `chnutTopUp` and is left out
//   (those paths scale their own part by ep_heal_scale themselves).
// - S1 skchr_chnut_1 (MANUAL, data DEFAULT — a heal skill: cast when an injured ally is in range): "立即进行一次治疗，并且
//   该次治疗元素损伤回复量提升至200%" (elite 250%, bb trait_scale), 可充能1次 / 2次 (data maxChargeTime; charges are paid
//   one per cast, AUTO_OP_COOLDOWN 3 s apart). The cast heals at once — not on the next attack: the most injured ally of her
//   range (an element-filled one included), ATK × 100 % life, its element recovery trait_scale × the trait's ratio (and
//   × 脚踏实地的 ep_heal_scale on a ground target). [ASSUMED] the heal amount is the ordinary one (the data carries no
//   heal_scale key for this skill).
// - S2 skchr_chnut_2 (MANUAL, data DEFAULT, 30 s / elite 35 s): "攻击范围缩小，攻击速度+90，连续治疗同一目标时，治疗量和
//   元素损伤回复量提高至120%" (elite +100 / 135 %): her range becomes the skill's own grid (3-2, [[0,0],[0,1],[0,2],[0,3]]),
//   ASPD +attack_speed; when an attack heals the SAME ally the previous attack healed (consecutive — any other target in
//   between resets it, the `beforeAttack` handler), that heal and its element recovery are ×attack@heal_continuously_scale.
//   The engine heals the amount it computed before the hit reaches the kit, so the kit heals the difference in the skill's
//   `onHit` [ASSUMED: the engine has no heal-multiplier hook — the same top-up idiom as 哈洛德
//   ops/chess_char_2_05-harold.js].
// Every number comes from the record's own blackboards, so the normal (_a) and the elite (_b) row resolve on their own.

import { num, talentBb, traitBb, skillRec, skillBbOf } from '../shared/tier1.js';

const S1 = 'skchr_chnut_1';
const S2 = 'skchr_chnut_2';
/** The heal of a 行医's attack is its ATK × 100 % (professions.js wandermedic carries no atkScale / healScale of its own). */
const HEAL_SCALE = 1;

/** A ground ally: 脚踏实地 speaks of 地面单位 ("治疗地面单位") — never a 起飞 / levitated / flying one. */
const isGround = (a) => !!(a && a.ground && !a.isFlying);

export default {
  chess_char_1_80_a: (bb, chess) => {
    const ratio = num(traitBb(chess).ep_heal_ratio, 0.5);        // 行医: 相当于攻击力N%的元素损伤
    const epScale = num(talentBb(chess, 0).ep_heal_scale, 1);    // 脚踏实地: 地面单位的元素损伤回复量 ×
    const s1 = skillRec(chess, S1), s2 = skillRec(chess, S2);
    const b1 = skillBbOf(chess, S1), b2 = skillBbOf(chess, S2);
    const traitScale = Math.max(1, num(b1.trait_scale, 1));      // S1: 元素损伤回复量提升至N倍
    const repeatScale = Math.max(1, num(b2['attack@heal_continuously_scale'], 1));
    const skillOn = (unit, id) => !!(unit.skill && unit.skill.active && unit.skill.id === id);
    /** Element recovery of `mult` × the trait's ratio (1 = the trait's own), the 脚踏实地 bonus included on a ground target. */
    const elementRecover = (battle, unit, target, mult) => {
      if (!target || target.side !== 'ally' || !(ratio > 0) || !(mult > 0)) return;
      const amount = unit.s.atk * ratio * mult * (isGround(target) ? epScale : 1);
      if (amount > 0) battle.reduceElement(target, amount);
    };
    return {
      skills: {
        [S1]: {
          // 可充能N次 (data maxChargeTime 1 / 2) — the cast is a heal of its own, never a "next attack"
          kind: (s1?.maxCharges ?? 1) > 1 ? 'charges' : 'instant',
          heal: true,
          onStart({ battle, unit }) {
            const target = battle.injuredAlliesInKeys(unit.rangeKeys, unit, true)[0];
            if (!target) return;
            battle.heal(unit, target, unit.s.atk * HEAL_SCALE, { chnutTopUp: true });
            elementRecover(battle, unit, target, traitScale);
            battle.fx('heal', { x: target.x, y: target.y, id: target.id });
          },
        },
        [S2]: {
          kind: 'duration', heal: true,
          mods: { aspd: num(b2.attack_speed) },
          targeting: s2?.rangeGrid ? { rangeGrid: s2.rangeGrid } : undefined,   // "攻击范围缩小"
          // 连续治疗同一目标: the engine's heal has already landed — the top-up makes it ×scale
          onHit({ battle, unit, target, heal }) {
            if (!target || !(heal > 0) || !unit.mem.chnutRepeat || !(repeatScale > 1)) return;
            battle.heal(unit, target, heal * (repeatScale - 1), { chnutTopUp: true });
            elementRecover(battle, unit, target, repeatScale - 1);
          },
        },
      },
      talents: [
        { install(battle, unit) { // 脚踏实地: the element recovery of a heal to a ground ally ×ep_heal_scale
          if (!(epScale > 1) || !(ratio > 0)) return;
          battle.on('heal', (c) => {
            if (c.source !== unit || !c.target || c.opts?.chnutTopUp || !isGround(c.target)) return;
            battle.reduceElement(c.target, unit.s.atk * ratio * (epScale - 1));
          }, { owner: unit });
        } },
        { install(battle, unit) { // S2's "连续治疗同一目标": this attack's patient vs the previous attack's
          battle.on('beforeAttack', (c) => {
            if (c.attacker !== unit || !skillOn(unit, S2)) return;
            const t = (c.targets ?? [])[0] ?? null;
            unit.mem.chnutRepeat = !!t && t === unit.mem.chnutPrev;
            unit.mem.chnutPrev = t;
          }, { owner: unit });
          battle.on('deploy', (c) => { if (c.unit === unit) { unit.mem.chnutPrev = null; unit.mem.chnutRepeat = false; } }, { owner: unit });
        } },
      ],
    };
  },
};
