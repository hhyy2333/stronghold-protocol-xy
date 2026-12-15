// server/match/gamedata.js — typed, defaulted view of data/*.json for the match engine.
//
// Every lookup is an own-property lookup (ids come from client intents) that never throws and returns null for
// unknown ids. Tunables come from data/config.json with the documented defaults (research 00-INDEX §2–§8) when a
// key is missing, so a partial data set (tests, data being regenerated) still yields a working match.
//
// No custom balance (DESIGN §14 corrections, research 08 §6): enemy numbers are the official ones — the PRTS
// per-round enemyScale table of data/config.json, the leader pool = bloodPoint per player alive at the fight's start
// (bossPoolShareOf). data/tuning.json only overrides result titles:
//   titles[titleId]                                                { stat?, rule? } merged over config.titles
// (the former enemyHpMul / enemyAtkMul / enemySpeedMul / bossHpMul / flyPlaceholders knobs were removed; a tuning file
// that still carries them is ignored).

import { getConfig, getMode } from '../data.js';
import { MAX_SEATS } from '../../shared/constants.js';
// 变体 / 口径层（DESIGN §28.39）：`opts.variants` → 这一局的 `config` 覆盖。值与轴表都在 `shared/variants.js`，
// 这里只消费它的判决（`null` = 什么都不用改，缺省路径逐字节不变）。
import { variantDataPatch, variantValue } from '../../shared/variants.js';
import { morphPairingOf, morphSlotPolicy } from '../../shared/morph.js';
import { isProtocolLevel, protocolLevelActive, protocolLevelMods, PROTOCOL_LEVEL_INCOME_FREE_ROUNDS } from '../../shared/protocolLevels.js';
import { formView, isEliteForm } from '../../shared/formProjection.js';
import { isShopItem } from '../sim/simdata.js';
import { mergeData } from '../../shared/plugins/dataUtils.js';
import { standInRecord } from '../../shared/standIn.js';
import { MAX_OFFER_SLOTS } from './player/common.js';
// 策略轮选的重不重复开关（data/config.json bandDraft.duplicatesAllowed）：服务端与客户端读同一个定义。
import { bandDuplicatesAllowed } from '../../shared/bandDraft.js';
// 灰卡的点名豁免（业主 2026-11-21「让空弦在拉特兰被禁时不会被禁」）：棋盘行按 chessId 前缀点名，两端共读一份表。
import { bondDrawExemptAll } from '../../shared/bondDrawExempt.js';
// 选择自编（规程的 CUSTOM_CHECK）：每阶带入上限的两道数据闸门，两端共读一份实现。
import { diyBringLimitsOf } from '../../shared/diyBring.js';
// 棋子的价格规则（mode 覆盖 → 记录自带 price → 阶级表 → 缺省）：**一份实现，两端共读** —— 测试场的干员面板
// （业主 2026-10-26「可以购买任何干员」）要显示的就是这里会扣的那个数，面板没有别的渠道问服务端。
import { chessPriceOf, TIER_CHESS_PRICE } from '../../shared/chessPrice.js';

const own = (map, id) => (map && typeof map === 'object' && typeof id === 'string' && Object.hasOwn(map, id) && map[id] && typeof map[id] === 'object' ? map[id] : null);
const numOr = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const posIntOr = (v, d) => (Number.isInteger(v) && v > 0 ? v : d);

export const DEFAULTS = Object.freeze({
  income: [0, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 12, 12, 12, 12, 12],
  incomeCap: 12,
  chessPrice: TIER_CHESS_PRICE,
  sellPrice: 1,
  refreshPrice: 1,
  poolCopies: { 1: 12, 2: 14, 3: 18, 4: 16, 5: 8, 6: 5 },
  mergeCount: 3,
  goldenCopies: 3,
  itemMergeCount: 2,
  benchSize: 10,
  tempSize: 5,
  deployCap: 8,
  equipPerChess: 2,
  maxArtsPerRound: 2,
  rewardOffer: { count: 3, tierOffset: 1, maxTier: 6, price: 0 },
  upgradePrices: [5, 8, 11, 12, 13],
  maxShopLevel: 6,
  shopSlots: { 1: { chess: 3, item: 1 }, 2: { chess: 4, item: 1 }, 3: { chess: 4, item: 1 }, 4: { chess: 5, item: 1 }, 5: { chess: 5, item: 1 }, 6: { chess: 5, item: 1 } },
  defaultBandId: 'band_bldsk',
  defaultStartLp: 28,
  lpCapPerRound: 10,
  bossOvertimeAfter: 150,
  bossOvertimeDrainPerSec: 1,
  hiddenCore: { single: 350, multi: 1200, minTeamLpExclusive: 1, difficulties: ['NORMAL', 'HARD', 'ABYSS'] },
  dp: { init: 10, perSec: 1, max: 99 },
  unite: { maxHelpers: 2, templates: { 1: 'act1autochess_escaped_single', 2: 'act1autochess_escaped_multi' } },
  timers: { infoCheck: 25, bandDraft: 50, bandTurn: 30, battleCheck: 3, spFirst: 30, spTurn: 16 },
  bans: { FUNNY: { core: 0, addon: 1 }, NORMAL: { core: 3, addon: 4 }, HARD: { core: 3, addon: 4 }, ABYSS: { core: 3, addon: 4 } },
  // duplicatesAllowed: 多人可选同一个策略 is the official rule (shared/bandDraft.js BAND_DRAFT_DEFAULTS)
  bandDraft: { skipsPerPlayer: 1, duplicatesAllowed: true, timeoutBandId: 'band_bldsk' },
  leftoverFundsKeptByBands: ['band_cannot'],
});

/** Game seconds per real second of a battle (forced 2×): combat limits in data are real seconds (combatTimeLimit). */
export const COMBAT_TIME_SCALE = 2;

/**
 * Multiplier of bloodPoint[difficulty] for the shared leader pool (DESIGN §20.10, §25.13.4), from config bossHpScale —
 * each key from the mode's entry first, then the global one; the defaults are the current rule:
 *   solo   `solo` (1: the table value — one player's share);
 *   co-op  `perPlayer` true (the owner's decision of 2026-10-06, adopting PR #209 by @qingjingshenghuo): `coop` (1) × the
 *          players alive when the fight starts — bots and AI 托管 seats count, eliminated and departed seats do not —
 *          at most `aliveFull` (4); a count left out means a full team;
 *          `perPlayer` false: the fixed pool of 0.1.x (「保持固定血量」, restorable with `solo` 0.25): `coop` whatever the
 *          count, × min(alive, aliveFull) / aliveFull with `aliveScaling`.
 *
 * `aliveFull` is a CEILING on the per-player multiplier, and it is calibrated for the official 4-seat room. A bigger
 * room (百卫补丁 v0.3, docs/PS100-MIGRATION.md §2.4) must not be silently clamped to it — `Math.min(32, 4)` made a
 * 32-seat pool exactly as large as a 4-seat one — so the effective ceiling is `max(aliveFull, seatCap)`.
 *
 * This reads the room's CAPACITY (`seatCap`), deliberately: it is a calibration floor, not the variant gate (that one
 * is `Match.variant` = 参与人数 > 4, 业主裁令 2026-10-12). With the 缺省上限 of 20 a room that fields fewer people is
 * therefore scaled as if it could hold 20 — a no-op for today's data (`data/config.json`'s only `bossHpScale` has
 * `perPlayer: true`, so the share is `coop × alive` and `full` never enters), but a mode switching to `perPlayer: false`
 * would see the 20-seat ceiling instead of the 4-seat one.
 * @param {object|null|undefined} modeScale config.modes[modeId].bossHpScale
 * @param {object|null|undefined} cfgScale config.bossHpScale
 * @param {boolean} isSolo
 * @param {number} [aliveCount] alive players at the Final Assault / Hidden Core start (co-op)
 * @param {number} [seatCap] seat slots of the room (default MAX_SEATS): the floor of the `aliveFull` ceiling
 * @returns {number}
 */
