// server/sim/content/bonds/lethania.js — 官方 act3 核心盟约【莱塔尼亚】（lethaniaShip）的战斗逻辑。
//
// 由 content/bonds.js 的 PARTS 装载（经 bonds/act3.js），只需 export function install(battle)。
// 数据（bb / 阈值 / 成员 / 召唤物的敌人记录）全部来自 data/*.json。
//
// **实现对齐上游 0.4.0**（server/sim/content/bonds/lethania.js + regulation.js installLethania）：
//   1. 成员与召唤物攻击力 +(atk_base + atk_per_stack×层数)（直接乘算）。
//   2. 召唤物是官方特殊敌人：一个小节 = enemy_9025_aclts、一个乐部 = enemy_9026_acltm。
//      触发：death（reason 'killed'）且受害者为敌人；6 人档时我方干员被击倒也触发。
//      **不要求射程覆盖**（上游与官方描述都只写「场上敌方单位被击倒时在附近召唤」）。
//   3. 召唤落点是**死亡格本身**（连续坐标实体不占部署位，可以踩在干员 / 倒地单位 / 别的召唤物上）。
//   4. **不占部署位**：走 spawnToken + mem.lethaniaPursuit（不写 _occ），阻挡由 blocking.js 的追击者扫描处理。
//   5. 走位：BFS 找路（findGroundRoute），走到「能攻击的格」才停；攻击前摇期间不动；场上无敌人时回到出生点待机。
//   6. 流失：每 Bleeding.interval 秒损失 maxHp × Bleeding.hp_ratio（true 伤害、无来源）。
//   7. 乐部：每第 4 次攻击改 2 连击；在场时每秒给【莱塔尼亚】干员攻速 +Aura…，离场即撤。
//   8. 上限：小节 + 乐部合计，普通档 summon_cnt_max_1、6 人档 summon_cnt_max_2，按**场上活着的**数量算。
//
// 上游没给的量：无（召唤物面板 / 天赋全部来自敌人记录）。
// [ASSUMED]：BFS 路线选择、出生格局部索敌、空场待机点 —— 与上游同一条假设，改一处要一起改。

import * as S from '../support/index.js';
import { ATTACK_ANIM_TIME, BLOCK_RADIUS_SQ, COLS, MOVE_SCALE, ROWS } from '../../constants.js';
import { bodyDist, hitRect } from '../../body.js';
import { birthCellTargets, birthLocalTargets, canTargetEnemy, tileKeyOf } from '../../targeting.js';
import { hypot } from '../../detmath.js';

/** 本模块服务的盟约（与 data/bonds.json 的键逐字一致）。 */
const BOND = 'lethaniaShip';
/** 两个召唤物的官方敌人 key。 */
const NOTE = 'enemy_9025_aclts';
const ENSEMBLE = 'enemy_9026_acltm';

const EPS = 1e-9;
const TILE_INSET = 1e-6;
const FOUR_WAYS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** 官方黑板值兜底（data/bonds.json 缺字段时用）。 */
const DEFAULTS = Object.freeze({
  atk_base: 0.30, atk_per_stack: 0.01, power_bond_char_cnt: 6,
  summon_cnt_max_1: 10, summon_cnt_max_2: 20,
  summon_prob_base: 1.0, summon_prob_per_stack: 0, summon_prob_max: 1.0,
  big_prob_base: 0.30, big_prob_per_stack: 0.001, big_prob_max: 1.0,
});

/** 测试注入点：null ⇒ battle.rng()。 */
export const deps = { roll: null };

// =====================================================================================================================
// 数据读取

/** 本盟约的黑板数值：bbStr 那一份优先，退回记录顶层 bb，再退回 DEFAULTS。 */
function readConfig() {
  const rec = S.bondRecord(BOND);
  const fromBuff = S.buffParams(rec, 'act3autochess_bond_eff_lethania');
  const top = rec && typeof rec.bb === 'object' && rec.bb ? rec.bb : null;
  const cfg = {};
  for (const key of Object.keys(DEFAULTS)) {
    const raw = S.num(fromBuff && fromBuff[key], S.num(top && top[key], NaN));
    cfg[key] = Number.isFinite(raw) ? raw : DEFAULTS[key];
  }
  cfg.power_bond_char_cnt = Math.max(1, Math.floor(cfg.power_bond_char_cnt));
  cfg.summon_cnt_max_1 = Math.max(0, Math.floor(cfg.summon_cnt_max_1));
  cfg.summon_cnt_max_2 = Math.max(0, Math.floor(cfg.summon_cnt_max_2));
  cfg.summon_prob_max = Math.max(0, Math.min(1, cfg.summon_prob_max));
  cfg.big_prob_max = Math.max(0, Math.min(1, cfg.big_prob_max));
  return cfg;
}

