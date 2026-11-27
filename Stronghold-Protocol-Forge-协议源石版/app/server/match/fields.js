// server/match/fields.js — runs the battles of one combat phase (DESIGN §4, §11, §14).
//
// Server-run combat (legacy streaming mode, SP_COMBAT=server; and the Final Assault when no field has a connected human):
// FieldRunner steps every live field in lockstep:
//   * real-time pacing (RealScheduler, or VirtualScheduler with instantCombat=false): an interval every 1000/30 ms
//     accumulates elapsed real time × the match's game speed (forced 2×; `opts.combatSpeed` in tests/tools) and
//     steps floor(acc / TICK) ticks, never more than maxTicksPerInterval(speed) (8 at 2×) per interval — the
//     remainder is dropped so a stalled server never spirals.
//   * instant (VirtualScheduler default): every field is stepped to completion synchronously.
//   * a solo pause (Match.paused, g.pause) skips the intervals: the field clock stands still (HeadlessPacer too).
// Every SNAP_EVERY (3) ticks of a field its events are drained; watchers of that field get `b.ev` then `b.snap`, both
// carrying the field's game time `gt` (`emit: false` skips the streaming: server-run fields under client-side combat).
// Per-field isolation: an exception from step() force-ends that field as a timeout (and, if even that throws, the
// field is closed with a synthetic result). A hard cap (HARD_CAP_SECONDS of game time) force-ends anything left.
// Results that did not come from a finished battle carry `synthetic: true` (the match never charges LP for them).
//
// Client-side combat (DESIGN §14) helpers:
//   HeadlessJob / runHeadless(battle)      step a battle to its end — in wall-clock-bounded slices (bots, takeovers
//                                          under a real scheduler) or at once (verification, virtual time) — and keep a
//                                          progress timeline [[gt, killed, total, resolved]] for the teammates' waiting UI
//                                          (联防: a 5th element — left = spec.js uniteLeft, the leakers'
//                                          enemies still standing, for their live counter; user playtest #6 item 7).
//                                          `resolved` = the HUD capsule's numerator (Battle.resolved), sampled on the
//                                          field clock: a server-run / bot field has no authority reporting b.progress
//   HeadlessPacer                          real-time pacing of a dynamic set of server-run battles without snapshots
//                                          (boss fields that share the pool while other fields run on clients); a
//                                          takeover's fast-forward is spread over the pacing intervals
//   specBounds(spec, gd) / validateClientResult(spec, result, { gd })
//                                          a client's b.result is accepted only when it is plausible for its spec;
//                                          the returned result is rebuilt from whitelisted fields (never the raw object)
//   uniteBillBounds(spawns, gd)            联防: per leaker, the most survivors settlement can bill (what the escaped
//                                          wave sent in; offspring never — GitHub #675) — the live counter's clamp
//   syntheticResult(players, progress)     stand-in when a boss field's client never reported
import { TICK, SNAPSHOT_EVERY } from '../sim/constants.js';
import { BOND_LAYER_CAP, layerGainRoom } from '../../shared/constants.js';
import { verbSpawnMods } from '../../shared/hextech.js';
import { uniteLeft } from '../sim/spec.js';
import { diyTokenOwner, diyRecordOf } from '../../shared/diy.js';
import { itemLayerSource, CARD_LAYER_SOURCES } from '../../shared/battleBounds.js';

export const MAX_TICKS_PER_INTERVAL = 8;
/**
 * How long ONE `_pump()` may spend before its fields are abandoned as a timeout (wall clock — this file runs on the
 * server, where a clock is allowed; the sim keeps count-based caps so replays stay deterministic). Generous on purpose:
 * a normal pump is a few milliseconds even with AI fields, so only a pathological match gets near it.
 */
export const PUMP_BUDGET_MS = 5000;
export const INTERVAL_MS = 1000 / 30;
export const GAME_SPEED = 2;
export const HARD_CAP_SECONDS = 3700;
const SNAP_EVERY = Number.isInteger(SNAPSHOT_EVERY) && SNAPSHOT_EVERY > 0 ? SNAPSHOT_EVERY : 3;

/** Catch-up cap per pacing interval: 8 ticks at the normal 2× speed, proportionally more when sped up. */
export function maxTicksPerInterval(speed) {
  return Math.max(MAX_TICKS_PER_INTERVAL, Math.ceil((Number(speed) || GAME_SPEED) * 4));
}

/**
 * Wire frame of a snapshot. Every frame is `{ t: '<type>', …payload }`, so the snapshot's game time (DESIGN §8.2)
 * travels as `gt` (game seconds) — the `t` key is the frame type 'b.snap'. `b.ev` frames carry the same `gt`.
 */
export function snapFrame(fieldId, snap) {
  const { t: gt, ...rest } = snap || {};
  return { ...rest, t: 'b.snap', fieldId, gt: typeof gt === 'number' && Number.isFinite(gt) ? gt : 0 };
}

/** Synthetic per-player result used when a field could not run at all (never punishes the player). */
export function emptyPerPlayer() {
  return { killed: 0, total: 0, resolved: 0, leaked: [], perfect: true, layerGains: {}, coins: 0, damageDealt: 0, bossDamage: 0, healingDone: 0, deaths: 0, unitsEnd: [], unitStats: [] };
}

/** A finished stand-in for a battle that failed to construct. */
export class DeadBattle {
  constructor(opts, reason = 'forced') {
    this.fieldId = opts.fieldId ?? null;
    this.kind = opts.kind ?? 'normal';
    this.rect = opts.rect ?? null;
    this.stageId = opts.stageId ?? null;
    this.finished = true;
    this.time = 0;
    this.tickCount = 0;
    this.errorCount = 1;
    const perPlayer = {};
    for (const p of opts.players || []) perPlayer[p.playerId] = emptyPerPlayer();
    this._result = { time: 0, reason, perPlayer, killed: 0, total: 0, resolved: 0, errors: 1, synthetic: true };
    this.errors = [];
  }
  step() {}
  forceEnd() {}
  result() { return this._result; }
  snapshot() { return { fieldId: this.fieldId, t: 0, units: [], dp: 0, killed: 0, total: 0, resolved: 0 }; }
  drainEvents() { return []; }
  fieldMeta() { return { fieldId: this.fieldId, kind: this.kind, rect: this.rect, stageId: this.stageId, units: [] }; }
  on() { return null; }
  off() {}
}

export class FieldRunner {
  /**
   * @param {import('./Match.js').Match} m
   * @param {Array<{ fieldId: string, kind: string, players: string[], battle: any, live?: boolean }>} fields
   * @param {{ onTick?: (runner: FieldRunner) => void, onDone: (runner: FieldRunner) => void }} hooks
   */
  constructor(m, fields, { onTick = null, onDone, emit = true }) {
    this.m = m;
    this.fields = fields;
    this.emit = emit !== false;
    for (const f of fields) f.live = !f.battle.finished;
    this.onTick = onTick;
    this.onDone = onDone;
    this.ticks = 0;
    this.acc = 0;
    this.last = 0;
    this.interval = null;
    this.done = false;
    this.stopped = false;
    this.crashes = 0;
  }

  /** Game seconds elapsed on the master clock (all fields step in lockstep). */
  get time() { return this.ticks * TICK; }

  start() {
    if (this.fields.every((f) => !f.live)) { this._finish(); return; }
    if (this.m.sched.instant) {
      // one scheduler callback: run everything now (virtual time / tools)
      this.m.later(0, () => this._runInstant());
      return;
    }
    this.last = this.m.sched.now();
    this.interval = this.m.sched.setInterval(() => this.m.guard(() => this._pump()), INTERVAL_MS);
  }

  stop() {
    this.stopped = true;
    if (this.interval) { this.m.sched.clearInterval(this.interval); this.interval = null; }
  }

  _runInstant() {
    const cap = Math.ceil(HARD_CAP_SECONDS / TICK);
    while (!this.stopped && !this.done && this.ticks < cap) { // loop-cap: tick cap
      this._tick();
      if (this.fields.every((f) => !f.live)) break;
    }
    if (!this.done && !this.stopped) this._forceAll('timeout');
    this._checkDone();
  }

  _pump() {
    if (this.stopped || this.done) return;
    const now = this.m.sched.now();
    const dt = Math.max(0, now - this.last);
    this.last = now;
    if (this.m.paused) return; // solo pause (Match.setPause): the field clock stands still
    const speed = Number.isFinite(this.m.gameSpeed) && this.m.gameSpeed > 0 ? this.m.gameSpeed : GAME_SPEED;
    this.acc += (dt / 1000) * speed;
    const cap = maxTicksPerInterval(speed);
    let n = Math.floor(this.acc / TICK + 1e-9);
    if (n > cap) { n = cap; this.acc = 0; } else this.acc -= n * TICK;
    const budgetFrom = Date.now();
    for (let i = 0; i < n && !this.done && !this.stopped; i++) {
      this._tick();
      if (this.fields.every((f) => !f.live)) break;
    }
    // Wall-clock budget of ONE pump (server side, where a clock is allowed — the sim's own caps are count-based so that
    // replays stay deterministic). A pump that spends longer than PUMP_BUDGET_MS on a handful of ticks means the fields
    // are pathological (a content storm dragging on without tripping the sim's per-tick caps); abandon them rather than
    // letting the interval queue up behind them. 2026-10-30: the sim caps above are the real guard — this one tells an
    // operator *which* match was the problem.
    if (Date.now() - budgetFrom > PUMP_BUDGET_MS) {
      this.m.log?.warn?.(`[match ${this.m.roomCode}] combat over its wall-clock budget (${Date.now() - budgetFrom} ms in one pump) — abandoning the fields`);
      this._forceAll('timeout');
    }
    if (this.time >= HARD_CAP_SECONDS) this._forceAll('timeout');
    this._checkDone();
  }

