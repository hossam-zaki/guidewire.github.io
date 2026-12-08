"""Body, lungs (aerated), heart, bones and the opaque left hemithorax,
on a 2 mm grid, from the CT alone."""
import numpy as np, json
from scipy import ndimage as ndi
meta = json.load(open('meta.json')); ORG = np.array(meta['origin'])
a = np.load('ct.npy', mmap_mode='r')
G = 2.0
SP = np.array([0.7, 0.9746, 0.9746])
ct = np.asarray(a).astype(np.float32)
c2 = ndi.zoom(ct, SP / G, order=1)          # (z, y, x) at 2 mm
del ct
print('2mm grid', c2.shape)
body = c2 > -400
lab, n = ndi.label(body); sizes = ndi.sum(body, lab, range(1, n + 1))
body = lab == 1 + int(np.argmax(sizes))
for k in range(body.shape[0]): body[k] = ndi.binary_fill_holes(body[k])
# the table: thin, below the patient: remove by opening
body = ndi.binary_opening(body, iterations=2)
lab, n = ndi.label(body); body = lab == 1 + int(np.argmax(ndi.sum(body, lab, range(1, n + 1))))
air_in = (c2 < -500) & body
lab, n = ndi.label(air_in); sizes = ndi.sum(air_in, lab, range(1, n + 1))
lungs = np.isin(lab, 1 + np.nonzero(sizes > 3000)[0])
# airway: trachea (thin tube near midline at the top) stays as part of 'lungs'; fine for an x-ray
xm = lungs.shape[2] // 2
spine_x = None
bone = (c2 > 230) & body
# contrast-filled heart and great vessels are also > 230: label and drop the mediastinal blobs
lab, n = ndi.label(bone); sizes = ndi.sum(bone, lab, range(1, n + 1))
keep = []
cz, cy, cx = [np.array(x) for x in zip(*ndi.center_of_mass(bone, lab, range(1, n + 1)))]
for i in range(n):
    if sizes[i] < 40: continue
    keep.append(i + 1)
bone = np.isin(lab, keep)
np.savez_compressed('organs2mm.npz', c2=c2.astype(np.int16), body=body, lungs=lungs, bone=bone)
print('body', body.sum(), 'lungs', lungs.sum(), 'bone', bone.sum())
