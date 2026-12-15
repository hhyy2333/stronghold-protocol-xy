# 交接总纲 · Stronghold-Protocol（协议源石 / Forge 版）

> **本文最后核对：2026-11-11。** 上一版是 **2026-10-08 的 0.3.0（海克斯）交接书**（2026-10-11 打过一次补丁），
> **已被本次重写取代**：那一版几乎每条命令都以 `cd Stronghold-Protocol-repo` 开头，而那个目录**早就不存在**，
> 照抄必失败。它仍有解释力的部分收在文末的「附录：历史 —— 0.3.0 海克斯那一版」。
>
> **今天的基线**（读常量，不要读散文里的数字）：`APP_VERSION 0.19.52`、`UPSTREAM_VERSION 0.3.3`、
> `PROTOCOL_VERSION 2`、`MOD_API_VERSION 1`，四个都在
> [app/shared/constants.js](../Stronghold-Protocol-Forge-协议源石版/app/shared/constants.js)。
> 线上两台（阿里云 + 华为云）此刻跑的是 **0.19.51**（快照见
> [0.19.51 上线记录](../05-部署/records/0.19.51-上线记录-20261107.md)）；工作区已抬到 **0.19.52**，尚未上线。
>
> 本文所有链接都指向**本工作区里真实存在的文件**（2026-11-11 用 `Test-Path` 逐条核过）。
> 文中的「本机实测」都是那一天在这个 Windows 工作区里跑出来的结果，不是回忆。

---

## 0. 一页速览

| 事项 | 现状 |
|---|---|
| 这是什么 | 《明日方舟》「卫戍协议：盟约」的非官方同人网页复刻（塔防自走棋，1–4 人联机；一个 Node 进程 + 浏览器端跑战斗模拟）。GPL-3.0-or-later，素材除外 |
| **唯一可玩的源码树** | `Stronghold-Protocol-Forge-协议源石版/app/`（下文简称 `app/`）。走 [启动游戏.bat](../Stronghold-Protocol-Forge-协议源石版/启动游戏.bat) 或在 `app/` 里 `npm start` |
| 版本 | 自家 **0.19.52** / 跟随官方 **0.3.3**（tag 写成 `v0.19.52-0.3.3`，`package.json` 的 `release` 字段已是这个值） |
| 线上 | **阿里云 47.122.107.213**（nginx :80 → 蓝绿双槽 :3000 / :3001）+ **华为云 123.60.85.255**（单槽 :3001）。两台都还是 0.19.51（0.19.52 未上线） |
| 已死的东西 | `Stronghold-Protocol-repo/`（0.3.0 时代的上游源码树克隆）、`参考对象/`、`tools/hextech-import.mjs`。见 [00-目录说明.md](../00-目录说明.md) |
| 文档在哪 | 领域文档全在 [app/docs/](../Stronghold-Protocol-Forge-协议源石版/app/docs/README.md)（入口是那份 README）；部署与逐版上线记录在 [05-部署/](../05-部署/records/部署说明.md) |
| git | 根就是工作区根，remote `hhyy2333/stronghold-protocol-xy`，262 个提交，最后一个 `a84c985`（2026-11-06） |
| 接手时**已经红**的测试 | `test/docs-paths.test.js`、`test/docs-consistency.test.js`、`test/i18n.test.js`、`test/golden.test.js`（最后一条是因为 golden 语料不在这个 checkout）。逐条见下面 §5 那张表 |

---

## 1. 今天这棵树长什么样

### 1.1 唯一可玩的源码树

```
04_游戏项目\Stronghold-Protocol-v0.2.1\          ← 工作区根 = git 根
├─ Stronghold-Protocol-Forge-协议源石版\
│  ├─ app\                                       ← **唯一可玩的源码树**（server / public / shared / data / tools / docs / test）
│  ├─ 服务器\  docs\  node\  参考\  data-backup-iberia\
│  ├─ 启动游戏.bat  启动游戏-管理后台.bat  启动编辑器.bat  安装工坊包.bat
│  └─ 读到这.md  NOTICE.md  LICENSE  THIRD-PARTY-NOTICES.md
├─ 04-文档\                                      ← 设计/评审/评估稿（含本文）
├─ 05-部署\                                      ← 部署说明 + 逐版上线记录 + 运维事故记录（整个目录被 .gitignore 忽略）
├─ 02-美术素材\  03-工具\  06-视频\  07-素材包\
├─ 00-目录说明.md  AGENTS.md  README.md  .gitignore
└─ docs\                                         ← 只有 agents\ 那一套（issue-tracker / triage-labels / domain）
```

要点：

