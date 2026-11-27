// test/media-site-audio.test.js — 语音包走「站点素材 + 内容哈希」的契约（2026-11-06）。
//
// 线上 nginx 曾把**全部** `/media/*` 302 到 modelscope CDN，而服务器本机 `public/assets/audio` 下就有那 11 610 个
// 文件、374 MB。实测本机直出 2–7 ms，经 CDN 302 后 0.25–0.84 s —— 今天 50.7% 的请求（112 204 次）都花在这条绕路上。
// 改成「本机直出」本身不需要代码，但**只在本机直出**还不够：不带内容哈希的 URL 只能 `no-cache`，浏览器每次都要
// 回来问一遍；玩家的语音包仍然是「每次重新验证 1 万多条」。
//
// 所以这条链路必须整条通，而它任何一环断了都**不会报错**——音频照样能放，只是白跑一趟网络：
//
//   data/assets.json 的 `/assets/~<hash>/audio/voice/…`
//     ├─► `rewriteManifest` 给 audio 条目盖哈希段（VIEW_MANIFESTS 覆盖，`relOf` 认 /assets/ 整棵树）
//     ├─► `public/js/media.js mediaUrl()` 翻成 `/media/~<hash>/voice/…`
//     ├─► `server/http/media.js serveMedia()` 拿 `hashedFileOpts` 判 immutable（且只在这串字节确实是它时）
//     └─► `public/js/resources/common.js mediaCandidates()` 把 `/media/~h/x` 还原成清单那条 URL
//         （导入缓存真正的键；拼错位置 SW 就永远回 412）
//
// 本文件逐条钉住：清单里的 audio 带不带哈希、带哈希是不是 immutable、不带是不是 no-cache、哈希**对不上**时
// 会不会错给 immutable（换素材后浏览器永远拿到旧字节的那一类事故）、Range（音频 seek）、`..` 穿越。
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { startServer } from '../server/index.js';
import { rewriteManifest } from '../server/http/assetViews.js';
import { mediaUrl } from '../public/js/media.js';
import { mediaCandidates } from '../public/js/resources/common.js';

const IMMUTABLE = 'public, max-age=31536000, immutable';
const NO_CACHE = 'no-cache';
const sha16 = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);