export function bossPoolShareOf(modeScale, cfgScale, isSolo, aliveCount, seatCap = MAX_SEATS) {
  const ms = modeScale && typeof modeScale === 'object' ? modeScale : {};
  const cs = cfgScale && typeof cfgScale === 'object' ? cfgScale : {};
  const pick = (k, d) => (Number.isFinite(ms[k]) && ms[k] > 0 ? ms[k] : Number.isFinite(cs[k]) && cs[k] > 0 ? cs[k] : d);
  const flag = (k, d) => (typeof ms[k] === 'boolean' ? ms[k] : typeof cs[k] === 'boolean' ? cs[k] : d);
  if (isSolo) return pick('solo', 1);
  const cap = Number.isFinite(seatCap) && seatCap >= 1 ? Math.floor(seatCap) : MAX_SEATS;
  const full = Math.max(1, Math.floor(pick('aliveFull', 4)), cap);
  const n = Number(aliveCount);
  const alive = Number.isFinite(n) && n >= 1 ? Math.min(full, Math.floor(n)) : full;
  if (flag('perPlayer', true)) return pick('coop', 1) * alive;
  return pick('coop', 1) * (flag('aliveScaling', false) ? alive / full : 1);
}

/** Strip the _a/_b suffix of an item id (the registry key of an item family). */
export const itemKey = (id) => (typeof id === 'string' ? id.replace(/_[ab]$/, '') : '');

export class GameData {
  /**
   * @param {Readonly<Record<string, any>>} data server/data.js getData() (may be partial)
   * @param {string} modeId e.g. 'mode_multi_hard'
   * @param {{ seatCap?: number, variants?: Array<{ axis: string, default: string }>|null, forms?: object|null }} [opts] seatCap = seat slots of the room (default MAX_SEATS): the floor of the
   *        bossHpScale `aliveFull` ceiling, so a bigger room is not clamped to the 4-seat calibration
   *        (bossPoolShareOf; 百卫补丁 v0.3, docs/PS100-MIGRATION.md §2.4).
   *        variants = the 口径 this match runs under (DESIGN §28.39, `pack.json.variants`); absent ⇒ the engine
   *        defaults, i.e. exactly today's behaviour.
   *        forms = 形态投影视图（`shared/formProjection.js` 的 `formView`，DESIGN §28.41）：`Match` 把它那一份传进来，
   *        与这一局的 `DataSource` **共用同一份**（两边分叉就是 bug）。不给 ⇒ 由 `variants` 自己建一份（等价）。
   */
  constructor(data, modeId, opts = {}) {
    this.raw = data && typeof data === 'object' ? data : {};
    this.config = getConfig(this.raw) || {};
    this.modeId = modeId;
    this.mode = getMode(modeId, this.raw) || {};
    // Mode-level globals inherit field by field; the vanilla mode never changes its config object.
    const overrides = Object.fromEntries(Object.keys(this.config).filter(k => k !== 'modes' && Object.hasOwn(this.mode, k)).map(k => [k, this.mode[k]]));
    if (Object.keys(overrides).length) this.config = mergeData(this.config, overrides);
    /**
     * 变体 / 口径层（DESIGN §28.39）给出的 `config` 覆盖 —— **一个轴一个值，值来自引擎常量，不是包**。
     * `opts.variants` 是本局声明的口径（`Array<{ axis, default }>`，`shared/variants.js` 归一化过的那一份）；
     * 没声明（`undefined` / 空数组）时它逐字是 `null`，于是下面每一个读点都走今天那条缺省路径。
     *
     * 为什么在**这里**读、而不是把 `config.economy.deployCap` 写进 `data`：`data/*.json` 是 generated 且
     * 逐字节被 `test/data.test.js` 钉住的（那张离线重建表要能逐字节复现 data/），口径改的是**这一局**的规则，
     * 不是那份基线。这条与工坊 overlay 的既有分工一致：overlay 加的是**内容**，口径加的是**规则的一个选项**。
     * @type {{ economy?: { deployCap?: number } } | null}
     */
    this.variantPatch = variantDataPatch(opts?.variants ?? null);
    /**
     * 行为开关 `morphPairing` 的档位（DESIGN §28.43.1）：`GameData` 是**这一局**的读取视图（prep 侧的
     * `pieceBonds` 从它读），所以档位也挂在这里、由 `Match` 建它时传进来 —— 与 `variants` 那条口径同一条分工
     * （改的是这一局的读取，不是 `data/*.json` 那份基线）。没声明 ⇒ `'official'`，也就是引擎今天的行为。
     * @type {'official'|'plus'}
     */
    this.morphPairing = morphPairingOf(opts?.behaviour ?? null);
    /**
     * 装备位语义的策略（第 7 段，与上面那一行是**同一格开关的另外半条**）：`plus` 档下变形同构体不占装备位、
     * 每名干员最多一件、第三件顶掉真正占格的那两件；缺省档 ⇒ `OFFICIAL_SLOT_POLICY`（**共享的冻结单例**，每一个
     * 方法都逐字是引擎今天那条算术）。
     *
     * 挂在 `GameData` 上的理由与 `morphPairing` 逐字相同：`GameData` 是**这一局**的读取视图，而槽位判定的调用方
     * （`server/match/player/items.js` / `acquire.js` / `bot.js` / `invariants.js`）手上有的就是它。**它不参与
     * `equipPerChess` 的取值** —— 那两格装备位是官方的；策略只回答「这一行占了几格、能不能再放一件、顶替挑哪一件」。
     * @type {import('../../shared/morph.js').MorphSlotPolicy}
     */
    this.morphSlots = morphSlotPolicy(opts?.behaviour ?? null);
    /** 口径给出的部署位；没有口径 ⇒ `null`（`deployCap` 落到数据 / DEFAULTS 那两级）。 */
    const cap = this.variantPatch?.economy?.deployCap;
    this._deployCap = Number.isInteger(cap) && cap > 0 ? cap : null;
    /**
     * Seat slots of the room this game data belongs to (MAX_SEATS when the caller has no seat list). Only the
     * boss-pool ceiling reads it — see bossPoolShareOf.
     */
    this.seatCap = Number.isFinite(opts?.seatCap) && opts.seatCap >= 1 ? Math.floor(opts.seatCap) : MAX_SEATS;
    this.economy = this.config.economy && typeof this.config.economy === 'object' ? this.config.economy : {};
    /**
     * 协议等级 (owner's call 2026-10-18): the 1–19 numeric axis on top of the HIGHEST difficulty only. 0 = off — and the
     * other difficulties normalize to 0 here, so a room that never picked a level reads byte-for-byte today's data.
     * @type {number}
     */
    this.protocolLevel = protocolLevelActive(opts?.protocolLevel, this.difficulty) && isProtocolLevel(opts.protocolLevel) ? opts.protocolLevel : 0;
    /** @type {ReturnType<typeof protocolLevelMods>} null when the axis is off (every caller must treat null as "no change") */
    this.protocolLevelMods = protocolLevelMods(this.protocolLevel, this.difficulty);
    const chess = this.raw.chess && typeof this.raw.chess === 'object' ? this.raw.chess : {};
    this._chess = chess;
    /**
     * 形态投影（口径轴 `form`，DESIGN §28.41）：`form: "elite"` 时普通（`_a`）棋子按精锐（`_b`）的战斗职能出战。
     * 这一份是**读取期**的视图（`shared/formProjection.js`）：缺省（没声明这个轴）时它的 `chess(id)` 返回**原对象
     * 本身**，所以缺省路径逐字节不变、对象身份也不变（`sim/simdata.js` 的 DataSource 缓存与 golden 摘要都靠它）。
     * 与 `deploy` 那条口径的分工一样：口径改的是**这一局的读取**，`data/*.json` 那份基线一个字节都不动。
     */
    this.eliteForm = isEliteForm(variantValue(opts?.variants ?? null, 'form'));
    // 调用方（`Match`）可以把它那一份直接传进来：**同一份视图**才能在面板与战斗之间保证不分叉。
    this.formView = opts && opts.forms && typeof opts.forms.chess === 'function' && typeof opts.forms.token === 'function'
      ? opts.forms
      : formView(chess, this.eliteForm, { tokens: this.raw.tokens });
    this._tokensView = this.formView.token;
    this._items = this.raw.items && typeof this.raw.items === 'object' ? this.raw.items : {};
    // Fixed operator gifts are unlimited outputs, but every produced normal/advanced item still occupies 1/2 copies
    // (card-pool experiment BV1eLXXBqEgF, maintainer-confirmed 2026-10-11). Random subset gifts are not exempt.
    this._fixedGiftItems = new Set(Object.values(this.raw.garrisons || {})
      .filter(g => g.effectKey === 'SERVER_GAIN_EQUIP').map(g => g.bbStr?.chess).filter(id => this._items[id]));
    this._bonds = this.raw.bonds && typeof this.raw.bonds === 'object' ? this.raw.bonds : {};
    /** visible, shop-eligible base (normal) chess ids */
    this.visibleChess = Object.keys(chess).filter((id) => {
      const c = chess[id];
      return c && c.visible && !c.isGolden && !c.isDiy && !c.isHidden && Number.isInteger(c.tier);
    }).sort();
    /**
     * Shop item ids by tier (sim/simdata.js isShopItem: normal EQUIP, not hidden, not effect-only — the special
     * 维式重锤 and 突变细胞 are never sold). Every shop-item draw uses it: the shop item slot (pool.js), the 道具补给 /
     * 机密商店 cards (choices.js) and the shop-eligible item pools (Match.rollItemId). A pool's `also` list
     * (pool_equip_kathe: 突变细胞, #631) is appended there and is not in this table, so the shop slot still never sells it.
     */
    this.shopItemsByTier = {};
    for (const [id, it] of Object.entries(this._items)) {
      if (!isShopItem(it)) continue;
      (this.shopItemsByTier[it.tier] ||= []).push(id);
    }
    for (const k of Object.keys(this.shopItemsByTier)) this.shopItemsByTier[k].sort();
    this.bondIds = Object.keys(this._bonds).sort((a, b) => (numOr(this._bonds[a].identifier, 99) - numOr(this._bonds[b].identifier, 99)) || (a < b ? -1 : 1));
    this.modeInactiveBonds = new Set(Array.isArray(this.mode.inactiveBondIds) ? this.mode.inactiveBondIds : []);
    /** bandBondIds memo */
    this._bandBonds = new Map();
    this.inactiveEnemies = new Set(Array.isArray(this.mode.inactiveEnemyKeys) ? this.mode.inactiveEnemyKeys : []);
    /** data/tuning.json (titles only, see the header) */
    this.tuning = this.raw.tuning && typeof this.raw.tuning === 'object' ? this.raw.tuning : {};
    /** standIn memo: chess id → composed 补位 record | null */
    this._standIns = new Map();
  }

