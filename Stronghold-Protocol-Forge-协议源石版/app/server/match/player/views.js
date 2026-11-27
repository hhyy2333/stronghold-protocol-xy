// server/match/player/views.js — PlayerState methods: the views — pieceView, effectsView (the effects column: 策略 / 机变 /
// 悬赏 …) and m.private (privateView).
// Installed on PlayerState.prototype by server/match/PlayerState.js (a method container: never instantiated; `this` is
// the player state).

import { PHASE } from '../../../shared/constants.js';
import { boardOrder, pieceDir } from '../board.js';
import { bondList, offBondCounts } from '../bondsMeta.js';
import { bountyText, bountyCard } from '../choices.js';

/**
 * 协议源石 whose effects-column row carries a MATCH-LONG total (业主 2026-10-29「给灵魂炸弹加个累计治疗量显示」,
 * 2026-11-04「给圣佑狙击的伤害也统计一个文本，像灵魂炸弹一样显示出来」): the card id, the player counter that total is banked
 * in, and the label the card's own line spells out (the way 盟约寄生 spells out 寄生对象).
 *
 * The battle half hands the number to the sim (灵魂炸弹: content/hextech.js applySpec soulBombArm; 圣佑: the snipe pulse
 * writes `perPlayer[pid].hexSnipeDamage`), and it is written where a battle result reaches the player
 * (player/round.js _addCumStats). The effects column reads THE SAME counter, so the number it shows is the number the
 * card actually banked — never a second account of it.
 */
const HEX_MATCH_TOTALS = Object.freeze([
  { hexId: 'hex_soulbomb', counter: 'hex:hex_soulbomb:heal', label: '本局累计治疗量' },
  { hexId: 'hex_laterano_sanctuary', counter: 'hex:hex_laterano_sanctuary:snipe', label: '本局累计狙击伤害' },
]);

export class PlayerViews {
  pieceView(p, rc = null) {
    const rec = p.kind === 'item' ? this.gd.item(p.id) : p.kind === 'token' ? this.gd.token(p.id) : this.gd.chess(p.id);
    const v = {
      uid: p.uid,
      kind: p.kind,
      id: p.id,
      golden: !!(rec && rec.isGolden),
      tier: rec && Number.isInteger(rec.tier) ? rec.tier : null,
      // 锻炉 (业主 2026-10-24): a fused 百变 rides `merged: [idA, idB]` — the client draws the ONE item (百变) and can name
      // what it swallowed without a second lookup.
      items: p.kind === 'chess' ? (p.items || []).map((it) => ({ uid: it.uid, id: it.id, ...(Array.isArray(it.merged) ? { merged: it.merged.slice() } : null) })) : [],
      // 锻炉 (业主 2026-10-27「百变取下来后看不到是哪两个装备」): a fused 百变 is ONE item PIECE, and it does not only live in
      // an operator's row — a sold carrier returns its equipment to the 整备区 (economy.js sell → stow) and a room with the
      // 卸下 switch takes it off by hand, so the piece travels on its own. The same `merged` has to ride THAT view too:
      // the standalone item card reads `piece.merged` (detailPanel.js ItemDetail → FusedFrom), and without it the card
      // showed the generic 百变 text with no components. Absent for every other piece ⇒ those views are byte-identical.
      ...(p.kind === 'item' && Array.isArray(p.merged) && p.merged.length ? { merged: p.merged.slice() } : null),
      count: p.kind === 'token' ? (p.count || 1) : 1,
      ownerUid: p.kind === 'token' ? p.ownerUid ?? null : null,
    };
    if (rc) { v.row = rc[0]; v.col = rc[1]; v.dir = pieceDir(p); }
    return v;
  }

