"""Step 2: the arteries this CT shows -> arteries.pkl (LPS millimetres).

- Aorta: TotalSegmentator's aorta plus the bright lumen at its edge, slice by
  slice from the top of the scan to the bifurcation.
- Iliac arteries: TotalSegmentator's iliac labels, slice by slice.
- Celiac family: the named segments in the .seg.nrrd (celiac trunk, common
  hepatic, left and right hepatic, gastroduodenal, right gastroepiploic,
  splenic, left gastric). Each is skeletonized; its main stem is the heaviest
  path through it, and its other branches become vessels of their own.
- Superior mesenteric and renal arteries: lumen by intensity (>= 190 HU)
  connected to the aorta, below the celiac and into the kidneys.
Calibre is twice the distance from the centreline to the edge of the lumen.
"""
import json, pickle
import numpy as np
from scipy import ndimage as ndi
from skel import graph, rooted, prune, stems, path_len

meta = json.load(open('meta.json'))
ORG = np.array(meta['origin']); SPC_XYZ = np.array(meta['spacing']); SPC = SPC_XYZ[::-1]   # (z, y, x)
ct = np.load('ct.npy'); lab = np.load('lab.npy')
NAMES = {int(k): v for k, v in json.load(open('names.json')).items()}
BYNAME = {v: k for k, v in NAMES.items()}


def lps(idx):
    """(z, y, x) indices -> LPS mm"""
    return ORG + np.asarray(idx, float)[..., ::-1] * SPC_XYZ


def L(name):
    return lab == BYNAME[name]


BONE = np.isin(lab, [k for k, n in NAMES.items() if n.startswith(('vertebrae', 'rib_', 'hip_', 'sacrum', 'femur', 'sternum', 'costal'))])
ART_NAMES = ['celiac_trunk', 'common_hepatic_artery', 'left_hepatic_artery', 'right_hepatic_artery',
             'gastroduodenal_artery', 'right_gastroepiploic_artery', 'splenic_artery', 'left_gastric_artery']
ART = np.isin(lab, [BYNAME[n] for n in ART_NAMES])
VESSELS = []


def add(vid, name, P_idx, diam, parent, **kw):
    v = dict(id=vid, name=name, parent=parent, lps=lps(P_idx), diam=np.asarray(diam, float))
    v.update(kw)
    VESSELS.append(v)
    return v


# ---------------------------------------------------------------- aorta
ts_ao = L('aorta')
lum = ts_ao | (ndi.binary_dilation(ts_ao, iterations=3) & (ct >= 170) & ~ART)
cl, _ = ndi.label(lum); keep = np.unique(cl[ts_ao]); lum = np.isin(cl, keep[keep > 0])
AORTA = lum
il_l, il_r = L('iliac_artery_left'), L('iliac_artery_right')
zs_il = np.where((il_l | il_r).any(axis=(1, 2)))[0]
z_bif = int(zs_il.max()) if len(zs_il) else 0
zs = [z for z in range(lum.shape[0] - 1, -1, -1) if lum[z].any() and z >= z_bif]
cen, dia = [], []
for z in zs:
    m = lum[z]
    cc, n = ndi.label(m)
    if n > 1:
        m = cc == (np.argmax(ndi.sum(m, cc, range(1, n + 1))) + 1)
    yx = np.argwhere(m).mean(0)
    cen.append([z, yx[0], yx[1]]); dia.append(2 * np.sqrt(m.sum() * SPC[1] * SPC[2] / np.pi))
cen = np.array(cen); dia = np.array(dia)
# iliac origins: the first slice of each iliac label
def iliac(m, side):
    zz = [z for z in range(m.shape[0] - 1, -1, -1) if m[z].any()]
    c, d = [], []
    for z in zz:
        cc, n = ndi.label(m[z])
        if n > 1:
            k = np.argmax(ndi.sum(m[z], cc, range(1, n + 1))) + 1; mm = cc == k
        else:
            mm = m[z]
        if mm.sum() < 8:
            continue
        yx = np.argwhere(mm).mean(0); c.append([z, yx[0], yx[1]]); d.append(2 * np.sqrt(mm.sum() * SPC[1] * SPC[2] / np.pi))
    return np.array(c), np.array(d)
