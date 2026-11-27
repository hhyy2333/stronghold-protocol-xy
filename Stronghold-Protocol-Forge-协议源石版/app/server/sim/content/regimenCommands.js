// server/sim/content/regimenCommands.js — 策略指令的战斗侧（official act3「策略技能的主动使用」）。
//
// 备战侧（server/match/regimenCommands.js）已经把每个指令落到 player.battleInput.regimenCommands：
//   { effectId, marks: [{ id, type, effectId, bb, bbStr, uid?, row?, col?, itemId?, replacement? }] }
// 本文件只做一件事：把每条 mark 装成战斗内的钩子。**它不改任何备战状态**，也不碰其它玩家的输入 ——
// 没有指令的策略 / 玩家，这里一行都不跑（`ps.input.regimenCommands` 不存在就 continue），
// 所以加指令系统以前的所有对局在这个文件里都是空操作。
//
// 七类 mark（与备战侧 commandPlan 的标记分支一一对应）：
//   eff_band12  意志鼓舞  战斗开始时立即击倒并复活，另给 max_respawn_cnt 次额外复活
//   eff_band17  药枚实验  每次攻击 prob 概率得 1 层护盾（最多 1 层）
//   eff_band18  药枚实验-2级 同上，prob 更高（由数据给）
//   eff_band19  溃心领域  首个经过该地块的敌人获得恐惧，持续 fear 秒
//   eff_band22  消解空间  首次受伤时击倒，并召唤整备区最右侧干员（replacement）
//   eff_band14  全场聚焦  战斗开始时该干员变为精锐（等级 / 属性按精锐记录）
//   eff_band24  电气化！  战斗开始时给场上每个还有空装备位的干员临时挂上这件装备
//   skill_layer_limit_grow_round  坚雷 正直教官  该干员的盟约叠层上限 +回合数
// 另有一条不是 tag 而是 type 的：skill_add_pos_effect_enemy（寻宝人 宝藏探机）—— 在地块上放一个可被敌人踩掉的
// 「模拟宝藏」，战斗结束还在则给钱。

import * as S from './support/index.js';
import { addShieldLayer, installItem } from './items/battle.js';

const n = S.num;

/**
 * 一条 mark 的完整参数：mark 自己的 bb / bbStr，加上它 tag 指向的那条效果记录的黑板。
 * 官方把「选谁」写在策略自己的效果里、把「做成什么」写在被 tag 的效果里，两边都要读。
 */
function paramsOf(mark) {
  const tag = mark?.bbStr?.tag ?? mark?.bb?.tag ?? null;
  const rec = tag ? S.effectRecord(tag) : null;
  const buff = rec ? (S.buffsOf(rec)[0] || null) : null;
  // **buff 的 key 必须一起带上**：它决定这条指令在战斗里走哪个分支（auto_chess_battle_chess_upgrade /
  // act3autochess_band12_buff …）。buffsOf 返回的是 { key, bbKey, p }，只有 `p` 里没有 key ——
  // 早先只取 `p`，于是 key 回退成 mark.effectId（aceffect_band_*），所有标记类指令都不匹配、静默无效
  // （2026-11-12 业主实测「用大嘴莫布的技能后没有精锐」）。
  const p = buff ? { key: buff.key, ...buff.p } : null;
  return p ? { ...mark.bb, ...mark.bbStr, ...p } : { ...(mark?.bb || {}), ...(mark?.bbStr || {}) };
}

/** 当前玩家在战斗里对应的 PlayerState（battle.players 里的 `ps`）。 */
function battlePlayer(b, mark) {
  return b.players.find((ps) => ps.playerId === mark.playerId) || null;
}

/** 击倒并立刻原地复活（官方「立即击倒并复活」）。 */
function revive(b, unit) {
  if (!unit || unit.alive || unit.removed) return false;
  return b.redeploy(unit, { free: true });
}

/**
 * 装一个玩家 / 一条 mark。每条各自 try/catch：一条指令出错不影响别的指令，也不影响这场战斗。
 */
