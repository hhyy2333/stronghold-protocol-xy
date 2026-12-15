// server/match/regimenCommands.js — 策略指令（official act3 「策略技能的主动使用」）。
//
// 什么是「指令」：act3 起，每张策略（data/bands.json）除被动效果外还带一条**技能链**——
//   band.skillInfo  链首（本局开局就能用的那一条）
//   band.relatedSkills  整条链 {@link effectId: skill}
// 每条 skill 的字段逐字来自官方表（tools/act3-bands.mjs → build-data）：
//   skillType        PASSIVE（被动，不可主动使用）/ ACTIVE（可点/可拖拽使用）/ NONE（占位，未解锁）
//   skillCost        施放消耗（资金）
//   skillAvailType   ROUND_RESET（每回合 skillAvailCount 次）/ ALL_LIMIT（本场共 skillAvailCount 次）/ COOLDOWN（用后冷却 skillAvailCount 回合）
//   unlockType       解锁条件：band_skill_load（开局即有）/ _by_round / _by_shop_lv / _by_coin_cost / _by_bond_act_count
//   unlockEffectId   满足条件后链上的下一条（同一策略逐级升级，次数/效果都变）
//   targetType       NO_TARGET / COMMON_CHESS / SHOP_SLOT / MAP_TILE（+ targetFilterType）
//
// 本文件是**引擎侧**那一半：解析当前指令（current）、算出客户端要显示的状态（commandView）、
// 受理一条指令（useRegimenCommand）。战斗侧那一半在 server/sim/content/regimenCommands.js——它只读
// player.battleInput.regimenCommands（marks）并把效果装到战斗里，不碰备战状态。
//
// 状态挂在 PlayerState.regimenCommand = { bandId, effectId, round, roundUses, totalUses, cooldownUntil,
// costBonus, costReduction, discounts, marks, extraTraits, heals, lastPrepEnd }，全部进快照（Match snapshot），
// 所以断线重连、观战、审计读到的都是同一份。

import { PHASE, ERR } from '../../shared/constants.js';
import { OK, fail } from './player/common.js';

/** 这一条 buff key 是「指令实际做的事」（会改备战状态）。 */
export const ACTION_KEYS = new Set([
  'skill_next_equip_buy_discount', 'skill_transform_char_same_tier',
  'skill_copy_char_with_equip', 'skill_upgrade_char', 'skill_gain_gold_cd_by_gold',
  'skill_trigger_garr_event', 'skill_garr_event_extra_exec', 'skill_sell_char_bond_layer',
  'skill_refresh_shop_high_tier', 'skill_refresh_shop_board_char', 'skill_change_shop_equip',
  'skill_gain_all_shop_char', 'skill_remove_gain_bond_char', 'skill_refresh_shop_bond_char',
  'skill_gain_bond_char', 'skill_act_bond_grow_garr_cnt', 'skill_transform_char_up_tier',
  'skill_drop_hp_to_low_gain_coin', 'skill_take_shop_char',
  'skill_mark_char_inst_tag', 'skill_mark_pos_grow_use_cnt', 'skill_add_pos_effect_enemy',
  'skill_mark_shop_equip_tag', 'skill_layer_limit_grow_round',
]);

/** 只改「怎么算价/怎么算次数」的 buff key（不是动作本身，但要让指令可用）。 */
export const BUFF_MODIFIERS = new Set([
  'skill_cost_round_grow_reset_on_use', 'skill_cost_grow_per_use',
  'skill_cost_reduce_on_buy_bond', 'auto_chess_effect_replace', 'promote_equip_extra_award',
]);

/** 这些指令会重掷调度中心：先确认商店赔率模型在（否则重掷出来的分布不对）。 */
export const ORDINARY_REFRESH_COMMANDS = new Set([
  'skill_refresh_shop_high_tier', 'skill_refresh_shop_board_char', 'skill_refresh_shop_bond_char',
]);

const int = (n, d = 0) => (Number.isFinite(Number(n)) ? Math.trunc(Number(n)) : d);
const params = (b) => ({ ...(b.bb || {}), ...(b.bbStr || {}) });

/** 这名玩家这一局用的策略记录（没有 / 非本局策略 ⇒ null）。 */
function bandOf(ps) {
  const band = ps?.bandId ? ps.gd.band(ps.bandId) : null;
  return band || null;
}

/** 解锁条件是否满足（官方四个 unlockType，逐字照表）。 */
function unlocked(ps, skill) {
  const p = skill.unlockParam || [];
  switch (skill.unlockType) {
    case 'band_skill_load': return true;
    case 'band_skill_load_by_round': return ps.m.round >= int(p[0], Infinity);
    case 'band_skill_load_by_shop_lv': return ps.shop.level >= int(p[0], Infinity);
    case 'band_skill_load_by_coin_cost': return ps.stats.gold >= int(p[0], Infinity);
    case 'band_skill_load_by_bond_act_count': return (ps.bonds[p[0]]?.count || 0) >= int(p[1], Infinity) && !!ps.bonds[p[0]]?.active;
    default: return false;
  }
}