/** min(max, base + per×L)：官方黑板的三段式读法。 */
const scaled = (cfg, stem, L, fallback = 0) => Math.min(S.num(cfg[stem + '_max'], Infinity), S.num(cfg[stem + '_base'], fallback) + S.num(cfg[stem + '_per_stack'], 0) * L);

const roll = (battle) => (typeof deps.roll === 'function' ? deps.roll(battle) : battle.rng());

/** 二档 = 在场 power_bond_char_cnt 名，或已到第二档阈值。 */
function atPower(battle, pid, cfg) {
  if (!S.bondActive(battle, pid, BOND)) return false;
  if (S.bondTier(battle, pid, BOND) >= 2) return true;
  return S.num(S.bondState(battle, pid, BOND)?.count, 0) >= cfg.power_bond_char_cnt;
}

/** 本盟约的召唤物（小节 / 乐部）—— 用 mem 标记挑出来，不靠 defId 白名单。 */
export function lethaniaSummons(battle, pid) {
  const out = [];
  for (const u of battle.allyUnits) {
    if (u.kind !== 'token' || u.ownerId !== pid || !u.alive) continue;
    if (u.mem && u.mem.lethaniaSummon === BOND) out.push(u);
  }
  return out;
}

/** 召唤物的敌人原始记录（data/enemies.json；测试可以从 defs 注入同形记录）。 */
function enemyRawOf(battle, key) {
  const direct = typeof battle.data?.rawEnemy === 'function' ? battle.data.rawEnemy(key) : null;
  if (direct) return direct;
  const gd = S.gameData();
  return (gd && gd.enemies ? gd.enemies[key] : null) ?? null;
}

function talentBb(raw) {
  if (!raw) return {};
  if (raw.talents && raw.talents.bb) return raw.talents.bb;
  return {};
}

// =====================================================================================================================
// 召唤物适配器（上游 bonds/lethania.js 的 lethaniaSummon / summonKit）

/**
 * 从敌人记录派生 ally token 的 spawn 选项，**保留敌人记录的作战数值** ——
 * normalizeToken 的 TOKEN 默认值会把它们的法术攻击改成物理、把射程换成通用两格。
 */
export function lethaniaSummon(id, raw) {
  const stats = raw?.stats ?? {};
  const ranged = String(raw?.applyWay).toUpperCase() === 'RANGED' && Number(stats.rangeRadius) > 0;
  const radius = Math.max(0, Number(ranged ? stats.rangeRadius : stats.rawRangeRadius) || 0);
  const moveSpeed = Math.max(0, Number(stats.moveSpeed) || 0);
  const blockCnt = Math.max(0, Number(stats.blockCnt) || 0);
  const def = {
    ...raw,
    id,
    name: raw?.name ?? id,
    profession: ranged ? 'CASTER' : 'WARRIOR',
    attackKind: ranged ? 'ranged' : 'melee',
    dmgType: stats.dmgType ?? 'arts',
    // 敌人数据没有这个选择器字段；远程记录也没写对空限制。
    canHitFly: ranged,
    rangeGrid: [[0, 0]],
  };
  return {
    def,
    anySource: true,
    stats: { moveSpeed, rangeRadius: radius, blockCnt },
    kit: summonKit({ ranged, radius }),
  };
}

function summonKit({ ranged, radius }) {
  return {
    trait: {
      attack: ranged ? 'ranged' : 'melee',
      dmgType: 'arts',
      projectile: ranged ? 'bolt' : 'none',
      canHitFly: ranged,
      attackRangeRadius: radius,
      ...(ranged ? { strictAttackRange: true } : {}),
    },
    install(battle, unit) {
      unit.mem.lethaniaPursuit = true;
      battle._lethaniaPursuers = true; // blocking.js 只在这一场出现过追击者时才扫
      unit.motion = 'GROUND';
      battle.on('tick', ({ dt }) => moveTowardTarget(battle, unit, dt), { owner: unit });
    },
  };
}

