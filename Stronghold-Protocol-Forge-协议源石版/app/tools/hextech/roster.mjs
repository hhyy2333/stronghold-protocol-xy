// tools/hextech/roster.mjs — the hand-authored 协议源石 (Protocol Originium) roster (DESIGN §29).
//
// (Named 海克斯 until 2026-10-08: the owner renamed the feature 协议源石 — 源石 is the game's own word for Originium —
// and renamed its three rarity tiers 白银 / 黄金 / 棱彩 to 1阶 / 2阶 / 3阶 when the card art became the supplied 阶位
// images. The internal keys stay `hextech` / `hex` / silver|gold|prismatic: display-only rename, no save break.)
//
// This is the source of truth of the feature's CONTENT: 100 player cards and 38 enemy cards, their rarity and the effect
// the engine applies. It names no art: the third-party mod's rune icons, rarity frames and button sprites were removed
// from the project on 2026-10-12 (owner's decision) — their source pack carries no licence file, so the project has no
// right to redistribute them. The card face is the owner's own 阶位 image (`hextech/tier`, not in this file);
// `tools/hextech-import.mjs` keeps only the two draft sound cues. tools/build-hextech.mjs turns this file into
// data/hextech.json — the file the server and the client read; data/*.json is generated, never hand-edited
// (CONTRIBUTING §3).
//
// The names and descriptions are the remake's own: the mod's own texts describe a card game and mean nothing here.
// English translation lives in public/i18n/en.json under the same msgid (docs/I18N.md), with ja / ko / zh-TW falling
// back to it or to the Chinese msgid.
//
// Effect vocabulary (docs/META.md §2, applied by server/match/hextech.js and server/sim/content/hextech.js):
//   effect.onPick        — runs once, when the player picks the hex
//   effect.onRoundStart  — runs at the start of every prep phase the player is alive for (everyRounds: N throttles it)
//   effect.<other hook>  — any other dispatcher event (onSpend / onSold / onBattleResult / onGain / …) with its own spec
//   effect.battle        — a passive carried into every battle (attack / defence / max HP / the first leak / scripted)
//   effect.team          — true: the pick reaches every alive teammate too (each through their own ctx, as 机变 team cards)
//   mods                 — enemy hexes only: multiplied into spawns[].mods (wave hpMul/atkMul/... semantics)
//   payout               — enemy hexes only: what the players are paid at settlement (e.g. per counted leak)
// Every key maps to a ctx primitive (funds / item / layers / freeRefresh / chess / lp / shop / counter), so no new
// mutation surface is introduced. `chess.tier` is a tier number, or the token 'level' = the player's current 调度中心
// level (the draw then escalates with the shop); `chess.same: true` rolls ONCE and grants `count` copies of it (three
// identical operators merge on the spot). The tier token is validated by tools/build-hextech.mjs.
// `effect.battle.aspd` is ASPD POINTS (the flat `aspd` stat, interval = bat × 100 / aspd), not a percentage.
//
// Second batch (0.3.0 playtest #2) spec keys, all engine-side (`server/sim/content/hextech.js applySpec`):
//   rebate { per, gain }        — accrue `per`-fund spends, pay `gain` per step at the next round start
//   rebatePay true             — the paying half of `rebate`
//   shopSlot { index, pick }   — rewrite one shop slot (`pick: 'board'` = a random operator from the own board)
//   bondAtkPct N               — every sale: +N % ATK, permanently, for the operators sharing a sold bond
//   perLeak { perLeak, cap }   — at settlement: funds per counted leak (cap per round)
//   perLpLoss { perLpLoss, cap } — at settlement: funds per LP actually charged this round (cap per round).
//                                 The leak-counting sibling of the above; 战损回收 uses this one so the payout
//                                 follows the real cost (a 联防 leaker is charged only for what got past the
//                                 helpers, and a level's extra leak LP is counted too).
//   mainBondCount N            — the own most-numerous bond needs N fewer operators (the 调和 mechanism)
//   firstKillBy { profession, coins } — first kill of a battle by that profession credits coins (bounty channel)
//   firstAttackBy { profession, atkPct, seconds } — battle: each own operator of that profession's own first
//                                     attack buffs itself with atkPct for `seconds`
//   copyAllyHex true           — on pick: copy a random teammate-owned hex (highest rarity first). The draft is
//                                 PARALLEL, so the first seat to pick sees none of the others' cards yet: the card is
//                                 ARMED rather than dropped, and it is paid out once every seat has finished the draft
//                                 (server/match/hextech.js resolveMirrorCopies ← MatchHexDraft.finishHexDraft, 业主
//                                 2026-11-05「让镜像协议的复制在所有人选完协议源石时再触发复制」) or on a later gain
//                                 outside a draft, so pick order can never waste it and the copy always draws from the
//                                 draft's final cards
//   randomHexes N              — on pick: gain N extra random hexes
//   countAdd N (enemy)         — +N enemies per normal spawn group, before the preview
//
// Third batch (0.3.0 playtest #3) spec keys, all engine-side (server/sim/content/hextech.js applySpec + install, plus
// the ownership predicates of server/match/hextech.js):
//   bondCountShift { small, big }   — on pick: 附加盟约 (= 小盟约, 调和 and 独行 left out) +small members, 核心盟约
//                                     (= 大盟约) +big (a negative value makes a bond harder: it adds to the count)
//   layerTransfer true              — on battle start: half the layers of the lowest active bond move to the highest one
//   shopContractArm / shopContractDiscount / shopContractSpend — 商店契约's arm / price / consume halves
//   eliteBuy { pctPerElite }        — on buy: pctPerElite % per elite operator on the board to promote the purchase
//   itemRefund true                 — on destroy (player discard): refund the item's price
//   foresightDebt { lp }            — on buy: pay `lp` life for a 远见-discounted purchase
//   battleForRounds { rounds, battle } — on pick: a battle passive that lapses after `rounds` rounds
//   bondShare true                  — ownership: adjacent board operators share each other's bonds
//   devourTarget { maxTargets }     — ownership: 阿戈尔's devour gives the devourer +maxTargets attack targets
//   indomEmberGift { base, step }   — prep: at pick and every round start, grant ONE more 不屈余烬 item for every
//                                     `step` layers past `base` that 不屈 has (owner's rework of 2026-10-28; the
//                                     equipment itself is items/protocol.js and the card is prep-only)
//   traitSpread true                — ownership: the leftmost-bottom operator copies its IN_BATTLE 特质 to an adjacent one
//   killGift { atkPct }             — ownership: every knock-out in battle adds atkPct
//   skillFlow { layers }            — ownership: every skill a member opens adds `layers` to its own active bonds
//   bountyMul N                     — ownership: bounty income at settlement ×N
//   bountyDamage { pct }            — ownership: battle, the own units' damage to a `tag: 'bounty'` enemy ×(1 + pct%)
//   equipSlots N                    — ownership: an operator carries N equipment (the data's equipPerChess when absent)
//   northWall { shieldPct, stepPct, capPct } — ownership: the operators of the rightmost own column start with a
//                                     `shieldPct`% max-HP shield that gains `stepPct`% a second up to `capPct`%
//   immortalRevive { count }        — ownership: each own operator revives `count` time(s) per battle
//   armorBreak { defFlat }          — ownership: every allied physical hit lowers the enemy's DEF by defFlat
//   bondFission { cap, mul }        — ownership: only `cap` bonds stay active (highest layers first), they gain ×mul
//   foresightHalve true             — ownership: 远见's price-discount milestones need half the layers
//   precisionPen { perLayers, pct } — ownership: 精准 layers give 精准 + ranged operators DEF/RES penetration

/**
 * Rarity tiers (order = the escalation order used by the adjacent-rarity fallback).
 *
 * `name` is what the card shows: the owner renamed the three tiers to 1阶 / 2阶 / 3阶 when the card art became the
 * supplied dot-matrix 阶位 images (user decision, 2026-10-08 — the tier number IS the card's face now). `tier` is that
 * number, and the key of the `hextech/tier` art group in data/local-assets.json; the `id` stays the internal key every
 * server/client lookup and every saved match uses, so a rename here is display-only.
 */
export const RARITIES = [
  // 业主 2026-10-20：「增加2，3阶的抽取概率」。这一轮把 2 阶 / 3 阶的比重各抬一级（原 0.60 / 0.30 / 0.10）：
  // 2 阶 30% → 38%，3 阶 10% → 16%，1 阶自然从 60% 降到 46%（三个权重仍然和 = 1，build-hextech 会校验）。
  // 这一版的卡池本身已经明显偏重 2/3 阶（108 张我方卡里 1 阶只有约三成），所以抬的是**抽到那一档**的概率，
  // 不是卡池构成。
  { id: 'silver', name: '1阶', weight: 0.46, tier: 1 },
  { id: 'gold', name: '2阶', weight: 0.38, tier: 2 },
  { id: 'prismatic', name: '3阶', weight: 0.16, tier: 3 },
];

/** When a draft happens, how many options, how many rerolls, and how the enemy side is fed. */
export const FORMAT = {
  // R3 added 2026-10-19 (owner: 「在第三回合加一次选择协议源石」): four draws instead of three.
  // R7 added 2026-10-26 (owner: 「第7回合变成一个选取盟约专属协议源石的回合」): the round is EXCLUSIVE — the pool is
  // narrowed to cards with `requiresBond` whose bond is active for that player (server/match/match/hexDraft.js).
  rounds: [1, 3, 6, 7, 11],
  // Rounds whose draft only offers 盟约专属协议 (requiresBond cards of the player's active core bonds). An empty pool
  // (no active core bond) falls back to the normal pool so the round never deals nothing.
  exclusiveRounds: [7],
  offer: 3,
  rerolls: 1,
  timerSec: 30,
  timeout: 'random',
  enemyPerDraw: 1,
  enemyPersist: 'match',
};

// Thirteenth batch (2026-10-19) and fourteenth batch (2026-10-19) spec keys: every one is a battle script of
// server/sim/content/hexcards/batch14a.js / batch14b.js (relic cards, page one) and batch15a.js / batch15b.js
// (page two). ALL of them MUST stay in BATTLE_SPEC_KEYS (server/sim/content/hextech.js): each is an ownership-only
// mechanic, so without the key the ref never reaches a battle and the card is silently inert.
//   untouchable true                你摸不到: invulnerable for the skill's own window (skillStart → skillEnd)
//   pearlglove { chance, mul }      珠光护手: each skill damage instance rolls `chance`% for `mul`% final damage
//                                   (50 / 300 since the owner's rework of 2026-10-20: 「改成50%概率伤害提升至300％」)
//   physarts { spOnAttack, atkPctPerHit, atkPctCap }  物法皆修: +SP on every attack; +atk% per skill hit, capped
//   quantum { every, atkPct, slowPct, slowSec, healPct }  量子计算: a periodic field-wide strike + slow + self heal
//   tapdance { aspdPerHit, idleSec, maxStacks }  踢踏舞: each attack adds ONE stack (+aspdPerHit each) on a single
//                                   `idleSec` timer that every attack RESETS; capped at `maxStacks` (owner 2026-10-20:
//                                   the stacks are not independent — the whole buff lapses `idleSec` after the last hit)
//   ultrefresh { cd }               终极刷新: a skill that just ended is re-cast once, per-operator cooldown `cd`
//   omenpact { atkMaxPct, lifestealPct, hpCostPct }  不祥契约: ATK from missing HP (capped), lifesteal, HP cost/attack
//   proteinshake { perHp, def, res }  蛋白粉奶昔: +def / +res per `perHp` of max HP
//   frostghost { every, bindSec }    冰霜幽灵: bind every enemy for `bindSec` every `every` seconds
//   heavyhitter { maxHpPct }        重量级打击手: each basic attack adds a separate ARTS hit of `maxHpPct`% max HP;
//                                   ARTS since the owner's correction of 2026-10-19 (it was phys / DEF-mitigated)
//   canlight { perHitPct, perHitRiskPct }  残光: carrier damage (1 + perHitPct% × attackCount); each attack rolls
//                                   perHitRiskPct × attackCount % to take its own ATK as damage, zeroing the count
//   glasscannon { dmgPct, hpPct }   玻璃大炮: own operators deal `dmgPct`% damage, max HP `hpPct`%
//   heavyload { flatDamage }        身负重担: each hit on an enemy adds one separate ARTS instance of
//                                   `flatDamage` × (its negative status count). A FLAT amount, not a percentage
//                                   (owner's correction of 2026-10-19: 「额外造成400点法术伤害*状态数而不是400%」)
//   umbrellabreak { chance, reflectMul }  破伞: `chance`% of hits on an own operator are negated and answered
//                                   with `reflectMul`% of that damage as ARTS damage on the attacker
//   warding { cutPct }              加护: damage of the operator's OWN type is cut `cutPct`%
//   voidreturn { atkPctPerLayer, dmgCutPerLayer }  万物归虚: +atk% and a flat damage cut per layer, layers being
//                                   the operators the item removed from the reserve (备战区) when equipped
//   corpsehill { spRecovery, regenPct }   尸山: executes every other own operator at battle start (no redeploy) and the
//                                   carrier ADDS UP their base stats (max HP / ATK / DEF / block / RES), plus a flat
//                                   +`spRecovery` SP recovery and `regenPct`% max HP a second. Both flat numbers are
//                                   awarded ONCE, not per kill (owner's rework of 2026-10-20)
//   oldpower { spCostPct, dmgPct }  旧日之力: own operators' skill SP cost ×(1 + spCostPct%), damage `dmgPct`%

/**
 * The 51 player hexes (19 + 19 + 13 third/fourth batches; the second batch folded into the first block).
 *
 * Fourth batch (2026-10-09) spec keys, all engine-side (`server/sim/content/hextech.js`):
 *   perKill { per, gain, cap }        — at settlement: funds per `per` knock-outs (cap per round)
 *   sellBonus { gain, cap }           — on a sale: +gain funds (cap per round)
 *   levelRefund { pct }               — on a level-up: refund `pct`% of the price paid
 *   item { pool, count }             — grant `count` items drawn from a choices.json equip pool (the pool's own
 *                                      `maxTier` is what makes 军械库 "不高于调度中心等级"; ctx.rollPool injects shopLevel)
 *   goldenItem { tier, count }       — grant `count` GOLDEN (进阶) items of that tier; `tier: 'next'` = one above the
 *                                      last one GRANTED (the hex's own counter), clamped 1-6. A golden takes TWO spare
 *                                      copies of its base item out of the shared pool, so a grant with no stock does
 *                                      nothing and does NOT advance the ladder (后勤整备).
 *   battle.spRecoveryFlat N          — +N SP/s (a flat mod, `units.js` spRecovery)
 *   battle.blockCnt N                — +N block slots
 *   battle.spCostFlat N              — skill SP cost +N (negative = cheaper)
 *   holdLine { stepPct, def, max }   — every `stepPct`% of HP lost adds `def` DEF, at most `max` stacks (battle script)
 *   rangedExtend { profession, extend } — +`extend` attack range for that profession (battle script)
 *   lastStand { seconds }            — HP cannot drop below 1 for the first `seconds` (battle script)
 *   overdrive { selfDmgPct }         — on every skill start the caster loses that % of max HP (battle script)
 *   fieldHospital { healPct }        — on every knock-out heal the lowest-HP ally by that % of its max HP (battle script)
 *   elemAmp { elemTakenMul, erosionPerSec } — enemies take that multiplier on ELEMENT GAUGE damage, and every second
 *                                     every enemy on the field takes `erosionPerSec` erosion element damage (battle script;
 *                                     the per-second half added by §29.32)
 */
