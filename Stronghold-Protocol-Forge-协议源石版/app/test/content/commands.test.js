// 策略指令（策略指令，official act3「策略技能的主动使用」）：备战侧（server/match/regimenCommands.js）
// 与战斗侧（server/sim/content/regimenCommands.js）两半，以及它们在数据里的那一份链。
//
// 这一套测试钉住三件事：
//   ① 每一张带指令的策略，数据里的技能链自洽（skillInfo / relatedSkills / unlockEffectId / effect.buffs 都对得上）；
//   ② commandView 的判断顺序（阶段 / 就绪 / 次数 / 冷却 / 资金）与官方四个 skillAvailType 的口径；
//   ③ 没有指令的策略（act2 保留的 13 张 + 手写管理员三张）**逐字段**不长出 regimenCommand —— 这是「加指令系统不改旧行为」
//      的唯一守卫。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, DATA } from '../match/harness.js';
import { createRegistry } from '../../server/match/effectsMeta.js';
import { current, commandView, useRegimenCommand, unsupportedCommandBuffs, ACTION_KEYS, BUFF_MODIFIERS, commandChoiceCandidates } from '../../server/match/regimenCommands.js';

const QUIET = { warn() {}, error() {}, info() {} };
const REG = createRegistry({ log: QUIET });

const withCommand = Object.values(DATA.bands).filter((b) => b.skillInfo);
const withoutCommand = Object.values(DATA.bands).filter((b) => !b.skillInfo);

test('数据：带主动指令的策略 = act3 的 61 张，act2 保留的 13 张与手写四张没有 skillInfo', () => {
  assert.equal(withCommand.length, 61, 'act3 的 61 张都有 skillInfo（含 PASSIVE 的，它们只是不能主动用）');
  assert.equal(withoutCommand.length, 14, '13 张 act2 保留策略 + 普瑞赛斯没有指令');
  for (const id of ['band_admin', 'band_admin2', 'band_admin3', 'band_priestess']) {
    assert.equal(DATA.bands[id].skillInfo, undefined, `${id} 是手写策略，不该有指令`);
  }
  // act3 的三种 skillType 都要在（PASSIVE 32 / ACTIVE 36 / NONE 6 是官方分布的子集）
  const types = new Set(withCommand.map((b) => b.skillInfo.skillType));
  for (const t of ['PASSIVE', 'ACTIVE', 'NONE']) assert.ok(types.has(t), `skillType ${t}`);
});

test('数据：每条技能链自洽（链首 = skillInfo，relatedSkills 收全链，unlockEffectId 指得到）', () => {
  for (const b of withCommand) {
    const head = b.skillInfo;
    assert.ok(b.relatedSkills && typeof b.relatedSkills === 'object', `${b.bandId}: relatedSkills`);
    assert.ok(b.relatedSkills[head.effectId], `${b.bandId}: 链首 ${head.effectId} 必须在 relatedSkills 里`);
    // 链首的字段要和 relatedSkills 里那份一致（build-data 两处各写一次）
    const rel = b.relatedSkills[head.effectId];
    assert.equal(rel.skillType, head.skillType, `${b.bandId}: skillType`);
    assert.equal(rel.skillAvailCount, head.skillAvailCount, `${b.bandId}: skillAvailCount`);
    assert.equal(rel.bandId, b.bandId, `${b.bandId}: relatedSkills.bandId`);
    // 每一条链环都要有对应的效果记录，且那条效果记录的 skillInfo（若有）与 chain 对得上
    for (const [sid, sk] of Object.entries(b.relatedSkills)) {
      const eff = DATA.effects[sid];
      assert.ok(eff, `${b.bandId}: 效果 ${sid} 不存在`);
      assert.ok(eff.skillInfo, `${b.bandId}: 效果 ${sid} 缺 skillInfo`);
      if (sk.unlockEffectId) {
        assert.ok(DATA.effects[sk.unlockEffectId], `${b.bandId}: unlockEffectId ${sk.unlockEffectId} 不存在`);
        assert.ok(b.relatedSkills[sk.unlockEffectId], `${b.bandId}: 下一环 ${sk.unlockEffectId} 必须在 relatedSkills 里`);
      }
    }
  }
});