function tree(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-media-site-'));
  for (const [rel, content] of Object.entries(files)) {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  return dir;
}

function get(port, p, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, headers, method, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

// 一个真实的语音文件形状：voice/jp/<charId>/cn_<n>.mp3（AA2 `voice/`、docs/ASSETS.md「干员战斗语音」）
const VOICE = randomBytes(18_199);
const SFX = randomBytes(6000);
const BGM = randomBytes(90_000);
const SECRET = 'TOP-SECRET-CONTENT';

describe('语音包搬进站点素材：/media 的哈希 → immutable 链路', () => {
  let dir;
  let srv;
  const voiceRel = 'assets/audio/voice/jp/char_108_silent/cn_021.mp3';
  const voiceHash = sha16(VOICE);

  before(async () => {
    dir = tree({
      'secret.txt': SECRET,
      'public/index.html': '<p>hi</p>',
      [`public/${voiceRel}`]: VOICE,
      'public/assets/audio/sfx/general/g_ui/g_ui_pick.mp3': SFX,
      'public/assets/audio/bgm/m_sys_loop.mp3': BGM,
      'data/assets.json': JSON.stringify({
        version: 1,
        // audio 在清单里的形状就是这几种：voiceJp/<charId>/<slot>、sfx.<组>.<名>、bgm.<键>.{loop,intro}
        audio: {
          voiceJp: { char_108_silent: { skill1: `/assets/audio/voice/jp/char_108_silent/cn_021.mp3` } },
          voiceLangs: { jp: { char_108_silent: { skill1: `/assets/audio/voice/jp/char_108_silent/cn_021.mp3` } } },
          sfx: { ui: { pick: '/assets/audio/sfx/general/g_ui/g_ui_pick.mp3' } },
          bgm: { lobby: { loop: '/assets/audio/bgm/m_sys_loop.mp3' } },
        },
      }),
      'data/config.json': '{}',
      'shared/x.js': 'export const y = 2;',
    });
    // 空的工坊目录：否则仓库自己的包会改变 /data/assets.json（合并体分支），这条测试就不再只测「磁盘上的清单」了
    const workshopDir = path.join(dir, 'workshop');
    fs.mkdirSync(workshopDir, { recursive: true });
    srv = await startServer({
      port: 0, host: '127.0.0.1', quiet: true,
      publicDir: path.join(dir, 'public'), dataDir: path.join(dir, 'data'), sharedDir: path.join(dir, 'shared'),
      workshopDir, assetIndex: { delayMs: 0 },
    });
    await srv.assetIndex.whenReady();
    await srv.views.rebuildAll();
  });
  after(async () => {
    await srv?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const manifest = async () => JSON.parse((await get(srv.port, '/data/assets.json')).body);

  test('素材清单里的音频 URL 带内容哈希段（rewriteManifest 覆盖 audio，不只覆盖美术）', async () => {
    const doc = await manifest();
    // 三个树都在 data/assets.json 的 audio 下，而 /data/assets.json 是客户端真正读的那一份
    assert.equal(doc.audio.voiceJp.char_108_silent.skill1, `/assets/~${voiceHash}/audio/voice/jp/char_108_silent/cn_021.mp3`);
    assert.equal(doc.audio.voiceLangs.jp.char_108_silent.skill1, `/assets/~${voiceHash}/audio/voice/jp/char_108_silent/cn_021.mp3`);
    assert.equal(doc.audio.sfx.ui.pick, `/assets/~${sha16(SFX)}/audio/sfx/general/g_ui/g_ui_pick.mp3`);
    assert.equal(doc.audio.bgm.lobby.loop, `/assets/~${sha16(BGM)}/audio/bgm/m_sys_loop.mp3`);
    // 一条都不许落下：裸 URL 就是「这条语音每次都回源验证」
    let total = 0;
    const plain = [];
    (function walk(v) {
      if (typeof v === 'string') {
        if (!v.includes('/audio/')) return;
        total++;
        if (!/^\/assets\/~[0-9a-f]{16}\//.test(v)) plain.push(v);
        return;
      }
      if (Array.isArray(v)) return v.forEach(walk);
      if (v && typeof v === 'object') Object.values(v).forEach(walk);
    })(doc.audio);
    assert.ok(total > 0, 'manifest carries audio entries');
    assert.deepEqual(plain, [], `every audio URL carries a hash segment (${total} checked)`);
  });

  test('清单 URL → mediaUrl() → /media/~<hash>/…：客户端真的把它换成了带哈希的无扩展名路径', async () => {
    const doc = await manifest();
    const raw = doc.audio.voiceJp.char_108_silent.skill1;
    const url = mediaUrl(raw, `http://127.0.0.1:${srv.port}`);
    assert.equal(url, `/media/~${voiceHash}/voice/jp/char_108_silent/cn_021`);
    assert.doesNotMatch(url, /\.mp3$/, '扩展名仍然去掉（躲开下载管理器嗅探）');
    assert.match(url, /^\/media\/~[0-9a-f]{16}\//, '哈希段保留 —— 丢了它就只剩 no-cache');
  });

  test('带哈希的 /media：immutable + 内容哈希 ETag（浏览器一年不再问）', async () => {
    const doc = await manifest();
    const url = mediaUrl(doc.audio.voiceJp.char_108_silent.skill1, `http://127.0.0.1:${srv.port}`);
    const r = await get(srv.port, url);
    assert.equal(r.status, 200);
    assert.equal(r.headers['cache-control'], IMMUTABLE, url);
    assert.equal(r.headers.etag, `"${voiceHash}"`, 'ETag 是文件内容哈希（不是 size-mtime）');
    assert.equal(r.headers['content-type'], 'audio/mpeg');
    assert.deepEqual(r.body, VOICE);
    assert.equal(r.headers['content-length'], String(VOICE.length));
  });

  test('不带哈希的 /media：no-cache（不锚定一份会变的字节，升级能立刻生效）', async () => {
    const r = await get(srv.port, '/media/voice/jp/char_108_silent/cn_021');
    assert.equal(r.status, 200);
    assert.equal(r.headers['cache-control'], NO_CACHE);
    assert.deepEqual(r.body, VOICE);
    // 内容 ETag 照给：一次便宜的 304，而不是白传 18 KB
    assert.equal(r.headers.etag, `"${voiceHash}"`);
  });

  test('哈希与真实内容不符：退化成 no-cache，绝不给 immutable（换素材后浏览器不许永远吃旧字节）', async () => {
    const stale = `/media/~0000000000000000/voice/jp/char_108_silent/cn_021`;
    const r = await get(srv.port, stale);
    assert.equal(r.status, 200, '旧页面仍然拿得到文件（不 404，那会让语音直接哑掉）');
    assert.deepEqual(r.body, VOICE, '字节是当前磁盘上的那一份');
    assert.equal(r.headers['cache-control'], NO_CACHE, `${stale} must not be immutable`);
    assert.equal(r.headers.etag, `"${voiceHash}"`, 'ETag 仍是真内容的哈希');

    // 上位十六进制 / 长度不对的段根本不算哈希段：既不是 immutable，也不该被当成路径的一部分而 404
    const upper = await get(srv.port, `/${'media'}/~${voiceHash.toUpperCase()}/voice/jp/char_108_silent/cn_021`);
    assert.equal(upper.status, 404, '大写不是合法的哈希段（判据与 shared/assetPaths.js 同一条）');
  });

  test('Range：音频 seek 要 206，带哈希时也照旧，且沿用 immutable', async () => {
    const hashed = `/media/~${voiceHash}/voice/jp/char_108_silent/cn_021`;
    const head = await get(srv.port, hashed, { range: 'bytes=0-1023' });
    assert.equal(head.status, 206);
    assert.equal(head.headers['content-range'], `bytes 0-1023/${VOICE.length}`);
    assert.equal(head.headers['content-length'], '1024');
    assert.equal(head.headers['accept-ranges'], 'bytes');
    assert.equal(head.headers['cache-control'], IMMUTABLE, '206 也带长缓存 —— seek 不该把缓存打回原形');
    assert.deepEqual(head.body, VOICE.subarray(0, 1024));

    const tail = await get(srv.port, hashed, { range: `bytes=${VOICE.length - 100}-` });
    assert.equal(tail.status, 206);
    assert.deepEqual(tail.body, VOICE.subarray(VOICE.length - 100));

    const beyond = await get(srv.port, hashed, { range: `bytes=${VOICE.length + 10}-` });
    assert.equal(beyond.status, 416, '越界区间 416（Web Audio 据此判断文件真实长度）');
    assert.equal(beyond.headers['content-range'], `bytes */${VOICE.length}`);
  });

  test('`..` 穿越仍被拒（带哈希和不带哈希两条路都关着）', async () => {
    const h = voiceHash;
    for (const p of [
      '/media/../../secret.txt',
      '/media/%2e%2e/%2e%2e/secret.txt',
      `/media/~${h}/../../../secret.txt`,
      `/media/~${h}/..%2f..%2f..%2fsecret.txt`,
      '/media/voice/../../secret.txt',
      '/media/.hidden',
      '/media/voice/jp/char_108_silent/cn_021/',       // 尾斜杠
      '/media/',                                        // 空路径
    ]) {
      const r = await get(srv.port, p);
      assert.ok([400, 403, 404].includes(r.status), `${p} → ${r.status}`);
      assert.ok(!r.body.toString().includes('SECRET'), `${p} leaked the secret file`);
      assert.notEqual(r.headers['cache-control'], IMMUTABLE, `${p} must never be immutable`);
    }
  });

  test('HEAD 与 GET 同一套头（探针 / 预载只看头）', async () => {
    const hashed = `/media/~${voiceHash}/voice/jp/char_108_silent/cn_021`;
    const r = await get(srv.port, hashed, {}, 'HEAD');
    assert.equal(r.status, 200);
    assert.equal(r.headers['cache-control'], IMMUTABLE);
    assert.equal(r.headers.etag, `"${voiceHash}"`);
    assert.equal(r.headers['content-length'], String(VOICE.length));
    assert.equal(r.body.length, 0);
  });

  test('文件被换掉：旧哈希 URL 立刻退成 no-cache，索引重建后新哈希才是 immutable', async () => {
    const next = randomBytes(18_500);
    const nextHash = sha16(next);
    fs.writeFileSync(path.join(dir, `public/${voiceRel}`), next);
    const old = await get(srv.port, `/media/~${voiceHash}/voice/jp/char_108_silent/cn_021`);
    assert.deepEqual(old.body, next, '当前磁盘上的字节');
    assert.equal(old.headers['cache-control'], NO_CACHE, '索引不再为这些字节作保');
    // 重建索引（生产上由 noteMiss 触发）之后，视图与 immutable 跟着新字节走
    await srv.assetIndex.refresh();
    await srv.views.rebuildAll();
    const doc = await manifest();
    assert.equal(doc.audio.voiceJp.char_108_silent.skill1, `/assets/~${nextHash}/audio/voice/jp/char_108_silent/cn_021.mp3`);
    const fresh = await get(srv.port, `/media/~${nextHash}/voice/jp/char_108_silent/cn_021`);
    assert.equal(fresh.headers['cache-control'], IMMUTABLE);
    assert.deepEqual(fresh.body, next);
  });
});

describe('媒体路由与导入缓存的键必须逐字对上（SW 的 412 边界）', () => {
  const H = '706ca102f0f1c3f7';

  test('mediaCandidates: /media/~<hash>/x 还原成清单里那条 URL（哈希段在 /assets/ 后面，不在 /assets/audio/ 后面）', () => {
    // 这是导入缓存真正的键：bundle.js 存的是「清单 URL 的绝对形式」。
    // 拼成 /assets/audio/~h/… 的话每个候选都查不中索引，SW 只能回 412 ——
    // 「明明本地有字节，却报『资源需先从客户端导入』」。
    const [first] = mediaCandidates(`/media/~${H}/voice/jp/char_108_silent/cn_021`);
    assert.equal(first, `/assets/~${H}/audio/voice/jp/char_108_silent/cn_021.mp3`);
    assert.doesNotMatch(first, /\/assets\/audio\/~/, '哈希段不许跑到 /audio/ 后面');
  });

  test('mediaCandidates 与 mediaUrl 互为逆运算（清单 URL 一来一回还是它自己）', () => {
    for (const rel of ['voice/jp/char_108_silent/cn_021.mp3', 'sfx/general/g_ui/g_ui_pick.mp3', 'bgm/m_sys_loop.mp3']) {
      const manifestUrl = `/assets/~${H}/audio/${rel}`;
      const media = mediaUrl(manifestUrl, 'http://127.0.0.1:3000');
      const [candidate] = mediaCandidates(media);
      assert.equal(candidate, manifestUrl, `${media} → ${candidate}`);
    }
  });

  test('不带哈希时 mediaCandidates 照旧按扩展名次序给候选（老行为一个字没改）', () => {
    const list = mediaCandidates('/media/bgm/m_sys_loop');
    assert.equal(list[0], '/assets/audio/bgm/m_sys_loop.mp3');
    assert.ok(list.length > 1, '其它扩展名仍在候选表里');
    assert.ok(list.every((p) => !p.includes('/~')), '没有哈希段就不该凭空造一个');
  });

  test('mediaCandidates 拒绝它服务端拒绝的那些路径（点段、空段、尾斜杠）', () => {
    for (const p of ['/media/', '/media/bgm/', '/media/.hidden', '/media/bgm/..', '/media/bgm/.x', '/media/bgm/x.', '/assets/audio/a.mp3']) {
      assert.deepEqual(mediaCandidates(p), [], p);
    }
  });
});

describe('rewriteManifest 对 audio 的处理（纯函数，不经过服务器）', () => {
  const H = { '/assets/audio/voice/jp/c/cn_021.mp3': 'aaaaaaaaaaaaaaaa', '/assets/audio/sfx/s.mp3': 'bbbbbbbbbbbbbbbb',
    '/assets/audio/bgm/b.mp3': 'cccccccccccccccc' };
  const index = { hashOf: (rel) => H[`/${rel}`] || null, modelHash: () => null };

  test('三棵树都盖哈希：voiceJp / voiceLangs / voice 下的字符串、数组里的每一条', () => {
    const doc = {
      audio: {
        voice: { c: { select: ['/assets/audio/voice/jp/c/cn_021.mp3'] } },
        voiceJp: { c: { select: ['/assets/audio/voice/jp/c/cn_021.mp3'] } },
        voiceLangs: { jp: { c: { select: ['/assets/audio/voice/jp/c/cn_021.mp3'] } } },
        sfx: { battle: { deploy: '/assets/audio/sfx/s.mp3' } },
        bgm: { lobby: { loop: '/assets/audio/bgm/b.mp3' } },
      },
    };
    const out = rewriteManifest(doc, 'assets.json', index).doc;
    const want = '/assets/~aaaaaaaaaaaaaaaa/audio/voice/jp/c/cn_021.mp3';
    assert.deepEqual(out.audio.voice.c.select, [want]);
    assert.deepEqual(out.audio.voiceJp.c.select, [want]);
    assert.deepEqual(out.audio.voiceLangs.jp.c.select, [want]);
    assert.equal(out.audio.sfx.battle.deploy, '/assets/~bbbbbbbbbbbbbbbb/audio/sfx/s.mp3');
    assert.equal(out.audio.bgm.lobby.loop, '/assets/~cccccccccccccccc/audio/bgm/b.mp3');
  });

  test('索引里没有的文件、以及非 /assets/ 的条目：原样留着（不是我们的东西就别动）', () => {
    const doc = { audio: {
      voiceJp: { c: { a: '/assets/audio/voice/jp/c/missing.mp3', b: '/workshop-assets/p/x.mp3', c: 'https://cdn.example/a.mp3' } },
    } };
    const out = rewriteManifest(doc, 'assets.json', index).doc;
    assert.equal(out.audio.voiceJp.c.a, '/assets/audio/voice/jp/c/missing.mp3');
    assert.equal(out.audio.voiceJp.c.b, '/workshop-assets/p/x.mp3');
    assert.equal(out.audio.voiceJp.c.c, 'https://cdn.example/a.mp3');
  });
});
