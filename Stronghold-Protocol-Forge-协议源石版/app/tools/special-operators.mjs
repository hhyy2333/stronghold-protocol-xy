// tools/special-operators.mjs — 官方 act3 里那些**不在 character_table** 的特殊棋子干员。
//
// 为什么单独一份：官方 act3 的 chess 表里有两个 charId 在 character_table 里根本没有记录 ——
// 它们不是「干员」，是**为某一关 / 某一策略专门做的特殊单位**：
//   · char_618_acrbot 「暴躁铁皮」 —— 森蚺的「暴躁铁皮」策略第 1 回合发的那名干员，
//     唯一特征是 **equipSlotNum: 4**（可以装备 4 件装备，普通干员只有 2 件）。
//     ⚠ 它的官方 chessId 是 chess_char_5_22_a —— 而本树（act2 号段）的那个 id 是**妮芙**。
//     这是一个**号段冲突**：照抄 act3 的 id 会把「发暴躁铁皮」变成「发妮芙」（2026-11-12 业主实测报的问题）。
//     所以本树给它新开号段 chess_char_5_80_a/_b（5 阶，接在【伊比利亚】的 5_61 与 act3 的 5_72 之后）。
//
// 数据全部逐字取自官方解包（data/autochess/operators.json 的 characterDefinition / states / skills /
// uniequipDefinition），一个数值都不改。落地方案与 tools/custom-ops.mjs 同一条通道：由 applyCustomOps 调用，
// 把行合并进**内存里的**官方表，再交给 build-data 正常生成 —— data/*.json 一律不手改。

import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 解包目录（与本仓库同级的那份「卫戍协议规程_完整解包」）。找不到时本模块整体不生效。
 *  用 import.meta.url 定位而**不是** cwd：build-data 可能从仓库根或任意目录被调起。 */
const HERE = dirname(fileURLToPath(import.meta.url));            // <app>/tools
const RESEARCH = join(HERE, '..', '..', '..', '卫戍协议规程_完整解包', '卫戍协议规程_本机客户端', 'data', 'autochess', 'operators.json');

/**
 * 本树给「暴躁铁皮」开的新 id（避开 act2 号段里已被妮芙占用的 chess_char_5_22_a）。
 * identifier 接在 act3 已用到的最大值之后：act3 用 316/317，这里取 320/321。
 */
export const ACRBOT = Object.freeze({
  charId: 'char_618_acrbot',
  name: '“暴躁铁皮”',
  chessA: 'chess_char_5_80_a',
  chessB: 'chess_char_5_80_b',
  identifierA: 320,
  identifierB: 321,
});

/** 官方 garrison 表里的一条（驻守 = 作战能力加成）。 */
function v3Garrisons(id) {
  if (!existsSync(RESEARCH)) return null;
  try {
    const v3 = JSON.parse(readFileSync(join(dirname(RESEARCH), 'season_V3_1.json'), 'utf8'));
    return v3.garrisonDataDict?.[id] ?? null;
  } catch { return null; }
}

/** 这颗棋子的全部官方数据（从解包读；缺失时返回 null，整块注入跳过）。 */
function loadAcrbot() {
  if (!existsSync(RESEARCH)) return null;
  let ops;
  try { ops = JSON.parse(readFileSync(RESEARCH, 'utf8')); } catch { return null; }
  const hit = Array.isArray(ops) ? ops.find((o) => o && o.charId === ACRBOT.charId) : null;
  return hit || null;
}

/**
 * 把「暴躁铁皮」的两行棋子（普通 / 精锐）合并进官方表。
 *
 * 与【伊比利亚】/【乌萨斯】同一条通道，五处一起写：charChessDataDict（棋子本体）· charShopChessDatas（商店行）·
 * chessNormalIdLookupDict（普通 → 自己）· character_table（身体属性 / 技能 / 图）· uniequip_table（证章模组）。
 * 少任何一处，build-data 都能跑过去，但游戏里表现为「拿到了却什么都不对」。
 *
 * @param {object} ctx applyCustomOps 的上下文（{ act, charTable, uniequip, ... }）
 * @returns {string[]} 新增的行 id
 */
