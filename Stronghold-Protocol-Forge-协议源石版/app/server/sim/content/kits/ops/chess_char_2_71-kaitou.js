// server/sim/content/kits/ops/chess_char_2_71-kaitou.js — 折光 (char_499_kaitou) kit, tier 2.
// Conventions of the tier-2 kits: ../shared/tier2.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table / uniequip_table (zh_CN, this checkout's
// .cache/gamedata/excel) and PRTS 折光 / 本源术师. The chess row itself (chess_char_2_71_a, tier 2, 莱塔尼亚) is built by
// the data executor from the official act3 row chess_char_2_01_a (ID-MAP.json); the kit is keyed by the chess id.
// - Trait (本源术师) "攻击造成法术伤害，可以造成元素伤害": the profession default (professions.js, ranged arts bolt, hits
//   air units, blocks 1) plus the 凋亡损伤 the two skills attach — nothing else to do here.
// - T1 预先告知 "攻击范围内存在处于凋亡损伤爆发期间的敌方单位时，攻击力+10%" (E1 bb atk 0.10 / E2 0.18, full potential
//   0.21): an ATK buff held exactly while a targetable enemy of the CURRENT attack range carries the engine's
//   `apoptosisBurst` lock (damage.js resolveBurst: the same key 塑心 / 妮芙 / 黑键 read). It follows the skill range while a
//   skill widens it [ASSUMED: "攻击范围内" = the live range; the official ability reads the operator's attack range].
// - S1 镭射穿凿 (MANUAL, 20 s, data DEFAULT): ATK +60 % / +80 %; every attack also attaches 凋亡损伤 of 10 % of the HP
//   damage the hit dealt (bb attack@ep_damage_ratio; docs/SIM.md §7.2 "伤害N%的…损伤" = × the damage just dealt) and, on a
//   target in its 凋亡 burst, ATK × attack@extra_ep_damage_scale (30 % / 40 %) of 元素伤害 [ASSUMED: the extra damage is the
//   skill's own, so it is also dealt when the attack's splash reached the target — 本源术师 has no splash, so this cannot
//   arise; the extra 元素伤害 is dealt after the arts hit, as 黑键 MSC-Δ's rider].
// - S2 热处理变色 (MANUAL, 30 s / 35 s, data DEFAULT — his official default skill, defaultSkillIndex 1): ASPD +55 / +75 and
//   one extra attack target (text only: no blackboard key, EXTRA_TARGETS); every attack on a target in its 凋亡 burst deals
//   ATK × attack@extra_ep_damage_scale (50 % / 60 %) of 元素伤害. S2 attaches no 损伤 (its text has no 附带), so only the
//   burst bonus applies.
// - Module PRF-X 凡石 (uniequip_002_kaitou, elites carry it at equipLevel 1): trait "对处于元素爆发期间的敌人造成的伤害提升
//   至110%" (trait bb damage_scale 1.1; PRTS 备注 of the module: every damage against a unit in ITS element burst) — a
//   damage-dealt multiplier on every damage instance of hers whose target holds any of the five <element>Burst locks. The
//   element GAUGE fill (`type: 'element'`) is a 损伤, not 伤害, so it is not multiplied [ASSUMED, as 塑心's 精神逆构 is a
//   gauge multiplier instead]. The module's stages 2 / 3 only upgrade the talent (`atk` 0.23 / 0.26), which comes in
//   through the record's talent blackboard.
// - No summon, no status of her own beyond the 损伤 above.

import { num, talentBb, traitBb, skillRec, toggleBuff } from '../shared/tier1.js';
import { hasHp } from '../../../damage.js';

