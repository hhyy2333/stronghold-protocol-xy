# 卫戍协议：盟约 · Stronghold Protocol

## 声明

> [!IMPORTANT]
> - 本项目是玩家自制的**非官方同人作品**，与上海鹰角网络科技有限公司（Hypergryph）、Yostar 及其关联方**没有任何关系**，未获其授权或认可。
> - 《明日方舟》及「卫戍协议」相关的名称、角色、美术、音乐、音效、文本与数据等素材，版权归原权利人所有。这些素材**不适用**本项目的 GPL-3.0 许可证；GPL 只覆盖本项目自己编写的代码。
> - 仅供学习交流与个人非商业使用。**严禁任何形式的盈利**，包括但不限于：售卖本项目或整合包、付费下载或付费分发、收费服务器或收费代开、广告 / 打赏 / 会员等变现方式，以及其他任何商业用途。
> - 本包为了方便玩家附带了游戏的美术与音频素材，下载即视为同意本声明。请勿将素材用于本项目以外的用途或**单独再分发**。完整条款见 [NOTICE.md](Stronghold-Protocol-Forge-协议源石版/NOTICE.md)。
> - 权利人如认为本项目侵犯其权益，请通过 Issue 联系，我们会**立即删除**相关内容。
> - 本项目按「现状」提供，**不提供任何担保**，使用风险自负。

## 这份 README 说完了什么、没说什么

上面只有法律声明。**这个工作区里没有「项目总览」性质的 README** —— 入口按目的分成三份：

| 你想做的事 | 读哪份 |
|---|---|
| 看清这台机器上什么在哪、多大、能不能删、哪些路径已经没了 | [00-目录说明.md](00-目录说明.md) |
| 接手开发：项目是什么、怎么跑、哪些坑还在 | [04-文档/HANDOVER.md](04-文档/HANDOVER.md) |
| 了解游戏本体：玩法、编辑器、工坊、装包 | [Stronghold-Protocol-Forge-协议源石版/app/README.md](Stronghold-Protocol-Forge-协议源石版/app/README.md) |
| 改代码前先读的硬规则 | [Stronghold-Protocol-Forge-协议源石版/app/AGENTS.md](Stronghold-Protocol-Forge-协议源石版/app/AGENTS.md) · [CONTRIBUTING.md](Stronghold-Protocol-Forge-协议源石版/app/CONTRIBUTING.md) |
| 全部设计文档的索引 | [Stronghold-Protocol-Forge-协议源石版/app/docs/README.md](Stronghold-Protocol-Forge-协议源石版/app/docs/README.md) |
| 部署与上线 | [05-部署/records/部署说明.md](05-部署/records/部署说明.md) · [05-部署/README-上线记录索引.md](05-部署/README-上线记录索引.md) |

当前版本：**0.19.52**，跟随官方 **0.3.3**（[app/shared/constants.js](Stronghold-Protocol-Forge-协议源石版/app/shared/constants.js) 的 `APP_VERSION` / `UPSTREAM_VERSION`；以常量而不是散落在文档里的数字为准）。

开玩：双击 [启动游戏.bat](Stronghold-Protocol-Forge-协议源石版/启动游戏.bat)，或 `cd Stronghold-Protocol-Forge-协议源石版\app; npm start` → <http://localhost:3000>。

> 历史路径 `Stronghold-Protocol-repo\` 已不存在（旧文档里到处是它），它的一切内容现在都在 `Stronghold-Protocol-Forge-协议源石版\app\`。

