// server/sim/content/bonds/kjerag2.js — 【谢拉格】的 act3（规程·序列Ⅰ）版本：「第二方向」。
//
// 业主 2026-11-16「谢拉格的盟约也改成 4.0」。
//
// 旧版（bondeffect_kjerag / act1autochess_bond_eff_kjerag，本树 act2 的写法）：
//   3 名：伤害 ×1.25，对寒冷/冻结 ×(1.35 + 0.01×L)
//   6 名：每 25 秒刮一阵寒风，使全场敌人寒冷 (20 + 0.1×L) 秒
//
// act3 版（bondeffect_kjerag_2 / act3autochess_bond_eff_kjerag，v0.4.0 的写法）：
//   3 名：伤害 ×1.25，对寒冷/冻结 ×(1.35 + 0.01×L)        —— 与旧版**相同**
//   每 100 层：获得 1 件「谢拉格不融冰」（pool_equip_kjeragbond2 = chess_item_4_10_e_a）
//   6 名：**战斗开始时**在场上召唤可自主行动的「雪山巨人」（攻击力/生命值随层数提升）
//         雪山形态：阻挡 + 溅射，攻击被冻结的敌人造成高额法术伤害并**解除冻结**
//         巨人形态：可移动 + 远程溅射
//   —— 旧的「每 25 秒寒风」在 act3 里**没有了**（bb 里那三个 storm 键被删掉）。
//
// 为什么单开一个模块而不是改 core.js 的 installKjerag：
//   core.js 的 installKjerag 是 act2 的写法，两条盟约的 effectId 不同（bondeffect_kjerag vs
//   bondeffect_kjerag_2），而本树 core.js 的 dispatcher 只按 bondId 分发。按 effectId 分发是本模块的职责
//   （照 v0.4.0 regulation.js 的做法：那里 EFFECT_KEYED_BONDS 把 kjeragShip 列为「按 effectId 分发」）。
//
// 数据侧的前置（由 tools/act3-yg.mjs 注入，见那边的注释）：
//   effects.json  bondeffect_kjerag_2（含 buffs 三条：伤害 / 6 名 / 每 100 层奖励）
//   choices.json  pools.pool_equip_kjeragbond2 = { kind:'equip', items:['chess_item_4_10_e_a'] }
//   bonds.json    kjeragShip.effectId = 'bondeffect_kjerag_2'，layerMilestones = [{layer:100,mode:'every',...}]
//
// [ASSUMED] 两处，与 v0.4.0 的注释一致，写在这里备查：
//   1. 官方雪山巨人是「切换形态的控制器」，本复刻没有控制器 ⇒ 开战时只放**一个**我方 token 近似。
//   2. 形态切换（SwitchMode）与「攻击冻结敌人时解除冻结」（FrozenBreak）官方写在敌人记录的天赋上，
//      本模块只按天赋黑板算 ATK/HP/阻挡，不跑那两条控制器技能。

import * as S from '../support/index.js';
// rangeKeys 的编码是 r * COLS + c（sim/constants.js），判射程要用同一个常量。
import { COLS } from '../../constants.js';
// 距离一律走 detmath.hypot：server/sim 必须是跨端逐位一致的（AGENTS.md 硬规则 + test/sim/detmath.test.js），
// 而 Math.hypot 是「实现近似」函数，各引擎/各平台末位可能不同。本模块此前的 4 处 Math.hypot 会直接把
// detmath 守卫打红（业主 2026-11-18「继续」那轮修掉）。
import { hypot } from '../../detmath.js';

const num = S.num;

/** 雪山巨人的敌人记录 id（官方 act3 的 enemy_9024_acsgnt；本树 enemies.json 里已有这条）。 */
export const KJERAG_GIANT = 'enemy_9024_acsgnt';
/** 「谢拉格不融冰」里程碑的计数器名（每个玩家一份，避免两名玩家共用）。 */
const KJERAG_ICE = 'bond:kjerag:ice';
/** 本季引入的 buff key（与 data 里 bbStr.key 逐字一致）。 */
export const KJERAG_BB_KEY = 'act3autochess_bond_eff_kjerag';
export const KJERAG_POWER_KEY = 'act3autochess_bond_eff_kjerag_power';
export const KJERAG_REWARD_KEY = 'bond_layer_added_reward_equip';
/** act3 的 effect id —— 只有它进本模块；act2 的 bondeffect_kjerag 仍走 core.js 的 installKjerag。 */
export const KJERAG2_EFFECT_ID = 'bondeffect_kjerag_2';

