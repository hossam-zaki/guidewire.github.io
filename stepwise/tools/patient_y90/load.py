"""Step 1: the CT and its segmentation -> ct.npy, lab.npy (z, y, x), names.json, meta.json.

    python3 load.py "6168 ARTERIELLE.nrrd" 6168_arterielle_ts.seg.nrrd

The CT may be the original NRRD or a NIfTI made from it (SimpleITK keeps the
geometry). The segmentation is the .seg.nrrd with TotalSegmentator's labels
(1-117, named) and the hepatic arteries segmented from the same CT (named
segments: celiac_trunk, common_hepatic_artery, left_hepatic_artery,
right_hepatic_artery, gastroduodenal_artery, right_gastroepiploic_artery,
splenic_artery, left_gastric_artery). Both must share one grid."""
import gzip, json, re, struct, sys
import numpy as np
from nrrd import read_nrrd


def read_ct(path):
    if path.endswith('.nrrd'):
        a, dirs, origin, _, h = read_nrrd(path, any_type=True)
        assert h.get('space') == 'left-posterior-superior', h.get('space')
        D = np.array(dirs)
        return np.asarray(a, np.int16), np.array(origin), D
    b = gzip.open(path).read()
    dim = struct.unpack('<8h', b[40:56]); dt = struct.unpack('<h', b[70:72])[0]
    off = int(struct.unpack('<f', b[108:112])[0])
    slope, inter = struct.unpack('<2f', b[112:120])
    srow = np.array(struct.unpack('<12f', b[280:328])).reshape(3, 4)
    dtm = {2: np.uint8, 4: np.int16, 8: np.int32, 16: np.float32, 512: np.uint16}[dt]
    n = dim[1:dim[0] + 1]
    a = np.frombuffer(b[off:off + int(np.prod(n)) * np.dtype(dtm).itemsize], dtm).reshape(n[::-1])
    if slope not in (0.0, 1.0) or inter:
        a = a * (slope or 1) + inter
    A = np.diag([-1.0, -1.0, 1.0]) @ srow          # RAS -> LPS
    return np.asarray(a, np.int16), A[:, 3], A[:, :3].T


ct, org, D = read_ct(sys.argv[1])
lab, dirs, origin, segs, h = read_nrrd(sys.argv[2])
assert h.get('space') == 'left-posterior-superior'
spc = np.diag(D)
assert np.allclose(D, np.diag(spc), atol=1e-4) and (spc > 0).all(), 'expects an axis-aligned LPS grid'
assert np.allclose(np.array(dirs), D, atol=1e-3) and np.allclose(origin, org, atol=0.05), 'CT and segmentation grids differ'
assert ct.shape == lab.shape, (ct.shape, lab.shape)
names = {int(s['LabelValue']): s['Name'] for s in segs.values() if int(s.get('Layer', 0)) == 0}
np.save('ct.npy', ct)
np.save('lab.npy', np.ascontiguousarray(lab))
json.dump({str(k): v for k, v in sorted(names.items())}, open('names.json', 'w'), indent=0)
json.dump(dict(origin=[float(x) for x in org], spacing=[float(x) for x in spc], shape=list(ct.shape)), open('meta.json', 'w'))
print('CT', ct.shape, 'spacing', spc, 'origin', np.round(org, 2), '|', len(names), 'labels')
