#!/usr/bin/env node
// tools/local-extract/extract-act3-scenes.mjs — 已停用（业主 2026-11-12 决定，见下方原因）。
//
// 为什么停用：act3 的战场材质**不在客户端 AB 包里**。场景包
// （scenes/activities/act3autochess/level_act3autochess_mXX.ab）的 MeshFilter.m_Mesh 与
// MeshRenderer.m_Materials 都是 PathID 0（空引用），它声明依赖的三个 cab
// （cab-658d74aa… / cab-91cea445… / cab-bb309194…）扫遍全部 AB 包都找不到 —— 它们是 Unity 运行时
// 按 GUID 组装的 sharedAssets。几何能拿到（battle/prefabs/…/sub_0N.ab 的 197–268 个 Mesh），
// 但材质拿不到，导出的场景只能套一层猜测的中性材质：格面没有棋盘格纹，观感是零散的棕色碎块，
// 比退回程序化金属地块更糟。
//
// 所以 act3 的四张图（m01/m02/m03/m12）退回**程序化棋盘**：不生成 scene 包，data/local-assets.json
// 里也不登记 scene/<id>，客户端的 loadScenePack 找不到就自动画金属地块（render/app.js useOfficialScene）。
//
// 如果将来拿到带材质的客户端版本，把下面 ENABLED 改成 true 即可恢复本脚本。
// tools/local-extract/extract-act3-scenes.mjs — 从解包的 act3 三段子关卡生成 Forge 的 scene.json / scene.bin
//
// 为什么需要这个而不是直接用 scenes.py：act3 把一张战场拆成三个子关卡 AB 包（sub_01 普通 / sub_02 联防 / sub_03 首领），
// 每个包里的 Mesh 都是 m_IsReadable = false 且顶点在 m_StreamData 外部流里，UnityPy 读不出来。解包工具已经把顶点
// 导出成 .obj（v / vt / vn / f 齐全），并且 objects.jsonl 保留了每块 mesh 的 Transform 父级链（含 S_outworld 的
// scale 0.01）。所以这里走「obj 顶点 + Transform 世界矩阵」这条路。
//
// 输出与 scenes.py 同构：<out>/scene/<stageId>/{scene.json, scene.bin, lm*.png}
// chunks 的 group 按段归属打：regimen:normal / regimen:unite / regimen:boss，运行时由 BoardScene 的
// sceneGroupVisible 按矩形决定画哪一段（scene.js:407）。
//
// 用法：node tools/local-extract/extract-act3-scenes.mjs [--decoded <dir>] [--out <dir>] [--stage m01,m02,...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 停用开关：true 才真正提取（见文件头）。 */
const ENABLED = false;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const argOf = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };

const DECODED = argOf('--decoded', 'C:/Users/hhyyl/Downloads/01_游戏项目/Stronghold-Protocol-v0.2.1/卫戍协议规程_完整解包/卫戍协议规程_本机客户端/resources/decoded');
const OUT = argOf('--out', path.join(ROOT, 'public', 'assets', 'local', 'scene'));
const only = (argOf('--stage', '') || '').split(',').map((s) => s.trim()).filter(Boolean);

