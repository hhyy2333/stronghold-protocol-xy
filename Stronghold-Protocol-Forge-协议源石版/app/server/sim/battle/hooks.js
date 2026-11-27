// server/sim/battle/hooks.js — Battle methods: the hook bus (on / off / offOwner / emit, the MAX_HOOK_DEPTH guard and
// its chain diagnostics), the timers (after / every, run at the start of each tick), the isolation of content
// callbacks (_safe, _handlerError: a failing handler is skipped and counted; repeated engine errors end the battle as a
// timeout), and the per-pack CALL BUDGET (DESIGN §28.52).
//
// 调用预算（`pack.json.callBudget`）为什么落在这里而不是某一端：**这个文件在 Node 与浏览器里是同一段字节**
// （`server/sim` 两端共用），而预算的计数与回滚**必须**两端同规则 —— 两端若在不同的调用次数上回滚，之后的状态就
// 分叉了，而「同一份摘要 ⇒ 同一份行为」正是这个中间层存在的理由。规则本身（缺省值、`packCallAllowed`、回滚时记的
// 那笔错）住在 `shared/callBudget.js`；这里只做「按包记账 + 回滚」。
//
// 三个刻意的形状选择：
//   * **只盖 `pack` 字段，不动 `owner`**。既有的 `owner` 语义（`offOwner(unit)` 撤掉一个干员的全部 hook 与计时器，
//     `professions.js` / `spec.js` 的 `owner: 'lpMeter'`）一个字节都不改；预算账记在**另一个**字段上。
//   * **没声明预算的包一行都不多跑**：`_packBudget` 里没有这个包 ⇒ `_chargePackCall` 立刻返回 `true`。于是
//     module 档（内容文件 + kit 白名单 + 全能力）与今天逐字节相同。
//   * **回滚复用既有的那一套清扫**（与 `offOwner` 同一段循环，键从 `owner` 换成 `pack`），并跳过被撤 buff 的
//     `onRemove`：正在拆的就是这个包自己的东西，让它的回调再跑一轮只会给它一次在回滚里继续动手的机会。
// Installed on Battle.prototype by server/sim/Battle.js (a method container: never instantiated; `this` is the battle).

import { TICK, MAX_INTERNAL_ERRORS, MAX_HOOK_DEPTH } from '../constants.js';
import { callBudgetExhaustedReason, callBudgetOwner, packCallAllowed } from '../../../shared/callBudget.js';

let hookSeq = 0;

let schedSeq = 0;

/**
 * 同一个 label 下最多为多少个**不同的环**各留一条记录（`_depthError`）。指纹参与去重之后，环的入口稍有不同就是一条新的
 * 记录，而每条新记录都要付一次 `new Error`（抓调用栈）＋ `_chain()`。上限把「一场风暴」的格式化成本钉死在常数上 ——
 * 诊断要的是「还有别的环」，不是逐条列举每一次进入。
 */
const MAX_DEPTH_SIGNATURES = 8;

// 环指纹的滚动哈希（FNV-1a 的乘数与种子）：`Math.imul` 是 ECMA-262 精确规定的，两端遂位相同 ——
// 与 test/helpers/battleHarness.js 的 `hashOf` 同一套算法，只是这里的输入是整数而不是字符串。
const SIG_MUL = 16777619;
const SIG_SEED = 0x811c9dc5;

export class BattleHooks {
  // =============================================================================================================
  // hook bus

  on(name, fn, opts = {}) {
    if (typeof fn !== 'function') return null;
    // `pack`：这个 hook 属于哪个包（装载期由 `_withPackScope` 盖，缺省 null = 引擎自己的 / 官方内容）。
    const h = { name, fn, priority: Number(opts.priority) || 0, owner: opts.owner ?? null, pack: opts.pack ?? this._packScope ?? null, seq: ++hookSeq, removed: false, once: !!opts.once };
    const list = this._hooks[name] ?? (this._hooks[name] = []);
    let i = list.length;
    while (i > 0 && list[i - 1].priority < h.priority) i--; // loop-cap: hook list length
    list.splice(i, 0, h);
    return h;
  }

