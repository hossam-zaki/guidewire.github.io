"""Pulmonary arterial mask, restricted to where the arteries can be:
the aerated right lung (the left lung is collapsed and its arteries are not
opacified past the clot) and a box around the central arteries above the
valve. Plus the central thrombus."""
import numpy as np, json
from scipy import ndimage as ndi
z0 = 120
pa = np.load('pa_raw.npy'); lungs = np.load('lungs.npy')
Z, Y, X = pa.shape
lab, n = ndi.label(lungs)
sizes = ndi.sum(lungs, lab, range(1, n + 1))
# split the (connected) lungs at the midline: right lung = patient right = low x
right = lungs.copy(); right[:, :, 250:] = False
# vessels inside the lung are holes in the air mask: fill them (per slice,
# and in 3D), then reach a few millimetres past the pleura for the hilum
rf = right.copy()
for k in range(rf.shape[0]):
    rf[k] = ndi.binary_fill_holes(rf[k])
rf = ndi.binary_fill_holes(ndi.binary_closing(rf, iterations=3))
rl = ndi.binary_dilation(rf, iterations=5)
box = np.zeros_like(pa)
box[296 - z0:346 - z0, 150:262, 195:346] = True
# in the lung there is nothing to confuse with dense contrast: no upper limit
# (the lower lobe arteries here are densely opacified); in the mediastinum
# keep the SVC out
a_ = np.load('ct.npy', mmap_mode='r')
sm = ndi.gaussian_filter(np.asarray(a_[z0:z0 + Z]).astype(np.float32), 0.6)
dense = ndi.binary_dilation(sm > 600, iterations=2)
m = (sm > 215) & (rl | (box & (sm < 560) & ~dense))
# clot in the lung arteries shows as a grey core inside a ring of contrast
# (the polo-mint sign): fill the rings, in all three orientations
lum = m & rl
holes = np.zeros_like(lum)
for k in range(lum.shape[0]):
    holes[k] |= ndi.binary_fill_holes(lum[k]) & ~lum[k]
for j in range(lum.shape[1]):
    holes[:, j] |= ndi.binary_fill_holes(lum[:, j]) & ~lum[:, j]
for i in range(lum.shape[2]):
    holes[:, :, i] |= ndi.binary_fill_holes(lum[:, :, i]) & ~lum[:, :, i]
holes &= (sm > -40) & (sm < 170)
lab_h, nh = ndi.label(holes)
hs = ndi.sum(holes, lab_h, range(1, nh + 1))
holes = np.isin(lab_h, 1 + np.nonzero(hs >= 8)[0])        # ignore single-voxel noise
print('peripheral clot voxels', int(holes.sum()), 'mL', round(holes.sum() * 0.9746**2 * 0.7 / 1000, 2), 'pieces', int((hs >= 8).sum()))
m |= holes
np.save('clot_periph.npy', holes)
c = np.load('clot_roi.npz'); roi = c['roi']
clot = np.zeros_like(pa); clot[roi[0] - z0:roi[1] - z0, roi[2]:roi[3], roi[4]:roi[5]] = c['clot']
clot[:, :, 322:] = False
m |= clot
lab, n = ndi.label(m)
seed = (320 - z0, 198, 320)
tree = lab == lab[seed]
print('tree voxels', tree.sum(), 'mL', tree.sum() * 0.9746**2 * 0.7 / 1000, 'components', n)
zz, yy, xx = np.nonzero(tree)
print('z', zz.min() + z0, zz.max() + z0, 'x', xx.min(), xx.max(), 'y', yy.min(), yy.max())
np.save('rtree.npy', tree); np.save('clot_full.npy', clot)
from PIL import Image
f = lambda p: Image.fromarray((255 * (1 - np.clip(p / 40, 0, 1))).astype(np.uint8))
cor = f(tree.sum(1)[::-1].astype(float)).resize((512, int(350 * 0.7 / 0.9746) * 1))
ax = f(tree.sum(0).astype(float))
sheet = Image.new('L', (1024, 512), 255); sheet.paste(cor, (0, 0)); sheet.paste(ax, (512, 0))
sheet.save('/tmp/claude-0/s/822964917576/scratchpad/rtree.png')
