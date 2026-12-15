// server/sim/content/kits/ops/chess_char_2_86-christ.js — Miss.Christine (char_4198_christ) kit, tier 2.
// Conventions of the tier-2 kits: ../shared/tier2.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table / uniequip_table (zh_CN, this checkout's
// .cache/gamedata/excel) and PRTS Miss.Christine / 本源术师 / 麻痹. The chess row (chess_char_2_86_a, tier 2) is built
// by the data layer (tools/act3-bonds.mjs); her official default skill is index 1 = S2 狂饮之宴, so the "skill" spec
// below is S2 and 自由用餐礼仪 is the alternate under "skills".
// - Trait (本源术师) "攻击造成法术伤害，可以造成元素伤害": the profession (professions.js primcaster — the plain caster
//   profile: ranged arts bolt, hits air units, blocks 1). 损伤 is the gauge (type 'element'), 元素伤害 the HP damage
//   (type 'elemental'); 神经 = element 'neural' (docs/SIM.md §3, §7.2).
// - T1 诱人美馔 "攻击范围内的敌人触发麻痹时立即受到相当于攻击力80%的元素伤害" (atk_scale 0.8 / 0.9; module PRI-X
//   stage 2 1.3 / stage 3 1.4): PRTS 真言's 备注 of the same line settles the reading — "触发麻痹时" is the moment a
//   stack interrupts an enemy's normal attack, not the moment the stack is granted (the engine hook palsyTrigger,
//   ai.js), the damage is 元素持续伤害 (tagged 'dot'), and an enemy she cannot select (untargetable, 隐匿, asleep) is
//   not affected — "全场光环存在0.5秒检测周期" ⇒ a 0.5 s refresh of the marked enemies of her range.
// - Module PRI-X “黑色”贩卖机: besides the trait's ATK/HP stats, stage 2 adds the hidden talent "攻击处于麻痹状态的目标
//   时，攻击力提升至110%" (stage 3 120 %): ×moduleBb.atk_scale on every damage instance of an attack against a target
//   holding 麻痹.
// - S1 自由用餐礼仪 (MANUAL, 25 s, time SP 43/37): ATK +atk (0.15 / 0.2), attack@max_target (2) targets at once, and
//   every attack attaches 神经 损伤 of attack@ep_damage_ratio (15 %) of the damage it dealt — "造成法术伤害15%的神经
//   损伤" reads the damage, not her ATK (docs/SIM.md §7.2 element conventions).
// - S2 狂饮之宴 (MANUAL, 20 s, time SP 42/39, default): she stops attacking and releases the 感知灵体 at the target's
//   position; every interval (1 s) it deals atk_scale × ATK arts (0.75 / 0.85) to every enemy around it
//   (projectile_range 1.5), and atk_scale_ep × ATK 元素伤害 (0.6 / 0.75) to the ones inside a 神经 burst. The sprite
//   lives as long as the skill does and dies with it. [ASSUMED: the first pulse lands one interval after the cast —
//   PRTS prints "每秒", no landing offset; the sprite stays where it was released, it does not follow the target.]
// - Auto-cast trigger: the data's (tools/build-data.mjs resolveTrigger); both skills are MANUAL 本源术师 skills on the
//   basic strategy with no 技能范围 of their own, so they stay DEFAULT.

import { num, talentBb, moduleBb, skillRec, enemiesInGrid } from '../shared/tier1.js';

const S1 = 'skchr_christ_1';   // 自由用餐礼仪
const S2 = 'skchr_christ_2';   // 狂饮之宴
/** 诱人美馔's mark refresh ("全场光环存在0.5秒检测周期", PRTS 真言). */
const MARK_IV = 0.5;
/** 感知灵体: pulse interval and radius (bb interval / projectile_range, with the PRTS defaults). */
const PULSE_IV = 1;
const PULSE_R = 1.5;