/**
 * 当前生效的那一条指令（链上走得最远、且解锁的那一条），含它解析出来的效果与本次消耗。
 *
 * 为什么状态是懒建的：开局没有 skillInfo 的策略（act2 的 40 张）永远走不到这里，
 * 因此它们的行为与加指令系统之前**逐字节一致**（不写 regimenCommand 字段，快照也不变）。
 * @param {import('./PlayerState.js').PlayerState} ps
 * @returns {{ band: object, state: object, skill: object, effect: object, buffs: object[], cost: number } | null}
 */
export function current(ps) {
  const band = bandOf(ps);
  if (!band?.skillInfo) {
    // 换到一张没有指令的策略（或这一局从来就没有）时，清掉上一张留下的状态：
    // 否则 regimenCommand.bandId 还指着旧策略，commandView 会拿旧的 effectId 去 relatedSkills 里找，
    // 运气好返回 null，运气不好就露一条别的策略的指令给玩家。字段本身要**删掉**（不是置 null），
    // 这样快照 / 帧 / 审计看到的是「这张策略没有指令」，与加指令系统之前的形状一致。
    if (ps.regimenCommand !== undefined) delete ps.regimenCommand;
    return null;
  }
  let s = ps.regimenCommand;
  if (!s || s.bandId !== ps.bandId) {
    s = ps.regimenCommand = {
      bandId: ps.bandId, effectId: band.skillInfo.effectId,
      round: ps.m.round, roundUses: 0, totalUses: 0, cooldownUntil: 0,
      costBonus: 0, costReduction: 0, discounts: [], marks: [], extraTraits: [], heals: [], lastPrepEnd: -1,
    };
  }
  if (s.round !== ps.m.round) {
    s.round = ps.m.round;
    s.roundUses = 0;
    // 指令打下的标记按回合失效；persistent（寻宝人的宝藏地块）留到战斗结算
    s.marks = s.marks.filter((m) => m.persistent || m.round >= ps.m.round);
    s.extraTraits = s.extraTraits.filter((m) => m.round >= ps.m.round);
    s.heals = s.heals.filter((m) => m.round >= ps.m.round);
  }
  const skillOf = (id) => {
    if (!id) return null;
    const own = id === band.skillInfo?.effectId ? band.skillInfo : null;
    const rel = band.relatedSkills?.[id];
    const skill = rel || own;
    if (skill?.effectId === id) return skill;
    // 「追随者们」band_random：指令可以被换成**别的策略**的那一条（gain_band_skill_from_pool_in_prep），
    // 那条不在本策略的 relatedSkills 里 —— 于是要到全局表里按 effectId 找它自己的 skillInfo。
    // 只有 band_random 这种「替换」才会走到这里；其余策略的链仍只认自己的表（不改变旧行为）。
    const gd = ps.gd;
    if (!gd || typeof gd.bandIds !== 'function' || typeof gd.band !== 'function') return null;
    for (const bandId of gd.bandIds()) {
      const other = gd.band(bandId);
      const hit = other?.skillInfo?.effectId === id ? other.skillInfo : other?.relatedSkills?.[id];
      if (hit?.effectId === id) return hit;
    }
    return null;
  };
  let skill = skillOf(s.effectId);
  if (!skill) return null;
  // 逐级解锁：条件满足就沿 unlockEffectId 走到下一条（次数/效果/消耗一起换）
  const seen = new Set();
  while (skill.unlockEffectId && !seen.has(skill.effectId) && unlocked(ps, skill)) {
    seen.add(skill.effectId);
    const next = skillOf(skill.unlockEffectId);
    if (!next) break;
    skill = next;
    s.effectId = skill.effectId;
  }
  const effect = ps.gd.effect(skill.effectId);
  const buffs = effect?.buffs || [];
  const cost = Math.max(0, int(skill.skillCost) + s.costBonus - s.costReduction);
  return { band, state: s, skill, effect, buffs, cost };
}

/**
 * 「追随者们」band_random 的 `gain_band_skill_from_pool_in_prep {choice_event: skill_change_2}` 用的候选池：
 * 当前模式里**可主动使用**（skillType ACTIVE）的其它策略指令，去掉自己当前这一条、去掉会自引的
 * （`gain_band_skill_from_pool_in_prep` / `equip_destory_skill_pool` —— 否则选了它又会再开一次选择）。
 *
 * 口径照参考实现 `regimenCommandChoices.js` 的 REGIMEN_COMMAND_CHOICE_POLICY：
 * 只用「当前模式里可用、且是开局就能用的主动指令」，均匀不重复抽样，排除当前那条。
 * @param {import('./PlayerState.js').PlayerState} ps
 * @returns {any[]} { kind: 'command', id, effectId, name, desc, descRaw, iconId, bandId }
 */
