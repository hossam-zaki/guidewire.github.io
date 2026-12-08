import pickle, json, numpy as np
d = pickle.load(open('named.pkl', 'rb')); N = d['N']; OFF = d['OFF']
vol = np.load('vol.npz'); sim = vol['sim']; org = vol['origin']
SPC = np.array([0.7109375, 0.7109375, 3.0])
def inmask(p, lab):
    i = int(round((p[0] - org[0]) / SPC[0])); j = int(round((p[1] - org[1]) / SPC[1])); k = int(round((p[2] - org[2]) / SPC[2]))
    if not (0 <= k < sim.shape[0] and 0 <= j < sim.shape[1] and 0 <= i < sim.shape[2]): return False
    return sim[k, j, i] == lab

def radius_end(v, frac=0.25):
    R = v['R']; n = max(3, int(len(R) * frac)); return float(np.median(R[-n:]))
def extend(vid, pts, taper=0.7):
    v = N[vid]; P = v['P']; R = v['R']
    pts = np.array(pts, float)
    if np.linalg.norm(pts[0] - P[-1]) < 1.5: pts = pts[1:]
    r0 = radius_end(v)
    n = len(pts); rr = r0 * (1 - (1 - taper) * (np.arange(1, n + 1) / n))
    v['P'] = np.vstack([P, pts]); v['R'] = np.concatenate([R, rr])
    v['extrap'] = True
def point_at(vid, frac):
    P = N[vid]['P']; L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    return P[int(np.searchsorted(L, frac * L[-1]).clip(0, len(P) - 1))]
def point_at_z(vid, z):
    P = N[vid]['P']; return P[np.argmin(abs(P[:, 2] - z))]
def new(vid, parent, name, grp, pts, r0=None, r1=None, **kw):
    pts = np.array(pts, float)
    if r0 is None: r0 = radius_end(N[parent]) * 0.8
    if r1 is None: r1 = r0 * 0.6
    n = len(pts); R = r0 + (r1 - r0) * np.arange(n) / max(1, n - 1)
    N[vid] = dict(id=vid, name=name, parent=parent, grp=grp, P=pts, R=R, ids=[], extrap=True, **kw)

# drop a jejunal stub that is only a few millimetres of skeleton
N.pop('p_jejunal1', None)
for k, v in list(N.items()):
    if v['parent'] == 'p_jejunal1': v['parent'] = 'p_sma'

# ---- celiac ----
extend('p_lgastric', [[22, 171, -765], [30, 160, -757], [36, 146, -760], [36, 132, -772], [30, 121, -790], [20, 115, -808], [8, 113, -822]], 0.75)
new('p_lga_esoph', 'p_lgastric', 'Oesophageal branch of the left gastric', 'celiac', [[30, 160, -757], [28, 158, -742], [26, 160, -726]], 0.9, 0.6)
new('p_lga_g1', 'p_lgastric', 'Gastric branch of the left gastric', 'celiac', [[36, 132, -772], [48, 122, -782], [58, 118, -797]], 0.9, 0.6, sprout=True)
new('p_lga_g2', 'p_lgastric', 'Gastric branch of the left gastric', 'celiac', [[30, 121, -790], [42, 108, -800], [50, 104, -815]], 0.9, 0.6, sprout=True)
new('p_rgea', 'p_gda', 'Right gastroepiploic artery', 'celiac',
    [[-26, 143, -847], [-22, 128, -858], [-12, 113, -866], [5, 104, -870], [25, 102, -866], [45, 108, -856], [58, 122, -844]], 1.3, 0.9,
    tier=2, abbr='RGEA', lp=0.5, ldir=[0, -1], note='Continues from the gastroduodenal along the greater curve of the stomach to meet the left gastroepiploic: the gastroepiploic arcade. Extrapolated beyond the CTA.')
