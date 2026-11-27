# 【伊比利亚】引擎内容（非工坊包）

这条盟约与 10 名干员现在是**引擎内容**，不再是 `workshop/` 下的包。

> **2026-11-11 第七轮：伊比利亚改用官方 act3 版。** 盟约本体 / 文本 / 黑板现在由
> `tools/act3-bonds.mjs` 的 `ACT3_IBERIA` 写入（identifier **9**、阈值 **[3,6]**、
> bb 十键 `dot_atk_scale_base .11 / dot_atk_scale_per_stack .0006 / dot_duration 10 / prob_base .2 /
> prob_per_stack 0 / power_bond_char_cnt 6 / range_radius 1.7 / atk_scale 3` + 速度三键
> `act3autochess_bond_eff_iberia[enemy][speed].{speed_duration 10, move_speed -.04, max_stack_cnt 20}`）；
> 成员的**次要盟约**与**特质**也按 act3（`ACT3_IBERIA_MEMBERS` / `ACT3_IBERIA_GARRISONS`，特质新号段 320…341）。
> `tools/custom-ops.mjs` 里那套自制注入由 `ACT3_OWNS_IBERIA` **关掉**（官方优先，不同时写同一个 id）；
> 它仍然负责 6 条自制棋子行（蓝毒 / 海沫 / 旅骨 / 温蒂 / 艾丽妮 / 棘刺）、阶位覆盖与放开瑰盐。
> 自造的 6 条特质 `garrison_162…167` 与 4 个 `custom_iberia_*` effectKey 因此**不再被引用**（handler 仍在 sim 里，未删）。

下面是这一轮之前的记录，除「数据来源」外仍然有效。

## 数据来源（改这里，别改 `data/*.json`）

`tools/custom-ops.mjs` 在官方表被消费**之前**注入三处结构：

| 注入的东西 | 落到哪 |
|---|---|
| `IBERIA_BOND_ID` / `IBERIA_BOND_BB` / 盟约文本 | 赛季表 `bondInfoDict` + `effectInfoDataDict` + `effectBuffInfoDataDict` |
| `IBERIA_CHESS`（6 名干员的 12 条棋子行） | `charChessDataDict` / `charShopChessDatas` / `chessNormalIdLookupDict` |
| `CUSTOM_GARRISONS`（8 条特质） | `garrisonDataDict` |

然后 `node tools/build-data.mjs --offline` 生成 `data/*.json`。

## 战斗逻辑

`server/sim/content/bonds/iberia.js`，由 `server/sim/content/bonds.js` 的 `PARTS` 装载，
与官方 23 条同一条通道。数值全部从 `data/bonds.json` 的 `bb` 读 —— 改数据即生效。

## 干员的 kit

| 干员 | kit 落点 |
|---|---|
| 蓝毒 / 海沫 / 旅骨 | `kits/ops/chess_char_{2_20,3_90,3_91}-*.js`（从工坊 kit 迁入，包成官方契约） |
| 温蒂 / 艾丽妮 / 棘刺 | `kits/ops/chess_char_{4_60,5_60,5_61}-*.js`（**转发 kit**，指向他们原有的官方 kit） |

> 转发 kit 是必需的：`kitKeyOf` 只对「补位」「自选」两种 def 按 charId 回落；
> 这三人做成店铺棋子后 baseId 变成自己，三个查找键都命中不了 ⇒ 会静默掉到通用 kit。

## 特质 —— 每人**恰好一条**

引擎的 `eventTypeIcon` 就是那几种标志：`icon_battle`(⚔️ 作战能力) / `icon_gold`(整备能力) /
`icon_bond`(♾ 叠加) / `icon_support`(✦ 特异化)。

| 干员 | 阶 | 标志 | 机制 |
|---|---|---|---|
| 深靛 | 1 | ♾ | 官方 `garrison_25_a`：获得时自身盟约 +2 层 |
| 蓝毒 | 2 | ⚔️ | `attrByBond`：每 3 层【伊比利亚】攻速 +1/+2 |
| 海沫 | 3 | ♾ | `SERVER_ADD_BOND_DISTINCT_TIER`：休整期结束时，场上每有 1 名**不同阶**的【伊比利亚】干员，层数 +3 |
| 旅骨 | 3 | ⚔️ | `attrByBond`：每 5 层攻击 +2%/+4% |
| 瑰盐 | 2 | ✦ | 官方 `garrison_82_a`：售出时触发队友的「休整期结束时」特质 |
| 温蒂 | 4 | ♾ | `custom_iberia_ally_skill_gain`：周围 4 格的干员开启技能时，自身已激活盟约 +1 层（每场 ≤30） |
| 引星棘刺 | 6 | ♾ | 官方 `garrison_79_a`：休整期结束时自身与身前一格 +4 层 |
| 艾丽妮 | 5 | ⚔️ | `custom_iberia_sp_on_kill`：周围 12 格每有一名敌人被击倒，自身回复 3 点技力 |
| 棘刺 | 5 | ♾ | `SERVER_ADD_BOND_BOARD_PRICE`：休整期结束时按场上所有干员**购买价格**之和加层（每回合 ≤12） |
| 流明 | 6 | ♾ | 官方 `garrison_57_a`：休整期结束时整备区每名干员 +2 层 |

