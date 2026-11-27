// server/sim/content/bosses.js — scripted leaders (boss_1…boss_10) and their parts (DESIGN §7, research 05 §5, 06 §10.1).
//
// install(battle) ensures the enemy dispatch hooks (enemies.js) and attaches a boss kit to every spawned leader / part
// listed in BOSS_KITS. Damage dealt TO a leader routes to the shared boss pool through the engine (tag 'boss' +
// sharedBoss); parts that "传递伤害" push the damage they take into the pool with a 无来源 battle.loseHp(leader, …)
// credited to the attacker (PART_TRANSFER = 1, "等量"). Numbers come from the (template-overridden) talent / skill blackboards; the rest are named
// constants ([ASSUMED] or PRTS-sourced). Boss HP rules ("<20 %", "≤50 %") read the leader's HP ratio, which the engine
// syncs from the shared pool, so both mirrored copies switch phase together.
//
// Wave template: branches / extraRoutes / devices / patrol steps are read from the template the battle was built
// from — `opts.waveTemplate|template|templateId|waveId` when the match passes it, else inferred from data/waves.json
// (the template whose leader spawn matches and whose route list equals battle.routes). Without a template the
// fallbacks spawn summons at the leader and route them to the nearest goal. Branch spawns keep their literal key
// unless the match passes the round's placeholder replacements as `opts.slotKeys` ({ NF: key, N: key, … }).
//   · patrol: a leader / part walking `patrol` steps loops them (never reaches the goal: 卢西恩 lpr 30, 铳, 碎铳之簧).
//   · 'boss_battle_multi_player' (铳, 卢西恩): with ≥2 players on the field the mirrored copy is spawned from the branch
//     (skipped if the match already spawned a second copy, or opts.bossMirror === false).
//
// Leaders (see each kit for details):
//   boss_1/8 假想敌：胄      random arts beam (range 8); 灭顶之灾 one 刺胄之弹 at the highest-ATK operator in range (8-hit
//                            flying shell, 3×3 stun + phys DoT on arrival); <20 %: damage ×0.5 (no extra shell: PRTS
//                            能力修正); 死亡集群 drones — a drone that dies costs the leader 2 % of its max HP = the shared
//                            pool's (DRONE_LINK_BASE, [ASSUMED] reading), past 限伤 (a share, no hit). boss_8 adds 斩胄之剑 /
//                            破胄之锤.
//   斩胄之剑 / 破胄之锤      初始模式: hover invulnerable next to 胄, AoE attacks (锤 150 % ATK). 出击模式: blink to the
//                            level's blink route, fly at the lowest-ATK operator (3×3 stun + DoT); 15 hits shoot it
//                            down (瘫痪: stun 10 s, ground unit, damage ×1.3). Either way a new 初始模式 copy with its HP
//                            replaces it at home. Every damage it takes costs 胄 as much (PART_TRANSFER, 无来源, 等量) —
//                            grounded per both texts, during the dive per the PRTS talent [ASSUMED]. The shell, 剑 and
//                            锤 are 失衡免疫 + 静态刚体 (PRTS 天赋): no push or pull moves them.
//   boss_2/9 假想敌：铳      unblockable; highest-DEF target in range; erosion; ASPD ramp (+80 × 5) on the same target
//                            (floor 20); 最终之罚 charge at the highest-DEF ground unit (disabled by the h07_02 override).
//                            boss_9: damage ×0.2 while springs live, 盲信之誓 links (100 phys/s on the lines), 末日布道 dash.
//   碎铳之簧 a/b/c           arts barrier (absorbs arts after RES; phys ×0.1, counter phys + erosion) / element shield
//                            (phys+arts ×0.1, broken by its own element burst; every (spCost+1)-th attack a bouncing erosion
//                            shot) / 5-hit shield (every (spCost+1)-th attack a ten-hit combo); unblockable while shielded;
//                            shield back 25 s after breaking; every damage taken costs 铳 as much (PART_TRANSFER, 无来源)
//                            and, split, the other springs.
//   boss_3/10 假想敌：管     summons 余音 (dark) every 40 s (20 s < 50 %); normal attacks strike dark 余音 (their pulse hurts
//                            operators); 裂管之奏 3 strikes on every dark 余音 (AoE arts + apoptosis). boss_10 + 假想敌：弦
//                            (invulnerable, gold 余音, 断弦之奏 AoE + flips them dark; leaves with 管).
//   余音                     10-hit unit, block ≥ 2 only; gold (ASPD +50) / dark (ATK +50 %, slower) forms that swap after
//                            10 strikes; pulses on every hit taken; 合奏 every 5 s.
//   boss_4 盐风主教昆图斯     2 highest-DEF targets (+ neural); 3 growth stages (33 % HP lost or 75 s / 200 s): 大潮 global
//                            arts + neural, 崩坍 delayed strikes on 2/4/8 highest-DEF units, 断裂生殖 tentacles (stun),
//                            物种爆发 LP loss (stage 3).
//   boss_5 卢西恩            evade 40 % while unblocked, DEF pen 40 %, neural on hit; AoE skill (radius 2); blinks past its
//                            blocker leaving a 不祥幻影 (same kit minus blink). Template overrides (0.2 / 0.12) apply.
//   boss_6 阿利斯泰尔        王权号令 (SP 1/s, plus-shaped 200 % strike + random equipment drop); 莫非王土 animates the
//                            latest equipment on the field (2 s after it appears, then once per 王权号令 cycle) (sword strike / directional vest + barrier / wand disarm); ≤50 %: DEF +100 %,
//                            RES +45, animates 2; 斥退 at 999 s.
//   boss_7 “萨米的意志”      冰凌 (its normal attack) hits a whole column; 自然涌动 stun + arts DoT; <50 %: damage taken
//                            ×(1−0.6), 2 targets; Doom at 600 s (LP −30). Targets via fairOrder (two players alternate).
//   boss_13 伤心的大锁       自缚 + 无法被阻挡 + 静态刚体; 全场 2 targets; 自愈 0.25 %/s (the shared pool regains HP); the
//                            召唤 ladder (24/48/72 s, 110–170 s, then every 16 s from 196 s); every 20th hit taken ⇒ a
//                            whole-field 100 % arts splash (warning at the 10th); 【保护屏障】 15 % max-HP all-type barrier
//                            (no normal attacks meanwhile, +1 summon every 20 s, other enemies at 200 % move speed);
//                            【终结】 at 480 s: whole-field 200 % arts + LP −30.
//   boss_14 曼弗雷德         【专注】 attack speed +60 per hit on the same target (5 stacks, reset on a target switch or
//                            6 s without an attack); 【军事训练】 80 % phys/arts dodge; first form: arts at 50 % ATK;
//                            knocked out (pool 50 %) ⇒ 20 s 重生 with 【枯木新枝】 (one random operator every 0.8 s, 30 % ATK
//                            arts); second form: 100 % phys + a 50 % arts 浮游炮 on the same target, 5 s 无敌 on the switch.
// The huge leaders (SELF_BOUND: 胄 ×2, 管 ×2, 昆图斯, 阿利斯泰尔, 萨米的意志, 伤心的大锁 — the 巨型单位 with a data `hitArea`) are
// 自缚 + 无法被阻挡 (PRTS 天赋): a persistent noMove + unblockable buff from spawn, so they never walk their route.
// Every leader (tag boss) ignores 侵蚀 gauge damage ("最终攻势中，敌方领袖不会受到侵蚀损伤").
// An airborne (起飞) operator is no selection of a ground leader or part (对地规避: canTargetAlly, the damage pipeline,
// the area selectors); still reach it (`ignoreSelect`): the 刺胄之弹 / 剑 / 锤 blasts (flying units, 无来源 DoT; 掷剑 /
// 掷锤 pick their operator "（无视无法选择）"), the 盲信之誓 chains ("无视无法选择"), the 法术护盾 counter on its attacker
// (a direct pick) and the ticks of a debuff already on it (【自然涌动】: a tick selects nobody).
// Every area effect of a leader or part — pulses, strikes around an echo, blasts, charges and tramples, crosses, columns,
// whole-field skills — selects with enemies/helpers.js areaAllies / areaAlliesInTiles / fieldAllies (targeting.js
// areaSelectable): no 隐匿 operator, the one blocking the unit included (GitHub #97), no untargetable or sleeping one, no 起飞 one for a
// ground unit; 迷彩 is not checked (splash-type, 中点判定 / 格子判定 or "无视迷彩" on PRTS; the rest [ASSUMED], DESIGN
// §22.12). Only 【盲信之誓】 ("无视无法选择、迷彩") takes everyone on its lines.
// LP effects ('lpLoss' hook + result.lpLoss) must be applied by the match (see the report of this module's owner).
// fx kinds: 'beam' 'shell' 'explode' 'telegraph' 'charge' 'link' 'dash' 'column' 'tide' 'rockfall' 'tentacle' 'equip'
//   'sword' 'vest' 'blink' 'summon' 'grow' 'phase' 'revive' 'lpLoss' (x, y + extra {id, r, tiles, kind, tx, ty, dur, form …}).
//   A 'shell' with `kind` names its look (render/fx/kinds.js): 'bsnakeFire' is 不息恶火's fireball — a comet crossing one
//   field row, from the left edge to (tx, ty) over `dur` — while a plain 'shell' is the mortar that drops onto (tx, ty).

import { MOVE_SCALE, MAX_ALIVE_ENEMIES, ALLY_COLLIDER_RADIUS } from '../constants.js';
import { aggroCmp, areaSelectable } from '../targeting.js';
import { compileRoute } from '../ai.js';
import { normalizeRoute } from '../simdata.js';
import {
  ensureInstalled, abOf, attach, T, elem, hurt, targetsNear, allTargets, byPriority, areaAllies, areaAlliesInTiles, fieldAllies,
  remainingRoute, stayRoute, stepToward, setHits, hitCount, lpLoss, blinkForward, canCast, unbalancedNow, absorbArts, nthOf,
  castSlot, setForm, spawnChildren, attackTurnSkill,
} from './enemies.js';
import { hypot, powi } from '../detmath.js';
import { isHpLoss, isRetaliation } from '../damage.js';

// ---------------------------------------------------------------------------------------------------------------
// constants

/**
 * Share of the damage a 剑/锤 or a 碎铳之簧 takes that its leader loses: 1, 等量 — PRTS talents (“斩胄之剑” / “破胄之锤”
 * "受到伤害时令假想敌：胄受到等量的无来源生命流失"; 碎铳之簧 (all three) "…令全场范围内仇恨值最高的1名假想敌：铳受到等量的无来源
 * 生命流失"); the enemy data carries no ratio blackboard (the handbook's "以一定比例" is that 1). The loss is 无来源 (hooks see
 * no source; the attacker keeps the credit — stats, the per-player pool tally) and follows EVERY damage taken: a
 * 剑/锤 only takes damage outside its invulnerable 初始模式 (its 出击模式 dive and 【瘫痪】). The two official texts
 * disagree on the dive: the PRTS talent says "受到伤害时" (any damage), the in-game handbook (data/enemies.json abilities,
 * PRTS 能力) "被击落时受到伤害以一定比例传递" (only once shot down) — the dive hits passing on is [ASSUMED] (the talent
 * text; ≤ 15 hits per dive). A loss passed on to a leader is one hit for 限伤 (sim/damage.js leaderHitCancelled, via
 * Battle.loseHp). v2.5: 0.5 [ASSUMED], and a 剑/锤 passed damage on only while grounded (DESIGN §20.10, §20.13).
 */
export const PART_TRANSFER = 1;
/** The 斩胄之剑 / 破胄之锤 share — the same PRTS 等量 as PART_TRANSFER (kept as a name for the blade kit and its tests). */
export const BLADE_TRANSFER = PART_TRANSFER;
/** 破胄之锤 normal attack: 150 % ATK (PRTS 天赋 "普通攻击对攻击范围内的所有我方单位造成攻击力150%的物理普通伤害"; 斩胄之剑 100 %). */
const BLADE_ATK_SCALE = Object.freeze({ enemy_9015_acstmb: 1.5 });
/**
 * Level branches of each part (act1autochess_h08_01 / _s): 斩胄之剑 spawns on the start of `left_hand_origin` (3,12),
 * 破胄之锤 on `right_hand_origin` (3,8). `<hand>_blink` = the preset route 掷剑 blinks to (its start; PRTS "将自身路径改为
 * 关卡预设路径并闪现至路径起点"), `<hand>_origin` = the route the new 初始模式 copy is summoned on ("以关卡预设路径召唤").
 */
const BLADE_HAND = Object.freeze({ enemy_9014_acstma: 'left_hand', enemy_9015_acstmb: 'right_hand' });
/**
 * 死亡集群: a drone that dies (PRTS 能力修正 "该无人机单位死亡时", whoever kills it) costs 胄 `hp_ratio` (2 %) of "最大生命值"
 * (PRTS 假想敌：胄 "该妖怪死亡时令假想敌：胄受到最大生命值2%的真实伤害"). WHICH max HP is not documented [ASSUMED reading]:
 *   'pool' (default, = v2.5): the leader's max HP as the battle shows it — the shared pool (the engine syncs the unit's
 *          HP to it). It is the same HP the "自身生命值低于20%" talent reads, and that one must read the pool (the
 *          unit's data 600 000 is above the co-op 标准 pool 247 500 and above every solo pool, where a fixed 600 000
 *          would never drop below 20 %). A drone = 2 % of the leader bar in every mode and difficulty (终极 72 000).
 *   'unit': the in-battle unit's data max HP (600 000 / hidden 1 200 000, 不死) — 12 000 / 24 000 per drone at every
 *          difficulty: 0.33 % of the 终极 bar but 19 % of the solo 标准 bar (61 875), so drones decide solo fights.
 * Round 2 of the boss-HP review tried 'unit'; the review measured the solo regression, so the default is back to 'pool'.
 * 限伤 (shared/constants.js BOSS_HIT_LIMIT): the share is no hit and passes the limit (Battle.loseHp `noHitLimit`).
 * Since the pool counts every player alive at the fight's start (DESIGN §25.13.4, the owner's decision of 2026-10-06),
 * the hidden 胄 终极 pool reaches 21 600 000 / 28 800 000 with 3 / 4 players — a drone 432 000 / 576 000, which the
 * limit (ceil ≥ 300000) would cancel, so drones would stop counting exactly in the largest fights. [ASSUMED]: the
 * official client checks every damage modifier on a leader (research 11 §2.1) and PRTS calls the drone's 2 % 真实伤害,
 * but which max HP it reads is not documented; the remake reads the pool and keeps the 2 % share.
 */
export const DRONE_LINK_BASE = 'pool';
/** 卢西恩 / 不祥幻影 AoE radius (PRTS "半径2"). */
const LUCIEN_AOE_RADIUS = 2;
/** 余音 on-hit pulse radius (PRTS 1.6) and 合奏 radii per form (PRTS gold 0.8 / dark 1.6). */
const ECHO_PULSE_RADIUS = 1.6;
const ECHO_ENSEMBLE_RADIUS = Object.freeze({ gold: 0.8, dark: 1.6 });
/** "只能被阻挡数大于等于2的单位阻挡". */
const ECHO_BLOCK_WEIGHT = 2;
/** 裂管之奏 strike spacing (s). */
const PIPE_STRIKE_GAP = 0.4;
/** 断裂生殖 tentacle: stun duration and reach around its device tile [ASSUMED]. */
const TENTACLE_STUN = 5, TENTACLE_RADIUS = 1;
/** 崩坍 delay (PRTS 1 s), targets per growth stage (PRTS 2/4/8) and 物种爆发 delay (PRTS 4 s). */
const ROCKFALL_DELAY = 1, ROCKFALL_TARGETS = [2, 4, 8], DOOM_DELAY = 4;
/** 铳: minimum attack speed (PRTS "最低20") and charge hit radius (PRTS 0.35 — also “碎铳之簧”'s 追逐模式 trample). */
const ASPD_FLOOR = 20, CHARGE_RADIUS = 0.35;
/** 盲信之誓 link half-width (PRTS 0.5). */
const LINK_WIDTH = 0.5;
/** 碎铳之簧 bullet bounce falloff / reach [ASSUMED], combo = 十连击; tag of the damage share passed between springs. */
const SPRING_BOUNCE_FALLOFF = 0.85, SPRING_BOUNCE_RANGE = 2, SPRING_COMBO_HITS = 10, SPRING_SHARE_TAG = 'springShare';
/**
 * Leaders that are 自缚 and cannot be blocked — the 天赋 line of every 巨型单位 page (PRTS 假想敌：胄 (both copies) "自缚、
 * 不可阻挡", 假想敌：管 (+ 隐秘核心) / 盐风主教昆图斯 / 阿利斯泰尔，帝国余晖 / “萨米的意志” / 伤心的大锁 "自缚 … 无法被阻挡"). 自缚 (PRTS
 * 异常效果 UNMOVABLE_PRIVATE) = 无法移动, like 束缚 but never recognised as 束缚: flag noMove, not bind. They stand where
 * they spawn whatever their route says (the official routes walk to a goal; only the talent holds them), so their
 * hit area (body.js) stays on the pipe block. These are exactly the enemies with a data `hitArea`.
 */
