#!/usr/bin/env node
// tools/asset-aliases.mjs — 策略头像别名：手写策略之间共用一张图（管理员2 / 管理员3 用管理员的头像）。
//
// 背景：`tools/build-data.mjs CUSTOM_BANDS` 的三条手写策略在官方素材索引里都没有条目。管理员自己那张图是随包发出的
// `public/assets/band/band_admin.png`（`tools/assets/plan.mjs HAND_BAND_ICONS`，叶子没有 URL，`fetch-assets` 按磁盘上
// 的文件发布）。业主 2026-10-31「把管理员2，3策略图像加上，用管理员策略的图像」：管理员2 / 管理员3 不再需要自己的文件，
// 直接指到同一张 —— 也就是清单里 `bands.band_admin2` / `bands.band_admin3` 与 `bands.band_admin` 同一个 URL。
//
// 为什么单独一个工具、而不是直接跑 `node tools/fetch-assets.mjs`：那个命令会**整份重建** `data/assets.json`，而这台机器
// 上没有解包出来的自制素材（娅娜的 spineLocal 等 600 多个条目会被判为丢失，它于是保留旧清单、拒绝写入）。这个工具只做
// 「把别名条目补进现有清单」这一件事：不动别的键、不动别的文件，幂等，并且按 `fetch-assets` 同一套 `contentHash` /
// `stats` 记账（`hash` = 去掉 version / hash / generator / stats 的 body，与 tools/assets/manifest.mjs 逐字一致）。
//
// 别名表只有一处：`tools/assets/plan.mjs HAND_BAND_ICON_ALIASES`。计划侧改过了，一次完整的 `fetch-assets` 重建也会写出
// 同样的条目 —— 这个工具只是让当前清单不必等那次重建。
//
// 用法：  node tools/asset-aliases.mjs [--dry-run] [--check]
//   --dry-run  只打印将要写入的条目
//   --check    缺条目时退出 1（CI / 打包前用）
import { existsSync, readFileSync, readdirSync, writeFileSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HAND_BAND_ICON_ALIASES, HAND_ITEM_ICONS, HAND_BOND_ICONS } from './assets/plan.mjs';
import { VOICE_BATTLE_SLOTS } from './assets/audio.mjs';
import { ACT3_BOND_ENEMY_KEYS } from './act3-bonds.mjs';
import { contentHash } from './assets/manifest.mjs';
import { parseSkel } from './assets/skel.mjs';
import { atlasInfo, normalizeAtlas } from './assets/atlas.mjs';
import { pngSize } from './assets/formats.mjs';
import { resolveRoles } from './assets/anim-roles.mjs';
import { applyRoleFix, PREFAB_SPINE_ROLES } from './assets/spine.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = join(ROOT, 'data', 'assets.json');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const check = args.includes('--check');

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
/** 读 data/<name>.json（缺文件时给 {}；build-data 没跑过的机器不该让这个工具崩）。 */
const readOwnData = (name) => { try { return readJson(join(ROOT, 'data', name + '.json')); } catch { return {}; } };

/**
 * **新内容的干员素材**：act3 / 伊比利亚 / 聚合这些「本作新加」的干员，在官方素材索引（docs/research/07-assets.json）
 * 里没有条目 —— 那份只覆盖 act2。它们的图与 spine **已经在本机磁盘上**（`public/assets/char/avatar|portrait`、
 * `public/assets/spine/op/<charId>/{front,back}`，由解包与 `tools/fetch-assets.mjs` 取下来的），但清单里没有对应条目
 * ⇒ 客户端 `chessAvatarUrl` 拿到 null、画成首字占位（业主 2026-11-12「新增内容的素材都消失了」）。
 *
 * 这个函数按 `tools/assets/plan.mjs` 同一条路径与同一个形状，**只读磁盘**把这些条目补进 `manifest.chars`：
 *   avatar / avatarE2 / portrait / portraitE2（有哪张写哪张）
 *   spine.front / spine.back：与 processModels 完全一样的解析（atlas 定尺寸、parseSkel、resolveRoles + PREFAB_SPINE_ROLES），
 *   所以重建出来的条目与一次完整 fetch-assets 的产物同形。
 * 只处理 `chars` 里**还没有**的 charId；磁盘缺图的跳过（并报告）。
 * @returns {{ wanted: Array<[string, any]>, missing: string[] }}
 */