function installMark(b, ps, mark) {
  const p = paramsOf(mark);
  const unit = mark.uid ? ps.units.find((u) => u.kind === 'op' && u.uid === mark.uid) : null;
  const key = p.key || mark.effectId;

  if (key === 'act3autochess_band12_buff' && unit) {
    // 意志鼓舞：开场先击倒再复活（start_dead），此后 max_respawn_cnt 次被击倒都免费原地复活
    let left = n(p.max_respawn_cnt, 2);
    let opening = false;
    b.on('battleStart', () => {
      if (!n(p.start_dead, 0) || !unit.alive) return;
      opening = true;
      b.kill(unit);
      opening = false;
      revive(b, unit);
    }, { priority: -10, once: true });
    b.on('death', (c) => {
      if (opening || c.unit !== unit || c.reason !== 'killed' || unit.alive || left <= 0) return;
      left--;
      revive(b, unit);
    }, { priority: 20 });
    return;
  }

  if (key === 'act1autochess_band17_buff' && unit) {
    // 药枚实验：每次攻击有 prob 概率得 1 层护盾（最多 1 层）
    b.on('attack', (c) => {
      if (c.attacker !== unit) return;
      if (b.rng() >= n(p.prob, 0)) return;
      addShieldLayer(b, unit, 'regimenCommand:shield', 1);
    });
    return;
  }

  if (key === 'act3autochess_band22_buff' && unit) {
    // 消解空间：首次受到伤害时击倒自己，并召唤整备区最右侧干员
    let used = false;
    b.on('damaged', (c) => {
      if (used || c.target !== unit || !(c.amount > 0)) return;
      used = true;
      if (unit.alive) b.kill(unit, c.source);
      const rep = mark.replacement;
      if (!rep || unit.removed) return;
      const ally = b.spawnFromReserve ? b.spawnFromReserve(ps, rep) : null;
      if (ally) b.emit('deploy', { unit: ally, source: 'regimenCommand' });
    });
    return;
  }

  if (key === 'act3autochess_band19_buff') {
    // 溃心领域：战斗开始后首个经过该地块的敌人获得恐惧
    const [r, c] = b.mapTile(ps, n(mark.row), n(mark.col));
    const fear = n(p.fear, 3);
    let fired = false;
    b.every(0.1, () => {
      if (fired) return;
      const e = b.enemies.find((t) => t.alive && t.row === r && t.col === c);
      if (!e) return;
      fired = true;
      b.applyStatus(e, 'fear', { duration: fear });
    });
    return;
  }

  if (key === 'auto_chess_battle_chess_upgrade' && unit) {
    // 大嘴莫布 全场聚焦：「下次战斗开始时变为精锐干员，持续至战斗结束」。
    //
    // 不能只写一个标记：数值 / 技能 / 天赋 / 特质都是建场时按普通形态那条 def 烘出来的，要做的是**整条记录换掉**
    // （与 battle/players.js syncUnitLoadout 同一条路）。2026-11-12 业主实测「用大嘴莫布的技能后没有精锐」，
    // 根因是 mark 参数没带 buff key、且 goldenId 取不到 —— 两处都已修（paramsOf 带上 key；下面用 defId 取记录）。
    b.on('battleStart', () => {
      if (unit.golden) return;
      // 精锐 id：chess 记录上的 goldenId，取不到就按 _a → _b 的命名规律。
      // 战斗里的 data 是**按局视图**，unit.def.baseId 不保证有，所以以 defId 为准。
      const baseId = unit.defId || unit.def?.id || null;
      if (!baseId) return;
      // 精锐 id 的来源在三处都不可靠：S.chessRecord 在按局视图里可能查不到、b.data.getChess 返回的是 **def**
      // （没有 goldenId 字段）、unit.def.baseId 也可能为空。**命名规律**才是这里唯一稳定的判据：
      // 本引擎的棋子 id 一律是 <前缀>_a（普通）/ _b（精锐），且 getChess 会拒绝不存在的 id。
      const alt = baseId.replace(/_a$/, '_b');
      const goldenId = alt !== baseId && b.data?.getChess?.(alt) ? alt : null;
      if (!goldenId) return;
      const lo = unit.def?.loadout ?? {};
      const def = b.data?.getChess?.(goldenId, { skillIndex: lo.skillIndex ?? null, moduleId: lo.moduleId ?? null })
        ?? b.data?.getChess?.(goldenId)
        ?? null;
      if (!def) return;
      // 1) 换身份
      unit.def = def;
      unit.defId = def.id;
      unit.name = def.name;
      unit.golden = true;
      // 2) 重装配技能 / 天赋 / 特质（_setupUnit 按新 def 重算；它可能顺带重写 base，所以放第 3 步之前）
      try {
        if (typeof b._setupUnit === 'function') b._setupUnit(unit, null);
      } catch (e) {
        b.logger?.error?.('[command] 全场聚焦 精锐化失败', e && e.message);
      }
      // 3) 写基础属性（与 _makeAlly 那一组逐项对应）—— 放在 _setupUnit 之后才不会被它盖回去
      const st = def.stats;
      unit.rangeGrid = def.rangeGrid;
      Object.assign(unit.base, {
        maxHp: st.maxHp, atk: st.atk, def: st.def, res: st.res, aspd: st.aspd, bat: st.bat,
        blockCnt: st.blockCnt, spRecovery: st.spRecovery, tauntLevel: st.tauntLevel,
        massLevel: st.massLevel, hpRecoveryPerSec: st.hpRecoveryPerSec, cost: st.cost, respawnTime: st.respawnTime,
      });
      // 4) 精锐形态生命上限更高：整条记录换掉，不保留残血
      unit.hp = unit.s.maxHp;
      unit.markDirty?.();
      // 5) **重发 spawn**：客户端在部署时就收到了「普通形态」的快照并据此建好了 UnitView（模型 / 立绘 / 精锐标记），
      //    battleStart 晚于那次 spawn —— 只改服务端的 def，客户端不会重画，于是「用完还是普通干员」。
      //    重发一条 spawn 让渲染层用新记录重建（render/app.js 的 spawn 分支认 golden / spine / maxHp）。
      try {
        const info = typeof b._unitInfo === 'function' ? b._unitInfo(unit) : null;
        if (info) b._ev?.(['spawn', info]);
        else {
          // 兜底：直接按快照形状发（与 server/sim/snapshot.js unitInfo 同字段）
          b._ev?.(['spawn', {
            id: unit.id, uid: unit.uid, kind: unit.kind, side: unit.side, defId: unit.defId,
            name: unit.name, golden: true, tier: unit.def?.tier,
            spine: unit.def?.spine ?? unit.def?.charId ?? unit.defId,
            avatar: unit.def?.avatar ?? unit.def?.charId ?? unit.defId,
            x: unit.x, y: unit.y, facing: unit.facing, dir: unit.dir,
            maxHp: Math.max(1, Math.round(unit.s.maxHp)),
          }]);
        }
      } catch { /* 渲染层自会按下一次快照纠正 */ }
      b.addBuff(unit, { key: 'regimenCommand:focus', persist: true, flags: {} });
    }, { priority: -5, once: true });
    return;
  }

  if (key === 'auto_chess_battle_give_all_equip' && mark.itemId) {
    // 电气化！：战斗开始时，场上每个还有空装备位的干员临时获得这件装备，直到战斗结束
    b.on('battleStart', () => {
      for (const u of ps.units) {
        if (u.kind !== 'op' || !u.alive) continue;
        // 装备位上限：官方 equipPerChess（本局的 GameData 给），与备战侧 equipCap() 同一个数
        if (u.items.length >= (S.gameData()?.equipPerChess ?? 2)) continue;
        u.items.push(mark.itemId);
        installItem(b, u, mark.itemId, { lent: true });
      }
    }, { priority: -5, once: true });
    return;
  }

  if (mark.type === 'skill_layer_limit_grow_round' && unit) {
    // 坚雷 正直教官：该干员的盟约叠层上限 + 当前回合数
    b.on('battleStart', () => {
      const store = S.battleStore(b, 'regimen:layerCaps', () => new Map());
      const cur = store.get(unit.uid) ?? Infinity;
      store.set(unit.uid, cur + Math.max(0, n(b.round)));
    }, { priority: -5, once: true });
    return;
  }

  if (mark.type === 'skill_add_pos_effect_enemy') {
    // 寻宝人 宝藏探机：地块上放一个「模拟宝藏」，没被踩掉就在战斗结束时给钱
    const enemyKey = p.enemy_id ?? p.enemy_key ?? mark.bbStr?.enemy_id ?? null;
    if (enemyKey !== 'enemy_9038_achest') return;
    const [r, c] = b.mapTile(ps, n(mark.row), n(mark.col));
    let consumed = false;
    let device = null;
    b.on('battleStart', () => {
      device = b.spawnDevice('enemy_9038_achest', r, c, { hp: 100, blockCnt: 0, name: '“模拟宝藏”' });
      if (device) b.addBuff(device, { key: 'regimenCommand:treasure', persist: true, flags: { invulnerable: true, untargetable: true } });
    }, { priority: -5, once: true });
    b.every(0.1, () => {
      if (consumed || !device) return;
      const hit = b.enemies.some((e) => e.alive && e.row === r && e.col === c);
      if (!hit) return;
      consumed = true;
      b.retreat(device, { permanent: true, reason: 'treasureTouched' });
      const pp = b._pp?.(ps.playerId);
      if (pp) (pp.consumedTreasures ??= []).push(String(mark.id));
    });
    b.on('battleEnd', () => {
      if (!consumed && device) b.addCoins(ps.playerId, n(p.coin, 1));
    }, { once: true });
  }
}

/**
 * 装到一局战斗里（content/index.js 的 install(battle) 调它）。
 * @param {any} battle
 */
export function install(battle) {
  for (const ps of battle.players) {
    const input = ps.input?.regimenCommands;
    if (!input || !Array.isArray(input.marks) || !input.marks.length) continue;
    for (const mark of input.marks) {
      try {
        installMark(battle, ps, mark);
      } catch (e) {
        battle.logger?.error?.(`[command] ${mark.type || mark.effectId} install failed`, e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e);
      }
    }
  }
}