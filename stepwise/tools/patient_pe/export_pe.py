"""Patient PE anatomy -> patient-pe.js for Stepwise.

Model frame: x patient left, y posterior, z cranial, millimetres (the CT's
LPS frame shifted so this patient's pulmonary bifurcation sits where the
authored one did). Points are final: model.js does not transform them.
"""
import json, pickle, numpy as np
from scipy import ndimage as ndi
from meshes import mesh_of, territory_meshes, encode

meta = json.load(open('meta.json')); ORG = np.array(meta['origin'])
A = pickle.load(open('assembled.pkl', 'rb')); N = A['nodes']
B_LPS = A['mpa'][-1].copy()
OFF = np.array([10.0, -12.0, 440.0]) - B_LPS        # bifurcation -> authored bifurcation
print('OFF', OFF.round(2))


def smooth(p, k=4):
    p = np.asarray(p, float).copy()
    for _ in range(k):
        p[1:-1] = (p[:-2] + 2 * p[1:-1] + p[2:]) / 4
    return p


def resample(p, r=None, step=2.5):
    p = np.asarray(p, float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    if d[-1] < 1e-6:
        return p[:1].repeat(2, 0), (np.r_[r[0], r[0]] if r is not None else None)
    n = max(2, int(np.ceil(d[-1] / step)) + 1)
    s = np.linspace(0, d[-1], n)
    q = np.stack([np.interp(s, d, p[:, j]) for j in range(3)], 1)
    rr = np.interp(s, d, r) if r is not None else None
    return q, rr


def length(p):
    return float(np.sum(np.linalg.norm(np.diff(np.asarray(p), axis=0), axis=1)))


VESSELS = []


def curv_ratio(q, dd):
    a, b, c = q[:-2], q[1:-1], q[2:]
    ab, bc, ca = np.linalg.norm(b - a, axis=1), np.linalg.norm(c - b, axis=1), np.linalg.norm(a - c, axis=1)
    area = 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1)
    return ab * bc * ca / (4 * area + 1e-9) / (np.asarray(dd)[1:-1] / 2)


def relax(q, dd, need=1.4, it=80):
    # A tube bent tighter than its own radius folds through itself, and the
    # thickness pass then reads a sliver of negative path: a white crack
    # across the vessel. Ease the bends until each is at least `need` radii.
    q = q.copy()
    for _ in range(it):
        if len(q) < 3:
            break
        r = curv_ratio(q, dd)
        bad = np.nonzero(r < need)[0] + 1
        if not len(bad):
            break
        idx = np.unique(np.clip(np.r_[bad - 1, bad, bad + 1], 1, len(q) - 2))
        q[idx] = 0.5 * q[idx] + 0.25 * (q[idx - 1] + q[idx + 1])
    return q


def add(vid, name, pts_lps, diam, parent, **kw):
    q, dd = resample(smooth(pts_lps, 3), np.asarray(diam, float))
    dd = ndi.gaussian_filter1d(dd, 1.2) if len(dd) > 3 else dd
    q = relax(q, dd)
    v = dict(id=vid, name=name, parent=parent, pts=np.round(q + OFF, 1).tolist(),
             dw=np.round(dd, 2).tolist(), w=[round(float(dd[0]), 2), round(float(dd[-1]), 2)])
    v.update(kw)
    VESSELS.append(v)
    return v


# ---------------------------------------------------------------- central
mpa_d = 2 * np.asarray(A['mpa_r']) + 1.0
rpa_d = 2 * np.asarray(A['rpa_r']) + 1.0
add('pa_main', 'Main pulmonary artery', A['mpa'], mpa_d, None, abbr='MPA', key=True, tier=1,
    note='This patient’s main pulmonary artery, dilated, from just above the valve to the bifurcation. The pigtail for pressures and the first run sits here.')
add('rpa', 'Right pulmonary artery', A['rpa'], rpa_d, 'pa_main', abbr='RPA', key=True, tier=1,
    note='Behind the ascending aorta and SVC to the right hilum. Here it carries the right limb of the saddle embolus.')

# ---------------------------------------------------------------- right lung
# A segment between two divisions that is shorter than it is wide draws as a
# disc where three tubes overlap: carry it on into its largest branch instead.
PROTECT = {135, 60, 61, 99, 52, 45, 136, 151, 129}
def _len(p):
    return float(np.sum(np.linalg.norm(np.diff(np.asarray(p), axis=0), axis=1)))