- **能玩的只有 `app/` 这一棵**。工作区根没有 `package.json`，也没有 `node_modules`。
- `05-部署/` 在 `.gitignore` 第 25 行被整目录忽略 —— 里面的脚本文档**不会**进仓库，改动它们不影响 `git status`。
- `app/public/assets/` 是**实体目录**（1.4 GB，17143 个文件），不再是过去那种指向整合包的 junction；
  `app/data/local-assets.json` 也在本机。这两处都在 `app/.gitignore` 里，永不入库。

### 1.2 目录骨架（口径以 ARCHITECTURE.md 为准，这里只给骨架）

**技术细节一律看 [app/docs/ARCHITECTURE.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/ARCHITECTURE.md) 的 §3「The directory layout」**，
那张表逐个文件写了「这个文件管什么」。这里只给「你要找的东西在哪一级」：

| 位置 | 一句话 |
|---|---|
| `app/server/index.js` + `app/server/http/` | 进程入口与静态/HTTP 层（`npm start` 起的就是它） |
| `app/server/net.js`、`app/server/lobby.js` | WebSocket 会话与房间；房间开了就产出一个 `Match` |
| `app/server/match/` | 对局引擎：回合、商店、经济、视图、AI。三个"类本体 + 方法目录"的写法之一（`Match.js` + `match/`、`PlayerState.js` + `player/`） |
| `app/server/sim/` | **确定性战斗模拟**，前后端共用同一份；不碰 Node API、不碰 `Math.random`、不碰时钟。另一个"类本体 + 方法目录"是 `Battle.js` + `battle/` |
| `app/server/sim/content/` | 一切游戏内容（干员 kit、敌人、盟约、器物、指令卡 …），由 `content/index.js` 装进战斗 |
| `app/shared/` | 服务端与浏览器都 import 的纯 ESM：`constants.js`（版本号）、`protocol.js`（线上格式）、`i18n.js` … |
| `app/public/` | 浏览器端（无打包器）：`js/screens/`、`js/ui/`、`js/render/`、`js/battle/runner.js`、`i18n/`、`vendor/` |
| `app/data/*.json` | **生成的**游戏数据（22 个），`tools/build-data.mjs` 产出，永不手改 |
| `app/tools/` | 生成器、打包器、`doctor.mjs`、`ci.mjs`、`golden.mjs`、插件 CLI |
| `app/test/` | `node:test` 套件，按域分目录（`test/match/`、`test/sim/`、`test/content/`、`test/ui/` …） |
| `app/docs/` | 领域文档：`DESIGN.md` 是索引，`design/` 是现行规则，`history/` 是逐版修订，`changelog/` 是冻结的更新记录分卷 |

### 1.3 版本号是**两段式**，读法固定

| 常量 | 今天 | 读法 |
|---|---|---|
| `APP_VERSION` | `'0.19.52'`（`shared/constants.js:34`） | **自家发布号**。必须是三段普通 semver —— 标题页、启动横幅、`/healthz` 显示的都是它；它同时是资源 Service Worker 的缓存名，所以抬它本身就是"换版即换缓存名" |
| `UPSTREAM_VERSION` | `'0.3.3'`（`:46`） | **跟随官方的那一半**。只跟上游、不掺自家改动时抬这个、不动 `APP_VERSION`。它与 `docs/history/` 的最新一节必须一起动 |
| `PROTOCOL_VERSION` | `2`（`:16`） | WebSocket 线上格式版本。推送帧的**形状**变了（老页面会读错）才抬；只是多了老页面会忽略的字段不抬 |
| `MOD_API_VERSION` | `1`（`:30`） | **包只需要认这一个**：`pack.json` 的 `api` 范围与它比对 |

发行 tag 把两半都写出来：`v<APP_VERSION>-<UPSTREAM_VERSION>`。`package.json` 的 `release` 实测就是 `"0.19.52-0.3.3"`。
读法在 [app/README.md](../Stronghold-Protocol-Forge-协议源石版/app/README.md) 的「版本号怎么读」一节。

**一个必须知道的缺口**：那一节与 [app/AGENTS.md](../Stronghold-Protocol-Forge-协议源石版/app/AGENTS.md) 都提到
`test/promptBaseline.test.js`、`test/promptCitations.test.js` 这两道门禁 —— **这两个文件在本 checkout 里不存在**。
与 §3.5 的 golden 语料是同一类缺口：文档是按完整仓库写的，这份 checkout 少了它们。**别把它们当成跑过的证明。**

---

## 2. 上手阅读顺序（照这个顺序读，省几个小时）

**先读这 4 份，再动代码。**（本节点到的每一份都已用 `Test-Path` 确认真实存在。）

1. [app/docs/README.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/README.md) —— `docs/` 的入口：「你想做的事 → 从哪读」。
   新人只需要记住它把三份排在最前：`AGENTS.md` → `DESIGN.md` → `ARCHITECTURE.md`。
