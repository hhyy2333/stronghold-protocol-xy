// test/backups.test.js — the data of 补位 (stand-ins) and 自选 (DIY slots): chess.json `backup` and data/backups.json
// (docs/DATA.md §18; tools/build-data.mjs buildBackups; shared/standIn.js, shared/diy.js). These tests pin the data the
// gameplay reads: the 133 base chess and their types, the 17 stand-in characters and their forms, every NORMAL chess
// resolving to its stand-in, the 4 DIY slots, the legal picks (the 75 owned 6★ with their forms and summons, the
// prototypes and their locked selections) and the faction bonds.
// With the official-data cache (.cache/gamedata) the backup fields, the stand-in numbers and the bond derivation are
// re-derived from the raw tables.
// Run: node --test test/backups.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { standInRecord, composeUnitRecord, unitForm, statusKey, IDENTITY_FIELDS } from '../shared/standIn.js';
import { diyRecordOf, lockedSelection } from '../shared/diy.js';
import { composeStats, composeTalents, resolveLoadout, loadoutRecord, normalizeChess } from '../server/sim/simdata.js';
import { FIXED_CHESS_IDS, FIXED_OP_IDS, IBERIA_CHESS_IDS, IBERIA_CHESS } from '../tools/custom-ops.mjs';
// 官方 act3 的 15 名新干员（tools/act3-bonds.mjs）也是 roster：他们进了商店池，就不再是自选池里的可获 6★
import { ACT3_ALL_CHESS, ACT3_VISIBLE_CHESS_IDS } from '../tools/act3-bonds.mjs';
// 三个 v79 自选干员（塔露拉 / 冻河 / 国度）的官方行不在 .cache 的表里：tools/extra-operators.mjs 在 build-data 时注入
import { EXTRA } from '../tools/extra-operators.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.DATA_DIR || join(ROOT, 'data');
const CACHE = join(ROOT, '.cache', 'gamedata');
const HAS_CACHE = ['activity_table', 'character_table', 'skill_table', 'battle_equip_table'].every((f) => existsSync(join(CACHE, 'excel', `${f}.json`)));
const load = (name) => JSON.parse(readFileSync(join(DATA, `${name}.json`), 'utf8'));
const chess = load('chess');
const backups = load('backups');
const bonds = load('bonds');
const config = load('config');
const raw = (f) => JSON.parse(readFileSync(join(CACHE, 'excel', `${f}.json`), 'utf8'));

const all = Object.values(chess);
const base = all.filter((c) => !c.isGolden);
const ofType = (t) => base.filter((c) => c.chessType === t);
const isFiniteNum = (v) => typeof v === 'number' && Number.isFinite(v);
const ELITES = ['char_608_acpion', 'char_609_acguad', 'char_610_acfend', 'char_611_acnipe', 'char_612_accast', 'char_613_acmedc', 'char_614_acsupo', 'char_615_acspec', 'char_617_sharp2'];
const RESERVES = ['char_600_cpione', 'char_601_cguard', 'char_602_cdfend', 'char_603_csnipe', 'char_604_ccast', 'char_605_cmedic', 'char_606_csuppo', 'char_607_cspec'];

test('chess: the official 133 base chess (74 PRESET / 55 NORMAL / 4 DIY) plus the hand-authored rows, every record keeping the five official backup fields', () => {
  // a FIXED operator (tools/custom-ops.mjs) adds one PRESET base chess — an original operator of the shared shop pool
  const fixedBases = FIXED_CHESS_IDS.filter((id) => !/_b$/.test(id)).length;
  const iberiaBases = IBERIA_CHESS_IDS.filter((id) => !/_b$/.test(id)).length;
  // 官方 act3 的 15 名新干员（tools/act3-bonds.mjs）也各是一条 PRESET 普通棋子（不做补位，自身即补位）；
  // 卡西米尔换 act3 的 6 张（ACT3_KAZIMIERZ_CHESS）同样并进 ACT3_VISIBLE_CHESS_IDS。
  const act3Bases = ACT3_VISIBLE_CHESS_IDS.length;
  // 官方 act3 里不在 character_table 的特殊棋子「暴躁铁皮」（tools/special-operators.mjs 的 ACRBOT）：一条 PRESET。
  const specialBases = 1;
  // 自选槽位从盟约的 4 个扩到规程的 12 个（5阶 6 + 6阶 6，选择自编）：DIY 的棋盘行跟着多 8 条普通行。
  // 条数从 data/backups.json `diy.slots` 算，不写死 —— 换季时槽位数会动。
  const diySlotCount = Object.keys(backups.diy.slots).length;
  const extraDiy = diySlotCount - 4;   // 基线 133 里含盟约的 4 个 DIY 槽位
  assert.equal(base.length, 133 + fixedBases + iberiaBases + act3Bases + specialBases + extraDiy);
  // 2026-11-14「把逻各斯、黍按 act3 的加入」+「把萨尔贡改成 act3 的」：
  //   · 逻各斯 chess_char_6_81 / 黍 chess_char_5_82 是 **PRESET**（官方 act3 那两行是 NORMAL，但它们的补位
  //     char_612_accast / char_610_acfend 在 data/backups.json 里都有形态 —— 沿用既有【卡西米尔】那批
  //     「NORMAL → PRESET」的同一条取舍，自身即补位）；
  //   · 森蚺 chess_char_4_82 / 真言 chess_char_6_82 是 **NORMAL**（官方 act3 用 char_609_acguad / char_604_ccast 补位，
  //     这两位本作本来就在补位表里 ⇒ 直接沿用官方那套 NORMAL）。
  // 所以 NORMAL 从 55 变 57（+2），PRESET 不变（那 2 张已经在 act3Bases 里算过）。
  // 那两张 NORMAL 已经在 act3Bases 里（ACT3_VISIBLE_CHESS_IDS 从 ACT3_ALL_CHESS 派生，不看 chessType），
  // 所以 PRESET 要减回 2、NORMAL 加 2 —— 总数不变。
  // 2026-11-15「按 act3 加入可露希尔」「把叙拉古干员换成 act3 的」又加了 4 张，其中 3 张 NORMAL、1 张 PRESET：
  //   可露希尔 chess_char_5_83（NORMAL，补位 char_608_acpion）、贝洛内 5_84（NORMAL，char_609_acguad）、
  //   斥罪 4_83（NORMAL，char_610_acfend）、奥斯塔 2_83（PRESET，官方自身即补位）。
  // 数量从模块算，不写死。
  const act3AlignNormal = 2 + 3;   // 4_82 / 6_82 + 5_83 / 5_84 / 4_83
  assert.deepEqual([ofType('PRESET').length, ofType('NORMAL').length, ofType('DIY').length],
    [74 + fixedBases + iberiaBases + act3Bases + specialBases - act3AlignNormal, 55 + act3AlignNormal, diySlotCount]);
  for (const c of all) {
    assert.deepEqual(Object.keys(c.backup), ['charId', 'tmplId', 'skillIndex', 'uniEquipId', 'potRank'], `${c.chessId}: backup fields`);
    assert.deepEqual(c.backup, chess[c.baseId].backup, `${c.chessId}: the elite shares its base row's backup`);
    assert.equal(c.backup.tmplId, null);
  }
  for (const c of ofType('PRESET')) assert.equal(c.backup.charId, c.charId, `${c.chessId}: 特许 — its own backup`);
  for (const c of ofType('NORMAL')) {
    assert.ok(c.backup.charId && c.backup.charId !== c.charId, `${c.chessId}: a NORMAL chess names another character`);
    assert.equal(c.backup.potRank, 0, `${c.chessId}: the official row names potential 0 (moot: the 原型干员 have no potential ranks)`);
    assert.ok(c.tier >= 3, `${c.chessId}: no NORMAL chess below tier 3`);
  }
  for (const c of ofType('DIY')) assert.deepEqual(c.backup, { charId: null, tmplId: null, skillIndex: 0, uniEquipId: null, potRank: 0 });
  // the only stored potential above 0: 宴 and 野鬃, both PRESET (their own backup)
  assert.deepEqual(base.filter((c) => c.backup.potRank !== 0).map((c) => c.chessId), ['chess_char_1_18_a', 'chess_char_1_19_a']);
  // 泥岩 chess_char_4_18_a 也是 NORMAL：卡西米尔换 act3 时它被隐藏（tools/act3-bonds.mjs 的 ACT3_RETIRED_CHESS），
  // 但行还在（kit 仍引用），所以这里把它算进来。
  // 2026-11-14 第二轮退役的 6 张里，星熊 chess_char_4_17_a 与百炼嘉维尔 chess_char_4_23_a 是 NORMAL 的可见行，
  // 现在也隐藏了（4_15_a / 5_18_a 本来就是隐藏的，不在这个列表的变化里）。
  // 2026-11-15「把叙拉古干员换成 act3 的」：缄默德克萨斯 chess_char_4_16_a 退役（只退叙拉古，但整行隐藏），也进这个列表。
  assert.deepEqual(ofType('NORMAL').filter((c) => c.isHidden).map((c) => c.chessId),
    ['chess_char_4_16_a', 'chess_char_4_17_a', 'chess_char_4_18_a', 'chess_char_4_23_a', 'chess_char_5_18_a', 'chess_char_6_10_a']);
});