  _tick() {
    this.ticks++;
    for (const f of this.fields) {
      if (!f.live) continue;
      const b = f.battle;
      try {
        b.step();
      } catch (e) {
        this.crashes++;
        this.m.reportError(`field ${f.fieldId} step`, e);
        this._forceField(f, 'timeout');
      }
      if (b.finished) { f.live = false; this.m.markPublic(); }
      if (this.ticks % SNAP_EVERY === 0 || !f.live) this._emit(f);
      // A field of a server-run MULTI-field phase ended while the others still run: move the views parked on it to a
      // field that is still going (owner's report 2026-10-18; the client-combat twin is `clientCombat._fieldDone`).
      // Once per field: `_retargetWatchers` is a one-shot move, and this loop runs every tick.
      if (!f.live && b.finished && !f._retargeted) { f._retargeted = true; this.m._retargetWatchers?.(f); }
    }
    if (this.onTick) {
      try { this.onTick(this); } catch (e) { this.m.reportError('field onTick', e); }
    }
  }

  _forceField(f, reason) {
    try {
      f.battle.forceEnd(reason);
    } catch (e) {
      this.m.reportError(`field ${f.fieldId} forceEnd`, e);
    }
    if (!f.battle.finished) {
      // the battle object is unusable: replace it by a finished stand-in (players keep a clean result)
      const dead = new DeadBattle({ fieldId: f.fieldId, kind: f.kind, players: f.players.map((playerId) => ({ playerId })) }, 'forced');
      f.battle = dead;
    }
    f.live = false;
    this.m.markPublic();
    // a force-ended field of a multi-field phase: same one-shot retarget as a natural end (see _tick)
    if (!f._retargeted) { f._retargeted = true; this.m._retargetWatchers?.(f); }
  }

  /** Force-end every live field (team LP 0, hard cap). */
  _forceAll(reason) {
    for (const f of this.fields) if (f.live || !f.battle.finished) this._forceField(f, reason);
  }

  forceAll(reason = 'forced') { this._forceAll(reason); this._checkDone(); }

  _emit(f) {
    let ev = [];
    try { ev = f.battle.drainEvents() || []; } catch (e) { this.m.reportError(`field ${f.fieldId} drainEvents`, e); }
    if (!this.emit) return;
    const watchers = this.m.watchersOf(f.fieldId);
    if (!watchers.length) return;
    let snapMsg = null;
    try { snapMsg = snapFrame(f.fieldId, f.battle.snapshot()); } catch (e) { this.m.reportError(`field ${f.fieldId} snapshot`, e); }
    const time = Number(f.battle.time);
    const gt = snapMsg ? snapMsg.gt : Number.isFinite(time) ? time : 0;
    const evMsg = ev.length ? { t: 'b.ev', fieldId: f.fieldId, gt, ev } : null;
    // 一帧的内容对该战场的**每一个 watcher 完全相同**，所以这里只构造一次，交给 `sendToMany` 让它在发之前只
    // 编码一次（Match.sendToMany；有 sendEncoded 通道时用同一个字符串发给每一条 socket，没有时逐字退化为 N 次
    // sendTo）。2026-11-06：这一行之前是 `for (const pid of watchers) { sendTo(pid, evMsg); sendTo(pid, snapMsg); }`
    // ——10 人房就是同一份 15.8 KB 被 JSON.stringify 10 次，而线上 node 单核已经 50%。
    // 每个 watcher 自己的过滤（机器人 / 已离开 / 断线）仍在 sendToMany 里做，投递顺序不变（先 b.ev 后 b.snap）。
    if (evMsg) this.m.sendToMany(watchers, evMsg);
    if (snapMsg) this.m.sendToMany(watchers, snapMsg);
  }

  _checkDone() {
    if (this.done || this.stopped) return;
    if (this.fields.some((f) => f.live && !f.battle.finished)) return;
    this._finish();
  }

  _finish() {
    if (this.done) return;
    this.done = true;
    if (this.interval) { this.m.sched.clearInterval(this.interval); this.interval = null; }
    this.onDone(this);
  }

  /** Result of a field (never throws). */
  resultOf(f) {
    try {
      const r = f.battle.result();
      if (r && typeof r === 'object' && r.perPlayer) return r;
    } catch (e) {
      this.m.reportError(`field ${f.fieldId} result`, e);
    }
    const perPlayer = {};
    for (const pid of f.players) perPlayer[pid] = emptyPerPlayer();
    return { time: 0, reason: 'forced', perPlayer, killed: 0, total: 0, resolved: 0, errors: 1, synthetic: true };
  }
}

// =====================================================================================================================
// client-side combat (DESIGN §14)

/** Real-time grace after a battle's time limit before the server takes a silent client's field over (ms). */
export const RESULT_GRACE_MS = 15_000;
/** A boss field whose authoritative client sent no b.progress for this long is handed over (ms). */
export const BOSS_SILENCE_MS = 25_000;
/** Game-time spacing of the progress timeline samples of a server-run field (s). */
export const TIMELINE_EVERY = 1;

/** Wall-clock budget of one headless slice under a real scheduler (ms): the host's event loop stays responsive. */
export const HEADLESS_SLICE_MS = 8;
/** Extra ticks per pacing interval while a server-paced boss field catches up to its clock (takeover). */
export const CATCHUP_TICKS_PER_INTERVAL = 240;
const perfNow = () => (globalThis.performance ? globalThis.performance.now() : Date.now());

/**
 * A timeline sample of a battle: [gt, killed, total, resolved], plus — 联防 — the leakers' enemies still standing at
 * index 4 (spec.js uniteLeft; omitted when unknown). `resolved` is the HUD capsule's numerator of that game second
 * (Battle.resolved: the field's own scheduled enemies knocked out or leaked) — the server-run / bot fields have no
 * authority that reports b.progress, so the teammates' capsule reads it from here, never from `progress.leaks`.
 */
export function timelineSample(b) {
  const total = Number(b && b.total) || 0;
  const resolved = Number.isFinite(b && b.resolved) ? Math.max(0, Math.min(total, b.resolved)) : null;
  const s = [Number(b && b.time) || 0, Number(b && b.killed) || 0, total, resolved];
  if (b && b.kind === 'unite') {
    let left = null;
    try { left = uniteLeft(b); } catch { left = null; }
    if (left) s.push(left);
  }
  return s;
}

/**
 * A server-run battle stepped to its end, in one go or in wall-clock-bounded slices (a low-power host must not stall
 * its event loop for the ~0.1–1 s a whole battle takes, several times at once when bots fight): `run(budgetMs)` steps
 * until the battle ends (→ true) or the budget is used (→ false; checked every 16 ticks). `timeline` grows while it
 * runs (timelineSample: [gt, killed, total, resolved(, left)] every TIMELINE_EVERY game seconds, then the final state);
 * `output()` once done gives `{ battle, result, timeline, crashed }`. A throwing battle is force-ended, then replaced by
 * a DeadBattle; the run is bounded by HARD_CAP_SECONDS.
 */
export class HeadlessJob {
  constructor(battle, { onError = null, players = [] } = {}) {
    this.battle = battle;
    this.onError = onError;
    this.players = players;
    this.timeline = [timelineSample(battle)];
    this.every = Math.max(1, Math.round(TIMELINE_EVERY / TICK));
    this.cap = Math.ceil(HARD_CAP_SECONDS / TICK);
    this.n = 0;
    this.crashed = false;
    this.done = false;
    this._out = null;
  }

  run(budgetMs = Infinity, now = perfNow) {
    if (this.done) return true;
    const timed = Number.isFinite(budgetMs);
    const t0 = timed ? now() : 0;
    let b = this.battle;
    try {
      let k = 0;
      while (!b.finished && this.n < this.cap) { // loop-cap: step cap
        b.step();
        this.n++;
        k++;
        if (this.n % this.every === 0) this.timeline.push(timelineSample(b));
        if (timed && (k & 15) === 0 && !b.finished && now() - t0 >= budgetMs) return false;
      }
      if (!b.finished) b.forceEnd('timeout');
    } catch (e) {
      this.crashed = true;
      if (this.onError) this.onError(e);
      try { b.forceEnd('timeout'); } catch { /* replaced below */ }
      if (!b.finished) b = this.battle = new DeadBattle({ fieldId: b.fieldId, kind: b.kind, players: this.players.map((playerId) => ({ playerId })) }, 'forced');
    }
    this._finish();
    return true;
  }

  _finish() {
    const b = this.battle;
    let result = null;
    try { result = b.result(); } catch (e) { if (this.onError) this.onError(e); }
    if (!result || typeof result !== 'object' || !result.perPlayer) {
      const perPlayer = {};
      for (const pid of this.players) perPlayer[pid] = emptyPerPlayer();
      result = { time: Number(b.time) || 0, reason: 'forced', perPlayer, killed: 0, total: 0, errors: 1, synthetic: true };
    }
    this.timeline.push(timelineSample(b));
    this.done = true;
    this._out = { battle: b, result, timeline: this.timeline, crashed: this.crashed };
  }

  output() { return this._out; }
}

/**
 * Step a battle to its end right now (HeadlessJob in one go). Returns `{ battle, result, timeline, crashed }`.
 */
export function runHeadless(battle, opts = {}) {
  const job = new HeadlessJob(battle, opts);
  job.run(Infinity);
  return job.output();
}

/** Timeline sample at game time `gt`: [gt, killed, total, resolved(, left)] of the last sample ≤ gt. */
export function timelineAt(timeline, gt) {
  if (!Array.isArray(timeline) || !timeline.length) return [0, 0, 0, null];
  let lo = 0, hi = timeline.length - 1;
  if (gt >= timeline[hi][0]) return timeline[hi];
  while (lo < hi) { // loop-cap: binary search
    const mid = (lo + hi + 1) >> 1;
    if (timeline[mid][0] <= gt) lo = mid; else hi = mid - 1;
  }
  return timeline[lo];
}

/**
 * Real-time pacing of server-run battles without snapshots (DESIGN §14: boss fields that share the pool while other
 * fields run on clients). `add({ battle, onDone(entry), onTick?(entry) })`; `skipTo(entry, gt)` fast-forwards a newly
 * added battle silently (takeover). Same accumulator / cap rules as FieldRunner.
 */
