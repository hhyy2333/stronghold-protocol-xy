// server/sim/content/garrisons/battle.js — IN_BATTLE 特质 (garrisons) of the operators on the field.
//
// Each operator carries `unit.def.raw.garrisonIds` (elite chess carry the `_b` garrisons); the IN_BATTLE ones are
// dispatched here by their effectKey (bbStr.key for battle runes, else effectType — docs/DATA.md §4):
//
//   ADD_BOND            grants `give_garrison_id` to other operators before the first deployment (targets parsed from
//                       the text: 身前一格 / 身前一格【X】/ 自身和身前一格 / 同一行最右边 / 所有【X】). A unit owns a garrison id
//                       at most once (耀骑士临光 already carries the 144/159 it grants to itself). A granted trait keeps
//                       its data cap like a native one: 华法琳's garrison_95 stops at 7 / 14 layers per battle (PRTS 下半
//                       3月27日更新#2: 「从 初始12/精锐24 降低至 初始7/精锐14」; GitHub #175, PR #192 by @kukiC).
//   layer events        act1autochess_gar_event_useskill (skillStart) · _selfkillenemy (kill, every check_cnt) ·
//                       _selfdead (death 'killed'; texts with 替身 also on every substitute ⇄ body swap, read from the
//                       dollkeeper flag unit.trait.doll) · _consume_ammo (ammoUsed; range_id 0-1 self, 1-1 front tile,
//                       x-5 self + 4 adjacent, pooled counter) · _enemy_abflag_inrange (an enemy in range ENTERS
//                       'freeze', × prob) · act2autochess_gar_event_onstart (every deploy) ·
//                       act2autochess_gar_event_allyenemy_sleepstun_inrange (an enemy or operator in range ENTERS
//                       sleep / stun). "进入…时": re-applying a running status (a refresh) is not a new entry
//                       (engine statusApplied ctx.entered) — except a pulse that re-applies its own short status as a
//                       fresh one (applyStatus `reenter`: 缇缇 S2's sleep ward, DESIGN §24.8).
//                       Targets: bond_by_id / bond_self (own active bonds) / bond_actived_maxstack;
//                       amounts: by_count / by_charcount_samerow / by_charlevel; conditions character_same_row /
//                       character_same_col (≥ check_count incl. self). Gains go through support.gainLayers with
//                       reason 'garrison', source = the trait's owner, cap = max_add_count_per_battle per (instance, bond)
//                       — per instance for bond_actived_maxstack (塑心: the highest bond may change, the cap does not).
//   act1autochess_gar_event_addition_cnt (魔王)  layerGain: a 'garrison' gain whose source stands on the tile in front
//                       of 魔王 (range_id 1-1) — or was knocked out there this instant (幽灵鲨 "被击倒时"; engine ctx.tile)
//                       — gets +extra_cnt per bond (the extra does not count toward the source's per-battle cap).
//   stat traits         GAIN_BUFF (battleRuneKey char_attribute_mul "攻击力和生命值+20%": a rune on the chess's base
//                       attributes, so atkMul / hpMul), attr_common_global_buff (spRecoveryFlat; "+X%" ATK / HP would be
//                       直接乘算), attrByBond ("每叠加N层…+X%": 直接乘算, support directMods),
//                       respawnTimeByBond, attrByBond_add_onstart, ab_damageScaleByBond — layer readers use
//                       floor(Σ layers of the listed ACTIVE bonds / divide_num) and are recomputed after every layer
//                       gain (research 02 §5 [ASSUMED] only active bonds count).
//   hit modifiers       act1autochess_gar_eff_attack_enemy (dmg.amount × atk vs check_tag enemies),
//                       ab_damageScaleByBond (bound / sluggish targets), _chaos (弱点伤害, research 04 glossary:
//                       phys/arts → whichever deals MORE after the engine's mitigation incl. the attacker's DEF/RES
//                       ignore and dealt/taken multipliers; a tie keeps the type).
//   NONE                风丸 "2 copies merge" — prep rule (chess.upgradeNum 2), nothing in battle.
//
// Hooks: priority 0, except 弱点伤害 (hit, WEAKNESS_PRIORITY −10: decided on the final amount after the ATK
// multipliers). install() registers nothing when no operator carries an IN_BATTLE garrison.

import * as S from '../support/index.js';
import { mitigate } from '../../damage.js';
import { frontOf, offsetTile } from '../../dir.js';
import { absoluteRangeKeys } from '../../targeting.js';
import { COLS } from '../../constants.js';
// act3 的【乌萨斯】特质要动「临时层数」（bonds/ursus.js 是它唯一的家：层数存那边、加完还要重算①②）
import * as Ursus from '../bonds/ursus.js';

const ids = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const EMPTY = Object.freeze([]);
/** 「周围 12 格」= 曼哈顿距离 ≤ 2、不含自身（见 act3autochess_gar_effect_addsp_inrange 的注释）。 */
const RADIUS_12 = 2;
/**
 * 官方 range_table 的格表（v0.4.0 `garrisons/regulation.js GRIDS` 的同一份，逐字移植）。
 * 本树只用到特质加层的这几格：`b-4` = 身后一格，`x-4` = 周围八格（含自身），`1-1` = 身前，`0-1` = 自身。
 * 偏移按**朝向右**写，`absoluteRangeKeys` 负责旋转；数值与官方 range_table.json 一致。
 */
const GARRISON_RANGE_GRIDS = Object.freeze({
  '0-1': Object.freeze([[0, 0]]),
  '1-1': Object.freeze([[0, 0], [0, 1]]),
  '1-5': Object.freeze([[0, 1]]),
  'x-5': Object.freeze([[1, 0], [0, -1], [0, 0], [0, 1], [-1, 0]]),
  'x-4': Object.freeze([[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 0], [0, 1], [1, -1], [1, 0], [1, 1]]),
  'b-4': Object.freeze([[0, -1]]),
  'x-1': Object.freeze([[2, 0], [1, -1], [1, 0], [1, 1], [0, -2], [0, -1], [0, 0], [0, 1], [0, 2], [-1, -1], [-1, 0], [-1, 1], [-2, 0]]),
});
/** Status keys for check_ab_flag values used by the data (16 = 冻结). */
const AB_FLAG_STATUS = Object.freeze({ 16: 'freeze' });

function garrisonIdsOf(u) {
  const list = u?.def?.raw?.garrisonIds ?? u?.def?.garrisonIds;
  const own = Array.isArray(list) ? list : EMPTY;
  const copied = u && Array.isArray(u.spreadGarrisonIds) ? u.spreadGarrisonIds : null;
  if (!copied || !copied.length) return own;
  return [...new Set([...own, ...copied])];
}

/**
 * 特质扩散 (hex_traitspread, 业主 2026-10-18; 加强 2026-11-01「给右边和上面」): at battle start the owner's
 * leftmost-bottom operator copies its IN_BATTLE traits to the NEAREST own operator on its RIGHT and to the NEAREST
 * own operator ABOVE it — two beneficiaries, and neither has to stand adjacent to the source. Written as extra
 * garrison ids on the targets before the install loop, so a target keeps its own traits and the copy is additive.
 *
 * [ASSUMED] the card text only says 「复制给右边和上面最近的干员」; these details are decided here, deterministically:
 *   · 「最近」in one direction = the smallest MANHATTAN distance on the deployment grid (homeR / homeC); a tie is
 *     settled by the distance along that direction first (right: homeC − src.homeC, above: homeR − src.homeR), then
 *     the smaller row, then the smaller column — so two equidistant candidates can never swap between runs (a shared
 *     tile, impossible in practice, keeps the board order: the sort is stable).
 *   · 「上」= the LARGER row (row 0 is the BOTTOM row, as noted throughout this file).
 *   · A candidate must be strictly on that side — right = `homeC > src.homeC`, above = `homeR > src.homeR` (the same
 *     row on the right and the same column above both count) — so the left and below directions never grant anything,
 *     and a direction with nobody on it grants nothing while the other direction still does.
 *   · Both directions landing on the same operator = ONE copy (the ids are merged once, never twice).
 * Runs once per player (the card is per player); no card → no copy; the source's own traits are untouched, and an id
 * the target already carries is not added twice.
 * `最靠左（同列更靠下）` = the smallest column, and in one column the smaller row (the lower tile).
 */
