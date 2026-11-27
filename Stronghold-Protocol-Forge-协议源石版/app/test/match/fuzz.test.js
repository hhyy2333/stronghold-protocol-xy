// Protocol fuzz: random VALID-SHAPED intents (they pass shared/protocol.js validateC2S) in random phases, random
// disconnects/reconnects/leaves and random time jumps never throw, always answer { ok } or { error: ERR.* }, never
// report an internal error and never corrupt the invariants (pool accounting, funds, slots, legality, merges).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateC2S, C2S } from '../../shared/protocol.js';
import { ERR, EMOTES } from '../../shared/constants.js';
import { createRng } from '../../server/sim/rng.js';
import { DATA, makeMatch, checkInvariants } from './harness.js';

const GAME = Object.keys(C2S).filter((t) => t.startsWith('g.') && t !== 'g.leave');
const BANDS = Object.keys(DATA.bands);
// Every intent of C2S needs a valid-shaped body here: a case that is missing makes the RNG's pick fail the
// `validateC2S` assertion below, which is a hole in the fuzz, not a server bug.
const CHESS_IDS = Object.keys(DATA.chess);
const PLAYER_HEXES = Object.keys(DATA.hextech.playerHexes);
const ENEMY_HEXES = Object.keys(DATA.hextech.enemyHexes);
const BOSS_IDS = Object.keys(DATA.bosses);
/** 自选槽位的 id（从数据算：规程 12 个）—— `g.diyBring` 的合法形状要用到。 */
const DIY_SLOT_IDS = Object.keys(DATA.backups?.diy?.slots || {});

function randomIntent(rng, m, ps) {
  const t = rng.pick(GAME);
  const pieces = [];
  if (ps) {
    for (const p of [...ps.board.values(), ...ps.hand, ...ps.temp]) {
      if (!p) continue;
      pieces.push(p.uid);
      for (const it of p.items || []) pieces.push(it.uid);
    }
  }
  const uid = () => (pieces.length && rng() < 0.8 ? rng.pick(pieces) : 1 + rng.int(5000));
  const to = () => (rng() < 0.6 ? { area: 'board', row: rng() < 0.8 ? 9 + rng.int(4) : rng.int(19), col: rng() < 0.8 ? 2 + rng.int(9) : rng.int(21) } : { area: 'hand', idx: rng.int(10) });
  switch (t) {
    case 'g.infoReady': return { t, setupRevision: m.setupRevision ?? 0 };
    case 'g.band': return { t, bandId: rng() < 0.8 ? rng.pick(BANDS) : rng.pick(['constructor', '__proto__', 'band_x', 'a'.repeat(64)]) };
    // 规程 选择自编：`slots` 是本局带进来的槽位 id 列表（0–12 条，空数组 = 禁用自选）。形状合法即可 ——
    // 引擎在非 CUSTOM_CHECK 阶段回 WRONG_PHASE，名单外的 id 回 BAD_TARGET，两条都是被封住的正常路径。
    case 'g.diyBring': return { t, slots: Array.from({ length: rng.int(4) }, () => rng.pick(DIY_SLOT_IDS)) };
    case 'g.buy': return { t, slot: rng.int(16) };
    // 策略指令（DESIGN §21.27）：四种目标形态各造一条合法形状，另一个字段缺失 —— 引擎按策略自己的 targetType 判，
    // 目标形态不匹配时回 BAD_TARGET（不是 BAD_MSG），所以这里只要形状合法即可。
    case 'g.command': {
      const kind = rng.int(4);
      if (kind === 0) return { t };
      if (kind === 1) return { t, uid: uid() };
      if (kind === 2) return { t, slot: rng.int(16) };
      return { t, row: 9 + rng.int(4), col: 2 + rng.int(9) };
    }
    case 'g.sell': case 'g.destroy': return { t, uid: uid() };
    // 行为开关 `unequip`（DESIGN §28.43.1）：body 是 `{ itemUid }`。没有这一行时 fuzz 会自己造一条
    // `{ t: 'g.unequip' }` 的非法消息，把「协议表里每个意图都要有合法 body」这条自检判红。
    case 'g.unequip': return { t, itemUid: uid() };
    case 'g.move': return { t, uid: uid(), to: to() };
    case 'g.equip': return { t, itemUid: uid(), targetUid: uid() };
    case 'g.art': return { t, itemUid: uid(), row: rng.int(19), col: rng.int(21) };
    case 'g.reward': case 'g.choice': return { t, idx: rng.int(6) };
    // 海克斯 (DESIGN §29): the validator caps the index at 2 (the player's own three offers)
    case 'g.hex': return { t, idx: rng.int(3) };
    case 'g.hexReroll': return { t };
    // 第 6 回合的「舍弃换随机」(业主 2026-10-30): `ids` is 1–2 owned card ids. The fuzz only needs a legal SHAPE — it rarely
    // stands in R6's prep, and the engine answers WRONG_PHASE / BAD_TARGET for everything else.
    case 'g.hexRecycle': return { t, ids: rng() < 0.5 ? [rng.pick(PLAYER_HEXES)] : [rng.pick(PLAYER_HEXES), rng.pick(PLAYER_HEXES)] };
    case 'g.ready': return { t, ready: rng() < 0.4 };
    case 'g.emote': return { t, id: rng.pick(EMOTES) };
    case 'g.watch': return { t, fieldId: rng.pick(['n:p_0', 'n:p_1', 'n:ai_0', 'u', 'b1', 'b2', 'zz', '']) };
    case 'g.autoplay': return { t, on: rng() < 0.05 };
    case 'g.pause': return { t, on: rng() < 0.5 };
    // 休整期自由更换技能 / 模组 (2026-10-12): a per-operator increment naming ONE field of one operator
    case 'g.loadout': return {
      t,
      entries: { [rng.pick(CHESS_IDS)]: rng() < 0.5 ? { skill: rng.int(10) } : (rng() < 0.5 ? { module: 'none' } : { skill: rng.int(10), module: 'none' }) },
    };
    // 测试场 (2026-10-11): accepted only in a `test: true` room, so these are always refused here — the point is the wire
    case 'g.testFunds': return { t, amount: 1 + rng.int(999) };
    case 'g.testHex': return { t, hexId: rng.pick(PLAYER_HEXES) };
    case 'g.testEnemyHex': return { t, hexId: rng.pick(ENEMY_HEXES) };
    // 测试场 直接到 boss 战（2026-10-21）: `bossId` is optional, so both the empty body and a named leader are shapes
    case 'g.testBoss': return rng() < 0.5 ? { t } : { t, bossId: rng.pick(BOSS_IDS) };
    // 测试场 买任何干员（业主 2026-10-26）: `chessId` is any id the data knows — the engine refuses the ones the shop could
    // never offer (an elite, a 自选 slot, a hidden record) with BAD_TARGET, and the fuzz only needs a legal SHAPE.
    case 'g.testChess': return { t, chessId: rng.pick(CHESS_IDS) };
    default: return { t };
  }
}