export default {
  chess_char_2_86_a: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const mm = moduleBb(chess);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const feast = num(t0.atk_scale);
    const palsyMul = num(mm.atk_scale, 1);
    const epRatio = num(b1['attack@ep_damage_ratio']);

    /** 元素伤害 (an element's HP damage, never the gauge): type 'elemental'. */
    const elemHit = (battle, unit, target, scale, tag) => {
      if (!target || !target.alive || target.side !== 'enemy' || !(scale > 0)) return;
      battle.dealDamage(unit, target, {
        amount: unit.s.atk * scale, type: 'elemental', element: 'neural', canDodge: false, isSkill: true,
        tags: ['skill', 'element', 'dot', tag],
      });
    };
    /** 狂饮之宴's 感知灵体 for one cast. */
    const banquet = (recordBb) => ({
      kind: 'duration',
      attack: { noAttack: true },   // 停止攻击: the sprite is the damage
      onStart({ battle, unit, skill }) {
        const anchor = enemiesInGrid(battle, unit, null, { n: 1 })[0] ?? null;
        const x = anchor ? anchor.x : unit.x;
        const y = anchor ? anchor.y : unit.y;
        const arts = num(recordBb.atk_scale, 1), ep = num(recordBb.atk_scale_ep);
        const iv = Math.max(0.05, num(recordBb.interval, PULSE_IV));
        const r = Math.max(0.1, num(recordBb.projectile_range, PULSE_R));
        const seq = unit.deploySeq;
        const live = () => unit.alive && unit.deployed && unit.deploySeq === seq && unit.skill && unit.skill.active && unit.skill.id === S2;
        battle.fx('zone', { x, y, radius: r, dur: skill.duration, id: unit.id, skill: 'christ_2' });
        battle.every(iv, (b, sc) => {
          if (!live()) { sc.cancel(); return; }
          for (const e of b.foesInRadius(x, y, r, true)) {
            if (!e.alive) continue;
            b.dealDamage(unit, e, { amount: unit.s.atk * arts, type: 'arts', isSkill: true, tags: ['skill', 'christ:banquet'] });
            if (e.alive && ep > 0 && e.findBuff('neuralBurst')) elemHit(b, unit, e, ep, 'christ:burst');
          }
          b.fx('aoe', { x, y, radius: r, id: unit.id, dmgType: 'arts', skill: 'christ_2' });
        }, { owner: unit });
      },
    });

    return {
      // 狂饮之宴 (default)
      skill: banquet(bb),
      skills: {
        // 自由用餐礼仪: ATK +, two targets, 神经 损伤 of the damage dealt (install below carries the rider)
        [S1]: {
          kind: 'duration',
          mods: { atkPct: num(b1.atk) },
          targeting: { maxTargets: Math.max(1, Math.floor(num(b1['attack@max_target'], 1))) },
        },
      },
      install(battle, unit) {
        // T1 诱人美馔: the enemies of her range she can select are marked every 0.5 s; a 麻痹 stack that interrupts one
        // of their normal attacks pays atk_scale × ATK 元素伤害 at once
        if (feast > 0) {
          let marked = new Set();
          battle.every(MARK_IV, () => {
            marked = new Set(unit.alive && unit.deployed ? battle.enemiesInKeys(unit.rangeKeys, unit, { canHitFly: true }) : []);
          }, { owner: unit, immediate: true });
          battle.on('palsyTrigger', (ctx) => {
            const e = ctx && ctx.enemy;
            if (!e || !e.alive || e.side !== 'enemy' || !unit.alive || !unit.deployed) return;
            if (!marked.has(e)) return;
            elemHit(battle, unit, e, feast, 'christ:feast');
          }, { owner: unit });
        }
        // PRI-X stage 2 / 3: ×atk_scale on an attack against a target holding 麻痹
        if (palsyMul > 1) {
          battle.on('hit', (ctx) => {
            if (ctx.source !== unit || !ctx.dmg || !ctx.dmg.isAttack || !ctx.target) return;
            if (ctx.dmg.type !== 'arts' && ctx.dmg.type !== 'phys') return;
            if (ctx.target.findBuff('palsy')) ctx.dmg.mul *= palsyMul;
          }, { owner: unit, priority: 20 });
        }
        // S1 自由用餐礼仪: 神经 损伤 of ep_damage_ratio of the damage dealt ("伤害N%的…损伤")
        if (epRatio > 0) {
          battle.on('damaged', (ctx) => {
            if (ctx.source !== unit || !ctx.dmg || !ctx.dmg.isAttack || ctx.type === 'element') return;
            if (!unit.skill || !unit.skill.active || unit.skill.id !== S1) return;
            // 重入防线（业主 2026-11-18「继续」那轮的回归）：她身上一旦有【奥术】arcaneShip，本钩子就会和它对撞 —
            //   奥术「干员造成伤害时额外附加一次法术伤害」⇒ 那一跳带 source=她、isAttack、type 'arts' ⇒ 再进本钩子
            //   ⇒ 又生成一次神经损伤 ⇒ 又触发奥术 ⇒ 深度撞上 32 层上限（实测 logged 76 / sim 1244 条 hookDepth 报错）。
            // 奥术自己那一跳带 EXTRA_TAG = 'bond:arcane:extra'（content/bonds/arcane.js），这里必须跳过它：
            // 「伤害N%的损伤」指的是她**自己打出的**那一跳，不是盟约替她补的那一跳。
            const tags = Array.isArray(ctx.dmg.tags) ? ctx.dmg.tags : [];
            if (tags.some((tg) => typeof tg === 'string' && tg.endsWith(':extra'))) return;
            const e = ctx.target;
            if (!e || e.side !== 'enemy' || !e.alive || !(ctx.amount > 0)) return;
            battle.dealDamage(unit, e, { type: 'element', element: 'neural', amount: ctx.amount * epRatio, tags: ['skill', 'christ:nervous'] });
          }, { owner: unit, priority: 30 });
        }
      },
    };
  },
};