merged = 0
while True:
    kk = {}
    for i, n in N.items():
        kk.setdefault(n['parent'], []).append(i)
    done = True
    for i in list(N):
        n = N[i]
        ch = [c for c in kk.get(i, []) if c not in PROTECT]
        if not ch:
            continue
        diam = 2 * float(np.mean(n['r']))
        if _len(n['pts']) >= max(4.0, 1.1 * diam):
            continue
        c = max(ch, key=lambda j: float(N[j]['r'][0]))
        cn = N[c]
        n['pts'] = np.vstack([n['pts'], cn['pts'][1:]])
        for key in ('r', 'r_fwhm'):
            if key in n and key in cn:
                n[key] = np.r_[n[key], cn[key][1:]]
        for g in kk.get(c, []):
            N[g]['parent'] = i
        del N[c]
        merged += 1; done = False
        break
    if done:
        break
print('short segments carried into their main branch:', merged)
kids = {}
for i, n in N.items():
    kids.setdefault(n['parent'], []).append(i)


def subtree(i):
    s = [i]
    for c in kids.get(i, []):
        s += subtree(c)
    return s


def sublen(i):
    return sum(length(N[j]['pts']) for j in subtree(i))


keep_roots = [i for i in kids.get('rpa', []) + kids.get('mpa', []) if sublen(i) >= 30]
keep = set()
for i in keep_roots:
    keep |= set(subtree(i))
# Pulmonary veins enhance too on this scan (about 190 HU against 300 in the
# arteries), and where they touch an artery near the hilum the lumen tree can
# run into one. A branch that lies in TotalSegmentator's pulmonary vein label
# and is no denser than a vein goes, with everything beyond it.
TS_LAB = np.load('ts/ts.npy', mmap_mode='r'); CT = np.load('ct.npy', mmap_mode='r'); SPC_CT = np.array(meta['spacing'])
def _samp(arr, P, order):
    ijk = (np.asarray(P) - ORG) / SPC_CT
    return ndi.map_coordinates(arr, [ijk[:, 2], ijk[:, 1], ijk[:, 0]], order=order)
VEINLIKE = []
for i in sorted(keep):
    if i not in keep:
        continue
    P = np.asarray(N[i]['pts'])
    pvf = float(np.mean(_samp(TS_LAB, P, 0) == 53)); hu = float(np.median(_samp(CT, P, 1)))
    if pvf >= 0.6 and hu < 262:
        drop = set(subtree(i)); VEINLIKE.append((i, round(pvf, 2), int(hu), len(drop)))
        keep -= drop
print('dropped as vein-like (id, in PV label, HU, branches):', VEINLIKE)
NAMES = {135: ('r_truncus', 'Truncus anterior (right upper lobe)'), 60: ('r_interlobar', 'Right interlobar artery'),
         61: ('r_lower', 'Right lower lobe artery'), 99: ('r_sup_seg', 'Right lower lobe, superior segment'),
         52: ('r_middle', 'Right middle lobe artery'), 45: ('r_middle2', 'Right middle lobe artery'),
         136: ('r_upper_apic', 'Right upper lobe, apical and posterior'), 151: ('r_upper_ant', 'Right upper lobe, anterior segment')}
LOBE = {}


def lobe_of(i):
    j = i
    while j in N:
        if j in (135,):
            return 'upper'
        if j in (52, 45):
            return 'middle'
        if j in (60, 61, 99, 129):
            return 'lower'
        j = N[j]['parent']
    return 'lower'


def vid(i):
    return NAMES[i][0] if i in NAMES else f'rb{i}'


def radius(n):
    e, f = np.asarray(n['r'], float), np.asarray(n.get('r_fwhm', n['r']), float)
    return np.clip(f, e + 0.3, 1.6 * e + 1.0)


RIGHT = []
for i in sorted(keep, key=lambda j: (len(subtree(j)) * -1)):
    pass
order = []


def walk(i):
    order.append(i)
    for c in kids.get(i, []):
        if c in keep:
            walk(c)


for r_ in keep_roots:
    walk(r_)
for i in order:
    n = N[i]
    par = n['parent']
    parent = 'rpa' if par in ('rpa', 'mpa') else vid(par)
    lb = lobe_of(i)
    nm = NAMES[i][1] if i in NAMES else {'upper': 'Right upper lobe branch', 'middle': 'Right middle lobe branch',
                                         'lower': 'Right lower lobe branch'}[lb]
    term = not any(c in keep for c in kids.get(i, []))
    v = add(vid(i), nm, n['pts'], 2 * radius(n), parent, lobe='r_' + lb, sprout=term,
            **({'key': True, 'tier': 1 if i in (135, 60, 61) else 2} if i in NAMES else {}))
    RIGHT.append(v)
