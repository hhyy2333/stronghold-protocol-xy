// test/match/public-stream-seq.test.js — the m.public STREAM NUMBERS (DESIGN §8.2.1).
//
// 两条改动，各自钉成断言（2026-11-16，YG：「搞过来」）：
//
//   1. **顶层键没有白名单。** 以前 `server/viewsDelta.js` 有一份 `SCALAR_KEYS`；一个不在名单里、基线也没有的顶层键会让
//      diff 判 `ok: false`，于是**整房**下一帧变全量。工坊包加一个 `econ` 就是这种代价，而 docs/NET-TUNING.md 把这份名单
//      称作「隐式契约」—— 忘了登记不会红，只会静默退化成全量。现在任何新顶层键都只是"这一帧里多一个键"，带上就是了。
//   2. **流号 `seq` / `base`。** 每帧一个自增号、增量帧写明它补的是哪一号（移植上游 0.4.0 `shared/stateDelta.js` 的
//      `StateReceiver`）。客户端发现自己手里的号对不上，就**当帧**判不可合并并去要全量，而不是等 `PUBLIC_FULL_EVERY`
//      （32 帧 ≈ 3.2 s）的保活。旧服务端 / 测试夹具不发这两个号时，行为与从前逐字相同。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicDelta, publicBaseline, isEmptyDelta } from '../../server/viewsDelta.js';
import { applyPublic } from '../../public/js/matchDelta.js';

/** A minimal full view, the shape `publicView()` gives for the fields a delta cares about. */
const view = (extra = {}) => ({
  t: 'm.public', phase: 'PREP', round: 5, teamLp: 24,
  players: [{ playerId: 'p0', seat: 0, funds: 1 }, { playerId: 'p1', seat: 1, funds: 1 }],
  fields: [{ fieldId: 'f0', wave: 3 }],
  ...extra,
});

test('a NEW top-level key a pack added rides the delta whole — it is not a reset point any more', () => {
  const base = publicBaseline(view());
  const res = publicDelta(base, view({ econ: { gold: 5 } }), { seq: 2, base: 1 });
  assert.equal(res.ok, true, 'no whitelist to be missing from: ' + res.why);
  assert.deepEqual(res.frame.econ, { gold: 5 }, 'the key is carried as its own value');
  assert.deepEqual(res.next.econ, { gold: 5 }, 'and it joins the baseline, so it diffs like any other key from now on');
  // the frame right after it patches the new key FIELD-wise, not whole again
  const after = publicDelta(res.next, view({ econ: { gold: 6 } }), { seq: 3, base: 2 });
  assert.equal(after.ok, true);
  assert.deepEqual(after.frame.econ, { gold: 6 });
});

test('a key that was never in the view and then APPEARS is a change, not a refusal (the engine-side twin)', () => {
  const base = publicBaseline(view());
  // 协议源石 的两块：`hex` 在 HEX_DRAFT 才出现，`enemyHexes` 从第一次抽卡起每阶段都在
  for (const key of ['hex', 'enemyHexes', 'commandEffects', 'anythingAPackInvents']) {
    const res = publicDelta(base, view({ [key]: [{ id: 'x' }] }), { seq: 2, base: 1 });
    assert.equal(res.ok, true, `${key} must ride the delta, got: ${res.why}`);
    assert.deepEqual(res.frame[key], [{ id: 'x' }]);
  }
});

test('a value JSON cannot carry still refuses (that check was never about the whitelist)', () => {
  const base = publicBaseline(view());
  const res = publicDelta(base, view({ econ: new Map([['a', 1]]) }), { seq: 2, base: 1 });
  assert.equal(res.ok, false, 'a Map is not a JSON value: the caller sends a full frame');
  assert.match(res.why, /not a JSON value/);
});

test('the stream numbers ride the frame markers, never the payload', () => {
  const base = publicBaseline(view());
  const res = publicDelta(base, view({ teamLp: 23 }), { seq: 7, base: 6 });
  assert.equal(res.ok, true);
  assert.equal(res.frame.seq, 7);
  assert.equal(res.frame.base, 6);
  // a frame with nothing but the numbers is still "nothing to send"
  const empty = publicDelta(base, view(), { seq: 8, base: 7 });
  assert.equal(empty.ok, true);
  assert.equal(isEmptyDelta(empty.frame), true, 'seq/base are markers, the dirty-mark dedup still drops the frame');
});

test('no numbers given (a test fixture, a tool) keeps the frame byte-identical to before', () => {
  const base = publicBaseline(view());
  const res = publicDelta(base, view({ teamLp: 23 }));
  assert.deepEqual(Object.keys(res.frame).sort(), ['delta', 't', 'teamLp']);
});

test('CLIENT: a delta whose base is not the number we hold is refused on the spot (one frame, not 32)', () => {
  const full = { ...view(), seq: 1 };
  const s1 = applyPublic(null, full);
  assert.equal(s1.ok, true);
  const ok = applyPublic(s1.state, { t: 'm.public', delta: true, seq: 2, base: 1, teamLp: 23 });
  assert.equal(ok.ok, true, 'a contiguous frame merges');
  const gap = applyPublic(ok.state, { t: 'm.public', delta: true, seq: 5, base: 4, teamLp: 21 });
  assert.equal(gap.ok, false, 'frames 3 and 4 never arrived: patching 4 onto 2 would be a silently wrong roster');
  assert.equal(gap.reason, 'bad-delta');
});

test('CLIENT: a stale FULL frame never rewinds a newer baseline', () => {
  const s1 = applyPublic(null, { ...view(), seq: 1 });
  const s2 = applyPublic(s1.state, { ...view({ teamLp: 23 }), seq: 2 });
  assert.equal(s2.ok, true);
  const stale = applyPublic(s2.state, { ...view({ teamLp: 99 }), seq: 1 });
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, 'stale');
});

test('CLIENT: unnumbered frames behave exactly as before (an older server, a StubMatch, a fixture)', () => {
  const s1 = applyPublic(null, view());
  assert.equal(s1.ok, true);
  for (const teamLp of [23, 22, 21]) {
    const step = applyPublic(s1.state, { t: 'm.public', delta: true, teamLp });
    assert.equal(step.ok, true, 'nothing to check, nothing refused');
  }
});

test('END TO END: a real match numbers every frame it broadcasts, and the client merges the whole stream', async () => {
  const { makeMatch } = await import('./harness.js');
  const h = makeMatch({ mode: 'coop', humans: 3, seed: 4411, fake: true });
  h.start();
  h.toPrep(1);
  h.flushAll();
  const pub = h.bc.filter((x) => x && x.t === 'm.public');
  assert.ok(pub.length > 1, `a stream, not one frame (saw ${pub.length})`);
  for (const f of pub) assert.ok(Number.isSafeInteger(f.seq) && f.seq >= 1, 'every frame carries a number');
  // strictly increasing, no holes, and every delta patches exactly the frame before it
  let prev = 0;
  for (const f of pub) {
    assert.equal(f.seq, prev + 1, 'the counter never skips or rewinds');
    if (f.delta === true) assert.equal(f.base, prev, 'a delta names the frame it patches');
    prev = f.seq;
  }
  assert.deepEqual(h.publicView().teamLp, h.m.publicView().teamLp, 'the browser merge lands on the engine view');
  h.m.dispose();
});
