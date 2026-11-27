// server/sim/content/bonds/ursus.js — 官方 act3 核心盟约【乌萨斯】（ursusShip）的战斗逻辑。
//
// 与官方 23 条同一条通道：本文件由 content/bonds.js 的 PARTS 装载（经 bonds/act3.js），只需 export function install(battle)。
// 数据（bb / 阈值 / 成员）全部来自 data/bonds.json —— 由 tools/custom-ops.mjs 注入官方表后经 build-data 生成，
// 所以这里**不写死任何数值**；缺键时退回官方值（下面 DEFAULTS，逐字来自解包的 autochess/bonds.json
// bondInfoDict.ursusShip.effectBuffs[0].blackboard）。
//
// 效果（官方 effectDesc，见 effectBuffs 的 act3autochess_bond_eff_ursus）：
//   1. 【乌萨斯】干员攻击力 +(atk_base + atk_per_stack×层数)（直接乘算），生命上限 +(hp_base + hp_per_stack×层数)（直接乘算）
//   2. 【乌萨斯】干员击倒其他单位时给【乌萨斯】叠加 temp_bond_stack_cnt 层临时层数（6 人档 temp_bond_stack_cnt[power] 层）
//   3. <在场6名不同的【乌萨斯】干员> 成员所受伤害的 (damage_one_minus_base + damage_one_minus_per_stack×层数)
//      （封顶 damage_one_minus_max）不立即结算，而是转化为 bleed_duration 秒的生命流失；伤害来源被击倒后不再流失
//   4. <在场6名不同的【乌萨斯】干员> 成员阻挡敌人期间，该敌人每秒受到 成员攻击力 ×
//      (atk_scale_base + atk_scale_per_stack×层数) 的法术伤害
//
// 层数口径：①②③④ 里「层数」读的是**有效层数** = 永久层数（bondLayers）+ 本模块维护的临时层数。
// 临时层数是官方「击倒叠层」的产物，官方没给持续时间的口径：本模块内的临时层数在整场战斗内累积，
// 战斗结束即清（不进 addLayers、不改永久层数、不写 player.bonds[id].layers），所以它既不进层数奖励，
// 也不会跨回合残留。[ASSUMED] 官方没给「临时层数何时消失」，最简实现 = 战斗内有效。
//
// 重入纪律：④ 的每秒伤害带自己的 tag 并从本模块的入口跳过；③ 的流失走 battle.loseHp（引擎的流失通道不经过
// hpDamage hook），所以不会被自己的转化再次转化。① 的属性 buff 只改属性，不产生伤害事件。
//
// ③ 的档位门槛（**按官方括号；lead 裁决 2026-11-11**）：官方 effectDesc 逐字原文 ——
//   解包 卫戍协议规程_本机客户端/data/autochess/bonds.json · bondInfoDict.ursusShip.effectInfo.effectDesc：
//   「【乌萨斯】干员攻击力<@ba.vup>+{0:0%}</><@ba.acrem>（受层数影响）</>，生命值<@ba.vup>+{1:0%}</><@ba.acrem>（受层数影响）</>，
//    【乌萨斯】干员击倒其他单位时为【乌萨斯】叠加2层临时层数
//    <在场<@ba.vup>6</>名不同的【乌萨斯】干员>【乌萨斯】干员受到伤害的<@ba.vup>{2:0%}</><@ba.acrem>（受层数影响）</>转化为10秒的生命流失，
//    当伤害来源被击倒时不再流失生命；阻挡敌人期间，敌人每秒受到相当于攻击力<@ba.vup>{3:0%}</><@ba.acrem>（受层数影响）</>的法术伤害；
//    【乌萨斯】干员击倒其他单位时叠加的临时层数提升至4层」
// 括号「<在场6名不同的【乌萨斯】干员>」的作用域是它**之后到句末**的两条效果：③（所受伤害按比例转化为生命流失）与
// ④（阻挡期间每秒法术伤害）都只在二档（6 人 = bb power_bond_char_cnt）生效；①（攻击力 / 生命上限）与
// ②（击倒叠临时层数：一档 2 层、二档 4 层）写在括号之外，任何激活档位都生效。
// 判断点只有一处：conversionOn()。任务书早先把这条写成「层数≥3」（按 bb 键写的近似），按 AGENTS.md「Official first」
// 与 lead 裁决取官方括号 = 6 人档；要换门槛只动 conversionOn 一处。

