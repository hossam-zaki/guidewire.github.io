import numpy as np, time, json, networkx as nx
from scipy import ndimage as ndi
from skimage.morphology import skeletonize
t0 = time.time()
d = np.load('vol.npz'); sim = d['sim']; org = d['origin']
SP = np.array([3.0, 0.7109375, 0.7109375])   # k, j, i spacing (mm)
KTOP = 156
art = (sim[:KTOP] == 1)
kk, jj, ii = np.nonzero(art)
pad = 4
k0, k1 = 0, KTOP
j0, j1 = jj.min() - pad, jj.max() + pad + 1
i0, i1 = ii.min() - pad, ii.max() + pad + 1
sub = art[k0:k1, j0:j1, i0:i1].astype(np.float32)
ISO = 0.8
zoom = SP / ISO
sm = ndi.zoom(sub, zoom, order=1)
sm = ndi.gaussian_filter(sm, sigma=0.6)
mask = sm > 0.45
# keep largest component
lab, n = ndi.label(mask, np.ones((3, 3, 3)))
sz = np.bincount(lab.ravel()); sz[0] = 0
mask = lab == sz.argmax()
print('iso mask', mask.shape, int(mask.sum()), 'comps', n, 'time %.0f' % (time.time() - t0))
edt = ndi.distance_transform_edt(mask) * ISO
sk = skeletonize(mask)
print('skeleton voxels', int(sk.sum()), 'time %.0f' % (time.time() - t0))
# iso index -> LPS mm
def to_lps(p):   # p = (kz, jy, ix) iso indices
    k = p[0] * ISO / SP[0] + k0; j = p[1] * ISO / SP[1] + j0; i = p[2] * ISO / SP[2] + i0
    return [org[0] + i * SP[2], org[1] + j * SP[1], org[2] + k * SP[0]]
np.savez_compressed('iso.npz', mask=mask, edt=edt.astype(np.float32), sk=sk,
                    meta=np.array([k0, j0, i0, ISO]))
print('done %.0f' % (time.time() - t0))
