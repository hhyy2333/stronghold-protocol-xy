// test/content/kits_acrbot.test.js — 「“暴躁铁皮”」(chess_char_5_80) kit, ported verbatim from v0.4.0
// (业主 2026-11-17「全按4.0的来」). Real battles through the harness; numbers read from the operator's own
// blackboards (talents[0] 荒蛮之心 / talents[1] 酋长之威 / S1 大丑的愤怒).
//
// 2026-11-20 业主「让攻击范围内有敌人时会释放技能」：S1 的触发规则从官方重装行的 TAKE_DAMAGE（挨打才放）改成
// DEFAULT（基础策略 = 技力满 + 即将攻击 + 攻击范围内有敌人），走 tools/build-data.mjs 的 TRIGGER_DEVIATIONS，
// rawRule 仍记 TAKE_DAMAGE。最后一条用例就是这条规则的回归。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec, chessRec, checkInvariants } from '../helpers/battleHarness.js';
import { acquireTargets } from '../../server/sim/ai.js';
import { DATA } from '../match/harness.js';

const approx = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} ${a} ≉ ${b}`);
const dummy = (key = 'enemy_d', o = {}) => enemyRec({ key, hp: 2e7, speed: 0, def: 0, res: 0, ...o });
const mate = (id, o = {}) => chessRec({ id, skill: null, stats: { maxHp: 20000, atk: 0, def: 0, blockCnt: 0, ...(o.stats || {}) }, ...o });
const clean = (h) => { assert.deepEqual(h.b.errors.map((e) => `${e.label}: ${e.message}`), []); checkInvariants(h.b); };
const tal = (u, i) => (u.def.raw.talents || []).find((t) => t.index === i)?.bb ?? {};

test('tier-5 registry: 5_80 uses its own kit (never the generic one)', () => {
  for (const id of ['chess_char_5_80_a', 'chess_char_5_80_b']) {
    const h = makeBattle({ units: [{ chessId: id, row: 10, col: 5 }], autoFinish: false, timeLimit: 3 });
    h.step();
    assert.equal(h.unit(id).kit.generic, undefined, `${id} uses its own kit`);
  }
});

test('S1 大丑的愤怒 is wired: duration skill with ATK/HP/interval mods derived from its blackboard', () => {
  const h = makeBattle({ units: [{ chessId: 'chess_char_5_80_a', row: 10, col: 5 }], autoFinish: false, timeLimit: 3 });
  const u = h.unit('chess_char_5_80_a');
  const spec = u.kit.skill;
  const bb = u.def.skill.bb;
  assert.equal(spec.id, 'skchr_acrbot_1');
  assert.equal(spec.kind, 'duration');
  assert.equal(spec.duration, 20, 'duration comes from the data');
  approx(spec.mods.atkPct, bb.atk, 1e-9, 'atkPct');
  approx(spec.mods.hpPct, bb.max_hp, 1e-9, 'hpPct');
  assert.ok(spec.mods.batPct < 0, 'the interval shortens (base_attack_time is negative)');
  // 业主 2026-11-20「让攻击范围内有敌人时会释放技能」：重装那行 TAKE_DAMAGE 被 TRIGGER_DEVIATIONS 的
  // chess_char_5_80_a 改成 DEFAULT（基础策略），官方行留在 rawRule 里追溯。
  assert.equal(u.skill.rule, 'DEFAULT', 'the rule is the basic strategy (owner 2026-11-20)');
  const rec = DATA.chess['chess_char_5_80_a'].skills.find((s) => s.skillId === 'skchr_acrbot_1');
  assert.deepEqual([rec.trigger.rule, rec.trigger.rawRule], ['DEFAULT', 'TAKE_DAMAGE'], 'rawRule keeps the official 重装 row');
});

test('S1 大丑的愤怒: ATK +160 %, HP +60 %, shorter interval; stuns refused while it runs', () => {
  const h = makeBattle({
    defs: { enemies: { enemy_d: dummy() } },
    units: [{ chessId: 'chess_char_5_80_a', row: 10, col: 6 }],
    enemies: [{ key: 'enemy_d', pos: [10, 7] }], autoFinish: false, timeLimit: 60, seed: 3,
  });
  const u = h.unit('chess_char_5_80_a');
  h.run(0.2);
  const bb = u.def.skill.bb;
  const atk0 = u.s.atk, hp0 = u.s.maxHp, int0 = u.s.interval;
  // DEFAULT（业主 2026-11-20）：技力满 + 攻击范围内有敌人 ⇒ 即将攻击时自己开，不需要挨打。
  const taken0 = u.stats.taken;
  u.skill.gainSp(1000);
  assert.ok(h.runUntil(() => u.skill.active, 5), 'S1 runs on its own with an enemy in range');
  assert.equal(u.stats.taken, taken0, 'no damage was needed to open it');
  approx(u.s.atk, atk0 * (1 + bb.atk), 1e-9, 'ATK');
  approx(u.s.maxHp, hp0 * (1 + bb.max_hp), 1e-9, 'HP');
  assert.ok(u.s.interval < int0, `interval ${u.s.interval} < ${int0}`);
  // 免疫（v0.4.0 的 beforeStatus 钩子）：技能期间的异常状态被拒
  h.b.applyStatus(u, 'stun', { duration: 3, source: null });
  assert.equal(u.buffs.some((b) => b.status === 'stun'), false, 'stun refused while S1 runs');
  clean(h);
});


// 酋长之威第一句「同时攻击阻挡的所有敌人」（业主 2026-11-18 官方图鉴截图核对）。
// 这一条此前整个丢了：解包源的 description 少了那半句，kit 又只落了 block_cnt / ability_range_forward_extend
// 两个数值键 ⇒ 她实际是单体攻击。修法是把常驻标志挂在 kit.trait（players.js:260 resolveProfile）。
test('酋长之威：文本含「同时攻击阻挡的所有敌人」，且 profile 常驻 hitAllBlocked', () => {
  for (const id of ['chess_char_5_80_a', 'chess_char_5_80_b']) {
    const t1 = (DATA.chess[id].talents || []).find((t) => t.index === 1);
    assert.ok(t1.desc.includes('同时攻击阻挡的所有敌人'), `${id}: 天赋文本缺那半句`);
  }
  for (const id of ['chess_char_5_80_a', 'chess_char_5_80_b']) {
    const h = makeBattle({ units: [{ chessId: id, row: 10, col: 5 }], autoFinish: false, timeLimit: 3 });
    h.step();
    assert.equal(h.unit(id).profile.hitAllBlocked, true, `${id}: 常驻 hitAllBlocked`);
  }
});

test('酋长之威：一次挥击取「被阻挡的敌人」，上限是 blockCnt（不是单体）', () => {
  const h = makeBattle({
    defs: { enemies: { e1: dummy('e1'), e2: dummy('e2'), e3: dummy('e3'), e4: dummy('e4') } },
    units: [{ chessId: 'chess_char_5_80_a', row: 10, col: 6 }],
    enemies: [{ key: 'e1', pos: [10, 7] }, { key: 'e2', pos: [10, 8] }, { key: 'e3', pos: [9, 7] }, { key: 'e4', pos: [11, 7] }],
    autoFinish: false, timeLimit: 30, seed: 3,
  });
  const u = h.unit('chess_char_5_80_a');
  h.step(0.2);
  assert.equal(u.profile.hitAllBlocked, true);
  const withFlag = acquireTargets(h.b, u, { ...u.profile });
  assert.ok(withFlag.length >= 2, `hitAllBlocked 应取多个，实际 ${withFlag.length}`);
  const without = acquireTargets(h.b, u, { ...u.profile, hitAllBlocked: false, maxTargets: 1 });
  assert.equal(without.length, 1, '对照组：没有这个标志时只取 1 个');
  assert.ok(withFlag.length <= u.s.blockCnt, `上限是 blockCnt ${u.s.blockCnt}，实际 ${withFlag.length}`);
  clean(h);
});
test('酋长之威: block +N and range +N land as permanent mods (普通 1/1, 精锐 1/2)', () => {
  for (const [id, rangeUp] of [['chess_char_5_80_a', 1], ['chess_char_5_80_b', 2]]) {
    const h = makeBattle({ units: [{ chessId: id, row: 10, col: 5 }], autoFinish: false, timeLimit: 3 });
    h.step();
    const u = h.unit(id);
    const t1 = tal(u, 1);
    assert.equal(u.s.blockCnt, u.def.stats.blockCnt + Math.round(t1.block_cnt), `${id} block`);
    assert.equal(u.s.rangeExtend, rangeUp, `${id} range extend`);
    clean(h);
  }
});

test('荒蛮之心: on death, ATK x atk_scale arts splash inside projectile_range, stunned for stun seconds', () => {
  const h = makeBattle({
    defs: { enemies: { enemy_d: dummy() } },
    units: [{ chessId: 'chess_char_5_80_a', row: 10, col: 6 }],
    enemies: [{ key: 'enemy_d', pos: [10, 7] }], autoFinish: false, timeLimit: 60, seed: 3, hooks: ['death', 'damaged'],
  });
  const u = h.unit('chess_char_5_80_a');
  h.step(1);
  const t0 = tal(u, 0);
  const atk = u.s.atk;
  const foe = h.b.enemies.find((e) => e.alive);
  assert.ok(foe, 'an enemy exists');
  assert.ok(foe.tileR === u.tileR && Math.abs(foe.tileC - u.tileC) <= 2, 'the enemy is inside the splash radius');
  const hp0 = foe.hp;
  // 正规致死：走 dealDamage ⇒ battle.kill ⇒ death 钩子（reason 'killed'）
  h.b.dealDamage(foe, u, { amount: u.hp + 1000, type: 'true' });
  assert.equal(u.alive, false, 'she died');
  h.step(0.3);
  approx(hp0 - foe.hp, atk * (t0.atk_scale ?? 1), 1e-3, 'splash amount');
  assert.equal(foe.buffs.some((b) => b.status === 'stun'), true, 'stunned by the splash');
  clean(h);
});

test('S1 同时攻击敌方与我方: an ally inside her range is appended to the swing', () => {
  // 只断言 4.0 的接线：beforeAttack 钩子在技能期间把范围内的友方追加进 targets。
  // （完整的「友方真的掉血」还取决于她当回合是否正好挥击 —— 那是 ai 时序，不归这条用例管。）
  const h = makeBattle({
    defs: { enemies: { enemy_d: dummy() }, chess: { t_mate: mate('t_mate') } },
    units: [{ chessId: 'chess_char_5_80_a', row: 10, col: 6 }, { chessId: 't_mate', row: 10, col: 7 }],
    enemies: [{ key: 'enemy_d', pos: [10, 8] }], autoFinish: false, timeLimit: 60, seed: 3, hooks: ['beforeAttack'],
  });
  const u = h.unit('chess_char_5_80_a');
  const ally1 = h.unit('t_mate');
  h.run(0.2);
  u.skill.gainSp(1000);
  assert.ok(h.runUntil(() => u.skill.active, 5), 'S1 runs (DEFAULT, an enemy is in range)');
  // 友方在她的攻击范围内（rangeKeys 用 COLS 编码）
  assert.ok(u.rangeKeySet.has(ally1.tileR * 33 + ally1.tileC), 'the ally is inside her range');
  // 手工发一次 beforeAttack：钩子应把友方追加进去
  const foe = h.b.enemies.find((e) => e.alive);
  const ctx = { attacker: u, targets: [foe], isSkill: true, profile: {} };
  h.b.emit('beforeAttack', ctx);
  assert.ok(ctx.targets.includes(ally1), 'the friendly was appended to the swing');
  clean(h);
});

// ------------------------------------------------------------------------------------------------------------------
// 业主 2026-11-20「让攻击范围内有敌人时会释放技能」：S1 的规则从 TAKE_DAMAGE 改成 DEFAULT（基础策略）。
// 下面四条就是这条裁决的回归：有敌人才放、没敌人不放、不再需要挨打、敌人进来才开。

test('S1 触发规则 = DEFAULT 基础策略（rawRule 保留官方重装行的 TAKE_DAMAGE）', () => {
  for (const id of ['chess_char_5_80_a', 'chess_char_5_80_b']) {
    const rec = DATA.chess[id].skills.find((s) => s.skillId === 'skchr_acrbot_1');
    assert.deepEqual([rec.trigger.rule, rec.trigger.rawRule], ['DEFAULT', 'TAKE_DAMAGE'], id);
    const h = makeBattle({ units: [{ chessId: id, row: 10, col: 5 }], autoFinish: false, timeLimit: 3 });
    h.step();
    assert.equal(h.unit(id).skill.rule, 'DEFAULT', `${id}: 运行时规则`);
    clean(h);
  }
});

test('技力满 + 攻击范围内有敌人 ⇒ 自己开技；不需要挨打', () => {
  const h = makeBattle({
    defs: { enemies: { enemy_d: dummy() } },
    units: [{ chessId: 'chess_char_5_80_a', row: 10, col: 6 }],
    enemies: [{ key: 'enemy_d', pos: [10, 8] }], autoFinish: false, timeLimit: 60, seed: 3,
  });
  const u = h.unit('chess_char_5_80_a');
  h.run(0.2);
  const taken0 = u.stats.taken;
  u.skill.gainSp(1000);
  assert.equal(u.skill.ready, true, '技力已满');
  assert.ok(h.runUntil(() => u.skill.active, 5), '范围内有敌人 ⇒ 自己开（DEFAULT）');
  assert.equal(u.stats.taken, taken0, '整个开启过程没有受到任何伤害');
  clean(h);
});

test('空场（攻击范围内没有敌人）⇒ 技力满了也不开', () => {
  const h = makeBattle({ units: [{ chessId: 'chess_char_5_80_a', row: 10, col: 6 }], autoFinish: false, timeLimit: 60, seed: 3 });
  const u = h.unit('chess_char_5_80_a');
  h.run(0.2);
  u.skill.gainSp(1000);
  h.run(20);
  assert.equal(u.skill.charges, 1, '技力仍是满的');
  assert.equal(u.skill.activations, 0, '没有可攻击的敌人 ⇒ 一次都没放');
  clean(h);
});

test('DEFAULT 是「即将攻击 + 范围内有敌人」：敌人 2 s 后才出现，出现之前不开', () => {
  const h = makeBattle({
    defs: { enemies: { enemy_d: dummy() } },
    units: [{ chessId: 'chess_char_5_80_a', row: 10, col: 6 }],
    enemies: [{ key: 'enemy_d', pos: [10, 8], time: 2 }], autoFinish: false, timeLimit: 60, seed: 3,
  });
  const u = h.unit('chess_char_5_80_a');
  h.run(0.2);
  u.skill.gainSp(1000);
  h.run(1.5);
  assert.equal(u.skill.active, false, '还没有敌人 ⇒ 不开');
  assert.ok(h.runUntil(() => u.skill.active, 5), '敌人出现 ⇒ 开');
  clean(h);
});