import * as S from '../support/index.js';

/** 本模块服务的盟约（与 data/bonds.json 的键逐字一致）。 */
const BOND = 'ursusShip';
/** ①② 的属性 buff key（属性随层数变化，同名替换）。 */
const ATK_BUFF = 'bond:ursus';
/** 本模块的 tag（④ 的每秒伤害带 dot，③ 的流失带 hpLoss），按 'bond:' 前缀与其它内容隔离。 */
const BOND_TAG = 'bond:ursus';
/** 休整期转化的两个 effectKey（见 convertTempAtBattleEnd）。 */
const CONVERT_BY_CHAR_COUNT = 'SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR'; // 乌啾 303：在场人数 × count
const CONVERT_FLAT = 'SERVER_CONVERT_TEMP_BOND';                        // 折桠 184：count
/** ③ 独立流失 buff 的 key 前缀（后面接来源 id：同一来源的多笔各自独立）。 */
const BLEED_KEY = 'bond:ursus:defer';
/** ③ 伤害转化的诊断 tag（挂在流失实例上，便于测试与战报区分）。 */
const BLEED_TAG = 'bond:ursus:bleed';

/**
 * 官方黑板值（解包 autochess/bonds.json · ursusShip.effectBuffs[0].blackboard）。
 * 只在 data/bonds.json 里读不到 / 读歪这个键时用。
 */
const DEFAULTS = Object.freeze({
  atk_base: 0.35,
  atk_per_stack: 0.0075,
  hp_base: 0.10,
  hp_per_stack: 0.003,
  power_bond_char_cnt: 6,
  temp_bond_stack_cnt: 2,
  'temp_bond_stack_cnt[power]': 4,
  atk_scale_base: 0.5,
  atk_scale_per_stack: 0.0025,
  damage_one_minus_base: 0.15,
  damage_one_minus_per_stack: 0.0005,
  damage_one_minus_max: 1.0,
  bleed_duration: 10,
});

/**
 * 本盟约的黑板数值：记录顶层 bb 优先，退回 env_gbuff_new buff 的 bb，再退回 DEFAULTS。
 * 比 DEFAULTS 多读一个 power_bond_char_cnt（二档人数）；任何非有限值都退回默认。
 * @returns {Record<string, number>}
 */
function readConfig() {
  const rec = S.bondRecord(BOND);
  const top = rec && typeof rec.bb === 'object' && rec.bb ? rec.bb : null;
  const fromBuff = S.buffParams(rec, 'env_gbuff_new');
  const cfg = {};
  for (const key of Object.keys(DEFAULTS)) {
    const raw = S.num(top && top[key], S.num(fromBuff && fromBuff[key], NaN));
    cfg[key] = Number.isFinite(raw) ? raw : DEFAULTS[key];
  }
  cfg.power_bond_char_cnt = Math.max(1, Math.floor(cfg.power_bond_char_cnt));
  cfg.temp_bond_stack_cnt = Math.max(0, Math.floor(cfg.temp_bond_stack_cnt));
  cfg['temp_bond_stack_cnt[power]'] = Math.max(0, Math.floor(cfg['temp_bond_stack_cnt[power]']));
  cfg.damage_one_minus_max = Math.max(0, Math.min(1, cfg.damage_one_minus_max));
  cfg.bleed_duration = Math.max(0.1, cfg.bleed_duration);
  return cfg;
}

/**
 * 每场战斗的本模块状态：临时层数（按玩家）、临时层份数加成（特质）、正在流失的记录（共享一条队列）、
 * ③ 的流失计时器（整场一条）与 ④ 的每秒计时器（**每名玩家一条**：两条玩家各自的成员集合不同），
 * 再加 `refresh`（每名玩家一条「重算①②」的回调，供特质侧的临时层入口调用）。
 */
