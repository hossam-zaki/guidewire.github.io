import numpy as np
from scipy import ndimage as ndi
from PIL import Image, ImageDraw
a = np.load('ct.npy', mmap_mode='r'); pa = np.load('pa_raw.npy'); z0 = 120
Z0, Z1, Y0, Y1, X0, X1 = 280, 350, 150, 290, 190, 360
c = np.asarray(a[Z0:Z1, Y0:Y1, X0:X1]).astype(np.float32)
m = pa[Z0 - z0:Z1 - z0, Y0:Y1, X0:X1]
sm = ndi.gaussian_filter(c, (0.8, 1.0, 1.0))
# within ~7 mm of the lumen
near = ndi.distance_transform_edt(~m, sampling=(0.7, 0.9746, 0.9746)) < 14
cand = near & ~m & (sm > -25) & (sm < 120)
seed = (320 - Z0, 235 - Y0, 285 - X0)
print('seed HU', sm[seed], cand[seed])
# the vessel wall and its partial-volume rim are as dense as clot but only a
# couple of voxels thick: erode them away, keep the core joined to the seed,
# and grow it back to its own edge
core = ndi.binary_erosion(cand, structure=np.ones((3, 5, 5)), iterations=1)
lab, n = ndi.label(core)
k = lab[seed] if lab[seed] else lab[tuple(np.argwhere(lab > 0)[np.argmin(np.linalg.norm(np.argwhere(lab > 0) - np.array(seed), axis=1))])]
core = lab == k
clot = ndi.binary_dilation(core, structure=np.ones((3, 5, 5))) & cand
clot = ndi.binary_fill_holes(clot)
for kk in range(clot.shape[0]):
    clot[kk] = ndi.binary_fill_holes(clot[kk])
clot &= ~m
print('clot mL', clot.sum() * 0.7 * 0.9746**2 / 1000)
zz, yy, xx = np.nonzero(clot)
print('extent z', zz.min() + Z0, zz.max() + Z0, 'y', yy.min() + Y0, yy.max() + Y0, 'x', xx.min() + X0, xx.max() + X0)
np.savez('clot_roi.npz', clot=clot, roi=np.array([Z0, Z1, Y0, Y1, X0, X1]))
tiles = []
for k in range(296, 344, 4):
    s = c[k - Z0]; g = (np.clip((s + 100) / 500, 0, 1) * 255).astype(np.uint8)
    rgb = np.stack([g, g, g], -1)
    cm = clot[k - Z0]; mm = m[k - Z0]
    rgb[cm] = (0.5 * rgb[cm] + [0, 110, 0]).astype(np.uint8)
    e = mm ^ np.roll(mm, 1, 0) | mm ^ np.roll(mm, 1, 1); rgb[e] = [255, 60, 60]
    im = Image.fromarray(rgb).resize((340, 280), Image.NEAREST); ImageDraw.Draw(im).text((3, 3), str(k), fill=(255, 255, 0))
    tiles.append(im)
sheet = Image.new('RGB', (340 * 4, 280 * 3))
for i, t in enumerate(tiles): sheet.paste(t, ((i % 4) * 340, (i // 4) * 280))
sheet.save('/tmp/claude-0/s/822964917576/scratchpad/pe_clot.png')
