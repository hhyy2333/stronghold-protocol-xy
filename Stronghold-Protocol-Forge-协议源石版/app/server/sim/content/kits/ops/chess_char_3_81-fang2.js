// server/sim/content/kits/ops/chess_char_3_81-fang2.js — 历阵锐枪芬 (char_1036_fang2) kit, tier 3.
// Conventions of the tier-3 kits: ../shared/tier3.js; kit contract and rules: ../README.md.
//
// 棋子行（chess_char_3_81_a / _b，tier 3，卡西米尔 + 远见）由 tools/act3-bonds.mjs 的 ACT3_KAZIMIERZ_CHESS 注入
// （官方 act3 的 chess_char_3_21_a，PRESET 自身即补位）。**这份 kit 是补写的**：卡西米尔换 act3 那一轮只加了行与
// 特质，漏了这个文件 —— tier3 那条「每个可见棋子都有 hand-authored kit」的守卫因此一直红着
// （test/content/kits_t3.test.js）。
//
// 数值全部来自 blackboard（zh_CN，data/chess.json 的普通 Lv4 / 精锐 Lv7）：
// - 特性 冲锋手「击杀敌人后获得1点部署费用，撤退时返还初始部署费用」—— 由职业行（professions.js installCharger，
//   读 profile.dpOnKill = trait bb cost）实现，kit 侧不重复写。
// - T1 战术协同「部署费用-3，再部署时间-1」（bb runtime_cost / value）：部署费用与再部署时间都由对局 / 复活计算
//   读 talent blackboard 得到，不是战斗内效果，kit 不写。
// - S1 skchr_fang2_1（AUTO，可充能1次）「下一次攻击变为攻击力135%的二连击，且击败敌人后部署费用回复+1」——
//   charges 形态的一次攻击：atk_scale + hits 2（二连击）。「击败敌人后部署费用回复+1」**额外**发 1 点（职业特性
//   那 1 点由 installCharger 照发，这里是技能多给的那 1 点）：onStart 时挂一个 kill 钩子，那次待发攻击打完 /
//   技能结束 / 阵亡时用 battle.off(handle) 摘掉（charges 技能在 pending 期间只 active 一次，见 skills.js）。
// - S2 skchr_fang2_2（PASSIVE）「攻击力+85%，防御力+25%，阻挡数+1，同时攻击阻挡的所有敌人」—— 常驻属性技能：
//   statSkill 读 atk / def；block_cnt 走 mods.blockCnt；最后半句是引擎 profile 的 hitAllBlocked（ai.js targetCount：
//   「普通攻击最大目标数等于阻挡数（不会低于1），被阻挡的优先」—— 与 强攻手 / 重剑手 / 推击手 同一个字段）。

import { num, defOf, altSkills, statSkill } from '../shared/tier3.js';

export default {
  // ---- 3_81 历阵锐枪芬 · 冲锋手 — S1 二连击（带充能）+ 击杀回费；S2 站桩攻防、阻挡 +1、同时攻击被阻挡者
  chess_char_3_81_a: (bb, chess, def) => {
    const d = defOf(chess, def);
    const charges = Math.max(1, Math.floor(num(d.skill?.maxCharges, 1)));
    const dpOnKill = num(bb.cost, 0);
    return {
      skill: {
        kind: charges > 1 ? 'charges' : 'instant',
        attack: { atkScale: num(bb.atk_scale, 1), hits: 2 },   // 二连击
        onStart({ battle, unit }) {
          if (!(dpOnKill > 0)) return;
          // 「击败敌人后部署费用回复+1」：只在这一次技能的攻击窗口里生效。
          const handle = battle.on('kill', (ctx) => {
            if (ctx.killer !== unit || ctx.victim.side !== 'enemy') return;
            battle.addDp(unit.ownerId, dpOnKill);
            battle.fx('dp', { x: unit.x, y: unit.y, n: dpOnKill, id: unit.id });
          }, { owner: unit });
          const stop = () => { if (handle) battle.off(handle); };
          battle.on('skillEnd', ({ unit: u }) => { if (u === unit) stop(); }, { owner: unit });
          battle.on('death', (c) => { if (c.unit === unit) stop(); }, { owner: unit });
        },
      },
      // S2 攻击力强化·δ型（PASSIVE）：atk / def / block_cnt 全从黑板读 + 同时攻击被阻挡的所有敌人
      skills: altSkills(chess, d, bb, {
        skchr_fang2_2: (s) => {
          const base = statSkill(s);
          return { ...base, mods: { ...base.mods, blockCnt: num(s.bb?.block_cnt) }, attack: { hitAllBlocked: true } };
        },
      }),
    };
  },
};