  effectsView() {
    const out = [];
    const band = this.bandId ? this.gd.band(this.bandId) : null;
    if (band) out.push({ id: band.effectId || band.bandId, name: band.effectName || band.name, desc: band.desc || '', iconKind: 'band', iconId: band.iconId || band.bandId });
    // 策略「管理员」的复制是**同一张卡的第二份 ref**（server/match/hextech.js addHexRef copySeq），效果栏如果照 ref
    // 逐个列出来就是两行一样的图标 —— 业主 2026-10-24「UI 上多个该合并成一行显示『名字 × 几』」。所以按 hexId 归并：
    // 一份 entry、`count: n`，客户端把 `count > 1` 画成 ×n。别的 kind（机变 / 道具 / 特质）本来就不会重复，不动。
    //
    // 归并的键是 **hexId + desc**，不是 hexId：盟约寄生把「寄生对象：X」写在 ref 的 desc 上，两份寄生对象不同时
    // 合成一行就只剩先列出的那一位（业主 2026-10-27「只会寄生最后一个人」的另一半——玩家看不见第二个对象）。
    // 完全一样的两份（复制出来的同一张卡）仍然照旧合成 ×2。
    const mergeKey = (e) => (e.iconKind === 'hex' && e.data && e.data.hexId ? `${e.data.hexId}\u0000${e.desc || ''}` : null);
    const hexCount = new Map();
    for (const e of this.effects) {
      if (e.hidden) continue;
      const k = mergeKey(e);
      if (k == null) continue;
      hexCount.set(k, (hexCount.get(k) || 0) + 1);
    }
    const seenHex = new Set();
    for (const e of this.effects) {
      if (e.hidden) continue;
      const copyKey = mergeKey(e);
      if (copyKey != null) {
        if (seenHex.has(copyKey)) continue;   // a 管理员 copy of a card already listed
        seenHex.add(copyKey);
      }
      const v = { id: e.id, name: e.name || e.id, desc: e.desc || '', iconKind: e.iconKind || 'choice', iconId: e.iconId || e.id };
      if (e.counter != null) v.counter = e.counter;
      // 灵魂炸弹 / 圣佑 (业主 2026-10-29 / 2026-11-04): the card's whole value IS that match-long total, so the effects
      // column carries it — the tile's badge is the number and the card's own line says what it is (the way 盟约寄生 spells
      // out 寄生对象). Read off the same counter, so a 管理员 / 复制 second ref shows the same total and the display can
      // never disagree with what the battle banked.
      const totalRow = e.iconKind === 'hex' && e.data ? HEX_MATCH_TOTALS.find((r) => r.hexId === e.data.hexId) : null;
      if (totalRow) {
        const total = Math.max(0, Math.round(Number((this.counters || {})[totalRow.counter]) || 0));
        v.desc = `${v.desc}（${totalRow.label}：${total}）`; // i18n-ignore: server-side effect text
        if (total > 0) v.counter = total;
      }
      if (copyKey != null && hexCount.get(copyKey) > 1) v.count = hexCount.get(copyKey);
      // 协议源石 (DESIGN §29): the effect column shows the card's 阶位 art, so the rarity's tier rides along (the ref's
      // data carries the rarity; the tier itself is data/hextech.json `rarities[].tier`). Without it the client's
      // hexTierArtUrl() has no tier to look up and the tile falls back to the bolt glyph.
      const tier = e.iconKind === 'hex' ? this.gd.hexTier(e.data && e.data.rarity) : null;
      if (tier) v.tier = tier;
      out.push(v);
    }
    for (const b of this.bounties) {
      // the battles the bounty's enemies still come for (an official multi-round card: every battle, no counter) and
      // the card's official rich text (blue "下场作战" / "两场作战", red "每场"; a multi-round card reads as long as it
      // lasts — choices.js bountyText, MULTI_ROUND_BOUNTY_BATTLES) — user playtest #6 item 4
      const left = b.roundsLeft >= 90 ? null : b.roundsLeft;
      const eff = b.card.effectId ? this.gd.effect(b.card.effectId) : null;
      out.push({
        id: b.id, name: b.card.name || '悬赏', desc: bountyText((eff && eff.descRaw) || b.card.desc || '', b.card), iconKind: 'choice', iconId: b.card.effectId || 'bounty', // i18n-ignore: a data-less card's fallback name
        counter: left, counterText: left == null ? '之后的每场作战' : `还剩 ${left} 场作战`, // i18n-ignore: older clients (ui/effectsList.js builds it from counter)
      });
    }
    return out;
  }