const bondBb = (bondId, key) => S.buffParams(S.bondRecord(bondId), key);
const effectBb = (effectId, key) => S.buffParams(S.effectRecord(effectId), key);
/** 优先盟约记录（一季会复制它的效果 buffs），其次效果记录。 */
const bbOf = (bondId, effectId, key) => bondBb(bondId, key) || effectBb(effectId, key) || {};

/** 6 名档是否成立（照 core.reached 的判据：门限或 tier）。 */
function reachedSix(battle, pid, bondId, cnt) {
  const st = S.bondState(battle, pid, bondId);
  if (!st || !st.active) return false;
  const need = num(cnt, 0);
  if (!(need > 0)) return false;
  if (num(st.count, 0) >= need) return true;
  const th = S.bondRecord(bondId)?.thresholds;
  const idx = Array.isArray(th) ? th.indexOf(need) : -1;
  return idx >= 0 && S.bondTier(battle, pid, bondId) >= idx + 1;
}

/** 敌人记录里的 raw（天赋黑板从这里读）。 */
function enemyRaw(battle, id) {
  const e = battle.data?.getEnemy?.(id);
  return e?.raw || null;
}

/** 天赋黑板的扁平表（BondBuff.base_atk 这类键）。 */
function talentBb(raw) {
  if (!raw) return {};
  const out = {};
  const t = raw.talents;
  // 形状一：test harness 的 enemyRec 给的是扁平 { bb: {...} }
  if (t && !Array.isArray(t) && t.bb && typeof t.bb === 'object') Object.assign(out, t.bb);
  // 形状二：官方 enemies.json 是 talents[] → candidates[] → blackboard[]
  for (const row of Array.isArray(t) ? t : []) {
    for (const c of row.candidates || []) {
      for (const b of c.blackboard || []) {
        if (b && typeof b.key === 'string') out[b.key] = typeof b.value === 'number' ? b.value : (b.valueStr ?? b.value);
      }
    }
  }
  return out;
}

/** 在 anchor 附近找一格空位（半径 5，由近到远）。 */
function nearestOpen(battle, fromR, fromC, radius) {
  // ⚠ 照 v0.4.0 regulation.js 的 nearestOpen 逐条实现（业主 2026-11-16「出生点怎么搞的」）：
  //   1. 只看 **battle.rect** 内的格（我方半场），不是全图；
  //   2. 必须 `grid.canStand` —— 地形上能站（高台 / 不可部署地面要排除）；
  //   3. 必须没人站（unitAt）且**没有倒地单位**（downOn）。
  //   我上一版只判「有没有活单位占格」，漏了 2 和 3：
  //   前排铺满时会把巨人塞到不可站立的地形上（spawnToken 失败 ⇒ 整场没有巨人，
  //   实测「前排从左」那组直接显示『无』），或者踩在倒地干员身上。
  //   半径与距离都用切比雪夫 / 曼哈顿：官方挑最近的空位，不是固定方向。
  const R = battle.rect || { r0: 0, r1: 0, c0: 0, c1: 0 };
  let best = null, bestD = Infinity;
  for (let r = R.r0; r <= R.r1; r++) {
    for (let c = R.c0; c <= R.c1; c++) {
      if (radius != null && Math.max(Math.abs(r - fromR), Math.abs(c - fromC)) > radius) continue;
      if (typeof battle.grid.canStand === 'function' && !battle.grid.canStand(r, c)) continue;
      if (typeof battle.unitAt === 'function' && battle.unitAt(r, c)) continue;
      if (typeof battle.downOn === 'function' && battle.downOn(r, c)) continue;
      const d = Math.abs(r - fromR) + Math.abs(c - fromC);
      if (d < bestD) { bestD = d; best = [r, c]; }
    }
  }
  return best;
}

/**
 * bonds.js 的 PARTS 调用的入口（与其它 bonds 模块同签名：install(battle)）。
 * 遍历每名玩家，只在**这条盟约真的在用 act3 的 effectId** 时装。
 * @param {object} battle
 */
