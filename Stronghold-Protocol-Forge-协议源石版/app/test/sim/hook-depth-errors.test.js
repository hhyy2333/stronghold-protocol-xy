// test/sim/hook-depth-errors.test.js — 递归闸门的**记账代价**（2026-11-05 线上事故的 CPU 那一半）。
//
// 事故：一条 `damaged` 环（干员受损 → 某个 handler 让同一单位再次受损 → …）每一圈都撞到 `MAX_HOOK_DEPTH` 闸门。
// 闸门原来无条件 `new Error(...)`（抓完整调用栈）＋ `_chain()`（拼最多 12 个帧名）＋模板字符串，而 `_handlerError`
// 对同一个 `label|who|message` **第二条起直接丢弃**。于是那次 `errorCount` 冲到 20001 ⇒ 20001 次 Error 构造与
// _chain 全部白做，2 核机器上 CPU 从 5 % 涨到 15–18 %。
//
// 修法（hooks.js `_depthError`）：只在**第一条真正会被记录**的违规上付格式化的代价；后续只 `errorCount++`。
//
// 这组测试钉死三件**不能变**的事（golden 与本文件共同保证）：
//   1. `errorCount` 仍然每次 +1 —— `MAX_BATTLE_ERRORS` 的强停判据依赖它，丢了它就再也不会强停；
//   2. 撞到上限仍然**强停**为 timeout，且日志仍然是那一句；
//   3. `errors[]` 的内容与原来逐字节相同：一条、label / who / message 不变（`_chain()` 只在那一瞬间求值）。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, checkInvariants } from '../helpers/battleHarness.js';
import { MAX_HOOK_DEPTH, MAX_BATTLE_ERRORS } from '../../server/sim/constants.js';

const guard = (o = {}) => chessRec({ id: 't_guard', profession: 'TANK', stats: { maxHp: 1e7, atk: 100, blockCnt: 2, ...o.stats }, rangeGrid: [[0, 0], [0, 1]], skill: null, ...o });

/**
 * 一个必然成环的 harness：`damaged` handler 里让同一个单位再吃一次 `loseHp`。
 *
 * 环的形状与线上那次一致 —— `loseHp → applyHpLoss → emit('damaged') → handler → loseHp …`，
 * 所以 `_dmgDepth` 全程停在 1（`_dmgDepth` 只在 `dealDamage` 里增减），撞闸门的是 `_emitDepth`。
 *
 * @param {{capErrors?: number, cycles?: number}} o `cycles` = 反复从顶层触发多少轮（每轮都吃满 MAX_HOOK_DEPTH 层）
 */
function ringBattle(o = {}) {
  const cycles = o.cycles ?? 400;
  const h = makeBattle({
    defs: { chess: { t_guard: guard() } },
    units: [{ chessId: 't_guard', row: 9, col: 5 }],
    enemies: [{ key: 'enemy_9021_acduml', time: 0, pos: [9, 7], tag: 'boss' }],
    content: 'none', autoFinish: false, timeLimit: 1e6,
    maxBattleErrors: o.capErrors,
    setup(b) {
      const u = b.allyUnits[0];
      // 无条件：只要还在闸门里就继续失败。闸门本身把递归截停，所以这里不会真爆栈。
      b.on('damaged', () => { b.loseHp(u, 1); }, { owner: u });
    },
  });
  h.step();
  /** 反复从顶层触发环：每一轮都会撞 MAX_HOOK_DEPTH 次闸门。 */
  h.drive = (n = cycles) => {
    const u = h.allies()[0];
    for (let i = 0; i < n && !h.b.finished; i++) h.b.loseHp(u, 1);
    h.run(h.TICK);
    return h;
  };
  return h;
}

test('递归闸门：重复违规照样计数（MAX_BATTLE_ERRORS 的判据不变），但 errors[] 只留一条', () => {
  // 上限放大到很大，先只看记账语义
  const h = ringBattle({ capErrors: 1e9, cycles: 400 });
  h.drive();
  const depthErrs = h.b.errors.filter((e) => e.label.startsWith('hookDepth:'));
  assert.equal(depthErrs.length, 1, 'errors[] 里只有一条 hookDepth（原来也是这条去重语义）');
  assert.ok(h.b.errorCount > MAX_HOOK_DEPTH, `errorCount 仍在增长（${h.b.errorCount} > ${MAX_HOOK_DEPTH}）`);
  // 消息形状与改动前逐字节一致：前缀 + 上限 + 结尾 + " — chain: …"
  assert.match(depthErrs[0].message, new RegExp(`^hook nesting deeper than ${MAX_HOOK_DEPTH}; handlers skipped — chain: `));
  assert.match(depthErrs[0].message, /damaged\(t_guard\)/, 'chain 里点名了成环的帧');
  assert.ok(typeof depthErrs[0].stack === 'string' && depthErrs[0].stack.length > 0, '第一条带完整栈');
  assert.equal(h.b.internalErrorCount ?? 0, 0, '这是 content 错误，不是引擎内部的');
});

