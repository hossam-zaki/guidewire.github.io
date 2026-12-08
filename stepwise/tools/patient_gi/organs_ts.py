"""TotalSegmentator organs and bones (run by export_organs.py, which provides
ts_mask, add_organ, add_bone, add_soft). Segment names are matched loosely:
the Slicer extension may name them 'kidney_left' or 'left kidney'."""
names = sorted(s['Name'] for s in TS['segs'].values())
print('  TS names:', ', '.join(names))

# ---- organs, split into the arterial territories that feed them
add_organ('kidney_l', 'Left kidney', ts_mask(r'kidney_left', r'left_kidney'), 3.5,
          dict(feeders=['p_renal_l']), 'renal', 0.022, 0.2)
add_organ('kidney_r', 'Right kidney', ts_mask(r'kidney_right', r'right_kidney'), 3.5,
          dict(feeders=['p_renal_r']), 'renal', 0.022, 0.2)
GASTRIC = {'p_lgastric': 'v_coronary', 'p_lga_esoph': 'v_coronary', 'p_lga_g1': 'v_coronary',
           'p_lga_g2': 'v_coronary', 'p_rgea': 'v_rgev', 'p_lgea': 'v_lgev', 'p_spl_sup': 'v_splenic'}
add_organ('stomach', 'Stomach', ts_mask(r'stomach'), 4.5, list(GASTRIC), 'celiac', 0.0042, 0.5,
          drain=GASTRIC, soft=-0.25, flow=12)
PD = {'p_spda': 'v_portal', 'p_gda': 'v_portal', 'p_ipda': 'v_rgev'}
add_organ('duodenum', 'Duodenum', ts_mask(r'duodenum'), 4.0, list(PD), 'celiac', 0.006, 0.5,
          drain=PD, flow=2)
PANC = {'p_spda': 'v_portal', 'p_ipda': 'v_rgev', 'p_gda': 'v_portal',
        'p_dorsal_panc': 'v_splenic', 'p_splenic': 'v_splenic'}
add_organ('pancreas', 'Pancreas', ts_mask(r'pancreas'), 3.5, list(PANC), 'celiac', 0.009, 0.4,
          drain=PANC, flow=3)
SB = [('p_jej', ['p_jej_a', 'p_jej_b', 'p_jejunal2']), 'p_jej_c', 'p_ile_a', 'p_ic_ileal']
SB_DRAIN = {'p_jej': 'v_jej_a', 'p_jej_c': 'v_jej_c', 'p_ile_a': 'v_ile', 'p_ic_ileal': 'v_ileocolic'}
add_organ('small_bowel', 'Small bowel', ts_mask(r'small_bowel', r'small_intestine'), 5.0, SB,
          'mesenteric', 0.005, 0.6, drain=SB_DRAIN, soft=0.6, flow=30, reach={'p_ic_ileal': 35})
# colon: one territory per colic artery with its own branches and the stretch
# of marginal artery it feeds
COLON = [('p_ic_cecal', ['p_ic_colic', 'p_ic_cecal_ant', 'p_ic_cecal_post', 'p_appendicular']),
         ('p_rc', ['p_rc_asc', 'p_rc_desc']), ('p_mca', ['p_mca_r', 'p_mca_l', 'p_marg_tc']),
         ('p_lc', ['p_marginal', 'p_lc_desc']), ('p_sig', ['p_sigmoid', 'p_sigmoid2', 'p_marg_sig']),
         ('p_sra', ['p_sra_r', 'p_sra_l'])]
COLON_DRAIN = {'p_ic_cecal': 'v_ileocolic', 'p_rc': 'v_rcv', 'p_mca': 'v_mcv', 'p_lc': 'v_lcv',
               'p_sig': 'v_sigv', 'p_sra': 'v_srv'}
add_organ('colon', 'Colon', ts_mask(r'colon', r'large_intestine', r'rectum'), 5.0, COLON,
          'mesenteric', 0.005, 0.7, drain=COLON_DRAIN, soft=-0.35, flow=20)