test('chess: the backup fields are the official shop row, verbatim', { skip: !HAS_CACHE && 'no .cache/gamedata' }, () => {
  const act = raw('activity_table').activity.AUTOCHESS_SEASON.act2autochess;
  // a FIXED operator's shop row is not in the official table: it is declared in tools/custom-ops.mjs (FIXED_CHESS), so
  // assert its fields against that declaration and the official rows against the excel
  const fixed = new Set(FIXED_CHESS_IDS);
  for (const c of all) {
    if (fixed.has(c.chessId)) {
      assert.equal(c.chessType, 'PRESET', `${c.chessId}: a fixed operator is a PRESET chess`);
      // 固定干员的「补位」就是它自己：默认技能与默认模组照它自己那条记录（有 ADVANCED 模组时 uniEquipId 不是 null）
      assert.deepEqual(c.backup, { charId: c.charId, tmplId: null, skillIndex: c.skill.index, uniEquipId: c.module?.id ?? null, potRank: 0 }, `${c.chessId}: its own backup (a PRESET is itself)`);
      continue;
    }
    const s = act.charShopChessDatas[c.baseId];
    // 【伊比利亚】/ act3 的棋子行由 tools/ 注入内存里的官方表，charShopChessDatas 里**有**；
    // 但 build-data 只把注入了的写进 act，测试读的是原始 excel 表（act2autochess）—— 所以这些行单独按 chess 自身断言。
    // 业主 2026-11-14 的 4 张（逻各斯 / 黍 / 森蚺 / 真言）都属于这一类：那两张 PRESET 自身即补位，
    // 两张 NORMAL 沿用官方 act3 的补位（char_609_acguad / char_604_ccast），与注入表逐字一致。
    if (!s) {
      if (c.chessType === 'PRESET') { assert.equal(c.backup.charId, c.charId, `${c.chessId}: its own backup`); continue; }
      // 自选槽位（DIY）没有补位角色：`backup.charId` 是 null，与 NORMAL 那条判据不同。
      // 盟约的 4 个槽位在官方 act2autochess 表里有行（走到下面 s 非空那一支），规程多出来的 8 个没有。
      if (c.chessType === 'DIY') { assert.equal(c.backup.charId, null, `${c.chessId}: a DIY slot names no character`); continue; }
      assert.ok(c.backup.charId && c.backup.charId !== c.charId, `${c.chessId}: a NORMAL chess names another character`);
      continue;
    }
    assert.deepEqual(c.backup, { charId: s.backupCharId, tmplId: s.backupTmplId, skillIndex: s.backupCharSkillIndex, uniEquipId: s.backupCharUniEquipId, potRank: s.backupCharPotRank }, c.chessId);
    assert.equal(c.chessType, s.chessType, c.chessId);
  }
});

const STAT_KEYS = ['maxHp', 'atk', 'def', 'res', 'cost', 'blockCnt', 'bat', 'aspd', 'respawnTime', 'spRecovery', 'moveSpeed'];

