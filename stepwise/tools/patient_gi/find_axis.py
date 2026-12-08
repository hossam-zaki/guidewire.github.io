"""Step 4: find the aorta (common path from the top to both femoral ends)
and the two iliac limbs in branches_raw.json, written to aorta.json."""
exec(open('tree.py').read())
r0 = roots[0]
ends = [b['id'] for b in B if not b['kids']]
def path_to(i):
    p = [i]
    while byid[p[-1]]['parent'] is not None: p.append(byid[p[-1]]['parent'])
    return p[::-1]
lowL = min([e for e in ends if byid[e]['P'][-1][0] > 0], key=lambda e: byid[e]['P'][-1][2])
lowR = min([e for e in ends if byid[e]['P'][-1][0] < 0], key=lambda e: byid[e]['P'][-1][2])
pL, pR = path_to(lowL), path_to(lowR)
common = [a for a, b in zip(pL, pR) if a == b]
json.dump(dict(aorta=common, L=pL[len(common):], R=pR[len(common):]), open('aorta.json', 'w'))
print('aorta', common, '\nL', pL[len(common):], '\nR', pR[len(common):])
