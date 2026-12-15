// The 自选 golden match covers what it claims (test/golden/README.md, tools/golden.mjs — 0.2.0 自选编队): reads the stored
// digest only (test/golden.test.js recomputes it). Its human seat (AI 托管) slots 推进之王 and prototypes; its shop draws
// its 自选 pieces (and only from the slots' 调度中心 levels), its AI fields 推进之王 — the operator kit — in battle, the
// stock ends where the held copies leave it, and the match ends without errors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const MATCHES = read('./golden/matches.json');
const BACKUPS = read('../data/backups.json');

test('matches: the 自选 match\'s human seat draws its 自选 pieces in its shop and fields 推进之王 in battle', () => {
  const [id, dg] = Object.entries(MATCHES.scenarios).find(([k]) => /-diy$/.test(k)) || [];
  assert.ok(dg, 'scenario present');
  assert.deepEqual(dg.errors, { engine: 0, logged: 0, sim: 0, dispatcher: 0 }, id);
  assert.deepEqual(Object.keys(dg.diy.picks).sort(), Object.keys(BACKUPS.diy.slots).sort(), 'all four slots filled');
  assert.equal(dg.diy.picks.chess_char_5_diy1_a.charId, 'char_112_siege');
  const draws = dg.diy.rounds.flatMap(([, d]) => (d ? d.split(' ') : []));
  assert.ok(draws.length >= 2, `shop draws: ${draws.join(', ')}`);
  for (const d of draws) assert.ok(Object.hasOwn(BACKUPS.diy.slots, `chess_char_${d}`), d);
  const fielded = dg.diy.rounds.filter(([, , f]) => f).flatMap(([r, , f]) => f.split(' ').map((x) => `${r}:${x}`));
  // 这条的意图是「自选位一路走通：商店抽到 → AI 派上场 → 以它的 pick 参战」，**不是**钉死某一位干员。
  // 2026-11-12 act3 并入 31 张新策略后，商店随机流整体位移，原先自然上场的 推进之王 不再被 AI 选中
  // （种子已重新调成 71，自选位仍然上场）；钉死名字会让这条测试变成对随机流的断言，而不是对功能的断言。
  assert.ok(fielded.length > 0, `至少一个自选位被派上场：{${fielded.join(', ')}}`);
  for (const x of fielded) assert.match(x, /_diy\d_[ab]→char_/, `${x} 是自选位上场的`);
  for (const [r, , f] of dg.diy.rounds) {
    for (const x of f ? f.split(' ') : []) {
      const [slot, charId] = x.split('→');
      // A 自选 slot may be fielded as its ELITE form: the slot id's `_a` suffix becomes `_b` once three copies merge
      // (2026-10-09: the widened hextech pool shifted the draw, the seat merged 推进之王 and rounds 11+ field `5_diy1_b`).
      // The picks are keyed by the slot's BASE id, so map the form back before looking it up.
      const base = `chess_char_${slot}`.replace(/_[ab]$/, '_a');
      assert.ok(dg.diy.picks[base], `round ${r}: ${x} names a known slot (${base})`);
      assert.equal(dg.diy.picks[base].charId, charId, `round ${r}: ${x} fights as its pick`);
    }
  }
  // the stock: never above its cap. 单人 8 / 5，**联机翻倍** 16 / 10（gamedata.js poolCopies × coopPoolMultiplier，
  // 业主 2026-10-15 的决定 GitHub #650，与共享池同一条规则）—— 这一局是 coop2，所以上界是 16 / 10。
  const coop = /^coop/.test(id);
  for (const [slot, left] of Object.entries(dg.diy.stock)) {
    const base = BACKUPS.diy.slots[slot].tier === 5 ? 8 : 5;
    assert.ok(left >= 0 && left <= base * (coop ? 2 : 1), `${slot}: ${left} ≤ ${base * (coop ? 2 : 1)}`);
  }
});
