#!/usr/bin/env python3
"""Build the interactive 3D assets of the I3D (MSQA) examples and link them into assets/examples/data/i3d.js.

For each example item this writes, under assets/examples/i3d3d/:
  scan-<id>-xyz.bin   a random subsample of the original scan (at most half of its points, at most MAX_POINTS),
                      positions as little-endian uint16 x, y, z scaled into the sample's bounding box
  scan-<id>-rgb.bin   the recorded colours of the same points, uint8 r, g, b
  rep-<id>-<by>.glb   the GLB exported by Blender from each reconstructor's replayed scene program, copied unchanged

and adds to the item `scan3d` (files, point counts, sampled fraction, bounds and a default camera that matches the
fixed isometric projection), `glb` to each replay, and `v3d: true` to the fixed projection images that the
interactive views replace on the page (they stay as the fallback).

Inputs (all read-only):
  --pack   the MSQA benchmark pack: items.jsonl and media/encoder_inputs/<scene>/{observation.npz,camera_contract.json}
  --astra  a source-free replay of the GPT-6-Astra reference scene programs: <dir>/<scene>/checkpoint/scene.glb
  --opus, --argon  reconstruction run roots: <run>/recon/<scene>/session/final_replay/scene.glb

    python3 scripts/build_i3d3d.py --pack PACK --astra DIR --opus RUN --argon RUN
"""
import argparse
import json
import math
import shutil
import struct
from pathlib import Path

import numpy as np

PAGE = Path(__file__).resolve().parents[1]
OUT = PAGE / 'assets/examples/i3d3d'
DATA = PAGE / 'assets/examples/data/i3d.js'
PREFIX = '(window.OMNI_EXAMPLES = window.OMNI_EXAMPLES || {}).i3d = '
SEED = 20261209
FRACTION = 0.5       # never publish more than half of a scan's points
MAX_POINTS = 150000  # and at most this many per scene
BY = {'GPT-6-Astra': 'astra', 'Claude Opus 5.5': 'opus', 'Gemini 4 Argon': 'argon'}
VIEWS = ('front', 'side', 'top', 'isometric')
# example index -> MSQA question id (matched on the exact situation and question text)
ITEMS = ['scannet__scene0412_00__3176', 'scannet__scene0458_00__193', 'scannet__scene0231_00__6',
         'scannet__scene0414_00__6829', 'scannet__scene0406_00__1343', 'scannet__scene0700_00__4823',
         'scannet__scene0490_00__5345', 'scannet__scene0046_00__3603', 'scannet__scene0653_00__1951',
         'scannet__scene0278_00__456']


def read_glb(path):
    """Triangle vertices of a GLB in Blender's Z-up world frame (node transforms flattened)."""
    raw = Path(path).read_bytes()
    magic, version, length = struct.unpack_from('<III', raw, 0)
    if magic != 0x46546C67 or version != 2 or length != len(raw):
        raise ValueError(f'{path}: not a glTF 2 binary')
    doc = binary = None
    offset = 12
    while offset < len(raw):
        size, kind = struct.unpack_from('<II', raw, offset)
        chunk = raw[offset + 8:offset + 8 + size]
        if kind == 0x4E4F534A:
            doc = json.loads(chunk)
        elif kind == 0x004E4942:
            binary = chunk
        offset += 8 + size
    if doc is None or binary is None or doc.get('extensionsRequired'):
        raise ValueError(f'{path}: unsupported GLB')
    dtypes = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
    widths = {'SCALAR': 1, 'VEC3': 3}

    def accessor(i):
        a = doc['accessors'][i]
        view = doc['bufferViews'][a['bufferView']]
        n = widths[a['type']]
        dt = np.dtype(dtypes[a['componentType']])
        if view.get('byteStride', dt.itemsize * n) != dt.itemsize * n:
            raise ValueError('interleaved accessor')
        start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.frombuffer(binary, dtype=dt, count=a['count'] * n, offset=start).reshape(a['count'], n)

    def local(node):
        if 'matrix' in node:
            return np.array(node['matrix'], float).reshape(4, 4).T
        x, y, z, w = node.get('rotation', [0, 0, 0, 1])
        r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        m = np.eye(4)
        m[:3, :3] = r * np.array(node.get('scale', [1, 1, 1]))[None, :]
        m[:3, 3] = node.get('translation', [0, 0, 0])
        return m

    triangles, out = 0, []

    def visit(i, parent):
        nonlocal triangles
        node = doc['nodes'][i]
        world = parent @ local(node)
        for prim in doc['meshes'][node['mesh']]['primitives'] if 'mesh' in node else []:
            if prim.get('mode', 4) != 4:
                raise ValueError('non-triangle primitive')
            pos = accessor(prim['attributes']['POSITION']).astype(float)
            idx = accessor(prim['indices']).ravel() if 'indices' in prim else np.arange(len(pos))
            triangles += len(idx) // 3
            p = (world @ np.c_[pos, np.ones(len(pos))].T).T[:, :3]
            out.append(np.c_[p[:, 0], -p[:, 2], p[:, 1]])  # glTF Y-up -> Z-up
        for child in node.get('children', []):
            visit(child, world)

    for i in doc['scenes'][doc.get('scene', 0)]['nodes']:
        visit(i, np.eye(4))
    return np.concatenate(out), triangles


