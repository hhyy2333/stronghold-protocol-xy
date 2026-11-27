// server/sim/content/kits/ops/chess_char_3_72-pianst.js — 车尔尼 (char_4047_pianst) kit, tier 3.
// Conventions of the tier-3 kits: ../shared/tier3.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table / uniequip_table (zh_CN, this checkout's
// .cache/gamedata/excel) and PRTS 车尔尼 / 法盾. The chess row (chess_char_3_72_a, tier 3, 莱塔尼亚 + 坚守) is built by the
// data executor from the official act3 row chess_char_3_01_a (ID-MAP.json); the kit is keyed by the chess id, and the
// operator's official default skill is S2 (defaultSkillIndex 1).
// - Trait (法盾) "技能开启时普通攻击会造成法术伤害": the profession default is the 重装 melee physical attack, so BOTH
//   skills carry attack: { dmgType: 'arts' } — while a skill runs (a duration skill: exactly its window) his normal attacks
//   are arts. Outside a skill he attacks physically, as the trait says.
// - T1 回声 "法术抗性+5，每次受到法术攻击时对目标造成相当于车尔尼攻击力50%的法术伤害" (E2 bb magic_resistance 10, atk_scale
//   0.8; full potential 0.85): a flat RES buff, and every arts damage instance an enemy deals him (an attack or an arts
//   skill hit — "受到法术攻击时") answers with ATK × atk_scale arts on that source. Element gauge fills (ctx.type
//   'element'), 流失 and non-attack shapes are excluded through tier1's byEnemyAttack [ASSUMED: "法术攻击" = any enemy
//   arts damage instance, the shape the official ON_TAKE_DAMAGE counter of 星熊 / 泡泡 has].
// - S1 纷飞十指 (MANUAL, 27 s / 29 s, data DEFAULT): ATK +35 % / +50 %, 法术抗性 +65 % / +80 % (bb magic_resistance as a
//   RATIO — resMul, the "法术抗性+60%" convention of docs/SIM.md §7.4).
// - S2 曲惊四座 (MANUAL, 20 s, data DEFAULT): max HP +50 % / +70 %, 嘲讽等级 +taunt_level (1: "自身更容易受到敌人攻击"),
//   and "每次受到攻击使自身攻击力提升+20% / +24%（最多 max_stack_cnt 10 层）" — one stack per enemy damage instance while
//   the skill runs (tier1 byEnemyAttack again); at the skill's end "对周围所有敌人造成相当于攻击力170% / 190%的法术伤害"
//   — the 3×3 ring around him (tier1 RING1 = 1.5 tiles), with the stacked ATK still applied (onEnd runs before the mods
//   come off, docs/SIM.md §7.1), then the stacks go.
// - Module AST-X “日复一日” (uniequip_002_pianst, elites carry it at equipLevel 1): the trait becomes "技能开启时普通攻击会造成
//   法术伤害，且攻击和受到攻击时对目标额外造成10%攻击力的法术伤害" (trait bb atk_scale 0.1) — while a skill runs, every one
//   of his attacks and every enemy damage instance he takes deals ATK × atk_scale extra arts on that target [ASSUMED: the
//   whole clause is scoped by its leading "技能开启时", as the base trait's wording is; the stages 2 / 3 only upgrade 回声
//   (atk_scale 1.05 / 1.15), which comes in through the talent blackboard].

import { num, talentBb, traitBb, skillRec, statBuff, byEnemyAttack, RING1, up } from '../shared/tier1.js';
import { hasHp } from '../../../damage.js';

const S1 = 'skchr_pianst_1';   // 纷飞十指
const S2 = 'skchr_pianst_2';   // 曲惊四座
const STACK_KEY = 'skill:pianst:encore';
const ECHO_KEY = 'talent:pianst:echo';
const AFT_TAG = 'pianst:aft';

