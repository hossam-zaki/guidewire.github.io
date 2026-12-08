"""Step 1: read the 'IR simulator model' segmentation (.seg.nrrd from 3D Slicer)
into vol.npz. Labels: 1 merged arterial tree, 2 liver, 3 spleen (single layer)."""
import sys, numpy as np
from nrrd import read_nrrd
arr, dirs, origin, segs, h = read_nrrd(sys.argv[1])
assert h.get('space') == 'left-posterior-superior', h.get('space')
print({k: v['Name'] for k, v in segs.items()}, arr.shape, dirs, origin)
np.savez_compressed('vol.npz', sim=arr, dirs=np.array(dirs), origin=np.array(origin))