四处**自制 effectKey**（官方数据里没有，引擎侧各有 handler）：

| effectKey | 实现位置 | 用途 |
|---|---|---|
| `custom_iberia_sp_on_kill` | `garrisons/battle.js` | 艾丽妮：击倒回技力 |
| `custom_iberia_ally_skill_gain` | `garrisons/battle.js` | 温蒂：周围 4 格干员开技能时给自己加层 |
| `SERVER_ADD_BOND_DISTINCT_TIER` | `garrisons/meta.js` | 海沫：按不同阶计数加层 |
| `SERVER_ADD_BOND_BOARD_PRICE` | `garrisons/meta.js` | 棘刺：按购买价格之和加层 |

**精英与普通各一条，不重复**：精锐行挂 `_b`，普通行挂 `_a`。挂载时先把这一对都从
`garrisonIds` 里清掉再挂（build-data 的升级链会把普通行的 `_a` 带到精锐行，直接 push 会变成两条）。

### 两条 [ASSUMED] 的读法

1. **「周围 N 格」**统一按**曼哈顿距离**读，且不含自身：
   - 「周围 4 格」（温蒂）= 距离 1，正交四邻，正好 4 格；
   - 「周围 12 格」（艾丽妮）= 距离 2 以内，`|dr|+|dc| = 1` 有 4 格 + `= 2` 有 8 格 = 12 格。
   切比雪夫半径 2 是 24 格，对不上 12，所以这套读法是唯一能同时对上 4 与 12 的。
2. **「购买价格」**（棘刺）读 chess 记录的 `price` = 经济表 `chessPrice[tier]`，
   随阶变化 **1:2 / 2:3 / 3:3 / 4:3 / 5:4 / 6:4**。别用 `sellPrice` —— 本作 `chessSell` 每阶都是 1，
   用那个会让这条退化成「场上人数」。实物：4 名干员时 低阶合计 10 → 10 层，高阶合计 16 → 截到 12 层。

## 盟约正文的「受层数影响」

`effectDesc` 里的 `{i:fmt}` 占位符按 **`bb[descParamBaseList[i]] + bb[descParamPerStackList[i]] × 层数`** 解析
（`tools/build-data.mjs` 生成 `effectDescParams`，`public/js/ui/richText.js` 的 `formatBondEffect` 渲染）。

| 占位符 | base | perStack | 结果 |
|---|---|---|---|
| `{0}` 持续伤害比例 | `dot_per_stack` 0.10 | `dot_per_layer` 0.005 | 0 层 10% / 10 层 15% / 65 层 43% |
| `{1}` 弹射概率 | `bounce_prob` 0.30 | — | 固定 30% |
| `{2}` 弹射倍率 | `bounce_atk_scale` 3.0 | — | 固定 300% |

⚠ 早先 `descParamPerStackList` 写成 `[null, null, null]`，正文就永远显示 10% —— 业主 2026-11-07
在 65 层时发现。战斗侧 `bonds/iberia.js` 的 `dotRatio` 用的是同一公式，所以两边一致。

## 会被「本局禁用盟约」抽中

`iberiaShip.weight = 10`，与官方 19 条常规盟约同权，**参与**每局开局的禁用抽签
（业主 2026-11-07 指定；早先写的 `weight: 0` 会让它永远不可禁，像 投资人 / 调和 / 协防干员 / 绝技 那 4 条）。

- 判定点：`server/match/pool.js` 的 `drawDisabledBonds` 只收 `weight > 0` 的盟约。
- 实测（normal 难度，500 次抽签）：被禁 **33.4%** —— 核心盟约 9 条里抽 3 条，正好 1/3。
- 被禁时，**只有盟约全被禁的干员**才会进禁用名单（`bonds.every(off.has)`）：
  海沫 / 旅骨 / 艾丽妮这类只有【伊比利亚】一条的会一起被禁；瑰盐、温蒂、引星棘刺、流明
  因为还有别的盟约而保留。

## 额外挂的官方盟约

自制棋子除了【伊比利亚】还各挂一条官方盟约（单一来源：`custom-ops.mjs` 的 `EXTRA_BOND_MEMBERS`）：

| 干员 | 额外盟约 |
|---|---|
| 棘刺 | `arcaneShip` 奥术 |
| 温蒂 | `skillfulShip` 灵巧 |
| 蓝毒 | `preciShip` 精准 |

只改 chess 的 `bondIds` 不够 —— 目标盟约的 `chessIdList` 也要收他们，否则
build-data 的「每条 chess 的 bonds 都能在 members 里找到」会报错，界面也显示成无成员。

## 改阶的官方棋子

引星棘刺被改成 **6 阶**（业主指定）。他是官方棋子，**id 不能改** —— kit 按 `chess_char_5_15_a`
注册，改 id 会掉到通用 kit。所以只改 `chessLevel`，代价是 **id 的数字段（5）与实际阶（6）不一致**；
全库唯一的例外，记在这里。

单一来源：`tools/custom-ops.mjs` 的 `IBERIA_TIER_OVERRIDES`，注入与测试都读它。

## 素材

头像 / 立绘 / spine 在 `public/assets/`（git-ignored），清单登记在 `data/assets.json`：
盟约图标 `/assets/bond/iberiaShip.png`、三名新干员的 `chars` 条目、6 个技能图标。