# ---- soft tissue and gas that never stains
n = 0
n += add_soft('gallbladder', 'Gallbladder', ts_mask(r'gallbladder'), 1.0, grid=4.0)
n += add_soft('bladder', 'Urinary bladder', ts_mask(r'urinary_bladder', r'bladder'), 1.0)
def below(mask, z_model):
    """only the part of a mask below a model-frame height: what the GI runs can see"""
    if mask is None:
        return None
    m = mask.copy()
    k0 = int(np.ceil((z_model - OFF[2] - ORG[2]) / 3.0))
    m[max(k0, 0):] = False
    return m


n += add_soft('heart', 'Heart', below(ts_mask(r'heart.*'), 300), 1.0, grid=8.0)
n += add_soft('lungs', 'Lungs', below(ts_mask(r'lung_.*', r'.*_lung.*', r'lung'), 300), -0.8, grid=9.0)
print(f'  soft tissue: {len(SOFT)} meshes, {n} tris')

# ---- bones in the field of the GI runs (model z below ~330 mm)
zmax_lps = 330 - OFF[2]
tot = 0
for k, s in sorted(TS['segs'].items(), key=lambda kv: kv[1]['Name']):
    nm = s['Name'].lower().replace(' ', '_')
    if not re.search(r'vertebra|sacrum|hip|femur|rib|sternum|pelvi|ilium|coccyx', nm):
        continue
    m = below(ts_mask(re.escape(nm)), 280)
    kk = np.nonzero(m.any(axis=(1, 2)))[0]
    if not len(kk):
        continue
    k_lo = int(np.floor((-240 - OFF[2] - ORG[2]) / 3.0))      # nothing below mid-thigh matters either
    m[:max(k_lo, 0)] = False
    if not m.any():
        continue
    grid = 3.6 if 'rib' in nm else 5.0 if re.search(r'hip|femur|sacrum', nm) else 4.0
    tot += add_bone('b_' + nm, s['Name'], m, grid=grid)
print(f'  bones: {len(BONES)}, {tot} tris')

