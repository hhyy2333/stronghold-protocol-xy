// test/content/chess_char_3_71-alga.test.js — 奥尔佳 (char_4245_alga) as the 乌萨斯 chess chess_char_3_71_a
// (kit server/sim/content/kits/ops/chess_char_3_71-alga.js), fielded the production way (data/chess.json through
// simdata getChess): normal (E2 Lv1, rank 4, no module) and elite (E2 Lv60, rank 7, module 来自昨天 stage 1).
// Numbers come from the record; kits/README.md checklist (skills, talent aura + target priority, range, statuses).
// Run: node --test test/content/chess_char_3_71-alga.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { KITS } from '../../server/sim/content/kits/index.js';
import kitFile from '../../server/sim/content/kits/ops/chess_char_3_71-alga.js';

const CHESS = JSON.parse(readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8'));
const A = 'chess_char_3_71_a', B = 'chess_char_3_71_b';
const CHAR = 'char_4245_alga';
const S1 = 'skchr_alga_1', S2 = 'skchr_alga_2';
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const rec = (id) => CHESS[id];
const sk = (id, sid) => rec(id).skills.find((s) => s.skillId === sid);
const ENEMIES = {
  enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0 }),
  enemy_elite: enemyRec({ key: 'enemy_elite', hp: 1e9, speed: 0, mass: 0, rank: 'ELITE' }),
};

/** 奥尔佳 at (10,5) + an ally at (10,6) — her 周围8格. */
function field({ id = A, skillIndex = 1, row = 10, col = 5, enemies = [], seed = 5 } = {}) {
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 600, autoFinish: false, seed,
    flags: { dpPerSec: 0, dpMax: 999 }, hooks: ['damaged', 'skillStart', 'skillEnd', 'attack', 'statusApplied'], captureNoisy: true,
    enemies,
    units: [{ uid: 1, chessId: id, skillIndex, row, col }, { uid: 2, chessId: 'chess_char_1_01_a', row, col: col + 1 }],
  });
  h.step();
  return { h, u: h.unit(1), a: h.unit(2) };
}
const done = (h) => { checkInvariants(h.b); assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0])); };

test('the chess row runs its own kit: 教官 (120 % vs an unblocked target), 只为我的答案 as the default skill', () => {
  assert.equal(KITS[A], kitFile[A]);
  assert.equal(rec(B).baseId, A);
  for (const id of [A, B]) {
    for (const [i, s] of rec(id).skills.entries()) {
      const { h, u } = field({ id, skillIndex: i });
      assert.deepEqual([u.def.charId, u.skill.id, !!u.kit.generic, u.kit.skillSource], [CHAR, s.skillId, false, 'skills'], `${id} ${i}`);
      approx(u.profile.unblockedScale, rec(id).trait.bb.atk_scale, `${id}: 教官`);
      done(h);
    }
    assert.equal(rec(id).skill.skillId, S2, 'defaultSkillIndex 1 = 只为我的答案');
  }
});

test('T1 先声夺人: the 8 neighbours gain atk%, plus the elite part while an ELITE / BOSS enemy stands in her range', () => {
  const t0 = rec(A).talents[0].bb;
  const plain = field();
  approx(plain.a.s.atk, plain.a.base.atk * (1 + t0['alga[atk_up].atk']), 'the neighbour ATK aura');
  assert.ok(plain.a.findBuff('talent:alga:aura'));
  approx(plain.u.s.atk, plain.u.base.atk, 'she is not one of her own 周围8格');
  done(plain.h);
  const withElite = field({ enemies: [{ key: 'enemy_elite', time: 0, route: 0, pos: [10, 7] }] });
  withElite.h.run(1.5);                                 // the aura refreshes every 0.5 s
  approx(withElite.a.s.atk, withElite.a.base.atk * (1 + t0['alga[atk_up].atk'] + t0['alga[check_enemy].atk']), 'ATK aura with the elite part');
  done(withElite.h);
});

test('S2 只为我的答案: ATK +atk%, its own 3-2 range, talent_scale on the aura, and 停顿 / 嘲讽 on every hit', () => {
  const { h, u, a } = field({ enemies: [{ key: 'enemy_dummy', time: 0, route: 0, pos: [10, 7] }] });
  const b2 = sk(A, S2).bb;
  const baseAtk = u.s.atk;
  u.skill.sp = u.skill.spCost;
  assert.ok(h.runUntil(() => u.skill.active, 5), 'the skill cast (an enemy in its 技能范围)');
  approx(u.s.atk, baseAtk * (1 + b2.atk), 'ATK +atk%');
  assert.deepEqual(u.liveRangeGrid, sk(A, S2).rangeGrid, '攻击距离延长 to 3-2');
  const t0 = rec(A).talents[0].bb;
  h.run(0.7);                                            // the aura refreshes every 0.5 s
  approx(a.s.atk, a.base.atk * (1 + t0['alga[atk_up].atk'] * b2.talent_scale), 'the aura is scaled while S2 runs');
  const e = h.enemy('enemy_dummy');
  assert.ok(h.runUntil(() => h.hooksOf('statusApplied').some((c) => c.target === e && c.status === 'sluggish'), 10), '停顿 on hit');
  const st = h.hooksOf('statusApplied').filter((c) => c.target === e);
  assert.ok(st.some((c) => c.status === 'sluggish' && Math.abs(c.duration - b2['attack@debuff_duration']) < 1e-6), '停顿 duration');
  assert.ok(st.some((c) => c.status === 'taunt'), '更容易受到友方攻击 (taunt)');
  done(h);
});

test('S1 交叉施压: the next attack at atk_scale × ATK, twice', () => {
  const { h, u } = field({ skillIndex: 0, enemies: [{ key: 'enemy_dummy', time: 0, route: 0, pos: [10, 6] }] });
  const b1 = sk(A, S1).bb;
  const e = h.enemy('enemy_dummy');
  assert.ok(h.runUntil(() => h.hooksOf('damaged').filter((c) => c.source === u && c.target === e && c.dmg?.isSkill).length >= 2, 10), 'two skill hits');
  const hits = h.hooksOf('damaged').filter((c) => c.source === u && c.target === e && c.dmg?.isSkill);
  const atk = u.s.atk;
  const mul = e.blockedBy === u ? 1 : u.profile.unblockedScale;   // 教官: 120 % on a target she does not block
  approx(hits[0].dmg.amount, atk * b1.atk_scale * mul, 'atk_scale × ATK (before mitigation)');
  assert.ok(hits.length >= 2, '连续攻击两次');
  done(h);
});