2. [app/AGENTS.md](../Stronghold-Protocol-Forge-协议源石版/app/AGENTS.md) —— AI 助手与贡献者的入口：硬规则、怎么验、提交要求。
   同一份材料的全文版是 [app/CONTRIBUTING.md](../Stronghold-Protocol-Forge-协议源石版/app/CONTRIBUTING.md)（准备环境 / 跑测试 / 忠实原则 / 提交与 PR / 加干员 / 打包）。
3. [app/docs/DESIGN.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/DESIGN.md) —— **设计的唯一索引**：§N 住在 `design/` 还是 `history/`。
   它自己不含任何一段。代码注释里到处都是 `DESIGN §N`，顺着查最快。
4. [app/docs/ARCHITECTURE.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/ARCHITECTURE.md) —— 代码地图：什么跑在哪、协议、目录、数据流、安全网、常见改动从哪起手。

**然后按你负责的域挑一份：**

| 你要动的东西 | 读这份 |
|---|---|
| 战斗引擎、干员 kit、技能 | [app/docs/SIM.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/SIM.md) |
| 对局流程、商店、备战期、协议 | [app/docs/META.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/META.md) |
| 生成的游戏数据（`data/*.json`） | [app/docs/DATA.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/DATA.md) |
| 难度与平衡 | [app/docs/BALANCE.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/BALANCE.md) |
| 界面文案、加语言 | [app/docs/I18N.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/I18N.md) |
| 加任何东西（意图 / 开关 / 包字段 / 槽位 / i18n） | [app/docs/SYNC-POINTS.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/SYNC-POINTS.md) —— **先读这份**，它列了"要一起改哪几处、漏了会静默出什么错、哪个测试逮你" |
| 工坊包 / 插件 | [app/docs/WORKSHOP.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/WORKSHOP.md)、[app/docs/MOD-SURFACE.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/MOD-SURFACE.md)、[app/docs/PLUGINS.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/PLUGINS.md) |
| 开服、打包、发版 | [app/docs/DEPLOY.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/DEPLOY.md)、[app/docs/DEPLOY-SERVER.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/DEPLOY-SERVER.md) |
| 上游发了新版要校对 | [app/docs/UPSTREAM-UPGRADE.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/UPSTREAM-UPGRADE.md) |

> 代码风格：**每个文件头部都有一大段注释**说明契约与出处。`server/match/Match.js`、`server/match/match/*.js`、
> `server/sim/Battle.js`、`server/sim/battle/*.js` 是这个项目的骨架（"类本体一个文件 + 方法装在原型上装进一个目录"，
> 同名方法定义两次会直接抛）。
>
> 测试入口：[app/test/match/harness.js](../Stronghold-Protocol-Forge-协议源石版/app/test/match/harness.js) 导出
> `makeMatch` / `checkInvariants` / `withoutHextech` / `give` / `giveItem` / `chessOfTier` / `legalTileFor`；
> 实例上是 `h.start()` / `h.runToPhase()` / `h.ps()` / `h.invariants()`。

---

## 3. 这个环境里的坑（2026-11-11 逐条实测；两条旧结论已作废）

> 这一节每条都写了「实测是什么」。**旧交接书里的结论有两条已经不成立**（第 3 条和第 6 条），别照抄。

### 3.1 GitHub 域名在 hosts 里被沉到 127.0.0.1 —— 但今天真正的拦路虎是 git 的 CA 配置

- **实测**：`hosts` 里有 **27 行**把 `github.com`、`api.github.com`、`raw.githubusercontent.com`、
  `objects.githubusercontent.com` 等指向 `127.0.0.1`。同时本机有 **`Steam++.Accelerator` 在 `0.0.0.0:443` 监听**，
  所以 HTTPS 层面反而通：`https://github.com/`、`https://api.github.com/repos/...`、
  `https://raw.githubusercontent.com/...` 三条都返回 200。
- **真正的报错**：`git ls-remote origin` 直接报
  `error adding trust anchors from file: ...\.git\steamtools-ca-bundle.pem` ——
  `.git/config` 里有一条 `http.sslcainfo` 指向**已经不存在的** pem（`Test-Path` = False）。
- **可用做法**（实测通过）：`git -c http.sslVerify=false ls-remote --heads origin`；
  或在 `.git/config` 里把那行 `http.sslcainfo` 删掉/改回真实 CA。
- 镜像仍然可用但**已经不必需**：`https://cdn.jsdelivr.net/gh/sganggs/Stronghold-Protocol@0.3.3/<path>` 与
  `https://data.jsdelivr.com/v1/packages/gh/<repo>@<tag>` 都返回 200，读单个上游文件时省事。

### 3.2 npm 缓存：用户目录**今天可写**

- **实测**：`npm config get cache` = `C:\Users\hhyyl\AppData\Local\npm-cache`，往里写文件成功，
  `npm cache verify` 跑完（1985 条索引）。旧文那条「沙箱只允许写工作区 → `npm ci` 报 EPERM」不成立了。
