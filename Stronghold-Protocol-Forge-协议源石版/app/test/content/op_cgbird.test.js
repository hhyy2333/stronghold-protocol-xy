// test/content/op_cgbird.test.js — the operator kit of 夜莺 (char_179_cgbird, 6★ 群愈师; kit
// server/sim/content/kits/ops/op-cgbird.js) and her summon 幻影 (token_10003_cgbird_bird), fielded the production way
// through her own shop chess rows (data/chess.json through simdata getChess, as test/content/chess_char_4_80-cgbird.test.js
// does it): chess_char_4_80_a (E2 Lv1, skill rank 4, no module) and chess_char_4_80_b (E2 Lv60, rank 7) with no module,
// RIN-X “封闭的希望” or RIN-Y “莺歌” at stage 1 (the module of the row's own status) / stage 3 (data/moduleLevels.json,
// 【特限恢复】: moduleLevel 3). The 幻影 is a board token piece of hers (data/tokens.json variant of the same chess id).
//
// Route note (the 盟约 content): 夜莺 is a SHOP chess since act3 (业主裁决 2026-11-12: 尊重官方规则) — build-data's legal6
// keeps every 6★ that has a charShopChessDatas row out of diy.ownedPool, so data/backups.json carries no
// units[char_179_cgbird] and the 自选 route of this file (a DIY slot + its diy pick, simdata getDiy) can no longer field
// her. Every number below is read back from the row / data/moduleLevels.json / data/tokens.json: the row's status gives
// the form (rank 4 normal, rank 7 elite) and its module part gives stage 1; stage 3 is asked for explicitly. The fidelity
// checklist of kits/README.md, item by item.
// Run: node --test test/content/op_cgbird.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, chessRec, checkInvariants } from '../helpers/battleHarness.js';
import { OPERATOR_KITS, KITS } from '../../server/sim/content/kits/index.js';
import { resolveRecordLoadout, loadoutRecord, attackRangeGrid, withModuleLevel3 } from '../../shared/loadoutRecord.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), 'utf8'));
const CHESS = load('chess');
const TOKENS = load('tokens');
const MODLEVELS = load('moduleLevels');
const CGBIRD = 'char_179_cgbird';
const PHANTOM = 'token_10003_cgbird_bird';
const A = 'chess_char_4_80_a', B = 'chess_char_4_80_b';   // the shop rows: normal / elite
const RINX = 'uniequip_002_cgbird', RINY = 'uniequip_003_cgbird';
const S1 = 'skcom_heal_up[3]', S2 = 'skchr_cgbird_2', S3 = 'skchr_cgbird_3';
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : d));
/** The shop row of a form: _a normal (E2 Lv1 rank 4, no module) / _b elite (E2 Lv60 rank 7). */
const rowOf = (elite) => CHESS[elite ? B : A];
/** The row's stats without the module (build-data writes the elite row's statsBase). */
const statsOf = (elite) => rowOf(elite).statsBase ?? rowOf(elite).stats;
/** The elite row's module at stage 1 (the data of the row's own status) or 3 (data/moduleLevels.json). */
const modOf = (elite, mod, lv = 1) => {
  if (!elite || !mod) return null;
  const m = (rowOf(true).modules ?? []).find((x) => x.uniEquipId === mod);
  if (!m || lv === 1) return m ?? null;
  const up = MODLEVELS[mod];
  return up ? { ...m, attr: up.attr ?? m.attr, talentChanges: up.talentChanges, traitOverride: up.traitOverride ?? m.traitOverride } : m;
};
const skillOf = (elite, id) => rowOf(elite).skills.find((s) => s.skillId === id);
/** The record the battle / the card composes for that form + skill + module (shared/loadoutRecord.js). */
const composedOf = (elite, skill, mod, lv = 1) => {
  const r = rowOf(elite);
  const rec = loadoutRecord(r, resolveRecordLoadout(r, { skillIndex: skill, moduleId: elite ? (mod ?? 'none') : null }));
  return elite && mod && lv === 3 ? withModuleLevel3(rec, MODLEVELS, mod) : rec;
};
/** The 幻影's variant of that form (data/tokens.json, keyed by the CHESS id) with its module variant merged. */
const tokenVariant = (elite, mod) => {
  const v = TOKENS[PHANTOM].variants[elite ? B : A];
  return v.byModule?.[mod ?? 'none'] ? { ...v, ...v.byModule[mod ?? 'none'] } : v;
};
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const ENEMIES = { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0 }) };
const ALLIES = { test_melee_a: chessRec({ id: 'test_melee_a', profession: 'WARRIOR', stats: { maxHp: 10000, def: 100, res: 10, atk: 0 }, skill: null }) };
/** Every form she can be fielded in: the normal row, the elite row without a module, and the elite row with each module at stage 1 / 3. */
const FORMS_ALL = [
  { elite: false },
  { elite: true },
  ...[1, 3].flatMap((modLv) => [RINX, RINY].map((mod) => ({ elite: true, mod, modLv }))),
];
const label = ({ elite, mod, modLv = 1 }) => `${elite ? 'elite' : 'normal'} ${mod ? `${mod === RINX ? 'RIN-X' : 'RIN-Y'}@${modLv}` : 'no module'}`;

