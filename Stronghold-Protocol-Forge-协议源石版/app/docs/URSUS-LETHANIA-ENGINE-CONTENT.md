# 【乌萨斯】【莱塔尼亚】引擎内容（非工坊包）

这两条盟约与 15 名新干员现在是**引擎内容**，与【伊比利亚】同一通道（见 `docs/IBERIA-ENGINE-CONTENT.md`）。
数据权威来源是本机客户端解包 `卫戍协议规程_完整解包/卫戍协议规程_本机客户端`（act3autochess / V3_1，客户端 79.2.0），
本作原本停在 act2autochess（23 条盟约），这两条是 act3 的官方盟约，按官方原文搬进来。

## 数据来源（改这里，别改 `data/*.json`）

`tools/act3-bonds.mjs`（新增，约 62 KB）在官方表被消费**之前**注入，由 `tools/custom-ops.mjs` 的
`applyCustomOps` 末尾一次 `applyAct3Bonds(ctx)` 调入（幂等：二次调用返回空数组）。

| 注入的东西 | 落到哪 |
|---|---|
| `ACT3_BONDS`（盟约本体 / `effectDesc` 原文 / `descriptionScaling` / bb） | 赛季表 `bondInfoDict` + `effectInfoDataDict` + `effectBuffInfoDataDict` + `ac.bondInfoDict` |
| `ACT3_NEW_CHESS`（15 名干员的 30 条棋子行） | `charChessDataDict` / `charShopChessDatas` / `chessNormalIdLookupDict` |
| `ACT3_SHARED_CHESS`（5 名已在卡池的干员） | 只给现有棋子行的 `bondIds` 追加新盟约 + 写进新盟约 `chessIdList` |
| `ACT3_GARRISONS`（`garrison_301…315`，每人 `_a/_b` 恰好一条） | `garrisonDataDict` |
| `ACT3_BOND_ENEMIES`（`enemy_9025_aclts`「一个小节」/ `enemy_9026_acltm`「一个乐部」，官方 act3 的**特殊敌人**） | `enemyDb`（属性/天赋/技能/文本）+ `handbook.enemyData`（图鉴名/编号/能力/伤害类型）+ `ac.randomEnemyAttributeDict`（be 系数）→ `data/enemies.json` |

然后 `node tools/build-data.mjs --offline` 生成 `data/*.json`。**没有手改任何 data 文件。**

`tools/build-data.mjs` 与 `tools/_act3probe.mjs` 各改 4 处（两份逐串一致）：import、
`bonds` 计数 `[IBERIA_BOND_ID, ...ACT3_BOND_IDS].length`、可见棋子 `112 + fixed + iberia + act3Visible`、
`buildTokens` 的「盟约召唤物」段。测试侧对应 `test/data.test.js`（5 处断言）、
`test/backups.test.js`（base / PRESET / ownedPool 72→64 / summoners / core 9→11 / tally / legal）、
`test/match/pool.test.js`（tierShares 按 137 可见棋子重算）。

## 计数（`.cache/build-data-report.json`）

`chess=312`（原 282 + 30）· `visibleChess=137`（原 112 + 15 + iberia 的自制 + 放开的地灵）· `bonds=26` · `garrisons=291` ·
`enemies=319`（原 317 + 两条盟约召唤物）· `tokens=26`（两个自造 token 已删，见「召唤物」）。
新棋子 identifier **282–311** 连续，`_b` 的 `chessNormalIdLookupDict` 指回 `_a`。

### 放开隐藏棋子 / 阶位对齐官方 act3（业主 2026-11-11 第三轮）

| 表 | 内容 | 落点 |
|---|---|---|
| `ACT3_UNHIDDEN_VISIBLE` | `chess_char_1_11_a`（地灵）—— 她 act2 是 `isHidden=true`，act3 是【莱塔尼亚】的正常成员 | `charShopChessDatas` + `charChessDataDict` 两处 `isHidden = false`（照【伊比利亚】放开瑰盐的写法）；可见棋子 136 → **137**，`lethaniaShip.visibleMembers` 9 → **10** |
| `ACT3_TIER_OVERRIDES` | 三条：纯烬艾雅法拉 `6 → 5`（官方 act3 `chess_char_5_01_a`）、折桠 `2 → 1`（`chess_char_1_01_a`）、卡涅利安 `4 → 3`（`chess_char_3_02_a`） | 两处 `chessLevel` 改；**id 不改**（前缀与阶不再一致，与引星棘刺 5→6 同一笔取舍）；价格按阶查表：纯烬 4→4、卡涅利安 3→3、**折桠 3 → 2** |
| `ACT3_SHARED_ALIGNMENT` | 4 名共享成员的盟约归属对齐 | chess 行（普通 + 精锐）的 `bondIds` **与**每条相关盟约的 `chessIdList`，两侧一起改（见下表） |