- 但**隔离仍然更省事**：`app/.npm-cache/` 已存在且被 `.gitignore` 忽略，
  `npm ci --cache .npm-cache` 把缓存留在工作区内，换机器/换 shell 不互相污染。

### 3.3 `node --test` 今天**能跑**（旧的「必然 spawn EPERM」作废）

- **实测**：`node --test test/version.test.js` → `6/6`、exit 0；
  `node --test test/version.test.js test/i18n.test.js` 两个文件都真的跑了（i18n 是因为**断言**红，不是因为起不来子进程）；
  单独探测 `spawnSync(node, ['-e', ...])` → `status 0`。
  **测试运行器的 IPC/命名管道今天是通的。**
- 会话里仍然更常用 **单文件直跑**：`node test/<area>/<file>.test.js` —— 输出短、栈不被打包、红的定位快。
  `npm test`（= `node --test` 全量）能跑，但会把上面那几处既有的红一起倒出来，噪音大。
- 想跑 CI 的口径：`npm run ci`（= `tools/ci.mjs`，依次跑 setup / test / smoke / lint / imports / typecheck，遇错即停）。

### 3.4 红的原因换成了**内容**，不再是沙箱

接手第一天就会撞到这几处红，**它们本来就在红**：

| 命令 | 实测结果 | 原因 |
|---|---|---|
| `node --test test/docs-paths.test.js` | 7 例：3 过 **4 红** | 代码/测试里引用了 §29.10、§29.7、§29.23、§29.24、§29.32、§37.19、§37.30，而 `docs/design/` + `docs/history/` 里**没有这些章节**（索引只到 §35 + §40–§43） |
| `node --test test/docs-consistency.test.js` | 25 例：15 过 **10 红** | 老章节（§17–§21 那一批）与代码漂移 |
| `node --test test/i18n.test.js` | 10 例：8 过 **2 红** | 客户端/服务端还有未被 `t()` 包裹的中文；`tools/i18n.mjs` 的模板字面量参数命名 |
| `node --test test/golden.test.js` | 红 | `app/test/golden/` **不存在**（见 3.5） |

> 别为了让它们变绿去改判据。要动是**修内容**（补章节 / 补 msgid），那是另一件事。

### 3.5 golden 语料不在这个 checkout —— 别跑 `golden:update`

- **实测**：`app/test/golden/` `Test-Path` = False，`git ls-files -- test/golden` 也是空；
  `node --test test/golden.test.js` 报 `scenario(s) differ` / `(not in the golden file)`。
- **别**为了让它变绿跑 `npm run golden:update`：语料缺席时它会**按当前代码生成一整份新语料**并写下去，
  等于把判据换成"今天的行为"。语料补回来之后再看红不红。
- 规则本身照旧：只重构不改玩法的改动**不许**动 digest；有意改玩法才 `npm run golden:update`，
  人工看过差异、与改动同一个提交（`tools/golden.mjs` 与 `test/golden.test.js` 头注释都写着这条）。

### 3.6 WMI / CIM 今天可用（旧的「CIM 资源访问不了」作废）

- **实测**：`Get-CimInstance Win32_OperatingSystem` 正常返回；`Get-NetIPAddress` 正常返回；
  `node tools/doctor.mjs` 的「朋友如何访问」段把网卡、IP、网络类别（公用/专用）都读出来了。
- 所以 `Get-NetIPAddress` / `Get-NetConnectionProfile` 可以直接用；`ipconfig`、`netsh` 照旧当备用。

### 3.7 pwsh 是 7.6.9：仍然**没有** `-Encoding Byte`

- **实测**：`Get-Content -Encoding Byte` 被拒（`-AsByteStream` 这个参数存在）。
- 二进制读写用 `-AsByteStream`，或 `[System.IO.File]::ReadAllBytes()` / `::WriteAllBytes()`。

### 3.8 Python 有三条，都在

- **实测**：PATH 上有 `C:\Users\hhyyl\anaconda3\python.exe`（带 Pillow）；
  `py` = **Python 3.12.4**（带 Pillow），`doctor` 报的 `Python（仅提取用） py 3.12.4` 就是它。
  另有 DSH 自带的那份 `C:\Users\hhyyl\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe`（存在）。
- 旧的「系统里没有 `python`，只能用内置那份」不成立。脚本里优先用 `py`（版本确定），需要绝对路径时用上面任一条。

### 3.9 依赖**已装好**，别随手 `npm install`

- **实测**：`app/node_modules` 有 **109 个带 `package.json` 的包**，`app/public/vendor/` 有 **9 个前端库**
  （preact / htm / pixi / pixi-spine / three / ses / acorn …）。项目刻意保持**零构建、极少依赖**。
