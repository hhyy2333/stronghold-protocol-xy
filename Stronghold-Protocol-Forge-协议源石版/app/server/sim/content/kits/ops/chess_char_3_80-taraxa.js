// server/sim/content/kits/ops/chess_char_3_80-taraxa.js — 风絮 (char_4222_taraxa) kit, tier 3 (【聚合】docShip act3 chess).
// Conventions of the tier-3 kits: ../shared/tier3.js; kit contract and rules: ../README.md.
//
// The official act3 V3_1 row (tools/act3-bonds.mjs ACT3_NEW_CHESS, identifier 314/315): tier 3, PRESET, defaultSkillIndex 1
// (S2 skchr_taraxa_2), defaultUniEquipId null — no module at either stage, bonds [yanShip, docShip]. No 自选 kit of 风絮
// exists (she is not an owned 6★), so this file is the operator's one implementation.
// Sources: character_table / skill_table (zh_CN, as built into data/chess.json — normal Lv4 / elite Lv7) and PRTS 风絮.
// - Trait 守望者 "恢复友方单位生命，并且可以起飞" (the class trait, as 凯尔希·思衡托's ops/op-kalts2.js): the MEDIC profile
//   (one heal per attack on the lowest-HP-ratio injured ally of her y-6) and 起飞 — here only while a skill that says
//   「立刻起飞」 runs, not from her deployment: the skill flags `liftoff` (no ground enemy blocks her or selects her —
//   Battle._blockerFor / targeting.js evadesGround) and `blockFly` (she blocks flyers at the air radius), as 蒂比
//   ops/chess_char_2_13-tippi.js. She stays a ground unit on her tile (PRTS 行动方式 "起飞的干员仍然是地面单位").
// - T1 定风絮 "攻击范围内飞行的友方单位获得12%庇护，阻挡数+1" (full potential — the row carries the PHASE_2 / 潜力4 entry;
//   elite same): every ally of her CURRENT attack range that is airborne — a 起飞 operator (flag `liftoff`: her own skills,
//   蒂比, 凯尔希·思衡托) or a flying unit (Unit.isFlying) — holds 庇护 damage_resistance (phys / arts taken ×(1 − v), the
//   shared PROTECT effect: 同名效果取最高) and block count +block_cnt, refreshed every 0.5 s for a tick and a half.
//   [ASSUMED] "飞行" = 起飞 / 空中单位: the data carries no key for which units count.
// - S1 skchr_taraxa_1 (MANUAL, data DEFAULT — a heal skill: cast as she is about to heal, 43 s / elite 45 s): "立刻起飞，
//   攻击间隔大幅度缩短，每次随机回复攻击范围内已受伤的一名单位相当于攻击力45%的生命" (elite 50 %): takes off, her attack
//   interval ×(1 − 0.8) (bb attack@base_attack_time 0.2 with "攻击间隔…缩短" = the new interval ratio, shared/tier1.js
//   batMod: 2.85 s → 0.57 s), every attack heals one injured ally of her range for ATK × attack@heal_scale. [ASSUMED] The
//   heal target: the engine heals the lowest-HP-ratio injured ally (its heal selector); the text says 随机 — the official
//   pick is random among the injured ones and the engine has no random heal selector.
// - S2 skchr_taraxa_2 (MANUAL, data DEFAULT, 22 s / elite 25 s): "立刻起飞，攻击力+80%，可以额外治疗一名起飞的干员，治疗
//   目标时对目标周围的至多2名单位造成攻击力40%的治疗效果" (elite +105 %, 50 %): takes off, ATK +attack@atk, heals one more
//   ally per attack (targeting.maxTargets 2 — [ASSUMED] the extra patient is preferred to be a 起飞 one: the official
//   "可以额外治疗一名起飞的干员" restricts that one target, the kit orders a 起飞 ally first among the injured and otherwise
//   takes the ordinary second one), and every healed target splashes a heal of attack@heal_scale_2 × ATK on at most
//   attack@splash_num (2) allies around it — radius 1.5 ("周围", shared/tier1.js RING1) [ASSUMED: the data has no radius key].

import { COLS } from '../../../constants.js';
import { num, talentBb, skillRec, skillBbOf, holdProtect, up, RING1, batMod } from '../shared/tier1.js';

const S1 = 'skchr_taraxa_1';
const S2 = 'skchr_taraxa_2';
/** 起飞 of both skills (gamedata_const ba.liftoff; 蒂比 / 凯尔希·思衡托 use the same pair). */
const LIFTOFF_FLAGS = Object.freeze({ blockFly: true, liftoff: true });
/** The talent aura's refresh period, and how long one grant holds (a tick and a half past the next refresh). */
const AURA_IV = 0.5;
const AURA_HOLD = 0.6;
const PROTECT_KEY = 'talent:taraxa:protect';

/** Airborne ally: 起飞 (flag liftoff) or a flying unit. */
const airborne = (a) => !!(a && (a.s?.flags?.liftoff || a.isFlying));

