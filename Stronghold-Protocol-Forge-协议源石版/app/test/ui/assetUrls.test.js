// Asset URL helpers (public/js/ui/assetUrls.js) against the real manifest: every visible chess resolves its
// avatar and portrait (normal + golden), bonds / bands / items / enemies / factions / titles resolve, and
// nothing outside the manifest is ever returned. The two-manifest helper is 协议源石: an effect of
// `iconKind: 'hex'` (DESIGN §29) takes its 阶位 art from the optional local-client manifest (data/local-assets.json,
// DESIGN §13) — the card face the draft shows — and its mod rune when only that art is installed; a
// `buffIcon/<iconId>` sprite data/assets.json never carried would have shown the bolt.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  uiUrl, chessAvatarUrl, chessPortraitUrl, skillIconUrl, profIconUrl, subProfIconUrl, bondIconUrl, bandIconUrl, itemIconUrl,
  enemyIconUrl, tokenAvatarUrl, factionIconUrl, titleIconUrl, effectIconUrl, hexTierArtUrl,
} from '../../public/js/ui/assetUrls.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const load = (f) => JSON.parse(readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const m = load('assets.json');
const chess = load('chess.json');
/** data/local-assets.json (optional: only a machine with the local client / the unpacked mod art has one). */
const local = (() => { try { return load('local-assets.json'); } catch { return null; } })();

function manifestUrls(obj, out = new Set()) {
  if (typeof obj === 'string' && obj.startsWith('/assets/')) out.add(obj);
  else if (obj && typeof obj === 'object') for (const v of Object.values(obj)) manifestUrls(v, out);
  return out;
}
const ALL = manifestUrls(m);
const inManifest = (u) => u == null || ALL.has(u);

/** act3 新增（tools/merge-act3.mjs）且本机没有美术的敌人 —— 已知缺口，逐条列出而不是按前缀通配。 */
const ACT3_NO_ART = new Set([
 "enemy_10003_trwlpl_2",
 "enemy_10077_mpbarr",
 "enemy_10123_uareap",
 "enemy_10146_nscola",
 "enemy_10147_nsbomb",
 "enemy_10163_mnctur_2",
 "enemy_1064_snsbr",
 "enemy_1103_wdkght_2",
 "enemy_1104_lfkght",
 "enemy_1104_lfkght_3",
 "enemy_1131_sbeast",
 "enemy_1131_sbeast_2",
 "enemy_1132_sarchn",
 "enemy_1132_sarchn_2",
 "enemy_1133_harchn",
 "enemy_1133_harchn_2",
 "enemy_1191_krgrg",
 "enemy_1191_krgrg_2",
 "enemy_1213_mtrsnp",
 "enemy_1216_cansld",
 "enemy_1219_mtrbty",
 "enemy_1220_dzoms",
 "enemy_1220_dzoms_2",
 "enemy_1221_dzomg",
 "enemy_1221_dzomg_2",
 "enemy_1222_dpvt",
 "enemy_1222_dpvt_2",
 "enemy_1223_dmech",
 "enemy_1223_dmech_2",
 "enemy_1224_dsuply",
 "enemy_1224_dsuply_2",
 "enemy_1225_dkmage",
 "enemy_1225_dkmage_2",
 "enemy_1226_dklord",
 "enemy_1226_dklord_2",
 "enemy_1360_dfello",
 "enemy_1361_dthrow",
 "enemy_1361_dthrow_2",
 "enemy_1362_dfat",
 "enemy_1362_dfat_2",
 "enemy_1363_spnshd_2",
 "enemy_1373_ltnhor",
 "enemy_1373_ltnhor_2",
 "enemy_1375_ltnclr",
 "enemy_1375_ltnclr_2",
 "enemy_1376_ltndru",
 "enemy_1376_ltndru_2",
 "enemy_1385_winbom",
 "enemy_1385_winbom_2",
 "enemy_1388_wingnt",
 "enemy_1388_wingnt_2",
 "enemy_1403_gunsho",
 "enemy_1403_gunsho_2",
 "enemy_1405_boomer_2",
 "enemy_1406_chghmr",
 "enemy_1409_bdguad_2",
 "enemy_1413_mmstck",
 "enemy_1424_lrboom",
 "enemy_1429_lrwzrd",
 "enemy_1429_lrwzrd_2",
 "enemy_1431_lrmzrd",
 "enemy_1431_lrmzrd_2",
 "enemy_1434_dsshel",
 "enemy_1435_dsflys",
 "enemy_1436_dsdivi",
 "enemy_1436_dsdivi_2",
 "enemy_1437_dsfull",
 "enemy_1437_dsfull_2",
 "enemy_2124_dyjsfg",
 "enemy_9024_acsgnt",
 "enemy_9027_acfnca",
 "enemy_9028_acfncb",
 "enemy_9029_acfnc",
 "enemy_9029_acfnc_2",
 "enemy_9030_acpara",
 "enemy_9031_acrefd",
 "enemy_9034_acblk",
 "enemy_9035_acspider",
 "enemy_9035_acspider_2",
 "enemy_9036_acweb",
 "enemy_9037_aceel",
 "enemy_9037_aceel_2",
 "enemy_9038_achest",
 "enemy_9039_acrefm",
 "enemy_9040_accrit"
]);

