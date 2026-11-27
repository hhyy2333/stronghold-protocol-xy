// server/match/player/round.js — PlayerState methods: the round lifecycle the match calls — startRound (income, pending
// coins, the shop, summon stacks topped up), endPrep, eliminate (every copy back to the pool), recompute (legality,
// out-of-range summons, temp pieces into free hand slots, bonds; onActiveBonds when the set of active bonds changed),
// the bond views — and battleInput (the player's PlayerBattleInput: board units with their loadout, their 补位 mark or
// their 自选 pick, carried 联防 state, the reached layers).
// Installed on PlayerState.prototype by server/match/PlayerState.js (a method container: never instantiated; `this` is
// the player state).

import { boardOrder, pieceDir, tileKey } from '../board.js';
import { regimenCommandInput } from '../regimenCommands.js';
import { computeBonds, bondSnapshot, activatedLayers, bondsWithGains, pieceBonds } from '../bondsMeta.js';
import {
  ownsHex, applyThiefIncomeCut, applyForgeFusion, indomEmberBonuses, bankIndomEmber, bondLayerCapOf,
  sanctuaryAmmoTotalOf, bankSanctuaryAmmo,
} from '../hextech.js';
import { selectedModuleOf } from '../../../shared/loadoutRecord.js';

export class PlayerRound {
  startRound(r) {
    // `fundsGained` = 本回合已经获得的资金，addFunds 的一回合上限（协议等级 19 的 `fundsGainCap`）就按它算；下面那笔收入
    // 本身也计入新回合的额度（业主 2026-10-29「增加限制玩家一回合最多获得30块」→「把这个负面做成 n19」）
    this.round = { refreshes: 0, buys: 0, sells: 0, spent: 0, gainedChess: 0, arts: 0, fundsGained: 0 };
    // 可露希尔大降价's free-purchase window is 「本回合内」: it does not survive the round it was opened in
    this.shop.freeBuyWindow = 0;
    this.pendingLayerGains = null; // settled (or lapsed) at the last SETTLE
    if (r > 1) this.shop.upgradePrice = Math.max(0, this.shop.upgradePrice - 1);
    // onIncome handlers may rewrite ev.income / ev.pending (e.g. 老鲤 withholds R1–R2 income until R3)
    const ev = { round: r, income: this.gd.income(r), pending: this.pendingFunds };
    this.pendingFunds = 0;
    this.m.dispatch(this, 'onIncome', ev);
    // 窃贼 (业主 2026-10-19): an ENEMY card banks a percentage against the players' income when their operators are
    // knocked out; it cuts THIS round's income and is consumed (server/match/hextech.js bankThiefPenalty / applyThiefIncomeCut).
    applyThiefIncomeCut(this, ev);
    const nonNeg = (v) => (Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);
    this.addFunds(nonNeg(ev.income) + nonNeg(ev.pending), { reason: 'income' });
    // temp is NOT wiped here: the last prep's deadline resolved what the player could act on (endPrep); what overflowed
    // after it (battle-result grants, SETTLE merges, returned equipment) is shown and usable in this prep (tempDue).
    // Queued reward offers (a promotion's pick, a strategy's special refresh, an item offer) are kept until picked —
    // they do not lapse at the prep deadline (PRTS 卫戍协议/帮助: the temporary shop leaves its state when one is bought;
    // community report relayed by the maintainer on 2026-10-15) — so an offer left with 稍后 is shown again in this prep
    this.ready = false;
    // summon stacks removed from temp at the last prep deadline come back (PRTS 卫戍协议/帮助 §手牌区); full hand ⇒ temp
    for (const p of [...this.board.values()]) if (p.kind === 'chess') this.grantTokensFor(p);
    this.rollShop({ keepFrozen: true });
    this.shop.frozen = false;
    for (const s of this.shop.slots) if (s) s.frozen = false;
    this.recompute();
    // 锻炉 (业主 2026-10-24): a safety sweep — two items that somehow reached one operator without the equip path (a grant,
    // a transform, an old save) still fuse here, once per round.
    if (ownsHex(this, 'hex_forge')) applyForgeFusion(this);
  }

