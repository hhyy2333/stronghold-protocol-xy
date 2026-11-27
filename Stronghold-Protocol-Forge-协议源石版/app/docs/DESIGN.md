# 卫戍协议：盟约 — Web Remake · Architecture & Contracts (DESIGN.md)

This is the **single source of truth** for every implementer. Research lives in `docs/research/` (start with `00-INDEX.md`; where a research file's body and its "Addendum (critic)" disagree, the addendum wins). When this document and research disagree, **this document wins**; when this document is silent, follow research; when both are silent, choose the simplest faithful behaviour and write it down in the module's header comment.

Language: player-facing text is **Simplified Chinese** — the only maintained language (the owner's decision of 2026-11-12; docs/I18N.md §5). UI strings go through `t('中文')` and are written once, in Chinese; the English / 日本語 / 한국어 / 繁體中文 packs that shipped in 0.2.0 (§25.2) stay loadable and frozen, and no new string owes them an entry. Code, comments and identifiers are English.

Versions: the first public release was **0.1.0** (2026-10-02, the state of §0–§20.15); the releases after it add the player feedback and GitHub reports — 0.1.1 §21, 0.1.2 §22, 0.1.3 §23, 0.1.4 §24 — and **0.2.0** (2026-10-07; `CHANGELOG.md`) the maintainability refactor, two languages, 补位, 自选编队 and their fidelity work — §25 — **0.2.1** (2026-10-07) the 联防 battlefield restored, full potential and the GitHub fixes after it — §26 — and **0.2.2** (2026-10-09) per-operator 潜能 / 练度, Japanese voices, the statistics page, 失衡, whole-frame attack timing and the GitHub fixes after 0.2.1 — §27. **0.2.3** (2026-10-10; `package.json`, `shared/constants.js APP_VERSION`) 克莱门莎 and new modules, community fixes, text size, per-operator voices, installation, the opening reroll and local match recovery — §30. **0.2.4** (2026-10-11) the official shared card pool and item stock, Raid revival and #475, and the community fixes after 0.2.3 — §31 — and **0.2.5** (2026-10-12) the funnel's body-hit split, half-even hit tiles, the official damage numbers, random boss partners and the retained Touch medic — §32 — and **0.2.6** (2026-10-13) the host-bandwidth layers 0 and 1 (no BGM download while the music is silent, WebSocket compression, content-hashed asset URLs with long caching, brotli, WebP guide pages), the official scene light gains, the impostor bounds, the deploy-animation replays, the optional ammo count and the community fixes after 0.2.5 — §33, the state described by this document; its rules supersede the corresponding 0.2.5 ones. The labels v1 / v2 / v2.1–v2.5.2 in §0, §14–§20 and in the BALANCE / SIM comparisons name the design generations and the private playtest builds that came before it; they are kept as history.

---

## Where each section lives

Section numbers are global and never change: code, tests and the other documents cite them as "DESIGN §N". The
current rules by area are in `docs/design/`, the per-release revisions (the evidence behind each rule) in
`docs/history/`. When a revision changes a rule, the rule in `docs/design/` is rewritten too (the revision lists the
normative lines it rewrote).

| sections | file | content |
|---|---|---|
| §0, §1, §2, §11, §12 | [design/overview.md](design/overview.md) | Scope, stack, repository layout, quality bar |
| §3, §4 | [design/geometry-time.md](design/geometry-time.md) | Coordinates, fields, geometry and time |
| §5, §7 | [design/engine.md](design/engine.md) | The battle engine (server/sim) and content modules |
| §6, §16 | [design/match.md](design/match.md) | The match and meta engine (server/match), operator loadouts |
| §8, §14 | [design/network.md](design/network.md) | The network protocol and client-side combat |
| §9, §10, §13, §15 | [design/client.md](design/client.md) | Rendering, UI, local-client art, the 3D board |
| §17 | [history/v2.2-playtest3.md](history/v2.2-playtest3.md) | User playtest #3 (v2.2) |
| §18 | [history/v2.3-playtest4.md](history/v2.3-playtest4.md) | User playtest #4 (v2.3) |
| §19 | [history/v2.4-playtest5.md](history/v2.4-playtest5.md) | User playtest #5 (v2.4) |
| §20 | [history/v2.5-playtest6.md](history/v2.5-playtest6.md) | User playtest #6 (v2.5) and its follow-ups, up to 0.1.0 |
| §21 | [history/0.1.1.md](history/0.1.1.md) | 0.1.1 — player feedback after 0.1.0 |
| §22 | [history/0.1.2.md](history/0.1.2.md) | 0.1.2 — GitHub issues after 0.1.1 |
| §23 | [history/0.1.3.md](history/0.1.3.md) | 0.1.3 — community reports after 0.1.2 |
| §24 | [history/0.1.4.md](history/0.1.4.md) | 0.1.4 — community reports after 0.1.3 |
| §25 | [history/0.2.0.md](history/0.2.0.md) | 0.2.0 |
| §26 | [history/0.2.1.md](history/0.2.1.md) | 0.2.1 — after the 0.2.0 release |
| §27 | [history/0.2.2.md](history/0.2.2.md) | 0.2.2 — after the 0.2.1 release (2026-10-09) |
| §28 | [design/mod-layer.md](design/mod-layer.md) | The mod layer: identity, loading, isolation, versioning, distribution |
| §29 | [design/meta-payload.md](design/meta-payload.md) | The match meta payload: a pack's server-side match logic (`server.meta`) |
| §30 | [history/0.2.3.md](history/0.2.3.md) | 0.2.3 — after the 0.2.2 release (2026-10-10) |
| §31 | [history/0.2.4.md](history/0.2.4.md) | 0.2.4 — after the 0.2.3 release (2026-10-11) |
| §32 | [history/0.2.5.md](history/0.2.5.md) | 0.2.5 — after the 0.2.4 release (2026-10-12) |
| §33 | [history/0.2.6.md](history/0.2.6.md) | 0.2.6 — after the 0.2.5 release (2026-10-13) |
| §34 | [history/0.3.0.md](history/0.3.0.md) | 0.3.0 — the plugin system (2026-10-14) |
| §35 | [design/vfx-format.md](design/vfx-format.md) | Official battle effects: the extracted format (0.3.0, Phase 1a–1d) |
| §36–§39 | **保留号，无文件** | 上游 0.3.1（§36）/ 0.3.2（§37）的章号，被代码注释大量引用（如 "upstream 0.3.2 §37.19"）；§38 / §39 是 [history/0.3.3.md](history/0.3.3.md) §40 明写「留给将来整章移植」的空号。本仓未整章移植这两版，只挑了其中一部分搬进来（取舍见 §40 与仓库根 `04-文档/上游0.3.3对比/`）。这四号**故意没有文件**，`test/docs-paths.test.js` 的 RESERVED 表就是它们 |
| §40 | [history/0.3.3.md](history/0.3.3.md) | 0.3.3 — 上游 0.3.1–0.3.3 的修复移植（2026-10-30） |
| §41 | [history/0.19.41.md](history/0.19.41.md) | 0.19.41 — 从别人做的「融合版 0.3.3」里取的两件：开场演出、皮肤决策层（2026-11-01） |
| §42 | [history/0.19.45.md](history/0.19.45.md) | 0.19.45 — 时装素材搬进站点素材 `/assets/skins/`：预载、素材包与对局数据面的内容哈希（2026-11-02） |
| §43 | [history/0.19.46.md](history/0.19.46.md) | 0.19.46 — 【特限恢复】下普通形态的模组始终显示、可更换，四处界面与服务端读同一份 3 级记录（2026-11-03） |
| §44 | [history/0.19.52.md](history/0.19.52.md) | 0.19.52 — 界面文案只维护简体中文：语言包冻结、同步点与判据随之撤销（2026-11-12） |
| §45 | [history/0.19.64.md](history/0.19.64.md) | 0.19.64 — 两处点名：霍尔海雅叠层上限再翻一倍（×4）、空弦在拉特兰被禁时不再跟着被禁（2026-11-21） |
| §46 | [history/0.19.68.md](history/0.19.68.md) | 0.19.68 — act3 战斗侧特质的最后 6 条 effectKey 全部落地：配对通道、再部署时间的幂等、整备区召唤（2026-11-22） |
| §47 | [history/0.19.69.md](history/0.19.69.md) | 0.19.69 — 两处「解析到空格子」：选择自编不再借用 briefing 的两栏网格、只有 E2 一张图的干员把普通档补上（2026-11-24） |
| §48 | [history/0.19.70.md](history/0.19.70.md) | 0.19.70 — 93 个只有本机客户端才有模型的敌人补上 `spineLocal`：增量出包路径一直没有这一项，敌人刷出来但画面上什么都没有（2026-11-28） |

Supplementary (no section numbers of its own): [RECORDS.md](RECORDS.md) — 对局战绩与可选账号（`SP_ACCOUNTS=1`）。
