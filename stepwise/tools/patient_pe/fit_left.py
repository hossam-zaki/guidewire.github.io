"""Fit the mirrored right-lung arteries into this patient's left hemithorax.

The left lung arteries are not opacified on this CT (left pulmonary artery
occluded from its origin), so they are drawn from the right tree, reflected.
This patient's left hemithorax is narrow (volume loss, the heart and
mediastinum shifted left): the reflected lower lobe arteries are fitted into
the aerated left lower lobe, the upper lobe and lingular arteries into the
collapsed upper lobe in front of and above it, each group with its own scale
and tilt about the left hilum, and kept out of bone, heart and aorta."""
import numpy as np
from scipy import ndimage as ndi

G = 2.0
BONE = list(range(29, 48)) + list(range(69, 75)) + list(range(92, 118))


def rot(th, ph, ps=0.0):
    a, b, c = np.radians(th), np.radians(ph), np.radians(ps)
    Rz = np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])
    Rx = np.array([[1, 0, 0], [0, np.cos(b), -np.sin(b)], [0, np.sin(b), np.cos(b)]])
    Ry = np.array([[np.cos(c), 0, np.sin(c)], [0, 1, 0], [-np.sin(c), 0, np.cos(c)]])
    return Rz @ Rx @ Ry


class Fitter:
    def __init__(self, ts2, ORG):
        self.lab, self.cav = ts2['lab2'], ts2['cavL']
        self.ORG = ORG
        z = (np.arange(self.lab.shape[0]) * G + ORG[2])[:, None, None]
        self.lower = self.lab == 11
        self.upper = ((self.cav & ~self.lower) & (z >= -335)) | (self.lab == 10)
        self.bad = np.isin(self.lab, BONE + [51, 52, 12, 13, 14, 15, 16])
        self.inside = ndi.binary_dilation(self.cav | (self.lab == 10) | self.lower, iterations=1)
        self.stats = {}
        for nm, m in (('lower', self.lower), ('upper', self.upper)):
            P = self.ORG + np.argwhere(m)[:, ::-1] * G
            self.stats[nm] = (P.mean(0), P.std(0))

    def look(self, arr, P):
        ijk = np.round((P - self.ORG) / G).astype(int)[:, ::-1]
        ok = (ijk >= 0).all(1) & (ijk < arr.shape).all(1)
        out = np.zeros(len(P), bool)
        out[ok] = arr[ijk[ok, 0], ijk[ok, 1], ijk[ok, 2]]
        return out

    def score(self, Q, group):
        tgt = self.lower if group == 'lower' else self.upper
        in_t = self.look(tgt, Q).mean()
        bad = self.look(self.bad, Q).mean()
        out = 1 - self.look(self.inside, Q).mean()
        mu, sd = self.stats[group]
        spread = np.abs(np.log(np.maximum(Q.std(0), 1) / sd)).mean()
        return in_t - 2.5 * bad - 1.5 * out - 0.5 * spread

    def fit(self, M, LH, group, seed=7):
        """M: reflected points anchored at LH. Random search over scale and tilt,
        then a local refinement of the best few. Returns (score, params, matrix)."""
        lo = np.array([0.25, 0.4, 0.5, -60, -45, -45]); hi = np.array([1.05, 1.5, 1.5, 60, 45, 45])
        rng = np.random.default_rng(seed)
        def f(p):
            A = rot(p[3], p[4], p[5]) @ np.diag(p[:3])
            return self.score(LH + (M - LH) @ A.T, group)
        P = lo + rng.random((4000, 6)) * (hi - lo)
        S = np.array([f(p) for p in P])
        best = (-1e9, None)
        for i in np.argsort(-S)[:8]:
            p, sc = P[i].copy(), S[i]
            step = (hi - lo) / 10
            for _ in range(40):
                moved = False
                for j in range(6):
                    for sgn in (1, -1):
                        q = p.copy(); q[j] = np.clip(q[j] + sgn * step[j], lo[j], hi[j])
                        sq = f(q)
                        if sq > sc:
                            p, sc, moved = q, sq, True
                if not moved:
                    step = step / 2
                    if step[0] < 0.01:
                        break
            if sc > best[0]:
                best = (sc, p)
        p = best[1]
        return best[0], tuple(np.round(p, 2).tolist()), rot(p[3], p[4], p[5]) @ np.diag(p[:3])