### 共享成员的盟约归属对齐（业主 2026-11-11「以 act3 为准」）

| 干员 | fork（act2） | → act3 | 成员数变化 |
|---|---|---|---|
| 折桠 `chess_char_2_17_a/b` | steadShip + soloShip | **ursusShip + indomShip** | steadShip 11→10、indomShip 9→10、soloShip 不变（她退出、地灵进来） |
| 地灵 `chess_char_1_11_a/b` | miraShip + visiShip | **lethaniaShip + soloShip** | miraShip 14→13、visiShip 9→8 |
| 卡涅利安 `chess_char_4_24_a/b` | sargonShip + deputShip | **lethaniaShip + sargonShip + swiftShip** | deputShip 13→12、swiftShip 不变（锏退出、她进来） |
| 锏 `chess_char_6_19_a/b` | kjeragShip + kazimierzShip + swiftShip | **kazimierzShip + kjeragShip + lethaniaShip** | swiftShip 不变（净 0）、kjerag / kazimierz 不变 |
| 纯烬艾雅法拉 `chess_char_6_20_a/b` | deputShip（+ lethaniaShip） | **不对齐**：act3 给她 `docShip` + lethaniaShip + visiShip，而本仓库没有第 27 条盟约「聚合」 | — |

### 共享成员的特质对齐（业主 2026-11-11 第五轮）

判据：**特质是不是挂在已退出的盟约上**（挂了才算死效果，才换）。

| 干员 | 旧特质（act2） | 结论 |
|---|---|---|
| 折桠 | `garrison_69`「休整期结束时【坚守】+4」 —— `bb.bond = steadShip`，她已退出坚守 ⇒ **死效果** | **换成 act3 的 `garrison_184_a/b`**（`<进入休整期时>转化 2/4 层【乌萨斯】临时层数为固定层数`，effectType `SERVER_CONVERT_TEMP_BOND`） |
| 地灵 | `garrison_25`「获得时自身所属盟约层数 +2」 —— `SERVER_ADD_BOND_CHESS_ALL`，与具体盟约无关 | **保留**（act3 给的是 `garrison_01`「莱塔尼亚圈内击杀 +1/+2」，属换效果而非修死效果，留给业主） |
| 卡涅利安 | `garrison_49`「获得 1 件迅捷作战粮」 —— 物品效果，与盟约无关 | **保留**（act3 的 `garrison_07` 同样发「迅捷作战粮」，物品 id 不同：`chess_item_3_05_e_a` vs `3_04_e_a`，留给业主） |
| 锏 | `garrison_155`（部署/获得时自身盟约 +8，至多 24）+ `garrison_65`（自身所属盟约 +8）—— 都 `bond_self` / 无盟约 | **保留**（与 act3 的「一条 `garrison_232`」有差别，属 act2 原样，不在本轮动） |
| 纯烬艾雅法拉 | 不动（她的盟约归属本来就保留 deput） | — |

`garrison_184` 直接复用官方 id（act2 的 garrisonDataDict 里没有 184，不会撞），与 `garrison_303`（乌啾的
`SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR`「场上每有一名乌萨斯干员转 N 层」）语义不同、effectType 也不同，
所以是两条独立的行，不是重复注入。

⚠ **引擎侧缺口（已转 sim 组）**：`SERVER_CONVERT_TEMP_BOND` 在 `server/sim/content/garrisons/meta.js` 里**没有 handler**
（只有 `…_BY_BOND_CHAR`）。`test/content/garrisons_meta.test.js` 的两条守卫会因此红——
「every SERVER_* effectKey of the data has a registered handler」与「coverage: every SERVER_* garrison id … exercised」，
这是**有意保留的红**（不静默失效）。data 侧计数：distinct effectKey 52 → **53**。

## 盟约本体

| 项 | 乌萨斯 `ursusShip` | 莱塔尼亚 `lethaniaShip` |
|---|---|---|
| 图标 | `icon_ursusShip` | `icon_lethaniaShip` |
| 势力标签 `powerIdList` | `ursus` / `student` | `leithanien` |
| 档位 | 3 / 6（`power_bond_char_cnt` 6） | 3 / 6 |
| identifier / bondOrder | 61 / 61 | 62 / 62 |
| weight | 10（**参与**「本局禁用盟约」抽签） | 10 |
| 成员 | 10 | 10 |

