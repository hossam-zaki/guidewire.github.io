import json, numpy as np
exec(open('feat.py').read())
A = json.load(open('aorta.json'))
BIF = byid[A['aorta'][-1]]['P'][-1].copy()        # LPS of the aortic bifurcation
OFF = np.array([0.0, 27.0, 0.0]) - BIF            # model frame = LPS shifted so the bifurcation sits where the generic one did
def M(p): return (np.asarray(p, float) + OFF)

def mainpath(k):
    p = [k]
    while byid[p[-1]]['kids']:
        ks = byid[p[-1]]['kids']
        p.append(max(ks, key=lambda c: sublen(c) * exitinfo(c)[2]))
    return p

# ---------------- named chains (branch ids from the skeleton graph) ----------------
N = {}   # vid -> dict
def chain(ids):
    P = np.concatenate([byid[ids[0]]['P']] + [byid[i]['P'][1:] for i in ids[1:]])
    R = np.concatenate([byid[ids[0]]['R']] + [byid[i]['R'][1:] for i in ids[1:]])
    return P, R
used = set()
def named(vid, ids, name, parent, grp, **kw):
    P, R = chain(ids)
    used.update(ids)
    N[vid] = dict(id=vid, name=name, parent=parent, grp=grp, P=P, R=R, ids=list(ids), **kw)

# aorta and iliac/femoral axis
named('p_aorta', A['aorta'], 'Abdominal aorta', None, 'aorta', key=True, tier=1, abbr='AO')
named('p_cia_l', [168, 170, 171, 173, 183], 'Left common iliac artery', 'p_aorta', 'iliac', key=True, tier=1, abbr='L-CIA')
named('p_eia_l', [193], 'Left external iliac artery', 'p_cia_l', 'iliac', tier=2, abbr='L-EIA')
named('p_cfa_l', [195], 'Left common femoral artery', 'p_eia_l', 'iliac', tier=2, abbr='L-CFA')
named('p_sfa_l', [205], 'Left superficial femoral artery', 'p_cfa_l', 'iliac')
named('p_pfa_l', mainpath(196), 'Left profunda femoris', 'p_cfa_l', 'iliac')
named('p_iia_l', mainpath(184), 'Left internal iliac artery', 'p_cia_l', 'iliac', tier=2, abbr='L-IIA')
named('p_cia_r', [209], 'Right common iliac artery', 'p_aorta', 'iliac', key=True, tier=1, abbr='R-CIA')
named('p_eia_r', [215, 217], 'Right external iliac artery', 'p_cia_r', 'iliac', tier=2, abbr='R-EIA')
named('p_cfa_r', [219, 221], 'Right common femoral artery', 'p_eia_r', 'iliac', key=True, tier=1, abbr='R-CFA',
      note='The access. Puncture over the lower half of the femoral head, above the bifurcation.')
named('p_sfa_r', [227], 'Right superficial femoral artery', 'p_cfa_r', 'iliac')
named('p_pfa_r', [222, 224, 226], 'Right profunda femoris', 'p_cfa_r', 'iliac')
named('p_iia_r', mainpath(210), 'Right internal iliac artery', 'p_cia_r', 'iliac', tier=2, abbr='R-IIA')
named('p_iea_r', [216], 'Right inferior epigastric artery', 'p_eia_r', 'iliac')
named('p_dcia_r', [218], 'Right deep circumflex iliac artery', 'p_eia_r', 'iliac')
named('p_msa', [172], 'Median sacral artery', 'p_cia_l', 'iliac')

# celiac
named('p_celiac', [5, 11, 13, 14], 'Celiac axis', 'p_aorta', 'celiac', key=True, tier=1, abbr='CA', lp=0.5, ldir=[0, 1],
      note='This patient’s celiac leaves the front of the aorta at about T12 and runs forward and slightly down before it divides. A short trunk: the lateral is what opens it.')
named('p_lgastric', [6, 7, 8], 'Left gastric artery', 'p_celiac', 'celiac', key=True, tier=1, abbr='LGA', lp=0.6, ldir=[1, 1],
      note='The first and smallest celiac branch, rising toward the gastro-oesophageal junction before it turns down the lesser curve. The course along the lesser curve is extrapolated beyond what the CTA resolved.')
named('p_cha', [22], 'Common hepatic artery', 'p_celiac', 'celiac', key=True, tier=1, abbr='CHA', lp=0.5, ldir=[-1, 0],
      note='Runs right from the celiac toward the porta hepatis, then divides into the gastroduodenal and the proper hepatic.')