function store(battle) {
  return S.battleStore(battle, 'bonds:ursus', () => ({
    temp: new Map(), bonus: new Map(), tickers: new Map(), refresh: new Map(), converted: new Set(),
  }));
}

/** 该玩家这一场的临时层数（「击倒叠层」叠出来的那些，不进永久层数）。 */
export function tempLayersOf(battle, pid) {
  return Math.max(0, S.num(store(battle).temp.get(pid), 0));
}

/**
 * 把该玩家的临时层数**写进战斗里的玩家记录**（`battle.getPlayer(pid).temporaryLayers`），供客户端画「+N 临时」。
 *
 * 业主 2026-11-12「显示」：临时层是本模块的私有记账（battleStore），客户端读不到，于是玩家只能看到永久层数，
 * 把「6 人每杀 1 个 +4 层临时」误读成「只叠 1 层」。这里按参考实现的口径
 * （Stronghold-Protocol-regimen-code-20261111-r3/.../regimenState.js addTemporaryLayers 写 `pp.temporaryLayers`）
 * 把它同步成`{ [bondId]: n }`，`public/js/battle/runner.js` 的 noteLayers 会照着发布给 UI。
 * 纯展示：不改层数、不改属性、不触发 layerGain。
 */
export function syncTempLayers(battle, pid) {
  if (!battle || pid == null) return 0;
  const ps = typeof battle.getPlayer === 'function' ? battle.getPlayer(pid) : null;
  if (!ps) return 0;
  const n = tempLayersOf(battle, pid);
  if (!ps.temporaryLayers || typeof ps.temporaryLayers !== 'object') ps.temporaryLayers = {};
  if (n > 0) ps.temporaryLayers[BOND] = n;
  else delete ps.temporaryLayers[BOND];
  return n;
}

/** 有效层数：永久层数 + 临时层数（①②③④ 里「受层数影响」都读它）。 */
export function effectiveLayers(battle, pid) {
  return S.bondLayers(battle, pid, BOND) + tempLayersOf(battle, pid);
}

/**
 * 给该玩家的【乌萨斯】加 n 层**临时层数**（特质用：烈夏 garrison_301「战斗开始时使已激活的【乌萨斯】临时层数+4」）。
 * 只加临时层：不进 addLayers、不改 player.bonds[id].layers、不触发 layerGain；盟约未激活时什么也不做（官方「已激活」）。
 * 加完立刻重算①②（临时层数算进「受层数影响」）。
 * @returns {number} 实际加上的层数（0 = 什么也没做）
 */
export function addTempLayers(battle, pid, n, { source = null } = {}) {
  if (!battle || pid == null) return 0;
  if (!S.bondActive(battle, pid, BOND)) return 0;
  const k = Math.max(0, Math.floor(S.num(n, 0)));
  if (!(k > 0)) return 0;
  const st = store(battle);
  st.temp.set(pid, tempLayersOf(battle, pid) + k);
  syncTempLayers(battle, pid);
  const refresh = st.refresh.get(pid);
  if (typeof refresh === 'function') refresh();
  if (source) S.fxOn(battle, 'bondProc', source, 'bond:ursusShip', 'tempStack', { n: tempLayersOf(battle, pid) });
  return k;
}

/**
 * 【乌萨斯】「击倒叠临时层数」的份数加成（塔露拉 garrison_309「击倒单位时叠加的临时层数提升至4层；在场6名不同【乌萨斯】
 * 干员时，提升至6层」）。官方写的是「提升至 N」，而 N = 基础份数 + bb.ex_bond_cnt（一档 2+2=4、二档 4+2=6；
 * 精锐 2+4=6 / 4+4=8），所以这里存的是**加数**。
 * 同一玩家多件时逐档取最大（同一特质不会叠成两倍）。
 * @returns {{ base: number, power: number }} 该玩家当前生效的加成
 */
