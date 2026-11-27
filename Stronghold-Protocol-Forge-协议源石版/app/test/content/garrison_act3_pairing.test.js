// test/content/garrison_act3_pairing.test.js — act3 那一批「有数据、没实现」的战斗侧特质（0.19.67）。
//
// 这一轮补的六条 effectKey 分两类，测试也按两类写：
//   ① 配对通道 garrison_trigger_buff（170 → 171 再部署时间 / 223 → 224 召唤整备区），只在被击倒那一刻跑一次；
//   ② 独立被动（368 再部署光环 / 350·351 元素爆发加层 / 358 击倒召唤加层 / 417 加层增幅）。
// 星极 garrison_399（NONE，「只需两名即可合成精锐」）不在这里：它是备战侧的合成份数，
// 由 data/config.json 的 economy.mergeCountOverrides.chess_char_2_85_a = 2 实现（tools/diy-slots-act3.mjs）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, enemyRec } from '../helpers/battleHarness.js';
import { getData } from '../../server/data.js';

const D = getData({ log: { warn() {}, error() {}, info() {} } });
const GR = (gid) => D.garrisons[gid];
const rec = (id, garrisonIds, o = {}) => ({ ...chessRec({ id, ...o }), garrisonIds });
const dummy = (o = {}) => ({ ...enemyRec({ key: 'e_dummy', hp: 1e7, speed: 0, ...o }), tags: o.tags ?? [] });
const B = (layers = 0) => ({ count: 3, active: true, tier: 1, layers });
const gains = (h, pid = 'p1') => h.result().perPlayer[pid].layerGains;

/** 一名持有若干特质的人 + 一个可选的整备区条目。 */
function field({ holders, reserve = null, bonds, enemies = [], extraChess = {} }) {
  const chess = { ...extraChess };
  for (const h of holders) chess[h.id] = rec(h.id, h.g ?? [], { bonds: h.bonds ?? [] });
  const players = [{
    playerId: 'p1', seat: 0, side: 'L', colOffset: 0,
    units: holders.map((h, i) => ({ uid: i + 1, kind: 'chess', chessId: h.id, row: h.row ?? 10, col: h.col ?? 4 })),
    bonds,
    ...(reserve ? { reserve } : {}),
  }];
  const h = makeBattle({ defs: { chess, enemies: { e_dummy: dummy() } }, bonds, players, enemies, autoFinish: false, timeLimit: 400 });
  h.step(0.2);
  return h;
}

// ---------------------------------------------------------------------------------------------------------------------
// 数据面：这六条 key 现在都真有 handler，且配对关系指得对

test('数据面：六条 act3 的 effectKey 都能在战斗里派发，配对键互相指得对', () => {
  for (const gid of ['garrison_171_a', 'garrison_224_a']) {
    assert.equal(GR(gid).eventType, 'IN_BATTLE', gid);
    assert.match(GR(gid).effectKey, /^act3autochess_gar_effect_/, gid);
  }
  // 配对：170 → 171、223 → 224（bbStr 里的两个键一起指过去）
  for (const [from, to] of [['garrison_170_a', 'garrison_171_a'], ['garrison_170_b', 'garrison_171_b'],
    ['garrison_223_a', 'garrison_224_a'], ['garrison_223_b', 'garrison_224_b']]) {
    assert.equal(GR(from).bbStr.garrison_trigger_buff_garrison_key, to, from);
    assert.equal(GR(from).bbStr.garrison_trigger_buff_key, GR(to).effectKey, `${from} → ${to} 的 key`);
  }
  // 星极那条是备战侧的合成份数，不是战斗特质
  assert.equal(GR('garrison_399_a').effectKey, 'NONE');
  assert.equal(D.config.economy.mergeCountOverrides.chess_char_2_85_a, 2, '星极两份合成精锐');
});
// ---------------------------------------------------------------------------------------------------------------------
// ① 配对通道

