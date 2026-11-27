// test/content/garrison_act3_equip.test.js — act3 的「<获得时>获得装备」类整备能力
// （业主 2026-11-30「缪尔赛斯怎么不发同构异形体」）。
//
// 这条链两处都踩过坑：
//   1. **bb/bbStr 写不进产出**：tools/build-data.mjs 的 buildGarrisons 只读 g.blackboard（官方的
//      [{key,value,valueStr}] 数组），不读反序列化对象上的 bb/bbStr。tools/act3-yg2.mjs 注入时若只给
//      bb/bbStr，产出会被整体覆盖成 {} —— 数据看着有 desc 有 effectKey，运行时什么都不发。
//   2. **装备 id 的号段不能照抄 act3**：act3 的 chess_item_6_03_e_a 是「变形同构体」，本作是「天师古鼎」；
//      本作的变形同构体是 chess_item_6_09_e_a。照抄会让「获得变形同构体」发出天师古鼎。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, DATA } from '../match/harness.js';

const itemsOf = (ps) => [...(ps.itemBench || []), ...ps.hand, ...ps.temp]
  .filter((p) => p && p.kind === 'item').map((p) => p.id);

test('每一条 act3 整备能力的 bb / bbStr 都真的进了 data/garrisons.json', () => {
  // 注入时写过 bb 的那些：产出里必须有同样多的键（不是 {}）。
  const withBb = [
    ['garrison_424_a', { count: 1 }, { chess: 'chess_item_6_09_e_a' }],
    ['garrison_424_b', { count: 2 }, { chess: 'chess_item_6_09_e_a' }],
    ['garrison_425_a', { multi: 2 }, null],
  ];
  for (const [id, bb, bbStr] of withBb) {
    const g = DATA.garrisons[id];
    assert.ok(g, `${id} missing`);
    for (const [k, v] of Object.entries(bb)) {
      assert.equal(g.bb[k], v, `${id}.bb.${k}`);
    }
    if (bbStr) for (const [k, v] of Object.entries(bbStr)) {
      assert.equal(g.bbStr[k], v, `${id}.bbStr.${k}`);
    }
  }
});

test('缪尔赛思的整备能力指向的确实是「变形同构体」，不是别的装备', () => {
  for (const id of ['garrison_424_a', 'garrison_424_b']) {
    const target = DATA.garrisons[id].bbStr.chess;
    assert.equal(DATA.items[target].name, '变形同构体', `${id} -> ${target}`);
  }
});

test('获得缪尔赛思时真的发出变形同构体（一个 / 精锐两个）', () => {
  for (const [chessId, n] of [['chess_char_6_11_a', 1], ['chess_char_6_11_b', 2]]) {
    const h = makeMatch({ mode: 'solo', humans: 1, seed: 7, fake: true }).start();
    h.toPrep(1);
    const ps = h.ps('p_0');
    const before = itemsOf(ps);
    // 走真实获得路径：acquireChess 才会派发 SERVER_GAIN（harness 的 give() 直接塞手牌，不派发）
    const p = ps.acquireChess(chessId, { source: 'test' });
    assert.ok(p, `${chessId} acquired`);
    const gained = itemsOf(ps).filter((x) => !before.includes(x));
    const morph = gained.filter((x) => DATA.items[x] && DATA.items[x].name === '变形同构体');
    assert.equal(morph.length, n, `${chessId}: 发了 ${morph.length} 个变形同构体，应为 ${n}`);
    h.m.dispose();
  }
});