export function commandChoiceCandidates(ps) {
  const gd = ps?.gd;
  if (!gd || typeof gd.band !== 'function' || typeof gd.effect !== 'function') return [];
  const ids = typeof gd.bandIds === 'function' ? gd.bandIds() : Object.keys(gd.raw?.bands || {});
  const modeId = gd.modeId || ps.m?.modeId;
  const modeType = gd.isSolo === true || gd.mode?.type === 'SINGLE' ? 'SINGLE' : 'MULTI';
  const now = current(ps);
  const mine = now?.skill?.effectId ?? null;
  const RECURSIVE = new Set(['gain_band_skill_from_pool_in_prep', 'equip_destory_skill_pool']);
  const seen = new Set();
  const out = [];
  for (const bandId of ids) {
    const band = gd.band(bandId);
    if (!band) continue;
    if (Array.isArray(band.modeTypeList) && !band.modeTypeList.includes(modeType)) continue;
    if (Array.isArray(band.inactiveModeIdList) && band.inactiveModeIdList.includes(modeId)) continue;
    // 只有 skillInfo 是 ACTIVE 的才有「一条能替换进来的指令」
    const sk = band.skillInfo;
    if (!sk || sk.skillType !== 'ACTIVE' || typeof sk.effectId !== 'string') continue;
    if (sk.effectId === mine || seen.has(sk.effectId)) continue;
    const eff = gd.effect(sk.effectId);
    if (!eff || eff.effectType !== 'BAND_SKILL') continue;
    if (eff.skillInfo?.effectType === 'PASSIVE') continue;
    if ((eff.buffs || []).some((b) => RECURSIVE.has(b.key))) continue;
    seen.add(sk.effectId);
    out.push({
      kind: 'command', id: sk.effectId, effectId: sk.effectId,
      name: eff.name || band.effectName || band.name || sk.effectId,
      desc: eff.desc || '', descRaw: eff.descRaw || null,
      iconId: band.iconId || null, bandId,
    });
  }
  return out;
}

/**
 * 把当前指令换成 `effectId`（「追随者们」的替换动作）。
 *
 * 整个 state **重建**而不是原地改：上一条指令的回合次数、冷却、消耗修正、标记、排队中的给予都不能漏到新指令上
 * （参考实现 applyRegimenCommandChoice 的注释同一条理由）。
 * @param {import('./PlayerState.js').PlayerState} ps @param {string} effectId
 */
export function applyCommandChoice(ps, effectId) {
  const ok = commandChoiceCandidates(ps).some((c) => c.effectId === effectId);
  if (!ok) return fail(ERR.BAD_TARGET);
  ps.regimenCommand = {
    bandId: ps.bandId, effectId,
    round: ps.m.round, roundUses: 0, totalUses: 0, cooldownUntil: 0,
    costBonus: 0, costReduction: 0, discounts: [], marks: [], extraTraits: [], heals: [], lastPrepEnd: -1,
  };
  ps.dirty();
  return OK;
}

/**
 * 客户端要显示的指令状态（m.private.command）。没有可主动使用的指令时返回 null（帧里就不出现这一格）。
 * @param {import('./PlayerState.js').PlayerState} ps
 */
export function commandView(ps) {
  const c = current(ps);
  if (!c) return null;
  const { state: s, skill: sk, effect, buffs, cost } = c;
  if (sk.skillType === 'PASSIVE') return null;
  const unsupported = buffs.filter((b) => !ACTION_KEYS.has(b.key) && !BUFF_MODIFIERS.has(b.key)).map((b) => b.key);
  const active = sk.skillType === 'ACTIVE';
  let remaining = null;
  if (sk.skillAvailType === 'ROUND_RESET') remaining = Math.max(0, int(sk.skillAvailCount) - s.roundUses);
  if (sk.skillAvailType === 'ALL_LIMIT') remaining = Math.max(0, int(sk.skillAvailCount) - s.totalUses);
  const cooldown = Math.max(0, s.cooldownUntil - ps.m.round);
  let reason = '';
  if (!active) reason = effect?.desc?.split('\n')[1] || '指令尚未解锁';
  else if (unsupported.length || !buffs.some((b) => ACTION_KEYS.has(b.key))) reason = '此指令效果尚未接通';
  else if (!ps.alive) reason = '已淘汰';
  else if (ps.m.phase !== PHASE.PREP || ps.ready) reason = '休整期且未就绪时可使用';
  else if (ps.personalChoice) reason = '请先完成当前选择';
  else if (sk.isUnusableAtSpecialRecruit && ps.offers.length) reason = '请先完成特殊征召';
  else if (remaining === 0) reason = sk.skillAvailType === 'ALL_LIMIT' ? '本场次数已用完' : '本回合次数已用完';
  else if (cooldown) reason = `冷却中：还需${cooldown}回合`;
  else if (ps.funds < cost) reason = '资金不足';
  return {
    effectId: sk.effectId,
    // 官方形态的说明卡要写「哪个策略 / 哪条指令」，所以两个名字一起下发
    bandId: c.band.bandId,
    bandName: c.band.name,
    name: effect?.name || c.band.effectName || c.band.name,
    desc: effect?.desc || c.band.desc,
    skillType: sk.skillType,
    targetType: sk.targetType || 'NO_TARGET',
    targetFilterType: sk.targetFilterType || null,
    targetTip: sk.targetTip || null,
    cost, available: !reason, remaining, cooldown,
    uses: { round: s.roundUses, total: s.totalUses },
    reason, unsupported,
  };
}

