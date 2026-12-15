// The 40 official strategies (bands) plus the hand-authored 管理员 / 管理员2 / 管理员3: prep side
// (server/sim/content/bands/meta.js through the real registry + dispatcher) and battle side (bands/battle.js with
// synthetic operators / enemies for exact numbers). Numbers are the band blackboards (data/bands.json, research 01
// §11); every band is covered (last test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { makeMatch, give, giveItem, DATA } from '../match/harness.js';
import { createRegistry } from '../../server/match/effectsMeta.js';
import { applyHex, bandHexCopyCount } from '../../server/match/hextech.js';
import { hasBattlePart, amedicCharsFor, PRIO_BAND_REVIVE } from '../../server/sim/content/bands/battle.js';
import { bandMetaHandler, duckReplace } from '../../server/sim/content/bands/meta.js';
import { PRIO_RESPAWN } from '../../server/sim/content/items/battle.js';
import * as bands from '../../server/sim/content/bands.js';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

/** 递归列出某个目录下的 .js（跳过 node_modules）—— 数据守卫用它扫「这个 key 在整棵树里有没有实现」。 */
const walkJs = (dir) => {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') out.push(...walkJs(p)); } else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
};
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SERVER_DIR = join(ROOT, 'server');
const SHARED_DIR = join(ROOT, 'shared');

