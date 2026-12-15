// server/sim/content/kits/ops/chess_char_5_80-acrbot.js — 「“暴躁铁皮”」(char_618_acrbot) kit, tier 5.
//
// 逐字移植自 v0.4.0 的 server/sim/content/kits/ops/ver-acrbot.js（业主 2026-11-17「全按4.0的来」）。
// 逻辑、数值、[ASSUMED] 说明一个字符未改；只把导出键从 charId 改成 chessId（本树基座按 baseChessId 查 kit）。
//
// 这名干员**不在官方 character_table 里**：它是【森蚺】策略【暴躁铁皮】第 1 回合发的特殊单位，
// 由 tools/special-operators.mjs 按解包的 operators.json 造出两行棋子（chess_char_5_80_a/_b）。
//
// 4.0 的实现要点（原注释保留在下面）：
//   · 「无法被友方治疗」是 不屈者 职业本身，不在 kit 里模拟。
//   · 「可穿戴 4 件装备」这句不在 kit 里模拟（这一层没有装备格子）；本树由 equipSlotNum 走 views.js。
//   · 荒蛮之心 用**被剥掉的**基础攻击力溅射（unit.s.atk）。
//   · S1 会清掉她**已经有**的异常状态，并拒绝新的 [ASSUMED: 免疫覆盖开技瞬间施加的控制，以及技能期间的一切异常]。
//   · 她会打范围内的友方：挥击已经有敌人时**追加**友方，没有敌人时那一 tick **强制**挥一次。

import { alliesInGridOf, batMod, num, statBuff, talentBb, traitBb } from '../shared/tier1.js';
import { ABNORMAL, cleanseAbnormal } from '../shared/tier6.js';
import { descOf, kitSkills, posDur } from '../shared/version.js';

const S1 = 'skchr_acrbot_1';

function acrbot(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const t1 = talentBb(chess, 1);
  const tb = traitBb(chess);
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) return {
      id, kind: 'duration', duration: posDur(rec),
      mods: {
        batPct: batMod(sbb.base_attack_time, chess, descOf(rec)),
        atkPct: num(sbb.atk),
        hpPct: num(sbb.max_hp),
      },
      onStart({ battle, unit }) { cleanseAbnormal(battle, unit); },
    };
    return { id, kind: 'instant' };
  });
  return {
    skills, skill,
    // 酋长之威的第一句：「阻挡数+1，攻击距离+1，**同时攻击阻挡的所有敌人**」（业主 2026-11-18 截图核对）。
    //
    // 这一条此前**整个丢了**：data 里 talents[1] 的 desc 只写到「精锐状态攻击距离额外+1，可以额外穿戴2件装备」，
    // 中间那句没有；kit 又只落了 block_cnt / ability_range_forward_extend 两个数值键 ⇒ 她实际是单体攻击
    // （ai.js targetCount：没有 hitAllBlocked 时 base = prof.maxTargets || 1）。
    //
    // 常驻标志的正确位置是 **kit.trait**，不是 kit.attack：
    //   players.js:260  u.profile = resolveProfile(u.def, u.kit.trait || null)
    //   professions.js:715  if (kitTrait) Object.assign(p, kitTrait)
    // kit.attack 只对**技能期间**生效（那是技能 spec 的字段），酋长之威是常驻天赋 ⇒ 必须走 trait
    // （同一写法见 op-ling.js:112 的 summon、chess_char_1_11-skgoat.js:12）。
    // 引擎口径见 ai.js:262：hitAllBlocked 时一次挥击取「被阻挡的敌人」，上限 = blockCnt（天赋后 4 个）。
    trait: { hitAllBlocked: true },
    install(battle, unit) {
      statBuff(battle, unit, 'acrbot:chief', {
        rangeExtend: num(t1.ability_range_forward_extend),
        blockCnt: num(t1.block_cnt),
      });
      // Elite module: damage_scale 0.85 is the damage still taken ("降低15%"). The normal trait has no key.
      const cut = num(tb.damage_scale);
      if (tb.damage_scale != null && cut > 0 && cut < 1) {
        battle.on('hit', (ctx) => {
          if (ctx.target !== unit || !ctx.dmg || !ctx.source) return;
          if (!unit.blocking?.includes(ctx.source)) return;
          ctx.dmg.mul *= cut;
        }, { owner: unit });
      }
      battle.on('beforeStatus', (ctx) => {
        if (ctx.target !== unit) return;
        const sk = unit.skill;
        if (!sk?.active || sk.id !== S1) return;
        if (ABNORMAL.has(ctx.status)) ctx.cancel = true;
      }, { owner: unit });
      battle.on('beforeAttack', (ctx) => {
        if (ctx.attacker !== unit) return;
        const sk = unit.skill;
        if (!sk?.active || sk.id !== S1) return;
        const targets = ctx.targets || [];
        if (!targets.some((t) => t && t.side === 'enemy')) return;
        for (const a of alliesInGridOf(battle, unit)) {
          if (a !== unit && !targets.includes(a)) targets.push(a);
        }
        ctx.targets = targets;
      }, { owner: unit });
      battle.on('tick', () => {
        if (!unit.alive || !unit.deployed || unit.atkCd !== 0 || !unit.canAct || unit.s.flags.disarm) return;
        const sk = unit.skill;
        if (!sk?.active || sk.id !== S1) return;
        const allies = alliesInGridOf(battle, unit).filter((a) => a !== unit);
        if (!allies.length) return;
        if (battle.forceAttack(unit, allies)) unit.atkCd = unit.s.interval;
      }, { owner: unit });
      battle.on('death', (ctx) => {
        if (ctx.unit !== unit || ctx.reason !== 'killed') return;
        const amount = unit.s.atk * num(t0.atk_scale, 1);
        const stun = num(t0.stun);
        const radius = num(t0.projectile_range, 1.7);
        for (const e of battle.foesInRadius(unit.x, unit.y, radius, true)) {
          // ⚠ 调用形式按本树：dealDamage(source, target, {amount, type, …}) 是**位置参数**
          // （server/sim/damage.js dealDamage(battle, source, target, dmgIn)；battle 由绑定方法补上）。
          // v0.4.0 那边是对象形式 dealDamage({ source, target, … })，照抄会让 source/target 落在
          // 前两个位置参数上 ⇒ 溅射一分伤害都打不出来（只留下眩晕）。这里按本树的签名改写。
          battle.dealDamage(unit, e, { amount, type: 'arts', isSkill: true, isSplash: true, tags: ['skill'] });
          if (e.alive && stun > 0) battle.applyStatus(e, 'stun', { duration: stun, source: unit });
        }
      }, { owner: unit });
    },
  };
}

export default { chess_char_5_80_a: acrbot, chess_char_5_80_b: acrbot };