function fuzzOne(seed, { fake }) {
  const rng = createRng(seed * 7919);
  const mode = rng() < 0.3 ? 'solo' : 'coop';
  const difficulty = rng.pick(['FUNNY', 'NORMAL', 'HARD', 'ABYSS']);
  const humans = mode === 'solo' ? 1 : 1 + rng.int(3);
  const bots = mode === 'solo' ? 0 : rng.int(3);
  const h = makeMatch({ mode, difficulty, humans, bots, seed, fake, captureFrames: false, checkFrames: true, script: () => ({ duration: 2 + rng.int(6), leaks: {} }) });
  const m = h.m;
  m.start();
  const humanIds = [...m.players.values()].filter((p) => !p.isBot).map((p) => p.playerId);
  let intents = 0;
  for (let step = 0; step < 2500 && h.ended == null; step++) {
    const r = rng();
    const pid = rng.pick(humanIds);
    const ps = m.players.get(pid);
    if (r < 0.82) {
      const msg = randomIntent(rng, m, ps);
      assert.equal(validateC2S(msg), null, `fuzz produced an invalid message ${JSON.stringify(msg)}`);
      const res = m.handle(pid, msg);
      intents++;
      assert.ok(res && (res.ok === true || (typeof res.error === 'string' && Object.hasOwn(ERR, res.error))), `bad reply ${JSON.stringify(res)} to ${JSON.stringify(msg)}`);
      assert.notEqual(res.error, ERR.INTERNAL, `internal error on ${JSON.stringify(msg)}`);
    } else if (r < 0.85) {
      m.onDisconnect(pid);
    } else if (r < 0.88) {
      m.onReconnect(pid);
    } else if (r < 0.882 && humanIds.filter((id) => !m.players.get(id).left).length > 1) {
      m.onLeave(pid);
    } else if (r < 0.96) {
      h.sched.advance(rng.int(3000));
    } else {
      for (let k = 0; k < 20; k++) if (!h.sched.runNext()) break;
    }
    if (step % 20 === 0) checkInvariants(m);
  }
  // finish the match: everyone left on AI 托管
  for (const ps of m.players.values()) if (!ps.isBot && !ps.left) m.handle(ps.playerId, { t: 'g.autoplay', on: true });
  h.drive(() => h.ended != null);
  assert.ok(h.ended, `seed ${seed}: match did not end (${m.phase} R${m.round})`);
  assert.equal(h.endedCount, 1);
  assert.equal(m.errorCount, 0, `seed ${seed}: ${JSON.stringify(m.errors.slice(0, 3))}`);
  assert.equal(m.dispatcher.errors, 0);
  assert.deepEqual(h.sched.errors, []);
  assert.deepEqual(h.badFrames, []);
  checkInvariants(m);
  m.dispose();
  return intents;
}

test('fuzz with FakeBattle: 60 matches of random intents / connection churn / time jumps', () => {
  let n = 0;
  for (let seed = 1; seed <= 60; seed++) n += fuzzOne(seed, { fake: true });
  assert.ok(n > 10000, `${n} intents`);
});

test('fuzz with the real simulation: 8 matches', () => {
  for (let seed = 101; seed <= 108; seed++) fuzzOne(seed, { fake: false });
});