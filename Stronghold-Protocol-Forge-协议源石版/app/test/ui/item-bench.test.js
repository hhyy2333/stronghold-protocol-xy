// act3 的【装备专用整备区】（业主 2026-11-11「act3的装备有个专门的装备放置区，不再与干员共用一个存放区」）。
//
// 服务端契约已经落地（server/match/PlayerState.js itemBench + itemTemp、player/views.js privateView.itemBench /
// itemTemp、match/views.js prepFieldMeta 的 unit area 'itembench'、y = GEO.ITEM_ROW），这里钉的是客户端那一半：
//   * 语义：装备只住装备整备区（GEO.ITEM_ROW 那一行、GEO.ITEM_SIZE 格），干员仍住 hand / temp —— 两条存放线互不占位；
//   * 拖拽：装备整备区里的装备拖到干员身上是 g.equip（按 uid，服务端自己找件），拖到另一格整备区**不发任何意图**
//     （服务端 g.move 只认 hand/temp/board，契约要求不加新 intent），拖到干员待命区 / 战场空位都被拒；
//   * 溢出：itemTemp 里的件不上桌，只在整备区旁显示「+N」角标（件数，文案走 t()）。
//
// 判据分两层：纯函数（drag.js 的格子映射、placement.js 的索引与 canPlace、ui/itemBench.js 的视图模型）在 Node 里真跑；
// 渲染与挂载点用源码断言（本仓库 test/ui/prep-bench.test.js 的既有写法），因为画布/DOM 那一层要真浏览器（SP_E2E）才跑。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

// the browser data store reads the real data files from disk
globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop();
  try {
    const body = readFileSync(path.join(ROOT, 'data', name), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  } catch {
    return { ok: false, status: 404, json: async () => ({}) };
  }
};

const { GEO } = await import('../../shared/constants.js');
const { pieceTile, pieceSlot, tileSlot, resolveDrop, sameSlot } = await import('../../public/js/render/drag.js');
const { placementContext, indexPieces, canPlace, dropIntent } = await import('../../public/js/ui/gameLogic.js');
const { itemBenchView, itemBenchBadge, itemBenchRow } = await import('../../public/js/ui/itemBench.js');
const { data } = await import('../../public/js/data.js');
await data.loadAll('items', 'chess', 'assets');

const items = JSON.parse(read('data/items.json'));
const getItem = (id) => items[id] || null;
const ITEM = 'chess_item_1_01_e_a';   // 维式重锤 (an EQUIP item)
const ITEM2 = 'chess_item_2_03_e_a';  // another item (a second bench slot)
const WEARER = 'chess_char_1_01_a';

/** A private view shaped like the server's (player/views.js privateView): 5 visible item slots + a hidden queue. */
const priv = (over = {}) => ({
  board: [{ uid: 9, kind: 'chess', id: WEARER, golden: false, tier: 1, row: 9, col: 2, items: [] }],
  hand: [{ uid: 7, kind: 'chess', id: WEARER, golden: false, tier: 1 }],
  temp: [],
  itemBench: [{ uid: 5, kind: 'item', id: ITEM, tier: 1 }, null, null, null, null],
  itemTemp: [],
  deployCap: 8,
  deployCount: 1,
  equipCap: 2,
  ...over,
});
const ctxOf = (p) => placementContext({ priv: p, stage: null, editable: true, getItem, getChess: () => null });

