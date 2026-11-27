// server/sim/battle/bodies.js — Battle methods: 不带部署位的身体（body-mobile allies）。
//
// 官方 act3 的盟约召唤物（【莱塔尼亚】的“一个小节”/“一个乐部”，enemy_9025_aclts / enemy_9026_acltm）与部署位上的干员不同：
// 它们从召唤点走出来、贴着敌人走、按身体接触阻挡，**却不占部署位**（业主 2026-11-11 第七轮：「他们应该可以在同一个格子，
// 然后移动逻辑表现不一样」）。参照实现把这类单位直接塞进 _occ（regimen.js spawnBondCreature 写占位表那几行），代价是同格
// 不能共存、部署位被召唤物长期占死；这里给它们一条自己的通道：
//
//   * _occ（部署占位表）只写“可部署位”的占用者 —— 干员、token、device、待再部署的倒地干员。body-mobile 单位不写。
//   * _bodies 是它们的注册表，逐格推进位置（bodyMove），阻挡走 bodyBlock（同一条官方接触判定 BLOCK_RADIUS_SQ.ground，
//     但中心取实时坐标而不是格心 —— 它们一直在两格之间走）。
//   * 被它们挡住的敌人照常走引擎的 blockedBy / blocking，所以索敌（blockedTargets）、容量释放（enforceBlockCapacity）、
//     隐匿开关（_stealthSwitch）全部与干员一致，不需要例外。
//   * 死亡 / 退场走 bodyRelease：清 _bodies 与 _occ（万一同格写过）、放掉被挡的敌人。
//
// 判据只有 unit.bodyMobile 一个布尔。普通 token / device 永远是 false，所以除了本文件之外没有任何路径会碰到 _bodies。
// Installed on Battle.prototype by server/sim/Battle.js (a method container: never instantiated; `this` is the battle).

import { COLS, BLOCK_RADIUS_SQ } from '../constants.js';
import { normDir } from '../dir.js';
import { normalizeToken } from '../simdata.js';
import { unitInfo } from '../snapshot.js';

export class BattleBodies {
  /**
   * 把一个已部署的召唤物登记成 body-mobile：它不占部署位、按身体接触阻挡、可自由走位。
   * tileR / tileC 同步成它的实时坐标（它们不是“部署在哪一格”，而是“现在站在哪”）。
   * @param {any} unit 已经是 alive + deployed 的 ally
   * @returns {any} unit
   */
  registerBody(unit) {
    if (!unit || unit.side !== 'ally') return null;
    unit.bodyMobile = true;
    const k = unit.tileR * COLS + unit.tileC;
    // 同格已经有部署位占用者：留着不动（body-mobile 就是要在同一格上叠着走）
    if (this._occ[k] === unit) this._occ[k] = null;
    if (!this._bodies.includes(unit)) this._bodies.push(unit);
    return unit;
  }

  /** 把一个 body-mobile 召唤物挪到 (x, y)（浮点，两格之间也算）：同步格坐标与射程。 */
  bodyMove(unit, x, y) {
    if (!unit || !unit.bodyMobile) return false;
    unit.x = x; unit.y = y;
    const r = Math.round(y), c = Math.round(x);
    const moved = r !== unit.tileR || c !== unit.tileC;
    if (!moved) return false;
    if (!this.grid.inRect(r, c)) return false;
    unit.tileR = r; unit.tileC = c;
    this._refreshRange(unit);
    return true;
  }

  /**
   * 按身体接触挡人：与 _checkBlock 同一条官方规则（BLOCK_RADIUS_SQ.ground，PRTS 游戏数据基础 §阻挡半径），
   * 但中心取召唤物的实时坐标 (x, y)。每 tick 跑一次即可。
   * 释放（死亡、容量下降）仍由 ai.js enforceBlockCapacity 与 releaseBlocked 走。
   */
  bodyBlock(unit) {
    if (!unit || !unit.bodyMobile || !unit.alive || !unit.deployed || unit.hidden) return 0;
    // 晕眩 / 沉睡的召唤物挡不住人（与干员同一条：SIM.md §3 stun 行「a stunned operator blocks nothing」）
    if (unit.s.flags.stun || unit.s.flags.sleep) { this.releaseBlocked(unit); return 0; }
    // 已经挡不住的那些先放掉（敌人被位移、召唤物被推走、容量下降）
    for (const e of unit.blocking.slice()) {
      const dx = e.x - unit.x, dy = e.y - unit.y;
      const far = !e.alive || e.hidden || e.blockedBy !== unit || dx * dx + dy * dy >= BLOCK_RADIUS_SQ.ground;
      if (!far) continue;
      const i = unit.blocking.indexOf(e);
      if (i >= 0) unit.blocking.splice(i, 1);
      if (e.blockedBy === unit) { e.blockedBy = null; this._stealthSwitch(e); }
    }
    let added = 0;
    for (const e of this.enemies) {
      if (!e.alive || e.hidden || e.blockedBy) continue;
      const f = e.s.flags;
      if (f.unblockable || f.levitate || f.fear || f.sleep) continue;
      if (!this._blockerFor(unit, e, e.blockWeight ?? 1)) continue;
      const r2 = e.isFlying ? BLOCK_RADIUS_SQ.fly : BLOCK_RADIUS_SQ.ground;
      const dx = e.x - unit.x, dy = e.y - unit.y;
      if (dx * dx + dy * dy >= r2) continue;
      e.blockedBy = unit;
      unit.blocking.push(e);
      e.moving = false;
      added++;
      if (this._hooks.blocked) this.emit('blocked', { blocker: unit, enemy: e });
    }
    return added;
  }

