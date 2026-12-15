// server/sim/battle/players.js — Battle methods: players and units: board → field tiles and directions, ally creation
// from the PlayerBattleInput, token defs for an owner's loadout, and the kit / profile / skill setup of a unit.
// Installed on Battle.prototype by server/sim/Battle.js (a method container: never instantiated; `this` is the battle).

import { COLS } from '../constants.js';
import { GEO } from '../../../shared/constants.js';
import { stageRowOfBoard } from '../../../shared/layout.js';
import { Unit } from '../units.js';
import { normDir, mirrorDir } from '../dir.js';
import { SkillRuntime } from '../skills.js';
import { resolveProfile } from '../professions.js';
import { normalizeToken } from '../simdata.js';
import { isPotential, isCultivate } from '../../../shared/potential.js';
import { setupUnitKit, kitPackOf } from '../content/index.js';
import { installTraitAttackSpeed } from '../content/traitMods.js';
import { clone } from './util.js';

export class BattlePlayers {
  _addPlayer(p) {
    const bossLike = this.kind === 'boss' || this.kind === 'hidden';
    const side = p.side === 'R' ? 'R' : 'L';
    const mirror = bossLike && side === 'R';
    const ps = {
      playerId: p.playerId,
      seat: p.seat ?? this.players.length,
      side,
      colOffset: Number(p.colOffset) || 0,
      rowOffset: p.rowOffset,
      coords: p.coords ?? 'board',
      mirror,
      facing: mirror ? -1 : 1,
      // default direction of this player's units on this field (the FA right side is mirrored: RIGHT ↔ LEFT)
      dir: mirror ? 'LEFT' : 'RIGHT',
      half: mirror || (Number(p.colOffset) || 0) >= 8 ? 'R' : 'L',
      bonds: clone(p.bonds ?? {}),
      bandId: p.bandId ?? null,
      playerEffects: clone(p.playerEffects ?? []),
      lpForBoss: p.lpForBoss ?? null,
      dp: this.flags.dpInit,
      units: [],
      input: p,
    };
    this.players.push(ps);
    this._perPlayer[ps.playerId] = {
      // `killed` / `total` / `leaked` / `perfect` keep the official `counted` reading (DESIGN §5.1); `killedInTotal` /
      // `leakedInTotal` are the HUD capsule's counters of this player's own field (only enemies the round scheduled:
      // spawns.js `_queueSpawn` / `inTotal`, deploy.js), `resolved` is derived from them at result time.
      killed: 0, total: 0, leaked: [], perfect: true, killedInTotal: 0, leakedInTotal: 0,
      layerGains: {}, coins: 0, damageDealt: 0, bossDamage: 0, healingDone: 0, deaths: 0, unitsEnd: [], unitStats: [],
    };
    const late = [];
    for (const u of p.units ?? []) {
      try {
        const unit = this._createAllyFromInput(ps, u);
        if (unit && unit.kind === 'token' && !unit.ownerUnit && u.ownerUid != null) late.push([unit, u]);
      } catch (e) { this._internalError('createUnit', e); }
    }
    // a token piece listed before its owner (board order is top→bottom) is linked once every unit exists, and takes
    // the owner-level variant (elite owners: `_b` stats) of the owner's loadout (DESIGN §16)
    for (const [t, inp] of late) {
      const owner = ps.units.find((x) => x.kind === 'op' && x.uid === inp.ownerUid);
      if (!owner) continue;
      t.ownerUnit = owner;
      const def = inp.def ? null : this._tokenDef(inp.tokenId ?? inp.chessId, owner, null);
      if (!def || def === t.def) continue;
      const st = def.stats;
      t.def = def; t.defId = def.id; t.name = def.name; t.rangeGrid = def.rangeGrid;
      Object.assign(t.base, {
        maxHp: st.maxHp, atk: st.atk, def: st.def, res: st.res, aspd: st.aspd, bat: st.bat, blockCnt: st.blockCnt, spRecovery: st.spRecovery,
        tauntLevel: st.tauntLevel, massLevel: st.massLevel, hpRecoveryPerSec: st.hpRecoveryPerSec, cost: st.cost, respawnTime: st.respawnTime,
      });
      t.markDirty();
      t.hp = t.s.maxHp;
    }
  }

  /** Board → field tile for a player (see header). */
  mapTile(ps, row, col, abs = false) {
    if (abs || ps.coords === 'field') return [row, col];
    return this._boardTile(ps, row, col);
  }

