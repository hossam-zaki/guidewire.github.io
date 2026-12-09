"""Skeleton -> rooted tree of branches -> named vessels.

Everything here works on index arrays in (z, y, x) order with `spc` the voxel
size in the same order, so lengths are in millimetres.
"""
import heapq
from collections import defaultdict
import numpy as np
from scipy import ndimage as ndi
from skimage.morphology import skeletonize

OFF26 = np.array([(a, b, c) for a in (-1, 0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1) if (a, b, c) != (0, 0, 0)])


def path_len(P, spc):
    P = np.asarray(P, float)
    return float(np.sum(np.linalg.norm(np.diff(P, axis=0) * spc, axis=1))) if len(P) > 1 else 0.0


def graph(mask):
    """mask -> (nodes {id: (z,y,x) centre}, edges [{'a','b','vox'}]) where a/b are node ids.
    Junction clusters and free ends are nodes; edges are ordered voxel paths."""
    sk = skeletonize(mask).astype(bool)
    nb = ndi.convolve(sk.astype(np.uint8), np.ones((3, 3, 3), np.uint8), mode='constant') - 1
    nb[~sk] = 0
    junc = sk & (nb >= 3)
    jl, nj = ndi.label(junc, np.ones((3, 3, 3), bool))
    sl, ns = ndi.label(sk & ~junc, np.ones((3, 3, 3), bool))
    nodes = {('j', j): np.argwhere(jl == j).mean(0) for j in range(1, nj + 1)}
    vox = defaultdict(list)
    for p in np.argwhere(sl > 0):
        vox[sl[tuple(p)]].append(tuple(p))
    shape = np.array(sk.shape)
    edges = []
    for e, P in vox.items():
        S = set(P)
        deg = {t: sum((t[0] + o[0], t[1] + o[1], t[2] + o[2]) in S for o in OFF26) for t in S}
        ends = [t for t in S if deg[t] <= 1] or [P[0]]
        start = ends[0]
        order, seen = [start], {start}
        while True:
            c = order[-1]
            nxt = [(c[0] + o[0], c[1] + o[1], c[2] + o[2]) for o in OFF26]
            nxt = [t for t in nxt if t in S and t not in seen]
            if not nxt:
                break
            t = min(nxt, key=lambda q: abs(q[0] - c[0]) + abs(q[1] - c[1]) + abs(q[2] - c[2]))
            order.append(t); seen.add(t)
        order = np.array(order)
        # which junction cluster touches each end
        def touch(p):
            best = None
            for o in OFF26:
                q = p + o
                if (q >= 0).all() and (q < shape).all() and jl[tuple(q)]:
                    best = int(jl[tuple(q)])
            return best
        ja, jb = touch(order[0]), touch(order[-1])
        a = ('j', ja) if ja else ('e', e, 0)
        b = ('j', jb) if jb else ('e', e, 1)
        if a == b and len(order) > 1:          # a loop back onto one cluster
            b = ('e', e, 1)
        for n_, p in ((a, order[0]), (b, order[-1])):
            if n_[0] == 'e':
                nodes[n_] = p.astype(float)
        edges.append(dict(a=a, b=b, vox=order))
    return nodes, edges


def rooted(nodes, edges, root_pt, spc):
    """Dijkstra from the node nearest root_pt; returns oriented edges and children."""
    adj = defaultdict(list)
    for i, e in enumerate(edges):
        e['len'] = max(path_len(e['vox'], spc), 0.3)
        adj[e['a']].append((e['b'], i)); adj[e['b']].append((e['a'], i))
    root = min(adj, key=lambda n: np.linalg.norm((nodes[n] - root_pt) * spc))
    dist = {root: 0.0}; par = {root: None}; pq = [(0.0, 0, root)]; cnt = 1
    while pq:
        d, _, n = heapq.heappop(pq)
        if d > dist[n]:
            continue
        for m, i in adj[n]:
            nd = d + edges[i]['len']
            if nd < dist.get(m, 1e18):
                dist[m] = nd; par[m] = (n, i); heapq.heappush(pq, (nd, cnt, m)); cnt += 1
    kids = defaultdict(list)
    for m, pi in par.items():
        if pi is None:
            continue
        n, i = pi
        e = edges[i]
        v = e['vox'] if np.linalg.norm(e['vox'][0] - nodes[n]) <= np.linalg.norm(e['vox'][-1] - nodes[n]) else e['vox'][::-1]
        kids[n].append(dict(node=m, edge=i, vox=v))
    return root, kids


def prune(root, kids, spc, min_tip=3.0):
    """drop terminal spurs shorter than min_tip mm, repeatedly"""
    for _ in range(4):
        changed = False
        for n in list(kids):
            keep = []
            for c in kids[n]:
                tip = not kids.get(c['node'])
                if tip and path_len(c['vox'], spc) < min_tip and len(kids[n]) > 1:
                    changed = True
                    continue
                keep.append(c)
            kids[n] = keep
        if not changed:
            break
    return kids


def weight(kids, node, w_of, memo=None):
    """downstream 'volume' below a node: sum over edges of length x r^2"""
    memo = {} if memo is None else memo
    if node in memo:
        return memo[node]
    s = 0.0
    for c in kids.get(node, []):
        s += w_of(c) + weight(kids, c['node'], w_of, memo)
    memo[node] = s
    return s


def stems(root, kids, w_of, label_of=None):
    """Split the rooted tree into vessels: from each start, follow the heaviest
    child (staying within one label when label_of is given); every other child
    starts a new vessel whose parent is the current one.
    Returns [{'vox': Nx3, 'parent': index or None, 'label': ...}]."""
    memo = {}
    out = []

    def run(node, first, parent_idx):
        path = [first['vox']]
        lab = label_of(first) if label_of else None
        me = len(out)
        out.append(dict(vox=None, parent=parent_idx, label=lab, start_node=node))
        cur = first['node']
        pending = []
        while True:
            ch = kids.get(cur, [])
            if not ch:
                break
            same = [c for c in ch if (label_of(c) == lab if label_of else True)]
            pool = same or []
            if not pool:
                pending += [(cur, c) for c in ch]
                break
            best = max(pool, key=lambda c: w_of(c) + weight(kids, c['node'], w_of, memo))
            pending += [(cur, c) for c in ch if c is not best]
            path.append(best['vox']); cur = best['node']
        out[me]['vox'] = np.vstack(path)
        out[me]['end_node'] = cur
        for n_, c in pending:
            run(n_, c, me)

    for c in kids.get(root, []):
        run(root, c, None)
    return out
