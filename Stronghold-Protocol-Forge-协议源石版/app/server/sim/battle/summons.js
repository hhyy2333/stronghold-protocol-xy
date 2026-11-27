// server/sim/battle/summons.js — Battle methods: summons and devices: the token def of an owner's loadout, whether its
// skill produces a token, spawnToken, spawnDevice, spawnFromReserve (整备区 → 战场: the official act3 「召唤整备区最右侧
// 干员」 channel, used by 策略指令【消解空间】 and by 【卡西米尔】6 人档的换人) and the stage devices (crates, platforms)
// placed at the start.
// Installed on Battle.prototype by server/sim/Battle.js (a method container: never instantiated; `this` is the battle).

import { COLS, OBSTACLE_DEVICES } from '../constants.js';
import { normDir } from '../dir.js';
import { SkillRuntime } from '../skills.js';
import { unitInfo } from '../snapshot.js';
import { normalizeToken } from '../simdata.js';
import { isPotential } from '../../../shared/potential.js';
import { fin } from './util.js';

export class BattleSummons {
  /**
   * Token def of `tokenId` as `owner` (an ally unit: its chess + selected skill / module; or a chess id) summons it —
   * the def spawnToken uses. For content that reads summon stats / skill blackboards: exact in a multi-player field
   * where two players give the same chess different loadouts (an id-only `data.getToken(id, chessId)` is not).
   */
  tokenDef(tokenId, owner = null) {
    return this._tokenDef(tokenId, owner, null);
  }

  /**
   * Whether an operator's selected skill / module produces `tokenId` (DESIGN §16, DATA.md §14 `sources`): false only
   * when the owner's own tokens.json variant says so (`sources` without 'skill' / 'talent' — e.g. 琳琅诗怀雅 S1/S3 make
   * no 香槟炸弹, 赫默 S1 no 医疗探机); true when the data does not tell (no owner variant, inline defs, tokens of
   * other chess).
   */
  producesToken(owner, tokenId, def = null) {
    if (!owner || typeof owner !== 'object' || owner.kind !== 'op') return true;
    const d = def ?? this.tokenDef(tokenId, owner);
    const src = d && Array.isArray(d.sources) ? d.sources : null;
    if (!src || src.includes('skill') || src.includes('talent')) return true;
    const vs = this.data.rawToken?.(tokenId)?.variants;
    const id = String(owner.def?.tokenOwner ?? owner.defId ?? ''); // a 自选 piece's variants are keyed by its owner form
    return !(vs && typeof vs === 'object' && (vs[id] || vs[id.replace(/_b$/, '_a')]));
  }

