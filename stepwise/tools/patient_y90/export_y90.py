"""Step 4: extended.pkl + grid.npz + the CT labels -> patient-y90.js.

Model frame: x patient left, y posterior, z cranial, millimetres; the CT's LPS
frame shifted so this patient's aortic bifurcation sits at (0, 27, 0), where
the GI patient's does. Points are final: model.js does not transform them.
"""
import json, pickle
import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
import meshes
from meshes import mesh_of, territory_meshes, encode

meta = json.load(open('meta.json'))
ORG = np.array(meta['origin']); SPC_CT = np.array(meta['spacing'])
lab = np.load('lab.npy', mmap_mode='r')
NAMES = {int(k): v for k, v in json.load(open('names.json')).items()}
BYNAME = {v: k for k, v in NAMES.items()}
E = pickle.load(open('extended.pkl', 'rb'))
GR = np.load('grid.npz')
G = float(GR['g'])
OFF = np.array([0.0, 27.0, 0.0]) - E['bif']
print('OFF', OFF.round(2))


def smooth(p, k=3):
    p = np.asarray(p, float).copy()
    for _ in range(k):
        p[1:-1] = (p[:-2] + 2 * p[1:-1] + p[2:]) / 4
    return p


def resample(p, r, step=2.5):
    p = np.asarray(p, float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    if d[-1] < 1e-6:
        return p[:1].repeat(2, 0), np.r_[r[0], r[0]]
    n = max(2, int(np.ceil(d[-1] / step)) + 1)
    s = np.linspace(0, d[-1], n)
    return np.stack([np.interp(s, d, p[:, j]) for j in range(3)], 1), np.interp(s, d, r)


def curv_ratio(q, dd):
    a, b, c = q[:-2], q[1:-1], q[2:]
    ab, bc, ca = np.linalg.norm(b - a, axis=1), np.linalg.norm(c - b, axis=1), np.linalg.norm(a - c, axis=1)
    area = 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1)
    return ab * bc * ca / (4 * area + 1e-9) / (np.asarray(dd)[1:-1] / 2)


def relax(q, dd, need=1.4, it=80):
    # a tube bent tighter than its own radius folds through itself and the
    # thickness pass reads a white crack across it: ease the bends
    q = q.copy()
    for _ in range(it):
        if len(q) < 3:
            break
        bad = np.nonzero(curv_ratio(q, dd) < need)[0] + 1
        if not len(bad):
            break
        idx = np.unique(np.clip(np.r_[bad - 1, bad, bad + 1], 1, len(q) - 2))
        q[idx] = 0.5 * q[idx] + 0.25 * (q[idx - 1] + q[idx + 1])
    return q


def plen(P):
    return float(np.sum(np.linalg.norm(np.diff(P, axis=0), axis=1)))


