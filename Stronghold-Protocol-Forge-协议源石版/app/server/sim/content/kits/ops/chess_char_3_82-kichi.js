// server/sim/content/kits/ops/chess_char_3_82-kichi.js — 吉星 (char_4203_kichi) kit, tier 3.
// Conventions of the tier-3 kits: ../shared/tier3.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table / uniequip_table (zh_CN, this checkout's
// .cache/gamedata/excel) and PRTS 吉星 / 散射射手. The chess row (chess_char_3_82_a, tier 3) is built by the data layer
// (tools/act3-bonds.mjs); 吉星's official default skill is index 1 = S2 吉星高照！, so the "skill" spec below is S2.
// - Trait (散射射手) "攻击范围内的所有敌人，对自己前方一横排的敌人攻击力提升至150%": the profession (professions.js
//   reaperrange: allInRange + the ×frontScale dmgMul on the trait rangeGrid / the front line). The module RPR-X keeps
//   the same line at 160 % (trait bb atk_scale, read by TUNE.reaperrange) — nothing of it here.
// - T1 好运连击！"上场后每击倒过一种敌人，自身造成的伤害+6%，最多叠加2次" (RPR-X stage 2: +8 % ×3, stage 3: +8 % ×4;
//   bb damage_scale / max_stack_cnt): one stack per DISTINCT enemy type she knocks out (keyed by the victim's defId),
//   counted since her deployment ("上场后" — every deployment starts over), each stack adding damage_scale to every
//   instance of damage she deals. [ASSUMED: the stacks are added together (1 + n × 6 %), not multiplied — the text names
//   one flat "造成伤害+N%" per stack; and "一种敌人" is read as the enemy record (defId), not its display name.]
// - S1 欢迎您来！(MANUAL, duration 33/36 s, time SP 55/50): the attack interval +base_attack_time (a flat +0.5 s) and
//   after each of her attacks her ATK rises by atk (15 % / 20 %) until the skill ends, at most max_stack_cnt (4) times.
// - S2 吉星高照！(MANUAL, duration 27/30 s, time SP 47/44): the attack interval +base_attack_time (+0.7 s), ATK +atk
//   (45 % / 60 %), and every attack applies one of three statuses to the enemies it hits, cycling in this order:
//   停顿 attack@unmoveable s → 束缚 attack@sluggish s → 晕眩 attack@stun s → 停顿 … (the blackboard keys are named after
//   the neighbour they are not, so the mapping is written out instead of read by name).
// - Auto-cast trigger: the data's (tools/build-data.mjs resolveTrigger); both skills are MANUAL 散射射手 skills on the
//   basic strategy with no 技能范围 of their own, so they stay DEFAULT.

import { num, talentBb, altSkills, defOf } from '../shared/tier3.js';

const S1 = 'skchr_kichi_1';   // 欢迎您来！ (the alternate; 吉星高照！S2 is the default, carried by "skill")
/**
 * S2's cycle, read off the TEXT (skill_table: 停顿{attack@unmoveable}秒 → 束缚{attack@sluggish}秒 → 晕眩{attack@stun}
 * 秒): each status is bound to its key explicitly.
 */
const CYCLE = Object.freeze([
  Object.freeze({ status: 'sluggish', key: 'attack@unmoveable' }),
  Object.freeze({ status: 'bind', key: 'attack@sluggish' }),
  Object.freeze({ status: 'stun', key: 'attack@stun' }),
]);

export default {
  chess_char_3_82_a: (bb, chess, def) => {
    const d = defOf(chess, def);
    const t0 = talentBb(d, 0);
    const dmgScale = num(t0.damage_scale);
    const maxStacks = Math.max(0, Math.floor(num(t0.max_stack_cnt, 2)));
    const cycle = CYCLE.map((c) => ({ status: c.status, duration: num(bb[c.key]) }));
    return {
      // 吉星高照！: ATK +, attack interval +, one status of the cycle per attack
      skill: {
        kind: 'duration',
        mods: { batPct: num(bb.base_attack_time, 0), atkPct: num(bb.atk) },
        onStart({ battle, unit }) {
          unit.mem.kichiStep = 0;
          battle.fx('buff', { x: unit.x, y: unit.y, id: unit.id, kind: 'kichi_cycle' });
        },
        onAttack({ battle, unit, targets }) {
          const list = (targets || []).filter((t) => t && t.alive && t.side === 'enemy');
          if (!list.length) return;
          const step = (unit.mem.kichiStep ?? 0) % cycle.length;
          const cur = cycle[step];
          unit.mem.kichiStep = (step + 1) % cycle.length;
          if (!(cur.duration > 0)) return;
          for (const e of list) if (e.alive) battle.applyStatus(e, cur.status, { duration: cur.duration, source: unit });
        },
      },
      skills: altSkills(chess, d, bb, {
        // 欢迎您来！: ATK a stack after every attack, at most max_stack_cnt
        [S1]: (s) => ({
          kind: 'duration',
          mods: { batPct: num(s.bb.base_attack_time, 0) },
          onAttack({ battle, unit }) {
            const per = num(s.bb.atk);
            const max = Math.max(0, Math.floor(num(s.bb.max_stack_cnt, 4)));
            if (!(per > 0) || !(max > 0)) return;
            battle.addBuff(unit, { key: 'skill:kichi_stack', refresh: 'stack', stacks: 1, maxStacks: max, mods: { atkPct: per }, tags: ['skill'] });
          },
        }),
      }),
      talents: [{
        install(battle, unit) {
          // 好运连击！: one stack per distinct enemy type knocked out since her deployment
          if (!(dmgScale > 0) || !(maxStacks > 0)) return;
          let kinds = new Set();
          battle.on('deploy', (ctx) => { if (ctx.unit === unit) kinds = new Set(); }, { owner: unit });
          battle.on('kill', (ctx) => {
            if (ctx.killer !== unit || !ctx.victim || ctx.victim.side !== 'enemy') return;
            const id = ctx.victim.defId ?? ctx.victim.def?.id ?? ctx.victim.id;
            if (kinds.has(id) || kinds.size >= maxStacks) return;
            kinds.add(id);
            unit.mem.kichiLuck = kinds.size;
            battle.addBuff(unit, { key: 'talent:kichi_luck', refresh: 'replace', tags: ['talent'], data: { n: kinds.size } });
            battle.fx('buff', { x: unit.x, y: unit.y, id: unit.id, kind: 'kichi_luck', n: kinds.size });
          }, { owner: unit });
          // the bonus is additive ("造成伤害+6%" a stack, PRTS does not print 乘算), on every instance she deals
          battle.on('hit', (ctx) => {
            if (ctx.source !== unit || !ctx.dmg) return;
            const n = unit.mem.kichiLuck ?? 0;
            if (n > 0) ctx.dmg.mul *= 1 + dmgScale * n;
          }, { owner: unit, priority: 25 });
        },
      }],
    };
  },
};
