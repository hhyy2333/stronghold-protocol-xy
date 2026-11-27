// server/sim/content/kits/ops/chess_char_3_71-alga.js — 奥尔佳 (char_4245_alga) kit, tier 3 (乌萨斯).
// Conventions of the tier-3 kits: ../shared/tier3.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table (zh_CN), the official act3 row (defaultSkillIndex 1 =
// 只为我的答案, defaultUniEquipId uniequip_002_alga), PRTS 奥尔佳 / 分支特性信息 教官.
// - Trait 教官 "可以攻击到较远敌人，攻击自身未阻挡的敌人时攻击力提升至120%" (trait bb atk_scale 1.2): professions.js
//   `instructor` (dmgMul vs an unblocked target) — the engine's own rule; no kit code.
// - Module 来自昨天 (uniequip_002_alga, ADVANCED) carries attributes only (stage 1 +150 HP / +20 ATK / +20 DEF, 2
//   +175 / +28 / +28, 3 +190 / +32 / +32) — data/chess.json `modules[].attr`; nothing for the kit.
// - T1 协助 "周围8格内所有干员攻击力+5%，自身攻击范围内存在精英及领袖敌人时周围所有干员攻击力额外+5%，且自身优先攻击
//   攻击力最高的精英及领袖敌人" (`alga[atk_up].atk` / `alga[check_enemy].atk`, PHASE_2 0.05 / 0.05, potential 4
//   0.05 / 0.07): an aura on the 8 neighbours (Chebyshev 1, `cheb`), 直接乘算 `atkPct`; the extra part holds while an
//   ELITE / BOSS enemy stands in her current range. The 优先攻击 part is the target order, an engine priority key cannot
//   express ("an elite/leader AND the highest ATK of them"): a `beforeAttack` handler puts those first, highest ATK
//   first, keeping the engine's order for the rest. [ASSUMED] PRTS gives no note: "周围8格" = the 8 neighbouring tiles
//   (not a 1.5-tile radius, which is the same 8 tiles), and the elite extra is read as a second +atk% that stacks with
//   the first (both are 直接乘算, PRTS 盟约记录 "策略效果提供的属性加成均为直接乘算").
// - S1 (skchr_alga_1) 交叉施压: AUTO, attack SP (4), instant — 下次攻击攻击力 atk_scale ×, 连续攻击两次 (hits 2).
// - S2 (skchr_alga_2) 只为我的答案: MANUAL, time SP, 15 s — ATK +atk%, 攻击距离延长 (the record's skill range 3-2), 天赋效果
//   提升至 talent_scale × (the aura above), 每次攻击使目标更容易受到友方攻击 (taunt +attack@taunt_level) 且停顿
//   (sluggish) for attack@debuff_duration s.

import { num, talentBb, skillRec, cheb, enemiesInGrid, installAura, up } from '../shared/tier1.js';

const S1 = 'skchr_alga_1';
const S2 = 'skchr_alga_2';
const AURA_KEY = 'talent:alga:aura';
/** An ELITE / BOSS rank enemy — the official 精英及领袖 masks (targeting.js priority 'elite'). */
const eliteOrLeader = (e) => !!e && (!!e.isBoss || e.def?.rank === 'ELITE' || e.def?.rank === 'BOSS');

export default {
  chess_char_3_71_a: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const auraAtk = num(t0['alga[atk_up].atk'], 0);
    const eliteAtk = num(t0['alga[check_enemy].atk'], 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const grid = skillRec(chess, S2)?.rangeGrid ?? null;
    const skillScale = num(b2.talent_scale, 1);
    const debuff = num(b2['attack@debuff_duration'], 0);
    const tauntN = num(b2['attack@taunt_level'], 0);
      // 默认技能（defaultSkillIndex 1）也必须有 `skill`：只写 `skills` 时**默认形态**拿不到 spec
      // （engine 的 u.skill.spec 为空 ⇒ 技能放不出来；test 的「has a skill spec」也读它）。
      // `skills[S2]` 仍是运行时按选中技能取的那份（content/index.js selectSkillSpec）。
      const specs = {
        [S1]: { kind: 'instant', attack: { atkScale: num(b1.atk_scale), hits: 2 } },
        [S2]: {
          kind: 'duration',
          mods: { atkPct: num(b2.atk) },
          ...(grid ? { targeting: { rangeGrid: grid } } : {}),
          attack: {
            onHit({ battle, unit, target }) {
              if (!target || !target.alive || !(debuff > 0)) return;
              battle.applyStatus(target, 'sluggish', { duration: debuff, source: unit });
              if (tauntN > 0) battle.applyStatus(target, 'taunt', { duration: debuff, value: tauntN, source: unit });
            },
          },
        },
      };
    return {
      // 默认技能（defaultSkillIndex 1）也必须有 `skill`：只写 `skills` 时**默认形态**拿不到 spec
      // （engine 的 u.skill.spec 为空 ⇒ 技能放不出来；test 的「has a skill spec」也读它）。
      skill: specs[S2],
      skills: specs,
      install(battle, unit) {
        // T1 协助: the 8 neighbours' ATK aura (the S2 window scales it by talent_scale)
        if (auraAtk > 0) {
          const scale = () => (up(unit) && unit.skill && unit.skill.active && unit.skill.id === S2 ? skillScale : 1);
          installAura(battle, unit, {
            key: AURA_KEY, value: auraAtk + eliteAtk,
            select: (a) => a !== unit && a.kind === 'op' && cheb(a, unit) <= 1,
            mods: () => ({ atkPct: (auraAtk + eliteBonus()) * scale() }),
          });
        }
        function eliteBonus() {
          if (!(eliteAtk > 0) || !up(unit)) return 0;
          return enemiesInGrid(battle, unit, null, { n: 1 }).some(eliteOrLeader) ? eliteAtk : 0;
        }
        // 优先攻击攻击力最高的精英及领袖敌人
        battle.on('beforeAttack', (ctx) => {
          if (ctx.attacker !== unit || !Array.isArray(ctx.targets) || ctx.targets.length < 2) return;
          const elite = ctx.targets.filter(eliteOrLeader);
          if (!elite.length) return;
          elite.sort((a, b) => b.s.atk - a.s.atk);
          ctx.targets = [...elite, ...ctx.targets.filter((e) => !eliteOrLeader(e))];
        }, { owner: unit });
      },
    };
  },
};