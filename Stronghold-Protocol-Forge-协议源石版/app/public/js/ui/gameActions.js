// In-match intents (`g.*`, DESIGN §8.2) with uniform error handling: every request goes through
// `act()`, which plays a UI sound on success, shows the ERR_TEXT toast on failure and never throws.
// The UI never mutates state optimistically — it waits for the next m.private / m.public push.
// `net.request` is looked up at call time so the dev mock harness can stub it.

import { net } from '../net.js';
import { toastError } from './toasts.js';
import { audio } from '../audio.js';
import { localAsset } from '../data.js';

const SUCCESS_SFX = {
  'g.buy': 'buy', 'g.sell': 'sell', 'g.refresh': 'refresh', 'g.freeze': 'freeze', 'g.levelUp': 'levelup',
  'g.move': 'drop', 'g.equip': 'equip', 'g.art': 'artPlace', 'g.reward': 'pick', 'g.choice': 'pick',
  'g.band': 'confirm', 'g.bandSkip': 'back', 'g.infoReady': 'ready', 'g.emote': 'emote', 'g.destroy': 'back',
  'g.unequip': 'back', 'g.command': 'confirm',
  'g.hex': 'pick', 'g.hexReroll': 'refresh',
};

/**
 * The 协议源石 draft's own cue (DESIGN §29): the sounds unpacked into the local client's hextech/audio folder.
 * `localAsset` returns null when the local client has none, and audio.playUrl(null) is a no-op — so the caller's
 * named sfx above still plays. Ported from the 0.3.0 tree.
 */
const hexCue = (name) => localAsset('hextech/audio', name);

/**
 * 这一局的声明允不允许卸下已装备的装备（行为开关 `unequip`，DESIGN §28.43.1）。
 *
 * 客户端要知道这一格才能决定**画不画那个「卸下」按钮** —— 缺省档（`official`）下不画，于是**缺省界面逐字节不变**。
 * 写入点是 `public/js/roomMods.js`（`welcome.mods` 变化时用**那一份既有的** `mergeBehaviourDecls` + `behaviourValue`
 * 合成后调 `setUnequipAllowed`，与 `morphPairing` 走同一条路：客户端不自己实现一遍合并规则）。放在这里而不是
 * `detailPanel.js`，是因为这里同时是**发送点**（`unequip`），读数与发数不分家；也避免 UI 模块之间多一条 import。
 */
let unequipOn = false;
/** 记下这一页的有效档位（由 `roomMods.js` 从 `welcome.mods.packs[].behaviour` 合成后调用）。 */
export function setUnequipAllowed(on) { unequipOn = on === true; }
/** 当前档位（缺省 / 没声明 ⇒ `false` = 官方：装上的装备不画「卸下」）。 */
export function unequipAllowed() { return unequipOn; }

let inflight = 0;
const busyListeners = new Set();
const emitBusy = () => { for (const fn of [...busyListeners]) { try { fn(inflight); } catch { /* ignore */ } } };

/** Subscribe to the number of in-flight intents (for subtle busy indicators). */
export function onBusy(fn) { busyListeners.add(fn); return () => busyListeners.delete(fn); }

// Single-flight shop refresh (GitHub #501, single-ptilopsis): under a high RTT the shop has not answered yet while the
// player taps 刷新 again — every extra g.refresh the client sends is a paid refresh (server/match intents.js → ps.refresh).
// A tap while the previous request is still on the wire is dropped; the button dims and the R hotkey stays inert (both
// call actions.refresh) until the request settles (success or failure). This is not server-side cancellation or
// idempotency: a timed-out request may already have executed. The shop bar receives onRefreshBusy via the game screen.
let refreshPending = false;
const refreshBusyListeners = new Set();
const emitRefreshBusy = () => { for (const fn of [...refreshBusyListeners]) { try { fn(refreshPending); } catch { /* ignore */ } } };

/**
 * Subscribe to the shop refresh's in-flight state — fires once with the current state.
 * @param {(busy: boolean) => void} fn
 * @returns {() => void} unsubscribe
 */
export function onRefreshBusy(fn) { refreshBusyListeners.add(fn); try { fn(refreshPending); } catch { /* ignore */ } return () => refreshBusyListeners.delete(fn); }

/**
 * Send an intent. Resolves true on `ok`, false on error (already toasted).
 * @param {string} t
 * @param {object} [fields]
 * @param {{ sfx?: string|false, quiet?: boolean }} [opts]
 * @returns {Promise<boolean>}
 */