  /**
   * Spawn (and deploy) a token. `owner` = ally unit or playerId. Returns the token unit or null. The def is the owner's
   * variant for its selected skill / module (`opts.def` = an inline def instead). While an operator runs a NON-default
   * skill, a summon that skill does not produce (producesToken) is refused unless `opts.anySource`: hand-authored kit
   * install hooks are written for the default skill and run under every skill (琳琅诗怀雅 S1/S3 would drop 香槟炸弹);
   * under the default skill the kit stays the authority.
   */
  spawnToken(owner, tokenId, row, col, opts = {}) {
    // 莱塔尼亚召唤物：连续坐标走位、不占部署位、允许和别人同格（docs: bonds/lethania.js）。
    // 只在 opts.lethaniaPursuit 为真时走这套；其余 token 的字节与行为不变。
    const lethaniaPursuit = opts.lethaniaPursuit === true;
    const position = opts.position;
    if (lethaniaPursuit && (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y))) return null;
    const ownerUnit = owner && typeof owner === 'object' ? owner : null;
    const pid = ownerUnit ? ownerUnit.ownerId : owner;
    const ps = this.getPlayer(pid) ?? (ownerUnit ? ownerUnit.player : null);
    const def = opts.def ? normalizeToken(tokenId, opts.def) : this._tokenDef(tokenId, ownerUnit, null);
    if (!def) { this.log(`unknown token ${tokenId}`); return null; }
    if (!opts.def && !opts.anySource && ownerUnit && ownerUnit.def?.loadout?.skillIsDefault === false && !this.producesToken(ownerUnit, tokenId, def)) {
      this.log(`${ownerUnit.defId} (skill ${ownerUnit.def?.loadout?.skillIndex ?? '?'}) does not produce ${tokenId}`);
      return null;
    }
    if (!Number.isInteger(row) || !Number.isInteger(col) || !this.grid.inRect(row, col)) return null;
    const occ = this._occ[row * COLS + col];
    // 追击型召唤物不占位：死亡格上可能正站着干员 / 另一个召唤物 / 倒地单位
    if (!lethaniaPursuit && occ && occ.alive && !opts.force) return null;
    const dir = opts.dir != null ? normDir(opts.dir) : opts.facing != null ? normDir(opts.facing) : ownerUnit ? ownerUnit.dir : ps ? ps.dir : 'RIGHT';
    const u = this._makeAlly(ps, def, 'token', row, col, { ownerUnit, dir });
    if (lethaniaPursuit) { u.mem.lethaniaPursuit = true; this._lethaniaPursuers = true; }
    if (opts.stats) for (const [k, v] of Object.entries(opts.stats)) if (Number.isFinite(v)) u.base[k] = v;
    this._setupUnit(u, opts.kit ?? null);
    if (opts.untargetable) this.addBuff(u, { key: 'trait:untargetable', flags: { untargetable: true }, persist: true, allowDead: true });
    if (!this._deploy(u, { initial: false, preBattleAggroSeq: opts.preBattleAggroSeq,
      ...(lethaniaPursuit ? { mobilePosition: position } : {}) })) {
      // tile still busy (a unit stands there even with `force`): drop the half-built token and its hooks
      u.removed = true;
      this.offOwner(u);
      return null;
    }
    if (opts.hp != null && Number.isFinite(Number(opts.hp))) u.hp = Math.max(1, Math.min(u.s.maxHp, Number(opts.hp)));
    if (opts.duration > 0 && Number.isFinite(Number(opts.duration))) this.after(Number(opts.duration), () => { if (u.alive) this.retreat(u, { reason: 'expired', permanent: true }); }, { owner: u });
    return u;
  }

  /**
   * Spawn a stage device (e.g. crates). opts: { hp, obstacle, obstacleKind, blockCnt, name, def, res, atk, bat, aspd }.
   * An `obstacle` device is an obstacle-like tile by default (`obstacleKind` 'crate': enemies route around it at cost
   * 1000 and, when it is the only way, walk into it, get blocked by it and break it — research 08 §3.1); 'block' makes
   * the tile impassable.
   */
  spawnDevice(key, row, col, opts = {}) {
    // Devices are ally-side units on a field tile: never outside the rect, never on top of a living unit or of a
    // knocked-out operator (downOn).
    if (!Number.isInteger(row) || !Number.isInteger(col) || !this.grid.inRect(row, col)) return null;
    const occ = this._occ[row * COLS + col];
    if (occ && occ.alive) return null;
    if (this.downOn(row, col)) return null;
    const hp = fin(opts.hp, 100);
    const bat = fin(opts.bat, 1), aspd = fin(opts.aspd, 100);
    const def = {
      type: 'device', id: key, baseId: key, name: opts.name ?? key, tier: 0, golden: false, profession: 'DEVICE', subProf: null,
      stats: { maxHp: hp > 0 ? hp : 100, atk: Math.max(0, fin(opts.atk, 0)), def: Math.max(0, fin(opts.def, 0)), res: Math.min(100, Math.max(0, fin(opts.res, 0))), aspd: aspd > 0 ? aspd : 100, bat: bat > 0 ? bat : 1, blockCnt: Math.max(0, fin(opts.blockCnt, 99)), cost: 0, respawnTime: 0, spRecovery: 0, tauntLevel: -1, massLevel: 0, hpRecoveryPerSec: 0 },
      rangeGrid: [[0, 0]], skill: null, talents: [], spine: key, avatar: key,
    };
    const u = this._makeAlly(null, def, 'device', row, col, opts.dir != null ? { dir: opts.dir } : {});
    u.ownerId = null;
    u.kit = {};
    u.profile = { noAttack: true, maxTargets: 0 };
    u.skill = new SkillRuntime(this, u, null, null, {});
    u.obstacle = !!opts.obstacle;
    u.obstacleKind = opts.obstacleKind === 'block' ? 'block' : 'crate';
    u.alive = true;
    u.deployed = true;
    u.ground = true;
    u.markDirty();
    u.hp = u.s.maxHp;
    u.deploySeq = ++this._deploySeq;
    u.aggroSeq = u.deploySeq;
    u.deployedAt = this.time;
    u.rangeKeys = [];
    this._occ[row * COLS + col] = u;
    if (u.obstacle) this.grid.setObstacle(row, col, true, u.obstacleKind);
    this._ev(['spawn', unitInfo(u)]);
    if (this._hooks.deploy) this.emit('deploy', { unit: u, initial: !this.started });
    return u;
  }

  // =============================================================================================================
  // 整备区 → 战场

  /**
   * 从**整备区**（玩家手牌 / bench）召一名干员上场。官方 act3 有两处「召唤整备区最右侧干员」，共用这一条通道：
   *   ① 策略指令【消解空间】act3autochess_band22_buff（server/sim/content/regimenCommands.js 的
   *      `b.spawnFromReserve ? b.spawnFromReserve(ps, rep) : null` —— 在本方法落地之前那个三元永远走 null 分支，
   *      指令只击倒、不召唤，「召唤整备区最右侧干员」半句是空的）；
   *   ② 【卡西米尔】6 人档「地面干员被击倒时离场，并召唤整备区最右侧的【卡西米尔】干员上场」
   *      （server/sim/content/bonds/core.js installKazimierz）。
   *
   * **整备区从哪来**：备战侧把整备区的顺序随 PlayerBattleInput 送进来 —— `players[].reserve`（数组，**左→右**，
   * 与 ps.hand 的下标顺序一致；空位不占项）。每一项是一份 **PlayerBattleInput.units[] 同形的干员条目**：
   * `{ uid, chessId, dir, items?, skillIndex?, moduleId?, standIn?, diy?, potential?, moduleLevel?, itemState?, bonds? }`。
   * 这正是 server/match/regimenCommands.js 给【消解空间】拼的 `mark.replacement` 那份形状，所以那条调用不需要
   * 第二份适配层。【卡西米尔】自己从 `ps.input.reserve`（别名 bench / handReserve）里取最右侧一项交进来。
   * 战斗侧不碰备战状态：把整备区里的这一位划掉是备战侧的账。
   *
   * 落点（三选一，按优先级）：
   *   * `row` / `col` 两个整数 = 这一格（调用方已确认它空出来，例如刚离场的那名干员的格子）；
   *   * `opts.tile` = `[r, c]`；
   *   * 都没有 ⇒ 在这名玩家自己的棋盘上按**确定性**顺序找第一格能站的地方（_reserveTileFor）。
   *
   * 返回上场的那名干员（`deploy` 钩子已发，`initial: false`），或 null（记录不存在 / 没有能站的格 / 落点被占）。
   *
   * @param {any} playerId PlayerState（`players[]` 里的 ps）或 playerId
   * @param {any} spec 整备区条目（见上）；也接受一个裸 chessId 字符串
   * @param {number|null} [row] 上场格子的行
   * @param {number|null} [col] 上场格子的列
   * @param {{ tile?: number[]|null, force?: boolean, dir?: string }} [opts]
   */
  spawnFromReserve(playerId, spec = null, row = null, col = null, opts = {}) {
    const ps = playerId && typeof playerId === 'object' ? playerId : this.getPlayer(playerId);
    const entry = spec && typeof spec === 'object' ? spec : (typeof spec === 'string' ? { chessId: spec } : null);
    const chessId = entry ? (entry.chessId ?? entry.id ?? null) : null;
    if (typeof chessId !== 'string' || !chessId) return null;
    // 干员条目 → 这一场的那份 def（技能 / 模组 / 补位 / 自选 / 潜能 / 3 级模组：battle/players.js _createAllyFromInput
    // 的同一条判据；只是落点由调用方给，所以不走那里 board → field 的映射）
    const lo = { skillIndex: entry.skillIndex ?? null, moduleId: entry.moduleId ?? null };
    if (entry.standIn === true) lo.standIn = true;
    if (entry.diy && typeof entry.diy === 'object') lo.diy = entry.diy;
    if (entry.standIn !== true && isPotential(entry.potential)) lo.potential = entry.potential;
    if (entry.moduleLevel === 3) lo.moduleLevel = 3;
    const def = this.data.getChess(chessId, lo);
    if (!def) { this.log(`unknown chess ${chessId} in the reserve`); return null; }
    const tile = Number.isInteger(row) && Number.isInteger(col) ? [row, col]
      : Array.isArray(opts.tile) && Number.isInteger(opts.tile[0]) && Number.isInteger(opts.tile[1]) ? [opts.tile[0], opts.tile[1]]
        : this._reserveTileFor(ps, def.position === 'RANGED');
    if (!tile) return null;
    const [r, c] = tile;
    if (!this.grid.inRect(r, c)) return null;
    const occ = this._occ[r * COLS + c];
    if (occ && occ.alive && !opts.force) return null;
    // "倒地干员所在地块视为可部署，但所有我方单位在此处的部署行为将被阻止"（PRTS 卫戍协议/帮助 §作战阶段 单位部署）——
    // 调用方要么先让倒地的那位真正离场（卡西米尔的替换就是先 retreat 再上场），要么换一格（_reserveTileFor 跳过了它们）
    if (this.downOn(r, c)) return null;
    const dir = normDir(opts.dir ?? entry.dir ?? (ps ? ps.dir : 'RIGHT'));
    const u = this._makeAlly(ps, def, 'op', r, c, { uid: Number.isInteger(entry.uid) ? entry.uid : null, dir });
    u.items = Array.isArray(entry.items) ? [...entry.items] : [];
    if (entry.itemState && typeof entry.itemState === 'object') u.itemState = { ...entry.itemState };
    if (Array.isArray(entry.bonds)) {
      const extra = entry.bonds.filter((b) => typeof b === 'string' && b);
      if (extra.length) u.extraBonds = Object.freeze(extra);
    }
    this._setupUnit(u);
    if (!this._deploy(u, { initial: false })) {
      // 落点在这一刻被抢了：拆掉半成品，别在 allyUnits 里留一个不生不死的干员
      u.removed = true;
      this.offOwner(u);
      return null;
    }
    u.carry = entry.carryState ?? null;
    return u;
  }

  /**
   * 这名玩家自己的棋盘上第一格能站的地方 —— 确定性顺序：**最下一行起往上、同一行从左往右**（玩家视角；镜像的
   * Final Assault 右半由 onOwnBoard 判，不另外镜像）。只考虑 rect 内、可站（grid.canStand，高台干员可以站高台格）、
   * 没有活着的单位、没有倒地干员、也不是别的待部署干员的保留格。找不到 ⇒ null。
   * @param {any} ps @param {boolean} ranged 这名干员的部署位（高台可以站高台格）
   * @returns {[number, number] | null}
   */
  _reserveTileFor(ps, ranged = false) {
    const R = this.rect;
    for (let r = R.r1; r >= R.r0; r--) {
      for (let c = R.c0; c <= R.c1; c++) {
        if (!this.onOwnBoard(ps, r, c)) continue;
        const occ = this._occ[r * COLS + c];
        if (occ && occ.alive) continue;
        if (this.downOn(r, c)) continue;
        if (this.isReservedTile(r, c)) continue;
        if (!this.grid.canStand(r, c, { ranged })) continue;
        return [r, c];
      }
    }
    return null;
  }

  _spawnStageDevices() {
    if (this.opts.devices === false) return;
    for (const d of this.stage.devices || []) {
      // data/stages.json `active` = present at match start (= not hidden in the 下半 level file: act1 m02 starts with no
      // crates, research 08 §3.3); research stages have no `active` ⇒ `hidden` decides.
      const act = d.raw && typeof d.raw.active === 'boolean' ? d.raw.active : !d.hidden && d.active !== false;
      if (!act) continue;
      if (d.role === 'platform' || d.role === 'mound') {
        // 射击台 / mounds [ASSUMED, research 08 §8 #1]: hard-block ground movement; an operator standing on one is elevated
        // (does not block) — the match lets ranged operators deploy there (deployTiles.rangedOnly).
        if (!this.grid.inRect(d.row, d.col)) continue;
        this.grid.setObstacle(d.row, d.col, true);
        (this._elevated ??= new Set()).add(d.row * COLS + d.col);
        continue;
      }
      const spec = OBSTACLE_DEVICES[d.key] ?? (d.role === 'crate' ? { hp: d.stats?.maxHp ?? 100, name: d.name } : null);
      if (!spec) continue;
      if (!this.grid.inRect(d.row, d.col)) continue;
      if (this._occ[d.row * COLS + d.col]) continue;
      this.spawnDevice(d.key, d.row, d.col, { hp: spec.hp, obstacle: true, name: spec.name });
    }
  }
}