  /**
   * Prep deadline (Match.endPrep, after the <休整期结束时> onPrepEnd effects): the temp pieces due at this prep are
   * resolved; what overflowed after Ready or during onPrepEnd stays for the next prep, which `prepsEnded` now names.
   */
  endPrep() {
    this.resolveTemp();
    this.prepsEnded++;
    for (const uid of [...this._tempDue.keys()]) if (!this.temp.some((p) => p && p.uid === uid)) this._tempDue.delete(uid);
    // (queued reward offers stay: they last until picked, startRound)
    this.clearUnfrozenShop();
    if (!this.gd.leftoverKeptBands.includes(this.bandId)) this.funds = 0;
    this.ready = true;
    this.dirty();
  }

  // `effects` are kept: a 信标 gift still pending is delivered to the teammate at the next round start (builtin_gift is
  // flagged afterElimination — GitHub #86); nothing else of an eliminated player is dispatched.
  eliminate(round) {
    this.alive = false;
    this.ready = false;
    this.eliminatedRound = round;
    const all = [];
    for (const p of this.board.values()) all.push(p);
    for (const p of this.hand) if (p) all.push(p);
    for (const p of this.temp) if (p) all.push(p);
    // act3：装备整备区的两行也要归还（否则它们的池子份额永远挂在台上）
    for (const p of this.itemBench) if (p) all.push(p);
    for (const p of this.itemTemp) if (p) all.push(p);
    for (const p of all) {
      this.returnCopies(p);
      if (p.kind === 'item') this.releaseItemStock(p);
      for (const it of p.items || []) this.releaseItemStock(it);
    }
    this.board.clear();
    this.hand.fill(null);
    this.temp.fill(null);
    this.itemBench.fill(null);
    this.itemTemp.length = 0;
    this._tempDue.clear();
    this.offers = [];
    this.bounties = [];
    this.personalChoice = null;
    this.shop.slots = [];
    this.funds = 0;
    this.pendingFunds = 0;
    this.recompute();
  }

  recompute() {
    this.deployMap(); // a change of the deploy field (a boss round's prep) marks the legality stale
    if (this._legalityStale) this._evictIllegal();
    this._liftOutOfRange();
    // a free regular hand slot pulls a temp piece in (PRTS 卫戍协议/帮助 §手牌区 "常规手牌区出现空位时自动移入")
    this._fillHandFromTemp();
    // act3 的装备整备区同一条规则（docs/META.md §「装备整备区」、PlayerState.js 的那段注释、public/js/ui/itemBench.js
    // 都把这条写成「每次 recompute 把队列移进空格」）—— 但这里一直漏了调用，于是销毁 / 装上一件之后溢出队列的
    // 那件不会补进可见格（test/match/item-bench.test.js 的第 3 条一直红）。
    this._fillItemBenchFromTemp();
    // the states the last recompute stored: the change since then is reported once (_reportActiveBonds)
    const before = this.bonds;
    this.bonds = computeBonds(this.gd, this);
    this.dirty();
    this._reportActiveBonds(before, this.bonds);
  }

  /**
   * onActiveBonds (docs/META.md §2.2): the set of active bonds differs between `before` and `after` — every path that
   * changes what the bonds count ends in recompute (a board edit in prep: place, move, swap, withdraw; buys, sells,
   * merges, transformations, temp moves, equipment, effects, an eviction). Bonds that light up pay their owed layer
   * milestones at once (维多利亚's hammers, 远见 / 奇迹's funds — the maintainer's report of 2026-10-15). Each recompute
   * reports the difference to the previous computed state, so a handler's own recompute (a hammer's onGain) reports
   * only what changed after it, and nothing twice. Never for an eliminated player (eliminate clears the board) nor a
   * detached copy (preview.js previewPlayer).
   */
  _reportActiveBonds(before, after) {
    if (!this.alive || typeof this.m.dispatch !== 'function') return;
    if (this.m.players && this.m.players.get(this.playerId) !== this) return;
    const activated = [];
    const deactivated = [];
    for (const id of this.gd.bondIds) {
      const was = !!(before && before[id] && before[id].active);
      const is = !!(after && after[id] && after[id].active);
      if (is && !was) activated.push(id);
      else if (was && !is) deactivated.push(id);
    }
    if (activated.length || deactivated.length) this.m.dispatch(this, 'onActiveBonds', { activated, deactivated });
  }

  activatedLayers() { return activatedLayers(this.bonds); }

