/* ------------------------------------------------------------------
   skeleton.js — the bony pelvis, authored to the vessel model's frame

   Frame (shared with js/model.js, which does NOT run vessel points
   through tx):
       -x patient right   +x patient left
       -y anterior        +y posterior
       +z cranial

   The hemipelvis is authored as the outline you would see on an AP
   film, in the coronal plane, then sheared into its true tilt. The
   shear is not invented: it is read off three landmarks already in the
   model, the ilium at y 45 / z -30, the femoral head at y 11 / z -129
   and the pubis at y 7 / z -145, which fall on one line.
   ------------------------------------------------------------------ */

(function (global) {
  'use strict';

  /* ---- the pelvic tilt, as a function of height ---- */
  function pelvisY(z) { return 45 + 0.33 * Math.max(-115, z + 30); }

  /* ---- small geometry helpers, everything baked into the geometry ---- */

  function ball(T, c, rx, ry, rz) {
    var g = new T.SphereGeometry(1, 20, 14);
    g.scale(rx, ry, rz === undefined ? ry : rz);
    g.translate(c[0], c[1], c[2]);
    return g;
  }

  /* a tapering cylinder running from a to b */
  function seg(T, a, b, r0, r1) {
    var d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    var L = d.length();
    var g = new T.CylinderGeometry(r1, r0, L, 14, 1, false);
    var q = new T.Quaternion().setFromUnitVectors(
      new T.Vector3(0, 1, 0), d.clone().normalize());
    var m = new T.Matrix4().makeRotationFromQuaternion(q);
    m.setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    g.applyMatrix4(m);
    return g;
  }

  /* Mirroring with a negative scale turns every triangle inside out. A lit
     material hides that, but the angiogram's thickness pass reads facing to
     get the sign of a path length, so the winding has to be put back. */
  function flipWinding(g) {
    var ix = g.getIndex(), i, t;
    if (ix) {
      var a = ix.array;
      for (i = 0; i < a.length; i += 3) { t = a[i]; a[i] = a[i + 2]; a[i + 2] = t; }
      ix.needsUpdate = true;
    } else {
      /* ExtrudeGeometry is not indexed, so swap the corners in place */
      Object.keys(g.attributes).forEach(function (name) {
        var at = g.attributes[name], arr = at.array, n = at.itemSize, k;
        for (i = 0; i < at.count; i += 3) {
          for (k = 0; k < n; k++) {
            var p = (i) * n + k, q = (i + 2) * n + k;
            t = arr[p]; arr[p] = arr[q]; arr[q] = t;
          }
        }
        at.needsUpdate = true;
      });
    }
    g.computeVertexNormals();
    return g;
  }

  /* a box given its centre and half-extents */
  function slab(T, c, hx, hy, hz) {
    var g = new T.BoxGeometry(hx * 2, hy * 2, hz * 2);
    g.translate(c[0], c[1], c[2]);
    return g;
  }

  /* Bone outlines are authored as a handful of landmarks and resampled
     through a closed Catmull-Rom, so a crest reads as a curve rather than
     as the chain of straight segments the landmarks really are. */
  function smoothClosed(pts, per) {
    var n = pts.length, out = [];
    for (var i = 0; i < n; i++) {
      var p0 = pts[(i - 1 + n) % n], p1 = pts[i],
          p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      for (var k = 0; k < per; k++) {
        var t = k / per, t2 = t * t, t3 = t2 * t, c = [];
        for (var d = 0; d < 2; d++) {
          c.push(0.5 * ((2 * p1[d]) +
            (-p0[d] + p2[d]) * t +
            (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 +
            (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3));
        }
        out.push(c);
      }
    }
    return out;
  }

  /* ---- the hemipelvis ----
     Authored in the coronal plane as (x, z) and extruded through the
     patient, so its silhouette is the one an AP projection gives.

     Male and female differ, and the two procedures want different ones:
     a prostatic case over a gynaecoid pelvis is simply the wrong patient.
     The outline is parameterized rather than written out twice. Most of
     these landmarks are not free -- the acetabular rim sits over the
     femoral head the femur is drawn from, the brim and the symphysis are
     two of the three points the pelvic tilt is read off, and the SI border
     has to meet the sacrum -- so a second hand-authored list would have to
     repeat them exactly and keep repeating them after every later change.
     Only what is actually dimorphic varies; the pinned landmarks are
     written once, inside hipOutline, and shared by construction.

     Everything here is visible on an AP projection, which is the view the
     angiogram gives: the subpubic angle first of all, then the greater
     sciatic notch, the intertuberous distance, the flare of the wings and
     the width of the sacral ala. */
  var PELVIS = {
    /* gynaecoid: wide rounded arch, shallow notch, flared wings */
    uae: {
      arch: 51,                    /* half the subpubic angle, degrees */
      ramus: [18, 40, 61],         /* ischiopubic ramus, down the arch limb */
      spine: [63, -110],           /* ischial spine */
      notch: [47, -92],            /* greater sciatic notch, deepest point */
      piis: [53, -72],             /* posterior inferior iliac spine */
      post: [[64, -48], [73, -24], [79, -2]],       /* SI border to the PSIS */
      crest: [[92, 9], [108, 13], [125, 4], [132, -15], [124, -38]],
      ischium: [[102, -148], [91, -168]],
      tuber: [74, -187],           /* ischial tuberosity */
      foramen: { x: 57, z: -152, rx: 25, rz: 19, tilt: -0.42 },
      ala: 1.00                    /* sacral width */
    },
    /* android: narrow V-shaped arch, deep narrow notch, upright wings */
    pae: {
      arch: 28,
      ramus: [18, 40, 62],
      spine: [60, -104],
      notch: [40, -94],
      piis: [50, -79],
      post: [[61, -50], [70, -26], [76, -4]],
      crest: [[88, 13], [102, 17], [117, 7], [124, -13], [117, -36]],
      ischium: [[101, -152], [86, -178]],
      tuber: [62, -202],
      foramen: { x: 52, z: -159, rx: 22, rz: 23, tilt: -0.30 },
      ala: 0.90
    }
  };

  /* left hemipelvis, lateral border clockwise from the symphysis. The pubic
     arch is the one place a landmark is computed rather than placed: both
     rami are a ray from the symphysis at half the subpubic angle, so that
     angle is a number in the table and not something to be read back off a
     pair of points. */
  function hipOutline(P) {
    var th = P.arch * Math.PI / 180, s = Math.sin(th), c = Math.cos(th);
    var apex = [8, -147];          /* symphysis, inferior -- apex of the arch */
    var ramus = P.ramus.map(function (d) {
      return [apex[0] + d * s, apex[1] - d * c];
    });
    return [
      [8, -132],                   /* pubic symphysis, superior */
      [32, -127],                  /* superior pubic ramus */
      [56, -122],                  /* iliopubic eminence */
      P.spine, P.notch, P.piis
    ].concat(P.post, P.crest, [
      [115, -51],
      [111, -65],                  /* anterior inferior iliac spine */
      [113, -88],                  /* supra-acetabular */
      [116, -106],                 /* lateral acetabular rim */
      [112, -128]
    ], P.ischium, [P.tuber], ramus.reverse(), [apex]);
  }

  function hemipelvis(T, sx, P) {
    var shape = new T.Shape(), FORAMEN = P.foramen;
    smoothClosed(hipOutline(P), 5).forEach(function (p, i) {
      if (i === 0) shape.moveTo(p[0], p[1]); else shape.lineTo(p[0], p[1]);
    });
    shape.closePath();

    /* an oval tilted down and in, not a circle; wound the other way round */
    var hole = new T.Path(), ct = Math.cos(FORAMEN.tilt), st = Math.sin(FORAMEN.tilt);
    for (var i = 0; i <= 34; i++) {
      var a = -i / 34 * Math.PI * 2;
      var u = Math.cos(a) * FORAMEN.rx, v = Math.sin(a) * FORAMEN.rz;
      var hx = FORAMEN.x + u * ct - v * st;
      var hz = FORAMEN.z + u * st + v * ct;
      if (i === 0) hole.moveTo(hx, hz); else hole.lineTo(hx, hz);
    }
    shape.holes.push(hole);

    var g = new T.ExtrudeGeometry(shape, {
      depth: 24, bevelEnabled: true, bevelThickness: 5,
      bevelSize: 4, bevelSegments: 2, curveSegments: 6
    });
    g.translate(0, 0, -16);

    /* local (x, y, z) -> model (x, -z, y): a proper rotation, so the
       mirrored side below stays a true mirror of a real bone */
    g.applyMatrix4(new T.Matrix4().makeBasis(
      new T.Vector3(1, 0, 0),
      new T.Vector3(0, 0, 1),
      new T.Vector3(0, -1, 0)));

    /* tilt it into the pelvic inclination */
    var pos = g.attributes.position;
    for (var k = 0; k < pos.count; k++) {
      pos.setY(k, pos.getY(k) + pelvisY(pos.getZ(k)));
    }
    pos.needsUpdate = true;
    if (sx < 0) { g.scale(-1, 1, 1); flipWinding(g); }
    g.computeVertexNormals();
    return g;
  }

  /* ---- sacrum: a wedge behind the pelvic brim ----
     Narrower in the male, which on AP shows as a narrower ala and so a
     less rounded inlet. Only the width scales; the length is left alone so
     the coccyx still meets the tip. */
  function sacrum(T, P) {
    var shape = new T.Shape();
    smoothClosed([[-62, -8], [0, -2], [62, -8], [52, -44], [38, -80],
                  [24, -112], [0, -128], [-24, -112], [-38, -80], [-52, -44]]
                 .map(function (p) { return [p[0] * P.ala, p[1]]; }),
                 4).forEach(function (p, i) {
      if (i === 0) shape.moveTo(p[0], p[1]); else shape.lineTo(p[0], p[1]);
    });
    shape.closePath();
    var g = new T.ExtrudeGeometry(shape, {
      depth: 30, bevelEnabled: true, bevelThickness: 6,
      bevelSize: 5, bevelSegments: 2, curveSegments: 4
    });
    g.translate(0, 0, -15);
    g.applyMatrix4(new T.Matrix4().makeBasis(
      new T.Vector3(1, 0, 0), new T.Vector3(0, 0, 1), new T.Vector3(0, -1, 0)));
    /* the sacrum sits behind the ilium, and curves forward as it descends */
    var pos = g.attributes.position;
    for (var k = 0; k < pos.count; k++) {
      var z = pos.getZ(k);
      pos.setY(k, pos.getY(k) + 92 + 0.22 * Math.max(-110, z + 14));
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    return g;
  }

  /* ---- a lumbar vertebra: body, pedicles, transverse and spinous ---- */
  function vertebra(T, z, s) {
    var out = [];
    var body = new T.CylinderGeometry(1, 1, 2, 18);
    body.rotateX(Math.PI / 2);          /* long axis now cranio-caudal */
    body.scale(30 * s, 22 * s, 14);
    body.translate(0, 62, z);
    out.push(body);

    [-1, 1].forEach(function (sx) {
      out.push(seg(T, [sx * 17 * s, 82, z], [sx * 19 * s, 97, z], 7, 5));  /* pedicle */
      out.push(seg(T, [sx * 20 * s, 97, z], [sx * 42 * s, 102, z], 4.5, 2.2));
    });
    out.push(slab(T, [0, 101, z], 18 * s, 5.5, 7));                /* lamina */
    out.push(seg(T, [0, 104, z], [0, 121, z - 15], 5, 2.4));       /* spinous */
    return out;
  }

  /* ---- femur: head, neck, trochanter, shaft ---- */
  function femur(T, sx) {
    var out = [];
    var head = [sx * 91, 12, -129];
    out.push(ball(T, head, 23, 21, 21));
    var troch = [sx * 126, 17, -158];
    out.push(seg(T, head, troch, 15, 17));
    out.push(ball(T, [sx * 131, 16, -150], 17, 15, 19));           /* greater trochanter */
    out.push(seg(T, [sx * 122, 18, -168], [sx * 112, 22, -300], 15, 12));
    return out;
  }

  /* Which pelvis to build. Falls back to the live procedure, and then to the
     gynaecoid one: a procedure added later has no entry here until someone
     gives it one, and a pelvis of the wrong sex is a better failure than no
     pelvis at all. Always returns a key this table has. */
  function proc(id) {
    if (PELVIS[id]) return id;
    var live = global.UAEModel ? global.UAEModel.activeProc() : null;
    return PELVIS[live] ? live : 'uae';
  }

  /* the parts that differ between the two pelvises */
  function pelvis(T, id) {
    var P = PELVIS[proc(id)], out = [];
    [-1, 1].forEach(function (sx) { out.push({ geometry: hemipelvis(T, sx, P) }); });
    out.push({ geometry: sacrum(T, P) });
    return out;
  }

  /* the parts that do not: femurs, coccyx and the lumbar spine. Kept apart
     so a renderer can build both pelvises once and show one, the way it
     already does with the target organ, instead of rebuilding on a switch. */
  function common(T) {
    var out = [];
    [-1, 1].forEach(function (sx) {
      femur(T, sx).forEach(function (g) { out.push({ geometry: g }); });
    });
    out.push({ geometry: seg(T, [0, 104, -126], [0, 96, -160], 9, 4) });  /* coccyx */
    vertebra(T, -4, 1.00).forEach(function (g) { out.push({ geometry: g }); });
    vertebra(T, 36, 0.96).forEach(function (g) { out.push({ geometry: g }); });
    vertebra(T, 76, 0.92).forEach(function (g) { out.push({ geometry: g }); });
    vertebra(T, 116, 0.88).forEach(function (g) { out.push({ geometry: g }); });
    /* L1, then the thoracic spine with its ribs: the chest the pulmonary
       arteries sit in, and the lower ribs that cross the liver and spleen */
    vertebra(T, 156, 0.86).forEach(function (g) { out.push({ geometry: g }); });
    for (var lvl = 12; lvl >= 1; lvl--) {
      var z = 156 + (13 - lvl) * 38;
      vertebra(T, z, 0.62 + 0.2 * lvl / 12).forEach(function (g) { out.push({ geometry: g }); });
      [-1, 1].forEach(function (sx) {
        rib(T, lvl, z, sx).forEach(function (g) { out.push({ geometry: g }); });
      });
    }
    return out;
  }

  /* A rib as a chain of short closed cylinders: from the transverse
     process back and out, round the lateral chest wall, and forward and
     down to the costal cartilage. The upper ribs are small, the floating
     eleventh and twelfth stop short of the front. */
  function rib(T, level, z, sx) {
    var f = [0.55, 0.72, 0.84, 0.92, 1, 1, 1, 1, 0.98, 0.95, 0.85, 0.7][level - 1];
    var path = [[22, 92, 0], [55, 100, -8], [95, 85, -22], [125, 50, -38],
                [135, 0, -55], [120, -50, -72], [85, -85, -88], [55, -98, -100]];
    var n = level === 12 ? 4 : level === 11 ? 5 : path.length;
    var pts = path.slice(0, n).map(function (p) {
      return [sx * p[0] * f, p[1] * (0.6 + 0.4 * f), z + p[2] * (0.7 + 0.3 * f)];
    });
    var out = [];
    for (var i = 1; i < pts.length; i++) out.push(seg(T, pts[i - 1], pts[i], 4.2, 3.8));
    return out;
  }

  function build(T, id) { return common(T).concat(pelvis(T, id)); }

  /* ---- the patient on the table ----
     A whole supine figure now, head to feet, rather than the cropped torso
     the schematic gantry used to sit beside. The room view is the panel
     that says what the C-arm is doing to a person, so the person has to be
     legible as one. The pelvis still carries the real landmarks, so the
     skeleton and the arteries line up inside it.

     Each torso slice is an ellipse whose back sits on the table at y = 122,
     so depth varies about the back rather than about the midline. */
  /* The trunk runs from the hips up to the shoulders at T1. The spine
     and ribs in common() are at true scale (lumbar ~40, thoracic 38 apart,
     T1 at z 612), so the chest rows are long and deep enough to hold the
     rib cage; a shorter trunk left the upper ribs around the head. */
  var TORSO = [
    /* z,    half-width, half-depth */
    [636, 148, 88],     /* shoulders, T1 */
    [560, 158, 112],    /* upper chest */
    [450, 162, 116],    /* mid chest, pulmonary arteries */
    [330, 156, 114],    /* lower chest */
    [220, 140, 106],    /* costal margin, T12 */
    [110, 124, 96],     /* waist */
    [-40, 142, 100],
    [-120, 166, 105],
    [-188, 158, 102]
  ];

  function loft(T, rows, backY, fade) {
    var RING = 28;
    var head = rows[0], tail = rows[rows.length - 1];
    var mid = [[head[0] + 20, head[1] * 0.58, head[2] * 0.58]];
    rows.forEach(function (r) { mid.push(r); });
    mid.push([tail[0] - 20, tail[1] * 0.58, tail[2] * 0.58]);

    var n = mid.length, pos = [], col = [], idx = [], i, j, s, r, cy, t, a, ang;

    for (s = 0; s < n; s++) {
      r = mid[s];
      cy = backY - r[2];
      t = Math.min(s, n - 1 - s) / 2.2;
      a = !fade || t >= 1 ? 1 : t * t * (3 - 2 * t);
      for (i = 0; i < RING; i++) {
        ang = i / RING * Math.PI * 2;
        pos.push(Math.cos(ang) * r[1], cy + Math.sin(ang) * r[2], r[0]);
        col.push(1, 1, 1, a);
      }
    }
    for (s = 0; s < n - 1; s++) {
      for (i = 0; i < RING; i++) {
        j = (i + 1) % RING;
        var A = s * RING, B = (s + 1) * RING;
        idx.push(A + i, B + i, A + j, A + j, B + i, B + j);
      }
    }

    /* close each end on an apex */
    var pa = pos.length / 3;
    pos.push(0, backY - mid[0][2], mid[0][0] + 24); col.push(1, 1, 1, fade ? 0 : 1);
    pos.push(0, backY - mid[n - 1][2], mid[n - 1][0] - 24); col.push(1, 1, 1, fade ? 0 : 1);
    for (i = 0; i < RING; i++) {
      j = (i + 1) % RING;
      idx.push(pa, i, j);
      idx.push(pa + 1, (n - 1) * RING + j, (n - 1) * RING + i);
    }

    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 4));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /* a limb segment with a rounded joint at each end */
  function limb(T, a, b, r0, r1) {
    return [seg(T, a, b, r0, r1), ball(T, a, r0, r0, r0), ball(T, b, r1, r1, r1)];
  }

  function body(T) {
    var parts = [loft(T, TORSO, 122, false)];
    function add(g) { parts.push(g); }

    /* shoulders, neck and head */
    [-1, 1].forEach(function (sx) { add(ball(T, [sx * 148, 40, 610], 72, 66, 66)); });
    add(seg(T, [0, 42, 640], [0, 28, 716], 50, 46));
    add(ball(T, [0, 22, 792], 80, 98, 112));

    [-1, 1].forEach(function (sx) {
      /* arms resting alongside, as they are for a pelvic case */
      limb(T, [sx * 172, 46, 600], [sx * 192, 52, 330], 52, 44).forEach(add);
      limb(T, [sx * 192, 52, 330], [sx * 184, 58, 60], 44, 34).forEach(add);
      add(ball(T, [sx * 182, 58, 14], 38, 30, 46));

      /* thigh, shin and foot */
      limb(T, [sx * 80, 30, -186], [sx * 88, 36, -520], 78, 52).forEach(add);
      limb(T, [sx * 90, 38, -532], [sx * 92, 46, -858], 50, 36).forEach(add);
      add(seg(T, [sx * 92, 46, -872], [sx * 92, 6, -928], 34, 26));
    });

    return parts.map(function (g) { return { g: g, p: [0, 0, 0] }; });
  }

  global.UAESkeleton = { build: build, common: common, pelvis: pelvis,
                         body: body, pelvisY: pelvisY };
})(window);
