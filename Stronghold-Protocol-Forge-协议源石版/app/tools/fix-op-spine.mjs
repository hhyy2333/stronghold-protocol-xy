#!/usr/bin/env node
// tools/fix-op-spine.mjs — 从本机客户端解包里挑出**战斗形态**的骨架，装进 public/assets/spine/op/<id>/{front,back}，
// 并重建 data/assets.json 里这几条 chars 的 spine 条目。
//
// 为什么需要（2026-11-14 业主「新干员云迹灰喉那些攻击动画全丢了」）：
// 解包目录 chararts/<charId>/spine/ 下同时躺着**基建形态**（build_char_<id>，动作只有 Default / Interact / Move /
// Relax / Sit / Sleep）与**战斗形态**（char_<id>，含 Attack / Idle / Die / Skill_*）。这两具同名同图集名，
// 只按「有 skel+atlas+png」挑会挑中基建那具 —— 装进去的角色站着不攻击，manifest 里 attack 退化成
// `{ loop: 'Default', via: 'idle' }`（Default 时长 0 秒），于是「攻击动画全丢」。
//
// 判据（在 142 名已正确的干员上交叉验证，145/151 命中，不符的正是本条要修的 4 个）：
//   front = 含 Die 的候选里动画最多的一具；back = 不含 Die 的候选里动画最多的一具。
// 不猜：候选里没有含 Die 的就报错退出，让调用者自己看。
//
// 用法：  node tools/fix-op-spine.mjs <charId> [<charId> …] [--extract <chararts 目录>] [--dry-run]
import { readFileSync, writeFileSync, renameSync, existsSync, readdirSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atlasInfo, normalizeAtlas } from './assets/atlas.mjs';
import { parseSkel } from './assets/skel.mjs';
import { pngSize } from './assets/formats.mjs';
import { resolveRoles } from './assets/anim-roles.mjs';
import { applyRoleFix, PREFAB_SPINE_ROLES } from './assets/spine.mjs';
import { contentHash } from './assets/manifest.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = join(ROOT, 'data', 'assets.json');

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const ei = argv.indexOf('--extract');
const extractDir = ei >= 0 ? argv[ei + 1] : process.env.SP_EXTRACT_CHARARTS || null;
const ids = argv.filter((a, i) => !a.startsWith('--') && !(ei >= 0 && i === ei + 1));
if (!ids.length) { console.error('用法: node tools/fix-op-spine.mjs <charId> … [--extract <chararts 目录>] [--dry-run]'); process.exit(2); }
if (!extractDir) { console.error('缺 --extract（chararts 目录）：…/characters/by_bundle/chararts'); process.exit(2); }

/** 递归找 .skel。 */
function walkSkel(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walkSkel(p, out);
    else if (e.name.endsWith('.skel') && existsSync(p.replace(/\.skel$/, '.atlas'))) out.push(p);
  }
  return out;
}
function probe(skel) {
  const stem = skel.replace(/\.skel$/, '');
  try {
    const info = atlasInfo(readFileSync(stem + '.atlas', 'utf8'));
    const sk = parseSkel(readFileSync(skel), info.regions);
    return { skel, stem, info, sk };
  } catch { return null; }
}
const best = (a) => a.slice().sort((x, y) => y.sk.animations.length - x.sk.animations.length)[0];

const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
const chess = JSON.parse(readFileSync(join(ROOT, 'data', 'chess.json'), 'utf8'));
const skillIdx = new Map();
for (const c of Object.values(chess)) {
  if (!c) continue;
  const base = String(c.assets?.avatar || c.charId || '').replace(/_2$/, '');
  if (!base) continue;
  const set = skillIdx.get(base) || new Set([0]);
  for (const sk of c.skills || []) if (sk && Number.isInteger(sk.index) && sk.index >= 0) set.add(sk.index);
  skillIdx.set(base, set);
}