export function install(battle) {
  if (!battle || !Array.isArray(battle.players)) return;
  for (const p of battle.players) {
    const pid = p.playerId;
    if (!p.bonds || typeof p.bonds !== 'object') continue;
    if (!S.bondActive(battle, pid, 'kjeragShip')) continue;
    const rec = S.bondRecord('kjeragShip') || {};
    if (rec.effectId !== KJERAG2_EFFECT_ID) continue;
    const members = S.bondMembers(battle, pid, 'kjeragShip');
    if (!members.length) continue;
    installKjerag2(battle, pid, rec.effectId, members);
  }
}

/**
 * 装【谢拉格】的 act3 版本。
 * @param {object} battle
 * @param {number|string} pid
 * @param {string} effectId 必须等于 {@link KJERAG2_EFFECT_ID}
 * @param {object[]} members 在场成员
 * @returns {boolean} 是否装上了
 */
export function installKjerag2(battle, pid, effectId, members) {
  if (effectId !== KJERAG2_EFFECT_ID) return false;
  const bb = bbOf('kjeragShip', effectId, KJERAG_BB_KEY);
  const power = bbOf('kjeragShip', effectId, KJERAG_POWER_KEY);

  // -- 3 名档的伤害加成：act3 **保留**这一段（与 act2 的 installKjerag 前两段逐字相同）。
  //   core.js 的 installKjerag 现在按 effectId 让位，所以这一份不能漏 —— 漏了就是「谢拉格完全没有伤害加成」
  //   （2026-11-16 实测：本应 1250 打出 1000）。
  installKjeragDamage(battle, pid, bb, members);

  // -- 6 名档：战斗开始时召唤雪山巨人。
  const need = num(power.power_bond_char_cnt ?? bb.power_bond_char_cnt, 6);
  if (!reachedSix(battle, pid, 'kjeragShip', need)) return true;

  battle.on('battleStart', () => {
    // ⚠ 成员要在 battleStart **重新取**：安装 install 时拿到的 members 是「本场所有成员」，
    //   而其中可能有人还没部署 / 已离场。core.js 的 炎佑 也是这么取的（S.playerOps fieldOnly）。
    const field = typeof S.playerOps === 'function'
      ? S.playerOps(battle, pid, { fieldOnly: true })
      : (members || []).filter((u) => S.onField(u));
    const anchor = field.find((u) => u && u.alive && u.tileR != null);
    if (!anchor) return;
    const tile = nearestOpen(battle, anchor.tileR, anchor.tileC, 5);
    if (!tile) return;
    const raw = enemyRaw(battle, KJERAG_GIANT);
    if (!raw) return;
    const tb = talentBb(raw);
    const step = num(tb['BondBuff.stackStep'], 0);
    const steps = step > 0 ? Math.floor(S.bondLayers(battle, pid, 'kjeragShip') / step) : 0;
    const atkMul = 1 + num(tb['BondBuff.base_atk']) + num(tb['BondBuff.attack_per_stack']) * steps;
    const hpMul = 1 + num(tb['BondBuff.base_max_hp']) + num(tb['BondBuff.max_hp_per_stack']) * steps;
    const st = raw.stats || {};
    const unit = battle.spawnToken(anchor, KJERAG_GIANT, tile[0], tile[1], {
      def: raw, anySource: true,
      stats: {
        atk: num(st.atk) * atkMul,
        maxHp: num(st.maxHp) * hpMul,
        // 官方两种形态的阻挡数不同（苏醒 0 / 坐定 3），由控制器切换时改写；初始按「苏醒」= 0。
        blockCnt: 0,
      },
    });
    if (unit) installGiantController(battle, unit, tb, st, { atkMul, hpMul });
  }, { once: true });
  return true;
}