export function setTempStackBonus(battle, pid, bonus = {}) {
  const st = store(battle);
  const prev = st.bonus.get(pid) ?? { base: 0, power: 0 };
  const next = {
    base: Math.max(prev.base, Math.max(0, Math.floor(S.num(bonus.base, 0)))),
    power: Math.max(prev.power, Math.max(0, Math.floor(S.num(bonus.power, 0)))),
  };
  st.bonus.set(pid, next);
  return next;
}

/** 该玩家当前的临时层份数加成（没挂特质时 0/0）；② 的击倒叠层读它。 */
export function tempStackBonusOf(battle, pid) {
  return store(battle).bonus.get(pid) ?? { base: 0, power: 0 };
}

/**
 * ③④ 的档位门槛：**官方 effectDesc 的「<在场6名不同的【乌萨斯】干员>」括号范围** = 二档（6 人）才生效。
 * 官方原文把「所受伤害的一定比例转化为10秒的生命流失」与「阻挡敌人期间，敌人每秒受到…法术伤害」两条都写在这个括号内
 * （逐字原文见文件头「③ 的档位门槛」）；括号之外的①攻击力 / 生命上限、②击倒叠层不受它限制。
 * 人数门槛读 bb power_bond_char_cnt（官方 6）：tier ≥ 2 或 count ≥ 该人数，任一成立即视为二档。
 * 这是「官方括号 vs 任务书早先写的层数≥3」这一条判断的**唯一落点**：要换门槛只改这个函数。
 */
export function conversionOn(battle, pid, cfg = readConfig()) {
  if (!S.bondActive(battle, pid, BOND)) return false;
  if (S.bondTier(battle, pid, BOND) >= 2) return true;
  return S.num(S.bondState(battle, pid, BOND)?.count, 0) >= cfg.power_bond_char_cnt;
}

/**
 * 装上本包这一名玩家的【乌萨斯】逻辑。
 * @param {any} battle
 * @param {number|string} pid
 * @param {Record<string, number>} cfg
 * @param {any[]} members
 */