  off(nameOrHandle, fn) {
    if (nameOrHandle && typeof nameOrHandle === 'object') {
      const h = nameOrHandle;
      h.removed = true;
      const list = this._hooks[h.name];
      if (list) {
        const i = list.indexOf(h);
        if (i >= 0) list.splice(i, 1);
        if (!list.length) delete this._hooks[h.name];
      }
      return;
    }
    const list = this._hooks[nameOrHandle];
    if (!list) return;
    for (let i = list.length - 1; i >= 0; i--) if (!fn || list[i].fn === fn) { list[i].removed = true; list.splice(i, 1); }
    if (!list.length) delete this._hooks[nameOrHandle];
  }

  /** Remove every hook and scheduled callback registered with `owner`. */
  offOwner(owner) {
    for (const name of Object.keys(this._hooks)) {
      const list = this._hooks[name];
      for (let i = list.length - 1; i >= 0; i--) if (list[i].owner === owner) { list[i].removed = true; list.splice(i, 1); }
      if (!list.length) delete this._hooks[name];
    }
    for (const s of this._sched) if (s.owner === owner) s.cancelled = true;
  }

  hasHook(name) { return !!this._hooks[name]; }

  emit(name, ctx) {
    const list = this._hooks[name];
    if (!list) return ctx;
    // Recursion guard: handlers that re-trigger their own event (damaged → dealDamage → damaged …) would otherwise
    // recurse until a stack overflow, whose depth (and thus the outcome) depends on the machine — not deterministic.
    if (this._emitDepth >= MAX_HOOK_DEPTH) {
      this._depthError(`hookDepth:${name}`, null, name, 'hook nesting deeper than', 'handlers skipped');
      return ctx;
    }
    const arr = list.length === 1 ? [list[0]] : list.slice();
    const d = this._emitDepth++;
    this._frameCtx[d] = ctx;
    this._frameSig[d] = this._frameKey(d, name);
    try {
      for (const h of arr) {
        if (h.removed) continue;
        // 预算：这个包这一局还能不能被调。`false` = 不放行，而且它**已经**被回滚掉了（不是这里现拆）。
        if (h.pack && !this._chargePackCall(h.pack)) continue;
        this._frameName[d] = name;
        this._frameOwner[d] = h.owner;
        // 回调里新挂的 hook / 计时器 / buff 也归这个包（作用域会传下去），否则「在一个被预算限制的回调里
        // 再注册一批回调」就是一条自造的第二本账。
        const prevPack = this._packScope;
        if (h.pack) this._packScope = h.pack;
        try { h.fn(ctx, this); } catch (e) { this._handlerError(`hook:${name}`, h.owner, e); } finally { this._packScope = prevPack; }
        if (h.once) this.off(h);
        if (ctx && ctx.stopPropagation) break;
      }
    } finally {
      this._emitDepth--;
    }
    return ctx;
  }

  /**
   * 开一层帧时算这层的**环指纹**：把「这一层的帧名」按到达顺序揉进一个整数（父帧的指纹 × 乘数 ＋ 帧名序号）。
   *
   * 为什么要指纹：`_depthError` 的缓存键原来只有 `hookDepth:<事件名>`，于是同一场战斗里「先在一条环上记过 damaged、
   * 之后另一条完全不同的环也炸在 damaged」时，第二条只计数、不再留任何痕迹（0.19.49 的取舍，见 `_depthError`）。
   * 2026-11-06 的线上日志正是这样丢掉了一条环：22:19 那条（damaged ⇄ hit）记过之后，23:56 那条
   * （damaged → beforeStatus / statusApplied / fatal / kill / death）**一条新记录都没有** —— 第二条环不可见。
   *
   * 为什么是「算出来的整数」而不是拼出来的字符串：这是每个 hook 每一次 emit 都要走的路（0.19.49 就是把这个文件的
   * 热路径成本压下去才救回来的）。所以 ——
   *   * 帧名的序号住在 per-battle 的 `_frameKeys`（Map<string, int>）里，**每个名字只在第一次出现时**查一次表；
   *   * 之后每开一层帧只有一次 Map.get（O(1)、不 new 任何对象、不拼字符串）＋ 两次整数运算；
   *   * 指纹是账本状态而不是格式化产物，所以同一份摘要（同一个种子、同一串事件）必然算出同一个指纹 —— 确定性不受影响。
   * `Math.imul` 是 ECMA-262 精确规定结果的运算（不在 impl-approximated 的那批 Math 函数里），两端逐位相同。
   *
   * @param {number} d 这一层的深度（0 = 最外层）
   * @param {string} name 帧名（hook 事件名 / `_safe` 的 label）
   */
  _frameKey(d, name) {
    let k = this._frameKeys.get(name);
    if (k === undefined) { k = this._frameKeys.size; this._frameKeys.set(name, k); }
    return d > 0 ? (Math.imul(this._frameSig[d - 1], SIG_MUL) ^ k) : (SIG_SEED ^ k);
  }

