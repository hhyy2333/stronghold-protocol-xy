// server/sim/content/kits/ops/chess_char_3_91-hbound.js — 旅骨 (char_4232_hbound) kit（引擎内容）。
// 由工坊 kit 迁入；官方 kit 契约是 export default { <baseChessId>: (bb, chess, def) => Kit }，
// 与工坊包「直接导出一个函数」不同，所以包了一层映射表。
// 数值来自 data/chess.json 的 skill.bb（由官方 skill_table 生成），改数据即生效。

import { num, skillRec } from '../shared/tier1.js';

const S1 = 'skchr_hbound_1';
const S2 = 'skchr_hbound_2';
/** 区域持续被判定的间隔（秒）。 */
const TICK_S = 1;

export default {
  chess_char_3_91_a: (bb, chess, def) => {
  void bb; void def;

  /** 投一个炼金单元到当前目标（没有目标就丢到身前 1 格），返回区域描述。 */
  function throwUnit(battle, unit) {
    const target = unit.attackTarget ?? unit.mem.lastTarget ?? null;
    const x = target ? target.x : unit.x + 1;
    const y = target ? target.y : unit.y;
    const r = 1.5;
    battle.fx('zone', { x, y, id: unit.id, r, duration: 1 });
    return { x, y, r };
  }

  /** 每秒对区域内地表敌人结算：减速 + 法术持续伤害。 */
  function pulse(battle, unit, zone, cfg) {
    const foes = battle.foesInRadius(zone.x, zone.y, zone.r).filter((e) => e && e.alive && !e.isFlying);
    if (!foes.length) return;
    const atk = unit.s.atk;
    for (const e of foes) {
      if (cfg.slow) battle.applyStatus(e, 'slow', { duration: TICK_S * 1.5, value: -cfg.slow, source: unit });
      battle.dealDamage(unit, e, {
        amount: atk * cfg.atkScale, type: 'arts', isSkill: true, canDodge: false, tags: ['dot', 'periodic'],
      });
      if (cfg.heavyScale > 0 && num(e.s.massLevel, 0) >= cfg.heavyMass) {
        battle.dealDamage(unit, e, {
          amount: atk * cfg.heavyScale, type: 'arts', isSkill: true, canDodge: false, tags: ['dot', 'periodic'],
        });
      }
    }
  }

  /** 挂一个区域：每 TICK_S 秒结算一次，共 dur 秒。 */
  function installZone(battle, unit, cfg) {
    const zone = throwUnit(battle, unit);
    let left = cfg.dur;
    // battle.every 的回调签名是 (battle, scheduled)，不是对象解构
    const timer = battle.every(TICK_S, (b) => {
      if (!unit.alive || b.finished) { timer.cancel(); return; }
      left -= TICK_S;
      if (left <= -1e-9) { timer.cancel(); return; }
      pulse(b, unit, zone, cfg);
    });
    return timer;
  }

  const r1 = skillRec(chess, S1) || {};
  const r2 = skillRec(chess, S2) || {};
  const b1 = r1.bb || {};
  const b2 = r2.bb || {};
  const cfg1 = {
    atkScale: num(b1.atk_scale, 0.8), dur: num(b1.projectile_delay_time, 10),
    slow: Math.abs(num(b1.move_speed, -0.5)), heavyScale: 0, heavyMass: Infinity,
  };
  const cfg2 = {
    atkScale: num(b2.atk_scale, 0.2), dur: num(b2.projectile_delay_time, 35),
    slow: Math.abs(num(b2.move_speed, -0.7)),
    heavyScale: num(b2.heavy_atk_scale, 1.8), heavyMass: num(b2.value, 3),
  };

  return {
    // 默认技能 = S1
    skill: {
      kind: 'instant',
      onStart({ battle, unit }) { installZone(battle, unit, cfg1); },
    },
    skills: {
      [S1]: { kind: 'instant', onStart({ battle, unit }) { installZone(battle, unit, cfg1); } },
      [S2]: { kind: 'instant', onStart({ battle, unit }) { installZone(battle, unit, cfg2); } },
    },
    talents: [],
  };
  },
};