export function applySpecialOperators(ctx) {
  const added = [];
  const hit = loadAcrbot();
  if (!hit) return added;
  const act = ctx && ctx.act;
  const chars = ctx && ctx.charTable;
  if (!act || !chars) throw new Error('applySpecialOperators: needs { act, charTable }');

  const cd = hit.characterDefinition || {};
  const states = Array.isArray(hit.states) ? hit.states : [];
  const normal = states.find((s) => s && s.chessId === 'chess_char_5_22_a') || null;
  const elite = states.find((s) => s && s.chessId === 'chess_char_5_22_b') || null;
  if (!normal || !elite) return added;

  // ---- 1. 身体：character_table 里没有这名干员，用 characterDefinition 造一条（字段名按 charTable 的形状）
  if (!chars[ACRBOT.charId]) {
    const phases = (cd.phases || []).map((ph) => ({
      characterPrefabKey: ph.characterPrefabKey,
      rangeId: ph.rangeId,
      maxLevel: ph.maxLevel,
      attributesKeyFrames: (ph.attributesKeyFrames || []).map((f) => ({ level: f.level, data: { ...f.data } })),
      evolveCost: ph.evolveCost ?? null,
    }));
    chars[ACRBOT.charId] = {
      name: ACRBOT.name,
      description: cd.description ?? null,
      rarity: cd.rarity || 'TIER_6',
      profession: cd.profession || 'TANK',
      subProfessionId: cd.subProfessionId || 'unyield',
      position: cd.position || 'MELEE',
      nationId: null, groupId: null, teamId: null,
      mainPower: { nationId: null, groupId: null, teamId: null },
      subPower: [],
      tagList: [...(cd.tagList || [])],
      isNotObtainable: true,
      displayNumber: null,
      appellation: cd.appellation || null,
      trait: cd.trait ?? null,
      phases,
      // 官方 character_table 的 skills[] 形状：每项带 skillId / levels / spData，**默认档由 defaultSkillIndex 指定**
      // （build-data 用它算出 chess.skills[].isDefault）。这里补上 defaultSkillIndex，否则校验报
      // 「skills[] without exactly one default」。
      skills: (hit.skills || []).map((s) => ({
        skillId: s.definition?.skillId,
        overridePrefabKey: s.characterSkillSlot?.overridePrefabKey ?? null,
        overrideTokenKey: s.characterSkillSlot?.overrideTokenKey ?? null,
        levels: (s.definition?.levels || []).map((lv) => ({ ...lv })),
        spData: { ...(s.definition?.spData || {}) },
        // build-data 的 unlocked(unlockCond, phase, level) 判据：缺了它这名干员的技能全部被判为「未解锁」
        unlockCond: s.characterSkillSlot?.unlockCond ?? { phase: 'PHASE_0', level: 1 },
      })),
      // 天赋：官方两个（荒蛮之心 / 酋长之威）。漏了它们这名干员就是「白板 6 星」——
      // 被击倒后的法术溅射 + 晕眩、以及酋长之威的加成全部不会发生（2026-11-12 业主问到）。
      talents: (cd.talents || []).map((t) => ({
        candidates: (t.candidates || []).map((c) => ({
          unlockCondition: { phase: c.unlockCondition?.phase ?? 'PHASE_0', level: c.unlockCondition?.level ?? 1 },
          requiredPotentialRank: c.requiredPotentialRank ?? 0,
          prefabKey: c.prefabKey ?? null,
          name: c.name ?? null,
          // 酋长之威的文本补正（业主 2026-11-18 提供官方图鉴截图）。
          // 解包源里这一条的 description **少了中间那句**「同时攻击阻挡的所有敌人」，我们因此一直把她当单体：
          //   解包给的是：阻挡数+1，攻击距离+1；卫戍协议中可以穿戴4件装备，精锐状态攻击距离额外+1，可以额外穿戴2件装备
          //   官方图鉴是：阻挡数+1，攻击距离+1，**同时攻击阻挡的所有敌人**；卫戍协议中可以穿戴4件装备，……
          // 只补文本，blackboard 不动（官方这一条没有对应的 bb 键，战斗行为由 kit 的 trait.hitAllBlocked 表达）。
          description: c.name === '酋长之威' && typeof c.description === 'string'
            ? c.description.replace('攻击距离+1；', '攻击距离+1，同时攻击阻挡的所有敌人；')
            : (c.description ?? null),
          rangeId: c.rangeId ?? null,
          blackboard: (c.blackboard || []).map((b) => ({ ...b })),
          tokenKey: c.tokenKey ?? null,
          isHideTalent: !!c.isHideTalent,
        })),
      })),
      potentialRanks: (cd.potentialRanks || []).map((r) => ({ ...r })),
      favorKeyFrames: (cd.favorKeyFrames || []).map((f) => ({ level: f.level, data: { ...f.data } })),
      allSkillLvlup: (cd.allSkillLvlup || []).map((u) => ({ ...u })),
      displayTokenDict: { ...(cd.displayTokenDict || {}) },
      // 官方文本：<@ba.kw>无法</>被友方角色治疗（traitText），这里原样带上
      rawDescription: cd.description ?? null,
    };
    added.push(ACRBOT.charId);
  }

  // ---- 2. 棋子本体：charChessDataDict（普通 / 精锐各一行）
  act.charChessDataDict = act.charChessDataDict || {};
  act.charShopChessDatas = act.charShopChessDatas || {};
  act.chessNormalIdLookupDict = act.chessNormalIdLookupDict || {};
  for (const [src, dst, idn, isGolden] of [
    [normal, ACRBOT.chessA, ACRBOT.identifierA, false],
    [elite, ACRBOT.chessB, ACRBOT.identifierB, true],
  ]) {
    if (act.charChessDataDict[dst]) continue;
    const st = src.state || src;
    act.charChessDataDict[dst] = {
      ...st,
      chessId: dst,
      identifier: idn,
      isGolden,
      upgradeChessId: isGolden ? null : ACRBOT.chessB,
      // 0.4.0（业主 2026-11-17「按4.0的来」）：这名的普通形态可以被「点名」越过调度中心等级
      // （ctx.rollChess 的 tierExemptChess ⇒ pool._eligible 只对 maxTier 放行）。
      // v0.4.0 的 data 里 recruittierExempt 只挂在暴躁铁皮那两张行上，本树同理。
      // ⚠ 只写普通形态：v0.4.0 的精锐行也带这个键，但 rollChess 的判据里 isGolden 会被拒，
      // 写不写都不影响行为；不写能让 data/chess.json 的差异只落在真正生效的那一行。
      ...(isGolden ? null : { recruitTierExempt: true }),
    };
    added.push(dst);
  }

  // ---- 3. 商店行：charShopChessDatas（普通那条是本体，精锐的 baseId 指回普通）
  // ⚠ shopDefinition 里的 defaultUniEquipId 必须清掉：官方给「暴躁铁皮」挂的是 isSpecialEquip 的**证章**
  // （uniequip_002_acrbot，只有元信息、没有 levels），照抄进 charShopChessDatas 会让 build-data 生出一条
  // 「有模组 id、但 level 1 没有内容」的记录 —— 校验会报 has no level 1，卡面上还会显示一个点不开的模组格。
  // 本节第 5 段也不挂它（同样的理由），所以这里两边一致：这名干员**没有模组**。
  const shopSrc = { ...(hit.shopDefinition || {}) };
  delete shopSrc.defaultUniEquipId;
  // 同理 backupCharUniEquipId —— 它是「补位形态默认带的模组」，留着同样会生出一条指向无 levels 证章的记录，
  // 且会让 unit parity 校验（备份形态 vs 棋子默认）对不上。
  delete shopSrc.backupCharUniEquipId;
  for (const [dst, isGolden] of [[ACRBOT.chessA, false], [ACRBOT.chessB, true]]) {
    if (act.charShopChessDatas[dst]) continue;
    act.charShopChessDatas[dst] = {
      ...shopSrc,
      chessId: dst,
      goldenChessId: isGolden ? null : ACRBOT.chessB,
      // 业主 2026-11-12「暴躁的铁皮不应该出现在商店，它是策略的特殊干员」：官方 `isHidden: true`
      // （r3 的 chess_char_5_22_a 就是 `isHidden: true / visible: false`）。商店池读的是 `visible`
      // （server/match/gamedata.js visibleChess），而策略发放走 ctx.grantChess（不查 visible）⇒ 隐藏它不影响
      // 森蚺 band_mech 第 1 回合把这名干员发到手里的那条路。
      isHidden: true,
    };
    act.chessNormalIdLookupDict[dst] = isGolden ? ACRBOT.chessA : dst;
  }

  // ---- 4. 驻守（garrisonDataDict）：普通 garrison_195_a / 精锐 garrison_195_b。
  //      build-data 会校验「chess 引用的 garrison 必须存在」，缺了它这名干员直接报错。
  const gSrc = v3Garrisons('garrison_195_a');
  const gSrcB = v3Garrisons('garrison_195_b');
  if (gSrc || gSrcB) {
    act.garrisonDataDict = act.garrisonDataDict || {};
    if (gSrc && !act.garrisonDataDict['garrison_195_a']) { act.garrisonDataDict['garrison_195_a'] = { ...gSrc, garrisonId: 'garrison_195_a' }; added.push('garrison_195_a'); }
    if (gSrcB && !act.garrisonDataDict['garrison_195_b']) { act.garrisonDataDict['garrison_195_b'] = { ...gSrcB, garrisonId: 'garrison_195_b' }; added.push('garrison_195_b'); }
  }

  // ---- 4.5 技能：官方 skill_table 里**没有** skchr_acrbot_1（它不是常规干员技能），
  //      完整数据在解包 operators.json 的 skills[].definition 里（levels 自带 blackboard / spData / duration）。
  //      直接把它写成 skillTable 的一行，形状与 buildSkill 读的字段一一对应。
  if (ctx.skillTable) {
    for (const sk of hit.skills || []) {
      const d = sk.definition;
      if (!d?.skillId || ctx.skillTable[d.skillId]) continue;
      ctx.skillTable[d.skillId] = {
        skillId: d.skillId,
        levels: (d.levels || []).map((lv) => ({
          name: lv.name,
          description: lv.description,
          rangeId: lv.rangeId ?? null,
          duration: lv.duration,
          durationType: lv.durationType,
          skillType: lv.skillType,
          spData: { ...(lv.spData || {}) },
          blackboard: (lv.blackboard || []).map((b) => ({ ...b })),
        })),
        // build-data 用 skillType + spData.spType 判触发方式；缺失会被当成被动
        skillType: d.levels?.[0]?.skillType ?? 'MANUAL',
      };
      added.push(d.skillId);
    }
  }

  // ---- 5. 盟约成员：官方 chess 行带着 bonds（暴躁铁皮是 emptyShip），build-data 要求
  //      「每个棋子的 bond 都能在盟约的 chessIdList 里找到它」—— 不补这一条，data.test.js 的成员镜像校验会红。
  {
    // hit.states[] 每项是 { chessId, isGolden, state: { bondIds, garrisonIds, … } } —— bondIds 在 state 里。
    const bondIds = [normal?.state?.bondIds, elite?.state?.bondIds, normal?.bondIds, elite?.bondIds]
      .flat().filter((x) => typeof x === 'string' && x);
    const ids = [ACRBOT.chessA, ACRBOT.chessB];
    for (const bondId of new Set(bondIds)) {
      const bond = act.bondInfoDict?.[bondId];
      if (!bond) continue;
      bond.chessIdList = bond.chessIdList || [];
      for (const id of ids) if (!bond.chessIdList.includes(id)) bond.chessIdList.push(id);
    }
  }

  // ---- 6. 证章模组：uniequip_table（没有它，这名干员的模组一格是空的）
  // ⚠ 官方这份 uniequipDefinition 只有元信息（名字/图标/解锁阶段），**没有 levels** —— 它是 isSpecialEquip 的
  // 「证章」而不是可升级的模组。本引擎的 module 记录需要 level 1 才有内容，所以这里**不挂模组**：
  // 挂了只会在校验里报「has no level 1 (not selectable)」，游戏里那一格也点不开。
  // 真要让它可以装模组，得另外合成 levels（官方没给），不在本次范围内。
  const ue = null; // eslint-disable-line no-unused-vars
  if (ue && ue.uniEquipId && ctx.uniequip) {
    ctx.uniequip.equipDict = ctx.uniequip.equipDict || {};
    if (!ctx.uniequip.equipDict[ue.uniEquipId]) {
      ctx.uniequip.equipDict[ue.uniEquipId] = { ...ue, charId: ACRBOT.charId };
      ctx.uniequip.charEquip = ctx.uniequip.charEquip || {};
      ctx.uniequip.charEquip[ACRBOT.charId] = [...new Set([...(ctx.uniequip.charEquip[ACRBOT.charId] || []), ue.uniEquipId])];
      added.push(ue.uniEquipId);
    }
  }

  return added;
}
