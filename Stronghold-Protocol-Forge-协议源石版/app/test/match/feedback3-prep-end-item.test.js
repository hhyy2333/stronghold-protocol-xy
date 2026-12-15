// An item handed out while the 休整期结束 (onPrepEnd) dispatch is on the stack waits (deferMerge) and merges at the next
// prep start (owner's decision 2026-10-04); 维多利亚's hammer milestone is paid at the layer gain instead, so its copies
// merge on acquisition (the header note below has the full ruling).
// [ASSUMED] every grant while that dispatch is on the stack, not only this hammer.
//
// ⚠ 2026-11-12（装备专用整备区之后，Lead 裁决）：本文件前 3 条已按**真实流程**改写。口径依据：
//   · 同名合流发生在**到手那一刻**（acquireItem → completesItemMerge；官方「两个同名道具会自动合并」），所以
//     「整备区一件 + 手里一件」在真实对局里根本到不了 —— 本文件不再断言这种状态；
//   · `deferMerge` 只在**休整期结束那一刻的派发栈上**生效（业主 2026-10-04 关于维多利亚发锤的决定：发下来的那件
//     先别合，别在开打前把干员身上的拆了）。那条路径仍由 feedback1b-items / merge 的用例覆盖，没有回退；
//   · 维多利亚的锤子在**加层 / 盟约激活**当下就发（`counters['bond:victoria:hammers']` 立刻 +1），不在 onPrepEnd
//     的栈上 ⇒ 两件同名件当场合流成精锐，落在【装备专用整备区】（业主 2026-11-11 规则 1；官方教程
//     key_auto_chess_hand_equip_tile「这里是**装备专用**的整备区，我们获得的所有装备都会首先放置在这里」）。
//     玩家在休整期里有充足时间把精锐装上去 ⇒ 「开打前就已经是精锐」是这条时间线的自然结果。
//   · equip 侧另有一处修正（acquire.completesItemMerge 的 `wornOnly`，items.js 的 equip 已传）：判「已有同名」只认
//     **穿在干员身上**（及旧兼容的 hand/temp）的，整备区里的孪生件不算 ⇒ 先装上再合，而不是装备这一步被吞掉。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../../server/match/effectsMeta.js';
import { registerMeta as coreRegisterMeta } from '../../server/sim/content/bonds/core.js';
import { makeMatch, give, giveItem, legalTileFor } from './harness.js';
import { FakeBattle } from './fakeBattle.js';
import { tileKey } from '../../server/match/board.js';

const HAMMER = 'chess_item_2_03_e_a'; // 战栗维式重锤
const GOLDEN = 'chess_item_2_03_e_b';
const FILLER = 'chess_item_1_01_e_a';
const OPS = ['chess_char_1_06_a', 'chess_char_2_05_a', 'chess_char_3_08_a'];

/** 这件装备的份数。未装备的装备住在**装备专用整备区**（业主 2026-11-11 规则 1；官方教程
 *  key_auto_chess_hand_equip_tile「这里是**装备专用**的整备区，我们获得的所有装备都会首先放置在这里」）：
 *  `itemBench`（可见 5 格）+ `itemTemp`（无界溢出队列），不再进 hand / temp。 */
function copies(ps, id) {
  let n = 0;
  const see = (p) => { if (p && p.kind === 'item' && p.id === id) n++; };
  for (const p of ps.itemBench) see(p);
  for (const p of ps.itemTemp) see(p);
  for (const p of ps.hand) see(p);
  for (const p of ps.temp) see(p);
  for (const c of ps.board.values()) if (c && c.kind === 'chess') for (const it of c.items || []) see(it);
  return n;
}

function fresh() {
  const reg = createRegistry({ content: false });
  coreRegisterMeta(reg);
  const h = makeMatch({ mode: 'solo', seed: 5, registry: reg, fake: true }).start();
  h.toPrep(1);
  const orig = h.m.rollItemId.bind(h.m);
  h.m.rollItemId = (opts = {}) => (opts.pool === 'pool_equip_vict' ? HAMMER : orig(opts));
  return h;
}

