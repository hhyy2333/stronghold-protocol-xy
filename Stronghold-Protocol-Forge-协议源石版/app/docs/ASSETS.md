# Assets: sources, layout, manifest, credits

Owner: `tools/fetch-assets.mjs` and `tools/assets/*`. Research background: `docs/research/07-assets.md`.

All official game art, Spine models and audio are **downloaded at install time**. They are never committed; `public/assets/` is git-ignored.
All downloaded game assets the client needs are listed in **`data/assets.json`**. Game-art requests must use that manifest.
The original project icons below are shipped static files, not downloaded game assets.

## Original project application icons (#413)

By the maintainer's revised decision of 2026-10-10, **沿用 0.2.x 的薄荷绿城堡并精修**.
`public/icons/app.svg` retains the existing mint rook's three battlements, inset tower and splayed base.
The selected refinement (B) narrows the tower, balances the battlements, reduces the base thickness and adds breathing
room. On the 512 px canvas the mark spans x=128–384 and y=88–424; the tower is 176 px wide and the base is 32 px thick.
The original colours remain mint `#4ed8af` and dark `#0c0f0e`, with no text, gradients, gloss or texture.

**Provenance / originality statement (2026-10-10):** this is a proportion refinement of this project's existing
`public/icons/app.svg` from before `ba5b998a`, expressed as basic rectangles and polygons.
No official logo, artwork, icon or font was used, downloaded, embedded, traced or redrawn for this refinement.
The vector and exports are project-owned work under the repository's GPL-3.0-or-later licence, separate from the
Hypergryph / Yostar game assets below. The castle mark does not assert official branding.

Rebuild offline with Python 3 and Pillow (the same image library used by local-extract):

```bash
python3 tools/export-app-icons.py
# Optional review export without replacing shipped files:
python3 tools/export-app-icons.py --out /tmp/stronghold-icons
```

The script reads only the master SVG's flat rectangle / polygon geometry, renders at 8× and downsamples; unsupported
SVG elements fail rather than silently disappearing. It needs no game art, fonts, browser or network.
ICO frames use the same native-size renders as the PNG favicons, with explicit 24-bit DIBs and opaque 1-bit masks
whose rows are padded to 4 bytes. This avoids malformed transparency masks in Pillow's RGB ICO export.

| Files in `public/icons/` | Use |
|---|---|
| `app-192.png`, `app-512.png` | Manifest `purpose: any`, 192 / 512 px |
| `app-maskable-192.png`, `app-maskable-512.png` | Manifest `purpose: maskable`, opaque full-bleed background |
| `favicon-16.png`, `favicon-32.png`, `favicon-48.png`, `favicon.ico` | Tab / legacy favicon; ICO contains 16 / 32 / 48 px frames |
| `apple-touch-icon.png` | 180 px home-screen icon |
| `app.svg` | Scalable favicon and editable source |

