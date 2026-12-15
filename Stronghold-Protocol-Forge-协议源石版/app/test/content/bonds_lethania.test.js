// test/content/bonds_lethania.test.js — 官方 act3 核心盟约【莱塔尼亚】（lethaniaShip）的验收测试。
//
// 语义照参照实现（regimen-code bonds/regimen.js：lethania() + spawnBondCreature()）：召唤物是**官方特殊敌人**
// （enemy_9025_aclts / enemy_9026_acltm），以 ally token body 的形式出现在场上，会走位、阻挡、攻击、流失生命。
// 跑法：node --test test/content/bonds_lethania.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, chessRec, enemyRec, checkInvariants, ALL_HOOKS } from '../helpers/battleHarness.js';

const BOND_ID = 'lethaniaShip';
const BAR = 'enemy_9025_aclts';
const ENSEMBLE = 'enemy_9026_acltm';

const DATA = JSON.parse(readFileSync(new URL('../../data/bonds.json', import.meta.url), 'utf8'));
const CHESS = JSON.parse(readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8'));
const ENEMIES = JSON.parse(readFileSync(new URL('../../data/enemies.json', import.meta.url), 'utf8'));
const BOND = DATA[BOND_ID] ?? null;
const BAR_REC = ENEMIES[BAR] ?? null;
const ENSEMBLE_REC = ENEMIES[ENSEMBLE] ?? null;

const OFFICIAL = {
  atk_base: 0.30, atk_per_stack: 0.01, power_bond_char_cnt: 6,
  summon_cnt_max_1: 10, summon_cnt_max_2: 20,
  summon_prob_base: 1.0, summon_prob_per_stack: 0, summon_prob_max: 1.0,
  big_prob_base: 0.30, big_prob_per_stack: 0.001, big_prob_max: 1.0,
};
const BB = BOND && BOND.bb ? BOND.bb : OFFICIAL;
const N = (k) => (typeof BB[k] === 'number' ? BB[k] : OFFICIAL[k]);
const close = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} expected ${b}, got ${a}`);
const charIdsOf = (rec) => (rec.members ?? []).map((id) => (typeof id === 'string' ? (CHESS[id]?.charId ?? id) : id.charId));
const MOD = await import(new URL('../../server/sim/content/bonds/lethania.js', import.meta.url));
const needData = () => {
  assert.ok(BOND, 'data/bonds.json 里没有 lethaniaShip');
  assert.ok(BAR_REC && ENSEMBLE_REC, 'data/enemies.json 里没有 enemy_9025_aclts / enemy_9026_acltm（数据侧 task-12）');
};

// ---------------------------------------------------------------------------------------------------------------------
// A. 数据面

test('bonds.json: 3 人激活 / 6 人二档 / 核心盟约 / 图标与 id 与官方逐字一致', () => {
  needData();
  assert.equal(BOND.bondId, BOND_ID);
  assert.equal(BOND.name, '莱塔尼亚');
  assert.equal(BOND.isCore, true);
  assert.equal(BOND.countMode, 'BOARD');
  assert.deepEqual(BOND.thresholds, [3, 6]);
  assert.equal(BOND.iconId ?? BOND.icon, 'icon_lethaniaShip');
});

test('bonds.json: 黑板键齐全，取值与官方 effectBuffs 一致', () => {
  needData();
  for (const key of Object.keys(OFFICIAL)) {
    assert.equal(typeof BOND.bb[key], 'number', `bb.${key} 缺失`);
    close(BOND.bb[key], OFFICIAL[key], 1e-6, `bb.${key}`);
  }
});

test('bonds.json: 成员就是官方那 10 名干员；召唤物是官方敌人记录（不是 tokens.json 的 token）', () => {
  needData();
  const want = [
    ['地灵', 'char_183_skgoat'], ['折光', 'char_499_kaitou'], ['复奏', 'char_4031_liesel'], ['车尔尼', 'char_4047_pianst'],
    ['卡涅利安', 'char_426_billro'], ['黑键', 'char_4046_ebnhlz'], ['艾雅法拉', 'char_180_amgoat'],
    ['纯烬艾雅法拉', 'char_1016_agoat2'], ['薇薇安娜', 'char_4098_vvana'], ['锏', 'char_4116_blkkgt'],
  ];
  assert.deepEqual(charIdsOf(BOND).slice().sort(), want.map((w) => w[1]).sort());
  // 召唤物的面板/天赋来自敌人记录
  assert.equal(BAR_REC.name, '“一个小节”');
  assert.equal(BAR_REC.stats.blockCnt, 1);
  assert.equal(ENSEMBLE_REC.name, '“一个乐部”');
  assert.equal(ENSEMBLE_REC.stats.blockCnt, 2);
  assert.equal(ENSEMBLE_REC.applyWay, 'RANGED');
  assert.equal(BAR_REC.talents.bb['Bleeding.hp_ratio'], 0.1);
  assert.equal(ENSEMBLE_REC.talents.bb['Aura.base_attack_speed'], 20);
  assert.equal(ENSEMBLE_REC.talents.bb['Aura.stackStep'], 10);
});

// ---------------------------------------------------------------------------------------------------------------------
// B. 战斗面

/** 成员的可打范围：身前 2 列、上下各 1 行（覆盖死亡点用）。 */
const RANGE = [[0, 0], [0, 1], [0, 2], [-1, 0], [-1, 1], [-1, 2], [1, 0], [1, 1], [1, 2]];
const op = (id, extra = {}) => chessRec({
  id, bonds: [BOND_ID], profession: 'WARRIOR', skill: null, rangeGrid: RANGE, ...extra,
  stats: { atk: 1000, maxHp: 10000, def: 0, res: 0, blockCnt: 2, ...(extra.stats || {}) },
});
const dummy = enemyRec({ key: 'e_dummy', hp: 1e8, speed: 0, def: 0, res: 0 });
/** 6 个互不抢格的成员位；它们身前 2 格覆盖第 11 行。 */
const MEMBER_TILES = [[12, 2], [12, 3], [12, 4], [12, 5], [12, 6], [12, 7]];
/** 死亡点：第 11 行，落在 0 号成员的射程里。 */
const DEATH = [11, 3];
const B = (count, layers = 0) => ({ count, active: count >= 3, tier: count >= 6 ? 2 : count >= 3 ? 1 : 0, layers });
/** 「覆盖整片战场」的射程（上限测试用：别让「没地方站」先于上限卡住）。 */
const WIDE = [];
for (let dr = -4; dr <= 4; dr++) for (let dc = 0; dc <= 16; dc++) WIDE.push([dr, dc]);

function field({ members = 3, layers = 0, enemies = [], active = null, wide = false, openRows = null, rect = null } = {}) {
  const chess = {};
  const units = [];
  for (let i = 0; i < Math.max(members, 1); i++) {
    const id = `lt${i}_a`;
    chess[id] = op(id, wide ? { rangeGrid: WIDE } : {});
    units.push({ chessId: id, row: MEMBER_TILES[i][0], col: MEMBER_TILES[i][1] });
  }
  const h = makeBattle({
    defs: { chess, enemies: { e_dummy: dummy } },
    units,
    bonds: { [BOND_ID]: active === null ? B(members, layers) : { ...B(members, layers), active } },
    enemies,
    hooks: [...ALL_HOOKS, 'hpDamage', 'beforeAttack'],
    captureNoisy: true,
    ...(openRows ? { flat: { rows: openRows } } : {}),
    ...(rect ? { rect } : {}),
    timeLimit: 120, autoFinish: false, seed: 17,
    flags: { dpPerSec: 0, dpMax: 999 },
  });
  h.step(1);
  return h;
}

const ally = (h, id) => h.b.allyUnits.find((u) => u.defId === id) ?? null;
const summons = (h) => MOD.lethaniaSummons(h.b, 'p1');
const withRoll = (value, fn) => {
  MOD.deps.roll = typeof value === 'function' ? value : () => value;
  try { return fn(); } finally { MOD.deps.roll = null; }
};
/** 在 pos 刷一个假人，让 killer 把它打死（死亡位置 = pos）。 */
function killAt(h, pos = DEATH, killerId = 'lt0_a') {
  const e = h.spawn('e_dummy', { pos });
  assert.ok(e, '假人应刷出来');
  h.b.dealDamage(ally(h, killerId), e, { amount: 1e9, type: 'true', canDodge: false });
  assert.equal(e.alive, false, '假人应被击倒');
  return e;
}

test('① 一档：成员攻击力 +(atk_base + atk_per_stack×层数)，召唤物另有一份随层数刷新的加成', () => {
  needData();
  const h = field({ members: 3, layers: 0 });
  close(ally(h, 'lt0_a').s.atk, 1000 * (1 + N('atk_base')), 1e-9, '0 层');
  const hi = field({ members: 3, layers: 10 });
  close(ally(hi, 'lt0_a').s.atk, 1000 * (1 + N('atk_base') + N('atk_per_stack') * 10), 1e-9, '10 层');
});

test('② 敌方单位被击倒 → 在死亡格本身召出官方小节（连续坐标，不挑低地）', () => {
  needData();
  const h = field({ members: 3 });
  killAt(h, DEATH);
  const list = summons(h);
  assert.equal(list.length, 1, '一次击杀 = 一个小节');
  const s = list[0];
  assert.equal(s.defId, BAR, '一档只召唤小节');
  assert.equal(s.mem.lethaniaSummon, BOND_ID, '用 mem 标记挑出来（不靠 defId 白名单）');
  // 上游 0.4.0 的落点规则：**死亡格本身**，不挑低地、不让位给同格的干员 / 倒地单位
  assert.deepEqual([s.tileR, s.tileC], [DEATH[0], DEATH[1]], '落在死亡格');
  close(s.x, DEATH[1], 1e-9, 'x = 死亡格列心');
  close(s.y, DEATH[0], 1e-9, 'y = 死亡格行心');
  // 面板来自敌人记录
  close(s.s.maxHp, BAR_REC.stats.maxHp, 1e-9, '生命上限');
  close(s.base.atk, BAR_REC.stats.atk, 1e-9, '原始攻击力来自敌人记录');
  close(s.s.atk, BAR_REC.stats.atk * (1 + N('atk_base') + N('atk_per_stack') * 0), 1e-9, '结算攻击力再乘上 summoned 加成（0 层 = atk_base）');
  assert.equal(s.s.blockCnt, 1, '小节阻挡 1');
  checkInvariants(h.b);
});

test('② 召唤条件：不按射程过滤 —— 射程外的击杀照样召唤（与官方描述 / 上游 0.4.0 一致）', () => {
  needData();
  const h = field({ members: 3 });
  killAt(h, [11, 9]); // 第 11 行第 9 列，没有成员覆盖 —— 旧实现会在这里一个都不召
  assert.equal(summons(h).length, 1, '射程外也要召唤');
  assert.deepEqual([summons(h)[0].tileR, summons(h)[0].tileC], [11, 9], '落在死亡格');
});

test('② 上限：小节 + 乐部合计，一档 summon_cnt_max_1（10 个）；六人档 summon_cnt_max_2（20 个）', () => {
  needData();
  // 上限判在「召唤物还活着」的个数上。要让 20 个都站得下：把第 6–8 / 13 行也铺成低地，
  // 并把战场 rect 放大（normal 场默认 rect 只有第 9–12 行 × 第 0–10 列，装不下 20 个召唤物）
  const openRows = { 6: 'r'.repeat(21), 7: 'r'.repeat(21), 8: 'r'.repeat(21), 13: 'r'.repeat(21) };
  const rect = { r0: 6, r1: 13, c0: 0, c1: 12 };
  const spots = [[9, 3], [9, 5], [9, 7], [10, 3], [10, 5], [10, 7], [11, 3], [11, 5], [11, 7], [9, 4], [10, 4], [11, 4],
    [9, 6], [10, 6], [11, 6], [9, 8], [10, 8], [11, 8], [9, 2], [10, 2], [11, 2], [9, 9]];
  const three = field({ members: 3, wide: true, openRows, rect });
  for (let i = 0; i < 14; i++) killAt(three, spots[i % spots.length]);
  assert.equal(summons(three).length, N('summon_cnt_max_1'), '一档 10 个封顶');
  const six = field({ members: 6, wide: true, openRows, rect });
  for (let i = 0; i < 24; i++) killAt(six, spots[i % spots.length]);
  assert.equal(summons(six).length, N('summon_cnt_max_2'), '六人档 20 个封顶');
});

test('③ 走位：召唤物 BFS 找路走向最近的敌人（坐标连续，速度 = moveSpeed × MOVE_SCALE）', () => {
  needData();
  const h = field({ members: 3, enemies: [{ key: 'e_dummy', time: 0, pos: [11, 8] }] });
  killAt(h, DEATH); // 先召出一个小节（近处那个假人 1e8 血不会死）
  const s = summons(h)[0];
  assert.ok(s, '应召出小节');
  // 远处的假人在 (11,8)：小节会朝它走
  const far = h.b.units.find((u) => u.side === 'enemy' && u.alive);
  assert.ok(far, '远处的假人还在');
  const d0 = Math.abs(s.tileR - Math.round(far.y)) + Math.abs(s.tileC - Math.round(far.x));
  const t0 = [s.tileR, s.tileC];
  h.run(3.2);
  const d1 = Math.abs(s.tileR - Math.round(far.y)) + Math.abs(s.tileC - Math.round(far.x));
  assert.ok(d1 < d0, `应向敌人靠近（${d0} → ${d1}）`);
  assert.notDeepEqual([s.tileR, s.tileC], t0, '格子变了');
  // 走位确实发生了（格子变了），但它是**不占部署位**的连续实体：脚下那格不记它；
  // 推进是连续的（x/y 跟着变），不是「每 0.25 秒瞬移到下一格格心」。
  assert.ok(Math.abs(s.tileR - t0[0]) + Math.abs(s.tileC - t0[1]) >= 1);
  // 上游 0.4.0 的通道：spawnToken + mem.lethaniaPursuit，不写 _occ（不再是本树早先的 body-mobile）。
  assert.equal(s.mem.lethaniaPursuit, true, '追击型 token（spawnToken 的 lethaniaPursuit）');
  assert.equal(h.b._lethaniaPursuers, true, 'blocking.js 的追击者扫描已开');
  assert.notEqual(h.b.unitAt(s.tileR, s.tileC), s, '部署位表里没有它（它不占格）');
  assert.equal(h.b.unitAt(t0[0], t0[1]), null, '离开的旧格子本来就是空的');
});

test('③ 同格共存：召唤物可以和干员站在同一格（不占部署位），两者都还在场', () => {
  needData();
  const h = field({ members: 3 });
  // 死亡点就是干员 lt1 蹲着的 (12,3)：召唤物就地生成，与干员同格
  killAt(h, [12, 3]);
  const s = summons(h)[0];
  assert.ok(s, '应召出小节');
  assert.deepEqual([s.tileR, s.tileC], [12, 3], '生成在死亡点本身（不再退到旁边空格）');
  const owner = ally(h, 'lt1_a');
  assert.ok(owner && owner.alive && owner.deployed, '干员还在原位');
  assert.equal(h.b.unitAt(12, 3), owner, '部署位表记的是干员，不是召唤物');
  // 上游通道：召唤物走 spawnToken + lethaniaPursuit，**不**写 _occ，所以和干员同格是合法的。
  assert.equal(s.mem.lethaniaPursuit, true, '追击型 token');
  assert.notEqual(h.b.unitAt(12, 3), s, '部署位表里没有召唤物');
  // 干员还能正常攻击 / 挨打，召唤物也一样（同格不等于互相踩掉）
  h.step(2);
  assert.ok(owner.alive && s.alive);
});

test('③ 阻挡：小节挡 1 个、乐部挡 2 个（blockCnt 来自敌人记录）', () => {
  needData();
  const h = field({ members: 6 });
  withRoll(() => 0, () => killAt(h, DEATH)); // 六人档 + roll 0 → 乐部
  const big = summons(h)[0];
  assert.equal(big.defId, ENSEMBLE);
  // 两个假人贴着乐部（接触判定是 0.7071 格内）。它们离乐部比离任何干员都近 —— 官方阻挡是「最近者得」，
  // 所以两个都该记在乐部头上（放在第 11 行上方，离第 12 行的干员 > 0.7071）
  const a = h.spawn('e_dummy', { pos: [big.tileR - 0.3, big.tileC] });
  const b2 = h.spawn('e_dummy', { pos: [big.tileR - 0.2, big.tileC + 0.3] });
  h.step(2);
  const blocked = big.blocking.length;
  assert.ok(blocked >= 1, `乐部应挡到敌人（实际 ${blocked}）`);
  assert.ok(blocked <= 2, '乐部最多挡 2 个');
  for (const e of [a, b2]) if (e.blockedBy) assert.equal(e.blockedBy, big);
});

test('④ 自身流失：每 Bleeding.interval 秒损失 maxHp × Bleeding.hp_ratio（true、无来源）', () => {
  needData();
  const h = field({ members: 3 });
  killAt(h, DEATH);
  const s = summons(h)[0];
  const hp0 = s.hp;
  const per = s.s.maxHp * BAR_REC.talents.bb['Bleeding.hp_ratio'];
  h.run(2.6);
  const lost = hp0 - s.hp;
  assert.ok(lost >= per * 2 * 0.9, `2.6 秒至少掉两跳（实际 ${lost} / 每跳 ${per}）`);
  const ticks = h.hooksOf('damaged').filter((c) => c.target === s && (c.dmg?.tags ?? []).includes('bond:lethania'));
  assert.ok(ticks.length >= 2, '流失走 dealDamage（带 bond tag）');
  for (const c of ticks) {
    assert.equal(c.type, 'true', 'true 伤害');
    close(c.amount, per, 0.02, '每跳 = maxHp × hp_ratio');
  }
});

test('⑤ 乐部：第 4 次攻击改 2 连击（(stats.attacks + 1) % 4 === 0），其余次 1 击', () => {
  needData();
  const h = field({ members: 6, enemies: [{ key: 'e_dummy', time: 0, pos: [10, 3] }] });
  withRoll(() => 0, () => killAt(h, DEATH));
  const big = summons(h)[0];
  assert.equal(big.defId, ENSEMBLE);
  const hits = [];
  h.b.on('beforeAttack', (c) => { if (c.attacker === big) hits.push(c.profile?.hits ?? 1); });
  // 乐部每秒流失 10% 生命，10 秒就死；这条测的是攻击节奏，所以把它按回满血（只在本测试里）
  h.b.on('tick', () => { if (big.alive) big.hp = big.s.maxHp; });
  h.run(30);
  assert.ok(hits.length >= 4, `乐部应至少攻击 4 次（实际 ${hits.length}）`);
  for (let i = 0; i < Math.min(hits.length, 8); i++) {
    const expect2 = (i + 1) % 4 === 0;
    assert.equal(hits[i], expect2 ? 2 : 1, `第 ${i + 1} 次攻击`);
  }
});

test('⑥ 乐部光环：在场时【莱塔尼亚】干员攻速 +(Aura.base_attack_speed + per×floor(层数/stackStep))，离场即撤', () => {
  needData();
  const h = field({ members: 6, layers: 20 });
  const base = ally(h, 'lt0_a').s.aspd;
  withRoll(() => 0, () => killAt(h, DEATH));
  const big = summons(h)[0];
  assert.equal(big.defId, ENSEMBLE);
  const tal = ENSEMBLE_REC.talents.bb;
  const steps = Math.floor(20 / tal['Aura.stackStep']);
  const want = tal['Aura.base_attack_speed'] + tal['Aura.attack_speed_per_stack'] * steps;
  h.step(1);
  close(ally(h, 'lt0_a').s.aspd, base + want, 1e-9, '乐部在场 → 攻速加成');
  h.b.kill(big, null); // 乐部离场
  h.step(1);
  close(ally(h, 'lt0_a').s.aspd, base, 1e-9, '离场即撤');
});

test('⑦ 攻击力随层数刷新（不是生成时快照）：叠层后召唤物的加成跟着变', () => {
  needData();
  const h = field({ members: 3, layers: 0 });
  killAt(h, DEATH);
  const s = summons(h)[0];
  // 上游 0.4.0：召唤物与成员共用同一个 buff key，靠 layerGain 重算（不再是独立的 summoned 定时刷新）
  const buff = () => s.findBuff('bond:lethania');
  const at = (b) => (b && b.mods ? b.mods.atkPct : 0);
  close(at(buff()), N('atk_base') + N('atk_per_stack') * 0, 1e-9, '0 层');
  h.b.addLayers('p1', BOND_ID, 20, 'test');
  h.run(0.1);
  close(at(buff()), N('atk_base') + N('atk_per_stack') * 20, 1e-9, '20 层后：加成确实抬高了');
});

test('⑧ 六人档：我方干员被击倒也召唤；一档不召唤', () => {
  needData();
  // 上游 0.4.0 不按射程过滤，所以这一条与位置无关
  const six = field({ members: 6 });
  withRoll(0.999, () => six.b.kill(ally(six, 'lt1_a'), null));
  assert.equal(summons(six).length, 1, '六人档：阵亡额外召唤');
  const three = field({ members: 3 });
  withRoll(0.999, () => three.b.kill(ally(three, 'lt1_a'), null));
  assert.equal(summons(three).length, 0, '一档没有这条');
});

test('⑨ 不参与「场上干员」统计：召唤物是 token，不是干员；但**吃**① 的成员 buff（上游 0.4.0）', () => {
  needData();
  const h = field({ members: 3 });
  killAt(h, DEATH);
  const s = summons(h)[0];
  assert.equal(s.kind, 'token', '它是 token（要挡人、要挨打）');
  assert.equal(s.mem.lethaniaSummon, BOND_ID);
  // 官方描述：「【莱塔尼亚】干员**和召唤物**攻击力提升」—— 上游 0.4.0 的 apply() 显式给两个 token defId 也挂同一个 buff。
  const own = s.findBuff('bond:lethania');
  assert.ok(own, '召唤物与成员共用 ① 的 buff');
  close(own.mods.atkPct, N('atk_base') + N('atk_per_stack') * 0, 1e-9, '0 层');
  const ops = h.b.allyUnits.filter((u) => u.kind === 'op');
  assert.ok(!ops.includes(s), '不是干员');
  const bondMembers = h.b.allyUnits.filter((u) => u.kind === 'op' && u.ownerId === 'p1');
  assert.equal(bondMembers.length, 3, '干员列表仍是 3 名');
});

test('盟约未激活时不召唤任何东西', () => {
  needData();
  const h = field({ members: 3, active: false });
  killAt(h, DEATH);
  assert.equal(summons(h).length, 0);
});
