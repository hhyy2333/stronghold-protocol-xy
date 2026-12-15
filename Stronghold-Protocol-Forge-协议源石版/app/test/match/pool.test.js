// Shared pool accounting, copy-weighted odds, per-match bans (research 00-INDEX §3, §6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameData } from '../../server/match/gamedata.js';
import { SharedPool, drawDisabledBonds } from '../../server/match/pool.js';
import { createRng } from '../../server/sim/rng.js';
import { readFileSync } from 'node:fs';
import { DATA, makeMatch, give, checkInvariants, chessOfTier } from './harness.js';
// 这份测试是从「带固定（非官方）干员」的那棵树移植来的，那边 `tools/custom-ops.mjs` 的 FIXED_CHESS_IDS 会给共享池再加一批
// base chess。**本树没有那个模块**，直接 import 会让整份文件在加载阶段就 ERR_MODULE_NOT_FOUND（业主 2026-10-21「查」时
// 那 5 条常红之一）。本树的额外干员现在来自**工坊包**（装了 clemnt-addition / yana-addition 就会出现克莱门莎、娅娜），
// 数量随「装了哪些包」变 —— 所以这里只钉官方的 112 这条下限，具体条数一律读 `gd.visibleChess`。
const OFFICIAL_VISIBLE = 112;

const gdOf = (modeId = 'mode_multi_normal') => new GameData(DATA, modeId);

/** `data/choices.json` as shipped — the pack-free view of the 机变 pools (packs merge into the RUNTIME `DATA`). */
const OFFICIAL_CHOICES = JSON.parse(readFileSync(new URL('../../data/choices.json', import.meta.url), 'utf8'));
/**
 * The shop-excluded items one pool may still hand out: the data's own `also` list. `pool_equip_kathe` is declared
 * `{ rule: 'shopEligible', also: ['chess_item_5_08_e_a'] }` — 「定向投放」按名字就是「特殊商品」，突变细胞就是它声明的例外。
 * Anything shop-excluded that is NOT in there must never come out of that pool.
 */
const poolAlso = (pid) => new Set((OFFICIAL_CHOICES.pools && OFFICIAL_CHOICES.pools[pid] && OFFICIAL_CHOICES.pools[pid].also) || []);

test('pool caps follow config (co-op doubles 12/14/18/16/8/5 → 24/28/36/32/16/10, plus the low-tier identity overrides) and only visible, unbanned chess enter', () => {
  const gd = gdOf();
  const pool = new SharedPool(gd, { banned: [] });
  const caps = { 1: 24, 2: 28, 3: 36, 4: 32, 5: 16, 6: 10 };
  assert.equal(pool.entries.size, gd.visibleChess.length);
  assert.ok(pool.entries.size >= OFFICIAL_VISIBLE, `the official 112 are always there, got ${pool.entries.size}`);
  for (const [id, e] of pool.entries) {
    assert.equal(e.cap, gd.poolCopies(id), `${id}: the config value`);
    assert.ok(e.cap <= caps[e.tier], `${id}: at most its tier's base cap (an override only lowers it)`);
    assert.equal(e.left, e.cap);
    assert.ok(DATA.chess[id].visible && !DATA.chess[id].isGolden);
  }
  // a chess with no identity override gets the tier default
  const plain = gd.visibleChess.find((id) => !(id in (gd.economy.poolCopiesOverrides || {})));
  assert.equal(gd.poolCopies(plain), caps[gd.tierOf(plain)], `${plain}: the tier default, doubled in co-op`);
  // 0.2.4's measured low-tier identity overrides (config.economy.poolCopiesOverrides), doubled like every cap
  assert.equal(gd.poolCopies('chess_char_1_07_a'), 20);
  assert.equal(gd.poolCopies('chess_char_2_02_a'), 24);
  assert.equal(gd.poolCopies('chess_char_6_11_a'), 10, '0.2.4 dropped the 缪尔赛思 4 override: the tier-6 default, doubled');
  // single player does not double (config.economy.coopPoolMultiplier applies to a shared co-op pool only)
  const soloGd = gdOf();
  Object.defineProperty(soloGd, 'isSolo', { value: true, configurable: true });
  assert.equal(soloGd.poolCopies(plain), caps[gd.tierOf(plain)] / 2, 'solo: the base table');
  const banned = [gd.visibleChess[0], gd.visibleChess[5]];
  const p2 = new SharedPool(gd, { banned });
  assert.equal(p2.entries.size, gd.visibleChess.length - 2);
  assert.ok(!p2.has(banned[0]) && p2.left(banned[0]) === 0 && p2.take(banned[0]) === 0);
});