  /**
   * Whether field tile (r, c) lies on player `ps`'s own board: the board region GEO.FIELD (rows 9–12, cols 2–10, the
   * tiles its pieces are deployed on) mapped onto this field — the 联防 right-hand helper's +8 columns, the boss field's
   * rows 2–5, the mirrored right half of a pair (whatever coordinates the player's input uses). Never the hand / 临时
   * 整备区 rows of a boss field (rows 0–1, inside BOSS_RECT) nor the other half of a 联防 or boss field. Automatic
   * redeployments and moves that must stay where the player could deploy read it (the 突袭 landing, bonds/addon/battle.js
   * raidTile; 乌尔比安's S3 【移动】, kits/ops/chess_char_5_05-ulpia.js). The 突袭 landing additionally admits the empty
   * deployment half in multiplayer boss/hidden battles only (§31.13); this method itself stays unchanged.
   */
  onOwnBoard(ps, r, c) {
    if (!ps) return false;
    let keys = ps._boardKeys;
    if (!keys) {
      keys = ps._boardKeys = new Set();
      for (let br = GEO.FIELD.r0; br <= GEO.FIELD.r1; br++) {
        for (let bc = GEO.FIELD.c0; bc <= GEO.FIELD.c1; bc++) { const [fr, fc] = this._boardTile(ps, br, bc); keys.add(fr * COLS + fc); }
      }
    }
    return keys.has(r * COLS + c);
  }

  /**
   * Whether field tile (r, c) lies on the board of a player standing on this field: onOwnBoard of one of `players`,
   * the players whose units this battle holds (a teammate eliminated before it or playing another field is not one).
   * Both halves on the two-helper 联防 field and on a Final Assault / Hidden Core pair field; the own half only for a
   * lone 联防 helper and on a solo boss field; never a boss field's hand / 临时整备区 rows. The 突袭 landing reads it
   * (bonds/addon/battle.js raidTile — the owner's decision of 2026-10-07, DESIGN §26.1), then separately admits the
   * empty deployment half in multiplayer boss/hidden battles only (§31.13); this general method is unchanged.
   *
   * 社群报告「协防时候突袭干员不能跳到队友的棋盘上」的落地：共享战场上逃逸的敌人是**跨两个半场**走的
   * （escaped_multi 从第 18 列进场往左走），所以左手玩家的成员必须能跳去追一个还在队友半场上的敌人。
   * 被排除的正好是「没有任何玩家的棋盘覆盖到」的地方：boss 战场的手牌行 0 / 临时整备区行 1（§25.18.1 第 40 条）
   * 与单帮手的联防地图右半场（第 16.3 条，escaped_single —— 谁的棋盘都到不了）。乌尔比安 S3 的【移动】仍用
   * `onOwnBoard`：它不需要敌人，同样的放宽会让它停在队友的门线上（§25.17.2）。
   */
  onFieldBoard(r, c) {
    for (const ps of this.players) if (this.onOwnBoard(ps, r, c)) return true;
    return false;
  }

  _boardTile(ps, row, col) {
    const L = this.layout;
    const bossLike = this.kind === 'boss' || this.kind === 'hidden';
    let r = row;
    // a board row ≥ the hand row lands on the band this battle fights in: the boss band on a boss field, the normal
    // band (which the 联防 field widens) otherwise. Officially both are the identity map (normal [9,12], boss +7), but
    // on a big map the bands sit higher — board row 9 is the map row the map's own `normal` deploy rect starts at.
    if (ps.rowOffset != null) r = row + ps.rowOffset;
    else if (row >= GEO.HAND_ROW) r = stageRowOfBoard(L, bossLike ? 'bossL' : 'normal', row);
    // the mirrored right side: about the map's own axis (always 20, FIXED_DEPLOY_COLS)
    const c = ps.mirror ? (col <= L.mirrorCol / 2 ? L.mirrorCol - col : col) : col + ps.colOffset;
    return [r, c];
  }

  /**
   * Board direction → field direction for a player (DESIGN §3): as given (default RIGHT) except on the mirrored Final
   * Assault right side, where RIGHT ↔ LEFT (UP / DOWN unchanged). `abs` / field coordinates are taken as they are.
   */
  mapDir(ps, dir, abs = false) {
    const d = normDir(dir);
    return ps && ps.mirror && !abs && ps.coords !== 'field' ? mirrorDir(d) : d;
  }