def default_view(contract):
    """Orbit camera matching the fixed isometric projection: target, azimuth, elevation, visible height."""
    iso = contract['views']['isometric']
    back = [-x for x in iso['forward']]  # from the target towards the camera
    return dict(target=[round(x, 4) for x in contract['center']],
                az=round(math.atan2(back[1], back[0]), 4), el=round(math.asin(back[2]), 4),
                height=round(iso['ortho_scale'], 4))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ('pack', 'astra', 'opus', 'argon'):
        ap.add_argument('--' + name, required=True, type=Path)
    args = ap.parse_args()
    glb_path = {'astra': lambda s: args.astra / s / 'checkpoint/scene.glb',
                'opus': lambda s: args.opus / 'recon' / s / 'session/final_replay/scene.glb',
                'argon': lambda s: args.argon / 'recon' / s / 'session/final_replay/scene.glb'}
    questions = {q['id']: q for q in map(json.loads, (args.pack / 'items.jsonl').read_text().splitlines())}
    text = DATA.read_text(encoding='utf-8')
    if not text.startswith(PREFIX) or not text.endswith(';'):
        raise SystemExit('unexpected data file layout')
    items = json.loads(text[len(PREFIX):-1])
    if len(items) != len(ITEMS):
        raise SystemExit('item count changed; update ITEMS')
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    for k, (item, qid) in enumerate(zip(items, ITEMS)):
        q = questions[qid]
        said = {p['k']: p['v'] for p in item['q']}
        if (said.get('Situation'), said.get('Q')) != (q['situation'], q['question']):
            raise SystemExit(f'item {k}: text does not match {qid}')
        scene = q['scene_asset_id']
        tag = scene.split('_')[-1]
        src = args.pack / 'media/encoder_inputs' / scene
        with np.load(src / 'observation.npz', allow_pickle=False) as z:
            points, colors = np.asarray(z['points'], np.float32), np.asarray(z['colors'])
        if points.ndim != 2 or points.shape[1] != 3 or colors.shape != points.shape or not np.isfinite(points).all():
            raise SystemExit(f'{scene}: unexpected scan arrays')
        n_all = len(points)
        n = min(int(n_all * FRACTION), MAX_POINTS)
        pick = np.sort(np.random.default_rng(SEED).choice(n_all, size=n, replace=False))
        p, c = points[pick], colors[pick]
        lo, hi = p.min(0), p.max(0)
        q16 = np.rint((p - lo) / (hi - lo) * 65535).astype('<u2')
        rgb = np.clip(np.rint(c), 0, 255).astype(np.uint8)
        xyz_name, rgb_name = f'scan-{tag}-xyz.bin', f'scan-{tag}-rgb.bin'
        (OUT / xyz_name).write_bytes(q16.tobytes())
        (OUT / rgb_name).write_bytes(rgb.tobytes())
        total += q16.nbytes + rgb.nbytes
        contract = json.loads((src / 'camera_contract.json').read_text())
        item['scan3d'] = dict(points='assets/examples/i3d3d/' + xyz_name, colors='assets/examples/i3d3d/' + rgb_name,
                              n=n, total=n_all, fraction=round(n / n_all, 4),
                              bounds=[[round(float(x), 5) for x in lo], [round(float(x), 5) for x in hi]],
                              view=default_view(contract))
        row = [f'item {k}: {qid} {scene} points {n}/{n_all} ({n / n_all:.0%})']
        span = hi - lo
        for rep in item['replays']:
            by = BY[rep['by']]
            source = glb_path[by](scene)
            verts, tris = read_glb(source)
            if not np.isfinite(verts).all():
                raise SystemExit(f'{source}: nonfinite vertices')
            mlo, mhi = verts.min(0), verts.max(0)
            overlap = np.clip(np.minimum(mhi, hi) - np.maximum(mlo, lo), 0, None)
            if (overlap < 0.5 * np.minimum(mhi - mlo, span)).any():
                raise SystemExit(f'{source}: mesh bounds do not overlap the scan')
            name = f'rep-{tag}-{by}.glb'
            shutil.copyfile(source, OUT / name)
            total += (OUT / name).stat().st_size
            rep['glb'] = 'assets/examples/i3d3d/' + name
            row.append(f'{by} {tris} tris {(OUT / name).stat().st_size} B')
        # the fixed projections the interactive views replace (paper-figure items have bare view captions)
        for m in item['orig']:
            cap = m.get('cap', '')
            if cap.startswith('point-cloud projection:') or cap in VIEWS:
                m['v3d'] = True
        order = [m.get('cap', '').replace('point-cloud projection: ', '') for m in item['orig']]
        for rep in item['replays']:
            for i, m in enumerate(rep['media']):
                cap = m.get('cap', '')
                if cap.startswith('Blender replay:') or (not cap and item.get('paper') and i < len(order) and order[i] in VIEWS):
                    m['v3d'] = True
            if sum(bool(m.get('v3d')) for m in rep['media']) != 4:
                raise SystemExit(f'item {k}: expected four Blender views for {rep["by"]}')
        if sum(bool(m.get('v3d')) for m in item['orig']) != 4:
            raise SystemExit(f'item {k}: expected four scan projections')
        print('; '.join(row))
    DATA.write_text(PREFIX + json.dumps(items, ensure_ascii=False, separators=(',', ':')) + ';', encoding='utf-8')
    print(f'total {total} bytes in {OUT.relative_to(PAGE)}')


if __name__ == '__main__':
    main()