  privateView() {
    const slots = this.shop.slots.map((s) => (s ? {
      kind: s.kind, id: s.id, price: this.priceOf(s), basePrice: s.basePrice, sold: !!s.sold, frozen: !!s.frozen,
    } : null));
    const offer = this.offers[0] || null;
    const free = this.shop.freeRefreshes > 0;
    const board = [];
    for (const { r, c, piece } of boardOrder(this.board)) board.push(this.pieceView(piece, [r, c]));
    // a boss round's prep: the partner's board on its half of the boss field (Match.bossMateView, item 51)
    const bossMate = typeof this.m.bossMateView === 'function' ? this.m.bossMateView(this) : null;
    return {
      t: 'm.private',
      playerId: this.playerId,
      seat: this.seat,
      alive: this.alive,
      lp: this.lp,
      funds: this.funds,
      bandId: this.bandId,
      // 策略指令（DESIGN §21.27）：只有带 skillInfo 的策略（act3 起）才有这一格；其余策略这里 undefined，
      // 帧里不出现 command 字段（与加指令系统之前逐字节一致）。
      command: this.commandView(),
      ready: this.ready,
      canReady: this.alive && this.tempEmpty && !this.personalChoice && this.m.phase === PHASE.PREP,
      personalChoice: this.personalChoice ? {
        id: this.personalChoice.id,
        round: this.personalChoice.round,
        sourceItemId: this.personalChoice.sourceItemId,
        kind: this.personalChoice.kind || 'bounty',
        // 「追随者们」的指令卡（kind 'command'）不是悬赏：字段是 { effectId, name, desc, iconId, bandId }，
        // 走 bountyCard 会被写成一张没有 enemyKey 的悬赏卡（客户端点它什么都没发生）。
        cards: this.personalChoice.cards.map((c) => (c && c.kind === 'command'
          ? { kind: 'command', id: c.effectId, effectId: c.effectId, name: c.name, desc: c.desc, descRaw: c.descRaw || null, iconId: c.iconId || null, bandId: c.bandId || null }
          : bountyCard(this.gd, c))),
      } : null,
      shop: {
        level: this.shop.level,
        maxLevel: this.gd.maxShopLevel,
        upgradePrice: this.shop.level >= this.gd.maxShopLevel ? 0 : this.shop.upgradePrice,
        refreshPrice: free ? 0 : this.refreshPriceNow(),
        freeRefreshes: this.shop.freeRefreshes,
        // 可露希尔大降价: the free-refresh window still ahead — every purchase is free while it is > 0 (the slots show 0)
        freeBuyWindow: this.shop.freeBuyWindow,
        frozen: this.shop.frozen,
        // upstream 0.3.3 §38.1: an EMPTY slot carries no `kind`, so the bar can only keep the equipment column where it
        // belongs if the server says how many of the slots are operators — the real counts (economy.js _openLevelSlots /
        // rollShop keep this.shop.layout, frozen-slot layout included), the mode's table before the first roll. Optional
        // and additive: a client that does not read it keeps guessing by kind (ui/shopBar.js shopColumns).
        layout: { ...(this.shop.layout || this.gd.shopSlots(this.shop.level)) },
        slots,
        // `source` 'merge' = the promotion reward (晋升奖励); any other offer (a strategy, an item, a 特质) carries the
        // `label` the bar shows instead; `queued` = offers waiting behind it (player report #6 after 0.1.0)
        // picks / taken（0.4.0，寻呼模块那种「取 N 格」的 offer）：只在 picks > 1 时出现，
        // 一选即关的既有 offer 形状一个字节不变。
        rewardOffer: offer ? { tier: offer.tier, source: offer.source === 'merge' ? 'merge' : 'special', label: offer.label || null, queued: this.offers.length - 1, ...(Number.isInteger(offer.picks) && offer.picks > 1 ? { picks: offer.picks, taken: offer.taken || 0 } : {}), slots: offer.slots.map((s) => ({ kind: s.kind === 'item' ? 'item' : 'chess', id: s.id, price: s.price, sold: !!s.sold })) } : null,
      },
      hand: this.hand.map((p) => (p ? this.pieceView(p) : null)),
      temp: this.temp.map((p) => (p ? this.pieceView(p) : null)),
      // act3（业主 2026-11-11）：装备有**自己的**整备区，与干员的两行彻底分开。可见格 5 个（GEO.ITEM_SIZE），
      // 后面是溢出的隐藏队列（不上桌，只报长度让客户端显示「还有 N 件」）。装备溢出**不拦「开始作战」**：
      // 它没有 temp 的 deadline 语义，可见格一空就自动移进来（_fillItemBenchFromTemp）。
      itemBench: this.itemBench.map((p) => (p ? this.pieceView(p) : null)),
      itemTemp: this.itemTemp.map((p) => this.pieceView(p)),
      board,
      // The stage's 外勤医疗 reserve medic is present during prep, but is not a draggable board piece.
      prepMapChars: this.m.prepMapChars(this),
      deployCap: this.deployCap,
      deployCount: this.deployCount,
      // 海克斯 整装待发 (PORT NOTE 2026-10-16): how many equipment an operator of this player may carry. The repo's
      // 0.3.0 private view publishes it so the client can show/allow the third slot; without it the client kept the
      // data's own 2 and refused the third equip before the server ever saw it.
      equipCap: this.equipCap(),
      // 按干员的装备位：暴躁铁皮（char_618_acrbot）是 4，其余走 equipCap。
      // 客户端渲染装备格时用 `equipCaps[基棋 id] ?? equipCap` —— 不给这张表，那两格永远画不出来。
      equipCaps: (() => {
        const out = {};
        for (const ps of [this]) {
          for (const piece of ps.allChess()) {
            const base = this.gd.baseIdOf(piece.id);
            const n = this.equipCap(piece);
            if (n === this.equipCap()) continue;
            // 业主 2026-11-19「精锐大丑怎么只能装备4个装备」：这张表**按基棋 id** 存键，而同一名干员的
            // 普通（4 格）与精锐（6 格）共用一个基棋 id ⇒ 后写的那条把先写的盖掉。allChess() 的顺序是
            // board → hand → temp，于是「精锐在场、普通在手里」时玩家的上限被写回 4，客户端
            // (placement.js capOf / detailPanel capOwn) 照这张表判「满了」，第 5 件就弹替换框。
            // 取 **max**：同一名干员的两份记录里，玩家实际会用到的是大的那一档 —— 精锐那 2 格额外装备位
            // 是「精锐状态攻击距离额外+1，可以额外穿戴2件装备」的结论，不是可选项。
            out[base] = Math.max(Number.isInteger(out[base]) ? out[base] : 0, n);
          }
        }
        return out;
      })(),
      // + the mode-off bonds it has members of (`off: true`, the strip's grey 本局禁用 discs — bondsMeta.offBondCounts)
      bonds: bondList(this.gd, this.bondsView(), { full: true, off: offBondCounts(this.gd, this) }),
      effects: this.effectsView(),
      nextEnemies: this.m.nextEnemiesFor(this),
      // DESIGN §16: the effective operator loadout ({ [baseChessId]: { skill, module } }; chess not listed use defaults)
      loadout: this.loadout,
      // 0.2.2: the effective per-operator 潜能 / 练度 ({ [charId]: { potential, cultivate } }; operators not listed: 潜能 6,
      // 精英2 Lv.60) — the client's cards compose the numbers from it (shared/potential.js)
      ops: this.ops,
      // 0.2.0 补位: the base chess ids this player fields as their stand-ins in this match (the not-owned list the seat had
      // at the match start; [] = every operator owned) — the client shows these as their stand-ins (cards, pieces, the
      // detail card, with a small 「替补」 mark)
      standIns: this.standIns,
      // 0.2.0 自选编队: this player's 自选 picks in this match ({ [slotBaseId]: { charId, skillIndex, uniEquipId } } — the seat's
      // when the match started; {} = none) — the client composes the operator's record for its own cards and pieces
      // (shared/diy.js diyRecord); `diyBanned`: the slotted slots out of the shop this match (every bond of the operator
      // switched off)
      diy: this.diy,
      diyBanned: this.diyBanned,
      // 选择自编：没有这一步的赛季整个字段不发，那些私有视图保持逐字节不变。
      // null = 还没确认；数组（可能是空）= 已确认。
      ...(this.m.gd.diyBringLimits ? { diyBring: this.diyBring != null ? [...this.diyBring] : null } : {}),
      // 本局累计伤害统计（伤害统计面板的修整期视图）：每个上过场的干员一行，数值是**整局**累计
      // —— 伤害 / 承伤 / 治疗，与战斗中那个面板切换的三列同一套（round.js cumStatsView）
      cumStats: this.cumStatsView(),
      // 最终攻势 / 隐秘核心 prep (community report of 2026-10-06, item 51): `{ playerId, side, units }` — the pair partner's
      // board pieces as UnitInfo on its half of the boss field (mirrored on the right half, as the battle places them);
      // the own prep view draws them beside the own half, read-only. Absent otherwise.
      ...(bossMate ? { bossMate } : {}),
      stats: {
        dmgDealt: Math.round(this.stats.dmgDealt), kills: this.stats.kills, leaks: this.stats.leaks, gold: this.stats.gold,
        refreshes: this.stats.refreshes, merges: this.stats.merges,
      },
    };
  }
}