/**
 * 夜莺 as uid 1 on the 高台 tile (11,2) facing RIGHT — her y-2: rows 10–12, cols 1–4; RIN-X adds (11,5); 圣域's y-4 adds
 * (11,5) and (9,1)–(9,3) —, allies (melee, no skill) at (11,3) uid 2, (10,3) uid 3, (12,3) uid 4, (10,4) uid 5 (all in
 * y-2), (11,5) uid 6 (RIN-X / y-4 only), (9,3) uid 7 (y-4 only), (11,8) uid 8 (outside); phantom = a board 幻影 of hers.
 */
function field({ elite = false, mod = null, modLv = 1, skill = 0, seed = 5, phantom = null, dp = 0 } = {}) {
  const ally = (uid, row, col) => ({ uid, chessId: 'test_melee_a', row, col });
  const unit = {
    uid: 1, chessId: elite ? B : A, skillIndex: skill, row: 11, col: 2,
    ...(elite ? { moduleId: mod ?? 'none' } : null), ...(elite && mod && modLv === 3 ? { moduleLevel: 3 } : null),
  };
  const h = makeBattle({
    defs: { enemies: ENEMIES, chess: ALLIES }, timeLimit: 900, autoFinish: false, seed,
    flags: { dpPerSec: 0, dpMax: 999, dpInit: dp }, hooks: ['damaged', 'heal', 'attack', 'skillStart', 'skillEnd', 'death', 'deploy'], captureNoisy: true,
    units: [
      // act3 起（业主 2026-11-12 裁决：尊重官方规则）夜莺是**店铺棋子** chess_char_4_80_a/_b，不再是可甄选的 owned-6★：
      // 用棋子上场（skillIndex 按官方 defaultSkillIndex 之外的选择给，模组挂在精锐上，3 级走 moduleLevel）。
      unit,
      ally(2, 11, 3), ally(3, 10, 3), ally(4, 12, 3), ally(5, 10, 4), ally(6, 11, 5), ally(7, 9, 3), ally(8, 11, 8),
      ...(phantom ? [{ uid: 9, kind: 'token', tokenId: PHANTOM, ownerUid: 1, row: phantom[0], col: phantom[1] }] : []),
    ],
  });
  h.step();
  const u = h.unit(1);
  return { h, u, a: (uid) => h.unit(uid), bird: phantom ? h.b.allyUnits.find((t) => t.kind === 'token' && t.uid === 9) : null };
}
function done(h) {
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
}
const rangeOf = (elite, mod, modLv) => attackRangeGrid(composedOf(elite, 0, mod, modLv));