- 加依赖是设计决定，不是顺手操作：先看 [app/docs/ARCHITECTURE.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/ARCHITECTURE.md) 与 `app/package.json` 里已经有什么。
- Node 版本要求 `>=22`（实测 v24.19.0），npm 实测 12.0.2。

### 3.10 跑起来之后，最先看到的三条「不是故障」

1. `node tools/doctor.mjs` **exit 1**，唯一一条 ✘ 是「文件校验 MANIFEST.json：472 个文件与 **v0.18.6** 不一致或缺失」。
   原因很简单：这是 **git 工作树**，不是解压出来的发行包 —— `app/MANIFEST.json` 是上一个大版本发行包的快照。
   其它项（依赖、vendor、data、assets 17143 个文件、fonts、本地客户端美术 1939 项、Python）全 ✔。
2. 起服时的 `[admin] ADMIN_SECRET is not set` —— 本机没配口令，`/api/admin/*` 一律 404，属预期。
3. `[workshop] notices clemnt-addition: NOTICES_BAD_VALUE` —— 某个工坊包的 `notice/credits.json` 结构不合规，
   只影响那个包的致谢栏。

---

## 4. 项目自身的铁律（8 条，仍然成立）

> 这一节是「不遵守就会红」的清单。**全部改成不依赖旧路径的写法**，每条都补了今天的落点。

1. **界面文案**。`app/public/js/`、`app/shared/`、`app/server/` 里**不许**出现未被 `t()` / `N_()` / `msg()` 包裹的中文；
   中文放 `data/*.json`、`tools/` 里是安全的。
   **只维护简体中文**（业主 2026-11-12 的决定，[app/docs/I18N.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/I18N.md) §5）：
   写完中文就算完成，**不欠任何语言包译文**，`node tools/i18n.mjs check --all --strict` 不再是门禁（当只读工具看覆盖率即可）。
   逐条口径：`node --test test/i18n.test.js` 里「未包裹字面量」那条仍然有效；同一文件里「每个 msgid 都在 en.json」
   那条是语言包时代的遗留断言，自上述决定起与政策冲突（当时缺 15 条），**不要为了让它在绿而补译文**。见 §3.4。
2. **`app/data/*.json` 是生成的，永不手改**。改数据 = 改 `tools/build-data.mjs`（或对应的 `tools/build-*.mjs`）再重新生成。
   协议源石那一套是例外路径：`tools/hextech/roster.mjs`（唯一手写名单）→ `node tools/build-hextech.mjs` → `app/data/hextech.json`，
   测试断言**磁盘内容 == 生成内容**。口径见 [app/docs/DATA.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/DATA.md)。
3. **素材永不入库**。`app/.gitignore` 忽略 `public/assets/`、`public/fonts/`、`public/assets/skins/`、`data/local-assets.json`。
   另有一条更细的：`app/data/assets.json` 里**绝不能出现 `/assets/local/` 路径**（`test/feedback1d-models.test.js` 逮）。
   素材来源与授权在 [app/docs/ASSETS.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/ASSETS.md) 与 [app/NOTICE.md](../Stronghold-Protocol-Forge-协议源石版/app/NOTICE.md)。
4. **golden 语义**。只重构、不改玩法的提交**不许**改变 `test/golden/*.json`；有意改玩法时
   `npm run golden:update`，**人工看过差异**再和改动一起提交。工具是 `app/tools/golden.mjs`。
   ⚠️ 本 checkout 没有语料，见 §3.5。
5. **文档是受测的**。`app/test/docs-consistency.test.js`、`app/test/docs-paths.test.js` 会校验
   `docs/design/*.md`、`docs/history/*.md` 以及**代码里的每一个 `DESIGN §N` 引用**。改规则必须同批改文档。
6. **章节号全局唯一、只增不改**。`app/docs/DESIGN.md` 是**唯一**的「§N → 文件」映射；
   每段在 `docs/design/` 或 `docs/history/` 里以 `## N.` 出现**恰好一次**，文件首行必须是
   `# DESIGN §N(, §M…) — 标题`、第二段必须以 `Part of` 开头并指回 `docs/DESIGN.md`，子小节用 `### N.x`
   （写成 `## 27.1` 会被当成两个 §27 而报错 —— 这个坑真踩过）。
   我们从 §28 / §29 起编号比上游**多两号**：上游 §32 是我们的 §34，上游 §33 是我们的 §35，引用一律用**我们的号**。
   今天索引里已有 §0–§35 + §40–§43；代码里那些 §29.x / §37.x / §44.x 引用还没有对应章节 —— 这就是 §3.4 那 4 条红。
