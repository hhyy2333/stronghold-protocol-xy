// This fork's own emotes (shared/customEmotes.js): three pages of six pictures committed under public/emotes/ — accepted
// by the protocol beside the official 36, appended to the 交流 wheel after them, relayed by a match like any emote.
// The official catalogue stays exactly as it was (test/ui/emotes.test.js holds its 36 and its art); the browser side
// (pages, dots, bubbles) is covered by test/ui/emotes.e2e.test.js (SP_E2E=1).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EMOTES, EMOTE_THEMES } from '../../shared/constants.js';
import {
  CUSTOM_EMOTE_THEMES, CUSTOM_EMOTE_CATALOG, CUSTOM_EMOTES, CUSTOM_EMOTE_ART_PREFIX, customEmoteInfo, isCustomEmote,
} from '../../shared/customEmotes.js';
import { validateC2S } from '../../shared/protocol.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Width / height / colour type of a PNG, read from its IHDR (bytes 16–25). */
function pngHeader(buf) {
  assert.equal(buf.subarray(1, 4).toString(), 'PNG', 'not a PNG');
  assert.equal(buf.subarray(12, 16).toString(), 'IHDR', 'no IHDR');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), bitDepth: buf[24], colorType: buf[25] };
}

describe('custom emote catalogue (shared/customEmotes.js)', () => {
  test('3 pages × 6 = 18 unique ids, appended to the official 36 without touching them', () => {
    assert.equal(CUSTOM_EMOTE_THEMES.length, 3);
    for (const t of CUSTOM_EMOTE_THEMES) {
      assert.equal(t.emotes.length, 6, `${t.themeId} fills one 3×2 page`);
      assert.equal(typeof t.name, 'string');
      assert.match(t.themeId, /^emoticon_custom_[a-z0-9_]+$/, t.themeId);
    }
    assert.equal(CUSTOM_EMOTES.length, 18);
    assert.equal(new Set(CUSTOM_EMOTES).size, 18);
    assert.deepEqual([...CUSTOM_EMOTES], CUSTOM_EMOTE_CATALOG.map((e) => e.id));
    for (const id of CUSTOM_EMOTES) {
      assert.match(id, /^custom_[a-z0-9_]+$/, id);
      assert.ok(!EMOTES.includes(id), `${id} must not collide with an official id`);
      assert.equal(CUSTOM_EMOTE_CATALOG.find((e) => e.id === id).art, `${CUSTOM_EMOTE_ART_PREFIX}${id}.png`);
    }
    // the official side is untouched: an official-only consumer still sees 6 themes × 6 and no custom id
    assert.equal(EMOTE_THEMES.length, 6);
    assert.equal(EMOTES.length, 36);
    for (const id of CUSTOM_EMOTES) assert.equal(EMOTE_THEMES.some((t) => t.emotes.some((e) => e.id === id)), false);
    assert.ok(Object.isFrozen(CUSTOM_EMOTE_THEMES) && Object.isFrozen(CUSTOM_EMOTE_THEMES[0].emotes)
      && Object.isFrozen(CUSTOM_EMOTES) && Object.isFrozen(CUSTOM_EMOTE_CATALOG));
    for (const e of CUSTOM_EMOTE_CATALOG) assert.equal(typeof e.label, 'string');
  });

  test('lookups are safe for any input, and never shadow an official id', () => {
    for (const bad of ['happy', 'custom_', 'custom_slug_wail_', 'CUSTOM_SLUG_WAIL', '__proto__', 'constructor',
      'toString', '', null, undefined, 42, {}]) {
      assert.equal(customEmoteInfo(bad), null, String(bad));
      assert.equal(isCustomEmote(bad), false, String(bad));
    }
    for (const id of EMOTES) assert.equal(isCustomEmote(id), false, `${id} is official`);
    assert.equal(customEmoteInfo('custom_slug_wail').themeId, 'emoticon_custom_slug');
    assert.equal(customEmoteInfo('custom_amiya_breakdown').themeId, 'emoticon_custom_mix');
  });

  test('protocol accepts exactly the official ids plus ours (g.emote { id })', () => {
    for (const id of [...EMOTES, ...CUSTOM_EMOTES]) assert.equal(validateC2S({ t: 'g.emote', id }), null, id);
    for (const id of ['happy', 'custom_', 'custom_slug_wail_2', 'CUSTOM_SLUG_WAIL', 'autochess_room_hello',
      '__proto__', '', 7, null]) assert.notEqual(validateC2S({ t: 'g.emote', id }), null, String(id));
  });
});