test('夜莺 in every shop form: her operator kit (all three skills authored), the row stats + module attributes, y-2 (RIN-X: its grid), 3 heals (RIN-Y: 4), her bonds / 特质', () => {
  assert.equal(OPERATOR_KITS[CGBIRD], KITS[CGBIRD]);
  for (const f of FORMS_ALL) {
    const { elite, mod, modLv } = f;
    for (const skill of [0, 1, 2]) {
      const { h, u } = field({ elite, mod, modLv, skill });
      const row = rowOf(elite), m = modOf(elite, mod, modLv ?? 1), base = statsOf(elite);
      assert.deepEqual([u.def.charId, u.def.id, u.skill.id, !!u.kit.generic, u.kit.skillSource], [CGBIRD, elite ? B : A, row.skills[skill].skillId, false, 'skills'], label(f));
      assert.deepEqual([u.base.maxHp, u.base.atk, u.base.def, u.base.res, u.base.aspd],
        [base.maxHp + (m?.attr.maxHp ?? 0), base.atk + (m?.attr.atk ?? 0), base.def + (m?.attr.def ?? 0), base.res + (m?.attr.res ?? 0), base.aspd + (m?.attr.aspd ?? 0)], `${label(f)}: stats`);
      assert.deepEqual([u.profile.dmgType, u.profile.heal?.mode, u.profile.heal?.count, u.profile.attack], ['heal', 'multi', elite && mod === RINY ? 4 : 3, 'ranged'], `${label(f)}: 群愈师`);
      const rinx = elite && mod === RINX;
      const mg = rinx ? modOf(true, RINX, modLv).talentChanges.find((t) => t.talentIndex === -1).rangeGrid : row.rangeGrid;
      assert.deepEqual(u.liveRangeGrid, mg, `${label(f)}: range`);
      assert.deepEqual(u.liveRangeGrid, rangeOf(elite, mod, modLv), `${label(f)}: the range the card draws (attackRangeGrid)`);
      assert.equal(mg.length, rinx ? 13 : 12, `${label(f)}: y-2 (+ [0,3])`);
      // 店铺棋子带官方 特质：bonds / garrisonIds 是行自己的（自选形态才是 [] + 派生 bonds —— 那条路已经不在了）
      assert.deepEqual([u.def.bonds, u.def.raw.garrisonIds], [row.bonds, row.garrisonIds], `${label(f)}: bonds / 特质`);
      assert.ok(!u.s.flags.liftoff && !u.s.flags.camou && !u.s.flags.stealth && !u.s.flags.untargetable, `${label(f)}: enemies target her`);
      done(h);
    }
  }
  // E2 Lv1 1346 / 280 / 140 / 15, E2 Lv60 1584 / 326 / 159 / 15 (data/chess.json statsBase); RIN-X +40 / +5 → +65 / +5,
  // RIN-Y +160 HP +5 ASPD → +220 / +7 (stage 3, data/moduleLevels.json)
  assert.deepEqual([statsOf(false).maxHp, statsOf(false).atk, statsOf(true).maxHp, statsOf(true).atk], [1346, 280, 1584, 326]);
  assert.deepEqual([modOf(true, RINX, 1).attr, modOf(true, RINX, 3).attr, modOf(true, RINY, 1).attr, modOf(true, RINY, 3).attr], [{ atk: 40, res: 5 }, { atk: 65, res: 5 }, { maxHp: 160, aspd: 5 }, { maxHp: 220, aspd: 7 }]);
});

test('群愈师 heals 3 allies at once; RIN-Y “莺歌” 4 (stages 1 and 3)', () => {
  for (const f of [{ elite: false }, { elite: true, mod: RINY, modLv: 1 }, { elite: true, mod: RINY, modLv: 3 }, { elite: true, mod: RINX }]) {
    const { elite, mod, modLv } = f;
    const { h, u, a } = field({ elite, mod, modLv, skill: 0 });
    for (const uid of [2, 3, 4, 5]) a(uid).hp = 1000 + uid;
    const n0 = h.hooksOf('attack').length;
    assert.ok(h.runUntil(() => h.hooksOf('attack').slice(n0).some((c) => c.attacker === u), 6), label(f));
    const at = h.hooksOf('attack').slice(n0).find((c) => c.attacker === u);
    assert.equal(new Set(at.targets.map((t) => t.uid)).size, elite && mod === RINY ? 4 : 3, `${label(f)}: heals per attack`);
    done(h);
  }
});