  /**
   * Leader HP pool multiplier — always 1 (no custom balance). Kept for callers written against the old tuning layer
   * (finalAssault.bossPoolHp); use `bossPoolHp` / `bossPoolShare` for the official pool.
   * @deprecated
   */
  bossHpMul(bossId) { // eslint-disable-line no-unused-vars
    return 1;
  }

  /**
   * Shared leader HP pool (DESIGN §20.10, §25.13.4): ONE pool for every boss field of the match (official tip "最终攻势中，
   * 所有人将一起对敌方领袖造成伤害"; the mirrored copies of a pair field share it — notice 5114 "两侧的敌方领袖共享生命值
   * （敌方领袖的总生命值不变）", which is about those copies). Size = bloodPoint[difficulty] × bossPoolShare: the table value
   * per player alive when the fight starts (the owner's decision of 2026-10-06, PR #209; it replaces the fixed pool of
   * 「保持固定血量」, which config bossHpScale restores — bossPoolShareOf); `aliveCount` omitted ⇒ a full team. Leaders are
   * never scaled by enemyScale ("领袖单位于服务器的生命值加成不受上述加成影响").
   * @param {string} bossId
   * @param {number} [aliveCount] alive players at the Final Assault / Hidden Core start (co-op)
   * @returns {number}
   */
  bossPoolHp(bossId, aliveCount) {
    const boss = this.boss(bossId);
    const diff = this.difficulty;
    let base = boss && boss.bloodPoint && Number.isFinite(boss.bloodPoint[diff]) ? boss.bloodPoint[diff] : null;
    if (base == null && boss && boss.bloodPoint) base = Object.values(boss.bloodPoint).find((v) => Number.isFinite(v)) ?? null;
    if (base == null) base = 500000;
    const levelMul = this.protocolLevelMods ? this.protocolLevelMods.bossPoolMul : 1;
    return Math.max(1, Math.round(base * this.bossPoolShare(aliveCount) * levelMul));
  }

  /**
   * Multiplier of bloodPoint for the leader pool (see bossPoolHp; the rule and the config keys: bossPoolShareOf).
   * @param {number} [aliveCount]
   */
  bossPoolShare(aliveCount) {
    return bossPoolShareOf(this.mode.bossHpScale, this.config.bossHpScale, this.isSolo, aliveCount, this.seatCap);
  }

  /** config.titles with the tuning overrides (stat / rule per title id) merged in. */
  get titles() {
    const list = Array.isArray(this.config.titles) ? this.config.titles : [];
    const ov = this.tuning.titles && typeof this.tuning.titles === 'object' ? this.tuning.titles : {};
    return list.map((t) => {
      if (!t || typeof t.id !== 'string' || !Object.hasOwn(ov, t.id) || !ov[t.id] || typeof ov[t.id] !== 'object') return t;
      const o = ov[t.id];
      const out = { ...t };
      if (typeof o.stat === 'string') out.stat = o.stat;
      if (o.rule === 'max' || o.rule === 'min') out.rule = o.rule;
      return out;
    });
  }