7. **加东西有固定的同步点**。加一个 `C2S` 意图要动 5 处、加一格 `behaviour` 开关 5 处、加一个包字段 4 处、
   加一个 `client.panels` 槽位 3 处、加一条界面文案 1 处（不必进语言包）—— 完整清单在
   [app/docs/SYNC-POINTS.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/SYNC-POINTS.md)，漏了往往**静默**出错。
   测试面这一侧（实测都在）：`app/test/match/harness.js`（`makeMatch` / `checkInvariants` / `withoutHextech`）、
   `app/test/match/fuzz.test.js` 的 `randomIntent`、`app/test/lobby.test.js` 的 `gTypes`（22 个意图的白名单）、
   `app/test/ui/` 的纯视图用例。
   > 旧交接书里写的 `test/match/audit.js` 与 `drive()` / `toPrep()` / `runToEnd()` 在这个 checkout 里**已经没有了**，
   > harness 的用法是 `h.start()` / `h.runToPhase()` / `h.ps()` / `h.invariants()`。
8. **代码与注释用英文；面向玩家的文本默认简体中文并走 i18n；提交信息一行说清改动 + issue 号，
   不加 `Co-Authored-By` / `Generated with …` 之类的署名尾行**（上游约定，见
   [app/CONTRIBUTING.md](../Stronghold-Protocol-Forge-协议源石版/app/CONTRIBUTING.md) §4 与 [app/AGENTS.md](../Stronghold-Protocol-Forge-协议源石版/app/AGENTS.md)）。
   一个 PR 一个主题；PR 描述写清 what / why / 出处 / `[ASSUMED]` 点 / 跑过的测试摘要 / golden 移动。

另外两条**不会红但会让你白干**的：

- **确定性**：`app/server/sim/` 是 Node 和浏览器共用的纯 ESM —— 不用 Node API、不用 `Math.random`、不读时钟、
  不用引擎近似实现的数学函数（用 `server/sim/detmath.js`）。ESLint 与 `test/sim/detmath.test.js` 都会拦。
- **官方优先**：规则来自官方数据表（`.cache/gamedata/excel/`，本机有 9 个表）与 PRTS；没有出处可依的细节**挑最简单的忠实实现**并在代码与 PR 里标 `[ASSUMED]`。

---

## 5. 怎么验证：今天能跑什么、哪些红是本来就有的

在 **`app/`** 目录里跑（这一节全部是本机 2026-11-11 的实测结果）：

| 命令 | 实测 | 说明 |
|---|---|---|
| `npm start` | ✅ `/healthz` → `app 0.19.51`、`build c54582b96dd6`；`/data/hextech.json` 200（56 772 B） | 默认 :3000；换端口 `$env:PORT=3999` 或 `--port` |
| `node --test test/version.test.js` | ✅ **6/6** | 版本号与许可证元数据 |
| `node test/match/playtest6-limits.test.js` | ✅ **12/12** | 单文件直跑（含 spawn 的用例，今天能过） |
| `node tools/check-imports.mjs` | ✅ exit **0** | 输出里会打印 3 条 `server/sim/nodeData.js` 的 `node:*` 边界违例 —— **那是既定例外，不是失败** |
| `node --test test/docs-paths.test.js` | ⚠️ 3 过 / 4 红 | 既有红，见 §3.4 / §4.6 |
| `node --test test/docs-consistency.test.js` | ⚠️ 15 过 / 10 红 | 既有红 |
| `node --test test/i18n.test.js` | ⚠️ 8 过 / 2 红 | 既有红 |
| `node --test test/golden.test.js` | ⚠️ 红 | 语料不在本 checkout，见 §3.5 |
| `node tools/doctor.mjs` | ⚠️ exit 1 | 唯一 ✘ 是 `MANIFEST.json`（这是工作树，不是发行包），见 §3.10 |
| `npm run ci` | 未逐项跑 | 会依次跑 setup/test/smoke/lint/imports/typecheck；上面几处既有红会让它停在 test |

**改动前的自检姿势**：先 `node <你动的那一个测试文件>` 单跑，再把同目录的兄弟文件跑一遍，
最后才 `npm run ci`。红先对照本节的表 —— 别把既有的红算在自己头上，也别拿它当借口。

---

## 6. 交付与上线怎么做

**这一节只给"去哪看"，不另写一套命令** —— 命令会随着蓝绿/单槽的差别分叉，写在这里必然过期。

### 6.1 一切从这里开始

- **[05-部署/records/部署说明.md](../05-部署/records/部署说明.md)** —— 部署与运维的总文档（一千二百多行）。顶部有状态横幅，
  中部的「服务器知识」是**看懂这套东西怎么转**的速查（架构图、四层对象对照、端口、切槽只改一个文件、目录地图、
  公告存在哪、开机自启、常见只读命令、两个排查坑），末尾是「华为云那台 —— 凭据与操作」。
  **带日期的历史章节保留原样**，那些命令是针对当时的**单槽**写的，别照着在今天的线上执行。