export async function act(t, fields = {}, opts = {}) {
  // 按钮点击音 (public/js/audio.js header): this press is spoken for by the cue the request settles with (`buy`,
  // `refresh`, `ready` …) — the delegated button listener must not add a click on top of it. Marked here, on entry,
  // because that is the one moment inside the press; the response may be a round trip away.
  audio.markPress();
  inflight += 1;
  emitBusy();
  try {
    await net.request(t, fields);
    const s = opts.sfx === undefined ? SUCCESS_SFX[t] : opts.sfx;
    // sfxUrl (a local-client cue) wins over the named sfx — 协议源石's own pick / reroll sounds. A null URL
    // falls through to the named one, so a build without the local cues behaves exactly as before.
    if (opts.sfxUrl) audio.playUrl(opts.sfxUrl);
    else if (s) audio.sfx(s);
    return true;
  } catch (err) {
    if (!opts.quiet) {
      toastError(err);
      audio.sfx('error', { volume: 0.6 });
    }
    return false;
  } finally {
    inflight = Math.max(0, inflight - 1);
    emitBusy();
  }
}

export const actions = {
  infoReady: (setupRevision = 0) => act('g.infoReady', { setupRevision }),
  rerollSetup: (setupRevision) => act('room.rerollSetup', { setupRevision }, { sfx: 'confirm' }),
  band: (bandId) => act('g.band', { bandId }),
  // 规程 选择自编：确认本局带哪些自选槽位（空数组 = 禁用自选）
  diyBring: (slots) => act('g.diyBring', { slots }),
  bandSkip: () => act('g.bandSkip'),
  buy: (slot) => act('g.buy', { slot }),
  // 策略指令（策略指令，official act3「策略技能的主动使用」）：一条消息覆盖四种目标形态，只发这一条指令用得上的字段 ——
  //   command()                    NO_TARGET
  //   command({ uid })             COMMON_CHESS
  //   command({ slot })            SHOP_SLOT
  //   command({ row, col })        MAP_TILE
  // 目标形态由服务端按该策略自己的 targetType 判；发错形态回 BAD_TARGET 的中文提示（act() 统一 toast）。
  command: (target = null) => act('g.command', target && typeof target === 'object' ? target : {}),
  // a tap while the previous g.refresh is still on the wire is dropped (GitHub #501) — see onRefreshBusy above
  refresh: () => {
    if (refreshPending) return Promise.resolve(false);
    refreshPending = true;
    emitRefreshBusy();
    return act('g.refresh').finally(() => { refreshPending = false; emitRefreshBusy(); });
  },
  freeze: () => act('g.freeze'),
  levelUp: () => act('g.levelUp'),
  sell: (uid) => act('g.sell', { uid }),
  // `dir` (UP|RIGHT|DOWN|LEFT): the direction chosen with the deploy wheel (research 09 §6.1 — g.move / g.art carry it;
  // the server defaults to RIGHT when absent)
  move: (uid, to, dir) => act('g.move', dir ? { uid, to, dir } : { uid, to }),
  // `replaceUid`: the equipped item the replace dialog picked (ui/equipReplace.js) — it is destroyed; absent ⇒ none needed
  equip: (itemUid, targetUid, replaceUid) => act('g.equip', Number.isInteger(replaceUid) ? { itemUid, targetUid, replaceUid } : { itemUid, targetUid }),
  art: (itemUid, row, col, dir) => act('g.art', dir ? { itemUid, row, col, dir } : { itemUid, row, col }),
  destroy: (uid) => act('g.destroy', { uid }),
  // 装备拆卸（行为开关 `unequip: "allow"`）：把一件已装备的装备退回手牌 / 临时整备区。缺省档下服务端回
  // `'equipped items are locked'`，而界面**根本不画**这个按钮（`unequipAllowed()`），所以它正常只在 `allow` 档出现。
  unequip: (itemUid) => act('g.unequip', { itemUid }),
  reward: (idx) => act('g.reward', { idx }),
  choice: (idx, choiceId) => act('g.choice', choiceId === undefined ? { idx } : { idx, choiceId }),
  // 协议源石 (Hextech, DESIGN §29): the local client's own cues (hextech/audio) play when installed; otherwise the
  // usual pick / refresh sounds (SUCCESS_SFX above) do.
  hex: (idx) => act('g.hex', { idx }, { sfx: 'pick', sfxUrl: hexCue('selectGold') }),
  // idx = 只刷新那一张（业主 2026-10-20「把刷新按钮改成分别刷新每个」）；不传 = 整批换三张（旧行为，请求逐字节不变）
  hexReroll: (idx) => act('g.hexReroll', idx === undefined ? {} : { idx }, { sfx: 'refresh', sfxUrl: hexCue('reroll') }),
  // 协议源石 · 刷新（业主 2026-10-30「在第6回合玩家可以舍弃1-2个协议源石随机获得相同数量的协议源石」，2026-10-31 改成
  // 「把有的协议源石放上去点击刷新」的界面）：`ids` 是 1–2 个自己已拥有的协议源石 id（界面点一张就发一张），服务端随机
  // 换回相同数量；每局共 2 次。窗口在 HEX_DRAFT（自己选完之后）与 PREP（未准备），别的阶段回 WRONG_PHASE —— 由 act() 的
  // toast 统一报。音效走协议源石自己的刷新声（本地有就放，没有就退回 'refresh'，见 hexCue 上面那段）。
  hexRecycle: (ids) => act('g.hexRecycle', { ids }, { sfx: 'refresh', sfxUrl: hexCue('reroll') }),
  // 测试场 (the owner's request of 2026-10-11): the test panel's own intents — refused with WRONG_PHASE outside a test
  // field (server/match/match/testField.js `_testGate`), so a stale panel cannot change a normal match. The enemy-side
  // pair edits match-global state, so the server also requires a single human seat (`_testGateEnemy`).
  testFunds: (amount) => act('g.testFunds', { amount }, { sfx: 'levelup' }),
  testHex: (hexId) => act('g.testHex', { hexId }, { sfx: 'pick', sfxUrl: hexCue('selectGold') }),
  testHexClear: () => act('g.testHexClear', {}, { sfx: 'back' }),
  testEnemyHex: (hexId) => act('g.testEnemyHex', { hexId }, { sfx: 'pick', sfxUrl: hexCue('selectGold') }),
  testEnemyHexClear: () => act('g.testEnemyHexClear', {}, { sfx: 'back' }),
  // 测试场 直接到 boss 战（业主 2026-10-21）：skip to the leader round's prep; `bossId` picks the leader (absent keeps the draw)
  testBoss: (bossId) => act('g.testBoss', bossId ? { bossId } : {}, { sfx: 'levelup' }),
  // 测试场 买任何干员（业主 2026-10-26「在测试场增加功能可以购买任何干员」）：按阶级价买一名商店这次没摇到的干员。
  // 服务端走的是与 g.buy 同一条购买路径，所以音效也照购买来；PREP、未准备之外一律 WRONG_PHASE（面板会把按钮禁掉）。
  testChess: (chessId) => act('g.testChess', { chessId }, { sfx: 'buy' }),
  ready: (ready) => act('g.ready', { ready }, { sfx: ready ? 'ready' : 'back' }),
  // 休整期自由更换技能 / 模组 (the owner's request of 2026-10-12; the reference mod 休整期切换技能模组mod): re-equip ONE
  // operator from its detail card in PREP. `entries` is a per-operator increment (`{ [baseChessId]: { skill?, module? } }`)
  // the server merges into the seat's 配发 — so one click never clears another operator's choice — and, for a 自选编队 slot
  // the player filled, updates that slot's pick (the part upstream never allowed: 自选干员也能换).
  loadout: (entries) => act('g.loadout', { entries }, { sfx: 'equip' }),
  emote: (id) => act('g.emote', { id }, { quiet: true }),
  // `playerId`: the player tapped in the team panel (a shared field shows two) — what an eliminated viewer follows
  watch: (fieldId, playerId = null) => act('g.watch', typeof playerId === 'string' && playerId ? { fieldId, playerId } : { fieldId }, { sfx: 'tab' }),
  autoplay: (on) => act('g.autoplay', { on }),
  // solo battles only (ui/matchStatus.js pauseAvailable): m.public.paused follows
  pause: (on) => act('g.pause', { on: !!on }, { sfx: on ? 'click' : 'confirm' }),
  // room-level intent (NOT g.*): the host frees a spectator seat while the match runs — the server takes room.removeSpectator at
  // any time (server/lobby.js removeSpectator), the game screen had no entry for it (ui/hud.js SpectatorPill; GitHub #120)
  removeSpectator: (playerId) => act('room.removeSpectator', { playerId }, { sfx: 'back' }),
};