describe('装备专用整备区: the client reads the server\'s itemBench / itemTemp', () => {
  test('the bench takes the TEMP bench\'s row (owner 2026-11-12) and keeps 5 slots of its own', () => {
    // 业主 2026-11-12「临时整备区的位置在act3中变成了装备整备区的」→「完全按官图」：装备整备区**占临时整备区原来那一行**，
    // 临时整备区不再占行（内部队列，privateView.temp 仍有内容、Ready 仍被它挡）。
    assert.equal(GEO.ITEM_ROW, GEO.TEMP_ROW, '装备整备区就在临时整备区原来那一行');
    assert.equal(GEO.ITEM_SIZE, 5);
    assert.notEqual(GEO.ITEM_ROW, GEO.HAND_ROW, '与干员整备区是两行');
    assert.deepEqual(itemBenchRow(), { row: GEO.ITEM_ROW, size: GEO.ITEM_SIZE });
  });

  test('indexPieces indexes the bench as its own area (idx = the visible slot), hand / temp untouched', () => {
    const p = priv({ itemTemp: [{ uid: 6, kind: 'item', id: ITEM2 }] });
    const pieces = indexPieces(p);
    assert.deepEqual(pieces.get(5), { piece: p.itemBench[0], area: 'itembench', idx: 0 });
    assert.equal(pieces.get(7).area, 'hand');
    assert.equal(pieces.has(6), false, 'the hidden overflow queue is not on the board');
    assert.equal(pieces.get(9).area, 'board');
  });

  test('a bench piece maps to its tile (col = ITEM_C0 + idx, owner 2026-11-12 「右移4格」), and back', () => {
    // 装备整备区占的是**临时整备区原来那 5 格**（第 ITEM_C0..ITEM_C0+4 列），所以 idx 3 → 第 7 列
    assert.equal(GEO.ITEM_C0, GEO.TEMP_C0, '装备整备区从临时区原来的起始列开始');
    const piece = { uid: 5, kind: 'item', id: ITEM, area: 'itembench', idx: 3 };
    assert.deepEqual(pieceTile(piece), { row: GEO.ITEM_ROW, col: GEO.ITEM_C0 + 3 });
    assert.deepEqual(pieceSlot(piece), { area: 'itembench', idx: 3 });
    assert.deepEqual(tileSlot({ row: GEO.ITEM_ROW, col: GEO.ITEM_C0 + 3 }), { area: 'itembench', idx: 3 });
    assert.equal(tileSlot({ row: GEO.ITEM_ROW, col: GEO.ITEM_C0 - 1 }), null, 'before the first slot: no target');
    assert.equal(tileSlot({ row: GEO.ITEM_ROW, col: GEO.ITEM_C0 + GEO.ITEM_SIZE }), null, 'past the last slot: no target');
    assert.ok(sameSlot(pieceSlot(piece), tileSlot({ row: GEO.ITEM_ROW, col: GEO.ITEM_C0 + 3 })));
    // the two bench rows never collide
    assert.deepEqual(tileSlot({ row: GEO.HAND_ROW, col: 3 }), { area: 'hand', idx: 3 });
  });

  test('a drop inside the bench is a cancel (no g.move: the server\'s move takes hand / temp / board only)', () => {
    const piece = { uid: 5, kind: 'item', id: ITEM, area: 'itembench', idx: 0 };
    const from = pieceSlot(piece);
    const back = resolveDrop({ piece, from, tile: { row: GEO.ITEM_ROW, col: GEO.ITEM_C0 }, overCanvas: true });
    assert.equal(back.kind, 'cancel');
    const other = resolveDrop({ piece, from, tile: { row: GEO.ITEM_ROW, col: 2 }, overCanvas: true });
    assert.equal(other.kind, 'cancel', 'another bench slot: still no intent');
    // …but dragging it onto an operator is a real drop (the equip path)
    const onChess = resolveDrop({ piece, from, tile: { row: 9, col: 2 }, overCanvas: true, canPlace: () => true });
    assert.deepEqual(onChess, { kind: 'drop', target: { area: 'board', row: 9, col: 2 } });
  });

  test('canPlace: bench → operator is g.equip by uid; an empty tile and the bench itself are refused', () => {
    const ctx = ctxOf(priv());
    const equip = canPlace(ctx, 5, { area: 'board', row: 9, col: 2 });
    assert.equal(equip.ok, true);
    assert.equal(equip.action, 'equip');
    assert.deepEqual(dropIntent(ctx, 5, { area: 'board', row: 9, col: 2 }), {
      t: 'g.equip', fields: { itemUid: 5, targetUid: 9 }, confirmReplace: false,
    });
    const empty = canPlace(ctx, 5, { area: 'board', row: 10, col: 5 });
    assert.equal(empty.ok, false, 'an item is never dropped on bare ground');
    assert.match(empty.reason, /干员/);
    assert.equal(canPlace(ctx, 5, { area: 'itembench', idx: 0 }).code, 'ALREADY', 'its own slot');
    assert.equal(canPlace(ctx, 5, { area: 'itembench', idx: 2 }).ok, false, 'no reordering: the server assigns the slots');
    // an operator can never be put on the equipment bench
    assert.equal(canPlace(ctx, 7, { area: 'itembench', idx: 3 }).ok, false);
  });

  test('itemBenchView: the visible slots and the hidden overflow the "+N" badge counts', () => {
    const v = itemBenchView(priv({ itemTemp: [{ uid: 6, kind: 'item', id: ITEM2 }, { uid: 8, kind: 'item', id: ITEM2 }] }));
    assert.equal(v.slots.length, GEO.ITEM_SIZE);
    assert.deepEqual(v.slots.map((s) => (s.piece ? s.piece.uid : null)), [5, null, null, null, null]);
    assert.equal(v.filled, 1);
    assert.equal(v.overflow, 2);
    assert.equal(itemBenchBadge(2), '+2');
    assert.equal(itemBenchBadge(0), '', 'nothing hidden: no badge');
    // a priv without the field (an older server / a hand-made fixture) reports an empty bench, never throws
    const none = itemBenchView({});
    assert.equal(none.filled, 0);
    assert.equal(none.overflow, 0);
    assert.equal(none.slots.length, GEO.ITEM_SIZE);
  });
});

describe('装备专用整备区: the renderers draw it', () => {
  test('the canvas prep builds a list entry per bench piece (render/app.js)', () => {
    const app = read('public/js/render/app.js');
    assert.match(app, /addList\(src\.itemBench, 'itembench'\)/);
    assert.match(app, /area === 'itembench' && i >= GEO\.ITEM_SIZE/, 'the visible slot count is clamped');
    assert.match(app, /p\.area === 'hand' \|\| p\.area === 'temp' \|\| p\.area === 'itembench'/, 'bench pieces stand on the bench');
  });

  test('the DOM fallback field draws the bench slots as drop targets (ui/fallbackField.js)', () => {
    const ff = read('public/js/ui/fallbackField.js');
    assert.match(ff, /data-drop="itembench" data-idx=\$\{i\}/);
    assert.match(ff, /t\.dataset\.drop === 'itembench'/);
    assert.match(ff, /itemBenchPos/, 'the bench row has its own position helper');
  });

  test('the game screen mounts the "+N" badge next to the board (screens/game.js)', () => {
    const game = read('public/js/screens/game.js');
    assert.match(game, /<\$\{ItemBenchBadge\}/);
    assert.match(game, /itemBenchView\(priv\)/, 'the badge reads the private view');
  });

  test('the new strings are in every language pack (the msgids the code uses)', () => {
    const packs = ['en', 'ja', 'ko', 'zh-TW'];
    const msgids = ['装备整备区', '装备整备区的顺序由系统安排', '还有 {n} 件装备在储备中'];
    for (const code of packs) {
      const pack = JSON.parse(read(`public/i18n/${code}.json`));
      for (const id of msgids) assert.equal(typeof pack[id], 'string', `${code}: ${id}`);
    }
  });
});