export class HeadlessPacer {
  constructor(m) {
    this.m = m;
    /** @type {Set<{ battle: any, onDone: Function, onTick?: Function, done?: boolean }>} */
    this.entries = new Set();
    this.interval = null;
    this.acc = 0;
    this.last = 0;
    this.stopped = false;
  }

  add(entry) {
    if (this.stopped || !entry || !entry.battle) return entry;
    this.entries.add(entry);
    if (!this.interval) {
      this.last = this.m.sched.now();
      this.acc = 0;
      this.interval = this.m.sched.setInterval(() => this.m.guard(() => this._pump()), INTERVAL_MS);
    }
    return entry;
  }

  /**
   * Fast-forward an entry's battle silently until its game time reaches `gt` (bounded). `budgetTicks` (default: all at
   * once) spreads it over the pacing intervals instead — at most that many extra ticks per interval on top of the
   * normal pacing — so a takeover late in a boss fight never stalls the host's event loop.
   */
  skipTo(entry, gt, { budgetTicks = Infinity } = {}) {
    const cap = Math.ceil(Math.min(Number(gt) || 0, HARD_CAP_SECONDS) / TICK);
    if (Number.isFinite(budgetTicks) && budgetTicks > 0) {
      entry.skipTicks = cap;
      entry.skipBudget = Math.max(1, Math.floor(budgetTicks));
      entry.skipped = 0;
      return;
    }
    this._skip(entry, cap, Infinity);
  }

  /** Silent steps toward `cap` ticks (at most `max`); returns the steps taken. */
  _skip(entry, cap, max) {
    const b = entry.battle;
    let k = 0;
    try {
      while (!b.finished && b.tickCount < cap && k < max) { b.step(); k++; } // loop-cap: tick cap
    } catch (e) {
      this.m.reportError('pacer skip', e);
      try { b.forceEnd('timeout'); } catch { /* ignore */ }
    }
    try { b.drainEvents?.(); } catch { /* ignore */ }
    if (b.finished) this._finish(entry);
    return k;
  }

  remove(entry) { this.entries.delete(entry); if (!this.entries.size) this._clear(); }

  stop() { this.stopped = true; this._clear(); this.entries.clear(); }

  _clear() { if (this.interval) { this.m.sched.clearInterval(this.interval); this.interval = null; } }

  _pump() {
    if (this.stopped) return;
    const now = this.m.sched.now();
    const dt = Math.max(0, now - this.last);
    this.last = now;
    if (this.m.paused) return; // solo pause (Match.setPause): the field clock stands still
    const speed = Number.isFinite(this.m.gameSpeed) && this.m.gameSpeed > 0 ? this.m.gameSpeed : GAME_SPEED;
    this.acc += (dt / 1000) * speed;
    const cap = maxTicksPerInterval(speed);
    let n = Math.floor(this.acc / TICK + 1e-9);
    if (n > cap) { n = cap; this.acc = 0; } else this.acc -= n * TICK;
    for (const e of [...this.entries]) {
      if (this.stopped) break;
      if (e.done) continue;
      const b = e.battle;
      if (e.skipTicks != null) {
        // sliced fast-forward (takeover): the field clock keeps running, so the target moves with the pacing
        e.skipTicks += n;
        e.skipped += this._skip(e, e.skipTicks, e.skipBudget + n);
        if (e.done) continue;
        if (b.tickCount >= e.skipTicks) e.skipTicks = null;
        if (e.onTick) { try { e.onTick(e); } catch (err) { this.m.reportError('pacer onTick', err); } }
        continue;
      }
      for (let i = 0; i < n && !b.finished; i++) {
        try { b.step(); } catch (err) {
          this.m.reportError('pacer step', err);
          try { b.forceEnd('timeout'); } catch { /* ignore */ }
          break;
        }
        if (b.time >= HARD_CAP_SECONDS) { try { b.forceEnd('timeout'); } catch { /* ignore */ } }
      }
      if (e.onTick) { try { e.onTick(e); } catch (err) { this.m.reportError('pacer onTick', err); } }
      if (b.finished) this._finish(e);
    }
  }

  _finish(e) {
    if (e.done) return;
    e.done = true;
    this.entries.delete(e);
    if (!this.entries.size) this._clear();
    try { e.onDone(e); } catch (err) { this.m.reportError('pacer onDone', err); }
  }
}

/** Synthetic per-player results of a field whose client never reported (boss fields only; no LP relevance). */
export function syntheticResult(players, { bossBy = {}, time = 0 } = {}) {
  const perPlayer = {};
  for (const pid of players) perPlayer[pid] = { ...emptyPerPlayer(), bossDamage: Math.max(0, Number(bossBy[pid]) || 0) };
  return { time, reason: 'forced', perPlayer, killed: 0, total: 0, errors: 0, synthetic: true };
}

// ---- result validation ------------------------------------------------------------------------------------------

const derivedCache = new WeakMap();
const ENEMY_KEY_RE = /enemy_[A-Za-z0-9_]+/g;

/** Enemy keys a spawned enemy's data record mentions (summons, splits, transformations): content may spawn them. */
function derivedKeys(gd, key) {
  if (!gd || typeof gd.enemy !== 'function') return [];
  let m = derivedCache.get(gd);
  if (!m) { m = new Map(); derivedCache.set(gd, m); }
  if (m.has(key)) return m.get(key);
  const out = new Set();
  const rec = gd.enemy(key);
  if (rec) {
    let text = '';
    try { text = JSON.stringify(rec); } catch { text = ''; }
    for (const k of text.match(ENEMY_KEY_RE) || []) if (k !== key && gd.enemy(k)) out.add(k);
  }
  const list = [...out];
  m.set(key, list);
  return list;
}

/** Every key content can reach from `roots` (transitive: a body's own summons / splits are content-spawned too). */
function descendantsOf(gd, roots) {
  const out = new Set();
  const queue = [...roots];
  while (queue.length) for (const d of derivedKeys(gd, queue.pop())) if (!out.has(d)) { out.add(d); queue.push(d); }
  return out;
}

/**
 * How many `child` enemies one `parent` can leave behind, when its data says so: a talent naming the child
 * (`<X>.enemy_key`) with a count (`<X>.cnt`, e.g. 磨砻 DeadSpawn 2, 烹泉 4, 沉沙's unconsumed blades ≤ 4) or without one
 * (DeathRattle: the 术师 of a 术师快艇 = 1) — the sim's kitDeathSpawn / kitBlades / DeathRattle kits. null when the data
 * gives no such bound (periodic summoners such as 枯朽萃聚使徒's BornBugs, keys a record merely mentions).
 */
function offspringPerParent(gd, parent, child) {
  const rec = gd && typeof gd.enemy === 'function' ? gd.enemy(parent) : null;
  const t = rec && rec.talents && typeof rec.talents === 'object' ? rec.talents : null;
  if (!t || !t.bbStr || typeof t.bbStr !== 'object') return null;
  let n = null;
  for (const [k, v] of Object.entries(t.bbStr)) {
    if (v !== child || !k.endsWith('.enemy_key')) continue;
    const prefix = k.slice(0, -'.enemy_key'.length);
    const cnt = Number(t.bb && t.bb[`${prefix}.cnt`]);
    if (Number.isFinite(cnt) && cnt > 0) n = (n || 0) + Math.max(1, Math.ceil(cnt));
    else if (prefix === 'DeathRattle') n = (n || 0) + 1;
    else return null; // a countless summon talent (a boss's endless 余音): no bound from data
  }
  return n;
}

const summonCache = new WeakMap();
function summonIndex(gd) {
  let idx = summonCache.get(gd);
  if (idx) return idx;
  idx = { byOwner: new Map(), ownerless: [] };
  const tokens = gd.raw && gd.raw.tokens && typeof gd.raw.tokens === 'object' ? gd.raw.tokens : {};
  for (const [id, t] of Object.entries(tokens)) {
    const owners = t && Array.isArray(t.owners) ? t.owners : [];
    if (!owners.length) idx.ownerless.push(id);
    for (const o of owners) { if (!idx.byOwner.has(o)) idx.byOwner.set(o, []); idx.byOwner.get(o).push(id); }
  }
  summonCache.set(gd, idx);
  return idx;
}
/** Summon (token) ids a chess (normal or elite) can create: its data `tokens` + tokens naming it an owner. */
function summonsOf(gd, chessId) {
  if (typeof gd.chess !== 'function' || typeof chessId !== 'string') return [];
  const rec = gd.chess(chessId);
  const out = new Set(rec && Array.isArray(rec.tokens) ? rec.tokens : []);
  const idx = summonIndex(gd);
  for (const id of [chessId, rec && rec.baseId, rec && rec.goldenId]) for (const t of (id && idx.byOwner.get(id)) || []) out.add(t);
  return [...out];
}
/**
 * Summon ids a 自选 piece (0.2.0: a DIY slot `slotId` with its `pick`) can create: data/backups.json tokens whose owners
 * name the pick's owner form (`<charId>@<statusKey>`, shared/diy.js diyTokenOwner).
 */
function diySummonsOf(gd, slotId, pick) {
  const tokens = gd.raw && gd.raw.backups && gd.raw.backups.tokens && typeof gd.raw.backups.tokens === 'object' ? gd.raw.backups.tokens : null;
  const slot = typeof gd.chess === 'function' && typeof slotId === 'string' ? gd.chess(slotId) : null;
  if (!tokens || !slot || !pick || typeof pick.charId !== 'string') return [];
  const owner = diyTokenOwner(pick.charId, slot.status);
  return Object.keys(tokens).filter((id) => Array.isArray(tokens[id] && tokens[id].owners) && tokens[id].owners.includes(owner));
}
/** Summons no chess owns (bond / band units every player may field: 炎佑, 预备干员-医疗, Touch). */
function ownerlessSummons(gd) { return summonIndex(gd).ownerless; }

const WORD_RE = /[A-Za-z][A-Za-z0-9_]*/g;
const recJson = (rec) => { try { return rec ? JSON.stringify(rec) : ''; } catch { return ''; } };

