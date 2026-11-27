# BALANCE.md — difficulty model and measurement (official numbers, no custom tuning)

Owner: match / balance. Tools: `tools/balance.mjs` (competent-board model — now a **measuring** tool only),
`tools/matchrun.mjs` (bot matches). Tests: `test/match/balance.test.js`, `test/match/waves-official.test.js`,
`test/match/waves.test.js`, `test/sim/pathing.test.js`.

**Every enemy number is the official one; the custom balance layer was removed** (user request: rules, numbers, enemy
kinds / counts and routes must follow the official game; research 08 §6–§7, DESIGN §14 corrections):

* waves = the client's `RandomEnemyGenerater` (research 08 §2): a 15-slot type schedule per match (3 types × 3 slots +
  6 SPECIAL, shuffled), one weighted special entry per round, each placeholder ACTION replaced by
  `clamp(roundHalfEven(n·P(t)/P(new)), 1, 5)` units over the same window, the other movement class not spawned — no
  `k` copies, no kept fly placeholders; verified against all 429 official entry × round compositions and the official
  count distribution (同盟 险境 R3 ≤ 10 enemies, R13 ≈ 37 — the old generator averaged 28 / 81);
* stats = the PRTS per-round `enemyScale` table only (`data/config.json`, 终极 ×1.15 speed from R3);
* leader pool = `bloodPoint[difficulty]` × the players alive when the fight starts — one pool for every boss field; solo
  × 1 (the owner's decision of 2026-10-06, adopting PR #209: it replaces the fixed pool of DESIGN §20.10, co-op
  bloodPoint whatever the count and solo × 0.25 [ASSUMED] — config `bossHpScale.perPlayer: false`, `solo: 0.25` restores
  it; DESIGN §25.13.4). The bots' solo matches got 4× the leader HP: in the golden corpus 4 of the 6 solo matches that
  reached and won the Final Assault now lose it (team LP 0 with 93k–176k of the pool left);
* leader parts and drones (DESIGN §20.10): a 剑 / 锤 / 碎铳之簧 passes every damage it takes to its leader 1:1 (PRTS "等量的
  无来源生命流失"; until 2026-10-01 half, and a 剑 / 锤 only while grounded — the dive hits [ASSUMED], the handbook says
  "被击落时"); a 胄 drone that dies (whoever kills it, DESIGN §20.13) costs 2 % of the leader's shown max HP = the pool (unchanged from v2.5; which "最大生命值" the
  official client reads is [ASSUMED] — the review round tried the unit's data 600 000, which made drones 19–78 % of a solo
  标准 fight, and went back, `bosses.js DRONE_LINK_BASE`);
* same-named effects on an enemy: one instance, the strongest — 奥术 (the two players of a pair field compete for it;
  until 2026-10-01 one per player, multiplied: ×30 arts damage taken on a leader at ~250 layers each), 灵知 坚冰,
  莱恩哈特 / 缄默德克萨斯 RES cuts (until 2026-10-01 one per copy of the operator);
* 坚守 thorns: 无来源 but credited to the member hit (until 2026-10-01 nobody's: up to 19 % of a co-op leader pool and
  88 % of a solo one missing from the per-player boss damage; kill times unchanged);
* bond layers stop at 999 per bond (`BOND_LAYER_CAP`, official: the client's `MAX_GARRISON_STACK`, §7 / research 11; until
  2026-10-01 no cap, so per-layer bonuses kept growing past anything the official game reaches);
* player-side "+X%" ATK / DEF / max HP of bonds, strategies, equipment, 机变 cards and per-layer 特质 = 直接乘算, summed
  with each other and with skills (PRTS 盟约记录 / 游戏数据基础; DESIGN §20.10) — until 2026-10-01 each compounded, which
  made every measurement below the 2026-10-01 note (§3) too strong for the player side (most in late rounds and leader fights);
* bounties: no extra ×0.7 in solo (the 70 % base is already in `enemyScale`), spawned with the template's first normal
  action (research 08 §5);
* routes = the official 4-direction flow field with crates at cost 1000 (research 08 §3), act1 m02 without crates.

**Removed:** every `enemyHpMul` / `enemyAtkMul` / `enemySpeedMul` / `bossHpMul` of `data/tuning.json` (it now holds only
the `titles.comment_3` rule) and the `flyPlaceholders` knob. `gamedata.js` ignores those keys if an old file carries them.

**Measured with the official numbers** (`node tools/balance.mjs --mode all --difficulty ALL --tuning off`, 2026-09-28):
average capped leaks per board and round R1–R13 (solo 标准 R1–R8) of the competent board of §1.1 —

| mode | old generator, research numbers | old generator, tuned (shipped before) | **official (now)** | LP/rd after 联防 |
|---|---|---|---|---|
| 独立 标准 | 1.3 | 0.6 | **0.17** | (= leaks) |
| 独立 险境 | 1.4 | 0.9 | **0.19** | (= leaks) |
| 独立 绝境 | 1.8 | 1.8 | **0.22** | (= leaks) |
| 独立 终极 | 4.1 | 3.1 | **0.65** | (= leaks) |
| 同盟 标准 | 1.4 | 0.5 | **0.31** | 0.13 |
| 同盟 险境 | 2.3 | 1.3 | **0.49** | 0.01 |
| 同盟 绝境 | 5.0 | 2.7 | **0.80** | 0.10 |
| 同盟 终极 | 6.3 | 4.3 | **1.96** | 0.93 |

The old generator spawned 2–4× the official enemy count (every template enemy × k, plus the other class's
placeholders); the tuning of the previous pass only compensated for that. With the official counts the difficulty
comes out below the old targets — which is the official game's difficulty as far as this model can tell (the model is a
competent, layer-rich board; see §1.2 for what it does not capture). Nothing is tuned from these numbers.

---

## 1. Method — `tools/balance.mjs`

