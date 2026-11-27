// server/sim/content/kits/ops/chess_char_2_20-bluep.js — 蓝毒 (char_129_bluep) kit（引擎内容）。
// 由工坊 kit 迁入；官方 kit 契约是 export default { <baseChessId>: (bb, chess, def) => Kit }，
// 与工坊包「直接导出一个函数」不同，所以包了一层映射表。
// 数值来自 data/chess.json 的 skill.bb（由官方 skill_table 生成），改数据即生效。

import { num, skillRec } from '../shared/tier1.js';

const S1 = 'skchr_bluep_1';
const S2 = 'skchr_bluep_2';

export default {
  chess_char_2_20_a: (bb, chess, def) => {
  void bb; void def;
  const r1 = skillRec(chess, S1) || {};
  const r2 = skillRec(chess, S2) || {};
  const b1 = r1.bb || {};
  const b2 = r2.bb || {};
  const s1Scale = num(b1.atk_scale, 2);
  const s2Atk = num(b2.atk, 0.5);
  const s2Times = Math.max(1, Math.floor(num(b2['attack@times'], 2)));
  const s2Dur = num(r2.duration, 20);

  return {
    // 默认技能 = S1（自动触发，下次攻击额外打一个目标）
    skill: {
      kind: 'instant',
      attack: { atkScale: s1Scale, extraTargets: 1 },
    },
    skills: {
      [S1]: {
        kind: 'instant',
        attack: { atkScale: s1Scale, extraTargets: 1 },
      },
      [S2]: {
        kind: 'duration',
        duration: s2Dur,
        mods: { atkPct: s2Atk },
        attack: { extraTargets: s2Times, extraHitMain: 1 },
      },
    },
    talents: [],
  };
  },
};