NOTES = {
    'y_aorta': 'This patient’s abdominal aorta, from the top of the scan (about T11) to the bifurcation. The flush catheter for the survey run sits above the celiac.',
    'y_celiac': 'Leaves the front of the aorta at about T12 and runs forward before it divides into the left gastric, splenic and common hepatic. A lateral opens its origin.',
    'y_chepatic': 'Runs right toward the porta and ends in a trifurcation: the left hepatic leaves a few millimetres before the gastroduodenal, and the right hepatic carries on beyond it. This patient has no proper hepatic trunk.',
    'y_lha': 'From the common hepatic just short of the gastroduodenal, up to the umbilical fissure, where it divides to the lateral section and segment 4. The right gastric leaves it, so a left-lobe position has to be beyond that origin.',
    'y_rha': 'Continues from the common hepatic beyond the gastroduodenal toward the porta. The cystic artery leaves it about 2 cm along: the position just beyond the gastroduodenal treats the right lobe and the gallbladder.',
    'y_rha_d': 'The right hepatic beyond the cystic origin: the lobar right position that spares the gallbladder.',
    'y_gda': 'Descends behind the duodenum from the common hepatic’s division. Spheres here reach the duodenum and pancreatic head, so a treatment position must be well beyond its origin.',
    'y_rgastroepip': 'Continues the gastroduodenal along the greater curve of the stomach. A nontarget route to the stomach.',
    'y_splenic': 'Runs left and back along the pancreas to the splenic hilum.',
    'y_lgastric': 'From the celiac, up toward the cardia. It runs off the top of the scan; its course down the lesser curve is extrapolated.',
    'y_sma': 'Leaves the aorta just below the celiac and runs down in the mesentery. Where a replaced right hepatic would come from.',
    'y_renal_l': 'This patient’s left renal artery, to a dilated left kidney with a ureteric stent.',
    'y_renal_r': 'Right renal artery, behind the cava to the hilum.',
    'y_cia_l': 'Left iliac artery.', 'y_cia_r': 'Right iliac artery.',
    'y_cystic': 'Extrapolated: laid out from this patient’s right hepatic to the gallbladder. Spheres in it risk radiation cholecystitis; a position beyond its origin avoids it.',
    'y_rgastric': 'Extrapolated: from the left hepatic along this patient’s lesser curve to meet the left gastric. Spheres in it cause gastric ulceration; a left-lobe position has to be beyond its origin.',
    'y_lgastric_lc': 'Extrapolated: the left gastric carried down the lesser curve to meet the right gastric.',
    'y_falciform': 'Extrapolated: from the middle hepatic forward in the falciform ligament to the anterior abdominal wall toward the umbilicus. A nontarget route for spheres to the skin and wall.',
    'y_mha': 'Extrapolated: the segment 4 branch of the left hepatic. The falciform artery leaves it.',
    'y_lha_lat': 'Extrapolated: the left hepatic’s branch to segments 2 and 3, the left lateral section.',
    'y_rha_repl': 'Teaching variant on this patient: a right hepatic from the superior mesenteric, behind the pancreatic head and portal vein, joining the right hepatic at the cystic origin. The celiac run then misses the right lobe.',
    'y_lha_repl': 'Teaching variant on this patient: a left hepatic from the left gastric, through the fissure for the ligamentum venosum to the left hepatic’s division. The left lobe then fills through a gastric vessel.',
}
LP = {'y_celiac': (0.5, [0, 1]), 'y_chepatic': (0.5, [-1, 0]), 'y_lha': (0.6, [1, 1]), 'y_rha': (0.5, [-1, 1]),
      'y_gda': (0.55, [-1, 0]), 'y_cystic': (0.6, [-1, -1]), 'y_rgastric': (0.55, [1, 1]), 'y_falciform': (0.6, [1, 1]),
      'y_sma': (0.4, [1, 0]), 'y_splenic': (0.5, [1, 1]), 'y_lgastric': (0.6, [1, 1]), 'y_rha_repl': (0.5, [-1, 0]),
      'y_lha_repl': (0.5, [1, 1]), 'y_mha': (0.6, [1, 1])}

V = E['vessels']
kids = {}
for v in V:
    kids.setdefault(v['parent'], []).append(v['id'])
OUT = []
for v in V:
    P = np.asarray(v['lps'], float); d = np.asarray(v['diam'], float)
    if v['id'] in ('y_aorta', 'y_cia_l', 'y_cia_r'):
        d = ndi.median_filter(d, 9, mode='nearest')
    elif not v.get('extrap'):
        med = float(np.median(d))
        d = np.clip(d, 0.65 * med, 1.35 * med)
    q, dd = resample(smooth(P, 3 if v.get('extrap') else 4), d)
    dd = ndi.gaussian_filter1d(dd, 1.2) if len(dd) > 3 else dd
    q = relax(q, dd)
    o = dict(id=v['id'], name=v['name'], parent=v['parent'], pts=np.round(q + OFF, 1).tolist(),
             dw=np.round(dd, 2).tolist(), w=[round(float(dd[0]), 2), round(float(dd[-1]), 2)],
             grp=v.get('grp') or 'celiac')
    for k in ('abbr', 'key', 'tier', 'danger', 'extrap', 'grown', 'variants', 'teaching'):
        if v.get(k) is not None and v.get(k) is not False:
            o[k] = v[k]
    if v['id'] in NOTES:
        o['note'] = NOTES[v['id']]
    if v['id'] in LP:
        o['lp'], o['ldir'] = LP[v['id']]
    if v['id'].startswith('y_renal'):
        o['grp'] = 'renal'
    # vessels the CT ran out on, and the last generation of grown ones, get model.js's fine twigs
    end_free = v['id'] not in kids or all(np.linalg.norm(np.asarray([w for w in V if w['id'] == c][0]['lps'][0]) - P[-1]) > 3
                                           for c in kids.get(v['id'], []))
    if v.get('grown'):
        o['sprout'] = bool(v.get('sprout'))
    elif end_free and v['id'] not in ('y_aorta', 'y_cia_l', 'y_cia_r') and v['id'] not in E['seeds'] \
            and not v['id'].startswith(('y_renal_l', 'y_renal_r')) and v['id'] not in ('y_rgastric', 'y_lgastric_lc', 'y_falciform'):
        o['sprout'] = True
    OUT.append(o)
