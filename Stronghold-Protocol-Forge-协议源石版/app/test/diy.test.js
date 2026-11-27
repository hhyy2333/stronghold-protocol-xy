// test/diy.test.js — the 自选 rules of shared/diy.js over the real data (data/chess.json, data/backups.json; DATA.md §18):
// the legal picks per tier (diyPool, with and without the kit registry), one pick against a slot (checkDiyPick: the
// prototypes' locked skill / module, an owned operator's choice of skill and module at the slot's stage), the composed
// record (diyRecord: the slot's identity, no 特质, derived bonds, the operator's body at the slot form) and a whole roster
// (validateDiyPicks). Research 0.2.0 §2; the owner's decisions of 2026-10-05.
// Run: node --test test/diy.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { diyPool, diySlot, diySlotIds, checkDiyPick, diyRecord, diyRecordOf, validateDiyPicks, lockedSelection, diyTokenOwner, isDiyModule, DIY_TIERS } from '../shared/diy.js';
import { unitForm, composeUnitRecord } from '../shared/standIn.js';
import { composeStats, composeTalents } from '../shared/loadoutRecord.js';
import { normalizeChess, resolveLoadout, loadoutRecord } from '../server/sim/simdata.js';
import { KITTED_CHARS, GENERIC_KIT_CHARS, STANDIN_KITS, OPERATOR_KITS } from '../server/sim/content/kits/index.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8'));
const chess = load('chess');
const backups = load('backups');
const DATA = { chess, backups };
const { ownedPool, prototypes } = backups.diy;
const ELITES = ['char_608_acpion', 'char_609_acguad', 'char_610_acfend', 'char_611_acnipe', 'char_612_accast', 'char_613_acmedc', 'char_614_acsupo', 'char_615_acspec', 'char_617_sharp2'];
const RESERVES5 = ['char_601_cguard', 'char_602_cdfend', 'char_603_csnipe', 'char_604_ccast', 'char_605_cmedic', 'char_606_csuppo'];
const COLLAB = ['char_456_ash', 'char_1029_yato2', 'char_4123_ela', 'char_4141_marcil', 'char_4182_oblvns', 'char_4217_makoto'];
const SIEGE = 'char_112_siege';
const T5 = 'chess_char_5_diy1_a', T5B = 'chess_char_5_diy2_a', T6 = 'chess_char_6_diy1_a', T6B = 'chess_char_6_diy2_a';

test('slots: six per tier (5, 6), each with its elite twin', () => {
  assert.deepEqual(DIY_TIERS, [5, 6]);
  // 规程的名册是 5阶 6 个 + 6阶 6 个（本树按 0.4.0 的选择自编对齐）
  assert.equal(diySlotIds(DATA).length, 12);
  for (const tier of [5, 6]) {
    const ids = diySlotIds(DATA).filter((id) => diySlot(id, DATA).tier === tier);
    assert.deepEqual(ids, Array.from({ length: 6 }, (_, i) => `chess_char_${tier}_diy${i + 1}_a`));
  }
  assert.deepEqual(diySlot('chess_char_6_diy2_b', DATA) && { ...diySlot('chess_char_6_diy2_b', DATA), normal: undefined, golden: undefined },
    { baseId: T6B, goldenId: 'chess_char_6_diy2_b', tier: 6, shopLevel: 6, elite: true, normal: undefined, golden: undefined });
  assert.deepEqual([T5, T5B, T6, T6B].map((id) => diySlot(id, DATA).shopLevel), [5, 5, 6, 6], 'shopLevelDisplayDataDict: the 调度中心 level that lists the slot');
  assert.equal(diySlot('chess_char_5_01_a', DATA), null, 'not a slot');
  assert.equal(diyTokenOwner(SIEGE, chess.chess_char_6_diy1_b.status), 'char_112_siege@2/60/7/3');
});

