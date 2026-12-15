// 临时整备区 (temp overflow) 与**装备整备区**（act3）的件命运。
//
// 官方教程 key_auto_chess_hand_equip_tile：「装备专用的整备区，我们获得的所有装备都会首先放置在这里。」
// 业主 2026-11-11：「act3的装备有个专门的装备放置区，不再与干员共用一个存放区。」⇒
//   * 干员只住 hand / temp；装备只住 itemBench（可见 5 格）/ itemTemp（无界队列）；
//   * temp 的**截止期**只结算干员（chess/token）：装备进 itemTemp 常驻，可见格空了自动流入，**不再被 deadline 销毁**；
//   * 装备溢出**不拦 Ready**（干员 temp 的溢出才拦）。
// 其余规则照旧：temp 的件在它玩家还能动手的第一个 prep 的截止期结算（research 06 §4.3），
// 战斗结算后的溢出、SETTLE 合成、<休整期结束时> 的奖励跨过回合开始、在下一 prep 显示且可用。
// FakeBattle；规则审计器（server/match/audit.js）盯着每一局。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHASE } from '../../shared/constants.js';
import { MetaRegistry } from '../../server/match/effectsMeta.js';
import { registerBuiltins } from '../../server/match/builtinMeta.js';
import { attachAudit } from '../../server/match/audit.js';
import { DATA, makeMatch, give, checkInvariants, chessOfTier, legalTileFor } from './harness.js';

/** Plain equipment (no equip / merge side effects): the pieces the tests grant and the item-area fillers. */
const PLAIN = Object.values(DATA.items)
  .filter((i) => i.itemType === 'EQUIP' && !i.isGolden && i.kind === 'passive')
  .map((i) => i.itemId ?? i.id).filter(Boolean);
const GRANTS = PLAIN.slice(-3);
const FILL = PLAIN.slice(0, 10);

/**
 * Co-op match (2 humans: timed prep, FakeBattle) in PREP R1 with p_0's **干员手牌塞满棋子**（旧版塞的是装备；
 * 装备现在住 itemBench/itemTemp，塞不满手牌）and one carrier on the board; `grants(ctx)` runs for p_0 on the hook
 * `hook` (registry global). Audited from the start.
 */
function setup({ seed = 1500, hook = 'onBattleResult', grants = (ctx) => { for (const id of GRANTS.slice(0, 2)) ctx.grantItem(id); } } = {}) {
  const reg = registerBuiltins(new MetaRegistry(), DATA);
  let armed = false;
  reg.global('temp_test', { [hook](ctx) { if (armed && ctx.playerId === 'p_0') { armed = false; grants(ctx); } } });
  const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 2, seed, fake: true, registry: reg }).start();
  const audit = attachAudit(h.m);
  h.toPrep(1);
  const m = h.m;
  const ps = h.ps('p_0');
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  ps.hand.fill(null);
  ps.recompute();
  const carrierId = chessOfTier(2, (c) => !m.gd.placeableTokens(c.chessId).length).find((id) => m.pool.has(id));
  const carrier = give(m, ps, carrierId, 'board', legalTileFor(m, ps, carrierId));
  // 干员手牌塞满：装备不再占这些格子，所以用棋子填
  const fillers = chessOfTier(1).filter((id) => m.pool.left(id) > 0 && !m.gd.placeableTokens(id).length);
  for (let i = 0; ps.hand.some((x) => x == null) && i < fillers.length; i++) give(m, ps, fillers[i], 'hand');
  assert.ok(ps.hand.every(Boolean), '干员手牌已塞满');
  return { h, m, ps, audit, carrier, arm: () => { armed = true; } };
}

/** Fill the visible 5 slots with plain items so the next grants overflow into itemTemp. */
function fillItemBench(ps) {
  for (let i = 0; i < ps.itemBench.length; i++) ps.acquireItem(FILL[i % FILL.length], { source: 'test' });
  assert.equal(ps.itemBench.filter(Boolean).length, 5, '装备整备区 5 格塞满');
}