named('p_gda', [23], 'Gastroduodenal artery', 'p_cha', 'celiac', key=True, tier=1, abbr='GDA', lp=0.55, ldir=[-1, 0], danger=True,
      note='Descends behind the duodenal bulb from the common hepatic division. A posterior duodenal ulcer erodes into it, and the pancreaticoduodenal arcade feeds it from the SMA below.')
named('p_spda', [24], 'Superior pancreaticoduodenal artery', 'p_gda', 'celiac', key=True, tier=1, abbr='SPDA', lp=0.6, ldir=[-1, -1], danger=True,
      note='The celiac half of the pancreaticoduodenal arcade, curving round the pancreatic head toward the inferior pancreaticoduodenal from the SMA.')
named('p_pha', [26, 28], 'Proper hepatic artery', 'p_cha', 'celiac', tier=2, abbr='PHA', lp=0.6, ldir=[-1, 1],
      note='Continues to the liver beyond the gastroduodenal. A gastroduodenal embolization is done distal to this division so the liver keeps its supply.')
named('p_rha', [29, 31], 'Right hepatic artery', 'p_pha', 'celiac', tier=2, abbr='RHA', lp=0.6, ldir=[-1, 1])
named('p_lha', [36], 'Left hepatic artery', 'p_pha', 'celiac', tier=2, abbr='LHA', lp=0.6, ldir=[1, 1])
named('p_seg4', [30], 'Segment 4 (middle hepatic) branch', 'p_rha', 'celiac')
named('p_splenic', mainpath(37), 'Splenic artery', 'p_celiac', 'celiac', key=True, tier=1, abbr='SA', lp=0.45, ldir=[1, 0],
      note='Runs left and back along the pancreas to the splenic hilum, characteristically tortuous, giving pancreatic branches on the way.')
named('p_dorsal_panc', [15, 17], 'Dorsal pancreatic artery', 'p_celiac', 'celiac',
      note='Leaves the celiac division and runs down behind the neck of the pancreas.')

# SMA
named('p_sma', mainpath(66), 'Superior mesenteric artery', 'p_aorta', 'mesenteric', key=True, tier=1, abbr='SMA', lp=0.35, ldir=[1, 0],
      note='Arises just below the celiac and runs down in the small bowel mesentery, in front of the aorta, to the right lower quadrant.')
named('p_ipda', mainpath(73), 'Inferior pancreaticoduodenal artery', 'p_sma', 'mesenteric', key=True, tier=1, abbr='IPDA', lp=0.6, ldir=[-1, -1], danger=True,
      note='The SMA half of the arcade. It is what re-pressurises a gastroduodenal artery that was embolized only from above.')
named('p_mid_colic', [97], 'Middle colic artery', 'p_sma', 'mesenteric', key=True, tier=1, abbr='MCA', lp=0.5, ldir=[0, 1],
      note='Leaves the SMA below the pancreas and runs forward into the transverse mesocolon. Its branches along the colon are extrapolated.')
named('p_right_colic', [113], 'Right colic artery', 'p_sma', 'mesenteric', key=True, tier=1, abbr='RCA', lp=0.6, ldir=[-1, 0],
      note='Runs right to the ascending colon. Colonic branches behave like end arteries, which is why embolization here carries a real ischaemic risk.')
named('p_ileocolic', mainpath(81), 'Ileocolic artery', 'p_sma', 'mesenteric', key=True, tier=1, abbr='ICA', lp=0.6, ldir=[-1, -1],
      note='The last colic branch of the SMA, down to the ileocaecal junction. The caecum is the commonest site for a bleeding angiodysplasia.')
named('p_jejunal1', [115], 'Jejunal branch', 'p_sma', 'mesenteric')
named('p_jejunal2', [118], 'Jejunal branch', 'p_sma', 'mesenteric')

# IMA
named('p_ima', [146, 148, 149, 150], 'Inferior mesenteric artery', 'p_aorta', 'mesenteric', key=True, tier=1, abbr='IMA', lp=0.45, ldir=[1, -1],
      note='Small, from the left front of the aorta a few centimetres above the bifurcation. Easy to pass over on a survey run.')
named('p_left_colic', [160, 162], 'Left colic artery', 'p_ima', 'mesenteric', key=True, tier=1, abbr='LCA', lp=0.6, ldir=[1, 1],
      note='To the descending colon, dividing into ascending and descending limbs. The ascending limb is the marginal artery up to the splenic flexure.')
named('p_sigmoid', [152, 154], 'Sigmoid artery', 'p_ima', 'mesenteric', key=True, tier=1, abbr='SIG', lp=0.65, ldir=[1, -1],
      note='To the sigmoid colon. Diverticula are commonest here.')
named('p_sup_rectal', [153], 'Superior rectal artery', 'p_sigmoid', 'mesenteric', tier=2, abbr='SRA', lp=0.6, ldir=[-1, -1],
      note='The terminal IMA, descending into the pelvis behind the sigmoid to divide on the back of the rectum. Its pelvic course is extrapolated.')

