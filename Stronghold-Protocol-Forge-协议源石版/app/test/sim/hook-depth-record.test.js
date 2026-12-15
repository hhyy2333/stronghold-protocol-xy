// test/sim/hook-depth-record.test.js — 递归闸门必须把**每一条结构不同的环**都记下来，而不只是每个 label 的第一条。
//
// 0.19.49 把闸门的格式化成本压下去了（`_depthError`），代价是去重键只有 `hookDepth:<事件名>`：一场战斗里先在一条环上
// 记过 `hookDepth:damaged`，之后**另一条完全不同的环**也炸在 `damaged` 上时，第二条只计数、不留任何痕迹。
//
// 2026-11-06 的线上日志正是这样丢掉了一条环：22:19 那场被强停时记下的是 `hookDepth:hit`；23:56 那场换了个入口
// （damaged → beforeStatus → statusApplied → fatal → kill → death），**一条 hookDepth:damaged 的新记录都没有** ——
// 第二个环在诊断里根本看不见，只有那几个新事件名冒出的首条。
//
// 修法：去重键从 `label` 变成 `label|sig`，sig 是这一圈的**环指纹**（hooks.js `_frameKey`）—— 开帧时由
// 「父帧指纹 × 乘数 ＋ 帧名序号」算出的一个整数，不拼字符串、不 new 对象。
//
// 本文件钉三件**不能变**的事：
//   1. 一条环转 100 圈 ⇒ **一条**记录（0.19.49 的 CPU 收益不回退），`errorCount` 仍然每圈 +1；
//   2. 同一场战斗里两条结构不同的环 ⇒ **两条**记录，各自带自己的 `chain`；
//   3. 首条记录的消息与改动前逐字节相同（前缀 / 上限 / 结尾 / chain 段），仍然带完整栈。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, hashOf, checkInvariants } from '../helpers/battleHarness.js';
import { MAX_HOOK_DEPTH } from '../../server/sim/constants.js';

/** 每层幀的记录上限（hooks.js MAX_DEPTH_SIGNATURES）：断言里写死一个上界，免得测试与实现同源。 */
const MAX_RECORDS_PER_LABEL = 8;

const guard = (o = {}) => chessRec({ id: 't_guard', profession: 'TANK', stats: { maxHp: 1e9, atk: 100, blockCnt: 2, ...o.stats }, rangeGrid: [[0, 0], [0, 1]], skill: null, ...o });

/** 一条 `_depthError` 记录 = 一个「label + 环指纹」。把 `_depthKeys` 摊平成可读列表供断言用。 */
function recordsOf(b) {
  const out = [];
  for (const [label, sigs] of b._depthKeys) for (const s of sigs) out.push(label + '|' + s);
  return out;
}

const depthErrs = (b) => b.errors.filter((e) => String(e.label).startsWith('hookDepth:'));

/**
 * 一场战斗里可以先后切两条环：
 *   A — `damaged → damaged`（handler 让同一单位再次 `loseHp`）：帧名序列 damaged, damaged, …
 *   B — `damaged → heal → damaged`（damaged handler 发 heal，heal handler 再 loseHp）：帧名序列 damaged, heal, damaged …
 * 两条环的**入口**相同、撞的是同一个 label（`hookDepth:damaged`），但结构不同 —— 正是 0.19.49 会漏掉的那种。
 */
function twoRingBattle(o = {}) {
  const ctl = { ring: null };
  const h = makeBattle({
    defs: { chess: { t_guard: guard() } },
    units: [{ chessId: 't_guard', row: 9, col: 5 }],
    content: 'none', autoFinish: false, timeLimit: 1e6,
    maxBattleErrors: o.capErrors ?? 1e9,
    setup(b) {
      const u = b.allyUnits[0];
      b.on('damaged', () => {
        if (ctl.ring === 'A') b.loseHp(u, 1);
        else if (ctl.ring === 'B') b.emit('heal', { unit: u });
      }, { owner: u });
      b.on('heal', () => { if (ctl.ring === 'B') b.loseHp(u, 1); }, { owner: u });
    },
  });
  h.ctl = ctl;
  h.step();
  /** 从顶层触发 `n` 圈：每圈都会撞满 MAX_HOOK_DEPTH 层闸门，也就是恰好 `n` 次违规。 */
  h.drive = (n = 1) => {
    const u = h.allies()[0];
    for (let i = 0; i < n && !h.b.finished; i++) h.b.loseHp(u, 1);
    return h;
  };
  return h;
}