test('递归闸门：重复违规的格式化只付一次 —— 后续不再构造 Error、不再求值 _chain()', () => {
  // spy 走 **prototype**：`_depthError` 里调的是 `this._chain(...)`，实例属性会遮蔽原型，但直接调用方
  // (`_depthError` → `this._chain`) 命中的是原型方法，所以在这里计数才准。
  const proto = Object.getPrototypeOf(makeBattle({ content: 'none' }).b);
  const realChain = proto._chain;
  let chainCalls = 0;
  proto._chain = function (...a) { chainCalls++; return realChain.apply(this, a); };
  try {
    const h = ringBattle({ capErrors: 1e9, cycles: 400 });
    h.drive();
    assert.equal(chainCalls, 1, `_chain() 只被求值一次（实际 ${chainCalls} 次），其余都被跳过`);
    assert.ok(h.b.errorCount > 100, `但错误仍被计数（${h.b.errorCount}）`);
    assert.equal(h.b.errors.filter((e) => e.label === 'hookDepth:damaged').length, 1);
  } finally {
    proto._chain = realChain;
  }
});

test('递归闸门：撞到 MAX_BATTLE_ERRORS 仍然把战斗强停为 timeout（这一条不能退化）', () => {
  const h = ringBattle({ capErrors: 200, cycles: 4000 });
  h.drive(4000);
  assert.equal(h.b.finished, true, '战斗被强停');
  assert.equal(h.result().reason, 'timeout', '理由是 timeout');
  assert.ok(h.b.errorCount > 200, `errorCount 越过了上限（${h.b.errorCount}）`);
  // 强停会再触发一次 `battleEnd`（它也从同一道闸门里发出），所以 `damaged` 与 `battleEnd` 各一条 —— 这是改动前
  // 就有的形状（两个不同 label ⇒ 两个不同的去重 key），不是新增的记录。
  assert.equal(h.b.errors.filter((e) => e.label === 'hookDepth:damaged').length, 1, 'damaged 只有一条');
  assert.ok(h.b.errors.filter((e) => e.label.startsWith('hookDepth:')).length <= 2, '闸门记录不超过 2 条');
});

test('递归闸门：强停的那句日志仍然带上 errorCount 与 last label', () => {
  const lines = [];
  const h = ringBattle({ capErrors: 50, cycles: 4000 });
  h.b.logger = { error: (...a) => lines.push(a.join(' ')), warn() {}, info() {}, log() {} };
  h.b.opts.quiet = false;
  h.drive(4000);
  const force = lines.find((l) => /battle force-ended as a timeout/.test(l));
  assert.ok(force, `有一句强停日志（${lines.length} 行）`);
  assert.match(force, /handler errors \(cap 50\); last: hookDepth:damaged/);
});

test('递归闸门：_safe 的 callback 闸门走同一套记账（技能 onEnd → activate 自环）', () => {
  // `_safe` 那一处（`hooks.js:253`）与 `emit` 共用 `_depthError`：消息前缀是 `callback nesting deeper than`，
  // 结尾是 `skipped`，同样只在第一条上求值 `_chain()`。
  const proto = Object.getPrototypeOf(makeBattle({ content: 'none' }).b);
  const realChain = proto._chain;
  let chainCalls = 0;
  proto._chain = function (...a) { chainCalls++; return realChain.apply(this, a); };
  try {
    const h = makeBattle({
      defs: { chess: { t_guard: guard({ skill: { duration: 0, spCost: 5, initSp: 5 } }) } },
      units: [{ chessId: 't_guard', row: 9, col: 5 }],
      content: 'generic', timeLimit: 5, hooks: [], maxBattleErrors: 1e9,
      kits: { t_guard: () => ({ skill: { kind: 'instant', trigger: 'SP_FULL', onEnd: ({ skill }) => { skill.activate('again', { free: true }); } } }) },
    });
    h.run(2);
    const errs = h.b.errors.filter((e) => e.label.startsWith('hookDepth:'));
    assert.equal(errs.length, 1, 'errors[] 一条');
    assert.match(errs[0].message, new RegExp(`^callback nesting deeper than ${MAX_HOOK_DEPTH}; skipped — chain: `));
    assert.equal(chainCalls, 1, `_chain() 只求值一次（实际 ${chainCalls}）`);
    assert.ok(h.b.errorCount >= 1, `错误被计数（${h.b.errorCount}）`);
    assert.equal(h.b._emitDepth, 0);
    checkInvariants(h.b);
  } finally {
    proto._chain = realChain;
  }
});

test('递归闸门：没触发的战斗一行记录都不多（正常战斗的 errorCount / errors 与改动前一致）', () => {
  // 一节真实的反伤干员 × 管 —— 合法交互，不碰闸门
  const h = makeBattle({ kind: 'boss', seed: 7, autoFinish: false, timeLimit: 40,
    sharedBoss: { hp: 1e9, maxHp: 1e9, damage(pid, a) { this.hp = Math.max(0, this.hp - a); } },
    units: [{ chessId: 'chess_char_4_17_b', row: 10, col: 6 }],
    enemies: [{ key: 'enemy_9021_acduml', time: 0, pos: [10, 7], tag: 'boss' }] });
  h.run(20);
  assert.equal(h.b.errors.filter((e) => e.label.startsWith('hookDepth:')).length, 0, '合法战斗不碰闸门');
  assert.equal(h.b._depthKeys.size, 0, '一次都没记 ⇒ 缓存是空的（不占任何内存）');
});

test('递归闸门：MAX_BATTLE_ERRORS 未被动过（防线不是 bug）', () => {
  assert.equal(MAX_BATTLE_ERRORS, 20000);
  assert.ok(MAX_HOOK_DEPTH >= 16 && MAX_HOOK_DEPTH <= 64);
});