// =====================================================================================================
// 目标选择
//
// 官方 targetType 四个：
//   NO_TARGET    点了就生效
//   COMMON_CHESS 选一名我方干员（targetFilterType 'CHAR' / 'GOLD' 等过滤）
//   SHOP_SLOT    选调度中心的一格（targetFilterType 'EQUIP' ⇒ 装备格）
//   MAP_TILE     选一块己方战场地块（targetFilterType 'PASSABLE' / 'PASSABLE_AND_BUILDABLE'）
// 目标不合法一律 fail(ERR.BAD_TARGET, 中文细节)，与其它意图同一条口径。

const badTarget = (detail) => fail('BAD_TARGET', detail);

/**
 * 解析一条指令的目标。
 * @returns {{ piece?: object, loc?: object, slot?: object, slotIndex?: number, row?: number, col?: number } | { error: object }}
 */
function targetOf(ps, skill, msg) {
  if (skill.targetType === 'COMMON_CHESS') {
    const loc = ps.find(msg.uid);
    if (!loc || loc.piece.kind !== 'chess' || loc.area === 'equipped') return { error: badTarget('请选择我方干员') };
    return { piece: loc.piece, loc };
  }
  if (skill.targetType === 'SHOP_SLOT') {
    const slot = Number.isInteger(msg.slot) ? ps.shop.slots[msg.slot] : null;
    const wantEquip = skill.targetFilterType === 'EQUIP';
    if (!slot || slot.sold) return { error: badTarget(wantEquip ? '请选择调度中心中的装备' : '请选择调度中心中的干员') };
    if (wantEquip ? slot.kind !== 'item' : slot.kind !== 'chess') return { error: badTarget(wantEquip ? '请选择调度中心中的装备' : '请选择调度中心中的干员') };
    return { slot, slotIndex: msg.slot };
  }
  if (skill.targetType === 'MAP_TILE') {
    const { row, col } = msg;
    if (!Number.isInteger(row) || !Number.isInteger(col)) return { error: badTarget('请选择己方战场地块') };
    // 地块类指令（妮芙 溃心领域 / 寻宝人 宝藏探机）画在**己方战场**上，判据与「能不能站人」无关 ——
    // 它只要一个本局部署场里的合法地块，所以只查部署图（deployMap）在不在，不查干员的站位规则（_legal 需要 piece）。
    const map = ps.deployMap ? ps.deployMap() : null;
    const key = `${row},${col}`;
    if (map && typeof map.get === 'function' && !map.get(key)) return { error: badTarget('请选择己方战场地块') };
    return { row, col };
  }
  return {};
}

// =====================================================================================================
// 动作（每个 buff key 一条「先校验、再执行」的 plan）
//
// 一律先返回 plan（计划），由 useRegimenCommand 统一扣费后执行 —— 这样「扣了钱但没生效」不会发生：
// plan 是纯校验，返回非函数就是拒绝；执行阶段返回 false 时整笔回滚（费用、冷却、计数）。

/** 按当前商店等级与条件从卡池重抽一名干员（bond / tier / filter 可组合）。 */
function rollChess(ps, opts = {}) {
  const { bond, filter, ...rest } = opts;
  return ps.mainPool().roll(ps.m.rngMeta, {
    maxTier: ps.shop.level, ...rest,
    extra: typeof ps.diyStockEntries === 'function' ? ps.diyStockEntries() : null,
    filter: (id) => (!bond || ps.gd.chess(id)?.bonds?.includes(bond)) && (!filter || filter(id)),
  });
}

/** 调度中心的一格（普通商品）。 */
const shopSlotOf = (ps, id) => ({ kind: 'chess', id, basePrice: ps.gd.chessPrice(id), frozen: ps.shop.frozen, sold: false });

/** 调度中心里的干员格 [slot, index]。 */
const shopChars = (ps) => ps.shop.slots.map((s, i) => [s, i]).filter(([s]) => s?.kind === 'chess' && !s.sold);

/** 手上 / 场上所有干员格的 uid → 该格的当前格数（用于判断会不会撑爆手牌）。 */
function canTake(ps, n) {
  return typeof ps.handFreeSlots === 'function' ? ps.handFreeSlots() >= n : true;
}

/**
 * 这条 buff 的执行计划。
 * @returns {(() => any) | { error: object }}
 */