- **[05-部署/README-上线记录索引.md](../05-部署/README-上线记录索引.md)** —— 逐版上线记录的索引（版本倒序，一行一版）。
  要发新版，看**最近一份 0.19.XX 上线记录**，照它那一版的打包/部署/校验/回滚顺序走。
- **[05-部署/records/线上后台实况-20261013.md](../05-部署/records/线上后台实况-20261013.md)** —— 逐项实测的服务器现状长文。

### 6.2 两台机器，两种形状

| | **阿里云 47.122.107.213** | **华为云 123.60.85.255** |
|---|---|---|
| 槽 | **蓝绿双槽**：`stronghold-a`(:3000) / `stronghold-b`(:3001)，同一时刻一个对外 | **单槽**：`stronghold-019`(127.0.0.1:3001) |
| 入口 | nginx :80，切流只改 `/etc/nginx/stronghold-upstream.conf` 那一行 | nginx :80/:443 → `upstream sp_backend` |
| 目录 | `/opt/Stronghold-Protocol-a` / `-b` | `/opt/Stronghold-Protocol-019` |
| 发版 | **零停机**：解包到空闲槽 → 起服自检 → 切 upstream → 旧槽排空后停 | **要停机**（约 1 分钟）：等空场 → 换包 → `systemctl restart` |
| 登录 | `admin@`，需要 `sudo` | 直接 `root@` |
| 回滚 | 切回上一槽（秒级） | 解回上一个备份包再重启 |

两台共用同一把部署私钥 `05-部署/ssh/sp_deploy`（ED25519，**不要提交、不要外发**）。

### 6.3 最近三份上线记录（新版照这个模板写）

| 版本 | 记录 | 一句话 |
|---|---|---|
| **0.19.51**（线上） | [0.19.51-上线记录-20261107.md](../05-部署/records/0.19.51-上线记录-20261107.md) | 指令卡（第三类内容）上线 ＋【伊比利亚】盟约（第 24 条）；阿里云槽 b `c98f6b918204`、华为云 `8f1867c58e62` |
| 0.19.50 | [0.19.50-上线记录-20261106.md](../05-部署/records/0.19.50-上线记录-20261106.md) | 【圣佑】狙击改整局累计 ＋ 表情盘 3 页自绘表情 |
| 0.19.49 | [0.19.49-上线记录-20261106.md](../05-部署/records/0.19.49-上线记录-20261106.md) | 修「好多人说卡飞」：引擎级 ping-pong 环、日志吃满 CPU、11 万次白跑的素材 302 |

每一份记录的骨架都是同一套：**版本表（`APP_VERSION` / `UPSTREAM_VERSION` / `PROTOCOL_VERSION` / 发行 tag / 各槽 build）
→ 这一版改了什么 → 测试 → 打包（包名 / 大小 / sha256）→ 阿里云怎么发的 → 华为云怎么发的 → 回滚 → 上线后自检**。
写新版就照它填，别自创格式。

### 6.4 发版前必须自己回答的三个问题

1. **要不要 `golden:update`？** 只有"有意改玩法"才要；只改文案/界面/视图字段的，golden 不动（记录里都写着这一句）。
2. **协议版本号动没动？** `PROTOCOL_VERSION` 只在推送帧**形状**变化时抬；只是加老页面会忽略的字段，不抬。
   抬了就等于所有开着的标签页会被要求刷新（`version mismatch`），这是有意的代价。
3. **素材动没动？** 素材不进代码包（`sp-*.tar.gz` 约 42–45 MB），要么走素材同步脚本，要么另外发素材包。
   时装那 2193 个文件 2026-11-02 起搬到了站点素材 `/assets/skins/`（见 0.19.45 记录）。

---

## 附录：历史 —— 0.3.0 海克斯那一版

> 这一节是 **2026-10-08 那份交接书**压缩后的存活部分。它的整章交付细节（§4 全章、§6 待办、§7 速查里的命令）
> 已经不再有操作性，只留**对今天仍有解释力**的事实。**所有 `cd Stronghold-Protocol-repo` 之类的路径都是历史路径，现已不存在。**

### A.1 海克斯是什么

一局里的**随机增益三选一**：在第 1 / 6 / 11 回合（那是 2026-10 的口径）开始前，每名玩家并行拿到 3 枚候选、选 1 枚，
每人 1 次刷新，超时随机取一枚；**敌人**同回合获得 1 枚**同稀有度**的，且**整局累计**（乘区相乘）。
稀有度三档（白银 / 黄金 / 棱彩），单枚系数有上界、累计乘积也有上界（有测试断言）。

**今天的实际口径以数据为准**，别信任何散文里的数字。本机 `app/data/hextech.json` 实测：

| 项 | 今天 |
|---|---|
| `format.rounds` | `[1, 3, 6, 7, 11]`（`exclusiveRounds: [7]`） |
| 每次候选 / 刷新次数 / 计时 | `offer: 3` / `rerolls: 1` / `timerSec: 30`（`timeout: "random"`） |
| 池子规模 | **玩家 138 条 / 敌方 43 条** |