# ---- the portal and splenic vein, where TotalSegmentator found them: the
# trunks of the venous phase then follow this patient's own veins. On an
# arterial-phase CT the mask is patchy (the splenic vein comes in pieces), so:
# the portal tree is the skeleton of its largest piece, and the splenic vein
# runs through the centroids of the mask along x, bridging the gaps.
def _trunks():
    import networkx as nx
    from skimage.morphology import skeletonize
    m = ts_mask(r'portal_vein_and_splenic_vein', r'portal_vein.*')
    if m is None or m.sum() < 500:
        print('  portal vein: not segmented, laid out from the arteries'); return
    G_ = 1.5
    k, j, i = np.nonzero(m)
    lo = np.maximum(np.array([i.min(), j.min(), k.min()]) - [6, 6, 2], 0)
    hi = np.array([i.max(), j.max(), k.max()]) + [7, 7, 3]
    sub = np.transpose(m[lo[2]:hi[2], lo[1]:hi[1], lo[0]:hi[0]], (2, 1, 0)).astype(np.float32)
    iso = ndi.zoom(sub, np.array([0.7109375, 0.7109375, 3.0]) / G_, order=1) > 0.5
    iso = ndi.binary_closing(iso, iterations=2)
    lab_, n_ = ndi.label(iso)
    sizes = ndi.sum(iso, lab_, range(1, n_ + 1))
    big = lab_ == (1 + int(np.argmax(sizes)))
    edt = ndi.distance_transform_edt(big) * G_
    o_lps = ORG + lo * np.array([0.7109375, 0.7109375, 3.0])
    pts = np.argwhere(skeletonize(big))
    P_ = o_lps + pts * G_ + OFF
    R_ = edt[tuple(pts.T)]
    idx = {tuple(p): n for n, p in enumerate(pts)}
    g = nx.Graph()
    for n, p in enumerate(pts):
        g.add_node(n)
        for d in np.argwhere(np.ones((3, 3, 3))) - 1:
            if d.any() and tuple(p + d) in idx:
                g.add_edge(n, idx[tuple(p + d)], w=float(np.linalg.norm(d)) * G_)
    g = g.subgraph(max(nx.connected_components(g), key=len)).copy()
    ends = [n for n in g.nodes if g.degree(n) == 1]
    if len(ends) < 2:
        print('  portal vein: mask too small to trace, laid out from the arteries'); return
    e_c = min(ends, key=lambda n: P_[n][2])                 # the confluence end: lowest
    e_r = min([e for e in ends if e != e_c], key=lambda n: P_[n][0])   # right portal: furthest right
    rest = [e for e in ends if e not in (e_c, e_r)]
    e_l = min(rest, key=lambda n: P_[n][1]) if rest else None        # left portal: most anterior
    pr = nx.shortest_path(g, e_c, e_r, weight='w')
    bif = pr[len(pr) // 2]
    if e_l is not None:
        pl = nx.shortest_path(g, e_c, e_l, weight='w')
        common = [n for n, q in zip(pr, pl) if n == q]
        bif = common[-1]
    b = pr.index(bif)
    def sm(a, k_=3):
        a = np.asarray(a, float).copy()
        for _ in range(k_):
            a[1:-1] = (a[:-2] + 2 * a[1:-1] + a[2:]) / 4
        return a
    C_ = P_[e_c].copy()
    portal = P_[pr[:b + 1]]
    # the splenic vein: centroids of the mask, 5 mm bins along x, from the
    # hilum to the confluence, bridged with a smooth curve
    P_all = np.stack([ORG[0] + i * 0.7109375, ORG[1] + j * 0.7109375, ORG[2] + k * 3.0], 1) + OFF
    cents = []
    for xb in np.arange(C_[0] + 6, P_all[:, 0].max() + 5, 5.0):
        sel = (P_all[:, 0] >= xb) & (P_all[:, 0] < xb + 5)
        if sel.sum() >= 6:
            cents.append(P_all[sel].mean(0))
    if len(cents) < 3:
        print('  portal vein: no splenic vein in the mask, laid out from the arteries'); return
    cents = np.array(cents[::-1])                           # hilum first
    t = cents[0] - cents[min(2, len(cents) - 1)]
    t /= np.linalg.norm(t) + 1e-9
    ctrl = np.vstack([cents[0] + t * 10, cents, C_])
    from veins_util import catmull_pts
    spl = sm(catmull_pts(ctrl), 12)                     # the centroids jitter: a vein runs smooth
    if len(portal) < 4:                                     # a trunk too short to show: lengthen toward the bifurcation
        portal = np.vstack([C_, P_[bif]])
    if len(portal) > 6:
        q_ = sm(portal, 6)
        portal = catmull_pts(np.vstack([q_[:-1:3], q_[-1:]]))
    TRUNK.update(splenic=spl, portal=portal, C=C_, PORTA=P_[bif].copy(),
                 HILUM=spl[0].copy(),
                 splenic_d=9.0, portal_d=float(np.clip(2 * np.median(R_[pr[:b + 1]]), 10, 15)))
    TRUNK['rpv'] = sm(P_[pr[b:]])
    if e_l is not None:
        pl = nx.shortest_path(g, bif, e_l, weight='w')
        if len(pl) >= 4:
            TRUNK['lpv'] = sm(P_[pl])
    print(f"  portal vein from the mask: splenic {len(spl)} pts, portal {len(portal)} pts "
          f"(confluence {C_.round()}, bifurcation {P_[bif].round()}), right portal {len(TRUNK['rpv'])}, "
          f"left portal {len(TRUNK.get('lpv', []))}")


try:
    _trunks()
except Exception as ex:                         # fall back to the arterial layout
    import traceback; traceback.print_exc()
    print('  portal vein: tracing failed (' + type(ex).__name__ + ': ' + str(ex)[:80] + '), laid out from the arteries')