print('right lung vessels', len(RIGHT))

# ---------------------------------------------------------------- left: LPA + mirrored tree (extrapolated)
B = B_LPS
lpa_pts = np.array([B, B + [10, 14, 3], B + [20, 30, 2], B + [26, 44, -6], B + [28, 52, -16]])
lpa_pts = resample(smooth(np.vstack([resample(lpa_pts, step=4)[0]]), 2), step=2.5)[0]
lpa_d = np.linspace(21, 16, len(lpa_pts))
add('lpa', 'Left pulmonary artery', lpa_pts, lpa_d, 'pa_main', abbr='LPA', key=True, tier=1,
    note='Over the left main bronchus to the left hilum. On this CT it is filled with clot from its origin and the left lung beyond does not opacify; its course here is drawn from the bifurcation, and the left lung arteries are mirrored from the right.',
    extrap=True)
LH = lpa_pts[-1]
RH = A['rpa'][-1]
# mirror the right tree about the sagittal plane through the midpoint of the hila,
# then narrow it to the left hemithorax (the heart takes more of it)
xm = 0.5 * (RH[0] + LH[0])


def reflect(p):
    q = np.array(p, float).copy()
    q[:, 0] = 2 * xm - q[:, 0]
    h = np.array([2 * xm - RH[0], RH[1], RH[2]])
    return LH + (q - h)


from fit_left import Fitter
TS2 = np.load('ts/ts2.npz')
FIT = Fitter(TS2, ORG)
GROUP = {'r_lower': 'lower', 'r_upper': 'upper', 'r_middle': 'upper'}
FITA = {}
for g in ('lower', 'upper'):
    M = np.vstack([reflect(np.asarray(v['pts']) - OFF) for v in RIGHT if GROUP[v['lobe']] == g])
    sc, prm, Amat = FIT.fit(M, LH, g)
    FITA[g] = Amat
    Q = LH + (M - LH) @ Amat.T
    print('left %s fit: score %.2f scale %s tilt %s; in target %.2f, in bone/heart/aorta %.2f' % (
        g, sc, np.round(prm[:3], 2).tolist(), prm[3:], FIT.look(FIT.lower if g == 'lower' else FIT.upper, Q).mean(), FIT.look(FIT.bad, Q).mean()))


def mirror(p, lobe):
    return LH + (reflect(p) - LH) @ FITA[GROUP[lobe]].T


LEFTMAP = {'r_truncus': ('l_upper', 'Left upper lobe artery'), 'r_interlobar': ('l_interlobar', 'Left interlobar artery'),
           'r_lower': ('l_lower', 'Left lower lobe artery'), 'r_sup_seg': ('l_sup_seg', 'Left lower lobe, superior segment'),
           'r_middle': ('l_lingular', 'Lingular artery'), 'r_middle2': ('l_lingular2', 'Lingular artery'),
           'r_upper_apic': ('l_apicopost', 'Left upper lobe, apicoposterior'), 'r_upper_ant': ('l_ant_seg', 'Left upper lobe, anterior segment')}
LEFT = []
for v in RIGHT:
    q = mirror(np.asarray(v['pts']) - OFF, v['lobe'])
    lid = LEFTMAP[v['id']][0] if v['id'] in LEFTMAP else 'l' + v['id'][1:]
    par = 'lpa' if v['parent'] == 'rpa' else (LEFTMAP[v['parent']][0] if v['parent'] in LEFTMAP else 'l' + v['parent'][1:])
    if v['parent'] == 'rpa':
        q = np.vstack([LH, q[1:]])
    nm = LEFTMAP[v['id']][1] if v['id'] in LEFTMAP else v['name'].replace('Right middle lobe', 'Lingular').replace('Right', 'Left')
    lv = add(lid, nm, q, np.asarray(v['dw']) * 0.95, par, lobe=v['lobe'].replace('r_', 'l_').replace('middle', 'lingula'),
             sprout=v.get('sprout', False), extrap=True, occluded=[1],
             **({'key': v['key'], 'tier': v['tier']} if v.get('key') else {}))
    LEFT.append(lv)
print('left (mirrored) vessels', len(LEFT))