/**
 * Bonds an IN_BATTLE layer gain of this player can name: its bond snapshot (every bond its lineup counts), plus bonds
 * its band, its effects (机变 cards, 驻守 …), its units and their items mention (content grants layers to those —
 * including referenced bonds outside the lineup snapshot). Anything else is a forged gain.
 */
function layerBondsOf(p, gd) {
  const out = new Set(Object.keys(p.bonds && typeof p.bonds === 'object' ? p.bonds : {}));
  if (typeof gd.bond !== 'function') return out;
  const texts = [recJson(p.playerEffects), recJson(p.bonds)];
  const band = p.bandId && typeof gd.band === 'function' ? gd.band(p.bandId) : null;
  if (band) {
    texts.push(recJson(band));
    if (band.effectId && typeof gd.effect === 'function') texts.push(recJson(gd.effect(band.effectId)));
  }
  for (const u of Array.isArray(p.units) ? p.units : []) {
    if (!u) continue;
    if (u.kind === 'token') { if (typeof gd.token === 'function') texts.push(recJson(gd.token(u.tokenId))); continue; }
    if (typeof gd.chess === 'function') texts.push(recJson(gd.chess(u.chessId)));
    for (const it of Array.isArray(u.items) ? u.items : []) if (typeof gd.item === 'function') texts.push(recJson(gd.item(it)));
  }
  for (const t of texts) for (const w of t.match(WORD_RE) || []) if (!out.has(w) && gd.bond(w)) out.add(w);
  return out;
}

/**
 * What the player's IN_BATTLE layer 特质 can add to each bond in one battle on top of the flat 60 + 4·round (DESIGN
 * §21.26): the traits of its units (garrisons with `bond_add_count` / `bond_add_count_multi`) and the ones their ADD_BOND
 * traits hand out (`give_garrison_id`, counted for every operator of the player — "所有【X】" reaches them all), each on
 * the bonds it names (`bond_by_id` ids; `bond_self` / `bond_actived_maxstack`: every bond of the player's snapshot and
 * units), up to the per-battle cap the sim applies (content/garrisons/battle.js: `max_add_count_per_battle` — a handed-out
 * trait's too, 华法琳's 7 / 14, GitHub #175). A trait the data gives no cap (初雪 / 银灰's freeze trait, 菲莱 / 百炼嘉维尔's per-skill
 * 萨尔贡, 斯卡蒂's per-kill …) — or a 魔王, whose +extra on every trait gain counts toward no cap — leaves its bonds bounded
 * only by the room under 999 (Infinity here): such boards legitimately gain hundreds of layers a battle.
 * 装备那半边（items 自己按 `every` 秒加层）与卡面那半边（协议源石卡按击杀加层）都不经过 garrison，由
 * `itemLayerAllowance` / `cardLayerAllowance` 追加到同一张表上。
 * @param {any} p one PlayerBattleInput @param {any} gd @param {{seconds: number, maxTotal: number}} ctx
 * @returns {Map<string, number>} bondId → extra allowance (Infinity: uncapped)
 */
function layerAllowanceOf(p, gd, ctx) {
  const out = new Map();
  if (typeof gd.garrison !== 'function' || typeof gd.chess !== 'function' || typeof gd.bond !== 'function') return out;
  const units = (Array.isArray(p.units) ? p.units : []).filter((u) => u && u.kind !== 'token' && typeof u.chessId === 'string');
  const lineup = new Set(Object.keys(p.bonds && typeof p.bonds === 'object' ? p.bonds : {}));
  for (const u of units) for (const b of gd.chess(u.chessId)?.bonds || []) lineup.add(b);
  let extra = false;
  const credit = (g, times) => {
    const bb = g.bb || {};
    if (Number.isFinite(bb.extra_cnt)) { extra = true; return; }
    if (!Number.isFinite(bb.bond_add_count) && !Number.isFinite(bb.bond_add_count_multi)) return;
    const s = g.bbStr || {};
    const bonds = s.bond_type === 'bond_by_id' ? String(s.bond_id ?? '').split(',').map((x) => x.trim()).filter((x) => gd.bond(x)) : [...lineup];
    const cap = Number(bb.max_add_count_per_battle) > 0 ? Number(bb.max_add_count_per_battle) : Infinity;
    for (const b of bonds) out.set(b, (out.get(b) || 0) + cap * times);
  };
  for (const u of units) {
    for (const gid of gd.chess(u.chessId)?.garrisonIds || []) {
      const g = gd.garrison(gid);
      if (!g || g.eventType !== 'IN_BATTLE') continue;
      if (g.effectKey !== 'ADD_BOND') { credit(g, 1); continue; }
      const given = gd.garrison(g.bbStr?.give_garrison_id);
      if (given && given.eventType === 'IN_BATTLE') credit(given, units.length);
    }
  }
  if (extra) for (const b of out.keys()) out.set(b, Infinity);
  itemLayerAllowance(p, gd, ctx.seconds, out);
  cardLayerAllowance(p, gd, ctx.maxTotal, out);
  return out;
}

/**
 * 协议源石卡也能在战斗里加层，同样没有 garrison 承担 —— 于是实打实的层数被判成伪造（'layer bound'，实测
 * coop/ABYSS Lv19：困毙之雪 152 / 123 / 119 层对上上界 96 / 104，冰雪消融 152）。
 *
 * 判据来自卡面自己的记录（`data/hextech.json`，源是 `tools/hextech/roster.mjs`）：哪一张卡的哪一格、给哪条盟约
 * 加层，写在 `shared/battleBounds.js` 的 `CARD_LAYER_SOURCES` 里；**数字本身仍然从记录里读**，所以改数值只动
 * roster 一处。一场最多触发几次按击杀数自己的上界 `maxTotal` 折算（与 `killed ≤ maxTotal` 同一条口径）。
 * @param {any} p one PlayerBattleInput @param {any} gd @param {number} maxTotal @param {Map<string, number>} out
 */
function cardLayerAllowance(p, gd, maxTotal, out) {
  if (!(maxTotal > 0)) return;
  for (const ref of Array.isArray(p.playerEffects) ? p.playerEffects : []) {
    const id = typeof ref?.id === 'string' ? ref.id.replace(/^hex:/, '') : '';
    const src = id ? CARD_LAYER_SOURCES[id] : null;
    if (!src) continue;
    const slot = ref?.params && typeof ref.params === 'object' ? ref.params[src.slot] : null;
    const per = maxLayerGain(slot, src.match);
    if (per > 0) out.set(src.bond, (out.get(src.bond) || 0) + per * maxTotal);
  }
}

/** `params` 里字段名匹配 `re` 的最大那个数（没有就是 0）。 */
function maxLayerGain(params, re, depth = 0) {
  if (!params || typeof params !== 'object' || depth > 3) return 0;
  let max = 0;
  for (const [k, v] of Object.entries(params)) {
    if (v && typeof v === 'object') { max = Math.max(max, maxLayerGain(v, re, depth + 1)); continue; }
    if (!re.test(k)) continue;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) max = Math.max(max, Math.trunc(n));
  }
  return max;
}

/**
 * 装备也能在战斗里加层（业主 2026-10-31 的【心之钢】： 「【坚守】盟约干员每隔 3 秒的攻击附带自身最大生命值 100% 的
 * 法术伤害，并增加自身最大生命值 150 点、【坚守】层数 2 层」）。这一段没有任何 garrison 承担，所以上面那张表读不到
 * 它，于是**诚实的**结果被判成伪造（'layer bound' —— 实测 coop/ABYSS Lv19 seed 2 R11：steadShip 128 层，上界 104；
 * R12 154 层）。额度按装备自己的数（`shared/battleBounds.js`，与行为同一份）乘一场里最多能触发几次：每名该盟约的
 * 干员各挂自己的 `every` 秒时钟（items/protocol.js `src.mem.heartsteelAt`），所以每人 `floor(T / every) + 1` 次。
 *
 * 只给「携带者算这个盟约成员」的那一条上额度（数据 bonds ∪ 装备自己的 `grantsBonds`，与支援那边 `isMember` 同一
 * 口径），别的盟约一层都不多给 —— 伪造者没有这件装备时拿到的是原来的 60 + 4·round。
 * @param {any} p one PlayerBattleInput @param {any} gd @param {number} seconds the battle's own time limit
 * @param {Map<string, number>} out bondId → extra allowance (mutated)
 */
function itemLayerAllowance(p, gd, seconds, out) {
  if (!gd || typeof gd.item !== 'function' || typeof gd.chess !== 'function') return;
  const t = Number(seconds);
  if (!Number.isFinite(t) || t <= 0) return;
  for (const u of Array.isArray(p.units) ? p.units : []) {
    if (!u || u.kind === 'token' || typeof u.chessId !== 'string') continue;
    const items = Array.isArray(u.items) ? u.items : [];
    // the loudest grant this unit carries (a record that names its own numbers wins over the shared default)
    let src = null;
    for (const id of items) {
      const rec = itemLayerSource(id);
      if (!rec) continue;
      const params = gd.item(id)?.params || {};
      const every = Number(params.every) > 0 ? Number(params.every) : rec.every;
      const layers = Number(params.layerGain) > 0 ? Number(params.layerGain) : rec.layers;
      const rate = layers / every;
      if (!src || rate > src.rate) src = { bond: rec.bond, every, layers, rate };
    }
    if (!src) continue;
    const bonded = Array.isArray(gd.chess(u.chessId)?.bonds) && gd.chess(u.chessId).bonds.includes(src.bond);
    const granted = items.some((id) => {
      const g = gd.item(id)?.grantsBonds;
      return Array.isArray(g) && g.includes(src.bond);
    });
    if (!bonded && !granted) continue;
    out.set(src.bond, (out.get(src.bond) || 0) + src.layers * (Math.floor(t / src.every) + 1));
  }
}

