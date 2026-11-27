# -*- coding: utf-8 -*-
"""tools/local-extract/extract-act3-materials.py — 从解包的 map_ltny2 包导出 act3（莱塔尼亚）场景的材质与贴图。

为什么是这个包：act3 = 规程 V3_1，官方那 10 张战场属于乌萨斯 / 莱塔尼亚主题；解包里与本季场景
（scenes/activities/act3autochess/*）对应的材质主题包是 arts/maps/map_ltny2（MT_LTNYSchool* 系列，
槽位与 act1 的 MT_AutochessSand* 同构：_MainTex / _BumpMap / _MetallicGlossMap / _EmissionMap）。

输出（与 tools/local-extract/scenes.py 的 scene/tex 同构）：
  <out>/scene/tex/<贴图名>.png          去重后的贴图（主贴图 / 法线 / 金属度 / 自发光）
  <out>/scene/tex/<贴图名>.webp         同上的 WebP 版（清单里列的是这个）
  <out>/materials.act3.json             材质表：{ 名: { shader, keywords, textures, floats, colors, kind, map, normalMap, glossMap } }

用法：python tools/local-extract/extract-act3-materials.py [--ab <map_ltny2 的 res.ab>] [--out <dir>]
"""
import argparse
import json
import os
import sys

# 已停用：act3 战场材质不在客户端 AB 包里（详见 extract-act3-scenes.mjs 的头注释）。
# act3 四张图走程序化棋盘，不再需要这套材质与贴图。
ENABLED = False

DEFAULT_AB = r'C:\Users\hhyyl\Downloads\01_游戏项目\Stronghold-Protocol-v0.2.1\卫戍协议规程_完整解包\卫戍协议规程_本机客户端\original_bundles\arts\maps\map_ltny2\res.ab'
RESEARCH = r'C:\Users\hhyyl\Downloads\01_游戏项目\Stronghold-Protocol-v0.2.1\卫戍协议规程_完整解包\卫戍协议规程_本机客户端\tools\research'
DEFAULT_OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'assets', 'local', 'scene')

sys.path.insert(0, RESEARCH)
from ark_lz4 import load  # noqa: E402