test('diyPool: tier 5 = 15 prototypes + 62 owned 6★, tier 6 = 9 + 62; no preset, no collab; with the kit registry only kitted operators', () => {
  const p5 = diyPool(5, { data: DATA }), p6 = diyPool(6, { data: DATA });
  assert.deepEqual(p5, [...RESERVES5, ...ELITES, ...ownedPool]);
  assert.deepEqual(p6, [...ELITES, ...ownedPool]);
  // owned 6★ 的**条数从数据算**（甄选池 = 6★ 里没被任何棋子认领的那些）：act3 的棋子行、
  // 伊比利亚的棋子行、卡西米尔换 act3 的 6 张都会不断把人带进商店池，写死数字每轮都要改一次。
  // 写死过的历史：75（0.2.0）→ 72（伊比利亚）→ 64（官方 act3 两条盟约 + 两名自制干员）→ 62。
  assert.ok(ownedPool.length > 0 && ownedPool.length < 80, `${ownedPool.length} 名可获 6★`);
  assert.deepEqual([p5.length, p6.length], [RESERVES5.length + ELITES.length + ownedPool.length, ELITES.length + ownedPool.length]);
  const roster = new Set(Object.values(chess).map((c) => c.charId).filter(Boolean));
  // 官方规则「不可甄选已在名单中的固定干员」对**自制**干员不适用：结城理 / 丰川祥子 是业主加的，
  // 他们既有 chess 行、也留在自选池里（业主 2026-11-12「两个自制干员放到自选干员里」）。
  const DIY_ALSO_OWNED = new Set(['char_4182_oblvns', 'char_4217_makoto']);
  // COLLAB 是「联动干员不进自选」的名单；结城理 / 丰川祥子 虽然出身联动，业主 2026-11-12 要把他们放进自选，
  // 所以这两个 id 从这条排除里豁免。
  for (const id of p5) assert.ok((!roster.has(id) || DIY_ALSO_OWNED.has(id)) && (!COLLAB.includes(id) || DIY_ALSO_OWNED.has(id)), id);
  assert.deepEqual(diyPool(4, { data: DATA }), [], 'no 自选 slot at tier 4');
  // the kit registry: the 预备干员 run the generic kit (exact for their skills), the nine elites their stand-in kits, the
  // owned 6★ only with an operator kit file (kits/index.js OPERATOR_KIT_FILES), in pool order
  assert.deepEqual(GENERIC_KIT_CHARS.filter((id) => prototypes['5'].includes(id)), RESERVES5);
  for (const id of ELITES) assert.equal(typeof STANDIN_KITS[id], 'function', `${id}: stand-in kit`);
  const ops = ownedPool.filter((id) => typeof OPERATOR_KITS[id] === 'function');
  // 有 kit 文件的干员**应当**是自选池里那些 —— 例外是业主明确放进自选、但没有独立 kit 的（见下面那条）。
  // 2026-11-14 新增：逻各斯 char_4133_logos / 黍 char_2025_shu 按 act3 进了**商店棋子**，于是离开自选池；
  // 它们本来就没有 OPERATOR_KITS 条目，所以这两条只需从「kit 文件 ⊂ 自选池」里让开。
  // 2026-11-15：可露希尔 / 贝洛内 / 斥罪 按 act3 进商店棋子池 ⇒ 离开自选池，但 kit 仍注册（自选与商店共用一张表）。
const KIT_WITHOUT_POOL = ['char_4133_logos', 'char_2025_shu', 'char_416_zumama', 'char_4204_mantra',
  'char_4228_closur', 'char_4037_demetr', 'char_4065_judge'];
  assert.deepEqual([...ops].sort(), Object.keys(OPERATOR_KITS).filter((id) => !KIT_WITHOUT_POOL.includes(id)).sort(),
    'every operator kit of the 自选 pool is an owned-6★ pick');
  assert.deepEqual(diyPool(5, { data: DATA, kitted: KITTED_CHARS }), [...RESERVES5, ...ELITES, ...ops]);
  assert.deepEqual(diyPool(6, { data: DATA, kitted: KITTED_CHARS }), [...ELITES, ...ops]);
  assert.deepEqual(diyPool(6, { data: DATA, kitted: (id) => id === SIEGE }), [SIEGE], 'a predicate works too');
  assert.deepEqual(diyPool(5, { data: DATA, kitted: [] }), [], 'nothing kitted, nothing offered');
});