/** Bond inactive while the layers land, then three 维多利亚 operators. One wears the hammer when `equip`. */
function arm(h, { layers, equip = true, fill = false } = {}) {
  const ps = h.ps('p_0');
  assert.equal(ps.setReady(false).ok, true);
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean), ...ps.temp.filter(Boolean)]) {
    if (p && p.kind === 'chess') ps.returnCopies(p);
  }
  ps.board.clear();
  ps.hand.fill(null);
  ps.temp.fill(null);
  ps._tempDue.clear();
  ps.recompute();
  assert.equal(ps.bonds.victoriaShip?.active ?? false, false);
  if (layers > 0) assert.equal(ps.addLayers('victoriaShip', layers), layers);
  assert.equal(ps.counters['bond:victoria:hammers'] || 0, 0, 'inactive: the milestones are owed, not paid');
  const used = new Set();
  const ops = OPS.map((id) => {
    const t = legalTileFor(h.m, ps, id, used);
    used.add(tileKey(t[0], t[1]));
    return give(h.m, ps, id, 'board', t);
  });
  assert.equal(ps.bonds.victoriaShip.active, true);
  let equipped = null;
  if (equip) {
    equipped = giveItem(h.m, ps, HAMMER);
    const eq = ps.equip(equipped.uid, ops[0].uid);
    assert.equal(eq.ok, true, eq.error || eq.detail);
    assert.equal(ops[0].items[0].uid, equipped.uid);
  }
  if (fill) {
    for (let i = 0; i < ps.hand.length; i++) if (!ps.hand[i]) giveItem(h.m, ps, FILLER, 'hand', i);
    for (let i = 0; i < ps.temp.length; i++) if (!ps.temp[i]) giveItem(h.m, ps, FILLER, 'temp', i);
    assert.ok(ps.hand.every(Boolean) && ps.temp.every(Boolean));
  }
  return { ps, carrier: ops[0], equipped };
}

test('维多利亚的里程碑在加层时发：两件同名件**到手即合流**，玩家把精锐装上带进战斗', () => {
  const h = fresh();
  const { ps, carrier } = arm(h, { layers: 25, equip: false });
  assert.equal(copies(ps, HAMMER), 1, 'the milestone paid one hammer the moment the layers landed');
  assert.deepEqual(ps.itemBench.filter((p) => p && p.kind === 'item').map((p) => p.id), [HAMMER], 'it waits on a visible bench cell');
  // 官方口径「两个同名道具会自动合并」，合流发生在**到手那一刻**（acquireItem → completesItemMerge）；
  // deferMerge 只保护「休整期结束那一刻派发」的件（业主 2026-10-04 关于维多利亚发锤的决定），
  // 而这条里程碑是在加层/盟约激活的当下发的，不受它保护 ⇒ 两件直接变精锐（规则 1：精锐落【装备整备区】）。
  const gain = ps.acquireItem(HAMMER, { source: 'test' });
  assert.ok(gain, 'the second copy arrived');
  assert.equal(copies(ps, HAMMER), 0, 'no normal copy is left: the pair merged on acquisition');
  assert.equal(copies(ps, GOLDEN), 1, 'the elite exists');
  assert.deepEqual(ps.itemBench.filter((p) => p && p.kind === 'item').map((p) => p.id), [GOLDEN], 'the elite is on the 装备整备区');
  assert.deepEqual(carrier.items, [], 'the carrier had nothing on when the merge happened');
  // 玩家装的是**精锐**：装上去之后不会再被合流（精锐是终态），干员戴着它进场
  const elite = ps.itemBench.find((p) => p && p.id === GOLDEN);
  assert.deepEqual(ps.equip(elite.uid, carrier.uid), { ok: true });
  assert.deepEqual(carrier.items.map((i) => i.id), [GOLDEN], 'the elite is worn');
  assert.equal(ps.setReady(true).ok, true);
  h.m.endPrep();
  assert.equal(h.m.phase, 'COMBAT');
  assert.deepEqual(carrier.items.map((i) => i.id), [GOLDEN], 'worn into the fight');
  const input = FakeBattle.instances.at(-1).opts.players[0];
  const unit = input.units.find((u) => u.uid === carrier.uid);
  assert.ok(unit && unit.items.includes(GOLDEN), 'the fight is built with the elite');
  // 下个休整期：没有普通件可合，精锐照旧在干员身上
  h.toPrep(2);
  assert.equal(h.m.phase, 'PREP');
  assert.deepEqual(carrier.items.map((i) => i.id), [GOLDEN]);
  assert.equal(copies(ps, HAMMER), 0);
  assert.equal(copies(ps, GOLDEN), 1);
  h.invariants();
  h.m.dispose();
});