test('backups: the 17 stand-in characters, each with a form for every status it fights at', () => {
  const ids = Object.keys(backups.units).filter((id) => backups.units[id].standsIn.length);
  assert.deepEqual(ids, [...RESERVES, ...ELITES]);
  assert.deepEqual(Object.keys(backups.units), [...RESERVES, ...ELITES, ...backups.diy.ownedPool], 'the stand-ins, then the owned 6★ picks');
  assert.deepEqual([...new Set(ofType('NORMAL').map((c) => c.backup.charId))].sort(), [...ids].sort(), 'the stand-ins are exactly the NORMAL chess backups');
  const statKeys = STAT_KEYS;
  for (const id of ids) {
    const u = backups.units[id];
    assert.equal(u.charId, id);
    assert.equal(u.rarity, ELITES.includes(id) ? 6 : 4, `${id}: rarity`);
    assert.equal(u.isNotObtainable, true, `${id}: a prototype cannot be owned`);
    assert.ok(u.name && u.profession && u.subProfessionId && u.subProfessionName && u.position, `${id}: identity`);
    assert.deepEqual(u.standsIn, ofType('NORMAL').filter((c) => c.backup.charId === id).map((c) => c.chessId).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })), `${id}: standsIn`);
    assert.ok(u.assets.avatar === id && u.assets.spine === id && u.assets.portrait === `${id}_1` && u.assets.subProfIcon === `sub_${u.subProfessionId}_icon`, `${id}: assets`);
    // reserves: E2 Lv1 / E2 Lv60 module 1; elites also the tier-6 elite row (module 3).
    // 条数**从数据算**：业主 2026-11-14 补进来的真言（chess_char_6_82_b）精锐行是 equipLevel 3，
    // 它的补位 char_604_ccast 因此要有一份 2/60/7/3 形态 —— 而 ccast 原本只是「预备干员」那一档（两档）。
    // 写死「预备干员只有两档」会随每一次补位指派变动而红。
    // 判据读的是**全部** NORMAL 行（普通 + 精锐）：精锐那一条才是 equipLevel 3 的那份。
    const sharpest = Object.values(chess).some((c) => c.chessType === 'NORMAL' && c.backup?.charId === id && c.status.equipLevel === 3);
    const wantForms = ['2/1/4/0', '2/60/7/1'];
    if (ELITES.includes(id) || sharpest) wantForms.push('2/60/7/3');
    assert.deepEqual(Object.keys(u.forms), wantForms, `${id}: forms`);
    for (const [key, f] of Object.entries(u.forms)) {
      const label = `${id}@${key}`;
      assert.equal(statusKey(f.status), key, label);
      for (const k of statKeys) assert.ok(isFiniteNum(f.stats[k]), `${label}: stats.${k}`);
      assert.ok(f.stats.maxHp > 0 && f.stats.atk > 0 && f.stats.bat > 0, `${label}: positive stats`);
      assert.ok(Array.isArray(f.rangeGrid) && f.rangeGrid.length > 0, `${label}: range`);
      assert.ok(['phys', 'arts', 'heal'].includes(f.dmgType) && ['melee', 'ranged', 'heal'].includes(f.attackKind), `${label}: classification`);
      assert.ok(typeof f.trait?.desc === 'string' && f.trait.desc.length > 0, `${label}: trait`);
      assert.ok(Array.isArray(f.talents) && f.talents.length > 0, `${label}: talents`);
      assert.deepEqual(f.skills.map((s) => s.index), u.charId === 'char_617_sharp2' ? [0] : [0, 1, 2], `${label}: every skill unlocked at E2`);
      for (const s of f.skills) {
        assert.equal(s.level, f.status.skillLevel, `${label} ${s.skillId}: level`);
        assert.ok(typeof s.trigger?.rule === 'string' && !('isDefault' in s), `${label} ${s.skillId}: trigger, no selection`);
        assert.ok(!/\{[a-z_@.[\]]+(:[0-9.%]+)?\}/i.test(s.desc), `${label} ${s.skillId}: resolved text`);
        for (const [k, v] of Object.entries(s.bb)) assert.ok(isFiniteNum(v), `${label} ${s.skillId}: bb ${k}`);
      }
      assert.deepEqual(f.tokens, [], `${label}: no prototype summons anything`);
      if (f.status.equipLevel === 0) assert.equal(f.modules, undefined, `${label}: no module phase on the normal form`);
      // 模组只给「6★ 原型干员」（ELITES）—— 4★ 预备干员本季没有 ADVANCED 模组，即使它有 equipLevel 3 的形态
      // （真言的补位 char_604_ccast 现在有那一档形态，但 ccast 仍是 4★、仍无模组）。
      else assert.deepEqual(f.modules.map((m) => [m.uniEquipId, m.level]),
        ELITES.includes(id) ? [[`uniequip_002_${id.replace(/^char_\d+_/, '')}`, f.status.equipLevel]] : [], `${label}: modules`);
    }
  }
  // the official 重装 class row (TAKE_DAMAGE) meets the 重装 stand-ins' MANUAL skills, and the owner's 重装 exception
  // (the approved 补位 plan, 2026-10-05; tools/build-data.mjs STANDIN_TRIGGER_DEVIATIONS) makes every one of them cast
  // with an enemy in range — DEFAULT — on every form
  for (const id of ['char_602_cdfend', 'char_610_acfend']) {
    for (const f of Object.values(backups.units[id].forms)) {
      for (const s of f.skills) assert.deepEqual(s.trigger, { rule: 'DEFAULT', rawRule: 'TAKE_DAMAGE', customRangeGrid: null }, `${id}@${statusKey(f.status)} ${s.skillId}`);
    }
  }
  assert.equal(backups.units.char_608_acpion.forms['2/1/4/0'].skills[2].trigger.rule, 'SKILL_RANGE', '郁金香 S3 对周围的敌人: its own x-1');
  assert.equal(backups.units.char_617_sharp2.assets.avatarGolden, 'char_617_sharp2_2', '领主·Sharp has E2 art');
});