function commandPlan(ps, c, b, target) {
  const p = params(b);
  const s = c.state;
  const piece = target.piece;
  switch (b.key) {
    // ---------------------------------------------------------------- 天空盒 内部货源
    case 'skill_next_equip_buy_discount':
      return () => s.discounts.push({ remaining: Math.max(1, int(p.times, 1)), amount: Math.max(0, int(p.count, 1)) });

    // ---------------------------------------------------------------- 小贾斯汀 私募基金
    case 'skill_gain_gold_cd_by_gold': {
      const low = Math.max(0, int(p.mingold));
      const high = Math.max(low, int(p.maxgold, low));
      const n = low + Math.floor(ps.m.rngMeta() * (high - low + 1));
      return () => { ps.addFunds(n, { reason: 'regimen-command' }); s.cooldownUntil = ps.m.round + n; };
    }

    // ---------------------------------------------------------------- 风丸 纸片替身
    case 'skill_transform_char_same_tier': {
      const id = rollChess(ps, { tier: ps.gd.tierOf(target.slot.id) });
      if (!id) return badTarget('对应等阶干员池已空');
      return () => { ps.shop.slots[target.slotIndex] = shopSlotOf(ps, id); ps.dirty(); };
    }

    // ---------------------------------------------------------------- 夕 幻画为真
    case 'skill_copy_char_with_equip': {
      if (!canTake(ps, 1)) return fail('HAND_FULL');
      const id = piece.id;
      const items = (piece.items || []).map((it) => it.id);
      return () => {
        for (const itemId of items) ps.acquireItem(itemId, { source: 'regimen-command', requirePool: false, silent: true });
        const got = ps.acquireChess(id, { source: 'regimen-command' });
        if (!got) return false;
        // 复制来的装备挂到复制的干员身上（官方「复制其身上的装备」）
        const fresh = ps.find(got.uid);
        if (fresh) for (const itemId of items) { const it = ps.itemPieces().find((x) => x.id === itemId && !ps.find(x.uid)?.holder); if (it) ps.equip(it.uid, got.uid, null); }
        return true;
      };
    }

    // ---------------------------------------------------------------- 缪尔赛思 至纯凝结
    case 'skill_upgrade_char':
      if (ps.gd.isGolden(piece.id) || !ps.gd.goldenIdOf(piece.id)) return badTarget('只能选择可以晋升的普通干员');
      return () => {
        if (!ps.promote(piece)) return false;
        ps.m.dispatch(ps, 'onMerge', { kind: 'chess', piece, baseId: ps.gd.baseIdOf(piece.id), consumed: [], area: target.loc?.area || null, source: 'regimen-command', promotion: true });
        return true;
      };

    // ---------------------------------------------------------------- 铃兰 御守之力 / 苏苏洛 强制休整
    case 'skill_trigger_garr_event':
    case 'skill_garr_event_extra_exec': {
      const gs = (ps.gd.chess(piece.id)?.garrisonIds || []).map((id) => ps.gd.garrison(id));
      if (!gs.some((g) => g?.eventType === p.event && ps.m.dispatcher.registry.get(`garrison:${g.effectKey}`))) return badTarget('该干员没有可触发的对应特质');
      if (b.key === 'skill_trigger_garr_event') return () => {
        for (let n = 0; n < Math.max(1, int(p.count, 1)); n++) ps.m.dispatcher.triggerGarrisons(ps, piece, p.event, { triggeredBy: c.skill.effectId });
      };
      return () => s.extraTraits.push({ round: ps.m.round, uid: piece.uid, event: p.event, count: Math.max(1, int(p.count, 1)) });
    }

    // ---------------------------------------------------------------- 三船光平 东之极道
    case 'skill_sell_char_bond_layer': {
      const tier = ps.gd.tierOf(piece.id);
      const bonds = Object.entries(ps.bonds).filter(([, v]) => v.active).map(([id]) => id);
      return () => {
        const result = ps.sell(piece.uid);
        if (!result || result.error) return false;
        for (const id of bonds) ps.addLayers(id, tier, { requireActive: true, reason: c.skill.effectId });
        return true;
      };
    }

    // ---------------------------------------------------------------- 但书 条文修正
    case 'skill_act_bond_grow_garr_cnt': {
      const bonds = (ps.gd.chess(piece.id)?.bonds || []).filter((id) => ps.bonds[id]?.active);
      if (!bonds.length) return badTarget('该干员没有已激活的盟约');
      const n = Math.min(int(p.max_count, Infinity), int(p.initial_count) + int(p.delta_count) * s.totalUses);
      return () => { for (const id of bonds) ps.addLayers(id, n, { requireActive: true, reason: c.skill.effectId }); };
    }

    // ---------------------------------------------------------------- 昆图斯 不稳定要素
    case 'skill_transform_char_up_tier': {
      const tier = Math.min(6, ps.gd.tierOf(piece.id) + 1);
      const id = rollChess(ps, { tier });
      if (!id) return badTarget('目标等阶干员池已空');
      return () => !!ps.transformChess(piece, id);
    }

    // ---------------------------------------------------------------- 歌蕾蒂娅 / 焰尾 / 车尔尼 / 怒潮凛冬
    case 'skill_gain_bond_char': {
      const count = Math.max(1, int(p.count, 1));
      const ids = Array.from({ length: count }, () => rollChess(ps, { bond: p.bond }));
      if (ids.some((id) => !id)) return badTarget('对应盟约的干员池已空');
      return () => {
        let ok = 0;
        for (const id of ids) if (ps.acquireChess(id, { source: 'regimen-command' })) ok++;
        return ok > 0;
      };
    }

    // ---------------------------------------------------------------- 望 黑白相易 / 引星棘刺 出航时刻
    case 'skill_remove_gain_bond_char': {
      const oldId = target.slot?.id || piece.id;
      const id = rollChess(ps, { bond: p.bond, maxTier: ps.gd.tierOf(oldId) });
      if (!id) return badTarget('对应等阶盟约干员池已空');
      if (p.in_shop) return () => { ps.shop.slots[target.slotIndex] = shopSlotOf(ps, id); ps.dirty(); };
      return () => !!ps.transformChess(piece, id);
    }

    // ---------------------------------------------------------------- 拜松 打包速递 / 琳琅诗怀雅 最佳品味
    case 'skill_gain_all_shop_char':
    case 'skill_take_shop_char': {
      const slots = shopChars(ps).map(([slot]) => slot);
      if (!slots.length) return badTarget('调度中心没有可获得的干员');
      const take = b.key === 'skill_take_shop_char';
      const selected = take ? [...slots].slice(0, Math.max(1, int(p.count, 1))) : slots;
      return () => {
        // 先把选中格标成已售，避免获得时的特质钩子把它再买一次
        for (const slot of selected) slot.sold = true;
        let ok = 0;
        for (const slot of selected) if (ps.acquireChess(slot.id, { source: 'regimen-command' })) ok++;
        return ok > 0;
      };
    }

    // ---------------------------------------------------------------- 雅拉 / 渡桥 / 杜遥夜 的特殊刷新
    case 'skill_refresh_shop_high_tier':
    case 'skill_refresh_shop_bond_char':
    case 'skill_refresh_shop_board_char': {
      const ids = [];
      if (b.key === 'skill_refresh_shop_board_char') {
        const boardBases = new Set([...ps.board.values()].filter((v) => v.kind === 'chess').map((v) => ps.gd.baseIdOf(v.id)));
        const count = ps.gd.shopSlots(ps.shop.level).chess;
        for (let i = 0; i < count; i++) { const id = rollChess(ps, { filter: (x) => boardBases.has(ps.gd.baseIdOf(x)) }); if (id) ids.push(id); }
      } else {
        const opts = b.key === 'skill_refresh_shop_high_tier'
          ? { tier: Math.min(6, ps.shop.level + Math.max(1, int(p.lv_up, 1))) }
          : { bond: p.bond };
        for (let i = 0; i < Math.max(1, int(p.count, 1)); i++) { const id = rollChess(ps, opts); if (id) ids.push(id); }
      }
      if (!ids.length) return badTarget('没有满足本次特殊刷新的干员');
      return () => {
        ps.rollShop({ keepFrozen: false });
        for (let i = 0; i < Math.min(ids.length, ps.shop.layout.chess); i++) ps.shop.slots[i] = shopSlotOf(ps, ids[i]);
        ps.stats.refreshes++;
        ps.round.refreshes++;
        ps.m.dispatch(ps, 'onRefresh', { slots: ps.shop.slots, free: c.cost === 0, price: c.cost, command: true });
        return true;
      };
    }

    // ---------------------------------------------------------------- Mechanist 精巧设计
    case 'skill_change_shop_equip': {
      const id = ps.m.rollItemId ? ps.m.rollItemId(ps, ps.shop.level) : ps.m.itemPool.rollItem(ps.m.rngShop, ps.shop.level);
      if (!id) return badTarget('装备池已空');
      const i = ps.shop.slots.findIndex((slot) => slot?.kind === 'item');
      if (i < 0) return badTarget('调度中心当前没有装备栏位');
      return () => { ps.shop.slots[i] = { kind: 'item', id, basePrice: ps.gd.itemPrice(id), sold: false, frozen: ps.shop.frozen }; ps.dirty(); };
    }

    // ---------------------------------------------------------------- 信仰搅拌机 献身护卫
    case 'skill_drop_hp_to_low_gain_coin': {
      const others = [...ps.m.players.values()].filter((v) => v.alive && v.playerId !== ps.playerId && v.lp < ps.lp).sort((a, b) => a.lp - b.lp);
      const mate = others[0];
      if (!mate) return badTarget('没有目标生命值更低的队友');
      const loss = ps.lp - mate.lp;
      return () => {
        ps.lp = mate.lp;
        ps.addFunds(Math.min(loss, Math.max(0, int(p.max_count, 10))), { reason: c.skill.effectId });
        s.heals.push({ round: ps.m.round, playerId: mate.playerId, amount: loss });
        ps.m.markPublic();
        return true;
      };
    }

    // ---------------------------------------------------------------- 标记类（战斗开始才生效）
    case 'skill_mark_char_inst_tag':
    case 'skill_mark_pos_grow_use_cnt':
    case 'skill_add_pos_effect_enemy':
    case 'skill_mark_shop_equip_tag':
    case 'skill_layer_limit_grow_round': {
      if (b.key === 'skill_mark_char_inst_tag' && p.cond === 'gold' && ps.gd.isGolden(piece.id)) return badTarget('请选择普通干员');
      if (b.key === 'skill_mark_shop_equip_tag') {
        const rec = ps.gd.item(target.slot.id);
        if (rec?.duration === 0 || rec?.destroyOnEquip || rec?.isConsumable) return badTarget('不能选择装备时销毁的装备');
      }
      const mark = {
        id: `regimen:${ps.playerId}:${ps.m.round}:${s.totalUses + 1}:${s.marks.length}`,
        round: ps.m.round, persistent: b.key === 'skill_add_pos_effect_enemy',
        type: b.key, effectId: c.skill.effectId, bb: { ...(b.bb || {}) }, bbStr: { ...(b.bbStr || {}) },
        ...(piece ? { uid: piece.uid } : {}),
        ...(target.row != null ? { row: target.row, col: target.col } : {}),
        ...(target.slot ? { itemId: target.slot.id } : {}),
      };
      return () => { s.marks.push(mark); if (b.key === 'skill_mark_shop_equip_tag') target.slot.sold = true; ps.dirty(); return true; };
    }

    default: return badTarget(`尚未接通指令效果：${b.key}`);
  }
}