test('两条里程碑都在加层时发：同名两件**到手即合流**成精锐，装着的干员不受影响', () => {
  const h = fresh();
  const { ps, carrier } = arm(h, { layers: 50, equip: false });
  // 两条里程碑（25 / 50 层）在 addLayers 当下就发 ⇒ 两件同名件在**到手那一刻**合流，开打前整备区里直接是精锐。
  // 官方「两个同名道具会自动合并」；deferMerge 只保护「休整期结束那一刻派发」的件（业主 2026-10-04），这条时间线
  // 不走那条栈，所以不延后。规则 1：精锐住【装备整备区】，玩家在休整期里有充足时间把精锐装上去。
  assert.equal(copies(ps, HAMMER), 0, `no normal hammer survives (got ${copies(ps, HAMMER)})`);
  assert.equal(copies(ps, GOLDEN), 1, 'the pair merged on acquisition');
  assert.deepEqual(ps.itemBench.filter((p) => p && p.kind === 'item').map((p) => p.id), [GOLDEN], 'the elite is on the 装备整备区');
  // 装上精锐：干员戴着它进场，之后既没有普通件可合，也不会凭空多一件
  const elite = ps.itemBench.find((p) => p && p.id === GOLDEN);
  assert.deepEqual(ps.equip(elite.uid, carrier.uid), { ok: true });
  assert.deepEqual(carrier.items.map((i) => i.id), [GOLDEN], 'the carrier wears the elite');
  assert.equal(ps.setReady(true).ok, true);
  h.m.endPrep();
  assert.deepEqual(carrier.items.map((i) => i.id), [GOLDEN], 'still worn into the fight');
  h.toPrep(2);
  assert.deepEqual(carrier.items.map((i) => i.id), [GOLDEN], 'nothing was merged off the carrier');
  assert.equal(copies(ps, GOLDEN), 1, 'exactly one elite, no duplicates');
  assert.equal(copies(ps, HAMMER), 0);
  h.m.dispose();
});

test('干员手牌满不影响装备：精锐在装备整备区待着，装着的干员照旧，下个休整期也不会凭空多一件', () => {
  const h = fresh();
  const { ps, carrier } = arm(h, { layers: 50, equip: false, fill: true });
  // 规则 4（业主 2026-11-11）：装备奖励不受干员手牌满限制、一律落【装备专用整备区】—— `fill` 把干员手牌与 temp 塞满
  // 之后，两条里程碑照样到货、照样在到手那一刻合流成精锐（规则 1；官方教程 key_auto_chess_hand_equip_tile
  // 「这里是**装备专用**的整备区，我们获得的所有装备都会首先放置在这里」）。
  assert.ok(ps.hand.every(Boolean) && ps.temp.every(Boolean), 'the operator rows are full');
  assert.equal(copies(ps, GOLDEN), 1, 'the elite arrived anyway');
  assert.equal(copies(ps, HAMMER), 0, 'the pair merged on acquisition');
  assert.deepEqual(ps.itemBench.filter((p) => p && p.kind === 'item').map((p) => p.id), [GOLDEN], 'the elite is on the 装备整备区');
  const toasts = h.sent.filter(([, msg]) => msg.t === 'm.toast').map(([, msg]) => msg.text);
  assert.equal(toasts.filter((t) => t === '整备区已满，获得的装备已销毁').length, 0,
    '规则 4：装备永不因为「放不下」被销毁（itemTemp 是无界溢出队列）');
  const elite = ps.itemBench.find((p) => p && p.id === GOLDEN);
  assert.deepEqual(ps.equip(elite.uid, carrier.uid), { ok: true });
  assert.deepEqual(carrier.items.map((i) => i.id), [GOLDEN], 'the carrier wears the elite');
  ps.setReady(true);
  h.m.endPrep();
  assert.deepEqual(carrier.items.map((i) => i.id), [GOLDEN], 'worn into the fight');
  const input = FakeBattle.instances.at(-1).opts.players[0];
  assert.ok(input.units.find((u) => u.uid === carrier.uid).items.includes(GOLDEN));
  // 下个休整期：精锐仍在整备区/身上，不会再多出一件
  h.toPrep(2);
  assert.deepEqual(carrier.items.map((i) => i.id), [GOLDEN]);
  assert.equal(copies(ps, GOLDEN), 1, 'nothing extra appeared');
  assert.equal(copies(ps, HAMMER), 0);
  h.m.dispose();
});

test('a buy during prep still merges at once', () => {
  const h = fresh();
  const ps = h.ps('p_0');
  assert.equal(ps.setReady(false).ok, true);
  giveItem(h.m, ps, HAMMER);
  ps.funds = 50;
  ps.shop.slots[0] = { kind: 'item', id: HAMMER, price: 1, basePrice: 1, sold: false };
  assert.equal(ps.buy(0).ok, true);
  assert.equal(h.m.phase, 'PREP');
  assert.equal(copies(ps, HAMMER), 0);
  assert.equal(copies(ps, GOLDEN), 1);
  h.m.dispose();
});

test('a grant after the prep has ended (onLayers during combat) still merges at once', () => {
  const h = fresh();
  const { ps, carrier, equipped } = arm(h, { layers: 0 });
  assert.equal(ps.setReady(true).ok, true);
  h.m.endPrep();
  assert.equal(h.m.phase, 'COMBAT');
  assert.equal(carrier.items[0].uid, equipped.uid);
  assert.equal(ps.addLayers('victoriaShip', 25), 25);
  assert.equal(copies(ps, HAMMER), 0, 'the equipped copy was merged immediately');
  assert.equal(copies(ps, GOLDEN), 1);
  assert.equal(h.m.phase, 'COMBAT');
  h.m.dispose();
});
