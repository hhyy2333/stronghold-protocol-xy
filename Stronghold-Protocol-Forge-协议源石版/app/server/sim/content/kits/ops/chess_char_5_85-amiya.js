// server/sim/content/kits/ops/chess_char_5_85-amiya.js — 阿米娅 (char_002_amiya) kit, tier 5.
// Conventions of the tier-5 kits: ../shared/tier5.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table / uniequip_table (zh_CN, this checkout's
// .cache/gamedata/excel) and PRTS 阿米娅 / 核心术师. The chess row (chess_char_5_85_a, tier 5) is built by the data layer
// (tools/act3-bonds.mjs); 阿米娅's official default skill is index 1 = S2 精神爆发, so the "skill" spec below is S2. All
// three selectable skills are authored here (S1 战术咏唱·γ型, S2 精神爆发, S3 奇美拉).
// - Trait (核心术师) "攻击造成法术伤害": the profession (professions.js corecaster — the plain caster profile: ranged
//   arts bolt, hits air units, blocks 1) — nothing here.
// - Module: the chess row the data layer builds names `uniequip_002_amiya` (CCR-Y “DWDB-221E”), not the
//   `uniequip_002_amiya3` (INC-X) of the contract table — the kit follows the RECORD, so it implements what the record
//   carries and both shapes of the two amiya modules resolve here:
//     · CCR-Y "普通攻击命中精英或领袖敌人时获得sp点技力" (trait bb sp 1, elite only): +sp on every normal-attack hit of an
//       ELITE / BOSS enemy, through giveSp (no SP while a timed skill runs), as 纯烬艾雅法拉's CCR-Y does
//       (op-amgoat.js). 3 级模组 adds nothing here (the row's level 1 is the elite's).
//     · INC-X (should the data ever switch to it) overrides the trait to "攻击造成法术伤害，攻击敌人时为攻击范围内一名
//       友方干员治疗相当于scale伤害的生命值" (trait bb scale 0.6): a healer-ish rider on every damage instance she deals
//       to an enemy — the 咒愈师 rule (professions.js installIncantation, c.amount × healRatio to the lowest-HP ally of
//       her range) at 60 % instead of the branch's 50 %.
// - T1 情绪吸收 (E2; full potential +1 / +2): "攻击敌人时额外回复amiya_t_1[atk].sp点技力，消灭敌人后额外获得
//   amiya_t_1[kill].sp点技力" — extra SP on every attack that hits an enemy and on every kill she makes, under the
//   engine's no-SP-while-a-timed-skill-runs rule (shared/tier1.js giveSp).
// - S1 战术咏唱·γ型 (MANUAL, duration 30 s, time SP 35/32): ASPD +attack_speed (45 / 60).
// - S2 精神爆发 (AUTO, duration 25 s, time SP 100 — AUTO keeps its own rule, no class row): "每次攻击变为攻击力
//   39%/45%的7连发，随机攻击范围内的目标" — each attack becomes 7 shots of 攻击力 × attack@atk_scale arts, every shot on a
//   target drawn at random inside her range (each shot picks its own; one enemy in range takes all 7) [ASSUMED: the
//   draw is with repetition — "随机攻击范围内的目标" names no distinct-target rule and "7连发" is 7 shots]. The AUTO
//   row opens it ("技能自动开启"); when the duration ends she is 晕眩 for stun (10 s, bb stun) — not when she leaves
//   [ASSUMED: "持续时间结束后" is the skill's own end, so a death inside it lands no stun].
// - S3 奇美拉 (MANUAL, duration 30 s, time SP 120): ATK +atk (1.3 / 1.6), max HP +max_hp (50 / 75 %), the attack range
//   becomes the skill's own 3-4, every instance of her damage turns 真实 (dmgType 'true') and she leaves the field when
//   the skill ends ("技能结束后阿米娅强制退出战场": a retreat with the death animation, as 史尔特尔's 余烬 does).
// - Stats of both modules (+max_hp / +atk) come in through the record.
// - Auto-cast trigger: the data's (tools/build-data.mjs resolveTrigger); S2 is AUTO (no class row) and keeps its own
//   rule; S1 / S3 are MANUAL core-caster skills on the basic strategy — S3's 3-4 strictly contains her 3-1, so its row
//   resolves to ACTIVE_RANGE (the owner's rule of 2026-10-05), already in the data.

import { num, talentBb, traitBb, skillRec, up, giveSp } from '../shared/tier1.js';

const S1 = 'skcom_magic_rage[3]';   // 战术咏唱·γ型
const S3 = 'skchr_amiya_3';         // 奇美拉 (精神爆发 S2 is the default, carried by "skill")
/** 精神爆发's volley: "7连发" (attack@times, 7 at both ranks). */
const VOLLEY = 7;
/** An enemy of the official 精英 / 领袖 ranks (the CCR-Y trait's "精英或领袖敌人"). */
const isEliteEnemy = (e) => !!e && e.side === 'enemy' && (!!e.isBoss || e.def?.rank === 'ELITE' || e.def?.rank === 'BOSS');

