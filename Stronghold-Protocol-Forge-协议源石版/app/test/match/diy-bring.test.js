// test/match/diy-bring.test.js — 规程的「选择自编」(CUSTOM_CHECK)：本局每阶带 0–2 名自选干员。
//
// 官方（diyChessDict / constData.diyCharLimitForLevels，11-08 教程 guide_auto_chess_mode_training_2_diy，PRTS
// 卫戍协议 2026-11-10）：名册 5 阶 6 个槽、6 阶 6 个槽；开局时每阶带 0–2 名。核心盟约本局被禁的槽位不能选。
// 没被带进去的干员**不进本局商店**。一个都不带 = 禁用自选。
//
// 这一套测试钉住三件事：
//   ① 双闸门（config.timers.enterSteps 有 CUSTOM_CHECK + diyBringLimits）决定这一步开不开；
//   ② 没确认之前库存是空的 —— 也就商店里谁都不出现；确认之后只有带进来的那些有库存；
//   ③ 严格校验：一份非法整份拒绝（与 room.diy 的宽松丢弃不同）。
// Run: node --test test/match/diy-bring.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDiyBring, defaultDiyBring, diyBringLimitsOf, diyBringCap, DIY_BRING_MAX } from '../../shared/diyBring.js';
import { hasGeneratedData } from '../../server/sim/simdata.js';
import { DATA, makeMatch } from './harness.js';

const REAL = { skip: !hasGeneratedData() };
const T5 = (n) => `chess_char_5_diy${n}_a`;
const T6 = (n) => `chess_char_6_diy${n}_a`;
const SIEGE = 'char_112_siege';
const SHARP = 'char_609_acguad';

test('diyBringLimitsOf: both gates required — no CUSTOM_CHECK step, or no limit map ⇒ null (the four 盟约 versions)', () => {
  const withStep = (lim) => ({ timers: { enterSteps: [{ step: 'INFO_CHECK' }, { step: 'CUSTOM_CHECK', time: 30 }] }, ...(lim ? { diyBringLimits: lim } : {}) });
  const noStep = (lim) => ({ timers: { enterSteps: [{ step: 'INFO_CHECK' }, { step: 'BATTLE_CHECK' }] }, ...(lim ? { diyBringLimits: lim } : {}) });
  assert.deepEqual(diyBringLimitsOf(withStep({ 5: 2, 6: 2 })), { 5: 2, 6: 2 });
  assert.equal(diyBringLimitsOf(withStep(null)), null, 'no limit map');
  assert.equal(diyBringLimitsOf(noStep({ 5: 2, 6: 2 })), null, 'no CUSTOM_CHECK step');
  // 上限越界 / 非整数 / 非数字键一律丢掉，全丢掉就是 null
  assert.equal(diyBringLimitsOf(withStep({ 5: -1 })), null);
  assert.equal(diyBringLimitsOf(withStep({ 5: DIY_BRING_MAX + 1 })), null);
  assert.deepEqual(diyBringLimitsOf(withStep({ 5: 2, x: 1, 6: 2 })), { 5: 2, 6: 2 });
  // 这一局真实的数据：规程的 config.json 有两道闸门
  assert.deepEqual(DATA.config.diyBringLimits, { 5: 2, 6: 2 });
  assert.ok(DATA.config.timers.enterSteps.some((s) => s.step === 'CUSTOM_CHECK'));
  assert.equal(DATA.config.version.rules.bondDraw, 'regulation', '规程的灰卡判据');
});

test('diyBringCap: number and string keys both read; an unnamed tier is null', () => {
  const lim = { 5: 2, 6: 1 };
  assert.equal(diyBringCap(lim, 5), 2);
  assert.equal(diyBringCap(lim, '6'), 1);
  assert.equal(diyBringCap(lim, 4), null);
  assert.equal(diyBringCap(null, 5), null);
});

test('checkDiyBring: strict — any illegal slot refuses the WHOLE list (unlike room.diy, which drops)', () => {
  const roster = { [T5(1)]: { charId: SIEGE, skillIndex: 0 }, [T5(2)]: { charId: SHARP }, [T5(3)]: { charId: SHARP }, [T6(1)]: { charId: SHARP } };
  const limits = { 5: 2, 6: 2 };
  const tierOf = (id) => Number(id.split('_')[2]);
  const ctx = { roster, banned: [], limits, tierOf };
  assert.deepEqual(checkDiyBring([T5(1), T6(1)], ctx), { ok: true, slots: [T5(1), T6(1)] });
  assert.deepEqual(checkDiyBring([], ctx), { ok: true, slots: [] }, 'an empty list is 禁用自选');
  assert.equal(checkDiyBring([T5(1), T5(1)], ctx).detail, 'duplicate');
  assert.equal(checkDiyBring([T5(1), T5(2), T5(3)], ctx).detail, 'cap', 'three tier-5 slots over the cap of 2');
  assert.equal(checkDiyBring(['chess_char_4_01_a'], ctx).detail, 'not in roster');
  assert.equal(checkDiyBring(['nope'], ctx).detail, 'not in roster');
  assert.equal(checkDiyBring('x', ctx).error, 'BAD_MSG');
  assert.equal(checkDiyBring(Array.from({ length: DIY_BRING_MAX + 1 }, () => T5(1)), ctx).error, 'BAD_MSG');
  // 灰名单里的槽位不能带
  assert.equal(checkDiyBring([T5(1)], { ...ctx, banned: [T5(1)] }).detail, 'banned bond');
});