function collectCharEntries(manifest, charIds, skillIndicesOf = () => [0], isNewContent = () => false) {
  const have = manifest.chars || {};
  const wanted = [];
  const missing = [];
  const base = (rel) => rel.slice(rel.lastIndexOf('/') + 1);
  // 磁盘路径 public/assets/<rel>，站内 URL /assets/<rel> ⇒ rel 一定以 'assets/' 开头
  const alt = (rel) => (existsSync(join(ROOT, 'public', rel)) ? `/${rel}` : null);
  for (const id of charIds) {
    // 已有条目也可能不完整（上一版只解析了 skill index 0）：缺某个可选下标的 clip 就重算这一条。
    // **只重算 `isNewContent` 的那些**：官方 216 条是从官方索引整份生成的，这台机器上没有全套文件，
    // 按磁盘子集重建会把它们变成残条目。
    const prev = have[id];
    const idxs = skillIndicesOf(id);
    if (prev && !isNewContent(id)) continue;
    const prevSkills = prev?.spine?.front?.anims?.skills;
    const complete = !!prev && prev.avatar && (!prevSkills || idxs.every((i) => prevSkills[String(i)]));
    if (complete) continue;
    // 不完整 ⇒ 删掉旧条目，重新解析（下面 wanted 会把它加回去）
    const entry = {};
    const av = alt(`assets/char/avatar/${id}.png`);
    if (av) entry.avatar = av;
    const av2 = alt(`assets/char/avatar/${id}_2.png`);
    if (av2) entry.avatarE2 = av2;
    const po = alt(`assets/char/portrait/${id}_1.png`);
    if (po) entry.portrait = po;
    const po2 = alt(`assets/char/portrait/${id}_2.png`);
    if (po2) entry.portraitE2 = po2;
    // 自制干员（娅娜 / 真言 / 蓝毒… 的补位形态）的图只在本机 local 组里：public/assets/local/char/<charId>/
    // 站内路径同样是 /assets/local/... ⇒ 没有 char/ 下的副本时直接指过去（客户端 chessAvatarUrl 只认 URL）。
    const localGroup = `char/${id}`;
    const localRel = (name) => `assets/local/${localGroup}/${name}`;
    if (!entry.avatar && existsSync(join(ROOT, 'public', localRel('avatar.png')))) entry.avatar = `/${localRel('avatar.png')}`;
    if (!entry.avatarE2 && existsSync(join(ROOT, 'public', localRel('avatar_2.png')))) entry.avatarE2 = `/${localRel('avatar_2.png')}`;
    if (!entry.portrait && existsSync(join(ROOT, 'public', localRel('portrait_1.png')))) entry.portrait = `/${localRel('portrait_1.png')}`;
    if (!entry.portraitE2 && existsSync(join(ROOT, 'public', localRel('portrait_2.png')))) entry.portraitE2 = `/${localRel('portrait_2.png')}`;
    const spine = {};
    for (const side of ['front', 'back']) {
      const dir = `assets/spine/op/${id}/${side}/`;
      const skelRel = `${dir}${id}.skel`;
      const atlasRel = `${dir}${id}.atlas`;
      if (!existsSync(join(ROOT, 'public', skelRel)) || !existsSync(join(ROOT, 'public', atlasRel))) continue;
      let text;
      try { text = readFileSync(join(ROOT, 'public', atlasRel), 'utf8'); } catch { continue; }
      const sizes = new Map();
      let ok = true;
      for (const page of atlasInfo(text).pages) {
        const buf = (() => { try { return readFileSync(join(ROOT, 'public', dir + page)); } catch { return null; } })();
        const sz = buf ? pngSize(buf) : null;
        if (!sz) { ok = false; break; }
        sizes.set(page, sz);
      }
      if (!ok) continue;
      const norm = normalizeAtlas(text, { pageSize: (p) => sizes.get(p) || null });
      if (norm.missingSize.length) continue;
      const info = atlasInfo(norm.text);
      if (!info.pages.length) continue;
      let sk;
      try { sk = parseSkel(readFileSync(join(ROOT, 'public', skelRel)), info.regions); } catch { continue; }
      if (!sk.animations.length) continue;
      const fixed = applyRoleFix(
        resolveRoles(sk.animations, { skillIndices: skillIndicesOf(id), numberedSkills: false, durations: sk.durations }),
        PREFAB_SPINE_ROLES[id], sk.durations,
      );
      spine[side] = {
        skel: `/${skelRel}`,
        atlas: `/${atlasRel}`,
        textures: info.pages.map((pg) => `/${dir}${pg}`),
        pma: false,
        anims: fixed.roles,
        animations: sk.durations, events: sk.events, hits: sk.hits, bounds: sk.bounds,
      };
    }
    if (spine.front) entry.spine = spine;
    if (!entry.avatar && !entry.portrait && !entry.spine) { missing.push(id); continue; }
    wanted.push([id, entry]);
  }
  return { wanted, missing };
}
const writeJson = (p, v) => { const tmp = p + '.tmp'; writeFileSync(tmp, JSON.stringify(v)); renameSync(tmp, p); };

const manifest = readJson(MANIFEST);
const bands = manifest.bands || {};
/** 每个别名要写成的值：目标策略自己的 URL。目标不在清单里 ⇒ 那份素材根本没发出去，直接说清楚而不是写 null。 */
const wanted = [];
const missingTargets = [];
for (const [bandId, of] of Object.entries(HAND_BAND_ICON_ALIASES)) {
  const url = bands[of];
  if (!url) { missingTargets.push(`${bandId} → ${of}`); continue; }
  if (bands[bandId] === url) continue;
  wanted.push([bandId, url]);
}