// =====================================================================================================================
// 走位

function targetableEnemies(battle, unit) {
  const out = [];
  for (const enemy of battle.enemies) if (canTargetEnemy(unit, enemy, unit.profile)) out.push(enemy);
  return out;
}

function inAttackRange(unit, enemy, x, y) {
  const radius = unit.profile.attackRangeRadius;
  const collider = enemy.hitArea ? 0 : 0.1;
  return bodyDist(enemy, x, y) <= radius + collider + EPS;
}

/** 出生格上能挡的敌人：只挑一个，合法且最近的。 */
function assignBirthBlock(battle, unit, targets) {
  let best = null, bestD2 = Infinity;
  for (const enemy of targets) {
    const flags = enemy.s.flags;
    if (enemy.blockedBy || flags.unblockable || flags.levitate || flags.fear || flags.sleep) continue;
    const weight = enemy.blockWeight ?? 1;
    const fly = enemy.isFlying;
    if (!battle._blockerFor(unit, enemy, weight, fly)) continue;
    const dx = enemy.x - unit.x, dy = enemy.y - unit.y;
    const d2 = dx * dx + dy * dy;
    const scale = fly ? 1 + (unit.s.blockRadiusScale || 0) : 1;
    const radius2 = fly ? BLOCK_RADIUS_SQ.fly * scale * scale : BLOCK_RADIUS_SQ.ground;
    if (d2 < radius2 && d2 < bestD2) { best = enemy; bestD2 = d2; }
  }
  if (!best) return false;
  best.blockedBy = unit;
  unit.blocking.push(best);
  best.moving = false;
  if (battle._hooks.blocked) battle.emit('blocked', { blocker: unit, enemy: best });
  return true;
}

/** 记录小节的出生格与初始局部目标，并立刻尝试挡一个。 */
export function captureLethaniaBirthMode(battle, unit) {
  unit.mem ??= {};
  const cell = { row: unit.tileR, col: unit.tileC };
  const targets = birthCellTargets(battle, unit, unit.profile, cell);
  unit.mem.lethaniaBirthCell = cell;
  unit.mem.lethaniaBirthTargetIds = targets.map((enemy) => enemy.id);
  unit.mem.lethaniaBirthMode = targets.length > 0;
  if (targets.length) assignBirthBlock(battle, unit, targets);
  return targets;
}

function attackPointInTile(unit, enemy, r, c) {
  const rect = hitRect(enemy);
  const tx = rect ? Math.max(rect.x0, Math.min(rect.x1, c)) : enemy.x;
  const ty = rect ? Math.max(rect.y0, Math.min(rect.y1, r)) : enemy.y;
  return [Math.max(c - 0.5 + TILE_INSET, Math.min(c + 0.5 - TILE_INSET, tx)),
    Math.max(r - 0.5 + TILE_INSET, Math.min(r + 0.5 - TILE_INSET, ty))];
}

function canAttackFromTile(battle, unit, enemy, r, c) {
  const [x, y] = attackPointInTile(unit, enemy, r, c);
  return inAttackRange(unit, enemy, x, y);
}