  _createAllyFromInput(ps, inp) {
    // coerce (a string row would otherwise concatenate: "10" + -7 → "10-7"); non-integers never deploy
    const row = Number(inp.row), col = Number(inp.col);
    if (!Number.isInteger(row) || !Number.isInteger(col)) { this.log(`bad tile ${inp.row},${inp.col} for ${inp.chessId ?? inp.tokenId}`); return null; }
    const [r, c] = this.mapTile(ps, row, col, !!inp.abs);
    const dir = this.mapDir(ps, inp.dir, !!inp.abs);
    if (inp.kind === 'token') {
      const owner = inp.ownerUid != null ? ps.units.find((x) => x.uid === inp.ownerUid) : null;
      const def = this._tokenDef(inp.tokenId ?? inp.chessId, owner, inp.def);
      if (!def) { this.log(`unknown token ${inp.tokenId}`); return null; }
      const u = this._makeAlly(ps, def, 'token', r, c, { uid: inp.uid, ownerUnit: owner, dir });
      u.carry = inp.carryState ?? null;
      return u;
    }
    // the unit's own loadout (DESIGN §16): an entry without loadout fields is the DEFAULT — never another player's
    // choice for the same chess id in a multi-player field (the per-battle data view maps id-only lookups); `standIn:
    // true` fields the chess as its 补位 stand-in (simdata getStandIn: the stand-in's body, the chess's identity); `diy`
    // fills a 自选 slot with its pick (simdata getDiy: the slot's identity, the operator's body, skill and module);
    // `potential` (潜能 1–6, 0.2.2) composes the def at it (never a stand-in's)
    const lo = { skillIndex: inp.skillIndex ?? null, moduleId: inp.moduleId ?? null };
    if (inp.standIn === true) lo.standIn = true;
    if (inp.diy && typeof inp.diy === 'object') lo.diy = inp.diy;
    if (inp.standIn !== true && isPotential(inp.potential)) lo.potential = inp.potential;
    // 3 级模组（协议源石【特限恢复】 §4.2）：`PlayerState.battleInput` 只给拥有者自己的干员打这个标记，战斗按它把所选
    // 模组换成 equipLevel 3 的数据（simdata getChess → shared/loadoutRecord.js withModuleLevel3）。补位干员不带（它的
    // 模组来自 data/backups.json 的另一个人）。
    if (inp.moduleLevel === 3) lo.moduleLevel = 3;
    const def = this.data.getChess(inp.chessId, lo);
    if (!def) { this.log(`unknown chess ${inp.chessId}${lo.diy ? ' (illegal 自选 pick)' : ''}`); return null; }
    // a DIY slot has no body of its own (甄选干员): it fights only as a 自选 piece (its `diy` pick)
    if (def.raw?.isDiy && !def.diyFor) { this.log(`自选 slot ${inp.chessId} without a pick`); return null; }
    const u = this._makeAlly(ps, def, 'op', r, c, { uid: inp.uid, dir });
    u.items = [...(inp.items ?? [])];
    // 装备的逐件对局状态（业主 2026-10-26）：`PlayerState.battleInput` 把装备 piece 上的 `state`（目前只有万物归虚的层数）
    // 按**具体装备 id** 带进来。拷一份再挂上，内容只读 —— 客户端重放用的是同一份 battle input，所以两端看到的是同一张表。
    // 读它的内容在 server/sim/content/items/protocol.js（chess_item_9_94_e 的 voidLayers）。
    if (inp.itemState && typeof inp.itemState === 'object') u.itemState = { ...inp.itemState };
    // 海克斯 盟约共鸣（hex_bondresonance）：`PlayerState.battleInput` 把相邻干员借来的盟约写在 unit.bonds 上。
    // 这是**成员资格**的一条来源（与 def.bonds / 装备授予 / 特质并列），`unitBonds` 合并它 —— 从前这个字段到了
    // 这里就没人读，借来的盟约在战斗里静默消失（业主 2026-10-17：「共鸣后 7 个叙拉古，只有 3 个隐身」）。
    // 只收字符串数组（与 def.bonds 同形）；别的形状当没有。
    if (Array.isArray(inp.bonds)) {
      const extra = inp.bonds.filter((b) => typeof b === 'string' && b);
      if (extra.length) u.extraBonds = Object.freeze(extra);
    }
    u.carry = inp.carryState ?? null;
    // 战斗输入的 `redeployMul`：把「这一场再部署时间 ×mul」写进 unit 的 `persist.redeployMul`。
    //
    // 写进 `persist`（units.js:110 `persist.redeployMul`，battle/lifecycle.js:66
    // `respawnAt = deathAt + respawnTime × persist.redeployMul × s.redeployMul`）：`persist` 跨死亡 / 再部署
    // 保留。乘进 `s.redeployMul` 而不是覆盖它，是为了让干员自带的天赋 / 模组 / 盟约仍然叠得上。
    if (Number.isFinite(inp.redeployMul) && inp.redeployMul >= 0) {
      u.persist.redeployMul *= Math.min(1, inp.redeployMul);
    }
    // 练度 (自持有, 0.2.2): the owned operator's ×ATK / ×DEF / ×max HP (units.js Πmul) — never a 补位 stand-in's nor a
    // prototype 自选 pick's (another character than the one the player owns)
    if (isCultivate(inp.cultivate) && !def.standInFor && !def.raw?.diyProto) {
      const mul = typeof this.data.cultivateMul === 'function' ? this.data.cultivateMul(inp.cultivate) : null;
      if (mul) { u.cultivate = inp.cultivate; u.cultMul = Object.freeze({ ...mul }); u.markDirty(); }
    }
    return u;
  }

