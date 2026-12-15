// test/sim/diy-spring-cards.test.js — 自选（DIY 甄选）× 碎铳之簧 × 协议源石卡：不撞递归闸门。
//
// 这是一个**潜在环的钉子**（latent-loop pin），不是线上环的复现。写它的起因是 2026-11-06 的两场线上事故
// （b1 boss 局被 `MAX_BATTLE_ERRORS` 强停，日志 `hookDepth:damaged / :hit / :beforeStatus` 成环，
// 帧 owner 是 `chess_char_5_diy1_b` / `chess_char_6_diy1_b` 这样的自选棋子）。调查结论写在这里，免得下一个人重跑：
//
//   **那两条环在当前工作树上复现不出来。** 已验证的覆盖面（全部 batch.errorCount === 0、零 hookDepth）：
//     * data/chess.json 全部 270 个棋子 × enemy_9018/9019/9020 三种簧；
//     * 自选池 backend 里全部 75 个 ownedPool 干员（按 getDiy 判定合法，216 条 skillIndex 组合）× 三种簧；
//     * 真实隐藏波 act1autochess_h08_02 / _s × 13 张 boss 图的全量 fuzz；
//     * ~100 场「自选干员 + 随机协议源石卡组」的整场 fuzz。
//   0.19.49 那道修（`kitSpring.hitIn` 的反击带 `counter`）在线上生效，本树也生效 —— `test/sim/spring-counter-loop.test.js`
//   钉的就是它。
//
// 那这两场线上事故是什么？本文件钉的是**仍然敞开的那条缝**，形状与 0.19.49 修掉的完全同构，只是差一层：
//
//   `server/sim/damage.js` 的 `isRetaliation` 只认 `counter` / `reflect` / `springCounter` 三个 tag 与
//   `steadThorn` / `steadShare` 两个标记。而 `server/sim/content/hexcards/armor.js`（反击装甲）的反伤是
//   `tags: ['hex:armor']` + `dmg.hexRiposte`，`server/sim/content/hexcards/shieldwall.js`（盾墙）的分担是
//   `dmg.shellSplit` —— **两个都不在那个名单里**。也就是说：任何只按 `isRetaliation` 判「这是一次反击，别再回手」
//   的 handler，都会把一次反击装甲刺回 / 盾墙分担当成**普通命中**去回应。
//
//   目前没炸，是因为这两个模块**各自在本地做了防环**（armor.js 自己挡 `hexRiposte` 与自己的 TAG，
//   shieldwall.js 自己挡 `shellSplit`），而不是靠共享谓词。这是「两道本地锁」而不是「一道共享闸」——
//   下游任何一个新 handler 只写 `isRetaliation(dmg)` 就会重新把环接上。本文件钉住现状：
//   这条最贴近线上的组合（自选干员扛簧、同时开反击装甲与盾墙）必须保持零错误。
//
// 数值口径：本文件不钉任何伤害数值（那是各 card 自己的测试的事），只钉「不成环、不撞闸门、战斗正常结束」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBattle } from '../helpers/battleHarness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HEXTECH = JSON.parse(readFileSync(path.join(ROOT, 'data', 'hextech.json'), 'utf8'));

/** One playerEffects entry in the shape server/match/hextech.js `addHexRef` writes. */
function refOf(hexId) {
  const rec = HEXTECH.playerHexes[hexId];
  assert.ok(rec, `data/hextech.json has no ${hexId}`);
  return {
    id: `hex:${hexId}`, key: `hex:${hexId}`, name: rec.name, desc: rec.desc,
    iconKind: 'hex', iconId: rec.icon, counter: null, battle: true,
    params: { ...rec.effect, hexId, rarity: rec.rarity }, data: { hexId, rarity: rec.rarity },
  };
}

/**
 * A 自选 piece on the board: `chessId` = the slot's own id and `diy` = the pick, which is exactly what
 * battleHarness `diyEntry` produces for a `units[]` entry — spelled out here because `players` overrides
 * bypass that conversion (a `{ diy }` entry written directly into `players[].units` deploys NOTHING, silently).
 */
const diyUnit = (uid, slot, charId, skillIndex, row, col) => ({
  uid, kind: 'chess', chessId: slot, diy: { charId, skillIndex }, row, col,
});

/**
 * The live shape: 自选(甄选) 干员 standing in front of a 碎铳之簧 on a BOSS field, with 反击装甲 and 盾墙 both owned.
 * 3-6 blocks the spring; 4-6 is a second body so 盾墙 (which needs an adjacent 重装) has a pool.
 */