  /**
   * The bond states the views show (m.private bonds, m.public players[].bonds): the computed states plus the pending
   * in-battle gains of this round's finished normal battle (bondsMeta.bondsWithGains), clamped by THIS player's cap
   * (【突破极限】: 9999, else BOND_LAYER_CAP — the same number settle() will apply). The 联防 field fights with them too
   * (battleInput `reached`); no other rule reads them.
   */
  bondsView() { return bondsWithGains(this.bonds, this.pendingLayerGains, bondLayerCapOf(this)); }

  /**
   * `reached`: the bonds carry the layers this round's own combat reached (bondsView: the pending in-battle gains, capped
   * like settle()) — the 联防 field (unite.js; PRTS 卫戍协议/帮助 §联防阶段 "将以其阵地当前的状态", [ASSUMED] the current
   * state includes those layers, as the strip shows them). The gains stay pending: settle() adds them once.
   */
  battleInput({ side = 'L', colOffset = 0, carry = null, reached = false } = {}) {
    // a terrain change not yet followed by a recompute (a content hook at the prep end) never fields an illegal board
    this.deployMap();
    if (this._legalityStale) this.recompute();
    const units = [];
    // 海克斯 盟约共鸣 (PORT NOTE 2026-10-16): an operator fights with the bonds of its orthogonal neighbours too, exactly
    // like the prep-side count (bondsMeta membership). Taken from the repo's 0.3.0 battleInput verbatim; the sim reads the
    // grant from `unit.bonds` (sim/content/support unitBonds). Without this the prep-side strip would show the shared
    // count while the battle itself still fought without it — the card is only half-real until both sides agree.
    const resonance = ownsHex(this, 'hex_bondresonance');
    // 【特限恢复】(`hex_mode_modules`, 2 阶 / gold, 04-文档/协议源石-突破极限与特限恢复-设计稿-20261031.md §4.2):
    // 拥有者的干员用 3 级模组数据（业主口径「所有形态」—— 普通 chess 与自选编队都算）。标记打在 unit 上，战斗侧
    // (sim/battle/players.js → simdata getChess → shared/loadoutRecord.js withModuleLevel3) 据此把所选模组换成
    // equipLevel 3 的记录；备战预览 `g.unitStats` 走同一份 battleInput，所以预览与实战是同一个数。
    // [ASSUMED] 补位干员（standIn）不带这个标记：它打的是 data/backups.json 里另一名干员的身体与模组，不是「你的
    // 干员」；「所有形态」指的是同一位干员自己的普通 / 精锐 / 自选形态。
    const modeModules = ownsHex(this, 'hex_mode_modules');
    for (const { r, c, piece } of boardOrder(this.board)) {
      if (piece.kind === 'chess') {
        // 锻炉 (业主 2026-10-24): a fused 百变 is ONE item piece carrying `merged: [a, b]`; the battle gets the TWO
        // component ids, so both items' stats / procs / 变形同构体 pairing resolve exactly as if they were worn apart
        // (「百变的效果是两件被融合装备的效果」+「可正常被同构体识别」). The 百变 record itself has no behaviour.
        //
        // itemState (业主 2026-10-26): a piece may carry per-item match state (万物归虚's banked layers, see
        // server/match/hextech.js applyVoidReturnLayers). It travels with the SAME battle input the client replays, keyed
        // by the CONCRETE item id, so a 百变 hands each component its own state and the sim (battle/players.js) copies the
        // map onto the unit.
        const items = [];
        const itemState = {};
        /** `it.state[id]` → `itemState[id]` (only for the ids this piece actually contributes). */
        const takeState = (itemPiece, id) => {
          const st = itemPiece.state && itemPiece.state[id];
          if (st && typeof st === 'object') itemState[id] = st;
        };
        for (const it of piece.items || []) {
          if (!it) continue;
          if (Array.isArray(it.merged) && it.merged.length) {
            for (const id of it.merged) {
              if (typeof id !== 'string' || !id) continue;
              items.push(id);
              takeState(it, id);
            }
          } else if (typeof it.id === 'string' && it.id) {
            items.push(it.id);
            takeState(it, it.id);
          }
        }
        const u = { uid: piece.uid, kind: 'chess', chessId: piece.id, row: r, col: c, dir: pieceDir(piece), items };
        if (Object.keys(itemState).length) u.itemState = itemState;
        if (resonance) {
          const own = new Set(pieceBonds(this.gd, piece));
          const lent = [];
          for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
            const n = this.board.get(tileKey(r + dr, c + dc));
            if (!n || n.kind !== 'chess') continue;
            for (const b of pieceBonds(this.gd, n)) if (!own.has(b) && !lent.includes(b)) lent.push(b);
          }
          if (lent.length) u.bonds = lent;
        }
        const pick = this.diyPickOf(piece.id);
        if (pick) {
          // 0.2.0 自选编队: a slotted DIY slot fights as its pick (sim getChess(id, { diy }): the operator's body, the pick's
          // skill and module — no loadout fields, docs/SIM.md §12)
          u.diy = { charId: pick.charId, skillIndex: pick.skillIndex, uniEquipId: pick.uniEquipId };
        } else if (this.fieldsStandIn(piece.id)) {
          // 0.2.0 补位: a chess this player does not own fights as its stand-in (sim getChess(id, { standIn: true }): the
          // backup skill / module — no loadout fields, docs/SIM.md §12)
          u.standIn = true;
        } else {
          // DESIGN §16: the equipped skill / module (elite only) from the loadout (defaults when absent).
          const rec = this.gd.chess(piece.id);
          const lo = this.loadoutFor(rec);
          u.skillIndex = lo.skillIndex;
          u.moduleId = lo.moduleId;
          // 【特限恢复】普通形态（棋盘上还没有精锐棋子）：干员调配里选的模组也要生效（业主 2026-10-31「不生效对没有
          // 精锐的干员」）。普通记录没有 modules 列表（模组只挂在精锐记录上），resolveLoadout 会把选择丢掉 —— 这里按
          // 精锐记录的模组表校验后补上，战斗侧再按 moduleLevel: 3 换成 3 级数据（simdata getChess → withModuleLevel3）。
          if (modeModules && rec && !rec.isGolden) {
            const base = this.gd.baseIdOf(piece.id);
            const raw = this.loadout && Object.hasOwn(this.loadout, base) ? this.loadout[base].module : null;
            if (raw === 'none') u.moduleId = 'none'; // 选了「不装备」：默认模组的 3 级也不套
            else {
              const chosen = selectedModuleOf(rec, this.loadout, (id) => this.gd.chess(id));
              if (chosen) u.moduleId = chosen.id;
            }
          }
        }
        // 0.2.2: the potential / 练度 of an operator the player owns (the chess as itself, an owned 自选 pick — the player's
        // 干员调配 settings, 潜能 6 / 精英2 Lv.60 by default and for bots; never a stand-in's nor a prototype pick's)
        const cv = u.standIn ? null : this.cultivationFor(this.gd.chess(piece.id));
        if (cv) { u.potential = cv.potential; u.cultivate = cv.cultivate; }
        // 【特限恢复】3 级模组：自己的干员（普通 chess 与 自选编队）都带 —— 补位干员不带（见上面 modeModules 的注释）
        if (modeModules && !u.standIn) u.moduleLevel = 3;
        if (carry && carry.has(piece.uid)) u.carryState = carry.get(piece.uid);
        units.push(u);
      } else if (piece.kind === 'token') {
        const u = { uid: piece.uid, kind: 'token', tokenId: piece.id, row: r, col: c, dir: pieceDir(piece), ownerUid: piece.ownerUid };
        if (carry && carry.has(piece.uid)) u.carryState = carry.get(piece.uid); // 联防: { sp } (unite.js)
        units.push(u);
      }
    }
    const out = {
      playerId: this.playerId,
      seat: this.seat,
      side,
      colOffset,
      units,
      bonds: bondSnapshot(reached ? this.bondsView() : this.bonds),
      bandId: this.bandId,
      playerEffects: this.effects.filter((e) => e.battle !== false).map((e) => ({
        id: e.id, key: e.key ?? null, source: e.iconKind ?? null, params: e.params ?? null, counter: e.counter ?? null, data: e.data ?? null,
      })),
      deviceOverrides: { ...this.deviceOverrides },
      // 【突破极限】(hex_break_limit, 设计稿 §3): 这一场里**这个玩家**的盟约叠层上限。备战侧读的是同一个
      // `bondLayerCapOf(this)`（player/economy.js addLayers、bondsMeta.bondsWithGains、settle、fields、invariants），
      // 战斗侧 server/sim/battle/economy.js addLayers 用它当 cap（缺省 BOND_LAYER_CAP），所以「备战 / 战斗内 / 结算 /
      // 客户端显示」四处是同一个数。没这张卡时它就是 999（= 官方 BOND_LAYER_CAP），战斗里与以前完全一样。
      bondLayerCap: bondLayerCapOf(this),
    };
    // 不屈余烬 (业主 2026-10-28): the MATCH-LONG inheritance rides the input, so every copy a player owns fights with
    // the same totals regardless of when it was acquired. The equipment's behaviour (items/protocol.js) starts from this
    // and hands the updated totals back on the battle result; `_addCumStats` banks them.
    const indomEmber = indomEmberBonuses(this);
    if (indomEmber) out.indomEmber = indomEmber;
    // 【圣佑】(业主 2026-11-06「每回合都要重新叠」): the snipe's 累计子弹量 is MATCH-LONG — it rides the same channel as
    // 不屈余烬 above (battleInput → sim → result → _addCumStats), so a new battle starts from what the player already
    // spent instead of from zero. Written only for the card's owner and only when it has spent anything, so every other
    // player's battle input is byte-identical to before.
    const ammoTotal = sanctuaryAmmoTotalOf(this);
    if (ammoTotal > 0) out.hexAmmoTotal = ammoTotal;
    // 策略指令（DESIGN §21.27）：这一场要装到战斗里的指令标记。取的是**组装输入这一刻**的状态 ——
    // 消解空间要「整备区最右侧干员」，而玩家在休整期里还会继续调位。没有指令的策略不写这个字段，
    // 所以其余所有玩家的 battleInput 与加指令系统之前逐字节一致。
    const commands = regimenCommandInput(this);
    if (commands) out.regimenCommands = commands;
    return out;
  }