test('checkDiyPick: a prototype carries its locked skill / module (与系统补位时一致) — omitted ⇒ filled in, another ⇒ refused', () => {
  for (const [slot, tier] of [[T5, 5], [T6, 6]]) {
    for (const id of prototypes[tier]) {
      const lk = lockedSelection(DATA, tier, id);
      assert.deepEqual(checkDiyPick(slot, { charId: id }, DATA), { ok: true, pick: { charId: id, ...lk } }, `${id}@${tier}`);
      assert.deepEqual(checkDiyPick(slot, { charId: id, skillIndex: lk.skillIndex, uniEquipId: lk.uniEquipId }, DATA).ok, true);
      const other = lk.skillIndex === 0 ? 1 : 0;
      if (unitForm(backups, id, chess[slot].status).skills.some((s) => s.index === other)) {
        assert.match(checkDiyPick(slot, { charId: id, skillIndex: other }, DATA).error, /prototype carries skill/, `${id}@${tier}: skill-locked`);
      }
    }
  }
  assert.deepEqual(lockedSelection(DATA, 5, 'char_609_acguad'), { skillIndex: 2, uniEquipId: 'uniequip_002_acguad' });
  assert.deepEqual(lockedSelection(DATA, 6, 'char_617_sharp2'), { skillIndex: 0, uniEquipId: 'uniequip_002_sharp2' });
  assert.deepEqual(lockedSelection(DATA, 5, 'char_605_cmedic'), { skillIndex: 2, uniEquipId: null });
  assert.match(checkDiyPick(T5, { charId: 'char_609_acguad', uniEquipId: 'none' }, DATA).error, /prototype carries module/);
  assert.match(checkDiyPick(T5, { charId: 'char_609_acguad', uniEquipId: 'uniequip_001_acguad' }, DATA).error, /prototype carries module/);
  assert.deepEqual(checkDiyPick(T5, { charId: 'char_609_acguad', skillIndex: null, uniEquipId: null }, DATA).pick, { charId: 'char_609_acguad', skillIndex: 2, uniEquipId: 'uniequip_002_acguad' }, 'null = the locked selection');
  assert.equal(lockedSelection(DATA, 5, SIEGE), null, 'an owned operator has no lock');
});

test('checkDiyPick: an owned 6★ chooses any of its 3 skills and any module of its elite form at the slot\'s stage (or none); illegal picks are refused', () => {
  for (const slot of [T5, T6]) {
    for (const s of [0, 1, 2]) {
      for (const m of [undefined, null, 'none', 'uniequip_002_siege', 'uniequip_003_siege']) {
        const c = checkDiyPick(slot, { charId: SIEGE, skillIndex: s, uniEquipId: m }, DATA);
        assert.deepEqual(c, { ok: true, pick: { charId: SIEGE, skillIndex: s, uniEquipId: m && m !== 'none' ? m : null } }, `${slot} S${s + 1} ${m}`);
      }
    }
  }
  const bad = [
    [T5, { charId: SIEGE }, /needs a skill index/],
    [T5, { charId: SIEGE, skillIndex: 3 }, /no skill 3/],
    [T5, { charId: SIEGE, skillIndex: 0, uniEquipId: 'uniequip_001_siege' }, /no module uniequip_001_siege/],
    [T5, { charId: SIEGE, skillIndex: 0, uniEquipId: 'uniequip_002_acguad' }, /no module/],
    [T6, { charId: 'char_601_cguard' }, /not a tier-6 自选 pick/],
    [T5, { charId: 'char_600_cpione' }, /not a tier-5/],
    [T5, { charId: 'char_607_cspec' }, /not a tier-5/],
    [T5, { charId: 'char_102_texas', skillIndex: 0 }, /not a tier-5/],
    [T6, { charId: 'char_1012_skadi2', skillIndex: 0 }, /not a tier-6/],
    [T5, { charId: 'char_456_ash', skillIndex: 0 }, /not a tier-5/],
    [T5, null, /bad pick/],
    [T5, { charId: 42 }, /bad pick/],
    ['chess_char_5_01_a', { charId: SIEGE, skillIndex: 0 }, /not a 自选 slot/],
  ];
  for (const [slot, pick, re] of bad) assert.match(checkDiyPick(slot, pick, DATA).error, re, JSON.stringify(pick));
});