export const PLAYER_HEXES = [
  {
    id: 'hex_stipend',
    name: '战备津贴',
    desc: '获得时立即得到 3 资金；之后每回合开始时额外得到 2 资金。',
    rarity: 'silver',
    effect: { onPick: { funds: 3 }, onRoundStart: { funds: 2 } },
  },
  {
    id: 'hex_logistics',
    name: '后勤整备',
    desc: '获得时立即得到 1 件随机 1 阶进阶装备；之后每 2 回合开始时再得到 1 件进阶装备，其阶级比上次获得的装备高 1 阶（最高 6 阶）。',
    rarity: 'silver',
    effect: {
      onPick: { goldenItem: { tier: 1, count: 1 } },
      onRoundStart: { everyRounds: 2, goldenItem: { tier: 'next', count: 1 } },
    },
  },
  {
    id: 'hex_echo',
    name: '盟约回响',
    desc: '每回合开始时，所有已激活盟约 +5 层。',
    rarity: 'silver',
    effect: { onRoundStart: { allActiveLayers: 5 } },
  },
  {
    id: 'hex_refresh',
    name: '免费刷新',
    desc: '获得时立即得到 6 次免费刷新；之后每回合开始时再得到 2 次。',
    rarity: 'silver',
    effect: { onPick: { freeRefresh: 6 }, onRoundStart: { freeRefresh: 2 } },
  },
  {
    id: 'hex_recruit',
    name: '精锐预兆',
    desc: '获得时立即得到 3 张同一名当前等级阶的干员。',
    rarity: 'silver',
    effect: { onPick: { chess: { tier: 'level', count: 3, same: true } } },
  },
  {
    id: 'hex_bulwark',
    name: '坚壁',
    desc: '获得时目标生命值上限 +10；作战中，己方所有干员防御力 +30%。',
    rarity: 'silver',
    effect: { onPick: { lp: 10 }, battle: { defPct: 30 } },
  },
  {
    id: 'hex_massprod',
    name: '量产线',
    desc: '获得时，立即获得 1 名当前等级阶的干员；每回合开始时，随机获得 1 名当前等级阶的干员。',
    rarity: 'gold',
    // 业主 2026-11-01：加「获得时立即得到一名当前阶级的干员」。`onPick.chess` 与每回合那条同一个 tier 口径。
    effect: {
      onPick: { chess: { tier: 'level', count: 1 } },
      onRoundStart: { chess: { tier: 'level', count: 1 } },
    },
  },
  {
    id: 'hex_drill',
    name: '精锐训练',
    desc: '作战中，己方所有干员攻击力 +20%、攻击速度 +10；并根据当前回合 x 额外获得 5x% 攻击力与 4x 攻击速度。',
    rarity: 'gold',
    // fifth batch (2026-10-11): the static half stays a plain `battle` passive; the per-round half is the `drill` script
    // (server/sim/content/hexcards/drill.js, wired by server/sim/content/hextech.js installDrillPart).
    effect: { battle: { atkPct: 20, aspd: 10 }, drill: { atkPerRound: 5, aspdPerRound: 4 } },
  },
  {
    id: 'hex_armor',
    name: '反击装甲',
    // Owner's rebalance of 2026-10-15: the riposte now fires on damage DEALT as well as taken, at 200 % (was 100 %,
    // taken only). `onDealt` is read by hexcards/armor.js.
    desc: '作战中，己方所有干员防御力 +18%、法术抗性 +10；受到伤害或造成伤害时，对伤害来源造成 200% 防御力的真实伤害。',
    rarity: 'gold',
    // fifth batch: static +18 % DEF / +10 RES + the riposte script (hexcards/armor.js).
    effect: { battle: { defPct: 18, resFlat: 10 }, armor: { defRatio: 200, onDealt: true } },
  },
  {
    id: 'hex_overlord',
    name: '盟约之主',
    desc: '每回合开始时，所有已激活盟约 +5 层，且你人数最多的盟约所需人数 −1。',
    rarity: 'prismatic',
    effect: { onRoundStart: { allActiveLayers: 5, mainBondCount: 1 } },
  },
  {
    id: 'hex_immortal',
    name: '不灭壁垒',
    desc: '作战中，己方所有干员生命值上限 +25%；每场战斗中，己方每名干员各有 1 次复活机会。',
    rarity: 'prismatic',
    effect: { battle: { maxHpPct: 25 }, immortalRevive: { count: 1 } },
  },
  // ---- second batch (0.3.0 playtest #2) ---------------------------------------------------------------
  {
    id: 'hex_dividend',
    name: '源石红利',
    desc: '你每消耗 5 资金，下回合开始时额外得到 1 资金。',
    rarity: 'silver',
    effect: { onSpend: { rebateAccrue: true }, onRoundStart: { rebatePay: { per: 5, gain: 1 } } },
  },
  {
    id: 'hex_recovery',
    name: '战损回收',
    desc: '每场战斗每扣除 1 点目标生命值，下回合开始时额外得到 2 资金（每回合最多 12）；每场战斗第一次漏怪时，下回合开始时额外得到 2 资金。',
    rarity: 'silver',
    effect: { onBattleResult: { perLpLoss: 2, cap: 12, firstLeak: 2 } },
  },
  {
    id: 'hex_heritage',
    name: '传承',
    desc: '你每获得 1 名干员，场上拥有其任一盟约的干员永久 +1% 攻击力。',
    rarity: 'silver',
    effect: { onGain: { bondAtkPct: 1 } },
  },
  {
    id: 'hex_broadcast',
    name: '调度直播',
    desc: '每回合开始时，把商店的第一格换成 1 名你场上随机的干员。',
    rarity: 'gold',
    effect: { onRoundStart: { shopSlot: { index: 0, pick: 'board' } } },
  },
  {
    id: 'hex_vanguard',
    name: '先锋之势',
    desc: '每场战斗中，己方第一次击倒敌人时，若该次击杀来自先锋干员，你在结算后得到 4 资金；每名己方先锋干员在本场战斗中的第一次攻击直接秒杀目标（精英与首领无效）。',
    rarity: 'gold',
    effect: { battle: { firstKillBy: { profession: 'PIONEER', coins: 4 }, firstAttackExecute: { profession: 'PIONEER' } } },
  },
  {
    id: 'hex_mirror',
    name: '镜像协议',
    desc: '获得时，随机复制一名队友已拥有的一枚协议源石（优先阶位更高的一枚）；若队友尚未拥有，则在之后其获得时补上。',
    rarity: 'gold',
    effect: { onPick: { copyAllyHex: true } },
  },
  {
    id: 'hex_double',
    name: '二次抽取',
    desc: '获得时，额外随机获得两枚协议源石。',
    rarity: 'prismatic',
    effect: { onPick: { randomHexes: 2 } },
  },
  {
    id: 'hex_resonance',
    name: '共鸣协议',
    desc: '每回合开始时，你和所有队友各获得 2 次免费刷新。',
    rarity: 'prismatic',
    effect: { team: true, onRoundStart: { freeRefresh: 2 } },
  },
  // ---- third batch (0.3.0 playtest #3): the user's own list of 19 -------------------------------------
  {
    id: 'hex_bondresonance',
    name: '盟约共鸣',
    desc: '你战场上的干员与其上下左右相邻的干员共享彼此的盟约。',
    rarity: 'prismatic',
    effect: { bondShare: true },
  },
  {
    id: 'hex_layershift',
    name: '层数转移',
    desc: '战斗开始时，你层数最低的已激活盟约把一半层数转移给层数最高的已激活盟约。',
    rarity: 'silver',
    effect: { onBattleStart: { layerTransfer: true } },
  },
  {
    id: 'hex_pyrrhic',
    name: '因小失大',
    desc: '本局中，附加盟约（调和与独行除外）的激活条件减少 1 名干员，核心盟约的激活条件增加 1 名干员。',
    // 二阶 since 2026-10-13 (the owner's list): the shift is worth a full 阶位 — it hands every 附加盟约 one free member
    // and only taxes the 核心 ones. Data-only move: the mechanic is unchanged (`bondCountShift`).
    rarity: 'gold',
    effect: { onPick: { bondCountShift: { small: 1, big: -1 } } },
  },
  {
    id: 'hex_deepdevour',
    name: '深度吞噬',
    desc: '〖阿戈尔〗干员吞噬时，其攻击目标数 +1。',
    rarity: 'gold',
    effect: { devourTarget: { maxTargets: 1 } },
  },
  {
    id: 'hex_indomember',
    name: '不屈余烬',
    // 业主 2026-10-28（原话）：「不屈余烬，这个改成三阶然后给一个不屈余烬的装备，装备继承死掉不屈干员属性的5%
    // （无限叠加），然后同时拥有同构体的效果，不屈大于200层后，每150层提供一件不屈余烬（装备属性都保持一致没有
    // 先后叠的区别）」—— 三阶（was silver）。卡本身是 PREP-ONLY：战斗效果属于装备（items/protocol.js
    // `chess_item_9_99_e`），与恶魔形态 / 幽魂形态 2026-10-26 的拆法一致；【变形同构体】那一半是装备记录的
    // `canGiveBond`。`indomEmberGift` = 每次跨过 150 层（>200 起算）再发一件，pick 与每回合开始都会跑，
    // 已发件数记在卡自己的 counter 上，重跑不会重复发。
    desc: '获得时立即得到装备【不屈余烬】（该装备同时具有【变形同构体】效果）：己方每有一名【不屈】干员阵亡，装备者便继承其基础生命上限、攻击力、防御力与法抗的 5%（无限叠加，跨战斗保留；同一玩家的所有【不屈余烬】共享同一份累计值）。【不屈】盟约层数超过 200 层后，每多出 150 层再获得一件【不屈余烬】（所有副本属性一致）。',
    rarity: 'prismatic',
    effect: {
      // 业主 2026-11-01「抽到不屈余烬的概率增加」/「不屈叠层超 200 后增加出现不屈余烬机会增加 20%」：
      // 抽卡池权重（不是装备发放阶梯 —— `indomEmberGift` 那条 150 层一件保持不变）。`bond` 的**实时层数** > `fromLayers`
      // 时，这张卡在同阶位内被抽中的权重 × (1 + pct/100)；`pct` 按「出现机会」算，不是按层数算。
      drawBoost: { bond: 'indomShip', fromLayers: 200, pct: 20 },
      onPick: { item: { id: 'chess_item_9_99_e_a', count: 1 }, indomEmberGift: { base: 200, step: 150 } },
      onRoundStart: { indomEmberGift: { base: 200, step: 150 } },
    },
  },
  {
    id: 'hex_traitspread',
    name: '特质扩散',
    // 业主 2026-11-01「特质扩散加强成给右边和上面」：受益者从「最近的干员（优先右边）」改成**两个方向各挑最近的一个** ——
    // 右边最近的己方干员 + 上面最近的己方干员（不要求相邻，见 server/sim/content/garrisons/battle.js applyTraitSpread）。
    desc: '战斗开始时，你最靠左（同列更靠下）的干员把自身的战斗特质复制给右边和上面最近的干员。',
    rarity: 'gold',
    effect: { traitSpread: true },
  },
  {
    id: 'hex_killgift',
    name: '击倒馈赠',
    desc: '作战中，你的干员每击倒 1 个敌人，该干员攻击力 +10%（本场战斗内叠加）。',
    rarity: 'silver',
    effect: { killGift: { atkPct: 10 } },
  },
  {
    id: 'hex_skillflow',
    name: '技能层涌',
    desc: '作战中，你的干员每次开启技能时，其所属的已激活盟约层数 +1（单场战斗中每个盟约最多通过此效果叠加 40 层）。',
    rarity: 'silver',
    effect: { skillFlow: { layers: 1, maxLayersPerBond: 40 } },
  },
  {
    id: 'hex_eliteresonance',
    name: '精英共鸣',
    desc: '场上每有 1 名精锐干员（数量 x），你购买干员时有 5x% 概率直接获得其精锐形态。',
    rarity: 'gold',
    effect: { onBuy: { eliteBuy: { pctPerElite: 5 } } },
  },
  {
    id: 'hex_bountytriple',
    name: '悬赏倍增',
    // 业主 2026-10-26：「悬赏倍增，加个对悬赏怪增加30%伤害的效果」。钱那一半不动（settlement 的 bountyMultiplier）；
    // 新增的 `bountyDamage` 是**战斗内**的乘区（server/sim/content/hextech.js install 的 battle.on('hit')），
    // 所以它必须同时进 BATTLE_SPEC_KEYS，否则 addHexRef 会把 ref 标成 prep-only、战斗里永远看不到这张卡。
    desc: '本局中，你获得的悬赏资金 ×3；作战中，你的单位对悬赏敌人造成的伤害 +30%。',
    rarity: 'gold',
    effect: { bountyMul: 3, bountyDamage: { pct: 30 } },
  },
  {
    id: 'hex_shopcontract',
    name: '商店契约',
    desc: '获得时立即得到 3 次免费刷新；每次刷新后你购买的第一名干员价格 −1（最低 0 费）。',
    rarity: 'gold',
    effect: {
      onPick: { freeRefresh: 3 },
      onRefresh: { shopContractArm: true },
      onPrice: { shopContractDiscount: 1 },
      onBuy: { shopContractSpend: true },
    },
  },
  {
    // 业主 2026-10-24：「装备转化 … 增加效果购买装备时直接获得进阶形态，然后在本回合失效」
    // The refund half is unchanged; the new half upgrades the equipment a purchase lands (`onBuy` with `kind: 'item'`)
    // and then lapses FOR THAT ROUND (the counter is keyed by the round number, the 配给制 / 三连透支 convention).
    id: 'hex_itemrefund',
    name: '装备转化',
    desc: '你弃置装备时，返还其购买价格；你购买装备时，直接获得其进阶形态，然后本回合内该效果失效。',
    rarity: 'silver',
    effect: { onDestroy: { itemRefund: true }, onBuy: { equipGolden: true } },
  },
  {
    id: 'hex_fullkit',
    name: '整装待发',
    desc: '干员可装备 3 个装备（装备变形同构体与两个阵营装备时，两边的阵营盟约都会生效）。',
    rarity: 'prismatic',
    effect: { equipSlots: 3 },
  },
  {
    id: 'hex_northwall',
    name: '北境长城',
    desc: '战斗开始时，你最右一列的干员获得可吸收相当于其最大生命值 50% 的护盾；此后每秒增加 5%，最多到其最大生命值的 100%。',
    rarity: 'silver',
    effect: { northWall: { shieldPct: 50, stepPct: 5, capPct: 100 } },
  },
  {
    id: 'hex_armorbreak',
    name: '装甲破坏',
    desc: '作战中，你的干员造成物理伤害时，使该敌人防御力 −80（本场战斗内叠加）。',
    rarity: 'gold',
    effect: { armorBreak: { defFlat: 80 } },
  },
  {
    id: 'hex_allin',
    name: '孤注一掷',
    // 业主 2026-11-22「协议源石孤注一掷增加效果获得4块钱」：卡面加一笔「获得时」的钱 —— 与战备津贴同一种写法
    // （effect.onPick.funds，走 ctx.addFunds 的 'hex' 通道，因此不占 n19 的一回合获得上限），战斗半段一字不动。
    desc: '获得时立即得到 4 资金；获得后的 4 个回合内，己方所有干员攻击力 +200%，随后失效。',
    rarity: 'prismatic',
    effect: { onPick: { funds: 4 }, battleForRounds: { rounds: 4, battle: { atkPct: 200 } } },
  },
  {
    id: 'hex_bondfission',
    name: '盟约裂变',
    desc: '本局中你只能激活 2 个盟约（层数最高的优先），但这 2 个盟约的叠层速度提升 200%。',
    rarity: 'prismatic',
    effect: { bondFission: { cap: 2, mul: 3 } },
  },
  {
    id: 'hex_foresightdebt',
    name: '远见透支',
    desc: '本局中〖远见〗购买价格降低效果所需层数减半，但你每次通过〖远见〗折扣购买干员时消耗 1 点目标生命值（不会降至 0 以下）。',
    rarity: 'silver',
    effect: { foresightHalve: true, onBuy: { foresightDebt: { lp: 1 } } },
  },
  {
    id: 'hex_precisionpen',
    name: '精准穿透',
    desc: '〖精准〗每叠加 10 层，〖精准〗干员及你所有远程干员的攻击额外无视目标 2% 的防御力与法术抗性。',
    rarity: 'silver',
    effect: { precisionPen: { perLayers: 10, pct: 2 } },
  },
  // ---- fourth batch (0.3.0 playtest #4, the owner's review of 2026-10-09): 13 more player hexes -------------
  // The batch deliberately opens the axes the first 38 do not touch: kills as income, the sell/level-up actions
  // themselves, SP recovery and SP cost, attack range, block count, the deploy cap, redeploy time, healing,
  // element damage and the shop-level-scaled equipment roll. Enemy side unchanged (the 10 redesigns stay designs).
  {
    id: 'hex_merit',
    name: '战功簿',
    desc: '作战结束时，每击倒 5 名敌人，下回合开始时额外得到 1 资金（每回合至多 4）。',
    rarity: 'silver',
    effect: { onBattleResult: { perKill: { per: 5, gain: 1, cap: 4 } } },
  },
  {
    id: 'hex_rationing',
    name: '配给制',
    desc: '你出售干员时，额外得到 1 资金（每回合至多额外 5）。',
    rarity: 'silver',
    effect: { onSold: { sellBonus: { gain: 1, cap: 5 } } },
  },
  {
    id: 'hex_quartermaster',
    name: '军需官',
    desc: '每次提升调度中心等级时，返还该次升级费用的一半（向下取整）。',
    rarity: 'silver',
    effect: { onLevelUp: { levelRefund: { pct: 50 } } },
  },
  {
    id: 'hex_drillsergeant',
    name: '教官批注',
    desc: '作战中，己方所有干员每秒额外回复 0.3 点技力。',
    rarity: 'silver',
    effect: { battle: { spRecoveryFlat: 0.3 } },
  },
  {
    id: 'hex_holdline',
    name: '浴血',
    desc: '作战中，己方干员每损失 25% 生命值，防御力 +40（本场战斗内叠加，最多 4 层）；每次攻击回复 30 点生命。',
    rarity: 'silver',
    effect: { holdLine: { stepPct: 25, def: 40, max: 4, attackHeal: 30 } },
  },
  {
    id: 'hex_firingline',
    name: '火力延伸',
    desc: '作战中，己方远程干员的攻击距离 +1。',
    rarity: 'gold',
    effect: { rangedExtend: { position: 'RANGED', extend: 1 } },
  },
  {
    id: 'hex_shieldwall',
    name: '盾墙',
    // 业主 2026-10-24：「盾墙，额外增加效果 20% 庇护」
    desc: '作战中，己方所有干员阻挡数 +1，生命值上限 +20%，受到的物理与法术伤害降低 20%；相邻的己方单位受到的伤害与治疗，按 50% 分摊给每个相邻的【重装】干员。',
    rarity: 'gold',
    // fifth batch: static +1 block / +20 % max HP; the adjacent-重装 split is the `shieldwall` script
    // (hexcards/shieldwall.js). `ratio` is a PERCENTAGE (50 = 50 %). Only 4-neighbour, same-owner 重装 join the pool.
    // 2026-10-24: `protectPct` = the shared 庇护 (the strongest source holds, `battle.applyStrongest` under PROTECT).
    effect: { battle: { blockCnt: 1, maxHpPct: 20 }, shieldwall: { ratio: 50, protectPct: 20 } },
  },
  {
    id: 'hex_arsenal',
    name: '军械库',
    desc: '每回合开始时，随机获得 1 件不高于你调度中心等级的装备。',
    rarity: 'gold',
    effect: { onRoundStart: { item: { pool: 'pool_equip_normal', count: 1 } } },
  },
  {
    id: 'hex_laststand',
    name: '先驱',
    desc: '作战中，战斗开始后的前 30 秒，己方所有干员生命值不会降至 1 以下。',
    rarity: 'gold',
    effect: { lastStand: { seconds: 30 } },
  },
  {
    id: 'hex_overdrive',
    name: '超载协议',
    desc: '作战中，己方干员的技能消耗技力 −3；每次开启技能后，该干员失去自身最大生命值的 4% 生命。',
    rarity: 'gold',
    effect: { battle: { spCostFlat: -3 }, overdrive: { selfDmgPct: 4 } },
  },
  {
    id: 'hex_fieldhospital',
    name: '战地医院',
    // 业主 2026-10-24：「战地医院，改成造成伤害时恢复攻击范围内的干员50%攻击力的生命」
    desc: '作战中，己方干员造成伤害时，为自身攻击范围内的所有己方干员回复相当于该干员攻击力 50% 的生命。',
    rarity: 'gold',
    // The whole mechanic is the `fieldHospital` script (install in server/sim/content/hextech.js): every damage instance
    // an own operator deals heals the own operators standing in ITS CURRENT attack range by `atkPct`% of its ATK.
    effect: { fieldHospital: { atkPct: 50 } },
  },
  {
    id: 'hex_lossamp',
    name: '损伤加强',
    desc: '作战中，敌人受到的元素损伤 +50%；场上所有敌人每秒额外受到 100 点侵蚀损伤。',
    rarity: 'gold',
    effect: { elemAmp: { elemTakenMul: 1.5, erosionPerSec: 100 } },
  },
  {
    id: 'hex_warmachine',
    name: '战争机器',
    desc: '获得时：你和所有队友的目标生命值 +5；作战中，你和所有队友的干员攻击力 +16%；联防时，团队所有干员攻击力 +30%、防御力 +30%、生命值上限 +30%。',
    rarity: 'prismatic',
    // fifth batch: the pick / always-on halves are data; the 联防 aura is the `warmachine` script
    // (hexcards/warmachine.js) — it reads the three PERCENTAGE values below, keyed `hex:warmachine:unite` so it never
    // collides with this card's own `battle` passive (`hex:hex_warmachine`).
    effect: { team: true, onPick: { lp: 5 }, battle: { atkPct: 16 }, warmachine: { atkPct: 30, defPct: 30, hpPct: 30 } },
  },
  // ---- sixth batch (owner's list, 2026-10-11): 7 more player hexes ------------------------------------------
  // The names, the tier of each card and the description TEXT are the owner's, copied verbatim — including the
  // half-width `+3` / `115+2％` spellings and 破隐's one-clause text. Only the `effect` spec keys below are the
  // remake's own (they are what the engine reads); each one is documented beside its reader in
  // server/sim/content/hextech.js / server/sim/content/hexcards/.
  //
  //   humanRite  { atkPct, hpPct, cap }       人祭: an own operator's knock-out summons a 炎佑 built from that
  //                                           operator's ATK × atkPct/100 and max HP × hpPct/100, at most `cap` standing
  //                                           on the field at once (hexcards/humanrite.js; §29.30)
  //   onPick.debt { funds, rounds }           债务: on pick, a random living teammate +`funds`; for `rounds` rounds
  //                                           (the 孤注一掷 window: the pick's own round counts as the first) every
  //                                           operator that teammate buys is granted to the picker too
  //                                           (server/match/hextech.js applyHexExtras + effect:hexdebt)
  //   rangedist  { nearPct, midPct, farPct }  近大远小: the attack's damage multiplier by tile distance
  //                                           (≤1 → nearPct, 2 → midPct, ≥3 → farPct; hexcards/rangedist.js)
  //   minefield  { count, atk, bind, bindSingle }
  //                                           雷区: at battle start, `count` 多萝西-S2 mines on random deployable
  //                                           tiles; each mine's own ATK is `atk` (owner 2026-10-12: 1000, not the
  //                                           token record's 100) and it 束缚s for `bind` seconds, or `bindSingle`
  //                                           when it caught exactly one enemy (hexcards/minefield.js)
  //   breaker    true                         破隐: every enemy's 隐匿 is off (a persistent `reveal` flag)
  //                                           (hexcards/breaker.js)
  //   neurotoxin { flat, pct, seconds, cap }  神经毒素: an own operator's attack poisons the target; once a second
  //                                           for `seconds` s it takes min(cap, flat + pct% of its max HP) arts
  //                                           damage; never stacks (hexcards/neurotoxin.js)
  //   ricochet   { falloffPct, layersPerBounce, maxBounces }
  //                                           跳弹: a ranged operator's ranged attack ricochets to the nearest enemy,
  //                                           each bounce ×(1 − falloffPct/100); the ricochet count is
  //                                           floor(〖精准〗layers / layersPerBounce) + 1, at most maxBounces
  //                                           (hexcards/ricochet.js)
  //
  // Art note [ASSUMED]: HextechRunes.pck ships exactly 75 relic PNGs and the previous 75 cards use all of them
  // one-to-one. The seven icons below are deliberately reused from that set (each is thematically the closest);
  // give them their own art when a pack with spare runes is available. tools/hextech-import.mjs --check still
  // passes, because every name it is asked for is already unpacked.
  //
  // Eighth batch (the owner's list of 2026-10-12, §29.23): five 3阶 「形态」 cards. All five are engine-side:
  //   battle.extraCharges N         回响形态: at battle start every own operator's skill gains N charges of headroom
  //                                 (`Skill.maxCharges + N`), and a skill that could not hold a charge becomes a
  //                                 `charges` skill so it can hold N + 1 (server/sim/content/hextech.js install)
  //   zeroFunds true                虚空形态 (onPick): the pick zeroes the player's funds (ctx.zeroFunds)
  //   freeSpendArm true             虚空形态 (onRoundStart): arm this round's one free spend — the pick's own round is
  //                                 held back, so the first free spend is the round AFTER the pick
  //   freeSpendRefund true          虚空形态 (onSpend): the first spend of an armed round is refunded in full
  //   demonTakeover true            恶魔形态 (onPrepStart, everyPreps 2): the AI plays this round's spending —
  //                                 shop level-ups first (as far as the funds allow, so it never just buys while a level
  //                                 is affordable — §29.32), then buys and refreshes until the funds run out; it NEVER
  //                                 sells an operator the player owns (§29.32: it used to shed the weakest hand piece,
  //                                 which is how the owner lost a key operator). Placement and equipment stay the
  //                                 player's (server/match/bot.js botSpendOnly). NOTE the hook: PREP start, not ROUND
  //                                 start — every action it takes is phase-gated (PlayerState `_gate` needs PREP) and
  //                                 onRoundStart runs while the match is still in ROUND_START. Same for freeLevelUps.
  //   onPick.item { id }            恶魔形态 (2026-10-13, §29.32): the card grants its own equipment 恶魔之契
  //                                 (`chess_item_9_91_e_a`, a CUSTOM_ITEMS record), which is what decides WHO the battle
  //                                 half buffs — it replaced "a random own operator" on the owner's request.
  //   demonForm { atkPctPerSec N }  恶魔形态 (battle): every own operator CARRYING 恶魔之契 gains +N % ATK every second,
  //                                 uncapped; no carrier on the field ⇒ no growth at all
  //   freeLevelUps { step N }       天人形态 (onPrepStart): N free 调度中心 levels, the count growing by N every
  //                                 round (1, 2, 3 …) until the cap (ctx.levelUpFree pays the price itself)
  //   serpentPoints { per N }       群蛇形态 (onSold): every sale banks N enemy-points (0.5)
  //   serpentArm true               群蛇形态 (onBattleStart): floor(points) × perPoint enemies are killed at that
  //                                 battle's start and those points are spent (the count rides the ref's params)
  //   serpentKills { perPoint N }   群蛇形态: the per-point kill rate, and the ref key that makes the card
  //                                 battle-visible (BATTLE_SPEC_KEYS)
  //
  // Ninth card (the owner's list of 2026-10-12, §29.24): 幽魂形态 grants the remake's OWN equipment 幽魂
  // (`item.id` names one items.json record outright — no roll, no pool). The item is authored in
  // tools/build-data.mjs (CUSTOM_ITEMS) because the official tables cannot describe it; its mechanic (阻挡数 0 +
  // every instance of damage taken capped at 100, 流失 included) lives in server/sim/content/items/battle.js
  // (`BY_ITEM['chess_item_9_90_e']`, the `hpLoss` hook of damage.js).
  //
  // Tenth batch (the owner's list of 2026-10-12, §29.27): two 3阶 cards, both engine-side (no `effect.battle` passive —
  // each is an ownership-only mechanic, so both keys MUST stay in BATTLE_SPEC_KEYS or the ref never reaches a battle):
  //   logos   { atkPct N, damage M }   逻各斯 (server/sim/content/hexcards/logos.js): an aura over every own operator's
  //                                    CURRENT attack range — an enemy inside it whose HP is below N% of that operator's
  //                                    ATK (unit.s.atk, every buff included) takes M 无来源 true damage. That instance
  //                                    (type 'true', sourceless, canDodge false, NOT isAttack) is what no 闪避 / 格挡 /
  //                                    未命中 can cancel. The retry rule is 逻各斯 S1 殁亡's own (op-logos.js): one try
  //                                    per enemy per entry into the range, and a survivor is never tried again.
  //   oneBody { dmgPct N }             你我一体 (server/sim/content/hexcards/onebody.js): identical operators fielded
  //                                    more than once (one base chess id) sum their max HP into ONE shared pool, and
  //                                    while two or more of them have attacked the same enemy each of their attacks on
  //                                    it deals N% (150%) damage.
  {
    id: 'hex_humanrite',
    name: '人祭',
    desc: '作战中，己方干员阵亡时，根据自身攻击力（0.5）和生命上限（0.8）召唤一只炎佑，场上最多同时存在 9 只。',
    rarity: 'prismatic',
    effect: { humanRite: { atkPct: 50, hpPct: 80, cap: 9 } },
  },
  {
    id: 'hex_debt',
    name: '债务',
    desc: '获得时选取一名队友，队友金钱+3，3回合内队友购买干员时你获得一个相同干员。',
    rarity: 'prismatic',
    effect: { onPick: { debt: { funds: 3, rounds: 3 } } },
  },
  {
    id: 'hex_rangedist',
    name: '近大远小',
    desc: '干员造成伤害时根据和敌人距离，伤害提升至180%－80%（最近时伤害最高，2格时伤害不变，3格时80%）。',
    rarity: 'gold',
    effect: { rangedist: { nearPct: 180, midPct: 100, farPct: 80 } },
  },
  {
    id: 'hex_minefield',
    name: '雷区',
    desc: '战斗开始时，在6个随机可部署地块，放置多萝西的2技能的召唤物地雷（地雷攻击力2万，命中后束缚5秒；只命中1名敌人时束缚10秒）；此后每5秒在随机可部署地块生成1个地雷。',
    rarity: 'silver',
    // 业主 2026-10-24：「雷区的召唤物攻击力改成2万」 → atk 1000 → 20000 (the mine's own `s.atk`; the blast is
    // `s.atk × atk_scale` 2.6, so one mine now hits for 52000).
    effect: { minefield: { count: 6, atk: 20000, bind: 5, bindSingle: 10, periodicSec: 5, periodicCount: 1 } },
  },
  {
    id: 'hex_breaker',
    name: '破隐',
    // 业主 2026-10-24：「破隐，加强对队友也生效」 → `team: true`: every alive teammate owns the card through its own
    // ctx, so the reveal survives the picker's elimination (an eliminated player's refs are not in any battle input).
    desc: '敌人隐匿效果失效（对队友同样生效）。',
    rarity: 'silver',
    effect: { team: true, breaker: true },
  },
  {
    id: 'hex_neurotoxin',
    name: '神经毒素',
    // 业主 2026-10-24：「神经毒素，数值改变115+8%最大生命值（上限10万）点法术伤害」
    desc: '干员攻击使目标中毒，在3秒内每秒受到115+8％目标最大生命（不可叠加，伤害最高为10万）点法术伤害。',
    rarity: 'gold',
    effect: { neurotoxin: { flat: 115, pct: 8, seconds: 3, cap: 100000 } },
  },
  {
    id: 'hex_ricochet',
    name: '跳弹',
    desc: '远程干员的远程攻击在命中敌人后，会弹射到最近的敌人，每次弹射伤害衰减30%。弹射次数等于已激活精准盟约层数÷20+1（向下取整，上限6次）。',
    rarity: 'gold',
    effect: { ricochet: { falloffPct: 30, layersPerBounce: 20, maxBounces: 6 } },
  },
  // ---- eighth batch (the owner's list of 2026-10-12, §29.23): five 3阶 「形态」 cards -------------------------------
  {
    id: 'hex_echoform',
    name: '回响形态',
    // 业主 2026-10-24：「回响形态增加效果技力消耗-30%」
    desc: '作战中，己方所有干员的技能额外获得 1 次充能上限；原本不能蓄力的技能也可以蓄力 1 次；技能技力消耗 −30%。',
    rarity: 'prismatic',
    // `battle.extraCharges` is the install-side half; `echoForm.spCostPct` is the battle script of batch16.js
    // (`Skill.spCostMul`, the field 旧日之力 uses — a −30 % here means ×0.7).
    effect: { battle: { extraCharges: 1 }, echoForm: { spCostPct: -30 } },
  },
  {
    id: 'hex_voidform',
    name: '虚空形态',
    desc: '获得时立即清空你的资金；从下回合开始，每回合第一次花费资金时不消耗。',
    rarity: 'prismatic',
    effect: { onPick: { zeroFunds: true }, onRoundStart: { freeSpendArm: true }, onSpend: { freeSpendRefund: true } },
  },
  {
    id: 'hex_demonform',
    name: '恶魔形态',
    desc: '获得时立即得到装备【恶魔之契】（该装备同时具有【变形同构体】效果）。每隔一回合，休整期的资金由瓦库接管：优先升级调度中心（有钱就升），再购买干员并刷新，直到没钱为止。作战中，装备【恶魔之契】的己方干员每过一秒攻击力 +10%（本场战斗内叠加，无上限）。',
    rarity: 'prismatic',
    effect: {
      onPick: { item: { id: 'chess_item_9_91_e_a', count: 1 } },
      onPrepStart: { everyPreps: 2, demonTakeover: true },
      demonForm: { atkPctPerSec: 10 },
    },
  },
  {
    id: 'hex_heavenform',
    name: '天人形态',
    desc: '每回合开始时免费升级调度中心：第一次 +1 级，此后每次比上次多 1 级（+2、+3…），直到满级。',
    rarity: 'prismatic',
    effect: { onPrepStart: { freeLevelUps: { step: 1 } } },
  },
  {
    id: 'hex_serpentform',
    name: '群蛇形态',
    desc: '本回合每卖出一名干员，下一场战斗中敌人出场时最大生命值 −10%（最多 −50%）；回合开始时清零。',
    rarity: 'prismatic',
    effect: {
      onSold: { serpentHpLoss: { per: 10, cap: 50 } },
      onRoundStart: { serpentReset: true },
      onBattleStart: { serpentArm: true },
      // top-level so `hasBattlePart` sees it (addHexRef marks the ref battle-visible from the card's own params; the
      // match overwrites `pct` at battle start with this round's sales).
      serpentHpLossPct: { pct: 0 },
    },
  },
  {
    id: 'hex_ghostform',
    name: '幽魂形态',
    // 业主 2026-10-24：「幽魂形态，加个转职球效果然后发两件」
    // Two copies of 【幽魂】, and the item itself now carries 变形同构体 (`canGiveBond: true` in tools/build-data.mjs
    // CUSTOM_ITEMS) so worn with a faction item it counts as that item's bond — the 转职球 effect.
    desc: '获得时立即得到 2 件装备【幽魂】：阻挡数变为 0，每次受到的伤害不超过 100；【幽魂】同时视为【变形同构体】。',
    rarity: 'prismatic',
    effect: { onPick: { item: { id: 'chess_item_9_90_e_a', count: 2 } } },
  },
  // ---- tenth batch (the owner's list of 2026-10-12, §29.27): two 3阶 cards -------------------------------------
  // Both are ENGINE-side, each a module under server/sim/content/hexcards/ dispatched by installHexCards:
  //   logos   { atkPct, damage }   逻各斯: an AURA over every own operator's attack range — an enemy inside it whose
  //                                current HP is below atkPct% of that operator's ATK is struck for `damage` (9999999)
  //                                无来源 true damage, whatever the operator is doing (no attack needed). The retry rule
  //                                is 逻各斯 S1 殁亡's own (op-logos.js): one try per enemy per entry into the range, and
  //                                an enemy that SURVIVED one (不死, a 频次 unit, 限伤 on a leader) is never tried again.
  //   oneBody { dmgPct }           你我一体: identical operators (one base chess id, fielded more than once) have their
  //                                max HP SUMMED into a pool they share; while two or more of them have attacked the
  //                                same enemy, each of their attacks on it deals dmgPct% (150%) damage.
  {
    id: 'hex_logos',
    name: '逻各斯',
    desc: '作战中，己方干员的攻击范围内，生命值低于该干员攻击力 120% 的敌人立刻倒下：造成 9999999 点无来源真实斩杀伤害，无法被闪避、格挡或未命中取消。此效果为光环效果，不依赖攻击行为。',
    rarity: 'prismatic',
    effect: { logos: { atkPct: 120, damage: 9999999 } },
  },
  {
    id: 'hex_onebody',
    name: '你我一体',
    // 业主 2026-10-24：「你我一体，增加效果：相同干员均可增加盟约人数（原来只算一个），每一个增加50%攻击力」
    // The member-count half lives in server/match/bondsMeta.js (a duplicate counts by uid, not by base id, while the
    // player owns this card); `atkPerCopyPct` is the battle half (hexcards/onebody.js).
    desc: '作战中，你场上相同的干员生命上限叠加、生命共享；这些干员攻击同一名敌人时，伤害提高至 150%；相同的每一名干员都会增加盟约人数（不再只算一个），且每多一名相同的干员，他们攻击力 +50%。',
    rarity: 'prismatic',
    effect: { oneBody: { dmgPct: 150, atkPerCopyPct: 50 } },
  },
  // ---- eleventh batch (the owner's own list of 2026-10-13, §29.34): 13 more player hexes ---------------------------
  // The names, tiers and effects are the owner's list; the `desc` keeps the owner's own wording (only the shorthand
  // 「给三个转职球」-style lines are spelled out as the grant they mean). The spec keys this batch introduces, each
  // documented beside its reader in server/sim/content/hextech.js / server/match/*.js:
  //
  //   bondLayerViewPct N              圣约回响: bond-LAYER thresholds and milestones read a VIEW of the layer count
  //                                   scaled by (1 + N/100); the stored layers never move (盟约 activation itself is a
  //                                   MEMBER count and is deliberately untouched).
  //   onRefresh.miracleZeroCostPct    电表倒转·改: on a FREE refresh (奇迹), that percentage chance that every operator
  //                                   this refresh shows costs 0 funds. [ASSUMED: 「奇迹」 is the owner's name for the
  //                                   free refresh the 奇迹 bond hands out, so the trigger is "this refresh was free".]
  //   prismLayers { per }             盟约棱镜: each round start, once per DISTINCT non-core bond among the board
  //                                   operators, +per layers to every CORE bond.
  //   onSold.eliteGrant { funds }     紧急拨款: selling an ELITE operator pays `funds` at once and arms the next
  //                                   refresh's guaranteed slot (`onRefresh.eliteGrantRefresh` spends the arm).
  //   bondEqualize true               均衡盟约: each round start, every ACTIVE bond that HOLDS layers gets the
  //                                   rounded-up average of THEIR total (向上取整). A bonds.json `noStack` bond
  //                                   (独行 / 绝技 / 调和 / 协防干员) is out of both sides of the sum — its layers are
  //                                   never shown, so a share handed to it would be invisible AND unspendable
  //                                   (业主 2026-10-14: 「不应该均衡绝技和独行这种层数没意义的」).
  //   lastDitch { lpBelow, layerMul, freeRefresh }
  //                                   背水一战: while the own LP is BELOW lpBelow, every bond layer gain is ×layerMul
  //                                   (prep: `layerGainMulOf`; battle: the `layerGain` hook, armed per battle by
  //                                   `onBattleStart.lastDitchArm` — the sim has no LP, so the match stamps whether the
  //                                   window is open) and the first refresh of each round is free
  //                                   (`onRoundStart.lastDitchRefresh`).
  //   onBattleStart.parasiteLayers { per }
  //                                   盟约寄生 (2026-10-21 REWORK: replaced by `onPick.pickTeammate` + `onRoundStart.
  //                                   parasiteShare`, documented in the fifteenth-batch block below). The old key is
  //                                   kept in this comment for history only.
  //   onMerge.eliteBondGrant true     三连透支: merging an elite operator grants one ELITE operator carrying the board's
  //                                   most numerous bond, then the card lapses FOR THAT ROUND (the counter is keyed by
  //                                   the round number, like 配给制's sell cap, so it re-arms next round).
  //   shopTune { refreshPrice, buyDiscount, firstRefreshTopBond }
  //                                   升级刷新: the refresh costs `refreshPrice` funds (`PlayerState.refreshPriceNow`),
  //                                   every operator costs `buyDiscount` less (`onPrice.shopTunePrice`), and the first
  //                                   refresh of each round shows one operator of the own most-numerous bond
  //                                   (`onRefresh.shopTuneRefresh`).
  //   后勤整备-style item grants      转职大师 / 赌狗大师 / 人力部资源 / 博士投影: the plain `item { id, count }` shape
  //                                   (【变形同构体】 is the item players call 转职球 — docs/history/0.1.1.md §21.7).
  {
    id: 'hex_covenantecho',
    name: '圣约回响',
    desc: '你的「盟约」叠层在判定阈值奖励时额外视为 +50%（不改变实际层数）。',
    rarity: 'prismatic',
    effect: { bondLayerViewPct: 50 },
  },
  {
    id: 'hex_meterflip',
    name: '电表倒转·改',
    desc: '当你触发「奇迹」（免费刷新）时，有 15% 概率使本次刷新出现的干员费用变为 0。',
    rarity: 'gold',
    effect: { onRefresh: { miracleZeroCostPct: 15 } },
  },
  {
    id: 'hex_bondprism',
    name: '盟约棱镜',
    desc: '每回合开始时，你场上非核心盟约每有一个不同阵营，你的核心盟约层数 +3。',
    rarity: 'gold',
    effect: { onRoundStart: { prismLayers: { per: 3 } } },
  },
  {
    id: 'hex_emergencygrant',
    name: '紧急拨款',
    // Owner's rebalance of 2026-10-15: the payout is 2 funds (was 6); 2026-10-31: 2 → 3.
    desc: '每当你卖出一名精锐（三星）干员，立刻获得 3 资金；下一次刷新必定出现你场上人数最多盟约的干员。',
    rarity: 'gold',
    effect: { onSold: { eliteGrant: { funds: 3 } }, onRefresh: { eliteGrantRefresh: true } },
  },
  {
    id: 'hex_bondequalize',
    name: '均衡盟约',
    desc: '每回合开始时，所有已激活盟约的层数均摊（总值 ÷ 已激活数量，向上取整；不显示层数的盟约不参与）。',
    rarity: 'gold',
    effect: { onRoundStart: { bondEqualize: true } },
  },
  {
    id: 'hex_lastditch',
    name: '背水一战',
    // 业主 2026-10-24：「背水一战，改成目标生命自动变为1然后锁血两回合。干员攻击力+50叠层+50%」
    // The whole card is the new shape: LP is set to 1 on pick (`onPick.lpSet`), LP LOSS is ignored for `lockRounds`
    // rounds (`lastDitch.lockRounds`, read by the settlement), every own operator gets `battle.atkPct` and every bond
    // layer gain is ×`layerMul` (1.5) while the window is open. The old 「LP < 5 ⇒ ×2 + free refresh」 is gone with it.
    desc: '获得时目标生命值变为 1；接下来的 2 回合内，目标生命值不会因漏怪而减少。作战中己方所有干员攻击力 +50%，所有盟约叠层速度 +50%。',
    rarity: 'gold',
    effect: {
      onPick: { lpSet: 1 },
      battle: { atkPct: 50 },
      lastDitch: { lpSet: 1, lockRounds: 2, atkPct: 50, layerMul: 1.5 },
      onBattleStart: { lastDitchArm: true },
    },
  },
  {
    id: 'hex_bondparasite',
    name: '盟约寄生',
    // 业主 2026-10-24：「盟约寄生加一条可以让寄生者和被寄生者都知道寄生对象」
    // Both sides now see the pairing: the picker's ref carries `parasite.partnerName` (its `desc` is rewritten at pick
    // time by server/match/hextech.js), and the host gets a watcher ref of its own that names the picker.
    desc: '获得时随机选择一名队友（你和该队友都能看到寄生对象）；每回合开始时，该队友上一回合获得的总层数平均（向上取整）加到你所有可叠层的已激活盟约上。',
    rarity: 'silver',
    // 业主 2026-10-21 改版：原来是「战斗开始时整备区每名干员给最高层盟约 +2 层」。现在随机选一名队友，按该队友
    // 上一回合新增总层数平均分配到自己的可叠层已激活盟约。选人/快照在 match 侧（server/match/hextech.js
    // applyHexExtras `pickTeammate`），分配在准备期 applySpec `parasiteShare`；单人无队友时整张卡不生效。
    effect: { onPick: { pickTeammate: 'parasite' }, onRoundStart: { parasiteShare: true } },
  },
  {
    id: 'hex_tripleoverdraft',
    name: '三连透支',
    desc: '你合成精锐干员时，随机获得一名你场上人数最多盟约的精锐干员，然后本回合失效。',
    rarity: 'gold',
    effect: { onMerge: { eliteBondGrant: true } },
  },
  {
    id: 'hex_upgraderefresh',
    name: '升级刷新',
    desc: '刷新费用变为 2 资金；购买干员所需费用 −1；每回合第一次刷新必定出现一名你场上人数最多盟约的干员。',
    rarity: 'gold',
    effect: {
      shopTune: { refreshPrice: 2, buyDiscount: 1, firstRefreshTopBond: true },
      onRefresh: { shopTuneRefresh: true },
      onPrice: { shopTunePrice: true },
    },
  },
  {
    id: 'hex_mastermorph',
    name: '转职大师',
    desc: '获得时立即得到 3 件【变形同构体】（转职球）。',
    rarity: 'gold',
    effect: { onPick: { item: { id: 'chess_item_6_09_e_a', count: 3 } } },
  },
  {
    id: 'hex_mastergamble',
    name: '赌狗大师',
    desc: '获得时立即得到 2 件【拟态物质】；此后每 3 个回合开始时再获得 1 件【拟态物质】。',
    rarity: 'gold',
    effect: {
      onPick: { item: { id: 'chess_item_5_05_e_a', count: 2 } },
      // 业主 2026-10-31：「每3回合再给一个拟态物质」——获得后每 3 个回合（第 3、6、9… 个回合开始）。
      onRoundStart: { item: { id: 'chess_item_5_05_e_a', count: 1 }, everyRounds: 3, skipFirst: true },
    },
  },
  {
    id: 'hex_hrsupply',
    name: '人力部资源',
    desc: '获得时立即得到 1 件【人事部文档】。',
    rarity: 'gold',
    effect: { onPick: { item: { id: 'chess_item_6_08_e_a', count: 1 } } },
  },
  {
    id: 'hex_docproject',
    name: '博士投影',
    desc: '获得时立即得到 1 件【博士投影】。',
    rarity: 'gold',
    effect: { onPick: { item: { id: 'chess_item_5_06_e_a', count: 1 } } },
  },
  // ---- tenth batch (the owner's list of 2026-10-15): 13 more player hexes ----
  {
    id: 'hex_weaponmaster',
    name: '武器大师',
    desc: '获得时立即得到装备【天马之盔】与【天马之枪】各一件。',
    rarity: 'gold',
    // item.ids (added for this card): one of EACH named record, in order — the single-id form cannot hand out two
    // different pieces, and the pool/tier forms roll. Both ids are official 5/6 阶 equipment (items.json).
    effect: { onPick: { item: { ids: ['chess_item_5_09_e_a', 'chess_item_6_01_e_a'] } } },
  },
  {
    id: 'hex_beacon',
    name: '共享信标',
    desc: '获得时你和所有队友各得到装备【信标】一件。',
    rarity: 'silver',
    // team: true — every alive teammate runs the same handler through its OWN ctx, so each keeps its own copy
    // (the mechanism 共鸣协议 / 战争机器 use).
    effect: { team: true, onPick: { item: { id: 'chess_item_5_04_e_a', count: 1 } } },
  },
  {
    id: 'hex_pandora',
    name: '潘多拉魔盒',
    desc: '获得时，将你已拥有的所有协议源石（含本张）随机更换为 3 阶协议源石。',
    rarity: 'prismatic',
    effect: { onPick: { pandora: true } },
  },
  {
    id: 'hex_blockwall',
    name: '挡挡',
    // 业主 2026-10-28 重做（原话）：「挡挡，效果重做，不屈干员阻挡数+3，每次不屈干员死亡时，给所有不是不屈的干员
    // 一个不屈干员血量上限护盾」—— 旧的「按层数 +1 / 每 150 层再 +1」整条删掉；`block` = 平 +3，`shieldPct` = 阵亡者
    // 生命上限的百分比（100 = 全额）。
    desc: '作战中，不屈干员阻挡数 +3；每有一名不屈干员阵亡，所有不是不屈的己方干员获得一个等同于该干员生命上限的护盾。',
    rarity: 'silver',
    effect: { blockwall: { block: 3, shieldPct: 100 } },
  },
  {
    id: 'hex_sharepain',
    name: '不区区！',
    // 业主 2026-10-28（原话）：「不区区，除了原有效果外，外加一个不屈效果触发时，给所有已激活层数+1」——
    // `indomLayers` = 每次〖不屈〗触发时，该玩家**所有已激活盟约**各 +N 层（含〖不屈〗自己）。
    desc: '作战中，不屈干员会为其他干员分担 50% 的伤害。此外，〖不屈〗效果触发时，所有已激活盟约的层数 +1。',
    rarity: 'gold',
    effect: { sharePain: { pct: 50, indomLayers: 1 } },
  },
  {
    id: 'hex_terramourn',
    name: '泰拉在上',
    desc: '作战中，己方干员阵亡时对周围 8 格造成其攻击力 200% 的法术伤害，并附加灼燃损伤。',
    rarity: 'gold',
    effect: { deathBlast: { atkPct: 200, radius: 1 } },
  },
  {
    id: 'hex_directive',
    name: '指令之意',
    desc: '作战开始时，在狙击、近卫、术师三个职业中随机指定一种，该职业的己方干员攻击力 +50%。',
    rarity: 'gold',
    effect: { directiveAtk: { atkPct: 50 } },
  },
  {
    id: 'hex_directive2',
    name: '指令之意·改',
    desc: '作战开始时，在物理、法术两种伤害类型中随机指定一种，己方干员造成该类型伤害时提升至 200%。',
    rarity: 'prismatic',
    effect: { directiveType: { mul: 200 } },
  },
  {
    id: 'hex_bigdiscount',
    name: '可露希尔大降价',
    desc: '获得时，本回合内接下来 3 次刷新免费，且购买干员与装备免费。',
    rarity: 'gold',
    effect: { onPick: { discount: { refreshes: 3, buys: 3 } } },
  },
  {
    id: 'hex_rabbithead',
    name: '兔头',
    desc: '作战中，己方攻击力最高的干员攻击力 +70%，攻击力最低的干员攻击力 −50%。',
    rarity: 'silver',
    effect: { rabbitHead: { top: 70, bottom: -50 } },
  },
  {
    id: 'hex_profresonance',
    name: '职业共鸣',
    desc: '作战中，每有一名与自身相同职业的己方干员，该干员攻击力与防御力 +10%。',
    rarity: 'silver',
    effect: { profResonance: { pct: 10 } },
  },
  // ---- thirteenth batch (业主 2026-10-19, 原话照抄；机制脚本在 server/sim/content/hexcards/batch14a.js / batch14b.js) ----
  // 你摸不到 · 珠光护手 · 物法皆修 · 量子计算 · 踢踏舞 · 终极刷新 · 不祥契约 · 蛋白粉奶昔（3 阶）
  // 冰霜幽灵 · 重量级打击手（1 阶）
  {
    id: 'hex_untouchable',
    name: '你摸不到',
    desc: '作战中，己方干员释放技能期间免疫伤害。',
    rarity: 'prismatic',
    effect: { untouchable: true },
  },
  {
    id: 'hex_pearlglove',
    name: '珠光护手',
    // 业主改版 2026-10-20：「协议『珠光护手』改成50%概率伤害提升至300％」（初版 30% / 200%）
    desc: '作战中，己方干员的技能有 50% 概率伤害提升至 300%。',
    rarity: 'prismatic',
    effect: { pearlglove: { chance: 50, mul: 300 } },
  },
  {
    id: 'hex_physarts',
    name: '物法皆修',
    desc: '作战中，己方干员每次攻击回复 1 点技力；技能每造成一次伤害，攻击力 +10%，最多 +300%。',
    rarity: 'prismatic',
    effect: { physarts: { spOnAttack: 1, atkPctPerHit: 10, atkPctCap: 300 } },
  },
  {
    id: 'hex_quantum',
    name: '量子计算',
    desc: '每 10 秒对全场敌人造成一次物理伤害，伤害为场上攻击力最高干员的 300% 攻击力，并使其减速 30%、持续 3 秒，同时为己方干员回复 20% 最大生命值。',
    rarity: 'prismatic',
    effect: { quantum: { every: 10, atkPct: 300, slowPct: 30, slowSec: 3, healPct: 20 } },
  },
  {
    id: 'hex_tapdance',
    name: '踢踏舞',
    // 业主 2026-10-20:「不是每层独立 2 秒到期，不独立。加上上限（325）」—— 一层共享的 2 秒计时（每次攻击重置），
    // 层数上限 325。卡面写清上限，免得玩家以为是无限叠。
    desc: '作战中，己方干员每次攻击提升 7 点攻击速度，2 秒不攻击后失效，最多叠加 325 层。',
    rarity: 'prismatic',
    effect: { tapdance: { aspdPerHit: 7, idleSec: 2, maxStacks: 325 } },
  },
  {
    id: 'hex_ultrefresh',
    name: '终极刷新',
    desc: '作战中，己方干员施放技能后会再次施放一次（同一干员 30 秒冷却）。',
    rarity: 'prismatic',
    effect: { ultrefresh: { cd: 30 } },
  },
  {
    id: 'hex_omenpact',
    name: '不祥契约',
    desc: '作战中，己方干员基于已损失生命值获得攻击力（最多 +150%）与 40% 吸血；每次攻击消耗当前生命值的 5%。',
    rarity: 'prismatic',
    effect: { omenpact: { atkMaxPct: 150, lifestealPct: 40, hpCostPct: 5 } },
  },
  {
    id: 'hex_proteinshake',
    name: '蛋白粉奶昔',
    desc: '作战中，己方干员每 100 点最大生命值提升 10 点防御力、0.1 点法术抗性，并使其受到的治疗量 +2%。',
    rarity: 'prismatic',
    effect: { proteinshake: { perHp: 100, def: 10, res: 0.1, healTakenPct: 2 } },
  },
  {
    id: 'hex_frostghost',
    name: '冰霜幽灵',
    desc: '每 12 秒束缚全场敌人 3 秒。',
    rarity: 'silver',
    effect: { frostghost: { every: 12, bindSec: 3 } },
  },
  {
    id: 'hex_heavyhitter',
    name: '重量级打击手',
    desc: '作战中，己方干员的攻击额外造成相当于自身最大生命值 20% 的法术伤害。',
    rarity: 'silver',
    effect: { heavyhitter: { maxHpPct: 20 } },
  },
  // ---- fourteenth batch (业主 2026-10-19, 原话照抄；卡级脚本在 server/sim/content/hexcards/batch15a.js / batch15b.js) ----
  // 残光 · 玻璃大炮 · 旧日之力（2 阶）· 破伞 · 万物归虚 · 尸山（3 阶）· 身负重担 · 加护（1 阶）
  //
  // 四张卡发装备（残光 / 加护 / 万物归虚 / 尸山）：卡片只负责**发**那件装备（`onPick.item`），装备的效果属于装备自己 ——
  // 战斗半边写在 server/sim/content/items/protocol.js 的 BY_ITEM 表里（与幽魂 9_90 同一个家），装上就生效，与「玩家有没有
  // 这张协议源石」无关（业主 2026-10-26「所有协议装备都依靠对应的协议源石生效的bug这个还没修」）。下面的 `canlight` /
  // `warding` / `voidreturn` / `corpsehill` 字段是**卡片记录上的数值备份**，装备的 params（tools/build-data.mjs CUSTOM_ITEMS）
  // 才是战斗读的那一份。
  {
    id: 'hex_canlight',
    name: '残光',
    desc: '获得装备【残光】：装备者伤害提升至（1 + 30% × x），x 为装备者本场战斗的攻击次数；每次攻击有 4x% 概率受到自身攻击力的一次伤害，触发后 x 归零。',
    rarity: 'gold',
    effect: {
      onPick: { item: { id: 'chess_item_9_92_e_a', count: 1 } },
      canlight: { perHitPct: 30, perHitRiskPct: 4 },
    },
  },
  {
    id: 'hex_glasscannon',
    name: '玻璃大炮',
    desc: '作战中，己方干员伤害提升至 150%，最大生命值下降至 80%。',
    rarity: 'gold',
    effect: { glasscannon: { dmgPct: 150, hpPct: 80 } },
  },
  {
    id: 'hex_heavyload',
    name: '身负重担',
    desc: '作战中，己方干员攻击拥有负面状态的敌人时，额外造成 400 点法术伤害 × 该敌人身上的负面状态数。',
    rarity: 'silver',
    // 业主修正 2026-10-19：不是「伤害 +400% × 状态数」，是「额外造成 400 点法术伤害 × 状态数」——
    // 固定值（flatDamage）、独立一发法术伤害，不是倍率。
    effect: { heavyload: { flatDamage: 400 } },
  },
  {
    id: 'hex_umbrellabreak',
    name: '破伞',
    // 业主 2026-10-24：「破伞，数值改成40%概率反伤800%」
    desc: '作战中，己方干员被击中时有 40% 概率免受此次伤害，并对攻击方造成「此次伤害值 × 8」的法术伤害。',
    rarity: 'prismatic',
    effect: { umbrellabreak: { chance: 40, reflectMul: 800 } },
  },
  {
    id: 'hex_warding',
    name: '加护',
    desc: '获得装备【加护】：该干员受到与自身伤害类型相同的伤害时，该次伤害减少 60%。',
    rarity: 'silver',
    effect: {
      onPick: { item: { id: 'chess_item_9_93_e_a', count: 1 } },
      warding: { cutPct: 60 },
    },
  },
  {
    id: 'hex_voidreturn',
    name: '万物归虚',
    desc: '获得装备【万物归虚】：装备时移除备战区所有干员。作战开始时，装备者获得「被移除干员数」层，每层 +20% 攻击力、减少 30 点受到的伤害。',
    rarity: 'prismatic',
    effect: {
      onPick: { item: { id: 'chess_item_9_94_e_a', count: 1 } },
      voidreturn: { atkPctPerLayer: 20, dmgCutPerLayer: 30 },
    },
  },
  {
    id: 'hex_corpsehill',
    name: '尸山',
    // 业主改版 2026-10-20：「三阶『尸山』，加成改成：获得其他干员属性（生命值，攻击力，阻挡数，防御力，法抗）和
    // 技力回复+1，每秒回复1%最大生命」。逐字口径：击杀不变（不可重部署），加成从「每杀 1 人 +20%×5 项 + 0.3 技力
    // + 3%回复」换成「把被击杀者的基础属性逐项加起来」；技力回复 +1 与每秒 1% 最大生命都是**固定值，全场只算一次**
    // （业主 2026-10-20 选定），不随击杀数放大。
    // 业主 2026-11-04「给尸山装备添加免疫晕眩和冻结等特殊状态」：卡面补一句「装备者免疫晕眩、冻结等特殊状态」
    // （行为在装备自己身上：server/sim/content/items/protocol.js corpseHill，列表 buffs.js `SPECIAL_STATES`）。
    desc: '获得装备【尸山】：战斗开始时直接击杀其他所有己方干员（不可重部署）。装备者获得他们的基础生命值、攻击力、阻挡数、防御力与法抗，技力回复 +1，且每秒恢复自身 1% 最大生命。装备者免疫晕眩、冻结等特殊状态。',
    rarity: 'prismatic',
    effect: {
      onPick: { item: { id: 'chess_item_9_95_e_a', count: 1 } },
      corpsehill: { spRecovery: 1, regenPct: 1 },
    },
  },
  {
    id: 'hex_oldpower',
    name: '旧日之力',
    desc: '作战中，己方干员的技力消耗 +20%，伤害提升至 140%。',
    rarity: 'gold',
    effect: { oldpower: { spCostPct: 20, dmgPct: 140 } },
  },
  // ---- fifteenth batch (业主 2026-10-21): three new player cards ------------------------------------------------
  //   onGainTrait { halfActiveBonds }   盟约获得: whenever a 获得时 (SERVER_GAIN) trait fires, the trait's own largest
  //                                     single-bond layer gain X is measured; every ACTIVE stackable bond then gains
  //                                     floor(X / 2) layers. The trait itself still runs unchanged.
  //   onGainTrait { investor }          投资天才: every 获得时 trait trigger adds N 投资人 layers (banked even while the
  //                                     bond is inactive).
  //   gainTraitExtra N                  投资天才: 获得时 traits trigger N more times (1 + N when 投资人 is inactive,
  //                                     the bond's own 2/3 + N when it is).
  //   bondNeedBonus { bondId, n }       投资天才: that bond needs `n` fewer members to activate (read from the ref by
  //                                     server/match/hextech.js bondNeedBonusOf → bondsMeta.computeBonds; the member
  //                                     COUNT itself is untouched).
  //   heartsteel { every, dmgMaxHpPct, maxHpGain, layerGain }   心之钢: the numbers of its equipment
  //                                     chess_item_9_96_e_a. The battle half is the ITEM's (items/protocol.js
  //                                     chess_item_9_96_e) and reads the item record; this card field stays as the
  //                                     documented copy of the same four numbers.
  {
    id: 'hex_bondgain',
    name: '盟约获得',
    desc: '「获得时」类特质触发时，该特质每增加 X 层，你的所有已激活盟约额外 +向下取整(X÷2) 层。',
    rarity: 'gold',
    effect: { onGainTrait: { halfActiveBonds: true } },
  },
  {
    // 业主 2026-10-22：「协议投资天才改成三阶」→ rarity gold → prismatic（2 阶 → 3 阶）。三个效果一项没动，换的只是
    // 它在抽取里的档位：`data/hextech.json` 的 rarities 权重按档位算，所以卡池构成随之把一张从 2 阶挪到 3 阶。
    id: 'hex_investgenius',
    name: '投资天才',
    desc: '你的【投资人】盟约所需人数 −1；「获得时」类特质额外触发 1 次；每次「获得时」类特质触发时，【投资人】+1 层。',
    rarity: 'prismatic',
    effect: { onGainTrait: { investor: 1 }, gainTraitExtra: 1, bondNeedBonus: { bondId: 'investShip', n: 1 } },
  },
  {
    id: 'hex_heartsteel',
    name: '心之钢',
    desc: '立刻获取一件装备【心之钢】，此后每两回合获得一件【心之钢】装备，共获得三件。',
    rarity: 'prismatic',
    effect: {
      onPick: { item: { id: 'chess_item_9_96_e_a', count: 1, total: 3 } },
      onRoundStart: { everyRounds: 2, skipFirst: true, item: { id: 'chess_item_9_96_e_a', count: 1, total: 3 } },
      heartsteel: { every: 3, dmgMaxHpPct: 100, maxHpGain: 150, layerGain: 2 },
    },
  },
  // ---- sixteenth batch (业主 2026-10-24): eleven new player cards -----------------------------------------------
  // The owner's list, verbatim, one card per line. The spec keys this batch introduces are documented beside their
  // readers:
  //   onPick.otherRandomHexes N   无私奉献 (server/match/hextech.js applyHexExtras): every OTHER alive teammate gains N
  //                               random hexes (weighted, never one it owns). `team: true` cannot express it — that
  //                               reaches the picker too, and the card says 除自己外.
  //   onRoundStart.randomItem     玩偶批发商 (applySpec): one random item out of `ids`.
  //   adaptiveGrowth { pctPerTier }  自适应成长 (hexcards/batch16.js): ATK / DEF / max-HP +8 % per TIER of the enemy's
  //                               own 协议源石 (battle.flags.enemyHexIds → data/hextech.json rarities), so a 16 %-weight
  //                               3阶 plus two 1阶 is 5 tiers = +40 %.
  //   drawBlade { atkPct, defPct, hpPct, lifestealPct, bond }  亮剑 (batch16.js): own RANGED operators ×1.5 ATK, ×3
  //                               DEF / max HP, 20 % lifesteal, and they count as 【突袭】 members.
  //   pressureCooker { hpPct, elemPct, radius }  高压锅 (batch16.js): every second each own GROUND operator deals
  //                               `hpPct`% of its max HP as arts damage around itself + `elemPct`% of that as 灼燃.
  //   spellArcher { pct }         神射法师 (batch16.js): an own operator's arts damage instance also deals `pct`% of it
  //                               as a separate PHYS instance.
  //   soulBomb { every } + onBattleStart.soulBombArm  灵魂炸弹 (batch16.js + server/match/player/round.js): the match
  //                               banks every 医疗 operator's healing for the whole game into the ref; every `every`
  //                               seconds the battle hits every enemy for that number and heals every own operator by it.
  //   dread { seconds }           惊惧 (batch16.js): the FIRST ground-operator hit on an enemy 战栗s it for `seconds`.
  //   infernalConduit { dps, seconds, elemPct }   炼狱导管 (batch16.js): every attack adds an independent 灼烧 stack
  //                               (`dps` arts/s for `seconds`, unlimited stacks) + `elemPct`% of it as 灼燃.
  //   onPick.artifactKit { ids } + onRoundStart.artifactStage { rungs: [{ delta, ids }] }   神器整备 (applySpec):
  //                               one piece of the equipment a 1阶 (silver) 协议源石 itself hands out on the pick, one
  //                               from the 2阶 (gold) tier at the next round start, one from the 3阶 (prismatic) tier
  //                               three rounds after the pick (业主 2026-10-24 — the pools are the card's OWN ids).
  {
    id: 'hex_selfless',
    name: '无私奉献',
    desc: '获得时，除你之外，每名队友额外随机获得一枚协议源石。',
    rarity: 'prismatic',
    effect: { onPick: { otherRandomHexes: 1 } },
  },
  {
    id: 'hex_dollwholesale',
    name: '玩偶批发商',
    // 业主原文是「阿米娅玩偶 / 可露希尔玩偶」；本作装备表里只有两个【玩偶】记录（可露希尔柜台的两种玩偶），
    // 所以这张卡在这两个之间随机：[ASSUMED] 精打细算玩偶 / 见钱眼开玩偶。
    // 业主 2026-10-25「玩偶批发在获得时，获得一个玩偶」：从「每回合发一个」改成「获得时发一个」。
    // 业主 2026-10-25「玩偶批发增加每回合获得一个」：**加回来**——`onPick` 那一份保留，另加每回合开始再发一个，
    // 于是「获得时 1 个 + 之后每回合 1 个」。两半走的是同一个 spec 处理器（server/sim/content/hextech.js
    // `spec.randomItem`），它不按 hook 分流，`onPick` 与 `onRoundStart` 都会跑到。
    desc: '获得时，随机获得一个【精打细算玩偶】或【见钱眼开玩偶】；之后每回合开始时再随机获得一个。',
    rarity: 'gold',
    effect: {
      onPick: { randomItem: { ids: ['chess_item_2_05_e_a', 'chess_item_2_07_e_a'] } },
      onRoundStart: { randomItem: { ids: ['chess_item_2_05_e_a', 'chess_item_2_07_e_a'] } },
    },
  },
  {
    id: 'hex_replicate',
    name: '复制',
    // 业主 2026-10-25：「增加协议源石『复制』2阶：随机复制一个拥有协议源石，自身消失」。
    // 2 阶 = rarity 'gold'. The copy is a second EffectRef of a random OTHER card the player owns, then 复制 removes
    // itself — both halves are match state, so the spec only carries the switch (server/match/hextech.js
    // `drainPendingHexCopies`).
    // 业主 2026-11-01「协议『复制』加个第一个时保留效果」：手上还没有别的协议源石可复制时（它是你的第一枚）**不消失**，
    // 留到下一次获得协议源石时复制**那一枚**再消失（server/match/hextech.js `resolveWaitingReplicate`）。
    // 业主 2026-11-04「能让协议源石复制只能复制自选协议吗？」：候选池收窄为**他自己在三选一里挑中的**那些
    // （`data.selfPicked` / server/match/hextech.js `selfPickedHexIds`）。以前池子是「我拥有的一切」，于是队友抽到的
    // 团队卡（战争机器）会被复制 —— 玩家原话「他会先复制成队友选的全体增益的海克斯」。二次抽取 / 镜像协议 / 潘多拉
    // 换回来的同样不再是候选；「留到下一张」也只认自选的那一张，否则它会变成绕开这条口径的后门。
    // 卡面措辞（业主 2026-11-04 在群里选的口径 B）：「你自己抽到（选中）的协议源石」。**不写「自选」** —— 本仓库里
    // 「自选」已经是「自选编队 / DIY 干员槽」的专用词，写在协议源石卡面上会让玩家以为在说干员。
    desc: '获得时，随机复制一个你自己抽到的协议源石，随后【复制】自身消失；若你还没有其他可复制的协议源石，则【复制】保留，直到你自己抽到下一枚协议源石时复制它。',
    rarity: 'gold',
    effect: { onPick: { copyOwnedHex: true } },
  },
  {
    id: 'hex_pager',
    name: '寻呼高手',
    // 寻呼唤机 → the game's own 寻呼模块 (chess_item_4_01_e_a).
    desc: '获得时立即得到 1 件【寻呼模块】；此后每 2 回合开始时再得到 1 件【寻呼模块】。',
    rarity: 'gold',
    effect: {
      onPick: { item: { id: 'chess_item_4_01_e_a', count: 1 } },
      onRoundStart: { everyRounds: 2, skipFirst: true, item: { id: 'chess_item_4_01_e_a', count: 1 } },
    },
  },
  {
    id: 'hex_adaptivegrowth',
    name: '自适应成长',
    desc: '作战中，己方所有干员攻击力、防御力、生命值上限按敌人协议源石的总阶数提升：每一阶 +8%（1 阶 +8%、2 阶 +16%、3 阶 +24%，逐枚相加）。',
    rarity: 'prismatic',
    effect: { adaptiveGrowth: { pctPerTier: 8 } },
  },
  {
    id: 'hex_drawblade',
    name: '亮剑',
    desc: '作战中，己方所有远程干员视为【突袭】盟约成员；他们的攻击力提升至 150%，防御力与生命值提升至 300%，并获得 20% 吸血。',
    rarity: 'prismatic',
    effect: { drawBlade: { atkPct: 50, defPct: 200, hpPct: 200, lifestealPct: 20, bond: 'raidShip' } },
  },
  {
    id: 'hex_pressurecooker',
    name: '高压锅',
    desc: '作战中，己方所有地面干员每秒对周围敌人造成相当于自身最大生命值 50% 的法术伤害，并附加该伤害 30% 的灼燃损伤。',
    rarity: 'prismatic',
    effect: { pressureCooker: { hpPct: 50, elemPct: 30, radius: 1.25 } },
  },
  {
    id: 'hex_spellarcher',
    name: '神射法师',
    desc: '作战中，己方干员造成法术伤害时，额外造成等额的物理伤害。',
    rarity: 'gold',
    effect: { spellArcher: { pct: 100 } },
  },
  {
    id: 'hex_soulbomb',
    name: '灵魂炸弹',
    desc: '本局累计统计医疗干员造成的治疗量；作战中每 10 秒对全体敌人造成一次该累计数值的法术伤害，并为全体己方干员回复一次该数值的生命。',
    rarity: 'prismatic',
    effect: { onBattleStart: { soulBombArm: true }, soulBomb: { every: 10 } },
  },
  {
    id: 'hex_dread',
    name: '惊惧',
    desc: '作战中，己方地面干员开启技能时，其周围八格内的敌人战栗 3 秒。',
    rarity: 'silver',
    effect: { dread: { seconds: 3, radius: 1 } },
  },
  {
    id: 'hex_infernalconduit',
    name: '炼狱导管',
    desc: '作战中，己方干员的攻击额外附加一层灼烧：每秒造成 100 点法术伤害，持续 5 秒，可无限叠加；同时造成该伤害 30% 的灼燃损伤。',
    rarity: 'prismatic',
    effect: { infernalConduit: { dps: 100, seconds: 5, elemPct: 30 } },
  },
  {
    id: 'hex_artifactkit',
    name: '神器整备',
    // 业主 2026-10-24：「协议神器整备修改成获得1阶协议源石的装备2阶协议源石的装备3阶协议源石的装备」。
    // 「协议源石的装备」= 那一阶源石**自己发**的装备（data/items.json 里 chess_item_9_9x 的「凭证」一族），不是
    // 后勤整备那种商店装备的 GOLDEN（进阶）形态 —— 本卡第一版按后者实现，业主这次点名改成前者；追问里业主选的
    // 是「A 只发凭证装备」＋「时机不变」。三档各自的来源（test/content/hextech.test.js 的测试会反查这张表）：
    //   1阶 silver      【加护】9_93    ← 协议源石【加护】
    //   2阶 gold        【残光】9_92    ← 协议源石【残光】（【锻炉】同档，但它的【百变】9_97 是两件装备的融合
    //                                     产物、自身没有任何效果，所以不进这个池）
    //   3阶 prismatic   【幽魂】9_90 / 【恶魔之契】9_91 / 【万物归虚】9_94 / 【尸山】9_95 / 【心之钢】9_96 随机一件
    desc: '获得时立即得到装备【加护】（1 阶协议源石的装备）；下一回合开始时得到装备【残光】（2 阶协议源石的装备）；3 回合后得到 1 件随机 3 阶协议源石的装备（幽魂 / 恶魔之契 / 万物归虚 / 尸山 / 心之钢）。',
    rarity: 'prismatic',
    effect: {
      onPick: { artifactKit: { ids: ['chess_item_9_93_e_a'] } },
      onRoundStart: {
        artifactStage: {
          rungs: [
            { delta: 1, ids: ['chess_item_9_92_e_a'] },
            {
              delta: 3,
              ids: [
                'chess_item_9_90_e_a', 'chess_item_9_91_e_a', 'chess_item_9_94_e_a', 'chess_item_9_95_e_a', 'chess_item_9_96_e_a',
              ],
            },
          ],
        },
      },
    },
  },
  // ---- 第十七批（业主 2026-10-24）：核心盟约**专属**协议 · 维多利亚 · 锻炉 --------------------------------
  // `requiresBond` is a NEW field on a card record (not an effect key): the draft pool is filtered per player by
  // `server/match/hextech.js hexAvailableTo`, so a card carrying it is only ever OFFERED to a player whose that bond is
  // currently active (拿到之后即使盟约掉了也照常有效 —— 「只在激活对应盟约时才能刷新出」说的是**抽卡**)。
  // Its prep half (server/match/hextech.js applyForgeFusion) fuses an operator's two equipped items into 【百变】.
  {
    id: 'hex_forge',
    name: '锻炉',
    desc: '仅【维多利亚】盟约激活时才会出现。获得时立即获得干员【涤火杰西卡】。你的干员装备第 2 件装备时，两件装备融合为装备【百变】：百变同时拥有这两件装备的全部效果，不会再被融合，仍可被【变形同构体】识别；融合时若其中的装备有进阶形态，会自动进阶（已经融合的百变也会追溯进阶）。',
    rarity: 'gold',
    requiresBond: 'victoriaShip',
    effect: {
      onPick: { chess: { ids: ['chess_char_4_84_a'] } },
      forge: { itemId: 'chess_item_9_97_e_a' },
    },
  },
  // ---- 第十八批（业主 2026-10-26）：其余 7 个核心盟约的专属协议 --------------------------------------------
  // 全部 requiresBond：只在对应核心盟约当前激活时才会被抽到；第 7 回合（format.exclusiveRounds）只抽这一族。
  // 战斗半段在 server/sim/content/hexcards/stone_*.js（各自 gated by params.<key>），备战半段由 applySpec 的
  // deployCap / chess.ids / layerGift / bondPriceDiscount 处理。数值全部在 effect 参数里，调数不用改代码。
  {
    id: 'hex_yan_ember',
    name: '燎原',
    desc: '仅【炎】盟约激活时才会出现。获得时，可部署人数 +2。作战中，己方干员造成伤害时附加相当于攻击力 2% 的灼燃损伤（每名干员每秒至多 1 次）；【炎】达到 200 层时，灼燃爆发伤害翻倍；达到 300 层时，【炎】干员视为【坚守】干员。',
    rarity: 'prismatic',
    requiresBond: 'yanShip',
    effect: {
      onPick: { deployCap: 2 },
      yanEmber: { burnPct: 2, burstLayer: 200, steadLayer: 300, steadRatio: 40, thorn: 850, thornPerLayer: 10, fragile: 40, fragileSec: 5, cd: 0.2 },
    },
  },
  {
    id: 'hex_sargon_oasis',
    name: '绿洲',
    desc: '仅【萨尔贡】盟约激活时才会出现。作战中，【萨尔贡】干员释放技能时获得相当于攻击力 100% 的护盾，其下一次攻击额外造成等同护盾值的法术伤害。【萨尔贡】首次达到 60 层时获得干员【缇缇】，首次达到 325 层时获得装备【黄沙罗盘】。',
    rarity: 'prismatic',
    requiresBond: 'sargonShip',
    effect: {
      sargonOasis: { shieldPct: 100 },
      // 层数里程碑走备战侧 onLayers（applySpec 的 layerGift），所以必须挂在 effect.onLayers 下才会被注册成钩子。
      onLayers: {
        layerGift: {
          runOnPick: true,
          bondId: 'sargonShip',
          rungs: [
            { at: 60, chess: 'chess_char_5_02_a' },
            { at: 325, item: 'chess_item_6_07_e_a' },
          ],
        },
      },
    },
  },
  {
    id: 'hex_kjerag_thaw',
    name: '冰雪消融',
    desc: '仅【谢拉格】盟约激活时才会出现。获得时立即获得干员【耶拉】，所有【谢拉格】干员价格 −1（最低 1）。作战中，【谢拉格】干员攻击带有寒冷/冻结的敌人时解除其寒冷/冻结，获得 1 层谢拉格，这次伤害提升至 130%（寒冷）/260%（冻结），并施加 40% 减速 6 秒。【谢拉格】达到 75 层时，【谢拉格】干员攻击力 +50%、生命值 +50%。',
    rarity: 'prismatic',
    requiresBond: 'kjeragShip',
    effect: {
      onPick: { chess: { ids: ['chess_char_3_20_a'] } },
      // 价格折扣走 onPrice（applySpec 的 bondPriceDiscount），同样必须挂在 effect.onPrice 下。
      onPrice: { bondPriceDiscount: { bondId: 'kjeragShip', delta: -1, min: 1 } },
      kjeragThaw: { layers: 1, coldMul: 130, frozenMul: 260, slowPct: 40, slowSec: 6, buffLayer: 75, atkPct: 50, hpPct: 50 },
    },
  },
  {
    id: 'hex_laterano_sanctuary',
    name: '圣佑',
    desc: '仅【拉特兰】盟约激活时才会出现。作战中，【拉特兰】干员攻击速度 +50、攻击力 +80%；每消耗 1 颗弹药，所有【拉特兰】干员获得相当于自身 5% 最大生命的护盾；消耗子弹时额外消耗 1 发；【拉特兰】干员受到致命伤害时，若仍有弹药，消耗全部弹药免疫本次伤害，并获得 1 层次数盾。本局累计统计【拉特兰】干员消耗的子弹量（跨战斗不清零），每 3 秒对场上随机一名敌人进行一次狙击，造成累计子弹量 ×325 的物理伤害。',
    rarity: 'prismatic',
    requiresBond: 'lateranoShip',
    effect: { lateranoSanctuary: { shieldPct: 5, shieldHits: 1, aspd: 50, atkPct: 80, snipeEvery: 3, snipePerAmmo: 325 } },
  },
  {
    id: 'hex_egir_symbiosis',
    name: '协同进化',
    desc: '仅【阿戈尔】盟约激活时才会出现。【阿戈尔】的吞噬不再造成伤害；吞噬结束后，【阿戈尔】干员的攻击力、最大生命提升至（高了不降低）阿戈尔干员最大值的 80%。',
    rarity: 'prismatic',
    requiresBond: 'egirShip',
    effect: { egirSymbiosis: { statPct: 80 } },
  },
  {
    id: 'hex_siracusa_godfather',
    name: '教父',
    desc: '仅【叙拉古】盟约激活时才会出现。获得时立即获得干员【安洁莉娜】。作战中，己方干员造成伤害时使敌人 +10% 易伤，最高 +200%。',
    rarity: 'prismatic',
    requiresBond: 'siracusaShip',
    effect: {
      onPick: { chess: { ids: ['chess_char_5_20_a'] } },
      siracusaGodfather: { vulnPct: 10, maxPct: 200 },
    },
  },
  {
    id: 'hex_kazimierz_knight',
    name: '骑士',
    desc: '仅【卡西米尔】盟约激活时才会出现。获得时立即获得装备【骑士徽章】：装备者成为【卡西米尔】的「骑士」，己方【卡西米尔】干员受到的伤害转移给装备者；己方【卡西米尔】干员造成的真实伤害 ×2；装备者受到致命伤害时 +5 层【不屈】，并锁血 5 秒。',
    rarity: 'prismatic',
    requiresBond: 'kazimierzShip',
    effect: {
      onPick: { item: { id: 'chess_item_9_98_e_a', count: 1 } },
      kazimierzKnight: { transferPct: 100, trueMul: 2, indomLayers: 5, lockSec: 5 },
    },
  },
  // ---- 第二十批（业主 2026-10-31）：维多利亚【衰朽的骄矜】与炎【炎百兽】，两张 2 阶（gold）专属协议 --------
  // 设计稿：04-文档/协议源石-专属协议-衰朽的骄矜与炎百兽-设计稿-20261031.md。战斗半段在
  // server/sim/content/hexcards/stone_victoria_decay.js / stone_yan_beasts.js（各自 gated by params.<key>）；
  // 数值全部在 effect 参数里，调数不用改代码。
  {
    id: 'hex_victoria_decay',
    name: '衰朽的骄矜',
    desc: '仅【维多利亚】盟约激活时才会出现。<在场3名不同【维多利亚】干员>携带装备的【维多利亚】干员攻击时，无视目标的防御力与法术抗性；【维多利亚】干员每秒流失 0.5% 最大生命值。<在场5名不同【维多利亚】干员>生命值高于 80% 时，生命值 +50、防御力 +50、攻击力 +100（随层数增长）；每秒额外流失 0.5% 最大生命值，装备维式重锤时为 0%。<在场7名不同【维多利亚】干员>每秒额外流失 1% 最大生命值。【维多利亚】干员生命值首次降至 0 时不会撤退，锁血进入「衰朽」，持续 8 秒：阻挡数归零，攻击力 +100%，攻击速度 +7（随层数增长）；8 秒后若在衰朽期间累计击杀 3 名敌人，则回复 50% 生命值并脱离衰朽，否则强制撤退。',
    rarity: 'gold',
    requiresBond: 'victoriaShip',
    effect: {
      victoriaDecay: {
        equipCount: 3,
        drainPct: 0.5,
        buffCount: 5,
        buffHpPct: 80,
        hpFlat: 50, hpPerLayer: 10,
        defFlat: 50, defPerLayer: 3,
        atkFlat: 100, atkPerLayer: 5,
        aspd: 7, aspdPerLayer: 0.5,
        extraDrainPct: 0.5,
        hammerKeys: ['chess_item_1_01_e', 'chess_item_2_03_e', 'chess_item_3_09_e', 'chess_item_3_10_e', 'chess_item_4_09_e'],
        highCount: 7,
        highDrainPct: 1,
        decaySec: 8,
        decayKills: 3,
        decayAtkPct: 100,
        decayAspd: 7, decayAspdPerLayer: 0.5,
        decayHealPct: 50,
      },
    },
  },
  {
    id: 'hex_yan_beasts',
    name: '炎百兽',
    desc: '仅【炎】盟约激活时才会出现。【炎】干员技力消耗 +5%，装备天师古鼎的【炎】干员不受影响。战斗开始时为每名【炎】干员召唤一只与其生命共享的“炎佑”（干员掉血、回血时炎佑同数值跟随），该炎佑的攻击力、生命值为对应干员的 80%（随层数增长），防御力与法术抗性与其对应干员相同。<在场5名不同【炎】干员>技力消耗额外 +5%；【炎】干员每秒回复 20 点生命（随层数增长）。<在场7名不同【炎】干员>技力消耗额外 +5%；【炎】佑的“祛恶之焰”改为锁定 2 个目标持续施法，最多持续 20 秒，每秒对目标周围半径 1 范围内的所有敌方单位造成攻击力 60%（随层数增长）的法术伤害。',
    rarity: 'gold',
    requiresBond: 'yanShip',
    effect: {
      yanBeasts: {
        spCostPct: 5,
        spCostTierPct: 5,
        censerKey: 'chess_item_6_03_e',
        summonPct: 80, summonPerLayerPct: 0.4,
        // 业主 2026-11-01：炎佑与干员「生命共享」双向 —— 掉血与回血都按同数值镜像（shareHealPct 是回血那半的比例，
        // 100 = 同数值）；防御力/法抗 100% 继承对应干员（inheritDefPct / inheritResPct）。
        shareHealPct: 100, inheritDefPct: 100, inheritResPct: 100,
        regenCount: 5, regen: 20, regenPerLayer: 0.5,
        flameCount: 7, flameTargets: 2, flameScale: 60, flameScalePerLayer: 0.2,
      },
    },
  },
  // 第二十一批（业主 2026-10-31，2026-11-01 改口径）：谢拉格 ·【困毙之雪】（2 阶专属协议）。
  // 设计稿：04-文档/协议源石-专属协议-困毙之雪-设计稿-20261031.md（§8 = 2026-11-01 改版）；战斗半段在
  // server/sim/content/hexcards/stone_kjerag_frostdeath.js（gated by params.kjeragFrostDeath）。
  //
  // 业主 2026-11-01 改版原文（逐字）：「修改困毙之雪寒霜上限变到10层，3人口效果改为敌人被冻结时给所有谢拉格干员
  // 一层寒霜，冰封干员周围8格敌人每秒受到真伤，若敌人被该真伤杀死则使谢拉格层数+1，六人口就改为谢拉格干员死亡
  // 移出4层寒霜，真伤持续时间改为5s，被该真伤杀死的怪给谢拉格层数+2」
  {
    id: 'hex_kjerag_frostdeath',
    name: '困毙之雪',
    desc: '仅【谢拉格】盟约激活时才会出现。每层霜寒使防御力 +5%、攻击速度 −5；所有【谢拉格】干员每 5 秒获得 1 层霜寒。霜寒达到 10 层时消耗全部霜寒进入「冰封」5 秒：无法攻击、无法使用技能、无法被治疗，但阻挡数 +1 且免疫所有伤害。<在场3名不同【谢拉格】干员>敌人被冻结时，所有【谢拉格】干员获得 1 层霜寒；冰封干员周围八格内的敌人每秒受到 100 点真实伤害（随【谢拉格】层数每层 +40），被该真实伤害杀死的敌人使【谢拉格】层数 +1。<在场6名不同【谢拉格】干员>【谢拉格】干员死亡时，冻结全场敌人 5 秒，并为全体【谢拉格】干员移除 4 层霜寒；若场上所有【谢拉格】干员同时处于冰封状态，则对所有敌人每秒造成 100 点真实伤害（随【谢拉格】层数每层 +50）并施加寒冷，持续 5 秒，被该真实伤害杀死的敌人使【谢拉格】层数 +2。',
    rarity: 'gold',
    requiresBond: 'kjeragShip',
    effect: {
      kjeragFrostDeath: {
        // 基础：霜寒 / 冰封 / 每 5 秒 +1 层（完全无条件，不看在场人数也不看有没有敌人被冻结）
        unlockCount: 3,
        frostMax: 10,
        defPctPerStack: 5,
        aspdPerStack: 5,
        sealSec: 5,
        idleFrostSec: 5,
        // 3 名档：敌人被冻结 ⇒ 全体 +1 层（无参数）；冰封干员周围八格真伤 + 击杀返层
        sealedAuraDmg: 100, sealedAuraDmgPerLayer: 40,
        sealedAuraRadius: 1,              // 周围八格 = 切比雪夫距离 ≤ 1
        sealedAuraKillLayers: 1,
        // 6 名档：死亡（冻结全场 + 移除 4 层霜寒）、全员冰封 5 秒真伤窗口 + 击杀返 2 层
        highCount: 6,
        deathFreezeSec: 5,
        deathRemoveStacks: 4,
        allSealedDmg: 100, allSealedDmgPerLayer: 50,
        allSealedSec: 5,
        allSealedColdSec: 5,
        allSealedKillLayers: 2,
      },
    },
  },
  // 第二十二批（业主 2026-10-31）：卡西米尔 ·【骑士金神】（2 阶专属协议）。
  // 设计稿：04-文档/协议源石-专属协议-骑士金神-设计稿-20261031.md；战斗半段在
  // server/sim/content/hexcards/stone_kazimierz_knightgold.js，金币伤害的备战半段在 applySpec 的 goldDamage。
  {
    id: 'hex_kazimierz_knightgold',
    name: '骑士金神',
    desc: '仅【卡西米尔】盟约激活时才会出现。【卡西米尔】干员击杀 4 个敌人时获得 1 金（每场战斗最多 1 金，卡西米尔每 50 层 +1，最多 +到 9）。<在场5名不同【卡西米尔】干员>战斗开始时敌人增加（随【卡西米尔】层数累计：少于 50 层额外 1 只无胄盟清扫小队，50–100 层再 +1 只，100–200 层再 +1 只烛骑士薇薇安娜，200–300 层再 +1 只腐败骑士，300–400 层再 +1 只凋零骑士）；等阶最高的【卡西米尔】干员攻击力 +30（每层 +1），攻击范围扩大 1 格。<在场7名不同【卡西米尔】干员>本回合每消耗 3 金，所有干员伤害提升 20%（可叠加，只在本回合有效）。',
    rarity: 'gold',
    requiresBond: 'kazimierzShip',
    effect: {
      kazimierzKnightGold: {
        killStep: 4,
        goldBase: 1, goldPerLayer: 50, goldCap: 9,
        highCount: 5,
        atkFlat: 30, atkPerLayer: 1,
        rangeExtend: 1,
        enemyTiers: [
          { min: 0, key: 'enemy_1183_mlasrt', count: 1 },
          { min: 50, key: 'enemy_1183_mlasrt', count: 1 },
          { min: 100, key: 'enemy_1184_cadkgt_3', count: 1 },
          { min: 200, key: 'enemy_1513_dekght', count: 1 },
          { min: 300, key: 'enemy_1513_dekght_2', count: 1 },
        ],
        sevenCount: 7,
      },
      onSpend: { goldDamage: { per: 3, pct: 20 } },
      onRoundStart: { goldDamageReset: true },
    },
  },
  // 第二十三批（业主 2026-10-31）：普通协议源石 ·【突破极限】(3 阶) 与【特限恢复】(2 阶)。
  // 设计稿：04-文档/协议源石-突破极限与特限恢复-设计稿-20261031.md。都不限盟约、只对拥有者生效。
  {
    id: 'hex_break_limit',
    name: '突破极限',
    desc: '获得时，你的盟约叠层上限从 999 提升到 9999（备战期加层、战斗内加层、回合结算与界面显示一起提升）；你在联防战斗中也能获得盟约层数。',
    rarity: 'prismatic',
    // 业主 2026-11-01「联防也能叠层」：只有拥有这张卡的玩家在 unite 战场里 layerGainsEnabled = true
    // （server/match/match/unitePhase.js 按玩家写；没这张卡的玩家照旧不加层）。
    effect: { bondCap: { cap: 9999, uniteLayers: true } },
  },
  {
    id: 'hex_mode_modules',
    name: '特限恢复',
    desc: '获得时，你的干员解锁 3 级模组（有模组的干员；普通形态也算）；特限模组（ISW / SO / RA）的专属效果在卫戍协议中生效。有特限模组（ISW / SO / RA）的干员购买价格 −2（最低 1）。',
    rarity: 'gold',
    effect: {
      modeModules: { level: 3, types: ['ISW', 'SO', 'RA'] },
      // 业主 2026-11-01：有特限模组的干员购买价 −2、最低 1。读取点走 onPrice（applySpec 的 specialLimitDiscount），
      // 判据与 modeModules 同一个 types 名单（ISW / SO / RA）。
      onPrice: { specialLimitDiscount: { delta: -2, min: 1, types: ['ISW', 'SO', 'RA'] } },
    },
  },
  // 第二十四批（业主 2026-10-31）：3 阶普通卡【死亡之舞】。
  // 设计稿：04-文档/协议源石-死亡之舞与四张卡调整-设计稿-20261031.md。
  {
    id: 'hex_deathdance',
    name: '死亡之舞',
    desc: '作战中，己方干员受到的伤害改为在 3 秒内均匀扣除（每 0.5 秒一跳，可致死；护盾仍先抵挡）；己方干员周围八格内有敌人死亡时，该干员回复 5% 最大生命。',
    rarity: 'prismatic',
    effect: { deathDance: { delaySec: 3, tickSec: 0.5, healPct: 5 } },
  },
];