export const SELF_BOUND = Object.freeze([
  'enemy_9013_acstmk', 'enemy_9013_acstmk_2', 'enemy_9021_acduml', 'enemy_9021_acduml_2', 'enemy_1521_dslily',
  'enemy_9032_aclionk', 'enemy_9033_acdeer',
  // 伤心的大锁 (boss_13): the 8th 巨型单位 — PRTS lists the same 天赋 set (巨型单位 · 静态刚体 · 自缚 · 无法被阻挡) and gives it a
  // 2.95 × 2.95 hit area (tools/build-data.mjs HIT_AREAS), so it belongs on this list by the same rule as the rest.
  'enemy_2018_csdoll',
  // 木桩 (enemy_9901_dummy, round 16): not a PRTS unit — this fork's own training post. It draws 「萨米的意志」's model on the
  // boss deploy field and takes that leader's 4.95 × 2.95 body (owner 2026-10-30「木桩的受击范围」), and the list's rule is
  // "a huge body is 自缚 + 无法被阻挡", not "a huge body has a PRTS page". Its kit lives in content/enemies/dummy.js (it is
  // no leader), which is why `onSpawn` below applies the buff BEFORE the BOSS_KITS early return.
  'enemy_9901_dummy',
]);
/** 阿利斯泰尔: enemy SP per second [ASSUMED] and 莫非王土 delay after each 王权号令 [ASSUMED]. */
const ENEMY_SP_PER_SEC = 1, ANIMATE_DELAY = 2;
/** 【王权号令】's official clip (RangedAttack Skill_1 of the equip / equipA abilities), s — its cooldown counts from it. */
const DECREE_CLIP = 3.667;
/**
 * 伤心的大锁 (boss_13) — every number below names its source; the enemy's own blackboards
 * (`hprecovery.hp_recovery_per_sec_by_max_hp_ratio` 0.0025, `aoetrigger.stack_cnt` 20,
 * `aoetrigger.warning_stack_cnt` 10, `aoe.atk_scale` 1.5, `shield.hp_ratio` 0.05, `shield.interval` 20,
 * `movespeedup.move_speed` 2, `summon.csdoll_summon[N].{interval,duration}`) are read through T()/ab where they exist.
 *   · 自愈 0.25 %/s: blackboard `hprecovery.hp_recovery_per_sec_by_max_hp_ratio` 0.0025 = PRTS 「每秒回复最大生命值0.25%」.
 *   · 保护屏障 45000 (300000 × 15 %): PRTS 技能 保护屏障 「获得可吸收相当于自身最大生命值15%的全类型伤害的屏障」 +
 *     数值换算. The data's `shield.hp_ratio` is 0.05 and no source says what the gap is — the PRTS 15 % is used
 *     [ASSUMED, the value the page's own 数值换算 section derives].
 *   · 受击反击 800 (800 × 100 %): PRTS 天赋 「每受到20次可触发受击回复的伤害后…造成自身攻击力100%的法术溅射伤害」 —
 *     the page notes the data's `aoe.atk_scale` 1.5 「因为不明原因并未生效，故页面取 100%」. Warning at the 10th
 *     (`aoetrigger.warning_stack_cnt`). 计数只算**可触发受击回复**的伤害（生命流失 / 反伤 / `noSp` 的持续伤害不算），
 *     并且加了**最小间隔 4 s**（`DOLL_AOE_MIN_IV`，业主 2026-11-01 拍板的有意偏离，理由见该常量的注释）。
 *   · 屏障期间全场其他敌人 move speed 200 %: PRTS 「移动速度最终提升至200%」 (`movespeedup.move_speed` 2).
 *   · 终结 480 s: PRTS 技能 终结 + the data's `Doom` (cd/icd 480, `value` −30, `atk_scale` 2).
 */
const DOLL_SELF_HEAL = 0.0025;
const DOLL_BARRIER_RATIO = 0.15, DOLL_BARRIER_SUMMON_IV = 20;
const DOLL_AOE_HITS = 20, DOLL_AOE_WARN = 10, DOLL_AOE_SCALE = 1;
/**
 * 受击反击的**最小间隔**（秒）—— 有意偏离官方，业主 2026-11-01 拍板：「大锁的受击反击溅射加最小间隔 4 秒」。
 * 官方口径只有「每受到20次可触发受击回复的伤害后」这一条，没有间隔下限；本模式 8~12 名干员全在打一个静止、全场
 * 射程的领袖，20 次受击 1~3 秒就攒满，于是全场 100 % 攻击力的法术溅射变成每 1~2 秒一发，开场就把盘面打穿
 * （业主报障「大锁开局秒人」）。缺省值 = 大锁自己的攻击间隔（`e.s.interval` = 4.0 s，数据 bat 4 / aspd 100），
 * blackboard 里有 `aoetrigger.min_interval` 就听它的（0 = 关掉这道闸，回到官方口径）。
 * [ASSUMED] 第一发也按「上场后满 minIv 秒」算（`P.burstAt` 从 `b.time` 起算），否则开场那一发仍然立刻落地。
 */
const DOLL_AOE_MIN_IV = 4;
const DOLL_RUSH_MUL = 2, DOLL_RUSH_KEY = 'boss:dollRush', DOLL_RUSH_FRESH = 0.6;
const DOLL_BARRIER_KEY = 'boss:dollBarrier';
/**
 * The 召唤 ladder. PRTS lists the spawn times (24/48/72 s 第一类, 110/130/150/170 s 第二类, then every 16 s after 180 s,
 * 「不含第180s时」) but not the entries; the data carries the schedule — `summon.csdoll_summon[1]` interval 24
 * duration 90, `[2]` interval 20 duration 180, `[3]` interval 16 — i.e. three chained windows, each starting where the
 * previous one ends: 0→90 every 24 s (= 24/48/72), 90→180 every 20 s (= 110/130/150/170), 180→∞ every 16 s (= 196, 212 …).
 * That reproduces the PRTS times exactly, so the chain is read from the blackboard and the `start`/`until` windows are
 * the ones its `duration` keys imply [ASSUMED: the level's branches csdoll_1/2/3 that name the actual enemies are not in
 * the cached tables, so each type stands in with a 剧团 enemy of this mode].
 */
const DOLL_SUMMONS = Object.freeze([
  Object.freeze({ key: 'enemy_2009_csaudc', iv: 24, start: 0, until: 90 }),      // 第一类: 骇笑看客 (the audience)
  Object.freeze({ key: 'enemy_2010_csdcr', iv: 20, start: 90, until: 180 }),    // 第二类: 绯红歌伶 (the singer)
  Object.freeze({ key: 'enemy_2011_csppt', iv: 16, start: 180, until: Infinity }), // 第三类: 剧场组装体 (the assembly)
]);
/**
 * 曼弗雷德 (boss_14) — the enemy's own talent blackboards carry every number: `Funnel_common.attack@attack_speed` 60,
 * `…@max_stack_cnt` 5, `…@duration` 6 (【专注】), `Shield.prob` 0.8 / `Shield.disable_duration` 30 /
 * `Shield[disable].stun` 8 (【军事训练】), `Funnel_s1.attack@atk_scale` 0.5 (first form), `Funnel_s2.atk_scale` 0.5
 * (浮游炮), `Reborn.duration` 20, `Reborn.interval` 0.8, `Reborn.invincible` 5, and the `Funnel_rage` skill's
 * `atk_scale` 0.3 (【枯木新枝】). The `<伦蒂尼姆城防副炮>` half of 【军事训练】 (闪避失效 30 s + 晕眩 8 s) has no
 * counterpart in this mode: nothing here is that device [ASSUMED, not modelled].
 * The first 血条 ends at a POOL ratio, not at a knock-out: the shared pool is the leader's HP and the field ends when it
 * empties, so a pooled leader cannot really die and come back (kitBlackSnake's [ASSUMED], DESIGN §20.10). The two 40000
 * bars are split 50 : 50, so the 重生 starts at 50 % of the pool.
 */
const MANFRI_REBORN_AT = 0.5, MANFRI_REBORN = 20, MANFRI_INVINCIBLE = 5;
const MANFRI_FOCUS_KEY = 'boss:manfriFocus';
const EQUIP_KEYS = Object.freeze(['enemy_10028_vtswd', 'enemy_10029_vtshld', 'enemy_10030_vtwand']);
const SHELL_KEY = 'enemy_9016_acstmr', ECHO_KEY = 'enemy_9023_acdums', PHANTOM_KEY = 'enemy_2017_csphts';

// ---------------------------------------------------------------------------------------------------------------
// per-battle state, template resolution

const STATE = new WeakMap();
function stOf(b) {
  let st = STATE.get(b);
  if (!st) { st = { tpl: undefined, mirrored: new Set() }; STATE.set(b, st); }
  return st;
}

const pairEq = (a, b) => Array.isArray(a) && Array.isArray(b) && Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

/** The wave template this battle was built from (or null). */
export function templateOf(b) {
  const st = stOf(b);
  if (st.tpl !== undefined) return st.tpl;
  const o = b.opts || {};
  for (const cand of [o.waveTemplate, o.template, o.templateId, o.waveId]) {
    if (!cand) continue;
    const t = typeof cand === 'string' ? b.data.getWave(cand) : cand;
    if (t && typeof t === 'object') { st.tpl = t; return t; }
  }
  let best = null, bestScore = 0;
  const ids = typeof b.data.waveIds === 'function' ? b.data.waveIds() : [];
  for (const id of ids) {
    const w = b.data.getWave(id);
    if (!w || !Array.isArray(w.spawns) || !Array.isArray(w.routes)) continue;
    if (!w.spawns.some((s) => s && s.tag === 'boss' && BOSS_KITS[s.key ?? s.enemyKey])) continue;
    if (w.routes.length !== b.routes.length) continue;
    let score = 1;
    if (w.routes.every((r, i) => { const n = normalizeRoute(r); const m = b.routes[i]; return m && pairEq(n.start, m.start) && pairEq(n.end, m.end); })) score += 8;
    if (/_s$/.test(id) === (b.players.length <= 1)) score += 1;
    if (score > bestScore) { best = w; bestScore = score; }
  }
  st.tpl = bestScore >= 9 ? best : null;
  return st.tpl;
}

const legSig = (legs) => legs.map((l) => `${l.t}:${l.r ?? ''},${l.c ?? ''},${l.time ?? ''}`).join('|');

/** Raw template route an enemy is walking (matched on compiled legs). */
function rawRouteOf(b, e, tpl) {
  if (!tpl || !e.route || !Array.isArray(e.route.legs)) return null;
  const sig = legSig(e.route.legs);
  for (const r of [...(tpl.routes || []), ...(tpl.extraRoutes || [])]) {
    if (!r) continue;
    try { if (legSig(compileRoute(normalizeRoute(r), b.rect)) === sig) return r; } catch { /* skip */ }
  }
  return null;
}

/** Fallback route from a position to the nearest goal. */
function toGoal(b, x, y, motion = 'WALK') {
  const ends = b.grid.specialTiles('end');
  let best = ends[0] ?? [Math.round(y), Math.round(x)], bd = Infinity;
  for (const p of ends) { const d = hypot(p[0] - y, p[1] - x); if (d < bd) { bd = d; best = p; } }
  return { motion, start: [y, x], end: best, checkpoints: [] };
}

/** The extra route of a template branch's first spawn (or null). */
function branchRoute(tpl, name) {
  const br = tpl && tpl.branches && tpl.branches[name];
  const s = Array.isArray(br) && Array.isArray(br[0]) ? br[0][0] : null;
  return (s && tpl.extraRoutes && tpl.extraRoutes[s.routeIndex]) || null;
}

/** Spawn one phase of a template branch. Returns the spawned enemies. The loop stops at MAX_ALIVE_ENEMIES and does not allocate a refusal per extra count. */
export function branchSpawn(b, tpl, name, phaseIdx, { fallback = null, mods = null, at = null } = {}) {
  const br = tpl && tpl.branches && tpl.branches[name];
  if (!Array.isArray(br) || !br.length) return fallback ? fallback() : [];
  const phase = br[Math.max(0, Math.min(phaseIdx, br.length - 1))] || [];
  const out = [];
  for (const s of phase) {
    if (!s || (s.action && String(s.action).toUpperCase() !== 'SPAWN')) continue;
    // placeholder slots (NF/N…) of branch spawns: the match may pass the round's replacements as opts.slotKeys
    const key = (s.slot && b.opts && b.opts.slotKeys && b.opts.slotKeys[s.slot]) || s.key || s.enemyKey;
    if (!key || !String(key).startsWith('enemy_')) continue;
    const route = tpl.extraRoutes && tpl.extraRoutes[s.routeIndex];
    const raw = s.count ?? 1;
    const want = typeof raw === 'number' && Number.isFinite(raw) ? Math.max(1, raw) : 1;
    const cap = Math.min(MAX_ALIVE_ENEMIES, want);
    for (let i = 0; i < cap; i++) {
      if (b.enemies.length >= MAX_ALIVE_ENEMIES && b.aliveEnemies().length >= MAX_ALIVE_ENEMIES) break;
      const u = b.spawnEnemy(key, { route: route || (at ? toGoal(b, at.x, at.y) : undefined), pos: route ? undefined : at ? [at.y, at.x] : undefined, tag: s.tag ?? null, countInTotal: s.unharmful ? false : undefined, mods });
      if (!u) break;
      out.push(u);
    }
  }
  return out;
}

/**
 * Spawn mods of a leader's mid-fight summon (死亡集群's 妖怪, 刺胄之弹, “裂管之音”/“断弦之音”, 不祥幻影): the round's enemy
 * effects (攻坚装备 / II / III, 补给线 / II, 急行军 — `enemy_attribute_mul` / `enemy_move_speed_mul` on 所有敌人, `enemy_exclude`
 * only 炎佑 and, for 补给线, the 器物) reach a summon like any enemy; only the leader's own HP, the server pool, is exempt
 * ("领袖单位于服务器的生命值加成不受上述加成影响", PRTS 下半). They come as the battle's `flags.enemyScale` (gd.enemyScale of the
 * boss round, set by the match — a BattleSpec flag, so browsers run the same); `hpRatio` = the skill's own summon HP ratio
 * (死亡集群 `summon.hp_ratio`), multiplied in. No flags (tests, tools): the ratio alone. Until 0.2.1 the summons took no
 * round effect at all (PR #272). 王权号令's equipment is left out: invulnerable, untargetable, it never fights.
 */
