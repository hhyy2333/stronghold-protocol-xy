// server/sim/content/bonds/arcane.js — 官方 act3 核心盟约【奥术】（arcaneShip）的战斗逻辑。
//
// 与官方 23 条同一条通道：本文件由 content/bonds.js 的 PARTS 装载，只需 export function install(battle)。
// 数值全部从 data/bonds.json 的 bb 读（缺数据时用 DEFAULTS = 官方解包值兜底）。
//
// **语义来源**：act3 官方表 卫戍协议规程_本机客户端/data/autochess/V3_1/
//   bondInfoDict.arcaneShip（effectId bondeffect_arcane / identifier 26 / weight 10）
//   effectInfoDataDict.bondeffect_arcane.effectDesc：
//     「【奥术】干员造成伤害时额外附加一次{0:0%}（受层数影响）攻击力的法术伤害
//       <在场3名不同【奥术】干员>场上所有敌人每次受到伤害时法术抗性-1（至多{1:0}）（受层数影响）；
//       【奥术】干员攻击范围内的敌人隐匿效果失效」
//   effectBuffInfoDataDict.bondeffect_arcane 的两条 env_gbuff_new：
//     bbStr.key 'act3autochess_bond_eff_arcane'        bb {atk_per_stack 0.004, atk_base 0.2, power_bond_char_cnt 3}
//     bbStr.key 'act3autochess_bond_eff_arcane_power[enemy]'
//         bb {power_bond_char_cnt 3, magic_res_max_per_stack -0.05, magic_res_max_base -30,
//             magic_res_add -1, magic_res_max_min -100}
//
// 三个效果（act3 全文）。act2 那一套（artsTakenMul / arcaneMul / arcaneLowMul / weak_duration / hp_ratio /
// base_damage_scale / power_weak_scale）在本文件里**一个都不读**：旧 bbStr.key 只用来定位记录，字段一律按 act3 的
// 名字读，读不到就退回 DEFAULTS（= act3 官方值），所以 act2 数据也不会污染语义。
//
//   1. 附加法术伤害：**【奥术】干员造成伤害**（任意伤害类型，不再只限法术伤害）时，额外附加一次
//      攻击力 × (atk_base + atk_per_stack × 层数) 的**法术伤害**。
//      落点：damaged（结算之后；与 iberia.js 同一条通道）。「额外附加一次」= 独立的一跳，tag
//      ['bond:arcane','bond:arcane:extra'] 把它与本体区分开（战报 / 面板 / 测试都按它认），并且这一跳自己
//      **不再触发**本效果（防递归，见 countsAsDamage）。来源回落沿用 iberia：source 死了才退回 credit
//      （原生 MODIFIER_ORIGINAL_SOURCE 的语义）。
//      口径细节：只对**敌人**结算（本模式的伤害对象就是敌人）；「造成伤害」不分伤害类别（普攻 / 技能 / 附加 /
//      持续伤害都算），只有流失（hpLoss，PRTS 作战机制「生命流失…不会触发受到攻击触发的时点」）与元素损伤
//      （type 'element'，只灌槽）不算，以及**本效果自己那一跳**（EXTRA_TAG，防递归）。
//
//   2. 3 人档：场上**所有敌人**每受到一次伤害，法术抗性 −1（`magic_res_add`），层层累加，上限
//      min(|magic_res_max_min|, |magic_res_max_base| × (1 + |magic_res_max_per_stack| × 层数))。
//      **通道选择**：敌人身上一条常驻 buff（key 'bond:arcane:res'）的 `mods.resFlat = −n`。
//      为什么是 resFlat，而不是 fragile 的反面 / statusMods：本引擎的法术减伤只读 `target.s.res`
//      （damage.js mitigate 的 arts 分支 R = target.res），而 s.res = clamp((base + ΣresFlat) × ΠresMul, 0, 100)
//      （units.js 第 156 行）。于是「累计减抗要能被**后续所有**法术伤害吃到」唯一不需要在伤害侧特判的写法，
//      就是一条 resFlat 修正 —— 敌人自己的抗性下限（clamp 到 0）与其它减抗来源（冻结 −15、侵蚀）照旧叠加，
//      后续任意来源的法术伤害（含本盟约自己那一跳、别人的干员、元素爆发）都自动受益。
//      计数挂在 buff.data.n（每个敌人各自一份）；只有 n 变大时才 replace，到顶之后每次受伤只多一次比较。
//      多个玩家同时 3 人档时**取最深的那个**（一个敌人一条 buff，同名 buff 只表现一个 —— PRTS 作战机制；
//      与 act2 奥术当年「一目标一实例、取最高」同一条纪律）。
//      「每次受到伤害」= 任意来源的伤害实例（敌我双方、任何类型），但**不含**流失（hpLoss，PRTS 作战机制
//      「生命流失…不会触发受到攻击触发的时点」）与元素损伤。
//
//   3. 3 人档：【奥术】干员攻击范围内的敌人隐匿失效。落点：引擎既有的 `reveal` 状态 —— 与 kit 里同一条模块
//      （content/kits/shared/tier1.js installReveal）同一套写法：每 0.2 秒把 rangeKeySet 内仍带 stealth 的敌人
//      刷一次短时 reveal；enemyStealthed 看到 reveal 就不算隐匿 ⇒ 可被锁定 / 被溅射选中，超时自动恢复。
//      不写永久 flag，也不改数据。
//
// 层数口径：三个效果里的「层数」都读**实时层数**（S.bondLayers，战斗内加层立刻生效），与 ursus / iberia 一致。
//
// [ASSUMED] 效果 2 的上限公式：bb 给的是 magic_res_max_base −30（**点数**）与 magic_res_max_per_stack −0.05
// （**负的比例**），两者单位不同。契约 §二按「上限点数 = min(100, 30 × (1 + 0.05 × L))」定案
// （|base| × (1 + |per| × 层数)，再被 magic_res_max_min 封顶），本文件照此实现，且只落在一处：resCap()。
//
// 重入纪律（docs/SIM.md 的 content 重入规则）：本模块在 damaged 里造成伤害 ⇒ 嵌套一次 dealDamage，外层由 tag 挡掉；
// 内层那一跳照常走引擎（命中的是同一个敌人），不会无限递归。