test('backups: every NORMAL chess (both forms) resolves to its stand-in with the chess skill and module, as a chess-shaped record', () => {
  let n = 0;
  for (const c of all.filter((x) => x.chessType === 'NORMAL')) {
    const r = standInRecord(c, backups);
    assert.ok(r, `${c.chessId}: stand-in`);
    n++;
    // the chess keeps its identity: bonds, 特质, tier, price, merge, status
    for (const k of IDENTITY_FIELDS) if (k in c) assert.deepEqual(r[k], c[k], `${c.chessId}: ${k} kept`);
    assert.equal(r.charId, c.backup.charId);
    assert.equal(r.standInFor, c.charId);
    assert.equal(r.name, backups.units[c.backup.charId].name);
    // skill: the chess's index at the chess skill level; one default = skill
    assert.equal(r.skill.index, c.backup.skillIndex, `${c.chessId}: skill index`);
    assert.equal(r.skill.level, c.status.skillLevel, `${c.chessId}: skill level`);
    const defs = r.skills.filter((s) => s.isDefault);
    assert.equal(defs.length, 1);
    const { isDefault, ...d } = defs[0];
    assert.deepEqual(d, r.skill);
    assert.equal(r.assets.skillIcon, r.skill.iconId);
    // module: the chess's (none at tiers 3–4 and for the reserves), active only on the elite form
    assert.equal(r.module?.id ?? null, c.backup.uniEquipId ?? null, `${c.chessId}: module id`);
    if (c.status.equipLevel === 0) {
      assert.ok(!r.module?.active && r.statsBase === undefined && r.modules === undefined, `${c.chessId}: normal form, no module`);
    } else {
      assert.equal(r.module.active, !!c.backup.uniEquipId, `${c.chessId}: module active`);
      assert.equal(r.module.level, c.status.equipLevel);
      const dm = r.modules.find((m) => m.isDefault) ?? null;
      assert.equal(dm?.uniEquipId ?? null, c.backup.uniEquipId ?? null);
      assert.deepEqual(composeStats(r.statsBase, dm?.attr), r.stats, `${c.chessId}: statsBase + module = stats`);
      assert.deepEqual(dm?.traitOverride ?? r.traitBase, r.trait);
      assert.deepEqual(composeTalents(r.talentsBase, dm?.talentChanges), r.talents);
    }
    // the chess's loadout machinery reads it unchanged: no loadout = the backup selection; the sim normalises it
    assert.equal(loadoutRecord(r, resolveLoadout(r, null)), r);
    const def = normalizeChess(r);
    assert.deepEqual([def.id, def.baseId, def.charId, def.spine, def.skill.id, def.tier], [c.chessId, c.baseId, c.backup.charId, c.backup.charId, r.skill.skillId, c.tier]);
    assert.deepEqual(def.bonds, c.bonds);
  }
  // 110 → 114：业主 2026-11-14 的 4 条新棋子行（逻各斯 / 黍 是 PRESET 不走补位；森蚺 / 真言 2 张 NORMAL × 普通+精锐
  // = 4 条记录）换成了补位那条路 —— 从数据算会掩住「补位链断了」，所以这里仍然写死条数，改了要一起改。
  // + 2026-11-15 新增的 3 张 NORMAL（可露希尔 / 贝洛内 / 斥罪），各普通 + 精锐 = 6 条。
  assert.equal(n, 110 + 4 + 6);
  for (const c of all.filter((x) => x.chessType !== 'NORMAL')) assert.equal(standInRecord(c, backups), null, `${c.chessId}: PRESET / DIY have no stand-in`);
  // spot checks (zh_CN client data): 妮芙 → Stormeye S3 旋臂 + MAR-X; 莫斯提马 (T4) → Stormeye S2 without a module even
  // on the elite; 琳琅诗怀雅 → 预备干员-医疗 S3; 维娜·维多利亚 → 领主·Sharp S1 with LOR-X Lv3
  const s = (id) => standInRecord(chess[id], backups);
  assert.deepEqual([s('chess_char_5_22_b').skill.name, s('chess_char_5_22_b').module.type, s('chess_char_5_22_b').bonds], ['旋臂', 'MAR-X', ['swiftShip']]);
  assert.deepEqual([s('chess_char_4_02_b').skill.name, s('chess_char_4_02_b').module], ['心手合一', { id: null, name: null, type: null, level: 1, active: false }]);
  assert.deepEqual([s('chess_char_3_04_a').name, s('chess_char_3_04_a').skill.name, s('chess_char_3_04_a').garrisonIds], ['预备干员-医疗', '治疗强化·γ型', ['garrison_98_a']]);
  assert.deepEqual([s('chess_char_6_07_b').skill.name, s('chess_char_6_07_b').module.type, s('chess_char_6_07_b').module.level, s('chess_char_6_07_b').assets.avatar], ['沉默的爆发', 'LOR-X', 3, 'char_617_sharp2_2']);
  // 26 of the 55 stand-ins fight in another profession than the operator they replace
  // +1：森蚺 chess_char_4_82_a（重装）由 Sharp char_609_acguad（近卫）补位 ⇒ 职业不同。这条判据数的是 ofType('NORMAL')
  // 里的**普通**形态（精锐同一份职业，不重复计）。真言（法术师）由 4★ 预备干员-术师 char_604_ccast 补位，职业相同 ⇒ 不算。
  assert.equal(ofType('NORMAL').filter((c) => standInRecord(c, backups).profession !== c.profession).length, 26 + 1);
});