成员（10 名 = 官方 roster；标 ◆ 的是新棋子行，其余是已在卡池的干员、只追加盟约归属）：

- **乌萨斯**：◆烈夏 `char_194_leto`、◆真理 `char_195_glassb`、◆乌啾 `char_4224_turdus`、◆奥尔佳 `char_4245_alga`、
  ◆赫拉格 `char_188_helage`、◆维伊 `char_4226_veen`、◆怒潮凛冬 `char_1051_headb2`、◆冻河 `char_4244_tocka`、
  ◆塔露拉 `char_4247_oxi`、折桠 `char_4207_branch`（现有 `chess_char_2_17_a/b`）
- **莱塔尼亚**：◆折光 `char_499_kaitou`、◆复奏 `char_4031_liesel`、◆车尔尼 `char_4047_pianst`、
  ◆黑键 `char_4046_ebnhlz`、◆艾雅法拉 `char_180_amgoat`、◆薇薇安娜 `char_4098_vvana`、
  地灵 `char_183_skgoat`（`chess_char_1_11_a/b`）、卡涅利安 `char_426_billro`（`chess_char_4_24_a/b`）、
  纯烬艾雅法拉 `char_1016_agoat2`（`chess_char_6_20_a/b`）、锏 `char_4116_blkkgt`（`chess_char_6_19_a/b`）

新干员的棋子 id 形如 `chess_char_<tier>_<7x>_a/_b`（与【伊比利亚】的 `2_20 / 3_90 / 4_60` 号段不冲突）。

## 战斗逻辑

| 文件 | 作用 |
|---|---|
| `server/sim/content/bonds/act3.js` | 两条的入口，逐条隔离异常（第一条错误最后抛出，交给 `content/index.js` 记进 `battle.errors`） |
| `server/sim/content/bonds/ursus.js` | 【乌萨斯】 |
| `server/sim/content/bonds/lethania.js` | 【莱塔尼亚】 |

由 `server/sim/content/bonds.js` 的 `PARTS` 增加一行 `['bonds/act3', act3]` 装载，`core.js`（官方 8 条）未动。
数值全部从 `data/bonds.json` 的 `bb` 读（记录顶层 bb → `env_gbuff_new` 的 bb → 官方 DEFAULTS），照 `iberia.js` 的口径，
改一个数字立刻生效。

**乌萨斯**：①成员攻击力 `atk_base + atk_per_stack×层数`、生命上限 `hp_base + hp_per_stack×层数`（直接乘算桶）；
②成员击倒任意单位 → 给【乌萨斯】叠 `temp_bond_stack_cnt`（二档 `temp_bond_stack_cnt[power]`=4）层**临时层数**；
③二档：成员受到伤害的 `damage_one_minus_base + per×层数`（封顶 `damage_one_minus_max`）不立即结算，转成
`bleed_duration`(10s) 的生命流失，来源被击倒即作废；④二档：成员阻挡敌人期间，该敌人每秒受到
`atk × (atk_scale_base + atk_scale_per_stack×层数)` 的法术伤害（tag `bond:ursus:block`，入口跳过自触发）。

**莱塔尼亚**：①成员**与成员召唤物**攻击力 `atk_base + atk_per_stack×层数`（召唤物按 `ownerUnit` 认成员资格）；
②敌方单位被击倒 → 在死亡位置附近（切比雪夫 2 格，同环按 (row,col) 定序）召唤 `token_lethania_bar`，
场上合计上限 `summon_cnt_max_1`(10)；③二档：召唤时 `big_prob_base + per×层数`（封顶 `big_prob_max`）改召
`token_lethania_ensemble`，乐部在场时成员攻速 +20（撤场即撤 buff），上限提升到 `summon_cnt_max_2`(20)；
我方干员被击倒额外召唤一个小节（不掷 `summon_prob`，仍走 `big_prob`）。

多玩家：临时层数按 pid 存；流失队列整场一条计时器；④的每秒计时器**每名玩家一条**。

### ③ 的档位门槛（唯一判断落点）

官方 `effectDesc` 把「伤害转化生命流失」与「阻挡期每秒法术伤害」都写在
`<在场6名不同的【乌萨斯】干员>` 括号**之内**，①②写在括号之外 ⇒ ③④按**二档**（`tier >= 2` 或
`count >= power_bond_char_cnt`）生效。落在 `ursus.js` 的 `conversionOn()`，要翻只动这一处。