export default {
  chess_char_3_72_a: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const tb = traitBb(chess);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const echoScale = num(t0.atk_scale);        // 回声: 0.85 at E2 full potential
    const moduleScale = num(tb.atk_scale);      // AST-X: 0.1
    const maxStacks = Math.max(1, Math.floor(num(b2.max_stack_cnt, 10)));
    const perStack = num(b2.atk);
    const skillOn = (unit, id) => !!(unit.skill && unit.skill.active && unit.skill.id === id);
    const anySkillOn = (unit) => !!(unit.skill && unit.skill.active);

    /** "对目标造成相当于攻击力N%的法术伤害" on `target`, struck by him. */
    const hitBack = (battle, unit, target, scale, tags) => {
      if (!(scale > 0) || !hasHp(target)) return;
      battle.dealDamage(unit, target, { amount: unit.s.atk * scale, type: 'arts', canDodge: false, tags });
    };

      // 默认技能（defaultSkillIndex 1）也必须有 `skill`：只写 `skills` 时**默认形态**拿不到 spec
      // （engine 的 u.skill.spec 为空 ⇒ 技能放不出来；test 的「has a skill spec」也读它）。
      // `skills[S2]` 仍是运行时按选中技能取的那份（content/index.js selectSkillSpec）。
      const specs = {
        [S1]: {
          kind: 'duration',
          mods: { atkPct: num(b1.atk), resMul: 1 + num(b1.magic_resistance) },
          attack: { dmgType: 'arts' },     // 法盾: 技能开启时普通攻击会造成法术伤害
        },
        [S2]: {
          kind: 'duration',
          mods: { hpPct: num(b2.max_hp), taunt: num(b2.taunt_level, 1) },
          attack: { dmgType: 'arts' },
          onStart({ battle, unit }) { battle.removeBuff(unit, STACK_KEY); },
          onEnd({ battle, unit }) {
            // "技能结束时对周围所有敌人造成相当于攻击力N%的法术伤害" — the stacks still apply (mods come off after onEnd)
            const scale = num(b2.atk_scale, 1);
            for (const e of battle.foesInRadius(unit.x, unit.y, RING1, true)) hitBack(battle, unit, e, scale, ['skill', 'pianst:s2']);
            battle.fx('aoe', { x: unit.x, y: unit.y, radius: RING1, id: unit.id, dmgType: 'arts', skill: 'pianst_2' });
            battle.removeBuff(unit, STACK_KEY);
          },
        },
      };
    return {
      // 默认技能（defaultSkillIndex 1）也必须有 `skill`：只写 `skills` 时**默认形态**拿不到 spec
      // （engine 的 u.skill.spec 为空 ⇒ 技能放不出来；test 的「has a skill spec」也读它）。
      skill: specs[S2],
      skills: specs,
      talents: [{
        install(battle, unit) {
          // 回声: RES +magic_resistance
          const res = num(t0.magic_resistance);
          if (res > 0) statBuff(battle, unit, ECHO_KEY, { resFlat: res });
          // 回声: every enemy arts damage instance he takes answers with ATK × atk_scale arts on its source
          if (!(echoScale > 0)) return;
          battle.on('damaged', (ctx) => {
            if (ctx.target !== unit || ctx.type !== 'arts' || !byEnemyAttack(ctx)) return;
            const s = ctx.source;
            if (!s || s.side !== 'enemy') return;
            hitBack(battle, unit, s, echoScale, ['talent', 'pianst:echo']);
          }, { owner: unit });
        },
      }],
      install(battle, unit) {
        // 曲惊四座: one ATK stack per enemy damage instance while it runs
        if (perStack > 0) {
          battle.on('damaged', (ctx) => {
            if (ctx.target !== unit || !skillOn(unit, S2) || !byEnemyAttack(ctx)) return;
            battle.addBuff(unit, { key: STACK_KEY, refresh: 'stack', stacks: 1, maxStacks, mods: { atkPct: perStack }, tags: ['skill'] });
          }, { owner: unit });
        }
        // AST-X 日复一日: while a skill runs, his attacks and the damage he takes deal ATK × atk_scale extra arts
        if (moduleScale > 0) {
          battle.on('hit', (ctx) => {
            const t = ctx.target;
            if (ctx.source !== unit || !ctx.dmg || !ctx.dmg.isAttack || !t || t.side !== 'enemy' || !anySkillOn(unit)) return;
            if (Array.isArray(ctx.dmg.tags) && ctx.dmg.tags.includes(AFT_TAG)) return;
            battle.dealDamage(unit, t, { amount: unit.s.atk * moduleScale, type: 'arts', canDodge: false, tags: ['module', AFT_TAG] });
          }, { owner: unit, priority: 40 });
          battle.on('damaged', (ctx) => {
            if (ctx.target !== unit || !anySkillOn(unit) || !up(unit) || !byEnemyAttack(ctx)) return;
            const s = ctx.source;
            if (!s || s.side !== 'enemy') return;
            battle.dealDamage(unit, s, { amount: unit.s.atk * moduleScale, type: 'arts', canDodge: false, tags: ['module', AFT_TAG] });
          }, { owner: unit });
        }
      },
    };
  },
};