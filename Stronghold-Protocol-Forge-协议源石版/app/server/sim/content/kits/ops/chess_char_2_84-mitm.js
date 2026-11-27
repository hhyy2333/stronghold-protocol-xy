// server/sim/content/kits/ops/chess_char_2_84-mitm.js — 渡桥 (char_4147_mitm) kit, tier 2.
// Conventions of the tier-2 kits: ../shared/tier2.js; kit contract and rules: ../README.md.
//
// Sources: character_table / skill_table / battle_equip_table / uniequip_table (zh_CN, this checkout's
// .cache/gamedata/excel) and PRTS 渡桥 / 战术家 / 樱桃三号. The chess row (chess_char_2_84_a, tier 2) is built by the
// data layer (tools/act3-bonds.mjs); 渡桥's official default skill is S1 (defaultSkillIndex 1).
// - Trait (战术家) "可以在攻击范围内选择一次战术点来召唤援军，自身攻击援军阻挡的敌人时攻击力提升至150%": the profession
//   (professions.js tactician: installTactician + the ×reinforceScale dmgMul; TUNE.tactician reads the trait bb atk_scale,
//   the module TAC-Y raises it to 1.65). This kit REPLACES the profile install through kit.trait (the way
//   chess_char_3_19-vigil.js does), because the 援军 is 樱桃三号, not the generic reinforcement — so the x1.5 / x1.65
//   damage line is the one thing of the tactician trait the kit must keep itself.
// - T1 废品战车 "可以在战术点召唤樱桃三号协助作战，其被击败后会在20/17/15秒后自动刷新，并在周围四格生成残骸" (bb cnt;
//   the token's own record carries the respawn interval and the 残骸 ratios): spawned at the tactical point
//   (../tokens.js tacticalPoint, else the first free ring tile), it respawns on its tile after the record's interval
//   once knocked out while 渡桥 stands, and leaves 残骸 on the four tiles around it. A 残骸 is a body built from the
//   record's trash_born ratios through spawnToken's inline def — no number is written here [ASSUMED: the inline def,
//   since data/tokens.json has no 樱桃三号 entry until the data layer of this round builds one].
// - S1 遥控解体 (MANUAL, instant, time SP 26/23): +cost (6) DP at once and 樱桃三号 destroys itself, dealing
//   aoe_damage_scale × 渡桥's ATK physical to the enemies on the four tiles around it. "周围四格" is read as the four
//   orthogonal tiles the cherry stands next to [ASSUMED: no diagonal, tile 判定].
// - S2 承压功率 (MANUAL, duration 15 s, time SP 47/44): ATK +atk; 樱桃三号 stops attacking, block +1
//   (mitm_s_2[to_token].block_cnt), DEF +95 %/110 % (mitm_s_2[to_token].def); mitm_s_2[cost] DP drips in once per
//   interval up to display (12). "技能结束后樱桃三号销毁自身" destroys it — no 残骸 [ASSUMED: 销毁 ≠ 被击败] — and the
//   talent's respawn still runs, as after a knock-out.
// - TAC-Y “内敛锋芒”: the trait at 165 % (profession layer), the ATK/HP stats and the token-side 嘲讽 talent
//   (taunt_level +1: "援军阻挡的敌人更容易受到我方的攻击" — the enemies the cherry blocks carry the taunt level, as
//   chess_char_3_19-vigil.js does for the pack).
// - Auto-cast trigger: the data's (tools/build-data.mjs resolveTrigger). S1 and S2 are MANUAL 战术家 skills, so both
//   take the 战术家 class row (DEFAULT); the kit never casts them itself, as before.

import { num, talentBb, freeTileAround, up } from '../shared/tier1.js';
import { tacticalPoint } from '../../tokens.js';

/** The 樱桃三号 token id (character_table char_4147_mitm: displayTokenDict / the talent tokenKey). */
const CHERRY = 'token_10037_mitm_trshrb';
/** "周围四格" in the facing-RIGHT frame: the four orthogonal neighbours. */
const PLUS = Object.freeze([[1, 0], [0, -1], [0, 1], [-1, 0]]);
/** 残骸 fallbacks when the token record carries no ratio (character_table 废品战车 stage 1: −50 % HP, block 1). */
const TRASH_DEFAULT = Object.freeze({
  'trshrb_t_1[trash_born].max_hp': -0.5, 'trshrb_t_1[trash_born].block_cnt': 1,
  'trshrb_t_1[trash_born].def': -1, 'trshrb_t_1[trash_born].atk': -1,
});