// =====================================================================================================
// 使用入口（C2S 'g.command'）

/**
 * 受理一条策略指令（official act3 「策略技能的主动使用」）。
 *
 * 顺序是**先校验、再扣费、再执行、最后回滚兜底**：
 *   1. 阶段/就绪/淘汰/次数/冷却/资金 —— 任一不满足都点名拒绝（reason 给玩家看得懂的中文）；
 *   2. 目标解析（targetOf）—— 不合法就拒绝，绝不扣费；
 *   3. 每个动作键各出一条 plan（纯校验）—— 任一条校验失败就整体拒绝，绝不扣费；
 *   4. 扣费 → 执行各 plan → 结算计数 / 价格修正；
 *   5. 执行中任何一条返回 false 就**整笔回滚**（资金、累计花费、冷却），并回一句「指令未能完成」。
 *
 * @param {import('./PlayerState.js').PlayerState} ps
 * @param {{ uid?: string, slot?: number, row?: number, col?: number }} msg
 */
export function useRegimenCommand(ps, msg = {}) {
  const gate = typeof ps._gate === 'function' ? ps._gate() : null;
  if (gate) return gate;
  const c = current(ps);
  const view = commandView(ps);
  if (!c || !view) return badTarget('当前策略没有主动指令');
  if (!view.available) return fail(ps.funds < view.cost ? 'NO_FUNDS' : 'BAD_TARGET', view.reason);
  const target = targetOf(ps, c.skill, msg);
  if (target.error) return target.error;
  const plans = [];
  for (const b of c.buffs.filter((x) => ACTION_KEYS.has(x.key))) {
    const plan = commandPlan(ps, c, b, target);
    if (typeof plan !== 'function') return plan;
    plans.push(plan);
  }
  if (!plans.length) return badTarget('此指令没有可执行的效果');
  const before = { funds: ps.funds, gold: ps.stats.gold, spent: ps.round.spent, cooldown: c.state.cooldownUntil };
  if (!ps.spend(c.cost)) return fail('NO_FUNDS');
  if (c.skill.skillAvailType === 'COOLDOWN') c.state.cooldownUntil = ps.m.round + Math.max(0, int(c.skill.skillAvailCount));
  let failed = false;
  for (const plan of plans) {
    let result;
    try { result = plan(); } catch (e) { ps.m.log?.error?.('[command] plan threw', e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e); result = false; }
    if (result === false || result === null || (result && result.error)) { failed = true; break; }
  }
  if (failed) {
    ps.funds = before.funds;
    ps.stats.gold = before.gold;
    ps.round.spent = before.spent;
    c.state.cooldownUntil = before.cooldown;
    ps.recompute();
    return badTarget('指令未能完成，请调整整备区后重试');
  }
  c.state.roundUses++;
  c.state.totalUses++;
  // 价格修正类 buff：用一次 +costBonus，买对应盟约时 -costReduction
  for (const b of c.buffs) {
    if (b.key === 'skill_cost_grow_per_use') c.state.costBonus += Math.max(0, int(params(b).count, 1));
    if (b.key === 'skill_cost_round_grow_reset_on_use' || b.key === 'skill_cost_reduce_on_buy_bond') c.state.costReduction = 0;
  }
  ps._afterSpend(c.cost, 'regimen-command');
  ps.recompute();
  return OK;
}