/** 四向 BFS 找一条能走的地面路线，终点是 goals 里最近的一个。 */
function findGroundRoute(battle, unit, goals, { idle = false } = {}) {
  const startR = unit.tileR, startC = unit.tileC;
  if (!battle.grid.groundPassable(startR, startC)) return null;
  const start = startR * COLS + startC;
  const prev = new Int16Array(ROWS * COLS).fill(-2);
  const queue = new Int16Array(ROWS * COLS);
  let head = 0, tail = 0;
  prev[start] = -1;
  queue[tail++] = start;
  let goal = -1;

  while (head < tail) { // loop-cap: 每格最多入队一次（ROWS * COLS）
    const key = queue[head++];
    const r = (key / COLS) | 0, c = key % COLS;
    if (goals.has(key)) { goal = key; break; }
    for (const [dr, dc] of FOUR_WAYS) {
      const nr = r + dr, nc = c + dc;
      if (!battle.grid.inRect(nr, nc)) continue;
      const next = nr * COLS + nc;
      if (prev[next] !== -2 || !battle.grid.groundPassable(nr, nc)) continue;
      prev[next] = key;
      queue[tail++] = next;
    }
  }
  if (goal < 0) return null;
  const reversed = [];
  for (let k = goal; k >= 0; k = prev[k]) reversed.push([(k / COLS) | 0, k % COLS]);
  reversed.reverse();
  const first = reversed[1];
  const firstAxis = first ? (first[0] !== startR ? 'y' : 'x') : null;
  return { path: reversed, target: goals.get(goal), goalKey: goal, idle, version: battle.grid.version,
    // 带小数的当前位置先沿首段走，再对齐另一轴 —— 免得先退回源格中心才开始推进。
    index: first ? 1 : 0, firstAxis };
}

/** 能打到任一目标的格子集合 → 路线。 */
function findAttackPosition(battle, unit, targets) {
  const goals = new Map();
  const R = battle.rect;
  for (const enemy of targets) {
    const rect = hitRect(enemy);
    const radius = unit.profile.attackRangeRadius;
    const reach = radius + (rect ? 0 : 0.1);
    const ex = rect ? Math.max(Math.abs(rect.x0 - enemy.x), Math.abs(rect.x1 - enemy.x)) : 0;
    const ey = rect ? Math.max(Math.abs(rect.y0 - enemy.y), Math.abs(rect.y1 - enemy.y)) : 0;
    const c0 = Math.max(R.c0, Math.ceil(enemy.x - reach - ex - 0.5 - EPS));
    const c1 = Math.min(R.c1, Math.floor(enemy.x + reach + ex + 0.5 + EPS));
    const r0 = Math.max(R.r0, Math.ceil(enemy.y - reach - ey - 0.5 - EPS));
    const r1 = Math.min(R.r1, Math.floor(enemy.y + reach + ey + 0.5 + EPS));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (canAttackFromTile(battle, unit, enemy, r, c)) goals.set(r * COLS + c, enemy);
    }
  }
  return goals.size ? findGroundRoute(battle, unit, goals) : null;
}

/** 回待机点的路线（场上没敌人时）。 */
function findIdleRoute(battle, unit, target) {
  const row = Math.round(target.y), col = Math.round(target.x);
  if (!battle.grid.groundPassable(row, col)) return null;
  const goal = row * COLS + col;
  return findGroundRoute(battle, unit, new Map([[goal, null]]), { idle: true });
}

/** 场上第一次变空时记下自己所在的格心作为待机点。 */
function updateEmptyFieldTarget(battle, unit) {
  unit.mem ??= {};
  const hasLivingEnemy = battle.enemies.some((enemy) => enemy.alive && enemy.deployed);
  if (hasLivingEnemy) {
    if (unit.mem.lethaniaEmptyInitialized && !unit.mem.lethaniaHadEnemies) {
      unit.mem.lethaniaIdleTarget = null;
      if (unit.mem.lethaniaRoute?.idle) unit.mem.lethaniaRoute = null;
    }
    unit.mem.lethaniaHadEnemies = true;
    unit.mem.lethaniaEmptyInitialized = true;
    return true;
  }
  if (unit.mem.lethaniaHadEnemies || !unit.mem.lethaniaEmptyInitialized) {
    unit.mem.lethaniaIdleTarget = { x: unit.tileC, y: unit.tileR };
    unit.mem.lethaniaHadEnemies = false;
    unit.mem.lethaniaEmptyInitialized = true;
    unit.mem.lethaniaRoute = null;
  }
  return false;
}

const canEnter = (battle, r, c) => battle.grid.groundPassable(r, c);

function setPosition(battle, unit, x, y) {
  const r = Math.round(y), c = Math.round(x);
  if (r !== unit.tileR || c !== unit.tileC) {
    if (!canEnter(battle, r, c)) return false;
    unit.tileR = r;
    unit.tileC = c;
    unit.ground = battle.grid.isLow(r, c) && !battle._elevated?.has(r * COLS + c);
    battle._refreshRange(unit);
  }
  unit.x = x;
  unit.y = y;
  return true;
}