/**
 * The 24 enemy hexes. Two shapes (docs/META.md 协议源石):
 *
 *  * **`mods`** — the wave vocabulary (server/match/waves.js roundMods): hpMul / atkMul / defMul / resMul / speedMul /
 *    supplyHpMul, plus `countAdd` (the spawn fold adds that many enemies per normal group). Folded into a battle's spawn
 *    list where the wave is built, so it needs no flag.
 *  * **`verb`** — a script (`server/sim/content/hextech.js installEnemyVerbs`), with its tuning in `params`. The ids
 *    travel on `flags.enemyHexIds` (server/match/match/combat.js newBattle). Before this batch every enemy card was a
 *    multiplier, which is why the enemy side read as "a bit more HP / ATK / speed" no matter the draw.
 *
 * The leader's shared HP pool is never scaled by hpMul (waves.js:339), so the pools the Final Assault and the Hidden
 * Core fight over come from the official table only. `payout` is what the players are paid at settlement (过路费).
 *
 * Two verb cards carry an owner's gate beyond their `params` (both read the unit, not the record): 隐匿 (§29.29) never
 * opens on a 器物 / 次数怪, and 回响 (§29.33) never splits one — 木制瑞印 and its 13 siblings are hit-count objects, so a
 * copy is neither a body nor an enemy the stage scheduled (`isHitCount`, server/sim/content/enemies/helpers.js).
 */
