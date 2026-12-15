## Agent skills

### Issue tracker

Issues and specs live as GitHub issues in `hhyy2333/stronghold-protocol-xy`, driven by the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage roles, unchanged (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), plus the `wayfinder:*` ticket labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context，但**这两处目前都还没有建**：根目录没有 `GLOSSARY.md`，也没有 `docs/adr/`（`Test-Path` 实测为 False）。`docs/agents/domain.md` 写的是建好之后的口径。

领域文档现在实际在源码树里：`Stronghold-Protocol-Forge-协议源石版/app/docs/`（入口 `app/docs/README.md`，设计索引 `app/docs/DESIGN.md`，代码地图 `app/docs/ARCHITECTURE.md`，硬规则 `app/AGENTS.md`）。

单个上下文的规则不变：要写术语表就写根目录那一个 `GLOSSARY.md`，要记决策就写根目录这一套 `docs/adr/`——不要另开 `GLOSSARY-MAP.md`，也不要给子项目各建一份。
