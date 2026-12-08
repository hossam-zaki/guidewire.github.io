"""rtree.npy -> rooted branch tree (LPS mm), arteries only (taper rule)."""
import numpy as np, json, networkx as nx
from scipy import ndimage as ndi
from skimage.morphology import skeletonize
meta = json.load(open('meta.json')); ORG = np.array(meta['origin'])
t = np.load('rtree.npy'); z0 = 120
SP = np.array([0.7, 0.9746, 0.9746])
zz, yy, xx = np.nonzero(t)
lo = np.array([zz.min(), yy.min(), xx.min()]) - 3; lo = np.maximum(lo, 0)
hi = np.array([zz.max(), yy.max(), xx.max()]) + 4
sub = t[lo[0]:hi[0], lo[1]:hi[1], lo[2]:hi[2]].astype(np.float32)
iso = ndi.zoom(sub, SP, order=1) > 0.3
iso = ndi.binary_closing(iso, iterations=1)
lab, _ = ndi.label(iso); iso = lab == np.argmax(np.bincount(lab.ravel())[1:]) + 1
edt = ndi.distance_transform_edt(iso)
sk = skeletonize(iso); pts = np.argwhere(sk)
def lps(p):
    f = np.asarray(p, float) / SP + lo + [z0, 0, 0]
    return np.array([ORG[0] + f[2] * 0.9746, ORG[1] + f[1] * 0.9746, ORG[2] + f[0] * 0.7])
idx = {tuple(p): i for i, p in enumerate(pts)}
G = nx.Graph()
for i, p in enumerate(pts): G.add_node(i, r=float(edt[tuple(p)]))
offs = np.argwhere(np.ones((3, 3, 3))) - 1; offs = offs[np.any(offs != 0, 1)]
for i, p in enumerate(pts):
    for o in offs:
        j = idx.get(tuple(p + o))
        if j is not None and j > i: G.add_edge(i, j, w=float(np.linalg.norm(o)))
G = G.subgraph(max(nx.connected_components(G), key=len)).copy()
# root: lowest point of the main trunk (box floor, z 296) among big-radius nodes on the patient-left side
cand = [n for n in G if G.nodes[n]['r'] > 6 and lps(pts[n])[0] > 30]
root = min(cand, key=lambda n: pts[n][0])
print('root', lps(pts[root]).round(1), 'r', G.nodes[root]['r'])
for a, b, dd in G.edges(data=True):
    dd['cost'] = dd['w'] / max(0.5 * (G.nodes[a]['r'] + G.nodes[b]['r']), 0.6)
dist, paths = nx.single_source_dijkstra(G, root, weight='cost')
T = nx.DiGraph(); T.add_node(root)
for n, path in paths.items():
    if len(path) > 1: T.add_edge(path[-2], n)
r = {n: G.nodes[n]['r'] for n in T}
smax = {}
for n in nx.dfs_postorder_nodes(T, root):
    smax[n] = max([r[n]] + [smax[c] for c in T.successors(n)])
rem = 0
for n in list(nx.dfs_preorder_nodes(T, root)):
    if n not in T or n == root: continue
    if r[n] <= 2.2 and smax[n] > max(2.6 * r[n], r[n] + 3.5):
        s = nx.descendants(T, n) | {n}; rem += len(s); T.remove_nodes_from(s)
print('taper rule removed', rem, 'nodes')
def blen(n):
    L = 0; cur = n
    while True:
        p = next(iter(T.predecessors(cur)), None)
        if p is None: return L, cur
        L += np.linalg.norm(pts[cur] - pts[p]); cur = p
        if T.out_degree(cur) > 1: return L, cur
for it in range(12):
    removed = 0
    for lf in [n for n in T if T.out_degree(n) == 0 and n != root]:
        if lf not in T: continue
        L, j = blen(lf)
        if T.out_degree(j) <= 1: continue
        rj = r[j]; cur = lf; rs = []
        while cur != j: rs.append(r[cur]); cur = next(T.predecessors(cur))
        rb = float(np.median(rs)) if rs else 0
        if L < max(4.0, 1.3 * rj) or L < rj + 5.0 or (rb > 0.6 * rj and L < 2.5 * rj):
            cur = lf
            while cur != j:
                p = next(T.predecessors(cur)); T.remove_node(cur); cur = p; removed += 1
    if not removed: break
branches, stack, end_of = [], [(root, c) for c in T.successors(root)], {}
while stack:
    s, f = stack.pop()
    seq = [s, f]; cur = f
    while T.out_degree(cur) == 1:
        cur = next(T.successors(cur)); seq.append(cur)
    b = dict(id=len(branches), nodes=seq, parent=end_of.get(s))
    branches.append(b); end_of[seq[-1]] = b['id']
    for c in T.successors(seq[-1]): stack.append((seq[-1], c))
out = []
for b in branches:
    Pp = np.array([lps(pts[n]) for n in b['nodes']]); R = np.array([r[n] for n in b['nodes']])
    out.append(dict(id=b['id'], parent=b['parent'], pts=Pp.round(2).tolist(), r=R.round(2).tolist()))
json.dump(out, open('branches_pa.json', 'w'))
Ls = [float(np.sum(np.linalg.norm(np.diff(np.array(b['pts']), axis=0), axis=1))) for b in out]
print('branches', len(out), 'total %.0f mm' % sum(Ls), 'median %.1f' % np.median(Ls), 'terminal', sum(1 for b in out if not any(c['parent'] == b['id'] for c in out)))