BYO = {o['id']: o for o in OUT}
# junctions: narrow a parent into its division so the overlapping tube ends do not read as a bead
for pid, ks in kids.items():
    p = BYO.get(pid)
    if not p or len(p['pts']) < 3:
        continue
    endp = np.asarray(p['pts'][-1])
    at_end = [c for c in ks if np.linalg.norm(np.asarray(BYO[c]['pts'][0]) - endp) < max(1.5, p['dw'][-1] / 2)]
    if at_end and pid not in ('y_aorta',):
        p['dw'][-1] = round(p['dw'][-1] * 0.75, 2); p['dw'][-2] = round(p['dw'][-2] * 0.9, 2); p['w'][1] = p['dw'][-1]
print('vessels', len(OUT), '| grown', sum(1 for o in OUT if o.get('grown')), '| extrapolated', sum(1 for o in OUT if o.get('extrap')))


def subtree(vid):
    out = [vid]
    for c in kids.get(vid, []):
        out += subtree(c)
    return out


# ---------------------------------------------------------------- meshes
BONES, SOFT, ORGANS = [], [], []
LIVER = GR['liver']; SPLEEN = GR['spleen']; GB = GR['gb']; BODY = GR['body']
meshes.SPC = np.array([G, G, G])
seeds = list(E['seeds'])
def own(s):
    # a seed's territory is supplied by its own distal course and what was grown off it,
    # not by the other seeds that branch from it
    ids = [i for i in subtree(s) if not any(t != s and i in subtree(t) for t in seeds)]
    P = [np.asarray(BYO[i]['pts']) for i in ids if i != s] + [np.asarray(BYO[s]['pts'])[len(BYO[s]['pts']) // 2:]]
    return np.vstack(P) - OFF
SEEDP = {s: own(s) for s in seeds}
terr = territory_meshes(LIVER, ORG, 3.0, SEEDP, soften=4.0, sigma=0.9, min_tris=40)
TNAME = {'y_rha_d': 'right hepatic (anterior)', 'y_lha_lat': 'left lateral section', 'y_mha': 'segment 4'}
for sid, (vv, ff, frac) in terr.items():
    nm = TNAME.get(sid) or BYO[sid]['name'].replace('Right hepatic — ', 'right hepatic, ').replace(' branch', '')
    ORGANS.append(dict(id='o_liver_' + sid[2:], name='Liver — ' + nm + ' territory', organ='liver', feeders=[sid],
                       tint='hepatic', scale=0.0032, delay=0.9, soft=0.6, share=round(frac, 3), mesh=encode(vv, ff, OFF)))
print('liver territories', [(o['id'], o['share']) for o in ORGANS])
rs = mesh_of(SPLEEN, ORG, 3.0, sigma=0.9)
# the spleen stains a little less per millimetre than the GI patient's, so that on a
# celiac run it reads fainter than this patient's (much thicker) liver
ORGANS.append(dict(id='o_spleen', name='Spleen', organ='spleen', feeders=['y_splenic'], tint='celiac', scale=0.0055,
                   delay=0.15, soft=0.6, mesh=encode(rs[0], rs[1], OFF)))
meshes.SPC = SPC_CT
for side in ('left', 'right'):
    k = BYNAME['kidney_' + side]
    m = np.asarray(lab) == k
    sl = ndi.find_objects(m.astype(np.uint8))[0]
    sl = tuple(slice(max(s.start - 4, 0), s.stop + 4) for s in sl)
    o_ = ORG + np.array([sl[2].start, sl[1].start, sl[0].start]) * SPC_CT
    r = mesh_of(m[sl], o_, 3.0, sigma=0.8)
    ORGANS.append(dict(id='o_kidney_' + side[0], name=side.capitalize() + ' kidney', organ='kidney_' + side[0],
                       feeders=['y_renal_' + side[0]], tint='renal', scale=0.022, delay=0.2, soft=0.6, mesh=encode(r[0], r[1], OFF)))
# bones
TSA = np.asarray(lab)
objs = ndi.find_objects(TSA)
BONE_LABELS = [k for k, n in NAMES.items() if n.startswith(('vertebrae', 'rib_', 'hip_', 'sacrum', 'femur', 'sternum', 'costal'))]
tot = 0
for k in sorted(BONE_LABELS):
    if NAMES[k] in ['vertebrae_' + str(n) for n in GR['spine_names']]:
        continue                               # cut by the top of the scan: rebuilt whole below
    sl = objs[k - 1] if k - 1 < len(objs) else None
    if sl is None:
        continue
    sl = tuple(slice(max(s_.start - 4, 0), s_.stop + 4) for s_ in sl)
    m = TSA[sl] == k
    if m.sum() < 1500:
        continue
    o_ = ORG + np.array([sl[2].start, sl[1].start, sl[0].start]) * SPC_CT
    nm = NAMES[k]
    grid = 3.8 if nm.startswith('rib') or nm.startswith('costal') else 4.6
    r = mesh_of(m, o_, grid, sigma=0.8, min_tris=30)
    if r is None or len(r[1]) == 0:
        continue
    label = nm.replace('vertebrae_', 'Vertebra ').replace('rib_', 'Rib ').replace('hip_', 'Hip ').replace('_', ' ')
    BONES.append(dict(id='b_' + nm, name=label[0].upper() + label[1:], mesh=encode(r[0], r[1], OFF))); tot += len(r[1])
# the spine above the scan (and the T12 the scan cuts through): L1's shape,
# a little smaller at each level, stacked up the patient's lumbar curve
k = BYNAME['vertebrae_L1']
sl = tuple(slice(max(s_.start - 4, 0), s_.stop + 4) for s_ in objs[k - 1])
o_ = ORG + np.array([sl[2].start, sl[1].start, sl[0].start]) * SPC_CT
vL1, fL1 = mesh_of(TSA[sl] == k, o_, 4.6, sigma=0.8, min_tris=30)
for nm, c_, sc in zip(GR['spine_names'], GR['spine_c'], GR['spine_s']):
    v_ = c_ + (vL1 - GR['c_l1']) * sc
    BONES.append(dict(id='b_vertebrae_' + str(nm), name='Vertebra ' + str(nm), extrap=True, mesh=encode(v_, fL1, OFF)))
    tot += len(fL1)
print('bones', len(BONES), 'tris', tot)
# soft tissue: body outline, gallbladder, the lung bases as air
meshes.SPC = np.array([G, G, G])
rb = mesh_of(BODY, ORG, 10.0, sigma=1.0)          # carried up above the scan by extrap.py
SOFT.append(dict(id='body', name='Body', soft=1.0, mesh=encode(rb[0], rb[1], OFF)))
rg = mesh_of(GB, ORG, 3.0, sigma=0.8)
SOFT.append(dict(id='gallbladder', name='Gallbladder', soft=1.0, mesh=encode(rg[0], rg[1], OFF)))
if GR['lung'].any():
    rl = mesh_of(GR['lung'], ORG, 6.0, sigma=0.8)      # the lung bases, and the lungs round the dome above the scan
    SOFT.append(dict(id='lungs', name='Aerated lung', soft=-0.8, mesh=encode(rl[0], rl[1], OFF)))
meshes.SPC = SPC_CT

# ---------------------------------------------------------------- tumour sites
# Candidate centres spread through the liver the CT shows (not the extrapolated
# dome), each with the largest radius that keeps a lesion inside the liver and
# the artery nearest to it. model.js draws a random few on every page load.
LCT = GR['liver_ct']
edt = ndi.distance_transform_edt(LCT) * G
cand = np.argwhere(edt >= 9)
rng = np.random.default_rng(6168)
rng.shuffle(cand)
P_all = ORG + cand[:, ::-1] * G
chosen = []
for i, p in enumerate(P_all):
    if all(np.linalg.norm(p - q) >= 12 for q in chosen):
        chosen.append(p)
    if len(chosen) >= 220:
        break
chosen = np.array(chosen)
hep = [i for s in seeds for i in subtree(s)]
vp = np.vstack([np.asarray(BYO[i]['pts']) for i in hep])
vid = np.concatenate([[i] * len(BYO[i]['pts']) for i in hep])
tree = cKDTree(vp)
owner_of = {}
for s in seeds:
    for i in subtree(s):
        owner_of[i] = s
right_owner = [s for s in seeds if s.startswith('y_rha')]
liver_pts = GR['lp']
yc = np.median(liver_pts[np.isin(GR['owner'], right_owner)][:, 1])
z_hil = E['cyst'][2]
TUM = []
for p in chosen:
    k = np.round((p - ORG) / G).astype(int)[::-1]
    rmax = float(edt[tuple(k)]) - 3
    # feed it from the nearest small artery, not a trunk passing close by
    _, ii = tree.query(p + OFF, k=12)
    near = [vid[j] for j in ii]
    grown = [i for i in near if BYO[i].get('grown')]
    best = grown[0] if grown else near[0]
    s = owner_of[best]
    if s == 'y_lha_lat':
        seg = '3' if p[2] < z_hil + 8 else '2'; lobe = 'left'
        where = 'left lateral section (about segment %s)' % seg
    elif s == 'y_mha':
        seg = '4b' if p[2] < z_hil else '4a'; lobe = 'left'
        where = 'segment %s' % seg
    else:
        post = p[1] > yc
        sup = p[2] > z_hil
        seg = {(False, False): '5', (False, True): '8', (True, False): '6', (True, True): '7'}[(post, sup)]
        lobe = 'right'
        where = 'right lobe, %s sector (about segment %s)' % ('posterior' if post else 'anterior', seg)
    TUM.append(dict(c=np.round(p + OFF, 1).tolist(), rmax=round(min(rmax, 30.0), 1), feeder=best, lobe=lobe,
                    seg=seg, where=where))
print('tumour sites', len(TUM), {l: sum(1 for t in TUM if t['lobe'] == l) for l in ('right', 'left')},
      'segments', sorted({t['seg'] for t in TUM}))

# ---------------------------------------------------------------- runs: centred on what each fills
def run_box(root, extra=()):
    ids = subtree(root)
    P = np.vstack([np.asarray(BYO[i]['pts']) for i in ids if not BYO[i].get('teaching')] + [np.asarray(e) for e in extra])
    lo, hi = P.min(0), P.max(0)
    c = 0.5 * (lo + hi)
    span = max(hi[0] - lo[0], hi[2] - lo[2])
    return c, span
liv_f = np.asarray(GR['lp'])[::7] + OFF
RUNS = {}
for key, root, fov_min, fov_max, extra in (
        ('y90_aorto', 'y_aorta', 380, 460, [liv_f]),
        ('y90_celiac', 'y_celiac', 300, 400, [liv_f]),
        ('y90_cha', 'y_chepatic', 230, 330, [liv_f]),
        ('y90_pha', 'y_rha', 200, 300, []),
        ('y90_right', 'y_rha_d', 190, 280, []),
        ('y90_left', 'y_lha', 170, 260, []),
        ('y90_sma', 'y_sma', 260, 360, [])):
    c, span = run_box(root, extra)
    if key == 'y90_aorto':
        c = np.array([c[0], c[1], np.asarray(BYO['y_celiac']['pts'][0])[2] - 25])
    RUNS[key] = dict(center=np.round(c, 1).tolist(), fov=float(round(np.clip(span * 1.15 + 20, fov_min, fov_max))))
print('runs', RUNS)

data = dict(
    meta=dict(source='CT angiogram (arterial phase, 0.59 x 0.59 x 0.5 mm). Hepatic and celiac arteries segmented from the CT and named in 3D Slicer; '
                     'aorta, SMA, renal and iliac arteries by intensity from the aorta; organs and bones from TotalSegmentator on the same CT.',
              frame='Model frame = LPS (x patient left, y posterior, z cranial), mm, shifted so the aortic bifurcation sits at (0, 27, 0).',
              offsetLPS=np.round(OFF, 2).tolist(),
              extrapolated='Vessels with extrap: true are not on the CT: the cystic, right gastric, falciform, segment 4 and lateral-section '
                           'branches, the left gastric down the lesser curve, the intrahepatic arteries (grown: true) and the liver and spleen '
                           'above the top of the scan. Vessels with teaching: true are variants placed on this patient.',
              hepatic='Common hepatic trifurcation: the left hepatic leaves before the gastroduodenal; no proper hepatic trunk.'),
    vessels=OUT, organs=ORGANS, bones=BONES, soft=SOFT, tumours=TUM, runs=RUNS,
    reroot=dict(right=['y_cystic', 'y_rha_d'], left=['y_lha_lat', 'y_mha']))
js = ('/* patient-y90.js — patient-derived hepatic arterial anatomy for the Y90 module.\n'
      '   Generated by tools/patient_y90/ from a CT angiogram. Do not edit by hand: re-run the tools.\n'
      '   Coordinates are in the model frame: x patient left, y posterior, z cranial, millimetres. */\n'
      '(function (global) {\n  global.PatientY90 = ' + json.dumps(data, separators=(',', ':'), ensure_ascii=False) + ';\n})(window);\n')
open('patient-y90.js', 'w').write(js)
print('patient-y90.js %.0f kB' % (len(js.encode()) / 1024))