extend('p_spda', [[-62, 139, -844], [-63, 141, -847]], 0.95)
extend('p_ipda', [[-31, 155, -859], [-42, 160, -866], [-55, 155, -862], [-62, 145, -852], [-63, 141, -847]], 0.8)
extend('p_rha', [[-49, 146, -796], [-57, 142, -793]], 0.95)
new('p_rha_ant', 'p_rha', 'Right hepatic — anterior sector branch', 'celiac', [[-57, 142, -793], [-68, 136, -788], [-82, 130, -780], [-95, 125, -774]], 1.5, 0.9, sprout=True)
new('p_rha_post', 'p_rha', 'Right hepatic — posterior sector branch', 'celiac', [[-57, 142, -793], [-68, 156, -798], [-84, 170, -794], [-100, 182, -787]], 1.5, 0.9, sprout=True)
extend('p_lha', [[-10, 129, -784], [2, 121, -781], [18, 116, -782], [34, 114, -783], [50, 116, -784], [62, 121, -786]], 0.7)
N['p_lha']['sprout'] = True
extend('p_seg4', [[-31, 138, -789], [-30, 124, -781], [-28, 110, -774]], 0.7)
N['p_seg4']['sprout'] = True
new('p_spl_sup', 'p_splenic', 'Splenic artery — superior polar branch', 'celiac', [[70, 206, -808], [74, 212, -797], [78, 218, -785], [82, 222, -775]], 1.3, 0.9, sprout=True, tier=2)
new('p_spl_inf', 'p_splenic', 'Splenic artery — inferior polar branch', 'celiac', [[70, 206, -808], [75, 214, -818], [80, 222, -828], [84, 226, -836]], 1.3, 0.9, sprout=True, tier=2)
sp85 = point_at('p_splenic', 0.86)
new('p_lgea', 'p_splenic', 'Left gastroepiploic artery', 'celiac',
    [list(sp85), [66, 186, -826], [64, 162, -838], [61, 140, -845], [58, 122, -844]], 1.1, 0.9,
    note='From the distal splenic along the greater curve to meet the right gastroepiploic. Extrapolated.')

# ---- SMA ----
extend('p_mid_colic', [[-26, 138, -865], [-30, 122, -872], [-30, 108, -880]], 0.85)
new('p_mca_r', 'p_mid_colic', 'Middle colic — right branch', 'mesenteric', [[-30, 108, -880], [-50, 104, -884], [-68, 110, -876], [-78, 125, -866]], 1.2, 1.0, tier=2, abbr='MCA-R', lp=0.6, ldir=[-1, 0])
new('p_mca_l', 'p_mid_colic', 'Middle colic — left branch', 'mesenteric', [[-30, 108, -880], [-8, 100, -888], [20, 100, -888], [44, 108, -878], [60, 128, -858], [66, 150, -840]], 1.2, 1.0, tier=2, abbr='MCA-L', lp=0.6, ldir=[1, 0])
new('p_marg_tc', 'p_mca_r', 'Marginal artery — transverse colon', 'mesenteric', [[-50, 104, -884], [-30, 98, -892], [-5, 96, -895], [15, 97, -893], [20, 100, -888]], 0.9, 0.85)
extend('p_right_colic', [[-61, 157, -941], [-63, 158, -945]], 0.95)
new('p_rc_asc', 'p_right_colic', 'Right colic — ascending limb', 'mesenteric', [[-63, 158, -945], [-69, 158, -928], [-74, 150, -902], [-78, 138, -882], [-78, 125, -866]], 1.1, 0.95)
new('p_rc_desc', 'p_right_colic', 'Right colic — descending limb', 'mesenteric', [[-63, 158, -945], [-66, 160, -954], [-64, 160, -963]], 1.1, 0.95)
extend('p_ileocolic', [[-33, 142, -943], [-42, 148, -960], [-48, 152, -975]], 0.85)
new('p_ic_colic', 'p_ileocolic', 'Ileocolic — colic branch', 'mesenteric', [[-48, 152, -975], [-58, 158, -970], [-64, 160, -963]], 1.0, 0.9)
new('p_ic_cecal_ant', 'p_ileocolic', 'Anterior caecal artery', 'mesenteric', [[-48, 152, -975], [-52, 140, -988], [-54, 132, -1000]], 0.9, 0.6, sprout=True)
new('p_ic_cecal_post', 'p_ileocolic', 'Posterior caecal artery', 'mesenteric', [[-48, 152, -975], [-56, 160, -990], [-58, 164, -1002]], 0.9, 0.6, sprout=True)
new('p_appendicular', 'p_ileocolic', 'Appendicular artery', 'mesenteric', [[-48, 152, -975], [-40, 150, -990], [-38, 152, -1008], [-42, 150, -1022]], 0.7, 0.5)
new('p_ic_ileal', 'p_ileocolic', 'Ileocolic — ileal branch', 'mesenteric', [[-48, 152, -975], [-42, 160, -982], [-37, 172, -988]], 0.9, 0.8)
for nm, z, pts in [('p_jej_a', -835, [[20, 135, -840], [42, 130, -848], [60, 135, -862]]),
                   ('p_jej_b', -852, [[22, 138, -858], [45, 134, -870], [62, 140, -888]]),
                   ('p_jej_c', -880, [[18, 142, -888], [38, 140, -902], [50, 145, -920]]),
                   ('p_ile_a', -912, [[8, 150, -925], [18, 148, -945], [14, 150, -965]])]:
    o = point_at_z('p_sma', z)
    new(nm, 'p_sma', 'Jejunal branch' if 'jej' in nm else 'Ileal branch', 'mesenteric', [list(o)] + pts, 1.4, 0.8, sprout=True)

