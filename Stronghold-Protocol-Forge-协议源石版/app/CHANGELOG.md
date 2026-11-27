# 更新记录

**这一份 = 索引 + 最近 8 节；更早的按大版本分卷在 [`docs/changelog/`](docs/changelog/)。**

切点**由公告定，不由体积定**：`server/notices.js` 的 `engineAnnouncements` 从**本文件**生成游戏内公告 ——
它认「`## <版本> — <日期>`」的节、取**前 8 条**能展示的，所以**顶层留的节数就是公告的条数**。实测（当前解析器）：
留 1 节 → 1 条公告、留 7 节 → 7 条、**留 8 节 → 8 条**（上限就是 8）；**再往下切就静默少发公告**，
所以顶层至少要有 8 节。`0.16.0` 那一节是已发布事实，**原样留在原位、一字不改**。

---

## 0.19.70 — 2026-11-28

**93 个只有本机客户端才有模型的敌人，清单里没写 `spineLocal` —— 敌人照常刷出来，画面上什么都没有。**

| 症状 | 根因 |
|---|---|
| 「敌人模型有的没了」 | `data/assets.json` 里这 93 条敌人既没有 web `spine`、也没有 `spineLocal`，`assets.spineEntry()` 段段落空返回 `null` |

### 为什么会长成这样

`spineLocal` 只在**整份** `node tools/fetch-assets.mjs` 重建时由 `tools/assets/plan.mjs enemies[]` 写出。
这台机器从不做那次重建（它会把没有解包素材的 600 多个条目判为丢失，于是保留旧清单）。0.19.68 / 0.19.69
都是**增量**出包（`asset-aliases` 只补图标与别名），于是每次发版都是「元数据有、清单没有」：

| 事实 | 数量 |
|---|---|
| `tools/assets/local-enemy-spines.json` 里的模型元数据 | 167 |
| `data/local-assets.json` 里 `spine/enemy/<id>` group | 167 |
| 磁盘 `public/assets/local/spine/enemy/<id>/` 三个文件 | 167 个目录全齐 |
| `data/assets.json` 里真的写了 `spineLocal` 的 | **67**（修前） |

缺的 93 条正好是第二、三批解包出来的模型 —— 两个文件都对得上，只有清单那一行引用没写。

### 修法

`tools/asset-aliases.mjs` 新增 `fillEnemySpineLocal`：按 `plan.mjs` 逐字一致的形状
（`{ group: 'spine/enemy/<id>', ...meta }`）把元数据补进 `enemies[id].spineLocal`。三条判据：

1. 本季清单里**有**这个敌人（撤下的不补）；
2. 清单里**还没有** `spineLocal`（已有的一个字节不动）；
3. `data/local-assets.json` 里**真的登记了** `spine/enemy/<id>` 那个 group —— 否则补进去也是指向空处。

已接进 `--check`、早退守卫、`--dry-run` 与写回四条路径，幂等。

### 验证

- 实测写入 **93 条**，`spineLocal` 从 67 → **160**；`enemies` 以外**没有任何键变化**；
- 全表 411 个敌人里，仍解析不出模型且没有图标的：修前 **92** → 修后 **1**
  （`enemy_9016_acstmr`，磁盘与元数据里本来就没有这个模型，只有图标）；
- `test/ui/enemyModelCoverage.test.js`（新，3 条）：每个敌人要么解析出模型、要么有图标；
  元数据里有的必须在清单里；`spineLocal` 指向的文件必须真的在盘上 —— 拿修前的数据回放会红；
- `node tools/asset-aliases.mjs --check` 退出 0。

---

## 0.19.69 — 2026-11-24

**两处「数据里没有这一条，界面上就少一块」：选择自编的一屏排版，与阿米娅的普通形态素材。**

| 症状（业主报的） | 根因 | 落点 |
|---|---|---|
| 选择自编「干员显示不全」：5 阶挤在右半边、6 阶整排被页脚压掉 | 整屏借用了 `briefing.css` 给「确认本局信息」的**两栏**网格 | §47.1 |
| 阿米娅的素材不见了（非精锐那一行画成首字占位） | 她只有 E2 一张图，而清单里普通档的两个字段是空的 | §47.2 |

两处都不是「文件丢了」，是**解析到了没有东西的那一格**：前者被 CSS 的匿名网格推到第 2 行，
后者 `chars[<charId>].portrait` / `.avatar` 为空时解析链返回 `null`、调用方画占位。
两个失败模式都**不报错**，所以只能靠断言钉住。

### 选择自编不再借用 briefing 的两栏网格

`briefing.css` 的 `.brief__main` 是 `grid-template-columns: 6.2rem 1fr` —— 那是「确认本局信息」的左右两栏
（敌方领袖 / 特训敌人在左，本局信息在右）。选择自编只有一条名册列表，套上去以后浏览器按匿名网格排：

1. 第 1 个子元素（那行说明文字）占第 1 栏 ⇒ **5 阶被推进第 2 栏**；
2. 第 2 个子元素（5 阶那一节）占第 2 栏 ⇒ **6 阶落到第 2 行**；
3. `.screen` 是 `overflow: hidden`，`.brief__main` 自己**没有** `overflow` ⇒ 第 2 行既没有滚动条也没有高度，
   被页脚整排压住。

本屏于是有自己的 `.diy-check__main`：单列 `flex` + `flex: 1; min-height: 0; overflow: auto`。
卡片尺码从写死的 `148px` 改成 `minmax(max(1.05rem, 148px), 1.6rem)`：跟着设计根放大、手机上保住地板、
6 阶只有两张时也不会被 `1fr` 拉成一屏宽。阶头计数也不再 `margin-left: auto` 贴到整栏最右（卡片是定尺左对齐的，
`auto` 会把「2/2」甩到离卡片一整屏远的地方）。

### 只有 E2 一张图的干员：普通档指向同一张

act3 的阿米娅（`char_1037_amiya3`，咒愈师）在官方资源里**只发了一套**：`char/portrait/char_1037_amiya3_2.png`
与 `char/avatar/char_1037_amiya3_2.png`，没有 `_1` / 无后缀那两张。而 `tools/build-data.mjs` 给**非精锐**棋子
写的 id 对每个干员一视同仁（`avatar: ${shop.charId}` / `portrait: ${shop.charId}_1`）。

于是 `chess_char_5_86_a`（`visible: true`，商店真的会出这一行）指向两个清单里不存在的键，
`portraitEntry` 返回 `null`，卡面画成首字占位；精锐那一行 `_2` 走后缀分支，一直是好的 ——
症状就是「一半有、一半没有」。

`tools/asset-aliases.mjs` 本来负责「盘上有图就补进清单」，漏掉她两次：只处理**清单里还没有**的干员
（她在），且按文件名逐格填（没有 `_1` 的那一格就留空）。新增的 `fillEliteOnlyArt` 补的就是这一格：
**只在她确实缺普通档、且 E2 那张在盘上时**，把 E2 的 URL 写进普通档。官方 216 位两档齐全的干员一个字节不动
（实测整份清单只有她这一条变化）。

### 验证

- `test/ui/diyCheckLayout.test.js`（新，3 条）：本屏用自己的单列容器、容器自己滚动、卡片有像素下限且不被 `1fr` 拉宽；
- `test/ui/chessArtCoverage.test.js`（新，4 条）：每个棋子的立绘与头像都必须解析到**盘上真有**的文件 ——
  指向 404 的清单与没有清单在屏幕上完全一样，所以判据取「文件存在」而不是「清单里有这一条」；
- 两份测试都拿改前的数据 / 代码回放过：会红，不是事后补的绿灯；
- 真浏览器（Edge / CDP）在 2560×1440、1280×720、1024×600、844×390 四档量过：`main` 的底边正好等于页脚顶边，
  滚到底**没有一张卡被页脚盖住**；
- `node tools/asset-aliases.mjs --check` 退出 0（幂等）。

---

## 0.19.68 — 2026-11-22

**act3 剩下的 6 条 `effectKey` 一次补齐 —— 战斗侧那一批。**（0.19.65 补涤火杰西卡、0.19.66 补极光，都是备战侧。）

### 这轮补的是什么

`tools/act3-yg.mjs` 引进的 act3 特质里，6 个 effectKey 只有数据、没有实现，registry 查不到 ⇒ dispatcher 静默跳过：

| effectKey | 拥有者 | 文案 |
|---|---|---|
| `act3autochess_gar_effect_minus_respawn` | 历阵锐枪芬 171 / 远牙 368 | 整备区再部署时间 -30%/-60% ／ 范围内及整备区 -3/-6 秒 |
| `act3autochess_gar_effect_switchcharinhand[trigger]` | 历阵锐枪芬 224 | 召唤整备区一名【卡西米尔】干员 |
| `act3autochess_gar_event_enemy_epbreak_inrange` | 余 350 / 烛煌 351 | 敌人在范围内触发元素损伤爆发 → 盟约层数 +1/+2 |
| `act3autochess_gar_effect_switchhand_triggergar` | 耀骑士临光 358 | 被击倒时召唤【卡西米尔】【突袭】干员，自身与被召唤者各 +6/+12 |
| `act3autochess_gar_effect_ex_bond_cnt` | 阿米娅 416 发给身前一格，落成 417 | 卫戍能力或装备加层时每次额外 +1/+2（不受上限影响） |
| `NONE` | 星极 399 | 「只需两名即可合成精锐」—— 备战侧，已在 `config.economy.mergeCountOverrides` |

### 两条通道

这批记录原先被当成「全靠 effectKey 派发」是错的，它们其实是**两条通道**：

**① 配对通道（`garrison_trigger_buff`）**。170 / 223 的 `bbStr` 带两个键：

```
garrison_trigger_buff_key            = 'act3autochess_gar_effect_minus_respawn'
garrison_trigger_buff_garrison_key   = 'garrison_171_a'
```

被指向的那条（171 / 224）**不在 install 时生效**，只在 170 / 223 被击倒的那一刻跑一次。新增 `TRIGGERED`
表 + `runPaired()`：`act1autochess_gar_event_selfdead` 的 `death` 钩子在 `fireGain` 之后调 `runPaired`。

**② 独立被动**。远牙 368、余 350、烛煌 351、耀骑士临光 358、阿米娅 417 都是装上就持续生效，直接在 `INSTALLERS` 里实现。

为什么不能靠 key 区分这两类：`minus_respawn` 同时被 171（配对）和 368（常驻）用。靠「有没有被谁当成
`garrison_trigger_buff_garrison_key` 指过」来分（`pairTargetIds`）—— 这是数据自己的信息，不是猜的。

### 三条踩到的坑（实测修掉的）

1. **重复触发把削减吃两遍。** `death` 与 `deploy` 都重算 `respawnAt`，第一版用 `persist.redeployMul *= mul` 与
   `respawnAt -= v`，于是 -30% 变成 -51%、-3 秒变成 -6 秒。改成**幂等**：倍率走 `Math.min`，秒数折成倍率后
   用 `clampRespawnAt()` 把那条计时器夹到新倍率（`min`，只收紧不收松）。实测 -30% → 14 s（20 × 0.7）、
   -3 秒 → 17 s（20 − 3），不是 14 s。
2. **倍率被写了两处。** 引擎的公式是 `base × persist.redeployMul × s.redeployMul`（`battle/deploy.js` 与
   `battle/lifecycle.js`）。又写 `persist` 又挂 `passiveBuff` 就是乘两遍。只写 `persist`（它跨死亡保留，
   正是「下一次倒地的再部署时间」要的那一份）。
3. **「整备区」不能按 `!onField` 判。** install 跑在双方上台之前，那时所有人都还没部署 —— 第一版把整支队伍当
   整备区砍了一遍（远牙的光环在开场就给所有人写了 0.85）。加了 `deploySeq > 0 && !alive` 这个条件：
   真正的「整备区 / 等再部署」是**打过一场、现在不在场上**的人。

### 「整备区」的口径 [ASSUMED]

这一场里没有「卡在整备区的单位」—— 整备区条目只是 `players[].reserve` 里的数据，没有实例、没有再部署计时器。
全树唯一「有再部署时间」且不在场上的人，就是被打倒、正等着再部署的那些。所以 `bb.use_to_hand` 按
「本方 `deploySeq > 0` 且当前不在场上」实现。这是引擎能给「当前再部署时间」找到的唯一指称。

### 召唤走的是引擎自己的通道

`summonReserve()` 调 `battle.spawnFromReserve`（与【消解空间】、【卡西米尔】6 人档同一条），落点由引擎按确定性
顺序挑格子。候选按 `switch_bond_id` 筛（224 是卡西米尔，358 是卡西米尔/突袭，两者**任一**即算 —— 文案是并列的
两个方括号），**最右侧优先**；召过就从 `reserve` 里 `splice` 掉（否则同一份条目会被召出第二个同 uid 的单位）。

### 阿米娅 417 为什么写成 `layerGain` 钩子

`support.gainLayers` 先按 per-battle cap 把 `k` 夹好、记账 `used += k`，**然后**才调 `battle.addLayers` 触发
`layerGain`。所以在钩子里加进 `ctx.n` 的那几层天然不进 `used` —— 「不受叠层上限影响」由结构保证，不需要另写豁免
（魔王 garrison_86 的 `extra_cnt` 走同一条通道）。只对 `reason` 为 `garrison` / `item` 的加层生效：文案限定
「通过卫戍能力或装备」，盟约换算（`band` / `bond`）、策略与海克斯（`choice` / `hex`）不算。

### 测试

- 新增 `test/content/garrison_act3_pairing.test.js`（**10 条**）：数据面（六条 key + 两对配对键互相指得对 + 星极两份合成）／
  171 配对 -30%·-60% 且幂等 ／ 224 最右侧优先召唤 ／ 224 无人可召时什么都不做 ／ 368 光环 -3/-6 秒且计时器不吃两遍 ／
  368 范围外不受影响 ／ 350·351 元素爆发加层 ／ 350 的 x-4 范围边界 ／ 358 击倒召唤且双方各 +6 ／ 417 每次额外 +1。
- `test/content/garrisons_battle.test.js` 的那条「配对特质是惰性的」跟着改写：现在它们**有实现**，
  但「单独装上不产生层数」这个性质仍然成立（配对通道），断言保留、措辞改了。
- `test/golden/*.json` 重算：`roster-015` / `roster-016`、`bond-kazimierzShip-high`、`boss-boss_7-pair`
  以及 `matches` 的若干场景 —— 这批特质第一次真的生效，卡西米尔 / 整备区相关局面的时间轴全部前移。
- `node --test test/golden.test.js` **9/9**。
- `garrisons_battle.test.js` + `garrisons_meta.test.js`：基线 37 红 → 现在 **32 红**（这轮修掉 5 条，
  没有一条新增的红）。剩下的红是既有数据漂移（投资人倍率、价格折扣、pool 计数…），与本轮无关。

### 至此

`data/garrisons.json` 里 **59 个 effectKey 全部有实现**，包括所有 `SERVER_*`（34 个）与所有 act3 加成。
`garrisons_meta.test.js` 的「every SERVER_* effectKey of the data has a registered handler」自 0.19.66 起为绿。

---
## 0.19.67 — 2026-11-22

**两张协议源石按业主口径改：锻炉改发涤火杰西卡；孤注一掷多给 4 块钱。**

### 锻炉：发的干员从「薄绿 + 洛洛」改成「涤火杰西卡」

- **业主 2026-11-22「协议源石锻炉发的干员改成涤火杰西卡」**。卡面那句「获得时立即获得干员【薄绿】与【洛洛】」整句换成
  单发的【涤火杰西卡】—— 不是加一个人、也不是替换其中一个，原来是**两名**，现在是**一名**。
- **数据**：`tools/hextech/roster.mjs` 的 `hex_forge.effect.onPick.chess.ids` 从
  `['chess_char_3_08_a', 'chess_char_2_10_a']`（薄绿、洛洛）改成 `['chess_char_4_84_a']`。`chess.ids` 是「点名几个就发几个」
  的形式（`applySpec` 在 `server/sim/content/hextech.js`），所以两个 id 一起换，不是只换显示名 —— 数据按 id 认人。
- **卡面文本**同步（`desc` 与 `public/i18n/en.json` 的 msgid 都是原文当键，键跟着改；EN：`On pickup, gain Jessica the Liberated.`）。
- **没动的**：`requiresBond: 'victoriaShip'`（仍然是只在【维多利亚】激活时抽得到）、`effect.forge` 的【百变】融合半段、
  装备 `chess_item_9_97_e_a`。涤火杰西卡本身也带 `victoriaShip`（外加 `steadShip`），与专属池的口径一致。
- **一处副作用照旧**：薄绿早在 2026-11-16 就被业主整卡下线（`visible: false`、`bonds` 清空，`tools/act3-yg.mjs` 的
  `YG_VICTORIA.retire`），所以这张卡此前发出来的薄绿本来就是一张**商店买不到的隐藏牌**；本轮连同洛洛一起不再随卡发放。

### 孤注一掷：获得时立即得到 4 资金

- **业主 2026-11-22「协议源石孤注一掷增加效果获得4块钱」**。卡面加一笔「获得时」的钱，**只加不换**：
  原本的四回合 +200% 攻击力一字不动。
- **数据**：`effect` 增加 `onPick: { funds: 4 }`，与【战备津贴】同一种写法（`applySpec` 的 `isPos(spec.funds)` →
  `ctx.addFunds(4, 'hex')`）。因此这笔钱走协议源石通道，**不占** n19 的一回合获得上限（`player/economy.js`
  `_hexFundsExempt` 认 `hex` 前缀），与业主 2026-11-01「海克斯提供的钱不计入 n19 的 30 块上限」同一条。
- **时机**：`onHexPick`，即拿到卡的那一刻；【复制】/ 策略「管理员」的第二次 ref 会再结算一次 `onPick`，与
  战备津贴的既有口径一致。
- **没动的**：`battleForRounds { rounds: 4, battle: { atkPct: 200 } }`、`addHexRef` 写下的 `expireRound`。

### 测试

- `test/content/hextech.test.js`：锻炉的 `chess.ids` 断言改为 `['chess_char_4_84_a']`（并把 4_84 加进「id 能在 data 里解析」
  的那一组）；孤注一掷的那条改成同时断言 `effect.onPick = { funds: 4 }` 与卡面开头那句话。
- `test/match/hex-exclusive.test.js`：锻炉的用例改为「获得涤火杰西卡、不再有薄绿与洛洛」（走真实 `applyHex`）。
- `test/match/hextech.test.js` 里 3 条与本轮无关的既有失败（升级刷新 / 圣约回响 / 盟约获得）在**改动前**的红线上就红，
  本轮未触碰它们的代码面。

---
## 0.19.66 — 2026-11-21

**极光也中了同一个病：`SERVER_ADD_BOND_UPGRADE_LAYER` 只有数据、没有实现。**（0.19.65 修的是涤火杰西卡那条。）

### 根因

极光 `chess_char_3_85` 的两条棋子行各挂 `garrison_415_a` / `415_b`：

```
<获得时>【谢拉格】层数+{showtag_value_1}（每次触发后升级，至多叠加12层）
```

`effectKey` 是 `SERVER_ADD_BOND_UPGRADE_LAYER`。与 garrison_413 一模一样的形态：`tools/act3-yg.mjs` 只登记了
数据侧（`YG_GARRISONS` 有 blackboard、`YG_NEW_EFFECT_KEYS` 也有这个键），`server/sim/content/garrisons/meta.js`
里没有对应 handler ⇒ registry 查不到 ⇒ `effectsMeta.js _garrisons` 的 `if (!h || …) continue;` 直接跳过 ⇒
**特质静默什么也不做**。

### 实现

`meta.js` 新增 `H.SERVER_ADD_BOND_UPGRADE_LAYER`，阶梯照数据读（不写死）：

| 键 | 值 | 含义 |
|---|---|---|
| `bbStr.bond` | `kjeragShip` | 加到【谢拉格】 |
| `bb.count` | 1 | 第 1 次触发给几层 |
| `bb.delta_count` | 1 | 每升一级多给几层 |
| `bb.max_count` | 11 | 最高等级**索引** ⇒ 单次发放上限 = 1 + 11 = **12 层** |
| `bb.n` | 缺省 1 | 升一级要触发几次（极光记录里没有这个键，desc 写的是「**每次**触发后升级」；忍冬 389 显式写 `n=2` 且 desc 写「触发2次后升级」，两者对得上）|

三条口径：

1. **阶梯住玩家级计数器**（`ctx.incCounter`，键 `gar:addBondUpgrade:garrison_415`）：desc 的「至多叠加12层」
   要和 `count=1` 一起成立，阶梯就必须跨「同名的多次获得」累计 —— 逐棋子的话每一份新极光都从 0 级开始，永远只给 1 层；
2. **键抹掉 `_a` / `_b`**：普通与精锐是同一个人的同一条特质，共用一条阶梯。不抹的话「3 份普通合出精锐」那一步
   会另起一条从 0 级开始的阶梯，玩家看到的加成会突然掉回 1 层（这正是第一版实测踩到的：`1,2,1,3,4`）；
3. **`requireActive` 为 false**：desc 只写「【谢拉格】层数+」，没有「已激活」三个字，与 `SERVER_ADD_BOND` 同一条读法。

### 实测（逐次获得 14 份普通极光）

```
每次加成：1 2 3 4 5 6 7 8 9 10 11 12 12 12
```

第 12 次起封顶 12 层。

### 测试

- 新增 `test/content/garrison_415_yg_aurora.test.js`（6 条）：数据面（`bb` 三个键 + 记录没有 `n` + registry 认得该键）/
  第 N 次给 N 层且第 12 次起封顶 / 阶梯住在玩家级计数器（不是逐棋子的本回合计数器）/ 普通与精锐共用一条阶梯 /
  【谢拉格】未激活也照加 / 别的棋子不推这条阶梯。
- `test/golden/matches.json` 的 **coop4-ABYSS-7** 场景重算（那一局极光在场，阶梯真的动了）。
- `test/golden.test.js` **9/9**。
- `garrisons_meta.test.js` 的「every SERVER_* effectKey of the data has a registered handler」**由红转绿**
  （0.19.65 修掉 garrison_413 时它还红着，现在 34 个非战斗 `effectKey` 全部有 handler）。
- 该套件仍是 20 passed / 16 failed：剩下的 16 条是既有的数据漂移（投资人倍率、价格折扣、pool 计数…），
  与这两条无关。

### 仍然没有实现的两个 act3 `effectKey`（本轮未动）

| effectKey | 拥有者 | 说明 |
|---|---|---|
| `act3autochess_gar_effect_ex_bond_cnt` | 无（`garrison_417` 由 act3 阿米娅的 `give_garrison_id` 发放）| 「通过卫戍能力或装备提升盟约层数时，每次提升的层数额外+1/+2」，需要在 `battle.addLayers` 的写入口加一层加数，牵动所有加层来源 |
| 其余 5 个（`minus_respawn` / `switchcharinhand[trigger]` / `enemy_epbreak_inrange` / `switchhand_triggergar` / `NONE`）| 历阵锐枪芬 / 远牙 / 余 / 烛煌 / 耀骑士临光 | 都是 `IN_BATTLE` 的复杂战斗侧效果（再部署时间、召唤、元素爆发计数），各自需要单独一轮的战斗侧实现 |

这两个问题与涤火杰西卡 / 极光不是同一类：那两条是**备战侧、一行 handler 就能补齐**的点名特质；
这两个是战斗侧的机制级缺口，改动面比补一个 handler 大得多。

---

## 0.19.65 — 2026-11-21

**涤火杰西卡的特质一直在静默失效：`SERVER_ADD_BOND_BOARD_EQUIP_CHAR` 只有数据、没有实现。**

### 根因

她的两条棋子行各挂一份特质 `garrison_413_a` / `413_b`：

```
<休整期结束时>场上每有一名携带装备的干员，使已激活的【维多利亚】【坚守】层数+2   （精锐 +4）
```

记录的 `effectKey` 是 `SERVER_ADD_BOND_BOARD_EQUIP_CHAR`。这个键是 0.19.5x 那轮从 act3 引进来的
（`tools/act3-yg.mjs` 的 `YG_NEW_EFFECT_KEYS` 明写「本树此前没有」），但那一轮**只落了数据侧，没写 handler**：

- `server/sim/content/garrisons/meta.js` 里查不到 `H.SERVER_ADD_BOND_BOARD_EQUIP_CHAR`；
- 于是 `registry.get('garrison:SERVER_ADD_BOND_BOARD_EQUIP_CHAR')` 是 `undefined`，
  `server/match/effectsMeta.js` 的 `_garrisons` 在 `if (!h || …) continue;` 处**直接跳过**；
- 表现就是**特质静默什么也不做** —— 不报错、不写日志、界面上照样显示这一条，只是休整期结束时层数不动。
  业主 2026-11-21 报的「涤火杰西卡的特质失效」就是这个。

`garrisons_meta.test.js` 里本来就有一条「every SERVER_* effectKey of the data has a registered handler」，
它一直是红的（既有红里的一条），指的就是这个缺口。

### 实现

`server/sim/content/garrisons/meta.js` 新增 `H.SERVER_ADD_BOND_BOARD_EQUIP_CHAR`：数棋盘上带装备的干员人数，
乘 `bb.count`（普通 2 / 精锐 4），一次加到 `bbStr.bond` 列出的每一条**已激活**盟约上。

四条口径：

1. **只在棋盘上数**（`chessOnBoard`）：整备区 / 手牌里带装备的干员不算 —— 与记录自己的
   `conditionkey: character_target_inboard`（持有者必须在场）以及同批 `SERVER_*` 特质的「board only」一致；
2. **按干员计数**：一名干员穿两件（或一件百变）仍只算一名；
3. **每名 × `bb.count`**（普通 2 / 精锐 4），一次加到 `bbStr.bond` 列出的**每一条**盟约上；
4. **只加已激活的**：`requireActiveOf` 读记录里那句「使**已激活的**…」，与 `SERVER_ADD_BOND` 同一条读法。

一件装备都没穿时乘数是 0，所以空场 / 全裸装的对局逐字节不变。

### 测试

- 新增 `test/content/garrison_413_jesca2.test.js`（7 条）：数据面（两条棋子行各挂普通 / 精锐，registry 认得这个键）/
  无携带者时一点不加 / 2 名携带者 × 2 层 = 4 / 精锐一名 = 4 / 只在棋盘上数（手牌里的携带者不算、持有者不在场不触发）/
  一名穿两件只算一名 / 盟约未激活不加。
- `test/golden/matches.json` 的 **coop4-ABYSS-7** 场景随之重算（这一局里涤火杰西卡在场且有人带装备，
  层数真的动了 ⇒ 战斗结果从 defeat 变 victory）。其余五个 golden 文件不动。
- `test/golden.test.js` **9/9** 全绿。
- `garrisons_meta.test.js` 仍是 **19 passed / 17 failed**：与改动前逐条相同（改动前 15/21，少掉的 4 条红正是
  本 key 与它带出的 coverage 一条）—— 那 17 条是既有的数据漂移（投资人倍率、价格折扣、pool 计数等），
  与涤火杰西卡这条无关。

---

## 0.19.64 — 2026-11-21

**两处点名：霍尔海雅的叠层上限再翻一倍（12 / 24 → 48 / 96），空弦在拉特兰被禁时不再跟着被禁。**

### 霍尔海雅：叠层上限 ×4（在上一轮的 ×2 之上再翻一倍）

- **业主 2026-11-21「把霍尔海雅的叠层上限翻倍」**。她此前已在 2026-11-30 那一轮
  （原话「砾，霍尔海雅，冻河，奶羊的叠层上限限制*2」）被 `OPERATOR_LAYER_CAP_MUL_BY_CHESS` 点名 ×2；
  这一轮是**再翻一倍**，所以改的是同一个键的值：`chess_char_4_81: 2 → 4`。
- **实际数值**：她的特质 `garrison_346`（每次开技能 +4 / +8 层）那份每场配额
  `max_add_count_per_battle` 从 12 / 24 变成 **48 / 96**。同表其余三人（砾 / 冻河 / 奶羊）仍是 ×2。
- **不会乘成 ×8**：这张表与按盟约的 `OPERATOR_LAYER_CAP_MUL`（叙拉古 / 伊比利亚 ×2）**取较大值、不相乘**。
- **不变的部分**：每次开技能仍只 +4 / +8，翻的只是每场能加多少次；盟约总层数上限仍是 `BOND_LAYER_CAP` 999
  （那是「一条盟约最多多少层」，是另一件事）；「突破极限」（999 → 9999）同样不在这条路上。

### 空弦：拉特兰被禁时不再跟着被禁

- **业主 2026-11-21「让空弦在拉特兰被禁时不会被禁」**。规程赛季的灰卡判据（`server/match/gamedata.js`
  `bondsExclude`，业主 2026-11-17「把我们的改成按规程赛季的禁用机制」）只看**核心盟约**：一条核心被禁 ⇒
  这只棋子整只被禁。空弦 `chess_char_3_21` 的盟约是【精准】【远见】【拉特兰】，其中**只有拉特兰是核心**
  （`preciShip` / `visiShip` 的 `isCore` 是 false）⇒ 拉特兰一灰，她在规程赛季的池子里永远抽不到。
- **做法**：新增 `shared/bondDrawExempt.js`（两端共读；一张纯数据表 + 三个纯函数）：
  ```js
  export const BOND_DRAW_EXEMPT = Object.freeze({
    chess_char_3_21: Object.freeze(['lateranoShip']),   // 空弦
  });
  ```
  `bondsExclude` 在「按规程判出会被禁」之后多看一行：
  ```js
  if (!(relevant.length > 0 && relevant.every(b => off.has(b)))) return false;
  return !bondDrawExemptAll(rec, relevant);      // 原因整批列在豁免里 ⇒ 放行
  ```
- **不是「永不被禁」**：判据是「导致他被禁的那几条盟约**整批**列在豁免里」。以后给她添一条核心盟约
  （例如 阿戈尔）并被同时禁掉时，她照样被禁。表里没有的人一个字都不受影响。
- **只在规程分支**：盟约赛季（`bondDraw !== 'regulation'`）那条「所有盟约都灰才算灰」的判据一个字没改，
  四个盟约版本的灰卡行为与之前逐字节相同。
- **一处判据、四处生效**：`bondsExclude` 的调用方 —— `pool.js bannedChessForBonds`（抽卡池）、
  `player/diy.js buildDiyStock` 与 `synthesizeBotRoster`（自选槽位与机器人名册）、
  `match/phases.js _diyBannedSlots`（选择自编里灰哪几张）、`match/infra.js chessExcluded`
  （点名的奖励与池外发放）—— 都读同一个函数，不需要各改一遍。

### 测试

- 新增 `test/match/bond-draw-exempt.test.js`（5 条）：表是前缀数据 / 拉特兰被禁时空弦普通与精锐都不被禁 /
  原因整批才放行 / 对照组（冻河、砾仍被禁）/ 盟约赛季判据不动。
- `test/content/layer_cap_by_chess.test.js`：倍率改成**从表里读**（不再在测试里另抄一份），并新增一条钉住
  霍尔海雅的实际 caps（12 → 48 / 24 → 96）。
- 相关套件全绿：`pool` / `diy-bring` / `diy-bonds` / `diy-shop` / `op_heyak` / `data` / `content/hextech` /
  `bond-draw-exempt` / `layer_cap_by_chess`，共 **139** 例。
- `docs/history/0.19.64.md` 记了这两条的落点与四条纪律；`docs/DATA.md` §18 的自选段落补了豁免表的说明。
- **golden 移动了，是有意的**：`npm run golden:update` 之后 `test/golden/matches.json` 的 16 个场景与
  `roster.json` 的 2 个场景重算（`bonds` / `fields` / `diy` / `standins` 不动）。
  原因是 `bondsExclude` 是**抽池判据**：空弦不再被判禁，池子多一条棋子，所有用到池子的随机流都跟着位移 ——
  这正是「让她能出场」的必然结果，不是引擎回退。`test/golden.test.js` 9/9 全绿。

---

## 0.19.63 — 2026-11-20

**技能层涌被「管理员」/【复制】复制后，那一份也真的算一份。**

### 技能层涌：一个 ref 一套 listener + 一份 40 层预算

- **业主 2026-11-20「复制出来的呢?」→「第一种」**。这张卡的战斗半边是 `battle.on('skillStart')` 的
  **handler**，不是 `passiveBuff`；它按 `ownersOf('hex_skillflow')` 安装，而那个函数**按玩家去重**。
  于是复制体只多了一个「获得时」半段，战斗半段的加层**完全不动**：
  - 改前：原件 / 原件+#2 / 原件+#2..#5 —— 全都是每次开技 1 层、上限 40 层，**一模一样**。
  - 2026-10-24 那轮「全改掉」（`passivePerCopyHex`，`test/sim/passive-copy-stacking.test.js`）只覆盖了
    `passiveBuff` 类卡，handler 类没走到。
- **改法**（`server/sim/content/hextech.js` install）：读 `hexCopiesOf(battle, pid, 'hex_skillflow')`，
  **每份 ref 各装一套 `skillStart` listener，各带一份 `spent` 计数**。
  ```js
  const copies = Math.max(1, hexCopiesOf(battle, pid, 'hex_skillflow'));
  for (let c = 0; c < copies; c++) {
    const spent = new Map();          // 每份卡自己的 40 层预算
    battle.on('skillStart', ({ unit }) => { … });
  }
  ```
- **口径**：卡面「每个盟约最多通过此效果叠加 40 层」理解为**每张卡**各 40 层。
  | 持有份数 | 一次开技 | 上限（每个盟约） |
  |---|---|---|
  | 1 | +1 层 | 40 |
  | 2（原件 + 复制） | +2 层 | 80 |
  | 3 | +3 层 | 120 |
  | 5 | +5 层 | 200 |
  实测：`原件 + #2..#5` 开 400 次 ⇒ 200 条 layerGain、落地 200 层。
- **没有复制时逐字节不变**：一份仍是 1 层/次、上限 40。
- 回归：`test/sim/hextech-battle.test.js` 新增 `技能层涌 (skillFlow): 策略「管理员」复制的那一份也真的算一份，`
  `上限也各算各的`（1/2/3 份 × 一次开技 = 1/2/3 层；1/2/3 份 × 400 次 = 40/80/120 层）；原有的上限用例改了标题
  与注释（「40 层是**一张卡**的上限，不是整个盟约的上限」）。

---

## 0.19.62 — 2026-11-20

**暴躁铁皮：攻击范围内有敌人就开技能，不必先挨打。**

### 暴躁铁皮 S1 大丑的愤怒：TAKE_DAMAGE → DEFAULT

- **业主 2026-11-20「让攻击范围内有敌人时会释放技能」**。此前她的 S1 走的是官方下半
  `skillTriggerDataList` 的**重装职业行** `TAKE_DAMAGE`（「不受技能范围影响，受到伤害时释放技能」），
  只能等别人打她一下才开技 —— 她是不屈者（重装），面板上写着攻击范围，实际却全程挨打才动。
- **改法**：在 `tools/build-data.mjs` 的 `TRIGGER_DEVIATIONS` 里按**重装例外**同一口径加一条
  （与深巡 S2、雷蛇 S2、号角 S2/S3、灰毫 S1/S2、黍 S2 同一条路），生成数据后
  `trigger.rule` = `DEFAULT`，`rawRule` 仍保留官方 `TAKE_DAMAGE` 以便追溯：
  ```js
  chess_char_5_80_a: { skchr_acrbot_1: 'DEFAULT' },   // 暴躁铁皮 S1 大丑的愤怒 (重装例外)
  ```
- **新条件**：技力满 + 即将攻击 + **初始攻击范围内有敌人**（或她正阻挡着敌人）。射程外有敌人不会空放；
  敌人踏进 1-1 那一刻就开。原来的门一个没松：不在技能中、`canAct`、没被沉默、不在 3 s 自动操作冷却里。
- **技能本体一个字节没变**：ATK +160 %（精锐 +190 %）、HP +60 %（+75 %）、间隔 −0.6 s、20 s、
  期间免疫异常、同时攻击敌方与我方 —— 换的只是「什么时候开」。
- 未开技时她的普攻仍按 `kit.trait` 的 `hitAllBlocked` 打「被阻挡的所有敌人」（0.19.5x 已修），与本次无关。

### 顺带修掉的测试欠账

- `test/sim/feedback1-tank-triggers.test.js` 的 `DEVIATED` 表补上**黍 S2 嘉禾盈仓**——
  她 2026-11-14 从自选池转成店铺棋子（`chess_char_5_82_a`）后那条重装例外一直没进这张表，
  该套件从那天起就一直红着。现在表里 8 条 / 16 条记录。
- 同一套件「其他 MANUAL 重装都保持 `TAKE_DAMAGE`」那条加了 `allies` 豁免：黍 S3 离离枯荣走的是官方
  **友方行** `TRY_SEARCH_ALLY_SKILL`（`TRIGGER_ALLY_RULES` → `SKILL_RANGE` + `allies`），本就不属于重装行。

### 口径同步

- `docs/DATA.md`（`TAKE_DAMAGE` 的例外从 six 改为 eight）、`docs/SIM.md`、`docs/design/engine.md` 的
  `TAKE_DAMAGE` 段落；`docs/history/0.1.1.md` §21.29 追加 2026-11-14（黍）与 2026-11-20（暴躁铁皮）两条扩展记录。
- `test/data.test.js` 的偏离记录数 16 → 18，名单加入 `chess_char_5_80_a skchr_acrbot_1`；
  `test/content/kits_acrbot.test.js` 新增 4 条专测（规则、有敌人就开、空场不开、敌人进来才开）。
- `data/hextech.json` 随数据重建重新生成。

---

## 0.19.61 — 2026-11-19

**源石溶剂把自己耗死不算「自己击杀自己」；只在自选池的原创干员立绘恢复。**

### 源石溶剂：自残伤害不再算任何人击杀

- **业主 2026-11-19「源石溶剂造成的伤害不算自己杀自己，官方算的」**。`items/battle.js` 的
  `periodic_damage` 把携带者**同时**当来源与承受者传进 `dealDamage`，于是 `battle.kill`
  记出 `killer === victim` 的事件 —— 凡是「每击倒 N 名单位」的特质（斯卡蒂 garrison_38、砾 garrison_50、
  渡桥 garrison_77 …）都会把携带者被自己的溶剂耗死算成一次战果。
- **照 v0.4.0 移植**。4.0 的 `attack/legacy.js` 里把两件事分开了：
  ```js
  const credit = opts.credit === undefined ? source : opts.credit;
  return resolveDamage(battle, { source: dmg.sourceless ? null : source, credit, target, dmg });
  ...
  battle.kill(target, credit);          // 记战果用 credit，不是 source
  ```
  本树此前只有 `source` 一个概念（`hs = dmg.sourceless ? null : source` 只影响钩子看得见谁），
  `battle.kill(target, source)` 用的还是原 `source`。
- 落点：`server/sim/damage.js` 的 `dealDamage` 增加第五个参数 `opts`（`{ credit }`），
  `applyHpLoss` 增加第七个参数 `credit`（默认回落到 `source`，所有既有调用逐字不变）；
  `periodic_damage` 显式传 `{ credit: null }`。
- 伤害本身**一个字节都不变**：护盾、易伤、受击回复 SP、重装 TAKE_DAMAGE 触发照旧；只是不再归属于任何人。

### 只在自选池的原创干员：立绘 / 头像恢复

- **业主 2026-11-19「有些素材干员立绘又消失了」**。结城理（`char_4217_makoto`）与丰川祥子
  （`char_4182_oblvns`）的立绘只在本机（git-ignored 的 `public/assets/local/char/<charId>/`），
  所以 `data/assets.json` 里只有 `*Local` **元数据**，没有静态的 `avatar` / `portrait`
  （docs/CUSTOM-ART.md 的那条通道，与 `spineLocal` 同一套）。
- 主链 `portraitCloud.js portraitEntry` 与 `assets.js` 早就在读覆盖层，但有**两条旁路**只读静态字段：
  - `ui/fallbackField.js unitArt` —— 简化棋盘上棋子头顶的头像；
  - `ui/skinPicker.js ownRow` —— 时装选择器的「默认」格。
- 两处都改成先走 `localArtUrl(localManifestOf(), …)`，再回落到静态值；没有 local 清单时这一层不存在，
  官方干员逐字不变（测试里钉住 `char_113_cqbw` 仍然拿 `/assets/char/avatar/char_113_cqbw.png`）。

### 测试

- 新增 `test/content/solvent_no_selfkill.test.js`（3）、`test/ui/custom-art-local.test.js`（4）。

---
## 0.19.60 — 2026-11-19

**五处线上问题：佩佩的「身后一格」、异客缺一条池、云迹没有 kit、精锐暴躁铁皮的装备位被普通形态盖掉，以及遥的 S2 递归。**

### 佩佩：身后一格从来没加过层

- **业主 2026-11-19「佩佩只能叠自己的层身后的没起效」**。她带两条特质：`garrison_357`（`bond_self`，
  自身）与 `garrison_378`（`bond_allinrange`，**身后一格**）。本树对两者都只调 `fireGain` —— 那是
  **持有者自己**的加层，于是 378 的「使身后一格干员…+1」这句话从来没生效。
- 两个独立缺陷：
  - **接收者**：`bond_allinrange` 没有任何分支。新增 `grantBondRange`（照 v0.4.0
    `garrisons/regulation.js` 移植）：站在 `bond_range_id` 格子上的**其他**干员各按**他自己**已激活的盟约加层；
    记录 desc 里出现「自身」时持有者也算（精锐 378_b 的文案是「自身及身后一格」，普通 378_a 只有「身后一格」——
    按记录自己的文案判，不写死）。
  - **范围**：两条记录都带 `range_id: 'x-4'`（周围八格），而代码只判 `S.inRange`（攻击范围）。佩佩是近战
    (1-1) ⇒「周围八格」这四个字完全没被读到。新增官方格表 `GARRISON_RANGE_GRIDS`（v0.4.0 同一份），
    `range_id` 存在时按格表判，没有的（garrison_125）仍走攻击范围。

### 异客：特质「进入休整期时获得装备」什么都不发

- **业主 2026-11-19「异客的特质没给东西」**。`garrison_371` 是 `SERVER_POOL_EQUIP`，抽 choices.json 的
  `pool_equip_pasngr` —— 而**这条池整个不存在**（`tools/build-data.mjs` 里没有它）⇒ `ctx.rollPool` 返回
  `null`、`rollEquip` 返回 `null`、循环体静默什么都不做。
- 补上 `pool_equip_pasngr`：内容取 v0.4.0 `choices.json` 同名池原文 —— 盟约之币 45 / 萨尔贡浓茶 45 /
  拟态物质 10，精锐权重 40 / 40 / 20。

### 云迹：起飞后还能阻挡地面敌人

- **业主 2026-11-19「云迹起飞还能阻挡地面敌人有问题」**。她此前**从没有 kit**（`KIT_FILES` 里没有这个文件），
  技能走通用 kit ⇒ 起飞只读了攻击力，没挂 `liftoff` / `blockFly` 旗标，于是「不阻挡地面敌人、只挡飞行敌人」
  （ba.liftoff）和「起飞后能够阻挡 2 个飞行敌人」（特性原文）两条都没实现。
- 新增 `server/sim/content/kits/ops/chess_char_2_81-ctrail.js`，逐字移植 v0.4.0 的 `ops/ver-ctrail.js`；
  只把导出键从 charId 换成 baseChessId（本树的 PRESET 棋子按 `baseChessId` 查 kit）。
  附带补上：低空乱流（地面 +防御 / 起飞后攻击 ×atk_scale）、掠空飞翎 S2 的「地面目标 2 + 飞行补足到 3」
  与「击中飞行敌人使其停顿」。

### 精锐暴躁铁皮：只能装 4 件

- **业主 2026-11-19「精锐大丑怎么只能装备4个装备」**。官方 `equipSlotNum` 普通 4 / 精锐 6，服务端一直读对
  （`PlayerState.equipCap(piece)` → `hextech.equipSlotsFor`），**但发给客户端的 `priv.equipCaps` 表按基棋 id
  存键**，同一名干员的普通（4）与精锐（6）共用一个键 ⇒ 后写的那条把先写的盖掉。`allChess()` 的顺序是
  board → hand → temp，所以「精锐在场、普通在手里」时玩家的上限被写回 4，客户端 (`placement.js capOf` /
  `detailPanel capOwn`) 照它判「满了」，第 5 件就弹替换框。
- `server/match/player/views.js` 改为取 **max**：同一名干员的两份记录里，玩家实际会用到的是大的那一档。
- 顺带修掉同一口径的两处：`server/match/invariants.js` 与 `test/match/harness.js` 此前用**玩家级**上限
  （不带棋子 ⇒ 2 / 整装待发 3）判装备位，6 件是合法状态却被报成损坏 —— 现在都按**这名棋子自己**的上限读。

### 遥：S2「幽隙栖萤」与「受伤回血」的无限互唤

- golden 场景 `coop2-ABYSS-10-boosted`（LP 400 + 每条盟约 300 层）在重建数据后炸出 **50058 条 sim error**：
  `heal(遥) > damaged(敌) > heal(遥) > …` 一路撞到引擎的 32 层 hook 深度闸门，20001 条 handler errors，
  战斗被强制超时结束。
- 环的形状：S2 把每一点治疗量折成 1.7 格内的法术伤害 → 那笔伤害被【盾墙】/坚盾一类卡折成相邻坦克的回血 →
  那条回血又满足「遥造成的治疗」⇒ 再一次 S2 伤害。三个模块各自都只防住了**自己的**通道。
- 口径：S2 派生出来的那一笔伤害**不再回头生成治疗**（与 `hexcards/shieldwall.js` rule 15 的 `hexShellHeal`
  同一条纪律：用自己的通道标记自己的派生伤害）。实测该场景从此 0 引擎错误。

### 测试

- 新增 `test/content/kits_ctrail.test.js`（4）、`test/content/garrison_pepe_pasngr.test.js`（4）、
  `test/match/elite-equip-slots.test.js`（4）、`test/content/kits_haruka_s2_recursion.test.js`（2）。
- `test/golden/` 随本轮行为变化重新生成。

---
## 0.19.59 — 2026-11-18

**酋长之威补全、缪尔赛思的变形同构体、四名干员的叠层上限 ×2。**

### 暴躁铁皮：酋长之威「同时攻击阻挡的所有敌人」

- **业主 2026-11-18 官方图鉴截图核对**。这一句此前**整个丢了**：解包源的 talent description 少了中间那半句，
  kit 又只落了 `block_cnt` / `ability_range_forward_extend` 两个数值键 ⇒ 她实际是单体攻击。
- **文本**：`tools/special-operators.mjs` 注入时补正（官方这一条没有对应的 blackboard 键，只补文本）。
- **行为**：常驻标志挂在 `kit.trait` 上 —— `players.js:260` 的 `resolveProfile(u.def, u.kit.trait)` 才是常驻入口，
  `kit.attack` 只对技能期间生效。引擎口径见 `ai.js:262`：一次挥击取「被阻挡的敌人」，上限 = blockCnt（天赋后 4）。

### 缪尔赛思：变形同构体发不出来

- **业主 2026-11-30「缪尔赛斯怎么不发同构异形体」**。两个 bug 叠加：
- **① bb/bbStr 根本没进产出**：`tools/build-data.mjs` 的 `buildGarrisons` 只读 `g.blackboard`（官方的
  `[{key,value,valueStr}]` 数组），不读反序列化对象上的 `bb`/`bbStr`。注入时只给后两者，产出被整体覆盖成 `{}` ——
  数据看着有 desc 有 effectKey，运行时什么都不发。`tools/act3-yg2.mjs` 现在转成 blackboard 再注入。
- **② 装备 id 用了 act3 的号段**：act3 的 `chess_item_6_03_e_a` 是变形同构体，本作是**天师古鼎**；
  本作的变形同构体是 `chess_item_6_09_e_a`。照抄会发出错误的装备。
- 同一个 bb 丢失也修好了**罗比菈塔**（garrison_425 的「同一行每有 1 名干员，使【坚守】【助力】层数 +2」）。
- 注意：变形同构体落在 **装备整备区**（`itemBench`），不是手牌 —— act3 之后装备有专用存放区。

### 叠层上限 ×2：砾 / 霍尔海雅 / 冻河 / 奶羊

- **业主 2026-11-30「砾，霍尔海雅，冻河，奶羊的叠层上限限制*2」**。
- 新增 `OPERATOR_LAYER_CAP_MUL_BY_CHESS`（`server/sim/content/garrisons/battle.js`），与既有的**按盟约**表
  `OPERATOR_LAYER_CAP_MUL`（叙拉古 / 伊比利亚）并存：一张回答「这一类干员」，一张回答「点名的这几名」。
- 三条纪律与原机制一致：键是 chessId 前缀（普通 + 精锐都命中）；只对本来就有上限的干员生效（无上限保持无上限）；
  两张表同时命中取较大值而不是相乘。
- 奶羊 = **纯烬艾雅法拉**（`chess_char_6_20`，garrison_342）；`5_01` 在本作是圣约送葬人，注意号段。

### 测试

- 新增 `test/content/layer_cap_by_chess.test.js`（5 条）、`test/content/garrison_act3_equip.test.js`（3 条）。
- `test/content/kits_acrbot.test.js` 增加 2 条酋长之威的用例（含对照组）。
- `test/match/morph-bonds.test.js` 修正两处过期断言：变形同构体在 `itemBench` 而非 `hand`；给盟约装备的条数改为数据驱动。
- `test/golden/` 随本轮行为变化重新生成。

---
## 0.19.58 — 2026-11-18

**修掉三处线上问题：两条钩子递归、一条让简易通讯机豁免失效的缺失方法。**

### 钩子递归：两对模块的 ping-pong

两个模块都在 `damaged` 里造成伤害，各自的防递归只认得**自己的**标记、认不得对方的，于是互相触发，一路撞到
引擎的 32 层 hook 深度闸门（`hookDepth:*: handlers skipped`）。实测 4 个 golden 场景从 0 错误涨到 8~1244 条。

- **奥术 ⇄ 反击装甲**：装甲的 riposte（`tags: hex:armor` + `dmg.hexRiposte`）→ 奥术当成「受到伤害」再附加一跳
  （`bond:arcane:extra`）→ 那一跳又回到装甲。`content/bonds/arcane.js` 的 `countsAsDamage` 现在按它自己的
  原则（「别人打回来的**答复**不是干员造成伤害」）排除 `hexRiposte` / `hex:armor` / `counter` / `reflect` /
  `springCounter`。
- **奥术 ⇄ 佩佩的「飘浮大地之上」**：`op-aglna2.js` 的天赋对「每次输出」追加一跳，但奥术替她补的那一跳不符合
  它的任何排除条件 → 再打一次 → 又喂给奥术。现在跳过 `isChained(dmg)`（嵌在另一次结算里的 rider）。
- 修后四个场景全部归零，`test/golden/` 重新生成。

### 简易通讯机的跨阶豁免：`m.chessExcluded` 缺失

- **业主 2026-11-25「官方调度中心2级用简易通讯机给暴躁铁皮可以获得暴躁铁皮，我们的为什么不行」**。
- 0.19.57 按 v0.4.0 移植 `tierExemptChess`（点名跳过调度中心等级的隐藏干员）时，判据里照抄了
  `m.chessExcluded(rec)`；**这个方法本树从来没有**（4.0 在 `server/match/match/infra.js`，本树缺）。
  于是每次走到豁免分支就抛 `TypeError`，被装备效果的错误隔离吞掉 —— 表现就是「什么也没发生」。
- 补上 `MatchInfra.chessExcluded(rec)`：规程赛季下，连点名的奖励与池外发放也走同一条禁用盟约判据。
- 口径澄清：豁免的是**携带者自己的 base 形态**（4.0 原注释 an explicitly marked special carrier may recruit
  its own base form），所以正确用法是「把它发给你的暴躁铁皮，再对它用简易通讯机」。
- 新增 `test/match/tier-exempt.test.js`：把这条链的四段（数据 / 引擎 / 池判据 / Match 方法）分别钉住。

---
## 0.19.57 — 2026-11-18

**按 v0.4.0 对齐一批内容；禁用盟约改走规程赛季判据；投机骰子不再错接成悬赏卡。**

### 禁用盟约：规程赛季判据

- **业主 2026-11-18「把我们的改成按规程赛季的禁用机制」**。`server/match/pool.js` 的 `drawDisabledBonds`
  过去自己抄了一份「全部盟约都灰才禁」的旧判据，而引擎里 `gamedata.bondsExclude` 早就有规程分支 ——
  于是开局抽签与自选槽位 / 灰卡提示用了**两套规则**。现在抽出一份 `bannedChessForBonds`，两处都问引擎：
  规程（`bondDraw === 'regulation'`）下核心盟约全灰即禁，只有没有核心盟约的干员才看附加盟约。
- 官方录像 BV1hmWL6fEmQ（00:13 / 01:20）的初雪就是这条：谢拉格灰、协防亮，她仍被禁。
- `test/match/pool.test.js` 的断言不再自己抄判据，改为直接调 `gd.bondsExclude` —— 抄一份正是这个 bug 潜伏下来的原因。

### 投机骰子：改走策略指令替换

- **业主 2026-11-18「投机骰子有bug不会刷新策略」**。旧实现把它接成 `ctx.offerBountyChoice`（发三张战术特训
  悬赏卡），骰子用掉了、`ps.regimenCommand` 却一个字节没动 —— 表现就是「不会刷新策略」。
- 正确通道本树早就有，就是「追随者们」`band_random` 用的 `ctx.offerCommandChoice`：候选池
  `commandChoiceCandidates`（当前模式可用的 ACTIVE 指令，排除自己这条与两条会自引的），
  替换动作 `applyCommandChoice`，界面走 `personalChoice`（Ready 阻塞 / 超时自动选 / 快照与不变量复用）。
- 张数按官方文案「从 3 个指令中选择 1 个」取 3。

### 按 v0.4.0 照抄的三份 kit

- **业主 2026-11-18「直接抄4.0的」**：`chess_char_3_86-robrta.js`（罗比菈塔）、`chess_char_3_84-brigid.js`（水灯心）、
  `chess_char_3_85-aurora.js`（极光）逐字移植自 v0.4.0 的 `ver-*.js`，只把导出键从 charId 改成 chessId。
  水灯心与极光此前**一直没有 kit**（上一批新造时漏了），一直静默落到通用实现。
- `shared/version.js` 整份移植（三份 kit 共用的 `kitSkills` / `posDur` / `descOf`）。
- **暴躁铁皮**：`chess_char_5_80-acrbot.js` 照抄 v0.4.0 的 `ver-acrbot.js` —— S1「大丑的愤怒」的 ATK/HP/攻速、
  技能期间拒绝异常状态、同时攻击敌方与我方、死亡时「荒蛮之心」的范围法术伤害 + 眩晕。
  移植时发现一处**调用形式差异**：v0.4.0 用 `dealDamage({source, target, …})` 对象形式，本树是位置参数
  `dealDamage(source, target, {…})`，照抄会让溅射一分伤害都打不出来（只剩眩晕），已按本树签名改写。

### 两件装备按 v0.4.0 对齐

- **业主 2026-11-18「把简易通讯机和寻呼模块改成4.0的」**。
- **简易通讯机**：效果键换成 `equip_destory_first_bond_char`，口径从「与该干员有相同盟约（任一条）」
  收紧成「该干员的**第一**盟约」。
- **寻呼模块**：效果键换成 `use_equip_spe_goods_first_bond`，参数从 `refresh_cnt/choice_cnt` 换成
  `option_count/select_count`，`upgradeNum` 由 100 落成 0（不可合成）。
- 顺带补齐 v0.4.0 的 `tierExemptChess` 豁免链：`pool._eligible` 只对 `maxTier` 放行带 `tierExempt` 标记的
  extra 条目（精确 tier 抽不放行），`recruitTierExempt` 目前只挂在暴躁铁皮（策略发放的隐藏干员）上。
- 新增 `picks` 支持：一份 reward offer 命中多格时留到取满才关（缺省仍是「一选即关」）。

### 内容调整（业主 2026-11-17 点名十项）

- 断崖 / 银灰 / 伊内丝 整卡下线（`visible=false`、`bonds=[]`、移出所有盟约成员表）。
- 华法琳 +【灵巧】；圣约送葬人 +【远见】；莫斯提马 +【奥术】；能天使 +【奇迹】。
- 史尔特尔、溯光星源、凛御银灰、魔王、缪尔赛思 按 v0.4.0 的阶数与盟约对齐。
- 新增**罗比菈塔**（`chess_char_3_86`，3 阶，萨尔贡/协防），含召唤物「全自动造型仪」。

### 其他

- `server/sim/content/bonds/kjerag2.js` 的 4 处 `Math.hypot` 改用 `detmath.hypot`：`server/sim/` 必须跨端
  逐位一致（AGENTS.md 硬规则 + `test/sim/detmath.test.js`），`Math.hypot` 是引擎实现近似函数。
- `test/golden/` 随本轮数据变动重新生成。

---
## 0.19.56 — 2026-11-16

**新增策略【普瑞赛斯】：拿到她的博士，协议源石抽卡从三选一变成五选一。**

### 新增：策略「普瑞赛斯」（协议源石五选一）

- **业主 2026-11-16「增加策略普瑞赛斯：选择协议源石时变成5选1」**，头像用业主提供的同一张图
  （`public/assets/band/band_priestess.png`，680²）。
- **数据**：第四条手写策略 `band_priestess`（`tools/build-data.mjs` 的 `CUSTOM_BANDS` + 它的效果
  `aceffect_band_priestess`，`CUSTOM_BAND_EFFECTS`），buff `band_hex_offer_count { count: 5 }`；
  `totalHp` 26、`sortId` 44、三档模式全开。策略总数 **74 → 75**，`node tools/build-data.mjs` 重新生成
  `data/bands.json` / `data/effects.json`。
- **做法**：`server/match/match/hexDraft.js` 新增 `_hexOfferFor(ps)`，是抽卡张数的**唯一**来源 —— 首次发牌、
  整批刷新、管理员的第二次三选一都读它（以前三处各读 `gd.hexOfferCount()`）。逐座位收窄，与「协议源石禁用 /
  盟约专属 / 不屈余烬权重」同一条思路：拿这张策略的人抽 5 张，同一局其他座位照旧抽 3 张，敌方那一张不受影响。
  数值夹在 `[1, HEX_MAX_OFFER]`（协议层 `g.hex { idx }` 的上界），所以数据写大了不会发一手点不动的牌。
- **界面**：抽卡面板的标题与整批刷新的 `aria-label` 改读这一批的**实际张数**（不再是写死的「三枚」/「三张」）；
  栅格按张数切 `.spov__grid--3` / 新增的 `.spov__grid--wide`（5 列等分、同一行；手机档另有一条收窄）。
  确认动画的 `vanishDir` 改成 `idx % 3`，第 4、5 张不会拿到没有定义的 CSS 类。
- **头像**：`tools/assets/plan.mjs HAND_BAND_ICONS` 登记 `band_priestess`（叶子不带 URL，`fetch-assets` 按磁盘
  发布）；`node tools/asset-aliases.mjs` 已把它写进 `data/assets.json`。
- **新增测试** `test/match/priestess-offer.test.js`（6 条）：数据面、五张候选、第五张可点且整批刷新仍是五张、
  只放宽持有者而队友仍是 3、没拿策略仍是 3、夹取边界。另修 `test/match/admin-round-hexes.test.js` 的
  「策略总数 43」陈旧断言（现在是 75），以及三处写死 74 / 三张手写策略的计数。
- **golden 不移动**：这只改「一手发几张候选」，不改任何随机流的调用顺序，也没有 golden 场景持这张新策略。
- **同时修** `tools/asset-aliases.mjs` 的两个清单口径问题（都会让 `test/docs-consistency.test.js` 红）：
  它补干员语音时不更新 `stats.voiceChars` / `voiceJpChars` / `sfxUnits` / `skills`（表与计数自相矛盾），
  且会把盘上只解出一半的语音登记成一条半记录；现在补完计数一起写对，半套语音不登记。

### 版本

- `APP_VERSION` `'0.19.55' → '0.19.56'`（Service Worker 的缓存名认它，玩家硬刷新一次即可）；
  `UPSTREAM_VERSION` 仍 `'0.3.3'`，`PROTOCOL_VERSION`（2）与 `MOD_API_VERSION`（1）未动。
  线上格式没有新帧：张数是服务端发的 `m.public.hex.offers[pid]` 数组长度，老客户端照旧渲染，只是多两张卡。
## 0.19.55 — 2026-11-16

**协议源石下架一张：敌方【情报部抑制】（`ehex_mosaic`）。**

### 删：敌方协议源石【情报部抑制】

- **业主 2026-11-16「删除协议源石情报部抑制」**。这张卡的整条腿都在客户端 —— 名册里只有 `verb: 'mosaic'`（
  `tools/hextech/roster.mjs`），服务端没有脚本，sim 也没有（`shared/hextech.js` 早写明它「不是战斗脚本」）。
  下架要动的就是三处：名册记录、verb 词表、客户端那条支路。
- **名册 / 数据**：删掉 `ehex_mosaic` 记录（`tools/hextech/roster.mjs`），随后由 `node tools/build-hextech.mjs`
  重新生成 `data/hextech.json` —— 敌方卡 **43 → 42** 张，玩家卡仍是 138 张、抽卡回合表与阶位权重一字未动。
  `shared/hextech.js ENEMY_VERBS` 一并删掉 `'mosaic'`：词表是构建期与提取器共用的那一份，
  留着它等于说谎（构建会放行一张谁也不实现的卡）。
- **客户端**：删 `public/js/ui/mosaic.js`（`mosaicActive` / `MosaicOverlay` / `MOSAIC_CLASS` 全部随之消失）、
  `main.js` 的 import 与挂载点、`public/css/theme.css` 的 `.sp-mosaic .spov:not(.hxov)` 那一段。
  没有这张卡的局与从前逐字节相同 —— 它本来就是「开着才付费」的类挂载，删掉只是少一条永不命中的规则。
  记录部抑制（`ehex_records`）的 `hex` toast / 屏幕红晕与它无关，原样保留。
- **测试**：删 `test/ui/mosaic.test.js`（它测的就是这条支路的范围与 CSS 选择器）；
  `test/content/hextech.test.js` 的敌方卡数 **43 → 42**、id 总数 **181 → 180**。
  其余协议源石回归（`test/match/hextech.test.js`、`test/content/hextech.test.js`）不受影响。
- 语言包里的两条 msgid（`情报部抑制` / `给画面加一层马赛克滤镜。`）**不动**：四个包自 0.19.52 起冻结，
  用不到的键不是错误（docs/I18N.md §5）。

### 版本

- `APP_VERSION` `'0.19.54' → '0.19.55'`（Service Worker 的缓存名认它，玩家硬刷新一次即可）；
  `UPSTREAM_VERSION` 仍 `'0.3.3'`，`PROTOCOL_VERSION`（2）与 `MOD_API_VERSION`（1）未动。
  线上格式没有变化：这是一次纯内容下架（少一张敌方卡，没有任何新帧）。

## 0.19.54 — 2026-11-16

**按上游 0.4.0 的实现补上「选择自编」：规程赛季开局时每阶带 0–2 名自选干员，没带进去的不进本局商店。**

### 新增：选择自编（规程的 CUSTOM_CHECK）

- **需求**：对齐上游 0.4.0 的「规程·序列Ⅰ」规则 —— 大厅里 5 阶 / 6 阶各编 6 个自选名额；开一局时每阶挑 **0–2 名**
  带进去，没被带进去的干员**本局商店里根本不会出现**；一个都不带就是「禁用自选」；所属核心盟约本局被禁的干员不能选
  （官方 diyChessDict / constData.diyCharLimitForLevels，11-08 教程 `guide_auto_chess_mode_training_2_diy`）。
- **做法**：新增一个对局阶段 `PHASE.CUSTOM_CHECK`，卡在「选完策略」与「协议启动」之间。
  - `shared/diyBring.js`（新文件，两端共读）：`diyBringLimitsOf` 是**双闸门** —— `config.timers.enterSteps` 里有
    `CUSTOM_CHECK` **且** `config.diyBringLimits` 是 `{tier: cap}` 表，两个都在才开这一步（盟约的四个版本两个都没有，
    于是照旧直接进协议启动）；`checkDiyBring` **严格整份拒绝**（不在名册 / 重复 / 盟约被禁 / 阶超限），与 `room.diy`
    那条宽松丢弃的名册校验是两回事；`defaultDiyBring` 是超时缺省（每阶前 N 个），`botPickDiy` 是机器人排序。
  - `server/match/match/phases.js`：`finishBandDraft` 按 `diyBringLimits` 分叉；新增 `enterCustomCheck` /
    `confirmDiyBring` / `maybeEndCustom` / `finishCustomCheck` / `_diyChoice` / `_applyDiyBring` / `_diyBannedSlots`。
    单人与只有一个真人的对局不计时（与其它决策步骤同一条），两人以上真人用 enterSteps 的 30 秒。
  - `server/match/player/diy.js`：`buildDiyStock` 多一道 `limits` 闸门 —— **没被带进来的槽位没有库存**，也就是不进商店。
    另加 `synthesizeBotRoster`：机器人本来没有大厅名册，在此现造一份确定性的（活跃盟约多的优先，无随机）。
  - 协议：`DIY_LIMITS.slots` 8 → 12；新增 `g.diyBring { slots }`（加性意图，老客户端不发它就一切照旧）。
  - 灰卡判据分季：`gamedata.bondsExclude` 在 `version.rules.bondDraw === 'regulation'` 时按**核心盟约**判，
    其它赛季仍按「所有盟约都灰才算灰」（官方录像 BV1hmWL6fEmQ 00:13 / 01:20：初雪在谢拉格灰、协防亮时仍被禁）。
- **数据**：`tools/diy-slots-act3.mjs`（新文件）把自选槽位从盟约的 4 个扩到规程的 12 个（5阶 6 + 6阶 6，
  每个槽位带它的 `_b` 精锐孪生 = 16 条新棋子行），并写入 `config.diyBringLimits {5:2,6:2}`、
  `timers.enterSteps` 的 `CUSTOM_CHECK {time:30,hint:10}` 与 `version.rules.bondDraw`。**就地补进、幂等**，
  沿用 `merge-act3.mjs` 的做法（不重跑 build-data，否则会把当季内容整体换掉、连带 golden 与工坊包位移）。
- **界面**：新屏 `public/js/screens/diyCheck.js` + `public/css/screens/diy-check.css`。名册仍是大厅编好的那份，
  这一屏只挑「哪几个进本局」：按阶分组、每阶显示「已选/上限」，灰卡给三档原因（核心盟约已禁用 / 附加盟约均已禁用 /
  所属盟约均已禁用），底部「不带入自选」（= 禁用自选）与「确认编队」两个键。步骤头改成按 `enterSteps` 动态计步
  （规程 3 步、盟约 2 步）。
- **新增测试** `test/match/diy-bring.test.js`（6 条）：双闸门、严格校验、超时缺省，以及两条走真对局的 ——
  确认前库存为空、确认后只有带进来的那些有库存；空数组 = 禁用自选。
- 数据侧的断言改成从 `backups.diy.slots` 算条数（不再写死 4）：`test/backups.test.js` 与 `test/diy.test.js`。

## 0.19.53 — 2026-11-12

**act3（规程 V3_1）的内容增量并进本季：新敌人 89 名（含派生形态）、新战场 4 张、新首领 7 位、新波次 47 套，旧内容一条不删。**

> ⚠️ **本节由 2026-11-16 的 0.19.54 回退事故后重写。** 原文（逐字节）在事故中丢失：下面的需求、做法与
> 「幂等 / 地图例外」两条是原文（事故前读到过），其余按
> [05-部署/0.19.53-上线记录-20261112.md](../../../05-部署/0.19.53-上线记录-20261112.md) 重建。

### 新增：act3 的敌人 / 地图 / 首领 / 波次增量合并

- **需求**（业主 2026-11-12）：把规程 V3_1（act3）的新敌人与新地图并进现有对局，但**不要重跑 `build-data`** ——
  那会把效果 / 棋子 / 策略 / 敌人条目整体换成当季的对应物，连带 golden、插件边界、工坊包兼容一起位移。
  要的是「旧的全留，新的追加」。
- **做法**：新增 `tools/merge-act3.mjs`（`mergeAct3({ out, quiet })` / CLI `--dry-run --src --out`），
  读 act3 官方表生成的成品（`data/regimen/*.json`，字段与 `data/` 同构），**就地补进**
  `{enemies, stages, bosses, waves, factions, config, assets}.json`：
  - **幂等**：已存在的 key 一律不覆盖（旧值优先），所以重复跑不会把上次合并的结果改掉；
  - **地图例外**：act3 那几张图会**重刷**内容（几何归一化只做一次，重跑必须得到同一份字节）。

### 数据增量（实测）

| 数据 | 0.19.52 | 0.19.53 |
|---|---|---|
| 敌人 | 319 | **408**（+89，含 `_2` 派生形态） |
| 战场 | 13 | **17**（+4：m01 规程·起点 / m02 规程·荒原 / m03 规程·峡口 / m12 规程·深水） |
| 首领 | 14 | **21**（+7：`boss_15`–`boss_21`） |
| 波次模板 | 47 | **94**（+47，含 `h07`/`h08` 各 12 套及 `_s` 变体） |
| 敌人模型目录 | 67 | **162**（+95，走 `public/assets/local/spine/enemy/`） |

### 不搬的六张图

- act3 的 m04 / m05 / m06 / m09 / m10 / m11 与本作旧图是同一个战场（机制名一一对应，几何相似度 70–78%），
  留着只会让图池里出现两张「看起来一样」的战场 —— 业主 2026-11-12：「456711删除……他们只是老地图的重构」。

### 素材增量

- 本地 34,714 个文件 / 服务器原有 34,352；缺失或大小不同 **379 个（375 新 + 4 改）**，20,202,327 B。
  大头是新敌人图标与 Spine 模型（`enemy/icon/`、`local/spine/enemy/`）与新干员立绘。

### 版本

- `APP_VERSION` `'0.19.53'`；`UPSTREAM_VERSION` 仍 `'0.3.3'`，`PROTOCOL_VERSION`（2）与
  `MOD_API_VERSION`（1）未动。

## 0.19.52 — 2026-11-12

**协议源石四张卡的报障修复（圣佑狙击子弹量整局累计 / 绿洲护盾叠加 / 尸山装备免疫控制）、第 16 回合木桩演练到点自爆 + 结算锁血、准备界面「进入观战席」，以及界面文案只维护简体中文（四个语言包冻结）。**

> ⚠️ **本节由 2026-11-16 的 0.19.54 回退事故后重写。** 原文（逐字节）在事故中丢失，这里按
> [05-部署/0.19.52-上线记录-20261112.md](../../../05-部署/0.19.52-上线记录-20261112.md) 与
> [docs/history/0.19.52.md](../history/0.19.52.md) §44 重建：六条内容的清单与判据一致，逐条措辞可能与原文不同。

### 修：协议源石四张卡

- 【圣佑】狙击的累计子弹量改成**跨战斗累计**，不因发射清零（业主 2026-11-04 / 2026-11-06「每回合都要重新叠」）。
  引擎侧一直是整局累计（`hexAmmoTotal` 四段通道），错的是 `data/hextech.json` 的卡面文案 —— 该文件由
  `tools/hextech/roster.mjs` 生成，源串写的是「本局累计统计（跨战斗不清零）」，重新生成后卡面与行为对齐。
- 【绿洲】开技能获得的护盾会**叠加**（业主 2026-11-05）。
- 【尸山】装备加「**免疫晕眩、冻结等特殊状态**」（业主 2026-11-04）。

### 修：第 16 回合与结算

- 第 16 回合「木桩演练」**到时间全体自爆**，并在结算时**锁血**（业主 2026-11-05）—— 演练不是输，不该扣目标生命值。

### 新增：准备界面「进入观战席」

- 场上（`INFO_CHECK` 之后）也能空出席位去看（业主 2026-11-05）。

### 改：界面文案只维护简体中文

- 业主 2026-11-12 的决定：「目前项目有 i18n 但是我发现，没人需要其他语言」—— 四个语言包
  （`public/i18n/{en,ja,ko,zh-TW}.json`）**冻结**、不再扩充，`data/i18n/*.json` 同样不重建。
  代码里写 `t('中文')` 即完成态（中文既是源串又是 msgid）。取舍与边界见
  [docs/history/0.19.52.md](../history/0.19.52.md) §44 与 [I18N.md §5](../I18N.md)。

### 版本

- `APP_VERSION` `'0.19.52'`；`UPSTREAM_VERSION` 仍 `'0.3.3'`，`PROTOCOL_VERSION`（2）与
  `MOD_API_VERSION`（1）未动。

## 0.19.51 — 2026-11-07

**指令卡（第三类内容）带着六张牌上线：休整期 / 战斗中一次性战术卡，选完策略从一手备选里挑一张；【伊比利亚】盟约与 7 名干员改成引擎内容。**

### 新增：指令卡 —— 休整期 / 战斗中的一次性战术卡（第三类内容）

- **需求**：业主 2026-11-07 定下的一整套规则（见 `docs/history/0.19.50.md` §44）：一张**一次性战术卡**，拖到（或点选）
  一名干员 / 一个地块上使用，用完即弃，自己有代价（资金 / 目标生命值）。它既不是干员、也不是装备 / 道具，更不是
  协议源石 —— 所以有自己的一份数据、自己的托盘、自己的 C2S 意图。业主给的硬约束：**只有两个窗口**
  （休整期 / 战斗中），「部署前」/「结算时」都不做；**没有确认弹窗**，点下去就用（Q29(a)）。
- **做法**（落点与"漏一处就静默失效"的清单在 `docs/SYNC-POINTS.md` §9 / §9.1）：
  - **词表**（闭枚举，服务端校验 / sim 结算 / 客户端置灰三处读同一份）：`shared/commands.js`（`COMMAND_WHEN` /
    `COMMAND_TARGET` / `COMMAND_COST` / `COMMAND_EFFECT` / `COMMAND_SHAPE` / `COMMAND_TRAY_SIZE = 3`）。
  - **记录访问**：`shared/commandData.js` —— `areaOffsets` 是半径口径的**唯一**实现（`box` = 切比雪夫 3×3 九格、
    `circle` = 欧氏五格，都含中心格；默认 `box`），外加 `traySize` / `openingOfferSize` / `isRunnableCommand`。
  - **协议与视图形状**：`shared/commandFlow.js`（`CommandsView` / `PublicCommandEffect` / `CommandUse` /
    `commandsView` / `commandRejectReason` / `SPEC_COMMANDS_KEY`）。判据只有一份：客户端置灰与服务端拒绝读
    同一个 `commandRejectReason`，拒绝码 `ELIMINATED → BAD_COMMAND → ALREADY_USED → WRONG_PHASE → NO_FUNDS → NO_LP`。
  - **牌表与构建器**：`tools/commands/roster.mjs`（六张）→ `tools/build-commands.mjs` → `data/commands.json`
    （`{ version, generator, format, rarities, commands }`，**两跳**，卡表在 `.commands`）。
  - **读端**：`server/data.js` 的 `DATA_FILES` 加 `'commands'` + `getCommand` / `getCommandTable`（缺文件静默返回
    空表 `NO_COMMANDS`）。
  - **服务端对局层**：`server/match/player/commands.js`（托盘 `addCommand` / `removeCommand`、`useCommand` 的全部
    判定与扣费与失败退款、休整期三种效果 `promote_temp` / `redeploy` / `funds`）、`server/match/match/commands.js`
    （战斗期落库、公开效果流水、`b.command` 广播）、`server/match/PlayerState.js`（`commandTray` /
    `commandOffer` / `commandDebt`）。
  - **战斗侧**：`server/sim/content/commands.js`（只注册 `dot_area` / `burst_area` / `heal_full` 三种；休整期那三种
    **不进 sim**）、`server/sim/battle/commands.js`（`Battle.applyCommand(use)`：按 `gt` 有序入队、tick 边界 drain，
    **到达时刻不参与任何判断**），装在 `server/sim/Battle.js` 的 `commands` 相位（`start()` 之后、`scheduled` 之前）。
  - **客户端**：`public/js/ui/commandTray.js`（托盘 / 卡面 model / 拖拽落点 `resolveCommandDrop`）、
    `public/js/ui/commandIcons.js`（六枚几何徽记）、`public/css/screens/game-commands.css`、
    `public/js/screens/game.js`（瞄准态与落点拾取）、`public/js/ui/gameActions.js`（`command` / `commandPick` 映射）、
    `public/js/ui/gameComponents.js` 的 `gd.command`（两跳表的一层适配）、`public/js/battle/simLoader.js`
    的 `SIM_DATA_FILES` 加 `'commands'`（漏了这一格：浏览器模拟把每条 `spec.commands` 判成 `UNKNOWN_COMMAND`，
    重连的人看见的战场与一直在跑的人不同，**不报错**）。
  - **协议**：`shared/protocol.js` 的 C2S `g.command`（`uid` 必填，`row` / `col` / `targetUid` 互斥地 `$optional`）与
    `g.commandPick`；S2C 新增 `b.command`。**`PROTOCOL_VERSION` 不动**（2）：老客户端不发，一切照旧。
  - **i18n**：四个包补齐 30 条（卡名 / 卡面 / 时机 / 对象 / 消耗 / 三个点按提示 / `指令` / `地块` / `免费` 等）。
- **一处必须写下来的"看起来像 bug"**：燃烧瓶每秒 500 灼燃损伤、而损伤槽上限 `ELEMENT_GAUGE_MAX = 1000`，所以
  **前 2 秒就满槽爆条**（7000 元素伤害 + 法抗 −20 / 10 s），随后锁槽 8 秒只剩每秒 1000 法术伤害。业主 2026-11-07
  明确选了**字面语义**（Q15(a)）—— 调平衡改 `roster.mjs` 的 `elementAmount` 并同刀改卡面，**别改**
  `server/sim/content/commands.js`。
- **测试**：`test/sim/commands.test.js` **16/16**（注册表与数据表双向对账、两套半径口径 9 / 5 格、对角挨打而外面不挨打、
  `after` 链而不是 `every + cancel`、灼燃按字面填槽、未知效果不抛、休整期卡不在战斗侧注册）；
  `test/sim/commands-channel.test.js` **13/13**（区块 3×3 真受伤、落点走 `mapTile`、同一份 spec 两场同一个摘要、
  按 `gt` 排序、过去的 `gt` 第一步补回、重连与在跑看见同一片火、`seq` 只结算一次、队列上限、目标排队后倒下、
  浏览器模拟也取到 `data/commands.json`）；`test/match/commands.test.js` **16/16**、
  `test/match/commands-grant.test.js` **6/6**、`test/match/commands-live.test.js` **8/8**、
  `test/match/commands-prep.test.js` **5/5**、`test/ui/commands.test.js` **28/28**；
  `node tools/build-commands.mjs --check` → `[commands] data\commands.json is up to date (6 cards)`。
- **[ASSUMED]** 半径口径（「半径 1 格」读成 3×3 含对角）与灼燃的字面结算都是业主 2026-11-07 的选择，不是推出来的；
  牌表里另外几处业主没给的量（`临阵磨枪` 的 `fallbackMul`）在数据里兜底。

### 改：选完策略之后从一手备选里选一张指令（DESIGN §44.17）

- **需求**（业主 2026-11-07「添加在选择策略后可以选择一个指令」）：首版在 `_applyBand` 里**直接随机塞一张**进托盘，
  玩家没有任何选择。
- **做法**：发放点没变（`_applyBand` 是「这名玩家的策略定了」的唯一位置），变的是「入袋」的时机 ——
  `dealOpeningOffer(ps)` 按 `rarities` 权重抽 3 张**不重复**的卡挂到 `ps.commandOffer`（**不入袋**）；玩家发
  `g.commandPick { idx }` → `Match.pickOpeningCommand` → `ps.addCommand(id)`；AI 座位当场
  `autoPickOpeningCommand(ps,'bot')`；`finishBandDraft` 对**所有**还挂着一手的人 `autoPickOpeningCommand(ps,'random')`
  兜底。四个出口漏掉任何一个都静默出错（尤其"漏掉兜底 ⇒ 玩家整局一张卡都没有，没有任何报错"）。
  两次抽签与一次洗牌都走 `rngDraft`，同一局同一个种子给出同一手、同一个顺序。
  **私有与公开**：那一手只进 `m.private.commandOffer`，公开视图里没有这个键（业主 Q35(b)「看得到效果、看不到卡」）。
- **落点**：`server/match/match/phases.js`（`_applyBand` / `finishBandDraft`）、`server/match/match/commands.js`
  （`dealOpeningOffer` / `pickOpeningCommand` / `autoPickOpeningCommand`）、`server/match/PlayerState.js` 的
  `commandOffer`、`server/match/player/views.js` 的 `privateView().commandOffer`、`server/match/match/intents.js`
  的 `case 'g.commandPick'`、`shared/protocol.js`、`public/js/ui/gameActions.js`、`public/js/screens/bandDraft.js`
  （`CommandOfferBar`）、`public/css/screens/draft.css`（`.cmdoffer`）。
- **踩过的坑（写下来免得重犯）**：`usedRound` 初值 0 而 BAND_DRAFT 的 `round` **也是 0**，判据必须写成
  `usedRound >= 1 && usedRound === round` —— 少 `>= 1` 那半句，刚从三选一拿到手的卡会当场显示成"本回合已使用"、
  点不动，也没有报错。
- **测试**：`test/match/commands-offer.test.js` **15/15**（张数来自数据且不重复、私有视图带公开视图不带、选中即入袋、
  越界下标被拒且不动状态、阶段结束兜底、AI 当场自选、同种子同结果、非本阶段拒绝、托盘满时保留那一手、缺数据不留空壳）；
  `test/ui/bandDraft.test.js` **40/40**（`commandOfferOf` 边界、`commandOfferCard` 逐项来自数据、`CommandOfferBar` 形状 /
  下标回调 / 空与选完不画 / 忙碌禁用）。

### 改：不限时的轮选会停下来等人选指令（单人局）（DESIGN §44.18）

- **报障**（业主 2026-11-07「单人时选完策略后直接开局了」）：上一节的浮层在**联机**局里能用，单人局却完全看不到。
- **根因**：单人的策略轮选只有一个座位，`startDraftTurn` 的指针一落到「人全选完」，下一微任务就 `finishBandDraft`，
  浮层还没画出来就被兜底随机选掉了 —— 玩家视角与没有这个功能一模一样。
- **做法**：`MatchPhases.startDraftTurn` 在「所有人都选完策略」那一刻先问一句 `holdForCommandOffer()`：
  还有人挂着一手且轮选**不限时**（`draft.untimed`，单人 / 只有一个真人）⇒ **留在 BAND_DRAFT**、不 arm 计时器；
  选完之后由 `afterCommandOfferResolved()` 立刻离开本阶段（否则单人不限时会**永远不结束**）。
  联机局**刻意不跟着改**：那里的 BAND_DRAFT 时长按策略回合数算（每人一个 `BAND_TURN_SECONDS`，playtest #4 item 4），
  再插一个「等指令」的计时器会让「两人各 50 秒」变成「两人各 50 秒 + 50 秒」，而钉住时序的那一批用例会同时红。
- **一处踩过的坑**：`this.order` 装的是 **PlayerState**，不是 playerId。第一版写成
  `for (const pid of this.order) this.players.get(pid)`，于是每一条都查不到、整道闸永远不合格 —— 表现与没改之前
  一模一样，而且不报错。现在直接遍历 `this.players`。
- **落点**：`server/match/match/phases.js`（`pendingCommandOffers` / `holdForCommandOffer` /
  `afterCommandOfferResolved`）、`test/match/harness.js`（`h.drive` / `h.run` / `answerCommandOffer` 替人类回答
  不限时轮选里的那一手，否则「drive 到 PREP」的每条用例都会停在 BAND_DRAFT）。
- **测试**：`test/match/commands-offer.test.js` 最后 5 条（停在 BAND_DRAFT 等玩家、点掉后立刻离开、闸门不改变策略
  轮选时长、每档都有权重、实际抽 2000 局每张卡都出现）；`test/match/band-duplicates.test.js` **+14 行**配套（那两条
  用例测的是 bot 重复策略，替玩家选掉第 0 张再收尾）。

### 修：燃烧瓶永远抽不到（业主 2026-11-07「我为什么没抽到过燃烧瓶」）

- **根因**：抽取是**两段**的 —— `_drawCommandByRarity` 先按 `data/commands.json` 的 `rarities` 权重挑一个**阶位**，
  再在该阶位里挑一张。而 `rarities` 只有 1 阶（0.6）与 2 阶（0.4），**没有 3 阶**这一档，于是 `tier: 3` 的
  **燃烧瓶 / 定点爆破**永远进不了候选池。不报错、不红测试，界面上只是"怎么从来没见过燃烧瓶"；
  2 万局模拟里出现次数是 **0**。根因是 `tools/commands/roster.mjs` 那句注释写着"指令只有 6 张，所以压成两档"，
  而牌表里明明白白有两张 `tier: 3` 的卡 —— 注释与数据对不上，**没有任何东西核对两者**。
- **做法**：① `RARITIES` 补上 3 阶（0.16），权重重新归一（0.5 / 0.34 / 0.16 = 1）；修完之后这两张每局出现率约 **33%**
  （3 选 1 里至少见到一次）。② `tools/build-commands.mjs` 加了一条**构建期**校验：牌表里用到的每个 `tier` 都必须在
  `rarities` 里有正权重，否则 `validateCommands` 直接报错并点名是哪几张卡（这条校验在 `--check` 里跑，也就进了 CI）。
  ③ 运行时护栏加在测试里（见下）。
- **落点**：`tools/commands/roster.mjs`、`tools/build-commands.mjs`、`data/commands.json`。
- **测试**：`test/match/commands-offer.test.js` 两条运行时护栏 ——「每个用到的阶位都有权重」+「实际抽 2000 局，
  每一张卡都真的出现过」（后者不看理论、只看结果）；`node tools/build-commands.mjs --check` 通过。

### 改：战斗期指令的资金改成下回合扣（并修掉「战斗中花钱的卡永远点不动」）（DESIGN §44.20）

- **报障**（业主 2026-11-07「把战斗中消耗钱的改成下回合开始扣，因为休整期结束会清空钱」）：这句话指出的是一个
  **真 bug**，不是平衡问题。
- **根因**：`endPrep` 对绝大多数策略执行 `this.funds = 0`（`server/match/player/round.js`，只有 `leftoverKeptBands`
  里的策略保留余额）—— 也就是**进入战斗那一刻每个人的钱包都是 0**。而燃烧瓶要 1 资金、定点爆破要 2 资金，于是
  这两张卡从上线起就永远 `NO_FUNDS`、永远点不动。界面上只表现为"这张卡怎么灰着"，**没有任何报错**。
- **做法**（复用本仓已有的先例，不是新机制）：
  - `shared/commandFlow.js commandRejectReason`：资金判据加 `record.when !== 'battle'` 豁免 —— 判据**两端共用**
    （客户端置灰 / 服务端拒绝），改一处两边同时生效。
  - `server/match/player/commands.js useCommand`：战斗期卡不当场扣，改成 `this.commandDebt += cost.funds`
    （记在**成功之后**：被拒的卡一分不欠）。
  - `server/match/PlayerState.js`：新字段 `commandDebt`（与 `payoffDue` 分开记，理由与文案不同）。
  - `server/match/match/commands.js settleCommandDebt`：从收入里扣，扣不起就只扣能扣的、**不滚存**
    （与 `settleSpPayoffs` 同一口径；业主原话是「下回合开始扣」，没说「扣不起就欠着」）。
  - `server/match/match/phases.js startRound`：调用点紧跟 `settleSpPayoffs` —— 收入到账之后、休整期之前，
    所以扣的是"刚到的钱"，而商店看到的是已经付过账的余额。
  - **休整期的卡不变**：那时钱包是真的（刚发完本轮收入），当场扣最直观，也让 `NO_FUNDS` 立刻可判。
- **测试**：`test/match/commands-live.test.js` **8/8** 里三条（战斗中钱包为 0 也能打出燃烧瓶；回合开局从收入里
  扣掉那笔欠账；休整期的花钱卡仍按**当前钱包**判）。

### 修：战斗期的指令原本没有通道 —— 服务端扣了费、浏览器那场战斗从没收到过（业主 2026-11-07「战地急救不生效」）

- **现象**：战斗期用掉一张卡，服务端扣了费、记了账、公开视图里也出现了一条"效果"，但浏览器里那场战斗**从来没
  收到过它** —— 卡完全不生效，而且没有任何报错。
- **根因**：这个仓库的作战是**客户端权威**的（`docs/design/network.md` §14）：每个浏览器自己模拟自己那一场，服务端
  不跑它。而开战时随 spec 下发的 `spec.commands` 只覆盖**已经发生**的那些（重连补齐用），一张战斗中才用出去的卡
  发生在 `b.start` **之后**，既不能改 `m.public`（那是下一场开始时生效的道具通道），也没有一条 `b.*` 帧。
- **做法**：新增 S2C **`b.command { battleId, use }`**（`shared/protocol.js`），服务端推给这一场战斗的**每一个**观众
  （权威者 + 所有旁观副本）；`public/js/battle/runner.js` 的 `onCommand` 调自己的 `battle.applyCommand(use)`，由 sim 的
  指令队列按 `gt` 在帧边界结算 —— 与 `createBattleFromSpec` 的**预排队**走同一条代码路径，所以"实时收到"与
  "重连重放"结果一致。旁观副本**也要**应用它，否则两个人看见不同的战场。
- **落点**：`shared/protocol.js`（S2C `b.command`）、`server/match/match/commands.js`（登记 + 广播）、
  `public/js/battle/runner.js`、`server/sim/spec.js`（`SPEC_COMMANDS_KEY` 预排队 + `commandsFromSpec` 归一 +
  `COMMAND_QUEUE_CAP` 截断）、`server/match/match/clientCombat.js`（`fieldSpecWithCommands`：已经用过的指令随
  `b.start` 送到**每一个**后来连上的浏览器，否则重连之后那片火就不存在了；没有指令时返回原对象本身 `===`，
  普通 spec 逐字节不变）。
- **测试**：`test/match/commands-live.test.js` 前 5 条（战斗期用卡 ⇒ 服务端真的发出 `b.command`；两人连用两张
  `seq` 单调；旁观者 / 队友也收到同一条；假 battle 直接验接线形状；休整期卡**不会**发出 `b.command`）；
  `test/sim/commands-channel.test.js` 13/13（含"重连回来"与"一直在跑"在同一时刻看见同一片火）。

### 改：战斗类指令随协议等级放大（最高 3 倍）（DESIGN §44.22）

- **需求**（业主 2026-11-07「n1-19 的难度上升，指令数值固定不能适应，战斗类的增加随难度等级上升数值上升（最高 3 倍）」）：
  `data/commands.json` 里燃烧瓶是 1000/秒、定点爆破 2000 点，而 n19 把敌方生命抬到 **2.56 倍**、R14 起再乘 1.55 的
  回合爬升 —— 同一张卡在 N1 是清场工具，在 N19 敲不动皮。
- **做法**（业主给的三条逐条落地）：只有**战斗类**吃缩放（缩放只发生在 `server/sim/content/commands.js commandContext`
  那个文件里的效果**全是** `when === 'battle'`）；随**协议等级**上升（`shared/commandData.js
  commandDifficultyMul(level)`：0 级 = 1、1 级 1.11、19 级 3.00，线性单调）；**最高 3 倍**
  （`COMMAND_DIFFICULTY_MAX_MUL = 3`，19 级正好 3.000，超出表的等级封顶不越界）。
  **只缩 `damage` 与 `elementAmount`** —— 半径与时长是**规则**，3×3 变 9×9、10 秒变 30 秒都是另一个游戏；
  将来数据里加了别的伤害字段，也要在那个函数里**显式列出来**（漏一个的表现是"那一项不随难度涨"，不会报错）。
- **为什么倍率必须随 BattleSpec 一起下行**：战斗是客户端权威的，服务端复算与浏览器必须拿到**同一个**倍率，
  否则同一场战斗在两边算出两份结果摘要，而且**不报错**。所以：`Battle opts.protocolLevel`
  （`server/sim/Battle.js`，缺省 0）→ `buildBattleSpec` 只在 >0 时写 `spec.protocolLevel` 这个键 →
  `createBattleFromSpec` 读回来 → `battleOptsFromMatch`（三条构建路径的唯一公共入口）从 `owner.protocolLevel` 取，
  0 级不写键。**0 级 = 逐字节不变**：`commandScaledParams` 在 `mul === 1` 时返回**同一个对象**（不是深拷贝的
  等价物），与 `bossHitLimit` / `enemySelfDestructAt` 是同一条 KEY DISCIPLINE。
- **落点**：`shared/commandData.js`、`server/sim/content/commands.js`、`server/sim/Battle.js`、
  `server/sim/spec.js`、`server/match/match/battleOpts.js`、`test/helpers/battleHarness.js`。
- **测试**：`test/sim/commands.test.js` 最后 4 条（倍率单调且 0 / 19 两端正确、只缩伤害不动半径时长、**真实战斗里**
  N19 的燃烧瓶确实烧得更疼（约 3 倍）、休整期三张卡不吃缩放）。

### 改：指令卡卡面的视觉重画（业主 2026-11-07「指令系统目前太丑了只有一个方块加文字」）

- **报障**（业主对着截图说「指令系统目前太丑了只有一个方块加文字」）：旧版是 `rgba(8,11,10,.86)` 的一块矩形、
  左边一根 3px 薄荷条、三行左对齐的 `10px` 小字 —— 信息是对的，但读起来像表格的一行。三个具体问题：
  ① 六张卡里 `commandIcons.js` 明明画好了几何徽记，托盘却一次都没调用它，六张牌在余光里完全同形；
  ② 时机与代价抢同一条视线（都是 11px 一行小字）；③ 零状态反馈（可用 / 置灰 / 瞄准只靠 `opacity` 与边框色）。
- **做法**（数据与判定**一个字没动**，只重画外壳）：牌面 `clip-path` 切掉右上角 + 顶边一条 2px 时机色带
  （休整期 mint / 战斗中 amber）、`.3rem` 几何徽记 + 四角游标、阶位一枚罗马数字六边形（取 `--tier-N`；`tier`
  此前在界面上完全不可见）、代价两枚 chip（资金 = 金菱形、LP = 护盾，两个口袋两个颜色所以 `NO_FUNDS` 与 `NO_LP`
  不读字也分得开）、说明改成悬停浮层、瞄准加金色脉冲 + 四角游标 + 托盘下方一条「选择目标 · 地块」提示。
  **窄屏换形态而不是缩小**：`narrow && open` 时托盘变成竖排面板（每行一整张牌，带说明全文），向下长而不是
  向左右长；折叠按钮上加一条刻度条（每张牌一枚小方块，亮 = 现在能用）。
- **三条不能踩回来的线**：① 浮层是**纯 CSS**，不是 `components.js` 的 `Tooltip` —— `CommandTray` 必须能被
  `test/ui/commands.test.js` 当普通函数调用（无 DOM、无 hook 上下文）；② 浮层是按钮的**兄弟节点**，不是子节点；
  ③ 置灰的牌**不弹**浮层（它的说明就是牌面上那行红字理由）。
- **落点**：`public/js/ui/commandTray.js`、`public/css/screens/game-commands.css`、`public/js/ui/commandIcons.js`、
  `public/index.html`（样式表登记）、四个语言包 6 条新词条（`地块` / `免费` / `选择目标` / 三条点按提示）。
- **测试**：`test/ui/commands.test.js` **28/28**（卡面 model 来自数据不是硬编码、空托盘渲染成 `null`、右缘让开效果
  磁贴列与倒计时、`game-commands.css` 已登记进 `index.html`、徽记六张齐全、时机两色、刻度条、拖拽阈值等）。

### 改：瞄准态的三层反馈（业主 2026-11-07「选中的效果不明显」）

- **根因**：点完一张指令卡、还没点目标的那一小段时间，屏幕上原本**几乎没有任何变化** —— 卡片只改边框色，棋盘只在
  鼠标移到格子上时才亮落点预览。玩家点完卡把鼠标移回棋盘之前，看不出自己已经进入瞄准态。
- **做法**：三层一起回答，且**各自独立**（任何一层失效，另外两层仍然成立）：
  ① 卡片（金边 + 1.4 s 脉冲 + 四角游标齐亮，`game-commands.css .cmd-card.is-aiming`）；
  ② 棋盘（整盘一层**常驻**的淡金色底衬 + 十字准星光标，`marks.js CMD_AIM_VEIL` + `screens/game.js`）；
  ③ HUD（不参与瞄准的元件压暗：盟约条 / 效果列 / 顶栏元信息 / 队伍面板，`game.css .gm.is-cmdaim`）。
  两条实现细节：底衬用**独立的高亮 group**（`'cmdAimVeil'`，`highlightTiles` 的分组键就是 style 的 group 名），
  否则清落点会把整盘底衬一起清掉；底衬在 `rec.target !== 'tile'` 的分支里**也要画**（"我正在瞄准"对两种卡是一样的）。
  **没做的**：没有给棋盘加"可瞄准的格子"预高亮 —— 战斗期的干员卡目标是**战场单位**（不是棋盘棋子），两套坐标在
  这一层合起来会让"亮着的格子"与"真的能点"不一致。
- **落点**：`public/css/screens/game-commands.css`、`public/css/screens/game.css`、`public/js/screens/game/marks.js`、
  `public/js/screens/game.js`（瞄准态 + 拖拽起手 / 松手 + 棋盘点击接管）、`public/js/ui/commandTray.js`。
- **测试**：`test/ui/commands.test.js` 里瞄准提示条与拖拽那 6 条（拖拽阈值 8px、地块卡拖到格子 ⇒ drop 带坐标、
  拖到画布外 ⇒ cancel 不扣费、干员卡落在自己干员身上才 drop、对自己的卡拖出去 = 取消、没有起点不误判成拖放）。

### 修：战斗中点地块会被敌人挡住（业主 2026-11-07「战斗时使用指令点击地面好像会被敌人挡住点不了」）

- **根因有两处，都在这条路上**：
  ① 落点反查走 `view.boardTileAt`，而它有一条"指针下必须是 canvas 本身"的门（用来挡住顶栏 / 托盘 / 商店栏上的点击）。
  指针压在**一名敌人**身上时 `elementFromPoint` 返回的不一定是 canvas，于是这个完全合法的战场落点被反查成 `null`，
  一次点击就白丢了。而地块类卡（燃烧瓶 / 定点爆破）落在格子上，战斗期点一个有敌人的格子拿到的是 `pieceClick`
  （渲染器先 `battleUnitAt`，命中单位就发 `pieceClick`，`emitTileClick` 根本不会跑）—— 敌人扎堆的格子恰恰是这两张卡
  唯一的用途。
  ② 进战斗时**没有把休整期那一套棋盘映射收掉**：`prepXf` 只在 `setPrepField` 里被改写、而那条路只在休整期取景里走
  （最终攻势 / 隐秘核心的休整期用的是 `bossPrepField`，半场偏移 + L/R 镜像）。进战斗后镜头换了、棋盘按 1:1 画，
  但 `prepXf` 还留着 boss 那一套，于是 `pickBoardTile` 会把每一次拾取再翻一遍、算出来的格子错位。
- **做法**：渲染器在 `pieceClick` 的 payload 上直接带 `tile`（它**在这一刻就已经知道**是哪一格，没有理由再反查一遍）；
  `view.boardTileAtUnblocked` 给"已经确认过是棋盘手势"的调用点用（拖拽落下与瞄准点击）；`public/js/screens/game.js`
  的 `commandTileAt` 先走严格版、落空再走放宽版；进战斗时显式 `setPrepField(IDENTITY)`。
  另：瞄准期间**不许拖拽**（`editable && !commandAim`）—— 否则 drag.js 的 pointerUp 会在越过阈值后发 `pieceDrop`，
  玩家点干员的那一下会被当成一次非法落子吞掉，还会弹一句"无法部署在该位置"。
- **落点**：`public/js/render/app.js`（`boardTileAt` / `boardTileAtUnblocked` / `pieceClick` payload 的 `tile` /
  进战斗时 `setPrepField(IDENTITY)`）、`public/js/screens/game.js`（`commandTileAt` / `pickCommand` /
  `commandDragStart` / `commandDragEnd` / 两个棋盘点击 handler / `setCommandAim(null)` 的阶段边界回收）。
- **测试**：`test/ui/commands.test.js` 的拖放 6 条（同上）。

### 新增：【伊比利亚】盟约（第 24 条）+ 7 名干员改成引擎内容（不再是工坊包）

- **背景**：这一条盟约与相关干员此前是 `workshop/` 下的一份包，本版把它们搬进**引擎内容** —— 于是不装任何素材包、
  不装工坊包也能抽到、也能打。族内一共 **10 名**成员：4 名官方已有棋子（深靛 / 瑰盐 / 引星棘刺 / 流明）追加
  盟约归属，6 名自建棋子（蓝毒 / 海沫 / 旅骨 / 温蒂 / 艾丽妮 / 棘刺）。
- **做法**：
  - **数据层**：`tools/custom-ops.mjs` 在官方表被消费**之前**注入三处结构 —— 盟约文本与 bb（落到赛季表
    `bondInfoDict` + `effectInfoDataDict` + `effectBuffInfoDataDict`）、`IBERIA_CHESS`（6 名干员的 12 条棋子行，
    落到 `charChessDataDict` / `charShopChessDatas` / `chessNormalIdLookupDict`）、`CUSTOM_GARRISONS`（8 条特质，
    落到 `garrisonDataDict`），然后 `node tools/build-data.mjs --offline` 生成 `data/*.json`。
    **单一来源**是那个模块的导出（`IBERIA_BOND_ID` / `IBERIA_BOND_BB` / `IBERIA_CHESS` / `IBERIA_CHESS_IDS` /
    `IBERIA_TIER_OVERRIDES` / `EXTRA_BOND_MEMBERS` / `UNHIDDEN_VISIBLE` / `CUSTOM_EFFECT_KEYS`），
    `tools/build-data.mjs` 的 `validateAll` 也从它算数量、**不写死**。
  - **战斗逻辑**：`server/sim/content/bonds/iberia.js`，由 `server/sim/content/bonds.js` 的 `PARTS` 装载，与官方
    23 条同一条通道。数值全部从 `data/bonds.json` 的 `bb` 读 —— 改数据即生效，代码里不写死任何数值。
    三条效果：造成伤害给目标挂持续法术伤害（至多 10 层，每层每秒 攻击力 ×（`dot_per_stack` + `dot_per_layer` × 层数））、
    二档（5 名不同）持续伤害 ×2 并给目标减速（每层 −4%、封顶 −80%）、二档每次造成伤害有概率把伤害弹射到周围敌人
    （300% 攻击力法术伤害）。**重入纪律**：本模块从 `hit` 里造成伤害，所以自己打的伤害都带 tag 并在入口跳过 ——
    否则一个 AoE 会自我触发到嵌套保护把整个 tick 的 `kill` / `death` 记账一起吞掉。
  - **特质**（每人**恰好一条**，精锐行挂 `_b`、普通行挂 `_a`；挂载时先把这一对都从 `garrisonIds` 里清掉再挂，
    因为 build-data 的升级链会把普通行的 `_a` 带到精锐行，直接 push 会变成两条）：四处**自制 effectKey**
    —— `custom_iberia_sp_on_kill`（艾丽妮）与 `custom_iberia_ally_skill_gain`（温蒂）在
    `server/sim/content/garrisons/battle.js`；`SERVER_ADD_BOND_DISTINCT_TIER`（海沫）与
    `SERVER_ADD_BOND_BOARD_PRICE`（棘刺）在 `server/sim/content/garrisons/meta.js`。其余六人挂官方现有特质。
  - **干员的 kit**：蓝毒 / 海沫 / 旅骨从工坊 kit 迁入并包成官方契约（`kits/ops/chess_char_{2_20,3_90,3_91}-*.js`）；
    温蒂 / 艾丽妮 / 棘刺是**转发 kit**（`kits/ops/chess_char_{4_60,5_60,5_61}-*.js`，指向他们原有的官方 kit）。
    转发 kit 是**必需的**：`kitKeyOf` 只对「补位」「自选」两种 def 按 charId 回落，这三人做成店铺棋子后 `baseId`
    变成自己，三个查找键都命中不了 ⇒ 会静默掉到通用 kit。注册点 `server/sim/content/kits/index.js`。
  - **改阶的两枚官方棋子**（`IBERIA_TIER_OVERRIDES`）：引星棘刺 5 → **6**（业主指定；官方棋子 **id 不能改** ——
    kit 按 `chess_char_5_15_a` 注册，改 id 会掉到通用 kit，所以只改 `chessLevel`，代价是 id 的数字段与实际阶不一致，
    全库唯一的例外，记在 `docs/IBERIA-ENGINE-CONTENT.md`）；瑰盐 4 → **2**，并**放开**它原本的 `isHidden`
    （`UNHIDDEN_VISIBLE`），于是它进入可见棋子数。
  - **额外挂的官方盟约**：棘刺 → `arcaneShip`、温蒂 → `skillfulShip`、蓝毒 → `preciShip`。只改 chess 的 `bondIds`
    不够 —— 目标盟约的 `chessIdList` 也要收他们（`EXTRA_BOND_MEMBERS`），否则 build-data 的"每条 chess 的 bonds
    都能在 members 里找到"会报错，界面也会显示成无成员。
  - **参与禁用抽签**：`iberiaShip.weight = 10`，与官方 19 条常规盟约同权（业主 2026-11-07 指定）。早先写的
    `weight: 0` 会让它永远不可禁，像 投资人 / 调和 / 协防干员 / 绝技 那 4 条。判定点是 `server/match/pool.js` 的
    `drawDisabledBonds` 只收 `weight > 0` 的盟约；实测（normal，500 次抽签）被禁 **33.4%**（核心盟约 9 条里抽 3 条，
    正好 1/3）。被禁时**只有盟约全被禁的干员**才会进禁用名单。
  - **盟约正文的「受层数影响」**：`effectDesc` 的 `{i:fmt}` 按 `bb[descParamBaseList[i]] + bb[descParamPerStackList[i]] ×
    层数` 解析。早先 `descParamPerStackList` 写成 `[null, null, null]`，正文就永远显示 10% —— **业主 2026-11-07
    在 65 层时发现**；两处已是同一公式（`bonds/iberia.js` 的 `dotRatio` 与 `build-data.mjs` 生成的
    `effectDescParams`）。
- **落点**：`tools/custom-ops.mjs`、`tools/build-data.mjs`、`data/{bonds,chess,garrisons,effects,tokens,backups,
  moduleLevels,assets}.json`、`server/sim/content/bonds/iberia.js`、`server/sim/content/bonds.js`、
  `server/sim/content/garrisons/{battle,meta}.js`、`server/sim/content/kits/index.js` + 6 个 kit 文件、
  `docs/IBERIA-ENGINE-CONTENT.md`。
- **测试**：`test/content/bonds_iberia.test.js` **11/11**（3 人激活 / 5 人二档 / 核心盟约 / `weight 10`、黑板键齐全
  且顶层 bb 与 `env_gbuff_new` 逐键一致、`{0}` 数值随层数变化而不是写死、文本占位符与参数对得上、一档挂 DOT、
  叠层封顶 10 且每次命中重置、二档 DOT ×2 + 减速、弹射带自己的 tag 且不反触发、非【伊比利亚】不触发、
  层数影响、读不到记录时不抛）；`test/content/garrisons_battle.test.js` **27/27**（艾丽妮周围 12 格击倒回 3 技力、
  温蒂周围 4 格干员开技能 +1 层且自己开技能 +0）；`test/content/garrisons_meta.test.js` **32/32**
  （海沫按不同阶人数加层、棘刺按购买价格之和加层并夹到 `max_layer`）；`test/data.test.js`、
  `test/backups.test.js` **12/12**、`test/match/pool.test.js` **10/10** 的期望值随之更新
  （可抽干员池 75 → 72、核心盟约 8 → 9、"池外的可获 6★" 80 → 77、6 阶各档副本份额小幅移动 —— 这是池子变大的
  自然结果，不是算法改动）。
- **[ASSUMED]** 原文没给的量（每层比例、弹射概率、弹射半径）标 `[ASSUMED]`，全部放在 `bb` 里可直接改。
  「周围 N 格」统一按**曼哈顿距离、不含自身**读：温蒂的「周围 4 格」= 距离 1（正交四邻，正好 4 格），
  艾丽妮的「周围 12 格」= 距离 2（`= 1` 有 4 格 + `= 2` 有 8 格 = 12 格）；切比雪夫半径 2 是 24 格、对不上 12，
  所以这套读法是唯一能同时对上 4 与 12 的。「购买价格」读 chess 记录的 `price`（经济表 `chessPrice[tier]`，
  随阶 1:2 / 2:3 / 3:3 / 4:3 / 5:4 / 6:4）—— **别用 `sellPrice`**，本作 `chessSell` 每阶都是 1，用那个会让这条
  退化成"场上人数"。

### 修：递归闸门现在会记下每一条不同的环（0.19.49 只记得到每个事件名的第一条）

- **报障**（2026-11-06 两场 boss 局被强停的下游症状）：22:19 那场记下的是 `hookDepth:hit`；23:56 那场是另一个环
  （`damaged` 起头、漏进 `beforeStatus` / `statusApplied` / `fatal` / `kill` / `death`），但那一场**一条
  `hookDepth:damaged` 的新记录都没有** —— 诊断里只剩下那几个此前没出现过的事件名，第二条环整个不可见。
- **根因**：0.19.49 把格式化成本压下去时，去重键取的是 `hookDepth:<事件名>` 这个**纯 label**：同一个 label 的第二条、
  结构完全不同的环，只会计数、不再记 `errors[]`、不再打日志。省的是日志费，代价也是日志信息。
- **做法**（`server/sim/battle/hooks.js` `_depthError` / 新增 `_frameKey`）：去重键从 `label` 变成 `label|sig`，
  `sig` 是这一圈的**环指纹** —— 开帧时由「父帧指纹 × 16777619 ⊕ 帧名序号」算出的一个整数。
  **不拼字符串**：帧名在 per-battle 的 `_frameKeys`（`Map<string,int>`）里换一个序号，每个名字只在第一次出现时
  查一次表；之后每开一层帧只有一次 `Map.get` 与两次整数运算，**热路径不分配任何对象**。指纹只在**真的换了一条环**
  时才变，所以"环里换了 owner（同一圈、受害者变了）"仍然命中、仍然不重复格式化。上限 **8 条 / 事件名**
  （`MAX_DEPTH_SIGNATURES`）：到顶之后新指纹只计数、不再构造 `Error` / 求值 `_chain()`。
  **一个字不变的东西**：`errorCount` 每次违规照旧 +1（`MAX_BATTLE_ERRORS` 强停判据依赖它）、`errors[]` 仍是 100 条
  上限、首条记录的消息与栈逐字节相同、`_forceEndTooManyErrors` 与那句强停日志不变。
- **落点**：`server/sim/battle/hooks.js`、`server/sim/Battle.js`（`_frameSig` / `_frameKeys`，都是账本状态、
  战斗逻辑一行都不看）。
- **测试**：`test/sim/hook-depth-record.test.js` **7/7**（一条环转 100 圈 ⇒ 1 条记录且 `errorCount === 100`；
  同一场战斗里两条结构不同的环 ⇒ 2 条记录、各自带自己的 `chain`；环里换 owner ⇒ 仍 1 条；首条消息逐字节不变；
  记录条数被上限钉住而 `errorCount` 照旧；`_safe` 那条路同样按环去重；两场同样的战斗事件流与指纹逐位相同）。
  `test/sim/hook-depth-errors.test.js` **7/7**、`test/sim/diy-spring-cards.test.js` **5/5** 全绿。
- **不移动 golden**：只改诊断账本，实测把指纹改成恒定值前后 55 个 fast 场景的 digest 逐字节相同。

### 修：增量帧认得 `commandEffects` 这个顶层键（否则每一帧都退回全帧）

- **根因**：`MatchViews.publicView` **只在非空时**才写 `m.public.commandEffects`，所以它第一次出现时增量帧的基线里
  没有这个键 —— 不在 `server/viewsDelta.js` 的 `SCALAR_KEYS` 里就会让 diff `refuse('unknown top-level key')`，
  于是**每一帧**都退回全帧。不是错，但把增量帧的意义丢了。
- **做法**：`SCALAR_KEYS` 加 `'commandEffects'`（与 `hex` / `enemyHexes` 同一条理由）。它在"最后一条效果过期"的那些
  帧里会消失，那一下由 `gone` 收回。另在 `server/match/match/combat.js` 的 `startCombat` 显式 `resetCommandEffects()`
  —— **两道保险**（`commandEffectsView` 也按回合过滤），因为"列表无限增长"这类事只在很久之后才看得出来。
- **落点**：`server/viewsDelta.js`、`server/match/match/combat.js`、`server/match/match/views.js`。
- **测试**：[ASSUMED] 未找到专门钉这一条的测试；相关行为由 `test/match/commands.test.js` 的
  "公开视图里出现的是**效果**（没有 `commandId`）"间接覆盖。

### 修：进战斗时没把休整期的棋盘映射收掉（同一批点击问题的另一半）

见上面「战斗中点地块会被敌人挡住」的第二处根因 —— `public/js/render/app.js` 进战斗时显式
`setPrepField(IDENTITY)`。**这一条与那条是同一个报障的两个根因，拆开写只是为了指路清楚**：
一条在拾取那道门上（`boardTileAt` / `pieceClick` payload），一条在坐标映射的残留上（`prepXf`）。


## 0.19.50 — 2026-11-06

**【圣佑】的狙击不再每回合重新叠：累计子弹量改成整局累计；「交流」表情盘多了 3 页自绘表情。**

### 修：【圣佑】的「累计子弹量」改成跨战斗累计（业主 2026-11-06「每回合都要重新叠」）

- **报障**（业主 2026-11-06「有人说协议源石圣佑弹药伤害现在没有按照累积量造成伤害，现在问题是每回合都要重新叠，
  修复一下按照文本累计量造成伤害」）：狙击打出的伤害只按**本场**打掉的子弹量算，第二回合开打又从头算起 ——
  玩家看到的就是「每回合都要重新叠」。
- **根因**：计数器住在 per-battle store 里，战斗对象一换就归零。上一版（0.19.48）修掉的是「发射后清零」，
  累计仍**每场从 0 开始**；卡面当时写的是「**本场战斗**累计统计…」，业主 2026-11-06 把口径定成**整局**。
- **修法**（照 不屈余烬 `indomEmber` 的现成通道：battleInput → 战斗 → 战报 → `_addCumStats`）：
  - `server/match/hextech.js`：新增 `SANCTUARY_HEX_ID` / `sanctuaryAmmoTotalOf(ps)` / `bankSanctuaryAmmo(ps, pp)`，
    计数器键 `hex:hex_laterano_sanctuary:ammo`。
  - `server/match/player/round.js`：`battleInput` 把已累计的子弹量写进 **`PlayerBattleInput.hexAmmoTotal`**
    （> 0 才写，所以其他人的 battle input 逐字节不变）；`_addCumStats` 调 `bankSanctuaryAmmo` **SET** 回计数器
    （折两次无害）。
  - `server/sim/content/hexcards/stone_kjerag_laterano.js`：per-battle store 初始化时从 `ps.input.hexAmmoTotal`
    起算；`battleEnd` 把打完之后的**新总数**写进 `perPlayer[pid].hexAmmoTotal`。
    `ammoCounted` 仍是「本场新增」，`ammoTotal` 变成「本局累计」。
  - 战报通道：`server/sim/spec.js compactResult` 与 `server/match/fields.js validateClientResult` 保留
    `hexAmmoTotal`，`shared/protocol.js isPerPlayer` 校验它是非负整数。**它不进 `resultDigest`** ——
    客户端与服务器复算都从同一份 input 起算、走同一条确定性路径。
  - **防伪**：`validateClientResult` 只允许客户端把总数**往上**报（一场战斗不能把子弹吐回来），
    低于开打时那个数的战报整份打回复算（`bad('ammo total')`）。
  - 卡面（`tools/hextech/roster.mjs` + `node tools/build-hextech.mjs`）：改成「**本局**累计统计【拉特兰】干员
    消耗的子弹量（跨战斗不清零）」，`public/i18n/en.json` 的译文键随之更新。
  - **兼容**：不带 `hexAmmoTotal` 的输入（老战报 / 测试手搓 / 没这张卡）从 0 起算，与改动前逐字节相同。
- **测试**：`test/sim/hex-stone-kjerag-laterano.test.js` **43/43**（新增 3 条：第二场从上一局存下的 4 颗起算
  → 4 + 2 = 6，狙击按 6 × 325 结算；输入里没有这一格时从 0 起算；只有拥有者的战报带这个字段）；
  `test/match/hex-display.test.js` **8/8**（新增 2 条：`_addCumStats` 折回玩家后 `battleInput().hexAmmoTotal`
  带着它、SET 幂等、空战报不动它；没有这张卡时既不进计数器也不进 input）；
  `test/match/clientCombat-review.test.js` **22/22**（新增 1 条：只升不降、缺格合法、无该字段的 spec 不校验）。
- **golden 不移动**：协议源石不进 golden 语料；改动前后 golden 的失败集合逐字相同（基线本就红，见 0.19.49 记录）。
- **文档**：`docs/design/match.md` §29、`docs/changelog/0.19.md`「暂未发布」。

### 排查：2026-11-06 另外两场 boss 局被强停，**在本树上复现不出来**（钉住潜在环）

- **报障**（线上 123.60.85.255，build 4bd15d9d0a4f，2026-11-06 22:19 R14 / 23:56 R15）：两场 b1 boss 局中途静止、
  倒计时照走，最后被服务端按超时接管；日志 `hookDepth:damaged` / `:hit` / `:beforeStatus` 成环，
  两次都撞 2 万条错误上限 `battle force-ended as a timeout`。成环的帧 owner 是**自选（甄选）棋子**
  （`chess_char_5_diy1_b` / `chess_char_6_diy1_b`）。
- **排查结论**：部署树**已经包含 0.19.49 那道修**（`kitSpring.hitIn` 的反击带 `counter`，线上与本树一致），
  那两天的环**在当前工作树上复现不出来**。实测覆盖面（全部 `errorCount === 0`、零 hookDepth）：
  `data/chess.json` 全部 **270** 个棋子 × 三种簧；自选池 `backups.diy.ownedPool` 全部 **75** 名干员的
  **216** 条合法 `skillIndex` 组合 × 三种簧；真实隐藏波 `act1autochess_h08_02` / `_s` × 13 张 boss 图的全量 fuzz；
  以及约 **100** 场「自选干员 + 随机协议源石卡组」的整场 fuzz。上面每一种组合里簧的反击都真的打出来了
  （不是空场跑绿灯）。⇒ 线上那两次更可能是**进程版本**或**未进本树的外部内容**造成，而不是本树的现存代码路径。
- **仍然敞开的那条缝（本版钉住的东西）**：`server/sim/damage.js` 的 `isRetaliation` 只认
  `counter` / `reflect` / `springCounter` 三个 tag 与 `steadThorn` / `steadShare` 两个标记；
  **反击装甲**（`hexcards/armor.js`，`tags: ['hex:armor']` + `dmg.hexRiposte`）与**盾墙**（`hexcards/shieldwall.js`，
  `dmg.shellSplit`）都不在名单里。它们今天不成环，靠的是**各自模块内部的本地防环**，不是共享谓词 ——
  下游任何一个新 handler 只写 `isRetaliation(dmg)` 就会把环重新接上。这是「两道本地锁」而不是「一道共享闸」。
- **测试**：`test/sim/diy-spring-cards.test.js`（5 条）。钉的是**最贴近线上形状的组合**：自选干员扛簧、
  同时开反击装甲与盾墙，必须是零错误、零 hookDepth、且簧的反击与反击装甲的刺回都真的发生。
  它不是线上环的复现器 —— 文件头写明了这一点与上面那份覆盖面，免得下一个人重跑一遍。
  另加一条 `isRetaliation` 的单测，把「反击装甲 / 盾墙不在名单里、靠本地防环」这个现状钉成**断言**
  （将来若有人把它们并进共享谓词，这条会红，提醒他同步改注释与本地锁）。
- **反向验证（人工做过、未入库）**：把 `byEnemyAttack` 的 tag 排除临时去掉，
  `test/sim/spring-counter-loop.test.js` 立刻变红并打出
  `chain: projectile.onHit(enemy_9018_actrpa) > damaged(chess_char_2_08_a) > hit(…) > damaged(…) > …`
  —— 证明 0.19.49 那道闸是真的承重，不是碰运气。同理把 armor.js 的本地锁去掉**不会**变红，
  因为簧只对 `phys` 反击、而反击装甲的刺回是 `true` 真伤，两者咬不起来。
- **golden 不移动**：本版只新增一个测试文件与这条记录，`server/` 一行未改。

### 修：递归闸门现在会记下**每一条不同的环**（0.19.49 只记得到每个事件名的第一条）

- **报障**（2026-11-06 两场 boss 局被强停的下游症状）：22:19 那场记下的是 `hookDepth:hit`；23:56 那场是另一个环
  （`damaged` 起头、漏进 `beforeStatus` / `statusApplied` / `fatal` / `kill` / `death`），但那一场**一条
  `hookDepth:damaged` 的新记录都没有** —— 诊断里只剩下那几个此前没出现过的事件名，第二条环整个不可见。
- **根因**：0.19.49 把格式化成本压下去时，去重键取的是 `hookDepth:<事件名>` 这个**纯 label**：同一个 label 的第二条、
  结构完全不同的环，只会计数、不再记 `errors[]`、不再打日志。省的是日志费，代价也是日志信息。
- **修法**（`server/sim/battle/hooks.js` `_depthError` / 新增 `_frameKey`）：去重键从 `label` 变成 `label|sig`，
  `sig` 是这一圈的**环指纹** —— 开帧时由「父帧指纹 × 16777619 ⊕ 帧名序号」算出的一个整数。
  - **不拼字符串**：帧名在 per-battle 的 `_frameKeys`（`Map<string,int>`）里换一个序号，每个名字只在第一次出现时
    查一次表；之后每开一层帧只有一次 `Map.get` 与两次整数运算，**热路径不分配任何对象**。
  - 帧名序号只在**真的换了一条环**时才变，所以环里换了 owner（同一圈、受害者变了）仍然命中、仍然不重复格式化 ——
    0.19.49 那个「按环去重、不按 `_chain()` 文本去重」的关键性质原样保住。
  - **上限 8 条/事件名**（`MAX_DEPTH_SIGNATURES`）：指纹把「一场风暴的记录条数」从 1 条抬到「不同入口的个数」，
    而病态场景里入口可以很多；到顶之后新指纹只计数、不再构造 `Error` / 求值 `_chain()`，格式化成本仍然是常数。
- **一个字不变的东西**：`errorCount` 每次违规照旧 +1（`MAX_BATTLE_ERRORS` 强停判据依赖它）、`errors[]` 仍是 100 条上限、
  首条记录的消息与栈逐字节相同（前缀 / 上限 / 结尾 / `chain` 段）、`_forceEndTooManyErrors` 与那句强停日志不变。
- **测试**：新增 `test/sim/hook-depth-record.test.js`（7 条）：一条环转 100 圈 ⇒ 1 条记录且 `errorCount === 100`；
  同一场战斗里两条结构不同的环 ⇒ 2 条记录、各自带自己的 `chain`；环里换 owner ⇒ 仍 1 条；首条消息逐字节不变；
  记录条数被上限钉住而 `errorCount` 照旧；`_safe` 那条路同样按环去重；两场同样的战斗事件流与指纹逐位相同。
  `test/sim/hook-depth-errors.test.js` **7/7**、`test/sim/spring-counter-loop.test.js` **3/3**、
  `test/sim/combat.test.js` **24/24**、`test/sim/battle-budget.test.js` **4/4** 全绿。
- **反向验证**：把去重键临时改回 0.19.49 的纯 label（运行时替换 `_depthError`），上面那个「两条环」的用例立刻从
  2 条掉到 1 条 —— 这条测试是真的承重的。
- **不移动 golden**：本版只改诊断账本（`_depthKeys` / `_frameSig` / `_frameKeys` 都不参与战斗逻辑），
  实测把指纹改成恒定值前后，55 个 fast 场景的 digest **逐字节相同**；`errorCount` 与 `errors[]` 语义也一字未动。

### 新：「交流」表情盘多了 3 页自绘表情（18 张）

- 表情盘从 6 页变成 **9 页**：官方 6 页原样不动，后面接 3 页本作自己的表情
  「虫动·新」「米米子·新」「综合」，每页 6 张，仍是官方的 3×2 格子版式。
- 18 张图直接进仓库（`public/emotes/<id>.png`，128×128 带透明通道），**不再依赖素材下载或本地客户端提取**：
  没装素材包、没本地客户端的机器也能看见。
- 服务端按官方那套放行：`g.emote { id }` 的白名单从「36 个官方 id」扩到「36 个官方 + 18 个自绘」
  （`shared/customEmotes.js`；`shared/protocol.js` 的 `C2S['g.emote']` 读它），1 秒冷却、观战者不能发、
  AI 队友不参与，全都和官方表情一致。
- 官方目录一个字节没动：`EMOTE_THEMES` / `EMOTES` 仍是 6 套 × 6 张 = 36，
  `data/emotes.json`、镜像下载计划、AI 队友用的仍是官方那份。
- 回归测试：`test/ui/emotes-custom.test.js`（18 个 id、协议白名单、美术文件与尺寸、9 页的分页与记忆主题）。

更新后请按 Ctrl+F5 强刷一次（客户端缓存跟着版本号换）。


## 0.19.49 — 2026-11-06

**修「好多人说卡飞」：一条引擎级的 ping-pong 环、一次 CPU 被日志吃满、以及 11 万个白跑的素材 302。**

### 修：受击反伤 × 「碎铳之簧」的反击会互相触发（2026-11-05 两场战斗被强制结束）

- **现象**（2026-11-05 21:49 / 21:53，JCTK 十人房）：战斗进行中突然静止，倒计时照走，最后被服务器按超时接管。
  服务端日志里 `[sim] hookDepth:damaged failed: hook nesting deeper than 32` 刷了 1027 条，
  两次撞上 2 万条错误上限被强制结束。
- **根因**：`kitSpring`（`enemy_9018_actrpa` 法术簧）的反击带 `tags: ['springCounter']`，而受击反伤干员的
  判定函数 `byEnemyAttack` 只排除 `counter` / `reflect` 两个 tag —— 它**本来就是设计来挡 ping-pong 的**
  （注释原文：「another counter / reflection (tags 'counter' / 'reflect': no ping-pong)」），
  只是「簧的反击」不在那份名单里。于是：干员打簧 → 簧反击 → 干员受损 → 干员反伤 → 再打簧 → 簧反击 → …
- **修复**：簧的反击同时带 `counter`，与 `op-judge` / `op-hsgma2` 等既有写法一致。
  **官方反伤本来就只在「受到攻击」时触发**，而簧的反击是一次反击 —— 这不是削弱谁，是把漏掉的那一格补上。
- **回归测试**：`test/sim/spring-counter-loop.test.js`（泡泡 × 法术簧）。该测试在修复前**红**、修复后**绿**，
  并另外钉住「敌人普通攻击打泡泡照样反伤」，确认没有把反伤关死。

### 修：递归闸门每圈都在白做工（这是「服务器 CPU 被打满」的那一半）

- 每次撞到嵌套闸门都会 `new Error(...)`（抓完整调用栈）＋ 拼一次调用链字符串，
  而 `_handlerError` 对重复的同一条错误**从第二条起直接丢弃**。线上那次 `errorCount` 冲到 20001，
  意味着两万次格式化全部白做 —— 单核 CPU 从 5% 涨到 15–18%。
- 现在只在**第一条真正会被记录**的违规上付这个代价；`errorCount` 照旧每次 +1
  （`MAX_BATTLE_ERRORS` 的强停判据一个字没动），`errors[]` 与日志首行逐字节相同。
- **不改战斗结果**：golden 场景在改动前后逐位相同。

### 改：语音 / 音效改由本站直出（不再 302 到外部素材站）

- 线上曾把**全部** `/media/*` 302 到外部 CDN，而服务器本机就有那 11 610 个音频文件（374 MB）。
  实测本机直出 **2–7 ms**，绕道 CDN 是 **0.25–0.84 s** —— 当天 50.7% 的请求（112 204 次）都花在这条绕路上，
  且那些 302 响应**没有任何缓存头**，浏览器每次都要重走一遍。
- 现在 `/media/*` 全部本机直出。URL 带内容哈希时响应 `Cache-Control: public, max-age=31536000, immutable`，
  浏览器一年内不再回来问；哈希对不上时自动退成 `no-cache`（换素材后不会吃到旧字节）。
- 顺带修了 Service Worker 里一个断点：`mediaCandidates()` 把哈希段拼到了 `/assets/audio/` 后面
  （正确位置是 `/assets/` 后面），导致装了资源包的玩家每条语音都查不中缓存、白回 412。

### 改：开局数据帧只编码一次（省 CPU）

- 同一战场的战斗快照对每个观战者内容完全相同，原来每人各做一次 `JSON.stringify`。
  10 人房实测 `_emit` 里 83% 的 CPU 花在这上面，现在一帧只编一次，**下发的字节一个都没少**。
- 另把背压红线收紧（快照堆积 256 KB 起丢、发送队列 8 MB 断线），并在断线日志里写明是谁、多少字节。

更新后请按 Ctrl+F5 强刷一次（客户端缓存跟着版本号换）。

### 新：「交流」表情盘多了 3 页自绘表情（18 张）

- 表情盘从 6 页变成 **9 页**：官方 6 页原样不动，后面接 3 页本作自己的表情
  「虫动·新」「米米子·新」「综合」，每页 6 张，仍是官方的 3×2 格子版式。
- 18 张图直接进仓库（`public/emotes/<id>.png`，128×128 带透明通道），**不再依赖素材下载或本地客户端提取**：
  没装素材包、没本地客户端的机器也能看见。
- 服务端按官方那套放行：`g.emote { id }` 的白名单从「36 个官方 id」扩到「36 个官方 + 18 个自绘」，
  1 秒冷却、观战者不能发、AI 队友不参与，全都和官方表情一致。
- 官方目录一个字节没动：`EMOTE_THEMES` / `EMOTES` 仍是 6 套 × 6 张 = 36，
  `data/emotes.json`、镜像下载计划、AI 队友用的仍是官方那份。
- 回归测试：`test/ui/emotes-custom.test.js`（18 个 id、协议白名单、美术文件与尺寸、9 页的分页与记忆主题）。

## 0.19.48 — 2026-11-05

**把 2026-11-04 的两条改动一起发出去（【圣佑】效果栏的累计狙击伤害、【复制】只复制你自己抽到的协议源石）。**

### 改：效果栏给【圣佑】的狙击伤害加一行「本局累计狙击伤害」（业主 2026-11-04）

- **需求**（业主 2026-11-04「能否给源石协议圣佑狙击的伤害也统计一个文本，像灵魂炸弹一样显示出来」）：【圣佑】
  （`hex_laterano_sanctuary`）每 3 秒狙击一次、伤害是「累计子弹量 ×325」，但打出去多少伤害玩家看不见。
  【灵魂炸弹】早在 2026-10-29 就把「本局累计治疗量」显示在效果栏（那张卡的本局累计），【圣佑】照同一个做法来一行。
- **做法**（与灵魂炸弹同一条通道，不另存一份数）：
  - 战斗半边（`server/sim/content/hexcards/stone_kjerag_laterano.js`）：每发狙击把 `dealDamage` 的返回值（真正落到
    HP 上的伤害 —— 减伤 / 闪避 / 护盾之后，与伤害统计面板同一条口径）累加进 per-battle store，战斗结束写进战报
    `perPlayer[pid].hexSnipeDamage`。
  - 战报（`server/sim/spec.js compactResult`、`server/match/fields.js validateClientResult`）：客户端战报里这一格也
    保留（只在 > 0 时出现，所以没狙击的战斗战报逐字节与从前相同）；它**不进 `resultDigest`** —— 只影响显示、不结算
    任何东西，与 `creditedKills` / `coinsHex` 同一条理由。
  - 对局侧（`server/match/player/round.js _addCumStats`）：存成玩家计数器 `hex:hex_laterano_sanctuary:snipe`
    （跨战斗累加，与灵魂炸弹的治疗量同一条规则），只有拥有这张卡的玩家才存。
  - 效果栏（`server/match/player/views.js`）：卡面文字后追加「（本局累计狙击伤害：N）」，N > 0 时瓦片角标也显示它
    （角标走 HUD 的万/亿格式化，六位数不会撑破瓦片）。两张卡的这条规则合并成一张小表 `HEX_MATCH_TOTALS`，
    灵魂炸弹那一行逐字不变。
- **测试**：`test/sim/hex-stone-kjerag-laterano.test.js` 新增 4 条（数的是实际伤害而不是名义值、战斗结束写进战报、
  没有狙击时不写这个字段、只有拥有者的战报带它）；`test/match/hex-display.test.js` 新增 3 条（效果栏读的就是那个
  计数器、没有这张卡时不进计数器、`compactResult` 的形状与 `resultDigest` 不变）。
- **[ASSUMED]** 卡面没写「统计的是哪种伤害」：数的是**实际**伤害（减伤 / 闪避 / 护盾之后），与伤害统计面板同一条
  口径，而不是名义上的「累计子弹量 ×325」。

### 改：【复制】只能复制「你自己抽到的」协议源石（业主 2026-11-04）

- **现象**（业主 2026-11-04「能让协议源石复制只能复制自选协议吗？」）：【复制】`hex_replicate` 会把**队友**在三选一里
  挑的团队卡（【战争机器】/【共鸣协议】这类 `team: true` 的卡）复制一份给我 —— 群里紧邻的一句把毛病说得很清楚：
  「他会先复制成队友选的全体增益的海克斯」。玩家看到的就是这张卡在替别人挑过的东西买单。
- **根因**：候选池取的是 `ps.effects` 里**我拥有的一切** `hex:<id>` ref（`server/match/hextech.js`
  `drainPendingHexCopies` 里那段逐个 ref 的遍历）。可这个数组里的卡并不都是我挑的：团队卡是队友挑的，只是按
  `applyHex` 的 targets 发到我身上；二次抽取、镜像协议、潘多拉换回来的、换牌 / 策略授予 / 测试场给的也全都不是
  我的选择。同一条口径还漏到了「留到下一张」上（业主 2026-11-01 的保留效果）：等着的【复制】会把**任何**一张路过的
  获得都兑现。
- **修法**：**候选池只有我自己在三选一里挑中的那些**，判据是 ref 上的 `data.selfPicked`。
  - **谁写它**：`applyHex` 的 `opts.selfPicked`，而**唯一**传 true 的调用点是抽卡本身
    （`server/match/match/hexDraft.js _applyHex` → `applyHex(this, ps, hex, { selfPicked: true })`）。盖章条件带
    `p === ps`：团队卡按 targets 发到**队友**身上的那一份不盖 —— 这正是业主报的那条。
  - **读法**：新增导出 `selfPickedHexIds(ps)`（`server/match/hextech.js`，按获得顺序去重）。候选池与「留到下一张」
    的兑现都走它。
  - **副本不是自选**：`applyCopiedHex` 明确传 `selfPicked: false`。否则「复制 → 副本 → 再复制」会成为绕开新口径
    的无限链。
  - **只升级不降级**：一张卡若先以「别人给的」身份进过收藏（无章），之后我又在抽卡里自己选到了同一张，`addHexRef`
    会给已有的 ref **补章**（原地升级）；反过来永远不会把已经盖上的自选章抹掉。
  - **「留到下一张」跟着同一条口径**：`resolveWaitingReplicate` 新增 `selfPicked` 参数，非自选的获得直接返回 0、
    【复制】继续留着等 —— 不这样收口的话，「留到下一张」就是绕开新口径的后门。没得复制时仍然**不消失**（2026-11-01
    的口径不变）：手上只有别人给的卡时，它留着等下一次自选。
  - **卡面**：`tools/hextech/roster.mjs` 的 `hex_replicate` `desc` 随之改写，`data/hextech.json` 由
    `node tools/build-hextech.mjs` 重新生成。措辞是业主选的口径 B —— 卡面写「随机复制一个**你自己抽到的**协议
    源石」，**不写「自选」**：本仓库里「自选」已经是「自选编队 / DIY 干员槽」的专用词，写在协议源石卡面上会让玩家
    以为在说干员。（文档与代码里仍用「自选 / `selfPicked`」指这条规则本身。）`desc` 不是 i18n msgid，四个语言包
    不动。
- **测试**：`test/match/hex-replicate-doll.test.js` 末尾新增 4 条 ——「只复制**自己选的**，不复制别人塞过来的」「手上
  只有别人给的卡时**不复制也不消失**」「等着的【复制】不会被一次『别人给的』获得喂掉」「团队卡的队友没有『自选』它」，
  该文件 9/9 绿；改动前这四条里的前两条会红（旧池子不看 `selfPicked`）。既有用例里那些「直接 `applyHex` 塞卡再让
  【复制】挑」的按新口径给塞进去的卡标上自选（`test/match/hex-owner-2026-11-01.test.js` 两条，12/12 绿）。
  **golden 不移动**：这是备战层的规则，不进战斗模拟。
- **文档**：`docs/design/match.md` 末尾新增「协议源石：【复制】只能复制「自选」的那一枚」一整节，`docs/history/0.3.3.md`
  的 §40.13 记下这次改口径与它的理由。

## 0.19.47 — 2026-11-04

**把 2026-11-03 ~ 11-04 的五条修复一起发出去（时装上限、锻炉百变、塔露拉 S2 隐匿、潘多拉换牌、燎原部署位）。**

### 修：官方时装的头像 / 立绘 / 局内模型都受「干员时装设置上限」限制（业主 2026-11-04）

- **现象**（业主 2026-11-04「修复官方时装:头像、立绘与战斗模型关于干员时装有设置上限的问题」）：官方时装包
  （`workshop/official-skins/`，**276 套 / 174 名干员**）装上之后，只有**前 64 名**干员选定时装会生效；
  第 65 名起，头像、立绘、棋盘上的模型**三样一起**什么都不变，界面上也没有任何提示 —— 看起来像「这套时装没图」
  或「这个干员不支持时装」。
- **根因**：`shared/protocol.js` 的 `APPEARANCE_LIMITS.picks` 写的是 **64**，注释给的理由是「一间房最多就这么多
  干员」。那个数字量错了对象：`room.appearance.picks` 是**按干员**记的（`{ [charId]: { skinId } }`，一名玩家
  给自己名单里的每一名干员各选一套），上限该是**整份干员名单**的大小，而不是房间的座位数（1–4）。
  `public/js/ui/skins.js` 的 `parseStoredSkins` 把协议上限当成**选择的唯一解析点**（store 初值、每次编辑、
  发出去的那一帧都过它），于是第 65 条起在这一层就被 `break` 掉 —— 既没存进 `sp.pref.skins`，也没进
  `appearancePayload`，客户端自己的解析链（`portraitChain` 与 `render/skinSpine.js` 都读同一份选择）自然也就
  拿不到它。三样一起失效，是因为它们共用这一个来源。
- **修法**：`APPEARANCE_LIMITS.picks` 改成 **256**，并把「它量的是什么」写进同一处注释（不再是「一间房的座位数」）。
  数字的两条依据：
  - **名单规模**：`data/assets.json chars` 216 名，`data/chess.json` + `data/backups.json` 去重 215 名 ——
    256 装得下整份名单，还给内容包新增留了余量；
  - **帧大小**：一条 `picks` 每项最坏 `{"<64 位 charId>":{"skinId":"<64 位 skinId>"}}`，256 项 ≈ 37 KB，
    仍在 WebSocket 的 **64 KB 单帧上限**（`server/http/websocket.js WS_MAX_PAYLOAD`）之内；官方时装包覆盖的
    174 名实测 8.2 KB（4 座房一整帧 `room.state` 里的外观那部分约 33 KB，20 座约 165 KB —— 后者是**广播**方向，
    服务端不受入站上限约束，客户端也不拒收）。
  - 客户端那一行 `SKIN_PICKS_LIMIT` 仍**引用**协议那一格（不存第二份数字），只把注释改成同一个口径。
- **测试**：`test/ui/skins.test.js` 新增「上限量的是『整份干员名单』，不是一间房的座位数」——按官方时装包实际覆盖的
  174 名干员各选一套，钉住四件事：上限 ≥ `assets.chars` 的 216 名、`setSkins` 之后 174 条**一条不丢**、
  发出去的那一帧也是 174 条且仍过 `isAppearanceMsg`、以及 256 条最坏形状的一帧小于 64 KB。把上限改回 64 时这条红
  （`skins` 19/19 → 20/20 绿）。`test/ui/portraitChain.test.js`、`test/render/skin-spine.test.js`、
  `test/render/spine-skin.test.js` 与 `skins` 一起 4 套全绿 —— 它们读的都是同一条通道，形状没变、只是条数上限变了。
- **没动的**：协议形状、`isAppearanceMsg` 的判据、服务端的存 + 广播（`server/lobby.js appearance()`：浅合并、
  只转发不判定）都一个字没改；64 从来不是安全边界（服务端看不见包内容，`skinId` 是否存在由画的一方回落），
  所以这是一次**上限口径**的修正，不是协议变更。`PROTOCOL_VERSION` 不动（既有客户端发 ≤64 条照旧合法）。

### 修：【锻炉】把两件装备融合成【百变】之后，里面的装备效果全都不再响应（业主 2026-11-04）

- **现象**（业主 2026-11-04「修复熔炉融合两个商业包装方案成为百变，会让商业包装方案失效的问题」）：两个【商业包装
  方案】装在同一个干员身上，被【锻炉】融合成【百变】之后，「每出售 8 名干员获得 1 名同盟约干员」再也不触发 ——
  分开穿在两件装备位上的时候照常计数，一融合就彻底不动了。
- **根因**：百变是**一件**装备片（`{ id: 百变, merged: [a, b] }`，只占一个装备位），而备战派发器遍历「已装备的
  道具」时按**装备片自己的 `id`** 去找处理器（`effectsMeta.js` 第 5 步：`item:${itemKey(it.id)}`）。融合之后那一行
  只剩百变，于是它去找 `item:chess_item_9_97_e` —— 这条记录是纯 MARKER，**没有任何内容注册**，`reg.get` 回空，
  里面的两件装备一个 `onSold` / `onRoundStart` / `onGain` 都不会跑。受影响的正是全部 4 个走「已装备道具」这条
  遍历的内容：【商业包装方案】（`onSold`）、【博士投影】（`onRoundStart`）、【突变细胞】（`onBattleResult`）、
  【天师古鼎】（`onGain`）。战斗侧一直是好的（`battleInput` 早把 `merged` 展开成两个 id），所以只有备战侧会错。
- **修法**：
  - 派发器的装备遍历改走 `wornItems(holder)`：**融合件展开成它吞掉的那两件**，一件一个处理器 —— 与
    `shared/morph.js itemRecs` / `itemIds` 早就对「盟约成员 / 同构体配对」做的那条展开**同一条规则**，不另写一份。
    未融合的装备逐字不变（`slot === item`，走原来的路径）。
  - 每件组件带**自己的 uid**：融合时 `applyForgeFusion` 把两个组件片原本的 uid 记进 `mergedUids`（组件自动进阶时
    跟着一起留着）。处理器是按 `piece.uid` 记自己那份计数器的（`pack:<uid>`、`cauldron:<uid>:<round>`）——
    两个组件共用一个 uid 会**算成一份的两倍**，而不是两份。实测两个【商业包装方案】融合后各自计数：第 7 次出售
    两份**同时**各发一名干员，第 8 次两份各自从 1 重新开始。
  - `PlayerState.find(uid)` 现在认得组件 uid，回它所在的那件百变：否则组件处理器里每一个
    `ctx.piece(uid)` / `ctx.destroyPiece(uid)` 都是空。
- **验证**：`test/match/hextech.test.js` 新增「锻炉: 融合成百变之后，里面的商业包装方案照旧计数并发放（业主
  2026-11-04）」——两条【商业包装方案】融合成百变，先钉前提（`mergedUids` 正是那两件原本的 uid、装备行只有一件），
  再逐次出售：6 次什么都不发、第 7 次两份**各**发一名、计数器各自归零、第 8 次各自从 1 起。把 `wornItems` 换回
  按 `it.id` 找处理器时这条红（已验证），其余 85 条绿 ⇒ 86/86。
- **文档**：`docs/META.md` 的「百变穿着两件」一段补上备战派发器这一半。

### 修：塔露拉 2 技能的反伤与溅射都打不到隐匿敌人（业主 2026-11-04 两条）

- **现象**（业主 2026-11-04 先「修复一下塔露拉2技能反伤不能伤害隐匿敌人的bug」，再「塔露拉2技能反伤溅射应该也要能
  伤害隐匿敌人」）：自选干员塔露拉（`char_4247_oxi`）的 S2「阂断骤雪」被敌人打中时照常触发（庇护、叠层都对），
  唯独「对攻击来源造成塔露拉攻击力一定比例的范围法术伤害」这一下**对隐匿的敌人一点伤害都没有**；把攻击者本人
  放开之后，**它周围的溅射同样打不到旁边的隐匿敌人**。
- **根因**：S2 (b) 取反伤目标的两条路都写成了**索敌**——`canTargetEnemy`（索敌判定）与 `Battle.foesInRadius`
  （范围效果能选中谁）都会剔掉未被阻挡的隐匿敌人（`targeting.js enemyStealthed`），于是目标列表里根本没有攻击者，
  循环空转、`dealt = 0`、连治疗都没有，`counter` 特效照放。
  **反伤不是索敌，是直接选中**：PRTS 异常效果「'直接选中'的能力…不受这些仅在选择时生效的异常效果制约」，PRTS 反伤
  备注也明写「反伤效果会直接选中伤害来源」。仓库里年 S2 铜印、斩业星熊 S1 恶业苦果、斥罪 T2 荆棘环身三处早就带
  `ignoreSelect: true` 直接打来源，塔露拉这一份是唯一的例外。
- **修法**（`op-oxi.js`，S2 (b)）：一半一半，**两半现在都打到隐匿**——
  - **攻击者本人**：仍是直接选中，不再过 `canTargetEnemy`，伤害实例带 `ignoreSelect: true`（与那三处反伤一致）；
  - **它周围的溅射**：改走新增的 `foesInRadiusWithStealth`（同一套中点判定，但**不跳过隐匿**，与
    `content/dsl/vocab.js` 的 `includeStealth` 同一写法）。**这是业主（维护者）的明确决定，刻意偏离引擎默认的
    PRTS 作战机制 §AOE伤害判定**（「AOE的判定是对攻击范围内的每个可以被选中的敌人进行判定」）——仓库里其它所有范围
    效果仍守那条；只有这一个溅射不守，按维护者的裁定来，kit 头注释里写明这是 departure。
  - 连隐匿都算的**溅射圆**仍然排除 `hidden`（隐身战场的「不可见」，`dealDamage` 开头就拒绝）与 `untargetable`
    （不可选中）——与「隐匿」不是一回事，这里只放开隐匿。**攻击者本人**照旧是直接选中，因此它即使是 `untargetable`
    也照样吃反伤（与年 / 斩业星熊 / 斥罪三处反伤同一口径）；`hidden` 对它也一样由 `dealDamage` 拒绝。
  - 强度、类型、tag、治疗口径一字未改（倍率仍是该形态记录里的 `retaliate_atk_scale`——rank 4 是 170%、rank 7 是
    230%——法术、不可闪避、`tags: ['counter', …]`）。
- **测试**：`test/content/op_oxi.test.js` 一条「S2 阂断骤雪 反伤与溅射都打到隐匿敌人（业主 2026-11-04 两条）」——
  用一名**远程**（不被阻挡，所以真的还在隐匿）敌人挂 `flags: { stealth: true }`，先钉三条前提（它确实隐匿、
  `foesInRadius` 与 `enemiesInKeys` 都不选它），再断言它照样吃满反伤且 `dmg.ignoreSelect === true`；后半段在它旁边
  再放一名隐匿假人，断言**两者都被溅射打到**（都在 `ability_range_radius` 内）、且假人真的掉血。两条都已验证会红：
  把 `foesInRadiusWithStealth` 换回 `foesInRadius` 时这条红、其余 16 条绿。
  17/17（16 既有 + 1 新增）；关联套件 69/69（`feedback5-counters-any-damage` / `feedback2-stealth-splash` /
  `combat` / `op_judge` / `op_nian` / `op_hsgma2`）。golden 语料不含塔露拉，不移动。
### 修：第 6 回合换牌换出【潘多拉魔盒】，手上的协议源石少一张（业主 2026-11-03）

- **现象**（业主 2026-11-03「修复一下第六回合刷新更换源石协议的时候如果出了潘多拉，潘多拉没有将本身替换成另外一个
  源石协议就消失导致少了一个协议源石的bug」）：第 6 回合点卡换牌，换回来的那张如果正是【潘多拉魔盒】，换完之后手上的
  协议源石比换之前**少**。
- **根因两条，都在 `server/match/effectsMeta.js makeCtx().replaceHexes`**（潘多拉「把已拥有的全部协议源石换成 3 阶」
  的实现，每张换回来的卡都重入 `applyHex`）：① **换回来的张数没守住** —— `addHexRef` 是「一张卡一个 ref」，而旧实现
  每次**独立**从 3 阶池里抽，抽重了就在去重里被吞掉（实测 5 张换完剩 3–4 张）；② **潘多拉能把自己抽回来** —— 卡面是
  「更换为」另一张 3 阶卡，抽回自己会立刻再触发一次整轮替换，一路撞到派发器的 `MAX_DEPTH`（6）后静默停下，手上只剩
  最后那一张（实测 4 张换完剩 1 张）。旧注释写着「cannot be drawn back as its own replacement」，代码却只按阶位过滤
  了池子。
- **修法**：替换池排除 `hex_pandora`（新常量 `server/match/hextech.js PANDORA_HEX_ID`）；换回的卡按 `taken` 去重抽，
  池子抽干时把多出来的那几张发成**同一张卡的第二个 ref**（`applyCopiedHex`，与策略「管理员」/【复制】同一种「第二
  份」，该函数因此改为 export），于是「换掉几张就换回几张」永远成立。一张可换的 3 阶牌都没有时一张都不动。池子
  （`hexPoolFor`：禁用 + 未激活盟约的专属卡）与随机流（本局 `rngHex`）都不变，重放确定性不变；`g.hexRecycle { ids }`
  的协议形状一个字节没动。
- **测试**：`test/match/hextech.test.js` 新增两条 ——「换回来的张数 = 换掉的张数（3 阶池抽重了也不许少一张）」
  与「抽不到它自己 —— 否则它再跑一次整轮替换，最后只剩一张」。两条在旧代码上都失败（前者 6 张换回 3 张、后者 5 张
  塌成 1 张），修完全绿；`hex-recycle` / `hextech` / `hex-exclusive` / `admin-round-hexes` / `fuzz` /
  `equip-cap-ceiling` / `hexBans` 109/109。**golden 不移动**：备战层规则，不进战斗模拟。
### 修：人事部文档之后再拿【燎原】，部署位只有 10 而不是 11（业主 2026-11-03）

- **现象**（业主 2026-11-03「人事部文档使用后再获得燎原这个协议源石，人口并不会变成11人口有bug」）：先用
  人事部文档（部署位抬到 9）再拿【燎原】（部署位 +2），部署位停在 10；反过来先拿【燎原】再用人事部文档也是 10。
- **根因**：`PlayerState.deployCap` 原先是 `max(底数 + 增减量, 下限)` —— 增减量加在**底数**上，下限随后只跟这个和
  取大。底数 8 被【燎原】抬成 10 之后，人事部文档那个 9 的下限就再也不起作用：本该是「9 再加 2」= 11，被算成了
  「8 加 2」= 10。
- **修法**：口径改成 `max(1, max(底数, 下限) + 增减量)` —— 底数**先**抬到下限、**再**加增减量。两份收益互相独立，
  顺序不改变总数：先文档后燎原 = 8 → 9 → 11，先燎原后文档 = 10 → 11。`deployCapMin` 仍然记「抬到至少几」，所以
  第二份人事部文档照旧不再叠加。
- **测试**：`test/match/hex-exclusive.test.js` 新增两条 —— 两种获得顺序都得到 11、第二份人事部文档不叠加且燎原的
  +2 落在下限之上（11/11）；`items` / `merge` / `board` / `facing` / `hex-exclusive` 121/121 绿。

## 0.19.46 — 2026-11-03

**【特限恢复】下未精锐（普通形态）的干员：模组区块始终显示、局内可以更换，三处客户端与服务端读同一份 3 级记录。**

- **为什么**（业主 2026-11-03：「有特限恢复时，未精锐干员只有1、2技能能显示模组，而且不能更换。完善」）：
  根因不在模组本身，在**干员调配里存了什么**。`shared/protocol.js checkLoadout` 只留**不等于默认**的条目
  （`if (skill === opt.defaultSkill && module === opt.defaultModule) continue`），模组是**跟着技能那一条**存下来的 ——
  所以只有「技能离开了默认档」的干员（1、2 技能）才在 `room.loadout.entries` 里有一条，才带着模组；用默认技能的
  干员根本没有条目 ⇒ `shared/loadoutRecord.js selectedModuleOf` 拿不到任何东西 ⇒ `ui/detailPanel.js` 的
  `lo?.module` 为假、整个「模组」区块不画，也就没有可点的更换行。「1、2 技能能显示」正是「那两个技能不是默认技能」
  的同义反复。
- **做了什么**：
  - **判据只有一份**：`shared/loadoutRecord.js` 新增 `normalFormModuleOf`（普通形态**现在**用哪个模组）—— 选过 ⇒
    那个（按**精锐记录的模组表**校验，普通记录没有 `modules` 列表）；选「不装备」⇒ `none`（3 级也不套）；
    **没选过 ⇒ 精锐记录的默认模组**（`isDefault`），与 `server/sim/simdata.js getChess` 的缺省 `moduleId` 同一条
    回落；精锐记录根本没有模组 ⇒ `null`（不画、不套）。
  - `ui/gameLogic/loadout.js chessLoadout` 普通形态改走它：卡片上的模组与 3 级记录来自同一个目标 id；`'none'`
    原样传给 `shared/loadoutRecord.js withModuleLevel3`（它遇到 `'none'` 就不套 3 级）。
  - `ui/detailPanel.js`：普通形态在 `moduleLevel === 3` 时**始终**画「模组」区块；更换行 `moduleChoices` 从**精锐
    记录**的模组表来（`c.goldenId` → `getChess`），换的仍是同一个干员调配条目（`g.loadout` 增量，`swapBaseId`
    是普通 id —— 精锐也用它）。
  - `screens/loadout.js RosterRow` 的模组快捷行不再只给精锐渲染（`golden ? … : null` 去掉）。
  - **修掉一处客户端/服务端分歧**：普通形态选「不装备」时，客户端原先让 `withModuleLevel3` 回落到
    `rec.module.id`、把默认模组的 3 级套上了，而服务端是 `moduleId: 'none'` 一个都不套 —— 现在两边都是 `'none'`。
  - 其余界面接上同一份 3 级记录：新增 `ui/gameLogic/modeModules.js`（`modeModuleLevel` / `ownsModeModules` 的
    唯一判据，`m.private.effects` 是客户端唯一的所有权来源），被 `ui/shopBar.js ChessCard`（模组徽标）、
    `screens/game/range.js inspectRange`（详情卡画到棋盘上的攻击范围）、`ui/gameLogic/placement.js ownerRangeOf`
    （棋盘范围 / 落位轮盘 / 召唤物 ownerRange）、`ui/gameLogic/standIn.js deployedRecord` 共用；
    `ui/gameLogic/placement.js` 的 `ownsModeModules` 改成从它 re-export（导出面不变）。没有卡时每个调用点传
    `null`，输出逐字段与改动前一致。
- **实测**（真数据 `data/chess.json` + `data/moduleLevels.json`，号角普通形态 `chess_char_5_08_a`：默认模组
  `uniequip_002_horn`「典范之人」FOR-X、3 级 attr `{atk 100, def 70}`；特限模组 `uniequip_004_horn`
  「号角特限证章」ISW-A、3 级 attr `{maxHp 230, atk 85}`）：
  - 没有【特限恢复】⇒ `chessLoadout` 的 `module` 仍是 `null`、记录 `module.level` 0、atk 806 / maxHp 2200（与改动前一致）；
  - 有卡、没选过模组 ⇒ **模组区块出现**，画默认模组「典范之人」FOR-X、`level` 3、atk **906**（806+100）、`isDefault`；
  - 有卡、选 ISW 特限模组 ⇒ 画「号角特限证章」ISW-A、`level` 3、atk **891**（806+85）/ maxHp **2430**（2200+230）；
  - 有卡、选「不装备」⇒ `module.none`、`level` 0、atk 806 —— 3 级一个都不套（与服务端 `'none'` 同口径）。
- **测试**：新增 `test/ui/mode-modules-normal.test.js` 4（普通形态在所有技能下都画模组块 / 没有卡时逐字段一致 /
  选「不装备」不套 3 级）、`test/ui/mode-modules-surfaces.test.js` 8（商店卡徽标 / `inspectRange` / `deployedRecord` /
  落位轮盘 / 召唤物 `ownerRange` / 补位不套 3 级 / 调用点接线）；既有 `test/match/module-level3.test.js` 9、
  `test/ui/mode-modules-detail.test.js` 2、`test/ui/loadout.test.js` 21、`test/ui/loadout-rows.test.js` 9、
  `test/ui/loadout-stats.test.js` 10、`test/ui/loadout-quick.test.js` 4、`test/match/goalpoint.test.js` 5、
  `test/sim/hex-mode-modules-isw.test.js` 22、`test/sim/hex-mode-modules-ra.test.js` 9、`test/client-imports.test.js` 4、
  `test/browser-syntax.test.js` 6 —— 全绿；`eslint` 0 error（改到的文件只剩既有 warning）。细节与规范落点：
  [docs/history/0.19.46.md](docs/history/0.19.46.md)。

## 0.19.45 — 2026-11-02

**时装那 321 MB 从包里搬进站点素材：预载得到、素材包收得下、对局里也不再每局重下。**

- **为什么搬**（业主 2026-11-02：「皮肤 mod 有点大了，做到素材包里好导入」）：官方时装包的 2 193 个文件
  （552 张图 + 1 641 个战斗模型，327 723 316 字节）一直住在包的 `assets/` 里，走 `/workshop-assets/<包>/…`。
  那条路由**不在**内容哈希根里（`shared/assetPaths.js` 只认 `/assets/`、`/fonts/`、`/media/`），所以：
  每个文件只能 `no-cache` 回源（没有长缓存），而且「导入素材包」一个都收不下 —— 导入按 URL 里的内容哈希逐个
  校验字节，包素材的 URL 没有哈希段。
- **搬法**：素材进 `public/assets/skins/{art,spine}`（部署时随服务器素材一起上去），`pack.json` 里每条 `art`
  路径写成站点素材 `/assets/skins/…`，包目录里不再有 `assets/`（`hasAssets: false`，包本身只剩 1.43 MB 数据）。
  声明层（`shared/workshop.js`）新增 `isSiteArtPath`：**只有 `/assets/` 这一个绝对根**，段里不许 `.` / `..` /
  空段 / 反斜杠 / `?` `#` / 百分号编码穿越，**也不许自带内容哈希段**（哈希由服务器按磁盘字节算）。包内相对路径
  照旧有效（老包一个字都不用改），`ART_NEEDS_ASSETS` 的判据收窄成「声明了**包内**路径」。两条通道的 URL 拼法
  只有一处：`workshopArtUrl`。
- **服务器**：合并后的 `data.assets.skins` 里就是 `/assets/skins/…`，既有那条「合并体也要套 `rewriteManifest`」
  的分支自动给它们盖上内容哈希（Spine 整组一个**模型哈希**）。另补两处：
  `/room-data/<摘要>/assets.json` **也套这一层**（这是对局中客户端真正读的数据面；不套的话进了对局每个美术 URL
  都是裸路径，预载按地址存，一个都命中不了）；`assetViews.js siteModels` + `server/index.js extraModels` 把这些
  模型登记进索引（否则派生出来的 atlas / 页 URL 退成 `no-cache`，2 193 个文件每次都回源）。
- **打包**：`tools/package.mjs` 新增 `packSiteArt`，把已装包声明的 `/assets/…` 并进素材包的 plan —— 否则新素材包
  会少 2 193 个文件且不报错，玩家导入后照样要在对局里下 321 MB。
- **实测**（本地服务器 + 真包）：`workshop:validate` 0 error；合并清单 276/276 套带哈希；`skel`/`atlas`/页 三个
  URL 全 `immutable`；`/room-data/<digest>/assets.json` 同样 276/276 带哈希；「预载素材」的 plan 里多出 2 193 条
  `assets/skins/…`；素材包 plan 的增量正好 2 193 个文件、磁盘 0 缺失。细节：[docs/history/0.19.45.md](docs/history/0.19.45.md)。
- **新测试**：`test/workshop-site-art.test.js`（6）、`test/workshop-site-art-server.test.js`（4）、
  `test/tools/package-site-art.test.js`（3）。

## 0.19.44 — 2026-11-02

**「进对局不出怪」的真根因：房间数据面的文件名白名单漏了 `moduleLevels` —— 每一个声明了模组集合的房间都取不到它。**

- **现象**（业主 2026-11-02 转来的报告）：三个不同摘要的房间（4 包 / 5 包 / 刚换过的）取 `/room-data/<房间摘要>/…` 都
  **缺同一个文件**：`moduleLevels 404`。
- **根因**：`/room-data/` 的文件名白名单原先直接复用 `DATA_FILES`（`server/data.js`，那是「缺文件时喊一声」的
  **必存在**清单），而 `data/moduleLevels.json` 是 build-data 额外产出的**可选**文件（老内容集合法地没有它），所以
  不在 `DATA_FILES` 里；但浏览器的 `SIM_DATA_FILES` **需要它**（协议源石【特限恢复】的 3 级模组）。于是任何声明了
  模组集合的房间，客户端取 `moduleLevels.json` 必然 404：0.19.42 及以前 `loadBrowserSim` 缺文件直接抛 → **整场不模拟**
  → 服务端 60 秒后按 `timeout` 接管（就是「不出怪」）；0.19.43 起回落到全局 `/data/`（能打，但与被声明子集不同步）。
- **修**：`server/data.js` 新增 `ROOM_DATA_FILES = [...DATA_FILES, 'moduleLevels']` 作为**房间数据面的白名单**，
  `server/http/static.js` 改用它；`DATA_FILES` 的语义（必存在清单）不动。漂移守卫 `test/match/room-data-files.test.js`
  钉住 `SIM_DATA_FILES ⊆ ROOM_DATA_FILES`，并断言房间物化出来的数据里确实带 `moduleLevels`。
- **端到端实测**（本地服务器，房间声明 `yana-addition` + 自动并入的 `official-skins`）：`/room-data/<digest>/` 的
  **13 个文件全部 200**（含 `moduleLevels.json`），伪造摘要仍 404。
- 0.19.43 的「房间面取不到就整份回落到 `/data/`」保留不动 —— 它现在是兜底，不再是主路径。

## 0.19.43 — 2026-11-02

**修「进对局不出怪」：房间数据面取不到时模拟整份回落到全局 `/data/`；修三类「诚实战报被判伪造」（`leak key` / `coins` / `layer bound`）；官方时装包改成自动生效。**

### 进对局不出怪（业主 2026-11-02「还是有人不出怪」）

- **症状**：战场空着、不刷敌人、倒计时照走，60 秒后服务端接管。
- **根因**：一个声明了模组集合的房间，对局数据从 `/room-data/<房间摘要>/<文件>.json` 取（进程内存里的物化结果，`server/roomAssets.js` 的 `byDigest`）。服务重启过、房间的模组集合在玩家打开页面之后又改过、或那个摘要从没被物化过，这一面就是 404；而 `loadBrowserSim` 在缺文件时**直接抛** `simulation data unavailable` ⇒ 这一次 `b.start` 一次模拟都不跑 ⇒ 服务端按 `timeout` 接管。
- **修**：`public/js/battle/simLoader.js` 抽出 `loadSimData`，房间面取不到时**整份**回落到全局 `/data/`（不逐文件混用两个面，回落时 `console.warn` 一次），两个面都取不到才抛原来的错；`loadBrowserSim` 顺便把实际用到的面（`dataBase`）交回来。
- **测试**：`test/sim/simloader-room-fallback.test.js` 5 条（整份回落 / 部分缺失也整份回落 / 两面都缺仍抛 / 纯全局面不多取 / 内容集给了结构化数据时零请求）；另补 `test/match/room-data-face.test.js` 3 条钉住「客户端与服务端用的是同一份房间数据」（这条缝此前零覆盖）。

### 三类「诚实战报被判不合规」（`invalid` 接管，线上 3 小时 43 局里 16 次）

- **`leak key`**：内容**链式**产出的子体（通缉令 → 俗心 `enemy_1197_sfshu` → 小说卷轴 `enemy_1198_msfshu` 的 DeadSpawn）只被 `derived` 认一层，第二环被判伪造 ⇒ 改成**传递闭包**，并给联防里「卡身子体」按 `offspringPerParent` 配额度。
- **`coins`**：骑士金神按击杀付钱、卡面自带 `goldCap`（每场 9），校验器原先只认刷怪悬赏与 `firstKillBy` ⇒ 改为读卡面 `goldCap`。
- **`layer bound`**：两个**不经 garrison** 的合法来源——【心之钢】装备（坚守干员每 3 秒 +2 层、每名干员各自计时，实测 128/154 层对上旧上界 104/108）与协议源石卡面（困毙之雪按击杀 +1/+2、冰雪消融按命中 +1，实测 152/123/119 对上 96/104）⇒ 按装备节奏与每事件层数折算额度。
- **数字单一来源**：新增 `shared/battleBounds.js`（行为侧 `server/sim/content/items/protocol.js` 反过来 import 它）。**每条修改都钉住「伪造仍被拒」**：999 层、10 金、无卡/无装备时旧上界不动、联防额度有限。
- **效果**：1128 场 coop/ABYSS Lv19 扫描 —— `leak key 6→0`、`coins 7→0`、`layer bound 6→0`（`test/match/report-bounds-honest.test.js` 7 条）。

### 官方时装包自动生效（业主 2026-11-02「皮肤模组应该自动选择上」）

- 判据 `shared/workshop.js isCosmeticOnlyPack`：**改不了对局**（`content: []`、`combat: false`，没有 `server` / `client` / `overrides` / `behaviour` / `variants` / `forms` / `fx`）、**又带了外观**（`skins` / `art` / `voices` / `bondIcons` / `itemIcons`）的包。
- 房间一旦声明了模组子集，这些包的 id **一律自动并进集合**（`server/lobby.js resolveRoomModSet`）；房间的素材与数据是按集合物化的，所以以前「房主漏勾 → 那间房没有时装」正是这个原因。不声明集合的房间语义不变（跑服务器加载的全部包），玩家仍可用设置里的「工坊外观」整体关掉。
- **测试**：`test/workshop-cosmetic-auto.test.js` 10 条；端到端实测：房主只勾 `yana-addition` 时 `room.state.mods.packs` = `official-skins, yana-addition`。

### 已知局限（未改，等业主拍板）

- `counts`：boss 场能无限召唤（余音 / 刺胄之弹），诚实 `killed 412` vs `maxTotal 208`（1128 场里 1 次）。改它等于放宽一条真防线；要动建议按时间/血量口径而不是放大系数。
- `hex_kazimierz_knight.indomLayers: 5` 的同类额度没配（实测最多 5 层，远低于上界）。

## 0.19.42 — 2026-11-02

**官方时装上车（276 套：头像 / 立绘 / 局内战斗模型）+ 开场演出 + 第 6 回合协议源石「点卡刷新」。**

### 官方时装：276 套，头像 / 立绘 / 局内模型（业主 2026-11-02「加皮肤」）

- **内容包** `workshop/official-skins/`（v2.0.0）：社区整合包「融合版 0.3.3」里的 302 套官方时装，按本仓现有干员过滤后 **276 套 / 174 名干员**——552 张 WebP（头像 180×180 + 半身像 180×360）≈ 9.8 MB，战斗 Spine **1641 个文件 / 302.7 MB**（271 套有 Back 面、5 套单面；骨架全部 Spine 3.8.99）。素材不进 git（`app/.gitignore` 单独忽略 `workshop/official-skins/assets/`），`pack.json`（1.36 MB）与 `PROVENANCE.md` 入库；重建脚本在 `.scratch/`（先图后模型）。
- **皮肤的决策层**：`ui/skins.js`（清单 / 选择 `{charId: skinId}` / `sp.pref.skins` / `room.appearance { picks }` 发帧：去抖 500 ms、进房与重连重发、清空发 `{picks:{}}`、只在房间上下文）、`ui/skinProvider.js`（内置外观提供者，开机注册）、`ui/skinPicker.js`（干员调配里的「皮肤」区，复用 `loadout.css` 既有的 `.lo-skin*`，无新增 CSS）。**外观只走一条通道 = 工坊包**：插件面板再导出 `appearance(ctx)` 会被 `CLIENT_APPEARANCE_TAKEN` 拒绝（§28.28）。
- **局内换装**：`assets.js spineEntry(m, id, { skin })` 让时装换掉棋盘上的骨架（整套 `art` / `{ spine }` / sides 三种形状；**能不能用只看 `front`**，正面不成形就整份回落原版，避免「官方正面 + 时装背面」的换人混搭；单面时装没有 Back 模型）。新增 `render/skinSpine.js`：**单位 → 座位 → `room.state.seats[].appearance.picks` → `assets.skins` → `art.spine`**（`info.ownerId` 即座位 `playerId`，**不动 server、不加 UnitInfo 字段**；自己的单位本机 `sp.pref.skins` 优先），外观帧一到就按既有 `retryAssets()` 重解析，队友对局中换装不必重开。
- **41 套「普通攻击不叫 `Attack*`」不需要特例**：每套时装自带 `anims`（`tools/assets/anim-roles.mjs resolveRoles` 对这套骨架自己算，与融合版 `plugin.lock.json` **547 个面逐字节一致**），渲染器按 `roles.attack.loop` 播，代码里没有按名字找攻击 clip 的路径。Spine 缓存键是 `skel` 的 URL ⇒ 同一干员两套时装绝不串（这条同时也是内容纪律：每套时装自带骨架目录）。
- **修掉一条挡住换装的边界**：`portraitChain` 的 `explicitVariant` 只留 `variant: 'elite'`；`_1`/`_2` 后缀与 `isGolden` 不再挡住外观提供者 —— 而 `data/chess.json` 里 **262/262 张立绘**全是 `_1`/`_2` 后缀，不改这一行「选了时装、立绘一个字节都不变」。开关关掉 / `skins:false` / 没有提供者时，262 个棋子的解析结果与旧实现**逐项相等**（测试钉住）。

### 开场演出（业主 2026-11-01「融合版里值得吸取的」）

- `ui/allianceScene.js`（逐帧重放的 DOM 动画，按官方活动录屏 30 fps 打表）+ `ui/lobbyIntro.js`（只管何时播、声音怎么接），`main.js` 在首帧之后调一次，约 2.8 秒；**素材 8 张入场贴图全部 decode 成功才播**，缺图静默跳过、不黑屏。不播：房间 / 对局、带 `?room=` 邀请、刷新后正等服务端重推对局、手机竖屏、系统关了动效（`prefers-reduced-motion`）、偏好 `sp.pref.lobby.intro === false`。点一下 / 任意键 / Esc 跳过；声音尽力而为（`audio.ctx` 首次手势才创建，首屏多半静音放完）。

### 协议源石：第 6 回合「点卡刷新」（业主 2026-10-30 / 10-31，本轮另一轮会话实现）

- 第 6 回合的三选一照常，**选完就能换**：每局 2 张，点哪张刷哪张（点一次花一次）；换回的牌按 1/2/3 阶抽取权重完全随机、不会再是刚换掉的那张；已经发出去的一次性收益（资金 / 部署位 / 装备）不回收。规则在 `server/match/match/hexDraft.js recycleHex`，意图 `g.hexRecycle { ids }`，余数写在 `m.public.players[].hexRecycleLeft`（只在第 6 回合的帧里）；面板与交互在 `ui/hexOverlay.js` / `screens/game.js`。`test/match/hex-recycle.test.js` 7 条 + `test/ui/hexRecycle.test.js` 16 条全绿。

### 测试与基线

- 本轮新增 / 相关：`test/render/spine-skin.test.js` 11（含真内容：盘上 276 套里本仓认识的 271 套逐套过 `spineEntry`）、`test/render/skin-spine.test.js` 12、`test/ui/portraitChain.test.js` 12、`test/ui/skins.test.js` 19、`test/match/hex-recycle.test.js` 7、`test/ui/hexRecycle.test.js` 16 —— 全绿；`eslint` 0 error、`tsc --noEmit --checkJs` 零输出。
- `APP_VERSION` 0.19.41 → **0.19.42**（Service Worker 缓存名跟着换，玩家硬刷新一次即可）；`UPSTREAM_VERSION` 仍 `0.3.3`，`PROTOCOL_VERSION`（2）与 `MOD_API_VERSION`（1）未动。

## 0.19.41 — 2026-11-01

**三个 v79 自选干员接进「自选编队」：塔露拉 / 冻河 / 国度——官方数据行注入、三个完整 kit、头像立绘战斗模型技能图标、中/日双语音与技能音效、官方技能特效；同时修掉塔露拉 S3 簇火的视觉（位置、朝向、命中即熄）。**

### 三个自选干员（业主 2026-11-01）

- **数据**：新增 `tools/extra-operators.mjs` + 已提交的 `tools/extra-operators.json`，把三人的官方行（character_table / skill_table / range_table，客户端 v79）注入 `build-data`，其余数据一个字节不动：`diy.ownedPool` 72 → **75**、`backupUnits` 89 → **92**、`backupForms` 259 → **268**。三人在 v79 没有模组（面板只有「不装备模组」）。
- **kit**：`kits/ops/op-oxi.js`（塔露拉：攻击为法术伤害并附灼燃损伤、停手 3 秒后的法术/元素增伤、灼燃爆发后的「足迹」、S1 恐惧、S2 受击充能反击＋庇护＋5 层攻防、S3 簇火波与过载）、`op-tocka.js`（冻河：从零建立「触发型效果」模型——受击/可开启/开启三种触发、可再次触发、S3 转移给技力比最高的友方；屏障＋晕眩、攻速窗、四目标物理＋SP 供给）、`op-dminon.js`（国度：攻击范围弥漫「国度」、每秒 13% 攻击力法术＋攻速−15、撤退时 600% 爆破、敌人首次踏上的停顿、S2 无法闪避、S3 扩散与重置）。
- **触发规则**：`UNIT_TRIGGER_CORRECTIONS` 补三人在本地 `activity_table` 里缺失的「技能策略」行（塔露拉 S2 = `TAKE_DAMAGE`，冻河 S1/S2 = `SP_FULL`）。
- **素材**：头像 / 精二头像 / 立绘 / 精二立绘、战斗 Spine front+back（含 `anims` / `animations` / `hits` / `bounds`）、9 张技能图标、分支图标 `supportiveranger`。
- **语音**：`audio.voice`（默认日配）/ `audio.voiceJp` / `audio.voiceLangs.cn` 各 12 槽（每人 cn+jp 各 14 个文件）——配音干员 192 → **195**、语音条数 2688 → **2730**。
- **技能音效**：国度 S1/S2/S3、塔露拉 S3、冻河 S3 的官方激活音效；`tools/assets/plan.mjs` 的 `skills` 条件从「超过一个技能有激活音效」改成「有一个也收」——塔露拉 / 冻河只有 S3 有官方激活音效，原来会被整条丢掉。
- **官方技能特效**：从本机客户端补抽 `oxi_skill_03_hit_01`（簇火命中）与 `oxi_skill_03_trail_01`（簇火拖尾）——`oxi.ab` 容器里其实是 17 个 prefab，原抽取只落 15 个。
- **塔露拉 S3 特效**：簇火每 0.4 秒在自身位置放一个官方拖尾实例（每个存活 1.2 秒），画面上的弹带间距按 1.15 倍撑开（只动绘制，判定与伤害仍按格子）、按飞行方向旋转、抵消 prefab 烘死的世界偏移（`offsetX/offsetY/drop`）、命中的那一刻熄掉**它自己那道**火（`oxiTrailStop` + `trailKey`）；爆炸用官方命中 prefab。顺带修掉 `render/vfx/wiring.js _orient` 里「调用方显式给的 yaw 被每帧 track 抹平」的问题（这就是「一开始能转、后来不转」的根因）。
- **塔露拉 S3 的释放策略**：官方是 MANUAL（引擎里等于永不自动放），改成**只要地图上还有活着的敌人就自动开启**（不管在不在攻击范围）；场上没有敌人就不放。技能不再自动关闭（「可随时主动关闭」是玩家的操作），会跑满 36 秒，过载照常。
- **过载看得见了**：本模式战斗区只有 4 行，弹带「加宽到 13 行」会被裁成和普通波一样宽，所以过载时额外用火焰橙（新 fx kind `oxiOverload`，2.5 秒）把整条弹带亮一次。
- **冻河 S2/S3 的触发主语修正**：两条「触发型效果」原来把效果作用在冻河自己身上——S2「期间技能变为自动开启」实际没让任何队友自动开技能，S3 的「开启技能时自身和冻河攻击力+」也挂在她自己放技能的瞬间。现在两条都挂在**持有该效果的干员**身上：S2 在该干员技能可开启时给 +攻速并把其技能策略切成 `SP_FULL`（窗口结束恢复原策略），S3 在该干员真正开启技能时给双方衰减攻击力（她自己的施放仍保留「已存在时改为将其触发」）。

### 融合版 0.3.3 汲取：开场演出 + 皮肤决策层（业主 2026-11-01「看看这个有什么值得吸取的」）

取舍与证据：`04-文档/融合版0.3.3对比/`（总纲 `00-总纲与取舍.md`、分报告 A/B/C）。规范落点：DESIGN §41（`docs/history/0.19.41.md`）、§28.28（`docs/design/mod-layer.md`）、§10（`docs/design/client.md`）。只动客户端。

- **开场演出**：`ui/allianceScene.js`（逐帧重放的 DOM 动画，按官方活动录屏 30 fps 打表）+ `ui/lobbyIntro.js`（只管什么时候播、声音怎么接），`main.js` 在首帧之后调一次，约 2.8 秒。**不播**：房间 / 对局、带 `?room=` 邀请、刷新后正等服务端重推对局、手机竖屏、系统关了动效（`prefers-reduced-motion`）、偏好 `sp.pref.lobby.intro === false`。**素材没下载齐就不播**（8 张入场贴图全部 decode 成功才播），不会黑屏。声音尽力而为（本仓 `audio.ctx` 首次手势才创建，首屏多半静音放完）；点一下 / 任意键 / Esc 跳过。删掉了来源里那套死代码「盟约 20 s 昼夜循环」约 65 行。
- **皮肤决策层**：`ui/skins.js`（清单 / 选择 / `sp.pref.skins` / `room.appearance { picks }` 发帧：去抖 500 ms、进房与重连重发、清空发 `{picks:{}}`、只在房间上下文发）、`ui/skinProvider.js`（内置外观提供者，开机注册）、`ui/skinPicker.js`（干员调配里的「皮肤」区，复用 `loadout.css` 既有的 `.lo-skin*`，无新增 CSS）。**外观只走一条通道 = 工坊包**：插件面板再导出 `appearance(ctx)` 会被 `CLIENT_APPEARANCE_TAKEN` 拒绝（有意，见 `skinProvider.js` 文件头与 §28.28）。只有「真有图」的时装算可选（局内 Spine 换装是另一刀）。
- **`ui/portraitChain.js` 的一条边界收窄**（本次唯一行为改动）：`appearanceFirst` 从前还被「`id` 以 `_1`/`_2` 结尾」「`chess.isGolden`」挡住，而 `data/chess.json` 的 **262/262 张立绘**全是 `_1`/`_2` 后缀 ⇒ 玩家选了时装、立绘一个字节都不变。现在只有 `variant: 'elite'` 还能挡住提供者；开关关掉 / `skins: false` / 没有提供者时，262 个棋子的解析结果与旧实现**逐项相等**（测试钉住）。
- **i18n**：新增 9 条（`点击跳过` + 皮肤区 8 条），en / ja / ko / zh-TW 四包同步。
- **官方时装内容包** `workshop/official-skins/`（v2.0.0）：把社区整合包里 302 套官方时装的头像 + 半身像 **+ 局内战斗模型**转成本仓工坊包格式（`pack.json.skins[]`，落点 `assets.skins`）。按本仓已有干员过滤后 **276 套 / 174 名干员**（融合版覆盖 193 名，其中 19 名本仓还没有素材）：图片 552 张 WebP ≈ 9.8 MB，模型 **1641 个文件 / 302.7 MB**（271 套有 Back 面、5 套单面；骨架全部 Spine 3.8.99）。都放在 `workshop/official-skins/assets/`（**素材不进 git**，`app/.gitignore` 单独忽略；`pack.json` 1.36 MB 与 `PROVENANCE.md` 入库）。每条 `art.spine` 带 `anims`/`animations`/`hits` —— `anims` 用 `tools/assets/anim-roles.mjs resolveRoles` 对**这套骨架自己**算，并与融合版 `plugin.lock.json` 逐字节对账 **547 个面全一致**。`workshop-validate` → 0 error / 0 warning；实测 `/data/assets.json` 的 `assets.skins` 带齐 174 名干员、276 套模型，`/workshop-assets/official-skins/spine/**.{skel,atlas,png}` 全部 200。
- **局内换装（刀二引擎）**：`assets.js` 的 `spineEntry(m, id, { skin })` 认一套时装的 `art.spine`（整套 `art` / `{ spine }` / sides 三种形状，只在 `chars` 分支生效，`back` 缺失回落 `front`），**「能不能用」只看 `front`**（`spineSides()` + `validSpine`：`skel`+`atlas`+`anims`），正面不成形就整份回落原版（不会出现「官方正面 + 时装背面」的换人混搭）；`hasBackSpine` 透传，单面时装没有 Back 模型。新增 `render/skinSpine.js`：**单位 → 座位 → `room.state.seats[].appearance.picks` → `assets.skins` → `art.spine`**（`info.ownerId` 就是座位 `playerId`，**不动 server、不加 UnitInfo 字段**；自己的单位本机 `sp.pref.skins` 优先、房间那份兜底），`appearanceGen()` 变了就走既有 `retryAssets()` 重解析，队友在对局里换装不必重开。**不继承官方 `anims`** —— 所以 41 套普通攻击不叫 `Attack*` 的时装（23 套编号式、16 套借 `Skill_*_Loop`）靠自己的 anims 就对，渲染器里没有「按名字找攻击 clip」的路径。缓存键是 `entry.skel` URL，没有第二把 id 键 ⇒ 同一干员两套时装是两个骨架、绝不串（这条同时也是内容纪律：每套时装自带骨架目录）。测试 `test/render/spine-skin.test.js` 11 条（含**真内容**：盘上 276 套里本仓认识的 271 套逐套过 `spineEntry`）+ `test/render/skin-spine.test.js` 12 条，全绿；`eslint` 0 error、`tsc` 零输出。
- **未做**（§41.4）：`render/artWarm.js` 预热仍是官方模型；菱形占位图仍是官方头像（`diamondTexture` 的键要先放宽才不串图，只做一半更糟）；`availableSkins` 仍只收「有图」的时装；时装语音。

### 协议源石：业主 2026-11-01 的三处改口径（困毙之雪 / 不区区！/ 复制）

- **【困毙之雪】**`hex_kjerag_frostdeath`（2 阶）：霜寒上限 5 → **10 层**；<在场3名> 整段替换为「敌人被冻结时（**来源不限**）
  所有【谢拉格】干员 +1 层霜寒」+「冰封干员**周围八格**内的敌人每秒 100 + 40×谢拉格层数 真伤，被该真伤杀死的敌人使
  【谢拉格】层数 +1」；<在场6名> 死亡移除霜寒 2 → **4 层**、全员冰封的真伤窗口 15 → **5 秒**（被该真伤杀死使层数 +2）。
  删掉每层 30% 攻击施寒、解冻回层（半径 1.5）、冰封干员**阻挡的**敌人真伤。卡面 / `params` / `data/hextech.json` / 英文
  卡面文案 / 规则文档与 14 条战斗测试同批更新。
- **【不区区！】**`hex_sharepain`（2 阶）：业主「不屈干员之间不应该相互分担」—— 挨打的那名**自己就是〖不屈〗**时不再转移伤害，
  分担只发生在「非不屈干员挨打、由一名〖不屈〗替它吃 50%」。
- **【复制】**`hex_replicate`（2 阶）：业主「加个第一个时保留效果」—— 获得时手上没有别的协议源石可复制（它是你的第一枚）
  时【复制】**不消失**，留到下一次获得协议源石时复制**刚到手的那一枚**再消失（有对象可复制时仍是随机复制一张已拥有的卡，
  随后自身消失）。

### 装备与协议源石：三条调整（业主 2026-11-01）

- **【特质扩散】**`hex_traitspread`（2 阶）：「加强成给右边和上面」—— 受益者由「最近的干员（优先右边）」改成 **右边最近** +
  **上面最近** 各一名（不要求相邻；某方向没人就那个方向没有；同一人只复制一次），复制仍是追加去重、目标保留自己的特质。
- **装备【有限加速器】**`chess_item_4_03_e_a` / `_b`（4 阶）：「能被同构体识别成灵巧装备」—— `giveBondId` 由官方空值补成
  `skillfulShip`（`tools/build-data.mjs` 的 `ITEM_BOND_GRANTS` 作者声明表）⇒ 与【变形同构体】同穿即算【灵巧】成员，
  计入灵巧人数与层数；天赋栏配对 14 → 15 行。
- **【不屈余烬】**`hex_indomember`（3 阶）：「抽到不屈余烬的概率增加」—— 卡面新增 `drawBoost { bond: indomShip,
  fromLayers: 200, pct: 20 }`，【不屈】层数 > 200 时它在同阶位内的抽取权重 ×1.2（首抽 / 单刷新 / 整批刷新 / 管理员额外
  选牌 / 换牌 / 二次抽取 / 无私奉献 七条路都吃）。装备发放阶梯（超 200 层后每 150 层一件）不变。

### 点卡刷新：同名的两张协议源石要按两张算（业主 2026-11-02）

- 玩家真的可能同时持有两张同名协议源石（【复制】/「管理员」/ 镜像协议的第二份 ref）。第 6 回合的点卡刷新原来在三层都按
  「卡 id」处理：面板只显示一张、点一次却把两张 ref 全删掉、只换回一张。现在：行上多一个 `hexRefs`（**带重复**的卡 id，
  只在有重复时出现），面板铺**两个槽**，「在飞 / 新卡入场」按槽键 `idx:id` 认，服务端每个请求 id 只摘**一张** ref。
  `hexes`（去重的拥有列表）与 `g.hexRecycle` 的协议形状都没动。

### 敌方协议源石：莱茵护甲次数盾 3 → 1（业主 2026-11-02）

- **【莱茵护甲】**`ehex_leine`：「把次数盾改成 1 次」—— 卡面 `params.hits` 3 → 1，文案与四语译文同步；
  仍走引擎自己的 `ab.hitShield`（整段伤害被挡一发、破盾放特效），血量与 `hitCount` 机制一概不碰。

### 测试

`op_oxi` 15 / `op_tocka` 9 / `op_dminon` 7 / `kits_layout` 6 / `content/diy` 6 / `backups` 12 / `diy` 7 / `assets-diy` 6 / `i18n-data` 9 / `diy-ui` 19 / `lobby-diy` 4 / `diy-bonds` 4 —— 全绿；`eslint` 0 error。
本轮新增：`test/ui/portraitChain.test.js` 12 / `test/ui/skins.test.js` 19 —— 全绿（这个文件此前被 `shared/modSurface.js` 与 `docs/WORKSHOP.md` 点名却不存在，一并补上）。`npx eslint` 本轮 6 个改动文件 0 error；`node tools/check-imports.mjs` 只有 `server/sim/nodeData.js` 的既有 3 条。

### 已知

- 英 / 日 / 韩 / 繁的**文本**还没有这三人的官方翻译（界面显示中文）；语音 cn+jp 齐。
- `test/golden/` 在本工作树不存在，golden 未更新；沙箱里 `node --test` 的 spawn 曾被拦，测试以「直接跑测试文件」等价验证。
- 开场演出的**观感与真实发声**、手机竖/横屏、「从对局刷新不播」的时序、「皮肤」区在详情面板里的实际排版、真服务端跑一遍 `room.appearance` —— 沙箱内起不了浏览器（`spawn EPERM`），这些都还要在有浏览器的机器上走一遍。

## 0.19.40 — 2026-10-31

**第 16 回合的木桩改成「20 亿血 + 每秒回 20 亿 + 锁血」：单发打不穿也打不死，血量表每秒回满一次，读数不受影响 —— 这一回合从此只有「时间到」一种结束方式。同版修好「联防时右侧效果列不能正确显示联防队友的协议源石」，上线协议源石第二十五 / 第二十六批（七张卡调整 + 十条 bug 与增强），删掉大厅背景的「星迹」主题。**

### 协议源石第二十五批：七张卡调整（业主 2026-10-31）

- **【重量级打击手】**（1 阶）：额外法术伤害 10% → **20%** 最大生命。
- **【残光】**（2 阶）的装备：新增**锁血 5 秒、每场一次** —— 装备者本人受到致命伤害时免死并开 5 秒窗口（窗口内再致命只免死不续窗，流失不算「受到伤害」）。
- **【蛋白粉奶昔】**（3 阶）：每 100 最大生命再加 **+2% 受到的治疗量**（与 +10 防御 / +0.1 法抗同档位）。
- **【锻炉】**（2 阶）：融合时组件若有进阶形态**自动进阶**，**已融合的百变也追溯进阶**。
- **【赌狗大师】**（2 阶）：获得后第 3、6、9… 个回合开始时再给 1 件【拟态物质】。
- **【紧急拨款】**（2 阶）：精锐干员出售资金 2 → **3**。
- **【群蛇形态】**（3 阶）：**替换**旧机制 —— 本回合每卖 1 名干员，下一场敌人出场时最大生命 **−10%**（封顶 −50%，回合开始清零）。

### 协议源石第二十六批：十条 bug / 增强（业主 2026-11-01）

- **首领【伤心的大锁】**：受击反击的计数只算**「可触发受击回复」的伤害**（生命流失 / 反伤 / `noSp` 的持续伤害不再推进计数，PRTS「每受到20次可触发受击回复的伤害后」），并**有意偏离官方**给溅射加**最小间隔 4 秒**（`aoetrigger.min_interval`，缺省取大锁自己的攻击间隔；0 = 关闸回到官方）—— 本模式 8–12 人围一个静止、全场射程的领袖，官方口径下 20 次受击 1–3 秒就攒满、全场溅射变成每 1–2 秒一发。「无视不屈」不复现：不屈只保**地面**干员（官方口径）。
- **【困毙之雪】**（2 阶）：①「每 5 秒获得 1 层霜寒」提升为**完全无条件**的基础效果（不看在场人数、不看有没有敌人被冻结）；② <在场6名> 的真伤窗口改成**事件驱动触发 + 绝对截止时刻**，不再因为「全员冰封的重叠窗口短于轮询间隔」整段丢掉（2026-11-01 业主再改口径：霜寒上限 5 → 10 层、真伤窗口 15 秒 → **5 秒**、3 名档整段替换，详见 `docs/history/0.3.3.md` §40.6）。
- **【炎百兽】**（2 阶）：① 生命共享改成**双向** —— 干员被治疗时炎佑按同数值回血；② 炎佑 **100% 继承**对应干员的防御力与法术抗性（`inheritDefPct` / `inheritResPct`）。
- **【突破极限】**（3 阶）：**拥有者在联防战斗中也能叠盟约层**（每玩家 `flags.layerGainsByPlayer`；结算、客户端战报校验、盟约条显示都按玩家判）。
- **赤刃明霄陈 S3 剑气**：每段直行只结算一次（原来被墙角卡住时会**每 tick 命中同一目标**，30 次/秒 × 6% 当前生命）。木桩的锁血未被绕过，百分比伤害不封顶。
- **【特限恢复】**（2 阶）：有特限模组（ISW / SO / RA）的干员购买价格 **−2（最低 1）**。
- **协议源石发的钱不计入 N19「一回合最多 30 资金」**：直接发的钱按 reason 前缀 `hex` 全额豁免；结算到下回合的钱（战损回收 / 过路费 / 骑士金神金币）记 `pendingHexFunds` 在回合开始豁免。回合收入 / 卖出 / 真悬赏照旧受限。
- **【战争机器】**（3 阶）被【复制】复制时**逐目标**发放（复制者 + 所有存活队友），不再只给复制者。
- **【绿洲】**（3 阶）：层数里程碑（60 层【缇缇】/ 325 层【黄沙罗盘】）**获得时当场补发**（原来要等下一回合），复制不会重复发。
- **【量产线】**（2 阶）：获得时**立即**得到 1 名当前等级阶的干员。

### 大厅背景：删掉「星迹」（业主 2026-10-31）

- 大厅背景只剩官方主页大厅「始发」+ 4 个程序化远景（+ 自定义图）；「星迹」（官方 `bg_p3r_1.ab` 预拼的 `bg_star.png`）与更早的 3D「战场」一起从主题、样式、素材清单里整体移除。

### 号角特限：普通形态也能站上保护目标点

- `canStandOnGoalPoint` 接受调用方传入的 `module`（普通形态的干员记录没有模组列表，玩家在干员调配里选的那个由 `loadoutRecord.selectedModuleOf` 给出），与 `ownsModeModules` 一起判定 —— 之前只读 `record.module`，所以「普通形态 + 选中的 ISW- 特限」会被判成不能站目标点。

### 木桩：20 亿血 · 每秒回满 · 锁血

- **血量 325 亿 → 20 亿**（`stats.maxHp = 2000000000`）。业主 2026-10-31「修改木桩至20亿血」：不再靠「血池大到打不空」撑住窗口。
- **自愈 每秒 1000 → 每秒 20 亿**（`stats.hpRecoveryPerSec = 2000000000`，也就是**一整个血条／秒**，业主「每秒回20亿」）：
  之前打掉的血要几百小时才回得起来，现在**被打掉多少，下一秒就回满**。
- **新增锁血**（业主「加上锁血」）：`server/sim/content/enemies/dummy.js` 里用引擎现成的 `fatal` 钩子（致命一击在 HP 归零之后、`battle.kill` 之前发出），
  把 `c.prevented` 置真 —— 引擎于是把木桩留在 1 点血、不判死，下一秒自愈又把它拉回满。
  - 为什么不是「无敌」：无敌会让这一回合**一个数字都量不到**。锁血只决定「最后 1 点不死」，伤害统计仍按「打掉多少血」算，
    所以每一发读数都是完整的一发（`test/sim/dummy.test.js` 把这两件事都钉住了）。
  - 锁血**只对木桩生效**：同一个钩子按单位过滤，同一场里的其它敌人照常阵亡。
- 木桩的其它性质不变：不还手（`atk 0`）、不移动、不可阻挡、漏了不扣 LP、无甲靶（`def 0` / `res 0`）、萨米的 4.95 × 2.95 受击体、首领布阵区。

### 效果列：联防时正确显示队友的协议源石（业主 2026-10-31）

- **症状**：联防时右侧效果列看不到联防队友的协议源石 —— 两人联防里那张卡画成 `hex:hex_xxx` 的字样配一个闪电图标
  （名字、描述、阶位图全没有）；三名以上队友同时在场、列由两名联防队友一起出战时，整列干脆空白。
- **根因**（两处，缺一都不算「正确显示」）：
  1. 观战队友的战斗时，效果列由 spec 的原始 `playerEffects` 在客户端还原（`battle/observe.js spectateEffects`）。
     这份 ref 只带 `{ id, source, counter, data }`，协议源石的名称 / 描述 / 阶位只在 `data/hextech.json` 的
     `playerHexes` 里；旧实现拿 `hex:<hexId>` 去 `effects.json` 查，查不到就退回原始 id —— 于是卡面既没有文字也没有阶位图。
  2. 联防 / 最终攻势这种**多玩家场**里，`spectateEffects` 按设计遇到多成员直接返回 `undefined`（「列留空，不显示自己的」），
     效果列于是整列空白，谁的效果都看不到。
- **修法**：
  - 协议源石条目改从 `data/hextech.json` 的 `playerHexes` 取名称 / 描述，并带上阶位（`tier`，即卡面那张阶位图）；
  - 新增 `spectateEffectsByPlayer`：给多玩家场的**每一名**玩家各还原一列，runner 发布为 `field.effectsByPlayer`；
  - 新增 `effectsForOwner(field, priv, ownerId, myId)`：效果列跟着**盟约栏同一位玩家**（`ui/watchBonds.js bondOwnerId`）——
    自己场上就是自己的效果，联防 / 双人首领场则是「‹ › 看哪半场就显示哪位的」；全景时你没参战就看 `前往查看` 点的那位、
    否则看场上第一位。服务器运行场没有 effects 数据，列照旧留空，不会显示成自己的。
- **测试**：`test/ui/spectate-effects.test.js`（6 条：单成员还原、协议源石读名册与阶位、多成员按玩家、`effectsForOwner`、接线）。

### 狂躁异质裂兽（强怪悬赏）：锁血只锁第一形态（业主 2026-11-01「狂躁异质裂兽出现锁血bug」）

- **症状**：血条停在**正好 20%**（15 万血的裂兽 = 30 000，业主截图上的数）再也不动，第二形态怎么打都打不死，这一波只能等时间到。
  同一个疏忽还让**第二形态的【落石】一次都没放过**、**爱国者重生期的【献祭】一次都没结算过**。
- **根因**：`server/sim/content/enemies/forkwave.js` 里这几处守卫读的是 `e.mem.ab.state`（「现在是第几形态」），
  而 `reborn()`（`server/sim/content/enemies/archetypes.js`）只把形态写在**能力自己**的 `a.state` 上，从来没写过 `e.mem.ab.state` ——
  守卫读到的永远是 `undefined`：
  - 第一形态的伤害下限 `HpRatioCtrl.min_hp_ratio` 0.2（`taken` 钩子把 HP 抬回 20%）因此**跟进了第二形态**；
  - 而「逃跑 → 第二形态」只发生一次（`a.asked` 一次性上锁），第二形态于是**被 20% 下限永久钉死** —— 就是看到的锁血；
  - `!== 'form2'` 的【落石】守卫、`!== 'reborn'` 的爱国者【献祭】守卫同理，永远不成立。
- **修法**：`reborn()` 写 `a.state` 的同时把它镜像到 `e.mem.ab.state`（新增 `setState`，两处调用），守卫按原意生效：
  20% 下限只覆盖第一形态，第二形态照常被打死，【落石】与【献祭】恢复。
- **测试**：`test/content/forkwave-batch5.test.js` 新增两条 —— 第二形态两发 300% 真伤后必须阵亡（修前停在 30 000）、
  第二形态必须对「造成自身最多伤害的单位」打出【落石】；原有「第一形态不破 20% → 逃跑 → 第二形态」那条不变。

## 0.19.39 — 2026-10-31

**删掉助战系统（业主裁决：助战是本作自研的扩展、不是官方玩法，整套移除），同版上线协议源石第二十～二十四批 —— 衰朽的骄矜 / 炎百兽 / 困毙之雪 / 骑士金神 / 突破极限 / 特限恢复 / 死亡之舞；开局重刷改成房主直接刷、不用投票；并修好「中文语音实际播的是日文」。**

### 助战系统：整套删除

业主裁决：助战是本作自研的扩展，不是官方玩法，整套删除；其它行为保持不变。

- **玩家侧**：大厅 / 房间 / 简报室不再有「助战」按钮与选择面板 —— 不再需要先挑一批助战才能开局。商店里不再出现
  「作为助战多出来的那一份拷贝」，本局随机禁用名单与实际可购买内容不再可能打架（此前带上的助战会盖过随机禁用进池）。
- **服务端**：删掉 `data/support.json` 的卡池与每阶名额、`shared/support.js` 的配置归一化与选择校验、
  `server/match/player/support.js`、`room.support` 消息与席位存储、共享池里为助战多加的那一份（`supportSupply`）、
  开局再校验与 `m.private` 里的助战回显；`data/support.json` 这个文件本身也删掉了。
- **接口（编辑器包管理页，不是对局服务器）**：`GET /api/packs/support` 改成 `GET /api/packs`；`/api/support/toggle`、`/api/support/price`、
  `POST /api/packs/:id/support` 三条路由删除。
- **工坊**：作者不再需要声明或维护 `pack.json.support`，编辑器里也没有对应的页面与开关（第八页中栏、干员页开关、
  商店售价格子一并撤掉）。旧包里写着的 `"support": […]` **不会让包装不上**：键仍在 `PACK_FIELDS` 闭集里，
  但没有解析分支，写了等于没写。
- **内容身份变了一次（不是 bug）**：包的归一化清单不再产出 `support: []` 这个键，所以 `canonicalJson` /
  `identifyPack` 算出的**包内容哈希对所有包变一次**（房间摘要 `hookSnapshot` 跟着变）。已装好的包不需要重装。

### 协议源石：第二十～二十四批（业主 2026-10-31）

- **五张阵营专属协议（2 阶 / gold）**：维多利亚【衰朽的骄矜】、炎【炎百兽】、谢拉格【困毙之雪】、
  卡西米尔【骑士金神】—— 按卡面的「在场 3 / 5 / 7 名不同阵营干员」三档解锁。
- **【突破极限】（3 阶 / prismatic）**：盟约叠层上限 999 → **9999**（备战加层、战斗内加层、回合结算与界面显示一起抬）。
- **【特限恢复】（2 阶 / gold）**：干员解锁 3 级模组，特限模组的专属效果在卫戍协议中生效。
  **本版只做 `ISW-` 与 `RA-` 两族；`SO-` 待后续模块**（卡面写的是 ISW / SO / RA 三种）。
- **【死亡之舞】（3 阶 / prismatic）**：己方干员受到的伤害改为 3 秒内均匀扣除（每 0.5 秒一跳，可致死，护盾仍先抵挡）；
  干员周围八格有敌人死亡时回复 5% 最大生命。
- **四张旧卡调整**（设计稿 §3.2–§3.5）：**圣佑**的「回复 5% 最大生命」整条换成**弹药护盾**，并新增**累计子弹狙击**；
  **惊惧**、**装甲破坏**、**先锋之势**按 2026-10-31 的口径改数值与触发。

### 对局与房间

- **开局重刷改成房主直接刷**（业主 2026-10-30「重刷开局改成联机房主重刷，不用投票」）：`setupVote.js` 的全员投票删除，
  改成 `setupReroll.js` —— 房主直接重绘开局，房间 / 座位 / 设置 / 连接不动，带 300 ms 请求闸与 seed 派生的重随流；
  房间里不再有「同意 / 拒绝 / 取消投票」与「待同意」计数。
- **第 6 回合的协议源石刷新**（业主 2026-10-30「在第6回合玩家可以舍弃1-2个协议源石随机获得相同数量的协议源石」，
  2026-10-31「把有的协议源石放上去点击刷新」）：第 6 回合限定、**每局 2 次**，界面是**点卡**而不是按钮。
- **破财消灾改到下回合开始扣款**（业主 2026-10-30「扣1块钱是在下回合开始时扣」）：选完不再当场扣钱，改为下回合开始统一收账。
- **N1–N19 难度曲线补齐**，R13 / R14 / R15 的敌人加成再各抬一档
  （业主 2026-10-30 / 2026-10-31「增加 n1-n19，13，14，15 回合的敌人加成」）；N19 补上**每回合资金获得上限**。

### 内容与表现

- **第 5 批敌人**：黑流树海的大狗 / 瞬移老鼠、孤星的大炮动力甲与打拳动力甲、交通亭进波次与悬赏；
  **颂水贤者（吐水羊）撤下**（业主 2026-10-31「删除颂水贤者这个怪」；0.19.35 节仍把它列在波次里，同版撤下）。
- **两位新 6★ 干员**：结城理（`char_4217_makoto`，特种·傀儡师）、丰川祥子（`char_4182_oblvns`，近卫·领主）。
- **管理员 2 / 管理员 3 的策略图**（业主 2026-10-31「把管理员2，3策略图像加上，用管理员策略的图像」）。
- **统计页换新视觉**（37 项 `ui/statistics/*` 素材），并新增**秒伤**指标。

### 修：中文语音实际播的是日文

`audio.voiceLangs` 以前**只在传 `--voice-langs` 时**才写。于是「盘上已经装好配音、重建清单时没带旗标」的一次
`npm run assets`，就把所有非默认配音从清单里抹掉 —— 文件还在盘上、设置里仍然提供「中文」，而客户端读的是清单，
于是**播默认的日文**。

- 现在 `fetch-assets.mjs` 新增 `dubsOnDisk()` 扫 `public/assets/audio/voice/<lang>/`，`mergeVoiceLangs()` 把
  「`--voice-langs` 点名的」（会下载）与「盘上已装的」（只列出、不下载）并起来，并减掉默认配音那一份。
- 清单侧：`audio.voiceLangs` 的 `cn` / `en` / `kr` 三份补回来了（192 / 182 / 182 名干员，与盘上目录数一致），
  **设置 → 配音语言**里的中文终于播中文。

`APP_VERSION` **0.19.38 → 0.19.39**；`UPSTREAM_VERSION` 仍是 `'0.3.3'`；`PROTOCOL_VERSION`（2）与
`MOD_API_VERSION`（1）**未动**（助战删掉的 `room.support` 是房间内消息，不进对局帧）。

### 验证

- 新卡 / 模块：`test/sim/hex-stone-*.test.js` + `test/sim/hex-mode-modules-{isw,ra}.test.js` **106/106**。
- 对局与界面：`test/match/{setup-reroll,hex-recycle,funds-cap}.test.js` +
  `test/content/chess_char_6_21_6_22-persona.test.js` + `test/ui/hexRecycle.test.js` **66/66**。
- 配音：`test/fetch-assets-voice-dubs.test.js` **3/3**（盘上已装的配音进清单、`--voice-langs` 仍只下载点名的、
  默认配音不进 `voiceLangs`）。
- 清单自洽：`hash == contentHash(body)`、`stats.files` 等于去重 URL 数、清单引用的 16225 条 URL 全在盘上；
  `test/ui/audio.test.js` / `test/ui/voice-prefs-023.test.js` / `test/assets.test.js` 的失败集合在改动前后逐条相同
  （12 条既有失败，未增未减）。
- 版本闸门：`test/version.test.js` **6/6**（`package.json` / `package-lock.json` / `APP_VERSION` / CHANGELOG 首节 / README 徽章）。
- 工坊包：`test/workshop/` **43/44** —— 唯一失败是 `originium-exchange` 的 `interestOf(100)` 期望 12、实得 4000，
  与本轮改动无关（交易所包的口径，待业主定）。
- `test/docs-consistency.test.js` / `test/docs-paths.test.js` 在本机跑不了（它们要 spawn `git`，沙箱返回 EPERM），
  出包脚本的文档闸门与 `test/version.test.js` 已过。
- 本 checkout 没有 `test/golden/`，golden 未复算；全量 `npm run ci` 未在本机跑（同一原因）。

## 0.19.38 — 2026-10-30

**修：房间屏一直停在「正在核对本房间的模组文件…」、导致点不了「准备就绪」。** 0.19.37 上线后有人遇到，有人没有。

- 根因：房间屏的对齐闸门先报 `checking`，只有 `loadCatalog()`（拉 `/mods/catalog.json`）→ `planAlignment()` 这条链落定才解除；而那个 fetch **没有超时**，又把 promise 缓存在模块级变量里 —— 请求被掐断（蓝绿切流那一刻、或手机切网）就永远 pending，这个页面里所有房间面板都卡住，**除了刷新页面没有出路**。
- 现在：`loadCatalog()` 加 **8 秒上限 + abort**（`CATALOG_TIMEOUT_MS`），并且用 `Promise.race` 兜底 —— 连"忽略 abort 信号的 fetch"也锁不住闸门；失败/超时**不缓存**，下一次调用会重试。
- 房间屏再加**一次自动重试**（1.5 s 后）：切流、切网这种抖动通常一两秒就过去了，玩家不必自己刷新。
- 玩家侧：这次也要**硬刷新一次**（`APP_VERSION` 变了，Service Worker 的缓存名跟着换）。

`APP_VERSION` **0.19.37 → 0.19.38**；`UPSTREAM_VERSION` 仍是 `'0.3.3'`；`PROTOCOL_VERSION` / `MOD_API_VERSION` 未动。

### 验证

- 新增 `test/mods/catalogTimeout.test.js` 6/6：永不返回的 fetch 在超时后落定为 `null` 且 socket 被 abort；忽略信号的 fetch 也锁不住；超时/失败不缓存、下一次真重试；正常目录仍然一页只拉一次。
- `test/mods/autoFill.test.js` 5/5、`test/ui/devices.test.js` 17/17、`test/ui/chatPanelMount.test.js` 4/4、`test/ui/ai-picks-last.test.js` 2/2。

## 0.19.37 — 2026-10-30

**跟到官方 0.3.3：把上游 0.3.1 / 0.3.2 / 0.3.3 里那批「修 bug」与「功能动画」搬了进来（21 项），其中三条是玩家能立刻感觉到的 —— 固定穿透与百分比穿透的结算顺序、昆图斯第三形态不再每 3.5 秒一发大潮、非简体中文界面下近战干员能上高台了。**

`APP_VERSION` **0.19.36 → 0.19.37**；`UPSTREAM_VERSION` **'0.3.0' → '0.3.3'**。`PROTOCOL_VERSION`（2）与 `MOD_API_VERSION`（1）**都没动**
—— 本轮唯一新增的线上字段是 `cast` 事件的可选第 5 位（"不声明就没有"）。
**分阶段结算内核、官方四版本（`data/versions/`）、`PLUGIN_API` 抬 3 这三件大件明确不搬**，理由写在
[docs/history/0.3.3.md](docs/history/0.3.3.md) §40.4 与 `04-文档/上游0.3.3对比/00-总纲与建议.md`。

### 规则与结算

- **固定穿透先减、百分比穿透后乘**（官方 §37.30 / PR #798）：两种穿透同时存在时，改前是「先乘后减」，会**多穿透**。
  受影响的正是那些「同类穿透叠加」的内容（艾丽妮 / 圣聆初雪 / 迷迭香 / 送葬人 / Pith 这一类）。
- **攻击类技能占用普通攻击的回合**（§37.19 / §37.29 / §37.52 / §37.55）：技能就绪时按优先级选、同级随机，**没有攻击目标就不释放**，
  冷却从动画结束时起算。昆图斯第三形态因此变成**大潮与普攻交替**（游戏内每 7.00 秒一次；改前是 3.5 秒一次且普攻照常），
  断裂生殖在 7 段小队动作用完后不再释放；「自在」的【破桎而出】改为**需要有目标**才展开屏障。
- **重入式 buff 移除的崩溃**（§37.5）：`onRemove` 里再移除别的 buff 时会读到 `undefined` —— 这次修的是崩溃，不是平衡。
- **鸭爵「神秘顾客」每回合只抽一次**（#839）：四名玩家看到的替换数量、敌人与种类终于一致。
- **「进入休整期时」移到机变选择之后**（#851）：老鲤第 3 回合的 2 / 4 阶干员等不再早于机变 draft 出现在手牌里。
- **隐秘核心（第 15 回合）重新配对**（#845）：不再沿用最终攻势的搭档。**有意偏差**：我们**不做**上游的随机洗牌，
  保持业主 2026-10-16 的「按座位序确定式配对」，否则客户端缺 `bossPairs` 时的兜底会把摆人卡回道中。
- **凯瑟琳突变细胞每玩家每局一次**（#677）；**联防只给漏过来的那一波记账**（#675）：场上才出生的分裂 / 召唤子体不再被当逃逸者抬 ×N 扣目标生命。
- **血珀**（#720）每秒流失 10 % 最大生命（真实流失、可致死）；**心虚设计师**（#869）被阻挡时正面朝向阻挡者；
  **淤困**（#803）附着时闪现到阻挡者格心并自缚。

### 界面与表现

- **非简体中文界面下的两条规则读数**（0.3.1 #676 / #700，**这条是我们自己的老 bug**）：高台部署与攻击范围预览原来在**翻译后的文本**上匹配，
  于是 en / ja / ko / 繁中下 歌蕾蒂娅 / 崖心 / 见行者 判成"地面"、范围预览也算错，而服务端照收。现在从未翻译的原始记录派生旗标、
  读端旗标优先，中文路径逐字节不变（266 棋 × 全部 loadout = 1601 组 0 差异）。
- **第一期商店的装备位**（0.3.3 §38.1）：服务端如实报装备位数，空装备位画空卡、不再谎报「已购买 / 已售罄」。
- **换内容集后的道具图标**（0.3.3 §38.3）：贴图缓存改按**解析出来的图 URL** 存，不再按 item id；补位 / 自选编队的缓存也复核源对象。
- **敌人技能动画错配**：昆图斯第三形态的大潮原来播的是**崩坍**的动画（两者互换），一并修好；胄「死亡集群」、泥岩两槽、自在、
  斩胄 / 破胄、锏、阿利斯泰尔同理；**干员普攻片段**按官方动画表修正（德克萨斯 / 伺夜 / 归溟幽灵鲨 / 焰影苇草 / 耀骑士临光 / 瑕光）。
- **攻击回合内施放技能播官方技能动画**：`cast` 事件多了可选的第 5 位（该技能的官方剪辑长度），客户端在这一回合播技能剪辑、跳过普攻动画。
- **冷启动渲染超时**后 2 秒 / 8 秒各自动重试一次（#664）；**淤困的短距离瞬移**不再被插值"溜"过去。

### 验证

- 逐项都有可跑的断言（`test/sim/attack-slot.test.js` 6/6、`test/sim/hexcards-armor.test.js` 15/15、
  `test/content/enemies_bosses.test.js` 287/287、`test/sim/battle.test.js` 27/27、`test/shared/highGround-i18n.test.js` 12/12 等），
  每一条都做过「回退改动 → 红 → 还原 → 绿」。
- **本 checkout 没有 `test/golden/`**，golden 复算要在完整仓做（发版前必做）。
- 逐条取舍、证据与未做项：[docs/history/0.3.3.md](docs/history/0.3.3.md) §40 与 `04-文档/上游0.3.3对比/`（总纲 + 四份分报告 + 交付总账）。

## 0.19.36 — 2026-10-30

**新增：可充能技能显示充能层数（官方分段充能环）；第 16 回合「木桩演练」改用首领场地布阵、木桩血量提到 325 亿并拥有巨型受击体；爱国者悬赏的复活缩短到 5 秒。修：一台线上主机空转两小时的卡死。**

### 可充能技能：显示充能层数

「可充能 2 次 / 3 次」的技能以前看不出已经存了几层。现在战斗 HUD 会在 **SP 条右侧**画官方的分段充能环 —— 存了几层就亮几段，外观是本体客户端的 `ui/battle` 贴图（`<总段数>_<已亮段数>`，0 层用空心环）。

- 数据本来就在（`b.snap.charges`），补的是显示这一环。
- 充能次数来自技能的 `maxChargeTime`：2 次有 87 个技能、3 次有 11 个；普通单发技能不显示。
- 拿不到贴图（本机没抽素材）时**不画、不报错**，与改动前一致。

### 第 16 回合「木桩演练」

- **改用首领场地布阵**（业主「16回合没有设置成boss回合，导致地图有问题」）：玩家在 boss 场地（`bossL` / `bossR`）布阵，木桩站在首领的位置（板位 (10,10) 正好映射到它脚下的格子）。战斗本身仍是**普通作战** —— 没有共享血池、没有 30 万限伤、没有加时扣生命。
- **木桩血量 2000 万 → 325 亿**（业主「木桩太脆了」）：真实满配队会在测量窗口内把 2000 万打空，读数就断了。
- **木桩拥有 4.95 × 2.95 的受击体**（业主「木桩的受击范围」）：它画的是萨米的模型，1 格点体等于砍空气。因此它同时进了 `HIT_AREAS` 与 `SELF_BOUND`（巨型体必须自缚 + 无法被阻挡）。

### 爱国者（强怪悬赏）：复活 5 秒

倒地 60 秒 → **5 秒**，复活后的无敌也从 15 秒封顶到 5 秒（业主「把爱国者的复活时间减短到5s左右」）。

- 数据的 60 / 15 属于官方 7-18 那一场的三阶段设计；当悬赏怪用只是空耗，所以两个一起封顶。
- 只封顶不写死：用 `Math.min(数据值, 5)`，数据哪天比 5 小就照数据走。

### 修：线上主机卡死（100% CPU 两小时）

日志在刷 `hook nesting deeper than 32`。原来的熔断只统计**引擎错误**，而这类违规是以**内容错误**记的 —— 于是「跳过嵌套回调继续跑」无限重复，战斗永远结束不了。现在补两道**只数次数、不读时钟**（重放仍在同一 tick 结束）的闸：

- 一场战斗累计 **20000** 个 handler 错误（含被隔离的内容错误）就判 `timeout` 放弃；
- **单个 tick** 解析超过 **50000** 个伤害实例就放弃（互反伤循环不报错，错误计数看不见它）；
- 宿主侧再加一道墙钟：一次 `FieldRunner` 泵超过 **5 秒**就放弃该场并打印是哪个房间哪一局。

### 验证

- `test/render/charge-ring` 9/9、`test/sim/battle-budget` 4/4（新增）。
- `test/sim/battle` 27/27、`playtest5_bossbody` 12/12、`dummy` 9/9、`dummyround` 6/6、`waves` 9/9、`enemies_bosses` 287/287、`forkwave-batch5` 20/20。
- `browser-syntax` 6/6、`client-imports` 4/4、`version` 6/6；`docs-consistency` 与 `docs-paths` 与基线一致。
- 说明：本 checkout 没有 `test/golden/`，golden 回归在这一棵树上一直不可用（全部场景报「golden 里没有」，无一条数值变化），所以用上面这些真实内容套件替代。

## 0.19.35 — 2026-10-29

**新增第 16 回合「木桩演练」——清掉隐秘核心之后多一个专门量输出的回合；同版上线黑流树海 / 孤星 8 名敌人、5 张强怪悬赏、伤心的大锁与曼弗雷德两位领袖，伤害统计加入秒伤。**

### 第 16 回合：木桩演练

业主 2026-10-29「增加16回合，加一个『木桩』让玩家看看自己的输出」。流程从 `R14 最终攻势 → R15 隐秘核心 → 结算` 变成
`… → R15 → R16 木桩演练 → 结算`，只在**清掉隐秘核心**之后、且该模式本身有隐秘核心时出现（单人 / 同盟 × 普通 / 困难 / 绝境共 6 个模式；趣味模式与入门协议不变）。

- 木桩是「萨米的意志」复制改出来的：血量 **2000 万**、每秒自愈 1000、不攻击、不移动、不可阻挡、漏了不扣目标生命。
- **防御与法抗是 0 / 0**（萨米本体 800 / 40），这是刻意的：物理伤害是 `max(攻击 − 防御, 5% × 攻击)`，带 800 防时攻击力 800 的干员每一下只出 5%，量出来的会是「对 800 防目标的输出」而不是干员自己的输出。木桩是量具，所以取无甲靶。
- **没有免死机制**：单发 ≥ 血量的伤害仍然打得死它。撑满 60 实秒（≈120 游戏秒）靠的是血池规模 —— 无敌会让伤害恒为 0，正好违背这一回合的目的。
- 它不影响胜负与结算：不算首领回合、没有共享血池、不扣目标生命，`roundsPassed` 打完之后仍是 15（隐秘核心 `+1`），奖励与奖杯同源不变。

### 伤害统计：秒伤

面板加了第四个指标「秒伤」＝造成伤害 ÷ 本场已进行的秒数。

- 暂停时时钟一起停，所以暂停不会把秒伤摊薄；拿不到战斗时长时显示「—」并按伤害排行。
- 木桩回合打完，面板会以冻结状态**自动弹一次**（总伤害 + 秒伤 + 时长 + 分干员），关掉不再弹。

### 新敌人、新悬赏、新领袖

- **黑流树海** 5 名进波次：猎犬proto（大狗）、颂水贤者（吐水羊）、聆风猎手（瞬移老鼠）、空值体、恶笼草；撼地遗众（大象）因战力远超波次池、改走悬赏。
- **孤星** R-11 / R-31 动力装甲与大炮、打拳两套、以及「交通亭」量产型：同样改走悬赏。
- **5 张强怪悬赏**：爱国者、狂躁异质裂兽（主线 16-12 的「狂躁大熊」）、迷路的巨像（「无马巨像」，官方那张 `enemyeffect_b_18` 被抽选排除标记为 `unseen`、永远抽不到，这里补一张能抽到的）、撼地遗众、交通亭。
- **两位新领袖**：伤心的大锁（自缚巨型单位，2.95 × 2.95 受击区，同时攻击 2 个目标、自愈 0.25 %/s、三段召唤、每 20 次受击 100 % 法术反击、保护屏障、终结扣 30 目标生命）与曼弗雷德（专注叠攻速、军事训练 80 % 闪避、两形态与 20 秒重生）。

### 0.19.34c 未入账的修复

上一版只发工作树、没抬版本号，这一节补记：

- **任何转移的产出都不再被二次转移**（`damage.js` `isRedirectShare` + `dmg.redirectClaim`）——「骑士徽章」×「坚守」不再互删伤害。
- 债务显示「放债对象」；灵魂炸弹显示本局累计治疗量。

### 验证

- `test/match/dummyround` 6/6（含「隐秘核心清完 → R16 → 结算」两条真对局与建波守卫）、`test/sim/dummy` 9/9、`test/ui/damageReport` 32/32、`test/ui/damageReportDps` 11/11。
- 加回合撞红的两条老测试（`followups`、`bosshit-ticker`）按「观察点前移到隐秘核心结算」「solo 新图按一次 Ready」修好，10/10 与 5/5，覆盖没有缩。
- `test/sim/playtest5_bossbody` 12/12、`test/content/enemies_bosses` 287/287、`test/content/choices` 29/29、`test/match/{waves,results,finalAssault,cumStats}` 全绿；`test/data` 回到基线。

## 0.19.34 — 2026-10-27

**修：镜像协议会把「你盟约没激活的专属协议」从队友那儿复制过来 ＋ 补潘多拉 / 镜像的回归；圣佑的攻速攻击力与额外弹药进版。**

这一版把 `039ee86`（镜像跳过自己禁用的卡、圣佑追加攻速 / 攻击力 / 额外弹药）之后剩下的那个洞补上，并把三项一起发出去。

### 镜像协议：禁用过滤之外，还差「专属卡」

`hexPoolFor`（抽卡池的唯一判据）过滤**两**件事：**我禁用的**（`hexBans`）＋ **我盟约没激活的专属卡**（`requiresBond`）。镜像协议原来只看第一件，于是第 7 回合那批「仅在【谢拉格】/【拉特兰】/… 激活时才会出现」的专属协议，只要队友手里有、而我没有，就能被复制过来 —— 那是我自己的抽卡池里**永远不会出现**的一张牌。

现在 `mirrorCandidate` 对候选的每一张都问 `hexAvailableTo(picker, rec)`（`hexPoolFor` 用的就是它），再套一遍 bans。判据只问「**接受方**的池子要不要它」，与提供方是谁无关；以后给 `hexPoolFor` 加第三条规则，镜像自动跟上。

### 潘多拉：本来就对，补一条钉住它

潘多拉换牌走的是同一个 `hexPoolFor`，禁用的与专属卡的过滤本来就在。但原来的用例只钉了前者，这次补一条：换出来的每一张都必须属于**我自己**池子的集合（直接拿 `hexPoolFor` 做集合比对，而不是逐条猜规则）。

### 圣佑（`039ee86` 的改动一并进版）

- 【拉特兰】干员**攻速 +50、攻击力 +80%**（`passiveBuff` 幂等，`battleStart` / `deploy` 各刷一次，后部署的也吃得到）。
- 每消耗 1 颗弹药**额外再消耗 1 发**；额外这一发**不再补一次** `ammoUsed`，所以「每消耗 1 颗回复 5%」仍然是一次消耗结算一次。
- 弹药打空后技能照常结束：引擎在 `emit('ammoUsed')` **之后**才判 `ammoLeft <= 0`，所以额外扣到 0 也会正常 `end('ammo')`。实测 1 / 2 / 3 / 4 发起手都是 `1→0 结束`、`2→0 结束`、`3→1→0 结束`、`4→2→0 结束`，没有「0 发仍生效」。

### 验证

- `test/match/hextech` **79/79**（新增 3 条：镜像不复制专属卡、盟约激活时同一张可以复制、潘多拉换出的每张都在自己池子里）。
- 红绿：把 `hexAvailableTo` 那行去掉，「不复制专属卡」立刻变红；加回 79/79。
- `test/sim/hex-stone-kjerag-laterano` 通过；圣佑的额外弹药在 1/2/3/4 发起手下实测无残留技能。

## 0.19.33 — 2026-10-27

**修：百变离开干员后卡片写不出是哪两件装备；多份【盟约寄生】只生效一个（效果栏也只剩一个寄生对象）。**

### 改了什么

- 百变（锻炉）：`merged` 原来只随**干员装备行**发出去（`player/views.js pieceView` 的 `items[]`）。百变作为**一件道具片**回到整备区（卖掉带它的干员、或开了「卸下」的房间把它取下）时，它自己的 view 里没有 `merged`，而道具卡读的正是 `piece.merged`（`detailPanel ItemDetail → FusedFrom`）⇒ 卡片只剩通用文本、说不出是哪两件。现在道具片的 view 也带上 `merged`（其它任何 piece 的 view 逐字节不变）。
- 盟约寄生：第二份 ref（策略「管理员」/ 复制出来的 `hex:<id>#2`）本该各记各的寄生对象与基准线，但两侧都按**基础 id** 找 ref —— 备战侧 `applyHexExtras` 的 `find` 命中的永远是第一份（后选的队友把前一位覆盖掉），回合侧 `ctx.effect('hex:<id>')` 也读第一份（第一份刚把基准线推上去，第二份的增量恒为 0）⇒ 两份只当一份用、只有最后一次选中的队友被寄生。现在备战侧写**这次获得的那份 ref**，回合侧用新的 ctx 原语 `ctx.selfRef()` 读自己那份。
- 效果栏：同卡多份的合并键从 `hexId` 改为 `hexId + desc` —— 寄生对象不同就各占一行（玩家看得见两个对象），完全一样的两份（复制出来的同一张卡）仍合并成「×2」。
- 文档与用例：`docs/META.md` 的 ctx 表补 `effect(id)` / `selfRef()` 一行；`test/match/effects-view-copy` 的前提（管理员获得时复制）已在 0.19.32 移除，改为直接走 `applyBandHexCopy` 那条缝，钉的仍是效果栏的合并规则。

### 验证

- `test/match/hextech` 73/73（新增「百变回到整备区」「第二份寄生各寄生各的」两条；把任一侧的修复回退，对应用例实测变红）。
- `test/ui/fused-item-view` 2/2（真一局 → 融合 → 卖干员 → 整备区 → resolveDetail → 道具卡）、`ui/fused-item-card` 5/5、`ui/fused-bonds` 6/6。
- `test/match/effects-view-copy` 1/1、`content/hextech` 60/60、`match/meta` 9/9、`match/bonds` 7/7、`match/draft` 10/10、`match/admin-extra-pick` 7/7、`match/admin-copy-own-pick` 3/3。
- 本机 `node --test` 子进程受限，以上均用 `node <file>` 同进程执行。

## 0.19.32 — 2026-10-27

**修：骑士徽章锁血无限（再部署刷新）＋ 真实伤害 ×2；燎原 300 层坚守并入真坚守；三连透支不按库存校验；冰雪消融数值下调。**

### 改了什么

- 骑士徽章：锁血改为**每场一次 5 秒窗口**，窗口结束正常阵亡；**再部署刷新**（下一次致命重新开窗），【移动】与开局部署不刷新。真实伤害 ×3 → ×2。
- 燎原：300 层时炎干员**并入真【坚守】成员名单**，参与 40% 分担 / 反伤 / 脆弱；不再因为真坚守先结算而整个失效。
- 三连透支：抽取与授予都**不按库存校验**——池子空了也授予，且不从池子扣张数（不会把 left 扣成负数），修复「有概率不生效」。
- 冰雪消融：消融后 +1 层（原 5）、伤害 130% / 260%（原 180% / 360%）、40% 减速 6 秒（原 60%）；75 层被动不变。
- 数据与文案：重建 `data/hextech.json` / `items.json` / `effects.json`；en 语言包、`docs/design/match.md` 与设计稿同步。

### 验证

- `test/sim/hex-stone-kazimierz` 7/7、`hex-stone-yan-sargon` 6/6、`hex-stone-kjerag-laterano` 21/21。
- `test/content/hextech` 60/60、`content/items` 71/71、`content/bonds_addon` 41/41、`match/hextech` 71/71。
- 本机 `node --test` 子进程受限，以上均用 `node <file>` 同进程执行。

## 0.19.31 — 2026-10-26

**联防音乐换成《雨爱》DJ 版（设置里可关）；大厅背景换成官方「始发」「星迹」整图，入口卡加官方剪影与方舟字母标。**

### 改了什么

- 联防音乐：设置 →「联防音乐」默认开。联防阶段改播 `public/assets/audio/bgm/unite_rainlove_dj.m4a`（《雨爱》DJ 版），走 `audio.js setCustomBgm`，与既有 crossfade / 音量 / 静音同一条路径；关掉或文件缺失时回落到清单里的官方 `bgm.unite`（m_bat_corrosion）。纯本地，不上报、不落对局。
- 大厅素材：`hubBackdrop` 新增「始发」（官方 bg_rogue_3 整图，默认）与「星迹」（bg_p3r_1）两个主题；老玩家的 `hub.backdrop` 偏好做一次性迁移到「始发」；素材缺失时回落到夜巡。
- 大厅入口卡：用官方陆行舰剪影作底纹（去色、低透明度），独立 / 同盟两个入口换成官方方舟字母标（`ui/homeicon` 的 `mark_solo` / `mark_coop`）；素材缺失时退回原字形图标。
- 文案：四个语言包补「联防音乐」「始发」「星迹」与开关提示；`docs/ASSETS.md` 记下自定义联防曲的来源、响度与重编码命令。
- 素材不在 git 里：`public/assets/**` 被忽略，`unite_rainlove_dj.m4a` 与 `ui/hometheme/*`、`ui/homeicon/*` 由本机素材包提供；没有素材的 checkout 仍播官方联防音乐、用程序化大厅背景。

### 验证

- `test/ui/unite-music.test.js` 8/8（设置归一化、四语言包、开关切曲、缺文件回落、只影响联防）。
- `test/browser-syntax.test.js` 6/6、`test/client-imports.test.js` 4/4、`test/version.test.js` 6/6。
- 本机 `node --test` 子进程受限，以上均用 `node <file>` 同进程执行。

## 0.19.30 — 2026-10-26

**第 7 回合变成「盟约专属协议」抽取回合；【锻炉】获得时给薄绿、洛洛；炎 / 萨尔贡 / 谢拉格 / 拉特兰 / 阿戈尔 / 叙拉古 / 卡西米尔 各新增一张专属协议。**

### 改了什么

- 第 7 回合：`format.rounds = [1,3,6,7,11]`、`format.exclusiveRounds = [7]`。抽卡池只放当前激活核心盟约的 `requiresBond` 卡；没有激活核心盟约时回退普通池（`server/match/match/hexDraft.js _hexPoolFor`）。抽卡界面标注「盟约专属协议」。
- 锻炉：`effect.onPick.chess.ids`，获得时立即得到【薄绿】与【洛洛】；`applySpec` 新增 `chess.ids` 指定干员形式。
- 七张新专属协议（3 阶）：燎原（炎）、绿洲（萨尔贡）、冰雪消融（谢拉格）、圣佑（拉特兰）、协同进化（阿戈尔）、教父（叙拉古）、骑士（卡西米尔）。
- 战斗半段在 `server/sim/content/hexcards/stone_*.js`；卡西米尔【骑士徽章】在 `server/sim/content/items/knightbadge.js`（装备驱动，不依赖卡）。
- 备战半段：`applySpec` 新增 `deployCap` / `layerGift` / `bondPriceDiscount`；新装备【骑士徽章】`chess_item_9_98_e_a`。
- 阿戈尔：`bonds/core.js devour()` 在持有【协同进化】时跳过 5000 物理流失，并在吞噬结束时 emit `egirDevourEnd` 给卡脚本结算属性。
- 数据与文档：重建 `data/hextech.json`（131 张玩家卡）与 `data/items.json`；en 语言包补 8 张卡名/描述；`docs/design/match.md` 记规则与 [ASSUMED] 口径。

### 验证

- `test/sim/hex-stone-{yan-sargon,kjerag-laterano,egir-siracusa,kazimierz,wiring}` 全绿（5 / 21 / 3 / 4 / 2）。
- `test/match/hex-exclusive` 5/5、`test/content/hextech` 59/59、`test/content/items` 71/71、`test/match/hextech` 71/71。
- 本机 `node --test` 子进程受限，以上用例均用 `node <file>` 同进程执行。

## 0.19.29 — 2026-10-26

**撤下「畸变体傀儡」（`enemy_1130_infstr`）（业主 2026-10-26「把删除畸变体傀儡 enemy_1130_infstr 改动发布了」）。**

这个敌人只做一件事：被击倒时分裂出两个自己。哪怕分裂只做一代（子怪带 `forkSplit` tag，自己的 death 钩子直接返回），
它落到哪个池子就把那个池子的身体数翻一倍 —— 业主不要这个效果，所以整个敌人一起撤：没有 kit、不进任何波次池、
研究文件里也不再有它的行。

### 改了什么

- `server/sim/content/enemies/forkwave.js`：删掉 `enemy_1130_infstr` 的 kit，以及只为它存在的 `SPLIT_TAG` 常量。
- `docs/research/16-extra-enemies.json`：第二批从 6 个变 5 个，畸变体傀儡那一行删掉，`_meta.notes` 记下撤下理由。
- `tools/local-extract/extract.py`：`ENEMY_SPINES` 去掉 `enemy_1130_infstr`，模型不再抽。
- `tools/assets/local-enemy-spines.json`：删掉它的 spine 元数据。
- `data/enemies.json` / `data/factions.json` / `data/assets.json`：`node tools/build-data.mjs` 重算 ——
  enemies 304 → **303**；资产清单 enemies 304 → **303**（它在清单里只有 `spineLocal` 一条字面量，不占
  `stats.files` / `stats.bytes`，所以只有 `stats.enemies` 与 `hash` 变）；factions 里 12 个池子少了一个候选键、
  5 个池子因此缩到 4 个（官方键仍在 index 0，不受影响）。
- `test/content/extra-enemies.test.js`：原来那条「分裂只做一代」的回归随 kit 一起删；换成断言它**没有 kit、不在任何池子里、
  研究文件里也没有它** —— 守的是「撤干净了」，而不是「撤了但留个尾巴」。
- `docs/DATA.md` / `docs/BALANCE.md`：第二批那张表把它划掉并标注撤下理由。

### 验证

- `test/content/extra-enemies.test.js` 13/13（含新的「out of the batch — no kit and no pool slot」）。
- `test/content/enemies_bosses.test.js`、`test/content/tokens_summons.test.js`、`test/match/waves.test.js` 全绿。
- `node tools/build-data.mjs --offline` 与改动前逐字节比对：只有 `data/enemies.json`（少一条）与 `data/factions.json`
  （池子换键）变，其余 13 个生成文件一字未动。

## 0.19.28 — 2026-10-26

**敌方协议「亡语」120% → 50% ＋「悬赏倍增」新增对悬赏敌人 +30% 伤害（业主 2026-10-26「发布」）。**

两条都是数值/效果改动，没有新机制。

### 亡语：120% → 50%

业主「敌方协议亡语，120%的数值降低到50%」。

`ehex_deathrattle` 的 `params.ratio` 1.2 → **0.5**，卡面同步改成「造成其攻击力 50% 的法术伤害」；sim 侧
`ENEMY_VERB_SCRIPTS.deathrattle` 的缺省值也从 1.2 改成 0.5（与「铁壁」ratio 改 10% 那次同一个做法 —— 手写 ref
不带 `params` 时不会按旧数值跑）。范围不变：仍是被击倒敌人周围四格、法术伤害、走正常法术减伤。

### 悬赏倍增：新增「对悬赏敌人 +30% 伤害」

业主「悬赏倍增，加个对悬赏怪增加30%伤害的效果」。

卡面：`本局中，你获得的悬赏资金 ×3；作战中，你的单位对悬赏敌人造成的伤害 +30%。`

- 钱那一半不动：`bountyMul: 3` 仍由结算路径（`settle.js` / `bossRounds.js`）乘。
- 新增 `bountyDamage: { pct: 30 }`：`install()` 里加一个 `hit` 钩子 —— 拥有该卡的玩家，其己方单位（含召唤物）
  对 `tag === 'bounty'` 的敌人 `dmg.mul *= 1.3`。已被取消的伤害实例跳过；纯乘区，不会递归。
- **必须同时进 `BATTLE_SPEC_KEYS`**：这张卡以前是纯准备阶段（ref 被标 `battle: false`），不声明的话战斗里永远
  看不到它；`test/match/hextech.test.js` 的 prep-only 清单已按设计把它移到 battle 清单。
- 悬赏怪的三条路径都已核实带 `tag: 'bounty'`：普通回合（`withBounties → bountyPlan`）、首领/隐秘核心
  （`bossRounds → bountySpawns`，同一个 `bountyPlan`）、联防（`leaked[].tag → planUnite → buildUniteWave`）。

[ASSUMED: 1) 「你的单位」含召唤物（判定 `side === 'ally' && ownerId === 你`）；若只算干员，加 `kind === 'op'` 即可；
2) 只认对局派生的悬赏怪（`tag === 'bounty'`），内容卡自己刷的敌人（通缉令 / 通厕大队）不吃这 30%。]

### 验证

- `test/content/hextech.test.js` 57/57：新增一条 data pin（ratio 0.5、卡面不含 120 而含 50、`bountyDamage`、
  `BATTLE_SPEC_KEYS` 含 `bountyDamage`、`hasBattlePart` 为真）。
- `test/sim/hextech-battle.test.js` 85/85：新增两条 —— 亡语伤害 = 敌人 ATK × 0.5 经法术减伤（RES 0 → 300、
  RES 50 → 150）；悬赏倍增同场两玩家实测（有卡打悬赏怪 1300 / 打普通怪 1000 / 无卡打悬赏怪 1000，取消实例不乘）。
- `test/match/hextech.test.js` 71/71、`test/content/items.test.js` 71/71、`test/sim/browser-data.test.js` 5/5。
- `node tools/build-hextech.mjs --check` 通过（124 player + 43 enemy）。

### 顺手

README 的版本号表格还停在 `0.19.26`（0.19.27 那次漏改），这次一并更新到 0.19.28。

## 0.19.27 — 2026-10-26

**协议源石装备改成「装上就生效」＋ 多人机变选装备不再缺牌 ＋ 管理员第二次三选一能刷新能选（业主 2026-10-26「发布」）。**

这一版收掉业主同一天报的三个问题：装备靠卡才有、多人房道具不够分、管理员的第二张票点了没反应。

### 修：协议源石装备不再依赖对应的协议源石卡

业主「所有协议装备都依靠对应的协议源石生效的bug这个还没修」。

【残光】【加护】【万物归虚】【尸山】【心之钢】【恶魔之契】六件装备（data/items.json 的 chess_item_9_9x）的战斗效果
写在**协议源石卡**的脚本里（hexcards/batch15a.js、hexcards/batch15b.js、hexcards/heartsteel.js 与 sim/content/hextech.js
的恶魔形态块），用 ownersOf('hex_xxx') 判「玩家拥有这张卡」。于是【神器整备】按阶位发出的【加护】【残光】和随机 3 阶
装备——玩家根本没有那些卡——到手是死的；工坊、测试面板发出的同理。

改法：效果搬回装备本身。

- 新增 server/sim/content/items/protocol.js：六件装备的 BY_ITEM 行为（与【幽魂】9_90 同一个家），数值全读
  data/items.json 的 params（缺字段用卡面默认值）；items/battle.js 把 PROTOCOL_ITEMS 合进 BY_ITEM。
- 卡脚本删掉装备半边，只留卡级效果（玻璃大炮 / 身负重担 / 破伞 / 旧日之力）与「发装备」；HEX_SCRIPT_KEYS /
  BATTLE_SPEC_KEYS 同步收窄，heartsteel.js 删除。
- 【万物归虚】两个半边都归装备：装备时清空备战区、人数记在**这件装备** piece 的 state 上（不再写卡 ref），battleInput
  以 unit.itemState 带进战斗、players.js 拷到 u.itemState；【锻炉】融合时两件的 state 合并，【百变】不丢层数；
  pick 时不再清空备战区（卡面写的是「装备时」）。
- 【心之钢】：玩家任一干员装备着它，该玩家所有【坚守】干员吃到（一个玩家一个 battleStore 幂等 hook，多件不双触发）。

**行为变化**：卡在手上但没装到干员身上时，这些装备不再生效——这正是「装备效果属于装备」的口径。

### 修：多人机变「选装备」铺牌数不足（机密商店永远只铺 6 张）

业主「多人的时候如果出选装备的惊变，装备不够选」。

server/match/choices.js 的 shopDraftCards 按 choices.json 的 shopDraft.slots（官方 6 个槽）逐槽出牌、最后 slice(0, n)，
out 最多 6 张 —— 7 人以上永远只有 6 张；startSpTurn 在无牌可选时直接结束机变，第 7 人起一张装备都拿不到。触发点是
R11 抽到 shop family（多人 标准 / 险境 / 深渊 的 R11 权重里都有它）。机变卡数本来由 generateDraft 保证
max(官方张数, 存活人数)，只有这一条分支没兑现。

改法：官方 6 槽先走一轮（≤6 人与从前逐字节一致），n 大于槽数时按同样槽序继续循环取槽直到出满 n 张。
bounty / supply / tactic 三种 family 已核对本来就能铺满。

### 修：管理员第二次三选一不能刷新、新一批卡点不动

业主「策略『管理员』第一回合第二次三选一不给刷新不能选」。三处原因：

1. **服务端刷新闸门用错判据**：rerollHex 以「已经记过一次选择」（picks[pid] != null）拒绝；管理员选完第一张后 picks
   里必然有值、但还欠第二张，于是第二批牌的两本刷新（整批 1 次 / 每张各 1 次）全被 ALREADY 拒绝。改成与 pickHex
   同一个判据 _hexPicksLeft(pid) <= 0。
2. **换牌不续时**：草稿只有一条 deadline（enterHexDraft 时上表），换第二批牌时不重设；第一张选得晚的玩家，新一批牌
   会被同一个定时器立刻自动选掉（超时会补完所有欠票）——屏幕上一闪而过。现在换牌时重新 setDeadline（非单人局）并同步
   turnDeadline，客户端倒计时跟着刷新。
3. **客户端确认动画锁死新卡**：hexOverlay.js 的 vanishing 只记 idx，动画期间锁住全部点选；选完第一张后服务端立刻换
   一批三张，而动画还挂着（620 ms + 1.5 s 兜底），新卡在这段时间里点不动。改成 { idx, key }，key 是这一批 offer 的
   签名（offerSignature）；批次一换旧动画立即失效（vanishActive），新卡马上可点。

### 验证

- 新增回归：五件装备「没有卡、只有装备也生效」、【神器整备】七件装备接线门、【万物归虚】装备→battleInput→战斗全链路；
  机变铺牌 n=7/8/10/20 与 3 模式 × 4 family × 8/20 人、8 人 HARD R11 机密商店 E2E；管理员第二批刷新 + 换牌续时、
  客户端批次签名 / 刷新闸门。
- 与「同一工作树、仅回退本次源码」的基线逐条对比：test/content 671 例、test/match 951 例**均无新增失败**（本次 7 条
  新测试在基线上红、现在绿）。
- 既有的红（与本次无关，工作树里另一位 AI 的自制干员 / 工坊包娅娜 / 数据漂移所致）保持不变。

## 0.19.26 — 2026-10-25

**管理员吞牌修复 ＋ 两个新策略「管理员2」「管理员3」＋ 玩偶批发商每回合再给一个（业主 2026-10-25）。**

### 修：管理员「第一回合多选一次」在倒计时到点时会吞掉第二张

业主「管理员策略有问题，不一定能选两次」。根因在 `server/match/match/hexDraft.js` 的 `_timeoutHexDraft`：它按
「这名玩家已经记过一次选择了吗」判断要不要自动选，然后**无条件** `finishHexDraft()`。管理员的第二次选牌是同一场
草稿的第二轮，玩家选完第一张时 `picks[pid]` 已经有值了，于是超时循环**直接跳过**这个人，紧接着的强制结束把那张
票一起关掉。

**「不一定」的准确边界**：单人局草稿不计时（`soloUntimed`），所以一定拿得到两次；**联机局有 30 秒倒计时**
（`data/hextech.json` 的 `timerSec`），第二张没点完就没了。

改法：`_timeoutHexDraft` 改成按「还欠几次」（`_hexPicksLeft`）判定，把每名玩家欠的票**逐张补完**；`_applyHex` 会
重新发牌，所以每轮重读 offer，循环有上界、空 offer 退出（保留原来的兜底强制结束，不会卡住阶段）。
机器人座位有两个同源问题一起修：`scheduleHexBot` 用同一个「已记过选择」判断（AI 永远不选第二张），且重新发牌后
没有重新排程。

### 新增策略「管理员2」「管理员3」

| 策略 | 效果 | 实现 |
|---|---|---|
| **管理员2** | 第 1、3 回合开始时，**随机**获得一枚协议源石 | `band_hex_grant_rounds { roundA: 1, roundB: 3 }` |
| **管理员3** | 第 4、10 回合开始时，获得【潘多拉魔盒】 | 同一个 buff + `bbStr.hexId: "hex_pandora"` |

两个策略共用一个 buff 键：`bb.roundA` / `bb.roundB` 是那两回合，`bbStr.hexId` 钉住卡片（不给就是随机抽）。
`bb` 必须全是数字（`test/data.test.js` 逐值校验），所以两回合是两个具名键而不是数组。

随机是抽**这名玩家自己的池子**（`hexPoolFor`：禁用表 + 专属卡的盟约条件），排除已拥有，再按 id 排序用种子的
`rngHex` 抽 —— 同一局可复现，也不会抽到被禁掉的卡。发放走 `grantHex`（生产发放路径），所以「获得时」的全套效果
照跑。触发点在 `startRound` 的 `onRoundStart` 结算**之后**：这张卡是「本回合获得」的，它自己的每回合部分从下一回合
起算——与草稿选牌一致；没有命中的回合既不碰状态也不碰 RNG。

管理员3 的第二次（R10）会把当时的**全部**协议源石再重掷一遍（包括 R4 那次洗出来的）——这是潘多拉魔盒本身的效果。

### 玩偶批发商：获得时 1 个 ＋ 之后每回合 1 个

`effect` 里保留原来的 `onPick.randomItem`，再加一条 `onRoundStart.randomItem`。两半走同一个 `spec.randomItem`
处理器（它不按 hook 分流），没有新机制。卡面文案同步。

### 顺手修掉两处随改动变旧的数据计数

`data/bands.json` **41 → 43**、`data/hextech.json` 的 `playerHexes` **123 → 124**。124 是 0.19.25 加「复制」时
漏改的，`test/content/hextech.test.js` 里 3 条断言因此**一直在红**；`bands` 那几条同源。`docs/DATA.md` /
`docs/design/overview.md` / `docs/design/engine.md` 的策略数一并跟上（40 官方 + 3 个手写策略）。

### 验证

- 新增 `test/match/admin-round-hexes.test.js`（6 条）：数据面、玩偶批发商「获得 1 + 每回合 1」、buff 读取、
  管理员2 的 R1/R3 与「其它回合为 0」、管理员3 的 R4/R10（用「之后拥有的全是 3 阶」反证潘多拉真的跑了），
  以及一条**差分整局**（同种子，只有 bandId 不同 ⇒ R1 开局时管理员2 恰好多一张协议源石）。
- 管理员倒计时修复配红绿回归：撤掉修复时 2 条变红，加回 5/5 绿。
- 通过：`hextech` 71/71、`content/hextech` 55/55、`items` 64/64、`hexcards-25cards` 4/4、`draft` 10/10、
  `draft-many-players` 2/2、`grantHex` 4/4、`sp-payoff` 5/5、`admin-extra-pick` 5/5、`admin-copy-own-pick` 3/3、
  `hex-replicate-doll` 4/4、`announce` 24/24、`version` 6/6、`i18n-server` 5/5。
- `bands` 37/2、`docs-consistency` 16/9、`docs-paths` 3/4、`fullmatch` 3/5 与改动前逐条相同（既有问题，无新增回归）。

## 0.19.25 — 2026-10-25

**官方特效回归 ＋ 敌人模型修复 ＋ 尸山合成 ＋ 管理员第一回合多选 ＋ 协议源石「复制」＋ 悬赏「破财消灾」＋ 手机横屏商店（业主 2026-10-25）。**

0.19.24 上线之后业主又报了**三次故障**、提了**三处规则改动**，全部收在这一版。其中**两件是同一个病根**：`data/local-fx.json`、
`data/local-assets.json` 这类**本机产物进不了 git**，于是「仓库里有、包里没有、服务器上更没有」——
两个故障的表现都不是报错，而是**整层资源静默降级**。

### 修：官方特效整层消失（`data/local-fx.json` 没跟着上服务器）

| 症状 | 根因 | 修复 |
|---|---|---|
| 设置里「官方特效」整排不见，实战完全没有官方打击 / 投射物 / 技能特效（业主「官方特效怎么没了」）| `data/local-fx.json`（4518 条 prefab，1,221,408 B）是 `tools/local-extract/fx.py` 写的**本机产物**，被 `.gitignore` 排除，因此既没进 git、也没进发布包；B 槽 `/opt/Stronghold-Protocol-b/data/local-fx.json` **不存在**。客户端读不到这份清单就判定「这台服务器没有官方特效」并**整层关掉**——不报错、不 404、设置项直接消失 | 打包脚本把该文件列为**必带项并加校验**（缺文件 / prefab 数不足即拒绝出包）；本版包内带齐 |

特效**文件本身**（`public/assets/local/fx/**`，12534 个 / 212 MB）两台机器上一直都在——坏的只是那份「有哪些文件」的索引。
以后不用登机器猜：`/healthz?traffic=1` 的 `assetHashes.views` 会逐份列出三份清单（`assets.json` /
`local-assets.json` / `local-fx.json`）建成没有，**缺的那份不出键**。

### 修：新增敌人的本地模型全部加载不出来

业主「有人新增敌人的素材没加载出来」。`data/assets.json` 里 52 个敌人的 `spineLocal.group` 全是空的：
这一格由 `tools/local-extract/rebuild-enemy-groups.mjs` + `fetch-assets --local-spines` 现场注入，
输出同样被 `.gitignore` 排除，于是**仓库里的 `data/assets.json` 天生缺这一格**，离线跑就是全部 52 个都找不到模型。
重新生成后语义 diff 为 **52 增 / 0 删 / 0 改**（只补 `group`，一个字节别的都没动），并进了本版发布包。

### 修：两件尸山合不了 ＋ 因小失大×盟约之主互踩 ＋ 复制出来的盟约没效果

业主「这因小失大和盟约之主卡一起又出bug了；两个装备尸山应该能合成；好多盟约复制了没效果」，三条是三个独立缺陷：

| 缺陷 | 根因 | 修复 |
|---|---|---|
| 两个 尸山 装备在身上不能合成 | `tools/build-data.mjs` 的 `CUSTOM_ITEMS` 没有「合成」这个概念，自建装备只能是终点 | 加 `mergeInto`；`尸山` → **`尸山·极`**：属性 ×1.5、技力 +2、回血 **2%/s**（按业主裁决）。数值读的是**装备上那件**的 `params`，不是卡面 |
| 因小失大 + 盟约之主 一起拿，因小失大 的 +1 消失 | `setBondCountBonus` 只有一个累加格；盟约之主 回合开始重置为 0 时把别人的份额一起抹了（实测 `preciShip 1 → 0`）| 改成**按来源记账**（`bondCountBonusBySource`），各写各的、再求和；谁重置都不会动别人的 |
| 复制出来的盟约「没效果」 | 复制件的 ref 带 `#<copySeq>` 后缀，按基名查账时被当成同一份，增量被折叠 | 记账 key 跟着**来源 ref** 走（`ref.id` / `ref.key` / `source.key`），复制件单独成账 |

### 管理员：第一回合的协议源石多选一次

原机制是「获得协议源石时复制一个，限一次」，业主改成**多选一次**。落地形态：R1 那次抽卡选完之后**再发一组全新的三选一**
（`band_hex_extra_pick_r1`，`hexDraft.js`），选完才继续；重抽次数与槽位次数**跟着新一组重新给**，否则第二组会带着第一组的花费。
`applyHex` 里原来的 `applyBandHexCopy` 调用已摘除——**复制这个动作从「获得时被动触发」变成了一张新卡**（见下节）。
`applyBandHexCopy` 本身保留（导出的、有测试的接缝，工坊包仍可调用），只是**没有任何策略再携带 `band_hex_copy_once`**。

### 协议源石「复制」2 阶 ＋ 玩偶批发改成获得时给

- **新增协议源石「复制」（2 阶 / gold）**：获得时**随机复制一个自己已拥有的协议源石**，随后**自身消失**。
  复制件是**再走一遍完整的获得流程**（`onHexPick` / LP / 附加效果 / dispatch 都重跑），不是照抄一份死数据，
  所以「复制一张复制」不会递归，而复制一张有回合结算的卡会真的把结算再挂一遍。
- **协议「玩偶批发」**：从「回合开始给」改成「获得时给一个玩偶」（随机 `chess_item_2_05_e_a` / `chess_item_2_07_e_a`），
  业主原话「在获得时，获得一个玩偶」——早拿早用，且不会被后续回合重复触发。

### 悬赏决策「破财消灾」：花 1 资金跳过本回合悬赏

悬赏轮多一个**人人都能各选一次**的选项：支付 **1 资金**，本回合不拿悬赏（`断头台` / 多轮卡一类的坑位由玩家自己权衡）。
它只出现在**悬赏轮**（`draft.family === 'bounty'`），不走 `taken` 表，所以**一个房间里多个玩家可以同时选它**，
选了之后还在抽的人不受影响。资金不够时返回 `NO_FUNDS`，不会静默吞掉。
协议上它是 `g.choice { idx: -1 }`——为此 `shared/protocol.js` 把 `idx` 下界从 0 放宽到 -1（只这一处，正数语义不变）。

### 修：手机横屏下商店与交易所面板溢出屏幕

业主的手机截图（≈700×315 CSS px）。根因不在组件尺寸，在**根字号地板**：`theme.css` 的字号是
`clamp(40px, min(100vw/19.2, 100vh/10.8), 240px)`，横屏手机 `100vh/10.8` 远小于 40px，于是**下限 40px 恒定生效**，
1rem 永远是 40px —— 按 `vh` 算多少都救不回来。改成把卡片尺寸提到变量上，并按**视口高度**分档：
- 商店：`--shop-card-h/--shop-card-w`（2.24/1.56rem），`≤420px` 高降到 1.5/1.04rem、`≤340px` 再降到 1.28/0.92rem 并隐藏 `shopbar__remain`；
- 交易所（包版本随之抬到 **1.4.5**）：`≤420px` 时面板顶到底改为 `safe-area + 44px` → `safe-area + 6px`，
  头部/盘口/指标压缩，摘要改 4 列，列表保底 72px。

实测（`Emulation.setDeviceMetricsOverride` 700×315 @2x，落点 676×355、1rem = 40px）：商店卡 90→60px、面板底 342→334px；
交易所面板顶 88→44px、底 349 < 355px。两者都不再被裁。

### 验证

- 新增红绿回归：`test/match/sp-payoff.test.js`（5）、`test/match/admin-extra-pick.test.js`（3）、
  `test/match/hex-replicate-doll.test.js`（4）、`test/content/hexcards-25cards.test.js`（4）、`test/content/items.test.js`（64）。
- 通过：`hextech` 71/71、`items` 64/64、`hexcards-25cards` 4/4、`sp-payoff` 5/5、`admin-extra-pick` 3/3、
  `hex-replicate-doll` 4/4、`version` 6/6。
- 其余套件的失败条数与失败用例与 0.19.24 逐条相同（都是既有问题，见 `05-部署/` 的上线记录），本版没有新增回归。
- 发布包校验：自带 `data/local-fx.json`（4518 prefab）、52 个敌人模型、52 条 `spineLocal.group`，缺一项即拒绝出包。

## 0.19.24 — 2026-10-25

**首领战「吞伤害」修复 ＋ 大肥鱼 0.4.1 ＋ 交易所 1.4.4 ＋ 房间模组对话框（业主 2026-10-25「把当前版本发布包括其他ai做的」）。**

### 修：打 boss 伤害过高时被吞（限伤没有传到首领战）

| 症状 | 根因 | 修复 |
|---|---|---|
| 叠到 999 层的大伤害打领袖变成 0（业主报「圣聆初雪吞伤害」）| 限伤（单次 ≥ 300000 整次作废）只在首领战生效；本服部署早已用 `SP_BOSS_HIT_LIMIT=off` 解除，但**首领场的 BattleSpec 漏带这条设置**，浏览器重建战场时退回内置 300000 | 首领场选项补上 `bossHitLimit`（`bossRounds.js`）；`createBattleFromSpec` 也接受调用方的 `opts.bossHitLimit`（`spec.js`）|

最终攻势 / 隐秘核心由浏览器跑，而它们的 spec 是**唯一**没带 `bossHitLimit` 的一条（普通回合、联防、服务端真跑都带了）。
未配置的服务器仍然发出与从前逐字节相同的 spec（键只在部署设了变量时才出现），所以官方 300000 的口径不变。

### 大肥鱼 v0.4.1（`workshop/ds-whale/`）

- **S3「深度求索·涌现」自带的音乐**：业主「放 3 技能时播放 `LetMeGo.m4a`」「技能停止音乐停止」。第一版挂在台词槽上停不下来
  （语音通道没有停止入口，而曲子 2 分 05 秒远长于 S3 的 25 秒），改成 **kit 发 fx 事件、客户端 fx 播** —
  `battle.fx('music', { url, dur })` / `battle.fx('musicStop')`，由 `FxSystem` 的每帧 update 管生命周期，
  技能一停声音就停，换场不残留。
- **盟约「前文明」提速**：每消耗 **5** 点部署费用加 1 层（原 20 点）。实测一局 13 个普通回合约 **199 层**，
  三个阈值（50 层扩范围、150 层 +20 远见…）现在一局内都吃得到；改前只有 39 层，两个都到不了。
- **数值与文本对齐**：S1 特性提高到 35%；S2 改为每层**本场战斗特性 +2%**、治疗+护盾改为**她最大生命 80%**；
  S3 鼓舞改为**她最大生命 65%**、敌方脆弱 +50%；T2 庇护改为 **20% + 每层 2%**（不设上限）。

### 引擎侧：`music` / `musicStop` 两个 fx 类型

`public/js/render/fx/` 新增两个**不画东西**的 fx：`kinds.js` 注册、`simfx.js` 分派、`zones.js` 实现
（独立 `HTMLAudioElement` + 0.35 s 淡出，`clear()` 时一并停）。用 fx 系统承载而不是新建音频通道，
正是因为它本来就有每帧 `update` 与 `clear`，一处就能保证「技能停了声音也停」。

### 源石证券交易所 v1.4.4（`workshop/originium-exchange/`）

业主「让持仓和负债可以显示小数」：持仓市值 / 负债 / 总资产 / 现金改为**两位小数 + 千分位**
（3 股 × 3.07 = 9.21 原来被 `Math.trunc` 抹成 9）。跟随既有的「保留小数 / 无小数点（×100）」显示开关。

### 修：房间模组勾选面板在手机上「应用更改」被挤出屏幕

业主的手机截图（420×910）：勾选面板是房间屏里的一块普通文档流，而房间屏本身不滚动（`overflow: hidden`），
模组一多「应用更改」就落到视口外、且没有任何滚动条能拉回来。改成一对话框（Modal）：限高、列表自己滚动、
脚注永远可见；触摸档按 `--tap-min` 把按钮抬到 44 px。

### 验证

- 新增 4 条红绿回归（`test/match/playtest6-limits.test.js`）：撤掉修复时 3 条变红，加回后全绿。
- `clientCombat` 26/26、`bosshit-ticker` 5/5、`unite-variant-nohelper` 5/5、`i18n-server` 5/5；
  `workshop-pack.mjs list` 5 个包全 VALID。
- 与纯 HEAD 逐条对照：`playtest6-bosspool`（4/3）、`bosshp`（4/1）、`i18n`（7/3）、`i18n-packs`（12/2）、
  `originium-exchange`（21/1）的失败条数与失败用例**与改动前完全相同**，都是既有问题
  （`playtest6-bosspool` 的 3 条是本地装着 `workshop/*/assets/` 时才复现的环境相关项）。
- 沙箱内跑不了的：`client-static` 全部 251 条「syntax error」与几条 `spawnSync` 用例是 EPERM（pipe 被拒），
  逐个 `node --check` 校验 9 个改动模块全部通过。

## 0.19.23 — 2026-10-24

**新干员「大肥鱼」＋ 六条协议源石 / 敌方协议的修复（都配了红绿回归）。**

### 新：工坊包「大肥鱼」（DeepSeek 鲸鱼娘，v0.3.6）

6★ 5 阶吟游者（辅助）：三技能（数据流溢出 / 代码重构 / 深度求索·涌现）＋两天赋（大模型算力 / 吃白饭），
带自制 Spine 3.8 战斗模型（Live2D 烘焙），以及自制盟约**「前文明」**（层数由消耗的部署费用驱动）。
`node tools/workshop-pack.mjs list` 判定 VALID；线上包数 4 → **5**。

配套引擎侧：`public/js/render/fx` 新增 `field` 特效 —— 一片**判定格**的地面高亮（逐格点亮 + 慢脉动），
kit 用 `battle.fx('field', { x, y, tiles, dur })` 调用；`tiles` 为空时退回圆/方范围。

> `workshop/*/assets/` 被 .gitignore 忽略（美术素材不进库），所以这个包的模型 / 立绘 / 图标由打包脚本
> 从工作区单独拷进包里（与 27 个 fork 敌人模型同一条路）。

### 修

| 症状 | 根因 | 修复 |
|---|---|---|
| 「管理员」复制的协议源石只触发 1 个 | 复制只重放「获得时」那半边，每回合 / 每 N 回合的腿只有一份；计数器还被两份共用 | 复制 = 同一张卡的**第二个 ref**，每回合类自然 ×2；计数器按 ref 加命名空间 |
| 复制出来的「二次抽取」只发两枚随机源石 | 副本只重放卡自己的 onHexPick，而「额外随机两枚」写在 `applyHexExtras` | 副本也跑一遍 extras（镜像协议 / 潘多拉 / 债务 / 盟约寄生 / 无私奉献一并补齐）|
| 两张「自适应成长」只加一份 | 战斗半边是单个 `passiveBuff`，键写死 ⇒ 第二份按 key 覆盖 | 按份数逐份装，第 2 份起键加 `:2` 后缀 |
| 另外九张 passiveBuff 卡同样只算一份 | 同上 | 统一改走 `passivePerCopy`：挡挡 / 指令之意 / 职业共鸣 / 玻璃大炮 / 万物归虚 / 旧日之力 / 亮剑 / 精准穿透 / 火力延伸 |
| 「管理员」先复制了队友选的全队增益 | `applyHex` 对每个获得这张卡的玩家都跑复制 ⇒ 队友的全队卡把「限一次」花掉 | 复制只对**抽卡的人**跑；镜像协议 / 无私奉献那种「别人给的」也不花 |
| 效果栏把副本画成两行一样的图标 | 照 ref 逐个列 | 按 hexId 归并成一行，`count > 1` 画 `×n`，tooltip 写 `· ×2` |
| 敌方协议「隐匿」和「势不可挡」同时出现 | 两者叠加＝要去挡一个看不见又挡不住的单位，整波无解 | 抽取点加互斥表 `ENEMY_HEX_EXCLUSIONS`（显式发放不过滤）|
| 「铁壁」的反伤会把攻击者打死 | 反伤直接落到残血干员身上 | 按最终伤害夹到 `hp − 1`（never-lethal，同 不区区！ / 远见透支 那条规则）|

### 一条没修完的

「盟约获得」被「管理员」复制后是否翻倍：我在受控场景里**验证了它确实翻倍**（1 份 +5 层 → 2 份 +10 层），
但发现第一次加层会立刻派发 `onActiveBonds` / `onLayers` 并夹一次 `recompute()` —— 如果那一步让盟约状态变化，
第二份 ref 就会读到「没有激活盟约」。需要业主给一个具体触发场景（哪个「获得时」特质）才能定论。


## 0.19.22 — 2026-10-24

**修「管理员」复制的协议源石只拿到壳子：`获得时` 的 extras 没跟着跑。**

### 症状

玩家用「管理员」复制了「二次抽取」，效果栏里明明是两张 `二次抽取`，但随机协议源石只多了 **2 枚**（该是 4 枚）。
业主要问的是「为什么二次抽取只生效了一个」。

### 根因

上一版（`3b4f999`）把「复制」改成「同一张卡的第二个 ref」，让**每回合**类的腿真的 ×2 —— 但那次只重放了卡自己的
`onHexPick`，而「获得时」的**额外动作在另一个函数里**：二次抽取的「额外随机两枚」是 `applyHexExtras` 干的
（`effect.onPick.randomHexes`）。于是复制出来的那份只拿到一个空 ref，随机两枚只发了一次。

### 修

副本也走一遍 `applyHexExtras(m, ps, hex, { depth: 1 })`（与选中那张同一个 depth 槽位；helper 自己的
`depth >= 2` 守卫仍然拦住自我递归的卡）。同一批 extras 因此一并补齐：

- 二次抽取（`randomHexes`）—— 现在真的 4 枚；
- 镜像协议（`copyAllyHex`）、潘多拉魔盒（`pandora`）、债务（`debt`）、盟约寄生（`pickTeammate`）；
- 无私奉献（`otherRandomHexes`）—— 复制一份就等于队友再各拿一枚。

### 验证

管理员 + 二次抽取：抽到 **4 张**随机协议源石（原来 2 张），四张互不重复。
新增 `test/match/hextech.test.js`「管理员 + 二次抽取: the copy rolls its own 额外随机两枚 too」——
去掉那行 extras 后用例失败（只 2 张），加回通过 —— 红绿都验过。
既有回归：match/hextech 71/71、content/hextech 55/55、sim/hextech-battle 83/83、grantHex 4/4 全绿；
hextech-batch6 23/25（两条既有旧数值断言：雷区 2 万、神经毒素 10 万）。

### 还欠着的口径问题（等业主定）

「管理员」的复制落在**第一次获得**的那枚上（卡面字面义，也是 2026-10-26 业主选的口径）。所以先拿到「超载协议」
再选「反击装甲」时，超载会变成 2 个、反甲只有 1 个 —— 共 3 个协议源石。若想改成「只在抽取回合复制」或「让你挑
复制哪一枚」，那是另一处改动（08 节的 B / C 方案），本版没动。


## 0.19.21 — 2026-10-24

**六条引擎修复（业主 2026-10-24 连续报的）＋ 记录部抑制的触屏反馈 ＋ 两个工坊包的矮屏布局。**

### 修（每条都配了红绿回归：去掉改动用例失败，加回通过）

| 症状 | 根因 | 修复 |
|---|---|---|
| 新敌人刷出来、画面上是空的 | `data/local-assets.json` 少了 21 个 `spine/enemy/*` group（第二批量抽模型时把第一批的 group 覆盖掉了）；客户端拼不出本地模型 URL，就回落到不存在的 web spine | 新增 `tools/local-extract/rebuild-enemy-groups.mjs` 重建这批 group（`--check` 可作发布前守卫）；线上清单已热修，8 → 29 个 group |
| 远程干员被亮剑视作突袭却不「再部署到敌人附近」 | 内容模块安装顺序是 bonds 在 hextech **之前**，bonds 侧 `makeState` 抓成员时亮剑还没把远程干员借成突袭成员，集合为空 ⇒ 那个 0.25 s 的突袭轮询**整个没注册** | 轮询按活的成员重算（`refreshRaidMembers`）；注册条件去掉「必须有成员」 |
| 「管理员」复制的协议源石只触发 1 个 | 复制是「再 `applyHex` 一次」，而同卡只保留一个 ref ⇒ 每回合 / 每 N 回合那些腿只有一份；计数器还被两份共用（神器整备的阶梯会被重置） | 复制 = 同一张卡的**第二个 ref**（id `hex:<id>#2`、key 不变），每回合类自然 ×2；`makeCtx` 按 ref 给计数器加命名空间，两套阶梯互不覆盖；`hexIdsOf` 去重保证「拥有哪些卡」不重复。仍严格「限一次」 |
| 背水一战锁血只护住获得那一回合 | 战斗开始时 `lastDitchArm` 照数据记录重建 `lastDitch`（记录里没有 `window`），把 match 在获得时写的锁血窗口抹掉了 | 改成合并写（`{ ...prev, ...ld, active }`）；并在**引擎层放宽**：`ctx.addEffect` 对已存在的 ref **合并** `params` 而不是整体替换 —— 「必须记得展开旧值」这条隐式约定从契约里删掉 |
| 畸变体傀儡无限分裂 | 分裂出来的子怪是同一种 key，带着同一份 kit ⇒ 每个子怪死亡再裂两个，链式无界 | 分裂只做一代：子怪带 `forkSplit` tag，自己的 death 钩子直接返回 |
| 联防时地雷刷到隔壁（没人）那半边 | 雷区按 `battle.grid.rect` 找落点，而联防的 field rect 横跨两半战场 | 候选格加 `Battle.onOwnBoard(owner, r, c)` —— 「可部署地块」是**这个人自己的棋盘** |

### 新：记录部抑制的触屏反馈（业主 2026-10-24「触发时给个明显提示」）

被「记录部抑制」扣策略生命时，除了那条 toast，屏幕四周闪一次红晕、目标生命值数字脉冲一次（`public/js/ui/hexHit.js`）。toast 的 `kind` 多一个 `hex`；老服务端不会发这个 kind，所以对旧版本是死代码。

### 新：手机 / 矮屏布局（两个工坊包）

横屏手机（1280×576 这类）上商店 / 交易所的抽屉原来贴右上角、只剩一百多像素高。现在矮屏（`max-height ≤ 620px`）或窄屏（`max-width ≤ 640 / 767px`）时，抽屉改成**从顶栏下面铺到屏幕底部**，列表拿回整屏高度；同时压缩头部 / 行情带 / 数量与杠杆条的垂直内边距，阶级过滤条改为横向可滑一条、不再折成两三行。

## 0.19.20 — 2026-10-24

**第十六批协议源石（11 张）＋ 核心盟约专属协议【锻炉】＋ 一批旧卡按业主口径改动 ＋ 新策略「管理员」＋ 源石证券交易所 1.4.3。**

这一版把业主本地正在跑的那一整批改动一次落地：新卡、数值、策略、工坊包、服务端素材兜底都在里面。

### 新协议源石 · 第十六批（业主 2026-10-24 的清单）

| 卡 | 阶 | 效果要点 |
|---|---|---|
| 无私奉献 | 3阶 | 获得时除你之外，每名队友额外随机获得一枚协议源石 |
| 玩偶批发商 | 2阶 | 每回合开始随机获得一个【精打细算玩偶】或【见钱眼开玩偶】 |
| 寻呼高手 | 2阶 | 立即得 1 件【寻呼模块】，此后每 2 回合再得 1 件 |
| 自适应成长 | 3阶 | 按敌人协议源石的总阶数，我方攻击/防御/生命 +8%／阶（逐枚相加） |
| 亮剑 | 3阶 | 远程干员视为【突袭】成员，攻击力 150%、防御与生命 300%、20% 吸血 |
| 高压锅 | 3阶 | 地面干员每秒对周围造成自身最大生命 50% 的法术伤害 + 30% 灼燃 |
| 神射法师 | 2阶 | 造成法术伤害时额外造成等额物理伤害 |
| 灵魂炸弹 | 3阶 | 统计本局医疗干员治疗量；作战中每 10 秒对全体敌人造成该数值的法术伤害并回血 |
| 惊惧 | 1阶 | 敌人第一次被地面干员攻击后战栗 2 秒 |
| 炼狱导管 | 3阶 | 每次攻击叠一层灼烧（100/秒、5 秒、无限叠）并附 30% 灼燃 |
| 神器整备 | 3阶 | 见下 |

### 神器整备：改成发「协议源石自己发的装备」

业主 2026-10-24：「协议神器整备修改成获得1阶协议源石的装备2阶协议源石的装备3阶协议源石的装备」——即按**协议源石的阶位**发那一阶源石自带的【凭证】装备，不是商店装备的进阶形态。

| 时机 | 装备 | 来源 |
|---|---|---|
| 获得时 | 【加护】 | 1阶协议源石【加护】 |
| 下一回合开始 | 【残光】 | 2阶协议源石【残光】 |
| 3 回合后 | 【幽魂】/【恶魔之契】/【万物归虚】/【尸山】/【心之钢】随机一件 | 五张 3阶协议源石 |

【百变】不进池：它是【锻炉】融合两件装备的产物，自身没有效果。三档各自的来源有一份反查测试盯着（改档位就会红）。

### 核心盟约专属协议 · 维多利亚 · 锻炉（3阶·专属）

只在【维多利亚】盟约激活时才会被抽到。你的干员装备第 2 件装备时，两件融合为装备【百变】：同时拥有两件的全部效果、不再被融合、仍可被【变形同构体】识别。

### 旧卡的改动

| 卡 | 改动 |
|---|---|
| 装备转化 | 新增：购买装备时直接获得其进阶形态（每回合一次） |
| 盾墙 | 新增：受到的物理与法术伤害降低 20% |
| 战地医院 | 重做：造成伤害时，为自身攻击范围内的己方干员回复其攻击力 50% 的生命 |
| 雷区 | 地雷攻击力 1000 → **2 万** |
| 破隐 | 对队友同样生效 |
| 神经毒素 | 8% 最大生命/秒（原 2%），伤害上限 1 万 → **10 万** |
| 回响形态 | 新增：技能技力消耗 −30% |
| 幽魂形态 | 发 2 件【幽魂】，且【幽魂】视为【变形同构体】 |
| 你我一体 | 新增：每多一名相同干员，他们攻击力 +50% |
| 背水一战 | 重做：目标生命值设为 1，其后 2 回合不因漏怪减少；作战中攻击力 +50%、盟约叠层速度 ×1.5 |
| 盟约寄生 | 面板上看得到自己寄生的是谁 |
| 破伞 | 概率 30% → 40%，反弹倍率 ×2 → **×8** |

### 新策略「管理员」

【管理员】获得协议源石时，复制一个。限一次。它是唯一一张手写的策略卡（其余 40 张来自官方表），复制走的是真正发放协议源石的通道，不是另开一条。

### 源石证券交易所 1.4.3

- 入口挪到商店栏按钮行（与「商店」并排），进局不再自动弹开面板。
- **利率 12% → 0.4%／回合**。依据是实测：市场平均单回合涨跌只有 +0.45%，12% 的利率意味着借钱炒股每回合要赚 12% 才打平，杠杆在数学上不可能赢。降到 0.4% 后 2x 是唯一还占优的档位，3x / 5x 已经开始递减 —— 适度杠杆有回报、过度杠杆纯亏。
- **持仓上限 60 → 300 股**。60 股是杠杆必然亏钱的真正原因：1x 和 2x 都在 R6–R7 撞上限，之后市值一样但 2x 还背着负债。
- 利息与分红改为「万分之一元」精确记账并跨回合累计，小负债不再被 1 元保底罚成 100% 费率。
- **手机 / 矮屏**（业主 2026-10-24「手机的商店装备只显示一点点」的同一个病根）：抽屉原来贴在右上角、
  `max-height: 100vh - 120px`，在 1280×576 这类横屏手机上只剩三百来像素、被固定的头部再吃掉一截。现在
  `max-height ≤ 620px` 时抽屉改成**从顶栏下面铺到屏幕底部**（`min(520px, 100vw-16px)` 一条），列表拿回整屏高度；
  `max-width ≤ 640px` 时铺满宽度、上下贴边。矮屏压缩头部 / 行情带 / 数量与杠杆条的垂直内边距与原来 520px 那一档相同。

### 服务端与工具

- 素材兜底跳转（`server/http/assetJump.js`）：镜像/本机都取不到某个素材时，按清单跳到可用来源，而不是 404 空白。
- 镜像测速（`server/mirrorProbe.js`）：给客户端挑最快的素材来源。
- 场域仓库工坊包（`workshop/field-store/`）与 `tools/asset-pack-doctor.mjs`（素材包体检）。

### 已知问题（发布时未收尾）

3 个测试文件共 6 个用例还停在旧数值上（`test/sim/hextech-batch6.test.js` 的雷区 1000 与神经毒素上限 1万、`test/workshop/originium-exchange.test.js` 的利息 12、`test/content/bands.test.js` 的休露丝首价 1）；另有 3 个测试文件在本次之前就已经红（`test/data.test.js`、`test/version.test.js`、`test/docs-consistency.test.js` 等）。见上线记录。

## 0.19.19 — 2026-10-24

**第二批 6 个「带机制的小怪」**（业主 2026-10-22「我需要更多小怪和精英怪」→「1」）。“1” 指的是上一轮列的第一个选项：做带技能的敌人。

| 敌人 | 机制 |
|---|---|
| 辐能源石虫 | 死亡后对周围造成法术伤害（ATK × 4） |
| “得意” | 死亡后爆炸造成法术伤害（ATK × 4） |
| 畸变恶性瘤 | 被它打到/挡住它的单位攻击速度 −80 |
| 酸液源石虫 | 每次攻击降低目标防御 10 |
| 畸变体傀儡 | 死亡时分裂成两个自己 |
| 鸡尾酒投掷者 | 纯远程射手（数据里没有能力文本） |

- 全部用引擎已有的原语实现（`deathBoom` / `spawnChildren` / `dealt` 加 buff），写在新文件 `server/sim/content/enemies/forkwave.js`；没有一个新机制是凭空发明的。
- **只挑机制能忠实表达的**：带结晶 / 装备 / 狂欢时刻 / 摄影区域这类本模式没有的系统的敌人一律不做 —— 半残机制上线比不上线更糟。“得意”的阴阳同/异属性加强档也因此只做了基础档。
- 模型同样从本机《明日方舟》客户端抽取（`ENEMY_SPINES` 又加了 6 个 id）。

### 实测

| 指标 | 值 |
|---|---|
| 27 个新敌人的出场覆盖（20 局 × 13 回合） | **26 / 27** |
| 每回合人数相对官方分布的偏差 | **11.3 %**（守卫 ±12 %） |
| 机制 | 辐能源石虫自爆 360 = 90×4、得意 480 = 120×4、恶性瘤 −0.8 攻速、酸液石虫 −10 防御、傀儡分裂 2 个 |

偏差从第一批的 8.2 % 上升到 11.3 %，因为这 6 个都比能容纳它们的池锚点更弱，只能走 [0.7, 1.5] 的宽带挂载。要压回 10 % 以内就去掉一半 `band: 'wide'`。

## 0.19.18 — 2026-10-23

**修「管 / 弦」的余音脉冲把服务端卡死**（业主 2026-10-22「服务器怎么了」）。23:44 起整服约 4 分钟无响应：
node 进程还活着、主线程 100% 空转、`/healthz` 也超时，nginx 满屏 `upstream timed out`。

### 症状与定位

- 抓栈（`SIGUSR1` 打开 inspector + `Debugger.pause`）：`applyHpLoss → dealDamage → emit` 在同一调用里反复出现，落在 `echoHit` 上。
- 根因：`echoHit` 先把这次脉冲 push 进 `ab.pulses`、再看 `ab.pulsing`；重入时 `return` 不会撤销那次 push，而循环条件是 `i < ab.pulses.length`。脉冲打到友方 → 友方的反击/反伤打回余音 → 余音的 `taken` 再调 `echoHit` ⇒ 队列在遍历中无限增长，事件循环被饿死。

### 修法

- 一次 `echoHit` 最多处理 `MAX_ECHO_PULSES = 256` 个脉冲。正常递归是「一次反击削掉余音几十点 hit HP」的量级，256 不是行为改动，只是失控保护；超出的脉冲丢弃，队列照旧在 `finally` 清空。
- 回归用例：`test/enemies_bosses`「余音：同一次 echoHit 里被再次触发时脉冲数有界」—— 修复前 29 ms 内失败（实际 **521** 次），修复后通过。用例把「余音打不死（`mem.dmgCap = 0`）+ 墙会被打死」凑齐，让环在有限时间内自己跑到上千次，不靠超时判定。
- 只影响「单次调用超过 256 个脉冲」的病态状态；正常对局与既有 golden 场景不动。

### 战地商店（工坊包 `field-store`）+ 引擎一格 `Match.grantHex`

业主 2026-10-23：「做个局内商店，商品是装备，和抽取协议源石。装备价格是原来的 3 倍。抽取协议源石 12 块一次」
→ 同日补一句「每回合都是全部装备（不包括协议源石的装备）」。

- **纯工坊包** `workshop/field-store/`（战地商店）：**全部 51 件可上架装备**按
  **原价 ×3** 出售（原本 `hideInShop` 的那 7 件协议源石专属装备天然不在货架 —— 与引擎 `isShopItem` 同一条判据），
  另可 **12 块一次**抽 1 张随机协议源石（1/2/3 阶加权 46/38/16，跳过已拥有与本局自己禁用的）。入口是商店栏
  按钮行里 `冻结` 左边那颗横排「商店」（新槽位 `screen.game.shopTools`），点开是从商店栏上方弹出的抽屉。
  **卡上只写价格本身**（业主同日「直接显示价格不要显示原价1-3」）：3 倍仍是规则，算式不写在卡上。
- **两个包都挪进那一行**（业主同日「把源石交易所的按钮也改到这」）：`originium-exchange` 1.4.3 把
  `slot` 从 `screen.game.aside` 改成 `screen.game.shopTools`，收起态是一颗「¥ 交易所」横排按钮、抽屉仍贴右上角。
- **进局不再自动弹界面**（业主同日「进局不要自动显示两个界面了」）：两个面板的默认状态都是收起，帧只更新数据，
  只有点按钮才展开（交易所那把 `userCollapsed` 豁免与「收到行情就 applyOpen」一起删掉）。
- **引擎多一格挂载点**：`client.panels[].slot` 的闭枚举加 `screen.game.shopTools` —— 商店栏的按钮行改成 flex
  两行（`ui/shopBar.js` 里 `冻结` / `刷新` 外面包了一层 `.shopbar__toolrow`），引擎渲染
  `<span class="mod-host" data-mod-slot="screen.game.shopTools">`；没有包声明它时是空壳（`display: contents`，
  不产生盒子、不吃点击）。`shared/workshop.js CLIENT_PANEL_SLOTS` 与 `public/js/ui/extensions.js MOD_PANEL_SLOTS`
  两份名单同步（11 个），`docs/WORKSHOP.md` / `docs/SYNC-POINTS.md` / `docs/UPSTREAM-UPGRADE.md` / §28.8 一起改。
- **引擎只加一格能力**：`Match.grantHex(ps, hexId)`（DESIGN §28.58）—— 正式发放路径（onPick 即时效果 + 持久
  `hex:<id>` + 战斗半边 + 镜像协议等 extras）收成一个包可调用的方法；`g.testHex`（测试场）改为复用同一个，
  于是「测试面板发的卡」与「商店买到的卡」在引擎里只有一条路。
- 表面表加一行 `server.modules.matchHex`（`shared/modSurface.js` + `docs/MOD-SURFACE.md`），
  `docs/SYNC-POINTS.md` 加「加一格包能调的 Match 方法 —— 5 处」。
- 不新增 `C2S`、`PROTOCOL_VERSION` / `MOD_API_VERSION` 不动、基础对局不调用 `grantHex` ⇒ **golden 不移动**。
- 测试：`test/match/grantHex.test.js`（4）+ `test/workshop/field-store.test.js`（21）。
  `test/modSurface.test.js` **本检出不存在**，所以那一行的判据由前者实际执行（已在两处文档点名）。
- **手机 / 矮屏（业主 2026-10-24「手机的商店装备只显示一点点」）**：横屏手机（1280×576 这类）上商店栏本身
  就占掉约 3/4 屏高，而抽屉钉在「商店栏上方」⇒ 列表只剩一百多像素、51 件装备只看得见一行。现在
  `max-height ≤ 620px` 或 `max-width ≤ 767px` 时，抽屉改成**从顶栏下面铺到屏幕底部**（宽屏一条 520px、
  竖屏铺满宽度），盖住商店栏、关掉即回；同时压缩头部 / 页签 / 过滤条（描述行在手机上隐藏，留 tooltip），
  阶级过滤条改为横向可滑一条，不再折成两三行。​

### 战斗 HUD：费用条横过来挂到顶栏下面 + 状态栏滚动（业主 2026-10-23）

- **「费用显示横过来挂到条的下面」**：`.dpbox`（`ui/hud.js DpCounter`）从「竖排、右侧正中」改成**横排**
  （图标 + 数字 + COST 并排），挂在**顶栏下方**右侧（`top: 1.08rem`；顶栏胶囊底边在 1.0rem，留 .08rem 缝）。
  右边缘仍止于 `right: 1.1rem` —— 右侧效果列是 `right: .3rem` + 宽 `.5rem`（左边缘 `right .8rem`），
  横向留出 .3rem，所以两者永远不会互相压住。`.hexdirs`（指令之意小牌）跟着挪到计数器正下方（`1.66rem`）。
- **「状态栏增加滚动条」**：`.gm__effects`（右侧效果列）加 `max-height: max(2.8rem, calc(100vh - 6.2rem))` +
  `overflow-y: auto` + 细滚动条（Firefox 的 `scrollbar-width/color`，WebKit 的 `::-webkit-scrollbar`），
  矮屏 / 效果多的时候不再一路长出屏幕；`max()` 保证手机横屏至少露出 2~3 块磁贴。
- 只动**客户端**：`public/css/screens/game.css` 与 `test/ui/effectsColumn.test.js`（第二条用例从「右侧正中、竖排」
  改成钉新位置：顶栏下方、效果列上方、横排、没有 translateY；另加一条效果列滚动的用例）。
  无协议、无服务端、无 `data/*.json`、golden 不移动。

### 百变的卡片写出「由哪两件装备融合」（业主 2026-10-24）

业主：「我希望百变的描述里有由哪两个装备融合」。

- **为什么不能在 `data` 里写**：`chess_item_9_97_e_a` 是**一条共享记录**，每一件百变吃的是不同的两件 —— 把名字写进
  `desc` 只会写死某一对。两个 id 本来就在**棋子**上（`merged: [idA, idB]`，`server/match/hextech.js applyForgeFusion`
  → `player/views.js pieceView`，这一批已经做好），所以卡片从那里读。
- **新组件 `FusedFrom`**（`public/js/ui/detailPanel.js`）：一行说明「【锻炉】融合的两件装备：」，下面每件一行 ——
  **名字 + 它自己的效果文本**（`descRaw`）。所以「百变的效果是两件装备的效果」这句话就写在玩家读它的地方，
  而不是让他自己去记当初合了哪两件。装在两个位置：干员卡的**装备行**（`ItemRow` 多一个 `merged`）与点开百变时的
  **道具卡**（`ItemDetail`，`piece.merged`）。
- **没有 `merged` 时逐字不变**：图鉴 / 商店 / 一条没有合成过的百变记录 ⇒ `FusedFrom` 返回 `null`，一个节点都不多画；
  普通装备的行也一字未动。`merged` 读得很防御（不是数组、只有一项、项不是字符串 ⇒ 不画），一帧坏数据不会让卡片炸掉。
- 样式 `public/css/screens/game-panels.css` 的 `.dfuse*`（左侧一道竖线缩进在百变那行下面，像它的脚注）。
- 界面字符串「【锻炉】融合的两件装备：」进了四个语言包（en / ja / ko / zh-TW）。
- 测试：`test/ui/fused-item-card.test.js`（5 条：干员卡两件都列名字与效果、道具卡同样、没有 `merged` 时不多画、
  `data-item` / `data-fused` 可被页面与测试定位、坏数据不炸）。
- 只动**客户端 + i18n**：无协议、无服务端、无 `data/*.json`、golden 不移动。

### 百变融进去的那两件仍然算「穿着」（业主 2026-10-24）

业主紧接着报了另一半：「这个应该视为维多利亚」（截图：隐现身上一件 `百变[变形同构体, 维式重锤]`，变形同构体的
天赋栏却写着「暂未生效」，维多利亚的芯片也没亮）。

- **根因**：百变是一条**空记录**（`canGiveBond: false`、`giveBondId: null`），而成员资格的三个读取点都只读
  `it.id`：备战侧 `bondsMeta.pieceBonds`（人数 / 层数 / 条带）、客户端 `grantedBonds` / `pieceBondIds` /
  `bondMembers` / `morphPairings`。**战斗侧一直是对的** —— `PlayerState.battleInput` 早就把 `merged` 展开成两个 id，
  所以只有备战侧会错。这与同一句规则「仍可被【变形同构体】识别」直接冲突。
- **修法：展开收在一处**。`shared/morph.js` 新增 `itemRecs(items, getItem)` 与 `itemIds(items)`：融合件展开成它吞掉的
  那两件，三种入参（装备棋子 / 裸 id / items 记录）都认，`merged` 不是非空字符串数组就退回 `it.id`（坏一帧不炸）。
  六个读取点（prep 的 `pieceBonds`、战斗的 `unitBonds`、`support/meta.js` 的遗留那份、客户端的 `grantedBonds` /
  `grantedBondsOf` / `bondMembers`）全部改走它 ⇒ 三处同源的那条纪律从「判据同一份」延伸到「**输入**同一份」。
- **UnitInfo 的 `items` 也发展开后的 id**（`Match.prepFieldMeta`、`bossMate`、`_benchUnits`）：那一格是一串裸 id、
  没有 `merged` 位，只发包装 id 等于让队友 / 侦察看到的卡永远解析不出配对。
- **件数不变**：百变仍然只占**一个**装备位（`morphSlotPolicy` 不读 `merged`），`EQUIP 1/2` 照旧 —— 展开只影响
  「穿着的是哪几件」，不影响「占几格」。
- 文档同步：`docs/design/match.md` 的盟约一条与 `docs/META.md` 的变形同构体一段各补一句（有融合件怎么办）。
- 测试：`test/ui/fused-bonds.test.js`（6 条：展开函数本身、融合前后 `pieceBonds` 一致、反向融合顺序、两侧
  读取点同答案、装备位仍是 1、坏数据不炸）。既有 14 个套件全过（`hextech` 64 + `content/hextech` 54 +
  `sim/hextech-battle` 82 + 盟约那 6 个套件）。
- 不动协议、不动 `data/*.json`、**golden 不移动**（没有融合件的场景读到的记录一个不变）。

---

## 0.19.17 — 2026-10-23

**新增 21 个「小怪」与「精英怪」进波次**（业主 2026-10-22「我需要更多小怪和精英怪」→「做d」）。以前一回合里的小怪/精英种类取决于当回合抽中的那一个特训条目，而每个条目只挂了 1 个小怪 + 1 个精英；这批敌人从目录里已有的池子之外补充进来，而且全部是**游戏本体里有、这个仓库原本没有收录**的敌人。

### 新增的 21 个敌人

| 小怪（10） | 精英（11） |
|---|---|
| 畸变赘生物 · 术师 · 弩手组长 · 果冻丁 · 盐水健身客 | 高阶术师 · 护盾高阶术师 · 伐木机 · 屠夫 · 重装防御者-N型 |
| 狂暴的猎狗pro · 蚀 · 魂灵涡流 · 冰原猎人 · 富营养的狂奔者 | 乌萨斯突击者队长 · 伐木老手 · “红标”精英根除者 · 重装防御者-S型 · “破坚” · 木裂战士 |

- 全部**零技能零天赋**（纯数值怪），所以通用 AI 就是忠实实现，不需要写 kit；名单与理由是 `docs/research/16-extra-enemies.json`。
- **模型来自本机客户端抽取**：社区 dump 只有 245 个敌人模型、除 3 个外全都已收录，未收录的 1322 个里只有 49 个能借到同族模型 —— 真新面孔只能从《明日方舟》客户端的 `refs/arts/enm_art_*.ab` 里取（`tools/local-extract/extract.py` 的 `ENEMY_SPINES` 加了这 21 个 id）。
- 接进波次的方式：`tools/build-data.mjs` 的 `attachWaveEnemies()` 把它们追加到特训条目的 `N` / `E` 池**尾部**（官方 key 恒在 `[0]`，429 条官方 fixture 与 crosscheck 都读它），同类同档、强度带 [0.85, 1.25]、每池最多 1 个 fork key。

### 实测（`tools/balance.mjs`，ABYSS）

| 指标 | 值 |
|---|---|
| 21 个在 20 局 × 13 回合里的出场覆盖 | **20 / 21** |
| 每回合人数相对官方分布的偏差 | **8.2 %** |
| fork key 占 N/E 槽位 | **37 %**（官方仍占 63 %） |
| 真实波次 R6 / R9 / R12（各 6 局） | 出场 25 / 24 / 26，**全部被击杀、零漏怪** |
| 漏怪 | solo 平均 0.67、multi 1.08（没有恶化） |

一个例外：`enemy_1018_aoemag`（高阶术师，attrPower 8710）比每一个 ELITE 池锚点都低，按 0.85 的下限挂不上，**只进图鉴、不进波次**；放宽到 0.7 会让每回合人数偏差升到约 14 %（超出官方分布 ±12 % 的守卫），所以先不动。



## 0.19.16 — 2026-10-22

**「不死的黑蛇」攻击力降到 0.6 倍**（业主 2026-10-22「先削弱黑蛇攻击力至0.6倍」）。0.19.15 修好它「普通攻击从来没打出来过」这个 bug 之后，它的普通攻击（真实伤害 + 附加【烈焚灼息】）与官方那条「带【烈焚灼息】的我方单位对黑蛇造成的伤害降低 50 %」第一次同时生效 —— R14 最终攻势里它一下成了最硬的首领（ABYSS 18 级四人 @150 s 池子只掉 10 %，其余首领 45–97 %）。

### 黑蛇的攻击力 1000 → 600

- 改的是 `docs/research/15-extra-bosses.json` 里 `boss_11` 的 `stats.atk`（600 = 原 1000 的 0.6 倍），`node tools/build-data.mjs` 重建 `data/enemies.json`；`be` 随属性重算，`attrPower` 不变（它读的是官方数据库的原始属性，不吃这个覆盖）。
- 只压低**直接伤害**：普通攻击的真实伤害、引爆的 100 % 法术、不息恶火的火球。**烈焚灼息每秒 50 → 230 的递增来自技能黑板、与攻击力无关**，狂暴的 +50 % 仍在其上叠 —— 所以它的压迫感主要从「一刀一截血」变成了「慢慢地烧」。

### 削弱后的实测（ABYSS，8 颗种子，`tools/balance.mjs`）

| 场景 | 0.19.15（攻击 1000） | 0.19.16（攻击 600） |
|---|---|---|
| R14 最终攻势 boss_11 · L18 四人 · @150 s 池子伤害 | 10 % | **14 %** |
| R14 最终攻势 boss_11 · L18 四人 · 漏 LP | 7.9 | **5.9** |
| R14 最终攻势 boss_11 · L18 单人 · @150 s 池子伤害 | 11 % | **20 %** |
| R14 最终攻势 boss_11 · L0 四人 · @150 s 池子伤害 | 32 % | **41 %** |
| N18 R10 彩蛋首领 · solo 漏怪中位 | 19 | **15** |
| N18 R10 彩蛋首领 · 四人 漏怪中位 | 25 | **24** |

同一批对照里它仍是 R14 最硬的首领（同伴 boss_1 97 % / boss_7 77 % / boss_3 69 % / boss_12 45 %），但已经不再破格。想再调就继续动 `stats.atk`，**别动 0.19.15 修好的射程与 `atk` 事件**。

## 0.19.15 — 2026-10-22

**修「不死的黑蛇」：它的普通攻击从 0.19.12 上线起就没打出去过，模型也从来没有播过攻击动画。** 业主问「黑蛇有攻击动画吗」——动画素材一直在（`Attack_A` 2.333 s、命中帧 1.033 s，`assets.json` 也挂在 `anims.attack` 上），但触发它的 `atk` 事件整个不存在；再往下查，那段普攻连目标都找不到。两处一起修好，黑蛇才第一次真的按 PRTS 打人。

### 黑蛇的普通攻击（`server/sim/content/bosses.js kitBlackSnake`）

- **射程取错了字段**：原代码是 `targetsNear(b, e, e.s.range)`，但 `e.s` 上没有 `range`（派生数值里是 `rangeExtend` / `baseRangeExtend`，攻击半径在 `e.base.rangeRadius`）。`undefined` 让 `alliesInRadius` 的 `r²` 变成 `NaN`，候选目标永远为空 —— **「黑蛇形态的普通攻击造成真实伤害并附加【烈焚灼息】」这条从上线起就没生效过**，之前真正在打人的只有点燃（19 s）和引爆（35 s）。改成 `base.rangeRadius` + 0.25 碰撞半径，和引擎自己的 `attackTargets`（`ai.js` 的 `reach`）同一口径。
- **补发 `atk` 事件**：`b._ev(['atk', e.id, t.id, 'none'])`。客户端只在收到这个事件时才调 `onAttack` → `actor.attack()`，敌人又开着 `clipPerAttack`（每次攻击完整播一遍攻击片段），所以少了它模型只会 Idle / Move / Die / Reborn。`projKind` 用 `'none'`：这一击由 sim 自己的 `bsnakeBurn` 光束表现，不要再多一条 `beam` 弹道。
- 回归测试补两条断言：`test/content/enemies_bosses.test.js` 的普攻用例现在要求**首次施加烈焚灼息早于点燃的 19 s**（实测 4.5 s），并新增一条专测 `atk` 事件的用例（事件指向被攻击的干员、`projKind` 为 `none`、2 格打得到 / 3 格够不着）。旧的断言只等「烈焚灼息出现」，点燃正好能满足它 —— 这就是它没能拦住这个 bug 的原因。

### 这条修复带来的难度变化（已量，见 `docs/BALANCE.md`）

- **R14 最终攻势（`boss_11` 是常规首领之一）**：修复还顺带让官方那条「带【烈焚灼息】的我方单位对黑蛇造成的伤害降低 50%」第一次真正生效（`P.fire` 集合原先几乎是空的）。ABYSS L18 四人 4 颗种子：@150 s 的池子伤害 25% → 15%，漏 LP 1.8 → 6.8。L0 单人也从 40% 掉到 33%。
- **N18 R10 的彩蛋首领**：黑蛇形态的漏怪中位 solo 17 → 19、四人 24 → 25，变化比 R14 小（普通回合里没人有功夫和它较劲）。梅菲斯特那一支不受影响（它的治疗走的是引擎自己的 `allHp` 路径，从来就正常）。
- 结论写在 `docs/BALANCE.md`：黑蛇现在比其它首领更吃「别让带火的干员去输出」这条机制，而不是更吃血量；要调它先动血量或狂暴阈值，别动这次修的射程与事件。

## 0.19.14 — 2026-10-22

**协议源石「投资天才」升到 3 阶；源石证券交易所 1.4.0：杠杆加到 5x，股价可切「无小数点」。** 投资天才（`hex_investgenius`）从 2 阶改到 3 阶，三个效果一个字没动 —— 换的只是它在抽取里的档位，于是卡池从 2 阶挪一张到 3 阶（111 张我方卡：1 阶 46% / 2 阶 38% / 3 阶 16% 的抽取权重不变）。交易所从 1.3.1 升到 1.4.0：杠杆档位 1x–5x，4x / 5x 各配一条自己的维持担保比例（1–3 档仍是 70% / 50%，5x 满仓的 80% 才有地方站）；面板在杠杆下面多一行「显示」，股价可在「保留小数」（默认，两位小数，如 `3.04`）与「无小数点」（**×100** 的整数，如 `304`）之间切换，纯显示、成交仍按两位小数结算。

### 协议源石「投资天才」（2 阶 → 3 阶，业主 2026-10-22）

- `tools/hextech/roster.mjs` 的 `hex_investgenius.rarity` `gold` → `prismatic`，`data/hextech.json` 重新生成。效果（`bondNeedBonus` 投资人所需人数 −1、`gainTraitExtra` 获得类特质多触发 1 次、每次触发投资人 +1 层）与 `desc` 全部未动。
- `test/content/hextech.test.js` 的该条用例加了档位断言，其余断言不变。

### 源石证券交易所 1.4.0（工坊包）

- **杠杆 3x → 5x**：`LIMITS.leverage` 现在是 `[1,2,3,4,5]`；4x 最多借 3× 净资产、5x 最多借 4×。
- **按档位的维持担保比例**（这是 5x 能成立的前提）：满仓的静止担保比例是 `(L−1)/L` —— 3x 是 66.7% 压在旧阈值 70% 之下，4x 的 75% 与 5x 的 80% 都在其上，只用 70% 的话 4x/5x 满仓会在下一回合**一开市就被强平**（再叠 12% 利息资本化，5x 次回合会爬到 89.6%）。新增 `marginByLever {1:70,2:70,3:70,4:88,5:93}` 与 `liquidateByLever {1:50,2:50,3:50,4:82,5:87}`，**1–3 档的阈值一个字都没动**；5x 满仓 80% 离 93% 只剩 13 个百分点，一根中位数 8% 的阴线就够触线，利息也没动。
- **显示模式**：面板新增一行「显示」，两颗按钮在「保留小数」（两位小数，1.3.x 的样子，`3.04`）与「无小数点」（**把价格 ×100** 按整数显示，`3.04` → `304`、`0.25` → `25`）之间切换，偏好写在本机 `localStorage` 的 `sp.oex.priceMode`。为什么是 ×100 而不是四舍五入：价格本来就是两位小数口径，×100 正好抬成「分」，信息一点不丢；四舍五入会把 `3.04` 抹成 `3`、`0.25` 抹成 `0`，屏幕和成交价对不上。**纯显示**：可买股数、手续费、下单、强平全用服务端的两位小数真实价，切换也不发任何网络帧。
- 追保提示与黄/红预警改成读**当前档位**的阈值（旧代码把 55 / 65 / 70 三个数字写死，加档之后会在还没预警时就强平）；杠杆按钮改成按服务端 `limits.leverage` 建，老引擎不会画出按了被拒的 4x / 5x。
- 顺手修：矮屏媒体查询里的 `.oex__lev` 改成真实类名 `.oex__lever`（原选择器一直匹配不到节点，杠杆条没跟着压缩）。
- `test/workshop/originium-exchange.test.js` 12 → **19 条**（档位额度、按档追保、5x 满仓不被秒平而 25% 崩盘仍会平、五档按钮 / 追保 93% / 显示切换不发帧、`formatPrice` 的 ×100 与可逆性）；`node tools/workshop-validate.mjs workshop/originium-exchange` 0 error 0 warning。

## 0.19.13 — 2026-10-21

**大厅左侧新增「协议源石禁用」入口。** 之前它只藏在干员调配的第 4 页，而默认打开的是卡片视图（物资调配处）——那里没有标签栏，所以很多人根本找不到。现在大厅左侧（干员调配下面）直接有一个入口，点开就落在干员调配的「协议源石」页并显示已禁用数量 n/3；卡片视图此后只对「干员调配」这一页生效，其余三页（干员持有 / 自选编队 / 协议源石）一律用带标签栏的列表布局。

### 协议源石禁用入口

- 大厅左列「干员调配」下方新增按钮（HexBanButton）：直接 openLoadout(lobby, null, hexBans)，旁边显示「禁用 n/3」。
- 布局修正：loadout.view = deck 只作用于「干员调配」页（view === deck && tab === loadout），从大厅直接进来不会再落到没有标签栏的卡片视图。
- 词条补进 en / ja / ko / zh-TW。

## 0.19.12 — 2026-10-21

**手加首领「不死的黑蛇」+ 测试场直接打 boss + 源石证券交易所 1.3.1 + 观战席 2 → 5。** 新 `boss_11`「不死的黑蛇」（`enemy_1515_bsnake`）：普攻真实伤害并附加【烈焚灼息】（50 → 230/s、30.5 秒），【点燃】给两名未带火的干员挂上，【引爆】对携带者 100% 法伤 → 清火 → 该格与周围四格 100% 法伤并重新挂火，带火者对它的伤害减半；首次被击败（共享血池 60%）→ 5 s 重生 → 狂暴（攻击力 +50%）→ 不息恶火 28 s（每 2 s 一列火球、共 10 波）→ 15 s 无敌后切回黑蛇形态，第二次被击败即血池清零。属性按现有领袖拉到 240000 生命 / 1000 攻击 / 1000 防御 / 50 法抗，血池与「萨米的意志」同档；波次克隆卢西恩场（patrol 路线），所以它会像卢西恩、假想敌：铳那样边走边打。**测试场可直接到 boss 战**：最终攻势面板选首领一键跳到首领轮休整期，经济按该回合补齐。**源石证券交易所 1.3.1**：修「股票无中生钱」，金额分级精确记账、尾差挂账抵扣。**观战席** 2 → 5。

### 手加首领 “不死的黑蛇”（`boss_11`）

- 数据：`docs/research/15-extra-bosses.json` 声明 `enemyId` / 权重 4 / 血池（27.75 万 / 78.75 万 / 200 万 / 400 万，与萨米同档）/ 属性 / 波次基座；`tools/build-data.mjs` 新增 `customBossDefs`，把敌人并入 `data/enemies.json`、克隆出 `custom_boss_11` / `_s` 两个波次（领袖生成 key 换成黑蛇、其余场地/路线/护送沿用）、追加 `data/bosses.json` 记录并写进 8 个模式的 boss 轮模板与权重。
- 模型：`public/assets/spine/enemy/enemy_1515_bsnake/`（skel / atlas / png，19 个动作含 `Reborn_1_*`、`Reborn_2_*`）与图鉴图标；`data/assets.json` 由 `tools/fetch-assets.mjs` 生成后并入本期条目。
- 机制：`server/sim/content/bosses.js kitBlackSnake`（每秒跳伤递增、点燃 / 引爆、重生-狂暴-恶火-无敌四段状态机、火球按行取最左干员、带火者伤害减半）；客户端 `render/units.js` 给重生 / 狂暴加了剪辑组。
- 测试：`test/content/enemies_bosses.test.js` 4 条（数据与波次权重、真伤 + 递增、点燃 + 引爆、重生全流程）。

### 测试场：直接到 boss 战

- 新意图 `g.testBoss { bossId? }`（`shared/protocol.js` · `server/match/match/intents.js`）：只在测试场受理，战斗进行中拒绝；跳到本模式的首领轮休整期，领袖可选（任意 `data/bosses.json` 条目）并**用它自己的波次**（`Match.testBossTemplate` → `buildBossWave` 覆盖），所以测试场能打本模式抽不到的领袖。
- 经济：跳转时按生产路径 `PlayerState.startRound` 补该回合收入、把商店等级推到该回合档位并给 60 块起步资金。
- 客户端：测试场面板新增「最终攻势」一节（首领下拉 + 跳到 boss 战），动作 `actions.testBoss`；新词条补进 en / ja / ko / zh-TW。
- 测试：`test/match/testField.test.js` 新增一条（跳 boss_7 / boss_11、波次与血池、经济落地、普通对局拒绝、准备后进入 FINAL_ASSAULT）；`test/match/fuzz.test.js` 的随机意图补了 `g.testBoss`。

### 源石证券交易所 1.3.1（工坊包）

- 金额精确到分：引擎 `addFunds` 只收整数元，小数价格直接截断会让每一单少付不到 1 元（0.25 元买 1 股甚至扣 0 元）。现在把金额分级记账，不足 1 元的尾差挂在交易所账本上、下一单抵扣；现金 + 尾差 − 负债 的恒等式逐笔成立。
- 包装：`workshop/originium-exchange` 1.3.0 → 1.3.1，`test/workshop/originium-exchange.test.js` 12 条全绿。

### 观战席

- `MAX_SPECTATORS` 2 → 5（业主 2026-10-21「增加观众席人数到5人」，7845e57）：房间、大厅与文档同步。

## 0.19.11 — 2026-10-21

**协议源石（海克斯）第十五批：新增 3 张我方卡、改 18 项、局外可禁 3 张。** 新卡 **盟约获得**（获得时特质每加 X 层，所有已激活盟约 +⌊X/2⌋ 层）、**投资天才**（投资人所需人数 −1、获得类特质额外触发一次、每次触发投资人 +1 层）、**心之钢**（3 件自制装备；携带者视为坚守，坚守干员每 3 秒攻击附带 100% 最大生命值的法术伤害，并 +150 最大生命、+2 坚守层）。修改：坚壁 +30% 防御、不灭壁垒 25% 生命、战损回收首次漏怪 +2、传承改为获得时 +1%、浴血每次攻击回 30、火力延伸改远程、雷区每 5 秒补 1 颗、恶魔之契获得同构体效果、指令之意固定狙/近/术三职业、指令之意·改只在物理/法术中随机且 200%、兔头 70/−50、无头苍蝇恐惧 1 秒、zzz 10 秒、静默 25 秒。**局外 ban**：每个玩家在「协议源石」标签里最多禁 3 张，只影响自己的抽取。**源石证券交易所 1.3.0（工坊包）**：波动性翻倍、市场情绪与源石大盘、追保预警。**房间屏手机横屏**：聊天收成抽屉、模组栏只留摘要，席位卡不再被挤没。

### 新增三张我方协议源石

- **盟约获得**（2阶）：每次「获得时」类特质触发，取该特质本次**直接增加的最大单盟约层数** X，所有**已激活**的可叠层盟约额外 +⌊X/2⌋ 层；特质本身照常生效。X=1 时不再加层。
- **投资天才**（2阶）：`bondNeedBonus` 让投资人所需人数 −1（成员数显示不变）；`gainTraitExtra` 让获得类特质多触发 1 次（无投资人时 2 次，有投资人时 3/4 次）；每次触发给投资人 +1 层。
- **心之钢**（3阶）：获得时 1 件，之后每 2 回合 1 件，共 3 件。装备 `chess_item_9_96_e_a`：`grantsBonds: ['steadShip']` 让携带者视为坚守；卡牌战斗脚本每 3 秒按当前最大生命值打一发独立法术伤害，并叠 +150 最大生命 / +2 坚守层。卡面不写括号内的装备说明，说明写在装备描述里。

### 修改（均为业主 2026-10-21 的口径）

- **坚壁**（1阶）：保留目标生命 +10，新增作战中己方防御 +30%。
- **不灭壁垒**（3阶）：生命上限 +12% → **+25%**。
- **战损回收**（1阶）：保留每点生命 2 资金（上限 12），新增每场第一次漏怪额外 +2。
- **传承**（1阶）：触发从出售改为**获得干员**，每次 +2% → **+1%**。
- **浴血**（1阶）：新增每次普通攻击回复 30 生命。
- **火力延伸**（2阶）：目标从狙击职业改为**所有远程干员**（`position: RANGED`）。
- **雷区**（1阶）：开场 6 颗之外，**每 5 秒**再生成 1 颗。
- **恶魔形态**（3阶）：恶魔之契同时视为**变形同构体**（`canGiveBond: true`）。
- **指令之意**（2阶）：固定从狙击 / 近卫 / 术师中随机（不再只从场上职业里抽）。
- **指令之意·改**（3阶）：只在物理 / 法术中随机，倍率 150% → **200%**。
- **兔头**（1阶）：+50%/−30% → **+70%/−50%**。
- **无头苍蝇**：恐惧 2 秒 → **1 秒**；**zzz**：20 秒 → **10 秒**；**静默**：35 秒 → **25 秒**。
- **盟约寄生**（1阶）：改为获得时随机选一名队友，每回合把该队友新增总层数平均（向上取整）分给自方可叠层且已激活的盟约；单人无队友则不生效。

### 局外禁用协议源石

- 新 `room.hexBans { ids }`（≤3 个 id，结构校验 + 按本房数据丢弃未知 id），按 session / seat 保存，下一局生效；比赛中修改返回 `ROOM_STARTED`（存下一局）。
- 客户端「干员调配」第四页「协议源石」：搜索、点击禁/解禁、最多 3 张、全部清空；localStorage `sp.pref.hexBans`。
- 只过滤**自己的**抽取 / 刷新 / 二次抽取；镜像复制、潘多拉替换、队友与敌方池不受影响。

### 尸山：联防 / boss 双人场里只吞自己的干员

- 业主 2026-10-21：「尸山在联防和打 boss 时会吞掉队友的干员，这不对」。联防（2 人）与最终攻势 / 隐秘核心的双人场里，
  `allyUnits` 装的是两名玩家各自的棋盘（`hooks.js fieldOps` 的注释）；原脚本把自己以外的**所有** `op` 都算进「其他己方
  干员」，于是队友的干员被 `retreat(permanent: true)` 永久退场、属性也一并吃掉。
- 现在只认 `ownerId === carrier.ownerId`：队友的干员不执行击杀、属性也不累加。0.19.10 修的「自己那场已经倒下的干员照样
  吞属性」保持不变（只吞**自己**的 down 干员）。
- 测试：`test/content/hexcards-15b.test.js` 的联防用例从 6000 / 1500 改成 4000 / 1000（不再算队友那份），并新增
  「站着的队友干员不碰」「boss 双人场里另一半玩家不碰」两条。

### 房间屏手机横屏：聊天收成抽屉，席位不再被挤掉

- 业主 2026-10-21 的截图（约 597×270 CSS px，根字号被 `clamp` 到 40px）：房间的**聊天面板 + 模组摘要**占掉竖向空间，`.rs-seats` 被挤到只剩一条缝，席位卡/头像（「人」）几乎看不见。
- 短横屏（`max-height: 520px`）下：聊天默认收起成**抽屉**，`ChatPanel` 仍常驻挂载（只加 `hidden`，关着也继续收消息），顶栏出现 `.rs-chat-toggle` 开关（未读红点）；抽屉 `position: absolute`，展开时不再挤压席位。桌面/平板保持聊天常驻、不出现开关。
- 同一档位里模组栏只留一行摘要（隐藏 `room-mods__list` / `digest`，标题 `title` 里带包名），`.rs-seats` 加保底高度 —— 席位优先于辅助信息。
- 测试：重写 `test/ui/room-mobile-layout.test.js`（旧版引用的 `screens/room-browser.css` 早已不存在，整份文件在加载时就 ENOENT），改为守卫当前 `rs-*` 布局的抽屉/保底高度；`test/ui/chatPanelMount.test.js` 同步「房间聊天常驻挂载 + hidden 抽屉」。

### 源石证券交易所 1.3.0（工坊包）

- 业主 2026-10-21「优化交易所 mod，现在波动性还是太小了」：把纯 IID 噪声换成「情绪漂移×beta + 共同市场×beta + 个股噪声 + 盟约冷热 + 新闻」；单回合夹 **±45%**、股价 **0.25~99.00**（旧地板 1.00 让 KAZ 只能涨）、新闻 **45% / ±10~30%**。实测（300 种子）：单回合 `|涨跌|` 中位数 **5.7% → 8.1%**（p90 11.2% → 19.5%），13 次改价累计中位数 **17.0% → 29.0%**（p90 44.0% → 71.4%）。
- 新增 3 回合一段的**市场情绪**（35% 牛 / 30% 熊 / 35% 平静）、**源石大盘**（六支 `price/base` 等权，开市 100；面板行情带 + 收盘显示本局涨跌）与**追保预警**（负债率 ≥55% 黄 / ≥65% 红 / 70% 强平）；单回合 `|涨跌| ≥ 20%` 上滚动条。
- 修 `maxAffordable()` 的整数化：价格跌破 1 块后「全部」不再算错（10 块买 0.25 的股票 = **39 股**，不是 10 股）；服务端金额统一两位小数，`2.4×3` 的浮点尾数不再把刚好买得起的单拒掉。
- 业主同日明确**不做**「股票跟着盟约层数增长轮动」的业绩机制（已从计划里删掉）：盟约冷热仍只按绝对层数/持有人。
- 测试：新增 `test/workshop/originium-exchange.test.js`（12 条：情绪块、共同市场肥尾、新闻、±45、波动统计下限、金额口径、假 Match 开市→买入→改价→收盘、假 DOM 面板）。

### 测试修复（3 项）

- **幽魂**（自制装备）补上缺失的 `BY_ITEM['chess_item_9_90_e']`：阻挡数 0，且每次受到的伤害（含 流失）在 `applyHpLoss` 里统一封顶为 `params.dmgCap`（100）。
- **铁壁**测试改为数据口径的 **10%**（业主 2026-10-16 已从 20% 下调，测试未同步）。
- **陷阱**：治疗管线与治疗选择器不再把陷阱/棋子这类我方 token 当目标；凯尔希 Mon3tr 等仍可经 `healThrough` 被治疗。

### 其它修正（2026-10-21 早间）

- 客户端「自愈」请求 `g.publicFull`：服务端补上 handler，重发时一并补私有视图。
- 内部测试 / 审计：boss 血池改用正确入口、四条旧口径断言同步、`pool.test.js` 恢复、装备位上限与 100 座变体池账本的检查修掉两条长期 fuzz 误报。

## 0.19.10 — 2026-10-20

**通缉令**的价值上限改成按回合分档：前 3 回合只出 1 块的惊变敌人，第 4~5 回合 1~2 块，第 6~7 回合 1~3 块，第 8 回合起 1~5 块。**尸山**在联防里不再「不生效」—— 自己那场已经倒下的干员会被强制退场，原来一口都吞不到，现在照样吞属性。**休整期拖动不再缩放**：拿起棋子/选朝向时整段不动镜头，棋盘不会在指下缩一下。**源石证券交易所 1.2.5**（工坊包）：非休整期整块收起（不再盖住机变/悬赏）、矮屏手机上面板不再把股票列表压成一条缝、收起标签不再压住 HUD 的效果列。没有新增必需字段，三个协议版本号一个都没动，**不需要 `golden:update`**。

### 通缉令：价值上限按回合分档

- 原来是单档（前 5 回合最多 3 块）；业主改成一条阶梯：**R1–3 只有 1 块 / R4–5 1~2 块 / R6–7 1~3 块 / R8+ 1~5 块**。
- 写成数据 `params.coinTiers: [{round:3,maxCoin:1},{round:5,maxCoin:2},{round:7,maxCoin:3}]`，以后调档不改代码；旧的
  `earlyRounds` / `earlyMaxCoin` 写法仍然认。抽法没动：`(seed, round, fieldId)` 的纯函数、恰好一次派生抽样，预览 /
  真打 / 接管 / 复算拿到同一个敌人。

### 尸山：联防里吞不到已经倒下的己方干员

- 联防把「自己那场已经倒下」的干员按 `carryState.down` 送进场，引擎入场后立刻强制退场 ⇒ 到 `battleStart` 时
  `alive === false`，对象却还在 `allyUnits` 里。原脚本按 `alive` 筛「其他己方干员」，于是一个都不剩，装备者拿不到
  任何基础属性 —— 玩家看到的就是「联防不生效」。
- 现在属性从**所有还在场的己方干员**（含已倒下）累加，只对活着的执行击杀；普通战斗在 `battleStart` 前没有伤亡，
  口径不变。实测装备者 maxHp 2000 → 6000，`kills` 保持 0。

### 休整期拖动不再缩放

- 拿起棋子或进入方向轮时会切到「折叠店铺」的取景（public issue #602），先是 350ms 的镜头飞行、后来改成瞬切 ——
  两种都还是「一碰棋子画面就变一下」。现在这一段**完全不请求镜头**，拖动与方向轮全程沿用玩家当前取景；
  松手后也不需要飞回来。店铺栏照旧折起（只是 HUD 让位，画布尺寸不变，所以不会触发重新取景）。

### 源石证券交易所（工坊包 1.2.3 → 1.2.5）

- **1.2.4**：收起态标签 `right: 0` 会压住 HUD 的效果列（`.gm__effects` 左边缘在 `right: .8rem`）；手机横屏是 844px 宽，
  `≤640px` 那条媒体查询根本不生效，桌面窄窗口也一样。改成任何宽度都停在那一列左边。
- **1.2.5**（玩家反馈「投不进钱 / 关上以后悬赏页面选不了」）：
  * 这一层 z-index 62，比机变 / 悬赏的整屏浮层（z 20）还高，而它**任何一份 state 帧都会自动展开** ⇒ 离开休整期后仍然
    盖着机变界面（牌点不到，按买卖又不在休整期被拒，手动收起下一帧又弹开）。现在非休整期整块收起。
  * 矮屏（844×390）实测面板 270px 高、头部固定不缩，股票列表被压到 **21px** —— 买 / 卖按钮按不到，命中测试全部落在
    脚注上。加了 `@media (max-height: 520px)`：面板贴底给足高度、列表 `min-height: 120px`（改后 143px，露三行）。

## 0.19.9 — 2026-10-20

**伤害面板重做：按类型拆开、两类看不见的伤害补上、点头像看详细。** 面板每一行现在把伤害拆成物理/法术/真实三段条，元素损伤（填元素槽、不扣血）和被护盾吸收的量单独列出，点干员头像展开该干员的完整构成；这两项以前完全不计入，整场只打元素或只拆屏障的干员看起来什么都没做。**身负重担**修掉两类连环爆炸：与反击装甲互相触发出 63 个实例、26,920 伤害，天马之枪等「造成伤害时再造成伤害」的内容同理会接环—— 引擎新增「伤害链」标记，这类回答不再被当成新的攻击。**盟约之主**的减免不再发给调和/独行这两个机制盟约（调和减到 0 人激活会白送全部核心盟约一档），「人数最多」改按真实人数比。**源石证券交易所 1.2.3**（工坊包）：基础价两轮各减 2（区间 1~6 块），波动率统一 ×1.5。没有新增必需字段，三个协议版本号一个都没动，**不需要 `golden:update`**。

### 伤害统计面板（更准确、更详细）

业主 2026-10-20：「优化伤害面板不够准确详细」，随后「点击干员头像可以看他的详细伤害类型」。

- **准确**：有两类工作量以前完全看不见，因为它们本来就不是 HP 伤害 ——
  `元素损伤`（填元素槽；`applyElement` 早就记在 `stats.elem`，但面板没读过）与 `护盾吸收`（`absorbShields` 吃掉的量）。
  整场只打元素、或整场在拆屏障的干员，在旧面板上是 0。现在两项都单列。
- **详细**：每一行的占比条下面多一根三段条（物理 / 法术 / 真实）；行内小字列出 元素损伤 / 护盾吸收 / 击杀。
  点干员头像展开该干员的完整构成：每一类「名字 + 数值 + 占实际伤害的比例」，加承伤 / 治疗 / 击杀。一次只开一个，
  再点收起，切到承伤/治疗时自动收起；展开时行内小字让位，同一组数字不印两遍。
- 实现：`Unit.stats` 多五个只写不读的计数器（`dmgPhys/dmgArts/dmgTrue/elem/absorbed`），sim 里没有任何分支依赖它们。
  展开状态放在 `screens/game.js`（面板保持无状态纯视图 —— 第一版写成面板内 `useState`，测试直接当函数调就炸了）。

### 身负重担：不再与「造成伤害时额外造成伤害」的内容连环

- 业主：「真实伤害加我方协议『身负重担』会有伤害异常」/「有的干员造成伤害时会额外造成伤害，还有天马套的额外真实伤害」。
- 根因：这张卡在 `hit` 钩子上按状态数追加一发法术伤害，而 反击装甲（造成伤害时回一发 200% 防御力真伤）、
  天马之枪（每次造成伤害追加 30% 攻击力真伤）、各 kit 的附伤，同样是「造成伤害时再造成伤害」—— 于是接成环。
  实测一次物理攻击：**63 个伤害实例、26,920 伤害**（靠钩子深度上限才停住）；单卡时分别是 1000 / 1800 / 1010。
- 修法：引擎 `dealDamage` 新增伤害链标记 —— 在**另一次伤害结算过程中**打出的实例带 `dmg.chained`，导出 `isChained(dmg)`；
  本卡跳过 chained / 反伤 / riposte / 物品 proc。改后同一次攻击 4 个实例、4,160 伤害，两张卡各自的规则都还在。
- 这个判据是通用的：将来任何「造成伤害时再造成伤害」的内容都自动被挡住。

### 盟约之主：减免判定修正

- **机制盟约不再被选中**。调和（`maniShip`）门槛是 [1]，减 1 后 **0 人就算激活**，而调和一激活给每个有人的核心盟约 +1 人
  —— 等于白送所有核心盟约一档；独行（`soloShip`）是「恰好一人」的向下盟约，减它不成立。兄弟卡 因小失大 早就排除了
  这两个，本卡漏了。
- **「人数最多」改按真实人数**。`count` 已折进调和给核心盟约的 +1，于是 3 人核心盟约显示成 4 人、与真正 4 人的附加
  盟约打平，平手按数据顺序取第一个 —— 玩家看到「不是最多的那个拿到减免」。现在比 `count - harmony`。

### 源石证券交易所（工坊包 1.2.0 → 1.2.3）

- 基础价两轮各减 2：7/6/9/5/10/8 → 5/4/7/3/8/6 → **3/2/5/1/6/4**（1~6 块一股）。
- 波动率统一 ×1.5（0.95/1.1/1.2/1.25/0.85/1.3 → 1.43/1.65/1.8/1.88/1.28/1.95）；每回合 |涨跌| 均值 4.94% → 6.67%。
- 记一笔：KAZ 现在开市价 1.00 正好等于价格地板，**只会涨不会跌**（地板撞开市价的结果，不是 bug）。
- 这两处是**工坊包内容**，不在代码包里 —— 发布时另外装进服务器的 `workshop/`。

## 0.19.8 — 2026-10-20

**协议源石界面三处观感修、两个敌方协议源石的真 bug、一个引擎级哑火。**刷新按钮收回卡片右上角（原来伸出边界被栅格裁掉半边）、跟着卡片一起上浮、次数用完就不再画按钮；单张刷新改成每张卡各一次（整批仍 1 次/局），卡片整体下移。『通缉令』在联防场硬编码走 route 0，而那里常常是飞行道，地面怪直接穿过岩石（实测 482 tick 站在不可通行格，改后 0）；『隐匿』不再罩住引擎永远不会阻挡的单位。引擎：工坊面板的消息从来没真正发出去过（整条对象被当成 `Net.send` 的类型参数，`validateC2S` 直接拒掉），所以『源石证券交易所』买/卖按钮点了没反应。『踢踏舞』改成共享一个 2 秒计时、上限 325 层。没有新增必需字段，三个协议版本号都没动，**不需要 `golden:update`**。

### 协议源石（界面）

- 刷新按钮收回卡片自己的右上角。上一版放在 `top/right: -.14rem`（伸出卡片 7px），而 `.spov__grid` 是 `overflow-y: auto`，上/右两条边被裁掉——计算样式全对，看上去只剩半个月牙。那个角本来是空的（名字和阶位在左上、效果文案在底部）。
- 悬停上浮不再脱节。卡片的 `transform` 挪到 `.hxcard-slot` 上：刷新按钮是卡片的**兄弟节点**（`<button>` 不能嵌进 `<button>`），从前卡抬 `.06rem`、按钮原地不动，中间露出缝。
- 次数用完的卡**不画**按钮（不是置灰）。置灰的那颗看起来能点，点下去只会被服务端拒绝、弹一句「刷新次数已用完」。整批刷新那颗按钮同样处理。
- 单张刷新改成**每张卡各一次**。从前单张与整批记在同一个 `myRerolls` 上，刷掉一张就把整批那次也花掉了。现在两本独立的账：整批 = `format.rerolls`（仍 1 次/局），单张 = `Match.hex.slotRerolls[playerId]`（与 offer 等长，每张卡各 1）。视图多一个 `slotRerollsLeft`；老客户端不认识这个键、只读 `rerollsLeft`，行为逐字节不变。
- 一次单张刷新只锁**那一张**。`busyIdx` 从前把每一张卡的按钮都关掉，按下一张后、服务端回包前三颗按钮会一起消失一下。判据收成一个纯函数 `hexOverlayRerollGates()`，组件与测试读同一份。
- 卡片下移：栅格上边距 `.2rem → .42rem`（手机档 `.1rem → .26rem`），卡片顶部到标题的间距 19px → 30px。

### 敌方协议源石（两个真 bug）

- **『通缉令』在联防场走飞行道**。这个 verb 硬编码 `routeIndex: 0`，而联防场把**每条**漏怪波次的路线都带进来，实测那一场是 `[0:FLY, 1:FLY, 2:FLY, 3:WALK, …]` —— `routes[0]` 是飞行道。路线就是一串折线，引擎不沿地形寻路，所以地面怪被放上飞行道等于直接穿过悬崖和岩石：逐 tick 取整格实测，大鲍勃（WALK，route 0 = FLY）有 **482 tick 站在不可通行格上**，而同场走 WALK 道的怪是 0。现在按 spawn 自己的 movement 挑道（飞行怪优先 FLY 道、地面怪挑非 FLY 道，没有同类型的退回 0），改后 0 tick。
- **『隐匿』不再罩住无法被阻挡的单位**。这张卡解除隐匿的唯一途径是「被阻挡」，所以引擎永远不肯阻挡的单位（无法阻挡 / 浮空 / 恐惧 / 沉睡 —— 就是 `blocking.js _checkBlock` 拒收的那四个 flag）会整场解不掉，没有任何干员能选中它。与 2026-10-12 那条「次数怪不隐匿」是同一个理由。

### 引擎：工坊面板的消息从来没发出去过

- `public/js/ui/extensions.js` 的面板门面把**一整条消息对象**交给了 `Net.send(t, fields)`，而它的第一个参数必须是**类型字符串**：`net.send({ t: 'pack.msg', … })` → `msg = { t: {…整条消息…} }` → `validateC2S` 判成 `unknown type [object Object]` → **帧一个字节都不落 socket**，只在 console 留一句 warning，调用方只拿到 `false`。面板没错（它照着 §1.9.3 的契约调），服务端也没错，中间这一跳把消息吞了。
- 症状：面板的**下行**（`net.on('pack.msg')`）是好的，所以行情画得出来、看起来一切正常；一按「买」「卖」就毫无反应。
- 为什么一直没被发现：mod 自己的端到端测试用的是 `test/helpers/wsClient.js`（裸 WS 客户端自己拼帧），**没走引擎这层门面**，9 项断言全过也照不出来；失败面只有一句 console warning。
- 修法：抽出 `c2sFrameArgs(msg) → [t, fields]`（导出、可单测），两处调用点（包通道 `send`、引擎消息白名单 `send`）都走它 —— 后者同样把对象当成了类型，一并修了。全仓再无 `net.send({…})`。

### 『踢踏舞』改成共享计时 + 上限 325 层

- 业主裁决「不是每层独立 2 秒到期，不独立。加上上限（325）」。原来每次攻击加一份**各自独立** 2 秒的 buff（`refresh: 'independent'`），2 秒窗口里最多只活 2~3 层，实测只有 +20%；现在是一份 buff：每次攻击 +1 层并**重置共享计时**（`refresh: 'stack'`），最后一次攻击后 2 秒整体失效。
- 上限写到数据里（`effect.tapdance.maxStacks = 325`），不再是代码常数；卡面补「最多叠加 325 层」。
- 实测同一名干员 40 秒木桩：不带卡 40 次攻击 / ASPD 100 → 带卡 **153 次 / ASPD 600**。
- 记一笔：325 层这个上限**实际不生效** —— 引擎自己有硬上限（`units.js` 把 ASPD 夹在 `[20, ASPD_MAX]`，`ASPD_MAX = 600`），`100 + 72×7` 就已越过 600，所以到 72 层数值就到顶，325 层只是记账。

## 0.19.7 — 2026-10-20

**协议源石三处修正 + 一个真 bug：『悬赏倍增』和『过路费』同一个病（reader 在、没人调用），所以加钱从来不生效 —— 现在两条结算路径都真发；2/3 阶抽取概率 0.60/0.30/0.10 → 0.46/0.38/0.16；刷新按钮改成每张卡自己一颗。模组选择收成一行按钮（点开才是列表），模组默认全开。难度不再每次重开都忘掉（同盟模拟从前没有任何地方落盘）。顺带修掉两个真 bug：敌方协议源石的 mods 从来没作用于首领场，以及『通缉令』抽敌人消耗波次随机流、让客户端战斗与服务端复算跑出不同波次。** 没有新增必需字段（`g.hexReroll` 的 `idx` 是可选的，不带 = 整批刷新，老客户端请求逐字节不变）；`UPSTREAM_VERSION`、`PROTOCOL_VERSION`、`MOD_API_VERSION` 一个都没动。**不需要 `golden:update`**。

### 改：模组选择收成一个按钮，模组默认全开（业主 2026-10-20）

业主原话：「把mod选择界面优化，目前占空间。变成一个按钮，点击后出现mod选择界面；mod默认开启」

**1. 界面：一整块面板 → 一行按钮。** 「选择模拟协议」和「选择同盟方式」右侧的模组面板从前是**一直摊开**的 —— 勾选一多
就把「开始模拟 / 创建同盟」往下挤，在手机上尤其明显。现在它是一个单行按钮：图标 + 「模组」+ 一个状态串
（`全部启用` / `已启用 2 / 3` / `不启用模组`），右边一个 chevron 表示「它开东西」。点开是标准的 `Modal`
（现成的 Esc、背板点击、焦点陷阱与 inert），里面是原来那份列表 + 全选 / 清空 / 完成。

勾选是**即时生效**的（每次点击照旧走 `onToggle` / `onSelect`），所以「完成」只负责关闭、没有草稿态要丢；Esc 离开
也一样。用 `Modal` 而不是自绘还顺带解决了嵌套 Esc：开局面板自己的处理器本来就会因为 `.modal` 存在而让路
（`lobby.js` 的 `!document.querySelector('.modal, .guide')`），所以 Esc 只关弹窗、不会把整张「选择同盟方式」也关掉
（真实浏览器实测：Esc 后 `modals: 0`、`sheetAlive: true`）。

房间里的「更改本房间模组」**没有动**：那是一个明确的编辑动作，摊开的列表在那里才是对的，而且它渲染的是 `ModList`
（不是 `ModPicker`），两者共用同一批行组件。

**2. 默认值：模组默认全开。** `roomMods.js` 的 `rememberedSelection()` 以前 `loadPref(key, [])` —— 没存过偏好就等于
「一个都不勾」。现在 `loadPref(key, null)`，两种「空」被分开：

  * **没有这条偏好**（第一次装、换了浏览器、清过 storage）= **全选**这台服务器声明的每一个包；
  * 玩家自己点过「清空」= `[]`，那是一句**表态**，不会被默认值覆盖回去。

默认值刻意**不写进** localStorage：只有当玩家真的点过之后才有偏好，所以「默认」与「玩家选的」永远能区分开
（测试里钉住了这一点：全新客户端 `getSelectedModIds()` 是全部，而 `sp.pref.roomMods.selected` 仍然是 `null`）。

**验证。** 真实浏览器（Edge + 手机横屏视口，本地服务器声明 3 个包）走完整流程：按钮读作「模组 全部启用」、行内不再
有列表；点开后 `modals: 1`、3 张卡**全部预先勾选**（`aria-checked=true`、三张的计算样式完全一致：mint 边框 + mint 勾选框）；
取消第 3 张后状态串变「本房间将声明 2 个模组」、偏好写成 `["clemnt-addition","originium-exchange"]`、按钮变「已启用 2 / 3」；
「完成」关闭弹窗；Esc 关闭弹窗但保留开局面板。载荷侧实测：全新客户端 `room.create` 带 `modIds` 全部两个包，
点过「清空」之后同一个调用一个 `modIds` 都不带（回到旧行为，服务端判据没变）。

测试：`test/ui/modPicker.test.js` 10 → 12 条（新增「行内是按钮而不是摊开的列表」「弹窗页脚：全选/清空/完成，单包时只剩完成」，
CSS 断言改为覆盖新的 `.mod-open` 家族）；`test/ui/room-mods-remember.test.js` 改写成钉住「默认全开」与「清空是表态」两半。
`test/ui` 全量 944 条与改动前逐条对照：**新增失败为空**；`test/battleOpts.test.js`（两条 Battle 路径同一份装配）14 条全绿。
`i18n check --strict` 无新增缺失、lint 0 error、`browser-syntax` 通过。纯客户端改动，`golden` 语料不在本树、本版不需要
`golden:update`。

### 改：协议源石 —— 悬赏倍增无效、2/3 阶概率、分别刷新（业主 2026-10-20）

业主原话：「协议『悬赏倍增』无效，然后增加2，3阶的抽取概率。然后把刷新按钮改成分别刷新每个。」

**1. 悬赏倍增无效 —— 又是死代码。** 卡的数据是 `effect: { bountyMul: 3 }`，`server/match/hextech.js bountyMultiplier` 也早在那里，
但和上一节的『过路费』一模一样：**没有任何结算路径调用它**。抽到这张卡的整局里它只是特效栏里的一行字，一分钱都不多给。
现在 `settle.js` / `bossRounds.js` 两条结算路径都乘一次，且只乘**悬赏**那一半（击杀赏金 `r.coins` + 完美作战的 payout），
不乘『过路费』（那是敌方卡发钱）也不乘战功簿这类自己算好数的进账 —— 卡面写的是「你获得的悬赏资金」，不是「你获得的所有资金」。[ASSUMED]

**2. 2/3 阶抽取概率上调。** `tools/hextech/roster.mjs` 的 `RARITIES` 权重 0.60/0.30/0.10 → **0.46/0.38/0.16**（和仍为 1），
`node tools/build-hextech.mjs` 重生成 `data/hextech.json`。4000 次实测：1 阶 46.1% / 2 阶 38.4% / 3 阶 15.5%（改前 61.1 / 29.1 / 9.8）。
卡池本身没动（108 张我方卡里 1 阶 33、2 阶 42、3 阶 33）—— 抬的是**抽到那一档**的概率，不是卡池构成。

**3. 刷新按钮改成分别刷新每个。** 协议源石界面从「一颗按钮换三张」变成「每张卡自己一颗小刷新」（header 那颗保留整批换）。
协议层只加了一个**可选**字段：`g.hexReroll { idx? }` —— 带 `idx` 只换那一张，不带就还是整批（老客户端的请求逐字节不变）。
次数仍然共享同一个 `myRerolls`（一次刷新 = 一次），`idx` 越界在**扣次数之前**就拒绝（`BAD_TARGET`，不白白吃掉玩家唯一的一次）。
「刷新后不会重复」的规则两边都保留：单张刷新把另外两张也排除掉，所以新卡一定不是手上这三张里的任何一张。

**顺带挖出的两个真 bug（都是这次改概率之后暴露出来的）：**

- **敌方协议源石的 mods 从来没作用于首领场。** `bossRounds.js` 直接用 `wave.spawns` 建战斗，绕过了 `applyEnemyHexes`，
  而**准备阶段的预览折了这一份**（`views.nextEnemiesFor`）—— 也就是说虫群说的「每组 +1」、精英化的「每组 −1」、以及生命/攻击倍率，
  在首领场上是「预览说有、实战没有」。现在两边折同一个调用。测试 `test/match/feedback1-ducklord.test.js` 的期望值也随之改成
  同时处理 `countAdd` 与 `countSub`（它以前只算前者）。
- **『通缉令』的抽敌人消耗了波次随机流。** `enemyHexWantedKey` 以前抽 `m.rngWaves`，而它是**每场战斗抽一次** —— 一场比赛里
  战斗的个数两条执行路径并不一样（客户端战斗每个场地建一份 spec，还有接管与复算），于是同一颗种子在两条路上的**波次流从第一次
  通缉令起就错开**：客户端一局和服务端一局的出怪不一样，SP_VERIFY 还会把诚实的战报判成不一致。改成由 `(seed, round, fieldId)`
  纯函数派生（`createRng(deriveSeed(m.seed, 'wanted:<round>:<fieldId>'))`），预览 / 真打 / 接管 / 复算拿到同一个敌人，`rngWaves`
  回到「一波一次」。`test/match/clientCombat.test.js` 的 26 条（含『客户端战斗与服务端逐回合一致』）由红转绿。

**验证。** `test/match` 全量 839 条与去掉本次改动逐条对照：**新增失败为空**，且顺带修好 11 条基线红（74 → 63 里那 11 条）；
`test/content` 2231 条：新增失败为空、修好 3 条；`test/sim` 1007 / `test/ui` 941 / `test/docs-*` 32 的失败集合与基线逐条一致；
`test/match/{hextech,combat,clientCombat}` 138 条全绿（含新增的 5 条：单张刷新、整批刷新、悬赏倍增 ×3、悬赏倍增不乘过路费、通缉令纯函数抽取）。
`node tools/build-hextech.mjs --check`、`i18n check --strict`、`browser-syntax`、lint 均无新增问题。golden 语料不在本树，本版不需要 `golden:update`。

### 修：难度每次重开都要重新选、而且总回到最低档（业主 2026-10-20）

- 业主原话：「手机上每次退出重开，都要重新选择难度，不知道为什么默认最低难度」。
- 先说清楚**不是**什么：难度偏好本来就有两个 key（`lobby.difficulty` / `lobby.firepowerDifficulty`），`pickDifficulty` 也确实落盘；浏览器实测「开局面板里点一下终极 → 刷新 → 还是终极」是好的。所以不是存储坏了、也不是默认值写错。
- 根因在**同盟模拟**这条路上，两处都漏了「落盘」：
  1. 选择同盟方式那张卡**没有难度可选**，只写「难度：{name}（可在同盟内更改）」；房主点「创建同盟」时 `create()` 用的是**内存里的 `difficulty` state**，直接 `room.create` —— 从头到尾不经过会落盘的 `pickDifficulty`。
  2. 同盟里唯一能改难度的地方是房间底栏的房子图标（`room.setDifficulty`），那条也只改房间、不写偏好。
  于是：玩家每次都在房间里把难度改成终极 → 打一局 → 退出 App → 下次进来 `preferredDifficulty()` 读到的还是**第一次装机时在开局面板里点过的那个值**（FUNNY）。手机上比桌面明显得多，因为 App 每次冷启动都是一次全新的页面，而桌面标签页往往一直开着。
- 修法：新增 `screens/lobby.js rememberPlayedDifficulty(d, { random })`，在**真正开局**的三条路上调用 —— `create()`（开始模拟 / 创建同盟 / 进入测试场）、`queueMatch()`（精确搜寻）、`quickMatch()`（快速匹配）—— 另外 `screens/room.js setProtocol()`（房内改难度）也调；它同时写该模式自己的 key 和新的 `lobby.lastDifficulty`。
- `preferredDifficulty` 的两层：**这个模式自己选过的**优先（旧行为不变），没选过时才用 `lastDifficulty`（上次真正玩过的难度），都没有才回到 标准。`startDifficulty(simulation)` 导出成纯函数，好让默认值可测。刻意**不**在「点开面板只是看看」时写盘：选了终极又退出去，不该改默认。
- 测试：新增 `test/ui/difficulty-remember.test.js`（3 条：`rememberPlayedDifficulty` 同时写两个 key 且 无限火力 用自己那个；`lastDifficulty` 把被别人手改坏的值收敛回标准；`startDifficulty` 的两层优先级）。真实浏览器（Edge + 手机视口，本地 0.19.6）走完整流程核对：只有 `lastDifficulty=绝境` 时「创建同盟」卡显示**绝境模拟**、点下去后 `lobby.difficulty` 才被写成 `"HARD"`；房内改成终极 → `lobby.difficulty` 与 `lastDifficulty` 都变成 `"ABYSS"`。

### 修 + 改：过路费的漏怪加钱其实从来不发（业主 2026-10-20）

- 业主原话：「敌方协议'过路费'加钱不生效，然后给加钱加上限5，生命提升改成30%」。
- **根因不是数值，是死代码**：卡的数据写着 `payout: { perLeak: 1 }`，`server/match/hextech.js enemyHexPayout` 也读得出来，但**没有任何生产路径调用这个 reader** —— 结算（`settle.js`）只发悬赏的钱，首领轮（`bossRounds.js`）只发 `pp.coins`。所以持有「过路费」的整局里，实际生效的只有 `mods.hpMul` 那一条：玩家漏怪一个子儿都拿不到。
- 修法：把「一场战斗的漏怪」折成钱的那半边补成一个函数 `enemyHexPayoutFor(m, leaked)`（读 `enemyHexPayout`，按 `counted !== false` 数漏怪，乘 `perLeak`，再按 `cap` 封顶），并在**两条**结算路径上真的调用它：普通轮 `settle.js`（`r.leaked`）与首领轮 `bossRounds.js _settleBossBounties`（`pp.leaked`）。钱走的是悬赏同一条通道（`pendingFunds`，下个备战期可用），与「窃贼」那种扣收入的反向卡对称。
- 口径：**只算真正扣了 LP 的漏怪**（`counted: false` 的器物 / 首领部件 / 不计总数的敌人不算 —— 它没让你掉血，也就不该给你发钱）；**上限按场算**（卡面「每漏掉 1 个敌人」是一场的说法，一回合里普通场 + 联防场各是各自的一场）；没有卡 / 完美作战 / 全是不计数的漏怪都发 0。
- 数值：`payout` 从 `{ perLeak: 1 }` 变成 `{ perLeak: 1, cap: 5 }`；`mods.hpMul` 从 `1.20` → `1.30`（业主「生命提升改成30%」）；卡面 `desc` 与 `public/i18n/en.json` 同步成「敌人最大生命值 +30%；你每漏掉 1 个敌人，下回合开始时得到 1 资金（每场战斗最多 5）。」。
- **连带的天花板**：`test/content/hextech.test.js` 的三张生命卡乘积断言 2.19375 → 2.2815（1.35 × 1.30 × 1.30：巨兽之魂 / 精英化 / 过路费），上限从 2.20 抬到 2.29，并把这段历史（2.025 → 2.19375 → 2.2815）写进注释。这是数据驱动的天花板，不是预算。
- 测试：`test/content/hextech.test.js` 的 `enemyHexPayout` 用例改成断言 `{ perLeak: 1, cap: 5 }`，并新增 `enemyHexPayoutFor` 用例（3 漏 → 3 资金；12 漏 → 封顶 5；全是不计数 → 0；计数与不计数混着 → 只算计数的；完美 → 0；没卡 → 0）；`test/match/combat.test.js` 新增两条真 SETTLE 用例（3 漏发 3、下一回合到账、9 漏只发 5；没有这张卡一分不发）。

### 改：珠光护手改成 50% 概率伤害提升至 300%（业主 2026-10-20）

- 业主原话：「协议『珠光护手』改成50%概率伤害提升至300％」。
- 数据：`pearlglove` 从 `{ chance: 30, mul: 200 }` 改成 `{ chance: 50, mul: 300 }`，卡面 `desc` 同步；`data/hextech.json` 由 `node tools/build-hextech.mjs` 重生成，`public/i18n/en.json` 的 msgid 跟着换。
- 机制不变：仍是 `hit` 钩子上乘最终伤害倍率（结算前，不引入第二段伤害、不吃两次减伤、也不会被反伤 / 受击回复当成两次命中）；每个伤害实例独立掷一次 50%，多段技能每段各掷。脚本里 `chance` / `mul` 缺省值同步成 50 / 300。
- 测试：`hexcards-14a.test.js` 的珠光护手用例改成断言 x3 与 ~50%（1000 次里 420–580 次），并断言「每个输入实例恰好一个 damaged 事件」不变。

### 改：尸山改成「获得其他干员的属性 + 技力回复 +1 + 每秒回复 1% 最大生命」（业主 2026-10-20）

- 业主原话：「三阶『尸山』，加成改成：获得其他干员属性（生命值，攻击力，阻挡数，防御力，法抗）和技力回复+1，每秒回复1%最大生命」。
- 数据：`corpsehill` 从 `{ atkPctPerKill, defPctPerKill, hpPctPerKill, blockPerKill, spRecPerKill, resPerKill, regenPct }` 改成 `{ spRecovery: 1, regenPct: 1 }`；装备 `chess_item_9_95_e_a` 的 `params`、`desc`、`descRaw` 与 `eff_item_corpsehill` 的文本同步（`tools/build-data.mjs` 的 `CUSTOM_ITEMS` / `CUSTOM_EFFECTS`，`data/items.json` / `data/effects.json` 重新生成）。
- 机制：**击杀不变** —— 战斗开始时其他所有己方干员照旧被永久退场（不可重部署）。变的是加成：装备者把他们的**基础面板**逐项累加到自己身上 —— 生命值进 `hpFlat`（随百分比一起放大）、攻击力进 `atkFinal`（**最终加算**，与阿戈尔盟约「吞噬」同一条口径，不会被自己的 +ATK% 再乘一遍）、防御力进 `defFlat`、阻挡数进 `blockCnt`、法抗进 `resFlat`。**技力回复 +1 与每秒回复 1% 最大生命是定值，全场只算一次**（业主 2026-10-20 在「随击杀数叠加 / 固定值」之间选了固定值），放在 `spRecoveryFlat` 与 `hpRegenRatio` 上。
- `[ASSUMED]`「获得其他干员属性」读的是 `unit.base`（基础面板，不含装备与增益），与「吞噬」同一条判据；没有其他干员时什么都不做。
- 测试：`hexcards-15b.test.js` 的尸山用例从「每杀 1 人叠一层」（断言 RES +5×2、block ≥ 3）改成按精确面板断言（2000+2000+2000 血、500×3 攻、200×3 防、1×3 阻挡），并新增两条：无其他干员时无任何加成；**只有带装备的那个才会吃人**（光有卡不算）。

## 0.19.6 — 2026-10-19

**通缉令前 5 回合不刷 4/5 块的大怪了（业主 2026-10-19 追加的限制）；顺手修掉同一批卡片带出来的一处服务端误判：通缉令 / 通厕大队额外刷出来的敌人漏掉时，诚实的战果会被当成伪造，整场战斗被服务端重算。** 上游本体仍是 **0.3.0**；`UPSTREAM_VERSION`（`'0.3.0'`）、`PROTOCOL_VERSION`（`2`）、`MOD_API_VERSION`（`1`）都没动；发行 tag 是 `v0.19.6-0.3.0`。**不需要 `golden:update`**：悬赏的块数上限是数据（`params`）里的口径，没有改任何既有战斗规则，没有新增 C2S 消息，推送帧的形状一个字没变。

### 改：通缉令前 5 回合不刷 4/5 块的怪（业主 2026-10-19）

- 业主原话：「给通缉令加个限制，至少最开始别刷四块五块的大怪」→「悬赏令前5回合不出现4，5块的怪」。
- 数据：`ehex_wanted` 的 `params` 从 `{ minCoin: 1, maxCoin: 5 }` 变成 `{ minCoin: 1, maxCoin: 5, earlyRounds: 5, earlyMaxCoin: 3 }`，`desc` 补一句「前 5 回合只会是 1~3 资金」；`data/hextech.json` 由 `node tools/build-hextech.mjs` 重生成，`public/i18n/en.json` 同步。数值全在 `params` 里，改口径是改数据、不是改代码。
- 机制（`server/match/hextech.js enemyHexWantedKey(m, round)`）：这一场**战斗的回合** ≤ `earlyRounds` 时，上限从 `maxCoin` 收到 `earlyMaxCoin`（4 / 5 块的悬赏全是 3 阶精英：迷路的巨像 75000 血、锏 28000、狼之主 35000、巨大的丑东西）。判据是战斗的回合而不是抽卡那一回合 —— R1 抽到的卡到 R6 自然解禁，不需要记「这张卡是第几回合来的」；`round` 由 `battleOpts.js withEnemyHexes` 从每一场战斗自己的选项传进来（真跑、复算、客户端三条路径都过这里）。
- 确定性：无论有没有触发上限，这里**恰好抽一次** `rngWaves`（同一个 index 换到收缩后的池子里取），所以回放 / `SP_VERIFY` 复算不会因为回合不同而读到不同的随机流。
- 分布实测（3000 次抽取 × 每回合）：R1~R5 只出 1/2/3 块（959 / 910 / 1131），R6 起 4/5 块才出现（132 / 120）；上限生效与不生效消耗的随机数都是 1 个。
- 测试：`test/match/hextech.test.js` 的通缉令用例改成三条（1~5 块；前 5 回合从 40 个种子逐回合断言 ≤ 3 块且 R6 能抽到 4/5 块；同一张卡在不同回合按战斗回合判上限、一次抽取只推进一个随机数）。

### 修：通缉令 / 通厕大队额外刷的敌人漏怪时被当成伪造结果（服务端复算）

- 发现于上一条的回归：`test/match/clientCombat.test.js` 的「4 人真模拟打完整局」在种子 9114 出现 1 次 `verifyStats.rejected`。日志是 `n:p_0: rejected client result from p_0 (leak key)`。**这条在改动前就是红的**（同一条断言、同一个理由，`git stash` 后一样失败），只是没有人查到根因 —— 它不是这一条改动引入的，是同批卡片带出来的。
- 根因：`server/match/fields.js specBounds` 只认识「波次表里排过的敌人 + 它们数据里提到的子孙」，而**卡片自己刷的敌人两个都不算**：通缉令刷 `flags.enemyHexWanted` 指定的那一个，通厕大队刷 3 个 `enemy_1516_jakill`。这些敌人 `counted: true` —— 会掉 LP、会破完美作战、也会**漏**；一漏，`validateClientResult` 就把这条 `leaked` 判成 `leak key`（伪造），整场战斗被服务端重算。4 人局之所以更容易撞上：场次多、杂兵多、漏怪概率高。
- 修法：`specBounds` 把这两类 key 也算进 `derived`（内容可以加的敌人，上限沿用同一个 `maxTotal`）—— 通缉令那一个读 `flags.enemyHexWanted`，通厕大队那 3 个读卡片 `params` 里出现的 `enemy_…` 字符串，并按 `params.count` 记账；同一份账也补进联防的 `derivedSourceCounts`（每名 leaker 各有这几条命），否则联防里漏了会报 `leak source`。没有这两张卡的战斗，形状与从前逐字节相同。
- 测试：`test/match/clientCombat-review.test.js` 新增一条（通缉令刷出来的敌人漏掉时结果被接受、没在 flag 里的 key 仍判伪造）；上面那条 4 人真模拟整局用例恢复绿（`clientCombat.test.js` 26 条全过）；相关套件 `clientCombat` + `clientCombat-review` + `match/hextech` 共 99 条全过。

## 0.19.5 — 2026-10-19

**协议源石扩充：十三张新卡（八张我方 + 五张敌方），玩家卡 100 → 108、敌方卡 38 → 43；修掉最终攻势休整期视角在 boss 半场与道中之间来回跳的根因（客户端物化 FULL 帧时把嵌套数组摊平了）；后台能把人踢出房间了。** 上游本体仍是 **0.3.0**；`UPSTREAM_VERSION`（`'0.3.0'`）、`PROTOCOL_VERSION`（`2`）、`MOD_API_VERSION`（`1`）都没动；发行 tag 是 `v0.19.5-0.3.0`。**不需要 `golden:update`**：新卡全部是 `server/sim/content/` 的新内容文件（没有改既有战斗规则），没有新增 C2S 消息，推送帧的形状一个字没变。

### 改：身负重担改成额外固定法术伤害、重量级打击手改成法术伤害（业主 2026-10-19 修正）

- 业主原话：「「身负重担」应该是额外造成400点法术伤害*状态数而不是400%。然后把「重量级打手」改成法术伤害」。
- **身负重担**（1 阶）：原来是 `hit` 上把主伤害乘 `1 + 400% × 状态数`；现在是**额外打一发独立法术伤害**，数值 `400 × 状态数`（固定值，走目标法抗减伤，不是倍率）。数据从 `heavyload: { atkPctPerStatus: 400 }` 改成 `heavyload: { flatDamage: 400 }`；那一发带 `hexHeavyLoad` 标记，不会反过来再触发本卡。
- **重量级打击手**（1 阶）：额外那一发的伤害类型 `phys` → `arts`（按法抗减伤而不是按防御力），数值仍是自身最大生命值的 10%。
- 测试：`hexcards-15a.test.js` 的身负重担用例改成按「主伤害倍率恒为 1 + 额外掉血 400/800」断言（原来是断言倍率 5/9）；`hexcards-14b.test.js` 的重量级打击手断言改成 `dmg.type === 'arts'`；`hextech.test.js` 里钉住的那句描述同步。
### 新：五张敌方协议源石（业主 2026-10-19 给的卡面与数值，敌方卡 38 → 43）

- 业主原话（逐字抄进 `tools/hextech/roster.mjs` 的批次注释与各卡 `desc`）：「增益无效3阶：每隔20s干员属性增益无效3s；流星3阶：敌人获得30%物理闪避；窃贼2阶：干员被击倒时下回合减少2%金钱（最多30%）；通缉令2阶：每场战斗随机增加一个1~5块（惊变里的）的敌人；通厕大队3阶；战斗增加3个杰斯顿属性为原来的（2+6x%，x为回合数）」
- 五张全是**敌方 verb 卡**（脚本，不是 `mods` 倍率），`data/hextech.json` 由 `node tools/build-hextech.mjs` 重生成；`public/i18n/en.json` 补 5 组名称+描述。
- 机制（`server/sim/content/hextech.js` 的 `ENEMY_VERB_SCRIPTS`，各段注释里都标了 `[ASSUMED]`）：
  - **增益无效** = 每 20 秒把己方干员身上带 `mods` 的增益摘掉 3 秒再按剩余时长装回；只有旗标的 buff（无敌、护盾标记等）不算「属性增益」，不动。
  - **流星** = 每个出场的敌人挂常驻 `dodgePhys 0.3`（引擎本来就在 `dealDamage` 里对任何单位的物理命中掷闪避）。
  - **窃贼** = 战斗半边只**计数**（`battle._hexThiefDeaths`，`reason === 'killed'` 才算，撤退/漏怪不算）；match 半边在战果释放时 `bankThiefPenalty` 把 2%/击倒 记到玩家（上限 30%），`startRound` 里 `applyThiefIncomeCut` 扣掉并清零。
  - **通缉令** = 选人是 **match 侧**做的（它才有 choices.json 与种子 RNG），结果走 `flags.enemyHexWanted`，sim 只负责把那个 id 刷出来 —— 战斗里现掷随机数会破坏确定性。
  - **通厕大队** = 战斗开始额外刷 3 个 `enemy_1516_jakill`，属性按 `(2 + 6x)%` 缩放（x = 当前回合）；缩放写在归一化记录的平面字段上（`spawnEnemy` 认已归一化的记录就原样用，写成嵌套 `stats` 会被忽略）。
- 测试：新增 `test/content/hexcards-15c.test.js`（10 条，走真实的 `flags.enemyHexIds` 通道）与 `test/match/hextech.test.js` 里 4 条 match 层用例（通缉令选人限定 1~5 块、无卡不选；窃贼叠加/上限/消耗/无卡不扣）。
### 新：八张我方协议源石（业主 2026-10-19 给的卡面与数值，玩家卡 100 → 108）

- 业主原话（逐字抄进 `tools/hextech/roster.mjs` 的批次注释与各卡 `desc`）：「新增我方协议：残光2阶：获得装备“残光”：装备者伤害提升至（1+30%x）。攻击时有4x%概率受到自身攻击，触发后x归零，x为攻击次数；玻璃大炮2阶：伤害提升至150%，最大生命至下降至80%；身负重担1阶：攻击拥有负面状态的敌人伤害+400*状态数；破伞3阶：干员被击中时有30%的概率免受此次伤害并对攻击方造成“此次伤害值×2”的法术伤害。加护1阶；获得装备“加护”：该干员收到自身伤害类型的伤害减少60%；万物归虚3阶：获得装备“万物归虚”效果为装备时 将移除备战区所有干员，战斗开始时获得‘移出干员数’层（20x%攻击力，减少30x点收到的伤害）；尸山3阶：获得装备“尸山”：战斗开始时直接击杀其他所有干员（不可重部署）。每击杀1名干员，该干员便获得20%攻击力，防御力，最大生命值，1阻挡数，0.3技力回复速度，5法抗。且每秒恢复自身3%最大生命；旧日之力2阶：干员技力消耗+20%，伤害提升140%」。
- 数据：玩家卡 100 → **108**（残光 / 玻璃大炮 / 旧日之力 2 阶，破伞 / 万物归虚 / 尸山 3 阶，身负重担 / 加护 1 阶）；`data/hextech.json` 由 `node tools/build-hextech.mjs` 重生成；`public/i18n/en.json` 补 8 组名称+描述。
- **四张新装备**：残光 / 加护 / 万物归虚 / 尸山 是卡牌发放的装备，官方表里没有，所以走 `tools/build-data.mjs` 的 `CUSTOM_ITEMS` + `CUSTOM_EFFECTS`（幽魂 / 恶魔之契 的同一条路）：`chess_item_9_92_e_a` … `_95_e_a`，`hideInShop: true`、`price: 0`、不可合并，只由对应协议源石发放。`data/items.json` 117 → 121 条、`data/effects.json` 363 → 367 条。
  - 本次没有 `.cache/gamedata`（也没有网络），`build-data` 跑不起来，所以**没有**重新生成那两个文件，而是用脚本按 `buildItems()` / `buildEffects()` 里**逐字相同**的那段代码就地补条目，并先断言既有的两条自制装备（幽魂 / 恶魔之契）能被这段代码**逐字节复现**——复现通过才写盘，因此补进去的形状与 `build-data` 会产生的完全一致。
- 机制：八张卡全部是战斗脚本（`server/sim/content/hexcards/batch15a.js` 四张、`batch15b.js` 四张），同一个 `hexHooks(battle)` 契约；`server/sim/content/hextech.js` 里加 import、`BATTLE_SPEC_KEYS` 八个 key、`HEX_SCRIPT_KEYS` 映射与 `installHexCards` 的八个 install 调用。
- 口径（脚本文件里都标了 `[ASSUMED]`，要点）：
  - 残光 = 装备者普攻计数 x：伤害 ×(1 + 30%·x)；每次攻击先按**触发前**的 x 掷 4x% 自伤（自身攻击力一击、走正常减伤），触发后 x 归零。
  - 玻璃大炮 = 己方干员造成伤害 ×1.5、最大生命 ×0.8。
  - 身负重担 = 按被打敌人身上的**不同负面状态种类数** n 给 +400%·n（同一种叠多次只算一个）。
  - 破伞 = 被击中时 30% 免掉这一击（`dmg.cancel`）并回敬「此次伤害值 ×2」的法术伤害；反击带标记不会自触发。
  - 加护 = 装备者受到**与自身普攻类型相同**的伤害时 ×0.4。
  - 万物归虚 = 备战期那半边在 `server/match/hextech.js applyVoidReturnLayers`（抽到即清空该玩家整备区的干员，把人数写进 ref 的 `params.voidLayers`；装备时再走一次），战斗半边按层给 +20% 攻击力与每层 −30 点固定受伤。
  - 尸山 = 战斗开始 `retreat(permanent: true)` 其他所有己方干员（= 不可重部署），每杀 1 人叠 20% 攻/防/血、+1 阻挡、+0.3 技力回复、+5 法抗，并每秒回 3% 最大生命。
  - 旧日之力 = 造成伤害 ×1.4，技能技力消耗 ×1.2（写 `sk.spCostMul`）。
- 测试：新增 `test/content/hexcards-15a.test.js`（10 条）与 `hexcards-15b.test.js`（10 条），跑真实 sim（生效 / 无卡与无装备边界 / 随机掷骰用固定 rng 而不是碰运气）；`test/match/hextech.test.js` 加 3 条：八张卡的集成门禁（record → `BATTLE_SPEC_KEYS` → `HEX_SCRIPT_KEYS`）、四张装备卡发的装备在 `data/items.json` 里且不出售、万物归虚的备战期半边（抽到即清空整备区并把人数写进 ref）。合计 47 条 match 门禁 + 20 条卡脚本全绿；`test/sim/browser-data.test.js` 5 条全绿（浏览器模拟数据清单含 hextech，不会重演 0.19.4 那个「敌方卡不生效」的漏清单 bug）。

### 新：后台把一个人踢出房间（`POST /api/admin/rooms/kick`）

- 业主 2026-10-19：「给服务器后台加个把人踢出房间的功能」。房主本来有 `room.kick`，但**只在备战期、且只能踢自己的房客**；运维盯着一间出问题的房时手里其实没有杠杆 —— 能做的只有封 IP（更宽、更持久，等于把人赶出整个服务器）或重启进程（会结束所有对局）。所以补的是最窄的那一个：**把这一个人从这一间房移出去**。
- 服务端：`server/lobby.js` 新增 `Lobby.operatorKick({ code, playerId })`。它**不新造任何路径** —— 走的是每次正常离开都走的同一个 `removeMember`（离开 / 宽限超时 / 重连过期的唯一出口），所以对被踢的人来说与他自己点「离开」完全相同：座位释放（对局中则标为已离开，`match.onLeave` 照常跑，其余人继续打完）、一条 `room.closed {reason:'kicked'}`（在线则立刻，离线则在下次恢复时连战果回放一起），房主被踢时走同一条 `migrateHost` 顺延。**不封禁**：同一个身份可以用房间号加回来。
- 管理面：`server/admin.js` 新增 `AdminService.kickFromRoom`，`server/http/routes.js` 新增 `POST /api/admin/rooms/kick`（方法门、`Bearer` 口令、`no-store`、锁定期全部沿用既有那套；没有 `ADMIN_SECRET` 时与其他管理路径一样是 **404**）。错误靠状态码加一句人话分开：400 缺字段、404 没有这间房、409 这人不在房里 / 是 AI 座位 / 已经离开、503 管理面关着。房号大小写不敏感。每次成功的移出都进管理后台日志（`warn`：「把 X 踢出房间 K7Q2（对局进行中）」）。
- 面板：`public/admin/` 的「活跃房间」表里，每个真人座位与观战席旁边一颗「移出」。按钮自带房间号与 `playerId`（服务端复核：2 秒轮询之间椅子换了人，踢不到接盘的人），AI 座位与空位没有按钮；**必须先过确认框**，对局中的确认文案直接写明「等于他中途退出，其余人继续打完」，掉线（宽限期内）的人则写明「他下次打开页面才会看到」。说明文字点明**移出 ≠ 封禁** —— 这两件事在面板里紧挨着，而后果完全不同。
- `GET /api/admin/rooms` 的座位新增 `left`（真的已经离开了这一局，只是对局还没结束）：面板据此不画那颗按了只会得到 `BAD_TARGET` 的按钮。
- 一处刻意的取舍：房间的队列里**已经排着别的活**（对局跑在独立比赛进程，`SP_MATCH_HOST=worker`，或上一个事件还没跑完）时，移出动作排在它们后面，应答带 `deferred: true`，面板如实说「已请求」而不是「已经移出」；队列空闲时同步执行，应答就是结果，不拿「已请求」搪塞。
- 测试：新增 `test/admin-kick.test.js`（14 条：真服务器 + StubMatch 上的备战期 / 对局中 / 房主顺延 / 观战席 / 最后一人被移出后房间回收 / 掉线的人 / 四种拒绝且房间毫发无损 / 房号大小写 / 方法门与 404 / 日志，外加假 lobby 上钉 `operatorKick` 自己的队列决定：空闲即同步、排队时 `deferred`、排到队尾时房间已销毁则不动座位）与 `test/admin-kick-panel.test.js`（13 条，真面板代码对 DOM stand-in：按钮长在谁旁边、离线与离开态、确认框取消就不发请求、请求体、三种确认文案、失败照抄服务端的理由、中英双语文案、说明文字不含 Markdown 记号）。

### 修：最终攻势休整期的视角在「boss 半场 ↔ 道中」之间来回跳（业主 2026-10-19）

- 业主原话：「之前修的 boss 地图问题没有解决妥善。现在会在视角会跳来跳去」。0.19.3 修过两次（「休整期取景换套时镜头瞬时到位」与「配对缺失时不退回道中」），症状仍在 —— 因为那两次修的是**镜头**，而这次的根子在**客户端物化的那一份 `m.public`**。
- 根因：`public/js/matchDelta.js` 的 `clonePublic`（FULL 帧 → 客户端状态）对顶层数组只做一层浅拷贝（`v.map(x => ({ ...x }))`）。`m.public.bossPairs` 是**嵌套数组** `[[p_0,p_1],[p_2,p_3]]`，于是每一对都被摊成普通对象 `{ 0: p_0, 1: p_1 }`，`Array.isArray(group)` 变成 false。凡是读配对的消费者一起失灵：`prepCamera` 认为「配对里没有我」→ 退回道中取景；`deployFieldOf` 返回 `normal` → 摆位合法性校验的是**道中**的格子；`teamFrameIds` → 队伍绿框消失。服务端一直是对的（FULL 帧线上确实是嵌套数组），所以 Node 测试全绿、只有真浏览器里出问题。
- 为什么是「跳来跳去」而不是「一直不对」：状态坏掉后，两条取景 effect 对同一份状态给出**不同**答案 —— 取景键 / 一致性兜底那条走带「上次半场」兜底的 `prepCamera`（答 bossPrep:R），商店折叠那条走 `foldCamera`（当时没有这个兜底，答 prep:L）。两条 effect 每帧互相纠正，镜头就在两个取景之间来回飞。实测（6 人房真实帧流回放）：修复前一场 72 次取景冲突，修复后 0。
- 修法两半，缺一不可：
  1. `matchDelta.js` 的 `clonePublic` 换成按值深拷贝（`copyValue`，限深 4：一张视图最深的只有 `bossPairs` 与行内的 `bonds` / `fields`）。数组仍是数组、对象仍是对象，`undefined` 按 JSON 规则丢弃，也不再与线上帧共享引用。
  2. 「上次的半场」这条兜底补齐到所有取景路径：`foldCamera` 与 `deployFieldOf` 也收 `fallbackSide`，`screens/game.js` 把同一个 `bossSideRef.current` 交给它们（`bossSideRef` 的声明上移到 `deployField` 之前）。取景、折叠、摆位合法性三方从此同源，不会再互相纠正。
- 测试：新增 `test/match/public-delta.test.js`（7 条：FULL 帧嵌套数组形状、不与线上帧共享引用、三个消费者都还认得出配对、两条取景路径不再打架、配对缺席时两条路径都沿用上次半场、接线断言、6 人房端到端）。真实浏览器验证（Edge + 从真实对局抓下来的 FULL 帧）：修复前六个人全是 `prep` / `deploy normal` / 不上绿框；修复后全员 `bossPrep:L|R` / `bossL|bossR` / 两两成框。`test/ui/gameLogic.test.js` 等既有套件的红绿条数与改动前逐一相同（那几条红是既有的地图 rect 期望值，与本次无关）。

## 0.19.4 — 2026-10-19

**协议源石：第三回合多一次抽取、十张新的我方协议源石；排行榜开启（只开战绩、不开账号，默认「全部等级」合并榜前 50）；修复浏览器模拟数据清单漏了 `hextech`、导致所有敌方协议源石（隐匿 / 回响 / 铁壁…）在实机不生效。** 上游本体仍是 **0.3.0**；`UPSTREAM_VERSION`（`'0.3.0'`）、`PROTOCOL_VERSION`（`2`）、`MOD_API_VERSION`（`1`）都没动；发行 tag 是 `v0.19.4-0.3.0`。

### 修：敌方协议源石在浏览器模拟的战斗里不生效（隐匿 / 回响 / 铁壁…）

- 业主报「敌方协议：隐匿不生效」。根因不在卡片脚本：`public/js/battle/simLoader.js` 自己留了一份 `SIM_DATA_FILES`，**没有 'hextech'**；0.3.0 把 `loadBrowserSim` 从 `runner.js` 挪进 `simLoader.js` 时带 `hextech` 的那份清单没跟着搬，两份清单从此各走各的。
- 浏览器跑的那份战斗因此拿不到 `gameData().hextech`，`installEnemyVerbs` 按 id 查表查不到就 `continue` —— **所有敌方 verb 卡**（隐匿 / 回响 / 破甲弹 / 铁壁 / 腐蚀领域 / 嗜血 / 狂化 / 亡语 / 军旗 / 淬毒）在浏览器模拟里静默失效，只有 `mods` 卡正常（它们走 spawn list、不查表）。Node 测试一直读磁盘，所以全绿。这与 2026-10-11 报过的「回响不生效」「隐匿也不生效」同源。
- 修法：清单只留一份 —— `simLoader.js` 补上 `'hextech'`，`runner.js` 改为 `export { loadBrowserSim, SIM_DATA_FILES } from './simLoader.js'`。`test/sim/browser-data.test.js` 改读 `simLoader.js`，并新增「runner 与 loader 导出同一个数组」的回归断言。真实浏览器验证：两份清单同一数组、含 `hextech`、`/data/hextech.json` 200（100 玩家卡 / 23 张 verb）。

### 新：十张我方协议源石（业主 2026-10-19 给的卡面与数值）

- 业主原话（逐字抄进 `tools/hextech/roster.mjs` 的批次注释与各卡 `desc`）：「新增我方协议：你摸不到3阶：释放技能时免疫伤害。珠光护手3阶：你的技能有30%暴击几率造成200%伤害。物法皆修3阶：干员每次攻击回复1技力，技能每造成一次伤害攻击力+10%（最高300%）。量子计算3阶：每10秒对全场敌人造成场上攻击力最高干员300%攻击力的物理伤害。施加30减速3s，并给干员回复20%生命值。踢踏舞3阶：干员每次攻击提升7攻击速度（2s不攻击后失效）；终极刷新3阶：在施放技能后再次释放一次（cd30s）；不祥契约：基于已损失生命值，获得攻击力（最高+150%）和吸血（40%）。攻击会消耗你的5%当前生命值。蛋白粉奶昔3阶：每有100生命值增加10点防御力0.1点法抗；冰霜幽灵1阶：每12秒，束缚全场敌人3s。重量级打击手1阶：你的攻击造成相当于10%最大生命值的额外物理伤害。」
- 数据：玩家卡 90 → **100**（不祥契约业主没写阶位，先按 **3 阶**，要改一行即可）；`data/hextech.json` 由 `node tools/build-hextech.mjs` 重生成；`public/i18n/en.json` 补 10 组名称+描述。
- 机制：十张卡全部是战斗脚本（没有准备阶段的一半），新文件 `server/sim/content/hexcards/batch14a.js`（你摸不到 / 珠光护手 / 物法皆修 / 量子计算 / 冰霜幽灵）与 `batch14b.js`（踢踏舞 / 终极刷新 / 不祥契约 / 蛋白粉奶昔 / 重量级打击手）。`server/sim/content/hextech.js` 里加 import、`BATTLE_SPEC_KEYS` 十个 key、`HEX_SCRIPT_KEYS`（由函数内常量提为导出，便于测试钉集成）与 `installHexCards` 的十个 install 调用。
- 口径（脚本文件里都标了 `[ASSUMED]`，要点）：
  - 你摸不到 = skillStart→skillEnd 窗口内免疫伤害（瞬时/充能技能窗口为 0，这类技能拿不到持续免疫）。
  - 珠光护手 = 每个技能伤害实例独立掷 30%，命中时最终伤害 ×2（引擎没有暴击概念，按 200% 最终伤害实现）。
  - 物法皆修 = 每次攻击 +1 技力（持续技能期间的技力被引擎规则锁住时拿不到）；技能每命中一次 +10% 攻击力、30 层封顶。
  - 量子计算 = 每个持有者一个 10s 周期：用其自己场上攻击力最高干员 300% 攻击力打全场活敌（不可闪避）、30% 减速 3s、再给自己在场干员回复 20% 最大生命。
  - 踢踏舞 = 每次攻击一条独立的 +7 攻速、2s 实例（读数 = 2s 内攻击次数 × 7，停手 2s 全失效）。
  - 终极刷新 = 技能结束后下一 tick 免费重放同一技能，同一干员 30s 冷却（不耗技力/充能）。
  - 不祥契约 = 每 tick 按缺失生命比例给攻击力（线性、上限 +150%）；对敌造成伤害的 40% 回血；每次攻击 `loseHp` 当前生命 5%。
  - 蛋白粉奶昔 = 每 100 点有效最大生命 +10 防御力、+0.1 法抗（向下取整，生命上限变化即重算）。
  - 冰霜幽灵 = 每 12s 对全场活敌 `bind` 3s；重量级打击手 = 每次普攻额外一次独立物理伤害 = 自身最大生命 10%。
- 测试：新增 `test/content/hexcards-14a.test.js`（15 条）与 `hexcards-14b.test.js`（18 条），全部跑真实 sim（生效 / 无卡与联防边界 / 不递归）；`test/content/hextech.test.js` 加一条集成门禁：十张卡的 record 带 key、key 在 `BATTLE_SPEC_KEYS` 里、id 在 `HEX_SCRIPT_KEYS` 里映射到同一个 key，并钉住两张 1 阶卡的原文。四套合计 121 pass / 0 fail；eslint 仅既有 warning、tsc 干净。

### 新：第三回合再加一次协议源石（抽取节奏改成 1 / 3 / 6 / 11）

- 业主 2026-10-19（「在第三回合加一次选择协议源石」）：`tools/hextech/roster.mjs` 的 `FORMAT.rounds` 由 `[1, 6, 11]` 改成 `[1, 3, 6, 11]`，`shared/hextech.js` 的 `HEX_ROUNDS` 同步（客户端只读 `data/hextech.json` 的 `format.rounds`，无需另改）。
- 效果：每名玩家每局多一次「3 选 1 + 1 次刷新」；**敌方也按既有规则每次抽取 +1 张**（`enemyPerDraw: 1`），整局敌方源石从 3 张变 **4 张**，难度会略微上升——若只想加玩家侧、敌方仍保持 3 张，需要另加一个按回合的开关（本次没做）。
- 9 回合的单人标准局从「R1 / R6 两次」变成「R1 / R3 / R6 三次」。
- 测试：`test/match/hextech.test.js` 的抽取回合遍历、敌方张数（3→4）与 9 回合单人局断言（2→3）同步。

### 新：只开战绩、不开账号（`SP_RECORDS=1`），排行榜不再要求登录

- 业主 2026-10-19（「n18 排行榜在哪」）：排行榜 UI 与 `records.board` 早已在 0.19.3 里，但线上 `SP_ACCOUNTS` 没开（没有战绩文件 ⇒ 标签显示「排行榜不可用」）。而客户端**没有登录界面**，直接 `SP_ACCOUNTS=1` 会让所有新 `hello` 收到 `AUTH_REQUIRED` —— 等于把玩家挡在门外，所以不能只改环境变量。
- 新增 **`SP_RECORDS=1`**：只构造 `MatchRecords`，`Network` 收到的 accounts 仍是 `null`（握手逐字节不变）；账号开着时战绩仍默认开（旧语义）。`server/index.js` 启动日志会点名 `[records] enabled (SP_RECORDS, accounts off)` 与 journal 路径。
- 排行榜页面默认改**「全部等级」合并榜**（业主 2026-10-19「显示所有等级。只显示前50」）：`records.board` 的 `level` 可为 `'all'`，服务端每名真人只留最好的一条（等级高优先，再胜/回合/时间），按等级高→低排序，行里带等级；最多返回 **50** 条（`BOARD_SIZE` 也是 50）。单档 0–18 仍可查。
- `docs/RECORDS.md` §2/§7 写清两种开关与「为什么不能只开 SP_ACCOUNTS」；新增 `test/records-only.test.js` 两条：无 auth 的 `hello` 仍拿 welcome、`records.board` 能应答空榜。
- 线上启用按 `05-部署/下一次发布清单-排行榜.md`：设 `SP_RECORDS=1`（**不要** `SP_ACCOUNTS`）后重启/蓝绿；n18 榜只从启用后的完整结算开始累积，不能补历史。

## 0.19.3 — 2026-10-18

**协议等级 1–18 与按级分榜、房间/大厅的交互收口、WebSocket 压缩、工坊合并 JSON 的 br/gzip、后台网络面板，以及底栏/协议源石的重做。** 上游游戏本体仍是 **0.3.0**；
`APP_VERSION` 由 `0.19.2` 抬到 `0.19.3`（`CACHE_NAME` 认这个数，旧缓存自然换名）。`UPSTREAM_VERSION`（`'0.3.0'`）、
`PROTOCOL_VERSION`（`2`）、`MOD_API_VERSION`（`1`）**都没动**：没有改推送帧的形状，**不需要 `golden:update`**。
发行 tag 是 `v0.19.3-0.3.0`。

### 修：装了包的服务器上 `/data/assets.json` 的美术 URL 不带内容哈希（素材无法长缓存）

- 业主 2026-10-18 报「游戏很卡」。实测线上：HTTP 出向 **2.14 Mbps**（买的 5 Mbps），96 分钟 **273 495 个响应、5.38 GB**，其中 assets **3.23 GB** + audio **1.82 GB**（94 %），assets 的 **38 % 请求（51 768 次）是全量重传**。WebSocket 只占 **0.07 Mbps**（压缩省 **90.5 %**）——不是瓶颈。
- **根因不是索引**：`/healthz?traffic=1` 的 `assetHashes.views` 显示三份清单的视图全都生成好了（`assets.json` 2 146 840 B / 19 434 hashed / plain 0）。问题是**请求走不到那个视图**——`static.js` 里「工坊合并的 `/data/*.json`」分支排在「清单视图（`views`）」**之前**，装了包的服务器（线上 `modPacks: 2`）命中合并分支就 return，而合并体是**原始数据**，没经过内容哈希改写。于是 19 434 个 URL 全是裸路径。
- 字节数对得上：`local-assets` 硬盘 182 932 → 公网 213 585（差 30 653 = 1 703 × 18），`local-fx` 1 221 408 → 1 447 020（差 225 612 = 12 534 × 18，一个 hash 段 18 字节）；而 `assets` 1 797 028 → 1 799 266（差 2 238，与 19 434 × 18 = 349 812 差得极远）⇒ **一个 hash 都没加**。那两份没中招，只因没有包去改它们。
- 改法：合并分支里对三个美术清单（按**文件名**判，不按「包改没改过」判）再套一遍 `rewriteManifest`；索引不可用或合并体解析失败时照原样发（与 `assetViews.build` 同一兜底）。
- 验证（本地真服务器）：修前 `assets.json` 1 799 266 B / hashURLs **0**；修后 2 148 916 B / hashURLs **19 425**。新增两条测试钉住「合并过的美术清单带 hash」与「非美术清单一个字节不动」；`asset-index` 套件 7/6 → **9/4**。
- **这只是让缓存生效。** 带宽本身的账（素材 3.23 GB + 语音 1.82 GB 是否该走 CDN）是另一件事。

### 改：战损回收改为「每扣除 1 点目标生命值发 2 资金」

- 业主 2026-10-18：卡面从**按漏怪数发钱**改成**按实际扣血发钱**。旧：每漏 1 个敌人得 1 资金，联防失败且扣了目标生命值时漏 1 个得 2（上限 12）；新：每扣除 1 点目标生命值得 **2** 资金（每回合最多 **12**）。
- 效果从 `{ perLeak: 1, perLeakAfterLoss: 2, cap: 12 }` 改成 `{ perLpLoss: 2, cap: 12 }`，读 `ev.lpLoss`（`settle.js` 派发的「这一回合实际扣掉的目标生命值」）而不是数 `result.leaked`。两个理由：**联防的 leaker 只对被漏过援助的部分扣血**（按漏怪数会多付）；**协议等级的额外漏怪扣血**现在也算进去。
- 旧字段 `perLeak` / `perLeakAfterLoss` 的代码分支保留 —— 已安装的包若声明它仍然付钱，只是内置卡不再使用。
- `data/hextech.json` 由 `tools/build-hextech.mjs` 重新生成（生成器幂等，两次跑 SHA256 一致），没有手改。
- 测试重写 `test/content/hextech.test.js` 的这条：1/2/3 点血发 2/4/6、6 发 12（正好封顶）、9 发 12、0 与缺 `lpLoss` 发 0、**只漏怪不扣血现在发 0**（旧逻辑 9 个漏怪发 9）。

### 修：联防的一个场地打完时，视角转到还在打的场地

- 业主 2026-10-18：多个场地联防时，看着的那个打完了，视角**不会**切到还没打完的联防，一直停在已结束的战场上，直到整个阶段结束。
- 根因：`_fieldDone` 只把 `f.live = false`，然后 `_maybeFieldsDone` 等**所有**场地结束；而 `watchers` 是 `Map<pid, fieldId>`，13 个写入点没有一个处理「被看的场地结束了」，客户端 `b.end` 也只停战斗、从不挑下一个场地。
- 改法：新增 `MatchWatch._retargetWatchers(finished)` —— 优先回自己的场地，否则跟随的那个人所在的场地（item 56 的既有语义），否则第一个还在跑的。客户端跑战斗发 `b.start`（`watch` 按目标场重算，被移过去的人永远不是新场地的权威），服务器跑战斗发 `m.field` + snapshot。每次转移只做一次。
- **只对联防生效**（`RETARGET_FIELD_KINDS = { 'unite' }`）。初版按「共享型场地」放行 unite/boss/hidden，两个既有测试立刻变红：普通战斗的 `n:<pid>` 是每人独立场地（观战者被从它跟随的 p₁ 拖到 p₂），首领两个配对场共享血池、同生共死且禁止跨组观战（转移会让观战者错过它看的那个场的 `b.end`）。收窄后 `spectator` 3/0、`clientCombat` 26/0。
- 新增 `test/match/watch-retarget.test.js`（6 条）。

### 改：协议等级的收入惩罚改从第 8 回合起生效（业主：n18 经济惩罚太重）

- **问题**：收入惩罚是**绝对减**（`incomeDelta: -3` 就是每回合少 3 金），而开局是自走棋最脆弱的地方。Lv18 曾把第 1 回合的 4 金砍到 **1 金**（最便宜的棋子 2 金）—— 那不是「更难」，是开局就什么都做不了。Lv17/18 整局累计收入少 **31 %**（144 → 99 金）。
- **改法**：`PROTOCOL_LEVEL_INCOME_FREE_ROUNDS = 7`（`shared/protocolLevels.js`，业主定为「从第 8 回合开始减少钱」）。`GameData.income()` 只在 `round > 7` 时折 `incomeDelta`。表里的数值**一个都没动**。
- **效果**（真对局实测）：Lv18 的资金轨迹 `R1 4 · R2 5 · R3 6 · R4 7 · R5 8 · R6 9 · R7 10 | R8 8 · R9 9` —— 前 7 回合与不带等级**逐值相同**，第 8 回合从 11 掉到 8。每一级都比原来**不更重**。
- **为什么不改成百分比**：`-1` 档在 Lv10–13 只砍掉约 8 %，换成 −25 % 那种比例反而比现在更重。绝对值 + 豁免是唯一既修好开局、又让每一级都不更重的改法。
- **强度拆成两段**：前 7 回合由敌方数值 / 首领池 / 额外敌方协议源石承担，第 8 回合起再加入经济压力。
- **审计**：`server/match/audit.js` 那条「`income(r)` 必须等于 `min(3+r, 12)`」的判据加了 `!levelActive` 前置 —— 否则每个协议等级对局都会被审计判成违规。实测 lv0 与 lv18 各跑 9 回合，审计 221 / 198 项、违规 0。
- **测试**：`test/match/protocol-levels.test.js` 新增一条钉住豁免本身（前 7 回合逐值等于不带等级、第 8 回合起扣、永不为负、永不高于不带等级、每一级都不更重）；原来那条「level 12 pays one fund less」改成在**第 8 回合**断言。
- **文档**：`docs/design/match.md` 的协议等级节、`docs/BALANCE.md` §8 补了说明（那张实测表是豁免前量的，R12 与首领轮仍可比，R8 现在会松一点）。

### 改：WebSocket 压缩回到「上下文保持」，同一局的对局下行少 74 %

- **症状**：`WS_DEFLATE` 声明了 `serverNoContextTakeover: true` + `serverMaxWindowBits: 11` + `threshold: 1024`。前两项都是**向客户端提要求**（`ws` 对声明了更小窗口的 offer 回 400），而第三项在本档位下**根本不起作用**——`ws` 只在 `*_no_context_takeover` 模式里读 `threshold`。
- **代价**：增量帧上线后，`m.public` 的中位帧只有 **29 B**、p90 是 76 B，而阈值 1024 意味着**热流一帧都不压**；同时关掉上下文保持又让真正被压的大帧也失去"与上一帧的相似性"这笔收益。实测同一局（110 帧 PREP 混合流：100 个增量 delta + 10 个 `m.private`，载荷 24 057 B）：旧档 **10 938 B（2.2x）**，新档 **2 832 B（8.5x）**。
- **改法**（`server/http/websocket.js` `WS_DEFLATE`）：`threshold: 64`、`zlibDeflateOptions: { level: 3, memLevel: 3 }`、`concurrencyLimit: 32`，**上下文与窗口都不声明**（交给协商：上下文保持开、窗口用 ws 缺省）。顺带修 `transportPolicy`：包只声明 `level` 时不再把基线的 `memLevel` 悄悄丢回库缺省（那是一次没人点名的行为变化）。
- **内存这笔账**：之前"关掉上下文保持"的理由是省内存，实测**不成立**——贵的是**窗口**而不是上下文。每连接 zlib 状态（RSS 斜率，20 / 80 / 200 条活连接）：不声明窗口 ≈244 KB、`serverMaxWindowBits: 13` ≈133 KB、`11` ≈24 KB；而字节分别是 8.5x / 7.7x / 3.2x。真要压内存，就在 `pack.json.server.transport` 里声明 `serverMaxWindowBits: 13`（拿 90 % 的收益花 55 % 的内存）。
- `narrowDeflateOffer` 改为读**本部署真正声明的窗口**而不是一个常量：不声明窗口时它恒为 `false`（不存在"窄到 ws 接不了"的 offer，ws 自己会按客户端 offer 收敛）。
- `test/net-compression.test.js` 与 `test/ws-compression.test.js` 里那两条**本来就是红的**断言（"不声明任何服务端要求"、"threshold 是 64"）现在转绿——它们描述的正是这套配置，是代码走偏了而不是测试过时。
- 文档同步：`docs/history/0.2.6.md` 加了 `[REVISED 2026-10-18]` 段、`docs/NET-TUNING.md` 把那两行改成实测值并写明 `threshold` 在本档位下不起作用、`README.md` 的功能表同步。
- 不抬 `PROTOCOL_VERSION`：推送帧的形状与语义一个字没变，变的是线上字节数。

### 改：大厅「密钥加入」与两张浅色卡对调位置

- 业主 2026-10-18（截图圈出两处）。左列顶部现在放 **S.W.E.E.P.报告 · 干员调配** 两张浅色卡；右列（缺人同盟下方）现在放 **密钥加入**。
- `public/js/screens/lobby.js`：两处 JSX 对调；`.hub-right__plates` 改名 `.hub-plates`（它不再只属于右列），`public/css/screens/lobby.css` 同步（含窄屏媒体查询）。
- 验收：1600×900 实际进入大厅截图，两列互不重叠；`browser-syntax` 6/6、eslint 0 errors。

### 改：房间底栏重做（深灰斜切长条 / 暗红难度块 / 科技滑杆 / 斜切齿轮）

- 业主 2026-10-18（截图 + 风格单）。`public/css/screens/lobby.css` 的 `.rs-pill*` 与 `room.css` 的 `.rs-pill__lv` 重做，**只动样式**：
  - 底栏：深灰渐变长条 + 细高光描边 + 内阴影，左上 / 右下角标；`.rs-pill` 里有弹出的 `.rs-opts`，**不能**用 clip-path，所以用极小圆角 + 角标表达「微斜切」。
  - 难度块：按难度色做暗底（`color-mix` 带纯色 fallback），小斜切角、内发光、文字与图标发光；hover 提亮。
  - 协议等级滑杆：科技风小面板 + 细长凹槽轨道（内阴影）+ 发光橙色**矩形**滑块（WebKit / Firefox 两套伪元素）；右侧「关闭 / Lv.N」用分隔线单独成列。
  - 齿轮：深灰方形斜切按钮 + 浅灰图标，hover 微弱青光（用 `drop-shadow`，因为 `clip-path` 会把外阴影裁掉）。
  - 窄屏规则保留（≤900px 隐藏「协议等级」文字）。
- 验收：真实房间流程截图（1600×900、DPR 2，普通 / Lv.7 / 齿轮 hover 三态）；`browser-syntax` 6/6、`client-static` 仍是那 4 条既有失败、无新增。

### 改：协议等级滑块从「选择模拟协议」面板挪到房间底栏

- 业主 2026-10-18（截图：滑杆在面板里，要求「条移到外面来」）。房间底栏的难度胶囊旁新增一只袖珍滑杆：0 = 关闭、1–18 级，实时显示 `Lv.N`；**只有房主可拖**，拖动时先改本地值、停手 280ms 才发 `room.setLevel`（否则每拖一格一条消息、还会反复取消其他人的准备）；非房主只读显示。
- 「选择模拟协议」面板现在只负责换难度（离开终极模拟时服务端会把等级归零），不再自带滑杆。
- 窄屏（≤900px）隐藏「协议等级」文字标签，只留滑杆与数值；样式与底栏胶囊同高。
- 验收：真实建房流程截图（1600×900，终极模拟 + Lv.7）；`browser-syntax` 6/6、eslint 0 errors。

### 修：装了工坊包时，合并过的 /data 与 /i18n JSON 不压缩

- 业主 2026-10-18（「服务器网速是不是被限制了」）。诊断结论：代码、nginx 与内核 tc **都没有限速**；源站公网出口实测约 **5 Mbps**（4 并发合计 ≈660 KB/s），而 CDN 路径 ≈9.7 Mbps —— 瓶颈在**源站公网带宽**（云控制台里买的带宽），不是程序。实例网卡本身的上限是 200 Mbps（metadata `instance/max-netbw-egress`）。
- 但发现一个放大器：`server/http/static.js` 里工坊合并的 `/data/*.json`、`/i18n/*.json`、`/room-data/...` 三个 handler 手写 headers 直接 `res.end`，绕过了 `serveBuffer` 的 br/gzip 缓存。装了包时 `/data/chess.json`（1.9 MB，实测 brotli 后 **110 KB**，5.8%）与 `/data/assets.json`（1.8 MB）**原样**发出去，冷加载多传约 3.7 MB。
- 修复：三处改走 `serveBuffer`（br 优先、gzip 兜底、`Vary: Accept-Encoding`、ETag 带编码后缀、304 照旧）。新增 `test/http-merged-json-compression.test.js`（真实 static handler + 合成 merged map：br/gzip/identity/304）。
- 部署后预计：装了包的服务器首屏数据从 ~4 MB 降到 ~0.3–0.6 MB；5 Mbps 上从 ~6 s 降到 ~1 s。公网带宽本身仍需在云控制台处理（或把 `/data` 合并体也走 CDN）。

### 新：后台面板的数据显示加「网络」

- 业主 2026-10-18。`GET /api/admin/overview` 增加 `network` 块，读的是与 `/healthz?traffic=1` 同一个计数器（`server/http/traffic.js`）：
  - WebSocket：当前 / 累计连接、上下行**线上字节**（含帧头）、消息负载字节、消息数、压缩节省比例；
  - HTTP：响应数、字节、按类别（assets / audio / code / data / other）明细；
  - 「距上一次刷新」的速率（面板 2 秒一刷；第一次刷新显示累计，没有速率）。
- 面板概览新增两张卡：**网络 · WebSocket**（累计出站 + 出/入速率、消息/s、压缩省 %、当前连接）与 **网络 · HTTP**（累计字节 + 响应数 · 速率 · 运行时长；悬停看按类别明细）。中英文案都补齐。
- 接线：`AdminService` 新增 `traffic` 依赖；`server/index.js` 把 `createTrafficCounter()` 提前到 admin 之前创建再传进去（原来是建完 admin 才建，admin 拿不到）。
- 测试：`test/admin.test.js` 新用例（overview 的 network 字段 + 两次轮询后的累计增长与速率）；新增 `test/admin-panel-network.test.js`（服务端接线 + 页面两张卡的 id + 中英文字符串）。

### 改：大厅的「作战提示」小卡也去掉

- 业主 2026-10-18（截图：作战提示 02/21）。左侧栏那张轮播提示卡整个移除：`public/js/screens/lobby.js` 删掉 `TipsPanel`（连同 `FALLBACK_TIPS` 与 5 秒轮播）及只给它用的 `getConfig` import；`public/css/screens/lobby.css` 删掉 `.tips*` 规则与 `tip-in` 动画。
- 数据里的 `config.tips` 保留：「玩法说明」（guide）的空页仍读同一份官方 loading tips，只是大厅不再展示这张卡。

### 改：大厅顶栏的「助战」按钮也去掉

- 业主 2026-10-18（接续房间顶栏那次）。大厅顶栏（延迟胶囊旁边）那个「助战」入口去掉；助战本身没动：对局简报（briefing）里的入口还在，选拔与发放逻辑一字未改。
- `public/js/screens/lobby.js`：删掉 `<SupportButton from="lobby">` 与对应 import（大厅不再引用它）。

### 改：协议源石界面视觉重制（赛博朋克 / 磨砂玻璃）

- 业主 2026-10-18（截图 + 风格单）。**只动视觉**：规则、牌序、双次点击、敌方源石条都没变；**左侧玩家面板按你的要求原样保留**。
  - **卡牌**：磨砂玻璃底板（`backdrop-filter: blur`）+ 发光斜切倒角（新增 `.hxcard__bevel` 层，左上金色高光、右下青色高光）；悬停一圈荧光青外发光；名称加大加粗；阶位标签改成斜切科技签；描述底下加深色半透明遮罩（压在阶位点阵上也能读）。
  - **色彩**：荧光青 `#00ffff` 作主发光色（边框 / 悬停 / 环境光），金黄 `#ffd700` 保留为强调色与阶位/稀有度标识。
  - **顶部与全局**：环境光 + 缓慢漂移的粒子 + 扫描线（新增 `.hxov__ambient` 层）；标题做轻微故障（glitch）切片；刷新按钮加一圈旋转流光边（`@property` 角度动画，不支持时退化为静止的青金渐变边）；顶部加 HUD 分隔线与角标。
  - 所有新动画在 `prefers-reduced-motion` 下关闭。
- 改动：`public/js/ui/hexOverlay.js`（环境层、glitch 标题、倒角层）、`public/css/screens/game-panels.css`（末尾新增视觉层；原有 `.has-tier` 背景长写规则与 ARMED 规则保持不动）。新增 `test/ui/hex-restyle.test.js` 钉住这套视觉契约（选择器 / 关键属性 / 减少动态 / 无 `:has`）。
- 验收截图：1600×900 / 1280×720 / 960×540 三档（无溢出）；`hextechDraft` 10/10、`hextechArmedFace` 3/3、`hextechTierArt` 6/6、`hex-restyle` 4/4、`browser-syntax` 6/6。
- **修复（同日）**：阶位点阵被滤镜糊掉 —— 卡牌的磨砂只该作用在卡片**背后**，那一轮却在点阵上的 scrim 也加了 `backdrop-filter: blur(1.6px)`。现在 scrim 只做上下压暗（`backdrop-filter: none`），点阵按原图（1385×1093 级别）降采样显示，圆点是干净的；`hex-restyle` 测试新增断言钉住「点阵层不许有 backdrop-filter」。
- **选中（已选中、待确认）**：没被选中的卡迅速褪色（`saturate(.2)` ≈ 饱和度 −80%）、透明度 30%、退回 `scale(.95)`；选中那张的点阵做一次「由中心向外亮起」的波 —— 一层高亮阶位图用圆形 `clip-path` 展开，外加一圈青色波前（独立的兄弟层，避免被波本身的裁切切掉）。
- **确认（二次点击）**：卡面先被数据流层盖住（等宽乱码 + 扫描线），随后整张卡被吸向屏幕中心（按左/中/右三个方向）、放大变亮模糊消失，整个协议源石界面轻微震动；动画 620ms **放完才发选牌请求**（否则服务器回包会把卡牌提前换成已选状态、动画只播一个开头），回包到达或 1.5 秒兜底后收掉动画状态。
- 以上动画同样在 `prefers-reduced-motion` 下关闭；`test/ui/hex-restyle.test.js` 扩到 4 条，钉住「未选中褪色参数 / 点阵波与波前环 / 确认动画时序 / 减少动态」。

### 改：房间模组的勾选会记住了

- 业主 2026-10-18（「本房间使用的模组」每次都要重复勾选）。勾选是**偏好**而不是房间状态：
  - `public/js/roomMods.js`：勾选写进 `localStorage`（`sp.pref.roomMods.selected`），每次 `welcome` 按这台服务器**实际声明**的包过滤后重新套用（不存在的包丢掉、绝不发出去）；进房、断线、刷新页面、换房间都不再清空。
  - `public/js/main.js`：`welcome` 时直接用模块里恢复的选择（不再用「同一套 mods 才保留」）；进房时那条清空逻辑删掉。
  - 「清空」仍是显式的：清空后记住的就是空列表。纯安装（服务器没有工坊包）不发 `modIds`，偏好留着，下次连到有包的服务器再套用。
- 新增 `test/ui/room-mods-remember.test.js`（重连/刷新/换房保留并按目录过滤；纯安装不发 `modIds` 且偏好保留）。

### 新：服务器满员时，外面的人能看到「服务器已满（n/上限）」

- 业主 2026-10-18（连接上限 50 满了之后别人进来没有提示）。浏览器拿不到 WebSocket 升级失败的 HTTP 503 正文（只报 1006），所以：
  - `GET /healthz` 增加 `maxConnections`（有效上限；`sockets` 本来就有）；
  - 客户端 `Net` 在非主动断线后排一次 `GET /healthz`（纯函数 `serverFullFrom`），`sockets >= maxConnections` ⇒ 状态快照带 `full: { connections, maxConnections }`；
  - 标题屏的连接状态与全局连接横幅显示「服务器已满（50/50），请稍后再试」，自动退避重试照旧（横幅的「立即重连」仍可用），连上 / 收到 welcome 即清空。
- 上限本身没改，仍由运营面板 / `SP_MAX_CONNECTIONS` 决定。新增 `test/server-full.test.js`（/healthz 两格 + 满员后第二个升级 503）与 `test/ui/server-full.test.js`（判定纯函数 + 接线）。

### 改：掉线 5 分钟即踢出（所有模式，删除独立模拟 24 小时重连窗口）

- 业主 2026-10-18：掉线的人 5 分钟就踢。`server/net.js` 的 `reconnectWindowMs` 10 分钟 → **5 分钟**；删掉独立模拟专用的重连扩展（`soloReconnectWindowMs` 选项、`SP_SOLO_RECONNECT_MS`、`soloResumeWindowMs()`、`SOLO_RECONNECT_FALLBACK_SEC`，以及 `server/lobby.js` 每次断线单独延长窗口的那一行）。同盟 / 独立模拟现在同一个窗口，超时即 `onExpire` → 移除座位（对局里按 `onLeave('abandoned')`）。
- 房间未开局时的 60 秒 `lobbyGraceMs` 不变（本来就比 5 分钟短）。
- 文档同步：README / PLAYING / DEPLOY / META / NET-TUNING / docs/design/network.md（官方 `config.constants.singleReconnectTime` 仍留在数据里，只是不再当重连窗口）；`test/docs-consistency` 的重连断言、`test/lobby.test.js` 的独立模拟重连用例改成「单一窗口」用例（2/2 通过）。
- 部署提醒：如果 `/etc/stronghold.env` 里显式设过旧的独立重连变量，删掉（现在不再读取）。

### 改：房间顶栏去掉「助战」入口

- 业主 2026-10-18：房间顶栏（干员调配旁边）那个「助战」按钮去掉。助战本身没动：对局简报（briefing）里的入口还在，选拔与发放逻辑一字未改。
- `public/js/screens/room.js`：删掉 `<SupportButton from="room">` 与对应 import（房间界面不再引用它）。

### 改：协议等级 13–18 量过一轮、整张表调成单调曲线

- **测量**：`tools/balance.mjs` 新增 `--level N`（把等级折进敌方 mods / 收入 / 首领池，与真对局同一个 fold）与 `--level` 的 bot 模式支持；ABYSS 多排 11–18 级各跑 R8/R12（3 场 × 4 块 competent 板）+ R14 首领轮。方法与数字记在 `docs/BALANCE.md` §8。
- **调平**（消除「12 比 13 难」「17 比 16 轻」这类暗坑）：12 级去掉每波 +1；额外敌方源石铺成 13/14/15=1、16/17=2、18=3；首领池铺成 13/14=1.10、15/16=1.20、17=1.30、18=1.50；深潜区收入惩罚单调（13=−1、14–16=−2、17/18=−3）；18 级每波 +1 保留为终局尖峰。
- **结果**（multi ABYSS，R8 每板漏怪 / R12 每板漏怪 / R12 perfect）：L11 9.8/7.6/50% → L12 10.0/8.1/50% → L13 11.3/9.3/33% → L14 11.9/10.9/33% → L15 12.4/11.4/25% → L16 12.8/13.1/17% → L17 13.5/14.3/17% → L18 23.3/23.1/17%；首领轮 L18 血池 ×1.5、胜利 33%（L0 67%）。
- **不再标实验**：13–18 去掉 `experimental`；`test/match/protocol-levels.test.js` 改钉「每一轴都不回头」的不变量（含综合压力代理）。
- **仍未做**：人手实测；L18 若过狠先动 18 的 `countAdd`。

### 新：协议等级 1–18（只叠加在终极模拟上）

- **决定**（业主 2026-10-18）：加一条 1–18 的额外难度等级，**只在最高难度（终极模拟）能开启**；战绩按级分；匹配严格同级；这一轮先出框架（1–12 调过，13–18 标实验）。
- **实现**：新增 `shared/protocolLevels.js`（18 行手写数值表 + 纯函数）。`0` = 关闭，其它难度服务端归一化为 0 ⇒ 引擎逐字节不变、golden 不移动。每级只动 1–2 个可感知量：1–6 敌方生命/攻击；7–12 追加防御/法抗、漏怪 LP、每波数量、收入；13–18 首领池、额外敌方协议源石（数据已留）、收入惩罚。
- **落点**：`GameData.protocolLevel / protocolLevelMods`（收入、首领池）；`server/match/hextech.js` 的 `matchEnemyMods`（敌方协议源石 + 等级折成同一份 spawn mods，战斗与预览同一个 fold）；`settle.js` 漏怪损失；`room.create.level` / `room.setLevel` / `room.state.level`（>0 才带）；`m.result.protocolLevel` → 战绩 `level`；`server/matchmaking.js` 严格按 (难度, 等级) 成房。
- **界面**：大厅「选择模拟协议」在终极模拟下多一个 0–18 滑杆（0=关闭，显示该级倍率与是否实验档）；房间难度旁显示 `Lv.N`，房主可在房间的协议面板里改（服务端只允许 ABYSS 开）。
- **测试**：新增 `test/match/protocol-levels.test.js` 5 条（表/归一化/0 级不变/折入/接线）；`test/match/hextech.test.js` 43/43；`browser-syntax`、`client-imports` 通过；`i18n check --all --strict` 0 errors。
- **额外敌方协议源石（已补齐）**：13/15/16/18 级在开局从敌方名册按本局 `rngHex` 抽 1/1/2/3 张直接发给敌方（跳过已有、确定性；等级关闭时 0，不改变任何默认局）。
- **按级分榜（已补齐）**：`MatchRecords.board({difficulty, level, limit})` 每 (难度, 等级) 一张榜，每名真人取「胜 > 回合多 > 更早」的最好一局、封顶 50，装载时从 journal 重建且公开面不含 `playerId`；C2S `records.board` + 客户端「统计 → 排行榜」页按难度/等级筛选（**新增** `test/match-records-board.test.js` 与额外敌方源石用例）。
- **仍未做**：13–18 的数值（`experimental` 档）与扫级平衡脚本。

### 改：局内聊天常态开启、可隐藏；边框与排版优化

- **决定**（业主 2026-10-18）：「常态开启可隐藏，然后再优化下边框」。
- **形态**：局内聊天默认展开，右上角「收起」或角落 💬 都可开关，选择记在本机（`sp.pref.gameChatOpen`）；收起状态下有新消息时 💬 右上角亮红点。订阅仍然只有 `screens/chat.js` 一处（红点走 `onMessage` 回调，不再多一个 `net.on`），面板继续常驻挂载 —— 消息不丢这条不变量没动。
- **紧凑化**：局内形态只有「聊天」标题 + 收起按钮（不再复用房间的 micro 说明），快捷短语收成一行横向滚动。实测面板 300×279（原 240×378）：消息区 142px（原 117px），快捷短语 1 行 28px（原 4 行 113px）。
- **边框优化**：局内那一层单独换边框——更细的薄荷线、收小的折角、圆角、毛玻璃底与内高光，压在战场上不抢画面；房间屏的聊天面板一字未动。
- **顺带修 P0**：消息行从 flex 改回行内流（名字 + 正文），240px 宽时长文本不再被压成「一列一个字」（业主截图里的那个）。
- **测试**：新增 `test/ui/chatPanel.test.js` 5 条；`test/ui/chatPanelMount.test.js` 的「常驻挂载 + 唯一订阅」不变量保留；`i18n check --all --strict` 0 errors。

### 改：进房间自动补齐模组（不自动准备）

- **决定**（业主 2026-10-18）：「补齐mod文件按钮不明显」→ 直接自动补齐；同时明确「不自动准备」。
- **做法**：新增 `public/js/mods/autoFill.js` —— `shouldAutoFill` 是纯判据（核对结论说缺件、当前没有在下载、**每个 digest 只自动尝试一次**、用户取消过的 digest 不再自动、房间点名了本服务器没有的包不自动）。房间面板一拿到 `planAlignment` 的结论就自己开始下载；`planAlignment` 新增 `missingBytes`（进度行显示「文件数 + MB」，以前只有一个文件数）。下载全程可见：进度条 + 「正在自动补齐模组 {done}/{total}（{mb} / {totalMb} MB）」+「取消自动补齐」（取消按 digest 记住），失败留「补齐失败，可重试」与手动「补齐模组」/「重试」。页脚状态行也补了两种可见文案（「正在核对本房间的模组文件…」/「本机缺 {n} 个模组文件，补齐后才能准备就绪」）——不再只靠 `title` tooltip（手机上没有 hover）。
- **边界**：补齐成功**不会**自动点准备就绪（业主口径），只让按钮恢复可点；`alignRoom` 原有的取消通道（`AbortSignal`）接进了面板，摘要一变（房主改集合）或离开房间就中止旧下载。伺服器端一字未改，无 golden、无协议。
- **测试**：新增 `test/mods/autoFill.test.js`（5 条：判据各分支、digest 记忆、未知包不自动、`planAlignment.missingBytes`、面板接线与「不自动准备」）；`node tools/i18n.mjs check --all --strict` 0 errors（四包文案已补齐）。

### 修：标题界面的「导入素材包」在不能导入的页面上隐藏

- **症状**（业主 2026-10-18）：线上是 http，「导入素材包」按钮下面永远挂着一句「导入需要 HTTPS 或 localhost」—— 按钮点了也做不了事，不如不画。
- **修**：`ui/assetImport.js` 新增 `importButtonShown(support = importSupport())`（判据仍然是 `assetCache.js` 的 `importSupport()`：安全上下文 + Service Worker + Cache Storage + SubtleCrypto 四件套）；`AssetImportButton` 在 `!support.ok` 时直接 `return null`，同时删掉弹窗里那条永远到不了的「不能导入」分支与按钮下那句 hint。HTTPS / localhost 上按钮与提示原样恢复。
- **验证**：新增 `test/ui/assetImport.test.js`（3 条：`importSupport` 的 insecure / unsupported / ok、`importButtonShown` 对四种输入、以及组件源码里那条守卫在且旧文案与旧分支已消失）。纯客户端改动，无 golden、无协议、无推送帧变化。

### 修：可露希尔大降价（`hex_bigdiscount`）只免费了第一次

- **症状**（业主 2026-10-18）：「可露希尔大降价只免费第一次，刷新后都不免费」—— 拿到卡时那间商店的干员/装备确实是 0 费，刷新一次之后新商店又都要钱。
- **原因**：卡面「购买干员与装备免费」此前被实现成「把**当前这间商店**的槽位标成 free」（`effectsMeta.freeShopItems`），而数据里 `effect.onPick.discount.buys = 3` 这个**次数**从没被读过；`rollShop` 每次刷新都重建槽位，标记随旧槽位一起消失 ⇒ 这张卡只付了一次。免费刷新那一半（`freeRefreshes`）本来是对的。
- **口径**（业主 2026-10-18 的追加裁定）：「免费购买是在**三次刷新内有效**」—— 不是「3 次购买」，也不是「整回合随便买」：窗口就是那张卡自己的 3 次免费刷新，窗口开着时买什么都 0 费，3 次刷新用完窗口随之关闭（回合结束也关闭，卡面写的是「本回合内」）。
- **修**：新增玩家级 `shop.freeBuyWindow`（`PlayerState` 初始 0）：`server/sim/content/hextech.js` 的 `discount` 半段改成 `ctx.openFreeBuyWindow(refreshes)`（新增 ctx 原语，预览上下文里是 noop）；`player/economy.js` 的 `priceOf` 在窗口 > 0 时报价 0（`buy` 因此自然 0 费，**购买不消耗窗口**），`refresh()` 每次成功刷新把窗口减 1，`player/round.js` 的 `startRound` 把它清零；`电表倒转·改` 自己的 `slot.free`（一次免费刷新的槽位）保持独立。不变量校验它是非负整数；私有视图新增 `shop.freeBuyWindow`（只增字段，旧客户端不读也不受影响）。第一版按「3 次购买」的池子（`freeBuys`）实现，按业主口径已改掉。
- **验证**：`test/match/hextech.test.js` 新增一条（窗口 = 3 次刷新；窗口开着时装备与干员共买了 2 件都 0 费且窗口还是 3；每次刷新窗口与免费刷新同步减 1、新商店仍 0 费；第 3 次刷新后窗口 0，下一件恢复原价并精确扣款；私有视图带 `freeBuyWindow`）。该文件 43/43 通过，`test/content/hextech.test.js` 44/44 通过。
- **发布注意**：**服务端**改动 ⇒ 要换槽/重启（蓝绿：新槽起好再切 nginx，旧槽的对局留在里面打完）；客户端无需改动，刷新页面即可。

### 修：整装待发（`hex_fullkit`）的第三格在客户端不生效

- **症状**（业主 2026-10-18）：「干员可装备 3 个装备」那张卡拿了不生效 —— 身上两件时拖第三件上去，弹的是**替换**对话框（要销毁一件），卡片也一直写 `EQUIP n/2`、提示「最多 2 件」。
- **原因**：服务端从 0.3.0 移植起就允许 3 件（`PlayerState.equipCap()` → `hextech.equipSlotsOf`，私有视图 `privateView().equipCap`；`test/match/hextech.test.js` 早就在钉），但**客户端从没读过那个字段**：`ui/gameLogic/placement.js` 的 `equipReplaces` 用 `slot.slotCap(2)` 判「满了」，`ui/detailPanel.js` 的分母与两句文案同样写死 2。
- **修**：`priv.equipCap` 进 `placementContext`（`ctx.equipCap`，缺项 / 旧服务端 / 手搓 priv ⇒ 仍是数据里的 2），替换判据与卡片分母都读它；文案换成已存在的 `{n}` 版 msgid（en 早就有，ja / ko / zh-TW 这次补齐）；准备期棋子的装备圆点从 2 个上限放到 3 个（`render/units.js`、DOM 后备 `ui/fallbackField.js`）。装备位「不占位 / 谁被顶替」仍由 `shared/morph.js` 的策略回答，**未动**。
- **同一张卡括号里那半句**（「装备变形同构体与两个阵营装备时，两边的阵营盟约都会生效」）随第三格一起成立：官方档下变形同构体占一格，3 格 ⇒ 它 + 两件不同阵营的 `giveBondId` 装备，`grantedBondsByMorph` 按官方档「每一件都授予」。
- **验证**：新增 `test/ui/equip-cap.test.js`（3 条：`placementContext` 读 `priv.equipCap` 与缺省 2、`equipReplaces` 在两件时 cap 2 弹替换 / cap 3 直接装、卡片 `EQUIP n/3` 与「最多 3 件」文案 + 两阵营盟约都授予）。**零 golden 移动**（服务端规则一个字没改，只是客户端把已有的数字读出来），无协议 / 推送帧变化。
- **发布注意**：客户端改动，玩家刷新页面即生效；不重启服务器也拿得到新界面。

### 房间内改模组集合（`room.mods`，房主）

- 新增 C2S **`room.mods { modIds }`**：房主把这一房声明的集合换成另一个（`[]` = 改回「不声明」，即这一局按服务器
  加载的全部模组跑）。此前只有建房那一次能选 —— 点错了、或者开好房才发现要跑哪几个包，唯一的办法是解散重开，
  而重开要把已经坐进来的博士全赶出去。形状与 `room.create.modIds` 逐字同形，但**必填**：缺了它，「声明空集合」与
  「消息坏了」就分不开了。
- **三道守卫，全部点名拒绝**：`NOT_HOST`（只有房主）；对局已开 ⇒ **新错误码 `MOD_SET_LOCKED`**；**任一真人座位
  已就绪** ⇒ 同一个码（那个人的客户端是按旧集合对齐完才点的准备就绪）。**AI 座位不算**：`addBot` 建出来的座位天生
  `ready: true`，而 AI 从不对齐任何字节 —— 照字面收进这条判据，房主一加 AI 队友就再也改不了集合。
- **为什么新造码而不复用 `NOT_READY`**：`NOT_READY` 说的是「还有玩家没准备好，所以开不了局」，这一格说的是
  「集合已经锁住了，改不了」—— 两句话在界面上正好相反，复用会让玩家读到一个与事实相反的理由。四个语言包都补了
  它的文案。
- **双检**：进 handler 先判一次，**真正应用之前再判一次**（借 Ave-Mujica 的设计：另一个会话可能刚刚让某个座位
  就绪、或者开了局）。今天这个 handler 是同步的，但守卫与改动之间的距离是它唯一的脆弱点。
- 改完**立刻物化**新摘要的数据面（`roomAssets.forRoom`）并广播 `room.state`；**所有真人（房主除外）退回未就绪**。
- **加入者怎么重新对齐**：客户端按新的 `mods.digest` 重跑 `planAlignment`，而且**摘要一变就先锁住准备就绪** ——
  核对出结论之前，上一份摘要的 `ok: true` **不是关于这一份集合的结论**（那一瞬间放行就是「拿旧结论点下去」）。
- UI：房间屏房主这一侧多一个「更改本房间模组」（`public/js/screens/room.js`），可选列表就是 `welcome.mods.packs`；
  入口给不给由纯函数 `canEditRoomMods` 判（与服务端守卫**同一份读法**，有真跑的判据）。

### solo 房也能声明集合，而且房主缺件时开不了局

- 建房屏的模组选择器此前**只在 co-op 出现**，而服务端从不按模式分支（`resolveRoomModSet` 建房时无条件跑），
  W-B 又让声明的集合**真的决定这一局跑什么** —— 所以 solo 房声明它是有效的，从前只是**客户端没给入口**。
  两个建房屏的守卫收成一处 `hasRoomModPicker`（一份判据，两个渲染点共用）；干净安装逐字节不变。
- solo 房主现在**也**走对齐硬门：本机缺件（或还在核对）时**「开始模拟」被挡住**，补齐即可开。理由是 solo 房没有
  第二个人的「准备就绪」能替他挡，而缺件开局之后没有任何人能拦。**非 solo 的口径一个字不改**（co-op 房主的开始
  照旧不看自己本机的对齐 —— 那是 W-D 定的开局政策，改它等于换一条开局政策）。判据本体收成 `isAlignBlocked`，
  两个门读同一份。

### 工作坊面板：第 10 个挂载点 `screen.room.aside`

- `client.panels[].slot` 的闭枚举多了 **`screen.room.aside`**（房间屏的旁栏），两侧表（`shared/workshop.js` 与
  `public/js/ui/extensions.js`）同改并由测试逐字钉住。它属于「插进**已存在**的组件」那一半：容器由房间屏自己渲染
  `[data-mod-slot]`，**不是**引擎按需创建的浮层（`MOD_PANEL_CREATED` 仍然是四个）。计数因此是
  **十个挂载点 = 四个浮层 + 六个组件宿主**。
- `PANEL_SEND_TYPES` 多了 **`room.mods`**：面板（房主侧的那种）也能发这一条。**`room.create` 依旧不在表里** ——
  面板能改对局状态的那一天，就是这一层失效的那一天。

### 测试

- `test/roomModSet.test.js` 新增 9 条：房主改集合成功（`room.state.mods` 广播、**新摘要与 `modSetOf` 一致**、
  其它真人被退回未就绪）· 非房主 `NOT_HOST` · 不在房间 `NOT_IN_ROOM` · 已开局 `MOD_SET_LOCKED`（并逐字断言
  **不是** `NOT_READY`）· 有人就绪 `MOD_SET_LOCKED`、他取消就绪后又能改 · AI 座位不锁集合 · 未知包名
  `MOD_UNKNOWN` · 同一份集合幂等（不广播）· 协议形状与 `MOD_SET_LOCKED` 的四个语言包。
- `test/client-static.test.js`：solo 建房屏拿得到选择器 · `canEditRoomMods` 六种输入 · `hostStartAlignBlocked`
  的 solo / 非 solo 两面。
- `test/modClientHosts.test.js` 与 `test/modClientPanels.test.js`：第 10 槽两侧同表、由组件渲染、**不**按需创建、
  不是可重复宿主；面板发 `room.mods` 被接受、发 `room.create` 仍被拒。
- 详细口径见 `docs/META.md` §1.9c、`docs/WORKSHOP.md` §1.9.3（槽位表与注入面）、`docs/design/network.md` §8.1。

---

> **维护规矩**：每发一版，新节写在**最上面**；顶层掉出公告窗口的那些节，**可以**移进对应的分卷
> （守卫 `test/docs-paths.test.js` 只要求「顶层仍能发满 8 条」，所以不急 —— 但顶层会一版一版变长）。
> 动顶层或分卷前先读 `test/docs-paths.test.js` 里那条守卫：**每一节只能出现在一处**。

| 卷 | 版本（新 → 旧） | 日期 | 文件 |
|---|---|---|---|
| **顶层** | 0.19.3 · 0.19.2 · 0.19.1 · 0.19.0 · 0.18.6 · 0.18.5 · 0.18.4 · 0.18.3-0.2.6 · 0.18.3-0.2.5 · 0.18.2-0.2.5 · 0.18.1-0.2.5 · 0.18.0-0.2.5 · 0.17.0-0.2.4 · 0.16.0-0.2.4 | 2026-10-12 – 2026-10-18 | 本文 |
| 0.15 | 0.15.3-0.2.4 · 0.15.2-0.2.4 · 0.15.1-0.2.4 · 0.15.0-0.2.4 | 2026-10-11 – 2026-10-12 | [docs/changelog/0.15.md](docs/changelog/0.15.md) |
| 0.14 | 0.14.0-0.2.4 · 0.14.0 | 2026-10-10 – 2026-10-11 | [docs/changelog/0.14.md](docs/changelog/0.14.md) |
| 0.13 | 0.13.1 · 0.13.0 | 2026-10-10 | [docs/changelog/0.13.md](docs/changelog/0.13.md) |
| 0.12 | 0.12.1 · 0.12.0 | 2026-10-10 | [docs/changelog/0.12.md](docs/changelog/0.12.md) |
| 0.11 | 0.11.1 · 0.11.0 | 2026-10-10 | [docs/changelog/0.11.md](docs/changelog/0.11.md) |
| 0.10 | 0.10.0 | 2026-10-09 | [docs/changelog/0.10.md](docs/changelog/0.10.md) |
| 0.9 | 0.9.4 · 0.9.3 · 0.9.2 · 0.9.1 · 0.9.0 | 2026-10-08 – 2026-10-09 | [docs/changelog/0.9.md](docs/changelog/0.9.md) |
| 0.8 | 0.8.2 · 0.8.1 · 0.8.0 | 2026-10-08 | [docs/changelog/0.8.md](docs/changelog/0.8.md) |
| 0.7 | 0.7.3 · 0.7.2 · 0.7.1 · 0.7.0 | 2026-10-08 | [docs/changelog/0.7.md](docs/changelog/0.7.md) |
| 0.6 | 0.6.4 · 0.6.3 · 0.6.2 · 0.6.1 · 0.6.0 | 2026-10-07 | [docs/changelog/0.6.md](docs/changelog/0.6.md) |
| 0.5 | 0.5.0 | 2026-10-07 | [docs/changelog/0.5.md](docs/changelog/0.5.md) |
| 0.4 | 0.4.2 · 0.4.1 · 0.4.0 | 2026-10-07 | [docs/changelog/0.4.md](docs/changelog/0.4.md) |
| 0.3 | 0.3.1 · 0.3.0 | 2026-10-06 – 2026-10-07 | [docs/changelog/0.3.md](docs/changelog/0.3.md) |
| 0.2 | 0.2.2 · 0.2.1 · 0.2.0 | 2026-10-06 – 2026-10-09 | [docs/changelog/0.2.md](docs/changelog/0.2.md) |
| 0.1 | 0.1.3 · 0.1.2 · 0.1.1 · 0.1.0 | 2026-10-02 – 2026-10-04 | [docs/changelog/0.1.md](docs/changelog/0.1.md) |

> 分卷文件**只存在于源码仓库**：玩家包里只带这一份顶层文件（`tools/package.mjs` 的 `PLAYER_DOCS` 不含
> `docs/changelog/`），所以上面那些链接在**解压出来的整合包里**是断的 —— 那 13 卷是**开发史**，玩家不需要；
> 要看就回源码仓库。

---

## 0.19.2 — 2026-10-18

**「特质扩散」从空卡变成真机制（复制给最近的干员，右边优先）；决策顺序在 20 席房里可以滚动，队伍栏的表情气泡不再被滚动容器裁掉。**

`APP_VERSION` 由 `0.19.1` 抬到 `0.19.2`（`CACHE_NAME` 认这个数，旧缓存因此自然换名）。`UPSTREAM_VERSION`（`'0.3.0'`）、
`PROTOCOL_VERSION`（`2`）、`MOD_API_VERSION`（`1`）**都没动**：没有改推送帧的形状，**不需要 `golden:update`**。
发行 tag 是 `v0.19.2-0.3.0`。

### 特质扩散（hex_traitspread）真正生效

- 描述改为「战斗开始时，你最靠左（同列更靠下）的干员把自身的战斗特质复制给最近的干员（优先右边）。」
- 此前这张卡只有数据、`BATTLE_SPEC_KEYS` 登记和测试清单，**没有任何代码读取它**——抽到等于空卡。
- 现在在 `server/sim/content/garrisons/battle.js install()` 里、安装 IN_BATTLE 特质之前：按玩家找出最靠左（同列更靠下）的干员，把它自己的战斗特质（`garrisonIds`）复制给**最近**的己方干员；等距时优先右边 → 左边 → 上 → 下（[ASSUMED] 曼哈顿距离，再按行/列收尾，保证确定性）。复制是**叠加**，目标原有特质保留；最靠左的干员自己没战斗特质时什么都不复制。
- `test/content/traitSpread.test.js` 7 条：最近目标、等距优先右边、上下兜底、目标保留自身特质、最左源无特质不复制、无卡不生效、卡面文案与生成数据一致。

### 界面热修（2026-10-17 线上反馈）

- 决策顺序（`draft-order`）：20 席时列头、本局信息按钮与提示固定，行在 `.draft-order__list` 里滚动（`.draft__main` 的 `grid-template-rows: minmax(0, 1fr)` 才让滚动生效）。
- 队伍栏：滚动下沉到 `.team__rows`，7 席以上的表情气泡改由 `.team__bubbles` 图层按行位置绘制，不再被滚动容器裁掉或挤出横向滚动条。

## 0.19.1 — 2026-10-17

**修好 0.19.0 上线后素材加载被浏览器策略拦掉的问题：字体、美术、语音与「预载素材」恢复正常；同一版里还带上房间模组选择、素材预载按钮与队伍栏滚动。**

`APP_VERSION` 由 `0.19.0` 抬到 `0.19.1`（`CACHE_NAME` 认这个数，旧缓存因此自然换名）。`UPSTREAM_VERSION`（`'0.3.0'`）、
`PROTOCOL_VERSION`（`2`）、`MOD_API_VERSION`（`1`）**都没动**：没有改推送帧的形状，**不需要 `golden:update`**。
发行 tag 是 `v0.19.1-0.3.0`。

### 部署修复：站点 CSP 必须认识素材 CDN

- 0.19.0 新增的全站 CSP（`server/http/csp.js`，DESIGN §34.11）只允许 `'self'`；而线上 nginx 一直把
  `/assets/...` 与 `/fonts/...` 302 到 `speedcdn.jiangjiangze.icu`，浏览器于是把 CDN 上的美术、字体、语音和
  「预载素材」全部拦掉。0.18.6 不发 CSP，所以这条只有在 0.19.0 才暴露。
- 修复：`siteCsp()` 读部署已有的 `SP_ASSET_CDN`（逗号分隔，只取 scheme+host），把该 origin 加进 `style-src`、
  `font-src`、`img-src`、`media-src`、`connect-src`；`script-src` 仍只允许同源，`frame-src` / `object-src` /
  `base-uri` 不变。没设这个变量的部署（本机、无 CDN 的服）输出与 0.19.0 逐字相同。
- `test/csp.test.js` 新增 5 条：空值/坏值不抛错、去重、无 CDN 保持自域、有 CDN 时五个指令都带 origin、
  CDN 不进入 `script-src`。

### 随本版发行的界面改动（0.19.0 的包已包含，这里补记）

- 建房屏与房间内共用同一份模组选择面板 `public/js/ui/modPicker.js`（作者名与描述分行、整卡可点、已选计数、
  全选/清空），房主可在房间里改本房模组集合（`room.mods`，已开局或有人就绪时锁住）。
- 标题屏新增「预载素材」（画面 / 含语音两档）与「导入素材包」。
- 队伍栏 7 席以上在左下角「交流 / 表情 / 设置」上方滚动，不再缩头像，20 席可用。

## 0.19.0 — 2026-10-16

**上游游戏本体从 0.2.6 抬到 0.3.0：插件系统与官方战斗特效两套能力整份进来，节号随之与上游永久分叉。**
`APP_VERSION` 由 `0.18.6` 抬到 `0.19.0`（`CACHE_NAME` 认这个数，旧缓存因此自然换名）。
`UPSTREAM_VERSION` 由 `'0.2.6'` 抬到 `'0.3.0'`（`docs/history/0.3.0.md` 随之落地，见下）。
`PROTOCOL_VERSION`（`2`）与 `MOD_API_VERSION`（`1`）**一个都没动** —— 本版是**新增能力与吸收下游改动**，
没有改推送帧的形状，**不需要 `golden:update`**。发行 tag 将是 `v0.19.0-0.3.0`。

### 上游 0.3.0 全份合入（`0bfe3727`）

- 上游这一版是 **909 个文件 / +119621 −9324 行**（以 `git diff` 为准）。上游更新包 `UPDATE.json` 只记一部分，
  一律以 diff 为准（与 0.18.3-0.2.6 那一节同口径）。
- **两套新能力落进本仓**：**插件系统**（上游 `§32` = 我们 **§34**）与**官方战斗特效**（上游 `§33` = 我们 **§35**）。
  前者是「一个自带入口的功能包」，后者是官方特效文件的提取格式；两份章节分别在
  [docs/history/0.3.0.md](docs/history/0.3.0.md) 与 [docs/design/vfx-format.md](docs/design/vfx-format.md)，
  索引在 [docs/DESIGN.md](docs/DESIGN.md) 的章节表。

### 节号与上游永久分叉：我们比上游大 2

- ⚠️ **我们自己的章节号是全局的，且从插入的 `§28` / `§29` 起就比上游大 2** ——
  上游 `§N` 是**我们**的 `§(N+2)`。所以上游 `§32`（插件系统）在这里是 **§34**、
  上游 `§33`（官方特效）在这里是 **§35**。**引用一律用我们的号**。
- 本版把散在代码、测试与文档里的 `§32` / `§33` 引用**逐条改号成 `§34` / `§35`**
  （带 `§` 前缀的 **310 条**账 + 裸号 **123 条**），并**新增「标题号唯一性」守卫**：
  [test/docs-paths.test.js](test/docs-paths.test.js) 断言每个 `N` / `N.M` / `N.M.K` 标题号**只有一个家**
  —— 改号最怕的是两个号撞进同一篇，这条判据就是为了让它当场红，而不是等读者发现。

### 吸收下游 fork 的四格声明面

下游分支先做了、本版吸收进来的四条（每条都有设计稿与判据）：

- **`pack.json.matchKinds`**（**§28.54**）—— 第二种对局的**声明面**，不是分派表：管理器不认玩法名，
  `host.matchKinds()` 只交出冻结的只读数据，判定住在包自己的 `matchClass` 包装器里。
- **`pack.json.client.screens[]`**（**§28.55**）—— 包可以自带整屏界面（`{ id, route, module, order?, styles?, data?, messages? }`）。
- **`server.modules[].lane`**（**§28.56**）—— 服务端模块多一种挂载点，`SERVER_MODULE_USES` 因此 **6 → 7**。
- **`server.room.hold`**（**§28.57**）—— 房间侧的新声明面。

### mod 层契约面扩大（都是实测数）

- **kit 白名单 20 → 22 条**：新开 `@sim/body.js` 与 `@sim/professions.js`；
  官方 ops kit 的 **8 条一条不少**（`@ops/` 是命名空间，准入始终按文件）。
- **`PACK_FIELDS` 37 → 38**：`pack.json` 的顶层键闭集多一格。
- **`SERVER_MODULE_USES` 6 → 7**：尾巴就是上面那条 `lane`。

### i18n：四语各补 540 条（`b13d80b6`）

- 合入漏掉的译文一次补齐：`en` / `ja` / `ko` / `zh-TW` **各 +540 条**（`b13d80b6`：4 个文件 `+2164 −4`）。
- 现在四语种各自 **2096 条 msgid，翻译 100 %**：`node tools/i18n.mjs check --all --strict` **exit 0**
  （`2096/2096`，`0 missing / 0 errors`）。
- ⭐ **并修回合入过程中从界面条目里删掉的两条**：`[撤退选中干员]` 与 `[出售选中干员]` —— 缺了它们，
  界面上会直接露原文；两条已在四个语言包里补齐。

### 合入的丢失账：新增行零丢失，被删条目曾丢 2 条、已还原

- **对新增行零丢失**：上游这一版带进来的每一行都在。
- ⚠️ **对被删条目曾丢 2 条**：合入过程中有两条既有条目被上游的删除带走了，**已还原** ——
  就是上面 i18n 那一节的那两条。**不写「零丢失」**：账要按这两个方向分开记。

### 兼容性：合入前后对照实测，未发现兼容性回归

口径是**合入前后的对照**（同一批包，改前跑一遍、改后跑一遍，比结果）：

- **线上真包闸门**（[`.github/pack-compat.mjs`](.github/pack-compat.mjs)）：我方包 `--mine-only`（34 条）⇒ `{"VALID":34}`、**exit 0**；
  全量 functional（60 条）⇒ `{"VALID":58,"NO_PACK_JSON":1,"ZIP_REFUSED":1}`、**exit 0**。
- **本机 mod 库 before/after**（**91 条共同 id**）：`class` 变化 **0** · `errors`/`warnings` 变化 **0** ·
  `firstErrorCode` 变化 **0** · `sha256` 变化 **0**。
- **官方素材派生**（`GAME_ASSET` 6 条）：**全部 `pack-clean`**，前后一字未变。

⇒ 结论按实测写：**未发现兼容性回归**（不是「零回归」——那是对未测面的断言）。

### 工具与文档

- [`.github/pack-compat.mjs`](.github/pack-compat.mjs)：把 `flagged` 的包**一起测**（此前漏测）、
  id 规则**改用引擎的 `PACK_ID_RE`**（别再在工具里抄一份）、并给 3 处 `spawnSync` 补 `windowsHide: true`
  —— 最后这条修的是**工具自身的弹窗根因**。
- [tools/package-server.mjs](tools/package-server.mjs)：**服务器轻量发行**（只有游戏运行时与 Mod API，
  不带本机素材、不带随包内容）。
- 三份新文档：[docs/DEPLOY-SERVER.md](docs/DEPLOY-SERVER.md)（怎么跑服务器发行）、
  [docs/UPSTREAM-PR-LEDGER.md](docs/UPSTREAM-PR-LEDGER.md)（我们发给上游的、以及回来的）、
  [docs/ENGINE-COMPAT-STARDUST-AUDIT.md](docs/ENGINE-COMPAT-STARDUST-AUDIT.md)（Forge / Stardust 兼容审计）。

### 判据与已知的既存红灯

- 版本与文档闸门（本版直接相关）：`node --test --test-concurrency=4 test/version.test.js
  test/docs-consistency.test.js test/promptBaseline.test.js test/docs-paths.test.js` ⇒
  **47 tests · 47 pass · 0 fail**（exit 0）。**golden 六族零差异**（`node tools/golden.mjs --jobs 4` ⇒
  `roster 49 · bonds 46 · fields 22 · matches 21 · standins 10 · diy 140`，**288 个场景全部 match**，exit 0）。
- 全量：`node --test --test-concurrency=4` ⇒ **10273 tests · 10181 pass · 74 fail · 18 skipped**。
- ⚠️ **那 74 条不是本版引入的**：把本版的改动整份移开、在**同一个 HEAD（`f7936199`）**上重跑，
  得到**逐条同名**的 **89 个失败用例**（同名集合完全一致，只有耗时不同）—— 也就是说这些红灯在
  0.3.0 合入时就已存在，本版既没加重也没修掉它们。**这里如实记下来，不粉饰**。
- 同类既存红灯还有 CI 的 `typecheck`：`tools/ci.mjs --only …` 的 `setup` / `smoke` / `lint` / `imports`
  四步 **ok**，`typecheck` 报 **6 个既存 TS 错**（`shared/formProjection.js` 4 个、`shared/morph.js` 2 个），
  移开本版改动后**逐条相同** ⇒ 同样是既存问题，与本版无关。

## 0.18.6 — 2026-10-14

**工坊包第一次可以「复用引擎自带的官方 ops kit」：`@ops/` 按文件开了 4 条白名单。**
`APP_VERSION` 由 `0.18.5` 抬到 `0.18.6`（`CACHE_NAME` 认这个数，旧缓存因此自然换名）。
`UPSTREAM_VERSION` 仍是 `'0.2.6'`（`docs/history/` 不动，它与上游那一半一起动）；`PROTOCOL_VERSION`（`2`）
与 `MOD_API_VERSION`（`1`）**一个都没动** —— 没有新协议消息、没有新包字段、没有改游戏规则，**不需要
`golden:update`**。发行 tag 将是 `v0.18.6-0.2.6`。

### 为什么开这 4 条

工坊包 `rimbilliton`（雷姆必拓）的 4 张棋子卡就是 4 名官方干员换皮，作者的 kit 是极薄的委派：
`import opShwaz from '@ops/op-shwaz.js'` 之后调 `opShwaz.char_340_shwaz(bb, chess)`。而 `@ops/` 此前
**不在任何白名单里**（`shared/kitImports.js` 的两个前缀只有 `@kit/` 与 `@sim/`），装载器与校验器同源地
（同一份 `kitImportIssues`）把这 4 个 kit 逐个拒掉 —— 校验器报的是 **error**（`errors = 4`），
包本身还能装，但那 4 名干员的战斗行为缺失。

- 当时唯一「不改引擎」的出路是内联，实测那条路的传递闭包是 **18 个文件 / 513 KB**：`sim/content/tokens.js`
  （召唤物注册表，107 KB）、`sim/ai.js`（索敌，58 KB）、`sim/simdata.js`、`sim/professions.js` 与
  `shared/i18n.js`（浏览器 i18n 运行时，25 KB）。
- 那不是「搬几个 helper」，是把**引擎子系统在包内冻结一份** —— 引擎日后更新它们时包仍跑旧副本，
  而且**没有任何东西会报**。

### 改了什么：4 行，不是一个前缀

- `shared/kitImports.js` 的 `KIT_IMPORT_FILES` 加四行：`@ops/op-shwaz.js` · `@ops/op-ray.js` ·
  `@ops/op-aglna2.js` · `@ops/op-thumpy.js` → `server/sim/content/kits/ops/op-*.js`。
- `KIT_IMPORT_PREFIXES` 里加了 `@ops/`，因为浏览器那张 import map 是**按前缀**生成的（`kitImportMap()`，
  `public/index.html` 同步加了 `"@ops/": "/sim/content/kits/ops/"`），而且错误文案必须能说「模块名未开放
  （前缀合法）」而不是「未知前缀」—— 否则作者看到的是「这个命名空间不存在」，真相却是「它在，只是这个文件没开」。
- **准入判据始终是那张表**：`@ops/op-siege.js`、`@ops/op-chen.js` 这类**同前缀、未列名**的文件今天仍然被拒
  —— 这正是「按文件开」与「开前缀」的分界线。
- 这 4 条**两端都不需要改写文件**，也不用把它复制进包：服务端把它窄重写成 `file:` URL 之后 import，该文件
  **自己的**相对 import（`../shared/tier1.js`、`../../../body.js`、`../../tokens.js` …）由 Node 按它的
  **真实路径**原样解析；浏览器按 import map 取 `/sim/content/kits/ops/op-shwaz.js`，它自己的 `../../../body.js`
  原样解析成 `/sim/body.js`（`/sim/` 与磁盘 `server/sim/` 同构，`server/http/static.js`）。所以
  `rewriteKitImports` 一个字都没动。

### 判据：先红后绿

- 加这四行**之前**跑 `node --test --test-name-pattern='按文件开放官方 ops kit' test/kitImports.test.js`
  得到 **4 个 failure**（失败信息就是 `@ops/op-shwaz.js 必须在 KIT_IMPORT_FILES 里…` 与 `未知前缀 "@ops/"`）。
- 加完之后 `test/kitImports.test.js` **41 pass / 0 fail**。新增的 5 条判据里，除了「表里逐条指向真实文件」
  「`@ops/` 下未列名的仍被拒且理由是『前缀合法』」「`kitImportMap()` 与 `index.html` 同源」之外，还有两条：
  **加载器口径与校验器同源**（真的让 `loadWorkshopKits` 加载一个 `import "@ops/op-shwaz.js"` 的夹具 kit，
  断言零 error），以及把**包真正调用的那个 `default` 成员**（`default.char_340_shwaz` / `char_4117_ray` /
  `char_1015_aglna2` / `char_4235_thumpy`）钉成函数 —— 这 4 个文件的具名导出很少（两个是空的），原有的
  具名导出下限对它们等于空转，所以下限必须记在 `default` 的成员上。
- 全量：`node --test --test-concurrency=2` → **8867 tests · 8862 pass · 0 fail · 5 skipped**（exit 0）。

文档：`docs/design/mod-layer.md` 新增 **§28.12.2**、`docs/WORKSHOP.md` §4.5.1 加这 4 行，
以及模组仓 `SKILL.md` / `AGENTS.md` 的白名单一节（11 → 15 条，写明 `@ops/` 是命名空间不是放行）。

### 口径数据通道（§28.51）：包可以带上自己那套口径数值

包此前只有两条路：`content` **新增记录**、`overrides` **替换官方记录**。作者要让「同一名干员在满练度下的
口径数值」也随包走时，没有通道 —— 本版加第 15 张数据表 `variants`。

- `pack.json` 写 `content:["variants"]`，包内放 `variants.json`。它是**三层闭枚举**
  `{ <轴>: { <数据文件>: { <记录 id>: <字段级补丁> } } }`：轴必须在 `pack.json.variants` 里声明过
  （`VARIANTS_UNDECLARED_AXIS`），文件必须是加载器认识的数据表（`VARIANTS_UNKNOWN_FILE`，且不许补
  `variants` 自己），补丁只能改目标记录**已有**的键（`VARIANTS_UNKNOWN_KEY`，与 `overrides` 同一套闭合世界）。
- **覆盖、不追加**：补丁只落在**已有记录**上，id 不存在时报 `VARIANTS_TARGET_MISSING` 而不是被创建 ——
  口径表**不能发明记录**。新增记录仍然只有 `content`，替换官方记录仍然只有 `overrides`。
- **只在装载期生效**：补丁在 `applyWorkshop` 里合进数据，**不接管运行时练度开关** —— 房间里点不点满练度、
  走哪条轴，仍由原有的运行时开关与 `pack.json.variants` 声明决定，本通道没有改它。
- 判据：`test/workshopVariantsData.test.js` **16 pass / 0 fail**（红 15 → 绿 16）。
- 全量：`node --test --test-concurrency=2` → **8867 tests · 8862 pass · 0 fail · 5 skipped**（exit 0）。
- 真包：对真实工坊包跑 `node tools/workshop-validate.mjs` → **0 error / 84 warning · VALID**；
  **32 条记录 / 4019 个值 / 与官方口径不一致 0**。
- 文档：`docs/design/mod-layer.md` §28.51、`docs/WORKSHOP.md` §1.20.1、`docs/MOD-SURFACE.md` 14 → 15 张表、
  `docs/prompts/README.md` +14 行；校验器与编辑器同步认这一层（`CHECK_KINDS` 与 `checkKindLabel` 加 `variants`）。

## 0.18.5 — 2026-10-14

**修掉「升级后图标 / 立绘 / 3D 场景大片空白、只能强刷」那一场：根作用域 Service Worker 一次注册变成永久劫持。**
`APP_VERSION` 由 `0.18.4` 抬到 `0.18.5` —— 抬它**就是**修复的一半：`CACHE_NAME` 认这个数，旧缓存因此自然换名。
`UPSTREAM_VERSION` 仍是 `'0.2.6'`（`docs/history/` 不动，它与上游那一半一起动）；`PROTOCOL_VERSION`（`2`）与
`MOD_API_VERSION`（`1`）**一个都没动** —— 没有新协议消息、没有新包接口面、没有改游戏规则，**不需要
`golden:update`**。发行 tag 将是 `v0.18.5-0.2.6`。

### 现象与根因（实测坐实，不是推断）

干净 profile 实测：6 条探针（盟约图、立绘、`local/scene/scene.json`、`scene.bin`、`.obj`、一个**不存在**的文件）
5×200 + 1×404，S.W.E.E.P. 屏 `<img>` **35**；手工注册 `/resource-sw.js` 之后同 6 条**全 412**（连不存在的那个也是
412）、`<img>` **0**。根因是三件事叠在一起：

- SW 只从「本地导入并逐文件校验过的字节」回答，命不中一律 **412 且绝不回源**
  （`public/js/resources/service.js`），而它管的正是 `/assets`、`/fonts`、`/media` 三棵树；
- 缓存名是**固定串** `sp-workshop-resources-v1-all`（不含版本），`activate` 只有 `skipWaiting` +
  `clients.claim`，全仓 `public/js/**` 没有任何 `caches.delete`/`unregister`；
- 服务器只在包声明 `assets` 时才发 `welcome.modAssets`，页面只在那一刻注册 —— 于是「删掉包 / 换回不声明资源包的
  发行包」之后，页面不再注册，**老 SW 却还控制着页面**。

结果就是「一次注册 = 永久劫持」，只有强刷 / 清站点数据能解除（与业主口径完全吻合）。未带 `~hash` 的 `/assets/**`
吃一天长缓存，是同一场里浏览器那一半的推手。

### 三道闸

1. **缓存名带版本 + 激活清旧**：`CACHE_NAME = sp-workshop-resources-v1-<APP_VERSION>-all`；`activate` 删掉本引擎
   家族里**不是当前名字**的缓存（`common.js staleCacheNames`：别人的缓存与当前那个都不动 —— 当前那个装着玩家本地
   导入的几百 MB，删了他没有任何办法拿回来）。
2. **自愈阀**：服务器这次**没有**声明 `welcome.modAssets` 而本页被一个 SW 控制着 ⇒ 页面主动注销本引擎那条注册
   并删掉它的缓存（`public/js/resources/release.js`，落点在 `main.js` 的注册点旁边）。它是**动态** import：从没装
   过 SW 的干净环境不多取一个字节，「不声明 assets ⇒ 无新请求」仍是结构性的。
3. **未带 `~hash` 的 `/assets/**` 不再吃一天长缓存**：`server/http/files.js LONG_CACHE_DIRS` 去掉 `assets`
   （改 `no-cache` + 原内容 ETag，`fonts`/`vendor` 不动；带指纹的三条路 —— 内容哈希 URL、Spine 模型组、`?v=` ——
   仍然 `immutable`）。

另修一处复现中揪出来的残留：`service.js` 在缓存**根本不存在**时不再 `caches.open()` 建一个空缓存。被注销却仍控制
着页面的那一个 SW 每答一次 412 就会把它建回来，于是「注销成功、`caches.keys()` 却永远非空、看着像装过资源包」。

### 界面：按第三方 UI 包 20261014 换新（与上面那条修复同一版发出）

`ui-package-20261014.zip`（`MANIFEST.basedOn = 0.2.6`，34 条目）按它自己的 `AGENTS.md` 装上。**口径：包版作底，我们的增量追加在末尾。**

- **整份替换 5 个**：`screens/{lobby.js,lobby.css,room.js,loadout.js,loadout.css}` —— 替换**前**先把我们相对 `ui-hub-package-20261013` 的本地改动逐条移植进包版（不是替换后再补）。**包版那两个我们服务器没有的闸门**（`match.queue`、`room.setMaxSeats`）因此自动隐藏，能力由我们自己的入口提供。
- **新增 8 个**：`ui/{lobbyMusic,screenFit,seatArt,trophies}.js`、`compat/ui/{achievements,friends,namecards}.js`（垫片**只在目标没有同名模块时装**；目标已有的 7 个一律不覆盖）、`test/ui/sweep.test.js`。
- **三个 patch feature 照 `tools/patches.mjs` 的规则手工落**（该工具本身**不执行**，`install.mjs` 同样不执行）：`settings.js` 两处锚点（异形屏适配段）· `devices.css` 末尾追加 `patches/devices-screenfit.css` · `fieldHost.js` 6 处必需锚点（唯一可选锚点不在 ⇒ 按 optional 语义跳过）· `audio.js` 的 `playBgm` 两处 BGM 钩子；`roundNumber` 在无 `gtop` 顶栏的部署上记 `n/a`。
- **CSS 方向**：包版 `lobby.css`（1013→1014 涨 38,958 B）是底，我们那 50 行增量追加到**它的末尾**（`AGENTS.md:70`）。另外把包版新的 `font-size` 全部接上四档文字大小（150 处 `max(<n>rem, <m>px)` / 裸 `<n>rem` → `calc(<n> * var(--t))`，与引擎头同一形状），并按 `test/client-static.test.js` 的契约补 9 处 `color-mix()` 前置回退与 `-webkit-backdrop-filter` 孪生。
- **移植回我们独有的七项**：座席上限滑杆（`room.setSeatCap`）· 快速匹配（`room.queue`/`room.dequeue`）· 房间模组回显 · 助战 · 聊天 · 添加/移除 AI 队友（`room.addBot`/`room.removeBot`）· i18n 包装（新增 50 条 msgid，四个语言包 100%）。
- **协议一字未动**：没有新消息，`PROTOCOL_VERSION`（`2`）与 `MOD_API_VERSION`（`1`）都不动 ⇒ 同样**不需要 `golden:update`**。
- **一处判据收窄（只收窄，不放松）**：`test/ui/text-scale.test.js` 原断言「`--t` 只在 `theme.css` 里定义」。包版在 `screens/lobby.css` 的 `.ach__box`（成就统计面板）**子树内**钉了 `--t: 1rem`（包作者的注释：文字大小放大后徽标与模式表会重叠）⇒ 改为**只禁止 `:root`/`html`/`body` 级定义**。守的行为不变：全局文字根仍只由 `theme.css` 的四档决定。红→绿两次输出：改前红（`public/css/screens/lobby.css: --t is defined in theme.css only`），改后 10/10 绿。

### 判据

- **本版界面换新的判据**：`test/ui/**` `tests 846 / pass 842 / fail 0 / skipped 4`。**逐项真点**（headless Edge + CDP，对着主树）：座席滑杆拖到 8 ⇒ 建房 ⇒ WS `room.state` 里 `"seatCap":8` + 房内 **8 张席位卡**；快速匹配 ⇒ 等待面板出现（`1/4`）⇒ 取消 ⇒ 面板消失，WS 依次 `room.queued waiting` / `cancelled`；添加 AI 队友 ⇒ `room.state` 中出现 `{"name":"AI·华法琳","isBot":true}` 的席位 ⇒ 移除后该席位回到 `null`；助战 / 聊天（真发一条 ⇒ `chat.msg` 回显）/ S.W.E.E.P. 三页签 / 干员调配 112 张卡各自打开确有其物。**四视口**（1280/1536/1600/1920）console 错误 **0**、未捕获异常 **0**、HTTP ≥ 400 **0**；`.hub-stage` 三栏、座席滑杆 458/550/573/688 px，与改前**逐像素相同**。**房间模组回显本机看不到**：那台服务器没有声明任何工坊包（`welcome.mods.packs` 为空），`RoomModsPanel` 按设计不渲染 —— 行为由 `roomModIndependence` / `roomModSet` / `modAlign` 三条判据钉住。
- 新判据 **6 条**（`test/modAssets.test.js:977` 的 describe 5 条 + `test/asset-index.test.js:285` 1 条），并就地翻转
  3 处同族断言（`test/asset-index.test.js:276`、`:315`、`test/lobby.test.js:277`）。**带牙证明**：对着 `HEAD` 的旧
  源逐条核对 ⇒ **6/6 红**；改后 ⇒ **6/6 绿**。改前真跑（`node --test test/modAssets.test.js test/asset-index.test.js
  test/lobby.test.js`）`tests 88 / pass 83 / fail 5`，改后 `tests 143 / suites 27 / pass 143 / fail 0`。
- `node --test --test-concurrency=2`（全量，**本版最终**，含界面换新新增的 17 条判据）：`tests 8841 / suites 917 /
  pass 8835 / fail 1 / cancelled 0 / skipped 5`。那一条失败是 `test/package.test.js`「真实跟踪树」：新文件
  （`public/js/resources/release.js`，以及本版界面换新的 7 个 UI 模块与 `test/ui/sweep.test.js`）当时**未被
  跟踪**（`plan()` 读 `git ls-files`），提交后自绿（`isPlayerFile()` 实测为 `true`，`resolveSpecifier()` 也对得上）。
  与 0.18.4 记的冻结树 8816/8811 的差额里，**+6 是本次新判据**（`git show HEAD:` 逐文件计数：modAssets 53→58、
  asset-index 13→14、lobby 72→72），另 +2 来自 0.18.4 之后、本次改动之外的提交，未逐条归因。
- **真实浏览器复现**（headless Edge + CDP，直接对着主树，不是包版）：干净 **200×5+404 / img 35** → 注册 SW 后
  reload **412×6 / img 0**（与改前基线逐字相同）→ 自愈阀在同一页的欢迎那一刻落地（`regs:[] caches:[]`，2 ms 内
  查到）→ 再 reload **200×5+404 / img 35**、`navigator.serviceWorker.controller` 变 **null**、`caches.keys()` 里
  `sp-workshop-resources-*` 消失。另测「新版本 SW 首次 activate 时缓存里摆着旧名」：`sp-workshop-resources-v1-0.18.4-all`
  与历史旧名 `sp-workshop-resources-v1-all` 两条被删，`unrelated-cache` 原样保留。

### 玩家侧应急（README 顶部同时留了一行）

升级后若图标 / 立绘 / 3D 场景空白：先按 `Ctrl+Shift+R` 强制刷新；仍然不行 ⇒ 地址栏站点设置里「清除此站点数据」
后重开页面。**已发布的 0.18.4 仍带这个 bug**，其 Release 正文另加了一条醒目提示。

## 0.18.4 — 2026-10-13

**把第三方界面包 `ui-hub-package-20261013` 按它自己的 `AGENTS.md` 完整装进引擎（业主裁定「走 C、不绕远路」），并把
我们相对上游 v0.2.6 的**全部本地改动**逐条移植进包版 —— 一件都没丢。** 这一版**只动前端界面层**：`APP_VERSION` 由
`0.18.3` 抬到 `0.18.4`；`UPSTREAM_VERSION` 仍是 `'0.2.6'`（`docs/history/` 不动，因为它与上游那一半一起动）；
`PROTOCOL_VERSION`（`2`）与 `MOD_API_VERSION`（`1`）**一个都没动** —— 没有新协议消息、没有新包接口面、没有改游戏
规则，**不需要 `golden:update`**。发行 tag 将是 `v0.18.4-0.2.6`。

### 装了什么：5 个整份替换 + 5 个新增 + 7 个兼容垫片

- `public/js/screens/{lobby,room,loadout}.js` 与 `public/css/screens/{lobby,loadout}.css` 五个文件**整份换成包版**。
  装前逐份核过包完整性：`MANIFEST.json` 的 10 个 payload 条目 sha256 **十份十对**，`compat/` 7 份、
  `compat-snippets/` 1 份、`test/` 1 份、`tools/` 2 份齐备。
- 五个新模块已是逐字节的包版：`public/js/ui/{hubBackdrop,matchFlow,protocolScene,transitions}.js` 与
  `public/js/screens/sweep.js`；`hubBackdrop.js` 保留我们自己的 i18n 接线（主题名走 `N_()`、文案走 `t()`）。
- **7 个兼容垫片**按包的 §4.1 只在目标**缺同名模块**时装：`public/js/federation.js`、
  `public/js/ui/{accounts,matchmaking,ownerName,skinPicker,skins}.js`、`shared/randomMode.js`。
- §4.2 `public/js/screens/title.js` 的 `Emblem` 补 `export`（包版大厅中央徽标复用它，函数体与调用点未动）。
- §4.3 `public/js/ui/loadoutModel.js` 追加 `compat-snippets/mergeSkins.js`（导入调配时合并皮肤选择）。

### 方向拨正：包版 CSS 是「底」，我们的是「追加」

上一版把包版 `lobby.css` 整段追加在**引擎规则之后**，于是包版的 `.lobby-body{grid-template-columns:minmax(0,1fr)}`
反过来压掉引擎的两栏（`lobby.css:359` 压 `:5`），`.section-label` 三个同 class 的高度变成 243/115/25，座席滑杆只剩
217.9px。本版按 `AGENTS.md:70` 拨正：`lobby.css` = **包版整份**（含本仓库要求的字号形状 `calc(<x> * var(--t))` 换算与
`color-mix` / `backdrop-filter` 的新旧双写回退）+ 我们自己的增量（`.seat-cap*` / `.quickmatch-*`）**追加在包版末尾**；
`loadout.css` 直接用包版（它在 `test/ui/text-scale.test.js` 的 `NOT_SCALED_FILES` 豁免里，而
`test/ui/loadout-stats.test.js` 要求那一组字号是 `max(<rem>, <px>px)`）。

### 零丢失：我们独有的东西逐条移植进包版

- **座位上限滑杆**（业主裁决 B5）：`SeatCapPicker` 进包版的 `ProtocolSelect`（选择模拟协议）创建区、
  `SeatCapSetter` 进包版的 ⚙「同盟设置」浮层；协议**仍是我们自己的 `room.setSeatCap`**（带 `code`、房主专属），
  `shared/protocol.js` 一字未动；`serverSeatMaxOf` / `seatCapRange` / `seatCapPayload` 原样导出，
  「同盟卡按本服务器上限重算 `{n}`」也一并移植（包版只画 desc，本版把被包版闲置的 points 一并画出来用 `pointParams`）。
- **快速匹配**：包版那一条走 `match.queue`（本服务器没有 ⇒ 按包自己的规则自动隐藏），我们的
  `room.queue` / `room.dequeue` / `room.queued` 版本（`QuickMatchPanel`）接回同一条创建路径，按 `HAS('room.queue')` 开。
- **本房模组**：`ModPicker` / `roomMods.buildCreatePayload` / `buildJoinPayload` / `RoomModsPanel` /
  `mods/align.js` 对齐闸（模组没就绪就不给「准备就绪」按钮）全部移植。
- **助战 / 聊天**：`SupportButton` 进大厅顶栏与房间顶栏（`test/ui/support.test.js` 钉的三处入口）；`ChatPanel` 回房间。
- **S.W.E.E.P.报告 / 大厅背景 / 难度示意图 / 转场**：包版自己就有（`SweepPlate`、`HubRadar`、`.proto-stage`、`tr-*`）。
- **外观链路**：`loadout.js` 的取图仍走 `ui/portraitChain.js`（包版比上游多两处取图点，一并接上）。
- **`prepLoadout` 客户端半**：`loadout.js` 的两处相位判据仍读 `currentLoadoutLockPhases()`，不回写死 `PHASE.INFO_CHECK`。
- **`screens/lobby.js` 的导出面**：`DEFAULT_DIFFICULTY` / `parsePlaytestParam` 继续从它转发导出 —— 包版这两个符号是
  0 处，漏了这一步 `screens/playtestLink.js` 会直接白屏（`main.js` 静态 import 它）。

### 业主需要知情的两件产品级变化

- **包版房间不再提供「添加 AI 队友」入口**：空席位现在是「邀请」与「搜寻中」，AI 补位那条路换成精确搜寻 /
  matchmaking（包版连 `fillBots: false`）。服务端的 `room.addBot` 仍在，缺的只是界面入口。我们**没有**擅自把旧按钮
  加回去（那会改包版的房间设计），报业主裁定。
- **可选件 `optional/room-card` 未装**：它**不是**我们说的「房间模组回显」（那是 `roomMods.js` / `RoomModsPanel`），
  而是**名片干员同步**（`room.card`，让队友看到彼此选的立绘）。装它要改 `shared/protocol.js` + `server/lobby.js` 并**重启**，
  与「本次不动协议」「发版由业主走流程」两条冲突，故按包 §0「由主人择时」留待裁定。

### 判据

- `node --test --test-concurrency=2`（全量一次，冻结树上）：`tests 8816 / suites 916 / pass 8811 / fail 0 / cancelled 0 / skipped 5`，用时 **739 s**。并发降到 2 之后原先那三条负载抖动（`test/lobby.test.js:575` websocket、`:593` 限流、`test/packMatchMsg.test.js:247`）**一条都不再红** ⇒ 判为全量并发下的负载抖动，不是回归；每条单独跑也全绿（`test/lobby.test.js` 73/73、`test/packMatchMsg.test.js` 47/47）。**装前基线核不到**（`_up` 里的基线发行包不带 `test/`，无法在装前树跑同一套判据）。
- `test/roomSeatCap.test.js` 三处断言按新 DOM / 被取代的文案重钉（`.seats--dense` → 包版 `.rs--big`；
  `.room-bar__opts` → ⚙ 浮层里的 `RoomOptions`；同盟卡那条被包版改写的 msgid），行为断言一条未放松。
- `node tools/i18n.mjs check --all --strict`：四包 1435/1435（新增 101 条逐条翻译、占位符逐个保留）。
- `npx eslint`：改动文件 0 error（8 个 warning 全部继承自包版自己的文件）。
- `npm run check:imports` exit 0；`npm run typecheck` 仍有 6 条既有报错（`shared/formProjection.js` / `shared/morph.js`，
  这两个文件本次一个字节未动，属装包前既有状态）。

## 0.18.3-0.2.6 — 2026-10-13

**上游底座从 0.2.5 抬到 0.2.6，并按我们自己的分批节奏把这一版整份吃完。** 上游这一版是 **93 个文件 / +5750 −254 行
/ 58 个提交**（以 `git diff v0.2.5 v0.2.6` 为准；上游更新包 `UPDATE.json` 只记 67 个文件，一律以 diff 为准）。
本仓库自己的版本仍是 **0.18.3**，发行 tag 是 **`v0.18.3-0.2.6`**；`shared/constants.js` 的 `UPSTREAM_VERSION`
由 `'0.2.5'` 抬到 `'0.2.6'`，而 `APP_VERSION`（`0.18.3`）、`PROTOCOL_VERSION`（`2`）与
`MOD_API_VERSION`（`1`）**一个都没动** —— 这一版没有改协议形状，也没有改包的接口面。

### 我们怎么吃的：四批，各自有判据

上游那一版同时动了资源、服务器、客户端渲染与文档，我们的树在这些方向上各有自己的改动，所以没有整份照搬，按四条
互不重叠的线进场，每条线都真跑判据（不是「文件在、行为是旧的」）：

- **① 美术资源批** —— 上游缺的 **114 个本地客户端文件**落进 `public/assets/local/**`，与完整资源包**逐文件同哈希**
  （1725 个文件），`data/local-assets.json` 同步更新、各战场官方场景可提取。
- **② 服务器流量层** —— 取上游新增的 `shared/assetPaths.js` 与
  `server/http/{assetIndex,assetViews,traffic}.js` 及四个测试；`index / routes / static / websocket / config /
  files / media` **留我们的骨架、接上游的能力**（流量计数、素材内容哈希、brotli、permessage-deflate 自 1 KB 起、
  `/healthz?traffic=1`）。判据：`test/{asset-index,asset-paths,traffic,ws-compression}` 全绿 + 既有全量 `fail 0`。
- **③ 客户端渲染与设置层** —— 本版正文里 §33.5–§33.11 那几件事。`render/{spine,impostor,materials}.js`、
  `render/app/tune.js`、`screens/bandDraft.js`、`ui/guide.js`、`ui/fieldHost.js`、`ui/gameLogic/phases.js`、
  `server/sim/**/op-wisdel.js`、`tools/local-extract/extract.py` 与上游**逐字节相同**，直接取；
  `render/units.js`、`board3d/{scene,layout}.js`、`ui/settings.js`、`ui/gameLogic/settings.js` 与上游 v0.2.5
  **本来就不一样**（我们有自己的 `formsFor` 形态增量通道、大地图背景缩放、逐干员配音与工坊两个开关），所以做
  **三方合并**而不是覆盖。**接线层也必须一起走**：`test/render` 的两条判据只认 0.2.6 的 `render/app.js`，而
  「落地音」需要 `audio.js deployCue`、回合开始重播需要 `screens/game.js` 接 `roundStartReplay`、
  `ui/gameLogic.js` 要转发 `deployOrder` —— 这几件在上游那一版里同属一条改动，漏一件判据就红。
  判据：`test/render` **661 条 / 0 红**、`test/ui` **843 条 / 0 红**、**六族 golden 一次没动**（roster 49 /
  bonds 46 / fields 22 / matches 20 / standins 10 / diy 140 全部 match，**没有跑 `golden:update`**）、
  全量 **8803 条 / fail 0**、`check-imports` exit 0、mod 闸门 `check-packs.mjs --engine …` exit 0。
- **④ 文档与版本次**（就是这一节所在的那一批）—— `UPSTREAM_VERSION` 抬号、本文件、`README.md`、
  `docs/DESIGN.md` 的章节表与版本段落、`docs/history/0.2.6.md`（**§33**）、`docs/prompts/*` 的基线声明，
  以及上游那几份参考文档里与本版事实有关的部分。

### 我们保留了什么、为什么

- **形态增量通道（`shared/packForms.js formsFor`）**：`render/units.js` 里三处查 `FORMS` 的地方走
  `formsFor(FORMS, spine)` 而不是直接索引 —— 这是 **§28.29** 的包层能力（包声明 `assets.modForms`，第一方优先
  合并），上游 0.2.6 把 `units.js` 整份重写了，所以这里做的是「以上游为底、把我方那三处重新贴回」。
- **工坊与大厅那一层**：`ui/{transitions,hubBackdrop,matchFlow,protocolScene}.js`、`screens/sweep.js`、
  `public/css/**`、`shared/{workshop,modSurface,enabled}.js`、`server/{lobby,modModules}.js` 本版**一个字没改**。
  0.2.6 换了客户端渲染底层，所以这一层专门做了 **「UI-B × 0.2.6 联跑」**复验：大厅 / 房间 / 编队三页
  pageerror **0**、console error **0**，五件独有功能（座位上限滑杆、快速匹配、助战入口、房间模组回显、聊天）
  逐项实测在位可用，四个导出仍在，三视口预算（1440×900 / 1366×768 / 1280×720）**全 GREEN**。
- **i18n 走管线，不照抄文件**：我们的语言包比上游多 **122 个键**，直接拿上游的 json 会把这些键整片删掉。上游本版
  新增的两条（「弹药数量」与它的说明）按 `tools/i18n.mjs` 的规矩补进四个语言包；`en` 100 % / 0 errors，
  `ja` / `ko` / `zh-TW` 各 58 条缺译是 0.2.5 起就有的既有欠账，与本版无关。
- **协议与包接口面不动**：`PROTOCOL_VERSION` 仍是 2、`MOD_API_VERSION` 仍是 1 —— 上游这一版没有改推送帧的形状，
  也没有改包能写的接口，所以按「形状变了才抬号」的规矩不抬。

### 上游这一版带来了什么

规则面只有一条（魂灵之影只落在场上的部署格，#557 / PR #558），其余全是流量、渲染与界面：静音时不下载背景音乐、
1 KB 以上的 WebSocket 消息压缩、素材地址带内容哈希长期缓存、brotli、教程图 WebP、`/healthz?traffic=1` 与诊断里的
下载量行、官方场景光照改回官方值（#549）、显示官方场景时补画装置板（#569）、最后一个未选策略的玩家不再看到可点的
「跳过」（PR #546）、每回合开始按部署顺序重播入场动画与落地音（PR #416）、设置新增「弹药数量」（PR #552，默认关）、
单位多时缓存画面裁切与残影的修正（#542）。逐条的依据、实测数字与 `[ASSUMED]` 标记写在
[docs/history/0.2.6.md](docs/history/0.2.6.md)（**§33**；上游自己那一章是它的 §31，我们的章节号是全局且已用到 §32）。

### 3D 棋盘：官方场景在本版真渲染过

第 ① 批落的官方场景本版第一次进浏览器验：`node tools/doctor.mjs` 报「本地客户端美术（可选） 1658 项，3D 棋盘
可用，**已提取各战场官方场景**」，11 个战场逐个在 headless Edge 里真渲染，**pageerror 0 / console error 0 /
HTTP≥400 0**，画面落 `_up/up026c-shots/board3d_*.png`。

### 门槛（本版实测）

`test/render` 661 条 / 660 过 / **0 失败** / 1 跳过（`RENDER_E2E=1` 门控）· `test/ui` 843 条 / 839 过 /
**0 失败** / 4 跳过 · 全量 `node --test --test-concurrency=4` **8803 条 / 8798 过 / 0 失败 / 5 跳过**（531.0 s）·
`npm run golden` exit 0（六族 **49 / 46 / 22 / 20 / 10 / 140** 全部 match，六份语料逐字节未动）·
`node tools/check-imports.mjs` exit 0（`server/sim/nodeData.js` 的 3 处 `sim-node` 是既有基线）·
mod 闸门 `tools/check-packs.mjs --engine …` exit 0（`packs/` 10 个 + `demo/` 3 个全部装上）。
牙证明（本批新加的一条判据）：把 `shared/constants.js` 的 `UPSTREAM_VERSION` 改回 `'0.2.5'` ⇒
`test/docs-paths.test.js` 当场红（`'0.2.5' !== '0.2.6'`：「UPSTREAM_VERSION 是 0.2.5，而 docs/history 里最新的是 0.2.6」）；
把 `README.md` 的「本仓库当前的底座」改回 0.2.5 ⇒ `test/promptBaseline.test.js` 红，点名 `README.md:638`
（并会给全 `:427 / :680 / :735` 与 `docs/prompts/README.md:7`、`docs/prompts/kit.md:22` 那几处）；
把 `lobby.js` 里 `seatCapRange` 的接线去掉 ⇒ `test/roomSeatCap.test.js` 红（`max: 4` 对 `max: 20`）。

---

## 0.18.3-0.2.5 — 2026-10-13

**把「创意工坊说明」真正放进四个包，并把界面里那三个真缺口补上。** 上游游戏本体仍是 **0.2.5**，发行 tag 是
`v0.18.3-0.2.5`。

### 四个包里第一次带上了「怎么做包」

业主的原话是「发布四个包，并且包含创意工坊说明」。此前四个包里**一个字都没教人做包**（包内有 238 KB 的
`docs/WORKSHOP.md`，那是**规则**，不是**入门**；而且界面里没有任何一句话指向它）。本版把入门层随包发出：

- 新增 **`docs/START-HERE.md`**（四步做一个包：复制模板 → 改三处 → 导出 → 上传；每一步都写清「输入 / 敲什么 /
  成功看到什么 / 最常见失败原因」）、**`docs/errors.md`**（错误码白话表）、
  **`docs/task-01-换个立绘.md`** 与 **`docs/task-02-加个干员.md`**。
- 新增 **`docs/my-first-pack/`**：一个**真跑过**的模板包（`pack.json` + `assets/portrait.png`，
  共 438 字节），它是 `START-HERE.md` 第 1 步要复制的那个起点。
- `tools/package.mjs` 的名单相应扩了：`PLAYER_WORKSHOP_DOCS`（上面四份）、`PLAYER_DOC_DIRS`（`docs/examples/`）、
  `PLAYER_WORKSHOP_REFS`（`WORKSHOP.md` / `STANDARD-PACK.md` / `MOD-SURFACE.md` / `EDITOR.md` —— 入门层指向它们，
  包内断链等于把读者引到 404）、以及 `workshop/README.md`。
- 包内入口两处：包根 `README-开箱即用.md`（`scripts/make-windows-bundle.mjs` 的 `bundleReadme()`）加了一节
  **「做自己的工坊包」**（三条路 + 六份文档的对照表），并打开 `workshop/` 就能看到的那一份
  `workshop/README.md` 首行加了指路。
- **同步纪律写进了文件头**：`docs/START-HERE.md` 与 Mods 仓的 `BEGINNER.md` 同源，**改一边要改另一边**。

### 界面：A1–A5 + B1（业主说过「界面没优化过就一起优化」）

- **A1** 包管理页的「说明」面板以前**一句都没提过文档**（而服务端早就把 `/docs/**.md` 只读地挂出来了）——
  现在给《五分钟上手》《错误码白话表》《换个立绘》《加个干员》《包格式全解》五个入口。
- **A2** 九个页面顶栏共用加一个 **`帮助（五分钟上手）`** 链接 —— 这是界面里第一次出现说明书入口。
- **A3** 导出按钮改成 **`导出投稿件 <包id>.zip`**，并补一句「**这个 zip 的形状就是站点要的**：`pack.json`
  直接躺在最外层，不要手工重压」。这一句消灭的是「我要不要再套一层文件夹」那个死结：仓库里讲装包（要顶层目录）
  与讲投稿（要扁平）是两份不同的文件，界面上一句话都没说过。
- **A4** `覆盖同名包（--force）` 改成 **`覆盖机器上同名的包（危险：会先删掉 workshop/<包id>/ 里已有的那一份）`**
  —— 命令行词直接上界面，作者看不出它删东西。
- **A5 新增 `editor/ui/errHints.zh.js`**：十条最常撞的错误码（`EMPTY_PACK` / `PACK_ID_COLLISION` /
  `ASSETS_NEED_LICENSE` / `PACK_ID_MISMATCH` / `PACK_UNKNOWN_FIELD` / `BAD_API_TYPE` / `ART_NEEDS_ASSETS` /
  `TRAIT_GRANT_BAD_SHAPE` / `TRAIT_GRANT_EMPTY` / `TRAIT_GRANT_UNKNOWN_BOND`）逐条给「一句人话 + 一条修法」，
  在 `pack.js`（加载器拒绝）与 `app.js`（逐记录校验）两条渲染路径上接线。**查不到就回落显示 `[CODE] 原文`，
  绝不静默** —— 引擎里有一百多条码，没进表的那些不能让作者看到一片空白（有测试钉住这条回落）。
- **A6** 「以模板新建」的副标题补上它**不是**「改官方那位」：要换官方干员的立绘 / 数值，走
  「包管理 → 覆盖官方记录」——堵住最高频的一次误操作。
- **B1 界面里第一次能按到「真引擎校验」**：包管理页新增 **`校验这个包`** 按钮与结果面板
  （装了没装 / 必须修的几条 / 只需留意的几条，每条都给码、人话、修法、引擎原文）。
- **一处订正**：Mods 仓 `README.md` 那句「在游戏的工坊界面能看到它」**与代码不符**（`public/js/screens/`
  的 24 个屏里没有工坊屏）—— 改成实况：看启动日志 `[workshop] applied <n> pack(s)` 与游戏内容变没变。

### 校验器：判据搬到 `shared/`，CLI 与界面从此是同一个函数

B1 要的是「按一下给我结论」，而那条结论必须与 `node tools/workshop-validate.mjs` **一致**。判据原先整个住在
`tools/workshop-validate.mjs` 里，而那是**维护者工具**（不在 `tools/package.mjs` 的 `PLAYER_TOOLS` 里、不随玩家包
发出）—— 编辑器服务端 import 它会当场崩。

- 判据本体搬进 **`shared/workshopValidate.mjs`**（随包发出、编辑器与游戏共用的一层）；CLI 变成薄包装
  （解析参数 → 调同一个函数 → 打文本），**规则一条都不在它里面了**。
- 新增只读端点 **`GET /api/packs/<包id>/validate`**：调同一个 `validateWorkshop`，把报告剪成「这一个包」的，
  逐条给界面渲染。**只读**：`loadWorkshop` / `loadData` 都只读文件，没有写盘分支；只认 GET；包 id 走
  `PACK_ID_RE` 挡住路径穿越。测试里核过「GET 之后磁盘上一个字节都没变」。
- **报告形状一字未改**（`--json` 的逐包 `issues`、`itemIcons` / `art` / `support` 计数、`engine`、各分层数组），
  所以原有判据一条都没动，只是**加**了一层 `checks[]`（按层打平，带 `pack` 归属）给界面用。
  收尾还加了一条**计数自检**：入账条数必须等于报告里真实存在的条数 —— 同一件事被数两遍会当场抛错，
  而不是安静地给一个翻倍的总数。

### 测试

- 新增 `test/errHints.test.js`（18 条）：十条码逐条、英文界面也有人话、**未知码必须回落原文**、
  只读端点的读 / 权限 / 路径穿越 / 与 CLI 同一结论。带牙证明：去掉端点接线 ⇒ 3 条红；让白话表永远查不到 ⇒
  2 条红；让渲染恒返回空串 ⇒ 2 条红。
- `test/workshopValidateRoutes.test.js` 那条源码级断言（「判据只此一处，不养第二份保留名单」）跟到判据**现在
  所在**的文件（`shared/workshopValidate.mjs`）—— 它钉的是那条纪律，不是某个文件名。
- `test/package.test.js` 的清单期望跟着新名单走（只改数字与路径，判据一条没弱化）。

## 0.18.2-0.2.5 — 2026-10-13

**补丁版：把从来没跑过的两套浏览器 E2E 真跑一遍，并修掉渲染套件挡住它们的那处基座缺陷。**上游游戏本体仍是
**0.2.5**，发行 tag 是 `v0.18.2-0.2.5`。

### 渲染套件的 GPU 基座（本版唯一的代码改动）

- **`test/render/{board3d,fieldview,recovery}.browser.test.js` 原先硬编码 `--use-angle=metal`** —— 那是 macOS 的
  ANGLE 后端。在 Windows 上这个名字不是一个后端，ANGLE 于是回落到 **Microsoft Basic Render Driver**（WARP，纯
  软件）；而产品自己的 `webgl2Available()`（`public/js/render/board3d/load.js`）要的是带
  `failIfMajorPerformanceCaveat` 的上下文，软件设备给不出来 ⇒ `enable3d()` 根本不会被调用 ⇒ 3D 棋盘
  `on: false` 而 `error` 为空。**38 条 board3d 判据**就是这么红的，报错原文只有一句 `3D board on ()`。
- **改法只是让基座能在本平台跑起来**：这三处启动参数改用仓库里早就有的 `gpuArgs()`（`tools/perfbench.mjs`；
  `battle-perf.browser.test.js` 一直用它，`test/perfbench.test.js` 也一直钉它）—— Windows → `d3d11`、
  macOS → `metal`、Linux 不指定。**断言一个字没动。**
- **新增基座自检**：`test/helpers/gpu.mjs` 的 `assertRealtimeGpu()` 在三套的 `before()` 里先建一个
  `failIfMajorPerformanceCaveat` 上下文并读出 `UNMASKED_RENDERER_WEBGL`；拿不到、或后端是 WARP / SwiftShader /
  llvmpipe 这类软件设备，就**当场响亮失败并点名后端**，不再留一句空 error 让人猜。`test/render/gpu-harness.test.js`
  用假 Browser 钉住这两条（5 条纯单测，不需要 GPU）。
- 实测（本机 Edge = Chromium 内核，`Edg/156.0.4314.15`）：改前同一页 `board3d.on=false, error=null, fps 59.8`；
  改后 **`on=true, calls=9, fps=200`、0 pageerror**，自检打印的后端是 `NVIDIA GeForce RTX 5070 Ti (D3D11)`。

### 两套浏览器 E2E 首次开跑，与逐条归因

- **`RENDER_E2E=1`（29 个文件）**：修基座前 **150 条 / 102 过 / 47 红**；修后 **141 过 / 8 红**（用时 613 s → 540 s）。
- **`SP_E2E=1`（48 个 `test/ui/*.e2e`）**：**231 条 / 202 过 / 28 红**（这一套不经 `gpuArgs()`，基座改动与它无关）。
- **`SIM_E2E=1`**：`test/sim/*.browser.test.js` 3 个文件全绿（`morph-bonds` 单跑 3/3）。
- **不为「全绿」背书**：这两套此前从未在任何机器上跑过（`581ed1cb` 的 commit message 就写着「两条 RENDER_E2E
  门控文件已搬但本环境未开 RENDER_E2E，未真跑」），所以它们**没有基线**。逐条归因的办法是**把同一批测试文件拿到
  上游 `v0.2.5` 的树上、同一台机器、同一套基座下再跑一遍**（上游 tag `v0.2.5` = `cf7a940`）：
  - **渲染侧落下的 8 条全部是「本就如此」**：`forms`（crawling 的 `*_02` 剪辑集）、`feedback1-forms`（`the change
    clip`、`重生: 'Die'`）、`feedback5-prisoners`（`enemy_1116_liprr warning` 的橙色集）、`held-pose`（`held final
    frame is pixel-identical to continual updates`）在上游 `v0.2.5` 上**报的是同一句断言**；`fieldview` 的两条
    4× 降频 50 fps 判据在上游同样红（`boss (3d): 49.5 fps`），本机复跑时它自己在 40.5 / 42.2 / 49.9 fps 之间来回
    翻（同一条判据这一轮过、下一轮又过 2d 那条）—— 是卡在 50 fps 门线上的**阈值抖动**，不是本仓库引入的性能回退。
  - 这五个渲染文件里，`forms` / `held-pose` / `feedback1-forms` / `feedback5-prisoners` 与上游 `v0.2.5`
    **逐字节相同**，`fieldview` 只多 0.18.1 加的那 6 行。
  - **UI 侧（SP_E2E）**：同样这 10 个文件在上游 `v0.2.5` 的树上也红 **21 条**（我们 28 条）。我们多出来的集中在
    `loadout.e2e.test.js`（10 条）：它们的 `problems` 里只有 `requestfailed: …/audio/voice/{cn,en,kr}/…  net::ERR_ABORTED`
    —— 本仓库 **0.7.1 起**的**多语言配音**（`audio.voiceLangs` + 逐干员配音，`public/js/audio.js` 的
    `voiceLinesFor` / `voiceLangOf`；该文件在 `581ed1cb^` 上就已经有这套模型，比 0.2.5 的合并早得多）会按候选配音
    取音频，浏览器把没播的那几条标成 `ERR_ABORTED`，而上游后来加的这条「页面没有任何 console / 页面 / 请求错误」
    判据只认空数组（本仓库自己的 `kitimports.e2e.test.js` 反而显式过滤 `ERR_ABORTED`，可见项目一向把它当良性）。
    这条是**两位作者的设计差异 + 从未跑过的判据**，不是本版引入的行为变化。
  - `devices.e2e.test.js`（8 条）是视口 / 触屏版式的 `deepEqual` 与两条导航 `TimeoutError`：该文件本仓库比上游多
    11 行、少 5 行（本仓库自己扩的设备矩阵），上游那次同跑也红 2 条；`text-scale` 那条只在 48 文件同跑时出现、单独
    跑 10 文件时不复现（超时类）。`community-controls` 反而是**上游红 13 条、我们红 1 条**。
  - **结论：75 条红全部有归因，没有一条能归到「本版引入的回退」** —— 本版没有改产品行为。
- 静态检查（首次逐项对基线）：`npx eslint .` → **0 errors / 218 warnings**（与基线一致）；`npx tsc --noEmit --checkJs
  -p jsconfig.json` → **6 errors**（`shared/formProjection.js` 4 条 + `shared/morph.js` 2 条，与基线逐条一致）；
  `node tools/check-imports.mjs` → **3 处**违规（`server/sim/nodeData.js` 的 `node:fs` / `node:path` / `node:url`，
  与基线一致）。

### 官方战场：两条实测事实

- **没有本机《明日方舟》客户端就提不出场景**（实测）：`node tools/setup.mjs --scenes` 退出码 0 并报「没有本机
  客户端，不能提取战场场景（贴图仍取自客户端）」；`python tools/local-extract/fetch_scenes.py` 退出码 0、
  **33/33 个包**、落盘 33 个文件 / **29,714,076 字节**；`tools/local-extract/extract.py --only scene` 退出码 2
  （`No Arknights install found`），把 `--game` 指到下载目录也只能退出码 1、**落盘 0 个文件**（日志逐条
  `dependency …arts/maps/… missing`、`mesh #10210: File cab-… not found`）—— 场景的材质与网格取自客户端。
  没有客户端时游戏照常运行，3D 棋盘用**程序化金属地块**优雅退化。
- **完整包会自动带上打包机上已提取的本地资产**（实测）：`scripts/make-windows-bundle.mjs` 里 `app/` 的**代码**
  清单来自 `git ls-files`，但 `public/{assets,fonts,vendor}` 走 `copyDir` **整目录复制**，另有一步显式收
  `data/local-assets.json`。已发布的 `v0.18.1-0.2.5` 完整包里 `app/public/assets/local/**` 实测 **1611 个文件 /
  70.3 MB**、`app/data/local-assets.json` 在位（两者都在 `.gitignore` 里）。所以**谁有客户端谁提取，他打出的完整包
  就自带官方战场**（含 `public/assets/local/scene/`）。打包脚本**未因此改动**；场景本身给完整包增加的体积仍未实测
  （本机提不出，0 个文件）。

## 0.18.1-0.2.5 — 2026-10-13

**`v0.18.0-0.2.5` 的补丁版：把那一版的资产里**没有**的三笔补齐** —— ① 池权重数据（洛洛八件加权池 + 焰尾
10/10/3）与落到上游 0.2.5 的 `test/match/pool.test.js`，外加六族 golden 里按新数据重算的 6 个 matches 场景；
② 三笔欠账（打包脚本的「工作区必须干净」守卫 · `docs/WORKSHOP.md` 的历史双编号收掉并补一条无重号守卫 ·
`docs/img/*.svg` 的陈旧与矛盾数字）；③ 两个仓库的 README 与 mods 仓库的 `SKILL.md` / `AGENTS.md` / `UPLOAD.md`
按实况更新。上游游戏本体仍是 **0.2.5**，发行 tag 是 `v0.18.1-0.2.5`。**

### 池权重数据补齐（上游 0.2.5 的 PR #497）

- **`tools/build-data.mjs` 与上游 0.2.5 逐字节一致**：`pool_equip_rockr` 由「4 件均匀」改为路标月报 #2 实测的
  8 件加权（维式重锤 10 / 战栗维式重锤 2 / 坚固维式重锤 2 / 加速维式重锤 2 / 灼燃维式重锤 2 / 有限加速器 1 /
  护盾无人机 4 / 激光发射器 4），`pool_char_pinus` 由 `45/45/10` 改为 `10/10/3`，共 4 行。
- **`data/choices.json`** 由 `node tools/build-data.mjs --offline` 重跑生成（未手改产物）：16 个池里**只有这 2 个变**。
- **`test/match/pool.test.js` 落上游 0.2.5 的版本**：单跑 **11 条真绿**（不是跳过），逐个字段真跑加权与去重路径。
- **六族 golden 里只有 `matches` 变、恰好 6 个场景移动**（`coop2-NORMAL-1-coverage-standins` · `coop2-NORMAL-3` ·
  `coop2-NORMAL-8-serverrun` · `coop3-ABYSS-5` · `coop4-ABYSS-7` · `coop4-FUNNY-6`）：**没有用 `golden:update`** ——
  在仓库外按 `goldenDocument` / `stringifyGolden` 生成六份、校验定义集与移动集合后才拷回；场景 id、`about` / `fast`
  逐字不变，UNEXPECTED 0 / PENDING 0。其余五族**逐字节未动**。

### 三笔欠账

- **打包脚本加「工作区必须干净」守卫**：`scripts/make-windows-bundle.mjs` 与 `scripts/make-update-package.mjs` 共用
  同一份实现 —— 清单来自 `git ls-files`、内容来自磁盘，工作区脏就会打出与 tag 对不上的包，所以有未提交改动就
  直接拒绝；`--allow-dirty` 是显式放行并打印风险。配套 `test/windows-bundle.test.js` 两条判据（纯函数 + 真跑一次脚本），
  `docs/DEPLOY.md` 与 `docs/WINDOWS.md` 两处说明同步。
- **`docs/WORKSHOP.md` 的历史双编号收掉**：目标引擎（`target`）那一节由 **§1.23** 改号为 **§1.26**（§1.23 归「逐格加开关」，
  CHANGELOG 与 `docs/design/mod-layer.md` 两处引文指的正是它），§1.24 里指 `FOREIGN` 的那处编号跟着改；顺带把
  两处闭集数字按实测改准（顶层键 34 → **35**，与 `PACK_FIELDS` 实测一致）。新增守卫断言「`docs/WORKSHOP.md` 无重号
  编号标题」—— 判据钉在**号**上而不是整行标题上，因为重号的两节标题文字必然不同（按整行判一条都抓不到）。
- **`docs/img/*.svg` 的 5 处陈旧 / 矛盾修正**：`cap-01-layers.svg` 的「上游 0.2.4」改为 0.2.5、「behaviour（表空）」
  改成实况的 4 格、补 `target` 与依赖 / 互斥（原来图与 README 正文直接矛盾）、「mod 仓库（25 条）」改为**条数以
  `mods/index.json` 为准**（实测 30 条）；`cap-02-pack-lifecycle.svg` 的「顶层键 32」改为**实测 35**；
  `cap-03-submission-pipeline.svg` 的「今天 3 个包」改为**实测 8**（`packs/` 目录）。三份 SVG 均过 XML 语法校验。

### 两份 README 与 mods 仓库

- **引擎仓库 `README.md`**：「Forge 现在能干什么」补四行已合入的面（特质授予盟约 §28.49 / 宿主 lane §28.44·45 /
  `target` §28.46 / 依赖与互斥 §28.48）与登记册一行（§28.47，注明编辑器未接）；「还不能做什么」把编辑器未接登记册、
  `server.modules[].channels` 不存在、没有热重载三条写明白；能力图与能力总表按实况对齐；英文节同步。
- **mods 仓库 `README.md` / `SKILL.md` / `AGENTS.md` / `UPLOAD.md`**：`trait.grantsBonds` 由「在途 / 未合入」改为
  **已可用**（§19.7，三个读取点都调同一份判据），并留下「上一版写在这里的 `trait.grantsBonds` 已经落地」的对照。

### 门槛（发布前全绿）

`node --test --test-concurrency=4` **8642 条 / 8636 通过 / 0 失败 / 6 跳过**（263.5 s，两轮一致；跳过全是 Chromium / 素材门控）·
`npm run golden` exit 0（六份语料 **49 / 46 / 22 / 20 / 10 / 140** 全部 match，只有 `matches` 的 6 个场景按上面的新数据
重算）· mod 闸门 `tools/check-packs.mjs --engine …` exit 0（`packs/` 8 个 + `demo/` 3 个全部装上）。

---
## 0.18.0-0.2.5 — 2026-10-13

**本版吃上游 0.2.5：规则面（浮游族的本体一击、受击格四舍六入五成双）、界面面（官方伤害数字默认关、盟约叠层音效）、
工具面（打包脚本、`/dev/sim-check`、场景提取）三条线一并并入；上游游戏本体升到 **0.2.5**，发行 tag 是
`v0.18.0-0.2.5`。**

### 规则（按官方，上游 0.2.5）

- **受击格改用官方四舍六入五成双**（PRTS 作战机制，PR #520）：`body.js` / `targeting.js` / `battle/queries.js` 的
  取整全走 `detmath.roundHalfEven`；被挡在场地边缘的敌人被 `FIELD_EDGE_INSET` 按在边线内侧那一格，不会因为边号是
  奇数而落到场外（`battle/spawns.js`）。
- **驭械术师的浮游改成本体一击 + 未释放浮游的附加伤害**（PR #537）：`funnelMul` 与本体倍率分离，附加实例带
  `addition, funnel` 标签并共享 `attackId`，一次天赋掷骰；`funnelBodyHits: 0` 是「只要浮游不要本体」；再部署与
  换目标立刻重置斜坡，自由移动保留（PR #536）；洛洛 S2 在目标离开攻击范围后继续锁定（PR #535）。
- **只改普攻的技能保留干员自己那一击**；要塞职业自身格也满足基础开技条件。
- **联防阿戈尔开场不再二次结算吞噬**：HP/SP 恢复推迟到全部开场效果之后，保留精确比例与小数生命。
- 自在重生后的无敌期不再被普攻或需要可选目标的自动技能锁定（#510）；谢拉格不融冰、催泪瓦斯改「造成伤害时」判定，
  含持续伤害（#489）。
- 首领配对改为**每局随机**、准备期至开战固定，隐藏首领沿用同局分组。

### 对局与经济（上游 0.2.5）

- 固定赠品不再被共享库存阻断（#488/#491/#495）；已展示的干员商店牌与奖励牌不再因随后库存耗尽而领取失败（#498）。
- 调度中心 4 级的五阶晋升奖励可以出现五阶自选（#515），自选来源是 `diyStockEntries`（本作把上游那一处与我方
  100 座变体的主池分派点 `mainPool()` 合成在一条语句上）。
- Touch 外勤医疗按本局团队权益保留：持有者淘汰或退出后不再使下一场医疗消失。
- AI 选开局策略与构筑重心时软性让开仍在场队友已经选择的阵营（#514）。

### 界面（上游 0.2.5）

- 设置新增「官方伤害数字」（默认关闭，#412）：只按 PRTS 红字规则显示红色整数，以及本该出红字却被闪避的 MISS；
  判定在 `server/sim/damage.js`，客户端只画。
- 补齐回合开始、机变、休整期和战斗中的盟约叠层提示音（#482）：`m.layer` 由服务端在**真实备战相位**发出，
  重连与结算回填不补播，同类最多一路。
- 标题画面页脚新增「项目仓库」链接；敌血条头顶高度、AI 托管遮罩、攻击后模型多挥一次（#506）等修正。

### 有意与官方不同的调整

- **萨卡兹枯朽战士 / 组长**：上游 0.2.5 把「沉默时死亡不留污染秽蚀」的理由改述成维护者的实机回忆，并写明它与
  PRTS / 游戏内文字「不可沉默」相反。**本作不采纳该改述，也不采纳它的断言** —— 理由仍是 0.2.0 起的客户端模板读法
  （battle prefab 的 `projectile_on_killed` 先查 `CheckAbnormalFlag SILENCED`），行为是**这两个键可被沉默、沉默状态
  下死亡不留污染秽蚀**（GitHub #470 拒）。钉子：`test/content/enemies_bosses.test.js` 的具名判据
  `#470 拒: …可被沉默…`，记录见 `server/sim/content/enemies/archetypes.js` 与 [history/0.2.5.md](docs/history/0.2.5.md) §32.32。
- 本作 `APP_VERSION` 保持 **`0.18.0`**（拒上游把 `APP_VERSION` 改成 `'0.2.5'`；本仓库的发行号自己的那一半），
  `UPSTREAM_VERSION` 由 `'0.2.4'` 抬到 `'0.2.5'`。

### 门槛（发布前全绿）

`node --test` **8638 条 / 8632 通过 / 0 失败 / 6 跳过**（三条支线整合后的实测；跳过全是 Chromium / 素材门控：批2 带进来的
`test/ui/bond-audio.e2e.test.js` 就是 `5 跳过` → `6 跳过` 的那一条） · `npm run golden` exit 0（六份语料 **49 / 46 / 22 / 20 / 10 / 140**
全部 match；本版重算 66 个场景，与上游两 tag 的差集逐条一致，见 §32.34）· `--twice`（第二遍倒序）identical ·
`GOLDEN_FULL=1` 9/9。

## 0.17.0-0.2.4 — 2026-10-12

**这一版把「给模组用的那些面」收成一套：`behaviour` 四格全部落地，宿主两条路径表、`pack.json.target`、mod 登记册、
跨包依赖裁决与 `trait.grantsBonds` 一并并入。** 上游游戏本体仍是 **0.2.4**，所以发行 tag 是
**`v0.17.0-0.2.4`**；`PROTOCOL_VERSION` 仍是 **2**、`MOD_API_VERSION` 仍是 **1**、`UPSTREAM_VERSION` 仍是
**`0.2.4`**。默认游戏行为**逐字节不变** ⇒ **不需要 `golden:update`**。

### `behaviour` 四格：开关表从空表变成四格（第 8 刀）

上一版（0.16.0）交的是**通道 + 守卫**本身，那一版**一个开关都没有**；这一版把四格补齐，并顺手把两处语义收进
同一份判据。

* **`shopBias`**（投稿 `b293e061b38f`）——商店装备槽**偏向已激活盟约的装备**。
* **`prepLoadout`**（投稿 `8b4e5da55c58`）——**休整期也能改技能与模组**（客户端那半也在这一版补上）。
* **`morphPairing`**（投稿 `19ea65909cf6`）——变形同构体的**配对规则**：三处读取点收成**一份判据**（原来是三处
  各写一遍，改一处漏两处）。第 7 段槽位语义在这一格落地：变形同构体**不占位**、**每名干员一件**、**第三件顶掉
  真占格的那两件**。
* **`unequip`**（投稿 `79de9ff03518`）——**装备拆卸**，也是本层第一条「开关 + 新意图」：加一个 `behaviour`
  开关会连带加一条 C2S 意图，同步点不止一处，`DESIGN §28.43.2` 把「加意图清单」写成显式全表。
* **两条门禁**把「文档说 `BEHAVIOUR_SWITCHES` 今天是一张空表」这句话与代码钉在一起 —— 那一句是**按时间叙述**，
  这一版之后它就该红，红在文档上而不是让人猜。

### 宿主 lane：两条路径表的移植（DESIGN §28.44 / §28.45）

- **§28.44 升级路径表**（PR #4）：宿主用**数据**注册 WebSocket 升级路径，同一条端口上跑第二套协议。
- **§28.45 请求路径表**（PR #5）：宿主用**数据**注册命名空间子树与方法（含 `POST`），模组自己的页面与自己的
  写入口不再靠改引擎。
- 两处「Numbering」段原先引用了本树**不存在**的 `§28.43.4`，验收补缺时一并修掉（引用指错行不会有人踩空，
  但会让人以为那一节不存在）。

### `pack.json.target`：一份清单两个宿主读得懂（DESIGN §28.46）

**`foreign` 三面接线**（移植 PR #3 收尾）：`target` 声明的是「这份包写给哪个宿主」，缺省 `forge`，`stardust`
是声明型 —— 三面（装载、登记、作者侧校验）都读同一个字段，所以**跨宿主误用不再静默通过**，而是被点名。

### mod registry 与跨包裁决（DESIGN §28.47 / §28.48）

- **§28.47 登记册**（移植 PR #3）：**装过什么 / 操作者启停过什么**落一份登记册，落点是 `SP_STATE_DIR`
  重定向的 `var/mod-registry.json`（并进 `.gitignore`：它是运行态，不是源码）。
- **§28.48 依赖 / 冲突**（移植 PR #3）：`pack.json.dependencies` / `conflicts` 在**装载期**裁决 —— 跨包的
  依赖装不上、或两个包互相冲突时，当场点名，而不是等某个玩家进游戏才发现功能少了一半。

### `trait.grantsBonds`：特质 ⇒ 盟约成员资格（DESIGN §28.49）

把「特质给出盟约成员资格」写成**数据**（纯数据叠加盟约层数），不再让每个包自己推一遍。这一刀另有 11 处
`shared/workshop.js` 引文修正：其中 1 处是本刀漂移、10 处是在**父提交上就已经指错**的旧账。

### 作者侧校验器读 `coreRouteShadow`（PR #6）

作者侧校验器原先**自己算**一遍路由遮蔽，于是「会被丢掉的 `routes` 声明」照样发 **VALID** —— 作者以为声明生效了，
游戏里没有。现在它读**服务器那一份** `coreRouteShadow`，同一份判据只有一处实现。

### 文档判据与若干修正

- 新增两条**文档判据**，把「按时间叙述」与「现在时断言」分开，避免把历史叙述误判成违规。
- `docs/prompts/kit.md` 一处 `server/sim/Battle.js:149` → `:150`、`:113` → `:114` 的引用位移重指；
  `docs/WORKSHOP.md` 加一条判据（走自选池的干员在 `data.chess` 里没有棋子是**正常形状**，别误报
  「永远进不了游戏」）；`docs/design/mod-layer.md` 修 8 处 `WORKSHOP.md` 引用；`docs/MOD-SURFACE.md`
  把 `morphPairing` 槽位半条的冻结锚点点名。
- 测试平台修复：浏览器套件截图落盘改用 `fileURLToPath`（Windows 上 `new URL(...).pathname` 会解成
  `E:\E:\…`，那是**测试工具**的错，不是产品的错）。
- `support/index.js` 补 3 行再导出，把引擎已有的 5 个原语交给工坊 kit（**只增导出**，不改既有行为）。

### 门槛（发布前全绿）

`node --test` **8367 条 / 8362 通过 / 0 失败 / 0 取消 / 5 跳过**（357.9 s）· 三件套
（`docs-consistency` / `docs-paths` / `promptCitations`）**39 / 39** · `npm run golden` exit 0
（六份语料 49 / 46 / 22 / 20 / 10 / 140 **全部 match**）· mod 闸门
（`tools/check-packs.mjs --engine .`）**exit 0**（`packs/` 8 包 + `demo/` 3 样板全部装上）·
`data/` 与 `test/golden/` **零改动**。

---
## 0.16.0-0.2.4 — 2026-10-12

### 对局战绩与可选账号（第 2 刀）

**战绩落盘 + 可选账号口令库（docs/RECORDS.md）。** 今天 `playerId` 每次连接都是新的，所以「我上一局打得
怎么样」换个会话就找不回来；这一刀给两样东西：一次完整结算落一条战绩，以及一个**默认关闭**的账号层（账号名 →
跨会话稳定的 `playerId`，口令由玩家自己持有）。

* **开关是显式的 `SP_ACCOUNTS=1`，不是「某个文件恰好存在」。** 没有它时 `AccountStore` 与 `MatchRecords` 都
  **不构造**：`hello` 里没有认证那一段、结算点不落盘、`GET /api/records/account/<NAME>` 回 404。**老客户端握手
  逐字节不变**（`playerId` 还是那 10 位十六进制临时 id）。
* **口令**：每账号 16 字节随机盐 + scrypt（`N=2^15, r=8, p=1`），`timingSafeEqual` 比较，**永不落明文、永不回显**，
  落盘 `0o600`。登录失败不区分「账号不存在」与「口令不对」（那会是账号枚举）；注册才分开
  `NAME_TAKEN` / `WEAK_PASSWORD`。坏库 / 版本不对 ⇒ 抛（fail closed）。
* **限流按客户端网络键**（`TokenBucket(0.1, 8)`）加同连接不并发派生 —— 一次 scrypt 是几十毫秒单核 CPU，没有这道
  闸门口令库就是一个 CPU 放大器。
* **改密入口本版不存在**（业主裁令）。投稿带的是 `POST /api/account/password` + 站点级共享 `SP_ADMIN_TOKEN`：共享的
  管理员密钥不是玩家的口令，而且它会让「必须提供旧口令」变成装饰。连为它服务的脚手架（`sameSecret` /
  `readJsonBody` / `adminToken` / `MIN_TOKEN_LENGTH`）都没有实现。将来要代改，另立一次性重置票据的设计。
* **战绩落盘有界**：JSONL 追加日志（行首 `v` = 行格式版本；坏行与未知版本**跳过并告警**），`byPlayer` ≤ 20000、
  `byRoom` ≤ 5000，追加到 5000 行时**原子压缩重写**（临时文件 + `rename`）。行数硬上界 `20000+5000+5000`。
  **代价**：压缩丢弃不再被索引引用的历史局 ⇒ 这不是一份可归档的战绩史（`SP_RECORDS_FILE` 指到会备份的地方）。
* **公开战绩面收窄**（业主裁令）：`GET /api/records/<CODE>` 只给 **seat + 是否本人**；`GET /api/records/account/<NAME>`
  只回**被查账号本人那一行聚合**（队友的昵称与逐回合购卡明细都不出现，本人明细走 `records.mine`）。昵称与购卡
  明细只到房间成员与本人。`playerId` 任何档位都不出现在公开面。**房间号不是安全边界**。
* **两条只读战绩路由限流**：每客户端地址 `TokenBucket(1/s, 突发 10)`，超限 **429 + `Retry-After`**；两条共用一只
  桶。HTTP 面不受 WebSocket 的桶保护，而 `/account/<NAME>` 若不限流就是一个账号名枚举面。名字与登录同一套键
  （NFC 归一 + 小写、**精确匹配**），「账号不存在」与「存在但没打过」**同答复**（否则是存在性探针）。
* **协议面**：`hello` 加**可选** `auth` / `password`；C2S 加 `records.mine`、S2C 加 `records.latest`。
  **`PROTOCOL_VERSION` 与 `MOD_API_VERSION` 都不动**，不改默认游戏行为 ⇒ **不需要 `golden:update`**。
  `server/net.js` 的 `HEAVY_TYPES` **只**多 `records.mine`（`room.list` / `room.skins` / `user.activity` /
  `lastInputAt` 属于第 3、4 刀，投稿的补丁把它们混在一起了，这里一律不带）。
* **`sanitizeName` 一律不动**：投稿要禁 `test` / `admin` / 三位以上 `a`。那反转的是**既有判定**（脱敏 + 截断），
  会打断 `test/lobby.test.js` 与 `test/client-static.test.js` 的既有断言，客户端 `title.js` 另有一份会漂移，而且
  它**不解决顶替** —— 另议。

### 房间目录读面：`GET /api/rooms` 只报一个数（第 3 刀）

**新增只读端点 `GET | HEAD /api/rooms` ⇒ `{ "publicRooms": <int> }`（DESIGN §28.42，docs/META.md §1.7a）。**

- **一个数，不是列表**：公开面**永远只有** `publicRooms` 这一个整数字段，**不**回答房号、房主名、人数或任何明细
  —— 任何一个这样的字段都能把「数」变成对某一个房间的**侧写**。`sendJson` 回答（`no-store`），
  `POST` 等动词走既有的 `405` + `Allow: GET, HEAD` 闸。
- **管理员面不新建任何东西**：`/healthz` 的 `rooms`（= `Lobby.stats().rooms` = `rooms.size` = **全部房间数**）
  就是业主要的那个数，运维口径。**本刀不引入** `SP_ADMIN_TOKEN` 这类共享管理员秘密。
- **「公开」的定义：今天没有这个概念，所以照实说。** 引擎今天没有「公开 / 私有」这个房间属性（`inviteOnly`
  不存在，本刀**不预埋**），因此 `publicRooms` 与 `/healthz` 的 `rooms` **今天恒等**，两者共用
  `Lobby.roomCounts()` 的**同一次遍历**与同一个 `rooms.size`（solo 房算数）。`this.rooms` 只装在册房间
  （`disposeRoom` 立刻 `delete`）。`inviteOnly` 将来落地后，`roomCounts()` 是唯一该改的地方。
- **协议面一字未动**：`shared/protocol.js` 的 C2S / S2C 不改，`server/net.js` 的 `HEAVY_TYPES` 不加任何东西,
  **不引入** `ACTIVITY_TYPES` / `user.activity` / `lastInputAt`；`PROTOCOL_VERSION` / `MOD_API_VERSION` **不抬**；
  默认逐字节不变（不新增任何线上帧，`/healthz` 的字段集合不变）。
- **投稿 `7ca51de6f346` 的采纳/改动说明**（作者 **Leiothrix**，来源 `NeoPecos/Stronghold-Protocol 2cadc618`，
  基线 `sganggs/Stronghold-Protocol bc50cac0`，许可 **GPL-3.0-or-later**，原件不含游戏素材）：
  原件要的是 C2S `room.list` + `user.activity` 与 S2C `room.list` —— 整张**公开合作房间**列表，每条含房号、
  房主代号、难度、真人与 AI 人数、在线及近期操作人数、招募或对局状态，并提供加入 / 观战入口，招募房间优先，
  **独立模拟（solo）房间不公开列出**；它自己在 `SOURCE.md` 里就写明这需要引擎提供**受限的列表读面**，
  **不要让普通模组直接访问整个 Lobby 内部**。
  **采纳**：受限只读读面这一条**方向**（业主裁令收窄为「只给公开房间数 + 管理员可看全部房间数」），
  以及「不要暴露 Lobby 内部」的边界主张。
  **改动**：不做全量枚举、不做 `room.list` / `user.activity` / `lastInputAt` / `inviteOnly` / `recruitWanted`，
  不做加入 / 观战入口与招募排序，**也不预埋**这些字段；公开面只剩一个整数。
  **未采纳的原因**：整张列表需要先有一整套「公开 / 私有」房间属性、一个心跳口径和一套限流，且会把 4 字母房号
  变成可枚举的东西。**solo 房**按业主裁令**算数**（与 `stats().rooms` 同口径），与原件「solo 不列出」不同 ——
  这一处是我们**刻意**的口径差异。
- **隐私边界（照实写）**：只给数 ⇒ 不泄露房号 / 房主名 / 人数明细；但 `n = 1` 时「数」就等于暴露「有一个房间
  存在」，`n = 0` 与 `n >= 1` 的差别本身可推「现在有没有人在玩」，这个量级无法再降。而 `/healthz.rooms` **今天
  就已经公开同一个数**（默认 `HOST='::'` 全网卡绑定），所以本刀新增的信息量约等于零。
- **测试**：`test/lobby.test.js` —— body 恰好一个字段、随注册表 +1 / 离开 −1、**隐私哨兵**（建房后响应文本不得
  含该房号或房主名）、HEAD 200 无 body、POST 405、`roomCounts()` 与 `stats()` 同源
  （`publicRooms === total ===` `/healthz` 的 `rooms`）。

### 素材加载源：`pack.json.assets.mirrors[]` + `sources(ctx)`（第 5 刀）

**素材加载源：`pack.json.assets.mirrors[]` + `sources(ctx)`（DESIGN §28.40，docs/WORKSHOP.md §1.21）。**
投稿 `2a031cf0f869`（「CDN 源选择」）的作者在 `note` 里把话说得很直：**做不到改素材加载源**。这一版把那一格补上，
由两半组成 —— 数据那一半 `assets.mirrors[] = [{ id, base, sha256 }]` 说**哪些镜像被允许**，面板模块导出的
`sources(ctx)` 说**先试哪一条**。

- **只镜像「本包自己的容器」**，绝不做「把整棵 `/assets` 树指到第三方」。三条硬事实：`data/assets.json` 只有
  清单级摘要、**没有逐文件摘要**（哈希锁得住清单字节、**锁不住图**）；把整站素材树交给第三方正是「不分发官方
  素材」要拦的形态；坏一个镜像就等于**全站**素材出问题，收窄之后只影响一个包。`server/http/static.js` 一行未改。
- **形状与守卫全部点名**：`base` 必须绝对 `https://`（有主机、无凭据、无查询、尾斜杠）、id 唯一且 ≤ 4 条、
  `sha256` 是 64 位小写 hex、字段闭集；声明了 `mirrors` **必须**写 `license`
  （`ASSETS_MIRROR_NEEDS_LICENSE`：素材的再分发者是作者，授权问题不因为换了一台主机就消失 —— 与 §28.36 的
  `VOICE_CDN_NEEDS_LICENSE` 逐字同一条理由）。八条拒绝码：
  `ASSETS_MIRROR_{BAD_SHAPE,UNKNOWN_FIELD,BAD_ID,DUPLICATE_ID,BAD_BASE,BAD_DIGEST,TOO_MANY,NEEDS_LICENSE}`。
- **装载期比对、不下载**：每条镜像的 `sha256` 必须等于**装载期从包内文件算出的**容器摘要；对不上的那条**停用并
  点名**（`ASSETS_MIRROR_DIGEST_MISMATCH`）而**不是拒绝整个包**（§28.35「宁少不拒」）。**服务端一条网络请求都不
  发** —— 没有服务端超时、没有服务端缓存目录、没有启动期阻塞（与 §28.36 的 `voiceCdn` 相反）。
- **客户端次序是硬性的**：取清单 → 取容器 → **先核整包 sha256**（必须 `checked && ok`）→ 再走**既有**的逐文件
  SHA-1[0:12] 导入与写缓存；任何一步不过就换下一条；**全都不行 ⇒ 回落包内那条 `/workshop-resources/…` URL 并
  点名**（`CLIENT_SOURCES_FALLBACK` + `via: 'pack'`，面板可见）。**不静默、不空白。**
- **`sources(ctx)` 结构上不可能引入主机名**：与外观提供者（`appearance(ctx)`）逐条同构（进程内最多一个、
  四个具名拒绝码、只提供不 `mount` 不是错），返回 `{ order(mirrors) }`，**只许回已声明 id 的排列或子集**；
  喂主机名 / URL / 未声明 id ⇒ `CLIENT_SOURCES_BAD_ORDER`，整条顺序作废。地址只在 `pack.json`，
  而每条都已在装载期与包内容器摘要比对过。
- **一键回退**：设置里新增「工坊素材源」（`settings.workshopSources`，默认开）。关掉 ⇒ 走的与「没声明 `mirrors`」
  **完全同一条**路径，镜像那条 URL **一次都不被请求**。
- **如实说清的做不到**：容器大于 **256 MiB** 用不了镜像（浏览器没有流式摘要接口），那类包只能走包内；不设这条线
  就等于「不核摘要也导入」，那是「不能算错」的直接反面。
- **缺省逐字节不变**：不声明 `mirrors` 的包归一化清单里没有这个键、`welcome.modAssets` 里没有这个字段、请求的
  URL 与次序与从前逐字相同、引擎 SW（§28.13.5）一行未改。**`MOD_API_VERSION` 仍是 1**（加一格字段不抬版本）、
  **不要求 `combat: true`**（只改「哪台主机送同一份已校验字节」，改不了这一局的结果；容器摘要本来就在内容哈希里）。
  **不新增协议消息、不动 `server/http/routeMount.js`、不动 `MOD_SURFACE_FROZEN['1']`**（新表面 `client.sources`
  只加不改）。

### 口径轴 `form`：干员形态投影（第 6 刀）

**口径轴 `form`：普通干员按精锐形态出战（DESIGN §28.41，docs/WORKSHOP.md §1.20）。** 投稿 `e4fe4d5cf0a0`
（「干员满练mod」）的 `training` 一段真正想做的那件事，在这里单独立项落地：`pack.json.variants` 加第三条轴
`form`（`official` / `elite`，缺省 `official` = 引擎今天的行为），`elite` 时每条**普通（`_a`）**棋子按它精锐兄弟
（`_b`）的**战斗职能**出战。

* **数值全部由引擎自己烘，包一个数都不许塞。** 投影从**引擎自己的** `_b` 记录读 `stats` / `trait` / `skill` /
  `skills` / `talents` / `module` / `modules[]` / `assets`（`shared/formProjection.js`；`IDENTITY_FIELDS` 复用
  `shared/standIn.js` 那一份）。投稿自带的那套数**没有被采纳**，而且是刻意不采纳：它比引擎今天**低**
  （投稿给 `chess_char_1_01_a` 的 `atk` 是 497，引擎的 `_b` 是 531），照搬会**静默降级**干员。
* **身份与价格都不动**：棋子 id、`tier`、`price`、`sellPrice`、盟约、特质、`upgradeNum` / `upgradeChessId` 仍是
  `_a` 那一份。
* **`status` 是身份标牌，不参与投影**（`phase` / `level` / `skillLevel` / `equipLevel` 整格留在 `_a`）。这条是**刻意
  的**，三条理由：**①** 引擎从它读补位形态（`shared/standIn.js` 的 `statusKey` → `backups.units[charId].forms`）、
  模组激活与技能档位（`:64`），`test/backups.test.js:209` 逐字钉住 `_b` 的 `status` —— 挪过去会连带改掉这三条既有
  语义；**② 数据本身不允许**：129 对里 **39 对**的 `_b.level` **小于** `_a.level`（`1/55` → `2/50`），照搬会让那 39
  块地**显示练度回落**，直接违反本轴的「不许降级」；**③** 投稿自己也是这个口径（它对 `_a` 只写
  `status.skillLevel = 7`，不改 `phase` / `level`）。作者的意图仍然达成：投影后 `_a.skills[]` 每条的 `level` 与
  `_a.skill.level` **都跟着精锐走**（引擎里 `skillLevel` 与 `skills[].level` 恒等，`test/data.test.js:453` 钉住）。
* **两条如实披露的后果**（业主裁决 2026-10-13；两者都是刻意的，也是它必须标 `combat: true` 的理由）：
  **① 1 阶价拿到精锐形态的数值**（价格不动 ⇒ 一枚 1 阶棋子带着精锐的数值上场）；
  **② `upgradeNum` 不动 ⇒「3 张 `_a` 换 1 张 `_b`」在投影下价值中性**（不是 bug：投影改的是战斗职能，不是合成经济，
  改它就越出这个声明的范围）。
* **召唤物同一个轴**：`data/tokens.json` 里 owner 变体有 `_a` / `_b` 一对的召唤物（本季 19 个），`_a` 的 owner 变体
  在 `form: "elite"` 下换成 `_b` 的那一条；没有 `_b` 变体的原样不动。
* **缺省逐字节不变**：不声明这个轴的包，`GameData.chess(id)` / `DataSource.rawChess(id)` 返回 `data/chess.json` 里
  **那个对象本身**（`===`，对象身份不变）；`test/golden/*.json` 一个字节都不动，**不需要** `golden:update`。
* **面板与战斗不分叉**：`Match` 建**一份**形态视图，`GameData` 与这一局的 `DataSource` 共用；`Match.js` 的
  `dsCache` 缓存键并进了 `form` 口径（同一份 data 的两个房间，一个声明 `elite`、一个不声明，各拿各的
  `DataSource`）。
* **`combat: true` 是硬闸门**：沿用既有的 `VARIANTS_NEED_COMBAT`（口径改对局结果 ⇒ 必须进房间摘要闸门与 golden
  语料），本刀没有新增闸门。**`MOD_API_VERSION` 仍是 1**（只加一格口径选项，不新增协议消息、不改默认游戏行为）。
* **不许降级**是逐条断言的门（干员与召唤物都过）：投影后每条记录的 `atk` / `maxHp` / `def` 必须 ≥ 投影前
  （`test/form-projection.test.js`）。

### 行为补丁 / 声明通道：`pack.json.behaviour`（第 4 刀）

**`pack.json.behaviour`：引擎实现一格，任何包声明它（DESIGN §28.43，docs/WORKSHOP.md §1.22）。** 投稿
`ac8c9821f5ba`（「卫戍协议mod-跨版本一键安装包-v1.4.8-适配0.2.4」）把「改一条规则」做成了**安装器**：`install.mjs`
（43,658 B）按 `files.json` 的 `copy` 清单**整份覆盖** `data/{chess,config,items,official,skins}.json`、`server/**`
48 个文件（含 `server/sim/**` 22 个）、`public/**` 五十余个与 `payload/tools/**` 13 个。它自己的 `files.json`
把语义写得很直：「**Nothing is trimmed: a target that gets the whole file gets the whole feature**」。本刀**不
把这套搬进引擎**，而是开一条受约束的声明通道 —— 判断与 `official` / `config` / `meta` / `shared` / `theme` /
`serverModules` 六格「刻意没有通道」**逐字一致**。

* **形状与 `variants` 逐字同构、表独立**：`behaviour = [{ switch, option?, name?, desc? }]`，条目字段闭集，
  归一化结果按开关名排序（键序是清单字节）。它与口径**分两张表**，因为入场券不同 —— 口径必有「官方那一档」、
  缺省＝引擎今天的行为；行为开关是「引擎里本来没有、现在由维护者实现的规则」。混在一起会把口径那条唯一的执行点
  逼成一个通用 patch 分发器。**`VARIANT_AXES` 一字不动。**
* **包里没有数值、也没有路径**：动作（`{ kind, value }`）**由引擎构造**，`value` 只能来自那一格或引擎自己的常量。
  `module` / `entry` / `file` / `path` / `value` / `key` 这类键在形状层**点名拒**，理由里写清「一条行为声明只说
  一个开关与它的一个选项」；这一层**没有**「删官方键」的表达能力（没有 `$del`）。
* **不认识的声明响亮失败**：`BEHAVIOUR_UNKNOWN_SWITCH` / `BEHAVIOUR_UNKNOWN_OPTION` / `BEHAVIOUR_BAD_OPTION` /
  `BEHAVIOUR_BAD_SHAPE` / `BEHAVIOUR_DUPLICATE_SWITCH`，每一条都整包拒绝并点名。
* **本版那张表是空的 —— 这是交付物本身**（业主裁决 2026-10-13）：第 4 刀交的是「**通道 + 守卫**」，通道真的通、
  且响 —— **任何**一条 `behaviour` 声明都被 `BEHAVIOUR_UNKNOWN_SWITCH` 点名整包拒（空表不是「一律忽略」，而是
  一个都不认识，文案里写清「本版一个开关都没有，因为没有实现点」）。**首格与它的引擎实现点一起落**，由业主点名；
  加一格的门槛因此比加口径轴更严。
* **第五条 `combat` 硬闸门**（`BEHAVIOUR_NEEDS_COMBAT`）：一格的入场券本就是「它改一条规则」⇒ 必须进房间摘要闸门
  与 golden 语料，与 `server.meta` / `server.battle` / `modules[].uses: ["matchClass"]` / `variants` 四条同一条线。
  将来若有一格**明确改不了结果**，它必须**不**要求 `combat`（判据是能力，不是意图）。
* **不是贡献项**：一个只带 `behaviour` 的包照旧 `EMPTY_PACK`（与 `support` / `playtest` / `variants` 同一条），
  文案里点名 `"behaviour" is NOT a contribution`。
* **缺省逐字节不变**：不声明 `behaviour` 的包归一化清单里**没有**这个键（否则所有已发布包的内容哈希全变、房间的
  摘要闸门误判）；声明了**必须**进包身份哈希（只差一个开关的两份包摘要必须不同），**不进** `modDigest`
  （只哈希 `[id, hash]`），随 `welcome.mods[].behaviour` 与 `variants` 并列投影（漏掉投影 = 开关**静默不生效**）。
  **`MOD_API_VERSION` 仍是 1**（加一格字段不抬版本）、**不新增协议消息**、不改默认游戏行为 ⇒
  **不需要 `golden:update`**。**`MOD_SURFACE_FROZEN['1']` 不动**（新表面 `behaviour` 只加不改）。
* **判据写成「表是入参」的纯函数**（`parseBehaviourDecl(raw, table)` / `behaviourSwitchIssues(table)` …）：表是空的，
  写死的话「选项名不认识」「同一个开关写两遍」「缺省写错」这些分支**任何测试都碰不到**，而一条从来没验过失败分支的
  守卫和没有守卫是一回事（与 `surfaceLedgerIssues(ids, generation)` 同一条理由）。`normalizePackManifest` 因此多一个
  **可选** `opts.behaviourSwitches`（默认真表；装载器 / 校验器 / 编辑器一律不传）。**如实说清**：这是为可测性加的
  一个入口，不是新能力。
* **投稿 `ac8c9821f5ba` 的采纳 / 改动说明**（作者 B站@伊佐那邪_，来源
  `github.com/yznx09/Stronghold-Protocol-Rhodes-Kazdel-Mod`，站点 `flagged/`，`flags` 含 `EXECUTABLE`(blocker) /
  `NO_PACK_JSON` / `WRAPPED`）：
  **采纳**：它真正需要的那一类「改一条规则」的**方向** —— 由引擎实现、由包声明（本刀把那一格开好）；
  以及它**自带内容包**那一半（`payload/packs/fanpack/`：`pack.json` 893 B + `records` / `chess` / `tokens` /
  `variants` + 7 张**自制** PNG）所属的通道 —— 那一半今天**已有**通道（`content` + `kits/` + `art` / `bondIcons` /
  `itemIcons` + `variants`），只是**格式不同**（它的 `type: "data"` / `files{}` / `_doc` / `credits` /
  `englishName` 不在 `PACK_FIELDS` 里，会被 `PACK_UNKNOWN_FIELD` 点名拒）。
  **改动 / 未采纳**：**不采纳安装器**（`install.mjs` + `一键跨版本安装.bat`）、**不采纳整包 `payload/` 上架**、
  **不采纳**对 `data/*.json` / `server/sim/**` / 整屏 UI / `tools/**` 的**整份覆盖**语义；`EXECUTABLE` 那条
  suspected 命中的只是文件名 `.bat`（规则字面判对、实务误判），但**整份覆盖**这条语义本身正是本刀要拦的形态。
  **它自己遵守「不分发官方素材」**：`files.json` 自述官方 `public/assets/**` 从不随包发（`install.mjs --assets`
  才下），所以那 7 张图是自制的 —— **对外表述必须与这条一致**，不要把它说成侵权包。
  **站侧含义**：原件在 `flagged/` 且 `flags` 含 `NO_PACK_JSON` + `WRAPPED`（全部文件套在 `跨版本安装包/` 一层下）
  ⇒ **若做成兼容包上传，必须先扁平化**（`pack.json` 必须在 zip 根）。这条归站侧那条线。

### 本版刻意没有做、或被否决的部分（照实写）

- **②（战绩/账号）**：投稿带的 `POST /api/account/password` + 站点级共享 `SP_ADMIN_TOKEN` **没有实现**，连为它服务的
  脚手架（`sameSecret` / `readJsonBody` / `adminToken`）都没有 —— 改密必须是**账号上的操作**，等一次性重置票据的设计。
  投稿还要禁 `test` / `admin` 这类名字，**未采纳**（那会反转既有判定，且不解决顶替）。
- **③（房间目录）**：投稿原件的 C2S `room.list` / `user.activity` 与 S2C `room.list`（整张房间列表 + 招募排序 + 加入 /
  观战入口）**没有采纳**，`inviteOnly` / `recruitWanted` / `lastInputAt` **一律不预埋**；公开面只剩一个整数。
  **solo 房算数**（与原件「solo 不列出」不同）—— 这是刻意的口径差异。
- **⑤（素材源）**：不把整棵 `/assets` 树指到第三方，**只镜像本包自己的容器**；服务端**不发任何网络请求**；
  容器 > 256 MiB 用不了镜像（浏览器没有流式摘要接口）。
- **⑥（形态投影）**：`status` **不参与投影**（身份标牌；39/129 对里 `_b.level` 更低，照搬会显示练度回落）；
  价格与 `upgradeNum` 不动 ⇒「一档价拿到精锐数值」与「3 张 `_a` 换 1 张 `_b` 价值中性」两条**如实披露**。
- **④（行为声明通道）**：第 4 刀落地时**那一格没有任何可用开关** —— `BEHAVIOUR_SWITCHES` 当初为空 ⇒ **任何**一条
  `behaviour` 声明都会被 `BEHAVIOUR_UNKNOWN_SWITCH` **点名整包拒**。那是刻意的：**格子先立起来、开关逐个按需加**
  （首格与它的引擎实现点一起落）。**第 8 刀按这条落了前三格，见下。**

### 行为开关的第一批格（第 8 刀）

**投稿 `b293e061b38f`（「商店刷新盟约装备几率提升」）与 `8b4e5da55c58`（「休整期可更换技能和模组」）要的那两件事，
收成引擎里两格实现好的开关（DESIGN §28.43.1）。** 两份原件都把它们做成了**安装器**（`files.json` 的 `copy` 整份
覆盖 `data/items.json`、`server/match/**`、`shared/protocol.js` 与客户端文件）。本刀不采纳安装器：**引擎实现一格，
任何包声明它**（`docs/WORKSHOP.md` §1.22 / §1.23）。

* **`shopBias`**：`official`（缺省，今天的行为）· `bondBias`（装备槽只在本玩家**已激活**盟约对应的装备里抽，
  **只偏置、不授予**）。读取点 `bondBiasPreference`（`server/match/pool.js`）→ `bondBiasBonds`
  （`server/match/player/economy.js`）→ `PlayerEconomy._rollItemSlot`。**抽到的阶级仍由棋子份额决定**，某一级无命中
  就**回落官方那一份**（偏向不会把商店抽空），库存闸门一步不跳过。
* **未实现的两条 + 未读的两个字段（如实披露）**：原件的 `_doc` 还提到「已激活**核心**盟约优先于已激活附加盟约」
  与「骑士戒律也接入这套偏向」，其 `payload/data/items.json` 另带 `giveBondBiasOnly`（115 处）与一批
  `canGiveBond`（115 处）。那两条的源件不在我们手上 ⇒ **不做、也不在 `effect` 里声称做了**；这一格**只读
  `giveBondId`**，不读 `giveBondBiasOnly`（我们数据里连这个键都不存在）。`test/shopBias.test.js` 用源码级断言钉住。
* **缺省路径逐字节不变**：不声明 / 选缺省 ⇒ `restrict` 为 `null`，与从前同一份代码路径、同一份结果；
  `Match` 只多一行 `mergeBehaviourDecls`（与 `variants` 同一个投影点，**不新增协议消息**）。
  **不需要 `golden:update`**：没有任何一格在缺省时改变一局的结果。
* **`prepLoadout`**：`locked`（缺省，今天的行为）· `prep`（休整期里、且**这个座位还没准备**时，也收一次既有的
  `room.loadout { entries, ops? }`）。读取点 `LOADOUT_PHASES` / `loadoutPhasesFor`
  （`server/match/match/platform.js`）→ `MatchPlatform.setLoadout` 的相位闸门。**不新增协议消息**（投稿自己那个
  `g.loadout` 我们不需要：`room.loadout` 在比赛进行中本来就走到 `Match.setLoadout`）；`PREP` 那一次走
  `mergeLoadoutEntries`：**只覆盖这次写了的干员**，没写的保留当前配发（整份替换会把其余干员静默打回默认）。
  `INFO_CHECK` 那一半**不看** `ps.ready`（今天也不看）—— 两个相位是两条独立的门。缺省档读到的相位数组与从前
  逐字相同（只有 `INFO_CHECK`），**不需要 `golden:update`**。
* **测试**：新增 `test/shopBias.test.js`（9 条）+ `test/prepLoadout.test.js`（8 条：形状 / 两档 / 缺省与今天
  逐字相同 / `prep` 档的合并语义 / `ready` 后仍拒 / 别的相位照旧 `WRONG_PHASE` / 协议面一个字节不动）。
* **`morphPairing`**：`official`（缺省，今天的行为：少于两件装备不配对、配上了就每一件 `giveBondId` 都授予）·
  `plus`（投稿 `19ea65909cf6` 那一套：**一件起配**、只取装备行里**最左边**那一件）。**判据只有一份** ——
  `shared/morph.js` 的 `grantedBondsByMorph`：投稿原件是把**三处读取点各覆盖一份**
  （`bondsMeta.js` / `sim/content/support/index.js` / `public/js/ui/gameLogic/bonds.js`），三处各写一份循环正是
  这条规则最容易分叉的地方。本刀把那三处收成一个纯函数：prep 侧从 `GameData.morphPairing` 读（`Match` 建
  `GameData` 时传进去），战斗侧由 `withMorphPairing` 的作用域给（与 `withGameData` 同一条同步作用域纪律，
  `Battle` 构造期与每一步都压上），客户端由 `roomMods.js` 从 `welcome.mods` 合成后写入
  （`setMorphPairing`，合并规则直接调 `mergeBehaviourDecls`，不自己实现一遍）。BattleSpec 与
  `battleOptsFromMatch` 各带一个 `morphPairing` 键，**只在非缺省档才出现**。缺省档一个键都不多 ⇒ 逐字节不变。
* **`morphPairing` 的槽位语义（第 7 段补上的那半条）**：投稿还要求「不占装备位、每名干员只一件、第三件顶掉真占格
  那两件」—— 第三格落地时它被如实记成「未做」，这一段把它做完。判据是同一份 `shared/morph.js` 的
  **`morphSlotPolicy(decl)`**：`official`（缺省）⇒ **`OFFICIAL_SLOT_POLICY`**，一个**共享的冻结单例**，每个方法都
  逐字是引擎今天那条算术（`slotsUsed` = `items.length`、`slotCap` / `maxItems` = `equipPerChess`、`replacedIndex`
  的「`replaceUid` 找不到 ⇒ 0」）；`plus` ⇒ **`PLUS_SLOT_POLICY`**（不占位、每名干员最多一件、顶替只挑真正占格的
  那一件、一行最多 `equipPerChess + 1` 件）。六处读取点**同判**：服务端 `player/items.js`（`_attach` /
  `_takeReplaced` / `equip` 的两条守卫）· `player/acquire.js`（回收）· `bot.js`（选人与选装备）· `invariants.js`
  （不变量），客户端 `ui/detailPanel.js`（`EQUIP n/2` 分子与「不占装备格」标签）· `ui/gameLogic/placement.js`
  （`equipReplaces` 的替换判据，`roomMods.js` 把档位写进 `bonds.setMorphSlotPolicy`）。
  **缺省档逐字节不变**：没声明 / `official` / 不认识的档位返回的都是**那个单例本身**，缺省路径上「同一批数字、
  同一次比较、同一个 splice 下标」⇒ **不需要 `golden:update`**，已发布包一个字节不动。`gamedata.equipPerChess`
  本身**一字未动**（那两格装备位是官方的，策略只回答「这一行占了几格、能不能再放一件、顶替挑哪一件」）。
  `getItem` 的契约写在 `shared/morph.js`（收一件棋子或一个 id，回 items 记录）—— 第 7 段第一版在这里踩过一次真
  bug（`invariants.js` 写的是收棋子的形状、其余写的是收 id 的，判据只假设一种 ⇒ 不变量把变形同构体当成占位的普通
  装备），所以它由 `test/morphSlots.test.js` 的 `collectViolations` 断言回归。
* **测试**：新增 `test/morphSlots.test.js`（8 条行为级：缺省档拿到官方单例 / 官方档它占位且会被顶掉 / `plus` 档
  两件真装备 + 它共存 / 第三件真装备顶掉真占格的那一件 / 点名它做 `replaceUid` 被拒 / 每名干员最多一件 / 点名真
  占格的有效 / 官方档不认「槽位豁免」）。`test/morphPairing.test.js` 原地改了两条：原来钉「未实现」的那条**反过来
  钉「已经做了」**（`effect` 必须写明动了槽位、四处服务端读取点都必须读这一局的策略），另加两条单元级断言
  （缺省档 `===` 官方单例、`equipSlotsUsed` 的裸入口）。
* **测试**：`test/morphPairing.test.js`（形状 / 档位归一化 / 判据本体两档 / prep 读取点 / 战斗读取点的
  缓存按档位失效 / **三处读取点同判**（逐行遍历两档）/ 三处共用同一份判据的源码级断言）。
* **`test/packBehaviour.test.js` 原地改了三处（换语义，不放松）**：①「本版是空表」→「真表里每一格都通过形状守卫、
  每一格至少两档且有非缺省档」；②「空表也响亮」→「不认识的开关也响亮」（被拒的名字从 `shopBias` 换成真表外的名字，
  并新增「文案必须列出真表里的每一个开关」）；③「真表（空）下包装不上」→「真表下不认识的开关装不上」+ 新增
  「选了缺省档 = 引擎今天的行为（逐格遍历真表）」。`PACK_FIELDS` 的闭集计数**不变**（这一刀加的是**表里的成员**，
  不是顶层键）。`test/modSurface.test.js` 的 `ANCHOR_MODULES` 多登记三个模块（`pool` / `economy` / `platform`）
  —— 那是**判据的登记**，不是放松：新增的锚点照样逐条被验。

### 第 8 刀第四格 `unequip`：装备拆卸，以及本层**第一条「开关 + 新意图」**

**投稿 `79de9ff03518`（「装备拆卸mod」）要的那件事收成引擎里一格开关 + 一条新意图（DESIGN §28.43.2）。**
原件同样是安装器：`files.json` 的 `copy` **整份覆盖** `shared/protocol.js`、`server/match/match/intents.js`、
`server/match/player/items.js` 与六个客户端文件，并自加 `g.unequip {itemUid}` 意图。

* **`unequip`**：`official`（缺省，今天的行为：装上之后只能靠精英化 / 合成 / 卖出离开）· `allow`（休整期可以
  把一件已装备的装备**退回手牌**，右→左优先；手牌满则进**临时整备区**）。读取点：
  `unequipAllowed(decl)`（`server/match/player/items.js`，模块层纯函数）→ `PlayerState.unequip`；客户端同一判据
  读它决定**画不画**「卸下」按钮。
* **第一条「开关 + 新意图」的五处落点**（将来加意图照抄这份清单）：① `shared/protocol.js` 的 `C2S` 表
  `'g.unequip': { itemUid: isUid }`（与 `g.equip.itemUid` / `g.destroy.uid` **同一个 `isUid` 子**）；
  ② `server/match/match/intents.js` 一行分支；③ `PlayerState.unequip`；④ 客户端发送点（`gameActions.js` 复用
  既有 `act()`）+ UI（`detailPanel.js` 的 `ItemRow` 的「卸下」+ `game.js` 接线）；⑤ 一处可锚的判据导出。
  **`PROTOCOL_VERSION` 不动**（新增类型不是改已有形状，先例 `records.mine`）；**不新增 S2C 消息**。
* **缺省档逐字节不变**：`unequipAllowed` 为假 ⇒ 回 `ERR.BAD_TARGET` + `'equipped items are locked'`，
  **与 `destroy` 今天那一句逐字相同**；客户端**一个按钮都不画**（判据是「有人传 `onUnequip` 且 `unequipAllowed()`」），
  `ItemDetail` 那句「配发后无法取下」**只在 `allow` 档**换成不带那半句的版本 ⇒ **不需要 `golden:update`**。
* **原子性**（这一格最容易做坏的地方）：`_detach` 之后 `stow(piece, { allowTemp: true })` 可能返回 `null`
  （手牌与临时都满）。那时按**原下标**塞回 `holder.items` 并回 `ERR.HAND_FULL` —— 先摘后塞没有回滚的话装备会
  **凭空消失**。用 `HAND_FULL` 而不是 `BAD_TARGET`：「没地方放」是独立、可行动的错误。
* **池不变式照旧**：装备只是从**装备位**移到**手牌 / 临时**（同一个 `piece`、同一个 `uid`）⇒
  `SharedItemPool.held()` 前后都数得到它 ⇒ `held` / `cap` / `left` 全不变。**没有「归还」这回事**
  （`destroy` / `sell` 才真让池子少一件）。
* **刻意的决定：本格不发内容钩子。** `HOOKS` 那 19 个是**契约面**（进 `META`），「卸下」用哪一个都不贴切
  （不是 `onDestroy`、不是 `onEquip`），今天也没有包需要被通知；将来真有需要就**另立一刀**按契约面扩展。
  写进 §28.43.2 是为了让后人知道这是**决定**，不是漏做。
* **i18n**：新增两个词条（`卸下`、以及不带「无法取下」的那半句），**四个包都补齐**（en / ja / ko / zh-TW）。
  `node tools/i18n.mjs check --all --strict` 的 msgid 数 **1283 → 1285**，en 仍 **100 %**，ja / ko / zh-TW 的
  **57 个缺失与基线逐字相同**（那是既有缺口，不是本刀引入的）。
* **测试**：新增 `test/unequip.test.js`（10 条：真表那一格 / `C2S` 登记与 `validateC2S` 的拒绝（**两层都钉**：
  `validateC2S` 返回原因串、`server/net.js` 折成 `BAD_MSG`，而 `Match.handle` 只认过了它的消息）/ 缺省档
  `g.destroy` 与 `g.unequip` 回**同一句**且一个字节不落地 / `allow` 档三分支（手牌 / 临时 / 两者都满 ⇒
  原子回滚 + `HAND_FULL` 且**下标与失败前相同**）/ 池快照与 `checkInvariants` 前后一致 / `recompute` 后盟约人数
  真的变了（1 → 0，用 `morph-bonds.test.js` 的配方）/ 客户端源码级断言 / 四个 i18n 包的两个新词条）。
  `test/modSurface.test.js` 的 `ANCHOR_MODULES` 多登记一个模块（`items`）—— 同样是**判据的登记**，不是放松。
* **`test/match/fuzz.test.js` 必须同时教一遍**（这一次全量跑出来的真事）：那个模糊测试按 `C2S` 表逐个类型造随机
  载荷，并有 `assert.equal(validateC2S(msg), null, …)` 钉住「造出来的每一条都是合法消息」。新类型没进它的
  `switch` 就会掉进 `default`（`{ t }`，缺字段）⇒ **当场两条红**。补法是加一行
  `case 'g.unequip': return { t, itemUid: uid() };` —— **断言一字未动**，而新意图这下真的进了模糊覆盖
  （随机 uid 会打到 `BAD_TARGET` / 缺省档那句，都被 `assert.ok(res.ok || ERR[res.error])` 接住）。
  ⇒ **记在这里**：这一层将来再加意图，`fuzz.test.js` 的 `randomIntent` 是必须同步的第三处（协议表、`intents.js`、
  它的 `switch`）。

### 第 8 刀第二格的**客户端半**：修掉一句写了很久的谎话（投稿 `8b4e5da55c58`）

第二格的服务端半（`Match.setLoadout` 读 `LOADOUT_PHASES`）第 8 刀就落了，客户端半一直没落。取证发现它**不是**
"少一个发送点"，而是**客户端在撒谎**：

* **发送链路整套早就有**：`public/js/ui/loadoutSync.js` 的 `installLoadoutSync` 早在发 `room.loadout { entries, ops }`
  （500 ms 去抖、面板关闭立刻冲刷、`WRONG_PHASE`/`ROOM_STARTED` ⇒ `'locked'` + 提示）；单干员编辑的纯函数也早在
  （`loadoutModel.setChoice`，缺键即删 entry，与 `mergeLoadoutEntries` 的"只覆盖写了的干员"天然对齐）。
  ⇒ **本刀不新造发送链路、不新增协议消息、不动 `PROTOCOL_VERSION`。**
* **缺的是客户端自己的相位判据，而它写死在两处**（`screens/loadout.js`）：
  1. 「本局已锁定 · 下一局生效」那句的 `locked`（原来"在局中、相位不是 `INFO_CHECK` 就算锁定"）—— 实测它
     **只喂两处文案、不 disable 任何控件** ⇒ 声明 `prep` 的房间出现「**服务端收得下、界面却说锁着**」；
  2. `shouldAutoClose` 的简报那一支 ⇒ 玩家刚进 `PREP`（正是服务端允许改调配的那一段）面板被**自动收走**。
* **做法**：把那份判据收成"一份两档的表 + 一个纯函数"。`loadoutSync.js` 导出 `LOADOUT_CLIENT_PHASES` /
  `loadoutLockPhases(option)` / `currentLoadoutLockPhases()` / `setPrepLoadout(option)`；`roomMods.js` 在**同一处**
  （与 `morphPairing` / `unequip` 并列）用**同一份合并规则**（`mergeBehaviourDecls` + `behaviourValue`）喂档位。
* **两张表的关系**：客户端的表与服务端的 `LOADOUT_PHASES` 是两张表（客户端不能 `import server/**`），这是这一层
  既有的做法 —— **客户端副本 + 一个测试把两张表钉在一起**（与 `CLIENT_WRAP_COMPONENTS`↔`MOD_COMPONENT_IDS`、
  `CLIENT_PANEL_SLOTS`↔`MOD_PANEL_SLOTS` 逐字同一条）。
* **缺省逐字节不变**：缺省 / 没声明 / 不认识的档位 ⇒ 只含 `INFO_CHECK`；两处的旧表达式与新判据
  **逐相位遍历同一个布尔** ⇒ 界面一个字节不变，**没有任何 `golden:update`**。
* ⚠️ **还没做的一件（如实披露，`docs/design/mod-layer.md` §28.43.4 记账）**：`PREP` 里**没有入口**能打开干员调配
  面板 —— `LoadoutButton` 只在大厅 / 房间 / 简报（只活在 `INFO_CHECK`）里出现，`screens/game.js` 里一个都没有
  ⇒ 在贴一个 `PREP` 入口之前，"服务端开了"与"玩家改得了"之间还差最后一步。那是**在对局屏新增一个可见控件**，
  属"新渲染分支"，本轮不做、记账待裁。
* **顺带排查（同类写死相位 / 写死能力，只记录不改）**：`screens/support.js` 的 `shouldAutoClose` 同形，但助战
  **没有开关**且服务端 `room.support` 同样只在 `INFO_CHECK` 收 ⇒ **两边一致、不是缺陷**（将来若要"休整期换助战"，
  那就是第 5 格开关）；`ui/equipReplace.js` 的 `if (equipped.length < 2) return null;` 与
  `ui/gameLogic/placement.js` 的 `items.length < 2` 把**装备位写死 2** ⇒ **与第 7 段（槽位语义）直接相关**，
  第 7 段必须一并交代（否则客户端对话框的触发判据会与服务端的 `equipPerChess` 对不上）。
* **测试**：新增 `test/prepLoadoutClient.test.js`（10 条：缺省档相位表逐字相等 / 默认状态不许"默认开" /
  **逐相位遍历**新旧判据同判 / `prep` 档只放开 `PREP` 一个相位 / **两张表逐档逐字相等** / 源码级（那一行读函数、
  旧写死消失、`ownLocked` 原样保留）/ `shouldAutoClose` 两档行为 / `roomMods` 接线 / **客户端半不新造发送链路**）。
