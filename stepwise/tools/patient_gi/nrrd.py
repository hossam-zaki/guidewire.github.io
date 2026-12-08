import gzip, numpy as np, re
def read_nrrd(path):
    d = open(path, 'rb').read()
    i = d.find(b'\n\n')
    hdr = d[:i].decode('latin1'); raw = d[i+2:]
    h = {}
    for l in hdr.split('\n')[1:]:
        if l.startswith('#') or not l.strip(): continue
        if ':=' in l:
            k, v = l.split(':=', 1)
        else:
            k, v = l.split(':', 1)
        h[k.strip()] = v.strip()
    sizes = [int(x) for x in h['sizes'].split()]
    assert h['type'] in ('unsigned char', 'uchar', 'uint8')
    data = gzip.decompress(raw) if h.get('encoding') == 'gzip' else raw
    arr = np.frombuffer(data, np.uint8).reshape(sizes[::-1])  # (z, y, x)
    dirs = [list(map(float, m.split(','))) for m in re.findall(r'\(([^)]*)\)', h['space directions'])]
    origin = list(map(float, re.findall(r'\(([^)]*)\)', h['space origin'])[0].split(',')))
    segs = {}
    for k, v in h.items():
        m = re.match(r'Segment(\d+)_(Name|LabelValue|Layer)$', k)
        if m: segs.setdefault(int(m.group(1)), {})[m.group(2)] = v
    return arr, dirs, origin, segs, h