/**
 * 雪山巨人的双形态控制器（官方 enemy_9024_acsgnt 的 SwitchMode / FrozenBreak / 神迹之声）。
 *
 * 官方行为（enemies.json 的 abilities 原文）：
 *   · 可在【覆雪苏醒】和【覆雪坐定】两种状态间切换，处于【覆雪坐定】时可以释放【神迹之声】
 *   · 【覆雪苏醒】：可以移动并对敌人造成远程法术溅射伤害
 *   · 【覆雪坐定】：最多阻挡 3 个敌人；造成法术溅射伤害，攻击被冻结的敌人时造成更高法术伤害并**解除其冻结**
 *   · 【神迹之声】停止攻击，立即诱导范围内的所有敌人至自身周围的可达地面
 *
 * 天赋黑板（data/enemies.json talents.bb）：
 *   SwitchMode.interval  5    每 5 秒切一次形态
 *   BlockEnemy.block_cnt 3    坐定时的阻挡数
 *   FrozenBreak.atk_scale 3.5 打冻结目标时的伤害倍率
 *   BondBuff.stackStep   3    每 3 层谢拉格算 1 档（ATK/HP 成长）
 *   sp.maxSp 18 / initSp 10   神迹之声的技力（坐下才有 SP）
 *
 * [ASSUMED] 三处，写在这里备查：
 *   1. 形态切换按固定 5 秒交替（官方由技能 Switch2Snowy / Switch2Giant 驱动，本引擎没有敌人技能调度器）。
 *   2. 神迹之声（Attract）简化为「把范围内敌人的移动目标拉到巨人身边」——本引擎没有 enemy 的位移技能原语。
 *   3. 溅射伤害沿用引擎默认（rangeRadius 2.4）；FrozenBreak 的 3.5 倍是**额外**倍率，按命中时施加。
 */