  /**
   * 生成一个**不必落在空格**的 body-mobile 我方单位（官方盟约召唤物的出场通道）。spawnToken 要求「目标格没有活着的
   * 部署位占用者」，而 body-mobile 本来就可以和干员同格；这里绕开部署占位表，直接把身体放到 (x, y)：
   * 建 ally → _setupUnit（kit / profile / skill）→ 标记 alive+deployed → 登记 _bodies → 广播 spawn / deploy。
   * 不写 _occ，不计 deploySeq 的重部署语义之外的任何东西（deploySeq 只用来给索敌排队，与干员一致）。
   * @param {any} owner 拥有者（干员或 playerId）
   * @param {string} tokenId 形如 enemy_9025_aclts
   * @param {number} row @param {number} col 落点格（格心）
   * @param {{ def?: any, kit?: any, dir?: any, anySource?: boolean }} opts
   * @returns {any} unit | null
   */
  spawnBody(owner, tokenId, row, col, opts = {}) {
    const ownerUnit = owner && typeof owner === 'object' ? owner : null;
    const pid = ownerUnit ? ownerUnit.ownerId : owner;
    const ps = this.getPlayer(pid) ?? (ownerUnit ? ownerUnit.player : null);
    const def = opts.def ? normalizeToken(tokenId, opts.def) : this._tokenDef(tokenId, ownerUnit, null);
    if (!def) { this.log('unknown body ' + tokenId); return null; }
    if (!Number.isInteger(row) || !Number.isInteger(col) || !this.grid.inRect(row, col)) return null;
    if (this.downOn(row, col)) return null;
    const dir = opts.dir != null ? normDir(opts.dir) : ownerUnit ? ownerUnit.dir : ps ? ps.dir : 'RIGHT';
    const u = this._makeAlly(ps, def, 'token', row, col, { ownerUnit, dir });
    this._setupUnit(u, opts.kit ?? null);
    u.alive = true;
    u.deployed = true;
    u.removed = false;
    u.hidden = false;
    u.ground = this.grid.isLow(row, col) && !this._elevated?.has(row * COLS + col);
    // 面板的移动速度要落到单位上（_makeAlly 给盟友的 base.moveSpeed 是 0：干员不走位，走位是内容自己驱动的）
    const speed = Number(def.stats && def.stats.moveSpeed);
    if (Number.isFinite(speed) && speed > 0) u.base.moveSpeed = speed;
    u.hp = u.s.maxHp;
    u.markDirty();
    u.deploySeq = ++this._deploySeq;
    u.aggroSeq = u.deploySeq;
    u.deployedAt = this.time;
    this.registerBody(u);
    this._refreshRange(u);
    this._ev(['spawn', unitInfo(u)]);
    this._ev(['deploy', u.id]);
    if (this._hooks.deploy) this.emit('deploy', { unit: u, initial: false });
    return u;
  }

  /** 一个 body-mobile 单位离场（阵亡 / 退场）：注销、清占位、放掉被挡的敌人。 */
  bodyRelease(unit) {
    if (!unit) return;
    const i = this._bodies.indexOf(unit);
    if (i >= 0) this._bodies.splice(i, 1);
    const k = unit.tileR * COLS + unit.tileC;
    if (this._occ[k] === unit) this._occ[k] = null;
    this.releaseBlocked(unit);
    unit.bodyMobile = false;
  }

  /** 场上的 body-mobile 单位。 */
  bodies(aliveOnly = true) {
    if (!aliveOnly) return this._bodies.slice();
    return this._bodies.filter((u) => u.alive && u.deployed && !u.removed);
  }
}
