// test/sim/hex-stone-kjerag-laterano.test.js — 第 7 回合（盟约专属协议）两张卡的战斗半边：
// 谢拉格【冰雪消融】hex_kjerag_thaw（server/sim/content/hexcards/stone_kjerag_laterano.js installKjeragThaw）与
// 拉特兰【圣佑】hex_laterano_sanctuary（同文件 installLateranoSanctuary）。
//
// 驱动方式与 hexcards-armor.test.js 一致：真实 sim Battle（test/helpers/battleHarness.js 的 makeBattle / chessRec /
// enemyRec）+ 生产用的 `hexHooks(battle)` 手工安装，effect ref 按 server/match/hextech.js `addHexRef` 的形状手搓
// （`{ id:'hex:<id>', key:'hex:<id>', params:{ ...effect, hexId, rarity }, data:{ hexId, rarity }, battle:true }`），
// 所以本套件不依赖 content/hextech.js 的接线是否已经落地。`content: 'generic'` 让 installContent 不跑
// content/hextech.js 的 `install()`、也不装盟约内容（层数只当数据用），于是这些数字只可能来自被测模块。
//
// 覆盖（设计稿 §3.3 / §3.4 的每条关键路径，一条一个 test）：
//   冰雪消融：无卡无效果；寒冷命中 100%→130%、冻结命中 100%→260%；解除状态、+1 层、40% 减速 6 秒；
//             只有「攻击命中活着的敌人」才算（非攻击实例 / 链式附加 / 反伤 / 流失 / 元素损伤都不算）；
//             只认拥有者自己的【谢拉格】干员；75 层被动（含掉层撤销、layerGain 现场跨过阈值）；参数读卡面。
//   圣佑：无卡无效果；每消耗 1 颗弹药给所有在场己方【拉特兰】干员挂「自身 5% 最大生命」的护盾（同键累加、
//         被打掉后再加）；本场累计子弹量每 3 秒狙击一次（累计 ×325 物理、只挑活敌人、没有敌人时不发射、
//         发射**不清零** —— 与干员攻击范围无关，2026-11-04 修）；
//         致命伤害时仍有弹药 ⇒ 免死 + 清空弹药 + 1 层次数盾（下一发被吸收）；无弹药不免死；非【拉特兰】干员 /
//         别人的干员不免死；流失不免死；参数读卡面。
//   数据：data/hextech.json 里两张卡的记录与设计稿口径一致（Lead 接线用）。
//
// [ASSUMED]（模块头注释里有完整口径，这里是测试侧的断言口径）：
//   1. 「这次伤害提升至 130%/260%」按**最终伤害**的倍率读（DamageInfo 的 `mul`），所以断言的是「同样一发 100 点
//      伤害，命中带状态的目标结算成 130 / 260」，不是面板攻击力的变化。
//   2. 「≥75 层」判**当前层数**，掉回阈值以下要撤销被动（不是「本场曾经到过」）。
//   3. 圣佑的弹药护盾是各自最大生命上限的 5%，只算在场（活着 / 已部署 / 未隐匿）的己方【拉特兰】干员；同键累加、
//      被打空后从 0 重新累加。**每「颗」子弹各算一次**（不是每次 `ammoUsed` 事件一次）。
//   4. 狙击的累计数的是**真实消耗掉的子弹数**：引擎 / kit 的 `ammoUsed` 一发一条，「额外消耗 1 发」与免死清空的
//      弹药也各算一颗（2026-11-03 修：此前只算事件，实际掉 2 发只记 1 发，狙击伤害与护盾都少一半）。
//      场上没有活敌人时不发射、累计留着；**发射不清零**（2026-11-04 修：卡面写的是「本场战斗累计统计」，累计是
//      整个本场的 —— 此前每发清零，导致伤害只有最近 3 秒的子弹量、没有新子弹时整段没有狙击、敌人不在射程内时
//      完全无狙击伤害）。
//   5. 免死只认「受到伤害」：生命流失（`isHpLoss`）不免死；护盾是下一次受击才消耗。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBattle, chessRec, enemyRec } from '../helpers/battleHarness.js';
import { hexHooks } from '../../server/sim/content/hexcards/hooks.js';
import { installKjeragThaw, installLateranoSanctuary } from '../../server/sim/content/hexcards/stone_kjerag_laterano.js';
import { damageReport } from '../../server/sim/spec.js';
import { makeDamageInfo } from '../../server/sim/damage.js';
import { bondLayers } from '../../server/sim/content/support/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HEXTECH = JSON.parse(readFileSync(path.join(ROOT, 'data', 'hextech.json'), 'utf8'));

/** 设计稿 §3.3 与 2026-10-31 §3.2 的参数（卡面 effect 就是这一份；模块只读卡面）。 */
const KJ = Object.freeze({ layers: 1, coldMul: 130, frozenMul: 260, slowPct: 40, slowSec: 6, buffLayer: 75, atkPct: 50, hpPct: 50 });
const LA = Object.freeze({ shieldPct: 5, shieldHits: 1, aspd: 50, atkPct: 80, snipeEvery: 3, snipePerAmmo: 325 });

const CARD_KJ = 'hex_kjerag_thaw';
const CARD_LA = 'hex_laterano_sanctuary';
/** 75 层被动的 buff 键（与模块一致；掉层时按它撤销）。 */
const PASSIVE_KJ = 'hex:kjeragthaw';
/** 免死那 1 层次数盾的 buff 键。 */
const SHIELD_LA = 'hex:laterano:shield';
/** 每消耗 1 颗弹药给的护盾的 buff 键（同键累加）。 */
const SHIELD_AMMO = 'hex:laterano:ammoShield';
/** 狙击伤害的标签。 */
const SNIPE_TAG = 'hex:laterano:snipe';
/** 攻速 / 攻击力被动的 buff 键（与模块一致）。 */
const PASSIVE_LA = 'hex:laterano:stats';

/**
 * One playerEffects entry, the shape server/match/hextech.js addHexRef writes. `effect` overrides the design values
 * (a card whose record carries different numbers — the module must read them).
 */
function refOf(hexId, key, effect, rarity = 'prismatic') {
  const rec = HEXTECH.playerHexes[hexId];
  return {
    id: `hex:${hexId}`, key: `hex:${hexId}`,
    name: (rec && rec.name) || hexId, desc: (rec && rec.desc) || '', iconKind: 'hex', iconId: hexId,
    counter: null, battle: true,
    params: { [key]: { ...effect }, hexId, rarity: (rec && rec.rarity) || rarity },
    data: { hexId, rarity: (rec && rec.rarity) || rarity },
  };
}

/** 拉特兰的弹药技能：durationType AMMO ⇒ genericSkillSpec 给出 kind 'ammo'，激活时 ammoLeft = bb.ammo。 */
const AMMO_SKILL = Object.freeze({
  skillType: 'MANUAL', durationType: 'AMMO', duration: -1, spCost: 1, initSp: 0, maxChargeTime: 1,
  bb: { ammo: 3 }, trigger: { rule: 'DEFAULT' }, index: 1,
});

/** 谢拉格干员：0 防御，方便「同样一发 100 点伤害」的倍率断言。 */
const kjOp = (o = {}) => chessRec({
  id: 'test_kjerag', bonds: ['kjeragShip'],
  stats: { maxHp: 2000, atk: 500, def: 0, res: 0, blockCnt: 1, respawnTime: 20 }, skill: null, ...o,
});
/** 拉特兰干员：1000 生命 + 弹药技能（未激活时 ammoLeft = 0）。 */
const laOp = (o = {}) => chessRec({
  id: 'test_laterano', bonds: ['lateranoShip'], profession: 'SNIPER',
  stats: { maxHp: 1000, atk: 100, def: 0, res: 0, blockCnt: 1, respawnTime: 20 }, skill: AMMO_SKILL, ...o,
});
/** 不属于任何一个盟约的干员（同样带弹药技能，用来证明「是不是成员」才是判据，不是有没有弹药）。 */
const plainOp = (o = {}) => chessRec({
  id: 'test_plain', bonds: [],
  stats: { maxHp: 2000, atk: 100, def: 0, res: 0, blockCnt: 1, respawnTime: 20 }, skill: AMMO_SKILL, ...o,
});
/** 一个血厚、不动、不还手的敌人：整场安静，数字只来自测试自己打的那几发。 */
const dummy = () => enemyRec({ key: 'enemy_dummy', hp: 1000000, atk: 0, def: 0, speed: 0 });
/**
 * 指定弹药数的拉特兰干员：每次 `forceAttack` 扣 2 发（引擎 1 发 + 额外消耗 1 发），所以 `laAmmo(2n)` 正好打 n 次、
 * 累计 n 发，并且第 n 发之后技能自己结束。`spCost` 调高 ⇒ 技能打空后不会自己再开，`ammoUsed` 不会被自动攻击
 * 偷偷加上去（狙击用例要精确的累计数）。
 */