  /**
   * Token def: an inline def (PlayerBattleInput `def`, spawnToken `opts.def`) as given, else the data record's variant
   * for the owner — `owner` = the owning ally unit (its chess and its selected skill / module: getToken(id,
   * owner.defId, owner.def.loadout), DESIGN §16), a chess id, or null.
   */
  _tokenDef(tokenId, owner, inline) {
    if (inline) return normalizeToken(tokenId, inline);
    if (!this.data.getToken) return null;
    if (owner && typeof owner === 'object') return this.data.getToken(tokenId, owner.defId ?? null, owner.def?.loadout ?? null);
    return this.data.getToken(tokenId, owner ?? null);
  }

  _makeAlly(ps, def, kind, r, c, extra = {}) {
    const st = def.stats;
    const u = new Unit({
      id: ++this._idSeq, side: 'ally', kind, def, defId: def.id, name: def.name, ownerId: ps ? ps.playerId : null,
      uid: extra.uid ?? null, ownerUnit: extra.ownerUnit ?? null, x: c, y: r, tileR: r, tileC: c,
      dir: extra.dir != null ? normDir(extra.dir) : extra.facing != null ? normDir(extra.facing) : ps ? ps.dir : 'RIGHT',
      base: {
        maxHp: st.maxHp, atk: st.atk, def: st.def, res: st.res, aspd: st.aspd, bat: st.bat, blockCnt: st.blockCnt,
        moveSpeed: 0, spRecovery: st.spRecovery, tauntLevel: st.tauntLevel, massLevel: st.massLevel,
        hpRecoveryPerSec: st.hpRecoveryPerSec, cost: st.cost, respawnTime: st.respawnTime,
      },
    });
    u.alive = false;
    u.deployed = false;
    u.items = [];
    u.rangeGrid = def.rangeGrid;
    u.player = ps;
    this.units.push(u);
    this.allyUnits.push(u);
    if (ps) ps.units.push(u);
    return u;
  }