/** 沿四向路线推进；友方实体可以重叠，永不挡这条路线。 */
function walkPath(battle, unit, route, dt) {
  let budget = Math.max(0, unit.s.moveSpeed) * MOVE_SCALE * Math.max(0, dt);
  let moved = false;
  let guard = ROWS * COLS + 2;
  while (budget > EPS && guard-- > 0) { // loop-cap: ROWS * COLS 个路径格 + 最多 2 步对齐 / 收尾
    if (route.index >= route.path.length) {
      if (route.idle) break;
      if (!inAttackRange(unit, route.target, unit.x, unit.y)) {
        const [r, c] = route.path[route.path.length - 1];
        const [px, py] = attackPointInTile(unit, route.target, r, c);
        const dx = px - unit.x, dy = py - unit.y;
        const distance = hypot(dx, dy);
        if (distance <= EPS) break;
        const step = Math.min(budget, distance);
        if (setPosition(battle, unit, unit.x + dx / distance * step, unit.y + dy / distance * step)) {
          moved = true;
          budget -= step;
          continue;
        }
      }
      break;
    }
    const [ty, tx] = route.path[route.index];
    const dx = tx - unit.x, dy = ty - unit.y;
    // 第一段先沿单轴走，之后的航点是格心，所以每次转向都轴对齐，不会切地形角。
    const stepX = route.firstAxis === 'y' && Math.abs(dy) > EPS ? 0
      : Math.abs(dx) > EPS ? dx : 0;
    const stepY = stepX === 0 ? dy : 0;
    const distance = Math.abs(stepX) + Math.abs(stepY);
    if (distance <= EPS) {
      route.index++;
      route.firstAxis = null;
      continue;
    }
    const step = Math.min(budget, distance);
    let nx = unit.x + Math.sign(stepX) * step;
    let ny = unit.y + Math.sign(stepY) * step;
    const nr = Math.round(ny), nc = Math.round(nx);
    if ((nr !== unit.tileR || nc !== unit.tileC) && !canEnter(battle, nr, nc)) {
      // 停在当前格边内；下一 tick 的 BFS 会绕开变了的地形。
      const boundary = stepX > 0 ? unit.tileC + 0.5 - EPS : stepX < 0 ? unit.tileC - 0.5 + EPS
        : stepY > 0 ? unit.tileR + 0.5 - EPS : unit.tileR - 0.5 + EPS;
      nx = stepX ? boundary : unit.x;
      ny = stepY ? boundary : unit.y;
      const clamped = Math.abs(nx - unit.x) + Math.abs(ny - unit.y);
      if (clamped > EPS && setPosition(battle, unit, nx, ny)) moved = true;
      break;
    }
    if (!setPosition(battle, unit, nx, ny)) break;
    moved = true;
    budget -= step;
    if (Math.abs(unit.x - tx) <= EPS && Math.abs(unit.y - ty) <= EPS) {
      route.index++;
      route.firstAxis = null;
    }
  }
  unit.moving = moved;
}