test('take/give never go below 0 or above the cap', () => {
  const pool = new SharedPool(gdOf());
  const id = chessOfTier(6)[0];
  const cap = pool.cap(id);
  assert.equal(pool.take(id, 3), 3);
  assert.equal(pool.left(id), cap - 3);
  assert.equal(pool.take(id, 100), cap - 3, 'take clamps at what is left');
  assert.equal(pool.left(id), 0);
  assert.equal(pool.take(id, 1), 0);
  assert.equal(pool.give(id, 100), cap, 'give clamps at the cap');
  assert.equal(pool.left(id), cap);
  assert.equal(pool.give(id, 1), 0);
  assert.equal(pool.take('nope', 1), 0);
  assert.equal(pool.give('nope', 1), 0);
  assert.equal(pool.take(id, -1), 0);
  assert.equal(pool.take(id, NaN), 0);
});

test('odds sanity: level L rolls only tiers ≤ L; level 1 only tier 1; shares ≈ research table', () => {
  const pool = new SharedPool(gdOf());
  const rng = createRng(12345);
  for (let level = 1; level <= 6; level++) {
    const seen = {};
    for (let i = 0; i < 4000; i++) {
      const id = pool.roll(rng, { maxTier: level });
      const t = DATA.chess[id].tier;
      assert.ok(t <= level, `level ${level} rolled tier ${t}`);
      seen[t] = (seen[t] || 0) + 1;
    }
    if (level === 1) assert.deepEqual(Object.keys(seen), ['1']);
    const shares = pool.tierShares(level);
    for (const [t, n] of Object.entries(seen)) assert.ok(Math.abs(n / 4000 - shares[t]) < 0.035, `L${level} T${t} ${n / 4000} vs ${shares[t]}`);
  }
  // 份额**从数据算**，不写死：每阶的副本数（config.economy.poolCopies × coop 倍数，逐名干员的
  // poolCopiesOverrides 优先）除以 ≤ 该阶的总副本数 —— 就是 tierShares 的定义。
  // 写死过的历史：0.2.4 之前的研究表 14.0/17.4/25.0/25.7/11.1/6.9 %；伊比利亚 7 名、官方 act3 15 名、
  // 地灵放开与两轮阶位对齐、聚合 4 名、卡西米尔换 act3（隐藏 5 张 act2 + 新增 6 张 act3）之后，
  // 每变一次名单这份常量就要跟着改一次 —— 所以改成按当前名单现算，容差仍是 1%。
  const gd = gdOf();
  const expectedShares = (maxTier) => {
    const byTier = {};
    let total = 0;
    for (const id of gd.visibleChess) {
      const t = DATA.chess[id].tier;
      if (t > maxTier) continue;
      const n = gd.poolCopies(id);
      byTier[t] = (byTier[t] || 0) + n;
      total += n;
    }
    return Object.fromEntries(Object.entries(byTier).map(([t, n]) => [t, n / total]));
  };
  const s6 = pool.tierShares(6);
  const want6 = expectedShares(6);
  assert.deepEqual(Object.keys(s6).sort(), Object.keys(want6).sort(), '6 档每一阶都在');
  for (const t of Object.keys(want6)) assert.ok(Math.abs(s6[t] - want6[t]) < 0.01, `T${t} ${s6[t]} vs ${want6[t]}`);
  const s2 = pool.tierShares(2);
  const want2 = expectedShares(2);
  for (const t of Object.keys(want2)) assert.ok(Math.abs(s2[t] - want2[t]) < 0.01, `L2 T${t} ${s2[t]} vs ${want2[t]}`);
  // 低阶那两个 override 仍然生效（1_08 保持高位、6_11 回落到 6 阶默认），份额才不是均分的
  assert.ok(s2[1] > 0.4 && s2[2] < 0.6, 'T1 仍占多数的原因是最低阶干员数少于 T2 的副本池，不是均分');
});

