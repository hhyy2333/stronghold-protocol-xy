# 素材来源与许可

- **包内容**：官方时装的头像（180×180）与半身像（180×360）WebP，共 276 套 / 174 名干员。
- **来源**：社区整合包「卫戍协议融合版 0.3.3」里的外观插件 `plugins/official-skins-273`（`assets.json` + `skins/*.webp`），
  它是官方客户端素材的整理件；版权归 Hypergryph / Yostar，**仅限非商业同人使用**（与本仓 `NOTICE.md` 同一口径）。
- **为什么不进 git**：`AGENTS.md`「No game art in git」—— 美术素材不入库。站内素材（`public/assets/skins/`）
  与 `PROVENANCE.md` 之外的一切（`pack.json`）是文本，可以入库；`public/assets/`（含那 302.7 MB 战斗模型）已在 `app/.gitignore` 里忽略。
- **包含局内战斗 Spine**：276 套战斗模型（302.7 MB / 1641 个文件：`.skel` + `.atlas` + 贴图），从融合版的
  `plugins/official-skins-models-1/2/3` 转来，落在 `public/assets/skins/spine/` 下（同样不进 git）。每套的 `art.spine` 带
  `skel` / `atlas` / `textures` 与 `tools/assets/anim-roles.mjs` 解出来的 `anims`（缺 `anims` 时
  `assets.js validSpine()` 会把它当成没有模型）；骨架全部是 Spine 3.8.99。
- **怎么重建（两半，顺序不能反）**：`node .scratch/make-official-skins.mjs [<融合版插件目录>]` 生成头像与半身像，
  再 `node .scratch/make-official-skin-models.mjs` 补战斗模型（26 套属于本仓没有的干员，两侧都会跳过）。
  两个脚本都不进 git，重跑第二遍会自己报「无变化」。图脚本会整份重写 `pack.json`（连 `name` / `version` /
  `description` 一起改回「只有图」的说法）与本节，所以**先图、后模型**。
- **不包含**：语音。
- **手工补录（2026-11-07）**：蓝毒 `char_129_bluep` 的 2 套时装不在融合版里（那 174 名干员是个子集），
  按 PRTS 补：`bluep_marthe_3` 浅滩律动（玛尔特/III）、`bluep_iteration_2` 哀律西昂夜曲（命途迭代/II）。
  - **头像**：`media.prts.wiki` 的 `头像_蓝毒_skin1.png` / `skin2.png`（180×180）→ `public/assets/skins/art/`。
  - **局内模型**：PRTS 的 spine 接口 `torappu.prts.wiki/assets/char_spine/<charId>/meta.json` 给出每套时装的
    `{正面,背面,基建}` 文件路径；按它取 `<stem>.skel/.atlas/.png` 到 `public/assets/skins/spine/`。
    `anims` / `animations` / `hits` 用 `tools/assets/skel.mjs` 的 `parseSkel` 从骨架里解出来（与其余 276 套同一条路）。
  - **半身立绘**：同样在 `media.prts.wiki`，文件名 `立绘_蓝毒_skin<N>.png`（<N> = 时装序号，1 浅滩律动 / 2 哀律西昂夜曲）。
    目录是 MediaWiki 的 md5 分桶 —— `md5(文件名)` 取前 1 位 / 前 2 位当路径（`头像_蓝毒_skin1.png` → `bdd0…` → `b/bd/`）。
    原图 2048² / 2300²，裁成 **180×360** WebP 存 `p_char_129_bluep_<series>_<n>.webp`。
  - 官方 skinId ↔ 包内 id：`char_129_bluep@marthe#3` → `bluep_marthe_3`、`char_129_bluep@iteration#2` → `bluep_iteration_2`；
    骨架文件名带 `char_129_bluep_` 前缀，包内 id 不带（照 `kalts_boc_6` 的既有写法）。
- **半身立绘的裁切口径（2026-11-12 修正）**：`skins/art/p_*.webp` 一律是**头部按框高 40%~46%、顶部留 5%~7% 的半身像**，
  不是「整张插画等比装进 180×360」。
  - 病征：第一版按后者做，蓝毒那 2 张把整幅 2048²/2300²（含大片背景墙与虚影）压进 180×360，人物只剩几十像素高；
    在 `lo-card__art` / `lo-op__art` / 详情页都是 `object-fit: cover` 的方框里，于是显示成一条细带、四周留白 ——
    业主 2026-11-12 报的「皮肤显示有问题」就是这一条（全仓 278 张里只有这 2 张的内容高度低于 270px）。
  - 判据：成品的内容框（alpha > 10）高度必须接近满高（≥ 约 340/360），头发横向跨度占框宽 0.6~0.9。
  - 复刻方法：先用「高饱和粉发」的色域在源图上定位头部（限制在画面上半 + 中间 60% 的列带内，避开背景装饰），
    以头高 / 0.40 ≈ 框高、框宽 = 框高 / 2，横向以头中心对齐、纵向让发顶落在框高 5.5% 处，再 `Image.LANCZOS`
    缩到 180×360 存 WebP（quality 94）。源图与备份在 `.scratch/bluep_portrait/` 与 `.scratch/bluep_portrait_backup/`。
  - 未改动：`art.avatar` / `avatarE2`（180×180 的官方头像本来就是按脸裁好的）与 `art.spine`（局内模型）。