function installGiantController(battle, unit, tb, rawStats, mul) {
  const BREAK = num(tb['FrozenBreak.atk_scale'], 3.5);

  // ===== 形态切换：由巨人的**技能表**驱动（业主 2026-11-16「官方形态切换由技能驱动，做这个」）=====
  //
  // 官方 data/enemies.json 的 skills[]（数值原样读出，不写死）：
  //   Switch2Snowy  cd 0        icd 0        spCost 0   bb{range_radius:0.8}   → 切回【覆雪苏醒】
  //   Switch2Giant  cd 9999999  icd 9999999  spCost 0   bb{}                   → 切到【覆雪坐定】
  //
  // ⚠ 关键：Switch2Giant 的 cd/icd 是 9999999 —— 照着这个数执行，「坐定」一辈子只能发生一次，
  //   这显然不是实战里的双形态循环。真正决定**节拍**的是天赋里的 `SwitchMode.interval`（官方 5 秒）：
  //   它是「两次形态切换之间的间隔」，Switch2Giant 那个巨大的 cd 只是官方用来表达
  //   「坐定不会自己再来一次」的写法（真正把它拉回来的是 cd 为 0 的 Switch2Snowy）。
  //
  // 所以调度规则是（三项一起看，缺一不可）：
  //   1. 技能**存在**于数据里（没有这个技能就不做这件事）；
  //   2. `cond`：当前不在目标形态；
  //   3. `SwitchMode.interval` 秒的最小驻留（这是官方的切换间隔，代替那两个 9999999 的 cd 来定节拍）。
  //
  // ⚠ 为什么不用敌人 kit（KITS / enemySpawn）：雪山巨人是 spawnToken 造出来的**我方 summon**，
  //   不经过 enemySpawn，敌人 kit 机制对它根本不触发（2026-11-16 实测 mem.ab 为 undefined）；
  //   但它的 def.raw.skills 是完整的，所以在这里按同一套 cond/间隔语义调度。
  const giantRaw = (unit.def && unit.def.raw) || {};
  const giantSkills = Array.isArray(giantRaw.skills) ? giantRaw.skills : [];
  const skBy = (prefabKey) => giantSkills.find((s) => s && s.prefabKey === prefabKey) || null;
  const SWITCH_SNOW = skBy('Switch2Snowy');
  const SWITCH_GIANT = skBy('Switch2Giant');
  // 官方切换间隔（天赋黑板）。缺省 5 秒，与官方数值一致。
  const SWITCH_EVERY = Math.max(0.1, num(tb['SwitchMode.interval'], 5));
  if (!unit.mem) unit.mem = {};
  if (!unit.mem.giant) unit.mem.giant = { seated: false, since: 0 };
  const gstate = unit.mem.giant;
  const seatedOf = () => !!gstate.seated;

  const BLOCK_SEATED = Math.max(1, Math.round(num(tb['BlockEnemy.block_cnt'], 3)));
  const WALK = num((rawStats && rawStats.moveSpeed) || 0.4, 0.4);
  const applyForm = (seated) => {
    gstate.seated = seated;
    gstate.since = battle.time;
    if (unit.base) { unit.base.blockCnt = seated ? BLOCK_SEATED : 0; unit.base.moveSpeed = seated ? 0 : WALK; }
    if (unit.s) { unit.s.blockCnt = seated ? BLOCK_SEATED : 0; unit.s.moveSpeed = seated ? 0 : WALK; }
    S.fxOn(battle, 'buff', unit, 'bond:kjeragShip', seated ? 'giantSeat' : 'giantRise', { seated });
  };
  applyForm(false);

  // ===== 【覆雪苏醒】的走位 =====（业主 2026-11-16「怎么不移动？」）
  //
  // 引擎里**干员/我方 token 默认不走位**（bodies.js：「_makeAlly 给盟友的 base.moveSpeed 是 0：干员不走位，
  // 走位是内容自己驱动的」）。所以光把 moveSpeed 设成 0.4 不会产生任何移动 —— 必须自己接 tick 推进。
  // 官方的【覆雪苏醒】是「可以移动并对敌人造成远程溅射伤害」，坐定则不移动。所以：
  //   · 只在苏醒时移动；坐定时立刻停（阻挡 3 的单位不该还在走）；
  //   · 目标 = 最近的活敌人，走到「攻击范围内」就停；
  //   · 寻路用引擎的 grid.waypoints（与 ai.js 的诱导、夕的走位同一套）。
  //   · 用 setPosition 同步 tileR/tileC 与连续坐标（照 lethania.js 的写法），并刷新射程。
  const MOVE_SCALE = 0.5;
  const EPS = 1e-9;
  // ⚠ 移动必须走引擎的 **battle.bodyMove(unit, x, y)**（bodies.js）——
  //   那是专为「body-mobile 召唤物」设计的浮点移动接口：写实时坐标 + 跨格时同步 tileR/tileC + 刷射程。
  //   自己写 setPos 会漏掉 _bodies 的那套同步，实测表现为「写进去了、下一帧又回到原处」。
  if (!unit.bodyMobile && typeof battle.registerBody === 'function') battle.registerBody(unit);
  const canMove = () => unit.bodyMobile === true && typeof battle.bodyMove === 'function';
  // ⚠ 判「能不能打到」必须用**引擎的 rangeKeys**（已经按 dir 旋转好的绝对格），而不是半径：
  //   雪山巨人是 melee，官方 rangeGrid 只有 [[0,0],[0,1]]（自身 + 正前方一格）。
  //   我原先用 def.stats.rangeRadius 判距离 —— 那个字段在 token 上是 undefined，
  //   于是 inRangeOf 恒为 false/无意义，单位要么一直走、要么停在打不到的地方（业主 2026-11-16「怎么不攻击？」）。
  //   rangeKeys 由引擎在部署 / 移动时刷新（_refreshRange），是唯一可信的判据。
  const inRangeOf = (e) => {
    const keys = unit.rangeKeys;
    if (!Array.isArray(keys) || !keys.length) return false;
    const er = Math.round(e.y), ec = Math.round(e.x);
    return keys.includes(er * COLS + ec);
  };
  const nearestEnemy = () => {
    let best = null, bd = Infinity;
    for (const e of battle.enemies) {
      if (!e || !e.alive) continue;
      const d = hypot(e.y - unit.y, e.x - unit.x);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  };
  // ⚠⚠ 路径要**缓存并沿它单调推进**，不能每 tick 重算。
  //   踩过的坑（2026-11-16）：每帧从 waypoints(tileR, tileC, …) 重算，而 tileR 直到跨格才变，
  //   于是「当前格心」一直是同一个点 ⇒ 每帧先走向它、再走向下一格，来回横跳
  //   （实测坐标在 4.991 / 4.995 之间反复摆动，永远走不出去）。
  //   正确做法：算出路径后记住它和「下一个航点下标」，逐帧只朝那个航点推进；
  //   到达后再推进下标。目标变了 / 地形变了 / 敌人换了才重算。
  let route = null;   // { pts:[[r,c]…], i, target, ver }
  battle.on('tick', ({ dt }) => {
    if (!unit.alive || !unit.deployed) return;
    // 坐定：不走（阻挡形态钉在原地）
    if (seatedOf()) { unit.moving = false; route = null; return; }
    if (unit.canAct === false || (unit.s && unit.s.flags && unit.s.flags.noMove)) { unit.moving = false; return; }
    if (!canMove()) { unit.moving = false; return; }
    const speed = num(unit.s && unit.s.moveSpeed, WALK);
    if (!(speed > 0)) { unit.moving = false; return; }
    const target = nearestEnemy();
    if (!target || inRangeOf(target)) { unit.moving = false; route = null; return; }
    const ver = battle.grid.version;
    // 需要重算的三种情况：没有路线 / 目标换了 / 地形变了（按格版本号判断）
    if (!route || route.target !== target || route.ver !== ver
      || route.i >= route.pts.length) {
      const pts = battle.grid.waypoints(unit.tileR, unit.tileC, Math.round(target.y), Math.round(target.x))
        || battle.grid.waypoints(unit.tileR, unit.tileC, Math.round(target.y), Math.round(target.x), { ignoreObstacles: true });
      if (!pts || pts.length < 2) { unit.moving = false; route = null; return; }
      // 第一个点是起点自身（grid.js：「start and goal included」）⇒ 跳过
      route = { pts, i: 1, target, ver };
    }
    let budget = speed * MOVE_SCALE * Math.max(0, dt);
    unit.moving = true;
    let guard = 64;
    while (budget > EPS && guard-- > 0 && route && route.i < route.pts.length) {
      const [r, c] = route.pts[route.i];
      const dx = c - unit.x, dy = r - unit.y;
      const dist = hypot(dx, dy);
      if (dist <= 0.01) { route.i++; continue; }   // 已在这个航点上，推进下一个
      const step = Math.min(budget, dist);
      battle.bodyMove(unit, unit.x + dx / dist * step, unit.y + dy / dist * step);
      budget -= step;
      if (step >= dist - EPS) route.i++;
    }
  }, { owner: unit });
  // 调度：每 0.1 秒看一眼。驻留时间未到就什么都不做（这是官方 SwitchMode.interval 的含义）。
  battle.every(0.1, () => {
    if (!unit.alive) return;
    if (battle.time - gstate.since < SWITCH_EVERY) return;
    // 坐定中 ⇒ 交给 Switch2Snowy（cd 0，cond「不在苏醒」成立）
    if (seatedOf()) {
      if (SWITCH_SNOW) applyForm(false);
      return;
    }
    // 苏醒中 ⇒ 交给 Switch2Giant（cond「不在坐定」成立）
    if (SWITCH_GIANT) applyForm(true);
  });
  // -- 神迹之声（Attract）：只在【覆雪坐定】时攒 SP，满 18 就放。
  //    引擎**不需要新原语** —— attract 状态 + 目标点就是既有的诱导
  //    （ai.js moveAttracted 沿 A.r/A.c 拉人，Battle._setAttractPoint 收 point:[r,c]）。
  const ATTRACT_MAX_SP = 18;
  const ATTRACT_INIT_SP = 10;
  const ATTRACT_RADIUS = num(tb['BlockEnemy.attack@ability_range_radius'], 1.5);
  let sp = ATTRACT_INIT_SP;
  let spAt = battle.time;
  battle.every(0.1, () => {
    if (!unit.alive) return;
    const now = battle.time;
    const dt = Math.max(0, now - spAt);
    spAt = now;
    // 官方 sp.type = INCREASE_WITH_TIME：只有坐定（不移动、不攻击）时回技力。
    // 形态由 kit 的技能切换，这里只读。
    if (!seatedOf()) return;
    if (sp < ATTRACT_MAX_SP) { sp = Math.min(ATTRACT_MAX_SP, sp + dt); return; }
    const n = castAttract(battle, unit, ATTRACT_RADIUS);
    if (n > 0) sp = 0;
  });

  // -- FrozenBreak：攻击被冻结的敌人时 3.5 倍伤害并解除冻结
  battle.on('hit', (c) => {
    if (c.source !== unit) return;
    const t = c.target;
    if (!t || t.side !== 'enemy' || !t.alive || !c.dmg) return;
    const f = t.s.flags || {};
    if (!f.freeze) return;
    c.dmg.mul *= BREAK;
    battle.removeStatus(t, 'freeze');
    battle.removeStatus(t, 'cold');
  });
}

/**
 * 【神迹之声】：把半径内的敌人诱导到巨人身边的可达地面。
 *
 * 官方原文（enemies.json 的 abilities）：
 *   可在【覆雪苏醒】和【覆雪坐定】两种状态间切换，处于【覆雪坐定】时可以释放技能【神迹之声】
 *   【神迹之声】停止攻击，立即诱导范围内的所有敌人至自身周围的可达地面
 *
 * 只用引擎既有件：
 *   battle.applyStatus(e, "attract", { duration, source, point }) —— point 由 Battle._setAttractPoint 解析
 *   ai.js 的 moveAttracted 沿这条 attract 的 (r,c) 寻路；敌人走到就停下（坐定的巨人正好挡住它们）
 *
 * 目标点：从巨人所在格向外按曼哈顿距离由近到远找第一格可站立空地（不能是巨人自己那格）。
 *
 * @returns {number} 被诱导的敌人数（0 = 这次没放成，SP 不消耗）
 */
function castAttract(battle, unit, radius) {
  if (!unit || !unit.alive) return 0;
  const r0 = unit.tileR, c0 = unit.tileC;
  if (!Number.isFinite(r0) || !Number.isFinite(c0)) return 0;
  const spot = nearestStandable(battle, r0, c0, 3);
  if (!spot) return 0;
  const speed = Math.max(0.1, num(unit.base && unit.base.moveSpeed, 1));
  let n = 0;
  for (const e of battle.enemies) {
    if (!e || !e.alive) continue;
    const dr = e.y - r0, dc = e.x - c0;
    if (hypot(dr, dc) > radius) continue;
    const dist = hypot(spot[0] - e.y, spot[1] - e.x);
    const duration = Math.max(1.5, dist / speed + 2);
    if (battle.applyStatus(e, 'attract', { duration, source: unit, point: [spot[0], spot[1]] })) n++;
  }
  if (n > 0) S.fxOn(battle, 'buff', unit, 'bond:kjeragShip', 'attract', { n });
  return n;
}

/**
 * 从 (r0,c0) 向外按切比雪夫距离由近到远找第一格**可站立且没被占**的空地（排除自身那格）。
 *
 * ⚠ canStand 只判地形（是不是可站的地面），不判占位 —— 用敌人自己那一格当目标点等于「原地不动」，
 *   表现为「诱导放了、距离没变」（2026-11-16 实测踩过）。所以这里额外排除：
 *     · 巨人自己那格
 *     · 任何活着的单位（敌我）所占的格
 *     · 被遮挡 / 障碍的格
 */
function nearestStandable(battle, r0, c0, maxR) {
  const gr = battle.grid;
  if (!gr || typeof gr.canStand !== 'function') return null;
  const occupied = (r, c) => {
    for (const u of battle.units || []) {
      if (!u || !u.alive) continue;
      const ur = Number.isFinite(u.tileR) ? u.tileR : Math.round(u.y);
      const uc = Number.isFinite(u.tileC) ? u.tileC : Math.round(u.x);
      if (ur === r && uc === c) return true;
    }
    return false;
  };
  for (let d = 1; d <= maxR; d++) {
    for (let dr = -d; dr <= d; dr++) {
      for (let dc = -d; dc <= d; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== d) continue;
        const r = r0 + dr, c = c0 + dc;
        if (r === r0 && c === c0) continue;
        if (!gr.inRect(r, c)) continue;
        if (!gr.canStand(r, c)) continue;
        if (occupied(r, c)) continue;
        return [r, c];
      }
    }
  }
  return null;
}