  /** Resolve kit/profile/skill for a unit (called by content/index.js; safe to call again). */
  _setupUnit(u, kit = null) {
    if (!kit) {
      try { kit = setupUnitKit(this, u, this.contentMode); } catch (e) {
        if (e?.contentFault || this.contentFault) throw e;
        this._internalError('setupUnitKit', e);
        kit = null;
      }
    }
    u.kit = kit || {};
    // kit 的**归属包**（DESIGN §28.52 的 kit 那一半）：`kits/<id>.js` 的逐单位回调真正注册的地方就是下面两行
    // （`talents[].install` / `kit.install`），所以包的标记要在**这里**盖 —— 只把 `setupUnitKit` 里那次构造调用
    // 包进作用域是空转（包通常在 `install` 里挂钩子）。`kitPackOf` 是装载期那张归属表的唯一读者；`null` = 引擎
    // 自己的内容（或调用方直接递进来的 kit，例如包在回调里 `_setupUnit(t, kit)` 生成的召唤物 —— 那时 `_safe` 的
    // 第四个参数是 null，作用域会落到**当前**那个包上，正是我们要的）。
    const pack = kitPackOf(u.kit);
    u.profile = resolveProfile(u.def, u.kit.trait || null);
    if (u.def.untargetable) this.addBuff(u, { key: 'trait:untargetable', flags: { untargetable: true }, persist: true, allowDead: true });
    // abnormal effects a summon holds (tokens.json `abnormal`, PRTS; user playtest #6 item 18): 禁疗 — no heal reaches it;
    // 孤立 ("无法被同阵营选中") — no ally heal or ally selection (auras over a range) reaches it
    const ab = u.def.abnormal;
    if (Array.isArray(ab) && ab.length) {
      const flags = {};
      if (ab.includes('healFree')) flags.noHeal = true;
      if (ab.includes('isolated')) { flags.isolated = true; flags.noHeal = true; }
      if (Object.keys(flags).length) this.addBuff(u, { key: 'trait:abnormal', flags, persist: true, allowDead: true });
    }
    const spec = u.kit.skill || null;
    u.skill = new SkillRuntime(this, u, u.def.skill, spec, u.def.skill?.bb ?? {});
    if (u.profile.install && !u._profInstalled) {
      u._profInstalled = true;
      this._safe(() => u.profile.install(this, u), 'profile.install', u);
    }
    // ⚠ 位置：talent / kit 的 install 必须在**单位活着**的时候跑过一次。
    //
    // `_setupUnit` 在构造期就会被调用（content/index.js installContent → Battle 构造），那时 `u.alive` 还是 false；
    // 而 `addBuff` 的第一行是 `if (!unit || (!unit.alive && !b.allowDead)) return null` —— 所以任何在 install 里
    // addBuff 的**常驻属性天赋**（暴躁铁皮的酋长之威：阻挡+1 / 攻击距离+1，以及别的「部署即生效」的词条）都会
    // 被静默丢掉，之后 deploy.js 因为 `u.skill` 已建好而不再调用本函数，于是永远补不上。
    //
    // kit 在 install 里挂**常驻属性 buff** 时用的入口：单位还没活（构造期）就先记下来，部署时补挂；
    // 已经活着就直接挂。别的 kit 想加「部署即生效」的属性也走这个，不必自己判断 alive。
    u.addInstallBuff = (b) => {
      if (u.alive) return this.addBuff(u, b);
      (u._kitDeferredBuffs || (u._kitDeferredBuffs = [])).push(b);
      return null;
    };
    const runInstalls = () => {
      for (const t of u.kit.talents || []) {
        if (t && typeof t.install === 'function') this._safe(() => t.install(this, u), 'talent.install', u, pack);
      }
      if (typeof u.kit.install === 'function') this._safe(() => u.kit.install(this, u), 'kit.install', u, pack);
    };
    // 立刻跑一遍：钩子注册、状态查询、非 buff 天赋全靠这一遍（预备干员的「攻击提升 +8%」等测试就是在
    // 构造后立刻读的）。
    //
    // ⚠ 不能在部署时把整段 install 再跑一遍 —— 那会把 `battle.on(...)` 的钩子注册第二次（同一发伤害算两回，
    // 测试里表现为 12 !== 6）。构造期唯一丢掉的只有 **addBuff**（status.js 对 !alive 直接 return null），
    // 所以延后的那一遍只补 buff：kit 自己把要补的 buff 登记进 `u._kitDeferredBuffs`。
    runInstalls();
    if (!u.alive && Array.isArray(u._kitDeferredBuffs) && u._kitDeferredBuffs.length) {
      u._pendingKitInstalls = () => {
        for (const b of u._kitDeferredBuffs.splice(0)) this.addBuff(u, b);
        this._refreshRange(u);
      };
    }
    // trait lines the ENGINE owns for every operator (content/traitMods.js: the module attack-speed riders whose
    // condition is a pure function of the field — 「攻击范围内存在N名及以上敌人时攻击速度+X」). Runs after kit.install:
    // a kit that implements its own line for this trait is never double-counted — traitMods.js refuses every condition
    // shape a kit already owns (`reason: 'kit'`), and the kits whose line it DOES take over (the two REA-Y ones) had
    // their hand-written copy deleted in the same change. Calling it before kit.install would let a kit's own buff and
    // this rule both land on the same unit.
    this._safe(() => installTraitAttackSpeed(this, u), 'traitMods.attackSpeed', u);
    return u.kit;
  }

  /**
   * 补跑构造期没能执行的 talent / kit install（_setupUnit 在 u.alive === false 时把它们挂在这里）。
   *
   * 谁调：battle/deploy.js 在置 alive / deployed 之后、第一次真正部署时调一次。
   * 为什么必须延后：addBuff 对「不活着」的单位直接返回 null（status.js 第 14 行），于是 install 里那类
   * **常驻属性天赋**（暴躁铁皮的酋长之威：阻挡+1 / 攻击距离+1）会被静默丢掉，且 deploy 那条路因为
   * u.skill 已建好而不会再调 _setupUnit，永远补不上。
   * 幂等：跑完即清空；addBuff 本身也按 key 去重。
   * @param {object} u
   * @returns {boolean} whether anything ran
   */
  _runDeferredKitInstalls(u) {
    const fn = u && u._pendingKitInstalls;
    if (typeof fn !== 'function') return false;
    u._pendingKitInstalls = null;
    u._kitInstalled = true;
    this._safe(fn, 'kit.install.deferred', u);
    return true;
  }
}