test('defaultDiyBring: data order, capped per tier (the timeout / not-choosing default)', () => {
  const ids = [T5(1), T5(2), T5(3), T5(4), T5(5), T5(6), T6(1), T6(2), T6(3), T6(4), T6(5), T6(6)];
  const roster = Object.fromEntries(ids.map((id) => [id, { charId: SIEGE, skillIndex: 0 }]));
  const limits = { 5: 2, 6: 2 };
  const tierOf = (id) => Number(id.split('_')[2]);
  assert.deepEqual(defaultDiyBring(ids, { roster, banned: [], limits, tierOf }), [T5(1), T5(2), T6(1), T6(2)]);
  // 灰掉的跳过，缺位由后面的补上
  assert.deepEqual(defaultDiyBring(ids, { roster, banned: [T5(1)], limits, tierOf }), [T5(2), T5(3), T6(1), T6(2)]);
  // 空名册什么都不带
  assert.deepEqual(defaultDiyBring(ids, { roster: {}, banned: [], limits, tierOf }), []);
});

test('the match: CUSTOM_CHECK opens on 规程, the stock is empty until the bring is confirmed, then only the brought slots', REAL, () => {
  const seats = [
    { seat: 0, playerId: 'p_0', name: 'P0', isBot: false, connected: true, diy: { [T5(1)]: { charId: SIEGE, skillIndex: 0 }, [T5(2)]: { charId: SHARP }, [T6(1)]: { charId: SHARP }, [T6(2)]: { charId: SIEGE, skillIndex: 1 } } },
    { seat: 1, playerId: 'p_1', name: 'P1', isBot: false, connected: true, diy: { [T5(1)]: { charId: SIEGE, skillIndex: 2 } } },
  ];
  const h = makeMatch({ mode: 'coop', seats, seed: 11 });
  const m = h.m;
  m.start();
  const p0 = h.ps('p_0');
  assert.deepEqual(m.gd.diyBringLimits, { 5: 2, 6: 2 }, '规程有这一步');
  assert.equal(p0.diyBring, null, 'not confirmed yet');
  assert.deepEqual(p0.diyStock.snapshot(), {}, 'no stock before the bring is confirmed');
  // 推到策略轮选结束 → 进 CUSTOM_CHECK
  h.reachPhase('CUSTOM_CHECK');
  assert.equal(m.phase, 'CUSTOM_CHECK');
  // 公共视图：每阶上限 + 每个座位的确认状态（null = 还没确认）
  m.flush(true);
  // A 的 m.public 是增量帧（DESIGN §8.2）：diyCheck 只出现在变化的那一帧里，所以读合并后的视图（客户端物化的那份）。
  const pub = h.publicView();
  assert.deepEqual(pub.diyCheck.limits, { 5: 2, 6: 2 });
  assert.equal(pub.diyCheck.picks.p_0, null);
  assert.equal(typeof pub.diyCheck.untimed, 'boolean');
  // 确认：只带 5 阶那两个
  assert.deepEqual(m.handle('p_0', { t: 'g.diyBring', slots: [T5(1), T5(2)] }), { ok: true });
  assert.deepEqual([...p0.diyBring], [T5(1), T5(2)]);
  assert.deepEqual(Object.keys(p0.diyStock.snapshot()).sort(), [T5(1), T5(2)].sort(), 'only the brought slots have stock');
  assert.ok(!p0.diyStock.has(T6(1)), 'a slot left out has none — it never reaches the shop');
  // 已确认的人再确认一次被拒
  assert.equal(m.handle('p_0', { t: 'g.diyBring', slots: [] }).error, 'ALREADY');
  // 非法：不在名册 / 超上限，整份拒绝、状态不变
  assert.equal(m.handle('p_1', { t: 'g.diyBring', slots: [T6(1)] }).error, 'BAD_TARGET');
  assert.equal(h.ps('p_1').diyBring, null);
  m.dispose();
});

test('the match: 禁用自选 (an empty list) leaves every slot out of the shop', REAL, () => {
  const seats = [{ seat: 0, playerId: 'p_0', name: 'P0', isBot: false, connected: true, diy: { [T5(1)]: { charId: SIEGE, skillIndex: 0 } } }];
  const h = makeMatch({ mode: 'solo', seats, seed: 3 });
  const m = h.m;
  m.start();
  h.reachPhase('CUSTOM_CHECK');
  assert.deepEqual(m.handle('p_0', { t: 'g.diyBring', slots: [] }), { ok: true });
  const p0 = h.ps('p_0');
  assert.deepEqual([...p0.diyBring], []);
  assert.deepEqual(p0.diyStock.snapshot(), {}, '禁用自选：一个自选干员都不进商店');
  m.dispose();
});