/** Take-off: the ground enemies she blocked walk on (蒂比 ops/chess_char_2_13-tippi.js). */
function takeOff({ battle, unit }) {
  battle.releaseBlocked(unit);
  battle.fx('takeoff', { x: unit.x, y: unit.y, id: unit.id });
}
/** Landing: the flyers she held are released. */
function land({ battle, unit }) {
  battle.releaseBlocked(unit);
}

export default {
  chess_char_3_80_a: (bb, chess) => {
    const t = talentBb(chess, 0);                                  // 定风絮: damage_resistance, block_cnt
    const s1 = skillRec(chess, S1);
    const b1 = skillBbOf(chess, S1), b2 = skillBbOf(chess, S2);
    const dr = num(t.damage_resistance), blockAdd = num(t.block_cnt);
    const splashN = Math.max(0, Math.floor(num(b2['attack@splash_num'])));
    const splashScale = num(b2['attack@heal_scale_2']);
    const skillOn = (unit, id) => !!(unit.skill && unit.skill.active && unit.skill.id === id);

    /** S2's 治疗目标时: a heal of attack@heal_scale_2 × ATK on up to splash_num allies around `target`. */
    function splashHeal(battle, unit, target) {
      if (!(splashN > 0) || !(splashScale > 0) || !target) return;
      const around = battle.alliesInRadius(target.x, target.y, RING1)
        .filter((a) => a !== target && battle.allySelectable(a, unit) && a.hpRatio < 1);
      const n = Math.min(splashN, around.length);
      for (let i = 0; i < n; i++) {
        const a = around[i];
        battle.heal(unit, a, unit.s.atk * splashScale);
        battle.fx('heal', { x: a.x, y: a.y, id: a.id });
      }
    }

      // 默认技能（defaultSkillIndex 1）也必须有 `skill`：只写 `skills` 时**默认形态**拿不到 spec
      // （engine 的 u.skill.spec 为空 ⇒ 技能放不出来；test 的「has a skill spec」也读它）。
      // `skills[S2]` 仍是运行时按选中技能取的那份（content/index.js selectSkillSpec）。
      const specs = {
        [S1]: {
          kind: 'duration',
          heal: true,                                            // the data's DEFAULT trigger: an injured ally in range
          mods: { batPct: batMod(b1['attack@base_attack_time'], chess, s1?.desc ?? '') },
          flags: LIFTOFF_FLAGS,
          attack: { dmgType: 'heal', heal: { mode: 'single' }, healScale: num(b1['attack@heal_scale'], 1) },
          onStart: takeOff,
          onEnd: land,
        },
        [S2]: {
          kind: 'duration',
          heal: true,
          mods: { atkPct: num(b2['attack@atk']) },
          flags: LIFTOFF_FLAGS,
          targeting: { maxTargets: 2 },                          // 可以额外治疗一名起飞的干员
          attack: { dmgType: 'heal', heal: { mode: 'single' }, healScale: num(b2['attack@heal_scale'], 1) },
          // a heal's onHit is the SPEC's (ai.js doHeal calls u.skill.spec.onHit — not the attack-level one): 治疗目标时
          onHit({ battle, unit, target }) { if (target) splashHeal(battle, unit, target); },
          onStart: takeOff,
          onEnd: land,
        },
      };
    return {
      // 默认技能（defaultSkillIndex 1）也必须有 `skill`：只写 `skills` 时**默认形态**拿不到 spec
      // （engine 的 u.skill.spec 为空 ⇒ 技能放不出来；test 的「has a skill spec」也读它）。
      skill: specs[S2],
      skills: specs,
      talents: [
        { install(battle, unit) { // 定风絮: airborne allies in her range hold 庇护 damage_resistance and blockCnt +block_cnt
          if (!(dr > 0) && !(blockAdd > 0)) return;
          battle.every(AURA_IV, () => {
            if (!up(unit) || !unit.rangeKeySet) return;
            for (const a of battle.alliesFor(unit)) {
              if (!airborne(a) || a.hidden) continue;
              if (!unit.rangeKeySet.has(a.tileR * COLS + a.tileC)) continue;
              if (dr > 0) holdProtect(battle, a, dr, AURA_HOLD, unit);
              if (blockAdd > 0) {
                const cur = a.findBuff(PROTECT_KEY);
                if (cur && cur.source !== unit && num(cur.data?.v) > blockAdd && cur.timeLeft > 0.05) continue;
                battle.addBuff(a, { key: PROTECT_KEY, duration: AURA_HOLD, mods: { blockCnt: blockAdd }, source: unit, data: { v: blockAdd }, tags: ['aura'] });
              }
            }
          }, { owner: unit, immediate: true });
        } },
        { install(battle, unit) { // S2: the extra patient is a 起飞 ally when one is injured in range ([ASSUMED])
          battle.on('beforeAttack', (c) => {
            if (c.attacker !== unit || !skillOn(unit, S2)) return;
            const targets = c.targets ?? [];
            if (targets.length < 2 || airborne(targets[0])) return;
            const fly = targets.find((a) => a !== targets[0] && airborne(a));
            if (fly) c.targets = [fly, ...targets.filter((a) => a !== fly)];
          }, { owner: unit });
        } },
      ],
    };
  },
};