# ---- IMA ----
new('p_marginal', 'p_left_colic', 'Marginal artery of Drummond', 'mesenteric',
    [[26, 168, -883], [50, 175, -874], [64, 175, -856], [68, 165, -842], [66, 150, -840]], 1.1, 0.95, danger=True, key=True, tier=1, abbr='MARG', lp=0.5, ldir=[1, 1],
    note='The ascending limb of the left colic up the descending colon to the splenic flexure, meeting the middle colic. It links the two mesenteric territories. Extrapolated beyond the CTA.')
new('p_lc_desc', 'p_left_colic', 'Left colic — descending limb', 'mesenteric', [[26, 168, -883], [52, 174, -900], [58, 170, -925], [50, 152, -945]], 1.1, 0.9)
extend('p_sigmoid', [[36, 152, -917], [46, 152, -932], [48, 146, -950], [40, 140, -965]], 0.8)
N['p_sigmoid']['sprout'] = True
o = point_at('p_sigmoid', 0.45)
new('p_sigmoid2', 'p_sigmoid', 'Sigmoid artery', 'mesenteric', [list(o), [30, 145, -940], [26, 138, -962], [15, 136, -978]], 1.0, 0.7, sprout=True)
new('p_marg_sig', 'p_sigmoid', 'Marginal artery — sigmoid', 'mesenteric', [[40, 140, -965], [28, 136, -980], [12, 140, -990], [3, 160, -1000], [0, 195, -992]], 0.8, 0.75)
extend('p_sup_rectal', [[-14, 137, -916], [-12, 148, -935], [-6, 165, -955], [-2, 185, -975], [0, 198, -992], [0, 210, -1010]], 0.8)
new('p_sra_r', 'p_sup_rectal', 'Superior rectal — right branch', 'mesenteric', [[0, 210, -1010], [-8, 212, -1025], [-12, 210, -1042]], 0.9, 0.6, sprout=True)
new('p_sra_l', 'p_sup_rectal', 'Superior rectal — left branch', 'mesenteric', [[0, 210, -1010], [8, 212, -1025], [12, 210, -1042]], 0.9, 0.6, sprout=True)
for k in ['p_renal_l', 'p_iia_l', 'p_iia_r', 'p_dorsal_panc', 'p_jejunal2']:
    if k in N: N[k]['sprout'] = True
for k, v in N.items():
    if v.get('generated') and v['grp'] in ('mesenteric', 'celiac', 'iliac', 'renal'): v['sprout'] = True
# liver/spleen checks
for k in ['p_rha_ant', 'p_rha_post', 'p_lha', 'p_seg4']:
    P = N[k]['P']; ins = [inmask(p, 2) for p in P[-4:]]
    print(k, 'last points in liver:', ins)
for k in ['p_spl_sup', 'p_spl_inf']:
    P = N[k]['P']; print(k, 'in spleen:', [inmask(p, 3) for p in P])
pickle.dump(dict(N=N, OFF=OFF), open('extended.pkl', 'wb'))
print('vessels', len(N))