import * as S from '../support/index.js';
// 范围判定用引擎的 bodyInRange（巨型敌人按整块矩形算，与 target/tokens 的「攻击范围内」同一条口径）——
// support/index.js 没有再导出它，所以像 addon/battle.js 一样直接从 body.js 取。
import { bodyInRange } from '../../body.js';

/** 本模块服务的盟约（与 data/bonds.json 的键逐字一致）。 */
const BOND = 'arcaneShip';
/** 本模块所有输出的 tag 前缀（按 'bond:' 与其它内容隔离）。 */
const TAG = 'bond:arcane';
/** 附加法术伤害那一跳的 tag：带它的伤害不再触发本效果（防递归）。 */
const EXTRA_TAG = 'bond:arcane:extra';
/** 敌人身上累计减抗的那条常驻 buff。 */
const RES_KEY = 'bond:arcane:res';
/** 隐匿失效的轮询间隔（与 kit 的 installReveal 默认值一致）。 */
const REVEAL_POLL = 0.2;
/** fx / 事件里的来源键。 */
const FX_SRC = 'bond:arcaneShip';

/**
 * 官方 act3 两条 env_gbuff_new 的记录键。数据层换键（act2autochess_* → act3autochess_*）时本文件不改：
 * 按 core.js 同一条做法用**正则**认键，两代键都能定位到那两条 buff —— 但字段只读 act3 的名字，act2 的记录里
 * 没有这些键，于是自然退回 DEFAULTS（act3 官方值）。
 */
const BB_SELF = /^act[23]autochess_bond_eff_arcane$/;
const BB_POWER = /^act[23]autochess_bond_eff_arcane_power\[enemy\]$/;

/** 官方黑板值（解包 effectBuffInfoDataDict.bondeffect_arcane 的两条 env_gbuff_new），缺数据时兜底。 */
const DEFAULTS = Object.freeze({
  atk_per_stack: 0.004,
  atk_base: 0.2,
  power_bond_char_cnt: 3,
  magic_res_max_per_stack: -0.05,
  magic_res_max_base: -30,
  magic_res_add: -1,
  magic_res_max_min: -100,
});

/** 本盟约的黑板数值：[enemy] 变体优先 → 普通变体 → 记录顶层 bb（数据层合并后的平铺视图）→ DEFAULTS。 */
function readConfig() {
  const rec = S.bondRecord(BOND);
  const fromPower = S.buffParams(rec, BB_POWER);
  const fromSelf = S.buffParams(rec, BB_SELF);
  const top = rec && typeof rec.bb === 'object' && rec.bb ? rec.bb : null;
  const cfg = {};
  for (const key of Object.keys(DEFAULTS)) {
    const raw = S.num(fromPower && fromPower[key], S.num(fromSelf && fromSelf[key], S.num(top && top[key], NaN)));
    cfg[key] = Number.isFinite(raw) ? raw : DEFAULTS[key];
  }
  cfg.power_bond_char_cnt = Math.max(1, Math.floor(cfg.power_bond_char_cnt));
  return cfg;
}

