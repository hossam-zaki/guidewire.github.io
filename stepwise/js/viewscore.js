/* ------------------------------------------------------------------
   viewscore.js — how good is this projection for the origin that matters?

   An origin is readable on a run when three things hold: the first few
   centimetres of the branch are laid out across the detector instead of
   pointing at it, the angle it makes with its parent is opened up rather
   than collapsed, and nothing else that is opacified projects across it.
   All three are geometry, so all three are computed from the model at any
   angle, which is what lets the app search the gantry range for the best
   one instead of quoting a textbook number.
   ------------------------------------------------------------------ */

(function () {
  'use strict';

  var M = window.UAEModel;

  var STEP = 2;          /* mm between samples along a centreline */
  var PARENT_MM = 15;    /* how much of the parent counts as the origin */
  var BRANCH_MM = 25;    /* how much of the branch counts as the origin */
  var MIN_W = 0.5;       /* finer than this barely registers on a run */
  var REACH = { lao: 60, cra: 35 };   /* searched gantry range */

  /* ---------- sampling ---------- */

  var cache = {};
  function samples(v) {
    var c = cache[v.id];
    if (c && c.dense === v.dense) return c;
    var d = v.dense, pts = [d[0]], s = [0], acc = 0, next = STEP;
    for (var i = 1; i < d.length; i++) {
      var a = d[i - 1], b = d[i];
      var L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      while (L > 0 && next <= acc + L) {
        var t = (next - acc) / L;
        pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
        s.push(next);
        next += STEP;
      }
      acc += L;
    }
    if (acc - s[s.length - 1] > 0.5) { pts.push(d[d.length - 1]); s.push(acc); }
    var w = s.map(function (x) {
      return v.w[0] + (v.w[1] - v.w[0]) * (acc ? x / acc : 0);
    });
    c = cache[v.id] = { dense: v.dense, pts: pts, s: s, w: w, len: acc };
    return c;
  }

  /* ---------- projection ----------
     Orthographic, matching render.js makeCamera. Only the detector-plane
     axes are needed: distances do not care which side the tube is on. */

  function axes(lao, cra) {
    var a = -lao * Math.PI / 180, b = -cra * Math.PI / 180;   /* as gl.js _aim */
    var ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    var c = [sa * cb, ca * cb, sb];
    var r = [ca, -sa, 0];
    var u = [r[1] * c[2] - r[2] * c[1], r[2] * c[0] - r[0] * c[2], r[0] * c[1] - r[1] * c[0]];
    return { r: r, u: u };
  }

  /* ---------- the origin ---------- */

  function originPath(v, opac) {
    var path = [];
    var par = M.BY_ID[v.parent];
    if (par && opac[par.id] && par.dense) {
      var sp = samples(par), start = v.dense[0], k = 0, bd = 1e9;
      for (var i = 0; i < sp.pts.length; i++) {
        var p = sp.pts[i];
        var d = Math.hypot(p[0] - start[0], p[1] - start[1], p[2] - start[2]);
        if (d < bd) { bd = d; k = i; }
      }
      for (var j = 0; j <= k; j++) {
        if (sp.s[j] >= sp.s[k] - PARENT_MM) {
          path.push({ p: sp.pts[j], w: sp.w[j], part: 0 });
        }
      }
    }
    var sb = samples(v);
    for (var m = 0; m < sb.pts.length && sb.s[m] <= BRANCH_MM; m++) {
      path.push({ p: sb.pts[m], w: sb.w[m], part: 1 });
    }
    return path;
  }

  /* Everything a run makes visible, minus what is too fine to matter. */
  function others(opac) {
    var list = [];
    Object.keys(opac).forEach(function (id) {
      var v = M.BY_ID[id];
      if (!v || !Array.isArray(v.dense) || !v.w) return;
      if (Math.max(v.w[0], v.w[1]) < MIN_W) return;
      if (v.inflow) return;   /* negative contrast, not an overlap */
      list.push(v);
    });
    return list;
  }

  function vecAngle(a, b) {
    var la = Math.hypot.apply(null, a), lb = Math.hypot.apply(null, b);
    if (!la || !lb) return 0;
    var c = 0;
    for (var i = 0; i < a.length; i++) c += a[i] * b[i];
    return Math.acos(Math.max(-1, Math.min(1, c / (la * lb)))) * 180 / Math.PI;
  }

  /* ---------- scoring one angle ---------- */

  function prepare(v, roots) {
    var opac = M.opacified(roots);
    var filled = !!opac[v.id];
    opac[v.id] = true;
    var path = originPath(v, opac);
    var par = path.filter(function (q) { return q.part === 0; });
    var br = path.filter(function (q) { return q.part === 1; });
    var tParent = null, tBranch = null, trueAngle = null;
    if (par.length > 3 && br.length > 3) {
      var p1 = par[par.length - 1].p, p0 = par[Math.max(0, par.length - 4)].p;
      var b0 = br[0].p, b1 = br[Math.min(br.length - 1, 4)].p;
      tParent = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      tBranch = [b1[0] - b0[0], b1[1] - b0[1], b1[2] - b0[2]];
      trueAngle = vecAngle(tParent, tBranch);
    }
    var list = others(opac).map(function (o) { return { v: o, s: samples(o) }; });
    var wmax = 0;
    path.forEach(function (q) { wmax = Math.max(wmax, q.w); });
    return { target: v, filled: filled, path: path, par: par, br: br, others: list, wmax: wmax,
             tParent: tParent, tBranch: tBranch, trueAngle: trueAngle };
  }

  function laidOut(seg, ax) {
    var tl = 0, pl = 0;
    for (var i = 1; i < seg.length; i++) {
      var a = seg[i - 1].p, b = seg[i].p;
      var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      tl += Math.hypot(dx, dy, dz);
      pl += Math.hypot(dx * ax.r[0] + dy * ax.r[1] + dz * ax.r[2],
                       dx * ax.u[0] + dy * ax.u[1] + dz * ax.u[2]);
    }
    return tl ? pl / tl : 1;
  }

  function evaluate(P, lao, cra) {
    var ax = axes(lao, cra), r = ax.r, u = ax.u;
    var path = P.path, n = path.length;
    if (n < 2) return null;

    var X = new Float64Array(n), Y = new Float64Array(n);
    var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (var i = 0; i < n; i++) {
      var p = path[i].p;
      X[i] = p[0] * r[0] + p[1] * r[1] + p[2] * r[2];
      Y[i] = p[0] * u[0] + p[1] * u[1] + p[2] * u[2];
      if (X[i] < x0) x0 = X[i]; if (X[i] > x1) x1 = X[i];
      if (Y[i] < y0) y0 = Y[i]; if (Y[i] > y1) y1 = Y[i];
    }
    var pad = P.wmax / 2 + 3;
    x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;

    var covered = new Float64Array(n), tally = {};
    for (var k = 0; k < P.others.length; k++) {
      var o = P.others[k], S = o.s;
      for (var j = 0; j < S.pts.length; j++) {
        var q = S.pts[j];
        var qx = q[0] * r[0] + q[1] * r[1] + q[2] * r[2];
        if (qx < x0 || qx > x1) continue;
        var qy = q[0] * u[0] + q[1] * u[1] + q[2] * u[2];
        if (qy < y0 || qy > y1) continue;

        /* nearest point of the origin in the image */
        var bd = 1e9, bi = 0, bt = 0;
        for (var m = 1; m < n; m++) {
          var ex = X[m] - X[m - 1], ey = Y[m] - Y[m - 1];
          var ll = ex * ex + ey * ey;
          var t = ll ? ((qx - X[m - 1]) * ex + (qy - Y[m - 1]) * ey) / ll : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          var dx = X[m - 1] + ex * t - qx, dy = Y[m - 1] + ey * t - qy;
          var dd = dx * dx + dy * dy;
          if (dd < bd) { bd = dd; bi = m; bt = t; }
        }
        var a = path[bi - 1], b = path[bi];
        var wp = a.w + (b.w - a.w) * bt, wo = S.w[j];
        if (Math.sqrt(bd) > (wp + wo) / 2 + 0.8) continue;

        /* overlying in the image is not the same as overlapping: a
           vessel joined to the origin at that point is the origin */
        var P3 = [a.p[0] + (b.p[0] - a.p[0]) * bt,
                  a.p[1] + (b.p[1] - a.p[1]) * bt,
                  a.p[2] + (b.p[2] - a.p[2]) * bt];
        var sep = Math.hypot(q[0] - P3[0], q[1] - P3[1], q[2] - P3[2]);
        if (sep < (wp + wo) / 2 + 6) continue;

        var wt = Math.max(0.25, Math.min(1, wo / 1.6));
        var idx = bt < 0.5 ? bi - 1 : bi;
        if (wt > covered[idx]) covered[idx] = wt;
        tally[o.v.id] = (tally[o.v.id] || 0) + wt;
      }
    }

    var sev = 0;
    for (var c = 0; c < n; c++) sev += covered[c];
    sev /= n;

    var fsB = laidOut(P.br, ax);
    var fs = P.par.length > 1 ? 0.7 * fsB + 0.3 * laidOut(P.par, ax) : fsB;

    var open = 1, projAngle = null;
    if (P.tParent) {
      var a2 = [P.tParent[0] * r[0] + P.tParent[1] * r[1] + P.tParent[2] * r[2],
                P.tParent[0] * u[0] + P.tParent[1] * u[1] + P.tParent[2] * u[2]];
      var b2 = [P.tBranch[0] * r[0] + P.tBranch[1] * r[1] + P.tBranch[2] * r[2],
                P.tBranch[0] * u[0] + P.tBranch[1] * u[1] + P.tBranch[2] * u[2]];
      projAngle = vecAngle(a2, b2);
      open = Math.max(0.3, Math.min(1, projAngle / Math.max(10, Math.min(P.trueAngle, 40))));
    }

    var fsN = Math.max(0, Math.min(1, (fs - 0.3) / 0.65));
    var score = 100 * fsN * Math.sqrt(open) * (1 - Math.min(0.9, 1.4 * sev));

    var overlaps = Object.keys(tally).map(function (id) {
      return { id: id, weight: tally[id] };
    }).filter(function (x) { return x.weight >= 0.5; })
      .sort(function (p, q) { return q.weight - p.weight; });

    return {
      score: Math.round(score), filled: P.filled, fs: fs, fsBranch: fsB, open: open,
      angle: projAngle, trueAngle: P.trueAngle, severity: sev, overlaps: overlaps
    };
  }

  /* ---------- best view ----------
     Coarse grid over the reachable range, then a fine pass around the
     winner. A tie goes to the smaller angle, because a steep oblique costs
     dose and is harder to reproduce. */

  function search(P) {
    function obj(l, c) {
      var e = evaluate(P, l, c);
      return e ? e.score - 0.03 * (Math.abs(l) + Math.abs(c)) : -1;
    }
    var bl = 0, bc = 0, bv = -1e9, l, c, v;
    for (l = -REACH.lao; l <= REACH.lao; l += 5) {
      for (c = -REACH.cra; c <= REACH.cra; c += 5) {
        v = obj(l, c);
        if (v > bv) { bv = v; bl = l; bc = c; }
      }
    }
    var cl = bl, cc = bc;
    for (l = cl - 4; l <= cl + 4; l++) {
      for (c = cc - 4; c <= cc + 4; c++) {
        if (Math.abs(l) > REACH.lao || Math.abs(c) > REACH.cra) continue;
        v = obj(l, c);
        if (v > bv) { bv = v; bl = l; bc = c; }
      }
    }
    var e = evaluate(P, bl, bc);
    return { lao: bl, cra: bc, result: e };
  }

  /* ---------- what the operator is trying to lay out ---------- */

  function sideOf(run) { return /(^|_)r_/.test(run) ? 'r_' : 'l_'; }

  function defaultTarget(st) {
    var proc = st.proc;
    if (proc === 'ivc') {
      /* the lowest renal vein actually present: its inflow is the landmark */
      var best = null;
      M.VESSELS.forEach(function (v) {
        if (v.proc !== 'ivc' || !v.inflow || !/renal vein/i.test(v.name || '')) return;
        if (!M.drawable(v)) return;
        if (!best || v.dense[0][2] < best.dense[0][2]) best = v;
      });
      return best || M.BY_ID.ivc_infra;
    }
    if (proc === 'pe') {
      return M.BY_ID.r_interlobar;
    }
    if (proc === 'sae') {
      /* the far edge of the proximal embolization zone */
      return M.BY_ID.panc_magna;
    }
    if (proc === 'y90') {
      /* the lobar artery to the tumour, wherever it comes from */
      if (M.PATIENT_Y90) {
        /* the lobar artery to the first tumour, wherever this variant brings it from */
        var tu = (M.TUMOURS || [])[0], left = tu && tu.lobe === 'left', n = M.activeVariant();
        return M.BY_ID[left ? (n === 3 ? 'y_lha_repl' : 'y_lha') : (n === 2 ? 'y_rha_repl' : 'y_rha')];
      }
      return M.BY_ID[M.activeVariant() === 2 ? 'rha_repl' : 'rha'];
    }
    if (proc === 'gi') {
      var src = (M.BLEED_SOURCES || []).find(function (x) { return x.n === M.activeVariant(); });
      return M.BY_ID[(src && src.feeder) || 'sma'];
    }
    var key = proc === 'pae' ? 'pa_trunk' : 'ua_desc';
    return M.BY_ID[sideOf(st.run) + key];
  }

  /* The narrowest run of this procedure that opacifies both the target and
     its parent: the run an operator would actually use to look for it. */
  function runFor(v, proc) {
    var best = null;
    Object.keys(M.RUNS).forEach(function (k) {
      var run = M.RUNS[k];
      if (run.proc !== proc) return;
      var o = M.opacified(run.roots);
      if (!o[v.id] || (v.parent && !o[v.parent])) return;
      if (!best || run.fov < M.RUNS[best].fov) best = k;
    });
    return best;
  }

  var memo = { key: null, P: null, best: null };
  function prepared(v, runKey) {
    var key = v.id + '|' + runKey + '|' + v.parent + '|' + M.activeVariant() + '|' + M.activeOrigin();
    if (memo.key !== key) {
      memo.key = key;
      memo.P = prepare(v, M.RUNS[runKey].roots);
      memo.best = null;
    }
    return memo;
  }

  function score(v, runKey, lao, cra) {
    return evaluate(prepared(v, runKey).P, lao, cra);
  }

  function best(v, runKey) {
    var m = prepared(v, runKey);
    if (!m.best) m.best = search(m.P);
    return m.best;
  }

  window.UAEView = {
    score: score, best: best, defaultTarget: defaultTarget, runFor: runFor, axes: axes,
    REACH: REACH
  };
})();