const laAmmo = (ammo) => laOp({ skill: { ...AMMO_SKILL, spCost: 999, bb: { ammo } } });

/** 盟约状态（战斗内加层的活数据：addLayers 只写已存在的 ps.bonds[bondId]）。 */
const bondsOf = (o = {}) => ({
  kjeragShip: { count: 2, active: true, tier: 1, layers: 0, ...(o.kjeragShip || {}) },
  lateranoShip: { count: 1, active: true, tier: 1, layers: 0, ...(o.lateranoShip || {}) },
});

/** 一个席位（多玩家场：seat 1 落在 +8 列外）。 */
const seat = (playerId, i, { effects = [], units = [], bonds = {} } = {}) => ({
  playerId, seat: i, side: 'L', colOffset: i === 0 ? 0 : 8, bonds, playerEffects: effects, units,
});
/** 棋盘上的一枚棋子。 */
const at = (uid, row, col, chessId) => ({ uid, kind: 'chess', chessId, row, col });

/** 一个安静的测试场（不自动结束；捕获我们关心的钩子）。`defs` / `enemies` 覆盖默认的棋子与出怪（狙击用例要换弹药数 / 多敌人）。 */
function field(players, {
  kind = 'normal',
  hooks = ['hit', 'fatal', 'ammoUsed', 'layerGain', 'battleStart', 'deploy'],
  defs = null,
  enemies = null,
} = {}) {
  return makeBattle({
    kind,
    content: 'generic',
    defs: defs ?? {
      chess: { test_kjerag: kjOp(), test_laterano: laOp(), test_plain: plainOp() },
      enemies: { enemy_dummy: dummy() },
    },
    players,
    enemies: enemies ?? [{ key: 'enemy_dummy', time: 0, route: 0 }],
    autoFinish: false,
    timeLimit: 30,
    captureNoisy: true,
    hooks,
  });
}

/** 全场干员。 */
const ops = (h) => h.battle.allyUnits.filter((u) => u && u.kind === 'op');
/** 场上的敌人。 */
const foes = (h) => h.battle.enemies.filter((e) => e && e.alive);
/** 一名玩家在某个盟约上的实时层数。 */
const layersOf = (h, pid, bond = 'kjeragShip') => bondLayers(h.battle, pid, bond);

/** 一发「攻击命中」实例（isAttack 真：普攻 / 技能覆盖的那次攻击；0 防御的敌人 ⇒ 最终伤害 = amount × mul）。 */
const attackHit = (h, u, foe, amount = 100, over = {}) => h.battle.dealDamage(u, foe, makeDamageInfo({ amount, type: 'phys', canDodge: false, isAttack: true, ...over }));

/** 本场所有「圣佑狙击」的伤害实例（hit 钩子的记录；干员的普通攻击不算）。 */
const snipeHits = (h) => h.hooksOf('hit').filter((c) => c && c.dmg && Array.isArray(c.dmg.tags) && c.dmg.tags.includes(SNIPE_TAG));
/**
 * 本场「圣佑狙击」**实际落地**的伤害合计（`damaged` 钩子里带狙击标签的实例的 `amount`，即减伤 / 护盾之后真正进 HP 的那一份；
 * 与 DamageInfo 的 `amount`（名义值）不是一回事）。
 */
const snipeDealt = (h) => h.hooksOf('damaged')
  .filter((c) => c && c.dmg && Array.isArray(c.dmg.tags) && c.dmg.tags.includes(SNIPE_TAG))
  .reduce((n, c) => n + (Number(c.amount) || 0), 0);

// =====================================================================================================================
// 冰雪消融 · 没有卡 / 没有状态

test('冰雪消融: 没有这张卡时不装任何 handler，寒冷命中照常结算、状态不被解除', () => {
  const h = field([seat('p1', 0, { effects: [], units: [at(1, 9, 6, 'test_kjerag')], bonds: bondsOf() })]);
  const inst = installKjeragThaw(hexHooks(h.battle));
  assert.equal(inst, 0, '没有卡 ⇒ install 返回 0');
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  h.battle.applyStatus(foe, 'cold', { duration: 3, source: u });
  const dealt = attackHit(h, u, foe);
  assert.equal(dealt, 100, '寒冷没有带来任何倍率');
  assert.ok(foe.findBuff('cold'), '寒冷还在');
  assert.equal(foe.findBuff('slow'), null, '没有减速');
  assert.equal(layersOf(h, 'p1'), 0, '没有加层');
  h.invariants();
});

