// test/match/tier-exempt.test.js — 简易通讯机点名的「跳过调度中心等级」豁免链
// （业主 2026-11-25「官方调度中心2级用简易通讯机给暴躁铁皮可以获得暴躁铁皮，我们的为什么不行」）。
//
// 这条链有四段，缺一段就静默不通：
//   1. 数据   data/chess.json 的 recruitTierExempt: true（只有暴躁铁皮）
//   2. 引擎   effectsMeta.rollChess 的 tierExemptChess → 并进 pool._eligible 的 extra（tierExempt 条目）
//   3. 判据   pool._eligible 只对 maxTier 放行带 tierExempt 的 extra；精确 tier 抽不放行
//   4. Match  m.chessExcluded(rec) —— 4.0 有、本树此前**没有**，照抄的代码每次抛 TypeError，整条链失效
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, give, giveItem } from './harness.js';

const ACRBOT = 'chess_char_5_80_a';

test('暴躁铁皮 带着 recruitTierExempt，且不在商店池里', () => {
  const h = makeMatch({ mode: 'solo', humans: 1, seed: 7, fake: true }).start();
  const m = h.m;
  const rec = m.gd.chess(ACRBOT);
  assert.equal(rec.recruitTierExempt, true, 'data 里带标记');
  assert.equal(rec.isHidden, true, '隐藏干员（策略发放）');
  assert.equal(rec.isGolden, false);
  assert.equal(rec.isDiy, false);
  assert.equal(m.pool.has(ACRBOT), false, '不在商店池里（普通抽取够不到）');
  assert.equal(m.gd.tierOf(ACRBOT), 5, '5 阶');
  m.dispose();
});

test('m.chessExcluded 存在（4.0 的判据），且本局不禁暴躁铁皮', () => {
  const h = makeMatch({ mode: 'solo', humans: 1, seed: 7, fake: true }).start();
  const m = h.m;
  assert.equal(typeof m.chessExcluded, 'function', 'chessExcluded 必须是方法（缺了豁免链会抛 TypeError）');
  assert.equal(m.chessExcluded(m.gd.chess(ACRBOT)), false, '空盟约不会被禁');
  m.dispose();
});

test('pool._eligible：tierExempt 只放行 maxTier，精确 tier 抽不放行', () => {
  const h = makeMatch({ mode: 'solo', humans: 1, seed: 7, fake: true }).start();
  const m = h.m;
  const entry = [ACRBOT, { tier: m.gd.tierOf(ACRBOT), left: m.gd.poolCopies(ACRBOT), tierExempt: true }];
  const withEx = m.pool._eligible({ maxTier: 2, extra: [entry] });
  assert.ok(withEx.some(([id]) => id === ACRBOT), 'maxTier=2 + 豁免 ⇒ 够得到 5 阶的它');
  const withoutEx = m.pool._eligible({ maxTier: 2, extra: null });
  assert.equal(withoutEx.some(([id]) => id === ACRBOT), false, '没有豁免就够不到');
  const exact = m.pool._eligible({ maxTier: 5, tier: 2, extra: [entry] });
  assert.equal(exact.some(([id]) => id === ACRBOT), false, '精确 tier 抽不放行');
  const noFlag = m.pool._eligible({ maxTier: 2, extra: [[ACRBOT, { tier: 5, left: 8 }]] });
  assert.equal(noFlag.some(([id]) => id === ACRBOT), false, '没有 tierExempt 标记的 extra 不放行');
  m.dispose();
});

test('简易通讯机：调度中心 2 级给暴躁铁皮，能再拿到一张暴躁铁皮', () => {
  const h = makeMatch({ mode: 'solo', humans: 1, seed: 7, fake: true }).start();
  h.toPrep(1);
  const m = h.m, ps = h.ps('p_0');
  ps.shop.level = 2;
  const carrier = give(m, ps, ACRBOT, 'hand');
  assert.ok(carrier, 'the carrier is in hand');
  assert.equal(m.gd.chess(ACRBOT).bonds[0], 'emptyShip');
  const got = [];
  const orig = ps.acquireChess.bind(ps);
  ps.acquireChess = (id, o = {}) => { const p = orig(id, o); if (p) got.push(id); return p; };
  let reached = false;
  for (let i = 0; i < 40 && !reached; i++) { // loop-cap: 40 rolls; the exemption is one of ~24 candidates
    const it = giveItem(m, ps, 'chess_item_2_06_e_a');
    const r = m.handle('p_0', { t: 'g.equip', itemUid: it.uid, targetUid: carrier.uid });
    assert.deepEqual(r, { ok: true }, `equip ${i} ok`);
    reached = got.includes(ACRBOT);
  }
  assert.ok(reached, '调度中心 2 级也能靠豁免拿到暴躁铁皮（官方行为）');
  m.dispose();
});
