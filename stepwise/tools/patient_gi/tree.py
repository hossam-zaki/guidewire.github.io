import json, numpy as np
B = json.load(open('branches_raw.json'))
for b in B:
    b['P'] = np.array(b['pts']); b['R'] = np.array(b['r'])
    b['len'] = float(np.linalg.norm(np.diff(b['P'], axis=0), axis=1).sum())
    b['kids'] = []
byid = {b['id']: b for b in B}
for b in B:
    if b['parent'] is not None: byid[b['parent']]['kids'].append(b['id'])
def subtree(i):
    out = [i]
    for k in byid[i]['kids']: out += subtree(k)
    return out
def sublen(i): return sum(byid[j]['len'] for j in subtree(i))
def meanr(i, n=None):
    R = byid[i]['R']; return float(np.median(R[:n] if n else R))
roots = [b['id'] for b in B if b['parent'] is None]
# follow largest-radius continuation
def follow(i, stop=None):
    path = [i]
    while byid[path[-1]]['kids']:
        ks = byid[path[-1]]['kids']
        best = max(ks, key=lambda k: (meanr(k, 8) ** 2) * min(sublen(k), 400))
        if stop and stop(path[-1], ks): break
        path.append(best)
    return path
