// server/sim/content/items/act3fusion.js — act3 合成族装备的战斗面。
//
// 合成（融合）规则本身在 shared/itemMerge.js（itemFusionRecipe）与 server/match/player/{acquire,items}.js
// （什么样的时候合成），这里只管**合成出来的成品**与它的两件原料各自在战斗里做什么。
//
// 契约同 ./act3.js：模块只导出工厂 makeAct3FusionItems(K)，K 由 ./battle.js 递进来（bp / chance / isProc /
// procTags / carries / memberOf / partnerOf / addShieldLayer / fxOn / directMods / num / itemKeyOf / buffsOf /
// itemRecord / onField / isOp / alliesAround / itemsOf / passiveBuff / SPECIAL_STATES / hypot）。
//
// 五族（原料 + 成品，id 见 data/items.json 的 canFuse / fuseWith / fuseResult）：
//   驱逐者警棍 chess_item_4_18_e + 驱逐者瓦斯 chess_item_5_12_e → 驱逐者防暴装备 chess_item_6_16_e
//   不退者之盾 chess_item_3_16_e + 不退者力场 chess_item_5_11_e → 不退者卫护系统 chess_item_6_17_e
//   动能单手弩 chess_item_4_13_e + 动能加速器 chess_item_6_13_e → 动能轰击弩 chess_item_6_18_e
//   汲取者之喙 chess_item_4_14_e + 汲取者之心 chess_item_6_14_e → 汲取者之镰 chess_item_6_19_e
//   天马之枪 chess_item_6_01_e + 天马之盔 chess_item_5_09_e → 天马之耀 chess_item_6_12_e
//   前四族的原料各自都有独立行为（见各件 desc 与 params），第五族的两件原料在 act2 那版就有行为
//   （./battle.js 的 chess_item_6_01_e / chess_item_5_09_e，按 partnerOf 判定同时装备），成品接管两者。
//
// 写法约定（与 battle.js 一致）：数值一律 `bp(rec, <bbStr.key>)` 取**这一件具体记录**的黑板 —— 成品的记录自带两件原料的
// 全部条目，所以成品不需要读原料、也不看 partnerOf；原料与成品共用同一段函数时只按各自的记录算数。装备自己打出的伤害
// 带 `procTags(...)`，别人的「每次造成伤害时」才认得出它不是普通伤害（battle.js 表头）。
//
// [ASSUMED] 逐条记在各自的函数上。全族共同的几条：
//   ① 「晕眩、冻结、恐惧等异常效果」= 引擎的 `buffs.js SPECIAL_STATES`（晕眩 / 冻结 / 沉睡 / 浮空 / 麻痹）**再加 `fear`**：
//      这件装备的文案点了「恐惧」，而 SPECIAL_STATES 是**免疫**目录（buffs.js 的注释说明了它为什么不收寒冷 / 束缚 / 沉默 /
//      恐惧），两者用途不同，故这里单独并上恐惧。
//   ② 「携带者攻击范围内的敌人」= 几何判定（`body.js bodyInRange` 对 `u.rangeKeySet`）：巨型敌人按它占据的每格算，
//      不按索敌（隐匿 / 不可选中的敌人也照样吃时长延长）。
//   ③ 「技能期间」= `u.skill.active`（含 ammo / toggle 这类持续中的技能），不是「技能刚开的瞬间」。

import { SPECIAL_STATES } from '../../buffs.js';
import { bodyInRange } from '../../body.js';

/** 异常效果（驱逐者族）：引擎目录 + 恐惧 —— 见文件头 [ASSUMED] ①。 */
const ABNORMAL = Object.freeze(new Set([...SPECIAL_STATES, 'fear']));
/** 「附近另一名敌人」的半径：记录里没有 range_radius 时用它（[ASSUMED]，业主简报给的 1.5 格）。 */
const TRANSFER_RADIUS = 1.5;