The maskable mark is scaled to 87.5% around the canvas centre. Its outermost vertex is about 36.1% of the canvas
width from that centre; even antialiased edge pixels stay inside the **40%-radius safe circle** specified by
[Web Application Manifest §2.3](https://www.w3.org/TR/appmanifest/#icon-masks).
The background remains opaque to every edge; launcher masks may remove the background outside the safe zone.
Normal icons and favicons retain the larger mark for readability. `public/index.html` links the SVG / ICO / PNG
favicons and Apple icon; `public/manifest.json` lists all four install icons. All these static files must be tracked
and included by the full and lite package allowlist; no changes to `data/assets.json` are needed.

`test/ui/pwa-install-023.test.js` checks decoded pixels, mask safety and references; `test/package.test.js` checks
packaging inclusion. The local handoff `claude-review-023/icon-v2/` holds the original and A/B/C SVGs, light/dark
256 px and 16/32/48/96 px comparisons, and phone-layout / mask previews with their render script.
These are offline review renders, not evidence of browser or native OS installation.

## Running

```bash
npm install          # also vendors pixi / pixi-spine / preact / three (tools/vendor.mjs; three.js is fetched by
                     # browsers only when data/local-assets.json lists the board atlas — the 3D board, DESIGN §15)
npm run assets       # = node tools/vendor.mjs && node tools/fetch-assets.mjs
```

| Option | Effect |
|---|---|
| `--concurrency=N` | Parallel downloads (default 16). |
| `--force` | Re-download everything. |
| `--offline` | No network. Re-runs post-processing (atlas fixes, skeleton parsing, WOFF2) on what is already on disk, then rebuilds `data/assets.json`. |
| `--dry-run` | Print the plan (file and model counts, alias notes) and exit. |
| `--refresh-index` | Re-download the upstream indexes: `audio_data.json`, `charword_table.json` (the 干员战斗语音 slots) and `models_data.json`. |
| `--asset-base=URL` | Download the files from another host that mirrors the `raw.githubusercontent.com` layout (a CDN or a LAN mirror): the host/base is replaced, the repository path is kept, so `https://cdn.example.com/` turns `https://raw.githubusercontent.com/o/r/main/a.png` into `https://cdn.example.com/o/r/main/a.png`. The jsDelivr fallback is left as it is (it is not a raw URL). Unset = the default sources, exactly as before. An invalid URL is refused by name, never silently ignored. Environment: `SP_ASSET_BASE`. |
| `--index-base=URL` | The same for the three upstream indexes only (`audio_data.json`, `charword_table.json`, `models_data.json`). Independent of `--asset-base`: either one alone is fine. Environment: `SP_INDEX_BASE`. |
| `--index-ttl=H` | Re-download a cached index older than `H` hours. Unset (or `0`) = never: a parsable cache is used however old it is, which is what every run before this did. Environment: `SP_INDEX_TTL`. |
| `--cache-dir=DIR` | Where the cache lives: the ledger, `.cache/assets-report.json`, the Spine parse cache and the three indexes. Relative paths are from the repository root; the default is `.cache`. Environment: `SP_CACHE_DIR`. |
| `--voice-lang=jp` | The manifest's DEFAULT 干员战斗语音 dub: `jp` (default since 0.9.0 — the dub the released bundle ships) | `cn` | `en` | `kr` — these are the CDN's own folder names (`voice_cn/`, `voice/`, `voice_en/`, `voice_kr/`); the local layout is always `audio/voice/<lang>/<charId>/cn_<n>.mp3` (the same file names in every dump, only the folder differs). |
| `--voice-langs=cn,jp,en,kr` | Download MORE dubs beside the default one (`cn` \| `jp` \| `en` \| `kr`, comma separated). **It is the only thing that downloads a dub**: a dub already installed under `public/assets/audio/voice/<lang>/` is written into `audio.voiceLangs` by every rebuild, flag or no flag, and being listed that way never triggers a download. They land in `audio.voiceLangs[lang]` and the game's 设置 → 配音语言 / 干员详情 → 配音 let a player pick one per operator (v0.7.1). About **2,674 files / 66 MB per dub** — the four dubs are ≈ 262 MB. A release bundle ships the default dub only and the others travel as a separate voice pack (`scripts/make-voice-pack.mjs`, v0.7.2); the client falls back to the default dub for a line the installed dubs lack (`public/js/audio.js`), and `public/js/voiceDubs.js` probes one line per dub so the UI offers only what is really there. |
| (every run) | `audio.voiceJp` (upstream 0.2.2's 日本語 tree) is planned as well — always the JP dub, beside the default `audio.voice` |
| `--voice-all` | Plan every official voice slot, including the prep-only lines no battle plays (干员报到 / 编入队伍 / 任命队长 — 360 files, one per operator and slot). Off by default: nothing requests them, so planning them only makes every run download more. |
| `--prune` | Delete files under `public/assets/` that the manifest no longer references, for example after a mapping change. Without this flag they are only listed in the report. `public/assets/local/` (written by `tools/local-extract`) is never pruned. Implies `--allow-shrink`. |
| `--allow-shrink` | Write `data/assets.json` even when it loses entries the current one has (see "The manifest never shrinks by accident" below). |
| `--strict` | Exit 1 when a leaf was dropped for having no file on disk, instead of only reporting it (see "A dropped leaf is reported" below). The same as the environment variable `SP_ASSETS_STRICT=1` — for CI and packaging builds. |
| `--add-only` | For a checkout whose `public/assets/` and `public/fonts/` are shared with another one (a git worktree with symlinked asset folders): download only the files missing on disk and never re-download, rewrite or delete an existing file — atlases already on disk are left as they are, the fonts are not rebuilt (the manifest keeps its current `fonts`). Not with `--prune` / `--force`. |
| `--local-spines` | Rewrite `tools/assets/local-enemy-spines.json` and `tools/assets/local-token-spines.json` (the metadata of the enemy and token models only the local client has, see "Enemy aliases" and "Token models from the local client") from the models `tools/local-extract/extract.py` extracted to `public/assets/local/spine/enemy/` and `public/assets/local/spine/token/`. Run it after a game update changed them; without it the committed files are used and a differing extraction only gets a warning. |

### Source snapshot verification

`node tools/fetch-assets.mjs --source-snapshot=/path/to/sources.json` enables content verification for upstream
downloads and cached JSON indexes. Without it, the existing size/format reuse policy is unchanged.
The snapshot is supplied by the caller, with one entry for each source repository and branch used by the current plan:

```json
{
  "owner/repo@branch": {
    "commit": "1111111111111111111111111111111111111111",
    "tree": "2222222222222222222222222222222222222222"
  }
}
```

Both identifiers must be full 40-character hexadecimal Git SHAs. The caller must supply the root tree belonging to
that commit. Candidate URLs and their order still come from the generator, not from an old ledger. GitHub's tree API
resolves each candidate to a blob at the supplied tree; truncated recursive results are discarded and lookup walks
complete nonrecursive subtrees (at most 64 path segments). Complete trees are memoized within the run.
Failed nonrecursive lookups can retry on the next lookup; failed recursive probes remain cached and use the subtree fallback.
Payload requests use the pinned commit through the selected direct/mirror policy. A payload must pass both existing
format checks and `SHA1("blob " + byteLength + "\0" + rawBytes)` comparison with the authoritative blob. A same-size
stale mirror response is rejected and the next transport is tried. Matching untransformed local bytes are reused,
including across source revisions, and the ledger is updated even on a skip. Ledger URLs retain the logical source
branch for cache grouping and Spine page lookup, rather than the mirror or pinned transport URL.

JSON indexes are verified before parsing or planning. Missing snapshot entries, unsupported source URLs, malformed
API responses and API failures fail closed; they do not allow stale indexes to drive the plan. Failed asset replacements,
including confirmed source absence and HTTP 404/410, preserve existing bytes and ledger records. `--prune` protects
these paths across all consumers, even when an older ledger has no blob record. Preservation alone does not authorize
publication: only files matching the current source blob or revalidated against a previous ledger blob can enter the
rebuilt manifest. Legacy files without that proof remain on disk for retry, excluded from the manifest and post-processing.
When a transient error blocks later alternatives, `--prune` preserves their cached files without publication approval.
Unattempted cached alternatives cannot enter the rebuilt manifest. A verified run exits 1 on
download errors or font-generation errors; missing optional sources still follow the existing fallback/drop rules,
and `--strict` rejects dropped leaves. The manifest shrink guard remains in effect.

Mutable atlases are downloaded and verified in raw form on each verified run, then normalized by the existing Spine
pipeline. Atlas page discovery, normalization and skeleton parsing (including parse-cache reuse) require accepted inputs;
every texture page must also be accepted. A previously normalized atlas that no longer matches its raw blob is preserved
on failure but cannot be used until a verified raw replacement arrives. Pruning defers deletion within a failed model's
directory, preserving old extra pages without using a rejected atlas for page discovery.
Font originals use the same verifier and accepted file set. Accepted originals reuse matching WOFF2 outputs;
rejected originals keep existing WOFF2 files on disk but do not enter the new font manifest or generated CSS.
If no font is accepted, the existing `fonts.css` is left untouched and no CSS is published in the new manifest.
When accepted fonts generate CSS, replacement is atomic and includes only those fonts.
Local-client extraction overlays are not upstream downloads and are outside this check.

`--offline`, `--add-only` and `--local-spines` are incompatible with verification. `--dry-run` still verifies the indexes
needed to produce the plan, but does not verify asset payloads. `GH_TOKEN`, when set, authenticates only requests to
`api.github.com`; API redirects are rejected and the token is never sent to raw sources or mirrors.

### Manifest guards and default download policy

**The manifest never shrinks by accident.** An entry whose files are missing on this machine is left out of a rebuilt
manifest, so a run where some downloads failed (or whose upstream audio / model index lost them) would drop entries that
every other install still has from the committed `data/assets.json` (a pull request once carried such a manifest, 42
audio entries short — all 42 still resolve upstream; PR #7). When the rebuilt manifest lacks an entry of the current
one, the run keeps the current file, prints the entries it would drop (also in the report: `droppedEntries`,
`manifestWritten: false`) and exits 1. Re-run to retry the downloads, or pass `--allow-shrink` (or `--prune`) when the
smaller manifest is intended, for example after a mapping change. Build fields (`version`, `hash`, `generator`,
`stats`), new entries and a changed value are never a drop (`tools/assets/manifest.mjs droppedEntries`). A run whose
plan legitimately narrows — like the 干员战斗语音 default, which no longer plans the three prep-only slots (360 entries,
DESIGN §21.30) — reports exactly those entries and needs `--allow-shrink` once; the list it prints is the check.

**A dropped leaf is reported, never silent.** `resolveTemplate` leaves out every entry none of whose alternative files
is on disk — for a leaf that is an entry the client loses outright: a unit whose `attack` sound was never downloaded has
no `audio.sfx.units[charId].attack` at all, so the sound is simply missing (nothing falls back; there is no URL to
retry). That is a different thing from an entry whose *fallback* was used. The run therefore prints a summary naming at most eight such leaves
and records the complete list as `droppedLeaves` (a subset of `misses`, which also lists the
unresolved Spine models):

```
[assets] 1 leaf dropped: no alternative on disk (audio.sfx.units.some_char.attack)
```

A run with nothing dropped prints `[assets] no leaf dropped: every planned leaf has a file on disk`. This is only
observability: which files are planned, downloaded and written does not change. `--strict` (or `SP_ASSETS_STRICT=1`)
turns those drops into a failure (exit 1, the leaves named) so a CI or packaging run cannot ship a manifest with such
holes — the committed manifest's shrink guard cannot see them once the entry is already gone. The manifest may
already have been written before this check returns failure; strict mode does not roll it back.

The script is **idempotent**. A file on disk is kept, not re-downloaded, when any one of these holds:
- its size matches the ledger entry from a previous download (`.cache/assets-ledger.json`);
- its size matches the byte count recorded in research;
- no size is known, but the file passes format validation. Validation checks the PNG signature and `IEND`, the MP3 header, the sfnt header, the atlas page line, and that a skel is not an HTML error page.

Every download is written to a temp file, then renamed into place. A partial download therefore never reaches its final path.

How downloads are fetched:
- 16 connections at a time.
- Each source gets 3 attempts with exponential backoff.
- If `raw.githubusercontent.com` fails, the jsDelivr mirror (`cdn.jsdelivr.net/gh/…`) is tried.
- There is no mirror for the ArknightsAssets2 `voice` branch, because jsDelivr returns 404 for it.
- Behind an HTTP proxy, Node's `fetch` ignores the usual environment variables unless `NODE_USE_ENV_PROXY=1` is set:
  `NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:8080 npm run assets` (otherwise every GitHub download fails with the
  `[network] GitHub 下载失败` hint and `--asset-source=mirror` is the other way out).
- A manifest entry with fallbacks (for example an enemy icon that falls back to its base enemy's icon) only moves on to the next alternative after a **definitive 404**. When the primary fails transiently (network error, 5xx or an invalid payload after all retries), no fallback is fetched. The path is listed under `downloadErrors` in the report, and the next run retries the primary.
- A skeleton that fails to parse is deleted and removed from the ledger, so the next online run downloads it again.

The first run downloads about **548 MiB in 10,643 files** (`stats` of `data/assets.json` in 0.2.2: 574,449,900 bytes). The two 干员战斗语音 dubs are 2,674 files each, the twelve slots a battle plays for 191 operators: the Chinese one 65.6 MiB, the Japanese one 85.2 MiB (89,388,041 bytes; adding it took 107 s at about 1 MB/s from raw.githubusercontent.com). A re-run takes about 1 s. The three prep-only slots the official client uses elsewhere (干员报到 / 编入队伍 / 任命队长, 360 more files per dub, 18.4 MiB of them Chinese) are left out unless `--voice-all` is passed.

Outputs:
- `data/assets.json`: the manifest (committed).
- `public/assets/**`: art and audio (git-ignored).
- `public/fonts/*`: fonts and `fonts.css`.
- `.cache/assets-report.json`: misses, fallbacks, `droppedLeaves` (the leaves left out of the manifest for having no file
  on disk) and notes from the last run.
- `.cache/spine-info.json`: skeleton parse cache.

The run exits with code 1 if any pool operator is missing its avatar, its portrait or its Front Spine, and — with
`--strict` / `SP_ASSETS_STRICT=1` — if any leaf was dropped for having no file on disk.

Upstream indexes are cached under `.cache/`. They are downloaded when missing:
- `.cache/gamedata/excel/audio_data.json`, from `Kengxxiao/ArknightsGameData` (zh_CN).
- `.cache/ark-models/models_data.json`, from `isHarryh/Ark-Models`.

The research JSONs in `docs/research/` (03, 05, 07) define **which** ids are needed.

### Download from another host (a CDN)

`--asset-base` / `--index-base` (or `SP_ASSET_BASE` / `SP_INDEX_BASE`) move the downloads onto another host without
touching the plan: the base replaces `https://raw.githubusercontent.com/` and the repository path is kept, so a CDN that
mirrors the GitHub layout serves the same files. The two are independent, and both default to the sources above.

```bash
# files from a CDN, indexes from their default source
node tools/fetch-assets.mjs --asset-base=https://cdn.example.com/

# only the three indexes from a LAN mirror (often plain HTTP), files as before
SP_INDEX_BASE=http://192.168.1.10:8080/ node tools/fetch-assets.mjs

# both, and prove it without downloading: the plan prints the counts it would fetch
node tools/fetch-assets.mjs --asset-base=https://cdn.example.com/ --index-base=http://127.0.0.1:8080/ --dry-run
```

A base URL must be an absolute `http`/`https` URL with no credentials, query or fragment; anything else is refused by
name (`invalid --asset-base URL: …`) instead of being ignored — a typo must never quietly download from GitHub while the
run log says CDN. A plaintext base on a host that is not loopback prints a warning (the bytes can be replaced in transit
and they land in `public/assets/`), and such a base may **not** be combined with `--prune` or `--allow-shrink`: an
unverified source must not be allowed to shrink the committed `data/assets.json`. `--prune` still never touches a
`<file>.part` (see below), and a file whose ledger entry carries a `sha256` is re-checked against it, so re-downloading
a library from an HTTP mirror does not silently accept different content.

The report records what the run used, so a `public/assets` tree can be traced to its source later:
`"sources": { "assetBase": "", "indexBase": "", "cacheDir": ".cache", "indexTtlHours": 0, "untrustedBase": false }`.

### Resuming a download

A download streams its body into a **stable** `<file>.part` next to its target (never `<file>.part<pid>`, or the next
run could not find it), and is renamed into place only when the whole payload is there — so an interrupted run leaves the
bytes it already has, and the next run continues from them:

```bash
node tools/fetch-assets.mjs                 # interrupted at 40 %
ls public/assets/audio/sfx/units/*.part      # what arrived is still there
node tools/fetch-assets.mjs                 # sends Range: bytes=<part size>- and finishes it
```

- A file below **1 MB** is always fetched whole: resuming it costs more than it saves.
- The source must prove it honours `Range` — a one-byte probe at the end of the file (`Range: bytes=-1`) has to answer
  `206`. A source that ignores `Range` (a `200` answer, some mirrors and CDN edges) is safely re-downloaded whole
  instead, and the `.part` is replaced.
- The resumed answer must be the exact tail the probe promised (`content-range` total, `content-length`), and the
  assembled file must be the advertised size and — when the ledger has one — the recorded hash. A short or wrong tail is
  an error and never reaches the final path; the `.part` stays for the next attempt.
- `<file>.part` is never listed as an unreferenced file and `--prune` never deletes it, so pruning cannot remove the
  bytes a resume depends on. A finished download renames it away, so a healthy tree has no `.part` files.

The ledger now also records the content hash of every file the run **downloads**:
`{ "url": …, "bytes": …, "sha256": … }` in `<cache-dir>/assets-ledger.json`. An existing file is checked against it
**only when the entry has one**; an entry from an older version holds `{url, bytes}` and keeps the size-only decision of
before, so upgrading the tool never re-downloads the library that is already on disk (a kept file gets its hash added the
first time it is seen, without a download). `--force` is unchanged: it bypasses the decision and re-downloads anyway.

### Index cache freshness

The three upstream indexes are cached and reused **forever** unless `--index-ttl=H` (`SP_INDEX_TTL`) or
`--refresh-index` says otherwise. Without a TTL a parsable cache is used whatever its timestamp, so a run with no new flag
behaves exactly as it did before.

```bash
SP_INDEX_TTL=24 node tools/fetch-assets.mjs    # an index older than 24 h is re-downloaded
node tools/fetch-assets.mjs --index-ttl=1      # a daily upstream release, picked up the next day
node tools/fetch-assets.mjs --refresh-index    # unconditional, as before
```

`--refresh-index` still wins (it ignores the cache whatever its age), and `--offline` never downloads: with both, the
cached copy is used. The TTL is a local `mtime` check, deliberately not a conditional request: a `304` needs server
support that these raw GitHub paths do not reliably provide, and a TTL has no such dependency.

### Where the cache lives

`--cache-dir=DIR` (`SP_CACHE_DIR`, default `.cache`) moves the ledger, the report, the Spine parse cache and the three
indexes together:

```bash
node tools/fetch-assets.mjs --cache-dir=.cache-2    # a second, isolated cache (relative to the repository root)
node tools/fetch-assets.mjs --cache-dir=D:\sp-cache  # an absolute path
```

## What is downloaded

| Class | Source | Local path (under `public/assets/`) |
|---|---|---|
| Operator avatars, 180×180. Base, plus E2 when it exists. | yuanyan3060/ArknightsGameResource `avatar/` | `char/avatar/{charId}.png`, `char/avatar/{charId}_2.png` |
| Operator half-body portraits, 180×360 | yuanyan `portrait/` | `char/portrait/{charId}_1.png`, `_2.png` |
| Skill icons: every skill index of every planned operator (DESIGN §16 loadouts, 自选 picks) | yuanyan `skill/` | `skill/{iconId sanitized}.png` |
| Module type icons: the `typeIcon` of every module of `data/chess.json` and `data/backups.json` (the 干员调配 / 自选 module tiles when the local-client art lacks them) | AA2 `cn` `arts/ui/uniequiptype/{typeIcon}.png` (else its lower-case name: `WAH-Y` → `wah-y.png`) | `module/{typeIcon in lower case}.png` — one file per type: the official data spells one DEC X module `dec-X` and the others `dec-x`, and paths that differ only in case are one file on Windows / macOS and in a release zip |
| Enemy icons | yuanyan `enemy/`. Fallbacks: the handbook id, then the base id. | `enemy/icon/{enemyId}.png` |
| Token avatars | yuanyan `avatar/` | `token/avatar/{tokenId}.png` |
| Bond icons (the real autochess glyphs) | ArknightsAssets2 `cn` `ui/autochess/[uc]autochesscommon/arts/bondicon/`. Fallback: the camp logo. | `bond/{bondId}.png` |
| Shop item icons | AA2 `…/arts/shopitemicon/` | `item/{trapId}.png` |
| Band (strategy) icons | AA2 `…/arts/bandicon/` | `band/{bandId}.png` |
| 策略「管理员」's icon (one of the hand-authored bands, `tools/build-data.mjs CUSTOM_BANDS`) | **none** — no official band exists, so the file ships in the tree (square, 680², the owner's art) | `band/band_admin.png`; `tools/assets/plan.mjs HAND_BAND_ICONS` gives the leaf no URL, so a `fetch-assets` rebuild keeps the entry from the file on disk (`resolveTemplate` publishes what it finds) instead of dropping it as a miss. 管理员2 / 管理员3 have no art of their own and share this file (业主 2026-10-31「把管理员2，3策略图像加上，用管理员策略的图像」): `HAND_BAND_ICON_ALIASES` points `band_admin2` / `band_admin3` at the same URL, and `node tools/asset-aliases.mjs` applies that to the committed manifest without a full rebuild. **普瑞赛斯** (业主 2026-11-16) has a portrait of its own instead of sharing one: `band/band_priestess.png`, converted from the art the owner supplied (square, 680²), listed in `HAND_BAND_ICONS` beside `band_admin` — the same "no URL, publish what is on disk" rule |
| The third season's 盟约 glyphs — `iberiaShip` (伊比利亚), `ursusShip` (乌萨斯), `lethaniaShip` (莱塔尼亚), `docShip` (聚合) — and the summons this repository writes itself | **none** — research 07 covers act2, and no dump indexes these | `bond/{bondId}.png`; `tools/assets/plan.mjs HAND_BOND_ICONS` gives the leaf no URL (the same rule as 管理员 above), so a `fetch-assets` rebuild publishes the file on disk instead of dropping the entry — before the list they lived only in hand edits of the generated manifest, which the next rebuild wrote away. A summons this repository writes itself has no avatar in any dump either, so `HAND_TOKEN_ICON_ALIASES` gives it another file of the tree (the 莱塔尼亚 glyph for `token_lethania_bar` / `token_lethania_ensemble`). That map never INVENTS a plan entry: a `token_<word>_<name>` id is planned only when the data asks for it (a `data/tokens.json` record or a 自选 summon) — the two 莱塔尼亚 summons left `data/tokens.json` in 0.3.0, so they left the manifest with it |
| Profession, sub-profession and battle-card icons | AA2 `arts/profession_hub`, `arts/ui/subprofessionicon`, `ui_battle_new/battlecard` | `prof/icon_{p}.png`, `prof/large_{p}.png`, `prof/battlecard_{p}.png`, `prof/sub/{subProfessionId}.png` |
| UI sprites (see below) | AA2 `ui/autochess/**`, `arts/**`, `activity/[uc]act2autochess/**`, `battle/[pack]common/sprites` | `ui/{group}/{key}.png` |
| Statistics artwork and fonts | [Official statistics template](https://ak-webview.hypergryph.com/autoChess/act1autochess) | `ui/statistics/`; fetched by asset setup, or separately with `node tools/fetch-stats-assets.mjs` |
| The 36 battle emotes and the 19 玩法说明 (tutorial) pages, which `tools/local-extract` also extracts (GitHub issue #42: without the local client a server showed default emote icons) | AA2 `cn` `ui/emoticon/theme/[uc]{themeId}/icon/{picId}.png` (`shared/constants.js EMOTE_CATALOG`) and `arts/guidebookpages/[pack]autochess/{key}.png` (1024², shown at 16:9 like the local copies) | `ui/emoticon/{dir}/{picId}.png`, `ui/guide/{key}.png` |
| Operator battle Spine (Front, Back) | fexli/ArknightsResource `spine/{id}/{id}/{Front,Back}/` | `spine/op/{charId}/{front,back}/{stem}.{skel,atlas,png}` |
| Token Spine | fexli: the default model, or else the first skin variant (`spine/{tokenId}/{variant}/Spine/`) | `spine/token/{tokenId}/{stem}.*` |
| Enemy Spine (PC build, premultiplied alpha) | isHarryh/Ark-Models `models_enemies/{key}/`, file names from `models_data.json` | `spine/enemy/{enemyId}/{stem}.*` |
| Enemy Spine that no dump carries (灼热源石虫 / 炽焰源石虫) | the local client only (`tools/local-extract/extract.py ENEMY_SPINES`, optional); never downloaded and never required: an overlay of the web alias (`enemies[id].spineLocal`) | `local/spine/enemy/{enemyId}/{stem}.*` (listed in `data/local-assets.json`) |
| Original token Spine overlays (40 summons: most 自选 summons, 凯瑟琳's 爬行号·防护单元, 凛御银灰's 风雪之眼, 香槟炸弹) | local-client extraction (`tools/local-extract/extract.py TOKEN_SPINES`, optional); the original overlay is preferred, with any listed web model retained as fallback | `local/spine/token/{tokenId}/{stem}.*` (listed in `data/local-assets.json`) |
| BGM | AA2 `voice` branch `audio/sound_beta_2/music/**` (大厅/休整期 `act1autochess`, 开战 `act13side/m_bat_kazimierz2_{1,2}` — 骑士之日 / 无畏者; the 开战 track follows the round: `_2` 无畏者 rounds 1–7, `_1` 骑士之日 from round 8) | `audio/bgm/{file}.mp3` |
| SFX (UI, battle, per unit) | AA2 `voice` `audio/sound_beta_2/**`, mapped from `audio_data.json` banks | `audio/sfx/{same sub-path}.mp3` |
| 干员战斗语音 | AA2 `voice` `audio/sound_beta_2/voice_cn/{charId}/cn_nn.mp3` (Chinese, `audio.voice`) and `voice/{charId}/cn_nn.mp3` (Japanese, `audio.voiceJp`: the same file names) — the lines `charword_table.json` lists (`placeType` = when the game plays one, `voiceAsset` = the path); `--voice-lang=jp|en|kr` fills `audio.voice` from `voice/`, `voice_en/`, `voice_kr/` instead | `audio/voice/cn/{charId}/{cn_nn}.mp3`, `audio/voice/jp/{charId}/{cn_nn}.mp3` (`audio/voice/{lang}/…` for another `--voice-lang`) |
| Fonts: Bender Regular and Light, Novecento Wide | TimWangZi/The-font-of-Arknights | `public/fonts/*.{otf,ttf,woff2}`, `public/fonts/fonts.css` |

The `stem` of a Spine model is the upstream file name. Two examples: `char_107_liskam` has the stem `char_107_liskarm`, and `enemy_9032_aclionk` uses `enemy_1559_vtlionk`. The skel and atlas of a model always share one stem. pixi-spine locates the atlas by swapping the extension, so this matters.

### Id scope

- **Operators:** all 138 pool charIds from `activity_table` (`charShopChessDatas[*].charId ∪ backupCharId`), including hidden chess and backup operators; plus every operator of `data/backups.json` `units` and every `charId` of `data/chess.json` that research 07 does not list — the 75 自选 owned-6★ picks (`diy.ownedPool`, DATA.md §18; the collab operators are not in the data, and 焰狐龙梓兰's entries left the manifest when she left the pool in 0.2.0) and the operators of the newer chess (the third season's 烈夏 / 真理 / 折光 / 复奏 / 乌啾 / 奥尔佳 / 车尔尼 / 风絮 / 褐果 …; owner's report of 2026-11-11: a chess record is enough to get their art) — planned from 07's URL patterns (`tools/assets/plan.mjs patternOperator`, `tools/fetch-assets.mjs dataExtras`): avatar and portrait (E0–E1 and E2), the default-skin battle Spine Front / Back, the icon and skill sound of each skill, the sub-profession icon. 228 operators in all (225 with a Back model).
- **Tokens:** the 20 pool tokens and the 38 summons of the 自选 picks (`data/backups.json tokens`) as extra tokens (below): their avatars; no dump carries the battle Spine of the 自选 summons (upstream has at most skin variants, which the default locations miss), so the web manifest has no model for them — 35 of them, and 4 pool summons, have the official model as an optional local-client overlay ("Token models from the local client"); 3 have no model in the game at all.
- **Enemies:** 253 ids planned, 252 in the manifest (心烛 has no assets). The set is the union of:
  - the 07 enemy list;
  - every enemy in the `act1autochess_*` wave, boss and 联防 levels that act2 modes use (from `05-maps.json`; the tutorial is excluded);
  - the bosses (`boss_1..10`, plus the fork's hand-added `boss_11` “不死的黑蛇” through `15-extra-bosses.json`);
  - the closure of their summons (`randomEnemyAttribute` spawns and blackboard `enemy_key` references);
  - every key of `data/enemies.json` (built by `tools/build-data.mjs`, when present), which adds for example the enemies swapped in by 机变 effects;
  - the bosses' handbook/model ids, such as `enemy_1559_vtlionk`;
  - enemy units spawned by operator kits (research 03 skills/talents). For example, 隐德来希's default S3 summons 心烛 `enemy_5601_entlec` through the talent key `take_extra_enemy_key`. 心烛 has no icon and no Spine in any dump, so it has no manifest entry: it is reported as a miss, and the client must draw a glyph.
- **Extra tokens:** any `token_*` key of `data/tokens.json` that research does not list gets the default avatar and Spine locations.
  - The non-token summons in that file (`enemy_9012_acloon` 炎佑, `char_605_cmedic`, `char_613_acmedc`) are found under `enemies` and `chars`.
- **Skill icons:** every skill index of every planned operator (the default one first; DESIGN §16 loadouts, the 自选 picks' three skills): 563 icons.
- **UI:**
  - every group from `07-assets.json → autochessUi`: rarity, elite and chess-level sprites, the shop panel and cards, HUD, bond board, equip slot, round dialog, band choose, settlement, prepare backdrop;
  - `arts` (rarity stars, elite icons, the camp logos of pool nations, the loading illustrations used by the act2 modes, battle common sprites, act2 entry backdrops and season logo, item rarity frames);
  - extras (`tools/assets/plan.mjs UI_EXTRAS`): mode choice art, battle-ready backdrops, battle UI (speed, pause, HP slider, attack range, boss avatar frame, skill ready), `empty_skill`, the 机变 panel and cards, the equip-replace dialog, the bond detail dialog, the prep-ready panel, stage-info titles, the 36 battle emotes (`emoticon/{dir}/{picId}`) and the 19 玩法说明 pages (`guide/{key}`) — these two keyed by the group and name of `data/local-assets.json`.

## Post-processing

- **Atlases** (research 07 §5.3):
  - Insert `size: W,H` right after each page name. fexli atlases omit it; the value is read from the PNG header. An existing size that disagrees with the PNG is corrected.
  - Ark-Models enemy atlases get `pma: true`, because their textures are premultiplied. pixi-spine reads this and sets `ALPHA_MODES.PMA`.
  - Page names are sanitized to safe file names.
  - All of this is idempotent.
- **Skeletons:** every `.skel` (Spine 3.8.99 binary) is parsed in Node with `@pixi-spine/runtime-3.8` — the runtime this
  pipeline targets. (The bundle the client loads is pixi-spine's **uni** build, which also *accepts* 3.7 / 4.0 / 4.1 — but
  everything this repo ships and plans is 3.8, and the workshop validator only lets a pack author ship **3.8.x**
  (`ART_SPINE_VERSION`, docs/WORKSHOP.md §1.4): accepting 4.x would buy nothing and risks the most.)
  - A pack's own model is served by the pack-media route and read by the same client code — but two path rules are
    **not** ours to change: the client derives `.atlas` from the `.skel` path (`dirname + basename(…, '.skel') + '.atlas'`,
    the manifest's `atlas` field is only used for cache eviction), and every page PNG named inside a `.atlas` must sit
    next to it under that name. `tools/workshop-validate.mjs` checks both, because a mistake there is silent in the client.
  - The parse extracts animation names and durations, event names, `OnAttack` times per animation, and bounds.
  - Attachment paths are checked against the atlas regions.
  - Then the animation-role resolver runs. See `tools/assets/anim-roles.mjs` and research 07 §5.4.
  - A web enemy model whose clip names mislead the resolver gets the roles of its official battle prefab
    (`tools/assets/spine.mjs PREFAB_SPINE_ROLES`, read from the local client's `battle/enm_pfb_*.ab`: the prefab's anim
    key → clip table and the clip its Spine starts on): 普通囚犯 / 老练囚犯 start on their grey `*3` set (【禁锢】), not
    the unnumbered red one (【解放】) the names point to.
- **Fonts:** OTF/TTF files are converted to WOFF2 by a built-in encoder (`tools/assets/woff2.mjs`: Brotli with null transforms).
  - Its output was verified lossless against Google's reference `woff2` decoder.
  - `fonts.css` lists WOFF2 first and falls back to the original file.
- Images stay PNG. WebP conversion is not done: it would need a native dependency. The local-client board textures are the exception: `tools/local-extract/extract.py` (Python, where Pillow is already a dependency) writes WebP copies of the 12 textures the 3D board downloads (`WEBP`: colour maps lossy at quality 95 with the alpha and the RGB under transparent texels kept, normal and data maps lossless) and `data/local-assets.json` lists the copies; the PNGs stay beside them for `tools/crop-board-atlas.mjs`. `extract.py --webp` adds the copies to an existing extraction without the client.

## Manifest schema (`data/assets.json`)

All paths are URL paths relative to the site root, for example `/assets/char/avatar/char_002_amiya.png`. **Only entries whose files exist on disk are emitted.** When a key is missing, the client should use its fallback (research 07 §5.6).

```js
{
  version: 1,                       // schema version
  hash: 'a1b2c3d4e5f6',             // content hash (cache busting)
  generator: 'tools/fetch-assets.mjs',
  stats: { files, bytes, chars, charsWithBack, enemies, enemiesWithSpine, tokens, tokensWithSpine,
           spineModels, bonds, items, bands, skills, modules, ui, sfxUnits, voiceChars, voiceJpChars,
           voiceEnChars, voiceKrChars, voiceNativeChars },
           // voiceEnChars / voiceKrChars / voiceNativeChars count the extra dubs; 0 until those trees are fetched
  chars:   { [charId]: { avatar, avatarE2?, portrait, portraitE2?, spine: { front: Spine, back?: Spine } } },
  enemies: { [enemyId]: { icon, spine?: Spine, spineAliasOf?: enemyId,
                          spineLocal?: { group, skel, atlas, textures, …Spine } } },
                          // spineLocal: an optional local-client model; file names in a data/local-assets.json group,
                          // not URLs, and always emitted (independent of the disk) — "Enemy aliases" below
  tokens:  { [tokenId]: { owner: charId|null, avatar?, spine?: Spine, spineVariant?: string,
                          spineLocal?: { group, skel, atlas, textures, …Spine } } },
                          // spineLocal: as for enemies — "Token models from the local client" below
  bonds:   { [bondId]: url },       // white glyphs; tint in CSS/canvas
  items:   { [trapId]: url },
  bands:   { [bandId]: url },
  skills:  { [iconId]: url },       // iconId = skill_table iconId ?? skillId
  skillsById: { [skillId]: iconId },
  modules: { [typeIcon]: url },     // module type icon (uniequip typeIcon, e.g. 'sol-x'): public/js/screens/loadout.js
                                    // moduleIconOf after the local-client art
  ui:      { ['group/key']: url },  // e.g. 'hudPanel/icon_hp', 'shopCard/frame_lv1', 'loading/loading_ac_core';
                                    // 'emoticon/basic/pic_happy_battle', 'guide/autochess_home_1': the data/local-assets.json
                                    // group + name of the same picture (the client takes the local one first)
  prof:    { icon: {caster…warrior}, large: {…}, battlecard: {…, token}, sub: {[subProfessionId]: url} },
  audio: {
    bgm:     { lobby, prep, combat, combatAlts?: [{ intro?, loop }, …], unite?: { intro?, loop }, boss: { intro?, loop } },
             // intro then crossfade to loop (1 s); combatAlts = the 开战 tracks of the mode's own act, chosen by the
             // round, not drawn: [0] = m_bat_kazimierz2_1 骑士之日 (rounds 8–13), [1] = m_bat_kazimierz2_2 无畏者
             // (rounds 1–7) — audio.js combatTrackFor / bgmKeyFor 'combat:<i>', the same on every client;
             // `unite` = 联防's own track — the official escaped_single / escaped_multi levels declare
             // `bgmEvent = corrosion` (卡西米尔 act13d5d0), so the rescue phase does not reuse the 作战's track
             // (audio.js bgmKeyFor 'unite', falling back to `bgm.combat` for a manifest that lacks it).
             // 设置 →「联防音乐」(on by default) can put the player's own file in its place:
             // public/assets/audio/bgm/unite_rainlove_dj.m4a (《雨爱》DJ 版), played through the same /media/ route by
             // public/js/uniteMusic.js + audio.js setCustomBgm — it is NOT a manifest entry and not in the repository
             // (public/assets is git-ignored), and a checkout without the file hears this `unite` track
    bossBgm: { [bossId]: { intro?, loop } },                   // per-boss track of its R14/R15 level
    voice:   { [charId]: { start, faceEnemy, select, place, skill1…skill4,
                           resultFour, resultThree, resultTwo, resultLose } },
                           // 干员战斗语音: an operator's official battle lines (charword_table.json placeType → slot,
                           // tools/assets/audio.mjs VOICE_SLOTS); a slot with several lines is an array and the client
                           // draws one (public/js/audio.js voice); a slot whose lines are all missing on disk is left
                           // out (an operator with none has no entry), never an empty array. Only these twelve ever play (DESIGN §21.30): the
                           // prep-only slots 干员报到 / 编入队伍 / 任命队长 are left out of the plan by default —
                           // nothing requests them and they cost 360 files (19.3 MB) per run — and `--voice-all` adds
                           // them (audio.mjs VOICE_PREP_SLOTS) for the complete official set.
                           // THIS table is the manifest's DEFAULT dub (`voiceLang`: jp since 0.9.0, the dub the released
                           // bundle ships; `--voice-lang` says otherwise). The 创意工坊 overlay merges a pack's own lines in here
                           // (pack.json `voices`, docs/WORKSHOP.md §1.4): it APPENDS them to the official entry, so a
                           // slot whose official line is a bare string is normalised to an array first — never replaced.
                           // The pack's files are served under /workshop-assets/<pack>/… and only
                           // `shared/constants.js VOICE_SLOTS` (the same twelve) is accepted, so neither the editor nor
                           // a hand-written pack can file a line that never plays.
    voiceLang: 'jp',                                       // which dub `voice` holds (shared/constants.js DEFAULT_VOICE_LANG)
    voiceLangs: { [lang]: { [charId]: { …same slots… } } }, // the OTHER dubs (cn / en / kr beside the default), one table per language, decided by the
                           // player (设置 → 配音语言, 干员详情 → 配音 overrides it per operator; v0.7.1). Planned with
                           // `--voice-langs=cn,jp,en,kr` — and, for a dub already on disk, by every rebuild: what is
                           // installed is listed whether the flag is passed or not, and a listed dub is never
                           // downloaded (`--voice-langs` is what fetches one). Every dub carries the same file names
                           // under its own folder
                           // (audio/voice/<lang>/<charId>/cn_<n>.mp3), so a language is a folder swap. A dub this
                           // machine did not download — or a single line the official dump lacks for that dub — is
                           // simply absent, and public/js/audio.js voiceLinesFor falls back to the default table:
                           // a player never goes silent because a dub is incomplete. The 创意工坊 overlay appends a
                           // pack's other-dub lines to these same tables (pack.json `voiceLangs`, docs/WORKSHOP.md
                           // §1.4, v0.7.3) — the DEFAULT language is the table above, never an entry in here.
                           // them (audio.mjs VOICE_PREP_SLOTS) for the complete official set
    voiceJp: { [charId]: { …the slots of `voice` } },
                           // the Japanese dub (0.2.2, the owner's request 「全套的日配语音」): the same slots, lines and file
                           // names as `voice`, under /assets/audio/voice/jp/ (AA2 `voice/`). The client plays it when the
                           // player picks 日本語 (settings 语音语言, not tied to the interface language) and falls back to
                           // `voice` for a slot it lacks or a file the host does not have (public/js/audio.js voiceLine);
                           // the full zip ships it unless tools/package.mjs FULL_ZIP_JP_VOICE is off
    voiceEn?: { [charId]: { …the slots of `voice` } },
    voiceKr?: { [charId]: { …the slots of `voice` } },
    voiceNative?: { [charId]: { …the slots of `voice` } },
                           // English (`voice_en/`), Korean (`voice_kr/`) and the operator's own-language dub
                           // (`voice_custom/<wordkey>/`, under /assets/audio/voice/native/). Same slots and file names.
                           // Optional until `fetch-assets` has downloaded them (`--no-optional-voice` leaves them out).
                           // A missing line falls back to the Chinese file of the same name (public/js/audio.js voiceLine).
                           // The full zip ships them unless tools/package.mjs FULL_ZIP_OPTIONAL_VOICE is off (default: on).
    voiceNativeLangType?: { [charId]: 'ITA' | 'GER' | 'RUS' | 'FRE' | 'SPA' | 'CN_TOPOLECT' },
                           // the official voiceLangType of that operator's own-language dub, only when voiceNative
                           // has the operator. The per-operator dropdown uses it as the option's name.
    sfx: {
      ui:     { click, back, confirm, tab, pick, drop, error, buy, sell, income, refresh, freeze, levelup,
                merge, equip, itemMerge, bondUp, artPlace, ready, timer, draft, yourTurn, yourTurnCircle,
                target, broadcast, danger, emote, roundStart, rest, battleStart, battleStartBoss,
                bossRoundTeam, bossRoundSingle, bossRoundSecret, killBoss, killBossAll, killBossNormal,
                defenceStart, defenceUnite, battleOverReduce, battleOverNoReduce, battleOverNormal, goFirst,
                disconnect, settlementSucceed, settlementFail, settlementTeam, settlementBossSign,
                goodEvaluation, load, start, matchSucceed, matchFail, matchCancel, joinRoom },
      battle: { deploy, tokenDeploy, charDie, enemyDie, enemyDieHeavy, enemyHit, heal, leak, win, lose, killCoin },
      units:  { [charId|tokenId|enemyId]: { attack?, hit?, skill?, skills?: {[skillIndex]: url}, attacks?: {[skillIndex]: url}, hits?: {[skillIndex]: url}, die?, born?,
                attackMix?: {[skillIndex]: {p?, vol?}}, hitMix?: {[skillIndex]: {p?, vol?}},
                mix?: { [attack|hit|die|born]: { p?, vol? } } } }
    }
  },
  // units' mix (tools/assets/audio.mjs bankMix; community report #30): the official bank of a role's sound — `p` = the weight
  // of its sounds that have a file over all weights (an empty asset is a chance of silence: 猎狗pro / 深池侦察犬 0.2), `vol` =
  // the played file's volume (妖怪 0.7); only values other than 1. public/js/audio.js plays the role with chance p at its
  // base gain × min(1, vol)
  // units' attack / hit (tools/assets/audio.mjs pickUnitSfx): operators get normal-mode banks only — the plain
  // `attack` / `combat` ability first, never a bank holding a skill-mode file (`_d` / `_h` / `_s`; the normal attack's end
  // in `_n`) — with their own projectile banks (ON_PROJECTILE_BORN / _HIT.projectile_chr_<name>) as fallbacks
  // (DESIGN §18.4: 纯烬艾雅法拉's S3 impact used to be her `hit`); an operator with such a plain bank (its default mode is
  // the unsuffixed ability) never takes a numbered variant `attack.N` — a skill mode's, whatever its file name (银灰's S3
  // swing p_atk_silver_n, community report of 2026-10-06); one that numbers its default mode (`attack.0` …) keeps the
  // numbered order; enemies and tokens take the first attack-like bank
  fonts: { css: '/fonts/fonts.css', faces: { [name]: { family, weight, woff2?, original } } }
}
```

### The `Spine` object

```js
{
  skel, atlas, textures: [url],       // load with PIXI.Assets.load(skel); atlas/png sit next to it
  pma: boolean,                       // true for enemies (atlas already carries `pma: true`)
  anims: Roles,                       // resolved roles, below
  animations: { [name]: seconds },    // every animation with its duration
  events: [name],                     // e.g. ['OnAttack', 'OnStart']
  hits: { [animName]: [seconds] },    // OnAttack event times (apply damage / spawn projectile)
  bounds: { x, y, width, height } | null  // skeleton AABB (setup pose, skeleton units)
}
```

The enemies' attack clip lengths are also a data input: `tools/build-data.mjs` copies each enemy model's
`anims.attack.loop` length and first `hits` time into data/enemies.json `attackAnim` (the sim stands an unblocked
ranged enemy for that clip, GitHub #58, and strikes every enemy attack at that frame, 0.2.0; docs/DATA.md §9) — rebuild the data after a manifest change that touches them.

### The `Roles` object

```js
Clip      = { begin: string|null, loop: string, end: string|null, via?: 'combat'|'attackAny'|'skill'|'idle'|'attack' }
SkillClip = Clip & { index: number /* 0-based skill index */, idle: string|null /* Skill_n_Idle */ }
Roles = {
  idle: string, deploy: string,
  attack: Clip,            // play begin once, loop per attack, end when stopping; `via:'idle'` ⇒ add a flash
  attackDown: Clip|null,   // _Down variants (target below the unit)
  skill: SkillClip|null,   // for the chess's default skill (primary index)
  skills?: { [index]: SkillClip },   // when the char is used with several default skills (backups); an enemy: every
                           //   numbered skill clip (Skill_01..04 of 盐风主教昆图斯 — the slot a sim `cast` event names, PR #275)
  die: string|null,        // null ⇒ a Back model gives way to the Front model's Die (DESIGN §22.1); any other
                           //   skeleton holds its idle's first frame while it fades out
  move: Clip|null,         // enemies: Move_Begin|Move_Start + Move_Loop|Move + Move_End → Run_*
  run?: Clip,              // the model's own Run cycle (Run_Begin/Loop/End): an enemy faster than moveSpeed 1 moves on it
  stun: Clip|null          // Stun | Stun_1 | Dizzy_Loop (+ *_Begin / *_End); null ⇒ freeze the track (timeScale 0)
}
```

`via` marks a fallback:

| `via` | The attack is actually… |
|---|---|
| `combat` | `Combat` |
| `attackAny` | a numbered attack such as `Attack_01`, possibly framed by `Attack_Begin`/`Attack_End` (`char_1045_svash2`) |
| `skill` | `Skill_1_Loop` (pure supporters) |
| `idle` | `Idle` (no attack animation at all) |

On a skill clip, `via: 'attack'` means the model has no skill animation, so the attack clip is reused.
A skill clip may also come from directional-only animations when a model has no undirected ones: for example `Skill_Right_Loop` (`char_279_excu`) or `Skill_Loop_Up` (the Back model of `char_431_ashlok`).

The resolver's full precedence list is in the header of `tools/assets/anim-roles.mjs`.

The manifest roles describe a unit's first form. Units whose skeleton holds another form's clip set get it from
`public/js/render/units.js FORMS` (keyed by Spine id, switched by the `form` of the sim's 'phase' / 'ember' / 'revive'
/ 'telegraph' / 'stone' / 'liberate' / 'substitute' / 'swap' / 'dollEnd' fx — `shared/protocol.js fxForm`; no client stage drops these fx: the runner keeps them through
catch-up frames and hidden tabs (`keepsState`), the game screen's pre-entry buffer (`keepEarly`) and the render engine's
event queue (`render/interp.js isCosmeticEvent`) too — or, for a view built mid-battle, UnitInfo `form`, which `render/app/info.js renderInfo` passes to the view; a
`change` clip plays once first, an `end` clip is timed from the fx's `dur` to finish as that state ends, keeping the
current form's death clip until the next form's fx). A blocked or revealed 隐匿 enemy is drawn solid: the sim sends the
stealth bit only while its 隐匿 is on — and 假想敌：骨刺 changes model with that bit, not with an fx (`STEALTH_FORMS`, GitHub
#296, PR #365): the manifest's `*_A` (the three-headed snake) while the bit is on, its `*_B` set (form `revealed`) the
moment it is blocked or revealed, `*_A` again when its 隐匿 is back; no change clip, a running attack, stun or freeze
pose carried over (`render/spine.js syncFormPose`). The forms:
- 掠海漂移体's crawl (`Change`, then `*_02`);
- 假想敌：骨刺 (`*_A` / `*_B`, above);
- 转译基底·α's three forms (`A_Die_B` / `_C` / `_D`, 2 s each, then `B_*` 寻仇者, `C_*` 幽灵, `D_*` 特战术师);
- the 深池逐火 embers (`Die`, then `Idle_2` / `Move_2` / `Die_2`; `Revive` ends as it stands up) and 假想敌：再生's puppet
  (`A_Die`, then `B_*`; `B_Revive`);
- the leaders' 重生: 锏 (`Revive1`, `Revive2` held, `Revive3`, then `B_*`), 扎罗 (`A_revive_1` / `_2` / `_3`, then `B_*`),
  “复仇者” (`Revive_Begin` / `_Loop` / `_End`), 杰斯顿 (`C1_Die`, then `C2_*`);
- 守墓石像 (the statue on `Sleep` [ASSUMED by name], then the flyer's `*_2`).
- the 孤岛风云 prisoners, as their official prefabs' modes: confined on the manifest's grey set, `warning` (mode R, the
  warning before the last confined attack) on the blinking orange set, `liberty` (【解放】) on the red set — 普通囚犯 /
  老练囚犯 `Idle3` → `Idle2` → `Idle`, 强壮囚犯 `Idle` → `Idle2` → `Idle3`, 拳师囚犯 / 重犯 / 传奇重犯 `*_grey` → `*_orange` →
  `*_red` (Move / Attack / Die alike; no change clip).
- the 傀儡师 operators' <替身> (form `doll` of the sim's 'substitute' / 'swap' / 'dollEnd' fx, DESIGN §22.11; the `*_B`
  clips draw the 替身's own slots and hide the 本体's): 归溟幽灵鲨 `Start_B` (it fades in), `Idle_B`, `Die_B` over its last
  second (it breaks apart and fades), `Die_B_2` when it is knocked out (it collapses), and the 本体 back on `Start_2` (a
  form's `leave` clip); 风丸 `Start_B`, `Idle_B` / `Attack_B` / `Die_B`, the 本体 back on `Start`. Facing up, 归溟幽灵鲨's
  Back skeleton has only `Idle_B` and `Start_2`, 风丸's `Start_B`, `Idle_B` and `Attack_B`: the missing clips are skipped.
  Neither Back skeleton has the 替身's death clip, so a 替身 knocked out lies on the Front model (like every knocked-out
  operator facing up, DESIGN §22.1) with its `Die_B_2` / `Die_B`: the view keeps the form it died in for that model and
  for one rebuilt while it lies down, although the sim resets the form right after the knock-out.

Not mapped (clip names ambiguous): “自在”, “巨大的丑东西”, 主角阵营角色 and “余音” (`*_A` / `*_B`: which of its two forms is A
is not known) keep their manifest clips.

Other renderer rules from research 07 §5.4–5.5:
- **Choosing the model:** Front when the unit faces right or down; Front mirrored when facing left; Back when facing up — while it stands: a dead or knocked-out operator falls and lies with the Front model unless its Back skeleton has a Die clip of its own (131 of the 135 have none; DESIGN §22.1, GitHub issue #25).
- **Attack speed:** set the attack `timeScale` to `duration / attackInterval`.
- **Model size:** every skeleton is drawn at one `UNIT.modelScale` (render/style.js, 320 skeleton units per tile), which stands for the official standard. The official client also scales each enemy model in its battle prefab: the Graphic / FaceSwitcher / Spine transforms multiply to 0.27 for most enemies and for the operators' battle skins, but not for all of them. For example, 威龙 is 0.16, 妖怪 0.20 and 青铜镜 0.6. The skeletons themselves carry no such scale, because every enemy SkeletonDataAsset uses 0.01. So an enemy is drawn × data/enemies.json `modelScale` (its prefab's product ÷ 0.27, see docs/DATA.md; user playtest #6: 威龙 used to be drawn 1.35× a 妖怪 instead of 1.08×), and its HP bar sits on that model: at its setup-pose bounds' height × the same factors, or, for a skeleton without bounds, at the chibi headroom × `modelScale` (bosses 2.2 tiles). `tools/local-extract/enemy_scales.py` reads the products from a local client, and `tools/build-data.mjs MODEL_SCALES` keeps them. Two prefab quirks on top (PR #211 by @xcdoge; the owner's decision of 2026-10-06; docs/research/12 §3.1): the two 帝国炮火先兆者 are stretched vertically (`modelScaleY` 1.263: their Graphic scale is (0.19, 0.24, 0.24)) and 木制瑞印 is mirrored (`mirrorX`: a negative Graphic X scale) — `tools/local-extract/enemy_model_offsets.py` reads them, `tools/build-data.mjs MODEL_STRETCH_Y` / `MIRRORED_PREFABS` keep them.
- **Flying units** hover `FLY_HOVER` = 1.3 tiles up (render/units.js; the client's single fly offset 0.35 in its character space, whose unit is the standard prefab scale 0.27 — docs/research/12) — an enemy flyer above the road whatever tile it crosses (a high-ground or forbidden block under it is no step, GitHub #277), an operator or summon above its tile: the body, its HP bar, damage numbers and hits ride the lift, the shadow stays on the ground tile (the block top under an enemy flyer crossing one), on the 2D and the 3D board alike (one camera drives both).
- **Enemy aliases:** `enemies[id].spineAliasOf` means the model belongs to another enemy. Two cases:  - `_2` variants whose official prefab is the base one (鸭爵, 高普尼克, 流泪小子, 圆仔, 假想敌：胄, 假想敌：铳): the base model, as in the game.
  - an enemy whose own model no dump carries: 灼热源石虫 / 炽焰源石虫 (`enemy_1305_mhslim` / `_2`) use the plain 源石虫 on
    the web (`plan.mjs ENEMY_SPINE_ALIAS`). The reason is upstream: isHarryh/Ark-Models *indexes* `1305_mhslim` /
    `1305_mhslim_2` but with an **empty `assetList`** — registered, never uploaded — so `arkModel()` finds no files for
    them and the alias chain drops to `enemy_1007_slime`, a different enemy rather than a variant of it, which is why
    the renderer tints that alias toward the slug's own colours. Their official skeletons only exist in the client's
    enemy art bundles (`refs/arts/enm_art_*.ab`); the *mobile* build also ships them as
    `enemy_spine/<enemyId>/<enemyId>.{skel,atlas,png}` (straight-alpha pages: no `pma: true` line), but its only public
    mirror is a community wiki rather than a GitHub dump, so it is deliberately **not** an asset source — a third-party
    site is not added to `sources.mjs` for two models, and the tinted alias stays the web model until a GitHub dump
    carries them. The same official model from the local client is the optional **overlay**,
    `enemies[id].spineLocal` = `{ group, skel, atlas, textures, pma, anims, animations, events, hits, bounds }` (file
    names in the `data/local-assets.json` group `spine/enemy/{enemyId}`; the rest as a `spine` entry):
    - `tools/local-extract/extract.py` writes the model to `public/assets/local/spine/enemy/{enemyId}/` (page textures
      with their `[alpha]` texture merged in: premultiplied RGB + A like Ark-Models; the atlas gets `size:` and
      `pma: true`) and lists its files in `data/local-assets.json`.
    - The metadata comes from the committed `tools/assets/local-enemy-spines.json` (`fetch-assets --local-spines`
      parses the extracted models into it), never from the disk: `data/assets.json` is byte-identical with or without
      the extraction, it has no `/assets/local/` URL, and setup / doctor / the manifest tests never miss these files.
    - **The fork's own wave enemies** (`docs/research/16-extra-enemies.json`, 0.19.17) go through the same channel:
      their ids are appended to `extract.py`'s `ENEMY_SPINES`, `--local-spines` records them in the same metadata file,
      and their manifest entries carry only `spineLocal` (no web `spine`, no `spineAliasOf` — the alias chain would
      otherwise hand them an unrelated skeleton). `build-data` reads `attackAnim` off `spineLocal` for them
      (`enemyAttackAnim`), which is why a fresh batch needs the two-pass build: build → extract → `--local-spines` →
      build again.
    - **Every `spineLocal` needs its `data/local-assets.json` group** (`spine/enemy/{enemyId}`): the client builds the
      model's URLs by looking the file names up in that manifest (`assets.js localSpineEntry` → `localAssetUrl`), and a
      missing group silently falls back to the web `spine` — which these enemies do not have — so the enemy is **drawn as
      nothing** while it spawns, fights and dies normally. `data/local-assets.json` is machine state (git-ignored) and
      `extract.py --only`-style runs rewrite the groups a run touched, so a one-off extraction script that writes the
      whole file can drop the groups of earlier batches (2026-10-24: batch 1's 21 groups were replaced by batch 2's 6 →
      业主「新的怪刷新了还是看不见」). Repair and guard:
      `node tools/local-extract/rebuild-enemy-groups.mjs` (rebuild from the models on disk, other groups untouched) and
      `--check` (exit 1 on a gap; also pinned by `test/content/extra-enemies.test.js` when the manifest exists). Run the
      `--check` before packaging a release — the models travel in the bundle, the manifest does not.
    - The client (`assets.js spineEntry`, with `assets.local()`, which `createFieldView` awaits with the manifest) draws
      the official model when the local manifest lists every file of it; otherwise, or when it fails to load
      (`UnitView`: the entry's `fallback`), the web alias, tinted toward the slug's own lava colours
      (`render/units.js ALIAS_TINT`: 灼热 orange, 炽焰 red-orange; research 07 §5.6 "a hue shift", [ASSUMED] look) so a
      source install without the extraction still tells them from the plain 源石虫. A release bundle carries the
      models only when it is zipped from a checkout where the extraction ran with the `spine/enemy` job (an extraction
      made with 0.1.0 lacks it: `node tools/setup.mjs --local` again, then check that `data/local-assets.json` lists
      `spine/enemy/enemy_1305_mhslim` and `spine/enemy/enemy_1305_mhslim_2`).
    User feedback after 0.1.0 (D3: "所有特殊源石虫的模型全表现为普通源石虫"): the ELEMENT faction spawns up to ten of them a
    round. A 2026-10-03 audit of every enemy of `data/enemies.json` (249) against the client's battle prefabs (the
    skeleton each prefab's Spine renderer draws) found no other enemy drawn with another enemy's model; 伊利昂的木驮兽
    (`enemy_10159_mntrjn`) starts on its `Full` skin (five passengers) in the game and is drawn with the `default` one.
- **Token models from the local client** (0.2.0): no dump carries the battle Spine of most 自选 summons (fetch-assets:
  "missing skel"), nor of 凯瑟琳's 爬行号·防护单元 and 凛御银灰's 风雪之眼, so they were drawn as the avatar diamond. The
  local client has them in its battle token packs (`pkgrps/btl_pfb_tokens_*.ab`, the Windows build carries all of them;
  the iOS build lacks `btl_pfb_tokens_0` and has ASTC pages), the same overlay as the enemies above:
  - `tools/local-extract/extract.py TOKEN_SPINES` (40 ids; `--only spine/token`) reads each token's battle prefab
    (`dyn/battle/prefabs/[uc]tokens/<id>.prefab`), takes the skeleton of its Front renderer — a directional token has
    Front / Back (/ Down) renderers, each with its own skeleton of the same name; the web tokens use Front too — and
    writes it to `public/assets/local/spine/token/{tokenId}/` like an enemy model (skeleton, sized `pma: true` atlas,
    premultiplied pages: the older tokens' `[alpha]` texture merged in, the newer RGBA pages kept with their own alpha).
  - `tokens[id].spineLocal` = `{ group: 'spine/token/{tokenId}', skel, atlas, textures, pma, anims, … }` from the
    committed `tools/assets/local-token-spines.json` (`fetch-assets --local-spines`), never from the disk;
    `assets.js spineEntry` draws the model when `data/local-assets.json` lists every file of it, else (or when it fails
    to load) the avatar diamond as before. The models are drawn like the web tokens: one `UNIT.modelScale`, no
    per-prefab factor (the official prefabs scale most tokens by the standard 0.27; W's 此面向敌 0.4, 令's “清平” 0.25 and
    “弦惊” 0.3, 傀影's 镜中虚影 0.26, 风雪之眼 and 淬羽赫默's 夜灯 0.25 — like the web tokens' 医疗探机 / 诅咒娃娃 0.4 and
    香槟炸弹 0.25).
  - Clip names the resolver cannot read are mapped in `tools/assets/spine.mjs LOCAL_SPINE_ROLES`: 电弧's 戴乌
    (`C_Skill1_*`, beside a 0 s `C_Default` pose), 酒神's 本能的召唤 (`Loop` / `End`) and 白铁's 多功能平台 (`End` as it
    goes) [ASSUMED: by the clip names], and 凯尔希·思衡托's 战术锚点, whose Start / Idle / Die clips hide its only
    attachment: it stays on its `Default` pose (a white anchor mark) [ASSUMED].
  - Not extracted: the tokens whose prefab draws nothing (an `EmptyAnimator` instead of a Spine renderer; no avatar in
    either install's asset index either): 乌尔比安's 从不混淆的方向, 圣聆初雪's 保护目标（冻结状态）, 酒神's 迷狂牢笼, 贝洛内's
    牵绊 and 予愿安洁莉娜's “一会儿见！” — the last three keep the token fallback picture (`tokenAvatarUrl`: no avatar, no
    owner in the manifest → the 召唤物 battle-card icon).

### Other fallbacks

- **Emotes and 玩法说明 pages** (`public/js/data.js artUrls / nextArtUrl`, `ui/guide.js guideStage`): the local-client picture (`data/local-assets.json`) first, then the mirror copy (`ui['emoticon/…']`, `ui['guide/…']`), each tried in turn when one fails to load; when none is left — none listed, or every copy failed (for example data/assets.json lists the downloaded pages but the files are not on disk yet: a `git pull` and restart without setup) — the neutral emote glyph, and for a page the official tips text (`config.tips`). The rest of the local-client art (the 3D board, the official HUD sprites, module type icons, the two enemy models and the 40 token models above) is not downloaded: the client looks it up in `data/local-assets.json` only (most of the HUD sprites are on the mirror too, DESIGN §22.5); docs/DEPLOY.md §6 lists what falls back without it.
- **Tokens:**
  - Without an avatar, use `chars[owner].avatar` with a 召唤物 badge, or `prof.battlecard.token` — except 圣聆初雪's 保护目标（冻结状态） (PRTS 无头像; the frozen gate), drawn as a procedural ice diamond (`render/units.js ICE_TOKENS`).
  - Without a Spine (and without its local-client model, "Token models from the local client"), draw the avatar sprite with a bob tween.
  - `spineVariant` names the skin-variant model that stands in for the missing default model.
- **Enemies without a spine** (for example `enemy_9016_acstmr`): draw `icon` in a diamond. Enemies with no manifest entry at all (`enemy_5601_entlec` 心烛): draw a procedural glyph.
- **Battle effects** (projectiles per kind, hit sparks and slashes, skill bursts and auras, 蕾缪安's lock reticles and shells, 回环射手 boomerangs — DESIGN §17.3) are procedural by default: the FX atlas is drawn at run time (`public/js/render/textures.js`), so they need no downloaded or local art. Since 0.3.0 the official battle effects can be extracted from the local client (`tools/local-extract/extract.py --only fx --fx-set used`, opt-in; the files under `public/assets/local/fx/` with their own file list `data/local-fx.json`, DESIGN §35). When the served list names effects, 设置「官方特效」 appears and the 3D board draws them in WebGL2 (`public/js/render/vfx/`, DESIGN §9 "Official battle effects"): normal attacks' casts, projectiles and hits (a multi-hit attack's hit groups, an enemy's blow on a blocker), heals, status loops, deaths and deploys, the operators' and summons' skills, passive ones included (their start, loop, end, ready and range effects, the skill attacks' casts, hit groups and projectiles, the buffs on their targets), the enemies' skills (the sim names each use), the units' talents and abilities (deploy, passive, toggled and 重生 effects) and 深靛's stored energies. They come from the server's files, so every player of that server sees them, whatever client they have. Effects the battle gives no moment for (a buff template's cast at an event the client never sees), a unit the effects' index does not list, the 2D and simplified boards, a browser without WebGL2 and an install without the files keep the procedural effects; a missing texture or mesh leaves that part of an effect undrawn. The older sprites of `battle/[pack]common.ab` (`projectile_arrow(_new)`, `projectile_crossbow(_new)`, `projectile_yuki`, `img_fx_light_01/02`, `trail_11`) are still not extracted: the sim's `arrow` also covers gun snipers.
- **Spine memory** (`public/js/assets.js`): skeletons are refcounted in an LRU with an idle budget (`SPINE_IDLE_BYTES`, 48 MB) and a 15 s grace; eviction runs `SPINE_EVICT_DELAY_MS` (1 s) after a release, the "no scene on screen" budget (0 bytes) applies after `SPINE_QUIET_DELAY_MS` (3 s) with nothing referenced, and a skeleton whose unload is still in flight is never handed out again — a new load waits for the unload (DESIGN §17.1; it used to leave operators invisible after a battle → prep switch).

### Looking up `data/chess.json` asset ids

`data/chess.json` stores asset **ids** in `chess[*].assets` (docs/DATA.md). They map onto this manifest as follows (checked for all 258 chess):

| `assets` field | Example id | Manifest URL |
|---|---|---|
| `avatar` | `char_498_inside` / `char_498_inside_2` | `chars[id].avatar` / `chars[id minus "_2"].avatarE2` |
| `portrait` | `char_498_inside_1` / `char_498_inside_2` | `chars[id minus "_1"].portrait` / `chars[id minus "_2"].portraitE2` |
| `spine` | `char_498_inside` | `chars[id].spine.front` (and `.back`) |
| `skillIcon` | `skchr_inside_2` | `skills[id]` (the id is the skill's `iconId`) |
| `subProfIcon` | `sub_fastshot_icon` | `prof.sub[id minus "sub_" and "_icon"]` |
- **Missing unit SFX:** use `audio.sfx.battle.enemyHit` or a WebAudio blip (research 07 §6.4).
- **Bond icons:** if the real glyph ever fails, the stored file is the nation camp logo.

## 本机素材清单 `data/local-assets.json`：漏一个 group 会静默退回兜底

这一节讲的是**每台机器**的那份清单，不是发给大家的 `data/assets.json`。代码：`tools/local-assets-groups.mjs`（判据）、
`tools/asset-pack-doctor.mjs check-groups`（体检入口）、`tools/local-extract/extract.py`（写出清单）、
`test/assets/manifest-groups.test.js`（判据的测试）。

### 它是什么

客户端所有「本机素材」—— 干员/敌人的 spine 模型、战场 3D 场景、协议源石的阶位图与装备图标、首页图标与主题、
玩法说明页、模块类型图标、召唤物 token —— 的 URL 都从 `data/local-assets.json` 里查：`public/js/data.js` 的
`localAsset(group, name)` 读 `data.get('local').groups[group][name].path`，查不到就 **返回 null**。

这份清单**是这台机器的状态**，不是仓库里的生成物：它 git-ignored，由本机的 `tools/local-extract/extract.py`
从本机客户端里抽出来写出（`--only` 那次只替换它自己那几个 group，其余原样保留）。所以它会漂 —— 重新提取一次、
手动删一批、从别的机器拷一份旧的过来、或者一次只跑了一部分 job，都会让它和磁盘上的 `public/assets/local/` 对不上。
**这不是一次性的意外**：0.19.24 出过一次同类事故（阿里云 `admin` 家目录里还留着那一刻的备份
`backup-b-local-assets.json.01924-bad`：1853 条 / 130 group，2026-10-25），当时靠手工拷回好清单修好；0.19.36 又
来了一次（1803 条 / 130 group，线上旧版 0.19.35 是 1955 条 / 153 group，少 23 个 group）。

### 漏 group 的表现：客户端不报错，只是画别的东西

`localAsset()` 拿不到就返回 null，**每个调用方都退回兜底**：协议源石卡片退回去画「战/共/均」首字、装备图标退回
画形状、战场 3D 场景退回金属棋盘、自定义干员立绘退回占位图、首页主题退回纯色。没有报错、没有日志、测试也不会红
—— 因为文件、目录、服务器上的静态文件全都在，只是**清单里没登记**，客户端就当成这台服务器没有那份素材。

0.19.36 发出去的那份清单少了 23 个 group：`hextech/tier`、`hextech/item`、`hextech/audio`、`char/char_4182_oblvns`、
`char/char_4217_makoto`、`char/char_9002_yana`、`scene/act1autochess_m01..m07`、`scene/act2autochess_m01..m04`、
`scene/tex`、`ui/homeicon`、`ui/hometheme`、`spine/enemy/enemy_10109_mjcgst`、`spine/enemy/enemy_1130_infstr`。这些目录
和文件在两台服务器与本机的 `public/assets/local/` 下**全都还在**，正是这一节开头说的「客户端当成没有」。

### 体检怎么跑

```bash
node tools/asset-pack-doctor.mjs check-groups              # 看这个 checkout
node tools/asset-pack-doctor.mjs check-groups --root <dir> # 看别的 checkout
node tools/asset-pack-doctor.mjs check-groups --json       # 给发版脚本用
```

判据只有一条：**磁盘上「直接含文件」的目录就是一个 group**，`groups` 必须把它列上。

- group 名 = 目录相对 `public/assets/local/` 的路径：`guide`、`scene/tex`、`ui/homeicon`、`hextech/tier`、
  `spine/enemy/enemy_10004_trdiam`、`char/char_4182_oblvns`。所以一层（`guide`）、两层（`scene/tex`）、
  三层（`spine/enemy/<id>`）都认。
- 只装子目录的中间层不是 group（`spine/`、`spine/enemy/`、`char/`），已经是一个 group 的目录也不再往下走
  （`char/<charId>/spine/front/*.png` 属于 `char/<charId>` 这个 group 的文件）。
- 目录里没有任何文件（空目录、只有子目录）算不存在。

两个方向分开报：**磁盘有、清单没有**是致命项（exit 1，客户端静默退回兜底）；**清单有、磁盘没有**默认只是警告
（清单指向空处，客户端会去取不存在的文件 —— 目录被撤下或这台机器没提取过）。

`check-groups --strict` 把「清单有、磁盘没有」也算失败（exit 1）。开关的用法按场合分：**在服务器上体检请带
`--strict`**（那里 404 就是玩家可见的退回兜底），**在出包工作区/出包机上不要带**（lite 包、只带 `spine/enemy/*`
的发版包本来就不带全套 `public/assets`，带了会误报）。

出包时这道体检自动跑：`npm run package`（全量包与更新包）在 `tools/package.mjs` 的 `plan()` 里对同一个纯函数求值，
有缺口就变成 `PROBLEMS`、出包失败并逐条打印缺的 group。**没有 `public/assets/local/` 的机器**（干净 checkout、CI、
只开服务器的主机）优雅跳过：那里本来就没有本机素材，不该被挡下来。lite 包不带本机素材，也不查。

本机的正例（2026-10-30 修好之后）：`count 1941 / 152 group`，其中 `hextech/tier` 3 条、`hextech/item` 7 条、
`hextech/audio` 2 条、`char/*` 3 个 group、`scene/*` 12 个 group、`ui/homeicon` 2 条、`ui/hometheme` 6 条 ——
`check-groups` 在这台机器上应当一个 group 都不缺。

### `fx` 为什么例外

官方特效（`public/assets/local/fx/`）**有自己的一份清单** `data/local-fx.json`（客户端用
`public/js/assetPack.js mergeLocalManifests` 把两份合起来看，DESIGN §35）。`tools/local-extract/extract.py` 是
**故意**把 `fx` group 从 `data/local-assets.json` 里丢掉的（见 `extract.py` 头部说明和 `fx.py` 的
`FX_GROUPS` / `ran_groups` 注释：一次 fx 跑会把残留的 `fx` / `fx/*` group 一起换掉）。所以
体检必须排除 `fx` 与 `fx/*`，否则每次都是假警报；反过来也**不要**把 `fx` 补进 `data/local-assets.json`。

### 手工登记的 `ui/sfx`：全站按钮点击音效

这一组**不是** `extract.py` 抽出来的，是业主给的 4 个原版（Arkdays）UI 点击音效，所以由人手工登记进本机清单：
`extract.py` 不认识它，`--only <job>` 跑别的 job 也不会动它（那只替换它自己那几个 group），但**从另一台机器拷一份
`data/local-assets.json` 过来**、或照 0.19.36 的办法恢复旧备份，就可能把这 4 条一起丢掉 —— 和别的 group 一样会漂。
`public/js/audio.js` 的 `buttonCueFor` 按控件的角色分成四档（`BUTTON_CUE_FILES`），
`installAudio({ buttonCueUrl })` 用 `localAsset('ui/sfx', 'click-n')` 取 URL，所以**条目名不带扩展名**，
扩展名只在 `path` 里（与 `hextech/audio` 的 `reroll` 同形）：

| 条目 | 文件（`public/assets/local/ui/sfx/`） | 用途 |
| --- | --- | --- |
| `click-n` | `click-n.mp3` | 普通按钮点击 |
| `click-back` | `click-back.mp3` | 返回 / 取消 / 关闭 |
| `click-confirm` | `click-confirm.mp3` | 确认 / 主操作 / 危险操作 |
| `click-tick` | `click-tick.mp3` | 复选框 / 单选 / 开关 |

四份都是 MPEG-1 Layer III、44.1 kHz 立体声 VBR，4.0–15.3 KB、0.26–0.97 秒（`click-tick` 最短，`click-back` 最长）。
来源是 Arkdays Godot 工程 fx 音效表里的 `ui.ON_DEFAULT_BTN_CLICK`、`ui.ON_CANCEL_BTN_CLICK`、`ui.ON_CONFIRM_BTN_CLICK`、
`ui.ON_CHECKBOX_CLICK` 四条。

**为什么走本机清单，而不是 `data/assets.json`**：官方清单是 `tools/fetch-assets.mjs` 从 CDN 取、发给所有人的那一份，
每条都指向一个上游能下载到的地址；这 4 个文件只在这台机器上（业主给的素材，`public/assets/` 整棵 git-ignored）。写进
官方清单等于让下载器去取一个上游不存在的地址 —— 那不是「有素材」，那只是清单里多 4 条取不到的东西，客户端照样
404。同理它们也不进 `tools/assets/plan.mjs`。

**漏登记的表现**：还是静默那一种 —— `localAsset()` 返回 null，`installAudio` 拿不到 URL 就不播，按钮照常可点，只是
**全站没有点击音效**；没有报错、没有日志，除了 `check-groups` 没有测试会红。补登记照下一节做（4 条，`count` +4），
补完 `check-groups` 必须 0 缺口：`ui/sfx` 目录里直接有文件，它就是一个普通 group，漏了会进 `unlisted`（exit 1），
不会被当成「清单有、磁盘没有」那种警告。

### 救援步骤：漏 group 时重新登记，不是重新解包

素材文件通常在 `public/assets/local/<group>/` 下都还在（`du -sh public/assets/local/*` 能看到体量），所以修法是把
**group 条目补回 `data/local-assets.json`**，不是重新跑一遍解包（也不该重打素材）。顺序：

1. 先体检，确认到底是「磁盘有、清单没有」还是「清单有、磁盘没有」：
   `node tools/asset-pack-doctor.mjs check-groups`。
2. 补登记：`node tools/local-extract/rebuild-enemy-groups.mjs` 能重建 `spine/enemy/*` 那一批；其余 group 用
   `node tools/local-extract/extract.py --only <job>`（只替换它自己那几个 group，别的原样保留），或者从一台**已经
   体检通过**的机器的 `data/local-assets.json` 里把缺的 group 条目整个拷过来。
3. 补完再跑一次 `check-groups`，必须 0 缺口。**另外**要确认清单里每一条 `path` 在磁盘上都存在 —— 一个指向空处的
   清单同样不能上线（`server/update.js` 的 `listedArtFiles` 会读它，客户端 `data.js` 的 `localAsset()` 拿不到就
   静默退回画字）。体检的 `--json` 输出里 `dangling` 非空就是这个信号。
4. 不要手写 `fx` 条目（见上一节）。`count` 字段只是给人看的，客户端只读 `groups`。
5. 重新出包，`npm run package` 会在 `plan()` 里再拦一次；`node tools/asset-pack-doctor.mjs check-groups` 在服务器上
   也能跑（它不碰网络）。

## Verification

`node --test test/assets.test.js` covers the pure helpers: the resolver, the atlas normalizer, the format sniffers, WOFF2, audio banks, the plan id sets, the downloader against a fake network, and the self-heal of corrupt skeletons.
When `public/assets` exists, the same file also checks the generated output:
- Every manifest path exists on disk.
- Every pool operator has an avatar, a portrait and a Front model.
- Every atlas has `size:` lines, plus `pma: true` for enemies.
- Every Spine model loads the way the client loads it — the local-client enemy and token models too, when `data/local-assets.json` lists them. That means pixi-spine's atlas reader with real page sizes, where a region outside its page throws, then `SkeletonBinary` with `AtlasAttachmentLoader`, where a missing region throws. Every resolved role is then posed.

`test/feedback1d-models.test.js` (enemies) and `test/local-token-models.test.js` (tokens) check the local-client overlays: the plan, the committed metadata, the manifest without `/assets/local/` URLs, the client's choice of model; `test/local-extract.test.js` the extractor's job table and helpers.

The 2026-09-27 verification pass also checked:
- **PNG:** all 2,211 PNGs pass a full CRC and inflate check.
- **Audio:** all 467 MP3s decode with ffmpeg without errors.
- **Browser:** headless Chrome loads and animates all 529 Spine models with the vendored PixiJS 7.4.2 and pixi-spine 4.0.6, with no console errors. Chrome's font sanitizer also accepts the three WOFF2 files.
- **Official data:** 771 provenance checks against the official data (`activity_table`, `skill_table`, `models_data.json`) all match: avatars, portraits, E2 art, bond, band and item icons, and enemy skeleton files.

## Licensing and credits

The project's code is GPL-3.0-or-later (`LICENSE`); none of the items below is covered by it. Details: `NOTICE.md` (scope, non-commercial terms) and `THIRD-PARTY-NOTICES.md` (libraries, fonts, licence texts).

- **Game assets.** All images, Spine models, audio and game data are © **Hypergryph (上海鹰角网络)**. The overseas publisher is **Yostar**.
  - This is an **unofficial, non-commercial fan project**: no ads, donations or paywall.
  - Assets are fetched from public community dumps at install time and are not redistributed in this repository. The plug-and-play bundle attached to a GitHub release does carry them (with the local-client art) under the same non-commercial terms, with `NOTICE.md` inside.
  - Assets will be removed on request from the rights holders.
  - The client must show a credits screen: "Arknights © Hypergryph / Yostar. This is an unofficial fan project; all game assets belong to their owners."
- **Asset dumps and tools.** Credit to:
  - [yuanyan3060/ArknightsGameResource](https://github.com/yuanyan3060/ArknightsGameResource)
  - [fexli/ArknightsResource](https://github.com/fexli/ArknightsResource) (ArkResourceAutoUpdateBot)
  - [isHarryh/Ark-Models](https://github.com/isHarryh/Ark-Models) (ArkUnpacker). Not for commercial use.
  - [ArknightsAssets/ArknightsAssets2](https://github.com/ArknightsAssets/ArknightsAssets2) (ArknightsStudio)
  - [Kengxxiao/ArknightsGameData](https://github.com/Kengxxiao/ArknightsGameData)
- **Spine runtime.** pixi-spine is MIT-licensed. It embeds Spine Runtime code under the [Spine Runtimes License](http://esotericsoftware.com/spine-runtimes-license), which formally expects a Spine Editor licence. This is commonly tolerated for non-commercial fan tools, and the Spine Runtimes License must be credited (`THIRD-PARTY-NOTICES.md`). The project's GPL carries an additional permission (section 7) to combine it with the Spine Runtimes (`NOTICE.md`).
- **Fonts.**
  - **Bender:** © Jovanny Lemonad (Oleg Zhuravlev, Ivan Gladkikh). Free for personal and commercial use.
  - **Novecento Wide:** © Jan Tonellato / Synthview. Free licence.
  - Both are mirrored from TimWangZi/The-font-of-Arknights.
  - Noto Sans SC and Noto Serif SC (SIL OFL) are loaded from Google Fonts, not self-hosted.

### Skill attack banks (0.2.3, PR #410)

`pickModeAttacks` / `pickModeHits` select a uniform d/h/s bank from the official audio table (attack/combat abilities
only). A skill's activation sound supplies its mode letter; without one, d/h/s = slots 1/2/3 is [ASSUMED]. Competing
banks prefer START over ON, then plain/numeric order; this is a deterministic approximation, not proof of every
operator's runtime ability graph. Mixed-letter banks are skipped. Preserve `mixOf` for each selected bank separately;
`attacks`/`hits` and `attackMix`/`hitMix` use matching skill keys. Regenerate the current manifest instead of importing
an older PR's full JSON, preserving JP voices and current operators. See DESIGN §28.17.

The 40th local token model is the original champagne bomb (`token_10031_swire2_gdtrap`, §31.5), extracted from the official `btl_pfb_tokens_0.ab` through `TOKEN_SPINES`. Its web fallback is retained. Failed board-pack/image requests can retry after connectivity/visibility recovers; a failed three.js module gets at most two fresh-URL retries per page because browser module failures are cached. Successful resources remain cached.
