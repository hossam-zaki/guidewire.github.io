exec(open('tree.py').read())
A = json.load(open('aorta.json'))
def exitinfo(k):
    b = byid[k]; par = byid[b['parent']] if b['parent'] is not None else None
    P, R = b['P'], b['R']
    if par is None: return P[0], P[min(5, len(P)-1)] - P[0], float(np.median(R))
    pr = float(np.max(par['R'])) if len(par['R']) else 0
    o = P[0]; dist = np.linalg.norm(P - o, axis=1)
    rpar = float(R[0])
    out = np.nonzero(dist > rpar)[0]
    e = out[0] if len(out) else len(P) - 1
    f = np.nonzero(dist > rpar + 10)[0]; f = f[0] if len(f) else len(P) - 1
    rr = R[e:f+1] if f > e else R[e:]
    return P[e], P[f] - P[e], float(np.median(rr)) if len(rr) else float(R[-1])
def show(k, depth=0, maxdepth=6, minlen=8):
    b = byid[k]; ex, d, r = exitinfo(k)
    dn = d / (np.linalg.norm(d) or 1)
    tag = ''.join(['L' if dn[0] > 0.5 else 'R' if dn[0] < -0.5 else '',
                   'P' if dn[1] > 0.5 else 'A' if dn[1] < -0.5 else '',
                   'S' if dn[2] > 0.5 else 'I' if dn[2] < -0.5 else ''])
    sl = sublen(k)
    if sl < minlen and depth > 0: return
    print('  ' * depth + f"#{k} r{r:.1f} len{b['len']:.0f} sub{sl:.0f} dir{tag or '-'} start{np.round(b['P'][0]).astype(int).tolist()} end{np.round(b['P'][-1]).astype(int).tolist()}")
    if depth < maxdepth:
        for c in sorted(b['kids'], key=lambda c: -sublen(c)): show(c, depth + 1, maxdepth, minlen)