test('装备奖励进装备整备区：可见格优先、溢出进 itemTemp，跨回合保留、下一 prep 可用，且不拦 Ready', () => {
  const { h, m, ps, audit, carrier, arm } = setup();
  fillItemBench(ps); // 5 格满 ⇒ 两条奖励都进队列
  arm();
  h.drive(() => m.phase === PHASE.SETTLE && m.round === 1);
  const queued = ps.itemTemp.filter(Boolean);
  assert.deepEqual(queued.map((p) => p.id).sort(), GRANTS.slice(0, 2).sort(), 'the battle-result item grants went to the item overflow queue');
  assert.equal([...ps.hand, ...ps.temp].filter((p) => p && p.kind === 'item').length, 0, '装备不占干员手牌 / temp');
  h.toPrep(2);
  assert.deepEqual(ps.itemTemp.filter(Boolean).map((p) => p.id).sort(), GRANTS.slice(0, 2).sort(), 'not wiped at the round start');
  const view = ps.privateView();
  assert.deepEqual(view.itemTemp.filter(Boolean).map((v) => v.uid).sort(), ps.itemTemp.filter(Boolean).map((p) => p.uid).sort(), 'shown in the item queue');
  // 溢出**不拦** Ready（只有干员 temp 的溢出才拦）
  assert.equal(view.canReady, true, 'item overflow never blocks Ready');
  const kept = ps.itemTemp.filter(Boolean);
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: kept[0].uid, targetUid: carrier.uid }), { ok: true }, 'usable straight from the queue');
  assert.ok(carrier.items.some((it) => it.uid === kept[0].uid), 'equipped from the queue');
  assert.deepEqual(m.handle('p_0', { t: 'g.destroy', uid: kept[1].uid }), { ok: true });
  assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: true }), { ok: true });
  checkInvariants(m);
  h.drive(() => m.phase === PHASE.COMBAT && m.round === 2);
  assert.deepEqual(audit.violations, [], audit.violations.join('\n'));
  m.dispose();
});

/** A tier-1 chess of this match's pool without summons (a plain card for the grants). */
const plainChess = (m) => chessOfTier(1, (c) => !m.gd.placeableTokens(c.chessId).length).find((id) => m.pool.has(id) && m.pool.left(id) > 0);

test('a chess granted after the battle overflows into temp; destroying a hand chess frees a slot for it, and the granted item waits in the 整备区', () => {
  let T = null;
  const { h, m, ps, audit, arm } = setup({ seed: 1501, grants: (ctx) => { ctx.grantChess(T); ctx.grantItem(GRANTS[2]); } });
  T = plainChess(m);
  const cap = m.pool.left(T); // 授权前先量：grant 之后应该少 1
  arm();
  h.toPrep(2);
  const chess = ps.temp.find((p) => p && p.kind === 'chess');
  assert.ok(chess && chess.id === T, 'the chess grant waits in the operator temp row');
  assert.equal(m.pool.left(T), cap - 1, 'the temp chess holds its pool copy');  // cap 是授权前的 left
  // （卖掉手牌干员会把它的 copy 还回池子 ⇒ 那条断言写在 sell 之前）
  // 装备走整备区（可见格优先）
  const item = ps.itemPieces().find((p) => p.id === GRANTS[2]);
  assert.ok(item && ps.find(item.uid).area === 'itembench', 'the item grant landed in the 装备整备区');
  // free a hand slot (destroy a filler chess) and take the temp chess into it
  const filler = ps.hand.findIndex((p) => p && p.kind === 'chess');
  // 手牌只装干员 ⇒ 腾位是「卖掉一名手牌干员」（g.destroy 只对装备开放）
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: ps.hand[filler].uid }), { ok: true });
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: chess.uid, to: { area: 'hand', idx: filler } }), { ok: true });
  assert.equal(ps.find(chess.uid).area, 'hand');
  // 装备留在整备区：deadline 只结算干员 temp
  const p1 = h.ps('p_1');
  assert.deepEqual(m.handle('p_1', { t: 'g.ready', ready: true }), { ok: true });
  assert.ok(m.deadline > h.sched.now());
  h.sched.advance(m.deadline - h.sched.now() + 1);
  assert.notEqual(m.phase, PHASE.PREP);
  assert.ok(p1.ready && ps.ready);
  assert.ok(ps.tempEmpty, 'the operator temp is resolved at the deadline');
  assert.ok(ps.find(item.uid), '装备不在 deadline 结算范围内（整备区常驻）');
  assert.equal(ps.find(chess.uid).area, 'hand', 'the chess taken out of temp is kept');
  assert.equal(m.pool.left(T), cap, 'the sold hand chess returned its copy; the temp one is now the hand piece');
  checkInvariants(m);
  assert.deepEqual(audit.violations, [], audit.violations.join('\n'));
  m.dispose();
});