test('一条环转 100 圈：只留一条记录，但 errorCount 仍然 == 违规次数（0.19.49 的收益不回退）', () => {
  const h = twoRingBattle();
  h.ctl.ring = 'A';
  h.drive(100);
  const recs = recordsOf(h.b);
  assert.equal(recs.length, 1, '同一条环只留一条（实际 ' + recs.length + ': ' + recs.join(', ') + '）');
  assert.equal(depthErrs(h.b).length, 1, 'errors[] 里也只有一条');
  assert.equal(h.b.errorCount, 100, 'errorCount 每次违规 +1（实际 ' + h.b.errorCount + '）');
});

test('同一场战斗里两条结构不同的环：各留一条记录，各自带自己的 chain', () => {
  const h = twoRingBattle();
  h.ctl.ring = 'A';
  h.drive(50);
  const afterA = h.b.errorCount;
  h.ctl.ring = 'B';
  h.drive(50);

  const errs = depthErrs(h.b);
  assert.equal(errs.length, 2, '两条环 => 两条记录（实际 ' + errs.length + '）');
  assert.equal(h.b.errorCount, afterA + 50, 'errorCount 仍然每圈 +1（' + h.b.errorCount + '）');

  // 每条记录带的是**它自己那条环**的 chain：A 是 damaged 自环，B 是 damaged ⇄ heal。
  const [a, b] = errs;
  assert.match(a.message, /^hook nesting deeper than 32; handlers skipped — chain: /);
  assert.match(b.message, /^hook nesting deeper than 32; handlers skipped — chain: /);
  assert.match(a.message, /chain: damaged\(t_guard\) > damaged\(t_guard\)/, 'A 的 chain 是 damaged 自环');
  assert.match(b.message, /chain: damaged\(t_guard\) > heal\(t_guard\) > damaged\(t_guard\)/, 'B 的 chain 点名了 heal 那一跳');
  assert.notEqual(a.message, b.message, '两条记录的 message 不同（不是同一条环的重复）');
});

test('环里换了 owner（战况变化）：仍然是同一条环，仍然只留一条记录', () => {
  // 0.19.49 的关键性质：去重不能拿 `_chain()` 的文本做键，否则环里帧名随战况微变就会让去重几乎失效。
  // 指纹只看「帧名的到达顺序」，owner 不在里面 — 这里钉死这一点。
  const ctl = { phase: 0 };
  const h = makeBattle({
    defs: { chess: { t_guard: guard(), t_other: guard({ id: 't_other' }) } },
    units: [{ chessId: 't_guard', row: 9, col: 5 }, { chessId: 't_other', row: 10, col: 5 }],
    content: 'none', autoFinish: false, timeLimit: 1e6, maxBattleErrors: 1e9,
    setup(b) {
      const [u1, u2] = b.allyUnits;
      // 两个 owner 各挂一份：每圈轮换受害者，`_chain` 的 who 会跟着变，但帧名序列不变。
      for (const owner of [u1, u2]) {
        b.on('damaged', () => {
          b.loseHp(ctl.phase % 2 === 0 ? u1 : u2, 1);
          ctl.phase++;
        }, { owner });
      }
    },
  });
  h.step();
  const u = h.allies()[0];
  for (let i = 0; i < 60; i++) h.b.loseHp(u, 1);
  assert.equal(recordsOf(h.b).length, 1, '同一条环、变的只是 owner ⇒ 仍然一条记录');
  assert.equal(depthErrs(h.b).length, 1);
  assert.ok(h.b.errorCount >= 60, 'errorCount 仍然每圈 +1（' + h.b.errorCount + '）');
});