function applyTraitSpread(battle) {
  const cmp = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
  /** Nearest own operator of `src` strictly along `axis` ('homeC' = to the right, 'homeR' = above), or null. */
  const nearest = (ops, src, axis) => {
    const cand = ops.filter((u) => u !== src && u[axis] > src[axis]);
    if (!cand.length) return null;
    const rank = (u) => {
      const dr = u.homeR - src.homeR, dc = u.homeC - src.homeC;
      return [Math.abs(dr) + Math.abs(dc), u[axis] - src[axis], u.homeR, u.homeC];
    };
    return cand.sort((a, b) => cmp(rank(a), rank(b)))[0];
  };
  for (const ps of battle.players || []) {
    const refs = (ps && ps.playerEffects) || [];
    if (!refs.some((e) => e && (e.data?.hexId === 'hex_traitspread' || e.key === 'hex:hex_traitspread'))) continue;
    const ops = [];
    for (const u of battle.allyUnits) {
      if (!S.isOp(u) || u.ownerId !== ps.playerId || u.removed) continue;
      if (!Number.isFinite(u.homeR) || !Number.isFinite(u.homeC)) continue;
      ops.push(u);
    }
    if (ops.length < 2) continue;
    ops.sort((a, b) => a.homeC - b.homeC || a.homeR - b.homeR);
    const src = ops[0];
    const srcIds = garrisonIdsOf(src);
    if (!srcIds.length) continue;
    const targets = [nearest(ops, src, 'homeC'), nearest(ops, src, 'homeR')];
    for (const target of new Set(targets)) { // the same operator in both directions copies once
      if (!target) continue;
      const have = new Set(garrisonIdsOf(target));
      const extra = srcIds.filter((id) => !have.has(id));
      if (extra.length) target.spreadGarrisonIds = [...(target.spreadGarrisonIds || []), ...extra];
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// install

export function install(battle) {
  applyTraitSpread(battle);
  const all = [];
  const owned = new Map(); // unit → Set(garrisonId)
  const add = (unit, g, grantedBy = null) => {
    let set = owned.get(unit);
    if (!set) { set = new Set(); owned.set(unit, set); }
    if (set.has(g.garrisonId)) return null;
    set.add(g.garrisonId);
    const bb = g.bb || {};
    const base = S.num(bb.max_add_count_per_battle, 0) > 0 ? S.num(bb.max_add_count_per_battle) : Infinity;
    // 业主 2026-11-15「把叙拉古、伊比利亚**干员**的叠层上限 *2」：这是**干员自己**的每场加层上限（特质实例的 cap，
    // fireGain 读它），不是盟约总层数（BOND_LAYER_CAP 仍 999）。倍率按持有者的盟约取，见文件末尾的
    // OPERATOR_LAYER_CAP_MUL；不在表里的干员原样返回。
    // 只给**本来就有上限**的干员加倍：operatorLayerCapMul 对 Infinity 返回 1（无上限的干员保持无上限）。
    const cap = base === Infinity ? base : base * operatorLayerCapMul(unit, base);
    const it = {
      unit, g, gid: g.garrisonId, key: g.effectKey, bb, bbStr: g.bbStr || {}, grantedBy,
      cap, capKey: `gar:${g.garrisonId}:${unit.id}`, cnt: 0, k: -1,
    };
    all.push(it);
    return it;
  };
  for (const u of battle.allyUnits) {
    if (!S.isOp(u)) continue;
    for (const gid of garrisonIdsOf(u)) {
      const g = S.garrisonRecord(gid);
      if (g && g.eventType === 'IN_BATTLE') add(u, g);
    }
  }
  // SERVER_BATTLE_FIN 的 IN_BATTLE 同伴（夜莺 318 那类「战斗结束时」）：与 IN_BATTLE 的派发分开装，
  // 所以放在 `if (!all.length) return;` 之前 —— 否则一个只有战斗结束特质的阵容会把它整段跳过。
  installBattleFin(battle);
  if (!all.length) return;

  const grants = [];
  for (const it of all.slice()) {
    if (it.key !== 'ADD_BOND') continue;
    const g2 = S.garrisonRecord(it.bbStr.give_garrison_id);
    if (!g2 || g2.eventType !== 'IN_BATTLE') continue;
    for (const t of grantTargets(battle, it)) {
      const got = add(t, g2, it);
      if (got) grants.push(got);
    }
  }

  const by = new Map();
  for (const it of all) {
    let arr = by.get(it.key);
    if (!arr) { arr = []; by.set(it.key, arr); }
    arr.push(it);
  }
  for (const [key, list] of by) {
    const inst = INSTALLERS[key];
    // `all` = every instance of this battle: act3autochess_gar_effect_bondstackmax（薇薇安娜 315）要抬**别人**的上限
    if (inst) inst(battle, list, all);
  }
  installHitMods(battle, by);
  installReaders(battle, by);

  if (grants.length) {
    battle.on('battleStart', () => {
      for (const it of grants) S.fxOn(battle, 'garrisonGrant', it.unit, `gar:${it.grantedBy.gid}`, it.gid, { from: it.grantedBy.unit.id });
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// SERVER_BATTLE_FIN 特质（战斗收尾那一刻）

/**
 * SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR —— 夜莺 garrison_318：「<战斗结束时>每有一名存活的我方干员，使自身已激活的
 * 盟约层数 +bb.count（记录 bb.max_count 是该特质的每场上限）」。
 *
 * 数据口径（data/garrisons.json 的 garrison_318_a/b，照记录读，不写死）：
 *   bbStr.bond = 'SELF' → 「自身已激活的盟约」= 持有者玩家**当前已激活的全部盟约**（不是某一条，也不是记录里的清单）；
 *   bb.count = 1（精锐 2）→ 每名存活的我方干员给每条盟约的层数；
 *   bb.max_count = 9（精锐 18）→ 每条盟约这一步最多加这么多层；
 *   bbStr.conditionkey = 'character_target_inboard' → 持有者必须还在场上（被击倒 / 已退场就不触发）。
 *
 * 为什么在战斗侧：这个数（存活干员数）只在战斗里有意义 —— 备战侧恒等于「全活」，等于没有条件。所以挂 `battleEnd`，
 * 和 阿戈尔 的 devour 层数一样通过 `addLayers` 写进玩家的 live 层数（match 在战斗后接着读）。
 * meta.js 里同名 key 的处理器只作声明（见那里的注释），不会重复加层。
 */
function installBattleFin(battle) {
  const KEY = 'SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR';
  const holders = [];
  for (const u of battle.allyUnits) {
    if (!S.isOp(u)) continue;
    for (const gid of garrisonIdsOf(u)) {
      const g = S.garrisonRecord(gid);
      if (!g || g.eventType !== 'SERVER_BATTLE_FIN' || g.effectKey !== KEY) continue;
      holders.push({ unit: u, g });
    }
  }
  if (!holders.length) return;
  battle.on('battleEnd', () => {
    for (const { unit, g } of holders) {
      if (!S.onField(unit)) continue; // conditionkey character_target_inboard
      const bb = g.bb || {}, bs = g.bbStr || {};
      const per = Math.max(0, Math.floor(S.num(bb.count, 0)));
      const cap = S.num(bb.max_count, Infinity);
      if (!(per > 0)) continue;
      const alive = battle.allyUnits.filter((x) => x.kind === 'op' && x.ownerId === unit.ownerId && S.onField(x)).length;
      const n = Math.min(alive * per, cap);
      if (!(n > 0)) continue;
      // bbStr.bond = 'SELF' ⇒ 自身已激活的盟约（将来若记录写具体清单就按清单，且只取已激活的）
      const listed = bs.bond && bs.bond !== 'SELF' ? ids(bs.bond) : null;
      const bonds = S.activeBondIds(battle, unit.ownerId).filter((b) => !listed || listed.includes(b));
      for (const b of bonds) battle.addLayers(unit.ownerId, b, n, 'garrison', { source: unit });
    }
  }, { once: true });
}

// ---------------------------------------------------------------------------------------------------------------------
// ADD_BOND targets (before deployment: home tiles)

function opsOf(battle, pid) {
  const out = [];
  for (const u of battle.allyUnits) if (S.isOp(u) && u.ownerId === pid && !u.removed) out.push(u);
  return out;
}
function opAtHome(battle, pid, r, c) {
  for (const u of battle.allyUnits) if (S.isOp(u) && u.ownerId === pid && !u.removed && u.homeR === r && u.homeC === c) return u;
  return null;
}

function grantTargets(battle, it) {
  const u = it.unit;
  const desc = it.g.desc || '';
  const need = it.bbStr.check_bond_id || null;
  const ok = (t) => !!t && (!need || S.isMember(battle, t, need));
  const front = () => { const [fr, fc] = frontOf(u.homeR, u.homeC, u.dir); return opAtHome(battle, u.ownerId, fr, fc); };
  if (desc.includes('所有')) return opsOf(battle, u.ownerId).filter(ok);
  if (desc.includes('同一行最右边')) {
    let best = null;
    for (const t of opsOf(battle, u.ownerId)) {
      if (t.homeR !== u.homeR) continue;
      // a board position ("最右边" of the player's own board: the mirrored Final Assault right side counts from the left)
      const col = (x) => (x.player && x.player.mirror ? -x.homeC : x.homeC);
      if (!best || col(t) > col(best)) best = t;
    }
    return ok(best) ? [best] : [];
  }
  const out = [];
  if (desc.includes('自身和身前') && ok(u)) out.push(u);
  const f = front();
  if (ok(f)) out.push(f);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// layer gains

function targetBonds(battle, it) {
  const u = it.unit;
  switch (it.bbStr.bond_type) {
    case 'bond_self': return S.unitBonds(u).filter((b) => S.bondActive(battle, u.ownerId, b));
    case 'bond_actived_maxstack': { const b = S.topActiveBond(battle, u.ownerId); return b ? [b] : EMPTY; }
    default: return ids(it.bbStr.bond_id);
  }
}

function amountOf(battle, it) {
  const bb = it.bb;
  switch (it.bbStr.bond_add_type) {
    case 'by_charcount_samerow': return S.rowMates(battle, it.unit).length * S.num(bb.bond_add_count_multi, S.num(bb.bond_add_count, 1));
    case 'by_charlevel': return S.tierOf(it.unit) * S.num(bb.bond_add_count, 1);
    default: return S.num(bb.bond_add_count, 0);
  }
}

function conditionMet(battle, it) {
  const ck = it.bbStr.conditionkey;
  const need = S.num(it.bb.check_count, 0);
  if (ck === 'character_same_row') return S.rowMates(battle, it.unit).length >= need;
  if (ck === 'character_same_col') {
    let n = 0;
    for (const a of battle.allyUnits) if (S.isOp(a) && a.ownerId === it.unit.ownerId && S.onField(a) && a.tileC === it.unit.tileC) n++;
    return n >= need;
  }
  return true;
}

/** Fire a layer-gain garrison instance. Returns the layers added. */
export function fireGain(battle, it) {
  if (!conditionMet(battle, it)) return 0;
  const bonds = targetBonds(battle, it);
  if (!bonds.length) return 0;
  let n = amountOf(battle, it);
  // bond_actived_maxstack (塑心 garrison_90 "当前已激活且层数最多的盟约层数+1（每场作战至多10层）"): the cap is the instance's
  // own over the battle, whichever bond is the highest at each gain — per (instance, bond) a change of the highest bond
  // granted a fresh 10 (PR #178 review). The base amount counts toward it (魔王's extra does not, as in gainLayers).
  const whole = it.bbStr.bond_type === 'bond_actived_maxstack' && Number.isFinite(it.cap);
  if (whole) {
    n = Math.min(Math.floor(n), Math.max(0, Math.floor(it.cap) - (it.wholeUsed ?? 0)));
    if (!(n > 0)) return 0;
  }
  const added = S.gainLayers(battle, {
    playerId: it.unit.ownerId, bonds, n, requireActive: true, source: it.unit, reason: 'garrison',
    cap: whole ? Infinity : it.cap, capKey: whole ? null : it.capKey,
  });
  if (whole && added > 0) it.wholeUsed = (it.wholeUsed ?? 0) + n;
  if (added > 0) S.fxOn(battle, 'garrison', it.unit, `gar:${it.gid}`, it.key, { n: added });
  return added;
}

const byUnit = (list) => {
  const m = new Map();
  for (const it of list) {
    let a = m.get(it.unit);
    if (!a) { a = []; m.set(it.unit, a); }
    a.push(it);
  }
  return m;
};

function isFrontOf(holder, u) {
  if (!u || u === holder || u.ownerId !== holder.ownerId || !S.onField(u)) return false;
  const [fr, fc] = frontOf(holder.tileR, holder.tileC, holder.dir);
  return u.tileR === fr && u.tileC === fc;
}
/**
 * 魔王: the gain's source (an operator of the holder's player) stands in front of it. `tile` = the engine's layerGain
 * ctx.tile: where the source stands, or where it was knocked out this very instant (幽灵鲨 "被击倒时" gains fire on death).
 */
function sourceInFront(holder, u, tile) {
  if (!u || u === holder || u.ownerId !== holder.ownerId || !S.isOp(u) || !Array.isArray(tile)) return false;
  const [fr, fc] = frontOf(holder.tileR, holder.tileC, holder.dir);
  return tile[0] === fr && tile[1] === fc;
}
/**
 * `bond_allinrange` + `bond_range_id`（佩佩 garrison_378「使**身后一格**干员已激活的盟约层数+N」）：
 * 把这份加层发给站在 `bond_range_id` 格子上的**其他**干员，每人按**他自己**已激活的盟约加。
 *
 * 为什么单独一条：`fireGain` 走 `targetBonds` → `gainLayers({ playerId: it.unit.ownerId })`，它只改
 * **持有者自己**的层数。而 garrison_378 的接收者是身后那一格的人 —— 语义上是「两个人各自的盟约都加」。
 * 所以佩佩身上有 357（bond_self，自身）与 378（bond_allinrange，身后）两条特质：357 管她自己，378 管身后。
 *
 * 逐字移植自 v0.4.0 `garrisons/regulation.js grantBondRange`：
 *   · 格表 `b-4` = 部署朝向上的 `[0, -1]`（`absoluteRangeKeys` 按朝向旋转 ⇒ 永远是「身后一格」）；
 *   · desc 里出现「自身」时持有者也算一个接收者（精锐 garrison_378_b 的文案是「自身及身后一格」，
 *     普通 garrison_378_a 只有「身后一格」—— 两条记录自己的文案就是判据，不写死）；
 *   · 每名接收者按 `unitBonds(t)` 过滤 `bondActive`，再加 `bb.bond_add_count` 层，共用 `it.cap` / `it.capKey`
 *     （「每回合至多叠加9层」= 每条实例每场 9 层，与 357 同一口径）。
 *
 * @param {any} battle @param {any} it the garrison instance of the holder
 * @returns {number} layers added across recipients
 */
function grantBondRange(battle, it) {
  const u = it.unit;
  if (!S.onField(u) || !Number.isInteger(u.tileR) || !Number.isInteger(u.tileC)) return 0;
  const rid = it.bbStr.bond_range_id || 'b-4';
  const grid = GARRISON_RANGE_GRIDS[rid] || GARRISON_RANGE_GRIDS['b-4'];
  const keys = new Set(absoluteRangeKeys(grid, u.tileR, u.tileC, u.dir));
  const desc = it.g && it.g.desc ? it.g.desc : '';
  const targets = [];
  if (desc.includes('自身')) targets.push(u);
  for (const t of battle.allyUnits) {
    if (!S.isOp(t) || t.ownerId !== u.ownerId || !S.onField(t) || t === u) continue;
    if (keys.has(t.tileR * COLS + t.tileC)) targets.push(t);
  }
  const amt = Math.max(0, Math.floor(S.num(it.bb.bond_add_count, 0)));
  if (!(amt > 0)) return 0;
  let total = 0;
  for (const t of targets) {
    const bonds = S.unitBonds(t).filter((b) => S.bondActive(battle, t.ownerId, b));
    if (!bonds.length) continue;
    total += S.gainLayers(battle, {
      playerId: t.ownerId, bonds, n: amt, requireActive: true,
      source: u, reason: 'garrison', cap: it.cap, capKey: it.capKey,
    });
  }
  return total;
}

function ammoScope(it, u) {
  const h = it.unit;
  switch (it.bbStr.range_id) {
    case '1-1': return S.onField(h) && isFrontOf(h, u);
    case 'x-5': return u === h || (S.onField(h) && S.onField(u) && u.ownerId === h.ownerId && S.isOp(u) && Math.abs(u.tileR - h.tileR) + Math.abs(u.tileC - h.tileC) === 1);
    default: return u === h;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// act3 配对特质：整备区（reserve）与再部署时间
//
// 官方 act3 的这批记录有两条通道，本引擎此前两条都没实现：
//
//   ① **配对触发**：'garrison_trigger_buff' 形状的记录（170 / 223）的 bbStr 带
//      'garrison_trigger_buff_garrison_key' = 被触发的那条，'garrison_trigger_buff_key' = 它的 effectKey。
//      「被击倒时…，并使…」= 先跑自己的效果，再跑配对那条。配对那条**不在 install 时生效**，只在这一刻生效。
//   ② **独立被动**：远牙 garrison_368 不挂在任何触发上，装上去就持续生效。

/**
 * 玩家整备区的条目数组（备战侧随 PlayerBattleInput 送进来的 'players[].reserve'，**左→右**）。
 * 与 bonds/core.js 'kazReserveReplacement' 读的是同一份；'bench' / 'handReserve' 是同形状的别名。
 * 没有整备区 ⇒ null（与空数组区分：空数组是真的没人可召）。
 */
function reserveList(battle, pid) {
  const ps = S.player(battle, pid);
  const input = ps && ps.input && typeof ps.input === 'object' ? ps.input : null;
  if (!input) return null;
  for (const k of ['reserve', 'bench', 'handReserve']) if (Array.isArray(input[k])) return input[k];
  return null;
}

/**
 * 一条整备区条目自带的盟约。读**这一场自己的**数据源（'battle.data.getChess'），不读进程级 data：
 * 一场跑自己的内容集的房间（或只塞了几条记录的测试）必须按它自己的表解释。
 * 只看记录自身的 'bonds' 字段 —— 装备 / 变形同构体给出的盟约在整备区没有实例，也就没有那层合并。
 */
function reserveEntryBonds(battle, e) {
  const ds = battle.data;
  if (!ds || typeof ds.getChess !== 'function') return EMPTY;
  const chessId = typeof e.chessId === 'string' ? e.chessId : (typeof e.id === 'string' ? e.id : null);
  if (!chessId) return EMPTY;
  let rec = null;
  try { rec = ds.getChess(chessId, null); } catch { return EMPTY; }
  return rec && Array.isArray(rec.bonds) ? rec.bonds : EMPTY;
}

/**
 * 从整备区里按盟约挑一名，**最右侧优先**（官方两处都写「优先选择最右侧」）：
 * 'garrison_224' 的 'switch_bond_id' 是一个盟约，'garrison_358' 是两个（卡西米尔 / 突袭）。
 * 'bondIds' 为空 ⇒ 不按盟约筛（理论上没有这种记录，留作兜底）。
 * @returns {{ entry: any, index: number } | null}
 */
function pickReserve(battle, pid, bondIds) {
  const raw = reserveList(battle, pid);
  if (!raw || !raw.length) return null;
  const want = ids(bondIds);
  for (let i = raw.length - 1; i >= 0; i--) {
    const e = raw[i];
    if (!e || typeof e !== 'object') continue;
    const own = reserveEntryBonds(battle, e);
    if (!own.length) continue;
    if (want.length && !own.some((b) => want.includes(b))) continue;
    return { entry: e, index: i };
  }
  return null;
}

/**
 * 召唤整备区里的一名干员上场。走引擎自己的 'battle.spawnFromReserve'（与【消解空间】、【卡西米尔】6 人档
 * 同一条通道）：落点由引擎按确定性顺序挑第一格能站的地方（被击倒的那位倒下时正压着自己的格子）。
 * **召过就从整备区划掉** —— 否则同一份条目会被召出第二个同 uid 的单位。
 * @returns {any|null} 上场的那名干员
 */
function summonReserve(battle, it, bondIds) {
  const u = it && it.unit;
  if (!u) return null;
  if (typeof battle.spawnFromReserve !== 'function') return null;
  const picked = pickReserve(battle, u.ownerId, bondIds);
  if (!picked) return null;
  const ps = S.player(battle, u.ownerId);
  const ally = battle.spawnFromReserve(ps ?? u.ownerId, picked.entry, null, null, {});
  if (!ally) return null;
  const raw = reserveList(battle, u.ownerId);
  if (raw && raw[picked.index] === picked.entry) raw.splice(picked.index, 1);
  return ally;
}

/**
 * 「整备区干员的当前再部署时间 -30% / -60%」（历阵锐枪芬 garrison_171）与
 * 「攻击范围内及整备区干员的再部署时间 -3 秒 / -6 秒」（远牙 garrison_368）的接收者。
 *
 * 数据口径（照记录读，两条记录共用一套键）：
 *   bb.use_to_hand        = 1 → 算「整备区干员」
 *   bb.use_to_attackrange = 1 → 算「攻击范围内」的干员（368 才有，171 是 0）
 *   bb.is_ratio           = 1 → 'remaining_respawn_time' 是**倍率**（171：0.7 / 0.4 = -30% / -60%）
 *                         = 0 → 是**秒数**（368：3 / 6）
 *
 * **「整备区」在本引擎里怎么读 [ASSUMED]**：这一场里没有「卡在整备区的单位」—— 整备区条目只是
 * 'players[].reserve' 里的数据，没有实例、没有再部署计时器。全树唯一「有再部署时间」且不在场上的人，
 * 就是被打倒、正等着再部署的那些。所以 'use_to_hand' 按「本方当前不在场上（倒地等再部署）的干员」实现。
 * 这是引擎能给「当前再部署时间」找到的唯一指称。
 */
function respawnCutTargets(battle, it) {
  const u = it.unit;
  if (!u) return EMPTY;
  const bb = it.bb || {};
  const hand = S.num(bb.use_to_hand, 0) > 0;
  const rng = S.num(bb.use_to_attackrange, 0) > 0;
  if (!hand && !rng) return EMPTY;
  const out = [];
  for (const t of battle.allyUnits) {
    if (!S.isOp(t) || t.ownerId !== u.ownerId || t.removed) continue;
    // 「整备区」= **打过一场、现在不在场上**（倒地等再部署）的那些。必须排除 `deploySeq === 0`：
    // install 跑在双方上台之前，那时所有人都还没部署，只判 `!onField` 会把整支队伍当整备区全部砍一遍。
    if (hand && t.deploySeq > 0 && !t.alive) { out.push(t); continue; }
    if (rng && S.onField(u) && S.onField(t) && S.inRange(u, t)) out.push(t);
  }
  return out;
}

/**
 * 给 'targets' 里的干员砍再部署时间。
 *
 * 倍率（'is_ratio: 1'）：写进 'persist.redeployMul' **和**一份 passiveBuff。前者是引擎在
 * lifecycle / _deploy 里算 'respawnAt = deathAt + base.respawnTime × persist.redeployMul × s.redeployMul' 的乘数，
 * 跨死亡保留；后者负责「现在还躺着的那位」下一次算计时也带上（'s.redeployMul' 由 buff 现算）。
 * buff 的 key 带 gid，所以同一条特质重复触发是**覆盖**不是叠乘。
 *
 * 秒数（'is_ratio: 0'）[ASSUMED]：这个引擎的再部署时间是「基准 × 倍率」，没有「秒」这个量。所以要落到两处 ——
 *   · 正在跑的那条计时器直接减 'v' 秒（「当前再部署时间 -N 秒」的字面意思）；
 *   · 之后再倒地的那位，按 '1 - v / base.respawnTime' 折算成倍率（限幅 0..1；基准短于 v 时就是 0 秒）。
 *   折算用**那名干员自己的**基准，所以 3 秒对 15 秒基准是 -20%，对 8 秒基准是 -37.5%，各自正确。
 * @returns {number} 受影响的干员数
 */
/**
 * 把一名**当前不在场上**的干员那条再部署计时器按最新的倍率重算一遍
 * （引擎的公式：`deathAt + base.respawnTime × persist.redeployMul × s.redeployMul`，battle/deploy.js 与
 * lifecycle.js 用同一份）。只收紧不收松：`min`，所以别的、更狠的削减仍然说了算，重复调用也幂等。
 * 在场上 / 没有计时器的干员什么都不做 —— 他们的下一次倒地会自己读到新的 persist.redeployMul。
 */
function clampRespawnAt(battle, t) {
  if (!t || t.alive || !Number.isFinite(t.respawnAt)) return;
  const base = S.num(t.base && t.base.respawnTime, 0);
  if (!(base > 0)) return;
  const from = Number.isFinite(t.deathAt) ? t.deathAt : battle.time;
  const room = base * t.persist.redeployMul * S.num(t.s && t.s.redeployMul, 1);
  t.respawnAt = Math.min(t.respawnAt, from + Math.max(0, room));
}

function applyRespawnCut(battle, it, targets) {
  const bb = it.bb || {};
  const v = S.num(bb.remaining_respawn_time, 0);
  if (!(v > 0)) return 0;
  const ratio = S.num(bb.is_ratio, 0) > 0;
  const key = 'gar:' + it.gid + ':respawn';
  let n = 0;
  for (const t of targets) {
    if (!t || t.removed) continue;
    if (ratio) {
      const mul = Math.max(0, Math.min(1, v));
      // `Math.min` 而不是 `*=`：这条通道会被重复调用（368 的常驻光环在每次 deploy / death 都重算一次），
      // 而「再部署时间 -30%」是一个**状态**不是每帧叠加的 debuff —— 乘两次就变成 -51%。取更小的那个，
      // 既幂等，也仍然让两个不同的来源各砍一次（谁更狠谁说了算）。
      // 只写 `persist.redeployMul`，**不**再挂一份 passiveBuff：引擎的公式是
      // `base × persist.redeployMul × s.redeployMul`（battle/deploy.js 与 lifecycle.js），两处都写就是乘两遍
      // （实测 -30% 变成 -51%）。persist 跨死亡保留，正是「下一次倒地的再部署时间」要的那一份。
      t.persist.redeployMul = Math.min(t.persist.redeployMul, mul);
      clampRespawnAt(battle, t);
    } else {
      // 秒数也折成「倍率 + 把**当前那条**计时器夹到该倍率」，而不是直接 `respawnAt -= v`：
      // 这条通道会被重复调用（368 的光环在每次 deploy / death 都重算），直接减就会同一份 -3 秒吃两遍
      // （实测：先按 0.85 倍算出 17 s，死亡钩子再减 3 s 变 14 s = -30%，而文案只有 -15%）。
      // 夹 `min` 是幂等的，同时仍然让别处更狠的削减说了算。
      const base = S.num(t.base && t.base.respawnTime, 0);
      if (base > 0) {
        t.persist.redeployMul = Math.min(t.persist.redeployMul, Math.max(0, 1 - v / base));
        clampRespawnAt(battle, t);
      }
    }
    n++;
  }
  return n;
}

/**
 * 配对通道：'garrison_trigger_buff_key' → 效果。**只在触发那一刻跑一次**，不在 install 时跑。
 */
const TRIGGERED = {
  /** 历阵锐枪芬 garrison_171：「整备区干员的当前再部署时间 -30% / -60%」 */
  act3autochess_gar_effect_minus_respawn(battle, it) {
    applyRespawnCut(battle, it, respawnCutTargets(battle, it));
  },
  /** 历阵锐枪芬 garrison_224：「召唤整备区的一名【卡西米尔】干员（优先选择最右侧）上场」 */
  'act3autochess_gar_effect_switchcharinhand[trigger]'(battle, it) {
    summonReserve(battle, it, it.bbStr.switch_bond_id);
  },
};

/**
 * 配对通道的执行器：`garrison_trigger_buff` 形状的记录（170 / 223）在**自己触发的那一刻**，把配对那条
 * （`garrison_trigger_buff_garrison_key` 指的 171 / 224）也跑一次。
 *
 * 为什么不在 install 时跑：配对那条的 desc 是「整备区干员的当前再部署时间 -30%」「召唤整备区的一名
 * 【卡西米尔】干员…上场」—— 都是**一次性的、被击倒那一刻**的事，装上去就生效没有意义；而 368（远牙）
 * 用的是同一个 effectKey 却是常驻被动，所以这两类不能靠 key 区分，只能靠「有没有被谁当成配对目标」。
 * @returns {boolean} 是否真的跑了一个配对效果
 */
function runPaired(battle, it) {
  const bs = it.bbStr || {};
  const key = bs.garrison_trigger_buff_key;
  const gid = bs.garrison_trigger_buff_garrison_key;
  if (!key) return false;
  const fn = TRIGGERED[key];
  if (!fn) return false;
  const rec = gid ? S.garrisonRecord(gid) : null;
  const sub = rec
    ? { ...it, g: rec, gid: rec.garrisonId, key: rec.effectKey, bb: rec.bb || {}, bbStr: rec.bbStr || {} }
    : it;
  fn(battle, sub);
  return true;
}

/** 这一场里被谁当成 `garrison_trigger_buff_garrison_key` 指过的 garrison id 集合（= 只在配对时生效的那些）。 */
function pairTargetIds(all) {
  const s = new Set();
  for (const it of all ?? []) {
    const g = it.bbStr && it.bbStr.garrison_trigger_buff_garrison_key;
    if (g) s.add(g);
  }
  return s;
}
const INSTALLERS = {
  act1autochess_gar_event_useskill(battle, list) {
    const m = byUnit(list);
    battle.on('skillStart', ({ unit }) => {
      const arr = m.get(unit);
      if (arr) for (const it of arr) fireGain(battle, it);
    });
  },

  act1autochess_gar_event_selfkillenemy(battle, list) {
    const m = byUnit(list);
    for (const it of list) it.allies = /我方干员/.test(it.g.desc || '');
    battle.on('kill', ({ killer, victim }) => {
      const arr = killer ? m.get(killer) : null;
      if (!arr || !victim) return;
      for (const it of arr) {
        if (!(victim.side === 'enemy' || (it.allies && victim.side === 'ally' && victim.kind === 'op'))) continue;
        it.cnt++;
        if (it.cnt % Math.max(1, S.num(it.bb.check_cnt, 1)) === 0) fireGain(battle, it);
      }
    });
  },

  /**
   * custom_gar_allied_kills —— 协议源石自制干员「克莱门莎」的驻守特质（workshop/clemnt-addition）。
   *
   * 效果（照记录自己的 desc）：克莱门莎**在场时**，所有友方单位的击杀**合并计数**；每累计 `bb.check_cnt` 个，
   * 把她**已激活**的 `bbStr.bond_id`（逗号分隔；egirShip,swiftShip,indomShip = 阿戈尔/迅捷/不屈）
   * 各 +`bb.bond_add_count` 层。不授予其他干员、不加别人的盟约、联防不生效。
   *
   * **加层那半边不用在这里写**：`fireGain` 已经完整支持这条记录的形状 ——
   * `bond_type: 'bond_by_id'` 走 `targetBonds` 的 default 分支、`bond_add_type: 'by_count'` 走 `amountOf` 的 default、
   * `conditionMet` 无 `conditionkey` 即恒真，而 `gainLayers({ playerId: it.unit.ownerId, requireActive: true })`
   * 天然只碰**她自己的、且已激活的**盟约（「不增加其他干员所属盟约的层数」由此结构性成立）。所以这里只需要**数**。
   *
   * 为什么得自己写：官方构建里这个 effectKey **没有实现** —— 本地引擎的 25 个驻守 handler 全是 `SERVER_*`，
   * 而 IN_BATTLE 的派发是按 `it.key`（= effectKey）查这张表，没有 `custom_*` 兜底。包自己的 PROVENANCE
   * 把这条如实标成「已知限制：若引擎未实现该 effect 则特质不生效」，这个函数就是那个「实现」。
   */
  custom_gar_allied_kills(battle, list) {
    battle.on('kill', ({ killer, victim }) => {
      if (!victim || victim.side !== 'enemy') return;                 // 只数对敌击杀，不是我方阵亡
      for (const it of list) {
        if (!killer || killer.ownerId !== it.unit.ownerId) continue;  // 「所有友方单位」= 同一玩家名下的单位（召唤物也算）
        if (!S.onField(it.unit)) continue;                            // 「克莱门莎在场时」—— 她不在场就不计
        it.cnt++;
        if (it.cnt % Math.max(1, S.num(it.bb.check_cnt, 1)) === 0) fireGain(battle, it);
      }
    });
  },

  /**
   * act3autochess_gar_effect_addsp_inrange —— 【伊比利亚】艾丽妮 garrison_330：「<战斗中>周围12格每有一名敌人被击倒，
   * 自身回复 bb.sp 点技力」（精锐 6）。
   *
   * 数据口径（照记录读）：`bb.sp` = 每次回复的技力；`bbStr.range_id = '0-1'`、`bb.use_attack_range = 0` ⇒ 不用干员的
   * 攻击范围，用**自身周围 12 格**：按「曼哈顿距离 ≤ 2、不含自身」实现（|dr|+|dc| = 1 有 4 格、= 2 有 8 格，合计正好 12 ——
   * 这是对「12格」唯一能对上数的读法；切比雪夫半径 2 是 24 格、半径 3 是 48 格）。[ASSUMED]
   * 只数**敌人**被击倒；持有者必须还在场上；技力走 `u.skill.gainSp`（与其它「回复技力」特质同一条通道）。
   * 取代了旧的 custom_iberia_sp_on_kill（自造 key 已无数据引用，已删）。
   */
  act3autochess_gar_effect_addsp_inrange(battle, list) {
    battle.on('kill', ({ victim }) => {
      if (!victim || victim.side !== 'enemy') return;
      for (const it of list) {
        const u = it.unit;
        if (!S.onField(u) || !u.skill) continue;
        const d = Math.abs(victim.tileR - u.tileR) + Math.abs(victim.tileC - u.tileC);
        if (d === 0 || d > RADIUS_12) continue;
        const sp = S.num(it.bb.sp, 0);
        if (!(sp > 0)) continue;
        u.skill.gainSp(sp, 'talent');
      }
    });
  },
  act1autochess_gar_event_selfdead(battle, list) {
    const m = byUnit(list);
    battle.on('death', ({ unit, reason }) => {
      if (reason !== 'killed') return;
      const arr = m.get(unit);
      if (arr) for (const it of arr) {
        fireGain(battle, it);
        // 配对通道：170 / 223 的 bbStr 带 garrison_trigger_buff_* 时，被击倒这一刻把配对那条也跑一次
        // （171 再部署时间 / 224 召唤整备区）。没有配对键的记录（含替身那几条）在这里是 no-op。
        runPaired(battle, it);
      }
    });
    const swaps = list.filter((it) => /替身/.test(it.g.desc || ''));
    if (!swaps.length) return;
    for (const it of swaps) it.doll = false;
    battle.on('tick', () => {
      for (let i = 0; i < swaps.length; i++) {
        const it = swaps[i];
        const u = it.unit;
        const doll = !!(u.trait && u.trait.doll);
        if (doll === it.doll) continue;
        it.doll = doll;
        if (u.alive && u.deployed) fireGain(battle, it);
      }
    });
  },

  act1autochess_gar_event_consume_ammo(battle, list) {
    battle.on('ammoUsed', ({ unit }) => {
      if (!unit) return;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        if (!ammoScope(it, unit)) continue;
        it.cnt++;
        if (it.cnt % Math.max(1, S.num(it.bb.consume_count, 1)) === 0) fireGain(battle, it);
      }
    });
  },

  act1autochess_gar_event_enemy_abflag_inrange(battle, list) {
    const watched = new Set(list.map((it) => AB_FLAG_STATUS[S.num(it.bb.check_ab_flag, 16)] ?? 'freeze'));
    // "进入冻结时": only a new entry (engine ctx.entered — a refresh of a running freeze is not one)
    battle.on('statusApplied', ({ target, status, entered }) => {
      if (!target || !watched.has(status) || !entered || target.side !== 'enemy') return;
      for (const it of list) {
        if (status !== (AB_FLAG_STATUS[S.num(it.bb.check_ab_flag, 16)] ?? 'freeze')) continue;
        if (!S.onField(it.unit) || !S.inRange(it.unit, target)) continue;
        if (battle.rng() < S.num(it.bb.prob, 1)) fireGain(battle, it);
      }
    });
  },

  act2autochess_gar_event_onstart(battle, list) {
    const m = byUnit(list);
    battle.on('deploy', ({ unit }) => {
      const arr = m.get(unit);
      if (arr) for (const it of arr) fireGain(battle, it);
    });
    // Player-confirmed: 远牙's granted trait also gains on each body / substitute switch (DESIGN §28.5).
    // Restrict this extra trigger to that trait; use its existing amounts, active-bond checks and battle cap.
    const farTooth = byUnit(list.filter((it) => it.gid === 'garrison_108_a' || it.gid === 'garrison_108_b'));
    if (farTooth.size) battle.on('dollSwap', ({ unit }) => {
      const arr = farTooth.get(unit);
      if (arr) for (const it of arr) fireGain(battle, it);
    });
  },

  /**
   * 佩佩 garrison_357 / garrison_378（业主 2026-11-19「佩佩只能叠自己的层身后的没起效」）。
   *
   * 两条记录的区别只在 `bond_type` 与文案，而本树此前对两者都只调 `fireGain` —— 那是**持有者自己**的加层，
   * 于是 378「使身后一格干员…」这句话从来没生效过。
   *   · `bond_self`（357）  → 自身已激活的盟约（fireGain，原样）
   *   · `bond_allinrange`（378）→ 站在 `bond_range_id`（b-4 = 身后一格）的干员，各按**他自己的**盟约加层
   * 这条分支与 v0.4.0 `garrisons/battle.js` 的同一处逐字对齐（那里的注释也点明：「The 身后 recipient is
   * bond_allinrange (garrison_237), not a second target invented for bond_self」）。
   *
   * 范围口径：记录带 `range_id`（357/378 都是 x-4 = 周围八格）时按**格表**判「进入沉睡/晕眩的人」在不在其中；
   * 没有 `range_id` 的（garrison_125）仍是原来的「攻击范围内」（S.inRange）。此前本树对两条都只走
   * S.inRange，而佩佩是近战 (1-1) —— 于是「周围八格」这四个字完全没被读到。
   */
  act2autochess_gar_event_allyenemy_sleepstun_inrange(battle, list) {
    battle.on('statusApplied', ({ target, status, entered }) => { // "进入沉睡/晕眩时": new entries only (ctx.entered)
      if (!target || (status !== 'sleep' && status !== 'stun') || !entered) return;
      if (!(target.side === 'enemy' || (target.side === 'ally' && target.kind === 'op'))) return;
      for (const it of list) {
        if (!S.onField(it.unit)) continue;
        const rid = it.bbStr.range_id;
        if (rid) {
          const grid = GARRISON_RANGE_GRIDS[rid];
          if (!grid) continue;
          const keys = new Set(absoluteRangeKeys(grid, it.unit.tileR, it.unit.tileC, it.unit.dir));
          if (!S.onKeys(target, keys)) continue;
        } else if (!S.inRange(it.unit, target)) continue;
        if (it.bbStr.bond_type === 'bond_allinrange') grantBondRange(battle, it);
        else fireGain(battle, it);
      }
    });
  },

  act1autochess_gar_event_addition_cnt(battle, list) {
    battle.on('layerGain', (ctx) => {
      if (ctx.reason !== 'garrison' || !ctx.source) return;
      for (const it of list) {
        const h = it.unit;
        if (h.ownerId !== ctx.playerId || !S.onField(h)) continue;
        if (it.bbStr.range_id && it.bbStr.range_id !== '1-1') continue;
        if (sourceInFront(h, ctx.source, ctx.tile)) ctx.n += S.num(it.bb.extra_cnt, 0);
      }
    });
  },

  /**
   * act3autochess_gar_event_battlestart —— 烈夏 garrison_301：「<战斗开始时>使已激活的【乌萨斯】临时层数+4 / +8」。
   * 官方记录带 `bond_add_as_tmp: 1`：加的是**临时层数**（不进永久层数），所以走 bonds/ursus.js 的 addTempLayers
   * —— 它自己挡「盟约未激活」，加完立刻重算①②。没有这个开关的 battlestart 记录退回常规 fireGain。
   */
  act3autochess_gar_event_battlestart(battle, list) {
    battle.on('battleStart', () => {
      for (const it of list) {
        if (S.num(it.bb.bond_add_as_tmp, 0) > 0) Ursus.addTempLayers(battle, it.unit.ownerId, amountOf(battle, it), { source: it.unit });
        else fireGain(battle, it);
      }
    }, { once: true });
  },

  /**
   * act1autochess_gar_event_enemykilled_inrange —— 冻河 garrison_308 / 黑键 garrison_313：
   * 「<战斗中>攻击范围内每有一名敌人被击倒使已激活的【乌萨斯】【迅捷】(【莱塔尼亚】【精准】)层数+1 / +2」。
   * 「攻击范围内」= **特质持有者自己的攻击范围**（`S.inRange`：网格 rangeKeySet，含朝向旋转）—— 记录里
   * `bond_use_char_range`（313）与 `at_root`（308）都按这一条读 [ASSUMED: 两份 bb 没有别的距离信息]。
   * 计数按 bb.kill_count（默认 1）：每杀够这么多才加一次；上限/目标盟约走既有的 fireGain
   * （bond_by_id + max_add_count_per_battle；313 的「每回合至多」按同一口径实现）。
   */
  act1autochess_gar_event_enemykilled_inrange(battle, list) {
    battle.on('kill', ({ victim }) => {
      if (!victim || victim.side !== 'enemy') return;
      for (const it of list) {
        const u = it.unit;
        if (!S.onField(u) || !S.inRange(u, victim)) continue;
        it.cnt++;
        if (it.cnt % Math.max(1, S.num(it.bb.kill_count, 1)) === 0) fireGain(battle, it);
      }
    });
  },

  /**
   * act3autochess_gar_effect_ursusexbondcnt —— 塔露拉 garrison_309：「【乌萨斯】盟约获得强化：击倒单位时叠加的临时层数
   * 提升至4层（精锐 6 层）；在场6名不同【乌萨斯】干员时提升至6层（精锐 8 层）」。
   * 记录给的是**加数**（ex_bond_cnt / ex_bond_cnt[power]），bonds/ursus.js 的 setTempStackBonus 把它加到②的份数上
   * （基础 2/4 + 2/2 = 4/6；精锐 + 4/4 = 6/8）。
   */
  act3autochess_gar_effect_ursusexbondcnt(battle, list) {
    for (const it of list) {
      Ursus.setTempStackBonus(battle, it.unit.ownerId, {
        base: S.num(it.bb.ex_bond_cnt, 0),
        power: S.num(it.bb['ex_bond_cnt[power]'], 0),
      });
    }
  },

  /**
   * act3autochess_gar_effect_bondstackmax —— 薇薇安娜 garrison_315：「<战斗中>场上其他与自身拥有相同盟约的干员在本回合
   * 战斗期的叠层上限+7 / +14」。
   * 本引擎里「本回合战斗期的叠层上限」就是特质加层实例的每场上限（fireGain 读 `it.cap`，来自
   * max_add_count_per_battle）。所以这里给**同一玩家的其他干员**、且与该持有者有共同盟约的实例把 cap 抬高 max_add
   * （记录 `filter_bond_by_self: 1` = 只算共同盟约，`use_global_range: 1` = 全图、不限距离）；不影响已经加过的层数，
   * 无上限（Infinity）的实例不动。
   * [ASSUMED] 官方只写「叠层上限」，本引擎里战斗期的层数上限即特质加层的 per-battle cap。
   */
  act3autochess_gar_effect_bondstackmax(battle, list, all) {
    for (const it of list) {
      const own = new Set(S.unitBonds(it.unit));
      const add = Math.max(0, Math.floor(S.num(it.bb.max_add, 0)));
      if (!(add > 0) || !own.size) continue;
      for (const other of all ?? []) {
        if (other === it || !other.unit || other.unit === it.unit) continue;
        if (other.unit.ownerId !== it.unit.ownerId) continue;
        if (!S.unitBonds(other.unit).some((b) => own.has(b))) continue;
        if (Number.isFinite(other.cap)) other.cap += add;
      }
    }
  },

  GAIN_BUFF(battle, list) {
    for (const it of list) {
      const mods = {};
      if (S.num(it.bb.atk, 0) > 0) mods.atkMul = S.num(it.bb.atk);
      if (S.num(it.bb.max_hp, 0) > 0) mods.hpMul = S.num(it.bb.max_hp);
      if (S.num(it.bb.def, 0) > 0) mods.defMul = S.num(it.bb.def);
      S.passiveBuff(battle, it.unit, `gar:${it.gid}`, mods);
    }
  },

  attr_common_global_buff(battle, list) {
    for (const it of list) {
      const mods = {};
      if (S.num(it.bb.sp_recovery_per_sec, 0)) mods.spRecoveryFlat = S.num(it.bb.sp_recovery_per_sec);
      Object.assign(mods, S.directMods({ atk: S.num(it.bb.atk, 0), hp: S.num(it.bb.max_hp, 0) }));
      if (S.num(it.bb.attack_speed, 0)) mods.aspd = S.num(it.bb.attack_speed);
      S.passiveBuff(battle, it.unit, `gar:${it.gid}`, mods);
    }
  },


  /**
   * act3autochess_gar_effect_minus_respawn —— 这条 key 有**两种**记录，靠「有没有被别人当成配对目标」分开：
   *   · 历阵锐枪芬 garrison_171（配对目标，由 170 的 `garrison_trigger_buff_garrison_key` 指过来）
   *     ⇒ 只在被击倒那一刻跑一次，见 `runPaired`；install 时什么都不做（否则整备区的再部署时间一开场就被砍）。
   *   · 远牙 garrison_368（没有任何人指向它）⇒ **常驻光环**：她自己「攻击范围内及整备区干员」的再部署时间 -3 / -6 秒。
   *     重算时机取「部署 / 阵亡 / 战斗开始」三处 —— 这三处正好是受影响的集合会变的时刻（干员上台、倒下、
   *     刚开局）。[ASSUMED: 官方没写重算时机；本引擎的再部署时间是「基准 × 倍率」，只需在计时器被写下之前
   *     把倍率放好，所以这三处足够。]
   */
  act3autochess_gar_effect_minus_respawn(battle, list, all) {
    const paired = pairTargetIds(all);
    const aura = list.filter((it) => !paired.has(it.gid));
    if (!aura.length) return;
    const tick = () => { for (const it of aura) applyRespawnCut(battle, it, respawnCutTargets(battle, it)); };
    tick();
    battle.on('deploy', tick);
    battle.on('death', tick);
  },

  /**
   * act3autochess_gar_event_enemy_epbreak_inrange —— 余 garrison_350 / 烛煌 garrison_351：
   * 「<战斗中>周围八格 / 攻击范围内每有一名敌人触发**元素损伤爆发**，使（自身已激活的盟约 / 已激活的【炎】【维多利亚】）
   * 层数 +1 / +2（每回合至多叠加 8 / 16 / 12 / 24 层）」。
   *
   * 触发点：引擎的 `elementBurst` 钩子（damage.js resolveBurst，敌人满 gauge 爆发的那一刻）。
   * 范围：记录带 `range_id`（350 的 `x-4` = 周围八格含自身）时按**格表**判；没有 `range_id` 的（351）按
   * 「特质持有者自己的攻击范围」（`S.inRange`，与 enemykilled_inrange 同一条读法）。
   * 目标与上限：`bond_type` = bond_self（自身已激活的盟约）/ bond_by_id（炎 / 维多利亚），`bond_add_count` =
   * 每次层数，`max_add_count_per_battle` = 每场上限 —— 全部交给既有的 `fireGain`（它读这三样）。
   * 计数按 `bb.garrison_prob_key`（350 有、351 没有；值 1 = 每次爆发都算）。
   */
  act3autochess_gar_event_enemy_epbreak_inrange(battle, list) {
    battle.on('elementBurst', ({ target }) => {
      if (!target || target.side !== 'enemy') return;
      for (const it of list) {
        const u = it.unit;
        if (!S.onField(u)) continue;
        const rid = it.bbStr.range_id;
        if (rid) {
          const grid = GARRISON_RANGE_GRIDS[rid];
          if (!grid) continue;
          const keys = new Set(absoluteRangeKeys(grid, u.tileR, u.tileC, u.dir));
          if (!S.onKeys(target, keys)) continue;
        } else if (!S.inRange(u, target)) continue;
        it.cnt++;
        if (it.cnt % Math.max(1, S.num(it.bb.garrison_prob_key, 1)) === 0) fireGain(battle, it);
      }
    });
  },

  /**
   * act3autochess_gar_effect_switchhand_triggergar —— 耀骑士临光 garrison_358：
   * 「<战斗中>**被击倒时**召唤整备区最右侧的【卡西米尔】【突袭】干员上场，并使**自身及被召唤干员**已激活的
   * 盟约层数 +6 / +12（每名干员每回合至多叠加 12 / 24 层）」。
   *
   * 三段，按文案顺序：
   *   ① 被击倒（`death`，reason 'killed'）—— 只有这时才触发；
   *   ② 召唤：走 `spawnReserve`（与卡西米尔 6 人档、【消解空间】同一条通道），候选按 `switch_bond_id`
   *     （卡西米尔 / 突袭，两者**任一**即可 —— 文案写的是「【卡西米尔】【突袭】干员」，一名干员同时满足更算）；
   *   ③ 加层：**自身和被召唤的那位各自**已激活的盟约 +N，各按各的上限（`max_add_count_per_battle`，
   *     per (实例, 盟约) 记在 `capKey` 上 —— 先给被召唤的那位用一份自己的 capKey，再给自身用本实例的）。
   */
  act3autochess_gar_effect_switchhand_triggergar(battle, list) {
    const m = byUnit(list);
    battle.on('death', ({ unit, reason }) => {
      if (reason !== 'killed') return;
      const arr = m.get(unit);
      if (!arr) return;
      for (const it of arr) {
        const ally = summonReserve(battle, it, it.bbStr.switch_bond_id);
        const n = Math.max(0, Math.floor(S.num(it.bb.bond_add_count, 0)));
        if (!(n > 0)) continue;
        const cap = Number.isFinite(it.cap) ? it.cap : Infinity;
        for (const t of [it.unit, ally]) {
          if (!t || t.removed) continue;
          const bonds = S.unitBonds(t).filter((b) => S.bondActive(battle, t.ownerId, b));
          if (!bonds.length) continue;
          S.gainLayers(battle, {
            playerId: t.ownerId, bonds, n, requireActive: true, source: t, reason: 'garrison',
            cap, capKey: t === it.unit ? it.capKey : 'gar:' + it.gid + ':' + t.id,
          });
        }
      }
    });
  },

  /**
   * act3autochess_gar_effect_ex_bond_cnt —— 阿米娅 garrison_416 给身前一格干员**发放**的 garrison_417：
   * 「通过卫戍能力或装备提升盟约层数时，每次提升的层数额外 +1 / +2（**不受叠层上限影响**）」。
   *
   * 这个 key 的记录不挂在任何干员的 `garrisonIds` 上（它由 ADD_BOND 的 `give_garrison_id` 发出去），所以
   * 只有收到它的那位干员身上才有实例。
   *
   * 为什么写成 `layerGain` 钩子而不是改 `fireGain`：`support.gainLayers` 先按 per-battle cap 把 k 夹好、
   * 记账 `used += k`，**然后**才调 `battle.addLayers` 触发本钩子。所以在钩子里加进 `ctx.n` 的那几层天然
   * 不进 `used` —— 「不受叠层上限影响」这句话由结构保证，不需要另写一份豁免（魔王 garrison_86 的
   * extra_cnt 走同一条通道，注释也是这么说的）。
   *
   * 「卫戍能力或装备」⇒ 只对 `reason` 为 `garrison` / `item` 的加层生效；盟约自身的换算（`band` /
   * `bond`）、策略与海克斯（`choice` / `hex`）不加，否则这句话的限定就没有了。
   * 来源必须是**这位持有者自己**（`ctx.source === it.unit`）：文案说的是「提升」，即这次加层的发起者。
   */
  act3autochess_gar_effect_ex_bond_cnt(battle, list) {
    const REASONS = new Set(['garrison', 'item']);
    battle.on('layerGain', (ctx) => {
      if (!REASONS.has(ctx.reason)) return;
      const src = ctx.source;
      if (!src) return;
      for (const it of list) {
        if (src !== it.unit) continue;
        ctx.n += S.num(it.bb.extra_cnt, 0);
      }
    });
  },
  // grants are resolved in install(); 风丸's rule lives in the prep economy
  ADD_BOND() {},
  NONE() {},
};

// ---------------------------------------------------------------------------------------------------------------------
// layer readers (每叠加N层)

const READERS = new Set([
  'act1autochess_gar_eff_attrByBond', 'act1autochess_gar_eff_respawnTimeByBond',
  'act2autochess_gar_eff_attrByBond_add_onstart', 'act2autochess_gar_eff_ab_damageScaleByBond',
]);

/** floor(Σ layers of the listed active bonds / divide_num). */
export function stepsOf(battle, it) {
  const div = Math.max(1, S.num(it.bb.divide_num, 1));
  let sum = 0;
  for (const b of it.bonds ?? (it.bonds = ids(it.bbStr.bond_id))) if (S.bondActive(battle, it.unit.ownerId, b)) sum += S.bondLayers(battle, it.unit.ownerId, b);
  return Math.floor(sum / div);
}

function attrMods(bb, k) {
  // "每叠加N层，本干员攻击力+X%": a 直接乘算 bonus like every other "+X%" of the 卫戍 systems (support directMods)
  const m = S.directMods({ atk: S.num(bb.atk, 0) * k, hp: S.num(bb.max_hp, 0) * k, def: S.num(bb.def, 0) * k });
  if (S.num(bb.attack_speed, 0)) m.aspd = S.num(bb.attack_speed) * k;
  if (S.num(bb.hp_recovery_per_sec, 0)) m.hpRegen = S.num(bb.hp_recovery_per_sec) * k;
  if (S.num(bb.sp_recovery_per_sec, 0)) m.spRecoveryFlat = S.num(bb.sp_recovery_per_sec) * k;
  return m;
}

function applyReader(battle, it) {
  const k = stepsOf(battle, it);
  if (k === it.k) return;
  it.k = k;
  const u = it.unit;
  const key = `gar:${it.gid}`;
  switch (it.key) {
    case 'act1autochess_gar_eff_attrByBond':
      if (k > 0) S.passiveBuff(battle, u, key, attrMods(it.bb, k));
      else battle.removeBuff(u, key);
      break;
    case 'act1autochess_gar_eff_respawnTimeByBond':
      // 耀骑士临光's 144: −1.5 % / −3 % per 3 卡西米尔 layers with no minimum in the blackboard (divide_num, respawn_time
      // only) — clamped at 0 like every other redeploy multiplier, so a knock-out timer can reach 0 s (GitHub #370;
      // until 0.2.1 a 0.05 floor kept it at 5 % of the base time from 192 layers, 96 for the elite)
      if (k > 0) S.passiveBuff(battle, u, key, { redeployMul: Math.max(0, 1 + S.num(it.bb.respawn_time, 0) * k) });
      else battle.removeBuff(u, key);
      break;
    case 'act2autochess_gar_eff_attrByBond_add_onstart': {
      const b = u.findBuff(key);
      if (b && b.timeLeft > 0) onstartBuff(battle, it, b.timeLeft);
      break;
    }
    default: break; // damageScale reads it.k in the hit hook
  }
}

function onstartBuff(battle, it, duration) {
  const k = Math.max(0, it.k);
  const key = `gar:${it.gid}`;
  if (!(k > 0) || !(duration > 0)) { battle.removeBuff(it.unit, key); return; }
  battle.addBuff(it.unit, { key, duration, refresh: 'replace', mods: { atkFlat: S.num(it.bb.atk, 0) * k, hpFlat: S.num(it.bb.max_hp, 0) * k } });
}

function installReaders(battle, by) {
  const list = [];
  for (const key of READERS) for (const it of by.get(key) ?? EMPTY) list.push(it);
  if (!list.length) return;
  const recompute = () => { for (const it of list) applyReader(battle, it); };
  recompute();
  let pending = false;
  battle.on('layerGain', () => {
    if (pending) return;
    pending = true;
    battle.after(0, () => { pending = false; recompute(); });
  });
  const onstart = by.get('act2autochess_gar_eff_attrByBond_add_onstart');
  if (onstart) {
    const m = byUnit(onstart);
    battle.on('deploy', ({ unit }) => {
      const arr = m.get(unit);
      if (!arr) return;
      for (const it of arr) { it.k = stepsOf(battle, it); onstartBuff(battle, it, S.num(it.bb.duration, 0)); }
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// hit modifiers

/**
 * 弱点伤害 (research 04 §glossary: "each hit is dealt as whichever of physical/arts yields MORE damage against that
 * target's DEF/RES"): the engine's own mitigation formula incl. the attacker's DEF/RES ignore stats; a tie keeps the
 * original type.
 */
export function weaknessType(source, target, dmg) {
  const ss = source && source.s ? source.s : null;
  const ign = {
    defIgnorePct: S.num(dmg.defIgnorePct, 0) + (ss ? S.num(ss.defIgnorePct, 0) : 0),
    defIgnoreFlat: S.num(dmg.defIgnoreFlat, 0) + (ss ? S.num(ss.defIgnoreFlat, 0) : 0),
    resIgnorePct: S.num(dmg.resIgnorePct, 0) + (ss ? S.num(ss.resIgnorePct, 0) : 0),
    resIgnoreFlat: S.num(dmg.resIgnoreFlat, 0) + (ss ? S.num(ss.resIgnoreFlat, 0) : 0),
  };
  const ph = mitigate(dmg.amount, 'phys', target.s, ign) * (ss ? S.num(ss.physDealtMul, 1) : 1) * S.num(target.s.physTakenMul, 1);
  const ar = mitigate(dmg.amount, 'arts', target.s, ign) * (ss ? S.num(ss.artsDealtMul, 1) : 1) * S.num(target.s.artsTakenMul, 1);
  if (ar > ph + 1e-9) return 'arts';
  if (ph > ar + 1e-9) return 'phys';
  return dmg.type;
}
const bound = (t) => !!(t.s && t.s.flags && t.s.flags.bind) || !!t.findBuff('bind');

/** Priority of the 弱点伤害 conversion: after every default-priority hit modifier, so the final amount decides. */
export const WEAKNESS_PRIORITY = -10;

function installHitMods(battle, by) {
  const m = new Map();
  const push = (it, kind) => {
    let a = m.get(it.unit);
    if (!a) { a = []; m.set(it.unit, a); }
    a.push({ it, kind });
  };
  for (const it of by.get('act1autochess_gar_eff_attack_enemy') ?? EMPTY) push(it, 'tag');
  for (const it of by.get('act2autochess_gar_eff_ab_damageScaleByBond') ?? EMPTY) push(it, 'ab');
  if (m.size) {
    battle.on('hit', ({ source, target, dmg }) => {
      const arr = source ? m.get(source) : null;
      if (!arr || !target || target.side !== 'enemy' || !dmg || dmg.type === 'element') return;
      for (let i = 0; i < arr.length; i++) {
        const { it, kind } = arr[i];
        if (kind === 'tag') {
          // an ATK multiplier: fixed-value DoT ticks are not ATK-based
          if (Array.isArray(dmg.tags) && dmg.tags.includes('dot')) continue;
          const tags = target.def && target.def.tags;
          if (Array.isArray(tags) && tags.includes(it.bbStr.check_tag)) dmg.amount *= S.num(it.bb.atk, 1);
        } else if (it.k > 0) {
          const hit = (S.num(it.bb.check_ab_flag, 0) && bound(target)) || (S.num(it.bb.check_sluggish, 0) && !!target.findBuff('sluggish'));
          if (hit) dmg.mul = S.num(dmg.mul, 1) * (1 + S.num(it.bb.damage_scale_per_stack, 0) * it.k);
        }
      }
    });
  }
  const chaos = new Set((by.get('act1autochess_gar_eff_chaos') ?? EMPTY).map((it) => it.unit));
  if (chaos.size) {
    battle.on('hit', ({ source, target, dmg }) => {
      if (!source || !chaos.has(source) || !target || target.side !== 'enemy' || !dmg) return;
      if (dmg.type === 'phys' || dmg.type === 'arts') dmg.type = weaknessType(source, target, dmg);
    }, { priority: WEAKNESS_PRIORITY });
  }
}

/**
 * **有叠层上限的**叙拉古干员，其上限 ×2（业主 2026-11-15 第二轮：「把叙拉古干员**有最多叠层限制的**，叠层上限*2」）。
 *
 * 第一版按「凡属叙拉古/伊比利亚就 ×2」写，范围太大 —— 业主的意思是**只对本来就有上限的那些**加倍：
 * 没有 `max_add_count_per_battle` 的干员本来就无上限（Infinity），乘 2 没有意义、也不该被列进来。
 *
 * 读的是干员自己所属的盟约（`unit.def.bonds`）与**实际存在的 cap**：倍率只作用在特质加层的每场配额上
 * （`it.cap`，来自 `max_add_count_per_battle`；见 install 里的 `add`）。它**不是**盟约总层数上限
 * —— 那个是 shared/constants.js 的 `BOND_LAYER_CAP`（999），两者互不影响。
 *
 * 命中条件：持有者属于表内盟约 **且** 该特质本身有有限 cap。所以「无上限的叙拉古干员」保持无上限。
 */
export const OPERATOR_LAYER_CAP_MUL = Object.freeze({ siracusaShip: 2, iberiaShip: 2 });

/**
 * **按干员**的叠层上限倍率（业主 2026-11-30：「砾，霍尔海雅，冻河，奶羊的叠层上限限制*2」）。
 *
 * 与上面那张按**盟约**的表并存、各管一摊：盟约表回答「这一类干员」，这张表回答「点名的这几名」。
 * 两边都命中时取较大值（结果只会是 2，不会叠成 4）—— 一张表是身份、一张是逐个点名，
 * 同时命中说明这名干员被要求两次同一件事，不该乘两次。
 *
 * 键是**本作的 chessId 前缀**（不含 _a/_b）：普通与精锐两行都命中，与盟约表同一条口径。
 *   砾              chess_char_2_12  【卡西米尔】【不屈】 garrison_359（12 / 24 层）
 *   霍尔海雅         chess_char_4_81  【奥术】【精准】   garrison_346（12 / 24 层）
 *   冻河            chess_char_5_71  【乌萨斯】【迅捷】 garrison_308（16 / 32 层）
 *   奶羊(纯烬艾雅法拉) chess_char_6_20  【莱塔尼亚】【聚合】 garrison_342（20 / 40 层）
 *
 * 只对**本来就有上限**的干员生效：operatorLayerCapMul 对 Infinity 返回 1，
 * 无上限的干员保持无上限（与盟约表同一条纪律）。
 */
export const OPERATOR_LAYER_CAP_MUL_BY_CHESS = Object.freeze({
  chess_char_2_12: 2,   // 砾
  // 业主 2026-11-21「把霍尔海雅的叠层上限翻倍」：在 2026-11-30 那一轮的 ×2 之上再翻一倍 ⇒ 合计 ×4
  // （普通 12 → 48、精锐 24 → 96）。后面那句日期更晚、口径是「翻倍」，所以是乘在这张表已有的值上。
  chess_char_4_81: 4,   // 霍尔海雅（叠加：2026-11-30 ×2 → 2026-11-21 再 ×2）
  chess_char_5_71: 2,   // 冻河
  chess_char_6_20: 2,   // 奶羊（纯烬艾雅法拉）
});

/** 这名干员的 chessId 前缀（去掉 _a / _b 后缀）。 */
const chessPrefixOf = (unit) => {
  const id = unit && (unit.defId || (unit.def && unit.def.chessId) || '');
  return typeof id === 'string' ? id.replace(/_[ab]$/, '') : '';
};

/**
 * @param {{ def?: { bonds?: string[], chessId?: string }, defId?: string }} unit
 * @param {number} base the trait's own cap (`max_add_count_per_battle`, Infinity when absent)
 * @returns {number} the cap to use
 */
export function operatorLayerCapMul(unit, base = Infinity) {
  if (!Number.isFinite(base)) return 1;   // 本来就没有上限：不该被算进「有叠层限制的干员」
  const bonds = (unit && unit.def && unit.def.bonds) || [];
  let mul = 1;
  for (const b of bonds) {
    const v = OPERATOR_LAYER_CAP_MUL[b];
    if (typeof v === 'number' && v > mul) mul = v;
  }
  // 按干员点名的那些（业主 2026-11-30）：取较大值，两张表不会相乘。
  const byChess = OPERATOR_LAYER_CAP_MUL_BY_CHESS[chessPrefixOf(unit)];
  if (typeof byChess === 'number' && byChess > mul) mul = byChess;
  return mul;
}
