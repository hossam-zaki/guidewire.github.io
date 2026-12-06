/* ------------------------------------------------------------------
   render.js — C-arm geometry and a physically-grounded DSA image

   The image is built the way the real one forms, rather than by stroking
   lines:

   1.  A background of soft tissue and imperfectly subtracted bone.
   2.  A transmission buffer. Every opacified structure is drawn into it
       with the `multiply` operator, which composites exponentially and so
       reproduces Beer-Lambert attenuation for free: where two vessels
       cross, the transmissions multiply and the overlap goes darker.
   3.  Each vessel is laid down as a stack of concentric bands whose
       half-widths follow R*sqrt(1-(k/N)^2).  The accumulated optical depth
       across the vessel then tracks the chord through a cylinder, which is
       what gives a real contrast column its dark core and soft edges.
   4.  A focal-spot blur, then quantum noise, which is loudest where the
       signal is lowest.
   ------------------------------------------------------------------ */

(function (global) {
  'use strict';

  var M = global.UAEModel;

  /* linear attenuation of the contrast column, per mm, chosen so a 20 mm
     3 mm uterine artery transmits ~0.46 and a 19 mm aorta is effectively black */
  var DETECTOR_SIDE = 1;   /* keep in step with gl.js */

  /* Point-spread width in display pixels; keep in step with gl.js PSF_PX.
     A vessel narrower than this cannot deliver its full contrast, so a
     sub-pixel branch has to fade toward haze instead of being drawn as a
     crisp wire. */
  var PSF_PX = 2.3;

  function resolved(widthMm, pxPerMm) {
    var wpx = widthMm * pxPerMm;
    return wpx / Math.sqrt(wpx * wpx + PSF_PX * PSF_PX);
  }
  var DISPLAY_MIRROR = 0;   /* keep in step with gl.js */
  var MU_CONTRAST = 0.26;
  var MU_CATHETER = 0.55;
  var BANDS = 9;
  var SCATTER = 0.075;   /* scattered fraction reaching the detector */

  /* ---------- camera ---------- */

  function makeCamera(lao, cra, fov, center, w, h) {
    /* both angles negated, as in gl.js _aim: LAO views from the patient's
       left, CRA from toward her head */
    var a = -lao * Math.PI / 180, b = -cra * Math.PI / 180;
    var ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);

    /* c: isocentre -> detector.  DETECTOR_SIDE -1 puts the tube above the
       patient instead of under the table; see gl.js. */
    var c = [sa * cb * DETECTOR_SIDE, ca * cb * DETECTOR_SIDE, sb * DETECTOR_SIDE];
    var r = [ca * DETECTOR_SIDE, -sa * DETECTOR_SIDE, 0];
    var u = [r[1] * c[2] - r[2] * c[1], r[2] * c[0] - r[0] * c[2], r[0] * c[1] - r[1] * c[0]];
    var scale = Math.min(w, h) / fov;

    return {
      lao: lao, cra: cra, scale: scale, c: c, r: r, u: u,
      project: function (p) {
        var dx = p[0] - center[0], dy = p[1] - center[1], dz = p[2] - center[2];
        return [
          w / 2 + (DISPLAY_MIRROR ? -1 : 1) * (dx * r[0] + dy * r[1] + dz * r[2]) * scale,
          h / 2 - (dx * u[0] + dy * u[1] + dz * u[2]) * scale,
          -(dx * c[0] + dy * c[1] + dz * c[2])
        ];
      }
    };
  }

  function foreshorten(pts, cam) {
    var tl = 0, pl = 0;
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      tl += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      var pa = cam.project(a), pb = cam.project(b);
      pl += Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) / cam.scale;
    }
    return tl ? pl / tl : 0;
  }

  /* ---------- geometry ---------- */

  function hull(points) {
    var p = points.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    if (p.length < 3) return p;
    function cr(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
    var lo = [], i;
    for (i = 0; i < p.length; i++) {
      while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p[i]) <= 0) lo.pop();
      lo.push(p[i]);
    }
    var up = [];
    for (i = p.length - 1; i >= 0; i--) {
      while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p[i]) <= 0) up.pop();
      up.push(p[i]);
    }
    lo.pop(); up.pop();
    return lo.concat(up);
  }

  function boxCorners(c, s) {
    var out = [];
    for (var i = 0; i < 8; i++) {
      out.push([c[0] + (i & 1 ? s[0] : -s[0]) / 2,
                c[1] + (i & 2 ? s[1] : -s[1]) / 2,
                c[2] + (i & 4 ? s[2] : -s[2]) / 2]);
    }
    return out;
  }

  function polyPath(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }

  /* Outline of a tapering tube around a projected centreline, with
     hemispherical ends. Square ends are what make a stack of bands read as
     a stack of rectangles, so both caps are swept as half circles. */
  function cap(c, dir, r, steps) {
    var out = [], base = Math.atan2(dir[1], dir[0]);
    for (var k = 1; k < steps; k++) {
      var th = base - Math.PI * k / steps;
      out.push([c[0] + Math.cos(th) * r, c[1] + Math.sin(th) * r]);
    }
    return out;
  }

  function tubeOutline(pp, hw) {
    var a = [], b = [], nrm = [];
    for (var i = 0; i < pp.length; i++) {
      var p0 = pp[Math.max(0, i - 1)], p1 = pp[Math.min(pp.length - 1, i + 1)];
      var dx = p1[0] - p0[0], dy = p1[1] - p0[1];
      var L = Math.hypot(dx, dy) || 1;
      var nx = -dy / L, ny = dx / L;
      nrm.push([nx, ny]);
      a.push([pp[i][0] + nx * hw[i], pp[i][1] + ny * hw[i]]);
      b.push([pp[i][0] - nx * hw[i], pp[i][1] - ny * hw[i]]);
    }
    var n = pp.length - 1;
    var seg = 9;
    return a
      .concat(cap(pp[n], nrm[n], hw[n], seg))
      .concat(b.slice().reverse())
      .concat(cap(pp[0], [-nrm[0][0], -nrm[0][1]], hw[0], seg));
  }

  /* Lay a contrast column into the transmission buffer. */
  function layColumn(ctx, pp, dMM, scale, tint, bands, pathMul) {
    var n = bands || BANDS;
    var dMean = 0, i;
    for (i = 0; i < dMM.length; i++) dMean += dMM[i];
    dMean /= dMM.length || 1;
    if (dMean <= 0.02) return;

    var T = Math.exp(-MU_CONTRAST * dMean * (pathMul || 1));
    T = (T + SCATTER) / (1 + SCATTER);
    var g = Math.pow(T, 1 / n);
    var col;
    if (tint) {
      /* Redistribute the optical depth across channels instead of scaling
         transmission, which would push it above 1 and erase the vessel.
         Total density stays put; the colour comes from the imbalance. */
      var tau = -Math.log(Math.max(1e-4, g));
      var mean = (tint[0] + tint[1] + tint[2]) / 3 || 1;
      col = 'rgb(' + tint.map(function (t) {
        var k = Math.max(0.2, 2 - 1.15 * (t / mean));
        return Math.max(0, Math.min(255, Math.round(255 * Math.exp(-tau * k))));
      }).join(',') + ')';
    } else {
      var gi = Math.round(g * 255);
      col = 'rgb(' + gi + ',' + gi + ',' + gi + ')';
    }

    ctx.fillStyle = col;
    for (var k = 0; k < n; k++) {
      /* a pure chord profile (exponent 2) is physically right but reads
         harder than a real angiogram, where blur and windowing flatten the
         core; exponent 3 keeps the soft edge and evens out the middle */
      var f = Math.sqrt(1 - Math.pow(k / n, 3));
      var hw = dMM.map(function (d) { return Math.max(0.35, d * 0.5 * scale * f); });
      polyPath(ctx, tubeOutline(pp, hw));
      ctx.fill();
    }
  }

  /* ---------- background texture ---------- */

  var noiseTile = null;
  function getNoise() {
    if (noiseTile) return noiseTile;
    var n = document.createElement('canvas');
    n.width = n.height = 160;
    var nx = n.getContext('2d');
    var img = nx.createImageData(160, 160);
    for (var i = 0; i < img.data.length; i += 4) {
      var v = 128 + (Math.random() - 0.5) * 46;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    nx.putImageData(img, 0, 0);
    noiseTile = n;
    return n;
  }

  /* Bowel gas and fat planes, so the field is not a bare gradient. */
  var tissueSeed = [];
  (function () {
    var s = 1337;
    function rnd() { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }
    for (var i = 0; i < 16; i++) {
      tissueSeed.push({ x: rnd(), y: rnd(), r: 0.07 + rnd() * 0.17, a: 0.02 + rnd() * 0.05, d: rnd() > 0.5 });
    }
  })();

  var buf = null;
  function scratch(w, h) {
    if (!buf) buf = document.createElement('canvas');
    if (buf.width !== w || buf.height !== h) { buf.width = w; buf.height = h; }
    return buf;
  }

  /* ---------- labels ---------- */

  function Labeller(ctx, w, h) { this.ctx = ctx; this.w = w; this.h = h; this.placed = []; }
  Labeller.prototype.fits = function (r) {
    if (r.x < 4 || r.y < 4 || r.x + r.w > this.w - 4 || r.y + r.h > this.h - 4) return false;
    for (var i = 0; i < this.placed.length; i++) {
      var p = this.placed[i];
      if (r.x < p.x + p.w + 4 && r.x + r.w + 4 > p.x && r.y < p.y + p.h + 3 && r.y + r.h + 3 > p.y) return false;
    }
    return true;
  };
  Labeller.prototype.add = function (anchor, text, dir, color, px) {
    var ctx = this.ctx;
    ctx.save();
    ctx.font = '600 ' + px + 'px "IBM Plex Mono", ui-monospace, monospace';
    var tw = ctx.measureText(text).width, th = px * 1.15;
    var tries = [dir, [dir[0], -dir[1]], [-dir[0], dir[1]], [-dir[0], -dir[1]],
                 [dir[0] || 1, 0], [0, dir[1] || -1]];
    for (var i = 0; i < tries.length; i++) {
      var d = tries[i], lead = 15 + (i > 1 ? 10 : 0);
      var lx = anchor[0] + d[0] * lead, ly = anchor[1] + d[1] * lead;
      var x = d[0] < 0 ? lx - tw : lx, y = ly - th / 2;
      var rect = { x: x - 3, y: y - 1, w: tw + 6, h: th + 2 };
      if (this.fits(rect)) {
        ctx.globalAlpha = 0.5; ctx.strokeStyle = color; ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.moveTo(anchor[0], anchor[1]); ctx.lineTo(lx - d[0] * 2, ly); ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(8,12,14,0.72)';
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.fillStyle = color; ctx.textBaseline = 'top';
        ctx.fillText(text, x, y);
        this.placed.push(rect);
        ctx.restore();
        return true;
      }
    }
    ctx.restore();
    return false;
  };

  /* An AP projection cannot show which vessel is anterior, which is exactly
     the thing that matters when you are reasoning about the detector. This
     ramps each vessel by its distance along the beam to the II, so the
     depth order is readable straight off the frame. */
  function beamAxis(lao, cra) {
    var a = lao * Math.PI / 180, b = cra * Math.PI / 180;
    var ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    return [sa * cb * DETECTOR_SIDE, ca * cb * DETECTOR_SIDE, sb * DETECTOR_SIDE];
  }

  function depthColour(t) {
    /* t = 0 furthest from the II, 1 nearest it */
    var stops = [
      [0.00, [48, 84, 150]],    /* deep: far from the detector */
      [0.45, [86, 158, 168]],
      [0.72, [214, 178, 96]],
      [1.00, [245, 232, 206]]   /* bright: right up against the II */
    ];
    for (var i = 1; i < stops.length; i++) {
      if (t <= stops[i][0] || i === stops.length - 1) {
        var a = stops[i - 1], b = stops[i];
        var k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
        k = Math.max(0, Math.min(1, k));
        return 'rgb(' + [0, 1, 2].map(function (j) {
          return Math.round(a[1][j] + (b[1][j] - a[1][j]) * k);
        }).join(',') + ')';
      }
    }
    return 'rgb(245,232,206)';
  }

  /* ---------- draw ---------- */

  function draw(canvas, state) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(320, Math.round(rect.width));
    var h = Math.max(320, Math.round(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr; canvas.height = h * dpr;
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var run = M.RUNS[state.run];
    var cam = makeCamera(state.lao, state.cra, run.fov, run.center, w, h);
    var hits = [];

    /* ---------- 1. background ---------- */
    var g = ctx.createRadialGradient(w / 2, h * 0.45, 20, w / 2, h / 2, Math.max(w, h) * 0.8);
    g.addColorStop(0, '#b7b7b7');
    g.addColorStop(0.6, '#b4b4b4');
    g.addColorStop(1, '#aeaeae');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    tissueSeed.forEach(function (t) {
      var rg = ctx.createRadialGradient(t.x * w, t.y * h, 2, t.x * w, t.y * h, t.r * Math.max(w, h));
      var c0 = t.d ? 'rgba(75,75,75,' + t.a * 0.5 + ')' : 'rgba(195,195,195,' + t.a * 0.5 + ')';
      rg.addColorStop(0, c0);
      rg.addColorStop(1, 'rgba(140,146,144,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
    });
    ctx.restore();

    if (state.bone) {
      ctx.save();
      /* residual bone on a subtracted run is an unsharp ghost; drawing the
         hulls crisply is what made the field look like stacked cards */
      try { ctx.filter = 'blur(' + (w > 700 ? 11 : 7) + 'px)'; } catch (e) { /* ignore */ }
      M.BONES.forEach(function (b) {
        var pts;
        if (b.kind === 'box') pts = hull(boxCorners(b.c, b.s).map(cam.project));
        else if (b.kind === 'poly') pts = hull(b.pts.map(cam.project));
        else {
          var pc = cam.project(b.c);
          ctx.globalAlpha = b.faint ? 0.015 : 0.025;
          ctx.fillStyle = '#c6cbc9';
          ctx.beginPath(); ctx.arc(pc[0], pc[1], b.r * cam.scale, 0, Math.PI * 2); ctx.fill();
          return;
        }
        if (!pts || pts.length < 3) return;
        ctx.globalAlpha = b.faint ? 0.015 : 0.025;
        ctx.fillStyle = '#c6cbc9';
        polyPath(ctx, pts); ctx.fill();
      });
      ctx.filter = 'none';
      ctx.restore();
    }

    if (state.uterus) {
      ctx.save();
      try { ctx.filter = 'blur(' + (w > 700 ? 5 : 3) + 'px)'; } catch (e) { /* ignore */ }
      var organ = M.organ();
      if (!organ.outline.length) organ = null;
      if (organ) [-organ.depth / 2, 0, organ.depth / 2].forEach(function (o, i) {
        var pts = hull(organ.outline.map(function (p) {
          return cam.project([p[0], p[1] + o, p[2]]);
        }));
        ctx.globalAlpha = i === 1 ? 0.03 : 0.01;
        ctx.fillStyle = '#6f7674';
        polyPath(ctx, pts); ctx.fill();
      });
      ctx.filter = 'none';
      ctx.restore();
    }

    /* ---------- 2. transmission buffer ---------- */
    var bc = scratch(w, h);
    var bx = bc.getContext('2d');
    bx.setTransform(1, 0, 0, 1, 0, 0);
    bx.globalCompositeOperation = 'source-over';
    bx.globalAlpha = 1;
    bx.fillStyle = '#fff';
    bx.fillRect(0, 0, w, h);
    bx.globalCompositeOperation = 'multiply';

    var open = M.opacified(run.roots);
    var items = [];
    M.VESSELS.forEach(function (v) {
      if (!open[v.id]) return;
      if (v.fibroid && !state.blush) return;
      if (v.inflow) return;   /* unopacified: the multiply buffer cannot lighten */
      if (!state.collaterals && (v.grp === 'round' || v.grp === 'ovarian')) return;
      var pp = v.dense.map(cam.project);
      var depth = pp.reduce(function (s, p) { return s + p[2]; }, 0) / pp.length;
      var proj = 0;
      for (var q = 1; q < pp.length; q++) {
        proj += Math.hypot(pp[q][0] - pp[q - 1][0], pp[q][1] - pp[q - 1][1]);
      }
      var fs = v.len3 ? (proj / cam.scale) / v.len3 : 1;
      items.push({ v: v, pp: pp, depth: depth, fs: fs });
    });
    items.sort(function (a, b) { return b.depth - a.depth; });

    /* fibroid blush: a crowd of small columns, which integrates to a blush */
    if (state.blush) {

      M.nodules().forEach(function (f) {
        if (!M.nodeFed(f, open)) return;
        var p = cam.project(f.c);
        var r = f.r * cam.scale;
        /* perifibroid plexus: denser at the rim, as it is on a real run */
        var rg = bx.createRadialGradient(p[0], p[1], r * 0.15, p[0], p[1], r * 1.02);
        rg.addColorStop(0, 'rgba(243,243,243,1)');
        rg.addColorStop(0.60, 'rgba(229,229,229,1)');
        rg.addColorStop(1, 'rgba(255,255,255,1)');
        bx.fillStyle = rg;
        bx.beginPath(); bx.arc(p[0], p[1], r * 1.02, 0, Math.PI * 2); bx.fill();

        /* A clean phyllotaxis spiral of 150 fat dots reads as halftone, not
           as blush. Use many more, smaller, jittered off the spiral, and let
           them give up density toward the rim so the disc has no hard edge. */
        var N = 420;
        for (var i = 0; i < N; i++) {
          var u = (i + 0.5) / N;
          var j1 = Math.sin((i + 1) * 12.9898) * 43758.5453; j1 -= Math.floor(j1);
          var j2 = Math.sin((i + 1) * 78.233) * 43758.5453;  j2 -= Math.floor(j2);
          var ang = i * 2.399 + (j1 - 0.5) * 1.1;
          var rr = r * Math.sqrt(u) * (0.9 + (j2 - 0.5) * 0.16);
          var fade = 1 - Math.pow(Math.min(1, rr / (r * 0.98)), 2.4);
          var g = Math.round(255 - 16 * fade);
          bx.fillStyle = 'rgb(' + g + ',' + g + ',' + g + ')';
          bx.beginPath();
          bx.arc(p[0] + Math.cos(ang) * rr, p[1] + Math.sin(ang) * rr,
                 Math.max(0.5, r * (0.015 + 0.012 * j1)), 0, Math.PI * 2);
          bx.fill();
        }
        hits.push({ kind: 'fibroid', data: f, x: p[0], y: p[1], r: r * 0.7 });
      });
    }

    items.forEach(function (it) {
      var v = it.v;
      /* enough bands that the radial profile never steps visibly, scaled to
         how wide the vessel actually lands on the detector */
      var hwPx = v.w[0] * 0.5 * cam.scale;
      var n = Math.max(4, Math.min(18, Math.ceil(hwPx / 1.3)));
      var rip = ((v.id.charCodeAt(0) + v.id.length * 7) % 17) / 17 * 6.283;
      var dMM = it.pp.map(function (_, i) {
        var t = i / (it.pp.length - 1);
        var d = v.w[0] + (v.w[1] - v.w[0]) * t;
        /* and a vessel nothing arises from runs out to a point */
        if (v.terminal && t > 0.74) d *= Math.max(0.05, 1 - (t - 0.74) / 0.26);
        /* real arteries are not perfect linear ramps, but the variation is
           over the vessel's length, not point to point */
        d *= 1 + 0.035 * Math.sin(t * 7.5 + rip) + 0.02 * Math.sin(t * 17 + rip * 2);
        return d;
      });

      var tint = null;
      if (state.color && M.GROUPS[v.grp]) {
        var hex = M.GROUPS[v.grp].tint;
        tint = [parseInt(hex.slice(1, 3), 16) / 255,
                parseInt(hex.slice(3, 5), 16) / 255,
                parseInt(hex.slice(5, 7), 16) / 255];
      }

      /* Beer-Lambert runs on path length, and the chord through a vessel
         tilted toward the beam is D/f, not D. A vessel seen end-on is short
         and dark; one lying across the beam is long and pale. Clamped,
         because a truly end-on vessel would otherwise go to infinity. */
      var pathMul = 1 / Math.max(0.26, it.fs);
      /* and a branch too fine for the system to resolve gives up contrast */
      pathMul *= resolved(0.35 * v.w[0] + 0.65 * v.w[1], cam.scale);
      if (state.hover === v.id) pathMul *= 0.5;    /* lucent under the cursor */

      layColumn(bx, it.pp, dMM, cam.scale, tint, n, pathMul);

      for (var i = 0; i < it.pp.length; i += 3) {
        hits.push({ kind: 'vessel', data: v, x: it.pp[i][0], y: it.pp[i][1],
                    r: Math.max(5, v.w[0] * cam.scale) });
      }
    });

    /* ---------- 3. composite with focal-spot unsharpness ---------- */
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    try { ctx.filter = 'blur(' + (w > 700 ? 2.0 : 1.4) + 'px)'; } catch (e) { /* older engines */ }
    ctx.drawImage(bc, 0, 0, w, h);
    ctx.filter = 'none';
    ctx.restore();

    /* ---------- 4. highlights ---------- */
    if (state.danger || state.selected || state.foreshorten || state.hover) {
      ctx.save();
      items.forEach(function (it) {
        var v = it.v;
        var sel = state.selected === v.id;
        var dang = state.danger && v.danger;
        var hov = state.hover === v.id;
        var shrt = state.foreshorten && it.fs < 0.72 && v.w[0] > 1.2;
        if (!sel && !dang && !shrt && !hov) return;
        if (hov && !sel) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.strokeStyle = 'rgba(242,233,216,0.3)';
          ctx.lineWidth = Math.max(1.4, v.w[0] * cam.scale * 0.8);
          ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.shadowColor = 'rgba(242,233,216,0.7)'; ctx.shadowBlur = 11;
          ctx.beginPath();
          ctx.moveTo(it.pp[0][0], it.pp[0][1]);
          for (var z = 1; z < it.pp.length; z++) ctx.lineTo(it.pp[z][0], it.pp[z][1]);
          ctx.stroke();
          return;
        }
        if (shrt && !sel && !dang) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.strokeStyle = 'rgba(232,167,107,' + (0.35 + 0.5 * (1 - it.fs)) + ')';
          ctx.lineWidth = Math.max(1.2, v.w[0] * cam.scale * 0.5);
          ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.shadowColor = 'rgba(232,167,107,0.7)'; ctx.shadowBlur = 9;
          ctx.beginPath();
          ctx.moveTo(it.pp[0][0], it.pp[0][1]);
          for (var q = 1; q < it.pp.length; q++) ctx.lineTo(it.pp[q][0], it.pp[q][1]);
          ctx.stroke();
          return;
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = sel ? 'rgba(242,233,216,0.95)' : 'rgba(228,86,74,0.8)';
        ctx.lineWidth = Math.max(1.2, v.w[0] * cam.scale * 0.42);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.shadowColor = sel ? 'rgba(242,233,216,0.9)' : 'rgba(228,86,74,0.85)';
        ctx.shadowBlur = sel ? 14 : 10;
        ctx.beginPath();
        ctx.moveTo(it.pp[0][0], it.pp[0][1]);
        for (var i = 1; i < it.pp.length; i++) ctx.lineTo(it.pp[i][0], it.pp[i][1]);
        ctx.stroke();
      });
      ctx.restore();
    }

    /* ---------- 5. noise, loudest where the signal is low ---------- */
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.13;
    var pat = ctx.createPattern(getNoise(), 'repeat');
    ctx.fillStyle = pat;
    ctx.translate(-(Math.random() * 24) | 0, -(Math.random() * 24) | 0);
    ctx.fillRect(0, 0, w + 40, h + 40);
    ctx.restore();

    ctx.save();
    var vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.36,
                                      w / 2, h / 2, Math.max(w, h) * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.06)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    /* ---------- 6. labels ---------- */
    if (state.labels) {
      var lab = new Labeller(ctx, w, h);
      var px = w < 460 ? 9 : 10;
      var budget = state.allLabels ? 99 : (items.length > 14 ? 15 : 20);
      items.slice().sort(function (a, b) { return (a.v.tier || 3) - (b.v.tier || 3); })
        .forEach(function (it) {
          var v = it.v;
          if (!v.abbr) return;
          if (!state.allLabels && !v.key) return;
          if (budget <= 0) return;
          var t = v.lp != null ? v.lp : 0.55;
          var anchor = it.pp[Math.floor(t * (it.pp.length - 1))];
          var dir = v.ldir || [1, -1];
          var color = (state.danger && v.danger) ? '#ff8b80' : '#ffffff';
          var text = v.side === 'M' ? v.abbr : (v.side === 'L' ? 'L·' : 'R·') + v.abbr;
          if (lab.add(anchor, text, dir, color, px)) budget--;
        });
    }

    /* ---------- 7. burned-in annotation ---------- */
    ctx.save();
    ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(240,244,243,0.8)';
    ctx.textBaseline = 'top';
    ctx.fillText(angleText(state.lao, state.cra), 10, 9);
    ctx.textAlign = 'right';
    ctx.fillText(run.short, w - 10, 9);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(240,244,243,0.52)';
    ctx.textAlign = 'right';
    ctx.fillText('SIMULATED DSA   FOV ' + Math.round(run.fov) + ' mm', w - 10, h - 9);
    ctx.textAlign = 'left';
    ctx.restore();
    drawOrient(ctx, state, w, h);

    return { hits: hits, cam: cam };
  }


  /* Orientation markers on the image edges, from the gantry angle. Screen
     right is cos(LAO)*patient-left + sin(LAO)*posterior (LAO 90: posterior
     on the right; RAO 90: anterior on the right), so the markers swap sides
     exactly when the C-arm crosses AP, along with the anatomy. */
  function orientLabels(lao) {
    var t = lao * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    function side(sign) {
      var parts = [];
      if (Math.abs(c) > 0.38) parts.push((c * sign > 0) ? 'L' : 'R');
      if (Math.abs(s) > 0.38) parts.push((s * sign > 0) ? 'POST' : 'ANT');
      return parts.join(' \u00b7 ');
    }
    return { right: side(1), left: side(-1) };
  }

  function drawOrient(ctx, state, w, h) {
    var o = orientLabels(state.lao);
    ctx.save();
    ctx.font = '600 11px -apple-system, "SF Pro Text", system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.textAlign = 'left';
    ctx.strokeText(o.left, 10, h / 2); ctx.fillText(o.left, 10, h / 2);
    ctx.textAlign = 'right';
    ctx.strokeText(o.right, w - 10, h / 2); ctx.fillText(o.right, w - 10, h / 2);
    ctx.restore();
  }

  function angleText(lao, cra) {
    var a = Math.round(lao), b = Math.round(cra);
    var s = a === 0 ? 'AP' : (a > 0 ? 'LAO ' + a : 'RAO ' + (-a));
    if (b !== 0) s += b > 0 ? '  CRA ' + b : '  CAU ' + (-b);
    return s;
  }

  /* ------------------------------------------------------------------
     Room view: the same anatomy as a lit 3D scene, with the C-arm drawn
     where it actually is. The scene camera is fixed; the gantry is what
     moves, which is the thing that is hard to hold in your head.
     ------------------------------------------------------------------ */

  /* The scene camera is not a C-arm camera. In the room, "up" is the
     patient's anterior: she is supine, her long axis horizontal, her back on
     the table. Reusing the gantry projection here stood her upright. */
  function rnorm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function rcross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }

  function roomCamera(az, el, fov, center, w, h) {
    var a = az * Math.PI / 180, e = el * Math.PI / 180;
    var ev = rnorm([Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]);
    var rr = rnorm(rcross([0, 1, 0], ev));      /* room vertical is +Y, anterior */
    var uu = rcross(ev, rr);
    var scale = Math.min(w, h) / fov;
    return {
      scale: scale, eye: ev,
      project: function (p) {
        var dx = p[0] - center[0], dy = p[1] - center[1], dz = p[2] - center[2];
        return [
          w / 2 + (dx * rr[0] + dy * rr[1] + dz * rr[2]) * scale,
          h / 2 - (dx * uu[0] + dy * uu[1] + dz * uu[2]) * scale,
          -(dx * ev[0] + dy * ev[1] + dz * ev[2])
        ];
      }
    };
  }

  var ROOM_AZ = 58, ROOM_EL = 26;
  var TABLE_Y = -126;      /* the table top sits behind her back */
  var ROOM_SHOW = {
    aorta: 1, cia: 1, eia: 1, iia: 1, antdiv: 1, postdiv: 1,
    ua_desc: 1, ua_trans: 1, ua_asc: 1, cervicovaginal: 1,
    ovarian: 1, siggluteal: 1, pudendal: 1, umbilical: 1, obturator: 1
  };

  function roomBase(id) { return id.replace(/^[lr]_/, ''); }

  function drawRoom(canvas, state) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(160, Math.round(rect.width));
    var h = Math.max(120, Math.round(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr; canvas.height = h * dpr;
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var center = [0, -40, -40];
    var cam = roomCamera(ROOM_AZ, ROOM_EL, 820, center, w, h);

    var bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0d1619');
    bg.addColorStop(1, '#070d0f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    var items = [];

    /* table: a plane posterior to her, running head to foot */
    (function () {
      var top = [[-240, TABLE_Y, 270], [240, TABLE_Y, 270],
                 [240, TABLE_Y, -330], [-240, TABLE_Y, -330]].map(cam.project);
      var side = [[-240, TABLE_Y, 270], [240, TABLE_Y, 270],
                  [240, TABLE_Y - 26, 270], [-240, TABLE_Y - 26, 270]].map(cam.project);
      items.push({ z: 1e5, paint: function () {
        ctx.fillStyle = 'rgba(24,38,44,0.9)';
        polyPath(ctx, top); ctx.fill();
        ctx.strokeStyle = 'rgba(78,104,114,0.7)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = 'rgba(16,26,30,0.9)';
        polyPath(ctx, side); ctx.fill();
      } });
    })();

    /* bone */
    M.BONES.forEach(function (b) {
      var pts, z;
      if (b.kind === 'sphere') {
        var pc = cam.project(b.c);
        items.push({ z: pc[2], paint: function () {
          var rg = ctx.createRadialGradient(pc[0] - b.r * cam.scale * 0.35,
            pc[1] - b.r * cam.scale * 0.35, 1, pc[0], pc[1], b.r * cam.scale);
          rg.addColorStop(0, '#5d6a6e'); rg.addColorStop(1, '#2f3a3f');
          ctx.fillStyle = rg;
          ctx.beginPath(); ctx.arc(pc[0], pc[1], b.r * cam.scale, 0, Math.PI * 2); ctx.fill();
        } });
        return;
      }
      pts = b.kind === 'box' ? hull(boxCorners(b.c, b.s).map(cam.project))
                             : hull(b.pts.map(cam.project));
      if (!pts || pts.length < 3) return;
      z = pts.reduce(function (a, p) { return a + p[2]; }, 0) / pts.length;
      items.push({ z: z, paint: function () {
        ctx.fillStyle = 'rgba(74,86,92,0.9)';
        polyPath(ctx, pts); ctx.fill();
        ctx.strokeStyle = 'rgba(104,120,128,0.5)'; ctx.lineWidth = 0.8; ctx.stroke();
      } });
    });

    /* arteries, lit from the upper left */
    M.VESSELS.forEach(function (v) {
      if (!ROOM_SHOW[roomBase(v.id)]) return;
      var pp = M.smooth(v.pts, 7).map(cam.project);
      var z = pp.reduce(function (a, p) { return a + p[2]; }, 0) / pp.length;
      var sel = state && state.selected === v.id;
      items.push({ z: z, paint: function () {
        var near = Math.max(0, Math.min(1, 0.5 - z / 420));
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = sel ? 'rgb(244,236,216)'
          : 'rgb(' + Math.round(126 + 74 * near) + ',' +
                     Math.round(38 + 26 * near) + ',' +
                     Math.round(32 + 22 * near) + ')';
        for (var i = 1; i < pp.length; i++) {
          var t = i / (pp.length - 1);
          ctx.lineWidth = Math.max(1, (v.w[0] + (v.w[1] - v.w[0]) * t) * cam.scale);
          ctx.beginPath();
          ctx.moveTo(pp[i - 1][0], pp[i - 1][1]);
          ctx.lineTo(pp[i][0], pp[i][1]);
          ctx.stroke();
        }
        ctx.strokeStyle = sel ? 'rgba(255,252,244,0.85)'
                              : 'rgba(228,126,104,' + (0.3 + 0.35 * near) + ')';
        for (i = 1; i < pp.length; i++) {
          var t2 = i / (pp.length - 1);
          var ww = (v.w[0] + (v.w[1] - v.w[0]) * t2) * cam.scale;
          if (ww < 2.2) continue;
          ctx.lineWidth = Math.max(0.6, ww * 0.3);
          ctx.beginPath();
          ctx.moveTo(pp[i - 1][0] - ww * 0.2, pp[i - 1][1] - ww * 0.22);
          ctx.lineTo(pp[i][0] - ww * 0.2, pp[i][1] - ww * 0.22);
          ctx.stroke();
        }
      } });
    });

    /* her body, so the posture is unmistakable */
    (function () {
      var cl = [], rad = [];
      for (var z = 280; z >= -300; z -= 28) {
        cl.push(cam.project([0, -34, z]));
        rad.push((152 + 34 * Math.exp(-Math.pow((z + 55) / 150, 2))) * cam.scale);
      }
      items.push({ z: -90, paint: function () {
        ctx.fillStyle = 'rgba(150,176,186,0.10)';
        polyPath(ctx, tubeOutline(cl, rad)); ctx.fill();
        ctx.strokeStyle = 'rgba(150,176,186,0.2)'; ctx.lineWidth = 1; ctx.stroke();
      } });
    })();

    /* --- the gantry --- */
    var a = state.lao * Math.PI / 180, b = state.cra * Math.PI / 180;
    var ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    var cv = [sa * cb, ca * cb, sb];
    var rv = [ca, -sa, 0];
    var RAD = 330;
    function at(k, s2) { return [center[0] + k[0] * s2, center[1] + k[1] * s2, center[2] + k[2] * s2]; }
    function mix(k1, s1, k2, s2) {
      return [center[0] + k1[0] * s1 + k2[0] * s2,
              center[1] + k1[1] * s1 + k2[1] * s2,
              center[2] + k1[2] * s1 + k2[2] * s2];
    }

    var det = at(cv, RAD), src = at(cv, -RAD);
    var detP = cam.project(det), srcP = cam.project(src);

    items.push({ z: -1e5, paint: function () {
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = 'rgba(242,233,216,0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(srcP[0], srcP[1]); ctx.lineTo(detP[0], detP[1]); ctx.stroke();
      ctx.restore();
    } });

    /* the C wraps around her cross-section, in the plane of the beam and the
       rotation axis — not head to foot */
    var arc = [];
    for (var th = -12; th <= 192; th += 6) {
      var t = th * Math.PI / 180;
      arc.push(mix(cv, Math.cos(t) * RAD, rv, Math.sin(t) * RAD));
    }
    var arcP = arc.map(cam.project);
    items.push({ z: arcP.reduce(function (s2, p) { return s2 + p[2]; }, 0) / arcP.length, paint: function () {
      ctx.strokeStyle = 'rgba(126,152,164,0.85)';
      ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(arcP[0][0], arcP[0][1]);
      for (var i = 1; i < arcP.length; i++) ctx.lineTo(arcP[i][0], arcP[i][1]);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(176,200,212,0.6)'; ctx.lineWidth = 2.2;
      ctx.stroke();
    } });

    /* detector plate, square to the beam */
    var uv = rcross(rv, cv);
    var plate = [mix(rv, 95, uv, 95), mix(rv, -95, uv, 95),
                 mix(rv, -95, uv, -95), mix(rv, 95, uv, -95)]
      .map(function (p) { return [p[0] + cv[0] * RAD, p[1] + cv[1] * RAD, p[2] + cv[2] * RAD]; });
    var plateP = plate.map(cam.project);
    items.push({ z: detP[2], paint: function () {
      ctx.fillStyle = 'rgba(32,48,56,0.95)';
      polyPath(ctx, plateP); ctx.fill();
      ctx.strokeStyle = 'rgba(150,176,188,0.9)'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = 'rgba(242,233,216,0.9)';
      ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('I.I.', detP[0], detP[1] + 3);
      ctx.textAlign = 'left';
    } });

    items.push({ z: srcP[2], paint: function () {
      ctx.fillStyle = 'rgba(44,60,68,0.95)';
      ctx.strokeStyle = 'rgba(150,176,188,0.8)'; ctx.lineWidth = 1.4;
      var s2 = 26 * cam.scale * 1.4;
      ctx.beginPath();
      ctx.rect(srcP[0] - s2 / 2, srcP[1] - s2 / 2, s2, s2);
      ctx.fill(); ctx.stroke();
    } });

    items.sort(function (x, y) { return y.z - x.z; });
    items.forEach(function (it) { it.paint(); });

    ctx.save();
    ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(242,233,216,0.82)';
    ctx.textBaseline = 'top';
    ctx.fillText(angleText(state.lao, state.cra), 8, 7);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(242,233,216,0.45)';
    ctx.fillText('SUPINE', w - 8, 7);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  /* ------------------------------------------------------------------
     Overlay for the WebGL path: the image itself comes from gl.js, so this
     only draws what sits on top of it — highlights, labels, annotation —
     onto a transparent 2D canvas above the GL one.
     ------------------------------------------------------------------ */
  /* ---------- the filter, drawn as an annotation rather than anatomy ----

     A device is not a vessel, and the level it sits at is something the
     operator is choosing rather than something the model holds. Both are
     better as an overlay: it draws over the live image, moves freely with
     the slider, and needs nothing rebuilt. */

  function drawFilter(ctx, state, glr, w, h) {
    if (state.proc !== 'ivc') return;
    var renalZ = M.lowestRenalZ();
    if (renalZ === null) return;

    /* the cava's own axis, so the marks follow the vessel rather than the
       screen when the C-arm is obliqued */
    /* The cava is authored in three named segments, and the renal inflow
       sits in the middle one. Walking only the infrarenal segment clamped
       the marker to the top of it, which drew the line several millimetres
       below the defect it was supposed to mark. */
    var cava = M.BY_ID.ivc_infra;
    if (!cava) return;
    var spine = cava.dense.slice();
    ['ivc_renal', 'ivc_supra'].forEach(function (id) {
      var seg = M.BY_ID[id];
      if (seg) spine = spine.concat(seg.dense);
    });
    function atZ(z) {
      var p = spine, i;
      for (i = 1; i < p.length; i++) {
        if ((p[i - 1][2] - z) * (p[i][2] - z) <= 0) {
          var t = (z - p[i - 1][2]) / ((p[i][2] - p[i - 1][2]) || 1);
          return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t,
                  p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t, z];
        }
      }
      return p[z > p[p.length - 1][2] ? p.length - 1 : 0];
    }
    function px(z) { return glr.project(atZ(z), w, h); }

    var mmPerPx = M.RUNS[state.run].fov / Math.min(w, h);
    var halfW = (cava.w[0] / 2) / mmPerPx;

    /* the line everything is measured from */
    var rp = px(renalZ);
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(232,167,107,0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(rp[0] - halfW * 2.4, rp[1]);
    ctx.lineTo(rp[0] + halfW * 2.4, rp[1]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(232,167,107,0.95)';
    ctx.fillText('LOWEST RENAL INFLOW', rp[0] + halfW * 2.6, rp[1] + 3);
    ctx.restore();

    if (!state.deployed) return;

    var z = state.filterZ;
    var tip = px(z + 22), foot = px(z - 16);
    var ok = z + 22 <= renalZ;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    var col = ok ? 'rgba(242,233,216,0.95)' : 'rgba(228,86,74,0.95)';
    ctx.strokeStyle = col;

    /* a cone of struts from the apex down to the caval wall, plus the hook */
    ctx.lineWidth = 1.9;
    [-1, -0.55, 0, 0.55, 1].forEach(function (k) {
      ctx.beginPath();
      ctx.moveTo(tip[0], tip[1]);
      ctx.lineTo(foot[0] + halfW * 0.92 * k, foot[1]);
      ctx.stroke();
    });
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(tip[0], tip[1]);
    ctx.lineTo(tip[0], tip[1] - 7);
    ctx.stroke();

    /* how much room is left under the renal inflow */
    var gap = Math.round(renalZ - (z + 22));
    ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = col;
    ctx.fillText((ok ? gap + ' MM BELOW' : 'ABOVE THE RENAL INFLOW'),
                 foot[0] + halfW * 1.3, foot[1] + 4);
    ctx.restore();
  }

  function drawOverlay(canvas, state, glr) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(320, Math.round(rect.width));
    var h = Math.max(320, Math.round(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr; canvas.height = h * dpr;
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var run = M.RUNS[state.run];
    var open = M.opacified(run.roots);
    var hits = [];
    var items = [];

    M.VESSELS.forEach(function (v) {
      if (!open[v.id]) return;
      if (v.fibroid && !state.blush) return;
      if (!state.collaterals && (v.grp === 'round' || v.grp === 'ovarian')) return;
      var pp = v.dense.map(function (p) { return glr.project(p, w, h); });
      var proj = 0;
      for (var q = 1; q < pp.length; q++) {
        proj += Math.hypot(pp[q][0] - pp[q - 1][0], pp[q][1] - pp[q - 1][1]);
      }
      /* mm per pixel at the isocentre, for the foreshortening estimate */
      var mmPerPx = run.fov / Math.min(w, h);
      var fs = v.len3 ? (proj * mmPerPx) / v.len3 : 1;
      items.push({ v: v, pp: pp, fs: fs });
      for (var i = 0; i < pp.length; i += 3) {
        hits.push({ kind: 'vessel', data: v, x: pp[i][0], y: pp[i][1],
                    r: Math.max(5, v.w[0] / mmPerPx * 0.6) });
      }
    });

    if (state.blush) {

      M.nodules().forEach(function (f) {
        if (!M.nodeFed(f, open)) return;
        var p = glr.project(f.c, w, h);
        hits.push({ kind: 'fibroid', data: f, x: p[0], y: p[1],
                    r: f.r / (run.fov / Math.min(w, h)) * 0.7 });
      });
    }

    /* depth ramp */
    if (state.depth) {
      var ax = beamAxis(state.lao, state.cra);
      var ds = items.map(function (it) {
        var p = it.v.dense[Math.floor(it.v.dense.length / 2)];
        /* The room view mirrors y for display so the patient reads supine
           with the II above her. The ramp has to use that same convention:
           without the sign it called the inferior epigastric the furthest
           thing from the detector while the panel beside it drew that same
           vessel nearest, and the legend said anterior sits nearest. */
        return (p[0] - run.center[0]) * ax[0] - (p[1] - run.center[1]) * ax[1] +
               (p[2] - run.center[2]) * ax[2];
      });
      var lo = Math.min.apply(null, ds), hi = Math.max.apply(null, ds);
      var span = Math.max(1, hi - lo);
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      items.forEach(function (it, i) {
        var mmPerPx = run.fov / Math.min(w, h);
        ctx.strokeStyle = depthColour((ds[i] - lo) / span);
        ctx.globalAlpha = 0.92;
        ctx.lineWidth = Math.max(1.4, (it.v.w[0] / mmPerPx) * 0.85);
        ctx.beginPath();
        ctx.moveTo(it.pp[0][0], it.pp[0][1]);
        for (var q = 1; q < it.pp.length; q++) ctx.lineTo(it.pp[q][0], it.pp[q][1]);
        ctx.stroke();
      });
      ctx.restore();
    }

    /* highlights */
    items.forEach(function (it) {
      var v = it.v;
      var sel = state.selected === v.id;
      var hov = state.hover === v.id;
      var dang = state.danger && v.danger;
      var shrt = state.foreshorten && it.fs < 0.72 && v.w[0] > 1.2;
      if (!sel && !hov && !dang && !shrt) return;
      var mmPerPx = run.fov / Math.min(w, h);
      var lw = Math.max(1.2, (v.w[0] / mmPerPx) * (hov ? 0.8 : 0.5));
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (sel) { ctx.strokeStyle = 'rgba(242,233,216,0.9)'; ctx.shadowColor = 'rgba(242,233,216,0.9)'; }
      else if (hov) { ctx.strokeStyle = 'rgba(242,233,216,0.14)'; ctx.shadowColor = 'rgba(242,233,216,0.55)'; }
      else if (dang) { ctx.strokeStyle = 'rgba(228,86,74,0.8)'; ctx.shadowColor = 'rgba(228,86,74,0.85)'; }
      else { ctx.strokeStyle = 'rgba(232,167,107,' + (0.35 + 0.5 * (1 - it.fs)) + ')';
             ctx.shadowColor = 'rgba(232,167,107,0.7)'; }
      ctx.shadowBlur = sel ? 14 : 10;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(it.pp[0][0], it.pp[0][1]);
      for (var i = 1; i < it.pp.length; i++) ctx.lineTo(it.pp[i][0], it.pp[i][1]);
      ctx.stroke();
      ctx.restore();
    });

    /* labels */
    if (state.labels) {
      var lab = new Labeller(ctx, w, h);
      var px = w < 460 ? 9 : 10;
      var budget = state.allLabels ? 99 : (items.length > 14 ? 15 : 20);
      items.slice().sort(function (a, b) { return (a.v.tier || 3) - (b.v.tier || 3); })
        .forEach(function (it) {
          var v = it.v;
          if (!v.abbr) return;
          if (!state.allLabels && !v.key) return;
          if (budget <= 0) return;
          var t = v.lp != null ? v.lp : 0.55;
          var anchor = it.pp[Math.floor(t * (it.pp.length - 1))];
          var dir = v.ldir || [1, -1];
          var color = (state.danger && v.danger) ? '#ff8b80' : '#ffffff';
          var text = v.side === 'M' ? v.abbr : (v.side === 'L' ? 'L\u00b7' : 'R\u00b7') + v.abbr;
          if (lab.add(anchor, text, dir, color, px)) budget--;
        });
    }

    /* burned-in annotation */
    ctx.save();
    ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(240,244,243,0.8)';
    ctx.textBaseline = 'top';
    ctx.fillText(angleText(state.lao, state.cra), 10, 9);
    ctx.textAlign = 'right';
    ctx.fillText(run.short, w - 10, 9);
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(240,244,243,0.52)';
    ctx.fillText('SIMULATED DSA   SID ' + global.UAEGL.SID + ' mm   FOV ' +
                 Math.round(run.fov) + ' mm', w - 10, h - 9);
    ctx.textAlign = 'left';
    ctx.restore();
    drawOrient(ctx, state, w, h);

    drawFilter(ctx, state, glr, w, h);

    return { hits: hits };
  }

  global.UAERender = {
    draw: draw, drawRoom: drawRoom, drawOverlay: drawOverlay,
    makeCamera: makeCamera, foreshorten: foreshorten, angleText: angleText, orientLabels: orientLabels
  };
})(window);