## 干员的 kit

15 名新干员全部有手工 kit，注册在 `server/sim/content/kits/index.js` 的 `KIT_FILES`（**手写数组，不是 glob**，
按 tier 分组追加，别重排；`test/content/kits_layout.test.js` 第 1 条守这份对应关系）。

| 干员 | kit 落点 |
|---|---|
| 烈夏 / 真理 / 乌啾 / 奥尔佳 | `kits/ops/chess_char_{1_70,2_70,3_70,3_71}-*.js`（新写，技能与天赋按官方 `skill_table`） |
| 赫拉格 / 维伊 / 怒潮凛冬 / 冻河 / 塔露拉 | `kits/ops/chess_char_{4_70,4_71,5_70,5_71,6_70}-*.js`（**转发 kit**，指回既有的 `op-helage/op-veen/op-headb2/op-tocka/op-oxi`，一个角色一份实现） |
| 折光 / 复奏 / 车尔尼 / 黑键 / 艾雅法拉 / 薇薇安娜 | `kits/ops/chess_char_{2_71,2_72,3_72,4_72,4_73,5_72}-*.js` |

转发 kit 是必需的：`kitKeyOf` 只对「补位」「自选」两种 def 按 charId 回落，做成店铺棋子后 baseId 变成自己，
三个查找键都命中不了 ⇒ 会静默掉到通用 kit。

## 特质（休整期 / 战斗期）—— 每人恰好一条

官方 act3 的特质 id 与本作 act2 的号段语义不同，**不能直接引用**：`ACT3_GARRISONS` 重编成
`garrison_301…315`（每人 `_a` 普通 / `_b` 精锐），描述与 blackboard 照官方 `V3_1/garrisonDataDict.json` 原文抄。

| 干员 | id | 效果（官方原文摘要） |
|---|---|---|
| 烈夏 | 301 | 战斗开始时已激活【乌萨斯】临时层数 +4/+8 |
| 真理 | 302 | 购买价格为 1 |
| 乌啾 | 303 | 进入休整期时，场上每名【乌萨斯】转化 1/2 层临时层为固定层 |
| 奥尔佳 | 304 | 获得时获得 1/2 件乌萨斯呼吸器 |
| 赫拉格 | 305 | 部署时【乌萨斯】【突袭】+4/+8（每场 ≤12/24） |
| 维伊 | 306 | 【乌萨斯】每 2/1 层，本干员攻速 +1 |
| 怒潮凛冬 | 307 | 【乌萨斯】【奇迹】每 10 层，技力回复 +0.1/+0.2 每秒、攻击力 +1%/+2% |
| 冻河 | 308 | 攻击范围内每有敌人被击倒，【乌萨斯】【迅捷】+1/+2（≤16/32） |
| 塔露拉 | 309 | 【乌萨斯】盟约强化：击倒叠 4/6 层；6 人时 6/8 层 |
| 地灵 | 310 | 休整期结束时【莱塔尼亚】+4/+8 |
| 复奏 | 311 | 本回合首次主动刷新时【莱塔尼亚】【叙拉古】+2/+4（整备区也生效） |
| 车尔尼 | 312 | 获得时获得 1/2 件「莱塔尼亚小鼓」 |
| 黑键 | 313 | 攻击范围内每有敌人被击倒，【莱塔尼亚】【精准】+1/+2（≤8/16） |
| 艾雅法拉 | 314 | 【莱塔尼亚】【奥术】每 2/1 层，技力回复 +0.02 每秒、攻击力 +1% |
| 薇薇安娜 | 315 | 场上其他同盟约干员本回合战斗期叠层上限 +7/+14 |

> 薇薇安娜官方有两条特质（`garrison_152` 触发器 + `garrison_156` 生效体），本作规矩「每人恰好一条」⇒ 取 156。

## 召唤物（官方 act3 的特殊敌人，不是 token）

