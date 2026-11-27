// Custom emotes (自绘表情) — this fork's own pictures, kept strictly apart from the official catalogue.
//
// The 36 official in-match emotes live in shared/constants.js (EMOTE_THEMES / EMOTES / EMOTE_CATALOG): their ids,
// labels and pictures all come from the official tables (display_meta_table, data/emotes.json) and the art itself is
// the game's, which is why it is downloaded or extracted locally and never committed (app/.gitignore, "No game art in
// git"). This module is the opposite case: 18 pictures drawn for this fork, committed to the repository under
// `public/emotes/` and served as plain static files (server/http/static.js maps `/` to `public/`). They need no
// manifest, no mirror fallback and no download: the URL is derived from the id.
//
// They join the 交流 wheel as three EXTRA pages after the official six (public/js/ui/emotes.js EMOTE_WHEEL_THEMES) and
// the protocol accepts their ids beside the official ones (`g.emote { id }`, shared/protocol.js; the match relays them
// like any other emote, server/match/match/intents.js). Nothing here reaches into EMOTE_THEMES: an official-only
// consumer — data/emotes.json, the mirror plan of tools/fetch-assets.mjs, the AI teammates of botEmotes.js — stays
// official-only, and `EMOTES.length` stays 36.
//
// The label is an aria-label, never displayed: our pictures carry no text, exactly like the official ones.
import { N_ } from './i18n.js';

const PREFIX = '/emotes/'; // public/emotes/<id>.png
const ce = (id, label) => Object.freeze({ id, label, art: `${PREFIX}${id}.png` });

/**
 * The wheel pages of our own emotes, in wheel order after EMOTE_THEMES. Six cells per page (the official 3×2
 * emoji_bkg geometry), so the set is three pages of six.
 * @type {ReadonlyArray<{ themeId: string, name: string, emotes: ReadonlyArray<{ id: string, label: string, art: string }> }>}
 */
export const CUSTOM_EMOTE_THEMES = Object.freeze([
  { themeId: 'emoticon_custom_slug', name: N_('表情套组：虫动·新'), emotes: [
    ce('custom_slug_wail', N_('哭喊')),
    ce('custom_slug_smug', N_('得意')),
    ce('custom_slug_laugh', N_('大笑')),
    ce('custom_slug_wow', N_('惊讶')),
    ce('custom_slug_content', N_('满足')),
    ce('custom_slug_bleh', N_('鬼脸')),
  ] },
  { themeId: 'emoticon_custom_amiya', name: N_('表情套组：米米子·新'), emotes: [
    ce('custom_amiya_love', N_('喜欢')),
    ce('custom_amiya_think', N_('思索')),
    ce('custom_amiya_cheer', N_('欢呼')),
    ce('custom_amiya_cry', N_('大哭')),
    ce('custom_amiya_angry', N_('生气')),
    ce('custom_amiya_point', N_('指路')),
  ] },
  { themeId: 'emoticon_custom_mix', name: N_('表情套组：综合'), emotes: [
    ce('custom_slug_love', N_('爱心')),
    ce('custom_slug_thumbup', N_('点赞')),
    ce('custom_slug_fight', N_('加油')),
    ce('custom_amiya_dumb', N_('傻眼')),
    ce('custom_amiya_awkward', N_('为难')),
    ce('custom_amiya_breakdown', N_('崩溃')),
  ] },
].map((t) => Object.freeze({ ...t, emotes: Object.freeze(t.emotes) })));

/** Every custom emote with its theme: `{ id, label, art, themeId }`, in wheel order. */
export const CUSTOM_EMOTE_CATALOG = Object.freeze(CUSTOM_EMOTE_THEMES.flatMap((t) => t.emotes.map((e) => Object.freeze({ ...e, themeId: t.themeId }))));

/** The 18 custom emote ids (the protocol accepts these beside the official EMOTES). */
export const CUSTOM_EMOTES = Object.freeze(CUSTOM_EMOTE_CATALOG.map((e) => e.id));

const CUSTOM_INDEX = new Map(CUSTOM_EMOTE_CATALOG.map((e) => [e.id, e]));

/**
 * Catalog record of a custom emote id, or null — safe for any input, including '__proto__' and a non-string.
 * @param {unknown} id
 * @returns {{ id: string, label: string, art: string, themeId: string } | null}
 */
export const customEmoteInfo = (id) => (typeof id === 'string' && CUSTOM_INDEX.get(id)) || null;

/** True when the id belongs to this fork's own emotes (not the official 36). */
export const isCustomEmote = (id) => customEmoteInfo(id) !== null;

/** Prefix of the committed art (`/emotes/<id>.png`); an id is in CUSTOM_EMOTES before its file is ever requested. */
export const CUSTOM_EMOTE_ART_PREFIX = PREFIX;
