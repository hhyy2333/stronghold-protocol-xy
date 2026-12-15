// server/sim/content/bonds/iberia.js — 官方 act3 核心盟约【伊比利亚】（iberiaShip）的战斗逻辑。
//
// 与官方 23 条同一条通道：本文件由 content/bonds.js 的 PARTS 装载，只需 export function install(battle)。
// 数值全部从 data/bonds.json 的 bb 读（缺数据时用 DEFAULTS = 官方解包值兜底）。
//
// **语义来源**：参照实现 regimen-code bonds/regimen.js 的 iberia()（296–334 行），整段照语义移植：
//   1. 每次造成伤害（`damaged`，结算之后）给目标挂「每秒受到来源攻击力 × dot_atk_scale 的持续法术伤害」：
//        dot_atk_scale = dot_atk_scale_base .11 + dot_atk_scale_per_stack .0006 × 层数，**再乘 dot 层数**，
//        每层每秒、至多 10 层、持续 dot_duration 10 秒；同一来源 0.2 秒内只叠一次（原生 `:cd:` 防刷）。
//   2. 6 人档（power_bond_char_cnt 6）：dot 整体 ×2（**同一条 buff 的数值翻倍**，不是额外一条）；同时叠减速
//        moveMul = 1 + move_speed(-0.04) × 减速层数，减速层数上限 max_stack_cnt 20（⇒ 最慢 -80%），持续 speed_duration 10；
//        减速层数与 dot 层数各自独立计数。
//   3. 6 人档：每次造成伤害还有 prob_base .20（+ per_stack×层数）的概率把这次伤害弹射到周围 range_radius 1.7 格内的
//        另一个敌人，造成 攻击力 × atk_scale 3 的法术伤害；**弹射伤害不能再弹射**（用 tag iberia_p_damage 挡，
//        但它仍可以照常刷 dot）。
//   4. 触发通道是 `damaged`（不是 hit）：排除 `addition` / `hpLoss` tag 与 element 类型；来源按
//        `c.source?.alive ? c.source : c.credit?.alive ? c.credit : null` 回落（原生 MODIFIER_ORIGINAL_SOURCE 的语义）。
//   5. 施法者离线后 dot 继续按**最后一次记录的攻击力**结算（atkCache）；来源彻底不存在 / 从未记录则不再结算。
//
// 三个速度键在官方 bb 里是**扁平 key 名**（形如 `act3autochess_bond_eff_iberia[enemy][speed].move_speed`），
// 不是嵌套对象 —— 直接按字符串取。
//
// 与参照实现的唯一差别（引擎能力）：参照实现的 dealDamage 认 `skipModifierEvent`，本引擎没有这个开关，所以省掉；
// 其余字段（noSp / ignoreSelect / sourceless / tags）照抄。

import * as S from '../support/index.js';

/** 本模块服务的盟约（与 data/bonds.json 的键逐字一致）。 */
const BOND = 'iberiaShip';
/** 本模块所有输出的 tag 前缀（按 'bond:' 前缀与其它内容隔离）。 */
const TAG = 'bond:iberia';
/** 弹射伤害的 tag：带它的伤害不能再弹射（但照常刷 dot）。 */
const BOUNCE_TAG = 'iberia_p_damage';
/** dot 层数上限（官方正文「至多叠加10次」，不是黑板键）。 */
const DOT_MAX_STACKS = 10;

/** 官方速度三键：扁平 key 名，直接按字符串取（见文件头）。 */
const SPEED_MOVE = 'act3autochess_bond_eff_iberia[enemy][speed].move_speed';
const SPEED_DURATION = 'act3autochess_bond_eff_iberia[enemy][speed].speed_duration';
const SPEED_MAX_STACK = 'act3autochess_bond_eff_iberia[enemy][speed].max_stack_cnt';

/** 官方黑板值（解包 autochess/bonds.json · iberiaShip.effectBuffs 的 [enemy] 变体），缺数据时兜底。 */
const DEFAULTS = Object.freeze({
  dot_duration: 10,
  dot_atk_scale_base: 0.11,
  dot_atk_scale_per_stack: 0.0006,
  power_bond_char_cnt: 6,
  prob_base: 0.2,
  prob_per_stack: 0,
  range_radius: 1.7,
  atk_scale: 3,
  [SPEED_MOVE]: -0.04,
  [SPEED_DURATION]: 10,
  [SPEED_MAX_STACK]: 20,
});

/** 测试注入点：null ⇒ battle.rng()。 */
export const deps = { roll: null };
const roll = (battle) => (typeof deps.roll === 'function' ? deps.roll(battle) : battle.rng());

/** 本盟约的黑板数值：[enemy] 变体优先 → 普通变体 → 记录顶层 bb → DEFAULTS。 */
function readConfig() {
  const rec = S.bondRecord(BOND);
  const fromEnemy = S.buffParams(rec, 'act3autochess_bond_eff_iberia[enemy]');
  const fromSelf = S.buffParams(rec, 'act3autochess_bond_eff_iberia');
  const top = rec && typeof rec.bb === 'object' && rec.bb ? rec.bb : null;
  const cfg = {};
  for (const key of Object.keys(DEFAULTS)) {
    const raw = S.num(fromEnemy && fromEnemy[key], S.num(fromSelf && fromSelf[key], S.num(top && top[key], NaN)));
    cfg[key] = Number.isFinite(raw) ? raw : DEFAULTS[key];
  }
  cfg.power_bond_char_cnt = Math.max(1, Math.floor(cfg.power_bond_char_cnt));
  return cfg;
}

/** `stem_base + stem_per_stack × 层数`（官方这几条都没有 `_max` 封顶键）。 */
const scaled = (cfg, stem, L) => S.num(cfg[`${stem}_base`], 0) + S.num(cfg[`${stem}_per_stack`], 0) * L;