test('validateDiyPicks: a roster never carries a module of another game mode — 集成战略 ISW-A / SO-A / SO-B, 生息演算 RA-A [ASSUMED, the owner\'s decision of 2026-10-05 for ISW-A]; the record still composes it', () => {
  const backups = DATA.backups;
  const refused = new Set();
  for (const charId of backups.diy.ownedPool) {
    for (const [slot, key] of [[T5, '2/60/7/1'], [T6, '2/60/7/3']]) {
      for (const mod of backups.units[charId].forms[key]?.modules ?? []) {
        const pick = { charId, skillIndex: 0, uniEquipId: mod.uniEquipId };
        assert.ok(checkDiyPick(slot, pick, DATA).ok, `${charId} ${mod.uniEquipId}: a legal record (the sim and the kits field it)`);
        const v = validateDiyPicks({ [slot]: pick }, { data: DATA });
        if (/^(ISW|SO|RA)-/.test(mod.typeName)) {
          assert.match(v.detail || '', /module of another game mode/, `${charId} ${mod.uniEquipId}`);
          assert.equal(isDiyModule(mod), false);
          refused.add(`${mod.typeName} ${mod.uniEquipId}`);
        } else assert.ok(v.ok, `${charId} ${mod.uniEquipId}: ${v.detail}`);
      }
    }
  }
  // 凯尔希, 傀影, 菲亚梅塔, 提丰, 艾丽妮, 霍尔海雅 (ISW-A); 电弧 SO-A / SO-B, 机械师 SO-A; 森蚺 RA-A
  // 池子里带「别的模式」模组的条数**从数据算**：每被棋子认领一位就少一条（艾丽妮 由伊比利亚认领，
  // 霍尔海雅 由卡西米尔换 act3 认领）。
  const modeOnly = [...refused].map((x) => x.split(' ')[0]).sort();
  const wantMode = modeOnly.filter((x) => /^(ISW|SO|RA)-/.test(x));
  assert.deepEqual(modeOnly, wantMode, '只收其它模式的模组');
  // 2026-11-14：森蚺（char_416_zumama，带 RA-A）按 act3 进了**商店棋子**，于是自选池里再没有人带 RA-A ——
  // 那是「池里恰好没人带」而不是「过滤失效」，判据改成「每个模式标记要么还出现在池里，要么它的持有人已经不在池里」。
  const POOL_LEFT = ['char_416_zumama'];
  for (const m of ['ISW-A', 'SO-A', 'SO-B', 'RA-A']) {
    const holderGone = m === 'RA-A' && POOL_LEFT.every((id) => !ownedPool.includes(id));
    assert.ok(modeOnly.includes(m) || holderGone, `${m}: 池里仍有人带它`);
  }
  assert.ok(modeOnly.filter((x) => x === 'ISW-A').length <= 5, 'ISW-A 的持有人不超过 5 名');
  // every refused module's own parts are tied to its mode: the text "在…中" of its trait / talents
  // 森蚺（char_416_zumama）2026-11-14 按 act3 进了商店棋子 ⇒ 不在 backups.units 里了（自选池才有那份）。
  // 她的模组从**棋子行**读（精锐行 equipLevel 1 / 3 带 modules），判据不变。
  const formsOfCase = (charId) => backups.units[charId]?.forms?.['2/60/7/3'] ?? null;
  for (const charId of ['char_4195_radian', 'char_4230_mcnist', 'char_416_zumama']) {
    const form = formsOfCase(charId);
    if (!form) {   // 已转成店铺棋子：模组挂在 chess 行上
      const row = Object.values(chess).find((c) => c.charId === charId && c.isGolden && (c.modules || []).length);
      for (const mod of row ? row.modules : []) {
        if (isDiyModule(mod)) continue;
        const text = JSON.stringify([mod.traitOverride ?? null, mod.talentChanges ?? []]);
        assert.match(text, /在(集成战略|【[^】]+】|生息演算)中/, `${charId} ${mod.uniEquipId}: a mode-only text`);
      }
      continue;
    }
    for (const mod of form.modules) {
      if (isDiyModule(mod)) continue;
      const text = JSON.stringify([mod.traitOverride ?? null, mod.talentChanges ?? []]);
      assert.match(text, /在(集成战略|【[^】]+】|生息演算)中/, `${charId} ${mod.uniEquipId}: a mode-only text`);
    }
  }
});