cL, dL = iliac(il_l, 'l'); cR, dR = iliac(il_r, 'r')
bif = 0.5 * (cL[0] + cR[0])
cen = np.vstack([cen, bif]); dia = np.r_[dia, dia[-1]]
add('y_aorta', 'Abdominal aorta', cen, np.minimum(dia, np.median(dia) * 1.25), None, grp='aorta', abbr='AO', key=True, tier=1)
add('y_cia_l', 'Left iliac artery', np.vstack([bif, cL]), np.r_[dL[0], dL], 'y_aorta', grp='iliac', abbr='L-IA', key=True, tier=1)
add('y_cia_r', 'Right iliac artery', np.vstack([bif, cR]), np.r_[dR[0], dR], 'y_aorta', grp='iliac', abbr='R-IA', key=True, tier=1)
print('aorta', len(cen), 'slices; bifurcation at', lps(bif).round(1), '| iliacs', len(cL), len(cR))

# ---------------------------------------------------------------- celiac family
EDT_ART = ndi.distance_transform_edt(ART | AORTA, sampling=SPC)
contact = ART & (lab == BYNAME['celiac_trunk']) & ndi.binary_dilation(AORTA, iterations=1)
root_pt = np.argwhere(contact).mean(0)
nodes, edges = graph(ART)
root, kids = rooted(nodes, edges, root_pt, SPC)
kids = prune(root, kids, SPC, min_tip=3.0)
def lab_of(c):
    v = lab[tuple(c['vox'].T)]
    v = v[np.isin(v, [BYNAME[n] for n in ART_NAMES])]
    return int(np.bincount(v).argmax()) if len(v) else 0
def w_of(c):
    r = EDT_ART[tuple(c['vox'].T)]
    return path_len(c['vox'], SPC) * float(np.mean(r * r))
S = stems(root, kids, w_of, lab_of)
print('celiac family: %d stems' % len(S))

ROLE = {
    'celiac_trunk': ('y_celiac', 'Celiac axis', 'CA', 'celiac'),
    'common_hepatic_artery': ('y_chepatic', 'Common hepatic artery', 'CHA', 'celiac'),
    'left_hepatic_artery': ('y_lha', 'Left hepatic artery', 'LHA', 'hepatic'),
    'right_hepatic_artery': ('y_rha', 'Right hepatic artery', 'RHA', 'hepatic'),
    'gastroduodenal_artery': ('y_gda', 'Gastroduodenal artery', 'GDA', 'celiac'),
    'right_gastroepiploic_artery': ('y_rgastroepip', 'Right gastroepiploic artery', 'RGEA', 'celiac'),
    'splenic_artery': ('y_splenic', 'Splenic artery', 'SPL', 'celiac'),
    'left_gastric_artery': ('y_lgastric', 'Left gastric artery', 'LGA', 'celiac'),
}
SIDE = {'right_hepatic_artery': 'Right hepatic', 'left_hepatic_artery': 'Left hepatic', 'splenic_artery': 'Splenic',
        'gastroduodenal_artery': 'Gastroduodenal', 'common_hepatic_artery': 'Common hepatic', 'celiac_trunk': 'Celiac',
        'right_gastroepiploic_artery': 'Right gastroepiploic', 'left_gastric_artery': 'Left gastric'}