export function makeAct3FusionItems(K) {
  const { num, bp, chance, isProc, procTags, directMods, onField, isRetaliation, isChained } = K;
  /** 见 ./act3.js 的 isAnswer：别人打回来的答复不是「携带者造成伤害」。 */
  const isAnswer = (dmg) => {
    if (!dmg) return false;
    if (dmg.hexRiposte) return true;
    if (Array.isArray(dmg.tags) && dmg.tags.includes('hex:armor')) return true;
    return !!(typeof isRetaliation === 'function' && isRetaliation(dmg))
      || !!(typeof isChained === 'function' && isChained(dmg));
  };

  // ---- 小助手 ----------------------------------------------------------------------------------------------

  /** 是否落在携带者的当前攻击范围内（几何判定，见 [ASSUMED] ②）。 */
  const inCarrierRange = (u, e) => !!(u && u.rangeKeySet && e && bodyInRange(e, u.rangeKeySet));
  /** 该敌人此刻是否正受某种异常效果影响。 */
  const affected = (e) => {
    if (!e || !Array.isArray(e.buffs) || !e.buffs.length) return false;
    for (const b of e.buffs) if (b && b.status && ABNORMAL.has(b.status)) return true;
    return false;
  };
  /** 携带者是否处于技能期间（见 [ASSUMED] ③）。 */
  const inSkill = (u) => !!(u && u.skill && u.skill.active);

  /**
   * 「攻击范围内的敌人受到的这类异常状态影响时间提高 X%」：一个 `beforeStatus` 钩子，把**所有来源**（干员 / 召唤物 /
   * 装备 / 敌方自己的技能）施加给范围内敌人的时长统一放大 —— 不去改每一个施加点。引擎的次序是 beforeStatus → 抵抗 →
   * 浮空重量减半（battle/status.js:179-192），所以这是「抵抗之前」的放大：带抵抗的敌人先 ×(1+X) 再被抵抗砍一刀。
   * [ASSUMED] 文案没说抵抗之前还是之后；抵抗之后引擎没有钩子，这里取唯一能统一放大的位置。
   */
  function statusDurationAura(S, u, p) {
    const plus = num(p.one_minus_status_resistance, 0);
    if (!(plus > 0)) return;
    const mul = 1 + plus;
    S.on('beforeStatus', (c) => {
      if (u.mem && u.mem.fusionSkip) return;                       // 自己那次「传递」不再被放大（见 transferStatus）
      if (!c.target || c.target.side !== 'enemy' || !ABNORMAL.has(c.status)) return;
      if (!inCarrierRange(u, c.target)) return;
      const d = Number(c.duration);
      if (Number.isFinite(d)) c.duration = d * mul;
    });
  }

  /** 「对受这类异常效果影响的敌人造成的伤害 ×damage_scale」（警棍 / 防暴装备）。 */
  function damageVsAffected(battle, u, p, S) {
    const sc = p ? num(p.damage_scale, 1) : 1;
    if (!Number.isFinite(sc) || sc === 1) return;
    S.on('hit', (c) => {
      if (c.source !== u || !c.target || c.target.side !== 'enemy') return;
      if (c.dmg.type === 'element' || isProc(c.dmg)) return;
      if (affected(c.target)) c.dmg.mul *= sc;
    });
  }

  /**
   * 「携带者处于技能期间时，每次施加这类异常状态时有 prob 概率将其传递给附近另一名敌人」（防暴装备）。
   * [ASSUMED] 「每次施加」= 携带者自己施加的那一次（`c.source === u`）：装备放大的是携带者的控制，不是全队的；
   * 传递出去的那一发只持续 ab_buff_duration 秒（文案里它是那条时限），且不再被瓦斯那半边放大（fusionSkip）。
   */
  function transferStatus(battle, u, p, S) {
    const prob = num(p.prob, 0), dur = num(p.ab_buff_duration, 0);
    if (!(prob > 0) || !(dur > 0)) return;
    S.on('statusApplied', (c) => {
      if (u.mem.fusionSkip) return;
      if (c.source !== u || !c.target || c.target.side !== 'enemy' || !ABNORMAL.has(c.status)) return;
      if (!inSkill(u) || !chance(battle, prob)) return;
      const near = battle.enemiesInRadius(u.x, u.y, TRANSFER_RADIUS).filter((e) => e !== c.target);
      const t = near.length ? battle.rng.pick(near) : null;
      if (!t) return;
      u.mem.fusionSkip = true;
      try { battle.applyStatus(t, c.status, { duration: dur, source: u, value: c.value }); }
      finally { u.mem.fusionSkip = false; }
      battle.fx('strike', { x: t.x, y: t.y, id: t.id, src: 'item:chess_item_6_16_e', from: u.id });
    });
  }

  /** 「阻挡数 +block_cnt；每阻挡一个单位生命上限 +hp_cell、防御 +def_cell」（力场 / 卫护系统）。 */
  function blockCellStats(battle, u, p, S) {
    if (!p) return;
    const blk = num(p.block_cnt, 0);
    if (blk) S.stat('block', { blockCnt: blk });
    const hpPct = num(p.hp_cell, 0), defPct = num(p.def_cell, 0);
    if (!(hpPct > 0) && !(defPct > 0)) return;
    const key = S.key('cells');
    let last = -1;
    const sync = () => {
      const n = u.alive && onField(u) ? (u.blocking ? u.blocking.length : 0) : 0;
      if (n === last) return;
      last = n;
      const mods = directMods({ hp: hpPct * n, def: defPct * n });
      if (Object.keys(mods).length) S.stat('cells', mods);
      else battle.removeBuff(u, key);
    };
    S.every(0.1, sync, { immediate: true });
  }

  /** 「开启技能时对自身周围 range_radius 内敌人产生一次诱导，持续 attract_duration 秒」（卫护系统）。 */
  function skillAttract(battle, u, p, S) {
    if (!p) return;
    const dur = num(p.attract_duration, 0), r = num(p.range_radius, 1.5);
    if (!(dur > 0)) return;
    S.on('skillStart', (c) => {
      if (c.unit !== u || !u.alive) return;
      for (const e of battle.enemiesInRadius(u.x, u.y, r)) {
        if (!e.alive || !e.deployed) continue;
        battle.applyStatus(e, 'attract', { duration: dur, source: u });   // 目标点缺省 = 携带者所在格（status.js _setAttractPoint）
      }
      battle.fx('aoe', { x: u.x, y: u.y, radius: r, id: u.id, src: 'item:chess_item_6_17_e' });
    });
  }

  /** 「造成伤害时 prob 使该次攻击力提升至 atk_scale」（单手弩 / 轰击弩）。 */
  function damageRollUpgrade(battle, u, p, S) {
    if (!p) return;
    const prob = num(p.prob, 0), sc = num(p.atk_scale, 1);
    if (!(prob > 0)) return;
    S.on('hit', (c) => {
      if (c.source !== u || !c.target || c.target.side !== 'enemy') return;
      if (c.dmg.type === 'element' || isProc(c.dmg)) return;
      if (!chance(battle, prob)) return;
      c.dmg.mul *= sc;
    });
  }

  /**
   * 「每次攻击或治疗后攻击速度 +attack_speed（最高 layer_max 层）」（加速器 / 轰击弩）。
   * [ASSUMED] 一次多目标治疗（链愈 / 群疗）在同一个 tick 里发多枚 `heal` 事件，只算**一次**治疗。
   */
  function aspdLayers(battle, u, p, S, onAttackBefore = null) {
    if (!p) return null;
    const per = num(p.attack_speed, 0), cap = Math.max(1, Math.floor(num(p.layer_max, 60)));
    if (!(per > 0)) return null;
    const key = S.key('layers');
    const bump = () => S.buff(u, { key, mods: { aspd: per }, refresh: 'stack', stacks: 1, maxStacks: cap, persist: true, allowDead: true });
    // onAttackBefore 在叠层之前跑：轰击弩要读「这一次攻击之前」的层数（文案「叠加达到上限后每次攻击时」）
    S.on('attack', (c) => { if (c.attacker !== u) return; if (onAttackBefore) onAttackBefore(); bump(); });
    let lastT = -1;
    S.on('heal', (c) => {
      if (c.source !== u || !(c.amount > 0)) return;
      if (battle.time === lastT) return;
      lastT = battle.time;
      bump();
    });
    return { key, cap };
  }

  /** 「每次造成伤害时回复该次伤害 heal_scale 的生命值」（喙 / 镰）。 */
  function healOnDamage(battle, u, scaleOf, S) {
    S.on('damaged', (c) => {
      if (c.source !== u || c.type === 'element' || isProc(c.dmg) || !(c.amount > 0)) return;
      if (!c.target || c.target.side !== 'enemy') return;
      const sc = scaleOf();
      if (sc > 0) battle.heal(u, u, c.amount * sc, { self: true });
    });
  }

  /** 「每秒流失 ratio × 自身最大生命值，且不会因此降至 0」（之心 / 镰）。 */
  function hpDrain(battle, u, ratioOf, S) {
    S.stat('drain', null, { interval: 1, onTick: ({ unit }) => {
      if (!unit.alive || !unit.deployed) return;
      const d = unit.s.maxHp * ratioOf();
      const room = unit.hp - 1;                       // 「不会降至 0」：最多掉到 1 点
      if (d > 0 && room > 1e-9) battle.loseHp(unit, Math.min(d, room));
    } });
  }

  // ---- 各件装备 --------------------------------------------------------------------------------------------

  return {
    // 驱逐者警棍: 对正受晕眩 / 冻结 / 恐惧…影响的敌人，伤害 ×damage_scale
    chess_item_4_18_e(battle, u, rec, S) {
      damageVsAffected(battle, u, bp(rec, 'act3autochess_equip_acarm144_global_buff'), S);
    },
    // 驱逐者瓦斯: 攻击范围内的敌人受到的这类异常状态时长 ×(1 + one_minus_status_resistance)
    chess_item_5_12_e(battle, u, rec, S) {
      const p = bp(rec, 'act3autochess_equip_acarm143_ability');
      if (p) statusDurationAura(S, u, p);
    },
    // 驱逐者防暴装备: 警棍 + 瓦斯 + 技能期间施加时传递一次
    chess_item_6_16_e(battle, u, rec, S) {
      damageVsAffected(battle, u, bp(rec, 'act3autochess_equip_acarm144_global_buff'), S);
      const dur = bp(rec, 'act3autochess_equip_acarm143_ability');
      if (dur) statusDurationAura(S, u, dur);
      const pass = bp(rec, 'act3autochess_equip_acarm145_ability');
      if (pass) transferStatus(battle, u, pass, S);
    },

    // 不退者之盾: 免疫特殊状态 —— hp_ratio 是门槛（0 = 恒成立），与 浓缩嗅盐 / 尸山 同一条通道、同一张表
    chess_item_3_16_e(battle, u, rec, S) {
      const p = bp(rec, 'act1autochess_equip_acarm059_global_buff');
      const thr = p ? num(p.hp_ratio, 0) : Infinity;
      S.on('beforeStatus', (c) => {
        if (c.target !== u || !SPECIAL_STATES.has(c.status)) return;
        if (u.hpRatio > thr) c.cancel = true;             // thr = 0 ⇒ 活着就免疫
      });
    },
    // 不退者力场: 阻挡数 +block_cnt、每阻挡一个单位 +hp_cell / +def_cell
    chess_item_5_11_e(battle, u, rec, S) {
      blockCellStats(battle, u, bp(rec, 'act3autochess_equip_acarm147_global_buff'), S);
    },
    // 不退者卫护系统: 盾 + 力场 + 开技时周围诱导一次
    chess_item_6_17_e(battle, u, rec, S) {
      const shield = bp(rec, 'act1autochess_equip_acarm059_global_buff');
      const thr = shield ? num(shield.hp_ratio, 0) : Infinity;
      S.on('beforeStatus', (c) => {
        if (c.target !== u || !SPECIAL_STATES.has(c.status)) return;
        if (u.hpRatio > thr) c.cancel = true;
      });
      blockCellStats(battle, u, bp(rec, 'act3autochess_equip_acarm147_global_buff'), S);
      skillAttract(battle, u, bp(rec, 'act3autochess_equip_acarm148_global_buff'), S);
    },

    // 动能单手弩: 造成伤害时 prob 使该次伤害 ×atk_scale
    chess_item_4_13_e(battle, u, rec, S) {
      damageRollUpgrade(battle, u, bp(rec, 'act3autochess_equip_acarm150_global_buff'), S);
    },
    // 动能加速器: 每次攻击 / 治疗后 ASPD +attack_speed，上限 layer_max 层
    chess_item_6_13_e(battle, u, rec, S) {
      aspdLayers(battle, u, bp(rec, 'act3autochess_equip_acarm149_global_buff'), S);
    },
    // 动能轰击弩: 单手弩 + 加速器 + 层数到顶后每次攻击 prob 对范围内的随机敌人来一发范围物理伤害
    chess_item_6_18_e(battle, u, rec, S) {
      const p = bp(rec, 'act3autochess_equip_acarm149_global_buff');
      damageRollUpgrade(battle, u, bp(rec, 'act3autochess_equip_acarm150_global_buff'), S);
      const prob = p ? num(p.prob, 0) : 0;
      const cd = p ? num(p.splash_cd, 0) : 0;
      const sc = p ? num(p.atk_scale, 1) : 0;
      const radius = p ? num(p.range_radius, 1.5) : 1.5;
      const splash = p ? num(p.have_splash_damage, 1) > 0 : false;
      let layers = null;                                            // 由 aspdLayers 在下面回填
      const bolt = () => {
        if (!layers || !(prob > 0) || !splash || !u.alive) return;
        const b = u.findBuff(layers.key);
        if (!b || (b.stacks ?? 0) < layers.cap) return;              // 「叠加达到上限后」
        if (cd > 0 && battle.time + 1e-9 < (u.mem.fusionBoltAt ?? -Infinity) + cd) return;
        if (!chance(battle, prob)) return;
        const cands = battle.enemiesInKeys(u.rangeKeys, u, u.profile);
        const t = cands.length ? battle.rng.pick(cands) : null;
        if (!t) return;
        u.mem.fusionBoltAt = battle.time;
        battle.fx('aoe', { x: t.x, y: t.y, radius, id: u.id, src: 'item:chess_item_6_18_e' });
        for (const e of battle.foesInRadius(t.x, t.y, radius)) {
          battle.dealDamage(u, e, { amount: u.s.atk * sc, type: 'phys', isSkill: false, tags: procTags('fusion_bolt') });
        }
      };
      layers = aspdLayers(battle, u, p, S, bolt);
    },

    // 汲取者之喙: 每次造成伤害时回复该次伤害的 heal_scale
    chess_item_4_14_e(battle, u, rec, S) {
      const p = bp(rec, 'act3autochess_equip_acarm152_global_buff');
      const sc = p ? num(p.heal_scale, 0) : 0;
      if (sc > 0) healOnDamage(battle, u, () => sc, S);
    },
    // 汲取者之心: 攻击力 +atk%、攻击速度 +attack_speed、每秒流失 hp_ratio_base × 最大生命值（不会降至 0）
    chess_item_6_14_e(battle, u, rec, S) {
      const p = bp(rec, 'act3autochess_equip_acarm153_global_buff');
      if (!p) return;
      if (num(p.atk)) S.stat('atk', directMods({ atk: num(p.atk) }));
      if (num(p.attack_speed)) S.stat('aspd', { aspd: num(p.attack_speed) });
      if (num(p.hp_ratio_base) > 0) hpDrain(battle, u, () => num(p.hp_ratio_base), S);
    },
    // 汲取者之镰: 喙 + 之心；技能期间上述效果翻倍，且自身无法被治疗
    chess_item_6_19_e(battle, u, rec, S) {
      const beak = bp(rec, 'act3autochess_equip_acarm152_global_buff');
      const heart = bp(rec, 'act3autochess_equip_acarm153_global_buff');
      const dbl = num((beak && beak.can_double) ?? (heart && heart.can_double), 0) > 0;
      const atk = heart ? num(heart.atk) : 0, aspd = heart ? num(heart.attack_speed) : 0;
      const drain = heart ? num(heart.hp_ratio_base) : 0, heal = beak ? num(beak.heal_scale) : 0;
      const mul = () => (dbl && inSkill(u) ? 2 : 1);
      if (atk > 0) S.stat('atk', directMods({ atk: atk * mul() }));
      if (aspd > 0) S.stat('aspd', { aspd: aspd * mul() });
      if (heal > 0) healOnDamage(battle, u, () => heal * mul(), S);
      if (drain > 0) hpDrain(battle, u, () => drain * mul(), S);
      if (!dbl) return;
      // 技能期间同步翻倍与「无法被治疗」（禁疗：healFree 连自己的治疗也挡，damage.js heal 的说明）
      const freeKey = S.key('healFree');
      let last = null;
      const sync = () => {
        const on = inSkill(u);
        const want = !!on;
        if (want === last) return;
        last = want;
        S.stat('atk', directMods({ atk: atk * mul() }));
        if (aspd > 0) S.stat('aspd', { aspd: aspd * mul() });
        if (want) S.buff(u, { key: freeKey, flags: { healFree: true, noHeal: true }, visible: true });
        else battle.removeBuff(u, freeKey);
      };
      S.every(0.1, sync, { immediate: true });
    },

    // 天马之耀: 「生命上限 +max_hp%、攻击力 +atk%」走 attr_common_global_buff（battle.js STAT_BUFFS 已接管），
    // 这里补后一条：每秒恢复 + 每次造成伤害额外真实伤害
    chess_item_6_12_e(battle, u, rec, S) {
      const p = bp(rec, 'act3autochess_equip_acarm156_global_buff');
      if (!p) return;
      const regen = num(p.hp_recovery_per_sec_by_max_hp_ratio, 0);
      // 「生命回复速度」是属性（units.js hpRegen = … + hpRegenRatio × maxHp），不是治疗：不受治疗加成、不被禁疗挡住
      // —— fidelity checklist 第 11 条。同一族的 天马之盔 (chess_item_5_09_e) 是旧的「每秒 heal 一次」写法，那份不动。
      if (regen > 0) S.stat('regen', { hpRegenRatio: regen });
      const sc = num(p.atk_scale, 0);
      if (sc > 0) S.on('damaged', (c) => {
        if (c.source !== u || isProc(c.dmg) || c.type === 'element' || isAnswer(c.dmg) || !c.target || c.target.side !== 'enemy' || !c.target.alive) return;
        battle.dealDamage(u, c.target, { amount: u.s.atk * sc, type: 'true', canDodge: false, tags: procTags('pegasus_glory') });
      });
    },
  };
}
