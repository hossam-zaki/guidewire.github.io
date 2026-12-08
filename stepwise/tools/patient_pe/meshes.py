"""Closed triangle meshes of organs and bones for the angiogram's thickness pass.

Each mask is resampled to an isotropic grid, smoothed, and contoured with
marching cubes. The winding is set so the signed volume is positive
(counter-clockwise seen from outside), which is what gl.js needs: it reads a
path length from front faces (entry) and back faces (exit).

Organs can be split into arterial territories: every voxel goes to the nearest
centreline point of a candidate set of vessels, the assignment is softened,
and each territory is contoured on its own. Adjacent territories then share a
boundary surface, so when all of them are opacified the stain sums to the
whole organ without seams.
"""
import numpy as np
from scipy import ndimage as ndi
from skimage.measure import marching_cubes

SPC = np.array([2.0, 2.0, 2.0])     # the 2 mm working grid of the chest CT   # x, y, z of the CT


def to_xyz(mask_zyx):
    """(z, y, x) uint8 -> (x, y, z) float32"""
    return np.ascontiguousarray(np.transpose(mask_zyx, (2, 1, 0))).astype(np.float32)


def resample(field_xyz, origin, grid, pad=3):
    """field on the CT lattice -> isotropic grid around its bbox.
    returns (array, origin_of_array_in_LPS)"""
    nz = np.argwhere(field_xyz > 0.01)
    lo = np.maximum(nz.min(0) - [8, 8, 3], 0)
    hi = np.minimum(nz.max(0) + [9, 9, 4], field_xyz.shape)
    sub = field_xyz[lo[0]:hi[0], lo[1]:hi[1], lo[2]:hi[2]]
    zoom = SPC / grid
    out = ndi.zoom(sub, zoom, order=1, prefilter=False)
    out = np.pad(out, pad)
    o = np.asarray(origin) + lo * SPC - pad * grid
    return out, o


def contour(arr, o, grid, level=0.5, sigma=0.9):
    a = ndi.gaussian_filter(arr, sigma) if sigma else arr
    if a.max() <= level:
        return None
    v, f, _, _ = marching_cubes(a, level=level, spacing=(grid, grid, grid))
    v = v + o
    # signed volume -> winding
    p0, p1, p2 = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    vol = np.einsum('ij,ij->i', p0, np.cross(p1, p2)).sum() / 6
    if vol < 0:
        f = f[:, ::-1]
        vol = -vol
    return v, f, vol


def drop_small(v, f, min_tris=60):
    """remove tiny disconnected islands (marching-cubes crumbs)"""
    n = len(v)
    parent = np.arange(n)

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for a, b, c in f:
        ra, rb, rc = find(a), find(b), find(c)
        parent[rb] = ra
        parent[find(rc)] = ra
    roots = np.array([find(i) for i in range(n)])
    tri_root = roots[f[:, 0]]
    keep_r, cnt = np.unique(tri_root, return_counts=True)
    good = set(keep_r[cnt >= min_tris].tolist())
    keep = np.array([r in good for r in tri_root])
    f = f[keep]
    used = np.unique(f)
    remap = -np.ones(n, int)
    remap[used] = np.arange(len(used))
    return v[used], remap[f]


def mesh_of(mask_zyx, origin, grid, sigma=0.9, min_tris=60):
    arr, o = resample(to_xyz(mask_zyx), origin, grid)
    r = contour(arr, o, grid, sigma=sigma)
    if r is None:
        return None
    v, f, vol = r
    v, f = drop_small(v, f, min_tris)
    return v, f


def territory_meshes(mask_zyx, origin, grid, seeds, soften=4.0, sigma=0.9, min_tris=40, reach=None):
    """seeds: {name: Nx3 array of LPS centreline points}. Returns
    {name: (v, f, voxel_fraction)} for each territory that owns voxels."""
    arr, o = resample(to_xyz(mask_zyx), origin, grid)
    organ = ndi.gaussian_filter(arr, sigma)
    names = list(seeds)
    # nearest seed by a distance transform per name (cheap enough on the coarse grid)
    inside = organ > 0.2
    idx = np.argwhere(inside)
    P = o + idx * grid
    best = np.full(len(idx), np.inf); lab = np.full(len(idx), -1)
    from scipy.spatial import cKDTree
    # a seed with a reach claims only voxels within it: a vessel that supplies
    # one end of a long organ must not take the rest of it just because the
    # vessels that really supply the rest were not resolved that far
    reach = reach or {}
    D = np.array([cKDTree(np.asarray(seeds[nm])).query(P)[0] for nm in names])
    Dr = D.copy()
    for n_i, nm in enumerate(names):
        if nm in reach:
            Dr[n_i][Dr[n_i] > reach[nm]] = np.inf
    lab = np.argmin(Dr, 0)
    nowhere = ~np.isfinite(Dr.min(0))
    lab[nowhere] = np.argmin(D[:, nowhere], 0)
    # a territory of a few scattered voxels is a vessel that does not really
    # reach this organ: give its voxels to the next nearest
    for _ in range(len(names)):
        share = np.bincount(lab, minlength=len(names)) / max(len(lab), 1)
        small = [n_i for n_i in range(len(names)) if 0 < share[n_i] < 0.025]
        if not small:
            break
        D[small] = np.inf; Dr[small] = np.inf
        lab = np.argmin(Dr, 0)
        nowhere = ~np.isfinite(Dr.min(0))
        lab[nowhere] = np.argmin(D[:, nowhere], 0)
    hard = np.full(arr.shape, -1, np.int16)
    hard[tuple(idx.T)] = lab
    out = {}
    W = []
    for n_i in range(len(names)):
        W.append(ndi.gaussian_filter((hard == n_i).astype(np.float32), soften / grid))
    W = np.array(W)
    S = W.sum(0); S[S == 0] = 1
    W /= S
    tot = (hard >= 0).sum()
    for n_i, nm in enumerate(names):
        frac = float((hard == n_i).sum()) / max(tot, 1)
        if frac < 0.004:
            continue
        field = organ * W[n_i]
        r = contour(field, o, grid, sigma=0)
        if r is None:
            continue
        v, f, vol = r
        v, f = drop_small(v, f, min_tris)
        if len(f) == 0:
            continue
        out[nm] = (v, f, frac)
    return out


def encode(v, f, OFF):
    """Compact text encoding, decoded by gl.js decodeMesh():
    vertices are renumbered in order of first use by the faces and stored as
    per-axis deltas in half-millimetres (model frame); each face index is
    stored as (high-water mark - index), so 0 means 'the next new vertex'."""
    flat = f.reshape(-1).astype(int).tolist()
    order, seen = [], {}
    for x in flat:
        if x not in seen:
            seen[x] = len(order); order.append(x)
    q = np.round((v[order] + OFF) * 2).astype(int)
    dv = np.diff(np.vstack([[0, 0, 0], q]), axis=0).reshape(-1).tolist()
    hwm, codes = 0, []
    for x in (seen[x] for x in flat):
        if x == hwm:
            codes.append(0); hwm += 1
        else:
            codes.append(hwm - x)
    return dict(v=dv, f=codes, nv=len(order), nf=int(len(f)))