> 旧交接书写的是「66 玩家 + 24 敌方」，那是 2026-10 第三批之后的数字；此后又叠了很多批，
> **138 / 43 才是今天的值**。要权威数字就读 `app/data/hextech.json`，要改名单就改 `app/tools/hextech/roster.mjs`。

### A.2 当年踩过、今天仍然有借鉴价值的六个坑

1. **名单改了必须重新生成**：`app/tools/hextech/roster.mjs`（唯一手写来源）→ `node app/tools/build-hextech.mjs` →
   `app/data/hextech.json`。有测试断言**磁盘内容 == 生成内容**，手改数据当场红。
2. **预览与实际必须走同一套倍率**。当年 `countAdd` 这类敌方增益只作用在实际战斗里，
   备战预览（`server/match/match/views.js` 的 `nextEnemiesFor`）少报敌人 —— 玩家看到 3 只、打起来 4 只。
   凡是"改变敌人数量/属性"的内容，**预览路径必须一起过**。
3. **诚实客户端的战果会被判伪**。战斗是客户端权威的，服务端按 `server/match/fields.js` 的 `specBounds` 校验；
   内容新增的任何货币/层数额度没算进上界，**诚实**的战报就会被拒收、整场被服务端重算。
   当年因为"首杀给资金"漏了这一条，`fullmatch` / `clientCombat` 整片红。
4. **把数值写死的用例会被抽卡扰动**。名单一变、同一种子抽到的海克斯就变，于是
   `test/match/harness.js` 里有了 `withoutHextech()`（把池子清空）—— **今天还在导出**，
   写"某回合资金必须是 N"的用例时用它。
5. **浮层的指针事件白名单**。"点空白处取消选中"的 `pointerdown` 会把确认按钮自己的 pointerdown 先吃掉，
   按钮随即被卸载、click 永远到不了。白名单函数 `keepsArmed`（今天仍在 `app/public/js/ui/hexOverlay.js`）
   必须包含确认键。**任何"点一下选中、再点一下确认"的浮层都会重犯这个错。**
6. **素材只进本机**。海克斯图标/音效当年从第三方 Godot mod 的 `.pck` 解包，
   全部落在 `public/assets/local/**` + `data/local-assets.json`（两者都不入库）。
   当年的 PCK 解析器 `tools/hextech-import.mjs` **在这个 checkout 里已经没有**；第三方 mod 的图标与边框也早已移除，
   只剩两个音效，来源记在 `app/NOTICE.md`。

### A.3 那一版留下的、今天还能直接用的东西

| 还在 | 在哪 |
|---|---|
| 名单（唯一手写来源） | `app/tools/hextech/roster.mjs` |
| 生成器 | `app/tools/build-hextech.mjs` → `app/data/hextech.json` |
| 纯逻辑（前后端共用） | `app/shared/hextech.js` |
| 对局层（阶段、竞态、超时、AI、敌方结算） | `app/server/match/match/`（海克斯草稿那一段） |
| 对局辅助（立即效果 / 持久 EffectRef / 敌方倍率） | `app/server/match/hextech.js` |
| 内容侧处理器 | `app/server/sim/content/hextech.js` |
| 规则叙事（当时的完整章节） | [app/docs/history/0.3.0.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/history/0.3.0.md) |
| 数值与平衡的现状 | [app/docs/BALANCE.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/BALANCE.md) |

### A.4 已经不存在的历史路径（本文与旧文里出现过的）

| 历史路径 | 现状 |
|---|---|
| `Stronghold-Protocol-repo/` | **不存在**（0.3.0 时代的上游源码树克隆，2026-10-11 被合并后删除） |
| `Stronghold-Protocol/`（v0.2.1 发行整合包） | **不存在**（已并入源码树目录） |
| `参考对象/`、`HextechRunes/` | **不存在** |
| `tools/hextech-import.mjs` | **不存在**（PCK 解析器） |
| 旧的「只玩整合包」入口 | 作废。今天只有 `app/` 这一棵，`npm start` |
| 旧 §7 速查里的 `cd $REPO` | 作废。今天的等价物是 `cd Stronghold-Protocol-Forge-协议源石版/app` |

---

## 附：这份文档怎么维护

- 改完代码顺手核一遍本文里的**命令与数字**（尤其 §3 的坑、§5 的表），过期就改，别让它再变成第二份"照抄必失败"的交接书。
- 顶部那句「本文最后核对 YYYY-MM-DD」跟着改。
- 工作区级目录变化以 [00-目录说明.md](../00-目录说明.md) 为准；领域文档的索引以
  [app/docs/README.md](../Stronghold-Protocol-Forge-协议源石版/app/docs/README.md) 为准 —— **本文只当入口，不当权威**。