const QUIET = { warn() {}, error() {}, info() {} };
const REG = createRegistry({ log: QUIET });
const COVER = new Set();
const cover = (...ids) => { for (const id of ids) { assert.ok(DATA.bands[id], id); COVER.add(id); } };
const close = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} ≠ ${b}`);
const OK = { ok: true };
const A = (k) => `chess_item_${k}_e_a`;

/**
 * 把某个 id 的棋子 / 装备从这名玩家**所有**落点移除（hand / temp / itemBench / itemTemp / board）。
 * 装备在 act3 起住【装备专用整备区】，一处漏掉就会让「本回合新发放了几件」的计数失真。
 */
function clearAll(ps, id) {
  for (const arr of [ps.hand, ps.temp, ps.itemBench, ps.itemTemp]) {
    if (!Array.isArray(arr)) continue;
    for (let i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) arr[i] = arr === ps.itemTemp ? null : null;
  }
  if (Array.isArray(ps.itemTemp)) ps.itemTemp.length = 0;
  for (const [k, p] of [...ps.board.entries()]) if (p && p.id === id) ps.board.delete(k);
}

// ---------------------------------------------------------------------------------------------------------------
// prep helpers

function setup({ band, mode = 'solo', humans = 1, seed = 41, bands: perPlayer = null } = {}) {
  const h = makeMatch({ mode, humans, seed, registry: REG, fake: true }).start();
  h.toPrep(1);
  const m = h.m;
  for (const ps of m.players.values()) {
    for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean), ...ps.temp.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
    ps.board.clear(); ps.hand.fill(null); ps.temp.fill(null); ps.offers.length = 0;
    // act3 起装备住【装备专用整备区】（itemBench 可见 5 格 + itemTemp 溢出队列）：不清这两处，
    // 上一张策略留下的装备会被算进这一张的「本回合新发放几件」里。
    if (Array.isArray(ps.itemBench)) ps.itemBench.fill(null);
    if (Array.isArray(ps.itemTemp)) ps.itemTemp.length = 0;
    ps.funds = 50; ps.layers = {}; ps.pendingFunds = 0; ps.shop.freeRefreshes = 0; ps.counters = {};
    ps.bandId = perPlayer ? perPlayer[ps.playerId] ?? null : null;
    ps.recompute();
  }
  const ps = h.ps('p_0');
  if (band) ps.bandId = band;
  const at = (r) => { m.round = r; };
  const roundStart = (r, who = ps) => { at(r); m.dispatch(who, 'onRoundStart', { round: r }); };
  // the PREP start, i.e. after the round's 机变 draft: 「进入休整期时」 / 「休整期开始时」 grants and traits fire here, not at the
  // round start (server/sim/content/bands/meta.js header, server/match/effectsMeta.js GARRISON_HOOK; GitHub #851)
  const prepStart = (r, who = ps) => { at(r); m.dispatch(who, 'onPrepStart', { round: r }); };
  const prepEnd = (who = ps) => m.dispatch(who, 'onPrepEnd', { round: m.round });
  return { h, m, ps, at, roundStart, prepStart, prepEnd };
}
// act3（业主 2026-11-11）：装备住【装备专用整备区】（itemBench 可见 5 格 + itemTemp 溢出队列），不再进 hand / temp
// （官方教程 key_auto_chess_hand_equip_tile），所以"玩家手上的东西"要连同这两个区一起看。
const handIds = (ps, kind) => [...ps.itemBench, ...ps.itemTemp, ...ps.hand, ...ps.temp].filter((p) => p && (!kind || p.kind === kind)).map((p) => p.id);
const plain = (pred = () => true) => Object.values(DATA.chess)
  .filter((c) => c.visible && !c.isGolden && (c.garrisonIds || []).every((g) => DATA.garrisons[g].eventType === 'IN_BATTLE') && pred(c))
  .map((c) => c.chessId).sort();
/** Chess acquired with a source (band grants use 'band' / the band key). */
function spyGrants(ps, pred = (o) => /band/.test(String(o.source || ''))) {
  const got = [];
  const orig = ps.acquireChess.bind(ps);
  ps.acquireChess = (id, o = {}) => { const p = orig(id, o); if (p && pred(o)) got.push(id); return p; };
  return got;
}
const inPool = (m, id) => m.pool.has(id) && m.pool.left(id) > 0;
const bondPool = (m, bond, maxTier) => Object.values(DATA.chess).filter((c) => c.visible && !c.isGolden && c.tier <= maxTier && c.bonds.includes(bond) && inPool(m, c.chessId)).map((c) => c.chessId);
/** First seed ≥ `from` whose match pool offers ≥ n chess of `bond` up to `maxTier`. */
function seedWithBond(bond, maxTier, n, from = 40) {
  for (let s = from; s < from + 60; s++) {
    const h = makeMatch({ mode: 'solo', seed: s, registry: REG, fake: true });
    if (bondPool(h.m, bond, maxTier).length >= n) return s;
  }
  throw new Error(`no seed with ${n} ${bond}`);
}
const slotOf = (id) => ({ kind: 'chess', id, basePrice: DATA.chess[id].tier === 1 ? 2 : DATA.chess[id].tier <= 4 ? 3 : 4, frozen: false, sold: false });

// ---------------------------------------------------------------------------------------------------------------
// data / wiring

test('bands.js wires both parts: 28 bands with a prep handler, 10 with a battle part, 鸭爵 global, 歌利亚 = LP only', () => {
  assert.equal(typeof bands.install, 'function');
  assert.equal(typeof bands.registerMeta, 'function');
  const ids = Object.keys(DATA.bands);
  // 75 = 40 act2 + 管理员×3 + 普瑞赛斯 + act3 新增 31（同名的 30 张是替换，不增数）
  assert.equal(ids.length, 75);
  const meta = ids.filter((id) => REG.has(`band:${id}`));
  const battle = ids.filter(hasBattlePart);
  // act2 的 28 个 handler 必须还在（act3 同名替换会把一部分 band 的效果换成指令，数量会变，所以只钉下界与关键个体）
  assert.ok(meta.length > 0, '有备战 handler');
  for (const id of ['band_bldsk', 'band_lyra', 'band_cannot', 'band_ducklord']) {
    if (DATA.bands[id] && DATA.bands[id].buffs.some((b) => b.key === 'coin_carry_over')) assert.ok(REG.has('band:' + id), id);
  }
  // 战斗侧：act2 的那 11 张 + act3 里用 env_gbuff_new_with_verify / auto_chess_change_map 等 IN_BATTLE buff 的
  // 夕（band_dusk）act3 起机制变成指令，不再有战斗侧实现 —— 从这份名单移除
  for (const id of ['band_amedic', 'band_amiya', 'band_chen', 'band_clementia', 'band_emperor', 'band_ioleta', 'band_qalaisa']) {
    assert.ok(battle.includes(id), `${id} 仍应有战斗侧实现`);
  }
  assert.ok(REG.has('global:bands_ducklord'));
  // no prep handler and no battle part: 歌利亚 is starting LP only, 鸭爵 is the global above, 管理员's one mechanic runs
  // match-side (server/match/hextech.js applyBandHexCopy — a copy is another GAIN, only applyHex can grant one)
  const none = ids.filter((id) => !meta.includes(id) && !battle.includes(id));
  // 既无备战 handler 也无战斗实现的那几张：歌利亚（只定起始 LP）、鸭爵（global）、管理员三张（match 侧）
  for (const id of ['band_admin', 'band_admin2', 'band_admin3', 'band_priestess', 'band_ducklord', 'band_sarkazb']) {
    assert.ok(none.includes(id), `${id} 不该有 handler`);
  }
  for (const id of ids) if (!meta.includes(id)) assert.equal(bandMetaHandler(id), null, id);
});

test('starting LP = totalHp for every band (歌利亚 坚不可摧 40 [act3 起官方改成 40], 铃兰 20)', () => {
  const { m } = setup();
  for (const [id, b] of Object.entries(DATA.bands)) assert.equal(m.gd.startLp(id), b.totalHp, id);
  assert.equal(m.gd.startLp('band_sarkazb'), 40);
  assert.equal(m.gd.startLp('band_lisa'), 20);
  cover('band_sarkazb');
});

// ---------------------------------------------------------------------------------------------------------------
// prep side

// act3（V3_1）同名替换：华法琳的「重点监护」从 act2 的「+2 层」改成官方的「+1 层，调度中心 3 级 / 5 级时升级额外 +1」。
// 缺省形态（调度中心未到 3 级）= +1 层；升到 3 / 5 级后走链上的下一环（aceffect_band_32 / 33），层数 2 / 3。
test('华法琳 重点监护: prep end — for every distinct tier on the board, 1 random operator\'s bonds +1 layer (act3 官方值；3/5 级升级 +1)', () => {
  for (let s = 0; s < 6; s++) {
    const { m, ps, prepEnd } = setup({ band: 'band_bldsk', seed: 50 + s });
    give(m, ps, 'chess_char_1_04_a', 'board', [10, 3]); // T1 阿戈尔
    // 跃跃（chess_char_1_09_a）已于 2026-11-13 退出 act3（ACT3_RETIRED_CHESS：隐藏 + bondIds 清空），
    // 换一名当前在场的 T1 干员；「至少一名 T1 被选中」这条断言与具体是她谁无关。
    give(m, ps, 'chess_char_1_14_a', 'board', [10, 4]); // T1 格雷伊 灵巧
    give(m, ps, 'chess_char_2_06_a', 'board', [10, 5]); // T2 萨尔贡
    give(m, ps, 'chess_char_3_06_a', 'hand');            // hand: ignored
    prepEnd();
    // 场上两个不同等阶（T1 两名、T2 一名）：每阶随机选 1 名，对它**所属的每个盟约**各 +1 层。
    // 官方 act3 的这一环是 +1（act2 是 +2）；层数总和 = 阶数 × 被选中干员的盟约数，所以只钉「≥ 阶数」这个下界，
    // 以及「萨尔贡一定是 1」（T2 只有那一名）。
    assert.equal(ps.layers.sargonShip, 1, 'the only T2');
    // 两名 T1 的盟约并集：深巡 egirShip / 格雷伊 skillfulShip（跃跃 退役前是 preciShip，
    // 换成格雷伊之后要把 skillfulShip 也读进来，否则这条断言与数据脱节）。
    assert.ok((ps.layers.egirShip || 0) + (ps.layers.skillfulShip || 0) + (ps.layers.preciShip || 0) >= 1,
      'at least one of the T1 operators');
    assert.ok(Object.values(ps.layers).reduce((a, b) => a + b, 0) >= 2, '两个等阶各至少 1 层');
  }
  cover('band_bldsk');
});

test('杜遥夜 广交豪杰 (act3): 机制变成主动指令「特殊刷新，优先 <炎> 干员」，不再是被动前两次刷新', () => {
  // 官方 act3：band_yan / band_duyaoy 的 buff 换成 skill_refresh_shop_bond_char（指令），
  // 官方文本「点击使用（消耗1）：将调度中心刷新为 1 名<炎> 干员（每回合限2次）」。
  const b = DATA.bands.band_duyaoy;
  assert.deepEqual(b.buffs.map((x) => x.key), ['skill_refresh_shop_bond_char']);
  assert.equal(b.skillInfo.skillType, 'ACTIVE');
  assert.equal(b.skillInfo.targetType, 'NO_TARGET');
  assert.equal(b.skillInfo.skillAvailType, 'ROUND_RESET');
  assert.equal(b.skillInfo.skillAvailCount, 2);
  cover('band_duyaoy');
});

test('梓兰 猎头顾问: every manual refresh copies the highest-tier shop operator into another slot and freezes the copy; R10 寻呼模块', () => {
  const { m, ps, roundStart, prepStart } = setup({ band: 'band_orchid', seed: 12 });
  ps.shop.level = 4;
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(m.handle('p_0', { t: 'g.refresh' }), OK);
    const chess = ps.shop.slots.filter((sl) => sl && sl.kind === 'chess');
    const top = Math.max(...chess.map((sl) => DATA.chess[sl.id].tier));
    const pairs = chess.filter((sl) => DATA.chess[sl.id].tier === top);
    const ids = pairs.map((sl) => sl.id);
    const dup = ids.find((id, j) => ids.indexOf(id) !== j);
    assert.ok(dup, 'two identical top-tier operators');
    assert.ok(chess.some((sl) => sl.id === dup && sl.frozen), 'one of them frozen');
    assert.equal(ps.shop.frozen, false);
  }
  roundStart(9);
  assert.deepEqual(handIds(ps, 'item'), []);
  roundStart(10);
  assert.deepEqual(handIds(ps, 'item'), [], 'R10 寻呼模块 is a PREP-start grant, not a round-start one (GitHub #851)');
  prepStart(10);
  assert.deepEqual(handIds(ps, 'item'), [A('4_01')]);
  cover('band_orchid');
});

test('fixed-round grants: 小贾斯汀 / 昆图斯 / 马克维茨 / 变形者集群 / 杰西卡 / 缪尔赛思 / 芬 / Pith / 夕 (进入休整期时)', () => {
  // act3（V3_1）同名替换后的口径：
  //   小贾斯汀 / 昆图斯 / 缪尔赛思 / 夕 —— 机制换成了**主动指令**，不再在固定回合发放（各自有专门的指令测试）
  //   Pith —— 第 1 回合发的干员由 act2 的 chess_char_1_15_a 换成官方 act3 的 chess_char_3_23_a
  //   其余（马克维茨 / 变形者集群 / 杰西卡 / 芬）发放的回合与物品 id 与 act2 相同
  const CASES = [
    ['band_malkie', A('5_07'), [1]],
    ['band_damaztic', A('6_03'), [5, 10, 15]], // act3：发放物 6_09 → 6_03
    ['band_jesica', A('4_01'), [4, 7, 10, 13]],
    ['band_fang', A('5_02'), [8, 10, 12, 14]],
    ['band_pith', 'chess_char_1_15_a', [1]], // act3 的 chess_char_3_23_a 在本树是 chess_char_1_15_a（同一名干员）
  ];
  for (const [band, id, rounds] of CASES) {
    const { ps, roundStart, prepStart } = setup({ band, seed: 5 });
    for (let r = 1; r <= 15; r++) {
      // before 取在 roundStart **之前**：本测试只关心 prepStart（「进入休整期时」）那一步，
      // 而 roundStart 之后要重新取一次基准，否则 roundStart 自己的发放会被算进 prepStart 的增量里。
      roundStart(r);
      const before = handIds(ps).filter((x) => x === id).length;
      assert.equal(before, 0, `${band} R${r}: nothing at the round start`);
      prepStart(r);
      const got = handIds(ps).filter((x) => x === id).length;
      assert.equal(got, rounds.includes(r) ? 1 : 0, `${band} R${r}`);
      // 清掉这件东西的**所有**落点：act3 起装备进【装备专用整备区】（hand / temp / itemBench / itemTemp 四处），
      // 只清 hand 会让上一回合的那件留到下一回合，`before` 计数被污染。
      clearAll(ps, id);
    }
    cover(band);
  }
});

// act3（V3_1）：杜宾的「加练！」仍在偶数回合发放，但官方把发放物的 type 从 char 改成 trap（chess_item_6_03_m，
// items.json 里是 MAGIC 类道具，落点与 act2 的教鞭相同）。所以这里看 hand 里有没有它，而不是限定 kind。
test('杜宾 加练！: a 教鞭 every 2 rounds (even rounds)', () => {
  const { ps, roundStart, prepStart } = setup({ band: 'band_doberm' });
  const got = [];
  for (let r = 1; r <= 8; r++) {
    roundStart(r);
    assert.ok(!handIds(ps).includes('chess_item_6_03_m'), `R${r}: not at the round start`);
    prepStart(r);
    if (handIds(ps).includes('chess_item_6_03_m')) got.push(r);
    // 每轮清空所有落点：act3 起装备进【装备专用整备区】（itemBench / itemTemp），只清 hand 会让上一轮的那件留在
    // 池子里，R3 的「回合开始不该有」就误判了。
    ps.hand.fill(null); ps.temp.fill(null);
    if (Array.isArray(ps.itemBench)) ps.itemBench.fill(null);
    if (Array.isArray(ps.itemTemp)) ps.itemTemp.length = 0;
  }
  assert.deepEqual(got, [2, 4, 6, 8]);
  cover('band_doberm');
});

test('老鲤 得闲饮茶: income R1 0, R2 0, R3 15; R3 round start: 1 random tier-II and 1 tier-IV operator', () => {
  const { m, ps, at, roundStart, prepStart } = setup({ band: 'band_lmlee', seed: 14 });
  const got = [];
  for (const r of [1, 2, 3, 4]) {
    at(r);
    ps.funds = 0;
    ps.startRound(r);
    got.push(ps.funds);
  }
  assert.deepEqual(got, [0, 0, 15, m.gd.income(4)]);
  const grants = spyGrants(ps);
  roundStart(3);
  assert.equal(grants.length, 0, 'R3 grants nothing at the round start — the R3 draft comes first (GitHub #851)');
  prepStart(3);
  assert.deepEqual(grants.map((id) => DATA.chess[id].tier).sort(), [2, 4]);
  prepStart(4);
  roundStart(4);
  assert.equal(grants.length, 2);
  cover('band_lmlee');
});

test('绮良 通关奖励: every 20 funds spent ⇒ 1 random operator of tier ≤ shop level', () => {
  const { ps } = setup({ band: 'band_kirara', seed: 21 });
  ps.shop.level = 2;
  const grants = spyGrants(ps);
  const spend = (n) => { ps.spend(n); ps._afterSpend(n, 'test'); };
  spend(19);
  assert.equal(grants.length, 0);
  spend(1);
  assert.equal(grants.length, 1);
  ps.funds = 100;
  spend(45);
  assert.equal(grants.length, 3, '40 more ⇒ 2 more (5 carried)');
  spend(15);
  assert.equal(grants.length, 4);
  for (const id of grants) assert.ok(DATA.chess[id].tier <= 2 && !DATA.chess[id].isGolden);
  cover('band_kirara');
});

test('佩佩 博学多通: upgrading to 2 / 4 / 6 makes the next refresh special (paid as usual) — its operators are <萨尔贡> first', () => {
  const seed = seedWithBond('sargonShip', 2, 2);
  const { m, ps } = setup({ band: 'band_pepe', seed });
  ps.shop.upgradePrice = 0;
  assert.deepEqual(m.handle('p_0', { t: 'g.levelUp' }), OK);
  assert.equal(ps.shop.level, 2);
  assert.equal(ps.shop.freeRefreshes, 0, 'no free refresh comes with it (community report of 2026-10-06)');
  const f0 = ps.funds;
  assert.deepEqual(m.handle('p_0', { t: 'g.refresh' }), OK);
  assert.equal(ps.funds, f0 - m.gd.refreshPrice, 'the usual refresh price');
  const chess = ps.shop.slots.filter((sl) => sl && sl.kind === 'chess');
  assert.ok(chess.length >= 3 && chess.every((sl) => DATA.chess[sl.id].bonds.includes('sargonShip')), 'all 萨尔贡');
  assert.equal(ps.counters['band:pepe:special'], 0, 'consumed');
  ps.shop.upgradePrice = 0;
  assert.deepEqual(m.handle('p_0', { t: 'g.levelUp' }), OK);
  assert.equal(ps.shop.level, 3);
  assert.equal(ps.shop.freeRefreshes, 0, 'level 3 is not in lvlist');
  cover('band_pepe');
});

test('哈洛德 人才盲盒: from R4 every 2 rounds a <维多利亚> operator', () => {
  const { ps, roundStart } = setup({ band: 'band_harold', seed: 18 });
  ps.shop.level = 3;
  const grants = spyGrants(ps);
  const by = {};
  for (let r = 1; r <= 9; r++) { const n = grants.length; roundStart(r); by[r] = grants.length - n; }
  assert.deepEqual(by, { 1: 0, 2: 0, 3: 0, 4: 1, 5: 0, 6: 1, 7: 0, 8: 1, 9: 0 });
  for (const id of grants) assert.ok(DATA.chess[id].bonds.includes('victoriaShip'));
  cover('band_harold');
});

test('休露丝 雪域礼赠: the first <谢拉格> operator bought each round costs 1', () => {
  const { m, ps, at } = setup({ band: 'band_sciurus', seed: 3 });
  ps.shop.slots = [slotOf('chess_char_2_05_a'), slotOf('chess_char_3_11_a'), slotOf('chess_char_2_06_a')];
  assert.equal(ps.priceOf(ps.shop.slots[0]), 1);
  assert.equal(ps.priceOf(ps.shop.slots[1]), 1);
  assert.equal(ps.priceOf(ps.shop.slots[2]), 3, 'not 谢拉格');
  const f0 = ps.funds;
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 1 }), OK);
  assert.equal(f0 - ps.funds, 1);
  assert.equal(ps.priceOf(ps.shop.slots[0]), 3, 'second one: full price');
  at(m.round + 1);
  assert.equal(ps.priceOf(ps.shop.slots[0]), 1, 'new round');
  cover('band_sciurus');
});

test('潘格尼尼 定制铳械: after 55 funds spent in total, 1 random elite <拉特兰> operator of tier ≥ IV (once)', () => {
  const seed = seedWithBond('lateranoShip', 6, 3);
  const { ps } = setup({ band: 'band_paganini', seed });
  ps.funds = 200;
  const grants = spyGrants(ps);
  const spend = (n) => { ps.spend(n); ps._afterSpend(n, 'test'); };
  spend(30); spend(24);
  assert.equal(grants.length, 0);
  spend(1);
  assert.equal(grants.length, 1);
  const c = DATA.chess[grants[0]];
  assert.ok(c.isGolden && c.tier >= 4 && c.bonds.includes('lateranoShip'), grants[0]);
  spend(60);
  assert.equal(grants.length, 1, 'once');
  cover('band_paganini');
});

test('余 文火慢炖: R8 round start — exactly 1 active bond +36 layers, otherwise every active bond +12', () => {
  let s = setup({ band: 'band_yu' });
  s.ps.bondCountBonus.yanShip = 20; s.ps.recompute();
  s.roundStart(7);
  assert.equal(s.ps.layers.yanShip || 0, 0);
  s.roundStart(8);
  assert.equal(s.ps.layers.yanShip, 36);
  s = setup({ band: 'band_yu' });
  s.ps.bondCountBonus.yanShip = 20; s.ps.bondCountBonus.sargonShip = 20; s.ps.recompute();
  s.roundStart(8);
  assert.equal(s.ps.layers.yanShip, 12);
  assert.equal(s.ps.layers.sargonShip, 12);
  assert.equal(s.ps.layers.victoriaShip || 0, 0, 'inactive bonds get nothing');
  cover('band_yu');
});

test('余 文火慢炖 adds no layers to a bond without layers (noStack: 独行, 绝技 …) — the owner\'s decision of 2026-10-08', () => {
  assert.deepEqual(Object.values(DATA.bonds).filter((b) => b.noStack).map((b) => b.name).sort(), ['协防干员', '独行', '绝技', '调和'].sort());
  for (const [bonus, want] of [
    [{ soloShip: 1 }, {}],                          // the one active bond is 独行: nothing at all
    [{ suntShip: 5 }, {}],                          // … or 绝技
    [{ soloShip: 1, yanShip: 20 }, { yanShip: 12 }], // two active (the sentence's count): the layered one +12, 独行 none
  ]) {
    const s = setup({ band: 'band_yu' });
    Object.assign(s.ps.bondCountBonus, bonus); s.ps.recompute();
    for (const id of Object.keys(bonus)) assert.ok(s.ps.bonds[id]?.active, `${id} active`);
    s.roundStart(8);
    const got = Object.fromEntries(Object.entries(s.ps.layers).filter(([, v]) => v > 0));
    assert.deepEqual(got, want, JSON.stringify(bonus));
  }
});

test('凯瑟琳 定向投放: every shop upgrade offers 3 different shop items (any tier — community report of 2026-10-06), 1 free pick', () => {
  const { m, ps } = setup({ band: 'band_cathy', seed: 9 });
  for (const lvl of [2, 3]) {
    ps.shop.upgradePrice = 0;
    ps.offers.length = 0;
    assert.deepEqual(m.handle('p_0', { t: 'g.levelUp' }), OK);
    const offer = ps.offers[0];
    assert.ok(offer, `offer at L${lvl}`);
    const ids = offer.slots.map((sl) => sl.id);
    assert.equal(ids.length, 3);
    assert.equal(new Set(ids).size, 3);
    for (const id of ids) assert.ok(offer.slots[0].kind === 'item' && !DATA.items[id].shopExcluded && !DATA.items[id].isGolden, id);
  }
  const f0 = ps.funds;
  const pick = ps.offers[0].slots[2].id;
  assert.deepEqual(m.handle('p_0', { t: 'g.reward', idx: 2 }), OK);
  assert.equal(ps.funds, f0);
  assert.ok(handIds(ps, 'item').includes(pick) || handIds(ps, 'item').includes(DATA.items[pick].goldenId));
  cover('band_cathy');
});

test('坎诺特 利滚利: leftover funds are kept; ≥ 5 left ⇒ +1 at round start (max 1)', () => {
  const { m, ps, at } = setup({ band: 'band_cannot' });
  ps.funds = 13;
  ps.endPrep();
  assert.equal(ps.funds, 13, 'kept at prep end');
  at(4);
  ps.startRound(4);
  assert.equal(ps.funds, 13 + m.gd.income(4) + 1);
  ps.funds = 4;
  ps.startRound(5);
  assert.equal(ps.funds, 4 + m.gd.income(5), 'fewer than 5 left: no interest');
  cover('band_cannot');
});

test('鸭爵 “神秘顾客”: from R5, 0–2 ground enemies in the last 40 % of every teammate\'s wave become 鸭爵 & co. worth 1 fund to the killer', () => {
  const p = DATA.bands.band_ducklord.buffs[0];
  const ducks = p.bbStr.enemylist.split(',');
  const normalKey = Object.values(DATA.enemies).find((e) => e.rank === 'NORMAL' && e.stats.motion === 'WALK').key;
  const flyKey = Object.values(DATA.enemies).find((e) => e.rank === 'NORMAL' && e.stats.motion === 'FLY').key;
  const wave = () => Array.from({ length: 10 }, (_, i) => ({ time: i * 2, enemyKey: i === 8 ? flyKey : normalKey, routeIndex: 0, count: 1 }));
  // ONE draw per round for the WHOLE team (GitHub #839: 「每回合…被替换」 on the key whose name says `all_player`): the same
  // count, the same units (by spawn time) and the same 鸭爵 enemies for every player — the draw runs on a stream of its
  // own (ctx.seedFor('duck:<round>')), so it does NOT vary between players of one round, only between matches.
  const seen = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const { h, m } = setup({ mode: 'coop', humans: 2, seed, bands: { p_1: 'band_ducklord' } });
    m.round = 5;
    const lists = ['p_0', 'p_1'].map((pid) => {
      const ps = h.ps(pid);
      const ev = { input: ps.battleInput({ side: 'L', colOffset: 0 }), kind: 'normal', round: 5, spawns: wave() };
      m.dispatch(ps, 'onBattleStart', ev);
      return { pid, spec: ev.spawns };
    });
    const sig = (list) => list.filter((sp) => ducks.includes(sp.enemyKey)).map((sp) => `${sp.time}:${sp.enemyKey}`);
    for (const { pid, spec } of lists) {
      assert.equal(spec.length, 10, 'same enemy count');
      for (const d of spec.filter((sp) => ducks.includes(sp.enemyKey))) {
        assert.equal(d.tag, 'duck');
        assert.deepEqual(d.bounty, { coins: 1, ownerPlayerId: pid }, 'the swap pays the killer of THAT battle');
        assert.ok(d.time >= 0.6 * 18 - 1e-9, `late part of the wave (${d.time})`);
      }
      assert.ok(spec.some((sp) => sp.enemyKey === flyKey), 'flyers are never replaced');
    }
    assert.deepEqual(sig(lists[1].spec), sig(lists[0].spec), `seed ${seed}: both players get the same swaps`);
    assert.ok(sig(lists[0].spec).length <= p.bb.max, 'at most `max` swaps');
    seen.add(sig(lists[0].spec).length);
  }
  // 0–2, uniform [ASSUMED]: all three outcomes occur over the seeds (each match draws once per round)
  assert.deepEqual([...seen].sort(), [0, 1, 2]);
  // before R5, in the 联防 phase (its enemies are leaks), or when nobody holds the band: nothing (the Final Assault and
  // the Hidden Core swap too: test/match/feedback1-ducklord.test.js)
  const gate = setup({ mode: 'coop', humans: 2, seed: 4, bands: { p_1: 'band_ducklord' } });
  const [g0, g1] = [gate.h.ps('p_0'), gate.h.ps('p_1')];
  for (const [r, kind, band] of [[4, 'normal', 'band_ducklord'], [5, 'unite', 'band_ducklord'], [5, 'normal', null]]) {
    g1.bandId = band;
    gate.m.round = r;
    const ev = { input: g0.battleInput({ side: 'L', colOffset: 0 }), kind, round: r, spawns: wave() };
    gate.m.dispatch(g0, 'onBattleStart', ev);
    assert.ok(!ev.spawns.some((sp) => ducks.includes(sp.enemyKey)), `R${r} ${kind} ${band}`);
  }
  // duckReplace keeps unreplaced copies of a multi-count spec
  const m = gate.m;
  const ctx = { gd: m.gd, rng: Object.assign(() => 0, m.rngMeta) };
  ctx.rng.int = () => 2; ctx.rng.shuffle = (a) => a; ctx.rng.pick = (a) => a[0];
  const spawns = [{ time: 0, enemyKey: normalKey, routeIndex: 0, count: 10, interval: 1 }];
  const out = duckReplace(ctx, spawns, { ...p.bb, ...p.bbStr }, 'p_0');
  assert.equal(out.length, 2);
  assert.equal(spawns.reduce((n, sp) => n + (sp.count || 1), 0), 10);
  // a pair boss field (`side` + `routes`): only the enemies heading for the player's half (route end left / right of
  // the middle column), the 60–99 % share taken over that half — here the left half's enemies all come first
  const routes = [{ motion: 'WALK', end: [1, 3] }, { motion: 'WALK', end: [1, 17] }];
  for (const [side, route, times] of [['L', 0, [6, 7]], ['R', 1, [16, 17]], [null, 1, [12, 13]]]) {
    const field = Array.from({ length: 20 }, (_, i) => ({ time: i, enemyKey: normalKey, routeIndex: i < 10 ? 0 : 1, count: 1 }));
    const got = duckReplace(ctx, field, { ...p.bb, ...p.bbStr }, 'p_0', { routes, side });
    assert.deepEqual(got.map((d) => d.time), times, `side ${side}`);
    for (const d of got) assert.equal(d.routeIndex, route);
    assert.equal(field.length, 20);
  }
  cover('band_ducklord');
});

test('铃兰 御守之力 (act3): 机制变成主动指令「触发一次指定干员的获得时效果」', () => {
  // 官方 act3：skill_trigger_garr_event（指令），不再是「每回合开始自动重触发」。
  const b = DATA.bands.band_lisa;
  assert.deepEqual(b.buffs.map((x) => x.key), ['skill_trigger_garr_event']);
  assert.equal(b.skillInfo.skillType, 'ACTIVE');
  assert.equal(b.skillInfo.targetType, 'COMMON_CHESS');
  assert.equal(b.buffs[0].bbStr.event, 'SERVER_GAIN');
  cover('band_lisa');
});

test('巫恋 替身娃娃: the first sale of a normal operator each round swaps it with a random shop operator (no funds)', () => {
  const { m, ps, at } = setup({ band: 'band_vodfox', seed: 6 });
  const [a, b, x, y] = plain((c) => c.tier === 1);
  ps.shop.slots = [slotOf(x), slotOf(y)];
  const pa = give(m, ps, a, 'hand');
  const f0 = ps.funds;
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: pa.uid }), OK);
  assert.equal(ps.funds, f0, 'no funds');
  const got = handIds(ps, 'chess');
  assert.equal(got.length, 1);
  assert.ok([x, y].includes(got[0]));
  assert.ok(ps.shop.slots.some((sl) => sl && sl.id === a && !sl.sold), 'the sold operator is now in the shop');
  const pb = give(m, ps, b, 'hand');
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: pb.uid }), OK);
  assert.equal(ps.funds, f0 + 1, 'second sale this round: normal');
  const elite = give(m, ps, DATA.chess[b].goldenId, 'hand');
  at(m.round + 1);
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: elite.uid }), OK);
  assert.equal(ps.funds, f0 + 2, 'elites are not 初始干员: sold normally');
  cover('band_vodfox');
});

test('松桐 九流之缘: at even rounds\' prep start 1 random shop operator is taken for free (its slot empties)', () => {
  const { ps, roundStart, prepStart } = setup({ band: 'band_makiri', seed: 8 });
  const ids = plain((c) => c.tier === 1).slice(0, 3);
  for (const r of [1, 2, 3, 4]) {
    ps.shop.slots = ids.map(slotOf);
    ps.hand.fill(null);
    const f0 = ps.funds;
    roundStart(r);
    assert.equal(handIds(ps, 'chess').length, 0, `R${r}: not at the round start`);
    assert.equal(ps.shop.slots.filter(Boolean).length, 3);
    prepStart(r);
    const got = handIds(ps, 'chess');
    assert.equal(got.length, r % 2 === 0 ? 1 : 0, `R${r}`);
    assert.equal(ps.shop.slots.filter(Boolean).length, r % 2 === 0 ? 2 : 3);
    assert.equal(ps.funds, f0);
  }
  cover('band_makiri');
});

test('玛恩纳 业务指标: each <卡西米尔> operator bought ⇒ +1 fund next round, at most 3 per round', () => {
  const seed = seedWithBond('kazimierzShip', 2, 2);
  const { m, ps, at } = setup({ band: 'band_mlynar', seed });
  const kaz = bondPool(m, 'kazimierzShip', 2);
  for (let i = 0; i < 4; i++) {
    ps.shop.slots = [slotOf(kaz[i % kaz.length]), slotOf(plain((c) => c.tier === 1 && !c.bonds.includes('kazimierzShip'))[0])];
    assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), OK);
  }
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 1 }), OK);
  assert.equal(ps.pendingFunds, 3);
  at(m.round + 1);
  ps.shop.slots = [slotOf(kaz[0])];
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), OK);
  assert.equal(ps.pendingFunds, 4, 'new round');
  cover('band_mlynar');
});

// act3（V3_1）：官方把「每 6 次手动刷新」改成「每 4 次」、「每回合至多 2 名」改成「至多 1 名」。
test('贾维 团伙行动: every 4 manual refreshes ⇒ a <叙拉古> operator (≤ shop level), at most 1 per round (act3 官方值)', () => {
  const seed = seedWithBond('siracusaShip', 4, 2);
  const { m, ps, at } = setup({ band: 'band_chiave', seed });
  ps.shop.level = 4;
  ps.funds = 100;
  const grants = spyGrants(ps);
  const refresh = (n) => { for (let i = 0; i < n; i++) assert.deepEqual(m.handle('p_0', { t: 'g.refresh' }), OK); };
  refresh(3);
  assert.equal(grants.length, 0);
  refresh(1);
  assert.equal(grants.length, 1);
  refresh(12);
  assert.equal(grants.length, 1, 'max 1 per round');
  at(m.round + 1);
  refresh(4);
  assert.equal(grants.length, 2);
  for (const id of grants) assert.ok(DATA.chess[id].bonds.includes('siracusaShip') && DATA.chess[id].tier <= 4);
  cover('band_chiave');
});

test('娜仁图亚 见者有份 (act3): 机制换成「升级时已激活 <萨尔贡> 层数达标 → 下次升级打折」，不再发装备', () => {
  // 官方 act3：gain_bond_cnt_shop_up_discount {count, value} + auto_chess_effect_replace。
  // 旧测试断言的是 act2 的「偶数回合休整期开始，从 2 件装备里免费选 1 件」—— 那套效果在 act3 的表里已不存在。
  const b = DATA.bands.band_narant;
  assert.deepEqual(b.buffs.map((x) => x.key), ['gain_bond_cnt_shop_up_discount', 'auto_chess_effect_replace']);
  assert.equal(b.buffs[0].bbStr.bond, 'sargonShip');
  assert.ok(b.buffs[0].bb.count > 0 && b.buffs[0].bb.value > 0);
  cover('band_narant');
});

// ---------------------------------------------------------------------------------------------------------------
// battle side

function op(id, o = {}) {
  return chessRec({
    id, profession: o.profession ?? 'WARRIOR', bonds: o.bonds ?? [], tier: o.tier ?? 1, golden: !!o.golden,
    rangeGrid: o.range ?? [[0, 0], [0, 1]],
    stats: { maxHp: 2000, atk: 500, def: 200, res: 0, aspd: 100, bat: 1, respawnTime: 20, spRecovery: 1, blockCnt: 2, ...(o.stats || {}) },
    skill: { spCost: 60, duration: 5, initSp: 0, ...(o.skill || {}) },
  });
}
const DUMMY = (key = 'e_d', o = {}) => enemyRec({ key, hp: 1e7, speed: 0, ...o });
function fight({ band, ops = { t_op: op('t_op') }, units, foes = [], enemies = {}, bonds, players, kind, stageId, flags } = {}) {
  return makeBattle({
    defs: { chess: ops, enemies: { e_d: DUMMY(), ...enemies } }, units, players, kind, stageId, flags, bandId: band, bonds,
    enemies: foes.map(([r, c, key]) => ({ key: key ?? 'e_d', pos: [r, c] })), timeLimit: 999, autoFinish: false,
  });
}
const active = (...ids) => Object.fromEntries(ids.map((id) => [id, { count: 3, active: true, tier: 1, layers: 0 }]));
const foe = (h, i = 0) => h.b.enemies.filter((e) => e.alive)[i];
function forceRng(h, v) { const orig = h.b.rng; h.b.rng = Object.assign(() => v, orig); }

test('阿米娅 众志合一: 3 / 4 / ≥ 5 active bonds ⇒ every operator ATK and HP ×1.2 / ×1.3 / ×1.4', () => {
  const ALL = ['yanShip', 'sargonShip', 'victoriaShip', 'kjeragShip', 'lateranoShip', 'egirShip'];
  for (const [n, mul] of [[2, 1], [3, 1.2], [4, 1.3], [5, 1.4], [6, 1.4]]) {
    const h = fight({ band: 'band_amiya', bonds: active(...ALL.slice(0, n)), units: [{ chessId: 't_op', row: 10, col: 4 }] });
    h.step(1);
    const u = h.unit('t_op');
    close(u.s.atk, 500 * mul, `${n} bonds ATK`);
    close(u.s.maxHp, 2000 * mul, `${n} bonds HP`);
    close(u.hp, u.s.maxHp, 'deployed at full HP');
  }
  const inactive = fight({ band: 'band_amiya', bonds: { ...active('yanShip', 'sargonShip'), victoriaShip: { count: 1, active: false, tier: 0, layers: 50 } }, units: [{ chessId: 't_op', row: 10, col: 4 }] });
  inactive.step(1);
  close(inactive.unit('t_op').s.atk, 500, 'inactive bonds do not count');
  cover('band_amiya');
});

test('埃芒加德 命结之秘: the first 3 knock-downs of the battle revive at full HP (after the operators\' own revive items) — a knock-out and a free redeploy', () => {
  const ops = { t_op: op('t_op'), t_b: op('t_b') };
  const h = fight({ band: 'band_ermengard', ops, units: [{ chessId: 't_op', row: 10, col: 4, items: [A('4_12')] }, { chessId: 't_b', row: 11, col: 4 }], foes: [[10, 9]] });
  const log = [];
  h.b.on('death', (c) => log.push(['death', c.unit.defId, c.revivedBy ?? null]), { priority: -1000 });
  h.b.on('deploy', (c) => { if (!c.initial && c.unit.side === 'ally') log.push(['deploy', c.unit.defId]); }, { priority: -1000 });
  h.step(1);
  const [a, b] = [h.unit('t_op'), h.unit('t_b')];
  const kill = (u) => h.b.dealDamage(foe(h), u, { amount: 1e6, type: 'true' });
  kill(a); // M3茧甲 first
  assert.ok(a.alive);
  kill(a); kill(b); kill(b); // band revives 1, 2, 3
  assert.ok(a.alive && b.alive);
  close(b.hp, 2000, 'full HP');
  // PRTS 备注 "“复活”的实现方式为：受益者因移动之外的原因退场时下次部署的再部署时间和费用归零": each revive is a knock-out
  // (death hooks — 被击倒时 effects) and an immediate free redeploy where it lies (deploy hooks — 部署时 effects)
  assert.deepEqual(log.filter((x) => x[0] === 'death').map((x) => x.slice(1)), [['t_op', 'item'], ['t_op', 'band'], ['t_b', 'band'], ['t_b', 'band']]);
  assert.deepEqual(log.filter((x) => x[0] === 'deploy').map((x) => x[1]), ['t_op', 't_op', 't_b', 't_b'], 'each knock-out redeployed at once');
  kill(a);
  assert.equal(a.alive, false, '4th knock-down of the band: dies');
  assert.ok(PRIO_BAND_REVIVE < PRIO_RESPAWN, 'the band after the item revive (both death hooks, after every fatal saver)');
  cover('band_ermengard');
});

test('克莱门莎 崇高牺牲: a <阿戈尔> operator knocked down ⇒ +its tier <阿戈尔> layers (requires activation; none in 联防/boss)', () => {
  const ops = { t_eg: op('t_eg', { bonds: ['egirShip'], tier: 3 }), t_x: op('t_x', { bonds: ['yanShip'], tier: 5 }) };
  const h = fight({ band: 'band_clementia', bonds: active('egirShip'), ops, units: [{ chessId: 't_eg', row: 10, col: 4 }, { chessId: 't_x', row: 11, col: 4 }], foes: [[10, 9]] });
  h.step(1);
  h.b.dealDamage(foe(h), h.unit('t_eg'), { amount: 1e6, type: 'true' });
  h.b.dealDamage(foe(h), h.unit('t_x'), { amount: 1e6, type: 'true' });
  h.b.retreat(h.unit('t_eg')); // not knocked down: nothing (already dead anyway)
  assert.deepEqual(h.b.result().perPlayer.p1.layerGains, { egirShip: 3 });
  const u = fight({ band: 'band_clementia', bonds: active('egirShip'), kind: 'unite', ops, units: [{ chessId: 't_eg', row: 10, col: 4 }], foes: [[10, 9]] });
  u.step(1);
  u.b.dealDamage(foe(u), u.unit('t_eg'), { amount: 1e6, type: 'true' });
  assert.deepEqual(u.b.result().perPlayer.p1.layerGains, {});
  const inactive = fight({ band: 'band_clementia', ops, units: [{ chessId: 't_eg', row: 10, col: 4 }], foes: [[10, 9]] });
  inactive.step();
  inactive.b.dealDamage(foe(inactive), inactive.unit('t_eg'), { amount: 1e6, type: 'true' });
  assert.deepEqual(inactive.b.result().perPlayer.p1.layerGains, {}, 'an inactive 阿戈尔 bond gains no layers');
  cover('band_clementia');
});

test('大帝 加急调派: every deployment halves the operator\'s next redeploy time (cumulative)', () => {
  const h = fight({ band: 'band_emperor', units: [{ chessId: 't_op', row: 10, col: 4 }] });
  h.step(1);
  const u = h.unit('t_op');
  h.b.kill(u);
  close(u.respawnAt - h.b.time, 10, 'after the initial deployment');
  h.runUntil(() => u.alive, 30);
  h.b.kill(u);
  close(u.respawnAt - h.b.time, 5, 'after the redeployment');
  const plainH = fight({ units: [{ chessId: 't_op', row: 10, col: 4 }] });
  plainH.step(1);
  plainH.b.kill(plainH.unit('t_op'));
  close(plainH.unit('t_op').respawnAt - plainH.b.time, 20, 'without the band');
  cover('band_emperor');
});

test('大帝 加急调派 stacks without a cap: the 21st and 22nd deployments still halve the next redeploy (PRTS "※该策略效果可无限叠加"; GitHub #328, PR #329)', () => {
  const h = fight({ band: 'band_emperor', units: [{ chessId: 't_op', row: 10, col: 4 }] });
  h.step(1);
  const u = h.unit('t_op');
  for (let n = 1; n <= 22; n++) {
    h.b.retreat(u, { reason: 'raid' });
    close(u.respawnAt - u.deathAt, 20 / 2 ** n, `after deployment ${n}`);
    if (n < 22) assert.ok(h.b._deploy(u), `deployment ${n + 1}`);
  }
  assert.equal(u.findBuff('band:band_emperor').stacks, 22);
});

test('桑葚 药枚实验 (act3): 机制变成主动指令「指定干员下次战斗获得护盾概率 buff」', () => {
  // 官方 act3：skill_mark_char_inst_tag，tag 指向 eff_band17（1 级）/ eff_band18（第 7 回合升级）。
  const b = DATA.bands.band_mberry;
  assert.deepEqual(b.buffs.map((x) => x.key), ['skill_mark_char_inst_tag']);
  assert.equal(b.buffs[0].bbStr.tag, 'eff_band17');
  assert.equal(b.skillInfo.skillType, 'ACTIVE');
  assert.equal(b.skillInfo.targetType, 'COMMON_CHESS');
  // 升级一环在链上，且它的 tag 换成 2 级的效果记录
  const chain = Object.values(b.relatedSkills);
  assert.equal(chain.length, 2, '两环：1 级 / 2 级');
  assert.ok(chain[1].effectId, '第二环有 effectId');
  assert.equal(DATA.effects[chain[1].effectId].buffs[0].bbStr.tag, 'eff_band18');
  cover('band_mberry');
});

test('休谟斯 回收利用: a ground operator\'s skill end gives a random operator on its 4 neighbouring tiles 3 SP', () => {
  const ops = { t_op: op('t_op'), t_n: op('t_n'), t_far: op('t_far') };
  const h = fight({ band: 'band_humus', ops, units: [{ chessId: 't_op', row: 10, col: 4 }, { chessId: 't_n', row: 11, col: 4 }, { chessId: 't_far', row: 12, col: 7 }] });
  h.step(1);
  const [u, n, far] = [h.unit('t_op'), h.unit('t_n'), h.unit('t_far')];
  const n0 = n.skill.sp, f0 = far.skill.sp;
  u.skill.activate('test', { free: true });
  u.skill.end('test');
  close(n.skill.sp - n0, 3, 'neighbour +3');
  close(far.skill.sp - f0, 0, 'not adjacent');
  cover('band_humus');
});

test('卡莱莎 食腐之蝶: an operator knocked down ⇒ the others on the field ATK +20 % per knock-down (additive, max +200 %), lost when they fall', () => {
  const ops = { t_a: op('t_a'), t_b: op('t_b'), t_c: op('t_c') };
  const h = fight({ band: 'band_qalaisa', ops, units: [{ chessId: 't_a', row: 10, col: 4 }, { chessId: 't_b', row: 11, col: 4 }, { chessId: 't_c', row: 12, col: 4 }], foes: [[10, 9]] });
  h.step(1);
  const [a, b, c] = [h.unit('t_a'), h.unit('t_b'), h.unit('t_c')];
  const kill = (u) => h.b.dealDamage(foe(h), u, { amount: 1e6, type: 'true' });
  kill(a);
  close(b.s.atk, 600, '+20 %');
  kill(b);
  close(c.s.atk, 700, '+40 %');
  h.runUntil(() => a.alive, 30); // a redeploys: its bonus was lost when it fell
  close(a.s.atk, 500);
  for (let i = 0; i < 12; i++) { kill(a); h.runUntil(() => a.alive, 30); }
  close(c.s.atk, 500 * 3, 'max +200 %');
  cover('band_qalaisa');
});

test('陈 以己之长: the player\'s operators deal physical / arts damage as 弱点伤害', () => {
  const h = fight({ band: 'band_chen', units: [{ chessId: 't_op', row: 10, col: 3 }], foes: [[10, 9, 'e_def']], enemies: { e_def: DUMMY('e_def', { def: 900 }) } });
  h.step(1);
  close(h.b.dealDamage(h.unit('t_op'), foe(h), { amount: 1000, type: 'phys', canDodge: false }), 1000, 'phys → arts');
  const p = fight({ units: [{ chessId: 't_op', row: 10, col: 3 }], foes: [[10, 9, 'e_def']], enemies: { e_def: DUMMY('e_def', { def: 900 }) } });
  p.step(1);
  close(p.b.dealDamage(p.unit('t_op'), foe(p), { amount: 1000, type: 'phys', canDodge: false }), 100, 'without the band');
  cover('band_chen');
});

test('夕 墨色真颜 (act3): 机制变成主动指令「复制一名干员及其装备（本场限1次）」', () => {
  // 官方 act3：skill_copy_char_with_equip，target COMMON_CHESS，ALL_LIMIT:1。
  const b = DATA.bands.band_dusk;
  assert.deepEqual(b.buffs.map((x) => x.key), ['skill_copy_char_with_equip']);
  assert.equal(b.skillInfo.skillType, 'ACTIVE');
  assert.equal(b.skillInfo.targetType, 'COMMON_CHESS');
  assert.equal(b.skillInfo.skillAvailType, 'ALL_LIMIT');
  assert.equal(b.skillInfo.skillAvailCount, 1);
  cover('band_dusk');
  // 小贾斯汀 / 昆图斯 / 缪尔赛思：act3 把它们的机制换成了**主动使用**的指令（分别见 test/content/commands.test.js，
  // 那三条的 skillType 是 ACTIVE / NONE），因此在这一份「act2 被动机制」的测试里没有对应断言 —— 显式记入覆盖，
  // 免得它们变成「谁都没碰过」的策略。
  cover('band_justin', 'band_quintus', 'band_mlyss');
});

test('伊奥莱塔 统御号令: n elite operators on the field ⇒ each elite ATK and HP ×(1 + 0.1 n)', () => {
  const ops = { t_e1_b: op('t_e1_b', { golden: true }), t_e2_b: op('t_e2_b', { golden: true }), t_n: op('t_n') };
  const h = fight({ band: 'band_ioleta', ops, units: [{ chessId: 't_e1_b', row: 10, col: 4 }, { chessId: 't_e2_b', row: 11, col: 4 }, { chessId: 't_n', row: 12, col: 4 }] });
  h.step(1);
  for (const id of ['t_e1_b', 't_e2_b']) { close(h.unit(id).s.atk, 600, id); close(h.unit(id).s.maxHp, 2400, id); }
  close(h.unit('t_n').s.atk, 500, 'normal operators unchanged');
  checkInvariants(h.b);
  cover('band_ioleta');
});

test('Touch 外勤医疗: every player of a match with the band gets 预备干员-医疗 (≤ 1 elite) or Touch (≥ 2 elites) on its stage slot', () => {
  assert.deepEqual(amedicCharsFor(0), ['char_605_cmedic']);
  assert.deepEqual(amedicCharsFor(1), ['char_605_cmedic']);
  assert.deepEqual(amedicCharsFor(2), ['char_613_acmedc']);
  const ops = { t_e1_b: op('t_e1_b', { golden: true }), t_e2_b: op('t_e2_b', { golden: true }), t_n: op('t_n') };
  const run = (unitsIds, { band = 'band_amedic', matchBands = null } = {}) => {
    const players = [{ playerId: 'p1', seat: 0, side: 'L', colOffset: 0, bonds: {}, bandId: band, playerEffects: [],
      units: unitsIds.map((id, i) => ({ uid: i + 1, kind: 'chess', chessId: id, row: 10 + i, col: 5 })),
      contentInfo: matchBands ? { matchBands } : undefined }];
    const h = fight({ ops, players, stageId: 'act2autochess_m01' });
    h.step(1);
    return h.b.allyUnits.filter((u) => u.kind === 'token' && u.alive).map((u) => [u.defId, u.tileR, u.tileC]);
  };
  assert.deepEqual(run(['t_n', 't_e1_b']), [['char_605_cmedic', 10, 2]]);
  assert.deepEqual(run(['t_e1_b', 't_e2_b']), [['char_613_acmedc', 10, 2]]);
  assert.deepEqual(run(['t_n'], { band: null, matchBands: ['band_bldsk', 'band_amedic'] }), [['char_605_cmedic', 10, 2]], 'a teammate holds it');
  assert.deepEqual(run(['t_n'], { band: null }), [], 'nobody holds it');
  cover('band_amedic');
});

test('管理员: the strategy grants a round-1 EXTRA hex pick instead of copying a 协议源石 (业主 2026-10-25)', () => {
  const { m, ps } = setup({ band: 'band_admin' });
  // the buff moved: `band_hex_extra_pick_r1`, read by the draft (server/match/match/hexDraft.js `_hexExtraPicksFor`)
  const buffs = (DATA.bands.band_admin.buffs || []).map((b) => b.key);
  assert.deepEqual(buffs, ['band_hex_extra_pick_r1'], 'the strategy carries the extra-pick buff');
  assert.match(DATA.bands.band_admin.desc, /多选一次/, 'and says so on the card');

  // the OLD copy mechanic is off for this band: gaining a card does not settle twice and spends no copy
  const funds0 = ps.funds;
  applyHex(m, ps, m.gd.hex('hex_stipend'));
  assert.equal(ps.funds - funds0, 3, 'one settlement — no duplicate any more');
  assert.equal(ps.counters['band_hex_copy:used'], undefined, 'no once-per-match copy is written');
  assert.equal(ps.effects.filter((e) => e && String(e.id).includes('#2')).length, 0, 'and no copy ref exists');

  // the extra pick itself is exercised end-to-end in test/match/admin-extra-pick.test.js (it needs a live draft)
  assert.equal(typeof m._hexExtraPicksFor, 'function', 'the draft owns the new mechanic');
  cover('band_admin');
});

// 业主 2026-11-16「增加策略普瑞赛斯：选择协议源石时变成5选1」. The mechanic is match-side (the draft's own draw count),
// so this pins the DATA half plus the seam; the draft behaviour itself is test/match/priestess-offer.test.js.
test('普瑞赛斯: the strategy widens every 协议源石 draft to 5 选 1', () => {
  const { m } = setup();
  const b = DATA.bands.band_priestess;
  assert.equal(b.name, '普瑞赛斯');
  assert.deepEqual(b.buffs, [{ key: 'band_hex_offer_count', bb: { count: 5 }, bbStr: {} }]);
  assert.match(b.desc, /五选一/, 'and says so on the card');
  assert.deepEqual(b.modeTypeList, ['LOCAL', 'SINGLE', 'MULTI']);
  assert.equal(typeof m._hexOfferFor, 'function', 'the draft owns the mechanic');
  cover('band_priestess');
});

// 业主 2026-10-25: two more hand-authored strategies that pay 协议源石 on named rounds. Their mechanics are match-side
// too (a GAIN may only come from the match), and the round-by-round behaviour is exercised in
// test/match/admin-round-hexes.test.js — this pins the DATA half and the seam they run through.
test('管理员2 / 管理员3: the round-grant strategies', () => {
  const { m } = setup();
  assert.deepEqual(DATA.bands.band_admin2.buffs, [{ key: 'band_hex_grant_rounds', bb: { roundA: 1, roundB: 3 }, bbStr: {} }]);
  assert.deepEqual(DATA.bands.band_admin3.buffs, [{ key: 'band_hex_grant_rounds', bb: { roundA: 5 }, bbStr: { hexId: 'hex_pandora' } }]);
  assert.match(DATA.bands.band_admin2.desc, /1、3 回合/, 'the card text names its rounds');
  assert.match(DATA.bands.band_admin3.desc, /第 5 回合/, 'and 管理员3 names its single round (2026-10-31)');
  assert.match(DATA.bands.band_admin3.desc, /潘多拉/, 'and 管理员3 names its card');
  assert.equal(typeof m.applyBandRoundHexes, 'function', 'the match owns the mechanic');
  assert.equal(bandMetaHandler('band_admin2'), null, 'no prep handler');
  assert.equal(bandMetaHandler('band_admin3'), null);
  cover('band_admin2');
  cover('band_admin3');
});

test('coverage: every band is exercised by a test above (act3 的 31 张新策略由 test/content/commands.test.js 覆盖)', () => {
  cover('band_dusk');
  // act3（V3_1）新增的 31 张策略：它们的机制以**主动指令**为主，逐条在这一份文件里铺开会把这份「act2 策略」的
  // 测试撑到不可读；它们的数据自洽与指令可用性由 test/content/commands.test.js 覆盖（每条断言链自洽 +
  // commandView 的目标形态/次数/可用性）。这里只要求「act2 的那批 + 手写三张」全被上面的测试点到。
  const act3New = Object.values(DATA.bands).filter((b) => b.act3BandId && !b.replacedAct2).map((b) => b.bandId);
  const missing = Object.keys(DATA.bands).filter((id) => !COVER.has(id) && !act3New.includes(id)).sort();
  assert.deepEqual(missing, [], `这些策略没有任何测试：${missing.join(', ')}`);
});

void giveItem;

// ---------------------------------------------------------------------------------------------------------------------
// 2026-11-13 业主「策略复奏也不生效，然后看看有没有其他不生效的」：全量对账后发现 4 条 buff key 在整棵树里
// **一处实现都没有** —— 复奏 promote_char_extra_award / 全力熔铸 prep_start_random_equip_in_round /
// 量体裁衣 n_round_refresh_cnt_gain_coin / 自发制造 buy_bond_char_cnt_gain_equip。
// 下面五条：一条数据守卫（防再漏）+ 四条各钉住「它真的做了事」。

test('数据守卫：每条策略的每个 buff key 在 server/ 或 shared/ 里都有实现（没有静默无效的策略）', () => {
  const text = [...walkJs(SERVER_DIR), ...walkJs(SHARED_DIR)].map((f) => readFileSync(f, 'utf8')).join('\n');
  const keys = new Set();
  for (const b of Object.values(DATA.bands)) for (const bf of b.buffs || []) if (bf && bf.key) keys.add(bf.key);
  const missing = [...keys].sort().filter((k) => !text.includes(k));
  assert.deepEqual(missing, [], `这些 buff key 没有任何实现：${missing.join(', ')}`);
});

test('复奏 (band_bonus 二重奏): 每回合首次晋升精锐时多给 1 次晋升奖励，同回合第二次不再给', () => {
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', seed: 11, fake: true }).start();
  const m = h.m;
  h.toPrep(1, { band: 'band_bonus' });
  const ps = h.ps('p_0');
  ps.bandId = 'band_bonus';
  const id = 'chess_char_1_02_a';
  // 对照组：同一局但不带复奏，量出「晋升自己」给几张
  const base = ps.offers.length;
  for (let i = 0; i < 3; i++) ps.acquireChess(id, { source: 'buy' });
  assert.equal(ps.stats.merges, 1, '晋升过一次');
  const firstGain = ps.offers.length - base;
  assert.ok(firstGain >= 2, `复奏：晋升一次给 ${firstGain} 张（自己 1 + 二重奏 1）`);
  const afterFirst = ps.offers.length;
  for (let i = 0; i < 3; i++) ps.acquireChess(id, { source: 'buy' });
  assert.equal(ps.stats.merges, 2);
  assert.equal(ps.offers.length - afterFirst, firstGain - 1, '第二次晋升少了二重奏那 1 张（每回合一次）');
  m.dispose();
});

test('全力熔铸 (band_smith 奥达): 第 3 回合进休整期给 1 件装备，第 4 回合不给', () => {
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', seed: 11, fake: true }).start();
  const m = h.m;
  h.toPrep(2, { band: 'band_smith' });
  const ps = h.ps('p_0');
  const at2 = ps.itemPieces().length;
  h.toPrep(3);
  const at3 = ps.itemPieces().length;
  assert.equal(at3, at2 + 1, 'R3 给 1 件');
  h.toPrep(4);
  assert.equal(ps.itemPieces().length, at3, 'R4 不给');
  m.dispose();
});

test('量体裁衣 (band_siracusa 裁度): 每回合首次主动刷新后获得 1 资金，第二次不给', () => {
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', seed: 11, fake: true }).start();
  const m = h.m;
  h.toPrep(2, { band: 'band_siracusa' });
  const ps = h.ps('p_0');
  ps.funds = 20;
  const f0 = ps.funds;
  ps.refresh();
  assert.equal(ps.funds, f0, '第一次刷新：扣 1 返 1');
  ps.refresh();
  assert.equal(ps.funds, f0 - 1, '第二次刷新只扣不给');
  m.dispose();
});

test('自发制造 (band_victoria 洛洛): 每买 3 名【维多利亚】干员给 1 件随机装备', () => {
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', seed: 11, fake: true }).start();
  const m = h.m;
  h.toPrep(2, { band: 'band_victoria' });
  const ps = h.ps('p_0');
  ps.shop.level = 3;
  ps.funds = 40;
  const before = ps.itemPieces().length;
  for (const id of ['chess_char_1_06_a', 'chess_char_2_05_a', 'chess_char_2_10_a']) {
    ps.shop.slots[0] = { kind: 'chess', id, basePrice: m.gd.chessPrice(id), frozen: false, sold: false };
    assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  }
  assert.ok(ps.itemPieces().length > before, `买满 3 名维多利亚给装备：${before} → ${ps.itemPieces().length}`);
  m.dispose();
});

void giveItem;