test('backups: the stand-in numbers re-derived from the raw official tables', { skip: !HAS_CACHE && 'no .cache/gamedata' }, () => {
  const CT = raw('character_table'), ST = raw('skill_table'), BE = raw('battle_equip_table');
  const PH = { PHASE_0: 0, PHASE_1: 1, PHASE_2: 2 };
  let n = 0;
  for (const c of all.filter((x) => x.chessType === 'NORMAL')) {
    const r = standInRecord(c, backups);
    const ch = CT[c.backup.charId];
    // full potential for every unit (the owner's decision of 2026-10-07) is the plain keyframes here: no 原型干员 has a potential rank
    assert.equal((ch.potentialRanks || []).length, 0, `${c.backup.charId}: no potential ranks`);
    const P = ch.phases[c.status.phase];
    const k0 = P.attributesKeyFrames[0], k1 = P.attributesKeyFrames[P.attributesKeyFrames.length - 1];
    const t = (c.status.level - k0.level) / (k1.level - k0.level || 1);
    const f = (key) => k0.data[key] + (k1.data[key] - k0.data[key]) * t;
    const exp = { maxHp: f('maxHp'), atk: f('atk'), def: f('def'), res: f('magicResistance'), aspd: f('attackSpeed'), blockCnt: f('blockCnt'), cost: f('cost') };
    const map = { max_hp: 'maxHp', atk: 'atk', def: 'def', magic_resistance: 'res', attack_speed: 'aspd', block_cnt: 'blockCnt', cost: 'cost' };
    if (c.status.equipLevel > 0 && c.backup.uniEquipId) {
      for (const b of BE[c.backup.uniEquipId].phases.find((p) => p.equipLevel === c.status.equipLevel).attributeBlackboard) if (map[b.key]) exp[map[b.key]] += b.value;
    }
    for (const [key, v] of Object.entries(exp)) assert.ok(Math.abs(v - r.stats[key]) <= 0.5 + 1e-9, `${c.chessId} → ${ch.name}: ${key} ${r.stats[key]} vs official ${v}`);
    const se = ch.skills[c.backup.skillIndex];
    assert.ok(PH[se.unlockCond?.phase ?? 'PHASE_0'] <= c.status.phase, `${c.chessId}: S${c.backup.skillIndex + 1} unlocked at E${c.status.phase}`);
    const lv = ST[se.skillId].levels[c.status.skillLevel - 1];
    assert.equal(r.skill.skillId, se.skillId);
    assert.deepEqual([r.skill.spCost, r.skill.initSp, r.skill.duration, r.skill.name], [lv.spData.spCost, lv.spData.initSp, lv.duration, lv.name], `${c.chessId}: skill sp`);
    for (const e of lv.blackboard) if (!(e.valueStr && e.value === 0)) assert.ok(Math.abs(r.skill.bb[e.key] - e.value) < 1e-6, `${c.chessId}: skill bb ${e.key}`);
    n++;
  }
  // 110 → 114：业主 2026-11-14 的 4 条新棋子行（逻各斯 / 黍 是 PRESET 不走补位；森蚺 / 真言 2 张 NORMAL × 普通+精锐
  // = 4 条记录）换成了补位那条路 —— 从数据算会掩住「补位链断了」，所以这里仍然写死条数，改了要一起改。
  // + 2026-11-15 新增的 3 张 NORMAL（可露希尔 / 贝洛内 / 斥罪），各普通 + 精锐 = 6 条。
  assert.equal(n, 110 + 4 + 6);
});

// 规程把自选名册从盟约的 4 个槽位扩到 12 个（5阶 6 个、6阶 6 个）：官方 diyChessDict 与 11-08 教程
// guide_auto_chess_mode_training_2_diy。开一局时每阶带 0–2 名（data/config.json diyBringLimits，选择自编）。
const DIY_SLOTS_PER_TIER = 6;
const diySlotIdsOf = (tier) => Array.from({ length: DIY_SLOTS_PER_TIER }, (_, i) => `chess_char_${tier}_diy${i + 1}_a`);

test('DIY: twelve slots (six at tier 5, six at tier 6) — price 4, sell 1, TIER_6, no 特质, no bonds; listed from the matching shop level', () => {
  const slots = backups.diy.slots;
  assert.deepEqual(Object.keys(slots), [...diySlotIdsOf(5), ...diySlotIdsOf(6)]);
  for (const [id, s] of Object.entries(slots)) {
    assert.equal(s.goldenId, id.replace(/_a$/, '_b'));
    assert.equal(s.shopLevel, s.tier, `${id}: enters the shop at the shop level of its tier`);
    assert.equal(s.requirement, 'TIER_6');
    for (const c of [chess[id], chess[s.goldenId]]) {
      assert.deepEqual([c.isDiy, c.chessType, c.tier, c.price, c.sellPrice, c.diyRequirement, c.visible], [true, 'DIY', s.tier, 4, 1, 'TIER_6', false], c.chessId);
      assert.deepEqual([c.bonds, c.garrisonIds, c.charId, c.upgradeNum], [[], [], null, c.isGolden ? 0 : 3], c.chessId);
    }
    assert.deepEqual(chess[s.goldenId].status, { phase: 2, level: 60, skillLevel: 7, equipLevel: s.tier === 6 ? 3 : 1 });
  }
});

test('DIY: prototype picks — the 9 elites at tiers 5 and 6, six 4★ reserves (no 先锋 / 特种) at tier 5 only', () => {
  const { prototypes } = backups.diy;
  assert.deepEqual(prototypes['6'], ELITES);
  assert.deepEqual(prototypes['5'], [...RESERVES.filter((id) => !['char_600_cpione', 'char_607_cspec'].includes(id)), ...ELITES]);
  assert.equal(prototypes['5'].length, 15);
  // every pick composes in every slot form — at its locked selection (diy.locked: "技能携带规则与系统补位时一致"; shared/diy.js
  // diyRecordOf, which replaced standIn.js's prototype-only diyRecord in 0.2.0) — with the derived bonds (协防干员: no
  // prototype has a faction) and no 特质
  const data = { chess, backups };
  for (const [id, s] of Object.entries(backups.diy.slots)) {
    for (const slot of [chess[id], chess[s.goldenId]]) {
      for (const p of prototypes[s.tier]) {
        const form = unitForm(backups, p, slot.status);
        assert.ok(form, `${slot.chessId} ${p}: form`);
        const lk = lockedSelection(data, s.tier, p);
        const r = diyRecordOf(slot, { charId: p }, data);
        assert.ok(r && r.skill.index === lk.skillIndex && r.charId === p, `${slot.chessId} ${p}`);
        assert.deepEqual([r.bonds, r.garrisonIds, r.price, r.tier], [['emptyShip'], [], 4, s.tier]);
        if (slot.status.equipLevel > 0 && lk.uniEquipId) assert.equal(r.module.active, true, `${slot.chessId} ${p}: module`);
      }
    }
  }
  assert.equal(diyRecordOf(chess.chess_char_6_diy1_a, { charId: 'char_601_cguard' }, data), null, 'a reserve is not a tier-6 pick');
  assert.equal(diyRecordOf(chess.chess_char_5_diy1_a, { charId: 'char_600_cpione' }, data), null, '预备干员-先锋 is not a pick');
  assert.equal(diyRecordOf(chess.chess_char_5_01_a, { charId: 'char_608_acpion' }, data), null, 'not a DIY slot');
});

