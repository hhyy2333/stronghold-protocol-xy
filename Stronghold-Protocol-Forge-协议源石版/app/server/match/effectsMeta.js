// server/match/effectsMeta.js — registry + dispatcher of prep-phase ("SERVER_*") effects (DESIGN §6.4).
// Full API reference with examples: docs/META.md.
//
// Registry keys (one handler object per key; a later register() of the same key replaces the earlier one, so content
// registered by server/sim/content/*.js → registerMeta(registry) overrides the engine's built-in defaults):
//   garrison:<effectKey>   特质 prep effects (data/garrisons.json effectKey, e.g. 'garrison:SERVER_ADD_BOND_METHOD')
//   band:<bandId>          strategy (band) effects
//   bond:<bondId>          bond meta effects (助力 per-round layers, 远见 milestones, …)
//   item:<itemKey>         equipment / Arts (itemKey = item id without the _a/_b suffix, e.g. 'item:chess_item_1_03_e')
//   choice:<effectId>      机变 card application (overrides the family default in choices.js)
//   effect:<id>            persistent EffectRefs added with ctx.addEffect({ key: 'effect:<id>' … })
//   global:<name>          runs for every player on every hook
//
// Hooks (handler methods; all optional, signature (ctx, ev)):
//   onRoundStart onIncome onPrepStart onPrepEnd onGain onSold onRefresh onPrice onBuy onSpend onMerge onLevelUp
//   onBattleStart onBattleResult onChoicePick onEquip onArt onDestroy onLayers onActiveBonds
// (onActiveBonds: the set of active bonds changed — PlayerState.recompute, player/round.js _reportActiveBonds.)
// Garrisons fire only on the hook of their eventType (SERVER_GAIN→onGain of the gained piece, SERVER_PREP_START→
// onPrepStart, SERVER_PREP_FIN→onPrepEnd, SERVER_CHESS_SOLD→onSold of the sold piece, SERVER_PRICE→onPrice of the
// slot's chess, SERVER_REFRESH_SHOP→onRefresh); the dispatcher calls `handler[hook] ?? handler.run`. A handler may
// widen that per garrison with `garrisonHooks(garrison) → hook[]` (e.g. "<进入休整期时><休整期结束时>"). Owned-piece
// garrisons fire for board pieces, and for hand pieces unless bbStr.conditionkey is 'character_target_inboard'. A
// refresh (onRefresh) runs those that stood on the board / in the hand when it happened (taken before its first
// handler): a chess gained during its dispatch — 贾维's gift, the elite that gift completes — waits for the next refresh.
// 投资人 (investShip) active ⇒ SERVER_GAIN garrisons run ×2 (×3 at ≥ 100 layers) — owned by the dispatcher.
// ctx.triggerGarrisons(uid, eventType) re-runs another piece's garrisons (铃兰, "触发…的获得时效果", 特质相同).
// Items: onEquip / onArt / onDestroy go to the item's own handler only; every other hook runs for items equipped on
// owned chess (ev.source.holder). That step walks a snapshot — the owned chess and each holder's items as they stand
// when it begins (every [holder, item] pair, taken before the first item runs) — and runs an item only if, when its
// turn comes, it is still equipped on that holder and the holder is still owned: handlers move and destroy pieces
// mid-walk (突变细胞 destroys its holder, returns the equipment to the hand and gains an operator; normal 博士投影
// destroys itself, which splices holder.items), and a live walk skipped the next item or ran it with a holder that was
// gone. Pieces gained or equipped during the walk wait for the next dispatch; an item moved during it runs at most once
// (on the holder it stood on, if its turn came before the move).
// Dispatch order per player: global → band → bonds → garrisons (board reading order,
// then hand) → equipped items → effects (insertion order); onPrice runs the priced chess's own 特质 first (购买价格为N
// sets the price the discounts and caps of bonds / strategies then act on — user playtest #5). Every call is
// try/catch-guarded; nested dispatch depth is capped (MAX_DEPTH) so content can never loop the server.
// An eliminated player gets no dispatch, except the persistent effects whose handler sets `afterElimination: true`
// (onRoundStart, EffectDispatcher.dispatchEliminated: 信标's gift — GitHub #86).

import { itemKey } from './gamedata.js';
import { boardOrder, parseKey, tileKey } from './board.js';
import { pieceBonds as bondsOfPiece } from './bondsMeta.js';
import { charge } from '../sim/content/dsl/budget.js';
import { registerExtensionMeta, extensionMetaOwner } from '../sim/content/extensions.js';
import { registerAllMeta } from '../sim/content/index.js';
import { registerBuiltins } from './builtinMeta.js';
import { regimenCommandHook, commandChoiceCandidates } from './regimenCommands.js';
import { msg, dn } from '../../shared/i18n.js';
import { onGiftTicker } from './botEmotes.js';
// applyHex joined this import for 潘多拉魔盒 (the owner's list of 2026-10-15): the card replaces the player's whole
// hex set, and each replacement must run the ORDINARY pick path — so it re-enters the pipeline rather than rebuilding
// a ref by hand. This module already imported from ./hextech.js, so the edge exists and no cycle is added.
// applyCopiedHex joined it for the same card's count guarantee (业主 2026-11-03): when the 3阶 pool runs dry mid-
// replacement, the surplus cards are granted as a SECOND ref of a card already handed out (`hex:<id>#<n>`) instead of
// being deduped away — the number of cards the player holds has to match the number the card replaced.
import { bondLayerViewMulOf, topMemberBondOf, topLayerBondOf, applyHex, applyCopiedHex, gainTraitExtraOf, hexPoolFor, PANDORA_HEX_ID } from './hextech.js';
import { createRng, deriveSeed } from '../sim/rng.js';
import { previewContext } from './preview.js';

export const HOOKS = Object.freeze([
  'onRoundStart', 'onIncome', 'onPrepStart', 'onPrepEnd', 'onGain', 'onSold', 'onRefresh', 'onPrice', 'onBuy',
  'onSpend', 'onMerge', 'onLevelUp', 'onBattleStart', 'onBattleResult', 'onChoicePick', 'onHexPick', 'onEquip', 'onArt',
  'onDestroy', 'onLayers',
  'onSpend', 'onMerge', 'onLevelUp', 'onBattleStart', 'onBattleResult', 'onChoicePick', 'onEquip', 'onArt',
  'onDestroy', 'onLayers', 'onActiveBonds',
  // fifteenth batch (业主 2026-10-21): fired by the dispatcher after every 获得时 trait trigger — not an event of its
  // own (see server/sim/content/hextech.js HEX_HOOKS), but a handler member the registry must not warn about.
  'onGainTrait',
]);
/** Non-hook members a handler object may carry. */
const HANDLER_EXTRAS = new Set(['run', 'garrisonHooks']);

/**
 * Garrison eventType → dispatcher hook.
 *
 * SERVER_PREP_START is 「进入休整期时」 (the official 休整期's own 「进入此阶段时，触发<进入休整期时>的效果」) and therefore runs
 * on onPrepStart: at the round's PREP start, i.e. AFTER the 机变 (SP) draft of that round. It used to run on onRoundStart,
 * which is the round start proper — before the draft (upstream Forge 0.3.2 §37.53 / GitHub #851, ported here). The
 * 回合开始时 traits stay where they are (SERVER_GAIN of a 「每回合开始时」-style trait is not this key).
 */
export const GARRISON_HOOK = Object.freeze({
  SERVER_GAIN: 'onGain',
  SERVER_PREP_START: 'onPrepStart',
  SERVER_PREP_FIN: 'onPrepEnd',
  SERVER_CHESS_SOLD: 'onSold',
  SERVER_PRICE: 'onPrice',
  SERVER_REFRESH_SHOP: 'onRefresh',
});