first_of = {}
ids = []
spleen_c = lps(np.argwhere(L('spleen')).mean(0))
for i, s in enumerate(S):
    nm = NAMES.get(s['label'], '')
    P = s['vox']
    if (path_len(P, SPC) < 4 and s['parent'] is not None) or (s['parent'] is None and first_of):
        # crumbs, and the bits of the aortic wall a second root stem would be
        ids.append(None); continue
    d = 2 * EDT_ART[tuple(P.T)] + 0.4
    par = ids[s['parent']] if s['parent'] is not None else None
    if s['parent'] is not None and par is None:          # parent was dropped
        q = S[s['parent']]['parent']
        par = ids[q] if q is not None else None
    if nm in ROLE and nm not in first_of:
        vid, name, abbr, grp = ROLE[nm]
        first_of[nm] = vid
        add(vid, name, P, d, par or 'y_aorta', abbr=abbr, grp=grp, key=True, tier=1, label=nm)
    else:
        base = SIDE.get(nm, 'Celiac')
        Pl = lps(P); dv = Pl[-1] - Pl[0]
        if nm == 'right_hepatic_artery' or nm == 'left_hepatic_artery':
            where = ('anterior' if dv[1] < -3 else 'posterior' if dv[1] > 3 else '') + \
                    ('-' if abs(dv[1]) > 3 and abs(dv[2]) > 3 else '') + \
                    ('superior' if dv[2] > 3 else 'inferior' if dv[2] < -3 else '')
            name = base + ' — ' + (where or 'small') + ' branch'
        elif nm == 'splenic_artery':
            name = 'Splenic artery — ' + ('hilar' if np.linalg.norm(Pl[0] - spleen_c) < 60 else 'pancreatic or gastric') + ' branch'
        elif nm == 'gastroduodenal_artery':
            name = 'Pancreaticoduodenal branch'
        else:
            name = base + ' branch'
        vid = (first_of.get(nm, 'y_celiac') + '_b%d' % i)
        add(vid, name, P, d, par, grp=ROLE.get(nm, ('', '', '', 'celiac'))[3], tier=2, label=nm)
    ids.append(VESSELS[-1]['id'])
print('named:', [(v['id'], v['parent'], round(path_len(v['lps'][:, ::-1] / 1, [1, 1, 1]), 1)) for v in VESSELS if v['id'] in first_of.values()])

# ---------------------------------------------------------------- SMA and renals by intensity
# Bright structures (190-480 HU: contrast, not bone or a stent) outside a thin
# shell round the aorta, so branches that touch only through the blurred
# aortic wall stay apart. Each piece that reaches the shell is one aortic
# branch; the SMA and the renals are recognised by where they go.
KID_L, KID_R = L('kidney_left'), L('kidney_right')
shell = ndi.binary_dilation(AORTA, iterations=2)
bright = (ct >= 190) & (ct < 480) & ~BONE & ~ART & ~shell & ~KID_L & ~KID_R & \
         ~np.isin(lab, [BYNAME['spleen'], BYNAME['liver']])
bright[:max(z_bif - 2, 0)] = False
reach = ndi.binary_dilation(AORTA, iterations=4)
cc, _ = ndi.label(bright, np.ones((3, 3, 3), bool))
touch = np.unique(cc[reach & bright]); touch = touch[touch > 0]
objs = ndi.find_objects(cc)
kl = ndi.binary_dilation(KID_L, iterations=4); kr = ndi.binary_dilation(KID_R, iterations=4)
cz = root_pt[0]
ao_by_z = {int(c[0]): c for c in cen}
cands = []
for t in touch:
    sl = objs[t - 1]
    m = cc[sl] == t
    n_ = int(m.sum())
    if n_ < 60:
        continue
    lo = np.array([s_.start for s_ in sl])
    full = np.argwhere(m) + lo
    con = np.argwhere(m & reach[sl]) + lo
    o = con.mean(0)
    ac = ao_by_z.get(int(round(o[0])), cen[np.argmin(abs(cen[:, 0] - o[0]))])
    rel = o - ac
    cands.append(dict(t=t, n=n_, o=o, rel=rel, zmin=full[:, 0].min(), zmax=full[:, 0].max(),
                      inL=int(kl[tuple(full.T)].sum()), inR=int(kr[tuple(full.T)].sum())))
sma = [c for c in cands if cz - 80 < c['o'][0] < cz - 2 and c['rel'][1] < -2 and c['o'][0] - c['zmin'] > 60]
sma = max(sma, key=lambda c: c['n']) if sma else None
ren = {}
for side, key, sgn in (('l', 'inL', 1), ('r', 'inR', -1)):
    cs = [c for c in cands if c is not sma and c[key] > 20 and c['rel'][2] * sgn > 0]
    if cs:
        ren[side] = max(cs, key=lambda c: c[key])