test('数据：所有 ACTIVE 指令用到的 buff key 都已接通（没有静默无效的指令）', () => {
  const missing = unsupportedCommandBuffs({ bands: DATA.bands, effects: DATA.effects });
  assert.deepEqual(missing, [], `这些 buff key 没有实现：${missing.join(', ')}`);
  // 反向：ACTION_KEYS 里每一条都应该真的被某张策略用到（没有僵尸实现）
  const used = new Set();
  for (const b of withCommand) {
    for (const sk of Object.values(b.relatedSkills)) {
      if (sk.skillType !== 'ACTIVE') continue;
      for (const bf of DATA.effects[sk.effectId]?.buffs || []) used.add(bf.key);
    }
  }
  const zombie = [...ACTION_KEYS].filter((k) => !used.has(k) && !BUFF_MODIFIERS.has(k));
  assert.deepEqual(zombie, [], `这些动作键没有任何策略在用：${zombie.join(', ')}`);
});

function setup({ band = null, mode = 'solo', humans = 1, round = 1 } = {}) {
  const h = makeMatch({ mode, humans, seed: 41, registry: REG, fake: true }).start();
  h.toPrep(round);
  const m = h.m;
  const ps = h.ps('p_0');
  if (band) ps.bandId = band;
  return { h, m, ps };
}

test('commandView：没有指令的策略是 null，且不写 regimenCommand（旧行为不变）', () => {
  for (const b of withoutCommand) {
    // 每条策略**自己一局**：共用一局会让上一张策略留下的 regimenCommand 带过来（bandId 变了才会重建，
    // 而没 skillInfo 的策略连重建都不会 —— 那正是这里要证明的一件事）。
    const { ps } = setup({ band: b.bandId });
    // 这一局的初始策略就是 band_bldsk（先开局、后换 band），所以这里读一次 commandView：
    // 它必须**认出「现在这张没有指令」并把上一张留下的状态清掉**，而不是拿着旧 effectId 继续往下走。
    assert.equal(commandView(ps), null, `${b.bandId}: 无指令`);
    assert.equal(ps.regimenCommand, undefined, `${b.bandId}: 换到无指令的策略后不许留下该字段`);
  }
});

test('commandView：PASSIVE 的策略有链但没有可主动使用的指令', () => {
  const passive = withCommand.filter((b) => b.skillInfo.skillType === 'PASSIVE');
  assert.ok(passive.length > 0);
  for (const b of passive.slice(0, 6)) {
    const { ps } = setup({ band: b.bandId });
    assert.equal(commandView(ps), null, `${b.bandId}: PASSIVE 不可主动使用`);
    assert.ok(current(ps), `${b.bandId}: 但 current 仍解析得出（链在）`);
  }
});

test('commandView：ACTIVE 的策略给出目标形态、次数与可用性', () => {
  const active = withCommand.filter((b) => b.skillInfo.skillType === 'ACTIVE');
  assert.ok(active.length > 0);
  let checked = 0;
  for (const b of active) {
    const { ps } = setup({ band: b.bandId });
    // 充够钱，排除「资金不足」这一条干扰
    ps.funds = 200;
    const v = commandView(ps);
    assert.ok(v, `${b.bandId}: ACTIVE 应该有 commandView`);
    assert.equal(v.skillType, 'ACTIVE');
    assert.ok(['NO_TARGET', 'COMMON_CHESS', 'SHOP_SLOT', 'MAP_TILE'].includes(v.targetType), `${b.bandId}: targetType ${v.targetType}`);
    assert.ok(v.available || typeof v.reason === 'string', `${b.bandId}: 要么可用，要么给出原因`);
    checked++;
  }
  assert.equal(checked, active.length);
});

test('commandView：就绪后不可用（官方「休整期且未就绪时可使用」）', () => {
  const b = withCommand.find((x) => x.skillInfo.skillType === 'ACTIVE' && x.skillInfo.targetType === 'NO_TARGET');
  assert.ok(b, '至少有一条 NO_TARGET 的 ACTIVE 指令');
  const { ps } = setup({ band: b.bandId });
  ps.funds = 200;
  ps.ready = true;
  const v = commandView(ps);
  assert.equal(v.available, false);
  assert.match(v.reason, /休整期/);
});