// 铁壁 (owner's rebalance of 2026-10-14, §29.39): the reflect is a share of the ENEMY'S OWN ATK (20 %), not of the
// damage it just took — the card no longer scales with the player's own damage output, and a high-DEF operator is no
// longer punished into the 5 % mitigation floor (§29.15).
export const ENEMY_HEXES = [
  {
    id: 'ehex_corrode',
    name: '腐蚀甲壳',
    desc: '敌人最大生命值 +8%。',
    rarity: 'silver',
    mods: { hpMul: 1.08 },
  },
  {
    id: 'ehex_fang',
    name: '尖牙',
    desc: '敌人攻击力 +8%。',
    rarity: 'silver',
    mods: { atkMul: 1.08 },
  },
  {
    id: 'ehex_swift',
    name: '疾行',
    desc: '敌人移动速度 +8%。',
    rarity: 'silver',
    mods: { speedMul: 1.08 },
  },
  {
    id: 'ehex_hard',
    name: '硬化外壳',
    desc: '敌人防御力 +15%。',
    rarity: 'silver',
    mods: { defMul: 1.15 },
  },
  {
    id: 'ehex_ward',
    name: '源石抗性',
    desc: '敌人法术抗性 +15%。',
    rarity: 'silver',
    mods: { resMul: 1.15 },
  },
  {
    id: 'ehex_rations',
    name: '补给充盈',
    desc: '本回合的器物需要更多次击打才能击破。',
    rarity: 'silver',
    mods: { supplyHpMul: 1.10 },
  },
  {
    id: 'ehex_blood',
    name: '血怒',
    desc: '敌人最大生命值 +15%。',
    rarity: 'gold',
    mods: { hpMul: 1.15 },
  },
  {
    id: 'ehex_fury',
    name: '狂攻',
    desc: '敌人攻击力 +15%。',
    rarity: 'gold',
    mods: { atkMul: 1.15 },
  },
  {
    id: 'ehex_siege',
    name: '攻城训练',
    desc: '敌人最大生命值 +10%、防御力 +20%。',
    rarity: 'gold',
    mods: { hpMul: 1.10, defMul: 1.20 },
  },
  {
    id: 'ehex_hunt',
    name: '猎杀本能',
    desc: '敌人攻击力 +10%、移动速度 +10%。',
    rarity: 'gold',
    mods: { atkMul: 1.10, speedMul: 1.10 },
  },
  {
    id: 'ehex_abyss',
    name: '深渊灌注',
    desc: '敌人最大生命值 +25%、攻击力 +15%。',
    rarity: 'prismatic',
    mods: { hpMul: 1.25, atkMul: 1.15 },
  },
  {
    id: 'ehex_colossus',
    name: '巨兽之魂',
    desc: '敌人最大生命值 +35%、移动速度 +10%，器物需要更多次击打。',
    rarity: 'prismatic',
    mods: { hpMul: 1.35, speedMul: 1.10, supplyHpMul: 1.20 },
  },
  // ---- second batch (0.3.0 playtest #2): the first enemy verbs beyond plain multipliers ------------------
  {
    id: 'ehex_swarm',
    name: '虫群',
    desc: '敌人数量增加，但最大生命值 −8%。',
    rarity: 'gold',
    mods: { countAdd: 1, hpMul: 0.92 },
  },
  {
    id: 'ehex_toll',
    name: '过路费',
    // 业主 2026-10-20：「敌方协议'过路费'加钱不生效，然后给加钱加上限5，生命提升改成30%」。
    // 钱那一半原来是**死代码**：`payout` 写得出来、`enemyHexPayout` 读得出来，但没有任何生产路径调用它，
    // 所以这张卡实际只给了敌人 +20% 生命。现在 settle.js / bossRounds.js 会真的付钱（每漏 1 个 1 资金，
    // 每场战斗上限 5）。生命那一半 20% → 30%。
    desc: '敌人最大生命值 +30%；你每漏掉 1 个敌人，下回合开始时得到 1 资金（每场战斗最多 5）。',
    rarity: 'prismatic',
    mods: { hpMul: 1.30 },
    payout: { perLeak: 1, cap: 5 },
  },
  // ---- third batch (0.3.0 playtest #4): the first enemy VERBS (docs/META.md 协议源石) -------------------------
  // `verb` names a script in server/sim/content/hextech.js `installEnemyVerbs`; the ids ride into every battle on
  // `flags.enemyHexIds` (server/match/match/combat.js newBattle). `params` tunes the script. None of them carries
  // `hpMul`, so the cumulative-HP bound of test/content/hextech.test.js is untouched.
  {
    id: 'ehex_deathrattle',
    name: '亡语',
    // 业主 2026-10-26：「敌方协议亡语，120%的数值降低到50%」。sim 侧 content/hextech.js 的 deathrattle() 缺省值同步改
    // （与铁壁 ratio 改 10% 那次同一个做法：代码缺省值要跟卡面一致，手写 ref 也不会跑偏）。
    desc: '敌人被击倒时，对周围四格内的我方干员造成其攻击力 50% 的法术伤害。',
    rarity: 'silver',
    verb: 'deathrattle',
    params: { ratio: 0.5, shape: 'plus', radius: 1 },
  },
  {
    id: 'ehex_armorbreak',
    name: '破甲弹',
    desc: '敌人的物理攻击命中我方干员时，使该干员防御力 −25，本场战斗内叠加，最多 8 层。',
    rarity: 'silver',
    verb: 'armorbreak',
    params: { flat: 25, max: 8 },
  },
  {
    id: 'ehex_venom',
    name: '淬毒',
    desc: '敌人的攻击额外附带其攻击力 8% 的侵蚀元素损伤。',
    rarity: 'silver',
    verb: 'venom',
    params: { ratio: 0.08, element: 'erosion' },
  },
  {
    id: 'ehex_ironwall',
    name: '铁壁',
    // 业主 2026-10-16：反弹比例 20% → **10%**（sim 侧 content/hextech.js 的 ironwall() 缺省值同步改）。
    desc: '敌人受到物理伤害时，向攻击者反弹其攻击力 10% 的伤害。',
    rarity: 'silver',
    verb: 'ironwall',
    params: { ratio: 0.1 },
  },
  {
    id: 'ehex_corrodefield',
    name: '腐蚀领域',
    desc: '每 4 秒在我方一名干员脚下生成腐蚀区域，2 秒后爆炸，对范围内我方干员造成 80+25x 点真实伤害（x 为当前回合数）。',
    rarity: 'gold',
    verb: 'corrode',
    params: { period: 4, fuse: 2, radius: 1.5, damage: 80, damagePerRound: 25 },
  },
  {
    id: 'ehex_bloodthirst',
    name: '嗜血',
    desc: '敌人造成伤害时，回复该次伤害量 40% 的生命值。',
    rarity: 'gold',
    verb: 'bloodthirst',
    params: { ratio: 0.4 },
  },
  {
    id: 'ehex_frenzy',
    name: '狂化',
    desc: '敌人生命值低于 50% 时，攻击速度 +70。',
    rarity: 'gold',
    verb: 'frenzy',
    params: { thresholdPct: 50, aspd: 70 },
  },
  {
    id: 'ehex_stealth',
    name: '隐匿',
    desc: '仅地面非首领敌人开场处于隐匿状态；被阻挡时解除，脱离阻挡 3 秒后恢复。',
    rarity: 'gold',
    verb: 'stealth',
    params: { restore: 3 },
  },
  {
    id: 'ehex_echo',
    name: '回响',
    // 业主 2026-10-16：分裂体的**攻击力减半**（sim 侧 content/hextech.js 的 echo() 里对 k.s.atk 与 k.base.atk 各乘 0.5）。
    desc: '敌人被击倒时，有 10%+10x% 的概率分裂成 2 个生命值为其 50%、攻击力减半的同种敌人，并继续沿原路线前进（x 为当前回合数；器物不受影响）。',
    rarity: 'prismatic',
    verb: 'echo',
    params: { count: 2, hpRatio: 0.5, atkRatio: 0.5, chance: 0.1, chancePerRound: 0.1 },
  },
  {
    id: 'ehex_banner',
    name: '军旗',
    desc: '每有 1 名敌人被击倒，其余敌人的攻击力 +2%（本场战斗内叠加，最多 +40%）。',
    rarity: 'prismatic',
    verb: 'banner',
    params: { atkPct: 2, max: 40 },
  },
  // ---- ninth batch (the owner's list of 2026-10-15): 14 enemy cards ----
  {
    id: 'ehex_records',
    name: '记录部抑制',
    desc: '每 4 回合，修整期部署干员时减少 1 点策略生命。',
    rarity: 'prismatic',
    verb: 'records',
    params: {"everyRounds":4,"lp":1},
  },
  {
    id: 'ehex_leine',
    name: '莱茵护甲',
    // 业主 2026-11-02「把莱茵护甲的次数盾改成 1 次」：hits 3 → 1（仍是「整段伤害被挡掉一次」的那层盾，不是血量）。
    desc: '敌人获得一层次数盾（可抵挡 1 次攻击）。',
    rarity: 'silver',
    verb: 'hitShield',
    params: { hits: 1 },
  },
  {
    id: 'ehex_unstoppable',
    name: '势不可挡',
    desc: '敌人所需的阻挡数 +1，但移动速度降低 50%。',
    rarity: 'prismatic',
    verb: 'blockDemand',
    params: {"add":1},
    mods: {"speedMul":0.5},
  },
  {
    id: 'ehex_scavenge',
    name: '食尸',
    desc: '敌人死亡时，治疗附近敌人其最大生命值 5% 的生命。',
    rarity: 'gold',
    verb: 'cannibalize',
    params: {"pct":5,"radius":1},
  },
  {
    id: 'ehex_hush',
    name: '静默',
    desc: '每过 25 秒，我方随机 1 名干员受到 1000 点凋亡损伤。',
    rarity: 'prismatic',
    verb: 'silence',
    params: {"period":25,"damage":1000},
  },
  {
    id: 'ehex_gravewound',
    name: '重伤',
    desc: '敌人的攻击使我方干员受到的受治疗量降低 20%，持续 4 秒。',
    rarity: 'gold',
    verb: 'healCut',
    params: {"pct":20,"seconds":4},
  },
  {
    id: 'ehex_elite',
    name: '精英化',
    desc: '敌人数量减少 10%，但攻击力、防御力和生命力上升 30%。',
    rarity: 'silver',
    mods: {"atkMul":1.3,"defMul":1.3,"hpMul":1.3,"countSub":1},
  },
  {
    id: 'ehex_adaptive',
    name: '自适应',
    desc: '敌人每次受到攻击提高 2% 防御力，最高 30%。',
    rarity: 'silver',
    verb: 'adaptive',
    params: {"perHit":2,"max":30},
  },
  {
    id: 'ehex_transmute',
    name: '物转法',
    desc: '物理敌人攻击力降低 30%，但是造成法术伤害。',
    rarity: 'gold',
    verb: 'transmute',
    mods: {"atkMul":0.7},
  },
  {
    id: 'ehex_brittle',
    name: '易碎铠甲',
    desc: '出场敌人防御力提高 50%，移动速度降低 20%，每次受到攻击降低 5% 防御力（至多降低至原值）。',
    rarity: 'silver',
    verb: 'brittleArmor',
    params: {"defPct":50,"speedPct":20,"shavePct":5},
  },
  {
    id: 'ehex_restless',
    name: '无头苍蝇',
    desc: '敌人移动速度增加 50%，但是每过 10 秒受到一次 1 秒恐惧（boss 和隐匿敌人除外）。',
    rarity: 'silver',
    verb: 'restless',
    params: {"period":10,"seconds":1},
    mods: {"speedMul":1.5},
  },
  {
    id: 'ehex_drowse',
    name: 'zzz',
    desc: '每过 10 秒，我方随机 1 名干员陷入沉睡 2 秒。',
    rarity: 'gold',
    verb: 'drowse',
    params: {"period":10,"seconds":2},
  },
  {
    id: 'ehex_originium',
    name: '源石附身',
    desc: '敌人获得活性原石效果。',
    rarity: 'silver',
    verb: 'originium',
    params: {"duration":200,"atkPct":50,"aspd":40,"dps":40},
  },
  // ---- fourteenth batch, enemy side (业主 2026-10-19): five verb cards ----------------
  // Note: every one is a VERB (a script in server/sim/content/hextech.js installEnemyVerbs), not a `mods`
  // multiplier — the numbers live in `params` so tuning is a roster edit.
  {
    id: 'ehex_buffvoid',
    name: '增益无效',
    desc: '每 20 秒，我方干员的属性增益失效 3 秒。',
    rarity: 'prismatic',
    verb: 'buffVoid',
    params: { period: 20, seconds: 3 },
  },
  {
    id: 'ehex_meteor',
    name: '流星',
    desc: '敌人获得 30% 物理闪避。',
    rarity: 'prismatic',
    verb: 'physDodge',
    params: { chance: 0.3 },
  },
  {
    id: 'ehex_thief',
    name: '窃贼',
    desc: '我方干员被击倒时，下回合的资金收入减少 2%（每场战斗内叠加，最多 30%）。',
    rarity: 'gold',
    verb: 'thief',
    params: { perDeathPct: 2, capPct: 30 },
  },
  {
    id: 'ehex_wanted',
    name: '通缉令',
    // 业主 2026-10-22（第三次修正）：「前三回合只出1块，前5回合出1块2块，前7回合出1块2块3块，其他回合1-5块」。
    // `coinTiers` 就是这条阶梯：round ≤ 3 → 最高 1 块、≤ 5 → 2 块、≤ 7 → 3 块，之后回到 maxCoin(5)。
    // 分档按**这场战斗的回合**算（不是抽卡那一回合）—— R1 抽到的卡，到第 8 回合才有资格放 4/5 块的大怪。
    // （0.19.9 及以前是单档 earlyRounds=5 / earlyMaxCoin=3，只压住 4、5 块；代码仍认那种旧写法。）
    desc: '每场战斗额外加入 1 名随机「惊变」敌人（价值 1~5 资金；前 3 回合只有 1 资金，第 4~5 回合 1~2，第 6~7 回合 1~3，第 8 回合起 1~5）。',
    rarity: 'gold',
    verb: 'wanted',
    params: { minCoin: 1, maxCoin: 5, coinTiers: [{ round: 3, maxCoin: 1 }, { round: 5, maxCoin: 2 }, { round: 7, maxCoin: 3 }] },
  },
  {
    id: 'ehex_jekyll',
    name: '通厕大队',
    // 业主 2026-10-22（削弱）：「削弱敌方协议‘通厕大队’数值改成（1+5x）％」—— basePct 2 → 1、perRoundPct 6 → 5。
    // （2026-10-19 的原口径是 2 + 6x。）`desc` 是 i18n 的 msgid，改它必须同步改 public/i18n/en.json 的同一条键。
    desc: '战斗额外加入 3 个杰斯顿，其属性为原来的（1 + 5x）%（x 为当前回合数）。',
    rarity: 'prismatic',
    verb: 'jekyllSquad',
    params: { count: 3, enemyKey: 'enemy_1516_jakill', basePct: 1, perRoundPct: 5 },
  },];

/**
 * The one piece of that third-party pack the project still unpacks: the two draft sound cues (tools/hextech-import.mjs,
 * `hextech/audio`). Its rune icons (`hextech/relic`), rarity frames (`hextech/frame`) and button sprites (`hextech/ui`)
 * were removed on 2026-10-12 — the card face is the owner's own 阶位 art, so they were at most an invisible fallback.
 * `key` is the WAV basename inside HextechRunes.pck `audio/`.
 */
export const UI_AUDIO = [
  { name: 'reroll', key: 'hextechReroll' },
  { name: 'selectGold', key: 'hextechSelectGold' },
];