/** sub 段 → (field, offset)。offset 来自 r3 stage.scene.parts（行、列），把该段贴到 19×21 的棋盘空间。 */
// 三段各自是**局部坐标**（网格从第 0 行起），必须按下列 offset 贴到 19×21 的棋盘上。
//
// 依据是 stages.json 里 rows 的实际布局（十张图里九张完全一致，m05 是连续全图特例）：
//   第 0–5 行   boss 段（sub_03 的第 0 行起）           offset = [0, 0]
//   第 6 行     全 X 分隔
//   第 7–12 行  normal 段（sub_01 的第 0 行起，6 行）    offset = [7, 0]
//   第 13 行    全 X 分隔
//   第 14–18 行 unite 段（sub_02 的第 0 行起，5 行）     offset = [14, 0]
//
// 注意 r3 的 scene.parts 把 normal 与 unite 都写成 offset [7,0]，那是**错的** —— 两家都从第 0 行起，
// 照抄会让联防段压在普通段上（第 7–11 行双份几何）。这里按 rows 的实际布局给 unite 用 14。
const PARTS = [
  { field: 'boss', suf: 'sub_03', offset: [0, 0] },
  { field: 'normal', suf: 'sub_01', offset: [7, 0] },
  { field: 'unite', suf: 'sub_02', offset: [14, 0] },
];
/**
 * mesh 家族 → act3 材质名。act3 是规程 V3_1（乌萨斯 / 莱塔尼亚主题），场景材质来自解包的
 * arts/maps/map_ltny2 包（tools/local-extract/extract-act3-materials.py 导出 MT_LTNYSchool* 系列）。
 *
 * 为什么按家族名分配而不是读 Material 引用：子关卡 AB 包里 MeshRenderer.m_Materials 的 m_FileID 指向
 * 包外的 cab（CAB-61c5af27…），而那个 cab 不在解包资源里 —— 材质名在数据层已经拿不到。所以按 mesh 的
 * 命名语义分（这是场景作者自己的命名，家族名就是用途）：
 *   S_Ground_* / S_patch        → 地面（主贴图 TX_LTNYSchool_D）
 *   S_playground_gird / patch   → 场内铺装（另一张图集）
 *   S_playground_highgorund     → 高地
 *   含 grass / leaf / plant     → 植被
 *   含 water                    → 水面（StylizedWater 分支）
 *   S_Outworld_* / mountain / pPlane / bkg → 远景背景
 *   其余                          → 通用
 * 一张图只有这几个 draw，代价很低；判错也只是贴图不同，不影响几何与可玩性。
 */
function materialOf(meshName) {
  const n = String(meshName || '');
  // 棋盘格面：S_playground_* / S_Ground_* 是真正铺在格上的那两族
  if (/^s_playground_|^s_ground_/i.test(n)) return 'MT_LTNYSchool';
  if (/water/i.test(n)) return 'MT_church_tower_water';
  if (/grass|leaf|plant|weilan|baijian|fallen/i.test(n)) return 'MT_LTNYSchool_Plants';
  if (/background|pPlane|bkg|mountain/i.test(n)) return 'MT_LTNYSchool_background';
  if (/patch|gird/i.test(n)) return 'MT_LTNYSchool_common';
  return 'MT_LTNYSchool_common';
}

/** 不提取的 act3 地图（老图的重构版，tools/merge-act3.mjs 的 SKIP_STAGES 同一份名单）。 */
const SKIP_STAGES = new Set([
  'act3autochess_m04', 'act3autochess_m05', 'act3autochess_m06',
  'act3autochess_m09', 'act3autochess_m10', 'act3autochess_m11',
]);
const SCENE_VERSION = 1;
/** 棋盘的裁剪外扩（格）：重心落在这个矩形外的三角形整块丢掉。 */
const MARGIN = 2;
const SCENE_TEX_GROUP = 'scene/tex';

/** 解包目录里 sub 包的编号前缀不固定，按目录名找。 */
function findSubDir(stageId, suf) {
  const want = `level_${stageId}_${suf}`;
  const hit = fs.readdirSync(DECODED).find((d) => d.endsWith(want) || d.includes(`/${want}`) || d.endsWith('_' + want));
  if (!hit) return null;
  return path.join(DECODED, hit);
}

// ---- 4x4 仿射矩阵（行主序，3×4）------------------------------------------------------------------------
function trs(p, q, s) {
  const { x, y, z, w } = q || { x: 0, y: 0, z: 0, w: 1 };
  const r = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
  const pv = [p?.x ?? 0, p?.y ?? 0, p?.z ?? 0];
  const sv = [s?.x ?? 1, s?.y ?? 1, s?.z ?? 1];
  return r.map((row, i) => [row[0] * sv[0], row[1] * sv[1], row[2] * sv[2], pv[i]]);
}
const IDENT = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
function mul(a, b) {
  return [0, 1, 2].map((i) => [0, 1, 2, 3].map((j) =>
    a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j] + (j === 3 ? a[i][3] : 0)));
}
const applyM = (m, v) => [0, 1, 2].map((i) => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2] + m[i][3]);

