"""Step 3: what the CT does not show -> extended.pkl and grid.npz.

Every vessel added here carries extrap: True.

- The top of the scan cuts through the liver and spleen. Both are closed with
  a dome above the last slice (the cut surface drawn in, like a cap), so their
  blush and the vessels in them do not end on a flat line. The skin, the lungs
  and the spine are carried up round the dome too.
- The right hepatic is split where the cystic artery leaves it, so that a
  catheter "beyond the cystic" is a position of its own.
- The cystic (to this patient's gallbladder), the right gastric (from the left
  hepatic along this patient's lesser curve, meeting the left gastric carried
  down from the top of the scan), the left hepatic's lateral-section and
  segment 4 (middle hepatic) branches, and the falciform artery (to the
  anterior abdominal wall) are laid out on this patient's organs.
- The intrahepatic arteries: each terminal hepatic branch is given the part of
  the liver nearest to it, and a tree is grown into that part by repeated
  halving (each branch aims at the centre of the region it supplies, then the
  region is split in two across its long axis), four generations deep.
- Teaching variants: a replaced right hepatic from this patient's SMA to the
  cystic origin, and a replaced left hepatic from the left gastric to the left
  hepatic's division. model.js re-roots the branches onto them.
"""
import json, pickle
import numpy as np
from scipy import ndimage as ndi
from scipy.interpolate import splprep, splev
from skimage.graph import MCP_Geometric

meta = json.load(open('meta.json'))
ORG = np.array(meta['origin']); SPC = np.array(meta['spacing'])      # x, y, z
lab = np.load('lab.npy', mmap_mode='r')
NAMES = {int(k): v for k, v in json.load(open('names.json')).items()}
BYNAME = {v: k for k, v in NAMES.items()}
A = pickle.load(open('arteries.pkl', 'rb'))
V = A['vessels']
BY = {v['id']: v for v in V}
RNG = np.random.default_rng(90)

# ---------------------------------------------------------------- 2 mm grid, with domes above the scan
G = 2.0
NX, NY = int(lab.shape[2] * SPC[0] / G), int(lab.shape[1] * SPC[1] / G)
NZ_CT = int(lab.shape[0] * SPC[2] / G)
DOME = 66                                     # up to 130 mm above the last slice: the dome, and the chest round it
NZ = NZ_CT + DOME
gx = ORG[0] + np.arange(NX) * G; gy = ORG[1] + np.arange(NY) * G; gz = ORG[2] + np.arange(NZ) * G
xi = np.clip(np.round((gx - ORG[0]) / SPC[0]).astype(int), 0, lab.shape[2] - 1)
yi = np.clip(np.round((gy - ORG[1]) / SPC[1]).astype(int), 0, lab.shape[1] - 1)
zi = np.clip(np.round((gz[:NZ_CT] - ORG[2]) / SPC[2]).astype(int), 0, lab.shape[0] - 1)
LAB2 = np.zeros((NZ, NY, NX), np.uint8)
LAB2[:NZ_CT] = np.asarray(lab)[zi][:, yi][:, :, xi]


def gidx(P):
    P = np.atleast_2d(P)
    return np.clip(np.round((P - ORG) / G).astype(int)[:, ::-1], 0, np.array(LAB2.shape) - 1)


def g2p(idx):
    return ORG + np.asarray(idx, float)[..., ::-1] * G


def dome(mask, Rc):
    """close a mask cut by the top of the scan with a cap: above the last
    slice, keep what lies deeper inside the last section than dz^2 / (2 Rc)"""
    m = mask.copy()
    top = mask[NZ_CT - 1]
    if not top.any():
        return m
    d2 = ndi.distance_transform_edt(top) * G
    for k in range(DOME):
        dz = (k + 1) * G
        m[NZ_CT + k] = d2 >= dz * dz / (2 * Rc)
    return m