业主 2026-11-11 第四轮：召唤物表现不对、**不该占格** —— 参照实现里它们本来就是官方 act3 的特殊敌人。
本轮把上一轮的自造 token（`token_lethania_bar` / `token_lethania_ensemble`）整个撤掉，改成
`tools/act3-bonds.mjs` 的 `ACT3_BOND_ENEMIES`：数值与文本照参照实现的数据目录（其 `data/regimen  下的 enemies 表）逐字抄 —— 那是别人的检出，本仓库不带。

| 敌人 | 面板 |
|---|---|
| `enemy_9025_aclts`「一个小节」NORMAL / MELEE | HP 2350 / ATK 450 / DEF 0 / RES 0 / 移动 0.7 / 攻击间隔 3 / **阻挡 1** / 射程 0.5 / 法术 / WALK / 质量 1；天赋 `Bleeding.hp_ratio` 0.1 + `Bleeding.interval` 1（自身缓慢流失生命） |
| `enemy_9026_acltm`「一个乐部」ELITE / RANGED | HP 8500 / ATK 950 / DEF 450 / RES 30 / 移动 0.5 / 攻击间隔 3 / **阻挡 2** / 射程 2.4 / 法术 / WALK / 质量 3；天赋 `Aura.stackStep` 10 + `Aura.base_attack_speed` 20 + `Aura.attack_speed_per_stack` 0 + 同一套 Bleeding；带 `Sk1`（spCost 3，INCREASE_WHEN_ATTACK，maxSp 3） |

两者都**不进** wave / boss / 随机池：`collectEnemyKeys` 把它们的 key 加在 `direct` 快照之后 ⇒
`tokenOnly: true`（与「炎佑」同一条路，联防按 token action 路由），`acTypes` 空、`acType` null、
`notCountInTotal: false`、`summons: []`、`inactiveIn: []`。
`be` / `beFactor` / `attrPower` 由 build 自己的公式算，与参考实现逐值相同：9200 / 0.5 / 4600 与 29380 / 0.5 / 14690。

上限按**小节 + 乐部合计**计数（官方正文只写「场上最多存在 10 个」「上限提升至 20 个」，未区分两者）。

## 盟约正文的「受层数影响」

占位符按 `bb[base] + bb[perStack] × 层数` 解析（`tools/build-data.mjs` 生成 `effectDescParams`，
`public/js/ui/richText.js` 的 `formatBondEffect` 渲染）：

| 盟约 | 占位符 | base | perStack |
|---|---|---|---|
| 乌萨斯 | `{0}` 攻击力 | `atk_base` 0.35 | `atk_per_stack` 0.0075 |
| | `{1}` 生命值 | `hp_base` 0.10 | `hp_per_stack` 0.003 |
| | `{2}` 伤害转化 | `damage_one_minus_base` 0.15 | `damage_one_minus_per_stack` 0.0005（封顶 1.0） |
| | `{3}` 阻挡期每秒 | `atk_scale_base` 0.5 | `atk_scale_per_stack` 0.0025 |
| 莱塔尼亚 | `{0}` 攻击力 | `atk_base` 0.30 | `atk_per_stack` 0.01 |
| | `{1}` 乐部概率 | `big_prob_base` 0.30 | `big_prob_per_stack` 0.001（封顶 1.0） |

bb 用官方十进制（`0.35` / `0.0075` …），不用官方 float32 尾数（`0.3499999940395355`）——数值等价，
可读性优先，与契约表逐键一致。

## 与官方的差异 / [ASSUMED]

1. **临时层数**（乌萨斯）官方没给持续时间 ⇒ 整场战斗有效，**不写进永久层数**（`player.bonds[id].layers` 不动、
   不走层数奖励），战斗结束即清。
2. **召唤物面板**：不再是 [ASSUMED] —— 上一轮的自造 token 已删，改为官方 act3 的两条特殊敌人（见「召唤物」）。
3. **召唤半径** 2 格（切比雪夫），确定性排序。
4. **上限满即不召唤**（不替换、不排队）。
5. **乐部攻速 +20** 官方没有黑板键 ⇒ 从 `effectDesc` 正文正则读，读不到才退回 20。
6. **15 条新棋子一律 `chessType='PRESET'`** + `backupCharId` 指向自身：官方这 15 行里 7 行是 `NORMAL`（带补位干员），
   本作不做补位。代 价是 `backups.json` 不为他们新增单位。
7. **乌啾的 `docShip`（聚合）归属暂不写**：act2 的 23 条盟约里没有「聚合」，硬挂会让 `validateReferences` 报错。
8. 15 名新干员里 8 名 6★ 原本在自选池 ⇒ 进商店池后 `diy.ownedPool` 72 → 64（真实玩法涟漪，测试已重算）。
9. **地灵放开 / 纯烬艾雅法拉 6→5 阶**（第三轮）与**折桠 2→1、卡涅利安 4→3、四名共享成员的盟约归属**
   （第四轮「以 act3 为准」）都已落地，见上面的两张表。纯烬艾雅法拉仍留在 deputShip 上（act3 要她有 `docShip`，
   本仓库没有「聚合」这条盟约）。

## 素材

盟约图标 `public/assets/bond/ursusShip.png`、`lethaniaShip.png`（从解包 `ui/decoded` 的
`[uc]autochesscommon/sprites` 取，像素尺寸与既有 23 个逐张对齐），清单登记在 `data/assets.json` 的 `bonds` 表。
`public/assets/` 是 git-ignored：不进仓库，只在本机生效。

## 特质 handler（引擎侧）

新 id 里有 8 条原本没有战斗侧通道，本轮补上（`server/sim/content/garrisons/*.js` + `bonds/ursus.js` 的入口）：

| effectKey / hook | 用在哪 | 说明 |
|---|---|---|
| `act3autochess_gar_event_battlestart`（新） | 烈夏 301 | 战斗开始调 `ursus.addTempLayers()`；bb `bond_add_as_tmp:1` = 加**临时**层，不进固定层 |
| `ursus.convertTempAtBattleEnd`（`bonds/ursus.js`） | 乌啾 303 | 战斗结束把临时层转固定层，上限 = 在场乌萨斯人数 × bb.count，超出部分保留为临时层 |
| `act1autochess_gar_event_enemykilled_inrange`（新） | 冻河 308 / 黑键 313 | 持有者攻击范围内敌人被击倒 → 按 bb 计数加层，每场上限 16/32、8/16 |
| `act3autochess_gar_effect_bondstackmax`（新） | 薇薇安娜 315 | 抬同玩家、有共同盟约的**其他**干员特质加层实例的 per-battle cap（+7/+14） |
| `act3autochess_gar_effect_ursusexbondcnt`（新） | 塔露拉 309 | 「提升至 N」读作「基础份数 + `ex_bond_cnt`」⇒ 一档 4/6、二档 6/8 |
| `act1autochess_gar_eff_attrByBond`（既有） | 维伊 306 / 怒潮凛冬 307 / 艾雅法拉 314 | `attrMods` 本来就吃 `attack_speed` 与 `sp_recovery_per_sec`，不用改引擎 |
| `act2autochess_gar_event_onstart`（既有） | 赫拉格 305 | 每次部署（含初始）加层，封顶 12/24 |
| `SERVER_ADD_BOND` / `SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT` / `SERVER_GAIN_EQUIP` / `SERVER_CHESS_PRICE`（既有，meta 侧） | 地灵 310 / 复奏 311 / 车尔尼 312 / 奥尔佳 304 / 真理 302 | 休整期与商店侧，已有通道 |

## 召唤物：不占部署位的身体（【莱塔尼亚】小节 / 乐部，2026-11-11 第七轮）

官方 act3 的盟约召唤物不是「部署在某格的棋子」，而是从召唤点**走出来**的身体。引擎里它们走一条自己的通道
（`server/sim/battle/bodies.js`），与干员 / token 的部署位语义分开：

| 项 | 干员 / 普通 token | body-mobile 召唤物 |
|---|---|---|
| 部署占位表 `_occ` | 写（一格一个） | **不写** —— 可以和任何单位同格 |
| 位置推进 | `relocate` / `moveRedeploy`（格到格） | `bodyMove(unit, x, y)`（连续坐标，格坐标同步） |
| 阻挡 | `_checkBlock` 扫 `_occ` | `_checkBlock` 也扫 `_bodies`；`bodyBlock(unit)` 每 tick 按实时坐标判一次 |
| 被挡的敌人 | `blockedBy` / `blocking` | 同一条（索敌、容量释放、隐匿开关都不需要例外） |
| 出场 | `_deploy` | `spawnBody(owner, tokenId, row, col, { def, kit })` |
| 离场 | `_remove` | `_remove` + `bodyRelease(unit)`（注销、清 `_occ`、放掉被挡的敌人） |

判据只有 `unit.bodyMobile`。`test/helpers/battleHarness.js` 的占位表不变量会跳过它（它不拥有任何部署位）。

【莱塔尼亚】的召唤规则不变（击倒触发、射程覆盖、`summon_cnt_max`、`big_prob`），变的只是「怎么在场」：召唤点优先取死亡点
自身那一格（尸体上直接站起来），走位按 `moveSpeed × MOVE_SCALE`（与敌人同一条换算）朝最近敌人推进，走位路径不再被部署位挡住。

### 为什么不是往 `_occ` 里写（参照实现的做法）

参照实现 `bonds/regimen.js` 的 `spawnBondCreature` 直接把召唤物写进 `_occ`、每 0.25 秒改一次格坐标。那条路在本仓库有三种代价：

1. **同格不能共存**：`spawnToken` / `_deploy` 都拒绝「格子上已有活着的部署位占用者」，而官方召唤物就是在尸体上、干员身上生出来的；
2. **部署位被长期占死**：`isReservedTile`、`downOn`、`relocate`、自动再部署全部读 `_occ`，一个召唤物站在那儿就等于那格不能放人；
3. **不变量会炸**：`checkInvariants` 要求「活着的部署盟友是它那格记着的单位」，而召唤物一走动就留下空格的旧记录。

所以第七轮把它拆成两个通道：`_occ` 只记可部署位，`_bodies` 记身体。官方接触半径（`BLOCK_RADIUS_SQ.ground` 0.7071）两边共用，
`_checkBlock` 把两边放在一起比距离选最近者，所以「干员和召唤物同时在敌人旁边」时谁挡都不会变。

### [ASSUMED]

- 召唤点优先死亡点自身那一格：官方没有对「死亡点已被完全占满」给规则，取「尸体上站起来」这个读法；站不住（高台 / 不可站 / 倒地干员）
  才退回半径 2 格内最近的可站低地（同环按 row / col 定序，保证确定性）。
- 走位目标与路径：最近敌人 + 四邻贪心（不由 flow field 驱动），沿用参照实现的择路口径；速度从参照实现的「0.25 秒一格」改成
  `moveSpeed × MOVE_SCALE`（敌人的同一条换算），这样 0.5 速的乐部与 0.7 速的小节在表现上有差别。
## 召唤物 token kit（已被第四轮取代）

`server/sim/content/tokens.js` 的 `plainSummon` / `OWNER_RULED_SUMMONS` 是为上一轮那两个自造 token 写的；
第四轮起它们**不再存在**（data 里只有 26 条 token，且都不需要为这条盟约新增 kit）。
sim 侧生成小节 / 乐部改走 `enemy_9025_aclts` / `enemy_9026_acltm` 这两条 enemy 定义（由 sim-bonds 负责接线）。

## 第 27 条盟约：聚合 `docShip`（业主 2026-11-11 第六轮）

与拉特兰**并存**（业主明确选「并存」，不是替换）。数据全部来自参照实现数据目录里的 bonds 表（同样不在本仓库）。

| 项 | 值 |
|---|---|
| 本体 | `docShip`「聚合」，identifier **25**、bondOrder 2、**isCore false**（⇒ 核心盟约仍是 11 条）、weight 10、bondType REGULAR、powerIdList `[]` |
| 档位 | activeCount **2**、count_threshold_upward、activeParamList `['2']` + bb `power_bond_char_cnt 3` ⇒ thresholds **[2, 3]**（不是 3/6） |
| bb | `heal_per_stack .0012 / heal_base .16 / damage_res_per_stack .0008 / damage_res_base .15 / ep_heal_per_stack .0006 / ep_heal_base .08 / power_bond_char_cnt 3`，bb key `act3autochess_bond_eff_doc` |
| 正文 | desc / effectDesc 官方原文照抄，三个占位符按 heal / ep_heal / damage_res 的 base+perStack 解析 |
| 成员（12） | 纯烬艾雅法拉 `chess_char_6_20`、乌啾 `chess_char_3_70`、流明 `chess_char_6_14`、莎草 `chess_char_2_06`、浊心斯卡蒂 `chess_char_6_04`、波登可 `chess_char_1_13`、瑰盐 `chess_char_4_08`、华法琳 `chess_char_4_26` + 4 名新行（见下） |
| 新棋子行 | 褐果 `chess_char_1_80`（tier1，docShip）、风絮 `chess_char_3_80`（tier3，yanShip+docShip）、夜莺 `chess_char_4_80`（tier4，docShip+emptyShip）、遥 `chess_char_6_80`（tier6，docShip+miraShip）；identifier **312–319**；全部 PRESET、不隐藏 |
| 新特质 | `garrison_316`（风絮，`SERVER_ADD_BOND_METHOD`）· `garrison_317`（遥，`ADD_BOND` + in-range 击杀）· `garrison_318`（夜莺，`SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR`）· `garrison_319`（褐果，`SERVER_ADD_BOND`）；官方 act3 的 36/113/163/115 在 act2 里已被别人占用，故新造 id、原文照抄 |
| 禁用规则 | `data/config.json` 的 `bans`：NORMAL / HARD / ABYSS **core 3 → 6**（核心 11 条里禁 6）+ addon 4；FUNNY 0+1、TRAINING 0+0 不变 |
| 独行 | `soloShip` 的 weight **10 → 0**（`ACT3_BOND_WEIGHTS`，注入层改，不手改 data）⇒ 不参与禁用抽签 |

⚠ **引擎侧缺口（转 sim 组）**：`SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR`（夜莺 318）在 `server/sim/content/garrisons/meta.js`
里没有 handler；`SERVER_CONVERT_TEMP_BOND`（折桠 184）同理。`garrisons_meta.test.js` 的两条守卫因此红（有意保留）。

## 整季切换（act2 → act3）的决策成本（业主问的，未动手）

数据来自本机解包对照（`act2autochess` vs 解包目录的 `V3_1` + `bonds.json`）：

| 维度 | act2（现用） | act3（参照实现） | 代价 |
|---|---|---|---|
| 棋子行 | 266 行 / 133 名 | 310 行 / **155 名** | +44 行、+22 名；只出现在 act3 的干员 **74 名**，只出现在 act2 的 **52 名**（整批换人） |
| **chessId 复用** | — | — | 两季都有的 id 里 **125/128 是「同号换人」**（如 `chess_char_1_01_a` 从 隐现 变成 折桠）⇒ 现有 **236 个 kit 文件**（按 chessId 命名）、`TRIGGER_DEVIATIONS` / `ACTIVE_RANGE_OVER` / 一大批测试的 id 全部要重映射 —— **这是最大的一笔** |
| 盟约条数 | 23 | **26**（含官方 `iberiaShip`） | 我们把 iberia / ursus / lethania 三条手工注入；act3 原生就有 iberiaShip（10 名 / 20 个 chessId）⇒ 自制的那套（`custom-ops.mjs` 的 IBERIA_*）会被官方数据取代，需要整体下线 |
| 盟约差异 | 有 `lateranoShip`（11 名） | **没有 lateranoShip**，新增 `docShip`（聚合，12 名） | 拉特兰的 11 名要重新分配；「聚合」要新接一条盟约（bb / 效果 / 图标 / i18n） |
| 成员搬家 | — | — | 22 条常规盟约**全员重排**：deputShip 11→9（退 11 进 9）、soloShip 6→3、arcaneShip 10→14、steadShip 10→13、preciShip 12→12（退 8 进 8）、swiftShip 12→12（退 9 进 9）…… |
| 阶位 | — | — | 共有干员里 **43 名改变阶位**（如 流明 6→4、艾雅法拉 6→5、史尔特尔 5→6），价格 / 池占比 / 每阶分布全要重算 |
| 现有自制内容 | — | — | 塔露拉 / 冻河 在 act3 **原生就有**（`chess_char_6_16_a` / `5_25_a`）⇒ `tools/extra-operators.mjs` 的注入可退役；结城理 / 丰川祥子 / 国度 **act3 没有** ⇒ 作为「固定干员」的自制行要继续保留 |
| 测试面 | — | — | `test/data.test.js`（chess / bonds / garrison effectKey / 每阶分布 / ownedPool / 逐 id 抽查）、`test/backups.test.js`（base 133 → 155、PRESET/NORMAL 分布、stand-in 17 名）、`test/match/pool.test.js`（tierShares）、`test/content/garrisons_*.test.js`、所有 `op_*` / `chess_char_*` / `kits_*`（按 id 命名） |

**结论**：不是「换一张表」的量级 —— 真正的成本在 **chessId 全线重映射**（236 个 kit + 大量按 id 写死的测试与文档），
以及 iberia 自制套件退役 + 新增「聚合」。建议按「整季切换」单独立项，而不是继续一条条对齐。

## 已知缺口

- ~~地灵隐藏~~ **已收**（第三轮：`ACT3_UNHIDDEN_VISIBLE`，可见 137 / `visibleMembers` 10）。
- ~~召唤物面板是 [ASSUMED]~~ **已收**（第四轮：换成官方 act3 的特殊敌人 `enemy_9025_aclts` / `enemy_9026_acltm`）。
- 本检出的 golden 语料目录不存在（`docs/history/0.3.3.md` §40.5 记过同一条），`npm run golden`（`tools/golden.mjs`）在这里跑不起来；golden 语料需要在带它的检出上
  `npm run golden:update`（新棋子进场会有场景位移，按仓库规矩由业主决定是否更新）。
- 8 名新 6★ 做成店铺棋子后，它们原本的 `test/content/op_*.test.js`（自选档位路线）不再适用，已改为店铺棋子路线
  （见 `test/content/chess_char_<id>-*.test.js`）。
