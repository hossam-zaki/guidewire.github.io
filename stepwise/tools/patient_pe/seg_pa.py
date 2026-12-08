"""Pulmonary arterial lumen by region growing from the main PA, kept apart
from the systemic side by intensity (this CTPA: PA ~300 HU, aorta and veins
~180 HU, SVC ~900 HU)."""
import numpy as np, json
from scipy import ndimage as ndi
a = np.load('ct.npy', mmap_mode='r'); meta = json.load(open('meta.json'))
Z, Y, X = a.shape
z0, z1 = 120, 470
ct = np.asarray(a[z0:z1]).astype(np.int16)
sm = ndi.gaussian_filter(ct.astype(np.float32), 0.6)
# body air -> lungs
air = sm < -400
lab, n = ndi.label(air)
# outside air touches the volume border in x/y
border = set(np.unique(np.r_[lab[:, 0, :].ravel(), lab[:, -1, :].ravel(), lab[:, :, 0].ravel(), lab[:, :, -1].ravel()]))
sizes = ndi.sum(air, lab, range(1, n + 1))
inner = [i + 1 for i in np.argsort(sizes)[::-1][:6] if (i + 1) not in border and sizes[i] > 20000]
lungs = np.isin(lab, inner)
print('lung components', [int(sizes[i - 1]) for i in inner])
lungs_d = ndi.binary_dilation(lungs, iterations=4)
# dense SVC / brachiocephalic contrast and its partial-volume rim
dense = ndi.binary_dilation(sm > 600, iterations=2)
cand = (sm > 215) & (sm < 560) & ~dense
seed = (320 - z0, 198, 320)
print('seed HU', ct[seed], 'cand', cand[seed])
lab, n = ndi.label(cand)
pa = lab == lab[seed]
print('PA component voxels', int(pa.sum()), 'mL', pa.sum() * 0.975**2 * 0.7 / 1000)
zz, yy, xx = np.nonzero(pa)
print('extent z', zz.min() + z0, zz.max() + z0, 'y', yy.min(), yy.max(), 'x', xx.min(), xx.max())
np.save('pa_raw.npy', pa); np.save('lungs.npy', lungs)