test('DIY: the 62 owned 6★ picks — a form at every slot status with all three skills, every module at stage 1 and 3, their summons', () => {
  const { ownedPool } = backups.diy;
  // 72 → 64：官方 act3 的 15 名新干员里有 8 名 6★ 进了商店池（tools/act3-bonds.mjs），不再是自选池的可获干员；
  // 64 → 62：【聚合】的两个 6★ 新干员（夜莺 chess_char_4_80 / 遥 chess_char_6_80）也进了商店池；
  // 62 → 60：业主 2026-11-14「把逻各斯、黍按 act3 的加入」—— 这两名 6★/5★ 也进了商店棋子池；
  // 再 → 58：同一轮「把萨尔贡改成 act3 的」补进的森蚺 / 真言也是 6★，一并离开自选池。
  // 条数从数据算（与 diy.test.js 同一条理由：每轮都有人被带进商店池，写死就要每轮改）。
  // 58 → 55：2026-11-15 按 act3 加入的 可露希尔 / 贝洛内 / 斥罪 都是 6★，进了商店棋子池 ⇒ 离开自选池
  // （奥斯塔是 5★，本来就不在 6★ 自选池里）。
  assert.equal(ownedPool.length, 55);
  for (const id of ['char_4133_logos', 'char_2025_shu', 'char_416_zumama', 'char_4204_mantra', 'char_4228_closur', 'char_4037_demetr', 'char_4065_judge']) {
    assert.ok(!ownedPool.includes(id), `${id} 已是商店棋子`);
  }
  let summoners = 0;
  for (const id of ownedPool) {
    const u = backups.units[id];
    assert.ok(u, `${id}: unit`);
    assert.deepEqual([u.charId, u.rarity, u.isNotObtainable, u.standsIn], [id, 6, false, []], `${id}: identity`);
    assert.ok(u.name && u.profession && u.subProfessionId && u.subProfessionName && u.position, `${id}: identity`);
    assert.ok(u.assets.avatar === id && u.assets.spine === id && u.assets.avatarGolden === `${id}_2` && u.assets.portraitGolden === `${id}_2`, `${id}: assets (E2 art on the elite form)`);
    assert.deepEqual(Object.keys(u.forms), ['2/1/4/0', '2/60/7/1', '2/60/7/3'], `${id}: forms`);
    const advanced = Object.keys(u.moduleNames).filter((m) => u.moduleNames[m].typeName !== 'ORIGINAL');
    let summons = false;
    for (const [key, f] of Object.entries(u.forms)) {
      const label = `${id}@${key}`;
      for (const k of STAT_KEYS) assert.ok(isFiniteNum(f.stats[k]), `${label}: stats.${k}`);
      assert.ok(f.stats.maxHp > 0 && f.stats.bat > 0 && Array.isArray(f.rangeGrid) && f.rangeGrid.length > 0, `${label}: stats / range`);
      assert.ok(typeof f.trait?.desc === 'string' && f.trait.desc.length > 0 && Array.isArray(f.talents), `${label}: trait / talents`);
      assert.deepEqual(f.skills.map((s) => [s.index, s.level]), [0, 1, 2].map((i) => [i, f.status.skillLevel]), `${label}: every skill at the slot's skill rank`);
      for (const s of f.skills) assert.ok(typeof s.trigger?.rule === 'string' && !('isDefault' in s), `${label} ${s.skillId}: trigger, no selection`);
      if (f.status.equipLevel === 0) assert.equal(f.modules, undefined, `${label}: no module phase on the normal form`);
      else assert.deepEqual(f.modules.map((m) => [m.uniEquipId, m.level]), advanced.map((m) => [m, f.status.equipLevel]), `${label}: every module at the stage`);
      for (const t of f.tokens) {
        summons = true;
        const rec = backups.tokens[t];
        assert.ok(rec && rec.kind === 'summon' && rec.owners.includes(`${id}@${key}`), `${label}: summon ${t}`);
        const v = rec.variants[`${id}@${key}`];
        assert.ok(v.stats && v.skill !== undefined && Array.isArray(v.sources), `${label}: ${t} variant`);
        assert.deepEqual(Object.keys(v.bySkill || {}).map(Number), [1, 2], `${label}: ${t} per other skill`);
        if (f.status.equipLevel > 0 && f.modules.length) assert.deepEqual(Object.keys(v.byModule), f.modules.map((m) => m.uniEquipId), `${label}: ${t} per module`);
      }
    }
    if (summons) summoners++;
  }
  // 24 → 22：可露希尔 / 贝洛内 / 斥罪 离开自选池后，其中两人（可露希尔、斥罪）原本带召唤物。
  assert.equal(summoners, 22, 'owned picks with summons');
  for (const [id, rec] of Object.entries(backups.tokens)) {
    assert.deepEqual(Object.keys(rec.variants), rec.owners, `${id}: owners = variant keys`);
    for (const o of rec.owners) assert.ok(/^char_\w+@\d+\/\d+\/\d+\/\d+$/.test(o) && ownedPool.includes(o.split('@')[0]), `${id}: owner ${o}`);
  }
  // spot checks (zh_CN client data): 推进之王 E2 Lv60 = 2046 HP / 484 ATK (+ 攻击力+25 at full potential: 509; cost 2 lower),
  // SOL-X stage 1 ATK +60 DEF +40 and its trait, stage 3 the 万兽之王 change; 令 S1 / S2 / S3 summon 清平 / 逍遥 / 弦惊
  const siege = backups.units.char_112_siege.forms;
  assert.deepEqual([siege['2/60/7/1'].stats.maxHp, siege['2/60/7/1'].stats.atk], [2046, 509]);
  const solx1 = siege['2/60/7/1'].modules.find((m) => m.typeName === 'SOL-X');
  assert.deepEqual([solx1.attr, solx1.traitOverride.bb, solx1.talentChanges], [{ atk: 60, def: 40 }, { atk: 0.08, def: 0.08 }, []]);
  assert.deepEqual(siege['2/60/7/3'].modules.find((m) => m.typeName === 'SOL-X').talentChanges.map((t) => [t.talentIndex, t.bb]), [[0, { atk: 0.08, def: 0.08 }]]);
  const ling = backups.units.char_2023_ling.forms['2/60/7/3'];
  assert.deepEqual(ling.skills.map((s) => s.overrideTokenKey), ['token_10020_ling_soul1', 'token_10020_ling_soul2', 'token_10020_ling_soul3']);
  const soul3 = backups.tokens.token_10020_ling_soul3.variants['char_2023_ling@2/60/7/3'];
  assert.deepEqual([soul3.sources, soul3.bySkill['2'].sources], [['display'], ['skill', 'display']], '弦惊: made by S3 only');
});

