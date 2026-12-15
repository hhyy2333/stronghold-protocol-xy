// server/match/player/common.js — constants and small helpers shared by the PlayerState method modules
// (server/match/player/*.js) and its constructor (server/match/PlayerState.js).

import { GEO } from '../../../shared/constants.js';

export const HAND_SIZE = GEO.HAND_SIZE;
export const TEMP_SIZE = GEO.TEMP_SIZE;
/** act3 的【装备专用整备区】可见格数（见 GEO.ITEM_ROW 的注释：与干员手牌区彻底分开）。 */
export const ITEM_SIZE = GEO.ITEM_SIZE;
/** g.reward accepts idx 0..5 (shared/protocol.js) */
export const MAX_OFFER_SLOTS = 6;
export const OK = Object.freeze({ ok: true });
export const fail = (error, detail) => (detail ? { error, detail } : { error });