/** 附加法术伤害的比例：atk_base + atk_per_stack × 层数（act3 没有 _max 封顶键）。 */
const extraRatio = (cfg, L) => S.num(cfg.atk_base, 0) + S.num(cfg.atk_per_stack, 0) * L;

/**
 * 累计减抗的上限**点数**（正数，按绝对值比较）：
 *   min(|magic_res_max_min|, |magic_res_max_base| × (1 + |magic_res_max_per_stack| × 层数))
 * 见文件头 [ASSUMED]：L = 0 ⇒ 30 点；L ≈ 1400 起封顶 100 点（= magic_res_max_min）。
 * @param {Record<string, number>} cfg @param {number} L
 */
export function resCap(cfg, L) {
  const base = Math.abs(S.num(cfg.magic_res_max_base, 0));
  const per = Math.abs(S.num(cfg.magic_res_max_per_stack, 0));
  const hard = Math.abs(S.num(cfg.magic_res_max_min, 100));
  return Math.max(0, Math.min(hard, base * (1 + per * Math.max(0, L))));
}

/** 三档（官方括号「在场 3 名不同【奥术】干员」）：tier ≥ 2 或在场人数 ≥ power_bond_char_cnt。 */
function atPower(battle, pid, cfg) {
  if (!S.bondActive(battle, pid, BOND)) return false;
  if (S.bondTier(battle, pid, BOND) >= 2) return true;
  return S.num(S.bondState(battle, pid, BOND)?.count, 0) >= cfg.power_bond_char_cnt;
}

/** 一个单位是不是某名玩家的【奥术】成员（召唤物按它的 ownerUnit 认，与 iberia 同一条）。 */
function memberOf(battle, unit, pid) {
  if (!unit || unit.ownerId !== pid) return null;
  const who = unit.kind === 'token' ? unit.ownerUnit : unit;
  if (!who || !S.isMember(battle, who, BOND)) return null;
  return who;
}

/**
 * 这一笔伤害算不算「造成伤害」（见文件头效果 1 的口径）。
 * act3 的原文是「造成伤害时」，**不分类别**：普攻 / 技能 / 附加（'addition' 的额外一跳）/ 持续伤害
 * （dot / periodic）都算，元素损伤（type 'element'，只灌槽不算伤害）与流失（hpLoss，PRTS 作战机制
 * 「生命流失…不会触发受到攻击触发的时点」）不算。唯一必须挡掉的是**本效果自己那一跳**（EXTRA_TAG），
 * 否则 damaged → 附加 → damaged 会自我递归（引擎的 hook 深度闸门只会在几十层之后截断，那已经是 bug）。
 */
function countsAsDamage(c) {
  const dmg = c && c.dmg;
  if (!dmg || dmg.cancel) return false;
  if (c.type === 'element') return false;                    // 元素损伤只灌槽，不是伤害
  // 别人打回来的**答复**不是「干员造成伤害」（业主 2026-11-18「去吧」那轮修的线上递归）：
  //   反击装甲（content/hexcards/armor.js）的 riposte 带 tags hex:armor + dmg.hexRiposte；
  //   反伤 / 反击 / 坚守荆棘带 isRetaliation 那批 tag。它们都是**对伤害的回应**，不该再喂给本效果。
  // 不挡会怎样：装甲用 applyHpLoss 结算 ⇒ 发出 damaged ⇒ 本效果附加一跳 arts ⇒ 那一跳又回到装甲的
  //   damaged ⇒ 装甲再 riposte ⇒ …，两个模块各自的防递归都认得自己、认不得对方，于是 ping-pong
  //   一路撞到 32 层 hook 深度闸门（实测单场景 1244 条 hookDepth 错误，链条 alternating
  //   hex:armor ⇄ bond:arcane:extra）。
  if (dmg.hexRiposte) return false;
  const tags = Array.isArray(dmg.tags) ? dmg.tags : null;
  if (!tags) return true;
  if (tags.includes(EXTRA_TAG)) return false;                // 本效果自己那一跳：不自我递归
  if (tags.includes('hpLoss')) return false;                 // 流失不是「受到伤害」（PRTS 作战机制）
  if (tags.includes('hex:armor')) return false;              // 反击装甲的回复
  // 反伤 / 反击 / 坚守荆棘（damage.js 的 RETALIATION_TAGS）与链式 rider 同理。
  if (tags.some((t) => RETALIATION_ISH.has(t))) return false;
  return true;
}