# ---------------------------------------------------------------- peripheral arteries (grown)
# The lumen tree stops where the arteries fall below what the CT resolves,
# 4-5 mm calibre, well short of the pleura. On an angiogram the arteries run
# on, tapering and dividing, almost to the lung edge. Each terminal branch is
# carried on through its own lobe: three generations of paired branches,
# each about four-fifths the calibre of its parent, aimed away from the
# hilum and stopping short of the pleura.
LAB2 = TS2['lab2']
ZC = (np.arange(LAB2.shape[0]) * 2.0 + ORG[2])[:, None, None]
GMASK = {12: LAB2 == 12, 13: LAB2 == 13, 14: LAB2 == 14,
         'rl': np.isin(LAB2, [12, 13, 14]),
         'l_lower': (LAB2 == 11), 'l_upper': (TS2['cavL'] & (LAB2 != 11) & (ZC >= -335)) | (LAB2 == 10)}
GMASK['l_any'] = GMASK['l_lower'] | GMASK['l_upper']
def gidx(P):
    return np.clip(np.round((np.atleast_2d(P) - ORG) / 2.0).astype(int)[:, ::-1], 0, np.array(LAB2.shape) - 1)
def in_mask(m, P):
    k = gidx(P); return m[k[:, 0], k[:, 1], k[:, 2]]
def reach(m, p, d, cap=140.0):
    t = 0.0
    while t < cap:
        if not in_mask(m, p + d * (t + 2.0))[0]:
            break
        t += 2.0
    return t
RNG = np.random.default_rng(11)
def unit(x):
    return x / (np.linalg.norm(x) + 1e-9)
def perp(d):
    a = np.array([1.0, 0, 0]) if abs(d[0]) < 0.8 else np.array([0, 1.0, 0])
    e1 = unit(np.cross(d, a)); e2 = np.cross(d, e1)
    return e1, e2
GROWN = []
def grow(parent, p, d, D, m, hil, gen, lobe, extra, fallback=None):
    R = reach(m, p, d)
    stub = False
    if R < 9 and gen == 0 and fallback is not None:
        # no room in its own lobe: a short taper only, never into the next lobe
        m = fallback; R = min(max(reach(m, p, d), 16.0), 22.0); stub = True
    if R < 9 or D < 1.0:
        return
    frac = (0.42, 0.5, 0.82)[gen]
    L = max(6.0, min(R * frac, 70.0))
    if gen == 2 or stub:
        L = max(6.0, R - 7.0) if not stub else R
    e1, e2 = perp(d)
    n = max(3, int(L / 2.5))
    ts_ = np.linspace(0, 1, n)
    bend = (e1 * RNG.normal() + e2 * RNG.normal()) * 0.05 * L
    pts = p + np.outer(ts_, d * L) + np.outer(np.sin(np.pi * ts_), bend)
    # keep it inside the lobe: cut where it leaves
    inside = in_mask(m, pts) | (gen == 0)
    if not inside[1:].all():
        cut = int(np.argmin(inside[1:])) + 1
        pts = pts[:max(cut, 2)]
    if len(pts) < 2 or length(pts) < 4:
        return
    dw = np.linspace(D, D * (0.8 if gen < 2 and not stub else 0.5), len(pts))
    vid_ = f'{parent}_p{gen}{len(GROWN) % 1000}'
    v = add(vid_, ('Right' if lobe.startswith('r') else 'Left') + ' peripheral branch', pts, dw, parent,
            lobe=lobe, grown=True, sprout=gen == 2 or stub, **extra)
    GROWN.append(v)
    if gen == 2 or stub:
        return
    end, dir_ = pts[-1], unit(pts[-1] - pts[-2])
    out = unit(end - hil)
    axis = unit(RNG.normal(size=3)); axis = unit(axis - axis.dot(dir_) * dir_)
    for sgn in (1, -1):
        a = np.radians(RNG.uniform(20, 34))
        cd = unit(dir_ * np.cos(a) + axis * np.sin(a) * sgn)
        cd = unit(0.75 * cd + 0.25 * out)
        grow(vid_, end, cd, D * 0.74, m, hil, gen + 1, lobe, extra)
kids_now = {}
for v in RIGHT + LEFT:
    kids_now.setdefault(v['parent'], []).append(v['id'])