  // ---- ids ------------------------------------------------------------------------------------------

  /**
   * A chess record. 口径 `form: "elite"`（DESIGN §28.41）下**普通（`_a`）棋子**返回按它精锐兄弟烘出来的那一份
   * （`shared/formProjection.js`：职能取 `_b`，棋子 id / 阶级 / 价格 / 盟约 / 特质 / 合成数仍取 `_a`）；没声明这个
   * 轴时逐字返回 `data/chess.json` 里**那个对象本身**（`===`，对象身份不变）。
   */
  chess(id) { return this.formView.chess(id) ?? own(this._chess, id); }
  item(id) { return own(this._items, id); }
  bond(id) { return own(this._bonds, id); }
  band(id) { return own(this.raw.bands, id); }
  garrison(id) { return own(this.raw.garrisons, id); }
  effect(id) { return own(this.raw.effects, id); }
  enemy(key) { return own(this.raw.enemies, key); }
  wave(id) { return own(this.raw.waves, id); }
  stage(id) { return own(this.raw.stages, id); }
  boss(id) { return own(this.raw.bosses, id); }
  token(id) { return own(this.raw.tokens, id); }
  get choices() { return this.raw.choices && typeof this.raw.choices === 'object' ? this.raw.choices : {}; }
  get factions() { return this.raw.factions && typeof this.raw.factions === 'object' ? this.raw.factions : {}; }

  /**
   * The 补位 record of chess `id` (normal or elite; DATA.md §18): shared/standIn.js standInRecord over data/backups.json
   * — the chess's identity (ids, tier, bonds, 特质, price, merge) with its official stand-in's body (stats, range, skills
   * with the backup skill as the default, talents, module, art, `standInFor`). Null for a PRESET / 自选 chess, an unknown
   * id or data without backups.json. Memoized (frozen records).
   * @param {string} id
   * @returns {object|null}
   */
  standIn(id) {
    if (typeof id !== 'string') return null;
    if (this._standIns.has(id)) return this._standIns.get(id);
    const c = this.chess(id);
    const backups = this.raw.backups && typeof this.raw.backups === 'object' ? this.raw.backups : null;
    let rec;
    try { rec = c && backups ? standInRecord(c, backups) : null; } catch { rec = null; }
    if (rec) Object.freeze(rec);
    this._standIns.set(id, rec);
    return rec;
  }

  /** Normal (base) chess id of a chess id (golden → base). */
  baseIdOf(id) {
    const c = this.chess(id);
    if (!c) return typeof id === 'string' ? id.replace(/_b$/, '_a') : null;
    return c.baseId || (c.isGolden ? id.replace(/_b$/, '_a') : id);
  }

  /**
   * The 进阶 (golden) id of a chess OR an item.
   *
   * PORT NOTE (2026-10-16): the repo's 0.3.0 body. The old one here asked `this.chess` for both the base and the golden
   * lookup, and ITEMS ARE NOT IN `this.chess` — so `goldenIdOf('chess_item_1_01_e_a')` returned null and 海克斯 后勤整备's
   * `rollGoldenItemId` mapped every shop item to nothing (an empty candidate list ⇒ `SharedItemPool.pick` → null ⇒ no
   * grant at all, on the pick AND on every later round). Both lookups accept `this.item` now; chess behaviour is
   * unchanged (`this.chess` is still tried first).
   * @param {string} id @returns {string|null}
   */
  goldenIdOf(id) {
    const found = (x) => this.chess(x) || this.item(x);
    const c = found(this.baseIdOf(id));
    if (c && c.goldenId && found(c.goldenId)) return c.goldenId;
    const alt = typeof id === 'string' ? id.replace(/_a$/, '_b') : null;
    return alt && found(alt) ? alt : null;
  }

  isGolden(id) { const c = this.chess(id) || this.item(id); return !!(c && c.isGolden); }

  tierOf(id) {
    const c = this.chess(id) || this.item(id);
    return c && Number.isInteger(c.tier) ? c.tier : 1;
  }

  // ---- economy --------------------------------------------------------------------------------------

  income(round) {
    const arr = Array.isArray(this.economy.income) ? this.economy.income : DEFAULTS.income;
    const cap = numOr(this.economy.incomeCap, DEFAULTS.incomeCap);
    // 协议等级 ≥10 的收入惩罚：只在级别开着时生效（缺省 0 ⇒ 逐字不变）。
    //
    // **前 7 回合豁免，第 8 回合起才罚**（业主 2026-10-18：「n18 经济惩罚太重」→「从第 8 回合开始减少钱」）。
    // 这条惩罚是绝对减：Lv18 的 −3 会把第 1 回合的 4 金砍到 1 金（最便宜的棋子 2 金）—— 那不是「更难」，
    // 是一个什么都做不了的开局。而经济压力真正该出现的位置是中后期：那时构筑与利息已经起来，少几金是压力
    // 而不是死刑。于是高等级的强度拆成两段：前 7 回合由敌方数值 / 首领池 / 额外源石承担，第 8 回合起再加经济。
    const delta = this.protocolLevelMods && round > PROTOCOL_LEVEL_INCOME_FREE_ROUNDS
      ? this.protocolLevelMods.incomeDelta : 0;
    const v = arr[round];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Math.max(0, v + delta);
    return Math.max(0, Math.min(cap, 3 + round) + delta);
  }

  /**
   * The price of chess `id` in this match's mode. The rule itself lives in shared/chessPrice.js — ONE implementation,
   * because the client's 测试场 干员 picker shows the same number before the tap (业主 2026-10-26). This method keeps its
   * old signature and its old answer: mode override → the record's `price` → the economy table → the tier default.
   * @param {string} id @returns {number}
   */
  chessPrice(id) {
    return chessPriceOf(this.chess(id), this.tierOf(id), this.mode.economy, this.economy);
  }

  sellPrice(id) {
    const c = this.chess(id);
    const override = this.mode.economy?.chessSell?.[this.tierOf(id)]?.[c?.isGolden ? 'golden' : 'normal'];
    if (Number.isFinite(override) && override >= 0) return override;
    if (c && Number.isFinite(c.sellPrice) && c.sellPrice >= 0) return c.sellPrice;
    const tier = this.tierOf(id);
    const row = this.economy.chessSell && this.economy.chessSell[tier];
    if (row && typeof row === 'object') return numOr(c && c.isGolden ? row.golden : row.normal, DEFAULTS.sellPrice);
    return DEFAULTS.sellPrice;
  }

  itemPrice(id) {
    const it = this.item(id);
    return it && Number.isFinite(it.price) && it.price >= 0 ? it.price : 2;
  }