test('冰雪消融: 敌人既没有寒冷也没有冻结时，命中什么都不发生', () => {
  const h = field([seat('p1', 0, { effects: [refOf(CARD_KJ, 'kjeragThaw', KJ)], units: [at(1, 9, 6, 'test_kjerag')], bonds: bondsOf() })]);
  const inst = installKjeragThaw(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  assert.equal(attackHit(h, u, foe), 100, '普通命中');
  assert.equal(layersOf(h, 'p1'), 0);
  assert.equal(foe.findBuff('slow'), null);
  assert.equal(inst.thaws, 0);
  h.invariants();
});

// =====================================================================================================================
// 冰雪消融 · 命中寒冷 / 冻结

test('冰雪消融: 命中寒冷的敌人 — 解除寒冷、+1 层谢拉格、这次伤害 130%、40% 减速 6 秒', () => {
  const h = field([seat('p1', 0, { effects: [refOf(CARD_KJ, 'kjeragThaw', KJ)], units: [at(1, 9, 6, 'test_kjerag')], bonds: bondsOf() })]);
  const inst = installKjeragThaw(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  assert.equal(attackHit(h, u, foe), 100, 'premise: 不带状态的同一发是 100');

  h.battle.applyStatus(foe, 'cold', { duration: 3, source: u });
  assert.ok(foe.findBuff('cold'), 'premise: 寒冷挂上了');
  const dealt = attackHit(h, u, foe);

  assert.equal(dealt, 130, '100 × 130% = 130（最终伤害倍率）');
  assert.equal(foe.findBuff('cold'), null, '寒冷被解除');
  assert.equal(layersOf(h, 'p1'), 1, '+1 层谢拉格');
  const slow = foe.findBuff('slow');
  assert.ok(slow, '施加了减速');
  assert.equal(slow.mods.moveMul, 0.6, '40% 减速 ⇒ 移速 ×0.6');
  assert.ok(Math.abs(slow.timeLeft - 6) < 1e-9, `持续 6 秒（实际 ${slow.timeLeft}）`);
  assert.equal(inst.thaws, 1, '一次消融');
  const gains = h.hooksOf('layerGain').filter((c) => c && c.bondId === 'kjeragShip');
  assert.equal(gains.length, 1, '加层走引擎的 layerGain 钩子');
  assert.equal(gains[0].n, 1, '一次 +1 层');
  assert.equal(gains[0].playerId, 'p1');
  assert.equal(gains[0].source, u, '来源是出手的干员');
  h.invariants();
});

test('冰雪消融: 命中冻结的敌人 — 解除冻结、这次伤害 260%（比寒冷更高的一档）', () => {
  const h = field([seat('p1', 0, { effects: [refOf(CARD_KJ, 'kjeragThaw', KJ)], units: [at(1, 9, 6, 'test_kjerag')], bonds: bondsOf() })]);
  const inst = installKjeragThaw(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  h.battle.applyStatus(foe, 'freeze', { duration: 3, source: u });
  assert.ok(foe.findBuff('freeze'), 'premise: 冻结挂上了');
  assert.equal(attackHit(h, u, foe), 260, '100 × 260% = 260');
  assert.equal(foe.findBuff('freeze'), null, '冻结被解除');
  assert.equal(foe.findBuff('cold'), null, '寒冷也没有残留');
  assert.equal(layersOf(h, 'p1'), 1);
  assert.ok(foe.findBuff('slow'), '减速照常施加');
  assert.equal(inst.thaws, 1);
  h.invariants();
});

test('冰雪消融: 连续两次命中两个带状态的敌人，各算各的一次（2 层 / 两次消融）', () => {
  const h = makeBattle({
    kind: 'normal',
    content: 'generic',
    defs: { chess: { test_kjerag: kjOp() }, enemies: { enemy_dummy: dummy() } },
    players: [seat('p1', 0, { effects: [refOf(CARD_KJ, 'kjeragThaw', KJ)], units: [at(1, 9, 6, 'test_kjerag')], bonds: bondsOf() })],
    enemies: [{ key: 'enemy_dummy', time: 0, route: 0, count: 2 }],
    autoFinish: false,
    timeLimit: 30,
    captureNoisy: true,
  });
  const inst = installKjeragThaw(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const [a, b] = foes(h);
  assert.equal(foes(h).length, 2, 'premise: 场上有两个敌人');
  h.battle.applyStatus(a, 'cold', { duration: 3, source: u });
  h.battle.applyStatus(b, 'freeze', { duration: 3, source: u });
  assert.equal(attackHit(h, u, a), 130);
  assert.equal(attackHit(h, u, b), 260);
  assert.equal(layersOf(h, 'p1'), 2, '两次命中 = 两次 +1 层');
  assert.equal(inst.thaws, 2);
  assert.equal(a.findBuff('cold'), null);
  assert.equal(b.findBuff('freeze'), null);
  h.invariants();
});

// =====================================================================================================================
// 冰雪消融 · 什么算「攻击命中」

test('冰雪消融: 不是攻击的伤害实例不算（非攻击 / 链式附加 / 反伤），状态与层数都不动', () => {
  const h = field([seat('p1', 0, { effects: [refOf(CARD_KJ, 'kjeragThaw', KJ)], units: [at(1, 9, 6, 'test_kjerag')], bonds: bondsOf() })]);
  const inst = installKjeragThaw(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];

  h.battle.applyStatus(foe, 'cold', { duration: 5, source: u });
  // 卡片伤害 / 持续伤害：isAttack 假
  assert.equal(attackHit(h, u, foe, 100, { isAttack: false }), 100, '非攻击实例不吃倍率');
  // 在另一次结算里打出来的附加伤害：dmg.chained（引擎自己打标记的同一字段）
  const chained = makeDamageInfo({ amount: 100, type: 'phys', canDodge: false, isAttack: true });
  chained.chained = true;
  assert.equal(h.battle.dealDamage(u, foe, chained), 100, '链式附加伤害不吃倍率');
  // 反伤 / 反击
  assert.equal(attackHit(h, u, foe, 100, { tags: ['counter'] }), 100, '反伤不吃倍率');
  assert.ok(foe.findBuff('cold'), '寒冷还在：一次都没有被解除');
  assert.equal(layersOf(h, 'p1'), 0, '一层都没加');
  assert.equal(inst.thaws, 0);
  h.invariants();
});

test('冰雪消融: 流失与元素损伤都不是「受到攻击」，不消融、不加层', () => {
  const h = field([seat('p1', 0, { effects: [refOf(CARD_KJ, 'kjeragThaw', KJ)], units: [at(1, 9, 6, 'test_kjerag')], bonds: bondsOf() })]);
  const inst = installKjeragThaw(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];

  h.battle.applyStatus(foe, 'cold', { duration: 5, source: u });
  h.battle.loseHp(foe, 100, { source: u });                                    // 流失：不走 hit 钩子
  h.battle.dealDamage(u, foe, { type: 'element', element: 'burn', amount: 100 }); // 元素损伤：灌槽，不是伤害
  assert.ok(foe.findBuff('cold'), '寒冷还在');
  assert.equal(layersOf(h, 'p1'), 0);
  assert.equal(inst.thaws, 0);
  h.invariants();
});

test('冰雪消融: 只认拥有者自己的【谢拉格】干员 — 自己的非谢拉格干员、别人的谢拉格干员都不算', () => {
  const h = field([
    seat('p1', 0, { effects: [refOf(CARD_KJ, 'kjeragThaw', KJ)], units: [at(1, 9, 6, 'test_plain')], bonds: bondsOf() }),
    seat('p2', 1, { effects: [], units: [at(2, 10, 6, 'test_kjerag')], bonds: bondsOf() }),
  ], { kind: 'unite' });
  const inst = installKjeragThaw(hexHooks(h.battle));
  h.run(1);
  const foe = foes(h)[0];
  const mine = ops(h).find((u) => u.ownerId === 'p1');
  const theirs = ops(h).find((u) => u.ownerId === 'p2');
  assert.equal(mine.defId, 'test_plain');
  assert.equal(theirs.defId, 'test_kjerag');

  // 自己的干员不是【谢拉格】成员
  h.battle.applyStatus(foe, 'cold', { duration: 5, source: mine });
  assert.equal(attackHit(h, mine, foe), 100, '非成员不吃倍率');
  assert.ok(foe.findBuff('cold'), '寒冷没被解除');
  // 别人的【谢拉格】干员不归这张卡管
  h.battle.removeStatus(foe, 'cold');
  h.battle.applyStatus(foe, 'cold', { duration: 5, source: theirs });
  assert.equal(attackHit(h, theirs, foe), 100, '别人的干员不吃倍率');
  assert.ok(foe.findBuff('cold'));
  assert.equal(layersOf(h, 'p1'), 0, 'p1 没有加层');
  assert.equal(layersOf(h, 'p2'), 0, 'p2 也没有');
  assert.equal(inst.thaws, 0);
  h.invariants();
});

test('冰雪消融: 数字读卡面 — coldMul 200 时同样的命中结算成 200', () => {
  const custom = refOf(CARD_KJ, 'kjeragThaw', { ...KJ, coldMul: 200 });
  const h = field([seat('p1', 0, { effects: [custom], units: [at(1, 9, 6, 'test_kjerag')], bonds: bondsOf() })]);
  installKjeragThaw(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  h.battle.applyStatus(foe, 'cold', { duration: 3, source: u });
  assert.equal(attackHit(h, u, foe), 200, '200% 从卡面读出来');
  h.invariants();
});

// =====================================================================================================================
// 冰雪消融 · 【谢拉格】≥ 75 层

test('冰雪消融: 谢拉格 ≥75 层时，谢拉格干员攻击力 / 生命上限 +50%（非谢拉格干员不吃）', () => {
  const h = field([seat('p1', 0, {
    effects: [refOf(CARD_KJ, 'kjeragThaw', KJ)],
    units: [at(1, 9, 6, 'test_kjerag'), at(2, 10, 6, 'test_plain')],
    bonds: bondsOf({ kjeragShip: { layers: 75 } }),
  })]);
  installKjeragThaw(hexHooks(h.battle));
  h.run(1);
  const kj = ops(h).find((u) => u.defId === 'test_kjerag');
  const plain = ops(h).find((u) => u.defId === 'test_plain');
  assert.equal(kj.s.atk, 750, '500 × 1.5');
  assert.equal(kj.s.maxHp, 3000, '2000 × 1.5');
  assert.equal(kj.buffs.filter((b) => b.key === PASSIVE_KJ).length, 1, '一个被动实例');
  assert.equal(plain.s.atk, 100, '非谢拉格干员没有被动（premise: 100 攻击）');
  assert.equal(plain.s.maxHp, 2000);
  assert.equal(plain.buffs.filter((b) => b.key === PASSIVE_KJ).length, 0);
  h.invariants();
});

test('冰雪消融: 层数掉回阈值以下，被动被撤销（不是留一个不再刷新的旧值）', () => {
  const h = field([seat('p1', 0, {
    effects: [refOf(CARD_KJ, 'kjeragThaw', KJ)],
    units: [at(1, 9, 6, 'test_kjerag')],
    bonds: bondsOf({ kjeragShip: { layers: 75 } }),
  })]);
  const inst = installKjeragThaw(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  assert.equal(u.s.atk, 750, 'premise: 75 层时吃到被动');
  // 层数被打回去（只有引擎 / 备战侧会这么做，这里直接改活数据再走模块的刷新入口）
  h.battle.getPlayer('p1').bonds.kjeragShip.layers = 74;
  inst.refresh();
  assert.equal(u.s.atk, 500, '攻击力回到 500');
  assert.equal(u.s.maxHp, 2000, '生命上限回到 2000');
  assert.equal(u.buffs.filter((b) => b.key === PASSIVE_KJ).length, 0, '被动被撤销');
  // 再涨回 75 层，同一个 refresh 入口重新装上
  h.battle.getPlayer('p1').bonds.kjeragShip.layers = 75;
  inst.refresh();
  assert.equal(u.s.atk, 750);
  assert.equal(u.buffs.filter((b) => b.key === PASSIVE_KJ).length, 1);
  h.invariants();
});

test('冰雪消融: 命中消融现场把层数推过 75 —— 同一个 tick 就吃到被动，走一 tick 后仍在', () => {
  const h = field([seat('p1', 0, {
    effects: [refOf(CARD_KJ, 'kjeragThaw', KJ)],
    units: [at(1, 9, 6, 'test_kjerag')],
    bonds: bondsOf({ kjeragShip: { layers: 74 } }),
  })]);
  installKjeragThaw(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  assert.equal(u.s.atk, 500, 'premise: 74 层还没到阈值');
  h.battle.applyStatus(foe, 'cold', { duration: 3, source: u });
  attackHit(h, u, foe);                      // 74 + 1 = 75
  assert.equal(layersOf(h, 'p1'), 75, 'premise: 层数到 75');
  assert.equal(u.s.atk, 750, '同一 tick 里就吃到 +50% 攻击力');
  h.run(0.5);                                // layerGain 的对账（battle.after(0)）跑完
  assert.equal(u.s.atk, 750, '对账之后仍然是 750');
  assert.equal(u.buffs.filter((b) => b.key === PASSIVE_KJ).length, 1, '只有一个被动实例');
  h.invariants();
});

// =====================================================================================================================
// 圣佑 · 弹药护盾（2026-10-31：原来的「回复 5% 最大生命」整条换成护盾）

test('圣佑: 没有这张卡时，消耗弹药不给护盾、也不狙击，致命伤害照常致死', () => {
  const h = field([seat('p1', 0, { effects: [], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  assert.equal(inst, 0, '没有卡 ⇒ install 返回 0');
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  u.hp = 500;
  assert.equal(u.skill.activate('test', { free: true }), true, 'premise: 弹药技能开起来');
  assert.equal(h.battle.forceAttack(u, [foe]), true, 'premise: 打一发（消耗 1 发弹药）');
  assert.equal(u.hp, 500, '没有治疗');
  assert.equal(u.s.shield, 0, '没有护盾');
  assert.equal(u.findBuff(SHIELD_AMMO), null);
  h.run(3.5);                                        // 跨过 snipeEvery 脉冲
  assert.equal(snipeHits(h).length, 0, '没有狙击');
  h.battle.dealDamage(foe, u, makeDamageInfo({ amount: 99999, type: 'true', canDodge: false }));
  assert.equal(u.alive, false, '没有免死');
  h.invariants();
});

test('圣佑: 每消耗 1 颗弹药，所有在场己方【拉特兰】干员获得自身 5% 最大生命的护盾（同键累加）', () => {
  const h = field([seat('p1', 0, {
    effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)],
    units: [at(1, 9, 6, 'test_laterano'), at(2, 10, 6, 'test_laterano'), at(3, 9, 4, 'test_plain')],
    bonds: bondsOf(),
  })]);
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [a, b, plain] = ops(h);
  const foe = foes(h)[0];
  assert.equal(a.defId, 'test_laterano');
  assert.equal(plain.defId, 'test_plain');
  assert.equal(a.s.maxHp, 1000, 'premise: 最大生命 1000');
  assert.equal(a.s.shield, 0, 'premise: 一开始没有护盾');

  assert.equal(a.skill.activate('test', { free: true }), true);
  assert.equal(a.skill.ammoLeft, 3, 'premise: 3 发弹药');
  assert.equal(h.battle.forceAttack(a, [foe]), true, 'premise: 打一发');
  assert.equal(a.skill.ammoLeft, 1, 'premise: 一发消耗 1 发 + 额外消耗 1 发 = 2 发（业主 2026-10-27）');
  assert.equal(inst.extraAmmo, 1, '额外消耗记账');

  // 护盾仍按**每条 ammoUsed 事件一次**（业主 2026-10-27「额外这发不再触发一次治疗」），所以是 1 份 50
  assert.equal(a.s.shield, 50, '自己获得 1000 × 5% = 50 的护盾');
  assert.equal(b.s.shield, 50, '在场的同伴也获得 50');
  assert.equal(plain.s.shield, 0, '非【拉特兰】干员没有护盾');
  assert.equal(a.hp, a.s.maxHp, '护盾不是治疗：HP 不动');
  assert.equal(inst.shields, 1, '一次弹药消耗事件 = 一次护盾结算');
  // 但「消耗的子弹量」数的是真的掉了 2 颗（引擎 1 + 额外 1），所以狙击累计记 2
  assert.equal(inst.ammoCounted, 2, '真实消耗 2 颗子弹，都进狙击累计');

  // 第二次消耗：同键累加（50 + 50 = 100）
  assert.equal(h.battle.forceAttack(a, [foe]), true, 'premise: 再打一发');
  assert.equal(a.s.shield, 100, '同键护盾累加到 100');
  assert.equal(b.s.shield, 100, '同伴也累加');
  assert.equal(inst.shields, 2);
  assert.equal(inst.ammoCounted, 3, '整场真实消耗 3 颗（2 + 1，最后一发没有额外的可扣）');
  h.invariants();
});

test('圣佑: 护盾被打空之后，下一次弹药消耗从 0 重新累加', () => {
  const h = field([seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  u.skill.activate('test', { free: true });
  h.battle.forceAttack(u, [foe]);
  assert.equal(u.s.shield, 50, 'premise: 一层 50 的护盾');

  // 60 点伤害：护盾吃 50，剩下 10 打在 HP 上
  assert.equal(h.battle.dealDamage(foe, u, makeDamageInfo({ amount: 60, type: 'true', canDodge: false })), 10, '护盾吃掉 50，剩下 10 打在 HP 上');
  assert.equal(u.s.shield, 0, '护盾被打空');
  assert.equal(u.findBuff(SHIELD_AMMO), null, '护盾 buff 被引擎摘掉（下一次重新挂）');
  assert.equal(u.hp, 990);

  assert.equal(u.skill.active, true, 'premise: 还有 1 发，技能仍在');
  assert.equal(h.battle.forceAttack(u, [foe]), true, 'premise: 再消耗 1 发');
  assert.equal(u.s.shield, 50, '从 0 重新累加到 50');
  h.invariants();
});

test('圣佑: 别人的【拉特兰】干员不在护盾名单里', () => {
  const h = field([
    seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() }),
    seat('p2', 1, { effects: [], units: [at(2, 10, 6, 'test_laterano')], bonds: bondsOf() }),
  ], { kind: 'unite' });
  installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const mine = ops(h).find((u) => u.ownerId === 'p1');
  const theirs = ops(h).find((u) => u.ownerId === 'p2');
  const foe = foes(h)[0];
  mine.skill.activate('test', { free: true });
  h.battle.forceAttack(mine, [foe]);
  assert.equal(mine.s.shield, 50, '自己的干员拿到护盾');
  assert.equal(theirs.s.shield, 0, '别人的干员没有');
  h.invariants();
});

// =====================================================================================================================
// 圣佑 · 累计子弹狙击（2026-10-31 新增）

test('圣佑: 累计的是「真实消耗的子弹数」—— 3 次攻击各掉 2 颗 = 6 发，狙击 6 × 325 = 1950', () => {
  const h = field(
    [seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })],
    { defs: { chess: { test_laterano: laAmmo(6) }, enemies: { enemy_dummy: dummy() } } },
  );
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  u.skill.activate('test', { free: true });
  assert.equal(u.skill.ammoLeft, 6, 'premise: 6 发弹药');
  for (let i = 0; i < 3; i++) assert.equal(h.battle.forceAttack(u, [foe]), true, `premise: 第 ${i + 1} 次攻击`);
  // 2026-11-03 修的正是这里：3 次攻击真的花掉 6 颗子弹（引擎 1 + 额外 1），不能只记 3 条 ammoUsed 事件
  assert.equal(u.skill.active, false, 'premise: 弹药打空（之后不会再有消耗干扰累计）');
  assert.equal(inst.ammoCounted, 6, '6 颗子弹计入狙击（含每次额外消耗的那 1 颗）');
  assert.equal(inst.ammoTotal, 6, '本场累计 6 颗');
  assert.equal(snipeHits(h).length, 0, '还没到 3 秒脉冲');

  h.run(2.1);                                        // t = 3.1：跨过第一个 snipeEvery 脉冲
  assert.equal(inst.snipes, 1, '打了一发狙击');
  assert.equal(inst.snipeAmount, 1950, '6 × 325 = 1950');
  assert.equal(inst.ammoTotal, 6, '发射不清零 —— 累计仍是本场的 6 颗（2026-11-04 修）');
  const [hit] = snipeHits(h);
  assert.ok(hit, '狙击是一次普通伤害实例');
  assert.equal(hit.target, foe, '场上的唯一活敌人');
  assert.equal(hit.dmg.amount, 1950, '伤害量 = 累计子弹量 × 325');
  assert.equal(hit.dmg.type, 'phys', '物理伤害');
  assert.equal(hit.dmg.canDodge, true, '可闪避（普通结算）');
  assert.equal(hit.dmg.isAttack, false, '不是「攻击」：攻击类加成不认它');
  assert.equal(hit.source, u, '来源是第一名在场【拉特兰】干员');
  h.invariants();
});

test('圣佑: 狙击只挑活着的敌人 — 场上没有活敌人时不发射、也不消耗累计', () => {
  const h = field(
    [seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })],
    { defs: { chess: { test_laterano: laAmmo(4) }, enemies: { enemy_dummy: dummy() } } },
  );
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const first = foes(h)[0];
  u.skill.activate('test', { free: true });
  for (let i = 0; i < 2; i++) assert.equal(h.battle.forceAttack(u, [first]), true, `premise: 第 ${i + 1} 次攻击`);
  assert.equal(inst.ammoTotal, 4, 'premise: 累计 4 颗子弹（2 次攻击 × 2 颗）');

  h.battle.kill(first);                              // 场上没有活敌人了
  h.run(2.1);                                        // t = 3.1：脉冲到了，但没有目标
  assert.equal(inst.snipes, 0, '没有活敌人 ⇒ 不发射');
  assert.equal(inst.ammoTotal, 4, '累计留着（不清零）');

  const second = h.spawn('enemy_dummy', { pos: [10, 2], routeIndex: 0 });   // 新敌人进场
  assert.ok(second && second.alive, 'premise: 新敌人进场了');
  h.run(3.1);                                        // t = 6.2：下一脉冲
  assert.equal(inst.snipes, 1, '有敌人了就整笔打出去');
  assert.equal(inst.snipeAmount, 1300, '4 × 325 = 1300');
  assert.equal(inst.ammoTotal, 4, '发射后累计仍是 4 颗');
  const [hit] = snipeHits(h);
  assert.equal(hit.target, second, '只挑活着的敌人（刚进场的那一个）');
  h.invariants();
});

test('圣佑: 每 3 秒一发、累计不清零 —— 没有新子弹也照打，新子弹进了同一笔累计', () => {
  const h = field(
    [seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })],
    {
      defs: { chess: { test_laterano: laAmmo(4) }, enemies: { enemy_dummy: dummy() } },
      enemies: [{ key: 'enemy_dummy', time: 0, route: 0, count: 2 }],
    },
  );
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  assert.equal(foes(h).length, 2, 'premise: 场上两个活敌人');
  u.skill.activate('test', { free: true });
  for (let i = 0; i < 2; i++) assert.equal(h.battle.forceAttack(u, [foes(h)[0]]), true, `premise: 第 ${i + 1} 次攻击`);
  assert.equal(inst.ammoTotal, 4, 'premise: 累计 4 颗子弹（2 次攻击 × 2 颗）');

  h.run(2.1);                                        // t = 3.1
  assert.equal(inst.snipes, 1, '一个脉冲只打一发');
  assert.equal(inst.snipeAmount, 1300);
  assert.equal(snipeHits(h).length, 1, '只有一发狙击实例');
  assert.ok(foes(h).includes(snipeHits(h)[0].target), '目标从活敌人里随机挑');

  h.run(3.1);                                        // t = 6.2：这 3 秒没有新子弹
  assert.equal(inst.snipes, 2, '没有新子弹也照常每 3 秒打一发（累计是整场的，不清零）');
  assert.equal(inst.snipeAmount, 2600, '第二发仍按累计 4 颗：1300 + 1300');
  assert.equal(inst.ammoTotal, 4, '累计没被发射吃掉');

  // 再累计 4 颗（第二次开技能，两次攻击耗尽 4 发）：累计变成 8，下一脉冲按 8 颗算
  assert.equal(u.skill.activate('test', { free: true }), true, 'premise: 再开一次技能');
  for (let i = 0; i < 2; i++) assert.equal(h.battle.forceAttack(u, [foes(h)[0]]), true, `premise: 第 ${i + 1} 次攻击`);
  assert.equal(inst.ammoTotal, 8, '累计是整场的：4 + 4');
  h.run(3.1);                                        // t = 9.3
  assert.equal(inst.snipes, 3, '第三发狙击');
  assert.equal(inst.snipeAmount, 2600 + 8 * 325, '前两发 1300 + 1300，第三发按 8 × 325 = 2600');
  assert.equal(inst.ammoTotal, 8);
  h.invariants();
});

// 2026-11-04 业主报障「敌人不在拉特兰干员攻击范围内甚至无狙击伤害」：狙击的目标从**全场的活敌人**里挑（卡面
// 「对场上随机一名敌人」），与拉特兰干员的攻击范围无关 —— 干员打不到的目标照样每 3 秒被狙击。
test('圣佑: 狙击与拉特兰干员的攻击范围无关 —— 打不到的目标也每 3 秒被狙击一次', () => {
  const h = field(
    [seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })],
    {
      defs: { chess: { test_laterano: laAmmo(6) }, enemies: { enemy_dummy: dummy() } },
      enemies: [{ key: 'enemy_dummy', time: 0, pos: [10, 2] }],   // 远在干员（9 行 6 列）射程之外，speed 0 不动
    },
  );
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  assert.ok(Math.abs(foe.x - u.x) > 3, 'premise: 目标远在干员的攻击范围之外（隔 4 列）');
  assert.equal(foe.hp, foe.s.maxHp, 'premise: 干员打不到它，一直没有普通攻击');
  u.skill.activate('test', { free: true });
  for (let i = 0; i < 3; i++) assert.equal(h.battle.forceAttack(u, [foe]), true, `premise: 第 ${i + 1} 次攻击`);
  assert.equal(inst.ammoTotal, 6, 'premise: 累计 6 颗');

  h.run(1.1);                                        // t = 2.1：还没到脉冲
  assert.equal(inst.snipes, 0);
  h.run(1.0);                                        // t = 3.1
  assert.equal(inst.snipes, 1, 't = 3：第一发');
  h.run(3.0);                                        // t = 6.1
  assert.equal(inst.snipes, 2, 't = 6：第二发（间隔 3 秒）');
  h.run(3.0);                                        // t = 9.1
  assert.equal(inst.snipes, 3, 't = 9：第三发（间隔 3 秒）');
  assert.equal(inst.snipeAmount, 3 * 1950, '三发都按累计 6 × 325');
  for (const hit of snipeHits(h)) assert.equal(hit.target, foe, '打的就是射程外的那个敌人');
  assert.ok(foe.hp < foe.s.maxHp, '射程外的敌人照样掉血');
  h.invariants();
});

test('圣佑: 非【拉特兰】干员 / 别人的【拉特兰】干员消耗的弹药都不计入狙击', () => {
  const h = field([
    seat('p1', 0, {
      effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)],
      units: [at(1, 9, 4, 'test_plain')],
      bonds: bondsOf(),
    }),
    seat('p2', 1, { effects: [], units: [at(2, 10, 6, 'test_laterano')], bonds: bondsOf() }),
  ], { kind: 'unite', defs: { chess: { test_plain: plainOp({ skill: { ...AMMO_SKILL, spCost: 999 } }), test_laterano: laAmmo(4) }, enemies: { enemy_dummy: dummy() } } });
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const mine = ops(h).find((u) => u.ownerId === 'p1');
  const theirs = ops(h).find((u) => u.ownerId === 'p2');
  const foe = foes(h)[0];
  mine.skill.activate('test', { free: true });
  h.battle.forceAttack(mine, [foe]);
  theirs.skill.activate('test', { free: true });
  h.battle.forceAttack(theirs, [foe]);
  assert.equal(inst.ammoCounted, 0, '两边都不算：一个是非成员，一个不是拥有者的干员');
  h.run(3.1);
  assert.equal(inst.snipes, 0, '没有狙击');
  h.invariants();
});

