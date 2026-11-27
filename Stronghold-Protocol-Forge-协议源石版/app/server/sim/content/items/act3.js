// server/sim/content/items/act3.js — act3 装备的战斗面（属性 / 增益那一半）。
//
// 数据在 tools/act3-items.mjs（本作 id 与 act3 官方 id 的对照表也在那里），prep 侧在
// server/sim/content/items/meta.js，合成族在 ./act3fusion.js；本文件只放「一件装备一个函数」的战斗行为。
//
// 契约：模块只导出工厂 makeAct3Items(K)，K 是 ./battle.js 递进来的工具集（那边持有 BY_ITEM 与私有助手）：
//   bp(rec, bbKey)  该记录里 bbStr.key === bbKey 的那条 buff 的 { ...bb, ...bbStr }（取数值一律走它，
//                   data/items.json 的 params 会把重复 key 拍平，蒸汽之心那类多协议黑板的件只能按 buff 取）
//   chance(battle, p)   带 battle.rng 的概率判定（**不要**用 Math.random，sim 必须确定性）
//   isProc(dmg) / procTags(k)  伤害标签：装备自己打出的伤害必须带 procTags(k)，其它装备读时先 isProc 跳过，
//                              否则「每次造成伤害时」会互相递归
//   carries(battle, u, key)    携带判定（含借来的装备），key 是去掉 _a/_b 的 itemKeyOf
//   memberOf(battle, u, bondId) 「若携带者为【X】盟约干员」
//   partnerOf(p)    组合件 key（params 的 equip_chess_id / other_equip）
//   addShieldLayer / fxOn / directMods / num / itemKeyOf / buffsOf / itemRecord / onField / isOp / alliesAround /
//   itemsOf / passiveBuff / SPECIAL_STATES / hypot
//
// 一件装备的函数签名是 (battle, u, rec, S, grant)：rec 是**这一件具体品质**的记录（普通 / 精锐数值已在记录里），
// S 是这个 grant 的作用域（S.on / S.every / S.after / S.stat / S.buff，dispose 时自动撤掉）。
//
// 本文件实现了业主 2026-11-11 列的 11 件（id 见 data/items.json 与 tools/act3-items.mjs）：
//   1_06 虹彩活血饮料 · 1_07 雪祀之衣 · 2_09 聚合急救箱 · 2_10 灵巧涡轮手套 · 3_18 乌萨斯呼吸器 ·
//   3_13 多功能补剂 · 3_14 伊比利亚骨刺刀 · 4_16 莱塔尼亚小鼓 · 4_17 可靠怀表 · 5_15 佣兵名牌 · 5_10 瓶装烈性反应
// （5_14 电流维式重锤 / 6_15 终极维式重锤 不在这 11 件里；它们的 act2 对应件在 ./battle.js 里由锤子运行时实现。）
//
// 数值口径：一律 `bp(rec, '<bbStr.key>')` 读**这一件具体品质**的黑板；缺记录时按 no-op 处理（不影响其它件）。

import { addTempLayers } from '../bonds/ursus.js';

/** 每个 itemKey 用到的那条 buff 的 bbStr.key（data/items.json 的 buffs[].bbStr.key 逐字）。 */
const BB = Object.freeze({
  heal: 'act3autochess_equip_acarm126_global_buff', // 虹彩活血饮料
  snow: 'act3autochess_equip_acarm127_global_buff', // 雪祀之衣（max_hp 在 attr_common_global_buff，STAT_BUFFS 已算）
  kit: 'act3autochess_equip_acarm136_ability',       // 聚合急救箱
  gloves: 'act3autochess_equip_acarm132_global_buff', // 灵巧涡轮手套
  breath: 'act3autochess_equip_acarm138_global_buff', // 乌萨斯呼吸器
  supplement: 'act3autochess_equip_acarm131_global_buff', // 多功能补剂
  spur: 'act3autochess_equip_acarm133_global_buff',  // 伊比利亚骨刺刀
  drum: 'act3autochess_equip_acarm134_ability',      // 莱塔尼亚小鼓
  watch: 'act3autochess_equip_acarm137_global_buff', // 可靠怀表
  merc: 'act3autochess_equip_acarm141_global_buff',  // 佣兵名牌
  reaction: 'act3autochess_equip_acarm158_global_buff', // 瓶装烈性反应
});