/**
   * 本局累计伤害统计: fold one battle's per-player result (`BattleResult.perPlayer[pid]`, the same object `lastResults`
   * keeps) into this player's `cumStats` — the panel's 修整期 view. Called for every battle the match accepts: a normal
   * round's own field, a 联防 field (the helpers' results) and a Final Assault / Hidden Core field.
   *
   * A row is keyed by the operator's BASE chess id (`gd.baseIdOf`): a merge and a 升华 promotion both build a NEW piece
   * with a new uid and the ELITE id (`chess_x_a` → `chess_x_b`), and the panel must read one row per 干员, not one per
   * piece or per copy. Two copies of the same operator on the board therefore share a row — [ASSUMED] the official panel
   * is per 干员 and nothing says how it splits duplicates. A unit the board no longer holds (sold, transformed away)
   * keeps the row it already earned. A battle-created summon has no board uid: it is folded into the operator whose
   * chess record lists that token (`tokens`), else into a `def:<tokenId>` row of its own — never dropped. Returns the
   * number of rows it folded (diagnostics / tests).
   * @param {{ unitStats?: any[] } | null} pp one player's BattleResult.perPlayer entry
   */
  _addCumStats(pp) {
    // 不屈余烬: the battle hands back the equipment's MATCH-LONG totals (it started from `battleInput.indomEmber`); SET
    // them so a repeated fold is harmless. Equipment-driven: only a battle with a carrier reports the field at all.
    bankIndomEmber(this, pp);
    // 圣佑 (业主 2026-11-04「给源石协议圣佑狙击的伤害也统计一个文本，像灵魂炸弹一样显示出来」): the card's 本局累计狙击伤害
    // is MATCH-LONG too (it survives every battle), so it is banked here — the same place, for the same reason, as 灵魂炸弹's
    // healing total: the effects column reads THIS counter, so what it shows can never disagree with what the battle did.
    // The battle half hands back what its snipes actually dealt (`perPlayer[pid].hexSnipeDamage`,
    // hexcards/stone_kjerag_laterano.js); a battle that fired none reports nothing. Display-only: no rule reads it.
    if (ownsHex(this, 'hex_laterano_sanctuary')) {
      const dealt = Number(pp && pp.hexSnipeDamage) || 0;
      if (dealt > 0) {
        const key = 'hex:hex_laterano_sanctuary:snipe';
        this.counters[key] = (Number.isFinite(this.counters[key]) ? this.counters[key] : 0) + dealt;
        this.dirty();
      }
    }
    // 【圣佑】的「累计子弹量」(业主 2026-11-06「每回合都要重新叠」): MATCH-LONG like 不屈余烬's totals — the battle starts
    // from the banked value it was handed (battleInput `hexAmmoTotal`) and hands the new total back, so SET it (a
    // repeated fold is harmless). This one DOES settle a rule: the snipe's damage is 累计 × 325, so the number must be
    // the same one the sim fought with — never a second account of it.
    bankSanctuaryAmmo(this, pp);
    const list = pp && Array.isArray(pp.unitStats) ? pp.unitStats : null;
    if (!list || !list.length) return 0;
    // what the board fields right now: uid → base chess id, and token id → the base chess id of the piece creating it
    const byUid = new Map();
    const tokenOwner = new Map();
    const base = (id) => { try { return this.gd.baseIdOf(id) || id; } catch { return id; } };
    for (const p of this.board.values()) {
      if (!p || p.kind !== 'chess') continue;
      const b = base(p.id);
      byUid.set(p.uid, b);
      const rec = this.gd.chess(p.id);
      for (const t of rec && Array.isArray(rec.tokens) ? rec.tokens : []) if (!tokenOwner.has(t)) tokenOwner.set(t, b);
    }
    let n = 0;
    for (const u of list) {
      if (!u) continue;
      const dmg = Number(u.dmg) || 0;
      const taken = Number(u.taken) || 0;
      const heal = Number(u.heal) || 0;
      if (!(dmg > 0) && !(taken > 0) && !(heal > 0)) continue;
      const key = (Number.isInteger(u.uid) ? byUid.get(u.uid) : null)
        || tokenOwner.get(u.defId)
        || (typeof u.defId === 'string' ? `def:${u.defId}` : null);
      if (!key) continue;
      let row = this.cumStats.get(key);
      if (!row) { row = { dmg: 0, taken: 0, heal: 0, kills: 0 }; this.cumStats.set(key, row); }
      row.dmg += dmg;
      row.taken += taken;
      row.heal += heal;
      row.kills += Math.max(0, Math.trunc(Number(u.kills) || 0));
      n++;
    }
    // 灵魂炸弹 (业主 2026-10-24): 「累计统计本局游戏内医疗干员造成的治疗量」 — the card's record is the WHOLE MATCH's medical
    // healing, so it is banked here (the one place a battle's per-unit numbers reach the player) instead of being reset
    // with every battle. Read by the card's `onBattleStart.soulBombArm` (server/sim/content/hextech.js applySpec) and by
    // the battle's own pulse (hexcards/batch16.js). Keyed as a player counter, the 群蛇形态 accumulator precedent.
    if (ownsHex(this, 'hex_soulbomb')) {
      let medicHeal = 0;
      for (const u of list) {
        if (!u || typeof u.defId !== 'string') continue;
        const rec = this.gd.chess(u.defId);
        if (!rec || rec.profession !== 'MEDIC') continue;
        const v = Number(u.heal) || 0;
        if (v > 0) medicHeal += v;
      }
      if (medicHeal > 0) {
        const key = 'hex:hex_soulbomb:heal';
        this.counters[key] = (Number.isFinite(this.counters[key]) ? this.counters[key] : 0) + medicHeal;
        this.dirty();
      }
    }
    // m.private.cumStats changed: mark the player so the panel's 修整期 view refreshes (a no-op when nothing folded)
    if (n > 0) this.dirty();
    return n;
  }