/**
 * 【谢拉格】3 名档的伤害加成（act3 与 act2 相同，照 core.js installKjerag 的前两段逐字搬过来）。
 *
 *   · 每个成员：被动 dmgDealtMul = base_damage_scale（1.25）
 *   · 命中「寒冷 / 冻结」的敌人时：倍率改乘 (base_ex_damage_scale + ex_damage_scale_per_stack × 层数) / base
 */
function installKjeragDamage(battle, pid, bb, members) {
  const base = num(bb.base_damage_scale, 1);
  for (const u of members) S.passiveBuff(battle, u, 'bond:kjerag', { dmgDealtMul: base });
  const ex = num(bb.base_ex_damage_scale, base);
  const per = num(bb.ex_damage_scale_per_stack, 0);
  const onHit = (c) => {
    const t = c.target;
    if (!t || t.side !== 'enemy' || !t.alive || !c.dmg) return;
    const f = t.s.flags || {};
    if (!f.cold && !f.freeze) return;
    const target = ex + per * S.bondLayers(battle, pid, 'kjeragShip');
    if (base > 0 && target > 0) c.dmg.mul *= target / base;
  };
  // ⚠ 事件必须是 **'hit'** 而不是 'damaged'：要改的是 c.dmg.mul（出伤前），damaged 阶段伤害已经结算完了。
  //   core.js 的 onUnitHit 就是这个写法（core 的 hitFns 表按 source 分发）。
  const st = S.battleStore(battle, 'bond:kjerag2:hit', () => ({ fns: new Map(), hooked: false }));
  for (const u of members) {
    if (!st.fns.has(u)) st.fns.set(u, []);
    st.fns.get(u).push(onHit);
  }
  if (!st.hooked) {
    st.hooked = true;
    battle.on('hit', (c) => {
      const list = c.source ? st.fns.get(c.source) : undefined;
      if (list) for (let i = 0; i < list.length; i++) list[i](c);
    });
  }
}