test('S1 治疗强化·γ型 (MANUAL, data DEFAULT): 30 s of ATK +55 % / +70 %, cast on an injured ally in range; 35 / 32 SP from 20', () => {
  for (const elite of [false, true]) {
    const sk = skillOf(elite, S1);
    const { h, u, a } = field({ elite, mod: elite ? RINX : null, skill: 0 });
    assert.deepEqual([u.skill.rule, u.skill.spCost, sk.initSp, sk.duration, sk.bb.atk], ['DEFAULT', elite ? 32 : 35, 20, 30, elite ? 0.7 : 0.55], elite ? 'elite' : 'normal');
    u.skill.gainSp(999);
    a(8).hp = 100; // outside her range: no cast
    h.run(2);
    assert.equal(u.skill.activations, 0, `${elite ? 'elite' : 'normal'}: nobody injured in range`);
    a(2).hp = 100;
    assert.ok(h.runUntil(() => u.skill.active, 5), `${elite ? 'elite' : 'normal'}: cast`);
    approx(u.skill.timeLeft, 30, `${elite ? 'elite' : 'normal'}: 30 s`, 0.01);
    approx(u.s.atk, u.base.atk * (1 + sk.bb.atk), `${elite ? 'elite' : 'normal'}: ATK`);
    h.runUntil(() => !u.skill.active, 35);
    approx(u.s.atk, u.base.atk, `${elite ? 'elite' : 'normal'}: back`);
    done(h);
  }
});

test('S2 法术护盾 (AUTO, data DEFAULT, 2 charges): the next heal gives each of its targets a 屏障 of 50 % / 60 % ATK for 3.5 / 4 s that absorbs arts damage only, and RES +10 / +15 while it holds', () => {
  for (const f of [{ elite: false }, { elite: true, mod: RINY, modLv: 3 }]) {
    const { elite, mod, modLv } = f;
    const sk = skillOf(elite, S2);
    const { h, u, a } = field({ elite, mod, modLv, skill: 1 });
    assert.deepEqual([u.skill.rule, u.skill.maxCharges, u.skill.kind, sk.spCost, sk.bb.atk_scale, sk.bb.duration, sk.bb.magic_resistance],
      ['DEFAULT', 2, 'charges', 10, elite ? 0.6 : 0.5, elite ? 4 : 3.5, elite ? 15 : 10], label(f));
    u.skill.gainSp(999);
    h.run(2);
    assert.equal(u.skill.activations, 0, `${label(f)}: nobody injured, no cast`);
    const hurt = [2, 3, 4, 5].map(a);
    hurt.forEach((x, i) => { x.hp = 1000 + i; });
    assert.ok(h.runUntil(() => u.skill.activations === 1 && hurt.some((x) => x.findBuff('cgbird:barrier')), 5), `${label(f)}: cast with a heal`);
    const got = hurt.filter((x) => x.findBuff('cgbird:barrier'));
    const first = got.map((x) => x.findBuff('cgbird:barrier'));
    assert.equal(got.length, elite && mod === RINY ? 4 : 3, `${label(f)}: every target of that heal`);
    for (const x of got) {
      const b = x.findBuff('cgbird:barrier');
      approx(b.shield, u.s.atk * sk.bb.atk_scale, `${label(f)}: ${sk.bb.atk_scale * 100} % ATK`);
      approx(b.duration, sk.bb.duration, `${label(f)}: ${sk.bb.duration} s`);
      assert.equal(b.shieldType, 'arts', `${label(f)}: arts only`);
      assert.deepEqual(x.findBuff('cgbird:barrierRes')?.mods, { resFlat: sk.bb.magic_resistance }, `${label(f)}: RES bonus`);
    }
    const x = got[0], b = x.findBuff('cgbird:barrier');
    const hp0 = x.hp, sh0 = b.shield;
    h.b.dealDamage(null, x, { amount: 50, type: 'phys', canDodge: false });
    assert.ok(x.hp < hp0, `${label(f)}: physical damage passes`);
    approx(b.shield, sh0, `${label(f)}: the barrier untouched by physical damage`);
    h.b.dealDamage(null, x, { amount: 20, type: 'true' });
    approx(b.shield, sh0, `${label(f)}: … and by true damage`);
    const hp1 = x.hp;
    h.b.dealDamage(null, x, { amount: 30, type: 'arts', canDodge: false });
    approx(x.hp, hp1, `${label(f)}: arts damage absorbed`);
    assert.ok(b.shield < sh0, `${label(f)}: the barrier took it`);
    h.b.dealDamage(null, x, { amount: 1e6, type: 'arts', canDodge: false, resIgnorePct: 1 });
    assert.equal(x.findBuff('cgbird:barrier'), null, `${label(f)}: broken`);
    assert.equal(x.findBuff('cgbird:barrierRes'), null, `${label(f)}: the RES bonus goes with it`);
    h.run(sk.bb.duration + 0.1);
    got.forEach((y, i) => assert.ok(!y.buffs.includes(first[i]), `${label(f)}: the first heal's barrier expired`));
    done(h);
  }
});

