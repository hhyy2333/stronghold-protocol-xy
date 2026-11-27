// server/sim/content/kits/ops/chess_char_3_90-highmo.js — 海沫 (char_4066_highmo) kit（引擎内容）。
// 由工坊 kit 迁入；官方 kit 契约是 export default { <baseChessId>: (bb, chess, def) => Kit }，
// 与工坊包「直接导出一个函数」不同，所以包了一层映射表。
// 数值来自 data/chess.json 的 skill.bb（由官方 skill_table 生成），改数据即生效。

import { num, skillRec } from '../shared/tier1.js';

const S1 = 'skchr_highmo_1';
const S2 = 'skchr_highmo_2';
/** 收割者特性：每攻击到一个敌人回复自身 50 生命（官方特性文本里的固定值，数据表里没有这个键）。 */
const TRAIT_HEAL_PER_HIT = 50;

export default {
  chess_char_3_90_a: (bb, chess, def) => {
  void bb; void def;
  const r1 = skillRec(chess, S1) || {};
  const r2 = skillRec(chess, S2) || {};
  const b1 = r1.bb || {};
  const b2 = r2.bb || {};
  const s1Scale = num(b1.atk_scale, 1.65);
  const s2Atk = num(b2.atk, 0.6);
  const s2Dodge = num(b2.prob, 0.6);
  const s2Dur = num(r2.duration, 20);

  return {
    skill: { kind: 'instant', attack: { atkScale: s1Scale, hits: 2 } },
    skills: {
      [S1]: { kind: 'instant', attack: { atkScale: s1Scale, hits: 2 } },
      [S2]: { kind: 'duration', duration: s2Dur, mods: { atkPct: s2Atk, dodgePhys: s2Dodge } },
    },
    talents: [{
      install(battle, unit) {
        // 每命中一个敌人回 50 生命（上限 = 阻挡数，按命中数自然满足）
        battle.on('damaged', (ctx) => {
          if (ctx.source !== unit) return;
          if (!ctx.dmg || !ctx.dmg.isAttack) return;
          if (!ctx.target || ctx.target.side !== 'enemy') return;
          if (!unit.alive) return;
          battle.heal(unit, unit, TRAIT_HEAL_PER_HIT, { self: true, tags: ['trait'] });
        }, { owner: unit });
      },
    }],
  };
  },
};