  get refreshPrice() { return Math.max(0, numOr(this.economy.refreshPrice, DEFAULTS.refreshPrice)); }
  get benchSize() { return posIntOr(this.economy.benchSize, DEFAULTS.benchSize); }
  get tempSize() { return posIntOr(this.economy.tempSize, DEFAULTS.tempSize); }
  /**
   * 部署位（一名玩家同时站在场上的干员数）。三条来源，**优先级就是这个顺序**：
   *   1. 本局的**口径**（`pack.json.variants` 的 `deploy: "max"`，DESIGN §28.39）—— 见构造函数里的 `_deployCap`；
   *   2. 数据里的 `config.economy.deployCap`（官方 `maxBattleChessCnt` = 8）；
   *   3. `DEFAULTS.deployCap`（一份被裁过的 data 也还能开局）。
   * 没有口径、也没有数据时逐字回到今天那条：`posIntOr(economy.deployCap, DEFAULTS.deployCap)`。
   */
  get deployCap() { return this._deployCap ?? posIntOr(this.economy.deployCap, DEFAULTS.deployCap); }
  get equipPerChess() { return posIntOr(this.economy.equipPerChess, DEFAULTS.equipPerChess); }
  get maxArtsPerRound() { return posIntOr(this.economy.maxArtsPerRound, DEFAULTS.maxArtsPerRound); }
  /**
   * 一回合最多获得多少资金（业主 2026-10-29「把这个负面做成 n19」）。**它属于协议等级**：表里带 `fundsGainCap` 的
   * 那一级（当前只有 19 级）给出数字，0 = 不设上限 —— 0–18 级、其它难度、以及等级关闭（0）时逐字回到从前的经济。
   * 唯一的读取点：`PlayerState.addFunds`（全游戏的钱都从那个原语进）。
   * @returns {number} 上限；0 = 不设上限
   */
  get fundsGainCapPerRound() {
    const mods = this.protocolLevelMods;
    return mods && Number.isFinite(mods.fundsGainCap) ? Math.max(0, Math.trunc(mods.fundsGainCap)) : 0;
  }
  get goldenCopies() { return posIntOr(this.economy.goldenCopies, DEFAULTS.goldenCopies); }
  get itemMergeCount() { return posIntOr(this.economy.itemMergeCount, DEFAULTS.itemMergeCount); }
  get leftoverKeptBands() {
    const ids = Array.isArray(this.economy.leftoverFundsKeptByBands) ? this.economy.leftoverFundsKeptByBands : DEFAULTS.leftoverFundsKeptByBands;
    const extra = Object.values(this.raw.bands || {}).filter(b => b.effectRef && ids.includes(b.effectRef)).map(b => b.bandId);
    return extra.length ? [...ids, ...extra] : ids;
  }
  get defaultBandId() { return typeof this.economy.defaultBandId === 'string' ? this.economy.defaultBandId : DEFAULTS.defaultBandId; }
  get defaultStartLp() { return posIntOr(this.economy.defaultStartLp, DEFAULTS.defaultStartLp); }

  rewardOffer() {
    const r = this.economy.rewardOffer && typeof this.economy.rewardOffer === 'object' ? this.economy.rewardOffer : {};
    return {
      // (an offer shows at most MAX_OFFER_SLOTS: a larger count — a data plugin's — only rolled for slots nobody sees)
      count: Math.min(MAX_OFFER_SLOTS, posIntOr(r.count, DEFAULTS.rewardOffer.count)),
      tierOffset: Number.isInteger(r.tierOffset) ? r.tierOffset : DEFAULTS.rewardOffer.tierOffset,
      maxTier: posIntOr(r.maxTier, DEFAULTS.rewardOffer.maxTier),
      price: Math.max(0, numOr(r.price, 0)),
    };
  }

  /**
   * Copies of a base chess in the shared pool — and, for a DIY slot, of a slotted 自选 piece in its player's own stock
   * (player/diy.js buildDiyStock).
   */
  poolCopies(baseId) {
    const ov = this.economy.poolCopiesOverrides;
    const tier = this.tierOf(baseId);
    const pc = this.economy.poolCopies;
    const v = ov && Number.isInteger(ov[baseId]) && ov[baseId] >= 0 ? ov[baseId] : pc?.[tier];
    const base = Number.isInteger(v) && v >= 0 ? v : (DEFAULTS.poolCopies[tier] ?? 10);
    // Co-op doubles the single-player counts: the measured shared pool (shared by the whole team, independent of team
    // size) and each player's private 自选 stock alike — the maintainer's decision of 2026-10-15 (GitHub #650): with
    // the shared pool doubled and the 自选 stock not, a 自选 operator was diluted in the copy-weighted rolls.
    const multiplier = this.isSolo ? 1 : posIntOr(this.economy.coopPoolMultiplier, 1);
    return base * multiplier;
  }

  /** Normal equipment copies in the shared pool; effect-only items have no shop stock limit. */
  itemPoolCopies(id) {
    const base = this.baseIdOf(id), rec = this.item(base);
    if (!rec || !isShopItem(rec)) return null;
    const count = this.economy.itemPoolCopiesOverrides?.[base] ?? this.economy.itemPoolCopies?.[rec.tier];
    return Number.isInteger(count) && count >= 0 ? count : null;
  }

  /** Whether a fixed trait gift may be produced beyond stock (including the advanced version of that item). */
  isUnlimitedGiftItem(id) { return this._fixedGiftItems.has(this.baseIdOf(id)); }

  /** Copies needed to merge (0 = never merges: golden chess). */
  mergeCount(id) {
    const c = this.chess(id);
    if (!c || c.isGolden) return 0;
    if (Number.isInteger(c.upgradeNum) && c.upgradeNum > 0) return c.upgradeNum;
    const ov = this.economy.mergeCountOverrides;
    if (ov && Number.isInteger(ov[id])) return ov[id];
    return posIntOr(this.economy.mergeCount, DEFAULTS.mergeCount);
  }

  // ---- mode -----------------------------------------------------------------------------------------

  get isSolo() { return this.mode.type === 'SINGLE' || /^mode_single_/.test(this.modeId || ''); }
  get difficulty() { return this.mode.difficulty || (this.modeId ? String(this.modeId).split('_').pop().toUpperCase() : 'NORMAL'); }
  get lastRound() {
    if (Number.isInteger(this.mode.lastRound) && this.mode.lastRound > 0) return this.mode.lastRound;
    return this.modeId === 'mode_single_funny' ? 9 : 14;
  }
  get bossRound() { return Number.isInteger(this.mode.bossRound) && this.mode.bossRound > 0 ? this.mode.bossRound : this.lastRound; }
  get hiddenRound() { return Number.isInteger(this.mode.hiddenRound) && this.mode.hiddenRound > 0 ? this.mode.hiddenRound : null; }
  /**
   * 第16回合「木桩演练」(docs/research/17-dummy-round.json, Lead 2026-10-29): the round AFTER the Hidden Core — one dummy
   * that does not fight back, does not move, has a very large HP pool and heals itself, so a player can measure their
   * damage. `mode.dummyRound` is written by the data build next to `lastRound` / `bossRound` / `hiddenRound`, which stay
   * untouched: this round is neither a regular round (lastRound is still 14) nor a leader round (bossRound is still 14),
   * so server/match/results.js's roundsPassed — bossRound + hiddenCleared — cannot move because of it.
   * null when the mode has no dummy round (mode_single_funny, mode_training_1, and every data set built before it).
   */
  get dummyRound() { return Number.isInteger(this.mode.dummyRound) && this.mode.dummyRound > 0 ? this.mode.dummyRound : null; }