test('S3 圣域 (MANUAL, data ACTIVE_RANGE on y-4): cast for an injured ally inside y-4 only; 60 s, range y-4, ATK +40 % / +50 %, allies in it RES ×1.9 / ×2.05 and 15 % / 20 % arts dodge; all back after', () => {
  for (const f of [{ elite: false }, { elite: true }, { elite: true, mod: RINX }]) {
    const { elite, mod, modLv } = f;
    const sk = skillOf(elite, S3);
    const { h, u, a } = field({ elite, mod, modLv, skill: 2 });
    assert.deepEqual([u.skill.rule, sk.duration, sk.spCost, sk.rangeId, sk.bb.atk, sk.bb.magic_resistance, sk.bb.prob],
      ['ACTIVE_RANGE', 60, 120, 'y-4', elite ? 0.5 : 0.4, elite ? 1.05 : 0.9, elite ? 0.2 : 0.15], label(f));
    assert.deepEqual(sk.trigger.customRangeGrid, sk.rangeGrid, `${label(f)}: the trigger grid is its running range`);
    const base = u.liveRangeGrid;
    u.skill.gainSp(999);
    a(8).hp = 100; // outside y-4
    h.run(2);
    assert.equal(u.skill.activations, 0, `${label(f)}: no injured ally in y-4`);
    a(7).hp = 100; // (9,3): y-4 only
    assert.ok(h.runUntil(() => u.skill.active, 2), `${label(f)}: cast for the ally 2 rows down`);
    assert.deepEqual(u.liveRangeGrid, sk.rangeGrid, `${label(f)}: y-4 while it runs`);
    h.run(0.3);
    approx(u.s.atk, u.base.atk * (1 + sk.bb.atk), `${label(f)}: ATK`);
    const auraMods = { resMul: 1 + sk.bb.magic_resistance, dodgeArts: sk.bb.prob };
    for (const uid of [2, 6, 7]) assert.deepEqual(a(uid).findBuff('skill:cgbird:sanctuary')?.mods, auraMods, `${label(f)}: uid ${uid} in y-4`);
    assert.deepEqual(u.findBuff('skill:cgbird:sanctuary')?.mods, auraMods, `${label(f)}: herself`);
    assert.equal(a(8).findBuff('skill:cgbird:sanctuary'), null, `${label(f)}: outside`);
    // RES = (10 + 17 talent) × (1 + v) on an ally (base 10)
    approx(a(7).s.res, Math.min(100, (10 + 17) * (1 + sk.bb.magic_resistance)), `${label(f)}: RES`);
    approx(a(7).s.dodgeArts, sk.bb.prob, `${label(f)}: arts dodge`);
    u.skill.end('test');
    h.run(0.3);
    assert.deepEqual(u.liveRangeGrid, base, `${label(f)}: own range back`);
    for (const uid of [2, 6, 7]) assert.equal(a(uid).findBuff('skill:cgbird:sanctuary'), null, `${label(f)}: uid ${uid} after`);
    done(h);
  }
});

