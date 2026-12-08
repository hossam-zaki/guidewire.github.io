"""CT -> ct.npy (z, y, x) int16 and meta.json"""
import gzip, json, re, sys, numpy as np
f = sys.argv[1]
d = open(f, 'rb').read()
i = d.find(b'\n\n')
h = d[:i].decode('latin1')
sizes = [int(x) for x in re.search(r'sizes: (.*)', h).group(1).split()]
dirs = [[float(v) for v in t.split(',')] for t in re.findall(r'\(([^)]*)\)', re.search(r'space directions: (.*)', h).group(1))]
org = [float(v) for v in re.search(r'space origin: \((.*)\)', h).group(1).split(',')]
raw = gzip.decompress(d[i + 2:])
a = np.frombuffer(raw, '<i2').reshape(sizes[::-1])
np.save('ct.npy', a)
spc = [dirs[0][0], dirs[1][1], dirs[2][2]]
json.dump(dict(origin=org, spacing=spc, shape=list(a.shape)), open('meta.json', 'w'))
print(a.shape, a.dtype, spc, org, 'HU range', a.min(), a.max())