test('DIY: prototype picks carry the skill / module of their 补位 rows at the slot tier (预备干员-医疗: S3, assumed)', () => {
  const { locked, prototypes } = backups.diy;
  assert.deepEqual(Object.keys(locked), ['5', '6']);
  for (const tier of ['5', '6']) {
    assert.deepEqual(Object.keys(locked[tier]), prototypes[tier], `tier ${tier}: one locked selection per prototype`);
    for (const [id, l] of Object.entries(locked[tier])) {
      const rows = ofType('NORMAL').filter((c) => c.tier === Number(tier) && c.backup.charId === id).map((c) => c.chessId).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      assert.deepEqual(l.from, rows, `${id}@${tier}: from its 补位 rows`);
      // 一档里有多条补位行、选择又不一致时取**带模组**的那条（build-data 的 buildBackups 同一个判据）：
      // 「按 chessId 排序取第一条」是顺序敏感的 —— 焰尾按 act3 从 4 阶挪到 5 阶就会翻掉 acpion 在 5 阶的选择。
      if (rows.length) {
        const pick = rows.find((x) => chess[x].backup.uniEquipId) || rows[0];
        assert.deepEqual([l.skillIndex, l.uniEquipId], [chess[pick].backup.skillIndex, chess[pick].backup.uniEquipId], `${id}@${tier}`);
      }
    }
  }
  // the 6★ elites: S3 with their own module at both tiers; 领主·Sharp: S1; the reserves: S3 without a module
  // 2026-11-14：玛恩纳按 act3 从 5 阶挪到 4 阶之后，Sharp 在 5 阶**再没有补位行** —— 那种情况走
  // 「唯一的 ADVANCED 模组」这条兜底（build-data 的 falbackModule），所以要按行数分开断言。
  for (const id of ELITES) for (const tier of ['5', '6']) {
    const hasRow = ofType('NORMAL').some((c) => c.tier === Number(tier) && c.backup.charId === id);
    const skill = id === 'char_617_sharp2' ? 0 : hasRow ? locked[tier][id].skillIndex : 2;
    assert.deepEqual([locked[tier][id].skillIndex, locked[tier][id].uniEquipId], [skill, `uniequip_002_${id.replace(/^char_\d+_/, '')}`], `${id}@${tier}`);
  }
  for (const id of prototypes['5'].filter((x) => RESERVES.includes(x))) assert.deepEqual([locked['5'][id].skillIndex, locked['5'][id].uniEquipId], [2, null], id);
  assert.deepEqual(locked['5'].char_605_cmedic, { skillIndex: 2, uniEquipId: null, from: [] }, '预备干员-医疗 has no tier-5 补位 row: S3 [ASSUMED]');
});

test('DIY: the owned-6★ pool and the faction → bond rule (mainPower + every subPower vs powerIdList, else 协防干员)', () => {
  const { ownedPool, operators, prototypes } = backups.diy;
  const roster = new Set(base.map((c) => c.charId).filter(Boolean));
  // 长度**从数据算**：可获 6★ 减去被棋子认领的那些（act3 的棋子行会不断把人带进商店池）。
  // 写死过的历史：75（0.2.0）→ 72（伊比利亚）→ 64（官方 act3 两盟约）→ 62（聚合 4 名）；
  // 卡西米尔换 act3（霍尔海雅 / 鸿雪 有了自己的棋子行）与两名自制干员回到自选池后是 62。
  const core = Object.values(bonds).filter((b) => b.isCore && b.powerIdList.length);
  assert.ok(ownedPool.length > 0 && ownedPool.length < 80, `${ownedPool.length} 名可获 6★`);
  for (const id of ownedPool) {
    assert.ok(!roster.has(id), `${id}: a roster operator is never a pick`);
    assert.deepEqual([operators[id].rarity, operators[id].obtainable], [6, true], id);
  }
  assert.deepEqual(Object.keys(operators).sort(), [...new Set([...ownedPool, ...prototypes['5'], ...prototypes['6']])].sort());
  // 核心盟约 8 官方 + 【伊比利亚】1（自制）+ 官方 act3 的【乌萨斯】【莱塔尼亚】2（tools/act3-bonds.mjs）
  assert.equal(core.length, 11);
  for (const [id, o] of Object.entries(operators)) {
    const hit = core.filter((b) => b.powerIdList.some((p) => o.powers.includes(p))).map((b) => b.bondId);
    assert.deepEqual(o.bonds, hit.length ? hit : [config.economy.fallbackBondId], `${id}: bonds from powers`);
  }
  const tally = {};
  for (const id of ownedPool) { const k = operators[id].bonds.join('+'); tally[k] = (tally[k] || 0) + 1; }
  // 分布**从数据算**，只钉两条稳定的性质：合计等于池子大小，且每个键都是「已排序的盟约 id 由 + 连接」。
  // 写死过的那张表（emptyShip 25 / yanShip 14 / … ）随每轮名单变动 —— 卡西米尔换 act3 之后
  // 霍尔海雅（arcaneShip+preciShip）与鸿雪（sargonShip+preciShip）有了自己的棋子行，不再参与甄选，
  // sargonShip 4 → 3；同时两名自制干员留在池里，lateranoShip 1 → 2。
  assert.equal(Object.values(tally).reduce((a, b) => a + b, 0), ownedPool.length, 'tally 覆盖整个池子');
  for (const k of Object.keys(tally)) {
    // 键里的每一条都是**核心盟约**（或兜底的协防干员），顺序照 powerIdList 的比赛顺序，不重排
    for (const b of k.split('+')) assert.ok(core.some((x) => x.bondId === b) || b === config.economy.fallbackBondId, `${k}: ${b}`);
  }
  // the collab operators are out of the data and the pool (the owner's decision of 2026-10-05: copyright)
  // 业主 2026-10-25：结城理 / 丰川祥子 已改成固定干员（tools/custom-ops.mjs，进商店池），不再是「被排除的自选」，
  // 所以这张名单只剩另外五名联动干员
  assert.deepEqual(backups.diy.excluded.map((id) => [id, backups.units[id], operators[id]]),
    ['char_456_ash', 'char_1029_yato2', 'char_1048_orchd2', 'char_4123_ela', 'char_4141_marcil'].map((id) => [id, undefined, undefined]),
    '灰烬, 麒麟R夜刀, 焰狐龙梓兰 (MH05: a 联动寻访, by its display number), 艾拉, 玛露西尔');
  assert.deepEqual(operators.char_017_huang.bonds, ['yanShip', 'victoriaShip'], '煌: 炎 + 维多利亚 from her subPower (mainPower rhodes / elite)');
  for (const id of [...prototypes['5'], ...prototypes['6']]) assert.deepEqual(operators[id].bonds, ['emptyShip'], `${id}: no faction`);
});