LIVER_CT = LAB2 == BYNAME['liver']
LIVER = dome(LIVER_CT, 45.0)
SPLEEN = dome(LAB2 == BYNAME['spleen'], 30.0)
GB = LAB2 == BYNAME['gallbladder']
STOM = LAB2 == BYNAME['stomach']
PV = LAB2 == BYNAME['portal_vein_and_splenic_vein']
print('liver %.0f mL (%.0f from the CT), spleen %.0f mL' % (LIVER.sum() * 8e-3, LIVER_CT.sum() * 8e-3, SPLEEN.sum() * 8e-3))


# ---------------------------------------------------------------- helpers
def plen(P):
    return float(np.sum(np.linalg.norm(np.diff(P, axis=0), axis=1))) if len(P) > 1 else 0.0


def unit(x):
    return x / (np.linalg.norm(x) + 1e-9)


def spline(pts, step=2.0, k=3):
    pts = np.asarray(pts, float)
    keep = np.r_[True, np.linalg.norm(np.diff(pts, axis=0), axis=1) > 0.5]
    pts = pts[keep]
    if len(pts) < 3:
        n = max(2, int(plen(pts) / step) + 1)
        return np.array([pts[0] + (pts[-1] - pts[0]) * t for t in np.linspace(0, 1, n)])
    tck, _ = splprep(pts.T, s=0, k=min(k, len(pts) - 1))
    n = max(4, int(plen(pts) / step) + 1)
    return np.array(splev(np.linspace(0, 1, n), tck)).T


def nearest_index(P, q):
    return int(np.argmin(np.linalg.norm(P - q, axis=1)))


def add(vid, name, P, d0, d1, parent, **kw):
    P = np.asarray(P, float)
    v = dict(id=vid, name=name, parent=parent, lps=P, diam=np.linspace(d0, d1, len(P)), extrap=True)
    v.update(kw)
    V.append(v); BY[vid] = v
    return v


def surface_point(mask, q):
    """the voxel of mask nearest q (LPS)"""
    idx = np.argwhere(mask)
    P = g2p(idx)
    return P[np.argmin(np.linalg.norm(P - q, axis=1))]


# ---------------------------------------------------------------- split the right hepatic at the cystic origin
rha = BY['y_rha']
P = rha['lps']
kids = [v for v in V if v['parent'] == 'y_rha']
first_side = min(nearest_index(P, k['lps'][0]) for k in kids) if kids else len(P) // 2
gb_pts = g2p(np.argwhere(GB))
dist_gb = np.array([np.min(np.linalg.norm(gb_pts - p, axis=1)) for p in P[:max(first_side, 6)]])
ic = int(np.clip(np.argmin(dist_gb), 4, max(first_side - 2, 5)))
CYST = P[ic].copy()
rha_d = dict(rha, id='y_rha_d', name='Right hepatic artery, beyond the cystic origin', abbr=None, key=False, tier=2,
             parent='y_rha', lps=P[ic:].copy(), diam=rha['diam'][ic:].copy())
rha['lps'] = P[:ic + 1].copy(); rha['diam'] = rha['diam'][:ic + 1].copy()
V.insert(V.index(rha) + 1, rha_d); BY['y_rha_d'] = rha_d
for k in kids:
    if nearest_index(P, k['lps'][0]) >= ic:
        k['parent'] = 'y_rha_d'
print('cystic origin at', CYST.round(1), 'after %.0f mm of right hepatic' % plen(rha['lps']))

# cystic artery: to the gallbladder neck, then along its wall to the fundus
neck = surface_point(GB, CYST)
gbc = gb_pts.mean(0)
u = np.linalg.svd(gb_pts - gbc)[2][0]
fundus = gb_pts[np.argmax((gb_pts - gbc) @ (u if (neck - gbc) @ u < 0 else -u))]
mid = 0.5 * (neck + fundus) + unit(gbc - g2p(np.argwhere(LIVER)).mean(0)) * 4
cyst = spline([CYST, CYST + 0.5 * (neck - CYST) + np.array([0, -3, 0]), neck, mid, fundus])
add('y_cystic', 'Cystic artery', cyst, 1.7, 1.0, 'y_rha', abbr='CYST', key=True, tier=1, grp='hepatic', danger=True)