const KEY_RE = /^(garrison|band|bond|item|choice|hex|effect|global):[A-Za-z0-9_\-.:#]+$/;
export const MAX_DEPTH = 6;

export class MetaRegistry {
  constructor() {
    /** @type {Map<string, object>} */
    this._h = new Map();
    /** registration problems that do not throw (unknown hook names — usually a typo) */
    this.warnings = [];
  }

  /**
   * Register a handler object (or a bare function = { run }) under a key. Replaces an existing registration.
   * @param {string} key
   * @param {object|Function} handler
   */
  register(key, handler) {
    if (typeof key !== 'string' || !KEY_RE.test(key)) throw new TypeError(`MetaRegistry.register: bad key ${String(key)}`);
    const h = typeof handler === 'function' ? { run: handler } : handler;
    if (!h || typeof h !== 'object') throw new TypeError(`MetaRegistry.register(${key}): handler must be an object or function`);
    for (const name of Object.keys(h)) {
      if (typeof h[name] === 'function' && !HOOKS.includes(name) && !HANDLER_EXTRAS.has(name) && this.warnings.length < 200) {
        this.warnings.push(`${key}: '${name}' is not a hook (${HOOKS.join(' ')})`);
      }
    }
    this._h.set(key, h);
    return this;
  }

  /**
   * 这一局的副本（`server/match/metaPack.js buildRoomRegistry` 的 base）：逐包装配只改副本，进程级那一份
   * 一个键都不动。缺了它，任何声明 `server.meta` 的包都会在开局装配时抛 `reg.fork is not a function`。
   */
  fork() {
    const next = new MetaRegistry();
    next._h = new Map(this._h);
    next.warnings = this.warnings.slice();
    return next;
  }

  unregister(key) { return this._h.delete(key); }
  get(key) { return this._h.get(key) ?? null; }
  has(key) { return this._h.has(key); }
  keys() { return [...this._h.keys()]; }

  // sugar
  garrison(effectKey, h) { return this.register(`garrison:${effectKey}`, h); }
  band(bandId, h) { return this.register(`band:${bandId}`, h); }
  bond(bondId, h) { return this.register(`bond:${bondId}`, h); }
  item(key, h) { return this.register(`item:${itemKey(key)}`, h); }
  choice(effectId, h) { return this.register(`choice:${effectId}`, h); }
  hex(hexId, h) { return this.register(`hex:${hexId}`, h); }
  effect(id, h) { return this.register(`effect:${id}`, h); }
  global(name, h) { return this.register(`global:${name}`, h); }

  globals() {
    const out = [];
    for (const [k, h] of this._h) if (k.startsWith('global:')) out.push([k, h]);
    return out;
  }
}

let defaultRegistry = null;

/** Build a registry: engine built-ins first, then every content module's registerMeta (content wins). */
export function createRegistry({ builtins = true, content = true, log = console } = {}) {
  const reg = new MetaRegistry();
  if (builtins) {
    try { registerBuiltins(reg); } catch (e) { log.error?.('[meta] registerBuiltins failed', e); }
  }
  if (content) {
    try { registerAllMeta(reg); } catch (e) { log.error?.('[meta] registerAllMeta failed', e); }
  }
  if (content) registerExtensionMeta(reg);
  if (reg.warnings.length) log.warn?.(`[meta] ${reg.warnings.length} handler method(s) are not hooks and will never run, e.g. ${reg.warnings.slice(0, 3).join('; ')}`);
  return reg;
}

/** Process-wide registry (server boot): built-ins + content. */
export function getDefaultRegistry() {
  if (!defaultRegistry) defaultRegistry = createRegistry();
  return defaultRegistry;
}

/** Tests: drop the singleton. */
export function resetDefaultRegistry() { defaultRegistry = null; }

// =====================================================================================================
// dispatcher

export class EffectDispatcher {
  /**
   * @param {import('./Match.js').Match} m
   * @param {MetaRegistry} registry
   */
  constructor(m, registry) {
    this.m = m;
    this.registry = registry;
    this.depth = 0;
    this.errors = 0;
    this._errKeys = new Set();
    /** `${key}.${hook}: message` → { count, stack } (diagnostics, tools/matchrun.mjs --errors) */
    this.errorsByKey = new Map();
  }

  _report(key, hook, e) {
    if (this.preview) return;
    this.errors++;
    const msg = `${key}.${hook}: ${e && e.message ? e.message : e}`;
    const rec = this.errorsByKey.get(msg);
    if (rec) rec.count++;
    else if (this.errorsByKey.size < 500) this.errorsByKey.set(msg, { count: 1, stack: e && e.stack ? String(e.stack) : null });
    if (this._errKeys.has(msg)) return;
    this._errKeys.add(msg);
    if (this._errKeys.size > 500) this._errKeys.clear();
    this.m.log.error?.(`[match ${this.m.roomCode}] meta handler error ${msg}`, e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : '');
  }

  _allowScript(handler, hook) {
    const pluginId = extensionMetaOwner(handler);
    if (pluginId && this.scriptRound !== this.m.round) {
      this.scriptRound = this.m.round;
      // [ASSUMED] Prep shares one deterministic per-plugin counter per round across all seats.
      this.scriptBudget = {units:[], _handlerError:(label,unit,e) => this._report(label,hook,e)};
    }
    return !pluginId || charge(this.scriptBudget,null,pluginId);
  }

  _call(ps, key, handler, hook, source, ev, repeat = 1) {
    const fn = typeof handler[hook] === 'function' ? handler[hook] : source.kind === 'garrison' && typeof handler.run === 'function' ? handler.run : null;
    if (!fn) return;
    let ctx;
    if (this.preview) {
      try { ctx = makeCtx(this.m, ps, source, hook, ev, this.preview); }
      catch (e) { this._report(key, hook, e); return; }
    } else ctx = makeCtx(this.m, ps, source, hook, ev);
    /** 盟约获得 (业主 2026-10-21): a 获得时 trait's own layer gain is measured for the `onGainTrait` observers below. */
    const measureGain = hook === 'onGain' && source && source.kind === 'garrison';
    for (let i = 0; i < repeat; i++) {
      if (!this._allowScript(handler,hook)) break;
      let gained = 0;
      const origAdd = measureGain ? ctx.addLayers : null;
      if (origAdd) {
        ctx.addLayers = (bondId, n, opts) => {
          const add = origAdd(bondId, n, opts);
          if (Number.isFinite(add) && add > gained) gained = add;
          return add;
        };
      }
      let ok = true;
      try { fn.call(handler, ctx, ev); } catch (e) { ok = false; this._report(key, hook, e); } finally { if (origAdd) ctx.addLayers = origAdd; }
      // ONE observer pass per TRIGGER (each 投资人 repeat included). The trait's own layer gain is the largest single-bond
      // gain it made; a trait that grants no layers passes 0 (盟约获得 then adds nothing, 投资天才 still banks its layer).
      if (measureGain && ok) this._afterGainTrait(ps, ev, gained);
    }
  }

  /**
   * Fire `onGainTrait` on every persistent effect that declares it, after ONE 获得时 trait trigger.
   * `ev.gainTraitAmount` = the largest single-bond layer gain that trigger made (see `_call`).
   * @param {any} ps @param {any} ev @param {number} amount
   */
  _afterGainTrait(ps, ev, amount) {
    const list = (ps && Array.isArray(ps.effects) ? ps.effects.slice() : []);
    const gainEv = { ...(ev && typeof ev === 'object' ? ev : {}), gainTraitAmount: Number.isFinite(amount) ? amount : 0 };
    for (const ref of list) {
      if (!ref || typeof ref.key !== 'string') continue;
      const h = this.registry.get(ref.key);
      if (!h || typeof h.onGainTrait !== 'function') continue;
      this._call(ps, ref.key, h, 'onGainTrait', { kind: 'effect', key: ref.key, ref }, gainEv);
    }
  }

  /** 获得时 multiplier from 投资人 (investShip): ×2 while active, ×3 at ≥ 100 layers (research 02 §3.17). */
  investRepeat(ps) {
    // 投资天才 (业主 2026-10-21): its `gainTraitExtra` fires one MORE 获得时 trigger — on top of the bond's 2/3, or
    // as 2 triggers when the bond is not active at all (「获得类特质额外触发一次」 is the card's own effect).
    const extra = Math.max(0, Math.trunc(Number(gainTraitExtraOf(ps)) || 0));
    const b = ps.bonds && ps.bonds.investShip;
    if (!b || !b.active) return 1 + extra;
    const bond = this.m.gd.bond('investShip');
    const bb = bond && bond.bb ? bond.bb : {};
    // data: bb.count 2 ("每次触发2次"), layerMilestones [{ layer: 100 }] ("<达到100层>…每次触发3次")
    const base = Number.isInteger(bb.count) && bb.count > 1 ? bb.count : 2;
    const ms = bond && Array.isArray(bond.layerMilestones) ? bond.layerMilestones.find((x) => x && Number(x.layer) > 0) : null;
    const hi = ms ? Number(ms.layer) : Number.isFinite(bb.layer) && bb.layer > 0 ? bb.layer : 100;
    return (b.layers >= hi ? base + 1 : base) + extra;
  }

  /**
   * Dispatch a hook for one player. `ev` is passed to every handler (mutable: onPrice writes ev.price, onSold
   * ev.gain, onBattleStart ev.input, …) and returned.
   */
  dispatch(ps, hook, ev = {}, { quiet = false, skipKey = null } = {}) {
    if (ev.preview && !this.preview) {
      // Fresh dispatcher per preview: scripts share a local budget, and errors never enter the match diagnostics.
      // Clone the entire event, including nested effect data and spawn mods, before giving it to any handler.
      const isolated = new EffectDispatcher(this.m, this.registry);
      isolated.preview = { rng: this.m.rngMeta.clone(), data: new Map(), players: new Map([[ps.playerId, ps]]) };
      const result = isolated.dispatch(ps, hook, structuredClone(ev), { quiet: true, skipKey });
      Object.assign(ev, result);
      return ev;
    }
    if (!ps || this.depth >= MAX_DEPTH) {
      if (ps && !quiet) this.m.log.warn?.(`[match ${this.m.roomCode}] meta dispatch depth limit (${hook})`);
      return ev;
    }
    this.depth++;
    // An item granted while 休整期结束 is on the stack (this hook, or onGain re-entering it — 维多利亚 pays the next
    // milestone from the grant's onGain) is stowed and not merged until the next prep start. [ASSUMED] every such
    // item, not only the 战栗维式重锤 (owner's decision 2026-10-04: "an item that arrives at 休整期结束").
    const deferItems = hook === 'onPrepEnd';
    if (deferItems) ps._deferItemMerge = (ps._deferItemMerge || 0) + 1;
    try {
      const reg = this.registry;
      // onRefresh: the board / hand chess as they stood when the refresh happened, taken before any handler runs — a
      // chess gained during this dispatch (贾维's gift on the 6th refresh, the elite its copy completes) was not there
      // when it happened: its 刷新时 特质 waits for the next manual refresh (拉普兰德's "本回合首次主动刷新", PR #196);
      // the copies that elite consumed were there, and still fire (GitHub #627)
      const refreshed = hook === 'onRefresh' ? refreshPieces(ps) : null;
      // 0. onPrice: the priced chess's own 特质 first — 购买价格为N defines the price every other modifier acts on
      if (hook === 'onPrice') this._garrisons(ps, hook, ev);
      // 1. globals
      for (const [key, h] of reg.globals()) this._call(ps, key, h, hook, { kind: 'global', key }, ev);
      // 2. band
      if (ps.bandId) {
        const key = `band:${ps.bandId}`;
        const h = reg.get(key) ?? reg.get(`band:${this.m.gd.band(ps.bandId)?.effectRef}`);
        if (h) this._call(ps, key, h, hook, { kind: 'band', key, bandId: ps.bandId, band: this.m.gd.band(ps.bandId) }, ev);
      }
      // 3. bonds
      for (const bondId of this.m.gd.bondIds) {
        const key = `bond:${bondId}`;
        const h = reg.get(key);
        if (h) this._call(ps, key, h, hook, { kind: 'bond', key, bondId, bond: ps.bonds[bondId] ?? null }, ev);
      }
      // 4. garrisons (onPrice: already run as step 0)
      if (hook !== 'onPrice') this._garrisons(ps, hook, ev, refreshed);
      // 5. equipped items (not for the item-specific hooks): every [holder, item] pair of the owned chess, taken before
      // the first item runs; each runs only while still equipped on its still-owned holder — handlers move / destroy
      // pieces (header). Taking the pairs per holder as the walk reached it ran an item equipped meanwhile onto a later
      // holder, and twice an item moved from a holder already walked to a later one.
      if (hook !== 'onEquip' && hook !== 'onArt' && hook !== 'onDestroy') {
        const pairs = [];
        for (const holder of ownedChess(ps)) for (const worn of wornItems(holder)) pairs.push([holder, worn]);
        for (const [holder, worn] of pairs) {
          const key = `item:${itemKey(this.m.gd.item(worn.item.id)?.effectRef ?? worn.item.id)}`;
          const h = reg.get(key);
          if (h && stillEquipped(ps, holder, worn.slot)) this._call(ps, key, h, hook, { kind: 'item', key, piece: worn.item, holder, item: this.m.gd.item(worn.item.id) }, ev);
        }
      }
      // 5.5 策略指令（DESIGN §21.27）：指令自己要读的几个时机（打折 / 买后计数 / 休整期结束的结算 / 战斗结算撤销宝藏），
      // 走同一个 dispatch 而不是另开事件总线 —— 于是断线重连、预览、审计读到的都是同一份。没有指令的策略这里立刻返回。
      // 放在 content 的钩子**之后**：官方的「购买价格为N」先定出价格，指令的打折再作用在它上面。
      try {
        regimenCommandHook(ps, hook, ev);
      } catch (e) {
        this.m.log.error?.('[command] hook ' + hook + ' failed', e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e);
      }

      // 6. persistent effects
      for (const ref of ps.effects.slice()) {
        if (!ref || typeof ref.key !== 'string' || ref.key === skipKey) continue;
        const h = reg.get(ref.key);
        if (h) this._call(ps, ref.key, h, hook, { kind: 'effect', key: ref.key, ref }, ev);
      }
    } finally {
      if (deferItems) ps._deferItemMerge--;
      this.depth--;
    }
    return ev;
  }

  /**
   * `hook` for an ELIMINATED player (Match.startRound: onRoundStart): only its persistent effects whose handler sets
   * `afterElimination: true` run — 信标's gift still reaches the teammate when its sender is out (builtinMeta.js
   * builtin_gift, GitHub #86). Nothing else of an eliminated player is dispatched.
   */
  dispatchEliminated(ps, hook, ev = {}) {
    if (!ps || ps.alive || this.depth >= MAX_DEPTH) return ev;
    this.depth++;
    try {
      for (const ref of ps.effects.slice()) {
        if (!ref || typeof ref.key !== 'string') continue;
        const h = this.registry.get(ref.key);
        if (h && h.afterElimination === true) this._call(ps, ref.key, h, hook, { kind: 'effect', key: ref.key, ref }, ev);
      }
    } finally {
      this.depth--;
    }
    return ev;
  }

  /** Hooks a garrison handler runs on: its eventType's hook, or what `handler.garrisonHooks(garrison)` returns. */
  _garrisonHooks(h, g) {
    if (typeof h.garrisonHooks === 'function') {
      try {
        const list = h.garrisonHooks(g);
        if (Array.isArray(list) && list.length) return list;
      } catch (e) { this._report(`garrison:${g.effectKey}`, 'garrisonHooks', e); }
    }
    return [GARRISON_HOOK[g.eventType]];
  }

  /**
   * Run the owned chess's garrisons of `hook`. `refreshed` (onRefresh): the board / hand chess taken when the dispatch
   * began (refreshPieces) — each runs if it is still on the board or in the hand (where it stands now), or, consumed by
   * a merge during this dispatch (`mergedInto`: 贾维's gift completing the elite), where it stood — it witnessed the
   * refresh (GitHub #627: two 拉普兰德 merged by the round's first refresh still add their layers); a chess gained
   * meanwhile does not run, nor one that left otherwise (sold, moved to the 临时整备区).
   */
  _garrisons(ps, hook, ev, refreshed = null) {
    const gd = ps.gd || this.m.gd;
    const run = (piece, where) => {
      const rec = gd.chess(piece.id);
      if (!rec || !Array.isArray(rec.garrisonIds)) return;
      for (const gid of rec.garrisonIds) {
        const g = gd.garrison(gid);
        if (!g) continue;
        const key = `garrison:${g.effectKey}`;
        const h = this.registry.get(key);
        if (!h || !this._garrisonHooks(h, g).includes(hook)) continue;
        if (where === 'hand' && g.bbStr && g.bbStr.conditionkey === 'character_target_inboard') continue;
        const repeat = hook === 'onGain' ? this.investRepeat(ps) : 1;
        this._call(ps, key, h, hook, { kind: 'garrison', key, piece, garrisonId: gid, garrison: g, bb: g.bb || {}, bbStr: g.bbStr || {}, where }, ev, repeat);
      }
    };
    if (hook === 'onGain' || hook === 'onSold') {
      if (ev && ev.piece && ev.piece.kind === 'chess') run(ev.piece, hook === 'onGain' ? 'gained' : 'sold');
      return;
    }
    if (hook === 'onPrice') {
      if (ev && ev.slot && ev.slot.kind === 'chess') run({ uid: 0, kind: 'chess', id: ev.slot.id, items: [] }, 'shop');
      return;
    }
    // the hooks a 「特质」 walks the board / hand on: the round start, the PREP start (「进入休整期时」, GitHub #851), the prep
    // end and a refresh
    if (hook !== 'onPrepStart' && hook !== 'onRoundStart' && hook !== 'onPrepEnd' && hook !== 'onRefresh') return;
    if (refreshed) {
      for (const { piece, area } of refreshed) {
        const loc = ps.find(piece.uid);
        if (loc && loc.piece === piece && (loc.area === 'board' || loc.area === 'hand')) run(piece, loc.area);
        else if (!loc && piece.mergedInto != null) run(piece, area);
      }
      return;
    }
    for (const { piece } of boardOrder(ps.board)) if (piece.kind === 'chess') run(piece, 'board');
    for (const p of ps.hand) if (p && p.kind === 'chess') run(p, 'hand');
  }

  /**
   * Run the garrisons of `piece` whose eventType is `eventType` as if that event happened now (ctx.triggerGarrisons).
   * `asPiece` runs them with another piece as `ctx.source.piece` (特质 "与其相同" copies). 投资人 still multiplies
   * SERVER_GAIN. SERVER_PRICE cannot be triggered. Returns the number of garrison handlers run.
   */
  triggerGarrisons(ps, piece, eventType, { asPiece = null, triggeredBy = null } = {}) {
    const gd = ps.gd || this.m.gd;
    const hook = eventType === 'SERVER_PRICE' ? null : GARRISON_HOOK[eventType];
    const rec = piece && piece.kind === 'chess' ? gd.chess(piece.id) : null;
    if (!hook || !rec || !Array.isArray(rec.garrisonIds) || this.depth >= MAX_DEPTH) return 0;
    const self = asPiece || piece;
    let n = 0;
    this.depth++;
    try {
      for (const gid of rec.garrisonIds) {
        const g = gd.garrison(gid);
        if (!g || g.eventType !== eventType) continue;
        const key = `garrison:${g.effectKey}`;
        const h = this.registry.get(key);
        if (!h) continue;
        const ev = hook === 'onGain' ? { piece: self, kind: 'chess', source: 'trigger' }
          : hook === 'onSold' ? { piece: self, gain: 0 }
          : hook === 'onRefresh' ? { slots: ps.shop.slots, free: true, price: 0, trigger: true }
          : { round: this.m.round, trigger: true };
        const repeat = hook === 'onGain' ? this.investRepeat(ps) : 1;
        const loc = ps.find(self.uid);
        const where = loc ? (loc.area === 'board' ? 'board' : loc.area) : 'trigger';
        this._call(ps, key, h, hook, { kind: 'garrison', key, piece: self, copiedFrom: asPiece ? piece : null,
          garrisonId: gid, garrison: g, bb: g.bb || {}, bbStr: g.bbStr || {}, where, trigger: true, triggeredBy }, ev, repeat);
        n++;
      }
    } finally {
      this.depth--;
    }
    return n;
  }

  /** Item-specific hook (onEquip / onArt / onDestroy) for one item piece. */
  dispatchItem(ps, item, holder, hook, ev) {
    if (!item || this.depth >= MAX_DEPTH) return ev;
    const key = `item:${itemKey(this.m.gd.item(item.id)?.effectRef ?? item.id)}`;
    const h = this.registry.get(key);
    if (!h) return ev;
    this.depth++;
    try {
      this._call(ps, key, h, hook, { kind: 'item', key, piece: item, holder, item: this.m.gd.item(item.id) }, ev);
    } finally {
      this.depth--;
    }
    return ev;
  }

  /** Run one registry handler directly (choice cards). Returns true when a handler existed. */
  runKey(ps, key, hook, source, ev) {
    const h = this.registry.get(key);
    if (!h) return false;
    const fn = typeof h[hook] === 'function' ? h[hook] : typeof h.run === 'function' ? h.run : null;
    if (!fn) return false;
    if (this.depth >= MAX_DEPTH) return true;
    this.depth++;
    try {
      const ctx = makeCtx(this.m, ps, { ...source, key }, hook, ev);
      try { if (this._allowScript(h,hook)) fn.call(h, ctx, ev); } catch (e) { this._report(key, hook, e); }
    } finally {
      this.depth--;
    }
    return true;
  }
}

function ownedChess(ps) {
  const out = [];
  for (const { piece } of boardOrder(ps.board)) if (piece.kind === 'chess') out.push(piece);
  for (const p of ps.hand) if (p && p.kind === 'chess') out.push(p);
  for (const p of ps.temp) if (p && p.kind === 'chess') out.push(p);
  return out;
}

/** The board chess (reading order) then the hand chess, with where each stood — the pieces whose 刷新时 特质 a refresh runs (onRefresh). */
function refreshPieces(ps) {
  const out = [];
  for (const { piece } of boardOrder(ps.board)) if (piece.kind === 'chess') out.push({ piece, area: 'board' });
  for (const p of ps.hand) if (p && p.kind === 'chess') out.push({ piece: p, area: 'hand' });
  return out;
}

/** Dispatch step 5: is `it` still equipped on `holder`, and `holder` still an owned chess of `ps`? */
function stillEquipped(ps, holder, it) {
  if (!Array.isArray(holder.items) || !holder.items.includes(it)) return false;
  const loc = ps.find(holder.uid);
  return !!loc && loc.piece === holder;
}

/**
 * **一行装备 → 真正「穿着」的每一件** —— a fused 百变 (锻炉) expands into the items it swallowed, the same expansion
 * `shared/morph.js itemRecs` / `itemIds` already apply to every bond/member reader.
 *
 * Why the walk needs it: `merged` is ONE piece in the operator's row (`{ id: 百变, merged: [a, b] }`, one equipment slot),
 * so looking the handler up by `piece.id` asked for `item:chess_item_9_97_e` — a key no content registers — and EVERY
 * per-item prep effect inside a 百变 silently stopped running. The owner's report (2026-11-04): two 商业包装方案 fused
 * into a 百变 and its sell counter never moved again, while the two items worn apart counted normally.
 *
 * `slot` is the piece that really stands in the row (what `stillEquipped` must look for); `item` is the component the
 * handler runs for. An unfused piece is its own component, so the walk is unchanged for every existing item.
 *
 * A component's `uid` comes from `mergedUids` (allocated at fusion, hextech.js applyForgeFusion): handlers key their
 * own per-piece counters by it (`pack:<uid>`, `cauldron:<uid>:<round>`), and two components sharing one uid would
 * double-count — two 商业包装方案 fused must count like two, not like one twice.
 * @param {any} holder an owned chess piece
 * @returns {Array<{ slot: any, item: any }>}
 */
function wornItems(holder) {
  const out = [];
  for (const it of (holder && holder.items) || []) {
    const merged = it && Array.isArray(it.merged) ? it.merged : null;
    if (!merged || !merged.length) { out.push({ slot: it, item: it }); continue; }
    // a malformed list must not hide the piece: fall back to the row piece (as itemRecs does)
    const ids = merged.filter((id) => typeof id === 'string' && id);
    if (!ids.length) { out.push({ slot: it, item: it }); continue; }
    const uids = Array.isArray(it.mergedUids) ? it.mergedUids : [];
    for (let i = 0; i < ids.length; i++) {
      const uid = uids[i];
      out.push({ slot: it, item: { ...it, id: ids[i], ...(Number.isInteger(uid) ? { uid } : null), merged: undefined, mergedUids: undefined } });
    }
  }
  return out;
}

// =====================================================================================================
// handler context — the ONLY way content mutates player state (see docs/META.md)

const finiteInt = (n) => (Number.isFinite(n) ? Math.trunc(n) : 0);

/**
 * What a pick-one offer made by an effect is called on the shop bar (m.private shop.rewardOffer.label; player report #6
 * after 0.1.0 — 凯瑟琳's three items came under the promotion reward's 晋升奖励 header): a strategy's effect name
 * (定向投放, 见者有份), an item's name (寻呼模块, 信标), the operator whose 特质 it is (松果), else null.
 * @param {import('./gamedata.js').GameData} gd
 * @param {object} source the dispatch source (kind band / item / garrison …)
 * @returns {string|null}
 */
export function offerLabel(gd, source) {
  if (!source || typeof source !== 'object') return null;
  if (source.kind === 'band') { const b = source.band || gd.band(source.bandId); return (b && (b.effectName || b.name)) || null; }
  if (source.kind === 'item') { const it = source.item || (source.piece ? gd.item(source.piece.id) : null); return (it && it.name) || null; }
  if (source.kind === 'garrison' && source.piece) { const c = gd.chess(source.piece.id); return (c && c.name) || null; }
  return null;
}

/** Who a grantChess toast names: the same speaker as an offer label, or the choice card's name. */
function grantSpeaker(gd, source) {
  return offerLabel(gd, source) || (source && source.kind === 'choice' && source.card && source.card.name) || '';
}

/**
 * Enforce the stats-preview contract (docs/META.md, onBattleStart) at the ONE place every handler gets its ctx.
 *
 * With `ev.preview` true a handler may read anything and patch `ev.input` — the throwaway battle input the preview is
 * built from — but it must not change match state or draw the match's rng. Handlers are CONTENT, so the dispatcher makes
 * every persistent mutator a DRY RUN here instead of trusting each card to check the flag (the §29.8 lesson: a rule
 * enforced per-site goes stale the moment someone adds a site).
 *
 * The dry runs return what the real call would have returned, so a handler that patches `ev.input` with that number
 * stays exactly as correct as it is in a real battle (盟约寄生 banks its `per` layers into the snapshot the preview
 * reads) while nothing is written. Counters get a shadow overlay, so a handler that writes one and reads it back sees
 * its own write — the preview behaves like the first real run, it just leaves no trace.
 *
 * Found by the 业主 report of 2026-10-15 (「盟约寄生会在点击干员后多次触发」): opening an operator's detail card asks
 * `g.unitStats` (client game.js, the prep live stats), whose preview ran the real onBattleStart handlers — so every card
 * opening banked another `per` layers PERMANENTLY (measured: 10 → 14 → 18 → 22). 群蛇形态 spent its whole banked point
 * counter the same way (3 → 0 on the first preview), and any future battle-start card that rolls would have moved the
 * match's own rng stream.
 */
function applyPreviewGuard(ctx, ps, m, source, hook) {
  /** Read a counter through the preview's own shadow first. */
  const shadow = new Map();
  const counter = (k) => (shadow.has(k) ? shadow.get(k) : (Number.isFinite(ps.counters[k]) ? ps.counters[k] : 0));
  const noop = (v) => () => v;
  ctx.rng = createRng(deriveSeed(m.seed, `preview:${ps.seat}`));
  ctx.addFunds = noop(0);
  ctx.addPendingFunds = noop(0);
  ctx.spendFunds = noop(false);
  ctx.grantFreeRefresh = noop(ps.shop.freeRefreshes);
  ctx.openFreeBuyWindow = noop(ps.shop.freeBuyWindow);
  ctx.zeroFunds = noop(0);
  ctx.spendLp = noop(ps.lp);
  ctx.levelUpFree = noop(false);
  ctx.demonTakeover = noop(0);
  // layers: report the gain the real call would have made, write nothing (盟约寄生 patches ev.input with it)
  ctx.addLayers = (bondId, n, opts = {}) => ps.layerGainOf(bondId, n, { requireActive: !!(opts && opts.requireActive) });
  ctx.setLayers = noop(0);
  ctx.grantChess = noop(null);
  ctx.grantItem = noop(null);
  ctx.rollChess = noop(null);
  ctx.rollItem = noop(null);
  ctx.rollGoldenItem = noop(null);
  ctx.rollPool = noop(null);
  ctx.triggerGarrisons = noop(0);
  ctx.promote = noop(false);
  ctx.transform = noop(null);
  ctx.upgradeItem = noop(false);
  ctx.equipDirect = noop(false);
  ctx.destroyPiece = noop(false);
  ctx.offerChess = noop(false);
  ctx.offerItems = noop(false);
  ctx.setShopSlot = noop(false);
  ctx.freeShopChess = noop(0);
  ctx.addDeployCap = noop(ps.deployCap);
  ctx.setDeployCapAtLeast = noop(ps.deployCap);
  ctx.setBondCountBonus = noop(undefined);
  ctx.setDeviceActive = noop(undefined);
  ctx.setTileOverride = noop(undefined);
  ctx.addEffect = noop(null);
  ctx.removeEffect = noop(false);
  ctx.setEffectCounter = noop(false);
  ctx.addBounty = noop(undefined);
  ctx.offerBountyChoice = noop(undefined);
  ctx.offerCommandChoice = noop(undefined);
  ctx.pushRewardOffer = noop(null);
  ctx.toast = noop(undefined);
  ctx.ticker = noop(undefined);
  ctx.giftTicker = noop(undefined);
  ctx.counter = counter;
  ctx.setCounter = (k, v) => { if (typeof k === 'string' && Number.isFinite(v)) shadow.set(k, v); return counter(k); };
  ctx.incCounter = (k, n = 1) => { if (typeof k !== 'string' || !Number.isFinite(n)) return counter(k); shadow.set(k, counter(k) + n); return counter(k); };
  // a handler that reaches a teammate's ctx is bound by the same contract
  const sub = (p) => applyPreviewGuard(makeCtx(m, p, source, hook, null), p, m, source, hook);
  ctx.teammates = () => m.alivePlayers().filter((p) => p !== ps).map(sub);
  ctx.player = (playerId) => { const p = m.players.get(playerId); return p && p.alive ? sub(p) : null; };
  return ctx;
}

/**
 * @param {import('./Match.js').Match} m
 * @param {import('./PlayerState.js').PlayerState} ps
 * @param {object} source
 * @param {string} hook
 * @param {object|null} [ev] the event being dispatched (onPrice: ctx.modifyPrice / ctx.setPrice edit ev.price)
 */
export function makeCtx(m, ps, source, hook, ev = null, preview = null) {
  // Counter namespace of this handler call: '' for an ordinary effect ref, `<ref id>::` for a 策略「管理员」copy
  // (server/match/hextech.js addHexRef copySeq) — the copy is a second ref of the same card and must keep its own
  // ladder/total counters (see the counters section below).
  // 例外（业主 2026-11-01「多张卡（含复制）不重复发」）：`data.sharedCounters === true` 的 ref —— 层数里程碑
  // （`effect.onLayers.layerGift`，目前只有绿洲）的 rung 是「每档一次/局」，复制出来的第二份 ref 必须与原件共用同一个
  // 计数器，否则同一档会发两次。addHexRef 会给这类卡打上这个标记。
  const sharedCounters = !!(source && source.ref && source.ref.data && source.ref.data.sharedCounters === true);
  const COUNTER_PREFIX = source && source.ref && source.ref.data && Number(source.ref.data.copySeq) > 1 && !sharedCounters ? `${source.ref.id}::` : '';
  // the player's view of the data: its slotted 自选 slots are its operators (0.2.0, player/diy.js) — chessRecord,
  // pieceBonds, a strategy's / 特质's bond and tier reads see the operator; the match's GameData for everyone else
  const gd = ps.gd || m.gd;
  const rng = preview?.rng ?? m.rngMeta;
  // The roll helpers only read pools/data; shadow their RNG receiver without replacing the live match stream.
  const rolls = preview ? Object.assign(Object.create(m), { rngMeta: rng }) : m;
  const view = (p) => (p ? ps.pieceView(p) : null);
  // the piece whose per-round counters a handler reads: an owned one, or the handler's own source copy that a merge
  // consumed during this refresh dispatch — it still witnessed the refresh (EffectDispatcher._garrisons, GitHub #627)
  const counted = (uid) => {
    const l = ps.find(uid);
    if (l) return l.piece;
    const p = source && source.piece;
    return p && p.uid === uid && p.mergedInto != null ? p : null;
  };
  const ctx = {
    hook,
    source,
    playerId: ps.playerId,
    seat: ps.seat,
    name: ps.name,
    get round() { return m.round; },
    get phase() { return m.phase; },
    modeId: m.modeId,
    difficulty: m.difficulty,
    isSolo: m.isSolo,
    isCoop: !m.isSolo,
    data: gd.raw,
    gd,
    rng,
    /**
     * A seed of its own for this match, named by `salt` (server/sim/rng.js deriveSeed of the match seed). It draws
     * nothing by itself: a handler that needs an independent stream makes one (createRng(ctx.seedFor('…'))). Two
     * properties make it the right tool for a 「每回合…」 global strategy: the stream is independent of the match's own
     * (shop / wave / draft / meta) streams, so it cannot shift them, and every player who asks with the same salt in
     * the same round gets the same seed — so a draw over the round's own enemies gives the whole team the same count,
     * the same units and the same enemies (鸭爵's 神秘顾客, GitHub #839). The stats preview and the bot rehearsals
     * derive the same seed, so a card never disagrees with the battle it describes.
     */
    seedFor: (salt) => deriveSeed(m.seed, String(salt)),    log: (msg) => m.log.info?.(`[meta ${m.roomCode}] ${ps.playerId}: ${msg}`),

    // ---- reads
    funds: () => ps.funds,
    lp: () => ps.lp,
    alive: () => ps.alive,
    bandId: () => ps.bandId,
    teamMedicGranted: () => m.teamMedicGranted(),
    shopLevel: () => ps.shop.level,
    bond: (id) => (ps.bonds[id] ? { ...ps.bonds[id] } : null),
    bonds: () => Object.fromEntries(Object.entries(ps.bonds).map(([k, v]) => [k, { ...v }])),
    bondActive: (id) => !!(ps.bonds[id] && ps.bonds[id].active),
    bondCount: (id) => (ps.bonds[id] ? ps.bonds[id].count : 0),
    /** 紧急拨款 / 三连透支 / 升级刷新 (§29.34): the own bond with the most MEMBERS (null when the board holds none). */
    topMemberBond: () => topMemberBondOf(ps),
    /** 盟约寄生 (§29.34): the own ACTIVE bond with the most LAYERS (null when none is active). */
    topLayerBond: () => topLayerBondOf(ps),
    /**
     * A bond's layers as the MILESTONE readers see them. 圣约回响 (§29.34) adds +50 % to this VIEW while the player owns
     * it — the stored `ps.layers` (and every gain, and the battle input) never move, and 盟约 ACTIVATION is a member count,
     * so only the layer-threshold payouts follow it (server/sim/content/bonds/addon/meta.js: the coin milestones, 远见's
     * discount tiers, 奇迹's free-refresh probability, 维多利亚's item milestones).
     */
    layers: (id) => {
      const v = ps.layers[id] || 0;
      const mul = bondLayerViewMulOf(ps);
      return mul === 1 ? v : Math.floor(v * mul + 1e-9);
    },
    /**
     * 盟约寄生 (业主 2026-10-21): the player's STORED bond layers, without 圣约回响's view multiplier — the teammate's
     * 「上一回合叠了多少层」 must be the real gain, and the caller keeps its own baseline from this same reader.
     */
    rawLayers: () => ({ ...(ps.layers || {}) }),
    board: () => boardOrder(ps.board).map(({ r, c, piece }) => ps.pieceView(piece, [r, c])),
    hand: () => ps.hand.map(view),
    temp: () => ps.temp.map(view),
    /** View of an owned piece + `area` ('board'|'hand'|'temp'|'equipped'), `holderUid`, and `row`/`col` on the board. */
    piece: (uid) => {
      const l = ps.find(uid);
      if (!l) return null;
      const v = { ...(l.area === 'board' ? ps.pieceView(l.piece, parseKey(l.key)) : view(l.piece)), area: l.area, holderUid: l.holder ? l.holder.uid : null };
      if (l.area === 'hand' || l.area === 'temp') v.idx = l.idx;
      return v;
    },
    /**
     * Board piece standing on (row, col) (row/col included, and its `dir`), or null. "身前一格" of a piece is one step
     * along its facing: sim/dir.js frontOf(row, col, piece.dir) (content/support/meta.js frontPiece / behindPiece).
     */
    pieceAt: (row, col) => { const p = Number.isInteger(row) && Number.isInteger(col) ? ps.board.get(tileKey(row, col)) : null; return p ? ps.pieceView(p, [row, col]) : null; },
    chessRecord: (id) => gd.chess(id),
    /** Bonds a chess piece counts for: its own + those granted by 变形同构体 pairings. */
    pieceBonds: (uid) => { const l = ps.find(uid); return l && l.piece.kind === 'chess' ? bondsOfPiece(gd, l.piece) : []; },
    /** 特质 of a chess piece: [{ garrisonId, effectKey, eventType, bb, bbStr, desc }]. */
    garrisonsOf: (uid) => {
      const l = ps.find(uid);
      const rec = l && l.piece.kind === 'chess' ? gd.chess(l.piece.id) : null;
      if (!rec || !Array.isArray(rec.garrisonIds)) return [];
      return rec.garrisonIds.map((gid) => gd.garrison(gid)).filter(Boolean)
        .map((g) => ({ garrisonId: g.garrisonId, effectKey: g.effectKey, eventType: g.eventType, bb: g.bb || {}, bbStr: g.bbStr || {}, desc: g.desc || '' }));
    },
    stats: () => ({ ...ps.stats }),
    roundStats: () => ({ ...ps.round }),
    /** 海克斯 (DESIGN §29): whether this player owns a hex — the ownership-only mechanics read it. */
    hexOwned: (id) => typeof id === 'string' && (ps.effects || []).some((e) => e && e.data && e.data.hexId === id),
    /**
     * The dispatcher event of the hook being run ({ round } / { piece, gain } / { result, lpLoss, perfect } / { amount } …),
     * or null. Read-only: onPrice writes through modifyPrice / setPrice.
     */
    event: () => (ev && typeof ev === 'object' ? ev : null),
    shopSlots: () => ps.shop.slots.map((s) => (s ? { kind: s.kind, id: s.id, basePrice: s.basePrice, sold: !!s.sold, frozen: !!s.frozen } : null)),

    // ---- counters (player scope, persistent)
    // A 策略「管理员」copy is a second ref of the SAME card (server/match/hextech.js addHexRef copySeq): its counters live
    // under `<ref id>::` so the two copies keep independent ladders — 神器整备's 段位、后勤整备's 阶级、心之钢's total —
    // instead of overwriting one another (业主 2026-10-26「复制后只会触发1个」).
    counter: (k) => (Number.isFinite(ps.counters[COUNTER_PREFIX + k]) ? ps.counters[COUNTER_PREFIX + k] : 0),
    setCounter: (k, v) => { if (typeof k === 'string' && Number.isFinite(v)) ps.counters[COUNTER_PREFIX + k] = v; return ps.counters[COUNTER_PREFIX + k] ?? 0; },
    incCounter: (k, n = 1) => { if (typeof k !== 'string' || !Number.isFinite(n)) return 0; const key = COUNTER_PREFIX + k; ps.counters[key] = (Number.isFinite(ps.counters[key]) ? ps.counters[key] : 0) + n; return ps.counters[key]; },
    /** Per-piece counter of the current round (0 in a new round / for a new piece, an elite merged this round included —
     *  PlayerState.pieceRoundCount). */
    pieceCounter: (uid, k) => { const p = counted(uid); return p ? ps.pieceRoundCount(p, k) : 0; },
    incPieceCounter: (uid, k, n = 1) => { const p = counted(uid); return p ? ps.bumpPieceRoundCount(p, k, n) : 0; },

    // ---- economy
    addFunds: (n, reason = '') => ps.addFunds(finiteInt(n), { reason }),
    /**
     * 海克斯 远见透支 (DESIGN §29): pay `n` target life. Never lethal — the floor is 1, because an alive player at 0 LP
     * outside SETTLE is an invariant violation (server/match/invariants.js) and elimination is not what the card means.
     */
    spendLp: (n) => {
      const v = finiteInt(n);
      if (!(v > 0)) return ps.lp;
      ps.lp = Math.max(1, ps.lp - v);
      ps.dirty();
      return ps.lp;
    },
    addPendingFunds: (n) => {
      const v = finiteInt(n);
      if (v > 0) {
        ps.pendingFunds += v;
        // 协议源石发到下回合的钱（战损回收 / 过路费 …）单独记一笔：回合开始时 `addFunds(income + pending, 'income')`
        // 把它整笔付出去，而 `addFunds` 按这个数把「协议源石那部分」从 n19 的一回合获得上限里豁免掉
        // （业主 2026-11-01「海克斯提供的钱不计入 n19 的 30 块上限」）。非 hex 来源（盟约 / 特质 / 策略）不记，
        // 照旧受上限约束。
        if (source && typeof source.key === 'string' && source.key.startsWith('hex:')) {
          ps.pendingHexFunds = Math.max(0, Math.trunc(Number(ps.pendingHexFunds) || 0)) + v;
        }
        ps.dirty();
      }
      return v > 0 ? v : 0;
    },
    spendFunds: (n) => { const v = finiteInt(n); if (!ps.spend(v)) return false; ps._afterSpend(v, 'effect'); return true; },
    grantFreeRefresh: (n = 1) => { const v = finiteInt(n); if (v > 0) { ps.shop.freeRefreshes += v; ps.dirty(); } return ps.shop.freeRefreshes; },
    /**
     * 可露希尔大降价: every purchase costs nothing while the card's free-refresh window is open (the owner's ruling
     * 2026-10-18 「免费购买是在三次刷新内有效」). `n` = the refreshes the window holds: economy.js refresh() spends one,
     * round.js startRound closes it. Chess and equipment alike; economy.js priceOf reads it.
     */
    openFreeBuyWindow: (n = 1) => { const v = finiteInt(n); if (v > 0) { ps.shop.freeBuyWindow = v; ps.dirty(); } return ps.shop.freeBuyWindow; },
    /**
     * 海克斯 虚空形态 (§29.23): the pick empties the purse. Not a spend — no `stats.gold`, no onSpend, no onPrice — it
     * is the card taking the gold away, so the round's spend bookkeeping stays honest.
     */
    zeroFunds: () => {
      const had = ps.funds;
      if (had > 0) { ps.funds = 0; ps.dirty(); }
      return had;
    },
    /**
     * 海克斯 天人形态 (§29.23): one FREE 调度中心 level. The CARD pays: its price is granted as hex income and the
     * ordinary paid path then runs, so the audit's exact-price check (`f0 − funds === price`) still holds and the
     * level-up announces itself exactly like a bought one. False at the cap (or when the ordinary path refuses).
     */
    levelUpFree: () => {
      if (ps.shop.level >= gd.maxShopLevel) return false;
      const price = Math.max(0, finiteInt(ps.shop.upgradePrice));
      // `force`：这笔钱只是**过路**（发进来、同一步立刻按原价扣出去），不是玩家「获得」的资金 —— 否则
      // 协议等级 19 的一回合获得上限（业主 2026-10-29「把这个负面做成 n19」）没额度时，天人形态会变成从玩家自己的
      // 钱包里扣升级费
      ps.addFunds(price, { reason: 'hex', force: true });
      const res = ps.levelUp();
      if (!(res && res.ok)) { ps.addFunds(-price, { reason: 'hex', force: true }); return false; }
      return true;
    },
    /**
     * 海克斯 恶魔形态 (§29.23): the AI takes over this round's SPENDING — 调度中心 upgrades first, then buys and
     * refreshes until the funds are gone. It never places units or equips items, so the player's own board work is
     * untouched. Returns how many actions it took (0 when the mode refuses to run a bot prep).
     */
    demonTakeover: () => (typeof m.botSpendOnly === 'function' ? m.botSpendOnly(ps) : 0),

    // ---- prices (onPrice only; the same as writing ev.price)
    modifyPrice: (delta) => { if (hook === 'onPrice' && ev && Number.isFinite(delta)) ev.price = Math.max(0, (Number(ev.price) || 0) + delta); return ev ? ev.price : null; },
    setPrice: (v) => { if (hook === 'onPrice' && ev && Number.isFinite(v)) ev.price = Math.max(0, v); return ev ? ev.price : null; },

    // ---- layers
    addLayers: (bondId, n, opts = {}) => ps.addLayers(bondId, n, { requireActive: !!opts.requireActive, reason: opts.reason || source.key || '' }),
    /** 均衡盟约 (§29.34): set one bond's persistent layers to an absolute value (the mirror of `addLayers`). */
    setLayers: (bondId, n, opts = {}) => ps.setLayers(bondId, n, { reason: opts.reason || source.key || '' }),

    // ---- pieces
    grantChess: (chessId, opts = {}) => {
      if (!ps.alive) return null;
      let id = chessId;
      if (opts.golden) id = gd.goldenIdOf(chessId) || chessId;
      if (!gd.chess(id)) return null;
      const base = gd.baseIdOf(id);
      // "some effects fail when the cap is hit" (research 06 §7): by default a chess of the pool needs a free copy (a
      // 自选 piece: one of the player's own stock — player/diy.js poolOf)
      const pool = typeof ps.poolOf === 'function' ? ps.poolOf(base) : m.pool;
      if (opts.requirePool !== false && pool.has(base) && pool.left(base) < 1) return null;
      const p = ps.acquireChess(id, { source: opts.source || source.key || 'effect', toTemp: !!opts.toTemp, fromPool: opts.fromPool !== false });
      // 「歌蕾蒂娅：获得斯卡蒂」 — every silent grantChess (a 特质, 余 SERVER_MOST_BOND, a band, an item, a choice).
      // opts.toast === false skips it. A caller that already says the same thing should pass that.
      if (p && opts.toast !== false) {
        const got = gd.chess(p.id);
        const name = got && got.name;
        if (name) {
          const who = grantSpeaker(gd, source);
          m.toast(ps, 'info', who ? msg('{who}：获得{name}', { who: dn(who), name: dn(name) }) : msg('获得{name}', { name: dn(name) }));
        }
      }
      return p ? view(p) : null;
    },
    grantItem: (itemId, opts = {}) => {
      if (!ps.alive || !gd.item(itemId)) return null;
      const p = ps.acquireItem(itemId, {
        source: opts.source || source.key || 'effect',
        toTemp: !!opts.toTemp,
        deferMerge: ps._deferItemMerge > 0,
        requirePool: opts.requirePool !== false,
      });
      return p ? view(p) : null;
    },
    /**
     * Random chess id from the shared pool (copy-weighted) — and the player's own 自选 stock (player/diy.js
     * diyStockEntries, 0.2.0: 「自选干员放入后模拟中的补给池随机范围也将被相应扩大」). opts: { maxTier, tier, bond, filter(id),
     * tierExemptChess }; bonds are read through the player's data view (a slotted slot: its operator's).
     */
    rollChess: (opts = {}) => {
      const f = (id) => {
        if (opts.bond) { const c = gd.chess(id); if (!c || !Array.isArray(c.bonds) || !c.bonds.includes(opts.bond)) return false; }
        return typeof opts.filter === 'function' ? !!opts.filter(id) : true;
      };
      let extra = typeof ps.diyStockEntries === 'function' ? ps.diyStockEntries() : null;
      // 0.4.0（业主 2026-11-17「按4.0的来」）：tierExemptChess = 调用方点名「允许越过调度中心等级」的那几张。
      // 只有**显式标记**（data 里 recruitTierExempt === true）、隐藏、非精锐、非自选、不在商店池里的普通形态才够格；
      // 它们以 tierExempt 条目并进 extra，于是 pool._eligible 只对 maxTier 放行（精确 tier 抽仍不放行）。
      // 用得上它的就是 简易通讯机：暴躁铁皮是 5 阶的隐藏干员（策略发放），普通抽取永远够不到它。
      if (Array.isArray(opts.tierExemptChess) && opts.tierExemptChess.length) {
        const exempt = [];
        // [ASSUMED] 混在候选里时按既有的每阶副本权重计；官方没有公布权重（与 0.4.0 同一条注释）。
        for (const id of new Set(opts.tierExemptChess)) {
          const rec = gd.chess(id);
          if (rec?.recruitTierExempt !== true || !rec.isHidden || rec.isGolden || rec.isDiy || m.pool.has(id) || m.chessExcluded(rec)) continue;
          exempt.push([id, { tier: gd.tierOf(id), left: gd.poolCopies(id), tierExempt: true }]);
        }
        if (exempt.length) extra = [...(extra || []), ...exempt];
      }
      // the DRAW SOURCE: the player's own pool in the 100-seat variant, the shared one today (player/rules.js mainPool;
      // the identical object when the switch is off — docs/PS100-MIGRATION.md §10-A)
      const src = typeof ps.mainPool === 'function' ? ps.mainPool() : m.pool;
      return src.roll(rng, { maxTier: Number.isInteger(opts.maxTier) ? opts.maxTier : 6, tier: Number.isInteger(opts.tier) ? opts.tier : null, filter: f, extra, ignoreCounts: opts.ignoreCounts === true });
    },
    rollItem: (opts = {}) => rolls.rollItemId(opts),
    /** A GOLDEN (进阶) item id of that tier, from the shared stock (后勤整备 — `m.rollGoldenItemId`). */
    rollGoldenItem: (opts = {}) => m.rollGoldenItemId(opts),
    /**
     * Roll a choices.json pool: equip pools → { kind: 'item', id }; chess pools (items / weighted / shopEligible with
     * tier, minTier, bond, golden) → { kind: 'chess', id, golden } (a pool chess needs a free copy). null when empty.
     */
    rollPool: (poolId, opts = {}) => rolls.rollPool(poolId, {
      shopLevel: ps.shop.level,
      // a shared-pool draw also takes the player's 自选 stock, its bonds read through the player's view (rollChess)
      extra: typeof ps.diyStockEntries === 'function' ? ps.diyStockEntries() : null, chessOf: (id) => gd.chess(id),
      ...opts,
    }),
    /**
     * Run another owned chess's 特质 of `eventType` now (SERVER_GAIN / SERVER_PREP_START / SERVER_PREP_FIN /
     * SERVER_CHESS_SOLD / SERVER_REFRESH_SHOP). opts.asUid: run them as if they belonged to that piece. Returns the
     * number of handlers run (nesting is depth-capped).
     */
    triggerGarrisons: (uid, eventType, opts = {}) => {
      const l = ps.find(uid);
      if (!l || l.piece.kind !== 'chess' || typeof eventType !== 'string') return 0;
      const as = opts.asUid != null ? ps.find(opts.asUid) : null;
      if (opts.asUid != null && (!as || as.piece.kind !== 'chess')) return 0;
      return m.dispatcher.triggerGarrisons(ps, l.piece, eventType, { asPiece: as ? as.piece : null, triggeredBy: source.key || null });
    },
    promote: (uid) => { const l = ps.find(uid); return l ? ps.promote(l.piece) : false; },
    /** 突变细胞's transformation: destroy a chess piece wherever it stands (its equipment returns to the hand first), then
     *  gain `chessId` like any gained operator — hand, overflow temp, a completed merge as usual
     *  (PlayerState.transformChess). Returns the gained piece's view (the elite after a merge) or null. */
    transform: (uid, chessId) => { const l = ps.find(uid); if (!l || l.piece.kind !== 'chess') return null; const p = ps.transformChess(l.piece, chessId); return p ? view(p) : null; },
    /** Normal item piece → its golden version in place. */
    upgradeItem: (uid) => { const l = ps.find(uid); return l && l.piece.kind === 'item' ? ps.upgradeItem(l.piece) : false; },
    /** Attach an owned hand/temp item to an owned chess without equip effects (copies, restores). */
    equipDirect: (itemUid, chessUid) => {
      const il = ps.find(itemUid);
      const cl = ps.find(chessUid);
      if (!il || il.piece.kind !== 'item' || il.area === 'equipped' || !cl || cl.piece.kind !== 'chess' || cl.area === 'equipped') return false;
      ps._detach(il);
      ps._attach(cl.piece, il.piece);
      ps.checkItemMerges();
      ps.recompute();
      return true;
    },
    destroyPiece: (uid) => {
      const l = ps.find(uid);
      if (!l) return false;
      ps._detach(l);
      if (l.piece.kind === 'chess') {
        ps.removeTokensOf(l.piece.uid);
        const lost = [];
        for (const it of l.piece.items || []) {
          if (!ps.stow(it, { allowTemp: true })) lost.push(it);
        }
        l.piece.items = [];
        ps.returnCopies(l.piece);
        ps.checkItemMerges(); // the returned equipment auto-merges like any gain
        for (const it of lost) ps.releaseItemStock(it);
      } else if (l.piece.kind === 'item') ps.releaseItemStock(l.piece);
      ps.recompute();
      return true;
    },
    /** Queue a free pick-one offer of chess (shop.rewardOffer; `label` defaults to offerLabel(source), the bar's header). */
    /**
     * 再开一次**奖励选卡**（晋升奖励那条通道：三选一免费拿一名干员）。
     * 「复奏」band_bonus 的 `promote_char_extra_award` 用它给「额外的晋升奖励」—— 与晋升自己那次同一条路，
     * 于是 UI（shop.rewardOffer）、快照、冷却、AI 取卡全都不需要第二套。
     * @param {string} [from] 来源标记（写进 offer.source，默认 'effect'）
     */
    pushRewardOffer: (from = null) => ps.pushRewardOffer(typeof from === 'string' && from ? from : (source.key || 'effect')),
    // picks（0.4.0）：一份 offer 取几格；缺省 / 1 = 历来的一选即关（prep.js pickReward 的 multi 分支）。
    offerChess: (ids, opts = {}) => !!ps.pushRewardOffer(opts.source || source.key || 'effect', { ids, tier: opts.tier ?? null, label: opts.label ?? offerLabel(gd, source), picks: opts.picks ?? null }),
    /** Queue a free pick-one offer of items (shop.rewardOffer with slots of kind 'item'). */
    offerItems: (ids, opts = {}) => !!ps.pushItemOffer(ids, { source: opts.source || source.key || 'effect', tier: opts.tier ?? null, label: opts.label ?? offerLabel(gd, source), picks: opts.picks ?? null }),
    setShopSlot: (i, slot) => {
      if (!Number.isInteger(i) || i < 0 || i >= ps.shop.slots.length) return false;
      if (slot == null) { ps.shop.slots[i] = null; ps.dirty(); return true; }
      const kind = slot.kind === 'item' ? 'item' : 'chess';
      if (kind === 'chess' ? !gd.chess(slot.id) : !gd.item(slot.id)) return false;
      const basePrice = Number.isFinite(slot.price) ? Math.max(0, Math.trunc(slot.price)) : kind === 'chess' ? gd.chessPrice(slot.id) : gd.itemPrice(slot.id);
      ps.shop.slots[i] = { kind, id: slot.id, basePrice, free: slot.free === true, frozen: !!slot.frozen, sold: false };
      ps.dirty();
      return true;
    },
    /** 电表倒转·改 (§29.34): mark this refresh's unsold chess slots free; returns how many. */
    freeShopChess: () => ps.freeShopChess(),
    addDeployCap: (n) => { const v = finiteInt(n); ps.deployCapBonus += v; ps.dirty(); return ps.deployCap; },
    setDeployCapAtLeast: (n) => { const v = finiteInt(n); if (v > ps.deployCapMin) { ps.deployCapMin = Math.min(v, 12); ps.dirty(); } return ps.deployCap; },
    /**
     * 盟约所需人数的增减，按**来源**记账（业主 2026-10-25「这因小失大和盟约之主卡一起又出bug了」）。
     *
     * It used to ASSIGN `ps.bondCountBonus[bondId] = n`, one number per bond shared by every card. Two cards touching the
     * same bond overwrote each other — and that was a real, measurable bug: 盟约之主 clears its previous pick to 0 at
     * every round start, which erased 因小失大's +1 sitting in the same slot (1 → 0). Now each source keeps its own line
     * in `ps.bondCountBonusBySource`, and `bondCountBonus` is their sum, so no card can ever clobber another's number.
     *
     * `source` identifies WHO wrote it: the effect ref id (`hex:<id>`, or `hex:<id>#<copySeq>` for a 管理员 copy) plus
     * an optional tag, so one card can own several independent lines (盟约之主's per-round pick vs. a future card's).
     * Writing 0 removes the line (that is how 盟约之主 un-picks its previous bond).
     */
    setBondCountBonus: (bondId, n, opts) => {
      if (!gd.bond(bondId) || !Number.isInteger(n)) return;
      // WHO is writing. The dispatcher hands `{ ...source, key }` to makeCtx, and for a hex ref the source carries the
      // EffectRef — whose `id` already ends in `#<copySeq>` for a 管理员 copy, so the two copies keep separate lines.
      // Fall back to `source.key` (always present) and only then to a constant, so a card with no ref still works.
      const ref = source && source.ref ? source.ref : null;
      const who = (opts && typeof opts.source === 'string' && opts.source)
        || (ref && (ref.id || ref.key))
        || (source && source.key)
        || 'effect';
      const byBond = ps.bondCountBonusBySource || (ps.bondCountBonusBySource = {});
      const mine = byBond[who] || (byBond[who] = {});
      if (n === 0) delete mine[bondId];
      else mine[bondId] = n;
      if (!Object.keys(mine).length) delete byBond[who];
      // materialize the sum every reader already uses
      const sum = {};
      for (const lines of Object.values(byBond)) {
        for (const [bid, v] of Object.entries(lines || {})) {
          if (!Number.isFinite(v) || !v) continue;
          sum[bid] = (sum[bid] || 0) + v;
        }
      }
      ps.bondCountBonus = sum;
      ps.recompute();
    },
    setDeviceActive: (alias, on) => { if (typeof alias === 'string') { ps.deviceOverrides[alias] = !!on; ps.invalidateDeployMap(); ps.dirty(); } },
    setTileOverride: (r, c, cls) => { if (Number.isInteger(r) && Number.isInteger(c) && ['melee', 'ranged', 'none'].includes(cls)) { ps.tileOverrides[`${r},${c}`] = cls; ps.invalidateDeployMap(); ps.dirty(); } },

    /**
     * 潘多拉魔盒 (the owner's list of 2026-10-15): replace EVERY hex this player owns — the card that is running
     * included — with a random 3阶 one, and return the ids granted.
     *
     * WHY IT LIVES HERE and not in applySpec: the replacement has to re-enter the pick pipeline
     * (server/match/hextech.js applyHex), which is match-level state the sim-side ctx cannot reach — the same reason
     * 镜像协议's arm and 债务's watcher are match-side. The import is static because the edge already existed in the
     * other direction (this module already imported three readers from ./hextech.js).
     *
     * The old refs are dropped FIRST, so the new cards are not deduped away by addHexRef's one-ref-per-hex rule.
     *
     * 卡面（`data/hextech.json hex_pandora`）：「获得时，将你已拥有的所有协议源石（含本张）随机更换为 3 阶协议源石」。
     * 两条都由这句话推出来，缺一条就少一张（业主 2026-11-03 报告：第六回合换牌换出潘多拉时，「潘多拉没有将本身替换成
     * 另外一个源石协议」就消失，于是少了一个协议源石）：
     *   1. **换回来的张数必须等于换掉的张数**。`addHexRef` 是「一张卡一个 ref」，所以换回一张已经发过的同名卡等于没发 ——
     *      旧代码每次独立从池子里抽，抽重了就被去重掉，玩家手上凭空少一张（实测 3 张换回 2 张）。现在按 `taken` 去重
     *      抽（同一次 `replaceHexes` 内不重复）；池子真的抽干时发**第二个 ref**（`applyCopiedHex`，与策略「管理员」/
     *      复制同一种「同一张卡的第二个 ref」），张数仍然对得上。
     *   2. **潘多拉自己不在替换池里**（「更换为」另外一个 3阶卡）。旧代码只把池子按阶位过滤，于是它能把**自己**抽回来；
     *      而 `applyHex` → onHexPick → 本函数会再次把全部牌清空重抽，一路撞到派发器的 MAX_DEPTH，最后手上只剩一张牌
     *      （实测 4 张换完剩 1 张）。注释里写着「cannot be drawn back as its own replacement」，代码却一直没有做。
     */
    replaceHexes: () => {
      // hexPlayerPool() returns the RECORDS themselves (not ids) — verified against the built data, where every
      // element carries `id` / `rarity` / `effect`. Filtering the array as if it held ids found nothing and the card
      // silently did nothing, so the shape is read off the elements.
      // 核心盟约专属协议 (业主 2026-10-24): the replacement pool is the player's OWN offer pool — a 专属 3阶 card whose bond
      // is not active must not be handed out by 潘多拉 either (hexPoolFor = bans + requiresBond).
      const pool = typeof gd.hexPlayerPool === 'function' ? hexPoolFor(ps, gd) : [];
      const prism = pool.filter((rec) => rec && rec.rarity === 'prismatic' && typeof rec.id === 'string'
        && rec.id !== PANDORA_HEX_ID);
      // 一张可换的 3阶牌都没有（工坊包的池子极小 / 只有潘多拉自己）：一张都不动 —— 旧 refs 还完好，玩家不会因此少牌。
      if (!prism.length) return [];
      const mine = (ps.effects || []).filter((e) => e && typeof e.key === 'string' && e.key.startsWith('hex:'));
      const n = mine.length;
      if (!n) return [];
      // drop every owned hex ref (the card's own included)
      ps.effects = (ps.effects || []).filter((e) => !(e && typeof e.key === 'string' && e.key.startsWith('hex:')));
      ps.dirty();
      const granted = [];
      /** 本次已经发出去的 id —— 同名卡在这一轮里不再抽第二次（第二次发等于没发，见上面第 1 条）。 */
      const taken = new Set();
      for (let i = 0; i < n; i++) {
        const candidates = prism.filter((rec) => !taken.has(rec.id));
        // 池子抽干（3阶卡比手上的牌还少）：从全部候选里抽，发第二个 ref，张数照旧
        const list = candidates.length ? candidates : prism;
        const rec = list[Math.min(list.length - 1, Math.floor(m.rngHex() * list.length))];
        if (!rec) continue;
        taken.add(rec.id);
        granted.push(rec.id);
        try {
          if (candidates.length) applyHex(m, ps, rec);
          else applyCopiedHex(m, ps, rec, { depth: 1, copiedBy: PANDORA_HEX_ID });
        } catch (e) { m.reportError(`hex ${rec.id} (pandora)`, e); }
      }
      return granted;
    },
    // ---- effects (EffectRef: { id, key?, name, desc, iconKind, iconId, counter?, battle?, params?, data?, hidden? })
    addEffect: (ref) => {
      if (!ref || typeof ref.id !== 'string') return null;
      const existing = ps.effects.find((e) => e.id === ref.id);
      if (existing) {
        // MERGE the nested `params`, never replace them: one EffectRef is written by several owners (the match stamps a
        // card at the pick, the sim's round/battle hooks write the same ref later), and a writer that passes a partial
        // `params` used to DROP every field it did not mention — `onBattleStart.lastDitchArm` erased 背水一战's
        // `lastDitch.window` on the first battle, so the 锁血 stopped holding in its second round (业主 2026-10-26
        // 「背水一战锁血没触发」). With this merge a writer only has to pass what it OWNS.
        const nested = !!(ref.params && typeof ref.params === 'object' && !Array.isArray(ref.params)
          && existing.params && typeof existing.params === 'object' && !Array.isArray(existing.params));
        Object.assign(existing, nested ? { ...ref, params: { ...existing.params, ...ref.params } } : ref);
        ps.dirty();
        return existing;
      }
      const e = { iconKind: 'choice', battle: true, ...ref };
      ps.effects.push(e);
      ps.dirty();
      return e;
    },
    removeEffect: (id) => { const i = ps.effects.findIndex((e) => e.id === id); if (i < 0) return false; ps.effects.splice(i, 1); ps.dirty(); return true; },
    effect: (id) => ps.effects.find((e) => e.id === id) ?? null,
    /**
     * The EffectRef **this handler call runs for** (`source.ref`) — null for a bond / item / band / global handler.
     * Use it, not `effect('hex:<id>')`, for state that belongs to ONE ref: 策略「管理员」/ 复制 own a SECOND ref of the
     * same card with its own id (`hex:<id>#<copySeq>`, server/match/hextech.js addHexRef), and a lookup by the base id
     * always answers with the FIRST one. 业主 2026-10-27「多个盟约寄生有bug，好像是只会寄生最后一个人」: both copies
     * wrote and read the first ref, so only the last pick's partner was ever drained from.
     */
    selfRef: () => (source && source.ref ? source.ref : null),
    setEffectCounter: (id, v) => { const e = ps.effects.find((x) => x.id === id); if (!e) return false; e.counter = v; ps.dirty(); return true; },

    // ---- bounties / choices
    addBounty: (card) => m.addBounty(ps, card),
    offerBountyChoice: (cards, sourceItemId) => m.offerBountyChoice(ps, cards, sourceItemId),
    /**
     * 「追随者们」band_random 的 `gain_band_skill_from_pool_in_prep`：开一张**指令替换**的选择卡
     * （server/match/regimenCommands.js commandChoiceCandidates 出候选，spDraft.offerCommandChoice 开）。
     * 与 offerBountyChoice 共用 personalChoice 通道，只多一个 kind='command'。
     * @param {number} [count] 给几张候选（官方 skill_change_2 = 2）
     */
    offerCommandChoice: (count = 2) => m.offerCommandChoice(ps, commandChoiceCandidates(ps), count),

    /**
     * 复制 (业主 2026-10-25)：「随机复制一个拥有协议源石，自身消失」 — the spec key `copyOwnedHex` reaches this.
     *
     * Both halves are match state and cannot live in the spec handler: a copy is another GAIN (`applyHex` is the only
     * door) and removing a card is deleting its EffectRef. The `onPick` dispatch is still running when the card fires,
     * so this only QUEUES: `applyHex` drains the queue right after the dispatch returns and before the next gain.
     * @param {boolean|number} spec the effect's own value (truthy = enabled)
     */
    queueHexCopy: (spec) => {
      if (!Array.isArray(ps.pendingHexCopies)) ps.pendingHexCopies = [];
      // the running card is the dispatch's own source ref (its `data.hexId` is the catalogue id)
      const ref = source && source.ref ? source.ref : null;
      const srcId = ref && ref.data && typeof ref.data.hexId === 'string' ? ref.data.hexId : null;
      ps.pendingHexCopies.push({ sourceHexId: srcId, spec });
    },

    // ---- messaging
    // a string or a shared/i18n.js msg(msgid, params)
    toast: (text, kind = 'info') => m.toast(ps, kind, text && typeof text === 'object' ? text : String(text)),
    ticker: (text) => m.tickerText(text && typeof text === 'object' ? text : String(text)),
    /**
     * CHAR_GIFT broadcast to this player: "{0}博士给你赠送了{1}" — named as this player sees the gift (a chess it fields as
     * its 补位 stand-in by the stand-in's name: 0.2.0, the owner's recall of the official mode, 2026-10-06).
     */
    giftTicker: (fromName, chessId, fromPlayerId = null) => {
      const c = gd.chess(chessId);
      const shown = c && typeof ps.fieldRecord === 'function' ? ps.fieldRecord(c) || c : c;
      m.tickerFor('CHAR_GIFT', [String(fromName), shown ? shown.name : String(chessId)], { to: ps.playerId });
      // the recipient bot thanks the sender when the gift was a real player's CHAR_GIFT (enabled by default; SP_BOT_EMOTES=0 silences it)
      onGiftTicker(m, ps, fromPlayerId);
    },

    // ---- team
    teammates: () => m.alivePlayers().filter((p) => p !== ps).map((p) => makeCtx(m, p, source, hook, null)),
    player: (playerId) => { const p = m.players.get(playerId); return p && p.alive ? makeCtx(m, p, source, hook, null) : null; },
  };
  // the stats preview (g.unitStats): every persistent mutator becomes a dry run (docs/META.md, onBattleStart)
  if (ev && typeof ev === 'object' && ev.preview === true) return applyPreviewGuard(ctx, ps, m, source, hook);
  if (!preview) return ctx;
  const forPlayer = (p) => makeCtx(m, preview.players.get(p.playerId) || p, source, hook, null, preview);
  return previewContext(ctx, preview, {
    teammates: () => m.alivePlayers().filter((p) => p.playerId !== ps.playerId).map(forPlayer),
    player: (id) => { const p = m.players.get(id); return p?.alive ? forPlayer(p) : null; },
  });
}