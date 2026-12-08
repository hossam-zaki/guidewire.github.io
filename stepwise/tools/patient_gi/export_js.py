import pickle, json, numpy as np
from scipy import ndimage as ndi
from scipy.spatial import ConvexHull
from skimage.measure import approximate_polygon
d = pickle.load(open('extended.pkl', 'rb')); N = d['N']; OFF = np.array(d['OFF'])

def resample(P, step):
    L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    if L[-1] < 1e-6: return P[:1], L[:1]
    s = np.linspace(0, L[-1], max(2, int(np.ceil(L[-1] / step)) + 1))
    Q = np.stack([np.interp(s, L, P[:, k]) for k in range(3)], 1)
    return Q, s

ARCADE = {'p_spda', 'p_ipda', 'p_rgea', 'p_lgea', 'p_marginal', 'p_marg_tc', 'p_marg_sig', 'p_mca_r', 'p_mca_l', 'p_rc_asc', 'p_rc_desc', 'p_ic_colic', 'p_ic_ileal', 'p_lc_desc'}
out = []
for vid, v in N.items():
    P = np.asarray(v['P'], float); R = np.asarray(v['R'], float)
    # radius: points still inside the parent at the origin take the first value outside it
    if v['parent'] is not None and not v.get('ids') == []:
        rpar = R[0]; dist = np.linalg.norm(P - P[0], axis=1)
        inside = dist < rpar * 0.95
        if inside.any() and (~inside).any():
            R = R.copy(); R[inside] = R[~inside][0]
    L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    Q, s = resample(P, 1.0)
    Rq = np.interp(s, L, R)
    if len(Q) > 6:
        sig = 2.0 if not v.get('extrap') or v.get('ids') else 1.2
        Qs = ndi.gaussian_filter1d(Q, sig, axis=0, mode='nearest'); Qs[0] = Q[0]; Qs[-1] = Q[-1]
        Rq = ndi.gaussian_filter1d(Rq, 3.0, mode='nearest')
    else:
        Qs = Q
    step = 3.0 if s[-1] > 30 else 2.0
    Qo, so = resample(Qs, step)
    Ro = np.interp(so, s, Rq)
    D = 2 * Ro + 0.6
    D = np.where(D < 6, D * 0.85, D)
    D = np.maximum(D, 0.9)
    # the first few millimetres of a branch lie inside its parent's lumen, where
    # the distance map still measures the parent: hold them to the branch's own calibre
    if v['parent'] is not None and len(D) > 3:
        rpar = float(np.asarray(v['R'])[0]) if v.get('ids') else 0.0
        dist = np.linalg.norm(Qo - Qo[0], axis=1)
        after = D[(dist > rpar + 2) & (dist < rpar + 17)]
        if len(after):
            ref = float(np.median(after))
            D = np.where(dist <= rpar + 2, np.minimum(D, ref), D)
        if v['grp'] != 'aorta':
            D = np.minimum(D, 1.3 * float(np.median(D)))
    pts = (Qo + OFF).round(1).tolist()
    rec = dict(id=vid, name=v['name'], abbr=v.get('abbr'), parent=v['parent'], grp=v['grp'],
               pts=pts, dw=np.round(D, 2).tolist(), w=[round(float(D[0]), 2), round(float(D[-1]), 2)])
    if vid in ARCADE: rec['arcade'] = True
    for k in ('key', 'tier', 'lp', 'ldir', 'danger', 'note', 'sprout', 'extrap', 'generated'):
        if v.get(k) is not None and v.get(k) is not False: rec[k] = v[k]
    out.append(rec)
byid = {r['id']: r for r in out}
# parents first
order = []; seen = set()
def visit(r):
    if r['id'] in seen: return
    if r['parent'] and r['parent'] in byid: visit(byid[r['parent']])
    seen.add(r['id']); order.append(r)
for r in out: visit(r)
out = order

# ---- organ stains from the masks (coronal outline + mean thickness) ----
vol = np.load('vol.npz'); sim = vol['sim']; org = vol['origin']
SPC = np.array([0.7109375, 0.7109375, 3.0])
def stain(lab):
    k, j, i = np.nonzero(sim == lab)
    x = org[0] + i * SPC[0]; y = org[1] + j * SPC[1]; z = org[2] + k * SPC[2]
    pts2 = np.stack([x, z], 1)
    hull = ConvexHull(pts2[::7])
    poly = pts2[::7][hull.vertices]
    poly = approximate_polygon(np.vstack([poly, poly[:1]]), tolerance=4.0)[:-1]
    # area of the projection (x,z) on a 2 mm grid to get the mean thickness
    gx = np.floor((x - x.min()) / 2).astype(int); gz = np.floor((z - z.min()) / 3).astype(int)
    area = len(set(zip(gx.tolist(), gz.tolist()))) * 2 * 3
    volm = len(x) * SPC.prod()
    ym = float(y.mean())
    outline = [[round(float(p[0] + OFF[0]), 1), round(ym + OFF[1], 1), round(float(p[1] + OFF[2]), 1)] for p in poly]
    return outline, round(volm / area, 1), round(volm / 1000)