# ---------------------------------------------------------------- left hepatic division: lateral section and segment 4
lha = BY['y_lha']
LDIV = lha['lps'][-1].copy()
LIV_P = g2p(np.argwhere(LIVER))
x_fis = LDIV[0]                                         # umbilical fissure: the plane of the left hepatic's division
gb_med = gb_pts[:, 0].max()                             # medial edge of the gallbladder fossa
y_hil = CYST[1]
lat = LIV_P[LIV_P[:, 0] > x_fis + 2]
seg4 = LIV_P[(LIV_P[:, 0] <= x_fis + 2) & (LIV_P[:, 0] > gb_med - 6) & (LIV_P[:, 1] < y_hil - 4)]
print('left lateral %.0f mL, segment 4 %.0f mL' % (len(lat) * 8e-3, len(seg4) * 8e-3))
d_lha = float(np.median(lha['diam'][-6:]))
def toward(p0, c, frac, lift=0.0):
    q = p0 + (c - p0) * frac
    m = 0.5 * (p0 + q) + np.array([0, 0, lift])
    return spline([p0, m, q])
lat_c = lat.mean(0); s4_c = seg4.mean(0)
add('y_lha_lat', 'Left hepatic — lateral section branch', toward(LDIV, lat_c, 0.42, 3), max(d_lha * 0.85, 2.0), 1.8,
    'y_lha', tier=2, grp='hepatic', key=False)
add('y_mha', 'Middle hepatic artery (segment 4)', toward(LDIV, s4_c, 0.45, -2), max(d_lha * 0.75, 1.8), 1.5,
    'y_lha', abbr='MHA', tier=2, grp='hepatic')
# falciform: off the middle hepatic, forward in the ligament to the abdominal wall, then down toward the umbilicus
BODY2 = np.zeros((NZ, NY, NX), bool)
ct = np.load('ct.npy', mmap_mode='r')
BODY2[:NZ_CT] = np.asarray(ct)[zi][:, yi][:, :, xi] > -250
# the patient only (not the table), with the air inside her filled: the lungs and
# bowel gas are drawn as air by their own meshes, not as holes in the skin
_cc, _n = ndi.label(BODY2[:NZ_CT])
BODY2[:NZ_CT] = _cc == (np.argmax(ndi.sum(BODY2[:NZ_CT], _cc, range(1, _n + 1))) + 1)
for _k in range(NZ_CT):
    BODY2[_k] = ndi.binary_fill_holes(BODY2[_k])
mha = BY['y_mha']['lps']
f0 = mha[int(len(mha) * 0.55)]
# liver's anterior surface in the falciform plane at the level of f0
zz = gidx(f0)[0][0]
ys_l = np.where(LIVER[zz, :, gidx(f0)[0][2]])[0]
ys_b = np.where(BODY2[zz, :, gidx(f0)[0][2]])[0]
f1 = np.array([f0[0], g2p([0, ys_l.min(), 0])[1] - 2, f0[2]])
wall_y = g2p([0, ys_b.min(), 0])[1] + 14
zl = gidx(f0 - np.array([0, 0, 70]))[0][0]
mid_x = g2p([0, 0, np.argwhere(BODY2[zl]).mean(0)[1]])[0]      # the body's midline, where the umbilicus is
f2 = np.array([f0[0] + 0.25 * (mid_x - f0[0]), wall_y, f0[2] - 12])
f3 = np.array([mid_x, wall_y + 2, f0[2] - 70])
falc = spline([f0, 0.5 * (f0 + f1), f1, f2, 0.5 * (f2 + f3), f3])
add('y_falciform', 'Falciform artery', falc, 1.2, 0.8, 'y_mha', abbr='FALC', key=True, tier=1, grp='hepatic', danger=True)

