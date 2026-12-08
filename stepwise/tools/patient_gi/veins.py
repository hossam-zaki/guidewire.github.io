"""Portal venous return for the patient GI case (model frame, mm).

The CTA is arterial phase, so the portal system is not opacified enough to
segment from it. It is laid out here from this patient's arteries instead,
the way the veins actually run with them:

- mesenteric, colic, gastric and intrahepatic portal veins accompany their
  arteries (venae comitantes), so they follow the artery's centreline with a
  small offset, in the direction of venous flow;
- the trunks (splenic vein, SMV, IMV, portal vein) are placed from landmarks
  on this patient's arteries: the splenic vein below the splenic artery and in
  front of the SMA, the SMV to the right of the SMA, the IMV to the left of the
  IMA and aorta, the confluence behind the pancreatic neck, the portal vein
  rising to the porta behind the hepatic artery bifurcation.

Run by export_organs.py, which provides P (patient data), V (artery points in
LPS), OFF, SIM/ORG (liver mask) and VEINS (output list).
"""
import numpy as np

A = {v['id']: np.array(v['pts'], float) for v in P['vessels']}      # model frame
SUB = {}
for v in P['vessels']:
    if v.get('parent'):
        SUB.setdefault(v['parent'], []).append(v['id'])


def subtree(vid, named_only=True):
    out = [vid]
    for c in SUB.get(vid, []):
        if named_only and c.startswith('p_b'):
            continue
        out += subtree(c, named_only)
    return out