  /**
   * 第16回合「木桩演练」的「到时间自爆」：`rounds[r].enemySelfDestructAt`（**real** 秒，业主 2026-11-05「给这个木桩怪物
   * 加一个到时间自动爆炸」）换算成**游戏秒**（× 战斗倍速），`null` = 这一回合没有这条规则（每一个官方回合都是 null）。
   *
   * 口径：这一刻场上**所有**敌人自爆（`Battle._selfDestructEnemies`，不是击杀、不付悬赏、不记漏怪），于是回合结束时
   * 不会有「超时把活着的敌人算成漏怪」那笔 LP —— 第16回合是最后一回合，那笔扣血会直接把玩家淘汰、显示失败。
   * 数据只在声明了这一格的回合上写它（`tools/build-data.mjs addDummyRound`），所以旧数据 / 其它回合逐字节不变。
   * @param {number} r
   * @returns {number|null} game seconds
   */
  enemySelfDestructAt(r) {
    const rc = this.roundCfg(r);
    const v = rc ? rc.enemySelfDestructAt : undefined;
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v * this.combatTimeScale : null;
  }
  get maxShopLevel() { return posIntOr(this.mode.maxShopLevel, DEFAULTS.maxShopLevel); }

  roundCfg(r) {
    const rounds = this.mode.rounds;
    return rounds && typeof rounds === 'object' && rounds[String(r)] && typeof rounds[String(r)] === 'object' ? rounds[String(r)] : null;
  }

  spRounds() { return Array.isArray(this.mode.spRounds) ? this.mode.spRounds.filter((n) => Number.isInteger(n)) : []; }

  // ---- 协议源石 (Hextech) — ported from the 0.3.0 tree (DESIGN §29) -------------------------------
  // Ten self-contained reads over data/hextech.json. Everything is null / [] / a default when the file is
  // absent, so a build WITHOUT hextech data behaves exactly as before (the draft never enters —
  // hexRounds() is []). No other method of this class changes.

  get hextech() {
    const h = this.raw.hextech;
    return h && typeof h === 'object' && !Array.isArray(h) ? h : null;
  }

  /** `format` of data/hextech.json, or null. */
  hexFormat() {
    const f = this.hextech?.format;
    return f && typeof f === 'object' && !Array.isArray(f) ? f : null;
  }

  /** The rounds a 海克斯 draft happens on ([] when the data file is missing). */
  hexRounds() {
    const rounds = this.hexFormat()?.rounds;
    return Array.isArray(rounds) ? rounds.filter((n) => Number.isInteger(n)) : [];
  }

  /** Options offered per player (3 by default). */
  hexOfferCount() { return posIntOr(this.hexFormat()?.offer, 3); }

  /** Rerolls per player per draft (1 by default). */
  hexRerolls() { const v = this.hexFormat()?.rerolls; return Number.isInteger(v) && v >= 0 ? v : 1; }

  /** Real-second draft timer (null = untimed, like the other drafts' solo rule). */
  hexTimer() { const v = this.hexFormat()?.timerSec; return Number.isFinite(v) && v > 0 ? v : null; }

  /** Rarity records `[{ id, name, weight, frame }]`, in data order. */
  hexRarities() {
    const r = this.hextech?.rarities;
    return Array.isArray(r) ? r.filter((x) => x && typeof x.id === 'string') : [];
  }

  /** `{ silver: 0.6, … }` for shared/hextech.js weighted draws. */
  hexWeights() {
    const out = {};
    for (const r of this.hexRarities()) if (Number.isFinite(r.weight)) out[r.id] = r.weight;
    return out;
  }

  /**
   * The 阶位 a rarity maps to (data/hextech.json `rarities[].tier`, authored in tools/hextech/roster.mjs), or null.
   * It names the local card art `hextech/tier/<tier>.png` (tools/hextech-tier-import.mjs): the draft card's face and
   * the effects column's icon of a 协议源石 effect.
   * @param {string} rarity 'silver'|'gold'|'prismatic'
   */
  hexTier(rarity) {
    if (typeof rarity !== 'string' || !rarity) return null;
    const rec = this.hexRarities().find((r) => r.id === rarity);
    return rec && Number.isInteger(rec.tier) && rec.tier > 0 ? rec.tier : null;
  }

  /** The player pool as an array (stable data order), built once. */
  hexPlayerPool() {
    if (!this._hexPlayer) {
      const map = this.hextech?.playerHexes;
      this._hexPlayer = map && typeof map === 'object' ? Object.values(map).filter((h) => h && typeof h.id === 'string') : [];
    }
    return this._hexPlayer;
  }

  /** The enemy pool as an array (stable data order), built once. */
  hexEnemyPool() {
    if (!this._hexEnemy) {
      const map = this.hextech?.enemyHexes;
      this._hexEnemy = map && typeof map === 'object' ? Object.values(map).filter((h) => h && typeof h.id === 'string') : [];
    }
    return this._hexEnemy;
  }

  /** One 海克斯 record (player pool first, then enemy), or null. */
  hex(id) {
    const own = (map) => (map && typeof map === 'object' && typeof id === 'string' && Object.hasOwn(map, id) ? map[id] : null);
    const h = this.hextech;
    if (!h) return null;
    const rec = own(h.playerHexes) || own(h.enemyHexes);
    return rec && typeof rec === 'object' ? rec : null;
  }

  upgradePrices() {
    const arr = Array.isArray(this.mode.upgradePrices) ? this.mode.upgradePrices : DEFAULTS.upgradePrices;
    return arr.map((v) => Math.max(0, numOr(v, 99)));
  }

  /** Base price to go from `level` to level+1 (null at max). */
  upgradeBase(level) {
    if (level >= this.maxShopLevel) return null;
    const arr = this.upgradePrices();
    return arr[level - 1] ?? 99;
  }

  shopSlots(level) {
    const s = this.mode.shopSlots && this.mode.shopSlots[String(level)];
    const d = DEFAULTS.shopSlots[level] || DEFAULTS.shopSlots[6];
    if (!s || typeof s !== 'object') return { ...d };
    const chess = Number.isInteger(s.chess) && s.chess >= 0 ? s.chess : d.chess;
    const item = Number.isInteger(s.item) && s.item >= 0 ? s.item : d.item;
    return { chess: Math.min(chess, 8), item: Math.min(item, 4) };
  }

  /** Real-second prep timer for round r (null = untimed). */
  prepTime(r) {
    const rc = this.roundCfg(r);
    if (!rc) return this.isSolo ? null : 90;
    const v = rc.prepTime;
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  }

  /** The round level's `maxPlayTime` (config rounds[r].combatTimeLimit) as data gives it — REAL seconds. */
  combatTimeLimitReal(r) {
    const rc = this.roundCfg(r);
    const v = rc ? rc.combatTimeLimit : undefined;
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
    const m = this.mode.combatTimeLimit && this.mode.combatTimeLimit[String(r)];
    return typeof m === 'number' && Number.isFinite(m) && m > 0 ? m : 60;
  }

  /**
   * Combat time limit of round r in GAME seconds (what the Battle and 联防 use): maxPlayTime × the forced battle speed
   * (config.combatTimeScale, default COMBAT_TIME_SCALE 2). `maxPlayTime` counts real seconds of the 2× battle: read
   * as game seconds, the rounds' own spawn schedules would not fit (R2 spawns its last flyer at 43 s of a 45 s limit,
   * R3 at 62 s of 55 s — enemies that can never be killed, or never spawn), while × 2 every limit is ≈ the last spawn +
   * one flyer crossing (R2 43 + 44 ≈ 90, R3 62 + 44 ≈ 110, R5 38 + 67 ≈ 110). docs/BALANCE.md §2.1.
   */
  combatTimeLimit(r) {
    return this.combatTimeLimitReal(r) * this.combatTimeScale;
  }