# ---------------------------------------------------------------- lesser curve: right gastric, and the left gastric carried down
SURF = STOM & ~ndi.binary_erosion(STOM)
O = lha['lps'][nearest_index(lha['lps'], lha['lps'][0] + unit(lha['lps'][-1] - lha['lps'][0]) * 6)]
Ap = surface_point(SURF, O + np.array([12, -8, -6]))
lga = BY['y_lgastric']
Cp = surface_point(SURF, lga['lps'][-1])
cost = np.where(SURF, 1.0, np.inf)
m = MCP_Geometric(cost, sampling=(G, G, G))
m.find_costs([tuple(gidx(Ap)[0])], [tuple(gidx(Cp)[0])])
curve = g2p(np.array(m.traceback(tuple(gidx(Cp)[0]))))
curve = ndi.gaussian_filter1d(curve, 2.0, axis=0)
out = unit(g2p(np.argwhere(STOM)).mean(0) - curve.mean(0))
curve = curve - out * 3                                   # in the lesser omentum, just off the wall
meet = int(len(curve) * 0.55)
rga = spline(np.vstack([O, 0.5 * (O + curve[0]) + np.array([0, -4, 2]), curve[:meet + 1:3], curve[meet]]))
add('y_rgastric', 'Right gastric artery', rga, 1.6, 1.1, 'y_lha', abbr='RGA', key=True, tier=1, grp='hepatic', danger=True)
lgd = spline(np.vstack([lga['lps'][-1], 0.5 * (lga['lps'][-1] + curve[-1]) + np.array([0, 0, 6]), curve[:meet - 1:-3], curve[meet]]))
add('y_lgastric_lc', 'Left gastric — lesser curve branch', lgd, max(float(lga['diam'][-1]) * 0.9, 2.0), 1.3, 'y_lgastric',
    tier=2, grp='celiac')
print('right gastric %.0f mm, left gastric carried down %.0f mm, meeting at %s' % (plen(rga), plen(lgd), curve[meet].round(1)))

# ---------------------------------------------------------------- teaching variants
sma = BY['y_sma']['lps']
s0 = sma[nearest_index(sma, sma[0] + unit(sma[min(len(sma) - 1, 12)] - sma[0]) * 18)]
pv_main = g2p(np.argwhere(PV))
pv_main = pv_main[pv_main[:, 0] < CYST[0] + 25]
pvc = pv_main.mean(0) if len(pv_main) else CYST + np.array([10, 10, -10])
w1 = s0 + np.array([-10, 4, 10])
w2 = np.array([pvc[0] - 4, pvc[1] + 11, 0.5 * (pvc[2] + CYST[2]) - 4])
rrha = spline([s0, w1, w2, CYST + np.array([4, 6, -4]), CYST])
d_r = float(np.median(rha['diam']))
add('y_rha_repl', 'Replaced right hepatic artery', rrha, d_r * 1.05, d_r, 'y_sma', abbr='rRHA', key=True, tier=1,
    grp='hepatic', variants=[2], teaching=True)
lg = lga['lps']
l0 = lg[int(len(lg) * 0.7)]
wm = 0.5 * (l0 + LDIV) + np.array([0, -8, 4])
rlha = spline([l0, wm, LDIV + np.array([4, 2, -2]), LDIV])
add('y_lha_repl', 'Replaced left hepatic artery', rlha, d_lha * 1.1, d_lha, 'y_lgastric', abbr='rLHA', key=True, tier=1,
    grp='hepatic', variants=[3], teaching=True)
rha['variants'] = [1, 3]; lha['variants'] = [1, 2]
for v in V:                                    # side branches before the variant's re-rooting point go with their trunk
    if v['parent'] == 'y_rha' and v['id'] not in ('y_rha_d', 'y_cystic'):
        v['variants'] = [1, 3]
    if v['parent'] == 'y_lha' and v['id'] not in ('y_lha_lat', 'y_mha'):
        v['variants'] = [1, 2]