def resample(pts, step=3.0):
    pts = np.asarray(pts, float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
    n = max(2, int(np.ceil(d[-1] / step)) + 1)
    s = np.linspace(0, d[-1], n)
    return np.stack([np.interp(s, d, pts[:, k]) for k in range(3)], 1)


def catmull(ctrl, step=3.0):
    c = np.asarray(ctrl, float)
    c = np.vstack([2 * c[0] - c[1], c, 2 * c[-1] - c[-2]])
    out = []
    for i in range(1, len(c) - 2):
        p0, p1, p2, p3 = c[i - 1], c[i], c[i + 1], c[i + 2]
        for t in np.linspace(0, 1, 12, endpoint=False):
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
                              (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(c[-2])
    return resample(out, step)


def smooth(pts, k=2):
    p = np.asarray(pts, float).copy()
    for _ in range(k):
        q = p.copy()
        q[1:-1] = (p[:-2] + 2 * p[1:-1] + p[2:]) / 4
        p = q
    return p


def along(pts):
    return np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]


def nearest_on(pts, p):
    i = int(np.argmin(np.linalg.norm(pts - p, axis=1)))
    return i, float(along(pts)[i])


def taper(n, d0, d1):
    return np.linspace(d0, d1, n)


OUT = {}            # id -> dict
ORDER = []


def add(vid, name, pts, d0, d1, feeds=(), links=(), scale=None, transit=3.6):
    pts = resample(pts)
    OUT[vid] = dict(id=vid, name=name, pts=pts, dw=taper(len(pts), d0, d1),
                    feeds=[dict(artery=a, transit=transit) for a in feeds if a in A],
                    links=list(links), scale=scale)
    ORDER.append(vid)
    return OUT[vid]


def follow(artery_ids, offset, frm=1.0, to=0.0):
    """an artery (or a chain of them, distal first) in reverse, i.e. in the
    direction of venous flow, offset beside it"""
    pts = []
    for aid in artery_ids:
        p = A[aid]
        L = along(p); L = L / L[-1]
        sel = p[(L <= max(frm, to) + 1e-6) & (L >= min(frm, to) - 1e-6)]
        pts.append(sel[::-1])
    p = np.vstack(pts) + np.asarray(offset, float)
    return smooth(resample(p), 3)


def join(trib, trunk_id, extra=None):
    """end the tributary on the trunk at its nearest point; link the trunk"""
    tr = OUT[trunk_id]['pts']
    end = trib[-1]
    i, s = nearest_on(tr, end)
    path = np.vstack([trib, [tr[i]]]) if extra is None else np.vstack([trib, extra, [tr[i]]])
    return resample(path), s


# ------------------------------------------------------------------ landmarks
sma = A['p_sma']
C = np.array([-3.0, 6.0, 78.0])                         # SMV-splenic confluence, behind the pancreatic neck
PH = A['p_pha'][-1]                                      # hepatic artery bifurcation
PORTA = PH + np.array([-12.0, 16.0, 11.0])               # portal bifurcation, behind and above it
HILUM = A['p_splenic'][-1] + np.array([4.0, 8.0, -1.0])  # splenic hilum, behind the artery's division
TRUNK = globals().get('TRUNK', {})                        # the patient's own veins, where segmented
if TRUNK:
    C, PORTA, HILUM = TRUNK['C'], TRUNK['PORTA'], TRUNK['HILUM']

# ------------------------------------------------------------------ splenic side
# tributaries first (they feed the trunks), trunks next, portal last
spl_pts = TRUNK['splenic'] if TRUNK else catmull([HILUM, [62, 64, 92], [40, 40, 90], [22, 14, 86], [8, 6, 82], C])
sd = TRUNK.get('splenic_d', 9.5)
add('v_splenic', 'Splenic vein', spl_pts, sd * 0.7, sd,
    feeds=['p_spl_sup', 'p_spl_inf'], transit=3.0, scale=0.30)
# left gastroepiploic: along the greater curve back to the splenic vein near the hilum
lgev, s = join(follow(['p_lgea'], [0, 4, -3]), 'v_splenic')
add('v_lgev', 'Left gastroepiploic vein', lgev, 2.0, 3.0, feeds=['p_lgea'], transit=4.0)
OUT['v_splenic']['links'].append(dict(src='v_lgev', at=s))

# ------------------------------------------------------------------ IMV and its tributaries
imv_pts = catmull([[24, 16, -12], [32, 22, 18], [38, 27, 48], [38, 30, 72], [36, 36, 86]])
i_join, s_join = nearest_on(OUT['v_splenic']['pts'], imv_pts[-1])
imv_pts = resample(np.vstack([imv_pts, OUT['v_splenic']['pts'][i_join]]))
srv = follow(['p_sup_rectal'], [4, -4, 0])
srv = resample(np.vstack([srv, imv_pts[:1]]))
add('v_srv', 'Superior rectal vein', srv, 2.2, 3.6,
    feeds=subtree('p_sup_rectal'), transit=5.0)
add('v_imv', 'Inferior mesenteric vein', imv_pts, 3.6, 5.5, links=[dict(src='v_srv', at=0.0)])
sig = follow(['p_sigmoid'], [5, 3, -2])
sigv, s = join(sig, 'v_imv')
add('v_sigv', 'Sigmoid vein', sigv, 2.0, 3.4, feeds=['p_sigmoid', 'p_sigmoid2', 'p_marg_sig'], transit=5.0)
OUT['v_imv']['links'].append(dict(src='v_sigv', at=s))
lc = follow(['p_lc_desc', 'p_left_colic'], [5, -3, 0])
lcv, s = join(lc, 'v_imv')
add('v_lcv', 'Left colic vein', lcv, 2.0, 3.4, feeds=['p_left_colic', 'p_lc_desc', 'p_marginal'], transit=5.0)
OUT['v_imv']['links'].append(dict(src='v_lcv', at=s))
OUT['v_splenic']['links'].append(dict(src='v_imv', at=s_join))

# ------------------------------------------------------------------ SMV and its tributaries
smv_ctrl = [sma[int(len(sma) * 0.82)] + [-14, -4, 0], sma[int(len(sma) * 0.6)] + [-15, -3, 0],
            sma[int(len(sma) * 0.4)] + [-15, -3, 0], sma[int(len(sma) * 0.22)] + [-14, -5, 0], C]
smv_pts = catmull(smv_ctrl)
add('v_smv', 'Superior mesenteric vein', smv_pts, 6.5, 11.0, scale=0.30)
for vid, name, arts, off, d in [
        ('v_ileocolic', 'Ileocolic vein', ['p_ic_ileal', 'p_ileocolic'], [-4, -3, 0], (2.6, 5.0)),
        ('v_rcv', 'Right colic vein', ['p_rc_asc', 'p_right_colic'], [-4, -3, 2], (2.2, 3.8)),
        ('v_mcv', 'Middle colic vein', ['p_mca_r', 'p_mid_colic'], [-4, -3, -2], (2.2, 3.8)),
        ('v_jej_a', 'Jejunal vein', ['p_jej_a'], [0, -4, -3], (2.0, 3.6)),
        ('v_jej_b', 'Jejunal vein', ['p_jej_b'], [0, -4, -3], (2.0, 3.6)),
        ('v_jej_c', 'Jejunal vein', ['p_jej_c'], [0, -4, -3], (2.0, 3.6)),
        ('v_ile', 'Ileal vein', ['p_ile_a'], [-2, -4, -3], (2.0, 3.6))]:
    p, s = join(follow(arts, off), 'v_smv')
    feeds = []
    for a in arts:
        feeds += subtree(a)
    if vid == 'v_jej_a':
        feeds.append('p_jejunal2')
    if vid == 'v_ileocolic':
        feeds += subtree('p_ileocolic')
    if vid == 'v_mcv':
        feeds += ['p_mca_l', 'p_marg_tc']
    if vid == 'v_rcv':
        feeds += ['p_rc_desc']
    add(vid, name, p, d[0], d[1], feeds=sorted(set(feeds)), transit=4.5 if 'jej' in vid or 'ile' in vid else 4.8)
    OUT['v_smv']['links'].append(dict(src=vid, at=s))
# gastrocolic trunk: right gastroepiploic vein to the top of the SMV
rgev, s = join(follow(['p_rgea'], [-3, 4, -3]), 'v_smv')
add('v_rgev', 'Right gastroepiploic vein', rgev, 2.0, 3.6, feeds=['p_rgea'], transit=4.0)
OUT['v_smv']['links'].append(dict(src='v_rgev', at=s))

# ------------------------------------------------------------------ portal vein
pv_pts = TRUNK['portal'] if TRUNK else catmull([C, C + [-8, 4, 8], (C + PORTA) / 2 + [2, 2, 2], PORTA])
pd = TRUNK.get('portal_d', 13.0)
add('v_portal', 'Portal vein', pv_pts, pd, pd * 0.92, scale=0.30,
    links=[dict(src='v_splenic', at=0.0), dict(src='v_smv', at=0.0)])
# left gastric (coronary) vein: down the lesser curve to the portal vein
lga = A['p_lgastric']
cor = follow(['p_lgastric'], [3, 4, -4], frm=1.0, to=0.25)
i_pv, s_pv = nearest_on(OUT['v_portal']['pts'], OUT['v_portal']['pts'][3])
cor = resample(np.vstack([cor, (cor[-1] + OUT['v_portal']['pts'][i_pv]) / 2 + [0, 0, 6], OUT['v_portal']['pts'][i_pv]]))
add('v_coronary', 'Left gastric (coronary) vein', cor, 2.6, 4.0,
    feeds=subtree('p_lgastric'), transit=4.0)
OUT['v_portal']['links'].append(dict(src='v_coronary', at=s_pv))

# ------------------------------------------------------------------ intrahepatic portal branches
def hepatic(vid, name, arts, off, d, parent, parent_at=None, start=None, frm=1.0, to=0.0):
    p = follow(arts, off, frm, to)[::-1]          # now from the hilum outward (portal flow)
    if start is not None:
        p = resample(np.vstack([start, p]))
        p = smooth_keep_start(p, 8)
    lk = dict(src=parent)
    if parent_at is not None:
        lk['from_at'] = parent_at
    add(vid, name, p, d[0], d[1], links=[lk], scale=0.30)


def smooth_keep_start(p, k):
    """round off the angle where a branch leaves its parent, without
    moving the point where it leaves"""
    q = smooth(p, k)
    q[0] = p[0]
    return resample(q)


if 'rpv' in TRUNK and along(resample(TRUNK['rpv']))[-1] > 25:
    add('v_rpv', 'Right portal vein', TRUNK['rpv'], 10.0, 7.0, links=[dict(src='v_portal')], scale=0.30)
else:
    hepatic('v_rpv', 'Right portal vein', ['p_rha'], [0, 9, 3], (10.0, 9.0), 'v_portal', start=PORTA)
hepatic('v_rpv_ant', 'Right anterior portal vein', ['p_rha_ant'], [0, 7, 0], (7.0, 3.0), 'v_rpv',
        start=OUT['v_rpv']['pts'][-1])
hepatic('v_rpv_post', 'Right posterior portal vein', ['p_rha_post'], [0, 6, -3], (7.0, 3.0), 'v_rpv',
        start=OUT['v_rpv']['pts'][-1])
if 'lpv' in TRUNK and along(resample(TRUNK['lpv']))[-1] > 25:
    add('v_lpv', 'Left portal vein', TRUNK['lpv'], 8.5, 4.0, links=[dict(src='v_portal')], scale=0.30)
else:
    hepatic('v_lpv', 'Left portal vein', ['p_lha'], [0, 8, -2], (8.5, 3.2), 'v_portal', start=PORTA)
lpv = OUT['v_lpv']['pts']
i4, s4 = nearest_on(lpv, A['p_seg4'][0] + [0, 8, 0])
hepatic('v_seg4pv', 'Segment 4 portal vein', ['p_seg4'], [0, 6, 0], (4.5, 2.0), 'v_lpv', parent_at=s4,
        start=lpv[i4])

# finer portal twigs, kept inside this patient's liver
LIV = (SIM == 2)


def in_liver(p_model):
    q = (np.asarray(p_model) - OFF - ORG) / np.array([0.7109375, 0.7109375, 3.0])
    i, j, k = np.round(q).astype(int)
    if not (0 <= k < LIV.shape[0] and 0 <= j < LIV.shape[1] and 0 <= i < LIV.shape[2]):
        return False
    return bool(LIV[k, j, i])


rng = np.random.default_rng(7)
liv_c = None
kk, jj, ii = np.nonzero(LIV[::2, ::4, ::4])
liv_c = ORG + np.array([ii.mean() * 4 * 0.7109375, jj.mean() * 4 * 0.7109375, kk.mean() * 2 * 3.0]) + OFF
n_tw = 0
for par in ['v_rpv_ant', 'v_rpv_post', 'v_lpv', 'v_seg4pv', 'v_rpv']:
    pp = OUT[par]['pts']; L = along(pp)
    for frac in (0.45, 0.8):
        i = int(frac * (len(pp) - 1))
        if i < 1:
            continue
        o, t = pp[i], pp[min(i + 1, len(pp) - 1)] - pp[i - 1]
        t /= np.linalg.norm(t) + 1e-9
        best = None
        for _ in range(24):
            r = rng.normal(size=3); r -= t * r.dot(t); r /= np.linalg.norm(r) + 1e-9
            dirn = 0.55 * t + 0.85 * r
            dirn /= np.linalg.norm(dirn)
            ln = rng.uniform(26, 40)
            bend = rng.normal(size=3) * 5
            pts = [o + dirn * s_ + bend * (s_ / ln) ** 2 for s_ in np.linspace(0, ln, 9)]
            inside = sum(in_liver(p) for p in pts[2:])
            if inside >= 6:
                score = inside + rng.uniform()
                if best is None or score > best[0]:
                    best = (score, pts)
        if best is None:
            continue
        n_tw += 1
        d0 = max(1.6, OUT[par]['dw'][i] * 0.55)
        add(f'{par}_t{n_tw}', OUT[par]['name'].replace(' vein', '') + ' branch', catmull(best[1][::2]), d0, 1.0,
            links=[dict(src=par, from_at=float(L[i]))], scale=0.30)

# ------------------------------------------------------------------ out
# upstream first: a vein is listed after every vein that drains into it
topo, done = [], set()


def visit(vid):
    if vid in done:
        return
    done.add(vid)
    for l in OUT[vid]['links']:
        visit(l['src'])
    topo.append(vid)


for vid in ORDER:
    visit(vid)
# Where a vein ends inside another (a tributary at its trunk) or leaves from
# inside one (a branch off the portal vein), the two tubes overlap and the
# thickness pass reads the overlap as a dark knot. Trim the smaller vein back
# to the larger one's wall.
def radius_at(vid, s_):
    v = OUT[vid]
    return float(np.interp(s_, along(v['pts']), v['dw'])) / 2


def trim_end(vid, J, r):
    v = OUT[vid]; p = v['pts']
    keep = np.linalg.norm(p - J, axis=1) > r
    if keep.sum() < 3:
        return
    last = int(np.nonzero(keep)[0].max())
    v['pts'] = p[:last + 1]; v['dw'] = v['dw'][:last + 1]


def trim_start(vid, J, r):
    v = OUT[vid]; p = v['pts']
    keep = np.linalg.norm(p - J, axis=1) > r
    if keep.sum() < 3:
        return
    first = int(np.nonzero(keep)[0].min())
    if first == 0:
        return
    delta = float(along(p)[first])
    v['pts'] = p[first:]; v['dw'] = v['dw'][first:]
    for w in OUT.values():                   # positions on this vein move by delta
        for l in w['links']:
            if w['id'] == vid and 'at' in l:
                l['at'] = max(0.0, l['at'] - delta)
            if l['src'] == vid and 'from_at' in l:
                l['from_at'] = max(0.0, l['from_at'] - delta)


for vid in topo:
    for l in list(OUT[vid]['links']):
        src = OUT[l['src']]
        if 'from_at' in l or (l.get('at', 0) == 0 and vid in ('v_rpv', 'v_lpv', 'v_rpv_ant', 'v_rpv_post', 'v_seg4pv')):
            # vid leaves from inside src: trim vid's start
            s_ = l.get('from_at', along(src['pts'])[-1])
            J = src['pts'][int(np.argmin(np.abs(along(src['pts']) - s_)))]
            trim_start(vid, J, radius_at(l['src'], s_) * 0.85)
        elif l.get('at', 0.0) > 1.0:
            # src ends inside vid's body: trim src's end back to vid's wall.
            # (where vid begins at the junction, as the portal vein does at the
            # confluence, trimming would open a gap instead)
            s_ = l.get('at', 0.0)
            J = OUT[vid]['pts'][int(np.argmin(np.abs(along(OUT[vid]['pts']) - s_)))]
            trim_end(l['src'], J, radius_at(vid, s_) * 0.85)

# Snap every junction to a point of the vein it lands on: gl.js cuts each vein
# into closed pieces at its points, and a vein that fills from a junction
# partway along must change from empty to filled exactly at a cut.
for vid in topo:
    for l in OUT[vid]['links']:
        if 'at' in l:
            L = along(OUT[vid]['pts']); l['at_i'] = int(np.argmin(np.abs(L - l['at']))); del l['at']
        if 'from_at' in l:
            L = along(OUT[l['src']]['pts']); l['from_i'] = int(np.argmin(np.abs(L - l['from_at']))); del l['from_at']

for vid in topo:
    v = OUT[vid]
    VEINS.append(dict(id=vid, name=v['name'], pts=np.round(v['pts'], 1).tolist(),
                      dw=np.round(v['dw'], 2).tolist(), feeds=v['feeds'],
                      links=[{k: (round(x, 1) if isinstance(x, float) else x) for k, x in l.items()} for l in v['links']],
                      **({'scale': v['scale']} if v['scale'] else {}),
                      **({'hilum': True} if vid == 'v_portal' else {})))
print(f'  veins: {len(VEINS)} ({n_tw} intrahepatic twigs)')
