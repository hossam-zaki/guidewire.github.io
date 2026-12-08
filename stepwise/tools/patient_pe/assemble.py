"""branches_pa.json -> central arteries (MPA, RPA) + right-lung branches
re-parented onto them, central skeleton junk dropped. LPS mm."""
import json, numpy as np, pickle
B = json.load(open('branches_pa.json')); by = {b['id']: b for b in B}
for b in B: b['P'] = np.array(b['pts']); b['R'] = np.array(b['r'])
kids = {}
for b in B: kids.setdefault(b['parent'], []).append(b['id'])
def chain_to_root(i):
    out = []
    while i is not None: out.append(i); i = by[i]['parent']
    return out[::-1]
# target: the lowest terminal branch end on the right
terms = [b for b in B if b['id'] not in kids]
tgt = min(terms, key=lambda b: b['P'][-1][2] + 0.5 * b['P'][-1][0])
ch = chain_to_root(tgt['id'])
path = np.vstack([by[i]['P'] for i in ch]); rad = np.concatenate([by[i]['R'] for i in ch])
# central path: from root until it reaches the right hilum (x < -15)
k_h = int(np.argmax(path[:, 0] < -15))
cen = path[:k_h + 1]; cr = rad[:k_h + 1]
def smooth(p, k=6):
    p = p.copy()
    for _ in range(k): p[1:-1] = (p[:-2] + 2 * p[1:-1] + p[2:]) / 4
    return p
def resample(p, step=2.0):
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    s = np.linspace(0, d[-1], max(2, int(d[-1] / step) + 1))
    return np.stack([np.interp(s, d, p[:, j]) for j in range(3)], 1), s, d
cen_s = smooth(cen, 10)
kb = int(np.argmax(cen_s[:, 2]))                 # bifurcation: top of the arch
print('central path pts', len(cen), 'bifurcation', cen_s[kb].round(1), 'hilum', cen_s[-1].round(1))
mpa, rpa = cen_s[:kb + 1], cen_s[kb:]
mpa_r, rpa_r = cr[:kb + 1], cr[kb:]
# lung branches: everything outside the central tube
def dist_to(poly, rr, p):
    d = np.linalg.norm(poly - p, axis=1); i = int(np.argmin(d)); return d[i], i, rr[i]
central_ids = set(ch[:])
lung = []
for b in B:
    P = b['P']
    outside = np.array([dist_to(cen_s, cr, p)[0] > dist_to(cen_s, cr, p)[2] + 3.0 for p in P])
    if not outside.any():
        continue
    lung.append(b['id'])
lung = set(lung)
# a lung branch whose parent is not a lung branch attaches to the central path
nodes = {}
for i in sorted(lung):
    b = by[i]; P, R = b['P'], b['R']
    par = b['parent']
    if par in lung:
        nodes[i] = dict(pts=P, r=R, parent=par)
        continue
    outside = np.array([dist_to(cen_s, cr, p)[0] > dist_to(cen_s, cr, p)[2] + 3.0 for p in P])
    j = int(np.argmax(outside))
    d, ci, _ = dist_to(cen_s, cr, P[j])
    attach = cen_s[ci]
    on = 'mpa' if ci <= kb else 'rpa'
    nodes[i] = dict(pts=np.vstack([attach, P[j:]]), r=np.r_[R[j], R[j:]], parent=on)
print('lung branches', len(nodes), 'attached to central', sum(1 for n in nodes.values() if n['parent'] in ('mpa', 'rpa')))
pickle.dump(dict(mpa=mpa, mpa_r=mpa_r, rpa=rpa, rpa_r=rpa_r, nodes=nodes), open('assembled.pkl', 'wb'))
# draw
out = [dict(id='mpa', parent=None, pts=mpa.tolist(), r=mpa_r.tolist()), dict(id='rpa', parent='mpa', pts=rpa.tolist(), r=rpa_r.tolist())]
for i, n in nodes.items(): out.append(dict(id=i, parent=n['parent'], pts=n['pts'].tolist(), r=n['r'].tolist()))
json.dump(out, open('assembled.json', 'w'))