test('T1 白恶魔的庇护: allies in her range RES +17 (herself too, not outside); RIN-X: its range tile too, stage 3 also 受到的治疗效果 ×1.05', () => {
  for (const f of FORMS_ALL) {
    const { elite, mod, modLv } = f;
    const { h, u, a } = field({ elite, mod, modLv, skill: 0 });
    h.run(0.3);
    // heal_scale 只在 RIN-X 的 3 级天赋追加行（data/moduleLevels.json talentChanges，talentIndex 0）里
    const t0 = (modOf(elite, mod, modLv)?.talentChanges ?? []).find((t) => t && t.talentIndex === 0)?.bb ?? {};
    const rinx = elite && mod === RINX, hs = num(t0.heal_scale, 1);
    const want = hs !== 1 ? { resFlat: 17, healingTakenMul: hs } : { resFlat: 17 };
    for (const uid of [2, 3, 4, 5]) assert.deepEqual(a(uid).findBuff('talent:cgbird:res')?.mods, want, `${label(f)}: uid ${uid}`);
    assert.deepEqual(u.findBuff('talent:cgbird:res')?.mods, want, `${label(f)}: herself`);
    assert.deepEqual(a(6).findBuff('talent:cgbird:res')?.mods ?? null, rinx ? want : null, `${label(f)}: (11,5) — the RIN-X tile`);
    for (const uid of [7, 8]) assert.equal(a(uid).findBuff('talent:cgbird:res'), null, `${label(f)}: uid ${uid} outside`);
    approx(a(2).s.res, 10 + 17, `${label(f)}: RES`);
    if (hs !== 1) {
      a(2).hp = 1000;
      const n0 = h.hooksOf('heal').length;
      assert.ok(h.runUntil(() => h.hooksOf('heal').slice(n0).some((c) => c.target === a(2) && c.source === u), 6), `${label(f)}: heals`);
      const c = h.hooksOf('heal').slice(n0).find((x) => x.target === a(2) && x.source === u);
      approx(c.amount, u.s.atk * hs, `${label(f)}: healing received ×${hs}`);
    }
    done(h);
  }
});

test('幻影 (T2): the token of her form — HP 3000 / 4989, RES 75, blocks nothing, taunt 1, no attack; 30 % physical dodge, loses 3 % of its max HP each second', () => {
  for (const f of FORMS_ALL) {
    const { elite, mod, modLv } = f;
    const { h, u, bird } = field({ elite, mod, modLv, skill: 0, phantom: [12, 8] }); // outside her range: no heals on it
    const v = tokenVariant(elite, mod);
    const prob = v.talents.at(-1).bb.prob;
    assert.ok(bird && bird.alive, `${label(f)}: deployed with the board`);
    assert.equal(bird.ownerUnit, u, `${label(f)}: hers`);
    assert.deepEqual([bird.base.maxHp, bird.base.res, bird.s.blockCnt, bird.s.taunt, bird.profile.noAttack], [v.stats.maxHp, 75, 0, 1, true], `${label(f)}: stats`);
    assert.equal(v.stats.maxHp, elite ? 4989 : 3000);
    // data/tokens.json 的召唤物变体只按**行自身状态**生成（夜莺行 equipLevel 1），没有 RIN-Y 3 级那一份 ▸ 每个形态都读
    // data 给的同一个 30%（幻影 40% 闪避是 RIN-Y 3 级天赋文案，召唤物变体里没有对应数据）。
    assert.equal(prob, 0.3, `${label(f)}: the token's own talent prob (data)`);
    approx(bird.s.dodgePhys, prob, `${label(f)}: physical dodge`);
    assert.equal(bird.s.dodgeArts, 0, `${label(f)}: no arts dodge`);
    const hp0 = bird.hp;
    h.run(3.02);
    approx(hp0 - bird.hp, 3 * 0.03 * bird.s.maxHp, `${label(f)}: 3 × 3 % in 3 s`, 1e-6);
    assert.ok(h.hooksOf('damaged').some((c) => c.target === bird && c.dmg?.tags?.includes('hpLoss')), `${label(f)}: a 流失`);
    // enemies: a 30 % dodge on physical hits, none on arts
    let dodged = 0;
    for (let i = 0; i < 400; i++) if (h.b.dealDamage(null, bird, { amount: 1, type: 'phys' }) === 0) dodged++;
    assert.ok(Math.abs(dodged / 400 - prob) < 0.08, `${label(f)}: ${dodged} / 400 dodged`);
    done(h);
  }
});