/**
 * The most coins a player CARD can pay inside one battle, read from the card's own record (`data/hextech.json` — the
 * same `params` the battle's own installers read, never guessed here).
 *
 * A card that pays per kill declares its per-battle ceiling as `<slot>.goldCap` in its roster entry
 * (`tools/hextech/roster.mjs`): 骑士金神 「【卡西米尔】干员击杀 4 个敌人时获得 1 金（每场战斗最多 1 金，卡西米尔每 50
 * 层 +1，最多 +到 9）」 ⇒ `kazimierzKnightGold.goldCap = 9`. Without that ceiling an HONEST result is rejected as a
 * forger ('coins') the moment the card pays anything — measured coop/ABYSS Lv19 seed 4 R7: `coins: 1, coinsHex: 1` on
 * a field whose spawns carry no bounty at all. **一张在战斗里付钱的新卡必须在自己的条目里写 `goldCap`**，否则这里的
 * 额度永远是 0，诚实结果又会被打回。
 * @param {any} params the effect ref's `params` (the card's `effect` object)
 * @param {number} [depth] recursion guard (hand-written records, shallow)
 * @returns {number} coins
 */
function battleCoinCapOf(params, depth = 0) {
  if (!params || typeof params !== 'object' || depth > 4) return 0;
  let total = 0;
  for (const v of Object.values(params)) {
    if (!v || typeof v !== 'object') continue;
    const cap = Number(v.goldCap);
    if (Number.isFinite(cap) && cap > 0) { total += Math.trunc(cap); continue; }
    total += battleCoinCapOf(v, depth + 1);
  }
  return total;
}

/**
 * Bounds of a battle derived from its spec: spawn counts per enemy key, keys content may add, bounty coins, the
 * player ids and each player's unit uids.
 */
export function specBounds(spec, gd = null) {
  const keyCounts = new Map();
  /** `${enemyKey}|${sourcePlayerId}` → scheduled count (联防: whose leak re-enters) */
  const keySourceCounts = new Map();
  /** spawn keys whose schedule entries may leak without costing LP (countInTotal false, boss / part tags) */
  const uncountedKeys = new Set();
  let spawnCount = 0;
  let bountyCoins = 0;
  const sources = new Set();
  for (const s of Array.isArray(spec && spec.spawns) ? spec.spawns : []) {
    if (!s || typeof s.enemyKey !== 'string') continue;
    const n = Math.max(1, Math.min(10_000, Math.floor(Number(s.count) || 1)));
    spawnCount += n;
    keyCounts.set(s.enemyKey, (keyCounts.get(s.enemyKey) || 0) + n);
    const ks = `${s.enemyKey}|${typeof s.sourcePlayerId === 'string' ? s.sourcePlayerId : ''}`;
    keySourceCounts.set(ks, (keySourceCounts.get(ks) || 0) + n);
    if (s.countInTotal === false || s.tag === 'boss' || s.tag === 'part') uncountedKeys.add(s.enemyKey);
    const coins = Math.max(Number(s.bounty && s.bounty.coins) || 0, Number(s.mods && s.mods.bountyCoins) || 0);
    if (coins > 0) bountyCoins += coins * n;
    if (typeof s.sourcePlayerId === 'string') sources.add(s.sourcePlayerId);
  }
  // 协议源石 (Hextech, DESIGN §29): a player card can pay coins INSIDE the battle — 先锋之势's first PIONEER kill goes
  // through `battle.addCoins`, i.e. the result's `coins` → the player's next prep (settle.js). No spawn carries that
  // bounty, so the only bound above misses it and an HONEST client is rejected as a forger (measured: fullmatch-coop
  // seeds on a boss field, where the spec has no bounty spawn at all). The budget is the card's own payout, read from
  // the same effect ref the battle installs (server/sim/content/hextech.js install → params.battle.firstKillBy).
  for (const p of Array.isArray(spec && spec.players) ? spec.players : []) {
    for (const ref of Array.isArray(p && p.playerEffects) ? p.playerEffects : []) {
      const params = ref && ref.params;
      const fk = params && params.battle && params.battle.firstKillBy;
      const c = fk ? Number(fk.coins) : 0;
      if (Number.isFinite(c) && c > 0) bountyCoins += Math.trunc(c);
      bountyCoins += battleCoinCapOf(params);
    }
  }
  const derived = new Set();
  for (const k of keyCounts.keys()) for (const d of derivedKeys(gd, k)) derived.add(d);
  // 协议源石敌方 verb 卡自己刷的敌人 (业主 2026-10-19). Two cards spawn bodies the wave never scheduled — 通缉令
  // (`flags.enemyHexWanted`) and 通厕大队 (`params.enemyKey`) — and those bodies `counted: true`: they cost LP, break
  // 完美作战, and they LEAK like any enemy. The spec's spawn list cannot carry them (the wave does not schedule them), so
  // without this an HONEST client result is rejected as a forgery ('leak key') the moment one walks through and the whole
  // battle falls back to a server re-simulation (measured: 4-human co-op seed 9114, 通厕大队 at R11; and a leaked 通缉令
  // enemy on a timeout field). Same shape as the 回响 children below: keys content may add, bounded by maxTotal.
  /** content key → how many bodies the card adds per battle (通缉令 1, 通厕大队 `params.count`) */
  const contentKeys = new Map();
  /** content key → the stat multipliers the spawning card gives it (通厕大队's (1 + 5x)%), for the leak rebuild below */
  const contentMods = new Map();
  const addContentKey = (key, n) => contentKeys.set(key, Math.max(1, Math.min(20, Math.trunc(Number(n) || 1)), contentKeys.get(key) || 0));
  const wantedKey = spec && spec.flags && typeof spec.flags.enemyHexWanted === 'string' ? spec.flags.enemyHexWanted : '';
  if (wantedKey) addContentKey(wantedKey, 1);
  for (const id of Array.isArray(spec && spec.flags && spec.flags.enemyHexIds) ? spec.flags.enemyHexIds : []) {
    const rec = gd && typeof gd.hex === 'function' ? gd.hex(id) : null;
    const params = rec && rec.params && typeof rec.params === 'object' ? rec.params : null;
    if (!params) continue;
    // every `enemy_…` string a verb card carries is a body it can spawn (通厕大队's `enemyKey`; a future card's own key)
    // — and, when the card scales that body, the multipliers it spawns with. Those are recomputed here from the card's
    // `params` + the spec's round via the same helper the battle script spawns with (shared/hextech.js
    // verbSpawnMods), never read off the client: a leaked body re-enters 联防 with its `mods`, so a leak of a
    // content-scaled body used to be rebuilt with `mods: null` and came back at full stats (业主 2026-10-28:
    // 「前期通厕大队会出现联防2w5血700多攻的杰斯顿，数值异常bug」).
    const mods = verbSpawnMods(rec.verb, params, spec && spec.round);
    for (const v of Object.values(params)) {
      if (typeof v !== 'string' || !/^enemy_[A-Za-z0-9_]+$/.test(v)) continue;
      addContentKey(v, params.count);
      if (mods) contentMods.set(v, mods);
    }
  }
  for (const k of contentKeys.keys()) if (!gd || typeof gd.enemy !== 'function' || gd.enemy(k)) derived.add(k);
  // 内容可以**链式**产出：一张敌方 verb 卡刷出来的身体自己还会召唤 / 分裂 —— 通缉令 刷出的 俗心
  // (enemy_1197_sfshu) 死时 DeadSpawn 3 只 小说卷轴 (enemy_1198_msfshu)。上面那两圈只取「排定的刷怪」与「卡面
  // 自己点名的 key」的**一层**子体，于是这条链的第二环不在 derived 里：那具**诚实的**子体一漏怪，整份战报就被判
  // 成伪造（'leak key'，实测 coop/ABYSS Lv19 seed 3 R6：俗心 的 3 只卷轴）。内容能产出的 key，它自己能产出的
  // key 同样是内容能产出的，所以闭包到不动点（有 derivedKeys 的缓存，规模受 data/enemies.json 限制）。
  for (const d of descendantsOf(gd, [...derived])) derived.add(d);
  // 协议源石敌方动词「回响」(ehex_echo): a killed enemy splits into `params.count` copies of the SAME key that DO count
  // in the total (server/sim/content/hextech.js `echo`: countInTotal = unit.counted), so the wave's own count is not
  // the leak ceiling — a scheduled body that is killed leaves up to `count` children, each of which may leak, and a
  // child never splits again (_hexEchoed). The ceiling is therefore `count × scheduled`. Without this an HONEST client
  // is rejected as a forger whenever 回响 is drawn (measured: fullmatch-coop seed 109, enemy_1355_mrfly 3 leaks of 2).
  let leakMul = 1;
  for (const id of Array.isArray(spec && spec.flags && spec.flags.enemyHexIds) ? spec.flags.enemyHexIds : []) {
    const rec = gd && typeof gd.hex === 'function' ? gd.hex(id) : null;
    if (rec && rec.verb === 'echo') {
      const c = Math.trunc(Number(rec.params && rec.params.count) || 2);
      leakMul = Math.max(leakMul, Math.max(1, Math.min(9, c)));
    }
  }
  const leakKeyCounts = new Map();
  for (const [k, n] of keyCounts) leakKeyCounts.set(k, n * leakMul);
  // 联防: the split children keep their parent's `sourcePlayerId`, so the per-leaker budget has to grow with them too —
  // otherwise an honest leaker is rejected as 'leak source' the moment a 回响 child walks through (measured: coop3
  // seed 112, unite field, p_1).
  if (leakMul > 1) for (const [k, n] of keySourceCounts) keySourceCounts.set(k, n * leakMul);
  const maxTotal = spawnCount * 4 + 100;
  // 联防: `${childKey}|${sourcePlayerId}` → how many content-spawned children the enemies that leaker sent in can leave
  // (offspringPerParent per parent; maxTotal when the data gives no bound) — a survivor of a split / summon is billed
  // only to a leaker whose own enemies can have produced it
  const derivedSourceCounts = new Map();
  for (const s of Array.isArray(spec && spec.spawns) ? spec.spawns : []) {
    if (!s || typeof s.enemyKey !== 'string' || typeof s.sourcePlayerId !== 'string') continue;
    const n = Math.max(1, Math.min(10_000, Math.floor(Number(s.count) || 1)));
    for (const d of derivedKeys(gd, s.enemyKey)) {
      const per = offspringPerParent(gd, s.enemyKey, d);
      const ks = `${d}|${s.sourcePlayerId}`;
      derivedSourceCounts.set(ks, Math.min(maxTotal, (derivedSourceCounts.get(ks) || 0) + (per == null ? maxTotal : n * per)));
    }
  }
  // 联防: a content-spawned body (通缉令's, 通厕大队's) walks a route, so it carries the tile owner's `sourcePlayerId`
  // and its leak is billed to that leaker — give every leaker that sent an enemy into this field the bodies the cards
  // add, or an honest helper is rejected as 'leak source' the moment one of them walks through.
  if (contentKeys.size && keySourceCounts.size) {
    const leakers = new Set();
    // only real leakers (a normal field's spawns carry no source: `${key}|`)
    for (const ks of keySourceCounts.keys()) { const src = ks.slice(ks.indexOf('|') + 1); if (src) leakers.add(src); }
    for (const [key, n] of contentKeys) {
      if (!derived.has(key)) continue;   // a key the data does not know is rejected as before
      for (const src of leakers) derivedSourceCounts.set(`${key}|${src}`, Math.max(n, derivedSourceCounts.get(`${key}|${src}`) || 0));
      // 链式：卡面刷出来的身体自己的子体（俗心 → 小说卷轴 ×3）同样只可能出自这张卡。额度按数据里的子体上限给
      // （offspringPerParent；连线都没有的远房子体退回 maxTotal —— 与排定刷怪那条路同一口径），
      // 否则诚实 helper 的那一漏被判 'leak source'。
      for (const d of descendantsOf(gd, [key])) {
        if (!derived.has(d)) continue;
        const per = offspringPerParent(gd, key, d);
        const add = Math.min(maxTotal, per == null ? maxTotal : n * per);
        for (const src of leakers) {
          const ks = `${d}|${src}`;
          derivedSourceCounts.set(ks, Math.min(maxTotal, Math.max(add, derivedSourceCounts.get(ks) || 0)));
        }
      }
    }
  }
  for (const k of keyCounts.keys()) {
    const rec = gd && typeof gd.enemy === 'function' ? gd.enemy(k) : null;
    if (rec && rec.notCountInTotal) uncountedKeys.add(k);
  }
  // 一场能跑多久：装备 / 特质的「每秒、每 N 秒」加层都按它折算一场的上界（与 maxTime 同一个数）
  const battleSeconds = Number(spec && spec.timeLimit) > 0 ? Number(spec.timeLimit) : HARD_CAP_SECONDS;
  const players = new Map();
  for (const p of Array.isArray(spec && spec.players) ? spec.players : []) {
    if (!p || typeof p.playerId !== 'string') continue;
    const chess = new Map();
    const all = new Map();
    const names = new Map();
    // unit types this player can field: its board's chess / tokens, their summons, and the ownerless summons of
    // bonds / bands (炎佑, 预备干员) — the only names a statistic of a unit created in battle (no board uid) may carry
    const defIds = new Set(gd ? ownerlessSummons(gd) : []);
    for (const u of Array.isArray(p.units) ? p.units : []) {
      if (!u || !Number.isInteger(u.uid)) continue;
      const defId = u.kind === 'token' ? u.tokenId : u.chessId;
      all.set(u.uid, defId);
      if (gd) {
        const base = gd.chess?.(defId) || gd.token?.(defId);
        const rec = u.standIn === true ? gd.standIn?.(defId) : u.diy && base?.isDiy ? diyRecordOf(base, u.diy, gd.raw) : base;
        if (typeof rec?.name === 'string') names.set(u.uid, rec.name);
      }
      if (typeof defId === 'string') defIds.add(defId);
      if (u.kind !== 'token') {
        chess.set(u.uid, defId);
        if (gd) for (const t of summonsOf(gd, defId)) defIds.add(t);
        if (gd && u.diy) for (const t of diySummonsOf(gd, defId, u.diy)) defIds.add(t);
      }
    }
    // the layers each bond starts the battle with (PlayerBattleInput.bonds): a gain never passes this player's cap
    // (BOND_LAYER_CAP 999 — 9999 with 【突破极限】, PlayerBattleInput.bondLayerCap)
    const startLayers = new Map();
    for (const [id, b] of Object.entries(p.bonds && typeof p.bonds === 'object' ? p.bonds : {})) {
      const v = Number(b && b.layers);
      if (Number.isFinite(v) && v > 0) startLayers.set(id, v);
    }
    // 每玩家的盟约叠层上限（【突破极限】, 设计稿 §3）：由 player/round.js battleInput 写进 input（match 侧 bondLayerCapOf），
    // 缺省 / 非法值 = BOND_LAYER_CAP，所以老 spec（没有这个字段）的校验与以前完全一样。
    const capRaw = Number(p.bondLayerCap);
    const bondLayerCap = Number.isFinite(capRaw) && capRaw > 0 ? capRaw : BOND_LAYER_CAP;
    // 【圣佑】的「累计子弹量」(业主 2026-11-06): the match-long total this battle STARTED from (PlayerBattleInput
    // `hexAmmoTotal`, player/round.js battleInput). The client's report may only raise it — a battle cannot give bullets
    // back — so validateClientResult refuses a result that lowers it. Absent / 0 for every player without the card.
    const ammoRaw = Number(p.hexAmmoTotal);
    const hexAmmoTotal = Number.isFinite(ammoRaw) && ammoRaw > 0 ? Math.trunc(ammoRaw) : 0;
    // 这一场里**这个玩家**能不能加层（【突破极限】, 业主 2026-11-01）：联防战场整场 `layerGainsEnabled: false`，另有
    // `layerGainsByPlayer` 点名拥有者（unitePhase.js `_uniteOpts`）。没有这张表 ⇒ 与从前完全一样（整场 flag 说了算）。
    const gainsByPlayer = spec && spec.flags && spec.flags.layerGainsByPlayer && typeof spec.flags.layerGainsByPlayer === 'object'
      ? spec.flags.layerGainsByPlayer : null;
    const layerGainsOn = gainsByPlayer && typeof gainsByPlayer[p.playerId] === 'boolean'
      ? gainsByPlayer[p.playerId]
      : !(spec && spec.flags && spec.flags.layerGainsEnabled === false);
    players.set(p.playerId, { chess, all, names, defIds, bonds: gd ? layerBondsOf(p, gd) : null, startLayers, bondLayerCap, hexAmmoTotal, layerGainsOn, layerAllow: gd ? layerAllowanceOf(p, gd, { seconds: battleSeconds, maxTotal }) : new Map() });
  }
  const round = Number(spec && spec.round) || 0;
  return {
    keyCounts, leakKeyCounts, keySourceCounts, derivedSourceCounts, uncountedKeys, derived, spawnCount, bountyCoins, sources, players,
    // content-spawned keys the wave never schedules (通缉令 / 通厕大队) and the stat multipliers their card gives them
    contentMods,
    // content spawns (splits, summons, boss minions) can add enemies beyond the schedule
    maxTotal,
    layerCap: 60 + 4 * round,
    maxTime: spec && spec.timeLimit > 0 ? spec.timeLimit + 5 : HARD_CAP_SECONDS,
  };
}