function moveTowardTarget(battle, unit, dt) {
  unit.moving = false;
  if (!unit.alive || !unit.deployed) return;
  // 空场切换要在状态 / 攻击动画门之前记，免得那一瞬间的晕眩把待机点推后到单位已经走开之后。
  const hasLivingEnemy = updateEmptyFieldTarget(battle, unit);
  const birthLocal = birthLocalTargets(battle, unit, unit.profile);
  if (birthLocal) assignBirthBlock(battle, unit, birthLocal);
  if (!unit.canAct || unit.s.flags.noMove || unit.blocking.length
    || unit.s.moveSpeed <= 0 || battle.time - unit.lastAttackAt < ATTACK_ANIM_TIME - EPS) return;
  if (birthLocal) { unit.mem.lethaniaRoute = null; return; }

  const targets = targetableEnemies(battle, unit);
  if (targets.some((e) => inAttackRange(unit, e, unit.x, unit.y))) {
    unit.mem.lethaniaRoute = null;
    return;
  }

  if (!targets.length) {
    // 场上还有「活着但当前不可选中」的敌人时原地不动，不要走回待机点。
    if (hasLivingEnemy) return;
    if (!battle.grid.groundPassable(unit.tileR, unit.tileC)) return;
    const idle = unit.mem.lethaniaIdleTarget;
    if (!idle) return;
    const goalKey = Math.round(idle.y) * COLS + Math.round(idle.x);
    let route = unit.mem.lethaniaRoute;
    if (route && !route.idle) route = null;
    if (!route || !route.idle || route.goalKey !== goalKey || route.version !== battle.grid.version) route = null;
    if (route) {
      const [nr, nc] = route.path[route.index] ?? [];
      if (nr != null && (nr !== unit.tileR || nc !== unit.tileC) && !canEnter(battle, nr, nc)) route = null;
    }
    if (!route) route = findIdleRoute(battle, unit, idle);
    unit.mem.lethaniaRoute = route;
    if (route) walkPath(battle, unit, route, dt);
    return;
  }

  // [ASSUMED] 对当前可选中敌人里任一目标走最短四向地面路线；进入射程后按正常索敌优先级。
  // 友方单位与其它莱塔尼亚召唤物都不是路径障碍。
  let route = unit.mem.lethaniaRoute;
  if (route && (route.idle || !targets.includes(route.target) || route.version !== battle.grid.version
    || !canAttackFromTile(battle, unit, route.target, route.path[route.path.length - 1][0], route.path[route.path.length - 1][1]))) route = null;
  if (route) {
    const [nr, nc] = route.path[route.index] ?? [];
    if (nr != null && (nr !== unit.tileR || nc !== unit.tileC) && !canEnter(battle, nr, nc)) route = null;
  }
  if (!route) route = findAttackPosition(battle, unit, targets);
  unit.mem.lethaniaRoute = route;
  if (route) walkPath(battle, unit, route, dt);
}

// =====================================================================================================================
// 安装

/**
 * 装上本包这一名玩家的【莱塔尼亚】逻辑。
 * @param {any} battle @param {number|string} pid @param {Record<string, number>} cfg
 */
