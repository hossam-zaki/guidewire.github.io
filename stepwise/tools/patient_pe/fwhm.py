"""Lung artery radii from the CT itself: half-maximum edge in 8 directions
around each centreline point (the skeleton's distance map under-reads
small vessels)."""
import pickle, json, numpy as np
from scipy import ndimage as ndi
meta = json.load(open('meta.json')); ORG = np.array(meta['origin']); SPC = np.array(meta['spacing'])
a = np.load('ct.npy', mmap_mode='r')
A = pickle.load(open('assembled.pkl', 'rb')); N = A['nodes']
# smoothed CT in the right-lung region of interest
z0, z1 = 150, 450
ct = ndi.gaussian_filter(np.asarray(a[z0:z1]).astype(np.float32), 0.7)
def vox(p):           # LPS -> (k, j, i) float index into ct
    return np.array([(p[2] - ORG[2]) / SPC[2] - z0, (p[1] - ORG[1]) / SPC[1], (p[0] - ORG[0]) / SPC[0]])
def sample(P):
    Q = np.array([vox(p) for p in P]).T
    return ndi.map_coordinates(ct, Q, order=1, mode='nearest')
for i, n in N.items():
    P = n['pts']; R = []
    for k in range(len(P)):
        t = P[min(k + 1, len(P) - 1)] - P[max(k - 1, 0)]; t = t / (np.linalg.norm(t) + 1e-9)
        u = np.cross(t, [0, 0, 1.0]); u = u / (np.linalg.norm(u) + 1e-9) if np.linalg.norm(u) > 0.1 else np.cross(t, [1.0, 0, 0])
        u /= np.linalg.norm(u); w = np.cross(t, u)
        c = sample([P[k]])[0]
        half = (max(c, 150) + (-850)) / 2
        rs = []
        for ang in np.linspace(0, np.pi * 2, 8, endpoint=False):
            dvec = np.cos(ang) * u + np.sin(ang) * w
            s = np.arange(0.25, 14, 0.25)
            vals = sample([P[k] + dvec * x for x in s])
            j = np.argmax(vals < half)
            if vals[j] < half: rs.append(s[j])
        R.append(float(np.median(rs)) if rs else n['r'][k])
    n['r_fwhm'] = np.array(R)
pickle.dump(A, open('assembled.pkl', 'wb'))
allr = np.concatenate([n['r_fwhm'] for n in N.values()]); alle = np.concatenate([n['r'] for n in N.values()])
print('edt r median %.1f  fwhm r median %.1f  p90 %.1f / %.1f' % (np.median(alle), np.median(allr), np.percentile(alle, 90), np.percentile(allr, 90)))
for i in (135, 60, 61, 99, 52, 45): print(i, 'edt', np.median(N[i]['r']).round(1), 'fwhm', np.median(N[i]['r_fwhm']).round(1))