test('历阵锐枪芬 170 → 171：被击倒时整备区/倒地干员的再部署时间 -30%（精锐 -60%）,且幂等', () => {
  for (const [gid, mul] of [['garrison_170_a', 0.7], ['garrison_170_b', 0.4]]) {
    const pair = gid.endsWith('_b') ? 'garrison_171_b' : 'garrison_171_a';
    const h = field({
      holders: [{ id: 'fen', g: [gid, pair], bonds: ['kazimierzShip'], row: 10, col: 4 }],
      bonds: { kazimierzShip: B(100) },
    });
    const fen = h.unit('fen');
    const before = fen.persist.redeployMul;
    assert.equal(before, 1, `${gid}: 装上来的那一刻什么都不做（不是常驻被动）`);
    h.b.dealDamage(null, fen, { amount: 1e9, type: 'true' });
    h.step(0.2);
    assert.equal(fen.persist.redeployMul, mul, `${gid}: 再部署时间 ×${mul}`);
    // 同一条计时器只被砍一次：`death` 与 `deploy` 都会重算，重复必须是幂等的
    h.b.emit('death', { unit: fen, reason: 'killed' });
    assert.equal(fen.persist.redeployMul, mul, `${gid}: 重复触发不叠乘`);
    assert.ok(Math.abs((fen.respawnAt - fen.deathAt) - fen.base.respawnTime * mul) < 1e-6, `${gid}: 那条计时器按新倍率`);
  }
});

test('历阵锐枪芬 223 → 224：被击倒时召唤整备区的一名【卡西米尔】干员上场（最右侧优先）', () => {
  const h = field({
    holders: [{ id: 'fen', g: ['garrison_223_a', 'garrison_224_a'], bonds: ['kazimierzShip'], row: 10, col: 4 }],
    bonds: { kazimierzShip: B(100) },
    reserve: [
      { uid: 901, chessId: 'bench_kaz', dir: 'RIGHT' },
      { uid: 902, chessId: 'bench_other', dir: 'RIGHT' },
      { uid: 903, chessId: 'bench_kaz2', dir: 'RIGHT' },
    ],
    extraChess: {
      bench_kaz: rec('bench_kaz', [], { bonds: ['kazimierzShip'] }),
      bench_other: rec('bench_other', [], { bonds: ['suntShip'] }),
      bench_kaz2: rec('bench_kaz2', [], { bonds: ['kazimierzShip'] }),
    },
  });
  // 三条整备区条目里两个是卡西米尔成员：取**最右**的那个（903 = bench_kaz2）
  const fen = h.unit('fen');
  h.b.dealDamage(null, fen, { amount: 1e9, type: 'true' });
  h.step(0.2);
  const summoned = h.b.allyUnits.filter((u) => u.defId.startsWith('bench_'));
  assert.equal(summoned.length, 1, '只召唤一名');
  assert.equal(summoned[0].defId, 'bench_kaz2', '最右侧的那名卡西米尔成员');
  assert.equal(h.b.getPlayer('p1').input.reserve.length, 2, '召过的从整备区划掉，不会被召第二次');
});

test('224 没有【卡西米尔】成员可召时什么都不做（被击倒照常）', () => {
  const h = field({
    holders: [{ id: 'fen', g: ['garrison_223_a', 'garrison_224_a'], bonds: ['kazimierzShip'] }],
    bonds: { kazimierzShip: B(100) },
    reserve: [{ uid: 901, chessId: 'bench_other', dir: 'RIGHT' }],
    extraChess: { bench_other: rec('bench_other', [], { bonds: ['suntShip'] }) },
  });
  h.b.dealDamage(null, h.unit('fen'), { amount: 1e9, type: 'true' });
  h.step(0.2);
  assert.equal(h.b.allyUnits.filter((u) => u.defId.startsWith('bench_')).length, 0);
  assert.equal(h.b.getPlayer('p1').input.reserve.length, 1, '没召就不动整备区');
});
// ---------------------------------------------------------------------------------------------------------------------
// ② 独立被动

test('远牙 368：攻击范围内 + 整备区（= 倒地等再部署）干员的再部署时间 -3 秒（精锐 -6 秒）', () => {
  for (const [gid, sec] of [['garrison_368_a', 3], ['garrison_368_b', 6]]) {
    const h = field({
      holders: [
        { id: 'far', g: [gid], bonds: ['kazimierzShip'], row: 10, col: 4 },
        { id: 'mate', bonds: ['kazimierzShip'], row: 10, col: 5 },
      ],
      bonds: { kazimierzShip: B(0) },
    });
    const mate = h.unit('mate');
    const base = mate.base.respawnTime;
    // 光环在 install 时就生效（不是被击倒那一刻）：写进 persist.redeployMul
    assert.ok(Math.abs(mate.persist.redeployMul - (1 - sec / base)) < 1e-9, `${gid}: ×${(1 - sec / base).toFixed(3)}`);
    h.b.dealDamage(null, mate, { amount: 1e9, type: 'true' });
    h.step(0.2);
    // 「-N 秒」= 计时器比基准短 N 秒，且**不因为 death / deploy 各重算一次而吃两遍**
    const room = mate.respawnAt - mate.deathAt;
    assert.ok(Math.abs(room - (base - sec)) < 1e-6, `${gid}: 计时器 ${room.toFixed(2)} ≈ ${base - sec}`);
  }
});