function diyVsSpring({ cards = ['hex_armor', 'hex_shieldwall'], spring = 'enemy_9018_actrpa', timeLimit = 60 } = {}) {
  const h = makeBattle({
    kind: 'boss', round: 14, stageId: 'act1autochess_m03',
    players: [{
      playerId: 'p1', seat: 0, side: 'L', colOffset: 0, bonds: {},
      playerEffects: cards.map(refOf),
      units: [
        diyUnit(1, 'chess_char_5_diy1_a', 'char_017_huang', 0, 3, 6),
        diyUnit(2, 'chess_char_6_diy1_a', 'char_147_shining', 0, 4, 6),
      ],
    }],
    enemies: [{ key: spring, time: 0, pos: [3, 8] }],
    autoFinish: false, timeLimit, captureNoisy: true, hooks: ['damaged'],
  });
  h.run(timeLimit);
  return h;
}

/** Every captured instance carrying tag `t`. */
const withTag = (h, t) => h.hooksOf('damaged').filter((c) => c && c.dmg && Array.isArray(c.dmg.tags) && c.dmg.tags.includes(t));

test('自选 × 碎铳之簧 × 反击装甲/盾墙：不撞递归闸门，errorCount 为 0', () => {
  const h = diyVsSpring();
  const b = h.battle;
  const depth = (b.errors || []).filter((e) => String(e.label).startsWith('hookDepth'));
  assert.equal(depth.length, 0,
    `钩子嵌套闸门不该被触发；实际 chain: ${depth[0]?.message?.slice(0, 240) || '(none)'}`);
  assert.equal(b.errorCount, 0, '这条组合一次内容错误都不该产生');
});

test('这条组合是真的在打：簧的反击与反击装甲的刺回都发生了（不是空场跑绿灯）', () => {
  const h = diyVsSpring();
  const sc = withTag(h, 'springCounter');
  assert.ok(sc.length > 0, `簧的反击发生了（实际 ${sc.length} 次）—— 否则本测试什么也没钉`);
  assert.ok(sc.every((c) => c.source && c.source.side === 'enemy'), '簧的反击来源是敌方（premise）');
  assert.ok(sc.every((c) => c.target && c.target.side === 'ally'), '簧的反击打在我方身上（premise）');
  const riposte = h.hooksOf('damaged').filter((c) => c && c.dmg && c.dmg.hexRiposte);
  assert.ok(riposte.length > 0, `反击装甲的刺回发生了（实际 ${riposte.length} 次）—— 否则本测试没覆盖到那一层`);
  assert.equal(riposte[0].dmg.type, 'true', '刺回是真伤（armor.js rule 5）');
});

test('自选干员仍在正常输出：簧没被「治好」，干员也没被环拖住', () => {
  const h = diyVsSpring();
  // the pick lives on the DEF (`def.charId` = the operator, `def.diyFor` = the slot) — the unit carries neither
  const op = h.battle.allyUnits.find((u) => u.def && u.def.charId === 'char_017_huang');
  assert.ok(op, '自选干员在场');
  assert.ok(op.alive, '自选干员活着跑完');
  assert.ok(op.stats.dmg > 0, `自选干员仍对簧造成伤害（实际 ${Math.round(op.stats.dmg)}）`);
});

test('三种簧都不成环：法术 / 元素 / 频次', () => {
  for (const spring of ['enemy_9018_actrpa', 'enemy_9019_actrpb', 'enemy_9020_actrpc']) {
    const h = diyVsSpring({ spring });
    const b = h.battle;
    const depth = (b.errors || []).filter((e) => String(e.label).startsWith('hookDepth'));
    assert.equal(depth.length, 0, `${spring}: 不该撞闸门 — ${depth[0]?.message?.slice(0, 200) || ''}`);
    assert.equal(b.errorCount, 0, `${spring}: 零内容错误`);
  }
});

test('isRetaliation 认得簧的反击（0.19.49 那道修的地基）', async () => {
  const { isRetaliation } = await import('../../server/sim/damage.js');
  assert.equal(isRetaliation({ tags: ['counter', 'springCounter'] }), true, '簧的反击带 counter');
  assert.equal(isRetaliation({ tags: ['springCounter'] }), true, '只带 springCounter 也算');
  assert.equal(isRetaliation({ tags: ['counter'] }), true);
  assert.equal(isRetaliation({ tags: ['reflect'] }), true);
  assert.equal(isRetaliation({ steadThorn: true }), true, '坚守荆棘');
  // 反过来的现状：这两个**不**被认得，各自的防环靠模块内部的 hexRiposte / shellSplit（见文件头）
  assert.equal(isRetaliation({ tags: ['hex:armor'], hexRiposte: true }), false, '反击装甲的刺回不在名单里（本地防环）');
  assert.equal(isRetaliation({ tags: ['hex:shieldwall'], shellSplit: true }), false, '盾墙的分担不在名单里（本地防环）');
  assert.equal(isRetaliation(null), false);
});