print('aortic branches:', len(cands), '| SMA', None if sma is None else (sma['n'], lps(sma['o']).round(1)),
      '| renals', {k: (c['n'], lps(c['o']).round(1)) for k, c in ren.items()})


def tree_of(mask, origin_idx, prefix, name, abbr, grp, depth_max=2, min_len=8.0, side_name=None, stop=None):
    """centreline tree of one intensity-grown artery, worked in its own bounding box"""
    box = np.argwhere(mask)
    lo = np.maximum(np.minimum(box.min(0), np.floor(origin_idx).astype(int)) - 4, 0)
    hi = np.minimum(np.maximum(box.max(0), np.ceil(origin_idx).astype(int)) + 5, mask.shape)
    sl = tuple(slice(lo[k], hi[k]) for k in range(3))
    mk = mask[sl]
    E = ndi.distance_transform_edt(mk, sampling=SPC)
    nd, ed = graph(mk)
    rt, kd = rooted(nd, ed, np.asarray(origin_idx) - lo, SPC)
    kd = prune(rt, kd, SPC, min_tip=4.0)
    def wf(c):
        r = E[tuple(c['vox'].T)]
        return path_len(c['vox'], SPC) * float(np.mean(r * r))
    st = stems(rt, kd, wf)
    first = max([i for i, s2 in enumerate(st) if s2['parent'] is None], key=lambda i: wf(dict(vox=st[i]['vox'])))
    depth, out_ids = {}, {}
    for i, s2 in enumerate(st):
        if s2['parent'] is None and i != first:
            continue
        P = s2['vox']
        if stop is not None:
            ins = stop[tuple((P + lo).T)]
            if ins.any():
                k = int(np.argmax(ins)); P = P[:max(k + 6, 3)]
        dpt = 0 if i == first else depth.get(s2['parent'], 99) + 1
        depth[i] = dpt
        par = 'y_aorta' if i == first else out_ids.get(s2['parent'])
        if dpt > depth_max or par is None or (dpt and path_len(P, SPC) < min_len):
            depth[i] = 99; continue
        d = 2 * E[tuple(P.T)] + 0.4
        P = P + lo
        if dpt == 0:
            # start on the aortic wall: the stretch through the shell is bridged straight
            P = np.vstack([origin_idx, P]); d = np.r_[d[0], d]
            add(prefix, name, P, d, 'y_aorta', abbr=abbr, grp=grp, key=True, tier=1)
        else:
            add(prefix + '_b%d' % i, side_name or (name + ' branch'), P, d, par, grp=grp, tier=2)
        out_ids[i] = VESSELS[-1]['id']
    return out_ids


def wall_point(o):
    """the point on the aortic lumen surface nearest the branch's first voxels"""
    z = int(round(o[0])); c = ao_by_z.get(z, cen[np.argmin(abs(cen[:, 0] - z))])
    sl2 = AORTA[z]
    yx = np.argwhere(sl2)
    k = np.argmin(np.linalg.norm((yx - o[1:]) * SPC[1:], axis=1))
    return np.array([z, *yx[k]], float)


if sma:
    m = cc == sma['t']
    tree_of(m, wall_point(sma['o']), 'y_sma', 'Superior mesenteric artery', 'SMA', 'mesenteric', 2, 10.0, 'Superior mesenteric branch')
for side, c in ren.items():
    m = cc == c['t']
    stop = ndi.binary_dilation(KID_L if side == 'l' else KID_R, iterations=1)
    nm = ('Left' if side == 'l' else 'Right')
    tree_of(m, wall_point(c['o']), 'y_renal_' + side, nm + ' renal artery', nm[0] + '-RA', 'celiac', 1, 10.0, nm + ' renal branch', stop)

pickle.dump(dict(vessels=VESSELS, root_pt=lps(root_pt), bif=lps(bif)), open('arteries.pkl', 'wb'))
print(len(VESSELS), 'vessels:', ', '.join(v['id'] for v in VESSELS if v.get('tier') == 1))