test('幻影: each 夜莺 deployment adds 2 (RIN-Y stage 3: 3) to her stock, at most 3; a fallen 幻影 comes back on its tile 20 s later using one and paying 5 DP; it stays when she leaves', () => {
  for (const f of [{ elite: true, mod: RINY, modLv: 3 }, { elite: true, mod: RINY, modLv: 1 }, { elite: false }]) {
    const { elite, mod, modLv } = f;
    const { h, u, bird } = field({ elite, mod, modLv, skill: 0, phantom: [12, 8], dp: 50 });
    const t1 = (modOf(elite, mod, modLv)?.talentChanges ?? []).find((t) => t && t.talentIndex === 1)?.bb ?? {};
    const cnt = num(t1.cnt, 2);   // 转瞬即逝的幻影 cnt（RIN-Y 3 级升级行：3）
    assert.equal(u.mem.phantomStock, cnt, `${label(f)}: her deployment gave ${cnt}; the board piece used none`);
    const tile = [bird.tileR, bird.tileC];
    h.b.kill(bird, null);
    assert.ok(!bird.alive && !bird.removed, `${label(f)}: fallen, kept`);
    h.run(19.5);
    assert.ok(!bird.alive, `${label(f)}: not before its 20 s`);
    const dp0 = h.b.players[0].dp;
    assert.ok(h.runUntil(() => bird.alive, 1), `${label(f)}: back after 20 s`);
    assert.deepEqual([bird.tileR, bird.tileC], tile, `${label(f)}: on its own tile`);
    assert.equal(u.mem.phantomStock, cnt - 1, `${label(f)}: one used`);
    approx(dp0 - h.b.players[0].dp, 5, `${label(f)}: its DP cost`);
    approx(bird.hp, bird.s.maxHp, `${label(f)}: full HP`, 0.05);
    approx(bird.s.dodgePhys, tokenVariant(elite, mod).talents.at(-1).bb.prob, `${label(f)}: its talent again`);
    // she leaves: the deployed 幻影 stays; she comes back: +cnt (cap 3)
    h.b.retreat(u);
    h.step();
    assert.ok(bird.alive, `${label(f)}: stays when she leaves`);
    h.b.redeploy(u, { free: true });
    assert.equal(u.mem.phantomStock, Math.min(3, cnt - 1 + cnt), `${label(f)}: +${cnt}, at most 3`);
    // none held: a fallen 幻影 waits
    u.mem.phantomStock = 0;
    h.b.kill(bird, null);
    h.run(30);
    assert.ok(!bird.alive, `${label(f)}: no 幻影 held, none comes`);
    u.mem.phantomStock = 1;
    assert.ok(h.runUntil(() => bird.alive, 1), `${label(f)}: comes as soon as one is held`);
    assert.equal(u.mem.phantomStock, 0);
    done(h);
  }
});

test('幻影 without DP waits for it; an injured operator ally of her range takes the heal and the S2 barrier — a generic heal selector never picks an ally TOKEN (the 幻影), so it gets neither', () => {
  const { h, u, bird, a } = field({ elite: true, mod: RINY, modLv: 3, skill: 1, phantom: [12, 4], dp: 0 });
  // 引擎规则（server/sim/battle/queries.js injuredAlliesInKeys：只选 kind === 'op'）：夜莺的治疗与 S2 屏障都落在
  // **受伤的干员**身上，落不到自己那个受伤的幻影上 —— 幻影靠每秒流失变成「受伤的友方单位」，但不是可选目标。
  const ally2 = a(2);
  h.run(1.2);                              // the 3 %/s drain makes the 幻影 an injured ally of her range
  ally2.hp = 5000;
  assert.ok(bird.hp < bird.s.maxHp, 'the drain made the 幻影 injured');
  u.skill.gainSp(999);
  assert.ok(h.runUntil(() => ally2.findBuff('cgbird:barrier'), 6), 'barrier on the injured operator ally with the next heal');
  assert.ok(h.hooksOf('heal').some((c) => c.source === u && c.target === ally2), 'she healed that ally');
  assert.equal(bird.findBuff('cgbird:barrier'), null, 'no barrier on the 幻影: an ally token is never a heal target');
  assert.ok(!h.hooksOf('heal').some((c) => c.source === u && c.target === bird), 'and no heal reaches it either');
  // no DP: its return waits for the DP
  h.b.kill(bird, null);
  h.run(25);
  assert.ok(!bird.alive, 'no DP: still down');
  h.b.players[0].dp = 5;
  assert.ok(h.runUntil(() => bird.alive, 1), 'back once the DP is there');
  approx(h.b.players[0].dp, 0, 'paid 5');
  done(h);
});
