"""TotalSegmentator labels of this CT (13_angio_ts.nii.gz, same lattice as the CT)
on an exact 2 mm grid, plus the left hemithorax cavity: the space inside the
rib cage left of the mediastinum, which holds the aerated left lower lobe and
the collapsed/consolidated left upper lobe."""
import json, numpy as np
from scipy import ndimage as ndi
from skimage.morphology import convex_hull_image
meta = json.load(open('meta.json')); ORG = np.array(meta['origin']); SP = np.array(meta['spacing'])
ts = np.load('ts/ts.npy', mmap_mode='r'); ct = np.load('ct.npy', mmap_mode='r')
G = 2.0
ext = np.array([512, 512, 538]) * SP
shape = tuple(int(np.floor(e / G)) for e in ext[::-1])        # (z, y, x)
kz, ky, kx = [np.arange(n) * G / s for n, s in zip(shape, SP[::-1])]
Z, Y, X = np.meshgrid(kz, ky, kx, indexing='ij')
lab2 = ndi.map_coordinates(np.asarray(ts), [Z, Y, X], order=0).astype(np.uint8)
hu2 = ndi.map_coordinates(np.asarray(ct).astype(np.float32), [Z, Y, X], order=1).astype(np.int16)
del Z, Y, X
print('grid', shape)
RIBS = list(range(92, 118))
SKEL = RIBS + list(range(29, 48))
cav = np.zeros(shape, bool)
for k in range(shape[0]):
    m = np.isin(lab2[k], RIBS + [116])
    if m.sum() < 20:
        continue
    cav[k] = convex_hull_image(m)
cav &= ~np.isin(lab2, SKEL + [86, 87, 69, 70, 71, 72, 73, 74])
cav = ndi.binary_erosion(cav, iterations=3)                      # off the chest wall
lungs = np.isin(lab2, [10, 11, 12, 13, 14])
zl = np.nonzero(np.isin(lab2, [10, 11]).any((1, 2)))[0]
cav[:zl.min()] = False; cav[zl.max() + 1:] = False
MED = [15, 16, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 79] + list(range(1, 10)) + [18, 19, 20]
free = cav & ~np.isin(lab2, MED + [12, 13, 14]) & ~((lab2 == 0) & (hu2 > 200))   # no mediastinum, right lung or contrast
free = ndi.binary_opening(free, iterations=2)
lab, n = ndi.label(free)
seed = np.isin(lab2, [10, 11]) & free
best = np.bincount(lab[seed], minlength=n + 1); best[0] = 0
cavL = lab == int(np.argmax(best))
cavL |= np.isin(lab2, [10, 11])
print('left hemithorax %.0f mL (LLL %.0f, LUL %.0f)' % (cavL.sum() * 8 / 1000, (lab2 == 11).sum() * 8 / 1000, (lab2 == 10).sum() * 8 / 1000))
np.savez_compressed('ts/ts2.npz', lab2=lab2, hu2=hu2, cavL=cavL, cav=cav)