function installFor(battle, pid, cfg, members) {
  const st = store(battle);
  const memberSet = new Set(members);
  const power = conversionOn(battle, pid, cfg);

  /** ①②：把按有效层数算出来的攻击力 / 生命上限直接乘算挂给成员（同名替换，idempotent）。 */
  const applyBuffs = () => {
    const L = effectiveLayers(battle, pid);
    const mods = S.directMods({
      atk: cfg.atk_base + cfg.atk_per_stack * L,
      hp: cfg.hp_base + cfg.hp_per_stack * L,
    });
    for (const u of members) S.passiveBuff(battle, u, ATK_BUFF, mods);
  };
  applyBuffs();
  // 特质侧的临时层入口（addTempLayers）靠这一条把①②重算出来
  st.refresh.set(pid, applyBuffs);

  // 永久层数变化：gainLayers 在本 hook 之后才写进 live 状态，所以晚一个 tick 再读（与 core.js 同一条做法）
  battle.on('layerGain', (c) => {
    if (!c || c.playerId !== pid || c.bondId !== BOND) return;
    battle.after(0, applyBuffs);
  });

  // ②：击倒其他单位 → 叠加临时层数（6 人档用 [power] 的份数）。victim 可以是任何别的单位（官方「其他单位」）。
  battle.on('kill', ({ killer, victim }) => {
    if (!killer || !victim || killer === victim || !memberSet.has(killer)) return;
    // 「提升至N」的特质（garrison_309）落在份数上：N = 基础份数 + 加数
    const bonus = st.bonus.get(pid) ?? { base: 0, power: 0 };
    const n = power ? cfg['temp_bond_stack_cnt[power]'] + bonus.power : cfg.temp_bond_stack_cnt + bonus.base;
    if (!(n > 0)) return;
    st.temp.set(pid, tempLayersOf(battle, pid) + n);
    syncTempLayers(battle, pid);
    S.fxOn(battle, 'bondProc', killer, 'bond:ursusShip', 'tempStack', { n: tempLayersOf(battle, pid) });
    applyBuffs(); // 临时层数立刻反映到①②的属性上
  });

  if (!power) return;

  // ③：成员受到的伤害，按 (base + per·L，封顶 damage_one_minus_max) 的比例不立即结算，转化为 bleed_duration 秒的生命流失。
  // 挂 hpDamage（护盾之后、进 HP 之前，只能压低 amount）——这是唯一能「把这一笔拆成两笔」的位置。
  // 每一笔伤害各自一条**独立**的 10 秒流失（refresh 'independent' + maxStacks Infinity + 每秒 1/10），
  // 不是共享队列（参照实现 regimen.js 的 ursus() 同一条写法）；来源阵亡即移除那一条。priority -1000：
  // 排在所有「伤判」之后，看到的是最终进入 HP 的那一笔。true 伤害与 流失（hpLoss）不转化。
  battle.on('hpDamage', (c) => {
    if (!c || !memberSet.has(c.target) || !c.source?.alive || !(c.amount > 0)) return;
    const dmg = c.dmg;
    if (dmg && (dmg.cancel || dmg.type === 'true')) return;
    if (dmg && Array.isArray(dmg.tags) && (dmg.tags.includes('hpLoss') || dmg.tags.includes(BLEED_TAG))) return;
    const L = effectiveLayers(battle, pid);
    const ratio = Math.min(cfg.damage_one_minus_max, cfg.damage_one_minus_base + cfg.damage_one_minus_per_stack * L);
    const converted = c.amount * Math.max(0, Math.min(1, ratio));
    if (!(converted > 0)) return;
    c.amount -= converted; // 引擎只允许压低
    const source = c.source;
    const target = c.target;
    const duration = cfg.bleed_duration;
    const perTick = converted / Math.max(1, duration);
    // 同一来源的多笔各自独立：key 带来源 id，independent 让它们各活各的 10 秒
    battle.addBuff(target, {
      key: `${BLEED_KEY}:${source.id}`,
      source,
      duration,
      refresh: 'independent',
      maxStacks: Infinity,
      interval: 1,
      onTick: ({ buff }) => {
        if (!source.alive) { battle.removeBuff(target, buff.key); return; }
        battle.loseHp(target, perTick, { source, tags: [BOND_TAG, BLEED_TAG, 'hpLoss'] });
      },
    });
    S.fxOn(battle, 'bondProc', target, 'bond:ursusShip', 'bleed', { amount: converted });
  }, { priority: -1000 });

  // ④ 的阻挡期每秒法术伤害：每名玩家一条（成员集合不同），同一场战斗里各挂各的。
  // tag 带 dot：其它内容（叙拉古的判定等）会把它当持续伤害跳过，不会二次触发。
  if (!st.tickers.has(pid)) {
    st.tickers.set(pid, battle.every(1, () => {
      const L = effectiveLayers(battle, pid);
      for (const m of members) {
        if (!S.onField(m) || !m.blocking || !m.blocking.length) continue;
        const amount = S.num(m.s.atk, 0) * (cfg.atk_scale_base + cfg.atk_scale_per_stack * L);
        if (!(amount > 0)) continue;
        for (const e of m.blocking) {
          if (!e || !e.alive) continue;
          battle.dealDamage(m, e, { amount, type: 'arts', canDodge: false, tags: [BOND_TAG, 'dot'] });
        }
        S.fxOn(battle, 'bondProc', m, 'bond:ursusShip', 'blockDrain', { n: m.blocking.length });
      }
    }));
  }
}