/** 二档（6 人）：官方括号「6名不同【伊比利亚】干员」。 */
function atPower(battle, pid, cfg) {
  if (!S.bondActive(battle, pid, BOND)) return false;
  if (S.bondTier(battle, pid, BOND) >= 2) return true;
  return S.num(S.bondState(battle, pid, BOND)?.count, 0) >= cfg.power_bond_char_cnt;
}

/** 一个单位是不是某名玩家的【伊比利亚】成员（召唤物按它的 ownerUnit 认）。 */
function memberOf(battle, unit, pid) {
  if (!unit || unit.ownerId !== pid) return null;
  const who = unit.kind === 'token' ? unit.ownerUnit : unit;
  if (!who || !S.isMember(battle, who, BOND)) return null;
  return who;
}

/**
 * 装上本包这一名玩家的【伊比利亚】逻辑。
 * @param {any} battle @param {number|string} pid @param {Record<string, number>} cfg
 */
function installFor(battle, pid, cfg) {
  const L = () => S.bondLayers(battle, pid, BOND);
  /** 0.2 秒同源去重：原生 `:cd:` buff 的时长（常数，见参照实现）。 */
  const CD = 0.2;
  battle.on('damaged', (c) => {
    const t = c && c.target;
    if (!t || t.side !== 'enemy' || !c.dmg || c.dmg.cancel) return;
    if (c.type === 'element' || c.type === 'elemental') return;
    const tags = Array.isArray(c.dmg.tags) ? c.dmg.tags : null;
    if (tags && (tags.includes('addition') || tags.includes('hpLoss'))) return;
    // 重入纪律（docs/SIM.md 的 content 重入规则）：本模块自己的 dot 每秒伤害带 [TAG, 'dot']，不能再当作「造成伤害」
    // 去叠层 / 刷时长 / 触发弹射，否则 dot 会自我续命（参照实现在原生事件上靠「持续伤害不算 ON_AFTER_OUTPUT_DAMAGE」
    // 隐式避开这一点；本引擎的 damaged 对 dot 也会发，所以在这里显式挡掉）。
    if (tags && tags.includes('dot') && tags.includes(TAG)) return;
    // 来源回落：source 死了才退回 credit（原生 MODIFIER_ORIGINAL_SOURCE 的语义）
    const source = c.source && c.source.alive ? c.source : c.credit && c.credit.alive ? c.credit : null;
    if (!source) return;
    const who = memberOf(battle, source, pid);
    if (!who) return;
    const six = atPower(battle, pid, cfg);
    const dotKey = `${TAG}:dot:${source.id}`;
    const cdKey = `${TAG}:cd:${source.id}`;
    if (t.findBuff(cdKey)) return;
    battle.addBuff(t, { key: cdKey, source, duration: CD });
    const dot = t.findBuff(dotKey);
    if (dot) {
      dot.stacks = Math.min(DOT_MAX_STACKS, S.num(dot.stacks, 1) + 1);
      dot.duration = cfg.dot_duration;
      dot.timeLeft = cfg.dot_duration;
      dot.data.power = six;
    } else {
      battle.addBuff(t, {
        key: dotKey,
        source,
        duration: cfg.dot_duration,
        maxStacks: DOT_MAX_STACKS,
        interval: 1,
        tags: [TAG],
        data: { power: six, atkCache: 0 },
        onTick: ({ buff }) => {
          const base = scaled(cfg, 'dot_atk_scale', L()) * S.num(buff.stacks, 1) * (buff.data.power ? 2 : 1);
          if (!(base > 0)) return;
          const alive = !!(source && source.alive);
          const atk = alive ? S.num(source.s.atk, 0) : S.num(buff.data.atkCache, 0);
          if (!(atk > 0)) return;
          battle.dealDamage(alive ? source : null, t, {
            amount: atk * base, type: 'arts', canDodge: false, noSp: true, ignoreSelect: true,
            sourceless: !alive, tags: [TAG, 'dot'],
          });
          if (alive) buff.data.atkCache = atk;
        },
      });
    }
    if (!six) return;
    // 6 人档：减速（层数与 dot 层数各自独立）
    const oldSlow = t.findBuff(`${TAG}:slow`);
    const slowCount = Math.min(Math.max(1, Math.floor(cfg[SPEED_MAX_STACK])), S.num(oldSlow && oldSlow.data && oldSlow.data.count, 0) + 1);
    battle.addBuff(t, {
      key: `${TAG}:slow`,
      duration: cfg[SPEED_DURATION],
      data: { count: slowCount },
      mods: { moveMul: Math.max(0.01, 1 + cfg[SPEED_MOVE] * slowCount) },
    });
    // 弹射：带弹射 tag 的伤害不能再弹射（但它照常刷 dot，见上）
    if (tags && tags.includes(BOUNCE_TAG)) return;
    if (roll(battle) >= scaled(cfg, 'prob', L())) return;
    const pool = battle.foesInRadius(t.x, t.y, cfg.range_radius).filter((e) => e !== t);
    if (!pool.length) return;
    // rng().pick：与参照实现的 `b.rng.pick(pool)` 同义（一个确定性的随机目标）
    const target = typeof battle.rng.pick === 'function' ? battle.rng.pick(pool) : pool[Math.floor(battle.rng() * pool.length) % pool.length];
    battle.dealDamage(source, target, {
      amount: S.num(source.s.atk, 0) * cfg.atk_scale, type: 'arts', canDodge: false, isSplash: true,
      tags: [TAG, BOUNCE_TAG],
    });
  });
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
    installFor(battle, pid, cfg);
  }
}