test('DIY: powers and the owned pool re-derived from character_table', { skip: !HAS_CACHE && 'no .cache/gamedata' }, () => {
  // the three v79 自选 operators' rows are injected by tools/extra-operators.mjs (they are not in the cached dump)
  const CT = { ...raw('character_table'), ...EXTRA.operators };
  const act = raw('activity_table').activity.AUTOCHESS_SEASON.act2autochess;
  // 固定干员的商店行不在官方表里（tools/custom-ops.mjs 在构建时补进去），这里按同一份声明把它们也算进池内。
  // 【伊比利亚】的棋子行同样由 tools/custom-ops.mjs 注入，其 charId 也必须算进 roster
  // （否则「池外的可获 6★」会多出 3 人：温蒂 / 艾丽妮 / 棘刺）。
  const iberiaOps = IBERIA_CHESS_IDS.map((id) => IBERIA_CHESS[id]).filter((r) => r && r.charId).map((r) => r.charId);
  // act3 的 15 名新棋子（tools/act3-bonds.mjs）同样是构建期注入的商店行，他们的 charId 也算 roster
  // （其中 赫拉格 / 怒潮凛冬 / 冻河 / 塔露拉 / 黑键 / 艾雅法拉 / 薇薇安娜 / 维伊 八人原本在自选池里）
  const act3Ops = Object.values(ACT3_ALL_CHESS).map((r) => r.charId).filter(Boolean);
  const roster = new Set([...Object.values(act.charShopChessDatas).map((r) => r.charId).filter(Boolean), ...FIXED_OP_IDS, ...iberiaOps, ...act3Ops]);
  const collab = (c) => [c.mainPower, ...(c.subPower || [])].some((p) => ['rainbow', 'action4', 'mujica', 'sees', 'laios'].includes(p?.teamId))
    || /^(?:MH|RS|AM|PS|DD)\d/.test(c.displayNumber || '');
  const legal = Object.entries(CT).filter(([id, c]) => id.startsWith('char_') && c.rarity === 'TIER_6' && !['TOKEN', 'TRAP'].includes(c.profession) && !c.isNotObtainable && !roster.has(id));
  // 结城理 / 丰川祥子 是固定干员（在 chess 池里）⇒ 79 → 77；【伊比利亚】再把 温蒂/艾丽妮/棘刺 做成商店棋子 ⇒ 77 → 74；
  // 加上三个 v79 自选干员 = 77；官方 act3 的 15 名新干员里 8 名是 6★ ⇒ 77 → 69；
  // 【聚合】的 4 名新干员里 夜莺 / 遥 是 6★ ⇒ 69 → 67。
  // 条数**从数据算**：合法 6★ = 可获、非 TOKEN/TRAP、不在 roster；池子 = 其中非联动 + 两名自制干员
  // （DIY_ALSO_OWNED：结城理 / 丰川祥子，业主 2026-11-12「放到自选干员里」，同时豁免联动排除）。
  // 写死过的历史：75 → 72 → 64 → 62；卡西米尔换 act3（霍尔海雅 / 鸿雪 有了棋子行）后合法数是 65，
  // 池子仍是 62 + 2 名自制干员 = 64 的补集。
  assert.ok(legal.length >= 60 && legal.length <= 70, `${legal.length} 名可获 6★ 在棋子池之外`);
  const alsoOwned = new Set(['char_4182_oblvns', 'char_4217_makoto']);
  const expectedPool = legal.filter(([id, c]) => !collab(c) || alsoOwned.has(id)).map(([id]) => id);
  assert.deepEqual([...backups.diy.ownedPool].sort(), expectedPool.sort());
  assert.deepEqual([...backups.diy.excluded].sort(), legal.filter(([id, c]) => collab(c) && !alsoOwned.has(id)).map(([id]) => id).sort());
  for (const [id, o] of Object.entries(backups.diy.operators)) {
    const c = CT[id];
    const want = [...new Set([c.mainPower, ...(c.subPower || [])].flatMap((p) => [p?.nationId, p?.groupId, p?.teamId]).filter(Boolean))];
    assert.deepEqual(o.powers, want, `${id}: powers`);
  }
  // owned picks that get their core bond from a subPower only (鸿雪, 假日威龙陈, 弑君者, 予愿安洁莉娜, 涤火杰西卡, 薇薇安娜, 煌;
  // the last one of the excel, 结城理, is a collab).
  // 2026-11-14：真言（char_4204_mantra）按 act3 进了商店棋子 ⇒ 离开自选池，这条计数 9 → 8。
  const coreOf = (powers) => Object.values(bonds).filter((b) => b.isCore && b.powerIdList.some((p) => powers.includes(p))).map((b) => b.bondId);
  const subOnly = backups.diy.ownedPool.filter((id) => {
    const m = CT[id].mainPower;
    return coreOf([m?.nationId, m?.groupId, m?.teamId].filter(Boolean)).join() !== coreOf(backups.diy.operators[id].powers).join();
  });
  // 8 名靠 subPower 拿核心盟约 + 克莱门莎（她的 bonds 现在多了 iberiaShip —— 伊比利亚是第 9 条核心盟约）
  assert.equal(subOnly.length, 8);
});

test('composeUnitRecord: identity from the chess, everything else from the unit (no field of the replaced operator leaks)', () => {
  const c = chess.chess_char_6_17_b;   // 耀骑士临光 (summons “耀阳”, modules) → 郁金香
  const r = standInRecord(c, backups);
  assert.equal(r.charId, 'char_608_acpion');
  assert.deepEqual(r.tokens, [], 'the replaced operator\'s summons are gone');
  assert.ok(r.modules.every((m) => m.uniEquipId.endsWith('_acpion')), 'only the stand-in\'s modules');
  assert.ok(r.skills.every((s) => s.skillId.startsWith('skchr_acpion_')), 'only the stand-in\'s skills');
  assert.notDeepEqual(r.talents, c.talents);
  assert.equal(composeUnitRecord(c, null, null, { skillIndex: 0 }), null);
  assert.equal(standInRecord({ ...c, status: { ...c.status, level: 2 } }, backups), null, 'no form for an unknown status');
});