/**
 * 备战侧的钩子：指令自己要读的几个时机（打折、买后计数、休整期结束结算）。
 * 由 PlayerState 的既有 dispatch 入口调用（server/match/effectsMeta.js 之后），不另开事件总线。
 * @param {import('./PlayerState.js').PlayerState} ps
 * @param {string} hook
 * @param {any} ev
 */
export function regimenCommandHook(ps, hook, ev) {
  const c = current(ps);
  if (!c) return;
  const s = c.state;
  if (hook === 'onPrice' && ev.kind === 'item') {
    const discount = s.discounts.filter((d) => d.remaining > 0).reduce((n, d) => n + d.amount, 0);
    ev.price = Math.max(0, (Number(ev.price) || 0) - discount);
  }
  if (hook === 'onBuy') {
    if (ev.kind === 'item') for (const d of s.discounts) if (d.remaining > 0) d.remaining--;
    for (const b of c.buffs) {
      if (b.key === 'skill_cost_reduce_on_buy_bond' && ev.kind === 'chess' && ps.gd.chess(ev.slot?.id)?.bonds?.includes(params(b).bond)) {
        s.costReduction += Math.max(0, int(params(b).count, 1));
      }
    }
  }
  if (hook === 'onBattleResult') {
    // 寻宝人的宝藏：战斗结算给出 consumedTreasures 后，对应的地块标记失效
    const results = [ev.result, ev.unite, ...(ev.uniteResults || [])].filter(Boolean);
    const consumed = new Set();
    for (const result of results) {
      for (const id of result.consumedTreasures || []) if (typeof id === 'string') consumed.add(id);
      for (const id of result.perPlayer?.[ps.playerId]?.consumedTreasures || []) if (typeof id === 'string') consumed.add(id);
    }
    if (consumed.size) s.marks = s.marks.filter((m) => !consumed.has(m.id));
  }
  if (hook === 'onPrepEnd' && s.lastPrepEnd !== ps.m.round) {
    s.lastPrepEnd = ps.m.round;
    for (const b of c.buffs) if (b.key === 'skill_cost_round_grow_reset_on_use') s.costReduction += Math.max(0, int(params(b).delta, 1));
    // 苏苏洛 强制休整：本回合记下的「休整期结束时再触发一次」
    const extra = s.extraTraits.filter((m) => m.round === ps.m.round);
    s.extraTraits = s.extraTraits.filter((m) => m.round !== ps.m.round);
    for (const m of extra) {
      const piece = ps.find(m.uid)?.piece;
      if (piece?.kind === 'chess') for (let i = 0; i < m.count; i++) ps.m.dispatcher.triggerGarrisons(ps, piece, m.event, { triggeredBy: c.skill.effectId });
    }
    // 信仰搅拌机 献身护卫：休整期结束时把等额目标生命还给那位队友
    const heals = s.heals.filter((m) => m.round === ps.m.round);
    s.heals = s.heals.filter((m) => m.round !== ps.m.round);
    for (const m of heals) {
      const mate = ps.m.players.get(m.playerId);
      if (mate?.alive) { mate.lp += m.amount; mate.dirty?.(); ps.m.markPublic(); }
    }
  }
}

