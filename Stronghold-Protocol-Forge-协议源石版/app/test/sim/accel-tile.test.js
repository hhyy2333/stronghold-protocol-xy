// 加速地板 (act3 `tile_speedup`) — the terrain the season introduced with 战场#12 深水.
//
// Player report 2026-11-13: 「一个新地图的加速地板没有生效」. The tile key / glyph / blackboard were carried into
// data/stages.json by the act3 merge, but the engine had no entry for the glyph: build-data's tileGlyph returned the
// unknown-tile marker, grid.js fell back to a generic LOW floor, and content/devices.js had no 'speedup' terrain. So
// the tile parsed, drew as an unknown tile and did nothing.
//
// The official numbers are the tile's own blackboard (map-tile-buff-templates: attack_speed 25 / move_speed 1.5).
// The official child buffs are independent and infinite: an operator gets ASPD +25, a ground enemy move speed ×1.5,
// and both keep it after walking off (until they leave the battlefield).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, flatStage, chessRec, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { Grid } from '../../server/sim/grid.js';
import { TERRAIN } from '../../server/sim/content/devices.js';

/** A legend entry exactly as data/stages.json carries 战场#12's 'v' tiles. */
const SPEED = Object.freeze({
  tileKey: 'tile_speedup', height: 'LOW', buildable: 'ALL', passable: 'ALL',
  groundPassable: true, flyPassable: true, special: 'speedup', bb: { attack_speed: 25, move_speed: 1.5 },
});

/** flatStage with an explicit speedup lane: row 10, columns c0..c1. */
function laneStage(c0, c1) {
  const stage = flatStage();
  for (let c = c0; c <= c1; c++) stage.rows[10] = stage.rows[10].slice(0, c) + 'v' + stage.rows[10].slice(c + 1);
  stage.tiles = { v: SPEED };
  return stage;
}

test("the 'v' glyph parses as tile_speedup with its blackboard, and is plain standable ground", () => {
  const g = new Grid({ rows: laneStage(2, 18).rows, legend: { v: SPEED } }, { r0: 0, r1: 18, c0: 0, c1: 20 });
  const t = g.tile(10, 6);
  assert.equal(t.glyph, 'v');
  assert.equal(t.key, 'tile_speedup');
  assert.equal(t.terrain, 'speedup', 'carries the speedup terrain, not the generic LOW fallback');
  assert.deepEqual(t.bb, { attack_speed: 25, move_speed: 1.5 }, 'the tile keeps its own blackboard');
  assert.equal(TERRAIN.speedup, 5);
  assert.equal(g.blockable(10, 6), true, 'LOW + buildable ALL ⇒ a melee operator may stand and block on it');
  assert.equal(g.walkable(10, 6), true, 'and ground enemies walk it');
});

test('an operator standing on 加速地板 gets ASPD +25, and the buff never stacks', () => {
  const h = makeBattle({
    stage: laneStage(2, 18),
    defs: { chess: { gunner: chessRec({ id: 'gunner', profession: 'SNIPER', position: 'RANGED' }) }, enemies: { w: enemyRec({ key: 'w', hp: 1e7, speed: 0 }) } },
    units: [{ chessId: 'gunner', row: 10, col: 4 }],
    enemies: [{ key: 'w', pos: [10, 12] }],
  });
  h.step();
  const u = h.unit('gunner');
  assert.deepEqual([u.tileR, u.tileC], [10, 4]);
  assert.equal(u.s.aspd, 125, 'base 100 + 25');
  assert.ok(u.findBuff('terrain:speedup:ally'), 'the buff is on the operator');
  // the same key replaces itself: standing there for a while never stacks
  h.run(2);
  assert.equal(h.unit('gunner').s.aspd, 125, 'no stacking');
  checkInvariants(h.b);
});

/** Walk one enemy down the row-10 lane for 2 s and report the distance it covered, plus whether it carries the tile buff. */
function travel(stage, motion) {
  const h = makeBattle({
    stage,
    defs: { enemies: { enemy_wader: enemyRec({ key: 'enemy_wader', hp: 1e7, speed: 1, motion }) } },
    units: [],
    enemies: [{ key: 'enemy_wader', pos: [10, 8], route: 0 }],
    waves: null,
  });
  h.step();
  const e0 = h.enemy('enemy_wader');
  const from = [e0.x, e0.y];
  for (let i = 0; i < 120; i++) h.step();
  const e1 = h.enemy('enemy_wader');
  return { d: Math.hypot(e1.x - from[0], e1.y - from[1]), buff: !!e1.findBuff('terrain:speedup:enemy') };
}

test('a ground enemy crossing 加速地板 moves ×1.5 (and an air unit ignores it)', () => {
  // control: the identical walk over the flat stage's plain road
  const plain = travel(flatStage(), 'WALK').d;
  const fast = travel(laneStage(3, 17), 'WALK');
  assert.equal(fast.buff, true, 'the ground enemy carries the enemy child buff');
  assert.ok(Math.abs(fast.d - plain * 1.5) < 0.15, `walks ${fast.d.toFixed(2)} vs ${plain.toFixed(2)} on plain road (expect ×1.5)`);
  const air = travel(laneStage(3, 17), 'FLY');
  assert.equal(air.buff, false, 'air units ignore ground terrain');
  assert.ok(Math.abs(air.d - plain) < 0.15, 'a flyer keeps its own speed');
});

test('the 加速地板 buff stays on after the unit walks off (official: independent, infinite child buff)', () => {
  // a lane of three speedup tiles at cols 8–10, plain road either side
  const h = makeBattle({
    stage: laneStage(8, 10),
    defs: { enemies: { enemy_wader: enemyRec({ key: 'enemy_wader', hp: 1e7, speed: 1 }) } },
    units: [],
    enemies: [{ key: 'enemy_wader', pos: [10, 10], route: 0 }],
    waves: null,
  });
  h.step();
  const e = h.enemy('enemy_wader');
  assert.ok(e.findBuff('terrain:speedup:enemy'), 'acquired on the tile');
  // walk west until it is clear of the lane (lanes are at cols 8–10; row 10 is road to the left)
  for (let i = 0; i < 240 && Math.round(e.x) > 7; i++) h.step();
  assert.ok(Math.round(e.x) <= 7, `left the lane (col ${Math.round(e.x)})`);
  assert.ok(e.findBuff('terrain:speedup:enemy'), 'still buffed after walking off — unlike 沼泽');
});
