"""Organs, bones and portal venous return for the GI module -> patient-gi-organs.js

    python3 export_organs.py [TotalSegmentator.seg.nrrd]

Liver and spleen come from the IR simulator segmentation (vol.npz). With a
TotalSegmentator result for the same CT, the kidneys, stomach, duodenum,
pancreas, bowel, bones and the portal/splenic vein are added too.

Each organ is split into arterial territories (nearest centreline among the
vessels that supply it), so a selective run stains only the part of the organ
its catheter position feeds. Every territory is a closed mesh: gl.js reads its
thickness to draw the parenchymal phase, and the same mesh is soft tissue on
the native image.
"""
import json, re, sys
import numpy as np
from scipy import ndimage as ndi
from meshes import mesh_of, territory_meshes, encode
from nrrd import read_nrrd

OFF = np.array([5.52, -131.46, 896.62])
vol = np.load('vol.npz'); SIM = vol['sim']; ORG = vol['origin']

src = open('patient-gi.js').read()
P = json.loads(src[src.index('global.PatientGI = ') + 19: src.rindex('};') + 1])
V = {v['id']: np.array(v['pts']) - OFF for v in P['vessels']}      # back to LPS
KIDS = {}
for v in P['vessels']:
    if v.get('parent'):
        KIDS.setdefault(v['parent'], []).append(v['id'])


def distal(vid, frac=0.35):
    p = V[vid]
    return p[int(len(p) * frac):] if len(p) > 4 else p


def seeds(ids):
    """territory seeds: a vessel id, or (name, [vessel ids]) for a group of
    vessels that supply one territory together"""
    out = {}
    for e in ids:
        name, vs = (e, [e]) if isinstance(e, str) else e
        vs = [v for v in vs if v in V]
        if vs:
            out[name] = np.vstack([distal(v) for v in vs])
    return out


def group_of(ids):
    return {(e if isinstance(e, str) else e[0]): ([e] if isinstance(e, str) else list(e[1])) for e in ids}


ORGANS = []      # dicts for JS
BONES = []
SOFT = []        # soft tissue / gas only: shows on the native image, never stains
VEINS = []


def add_organ(organ, name, mask, grid, terr, tint, scale, delay, drain=None, soft=0.6, sigma=0.9, portal=0, flow=0, reach=None):
    """terr: dict(feeders=[...]) for one territory, or a list of vessel ids to
    split the organ between. drain: a vein id, or {feeding artery: vein id}."""
    if mask is None or not mask.any():
        print('  (missing)', organ); return
    def drain_of(vid):
        return drain.get(vid) if isinstance(drain, dict) else drain
    if isinstance(terr, dict):
        m = mesh_of(mask, ORG, grid, sigma=sigma)
        if m is None:
            print('  (empty)', organ); return
        v, f = m
        ORGANS.append(dict(id='o_' + organ, name=name, organ=organ, feeders=terr['feeders'], tint=tint,
                           scale=scale, delay=delay, drain=drain_of(None), soft=soft, portal=portal, flow=flow,
                           mesh=encode(v, f, OFF)))
        print(f'  {organ}: 1 territory, {len(f)} tris')
        return
    parts = territory_meshes(mask, ORG, grid, seeds(terr), sigma=sigma, reach=reach)
    groups = group_of(terr)
    n = 0
    for vid, (v, f, frac) in parts.items():
        ORGANS.append(dict(id=f'o_{organ}_{vid[2:]}', name=name, organ=organ,
                           feeders=[x for x in groups[vid] if x in V], tint=tint,
                           scale=scale, delay=delay, drain=drain_of(vid), soft=soft, portal=portal,
                           flow=round(flow * frac, 2), share=round(frac, 3), mesh=encode(v, f, OFF)))
        n += len(f)
    print(f'  {organ}: {len(parts)} territories, {n} tris', {k: round(p[2], 2) for k, p in parts.items()})


