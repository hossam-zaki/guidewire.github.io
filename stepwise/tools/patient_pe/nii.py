import gzip, struct, numpy as np, sys
def load(p):
    b = gzip.open(p).read()
    dim = struct.unpack('<8h', b[40:56]); dt = struct.unpack('<h', b[70:72])[0]
    pix = struct.unpack('<8f', b[76:108]); off = int(struct.unpack('<f', b[108:112])[0])
    qf, sf = struct.unpack('<2h', b[252:256])
    q = struct.unpack('<6f', b[256:280])
    srow = np.array(struct.unpack('<12f', b[280:328])).reshape(3, 4)
    dtm = {2: np.uint8, 4: np.int16, 8: np.int32, 16: np.float32, 256: np.int8, 512: np.uint16, 768: np.uint32, 64: np.float64}[dt]
    n = dim[1:dim[0]+1]
    a = np.frombuffer(b[off:off + int(np.prod(n)) * np.dtype(dtm).itemsize], dtm).reshape(n[::-1])  # (z,y,x)
    # extension text (label names) if any
    ext = b[348:off]
    return a, dict(dim=n, pix=pix[1:4], qform=qf, sform=sf, quat=q, srow=srow, dtype=str(dtm), ext=ext)
if __name__ == '__main__':
    a, h = load(sys.argv[1])
    for k, v in h.items():
        print(k, v if k != 'ext' else (len(v), v[:400]))
    u, c = np.unique(a, return_counts=True); print(len(u), list(zip(u.tolist(), c.tolist()))[:130])