test('rolls are copy-weighted: an exhausted chess never rolls; tier/filter options work', () => {
  const pool = new SharedPool(gdOf());
  const rng = createRng(7);
  const t1 = chessOfTier(1);
  for (const id of t1.slice(1)) pool.take(id, 100);
  for (let i = 0; i < 200; i++) assert.equal(pool.roll(rng, { maxTier: 1 }), t1[0]);
  pool.take(t1[0], 100);
  assert.equal(pool.roll(rng, { maxTier: 1 }), null, 'empty tier → null');
  for (let i = 0; i < 100; i++) assert.equal(DATA.chess[pool.roll(rng, { tier: 3 })].tier, 3);
  const f = pool.roll(rng, { maxTier: 6, filter: (id) => id === chessOfTier(5)[2] });
  assert.equal(f, chessOfTier(5)[2]);
});

test('item slot: tier ≤ level, shop-eligible normal equipment only', () => {
  const gd = gdOf();
  const pool = new SharedPool(gd);
  const rng = createRng(99);
  for (let level = 1; level <= 6; level++) {
    for (let i = 0; i < 300; i++) {
      const id = pool.rollItem(rng, level);
      const it = DATA.items[id];
      assert.ok(it && it.itemType === 'EQUIP' && !it.isGolden && !it.hideInShop && !it.shopExcluded, id);
      assert.ok(it.tier <= level, `L${level} item tier ${it.tier}`);
    }
  }
});

// user playtest #4 item 5: the special 维式重锤 (维多利亚 25-layer reward / 洛洛's 定制品) and 突变细胞 (strategy 昆图斯)
// are never sold although the official shop table lists them (tools/build-data.mjs SHOP_EXCLUDED_ITEMS)
const EFFECT_ONLY = ['chess_item_2_03_e_a', 'chess_item_3_09_e_a', 'chess_item_3_10_e_a', 'chess_item_4_09_e_a', 'chess_item_5_08_e_a'];

