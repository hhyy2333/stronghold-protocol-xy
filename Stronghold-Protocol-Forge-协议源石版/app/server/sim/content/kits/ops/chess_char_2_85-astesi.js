// server/sim/content/kits/ops/chess_char_2_85-astesi.js — 星极 (char_274_astesi) kit, tier 2.
// Conventions of the tier-2 kits: ../shared/tier2.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table / uniequip_table (zh_CN, this checkout's
// .cache/gamedata/excel) and PRTS 星极 / 术战者. The chess row (chess_char_2_85_a, tier 2) is built by the data layer
// (tools/act3-bonds.mjs); 星极's official default skill is index 1 = S2 星辉剑, so the "skill" spec below is S2.
// - Trait (术战者) "攻击造成法术伤害": the profession (professions.js artsfghter dmgType 'arts') — nothing here. The
//   module AFT-Y “未卜星图” overrides it to "自身阻挡的敌人受到10%的法术脆弱效果" (trait bb damage_scale 1.1): the
//   enemies she blocks carry 法术脆弱 (the shared artsFragile status, "同名效果取最高" through applyStatus).
// - T1 天体仪 "每在场上停留20秒，攻击速度+3，最多可以叠加5次" (E2 5; module stage 2: 6 + DEF 3 % a stack, stage 3: 7 +
//   4 %; bb interval / max_stack_cnt / attack_speed / def): one stack per full interval on the field counted from her
//   deployment (battle.time − deployedAt), one buff carrying its stack count so ASPD and the module's DEF scale together
//   [ASSUMED: "在场上停留" counts continuous time since the deployment — a redeployment starts over, as the interval
//   reset of a 秘术师's ramp does; no source states the client's own counter].
// - S1 星座守护 (MANUAL, duration 30 s, time SP 37/34): ATK +atk, DEF +def.
// - S2 星辉剑 (MANUAL, duration 11/12 s, time SP 27/24): ATK +atk, DEF +def, block +block_cnt (1) and every attack hits
//   all blocked enemies ("同时攻击阻挡的所有敌人" ⇒ the profile's hitAllBlocked: the engine takes the blocked ones
//   first, at most the block count — the rule 忍冬 S3 uses).
// - Auto-cast trigger: the data's (tools/build-data.mjs resolveTrigger); both skills are MANUAL on the basic strategy
//   with no 技能范围 of their own, so they stay DEFAULT — nothing here.

import { num, talentBb, traitBb, skillRec, up } from '../shared/tier1.js';

const S1 = 'skchr_astesi_1';   // 星座守护 (the alternate; 星辉剑 S2 is the default, carried by "skill")
/** AFT-Y's 法术脆弱 refresh (a short buff kept alive while the enemy stays blocked by her). */
const FRAGILE_IV = 0.25;

export default {
  chess_char_2_85_a: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const tb = traitBb(chess);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const blockCnt = num(bb.block_cnt);
    const fragile = num(tb.damage_scale, 1) - 1;
    return {
      skill: {
        kind: 'duration',
        mods: { atkPct: num(bb.atk), defPct: num(bb.def), blockCnt },
        attack: { hitAllBlocked: true },
      },
      skills: {
        [S1]: { kind: 'duration', mods: { atkPct: num(b1.atk), defPct: num(b1.def) } },
      },
      talents: [{
        install(battle, unit) {
          // 天体仪: one stack per interval s on the field, at most max_stack_cnt
          const iv = num(t0.interval, 20), max = Math.max(0, Math.floor(num(t0.max_stack_cnt, 5)));
          const aspd = num(t0.attack_speed), defPct = num(t0.def);
          if (!(iv > 0) || !(max > 0) || (!aspd && !defPct)) return;
          battle.on('tick', () => {
            if (!unit.alive || !unit.deployed) return;
            const n = Math.min(max, Math.floor((battle.time - unit.deployedAt + 1e-9) / iv));
            const cur = unit.findBuff('talent:astesi_sphere');
            if ((cur ? cur.stacks : 0) === n) return;
            if (n > 0) battle.addBuff(unit, { key: 'talent:astesi_sphere', mods: { aspd, defPct }, stacks: n, maxStacks: max, tags: ['talent'] });
            else battle.removeBuff(unit, 'talent:astesi_sphere');
          }, { owner: unit });
        },
      }],
      install(battle, unit) {
        // AFT-Y: "自身阻挡的敌人受到10%的法术脆弱效果" — the shared 法术脆弱 status on the enemies she blocks, refreshed
        // while they stay blocked ("同名效果取最高" through applyStatus: a stronger 脆弱 from elsewhere still wins)
        if (!(fragile > 0)) return;
        battle.every(FRAGILE_IV, () => {
          if (!up(unit)) return;
          for (const e of unit.blocking) {
            if (!e.alive || e.side !== 'enemy' || e.blockedBy !== unit) continue;
            battle.applyStatus(e, 'artsFragile', { duration: FRAGILE_IV + 0.1, value: fragile, source: unit });
          }
        }, { owner: unit, immediate: true });
      },
    };
  },
};