def add_bone(bid, name, mask, grid=3.0, sigma=0.7):
    if mask is None or not mask.any():
        return 0
    m = mesh_of(mask, ORG, grid, sigma=sigma, min_tris=30)
    if m is None or len(m[1]) == 0:
        return 0
    v, f = m
    BONES.append(dict(id=bid, name=name, mesh=encode(v, f, OFF)))
    return len(f)


def add_soft(sid, name, mask, soft, grid=5.0, sigma=0.9):
    if mask is None or not mask.any():
        return 0
    m = mesh_of(mask, ORG, grid, sigma=sigma)
    if m is None:
        return 0
    v, f = m
    SOFT.append(dict(id=sid, name=name, soft=soft, mesh=encode(v, f, OFF)))
    return len(f)


print('liver/spleen from the simulator segmentation')
add_organ('liver', 'Liver', SIM == 2, 5.0, dict(feeders=['p_rha_ant', 'p_rha_post', 'p_lha', 'p_seg4']),
          'hepatic', 0.0032, 0.9, drain=None, portal=0.55)
add_organ('spleen', 'Spleen', SIM == 3, 3.0, dict(feeders=['p_spl_sup', 'p_spl_inf']),
          'celiac', 0.016, 0.15, drain='v_splenic', flow=25)

# ---------------------------------------------------------------- TotalSegmentator
TS = None
if len(sys.argv) > 1:
    arr, dirs, origin, segs, h = read_nrrd(sys.argv[1], any_type=True)
    # the same CT, but Slicer may have cropped or padded it by whole slices:
    # bring it onto the simulator segmentation's lattice
    assert np.allclose(origin[:2], ORG[:2], atol=0.05), (origin, ORG)
    dz = int(round((ORG[2] - origin[2]) / 3.0))
    if arr.ndim == 3:
        arr = arr[..., None]
    out = np.zeros(SIM.shape + (arr.shape[3],), arr.dtype)
    src0, dst0 = max(dz, 0), max(-dz, 0)
    n = min(arr.shape[0] - src0, SIM.shape[0] - dst0)
    out[dst0:dst0 + n] = arr[src0:src0 + n]
    TS = dict(arr=out, origin=ORG, segs=segs, h=h)
    print('TS segments:', len(segs), '; slice offset', dz)


def ts_mask(*names):
    """union of TotalSegmentator segments whose name matches any of the regexes"""
    if TS is None:
        return None
    out = None
    for k, s in TS['segs'].items():
        nm = s['Name'].lower().replace(' ', '_')
        if any(re.fullmatch(n, nm) for n in names):
            layer = int(s.get('Layer', 0)); lab = int(s['LabelValue'])
            a = TS['arr'][..., layer]
            m = a == lab
            out = m if out is None else (out | m)
    return out


TRUNK = {}      # portal venous trunks from the TS portal/splenic vein mask, if any
if TS is not None:
    exec(open('organs_ts.py').read())

print('portal venous return')
exec(open('veins.py').read())

meta = dict(
    source='Organ and bone masks from the same CTA (liver and spleen from the IR simulator segmentation; '
           'other organs, bones and the portal/splenic vein from TotalSegmentator when present).',
    mesh='Vertices in half-millimetres in the model frame (x patient left, y posterior, z cranial); '
         'face indices delta-coded.')
data = dict(meta=meta, organs=ORGANS, bones=BONES, soft=SOFT, veins=VEINS)
js = ('/* patient-gi-organs.js — organs, bones and portal venous return for the patient GI case.\n'
      '   Generated by tools/patient_gi/export_organs.py. Do not edit by hand. */\n'
      '(function (global) {\n  global.PatientGIOrgans = ' + json.dumps(data, separators=(',', ':')) +
      ';\n})(window);\n')
open('patient-gi-organs.js', 'w').write(js)
print('wrote patient-gi-organs.js', round(len(js) / 1024), 'KB;', len(ORGANS), 'organ meshes,', len(BONES), 'bones,', len(SOFT), 'soft,', len(VEINS), 'veins')