const S1 = 'skchr_kaitou_1';   // 镭射穿凿
const S2 = 'skchr_kaitou_2';   // 热处理变色
/** The engine's element-burst locks (damage.js resolveBurst: `<element>Burst`, flags.burstLock). */
const BURST_KEYS = Object.freeze(['burnBurst', 'neuralBurst', 'necrosisBurst', 'apoptosisBurst', 'erosionBurst']);
/** 凋亡: the official DARK gauge (constants.js ELEMENTS; `necrosis` is the legacy spare). */
const ELEMENT = 'apoptosis';
/** S2 "额外攻击1个目标" — text only, no blackboard key (the profile's own maxTargets is 1). */
const EXTRA_TARGETS = 1;

/** An enemy in ANY element burst (the module's 元素爆发期间). */
const inElementBurst = (e) => !!e && e.alive && BURST_KEYS.some((k) => e.findBuff(k));
/** An enemy in its 凋亡 burst (talent / skills). */
const inApoptosisBurst = (e) => !!e && e.alive && !!e.findBuff('apoptosisBurst');

export default {
  chess_char_2_71_a: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const tb = traitBb(chess);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const atkUp = num(t0.atk);                  // 预先告知: 0.21 at E2 full potential
    const burstMul = num(tb.damage_scale, 1);   // PRF-X: 1.1

    /** "攻击附带造成法术伤害N%的凋亡损伤": ratio × the HP damage this hit dealt. */
    const attach = (battle, unit, target, dealt, ratio) => {
      if (!(ratio > 0) || !(dealt > 0) || !hasHp(target)) return;
      battle.dealDamage(unit, target, { type: 'element', element: ELEMENT, amount: dealt * ratio, tags: ['skill', 'kaitou:ep'] });
    };
    /** "对处于凋亡损伤爆发期间的目标额外造成相当于攻击力N%的元素伤害". */
    const burstBonus = (battle, unit, target, scale, tag) => {
      if (!(scale > 0) || !hasHp(target) || !inApoptosisBurst(target)) return;
      battle.dealDamage(unit, target, { amount: unit.s.atk * scale, type: 'elemental', element: ELEMENT, canDodge: false, tags: ['skill', tag] });
    };

    return {
      skills: {
        [S1]: {
          kind: 'duration',   // duration / SP from the data (20 s; Lv4 36 SP / Lv7 33 SP)
          mods: { atkPct: num(b1.atk) },
          attack: {
            onEachHit({ battle, unit, target, dealt }) {
              attach(battle, unit, target, dealt, num(b1['attack@ep_damage_ratio']));
              burstBonus(battle, unit, target, num(b1['attack@extra_ep_damage_scale']), 'kaitou:s1');
            },
          },
        },
        [S2]: {
          kind: 'duration',   // 30 s / 35 s
          mods: { aspd: num(b2.attack_speed) },
          targeting: { maxTargets: 1 + EXTRA_TARGETS },   // targeting.maxTargets is the ABSOLUTE cap (ai.js:71)
          attack: {
            onEachHit({ battle, unit, target }) {
              burstBonus(battle, unit, target, num(b2['attack@extra_ep_damage_scale']), 'kaitou:s2');
            },
          },
        },
      },
      talents: [{
        install(battle, unit) {
          // 预先告知: ATK + while a targetable enemy of the live attack range is in its 凋亡 burst
          if (!(atkUp > 0)) return;
          toggleBuff(battle, unit, 'talent:kaitou:preempt',
            () => battle.enemiesInKeys(unit.rangeKeys || [], unit, { canHitFly: true }).some(inApoptosisBurst),
            { atkPct: atkUp });
        },
      }],
      install(battle, unit) {
        // PRF-X 凡石: every damage of hers on an enemy in an element burst ×damage_scale (the 损伤 gauge fill excepted)
        if (burstMul > 1) {
          battle.on('hit', (ctx) => {
            const t = ctx.target;
            if (ctx.source !== unit || !t || t.side !== 'enemy' || !ctx.dmg || ctx.dmg.type === 'element') return;
            if (!inElementBurst(t)) return;
            ctx.dmg.mul *= burstMul;
          }, { owner: unit, priority: 50 });
        }
      },
    };
  },
};