// act3 装备图标（HAND_ITEM_ICONS）：research 07 里没有，叶子按磁盘上的文件发布。这里是「把条目补进现有清单」的那一半，
// 与 bands 别名同一个理由（这台机器不做整份 fetch-assets 重建）。URL 规则与 plan.mjs 的 `item/<trapId>.png` 一致：
// data/assets.json 的 items 段存的是完整站内路径 `/assets/item/<trapId>.png`。
const itemUrls = Object.fromEntries(HAND_ITEM_ICONS.map((id) => [id, `/assets/item/${id}.png`]));
const wantedItems = [];
const missingItemFiles = [];
for (const [id, url] of Object.entries(itemUrls)) {
  if (!existsSync(join(ROOT, 'public', url.replace(/^\//, '')))) { missingItemFiles.push(id); continue; }
  if (manifest.items?.[id] === url) continue;
  wantedItems.push([id, url]);
}
// 新内容的干员（act3 / 伊比利亚 / 聚合）：清单里没有条目但磁盘上有图 ⇒ 按 plan.mjs 同形补进 manifest.chars。
const chessRows = (() => { try { return readJson(join(ROOT, 'data', 'chess.json')); } catch { return null; } })();
const charIds = chessRows
  ? [...new Set(Object.values(chessRows)
    .filter((c) => c && !c.isDiy && (c.assets?.avatar || c.charId))
    .map((c) => String(c.assets?.avatar || c.charId).replace(/_2$/, '')))]
  : [];
// 每个 charId 能选的技能下标（chess.skills[].index）：resolveRoles 要为**每一个**下标解析一条 clip，
// 否则非默认技能会放默认技能的动画（DESIGN §16，test/assets.test.js 的 noClip 断言）。
const skillIndicesByChar = new Map();
for (const c of chessRows ? Object.values(chessRows) : []) {
  if (!c || !Array.isArray(c.skills)) continue;
  const base = String(c.assets?.avatar || c.charId || '').replace(/_2$/, '');
  if (!base) continue;
  const set = skillIndicesByChar.get(base) || new Set([0]);
  for (const sk of c.skills) if (sk && Number.isInteger(sk.index) && sk.index >= 0) set.add(sk.index);
  skillIndicesByChar.set(base, set);
}
// 本作新加的干员：act3（_7x / _8x / _9x 号段）、伊比利亚（_6x）、聚合（_8x），以及官方 act3 的特殊单位暴躁铁皮。
// 官方 act2 的干员不在这个名单里 ⇒ 它们的清单条目一个字都不动。
// 「本作新加的干员」的判据改成**磁盘上有图、清单里没有条目**：
// 新干员的 charId 号段不可靠（灰喉 char_367_swllow / 云迹 char_4165_ctrail / 承曦格雷伊 char_1027_greyy2 /
// 历阵锐枪芬 char_1036_fang2 都不在 act3 的 6x–9x 段），按号段筛会漏掉它们。
// 反之「清单里已有条目」的官方干员一律不重建（上面那行 prev && !isNewContent 的守卫仍然要它）——
// 这里把「新内容」定义为「清单里还没有这一条」，于是官方 216 条一个字节都不动，新干员照常补。
const isNewChar = (id) => !(manifest.chars && manifest.chars[id]);

/**
 * **只有本机客户端才有的敌人模型**（`enemies[id].spineLocal`）：元数据已在 `tools/assets/local-enemy-spines.json`
 * （167 个模型，提交进仓库），但 `data/assets.json` 里只写了 67 条 —— 另外 93 条一直没进清单。
 *
 * 为什么会长成这样：`spineLocal` 只在**整份** `fetch-assets` 重建时由 `plan.mjs enemies[]` 写出，而这台机器
 * 从不做那次重建（它会把没有解包素材的 600 多个条目判丢失）。于是每次出包都是「元数据有、清单没有」。
 *
 * 症状就是业主 2026-11-28 报的「敌人模型有的没了」：这批敌人**只有本机模型**，清单里没有 `spineLocal` 又
 * 没有 web `spine` ⇒ `assets.spineEntry()` 返回 null ⇒ 敌人照常刷出来、画面上什么都没有。
 * 网格与文件一直在盘上（`public/assets/local/spine/enemy/<id>/`，`data/local-assets.json` 的
 * `spine/enemy/<id>` group 也在），缺的只是清单里那一行引用。
 *
 * 口径与 `plan.mjs` 逐字一致：`{ group: 'spine/enemy/<id>', ...meta }`。只补**清单里还没有 spineLocal** 的
 * 那几条，已有的一律不动（要么本来就对，要么是别处特意改过的）。也要求那个 group 在
 * `data/local-assets.json` 里真的存在 —— 否则补进去也是指向空处，与不补一样，还要靠 `--check` 报出来。
 * @returns {Array<[string, any]>} 要写回的 {`enemies[id].spineLocal`}
 */
function fillEnemySpineLocal(manifest, metaModels, localManifest) {
  const enemies = manifest.enemies || {};
  const groups = (localManifest && localManifest.groups) || {};
  const out = [];
  for (const [id, meta] of Object.entries(metaModels || {})) {
    if (!meta || typeof meta !== 'object') continue;
    const en = enemies[id];
    if (!en) continue;                       // 本季没有这个敌人（撤下的那些）
    if (en.spineLocal) continue;             // 清单里已经有了
    const group = `spine/enemy/${id}`;
    if (!groups[group]) continue;            // 模型文件不在本机（或没登记）→ 补了也是空引用
    out.push([id, { group, ...meta }]);
  }
  return out;
}
const localEnemyMeta = (() => {
  try {
    const j = readJson(join(ROOT, 'tools', 'assets', 'local-enemy-spines.json'));
    return j && typeof j.models === 'object' ? j.models : {};
  } catch { return {}; }
})();
const localAssetsManifest = (() => { try { return readJson(join(ROOT, 'data', 'local-assets.json')); } catch { return null; } })();
const enemySpineFills = fillEnemySpineLocal(manifest, localEnemyMeta, localAssetsManifest);

const charEntries = collectCharEntries(
  manifest, charIds,
  (id) => [...(skillIndicesByChar.get(id) || [0])].sort((a, b) => a - b),
  (id) => isNewChar(id),
);

/**
 * **只有 E2 一张图的干员**：把那张图同时登记成普通档。
 *
 * act3 的阿米娅（char_1037_amiya3，咒愈师）在官方资源里**只发了一套立绘** ——
 * `char/portrait/char_1037_amiya3_2.png` 与 `char/avatar/char_1037_amiya3_2.png`，没有 `_1` / 无后缀那两张。
 * `build-data` 给非精锐棋子写的 id 却是 `char_1037_amiya3` / `char_1037_amiya3_1`（`rec.assets` 那两行对每个干员
 * 一视同仁），而解析链只认**清单里的 URL**：`chars['char_1037_amiya3']` 只有 `avatarE2` / `portraitE2`，
 * 于是非精锐那一行解析出 null，卡面画成首字占位 —— 业主 2026-11-24「阿米娅的素材不见了」。
 *
 * 上一版补不进来有两个原因，都在这一个循环里解决：
 *   1. `collectCharEntries` 只处理「清单里还没有这一条」的干员，而她早在清单里了（`isNewChar` 为 false）；
 *   2. 它按磁盘上的文件名逐格填，没有 `_1` / 无后缀的文件就留空 —— 空的那一格正是唯一的那张图。
 *
 * 口径：**只在她确实缺普通档、而 E2 那张在盘上时**，把 E2 的 URL 写进普通档。官方 216 位干员两档都有，
 * 一个字节都不动；`_2` 仍然是精锐那一档，两个字段指向同一张图不改变任何既有行为（精锐行本来就画这张）。
 * @returns {Array<[string, any]>} 要写回的完整 chars 条目
 */
function fillEliteOnlyArt(manifest, ids) {
  const chars = manifest.chars || {};
  const out = [];
  for (const id of ids) {
    const e = chars[id];
    if (!e || typeof e !== 'object') continue;
    const add = {};
    for (const [plain, elite, rel] of [
      ['avatar', 'avatarE2', `assets/char/avatar/${id}_2.png`],
      ['portrait', 'portraitE2', `assets/char/portrait/${id}_2.png`],
    ]) {
      if (e[plain]) continue;                     // 普通档已经有了（官方干员都走这条）
      if (!e[elite]) continue;                    // 连 E2 都没有：那是真的没有图，留给占位
      if (!existsSync(join(ROOT, 'public', rel))) continue;
      add[plain] = e[elite];
    }
    if (Object.keys(add).length) out.push([id, { ...e, ...add }]);
  }
  return out;
}
const eliteOnlyChars = fillEliteOnlyArt(manifest, charIds);

// act3 新增 / 换号的两类图标，同一套「磁盘上有就补进清单」：
//   · 策略头像（data/bands.json 里 act3 那 31 条新 id，图片由 merge-act3 随包放在 public/assets/band/）
//   · 技能图标（新干员的 skchr_*.png 在 public/assets/skill/；官方索引只覆盖 act2）
const listFromDisk = (kind, ids, dir, urlOf) => {
  const out = [];
  const have = manifest[kind] || {};
  for (const id of ids) {
    if (!id || have[id]) continue;
    const rel = `${dir}/${id}.png`;
    if (!existsSync(join(ROOT, 'public', 'assets', rel))) continue;
    out.push([id, urlOf ? urlOf(rel) : `/assets/${rel}`]);
  }
  return out;
};
const bandIcons = listFromDisk('bands', Object.keys(readOwnData('bands')), 'band');
const skillIds = (() => {
  const ch = readOwnData('chess');
  const set = new Set();
  for (const c of Object.values(ch || {})) {
    if (c && c.assets && typeof c.assets.skillIcon === 'string') set.add(c.assets.skillIcon);
    // 技能记录的图标键是 **iconId**（chess.skills[].iconId），不是 icon —— 用错字段会漏掉全部多技能干员。
    for (const sk of (c && Array.isArray(c.skills) ? c.skills : [])) {
      if (sk && typeof sk.iconId === 'string') set.add(sk.iconId);
      if (sk && typeof sk.icon === 'string') set.add(sk.icon);
    }
  }
  return [...set];
})();
const skillIcons = listFromDisk('skills', skillIds, 'skill');

// act3 新敌人（tools/merge-act3.mjs 追加的 91 条）在官方素材索引里也没有条目；【莱塔尼亚】的两名盟约召唤物
// （ACT3_BOND_ENEMIES：enemy_9025_aclts 小节 / enemy_9026_acltm 乐部）的图标已经随包发在
// public/assets/enemy/icon/<key>.png ⇒ 补一条 `icon`（客户端 enemyIconUrl 只读这一条，缺了就画占位）。
const enemyIcons = [];
// act3 新增的 91 条敌人（tools/merge-act3.mjs）：图标已经从上游 yuanyan3060/ArknightsGameResource 取到
// public/assets/enemy/icon/（解包里没有这批图）。全部 act3 新增都补，不只两个召唤物。
// 清单里还没有这批 key（它们从没进过清单），所以键集合必须来自 data/enemies.json，不是 manifest。
const enemyKeysWithArt = new Set([...ACT3_BOND_ENEMY_KEYS, ...Object.keys(readOwnData('enemies'))]);
for (const key of enemyKeysWithArt) {
  const rel = `enemy/icon/${key}.png`;
  if (!existsSync(join(ROOT, 'public', 'assets', rel))) continue;
  const url = `/assets/${rel}`;
  if (manifest.enemies?.[key]?.icon === url) continue;
  enemyIcons.push([key, url]);
}

// 界面小组件：磁盘上有、清单 ui 段里没有的条目（critic_icon / reborn_icon 这两个敌人类型图标就在这一类）。
// manifest.ui 是**扁平**的 'group/name' → URL，按目录扫一遍 public/assets/ui 补缺即可（幂等）。
const uiFills = [];
{
  const uiMap = manifest.ui || {};
  const walk = (rel) => {
    const abs = join(ROOT, 'public', 'assets', rel);
    if (!existsSync(abs)) return;
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const childRel = `${rel}/${e.name}`;
      if (e.isDirectory()) { walk(childRel); continue; }
      if (!/\.(png|jpg|jpeg|webp)$/i.test(e.name)) continue;
      const key = childRel.slice('ui/'.length).replace(/\.(png|jpg|jpeg|webp)$/i, '');
      if (uiMap[key]) continue;
      uiFills.push([key, `/assets/${childRel}`]);
    }
  };
  walk('ui');
}


// 四条「没有官方 URL、图片随包发出」的盟约图标（tools/assets/plan.mjs HAND_BOND_ICONS：伊比利亚 / 乌萨斯 / 莱塔尼亚 / 聚合）：
// research 07 只覆盖 act2，没有它们 ⇒ 计划模板里那条叶子本来只有磁盘文件这一条路，**整份 fetch-assets 重建才会写进清单**。
// 这台机器不做重建，所以这里一并补。URL 规则与 plan.mjs 的 `bond/<bondId>.png` 一致。
const bondUrls = Object.fromEntries(HAND_BOND_ICONS.map((id) => [id, `/assets/bond/${id}.png`]));
const wantedBonds = [];
const missingBondFiles = [];
for (const [id, url] of Object.entries(bondUrls)) {
  if (!existsSync(join(ROOT, 'public', url.replace(/^\//, '')))) { missingBondFiles.push(id); continue; }
  if (manifest.bonds?.[id] === url) continue;
  wantedBonds.push([id, url]);
}
if (missingBondFiles.length) {
  console.error(`  盟约图标文件不在盘上: ${missingBondFiles.join(', ')}\n  它们应随包发在 public/assets/bond/<bondId>.png。`);
  process.exit(2);
}

/**
 * 清单里有没有「半套语音」条目（缺 VOICE_BATTLE_SLOTS 里任何一个槽位）。
 *
 * 上面那段补语音的口径是「盘上有完整的一套才登记」，所以这些半条记录只可能来自更早的版本 / 别人的一次运行；
 * 它们既播不全、又会让「每一个进了 audio.voice 的干员都带齐 12 个槽位」这条契约站不住
 * （test/docs-consistency.test.js「干员战斗语音」），所以要清掉 —— 这个函数是那道清理的触发条件。
 * @param {any} manifest
 * @returns {number} 要撤掉的条数
 */
function halfVoicedCount(manifest) {
  const slots = VOICE_BATTLE_SLOTS;
  let n = 0;
  for (const table of [manifest.audio && manifest.audio.voice, manifest.audio && manifest.audio.voiceJp]) {
    for (const v of Object.values(table || {})) {
      if (!v || typeof v !== 'object') continue;
      if (slots.some((s) => v[s] === undefined)) n += 1;
    }
  }
  return n;
}

/**
 * 是否还有干员缺语音 / 技能音效（决定 asset-aliases 要不要继续往下走）。
 * @param {any} manifest @param {string[]} charIds
 */
function needsAudioBackfill(manifest, charIds) {
  const voice = manifest.audio && manifest.audio.voice ? manifest.audio.voice : {};
  const units = manifest.audio && manifest.audio.sfx && manifest.audio.sfx.units ? manifest.audio.sfx.units : {};
  for (const id of charIds) {
    if (!manifest.chars || !manifest.chars[id]) continue;
    if (!voice[id] && existsSync(join(ROOT, 'public/assets/audio/voice/cn', id))) return true;
    if (!units[id] && existsSync(join(ROOT, 'public/assets/audio/sfx'))) return true;
  }
  return false;
}

if (check) {
  const all = [...wanted.map(([id]) => id), ...wantedItems.map(([id]) => id), ...wantedBonds.map(([id]) => id),
    ...charEntries.wanted.map(([id]) => id), ...eliteOnlyChars.map(([id]) => id), ...enemySpineFills.map(([id]) => id), ...enemyIcons.map(([id]) => id),
    ...bandIcons.map(([id]) => id), ...skillIcons.map(([id]) => id)];
  console.log(all.length ? `  清单缺条目: ${all.join(', ')}`
    : `  清单已包含 ${Object.keys(HAND_BAND_ICON_ALIASES).join(', ')}、${HAND_ITEM_ICONS.length} 个 act3 装备图标、${HAND_BOND_ICONS.length} 个盟约图标与全部新干员素材`);
  if (charEntries.missing.length) console.log(`  （磁盘上也没有的干员: ${charEntries.missing.join(', ')}）`);
  process.exit(all.length ? 1 : 0);
}

if (missingItemFiles.length) {
  console.error(`  act3 装备图标文件不在盘上: ${missingItemFiles.join(', ')}\n  先确认 public/assets/item/<trapId>.png 在盘上（解包 ui/decoded/06069_[uc]autochesscommon/sprites）。`);
  process.exit(2);
}
if (check) {
  const all = [...wanted.map(([id]) => id), ...wantedItems.map(([id]) => id)];
  console.log(all.length ? `  清单缺条目: ${all.join(', ')}` : `  清单已包含 ${Object.keys(HAND_BAND_ICON_ALIASES).join(', ')} 与 ${HAND_ITEM_ICONS.length} 个 act3 装备图标`);
  process.exit(all.length ? 1 : 0);
}

if (missingTargets.length) {
  console.error(`  清单里没有别名目标的头像: ${missingTargets.join(', ')}\n  先跑 node tools/fetch-assets.mjs（或确认 public/assets/band/<目标>.png 在盘上）。`);
  process.exit(2);
}
if (check) {
  console.log(wanted.length ? `  清单缺别名条目: ${wanted.map(([id]) => id).join(', ')}` : `  清单已包含 ${Object.keys(HAND_BAND_ICON_ALIASES).join(', ')}`);
  process.exit(wanted.length ? 1 : 0);
}
if (dryRun) { console.log(JSON.stringify({ bands: Object.fromEntries(wanted), items: Object.fromEntries(wantedItems), bonds: Object.fromEntries(wantedBonds), chars: Object.keys(Object.fromEntries(charEntries.wanted)), eliteOnly: eliteOnlyChars.map(([id, e]) => ({ id, avatar: e.avatar, portrait: e.portrait })), enemySpineLocal: enemySpineFills.map(([id]) => id) }, null, 1)); process.exit(0); }
/**
 * stats 与它们各自的表是否已经对得上（上面最后一段会把语音 / 音效的计数一并写对）。
 *
 * 为什么也算进这道守卫：清单里的 stats 是**生成物**，而 `audio.voice` 等表可以被别的工具（或上一版的历史产物）
 * 留在一个与计数不一致的状态上 —— 那时没有「待补条目」，却仍然需要重写一次清单（`test/docs-consistency.test.js`
 * 的「干员战斗语音」按 stats 对表）。
 */
const statsDrift = () => {
  const s = manifest.stats || {};
  const want = {
    bands: Object.keys(manifest.bands || {}).length,
    items: Object.keys(manifest.items || {}).length,
    bonds: Object.keys(manifest.bonds || {}).length,
    chars: Object.keys(manifest.chars || {}).length,
    ui: Object.keys(manifest.ui || {}).length,
    skills: Object.keys(manifest.skills || {}).length,
    sfxUnits: Object.keys(manifest.audio?.sfx?.units || {}).length,
    voiceChars: Object.keys(manifest.audio?.voice || {}).length,
    voiceJpChars: Object.keys(manifest.audio?.voiceJp || {}).length,
  };
  return Object.entries(want).filter(([k, v]) => s[k] !== v).map(([k]) => k);
};
// 语音 / 技能音效的补充也必须算进这道守卫：否则图标都齐时会在这里提前退出，
// 下面那段为新干员补 audio.voice / audio.sfx.units 的代码永远跑不到。
const staleStats = statsDrift();
if (!wanted.length && !wantedItems.length && !wantedBonds.length && !charEntries.wanted.length && !eliteOnlyChars.length
  && !enemySpineFills.length && !enemyIcons.length && !bandIcons.length && !skillIcons.length && !uiFills.length && !needsAudioBackfill(manifest, charIds)
  && !staleStats.length && !halfVoicedCount(manifest)) {
  console.log('  已经写过了，无需改动'); process.exit(0); }
if (staleStats.length) console.log(`  stats 与表不一致，重算: ${staleStats.join(', ')}`);

// 追加在 bands 末尾：`tools/assets/plan.mjs` 也是「官方 40 + HAND_BAND_ICONS + 别名」这个顺序，所以一次完整重建给出的
// 键顺序与这里相同（`hash` 是 JSON 序列化的哈希，顺序也算在内）。
for (const [bandId, url] of wanted) bands[bandId] = url;
manifest.bands = bands;
const items = manifest.items || {};
for (const [id, url] of wantedItems) items[id] = url;
manifest.items = items;
const bondMap = manifest.bonds || {};
for (const [id, url] of wantedBonds) bondMap[id] = url;
manifest.bonds = bondMap;
if (charEntries.wanted.length || eliteOnlyChars.length) {
  const chars = manifest.chars || {};
  for (const [id, entry] of charEntries.wanted) chars[id] = entry;
  // 只有 E2 一张图的干员：把那张图补进普通档（见 fillEliteOnlyArt）
  for (const [id, entry] of eliteOnlyChars) chars[id] = entry;
  manifest.chars = chars;
}
if (enemyIcons.length) {
  const en = manifest.enemies || {};
  for (const [key, url] of enemyIcons) en[key] = { ...(en[key] || {}), icon: url };
  manifest.enemies = en;
}
if (enemySpineFills.length) {
  // 只有本机客户端才有的敌人模型：`enemies[id].spineLocal`（见 fillEnemySpineLocal）
  const en = manifest.enemies || {};
  for (const [id, spineLocal] of enemySpineFills) en[id] = { ...(en[id] || {}), spineLocal };
  manifest.enemies = en;
}
if (enemyIcons.length) {
  const en = manifest.enemies || {};
  for (const [key, url] of enemyIcons) en[key] = { ...(en[key] || {}), icon: url };
  manifest.enemies = en;
}
if (enemyIcons.length) {
  const en = manifest.enemies || {};
  for (const [key, url] of enemyIcons) en[key] = { ...(en[key] || {}), icon: url };
  manifest.enemies = en;
}
if (uiFills.length) {
  const uiMap = manifest.ui || {};
  for (const [key, url] of uiFills) uiMap[key] = url;
  manifest.ui = uiMap;
}
if (bandIcons.length) {
  const bm = manifest.bands || {};
  for (const [id, url] of bandIcons) bm[id] = url;
  manifest.bands = bm;
}
if (skillIcons.length) {
  const sm = manifest.skills || {};
  for (const [id, url] of skillIcons) sm[id] = url;
  manifest.skills = sm;
}
// ---- 新干员的语音与技能音效（业主 2026-11-14「新干员的语音和技能音效呢？」）------------------------------
//
// 这两张表原本只由 tools/fetch-assets.mjs 产出，而 asset-aliases 只补图标。于是新加的四名干员
// （灰喉 / 云迹 / 承曦格雷伊 / 历阵锐枪芬）在 data/assets.json 里既没有 audio.voice 也没有
// audio.sfx.units —— 选出来是哑的、开技能没声音。
//
// 这里按**盘上真实存在的文件**补：
//   audio.voice[charId][slotKey]   来自 public/assets/audio/voice/<lang>/<charId>/<slot>.mp3
//   audio.sfx.units[charId].skills 来自 .cache/gamedata/excel/audio_data.json 的 ON_SKILL_START/ON_ABILITY_ON bank
// 只补「缺的人」，已有条目一律不动（与上面图标那套同一个口径）。
{
  const VOICES = ['cn', 'jp'];
  // 语音槽位名（charword 的 voiceId）→ manifest 的键（fetch-assets 的 SLOT_KEYS，只取战斗会播的那几个）
  const SLOT_KEYS = { CN_001: 'start', CN_002: 'idle', CN_003: 'idle2', CN_004: 'select', CN_005: 'select2',
    CN_006: 'place', CN_007: 'place2', CN_008: 'faceEnemy', CN_009: 'faceEnemy2', CN_010: 'win', CN_011: 'lose',
    CN_012: 'perfect', CN_013: 'kill', CN_014: 'lowHp', CN_017: 'upgrade', CN_018: 'skill', CN_019: 'skill2',
    CN_020: 'skill3', CN_021: 'born', CN_022: 'die', CN_023: 'retreat', CN_024: 'comeback', CN_025: 'commander',
    CN_026: 'assist', CN_027: 'shop', CN_028: 'merge', CN_029: 'level', CN_030: 'refresh', CN_031: 'sell',
    CN_032: 'bond', CN_033: 'bond2', CN_034: 'bond3', CN_042: 'gift', CN_043: 'gift2', CN_044: 'gift3' };
  const voiceRoot = join(ROOT, 'public/assets/audio/voice');
  const audioIndex = join(ROOT, '.cache/gamedata/excel/audio_data.json');
  let audioData = null;
  try { audioData = JSON.parse(readFileSync(audioIndex, 'utf8')); } catch { /* 没有索引就只补语音 */ }
  const banks = audioData && Array.isArray(audioData.soundFXBanks) ? audioData.soundFXBanks : [];

  const voice = manifest.audio.voice || {};
  const voiceJp = manifest.audio.voiceJp || {};
  const voiceLangs = manifest.audio.voiceLangs || {};
  const units = manifest.audio.sfx && manifest.audio.sfx.units ? manifest.audio.sfx.units : {};
  let addedVoice = 0, addedSfx = 0;
  /** 这次跑撤掉了几条「半套语音」的旧记录（见下面 1) 的说明）。 */
  let prunedVoice = 0;

  for (const charId of charIds) {
    if (!manifest.chars || !manifest.chars[charId]) continue;
    // 1) 语音：盘上有**完整**的战斗语音才登记（两种语言各一张表）
    //
    // 「完整」是清单契约，不是洁癖：`test/docs-consistency.test.js` 的「干员战斗语音」要求每一个进了
    // `audio.voice` 的干员都带齐 VOICE_BATTLE_SLOTS 那 12 个槽位（官方 195 人全部齐），`test/feedback7-voices.test.js`
    // 也按 stats 对表。盘上只解出了一半的干员（本机 4177 / 422 这两个只有 cn_019–032，没有登场 / 选中 / 部署 / 结算
    // 那几段）登记进去只会得到一个「开局没声音、结算没声音」的半条记录，还会把那两张表的口径弄坏 ——
    // 所以宁可整条不登记：缺的那几段本来也播不出来。
    for (const lang of VOICES) {
      const dir = join(voiceRoot, lang, charId);
      const table = lang === 'cn' ? voice : voiceJp;
      const needsSlots = (e) => !e || VOICE_BATTLE_SLOTS.some((s) => e[s] === undefined);
      // 已有的条目：**完整就一律不动**（那 195 条是官方全套，一个字节都不改）；半条才收掉重来 ——
      // 半条记录只可能来自本工具更早的一次运行（那时还不看完整性），留着会让「每一个进了 audio.voice 的干员都带齐
      // VOICE_BATTLE_SLOTS」这条契约站不住（test/docs-consistency.test.js「干员战斗语音」按它对表）。
      if (!needsSlots(table[charId])) continue;
      if (table[charId]) { delete table[charId]; prunedVoice++; }
      if (!existsSync(dir)) continue;
      const entry = {};
      for (const f of readdirSync(dir)) {
        if (!f.endsWith('.mp3')) continue;
        const slot = f.replace(/\.mp3$/, '').toUpperCase();
        const key = SLOT_KEYS[slot];
        if (!key) continue;
        entry[key] = `/assets/audio/voice/${lang}/${charId}/${f}`;
      }
      // 盘上只解出一半的干员（本机 4177 / 422 只有 cn_019–032，没有登场 / 选中 / 部署 / 结算）不登记：
      // 缺的那几段本来也播不出来，登记进去只会得到一条「开局没声音、结算没声音」的半记录。
      if (needsSlots(entry)) continue;
      table[charId] = entry;
      if (lang !== 'cn') continue;
      addedVoice++;
      // EN / KR 两档如果盘上也有，一并登记到 voiceLangs
      for (const extra of ['en', 'kr']) {
        const ed = join(voiceRoot, extra, charId);
        if (!existsSync(ed)) continue;
        const e2 = {};
        for (const f of readdirSync(ed)) {
          if (!f.endsWith('.mp3')) continue;
          const k = SLOT_KEYS[f.replace(/\.mp3$/, '').toUpperCase()];
          if (k) e2[k] = `/assets/audio/voice/${extra}/${charId}/${f}`;
        }
        if (Object.keys(e2).length) { voiceLangs[extra] = voiceLangs[extra] || {}; voiceLangs[extra][charId] = e2; }
      }
    }
    // 2) 技能音效：官方 audio_data 的 bank 名是 battle.<EVENT>.<charId>.<key> / battle.ON_SKILL_START.<skillId>
    if (units[charId]) continue;
    // 按 bank 名的**前缀精确匹配**（不用正则，避开多层转义）：battle.ON_ABILITY_ON.<charId>.attack
    // sounds 是**对象数组**（{ asset: 'Audio/Sound_Beta_2/...', weight, ... }），取第一项的 asset。
    // bank 名有两种：裸的 battle.ON_ABILITY_ON.<charId>.attack，和带编号后缀的
    // battle.ON_ABILITY_START.<charId>.attack.0 / .1 / .2（多段普攻）。两种都要认，
    // 编号按字典序取第一个（.0 优先）。start 事件（ON_ABILITY_START）与 on（ON_ABILITY_ON）都是「出手」音。
    const pickByName = (name) => {
      const exact = banks.find((b) => String(b.name) === name && Array.isArray(b.sounds) && b.sounds.length);
      if (exact) { const f = exact.sounds[0]; return f && typeof f === 'object' ? f.asset : f; }
      const prefixed = banks
        .filter((b) => String(b.name).startsWith(name + '.') && Array.isArray(b.sounds) && b.sounds.length)
        .sort((a, b) => (String(a.name) < String(b.name) ? -1 : 1));
      if (!prefixed.length) return null;
      const f = prefixed[0].sounds[0];
      return f && typeof f === 'object' ? f.asset : f;
    };
    // 'Audio/Sound_Beta_2/Player/p_atk/p_atk_revxbow_n' → public/assets/audio/sfx/player/p_atk/p_atk_revxbow_n.mp3
    const soundUrl = (rel) => {
      if (!rel) return null;
      const parts = String(rel).split('/').map((s) => s.toLowerCase());
      const i = parts.indexOf('sound_beta_2');
      const tail = (i >= 0 ? parts.slice(i + 1) : parts).join('/');
      for (const ext of ['.mp3', '.wav', '']) {
        const f = tail + ext;
        if (existsSync(join(ROOT, 'public/assets/audio/sfx', f))) return `/assets/audio/sfx/${f}`;
      }
      return null;
    };
    const attack = soundUrl(pickByName('battle.ON_ABILITY_ON.' + charId + '.attack'))
      || soundUrl(pickByName('battle.ON_ABILITY_START.' + charId + '.attack'));
    const hit = soundUrl(pickByName('battle.ON_ABILITY_HIT.' + charId + '.attack'));
    const skills = {};
    for (const [sid, rec] of Object.entries(manifest.skillsById || {})) {
      const sk = String(sid);
      if (!sk.startsWith('skchr_') && !sk.startsWith('skcom_')) continue;
      const url = soundUrl(pickByName('battle.ON_SKILL_START.' + sk));
      if (url) skills[String(rec && typeof rec === 'object' ? (rec.index ?? 0) : 0)] = url;
    }
    if (!attack && !hit && !Object.keys(skills).length) continue;
    units[charId] = { ...(attack ? { attack } : {}), ...(hit ? { hit } : {}), ...(Object.keys(skills).length ? { skills } : {}) };
    addedSfx++;
  }
  manifest.audio.voice = voice;
  manifest.audio.voiceJp = voiceJp;
  manifest.audio.voiceLangs = voiceLangs;
  manifest.audio.sfx = { ...manifest.audio.sfx, units };
  if (addedVoice || addedSfx || prunedVoice) console.log(`  语音 +补 ${addedVoice} 人${prunedVoice ? `（撤掉半套语音 ${prunedVoice} 条）` : ''}，技能音效 +补 ${addedSfx} 人`);
}

const { version: _v, hash: _h, generator: _g, stats: _s, ...body } = manifest;
manifest.hash = contentHash(body);
// 语音 / 音效的计数与它们各自的表一起更新：这个工具会把新干员的 audio.voice / audio.voiceJp / audio.sfx.units
// 补进清单（上面那一段），但 stats 里那三个计数只有 fetch-assets 会写 —— 不在这里跟着改，
// 清单就会出现「表里有 223 人、stats.voiceChars 还是 195」的自相矛盾（test/docs-consistency.test.js
// 「干员战斗语音」与 test/feedback7-voices.test.js 都按 stats 对表，一改就红）。
manifest.stats = {
  ...manifest.stats,
  bands: Object.keys(bands).length,
  items: Object.keys(items).length,
  bonds: Object.keys(bondMap).length,
  chars: Object.keys(manifest.chars || {}).length,
  ui: Object.keys(manifest.ui || {}).length,
  skills: Object.keys(manifest.skills || {}).length,
  sfxUnits: Object.keys(manifest.audio?.sfx?.units || {}).length,
  voiceChars: Object.keys(manifest.audio?.voice || {}).length,
  voiceLangs: Object.fromEntries(Object.entries(manifest.audio?.voiceLangs || {}).map(([l, t]) => [l, Object.keys(t || {}).length])),
  voiceJpChars: Object.keys(manifest.audio?.voiceJp || {}).length,
};
writeJson(MANIFEST, manifest);
console.log(`  写入完成: ${[...wanted, ...wantedItems, ...wantedBonds].map(([id, url]) => `${id}=${url}`).join(', ')}  hash=${manifest.hash}  stats.bands=${manifest.stats.bands} stats.items=${manifest.stats.items} stats.bonds=${manifest.stats.bonds}`);