/**
 * 联防: the most enemies settlement can bill each leaker — what the escaped wave SENT IN (keySourceCounts only):
 * validateClientResult's (key, leaker) budgets summed per leaker. Bounds the live counter (Match._uniteLeft; user
 * playtest #6 item 7).
 *
 * The offspring allowance (derivedSourceCounts: split children, summons) is deliberately NOT added (GitHub #675,
 * upstream Forge 0.3.1 §36.19): such an enemy appears while the field runs, never crossed the leaker's own goal, and
 * the field tags it 'uniteRuntime' at birth — settlement (uniteSurvivors) bills nobody for it, so the ×N this clamps
 * must not grow with it either. Adding the two together is exactly the reported bug (×N climbing, LP lost for an enemy
 * the leaker never sent in). validateClientResult still ACCEPTS such a leak (against the offspring budget), so an
 * honest client is never rejected — only the billing ignores it.
 * @param {object[]} spawns the 联防 spawns (unite.js plan.leaked: { enemyKey, sourcePlayerId, … })
 * @returns {Map<string, number>} leaker id → bound
 */
export function uniteBillBounds(spawns, gd = null) {
  const B = specBounds({ spawns: Array.isArray(spawns) ? spawns : [] }, gd);
  const out = new Map();
  for (const [ks, n] of B.keySourceCounts) {
    const pid = ks.slice(ks.lastIndexOf('|') + 1);
    if (pid) out.set(pid, (out.get(pid) || 0) + n);
  }
  return out;
}

const finiteIn = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const sameMods = (a, b) => {
  const ka = a && typeof a === 'object' ? Object.keys(a).filter((k) => a[k] !== undefined).sort() : [];
  const kb = b && typeof b === 'object' ? Object.keys(b).filter((k) => b[k] !== undefined).sort() : [];
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i] || a[ka[i]] !== b[kb[i]]) return false;
  return true;
};

