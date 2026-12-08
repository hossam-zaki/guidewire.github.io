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
          drain=PD, flow=4)
PANC = {'p_spda': 'v_portal', 'p_ipda': 'v_rgev', 'p_gda': 'v_portal',
        'p_dorsal_panc': 'v_splenic', 'p_splenic': 'v_splenic'}
add_organ('pancreas', 'Pancreas', ts_mask(r'pancreas'), 3.5, list(PANC), 'celiac', 0.009, 0.4,
          drain=PANC, flow=6)
SB = {'p_jej_a': 'v_jej_a', 'p_jejunal2': 'v_jej_a', 'p_jej_b': 'v_jej_b', 'p_jej_c': 'v_jej_c',
      'p_ile_a': 'v_ile', 'p_ic_ileal': 'v_ileocolic'}
add_organ('small_bowel', 'Small bowel', ts_mask(r'small_bowel', r'small_intestine'), 5.0, list(SB),
          'mesenteric', 0.0036, 0.6, drain=SB, soft=0.6, flow=30)
COLON = {'p_ic_colic': 'v_ileocolic', 'p_ic_cecal_ant': 'v_ileocolic', 'p_ic_cecal_post': 'v_ileocolic',
         'p_appendicular': 'v_ileocolic', 'p_rc_asc': 'v_rcv', 'p_rc_desc': 'v_rcv',
         'p_mca_r': 'v_mcv', 'p_mca_l': 'v_mcv', 'p_marg_tc': 'v_mcv', 'p_marginal': 'v_lcv',
         'p_lc_desc': 'v_lcv', 'p_sigmoid': 'v_sigv', 'p_sigmoid2': 'v_sigv', 'p_marg_sig': 'v_sigv',
         'p_sra_r': 'v_srv', 'p_sra_l': 'v_srv'}
add_organ('colon', 'Colon', ts_mask(r'colon', r'large_intestine', r'rectum'), 5.0, list(COLON),
          'mesenteric', 0.0036, 0.7, drain=COLON, soft=-0.35, flow=20)

# ---- soft tissue and gas that never stains
n = 0
n += add_soft('gallbladder', 'Gallbladder', ts_mask(r'gallbladder'), 1.0, grid=4.0)
n += add_soft('bladder', 'Urinary bladder', ts_mask(r'urinary_bladder', r'bladder'), 1.0)
n += add_soft('heart', 'Heart', ts_mask(r'heart.*'), 1.0, grid=6.0)
n += add_soft('lungs', 'Lungs', ts_mask(r'lung_.*', r'.*_lung.*', r'lung'), -0.8, grid=6.0)
print(f'  soft tissue: {len(SOFT)} meshes, {n} tris')

# ---- bones in the field of the GI runs (model z below ~330 mm)
zmax_lps = 330 - OFF[2]
tot = 0
for k, s in sorted(TS['segs'].items(), key=lambda kv: kv[1]['Name']):
    nm = s['Name'].lower().replace(' ', '_')
    if not re.search(r'vertebra|sacrum|hip|femur|rib|sternum|costal|pelvi|ilium|coccyx', nm):
        continue
    m = ts_mask(re.escape(nm))
    kk = np.nonzero(m.any(axis=(1, 2)))[0]
    if not len(kk) or ORG[2] + kk.min() * 3.0 > zmax_lps:
        continue
    grid = 2.6 if 'rib' in nm or 'costal' in nm else 3.0
    tot += add_bone('b_' + nm, s['Name'], m, grid=grid)
print(f'  bones: {len(BONES)}, {tot} tris')