test('effect-only items are never shop items: not in shopItemsByTier, never in the item slot, the pools or the 机变 supply', () => {
  for (const id of EFFECT_ONLY) {
    assert.equal(DATA.items[id].shopExcluded, true, `${id} (${DATA.items[id].name}) marked`);
    assert.equal(DATA.items[id].hideInShop, false, `${id}: the official table does not hide it`);
    assert.ok(DATA.items[id.replace(/_a$/, '_b')].shopExcluded, `${id}: the golden too`);
  }
  assert.equal(DATA.items.chess_item_1_01_e_a.shopExcluded, false, 'the plain 维式重锤 is sold');
  const gd = gdOf();
  const listed = new Set(Object.values(gd.shopItemsByTier).flat());
  // 从数据算，不写死：act3 的 27 件普通装备（tools/act3-items.mjs）把「可售普通装备」从 56 带到 83，
  // effect-only 仍是 5 件（维式重锤 4 件 + 突变细胞）。
  // 与 server/sim/simdata.js isShopItem 同一条口径（EQUIP / 有阶 / 未隐藏 / 未排除）
  const sellable = Object.values(DATA.items).filter((it) => !it.isGolden && !it.hideInShop && !it.shopExcluded
    && it.itemType === 'EQUIP' && Number.isInteger(it.tier)).length;
  assert.equal(listed.size, sellable, `${sellable} 可售普通装备`);
  for (const id of EFFECT_ONLY) assert.ok(!listed.has(id), `${id} not a shop item`);
  assert.ok(listed.has('chess_item_1_01_e_a'));
  // the shop item slot at every level
  const pool = new SharedPool(gd);
  const rng = createRng(4);
  for (let level = 1; level <= 6; level++) for (let i = 0; i < 400; i++) assert.ok(!EFFECT_ONLY.includes(pool.rollItem(rng, level)));
  // every shop-eligible pool (凯瑟琳 / 列装 / 定向投放 / 见者有份) and the plain "random item" roll of effects
  const m = makeMatch({ mode: 'coop', seed: 3, fake: true }).m;
  for (const pid of ['pool_equip_normal', 'pool_equip_shop_1', 'pool_equip_kathe', 'pool_equip_narant']) {
    // 池子可以自己声明例外（`also`，见 poolAlso）—— 除此之外，永不售卖的东西不许从池子里滚出来
    const declared = poolAlso(pid);
    for (let i = 0; i < 300; i++) {
      const id = m.rollItemId({ pool: pid, shopLevel: 6 });
      assert.ok(!EFFECT_ONLY.includes(id) || declared.has(id), `${pid}: ${id} is effect-only and not declared`);
    }
  }
  for (let i = 0; i < 300; i++) assert.ok(!EFFECT_ONLY.includes(m.rollItemId({ maxTier: 6 })));
  m.dispose();
});

test('维多利亚 25-layer reward and 洛洛的定制品: the 4 special 维式重锤 (and nothing else)', () => {
  const special = ['chess_item_2_03_e_a', 'chess_item_3_09_e_a', 'chess_item_3_10_e_a', 'chess_item_4_09_e_a'];
  const m = makeMatch({ mode: 'coop', seed: 3, fake: true }).m;
  // 两个池的声明形状不同：`pool_equip_vict` 是 items 列表（恰好这 4 把），`pool_equip_rockr` 是官方加权池
  // （4 把特殊锤 + 4 件普通装备，特殊锤权重低）—— 读法按形状来，别假设只有一个形状。
  const declaredItems = (pid) => {
    const p = DATA.choices.pools[pid];
    if (p && Array.isArray(p.items)) return [...p.items];
    if (p && Array.isArray(p.weighted)) return p.weighted.map((x) => (Array.isArray(x) ? x[0] : x && x.id)).filter((x) => typeof x === 'string');
    return [];
  };
  for (const pid of ['pool_equip_vict', 'pool_equip_rockr']) {
    const items = declaredItems(pid);
    assert.ok(items.length > 0, `${pid}: the pool declares its items`);
    // 官方那 4 把特殊维式重锤必须都在（装机工坊包可以再往里加自己的东西 —— 那是包的内容）
    for (const id of special) assert.ok(items.includes(id), `${pid}: ${id} is in the pool`);
    if (pid === 'pool_equip_vict') assert.deepEqual(items.slice().sort(), special, `${pid}: the official pool is exactly the 4`);
    const seen = new Set();
    for (let i = 0; i < 400; i++) seen.add(m.rollPool(pid).id);
    for (const id of seen) assert.ok(items.includes(id), `${pid}: ${id} came from the pool it declares`);
    for (const id of special) assert.ok(seen.has(id), `${pid}: every special hammer can come (${id})`);
  }
  m.dispose();
});