test('远牙 368：攻击范围外的人不受影响（只影响范围内与整备区）', () => {
  const h = field({
    holders: [
      { id: 'far', g: ['garrison_368_a'], bonds: ['kazimierzShip'], row: 10, col: 4 },
      { id: 'faraway', bonds: ['kazimierzShip'], row: 12, col: 9 },
    ],
    bonds: { kazimierzShip: B(0) },
  });
  const far = h.unit('faraway');
  // 远牙的射程是 [[0,0],[0,1]]（朝右），(12,9) 够不到 —— 但「整备区」那半句讲的是**倒地**的人，
  // 所以现在还在场上的他要等下台那一次才吃到；在场期间倍率不动。
  assert.equal(far.persist.redeployMul, 1, '还在场上、又不在射程内 ⇒ 不砍');
});

test('余 350 / 烛煌 351：敌人触发元素损伤爆发 → 已激活盟约层数 +1（精锐 +2），按 range/射程判范围', () => {
  // 351 是 bond_by_id（炎 / 维多利亚），没有 range_id ⇒ 按攻击范围
  const h = field({
    holders: [{ id: 'zh', g: ['garrison_351_a'], bonds: ['yanShip'], row: 10, col: 4 }],
    bonds: { yanShip: B(0), victoriaShip: B(0) },
  });
  const zh = h.unit('zh');
  const en = h.spawn('e_dummy', { pos: [10, 5] });
  h.step(0.1);
  h.b.emit('elementBurst', { source: zh, target: en, element: 'burn' });
  assert.deepEqual(gains(h), { yanShip: 1, victoriaShip: 1 }, '两个盟约各 +1');
  h.step(0.1);
  h.b.emit('elementBurst', { source: zh, target: en, element: 'burn' });
  assert.deepEqual(gains(h), { yanShip: 2, victoriaShip: 2 }, '再次爆发再 +1');
});

test('350 是 bond_self + range_id x-4（周围八格）：范围外的敌人爆发不加', () => {
  const h = field({
    holders: [{ id: 'yuu', g: ['garrison_350_a'], bonds: ['yanShip'], row: 10, col: 4 }],
    bonds: { yanShip: B(0) },
  });
  const yuu = h.unit('yuu');
  const near = h.spawn('e_dummy', { pos: [10, 5] });
  const far = h.spawn('e_dummy', { pos: [12, 9] });
  h.step(0.1);
  h.b.emit('elementBurst', { source: yuu, target: far, element: 'burn' });
  assert.deepEqual(gains(h), {}, '八格之外：不加');
  h.b.emit('elementBurst', { source: yuu, target: near, element: 'burn' });
  assert.deepEqual(gains(h), { yanShip: 1 }, '八格之内：+1');
});

test('耀骑士临光 358：被击倒时召唤整备区的【卡西米尔】【突袭】干员，自身与被召唤者各 +6（精锐 +12）', () => {
  const h = field({
    holders: [{ id: 'lc', g: ['garrison_358_a'], bonds: ['kazimierzShip'], row: 10, col: 4 }],
    bonds: { kazimierzShip: B(0), raidShip: B(0) },
    reserve: [{ uid: 901, chessId: 'bench_raid', dir: 'RIGHT' }],
    extraChess: { bench_raid: rec('bench_raid', [], { bonds: ['raidShip'] }) },
  });
  h.b.dealDamage(null, h.unit('lc'), { amount: 1e9, type: 'true' });
  h.step(0.2);
  assert.equal(h.b.allyUnits.filter((u) => u.defId === 'bench_raid').length, 1, '召唤出来了');
  // 自身（卡西米尔）+ 被召唤者（突袭）各 +6 —— 两个人的盟约各加各的
  assert.deepEqual(gains(h), { kazimierzShip: 6, raidShip: 6 });
});

test('阿米娅 417（由 416 发放）：卫戍能力加层时每次额外 +1（精锐 +2），且不计入那次的上限', () => {
  const h = field({
    holders: [{ id: 'ami', g: ['garrison_417_a', 'garrison_350_a'], bonds: ['yanShip'], row: 10, col: 4 }],
    bonds: { yanShip: B(0) },
  });
  const ami = h.unit('ami');
  const en = h.spawn('e_dummy', { pos: [10, 5] });
  h.step(0.1);
  h.b.emit('elementBurst', { source: ami, target: en, element: 'burn' });
  // 350 给 1 层，417 再加 1 ⇒ 2
  assert.deepEqual(gains(h), { yanShip: 2 });
});