/**
 * Semantic validation of a client's BattleResult against the battle's spec (DESIGN §14 "Result validation"). The
 * payload already passed shared/protocol.js isBattleResult (types, sizes). Checks: every spec player reported and
 * nobody else; killed ≤ bound and total ≤ bound (maxTotal: `killed` counts every counted knock-out — runtime splits
 * and summons included — and may exceed `total`, which counts only the round's own scheduled enemies; PR #157 capsule
 * semantics); each leaked enemy key exists in the spawns (multiset bound; keys content may
 * spawn are bounded by the total) — boss fields excepted (their leaks cost team LP through b.progress); a leak is
 * `counted: false` only for enemies that never count (data notCountInTotal, countInTotal false, boss / part entries,
 * content spawns); 联防: leaks + never-spawned re-entries per (enemy, leaker) ≤ what that leaker sent in, and a split /
 * summon only on a leaker who sent in its parent, ≤ the parents' data offspring count (offspringPerParent); per-bond layer
 * gains ≤ 60 + 4·round + what the player's layer 特质 can add to that bond (layerAllowanceOf: their per-battle caps, no
 * flat bound when one is uncapped) and ≤ the room left under BOND_LAYER_CAP (999) from the bond's starting layers, only
 * on bonds the player's lineup / band / effects / items name, none when the spec disables gains; coins ≤ the spawns' bounty coins;
 * perfect consistent with the counted leaks; unit states only for the player's own units, within range. `resolved` (the
 * HUD capsule's numerator): the result's own — the FIELD's, what the client's capsule showed — is kept as reported,
 * clamped to the field's `total`, and is what m.public publishes (never the sum of the players': an enemy that crosses
 * the midline of a two-half field is billed to one player's `total` and to the other's leak, so their own numbers
 * clamp it to 0); the players' own (each clamped to their `total`) are the fallback of a result with none; absent when
 * neither is complete.
 * @returns {{ ok: true, result: object } | { ok: false, reason: string }}
 */