/** damage.js 的 RETALIATION_TAGS 那几个：反伤 / 反击 / 坚守荆棘。与 armor.js 的注释同一份口径。 */
const RETALIATION_ISH = new Set(['counter', 'reflect', 'springCounter']);

/**
 * 装上本包这一名玩家的【奥术】逻辑。
 * @param {any} battle @param {number|string} pid @param {Record<string, number>} cfg
 */
function installFor(battle, pid, cfg) {
  const L = () => S.bondLayers(battle, pid, BOND);
  const power = atPower(battle, pid, cfg);

  // ---- 1. 附加法术伤害 ----------------------------------------------------------------
  battle.on('damaged', (c) => {
    const t = c && c.target;
    if (!t || t.side !== 'enemy' || !t.alive || !countsAsDamage(c)) return;
    // 来源回落：source 死了才退回 credit（原生 MODIFIER_ORIGINAL_SOURCE 的语义，与 iberia 同一条）
    const source = c.source && c.source.alive ? c.source : c.credit && c.credit.alive ? c.credit : null;
    if (!source) return;
    const who = memberOf(battle, source, pid);
    if (!who) return;
    const ratio = extraRatio(cfg, L());
    if (!(ratio > 0)) return;
    const atk = S.num(who.s.atk, 0);
    if (!(atk > 0)) return;
    const amount = atk * ratio;
    battle.dealDamage(who, t, {
      amount, type: 'arts', canDodge: false, noSp: true, ignoreSelect: true,
      tags: [TAG, EXTRA_TAG],
    });
    S.fxOn(battle, 'bondProc', who, FX_SRC, 'extraHit', { amount });
  });

  // ---- 2. 3 人档：场上所有敌人每次受到伤害 → 累计减抗（任意来源）--------------------------
  if (power) {
    battle.on('damaged', (c) => {
      const t = c && c.target;
      if (!t || t.side !== 'enemy' || !t.alive) return;
      const dmg = c.dmg;
      if (c.type === 'element') return;
      if (dmg && Array.isArray(dmg.tags) && dmg.tags.includes('hpLoss')) return;
      const cap = resCap(cfg, L());
      if (!(cap > 0)) return;
      const step = Math.max(0, Math.abs(S.num(cfg.magic_res_add, 1)));
      if (!(step > 0)) return;
      const cur = t.findBuff(RES_KEY);
      const prev = Math.max(0, S.num(cur && cur.data && cur.data.n, 0));
      const next = Math.min(cap, prev + step);
      if (next <= prev + 1e-9) return;             // 已到顶：不再 replace（热路径只多一次比较）
      battle.addBuff(t, {
        key: RES_KEY, refresh: 'replace', duration: Infinity,
        mods: { resFlat: -next }, data: { n: next }, tags: [TAG, 'debuff'],
      });
      S.fxOn(battle, 'bondProc', t, FX_SRC, 'resDown', { n: next });
    }, { priority: 10 }); // 先减抗、后附加（效果 1 的 priority 0）：这一跳法术伤害本身也吃到刚减掉的抗性
  }

  // ---- 3. 3 人档：攻击范围内的敌人隐匿失效 ----------------------------------------------
  if (power) {
    battle.every(REVEAL_POLL, () => {
      // 成员名单每次现读（与 突袭的 refreshRaidMembers 同一条理由：盟约共鸣借来的成员在 install 之后才写进
      // u.extraBonds）；unitBonds 有缓存，5 Hz 下几乎不花钱。
      for (const m of S.bondMembers(battle, pid, BOND, { fieldOnly: true })) {
        if (!m.rangeKeySet) continue;
        for (const e of battle.enemies) {
          if (!e.alive || e.hidden || !e.s.flags.stealth || !bodyInRange(e, m.rangeKeySet)) continue;
          const was = !!e.s.flags.reveal;
          if (battle.applyStatus(e, 'reveal', { duration: REVEAL_POLL + 0.1, source: m }) && !was) {
            battle.fx('reveal', { x: e.x, y: e.y, id: e.id });
            S.fxOn(battle, 'bondProc', m, FX_SRC, 'reveal', { target: e.id });
          }
        }
      }
    });
  }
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
