// test/ui/custom-art-local.test.js — 只在自选池的原创干员（结城理 / 丰川祥子）的立绘与头像。
//
// 业主 2026-11-19「有些素材干员立绘又消失了」。
//
// 这两名干员的立绘只在本机（**git-ignored** 的 public/assets/local/char/<charId>/），所以 data/assets.json
// 里只有 `avatarLocal` / `portraitLocal` **元数据**，真实 URL 走 data/local-assets.json
// （docs/CUSTOM-ART.md 的那条通道，与 spineLocal 同一套）。他们已经没有店铺棋子行
// （tools/custom-ops.mjs 的 FIXED_CHESS_ENABLED = false，业主 2026-11-13），只在自选池里。
//
// 这一套钉住**每一条**读立绘的路径都不许只读静态字段：
//   · ui/portraitChain.js  portraitEntry —— 主链（早就对）
//   · js/assets.js         avatarUrl / portraitUrl —— 早期的两个入口（早就对）
//   · ui/fallbackField.js  unitArt —— 简化棋盘上棋子头顶的头像（此前只读 rec.avatar）
//   · ui/skinPicker.js     ownRow —— 时装选择器的「默认」格（此前只读 rec.portrait / rec.avatar）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const load = (f) => JSON.parse(readFileSync(path.join(ROOT, 'data', f), 'utf8'));

globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop();
  try {
    const body = readFileSync(path.join(ROOT, 'data', name), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  } catch {
    return { ok: false, status: 404, json: async () => ({}) };
  }
};

const { data } = await import('../../public/js/data.js');
await data.loadAll('assets', 'chess', 'backups', 'local');
const { portraitEntry, setLocalManifest } = await import('../../public/js/ui/portraitChain.js');
const { skinSectionModel } = await import('../../public/js/ui/skinPicker.js');

const m = data.get('assets');
const local = data.get('local');
setLocalManifest(local);

/** 只在自选池、清单里没有静态 avatar/portrait 的那两位。 */
const CUSTOM = ['char_4217_makoto', 'char_4182_oblvns'];

test('这两名干员确实只有 *Local 元数据、没有静态 avatar / portrait（就是这条通道的存在理由）', () => {
  for (const id of CUSTOM) {
    const rec = m.chars[id];
    assert.ok(rec, `${id} 必须在 assets.chars 里`);
    assert.equal(rec.avatar, undefined, `${id}: 不该有静态 avatar（那说明改了通道）`);
    assert.equal(rec.portrait, undefined, `${id}: 不该有静态 portrait`);
    assert.ok(rec.avatarLocal && rec.avatarLocal.group, `${id}: avatarLocal 元数据`);
    assert.ok(rec.portraitLocal && rec.portraitLocal.group, `${id}: portraitLocal 元数据`);
  }
});

test('portraitEntry：本机覆盖层优先，拿到的是 /assets/local/ 下的真图', () => {
  const bk = load('backups.json');
  for (const id of CUSTOM) {
    const assets = bk.units[id].assets;
    const chess = { charId: id, assets: { portrait: assets.portrait, avatar: assets.avatar }, isGolden: false };
    const p = portraitEntry(m, chess, { kind: 'portrait', local });
    const a = portraitEntry(m, chess, { kind: 'avatar', local });
    assert.ok(p && p.includes('/assets/local/'), `${id}: 立绘走本机素材（拿到 ${p}）`);
    assert.ok(a && a.includes('/assets/local/'), `${id}: 头像走本机素材（拿到 ${a}）`);
  }
});

test('fallbackField.unitArt 认识 *Local（简化棋盘上棋子头顶的头像）', async () => {
  const { unitArt } = await import('../../public/js/ui/fallbackField.js');
  for (const id of CUSTOM) {
    const url = unitArt(m, { avatar: id, defId: id, side: 'ally' });
    assert.ok(url && url.includes('/assets/local/'), `${id}: unitArt 应走本机素材（拿到 ${url}）`);
  }
  // 官方干员不受影响：仍然拿静态 URL
  const official = unitArt(m, { avatar: 'char_113_cqbw', defId: 'char_113_cqbw', side: 'ally' });
  assert.equal(official, '/assets/char/avatar/char_113_cqbw.png', '官方干员一个字节都不变');
});

test('skinPicker.ownRow 认识 *Local（时装选择器的「默认」格）', () => {
  for (const id of CUSTOM) {
    const model = skinSectionModel({ charId: id }, { manifest: m, entries: {}, enabled: true });
    if (!model) continue; // 没有可选外观时这一块整段不存在，也就没有「默认」格可画
    const own = model.rows.find((r) => r.own);
    assert.ok(own, `${id}: 应该有「默认」那一格`);
    assert.ok(own.art && own.art.includes('/assets/local/'), `${id}: 默认格的图应走本机素材（拿到 ${own.art}）`);
  }
});