function summonMods(b, hpRatio = null) {
  const s = b.flags && b.flags.enemyScale;
  if (!s || typeof s !== 'object') return hpRatio ? { hpMul: hpRatio } : null;
  const m = { hpMul: (Number.isFinite(s.hpMul) && s.hpMul > 0 ? s.hpMul : 1) * (hpRatio || 1), atkMul: s.atkMul, speedMul: s.speedMul };
  if (s.supplyHpMul != null) m.supplyHpMul = s.supplyHpMul;
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// install

export function install(battle) {
  ensureInstalled(battle);
  battle.on('enemySpawn', ({ enemy }) => onSpawn(battle, enemy), { priority: 90 });
  // "最终攻势中，敌方领袖不会受到侵蚀损伤" (PRTS 卫戍协议：盟约/PRTS盟约记录 规则; research 06 §10.1): leaders ignore erosion gauge damage
  battle.on('elementHit', (c) => { if (c.target && c.target.isBoss && c.dmg.element === 'erosion') c.dmg.cancel = true; }, { priority: 100 });
}
export function registerMeta() {}

function onSpawn(b, e) {
  // 自缚 + 无法被阻挡 is a property of the BODY (`hitArea`), not of "having a leader kit": the 木桩 is on SELF_BOUND with a
  // 4.95 × 2.95 body but its kit lives in content/enemies/dummy.js, so this has to run before the BOSS_KITS early return.
  if (SELF_BOUND.includes(e.defId)) b.addBuff(e, { key: 'boss:selfBound', persist: true, flags: { noMove: true, selfBound: true, unblockable: true } });
  const kit = BOSS_KITS[e.defId];
  if (typeof kit !== 'function') return;
  const tpl = templateOf(b);
  const ab = abOf(b, e);
  let list = [];
  try { list = kit(ab, e, b, tpl) || []; } catch (err) { b._handlerError('content:bosses', e, err); }
  attach(b, e, list);
  // patrol loop for leaders / parts
  const raw = rawRouteOf(b, e, tpl);
  if (raw && Array.isArray(raw.steps) && raw.steps.some((s) => s && s.t === 'patrol')) attach(b, e, [patrolLoop()]);
  // mirrored leader for 2 players (boss_battle_multi_player)
  if (e.isBoss || e.tag === 'boss') mirror(b, e, tpl);
}

function patrolLoop() {
  return {
    tick(b, e) {
      const R = e.route;
      if (!R || !Array.isArray(R.legs) || R.legs.length < 2) return;
      if (R.legIdx >= R.legs.length - 1) { R.legIdx = 0; R.pts = null; R.waitLeft = null; }
    },
  };
}

function mirror(b, e, tpl) {
  const st = stOf(b);
  const br = tpl && tpl.branches && tpl.branches.boss_battle_multi_player;
  if (!Array.isArray(br) || !br.length || st.mirrored.has(e.defId) || (b.opts && b.opts.bossMirror === false)) return;
  if (b.players.length < 2 || e.mem.mirror) return;
  st.mirrored.add(e.defId);
  for (const s of br[0] || []) {
    const key = s.key ?? s.enemyKey;
    if (key !== e.defId) continue;
    b.after(Math.max(0, (s.time ?? 0) - b.time), () => {
      if (b.aliveEnemies().filter((o) => o.defId === key && o.isBoss).length >= 2) return; // the match already did it
      const route = tpl.extraRoutes && tpl.extraRoutes[s.routeIndex];
      const u = b.spawnEnemy(key, { route: route || undefined, tag: 'boss', mods: e.mods });
      if (u) u.mem.mirror = true;
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// shared bits

const opsOnly = (list) => list.filter((u) => u.kind === 'op');
const nearestOf = (b, e, pred) => {
  let best = null, bd = Infinity;
  for (const o of b.enemies) { if (!o.alive || o === e || !pred(o)) continue; const d = hypot(o.x - e.x, o.y - e.y); if (d < bd) { bd = d; best = o; } }
  return best;
};
/** Apply a floor to an enemy whose data attack speed is 0 (skill-driven leaders: 铳/管/弦). */
function aspdFloor(b, e, extra = 0) {
  const rawAspd = e.def.raw && e.def.raw.stats ? Number(e.def.raw.stats.aspd) : NaN;
  if (!(rawAspd === 0)) return;
  b.addBuff(e, { key: 'boss:aspd', persist: true, mods: { aspd: Math.max(ASPD_FLOOR, rawAspd + extra) - e.base.aspd } });
}
/**
 * Engine target priority (blocker → taunt → latest deployed), made fair for two players on one boss field: within the top
 * priority tier the picks alternate between the players' units, starting with the other player each call. Both
 * players deploy at t = 0, so "latest deployed" alone would always single out the second player [ASSUMED fairness
 * rule]. `P.turn` keeps the rotation.
 */
export function fairOrder(b, e, list, P) {
  const l = byPriority(e, list);
  if (b.players.length < 2 || l.length < 2) return l;
  const key = (u) => `${e.blockedBy === u ? 0 : 1}|${u.s.taunt || 0}`;
  const top = key(l[0]);
  const tier = l.filter((u) => key(u) === top), rest = l.filter((u) => key(u) !== top);
  const ids = b.players.map((p) => p.playerId);
  P.turn = ((P.turn ?? -1) + 1) % ids.length;
  const queues = ids.map((pid) => tier.filter((u) => u.ownerId === pid));
  const out = [];
  for (let k = 0; out.length < tier.length && k < tier.length * ids.length + ids.length; k++) {
    const q = queues[(P.turn + k) % ids.length];
    if (q.length) out.push(q.shift());
  }
  for (const u of tier) if (!out.includes(u)) out.push(u);
  return out.concat(rest);
}

/**
 * Stun + phys DoT on the 3×3 around (r, c), credited to `src` (胄). The blast is a flying unit's — `by`: 刺胄之弹 /
 * 斩胄之剑 / 破胄之锤 (PRTS 行动方式 飞行) — and its damage 无来源, so 对地规避 does not stop it: `ignoreSelect` (an airborne
 * 起飞 ally in the 3×3 is stunned and hurt like the others, although the credited 胄 walks). It is still that unit's area
 * selection (PRTS: "令自身周围8格内的所有我方单位…" / "…无视迷彩，可对空", no 无视无法选择): areaAlliesInTiles of `by` — no
 * 隐匿 ally, the one blocking it included (GitHub #97; 掷剑 / 掷锤's "无视无法选择" is their pick of the operator they fly at, not the blast).
 */
function stunBlast(b, src, by, r, c, stun, dot, dur, kind) {
  b.fx('explode', { x: c, y: r, r: 1.5, kind, tiles: 'box' });
  for (const u of areaAlliesInTiles(b, by, r, c, 'box', 1)) {
    if (stun > 0) b.applyStatus(u, 'stun', { duration: stun, source: src, ignoreSelect: true });
    if (dot > 0 && dur > 0) b.addBuff(u, { key: `boss:${kind}Dot`, duration: dur, refresh: 'replace', interval: 1, visible: true,
      onTick: ({ battle, unit }) => battle.dealDamage(src, unit, { amount: dot, type: 'phys', canDodge: false, ignoreSelect: true, tags: ['enemyAbility', kind] }) });
  }
}
/** Distance from point p to segment a–b. */
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// ---------------------------------------------------------------------------------------------------------------
// 假想敌：胄 (boss_1 / boss_8) + 刺胄之弹 + 斩胄之剑 / 破胄之锤

function kitHelm(ab, e, b, tpl) {
  const s1 = ab.sk['1'], s2 = ab.sk['2'];
  const lowRatio = T(ab, '1.hp_ratio') ?? 0, lowScale = T(ab, '1.damage_scale') ?? 1;
  const P = { low: false };
  const range = () => e.base.rangeRadius || 8;
  // 灭顶之灾 "触发索敌和普通攻击相同：选择攻击范围内攻击力最高的1名我方干员" (PRTS 技能, both copies)
  const shellTargets = (b2) => opsOnly(targetsNear(b2, e, range()));
  return [
    {
      spawn(b2, e2, a, ab2) { ab2.atkType = 'arts'; },
      before(c, b2, e2) { const l = targetsNear(b2, e2, range()); if (l.length) c.targets = [b2.rng.pick(l)]; }, // 随机选择目标
      attack(c, b2, e2) { const t = c.targets[0]; if (t) b2.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'helmRay' }); },
      iv: 0.25,
      tick(b2, e2) {
        if (P.low || !(e2.hpRatio < lowRatio)) return;
        P.low = true;                                     // <20 %: damage taken ×0.5 (no extra shell: see 灭顶之灾)
        b2.addBuff(e2, { key: 'boss:helmGuard', persist: true, visible: true, mods: { physTakenMul: lowScale, artsTakenMul: lowScale } }); // 物理与法术伤害降低
        b2.fx('phase', { x: e2.x, y: e2.y, id: e2.id, kind: 'helmLow' });
      },
    },
    s1 && {
      // 【灭顶之灾】's official ability is a RangedAttack (Skill_1, 2.333 s): it takes the normal attack's turn (PRTS
      // 「触发索敌和普通攻击相同」; enemies.js attackSlotSkill) and its cooldown counts from the clip's end.
      cd: s1.cd, icd: s1.icd, sk: s1, atk: true, clip: 2.333, cond: (b2) => shellTargets(b2).length > 0,
      // 【灭顶之灾】 one shell, also below 20 %: the handbook's "额外发射<刺胄之弹>" is wrong in game (PRTS 能力修正 原因 6
      // "描述与游戏实际表现不符合": "【灭顶之灾】不会额外发射") and no blackboard holds a second shell (skill 1 has none)
      fire(b2, e2) {
        const t = shellTargets(b2).sort((p, q) => q.s.atk - p.s.atk || aggroCmp(p, q))[0];
        if (t) fireShell(b2, e2, t);
      },
    },
    s2 && {
      cd: s2.cd, icd: s2.icd, sk: s2,
      // 【死亡集群】: a drone on the branch route; when it dies (PRTS 能力修正 "该无人机单位死亡时", whoever kills it) the leader
      // loses hp_ratio × max HP. Drone HP: `summon.hp_ratio` (隐秘核心 only) scales it [ASSUMED: the summon's max HP]; the
      // `max_hp` 0.5 both copies carry is not read [ASSUMED] — no source says what it does (PRTS 技能 lists the 2 % only,
      // the 妖怪 page has no summon rule, the level gives the 妖怪 no override; as an attribute key it would be +50 %).
      fire(b2, e2) {
        const hpMul = s2.bb['summon.hp_ratio'] > 0 ? s2.bb['summon.hp_ratio'] : null;
        const key = s2.bs.enemy_key ?? 'enemy_1005_yokai';
        const drones = branchSpawn(b2, tpl, s2.bs.branch_id ?? 'boss_summon_enemy', 0, {
          mods: summonMods(b2, hpMul), at: { x: e2.x, y: e2.y },
          fallback: () => [b2.spawnEnemy(key, { pos: [e2.y, e2.x], route: toGoal(b2, e2.x, e2.y, 'FLY'), mods: summonMods(b2, hpMul) })].filter(Boolean),
        });
        b2.fx('summon', { x: e2.x, y: e2.y, id: e2.id, key, n: drones.length });
        const ratio = s2.bb.hp_ratio ?? 0;
        for (const d of drones) attach(b2, d, [{
          death(c, b3) {
            if (c.reason !== 'killed' || !(ratio > 0)) return;                 // a leak is no death
            const boss = e2.alive ? e2 : b3.aliveEnemies().find((o) => o.isBoss && o.defId === e2.defId);
            const by = c.killer && c.killer.side === 'ally' ? c.killer : null;  // credited to the killing operator
            if (boss) { b3.loseHp(boss, droneLinkBase(boss) * ratio, { source: by, noHitLimit: true }); b3.fx('beam', { x: d.x, y: d.y, from: d.id, to: boss.id, kind: 'droneLink' }); }
          },
        }]);
      },
    },
  ];
}

/**
 * Max HP the 死亡集群 drone link reads (DRONE_LINK_BASE): 'pool' = the leader's shown max HP (the shared pool), 'unit' =
 * the unit's data max HP (template × spawn hpMul).
 */
export function droneLinkBase(boss, base = DRONE_LINK_BASE) {
  if (base !== 'unit' || !boss.def || !(boss.def.maxHp > 0)) return boss.s.maxHp;
  const m = boss.mods && Number(boss.mods.hpMul);
  return boss.def.maxHp * (Number.isFinite(m) && m > 0 ? m : 1);
}

/** Launch a 刺胄之弹 from `boss` at `target`'s tile. */
function fireShell(b, boss, target) {
  const tr = target.tileR, tc = target.tileC;
  const sh = b.spawnEnemy(SHELL_KEY, { pos: [boss.y, boss.x], route: { motion: 'FLY', start: [boss.y, boss.x], end: [tr, tc], steps: [{ t: 'wait', s: 99999 }] }, tag: 'part', countInTotal: false, ownerPlayerId: boss.ownerId, mods: summonMods(b) });
  if (!sh) return null;
  sh.mem.ab.shell = { tr, tc, boss };
  b.fx('shell', { x: boss.x, y: boss.y, id: sh.id, tx: tc, ty: tr, r: 1.5, kind: 'helmShell' });
  return sh;
}

function kitShell(ab, e) {
  const stun = T(ab, 'killed.duration') ?? 0, dot = T(ab, 'killed.value') ?? 0;
  return [{
    spawn(b, e2) {
      setHits(e2, e2.base.maxHp); hitCount(b, e2, true);                      // 需要数次攻击击倒 (× the round's HP: summonMods)
      b.addBuff(e2, { key: 'boss:shellGuard', persist: true, flags: { noDisplace: true } }); // 失衡免疫 (PRTS 天赋; also 静态刚体)
    },
    tick(b, e2, a, dt) {
      const s = e2.mem.ab.shell;
      if (!s || a.done) return;
      if (!stepToward(e2, s.tc, s.tr, e2.s.moveSpeed * MOVE_SCALE * dt)) return;
      a.done = true;                                            // arrival: 3×3 long stun + phys DoT
      stunBlast(b, s.boss && s.boss.alive ? s.boss : e2, e2, s.tr, s.tc, stun, dot, stun, 'helmShell');
      b.kill(e2, null);
    },
  }];
}

/**
 * “斩胄之剑” / “破胄之锤” (PRTS 天赋 + 技能 掷剑 / 掷锤; numbers from skill 1's blackboard).
 *   初始模式 ('hover'): 无敌 + 自缚 [ASSUMED: also untargetable, so operators spend no attacks on it]; AoE physical attack
 *     on every ally in its range (锤 150 % ATK, BLADE_ATK_SCALE).
 *   掷剑 (skill 1 cd / icd, an operator on the field) → 出击模式 ('dive'): no normal attack, vulnerable; blinks to the start
 *     of its `<hand>_blink` route and flies at the tile of the lowest-ATK operator (无视无法选择).
 *   Arriving (no 【瘫痪】): `stun` s stun + `dot_damage`/s for `dot_duration` s on the 3×3 around it, then it is replaced.
 *   Once, after `max_hit_cnt` damage instances: 【瘫痪】 ('down') — `special_stun_duration` s, but it ends with its own
 *     `stun` s stun ("该晕眩结束时也会结束【瘫痪】"): ground unit, damage taken ×`damage_scale`; when it ends, replaced.
 *   Replaced: a new 初始模式 copy with its current HP is summoned on its `<hand>_origin` route (at home without a template),
 *     then it is killed (强制击杀自身; a part: no kill count, no bounty). The copy is a new unit [ASSUMED: only its HP is
 *     inherited] — its 掷剑 starts from the initial cooldown again, so the data's cooldown (80 s) never comes into play.
 *   Every damage it takes is lost by 假想敌：胄 too (BLADE_TRANSFER = PART_TRANSFER 1, 无来源, credited to the attacker).
 */
function kitBlade(ab, e, b, tpl) {
  const s = ab.sk['1'];
  const bb = s ? s.bb : {};
  const hand = BLADE_HAND[e.defId];
  const P = { state: 'hover', home: { x: e.x, y: e.y }, hits: 0, target: null };
  const leader = (b2) => nearestOf(b2, e, (o) => o.isBoss && /enemy_9013_acstmk/.test(o.defId));
  const hover = (b2, on) => {
    if (on) b2.addBuff(e, { key: 'boss:hover', persist: true, visible: true, flags: { invulnerable: true, untargetable: true } });
    else b2.removeBuff(e, 'boss:hover');
  };
  const replace = (b2, e2) => { // 以关卡预设路径召唤一个继承自身生命值的初始模式的 copy，随后强制击杀自身
    P.state = 'gone';
    e2.motion = 'FLY';
    const origin = hand ? branchRoute(tpl, `${hand}_origin`) : null;
    const home = [P.home.y, P.home.x];
    const n = b2.spawnEnemy(e2.defId, {
      route: origin || { motion: 'FLY', start: home, end: home, steps: [{ t: 'wait', s: 99999 }] }, pos: origin ? undefined : home,
      tag: e2.tag, countInTotal: false, mods: e2.mods, ownerPlayerId: e2.ownerId,
    });
    if (n) { n.hp = Math.min(n.s.maxHp, e2.hp); b2.fx('blink', { x: n.x, y: n.y, id: n.id, fx: e2.x, fy: e2.y }); }
    b2.kill(e2, null);
  };
  const shotDown = (b2, e2) => { // 【瘫痪】
    P.state = 'down';
    e2.motion = 'WALK';                                              // 变为地面单位（不改变寻路方式）
    const stun = bb.stun ?? 0;
    b2.applyStatus(e2, 'stun', { duration: stun, source: null, force: true });
    b2.addBuff(e2, { key: 'boss:downed', duration: Math.min(bb.special_stun_duration ?? stun, stun), visible: true,
      mods: { dmgTakenMul: bb.damage_scale ?? 1 }, onExpire: () => { if (e2.alive && P.state === 'down') replace(b2, e2); } });
    b2.fx('phase', { x: e2.x, y: e2.y, id: e2.id, kind: 'shotDown' });
  };
  return [
    {
      spawn(b2, e2) {
        hover(b2, true);
        // 自缚 (moved by hand) · 不可阻挡 · 失衡免疫 (PRTS 天赋 "{{特殊机制|静态刚体}}，不可阻挡、失衡免疫…" — data `staticBody` too)
        b2.addBuff(e2, { key: 'boss:anchor', persist: true, flags: { noMove: true, selfBound: true, unblockable: true, noDisplace: true } });
        if (BLADE_ATK_SCALE[e2.defId]) e2.profile.atkScale = BLADE_ATK_SCALE[e2.defId];
        e2.profile.canTarget = (u) => !u.isFlying;   // "…不可对空" (below)
      },
      // 范围物理伤害 — "普通攻击对攻击范围内的所有我方单位造成…物理普通伤害，不可对空": a normal attack on every operator it can target
      // (canTargetAlly: no 隐匿 or 迷彩 one — it is never blocked —, PRTS 选择器: a normal attack does not ignore 迷彩; until
      // 0.1.2 it took them all, `ranged: false`), never a flying ally (the 炎佑 dragon — until 0.2.1 it was hit)
      before(c, b2, e2) { const l = targetsNear(b2, e2, e2.base.rangeRadius || 1.6).filter((u) => !u.isFlying); if (l.length) c.targets = l; },
      taken(c, b2, e2) {
        if (c.amount > 0) { // 受到伤害时令假想敌：胄受到等量的无来源生命流失 (【瘫痪】; 出击模式 [ASSUMED], see PART_TRANSFER)
          const L = leader(b2);
          const src = c.source || c.credit;                                    // a 无来源 burst still passes on (credited)
          if (L) b2.loseHp(L, c.amount * BLADE_TRANSFER, { source: src && src.side === 'ally' ? src : null, from: c.dmg, sourceless: true });
        }
        if (P.state === 'dive' && e2.alive && ++P.hits >= (bb.max_hit_cnt ?? Infinity)) shotDown(b2, e2); // 仅1次
      },
      tick(b2, e2, a, dt) {
        if (P.state !== 'dive' || !canCast(e2, false, b2)) return;                         // a stunned blade does not fly on
        const t = P.target;
        if (!stepToward(e2, t.c, t.r, e2.s.moveSpeed * MOVE_SCALE * dt)) return;
        // arrival: 3×3 stun + DoT (无来源: credited to 胄, as the shell's), then the 初始模式 copy takes over
        stunBlast(b2, leader(b2) || e2, e2, t.r, t.c, bb.stun ?? 0, bb.dot_damage ?? 0, bb.dot_duration ?? 0, 'bladeDive');
        replace(b2, e2);
      },
    },
    s && {
      cd: s.cd, icd: s.icd, sk: s, cond: (b2) => P.state === 'hover' && opsOnly(allTargets(b2, e)).length > 0, // 存在至少1名可选我方干员
      fire(b2, e2) { // 【掷剑】/【掷锤】 → 出击模式
        const t = opsOnly(b2.allies()).sort((p, q) => p.s.atk - q.s.atk || aggroCmp(p, q))[0];
        if (!t) return;
        P.state = 'dive'; P.hits = 0; P.target = { r: t.tileR, c: t.tileC };
        hover(b2, false);
        b2.addBuff(e2, { key: 'boss:sortie', persist: true, flags: { disarm: true } }); // 出击模式：不进行普通攻击
        const blink = hand ? branchRoute(tpl, `${hand}_blink`) : null;
        if (blink && Array.isArray(blink.start)) {
          const from = { x: e2.x, y: e2.y };
          e2.x = blink.start[1]; e2.y = blink.start[0];
          b2.fx('blink', { x: e2.x, y: e2.y, id: e2.id, fx: from.x, fy: from.y });
        }
        b2.fx('charge', { x: e2.x, y: e2.y, id: e2.id, tx: t.tileC, ty: t.tileR, kind: 'bladeDive' });
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// 假想敌：铳 (boss_2 / boss_9) + 碎铳之簧

const isGun = (o) => /enemy_9017_achunt/.test(o.defId);
const isSpring = (o) => /enemy_90(18|19|20)_actrp/.test(o.defId);

function kitGun(ab, e, b) {
  const hidden = /_2$/.test(e.defId);
  const step = T(ab, '2.attack_speed') ?? 0, maxN = T(ab, '2.max_stack_cnt') ?? 0;
  const P = { last: null, n: 0, charge: null };
  const range = () => e.base.rangeRadius || 2;
  const setAspd = (b2) => aspdFloor(b2, e, step * P.n);
  const s1 = ab.sk['1'], s2 = ab.sk['2'], s3 = ab.sk['3'];
  const groundTargets = (b2) => allTargets(b2, e).filter((u) => u.ground);
  const list = [
    {
      spawn(b2, e2) { b2.addBuff(e2, { key: 'boss:unblockable', persist: true, flags: { unblockable: true } }); setAspd(b2); },
      before(c, b2, e2) { const l = targetsNear(b2, e2, range()); if (l.length) c.targets = [l.sort((p, q) => q.s.def - p.s.def || aggroCmp(p, q))[0]]; }, // 优先攻击防御力最高的单位
      attack(c, b2) {
        const t = c.targets[0];
        if (t === P.last) P.n = Math.min(maxN, P.n + 1); else { P.last = t; P.n = 0; }
        setAspd(b2);
      },
      dealt(c, b2, e2) { elem(b2, e2, c.target, 'erosion', e2.s.atk * (T(ab, '1.ep_damage_ratio') ?? 0)); }, // 攻击时附带侵蚀损伤
      tick(b2, e2, a, dt) {
        const ch = P.charge;
        if (!ch || unbalancedNow(b2, e2)) return;                              // (失衡: no scripted move meanwhile)
        const t = ch.target;
        const sp = (e2.s.moveSpeed + (T(ab, '3.move_speed') ?? 0)) * MOVE_SCALE * dt;
        const nx = e2.x, ny = e2.y;
        const arrived = stepToward(e2, t.x, t.y, sp);
        if (!b2.grid.groundPassable(Math.round(e2.y), Math.round(e2.x))) { e2.x = nx; e2.y = ny; }
        // "对进入自身0.35半径范围内的我方单位（包括飞行单位）造成一次…": an area selection (areaAllies)
        for (const u of areaAllies(b2, e2, e2.x, e2.y, CHARGE_RADIUS)) if (!ch.hit.has(u)) { ch.hit.add(u); hurt(b2, e2, u, e2.s.atk * (T(ab, '3.atk_scale') ?? 1), 'phys'); }
        if (arrived || b2.time >= ch.until || (e2.x === nx && e2.y === ny)) {
          P.charge = null;
          b2.removeBuff(e2, 'boss:charge');
          if (e2.route) e2.route.pts = null;
        }
      },
    },
    s1 && {
      cd: s1.cd, icd: s1.icd, sk: s1, cond: (b2) => groundTargets(b2).length > 0 && !P.charge,
      fire(b2, e2) { // 【最终之罚】 charge at the highest-DEF ground unit
        const t = groundTargets(b2).sort((p, q) => q.s.def - p.s.def || aggroCmp(p, q))[0];
        if (!t) return;
        const dur = T(ab, '3.duration') ?? 0;
        P.charge = { target: { x: t.x, y: t.y }, until: b2.time + dur, hit: new Set() };
        b2.addBuff(e2, { key: 'boss:charge', duration: dur, visible: true, flags: { noMove: true, disarm: true } });
        b2.fx('charge', { x: e2.x, y: e2.y, id: e2.id, tx: t.x, ty: t.y, kind: 'finalPenance' });
      },
    },
  ];
  if (hidden) {
    // PRTS 未尽的告解: another gun OR spring keeps the reduction. Refresh on hit as well so the first hit and
    // a hit immediately after the last companion dies see the current condition, not a stale polling result.
    const confession = (b2, e2) => {
      const other = b2.enemies.some((o) => o !== e2 && o.alive && (isGun(o) || isSpring(o)));
      if (other) {
        const m = T(ab, '4.damage_scale') ?? 1;
        b2.addBuff(e2, { key: 'boss:confession', duration: 0.35, refresh: 'replace', mods: { physTakenMul: m, artsTakenMul: m } });
      } else b2.removeBuff(e2, 'boss:confession');
    };
    list.push({ iv: 0.25, tick: confession, hitIn(c, b2, e2) { confession(b2, e2); } });
    if (s3) list.push({
      iv: s3.bb.interval ?? 1,
      tick(b2, e2) { // 【盲信之誓】 links: phys per second on operators standing on a line ("无视无法选择、迷彩": 起飞 too)
        for (const sp of b2.enemies) {
          if (!sp.alive || !isSpring(sp)) continue;
          b2.fx('link', { x: e2.x, y: e2.y, from: e2.id, to: sp.id, kind: 'faithLink', dur: s3.bb.interval ?? 1 });
          for (const u of b2.allies()) if (segDist(u.x, u.y, e2.x, e2.y, sp.x, sp.y) <= LINK_WIDTH) hurt(b2, e2, u, s3.bb.value ?? 0, 'phys', { ignoreSelect: true, tags: ['faithLink'] });
        }
      },
    });
    if (s2) list.push({
      cd: s2.cd, icd: s2.icd, sk: s2, cond: (b2) => b2.enemies.some((o) => o.alive && isSpring(o)),
      fire(b2, e2) { // 【末日布道】 springs chase 铳 for the whole 5 s gain, invulnerable, trampling operators (kitSpring)
        // PRTS “碎铳之簧” 追逐模式 "不进行普通攻击": `disarm` for the dash (until 0.1.3 it kept shooting while it ran).
        // Each gun casts on its own data timer, and a cast takes every spring — on a pair field the later of the two
        // calls retargets them all to its gun (handbook 「持续召唤场上所有“碎铳之簧”向自身移动」; no stagger, no lock while
        // a chase runs: PR #347's pair coordination is not taken, the data has neither)
        for (const sp of b2.enemies) {
          if (!sp.alive || !isSpring(sp) || !sp.mem.ab) continue;
          sp.mem.ab.dash = { until: b2.time + (s2.bb.dog_duration ?? 0), mul: 1 + (s2.bb.move_speed ?? 0), gun: e2, hit: new Set() };
          b2.addBuff(sp, { key: 'boss:dash', duration: s2.bb.dog_duration ?? 0, visible: true, flags: { invulnerable: true, noMove: true, unblockable: true, disarm: true } });
          b2.fx('dash', { x: sp.x, y: sp.y, id: sp.id, tx: e2.x, ty: e2.y });
        }
      },
    });
  }
  return list;
}

function kitSpring(ab, e) {
  const kind = /9018/.test(e.defId) ? 'arts' : /9019/.test(e.defId) ? 'element' : 'hits';
  const scale = T(ab, '1.damage_scale') ?? 1, regen = T(ab, '1.regenerate_duration') ?? 0;
  const P = { up: false, barrier: 0, hits: 0, downAt: null };
  const gun = (b) => nearestOf(b, e, (o) => isGun(o));
  const raise = (b) => {
    P.up = true;
    if (kind === 'arts') P.barrier = e.s.maxHp * (T(ab, '1.shield_ratio') ?? 0);
    if (kind === 'hits') P.hits = T(ab, '1.block_damage_max_times') ?? 0;
    b.addBuff(e, { key: 'boss:springShield', persist: true, visible: true, flags: { unblockable: true } }); // 护盾生效时，自身无法被阻挡
    b.fx('phase', { x: e.x, y: e.y, id: e.id, kind: `spring_${kind}` });
  };
  const drop = (b) => { P.up = false; P.downAt = b.time; b.removeBuff(e, 'boss:springShield'); b.fx('shieldBreak', { x: e.x, y: e.y, id: e.id }); };
  const sk = ab.sk['1'];
  return [
    {
      spawn(b) { raise(b); },
      hitIn(c, b, e2) {
        if (!P.up) return;
        const ty = c.dmg.type;
        if (kind === 'arts') {                           // 法术屏障: absorbs arts (after RES, like a shield); phys ×0.1 + counter
          if (ty === 'arts') {
            P.barrier -= absorbArts(c, P.barrier);
            if (P.barrier <= 1e-6) { P.barrier = 0; drop(b); }
          } else if (ty === 'phys') {
            c.dmg.mul *= scale;
            // the counter "对来源造成…无来源物理附加伤害" picks its attacker directly — no selection, so an airborne 起飞
            // attacker takes it too (PRTS 异常效果 无法选择: "'直接选中'的能力…不受这些仅在选择时生效的异常效果制约")
            const s = c.source, o = { ignoreSelect: true, tags: ['counter', 'springCounter'] };
            if (s && s.side === 'ally' && s.alive) { hurt(b, e2, s, e2.s.atk * (T(ab, '1.atk_scale') ?? 0), 'phys', o); elem(b, e2, s, 'erosion', e2.s.atk * (T(ab, '1.ep_damage_ratio') ?? 0), o); }
          }
        } else if (kind === 'element') {                 // 元素护盾: phys/arts heavily reduced
          if (ty === 'phys' || ty === 'arts') c.dmg.mul *= scale;
        } else if (ty === 'phys' || ty === 'arts' || ty === 'true') { // 频次护盾: negates N hits
          c.dmg.cancel = true;
          if (--P.hits <= 0) drop(b);
        }
      },
      burst(c, b) { if (kind === 'element' && P.up) drop(b); },  // 自身元素损伤爆发时，护盾消失
      taken(c, b, e2) {
        if (!(c.amount > 0)) return;
        if (c.dmg.tags && c.dmg.tags.includes(SPRING_SHARE_TAG)) return;       // a share never passes on again
        const s0 = c.source || c.credit;                                       // a 无来源 burst still passes on (credited)
        const src = s0 && s0.side === 'ally' ? s0 : null;
        // 【盲信之誓】 受到伤害时令假想敌：铳受到等量的无来源生命流失 (PRTS); the even split to the other springs follows the
        // 隐秘核心 handbook ("传递给<假想敌：铳>和场上其他<“碎铳之簧”>") — not in the PRTS talent, [ASSUMED] amount
        const g = gun(b);
        if (g) b.loseHp(g, c.amount * PART_TRANSFER, { source: src, from: c.dmg, sourceless: true });
        const others = b.enemies.filter((o) => o.alive && o !== e2 && isSpring(o));
        for (const o of others) b.loseHp(o, (c.amount * PART_TRANSFER) / others.length, { source: src, from: c.dmg, tags: [SPRING_SHARE_TAG], sourceless: true });
      },
      tick(b, e2, a, dt) {
        if (!P.up && P.downAt != null && b.time - P.downAt >= regen) raise(b);
        const d = e2.mem.ab.dash;
        if (!d || unbalancedNow(b, e2)) return;                               // (失衡: no scripted move meanwhile)
        // 追逐模式 lasts the whole gain (PRTS 末日布道 "令全场的“碎铳之簧”获得5秒增益…增益期间切换为追逐模式"; “碎铳之簧”
        // 追逐模式 "持续追踪令其进入该形态的场上的假想敌：铳移动" — no arrival clause, unlike the 铳's own 冲锋模式): reaching
        // the gun does not end it, the spring keeps following the gun until the 5 s are over (PR #347 by @CXUtk; until
        // 0.2.1 it ended on arrival or within 1 tile). The casting gun dead: the nearest other gun; none left on the
        // field: it holds still, the gain running on.
        const g = d.gun && d.gun.alive ? d.gun : gun(b);
        if (g) stepToward(e2, g.x, g.y, e2.s.moveSpeed * d.mul * MOVE_SCALE * dt);
        // 追逐模式 "对进入自身0.35半径范围内的我方单位（包括飞行单位）造成一次攻击力100%的物理普通伤害" (until 0.1.3: radius 0.5)
        for (const u of areaAllies(b, e2, e2.x, e2.y, CHARGE_RADIUS)) if (!d.hit.has(u)) { d.hit.add(u); hurt(b, e2, u, e2.s.atk, 'phys'); }
        if (b.time >= d.until) { e2.mem.ab.dash = null; b.removeBuff(e2, 'boss:dash'); if (e2.route) e2.route.pts = null; }
      },
    },
    // while shielded, every (spCost+1)-th attack (enemy SP +1 per attack, as 粉碎攻坚手's official text) adds the shield's
    // special attack on that attack's target
    (kind === 'element' || kind === 'hits') && sk && {
      // the shielded (spCost+1)-th attack is the skill's: its slot for the client (castSlot, display only)
      before(c, b, e2, a) { if (P.up && ((a.n ?? 0) + 1) % nthOf(sk) === 0) castSlot(b, e2, sk); },
      attack(c, b, e2, a) {
        if (!P.up) return;
        a.n = (a.n ?? 0) + 1;
        if (a.n % nthOf(sk)) return;
        const t0 = c.targets.find((u) => u && u.alive);
        if (!t0) return;
        if (kind === 'element') { // bouncing element bullet: `times` targets, weaker after each bounce
          const times = sk.bb.times || 1, ratio = sk.bb.ep_damage_ratio || 0;
          let t = t0;
          const hit = new Set();
          for (let k = 0; k < times && t; k++) {
            hit.add(t);
            b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'springBullet' });
            elem(b, e2, t, 'erosion', e2.s.atk * ratio * powi(SPRING_BOUNCE_FALLOFF, k));
            const prev = t;
            t = areaAllies(b, e2, prev.x, prev.y, SPRING_BOUNCE_RANGE).filter((u) => !hit.has(u)).sort((p, q) => hypot(p.x - prev.x, p.y - prev.y) - hypot(q.x - prev.x, q.y - prev.y) || aggroCmp(p, q))[0];
          }
        } else { // 十连击
          b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t0.id, kind: 'springCombo' });
          for (let i = 0; i < SPRING_COMBO_HITS && t0.alive; i++) hurt(b, e2, t0, e2.s.atk * (sk.bb.atk_scale || 0), 'phys');
        }
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// 假想敌：管 (boss_3 / boss_10) + 假想敌：弦 + “余音”

const echoesOf = (b, form) => b.enemies.filter((o) => o.alive && o.defId === ECHO_KEY && o.mem.ab && o.mem.ab.form === form);

/** Switch an echo's form. */
export function setEchoForm(b, echo, form) {
  const ab = echo.mem.ab;
  if (!ab) return;
  ab.form = form;
  ab.strikes = 0;
  const mods = form === 'gold' ? { aspd: T(ab, '1.attack_speed') ?? 0 } : { atkPct: T(ab, '2.atk') ?? 0, moveMul: 1 - (T(ab, '2.move_speed') ?? 0) };
  b.addBuff(echo, { key: 'boss:echoForm', persist: true, visible: true, mods });
  b.fx('phase', { x: echo.x, y: echo.y, id: echo.id, kind: `echo_${form}` });
}

/**
 * Upper bound on pulses resolved in one `echoHit` call (2026-10-22). The queue is filled from inside its own loop:
 * a pulse hurts an ally, the ally's counter damages the echo, the echo's `taken` calls `echoHit` again, which pushes
 * another pulse `if (ab.pulsing) return` never stopped. With nothing removing the echo's hit-count HP that cycle never
 * ends — it spins the single-threaded server at 100% and every HTTP/WebSocket request hangs (live incident that night:
 * ~4 minutes of downtime until a restart, `applyHpLoss → dealDamage → emit` repeating in the debugger stack).
 * Legitimate recursion is "dozens" of pulses (a counter removing dozens of hit-count HP), so 256 leaves every real
 * case untouched and only cuts a runaway. Extra pulses beyond the cap are dropped; the queue is cleared either way.
 */
const MAX_ECHO_PULSES = 256;

/** An echo takes a strike/hit: pulse around it (PRTS “余音” "受到伤害时对半径1.6范围内的我方单位造成…": an area selection of the
 *  echo — no unblocking 隐匿 operator) and count towards the form switch. */
export function echoHit(b, echo) {
  const ab = echo.mem.ab;
  if (!ab || !echo.alive) return;
  // [ASSUMED] Resolve recursively earned pulses FIFO after the current pulse. A counter can remove dozens of
  // hit-count HP here; synchronous damaged → counter → pulse nesting used to trip the engine's 32-hook guard.
  // Keep the pulse earned by the lethal hit, too. No timer, extra RNG or skipped damage (DESIGN §30.24).
  (ab.pulses ||= []).push(echo.s.atk);
  if (ab.pulsing) return;
  ab.pulsing = true;
  try {
    for (let i = 0; i < ab.pulses.length && i < MAX_ECHO_PULSES; i++) {
      const atk = ab.pulses[i];
      b.fx('explode', { x: echo.x, y: echo.y, r: ECHO_PULSE_RADIUS, kind: 'echoPulse' });
      for (const u of areaAllies(b, echo, echo.x, echo.y, ECHO_PULSE_RADIUS)) {
        hurt(b, echo, u, atk * (T(ab, '3.atk_scale') ?? 0), 'arts');
        elem(b, echo, u, 'apoptosis', atk * (T(ab, '3.ep_damage_ratio') ?? 0));
      }
      const need = ab.form === 'gold' ? T(ab, '1.hit_times_to_switch') : T(ab, '2.hit_times_to_switch');
      ab.strikes = (ab.strikes ?? 0) + 1;
      if (echo.alive && need > 0 && ab.strikes >= need) setEchoForm(b, echo, ab.form === 'gold' ? 'dark' : 'gold');
    }
  } finally { ab.pulses.length = 0; ab.pulsing = false; }
}

function kitEcho(ab, e) {
  const s = ab.sk.Skill;
  return [
    {
      spawn(b, e2) { setHits(e2, e2.base.maxHp); hitCount(b, e2, true); e2.blockWeight = ECHO_BLOCK_WEIGHT; setEchoForm(b, e2, 'dark'); }, // hits × the round's HP (summonMods)
      taken(c, b, e2) { const s = c.source || c.credit; if (s && s.side === 'ally') echoHit(b, e2); }, // 受到伤害时以自身为中心造成一次范围伤害 (a 无来源 burst too)
    },
    s && {
      cd: s.cd, icd: s.icd, sk: s,
      fire(b, e2) { // 合奏
        const gold = e2.mem.ab.form === 'gold';
        const r = gold ? ECHO_ENSEMBLE_RADIUS.gold : ECHO_ENSEMBLE_RADIUS.dark;
        const ratio = gold ? T(ab, '4.ep_damage_ratio_passion') ?? 0 : T(ab, '4.ep_damage_ratio_depassion') ?? 0;
        b.fx('explode', { x: e2.x, y: e2.y, r, kind: gold ? 'ensembleGold' : 'ensembleDark' });
        for (const u of areaAllies(b, e2, e2.x, e2.y, r)) { hurt(b, e2, u, e2.s.atk, 'arts'); elem(b, e2, u, 'apoptosis', e2.s.atk * ratio); }
      },
    },
  ];
}

/** 管 / 弦 core: summon loop, strikes on its own form of 余音, skill. */
function pipeCore(ab, e, b, tpl, { form, prefix }) {
  const hi = T(ab, `1.${prefix}_t_1[high_hp].interval`) ?? 40, lo = T(ab, `1.${prefix}_t_1[low_hp].interval`) ?? hi, thr = T(ab, '1.hp_ratio') ?? 0;
  const key = ab.tS['1.enemy_key'] ?? ECHO_KEY;
  const P = { acc: 0, atk: Infinity, heldUntil: 0 };   // first strike as soon as an echo of its form exists (engine attack rule)
  const summon = (b2, e2) => {
    const got = branchSpawn(b2, tpl, 'summon_enemy', 0, { mods: summonMods(b2), at: { x: e2.x, y: e2.y }, fallback: () => [b2.spawnEnemy(key, { pos: [e2.y, e2.x], route: toGoal(b2, e2.x, e2.y), mods: summonMods(b2) })].filter(Boolean) });
    for (const u of got) if (u.defId === ECHO_KEY && form === 'gold') setEchoForm(b2, u, 'gold');
    b2.fx('summon', { x: e2.x, y: e2.y, id: e2.id, key, n: got.length });
  };
  return {
    spawn(b2, e2) { e2.profile.noAttack = true; aspdFloor(b2, e2); },
    tick(b2, e2, a, dt) {
      P.acc += dt;
      if (P.acc >= (e2.hpRatio < thr ? lo : hi)) { P.acc = 0; summon(b2, e2); }
      if (!canCast(e2, false, b2)) return;
      P.atk += dt;
      if (P.atk < e2.s.interval || b2.time < P.heldUntil) return;
      const t = b2.rng.pick(echoesOf(b2, form));                 // 优先攻击…形态余音
      if (!t) return;
      P.atk = 0;
      const cast = attackTurnSkill(b2, e2);                       // 裂管之奏 / 断弦之奏 take this attack's turn
      if (cast) {
        // [ASSUMED] a longer clip holds this custom attack loop too (管: 4.167 s clip over a 3 s interval).
        P.heldUntil = b2.time + (cast.clip || 0);
        return;
      }
      e2.lastAttackAt = b2.time;
      e2.stats.attacks++;
      b2.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: `${prefix}Strike` });
      echoHit(b2, t);
    },
  };
}

function kitPipe(ab, e, b, tpl) {
  const s = ab.sk['1'];
  return [
    pipeCore(ab, e, b, tpl, { form: 'dark', prefix: 'acduml' }),
    {
      death(c, b2) { for (const o of b2.aliveEnemies()) if (o.defId === 'enemy_9022_acdumm') b2.kill(o, null); }, // 弦 leaves with 管
    },
    s && {
      cd: s.cd, icd: s.icd, sk: s, atk: true, clip: 4.167, cond: (b2) => echoesOf(b2, 'dark').length > 0,
      fire(b2, e2) { // 【裂管之奏】 three strikes on every dark echo
        const r = s.bb.range_radius ?? 0, ep = s.bb.ep_damage_ratio ?? 0;
        for (const echo of echoesOf(b2, 'dark')) for (let k = 0; k < 3; k++) b2.after(k * PIPE_STRIKE_GAP, () => {
          if (!e2.alive || !echo.alive) return;
          b2.fx('explode', { x: echo.x, y: echo.y, r, kind: 'pipeStrike' });
          for (const u of areaAllies(b2, e2, echo.x, echo.y, r)) { hurt(b2, e2, u, e2.s.atk, 'arts'); elem(b2, e2, u, 'apoptosis', e2.s.atk * ep); }
          echoHit(b2, echo);
        }, { owner: e2 });
      },
    },
  ];
}

function kitString(ab, e, b, tpl) {
  const s = ab.sk['1'];
  return [
    pipeCore(ab, e, b, tpl, { form: 'gold', prefix: 'acdumm' }),
    { spawn(b2, e2) { b2.addBuff(e2, { key: 'boss:eternal', persist: true, flags: { invulnerable: true, untargetable: true } }); } }, // 永久无敌
    s && {
      cd: s.cd, icd: s.icd, sk: s, atk: true, clip: 3.333, cond: (b2) => echoesOf(b2, 'gold').length > 0,
      fire(b2, e2) { // 【断弦之奏】 AoE on every gold echo, which then turns dark
        const r = s.bb.range_radius ?? 0, ep = s.bb.ep_damage_ratio ?? 0;
        for (const echo of echoesOf(b2, 'gold')) {
          b2.fx('explode', { x: echo.x, y: echo.y, r, kind: 'stringStrike' });
          for (const u of areaAllies(b2, e2, echo.x, echo.y, r)) { hurt(b2, e2, u, e2.s.atk, 'arts'); elem(b2, e2, u, 'apoptosis', e2.s.atk * ep); }
          setEchoForm(b2, echo, 'dark');
        }
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// 盐风主教昆图斯 (boss_4)

function kitQuintus(ab, e, b, tpl) {
  const P = { stage: 0, t0: null, stageAt: null, tent: 0 };
  const stageSkills = [['Tidewater', 'Rockfall', 'SummonTentac'], ['TidewaterG1', 'RockfallG1', 'SummonTentacG1'], ['TidewaterG2', 'RockfallG2', 'SummonTentacG2', 'Doom']];
  const skills = [];
  const atkRatio = T(ab, 'epdamage.attack@ep_damage_ratio') ?? 0;
  // 【大潮】 / 【崩坍】 are attack-class (prefab ability MeleeAttack like the Attack; PRTS 「触发索敌和普通攻击相同」): they take
  // the attack's turn (enemies.js attackSlotSkill), equal priorities at random. Every skill's cooldown counts from the end
  // of its clip (QUINTUS_CLIP; PRTS 「同一技能的冷却时间于该技能结束时开始计时」): the third-form tide (3.5 + 1.667 s)
  // alternates with the attack instead of coming on top of it every 3.5 s. 断裂生殖 / 物种爆发 (AnimatedActionToOwnerAbility)
  // take the attack's turn too, with a trigger of their own (`own`: the abilities' `_allowNoTarget` 1), so they also come
  // with the attack ready and nothing in range (enemies.js onTick). 断裂生殖 「仅仍有未执行的小队动作指令时可触发」: its level branch
  // (blackboard branch_id; prefab MoveNextLevelBranch, not looping) is used up after its last phase; a template without the
  // branch keeps the random-target fallback with no limit.
  const tentLeft = (s) => {
    const br = tpl && tpl.branches && tpl.branches[s.bs.branch_id ?? 'dslily_dstnta'];
    return Array.isArray(br) && br.length ? br.length : Infinity;
  };
  const mk = (name, stage) => {
    const s = ab.sk[name];
    if (!s) return null;
    const kind = name.replace(/G\d$/, '');
    const phases = kind === 'SummonTentac' ? tentLeft(s) : Infinity;
    const a = { cd: s.cd, icd: s.icd, sk: s, stage, atk: true, own: !QUINTUS_ATTACK_SKILLS.has(kind), clip: QUINTUS_CLIP[kind] ?? 0,
      cond: () => P.stage === stage && P.tent < phases, fire: (b2, e2) => QUINTUS[kind](b2, e2, s, P, tpl) };
    skills.push(a);
    return a;
  };
  const list = [{
    spawn(b2, e2) { P.t0 = b2.time; P.stageAt = b2.time; e2.profile.maxTargets = 2; },
    before(c, b2, e2) { // 同时攻击防御最高的两个单位
      const l = targetsNear(b2, e2, e2.base.rangeRadius || 99).sort((p, q) => q.s.def - p.s.def || aggroCmp(p, q));
      if (l.length) c.targets = l.slice(0, 2);
    },
    dealt(c, b2, e2) { elem(b2, e2, c.target, 'neural', e2.s.atk * atkRatio); },
    iv: 0.25,
    tick(b2, e2) {
      const lost = 1 - e2.hpRatio;
      if (P.stage === 0 && (lost >= (T(ab, 'growup1.hp_ratio') ?? 1) || b2.time - P.t0 >= (T(ab, 'growup1.interval') ?? Infinity))) grow(b2, e2, 1);
      else if (P.stage === 1 && (lost >= 2 * (T(ab, 'growup2.hp_ratio') ?? 1) || b2.time - P.stageAt >= (T(ab, 'growup2.interval') ?? Infinity))) grow(b2, e2, 2);
    },
  }];
  const grow = (b2, e2, n) => {
    P.stage = n; P.stageAt = b2.time;
    b2.addBuff(e2, { key: 'boss:grow', persist: true, visible: true, mods: { atkPct: T(ab, `atkup${n}.atk`) ?? 0 } });
    for (const a of skills) if (a.stage === n) a.left = a.icd;   // the new form's skills start from their initial cooldown
    b2.fx('grow', { x: e2.x, y: e2.y, id: e2.id, stage: n });
  };
  stageSkills.forEach((names, i) => names.forEach((n) => list.push(mk(n, i))));
  return list;
}

/** 昆图斯's skills whose trigger is the attack's (「触发索敌和普通攻击相同」: MeleeAttack); 断裂生殖 / 物种爆发 trigger on their own. */
const QUINTUS_ATTACK_SKILLS = new Set(['Tidewater', 'Rockfall']);
/**
 * The clip of each 昆图斯 skill, in s: its official ability's animKey (prefab battle/enm_pfb_18.ab — fx/index.json units.
 * enemy_1521_dslily.skills: tidewater* Skill_02, rockfall* Skill_01, summontentac* Skill_03, doom Skill_04; not looping,
 * `_maxAnimScale` 1.0: never faster) → that clip's length in the model (data/assets.json
 * enemies.enemy_1521_dslily.spine.animations). The skill's cooldown counts from the clip's end (enemies.js castNow).
 * [ASSUMED] the length holds under an attack-speed cut too, as the engine's normal attack clip does (ai.js clipSpeed);
 * the abilities' `_affectedBySlowDown` 1 allows a slower clip. So the third-form tide is ready 3.5 + 1.667 = 5.167 s after
 * its cast whatever the slow: an attack interval past that makes every turn a tide, with no normal attack.
 */
const QUINTUS_CLIP = Object.freeze({ Tidewater: 1.667, Rockfall: 3, SummonTentac: 2, Doom: 4.467 });

const QUINTUS = {
  Tidewater(b, e, s) { // 【大潮】 "对场上所有我方单位…": every operator it can select (fieldAllies): arts + neural
    b.fx('tide', { x: e.x, y: e.y, id: e.id });
    for (const u of fieldAllies(b, e)) { hurt(b, e, u, e.s.atk * (s.bb.atk_scale ?? 0), 'arts'); elem(b, e, u, 'neural', e.s.atk * (s.bb.ep_damage_ratio ?? 0)); }
  },
  Rockfall(b, e, s, P) { // 【崩坍】 delayed strikes on the N highest-DEF units
    const n = ROCKFALL_TARGETS[Math.min(P.stage, ROCKFALL_TARGETS.length - 1)];
    const ts = allTargets(b, e).sort((p, q) => q.s.def - p.s.def || aggroCmp(p, q)).slice(0, n);
    for (const t of ts) {
      b.fx('rockfall', { x: t.x, y: t.y, id: t.id, dur: ROCKFALL_DELAY });
      b.after(ROCKFALL_DELAY, () => { if (e.alive && t.alive) hurt(b, e, t, e.s.atk * (s.bb.atk_scale ?? 0), 'phys'); }, { owner: e });
    }
  },
  SummonTentac(b, e, s, P, tpl) { // 【断裂生殖】 tentacles at the template devices (phase i on the i-th cast)
    const br = tpl && tpl.branches && tpl.branches[s.bs.branch_id ?? 'dslily_dstnta'];
    let spots = [];
    if (Array.isArray(br) && br.length) {
      const phase = br[Math.min(P.tent, br.length - 1)] || [];
      const devs = (tpl.devices || []);
      for (const a of phase) { const d = devs.find((x) => x.alias === a.key); if (d && d.pos) spots.push(d.pos); }
    }
    if (!spots.length) { const t = b.rng.pick(allTargets(b, e)); if (t) spots = [[t.tileR, t.tileC]]; }
    P.tent++;
    for (const [r, c] of spots) {
      b.fx('tentacle', { x: c, y: r, r: TENTACLE_RADIUS, dur: TENTACLE_STUN });
      for (const u of areaAllies(b, e, c, r, TENTACLE_RADIUS)) b.applyStatus(u, 'stun', { duration: TENTACLE_STUN, source: e });
    }
  },
  Doom(b, e, s) { // 【物种爆发】
    b.fx('telegraph', { x: e.x, y: e.y, r: 99, dur: DOOM_DELAY, kind: 'speciesBurst', id: e.id });
    b.after(DOOM_DELAY, () => { if (e.alive) lpLoss(b, Math.abs(s.bb.value ?? 0), 'speciesBurst', e); }, { owner: e });
  },
};

// ---------------------------------------------------------------------------------------------------------------
// 卢西恩，“猩红血钻” (boss_5) + 不祥幻影

function lucienCore(ab, e) {
  const pen = T(ab, 'penetrate.def_penetrate') ?? 0, prob = T(ab, 'evade.prob') ?? 0, epr = T(ab, 'combat.attack@ep_damage_ratio') ?? 0;
  const s = ab.sk.aoe;
  return [
    {
      spawn(b, e2) { if (pen > 0) b.addBuff(e2, { key: 'boss:pierce', persist: true, mods: { defIgnorePct: pen } }); },
      tick(b, e2, a) { // 未被阻挡时有几率闪避物理与法术攻击
        const on = !e2.blockedBy && prob > 0;
        if (on === a.on) return;
        a.on = on;
        if (on) b.addBuff(e2, { key: 'boss:evade', persist: true, mods: { dodgePhys: prob, dodgeArts: prob } });
        else b.removeBuff(e2, 'boss:evade');
      },
      dealt(c, b, e2) { elem(b, e2, c.target, 'neural', e2.s.atk * epr); },
    },
    s && {
      // cast with a target in the radius (PRTS 技能 "需要目标"; 不祥幻影 "仅在半径2范围内存在我方单位时触发"): the trigger
      // selection (targetsNear — PRTS 选择器 "所有触发选择器通常不无视迷彩"): an airborne (起飞) operator evades a ground
      // leader (对地规避 — counting her spent the skill on nobody, §21.22), nor does an unblocking 隐匿 or 迷彩 one count
      cd: s.cd, icd: s.icd, sk: s, atk: true, clip: 1.8, own: true, cond: (b) => targetsNear(b, e, LUCIEN_AOE_RADIUS).length > 0,
      fire(b, e2) {
        // "该技能伤害无视迷彩": an area selection (areaAllies) — a 迷彩 operator is hit, an unblocking 隐匿 one not
        b.fx('explode', { x: e2.x, y: e2.y, r: LUCIEN_AOE_RADIUS, kind: 'crimsonAoe' });
        for (const u of areaAllies(b, e2, e2.x, e2.y, LUCIEN_AOE_RADIUS)) { hurt(b, e2, u, e2.s.atk * (s.bb.atk_scale ?? 0), 'phys'); elem(b, e2, u, 'neural', e2.s.atk * (s.bb.ep_damage_ratio ?? 0)); }
      },
    },
  ];
}

function kitLucien(ab, e) {
  const s = ab.sk.blink;
  return [...lucienCore(ab, e), s && {
    cd: s.cd, icd: s.icd, sk: s, cond: () => !!e.blockedBy,
    fire(b, e2) { // blink past the blocker, leaving a 不祥幻影 on its path
      const route = remainingRoute(e2);
      const from = blinkForward(b, e2, s.bb.dist ?? 1.5);
      if (!from) return;
      const ph = b.spawnEnemy(PHANTOM_KEY, { pos: [from.y, from.x], route, ownerPlayerId: e2.ownerId, sourcePlayerId: e2.sourcePlayerId, mods: summonMods(b) });
      if (ph) b.fx('summon', { x: from.x, y: from.y, id: e2.id, key: PHANTOM_KEY, n: 1 });
    },
  }];
}

// ---------------------------------------------------------------------------------------------------------------
// 阿利斯泰尔，帝国余晖 (boss_6)

function kitLion(ab, e, b) {
  const eq = ab.sk.equip, eqA = ab.sk.equipA, st = ab.sk.store, stA = ab.sk.storeA, su = ab.sk.Suicide;
  const P = { sp: 0, adv: false, nextAnim: null, wand: false };
  const wandDef = b.data.getEnemy('enemy_10030_vtwand');
  const disarm = wandDef && wandDef.talent ? wandDef.talent['1.disarmed_duration'] ?? 0 : 0;
  const range = () => e.base.rangeRadius || 3.4;
  const cost = eq ? (eq.sp > 0 ? eq.sp : 25) : Infinity;
  /** Equipment lying on this field, oldest first. */
  const equipment = (b2) => b2.enemies.filter((q) => q.alive && EQUIP_KEYS.includes(q.defId)).sort((p, q) => p.spawnSeq - q.spawnSeq);
  const decree = (b2, e2) => { // 【王权号令】 plus-shaped strike + random equipment
    const sk = P.adv && eqA ? eqA : eq;
    const t = b2.rng.pick(targetsNear(b2, e2, range()));
    if (!t) return false;
    castSlot(b2, e2, sk, DECREE_CLIP);   // 【王权号令】: equip / equipA (display only; the fifth field = its clip, it took the attack's turn)
    const r0 = t.tileR, c0 = t.tileC;
    const tiles = [[r0, c0], [r0 + 1, c0], [r0 - 1, c0], [r0, c0 + 1], [r0, c0 - 1]];
    b2.fx('telegraph', { x: c0, y: r0, r: 1, kind: 'royalDecree', tiles: 'plus', id: e2.id });
    for (const u of areaAlliesInTiles(b2, e2, r0, c0, 'plus', 1)) hurt(b2, e2, u, e2.s.atk * ((sk && sk.bb.atk_scale) || 0), 'phys');
    const taken = equipment(b2);
    const free = tiles.filter(([r, c]) => b2.grid.inRect(r, c) && b2.grid.isLow(r, c) && b2.grid.groundPassable(r, c) && !b2.unitAt(r, c)
      && !taken.some((q) => Math.round(q.y) === r && Math.round(q.x) === c));
    const spot = b2.rng.pick(free);
    if (spot) {
      const key = b2.rng.pick(EQUIP_KEYS);
      const q = b2.spawnEnemy(key, { pos: spot, route: { motion: 'FLY', start: spot, end: spot, steps: [{ t: 'wait', s: 99999 }] }, tag: 'part', countInTotal: false, ownerPlayerId: e2.ownerId });
      if (q) b2.fx('equip', { x: spot[1], y: spot[0], id: q.id, key });
    }
    return true;
  };
  const animate = (b2, e2) => { // 【莫非王土】 the latest equipment (2 at ≤50 %)
    const n = P.adv && stA ? stA.bb.max_target ?? 2 : 1;
    const sk = P.adv && stA ? stA : st;
    castSlot(b2, e2, sk);   // store / storeA (display only)
    for (const q of equipment(b2).slice(-n)) {
      if (q.defId === 'enemy_10028_vtswd') {
        const t = b2.rng.pick(targetsNear(b2, e2, range()));
        if (t) { b2.fx('sword', { x: q.x, y: q.y, from: q.id, to: t.id }); hurt(b2, e2, t, e2.s.atk * ((sk && sk.bb.atk_scale) || 0), 'phys'); }
      } else if (q.defId === 'enemy_10029_vtshld') {
        const side = Math.sign(q.x - e2.x) || -1;
        b2.addBuff(e2, { key: 'boss:vest', shield: (sk && sk.bb.dynamic) || 0, persist: true, visible: true, data: { side, cut: (sk && sk.bb.damage_resistance) || 0 } });
        b2.fx('vest', { x: e2.x, y: e2.y, id: e2.id, side });
      } else if (q.defId === 'enemy_10030_vtwand') {
        P.wand = true;   // [substitute for 黄金回响]: next attack becomes arts and disarms its target
        b2.fx('equip', { x: q.x, y: q.y, id: q.id, key: q.defId, kind: 'wand' });
      }
      b2.kill(q, null);
    }
  };
  return [
    {
      // 【王权号令】's official ability is a RangedAttack (Skill_1, 3.667 s): it is attack-class and takes the normal
      // attack's turn — cast at the swing's damage frame in place of the strike, the attack cooldown restarting at the
      // clip's end (PRTS 「大多数技能自动触发会占用攻击间隔」 / 「同一技能的冷却时间于该技能结束时开始计时」). SP still
      // accrues on its own (1/s [ASSUMED]); a 王权号令 with nothing in range does nothing and the strike goes ahead.
      before(c, b2, e2) {
        if (P.sp < cost || !decree(b2, e2)) return;
        P.sp = 0;
        c.targets = [];
        e2.atkCd = Math.max(e2.s.interval, DECREE_CLIP);
      },
      tick(b2, e2, a, dt) {
        if (!P.adv && e2.hpRatio <= (T(ab, 'advance.hp_ratio') ?? 0)) { // ≤50 %: DEF +100 %, RES +45, animate two
          P.adv = true;
          b2.addBuff(e2, { key: 'boss:advance', persist: true, visible: true, mods: { defPct: T(ab, 'advance.def') ?? 0, resFlat: T(ab, 'advance.magic_resistance') ?? 0 } });
          b2.fx('phase', { x: e2.x, y: e2.y, id: e2.id, kind: 'lionAdvance' });
        }
        if (!canCast(e2, false, b2)) return;
        P.sp += dt * ENEMY_SP_PER_SEC;
        // 【莫非王土】: ANIMATE_DELAY s after equipment first lies on the field, then once per 王权号令 cycle
        const has = equipment(b2).length > 0;
        if (!has) { P.nextAnim = null; return; }
        if (P.nextAnim == null) P.nextAnim = b2.time + ANIMATE_DELAY;
        if (b2.time >= P.nextAnim) { animate(b2, e2); P.nextAnim = b2.time + (Number.isFinite(cost) ? cost : ANIMATE_DELAY); }
      },
      hitIn(c, b2, e2) { // vest: damage from its side ×(1 − damage_resistance) while the barrier holds
        const v = e2.findBuff('boss:vest');
        if (v && v.shield > 0 && c.source && Math.sign(c.source.x - e2.x) === v.data.side) c.dmg.mul *= 1 - v.data.cut;
      },
      hitOut(c, b2, e2) { if (P.wand && c.dmg.isAttack) c.dmg.type = 'arts'; },
      dealt(c, b2, e2) { if (!P.wand) return; P.wand = false; if (disarm > 0) b2.applyStatus(c.target, 'disarm', { duration: disarm, source: e2 }); },
    },
    su && {
      // 【斥退】's official ability is a MeleeAttack (Skill_3, 5.667 s): attack-class, takes the attack's turn
      cd: su.cd, icd: su.icd, sk: su, atk: true, clip: 5.667,
      fire(b2, e2) { // 【斥退】 "对场上所有我方单位…": every operator it can select (fieldAllies)
        b2.fx('telegraph', { x: e2.x, y: e2.y, r: 99, kind: 'repel', id: e2.id });
        for (const u of fieldAllies(b2, e2)) hurt(b2, e2, u, e2.s.atk * (su.bb.atk_scale ?? 0), 'arts');
        lpLoss(b2, Math.abs(su.bb.value ?? 0), 'repel', e2);
      },
    },
  ];
}

function kitEquip() {
  return [{ spawn(b, e) { b.addBuff(e, { key: 'boss:equip', persist: true, flags: { invulnerable: true, untargetable: true, noMove: true } }); } }];
}

// ---------------------------------------------------------------------------------------------------------------
// “不死的黑蛇” (boss_11, enemy_1515_bsnake) — hand-added leader (docs/research/15-extra-bosses.json).
//
// Sources: enemy_database enemy_1515_bsnake level 0 (skills Ignite / DragonFireExplode / ScreenAttack / SummonFlame + the
// talentBlackboard), the handbook 能力 text and PRTS 不死的黑蛇 等级0.
//   · 黑蛇形态: its normal attack deals TRUE damage and applies 烈焚灼息 (30.5 s); a unit carrying it deals 50 % damage
//     to the leader (talent reborn.bsnake_t[protect].damage_resistance).
//   · 烈焚灼息: 1 true damage per second, 50 → 230 over 30 s (re-applying refreshes; it never stacks), 抵抗 halves it.
//   · 点燃 (cd 19): applies it to up to 2 units that do not carry it yet.
//   · 引爆 (cd 35): 100 % arts to every carrier, clears it there, then 100 % arts to the carrier's tile + its four
//     neighbours and re-applies it to them (the carrier itself excluded); it fires even with no carrier at all.
//   · 首次被击败: 5 s 重生 to 100 % (the model plays Reborn_1_Start / Reborn_1_Idle / Reborn_1_End) ⇒ 狂暴 (+50 % ATK,
//     model Reborn_2_Start then its *_B clip set) ⇒ 不息恶火 (28 s, invincible/untargetable, one fireball column every
//     2 s, 10 waves: a fireball per field ROW, entering from the left edge, 100 % arts to the first unit of that row)
//     ⇒ 黑蛇形态 again (model Reborn_2_End) with 15 s 无敌 (PRTS ScreenAttack).
//     The column is emitted for EVERY row (PRTS 「每隔2s从场地左侧召唤一列向右飞行的火球（每行一个）」): a row with no
//     operator in it only gets the picture, a row with one takes the damage when its fireball reaches the leftmost
//     unit. The fx `dur` is the same flight time the damage waits, so the fireball lands where it is drawn.
//   · 第二次被击败: leaves the field. In this mode the shared pool reaching 0 ends the round, so that last 28 s beat
//     cannot be played: the pool is split 40 % : 60 % between the two 血条 (50 000 : 75 000 at PRTS 等级0) and the
//     "first death" is the pool-ratio threshold below [ASSUMED, DESIGN §20.10 — pooled leaders cannot revive].
//   · 狂暴的召唤能量聚合体 is not implemented: the cached tables carry no row for it (it comes from the H8-4 level's
//     bsnake_flame branch) [ASSUMED].
const B_SNAKE = Object.freeze({
  fireDuration: 30.5, fireBase: 50, fireAdd: 180, fireAddFor: 30,
  /** The pool ratio the first 血条 ends at: 40 % of the total dealt (50 000 of 125 000) ⇒ 60 % left. */
  rebornAt: 0.6, rebornDur: 5, berserkAtk: 0.5,
  fireDur: 28, fireInterval: 2, fireWaves: 10, fireReturn: 15, fireballSpeed: 8,
});
const SNAKE_FIRE_KEY = 'boss:bsnakeFire';

function kitBlackSnake(ab, e) {
  const nv = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const ignite = ab.sk.Ignite, explode = ab.sk.DragonFireExplode, screen = ab.sk.ScreenAttack;
  const fireDur = nv(ignite?.bb['dragon_fire.duration'], B_SNAKE.fireDuration);
  const fireBase = nv(ignite?.bb['dragon_fire.baseDamage'], B_SNAKE.fireBase);
  const fireAdd = nv(ignite?.bb['dragon_fire.addOnDamage'], B_SNAKE.fireAdd);
  const fireAddFor = nv(ignite?.bb['dragon_fire.addOnDuration'], B_SNAKE.fireAddFor) || B_SNAKE.fireAddFor;
  const rebornDur = nv(T(ab, 'reborn.duration'), B_SNAKE.rebornDur);
  const rageAtk = nv(T(ab, 'reborn.atk'), B_SNAKE.berserkAtk);
  const resist = nv(T(ab, 'protect.bsnake_t[protect].damage_resistance'), 0.5);
  const fireDur2 = nv(screen?.bb.duration, B_SNAKE.fireDur);
  const fireGap = nv(screen?.bb.interval, B_SNAKE.fireInterval) || B_SNAKE.fireInterval;
  const fireWaves = nv(screen?.bb.trig_cnt, B_SNAKE.fireWaves);
  const returnInvuln = nv(screen?.bb.invincible, B_SNAKE.fireReturn);
  const scale = nv(explode?.bb.atk_scale, 1);
  const P = { phase: 'base', until: 0, acc: 0, wave: 0, fire: new Set(), waveAt: 0 };
  const casting = (b) => P.phase === 'base' || P.phase === 'berserk';
  const hasFire = (u) => P.fire.has(u);

  /** 烈焚灼息: refresh the per-second true damage ramp on one operator (the duration is the buff's own). */
  function applyFire(b, u) {
    if (!u || !u.alive) return;
    P.fire.add(u);
    b.addBuff(u, {
      key: SNAKE_FIRE_KEY, duration: fireDur, interval: 1, visible: true, refresh: 'replace',
      data: { t0: b.time },
      onTick: ({ battle, unit, buff }) => {
        if (!unit.alive || !e.alive) return;
        const ramp = Math.min(fireAddFor, battle.time - buff.data.t0);
        const dps = fireBase + fireAdd * (ramp / fireAddFor);          // 50/s → 230/s over 30 s
        battle.dealDamage(e, unit, { amount: dps, type: 'true', canDodge: false, ignoreSelect: true, tags: ['enemyAbility', 'bsnakeFire'] });
      },
      onExpire: ({ unit }) => P.fire.delete(unit),
    });
  }
  const clearFire = (b, u) => { P.fire.delete(u); b.removeBuff(u, SNAKE_FIRE_KEY); };

  /** 100 % arts (引爆 both steps, 「100%法术普通伤害」). */
  const artsHit = (b, u) => hurt(b, e, u, e.s.atk * scale, 'arts');

  /**
   * 重生 / 狂暴 / 不息恶火 — the windows are buffs on the leader, so damage to the pool stops while they run.
   *
   * The model chain is the skeleton's own three clips (data/assets.json animations): 'reborn' = Reborn_1_Start (3.13 s)
   * held on Reborn_1_Idle (0 s) and closed by Reborn_1_End (2.77 s) as the 5 s 重生 ends — the form's `end` is timed by
   * the engine from the fx's `dur`, so both start and end land on the 5 s window; then 'form2' = the 狂暴 state
   * (Reborn_2_Start 5.33 s, walked and attacked on the *_B set) and finally the return to the base set through
   * Reborn_2_End (1.23 s) — before 0.19.28 the reborn form was 'form2' (the *_B set) and the berserk state was the base
   * set, i.e. the two Reborn_2 clips, the very ones the model carries for this transition, never played.
   */
  function beginReborn(b) {
    P.phase = 'reborn';
    P.until = b.time + rebornDur;
    setForm(b, e, 'reborn', 'telegraph', { r: 1, dur: rebornDur, kind: 'reborn' });
    b.addBuff(e, { key: 'boss:bsnakeReborn', duration: rebornDur + 0.05, visible: true,
      flags: { invulnerable: true, untargetable: true, unblockable: true, noMove: true, stun: true } });
  }
  function beginBerserk(b) {
    P.phase = 'fire';
    P.wave = 0;
    P.waveAt = b.time;
    P.until = b.time;
    b.removeBuff(e, 'boss:bsnakeReborn');        // the 5 s 重生 window ends here, not 0.05 s later
    b.addBuff(e, { key: 'boss:bsnakeRage', persist: true, visible: true, mods: { atkPct: rageAtk } });
    b.addBuff(e, { key: 'boss:bsnakeScreen', duration: fireDur2 + 0.05, visible: true,
      flags: { invulnerable: true, untargetable: true, unblockable: true, noMove: true, stun: true } });
    // 狂暴: the model's second rebirth clip (Reborn_2_Start, 5.33 s) then its *_B set — the 重生 form's closing clip
    // (Reborn_1_End) is already timed to end with the 5 s window, so this is the mode the 28 s 不息恶火 is played in
    setForm(b, e, 'form2', 'revive', { kind: 'bsnakeRage' });
  }
  /**
   * 不息恶火: PRTS 「每隔2s从场地左侧召唤一列向右飞行的火球（每行一个）」 — one fireball per field ROW, entering at the left
   * edge and flying right (fx 'shell' with tx = the right edge of the field, so the renderer's mortar flies the whole
   * column instead of dropping onto one unit). A row with an operator takes 100 % arts on its FIRST (leftmost) unit when
   * that fireball reaches it; a row with none gets the fireball alone — the official column crosses the whole field, so
   * the empty rows are part of the picture, not skipped.
   */
  function fireWave(b) {
    const R = b.rect;
    const c0 = R ? R.c0 - 1 : -1;
    const c1 = R ? R.c1 + 1 : 21;
    for (let r = R ? R.r0 : 0; r <= (R ? R.r1 : 11); r++) {
      // the fireball is a body flying down the row: it meets whoever stands there first (no 选择器 filter — 迷彩 /
      // 隐匿 do not stop a collision); only a unit that is off the field (hidden: 起飞, a doll switch) is passed through
      const row = b.allies().filter((u) => u.tileR === r && u.alive && u.deployed && !u.hidden);
      let target = null;
      for (const u of row) if (!target || u.x < target.x) target = u;
      const flight = Math.max(0.05, (c1 - c0) / B_SNAKE.fireballSpeed);
      // The fx KIND is the renderer's archetype lookup (render/fx/kinds.js FX_KINDS): 'bsnakeFire' is the comet.
      // It used to be sent as `fx('shell', { kind: 'bsnakeFire' })` — 'shell' is the SHIELD archetype (护盾), so the
      // column drew as an off-field shield glyph and the comet never played (业主 2026-10-30「给我看看火雨特效」时查实).
      b.fx('bsnakeFire', { x: c0, y: r, tx: c1, ty: r, dur: flight, row: r });
      if (!target) continue;
      const travel = Math.max(0, (target.x - c0) / B_SNAKE.fireballSpeed);
      b.after(travel, () => { if (e.alive && target.alive) hurt(b, e, target, e.s.atk, 'arts'); }, { owner: e });
    }
  }
  function endFire(b) {
    P.phase = 'berserk';
    b.removeBuff(e, 'boss:bsnakeScreen');
    // back to 黑蛇形态: the base clip set, through the model's Reborn_2_End (1.23 s) so the 15 s 无敌 starts on the
    // leader already standing as the snake again
    setForm(b, e, null, 'revive', { kind: 'bsnakeBack' });
    b.addBuff(e, { key: 'boss:bsnakeInvuln', duration: returnInvuln, visible: true, flags: { invulnerable: true } });
  }

  /**
   * Its scripted normal attack: true damage + 烈焚灼息 (PRTS 黑蛇形态). Its reach is the data's own attack radius
   * (`base.rangeRadius`, 2 — `s` only carries the derived numbers, so `e.s.range` was always undefined and the whole
   * attack never found a target: the leader only ever cast 点燃 / 引爆 until 0.19.15), and it takes an ally whose 0.25
   * collider touches that circle, as the engine's own attacks do (ai.js enemyAttack, `reach`).
   */
  const reach = () => Math.max(e.base.rangeRadius || 0, 1) + ALLY_COLLIDER_RADIUS;
  function attack(b, dt) {
    P.acc += dt;
    if (P.acc < e.s.interval) return;
    const cands = targetsNear(b, e, reach());
    if (!cands.length) return;
    P.acc = 0;
    const t = byPriority(e, cands)[0];
    // the 'atk' event is what plays the model's Attack_A (`anims.attack`, clipPerAttack: one whole clip per attack) —
    // without it the leader swung nothing on screen. projKind 'none': the blow is the sim's own 'bsnakeBurn' beam below,
    // not a second projectile (render/fx/projectiles.js draws 'beam' as a beam of its own).
    b._ev(['atk', e.id, t.id, 'none']);
    b.fx('beam', { x: e.x, y: e.y, from: e.id, to: t.id, kind: 'bsnakeBurn' });
    b.dealDamage(e, t, { amount: e.s.atk, type: 'true', isAttack: true, canDodge: false });
    applyFire(b, t);
    e.lastAttackAt = b.time;
    e.stats.attacks++;
  }

  return [
    { spawn(b, e2) { e2.profile.noAttack = true; } },
    {
      iv: 0.1,
      tick(b, e2, a, dt) {
        if (!e2.alive) return;
        for (const u of P.fire) if (!u.alive) P.fire.delete(u);
        if (P.phase === 'reborn') { if (b.time + 1e-9 >= P.until) beginBerserk(b); return; }
        if (P.phase === 'fire') {
          while (P.wave < fireWaves && b.time + 1e-9 >= P.until + (P.wave + 1) * fireGap) { P.wave += 1; fireWave(b); }
          if (b.time + 1e-9 >= P.until + fireDur2) endFire(b);
          return;
        }
        if (!canCast(e2, false, b)) return;
        // 首次被击败（血池 60 % 处）：5 s 重生之后进入狂暴 + 不息恶火（池子按两条血条 40 : 60 切开）
        if (P.phase === 'base' && e2.hpRatio <= B_SNAKE.rebornAt) { beginReborn(b); return; }
        attack(b, dt);
      },
    },
    {
      // 【烈焚灼息】附带者的伤害对黑蛇降低到 50 %（天赋 reborn…damage_resistance）
      taken(c, b, e2) {
        if (!(c.amount > 0) || !(resist > 0)) return;
        const src = c.source || c.credit;
        if (src && src.side === 'ally' && P.fire.has(src)) c.dmg.mul *= 1 - resist;
      },
    },
    ignite && {
      cd: ignite.cd, icd: ignite.icd, sk: ignite,
      cond: (b, e2) => casting(b) && canCast(e2, false, b) && allTargets(b, e2).some((u) => !hasFire(u)),
      fire(b, e2) {
        const picks = fairOrder(b, e2, allTargets(b, e2).filter((u) => !hasFire(u)), P).slice(0, 2);
        for (const u of picks) { b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: u.id, kind: 'bsnakeIgnite' }); applyFire(b, u); }
      },
    },
    explode && {
      cd: explode.cd, icd: explode.icd, sk: explode,
      cond: (b, e2) => casting(b) && canCast(e2, false, b),
      fire(b, e2) {
        for (const u of [...P.fire]) {
          if (!u.alive) { P.fire.delete(u); continue; }
          // ① 100 % arts to the carrier ② clear it there ③ 100 % arts to its tile + 4 neighbours, re-applying it there
          b.fx('explode', { x: u.x, y: u.y, r: 0.5, kind: 'bsnakeDetonate' });
          artsHit(b, u);
          const { tileR, tileC } = u;
          clearFire(b, u);
          for (const o of areaAlliesInTiles(b, e2, tileR, tileC, 'plus', 1)) {
            if (o === u || !o.alive) continue;
            artsHit(b, o);
            applyFire(b, o);
          }
        }
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// 梅菲斯特 (boss_12, enemy_1507_mephi) — hand-added leader (docs/research/15-extra-bosses.json).
//
// Sources: enemy_database enemy_1507_mephi level 0 (no skills; talentBlackboard 只有 healaura.hp_recovery_per_sec =
// 1.0), the handbook 能力 (全场的敌方单位的自然生命回复速度加倍 / 普通攻击能够同时治疗3名敌方单位) and PRTS 梅菲斯特
// (等级0): 不造成任何伤害、无阶段 / 无召唤 / 无技能、没有常见抗性、可被阻挡。
//   · 天赋：全场敌方单位生命回复速度 +100 % — every enemy whose own natural regen (`base.hpRecoveryPerSec`) is
//     positive gets an equal hpRegen buff (a unit with 0 regen stays at 0: the data's aura only scales
//     HP_RECOVERY_PER_SEC). The escort set swapped onto his wave (research `escorts`: 宿主士兵 / 宿主重装士兵) is what
//     this actually applies to — 80 → 160/s and 200 → 400/s.
//   · 普通攻击 = 治疗：every 6 s heal up to 3 injured enemy units (lowest HP ratio first) for `atk` each — no damage to
//     operators at all. The data carries no 治疗倍率, so atk × 1 [ASSUMED].
//   · 共享血池的领袖吃不到治疗（damage.js heal 拒绝 bossPool），所以“他能不能自疗”这个问题在本模式下不存在。
//   · 无 phase / 无 death 触发：shared pool 归零就是这一轮的结束。
const MEPHISTO_HEAL_TARGETS = 3;
const MEPHISTO_AURA_KEY = 'boss:mephistoAura';

function kitMephisto(ab, e) {
  // 第一次治疗像引擎的敌方医疗单位那样：只要有人受伤就立刻落下（enemyHeal 的 atkCd 从 0 开始）。
  const P = { acc: e.s.interval };
  /** 天赋：给每个自带自然回复的敌方单位补一份等量的 hpRegen（生命回复速度 +100 %）。 */
  const aura = (b, e2) => {
    for (const o of b.enemies) {
      if (!o.alive || o === e2) continue;
      const regen = (o.base && o.base.hpRecoveryPerSec) || 0;
      if (!(regen > 0) || o.findBuff(MEPHISTO_AURA_KEY)) continue;
      b.addBuff(o, { key: MEPHISTO_AURA_KEY, persist: true, visible: true, mods: { hpRegen: regen } });
    }
  };
  return [
    { spawn(b, e2) { e2.profile.noAttack = true; aura(b, e2); } },
    {
      iv: 0.5,
      tick(b, e2, a, dt) {
        if (!e2.alive) return;
        aura(b, e2);
        if (!canCast(e2, false, b)) return;              // 眩晕 / 冻结 / 失衡打断普通攻击 → 治疗也停（PRTS：天赋与普攻都不是技能，沉默无效）
        P.acc += dt;
        if (P.acc < e2.s.interval) return;
        const r = Math.max(e2.base.rangeRadius || 0, 1);   // 攻击半径在 base 上（s 只带 buff 后的派生数值）
        const cands = b.enemies.filter((o) => o !== e2 && o.alive && !o.bossPool && o.hp < o.s.maxHp && hypot(o.x - e2.x, o.y - e2.y) <= r);
        if (!cands.length) return;                        // 没人受伤：保持蓄力，下一名受伤时立刻治疗
        cands.sort((p, q) => p.hpRatio - q.hpRatio);
        P.acc = 0;
        e2.lastAttackAt = b.time;
        e2.stats.attacks++;
        for (const o of cands.slice(0, MEPHISTO_HEAL_TARGETS)) {
          b._ev(['atk', e2.id, o.id, 'orb']);
          b.heal(e2, o, e2.s.atk);
          b.fx('heal', { x: o.x, y: o.y, id: o.id });
        }
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// “萨米的意志” (boss_7)

function kitDeer(ab, e) {
  const dr = T(ab, 'Madness.damage_resistance') ?? 0;
  const atkN = T(ab, 'Madness.enemy_smdeer_mad[attack].max_cnt') ?? 1, skN = T(ab, 'Madness.enemy_smdeer_mad[skill].max_target') ?? 1;
  const lasso = ab.sk.Lasso, doom = ab.sk.Doom;
  const P = { low: false, acc: Infinity, held: 0 };   // like engine attacks, the first 冰凌 comes as soon as it has a target
  return [
    {
      spawn(b, e2) { e2.profile.noAttack = true; },
      tick(b, e2, a, dt) {
        if (!P.low && e2.hpRatio < 0.5) { // <50 %: damage taken reduced, extra targets
          P.low = true;
          b.addBuff(e2, { key: 'boss:madness', persist: true, visible: true, mods: { physTakenMul: 1 - dr, artsTakenMul: 1 - dr } }); // 物理和法术伤害降低
          b.fx('phase', { x: e2.x, y: e2.y, id: e2.id, kind: 'deerMadness' });
        }
        if (!canCast(e2, false, b)) return;
        P.acc += dt;
        if (P.acc < e2.s.interval || b.time < P.held) return;
        const cands = fairOrder(b, e2, allTargets(b, e2), P);
        if (!cands.length) return;
        P.acc = 0;
        const cast = attackTurnSkill(b, e2);                       // 自然涌动 / 物种爆发 take this attack's turn
        if (cast) {
          // [ASSUMED] a longer clip holds this custom attack loop too (物种爆发's 4.467 s over a 4 s interval).
          P.held = b.time + (cast.clip || 0);
          return;
        }
        const cols = [];
        for (const t of cands) { if (!cols.includes(t.tileC)) cols.push(t.tileC); if (cols.length >= (P.low ? atkN : 1)) break; }
        for (const c of cols) { // 【冰凌】 its normal attack: the whole column (an area selection: no unblocking 隐匿 operator)
          const hit = b.allies().filter((u) => u.tileC === c && areaSelectable(e2, u));
          b.fx('column', { x: c, y: e2.y, c, id: e2.id });
          for (const u of hit) b.dealDamage(e2, u, { amount: e2.s.atk, type: 'phys', isAttack: true });
        }
        e2.lastAttackAt = b.time;
        e2.stats.attacks++;
      },
    },
    lasso && {
      cd: lasso.cd, icd: lasso.icd, sk: lasso, atk: true, clip: 0, cond: (b) => allTargets(b, e).length > 0,
      fire(b, e2) { // 【自然涌动】 stun + arts per second
        const n = P.low ? skN : (lasso.bb.max_target ?? 1);
        const dur = lasso.bb.projectile_life_time ?? 0;
        for (const t of fairOrder(b, e2, allTargets(b, e2), P).slice(0, n)) {
          b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'naturalSurge', dur });
          b.applyStatus(t, 'stun', { duration: dur, source: e2 });
          b.addBuff(t, { key: 'boss:surge', duration: dur, interval: 1, visible: true,
            onTick: ({ battle, unit }) => battle.dealDamage(e2, unit, { amount: e2.s.atk * (lasso.bb.atk_scale ?? 0), type: 'arts', canDodge: false, ignoreSelect: true, tags: ['enemyAbility'] }) });
        }
      },
    },
    doom && {
      cd: doom.cd, icd: doom.icd, sk: doom, atk: true, clip: 2.667,
      fire(b, e2) {
        b.fx('telegraph', { x: e2.x, y: e2.y, r: 99, kind: 'samiDoom', id: e2.id });
        for (const u of fieldAllies(b, e2)) hurt(b, e2, u, e2.s.atk * (doom.bb.atk_scale ?? 0), 'arts');
        lpLoss(b, Math.abs(doom.bb.value ?? 0), 'samiDoom', e2);
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// 伤心的大锁 (boss_13, enemy_2018_csdoll) — hand-added leader (docs/research/15-extra-bosses.json).
//
// Sources: enemy_database enemy_2018_csdoll level 0 (only level: 生命 300000 / 攻击 800 / 防御 700 / 法抗 60 / 移动 0.1 /
// 攻击间隔 4.0 / 重量 10 / 目标价值 1 / 攻击半径 99 (全场) / 远程物理; 抗性 沉默·晕眩·沉睡·冻结·浮空·战栗·恐惧·诱导;
// skills 保护屏障 (cd 45 / icd 60) and 终结 (cd 480 / icd 480); the summon/recovery/aoe ladder in talentBlackboard) and
// PRTS 伤心的大锁 (等级0): 天赋 巨型单位 + 静态刚体 + 自缚 + 无法被阻挡, 同时攻击2个目标, 【自愈】0.25 %/s, the summon times,
// 「每受到20次可触发受击回复的伤害后…100 % 法术溅射」, 技能 保护屏障 / 终结, plus the page's 数值换算 section.
//
//   · 自缚 + 无法被阻挡: PRTS 「静态刚体，自缚，沉睡免疫，无法被阻挡」. The flags are the same persistent buff SELF_BOUND
//     installs for the other 巨型单位 (noMove + selfBound + unblockable), applied here from the kit because the key is
//     not in SELF_BOUND: that list is pinned to the keys with a data `hitArea` (test/sim/playtest5_bossbody.test.js,
//     test/docs-consistency.test.js), and this fork's HIT_AREAS table (tools/build-data.mjs) does not carry the doll yet
//     — see the note handed to the module owner. 静态刚体 needs no code here: a leader is never displaceable
//     (battle/displacement.js `_displaceable` excludes `isBoss`), so no push or pull moves it either way.
//   · 全场普通攻击, 2 targets: PRTS 「普通攻击可同时攻击2个目标，攻击范围为全场」 — the data's 攻击半径 99 is the whole
//     field, and the engine's own attack cannot serve an enemy with a scripted kit here (noAttack, like 黑蛇), so the
//     attack picks through fairOrder and hits both at once.
//   · 【自愈】: PRTS 「每秒回复最大生命值0.25%的生命值」 (blackboard `hprecovery.hp_recovery_per_sec_by_max_hp_ratio`
//     0.0025). A pooled leader cannot be healed by the engine (damage.js heal and the natural regeneration both refuse
//     `bossPool`), so the kit heals the SHARED POOL — the bar the battle shows — directly [ASSUMED: no engine primitive;
//     a pool with no writable `hp` (the match's CreditPool on a re-simulated field) silently keeps its HP].
//   · 召唤: the blackboard's three chained windows (see DOLL_SUMMONS). The level's branch entries (csdoll_1/2/3) are not
//     in the cached tables, so each type stands in with a 剧团 enemy of this mode [ASSUMED].
//   · 受击反击: every 20th damage instance it takes (PRTS 「可触发受击回复的伤害」 — the engine's 'damaged' hook, which
//     already skips element gauge damage) ⇒ 100 % ATK arts splash on every operator it can select; the 10th shows the
//     warning (PRTS 「每受到10次…头部周围出现蓄力预警特效」, `aoetrigger.warning_stack_cnt`).
//   · 【保护屏障】 (cd 45 / icd 60 — PRTS 冷却 60 / 45): a 15 %-of-max-HP all-type barrier (PRTS 数值换算 45000; the
//     data's `shield.hp_ratio` 0.05 is not what the page documents [ASSUMED]). While it holds: no normal attacks, one
//     extra summon every 20 s (PRTS 「每20s（包括第0s时）召唤一次额外敌人」, `shield.interval` 20), and every other enemy
//     on the field at 200 % move speed (PRTS 「移动速度最终提升至200%」, `movespeedup.move_speed` 2). It ends when the
//     barrier is spent — PRTS gives no duration, only 「生效期间无法重复释放」.
//   · 【终结】 (cd 480): 200 % ATK arts on every operator (PRTS 数值换算 800 × 200 % = 1600) + LP −30 (the skill's
//     `value`), then the leader dies (PRTS 「技能结束后，自身立刻死亡」). Killing the unit does not empty the shared pool;
//     the field then runs on the pool / its time limit [ASSUMED, DESIGN §20.10 — a pooled leader has no real death].
// 自缚 + 无法被阻挡 + 静态刚体 come from SELF_BOUND (the key is on that list; the flags are the same persistent
// noMove + selfBound + unblockable buff the other 巨型单位 get, installed once per leader by the spawn hook above).

/**
 * The leader's own maximum HP — its data row × the spawn's HP multiplier — NOT `e.s.maxHp`, which a pooled leader syncs to
 * the shared pool. Both percentage effects of this leader are stated against 「最大生命值」 with the PRTS page's own
 * 数值换算 spelling the absolute out (45000 = 300000 × 15 %), so they read the data row and not the pool
 * [ASSUMED: the same reading 死亡集群's DRONE_LINK_BASE weighed and dropped — here the worked example decides it].
 */
function unitMaxHp(e) {
  const m = e.mods && Number(e.mods.hpMul);
  const base = e.def && e.def.maxHp > 0 ? e.def.maxHp : e.base.maxHp;
  return base * (Number.isFinite(m) && m > 0 ? m : 1);
}

/** Heal the shared pool (see the 自愈 note above). Never above its max, never on a pool without a writable `hp`. */
function healPool(b, e, amount) {
  const pool = b.sharedBoss;
  if (!pool || !(amount > 0)) return 0;
  const hp = Number(pool.hp);
  if (!Number.isFinite(hp)) return 0;
  const max = Number.isFinite(pool.maxHp) && pool.maxHp > 0 ? pool.maxHp : e.s.maxHp;
  const next = Math.min(max, hp + amount);
  if (!(next > hp)) return 0;
  pool.hp = next;
  return next - hp;
}

function kitDoll(ab, e, b) {
  const healRatio = T(ab, 'hprecovery.hp_recovery_per_sec_by_max_hp_ratio') ?? DOLL_SELF_HEAL;
  const aoeHits = T(ab, 'aoetrigger.stack_cnt') ?? DOLL_AOE_HITS;
  const warnAt = T(ab, 'aoetrigger.warning_stack_cnt') ?? DOLL_AOE_WARN;
  const aoeScale = DOLL_AOE_SCALE;                                  // PRTS 100 % (see the constants block)
  const rushMul = T(ab, 'movespeedup.move_speed') ?? DOLL_RUSH_MUL;
  const barrierRatio = DOLL_BARRIER_RATIO;                          // PRTS 15 %
  const barrierSummonIv = ab.sk.shield && ab.sk.shield.bb.interval > 0 ? ab.sk.shield.bb.interval : DOLL_BARRIER_SUMMON_IV;
  // 受击反击的最小间隔（业主 2026-11-01 拍板的**有意偏离**官方，见常量块 `DOLL_AOE_MIN_IV`）：blackboard 给了
  // `aoetrigger.min_interval` 就听它（0 = 关掉这道闸，回到官方口径），没给就用大锁自己的攻击间隔（4 s）。
  const aoeMinIv = Math.max(0, T(ab, 'aoetrigger.min_interval') ?? e.s.interval ?? DOLL_AOE_MIN_IV);
  const shield = ab.sk.shield, doom = ab.sk.Doom;
  // `charged` = 已经攒满 `aoeHits` 次、只等间隔闸放行（计数不清零：待发期间每一发真实受击都重新判一次间隔）。
  // `burstAt` 从**上场时刻**起算，所以第一发也不早于上场后 `aoeMinIv` 秒 —— 开场那 1~2 秒不会再立刻吃一发全场。
  const P = { t0: b.time, acc: Infinity, hits: 0, barrier: false, summonAt: 0, rushAt: 0, step: 0, due: Infinity, done: false, charged: false, burstAt: b.time };
  /**
   * The 召唤 ladder as absolute times after the spawn: the three chained windows of the blackboard, each counting from its
   * own `start` (the previous window's `duration`) — 24/48/72 s, 110/130/150/170 s, then 196 + 16k. `nextSummon` walks the
   * windows forwards one entry at a time, so the open-ended third window never has to be materialised as a list.
   */
  const advance = () => {
    const s = DOLL_SUMMONS[P.step];
    if (!s) { P.due = Infinity; return; }                        // past the third window: never again
    P.due = P.due < Infinity ? P.due + s.iv : s.start + s.iv;    // the window's first entry, then every `iv` s
    if (P.due <= s.until) return;
    P.step++;                                                    // this window is used up: open the next one
    P.due = Infinity;
    advance();
  };
  advance();                                                     // the first due time, before the first tick

  /** One summon (PRTS 召唤; the three types stand in with DOLL_SUMMONS' keys). */
  const summon = (b2, e2, key) => {
    const units = spawnChildren(b2, e2, key, 1, { mods: summonMods(b2), route: toGoal(b2, e2.x, e2.y) });
    b2.fx('summon', { x: e2.x, y: e2.y, id: e2.id, key, n: units.length });
  };

  /** Drop the barrier: back to normal attacks (the rush aura and the extra summons stop with it). */
  const dropBarrier = (b2, e2) => {
    P.barrier = false;
    b2.removeBuff(e2, DOLL_BARRIER_KEY);
    b2.fx('shieldBreak', { x: e2.x, y: e2.y, id: e2.id });
  };

  const raiseBarrier = (b2, e2) => {
    P.barrier = true;
    const amount = unitMaxHp(e2) * barrierRatio;
    b2.addBuff(e2, { key: DOLL_BARRIER_KEY, shield: amount, persist: true, visible: true, data: { amount } });
    b2.fx('phase', { x: e2.x, y: e2.y, id: e2.id, kind: 'dollBarrier', value: amount });
    summon(b2, e2, DOLL_SUMMONS[0].key);               // 「包括第0s时」
    P.summonAt = b2.time;
  };

  const attack = (b2, e2, dt) => {
    P.acc += dt;
    if (P.acc < e2.s.interval) return;
    const cands = fairOrder(b2, e2, allTargets(b2, e2), P);
    if (!cands.length) return;                         // no target: hold the charge and strike at once next time
    P.acc = 0;
    const n = 2;                                       // 「同时攻击2个目标」
    for (const t of cands.slice(0, n)) {
      b2._ev(['atk', e2.id, t.id, 'none']);
      b2.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'dollRay' });
      b2.dealDamage(e2, t, { amount: e2.s.atk, type: 'phys', isAttack: true });
    }
    e2.lastAttackAt = b2.time;
    e2.stats.attacks++;
  };

  return [
    { spawn(b2, e2) { e2.profile.noAttack = true; } },
    {
      iv: 0.25,
      tick(b2, e2, a, dt) {
        if (!e2.alive || P.done) return;
        // 【自愈】 (0.25 %/s of the bar the battle shows; accumulated so the pool is written once a second)
        a.healAcc = (a.healAcc ?? 0) + unitMaxHp(e2) * healRatio * dt;
        if (a.healAcc >= 1) { healPool(b2, e2, Math.floor(a.healAcc)); a.healAcc = 0; }
        // the barrier: spent ⇒ gone (PRTS gives no duration, only 「生效期间无法重复释放」)
        if (P.barrier) {
          const bf = e2.findBuff(DOLL_BARRIER_KEY);
          if (!bf || !(bf.shield > 0)) dropBarrier(b2, e2);
          else {
            // 「每20s（包括第0s时）召唤一次额外敌人」
            if (b2.time - P.summonAt >= barrierSummonIv - 1e-9) { P.summonAt += barrierSummonIv; summon(b2, e2, DOLL_SUMMONS[0].key); }
            // 「全场的其他敌方单位…移动速度最终提升至200%」 — a short aura, refreshed while the barrier holds
            if (b2.time - P.rushAt >= DOLL_RUSH_FRESH) {
              P.rushAt = b2.time;
              for (const o of b2.aliveEnemies()) {
                if (o === e2) continue;
                b2.addBuff(o, { key: DOLL_RUSH_KEY, duration: DOLL_RUSH_FRESH + 0.1, refresh: 'replace', mods: { moveMul: rushMul } });
              }
            }
          }
        }
        // 召唤 ladder (the three chained windows of the blackboard)
        while (b2.time - P.t0 + 1e-9 >= P.due) {
          summon(b2, e2, DOLL_SUMMONS[P.step].key);
          advance();
        }
        if (!canCast(e2, false, b2)) return;
        if (!P.barrier) attack(b2, e2, dt);                        // 「屏障存在期间，自身不进行普通攻击」
      },
    },
    {
      // 受击反击: every `aoeHits`-th instance of damage it takes ⇒ 100 % ATK arts on every operator it can select.
      taken(c, b2, e2) {
        if (!(c.amount > 0) || P.done || e2.hp <= 0) return;
        // 「每受到20次**可触发受击回复**的伤害后」(PRTS 天赋, see the constants block): only instances that would give
        // 受击回复 advance the counter. 生命流失 (`isHpLoss` — Battle.loseHp) and every instance the engine marks `noSp`
        // never trigger 受击回复 (PRTS 作战机制「生命流失…不会触发反伤、受击回复」; the engine's own rule is the SP line in
        // damage.js applyHpLoss: `!dmg.noSp && dmg.type !== 'element'`), and neither does 反伤 (`isRetaliation`: it is an
        // answer to being hit, not a hit). Counting them advanced the counter with damage the official boss never counts,
        // so the board-wide splash came early (业主 2026-11-01「大锁开局秒人」: a board full of 反伤 / 流失 / 持续伤害
        // crosses the 20-hit line in about a second).
        const d = c.dmg;
        if (isHpLoss(d) || isRetaliation(d) || (d && d.noSp)) return;
        P.hits++;
        if (P.hits % aoeHits === warnAt) {                          // 「每受到10次…出现蓄力预警特效」
          b2.fx('telegraph', { x: e2.x, y: e2.y, r: 99, dur: 0.5, kind: 'dollCharge', id: e2.id });
          return;
        }
        // 攒满 `aoeHits` 次 ⇒ 进入待发。计数**不清零**：待发期间每一发真实受击都重新判一次间隔，间隔一到就打出去
        // （所以闸卡住时不会白丢这一发，也不会因为「又不是第 20 次」而永远等不到下一发）。
        if (P.hits % aoeHits === 0) P.charged = true;
        if (!P.charged) return;
        // 最小间隔闸 —— 业主 2026-11-01 拍板的**有意偏离**官方（官方原文「每受到20次可触发受击回复的伤害后…」没有
        // 任何间隔下限）。本模式 8~12 名干员全在打一个静止、全场射程的领袖，20 次受击 1~3 秒就攒满，官方口径下
        // 全场 100 % 攻击力的法术溅射会变成每 1~2 秒一发，开场就把盘面打穿（业主报障「大锁开局秒人」）。
        // 闸只作用于**真正结算伤害的那一发**：预警特效（上面那条）的节奏不动。
        if (aoeMinIv > 0 && b2.time - P.burstAt < aoeMinIv - 1e-9) return;
        P.charged = false;
        P.burstAt = b2.time;
        b2.fx('explode', { x: e2.x, y: e2.y, r: 99, kind: 'dollBurst', id: e2.id });
        for (const u of fieldAllies(b2, e2)) hurt(b2, e2, u, e2.s.atk * aoeScale, 'arts', { tags: ['dollBurst'] });
      },
    },
    shield && {
      cd: shield.cd, icd: shield.icd, sk: shield,
      cond: () => !P.barrier,
      fire(b2, e2) { raiseBarrier(b2, e2); },
    },
    doom && {
      cd: doom.cd, icd: doom.icd, sk: doom,
      fire(b2, e2) {
        b2.fx('telegraph', { x: e2.x, y: e2.y, r: 99, kind: 'dollDoom', id: e2.id });
        for (const u of fieldAllies(b2, e2)) hurt(b2, e2, u, e2.s.atk * (doom.bb.atk_scale ?? 2), 'arts', { tags: ['dollDoom'] });
        lpLoss(b2, Math.abs(doom.bb.value ?? 30), 'dollDoom', e2);
        P.done = true;
        b2.kill(e2, null);                                          // 「技能结束后，自身立刻死亡」
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// 曼弗雷德 (boss_14, enemy_1528_manfri) — hand-added leader (docs/research/15-extra-bosses.json).
//
// Sources: enemy_database enemy_1528_manfri level 0 (生命 40000 / 攻击 1000 / 防御 600 / 法抗 40 / 移动 0.5 / 攻击间隔 5.0 /
// 攻击半径 2.0 / 重量 8 / 目标价值 2 / 远程法术; 抗性 沉默·沉睡 only; skills Pose and Funnel_rage (cd 9999 — scripted, never
// automatic); the talent blackboard in the constants block) and PRTS 曼弗雷德 (级别0): 【专注】, 【军事训练】, 第一形态
// (50 % arts normal attack), 重生 20 s with 【枯木新枝】, 第二形态 (100 % phys + a 50 % arts 浮游炮 on the same target,
// 5 s 无敌 on the switch).
//
//   · 【专注】: 「普通攻击持续攻击相同目标时，每次攻击使自身攻击速度增加60，最多叠加5层。切换目标/6s未进行攻击，则清除
//     全部增益」. Stacks on every hit of the SAME target; a switch clears them and the new target's first hit counts as
//     stack 1 [ASSUMED: PRTS clears 「切换目标后」 without saying whether that same attack counts]; 6 s without an attack
//     clears them in the tick.
//   · 【军事训练】: 80 % physical/arts dodge (blackboard `Shield.prob`). The `<伦蒂尼姆城防副炮>` half — 「对自身造成伤害后，
//     闪避效果失效30s，且自身获得8s晕眩」 — has no counterpart in this mode: nothing here is that device, so it is not
//     modelled [ASSUMED, `Shield.disable_duration` / `Shield[disable].stun` are unused].
//   · First form: normal attacks are ATK × 50 % ARTS (blackboard `Funnel_s1.attack@atk_scale` 0.5; the data's own
//     damage type is already MAGIC). Knocked out ⇒ 20 s 重生 (`Reborn.duration`) with 【枯木新枝】: one random operator
//     on the field every 0.8 s (`Reborn.interval`) for ATK × 30 % arts (`Funnel_rage.atk_scale` 0.3). Then the second
//     form, with 5 s 无敌 (`Reborn.invincible`).
//   · Second form: ATK × 100 % PHYS normal attack plus a 浮游炮 on the SAME target for ATK × 50 % arts
//     (`Funnel_s2.atk_scale` 0.5).
//   · 「首次被击倒时，结束当前波次」 has no waves in this mode: the 重生 is entered at a POOL ratio instead (see
//     MANFRI_REBORN_AT) — the shared pool is the leader's HP, so it cannot really die (kitBlackSnake's [ASSUMED],
//     DESIGN §20.10). The two 40000 bars split the pool 50 : 50.
function kitManfri(ab) {
  const aspdPer = T(ab, 'Funnel_common.attack@attack_speed') ?? 60;
  const aspdMax = T(ab, 'Funnel_common.attack@max_stack_cnt') ?? 5;
  const focusDur = T(ab, 'Funnel_common.attack@duration') ?? 6;
  const dodge = T(ab, 'Shield.prob') ?? 0.8;
  const form1Scale = T(ab, 'Funnel_s1.attack@atk_scale') ?? 0.5;
  const form2Scale = T(ab, 'Funnel_s2.atk_scale') ?? 0.5;
  const rebornDur = T(ab, 'Reborn.duration') ?? MANFRI_REBORN;
  const rebornIv = T(ab, 'Reborn.interval') ?? 0.8;
  const invincible = T(ab, 'Reborn.invincible') ?? MANFRI_INVINCIBLE;
  const rageScale = ab.sk.Funnel_rage && Number.isFinite(ab.sk.Funnel_rage.bb.atk_scale) ? ab.sk.Funnel_rage.bb.atk_scale : 0.3;
  const P = { phase: 'base', stacks: 0, last: null, lastAt: -Infinity, until: 0, waveAt: 0, turn: 0 };

  const setFocus = (b2, e2, n) => {
    P.stacks = Math.max(0, Math.min(aspdMax, n));
    if (P.stacks > 0) b2.addBuff(e2, { key: MANFRI_FOCUS_KEY, refresh: 'replace', persist: true, visible: true, mods: { aspd: aspdPer * P.stacks }, data: { stacks: P.stacks } });
    else b2.removeBuff(e2, MANFRI_FOCUS_KEY);
  };

  /** First / second form: the attack profile (and `e.form`, the model's clip set when the skeleton has one). */
  const useForm = (b2, e2, form2) => {
    e2.profile.atkScale = form2 ? 1 : form1Scale;
    e2.profile.dmgType = form2 ? 'phys' : 'arts';    // 第一形态 50 % 法术 / 第二形态 100 % 物理
    e2.form = form2 ? 'form2' : null;
  };

  const beginReborn = (b2, e2) => {
    P.phase = 'reborn';
    P.until = b2.time + rebornDur;
    P.waveAt = b2.time;
    setFocus(b2, e2, 0);
    e2.profile.noAttack = true;
    b2.addBuff(e2, { key: 'boss:manfriReborn', duration: rebornDur + 0.05, visible: true,
      flags: { invulnerable: true, untargetable: true, unblockable: true, noMove: true, stun: true } });
    b2.fx('telegraph', { x: e2.x, y: e2.y, r: 1, dur: rebornDur, kind: 'manfriReborn', id: e2.id, form: 'reborn' });
  };

  const endReborn = (b2, e2) => {
    P.phase = 'form2';
    b2.removeBuff(e2, 'boss:manfriReborn');
    e2.profile.noAttack = false;
    // 「恢复100%生命值」 is the pool's business here: a pooled leader's HP IS the shared pool (no way to refill it from
    // content) [ASSUMED, DESIGN §20.10 — same as 黑蛇]
    e2.atkCd = 0;
    useForm(b2, e2, true);
    if (invincible > 0) b2.addBuff(e2, { key: 'boss:manfriInvuln', duration: invincible, visible: true, flags: { invulnerable: true } });
    b2.fx('revive', { x: e2.x, y: e2.y, id: e2.id, kind: 'manfriReborn', form: 'form2' });
  };

  return [
    {
      spawn(b2, e2) {
        useForm(b2, e2, false);
        b2.addBuff(e2, { key: 'boss:manfriDodge', persist: true, visible: true, mods: { dodgePhys: dodge, dodgeArts: dodge } }); // 【军事训练】
      },
    },
    {
      iv: 0.1,
      tick(b2, e2) {
        if (!e2.alive) return;
        if (P.phase === 'reborn') {
          if (!e2.alive) return;
          // 【枯木新枝】: one random operator on the field every `rebornIv` s
          while (b2.time - P.waveAt + 1e-9 >= rebornIv) {
            P.waveAt += rebornIv;
            const targets = allTargets(b2, e2);
            if (!targets.length) break;
            const t = b2.rng.pick(targets);
            if (!t) break;
            b2.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'manfriFunnel' });
            hurt(b2, e2, t, e2.s.atk * rageScale, 'arts', { tags: ['manfriRage'] });
          }
          if (b2.time + 1e-9 >= P.until) endReborn(b2, e2);
          return;
        }
        // 【专注】: 6 s without an attack clears the stacks
        if (P.stacks > 0 && b2.time - P.lastAt > focusDur + 1e-9) setFocus(b2, e2, 0);
        // the first 血条 ends at the pool ratio (see MANFRI_REBORN_AT): 20 s 重生, then the second form
        if (P.phase === 'base' && e2.hpRatio <= MANFRI_REBORN_AT) { beginReborn(b2, e2); return; }
      },
    },
    {
      // 【专注】 stacks on every hit of the same target; the second form's 浮游炮 fires with the normal attack.
      dealt(c, b2, e2) {
        if (!c.target || c.dmg.type === 'element') return;
        const t = c.target;
        if (P.phase !== 'base' && P.phase !== 'form2') return;
        setFocus(b2, e2, t === P.last ? P.stacks + 1 : 1);
        P.last = t;
        P.lastAt = b2.time;
        if (P.phase === 'form2' && t.alive) {
          // 「普通攻击时，浮游炮对相同目标进行攻击，造成攻击力50%的法术普通伤害」
          b2.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'manfriFunnel' });
          hurt(b2, e2, t, e2.s.atk * form2Scale, 'arts', { tags: ['manfriFunnel'] });
        }
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------

export const BOSS_KITS = Object.freeze({
  enemy_2018_csdoll: kitDoll,          // boss_13 伤心的大锁 (hand-added leader)
  enemy_1528_manfri: kitManfri,        // boss_14 曼弗雷德 (hand-added leader)
  enemy_1515_bsnake: kitBlackSnake,    // boss_11 “不死的黑蛇” (hand-added leader)
  enemy_1507_mephi: kitMephisto,       // boss_12 梅菲斯特 (hand-added leader)
  enemy_9013_acstmk: kitHelm,          // boss_1 假想敌：胄
  enemy_9013_acstmk_2: kitHelm,        // boss_8 假想敌：胄 (隐秘核心)
  enemy_9014_acstma: kitBlade,         // “斩胄之剑”
  enemy_9015_acstmb: kitBlade,         // “破胄之锤”
  enemy_9016_acstmr: kitShell,         // 刺胄之弹
  enemy_9017_achunt: kitGun,           // boss_2 假想敌：铳
  enemy_9017_achunt_2: kitGun,         // boss_9 假想敌：铳 (隐秘核心)
  enemy_9018_actrpa: kitSpring,        // “碎铳之簧” 法术护盾
  enemy_9019_actrpb: kitSpring,        // “碎铳之簧” 元素护盾
  enemy_9020_actrpc: kitSpring,        // “碎铳之簧” 频次护盾
  enemy_9021_acduml: kitPipe,          // boss_3 假想敌：管
  enemy_9021_acduml_2: kitPipe,        // boss_10 假想敌：管 (隐秘核心)
  enemy_9022_acdumm: kitString,        // 假想敌：弦
  enemy_9023_acdums: kitEcho,          // “余音”
  enemy_1521_dslily: kitQuintus,       // boss_4 盐风主教昆图斯
  enemy_2016_csphtm: kitLucien,        // boss_5 卢西恩，“猩红血钻”
  enemy_2017_csphts: lucienCore,       // 不祥幻影
  enemy_9032_aclionk: kitLion,         // boss_6 阿利斯泰尔，帝国余晖
  enemy_10028_vtswd: kitEquip,         // 未装配刀片 (inert until animated)
  enemy_10029_vtshld: kitEquip,        // 防护背心
  enemy_10030_vtwand: kitEquip,        // 冲击式施术单元
  enemy_9033_acdeer: kitDeer,          // boss_7 “萨米的意志”
});
export const BOSS_KEYS = Object.freeze(Object.keys(BOSS_KITS));