test('useRegimenCommand：扣费、计数与次数上限（ROUND_RESET）', () => {
  // 找一条 cost 0、ROUND_RESET、NO_TARGET 的指令，行为最干净
  const b = withCommand.find((x) => {
    const s = x.skillInfo;
    return s.skillType === 'ACTIVE' && s.targetType === 'NO_TARGET' && s.skillAvailType === 'ROUND_RESET' && (s.skillCost || 0) === 0;
  });
  assert.ok(b, '至少有一条这样的指令');
  const { m, ps } = setup({ band: b.bandId });
  ps.funds = 200;
  const before = JSON.parse(JSON.stringify({ funds: ps.funds, roundUses: ps.regimenCommand?.roundUses ?? 0 }));
  const res = useRegimenCommand(ps, {});
  // 指令可能因为「没有可执行的效果」拒绝（数据里有些 ACTIVE 的效果依赖商店里真有东西），那也算诚实拒绝，不静默成 ok
  assert.ok(res === undefined || res.ok || res.error, '要么成功要么点名拒绝');
  if (res && res.ok) {
    assert.equal(ps.regimenCommand.roundUses, before.roundUses + 1, '成功一次就要记一次');
    assert.equal(ps.funds, before.funds, 'cost 0 的指令不动资金');
  } else {
    assert.ok(res.detail, '拒绝要给中文细节');
  }
});

test('useRegimenCommand：次数用完后再点就回「本回合次数已用完」', () => {
  const b = withCommand.find((x) => {
    const s = x.skillInfo;
    return s.skillType === 'ACTIVE' && s.skillAvailType === 'ROUND_RESET' && s.skillAvailCount >= 1;
  });
  const { ps } = setup({ band: b.bandId });
  ps.funds = 500;
  // 直接把本回合次数打满
  current(ps);
  ps.regimenCommand.roundUses = b.skillInfo.skillAvailCount;
  const v = commandView(ps);
  assert.equal(v.available, false);
  assert.match(v.reason, /次数已用完/);
});
// ---------------------------------------------------------------------------------------------------------------------
// 「追随者们」band_random · 好多委托！（业主 2026-11-13「策略追随者们不生效」）

test('追随者们：进休整期时开一张 2 选 1 的指令替换，选中即换掉当前指令（一回合只开一次）', () => {
  const { m, ps } = setup({ band: 'band_random', round: 1 });
  ps.bandId = 'band_random';
  // 这条策略的 buff 一直是数据里的 gain_band_skill_from_pool_in_prep，本树之前没有 handler
  const band = DATA.bands.band_random;
  assert.equal(band.buffs[0].key, 'gain_band_skill_from_pool_in_prep');
  // 候选：别的可主动使用的策略指令，不含自己、不含会自引的那两条
  const cands = commandChoiceCandidates(ps);
  assert.ok(cands.length >= 2, `候选不足：${cands.length}`);
  assert.ok(cands.every((c) => c.kind === 'command' && c.effectId === c.id));
  assert.ok(!cands.some((c) => c.effectId === current(ps).skill.effectId), '不含当前这一条');
  // 开选择：2 张
  const opened = m.offerCommandChoice(ps, cands, 2);
  assert.ok(opened.ok, JSON.stringify(opened));
  assert.equal(ps.personalChoice?.kind, 'command');
  assert.equal(ps.personalChoice.cards.length, 2);
  // 同一回合再开一次：不重开（官方「每次进入休整期时」）
  const again = m.offerCommandChoice(ps, cands, 2);
  assert.ok(again.ok);
  assert.equal(ps.personalChoice.cards.length, 2, '不叠加');
  const before = current(ps).skill.effectId;
  const pick = ps.personalChoice.cards[0];
  const res = m.handle('p_0', { t: 'g.choice', idx: 0, choiceId: ps.personalChoice.id });
  assert.ok(res.ok, JSON.stringify(res));
  assert.equal(ps.personalChoice, null, '选完就清掉');
  // 换成选中的那条（current() 可能沿 unlockEffectId 再往上升一级 —— 那是解锁链，
  // 所以断言「状态里的 effectId 是选中的那条」，而 current().skill 是链上当前那一级）。
  assert.equal(ps.regimenCommand.effectId, pick.effectId, '状态里的指令是选中的那条');
  assert.notEqual(ps.regimenCommand.effectId, before, '与选前不同');
  // 新指令的计数从零开始（不继承上一条的回合次数 / 冷却 / 标记）
  assert.equal(ps.regimenCommand.roundUses, 0);
  assert.deepEqual(ps.regimenCommand.marks, []);
});