# renals
named('p_renal_r', [127, 128, 129, 131], 'Right renal artery', 'p_aorta', 'renal', key=True, tier=1, abbr='R-RA', lp=0.4, ldir=[-1, 1],
      note='Runs right and down behind the cava to the hilum. Not a GI vessel, but it is on every aortogram and is the commonest thing mistaken for a mesenteric branch on an AP run.')
named('p_renal_l', [124], 'Left renal artery', 'p_aorta', 'renal', key=True, tier=1, abbr='L-RA', lp=0.5, ldir=[1, 1])

# ---------------- everything else: hang it off its named ancestor ----------------
GENERIC = {'p_aorta': 'Lumbar artery', 'p_celiac': 'Celiac branch', 'p_lgastric': 'Left gastric branch', 'p_cha': 'Hepatic branch',
           'p_gda': 'Gastroduodenal branch', 'p_pha': 'Hepatic branch', 'p_rha': 'Right hepatic branch', 'p_lha': 'Left hepatic branch',
           'p_splenic': 'Pancreatic branch of the splenic', 'p_dorsal_panc': 'Pancreatic branch', 'p_sma': 'Jejunal or ileal branch',
           'p_ipda': 'Pancreaticoduodenal branch', 'p_ileocolic': 'Ileocolic branch', 'p_ima': 'Inferior mesenteric branch',
           'p_sigmoid': 'Sigmoid branch', 'p_renal_r': 'Right renal segmental branch', 'p_renal_l': 'Left renal branch',
           'p_iia_l': 'Left internal iliac branch', 'p_iia_r': 'Right internal iliac branch', 'p_cia_l': 'Left common iliac branch',
           'p_cia_r': 'Right common iliac branch', 'p_eia_l': 'Left external iliac branch', 'p_eia_r': 'Right external iliac branch',
           'p_cfa_l': 'Left femoral branch', 'p_cfa_r': 'Right femoral branch', 'p_sfa_l': 'Femoral branch', 'p_sfa_r': 'Femoral branch',
           'p_pfa_l': 'Profunda branch', 'p_pfa_r': 'Profunda branch', 'p_spda': 'Pancreaticoduodenal branch', 'p_seg4': 'Hepatic branch',
           'p_mid_colic': 'Middle colic branch', 'p_right_colic': 'Right colic branch', 'p_left_colic': 'Left colic branch',
           'p_sup_rectal': 'Superior rectal branch', 'p_jejunal1': 'Jejunal branch', 'p_jejunal2': 'Jejunal branch', 'p_msa': 'Sacral branch',
           'p_iea_r': 'Epigastric branch', 'p_dcia_r': 'Circumflex branch'}
owner = {}
for vid, v in N.items():
    for i in v['ids']: owner[i] = vid
def vessel_of_branch(i):
    # which named vessel (or generic) contains branch i
    return owner.get(i)
gen = 0
order = [b['id'] for b in B]
# breadth-first so parents exist first
from collections import deque
q = deque([A['aorta'][0]])
seen = set()
while q:
    i = q.popleft()
    if i in seen: continue
    seen.add(i)
    for c in byid[i]['kids']: q.append(c)
    if i in used: continue
    pb = byid[i]['parent']
    if pb is None: continue
    pv = owner.get(pb)
    if pv is None: continue
    # drop spurs inside a big parent (exit radius large, short)
    ex, d, r = exitinfo(i)
    if sublen(i) < 10 or (r > 3.2 and N[pv]['grp'] != 'iliac' and pv != 'p_aorta' and False):
        continue
    if pv == 'p_aorta' and (r > 3.0 or sublen(i) < 12):
        continue
    if byid[i]['len'] < 4 and not byid[i]['kids']:
        continue
    root = pv
    while root in N and root.startswith('p_') and N[root].get('generated') and N[root]['parent']: root = N[root]['parent']
    nm = GENERIC.get(root, 'Branch')
    vid = 'p_b%d' % i
    N[vid] = dict(id=vid, name=nm, parent=pv, grp=N[pv]['grp'], P=byid[i]['P'], R=byid[i]['R'], ids=[i], generated=True, gen_root=root)
    owner[i] = vid
print('named', sum(1 for v in N.values() if not v.get('generated')), 'generic', sum(1 for v in N.values() if v.get('generated')))
json.dump({k: dict(name=v['name'], parent=v['parent'], grp=v['grp'], ids=v['ids']) for k, v in N.items()}, open('named_index.json', 'w'))
import pickle; pickle.dump(dict(N=N, OFF=OFF, BIF=BIF), open('named.pkl', 'wb'))