function installFor(battle, pid, cfg) {
  const NOTE_DEFS = new Set([NOTE, ENSEMBLE]);
  const summonMembers = () => S.bondMembers(battle, pid, BOND);

  /** ①：成员与召唤物攻击力按**当前**层数直接乘算。 */
  const apply = () => {
    const L = S.bondLayers(battle, pid, BOND);
    const mods = S.directMods({ atk: S.num(cfg.atk_base) + S.num(cfg.atk_per_stack) * L });
    for (const u of summonMembers()) S.passiveBuff(battle, u, 'bond:lethania', mods);
    for (const u of battle.allyUnits) {
      if (u.ownerId === pid && u.kind === 'token' && NOTE_DEFS.has(u.defId)) {
        S.passiveBuff(battle, u, 'bond:lethania', mods);
      }
    }
  };
  apply();
  battle.on('layerGain', (c) => {
    if (!c || c.playerId !== pid || c.bondId !== BOND) return;
    battle.after(0, apply);
  });

  const aliveNotes = () => battle.allyUnits.filter((u) => u.ownerId === pid && u.alive && u.kind === 'token'
    && NOTE_DEFS.has(u.defId)).length;

  /** ②：召唤一个（死亡点所在格）。 */
  const summonOne = (anchor) => {
    const power = atPower(battle, pid, cfg);
    const cap = power ? S.num(cfg.summon_cnt_max_2, 20) : S.num(cfg.summon_cnt_max_1, 10);
    // [ASSUMED] 上限数的是**活着**的召唤物，不是这一场召出过的总数。
    if (aliveNotes() >= cap || !anchor) return;
    const L = S.bondLayers(battle, pid, BOND);
    const p = Math.min(S.num(cfg.summon_prob_max, 1), S.num(cfg.summon_prob_base, 1) + S.num(cfg.summon_prob_per_stack) * L);
    if (!(roll(battle) < p)) return;
    let id = NOTE;
    if (power) {
      const big = Math.min(S.num(cfg.big_prob_max, 1), S.num(cfg.big_prob_base) + S.num(cfg.big_prob_per_stack) * L);
      if (roll(battle) < big) id = ENSEMBLE;
    }
    const raw = enemyRawOf(battle, id);
    if (!raw) return;
    const R = battle.rect;
    const deathTile = tileKeyOf(anchor);
    if (deathTile < 0) return;
    const row = Math.max(R.r0, Math.min(R.r1, Math.floor(deathTile / COLS)));
    const col = Math.max(R.c0, Math.min(R.c1, deathTile % COLS));
    // [ASSUMED] 小节与乐部是从敌人记录派生的友方 token（tokens.json 里没有它们）。
    // 它们出现在**死亡格格心**，哪怕那是不可部署地面 / 另一个召唤物 / 友方 / 倒地单位身上。
    const u = battle.spawnToken(pid, id, row, col, {
      ...lethaniaSummon(id, raw), lethaniaPursuit: true, position: { x: col, y: row },
    });
    if (!u) return;
    u.mem.lethaniaSummon = BOND;
    u.mem.lethaniaBig = id === ENSEMBLE;
    if (id === NOTE) captureLethaniaBirthMode(battle, u);
    const tb = talentBb(raw);
    const aspd = S.num(tb['Aura.base_attack_speed']);
    if (aspd) S.passiveBuff(battle, u, 'bond:lethania:aura', { aspd });
    const ratio = S.num(tb['Bleeding.hp_ratio']);
    const iv = S.num(tb['Bleeding.interval'], 1);
    if (ratio > 0 && iv > 0) {
      battle.every(iv, () => {
        if (!u.alive) return;
        // A 的引擎没有 dealHPLose（那是 0.4.0 拆出来的 attack/health.js），本树一律走 dealDamage 的 sourceless 真伤。
        battle.dealDamage(null, u, {
          amount: u.s.maxHp * ratio, type: 'true', canDodge: false, ignoreSelect: true, sourceless: true,
          tags: ['bond:lethania', 'dot'],
        });
      }, { owner: u });
    }
    // 乐部：每第 4 次攻击改 2 连击；在场时给【莱塔尼亚】干员攻速光环，离场即撤。
    if (id === ENSEMBLE) {
      let restore = null;
      battle.on('beforeAttack', (c) => {
        if (c.attacker !== u) return;
        if ((u.stats.attacks + 1) % 4 !== 0) return;
        const prof = c.profile;
        if (!prof) return;
        restore = { prof, hits: prof.hits };
        prof.hits = 2;
      }, { owner: u });
      battle.on('attack', (c) => {
        if (c.attacker !== u || !restore) return;
        const r = restore;
        restore = null;
        battle.after(0, () => { if (r.prof) r.prof.hits = r.hits; });
      }, { owner: u });
      const key = 'bond:lethania:tempo:' + u.id;
      const held = new Set();
      const clear = () => { for (const t of held) battle.removeBuff(t, key); held.clear(); };
      const refreshTempo = () => {
        if (!S.onField(u)) { clear(); return; }
        const targets = summonMembers();
        for (const t of [...held]) if (!targets.includes(t)) { battle.removeBuff(t, key); held.delete(t); }
        for (const t of targets) {
          const steps = Math.floor(Math.abs(S.num(tb['Aura.stackStep'], 10)) ? S.bondLayers(battle, t.ownerId, BOND) / S.num(tb['Aura.stackStep'], 10) : 0);
          const aura = Math.abs(S.num(tb['Aura.base_attack_speed'], 20) + S.num(tb['Aura.attack_speed_per_stack'], 0) * steps);
          S.passiveBuff(battle, t, key, { aspd: aura }, { source: u });
          held.add(t);
        }
      };
      refreshTempo();
      battle.every(1, refreshTempo, { owner: u });
      battle.on('death', ({ unit }) => { if (unit === u) clear(); }, { owner: u });
    }
    apply();
  };

  // ③：敌方单位被击倒就召唤；6 人档我方干员被击倒也召唤。**不按射程过滤**（与上游 / 官方描述一致）。
  battle.on('death', (c) => {
    const u = c.unit;
    if (!u || c.reason !== 'killed') return;
    if (u.side === 'enemy') { summonOne(u); return; }
    if (atPower(battle, pid, cfg) && u.side === 'ally' && u.kind === 'op' && u.ownerId === pid) summonOne(u);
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
    const members = S.bondMembers(battle, pid, BOND);
    if (!members.length) continue;
    installFor(battle, pid, cfg);
  }
}
