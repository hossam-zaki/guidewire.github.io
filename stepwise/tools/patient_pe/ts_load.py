"""TotalSegmentator's multi-label output for this CT (a NIfTI on the CT's own
lattice) -> ts/ts.npy (z, y, x uint8) and ts/names.json {label: name}.
Usage: python3 ts_load.py 13_angio_ts.nii.gz"""
import json, os, re, sys
import numpy as np
from nii import load

a, h = load(sys.argv[1])
names = dict((int(k), n) for k, n in re.findall(r'Label Key="(\d+)"[^>]*><!\[CDATA\[([^\]]+)\]\]>', h['ext'].decode('latin1')))
meta = json.load(open('meta.json'))
assert list(a.shape) == meta['shape'], 'TotalSegmentator labels are not on the CT lattice'
# NIfTI is RAS: the same voxels as the LPS CT when x and y are flipped in the affine
S = h['srow']; o = meta['origin']; sp = meta['spacing']
assert S[0, 0] < 0 and S[1, 1] < 0 and S[2, 2] > 0, 'unexpected axis order'
assert np.allclose([-S[0, 3], -S[1, 3], S[2, 3]], o, atol=0.5) and np.allclose(np.abs(np.diag(S[:, :3])), sp, atol=1e-3), 'grid differs from the CT'
os.makedirs('ts', exist_ok=True)
np.save('ts/ts.npy', np.ascontiguousarray(a))
json.dump(names, open('ts/names.json', 'w'))
print('labels', len(names), 'present', len(np.unique(a)) - 1)