// ---- 读一个 sub 包 ------------------------------------------------------------------------------------
function readSub(dir, field, offset) {
  const lines = fs.readFileSync(path.join(dir, 'objects.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const goName = new Map(), trByGo = new Map(), trByPid = new Map(), mfByGo = new Map(), meshName = new Map();
  for (const o of lines) {
    const t = o.tree || {};
    if (o.type === 'GameObject') goName.set(o.path_id, t.m_Name);
    else if (o.type === 'Transform') { trByGo.set(t.m_GameObject?.m_PathID, o); trByPid.set(o.path_id, o); }
    else if (o.type === 'MeshFilter') mfByGo.set(t.m_GameObject?.m_PathID, t.m_Mesh?.m_PathID);
    else if (o.type === 'Mesh') meshName.set(o.path_id, t.m_Name);
  }
  const worldOf = (goPid) => {
    let cur = trByGo.get(goPid), M = IDENT, guard = 0;
    while (cur && guard++ < 32) {
      const t = cur.tree;
      M = mul(trs(t.m_LocalPosition, t.m_LocalRotation, t.m_LocalScale), M);
      const f = t.m_Father;
      if (!f || !f.m_PathID) break;
      cur = trByPid.get(f.m_PathID);
    }
    return M;
  };
  // mesh 名 → obj 文件
  const meshDir = path.join(dir, 'meshes');
  const byMesh = new Map();
  if (fs.existsSync(meshDir)) {
    for (const f of fs.readdirSync(meshDir).filter((f) => f.endsWith('.obj'))) {
      const nm = f.split('__')[0];
      if (!byMesh.has(nm)) byMesh.set(nm, f);
    }
  }
  const chunks = [];
  for (const [goPid, meshPid] of mfByGo) {
    const mname = meshName.get(meshPid);
    const file = mname && byMesh.get(mname);
    if (!file) continue;
    const M = worldOf(goPid);
    const pos = [], nrm = [], uv = [], idx = [];
    const raw = fs.readFileSync(path.join(meshDir, file), 'utf8').split('\n');
    const vs = [], vns = [], vts = [];
    const faceLines = [];
    for (const line of raw) {
      if (line.startsWith('v ')) { const [, a, b, c] = line.split(/\s+/); vs.push([+a, +b, +c]); }
      else if (line.startsWith('vn ')) { const [, a, b, c] = line.split(/\s+/); vns.push([+a, +b, +c]); }
      else if (line.startsWith('vt ')) { const [, a, b] = line.split(/\s+/); vts.push([+a, +b]); }
      else if (line.startsWith('f ')) faceLines.push(line);
    }
    const remap = new Map();
    for (const fl of faceLines) {
      const parts = fl.slice(2).trim().split(/\s+/);
      const tri = parts.map((p) => {
        const [vi, ti, ni] = p.split('/').map((x) => (x === '' ? -1 : parseInt(x, 10)));
        return { vi: vi - 1, ti: ti > 0 ? ti - 1 : -1, ni: ni > 0 ? ni - 1 : -1 };
      });
      // 顶点级裁剪：三角形的重心落在棋盘外扩 MARGIN 之外就整块丢掉。这比「整块 mesh 的包围盒」精确得多 ——
      // 远景建筑（S_outworld_building_*）的本地坐标 ±300，靠父级缩放到棋盘附近，包围盒判据抓不住它们，
      // 但逐个三角形判就能把棋盘外的部分剔掉（m05/m10/m12 从 11–19 MB 降到 3–5 MB）。
      {
        let cx = 0, cy = 0;
        for (const { vi } of tri) {
          const w = applyM(M, vs[vi]);
          cx += w[0]; cy += w[1];
        }
        cx /= tri.length; cy /= tri.length;
        if (cx < -MARGIN || cx > 20 + MARGIN || cy < -MARGIN || cy > 18 + MARGIN) continue;
      }
      for (const { vi, ti, ni } of tri) {
        const key = `${vi}/${ti}/${ni}`;
        if (!remap.has(key)) {
          remap.set(key, pos.length);
          const w = applyM(M, vs[vi]);
          // Unity 世界 → board 空间。act3 的子关卡把网格铺在 XY 平面上（实测：tile 的 _gridPos 与 Transform
          // 世界坐标一一对应，world.x = col、world.y = row，误差 < 0.03），所以：
          //   列 = world.x，行 = world.y，高度 = −world.z（Unity 的 y-up 在这里是 z-up）
          // 这与 act1/act2 的 scenes.py（to_board: x, y, −z 且 y↔z 互换）不同，是 act3 自己的坐标系。
          // 实测（按 row 分组统计 tile 的 Transform 世界坐标，共 6 行）：
          //   row 0 → y=0.00 | row 1 → y=1.00 | … | row 5 → y=5.00      ⇒ 行 = world.y
          //   col 0 → x=-0.0 | col 1 → x=1.0  | … | col 18 → x=18.0      ⇒ 列 = world.x
          //   world.z 在同一行内恒定（高度，tile 面约 −0.4）
          // 所以 act3 的子关卡把网格铺在 XY 平面上，高度走 Z —— 与 act1/act2 的 y-up 不同。
          const bx = w[0], by = w[1], bz = -w[2];
          pos.push([bx + offset[1], by + offset[0], bz]);
          if (ni >= 0 && vns[ni]) {
            const n = applyM([M[0].slice(0, 3).concat(0), M[1].slice(0, 3).concat(0), M[2].slice(0, 3).concat(0)], vns[ni]);
            const L = Math.hypot(n[0], n[1], n[2]) || 1;
            nrm.push([n[0] / L, n[1] / L, -n[2] / L]);
          } else nrm.push([0, 0, -1]);
          uv.push(ti >= 0 && vts[ti] ? vts[ti] : [0, 0]);
        }
        idx.push(remap.get(key));
      }
    }
    if (!pos.length) continue;
    // 剔除棋盘外的远景装饰（S_Outworld_* 的树枝、山、雾气外壳等）。判据：该 mesh 的顶点包围盒与
    // 棋盘外扩 2 格的矩形 [x −2..22, y −2..21] 相交；不相交的整块丢掉。这一步把 m05/m10/m12 这类
    // 场景从 11–19 MB 压到 3–5 MB，且棋盘本身与近景一个像素不少。
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const [x, y] of pos) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
    if (bx1 < -MARGIN || bx0 > 20 + MARGIN || by1 < -MARGIN || by0 > 18 + MARGIN) continue;
    chunks.push({ field, pos, nrm, uv, idx, meshName: mname, material: materialOf(mname) });
  }
  return chunks;
}

// ---- 打包成 scene.bin 的一条记录（scenes.py pack_chunk 的同构版本）---------------------------------------
function packChunk(ch) {
  const n = ch.pos.length, m = ch.idx.length;
  const index32 = n > 65535;
  const bytes = n * 36 + m * (index32 ? 4 : 2);
  const out = Buffer.alloc(bytes);
  let p = 0;
  for (const [x, y, z] of ch.pos) { out.writeFloatLE(x, p); p += 4; out.writeFloatLE(y, p); p += 4; out.writeFloatLE(z, p); p += 4; }
  for (const [u, v] of ch.uv) { out.writeFloatLE(u, p); p += 4; out.writeFloatLE(v, p); p += 4; }      // uv
  for (let i = 0; i < n; i++) { out.writeFloatLE(0, p); p += 4; out.writeFloatLE(0, p); p += 4; }        // uv1（无烘焙 uv）
  for (const [x, y, z] of ch.nrm) {
    out.writeInt8(Math.max(-127, Math.min(127, Math.round(x * 127))), p++);
    out.writeInt8(Math.max(-127, Math.min(127, Math.round(y * 127))), p++);
    out.writeInt8(Math.max(-127, Math.min(127, Math.round(z * 127))), p++);
    out.writeInt8(0, p++);
  }
  for (let i = 0; i < n; i++) { out.writeUInt8(255, p++); out.writeUInt8(255, p++); out.writeUInt8(255, p++); out.writeUInt8(255, p++); }
  for (const i of ch.idx) { if (index32) { out.writeUInt32LE(i, p); p += 4; } else { out.writeUInt16LE(i, p); p += 2; } }
  return { data: out, index32 };
}

/** 本场景用到的材质子集（全部来自 data/act3-materials.json，缺文件时退回最小记录）。 */
function pickMaterials(names) {
  const need = [...new Set(names)].sort();
  let all = {};
  try {
    all = JSON.parse(fs.readFileSync(path.join(OUT, 'materials.act3.json'), 'utf8'));
  } catch { /* 还没跑提取器 */ }
  const out = {};
  for (const n of need) {
    out[n] = all[n] || {
      shader: 'Torappu/Scene/StandardRealtimeShadow', keywords: [], textures: {}, floats: {},
      colors: { _Color: [1, 1, 1, 1] }, kind: 'lit',
    };
  }
  return out;
}

/** 一个 stage 的三段 → 一套 scene 文件 */
function buildStage(stageId) {
  const all = [];
  for (const part of PARTS) {
    const dir = findSubDir(stageId, part.suf);
    if (!dir) { console.warn(`  ${stageId} ${part.suf}: 解包目录缺失，跳过该段`); continue; }
    const chunks = readSub(dir, part.field, part.offset);
    all.push(...chunks);
    console.log(`  ${stageId} ${part.field}: ${chunks.length} 块 / ${chunks.reduce((s, c) => s + c.pos.length, 0)} 顶点`);
  }
  if (!all.length) return null;
  // 按 (group, field) 合并成少数几个 draw
  const buckets = new Map();
  for (const c of all) {
    const group = `regimen:${c.field}`;
    const key = `${group}|${c.material}`;
    if (!buckets.has(key)) buckets.set(key, { group, material: c.material, pos: [], nrm: [], uv: [], idx: [] });
    const b = buckets.get(key);
    const base = b.pos.length;
    b.pos.push(...c.pos); b.nrm.push(...c.nrm); b.uv.push(...c.uv);
    for (const i of c.idx) b.idx.push(i + base);
  }
  const bucketMats = [...buckets.values()].map((b) => b.material);
  const blobParts = [], records = [];
  let offset = 0;
  for (const [, b] of buckets) {
    const { data, index32 } = packChunk(b);
    // 逐点求包围盒（一段十万级顶点，Math.min(...array) 会爆调用栈）
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const [x, y, z] of b.pos) {
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    records.push({
      material: b.material, lightmap: -1, group: b.group,
      verts: b.pos.length, tris: b.idx.length / 3, offset, index32,
      bounds: [x0, y0, z0, x1, y1, z1].map((v) => +v.toFixed(3)),
    });
    blobParts.push(data);
    offset += data.length;
    // 每条记录的 offset 必须 4 字节对齐（load.js parseSceneChunks: `o % 4` 是硬性条件）——补零到边界。
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { blobParts.push(Buffer.alloc(pad)); offset += pad; }
  }
  const bin = Buffer.concat(blobParts);
  const doc = {
    version: SCENE_VERSION,
    stage: stageId,
    bundle: `battle/prefabs/levelprefabs/activities/act3autochess/${stageId}/`,
    light: { dir: [0.36121, 0.44604, 0.81889], color: [1, 0.9312, 0.87131], intensity: 1.1 },
    lightmaps: 0,
    lightRange: 3,
    lightEncoding: 'gamma',
    env: { size: 128, mips: 8, range: 1.54, source: 'default' },
    // 材质：来自解包的 map_ltny2 包（extract-act3-materials.py），只挑本场景实际用到的那几个。
    materials: pickMaterials(bucketMats),
    groups: [...new Set([...buckets.values()].map((b) => b.group))],
    chunks: records,
    binBytes: bin.length,
  };
  return { doc, bin };
}

// ---- main -------------------------------------------------------------------------------------------
if (!ENABLED) {
  console.log('extract-act3-scenes: 已停用（act3 战场材质不在客户端里，见文件头）。act3 四张图走程序化棋盘。');
  process.exit(0);
}

const stageIds = fs.readdirSync(DECODED)
  .map((d) => /level_(act3autochess_m\d+)_sub_01$/.exec(d))
  .filter(Boolean).map((m) => m[1])
  .filter((id) => !SKIP_STAGES.has(id))
  .filter((id) => !only.length || only.includes(id.replace('act3autochess_', '')))
  .sort();

console.log(`act3 场景提取：${stageIds.length} 张`);
let ok = 0;
for (const stageId of stageIds) {
  const built = buildStage(stageId);
  if (!built) { console.warn(`  ${stageId}: 无几何，跳过`); continue; }
  const dir = path.join(OUT, stageId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'scene.json'), JSON.stringify(built.doc));
  fs.writeFileSync(path.join(dir, 'scene.bin'), built.bin);
  console.log(`  ✔ ${stageId}: ${built.doc.chunks.length} draw / ${built.bin.length} bytes → ${dir}`);
  ok++;
}
console.log(`\n完成：${ok}/${stageIds.length} 张`);
