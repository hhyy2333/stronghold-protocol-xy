// test/ui/chessArtCoverage.test.js —— 每一个**上得了场**的棋子，立绘与头像都必须解析出一张**盘上真有的图**。
//
// 业主 2026-11-24「阿米娅的素材不见了」。actual case：act3 的阿米娅（char_1037_amiya3，咒愈师）在官方资源里
// **只发了一套图** —— char/portrait/char_1037_amiya3_2.png、char/avatar/char_1037_amiya3_2.png，
// 没有 _1 / 无后缀那两张。而 tools/build-data.mjs 给**非精锐**棋子写的 id 是 char_1037_amiya3 与
// char_1037_amiya3_1（它对每个干员一视同仁），解析链只认清单里的 URL：
//   chars['char_1037_amiya3'] = { avatarE2, portraitE2 }   ← 普通档两个字段是空的
// ⇒ chess_char_5_86_a（visible: true，商店里真的会出现的那一行）解析出 null，卡面画成首字占位。
//
// 这条测试把「解析结果必须是盘上真有的文件」钉死：它比「数据里有没有这一条」更贴近玩家看到的东西 ——
// 一条指向 404 的清单与没有清单，在屏幕上完全一样。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { portraitEntry } from '../../public/js/ui/portraitChain.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const load = (f) => JSON.parse(readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const manifest = load('assets.json');
const chess = load('chess.json');
const PUBLIC = path.join(ROOT, 'public');
const onDisk = (url) => !!url && url.startsWith('/') && existsSync(path.join(PUBLIC, url.slice(1)));

const rows = Object.values(chess).filter((c) => c && c.assets && c.charId && !c.isDiy);

test('每个棋子的立绘都能解析到一张盘上真有的图', () => {
  const broken = [];
  for (const c of rows) {
    const url = portraitEntry(manifest, c, { kind: 'portrait' });
    if (!onDisk(url)) broken.push({ chessId: c.chessId, charId: c.charId, url });
  }
  assert.deepEqual(broken, [], '立绘解析出 null / 指向不存在的文件');
});

test('每个棋子的头像都能解析到一张盘上真有的图', () => {
  const broken = [];
  for (const c of rows) {
    const url = portraitEntry(manifest, c, { kind: 'avatar' });
    if (!onDisk(url)) broken.push({ chessId: c.chessId, charId: c.charId, url });
  }
  assert.deepEqual(broken, [], '头像解析出 null / 指向不存在的文件');
});

test('阿米娅（咒愈师）两种形态都画得出来 —— 那一行曾经是首字占位', () => {
  const a = chess.chess_char_5_86_a;
  const b = chess.chess_char_5_86_b;
  assert.ok(a && b, 'act3 阿米娅的两行在 data/chess.json 里');
  assert.equal(a.visible, true, 'chess_char_5_86_a 在商店里真的会出现');
  for (const [row, kind] of [[a, 'portrait'], [a, 'avatar'], [b, 'portrait'], [b, 'avatar']]) {
    const url = portraitEntry(manifest, row, { kind });
    assert.ok(onDisk(url), `${row.chessId} ${kind}: ${url}`);
  }
});

test('只有 E2 一张图的干员：普通档指向同一张，而不是留空', () => {
  // 官方资源里这类干员本来就会出现（act3 阿米娅）。写法上只要求「普通档有 URL 且盘上真有」——
  // 具体是不是与 E2 同一个文件不重要，重要的是**不为空**。
  const onlyElite = [];
  for (const [id, e] of Object.entries(manifest.chars || {})) {
    if (!e || typeof e !== 'object') continue;
    const hasElite = !!(e.portraitE2 || e.avatarE2);
    const hasPlain = !!(e.portrait || e.avatar);
    if (hasElite && !hasPlain) onlyElite.push(id);
  }
  assert.deepEqual(onlyElite, [], '这些干员只有 E2 图、普通档是空的（tools/asset-aliases.mjs fillEliteOnlyArt 负责补）');
});