test('diyRecord: the slot\'s identity (tier, price, merge, status), no 特质, derived bonds, the operator\'s body at the slot form; module active on the elite only, stage 1 / 3', () => {
  const cases = [[T5, false, '2/1/4/0', 0], [T5, true, '2/60/7/1', 1], [T6, false, '2/1/4/0', 0], [T6, true, '2/60/7/3', 3]];
  for (const [slotId, elite, key, stage] of cases) {
    for (const mod of [null, 'uniequip_002_siege', 'uniequip_003_siege']) {
      const r = diyRecord(slotId, { charId: SIEGE, skillIndex: 1, uniEquipId: mod }, { elite, data: DATA });
      const slot = chess[elite ? backups.diy.slots[slotId].goldenId : slotId];
      const form = backups.units[SIEGE].forms[key];
      const label = `${slot.chessId} ${mod}`;
      assert.deepEqual([r.chessId, r.baseId, r.isGolden, r.tier, r.price, r.sellPrice, r.upgradeNum, r.chessType, r.isDiy], [slot.chessId, slotId, elite, slot.tier, 4, 1, elite ? 0 : 3, 'DIY', true], label);
      assert.deepEqual([r.charId, r.diyFor, r.name, r.profession, r.rarity], [SIEGE, slotId, '推进之王', 'PIONEER', 6], label);
      assert.deepEqual([r.garrisonIds, r.bonds, r.standInFor], [[], ['victoriaShip'], undefined], `${label}: no 特质, 维多利亚 from 维多利亚 / 格拉斯哥帮`);
      assert.deepEqual(r.status, slot.status, label);
      assert.deepEqual([r.skill.skillId, r.skill.level], ['skchr_siege_2', elite ? 7 : 4], `${label}: S2 at the slot's rank`);
      assert.deepEqual(r.skills.filter((s) => s.isDefault).map((s) => s.index), [1]);
      const m = mod && elite ? form.modules.find((x) => x.uniEquipId === mod) : null;
      assert.deepEqual(r.stats, composeStats(form.stats, m?.attr), `${label}: stats`);
      assert.deepEqual(r.talents, composeTalents(form.talents, m?.talentChanges), `${label}: talents`);
      assert.deepEqual(r.trait, m?.traitOverride ?? form.trait, `${label}: trait`);
      assert.equal(!!r.module?.active, !!m, `${label}: module active`);
      if (m) assert.equal(r.module.level, stage, `${label}: stage ${stage}`);
      if (elite) assert.deepEqual(r.modules.map((x) => [x.uniEquipId, x.level, x.isDefault]), form.modules.map((x) => [x.uniEquipId, stage, x.uniEquipId === mod]), label);
      assert.equal(r.assets.avatar, elite ? `${SIEGE}_2` : SIEGE, `${label}: E2 art on the elite`);
      // chess-shaped: the loadout machinery and the sim read it unchanged
      assert.equal(loadoutRecord(r, resolveLoadout(r, null)), r);
      const def = normalizeChess(r);
      assert.deepEqual([def.id, def.baseId, def.charId, def.diyFor, def.golden, def.tier, def.skill.id], [slot.chessId, slotId, SIEGE, slotId, elite, slot.tier, 'skchr_siege_2'], label);
    }
  }
  // a prototype's derived bond is 协防; 煌 gets 炎 + 维多利亚 (subPower only); the composed record equals composeUnitRecord's
  const sharp = diyRecord(T6, { charId: 'char_609_acguad' }, { elite: true, data: DATA });
  assert.deepEqual([sharp.bonds, sharp.skill.skillId, sharp.module.id, sharp.module.level, sharp.garrisonIds], [['emptyShip'], 'skchr_acguad_3', 'uniequip_002_acguad', 3, []]);
  assert.deepEqual(diyRecord(T5, { charId: 'char_017_huang', skillIndex: 0 }, { data: DATA }).bonds, ['yanShip', 'victoriaShip']);
  const slot = chess.chess_char_5_diy2_b;
  const { diyFor, ...rest } = diyRecordOf(slot, { charId: SIEGE, skillIndex: 2, uniEquipId: 'uniequip_003_siege' }, DATA);
  assert.equal(diyFor, T5B);
  assert.deepEqual(rest, composeUnitRecord(slot, backups.units[SIEGE], unitForm(backups, SIEGE, slot.status), { skillIndex: 2, moduleId: 'uniequip_003_siege', bonds: ['victoriaShip'] }));
  assert.equal(diyRecord(T6, { charId: 'char_601_cguard' }, { data: DATA }), null, 'illegal ⇒ null');
  assert.equal(diyRecordOf(chess.chess_char_5_01_a, { charId: SIEGE, skillIndex: 0 }, DATA), null, 'not a slot record');
});