describe('custom emote art (public/emotes/)', () => {
  test('every id has a committed 128×128 RGBA PNG served from /emotes/<id>.png', () => {
    for (const e of CUSTOM_EMOTE_CATALOG) {
      const file = path.join(ROOT, 'public', e.art);
      assert.ok(existsSync(file), `${file} is missing (the picture ships in the repository, not in a download)`);
      const buf = readFileSync(file);
      assert.deepEqual(pngHeader(buf), { w: 128, h: 128, bitDepth: 8, colorType: 6 }, `${e.id}: 128×128 RGBA, no palette`);
      assert.ok(buf.length > 2_000 && buf.length < 80_000, `${e.id}: ${buf.length} bytes`);
    }
  });

  test('the directory holds exactly those 18 files (a rename must not leave a stale picture behind)', () => {
    const dir = path.join(ROOT, 'public', 'emotes');
    const want = CUSTOM_EMOTE_CATALOG.map((e) => path.basename(e.art)).sort();
    assert.deepEqual(readdirSync(dir).sort(), want);
  });
});

describe('the wheel (public/js/ui/emotes.js)', () => {
  // the module reads localStorage at call time; the official suite stubs it the same way
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };

  test('pages = the official six, then ours three; paging and the remembered theme cover all nine', async () => {
    const { EMOTE_WHEEL_THEMES, clampPage, themeIndex, wheelEmoteInfo, emoteArtUrls, emoteArtUrl, rememberTheme, lastThemeIndex } =
      await import('../../public/js/ui/emotes.js');
    assert.equal(EMOTE_WHEEL_THEMES.length, 9);
    assert.deepEqual(EMOTE_WHEEL_THEMES.slice(0, 6).map((t) => t.themeId), EMOTE_THEMES.map((t) => t.themeId));
    assert.deepEqual(EMOTE_WHEEL_THEMES.slice(6).map((t) => t.themeId), CUSTOM_EMOTE_THEMES.map((t) => t.themeId));
    assert.deepEqual([clampPage(-1), clampPage(6), clampPage(99), clampPage('x')], [0, 6, 8, 0]);
    assert.equal(themeIndex('emoticon_custom_mix'), 8);
    assert.equal(themeIndex('emoticon_foolsday_amiya'), 4, 'official indexes do not move');
    // one resolver for both kinds: official ids keep their manifest art, ours resolve to the committed file
    assert.equal(wheelEmoteInfo('custom_slug_fight').art, '/emotes/custom_slug_fight.png');
    assert.equal(wheelEmoteInfo('autochess_battle_happy').picId, 'pic_happy_battle');
    assert.equal(wheelEmoteInfo('nope'), null);
    assert.deepEqual(emoteArtUrls('custom_slug_fight'), ['/emotes/custom_slug_fight.png']);
    assert.deepEqual(emoteArtUrls('nope'), []);
    assert.equal(emoteArtUrl('custom_amiya_love'), '/emotes/custom_amiya_love.png');
    // the last used page is remembered across kinds
    store.clear();
    rememberTheme('emoticon_custom_amiya');
    assert.equal(lastThemeIndex(), 7);
    rememberTheme('emoticon_custom_does_not_exist');
    assert.equal(lastThemeIndex(), 7, 'unknown themes are not stored');
  });
});