/**
 * 这场战斗要装的指令标记（→ player.battleInput.regimenCommands，战斗侧 server/sim/content/regimenCommands.js 读它）。
 *
 * 读的是**发起战斗那一刻**的状态，不是使用指令的那一刻：消解空间要「整备区最右侧干员」，
 * 而玩家在休整期里还会继续调位，所以每次组装 battleInput 都要重新取一次。
 * @param {import('./PlayerState.js').PlayerState} ps
 */
export function regimenCommandInput(ps) {
  const c = current(ps);
  if (!c) return null;
  const marks = c.state.marks
    .filter((m) => m.persistent || m.round === ps.m.round)
    .map((m) => {
      const mark = { ...m };
      // 消解空间（Misery）：替代者是「整备区最右侧的那名干员」，取组装输入时的实时状态
      if (mark.bbStr?.tag === 'eff_band22') {
        const replacement = [...ps.hand].reverse().find((v) => v?.kind === 'chess');
        mark.replacement = replacement ? {
          uid: replacement.uid, kind: 'chess', chessId: replacement.id,
          items: (replacement.items || []).map((it) => it.id),
          itemInstances: (replacement.items || []).map((it) => ({ uid: it.uid, id: it.id })),
          dir: replacement.dir || 'RIGHT',
          ...ps.loadoutFor(ps.gd.chess(replacement.id)),
        } : null;
      }
      return mark;
    });
  return { marks, effectId: c.skill.effectId };
}

/**
 * 数据里出现了、但本引擎还没接通的动作键（诊断用；测试与 npm run ci 的审计读它，避免「指令静默无效」）。
 * @param {any} raw data/ 里那几份表
 * @returns {string[]}
 */
export function unsupportedCommandBuffs(raw) {
  const found = new Set();
  for (const band of Object.values(raw.bands || {})) {
    for (const skill of Object.values(band.relatedSkills || {})) {
      if (skill.skillType !== 'ACTIVE') continue;
      for (const b of raw.effects?.[skill.effectId]?.buffs || []) {
        if (!ACTION_KEYS.has(b.key) && !BUFF_MODIFIERS.has(b.key)) found.add(b.key);
      }
    }
  }
  return [...found].sort();
}