// =====================================================================================================================
// 圣佑 · 攻速 / 攻击力（业主 2026-10-27 追加）

test('圣佑: 【拉特兰】干员攻速 +50、攻击力 +80%（非拉特兰 / 别人的干员不吃）', () => {
  const h = field([
    seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano'), at(2, 10, 6, 'test_plain')], bonds: bondsOf() }),
    seat('p2', 1, { effects: [], units: [at(3, 10, 7, 'test_laterano')], bonds: bondsOf() }),
  ], { kind: 'unite' });
  installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const mine = ops(h).find((u) => u.ownerId === 'p1' && u.defId === 'test_laterano');
  const plain = ops(h).find((u) => u.ownerId === 'p1' && u.defId === 'test_plain');
  const theirs = ops(h).find((u) => u.ownerId === 'p2');
  const baseAspd = theirs.s.aspd;
  assert.equal(mine.s.atk, 180, '100 × 1.8');
  assert.equal(mine.s.aspd, baseAspd + 50, '攻速 +50');
  assert.equal(plain.s.atk, 100, '非【拉特兰】干员不吃');
  assert.equal(theirs.s.atk, 100, '别人的干员不吃');
  assert.equal(mine.buffs.filter((b) => b.key === PASSIVE_LA).length, 1, '一个被动实例');
  assert.equal(plain.buffs.filter((b) => b.key === PASSIVE_LA).length, 0);
  h.invariants();
});

