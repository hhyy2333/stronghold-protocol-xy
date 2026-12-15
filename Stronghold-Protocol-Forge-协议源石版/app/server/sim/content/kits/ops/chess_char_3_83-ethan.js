// server/sim/content/kits/ops/chess_char_3_83-ethan.js — 伊桑 (char_355_ethan) kit, tier 3.
// Conventions of the tier-3 kits: ../shared/tier3.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table / uniequip_table (zh_CN, this checkout's
// .cache/gamedata/excel) and PRTS 伊桑 / 潜伏者. The chess row (chess_char_3_83_a, tier 3) is built by the data layer
// (tools/act3-bonds.mjs); 伊桑's official default skill is index 1 = S2 十字悬挂, so the "skill" spec below is S2.
// - Trait (潜伏者) "不阻挡敌人，不容易被攻击，且拥有50%的物理闪避与法术闪避": the profession (professions.js stalker:
//   allInRange + installStalker — dodgePhys / dodgeArts from the trait bb prob, taunt −1) — nothing of it here. AMB-X
//   adds "攻击范围内所有敌人移动速度-20%" (move_speed −0.2): a short refreshed mod on every enemy of her range, the
//   way 霍尔海雅 / 烛煌 run their module auras.
// - T1 缠绕 "攻击时有25%的几率使目标束缚2秒" (E1 3 s; AMB-X stage 2 keeps 25 %, stage 3 28 %; bb prob / frozen_duration):
//   one roll per attack of the enemies it hit — the attack's targets all take the 束缚 when it lands ("使目标束缚")
//   [ASSUMED: a single roll for the whole attack, not one per victim; the text names one 几率 for the attack].
// - S1 花式回旋 (PASSIVE, no SP): "普通攻击时对击中目标额外造成每秒attack@poison_damage的法术伤害，持续attack@duration
//   秒" — every normal attack puts a per-second arts DoT on the enemies it hit (55 / 70 a second for 3 s / 4 s). Each
//   second is its own damage instance, tagged 'ethanPoison'; a later attack extends the DoT ("持续N秒" restarts), it
//   does not stack a second one — the line names one 每秒 value, and PRTS prints no stacking [ASSUMED: a refresh, not
//   a second DoT; and the tick belongs to the enemy, so it outlives her ("额外造成…伤害" has no owner condition)].
// - S2 十字悬挂 (MANUAL, duration 22 / 24 s, time SP 25): ATK +atk and the talent's chance ×talent_scale (2.0 normal,
//   2.5 elite), i.e. 50 % / 62.5 % against the module's own base.
// - Auto-cast trigger: the data's (tools/build-data.mjs resolveTrigger); S1 is PASSIVE (no cast), S2 is MANUAL on the
//   basic strategy with no 技能范围 of its own, so it stays DEFAULT.

import { num, talentBb, traitBb, altSkills, defOf, alive } from '../shared/tier3.js';

const S1 = 'skchr_ethan_1';   // 花式回旋
const S2 = 'skchr_ethan_2';   // 十字悬挂
/** The module's "攻击范围内所有敌人移动速度-20%" refresh interval (a short buff, re-applied while it stands in range). */
const SLOW_IV = 0.25;

export default {
  chess_char_3_83_a: (bb, chess, def) => {
    const d = defOf(chess, def);
    const t0 = talentBb(d, 0);
    const tb = traitBb(d);
    const probBase = num(t0.prob, 0.25);
    const bindDur = num(t0.frozen_duration, 2);
    const slow = Math.abs(num(tb.move_speed));
    /** The running S2's talent_scale (1 when another skill is selected). */
    const scaleNow = (unit) => (unit.skill && unit.skill.active && unit.skill.id === S2 ? num(bb.talent_scale, 1) : 1);

    /** 花式回旋's per-second poison on one enemy (the skill it belongs to decides the numbers). */
    const poison = (battle, unit, e, per, dur) => {
      if (!e || !e.alive || e.side !== 'enemy' || !(per > 0) || !(dur > 0)) return;
      battle.addBuff(e, {
        key: 'ethan:poison', duration: dur, interval: 1, refresh: 'extend', source: unit, visible: true,
        onTick: ({ unit: x }) => {
          if (!x.alive) return;
          battle.dealDamage(unit, x, { amount: per, type: 'arts', canDodge: false, tags: ['skill', 'dot', 'ethanPoison'] });
        },
      });
    };
    const poisonOf = (record) => {
      const per = num(record?.bb?.['attack@poison_damage']);
      const dur = num(record?.bb?.['attack@duration']);
      return (battle, unit, targets) => {
        if (!(per > 0) || !(dur > 0)) return;
        for (const e of targets || []) poison(battle, unit, e, per, dur);
      };
    };

    return {
      skill: {
        kind: 'duration',
        mods: { atkPct: num(bb.atk) },
      },
      skills: altSkills(chess, d, bb, {
        [S1]: (s) => ({
          kind: 'passive',
          onAttack({ battle, unit, targets }) { poisonOf(s)(battle, unit, targets); },
        }),
      }),
      install(battle, unit) {
        // 缠绕: one roll per attack, the 束缚 on every enemy that attack hit
        battle.on('attack', (ctx) => {
          if (ctx.attacker !== unit) return;
          const chance = Math.min(1, probBase * scaleNow(unit));
          if (!(chance > 0) || !(bindDur > 0)) return;
          const list = (ctx.targets || []).filter((t) => t && t.alive && t.side === 'enemy');
          if (!list.length || !battle.rng.chance(chance)) return;
          for (const e of list) if (e.alive) battle.applyStatus(e, 'bind', { duration: bindDur, source: unit });
        }, { owner: unit, priority: 10 });
        // AMB-X: "攻击范围内所有敌人移动速度-20%"
        if (slow > 0) {
          const mul = Math.max(0, 1 - slow);
          battle.every(SLOW_IV, () => {
            if (!alive(unit)) return;
            for (const e of battle.enemiesInKeys(unit.rangeKeys, unit, { canHitFly: true })) {
              if (!e.alive) continue;
              battle.addBuff(e, { key: 'ethan:slow', duration: SLOW_IV + 0.1, refresh: 'extend', mods: { moveMul: mul }, source: unit, visible: true });
            }
          }, { owner: unit, immediate: true });
        }
      },
    };
  },
};