/**
 * 每 100 层给 1 件「谢拉格不融冰」（act3 的 layerMilestones）。
 * 与 core.js 的 payHammers（维多利亚每 100 层给维式重锤）同一套写法：
 *   * 只在谢拉格**激活时**发放；
 *   * 计数器读一次发一次，嵌套的 onGain 重入不会重复发；
 *   * pool 从盟约的 reward buff 里取（data 里写的是 pool_equip_kjeragbond2）。
 * @returns {number} 这次发放的件数
 */
export function payKjeragIce(ctx) {
  if (!ctx || typeof ctx.bondActive !== 'function' || !ctx.bondActive('kjeragShip')) return 0;
  const rec = ctx.data?.bonds?.kjeragShip ?? S.bondRecord('kjeragShip');
  const p = S.buffParams(rec, KJERAG_REWARD_KEY);
  const step = Math.floor(num(p?.layer, 0));
  if (!p || !(step > 0)) return 0;
  const due = Math.floor(ctx.layers('kjeragShip') / step);
  const count = Math.max(0, Math.floor(num(p.count, 1)));
  let granted = 0;
  for (let guard = 0; guard < 100; guard++) {
    const paid = ctx.counter(KJERAG_ICE);
    if (paid >= due) break;
    ctx.setCounter(KJERAG_ICE, paid + 1);
    for (let i = 0; i < count; i++) {
      const id = ctx.rollItem({ pool: p.pool });
      if (id && ctx.grantItem(id, { source: 'bond:kjeragShip' })) granted++;
    }
  }
  return granted;
}

/** 发放时机：与维多利亚的锤子同一组钩子（层数变化、激活集合变化、回合/备战/购买/获得/卖出/合成）。 */
const ICE_HOOKS = Object.freeze(['onLayers', 'onActiveBonds', 'onRoundStart', 'onPrepStart', 'onPrepEnd', 'onBuy', 'onGain', 'onSold', 'onMerge']);

/** 元数据侧注册（装配在 bond:victoriaShip 之后，不覆盖它）。 */
export function registerMeta(registry) {
  if (!registry || typeof registry.bond !== 'function') return;
  const prev = typeof registry.get === 'function' ? registry.get('bond:kjeragShip') : null;
  const handler = { ...(prev || {}) };
  for (const hook of ICE_HOOKS) {
    const before = prev && typeof prev[hook] === 'function' ? prev[hook] : null;
    handler[hook] = function kjeragIce(ctx, ev) {
      if (before) before.call(this, ctx, ev);
      if (hook === 'onLayers' && !(ev && ev.bondId === 'kjeragShip')) return;
      payKjeragIce(ctx);
    };
  }
  registry.bond('kjeragShip', handler);
}