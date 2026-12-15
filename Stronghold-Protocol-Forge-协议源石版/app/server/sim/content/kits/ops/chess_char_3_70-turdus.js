// server/sim/content/kits/ops/chess_char_3_70-turdus.js — 乌啾 (char_4224_turdus) kit, tier 3 (乌萨斯).
// Conventions of the tier-3 kits: ../shared/tier3.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table (zh_CN), the official act3 row (defaultSkillIndex 1 =
// “捉迷藏！”, defaultUniEquipId uniequip_002_turdus), PRTS 乌啾 / 分支特性信息 链愈师.
// - Trait 链愈师 "恢复友方单位生命，且会在3个友方单位间跳跃，每次跳跃治疗量降低25%" (trait bb
//   attack@chain.max_target 3 / attack@chain.atk_scale 0.75): professions.js `chainhealer` (heal mode chain, count and
//   falloff from the trait bb) and ai.js `chainHealNext` — the engine's own rule; no kit code.
// - Module “睡前故事” (uniequip_002_turdus, ADVANCED) carries attributes only (stage 1 +165 HP / +38 ATK, 2 +185 / +50,
//   3 +205 / +60) — data/chess.json `modules[].attr`; nothing for the kit.
// - T1 "受到自身的跳跃治疗时，治疗量提升至110%，并额外进行一次不衰减的治疗跳跃" (PHASE_1 1.1, PHASE_2 1.2, potential 4 +0.05;
//   the `_a` form is PHASE_2 ⇒ 1.2): a chain jump can land on the healer herself (ai.js chainHealNext only skips her for
//   the 禁疗 check), so a heal whose source AND target are her is ×`attack@chain.atk_scale_2`, and it adds one more
//   full-strength jump from her (no falloff). [ASSUMED] PRTS has no note: "受到自身的跳跃治疗" is read as exactly that
//   self-target case, and "额外进行一次不衰减的治疗跳跃" as one extra link healed for the same amount (a `heal` hook
//   that heals it directly, so the extra link cannot chain on itself).
// - S1 (skchr_turdus_1) 火钳秘咒: MANUAL, time SP, 25 s — ASPD +attack_speed, 每次治疗的跳跃次数 +attack@chain.extra_value
//   (the chain's count 3 ⇒ 4 links; the falloff stays the trait's).
// - S2 (skchr_turdus_2) “捉迷藏！”: MANUAL, time SP, instant (data duration 0) — 流失 15 % current HP
//   (`turdus_s2[self_damage].hp_ratio`, battle.loseHp: a 流失, no 受击回复), one immediate heal (Battle.forceAttack — the
//   chain heal through the ordinary heal pipeline, so the heal numbers and hooks are the engine's), then every healed
//   target takes `turdus_s2[continues_heal].heal_scale` × ATK 增益治疗 every second for `bonus_duration` s and carries
//   迷彩 for the same window. [ASSUMED] "增益治疗" is read as a 治疗 per second (not a 生命回复速度 attribute — PRTS gives
//   no 备注 saying so, and the text says 治疗量为…攻击力, a heal), and the 迷彩 window is `bonus_duration` like the heal.

import { num, talentBb, traitBb, skillRec, up } from '../shared/tier1.js';
import { chainHealNext } from '../../../ai.js';

const S1 = 'skchr_turdus_1';
const S2 = 'skchr_turdus_2';
const HOT_KEY = 'skill:turdus:s2';

export default {
  chess_char_3_70_a: (bb, chess) => {
    const tb = traitBb(chess);
    const chainCount = Math.max(1, Math.floor(num(tb['attack@chain.max_target'], 3)));
    const chainFalloff = 1 - num(tb['attack@chain.atk_scale'], 0.75);
    const jumpRatio = num(talentBb(chess, 0)['attack@chain.atk_scale_2'], 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const extraJump = Math.max(0, Math.floor(num(b1['attack@chain.extra_value'], 0)));
    // S1 / S2 两份 spec；默认技能（defaultSkillIndex 1 = 捉迷藏！）由 altSkills 一并写成 `skill`——
    // 之前这里只写了 `skills`，没有 `skill`，于是 engine 的 u.skill.spec 为空：技能放不出来
    // （test/content/kits_t3.test.js 的「has a skill spec」与「cast」两条一直红）。
    const specs = {
      [S1]: {
          kind: 'duration',
          mods: { aspd: num(b1.attack_speed) },
          attack: { heal: { mode: 'chain', count: chainCount + extraJump, falloff: chainFalloff } },
        },
        [S2]: {
          kind: 'instant',
          heal: true,
          onStart({ battle, unit }) {
            const selfLoss = num(b2['turdus_s2[self_damage].hp_ratio'], 0.15);
            const hotScale = num(b2['turdus_s2[continues_heal].heal_scale'], 0.2);
            const dur = num(b2.bonus_duration, 10);
            if (selfLoss > 0) battle.loseHp(unit, unit.hp * selfLoss, { source: unit, from: unit });
            // the targets of the immediate heal: capture them from the ordinary heal pipeline
            const got = [];
            const cap = battle.on('heal', (ctx) => {
              if (ctx.source === unit && ctx.target && ctx.target.side === 'ally') got.push(ctx.target);
            }, { owner: unit, priority: -1000 });
            try { battle.forceAttack(unit); } finally { battle.off(cap); }
            const atk = unit.s.atk;
            for (const t of new Set(got)) {
              if (!t || !t.alive) continue;
              battle.addBuff(t, {
                key: HOT_KEY, duration: dur, interval: 1, status: 'camou', flags: { camou: true },
                visible: true, source: unit,
                onTick({ battle: b, unit: tt }) { if (up(unit)) b.heal(unit, tt, atk * hotScale); },
              });
            }
          },
        },
    };
    // 默认技能（defaultSkillIndex 1 = 捉迷藏！）：
    //   `skills[S2]` 给**运行时**（selectSkillSpec 按选中的 skillId 取，见 content/index.js）；
    //   `skill` 给**默认形态**（同一份 spec，engine 的 u.skill.spec 与 test 的「has a skill spec」都读它）。
    // 之前只写了 `skills`，没有 `skill` —— 默认形态拿不到 spec，技能永远放不出来。
    return {
      skill: specs[S2],
      skills: specs,
      talents: [{
        install(battle, unit) {
          if (!(jumpRatio > 1)) return;
          const busy = 'talent:turdus:extraJump';
          battle.on('heal', (ctx) => {
            if (ctx.source !== unit || ctx.target !== unit) return;
            ctx.amount *= jumpRatio;
            if (unit.mem[busy]) return;               // the extra jump's own heal must not chain a second one
            unit.mem[busy] = true;
            try {
              const next = chainHealNext(battle, unit, unit, new Set([unit.id]));
              if (next) battle.heal(unit, next, ctx.amount);   // 不衰减: the same amount, no falloff
            } finally { unit.mem[busy] = false; }
          }, { owner: unit });
        },
      }],
    };
  },
};