let changed = 0;
for (const id of ids) {
  const all = walkSkel(join(extractDir, id, 'spine')).map(probe).filter(Boolean);
  if (!all.length) { console.error(`${id}: 解包里没有候选骨架`); process.exit(1); }
  // 基建形态（build_char_<id>：Default / Interact / Move / Relax / Sit / Sleep）永远不是战斗骨架，
  // 先整类排除；只剩它时才算异常。这一步是必须的 —— 它在「不含 Die」的候选里动辄是动画最多的那一具
  // （灰喉/承曦格雷伊的 back 就会因此装成基建，站着不攻击）。
  // 目录名带 pathId 前缀（<pathId>_build_char_<id>_SkeletonData），所以按「段名含 build_」判，不按开头判。
  const cands = all.filter((x) => !/(?:^|_)build_/i.test(basename(dirname(x.skel))));
  if (!cands.length) { console.error(`${id}: 只有基建形态骨架（${all.map((c) => basename(dirname(c.skel))).join(', ')}），拒绝装`); process.exit(1); }
  const withDie = cands.filter((x) => x.sk.animations.includes('Die'));
  const noDie = cands.filter((x) => !x.sk.animations.includes('Die'));
  if (!withDie.length) { console.error(`${id}: 没有含 Die 的战斗骨架，拒绝猜（候选: ${cands.map((c) => basename(dirname(c.skel))).join(', ')}）`); process.exit(1); }
  const front = best(withDie);
  const back = noDie.length ? best(noDie) : null;
  console.log(`${id}: front=${basename(dirname(front.skel))} (${front.sk.animations.length} anims) back=${back ? basename(dirname(back.skel)) + ' (' + back.sk.animations.length + ' anims)' : '—'}`);
  const spine = {};
  for (const [side, pick] of [['front', front], ['back', back]]) {
    if (!pick) continue;
    const dir = 'assets/spine/op/' + id + '/' + side + '/';
    const dstAbs = join(ROOT, 'public', dir);
    if (!dryRun) {
      mkdirSync(dstAbs, { recursive: true });
      // 文件名统一成 <charId>.<ext>：客户端按 id 拼路径，atlas 里的页面名保持原样
      const srcDir = dirname(pick.skel);
      copyFileSync(pick.skel, join(dstAbs, id + '.skel'));
      copyFileSync(pick.stem + '.atlas', join(dstAbs, id + '.atlas'));
      for (const pg of pick.info.pages) if (existsSync(join(srcDir, pg))) copyFileSync(join(srcDir, pg), join(dstAbs, pg));
    }
    // 与 asset-aliases.mjs collectCharEntries 同一条解析：atlas 定尺寸 → parseSkel → resolveRoles + PREFAB_SPINE_ROLES
    const text = readFileSync(pick.stem + '.atlas', 'utf8');
    const sizes = new Map();
    for (const page of atlasInfo(text).pages) {
      const pp = join(dirname(pick.skel), page);
      const sz = existsSync(pp) ? pngSize(readFileSync(pp)) : null;
      if (!sz) { console.error(`${id}/${side}: 页面 ${page} 缺失或不是 PNG`); process.exit(1); }
      sizes.set(page, sz);
    }
    const norm = normalizeAtlas(text, { pageSize: (p) => sizes.get(p) || null });
    const info = atlasInfo(norm.text);
    const idxs = [...(skillIdx.get(id) || [0])].sort((a, b) => a - b);
    const fixed = applyRoleFix(resolveRoles(pick.sk.animations, { skillIndices: idxs, numberedSkills: false, durations: pick.sk.durations }), PREFAB_SPINE_ROLES[id], pick.sk.durations);
    spine[side] = {
      skel: '/' + dir + id + '.skel', atlas: '/' + dir + id + '.atlas',
      textures: info.pages.map((p) => '/' + dir + p), pma: false,
      anims: fixed.roles, animations: pick.sk.durations, events: pick.sk.events, hits: pick.sk.hits, bounds: pick.sk.bounds,
    };
  }
  // 装完再验一次：这具骨架的 attack 必须真的是一段非零时长的攻击动作，否则就是挑错了候选。
  const at = spine.front.anims.attack;
  const loopDur = at ? spine.front.animations[at.loop] : undefined;
  if (!at || at.via === 'idle' || !(loopDur > 0)) {
    console.error(`${id}: 解析出来的 attack 仍不是攻击动作（${JSON.stringify(at)}，时长 ${loopDur}）—— 候选挑错了，停下`);
    process.exit(1);
  }
  manifest.chars[id] = { ...(manifest.chars[id] || {}), spine };
  changed++;
}

if (changed) {
  const { version: _v, hash: _h, generator: _g, stats: _s, ...body } = manifest;
  manifest.hash = contentHash(body);
  if (!dryRun) { const tmp = MANIFEST + '.tmp'; writeFileSync(tmp, JSON.stringify(manifest)); renameSync(tmp, MANIFEST); }
  console.log(`${dryRun ? '[dry-run] ' : ''}重写 ${changed} 条 chars，manifest hash=${manifest.hash}`);
}
