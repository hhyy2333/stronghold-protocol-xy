// test/match/elite-equip-slots.test.js — 「精锐大丑怎么只能装备4个装备」（业主 2026-11-19）。
//
// 暴躁铁皮（chess_char_5_80）的官方 equipSlotNum 是 4，精锐（_b）是 6 ——「精锐状态攻击距离额外+1，
// 可以额外穿戴2件装备」那条。服务端一直是对的（`PlayerState.equipCap(piece)` → `hextech.equipSlotsFor`），
// 但**发给客户端的 `priv.equipCaps` 表按基棋 id 存键**，同一名干员的普通（4）与精锐（6）共用一个键，
// 于是后写的那条把先写的盖掉。allChess() 的顺序是 board → hand → temp，所以「精锐在场、普通在手里」时
// 玩家的上限被写回 4，客户端照它判「满了」，第 5 件就弹替换框。
//
// 这一套钉住三处：服务端按棋子读的 cap、私有视图按基棋 id 发给客户端的 cap（取最大值）、以及
// 不变量/测试 harness 用的也是**这名棋子自己**的上限。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, give } from './harness.js';
import { equipSlotsFor } from '../../server/match/hextech.js';
import { collectViolations } from '../../server/match/invariants.js';

const BASE = 'chess_char_5_80_a';
const ELITE = 'chess_char_5_80_b';

test('暴躁铁皮：普通 4 格 / 精锐 6 格（equipSlotsFor 按棋子读）', () => {
  const h = makeMatch({ mode: 'solo', humans: 1, seed: 7, fake: true }).start();
  h.toPrep(1);
  const m = h.m, ps = h.ps('p_0');
  assert.equal(equipSlotsFor(ps, { id: BASE }, m.gd.equipPerChess), 4);
  assert.equal(equipSlotsFor(ps, { id: ELITE }, m.gd.equipPerChess), 6);
  assert.equal(ps.equipCap({ id: BASE }), 4);
  assert.equal(ps.equipCap({ id: ELITE }), 6);
  m.dispose();
});

test('priv.equipCaps：精锐在场、普通在手时，键仍是基棋 id，但值是 **6**（不被 4 盖掉）', () => {
  const h = makeMatch({ mode: 'solo', humans: 1, seed: 7, fake: true }).start();
  h.toPrep(1);
  const m = h.m, ps = h.ps('p_0');
  // 精锐先上台，普通后进手 —— 这正是 allChess() 里「后写的盖掉先写的」那个顺序
  give(m, ps, ELITE, 'board', [3, 3]);
  give(m, ps, BASE, 'hand');
  assert.deepEqual(ps.allChess().map((p) => p.id).slice(0, 2), [ELITE, BASE], 'board 在前、hand 在后');
  assert.deepEqual(ps.privateView().equipCaps, { [BASE]: 6 }, '基棋 id → 6（max 而不是后写的那条）');
  m.dispose();
});

test('同时有普通与精锐两份时，客户端 capOf 仍是 6（第 5、6 件不弹替换框）', () => {
  const h = makeMatch({ mode: 'solo', humans: 1, seed: 7, fake: true }).start();
  h.toPrep(1);
  const m = h.m, ps = h.ps('p_0');
  give(m, ps, ELITE, 'board', [3, 3]);
  give(m, ps, BASE, 'hand');
  const priv = ps.privateView();
  // public/js/ui/gameLogic/placement.js capOf 的逐字镜像
  const capOf = (piece) => {
    const playerCap = Number.isInteger(priv.equipCap) && priv.equipCap > 0 ? priv.equipCap : 2;
    const base = piece && typeof piece.id === 'string' ? piece.id.replace(/_b$/, '_a') : null;
    const own = base && priv.equipCaps ? priv.equipCaps[base] : null;
    return Number.isInteger(own) && own > 0 ? Math.max(playerCap, own) : playerCap;
  };
  assert.equal(capOf({ id: ELITE }), 6);
  assert.equal(capOf({ id: BASE }), 6, '普通形态也读同一个键 —— 这是「同一名干员」的上限');
  m.dispose();
});

test('不变量按棋子自己的上限判，不把 4 格以上的合法状态报成损坏', () => {
  const h = makeMatch({ mode: 'solo', humans: 1, seed: 7, fake: true }).start();
  h.toPrep(1);
  const m = h.m, ps = h.ps('p_0');
  const elite = give(m, ps, ELITE, 'board', [3, 3]);
  // 六件不同名的装备：全部塞到精锐身上
  const ids = ['chess_item_1_01_e_a', 'chess_item_1_02_e_a', 'chess_item_1_05_e_a',
    'chess_item_2_01_e_a', 'chess_item_2_03_e_a', 'chess_item_2_04_e_a'];
  for (const id of ids) elite.items.push(ps.newPiece('item', id));
  assert.equal(elite.items.length, 6);
  const bad = collectViolations(m).filter((v) => /equipment slots|carries \d+ items/.test(v));
  assert.deepEqual(bad, [], '6 件是暴躁铁皮精锐的合法上限');
  m.dispose();
});