For every mode (独立 solo / 同盟 multi) × difficulty × round the tool samples whole matches (stage, the 3 factions, bans,
boss, band and lineups all vary with the seed), builds a **competent board for that round**, generates the round's
real wave (`waves.js`: template, the official per-action replacement of the round's pick, enemy scaling, bounties off)
and runs the real
`Battle` with full content (kits, talents, bonds with layers, IN_BATTLE 特质, equipment, bands, summons). Co-op rounds
field **4 boards** against the same wave and then run **联防** exactly like the match (`unite.js`: ≤ 2 perfect helpers,
only the survivors cost their source LP). Boss rounds build the Final Assault fields exactly like `Match.startFinalAssault`
(pairs / `_s` for a lone player, shared pool `GameData.bossPoolHp` = `bloodPoint` × the players alive (solo × 1, §25.13.4), merged team LP of 15 per player, leaks' `lpr`,
−1 LP/s after 150 s) and record the pool damage by 150 s, the kill time and the win rate.

Metrics: **capped leaks** = min(leaks, 10) per board and round (what that board alone would lose; the targets below
use it — raw means are dominated by swarm rounds that cap at 10 anyway), **LP/rd after 联防** (co-op), perfect-round
share, the enemies that leak most, clear time; bosses: share of the pool dealt by 150 s, win rate, kill time.

### 1.1 The competent board of round r

| R | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| shop level | 1 | 1 | 2 | 2 | 3 | 3 | 4 | 4 | 4 | 5 | 5 | 6 | 6 | 6 | 6 |
| units | 2 | 4 | 5 | 7 | 8 | 8 | 8 | 8 | 8 | 8 | 8 | 8 | 8 | 8 | 8 |
| elites (精锐) | 0 | 0 | 0 | 0.5 | 1 | 1.5 | 2 | 3 | 3.5 | 4 | 4.5 | 5 | 6 | 6.5 | 7 |
| equipment | 0 | 0.5 | 1 | 1.5 | 2 | 3 | 3.5 | 4 | 5 | 5.5 | 6 | 7 | 8 | 9 | 9 |
| core bond members | – | – | 3 | 3 | 3 | 3 | 3 | 3 | 4 | 5 | 6 | 6 | 6 | 6 | 6 |
| core bond layers | 0 | 2 | 6 | 12 | 20 | 28 | 38 | 50 | 65 | 80 | 95 | 110 | 130 | 150 | 170 |
| add-on layers (each) | 0 | 1 | 4 | 8 | 12 | 17 | 23 | 30 | 38 | 46 | 55 | 65 | 75 | 90 | 100 |

(fractional values: that many on average.) Sources: income 4, 5, 6 … min(3 + r, 12) and upgrade prices 5 / 8 / 11 /
12 / 13 with −1 per round (research 00-INDEX §3) → L2 at R3, L3 at R5, L4 at R7, L5 at R10, L6 at R12; the board is
full from R5; elites ≈ 0 at R3 → 3 at R8 → 6+ at R13; 1–2 add-on bonds; the layer pace reaches Σ active layers ≈ 330
at R14 — the solo Hidden Core threshold is > 350 (research 02 §2.3), i.e. these are boards of players who *regularly*
reach the Hidden Core. Units are drawn from the match's pool (bans respected) with a tier mix per shop level, around a
core bond with enough members, plus the roles a player reads from the wave preview: 2 blockers, anti-air by the share of
flyers, arts dealers by the armour of the enemies (arts anti-air when the flyers are armoured, e.g. 寒霜 DEF 600), a
medic from R5. Equipment: passive combat items of tier ≤ shop level (golden from R7) on the damage dealers. Layers: the
core curve on the core bond, the add-on curve on every other bond the lineup activates. Placement: the bot's layout
planner with rehearsal of its 5 variants (a player adapts the layout to the previewed wave). Not modeled: bounties, 机变
cards, prep-only effects (their value is folded into the curves). `--profile weak|strong` scales elites, items and
layers ×0.6 / ×1.4.

### 1.2 Reference levels (informative — nothing is tuned against them any more)

The previous pass tuned the waves toward: 标准 ≤ 1 capped leak per board and round, 险境 ≤ 2, 绝境 ≈ 2–3.5, 终极 ≈ 3–5.
They are kept only to read the measurement. What the model does NOT capture (so real matches are harder than the
table): imperfect economy and placement, bans hitting the planned bonds, 机变 / bounty choices (bounties add enemies),
the preview being read by a human in 90 s, and losing LP early (fewer rounds to build layers).

---

## 2. What the numbers were checked against (research first)

| Suspect | Research | Verdict |
|---|---|---|
| Enemy multipliers (`config.modes[m].enemyScale`, `k` exponents) | A3 table (PRTS 下半, user-sourced) — 01-core-rules.md A3 / `_criticAddendum.enemyStatMultipliers` | **match exactly** (every mode, every round incl. ABYSS HP k and ×1.08); kept as the base |
| Wave templates / counts | level data (`maxPlayTime`, spawns, routes) — DATA | match the official levels; kept |
| Faction replacement | was: each template enemy × `k` [ASSUMED] | **replaced by the official per-action rule** (research 08 §2.3, client code) |
| Fly placeholders without a FLY faction | was: kept (寒霜 / 暴鸰 / 妖怪, the #1 leak source) [ASSUMED] | **official: the other movement class is not spawned** (research 08 §2.3 + the PRTS screenshots) |
| Faction mixing | was: every round a ground entry + a FLY entry | **official: one entry per round from a 15-slot type schedule** |
| `MOVE_SCALE` 0.5 | every level's `moveMultiplier` 0.5 (05 §2.2) | kept |
| **Combat time limit unit** | `maxPlayTime` read as game seconds [ASSUMED] | **wrong — real seconds; fixed** (§2.1) |
| Boss pool | bloodPoint DATA = the current game data (activity_table act2autochess bossInfoDict; the local cache equals upstream ArknightsGameData master, checked 2026-10-01). PRTS 盟约记录's leader table is the older 11月18日 revision: it matches 常规 and most of 险境, but differs for 铳 险境 (450 000 vs 400 000) and 胄 / 铳 / 萨米 绝境 (1 600 000 / 870 000 / 1 800 000 vs 1 800 000 / 800 000 / 2 000 000), and has no 终极 column or 卢西恩 row; one pool for every field ("所有人将一起对敌方领袖造成伤害"); "敌方领袖的总生命值不变" = the mirrored copies of a pair field share it (notice 5114) | **co-op = bloodPoint whatever the alive count**; × alive / 4 is a config switch (`aliveScaling`, off: 巴哈姆特 12294 "聯機隊友…變少，最後boss血條也會變少" is one community note without a proportion, awaiting the user's recall); solo ×0.25 kept [ASSUMED]; the solo 标准 ×0.6 removed |
| Leader parts / 胄 drones / same-named debuffs / 坚守 thorns | PRTS 碎铳之簧, “斩胄之剑”, “破胄之锤” "受到伤害时令…受到等量的无来源生命流失"; PRTS 假想敌：胄 "该妖怪死亡时令假想敌：胄受到最大生命值2%的真实伤害" (which max HP: [ASSUMED]); PRTS 作战机制 同名buff默认只表现出一个, 巴哈姆特 12316 "共享型buff會跟對面搶"; 坚守 "伤害来源受到(850+10×L)点法术伤害" | **parts 1:1 (was ½, 剑/锤 only grounded); drone 2 % of the pool (unchanged; the unit-HP reading was tried and reverted); 奥术 / 灵知 坚冰 / 莱恩哈特 & 缄默德克萨斯 RES cut: one instance per target (was one per player / copy); thorns credited to the member (was to nobody)** — 2026-10-01, DESIGN §20.10 |
| Bonus stacking | was: each bond / strategy / item / 机变 / 特质 "+X%" its own ×(1 + x) (research 02 §2.1) | **official 直接乘算: summed with each other and with skill "+X%"** (PRTS 盟约记录 "…属性加成均为直接乘算", 游戏数据基础 D_t = Σtᵢ); 2026-10-01, DESIGN §20.10 |
| Solo bounties ×0.7 | 上半 11/18 note = the global solo base | **removed** (already in enemyScale) |
| Bounty spawn timing | was: the bounty units appended after the host action's own units | **official: inserted among them at floor((i+1)·len/(n+1)), then the list spread over the window** (client `_InsertSpActionToNormal` + `_CalculateActionPredelay`, decoded; `waves.js withBounties`) |
| 联防 spawn timing | was: owner k at +min(0.5·k, 5) s, each owner's units over the whole window [ASSUMED] | **official (decoded `_CalculateActionPredelayConsiderUid`): owner k at +0.5·k s, unit step min(max(W/M, 0.05·W), 5 s), M = largest owner group** — a lone leaker's units now come 5 s apart instead of up to 40 s |
| Leader / leader-part multipliers | was: leaders and their parts never scaled | **official: the round multipliers are the ENEMY effects 攻坚装备 / II / III / 补给线 / 急行军 (`enemy_attribute_mul`; `enemy_exclude` = 炎佑 — plus the TIMES tokens for 补给线 — never a leader) ⇒ parts take HP/ATK/speed, the leader ATK/speed; only the leader's HP (the server pool) is exempt** ("领袖单位于服务器的生命值加成不受上述加成影响"). Co-op 终极 R14: leader ATK ×2.14; solo 标准: ×0.7 |
| 频次 器物 and leader summons (0.2.1, PR #272 by @CXUtk) | was: a 器物's hit count was the data's whatever the difficulty (the spawn's HP multiplier was overwritten); a leader's mid-fight summons (死亡集群's 妖怪, 刺胄之弹, 余音, 不祥幻影) took no round effect | **official data: 攻坚装备 / II / III leave out only 炎佑, 补给线 / 补给线II also the 14 器物 keys** (activity_table aceffect_enemy_2 / 2_2 `enemy_exclude`) ⇒ a 器物 needs data × hp / supplyHp hits (config `supplyHp`: co-op 终极 R5–R15, the HP-only 1.2 steps and the 1.08), rounded [ASSUMED]; the summons take the round's HP (a hit count too) / ATK / speed through the boss field's `flags.enemyScale`, 死亡集群's `summon.hp_ratio` on top. Solo 标准 青铜镜 30 → 23 hits, co-op 终极 R14 30 → 129; 炎佑 is an ally here, never scaled. The 逐火 / 再生 husk counts (talent `Revive[Trigger].prop_max_hp`) stay as they were [open] |
| Ground routes | was: 8-dir A*, m02 crates active | **official 4-dir SPFA + smoothing, crates cost 1000, m02 without crates** (research 08 §3) |
| Income / upgrade curve | R1–R3 VERIFIED, +1/round cap 12 ASSUMED | kept (the model's level curve follows it) |
| Operator stats per tier | chess status T1 E1 L55 … T6 E2 L1, elites E2 + skill 7 (03) — DATA | faithful: power comes from layers, elites and skills, which is why the model carries them |
| Player power in the bots | bots fielded T1-heavy boards with 0–3 elites and 20–70 layers per bond at R13 | bot fixes (§5) |

### 2.1 Combat time limits are real seconds (fidelity fix)

`maxPlayTime` counts **real** seconds of the forced 2× battle. Read as game seconds (the old assumption) the rounds' own
spawn schedules do not fit: R2 spawns its last flyer at 43 s of a 45 s limit, R3 its last enemies at 60–62 s of a 55 s
limit (they could never be killed, or never even spawned). As real seconds (× 2 in game seconds) every limit is ≈ the
last spawn + one flyer crossing of the board (≈ 44 s serpentine at 0.45 tiles/s): R2 43 + 44 ≈ 90, R3 62 + 44 ≈ 110,
R5 38 + 67 ≈ 110 (暴鸰 at 0.3 tiles/s).

| R | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `maxPlayTime` (real s) | 45 | 45 | 55 | 55 | 55 | 70 | 85 | 85 | 95 | 95 | 115 | 115 | 115 |
| last spawn (game s) | 15 | 43 | 62 | 39 | 38 | 42 | 56 | 67 | 75 | 59 | 68 | 60 | 73 |
| slack, old reading | 30 | **2** | **−7** | 16 | 17 | 28 | 29 | 18 | 20 | 36 | 47 | 55 | 42 |
| slack, fixed (× 2) | 75 | 47 | 48 | 71 | 72 | 98 | 114 | 103 | 115 | 131 | 162 | 170 | 157 |

Before the fix 90–100 % of the early "leaks" were enemies still alive (often just spawned) at the limit, not enemies that
reached the objective. `gd.combatTimeLimit(r)` now returns game seconds (`config.combatTimeScale`, default 2); the
player-facing combat countdown is unchanged (= `maxPlayTime` real seconds). Research 00-INDEX §8 #10 should be updated
by its owner.

### 2.2 The fly placeholders (resolved)

The previous pass measured that the kept fly placeholders (寒霜 DEF 600, 暴鸰) were the most frequent leakers and left a
`flyPlaceholders` knob for experiments. The official client settles it: a placeholder whose class differs from the
round's pick is `isValid = false` — not spawned, not sent, not previewed (research 08 §2.3). The knob is gone.

---

## 3. Measurement per round (official numbers)

Capped leaks per board (16 solo samples / 6 co-op matches × 4 boards per round), `--tuning off` (identical: the
tuning file holds only titles), seed 1, rehearsal 5. Leader columns: win rate, share of the pool dealt by 150 s, mean
kill time (8 samples). Re-measured after the review fixes (decoded 联防 timing; leaders take the round ATK / speed
multipliers, their parts all of them): normal rounds unchanged, leader rounds and LP/rd as below.

| mode | R1 | R2 | R3 | R4 | R5 | R6 | R7 | R8 | R9 | R10 | R11 | R12 | R13 | avg | LP/rd |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 独立 标准 | 0.13 | 0.06 | 0.00 | 0.13 | 0.63 | 0.00 | 0.25 | 0.19 | – | – | – | – | – | 0.17 | 0.17 |
| 独立 险境 | 0.00 | 0.00 | 0.00 | 0.31 | 0.00 | 0.00 | 0.63 | 0.19 | 0.06 | 0.00 | 0.00 | 0.63 | 0.63 | 0.19 | 0.19 |
| 独立 绝境 | 0.00 | 0.00 | 0.00 | 0.00 | 0.38 | 0.00 | 0.00 | 0.25 | 0.63 | 0.50 | 0.44 | 0.63 | 0.00 | 0.22 | 0.22 |
| 独立 终极 | 0.13 | 0.00 | 0.19 | 0.25 | 1.00 | 0.88 | 0.44 | 0.81 | 1.50 | 0.94 | 1.13 | 0.06 | 1.19 | 0.65 | 0.65 |
| 同盟 标准 | 0.00 | 0.54 | 0.00 | 0.00 | 1.13 | 0.00 | 1.25 | 0.13 | 0.88 | 0.04 | 0.00 | 0.04 | 0.00 | 0.31 | 0.13 |
| 同盟 险境 | 0.00 | 0.00 | 0.83 | 0.17 | 0.00 | 0.00 | 0.17 | 0.25 | 1.58 | 0.04 | 0.46 | 2.21 | 0.71 | 0.49 | 0.01 |
| 同盟 绝境 | 0.00 | 0.00 | 0.38 | 1.00 | 0.71 | 1.17 | 0.50 | 0.92 | 1.88 | 2.50 | 0.63 | 0.71 | 0.00 | 0.80 | 0.10 |
| 同盟 终极 | 0.00 | 0.04 | 0.21 | 0.92 | 0.83 | 2.79 | 4.00 | 6.00 | 3.83 | 1.29 | 3.71 | 0.83 | 0.96 | 1.96 | 0.93 |

| mode | 最终攻势 (R14; solo 标准 R9) | 隐秘核心 (R15) |
|---|---|---|
| 独立 标准 | pool 64k · win 50 % · 80 % by 150 s · 89.8 s | – |
| 独立 险境 | pool 169k · win 88 % · 97 % · 19.5 s | pool 237k · win 100 % · 100 % · 22.2 s |
| 独立 绝境 | pool 456k · win 63 % · 86 % · 57.0 s | pool 869k · win 50 % · 70 % · 71.1 s |
| 独立 终极 | pool 899k · win 38 % · 79 % · 42.0 s | pool 1.63M · win 25 % · 48 % · 44.9 s |
| 同盟 标准 | pool 224k · win 100 % · 100 % · 18.0 s | – |
| 同盟 险境 | pool 550k · win 100 % · 100 % · 22.0 s | pool 919k · win 100 % · 100 % · 37.8 s |
| 同盟 绝境 | pool 1.68M · win 88 % · 99 % · 32.6 s | pool 3.42M · win 88 % · 94 % · 100.9 s |
| 同盟 终极 | pool 3.70M · win 88 % · 95 % · 41.9 s | pool 6.08M · win 75 % · 87 % · 92.6 s |

**2026-10-01 — 假想敌：胄 audit** (content/bosses.js `kitHelm` / `kitBlade`, PRTS): one 刺胄之弹 below 20 % as well
(能力修正), shells only at operators in range (boss_1 too), any drone death costs 2 %, 剑 / 锤 sorties per PRTS (【瘫痪】
10 s instead of 20 s, 100 % of their damage passed to 胄 also during the dive instead of 50 % while grounded, a fresh copy
after every sortie, so 掷 comes back after its initial 25 / 55 s instead of the 80 s cooldown; 锤 hits 150 % ATK).
Same-seed `--boss-only` before → after: boss_1 unchanged (≤ 0.5 s); boss_8 独立 绝境 44.7 → 45.2 s, 独立 终极 win
2/3 → 3/3, 同盟 绝境 23.3 → 23.7 s, 同盟 终极 72.0 → 64.2 s (n = 3–5 per cell). The leader columns above are from an
earlier commit (a current run differs for every leader) and were not refreshed here.

Reading: the early game is easy everywhere (official R1–R3 bring 3–10 enemies); leaks concentrate on the second-half
specials (深池逐火 TIMES embers, stealth 隐形弩手组长 / 重弩突袭者, 疯狂的逐腐兽, 掠海漂移体) and 终极 R6–R11, where co-op
boards still leak 3–6 and 联防 halves the LP cost. Solo leaders (bloodPoint × 0.25 [ASSUMED] when these tables were
measured; × 1 since the owner's decision of 2026-10-06, §25.13.4) are the hard part of the solo modes.

Reproduce: `node tools/balance.mjs --mode all --difficulty ALL --tuning off [--bots 5] [--json]`.

**2026-10-01 — 直接乘算 stacking and the leader pool (DESIGN §20.10).** The tables above were measured while every bond /
strategy / item "+X%" compounded. With the official summing, leader rounds of the same model (`--boss-only --boss-samples 8
--rehearsal 0`, mean kill time in **game** seconds; 2× = real): 同盟 终极 35.6 → 59.7 (隐秘核心 104.9 → 143.9, win 100 → 88 %),
同盟 绝境 25.1 → 37.0 (38.5 → 80.8), 同盟 险境 14.0 → 17.8, 独立 终极 91.1 → 128.5, 独立 绝境 42.0 → 73.7. Replaying the
same R14 lineups of 4-AI 终极 matches (seeds 1–3, every leader; the fights dumped with the old code and replayed with
both): median kill 175 → 247 real s at the bots' own layers (Σ 36–361 per player), 65 → 109 s at +100 layers per active
bond, 37 → 61 s at +200, 25 → 40 s at +400; 绝境 97 → 106, 25 → 43, 16 → 28, 10.5 → 19.7 s. Bot matches (`matchrun`, 8
seeds) pass fewer rounds: 同盟 险境 14.0 → 13.6, 绝境 12.0 → 11.4, 终极 10.1 → 9.9; 独立 险境 13.5 → 12.6 (wins 6 → 3 of 8),
绝境 12.9 → 12.6, 终极 9.5 → 9.1.

**2026-10-01 (review rounds) — 奥术 and the other same-named debuffs one instance, leader parts 1:1, fixed pool, 坚守
thorns credited.** Replays of the R14 boards of 4-AI co-op matches (seeds 7–9 × boss_1…7 × 终极 / 绝境 = 21 fights per
row, both pair fields on one pool, +L layers on every active bond; real seconds, ∞ = not killed in 200 s), v2.5 →
直接乘算 → now — measured on the boss-HP workstream's boards, **before** the elite-to-board merge (DESIGN §20.11) changed
what the bots build; the integrated build's numbers are in the 2026-10-02 table below:

| mode | +L | Σ active layers / player | median kill | fastest | kills < 10 s | kills < 20 s |
|---|---|---|---|---|---|---|
| 终极 | 0 | 251 (210–404) | ∞ → ∞ → ∞ (8 → 6 → 6 kills) | 90.7 → 126.5 → 126.5 | 0 | 0 |
| 终极 | 100 | 892 (793–1204) | 61.4 → 85.8 → 102.6 | 20.0 → 22.5 → 54.7 | 0 | 0 |
| 终极 | 200 | 1532 (1343–2004) | 30.9 → 43.4 → 56.0 | 9.2 → 9.7 → 20.1 | 1 → 1 → 0 | 9 → 4 → 0 |
| 终极 | 400 | 2813 (2443–3604) | 16.4 → 23.9 → 23.9 | 2.6 → 2.7 → 9.0 | 7 → 4 → 1 | 13 → 10 → 8 |
| 绝境 | 0 | 257 (224–423) | 66.5 → 81.3 → 81.3 | 21.7 → 41.0 → 41.0 | 0 | 0 |
| 绝境 | 100 | 900 (824–1277) | 16.0 → 23.5 → 23.5 | 10.8 → 11.7 → 11.7 | 0 | 13 → 8 → 8 |
| 绝境 | 200 | 1543 (1424–2177) | 11.7 → 14.2 → 14.2 | 7.4 → 7.8 → 8.8 | 5 → 5 → 5 | 19 → 16 → 16 |
| 绝境 | 400 | 2829 (2624–3977) | 8.4 → 9.2 → 9.2 | 2.1 → 2.0 → 2.7 | 16 → 12 → 12 | 21 |

The 奥术 fix moves the fields where both players run 奥术 (终极 seed 7: leader arts damage taken ×40 → ×7.6 at +400, kills
2.7 → 9.0 s; 9.7 → 20.1 s at +200). 胄's drones stay at 2 % of the pool (v2.5; 12–44 % of the pool damage at the bots'
layers, 2–16 % at +200): the second review round's unit-HP reading (12 000 per drone) is reverted — it made a drone 19 %
of a solo 标准 bar (solo 胄 replays, seeds 13 / 21 / 31: drones 10 → 78 % of the pool, kill 144 → 78 s); with the pool
reading the solo fights are back at v2.5 (drones 4–30 %) and only 直接乘算 slows them (标准 none / +100 / +200: kill
times = v2.5 or up to +4 s; 终极 / 绝境 +100: 16 → 25 s, 69 → 101 s, 90 → 135 s). 坚守 thorns now count for the member's
player: on the second reviewer's 28 co-op boards the unattributed share of the leader damage drops from up to 27 % (58 %
with each player's main bond at 999) to 0, a solo 标准 胄 fight's from 88 % to 0; kill times are unchanged. What still kills a 绝境 leader in
3 s at Σ ≈ 3000 layers per player is official per-layer scaling without caps (炎 +0.9 %/layer ATK, 维多利亚 ×(1.25 +
0.008 L), 精准 +1.2 %/layer, 坚守 thorns 850 + 10 L every 0.2 s) — the community reports the same in the official game
(巴哈姆特 12522: 999 谢拉格 + 301 灵巧 + 122 炎 at R14 "boss一秒死"). Since 2026-10-01 a bond stops at 999 layers
(`BOND_LAYER_CAP`, official: the client's `MAX_GARRISON_STACK`, research 11 §1 and §7 below — the game data has no such
constant, and the community never names a count above 999: 巴哈姆特 12534 "每把都能999层", "沒999層的盟約情況下"; v2.5 kept
growing). On the 42 boards of the table above it changes nothing up to
+400 (no bond passes 568); with each player's top bond at 1500 it holds that bond at 999: 终极 median 82.1 → 101 s
(16–17 of 21 killed), fastest 19.9 → 31.4 s; 绝境 median 12.2 → 19.6 s, fastest 6.7 → 8.6 s (uncapped at 2500: 终极
median 54.9 s, fastest 12.0 s; 绝境 8.2 s / 3.4 s). "限傷" (巴哈姆特 12316 "999謝絕對不要亮奧術…大初雪會被限傷
打不出來") is the official boss-hit limit, not an overflow: the client cancels a single leader hit of ≥ 300000 in boss
battles (`MAX_BATTLE_DAMAGE`, research 11 §2, `BOSS_HIT_LIMIT` — §7). An earlier reading of this note (an engine
fixed-point overflow at 2³¹, not modelled) is superseded by that binary evidence. The largest damage instance on a
leader in all the measurements here is 144 000 (a hidden 胄 drone at 终极; from an operator 141 323 at +400 layers;
245 493 with an uncapped 2500-layer bond), below the line, so the limit leaves these numbers unchanged — for these
profiles (up to +400 per bond, a top bond at 999); with two bonds or every bond at 999 it cancels hits and changes the
kill times (the 2026-10-02 table below). Hidden Core (36 fights, boss_8–10, +30 / +100 at R14): hidden 铳 kills 5 → 3 → 5 of 12
(pool dealt by 200 s 82 → 61 → 80 %; the springs' 1:1 transfer is 55–85 % of its damage); hidden 胄 10 → 6 → 9 of 12
(drones median 16–33 % of the pool damage, v2.5 12–32 %; 剑 / 锤 transfer 10–11 → 22–25 %); hidden 管 12 → 11 → 11 of 12.

**2026-10-02 — the integrated build (QA 6b, `cca11e6`: boss HP + elite to the board + official limits + the 胄 audit).**
The R14 boards of real 4-AI co-op matches, seeds 7 / 8 / 9 / 12 × boss_1…7 (28 Final Assaults per row; Hidden Core
boss_8–10, 12 per row), both pair fields on one pool, the same boards replayed on v2.5 → now. Real seconds (the QA tables
are in game seconds: ÷ 2); "cancelled" = hits stopped by 限伤 on the integrated build. Profiles: own = the bots' layers
(Σ ≈ 230 active per player), +L on every active bond (Σ ≈ 1500 / 2650–2960), top-2 = each player's two highest bonds at
999 (Σ ≈ 2050), all = every active bond at 999 (Σ ≈ 6000–7000).

| fight | profile | median kill | fastest | kills < 5 s | cancelled | biggest landed hit |
|---|---|---|---|---|---|---|
| 终极 最终攻势 | own | 206 → 258 | 88 → 114 | 0 → 0 | 0 | 72k → 72k |
| 终极 最终攻势 | +200 | 24.5 → 42.1 | 8.2 → 18.9 | 0 → 0 | 0 | 180k → 72k |
| 终极 最终攻势 | +400 | 11.3 → 16.8 | 3.7 → 9.2 | 2 → 0 | 0 | 402k → 114k |
| 终极 最终攻势 | top-2 | 28.5 → 47.8 | 4.2 → 7.5 | 2 → 0 | 6 | 828k → 274k |
| 终极 最终攻势 | all | 5.0 → 8.3 | 1.2 → 3.4 | 14 → 9 | 18 | 2.38M → 300k |
| 绝境 最终攻势 | own | 79 → 99 | 19 → 32 | 0 → 0 | 0 | 44k → 36k |
| 绝境 最终攻势 | +200 | 11.6 → 14.8 | 1.9 → 7.3 | 3 → 0 | 0 | 148k → 51k |
| 绝境 最终攻势 | +400 | 6.1 → 8.6 | 0.8 → 3.6 | 7 → 1 | 0 | 347k → 108k |
| 绝境 最终攻势 | top-2 | 9.7 → 10.0 | 1.1 → 2.6 | 9 → 7 | 7 | 398k → 267k |
| 绝境 最终攻势 | all | 2.4 → 3.7 | 0.2 → 1.7 | 26 → 20 | 10 | 1.76M → 266k |
| 终极 隐秘核心 | own | 345 → 352 | 138 → 167 | – | 0 | 144k drone |
| 终极 隐秘核心 | +200 | 49 → 80 | 25 → 42 | – | 0 | 144k drone |
| 终极 隐秘核心 | +400 | 18.6 → 27.3 | 10 → 20 | – | 0 | 144k drone |
| 终极 隐秘核心 | all | 7.2 → 14.7 | 3.7 → 8.0 | – | 77 | – |
| 绝境 隐秘核心 | +200 | 20 → 34 | – | – | 0 | – |
| 绝境 隐秘核心 | +400 | 10 → 15 | – | – | 0 | – |
| 绝境 隐秘核心 | all | 4.3 → 7.8 | 0.3 → 2.1 | – | 14 | – |

Each player's top bond requested at 1500 (held at 999 now): 终极 median 53 → 95 s, 绝境 17.5 → 33 s. Same boards: now is
1.2–2.1× slower in every row. On each version's own bot boards the medians moved only ×1.0–1.2 (终极 own 256 → 258 s,
+200 47 → 54 s; 绝境 own 81 → 99 s, +200 13 → 15 s; defeats at 终极 own 4 → 3 of 28, all boss_4 昆图斯), because the
elite-to-board rule gives the bots slightly stronger R14 boards (终极 2.12 → 2.26 elites per player, 绝境 2.14 → 2.51;
绝境 6.0 → 6.9 active bonds). Pool composition now: Final Assault drone link 3.7 % at own / 0.8 % at +400, the rest
direct, 0 % unattributed; Hidden Core drones 20.7 % / 1.8 %, 剑 / 锤 and spring transfers 16.3 % / 21.1 %. What still
kills in seconds at ≈ 2000+ layers per player is official uncapped per-layer scaling (谢拉格 vs cold ×11.34, 奥术 ×15.7,
精准 +1208.8 % ATK at 999), which 限伤 bounds per hit only. Matchrun (co-op 4 AI, rounds passed v2.5 → now): 标准 14.00 →
14.00, 险境 13.81 → 13.88, 绝境 12.41 → 12.06 (Final Assault wins 8 → 5 of 32), 终极 9.47 → 9.47.

---

## 4. The tuning — removed

The previous pass layered per-round enemy HP × s / ATK × √s (all 8 modes, e.g. 同盟 险境 R13 HP × 0.55) and the solo
标准 leader pool × 0.6 on top of the research numbers, to compensate for the old generator's 2–4× enemy counts. Research
08 decoded the official generator, so the compensation is gone together with its cause: `data/tuning.json` keeps only
`titles.comment_3` (坚若磐石 = least LP lost), `gamedata.js` has no multiplier layer (`enemyScale(r)` = the config table,
`bossHpMul()` = 1, `bossPoolHp()` = the official pool). Difficulty questions are now answered by measuring (§3), not by
tuning. `tools/balance.mjs --tuning` remains accepted and has no effect on the numbers.

---

## 5. Bots (server/match/bot.js)

As found the bots lost every merge reward made while buying (the free pick-one offer queued by a merge expires at prep
end; they only looked at offers when the prep opened), levelled late (L2 at R4 … L6 at R13), valued a T6 barely above a
T1 and ignored the 特质 that produce layers — at R13 they fielded T1-heavy boards with 0–3 elites and 20–70 layers per
bond (model: 6 elites, 130 / 75). Changes: offers are taken after every buy loop, the level curve is the competent one
(early levels only with a full board), tier power 10 → 25 (was 19.5 for T6), recurring layer 特质 (every prep /
refresh) and 获得时 layer / economy 特质 add value, and boss rounds are planned against the boss field (the leader
counts as 10 tough enemies with a 30 s dwell on its first tiles, so stationary leaders such as 阿利斯泰尔 get hit).

| mode | as found (before the fixes*) | research + time fix | **tuned** | **official waves (now, seeds 1–5)** |
|---|---|---|---|---|
| 独立 标准 (1 AI) | 6.7 rounds · 3/10 wins · [5 5 9 9 5 7 6 8 4 9] | 8.1 rounds · 5/10 wins · [7 7 9 9 6 8 9 9 8 9] | **8.9 rounds · 9/10 wins · [9 9 9 9 8 9 9 9 9 9]** | **8.8 · 4/5 · [9 9 9 9 8]** |
| 独立 险境 (1 AI) | 6.5 rounds · 1/10 wins · [5 4 11 4 5 9 3 7 3 14] | 8.4 rounds · 1/10 wins · [7 6 13 6 8 11 6 8 5 14] | **10.1 rounds · 3/10 wins · [9 14 14 7 9 11 9 9 5 14]** | **13.2 · 3/5 · [14 14 13 14 11]** |
| 独立 绝境 (1 AI) | 6.9 rounds · 1/10 wins · [5 5 11 5 5 7 3 14 3 11] | 8.6 rounds · 1/10 wins · [7 5 12 8 13 8 6 9 4 14] | **8.6 rounds · 1/10 wins · [7 5 12 8 13 8 6 9 4 14]** | **13.2 · 1/5 · [13 14 13 13 13]** |
| 独立 终极 (1 AI) | 5.0 rounds · 0/10 wins · [4 4 7 3 3 7 3 7 3 9] | 5.9 rounds · 0/10 wins · [5 4 8 5 5 7 4 7 4 10] | **6.1 rounds · 0/10 wins · [5 4 10 5 4 7 4 7 4 11]** | **11.4 · 0/5 · [13 8 13 11 12]** |
| 同盟 标准 (4 AI) | 9.1 rounds · 2/10 wins · [9 4 14 11 9 11 6 8 5 14] | 11.6 rounds · 3/10 wins · [11 8 14 12 13 14 8 11 11 14] | **14.0 rounds · 10/10 wins · [14 14 14 14 14 14 14 14 14 14]** | **14.0 · 5/5 · [14 14 14 14 14]** |
| 同盟 险境 (4 AI) | 6.6 rounds · 0/10 wins · [9 4 8 7 8 6 5 6 4 9] | 9.3 rounds · 0/10 wins · [10 6 12 11 10 7 7 9 9 12] | **11.1 rounds · 2/10 wins · [11 8 14 11 12 7 13 10 11 14]** | **14.0 · 5/5 · [14 14 14 14 14]** |
| 同盟 绝境 (4 AI) | 4.9 rounds · 0/10 wins · [6 4 6 4 6 6 5 4 3 5] | 7.0 rounds · 0/10 wins · [7 5 8 7 7 7 6 8 5 10] | **8.9 rounds · 0/10 wins · [9 6 10 9 9 8 8 11 7 12]** | **11.2 · 0/5 · [12 9 13 10 12]** |
| 同盟 终极 (4 AI) | 5.2 rounds · 0/10 wins · [6 4 6 5 5 6 5 5 4 6] | 6.3 rounds · 0/10 wins · [6 5 7 6 6 7 6 6 5 9] | **7.2 rounds · 0/10 wins · [6 5 9 6 8 7 7 8 6 10]** | **9.8 · 0/5 · [10 7 13 8 11]** |

Official-waves column: `node tools/balance.mjs --mode all --difficulty ALL --bots 5` (rounds passed avg · wins · per
seed), measured before the review's leader-multiplier / 联防-timing fixes (§2; not re-run); the other columns are the
previous pass (old generator), kept for history. \* the bot code of this pass (§5) with the old time reading and no tuning; the originally reported bots (old bot code) survived ≈ 6.5 rounds on 险境 and won 1/20 on 标准.

**Player feedback after 0.1.0 (#10 "人机有点太笨了").** Measured first (`tools/botbench.mjs`): the 0.1.0 bots refreshed
0–2 times a prep and bought side-grade singles they sold again at a loss (every sale returns 1), so they merged ≈ 2
times a match and fielded ≈ 2 elites at R13; in co-op 绝境 ≈ 1 in 2 of their bounty picks leaked (solo 10 of 80; the
old score ignored the enemy); 信标 went on the best operator (it destroys its carrier) and a level-up could spend the
funds a third copy in the shop needed. Changes (server/match/bot.js header, META §1.5): refresh-vs-buy by the shop odds
of completing held pairs, the freeze for an unaffordable third copy, merges before level-ups, a committed focus /
second bond (a teammate's main bond read from its bond strip), armour-aware DPS, bounty picks by expected value from
the exposure model, item carriers by effect, 坎诺特 banking its interest capital, a tactician's 援军 inside its range.
Same seeds (1–40) old → new, the match's default rehearsal (3):

| config | wins | rounds passed | LP left | leaks / match | bounty enemies leaked | merges / bot | elites at R13 |
|---|---|---|---|---|---|---|---|
| 独立 标准 (1 AI) | 35 → 35 / 40 | 8.80 → 8.80 | 29.9 → 28.6 | 2.5 → 3.3 | 1 → 1 | 1.40 → 2.25 | – (R7: 0.7 → 1.0) |
| 独立 绝境 (1 AI) | 19 → 26 / 40 | 13.05 → 13.35 | 14.3 → 16.6 | 26.5 → 19.7 | 10 → 8 of 80 picks | 2.33 → 4.10 | 1.8 → 2.2 |
| 同盟 标准 (4 AI) | 40 → 40 / 40 | 14.00 → 14.00 | 110.0 → 112.2 | 39.4 → 33.1 | 6 → 6 | 2.59 → 4.10 | 1.9 → 2.3 |
| 同盟 绝境 (4 AI) | 5 → 12 / 40 | 11.85 → 12.32 | 5.1 → 12.7 | 224.6 → 212.6 | 155 → 148 of ≈ 310 picks | 2.00 → 2.97 | 2.3 → 2.8 |

绝境 leaks per alive bot in R12 / R13: solo 8.0 / 9.2 → 5.7 / 4.8, co-op 20.5 / 20.7 → 18.5 / 15.8. Co-op bounty leaks
are bound by the drafts, not the pick: in 223 of the 312 co-op 绝境 bounty picks no card still on offer had a kill
chance ≥ 0.5 (solo 22 of 80), and only 5 picks (solo 0) took a card below 0.5 while one ≥ 0.5 was on offer — re-measure
after the bounty-half fix (player report #2). Strategies played alone (solo 绝境, seeds 201–220, forced with `--band`):
坎诺特 9 → 14 wins of 20, 昆图斯 9 → 11, 杜宾 8 → 9 (keeping an unused 教鞭 vs dropping it: 11 vs 11 wins over 24 杜宾
matches — kept, as it costs nothing but a hand slot). Decision time per bot prep is unchanged (one thread, back to back
on a quiet host, seeds 1–6, solo 绝境 / co-op 绝境; the rehearsal included): wall clock p50 / p95 94 / 191 → 89 / 205 ms
and 86 / 175 → 83 / 162 ms, CPU 131 / 314 → 124 / 329 ms and 97 / 209 → 91 / 188 ms; the heuristics alone (CPU) 31 / 74
→ 28 / 70 ms and 17 / 39 → 17 / 38 ms (the lineup search tries identical pieces once and reuses the lineup across
refreshes); a 机变 pick 0.07 → 0.15 ms (p50). Over the 40-seed A/B the summed prep CPU per match moved −6 % … +2 %. The
tuning sweeps used seeds 101–148 with the rehearsal off; the tables above are separate seed ranges.

**0.1.1 integration (DESIGN §21.6).** With all 18 workstreams merged (the official bounty draft structures, the AoE,
displacement and enemy fixes) the same bot on the same seeds wins 27 / 40 solo 绝境 and 9 / 40 co-op 绝境 (co-op bounty
enemies leaked 120 of 380 picks: 232 drafts offered no card at a kill chance ≥ 0.5 — the R9 boss groups). The bot was
then reconciled with the merged rules: it plans each unit with the range it is deployed with (`rangeRec`:
`attackRangeGrid`, the server's `summonRange` grid — no outcome changed on these seeds) and values an attack on every
enemy in range ×2 (阵法术师 / 轰击术师, now `rangeAoe`), a splash ×1.3 and a chain ×1.4 [ASSUMED] (`CROWD`). Seeds 1–40,
rehearsal 3, before → after: solo 绝境 27 → 27 wins, LP left 17.9 → 18.4, bounty enemies leaked 8 → 5 of 104; co-op 绝境
9 → 11 wins, LP left 14.8 → 14.1, leaks per match 215 → 220 — within the noise of 40 seeds (the ×2-only variant: 25 /
11 wins). Decision time stays at the WF numbers (one thread, back to back, seeds 1–6): heuristics CPU p50 / p95 25 / 59
→ 24 / 57 ms solo and 16 / 36 → 16 / 36 ms co-op; the whole prep with its rehearsal wall clock 80 / 148 → 78 / 153 ms and
74 / 152 → 73 / 151 ms.

**0.1.1 after the QA (DESIGN §21.6, §21.19).** Seeds 1–40, rehearsal 3 (wins solo 绝境 / co-op 绝境, 4 AI): the merged
build `dbd45c8` 27 / 11; with WB's 22-match bounty lists (a rule change: R11 is a 悬赏决策 in 14 of 22 and every R11 bounty
list holds a 特异III giant) the same bot 22 / 9 (LP left 16.3 / 10.9); the residual sim fixes change no outcome (22 / 9);
the bench-shed fix (the buy loop's shed never sells a piece that came this prep) 24 / 10 (LP left 17.4 / 13.1, co-op
leaks per match 217 → 210). 0.1.0 on the same seeds: 19 / 5; 0.1.0's bot on the final 0.1.1 rules: 23 / 7 (LP left
14.6 / 5.2, merges per bot 2.2 / 2.0 — the solo gain over 0.1.0 is mostly the rules, the co-op one the bot). The 29 same-prep buy → sell of co-op 绝境 (2 AI 托管 + 2
bots, seeds 21–26) drop to 3 (a reward pick's room, `arrange`, `sellJunk`). Decision time unchanged (one thread, seeds
1–3, both builds side by side): the whole prep p50 / p95 81 / 187 → 81 / 184 ms solo and 71 / 153 → 71 / 129 ms co-op,
heuristics CPU 36 / 88 → 35 / 86 ms and 16 / 40 → 16 / 40 ms.

---

## 6. Match follow-ups shipped with this pass

* Bounties with battles left (multi-round cards — "之后的每场作战" — last two battles since playtest #6, META §1.2)
  also spawn in the Final Assault / Hidden Core, on the owner's half (route to its goal), are shown in the boss-round
  preview, and the boss battle uses up one of their battles (kill coins, and a perfect-payout 战术特训 card's coins when the player's own field is perfect and the team wins → pending funds for the Hidden Core prep).
* A 驰援 card is never offered when its bond has no chess left in the match's pool (every member banned).
* docs/META.md §2.6 example guards `ctx.source.kind === 'choice'` (its EffectRef reuses the handler's key).
* 坚若磐石 = least LP lost (`titles.comment_3 { stat: 'lpLost', rule: 'min' }` in tuning.json; results.js supports
  `rule: 'min'` among the players still alive).
* 教鞭 offers a personal choice of three 战术特训 cards (a bot picks by the bounty scorer, the prep's deadline at random);
  “神秘顾客” stays a random bounty — docs/META.md §2.5.

---

## 7. Official limits: 999 layers per bond, 限伤 300000 (research 11, DESIGN §20.12)

Two official caps, now in the sim and the match (`shared/constants.js BOND_LAYER_CAP` / `BOSS_HIT_LIMIT`, 0 / Infinity =
off): a bond's layers stop at 999 (`MAX_GARRISON_STACK`); in the Final Assault / Hidden Core a single hit of ≥ 300000
on a leader is cancelled (`MAX_BATTLE_DAMAGE`: 0 damage, nothing to the pool — not a clamp).

- **Effect on the measurements above: none.** The competent board of §1.1 carries ≈ 150 core layers at R14, far below
  999, and its biggest leader hits stay far under the line — probe of 2026-10-01 (`runBoss` with every leader hit
  recorded, 2 seeds each): 同盟 终极 R14 competent max 37k (2481 hits), 同盟 终极 R15 strong (×1.4) max 72k (4669),
  独立 终极 R14 strong max 28k (1201); no hit reached 200k, none was cancelled. §3 stays valid. The co-op replay
  profiles of §3 with two bonds or every bond at 999 per player do reach the line (6–77 cancelled hits per row, the
  2026-10-02 table).
- **Where they bind**: the late boards the community describes — 999-layer 谢拉格 (×11.34 vs cold / frozen), 奥术
  (×11.19 arts taken, a debuff a teammate's board also applies), 炎 (ATK ×10.22) — whose single hits run from 160k to
  past 300k. There the limit makes the official co-op leaders as hard to kill as the user asked: a hit past the line
  deals nothing, so extra multipliers can lower the damage, the reason players avoid lighting more damage bonds at 999
  layers. Pools: 200k (卢西恩 FUNNY) … 7.6M (假想敌：管 hidden ABYSS) — in the easy modes one cancelled hit would have
  been the whole pool.
- Bots read the capped `ps.layers`; their boards never come near either line (§5), so their play is unchanged.
- The tools stop at the cap too: `balance.mjs applyBoard` clamps the profile-scaled layer curves (a numeric
  `--profile` above ≈ 4.9 would have pushed the 170-layer R15 core curve, +20 % jitter, past 999) and
  `matchrun.mjs --layers N` adds at most the room left under 999, so `--check` stays clean on a boosted run.
- **Pool size and the line**: a drone that dies (whoever kills it, DESIGN §20.13) costs 假想敌：胄 0.02 × the pool
  max (【死亡集群】, boss_1 / boss_8; `bosses.js DRONE_LINK_BASE 'pool'`). With the pool per player alive (§25.13.4) the
  hidden 胄 终极 pool is 21.6M / 28.8M at 3 / 4 players, so a drone is 432000 / 576000 — above the line; the link is a
  share, no hit, and passes it (`Battle.loseHp noHitLimit` [ASSUMED]: research 11 §2.1 checks every damage modifier, but
  which max HP the official link reads is not documented). Re-check this whenever the pool size changes (research 11 §6).



## 8. 协议等级 1–19（2026-10-18；19 级 2026-10-29）

协议等级是叠加在**终极模拟**上的一条数值轴（`shared/protocolLevels.js`，0 = 关闭；实现见
docs/design/match.md「协议等级 1–19」）。这一轮把 13–18 也量了一遍，并把整张表调成「每一轴都不回头」的单调曲线。

**方法**（§1 的同一个模型，只多了 `--level`）：
```bash
node tools/balance.mjs --mode multi --difficulty ABYSS --level 18 --rounds 8,12 --samples 3 --no-boss
node tools/balance.mjs --mode multi --difficulty ABYSS --level 18 --rounds 14 --boss-samples 3 --boss-only
```
`--level N` 把等级折进敌方 mods / 收入 / 首领池（与真对局同一个 fold：`matchEnemyMods` / `GameData.income` /
`finalAssault.bossPoolHp`）；multi 每轮 4 块 competent 板 + 联防。样本小（3 场 × 4 板），看趋势，不看绝对值。

**测量**（multi，ABYSS；leaks = 每板每轮的漏怪数）：

| 等级 | R8 leaks | R8 kill | R12 leaks | R12 perfect | R12 kill | R12 LP/rd |
|---|---|---|---|---|---|---|
| 11 | 9.75 | 57% | 7.58 | 50% | 81% | 0.0 |
| 12 | 10.00 | 56% | 8.08 | 50% | 79% | 0.0 |
| 13 | 11.25 | 50% | 9.25 | 33% | 77% | 1.6 |
| 14 | 11.92 | 47% | 10.92 | 33% | 72% | 0.7 |
| 15 | 12.42 | 45% | 11.42 | 25% | 71% | 2.0 |
| 16 | 12.83 | 43% | 13.08 | 17% | 67% | 4.0 |
| 17 | 13.50 | 40% | 14.33 | 17% | 64% | 4.3 |
| 18 | 23.25 | 24% | 23.08 | 17% | 56% | 5.1 |

**首领轮**（R14，pool / ratio150 / victory / kill s）：L0 14.67M / 0.90 / 67% / 222 s；L18 22.00M / 0.58 / 33% /
338 s —— 首领池倍率确实在 `finalAssault.bossPoolHp` 这一处生效（`bossPoolHpFor` 与 audit 都走它）。

**这一轮改了什么**
- 12 级去掉「每波 +1」：它让 12 级比 13 级还难（旧表 R8 19.6 → 新表 10.0），曲线不再有 12 级尖峰。
- 额外敌方协议源石铺成 13/14/15 = 1、16/17 = 2、18 = 3（旧表 17 是 0，17 级比 16 级轻）。
- 首领池倍率铺成 13/14 = 1.10、15/16 = 1.20、17 = 1.30、18 = 1.50（旧表 14/16/17 是 1.0）。
- 深潜区收入惩罚单调：13 = −1、14/15/16 = −2、17/18 = −3。
- 13–18 不再标 `experimental`。表的不变量写进 `test/match/protocol-levels.test.js`：生命/攻击严格上升；数量、
  漏怪、收入惩罚、首领池、额外敌方源石在 13–18 不回头；综合压力代理（生命 × (1 + 数量 × 0.08)）逐级严格上升。

**仍未做**：人手实测。L18 的 R8 尖峰（3 张额外源石，**自 2026-11-14 起不再加怪**）是刻意的终局强度；若实测过狠，
先动 18 的 `bossPoolMul` / 数值乘区，不要动 13–17。

**2026-10-18 追加：收入惩罚改成从第 8 回合起生效**（业主：「n18 经济惩罚太重」→「从第 8 回合开始减少钱」；
实现见 `PROTOCOL_LEVEL_INCOME_FREE_ROUNDS = 7`，`docs/design/match.md` 同一节）。上表是**豁免之前**量的，
所以 Lv10–18 的 R8 读数现在会松一点（R1–R7 的豁免刚好在 R8 结束，R12 不受影响 —— R12 在两种口径下都被罚）。
要做的是**人手实测前 7 回合的手感**（这是豁免要解决的问题本身），而不是重跑这张 R8/R12 表；
R12 与首领轮那两行仍然可比。Lv18 的资金轨迹已实测为 `4 5 6 7 8 9 10 | 8 9`（不带等级是 `… 10 | 11 12`）。

**2026-10-29 追加：19 级 = 18 级 + 一个负面**（业主「把这个负面做成 n19」，实现见 `docs/design/match.md` 同一节）。
19 级那一行的数值沿 18 级的增量再抬一格（生命 2.56 / 攻击 1.94 / 防御 1.23 / 法抗 1.20、首领池 1.90，数量 / 漏怪 /
收入惩罚 / 额外敌方源石与 18 级相同）—— **这几格还没量过**（`[ASSUMED]`）；它多出来的那一格是规则不是数值：
`fundsGainCap: 30` 的一回合资金获得上限（超出的作废）。要量的话：
`node tools/balance.mjs --mode multi --difficulty ABYSS --level 19 --rounds 8,12 --samples 3 --no-boss`。

**2026-10-22 追加：额外敌方协议源石改成第 1 / 3 / 5 回合分散发**（业主：「额外协议源石分散给，在1，3，5回合给
额外的」；实现见 `PROTOCOL_LEVEL_EXTRA_HEX_ROUNDS`，`docs/design/match.md` 同一节）。整局张数不变
（13–15 = 1、16–17 = 2、18 = 3），第 i 张改为第 1 / 3 / 5 回合各上一张：L18 的 R1 只带 1 张（不再是开局的 3 张），
R3 共 2 张、R5 起 3 张；L16–17 是 R1 + R3，L13–15 只有 R1。R8 / R12 与首领轮的测量都在 R5 之后，**上表读数不受
影响**；变的只是 R1–R4 的开局压力（N18 的 R1 尖峰被削平，但 R8 的尖峰仍在）。要重新感受的是前 4 回合。


**2026-10-22 追加：N18 的第 10 回合多一只彩蛋首领**（业主：「n18难度增加第10回合会出现黑蛇或梅菲斯特」；
实现见 `PROTOCOL_LEVEL_EXTRA_BOSS_ROUND` / `protocolLevelExtraBossAt`，`docs/design/match.md` 同一节）。
形态是**普通回合里额外刷一只**（黑蛇或梅菲斯特，种子决定），不是第二个首领回合。

量法：`tools/balance.mjs` 的`makeMatch + planBoard + applyBoard` 那一套（ABYSS / L18 / R10，competent 与 strong
两个 profile，solo 与 4 人各 8 颗种子，只跑各自的 R10 战斗、不跑联防），对照 = 同一颗种子不带这只首领。R10 的
`lpCapPerRound` 是 10，所以 LP 一列到这个数就到顶 —— 真正的差别要看**漏怪数**，不是 LP。

| profile | 模式 | 对照（漏怪中位 / LP 中位 / 完美局） | +彩蛋首领 | 它自己漏掉的局 |
|---|---|---|---|---|
| competent | solo | 9 / 10 / 0 of 8 | 17 / 10 / 0 of 8 | 5 / 8 |
| competent | 4 人 | 17 / 10 / 2 of 32 | 21 / 10 / 0 of 32 | 23 / 32 |
| strong | solo | 5 / 7 / 4 of 8 | 14 / 10 / 2 of 8 | 6 / 8 |
| strong | 4 人 | 13 / 10 / 6 of 32 | 16 / 10 / 0 of 32 | 23 / 32 |

读数：
- **它几乎总会漏过去**。R10 的 competent 板子打它 60 秒左右、只削掉它 27–40% 的血（数据血量 20 万 / 24 万，
  是 R10 最强普通敌人「帝国炮火先兆者」26957 的 7–9 倍），三面都能打到的 strong 板子也只有零星几颗种子打死它。
  它被阻挡的时间很长（中位 1000+ tick），所以压力主要不是「它一路冲过去」，而是「它站在那儿、你用一半火力
  处理它，同时别的波次照旧漏」。
- **solo 的落差比 4 人大**：solo 只有一面半场，它一走过就是 1 点 LP；4 人各打各的，每人只在自己那场里见它一次。
  competent solo 的漏怪中位从 9 涨到 17 —— 这是这条规则的主要代价，符合「N18 的 R10 是第二个坎」的设计意图。
- **完美作战几乎必然破**：4 人组在 competent 下从 2/32 掉到 0/32。
- 血量对漏率**不敏感**（0.25×–1× 之间 solo 漏率 38%–63%）：它一旦走完那条路线就漏，血量的作用只是决定
  「打死它」这件事有多难。想让 R10 更温和，先动**出场时机 / 路线**（例如让它晚出场、只走半条路），
  而不是继续砍血量 —— 砍到 25% 仍然有 38% 的局漏掉它。

**为什么只有 ABYSS 18 级起**：这条是业主点名的 n18 变数（19 级照旧带上），`protocolLevelActive` 已经保证非 ABYSS 一律 0；
0–17 级与其它三个难度的波次逐字节不变（`withExtraBoss` 在没有它时返回同一个对象）。

**2026-10-22 追加（0.19.15）：上面那张表是修复前的数字，黑蛇比它更硬。** 业主问「黑蛇有攻击动画吗」，查出来
它的普通攻击**从 0.19.12 上线起就没打出去过**：射程读了 `e.s.range`（`s` 上只有派生数值，半径在
`base.rangeRadius`），`undefined` 让候选目标恒为空；`atk` 事件也从来不发，所以模型只播 Idle / Move / Die /
Reborn，一次攻击动作都没有。修好之后它按 PRTS 打真实伤害 + 附加【烈焚灼息】，官方那条「带【烈焚灼息】的
我方单位对黑蛇造成的伤害降低 50%」也因此第一次真正生效（`P.fire` 原先几乎是空集）。

量法：`tools/balance.mjs` 的 `runBoss` / `runRound`，ABYSS，`profile 1`，种子 5000–5007：

| 场景 | 修复前 | 修复后 |
|---|---|---|
| R14 最终攻势 `boss_11` · L18 四人 · @150 s 池子伤害 | 25% | **15%** |
| R14 最终攻势 `boss_11` · L18 四人 · 漏 LP | 1.8 | **6.8** |
| R14 最终攻势 `boss_11` · L0 单人 · @150 s 池子伤害 | 40% | **33%** |
| N18 R10 彩蛋首领 · solo 漏怪中位 | 17 | **19** |
| N18 R10 彩蛋首领 · 四人 漏怪中位 | 24 | **25** |
| N18 R10 彩蛋首领 · 它自己漏掉的局（solo / 四人） | 6/8 · 27/32 | **6/8 · 30/32** |

读数：
- **R14 的落差远大于 R10 的**。最终攻势里四名玩家全程围着首领打，带火的干员越多、被抵消的伤害越多；普通回合
  里没人有功夫和它较劲，所以 R10 的漏怪只挪了一两格。
- 同一批对照里 `boss_11` 现在是 R14 **最难的首领**（@150 s 15%，其余 boss_1 97% / boss_7 77% / boss_3 69% /
  boss_12 45%）。这不属于本次修复的目标，但要知道它变了 —— 想调就动血量（`bloodPoint.ABYSS` 4 000 000）或
  狂暴阈值 `B_SNAKE.rebornAt`，**别把这次修的射程与 `atk` 事件改回去**。
- 梅菲斯特那一支（`kitMephisto`）不受影响：它的治疗走引擎自己的路径，`atk` 事件（`'orb'`）一直是对的。

**2026-10-22 追加（0.19.16）：黑蛇攻击力削到 0.6 倍。** 业主：「先削弱黑蛇攻击力至0.6倍」。上一节量出来的「修复后它成了 R14 最硬的首领」就是要削的原因。

改动只有一处：`docs/research/15-extra-bosses.json` 里 `boss_11` 的 `stats.atk` 1000 → 600（build-data 合并进 `data/enemies.json`；`be` 随属性重算，`attrPower` 不变）。**只压直接伤害** —— 普通攻击的真实伤害、引爆的 100 % 法术、不息恶火的火球；烈焚灼息每秒 50 → 230 的递增来自技能黑板，与攻击力无关，狂暴的 +50 % 仍在其上叠。

| 场景（ABYSS，8 颗种子） | 0.19.15（攻击 1000） | 0.19.16（攻击 600） |
|---|---|---|
| R14 最终攻势 boss_11 · L18 四人 · @150 s 池子伤害 | 10 % | **14 %** |
| R14 最终攻势 boss_11 · L18 四人 · 漏 LP | 7.9 | **5.9** |
| R14 最终攻势 boss_11 · L18 单人 · @150 s 池子伤害 | 11 % | **20 %** |
| R14 最终攻势 boss_11 · L0 四人 · @150 s 池子伤害 | 32 % | **41 %** |
| N18 R10 彩蛋首领 · solo 漏怪中位 / 均值 | 19 / 20.3 | **15 / 19.0** |
| N18 R10 彩蛋首领 · 四人 漏怪中位 / 均值 | 25 / 27.0 | **24 / 25.4** |

同一批对照（4 颗种子）里它仍是 R14 最硬的首领：boss_1 97 % / boss_7 77 % / boss_3 69 % / boss_12 45 % / **boss_11 23 %**（削弱前 15 %），漏 LP 6.8 → 3.8。已经不再破格，但「带火的干员会被抵消一半伤害」这条机制仍在，所以它依旧吃「别让带火的人去输出」而不是吃血量。想再调就继续动 `stats.atk` 或 `B_SNAKE.rebornAt`。

**2026-10-26 追加：黑蛇的复活动作与不息恶火特效补齐（业主「补全黑蛇第二阶段的火雨特性和复活动作」）。这份改动不动任何数值 —— 伤害、时长、阈值全不变，只补表现。**
- **复活动作**：骨架里本来就带三段重生 clip（`Reborn_1_Start` 3.13 s / `Reborn_1_Idle` 0 s / `Reborn_1_End` 2.77 s；`Reborn_2_Start` 5.33 s / `Reborn_2_End` 1.23 s；外加 `Idle_B` / `Move_B` / `Attack_B`）。旧映射把 5 s 重生挂在 `form2`（`*_B` 那套影集），狂暴态反而回基础影集，于是 `Reborn_2_*` 一次都没播过。现在重生 = `reborn`（`Reborn_1_Start` → `Reborn_1_Idle` 保持 → 引擎按 fx 的 `dur` 把 `Reborn_1_End` 收在 5 s 上），狂暴 = `form2`（`Reborn_2_Start` 起手、之后走 `*_B`），28 s 打完用 `form2` 的 leave clip `Reborn_2_End` 收尾再回基础影集。
- **不息恶火**：按 PRTS 原文「每隔2s从场地左侧召唤一列向右飞行的火球（每行一个）」改成**每一行都发**（原先只给站了人的行发，没有人的行什么都看不见，所以看不出「一列」）。有人的行仍然是火球飞到最左侧那名干员时结算 100 % 法术 —— 伤害口径没变，只是空行现在也有画面。
- **表现**：新增 `bsnakeFire` 彗星式弹道（`render/fx/projectiles.js` 的 `_stepComet`）：贴地横穿整行、拖燃烧尾迹与地面投影，命中处一记爆点；不再是原来那种「从首领头顶升起再砸下来」的迫击炮弹（那是蕾缪安 S3 的 `mortar`）。

**2026-10-24 追加：回合爬升（削弱敌方前期、加强后期，k = 1 落在第 6 回合）。** 业主：「调整 n1-18，计划是削弱敌方前期加强后期」→「k=1落在第6回合」。

病根是**曲线形状**，不是难度高低：18 行表给的是一条全程恒定的乘区（N18 生命 2.45 / 攻击 1.88，从 R1 压到 R15），
而玩家的成长是斜的。实测（solo，ABYSS，L18，`--samples 4`，competent 板）：

| 回合 | 击杀率 | 漏怪均值 | 症状 |
|---|---|---|---|
| R3 | 48 % | 5.00 | 前期是墙：3 个干员吃满额 2.45× |
| R5 | 91 % | 11.75 | 同上，且已发 2 张额外敌方源石 |
| R11 | 114 % | 9.50 | 后期是纸：击杀率溢出，雪球跑赢固定乘区 |
| R12 | 63 % | 20.00 | 但漏怪已过 LP 上限，读数钝 |

改法**不动 18 行表值**，只在折入时按回合缩放「高于 1 的那一段」（`shared/protocolLevels.js` 的
`PROTOCOL_LEVEL_ROUND_RAMP` / `protocolLevelRoundK` / `protocolLevelEnemyMods(level, difficulty, round)`）：

```
有效乘区 = 1 + (表值 - 1) × k(回合)      R1–R2 0.45 · R3–R4 0.60 · R5 0.80 · R6–R10 1.00 · R11–R13 1.20 · R14–R15 1.35
```

- **k = 1 在第 6 回合**：前 5 回合是削弱窗口，R6 起与改前的对局逐回合相同，R11 起反过来加码，首领轮最重。
- 按**增量**缩放，所以等级差别在任何回合都保得住（同一回合上 N1 < N2 < … < N18）。
- **等级不加怪**（2026-11-14「删除出怪+n的加成」，历史值：曾经 R1–R5 = 0、R6–R10 = +1、R11 起 = +2 只，按 spawn
  动作计）。折入对象里现在没有 `countAdd` 这一格，等级的强度只由乘区与规则项承担。
- `bossPoolMul` **不吃 k**（它只在 R14 / R15 生效，本身就是后期杠杆），改成直接抬表值：13/14 → 1.25、
  15/16 → 1.40、17 → 1.55、18 → 1.80（原 1.10 / 1.20 / 1.30 / 1.50）。
- 回合非法（0 / 非整数）= 不在对局回合里 ⇒ k = 1，**level 0 与其它三个难度逐字节不变**。

改后（同样的命令与种子）：

| 回合 | 漏怪均值 改前 → 改后 | 备注 |
|---|---|---|
| R1 | 1.00 → **0.00** | 完美局 50 % → 100 % |
| R3 | 5.00 → **0.75** | 击杀率 48 % → 90 % |
| R5 | 11.75 → **4.00** | 撞上目标上限，见下 |
| R6 | （满额首回合）**8.00** | 需要它「记得起来」，p50 12 |
| R8 | 13.25 → **13.25** | k = 1，**逐字节不变** |
| R11 | 9.50 → **20.25** | 加码生效（击杀率 114 % → 101 %） |
| R12 | 20.00 → **28.75** | 击杀率 63 % → 58 % |

多人（`--mode multi --samples 3`）：R8 23.25 → **23.25**（不变）；R12 23.08 → **37.08**，但 **LP/rd 6.67**（上限之内），
也就是说后期加强主要体现在「怪更多、更难杀」，真正扣到的 LP 仍被 `lpCapPerRound` 兜住。
首领轮（`--level 18 --rounds 14 --boss-samples 3`）：池子 22.00M → **29.28M**（×1.8 直接生效），@150 s 打掉
**40 %**、victory 仍 0 % —— 首领还是「打不死，只能拖」。

读数与后手：
- **R12 的 raw 漏怪涨了 44–60 %，但 LP/rd 只从 7.0 到 7.5** —— 它早就撞在 `lpCapPerRound` 上，所以手感上不会翻倍；
  要真觉得后期过头，先动 R11–R13 的 k（1.20 → 1.12），**不要动 18 行表值**。
- R5 落在 4.00，正好是这条改动的目标上限；想再松就把 R5 抬到 0.90（生命 2.31）。
- 测量口径：`node tools/balance.mjs --mode solo --difficulty ABYSS --level 18 --rounds 1,3,5,6,8,11,12 --samples 4 --no-boss`。
  改前的数字是同一条命令在 2026-10-24 之前的输出（同样 4 个样本，看趋势不看绝对值）。

**2026-10-23 追加（0.19.17）：新增 21 个「小怪 / 精英怪」进波次（业主「我需要更多小怪和精英怪」→「做d」）。**

来源是游戏本体里这个仓库原本没有收录的敌人，模型从本机客户端抽取（社区 dump 只有 245 个敌人模型，除 3 个外全都已收录，未收录的 1322 个里只有 49 个能借到同族模型）。第一批 21 个全部是**零技能零天赋**的纯数值怪，所以通用 AI 就是忠实实现，不需要写 kit。

接法是 `tools/build-data.mjs` 的 `attachWaveEnemies()`：只追加到特训条目的 `N` / `E` 池尾部（官方 key 恒在 `[0]`），同类同档、强度带 [0.85, 1.25]、每池最多 1 个 fork key。

| 指标 | 值 |
|---|---|
| 21 个敌人在 20 局 × 13 回合里的出场覆盖 | **20 / 21** |
| 每回合人数相对官方分布的最大偏差 | **8.2 %** |
| FLY 回合占比（官方约 10 %） | 9.9 % |
| fork key 占 N/E 槽位 | **37 %**（官方仍占 63 %） |
| 真实波次验证（R6 / R9 / R12，各 6 局） | 出场 25 / 24 / 26，**全部被击杀、零漏怪** |

唯一的例外是 `enemy_1018_aoemag`（高阶术师，ELITE，attrPower 8710）：它对每一个 ELITE 池锚点都低于 0.85，按规则挂不上，只进图鉴不进波次。要它上场就得把带宽放到 [0.7, 1.5]，代价是人数偏差升到约 14 %（`waves-official` 的 ±12 % 容差会破）—— 所以先不动。

难度：`tools/balance.mjs --mode all --difficulty ABYSS --rounds 3,6,9,12 --samples 6` 的漏怪没有恶化（solo 平均 0.67、multi 1.08），新敌人已经出现在漏怪榜上（弩手组长、蚀、屠夫、狂暴的猎狗pro、魂灵涡流），说明它们真的在场上打。

**2026-10-24 追加（0.19.19）：第二批 6 个「带机制的小怪」（业主「1」= 第二批做带技能的）。** 其中畸变体傀儡已撤下（业主 2026-10-26「删除畸变体傀儡」），下表保留它那一行并标注。

选人条件比第一批严：会真的打人（`applyWay` 是 MELEE/RANGED/ALL）、机制**能用引擎已有原语表达**、模型客户端里有。带结晶 / 装备 / 狂欢时刻 / 摄影区域这类本模式没有的系统的敌人一律不做 —— 半残机制上线比不上线更糟。

| 敌人 | 机制 | 实现的量 |
|---|---|---|
| 辐能源石虫 | 死亡后对周围造成法术伤害（`Boom.atk_scale` × ATK） | `deathBoom` |
| “得意” | 死亡后爆炸造成法术伤害（`boom.atk_scale`，小写）；阴阳同/异属性加强档没做（本模式无属性系统） | `deathBoom` |
| 畸变恶性瘤 | 使被阻挡/被攻击单位的攻速 −80 | `dealt` 钩子加 buff |
| 酸液源石虫 | 每次攻击降低目标防御 10 | `dealt` 钩子加 buff |
| ~~畸变体傀儡~~ | **撤下**（业主 2026-10-26「删除畸变体傀儡」）：它只有「死亡时分裂两个自己」这一条，分裂会把它落到的池子的身体数翻倍 | — |
| 鸡尾酒投掷者 | 无（纯远程射手，进 KITS 只为不被重复登记） | — |

这几个（原本 6 个，畸变体傀儡撤下后 5 个）都比能容纳它们的池锚点更弱，所以研究文件里标 `band: 'wide'`，走 [0.7, 1.5] 的宽带挂载。

实测（0.19.19 当时 6 个都在的记录）：27 个新敌人里 26 个会真的刷出来（唯一例外仍是第一批的高阶术师），**每回合人数相对官方分布的偏差 11.3 %**（守卫是 ±12 %，比第一批的 8.2 % 明显上升，因为第二批都走宽带）。要压回 10 % 以内就把第二批的 `band: 'wide'` 去掉一半。

机制实测（`test/content/extra-enemies.test.js` 钉住）：辐能源石虫自爆 360 = ATK 90×4、得意自爆 480 = 120×4、畸变恶性瘤给 −0.8 攻速、酸液源石虫给 −10 防御。畸变体傀儡的分裂断言随它一起删掉，改用例断言它没有 kit、也不在任何池子里。

**2026-10-30 追加：远程怪的攻击力单走一条曲线（业主「给 n1-n19 的远程怪攻击力曲线单独设置」→ 选定「远程怪更缓（高等级涨得慢）」+「只算 `applyWay === 'RANGED'`」）。**

病根还是**形状**：18 级那一条通用 `atkMul` 对所有敌人一视同仁，可远程怪和近战怪在自走棋里不是同一种威胁 ——
近战怪被挡住就只剩阻挡位承伤，远程怪没被挡住时照样点名后排（docs/PLAYING.md「没被阻挡的远程敌人先打嘲讽等级高的」），
高等级把两者一起抬到 1.88，读到的是「后排莫名其妙被打穿」。所以远程怪单开一列 `atkMulRanged`，**比通用那条缓**。
实测里高等级的漏怪榜首本身就是远程怪（N18 R12 的 `隐形弩手组长`，同一批样本里 9.5 只/局），方向与业主的观察一致。

| 级 | 1–6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 通用 `atkMul` | 1.03–1.20 | 1.25 | 1.30 | 1.35 | 1.40 | 1.45 | 1.50 | 1.56 | 1.62 | 1.68 | 1.74 | 1.80 | 1.88 | 1.94 |
| 远程 `atkMulRanged` | 1.03–1.20 | 1.22 | 1.24 | 1.26 | 1.28 | 1.30 | 1.32 | 1.34 | 1.36 | 1.38 | 1.40 | 1.42 | 1.44 | 1.46 |
| 远程 ÷ 通用 | 1.000 | 0.976 | 0.954 | 0.933 | 0.914 | 0.897 | 0.880 | 0.859 | 0.840 | 0.821 | 0.805 | 0.789 | 0.766 | 0.753 |

口径（都写进 docs/design/match.md 的「协议等级 1–19」那节）：
- **只算 `applyWay === 'RANGED'`**（当前 92 个）；`ALL`（16 个，能近能远）与 `MELEE` 仍吃通用那条。这是业主当场选的
  **窄口径**，故意与官方图鉴「攻击方式包含远程」（`op-thorns.js` 反伤判定用的那个宽口径）不一致。
- 1–6 级两条逐值相同（稳定区不动），7 级起放缓；每级都严格上升、且永不超过通用那条（`test/match/protocol-levels.test.js` 钉着）。
- 吃同一份**回合爬升**：`有效值 = 1 + (表值 - 1) × k(round)`，`PROTOCOL_LEVEL_RAMPED_KEYS` 里加了 `atkMulRanged`。
- 折入点唯一：`server/match/hextech.js` 的 `applyEnemyHexes`（第三个参数是远程判定 `isRangedEnemyKey`，实战与预览传同一份）。
  远程怪的 spawn 拿「卡牌那份 `atkMul` × 级表 `atkMulRanged`」，**生命 / 防御 / 法抗 / 速度两条完全一样**。
- **领袖（`tag === 'boss'`）不吃**：首领轮的血与攻有自己的 `bossPoolMul` 与共享血池，这条曲线是给小怪 / 精英怪的。
- 两条曲线相同时（0 级 / 1–6 级）连 `atkMulRanged` 这个键都不带出来 ⇒ 0 级、其它三个难度、1–6 级的对局逐字节不变（golden 不动）。

**这一列是起点，不是量过的值**：业主这次只定了方向（更缓）与口径（只算 RANGED），1.46 / 1.94 这一对是这一版按「7 级起
增量砍半、到 19 级约 0.75 倍」现推的。要复测就用同一条命令（`--level` 之外没有别的开关，两条曲线的差别全在这一列）：

```
node tools/balance.mjs --mode solo --difficulty ABYSS --level 18 --rounds 8,12 --samples 4 --no-boss
```

读数与后手：
- 想整体更松：压 7–19 级 `atkMulRanged` 的增量（每级 +0.02 起，现在 19 级 1.46）。
- 只想松深潜区：只动 13 级以后（13–19 现在是 1.34 → 1.46，增量 0.02/级）。
- 想放宽口径（把 `ALL` 也算远程怪）：改 `isRangedEnemyKey` 一处即可，但那是**规则改动**，要先问业主。
- **不要**去动 `atkMul` —— 那是所有敌人（含领袖）共用的那条，压它会连带削弱近战与首领轮。

**2026-10-31 追加：后三个回合（R13 / R14 / R15）单独再抬一档，首领池跟着抬（业主「增加 n1-n19，13，14，15 回合的敌人加成」→ 选定「R13 1.20→1.35、R14–15 1.35→1.55」+「首领池一起加」）。**

改的是 `PROTOCOL_LEVEL_ROUND_RAMP` 这张表，不是 19 行表值：R11–12 仍是 1.20，**R13 单独 1.35**（从前它与 R11/R12 同一档），
**R14–15 1.55**（从前 1.35）。因为 k 是作用在「表值 − 1」那一段上的，所以**每一级都跟着变**，等级之间的次序一个字没动；
R1–R12 的 k 一个都没改，于是常规回合与改前逐字节相同。

| N18 有效乘区 | R12（不变） | R13 改前 → 改后 | R14 / R15 改前 → 改后 |
|---|---|---|---|
| 生命 | 2.74 | 2.74 → **2.9575** | 2.9575 → **3.2475** |
| 攻击 | 2.056 | 2.056 → **2.188** | 2.188 → **2.364** |
| 远程攻击 | 1.528 | 1.528 → **1.594** | 1.594 → **1.682** |
| 防御 / 法抗 | 1.264 / 1.228 | → **1.297 / 1.2565** | → **1.341 / 1.2945** |
| 每波数量 | +2 | +2 | +2 |

N19 同理（表值更高，增量的绝对值也更大）：R13 生命 2.872 → **3.106**、攻击 2.128 → **2.269**；R14–15 生命 3.106 →
**3.418**、攻击 2.269 → **2.457**。

首领池（`bossPoolMul`，只在最终攻势 / 隐秘核心生效、**不吃 k**）一并抬一格，否则「R14/15 更硬」在首领轮只剩首领的攻击与
速度，血池一点没动 —— 那是这三个回合里最不该缺席的一个数：

| 级 | 13 | 14 | 15 | 16 | 17 | 18 | 19 |
|---|---|---|---|---|---|---|---|
| 改前 | 1.25 | 1.25 | 1.40 | 1.40 | 1.55 | 1.80 | 1.90 |
| 改后 | **1.35** | **1.35** | **1.50** | **1.50** | **1.70** | **2.00** | **2.10** |

- 13–19 整段一起抬（只抬 13–15 会让 16 比 15 还轻，违反「深潜区每一轴都不回头」那条测试）；1–12 级没有这一列，首领轮
  的血池照旧不被等级放大。
- 难度介绍里那一行也改了：它现在说「第 11 回合起再加强，**第 13–15 回合最重**」，回合号从新常量
  `PROTOCOL_LEVEL_SPIKE_ROUNDS` 现取（那一轮当时还要求四语都翻；语言包自 2026-11-12 冻结，见 docs/I18N.md §5）。
- 读数与后手（同一条命令，`--level` 之外没有别的开关）：
  `node tools/balance.mjs --mode solo --difficulty ABYSS --level 18 --rounds 12,13,14 --samples 4`。
  - 觉得 R14/15 变成纯拖时间：先退 `bossPoolMul` 的那一格（18 级 2.00 → 1.90），**不要**先退 k —— k 同时管 R13 的普通回合。
  - 觉得 R13 太硬（它是最后一个普通回合，硬过头会直接吃掉进首领轮时的 LP）：把 13 的 k 从 1.35 调回 1.28，R14/15 不动。