test('圣佑: 数字读卡面 — aspd 20 / atkPct 30 时按卡面算', () => {
  const custom = refOf(CARD_LA, 'lateranoSanctuary', { ...LA, aspd: 20, atkPct: 30 });
  const h = field([seat('p1', 0, { effects: [custom], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  assert.equal(u.s.atk, 130, '100 × 1.3');
  assert.equal(u.s.aspd, 120, '基础 100 + 20');
  h.invariants();
});

test('圣佑: 消耗子弹时额外消耗 1 发（打空的技能照常结束）', () => {
  const h = field([seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  u.skill.activate('test', { free: true });
  assert.equal(u.skill.ammoLeft, 3, 'premise: 3 发');
  h.battle.forceAttack(u, [foe]);
  assert.equal(u.skill.ammoLeft, 1, '一发扣 2 发（引擎 1 + 额外 1）');
  assert.equal(u.skill.active, true, '还有 1 发，技能继续');
  assert.equal(inst.extraAmmo, 1, '这一次的额外消耗记账');
  // 最后一发没有「额外一发」可扣：引擎扣完就是 0，技能照常结束
  h.battle.forceAttack(u, [foe]);
  assert.equal(u.skill.ammoLeft, 0, '最后一发打完');
  assert.equal(u.skill.active, false, '打空 ⇒ 技能像正常打完一样结束');
  assert.equal(inst.extraAmmo, 1, '没有弹药时不额外扣（也不会扣成负数）');
  h.invariants();
});

// 2026-11-03 业主报障「圣佑子弹消耗未正确计算」的回归：卡面的「累计统计消耗的子弹量」数的是**子弹**，不是
// `ammoUsed` 事件。每次攻击这条卡自己还要额外吃掉 1 颗子弹（不发事件），所以「一次攻击 = 2 颗」，累计必须按 2 记。
test('圣佑: 修「子弹消耗未正确计算」—— 累计数的是真实掉弹，不是 ammoUsed 事件数', () => {
  const h = field(
    [seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })],
    { defs: { chess: { test_laterano: laAmmo(4) }, enemies: { enemy_dummy: dummy() } } },
  );
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  u.skill.activate('test', { free: true });
  assert.equal(u.skill.ammoLeft, 4, 'premise: 4 发弹药');

  const before = u.skill.ammoLeft;
  assert.equal(h.battle.forceAttack(u, [foe]), true, 'premise: 打一次');
  const reallySpent = before - u.skill.ammoLeft;
  assert.equal(reallySpent, 2, 'premise: 弹夹真的少了 2 颗（引擎 1 + 额外 1）');
  assert.equal(inst.ammoCounted, reallySpent, '「消耗的子弹量」与实际掉弹一致 —— 这是这个 bug 的判据');

  // 第二次攻击：同样 2 颗，累计 4
  assert.equal(h.battle.forceAttack(u, [foe]), true, 'premise: 再打一次');
  assert.equal(u.skill.active, false, 'premise: 4 发打空，技能结束');
  assert.equal(inst.ammoCounted, 4, '整场共 4 颗（不是 2 条 ammoUsed 事件）');
  assert.equal(inst.ammoTotal, 4, '4 颗全部进狙击累计');

  h.run(2.1);                                        // t = 3.1：跨过 snipeEvery 脉冲
  assert.equal(inst.snipes, 1, '打了一发狙击');
  assert.equal(inst.snipeAmount, 4 * 325, '4 × 325 = 1300（不是旧口径的 2 × 325 = 650）');
  h.invariants();
});

test('圣佑: 护盾仍按「一条 ammoUsed 事件一次」结算 —— 额外那 1 发不另加一份', () => {
  const h = field([seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  u.skill.activate('test', { free: true });
  h.battle.forceAttack(u, [foe]);
  // 弹夹掉了 2 颗（进狙击累计），但护盾只有 1 份：业主 2026-10-27「额外这发不再触发一次治疗」
  assert.equal(u.skill.ammoLeft, 1, 'premise: 弹夹掉了 2 颗');
  assert.equal(inst.ammoCounted, 2, '2 颗进「消耗的子弹量」');
  assert.equal(inst.shields, 1, '护盾只结算 1 次');
  assert.equal(u.s.shield, 50, '护盾只有一份 50');
  h.invariants();
});

// =====================================================================================================================
// 圣佑 · 致命免死

test('圣佑: 受到致命伤害时仍有弹药 — 免死、清空弹药、获得 1 层次数盾（下一发被吸收）', () => {
  const h = field([seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  u.skill.activate('test', { free: true });
  assert.equal(u.skill.ammoLeft, 3, 'premise: 有 3 发弹药');
  assert.equal(u.skill.active, true, 'premise: 技能生效中');

  h.battle.dealDamage(foe, u, makeDamageInfo({ amount: 99999, type: 'true', canDodge: false }));
  assert.equal(u.alive, true, '免死：没有倒下');
  assert.equal(u.hp, 1, '引擎把 HP 抬到 1');
  assert.equal(inst.prevented, 1, '一次免死');
  assert.equal(u.skill.ammoLeft, 0, '弹药被清空');
  assert.equal(u.skill.active, false, '打空的技能正常结束（不留一个 0 发仍在生效的技能）');
  // 2026-11-03：清空的这 3 颗是「真的被消耗」—— 记进「消耗的子弹量」（狙击累计）；护盾仍只按事件结算
  assert.equal(inst.ammoCounted, 3, '被清空的 3 颗子弹都记进「消耗的子弹量」');
  assert.equal(u.s.shield, 0, '免死清空不另加护盾（业主 2026-10-27 的粒度裁定）');
  const shield = u.findBuff(SHIELD_LA);
  assert.ok(shield, '获得了次数盾');
  assert.equal(shield.shieldHits, 1, '1 层次数盾');

  // 下一发被次数盾整发吸收
  const absorbed = h.battle.dealDamage(foe, u, makeDamageInfo({ amount: 40, type: 'true', canDodge: false }));
  assert.equal(absorbed, 0, '整发被盾吸收');
  assert.equal(u.hp, 1, 'HP 没动');
  assert.equal(u.findBuff(SHIELD_LA), null, '盾用掉了');
  assert.equal(inst.prevented, 1, '这次不再需要免死');
  h.invariants();
});

test('圣佑: 没有弹药时不免死（弹药是这条免死的条件）', () => {
  const h = field([seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  assert.equal(u.skill.ammoLeft, 0, 'premise: 技能没开，0 发弹药');
  h.battle.dealDamage(foe, u, makeDamageInfo({ amount: 99999, type: 'true', canDodge: false }));
  assert.equal(u.alive, false, '倒下了');
  assert.equal(inst.prevented, 0);
  assert.equal(u.findBuff(SHIELD_LA), null, '没有盾');
  h.invariants();
});

test('圣佑: 非【拉特兰】干员（哪怕带着弹药）不免死；别人的【拉特兰】干员也不归这张卡管', () => {
  const h = field([
    seat('p1', 0, {
      effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)],
      units: [at(1, 9, 6, 'test_plain')],
      bonds: bondsOf(),
    }),
    seat('p2', 1, { effects: [], units: [at(2, 10, 6, 'test_laterano')], bonds: bondsOf() }),
  ], { kind: 'unite' });
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const mine = ops(h).find((u) => u.ownerId === 'p1');
  const theirs = ops(h).find((u) => u.ownerId === 'p2');
  const foe = foes(h)[0];

  mine.skill.activate('test', { free: true });
  assert.equal(mine.skill.ammoLeft, 3, 'premise: 非拉特兰干员也有弹药');
  h.battle.dealDamage(foe, mine, makeDamageInfo({ amount: 99999, type: 'true', canDodge: false }));
  assert.equal(mine.alive, false, '非成员不免死');

  theirs.skill.activate('test', { free: true });
  h.battle.dealDamage(foe, theirs, makeDamageInfo({ amount: 99999, type: 'true', canDodge: false }));
  assert.equal(theirs.alive, false, '别人的拉特兰干员不免死');
  assert.equal(inst.prevented, 0);
  h.invariants();
});

test('圣佑: 生命流失不是「受到伤害」，不免死', () => {
  const h = field([seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  u.skill.activate('test', { free: true });
  assert.equal(u.skill.ammoLeft, 3, 'premise: 有弹药');
  h.battle.loseHp(u, 99999, { source: null });
  assert.equal(u.alive, false, '流失照样致死');
  assert.equal(inst.prevented, 0, '没有免死');
  h.invariants();
});

test('圣佑: 数字读卡面 — shieldPct 10 时一次弹药消耗给 10% 最大生命的护盾', () => {
  const custom = refOf(CARD_LA, 'lateranoSanctuary', { ...LA, shieldPct: 10 });
  const h = field([seat('p1', 0, { effects: [custom], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  u.skill.activate('test', { free: true });
  h.battle.forceAttack(u, [foe]);
  assert.equal(u.s.shield, 100, '1000 的 10% = 100（每条 ammoUsed 事件一份）');
  h.invariants();
});

test('圣佑: 数字读卡面 — snipePerAmmo 100 / snipeEvery 2 时按卡面算', () => {
  const custom = refOf(CARD_LA, 'lateranoSanctuary', { ...LA, snipePerAmmo: 100, snipeEvery: 2 });
  const h = field(
    [seat('p1', 0, { effects: [custom], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })],
    { defs: { chess: { test_laterano: laAmmo(4) }, enemies: { enemy_dummy: dummy() } } },
  );
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  u.skill.activate('test', { free: true });
  for (let i = 0; i < 2; i++) h.battle.forceAttack(u, [foe]);
  assert.equal(inst.ammoTotal, 4, '2 次攻击 × 2 颗 = 4 颗');
  h.run(1.1);                                        // t = 2.1：snipeEvery 2 ⇒ 脉冲在 t = 2
  assert.equal(inst.snipes, 1, '2 秒一个脉冲');
  assert.equal(inst.snipeAmount, 400, '4 × 100 = 400');
  h.invariants();
});

// =====================================================================================================================
// 圣佑 · 本局累计狙击伤害（业主 2026-11-04「给源石协议圣佑狙击的伤害也统计一个文本，像灵魂炸弹一样显示出来」）
//
// 效果栏那一行读的是**对局级**的累计（跨战斗不清零），所以战斗半边要把本场打出的那一笔交回战报
// （`perPlayer[pid].hexSnipeDamage`），由 server/match/player/round.js _addCumStats 存成玩家计数器。这里钉住三件事：
// 数的是**实际**伤害（不是名义上的「累计子弹量 ×325」）、只写本场真的狙击过的拥有者、没有狙击时字段不出现
// （没有这张卡 / 没打出去的战斗，战报逐字节与从前相同）。

test('圣佑: 本场狙击的实际伤害记在 inst.snipeDamage，战斗结束写进战报（perPlayer.hexSnipeDamage）', () => {
  const h = field(
    [seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })],
    { defs: { chess: { test_laterano: laAmmo(6) }, enemies: { enemy_dummy: dummy() } }, hooks: ['hit', 'damaged', 'fatal', 'ammoUsed', 'layerGain', 'battleStart', 'deploy'] },
  );
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  u.skill.activate('test', { free: true });
  for (let i = 0; i < 3; i++) assert.equal(h.battle.forceAttack(u, [foe]), true, `premise: 第 ${i + 1} 次攻击`);
  assert.equal(inst.ammoTotal, 6, 'premise: 累计 6 颗子弹');
  assert.equal(inst.snipeDamage, 0, '还没打出去 ⇒ 没有伤害');

  h.run(2.1);                                        // t = 3.1：跨过 snipeEvery 脉冲
  assert.equal(inst.snipes, 1, 'premise: 打了一发狙击');
  assert.equal(inst.snipeAmount, 1950, 'premise: 名义伤害 6 × 325');
  assert.equal(snipeDealt(h), 1950, 'premise: 0 防御的假人整笔吃到 1950（实际落地的那一份）');
  assert.equal(inst.snipeDamage, snipeDealt(h), 'snipeDamage 数的就是真正落到 HP 上的那一份');

  // 战报：战斗结束把本场这一笔交回对局（效果栏的「本局累计狙击伤害」读的就是它存下来的计数器）
  h.b.forceEnd('forced');
  assert.equal(h.b.result().perPlayer.p1.hexSnipeDamage, 1950, '战报带着本场狙击伤害');
  h.invariants();
});

test('圣佑: 数的是实际伤害 —— 有防御的敌人吃到的比名义上的 累计 ×325 少，战报跟着实际值', () => {
  const h = field(
    [seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })],
    {
      defs: {
        chess: { test_laterano: laAmmo(6) },
        enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1000000, atk: 0, def: 500, speed: 0 }) },
      },
      hooks: ['hit', 'damaged', 'fatal', 'ammoUsed', 'layerGain', 'battleStart', 'deploy'],
    },
  );
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  u.skill.activate('test', { free: true });
  for (let i = 0; i < 3; i++) h.battle.forceAttack(u, [foe]);
  h.run(2.1);                                        // t = 3.1
  assert.equal(inst.snipes, 1, 'premise: 打了一发狙击');
  assert.equal(inst.snipeAmount, 1950, 'premise: 名义伤害仍是 1950');
  const dealt = snipeDealt(h);
  assert.ok(dealt > 0 && dealt < 1950, `premise: 500 防御吃掉一部分（实际 ${dealt}）`);
  assert.equal(inst.snipeDamage, dealt, '记的是实际伤害，不是名义值');
  h.b.forceEnd('forced');
  assert.equal(h.b.result().perPlayer.p1.hexSnipeDamage, dealt, '战报里的也是实际值');
  h.invariants();
});

test('圣佑: 没有狙击的战斗不写这个字段（没有卡 / 没打出去的战报与从前逐字节相同）', () => {
  // 没有这张卡：连 handler 都不装
  const bare = field([seat('p1', 0, { effects: [], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  installLateranoSanctuary(hexHooks(bare.battle));
  bare.run(1);
  bare.b.forceEnd('forced');
  assert.equal('hexSnipeDamage' in bare.b.result().perPlayer.p1, false, '没有卡 ⇒ 战报没有这个字段');
  bare.invariants();

  // 有卡但这 3 秒里没有累计子弹：不发射，也就不写字段
  const idle = field([seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  const inst = installLateranoSanctuary(hexHooks(idle.battle));
  idle.run(3.1);
  assert.equal(inst.snipes, 0, 'premise: 一发都没打');
  idle.b.forceEnd('forced');
  assert.equal('hexSnipeDamage' in idle.b.result().perPlayer.p1, false, '没有狙击 ⇒ 不写字段');
  idle.invariants();
});

test('圣佑: 只有拥有者的战报带狙击伤害 —— 别人的【拉特兰】干员消耗的弹药不发射，它的战报也没有这个字段', () => {
  const h = field([
    seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() }),
    seat('p2', 1, { effects: [], units: [at(2, 10, 6, 'test_laterano')], bonds: bondsOf() }),
  ], {
    kind: 'unite',
    defs: { chess: { test_laterano: laAmmo(6) }, enemies: { enemy_dummy: dummy() } },
    hooks: ['hit', 'damaged', 'fatal', 'ammoUsed', 'layerGain', 'battleStart', 'deploy'],
  });
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const mine = ops(h).find((u) => u.ownerId === 'p1');
  const theirs = ops(h).find((u) => u.ownerId === 'p2');
  const foe = foes(h)[0];
  mine.skill.activate('test', { free: true });
  theirs.skill.activate('test', { free: true });
  for (let i = 0; i < 3; i++) h.battle.forceAttack(mine, [foe]);
  for (let i = 0; i < 3; i++) h.battle.forceAttack(theirs, [foe]);
  assert.equal(inst.ammoTotal, 6, 'premise: 只有拥有者的 6 颗子弹进了狙击累计');
  h.run(2.1);                                        // t = 3.1
  assert.equal(inst.snipes, 1, 'premise: 一发狙击（拥有者的那一发）');
  h.b.forceEnd('forced');
  const per = h.b.result().perPlayer;
  assert.equal(per.p1.hexSnipeDamage, snipeDealt(h), '拥有者的战报带着这一笔');
  assert.equal('hexSnipeDamage' in per.p2, false, '别人的战报没有这个字段');
  h.invariants();
});

// =====================================================================================================================
// 圣佑 · 实时伤害统计表 + 蓝色跳字（业主 2026-11-05「在有选择圣佑时，在实时伤害统计表里面添加圣佑的子弹狙击伤害，
// 并且战斗中实时对狙击伤害以蓝色数字跳字」）

/** 一个打空 6 颗子弹（3 次攻击 × 2 发）的场，钩子里带上 `damaged`（实际落地的伤害要读它）。 */
function snipedField() {
  const h = field(
    [seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })],
    {
      defs: { chess: { test_laterano: laAmmo(6) }, enemies: { enemy_dummy: dummy() } },
      hooks: ['hit', 'damaged', 'fatal', 'ammoUsed', 'layerGain', 'battleStart', 'deploy'],
    },
  );
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const [u] = ops(h);
  const foe = foes(h)[0];
  u.skill.activate('test', { free: true });
  for (let i = 0; i < 3; i++) h.battle.forceAttack(u, [foe]);
  return { h, inst, u, foe };
}

test('圣佑: 狙击的 b.ev dmg 元组带第 6 格样式 snipe（客户端据此画蓝色跳字），普通伤害不带', () => {
  const { h, foe } = snipedField();
  h.run(2.1);                                        // t = 3.1：跨过第一个 snipeEvery 脉冲
  const dmg = h.eventsOf('dmg').filter((e) => e[1] === foe.id);
  const snipe = dmg.find((e) => e[2] === 1950);
  assert.ok(snipe, `狙击的 dmg 事件在（${JSON.stringify(dmg)}）`);
  assert.equal(snipe[3], 'phys', '物理伤害');
  assert.deepEqual(snipe.slice(4), [null, 'snipe'], '第 5 格是官方标记的占位，第 6 格是数字样式（蓝色跳字）');
  const normal = dmg.filter((e) => e !== snipe);
  assert.ok(normal.length > 0, 'premise: 普攻也有 dmg 事件');
  for (const e of normal) assert.equal(e.length, 4, '普通伤害的元组仍是 4 格（事件流与从前逐字节相同）');
  h.invariants();
});

test('圣佑: 实时伤害统计表多一行「圣佑」—— 狙击伤害从拉特兰干员的行里拆出来，总伤害不变', () => {
  const { h, u } = snipedField();
  h.run(0.5);                                        // 普攻的弹丸落地（t = 1.5，还没到狙击脉冲）
  const before = damageReport(h.battle);
  assert.equal(before.length, 1, 'premise: 狙击之前只有干员一行');
  assert.equal(before[0].kind, 'op');
  h.run(1.6);                                        // t = 3.1：一发狙击
  const dealt = Math.round(snipeDealt(h));
  assert.ok(dealt > 0, 'premise: 狙击真的打出了伤害');
  const after = damageReport(h.battle);
  const hex = after.find((r) => r.kind === 'hex');
  assert.ok(hex, `面板多了一行协议源石（${JSON.stringify(after)}）`);
  assert.equal(hex.key, `hex:${CARD_LA}:snipe:p1`);
  assert.equal(hex.name, '圣佑', '行名是卡面名字');
  assert.equal(hex.ownerId, 'p1');
  assert.equal(hex.dmg, dealt, '这一行数的就是狙击实际打出的伤害');
  assert.equal(hex.phys, dealt, '物理伤害（占比条按物理显示）');
  const op = after.find((r) => r.kind === 'op');
  assert.equal(op.dmg, Math.round(u.stats.dmg) - dealt, '干员那一行不再包含狙击伤害');
  assert.equal(after.reduce((n, r) => n + r.dmg, 0), Math.round(u.stats.dmg), '两行加起来 = 干员 stats 的真实总伤害（面板总数不变）');
  // 面板按 credit 扣：这一笔原本记在哪名干员头上（`u<uid>`，与 damageReport 的行 key 一致）
  const credit = h.battle.reportRows[0].credits;
  assert.deepEqual(Object.keys(credit), [`u${u.uid}`], 'credit 记在名义来源干员的行 key 上');
  assert.equal(credit[`u${u.uid}`].dmg, dealt, 'credit 的数额 = 这一行拆出去的伤害');
  // sim 的账没被改动：战报 / 结果 / golden 口径都不动
  h.b.forceEnd('forced');
  assert.equal(h.b.result().perPlayer.p1.hexSnipeDamage, dealt, '战报还是那一笔实际狙击伤害');
  assert.equal(Math.round(h.b.result().perPlayer.p1.damageDealt), Math.round(u.stats.dmg), '玩家总伤害 = 干员 stats 之和');
  // 行按 ownerId 过滤（联防里别人的面板不显示我的协议源石）
  assert.deepEqual(damageReport(h.battle, 'p2'), [], '别人看不到这一行');
  h.invariants();
});

test('圣佑: 没有狙击伤害就不多这一行（没有卡 / 还没打出去的战斗，面板与从前一样）', () => {
  const bare = field([seat('p1', 0, { effects: [], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  installLateranoSanctuary(hexHooks(bare.battle));
  bare.run(3.1);
  assert.equal(bare.battle.reportRows, null, '没有卡 ⇒ 没有额外行');
  assert.equal(damageReport(bare.battle).some((r) => r.kind === 'hex'), false);
  bare.invariants();

  const idle = field([seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })]);
  installLateranoSanctuary(hexHooks(idle.battle));
  idle.run(3.1);
  assert.equal(idle.battle.reportRows, null, '有卡但一发都没打 ⇒ 也没有额外行');
  assert.equal(damageReport(idle.battle).some((r) => r.kind === 'hex'), false);
  idle.invariants();
});

// =====================================================================================================================
// 圣佑 · 「累计子弹量」跨战斗（业主 2026-11-06「每回合都要重新叠，修复一下按照文本累计量造成伤害」）

test('圣佑: 累计子弹量从 battleInput.hexAmmoTotal 起算 —— 第二场不再从 0 重新叠（业主 2026-11-06）', () => {
  // 第一场：打掉 4 颗 ⇒ 本场累计 4，战报把新总数交回对局
  const first = field([seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })],
    { defs: { chess: { test_laterano: laAmmo(4) }, enemies: { enemy_dummy: dummy() } } });
  const i1 = installLateranoSanctuary(hexHooks(first.battle));
  first.run(1);
  const u1 = ops(first)[0];
  u1.skill.activate('test', { free: true });
  for (let i = 0; i < 2; i++) first.battle.forceAttack(u1, [foes(first)[0]]);
  assert.equal(i1.ammoTotal, 4, 'premise: 第一场累计 4 颗');
  first.b.forceEnd('forced');
  assert.equal(first.b.result().perPlayer.p1.hexAmmoTotal, 4, '战报把本局累计子弹量交回对局');

  // 第二场：输入带着这 4 颗 ⇒ 累计从 4 起算，不是从 0
  const seat2 = seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() });
  seat2.hexAmmoTotal = 4;
  const second = field([seat2], { defs: { chess: { test_laterano: laAmmo(2) }, enemies: { enemy_dummy: dummy() } } });
  const i2 = installLateranoSanctuary(hexHooks(second.battle));
  assert.equal(i2.ammoTotal, 4, '开打前累计就是上一局存下来的 4 颗');
  second.run(1);
  const u2 = ops(second)[0];
  u2.skill.activate('test', { free: true });
  second.battle.forceAttack(u2, [foes(second)[0]]);   // 引擎 1 发 + 额外 1 发 = 2 颗
  assert.equal(i2.ammoTotal, 6, '第二场只新花 2 颗 ⇒ 累计 4 + 2 = 6（不是重新从 2 开始）');
  assert.equal(i2.ammoCounted, 2, '本场新增的那部分是 2 颗');
  second.run(2.1);                                    // t = 3.1：第一个脉冲
  assert.equal(i2.snipes, 1);
  assert.equal(i2.snipeAmount, 6 * 325, '狙击按**跨战斗累计** 6 颗 × 325 结算');
  second.b.forceEnd('forced');
  assert.equal(second.b.result().perPlayer.p1.hexAmmoTotal, 6, '战报交回 6，下一场再从 6 起算');
  second.invariants();
  first.invariants();
});

test('圣佑: 没有带 hexAmmoTotal 的输入（老战报 / 手搓）从 0 起算，与改动前逐字节相同', () => {
  const h = field([seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() })],
    { defs: { chess: { test_laterano: laAmmo(4) }, enemies: { enemy_dummy: dummy() } } });
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  assert.equal(inst.ammoTotal, 0, '输入里没有这一格 ⇒ 从 0 起算');
  h.run(1);
  const u = ops(h)[0];
  u.skill.activate('test', { free: true });
  for (let i = 0; i < 2; i++) h.battle.forceAttack(u, [foes(h)[0]]);
  assert.equal(inst.ammoTotal, 4, '就是本场新花的 4 颗');
  h.invariants();
});

test('圣佑: 别人的战报没有 hexAmmoTotal —— 只有拥有者才交回本局累计子弹量', () => {
  const h = field([
    seat('p1', 0, { effects: [refOf(CARD_LA, 'lateranoSanctuary', LA)], units: [at(1, 9, 6, 'test_laterano')], bonds: bondsOf() }),
    seat('p2', 1, { effects: [], units: [at(11, 9, 6, 'test_plain')], bonds: bondsOf() }),
  ], { defs: { chess: { test_laterano: laAmmo(2), test_plain: plainOp() }, enemies: { enemy_dummy: dummy() } } });
  const inst = installLateranoSanctuary(hexHooks(h.battle));
  h.run(1);
  const u = ops(h).find((x) => x.ownerId === 'p1');
  u.skill.activate('test', { free: true });
  h.battle.forceAttack(u, [foes(h)[0]]);
  assert.equal(inst.ammoTotal, 2);
  h.b.forceEnd('forced');
  const per = h.b.result().perPlayer;
  assert.equal(per.p1.hexAmmoTotal, 2, '拥有者的战报带着本局累计子弹量');
  assert.equal('hexAmmoTotal' in per.p2, false, '别人的战报没有这个字段');
  h.invariants();
});

// =====================================================================================================================
// 卡面数据（Lead 接线用）：data/hextech.json 与设计稿口径一致

test('数据: data/hextech.json 的两张卡记录与设计稿的参数一致（冰雪消融 §3.3 / 圣佑 2026-10-31 §3.2）', () => {
  const kj = HEXTECH.playerHexes[CARD_KJ];
  assert.ok(kj, `data/hextech.json 里没有 ${CARD_KJ}`);
  assert.equal(kj.requiresBond, 'kjeragShip', '只在【谢拉格】激活时出现');
  assert.equal(kj.rarity, 'prismatic', '3 阶（棱彩）');
  assert.deepEqual(kj.effect.kjeragThaw, KJ, 'kjeragThaw 参数与设计稿一致（调数时同步改这里与设计稿）');

  const la = HEXTECH.playerHexes[CARD_LA];
  assert.ok(la, `data/hextech.json 里没有 ${CARD_LA}`);
  assert.equal(la.requiresBond, 'lateranoShip', '只在【拉特兰】激活时出现');
  assert.equal(la.rarity, 'prismatic', '3 阶（棱彩）');
  assert.equal(la.effect.lateranoSanctuary.healPct, undefined, '旧的治疗参数已移除');
  assert.deepEqual(la.effect.lateranoSanctuary, LA, 'lateranoSanctuary 参数与设计稿一致（调数时同步改这里与设计稿）');
});