  /**
   * The open hook/callback frames (outermost first) — names the loop when the nesting guard trips, e.g.
   * "chain: hit(enemy_1430_lrrook) > damaged(chess_char_3_18_a) > hit(enemy_1430_lrrook) > … > damaged".
   */
  _chain(last) {
    const id = (u) => (u && typeof u === 'object' ? (u.defId ?? u.name ?? '?') : u == null ? '' : String(u));
    const lab = (i) => {
      const o = this._frameOwner[i];
      let who = id(o);
      const c = this._frameCtx[i];
      if (!who && c && typeof c === 'object') { // global handler: show the units of the event instead
        const a = c.source ?? c.attacker ?? c.killer ?? null, t = c.target ?? c.unit ?? c.victim ?? c.enemy ?? null;
        who = a || t ? `${id(a)}→${id(t)}` : '';
      }
      return `${this._frameName[i]}${who ? `(${who})` : ''}`;
    };
    const n = this._emitDepth;
    const parts = [];
    for (let i = 0; i < Math.min(n, 4); i++) parts.push(lab(i));
    if (n > 12) parts.push('…');
    for (let i = Math.max(4, n - 8); i < n; i++) parts.push(lab(i));
    parts.push(last);
    return `chain: ${parts.join(' > ')}`;
  }

  // =============================================================================================================
  // scheduling

  after(seconds, fn, opts = {}) {
    const s = { due: this.time + Math.max(0, Number(seconds) || 0), fn, owner: opts.owner ?? null, pack: opts.pack ?? this._packScope ?? null, interval: 0, seq: ++schedSeq, cancelled: false, holdsBattle: !!opts.holdsBattle };
    s.cancel = () => { s.cancelled = true; };
    this._sched.push(s);
    return s;
  }

  every(seconds, fn, opts = {}) {
    const iv = Math.max(TICK, Number(seconds) || TICK);
    const s = { due: this.time + (opts.immediate ? 0 : iv), fn, owner: opts.owner ?? null, pack: opts.pack ?? this._packScope ?? null, interval: iv, seq: ++schedSeq, cancelled: false, count: 0, holdsBattle: false };
    s.cancel = () => { s.cancelled = true; };
    this._sched.push(s);
    return s;
  }

  _runScheduled() {
    if (!this._sched.length) return;
    const now = this.time + 1e-9;
    let due = this._sched.filter((s) => !s.cancelled && s.due <= now);
    if (!due.length) { if (this._sched.some((s) => s.cancelled)) this._sched = this._sched.filter((s) => !s.cancelled); return; }
    due.sort((a, b) => a.due - b.due || a.seq - b.seq);
    for (const s of due) {
      if (s.cancelled) continue;
      if (s.interval > 0) {
        let n = 0;
        while (s.due <= now && !s.cancelled && n++ < 8) { // loop-cap: battle.every at most 8 per tick
          // 预算由 `_safe` 记（它是每个内容回调的唯一入口 —— 在这里再记一次就是同一趟调两个数）。
          // 到顶时 `_rollbackPack` 已经把这个计时器 `cancelled` 掉，所以循环条件自己会停。
          s.count++;
          this._safe(() => s.fn(this, s), 'every', s.owner, s.pack);
          s.due += s.interval;
        }
        if (s.due <= now) s.due = this.time + s.interval;
      } else {
        s.cancelled = true;
        this._safe(() => s.fn(this, s), 'after', s.owner, s.pack);
      }
    }
    this._sched = this._sched.filter((s) => !s.cancelled);
  }

