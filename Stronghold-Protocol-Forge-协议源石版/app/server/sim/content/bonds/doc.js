// server/sim/content/bonds/doc.js — 官方 act3 核心盟约【聚合】（docShip）的战斗逻辑。
//
// 与官方 23 条同一条通道：本文件由 content/bonds.js 的 PARTS 装载，只需 export function install(battle)。
// 数据（bb / 阈值 / 成员）来自 data/bonds.json；缺数据时用 DEFAULTS（官方解包 autochess/bonds.json · docShip.effectBuffs）。
//
// **语义来源**：参照实现 regimen-code bonds/regimen.js 的 doc()（351–384 行），整段照语义移植：
//   阈值 2 / 3（官方 descriptionScaling.bondPhaseCountList [2, 3]），bb：
//     · heal_base .16 + heal_per_stack .0012 × L —— 每秒回复**攻击力**的这个比例的生命值（hpRegen 属性，不走治疗流程）
//     · ep_heal_base .08 + ep_heal_per_stack .0006 × L —— 每秒恢复**攻击力**的这个比例的元素损伤（reduceElement）
//     · 3 人档：damage_res_base .15 + damage_res_per_stack .0008 × L 的庇护（物理 / 法术同时吃 ×(1 - res)）
//   每 battle.dt 刷一次：对每名成员、每名**在它攻击范围内**的同侧单位（含队友的干员；排除 device / hidden / removed）
//   挂一条 buff，key = `bond:doc:aura:<成员id>:<目标id>`；成员离开或目标离开范围就撤掉（held / live 集合）。
//   数值每 0.3 秒重算一次快照（snapshots 的 next），不是每 tick 重算。
//   元素损伤恢复走 reduceElement：绕过禁疗与治疗倍率；成员离场 / 隐藏 / 目标离开范围即停（onTick 里再判一次）。
//   每名玩家一套 held / snapshots —— 一个玩家离场不会清掉另一个玩家的光环。
//
// 与参照实现的一处差别（只影响表现）：参照实现给 buff 带 `status: 'protect'`（客户端的庇护图标）；本引擎的
// STATUS 目录里没有 protect，所以这里不加 status，只保留物理 / 法术两条 ×(1 - res) 的乘区（机制部分完全一致）。

import * as S from '../support/index.js';

/** 本模块服务的盟约（与 data/bonds.json 的键逐字一致）。 */
const BOND = 'docShip';
/** 光环 buff 的 key 前缀（后面接 成员id : 目标id）。 */
const AURA = 'bond:doc:aura';
/** 数值快照的重算间隔（秒）—— 参照实现同值。 */
const SNAPSHOT = 0.3;

/** 官方黑板值（解包 autochess/bonds.json · docShip.effectBuffs[0].blackboard），缺数据时兜底。 */
const DEFAULTS = Object.freeze({
  heal_base: 0.16, heal_per_stack: 0.0012,
  ep_heal_base: 0.08, ep_heal_per_stack: 0.0006,
  damage_res_base: 0.15, damage_res_per_stack: 0.0008,
  power_bond_char_cnt: 3,
});

/** 本盟约的黑板数值：bbStr.key 那一份优先，退回记录顶层 bb，再退回 DEFAULTS。 */
function readConfig() {
  const rec = S.bondRecord(BOND);
  const fromBuff = S.buffParams(rec, 'act3autochess_bond_eff_doc');
  const top = rec && typeof rec.bb === 'object' && rec.bb ? rec.bb : null;
  const cfg = {};
  for (const key of Object.keys(DEFAULTS)) {
    const raw = S.num(fromBuff && fromBuff[key], S.num(top && top[key], NaN));
    cfg[key] = Number.isFinite(raw) ? raw : DEFAULTS[key];
  }
  cfg.power_bond_char_cnt = Math.max(1, Math.floor(cfg.power_bond_char_cnt));
  return cfg;
}

/** `base + per × 层数`（官方这三条都没有 `_max` 封顶键）。 */
const scaled = (cfg, stem, L) => S.num(cfg[`${stem}_base`], 0) + S.num(cfg[`${stem}_per_stack`], 0) * L;

/** 二档（3 人）：官方括号「在场3名【聚合】干员」。 */
function atPower(battle, pid, cfg) {
  if (!S.bondActive(battle, pid, BOND)) return false;
  if (S.bondTier(battle, pid, BOND) >= 2) return true;
  return S.num(S.bondState(battle, pid, BOND)?.count, 0) >= cfg.power_bond_char_cnt;
}

/**
 * 装上本包这一名玩家的【聚合】光环。
 * @param {any} battle @param {number|string} pid @param {Record<string, number>} cfg
 */
function installFor(battle, pid, cfg) {
  /** key → { unit, source, values, three }：当前挂着的光环。 */
  const held = new Map();
  /** 成员 → 数值快照（每 0.3 秒重算一次，参照实现同款）。 */
  const snapshots = new Map();
  battle.every(battle.dt, () => {
    const live = new Set();
    const L = S.bondLayers(battle, pid, BOND);
    const three = atPower(battle, pid, cfg);
    for (const m of S.bondMembers(battle, pid, BOND, { fieldOnly: true })) {
      if (m.hidden || m.removed) continue;
      let values = snapshots.get(m);
      if (!values || battle.time + 1e-9 >= values.next) {
        const atk = S.num(m.s.atk, 0);
        values = {
          next: battle.time + SNAPSHOT,
          three,
          hp: atk * scaled(cfg, 'heal', L),
          ep: atk * scaled(cfg, 'ep_heal', L),
          protect: Math.max(0, Math.min(1, scaled(cfg, 'damage_res', L))),
        };
        snapshots.set(m, values);
      }
      for (const u of battle.allyUnits) {
        if (!S.onField(u) || u.hidden || u.removed || u.kind === 'device' || !S.inRange(m, u)) continue;
        const key = `${AURA}:${m.id}:${u.id}`;
        live.add(key);
        const old = held.get(key);
        if (!old || old.values !== values || old.three !== three || !u.findBuff(key)) {
          battle.addBuff(u, {
            key,
            source: m,
            mods: {
              hpRegen: values.hp,
              ...(three ? { physTakenMul: 1 - values.protect, artsTakenMul: 1 - values.protect } : {}),
            },
            // 元素损伤恢复：不走治疗流程（reduceElement），成员离场 / 隐藏 / 目标离开范围就停
            onTick: ({ dt }) => {
              if (S.onField(m) && !m.hidden && S.inRange(m, u)) battle.reduceElement(u, values.ep * dt);
            },
          });
          held.set(key, { unit: u, source: m, values, three });
        }
      }
    }
    // 成员离开 / 目标离开范围 / 目标退场：撤掉对应的那一份
    for (const [key, value] of held) {
      if (live.has(key)) continue;
      battle.removeBuff(value.unit, key);
      held.delete(key);
    }
    for (const m of [...snapshots.keys()]) if (!S.onField(m) || m.hidden || m.removed) snapshots.delete(m);
  }, { immediate: true });
}

/**
 * 装上本包的战斗逻辑（content/bonds.js 的 PARTS 调用一次，整场战斗一次）。
 * @param {any} battle
 */
export function install(battle) {
  if (!battle || !Array.isArray(battle.players) || typeof battle.on !== 'function') return;
  const cfg = readConfig();
  for (const p of battle.players) {
    const pid = p.playerId;
    if (!S.bondActive(battle, pid, BOND)) continue;
    if (!S.bondMembers(battle, pid, BOND).length) continue;
    installFor(battle, pid, cfg);
  }
}