liver_o, liver_d, lv = stain(2); spleen_o, spleen_d, sv = stain(3)
stains = [
    dict(id='p_liver', name='Liver', procs=['gi'], feeders=['p_rha_ant', 'p_rha_post', 'p_lha', 'p_seg4'], scale=0.0011, tint='hepatic', outline=liver_o, depth=liver_d),
    dict(id='p_spleen', name='Spleen', procs=['gi'], feeders=['p_spl_sup', 'p_spl_inf'], scale=0.0032, tint='celiac', outline=spleen_o, depth=spleen_d)]
print('liver', lv, 'mL depth', liver_d, len(liver_o), 'pts; spleen', sv, 'mL depth', spleen_d, len(spleen_o))

# ---- subtree boxes for runs ----
kids = {}
for r in out:
    if r['parent']: kids.setdefault(r['parent'], []).append(r['id'])
def sub(vid):
    s = [vid]
    for c in kids.get(vid, []): s += sub(c)
    return s
def box(ids, pad=1.12, lo=170, hi=470):
    P = np.concatenate([np.array(byid[i]['pts']) for i in ids])
    mn, mx = P.min(0), P.max(0); c = (mn + mx) / 2
    fov = float(np.clip(max(mx[0] - mn[0], mx[2] - mn[2]) * pad, lo, hi))
    return [round(float(v), 1) for v in c], round(fov)
byid = {r['id']: r for r in out}
def along(vid, frac):
    P = np.array(byid[vid]['pts']); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    return P[int(np.searchsorted(L, frac * L[-1]).clip(0, len(P) - 1))]
runs = {}
ao = np.array(byid['p_aorta']['pts']); cel0 = np.array(byid['p_celiac']['pts'][0])
runs['gi_aorto'] = dict(center=[0.0, round(float(cel0[1]), 1), round(float((cel0[2] + byid['p_aorta']['pts'][-1][2]) / 2 - 15), 1)], fov=400)
runs['gi_celiac'] = dict(zip(['center', 'fov'], box(sub('p_celiac'))))
runs['gi_cha'] = dict(zip(['center', 'fov'], box(sub('p_cha'), lo=190, hi=240)))
runs['gi_sma'] = dict(zip(['center', 'fov'], box(sub('p_sma'))))
runs['gi_ima'] = dict(zip(['center', 'fov'], box(sub('p_ima'))))

# ---- bleeding sources on this patient's vessels ----
def off(p, d): return [round(float(p[k] + d[k]), 1) for k in range(3)]
g = along('p_gda', 0.7); lg = along('p_lgastric', 0.82); rc = along('p_rc_asc', 0.3)
sg = along('p_sigmoid', 0.93); ce = along('p_ic_cecal_ant', 0.8)
bleeds = [
    dict(n=1, feeder='p_gda', c=off(g, [-5, -4, 0]), r=7, runLabel='Superselective GDA'),
    dict(n=2, feeder='p_lgastric', c=off(lg, [3, -5, 0]), r=7, runLabel='Superselective LGA'),
    dict(n=3, feeder='p_right_colic', c=off(rc, [-6, 0, 0]), r=6, runLabel='Superselective RCA'),
    dict(n=4, feeder='p_sigmoid', c=off(sg, [5, 0, -2]), r=6, runLabel='Superselective sigmoid'),
    dict(n=5, feeder='p_ileocolic', c=off(ce, [-4, -2, 0]), r=5.5, runLabel='Superselective ileocolic')]
for b in bleeds:
    root = byid[b['feeder']]['pts'][0]
    c = np.array(b['c']); cc = (c * 0.65 + np.array(root) * 0.35)
    span = np.linalg.norm((c - np.array(root))[[0, 2]])
    b['center'] = [round(float(v), 1) for v in cc]; b['fov'] = int(np.clip(span * 1.9 + 70, 170, 260))
meta = dict(source='Contrast CT angiogram (arterial phase), 0.71 x 0.71 x 3 mm, segmented in 3D Slicer with TotalSegmentator masks and threshold growing; centerlines by skeletonization.',
            frame='Model frame = LPS (x patient left, y posterior, z cranial), mm, shifted so the aortic bifurcation sits at (0, 27, 0).',
            offsetLPS=[round(float(v), 2) for v in OFF], extrapolated='Vessels with extrap: true continue beyond what the CTA resolved.')
data = dict(meta=meta, vessels=out, stains=stains, runs=runs, bleeds=bleeds)
js = ('/* patient-gi.js — patient-derived visceral arterial anatomy for the GI bleed module.\n'
      '   Generated by tools/patient_gi/ from a segmented CTA. Do not edit by hand: re-run the tools.\n'
      '   Coordinates are in the model frame: x patient left, y posterior, z cranial, millimetres. */\n'
      '(function (global) {\n  global.PatientGI = ' + json.dumps(data, separators=(',', ':')) + ';\n})(typeof window !== "undefined" ? window : this);\n')
open('patient-gi.js', 'w').write(js)
print('vessels', len(out), 'bytes', len(js), 'runs', runs, '\nbleeds', [(b['n'], b['feeder'], b['center'], b['fov']) for b in bleeds])