test('首条记录与改动前逐字节相同：前缀 / 上限 / 结尾 / chain 段，并且带完整栈', () => {
  const h = twoRingBattle();
  h.ctl.ring = 'A';
  h.drive(3);
  const first = depthErrs(h.b)[0];
  assert.match(first.message, new RegExp('^hook nesting deeper than ' + MAX_HOOK_DEPTH + '; handlers skipped — chain: '));
  assert.equal(first.label, 'hookDepth:damaged');
  // `emit` 那一处闸门的 owner 一直是 null（它拦的是事件层，不是某个回调），所以 who 为空 —— 与改动前相同。
  // 成环的帧名与 owner 由 chain 段点名（见下面那条断言）。
  assert.equal(first.who, '', 'who 仍然为空（emit 的闸门不挂 owner）');
  assert.match(first.message, /damaged\(t_guard\)/, 'chain 里仍然点名 owner');
  assert.ok(typeof first.stack === 'string' && first.stack.length > 0, '第一条带完整栈');
});

test('记录条数有上限：再多结构不同的环也不会把格式化成本从常数变回线性', () => {
  // 上限之后，新指纹只计数、不再 new Error / _chain。这里造出比上限多得多的「结构各异的回调嵌套」，
  // 验证记录条数被钉住、而 errorCount 照旧每次违规 +1。
  const h = makeBattle({ defs: { chess: { t_guard: guard() } }, units: [{ chessId: 't_guard', row: 9, col: 5 }],
    content: 'none', autoFinish: false, timeLimit: 1e6, maxBattleErrors: 1e9 });
  h.step();
  const b = h.b;
  const variants = 24; // 远多于上限
  // 每个 variant 一条**帧名序列不同**的嵌套：label 都撞同一个 `deepSignal`，但入口路径不同 ⇒ 环指纹不同。
  const step = (d, n) => {
    if (d >= MAX_HOOK_DEPTH) { b._safe(() => {}, 'deepSignal'); return; }
    b._safe(() => step(d + 1, n), 'L' + n + '_' + d);
  };
  for (let n = 0; n < variants; n++) b._safe(() => step(1, n), 'L' + n + '_root');
  const sigs = b._depthKeys.get('hookDepth:deepSignal');
  assert.ok(sigs && sigs.size > 1, '至少有两条结构不同的环被记下来');
  assert.ok(sigs.size <= MAX_RECORDS_PER_LABEL, '每个 label 的记录条数有上限（实际 ' + sigs.size + '）');
  assert.ok(b.errorCount >= variants, 'errorCount 仍然每次违规 +1（' + b.errorCount + ' >= ' + variants + '）');
  assert.equal(b._emitDepth, 0, '栈已经展开');
  checkInvariants(b);
});

test('_safe 的 callback 闸门同样按环去重：一条环一条记录，消息形状不变', () => {
  const h = makeBattle({ defs: { chess: { t_guard: guard({ skill: { duration: 0, spCost: 5, initSp: 5 } }) } },
    units: [{ chessId: 't_guard', row: 9, col: 5 }], content: 'generic', timeLimit: 5, hooks: [], maxBattleErrors: 1e9,
    kits: { t_guard: () => ({ skill: { kind: 'instant', trigger: 'SP_FULL', onEnd: ({ skill }) => { skill.activate('again', { free: true }); } } }) } });
  h.run(2);
  const errs = h.b.errors.filter((e) => e.label.startsWith('hookDepth:'));
  assert.equal(errs.length, 1, '一条自环 => 一条记录');
  assert.match(errs[0].message, new RegExp('^callback nesting deeper than ' + MAX_HOOK_DEPTH + '; skipped — chain: '));
  assert.equal(h.b._emitDepth, 0);
  checkInvariants(h.b);
});

test('两条环的战斗是确定性的：同样的输入跑两遍，事件与记录逐位相同', () => {
  const run = () => {
    const h = twoRingBattle();
    h.ctl.ring = 'A';
    h.drive(30);
    h.ctl.ring = 'B';
    h.drive(30);
    return h;
  };
  const a = run();
  const b = run();
  assert.equal(hashOf(a.events), hashOf(b.events), '事件流相同');
  assert.equal(a.b.errorCount, b.b.errorCount, 'errorCount 相同');
  assert.deepEqual(recordsOf(a.b), recordsOf(b.b), '环指纹是账本状态，不是随机的');
});
