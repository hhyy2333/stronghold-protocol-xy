import { createRegistry } from '../../server/match/effectsMeta.js';
import { registerMeta as coreRegisterMeta } from '../../server/sim/content/bonds/core.js';
import { makeMatch, give, giveItem, legalTileFor } from './harness.js';
import { tileKey } from '../../server/match/board.js';
import { FakeBattle } from './fakeBattle.js';
const HAMMER = 'chess_item_2_03_e_a', GOLDEN = 'chess_item_2_03_e_b', FILLER = 'chess_item_1_01_e_a';
const OPS = ['chess_char_1_06_a', 'chess_char_2_05_a', 'chess_char_3_08_a'];
const st = (ps, tag) => console.log(tag, '| bench', ps.itemBench.filter(Boolean).map(p=>p.id).join(','), '| temp', ps.itemTemp.map(p=>p.id).join(','), '| worn', JSON.stringify([...ps.board.values()].map(c=>[c.id,(c.items||[]).map(i=>i.id)])));
for (const [layers, extra] of [[25, true], [50, false]]) {
  const reg = createRegistry({ content: false }); coreRegisterMeta(reg);
  const h = makeMatch({ mode: 'solo', seed: 5, registry: reg, fake: true }).start();
  h.toPrep(1);
  const orig = h.m.rollItemId.bind(h.m);
  h.m.rollItemId = (o = {}) => (o.pool === 'pool_equip_vict' ? HAMMER : orig(o));
  const ps = h.ps('p_0');
  ps.setReady(false);
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean), ...ps.temp.filter(Boolean)]) if (p && p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear(); ps.hand.fill(null); ps.temp.fill(null); ps._tempDue.clear(); ps.recompute();
  ps.addLayers('victoriaShip', layers);
  const used = new Set();
  const ops = OPS.map((id) => { const t = legalTileFor(h.m, ps, id, used); used.add(tileKey(t[0], t[1])); return give(h.m, ps, id, 'board', t); });
  console.log('--- layers', layers, 'counters', JSON.stringify(ps.counters));
  st(ps, 'after ops');
  if (extra) { giveItem(h.m, ps, HAMMER); st(ps, 'after extra giveItem'); }
  const elite = [...ps.itemBench, ...ps.itemTemp].find((p) => p && p.id === GOLDEN);
  const norm = [...ps.itemBench, ...ps.itemTemp].find((p) => p && p.id === HAMMER);
  const pick = elite || norm;
  const eq = ps.equip(pick.uid, ops[0].uid);
  console.log('equip', pick.id, '->', JSON.stringify(eq));
  st(ps, 'after equip');
  ps.setReady(true);
  h.m.endPrep();
  st(ps, 'after endPrep');
  h.toPrep(2);
  st(ps, 'after toPrep2');
  h.m.dispose();
}