/**
 * 休整期转化 —— 本模块是「临时层数」唯一记账方，所以这两条 SERVER_BATTLE_FIN 特质都在这里落地：
 *
 *   · 乌啾 garrison_303（SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR）：「<进入休整期时>场上每有一名【乌萨斯】干员，
 *     转化 N 层【乌萨斯】临时层数为固定层数」⇒ 可转化 = 在场乌萨斯人数 × count。
 *   · 折桠 garrison_184（SERVER_CONVERT_TEMP_BOND）：「<进入休整期时>转化 N 层（精锐 2N）【乌萨斯】临时层数为
 *     固定层数」⇒ 可转化 = count（语义不同，**不要**并成一条，见下）。
 *
 * 为什么在这里而不在 garrisons/meta.js：**临时层数只存在于这一场战斗里**（本模块的 battle-scoped store，不进
 * player.bonds[id].layers），备战侧（meta）根本读不到它；官方把这两条挂在 SERVER_BATTLE_FIN，而本引擎里那个时刻就是
 * `battleEnd` —— 所以转化在战斗收尾时做：把 min(临时层数, 可转化层数) 层从临时层搬到固定层
 * （battle.addLayers，reason 'garrison'，source = 特质持有者；**不足就按实际值转**）。
 * meta.js 那边注册同名 key 的处理器只作声明（见那里的注释），不会重复转化。
 * 两名持有者并存时取「可转化层数」更大的那条（同一名干员不会同时带两条；同一玩家多件时按最大，不叠加）。
 * [ASSUMED] 官方只写「进入休整期时」：本引擎没有独立的备战钩子，取「本场战斗结束、还没进下一回合」这一刻；
 * 持有者要求在场（记录里的 conditionkey character_target_inboard）。
 * @returns {number} 转成固定层的层数
 */
export function convertTempAtBattleEnd(battle, pid) {
  if (!battle || pid == null) return 0;
  const st = store(battle);
  if (st.converted.has(pid)) return 0;
  st.converted.add(pid);
  const ids = (u) => (u?.def?.raw?.garrisonIds ?? u?.def?.garrisonIds ?? []);
  /** 可转化的上限：按特质种类算（303 = 人数 × count，184 = count）。 */
  let amount = 0;
  let source = null;
  const membersOnField = () => S.bondMembers(battle, pid, BOND, { fieldOnly: true }).length;
  for (const u of battle.allyUnits) {
    if (!S.isOp(u) || u.ownerId !== pid || u.removed || !S.onField(u)) continue;
    for (const gid of ids(u)) {
      const rec = S.garrisonRecord(gid);
      if (!rec) continue;
      const count = Math.max(0, Math.floor(S.num(rec.bb?.count, 0)));
      if (!(count > 0)) continue;
      if (rec.effectKey === CONVERT_BY_CHAR_COUNT) {
        const c = count * membersOnField();
        if (c > amount) { amount = c; source = u; }
      } else if (rec.effectKey === CONVERT_FLAT) {
        if (count > amount) { amount = count; source = u; }
      }
    }
  }
  if (!(amount > 0)) return 0;
  const n = Math.min(tempLayersOf(battle, pid), amount);
  if (!(n > 0)) return 0;
  st.temp.set(pid, tempLayersOf(battle, pid) - n);
  syncTempLayers(battle, pid);
  const refresh = st.refresh.get(pid);
  if (typeof refresh === 'function') refresh();
  battle.addLayers(pid, BOND, n, 'garrison', { source });
  return n;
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
    const members = S.bondMembers(battle, pid, BOND);
    if (!members.length) continue;
    installFor(battle, pid, cfg, members);
    syncTempLayers(battle, pid);
    // 休整期转化的落点（见 convertTempAtBattleEnd）：只给带着这条特质的玩家挂，战斗结束时跑一次
    const hasConvert = battle.allyUnits.some((u) => S.isOp(u) && u.ownerId === pid
      && ((u.def?.raw?.garrisonIds ?? u.def?.garrisonIds ?? [])).some((gid) => {
        const k = S.garrisonRecord(gid)?.effectKey;
        return k === CONVERT_BY_CHAR_COUNT || k === CONVERT_FLAT;
      }));
    if (hasConvert) battle.on('battleEnd', () => convertTempAtBattleEnd(battle, pid), { once: true });
    // 临时层数**不清**（业主 2026-11-12：「临时层数没有消失是误报」）：
    // 它是本场战斗的记账（battleStore，随 battle 对象一起死去，Match 每场 new BattleClass ⇒ 不会跨回合残留），
    // 而 303/184 的转化是**故意**只搬 min(临时, 上限) 层、剩下的留着（官方「转化 N 层」不是「清空」）。
    // 加一条 clearTempLayers 会把「转化后剩下的那几层」也抹掉，与 303/184 的语义冲突。
  }
}