test('a chess still in temp at the next deadline is sold back: its pool copy returns', () => {
  let T = null;
  const { h, m, ps, audit, arm } = setup({ seed: 1502, grants: (ctx) => { ctx.grantChess(T); } });
  T = plainChess(m);
  const cap = m.pool.left(T); // 同上：授权前先量
  arm();
  h.toPrep(2);
  assert.ok(ps.temp.some((p) => p && p.id === T));
  m.handle('p_1', { t: 'g.ready', ready: true });
  h.sched.advance(m.deadline - h.sched.now() + 1);
  assert.notEqual(m.phase, PHASE.PREP);
  assert.ok(ps.tempEmpty);
  assert.equal(m.pool.left(T), cap - 1 + 1, 'copy back in the shared pool');  // cap 是授权前的 left（-1 被 temp 占用 ⇒ 结算后回来）
  checkInvariants(m);
  assert.deepEqual(audit.violations, [], audit.violations.join('\n'));
  m.dispose();
});

test('<休整期结束时> chess grants after Ready overflow into temp and are kept for the next prep (never wiped unseen)', () => {
  let T = null;
  const { h, m, ps, audit, arm } = setup({ seed: 1503, hook: 'onPrepEnd', grants: (ctx) => ctx.grantChess(T) });
  T = plainChess(m);
  arm();
  assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: true }), { ok: true });
  assert.deepEqual(m.handle('p_1', { t: 'g.ready', ready: true }), { ok: true });
  h.run(() => m.phase !== PHASE.PREP);
  assert.equal(ps.temp.filter(Boolean).length, 1, 'the prep-end chess grant is in temp');
  const uids = ps.temp.filter(Boolean).map((p) => p.uid).sort();
  assert.ok(ps.temp.filter(Boolean).every((p) => ps.tempDue(p) === ps.prepsEnded), 'due at the next prep');
  h.toPrep(2);
  assert.deepEqual(ps.temp.filter(Boolean).map((p) => p.uid).sort(), uids, 'kept through COMBAT, SETTLE and the round start');
  assert.equal(ps.privateView().canReady, false);
  m.handle('p_1', { t: 'g.ready', ready: true });
  h.sched.advance(m.deadline - h.sched.now() + 1);
  assert.notEqual(m.phase, PHASE.PREP);
  assert.ok(ps.tempEmpty);
  assert.deepEqual(audit.violations, [], audit.violations.join('\n'));
  m.dispose();
});

test('an overflow while ready waits for the next prep; un-readying makes it due at this prep', () => {
  for (const unready of [false, true]) {
    const { h, m, ps, audit } = setup({ seed: 1504 });
    assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: true }), { ok: true });
    // a passive chess gain while p_0 is ready (a teammate's effect, a delayed grant …)
    const T = plainChess(m);
    const got = ps.acquireChess(T, { source: 'test' });
    assert.equal(ps.find(got.uid).area, 'temp');
    assert.equal(ps.tempDue(got), ps.prepsEnded + 1, 'the player could not act on it any more: due at the next prep');
    if (unready) {
      assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: false }), { ok: true });
      assert.equal(ps.tempDue(got), ps.prepsEnded, 'un-ready: it can be handled now, so it is due at this prep');
    }
    m.handle('p_1', { t: 'g.ready', ready: true });
    if (unready) h.sched.advance(m.deadline - h.sched.now() + 1);
    else h.run(() => m.phase !== PHASE.PREP);
    assert.notEqual(m.phase, PHASE.PREP);
    if (unready) assert.ok(!ps.find(got.uid), 'resolved at this deadline');
    else assert.equal(ps.find(got.uid)?.area, 'temp', 'kept for the next prep');
    checkInvariants(m);
    assert.deepEqual(audit.violations, [], `${unready}:\n${audit.violations.join('\n')}`);
    m.dispose();
  }
});