for v in RIGHT + LEFT:
    if v['id'] in kids_now:
        continue
    P = np.asarray(v['pts']) - OFF
    if len(P) < 3:
        continue
    left = v['id'].startswith('l')
    hil = LH if left else np.asarray(A['rpa'][-1])
    d0 = unit(P[-1] - P[-3]); d0 = unit(0.8 * d0 + 0.2 * unit(P[-1] - hil))
    if left:
        m = GMASK['l_lower'] if v['lobe'] == 'l_lower' else GMASK['l_upper']
        if not in_mask(m, P[-1])[0]:
            m = GMASK['l_any']
    else:
        lb = int(in_mask(LAB2, P[-1])[0])
        m = GMASK[lb] if lb in (12, 13, 14) else GMASK['rl']
    extra = {'extrap': True, 'occluded': list(v.get('occluded', []))} if left else {}
    if not extra.get('occluded'):
        extra.pop('occluded', None)
    grow(v['id'], P[-1], d0, float(v['dw'][-1]) * 0.9, m, hil, 0, v['lobe'], extra,
         fallback=GMASK['l_any'] if left else GMASK['rl'])
    v['sprout'] = False
print('grown peripheral branches: %d right, %d left' % (sum(1 for g in GROWN if g['lobe'][0] == 'r'), sum(1 for g in GROWN if g['lobe'][0] == 'l')))

# ---------------------------------------------------------------- clot
a = np.load('ct.npy', mmap_mode='r')
clot = np.load('clot_full.npy')                 # (z from 120, y, x) at CT resolution, x < 322 only
z0 = 120
kk, jj, ii = np.nonzero(clot)
P = np.stack([ORG[0] + ii * 0.9746, ORG[1] + jj * 0.9746, ORG[2] + (kk + z0) * 0.7], 1)
c0 = P.mean(0)
u = np.linalg.svd(P - c0, full_matrices=False)[2][0]
if np.dot(u, RH - B) < 0:
    u = -u                                      # from the bifurcation toward the right hilum
t = (P - c0) @ u
bins = np.arange(t.min(), t.max() + 3, 3.0)
cl_pts, cl_d = [], []
for a0 in bins[:-1]:
    sel = (t >= a0) & (t < a0 + 3)
    if sel.sum() < 30:
        continue
    q = P[sel]
    area = sel.sum() * 0.9746 * 0.9746 * 0.7 / 3.0
    cl_pts.append(q.mean(0)); cl_d.append(2 * np.sqrt(area / np.pi))
cl_pts, cl_d = np.array(cl_pts), np.array(cl_d)
print('clot: %.1f mL, %d sections along %.0f mm, diameters %s' % (len(P) * 0.9746**2 * 0.7 / 1000, len(cl_pts), t.max() - t.min(), np.round(cl_d, 0)))
CLOTS = []


def add_clot(cid, name, pts, d, parent, variants, **kw):
    v = add(cid, name, pts, d, parent, clot=True, inflow=True, variants=variants, **kw)
    CLOTS.append(v)


add_clot('clot_saddle_r', 'Saddle embolus — right limb', cl_pts, np.minimum(cl_d, np.interp(np.arange(len(cl_d)), [0, len(cl_d) - 1], [rpa_d.max() - 3, rpa_d.min() - 2])),
         'rpa', [1], key=True, tier=1, danger=True,
         note='This patient’s thrombus: astride the bifurcation and down the proximal right pulmonary artery, with contrast running around it.')
lpa_v = [v for v in VESSELS if v['id'] == 'lpa'][0]
lp = np.asarray(lpa_v['pts']) - OFF
add_clot('clot_saddle_l', 'Saddle embolus — left limb', lp[3:], np.asarray(lpa_v['dw'][3:]) - 1.0, 'lpa', [1],
         key=True, tier=1, danger=True,
         note='Occlusive clot from the origin of the left pulmonary artery: nothing beyond it fills, and the left lung is not perfused.')


# the teaching patterns on this patient's arteries
def vessel(vid_):
    return [v for v in VESSELS if v['id'] == vid_][0]


def first_mm(vid_, mm):
    v = vessel(vid_); p = np.asarray(v['pts']) - OFF
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    k = max(2, int(np.searchsorted(d, mm)))
    return p[:k], np.asarray(v['dw'][:k])


p, d = first_mm('r_lower', 32); add_clot('clot_rll', 'Right lower lobe thrombus', p, d - 1.0, 'r_lower', [2], key=True, tier=1, danger=True,
                                         note='Thrombus in the right lower lobe artery, with basal segments cut off beyond it.')
p, d = first_mm('l_lower', 32); add_clot('clot_lll', 'Left lower lobe thrombus', p, d - 1.0, 'l_lower', [2], key=True, tier=1, danger=True,
                                         note='Thrombus in the left lower lobe artery.')