/** 携带者是否在一次击杀的「攻击范围内」—— 用引擎既有的绝对格键（unit.rangeKeySet）判，敌人按它所在的格子。 */
function inCarrierRange(battle, u, victim) {
  if (!victim || !u.rangeKeySet) return false;
  const cols = battle.grid && Number.isFinite(battle.grid.cols) ? battle.grid.cols : 0;
  if (!(cols > 0)) return false;
  const r = Number.isFinite(victim.tileR) ? victim.tileR : Math.round(victim.y);
  const c = Number.isFinite(victim.tileC) ? victim.tileC : Math.round(victim.x);
  return u.rangeKeySet.has(r * cols + c);
}

export function makeAct3Items(K) {
  const { num, bp, isProc, procTags, directMods, onField, isRetaliation, isChained } = K;
  /**
   * 这一笔伤害是不是「别人打回来的答复」，而不是携带者自己的输出。
   *
   * 「每次造成伤害时」类装备只能对**干员自己打出的那一笔**生效。反击装甲的 riposte（tags 带 hex:armor / hexRiposte）、
   * 反伤与反击（damage.js isRetaliation）、以及嵌在另一次结算里的 rider（isChained）都会带着**同一个 source**回到
   * damaged 钩子里 —— 不区分就会 骨刺刀 → 反击装甲 → 骨刺刀 …… 一直应答到 32 层 hook 上限，
   * 那一 tick 的其余伤害被静默丢掉（2026-11-12 golden 的 1367 条 sim error 就是这条环）。
   * @param {any} dmg DamageInfo
   */
  const isAnswer = (dmg) => {
    if (!dmg) return false;
    if (dmg.hexRiposte) return true;
    if (Array.isArray(dmg.tags) && dmg.tags.includes('hex:armor')) return true;
    return !!(typeof isRetaliation === 'function' && isRetaliation(dmg))
      || !!(typeof isChained === 'function' && isChained(dmg));
  };
  return {
    /**
     * 虹彩活血饮料 chess_item_1_06_e：「携带者无法被治疗；每秒回复 value 生命值」（75 / 150）。
     *
     * 「无法被治疗」用引擎既有的**禁疗**表达（buff flags.healFree：连自己的治疗也不吃，damage.js 的 heal 管线读它），
     * 自回则走**属性再生**（mods.hpRegen）—— 按 damage.js 的口径「生命回复速度」不是治疗类能力，禁疗不挡它，
     * 这也正是官方这件装备「不能治疗、但自己回血」的实现方式。
     */
    chess_item_1_06_e(battle, u, rec, S) {
      const p = bp(rec, BB.heal);
      const value = num(p && p.value, 0);
      S.stat('noheal', {}, { flags: { healFree: true } });
      if (value > 0) S.stat('regen', { hpRegen: value });
    },

    /**
     * 雪祀之衣 chess_item_1_07_e：生命上限 +max_hp%（STAT_BUFFS 已经算），嘲讽 -1、阻挡数 -1（这件自己读黑板挂 mods）。
     * 阻挡数走 units.js 的 `blockCnt` 加算（聚合值下限 0），嘲讽走 `taunt`。
     */
    chess_item_1_07_e(battle, u, rec, S) {
      const p = bp(rec, BB.snow);
      if (!p) return;
      const mods = {};
      const block = num(p.block_cnt, 0);
      const taunt = num(p.taunt_level, 0);
      if (block) mods.blockCnt = block;
      if (taunt) mods.taunt = taunt;
      if (Object.keys(mods).length) S.stat('snow', mods);
    },

    /**
     * 聚合急救箱 chess_item_2_09_e：攻击范围内每个友方干员**首次** HP 比例 < check_hp_ratio 时，立刻治疗
     * hp_ratio × 其最大生命值（每名干员每场一次）。
     * 「攻击范围内」用 battle.alliesInGrid(u)（= 携带者当前射程格上的友方，排除 device / 隐藏）。
     */
    chess_item_2_09_e(battle, u, rec, S) {
      const p = bp(rec, BB.kit);
      if (!p) return;
      const check = num(p.check_hp_ratio, 0.5);
      const ratio = num(p.hp_ratio, 0);
      if (!(ratio > 0) || !(check > 0)) return;
      const done = new Set();
      const tick = () => {
        if (!onField(u)) return;
        for (const a of battle.alliesInGrid(u)) {
          if (done.has(a) || !a.alive) continue;
          const max = num(a.s && a.s.maxHp, 0);
          if (!(max > 0)) continue;
          if (a.hp / max >= check - 1e-9) continue;
          done.add(a);
          battle.heal(u, a, max * ratio);
          K.fxOn(battle, 'heal', a, `item:kit`, 'kit', { amount: max * ratio });
        }
      };
      tick();
      S.every(0.2, tick);
    },

    /**
     * 灵巧涡轮手套 chess_item_2_10_e：部署后每秒攻击速度 +attack_speed（2 / 3），最多 atk_speed_layer_max(20) 层；
     * **受到伤害时失去该效果**（层数归零，然后继续每秒叠）。
     */
    chess_item_2_10_e(battle, u, rec, S) {
      const p = bp(rec, BB.gloves);
      if (!p) return;
      const per = num(p.attack_speed, 0);
      const cap = Math.max(0, Math.floor(num(p.atk_speed_layer_max, 0)));
      if (!(per > 0) || !(cap > 0)) return;
      let layers = 0;
      const apply = () => {
        const v = per * Math.min(cap, layers);
        if (v > 0) S.stat('spin', { aspd: v });
        else battle.removeBuff(u, S.key('spin'));
      };
      S.every(1, () => {
        if (!onField(u) || layers >= cap) return;
        layers++;
        apply();
      });
      S.on('damaged', (c) => {
        if (!c || c.target !== u || !(c.amount > 0) || isProc(c.dmg)) return;
        if (layers === 0) return;
        layers = 0;
        apply();
      });
    },

    /**
     * 乌萨斯呼吸器 chess_item_3_18_e：阻挡数 +block_cnt_cell(1)、攻击力 +atk_cell（0.2 / 0.3）；
     * **每次再部署时叠加一层**，最多 layer_max（2 / 3）层 ⇒ 第 n 次部署 = 基础 × n。
     * [ASSUMED] 初始部署算第 1 层（「每次再部署」在数据里没有单独的首次口径，按「部署次数」读）。
     */
    chess_item_3_18_e(battle, u, rec, S) {
      const p = bp(rec, BB.breath);
      if (!p) return;
      const block = num(p.block_cnt_cell, 0);
      const atk = num(p.atk_cell, 0);
      const cap = Math.max(1, Math.floor(num(p.layer_max, 1)));
      // 装备在**部署之前**装上，所以层数从 0 起、由第一次 `deploy` 记成第 1 层；
      // 若是在场时才装上（中途换装），当场算第 1 层。
      let layers = onField(u) ? 1 : 0;
      const apply = () => {
        if (layers <= 0) return;
        const mods = { ...directMods({ atk: atk * layers }) };
        if (block) mods.blockCnt = block * layers;
        S.stat('breath', mods);
      };
      apply();
      S.on('deploy', (c) => {
        if (!c || c.unit !== u) return;
        if (layers >= cap) return;
        layers++;
        apply();
      });
    },

    /**
     * 多功能补剂 chess_item_3_13_e：携带者每次造成伤害时，自身所属**已激活盟约**的临时层数 +temp_stack_count_add
     * （1 / 2），每场战斗最多 temp_stack_count_max（12 / 24）。
     *
     * 临时层数在引擎里只有【乌萨斯】有（bonds/ursus.js 的 battle-scoped 记账），所以走它的 addTempLayers：
     * 它不是乌萨斯成员时那一条会什么都不做（不另造全局临时层概念）。[ASSUMED] 「自身所属已激活盟约」按这条既有通道读。
     */
    chess_item_3_13_e(battle, u, rec, S) {
      const p = bp(rec, BB.supplement);
      if (!p) return;
      const add = Math.max(0, Math.floor(num(p.temp_stack_count_add, 0)));
      const max = Math.max(0, Math.floor(num(p.temp_stack_count_max, 0)));
      if (!(add > 0) || !(max > 0)) return;
      let used = 0;
      S.on('damaged', (c) => {
        if (!c || c.source !== u || isProc(c.dmg) || !(c.amount > 0)) return;
        if (used >= max) return;
        const n = Math.min(add, max - used);
        const gained = addTempLayers(battle, u.ownerId, n, { source: u });
        if (gained > 0) used += gained;
      });
    },

    /**
     * 伊比利亚骨刺刀 chess_item_3_14_e：携带者每次造成伤害时，额外造成 (double_damage+1) 次
     * atk_scale(0.25) × 攻击力 的法术伤害（带 procTags，避免递归）。
     */
    chess_item_3_14_e(battle, u, rec, S) {
      const p = bp(rec, BB.spur);
      if (!p) return;
      const scale = num(p.atk_scale, 0);
      const extra = Math.max(0, Math.floor(num(p.double_damage, 0))) + 1;
      if (!(scale > 0) || !(extra > 0)) return;
      S.on('damaged', (c) => {
        if (!c || c.source !== u || isProc(c.dmg) || !(c.amount > 0)) return;
        // 别人打回来的**答复**不是「携带者造成伤害」：反击装甲的 riposte（hex:armor）、反伤 / 反击（isRetaliation）、
        // 以及嵌在另一次结算里的 rider（isChained）都要跳过 —— 否则 缪尔赛思 + 骨刺刀 + 反击装甲 会互相应答到
        // 32 层 hook 上限（2026-11-12 的 golden sim error 1367 条）。
        if (isAnswer(c.dmg)) return;
        const t = c.target;
        if (!t || t.side !== 'enemy' || !t.alive) return;
        for (let i = 0; i < extra && t.alive; i++) {
          battle.dealDamage(u, t, { amount: num(u.s.atk, 0) * scale, type: 'arts', canDodge: false, tags: procTags('spur') });
        }
      });
    },

    /**
     * 莱塔尼亚小鼓 chess_item_4_16_e：携带者**攻击范围内**每次有单位被击倒时回复 sp（2 / 4）技力。
     */
    chess_item_4_16_e(battle, u, rec, S) {
      const p = bp(rec, BB.drum);
      if (!p) return;
      const sp = num(p.sp, 0);
      if (!(sp > 0)) return;
      S.on('kill', (c) => {
        const v = c && c.victim;
        if (!v || !onField(u) || !u.skill) return;
        if (!inCarrierRange(battle, u, v)) return;
        u.skill.gainSp(sp, 'talent');
      });
    },

    /**
     * 可靠怀表 chess_item_4_17_e：技能开启所需技力 ×sp_cost_scale（0.8 / 0.6，下限 sp_cost_min=3）；
     * 技能**期间**攻击速度 -25%（黑板 attack_speed=-0.25 是乘算比 ⇒ 换算成攻击间隔 batPct = 1/0.75 − 1）。
     */
    chess_item_4_17_e(battle, u, rec, S) {
      const p = bp(rec, BB.watch);
      if (!p) return;
      const scale = num(p.sp_cost_scale, 1);
      const min = num(p.sp_cost_min, 0);
      const slow = num(p.attack_speed, 0);
      // 技力上限：`skill.spCost` 是**只读 getter**（baseSpCost × spCostMul + 单位的 spCostFlat），所以按引擎的通道写 ——
      // 用单位属性 `spCostFlat` 把「原始 spCost × scale（下限 sp_cost_min）」凑成目标值。装备在部署**之前**装上，
      // 原始 baseSpCost 在第一次部署时才读得到，所以第一次部署时再算（之后每次部署重挂，dispose 时随 Scope 撤掉）。
      let base = 0;
      const applyCost = () => {
        if (!u.skill || !(scale > 0) || scale === 1) return;
        if (!(base > 0)) base = num(u.skill.baseSpCost, 0);
        if (!(base > 0)) return;
        const target = Math.max(min, Math.round(base * scale));
        if (!(target > 0)) return;
        S.stat('watchCost', { spCostFlat: target - base });
        if (Number.isFinite(u.skill.sp)) u.skill.sp = Math.min(u.skill.sp, target);
      };
      applyCost();
      S.on('deploy', (c) => { if (c && c.unit === u) applyCost(); });
      // 技能期间：攻击间隔 ×(1/0.75 − 1) ⇒ 攻击速度 -25%（乘算比，写成 batPct 才不会被其它 aspd 点数稀释）
      if (slow < 0 && slow > -1) {
        const batPct = 1 / (1 + slow) - 1;
        S.on('skillStart', (c) => { if (c && c.unit === u) S.stat('watch', { batPct }); });
        S.on('skillEnd', (c) => { if (c && c.unit === u) battle.removeBuff(u, S.key('watch')); });
      }
    },

    /**
     * 佣兵名牌 chess_item_5_15_e：每有**一种**激活的盟约：攻击力 +atk、生命上限 +hp（同值），最多 max_layer(8) 种。
     */
    chess_item_5_15_e(battle, u, rec, S) {
      const p = bp(rec, BB.merc);
      if (!p) return;
      const atk = num(p.atk, 0);
      const hp = num(p.hp, 0);
      const cap = Math.max(0, Math.floor(num(p.max_layer, 0)));
      if (!(cap > 0) || (!(atk > 0) && !(hp > 0))) return;
      const apply = () => {
        const ps = battle.getPlayer && battle.getPlayer(u.ownerId);
        const bonds = (ps && ps.bonds) || {};
        let n = 0;
        for (const b of Object.values(bonds)) if (b && b.active) n++;
        n = Math.min(cap, n);
        S.stat('merc', directMods({ atk: atk * n, hp: hp * n }));
      };
      apply();
      S.on('layerGain', (c) => { if (c && c.playerId === u.ownerId) battle.after(0, apply); });
      S.on('deploy', (c) => { if (c && c.unit === u) battle.after(0, apply); });
    },

    /**
     * 瓶装烈性反应 chess_item_5_10_e：对处于**元素爆发**状态的敌人造成的伤害 ×damage_scale（1.3 / 1.5）。
     *
     * 「元素爆发」在引擎里的既有表达 = 爆发冷却 buff（flags.burstLock，键 `<el>Burst`）+ 正在结算的 `burstPending`
     * （damage.js 的 burstLocked 就是读这两处）。[ASSUMED] K 里没有直接暴露 burstLocked，这里读同样的两个字段。
     */
    chess_item_5_10_e(battle, u, rec, S) {
      const p = bp(rec, BB.reaction);
      if (!p) return;
      const scale = num(p.damage_scale, 1);
      if (!(scale > 1)) return;
      S.on('hit', (c) => {
        if (!c || c.source !== u || isProc(c.dmg) || !c.dmg) return;
        const t = c.target;
        if (!t || t.side !== 'enemy') return;
        const burst = !!(t.s && t.s.flags && t.s.flags.burstLock) || !!(t.burstPending && Object.keys(t.burstPending).length);
        if (!burst) return;
        c.dmg.mul = num(c.dmg.mul, 1) * scale;
      });
    },
  };
}