# 材质贴图槽 → scene.json materials[name] 的键名（与 scenes.py TEX_SLOTS 同口径）
TEX_SLOTS = (('_MainTex', 'map'), ('_BumpMap', 'normalMap'), ('_MetallicGlossMap', 'glossMap'), ('_EmissionMap', 'emissionMap'))
# 这些 shader 走水面分支（scene.js isSceneWater）
WATER_SHADERS = ('StylizedWater', 'StandardWater', 'DynamicWaterTile')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ab', default=DEFAULT_AB)
    ap.add_argument('--out', default=DEFAULT_OUT)
    opts = ap.parse_args()

    if not ENABLED:
        print('extract-act3-materials: 已停用（材质不在客户端里），act3 走程序化棋盘。')
        return 0
    if not os.path.isfile(opts.ab):
        print('missing bundle:', opts.ab)
        return 1

    env = load(opts.ab)
    tex_dir = os.path.join(opts.out, 'tex')
    os.makedirs(tex_dir, exist_ok=True)

    # ---- 贴图：解出 PNG + WebP ---------------------------------------------------------------
    saved = {}
    for o in env.objects:
        if o.type.name != 'Texture2D':
            continue
        t = o.read_typetree()
        name = t.get('m_Name')
        if not name:
            continue
        try:
            img = o.read().image
        except Exception as e:
            print(f'  warn texture {name}: {e}')
            continue
        if img is None:
            continue
        png = os.path.join(tex_dir, name + '.png')
        webp = os.path.join(tex_dir, name + '.webp')
        img.save(png)
        try:
            img.save(webp, 'WEBP', quality=90)
            has_webp = True
        except Exception:
            has_webp = False
        saved[name] = {'png': png, 'webp': webp if has_webp else None, 'w': img.width, 'h': img.height}

    # ---- 材质：读槽位、float、color -----------------------------------------------------------
    materials = {}
    for o in env.objects:
        if o.type.name != 'Material':
            continue
        t = o.read_typetree()
        name = t.get('m_Name')
        if not name:
            continue
        props = t.get('m_SavedProperties') or {}

        # 贴图槽：m_TexEnvs 里 m_Texture 的 PathID 非 0 才算真的指了图
        textures = {}
        for entry in props.get('m_TexEnvs') or []:
            if not isinstance(entry, (list, tuple)) or len(entry) < 2:
                continue
            slot, val = entry[0], entry[1]
            if not isinstance(val, dict):
                continue
            tex = (val.get('m_Texture') or {})
            pid = tex.get('m_PathID') or tex.get('m_FileID')
            if not pid:
                continue
            textures[slot] = {'texture': None, 'scale': None, 'offset': None}

        # 贴图名要靠 PathID 对应到 Texture2D：先建 PathID → 名 的映射
        path_to_tex = {}
        for o2 in env.objects:
            if o2.type.name == 'Texture2D':
                t2 = o2.read_typetree()
                path_to_tex[o2.path_id] = t2.get('m_Name')
        for entry in props.get('m_TexEnvs') or []:
            if not isinstance(entry, (list, tuple)) or len(entry) < 2:
                continue
            slot, val = entry[0], entry[1]
            if not isinstance(val, dict):
                continue
            tex = (val.get('m_Texture') or {})
            pid = tex.get('m_PathID') or 0
            if not pid:
                continue
            s = val.get('m_Scale') or {}
            off = val.get('m_Offset') or {}
            textures[slot] = {
                'texture': path_to_tex.get(pid),
                'scale': [s.get('x', 1), s.get('y', 1)],
                'offset': [off.get('x', 0), off.get('y', 0)],
            }

        floats = {}
        for entry in props.get('m_Floats') or []:
            if isinstance(entry, (list, tuple)) and len(entry) >= 2:
                floats[entry[0]] = entry[1]
        colors = {}
        for entry in props.get('m_Colors') or []:
            if isinstance(entry, (list, tuple)) and len(entry) >= 2:
                c = entry[1] or {}
                colors[entry[0]] = [round(c.get(k, 0.0), 6) for k in ('r', 'g', 'b', 'a')]

        # shader：m_Shader 指到包内那个 Shader 对象
        shader_name = None
        sh = (t.get('m_Shader') or {})
        sh_pid = sh.get('m_PathID') or 0
        if sh_pid:
            for o2 in env.objects:
                if o2.type.name == 'Shader' and o2.path_id == sh_pid:
                    try:
                        st2 = o2.read_typetree()
                        shader_name = (st2.get('m_ParsedForm') or {}).get('m_Name') or st2.get('m_Name')
                    except Exception:
                        pass
                    break
        if not shader_name:
            # 包内没有 Shader 对象时按命名推断（与 act1/act2 的 scene.json 同一口径）
            shader_name = 'Torappu/Scene/StandardRealtimeShadow'

        kind = 'water' if shader_name.split('/')[-1] in WATER_SHADERS or name.endswith('_water') or name.endswith('_water2') else 'lit'
        rec = {
            'shader': shader_name,
            'keywords': [],
            'textures': textures,
            'floats': floats,
            'colors': colors,
            'kind': kind,
        }
        for slot, key in TEX_SLOTS:
            if slot in textures and textures[slot]['texture']:
                rec[key] = textures[slot]['texture']
        materials[name] = rec

    # 输出放在 public/assets/local/scene/ 下（整个 public/assets/ 已被 .gitignore 忽略，素材不进版本库）；
    # 不要写进 data/ —— 那是构建产物目录，只有 build-data 该写它。
    out_json = os.path.abspath(os.path.join(opts.out, 'materials.act3.json'))
    with open(out_json, 'w', encoding='utf-8') as f:
        json.dump(materials, f, ensure_ascii=False, separators=(',', ':'))

    print(f'materials: {len(materials)}  textures: {len(saved)}')
    for n in sorted(materials):
        m = materials[n]
        print(f'  {n:<32} kind={m["kind"]:<6} map={m.get("map") or "-"}')
    print('->', out_json)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