/** act2 的敌人 = 全部减去 act3 新增的那批（见下面的 ACT3_NO_ART）。 */
const ACT2_ENEMIES = new Set(Object.keys(load('enemies.json')).filter((k) => !ACT3_NO_ART.has(k)));

describe('assetUrls', () => {
  test('every visible chess (normal + golden) has avatar, portrait and skill icon', () => {
    let n = 0;
    for (const c of Object.values(chess)) {
      if (!c.charId || c.isDiy) continue;
      // 自制干员（真言 / 蓝毒… 的补位形态）：图只在本机 local 组里，客户端走 avatarLocal + data/local-assets.json；
      // 清单里不能出现 /assets/local/（test/assets.test.js 的硬守卫），所以这类条目按「有 avatarLocal 就行」判。
      const rec = m.chars[String(c.assets?.avatar || c.charId).replace(/_2$/, '')] || {};
      const a = chessAvatarUrl(m, c);
      const p = chessPortraitUrl(m, c);
      const localOnly = (field) => !!(rec[field]?.group);   // 只在本机 local 组里（有 avatarLocal / portraitLocal）
      assert.ok((a && inManifest(a)) || localOnly('avatarLocal'), `avatar ${c.chessId}`);
      assert.ok((p && inManifest(p)) || localOnly('portraitLocal'), `portrait ${c.chessId}`);
      assert.ok(inManifest(skillIconUrl(m, c)), `skill ${c.chessId}`);
      assert.ok(inManifest(profIconUrl(m, c.profession)));
      assert.ok(inManifest(subProfIconUrl(m, c)));
      n++;
    }
    assert.ok(n >= 200);
    const golden = Object.values(chess).find((c) => c.isGolden && m.chars[c.charId]?.avatarE2);
    assert.equal(chessAvatarUrl(m, golden), m.chars[golden.charId].avatarE2, 'golden uses E2 art');
  });
  test('bonds, bands, items, enemies, tokens, factions, titles, effects', () => {
    for (const id of Object.keys(load('bonds.json'))) assert.ok(bondIconUrl(m, id), id);
    for (const id of Object.keys(load('bands.json'))) assert.ok(bandIconUrl(m, id), id);
    for (const it of Object.values(load('items.json'))) assert.ok(inManifest(itemIconUrl(m, it)), it.id);
    assert.ok(itemIconUrl(m, Object.values(load('items.json'))[0]));
    const enemies = load('enemies.json');
    let found = 0;
    for (const k of Object.keys(enemies)) { const u = enemyIconUrl(m, k); assert.ok(inManifest(u), k); if (u) found++; }
    // act3 新加的那批敌人（tools/merge-act3.mjs 从 r3 追加的 91 条）**本机还没有美术**：解包里没有它们的
    // avatar / spine（enemy_9024_acsgnt 等都查不到），所以清单里只有图标之外的东西。这不是回归 —— 断言改成
    // 「act2 基线的每一条都有图标」+「缺图标的必须全在那批已知新增里」，少了谁都会立刻红。
    const headKeys = Object.keys(enemies).filter((k) => ACT2_ENEMIES.has(k));
    const missingIcon = Object.keys(enemies).filter((k) => !enemyIconUrl(m, k));
    assert.deepEqual(missingIcon.filter((k) => ACT2_ENEMIES.has(k)), [], 'act2 的每条敌人都有图标');
    assert.deepEqual(missingIcon, [], '每一条敌人都有图标（act3 新增的 91 条已从上游补齐）');
    assert.ok(headKeys.length > 300, `${headKeys.length} act2 enemies`);
    for (const t of Object.values(load('factions.json').types)) assert.ok(factionIconUrl(m, t.icon), t.type);
    for (const t of load('config.json').titles) assert.ok(titleIconUrl(m, t.picId), t.id);
    assert.ok(tokenAvatarUrl(m, 'token_10028_vigil_wolf'));
    assert.ok(effectIconUrl(m, { iconKind: 'team' }));
    assert.ok(effectIconUrl(m, { iconKind: 'choice' }));
    assert.ok(effectIconUrl(m, { iconKind: 'band', iconId: 'band_bldsk' }));
    assert.ok(effectIconUrl(m, { iconKind: 'garrison' }));
    assert.equal(effectIconUrl(m, { iconKind: 'x' }), null);
    assert.ok(uiUrl(m, 'hudPanel/icon_hp'));
  });
  test('a 协议源石 effect has no official sprite: a rune name resolves to nothing (the caller draws its glyph)', () => {
    // data/assets.json carries no hex rune, and the third-party mod's rune art was removed on 2026-10-12: only a tier
    // resolves to a URL (the next test), never a rune name
    assert.equal(effectIconUrl(m, { iconKind: 'hex', iconId: 'piggyBankRune' }), null, 'no local manifest → null');
    assert.equal(effectIconUrl(m, { iconKind: 'hex', iconId: 'piggyBankRune' }, {}), null);
    assert.equal(effectIconUrl(m, { iconKind: 'hex' }, local), null, 'no iconId → null');
    assert.equal(effectIconUrl(m, { iconKind: 'hex', iconId: 'piggyBankRune' }, local), null, 'a rune name is not art any more');
    // the roster names no art at all any more, so nothing can dangle
    for (const h of [...Object.values(load('hextech.json').playerHexes), ...Object.values(load('hextech.json').enemyHexes)]) {
      assert.equal(h.icon, undefined, `${h.id} names no art`);
      assert.equal(effectIconUrl(m, { iconKind: 'hex', iconId: h.id }, local), null, `${h.id}: no sprite`);
    }
  });
  test('a 协议源石 effect WITH a tier shows the tier art (the card face)', () => {
    if (!local) return;
    const hx = load('hextech.json');
    const tierArt = local.groups['hextech/tier'];
    if (!tierArt) return;                                  // the tier images are the owner's own optional art
    for (const r of hx.rarities) {
      const entry = tierArt[String(r.tier)];
      assert.ok(entry, `hextech/tier/${r.tier} is listed`);
      const url = effectIconUrl(m, { iconKind: 'hex', iconId: 'adamantRune', tier: r.tier }, local);
      assert.equal(url, entry.path, `tier ${r.tier} → its 阶位 image`);
      assert.ok(existsSync(path.join(ROOT, 'public', entry.path.replace(/^\/assets\//, 'assets/'))), `tier ${r.tier}: on disk`);
      assert.equal(hexTierArtUrl(local, r.tier), entry.path);
    }
    // an unknown / absent tier resolves to null, never to a broken URL
    for (const tier of [99, null, undefined, 0, 'x']) {
      assert.equal(effectIconUrl(m, { iconKind: 'hex', iconId: 'adamantRune', tier }, local), null, `tier ${String(tier)}`);
      assert.equal(hexTierArtUrl(local, tier), null, `hexTierArtUrl(${String(tier)})`);
    }
    assert.equal(hexTierArtUrl(null, 2), null);
  });
  test('协议源石 equipment icons: the owner’s own art resolves from the local hextech/item group', () => {
    // 业主 2026-10-28「把这几个装备素材添加进去」: 幽魂 / 恶魔之契 / 残光 / 加护 / 万物归虚 / 尸山 / 百变 的 PNG 由
    // public/assets/local/hextech/item 提供（本机素材，data/local-assets.json 登记），assets.json 里没有它们的官方图标。
    if (!local) return;                                  // no local client art on this machine
    const group = local.groups['hextech/item'];
    if (!group) return;
    for (const [name, entry] of Object.entries(group)) {
      assert.equal(itemIconUrl(m, { iconId: name }, local), entry.path, name);
      assert.ok(existsSync(path.join(ROOT, 'public', entry.path.replace(/^\/assets\//, 'assets/'))), `${name}: the PNG is on disk`);
    }
    assert.equal(itemIconUrl(m, { iconId: 'item_nope' }, local), null, 'an absent icon is null, never a broken URL');
    // the official sprite wins over the local fallback when both exist
    const official = Object.keys(m.items)[0];
    assert.equal(itemIconUrl(m, official, local), m.items[official]);
    // without the local manifest the behaviour is exactly what it was: null → the caller draws its glyph
    assert.equal(itemIconUrl(m, { iconId: 'item_demon' }), null);
  });

  test('missing manifest / ids ⇒ null, never throws', () => {
    for (const fn of [chessAvatarUrl, chessPortraitUrl, skillIconUrl, subProfIconUrl, itemIconUrl]) {
      assert.equal(fn(null, null), null);
      assert.equal(fn(m, { assets: {} }) ?? null, fn === skillIconUrl ? uiUrl(m, 'skillIcon/empty') : null);
    }
    assert.equal(bondIconUrl(m, 'nope'), null);
    assert.equal(bandIconUrl(null, 'band_bldsk'), null);
    assert.equal(enemyIconUrl(m, 'enemy_nope'), null);
    assert.equal(profIconUrl(m, 'NOPE'), null);
    assert.equal(uiUrl(undefined, 'x'), null);
    assert.equal(tokenAvatarUrl(m, null), null);
  });
});