test('validateDiyPicks: a prototype may fill a tier-5 and a tier-6 slot, an owned operator one slot, the picks of a tier differ; unkitted operators are refused', () => {
  const sharp = { charId: 'char_609_acguad' };
  const ok = validateDiyPicks({ [T5]: sharp, [T5B]: { charId: SIEGE, skillIndex: 2, uniEquipId: 'uniequip_002_siege' }, [T6]: sharp, [T6B]: null }, { data: DATA, kitted: [...KITTED_CHARS, SIEGE] });
  assert.deepEqual(ok, { ok: true, picks: {
    [T5]: { charId: 'char_609_acguad', skillIndex: 2, uniEquipId: 'uniequip_002_acguad' },
    [T5B]: { charId: SIEGE, skillIndex: 2, uniEquipId: 'uniequip_002_siege' },
    [T6]: { charId: 'char_609_acguad', skillIndex: 2, uniEquipId: 'uniequip_002_acguad' },
  } });
  assert.deepEqual(validateDiyPicks({}, { data: DATA }), { ok: true, picks: {} }, 'empty slots are fine');
  const err = (picks, opts = {}) => validateDiyPicks(picks, { data: DATA, ...opts });
  assert.match(err({ [T5]: sharp, [T5B]: sharp }).detail, /fills two tier-5 slots/);
  assert.match(err({ [T5]: { charId: SIEGE, skillIndex: 0 }, [T6]: { charId: SIEGE, skillIndex: 1 } }).detail, /an owned operator fills one slot/);
  assert.match(err({ [T5]: { charId: 'char_017_huang', skillIndex: 0 } }, { kitted: KITTED_CHARS.filter((id) => id !== 'char_017_huang') }).detail, /has no kit yet/);
  assert.match(err({ [T5]: sharp }, { kitted: (id) => id !== 'char_609_acguad' }).detail, /char_609_acguad has no kit yet/);
  assert.deepEqual(err({ [T5]: { charId: 'char_017_huang', skillIndex: 0 } }).ok, true, 'without the registry every legal pick passes');
  assert.match(err({ chess_char_5_01_a: sharp }).detail, /not a 自选 slot/);
  assert.match(err({ [T6]: { charId: 'char_602_cdfend' } }).detail, /not a tier-6/);
  assert.match(err({ [T5]: { charId: 'char_609_acguad', skillIndex: 0 } }).detail, /prototype carries skill 2/);
  assert.deepEqual(err('x'), { error: 'BAD_MSG', detail: 'bad 自选 picks' });
  assert.equal(err([sharp]).error, 'BAD_MSG');
});
