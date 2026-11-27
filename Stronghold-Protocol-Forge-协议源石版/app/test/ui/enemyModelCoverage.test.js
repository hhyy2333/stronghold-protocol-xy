// test/ui/enemyModelCoverage.test.js —— 每个会刷出来的敌人，客户端都必须能解析出一个模型（或至少一份图标）。
//
// 业主 2026-11-28「敌人模型有的没了」。实际病例：93 个只有本机客户端才有模型的敌人，元数据在
// tools/assets/local-enemy-spines.json 里（167 个），data/local-assets.json 的 spine/enemy/<id> group 也在，
// 磁盘上 public/assets/local/spine/enemy/<id>/ 三个文件也齐 —— 唯独 data/assets.json 的 enemies[id].spineLocal
// 没写。客户端 public/js/assets.js spineEntry() 对这批敌人三段都落空（spine / spineAliasOf / spineLocal），
// 返回 null ⇒ 敌人照常刷出来、画面上什么都没有。**不报错、不写日志**，所以只能靠断言钉住。
//
// 为什么会长成这样：spineLocal 只在**整份** fetch-assets 重建时由 tools/assets/plan.mjs enemies[] 写出，
// 而这台机器从不做那次重建（它会把没有解包素材的 600 多个条目判丢失），于是每次出包都是
// 「元数据有、清单没有」。tools/asset-aliases.mjs 的 fillEnemySpineLocal 补的就是这一格。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = (p) => JSON.parse(readFileSync(path.join(ROOT, p), 'utf8'));
const manifest = readJson('data/assets.json');
const PUB = path.join(ROOT, 'public');
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const validSpine = (s) => isObj(s) && typeof s.skel === 'string' && typeof s.atlas === 'string' && isObj(s.anims);
const onDisk = (url) => typeof url === 'string' && url.startsWith('/') && existsSync(path.join(PUB, url.slice(1)));

const enemies = manifest.enemies || {};

/** 客户端 assets.js spineEntry() 的敌人分支，逐条照抄（含别名回落）。 */
function resolveEnemySpine(id, localGroups) {
  const en = enemies[id];
  if (!en) return null;
  let web = null;
  if (validSpine(en.spine)) web = en.spine;
  else {
    const al = en.spineAliasOf ? enemies[en.spineAliasOf] : null;
    web = al && validSpine(al.spine) ? al.spine : null;
  }
  if (isObj(en.spineLocal)) {
    const g = localGroups[en.spineLocal.group];
    const url = (n) => (g && g[n] && typeof g[n].path === 'string' ? g[n].path : null);
    const skel = url(en.spineLocal.skel), atlas = url(en.spineLocal.atlas);
    if (skel && atlas) return { kind: 'local', skel, atlas };
  }
  return web ? { kind: 'web', skel: web.skel, atlas: web.atlas } : null;
}
const localGroups = (() => { try { return readJson('data/local-assets.json').groups || {}; } catch { return {}; } })();

test('每个敌人要么解析出模型，要么有图标 —— 不许两头都空', () => {
  const broken = [];
  for (const id of Object.keys(enemies)) {
    const sp = resolveEnemySpine(id, localGroups);
    const icon = enemies[id].icon;
    if (!sp && !onDisk(icon)) broken.push({ id, spine: null, icon: icon || null });
  }
  assert.deepEqual(broken, [], '这些敌人在画面上会是空白：既没有可解析的模型，也没有图标');
});

test('只有本机客户端才有的敌人模型：spineLocal 必须真的写进清单', () => {
  // 元数据里有、清单里没有，就是「敌人模型有的没了」那种症状
  let meta;
  try { meta = readJson('tools/assets/local-enemy-spines.json').models || {}; } catch { meta = {}; }
  const missing = [];
  for (const id of Object.keys(meta)) {
    if (!enemies[id]) continue;                       // 本季没有这个敌人
    if (!localGroups[`spine/enemy/${id}`]) continue;  // 本机没有解包出来的模型
    if (!isObj(enemies[id].spineLocal)) missing.push(id);
  }
  assert.deepEqual(missing, [], 'tools/assets/local-enemy-spines.json 里有、data/assets.json 里没有（tools/asset-aliases.mjs fillEnemySpineLocal 负责补）');
});

test('写进清单的 spineLocal 指向真的存在的文件', () => {
  const bad = [];
  for (const [id, en] of Object.entries(enemies)) {
    const sl = en.spineLocal;
    if (!isObj(sl)) continue;
    const g = localGroups[sl.group];
    if (!g) { bad.push(`${id}: group ${sl.group} 不在 data/local-assets.json`); continue; }
    for (const n of [sl.skel, sl.atlas, ...(sl.textures || [])]) {
      const p = g[n] && g[n].path;
      if (!p) { bad.push(`${id}: ${sl.group}/${n} 未登记`); continue; }
      if (!onDisk(p)) bad.push(`${id}: ${p} 文件不存在`);
    }
  }
  assert.deepEqual(bad, []);
});