test("an overflow during the prep before Ready expires at that prep's deadline (and is due now)", () => {
  const { h, m, ps, audit } = setup({ seed: 1505 });
  const T = plainChess(m);
  const got = ps.acquireChess(T, { source: 'test' });
  assert.equal(ps.find(got.uid).area, 'temp');
  assert.equal(ps.tempDue(got), ps.prepsEnded);
  m.handle('p_1', { t: 'g.ready', ready: true });
  h.sched.advance(m.deadline - h.sched.now() + 1);
  assert.notEqual(m.phase, PHASE.PREP);
  assert.ok(!ps.find(got.uid) && ps.tempEmpty);
  assert.deepEqual(audit.violations, [], audit.violations.join('\n'));
  m.dispose();
});

test('the rule auditor flags a temp piece kept past its prep deadline (engine regression guard)', () => {
  const { h, m, ps, audit } = setup({ seed: 1506 });
  ps.resolveTemp = () => {}; // simulated engine bug: the deadline never resolves temp
  const T = plainChess(m);
  ps.acquireChess(T, { source: 'test' });
  m.handle('p_1', { t: 'g.ready', ready: true });
  h.sched.advance(m.deadline - h.sched.now() + 1);
  assert.notEqual(m.phase, PHASE.PREP);
  assert.ok(audit.violations.some((v) => /p_0: temp piece .* survived its prep end/.test(v)), audit.violations.join('\n'));
  assert.ok(!audit.violations.some((v) => v.includes('p_1')));
  m.dispose();
});

test('a bot clears the temp contents it finds at the start of its prep and readies before the deadline', () => {
  const reg = registerBuiltins(new MetaRegistry(), DATA);
  let armed = true;
  /** 授予的干员：**互不相同**（同一张会两两合成精英、腾出手牌位，反而不溢出）。 */
  let CHESS = [];
  reg.global('temp_test', {
    onBattleResult(ctx) {
      if (!armed || ctx.playerId !== 'ai_0') return;
      armed = false;
      // 干员手牌 / temp 一共 10 + 8 格 ⇒ 给 16 张不同的棋子，保证有干员溢出（装备不进这些格子，见 act3 语义）
      for (const id of CHESS) ctx.grantChess(id);
      for (let i = 0; i < 12; i++) ctx.grantItem(PLAIN[i % PLAIN.length]);
    },
  });
  // two humans: the prep stays timed (a single human is untimed, Match.soloUntimed — user playtest #4 item 3)
  const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 2, bots: 1, seed: 1507, fake: true, registry: reg }).start();
  const audit = attachAudit(h.m);
  const m = h.m;
  const bot = h.ps('ai_0');
  // 干员手牌先塞满（装备不再占这些格子），这样 R1 战斗奖励的棋子才溢出到 temp
  h.toPrep(1);
  // 干员手牌 / temp 的溢出只由**干员**造成（act3 之后装备住专用的 itemBench / itemTemp，见文件头）
  const pool = [...chessOfTier(1), ...chessOfTier(2), ...chessOfTier(3)]
    .filter((id) => m.pool.left(id) > 1 && !m.gd.placeableTokens(id).length);
  const fillers = pool.slice(0, bot.hand.length);
  CHESS = pool.slice(bot.hand.length, bot.hand.length + 16);
  for (let i = 0; bot.hand.some((x) => x == null) && i < fillers.length; i++) give(m, bot, fillers[i], 'hand');
  assert.ok(bot.hand.every(Boolean), 'bot 的干员手牌塞满');
  h.toPrep(2);
  assert.ok(!bot.tempEmpty, 'the bot starts its prep with an operator overflow');
  const deadline = m.deadline;
  assert.ok(h.run(() => bot.ready || m.phase !== PHASE.PREP));
  assert.ok(bot.ready && h.sched.now() < deadline, 'ready before the deadline');
  assert.ok(bot.tempEmpty);
  checkInvariants(m);
  h.drive(() => m.phase === PHASE.COMBAT && m.round === 2);
  assert.deepEqual(audit.violations, [], audit.violations.join('\n'));
  m.dispose();
});
