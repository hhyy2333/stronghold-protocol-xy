// shared/diyBring.js — 选择自编 (CUSTOM_CHECK) 的「带入」步骤：从大厅编好的自选名册里，每阶挑 0–2 名带进本局。
// Pure ESM, shared by the server and the client. No Node APIs, no randomness.
//
// 官方（diyChessDict / shopLevelDisplayDataDict / constData.diyCharLimitForLevels，11-08 教程
// guide_auto_chess_mode_training_2_diy，PRTS 卫戍协议 2026-11-10）：名册 5 阶 6 个槽、6 阶 6 个槽；一局开始时每阶
// 带 0–2 名（合计至多 4 名）。所属核心盟约本局被禁的槽位不能选。没被带进去的干员不进本局商店。一个都不带 = 禁用自选。
// 没有这两个数据闸门的赛季不走这一步（盟约的四个版本）。
//
// 与 shared/diy.js 的分工：那边管「名册合法性」（room.diy，宽松丢弃）；这里管「本局带哪些」（g.diyBring，严格整份拒绝）。

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** 结构性上限：规程的 12 个槽位（shared/protocol.js DIY_LIMITS.slots 与它同一个数）。 */
export const DIY_BRING_MAX = 12;

/**
 * 每阶的带入上限；这份数据没有「选择自编」这一步时返回 null。
 * 两道闸门都要满足：`timers.enterSteps` 里有 `CUSTOM_CHECK`，且 `diyBringLimits` 是按 shop 阶层（5 / 6）编号的
 * 非负整数上限表（`constData.diyCharLimitForLevels`，规程是 `{"5":2,"6":2}`）。
 * @param {any} config data/config.json
 * @returns {Record<number, number>|null}
 */
export function diyBringLimitsOf(config) {
  const steps = config?.timers?.enterSteps;
  if (!Array.isArray(steps) || !steps.some((s) => s && s.step === 'CUSTOM_CHECK')) return null;
  const raw = config?.diyBringLimits;
  if (!isObj(raw)) return null;
  /** @type {Record<number, number>} */
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!/^[0-9]+$/.test(k) || !Number.isInteger(v) || v < 0 || v > DIY_BRING_MAX) continue;
    out[Number(k)] = v;
  }
  return Object.keys(out).length ? out : null;
}

/** 某一阶的上限；这份表没点名这一阶时返回 null。@param {Record<number, number>|null|undefined} limits */
export function diyBringCap(limits, tier) {
  if (!isObj(limits) || tier == null) return null;
  if (Object.prototype.hasOwnProperty.call(limits, tier) && Number.isInteger(limits[tier])) return limits[tier];
  const key = String(tier);
  if (Object.prototype.hasOwnProperty.call(limits, key) && Number.isInteger(limits[key])) return limits[key];
  return null;
}

/**
 * 严格校验一次「选择自编」确认。`slots` 是玩家带进来的槽位 id（空数组 = 禁用自选）。
 * 以下一律整份拒绝（不是丢弃）：不在名册里、重复、所属盟约本局被禁、认不出的阶、该阶超过上限。
 * @param {any} slots
 * @param {{ roster: Record<string, any>, banned: Iterable<string>, limits: Record<number, number>, tierOf: (id: string) => number|null }} ctx
 * @returns {{ ok: true, slots: string[] } | { error: 'BAD_MSG'|'BAD_TARGET', detail: string }}
 */
export function checkDiyBring(slots, { roster, banned, limits, tierOf }) {
  if (!Array.isArray(slots) || slots.length > DIY_BRING_MAX) return { error: 'BAD_MSG', detail: 'bad diy bring' };
  const bad = new Set(banned || []);
  const seen = new Set();
  /** @type {Record<number, number>} */
  const counts = {};
  /** @type {string[]} */
  const kept = [];
  for (const id of slots) {
    if (typeof id !== 'string' || !roster || !Object.prototype.hasOwnProperty.call(roster, id)) {
      return { error: 'BAD_TARGET', detail: 'not in roster' };
    }
    if (seen.has(id)) return { error: 'BAD_TARGET', detail: 'duplicate' };
    if (bad.has(id)) return { error: 'BAD_TARGET', detail: 'banned bond' };
    const tier = tierOf(id);
    const cap = diyBringCap(limits, tier);
    if (cap == null) return { error: 'BAD_TARGET', detail: 'tier' };
    counts[tier] = (counts[tier] || 0) + 1;
    if (counts[tier] > cap) return { error: 'BAD_TARGET', detail: 'cap' };
    seen.add(id);
    kept.push(id);
  }
  return { ok: true, slots: kept };
}

/**
 * [ASSUMED] 没选的座位带什么：按给定顺序（调用方传 `diySlotIds` 时即数据顺序）取每阶前 N 个合法槽位，直到上限。
 * 名册里每阶不超过上限时，这等于「把每个合法槽位都带上」—— 也就是这一步存在之前商店进的同一批人。空名册什么都不带。
 * @param {string[]} slotIds
 * @param {{ roster: Record<string, any>, banned: Iterable<string>, limits: Record<number, number>, tierOf: (id: string) => number|null }} ctx
 * @returns {string[]}
 */
export function defaultDiyBring(slotIds, { roster, banned, limits, tierOf }) {
  const bad = new Set(banned || []);
  /** @type {Record<number, number>} */
  const counts = {};
  /** @type {string[]} */
  const out = [];
  for (const id of Array.isArray(slotIds) ? slotIds : []) {
    if (!roster || !Object.prototype.hasOwnProperty.call(roster, id) || bad.has(id)) continue;
    const tier = tierOf(id);
    const cap = diyBringCap(limits, tier);
    if (cap == null) continue;
    counts[tier] = counts[tier] || 0;
    if (counts[tier] >= cap) continue;
    counts[tier] += 1;
    out.push(id);
  }
  return out;
}

/**
 * [ASSUMED] 机器人从它已有的名册里带什么：按「这名干员在本局还有几条盟约没被禁」（`rank(id).count`，多的优先）
 * 排，再按 `charId`，再按槽位 id。每阶至多上限。无随机。空名册的合成在服务端
 * （PlayerState.synthesizeBotRoster）；这里只决定从那份名册里带哪几个。
 * @param {string[]} slotIds
 * @param {{ roster: Record<string, any>, banned: Iterable<string>, limits: Record<number, number>,
 *   tierOf: (id: string) => number|null, rank: (id: string) => { count: number, charId: string } }} ctx
 * @returns {string[]}
 */
export function botPickDiy(slotIds, { roster, banned, limits, tierOf, rank }) {
  const bad = new Set(banned || []);
  const legal = [];
  for (const id of Array.isArray(slotIds) ? slotIds : []) {
    if (!roster || !Object.prototype.hasOwnProperty.call(roster, id) || bad.has(id)) continue;
    if (diyBringCap(limits, tierOf(id)) == null) continue;
    legal.push(id);
  }
  legal.sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (rb.count !== ra.count) return rb.count - ra.count;
    if (ra.charId < rb.charId) return -1;
    if (ra.charId > rb.charId) return 1;
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  });
  /** @type {Record<number, number>} */
  const counts = {};
  /** @type {string[]} */
  const out = [];
  for (const id of legal) {
    const tier = tierOf(id);
    const cap = diyBringCap(limits, tier);
    counts[tier] = counts[tier] || 0;
    if (counts[tier] >= cap) continue;
    counts[tier] += 1;
    out.push(id);
  }
  return out;
}