export default {
  chess_char_5_85_a: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const tb = traitBb(chess);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const r3 = skillRec(chess, S3);
    const b3 = r3?.bb ?? {};
    const spAtk = num(t0['amiya_t_1[atk].sp']);
    const spKill = num(t0['amiya_t_1[kill].sp']);
    const incXRatio = num(tb.scale);        // INC-X only (the trait override's heal ratio)
    const ccrYSp = num(tb.sp);              // CCR-Y only ("命中精英或领袖敌人时获得sp点技力")
    const stun = num(bb.stun, 10);
    const shots = Math.max(1, Math.floor(num(bb['attack@times'], VOLLEY)));
    const volleyScale = num(bb['attack@atk_scale'], 1);

    const kit = {
      // 精神爆发: each attack becomes a volley of "shots" shots, every shot on a random enemy of her range
      skill: {
        kind: 'duration',
        attack: { noAttack: true },
        onTick({ battle, unit }) {
          if (!unit.canAct || unit.s.flags.disarm || unit.atkCd > 0) return;
          if (!(volleyScale > 0)) return;
          const pool = battle.enemiesInKeys(unit.rangeKeys, unit, unit.profile);
          if (!pool.length) return;
          unit.atkCd = Math.max(0, unit.s.interval);
          unit.lastAttackAt = battle.time;
          unit.stats.attacks++;
          const hit = [];
          for (let i = 0; i < shots; i++) {
            const e = battle.rng.pick(pool);
            if (!e || !e.alive) continue;
            battle.dealDamage(unit, e, {
              amount: unit.s.atk * volleyScale, type: 'arts', isAttack: true, isSkill: true,
              tags: ['skill', 'amiyaVolley'],
            });
            if (!hit.includes(e)) hit.push(e);
          }
          if (battle.hasHook('attack')) battle.emit('attack', { attacker: unit, targets: hit, isSkill: true });
        },
        onEnd({ battle, unit, reason }) {
          // "持续时间结束后阿米娅晕眩stun秒": a skill that ended by itself, never one cut short by her death
          if (reason !== 'duration' || !unit.alive || !(stun > 0)) return;
          battle.applyStatus(unit, 'stun', { duration: stun, source: unit });
        },
      },
      skills: {
        [S1]: { kind: 'duration', mods: { aspd: num(b1.attack_speed) } },
        [S3]: {
          kind: 'duration',
          mods: { atkPct: num(b3.atk), hpPct: num(b3.max_hp) },
          attack: { dmgType: 'true' },
          onEnd({ battle, unit, reason }) {
            if (reason !== 'duration' || !unit.alive || !unit.deployed) return;
            // 技能结束后阿米娅强制退出战场
            battle.retreat(unit, { reason: 'retreat', dying: true });
          },
        },
      },
      install(battle, unit) {
        // 情绪吸收: extra SP per attack that hits an enemy, and per kill
        if (spAtk > 0) {
          battle.on('attack', (ctx) => {
            if (ctx.attacker !== unit) return;
            if (!(ctx.targets || []).some((t) => t && t.side === 'enemy')) return;
            giveSp(unit, spAtk, 'talent');
          }, { owner: unit });
        }
        if (spKill > 0) {
          battle.on('kill', (ctx) => {
            if (ctx.killer !== unit || !ctx.victim || ctx.victim.side !== 'enemy') return;
            giveSp(unit, spKill, 'talent');
          }, { owner: unit });
        }
        // CCR-Y: +sp on every normal-attack hit of an elite or leader enemy
        if (ccrYSp > 0) {
          battle.on('damaged', (ctx) => {
            if (ctx.source !== unit || !ctx.dmg || !ctx.dmg.isAttack || ctx.dmg.isSplash || !ctx.target) return;
            if (!isEliteEnemy(ctx.target)) return;
            giveSp(unit, ccrYSp, 'trait');
          }, { owner: unit });
        }
        // INC-X: scale × every damage instance dealt to an enemy heals the lowest-HP ally of her range
        if (incXRatio > 0) {
          battle.on('damaged', (ctx) => {
            if (ctx.source !== unit || !ctx.target || ctx.target.side !== 'enemy' || !(ctx.amount > 0)) return;
            if (ctx.type === 'element' || ctx.type === 'elemental' || !up(unit)) return;
            const ally = battle.lowestHpAllyInRange(unit);
            if (!ally) return;
            battle.heal(unit, ally, ctx.amount * incXRatio, { tags: ['amiyaIncX'] });
          }, { owner: unit, priority: 20 });
        }
      },
    };
    if (r3?.rangeGrid) kit.skills[S3].targeting = { rangeGrid: r3.rangeGrid };
    return kit;
  },
};