// 业主 2026-11-11 第六轮：核心盟约 11 条 ⇒ NORMAL/HARD/ABYSS 禁 **6** 条核心（原 3）+ 4 条常规；
// 【聚合】docShip 是 isCore false 的常规盟约（走 addon 档），独行 soloShip 的 weight 0 ⇒ 不可被禁。
test('per-match disabled bonds: 6 core + 4 add-on (NORMAL+), FUNNY static + 0 + 1; weight-0 never drawn; the ban rule is gamedata.bondsExclude', () => {
  for (const [modeId, core, addon] of [['mode_multi_hard', 6, 4], ['mode_single_abyss', 6, 4], ['mode_multi_funny', 0, 1], ['mode_single_normal', 6, 4]]) {
    const gd = new GameData(DATA, modeId);
    for (let seed = 1; seed <= 20; seed++) {
      const { drawn, staticOff, banned } = drawDisabledBonds(gd, createRng(seed));
      const nCore = drawn.filter((b) => DATA.bonds[b].isCore).length;
      assert.equal(nCore, core, `${modeId} core`);
      assert.equal(drawn.length - nCore, addon, `${modeId} addon`);
      for (const b of drawn) {
        assert.ok(DATA.bonds[b].weight > 0, `${b} has weight 0`);
        assert.ok(!staticOff.includes(b));
      }
      // 判据不在测试里重写一遍：直接问引擎（gamedata.bondsExclude）。
      // 同一条规则两个赛季：盟约季「全部盟约都灰才算灰」；规程季「核心盟约全灰就算灰，没有核心的才看附加」
      // （业主 2026-11-17「把我们的改成按规程赛季的禁用机制」，官方录像 BV1hmWL6fEmQ 00:13 / 01:20 的初雪）。
      // 测试若自己抄一份旧判据，规程那条就永远测不到 —— 这正是这次改动前 drawDisabledBonds 的处境。
      const off = new Set([...drawn, ...staticOff]);
      for (const id of gd.visibleChess) {
        assert.equal(banned.includes(id), gd.bondsExclude(DATA.chess[id], off), id);
      }
    }
  }
  // FUNNY: the static list alone removes many operators
  const f = drawDisabledBonds(new GameData(DATA, 'mode_multi_funny'), createRng(1));
  assert.equal(f.staticOff.length, 10);
  assert.ok(f.banned.length >= 20);
});

test('the match pool excludes banned chess; m.public lists disabled bonds and banned chess', () => {
  const h = makeMatch({ mode: 'coop', difficulty: 'HARD', humans: 1, bots: 1, seed: 3 }).start();
  const pub = h.lastBc('m.public');
  // 6 核心 + 4 常规 = 10（业主 2026-11-11 第六轮：核心 3 → 6）
  assert.equal(pub.drawnDisabledBonds.length, 10);
  assert.ok(pub.bannedChess.length > 0);
  for (const id of pub.bannedChess) assert.ok(!h.m.pool.has(id), `${id} should not be in the pool`);
  assert.equal(h.m.pool.entries.size + pub.bannedChess.length, h.m.gd.visibleChess.length);
  checkInvariants(h.m);
  h.m.dispose();
});

test('selling and elimination return copies; elites return 3', () => {
  const h = makeMatch({ mode: 'coop', humans: 1, bots: 1, seed: 5 }).start();
  h.toPrep(1);
  const m = h.m;
  const ps = h.ps('p_0');
  const id = chessOfTier(2).find((c) => m.pool.has(c));
  const cap = m.pool.cap(id);
  const a = give(m, ps, id);
  assert.equal(m.pool.left(id), cap - 1);
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: a.uid }), { ok: true });
  assert.equal(m.pool.left(id), cap);
  const golden = DATA.chess[id].goldenId;
  const e = give(m, ps, golden);
  assert.equal(e.poolCopies, 3);
  assert.equal(m.pool.left(id), cap - 3);
  checkInvariants(m);
  m.handle('p_0', { t: 'g.sell', uid: e.uid });
  assert.equal(m.pool.left(id), cap);
  // elimination returns everything
  const ids = chessOfTier(1).filter((c) => m.pool.has(c)).slice(0, 4);
  for (const c of ids) give(m, ps, c);
  const before = ids.map((c) => m.pool.left(c));
  ps.eliminate(1);
  ids.forEach((c, i) => assert.equal(m.pool.left(c), before[i] + 1));
  checkInvariants(m);
  m.dispose();
});