  /** Game seconds per real second of a battle (config.combatTimeScale, default COMBAT_TIME_SCALE 2). */
  get combatTimeScale() {
    const k = numOr(this.config.combatTimeScale, COMBAT_TIME_SCALE);
    return k > 0 ? k : COMBAT_TIME_SCALE;
  }

  /**
   * The boss round level's `maxPlayTime` (config rounds[r].levelMaxPlayTime, 120) in REAL seconds — the countdown of
   * the Final Assault / Hidden Core. It is not a hard stop there ("计时结束后战斗仍然会继续", research 01 §10); null
   * when the data has none.
   */
  bossLevelTime(r) {
    const rc = this.roundCfg(r);
    const v = rc ? rc.levelMaxPlayTime : undefined;
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  }

  /**
   * Official enemy multipliers of round r (config enemyScale: the PRTS table + 终极 speed ×1.15 from R3). `supplyHpMul`
   * (only when ≠ 1: co-op 终极 R5–R15) = the share of hpMul from 补给线 / 补给线II (config `supplyHp`), effects whose
   * `enemy_exclude` leaves out the 14 器物 hit-count keys — they take hpMul / supplyHpMul (archetypes.js `times`).
   */
  baseEnemyScale(r) {
    const e = this.mode.enemyScale && this.mode.enemyScale[String(r)];
    if (!e || typeof e !== 'object') return { hpMul: 1, atkMul: 1, speedMul: 1 };
    const supply = numOr(e.supplyHp, 1);
    return {
      hpMul: Math.max(0.01, numOr(e.hp, 1)),
      atkMul: Math.max(0, numOr(e.atk, 1)),
      speedMul: Math.max(0.01, numOr(e.speed, 1)),
      ...(supply > 0 && supply !== 1 ? { supplyHpMul: supply } : {}),
    };
  }

  /** Enemy multipliers of round r = the official table (baseEnemyScale; no custom multiplier). */
  enemyScale(r) {
    return this.baseEnemyScale(r);
  }

  timer(key) {
    const t = this.config.timers && this.config.timers[key];
    return typeof t === 'number' && Number.isFinite(t) && t > 0 ? t : DEFAULTS.timers[key] ?? 10;
  }

  /**
   * 规程的灰卡判据（`version.rules.bondDraw === 'regulation'`）：核心盟约决定，没有核心的才看附加盟约。
   * 官方多人录像 BV1hmWL6fEmQ（00:13 / 01:20）：初雪在「谢拉格灰掉、协防亮着」时仍被禁 —— 就是这条。
   * 盟约的四个版本没有这个键，走「全部盟约都灰才算灰」的老判据。
   */
  get regulationBondDraw() { return this.config.version?.rules?.bondDraw === 'regulation'; }

  /**
   * 自选槽位在本局是否整块禁掉（`diyBanned`）：`off` = 本局被关掉的盟约（抽到的禁 + 模式的静态名单）。
   * 规程按核心盟约判；其它赛季仍按「所有盟约都灰」判。
   * @param {any} rec 该槽位合成的自选记录（`shared/diy.js` diyRecord，`rec.bonds` 是它派生的盟约）
   * @param {Set<string>} off 本局被关掉的盟约 id
   */
  bondsExclude(rec, off) {
    const bonds = Array.isArray(rec?.bonds) ? rec.bonds : [];
    if (!this.regulationBondDraw) return bonds.length > 0 && bonds.every(b => off.has(b));
    const core = bonds.filter(b => this.bond(b)?.isCore);
    const relevant = core.length ? core : bonds;
    if (!(relevant.length > 0 && relevant.every(b => off.has(b)))) return false;
    // 点名豁免（业主 2026-11-21「让空弦在拉特兰被禁时不会被禁」，shared/bondDrawExempt.js）：
    // 只在**真的会被禁**之后再看一眼 —— 被灰的那几条若整批列在这名干员的豁免里，就放行。
    return !bondDrawExemptAll(rec, relevant);
  }

  /** 每阶「选择自编」的带入上限；这份数据没有那一步时返回 null（`shared/diyBring.js`）。 */
  get diyBringLimits() { return diyBringLimitsOf(this.config); }

  /** 「选择自编」的官方秒数（enterSteps CUSTOM_CHECK 的 `time`；规程是 30）。 */
  customCheckSeconds() {
    const steps = this.config?.timers?.enterSteps;
    const step = Array.isArray(steps) ? steps.find((s) => s && s.step === 'CUSTOM_CHECK') : null;
    const t = step && Number(step.time);
    return Number.isFinite(t) && t > 0 ? t : 30;
  }

  get lpCapPerRound() { return posIntOr(this.config.lpCapPerRound, DEFAULTS.lpCapPerRound); }
  /**
   * Boss overtime (`bossTurnHpReduceTime` 150 / 1 LP per second): a server turn timer of turnInfoDataDict like
   * prepPhaseTime, so REAL seconds on the same clock as the boss level's 120 s maxPlayTime (combat limits are real
   * seconds, docs/BALANCE.md §2.1) — the level countdown runs out first, the battle continues, and the merged team LP
   * drains 1 per real second from the 150 s mark (research 01 §10, 06 §11.7). Read as game seconds the drain would
   * start at 75 real s (45 s before the countdown ends) at 2 LP per real second.
   */
  get bossOvertimeAfterReal() { return Math.max(0, numOr(this.config.bossOvertimeAfter, DEFAULTS.bossOvertimeAfter)); }
  /** Team LP drained per REAL second of overtime. */
  get bossOvertimeDrainReal() { return Math.max(0, numOr(this.config.bossOvertimeDrainPerSec, DEFAULTS.bossOvertimeDrainPerSec)); }
  /** Overtime start in GAME seconds of a boss field clock (150 real s × the forced 2× = 300). */
  get bossOvertimeAfter() { return this.bossOvertimeAfterReal * this.combatTimeScale; }
  /** Team LP drained per GAME second of overtime (1 per real second = 0.5 per game second). */
  get bossOvertimeDrain() { return this.bossOvertimeDrainReal / this.combatTimeScale; }
  /**
   * Team LP the overtime drain has taken when a boss field clock reads `gt` game seconds: bossOvertimeDrainReal per
   * whole REAL second past bossOvertimeAfterReal (the first point at 151 real s).
   */
  bossOvertimeDue(gt, afterReal = this.bossOvertimeAfterReal) {
    const over = (Number(gt) || 0) / this.combatTimeScale - afterReal;
    return over >= 1 ? Math.floor(over) * this.bossOvertimeDrainReal : 0;
  }
  get dp() {
    const d = this.config.dp && typeof this.config.dp === 'object' ? this.config.dp : {};
    return { dpInit: numOr(d.init, 10), dpPerSec: numOr(d.perSec, 1), dpMax: numOr(d.max, 99) };
  }
  get unite() {
    const u = this.config.unite && typeof this.config.unite === 'object' ? this.config.unite : {};
    return {
      maxHelpers: posIntOr(u.maxHelpers, DEFAULTS.unite.maxHelpers),
      templates: u.templates && typeof u.templates === 'object' ? u.templates : DEFAULTS.unite.templates,
    };
  }
  get hiddenCore() {
    const h = this.config.hiddenCore && typeof this.config.hiddenCore === 'object' ? this.config.hiddenCore : {};
    return {
      single: numOr(h.single, DEFAULTS.hiddenCore.single),
      multi: numOr(h.multi, DEFAULTS.hiddenCore.multi),
      minTeamLpExclusive: numOr(h.minTeamLpExclusive, DEFAULTS.hiddenCore.minTeamLpExclusive),
      difficulties: Array.isArray(h.difficulties) ? h.difficulties : DEFAULTS.hiddenCore.difficulties,
    };
  }
  bans(difficulty) {
    const b = this.config.bans && this.config.bans[difficulty];
    const d = DEFAULTS.bans[difficulty] || { core: 0, addon: 0 };
    if (!b || typeof b !== 'object') return { ...d };
    return { core: Number.isInteger(b.core) && b.core >= 0 ? b.core : d.core, addon: Number.isInteger(b.addon) && b.addon >= 0 ? b.addon : d.addon };
  }
  /**
   * The strategy draft's tunables. `duplicatesAllowed` is 多人可选同一个策略 (the official rule, shared/bandDraft.js): true —
   * the default, and what data/config.json ships — lets two seats take the same strategy; false restores the old
   * 「队友已选」 rule. Read through `Match.bandTaken`, the draft's single duplicate gate.
   */
  get bandDraft() {
    const b = this.config.bandDraft && typeof this.config.bandDraft === 'object' ? this.config.bandDraft : {};
    return {
      skipsPerPlayer: Number.isInteger(b.skipsPerPlayer) && b.skipsPerPlayer >= 0 ? b.skipsPerPlayer : DEFAULTS.bandDraft.skipsPerPlayer,
      duplicatesAllowed: bandDuplicatesAllowed(this.config),
      timeoutBandId: typeof b.timeoutBandId === 'string' && this.band(b.timeoutBandId) ? b.timeoutBandId : this.defaultBandId,
    };
  }