print('replaced RHA %.0f mm from the SMA, replaced LHA %.0f mm from the left gastric' % (plen(rrha), plen(rlha)))

# ---------------------------------------------------------------- intrahepatic arteries, grown
def subtree(vid):
    out = [vid]
    for v in V:
        if v['parent'] == vid:
            out += subtree(v['id'])
    return out
right = [i for i in subtree('y_rha_d')]
def tip_free(i):
    # a vessel whose own end is not where another branch starts still ends in liver
    e = BY[i]['lps'][-1]
    return not any(v['parent'] == i and np.linalg.norm(v['lps'][0] - e) < 3 for v in V)
seeds = [i for i in right if tip_free(i)] + ['y_lha_lat', 'y_mha']
seeds = [i for i in seeds if i in BY and not BY[i].get('danger')]
idx_l = np.argwhere(LIVER); LP = g2p(idx_l)
region = np.full(len(LP), -1)
left_lat = LP[:, 0] > x_fis + 2
s4 = (LP[:, 0] <= x_fis + 2) & (LP[:, 0] > gb_med - 6) & (LP[:, 1] < y_hil - 4)
from scipy.spatial import cKDTree
def seedpts(i):
    P = BY[i]['lps']
    return P[len(P) // 2:]
Dm = np.full((len(seeds), len(LP)), np.inf)
for n, i in enumerate(seeds):
    Dm[n] = cKDTree(seedpts(i)).query(LP)[0]
right_idx = [n for n, i in enumerate(seeds) if i in right]
region[left_lat] = seeds.index('y_lha_lat')
region[s4 & ~left_lat] = seeds.index('y_mha')
rest = region < 0
region[rest] = np.array(right_idx)[np.argmin(Dm[right_idx][:, rest], axis=0)]
OWN = {i: LP[region == n] for n, i in enumerate(seeds)}
print('territories:', {i: round(len(p) * 8e-3) for i, p in OWN.items()})

GROWN = []
LBL = {'y_lha_lat': 'Left hepatic', 'y_mha': 'Middle hepatic'}


def inside(P):
    k = gidx(P)
    return LIVER[k[:, 0], k[:, 1], k[:, 2]]


def grow(parent, p, d, S, D, gen, label, maxgen=4):
    if len(S) < 40 or D < 0.6:
        return
    c = S.mean(0)
    L = np.linalg.norm(c - p)
    if L < 4:
        c = S[np.argmax(np.linalg.norm(S - p, axis=1))]; L = np.linalg.norm(c - p)
    frac = 0.62 if gen < maxgen else 0.85
    dirn = unit(0.7 * unit(c - p) + 0.3 * d)
    q = p + dirn * L * frac
    e1 = unit(np.cross(dirn, [0.3, 0.5, 0.8])); e2 = np.cross(dirn, e1)
    bend = (e1 * RNG.normal() + e2 * RNG.normal()) * 0.08 * L * frac
    pts = spline([p, 0.5 * (p + q) + bend, q], step=2.0)
    ok = inside(pts)
    ok[:3] = True
    if not ok.all():
        pts = pts[:max(int(np.argmin(ok)), 3)]
    if plen(pts) < 3:
        return
    vid = 'y_ih%d' % len(GROWN)
    v = add(vid, label + ' — intrahepatic branch', pts, D, D * 0.88, parent, grown=True, grp='hepatic',
            sprout=gen == maxgen, tier=3)
    GROWN.append(v)
    if gen == maxgen:
        return
    end, dir2 = pts[-1], unit(pts[-1] - pts[-2])
    u = np.linalg.svd(S - c, full_matrices=False)[2][0]
    side = (S - c) @ u > 0
    for half in (S[side], S[~side]):
        grow(vid, end, dir2, half, D * 0.82, gen + 1, label, maxgen)


for i in seeds:
    P = BY[i]['lps']
    d0 = unit(P[-1] - P[max(len(P) - 4, 0)])
    D0 = max(min(float(np.median(BY[i]['diam'][-4:])) * 0.85, 2.4), 1.8)
    grow(i, P[-1], d0, OWN[i], D0, 0, LBL.get(i, 'Right hepatic'))
    BY[i]['sprout'] = False
print('grown intrahepatic branches:', len(GROWN))

# ---------------------------------------------------------------- the chest above the scan
# So that the top of the liver does not float on its own above the last slice:
# the body is carried up with the last slice's outline, the spine is continued
# with T12 to T8 (export_y90.py shapes them from L1), and the space round the
# liver dome that is not spine or mediastinum is aerated lung, grown up from
# the lung bases the CT does show.
top = BODY2[NZ_CT - 1].copy()
for k in range(NZ_CT, NZ):
    BODY2[k] = top
def centroid(name):
    idx = np.argwhere(np.asarray(lab) == BYNAME[name])
    return ORG + idx[:, ::-1].mean(0) * SPC
c_l1, c_l2 = centroid('vertebrae_L1'), centroid('vertebrae_L2')
SPINE = []                                         # (name, centre, scale) above L1
c = c_l1.copy()
for nm, step, sc in (('T12', [1.0, 7.5, 29.0], 0.95), ('T11', [0.5, 8.0, 27.5], 0.91), ('T10', [0.0, 8.0, 26.0], 0.87),
                     ('T9', [0.0, 7.5, 25.0], 0.84), ('T8', [0.0, 7.0, 24.0], 0.81)):
    c = c + np.array(step); SPINE.append((nm, c.copy(), sc))
sp_z = np.array([c_l1[2]] + [x[1][2] for x in SPINE]); sp_c = np.vstack([c_l1] + [x[1] for x in SPINE])
LUNG2 = np.isin(LAB2, [k for k, n in NAMES.items() if n.startswith('lung_')])
inner = ndi.binary_erosion(top, iterations=7)                    # inside a 14 mm chest wall
seed_l = LUNG2[NZ_CT - 1]
dt_seed = ndi.distance_transform_edt(~seed_l) * G if seed_l.any() else np.zeros_like(top, float)
X, Y = np.meshgrid(gx, gy)                                          # (NY, NX) grids of x and y
mid_x = float(np.interp(gz[NZ_CT - 1], sp_z, sp_c[:, 0]))
for k in range(NZ_CT, NZ):
    z = gz[k]; dz = z - gz[NZ_CT - 1]
    cx, cy = np.interp(z, sp_z, sp_c[:, 0]), np.interp(z, sp_z, sp_c[:, 1])
    spine = (X - cx) ** 2 + (Y - cy) ** 2 < 30 ** 2
    medi = ((X - (mid_x + 12)) / 48) ** 2 + ((Y - (cy - 70)) / 52) ** 2 < 1
    grow = dt_seed <= 8 + 1.2 * dz
    LUNG2[k] = inner & grow & ~LIVER[k] & ~SPLEEN[k] & ~spine & ~medi
print('chest above the scan: lung %.0f mL; spine' % (LUNG2[NZ_CT:].sum() * 8e-3), [x[0] for x in SPINE])

np.savez_compressed('grid.npz', liver=LIVER, liver_ct=LIVER_CT, spleen=SPLEEN, region=np.zeros(1), org=ORG, g=G,
                    lp=LP, owner=np.array(seeds)[region], gb=GB, body=BODY2, lung=LUNG2, nz_ct=NZ_CT,
                    spine_names=np.array([x[0] for x in SPINE]), spine_c=np.array([x[1] for x in SPINE]),
                    spine_s=np.array([x[2] for x in SPINE]), c_l1=c_l1)
pickle.dump(dict(vessels=V, bif=A['bif'], cyst=CYST, ldiv=LDIV, seeds=seeds), open('extended.pkl', 'wb'))
print(len(V), 'vessels in all')