rp = np.asarray(vessel('rpa')['pts']) - OFF
add_clot('clot_rmain', 'Right main thrombus', rp[6:], np.asarray(vessel('rpa')['dw'][6:]) - 1.0, 'rpa', [3], key=True, tier=1,
         danger=True, note='Occlusive thrombus in the right pulmonary artery: the middle and lower lobes beyond it do not fill.')
p, d = first_mm('r_interlobar', 30); add_clot('clot_rint', 'Right interlobar thrombus', p, d - 1.0, 'r_interlobar', [3])

# occlusions for the teaching patterns
def mark(root_id, pattern):
    ids = {root_id}; changed = True
    while changed:
        changed = False
        for v in VESSELS:
            if v.get('parent') in ids and v['id'] not in ids and not v.get('clot'):
                ids.add(v['id']); changed = True
    for v in VESSELS:
        if v['id'] in ids and not v.get('clot'):
            v.setdefault('occluded', [])
            if pattern not in v['occluded']:
                v['occluded'].append(pattern)


# pattern 2: basal branches beyond both lower lobe clots
for side in ('r', 'l'):
    lw = vessel(side + '_lower')
    kids_l = [v['id'] for v in VESSELS if v.get('parent') == lw['id'] and not v.get('clot')]
    for k in kids_l[:max(1, len(kids_l) // 2)]:
        mark(k, 2)
# pattern 3: middle and lower lobes beyond the right main clot
for k in ('r_middle', 'r_middle2', 'r_interlobar'):
    if any(v['id'] == k for v in VESSELS):
        mark(k, 3)

# ---------------------------------------------------------------- meshes: bones, body, airway, lungs, lung parenchyma
import meshes
TSN = {int(k): v for k, v in json.load(open('ts/names.json')).items()}
BONES, SOFT, ORGANS = [], [], []
# bones: TotalSegmentator's, each on the CT lattice
meshes.SPC = SPC_CT
TSA = np.asarray(TS_LAB)
objs = ndi.find_objects(TSA)
BONE_LABELS = list(range(29, 48)) + [69, 70, 71, 72, 73, 74] + list(range(92, 117))
tot = 0
for k in BONE_LABELS:
    sl = objs[k - 1] if k - 1 < len(objs) else None
    if sl is None:
        continue
    sl = tuple(slice(max(s_.start - 4, 0), s_.stop + 4) for s_ in sl)
    m = TSA[sl] == k
    if m.sum() < 1500:
        continue
    o_ = ORG + np.array([sl[2].start, sl[1].start, sl[0].start]) * SPC_CT
    grid = 3.8 if 92 <= k <= 115 else (4.6 if k <= 47 or k == 116 else 5.6)
    r = mesh_of(m, o_, grid, sigma=0.8, min_tris=30)
    if r is None or len(r[1]) == 0:
        continue
    nm = TSN[k].replace('vertebrae_', 'Vertebra ').replace('rib_', 'Rib ').replace('_', ' ')
    BONES.append(dict(id='b_' + TSN[k], name=nm[0].upper() + nm[1:], mesh=encode(r[0], r[1], OFF))); tot += len(r[1])
print('bones', len(BONES), 'tris', tot)
# body outline from the CT (2 mm zoom grid)
meshes.SPC = np.array([2.0, 2.0, 2.0])
o = np.load('organs2mm.npz'); body = o['body']
rb = mesh_of(body, ORG, 13.0, sigma=1.0)
SOFT.append(dict(id='body', name='Body', soft=1.0, mesh=encode(rb[0], rb[1], OFF)))
# aerated lung (TotalSegmentator lobes) and the airway: air where the body mesh counts tissue
lab2 = TS2['lab2']
LUNGL = [10, 11, 12, 13, 14]
rl = mesh_of(np.isin(lab2, LUNGL), ORG, 8.0, sigma=0.8)
SOFT.append(dict(id='lungs', name='Aerated lung', soft=-0.82, mesh=encode(rl[0], rl[1], OFF)))
rt = mesh_of(lab2 == 16, ORG, 3.0, sigma=0.7)
SOFT.append(dict(id='airway', name='Trachea', soft=-1.0, mesh=encode(rt[0], rt[1], OFF)))
print('body tris', len(rb[1]), 'lung tris', len(rl[1]), 'airway tris', len(rt[1]))

# lung parenchyma (capillary phase). Each lobe is split between the arteries
# that supply it, cut finely enough that every clot pattern's occluded branches
# have territories of their own: a run then shows the wedge-shaped perfusion
# defect beyond a clot, not just the missing arteries.
LV = [v for v in VESSELS if not v.get('clot') and v['id'] not in ('pa_main', 'rpa', 'lpa')]
BYID = {v['id']: v for v in VESSELS}
kids_v = {}
for v in LV:
    kids_v.setdefault(v['parent'], []).append(v['id'])
def depth(vid_):
    d_, p_ = 0, BYID[vid_]['parent']
    while p_ not in ('rpa', 'lpa', 'pa_main', None):
        d_ += 1; p_ = BYID[p_]['parent']
    return d_
CUT = {v['id'] for v in LV if depth(v['id']) <= 2 and sum(length(np.asarray(BYID[j]['pts'])) for j in [v['id']]) > 0}
for v in LV:                                     # every occlusion root and its ancestors
    for pat in v.get('occluded', []):
        par = BYID.get(v['parent'])
        if par is None or pat not in par.get('occluded', []):
            j = v['id']
            while j in BYID and j not in ('rpa', 'lpa', 'pa_main'):
                CUT.add(j); j = BYID[j]['parent']
# split any territory that would hold more than ~220 mm of arteries into its
# branches (each branch of 35 mm or more becomes a territory of its own)
def sublen_v(vid_):
    return length(np.asarray(BYID[vid_]['pts'])) + sum(sublen_v(c) for c in kids_v.get(vid_, []))
for _ in range(6):
    def own_len(c):
        return length(np.asarray(BYID[c]['pts'])) + sum(own_len(k) for k in kids_v.get(c, []) if k not in CUT)
    grew = False
    for c in list(CUT):
        if own_len(c) > 320:
            for k in kids_v.get(c, []):
                if k not in CUT and sublen_v(k) >= 35:
                    CUT.add(k); grew = True
    if not grew:
        break
def owner(vid_):
    j = vid_
    while j not in CUT:
        j = BYID[j]['parent']
    return j
SEEDP = {}
for v in LV:
    SEEDP.setdefault(owner(v['id']), []).append(np.asarray(v['pts']) - OFF)
SEEDP = {k: np.vstack(p_) for k, p_ in SEEDP.items()}
# which lobes each territory is cut from: on the right, every lobe that holds
# a fair part of the seed's arteries (TotalSegmentator lobes, dilated a little
# to take the hilar ends); on the left, by the group the arteries were fitted to
upperL = TS2['cavL'] & (lab2 != 11) & ((np.arange(lab2.shape[0]) * 2.0 + ORG[2])[:, None, None] >= -335)
LOBES = {'r_upper': lab2 == 12, 'r_middle': lab2 == 13, 'r_lower': lab2 == 14,
         'l_lower': lab2 == 11, 'l_upper': upperL | (lab2 == 10)}
LNAME = {'r_upper': 'Right upper lobe', 'r_middle': 'Right middle lobe', 'r_lower': 'Right lower lobe',
         'l_lower': 'Left lower lobe', 'l_upper': 'Left upper lobe and lingula'}
DIL = {k: ndi.binary_dilation(m, iterations=2) for k, m in LOBES.items() if k.startswith('r')}
def inside(m, P):
    ijk = np.clip(np.round((P - ORG) / 2.0).astype(int)[:, ::-1], 0, np.array(lab2.shape) - 1)
    return m[ijk[:, 0], ijk[:, 1], ijk[:, 2]]
BYLOBE = {}
for sid, P in SEEDP.items():
    if sid.startswith('l'):
        BYLOBE.setdefault('l_lower' if BYID[sid]['lobe'] == 'l_lower' else 'l_upper', {})[sid] = P
        continue
    fr = {k: float(inside(m, P).mean()) for k, m in DIL.items()}
    for k, f_ in fr.items():
        if f_ >= 0.2 or (f_ == max(fr.values()) and f_ > 0):
            BYLOBE.setdefault(k, {})[sid] = P
print({k: sorted(v) for k, v in BYLOBE.items()})
ntri = 0
for lk, sd in BYLOBE.items():
    parts = territory_meshes(LOBES[lk], ORG, 8.0, sd, soften=5.0, sigma=0.9, min_tris=30)
    for sid, (vv, ff, frac) in parts.items():
        nm = BYID[sid]['name']
        ORGANS.append(dict(id='o_' + sid + ('_' + lk.split('_')[1] if sum(sid in d_ for d_ in BYLOBE.values()) > 1 else ''), name=LNAME[lk] + ' — ' + nm[0].lower() + nm[1:] + ' territory', organ='lung',
                           feeders=[sid], tint='pulmonary', scale=0.0065, delay=0.5, soft=0, share=round(frac, 3),
                           lobe=lk, mesh=encode(vv, ff, OFF), **({'extrap': True} if lk.startswith('l') else {})))
        ntri += len(ff)
print([(o_['id'], o_['share'], o_['lobe']) for o_ in ORGANS])
print('lung territories', len(ORGANS), 'tris', ntri, {lk: len(sd) for lk, sd in BYLOBE.items()})

# ---------------------------------------------------------------- junctions
# Every tube is closed with flat caps, and the angiogram integrates path
# length, so where a parent ends and its branches begin at the same point the
# overlapping ends read as a dark bead. Narrow the parent into the division
# and let each branch widen out of it, as real dichotomous divisions do.
_by = {v['id']: v for v in VESSELS}
_kids = {}
for v in VESSELS:
    if v.get('parent') in _by and not v.get('clot'):
        _kids.setdefault(v['parent'], []).append(v)
for pid, ks in _kids.items():
    p = _by[pid]
    if p.get('clot') or len(p['pts']) < 3:
        continue
    endp = np.asarray(p['pts'][-1]); r_end = p['dw'][-1] / 2
    at_end = [c for c in ks if np.linalg.norm(np.asarray(c['pts'][0]) - endp) < max(1.5, r_end)]
    if not at_end:
        continue
    p['dw'][-1] = round(p['dw'][-1] * 0.7, 2); p['dw'][-2] = round(p['dw'][-2] * 0.88, 2)
    p['w'][1] = p['dw'][-1]
    for c in at_end:
        if len(c['dw']) >= 3:
            c['dw'][0] = round(c['dw'][0] * 0.72, 2); c['dw'][1] = round(c['dw'][1] * 0.9, 2)
            c['w'][0] = c['dw'][0]

# ---------------------------------------------------------------- runs
allR = np.vstack([np.asarray(v['pts']) for v in RIGHT + [g for g in GROWN if g['lobe'][0] == 'r']])
allL = np.vstack([np.asarray(v['pts']) for v in LEFT + [g for g in GROWN if g['lobe'][0] == 'l']])
both = np.vstack([allR, allL])
runs = dict(pe_main=dict(center=np.round(0.5 * (both.min(0) + both.max(0)), 1).tolist(),
                         fov=float(np.ceil((both.max(0)[[0, 2]] - both.min(0)[[0, 2]]).max() * 1.15 / 10) * 10)),
            pe_right=dict(center=np.round(0.5 * (allR.min(0) + allR.max(0)), 1).tolist(),
                          fov=float(np.ceil((allR.max(0)[[0, 2]] - allR.min(0)[[0, 2]]).max() * 1.25 / 10) * 10)),
            pe_left=dict(center=np.round(0.5 * (allL.min(0) + allL.max(0)), 1).tolist(),
                         fov=float(np.ceil((allL.max(0)[[0, 2]] - allL.min(0)[[0, 2]]).max() * 1.25 / 10) * 10)))
print('runs', runs)

data = dict(
    meta=dict(source='CT pulmonary angiogram (0.7 mm), segmented here: pulmonary arterial lumen by intensity from the main pulmonary artery, '
                     'thrombus as the low-density filling defect inside it, body outline by threshold; bones, lung lobes and airway from '
                     'TotalSegmentator on the same CT.',
              extrapolated='The left pulmonary artery beyond its origin and the left lung arteries (occluded and not opacified on the CT) '
                           'are the right arteries mirrored and fitted into this patient’s left hemithorax (aerated lower lobe, collapsed upper lobe); '
                           'the clot patterns other than this patient’s are teaching patterns on these arteries.',
              frame='model frame, mm: x patient left, y posterior, z cranial; CT LPS + ' + str(np.round(OFF, 2).tolist())),
    vessels=VESSELS, organs=ORGANS, bones=BONES, soft=SOFT, runs=runs)
js = ('/* patient-pe.js — a patient’s pulmonary arteries, thrombus, lungs and skeleton for the PE case.\n'
      '   Generated by tools/patient_pe/export_pe.py. Do not edit by hand. */\n'
      '(function (global) {\n  global.PatientPE = ' + json.dumps(data, separators=(',', ':')) + ';\n})(window);\n')
open('patient-pe.js', 'w').write(js)
print('wrote patient-pe.js %d KB: %d vessels (%d clot), %d bones, %d organ meshes' % (len(js) / 1024, len(VESSELS), len(CLOTS), len(BONES), len(ORGANS)))