export default {
  chess_char_2_84_a: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    /** The cherry 渡桥 holds on the field, alive or lying in its respawn window. */
    const cherryOf = (unit) => (unit.trait.cherry && (unit.trait.cherry.alive || !unit.trait.cherry.removed) ? unit.trait.cherry : null);

    /** The 樱桃三号's own kit: it is the 援军, so the x1.5 trait multiplier is the owner's business (install). */
    const cherryKit = (owner) => ({
      skill: null,
      install(battle, cherry) {
        const tb = (cherry.def?.talents || []).find((t) => t && t.bb && t.bb.interval != null)?.bb ?? {};
        const ratio = (k) => (Number.isFinite(tb[k]) ? tb[k] : TRASH_DEFAULT[k]);
        /** 残骸 on the four tiles around the cherry: a body with the record's ratios, blocking one enemy, no attack. */
        const leaveTrash = (r, c) => {
          const hp = Math.max(1, cherry.s.maxHp * (1 + ratio('trshrb_t_1[trash_born].max_hp')));
          const def = Math.max(0, cherry.s.def * (1 + ratio('trshrb_t_1[trash_born].def')));
          const atk = Math.max(0, cherry.s.atk * (1 + ratio('trshrb_t_1[trash_born].atk')));
          const block = Math.max(0, Math.round(ratio('trshrb_t_1[trash_born].block_cnt')));
          for (const [dr, dc] of PLUS) {
            const rr = r + dr, cc = c + dc;
            if (!battle.grid.inRect(rr, cc) || !battle.grid.canStand(rr, cc)) continue;
            if (battle.isReservedTile(rr, cc)) continue;
            battle.spawnToken(owner, CHERRY, rr, cc, {
              anySource: true,
              def: {
                name: '残骸', profession: 'TOKEN', subProfessionId: 'notchar1', position: 'MELEE',
                desc: '可以阻挡1个敌人', rangeGrid: [[0, 0]], attackKind: 'melee', dmgType: 'phys', projectile: 'none',
                canHitFly: false,
                stats: {
                  maxHp: hp, atk, def, magicResistance: 0, blockCnt: block, baseAttackTime: 1.25, attackSpeed: 100,
                  respawnTime: 999, cost: 0, spRecoveryPerSec: 0, moveSpeed: 0,
                },
              },
              kit: { skill: null, trait: { noAttack: true } },
            });
          }
          battle.fx('explode', { x: cherry.x, y: cherry.y, id: cherry.id, r: 1.5 });
        };
        battle.on('death', (ctx) => {
          if (ctx.unit !== cherry) return;
          // a knock-out leaves 残骸; a 销毁 (S1's blast, S2's end) does not [ASSUMED: "销毁自身" is not "被击败"]
          if (ctx.reason !== 'killed') return;
          leaveTrash(Math.round(cherry.y), Math.round(cherry.x));
        }, { owner: cherry });
      },
    });

    /** Spawn the cherry at the tactical point inside 渡桥's initial range. */
    const summonCherry = (battle, unit) => {
      const tile = tacticalPoint(battle, unit) ?? freeTileAround(battle, unit, () => true);
      if (!tile) return null;
      const c = battle.spawnToken(unit, CHERRY, tile[0], tile[1], { kit: cherryKit(unit), anySource: true });
      if (!c) return null;
      unit.trait.cherry = c;
      unit.trait.reinforcement = c;
      battle.fx('summon', { x: c.x, y: c.y, id: unit.id, token: CHERRY });
      return c;
    };
    /** The record's own respawn interval ("被击败后会在15秒后自动刷新"). */
    const respawnWait = (battle, unit) => {
      const def = battle.tokenDef(CHERRY, unit);
      const t = (def?.talents || []).find((x) => x && x.bb && x.bb.interval != null);
      return Math.max(0, num(t?.bb?.interval, num(t0.interval, 15)));
    };
    /** Bring the cherry back on its own tile after the interval, while 渡桥 stands. */
    const armRespawn = (battle, unit, cherry) => {
      const tile = [Math.round(cherry.y), Math.round(cherry.x)];
      const seq = unit.deploySeq;
      const wait = respawnWait(battle, unit);
      if (!(wait > 0) || cherry.removed) return;
      battle.after(wait, () => {
        if (!up(unit) || unit.deploySeq !== seq || cherry.removed) return;
        if (battle.redeploy(cherry, { free: true, tile })) {
          unit.trait.cherry = cherry;
          unit.trait.reinforcement = cherry;
          battle.fx('summon', { x: cherry.x, y: cherry.y, id: unit.id, token: CHERRY });
        }
      }, { owner: unit });
    };
    const dpGain = (battle, unit, n) => {
      if (!(n > 0)) return;
      battle.addDp(unit.ownerId, n);
      battle.fx('dp', { x: unit.x, y: unit.y, id: unit.id, n });
    };
    /** The living enemies on the four tiles around (r, c) — a huge enemy when a tile of its body is there. */
    const aroundFours = (battle, r, c) => {
      const keys = new Set();
      for (const [dr, dc] of PLUS) if (battle.grid.inRect(r + dr, c + dc)) keys.add((r + dr) * 100 + (c + dc));
      return battle.enemies.filter((e) => {
        if (!e.alive) return false;
        if (keys.has(Math.round(e.y) * 100 + Math.round(e.x))) return true;
        return false;
      });
    };

    return {
      trait: {
        install(battle, unit) {
          // the 援军 x1.5 (x1.65 TAC-Y) against the enemies the cherry blocks — professions.js tactician does this on the
          // generic reinforcement, which this kit replaces
          const scale = num(unit.profile?.reinforceScale ?? chess?.trait?.bb?.atk_scale, 1.5);
          const cherryNow = () => (unit.trait.cherry && unit.trait.cherry.alive ? unit.trait.cherry : null);
          if (scale !== 1) {
            battle.on('hit', (ctx) => {
              const c = cherryNow();
              if (!c || ctx.source !== unit || !ctx.dmg || !ctx.target) return;
              if (ctx.target.blockedBy === c) ctx.dmg.mul *= scale;
            }, { owner: unit, priority: 30 });
          }
          // TAC-Y: the enemies the 援军 blocks are easier to hit (enemy-side 嘲讽 level from the token's talent)
          const mark = (e, c, lvl) => battle.addBuff(e, {
            key: 'token:cherry_mark', duration: 0.3, refresh: 'extend', mods: { taunt: lvl }, source: c, visible: true,
          });
          battle.every(0.2, () => {
            if (!up(unit)) return;
            const c = cherryNow();
            if (!c) return;
            const tal = (c.def?.talents || []).find((x) => x && x.bb && x.bb.taunt_level != null);
            const lvl = tal ? num(tal.bb.taunt_level) : 0;
            if (!(lvl > 0)) return;
            for (const e of c.blocking) if (e.alive && e.side === 'enemy') mark(e, c, lvl);
          }, { owner: unit, immediate: true });
          // spawn at each deployment: the player's board piece first, else the tactical point
          battle.on('deploy', (ctx) => {
            if (ctx.unit !== unit || !up(unit)) return;
            const held = cherryOf(unit);
            if (held) {
              if (!held.alive && !held.removed && battle.redeploy(held, { free: true })) {
                unit.trait.reinforcement = held;
                return;
              }
              if (held.alive) { unit.trait.reinforcement = held; return; }
            }
            const piece = battle.allyUnits.find((t) => t.kind === 'token' && t.defId === CHERRY && t.ownerUnit === unit && t.uid != null);
            if (piece && !piece.alive && !piece.removed && piece.deploySeq === 0 && battle.redeploy(piece, { free: true })) {
              unit.trait.cherry = piece;
              unit.trait.reinforcement = piece;
              return;
            }
            summonCherry(battle, unit);
          }, { owner: unit, priority: 60 });
          // knocked out ⇒ back on its tile after the record's interval
          battle.on('death', (ctx) => {
            if (ctx.unit !== unit.trait.cherry || !up(unit)) return;
            armRespawn(battle, unit, ctx.unit);
          }, { owner: unit, priority: 40 });
          // the cherry leaves with 渡桥 (the tactical point is his)
          battle.on('death', (ctx) => {
            if (ctx.unit !== unit) return;
            const c = unit.trait.cherry;
            if (c && c.alive) battle.retreat(c, { reason: 'expired', permanent: true });
          }, { owner: unit });
        },
      },
      // 承压功率 (default): ATK +, the cherry stops attacking, block +1, DEF +; DP over the duration; it is destroyed at the end
      skill: {
        kind: 'duration',
        mods: { atkPct: num(bb.atk) },
        onStart({ battle, unit }) {
          const c = unit.trait.cherry;
          unit.mem.mitmCherry = null;
          unit.mem.mitmAcc = 0;
          unit.mem.mitmDp = 0;
          if (!(c && c.alive && c.deployed)) return;
          unit.mem.mitmCherry = c;
          battle.addBuff(c, {
            key: 'skill:mitm_pressure', tags: ['skill'],
            mods: { blockCnt: num(bb['mitm_s_2[to_token].block_cnt'], 0), defPct: num(bb['mitm_s_2[to_token].def'], 0) },
          });
          c.profile = { ...c.profile, noAttack: true };   // 樱桃三号停止攻击
          battle.fx('buff', { x: c.x, y: c.y, id: c.id, kind: 'mitm_pressure' });
        },
        onTick({ battle, unit, dt }) {
          const iv = num(bb['mitm_s_2[cost].interval'], 1.25), step = num(bb['mitm_s_2[cost].cost'], 1);
          const cap = num(bb['mitm_s_2[cost].display'], 0);
          if (!(iv > 0) || !(step > 0) || !(cap > 0)) return;
          unit.mem.mitmAcc = (unit.mem.mitmAcc ?? 0) + dt;
          let guard = 0;
          while (unit.mem.mitmAcc >= iv - 1e-9 && (unit.mem.mitmDp ?? 0) + step <= cap + 1e-9 && guard++ < 8) {
            unit.mem.mitmAcc -= iv;
            unit.mem.mitmDp = (unit.mem.mitmDp ?? 0) + step;
            battle.addDp(unit.ownerId, step);
          }
        },
        onEnd({ battle, unit, reason }) {
          const c = unit.mem.mitmCherry;
          unit.mem.mitmCherry = null;
          // the whole display is paid over a full duration (a 44-SP skill ends a hair after 15 s)
          const rest = num(bb['mitm_s_2[cost].display'], 0) - (unit.mem.mitmDp ?? 0);
          if (reason === 'duration' && rest > 1e-9) { battle.addDp(unit.ownerId, rest); unit.mem.mitmDp += rest; }
          if (!c) return;
          battle.removeBuff(c, 'skill:mitm_pressure');
          if (c.alive && unit.alive) {
            battle.retreat(c, { reason: 'expired', permanent: true });   // 技能结束后樱桃三号销毁自身
            armRespawn(battle, unit, c);
          }
        },
      },
      skills: {
        // 遥控解体: +cost DP at once and the cherry blows itself up on the four tiles around it
        skchr_mitm_1: {
          kind: 'instant',
          onStart({ battle, unit }) {
            dpGain(battle, unit, num(bb.cost, 0));
            const c = unit.trait.cherry;
            if (!(c && c.alive && c.deployed)) return;
            const scale = num(bb.aoe_damage_scale, 1);
            const r = Math.round(c.y), col = Math.round(c.x);
            for (const e of aroundFours(battle, r, col)) {
              if (!e.alive) continue;
              battle.dealDamage(unit, e, { amount: unit.s.atk * scale, type: 'phys', isSkill: true, canDodge: false, tags: ['skill', 'mitmBlast'] });
            }
            battle.fx('explode', { x: c.x, y: c.y, id: c.id, r: 1.5, skill: 'mitm_1' });
            battle.retreat(c, { reason: 'expired', permanent: true });   // 使樱桃三号自毁
            armRespawn(battle, unit, c);
          },
        },
      },
    };
  },
};