  // =============================================================================================================
  // 每局每插件的调用预算（DESIGN §28.52）
  //
  // 一本账 = 一个声明了 `pack.json.callBudget` 的包。规则本身（缺省 8000、什么算一次、回滚记什么错）住在
  // `shared/callBudget.js`；这里只负责「按包累计、到顶就把这个包整体拆掉」。

  /**
   * 开账：装载期一次（`server/sim/content/index.js` 跑每个包的 `install(battle)` 之前）。**没声明的包不会调它**
   * —— 这就是「按档启用」的落点，也是 module 档一行都不多跑的原因。
   * @param {string} packId @param {number} max 生效上限（`pack.json.callBudget.max`）
   */
  _declarePackBudget(packId, max) {
    if (typeof packId !== 'string' || !packId) return null;
    if (!Number.isInteger(max) || max < 1) return null;
    const entry = Object.freeze({ max });
    this._packBudget.set(packId, entry);
    return entry;
  }

  /**
   * 在这个包的作用域里跑一段：`on` / `after` / `every` / `addBuff` 建的东西因此都带上 `pack` 标记。
   * @template T @param {string} packId @param {() => T} fn @returns {T}
   */
  _withPackScope(packId, fn) {
    const prev = this._packScope;
    this._packScope = packId;
    try { return fn(); } finally { this._packScope = prev; }
  }

  /**
   * 记账：这一次调用放不放行。`false` = 不放行，**并且这个包已经被回滚了**（调用方只管跳过，不用再收尾）。
   * @param {string} packId
   */
  _chargePackCall(packId) {
    const entry = this._packBudget.get(packId);
    if (!entry) return true;                       // 没声明预算 ⇒ 不是沙箱档的包，一行都不多跑
    if (this._packRolled.has(packId)) return false; // 已经拆过了：它的东西都不在了，不再记第二次错
    if (!packCallAllowed(this._packUsed.get(packId) ?? 0, entry.max)) {
      this._rollbackPack(packId, entry);
      return false;
    }
    this._packUsed.set(packId, (this._packUsed.get(packId) ?? 0) + 1);
    return true;
  }

  /**
   * 回滚一个包：撤掉它**全部** hook 与计时器、撤掉它**标的** buff、记一笔点名到插件 id 的错。
   *
   * 与 `offOwner` 是同一套清扫（键从 `owner` 换成 `pack`），刻意不新造第二种「拆掉一个来源」的写法 —— 两份写法
   * 就是一个「撤干净了没有」的问题有两个答案。
   * @param {string} packId @param {{ max: number }} entry
   */
  _rollbackPack(packId, entry) {
    if (this._packRolled.has(packId)) return;
    this._packRolled.add(packId);
    for (const name of Object.keys(this._hooks)) {
      const list = this._hooks[name];
      for (let i = list.length - 1; i >= 0; i--) if (list[i].pack === packId) { list[i].removed = true; list.splice(i, 1); }
      if (!list.length) delete this._hooks[name];
    }
    for (const s of this._sched) if (s.pack === packId) s.cancelled = true;
    // 撤标了记号的 buff。**不跑 `onRemove`**：正在拆的就是这个包自己的东西，而这个包的回调已经被停掉了 ——
    // 让它在回滚途中再跑一轮，只会给它一次在被拆的同时继续动手的机会。
    for (const u of this.units) {
      if (!u || !u.buffs || !u.buffs.length) continue;
      for (let i = u.buffs.length - 1; i >= 0; i--) if (u.buffs[i].pack === packId) this._removeBuffAt(u, i, false);
    }
    this._handlerError(callBudgetOwner(packId), null, new Error(callBudgetExhaustedReason(packId, entry.max)));
  }

  // =============================================================================================================
  // callback isolation and errors