  /** Bosses weights for the boss round / hidden round. */
  bossWeights(hidden = false) {
    const w = hidden ? this.mode.hiddenBossWeights : this.mode.bossWeights;
    return w && typeof w === 'object' ? Object.entries(w).filter(([id, v]) => this.boss(id) && Number(v) > 0) : [];
  }

  /** Band usable in this mode type. */
  /**
   * `bandId` 在**本局模式**下是否可用（策略选秀 / 机器人 / 审计的唯一判据）。
   *
   * 两级，顺序固定：
   *   ① `inactiveModeIdList`（官方 act3 口径，**按具体模式 id 排除**）—— 有它就以它为准，
   *      本局 `this.modeId` 在里面就不可用。为什么先看它：它是官方表里更细的那一层，
   *      而 `modeTypeList` 只有 LOCAL / SINGLE / MULTI 三档，表达不了「单人只用标准模拟禁用」这种粒度
   *      （act3 有 29 张策略正是这一档，只有 band_protect 是「禁掉全部单人」）。
   *   ② `modeTypeList`（act2 口径，**按模式类型允许**）—— 没有 `inactiveModeIdList` 时照旧。
   *
   * 两张表互不覆盖：act3 的策略**只**有 ①，act2 的**只**有 ②，所以「act2 保留的 13 张」判定不变，
   * 加指令系统以前的对局逐字节不受影响。
   * @param {string} bandId
   */
  bandAllowed(bandId) {
    const b = this.band(bandId);
    if (!b) return false;
    if (Array.isArray(b.inactiveModeIdList) && b.inactiveModeIdList.length) {
      return !(this.modeId && b.inactiveModeIdList.includes(this.modeId));
    }
    const list = Array.isArray(b.modeTypeList) ? b.modeTypeList : null;
    if (!list) return true;
    return list.includes(this.isSolo ? 'SINGLE' : 'MULTI');
  }

  bandIds() {
    const bands = this.raw.bands && typeof this.raw.bands === 'object' ? this.raw.bands : {};
    return Object.keys(bands).filter((id) => this.bandAllowed(id)).sort((a, b) => numOr(bands[a].sortId, 99) - numOr(bands[b].sortId, 99) || (a < b ? -1 : 1));
  }

  startLp(bandId) {
    const b = this.band(bandId);
    return b && Number.isInteger(b.totalHp) && b.totalHp > 0 ? b.totalHp : this.defaultStartLp;
  }

  /**
   * The bonds a strategy's mechanic is built around (DESIGN §21.26): bands.json `bondIds`, written at build time by
   * shared/bandBonds.js from the band's own text and blackboards (潘格尼尼 → 拉特兰, 克莱门莎 → 阿戈尔, 玛恩纳 → 卡西米尔 …) —
   * the field the strategy draft's 本局禁用 mark reads too. Known bond ids in data order; [] for an unknown band, one tied to
   * no bond (华法琳, 阿米娅 …) or data without the field. The bot never picks a strategy tied to a bond the mode switches
   * off (bot.js botPickBand).
   * @param {string} bandId
   * @returns {string[]}
   */
  bandBondIds(bandId) {
    if (this._bandBonds.has(bandId)) return this._bandBonds.get(bandId);
    const listed = this.band(bandId)?.bondIds;
    const set = new Set(Array.isArray(listed) ? listed : []);
    const out = Object.freeze(this.bondIds.filter((id) => set.has(id)));
    this._bandBonds.set(bandId, out);
    return out;
  }

  /**
   * Placeable (hand) tokens a chess sends to the hand when placed on the board: [{ tokenId, count }] — its manually
   * deployable summons (tokens.json `placeable`: 医疗探机, 诅咒娃娃, 海嗣, 狼群, 流形, 爬行号·防护单元; user playtest #6)
   * that the chess makes under `loadout` ({ skillIndex } from shared/protocol.js resolveLoadout; absent ⇒ its default
   * skill): the owner variant's `sources` (`bySkill[skillIndex]` for a non-default skill) name a talent or a skill —
   * 赫默 / 巫恋 on S1 make no drone / doll. `count` = the summon's deploy limit (PRTS 卫戍协议/帮助 "根据召唤物部署数量
   * 上限（非初始持有量），发送等量召唤物至手牌区": 凯瑟琳 2 of her 3 devices).
   */
  placeableTokens(chessId, loadout = null) {
    const c = this.chess(chessId);
    if (!c || !Array.isArray(c.tokens)) return [];
    const out = [];
    for (const tid of c.tokens) {
      const t = this.token(tid);
      if (!t || t.kind !== 'summon' || t.placeable !== true) continue;
      const vs = t.variants && typeof t.variants === 'object' ? t.variants : {};
      const v = vs[chessId] ?? vs[String(chessId).replace(/_b$/, '_a')] ?? null;
      if (v) {
        const alt = loadout && Number.isInteger(loadout.skillIndex) && v.bySkill ? v.bySkill[loadout.skillIndex] : null;
        const src = Array.isArray(alt?.sources) ? alt.sources : Array.isArray(v.sources) ? v.sources : [];
        if (!src.includes('talent') && !src.includes('skill')) continue;
      }
      const count = posIntOr(v?.stats?.deployLimit, posIntOr(t.deployLimit, 1));
      out.push({ tokenId: tid, count: Math.min(count, 9) });
    }
    return out;
  }
}