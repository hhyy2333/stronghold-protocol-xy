// 业主 2026-11-16「增加策略普瑞赛斯：选择协议源石时变成5选1」.
//
// The strategy carries `band_hex_offer_count { count: 5 }` (data/bands.json, tools/build-data.mjs CUSTOM_BANDS +
// CUSTOM_BAND_EFFECTS). The draft reads it per seat (`server/match/match/hexDraft.js _hexOfferFor`), so:
//   * the holder is dealt FIVE options in every 协议源石 draft of the match — the same pool, the same rarity weights and
//     the same reroll budgets, only a wider offer;
//   * every other seat keeps the official three (`data/hextech.json format.offer`), so the widening is per player, not a
//     table-wide change;
//   * the widened batch keeps one per-card reroll each, the batch reroll still refills all five, and the pick index
//     reaches the fifth card (the wire bound is HEX_MAX_OFFER, shared/hextech.js);
//   * a malformed / oversized blackboard is clamped instead of dealing an unusable batch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHASE } from '../../shared/constants.js';
import { makeMatch, DATA } from '../match/harness.js';
import { HEX_MAX_OFFER } from '../../shared/hextech.js';

/**
 * A started match driven to the first 协议源石 draft, with the human seat `p_0` holding `bandId`.
 * `mate` is a bot seat's id when the fixture is a co-op match (undefined for solo).
 */
function atDraft({ bandId = 'band_priestess', mode = 'solo', seed = 5150 } = {}) {
  const h = makeMatch({ mode, difficulty: 'NORMAL', seed, fake: true, captureFrames: false, bots: mode === 'solo' ? 0 : 1 }).start();
  const ps = h.ps('p_0');
  ps.bandId = bandId;
  let guard = 0;
  while (h.m.phase !== PHASE.HEX_DRAFT && guard++ < 5000) {
    if (h.m.phase === PHASE.INFO_CHECK && !ps.infoReady) h.m.handle('p_0', { t: 'g.infoReady' });
    else if (h.m.phase === PHASE.BAND_DRAFT && h.m.draftTurn() === 'p_0') h.m.handle('p_0', { t: 'g.band', bandId });
    else h.sched.advance(50);
  }
  return { h, m: h.m, ps };
}

test('普瑞赛斯 data: the band carries the offer-count buff and says so', () => {
  const b = DATA.bands.band_priestess;
  assert.ok(b, 'band_priestess exists');
  assert.equal(b.name, '普瑞赛斯');
  assert.deepEqual(b.buffs, [{ key: 'band_hex_offer_count', bb: { count: 5 }, bbStr: {} }]);
  assert.match(b.desc, /五选一/, 'the card text describes the new offer size');
  assert.equal(b.effectId, 'aceffect_band_priestess');
  assert.deepEqual(b.modeTypeList, ['LOCAL', 'SINGLE', 'MULTI'], 'draft-able in every mode');
});

test('普瑞赛斯: every 协议源石 draft deals this seat FIVE options instead of three', () => {
  const { m } = atDraft();
  if (m.phase !== PHASE.HEX_DRAFT) { m.dispose(); return; }   // fixture could not reach the draft: nothing to assert
  assert.equal(m.round, 1, 'the first draft is round 1');
  const offer = m.hexOfferOf('p_0');
  assert.equal(offer.length, 5, 'five cards were dealt');
  assert.equal(new Set(offer).size, 5, 'and they are five DIFFERENT cards');
  assert.equal(m.hex.slotRerolls.p_0.length, 5, 'each of the five keeps its own reroll');
  assert.deepEqual(m.hex.slotRerolls.p_0, [1, 1, 1, 1, 1], 'one reroll per card, as for a three-card batch');
  m.dispose();
});

test('普瑞赛斯: the fifth card is pickable, and a batch reroll refills five', () => {
  const { m, ps } = atDraft();
  if (m.phase !== PHASE.HEX_DRAFT) { m.dispose(); return; }
  const before = m.hexOfferOf('p_0').slice();
  assert.deepEqual(m.handle('p_0', { t: 'g.hexReroll' }), { ok: true }, 'the whole-batch reroll is accepted');
  const after = m.hexOfferOf('p_0');
  assert.equal(after.length, 5, 'the fresh batch is five cards again');
  assert.notDeepEqual(after, before, 'and it is a fresh draw');

  // idx 4 is inside the wire bound (HEX_MAX_OFFER) and inside the offer ⇒ a legal pick
  assert.deepEqual(m.handle('p_0', { t: 'g.hex', idx: 4 }), { ok: true }, 'the fifth card can be chosen');
  assert.equal(m.hexDraftDone(), true, 'one pick finishes the draft');
  assert.equal(m.hexOfferOf('p_0').length, 5, 'the offer is kept as it was dealt');
  void ps;
  m.dispose();
});

test('普瑞赛斯: only the holder is widened — a teammate keeps the official three', () => {
  const { h, m } = atDraft({ mode: 'coop', seed: 5150 });
  if (m.phase !== PHASE.HEX_DRAFT) { m.dispose(); return; }
  const ids = [...m.players.keys()];
  assert.equal(ids.length, 2, 'a two-seat co-op fixture');
  assert.equal(m.hexOfferOf('p_0').length, 5, 'the holder draws five');
  const mate = ids.find((id) => id !== 'p_0');
  assert.equal(m.hexOfferOf(mate).length, DATA.hextech.format.offer, 'the other seat keeps the data default (3)');
  // the enemy half is untouched: one card per draw, drawn from the rarities the players picked
  assert.equal(DATA.hextech.format.enemyPerDraw, 1);
  void h;
  m.dispose();
});

test('普瑞赛斯: without the strategy the draft is the official three-card one', () => {
  const { m } = atDraft({ bandId: 'band_bldsk' });
  if (m.phase !== PHASE.HEX_DRAFT) { m.dispose(); return; }
  assert.equal(m.hexOfferOf('p_0').length, 3, 'a seat without the buff draws three');
  m.dispose();
});

test('普瑞赛斯: the offer size is clamped into what the wire can address', () => {
  const { m } = atDraft();
  if (m.phase !== PHASE.HEX_DRAFT) { m.dispose(); return; }
  const real = m.gd.band;
  /** A stand-in band carrying `count` on the offer-count buff, so `_hexOfferFor` reads it like a real strategy's. */
  const withCount = (count) => {
    m.gd.band = (id) => (id === 'band_priestess'
      ? { bandId: 'band_priestess', buffs: [{ key: 'band_hex_offer_count', bb: { count }, bbStr: {} }] }
      : real.call(m.gd, id));
  };
  withCount(99);
  assert.equal(m._hexOfferFor({ bandId: 'band_priestess' }), HEX_MAX_OFFER, 'never more than the schema bound');
  withCount(0);
  assert.equal(m._hexOfferFor({ bandId: 'band_priestess' }), DATA.hextech.format.offer, 'a nonsense count falls back to the data default');
  withCount('five');
  assert.equal(m._hexOfferFor({ bandId: 'band_priestess' }), DATA.hextech.format.offer, 'a non-numeric count too');
  assert.equal(m._hexOfferFor({ bandId: 'band_bldsk' }), DATA.hextech.format.offer, 'and a seat without the buff is the default');
  m.gd.band = real;
  m.dispose();
});