  /** Run a content callback (skill/buff/projectile/timer/install) isolated from errors; shares the hook depth guard.
   *  `pack` = 这个回调属于哪个包（预算账就是按它记的；`null` = 引擎自己的 / 官方内容，永远不记账）。 */
  _safe(fn, label, owner = null, pack = null) {
    const p = pack ?? this._packScope ?? null;
    if (p && !this._chargePackCall(p)) return undefined;
    if (this._emitDepth >= MAX_HOOK_DEPTH) {
      this._depthError(`hookDepth:${label}`, owner, label, 'callback nesting deeper than', 'skipped');
      return undefined;
    }
    const d = this._emitDepth++;
    this._frameName[d] = label;
    this._frameOwner[d] = owner;
    this._frameCtx[d] = null;
    this._frameSig[d] = this._frameKey(d, label);
    const prevPack = this._packScope;
    if (p) this._packScope = p;
    try { return fn(); } catch (e) { this._handlerError(label, owner, e); return undefined; } finally { this._emitDepth--; this._packScope = prevPack; }
  }

  /**
   * 递归闸门触发时记一笔错（`emit` / `_safe` 两处共用）。**只在真正会被记录的那一次**才付构造 `Error`（抓完整栈）与
   * `_chain()` 的代价 —— 重复的违规仍然计数（`errorCount`），但不再格式化。
   *
   * 为什么：2026-11-05 的事故是一条 `damaged` 环。每一圈都会撞到闸门，而每一圈都无条件 `new Error(...)` + `_chain()`
   * （后者要拼最多 12 个帧名），拼完之后绝大多数**立刻被 `_errKeys` 去重丢掉**。实测那次 `errorCount` 冲到 20001，
   * 也就意味着 20001 次 Error 构造与 _chain 全都白做 —— 2 核机器上这就是「CPU 被打满」的直接来源
   * (`sar` 里 5 % → 15–18 %)。格式化不该付在会被丢弃的路径上。
   *
   * 语义与原来逐字节等价：`errorCount` 每次 +1（`MAX_BATTLE_ERRORS` 强停判据依赖它），`errors[]` 仍有 100 条上限、
 * 仍走 `_handlerError` 的去重。区别只在**去重键**：从 `label` 变成 `label|sig`，sig 就是这一圈的环指纹（`_frameKey`）。于是：
 *   * **同一条环**每转一圈算出的 sig 相同 ⇒ 命中 ⇒ 只计数，不再 `new Error` / `_chain()` / 格式化（0.19.49 的收益不回退）；
 *   * **另一条结构不同的环** ⇒ sig 不同 ⇒ 一条新记录，errors[] 与日志里带上它自己的 `chain`（第二条环可见了）。
 *
 * 为什么指纹取「帧名的到达顺序」而不是 `_chain()` 的字符串：字符串是**每一次格式化**都要付的代价，而且环里帧名会
 * 随战况微变（同一圈换个人受伤，文本就变了）—— 拿它做键会让去重几乎失效，回到「每圈付一次格式化」的原点。
 * 到达顺序只会在**真的换了一条环**时改变，这正是要区分的那个量。
 *
 * **上限**：每个 label 最多留 `MAX_DEPTH_SIGNATURES` 条记录。指纹把「一场风暴」的条数从 1 条抬到了「不同入口的个数」，
 * 而不同入口在病态场景里也可以很多；没有上限，格式化成本就从常数变回随圈数增长。到顶之后新指纹只计数不再记 ——
 * 诊断要的是「还有别的环」，不是逐条列举每一次进入。
 *
 * 一句话：这仍然是**日志费的优化**，只是现在不再把「另一条环」一起丢掉。
   *
   * @param {string} label 错误标签（`hookDepth:<事件名>`）；与环指纹一起构成去重键
   * @param {any} owner 出错回调的 owner（`_chain` 的 who 由它决定；决定去重 key 的 `who` 也由它决定）
   * @param {string} frame 帧名（`_chain` 要的标签）
   * @param {string} head 消息前缀（`hook nesting deeper than` / `callback nesting deeper than`）
   * @param {string} tail 消息后缀（`handlers skipped` / `skipped`）
   */
  _depthError(label, owner, frame, head, tail) {
    // 缓存键 = `label|sig`：sig 是这一圈的**环指纹**（`_frameKey` 在开帧时算好的那个整数）。
    //   * 同一条环每转一圈算出的 sig 相同 ⇒ 命中缓存 ⇒ 计数照旧、不再格式化（0.19.49 那个 CPU 收益一个字不回退）；
    //   * 另一条**结构不同**的环 ⇒ sig 不同 ⇒ 一条新记录，带它自己的 `_chain`（2026-11-06 丢掉的那条环回来了）。
    // 指纹只由「帧名的到达顺序」决定：环里某帧换了 owner（战况变化）仍然是同一圈，仍然不再重复格式化 —— 这正好
    // 保住了 0.19.49 那个「按环去重、不按 chain 文本去重」的关键性质。
    const sig = this._frameSig[this._emitDepth > 0 ? this._emitDepth - 1 : 0];
    const seen = this._depthKeys.get(label);
    // 这条环记过了（或者这个 label 的记录额度已满）：只计数，不构造 Error / 不拼 _chain / 不格式化。
    // 「额度已满」也走快路是必须的 —— 否则一场风暴里每出现一个新指纹就重新付一次全价，正是 0.19.49 修掉的毛病。
    if (seen !== undefined && (seen.has(sig) || seen.size >= MAX_DEPTH_SIGNATURES)) {
      this.errorCount++;
      if (this.errorCount > this.maxBattleErrors && !this.finished && !this._forcing) this._forceEndTooManyErrors(label, owner);
      return;
    }
    // 一条**新的**环：付一次全价，让 errors[] / 日志带上它自己的 chain
    if (seen === undefined) this._depthKeys.set(label, new Set([sig]));
    else seen.add(sig);
    const message = `${head} ${MAX_HOOK_DEPTH}; ${tail} — ${this._chain(frame)}`;
    this._handlerError(label, owner, new Error(message));
  }

