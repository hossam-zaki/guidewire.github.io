import numpy as np, networkx as nx, json, time
from scipy import ndimage as ndi
d = np.load('iso.npz'); mask = d['mask']; edt = d['edt']; sk = d['sk']; k0, j0, i0, ISO = d['meta']
v = np.load('vol.npz'); org = v['origin']
SP = np.array([3.0, 0.7109375, 0.7109375])
def lps(p):
    k = p[0] * ISO / SP[0] + k0; j = p[1] * ISO / SP[1] + j0; i = p[2] * ISO / SP[2] + i0
    return np.array([org[0] + i * SP[2], org[1] + j * SP[1], org[2] + k * SP[0]])
pts = np.argwhere(sk)
idx = {tuple(p): n for n, p in enumerate(pts)}
G = nx.Graph()
for n, p in enumerate(pts):
    G.add_node(n, r=float(edt[tuple(p)]))
offs = [(a, b, c) for a in (-1, 0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1) if (a, b, c) != (0, 0, 0)]
for n, p in enumerate(pts):
    for o in offs:
        q = (p[0] + o[0], p[1] + o[1], p[2] + o[2])
        m = idx.get(q)
        if m is not None and m > n:
            G.add_edge(n, m, w=ISO * np.sqrt(o[0]**2 + o[1]**2 + o[2]**2))
comps = sorted(nx.connected_components(G), key=len, reverse=True)
print('skeleton comps', len(comps), [len(c) for c in comps[:8]])
G = G.subgraph(comps[0]).copy()
# root: top-most node among big radius (aorta)
cand = [n for n in G if G.nodes[n]['r'] > 6]
root = max(cand, key=lambda n: pts[n][0])
print('root', pts[root], lps(pts[root]), 'r', G.nodes[root]['r'])
# weighted shortest-path tree: thin vessels cost more, so loops break in the thin part
for a, b, dd in G.edges(data=True):
    r = 0.5 * (G.nodes[a]['r'] + G.nodes[b]['r'])
    dd['cost'] = dd['w'] / max(r, 0.6) ** 1.0
dist, paths = nx.single_source_dijkstra(G, root, weight='cost')
parent = {}
for n, path in paths.items():
    if len(path) > 1: parent[n] = path[-2]
T = nx.DiGraph()
for n, p in parent.items(): T.add_edge(p, n)
T.add_node(root)
print('tree nodes', T.number_of_nodes(), 'loop edges dropped', G.number_of_edges() - T.number_of_edges())
# prune short terminal spurs iteratively
def branch_len(T, n):
    L = 0; cur = n
    while True:
        p = next(iter(T.predecessors(cur)), None)
        if p is None: return L, cur
        L += np.linalg.norm((pts[cur] - pts[p]) * ISO)
        cur = p
        if T.out_degree(cur) > 1: return L, cur
for it in range(10):
    removed = 0
    leaves = [n for n in T if T.out_degree(n) == 0 and n != root]
    for lf in leaves:
        L, j = branch_len(T, lf)
        if T.out_degree(j) <= 1: continue
        rj = G.nodes[j]['r']
        # radius of the would-be branch, away from the junction
        cur = lf; rs = []
        while cur != j:
            rs.append(G.nodes[cur]['r']); cur = next(T.predecessors(cur))
        rb = float(np.median(rs)) if rs else 0
        spur = L < max(3.0, 1.3 * rj) or (L < rj + 6.0) or (rb > 0.6 * rj and L < 2.5 * rj)
        if spur:
            cur = lf
            while cur != j:
                p = next(T.predecessors(cur)); T.remove_node(cur); cur = p; removed += 1
    if not removed: break
print('after prune nodes', T.number_of_nodes())
# split into branches (junction to junction)
branches = []
def walk(start, first):
    seq = [start, first]; cur = first
    while T.out_degree(cur) == 1:
        cur = next(T.successors(cur)); seq.append(cur)
    return seq
stack = [(root, c) for c in T.successors(root)]
bid_of_end = {}
while stack:
    s, f = stack.pop()
    seq = walk(s, f)
    b = dict(id=len(branches), nodes=seq, parent=bid_of_end.get(s))
    branches.append(b)
    bid_of_end[seq[-1]] = b['id']
    for c in T.successors(seq[-1]): stack.append((seq[-1], c))
# root branch handling: root may have 1 child -> first branch parent None
out = []
for b in branches:
    P = np.array([lps(pts[n]) for n in b['nodes']])
    R = np.array([G.nodes[n]['r'] for n in b['nodes']])
    out.append(dict(id=b['id'], parent=b['parent'], pts=P.round(2).tolist(), r=R.round(2).tolist()))
json.dump(out, open('branches_raw.json', 'w'))
L = [sum(np.linalg.norm(np.diff(np.array(b['pts']), axis=0), axis=1)) for b in out]
print('branches', len(out), 'total length mm %.0f' % sum(L), 'median len %.1f' % np.median(L))