/**
   * The 本局累计伤害统计 rows (m.private `cumStats`): one per operator that has fought so far, its rounded totals and
   * what the client draws it with (name / defId / kind / tier / golden; a `def:<tokenId>` row is a summon no board piece
   * claims). Ordered by damage, then knock-outs, then id — deterministic; the client re-orders by the selected metric.
   * @returns {Array<{ key: string, defId: string, name: string, kind: 'op'|'token', tier: number, golden: boolean,
   *   dmg: number, taken: number, heal: number, kills: number }>}
   */
  cumStatsView() {
    const out = [];
    for (const [key, v] of this.cumStats) {
      const summon = key.startsWith('def:');
      const defId = summon ? key.slice(4) : key;
      const rec = summon ? this.gd.token(defId) : this.gd.chess(defId);
      if (!rec) continue;
      out.push({
        key, defId, name: typeof rec.name === 'string' ? rec.name : defId, kind: summon ? 'token' : 'op',
        tier: Number.isInteger(rec.tier) ? rec.tier : 1, golden: !!rec.isGolden,
        dmg: Math.round(v.dmg), taken: Math.round(v.taken), heal: Math.round(v.heal), kills: v.kills,
      });
    }
    out.sort((a, b) => b.dmg - a.dmg || b.kills - a.kills || (a.defId < b.defId ? -1 : a.defId > b.defId ? 1 : 0));
    return out;
  }
}