  /** `_handlerError` 里那段「错误太多 ⇒ 按超时强停」的收尾，供 `_depthError` 的快速路径复用（同一条判据、同一句日志）。 */
  _forceEndTooManyErrors(label, owner) {
    const who = owner && owner.defId ? owner.defId : (owner && owner.name) || '';
    this._forcing = true;
    try {
      this.logger.error?.(`[sim] battle force-ended as a timeout: ${this.errorCount} handler errors (cap ${this.maxBattleErrors}); last: ${label}${who ? ' (' + who + ')' : ''}`);
      this.forceEnd('timeout');
    } catch { this._hardFinish('timeout'); }
  }

  _handlerError(label, owner, e, internal = false) {
    this.errorCount++;
    const who = owner && owner.defId ? owner.defId : (owner && owner.name) || '';
    const key = `${label}|${who}|${e && e.message}`;
    if (!this._errKeys.has(key)) {
      this._errKeys.add(key);
      if (this.errors.length < 100) this.errors.push({ label, who, message: String(e && e.message), stack: e && e.stack });
      if (this.opts.quiet !== true) this.logger.error?.(`[sim] ${label}${who ? ' (' + who + ')' : ''} failed: ${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e}`);
    }
    // Content handler errors are isolated (the handler is skipped, the battle continues). Repeated *engine*
    // errors mean the field state is suspect: force-end it as a timeout (DESIGN §11).
    if (internal) {
      this.internalErrorCount = (this.internalErrorCount ?? 0) + 1;
      if (this.internalErrorCount > MAX_INTERNAL_ERRORS && !this.finished && !this._forcing) {
        this._forcing = true;
        try { this.forceEnd('timeout'); } catch { this._hardFinish('timeout'); }
      }
    }
    // …but an *isolated* error is not free either: a content interaction that keeps blowing the hook-depth guard reports
    // one of these per violation and then carries on, which is an endless storm rather than an isolated mistake. The cap
    // counts OCCURRENCES (not distinct messages) and is deterministic, so a replay stops on the same tick.
    if (this.errorCount > this.maxBattleErrors && !this.finished && !this._forcing) {
      this._forceEndTooManyErrors(label, owner);
    }
  }

  _internalError(label, e) { this._handlerError('internal:' + label, null, e, true); }
}