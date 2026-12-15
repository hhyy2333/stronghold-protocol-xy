// Player report after the public 0.1.0 release (relayed, untested by the user): "奥术盟约不生效". Measured on the real
// product path — a 险境 match's own normal battle (Match._normalOpts: the player's board, bonds, loadouts, the round's
// wave) and the same battle built from its BattleSpec as the browser does (spec.js createBattleFromSpec) — the bond
// works, on the server path and on the browser path alike. (What a player could see instead — 标准 never activates
// 奥术 — is test/ui/feedback1b-bonds.test.js.)
//
// 2026-11-15: 奥术's battle semantics moved to act3, and act2's arts-vulnerability debuff is GONE
// (server/sim/content/bonds/arcane.js; bonds/addon/battle.js no longer implements it). This file keeps its original
// purpose — the bond must WORK on the real product path — and now asserts the act3 numbers:
//   · ① a member's damage rides one extra ARTS hit of 攻击力 × (atk_base + atk_per_stack·L), tag 'bond:arcane:extra';
//   · ② at the 3-member tier every damage an enemy takes costs it 1 RES (cap min(100, 30·(1 + 0.05·L))).
// The per-effect boundaries (predicates, the exact cap, the 隐匿 reveal) live in test/sim/act3-vma-bonds.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, give, legalTileFor, withoutHextech } from '../match/harness.js';
import { tileKey } from '../../server/match/board.js';
import { buildBattleSpec, createBattleFromSpec } from '../../server/sim/spec.js';

/** act3 官方黑板（V3_1 · effectBuffInfoDataDict.bondeffect_arcane）；数据层还没换键时引擎用同一份 DEFAULTS。 */
const ATK_BASE = 0.2;
const ATK_PER_STACK = 0.004;
const EXTRA = 'bond:arcane:extra';
const RES_KEY = 'bond:arcane:res';

/** 本局可用的【奥术】成员（普通形态、池里有货）：名单随数据层重排，测试不写死棋子 id。 */
function membersOf(m, n) {
  const rec = m.gd.bond('arcaneShip');
  const ids = (rec.members || []).filter((id) => !/_b$/.test(id) && m.pool.has(id) && m.gd.chess(id));
  assert.ok(ids.length >= n, `池里至少 ${n} 名【奥术】成员（现在 ${ids.length}）`);
  return ids.slice(0, n);
}

/** 开一局并把这个盟约的 n 名成员摆上场（seed / round 与从前一致）。 */
function setupWithMembers(n, seed = 7, round = 5) {
  // no 海克斯 draft: 因小失大 (附加盟约 need 1 fewer member) would raise this bond's count and tier (HANDOVER §27.5)
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', humans: 1, seed, data: withoutHextech() }).start();
  h.toPrep(1);
  h.ps('p_0').lp = 9999;
  h.toPrep(round);
  const m = h.m, ps = h.ps('p_0');
  for (const p of [...ps.board.values()]) if (p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  const used = new Set();
  for (const id of membersOf(m, n)) { const t = legalTileFor(m, ps, id, used); used.add(tileKey(t[0], t[1])); give(m, ps, id, 'board', t); }
  ps.recompute();
  return { m, ps };
}

/**
 * 跑完一场真实战斗，回收【奥术】的账：
 *   · extras: 每次「附加法术伤害」的 { amount, atk, type }（tag 'bond:arcane:extra'）
 *   · res:    战斗里敌人身上累计减抗 buff 见过的最大值
 *   · killed / dealt：结算面板（浏览器那一份要与它逐位相同）
 */
function run(b, pid) {
  const extras = [];
  let res = 0;
  // 'hit' 是减免之前的那一跳（damaged 的 amount 已经过 RES / 减伤），所以附加量在 hit 上量
  b.on('hit', (c) => {
    const tags = Array.isArray(c.dmg?.tags) ? c.dmg.tags : [];
    if (!tags.includes(EXTRA)) return;
    extras.push({ amount: c.dmg.amount, atk: c.source ? c.source.s.atk : 0, type: c.dmg.type });
  });
  b.on('damaged', (c) => {
    const t = c.target;
    if (t && t.side === 'enemy') {
      const buff = t.findBuff(RES_KEY);
      if (buff && buff.data && buff.data.n > res) res = buff.data.n;
    }
  });
  for (let n = 0; !b.finished && n < 30 * 400; n++) b.step();
  const pp = b.result().perPlayer[pid];
  return { extras, res, killed: pp.killed, dealt: Math.round(pp.damageDealt) };
}

test('奥术 on a real 险境 battle: each damage instance rides one extra arts hit of 攻击力×(0.2+0.004·L); the browser battle is identical', () => {
  const { m, ps } = setupWithMembers(2);
  assert.equal(ps.bonds.arcaneShip.active, true, 'premise: 奥术 active at 2 members');
  for (const L of [0, 50]) {
    const opts = m._normalOpts(ps);
    opts.players[0].bonds.arcaneShip.layers = L;
    const srv = run(m.newBattle(opts), ps.playerId);
    const want = ATK_BASE + ATK_PER_STACK * L;
    assert.ok(srv.extras.length > 0, `L${L}: the extra hit really happens (${srv.extras.length} instances)`);
    for (const x of srv.extras) {
      assert.equal(x.type, 'arts', 'the rider is an ARTS hit');
      assert.ok(x.atk > 0, 'a source operator rode it');
      assert.ok(Math.abs(x.amount - x.atk * want) < 1e-6, `L${L}: 攻击力×${want}, got ${x.amount} of ${x.atk}`);
    }
    // the browser path: the same spec, the same battle
    const spec = buildBattleSpec({ ...opts, stageId: m.stageId, battleId: 't', boss: null });
    const cli = run(createBattleFromSpec(spec, m.ds), ps.playerId);
    assert.deepEqual([cli.killed, cli.dealt, cli.extras.length], [srv.killed, srv.dealt, srv.extras.length], `L${L}: browser = server`);
    // without the bond nothing is ridden
    const offOpts = m._normalOpts(ps);
    offOpts.players[0].bonds.arcaneShip = { ...offOpts.players[0].bonds.arcaneShip, active: false, tier: 0 };
    assert.equal(run(m.newBattle(offOpts), ps.playerId).extras.length, 0, 'inactive: no rider');
  }
  m.dispose();
});

test('奥术 with 3 different members: every damage an enemy takes costs 1 RES, climbing to the cap and never past it', () => {
  const { m, ps } = setupWithMembers(3);
  assert.equal(ps.bonds.arcaneShip.tier, 2, 'premise: 3 人档');
  const res = run(m.newBattle(m._normalOpts(ps)), ps.playerId);
  assert.ok(res.res >= 5, `the RES cut really stacks (${res.res})`);
  assert.ok(res.res <= 100, `never past magic_res_max_min = 100 (${res.res})`);
  // 0 层的上限 = |magic_res_max_base| = 30（战斗内可能叠过层，所以这里只钉硬上限；精确公式在 act3-vma-bonds.test.js）
  const L0 = ps.bonds.arcaneShip.layers || 0;
  // 战斗内可能叠层，所以这里钉的是「不超过按当前层数算的上限」；精确公式在 act3-vma-bonds.test.js
  assert.ok(res.res <= Math.min(100, 30 * (1 + 0.05 * L0)) + 1e-9, 'cap follows the layers: ' + res.res + ' at L=' + L0);
  m.dispose();
});
