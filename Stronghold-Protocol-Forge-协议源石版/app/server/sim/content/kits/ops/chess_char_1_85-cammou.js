// server/sim/content/kits/ops/chess_char_1_85-cammou.js — 卡达 (char_328_cammou) kit, tier 1.
// Conventions of the tier-1 kits: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table / uniequip_table (zh_CN, this checkout's
// .cache/gamedata/excel) and PRTS 卡达 / 驭械术师. The chess row (chess_char_1_85_a, tier 1) is built by the data layer
// (tools/act3-bonds.mjs); 卡达's official default skill is S2 (defaultSkillIndex 1), so `skill` below is S2.
// - Trait (驭械术师) "操作浮游单元造成法术伤害；单元攻击同一敌人时伤害提升（最高造成干员110%攻击力的伤害）": the
//   profession (professions.js funnel: installFunnel + funnelMul, ramp init_atk_scale / delta_atk_scale / max_atk_scale,
//   reset on a target change or a redeployment) — nothing of it here. The module FUN-Y raises the cap through the trait
//   blackboard (max_atk_scale 1.2, max_stack_cnt 7), which TUNE.funnel reads: also nothing to code.
// - 协调一致 "自身与浮游单元的攻击速度+6" (E2 12; FUN-Y stage 2 15 / stage 3 18 come in through the module talent): one
//   permanent ASPD buff on her — the drone's damage is an addition on her own attack, so its cadence is hers.
// - S1 攻击力强化·β型 (MANUAL, time SP): ATK +atk for the duration (bb atk 0.35 normal / 0.5 elite).
// - S2 同步索敌攻击 (MANUAL, time SP; default): attack range becomes the skill's own 3-3, ATK +atk, and every damage
//   instance of her attack — the body hit and the released drone's addition alike ("自身与浮游单元") — has attack@prob
//   (23 % at both ranks) of stunning the target for attack@stun (0.4 s normal / 0.7 s elite). "释放浮游单元锁定敌人攻击"
//   needs no code: the drone is the funnel addition on her attack and the profession's ramp already locks it on one
//   enemy (the ramp's target, reset when it changes) [ASSUMED: the official release drags the drone off its ramp
//   target; here it stays the ramp's own, so a cast on the same enemy keeps the ramp — no source states the client's
//   release resets it].
// - FUN-Y “大菲林脱敏实验”: the trait upgrade and the ATK/DEF stats come in through the record.
// - Auto-cast trigger: the data's (tools/build-data.mjs resolveTrigger). S2's 3-3 strictly contains her 3-1, so its row
//   resolves to ACTIVE_RANGE (the owner's rule of 2026-10-05) — already in the data, nothing here.

import { num, talentBb, skillRec, statBuff } from '../shared/tier1.js';

const S1 = 'skcom_atk_up[2]';   // 攻击力强化·β型
const S2 = 'skchr_cammou_2';    // 同步索敌攻击

export default {
  chess_char_1_85_a: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const s2Grid = skillRec(chess, S2)?.rangeGrid ?? null;
    const prob = num(bb['attack@prob']);
    const stun = num(bb['attack@stun']);
    const kit = {
      skill: {
        kind: 'duration',
        mods: { atkPct: num(bb.atk) },
      },
      skills: {
        [S1]: { kind: 'duration', mods: { atkPct: num(b1.atk) } },
      },
      install(battle, unit) {
        // 协调一致: +attack_speed (her own cadence is the drone's, the addition rides her attack)
        const aspd = num(t0.attack_speed);
        if (aspd) statBuff(battle, unit, 'talent:cammou_coord', { aspd });
        // 同步索敌攻击: attack@prob of a attack@stun-second 晕眩 on each damage instance of her attack
        if (!(prob > 0) || !(stun > 0)) return;
        battle.on('hit', (ctx) => {
          if (ctx.source !== unit || !ctx.dmg || !ctx.target) return;
          if (ctx.dmg.type === 'element') return;                  // 损伤 is no 伤害
          if (!unit.skill || !unit.skill.active || unit.skill.id !== S2) return;
          const e = ctx.target;
          if (!e.alive || e.side !== 'enemy') return;
          if (battle.rng.chance(Math.min(1, prob))) battle.applyStatus(e, 'stun', { duration: stun, source: unit });
        }, { owner: unit, priority: 40 });
      },
    };
    if (s2Grid) kit.skill.targeting = { rangeGrid: s2Grid };
    return kit;
  },
};