export function validateClientResult(spec, raw, { gd = null } = {}) {
  const bad = (reason) => ({ ok: false, reason });
  try {
    if (!spec || !raw || typeof raw !== 'object' || !raw.perPlayer || typeof raw.perPlayer !== 'object') return bad('shape');
    const B = specBounds(spec, gd);
    const bossLike = spec.kind === 'boss' || spec.kind === 'hidden';
    if (!['cleared', 'timeout', 'forced'].includes(raw.reason)) return bad('reason');
    if (!finiteIn(raw.time, 0, B.maxTime)) return bad('time');
    const pids = Object.keys(raw.perPlayer);
    if (pids.length !== B.players.size || pids.some((pid) => !B.players.has(pid))) return bad('players');
    const spawnMods = new Map();
    for (const s of spec.spawns || []) {
      if (!s || typeof s.enemyKey !== 'string') continue;
      if (!spawnMods.has(s.enemyKey)) spawnMods.set(s.enemyKey, []);
      spawnMods.get(s.enemyKey).push(s);
    }
    const leakCount = new Map();
    // 联防: (enemyKey, leaker) budget shared by the helpers' leaks and the never-spawned re-entries
    const sourceLeft = new Map(B.keySourceCounts);
    const derivedLeft = new Map(B.derivedSourceCounts);
    const takeFrom = (left, key, src) => {
      const ks = `${key}|${src || ''}`;
      const n = left.get(ks) || 0;
      if (n <= 0) return false;
      left.set(ks, n - 1);
      return true;
    };
    const takeSource = (key, src) => takeFrom(sourceLeft, key, src);
    // a content-spawned enemy (split, summon): billed only to a leaker who sent in a parent, within its offspring bound
    const takeDerived = (key, src) => B.derived.has(key) && takeFrom(derivedLeft, key, src);
    let coinsSum = 0;
    const perPlayer = {};
    for (const pid of pids) {
      const p = raw.perPlayer[pid];
      if (!p || typeof p !== 'object') return bad('player');
      const own = B.players.get(pid);
      if (p.creditedKills !== undefined && (!Number.isInteger(p.creditedKills) || p.creditedKills < 0 || p.creditedKills > 1e9)) return bad('kill credit');
      // `killed` counts every counted knock-out — a runtime split child / summon too — while `total` counts only the
      // enemies the round scheduled, so `killed ≤ total` no longer holds (PR #157 capsule semantics): bound it by
      // maxTotal (the spec's content-spawn allowance) instead, exactly like `total`
      if (!Number.isInteger(p.killed) || !Number.isInteger(p.total) || p.killed < 0 || p.killed > B.maxTotal || p.total > B.maxTotal) return bad('counts');
      const leaked = [];
      for (const l of Array.isArray(p.leaked) ? p.leaked : []) {
        if (!l || typeof l.enemyKey !== 'string') return bad('leak');
        const key = l.enemyKey;
        if (gd && typeof gd.enemy === 'function' && !gd.enemy(key) && !B.keyCounts.has(key)) return bad('leak key');
        const counted = l.counted !== false;
        if (!bossLike) {
          if (!B.keyCounts.has(key) && !B.derived.has(key)) return bad('leak key');
          const n = (leakCount.get(key) || 0) + 1;
          leakCount.set(key, n);
          const bound = ((B.leakKeyCounts && B.leakKeyCounts.get(key)) || B.keyCounts.get(key) || 0) + (B.derived.has(key) ? B.maxTotal : 0);
          if (n > bound) return bad('leak multiset');
          // a leak costs LP unless the enemy never counts (data notCountInTotal, countInTotal false, boss / part
          // entries); content-spawned keys (summons, splits) may carry their own flag
          if (!counted && !B.uncountedKeys.has(key) && !B.derived.has(key)) return bad('uncounted leak');
        }
        // mods / tag / source come from the spawn schedule (a leak re-enters 联防 with them). An enemy content spawned
        // (a split, a summon) carries its parent's mods — the round multipliers, a bounty id — so the leak's mods may
        // equal another schedule entry's: keep those (dropping them would re-enter it weaker and lose its bounty)
        const cands = spawnMods.get(key) || [];
        const match = cands.find((s) => sameMods(s.mods ?? null, l.mods ?? null)) || null;
        const src = match || cands[0] || null;
        const parent = match ? null : (spec.spawns || []).find((s) => s && typeof s.enemyKey === 'string' && sameMods(s.mods ?? null, l.mods ?? null)) || null;
        const modsOf = (s) => (s && s.mods ? { ...s.mods } : null);
        // A content-spawned body the wave never schedules (通厕大队's Jesseltons) has no spec spawn to read its mods
        // from; the card's scale for THIS spec is deterministic (B.contentMods: card params + round), so the numbers
        // come from there — the client only selects which body leaked when the same key is also scheduled, and even
        // then its mods must equal the recomputed ones. Without this the rebuild wrote `mods: null` and the leak
        // re-entered 联防 at the body's data stats (业主 2026-10-28).
        const cm = B.contentMods && B.contentMods.get(key);
        // content-only key (no schedule entry in this spec): only the card can have spawned it, so the card's own scale
        // wins outright; mixed key: the client's mods must name the content half before it is believed this far
        const contentHalf = cm && (cands.length === 0 || sameMods(l.mods ?? null, cm)) ? { ...cm } : null;
        const mods = match ? modsOf(match) : parent ? modsOf(parent) : contentHalf ? contentHalf : modsOf(src);
        let sourcePlayerId = typeof l.sourcePlayerId === 'string' ? l.sourcePlayerId : null;
        // set only after a 联防 `uniteRuntime` leak has spent the offspring budget below — never copied off another field
        let keepRuntime = false;
        if (spec.kind === 'unite') {
          // 认不出来的 source 才回落到 spawn 计划。**已经有主**的（这一场里真实存在的玩家 id）不要动：
          // 通厕大队 / 通缉令 这类敌方 verb 卡在战斗里自己刷的敌人，泄漏时带的是它走到的半场主人（一个 helper），
          // 以前这里无条件改写成 spawn 计划里的 leaker，于是同一场战斗在客户端路径上变成「leaker 多扣 1 点」。
          const knownPlayer = sourcePlayerId != null && B.players.has(sourcePlayerId);
          if (!knownPlayer && (!sourcePlayerId || !B.sources.has(sourcePlayerId))) sourcePlayerId = src && typeof src.sourcePlayerId === 'string' ? src.sourcePlayerId : null;
          // whose LP a surviving enemy costs: never more of (key, leaker) than that leaker sent into the 联防 — or, for a
          // split / summon, than the enemies that leaker sent in can leave behind.
          // `uniteRuntime` (GitHub #675) exempts a runtime child from LP: an enemy born while the field ran was never one of
          // the leaker's own (battle/spawns.js tags it). It must spend ONLY the offspring budget — accepting the flag after
          // `takeSource` let every scheduled body pay 0 LP — and an impossible flag is refused, so the server re-simulates
          // even with SP_VERIFY off. Residual [ASSUMED]: that budget cannot prove origin; a key that is both a scheduled body
          // and another enemy's child can still be flagged within its offspring cap, and only SP_VERIFY=all closes it.
          if (l.uniteRuntime === true) {
            if (!takeDerived(key, sourcePlayerId)) return bad('unite runtime');
            keepRuntime = true;
          } else if (!takeSource(key, sourcePlayerId) && !takeDerived(key, sourcePlayerId)) {
            // 协议源石敌方 verb 卡在战斗里自己刷出来的敌人（通厕大队 / 通缉令）在联防里**没有 leaker**：它不是任何玩家漏
            // 进来的。真跑那一路 Battle._recordLeak 记的是它走到的那个半场的主人 —— 在联防里是一个 helper —— 而
            // settle 的 uniteSurvivors 只结算 plan.leakers，所以它一分 LP 都不扣。战报里它因此带着一个 helper 的 id，
            // 以前这里会判定 `leak source` 把整份**诚实的**战报打回服务端复算，复算的结果又不扣任何人的 LP，于是两端
            // 的口径对不上（业主报「战斗结果和服务端算的不一样」那类现象的同一个来源）。
            // 只对**内容可以自己追加的 key** 放行，且 source 必须是这一场里真实存在的玩家：排定的敌人（真 leaker 的额度）
            // 一律照旧，伪造者拿不到任何宽松。
            const contentBody = B.derived.has(key) && sourcePlayerId != null && B.players.has(sourcePlayerId);
            if (!contentBody) return bad('leak source');
          }
        } else if (sourcePlayerId !== pid && !B.players.has(sourcePlayerId)) sourcePlayerId = pid;
        const lpr = finiteIn(l.lpr, 0, 1000) ? l.lpr : 1;
        const e = { enemyKey: key, mods, lpr, sourcePlayerId, tag: src ? (src.tag ?? null) : (typeof l.tag === 'string' ? l.tag : null), counted, spawned: true };
        // stored only after the offspring take succeeded, and only for a 联防 spec
        if (keepRuntime) e.uniteRuntime = true;
        if (l.boss) e.boss = true;
        leaked.push(e);
      }
      const countedLeaks = leaked.filter((l) => l.counted !== false).length;
      // `total` is the round's own scheduled enemies; the leaks may include content-spawned children (a split / summon),
      // which the spec bounds by maxTotal (the same allowance `killed` is checked against above)
      if (!bossLike && countedLeaks > p.total + B.maxTotal) return bad('leaks > total');
      if (typeof p.perfect !== 'boolean' || p.perfect !== (countedLeaks === 0)) return bad('perfect');
      const layerGains = {};
      for (const [bondId, n] of Object.entries(p.layerGains || {})) {
        // ≤ 60 + 4·round + what the player's layer 特质 can add to the bond (layerAllowanceOf; uncapped ones: no flat
        // bound), and never past this player's cap from the layers the bond started with (Battle.addLayers clamps:
        // BOND_LAYER_CAP 999, or the 9999 of 【突破极限】 — `own.bondLayerCap` from the spec's PlayerBattleInput)
        const bound = Math.min(B.layerCap + (own.layerAllow.get(bondId) || 0), layerGainRoom(own.startLayers.get(bondId) || 0, Infinity, own.bondLayerCap));
        if (!finiteIn(n, 0, bound)) return bad('layer bound');
        // 按**玩家**判（【突破极限】的联防拥有者）：`own.layerGainsOn` 来自 spec 的每玩家开关，缺省 = 整场 flag
        if (n > 0 && !own.layerGainsOn) return bad('layers disabled');
        if (gd && typeof gd.bond === 'function' && !gd.bond(bondId)) return bad('bond');
        if (n > 0 && own.bonds && !own.bonds.has(bondId)) return bad('layer bond');
        if (n > 0) layerGains[bondId] = n;
      }
      const coins = Number(p.coins) || 0;
      if (!finiteIn(coins, 0, B.bountyCoins + 1e-6)) return bad('coins');
      coinsSum += coins;
      const unitsEnd = [];
      const seen = new Set();
      for (const u of Array.isArray(p.unitsEnd) ? p.unitsEnd : []) {
        // units the sim created during the battle (no board uid) or not on this player's board carry nothing the match uses
        // (the board's operators and summon pieces: 联防 carries an operator's HP ratio and SP, a summon's SP — unite.js)
        if (!u || !Number.isInteger(u.uid) || !own.all.has(u.uid) || seen.has(u.uid)) continue;
        seen.add(u.uid);
        if (!finiteIn(u.hpPct, 0, 1) || !finiteIn(u.sp, 0, 1e5)) return bad('unit state');
        unitsEnd.push({ uid: u.uid, defId: own.all.get(u.uid), hpPct: u.hpPct, sp: u.sp, skillActive: !!u.skillActive, alive: !!u.alive && u.hpPct > 0 });
      }
      const unitStats = [];
      for (const u of Array.isArray(p.unitStats) ? p.unitStats : []) {
        if (!u) continue;
        const onBoard = Number.isInteger(u.uid) && own.all.has(u.uid);
        const defId = onBoard ? own.all.get(u.uid) : (typeof u.defId === 'string' ? u.defId : null);
        if (!defId) continue;
        // a unit created in battle (summon) is one this player's lineup can field — never another player's operator
        if (!onBoard && gd && !own.defIds.has(defId)) continue;
        const rec = gd ? (gd.chess?.(defId) || gd.token?.(defId)) : null;
        if (gd && !rec) continue;
        unitStats.push({
          uid: Number.isInteger(u.uid) ? u.uid : null, defId, name: (onBoard && own.names.get(u.uid)) || (typeof rec?.name === 'string' ? rec.name : defId), kind: u.kind === 'token' ? 'token' : 'op',
          dmg: Math.max(0, Number(u.dmg) || 0), kills: Math.max(0, Math.trunc(Number(u.kills) || 0)), heal: Math.max(0, Number(u.heal) || 0),
          taken: Math.max(0, Number(u.taken) || 0), attacks: Math.max(0, Math.trunc(Number(u.attacks) || 0)),
        });
      }
      const stat = (v) => (finiteIn(v, 0, 1e13) ? v : 0);
      perPlayer[pid] = {
        killed: p.killed, total: p.total, leaked, perfect: countedLeaks === 0, layerGains, coins,
        damageDealt: stat(p.damageDealt), bossDamage: stat(p.bossDamage), healingDone: stat(p.healingDone), deaths: Math.trunc(stat(p.deaths)),
        unitsEnd, unitStats,
        creditedKills: Number.isInteger(p.creditedKills) ? p.creditedKills : unitStats.reduce((n, u) => n + u.kills, 0),
      };
      // 不屈余烬 (业主 2026-10-28): the equipment's MATCH-LONG totals after this battle — kept only when the client sent
      // one (a battle that wore no copy sends none, and an absent field must stay absent: the next battle then starts
      // from nothing new). Bounded by the same BIG bound the other per-player stats use; the sim itself never exceeds
      // base stats × deaths, and a co-op guest cannot mint anything the equipment would not.
      if (p.indomEmber && typeof p.indomEmber === 'object') {
        const ie = {
          maxHp: stat(p.indomEmber.maxHp), atk: stat(p.indomEmber.atk),
          def: stat(p.indomEmber.def), res: stat(p.indomEmber.res),
        };
        if (ie.maxHp + ie.atk + ie.def + ie.res > 0) perPlayer[pid].indomEmber = ie;
      }
      // 圣佑 (业主 2026-11-04「给圣佑狙击的伤害也统计一个文本」): the snipe damage this battle actually dealt — kept when the
      // client reported one (a battle that fired no snipe sends none, and an absent field must stay absent). DISPLAY-only:
      // it feeds the effects column's 「本局累计狙击伤害」 and settles nothing, so an inflated number can mint no coin, LP
      // or layer — it only lies about the sender's own card readout.
      const snipeDmg = stat(p.hexSnipeDamage);
      if (snipeDmg > 0) perPlayer[pid].hexSnipeDamage = Math.round(snipeDmg);
      // 【圣佑】的「累计子弹量」(业主 2026-11-06): the MATCH-LONG ammo total the snipe's damage is computed from. Kept only
      // when the client reported one (an absent field stays absent, so every other player's fold is unchanged), clamped
      // to the same 1e13 bound as the other per-player stats. It can only inflate the sender's own snipe readout — the
      // damage it would imply is settled inside the battle, not from this number.
      // The client may only RAISE the total it was handed (a battle cannot give bullets back): anything below the
      // battle-start value is refused outright, so a doctored report cannot shrink the next battle's snipe either.
      const ammoTotal = stat(p.hexAmmoTotal);
      if (ammoTotal > 0 && Math.trunc(ammoTotal) < own.hexAmmoTotal) return bad('ammo total');
      if (ammoTotal > 0) perPlayer[pid].hexAmmoTotal = Math.trunc(ammoTotal);
      // the HUD capsule's numerator: kept only when the client reported one (an absent value must stay absent — the
      // teammate UI then falls back to `killed`, never to a fabricated 0); clamped to the denominator
      if (Number.isInteger(p.resolved) && p.resolved >= 0) perPlayer[pid].resolved = Math.min(p.total, p.resolved);
      // 协议源石来源的那部分悬赏金（骑士金神击杀金币…，sim/spec.js 的 `coinsHex`）：只在客户端报了、且**不超过它自己
      // 报的 coins** 时才保留 —— 这个数只决定「这一笔钱豁免不豁免 n19 的额度」，永远不能凭空多出一分钱，所以夹住即可
      // （不因此打回一份诚实的战报）。
      const hexCoins = Math.max(0, Math.trunc(Number(p.coinsHex) || 0));
      if (hexCoins > 0) perPlayer[pid].coinsHex = Math.min(coins, hexCoins);
    }
    if (coinsSum > B.bountyCoins + 1e-6) return bad('coins');
    const result = { time: raw.time, reason: raw.reason, perPlayer, killed: 0, total: 0, errors: Math.max(0, Math.trunc(Number(raw.errors) || 0)) };
    let ownResolved = 0, ownKnown = pids.length > 0;
    for (const pid of pids) {
      result.killed += perPlayer[pid].killed;
      result.total += perPlayer[pid].total;
      if (Number.isInteger(perPlayer[pid].resolved)) ownResolved += perPlayer[pid].resolved; else ownKnown = false;
    }
    // The FIELD's capsule numerator (Battle.resolved, what the client's own capsule showed), kept as reported and clamped
    // to the field's total — NOT the sum of the players' own numbers: an enemy that spawns on one half and leaks on the
    // other (the 联防 lane, the boss pair's crossing routes) is billed to one player's `total` and to the other's
    // `leakedInTotal`, so each player's own min(total, …) clamps it away (0 and 0 for an enemy the field resolved). The sum
    // is only the fallback of a result with no field-level number; none of either stays absent (the teammate UI then
    // falls back to `killed`, never to a fabricated 0).
    if (Number.isInteger(raw.resolved) && raw.resolved >= 0) result.resolved = Math.min(result.total, raw.resolved);
    else if (ownKnown) result.resolved = Math.min(result.total, ownResolved);
    if (spec.kind === 'unite' && Array.isArray(raw.unspawned)) {
      const unspawned = [];
      for (const u of raw.unspawned) {
        if (!u || typeof u.enemyKey !== 'string' || !B.keyCounts.has(u.enemyKey)) return bad('unspawned');
        const src = typeof u.sourcePlayerId === 'string' && B.sources.has(u.sourcePlayerId) ? u.sourcePlayerId : null;
        if (!takeSource(u.enemyKey, src)) return bad('unspawned source');
        unspawned.push({ enemyKey: u.enemyKey, sourcePlayerId: src, tag: typeof u.tag === 'string' ? u.tag : null, time: Number(u.time) || 0 });
      }
      if (unspawned.length > B.spawnCount) return bad('unspawned');
      if (unspawned.length) result.unspawned = unspawned;
    }
    return { ok: true, result };
  } catch (e) {
    return bad(`exception: ${e && e.message}`);
  }
}
