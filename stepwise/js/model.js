/* ------------------------------------------------------------------
   model.js — 3D pelvic arterial anatomy for uterine artery embolization

   Patient coordinate frame, units are millimetres, origin at the
   aortic bifurcation (approximately L4):

     +X  patient LEFT
     +Y  ANTERIOR
     +Z  CRANIAL

   The left side and the midline are authored by hand; the right side is
   mirrored across the sagittal plane with a little asymmetry added back
   so the two sides do not look stamped from the same die.
   ------------------------------------------------------------------ */

(function (global) {
  'use strict';

  /* Patient-derived visceral anatomy for the GI bleed module, if
     js/patient-gi.js was loaded first. When it is there, the GI case draws
     that patient's arteries instead of the authored visceral tree below;
     every other procedure is unchanged. See tools/patient_gi/README.md. */
  var PATIENT = global.PatientGI || null;
  /* Organs, bones and portal venous return segmented from the same CT
     (patient-gi-organs.js). Only used with the patient's arteries. */
  var PATIENT_ORG = PATIENT ? (global.PatientGIOrgans || null) : null;
  /* A patient's CT pulmonary angiogram for the PE case (patient-pe.js):
     pulmonary arteries, thrombus, lungs and skeleton. When present it
     replaces the authored pulmonary tree entirely. */
  var PATIENT_PE = global.PatientPE || null;
  /* A patient's CT angiogram for the Y90 case (patient-y90.js): hepatic,
     celiac and aortic arteries, the liver by arterial territory, bones, and
     candidate tumour sites. When present the Y90 case draws this patient. */
  var PATIENT_Y90 = global.PatientY90 || null;

  /* ---------- small vector helpers ---------- */

  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function mul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function len(a) { return Math.hypot(a[0], a[1], a[2]); }
  function norm(a) { var l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function lerp3(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  /* Two unit vectors perpendicular to d, for perturbing a centreline. */
  /* rotate v about a unit axis k by t (Rodrigues) */
  function rotAxis(v, k, t) {
    var c = Math.cos(t), si = Math.sin(t), kv = v[0] * k[0] + v[1] * k[1] + v[2] * k[2];
    return [v[0] * c + (k[1] * v[2] - k[2] * v[1]) * si + k[0] * kv * (1 - c),
            v[1] * c + (k[2] * v[0] - k[0] * v[2]) * si + k[1] * kv * (1 - c),
            v[2] * c + (k[0] * v[1] - k[1] * v[0]) * si + k[2] * kv * (1 - c)];
  }

  function basisPerp(d) {
    var up = Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    var e1 = norm(cross(d, up));
    var e2 = norm(cross(d, e1));
    return [e1, e2];
  }

  /* Catmull-Rom resample: turns a sparse polyline into a smooth dense one. */
  function smooth(pts, perSeg) {
    if (pts.length < 3) return pts.slice();
    var n = perSeg || 10;
    var out = [];
    var ext = [pts[0]].concat(pts, [pts[pts.length - 1]]);
    for (var i = 1; i < ext.length - 2; i++) {
      var p0 = ext[i - 1], p1 = ext[i], p2 = ext[i + 1], p3 = ext[i + 2];
      for (var j = 0; j < n; j++) {
        var t = j / n, t2 = t * t, t3 = t2 * t;
        out.push([0, 1, 2].map(function (k) {
          return 0.5 * ((2 * p1[k]) +
            (-p0[k] + p2[k]) * t +
            (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
            (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
        }));
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  function polyLen(pts) {
    var t = 0;
    for (var i = 1; i < pts.length; i++) t += len(sub(pts[i], pts[i - 1]));
    return t;
  }

  /* Stable per-vessel noise, so the tree is identical every frame. */
  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return (h % 100000) / 100000;
  }

  /* Real arteries wander. Nudge a centreline off its chords with a gentle
     two-frequency drift that dies away at both ends, so junctions stay put. */
  function meander(pts, amp, waves, seed) {
    var dense = smooth(pts, 6);
    var out = [];
    for (var i = 0; i < dense.length; i++) {
      var t = i / (dense.length - 1);
      var a = dense[Math.max(0, i - 1)], b = dense[Math.min(dense.length - 1, i + 1)];
      var u = norm(sub(b, a));
      var pr = basisPerp(u);
      var taper = Math.sin(Math.PI * t);
      /* One sine makes a lathe-cut spring. A tortuous uterine artery
         wanders, so sum waves whose periods do not divide each other and
         let the amplitude breathe along the vessel. */
      var ph = seed * 6.283, ph2 = seed * 11.17, ph3 = seed * 4.41;
      var w = waves * Math.PI * t;
      var a1 = (Math.sin(w + ph)
              + Math.sin(w * 1.71 + ph2) * 0.44
              + Math.sin(w * 0.43 + ph3) * 0.62) / 1.58;
      var a2 = (Math.cos(w * 0.88 + ph * 1.7)
              + Math.cos(w * 2.13 + ph3) * 0.38) / 1.3;
      var swell = 0.74 + 0.4 * (0.5 + 0.5 * Math.sin(w * 0.61 + ph2));
      out.push(add(dense[i], add(
        mul(pr[0], a1 * amp * taper * swell),
        mul(pr[1], a2 * amp * 0.5 * taper * swell))));
    }
    return out;
  }

  /* Hang the next generation off a vessel: a couple of branches leaving at a
     plausible angle, shorter and finer than the parent, each with its own
     drift. This is what gives an angiogram detail at every scale. */
  function sprout(v, gen) {
    var out = [];
    var dense = v.pts;
    var total = polyLen(dense);
    if (total < 13) return out;
    /* a finer generation hangs one twig, not two, off each branch */
    var n = gen === 1 ? 2 : 1;
    for (var k = 0; k < n; k++) {
      var hid = v.id + '|' + gen + '|' + k;
      var h1 = hash(hid), h2 = hash(hid + 'b'), h3 = hash(hid + 'c');
      var t = 0.3 + 0.62 * (k + 0.25 + h1 * 0.5) / n;
      var idx = Math.max(1, Math.min(dense.length - 2, Math.round(t * (dense.length - 1))));
      var p = dense[idx];
      var d = norm(sub(dense[Math.min(idx + 1, dense.length - 1)], dense[idx - 1]));
      var pr = basisPerp(d);
      var side = k % 2 ? 1 : -1;
      var ang = 0.3 + h2 * 0.85;
      var dir = norm(add(mul(d, Math.cos(ang)), mul(pr[0], Math.sin(ang) * side)));
      var wLocal = v.w[0] + (v.w[1] - v.w[0]) * t;
      /* a branch's reach follows its calibre, not how long its parent
         happened to be: the ovarian runs the length of the abdomen and must
         not throw 130 mm twigs at the ovary */
      var L = Math.min(total * (gen === 1 ? 0.3 + h3 * 0.2 : 0.28 + h3 * 0.15),
                       wLocal * 15 + 7);
      var w0 = wLocal * (0.38 + h1 * 0.16);
      if (w0 < (gen === 1 ? 0.42 : 0.26)) continue;
      /* A branch that leaves straight and deviates by a tenth of its length
         reads as a drawn spoke. Real small arteries arc away from the parent
         and keep turning, so sweep the direction through a bend of its own
         rather than nudging the end points of a straight line. */
      var h4 = hash(hid + 'd');
      var bend = (0.4 + h3 * 0.85) * (h4 < 0.5 ? -1 : 1);
      var ax = norm(add(mul(pr[1], 0.55 + h4 * 0.9), mul(pr[0], (h2 - 0.5) * 0.8)));
      var steps = 6, spine = [p], cur = p, dcur = dir;
      for (var q = 1; q <= steps; q++) {
        dcur = norm(rotAxis(dcur, ax, bend / steps));
        cur = add(cur, mul(dcur, L / steps));
        spine.push(cur);
      }
      out.push({
        id: v.id + '_g' + gen + k,
        name: (v.name.split('\u2014')[0].trim()) + ' branch',
        abbr: null, parent: v.id, side: v.side, grp: v.grp, proc: v.proc, procs: v.procs,
        danger: false, generated: true,
        /* Two scales of tortuosity. The slow one bends the branch; the fast,
           small one is what makes a terminal twig read as a living artery
           rather than a drawn curve -- small arteries are squiggly in a way
           trunks are not. */
        pts: meander(meander(spine, L * 0.055, 1.7, h2), L * 0.038, 5.5, h3),
        w: [w0, w0 * 0.34]
      });
    }
    return out;
  }

  /* A tortuous centreline between two points — the corkscrew the uterine
     artery takes on when it is feeding a large fibroid. */
  function corkscrew(a, b, amp, turns, n) {
    var d = sub(b, a), L = len(d);
    var u = norm(d), p = basisPerp(u);
    var out = [];
    for (var i = 0; i <= n; i++) {
      var t = i / n;
      var taper = Math.sin(Math.PI * t);            // no wobble at the ends
      var ang = turns * 2 * Math.PI * t;
      var off = add(mul(p[0], Math.cos(ang) * amp * taper),
                    mul(p[1], Math.sin(ang) * amp * taper * 0.55));
      out.push(add(add(a, mul(u, L * t)), off));
    }
    return out;
  }

  /* Perturb an existing centreline perpendicular to its own direction —
     the corkscrew laid on top of the artery's real course. */
  function wobble(path, amp, turns, seed) {
    var out = [];
    var sd = seed === undefined ? 0.37 : seed;
    var ph = sd * 6.283, ph2 = sd * 9.41;
    for (var i = 0; i < path.length; i++) {
      var t = i / (path.length - 1);
      var a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
      var u = norm(sub(b, a));
      var pr = basisPerp(u);
      /* A plain sine taper leaves the undulations only in the middle third.
         Raising it to a low power anchors both ends on the parent vessel
         while letting the tortuosity run most of the length. */
      var taper = Math.pow(Math.sin(Math.PI * t), 0.45);
      var w = turns * 2 * Math.PI * t;
      /* Cosine and sine of one angle is a circular helix, which reads as a
         machined spring. The corkscrewed uterine artery serpentines along
         the lateral wall of the uterus, so keep most of the excursion in
         one plane and let the pitch and amplitude drift along it. */
      var swell = 0.66 + 0.5 * (0.5 + 0.5 * Math.sin(w * 0.47 + ph2));
      var inp = (Math.cos(w + ph) + 0.4 * Math.cos(w * 1.63 + ph2)) / 1.4;
      var outp = Math.sin(w * 0.91 + ph * 1.3) * 0.38;
      out.push(add(path[i], add(mul(pr[0], inp * amp * taper * swell),
                                mul(pr[1], outp * amp * taper * swell))));
    }
    return out;
  }

  /* ---------- the vessel tree (left side + midline) ----------

     id      stable key
     name    full anatomic name
     abbr    short label drawn on the image
     parent  id of the vessel it arises from (null = root of a run)
     pts     centreline control points, mm
     w       [proximal, distal] calibre in mm
     grp     territory, used for the colour overlay
     note    what a trainee should take away
     danger  true if it is a nontarget / anastomotic hazard
     proc    which procedure the vessel belongs to: 'uae', 'pae', or absent
             for the pelvic trunk both share. The aorta, iliacs, both
             divisions of the hypogastric and its parietal branches are the
             same vessels in either sex; only the visceral branches differ,
             so those carry a tag and everything else is drawn for both.
     origin  prostatic artery only: which de Assis origin this segment
             represents. Exactly one is live at a time.
  */

  function leftTree() {
    return [
      /* ---- midline inflow ---- */
      {
        id: 'aorta', name: 'Abdominal aorta', abbr: 'AO', parent: null, key: true, tier: 1, side: 'M',
        pts: [[-6, -18, 180], [-6, -18, 120], [-5, -18, 70], [-4, -18, 30], [0, -18, 0]],
        w: [19, 16], grp: 'aorta', lp: 0.45, ldir: [-1, 0],
        note: 'Anterior to the vertebral column and slightly patient-left. This schematic retains a low bifurcation near its modeled L5; bifurcation level varies.'
      },

      /* ---- iliac system ---- */
      {
        id: 'cia', name: 'Common iliac artery', abbr: 'CIA', parent: 'aorta', key: true, tier: 1,
        pts: [[0, -18, 0], [13, -23, -17], [26, -28, -36], [34, -30, -50]],
        w: [11, 9.5], grp: 'iliac', lp: 0.5, ldir: [1, -1],
        note: 'Descends inferolaterally to divide into the external and internal iliac arteries near the pelvic brim.'
      },
      {
        id: 'eia', tier: 2, name: 'External iliac artery', abbr: 'EIA', parent: 'cia', key: true,
        pts: [[34, -30, -50], [40, -17, -72], [45, -2, -96], [48, 7, -116]],
        w: [8.5, 7.5], grp: 'iliac', lp: 0.55, ldir: [1, 0],
        note: 'Runs anterolaterally. Becomes the CFA under the inguinal ligament.'
      },
      {
        id: 'cfa', name: 'Common femoral artery', abbr: 'CFA', parent: 'eia',
        pts: [[48, 7, -116], [49, 9, -132], [49, 10, -148]],
        w: [7.5, 7], grp: 'iliac', lp: 0.6, ldir: [1, 0],
        note: 'Access site. Puncture over the lower femoral head.'
      },
      {
        id: 'iia', name: 'Internal iliac artery', abbr: 'IIA', parent: 'cia', key: true, tier: 1,
        maxDrift: 1.2,
        pts: [[34, -30, -50], [33, -40, -62], [32, -48, -76]],
        w: [7.5, 6.5], grp: 'iliac', lp: 0.5, ldir: [-1, -1],
        note: 'Descends posteroinferiorly and slightly medially from the common iliac bifurcation; the external iliac continues anterior to it.'
      },

      /* ---- posterior division ---- */
      {
        id: 'postdiv', name: 'Posterior division', abbr: 'PD', parent: 'iia', key: true, tier: 1,
        maxDrift: 1.2,
        pts: [[32, -48, -76], [34, -54, -79], [35, -58, -82]],
        w: [5.5, 5], grp: 'post', lp: 0.6, ldir: [-1, -1],
        note: 'Posterior division: iliolumbar, lateral sacral and superior gluteal branches. The individual origins vary.'
      },
      {
        id: 'iliolumbar', name: 'Iliolumbar artery', abbr: 'IL', parent: 'postdiv',
        maxDrift: 1.2,
        pts: [[33, -51, -78], [35, -55, -61], [37, -53, -43], [39, -48, -24]],
        w: [3, 2], grp: 'post', lp: 0.6, ldir: [1, -1],
        note: 'Turns superiorly toward the iliolumbar region, posterior to the iliac vessels; divides into lumbar and iliac branches.'
      },
      {
        id: 'latsacral', name: 'Lateral sacral artery', abbr: 'LS', parent: 'postdiv',
        maxDrift: 1.2,
        pts: [[34, -54, -79], [23, -36, -88], [14, -30, -108], [10, -28, -128]],
        w: [2.6, 1.6], grp: 'post', lp: 0.6, ldir: [-1, 1],
        note: 'Turns medially and descends over the anterior sacral surface toward the sacral foramina. Presacral, rather than behind the sacrum.'
      },
      {
        id: 'siggluteal', name: 'Superior gluteal artery', abbr: 'SGA', parent: 'postdiv',
        maxDrift: 1.2,
        pts: [[35, -58, -82], [39, -66, -82], [46, -75, -80], [57, -76, -70], [66, -68, -60]],
        w: [5, 3.6], grp: 'post', lp: 0.75, ldir: [1, 1], danger: true,
        note: 'Passes posteriorly through the greater sciatic foramen above piriformis, then spreads superolaterally in the gluteal region.'
      },

      /* ---- anterior division ---- */
      {
        id: 'antdiv', name: 'Anterior division', abbr: 'AD', parent: 'iia', key: true, tier: 1,
        maxDrift: 1.2,
        pts: [[32, -48, -76], [34, -43, -88], [35, -39, -96], [36, -35, -104]],
        w: [6, 5.5], grp: 'ant', lp: 0.6, ldir: [1, 1],
        note: 'Descends anterior to the posterior division. Visceral and parietal branches arise at different levels; their order is variable.'
      },
      {
        id: 'obturator', name: 'Obturator artery', abbr: 'OBT', parent: 'antdiv',
        maxDrift: 1.2,
        pts: [[33, -45, -83], [41, -29, -100], [43, -10, -118], [36, 0, -132], [32, 3, -143]],
        w: [3.2, 2.4], grp: 'ant', lp: 0.65, ldir: [1, 0],
        note: 'Runs anteroinferiorly along the lateral pelvic wall toward the obturator canal at the superior margin of the obturator foramen.'
      },
      {
        id: 'umbilical', name: 'Umbilical artery — patent segment', abbr: 'UMB', parent: 'antdiv',
        maxDrift: 1.2,
        pts: [[34, -42, -89], [31, -26, -95], [25, -10, -100], [20, 0, -99]],
        w: [3.4, 2], grp: 'bladder', lp: 0.6, ldir: [0, -1], danger: true,
        note: 'Patent proximal umbilical artery passes anteromedially beside the bladder and gives superior vesical branches. The obliterated distal cord is not contrast-filled.'
      },
      {
        id: 'infvesical', proc: 'uae', name: 'Vaginal artery', abbr: 'VAG', parent: 'antdiv',
        maxDrift: 1.2,
        pts: [[35, -40, -94], [26, -23, -119], [15, -16, -140], [8, -12, -150]],
        w: [2.8, 1.8], grp: 'bladder', lp: 0.65, ldir: [0, 1], danger: true,
        note: 'Vaginal artery shown with a direct anterior-division origin, one of several variants. Descends medially toward the vagina and bladder base, anterior to the rectal territory.'
      },
      {
        id: 'midrectal', name: 'Middle rectal artery', abbr: 'MR', parent: 'antdiv',
        maxDrift: 1.2,
        /* ends on the lateral rectal wall: behind the cervix and vagina, but
           in front of the sacrum. It used to finish 27 mm behind the sacral
           surface, which put the rectum inside the bone. */
        pts: [[36, -35, -104], [28, -36, -116], [17, -31, -127], [8, -27, -136]],
        w: [2.4, 1.6], grp: 'ant', lp: 0.65, ldir: [-1, 1],
        note: 'Runs inferomedially toward the rectal wall, posterior to the vaginal and vesical territories. Its origin and presence are variable.'
      },
      {
        id: 'pudendal', name: 'Internal pudendal artery', abbr: 'IPA', parent: 'antdiv',
        maxDrift: 1.2,
        pts: [[36, -35, -104], [40, -47, -109], [41, -60, -116], [39, -51, -122], [38, -40, -135], [34, -22, -146], [27, -2, -151], [16, 10, -152]],
        w: [4, 2.6], grp: 'ant', lp: 0.7, ldir: [-1, 1], danger: true,
        note: 'Exits below piriformis, loops posterior to the ischial spine, then re-enters through the lesser sciatic foramen and courses anteriorly in the pudendal canal toward the perineum.'
      },
      {
        id: 'infgluteal', name: 'Inferior gluteal artery', abbr: 'IGA', parent: 'antdiv',
        maxDrift: 1.2,
        pts: [[36, -35, -104], [42, -49, -112], [50, -64, -123], [62, -67, -142], [68, -61, -165]],
        w: [4.2, 3], grp: 'ant', lp: 0.72, ldir: [1, 1], danger: true,
        note: 'Passes posteroinferiorly through the greater sciatic foramen below piriformis and continues into the inferior gluteal region.'
      },

      /* ---- the uterine artery, in its named segments ---- */
      {
        id: 'ua_desc', proc: 'uae', name: 'Uterine artery — descending segment', abbr: 'UA', parent: 'antdiv', key: true, tier: 1,
        maxDrift: 1.2,
        pts: [[34, -43, -88], [34, -35, -101], [31, -29, -111], [26, -25, -118]],
        w: [4.2, 3.6], grp: 'uterine', lp: 0.5, ldir: [1, 0], key: true,
        note: 'Descends anteromedially along the pelvic sidewall toward the cervix. An anterior-division origin is depicted; other origins are common variants.'
      },
      {
        id: 'ua_trans', proc: 'uae', name: 'Uterine artery — transverse segment', abbr: null, parent: 'ua_desc',
        pts: [[26, -25, -118], [21, -23, -121], [15, -21, -121]],
        w: [3.6, 3.3], grp: 'uterine', key: true,
        note: 'Turns medially toward the cervix, then gives descending cervicovaginal and ascending uterine branches. In real anatomy it crosses anterosuperior to the ureter; the ureter is not modeled here.'
      },
      {
        id: 'cervicovaginal', proc: 'uae', tier: 2, name: 'Cervicovaginal branch', abbr: 'CV', parent: 'ua_trans',
        maxDrift: 1.2,
        pts: [[19, -22, -121], [16, -21, -133], [10, -22, -145]],
        w: [2, 1.3], grp: 'uterine', lp: 0.7, ldir: [-1, 1], danger: true, key: true,
        note: 'Descends from the uterine artery near the cervix toward the cervix and upper vagina; distinct from the larger ascending uterine branch.'
      },
      {
        id: 'ua_asc', proc: 'uae', name: 'Uterine artery — ascending segment', abbr: null, parent: 'ua_trans',
        pts: wobble(smooth([[15, -21, -121], [21, -19, -107], [25, -16, -92],
                            [25, -13, -78], [20, -11, -67]], 13), 5.0, 4.2, 0.41),
        w: [3.3, 1.8], grp: 'uterine', key: true,
        note: 'Ascends along the lateral uterine border toward the fundus, giving myometrial branches. The tortuosity here depicts a fibroid-bearing uterus.'
      },
      {
        id: 'ua_fundal', proc: 'uae', name: 'Fundal branch', abbr: 'FUN', parent: 'ua_asc',
        pts: [[20, -11, -67], [12, -10, -62], [2, -10, -60]],
        w: [1.8, 1.2], grp: 'uterine', lp: 0.6, ldir: [0, -1]
      },
      {
        id: 'ua_tubal', proc: 'uae', tier: 2, name: 'Tubal branch', abbr: 'TB', parent: 'ua_asc',
        pts: [[20, -11, -67], [25, -12, -70], [29, -14, -74]],
        w: [1.4, 1.0], grp: 'ovarian', lp: 0.8, ldir: [1, -1], danger: true, key: true,
        note: 'Lateral tubal branch from the upper uterine artery toward the adnexa and utero-ovarian connection.'
      },

      /* ---- ovarian supply ---- */
      {
        id: 'ovarian', proc: 'uae', tier: 2, name: 'Ovarian artery', abbr: 'OV', parent: 'aorta',
        maxDrift: 1.2,
        pts: [[5, -18, 120], [17, -23, 85], [28, -26, 40], [34, -25, -10], [34, -20, -46], [35, -18, -63], [29, -18, -78]],
        w: [2.6, 1.8], grp: 'ovarian', lp: 0.35, ldir: [1, 0], danger: true, key: true,
        note: 'Arises high from the abdominal aorta and descends retroperitoneally. Crosses anterior to the iliac vessels at the pelvic brim before entering the suspensory ligament toward the adnexa.'
      },
      {
        id: 'ov_anast', proc: 'uae', tier: 2, name: 'Utero-ovarian anastomosis', abbr: 'ANAST', parent: 'ua_tubal',
        maxDrift: 1.2,
        pts: [[29, -14, -74], [31, -16, -77], [29, -18, -78]],
        w: [1.3, 1.2], grp: 'ovarian', lp: 0.5, ldir: [1, -1], danger: true, key: true,
        note: 'Schematic utero-ovarian connection. Its course does not establish flow direction or a Razavi type; collateral flow is not simulated.'
      },

      {
        id: 'supvesical', name: 'Superior vesical artery', abbr: 'SVA', parent: 'umbilical',
        pts: [[25, -10, -100], [19, 2, -99], [12, 8, -99], [7, 10, -103]],
        w: [2.2, 1.2], grp: 'bladder', maxDrift: 0.8, lp: 0.7, ldir: [0, -1], danger: true,
        note: 'Arises from the patent umbilical segment and turns medially toward the superior bladder, anterior to the uterine territory.'
      },
      {
        id: 'iliolumbar_lumbar', name: 'Lumbar branch of iliolumbar artery', abbr: null, parent: 'iliolumbar',
        pts: [[37, -53, -43], [34, -56, -21], [30, -54, 5], [27, -50, 20]],
        w: [1.8, 0.9], grp: 'post', maxDrift: 1,
        note: 'Ascending lumbar branch toward the psoas and quadratus lumborum region.'
      },
      {
        id: 'iliolumbar_iliac', name: 'Iliac branch of iliolumbar artery', abbr: null, parent: 'iliolumbar',
        pts: [[37, -53, -43], [47, -49, -36], [57, -44, -33], [66, -38, -42]],
        w: [1.8, 0.9], grp: 'post', maxDrift: 1,
        note: 'Lateral iliac branch toward the iliac fossa.'
      },

      /* ---- round ligament collateral ---- */
      {
        id: 'iea', name: 'Inferior epigastric artery', abbr: 'IEA', parent: 'eia',
        key: true, tier: 1,
        pts: [[46, 1, -106], [40, 12, -86], [34, 22, -58], [30, 30, -32],
              [28, 35, -5], [26, 37, 25], [24, 39, 50]],
        w: [2.8, 2.2], grp: 'wall', lp: 0.74, ldir: [1, 0],
        note: 'Off the external iliac just above the inguinal ligament, then up the rectus sheath to the umbilicus. With the patient supine it is the most anterior vessel in the pelvis \u2014 nearest the detector, and so the least magnified thing in the frame.'
      },
      {
        id: 'roundlig', proc: 'uae', tier: 2, name: 'Round ligament artery', abbr: 'RL', parent: 'iea',
        maxDrift: 1.2,
        pts: [[44, 5, -101], [38, 1, -94], [30, -4, -84], [23, -9, -72], [20, -11, -67]],
        w: [1.4, 1.0], grp: 'round', lp: 0.5, ldir: [0, -1], danger: true, key: true,
        note: 'Small round-ligament artery from the inferior epigastric, tracking toward the uterine cornu. A geometric connection is shown; collateral flow is not simulated.'
      }
    ];
  }

  /* ---------- the prostatic supply ----------

     The five origin segments are the de Assis angiographic types. They are
     authored to converge on one point, so the trunk distal to them never
     moves and switching type is a change of parent rather than a rebuild.
     Frequencies are from de Assis et al., CVIR 2015 (286 pelvic sides).

     de Assis AM et al. Pelvic Arterial Anatomy Relevant to Prostatic Artery
     Embolisation and Proposal for Angiographic Classification.
     Cardiovasc Intervent Radiol 2015;38(4):855-61.
  */

  var PA_JOIN = [30, -22, -122];   /* where every origin hands over */

  function prostateTree() {
    return [
      /* ---- origin variants: exactly one is live ---- */
      {
        id: 'pa_orig1', proc: 'pae', origin: 1, tier: 2,
        name: 'Prostatic artery \u2014 origin (de Assis I)', abbr: 'PA', parent: 'antdiv',
        maxDrift: 0.8,
        pts: [[34, -42, -89], [33, -34, -100], [31, -27, -112], PA_JOIN],
        w: [2.4, 2.2], grp: 'prostate', lp: 0.4, ldir: [1, 0],
        note: 'Type I: a common trunk with the superior vesical artery off the anterior division, the most proximal of the origins. About 29% of sides.'
      },
      {
        id: 'pa_orig2', proc: 'pae', origin: 2, tier: 2,
        name: 'Prostatic artery \u2014 origin (de Assis II)', abbr: 'PA', parent: 'antdiv',
        maxDrift: 0.8,
        pts: [[35, -39, -96], [34, -31, -107], [32, -25, -116], PA_JOIN],
        w: [2.4, 2.2], grp: 'prostate', lp: 0.4, ldir: [1, 0],
        note: 'Type II: directly off the anterior division, below the superior vesical origin. About 15% of sides.'
      },
      {
        id: 'pa_orig3', proc: 'pae', origin: 3, tier: 2,
        name: 'Prostatic artery \u2014 origin (de Assis III)', abbr: 'PA', parent: 'obturator',
        maxDrift: 0.8,
        pts: [[41, -29, -100], [38, -26, -109], [34, -24, -117], PA_JOIN],
        w: [2.2, 2.0], grp: 'prostate', lp: 0.4, ldir: [1, 0],
        note: 'Type III: from the obturator artery. About 19% of sides. Reflux here reaches the obturator territory, and the origin is easy to mistake for the obturator itself on an AP run.'
      },
      {
        id: 'pa_orig4', proc: 'pae', origin: 4, tier: 2,
        name: 'Prostatic artery \u2014 origin (de Assis IV)', abbr: 'PA', parent: 'pudendal',
        maxDrift: 0.8,
        pts: [[38, -40, -135], [36, -33, -133], [33, -27, -128], PA_JOIN],
        w: [2.2, 2.0], grp: 'prostate', lp: 0.4, ldir: [1, 0],
        note: 'Type IV: from the internal pudendal, the single commonest origin at about 31% of sides. The catheter has to come back up out of the pudendal, and reflux goes straight to the penile branches.'
      },
      {
        id: 'pa_orig5', proc: 'pae', origin: 5, tier: 2,
        name: 'Prostatic artery \u2014 origin (de Assis V)', abbr: 'PA', parent: 'infgluteal',
        maxDrift: 0.8,
        pts: [[42, -49, -112], [38, -40, -118], [34, -30, -121], PA_JOIN],
        w: [2.2, 2.0], grp: 'prostate', lp: 0.4, ldir: [1, 0],
        note: 'Type V: the uncommon origins taken together, about 7% of sides \u2014 an accessory pudendal, a gluteal-pudendal trunk, or a middle rectal. Shown here off the inferior gluteal.'
      },

      /* ---- the prostatic artery proper ---- */
      {
        id: 'pa_trunk', proc: 'pae', key: true, tier: 1,
        name: 'Prostatic artery', abbr: 'PA', parent: 'pa_orig4',
        maxDrift: 0.9,
        pts: [PA_JOIN, [25, -19, -127], [20, -16, -132]],
        w: [2.0, 1.8], grp: 'prostate', lp: 0.5, ldir: [1, 0],
        note: 'Runs inferomedially to the gland and divides into an anterolateral branch to the transition zone and a posterolateral branch to the central gland and capsule.'
      },
      {
        id: 'pa_ant', proc: 'pae', key: true, tier: 1,
        name: 'Prostatic artery \u2014 anterolateral branch', abbr: 'PA-A', parent: 'pa_trunk',
        maxDrift: 0.8,
        pts: [[20, -16, -132], [16, -12, -131], [11, -10, -133], [8, -9, -136]],
        w: [1.6, 0.9], grp: 'prostate', lp: 0.55, ldir: [0, -1],
        note: 'The cranial, anterolateral branch. It feeds the transition zone, which is the adenoma, and it is the branch the embolization is aimed at.'
      },
      {
        id: 'pa_post', proc: 'pae', tier: 2,
        name: 'Prostatic artery \u2014 posterolateral branch', abbr: 'PA-P', parent: 'pa_trunk',
        maxDrift: 0.8,
        pts: [[20, -16, -132], [17, -17, -141], [13, -16, -150], [9, -15, -157]],
        w: [1.5, 0.8], grp: 'prostate', lp: 0.6, ldir: [-1, 1],
        note: 'The caudal, posterolateral branch to the central gland and the capsule. It carries most of the anastomoses to the rectum and the penis.'
      },
      {
        id: 'pa_caps', proc: 'pae',
        name: 'Capsular branches', abbr: null, parent: 'pa_post',
        maxDrift: 0.7,
        pts: [[17, -17, -141], [19, -20, -148], [18, -22, -157]],
        w: [0.9, 0.5], grp: 'prostate',
        note: 'Small capsular branches running over the surface of the gland.'
      },
      {
        id: 'infves_m', proc: 'pae', tier: 2,
        name: 'Inferior vesical artery', abbr: 'IVA', parent: 'pa_trunk',
        maxDrift: 0.8,
        pts: [[25, -19, -127], [22, -12, -120], [17, -6, -114], [12, -3, -110]],
        w: [1.6, 1.0], grp: 'bladder', lp: 0.6, ldir: [0, -1], danger: true, key: true,
        note: 'Frequently shares a vesicoprostatic trunk with the prostatic artery. Particles that reach it cause bladder base ischaemia and haematuria.'
      },

      /* ---- the anastomoses that decide where the catheter parks ---- */
      {
        id: 'pa_an_pud', proc: 'pae', tier: 2,
        name: 'Anastomosis to the internal pudendal', abbr: 'AN-PUD', parent: 'pa_post',
        maxDrift: 0.6,
        pts: [[13, -16, -150], [18, -12, -154], [22, -6, -153], [27, -2, -151]],
        w: [0.8, 0.7], grp: 'prostate', lp: 0.5, ldir: [1, 1], danger: true, key: true,
        note: 'Connection to the internal pudendal and its penile branches. This is the one that costs erectile function, and it is why the microcatheter goes distal to it.'
      },
      {
        id: 'pa_an_rect', proc: 'pae', tier: 2,
        name: 'Anastomosis to the middle rectal', abbr: 'AN-RECT', parent: 'pa_post',
        maxDrift: 0.6,
        pts: [[17, -17, -141], [13, -21, -141], [10, -24, -139], [8, -27, -136]],
        w: [0.8, 0.7], grp: 'prostate', lp: 0.55, ldir: [-1, 1], danger: true, key: true,
        note: 'Connection to the rectal supply. Non-target embolization here gives rectal wall ischaemia and bleeding.'
      },
      {
        id: 'pa_an_ves', proc: 'pae',
        name: 'Anastomosis to the vesical territory', abbr: 'AN-VES', parent: 'infves_m',
        maxDrift: 0.6,
        pts: [[17, -6, -114], [13, 0, -110], [9, 6, -106], [7, 10, -103]],
        w: [0.7, 0.6], grp: 'bladder', lp: 0.5, ldir: [0, -1], danger: true,
        note: 'Connection onward to the superior vesical territory and the bladder base.'
      },
      {
        id: 'pa_an_cross', proc: 'pae', tier: 2,
        name: 'Crossover to the contralateral gland', abbr: 'AN-X', parent: 'pa_ant',
        maxDrift: 0.6,
        pts: [[8, -9, -136], [3, -9, -137], [-2, -9, -137]],
        w: [0.7, 0.6], grp: 'prostate', lp: 0.5, ldir: [0, -1], danger: true, key: true,
        note: 'Intraprostatic crossover to the other side. It is why one side can appear to feed the whole gland, and why a completion run on the second side can look already embolized.'
      }
    ];
  }

  /* ---------- the visceral arteries, for gastrointestinal bleeding ----

     A different territory from everything else in the model: the celiac
     axis at about T12, the superior mesenteric at L1 and the inferior
     mesenteric at L3, all unpaired and all running forward off the front
     of the aorta rather than out to the sides. Nothing here is mirrored.

     Two things make a GI bleed case what it is, and both are modelled.

     The extravasation is the finding. It is a nodule tagged to a bleeding
     source, and it only opacifies when the vessel feeding it does, so
     working out which run shows it IS the exercise.

     The arcades are the problem. The gastroduodenal artery is fed from the
     celiac in front and the superior mesenteric behind through the
     pancreaticoduodenal arcade, and the marginal artery links the SMA and
     IMA territories along the colon. Embolizing one side of a bleeding
     point in an arcade just re-routes the bleeding, which is why the
     back door has to be closed too.

     `variants` is the bleeding source:
       1  duodenal ulcer, off the gastroduodenal artery
       2  gastric ulcer, off the left gastric
       3  diverticular bleed, right colic
       4  diverticular bleed, sigmoid
       5  angiodysplasia, ileocolic
  */

  function visceralTree() {
    return [
      {
        id: 'aorta_visc', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M', tier: 2,
        name: 'Aorta \u2014 visceral segment', abbr: null, parent: 'aorta',
        maxDrift: 0.5,
        pts: [[-6, -18, 180], [-6, -18, 205], [-5, -17, 228], [-5, -17, 248]],
        w: [20, 21], grp: 'aorta',
        note: 'The segment the mesenteric vessels come off. They arise from the front of the aorta, which is why a lateral aortogram opens their origins and an AP one stacks them on it.'
      },

      /* ---- celiac axis ---- */
      {
        id: 'celiac', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M', key: true, tier: 1,
        name: 'Celiac axis', abbr: 'CA', parent: 'aorta_visc',
        maxDrift: 0.6,
        pts: [[-5, -16, 188], [-4, -9, 188], [-3, -1, 187]],
        w: [8, 7], grp: 'celiac', lp: 0.5, ldir: [0, 1],
        note: 'A short anterior trunk at about T12, dividing into the left gastric, splenic and common hepatic arteries.'
      },
      {
        id: 'lgastric', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M', key: true, tier: 1,
        name: 'Left gastric artery', abbr: 'LGA', parent: 'celiac',
        maxDrift: 1,
        pts: [[-3, -1, 187], [-7, 3, 199], [-13, 7, 210], [-19, 9, 217]],
        w: [3.6, 2.4], grp: 'celiac', lp: 0.6, ldir: [-1, 1],
        note: 'Runs up to the lesser curve of the stomach. The source in a bleeding gastric ulcer, and the stomach tolerates embolization here because its collateral supply is so rich.'
      },
      {
        id: 'splenic', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M', tier: 2,
        name: 'Splenic artery', abbr: 'SA', parent: 'celiac',
        maxDrift: 1.4,
        pts: [[-3, -1, 187], [-10, 2, 191], [-18, -2, 195], [-26, 2, 192], [-34, -3, 197],
              [-42, 1, 201], [-50, -4, 205], [-57, -8, 212], [-60, -10, 218]],
        w: [6, 4.8], grp: 'celiac', lp: 0.45, ldir: [-1, 0],
        note: 'Runs left along the upper border of the pancreas to the splenic hilum, characteristically tortuous. It gives the pancreatic branches on the way, then the short gastrics and the left gastroepiploic near the hilum before dividing into polar branches.'
      },
      {
        id: 'chepatic', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M', key: true, tier: 1,
        name: 'Common hepatic artery', abbr: 'CHA', parent: 'celiac',
        maxDrift: 0.8,
        pts: [[-3, -1, 187], [6, 1, 186], [16, 3, 184]],
        w: [6, 5], grp: 'celiac', lp: 0.5, ldir: [1, 0],
        note: 'Runs right toward the porta hepatis, then divides into the proper hepatic and the gastroduodenal.'
      },
      {
        id: 'phepatic', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M', tier: 2,
        name: 'Proper hepatic artery', abbr: 'PHA', parent: 'chepatic',
        maxDrift: 0.8,
        pts: [[16, 3, 184], [24, 7, 190], [32, 9, 198]],
        w: [4.5, 3.6], grp: 'celiac', lp: 0.6, ldir: [1, 1],
        note: 'Continues to the liver. Preserving it is the reason a gastroduodenal embolization is done distal to this division.'
      },
      {
        id: 'gda', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M', key: true, tier: 1,
        name: 'Gastroduodenal artery', abbr: 'GDA', parent: 'chepatic',
        maxDrift: 0.8,
        pts: [[16, 3, 184], [18, 5, 172], [19, 5, 158], [18, 3, 146]],
        w: [4, 3.2], grp: 'celiac', lp: 0.55, ldir: [1, 0], danger: true,
        note: 'Descends behind the duodenal bulb, which is exactly why a posterior duodenal ulcer erodes into it. Fed from the celiac above and the superior mesenteric below through the pancreaticoduodenal arcade.'
      },
      {
        id: 'rgastroepip', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M',
        name: 'Right gastroepiploic artery', abbr: null, parent: 'gda',
        maxDrift: 1,
        pts: [[18, 3, 146], [8, 7, 142], [-6, 9, 139]],
        w: [2.6, 1.8], grp: 'celiac',
        note: 'Runs along the greater curve of the stomach.'
      },
      {
        id: 'sup_pancduod', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M', key: true, tier: 1,
        name: 'Superior pancreaticoduodenal artery', abbr: 'SPDA', parent: 'gda',
        maxDrift: 0.8,
        pts: [[18, 3, 146], [14, -1, 139], [10, -4, 132]],
        w: [2.4, 1.8], grp: 'celiac', lp: 0.6, ldir: [1, -1], danger: true,
        note: 'The upper half of the arcade. It meets the inferior pancreaticoduodenal coming the other way from the superior mesenteric, and together they are the back door into a bleeding gastroduodenal artery.'
      },

      {
        id: 'lga_esoph', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M',
        name: 'Oesophageal branch of the left gastric', abbr: null, parent: 'lgastric',
        maxDrift: 0.8,
        pts: [[-19, 9, 217], [-16, 4, 232], [-13, 0, 248]],
        w: [1.6, 1.1], grp: 'celiac',
        note: 'Ascends through the oesophageal hiatus to the lower oesophagus.'
      },
      {
        id: 'dorsal_panc', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M',
        name: 'Dorsal pancreatic artery', abbr: null, parent: 'splenic',
        maxDrift: 0.8,
        pts: [[-10, 2, 191], [-12, 4, 180], [-14, 6, 170]],
        w: [1.8, 1.2], grp: 'celiac',
        note: 'From the proximal splenic artery, down behind the neck of the pancreas.'
      },
      {
        id: 'panc_magna', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M',
        name: 'Great pancreatic artery', abbr: null, parent: 'splenic',
        maxDrift: 0.8,
        pts: [[-34, -3, 197], [-36, 0, 186], [-38, 2, 176]],
        w: [1.6, 1.2], grp: 'celiac',
        note: 'The largest of the pancreatic branches along the body of the pancreas.'
      },
      {
        id: 'spl_sup', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M', tier: 2,
        name: 'Splenic artery — superior polar branch', abbr: null, parent: 'splenic',
        maxDrift: 0.8,
        pts: [[-60, -10, 218], [-66, -16, 230], [-72, -22, 244], [-76, -24, 256]],
        w: [3.2, 2.2], grp: 'celiac', lp: 0.6, ldir: [-1, 1],
        note: 'Upper terminal branch at the hilum. Splenic branches are end arteries, which is why a distal splenic embolization infarcts a segment of spleen.'
      },
      {
        id: 'spl_inf', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M', tier: 2,
        name: 'Splenic artery — inferior polar branch', abbr: null, parent: 'splenic',
        maxDrift: 0.8,
        pts: [[-60, -10, 218], [-68, -16, 212], [-76, -22, 206], [-82, -24, 204]],
        w: [3.2, 2.2], grp: 'celiac', lp: 0.6, ldir: [-1, -1],
        note: 'Lower terminal branch at the hilum.'
      },
      {
        id: 'short_gastric1', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M',
        name: 'Short gastric artery', abbr: null, parent: 'splenic',
        maxDrift: 0.8,
        pts: [[-58, -8, 214], [-52, 0, 226], [-44, 4, 236]],
        w: [1.4, 1], grp: 'celiac',
        note: 'Short gastric arteries run from the splenic hilum to the gastric fundus.'
      },
      {
        id: 'short_gastric2', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M',
        name: 'Short gastric artery', abbr: null, parent: 'spl_sup',
        maxDrift: 0.8,
        pts: [[-66, -16, 230], [-58, -6, 240], [-48, 0, 248]],
        w: [1.3, 0.9], grp: 'celiac',
        note: 'Short gastric artery to the fundus.'
      },
      {
        id: 'lgastroepip', proc: 'gi', procs: ['gi', 'y90', 'sae'], side: 'M', tier: 2,
        name: 'Left gastroepiploic artery', abbr: null, parent: 'spl_inf',
        maxDrift: 0.8,
        pts: [[-68, -16, 212], [-60, 2, 200], [-48, 12, 186], [-34, 16, 170], [-20, 15, 156], [-7, 10, 141]],
        w: [2, 1.6], grp: 'celiac', lp: 0.6, ldir: [-1, -1],
        note: 'Leaves the inferior splenic branch and runs along the greater curve of the stomach to meet the right gastroepiploic: the gastroepiploic arcade.'
      },

      /* ---- superior mesenteric ---- */
      {
        id: 'sma', proc: 'gi', procs: ['gi', 'y90'], side: 'M', key: true, tier: 1,
        name: 'Superior mesenteric artery', abbr: 'SMA', parent: 'aorta',
        maxDrift: 0.8,
        pts: [[-4, -16, 152], [-2, -5, 148], [0, 3, 139], [2, 7, 118], [4, 9, 94], [4, 9, 68]],
        w: [9, 6], grp: 'mesenteric', lp: 0.4, ldir: [1, 0],
        note: 'Arises at about L1, just below the celiac, and runs anteroinferiorly in the small bowel mesentery. Supplies from the duodenum to the mid transverse colon.'
      },
      {
        id: 'inf_pancduod', proc: 'gi', procs: ['gi', 'y90'], side: 'M', key: true, tier: 1,
        name: 'Inferior pancreaticoduodenal artery', abbr: 'IPDA', parent: 'sma',
        maxDrift: 0.8,
        pts: [[0, 3, 139], [6, 1, 136], [10, -2, 133], [10, -4, 132]],
        w: [2.4, 1.8], grp: 'mesenteric', lp: 0.6, ldir: [1, -1], danger: true,
        note: 'The lower half of the arcade, reaching up to meet the superior pancreaticoduodenal. This is the vessel that re-pressurises a gastroduodenal artery embolized only from above.'
      },
      /* ---- superior mesenteric: small bowel ----
         Jejunal branches leave the left side of the trunk high, ileal ones
         lower; the trunk ends in the right lower quadrant, where its last
         ileal branch meets the ileal branch of the ileocolic. */
      {
        id: 'jejunal', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'First jejunal branch', abbr: null, parent: 'sma',
        maxDrift: 1,
        pts: [[1, 5, 132], [-11, 8, 130], [-23, 9, 122], [-31, 10, 108]],
        w: [2.8, 1.6], grp: 'mesenteric',
        note: 'Jejunal branches leave the left side of the SMA and form arcades in the mesentery before the vasa recta reach the bowel wall.'
      },
      {
        id: 'jejunal2', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Jejunal branch', abbr: null, parent: 'sma',
        maxDrift: 1,
        pts: [[2, 7, 120], [-13, 10, 116], [-25, 11, 104], [-31, 12, 88]],
        w: [2.6, 1.6], grp: 'mesenteric',
        note: 'Jejunal branch. Small bowel bleeding is the least common source, and the hardest to localise.'
      },
      {
        id: 'jejunal3', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Jejunal branch', abbr: null, parent: 'sma',
        maxDrift: 1,
        pts: [[3, 8, 108], [-13, 11, 101], [-23, 12, 88], [-27, 13, 72]],
        w: [2.6, 1.6], grp: 'mesenteric',
        note: 'Jejunal branch.'
      },
      {
        id: 'jejunal4', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Jejunal branch', abbr: null, parent: 'sma',
        maxDrift: 1,
        pts: [[3, 9, 96], [-11, 12, 87], [-19, 13, 72], [-21, 14, 54]],
        w: [2.4, 1.6], grp: 'mesenteric',
        note: 'Lowest jejunal branch; ileal branches follow below it.'
      },
      {
        id: 'ileal1', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Ileal branch', abbr: null, parent: 'sma',
        maxDrift: 1,
        pts: [[4, 9, 84], [-7, 12, 73], [-13, 14, 56], [-11, 15, 36]],
        w: [2.4, 1.6], grp: 'mesenteric',
        note: 'Ileal branches are shorter than the jejunal ones and have more tiers of arcades before the vasa recta.'
      },
      {
        id: 'ileal2', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Ileal branch', abbr: null, parent: 'sma',
        maxDrift: 1,
        pts: [[4, 9, 74], [-2, 12, 58], [-4, 14, 38], [3, 15, 18]],
        w: [2.4, 1.6], grp: 'mesenteric',
        note: 'Ileal branch.'
      },
      {
        id: 'sma_term', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Terminal superior mesenteric', abbr: null, parent: 'sma',
        maxDrift: 1,
        pts: [[4, 9, 68], [8, 11, 48], [14, 12, 28], [18, 12, 10], [20, 12, -8]],
        w: [3, 2], grp: 'mesenteric',
        note: 'The end of the trunk in the right lower quadrant. Its last ileal branch meets the ileal branch of the ileocolic.'
      },
      /* ---- superior mesenteric: the colic arteries ----
         Middle colic to the transverse colon, right colic to the ascending
         colon, ileocolic to the caecum. Each divides near the bowel and the
         limbs join their neighbours: that chain is the marginal artery. The
         transverse colon hangs forward and low; the ascending and
         descending colon are retroperitoneal, further back. */
      {
        id: 'mid_colic', proc: 'gi', procs: ['gi', 'y90'], side: 'M', key: true, tier: 1,
        name: 'Middle colic artery', abbr: 'MCA', parent: 'sma',
        maxDrift: 1,
        pts: [[1, 4, 133], [2, 12, 128], [2, 19, 118], [2, 22, 110]],
        w: [3.6, 3], grp: 'mesenteric', lp: 0.5, ldir: [0, 1],
        note: 'Leaves the SMA just below the pancreas and runs forward into the transverse mesocolon, where it divides into right and left branches.'
      },
      {
        id: 'mca_right', proc: 'gi', procs: ['gi', 'y90'], side: 'M', tier: 2,
        name: 'Middle colic — right branch', abbr: 'MCA-R', parent: 'mid_colic',
        maxDrift: 1,
        pts: [[2, 22, 110], [6, 26, 96], [14, 26, 90], [24, 24, 94], [32, 16, 102], [35, 9, 108]],
        w: [2.6, 2], grp: 'mesenteric', lp: 0.6, ldir: [1, 0],
        note: 'Runs along the right transverse colon to the hepatic flexure, where it meets the ascending limb of the right colic.'
      },
      {
        id: 'mca_left', proc: 'gi', procs: ['gi', 'y90'], side: 'M', tier: 2,
        name: 'Middle colic — left branch', abbr: 'MCA-L', parent: 'mid_colic',
        maxDrift: 1,
        pts: [[2, 22, 110], [-4, 26, 96], [-12, 26, 90], [-22, 24, 96], [-31, 16, 108], [-36, 8, 120]],
        w: [2.6, 2], grp: 'mesenteric', lp: 0.6, ldir: [-1, 0],
        note: 'Runs along the left transverse colon toward the splenic flexure, where the marginal artery hands over to the inferior mesenteric territory.'
      },
      {
        id: 'marginal_tc', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Marginal artery — transverse colon', abbr: null, parent: 'mca_right',
        maxDrift: 1,
        pts: [[14, 26, 90], [6, 27, 85], [-4, 27, 85], [-12, 26, 90]],
        w: [2, 1.8], grp: 'mesenteric',
        note: 'The arcade along the sagging middle of the transverse colon, joining the two middle colic branches.'
      },
      {
        id: 'right_colic', proc: 'gi', procs: ['gi', 'y90'], side: 'M', key: true, tier: 1,
        name: 'Right colic artery', abbr: 'RCA', parent: 'sma',
        maxDrift: 1,
        pts: [[4, 9, 94], [14, 8, 92], [24, 5, 88], [33, 2, 84]],
        w: [3, 2.6], grp: 'mesenteric', lp: 0.65, ldir: [1, 0],
        note: 'To the ascending colon, dividing near the bowel into ascending and descending limbs. Often absent, or arising from the ileocolic or middle colic. Colonic branches behave like end arteries, which is why embolization here carries a real ischaemic risk.'
      },
      {
        id: 'rc_asc', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Right colic — ascending limb', abbr: null, parent: 'right_colic',
        maxDrift: 1,
        pts: [[33, 2, 84], [35, 2, 94], [36, 5, 104], [35, 9, 108]],
        w: [2.2, 1.8], grp: 'mesenteric',
        note: 'Up the ascending colon to the hepatic flexure, meeting the right branch of the middle colic.'
      },
      {
        id: 'rc_desc', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Right colic — descending limb', abbr: null, parent: 'right_colic',
        maxDrift: 1,
        pts: [[33, 2, 84], [35, 1, 70], [36, 1, 56], [36, 2, 42]],
        w: [2.2, 1.8], grp: 'mesenteric',
        note: 'Down the ascending colon, meeting the colic branch of the ileocolic.'
      },
      {
        id: 'ileocolic', proc: 'gi', procs: ['gi', 'y90'], side: 'M', key: true, tier: 1,
        name: 'Ileocolic artery', abbr: 'ICA', parent: 'sma',
        maxDrift: 1,
        pts: [[4, 9, 68], [12, 9, 52], [22, 9, 30], [30, 9, 8], [34, 9, -8]],
        w: [3.4, 2.8], grp: 'mesenteric', lp: 0.6, ldir: [1, -1],
        note: 'The last colic branch of the SMA, running down to the ileocaecal junction. The caecum is the commonest site for a bleeding angiodysplasia.'
      },
      {
        id: 'ic_colic', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Ileocolic — colic branch', abbr: null, parent: 'ileocolic',
        maxDrift: 1,
        pts: [[34, 9, -8], [36, 5, 8], [36, 3, 24], [36, 2, 42]],
        w: [2.2, 1.8], grp: 'mesenteric',
        note: 'Ascends along the ascending colon to meet the descending limb of the right colic.'
      },
      {
        id: 'ic_cecal_ant', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Anterior caecal artery', abbr: null, parent: 'ileocolic',
        maxDrift: 1,
        pts: [[34, 9, -8], [39, 14, -18], [42, 16, -28], [43, 15, -36]],
        w: [1.8, 1.2], grp: 'mesenteric',
        note: 'Over the front of the caecum.'
      },
      {
        id: 'ic_cecal_post', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Posterior caecal artery', abbr: null, parent: 'ileocolic',
        maxDrift: 1,
        pts: [[34, 9, -8], [39, 4, -18], [42, 2, -28], [43, 2, -36]],
        w: [1.8, 1.2], grp: 'mesenteric',
        note: 'Behind the caecum.'
      },
      {
        id: 'appendicular', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Appendicular artery', abbr: null, parent: 'ileocolic',
        maxDrift: 1,
        pts: [[34, 9, -8], [30, 8, -20], [31, 6, -34], [35, 5, -46]],
        w: [1.4, 1], grp: 'mesenteric',
        note: 'Runs behind the terminal ileum in the mesoappendix. An end artery.'
      },
      {
        id: 'ic_ileal', proc: 'gi', procs: ['gi', 'y90'], side: 'M',
        name: 'Ileocolic — ileal branch', abbr: null, parent: 'ileocolic',
        maxDrift: 1,
        pts: [[34, 9, -8], [28, 11, -14], [22, 12, -12], [20, 12, -8]],
        w: [2, 1.6], grp: 'mesenteric',
        note: 'Runs back along the terminal ileum to meet the end of the SMA trunk.'
      },
      /* ---- inferior mesenteric ---- */
      {
        id: 'ima', proc: 'gi', side: 'M', key: true, tier: 1,
        name: 'Inferior mesenteric artery', abbr: 'IMA', parent: 'aorta',
        maxDrift: 0.8,
        pts: [[-6, -16, 76], [-12, -10, 68], [-18, -6, 56], [-22, -4, 42]],
        w: [4.5, 3.4], grp: 'mesenteric', lp: 0.45, ldir: [-1, -1],
        note: 'Arises from the left anterolateral aorta at about L3 and supplies from the distal transverse colon to the upper rectum. Small, and easy to pass on an aortogram.'
      },
      {
        id: 'left_colic', proc: 'gi', side: 'M', key: true, tier: 1,
        name: 'Left colic artery', abbr: 'LCA', parent: 'ima',
        maxDrift: 1,
        pts: [[-18, -6, 56], [-26, -4, 64], [-34, -4, 72], [-40, -3, 78]],
        w: [3, 2.4], grp: 'mesenteric', lp: 0.6, ldir: [-1, 1],
        note: 'Runs left to the descending colon and divides into ascending and descending limbs.'
      },
      {
        id: 'marginal', proc: 'gi', side: 'M', key: true, tier: 1,
        name: 'Marginal artery of Drummond', abbr: 'MARG', parent: 'left_colic',
        maxDrift: 1,
        pts: [[-40, -3, 78], [-41, -3, 96], [-41, -1, 112], [-39, 3, 124], [-36, 8, 121]],
        w: [2.2, 1.8], grp: 'mesenteric', lp: 0.5, ldir: [-1, 1], danger: true,
        note: 'The ascending limb of the left colic, running up the descending colon to the splenic flexure to meet the left branch of the middle colic. The marginal artery links the two mesenteric territories along the whole colon: it keeps the colon alive, and it is also how a bleeding point refills from the other side.'
      },
      {
        id: 'lc_desc', proc: 'gi', side: 'M',
        name: 'Left colic — descending limb', abbr: null, parent: 'left_colic',
        maxDrift: 1,
        pts: [[-40, -3, 78], [-42, -4, 60], [-42, -4, 40], [-39, -3, 16]],
        w: [2, 1.6], grp: 'mesenteric',
        note: 'Down the descending colon to meet the first sigmoid artery.'
      },
      {
        id: 'sigmoid', proc: 'gi', side: 'M', key: true, tier: 1,
        name: 'Sigmoid artery', abbr: 'SIG', parent: 'ima',
        maxDrift: 1,
        pts: [[-22, -4, 42], [-30, -4, 30], [-38, -3, 18], [-41, -3, 8]],
        w: [2.8, 2], grp: 'mesenteric', lp: 0.65, ldir: [-1, -1],
        note: 'The first of two to four sigmoid arteries. Diverticula are commonest in the sigmoid, though the ones that bleed briskly are disproportionately right-sided.'
      },
      {
        id: 'sigmoid2', proc: 'gi', side: 'M',
        name: 'Sigmoid artery', abbr: null, parent: 'ima',
        maxDrift: 1,
        pts: [[-22, -4, 40], [-26, -2, 22], [-30, 4, 2], [-32, 8, -16]],
        w: [2.4, 1.8], grp: 'mesenteric',
        note: 'To the mid sigmoid loop.'
      },
      {
        id: 'sigmoid3', proc: 'gi', side: 'M',
        name: 'Sigmoid artery', abbr: null, parent: 'ima',
        maxDrift: 1,
        pts: [[-21, -5, 36], [-20, 0, 14], [-18, 8, -12], [-16, 12, -36]],
        w: [2.2, 1.6], grp: 'mesenteric',
        note: 'To the distal sigmoid. Its junction with the superior rectal territory is a recognised watershed.'
      },
      {
        id: 'marginal_sig', proc: 'gi', side: 'M',
        name: 'Marginal artery — sigmoid', abbr: null, parent: 'sigmoid',
        maxDrift: 1,
        pts: [[-41, -3, 8], [-40, 1, -10], [-34, 7, -22], [-24, 11, -34], [-14, 12, -44], [-8, 0, -50], [-4.5, -23, -52]],
        w: [1.8, 1.6], grp: 'mesenteric',
        note: 'The arcade along the sigmoid colon linking the sigmoid arteries down to the superior rectal.'
      },
      {
        id: 'sup_rectal', proc: 'gi', side: 'M',
        name: 'Superior rectal artery', abbr: 'SRA', parent: 'ima',
        maxDrift: 0.8,
        pts: [[-22, -4, 42], [-18, -10, 20], [-14, -16, 0], [-10, -20, -18], [-6, -22, -40], [-3, -24, -62]],
        w: [2.8, 2.2], grp: 'mesenteric',
        note: 'The terminal inferior mesenteric. It crosses the left common iliac vessels and descends behind the sigmoid into the pelvis, where it divides on the back of the rectum.'
      },
      {
        id: 'sup_rectal_r', proc: 'gi', side: 'M',
        name: 'Superior rectal — right branch', abbr: null, parent: 'sup_rectal',
        maxDrift: 1,
        pts: [[-3, -24, -62], [3, -24, -78], [7, -22, -96]],
        w: [2, 1.4], grp: 'mesenteric',
        note: 'Down the right side of the upper rectum.'
      },
      {
        id: 'sup_rectal_l', proc: 'gi', side: 'M',
        name: 'Superior rectal — left branch', abbr: null, parent: 'sup_rectal',
        maxDrift: 1,
        pts: [[-3, -24, -62], [-8, -24, -78], [-10, -22, -96]],
        w: [2, 1.4], grp: 'mesenteric',
        note: 'Down the left side of the upper rectum.'
      }
    ];
  }


  /* ---------- the hepatic arteries, for radioembolization ----------

     Shares the celiac tree with the GI case (procs: ['gi', 'y90']) and adds
     the intrahepatic branches and the extrahepatic vessels that put spheres
     where they should not go: the gastroduodenal and right gastric to the
     bowel, the cystic to the gallbladder, the falciform to the abdominal wall.

     `variants` is the hepatic arterial anatomy:
       1  conventional: right and left hepatic from the proper hepatic
       2  replaced right hepatic from the superior mesenteric
       3  replaced left hepatic from the left gastric
     A variant re-roots the lobar branches onto the replaced trunk, the way
     setOrigin re-roots the prostatic artery. */

  function hepaticTree() {
    return [
      {
        id: 'rha', proc: 'y90', side: 'M', key: true, tier: 1, variants: [1, 3],
        name: 'Right hepatic artery', abbr: 'RHA', parent: 'phepatic',
        maxDrift: 0.8,
        pts: [[32, 9, 198], [40, 6, 206], [48, 3, 212], [54, 2, 216]],
        w: [3.6, 3.2], grp: 'hepatic', lp: 0.5, ldir: [1, 1],
        note: 'The usual right hepatic, from the proper hepatic at the porta. It divides into anterior (segments 5 and 8) and posterior (6 and 7) sectoral branches. The lobar treatment position for a right-lobe tumour.'
      },
      {
        id: 'rha_repl', proc: 'y90', side: 'M', key: true, tier: 1, variants: [2],
        name: 'Replaced right hepatic artery', abbr: 'rRHA', parent: 'sma',
        maxDrift: 0.8,
        pts: [[-1, -3, 146], [8, -7, 160], [20, -7, 180], [34, -3, 200], [46, 0, 210], [54, 2, 216]],
        w: [4, 3.4], grp: 'hepatic', lp: 0.5, ldir: [1, 0],
        note: 'A right hepatic arising from the superior mesenteric instead, in roughly one patient in ten. It runs up behind the pancreatic head and the portal vein. A celiac run alone will miss the right lobe, and any tumour in it.'
      },
      {
        id: 'rha_ant', proc: 'y90', side: 'M', tier: 2,
        name: 'Right hepatic — anterior sector', abbr: 'RA', parent: 'rha',
        maxDrift: 0.8,
        pts: [[54, 2, 216], [62, 10, 228], [68, 16, 246], [68, 14, 270], [64, 10, 292]],
        w: [2.8, 2], grp: 'hepatic', lp: 0.6, ldir: [1, 1],
        note: 'Anterior sectoral branch to segments 5 and 8. It feeds the tumour in this case, so a segmental position here treats it while sparing the rest of the lobe.'
      },
      {
        id: 'seg5', proc: 'y90', side: 'M',
        name: 'Segment 5 branch', abbr: null, parent: 'rha_ant',
        maxDrift: 0.8,
        pts: [[62, 10, 228], [68, 18, 214], [72, 22, 196], [74, 22, 182]],
        w: [2, 1.4], grp: 'hepatic',
        note: 'Inferior branch of the anterior sector, near the gallbladder fossa.'
      },
      {
        id: 'rha_post', proc: 'y90', side: 'M', tier: 2,
        name: 'Right hepatic — posterior sector', abbr: 'RP', parent: 'rha',
        maxDrift: 0.8,
        pts: [[54, 2, 216], [64, -6, 222], [74, -14, 232], [80, -20, 250], [80, -22, 272]],
        w: [2.8, 2], grp: 'hepatic', lp: 0.6, ldir: [1, -1],
        note: 'Posterior sectoral branch to segments 6 and 7, the back of the right lobe.'
      },
      {
        id: 'seg6', proc: 'y90', side: 'M',
        name: 'Segment 6 branch', abbr: null, parent: 'rha_post',
        maxDrift: 0.8,
        pts: [[74, -14, 232], [82, -16, 214], [86, -14, 194], [86, -12, 176]],
        w: [2, 1.4], grp: 'hepatic',
        note: 'Inferior branch of the posterior sector.'
      },
      {
        id: 'cystic', proc: 'y90', side: 'M', key: true, tier: 1,
        name: 'Cystic artery', abbr: 'CYST', parent: 'rha',
        maxDrift: 0.8,
        pts: [[53, 2, 215], [52, 10, 204], [50, 18, 190], [50, 24, 178]],
        w: [1.6, 1.2], grp: 'hepatic', lp: 0.6, ldir: [1, -1], danger: true,
        note: 'Usually from the right hepatic, running forward and down to the gallbladder. Spheres here risk radiation cholecystitis. Protecting it is feasible but not routine; a position beyond its origin avoids it.'
      },
      {
        id: 'lha', proc: 'y90', side: 'M', key: true, tier: 1, variants: [1, 2],
        name: 'Left hepatic artery', abbr: 'LHA', parent: 'phepatic',
        maxDrift: 0.8,
        pts: [[32, 9, 198], [26, 14, 208], [18, 18, 216], [10, 20, 222]],
        w: [3, 2.6], grp: 'hepatic', lp: 0.5, ldir: [-1, 1],
        note: 'The usual left hepatic, from the proper hepatic, to segments 2, 3 and usually 4.'
      },
      {
        id: 'lha_repl', proc: 'y90', side: 'M', key: true, tier: 1, variants: [3],
        name: 'Replaced left hepatic artery', abbr: 'rLHA', parent: 'lgastric',
        maxDrift: 0.8,
        pts: [[-13, 7, 210], [-6, 12, 218], [2, 16, 222], [10, 20, 222]],
        w: [3, 2.6], grp: 'hepatic', lp: 0.5, ldir: [-1, 1],
        note: 'A left hepatic arising from the left gastric instead, running through the fissure for the ligamentum venosum. Treating the left lobe through it means the catheter is in a gastric vessel, so the position has to be well beyond the gastric branches.'
      },
      {
        id: 'lha_lat', proc: 'y90', side: 'M', tier: 2,
        name: 'Left hepatic — lateral segments', abbr: null, parent: 'lha',
        maxDrift: 0.8,
        pts: [[10, 20, 222], [0, 26, 230], [-12, 30, 238], [-24, 30, 246]],
        w: [2.4, 1.8], grp: 'hepatic', lp: 0.6, ldir: [-1, 1],
        note: 'To segments 2 and 3, the left lateral section lying in front of the stomach.'
      },
      {
        id: 'seg3', proc: 'y90', side: 'M',
        name: 'Segment 3 branch', abbr: null, parent: 'lha_lat',
        maxDrift: 0.8,
        pts: [[0, 26, 230], [-8, 34, 226], [-18, 36, 220]],
        w: [1.8, 1.3], grp: 'hepatic',
        note: 'Anterior-inferior branch of the lateral section.'
      },
      {
        id: 'mha', proc: 'y90', side: 'M', tier: 2,
        name: 'Middle hepatic artery', abbr: 'MHA', parent: 'lha',
        maxDrift: 0.8,
        pts: [[10, 20, 222], [18, 26, 230], [24, 30, 240], [26, 30, 254]],
        w: [2.2, 1.8], grp: 'hepatic', lp: 0.6, ldir: [1, 1],
        note: 'To segment 4. It arises from the left or the right hepatic, and the falciform artery often leaves it.'
      },
      {
        id: 'falciform', proc: 'y90', side: 'M', key: true, tier: 1,
        name: 'Falciform artery', abbr: 'FALC', parent: 'mha',
        maxDrift: 0.8,
        pts: [[24, 30, 240], [20, 38, 232], [14, 46, 218], [8, 50, 200], [4, 52, 180]],
        w: [1.2, 0.9], grp: 'hepatic', lp: 0.6, ldir: [-1, 1], danger: true,
        note: 'Runs forward in the falciform ligament to the anterior abdominal wall toward the umbilicus. A nontarget route for spheres to the abdominal wall.'
      },
      {
        id: 'rgastric', proc: 'y90', side: 'M', key: true, tier: 1,
        name: 'Right gastric artery', abbr: 'RGA', parent: 'phepatic',
        maxDrift: 0.8,
        pts: [[24, 7, 190], [16, 12, 196], [6, 16, 200], [-6, 18, 204], [-17, 10, 214]],
        w: [1.6, 1.2], grp: 'hepatic', lp: 0.55, ldir: [-1, 1], danger: true,
        note: 'Small and variable in origin: proper, common or left hepatic. It runs left along the lesser curve to meet the left gastric, and spheres in it cause gastric ulceration. A magnified common hepatic run is what finds its origin.'
      }
    ];
  }


  /* ---------- the pulmonary arteries, for pulmonary embolism ----------

     A separate tree reached through the right heart, with the main
     pulmonary artery as its own root: hanging it off the aorta would let
     the build snap its origin onto the aortic arch. Clot is drawn two ways, as a real pulmonary angiogram shows it:
       - a filling defect: a `clot` segment inside the artery, rendered with
         the same negative contrast as unopacified caval inflow, so the lumen
         shows a rim of contrast around an unfilled core;
       - a cut-off: branches marked `occluded` for a pattern do not fill at
         all, and nothing beyond them does either.

     `variants` is the clot pattern:
       1  saddle embolus with posterior basal cut-offs
       2  bilateral lower lobe emboli
       3  occlusive right main embolus, middle and lower lobes cut off
       4  after thrombectomy: patent */

  function pulmonaryTree() {
    return [
      {
        id: 'pa_main', proc: 'pe', side: 'M', key: true, tier: 1,
        name: 'Main pulmonary artery', abbr: 'MPA', parent: null,
        maxDrift: 0.8,
        pts: [[-6, 26, 410], [-8, 18, 425], [-6, 8, 440]],
        w: [28, 26], grp: 'pulmonary', lp: 0.4, ldir: [-1, 1],
        note: 'From the pulmonary valve up, back and to the left, dividing under the aortic arch. The pigtail for pressures and the first run sits here.'
      },
      {
        id: 'rpa', proc: 'pe', side: 'M', key: true, tier: 1,
        name: 'Right pulmonary artery', abbr: 'RPA', parent: 'pa_main',
        maxDrift: 0.8,
        pts: [[-6, 8, 440], [6, 6, 441], [18, 4, 440], [26, 2, 436]],
        w: [22, 20], grp: 'pulmonary', lp: 0.5, ldir: [1, 1],
        note: 'Runs right behind the ascending aorta and superior vena cava to the right hilum. Longer and more horizontal than the left.'
      },
      {
        id: 'r_truncus', proc: 'pe', side: 'M', tier: 2,
        name: 'Right upper lobe trunk', abbr: 'RUL', parent: 'rpa',
        maxDrift: 0.8,
        pts: [[20, 4, 439], [26, 6, 456], [30, 6, 472]],
        w: [12, 10], grp: 'pulmonary', lp: 0.6, ldir: [1, 1],
        note: 'The truncus anterior: the first branch of the right pulmonary artery, to the right upper lobe.'
      },
      {
        id: 'r_apical', proc: 'pe', side: 'M',
        name: 'Right upper lobe \u2014 apical segment', abbr: null, parent: 'r_truncus',
        maxDrift: 0.8,
        pts: [[30, 6, 472], [32, 2, 500], [34, -4, 530], [35, -8, 556]],
        w: [7, 5], grp: 'pulmonary',
        note: 'To the apex.'
      },
      {
        id: 'r_ant_seg', proc: 'pe', side: 'M',
        name: 'Right upper lobe \u2014 anterior segment', abbr: null, parent: 'r_truncus',
        maxDrift: 0.8,
        pts: [[30, 6, 472], [42, 18, 478], [54, 28, 476]],
        w: [7, 5], grp: 'pulmonary',
        note: 'Forward and lateral.'
      },
      {
        id: 'r_post_seg', proc: 'pe', side: 'M',
        name: 'Right upper lobe \u2014 posterior segment', abbr: null, parent: 'r_truncus',
        maxDrift: 0.8,
        pts: [[30, 6, 472], [42, -12, 486], [52, -24, 494]],
        w: [6, 4.5], grp: 'pulmonary',
        note: 'Back and lateral.'
      },
      {
        id: 'r_interlobar', proc: 'pe', side: 'M', key: true, tier: 1,
        name: 'Right interlobar artery', abbr: 'RIA', parent: 'rpa',
        maxDrift: 0.8,
        pts: [[26, 2, 436], [32, 0, 420], [36, -2, 402]],
        w: [18, 15], grp: 'pulmonary', lp: 0.55, ldir: [1, -1],
        note: 'The continuation of the right pulmonary artery after the upper lobe trunk, running down between the lobes to the middle and lower lobes.'
      },
      {
        id: 'r_middle', proc: 'pe', side: 'M', tier: 2, occluded: [3],
        name: 'Right middle lobe artery', abbr: 'RML', parent: 'r_interlobar',
        maxDrift: 0.8,
        pts: [[34, 0, 412], [44, 16, 404], [54, 28, 396], [58, 34, 388]],
        w: [8, 6], grp: 'pulmonary', lp: 0.6, ldir: [1, 1],
        note: 'Forward from the interlobar artery to the middle lobe.'
      },
      {
        id: 'r_lower', proc: 'pe', side: 'M', tier: 2, occluded: [3],
        name: 'Right lower lobe artery', abbr: 'RLL', parent: 'r_interlobar',
        maxDrift: 0.8,
        pts: [[36, -2, 402], [40, -4, 380], [42, -6, 362]],
        w: [14, 12], grp: 'pulmonary', lp: 0.55, ldir: [1, -1],
        note: 'The lower lobe trunk, dividing into four basal segmental arteries.'
      },
      {
        id: 'r_sup_seg', proc: 'pe', side: 'M', occluded: [1],
        name: 'Right lower lobe \u2014 superior segment', abbr: null, parent: 'r_lower',
        maxDrift: 0.8,
        pts: [[38, -3, 392], [46, -24, 396], [52, -40, 398]],
        w: [7, 5], grp: 'pulmonary',
        note: 'Straight back to the superior segment of the lower lobe.'
      },
      {
        id: 'r_basal_ant', proc: 'pe', side: 'M',
        name: 'Right anterior basal artery', abbr: null, parent: 'r_lower',
        maxDrift: 0.8,
        pts: [[42, -6, 362], [52, 12, 340], [58, 22, 322]],
        w: [7, 5], grp: 'pulmonary',
        note: 'Anterior basal segment.'
      },
      {
        id: 'r_basal_lat', proc: 'pe', side: 'M', occluded: [2],
        name: 'Right lateral basal artery', abbr: null, parent: 'r_lower',
        maxDrift: 0.8,
        pts: [[42, -6, 362], [58, -4, 338], [66, -8, 318]],
        w: [7, 5], grp: 'pulmonary',
        note: 'Lateral basal segment.'
      },
      {
        id: 'r_basal_post', proc: 'pe', side: 'M', occluded: [1, 2],
        name: 'Right posterior basal artery', abbr: null, parent: 'r_lower',
        maxDrift: 0.8,
        pts: [[42, -6, 362], [48, -28, 338], [50, -44, 318]],
        w: [7, 5], grp: 'pulmonary',
        note: 'Posterior basal segment, the most dependent part of the lung.'
      },
      {
        id: 'r_basal_med', proc: 'pe', side: 'M',
        name: 'Right medial basal artery', abbr: null, parent: 'r_lower',
        maxDrift: 0.8,
        pts: [[42, -6, 362], [34, 0, 340], [28, 2, 324]],
        w: [6, 4], grp: 'pulmonary',
        note: 'Medial basal segment, next to the heart.'
      },
      {
        id: 'lpa', proc: 'pe', side: 'M', key: true, tier: 1,
        name: 'Left pulmonary artery', abbr: 'LPA', parent: 'pa_main',
        maxDrift: 0.8,
        pts: [[-6, 8, 440], [-13, 2, 448], [-20, -7, 450], [-25, -13, 446]],
        w: [21, 19], grp: 'pulmonary', lp: 0.5, ldir: [-1, 1],
        note: 'Arches back over the left main bronchus, shorter and higher than the right.'
      },
      {
        id: 'l_apicopost', proc: 'pe', side: 'M',
        name: 'Left upper lobe \u2014 apicoposterior', abbr: null, parent: 'lpa',
        maxDrift: 0.8,
        pts: [[-21, -8, 450], [-28, -8, 478], [-32, -14, 510], [-35, -18, 540]],
        w: [8, 6], grp: 'pulmonary',
        note: 'Up from the arch to the apex.'
      },
      {
        id: 'l_ant_seg', proc: 'pe', side: 'M',
        name: 'Left upper lobe \u2014 anterior segment', abbr: null, parent: 'lpa',
        maxDrift: 0.8,
        pts: [[-18, -5, 450], [-32, 10, 462], [-46, 24, 464]],
        w: [7, 5], grp: 'pulmonary',
        note: 'Forward from the arch.'
      },
      {
        id: 'l_lingular', proc: 'pe', side: 'M', tier: 2,
        name: 'Lingular artery', abbr: 'LING', parent: 'lpa',
        maxDrift: 0.8,
        pts: [[-24, -12, 447], [-38, 4, 424], [-50, 20, 406], [-56, 28, 392]],
        w: [8, 6], grp: 'pulmonary', lp: 0.6, ldir: [-1, 1],
        note: 'Forward and down to the lingula, the left lung\u2019s counterpart to the middle lobe.'
      },
      {
        id: 'l_lower', proc: 'pe', side: 'M', key: true, tier: 1,
        name: 'Left lower lobe artery', abbr: 'LLL', parent: 'lpa',
        maxDrift: 0.8,
        pts: [[-25, -13, 446], [-33, -19, 424], [-38, -20, 395], [-40, -16, 370]],
        w: [15, 13], grp: 'pulmonary', lp: 0.55, ldir: [-1, -1],
        note: 'The descending continuation of the left pulmonary artery behind the left main bronchus, to the four basal segments.'
      },
      {
        id: 'l_sup_seg', proc: 'pe', side: 'M',
        name: 'Left lower lobe \u2014 superior segment', abbr: null, parent: 'l_lower',
        maxDrift: 0.8,
        pts: [[-37, -20, 415], [-44, -36, 414], [-48, -48, 410]],
        w: [7, 5], grp: 'pulmonary',
        note: 'Straight back to the superior segment.'
      },
      {
        id: 'l_basal_antmed', proc: 'pe', side: 'M',
        name: 'Left anteromedial basal artery', abbr: null, parent: 'l_lower',
        maxDrift: 0.8,
        pts: [[-40, -16, 370], [-46, 6, 346], [-50, 18, 326]],
        w: [7, 5], grp: 'pulmonary',
        note: 'Anteromedial basal segment.'
      },
      {
        id: 'l_basal_lat', proc: 'pe', side: 'M', occluded: [2],
        name: 'Left lateral basal artery', abbr: null, parent: 'l_lower',
        maxDrift: 0.8,
        pts: [[-40, -16, 370], [-56, -14, 344], [-62, -16, 322]],
        w: [7, 5], grp: 'pulmonary',
        note: 'Lateral basal segment.'
      },
      {
        id: 'l_basal_post', proc: 'pe', side: 'M', occluded: [1, 2],
        name: 'Left posterior basal artery', abbr: null, parent: 'l_lower',
        maxDrift: 0.8,
        pts: [[-40, -16, 370], [-44, -36, 344], [-46, -48, 324]],
        w: [7, 5], grp: 'pulmonary',
        note: 'Posterior basal segment.'
      },
      {
        id: 'clot_saddle_r', proc: 'pe', side: 'M', key: true, tier: 1, inflow: true, clot: true, variants: [1],
        name: 'Saddle embolus \u2014 right limb', abbr: 'CLOT', parent: 'rpa',
        maxDrift: 0.3,
        pts: [[-4, 8, 440], [6, 6, 441], [16, 4, 440]],
        w: [16, 14], grp: 'pulmonary', lp: 0.5, ldir: [1, 1], danger: true,
        note: 'Thrombus astride the bifurcation, extending into the right pulmonary artery. A filling defect with a rim of contrast around it.'
      },
      {
        id: 'clot_saddle_l', proc: 'pe', side: 'M', inflow: true, clot: true, variants: [1],
        name: 'Saddle embolus \u2014 left limb', abbr: null, parent: 'lpa',
        maxDrift: 0.3,
        pts: [[-8, 7, 442], [-13, 2, 448], [-19, -6, 450]],
        w: [15, 13], grp: 'pulmonary',
        note: 'The left limb of the saddle embolus.'
      },
      {
        id: 'clot_rll', proc: 'pe', side: 'M', key: true, tier: 1, inflow: true, clot: true, variants: [2],
        name: 'Right lower lobe thrombus', abbr: 'CLOT', parent: 'r_lower',
        maxDrift: 0.3,
        pts: [[36, -2, 402], [40, -4, 382], [42, -6, 366]],
        w: [11, 10], grp: 'pulmonary', lp: 0.5, ldir: [1, -1], danger: true,
        note: 'Thrombus in the right lower lobe artery, with basal segments cut off beyond it.'
      },
      {
        id: 'clot_lll', proc: 'pe', side: 'M', key: true, tier: 1, inflow: true, clot: true, variants: [2],
        name: 'Left lower lobe thrombus', abbr: 'CLOT', parent: 'l_lower',
        maxDrift: 0.3,
        pts: [[-34, -19, 420], [-38, -20, 398], [-39, -18, 378]],
        w: [12, 10], grp: 'pulmonary', lp: 0.5, ldir: [-1, -1], danger: true,
        note: 'Thrombus in the left lower lobe artery.'
      },
      {
        id: 'clot_rmain', proc: 'pe', side: 'M', key: true, tier: 1, inflow: true, clot: true, variants: [3],
        name: 'Right main thrombus', abbr: 'CLOT', parent: 'rpa',
        maxDrift: 0.3,
        pts: [[6, 6, 441], [18, 4, 440], [26, 2, 436]],
        w: [17, 15], grp: 'pulmonary', lp: 0.5, ldir: [1, 1], danger: true,
        note: 'Occlusive thrombus in the right pulmonary artery: the middle and lower lobes beyond it do not fill.'
      },
      {
        id: 'clot_rint', proc: 'pe', side: 'M', inflow: true, clot: true, variants: [3],
        name: 'Right interlobar thrombus', abbr: null, parent: 'r_interlobar',
        maxDrift: 0.3,
        pts: [[26, 2, 436], [32, 0, 420], [35, -2, 406]],
        w: [15, 13], grp: 'pulmonary',
        note: 'The thrombus continues down the interlobar artery.'
      }
    ];
  }

  /* ---------- the inferior vena cava and its tributaries ----------

     The first venous tree in the model, and it behaves differently from the
     arteries in two ways that matter.

     Flow runs the other way. A cavogram is injected low, through the iliac
     veins, and the column travels cranially, so the tree is authored with
     the iliac veins as the root and the cava as their child.

     The renal veins do not fill. They deliver UNOPACIFIED blood into an
     opacified cava, which is what produces the inflow defect you land the
     filter below. They are marked `inflow`, and the renderer gives them a
     negative contribution: outside the cava that clamps to nothing, and
     inside it, it reads as the lucency a real cavogram shows.

     `variants` lists which caval variant a vessel belongs to. A vessel
     without the field is present in all of them.
       1  standard, preaortic left renal vein
       2  retroaortic left renal vein, entering lower
       3  circumaortic left renal vein, two limbs
       4  accessory right renal vein, entering lower still
       5  duplicated inferior vena cava
  */

  function venousTree() {
    var CONF = [7, -16, 0];      /* the iliocaval confluence, right of midline */
    return [
      /* ---- inflow: the iliac veins ---- */
      {
        id: 'r_civ', proc: 'ivc', side: 'M', key: true, tier: 1,
        name: 'Right common iliac vein', abbr: 'R-CIV', parent: null,
        maxDrift: 0.8,
        pts: [[40, -34, -58], [28, -27, -38], [16, -20, -18], CONF],
        w: [14, 15], grp: 'cava', lp: 0.5, ldir: [1, -1],
        note: 'Ascends almost vertically to the confluence, behind and medial to its artery.'
      },
      {
        id: 'l_civ', proc: 'ivc', side: 'M', key: true, tier: 1,
        name: 'Left common iliac vein', abbr: 'L-CIV', parent: null,
        maxDrift: 0.8,
        pts: [[-40, -34, -58], [-28, -31, -36], [-12, -30, -16], [-2, -26, -6], CONF],
        w: [14, 15], grp: 'cava', lp: 0.45, ldir: [-1, -1], danger: true,
        note: 'Crosses the midline to reach the confluence, passing behind the right common iliac artery. Compression at that crossing is May-Thurner.'
      },

      /* ---- the cava, in the three segments a filter case cares about ---- */
      {
        id: 'ivc_infra', proc: 'ivc', key: true, tier: 1, side: 'M',
        name: 'Infrarenal inferior vena cava', abbr: 'IVC', parent: 'r_civ',
        maxDrift: 0.6,
        pts: [CONF, [8, -15, 38], [8, -14, 76], [8, -14, 112]],
        w: [22, 23], grp: 'cava', lp: 0.55, ldir: [1, 0],
        note: 'The landing zone. Diameter here decides whether a standard filter is suitable, and the lowest renal vein decides how high it can sit.'
      },
      {
        id: 'ivc_renal', proc: 'ivc', tier: 2, side: 'M',
        name: 'Renal segment of the cava', abbr: null, parent: 'ivc_infra',
        maxDrift: 0.5,
        pts: [[8, -14, 112], [8, -13, 126], [8, -13, 142]],
        w: [23, 25], grp: 'cava',
        note: 'Where the renal veins enter. The washout they produce is the landmark the filter is positioned against.'
      },
      {
        id: 'ivc_supra', proc: 'ivc', tier: 2, side: 'M',
        name: 'Suprarenal inferior vena cava', abbr: null, parent: 'ivc_renal',
        maxDrift: 0.5,
        pts: [[8, -13, 142], [9, -12, 176], [11, -10, 208], [13, -8, 236]],
        w: [25, 26], grp: 'cava',
        note: 'Runs up to the diaphragm and the right atrium. A suprarenal filter sits here, and it is a deliberate decision rather than a slip.'
      },

      /* ---- the renal veins: inflow, not outflow ---- */
      {
        id: 'r_renalv', proc: 'ivc', side: 'M', key: true, tier: 1, inflow: true,
        name: 'Right renal vein', abbr: 'R-RV', parent: 'ivc_renal',
        maxDrift: 0.6,
        pts: [[8, -14, 118], [26, -17, 117], [42, -20, 116], [56, -22, 115]],
        w: [11, 10], grp: 'renal', lp: 0.6, ldir: [1, 0],
        note: 'Short and nearly transverse. Usually the lower of the two, and therefore usually the one that sets the filter level.'
      },
      {
        id: 'l_renalv', proc: 'ivc', side: 'M', key: true, tier: 1, inflow: true,
        variants: [1, 4, 5],
        name: 'Left renal vein', abbr: 'L-RV', parent: 'ivc_renal',
        maxDrift: 0.6,
        pts: [[8, -13, 130], [-4, -8, 131], [-20, -9, 132], [-38, -15, 132], [-56, -20, 131]],
        w: [12, 10], grp: 'renal', lp: 0.55, ldir: [-1, 0],
        note: 'Long, and crosses the midline anterior to the aorta beneath the superior mesenteric artery. Normally enters slightly above the right.'
      },
      {
        id: 'l_renalv_retro', proc: 'ivc', side: 'M', key: true, tier: 1, inflow: true,
        variants: [2],
        name: 'Left renal vein \u2014 retroaortic', abbr: 'L-RV', parent: 'ivc_infra',
        maxDrift: 0.6,
        pts: [[8, -15, 104], [-4, -24, 105], [-20, -30, 107], [-38, -24, 112], [-56, -20, 120]],
        w: [12, 10], grp: 'renal', lp: 0.55, ldir: [-1, 1], danger: true,
        note: 'Passes behind the aorta instead of in front of it, and enters the cava one to two vertebral levels lower than normal. It moves the landing zone down, and it is easy to miss on a cavogram that is coned too high.'
      },
      {
        id: 'l_renalv_circ_ant', proc: 'ivc', side: 'M', tier: 2, inflow: true,
        variants: [3],
        name: 'Circumaortic left renal vein \u2014 anterior limb', abbr: 'L-RV-A', parent: 'ivc_renal',
        maxDrift: 0.6,
        pts: [[8, -13, 130], [-6, -8, 131], [-24, -10, 132], [-44, -16, 130]],
        w: [10, 8], grp: 'renal', lp: 0.5, ldir: [-1, 0],
        note: 'The anterior limb runs in front of the aorta at the usual level.'
      },
      {
        id: 'l_renalv_circ_post', proc: 'ivc', side: 'M', key: true, tier: 1, inflow: true,
        variants: [3],
        name: 'Circumaortic left renal vein \u2014 posterior limb', abbr: 'L-RV-P', parent: 'ivc_infra',
        maxDrift: 0.6,
        pts: [[8, -15, 107], [-6, -25, 108], [-24, -30, 112], [-44, -22, 122]],
        w: [9, 8], grp: 'renal', lp: 0.5, ldir: [-1, 1], danger: true,
        note: 'The posterior limb passes behind the aorta and enters lower. With a collar, it is this limb that sets the filter level, not the obvious anterior one.'
      },
      {
        id: 'r_renalv_acc', proc: 'ivc', side: 'M', key: true, tier: 1, inflow: true,
        variants: [4],
        name: 'Accessory right renal vein', abbr: 'ACC-RV', parent: 'ivc_infra',
        maxDrift: 0.6,
        pts: [[8, -15, 97], [26, -18, 96], [42, -21, 96], [56, -23, 97]],
        w: [8, 7], grp: 'renal', lp: 0.6, ldir: [1, 1], danger: true,
        note: 'An extra right renal vein entering below the main one. Accessory renal veins are present in something like a tenth of people, and they are the reason the filter goes below the LOWEST vein rather than below the obvious one.'
      },

      /* ---- duplicated cava ---- */
      {
        id: 'ivc_dup', proc: 'ivc', side: 'M', key: true, tier: 1,
        variants: [5],
        name: 'Duplicated inferior vena cava \u2014 left limb', abbr: 'DUP-IVC', parent: 'l_civ',
        maxDrift: 0.6,
        pts: [[-2, -26, -6], [-14, -24, 28], [-18, -22, 70], [-18, -19, 108], [-12, -15, 128]],
        w: [15, 13], grp: 'cava', lp: 0.5, ldir: [-1, 0], danger: true,
        note: 'A left-sided cava ascending beside the aorta to join the left renal vein. One filter in the right cava leaves this limb an open route to the lungs.'
      },

      /* ---- the other tributaries, all of them inflow ---- */
      {
        id: 'r_gonadal', proc: 'ivc', side: 'M', inflow: true,
        name: 'Right gonadal vein', abbr: null, parent: 'ivc_infra',
        maxDrift: 0.6,
        pts: [[8, -15, 88], [18, -16, 70], [26, -17, 40], [30, -18, 10]],
        w: [4.5, 3], grp: 'renal',
        note: 'Drains straight into the cava on the right, below the renal vein.'
      },
      {
        id: 'l_gonadal', proc: 'ivc', side: 'M', inflow: true,
        variants: [1, 4, 5],
        name: 'Left gonadal vein', abbr: null, parent: 'l_renalv',
        maxDrift: 0.6,
        pts: [[-34, -14, 132], [-34, -16, 100], [-32, -18, 60], [-30, -19, 14]],
        w: [4.5, 3], grp: 'renal',
        note: 'Drains into the left renal vein rather than the cava, which is why left varicocele embolization starts there.'
      },
      {
        id: 'hepaticv', proc: 'ivc', side: 'M', inflow: true, tier: 2,
        name: 'Hepatic veins', abbr: 'HV', parent: 'ivc_supra',
        maxDrift: 0.6,
        pts: [[11, -10, 212], [24, -6, 214], [40, -2, 212]],
        w: [11, 9], grp: 'renal', lp: 0.6, ldir: [1, 0],
        note: 'Enter the cava just below the diaphragm. Their washout marks the top of the usable cava.'
      },
      {
        id: 'lumbar1', proc: 'ivc', side: 'M', inflow: true,
        name: 'Lumbar vein', abbr: null, parent: 'ivc_infra',
        maxDrift: 0.5,
        pts: [[8, -17, 60], [0, -26, 58], [-10, -32, 56]],
        w: [4, 3], grp: 'renal',
        note: 'Posterior tributary. Lumbar veins are the collateral route that keeps a leg draining after the cava occludes.'
      },
      {
        id: 'lumbar2', proc: 'ivc', side: 'M', inflow: true,
        name: 'Lumbar vein', abbr: null, parent: 'ivc_infra',
        maxDrift: 0.5,
        pts: [[8, -17, 28], [0, -26, 26], [-10, -32, 24]],
        w: [4, 3], grp: 'renal'
      }
    ];
  }

  /* ---------- the targets: what takes the blush, and the organ outline
     it sits in. One list each, tagged by procedure. ---------- */

  var FIBROIDS = [
    { id: 'f1', proc: 'uae', c: [17, -14, -88],  r: 23, supply: ['R'], kind: 'Intramural',  note: 'Dominant intramural fibroid, right lateral wall.' },
    { id: 'f2', proc: 'uae', c: [-5, -8, -66],   r: 18, supply: ['L', 'R'], kind: 'Fundal',      note: 'Fundal fibroid — often has dual supply from both uterine arteries.' },
    { id: 'f3', proc: 'uae', c: [2, -19, -97],   r: 12, supply: ['L', 'R'], kind: 'Submucosal',  note: 'Submucosal fibroid. The one most likely to slough and be expelled transcervically.' },
    { id: 'f4', proc: 'uae', c: [-27, -17, -79], r: 16, supply: ['L'], kind: 'Subserosal',  note: 'Subserosal fibroid on a broad base.' },

    { id: 'a1', proc: 'pae', c: [8, -11, -133],  r: 12, supply: ['R'], kind: 'Transition zone',
      note: 'Right transition-zone adenoma. The transition zone is the adenoma, and it is what the anterolateral branch feeds.' },
    { id: 'a2', proc: 'pae', c: [-8, -11, -133], r: 12, supply: ['L'], kind: 'Transition zone',
      note: 'Left transition-zone adenoma. Hypertrophy here is what obstructs, so the blush on each side is the thing being treated.' },
    { id: 'a3', proc: 'pae', c: [0, -13, -147],  r: 8, supply: ['L', 'R'], kind: 'Median lobe',
      note: 'Median lobe, usually supplied from both sides. Intravesical protrusion predicts a good symptomatic response.' },

    /* Extravasation. Not a tumour blush but a pool of contrast leaving the
       vessel, so it is drawn denser, and it is tied to the artery that
       feeds it rather than to a side: it only appears on a run that
       actually opacifies that vessel, which is the whole exercise. */
    { id: 'x1', proc: 'gi', variants: [1], feeder: 'gda', dense: true,
      c: [17, 3, 152], r: 7, kind: 'Duodenal ulcer',
      note: 'Brisk extravasation from the gastroduodenal artery behind the duodenal bulb \u2014 the classic posterior duodenal ulcer.' },
    { id: 'x2', proc: 'gi', variants: [2], feeder: 'lgastric', dense: true,
      c: [-16, 8, 213], r: 7, kind: 'Gastric ulcer',
      note: 'Extravasation from a left gastric branch along the lesser curve.' },
    { id: 'x3', proc: 'gi', variants: [3], feeder: 'right_colic', dense: true,
      c: [40, 1, 78], r: 6, kind: 'Diverticular, right colon',
      note: 'Diverticular bleed in the ascending colon. Right-sided diverticula are fewer but bleed harder.' },
    { id: 'x4', proc: 'gi', variants: [4], feeder: 'sigmoid', dense: true,
      c: [-44, -1, 2], r: 6, kind: 'Diverticular, sigmoid',
      note: 'Diverticular bleed in the sigmoid, the commonest site for diverticula if not for brisk bleeding.' },
    { id: 'x5', proc: 'gi', variants: [5], feeder: 'ileocolic', dense: true,
      c: [42, 12, -28], r: 5.5, kind: 'Angiodysplasia',
      note: 'Angiodysplasia at the caecum: a tuft of vessels with an early draining vein, bleeding more slowly than a diverticulum.' },

    /* Radioembolization target: a hypervascular tumour fed by the anterior
       sector of the right hepatic. Its blush follows whichever trunk the
       right lobe comes from, so in a replaced right hepatic it only shows on
       the SMA run. */
    /* Splenic injuries. Dense like extravasation: pooled contrast that
       persists after the arteries wash out. */
    { id: 's1', proc: 'sae', variants: [1], feeder: 'spl_inf', dense: true,
      c: [-80, -22, 210], r: 5, kind: 'Pseudoaneurysm',
      note: 'Post-traumatic pseudoaneurysm off a lower-pole branch: a round collection that fills with the artery and holds contrast.' },
    { id: 's2', proc: 'sae', variants: [2], feeder: 'spl_sup', dense: true,
      c: [-78, -24, 252], r: 7, kind: 'Active extravasation',
      note: 'Active extravasation from an upper-pole branch, growing through the run and persisting after the arteries clear.' },
    { id: 's3a', proc: 'sae', variants: [3], feeder: 'spl_sup', dense: true,
      c: [-72, -20, 240], r: 4, kind: 'Multifocal injury',
      note: 'One of several foci in a shattered spleen. With injury in more than one territory, a distal approach would need a catheter in each.' },
    { id: 's3b', proc: 'sae', variants: [3], feeder: 'spl_inf', dense: true,
      c: [-82, -24, 214], r: 4, kind: 'Multifocal injury',
      note: 'A second focus, in the lower-pole territory.' },
    { id: 's3c', proc: 'sae', variants: [3], feeder: 'spl_sup', dense: true,
      c: [-86, -22, 236], r: 3.5, kind: 'Multifocal injury',
      note: 'A third focus near the lateral margin.' },
    { id: 's4', proc: 'sae', variants: [4], feeder: 'splenic', dense: true,
      c: [-36, -3, 203], r: 8, kind: 'Splenic artery aneurysm',
      note: 'A saccular true aneurysm of the mid splenic artery: the commonest visceral artery aneurysm, and an elective case unless it is symptomatic or enlarging.' },

    { id: 'h1', proc: 'y90', feeder: 'rha_ant',
      c: [66, 10, 262], r: 16, kind: 'Hepatocellular carcinoma',
      note: 'Hypervascular tumour in segment 8, fed by the anterior sector of the right hepatic.' }
  ];

  var UTERUS = {
    /* closed outline in the coronal-ish plane of the uterus, plus a depth so
       it projects as a body rather than a flat card */
    outline: [
      [0, -11, -56], [16, -11, -60], [26, -13, -74], [27, -15, -92],
      [20, -18, -108], [12, -20, -119], [7, -22, -130], [0, -23, -136],
      [-7, -22, -130], [-12, -20, -119], [-20, -18, -108], [-27, -15, -92],
      [-26, -13, -74], [-16, -11, -60]
    ],
    depth: 34
  };

  /* The prostate, drawn the same way: a closed outline plus a depth, so it
     projects as a body rather than a flat card. It sits behind the pubic
     symphysis, below the bladder base, in front of the rectal territory. */
  var PROSTATE = {
    outline: [
      [0, -8, -118], [10, -9, -121], [16, -10, -130], [17, -12, -142],
      [13, -14, -154], [6, -15, -161], [0, -15, -163],
      [-6, -15, -161], [-13, -14, -154], [-17, -12, -142],
      [-16, -10, -130], [-10, -9, -121]
    ],
    depth: 28
  };

  /* ---------- parenchymal organs ----------

     A real hepatic or celiac run shows the liver and spleen only as a
     parenchymal stain after the arteries have filled. Each organ here is a
     closed outline with a depth: a soft-tissue slab for the native image,
     and a faint stain that arrives after its feeding arteries and fades
     with the washout. The liver is two lobes so a replaced right hepatic
     moves the right lobe's stain to the SMA run. Outlines run clockwise
     seen from the front, like the uterus. */
  var STAINS = [
    { id: 'liver_r', name: 'Liver \u2014 right lobe', procs: ['y90'],
      feeders: ['rha_ant', 'rha_post'], scale: 0.0011, tint: 'hepatic',
      outline: [[48, -5, 304], [66, -5, 308], [82, -5, 298], [92, -5, 275], [96, -5, 240],
                [95, -5, 200], [90, -5, 165], [80, -5, 152], [62, -5, 160], [46, -5, 178],
                [35, -5, 205], [36, -5, 290]],
      depth: 90 },
    { id: 'liver_l', name: 'Liver \u2014 left lobe', procs: ['y90'],
      feeders: ['lha_lat', 'mha'], scale: 0.0014, tint: 'hepatic',
      outline: [[-22, 18, 266], [-4, 18, 280], [14, 18, 292], [30, 18, 296], [34, 18, 250],
                [30, 18, 208], [18, 18, 203], [4, 18, 203], [-12, 18, 209], [-26, 18, 221],
                [-36, 18, 236], [-34, 18, 250]],
      depth: 40 },
    { id: 'spleen', name: 'Spleen', procs: ['gi', 'y90', 'sae'],
      feeders: ['spl_sup', 'spl_inf'], scale: 0.0032, tint: 'celiac',
      outline: [[-74, -22, 266], [-64, -22, 258], [-58, -22, 240], [-56, -22, 222], [-58, -22, 205],
                [-64, -22, 196], [-74, -22, 195], [-84, -22, 204], [-90, -22, 222], [-90, -22, 244],
                [-84, -22, 260]],
      depth: 30 }
  ];

  /* ---------- bone ---------- */

  var BONES = [
    { kind: 'box', id: 'l3', c: [0, -38, 74],  s: [46, 34, 27] },
    { kind: 'box', id: 'l4', c: [0, -38, 36],  s: [48, 35, 28] },
    { kind: 'box', id: 'l5', c: [0, -39, -4],  s: [50, 36, 28] },
    {
      kind: 'poly', id: 'sacrum',
      pts: [[28, -52, -18], [30, -58, -46], [24, -66, -76], [14, -72, -104],
            [0, -74, -118], [-14, -72, -104], [-24, -66, -76], [-30, -58, -46],
            [-28, -52, -18]]
    },
    {
      kind: 'poly', id: 'ilium_l',
      pts: [[30, -46, 8], [52, -32, 2], [70, -8, -26], [74, -14, -52],
            [62, -34, -70], [44, -48, -66], [33, -52, -36]]
    },
    {
      kind: 'poly', id: 'ilium_r',
      pts: [[-30, -46, 8], [-52, -32, 2], [-70, -8, -26], [-74, -14, -52],
            [-62, -34, -70], [-44, -48, -66], [-33, -52, -36]]
    },
    { kind: 'sphere', id: 'fem_l', c: [53, -7, -129], r: 25 },
    { kind: 'sphere', id: 'fem_r', c: [-53, -7, -129], r: 25 },
    {
      kind: 'poly', id: 'pubis',
      pts: [[0, 6, -136], [30, 1, -131], [40, -10, -146], [26, -16, -158],
            [0, -12, -152], [-26, -16, -158], [-40, -10, -146], [-30, 1, -131]]
    },
    { kind: 'sphere', id: 'spine_l', c: [37, -41, -125], r: 6, faint: true },
    { kind: 'sphere', id: 'spine_r', c: [-37, -41, -125], r: 6, faint: true }
  ];

  /* ---------- assemble both sides ---------- */

  function mirrorPts(pts, jitter) {
    var n = pts.length;
    return pts.map(function (p, i) {
      /* Keyed on position along the vessel, not on point number. Indexing
         the jitter by i gave it a period of about four points, which turned
         the mirrored uterine artery into a zigzag spring while the authored
         side stayed smooth. The two sides should differ in course, not in
         texture, and both ends stay anchored so a child still meets its
         parent where it left it. */
      var t = n > 1 ? i / (n - 1) : 0;
      var j = jitter ? Math.sin(t * 4.3 + 0.6) * jitter * Math.sin(Math.PI * t) : 0;
      return [-(p[0] + j), p[1] + j * 0.3, p[2] - j * 0.5];
    });
  }

  function build() {
    var left = leftTree().concat(prostateTree())
      .concat(venousTree()).concat(visceralTree()).concat(hepaticTree())
      .concat(PATIENT_PE ? [] : pulmonaryTree());
    var out = [];

    left.forEach(function (v) {
      if (v.side === 'M') { out.push(Object.assign({}, v, { side: 'M' })); return; }
      out.push(Object.assign({}, v, {
        id: 'r_' + v.id, side: 'R',
        parent: v.parent ? (v.parent === 'aorta' ? 'aorta' : 'r_' + v.parent) : null,
        name: v.name
      }));
    });

    left.forEach(function (v) {
      if (v.side === 'M') return;
      out.push(Object.assign({}, v, {
        id: 'l_' + v.id, side: 'L',
        parent: v.parent ? (v.parent === 'aorta' ? 'aorta' : 'l_' + v.parent) : null,
        pts: mirrorPts(v.pts, v.grp === 'uterine' ? 1.6 : 0.8),
        ldir: v.ldir ? [-v.ldir[0], v.ldir[1]] : null
      }));
    });

    /* give the named branches their own drift before anything hangs off
       them, so the children attach to the final course */
    out.forEach(function (v) {
      if (v.grp === 'aorta') return;
      if (v.id.indexOf('ua_asc') >= 0) return;          /* already corkscrewed */
      var L = polyLen(v.pts);
      if (L < 10) return;
      /* A 2 mm artery running 50 mm dead straight is what reads as a drawn
         wire on a wide field. Small vessels wander more, in proportion to
         how fine they are, and undulate more often over the same length;
         the iliacs are genuinely straight and keep their small amplitude. */
      var wEff = 0.35 * v.w[0] + 0.65 * v.w[1];
      var fine = Math.max(0, Math.min(1, (3.2 - wEff) / 3.2));
      var amp = v.grp === 'iliac' ? L * 0.016 : L * (0.03 + 0.2 * fine);
      // Keep named courses inside their anatomical corridor. IEA and the
      // existing iliac/uterine appearance retain their accepted settings.
      if (v.maxDrift != null) amp = Math.min(amp, v.maxDrift);
      v.pts = meander(v.pts, amp, 1.25 + 2.0 * fine, hash(v.id));
    });

    /* arcuate arteries, generated off each ascending segment */
    ['l', 'r'].forEach(function (s) {
      var asc = out.find(function (v) { return v.id === s + '_ua_asc'; });
      if (!asc) return;
      var sign = s === 'r' ? 1 : -1;
      /* Evenly spaced, equal-length branches alternating one way then the
         other read as a comb. Arcuates arise at irregular intervals, differ
         in length and calibre, and some sweep over the anterior wall while
         others pass behind, so give each one its own draw from the hash. */
      for (var i = 0; i < 8; i++) {
        var h1 = hash(s + 'arcA' + i), h2 = hash(s + 'arcB' + i), h3 = hash(s + 'arcC' + i);
        var t = 0.10 + i * 0.104 + (h1 - 0.5) * 0.055;
        var p = asc.pts[Math.floor(t * (asc.pts.length - 1))];
        var reach = (14.5 - i * 0.8) * (0.66 + h2 * 0.64);
        var bow = 0.55 + h3 * 0.95;
        var face = h1 < 0.45 ? -1 : 1;
        out.push({
          id: s + '_arc' + i, name: 'Arcuate artery', abbr: null, parent: s + '_ua_asc',
          side: s === 'l' ? 'L' : 'R', grp: 'uterine', proc: 'uae',
          pts: [p,
                [p[0] - sign * reach * 0.34, p[1] + 4.2 * bow * face, p[2] + 3.6 * bow],
                [p[0] - sign * reach * 0.70, p[1] + 6.8 * bow * face, p[2] + 3.0 * bow - 1.0],
                [p[0] - sign * reach * 0.99, p[1] + 5.8 * bow * face, p[2] - 1.6 - h2 * 2.6]],
          w: [1.05 + h3 * 0.5, 0.42 + h2 * 0.26]
        });
      }
    });

    /* X and Y were authored too tight; stretch the frame so vessel calibre
       reads correctly against the bony pelvis.  Vertebral bodies are midline
       and keep their own dimensions. */
    /* two further generations, hung off whatever has no named child */
    /* A vessel sprouts twigs only where nothing named already hangs off it.
       The prostatic origin variants do not count: only one of the five is
       ever live, and letting them mark the pudendal, obturator and inferior
       gluteal as taken stripped those vessels of their ordinary distal
       branches in BOTH procedures. */
    var named = {};
    out.forEach(function (v) { if (v.parent && !v.origin) named[v.parent] = true; });
    var g1 = [];
    out.forEach(function (v) {
      if (named[v.id]) return;
      /* An origin variant is a named segment with an identity, and only one
         of the five is live; twigs on it would appear and vanish with the
         de Assis type rather than belonging to anything. */
      if (v.origin) return;
      if (v.grp === 'aorta' || v.grp === 'iliac') return;
      /* the venous tributaries are authored; random twigs off a cava read
         as artefact rather than anatomy */
      if (v.grp === 'cava' || v.grp === 'renal') return;
      if (v.inflow) return;   /* clot is not a vessel */
      var floor = (v.grp === 'uterine' || v.grp === 'prostate') ? 0.4 : 1.1;
      if (v.w[1] < floor) return;
      g1 = g1.concat(sprout(v, 1));
    });
    /* A second, finer generation. A real selective run is full of small
       tortuous branches; one generation left the field looking sparse next
       to a reference simulator, and the resolution fade already keeps these
       faint on a wide field and visible on a selective one. */
    var g2 = [];
    g1.forEach(function (v) { g2 = g2.concat(sprout(v, 2)); });
    out = out.concat(g1).concat(g2);

    out.forEach(function (v) { v.pts = v.pts.map(tx); });
    return out;
  }

  var SX = 1.72, SY = 1.5;

  /* A 180 degree spin about the patient's long axis: left<->right and
     anterior<->posterior together, head unchanged. A proper rotation, not a
     mirror, so chirality is preserved. Set to 0 to undo. */
  var ROLL_180 = 1;
  var RX = ROLL_180 ? -1 : 1;

  function tx(p) { return [p[0] * SX * RX, p[1] * SY * RX, p[2]]; }

  FIBROIDS.forEach(function (f) { f.c = tx(f.c); f.r = f.r * 1.3; });
  UTERUS.outline = UTERUS.outline.map(tx);
  UTERUS.depth *= SY;
  PROSTATE.outline = PROSTATE.outline.map(tx);
  PROSTATE.depth *= SY;
  STAINS.forEach(function (st) { st.outline = st.outline.map(tx); st.depth *= SY; });
  /* With a patient model, the GI case stains that patient's liver and
     spleen (already in the final frame) rather than the authored ones. */
  if (PATIENT) {
    STAINS.forEach(function (st) {
      st.procs = st.procs.filter(function (p) { return p !== 'gi'; });
    });
    (PATIENT.stains || []).forEach(function (st) {
      STAINS.push(Object.assign({}, st, {
        outline: st.outline.map(function (p) { return p.slice(); }),
        procs: st.procs.slice(), feeders: st.feeders.slice(), patient: true
      }));
    });
  }
  /* With the patient's organ meshes, the GI stains are those meshes, one per
     arterial territory, so a selective run blushes only the part of an organ
     its catheter position feeds. They replace the flat outlines above. */
  if (PATIENT_ORG) {
    for (var si = STAINS.length - 1; si >= 0; si--) if (STAINS[si].patient) STAINS.splice(si, 1);
    (PATIENT_ORG.organs || []).forEach(function (o) {
      STAINS.push({ id: o.id, name: o.name, organ: o.organ, procs: ['gi'],
        feeders: o.feeders.slice(), scale: o.scale, tint: o.tint, delay: o.delay || 0,
        drain: o.drain || null, soft: o.soft === undefined ? 1 : o.soft, mesh: o.mesh,
        portal: o.portal || 0, flow: o.flow || 0,
        outline: [], depth: 0, patient: true, parenchyma: true });
    });
  }
  /* the PE patient's lungs: the capillary phase, by lobar territory */
  if (PATIENT_PE) {
    (PATIENT_PE.organs || []).forEach(function (o) {
      STAINS.push({ id: o.id, name: o.name, organ: o.organ, procs: ['pe'], lobe: o.lobe, extrap: !!o.extrap,
        feeders: o.feeders.slice(), scale: o.scale, tint: o.tint, delay: o.delay || 0,
        drain: null, soft: o.soft === undefined ? 0 : o.soft, mesh: o.mesh,
        portal: 0, flow: 0, outline: [], depth: 0, patient: true, parenchyma: true });
    });
  }
  /* the Y90 patient's liver, one mesh per arterial territory, with the
     spleen and kidneys; they replace the authored lobes in that case only.
     The whole run is short, as a hepatic angiogram is filmed: Y90_RUN
     seconds from injection to the last frame, the parenchyma rising soon
     after its arteries fill and clearing by the end (gl.js fits each
     territory's stain into what is left of the run). */
  var Y90_PARENCHYMA = 4.5, Y90_RUN = 4.8;
  if (PATIENT_Y90) {
    STAINS.forEach(function (st) {
      if (!st.patient) st.procs = st.procs.filter(function (p) { return p !== 'y90'; });
    });
    (PATIENT_Y90.organs || []).forEach(function (o) {
      STAINS.push({ id: o.id, name: o.name, organ: o.organ, procs: ['y90'],
        feeders: o.feeders.slice(), scale: o.scale, tint: o.tint, delay: Math.min(o.delay || 0, 0.3),
        drain: null, soft: o.soft === undefined ? 1 : o.soft, mesh: o.mesh, dur: Y90_PARENCHYMA,
        portal: 0, flow: 0, outline: [], depth: 0, patient: true, parenchyma: true });
    });
  }
  var PATIENT_BONES = PATIENT_ORG ? (PATIENT_ORG.bones || []) : [];
  /* each patient case brings its own skeleton and soft tissue; the renderer
     shows the set for the live procedure in place of the authored one */
  var PATIENT_SKELETON = {}, PATIENT_SOFT_BY = {};
  if (PATIENT_ORG) { PATIENT_SKELETON.gi = PATIENT_ORG.bones || []; PATIENT_SOFT_BY.gi = PATIENT_ORG.soft || []; }
  if (PATIENT_PE) { PATIENT_SKELETON.pe = PATIENT_PE.bones || []; PATIENT_SOFT_BY.pe = PATIENT_PE.soft || []; }
  if (PATIENT_Y90) { PATIENT_SKELETON.y90 = PATIENT_Y90.bones || []; PATIENT_SOFT_BY.y90 = PATIENT_Y90.soft || []; }
  /* organs that never stain (gallbladder, bladder, heart) and the lungs as
     air: soft tissue on the native image only */
  var PATIENT_SOFT = PATIENT_ORG ? (PATIENT_ORG.soft || []) : [];

  /* Portal venous return. Each vein is listed upstream first, with its points
     in the direction of flow. Contrast enters a vein from the organs that
     drain into it (at its start) and from other veins at the point where they
     join it; it then travels at venous speed. */
  var VEINS_RAW = PATIENT_ORG ? PATIENT_ORG.veins || [] : [];
  var VEINS = VEINS_RAW.map(function (v) {
    var pts = v.pts.map(function (p) { return p.slice(); }), along = [0];
    for (var i = 1; i < pts.length; i++) {
      along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0],
        pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
    }
    /* junctions are given as point indices (at_i on this vein, from_i on the
       one it comes from) so they land exactly on a point, where gl.js cuts */
    var links = (v.links || []).map(function (l) {
      var o = { src: l.src, at: l.at_i !== undefined ? along[l.at_i] : (l.at || 0) };
      if (l.from_i !== undefined) o.from_i = l.from_i;
      return o;
    });
    return { id: v.id, name: v.name, pts: pts, dw: v.dw.slice(), along: along,
             len: along[along.length - 1], drains: (v.drains || []).slice(),
             links: links,
             feeds: (v.feeds || []).map(function (f) { return Object.assign({}, f); }),
             hilum: !!v.hilum, scale: v.scale || 0.32, procs: ['gi'] };
  });

  BONES.forEach(function (b) {
    if (b.pts) b.pts = b.pts.map(tx);
    if (b.c) b.c = tx(b.c);
    if (b.s) b.s = [b.s[0], b.s[1] * SY, b.s[2]];
  });

  var VESSELS = build();

  /* The patient's arteries go in already in the final frame (no tx, no
     meander: the course is the patient's), then get the same two
     generations of fine twigs every other territory carries, hung off the
     vessels the CTA or the extrapolation ran out on. */
  if (PATIENT) {
    var pv = PATIENT.vessels.map(function (s) {
      return Object.assign({}, s, {
        side: 'M', proc: 'gi', patient: true,
        pts: s.pts.map(function (p) { return p.slice(); }),
        dw: s.dw ? s.dw.slice() : null, w: s.w.slice()
      });
    });
    var hasKid = {};
    pv.forEach(function (v) { if (v.parent) hasKid[v.parent] = true; });
    var tw1 = [];
    pv.forEach(function (v) {
      if (!v.sprout || hasKid[v.id] || v.w[1] < 1.1) return;
      tw1 = tw1.concat(sprout(v, 1));
    });
    var tw2 = [];
    tw1.forEach(function (v) { tw2 = tw2.concat(sprout(v, 2)); });
    tw1.concat(tw2).forEach(function (v) {
      v.patient = true; v.proc = 'gi'; delete v.procs;
    });
    VESSELS = VESSELS.concat(pv, tw1, tw2);
  }

  /* The PE patient's arteries and clot, likewise final and unmeandered. Fine
     twigs hang off the vessels the CT ran out on; clot carries none. */
  if (PATIENT_PE) {
    var qv = PATIENT_PE.vessels.map(function (s) {
      return Object.assign({}, s, {
        side: 'M', proc: 'pe', patient: true, grp: 'pulmonary',
        pts: s.pts.map(function (p) { return p.slice(); }),
        dw: s.dw ? s.dw.slice() : null, w: s.w.slice(),
        occluded: s.occluded ? s.occluded.slice() : undefined,
        variants: s.variants ? s.variants.slice() : undefined
      });
    });
    var qKid = {};
    qv.forEach(function (v) { if (v.parent && !v.clot) qKid[v.parent] = true; });
    var qt1 = [];
    qv.forEach(function (v) {
      if (!v.sprout || v.clot || qKid[v.id] || v.w[1] < 1.1) return;
      qt1 = qt1.concat(sprout(v, 1));
    });
    var qt2 = [];
    qt1.forEach(function (v) { qt2 = qt2.concat(sprout(v, 2)); });
    qt1.concat(qt2).forEach(function (v) {
      v.patient = true; v.proc = 'pe'; v.grp = 'pulmonary'; delete v.procs;
    });
    VESSELS = VESSELS.concat(qv, qt1, qt2);
  }

  /* The Y90 patient's arteries, final and unmeandered like the others. The
     intrahepatic branches beyond what the CT resolved were grown into this
     patient's liver by the tools; fine twigs hang off their last generation
     and off the other vessels the CT ran out on. */
  if (PATIENT_Y90) {
    var yv = PATIENT_Y90.vessels.map(function (s) {
      return Object.assign({}, s, {
        side: 'M', proc: 'y90', patient: true,
        pts: s.pts.map(function (p) { return p.slice(); }),
        dw: s.dw ? s.dw.slice() : null, w: s.w.slice(),
        variants: s.variants ? s.variants.slice() : undefined
      });
    });
    var yKid = {}, yBy = {};
    yv.forEach(function (v) { yBy[v.id] = v; if (v.parent) yKid[v.parent] = true; });
    var yt1 = [];
    yv.forEach(function (v) {
      if (!v.sprout || yKid[v.id] || v.w[1] < 1.1) return;
      yt1 = yt1.concat(sprout(v, 1).map(function (t) { t.variants = v.variants; return t; }));
    });
    var yt2 = [];
    yt1.forEach(function (v) {
      yt2 = yt2.concat(sprout(v, 2).map(function (t) { t.variants = v.variants; return t; }));
    });
    yt1.concat(yt2).forEach(function (v) {
      v.patient = true; v.proc = 'y90'; delete v.procs;
      if (!v.variants) delete v.variants;
    });
    VESSELS = VESSELS.concat(yv, yt1, yt2);
  }

  /* Gastrointestinal bleeding sources sit on the patient's own vessels. */
  if (PATIENT) {
    (PATIENT.bleeds || []).forEach(function (b) {
      FIBROIDS.forEach(function (f) {
        if (f.proc !== 'gi' || !f.variants || f.variants.indexOf(b.n) < 0) return;
        f.feeder = b.feeder; f.c = b.c.slice(); f.r = b.r * 1.3; f.patient = true;
      });
    });
  }

  function closestOnPath(p, pts) {
    var best = { point: pts[0], distance: Infinity, along: 0 }, along = 0;
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], d = sub(pts[i], a), length = len(d);
      var v = sub(p, a);
      var t = Math.max(0, Math.min(1, (v[0]*d[0] + v[1]*d[1] + v[2]*d[2]) / (length*length || 1)));
      var q = add(a, mul(d, t)), distance = len(sub(q, p));
      if (distance < best.distance) best = { point: q, distance: distance, along: along + length*t };
      along += length;
    }
    return best;
  }

  /* ---------- hepatocellular carcinoma on the Y90 patient ----------
     The tools give a set of candidate sites through the liver the CT shows,
     each with the largest radius that stays inside the liver and the small
     artery nearest to it. Every page load draws one to three of them at
     random (the first in the right lobe, where most HCC is and where the
     replaced right hepatic variant moves the blush), unless ?hcc=<seed> asks
     for a particular case. Each tumour is hypervascular: a blush fed by its
     nearest artery, with a few tortuous tumour vessels from the arteries
     around it. Illustrative, not a model of any real tumour. */
  var Y90_SEED = 1;
  if (PATIENT_Y90) {
    try {
      var qs = global.location && global.location.search;
      var mq = qs && /[?&]hcc=(\d+)/.exec(qs);
      if (mq) Y90_SEED = +mq[1];
      else if (global.location) Y90_SEED = 1 + Math.floor(Math.random() * 999999);
    } catch (e) { /* no address bar: keep the fixed seed */ }
  }
  function mulberry(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  var TUMOURS = [];
  if (PATIENT_Y90) (function () {
    for (var i = FIBROIDS.length - 1; i >= 0; i--) if (FIBROIDS[i].proc === 'y90') FIBROIDS.splice(i, 1);
    var rnd = mulberry(Y90_SEED * 2654435761);
    var sites = (PATIENT_Y90.tumours || []).filter(function (t) { return t.rmax >= 8; });
    var want = rnd() < 0.4 ? 1 : rnd() < 0.6 ? 2 : 3;
    var yById = {};
    VESSELS.forEach(function (v) { if (v.proc === 'y90' && v.patient) yById[v.id] = v; });
    var ARTERY = function (seg) {
      return /^4/.test(seg) ? 'the segment 4 branch of the left hepatic'
        : /^[23]$/.test(seg) ? 'the left hepatic' : 'the right hepatic';
    };
    for (var tries = 0; TUMOURS.length < want && tries < 400; tries++) {
      var pool = TUMOURS.length ? sites : sites.filter(function (t) { return t.lobe === 'right'; });
      var site = pool[Math.floor(rnd() * pool.length)];
      if (!site) break;
      var r = 7 + rnd() * (Math.min(site.rmax, 22) - 7);
      if (TUMOURS.some(function (o) { return len(sub(o.c, site.c)) < o.r + r + 8; })) continue;
      TUMOURS.push({ id: 'h' + (TUMOURS.length + 1), proc: 'y90', feeder: site.feeder, patient: true,
        c: site.c.slice(), r: r, kind: 'Hepatocellular carcinoma', where: site.where, lobe: site.lobe, seg: site.seg,
        note: 'Hypervascular tumour, about ' + Math.round(r * 2) + ' mm, in the ' + site.where + ', fed by a branch of ' +
          ARTERY(site.seg) + '. Its blush shows on any run that fills that artery.' });
    }
    TUMOURS.forEach(function (f, k) {
      FIBROIDS.push(f);
      /* tumour vessels: from the nearest few hepatic arteries, sweeping over
         the surface of the lesion, with fine branches into it */
      var near = [];
      Object.keys(yById).forEach(function (id) {
        var v = yById[id];
        if (v.grp !== 'hepatic' || v.teaching || v.danger || v.generated) return;
        var q = closestOnPath(f.c, v.pts);
        if (q.distance < f.r + 30) near.push({ v: v, q: q });
      });
      near.sort(function (a, b) { return a.q.distance - b.q.distance; });
      var fv = yById[f.feeder];
      near = near.filter(function (n) { return n.v.id !== f.feeder; });
      if (fv) near.unshift({ v: fv, q: closestOnPath(f.c, fv.pts) });
      near.slice(0, 3).forEach(function (n, j) {
        for (var b = 0; b < 2; b++) {
          var id = 'y_tv' + k + '_' + j + b;
          var h = hash(id), h2 = hash(id + 'b');
          var start = n.q.point;
          var radial = norm(sub(start, f.c));
          var axis = norm([Math.sin(j * 2.1 + b), 0.6 + h, Math.cos(j * 1.3 + b * 2)]);
          var sweep = (1.0 + h * 1.4) * (b ? -1 : 1);
          var pts = [start];
          for (var s = 1; s <= 12; s++) {
            var t = s / 12;
            var dir = rotAxis(radial, axis, sweep * t);
            var rad = f.r * (0.78 + 0.1 * Math.sin(t * 7 + h * 6));
            var blend = Math.min(1, t / 0.35); blend = blend * blend * (3 - 2 * blend);
            pts.push(lerp3(start, add(f.c, mul(dir, rad)), blend));
          }
          VESSELS.push({ id: id, name: 'Tumour vessel', abbr: null, parent: n.v.id, side: 'M', grp: 'hepatic',
            generated: true, patient: true, proc: 'y90', fibroid: f.id, pts: pts,
            w: [Math.min(n.v.w[1], 0.9 + h2 * 0.5), 0.3] });
          for (var c = 0; c < 2; c++) {
            var o = pts[5 + c * 4], e = lerp3(o, f.c, 0.5 + h2 * 0.3), m = lerp3(o, e, 0.5);
            m[1] += (c ? -1 : 1) * f.r * 0.15;
            VESSELS.push({ id: id + '_in' + c, name: 'Tumour vessel', abbr: null, parent: id, side: 'M', grp: 'hepatic',
              generated: true, patient: true, proc: 'y90', fibroid: f.id, pts: [o, m, e], w: [0.5 + h * 0.2, 0.15] });
          }
        }
      });
    });
  })();

  /* Synthetic perinodular vessels, for a fibroid or a prostatic adenoma
     alike. The blush must be supplied by a tree, not appear as isolated
     shaded masses. Each feeder leaves an existing
     arcuate/ascending artery, sweeps an irregular part of the fibroid's
     surface, then gives off finer inward branches. This is illustrative
     geometry, not a reconstruction or a haemodynamic model. */
  FIBROIDS.forEach(function (f, fi) {
    /* Extravasation is a pool of contrast, not a tumour: it has a feeding
       artery rather than a perinodular plexus, and nothing is generated
       around it. */
    if (!f.supply) return;
    f.supply.forEach(function (side) {
      var prefix = side.toLowerCase();
      /* which vessels a nodule is allowed to hang off: the arcuades and
         the ascending uterine for a fibroid, the prostatic branches for an
         adenoma. Everything downstream is identical. */
      var pat = f.proc === 'pae'
        ? new RegExp('^' + prefix + '_(pa_ant|pa_post|pa_caps)$')
        : new RegExp('^' + prefix + '_(ua_asc|arc[0-9]+)$');
      var sources = VESSELS.filter(function (v) { return pat.test(v.id); });
      if (!sources.length) return;
      for (var k = 0; k < 5; k++) {
        var id = prefix + '_plex_' + fi + '_' + k;
        var h = hash(id), h2 = hash(id + 'b');
        var target = add(f.c, [Math.cos(k * 2.4) * f.r * 0.6,
          (h - 0.5) * f.r, Math.sin(k * 2.4) * f.r * 0.6]);
        var parent, join;
        sources.forEach(function (v) {
          var q = closestOnPath(target, v.pts);
          if (!join || q.distance < join.distance) { join = q; parent = v; }
        });
        var radial = norm(sub(join.point, f.c));
        var axis = norm([0.25 * Math.sin(k * 1.7), 1, 0.3 * Math.cos(k * 2.1)]);
        var sweep = (1.3 + h * 1.5) * (k % 2 ? -1 : 1);
        var pts = [join.point];
        for (var j = 1; j <= 14; j++) {
          var t = j / 14;
          var direction = rotAxis(radial, axis, sweep * t);
          var radius = f.r * (0.73 + 0.12 * Math.sin(t * 7 + h * 6) + 0.06 * Math.sin(t * 19 + h2 * 6));
          var surface = add(f.c, mul(direction, radius));
          // Ease away from the parent without a right-angle takeoff.
          var blend = Math.min(1, t / 0.28);
          blend = blend * blend * (3 - 2 * blend);
          pts.push(lerp3(join.point, surface, blend));
        }
        var feeder = { id: id, name: f.proc === 'pae' ? 'Periadenomatous artery' : 'Perifibroid artery',
          abbr: null, parent: parent.id, side: side,
          grp: f.proc === 'pae' ? 'prostate' : 'uterine', generated: true,
          proc: f.proc, fibroid: f.id, pts: pts, w: [0.85 + h2 * 0.45, 0.26] };
        VESSELS.push(feeder);
        for (var b = 0; b < 2; b++) {
          var origin = pts[6 + b * 4];
          var end = lerp3(origin, f.c, 0.45 + h2 * 0.25);
          var mid = lerp3(origin, end, 0.5);
          mid[1] += (b ? -1 : 1) * f.r * 0.14;
          VESSELS.push({ id: id + '_rad' + b, name: 'Fine intranodular branch', abbr: null,
            parent: id, side: side, grp: f.proc === 'pae' ? 'prostate' : 'uterine',
            generated: true, proc: f.proc, fibroid: f.id,
            pts: [origin, mid, end], w: [0.48 + h * 0.16, 0.12] });
        }
      }
    });
  });

  var BY_ID = {};
  VESSELS.forEach(function (v) { BY_ID[v.id] = v; });
  (function () {
    var hasChild = {};
    VESSELS.forEach(function (v) { if (v.parent) hasChild[v.parent] = true; });
    var hasRealChild = {};
    VESSELS.forEach(function (v) { if (v.parent && !v.generated) hasRealChild[v.parent] = true; });
    function finish(v) {
      if (v.dense) return;
      var parent = BY_ID[v.parent];
      if (parent) {
        finish(parent);
        var join = closestOnPath(v.pts[0], parent.dense);
        var correction = sub(join.point, v.pts[0]);
        var distance = 0, original = v.pts;
        v.pts = original.map(function (p, i) {
          if (i) distance += len(sub(p, original[i - 1]));
          var weight = Math.max(0, 1 - distance / Math.max(8, len(correction) * 3));
          weight = weight * weight * (3 - 2 * weight);
          return add(p, mul(correction, weight));
        });
        v.parentDistance = join.along;
      }
      /* the PE patient's arteries taper out even where fine twigs hang off
         them: those twigs are side branches, not a continuation */
      v.terminal = !(v.proc === 'pe' && v.patient ? hasRealChild[v.id] : hasChild[v.id]) && !v.arcade &&
        !/_(ov_anast|roundlig|pa_orig\d|pa_an_[a-z]+)$/.test(v.id) &&
        !/^(sup_pancduod|inf_pancduod|marginal)$/.test(v.id);
      /* the centreline never changes, so smooth it once rather than per frame */
      var perSeg = v.w[0] < 1.5 ? 5 : 11;
      v.dense = smooth(v.pts, perSeg);
      /* A patient vessel carries its measured calibre point by point (the
         aorta is not a straight taper); spread it over the dense points. */
      if (v.dw && v.dw.length === v.pts.length && v.pts.length >= 3) {
        v.denseW = v.dense.map(function (_, i) {
          var u = Math.min(v.dw.length - 1, i / perSeg), k = Math.floor(u), f = u - k;
          return k + 1 < v.dw.length ? v.dw[k] * (1 - f) + v.dw[k + 1] * f : v.dw[k];
        });
      }
      v.len3 = polyLen(v.dense);
    }
    VESSELS.forEach(finish);
  })();

  /* ---------- contrast transit ----------

     When the bolus front reaches each vessel, walking down the tree from
     wherever the catheter is. This is what turns a still into a run: a
     vessel opacifies when the front arrives, holds, then washes out, and
     the order is set by real path length rather than by the order the
     vessels happen to be listed in.

     Velocity falls with calibre. These are teaching numbers chosen so a
     selective run fills in one to two seconds and an aortogram in about
     three, not a haemodynamic model. */

  var V_REF = 150;                 /* mm/s in a 6 mm artery */

  function velocity(v) {
    var w = 0.5 * (v.w[0] + v.w[1]);
    return V_REF * Math.max(0.35, Math.min(1.5, Math.sqrt(w / 6)));
  }

  /* seconds from injection to the START of each opacified vessel */
  function arrivals(rootIds) {
    var open = opacified(rootIds), start = {}, queue = [];
    rootIds.forEach(function (id) {
      if (open[id] && start[id] === undefined) { start[id] = 0; queue.push(id); }
    });
    var kids = {};
    VESSELS.forEach(function (c) {
      if (c.parent && open[c.id]) (kids[c.parent] = kids[c.parent] || []).push(c);
    });
    while (queue.length) {
      var id = queue.shift(), v = BY_ID[id], vel = velocity(v);
      (kids[id] || []).forEach(function (c) {
        if (start[c.id] !== undefined) return;
        start[c.id] = start[id] + (c.parentDistance || 0) / vel;
        queue.push(c.id);
      });
    }
    return start;
  }

  /* When a nodule's blush begins: the moment contrast reaches the end of
     whatever feeds it. A feeder-type nodule (extravasation) waits for its
     one artery; a supplied one waits for the first perinodular branch. */
  function noduleArrival(f, start) {
    function endOf(id) {
      var v = BY_ID[id];
      if (!v || start[id] === undefined) return null;
      return start[id] + v.len3 / velocity(v);
    }
    if (f.feeder) {
      var hit = null;
      Object.keys(start).forEach(function (id) {
        if (id === f.feeder || id.replace(/^[lr]_/, '') === f.feeder) {
          var t = endOf(id);
          if (t !== null && (hit === null || t < hit)) hit = t;
        }
      });
      return hit;
    }
    var best = null;
    VESSELS.forEach(function (v) {
      if (v.fibroid !== f.id) return;
      var t = endOf(v.id);
      if (t !== null && (best === null || t < best)) best = t;
    });
    return best;
  }

  /* Walk the tree from an injection root: which vessels take contrast. */
  /* ---------- which procedure, and which prostatic origin ----------

     Held here rather than passed through every call, so the renderers can
     keep asking the model what is opacified without knowing that there is
     more than one procedure in it. */

  var ACTIVE_PROC = 'uae';

  /* Which anatomical variant is live, per procedure. The prostatic artery
     calls its variant an origin and has its own accessors, but it is the
     same mechanism underneath. */
  var ACTIVE_VARIANT = { uae: 0, pae: 4, ivc: 1, gi: 1, y90: 1, sae: 1, pe: 1 };

  var ORIGINS = [
    { n: 1, roman: 'I',   freq: '~29%', from: 'Anterior division',
      name: 'Common trunk with the superior vesical artery' },
    { n: 2, roman: 'II',  freq: '~15%', from: 'Anterior division',
      name: 'Anterior division, below the vesical origin' },
    { n: 3, roman: 'III', freq: '~19%', from: 'Obturator',
      name: 'From the obturator artery' },
    { n: 4, roman: 'IV',  freq: '~31%', from: 'Internal pudendal',
      name: 'From the internal pudendal artery' },
    { n: 5, roman: 'V',   freq: '~7%',  from: 'Other',
      name: 'Accessory pudendal or gluteal-pudendal trunk' }
  ];

  var CAVA_VARIANTS = [
    { n: 1, name: 'Standard',      freq: '~95%',
      detail: 'Preaortic left renal vein, entering just above the right.' },
    { n: 2, name: 'Retroaortic',   freq: '~2\u20133%',
      detail: 'Left renal vein passes behind the aorta and enters one to two levels lower.' },
    { n: 3, name: 'Circumaortic',  freq: '~2\u20138%',
      detail: 'A collar around the aorta: the posterior limb enters lower than the anterior one.' },
    { n: 4, name: 'Accessory RRV', freq: '~10%',
      detail: 'An extra right renal vein below the main one, which drops the landing zone.' },
    { n: 5, name: 'Duplicated',    freq: '~0.2\u20133%',
      detail: 'A left-sided cava joining the left renal vein. One filter does not protect both limbs.' }
  ];

  var BLEED_SOURCES = [
    { n: 1, name: 'Duodenal',   freq: 'GDA', feeder: 'gda', runLabel: 'Superselective GDA', center: [14, 2, 160], fov: 190,
      detail: 'Posterior duodenal ulcer eroding the gastroduodenal artery. The arcade means it has to be closed from both ends.' },
    { n: 2, name: 'Gastric',    freq: 'LGA', feeder: 'lgastric', runLabel: 'Superselective LGA', center: [-12, 4, 205], fov: 190,
      detail: 'Lesser-curve gastric ulcer off a left gastric branch. The stomach tolerates this well.' },
    { n: 3, name: 'Right colon', freq: 'RCA', feeder: 'right_colic', runLabel: 'Superselective RCA', center: [26, 4, 86], fov: 200,
      detail: 'Right-sided diverticular bleed. Fewer diverticula on the right, but they bleed harder.' },
    { n: 4, name: 'Sigmoid',    freq: 'SIG', feeder: 'sigmoid', runLabel: 'Superselective sigmoid', center: [-34, -2, 18], fov: 200,
      detail: 'Sigmoid diverticular bleed, reached through the inferior mesenteric.' },
    { n: 5, name: 'Angiodysplasia', freq: 'ICA', feeder: 'ileocolic', runLabel: 'Superselective ileocolic', center: [26, 8, 14], fov: 240,
      detail: 'Caecal angiodysplasia: a vascular tuft with an early draining vein, bleeding more slowly.' }
  ];

  var HEPATIC_VARIANTS = [
    { n: 1, name: 'Conventional', freq: 'most',
      detail: 'Right and left hepatic from the proper hepatic. Both lobes fill from a celiac or common hepatic injection.' },
    { n: 2, name: 'Replaced RHA', freq: '~10%',
      detail: 'Right hepatic from the superior mesenteric. The right lobe, and this tumour, are missing from the celiac run.' },
    { n: 3, name: 'Replaced LHA', freq: '~1\u201311%',
      detail: 'Left hepatic from the left gastric. The left lobe fills through a gastric vessel.' }
  ];

  var SPLENIC_INJURIES = [
    { n: 1, name: 'Pseudoaneurysm', freq: 'focal', feeder: 'spl_inf', runLabel: 'Superselective lower pole',
      center: [-74, -18, 212], fov: 170,
      detail: 'A single lower-pole pseudoaneurysm. Focal and angiographically clear: the case for a distal, selective approach.' },
    { n: 2, name: 'Extravasation', freq: 'focal', feeder: 'spl_sup', runLabel: 'Superselective upper pole',
      center: [-72, -20, 246], fov: 170,
      detail: 'Active extravasation from an upper-pole branch. Focal, but bleeding now.' },
    { n: 3, name: 'Multifocal', freq: 'shattered', feeder: 'splenic', runLabel: 'Selective splenic',
      center: [-50, -10, 220], fov: 240,
      detail: 'Several foci in both poles. The case for proximal embolization, which lowers splenic perfusion pressure across every territory at once.' },
    { n: 4, name: 'SA aneurysm', freq: 'elective', feeder: 'splenic', runLabel: 'Selective splenic',
      center: [-40, -4, 205], fov: 200,
      detail: 'A saccular aneurysm of the mid splenic artery, treated electively by excluding it.' }
  ];

  var PE_PATTERNS = [
    { n: 1, name: 'Saddle', freq: 'central',
      detail: 'Thrombus astride the bifurcation into both pulmonary arteries, with posterior basal cut-offs beyond.' },
    { n: 2, name: 'Both lower lobes', freq: 'lobar',
      detail: 'Thrombus in both lower lobe arteries, with lateral and posterior basal segments cut off.' },
    { n: 3, name: 'Right main', freq: 'occlusive',
      detail: 'Occlusive thrombus in the right pulmonary artery: the middle and lower lobes do not fill.' },
    { n: 4, name: 'After treatment', freq: 'patent',
      detail: 'The completion angiogram after thrombectomy: every lobe filling again.' }
  ];

  if (PATIENT_Y90) {
    HEPATIC_VARIANTS[0].name = 'This patient';
    HEPATIC_VARIANTS[0].freq = 'trifurcation';
    HEPATIC_VARIANTS[0].detail = 'This patient\u2019s CT: the common hepatic ends in a trifurcation, the left hepatic leaving just before the ' +
      'gastroduodenal and the right hepatic carrying on beyond it, with no proper hepatic trunk. Both lobes fill from a celiac or common hepatic run.';
    HEPATIC_VARIANTS[1].detail = 'Teaching variant placed on this patient: the right hepatic from the superior mesenteric. The right lobe, and any ' +
      'tumour in it, are missing from the celiac run.';
    HEPATIC_VARIANTS[2].detail = 'Teaching variant placed on this patient: the left hepatic from the left gastric. The left lobe fills through a gastric vessel.';
  }

  if (PATIENT_PE) {
    PE_PATTERNS[0].name = 'This patient';
    PE_PATTERNS[0].freq = 'saddle';
    PE_PATTERNS[0].detail = 'This patient\u2019s CT: a saddle embolus filling the proximal right pulmonary artery with contrast running ' +
      'around it, and the left pulmonary artery occluded from its origin, so the left lung does not perfuse.';
    PE_PATTERNS[3].detail = 'The completion angiogram after thrombectomy: both lungs filling. The left lung arteries are mirrored from the right, ' +
      'since the CT never showed them.';
  }

  var PROCEDURES = {
    uae: { id: 'uae', short: 'UAE', name: 'Uterine Artery Embolization',
           target: 'Uterus', defaultRun: 'pelvic' },
    pae: { id: 'pae', short: 'PAE', name: 'Prostatic Artery Embolization',
           target: 'Prostate', defaultRun: 'pae_pelvic' },
    ivc: { id: 'ivc', short: 'IVC', name: 'IVC Filter Placement',
           target: 'Inferior vena cava', defaultRun: 'ivc_cavogram',
           variants: 'CAVA_VARIANTS' },
    gi:  { id: 'gi',  short: 'GI',  name: 'GI Bleed Embolization',
           target: 'Bowel', defaultRun: 'gi_aorto',
           variants: 'BLEED_SOURCES' },
    y90: { id: 'y90', short: 'Y90', name: 'Y90 Radioembolization',
           target: 'Liver', defaultRun: 'y90_celiac',
           variants: 'HEPATIC_VARIANTS' },
    sae: { id: 'sae', short: 'SAE', name: 'Splenic Artery Embolization',
           target: 'Spleen', defaultRun: 'sae_celiac',
           variants: 'SPLENIC_INJURIES' },
    pe:  { id: 'pe', short: 'PE', name: 'Pulmonary Embolism Intervention',
           target: 'Lungs', defaultRun: 'pe_main',
           variants: 'PE_PATTERNS' }
  };

  function activeProc() { return ACTIVE_PROC; }
  function activeOrigin() { return ACTIVE_VARIANT.pae; }
  function activeVariant(proc) { return ACTIVE_VARIANT[proc || ACTIVE_PROC]; }

  function variantsFor(proc) {
    if (proc === 'ivc') return CAVA_VARIANTS;
    if (proc === 'gi') return BLEED_SOURCES;
    if (proc === 'y90') return HEPATIC_VARIANTS;
    if (proc === 'sae') return SPLENIC_INJURIES;
    if (proc === 'pe') return PE_PATTERNS;
    return null;
  }

  function setVariant(n) {
    var list = variantsFor(ACTIVE_PROC);
    if (!list) return ACTIVE_VARIANT[ACTIVE_PROC];
    n = Math.max(1, Math.min(list.length, Math.round(n) || 1));
    ACTIVE_VARIANT[ACTIVE_PROC] = n;
    /* The superselective run follows the bleeding source, since the whole
       point is that it is a different vessel each time. */
    var src = list[n - 1];
    if (ACTIVE_PROC === 'gi' && src && src.feeder && RUNS.gi_super) {
      RUNS.gi_super.roots = [src.feeder];
      RUNS.gi_super.label = src.runLabel || 'Superselective';
      if (src.centerFinal) { RUNS.gi_super.center = src.centerFinal.slice(); RUNS.gi_super.fov = src.fov; }
      else if (src.center) { RUNS.gi_super.center = tx(src.center); RUNS.gi_super.fov = src.fov; }
    }
    if (ACTIVE_PROC === 'sae' && src && RUNS.sae_super) {
      RUNS.sae_super.roots = [src.feeder];
      RUNS.sae_super.label = src.runLabel;
      RUNS.sae_super.center = tx(src.center);
      RUNS.sae_super.fov = src.fov;
    }
    if (ACTIVE_PROC === 'y90' && PATIENT_Y90) {
      var prh = n === 2 ? 'y_rha_repl' : 'y_rha', plh = n === 3 ? 'y_lha_repl' : 'y_lha';
      (PATIENT_Y90.reroot.right || []).forEach(function (id) { reparent(id, prh); });
      (PATIENT_Y90.reroot.left || []).forEach(function (id) { reparent(id, plh); });
      if (RUNS.y90_pha) RUNS.y90_pha.roots = [prh];
      if (RUNS.y90_left) RUNS.y90_left.roots = [plh];
    } else if (ACTIVE_PROC === 'y90') {
      var rh = n === 2 ? 'rha_repl' : 'rha', lh = n === 3 ? 'lha_repl' : 'lha';
      ['rha_ant', 'rha_post', 'cystic'].forEach(function (id) { reparent(id, rh); });
      ['lha_lat', 'mha'].forEach(function (id) { reparent(id, lh); });
      if (RUNS.y90_right) RUNS.y90_right.roots = [rh];
      if (RUNS.y90_left) RUNS.y90_left.roots = [lh];
    }
    return n;
  }

  /* Moves a branch onto another trunk that ends where it starts, keeping
     the contrast transit honest by re-measuring where it joins. */
  function reparent(id, parentId) {
    var v = BY_ID[id], p = BY_ID[parentId];
    if (!v || !p || v.parent === parentId) return;
    v.parent = parentId;
    v.parentDistance = closestOnPath(v.dense[0], p.dense).along;
  }

  function setProcedure(id) {
    if (PROCEDURES[id]) ACTIVE_PROC = id;
    return ACTIVE_PROC;
  }

  /* Re-roots the prostatic artery onto one of the five de Assis origins.
     All five segments are authored to end on the same point, so this is a
     change of parent and nothing downstream has to be rebuilt. */
  function setOrigin(n) {
    n = Math.max(1, Math.min(5, Math.round(n) || 4));
    ACTIVE_VARIANT.pae = n;
    ['l', 'r'].forEach(function (side) {
      var trunk = BY_ID[side + '_pa_trunk'];
      if (trunk) trunk.parent = side + '_pa_orig' + n;
    });
    return ACTIVE_VARIANT.pae;
  }

  /* Which side's target is actually opacified by the run on screen. The
     renderers all need this to decide whether to draw a blush, and the
     vessel that answers it differs by procedure. */
  function fedSides(open) {
    var keys = ACTIVE_PROC === 'pae' ? ['pa_trunk', 'pa_ant'] : ['ua_asc', 'ua_desc'];
    function lit(side) {
      return keys.some(function (k) { return !!open[side + '_' + k]; });
    }
    return { L: lit('l'), R: lit('r') };
  }

  var NO_ORGAN = { outline: [], depth: 0 };
  function organ() {
    if (ACTIVE_PROC === 'pae') return PROSTATE;
    /* neither a filter case nor a bleeding case has a target organ outline */
    if (ACTIVE_PROC === 'ivc' || ACTIVE_PROC === 'gi') return NO_ORGAN;
    return UTERUS;
  }
  /* Whether a nodule's supply is actually opacified by the run on screen.
     The paired organs answer it by side; an extravasation answers it by
     the single artery feeding it, which is what makes finding the right
     run the exercise rather than a formality. */
  function nodeFed(f, open) {
    if (f.feeder) {
      return Object.keys(open).some(function (id) {
        return id === f.feeder || id.replace(/^[lr]_/, '') === f.feeder;
      });
    }
    var fed = fedSides(open);
    return (f.supply || ['L', 'R']).some(function (sd) {
      return sd === 'L' ? fed.L : fed.R;
    });
  }

  /* a stain belongs to the procedures that draw it, shows on a run that
     opacifies any of its feeders, and arrives when the first one ends */
  function stainLive(st) { return st.procs.indexOf(ACTIVE_PROC) >= 0; }
  function stainFed(st, open) {
    return st.feeders.some(function (id) { return !!open[id] && drawable(BY_ID[id]); });
  }
  function stainArrival(st, start) {
    var hit = null;
    st.feeders.forEach(function (id) {
      var v = BY_ID[id];
      if (!v || start[id] === undefined) return;
      var t = start[id] + v.len3 / velocity(v);
      if (hit === null || t < hit) hit = t;
    });
    return hit === null ? null : hit + (st.delay || 0);
  }

  /* ---------- phases: arterial, parenchymal, venous ----------

     After the arteries a run shows the capillary (parenchymal) phase, the
     organs it feeds blushing as a haze, then the venous phase: from the
     spleen and bowel that is the splenic vein, SMV and IMV filling the portal
     vein (indirect portography). Transit is how long contrast takes from the
     organ's arteries to its draining vein; teaching numbers, like velocity().
     A vein fills from the arteries it accompanies (feeds: the end of each
     opacified artery plus the transit through its bed), from organs that
     drain into it, and from the veins that join it (links). */
  var V_VEIN = 85;                 /* mm/s */
  var TRANSIT = { spleen: 3.0, stomach: 4.0, pancreas: 4.0, duodenum: 4.0, small_bowel: 4.5,
                  colon: 5.0, kidney: 3.0, liver: 6.0 };

  function veinsLive() { return VEINS.length && ACTIVE_PROC === 'gi'; }

  /* {vein id: [{at, t}]}: where contrast enters each vein and when */
  function veinEntries(rootIds) { return veinFlow(rootIds).entries; }

  /* The same, with how much contrast each vein carries: a small territory
     returns a faint vein, a whole spleen or small bowel a dense one. The
     load is in units of a 1 mm artery's flow, summed downstream. */
  var VEIN_FULL_LOAD = 35;
  function veinFlow(rootIds) {
    var out = {}, load = {};
    if (!veinsLive()) return { entries: out, load: load };
    var open = opacified(rootIds), start = arrivals(rootIds), drainT = {}, drainW = {};
    STAINS.forEach(function (st) {
      if (!st.drain || !stainLive(st) || !stainFed(st, open)) return;
      var t = stainArrival(st, start);
      if (t === null) return;
      t += TRANSIT[st.organ] || 3;
      if (drainT[st.drain] === undefined || t < drainT[st.drain]) drainT[st.drain] = t;
      drainW[st.drain] = (drainW[st.drain] || 0) + (st.flow || 0);
    });
    VEINS.forEach(function (v) {
      var e = [], w = 0;
      v.drains.concat([v.id]).forEach(function (k) {
        if (drainT[k] === undefined) return;
        e.push({ at: 0, t: drainT[k], w: drainW[k] || 0 });
      });
      v.feeds.forEach(function (f) {
        var a = BY_ID[f.artery];
        if (!a || !open[f.artery] || start[f.artery] === undefined) return;
        e.push({ at: 0, t: start[f.artery] + a.len3 / velocity(a) + (f.transit || 3), w: 0.5 * a.w[1] * a.w[1] });
      });
      v.links.forEach(function (l) {
        var up = VEIN_BY_ID[l.src];
        var t = up ? veinTime(out[up.id] || [], l.from_at === undefined ? up.len : l.from_at) : Infinity;
        if (isFinite(t)) e.push({ at: l.at || 0, t: t, w: load[up.id] || 0 });
      });
      e.forEach(function (x) { w += x.w; });
      /* A trickle does not set the timing of a big vein: the portal vein on a
         celiac run fills with the splenic return, not with the first drop
         from the pancreatic head. Entries carrying less than a quarter of the
         vein's load still add to its density, but not to when it fills. */
      var top = e.reduce(function (m, x) { return Math.max(m, x.w); }, 0);
      out[v.id] = e.filter(function (x) { return x.w >= 0.25 * w || x.w === top; });
      load[v.id] = w;
    });
    return { entries: out, load: load };
  }
  function veinTime(entries, s) {
    var best = Infinity;
    entries.forEach(function (e) {
      if (s >= e.at - 0.01) best = Math.min(best, e.t + (s - e.at) / V_VEIN);
    });
    return best;
  }
  var VEIN_BY_ID = {};
  VEINS.forEach(function (v) { VEIN_BY_ID[v.id] = v; });
  VEINS.forEach(function (v) {
    v.links.forEach(function (l) {
      var up = VEIN_BY_ID[l.src];
      l.from_at = up && l.from_i !== undefined ? up.along[l.from_i] : undefined;
    });
  });

  /* Portal flow also opacifies the liver: the hepatogram of the late portal
     phase, fainter than an arterial stain. When contrast reaches the porta. */
  function portalArrival(entries) {
    var t = null;
    VEINS.forEach(function (v) {
      if (!v.hilum) return;
      var x = veinTime(entries[v.id] || [], v.len);
      if (isFinite(x) && (t === null || x < t)) t = x;
    });
    return t === null ? null : t + 1.2;
  }

  /* when each phase begins on this run, and when the last of it has washed
     out; null phases do not happen on it */
  function phases(rootIds) {
    var open = opacified(rootIds), start = arrivals(rootIds);
    var par = null, parEnd = 0, ven = null, venEnd = 0, ts = [];
    STAINS.forEach(function (st) {
      if (!st.parenchyma || !stainLive(st) || !stainFed(st, open)) return;
      var t = stainArrival(st, start);
      if (t === null) return;
      ts.push(t);
      parEnd = Math.max(parEnd, t + (st.dur || 8.5));
    });
    /* the phase is named for the bulk of the organs, not the first small
       territory near the catheter tip to blush */
    if (ts.length) { ts.sort(function (a, b) { return a - b; }); par = ts[Math.floor(ts.length / 2)]; }
    var ent = veinEntries(rootIds), pa = portalArrival(ent);
    if (pa !== null) parEnd = Math.max(parEnd, pa + 8.5);
    VEINS.forEach(function (v) {
      (ent[v.id] || []).forEach(function (e) {
        if (ven === null || e.t < ven) ven = e.t;
        venEnd = Math.max(venEnd, e.t + (v.len - e.at) / V_VEIN + 7.5);
      });
    });
    return { parenchymal: par === null ? null : par + 0.9, venous: ven === null ? null : ven + 0.6,
             end: Math.max(parEnd, venEnd) };
  }

  function nodules() {
    return FIBROIDS.filter(function (f) {
      if (f.proc !== ACTIVE_PROC) return false;
      if (f.variants && f.variants.indexOf(ACTIVE_VARIANT[f.proc]) < 0) return false;
      return true;
    });
  }

  /* A vessel is drawable when it belongs to the live procedure and, if it
     is one of the prostatic origin variants, when it is the live one. */
  function drawable(v) {
    /* With a patient model loaded, the GI case is that patient and nothing
       else: the authored aorta, iliacs and visceral tree stay out of it. */
    if (PATIENT && ACTIVE_PROC === 'gi' && !v.patient) return false;
    /* likewise the Y90 case with its patient: the authored hepatic tree stays out */
    if (PATIENT_Y90 && ACTIVE_PROC === 'y90' && !v.patient) return false;
    if (v.procs ? v.procs.indexOf(ACTIVE_PROC) < 0 : (v.proc && v.proc !== ACTIVE_PROC)) return false;
    if (v.origin && v.origin !== ACTIVE_VARIANT.pae) return false;
    if (v.variants &&
        v.variants.indexOf(ACTIVE_VARIANT[v.proc || ACTIVE_PROC]) < 0) return false;
    return true;
  }

  /* The level the filter has to clear: the lowest renal vein that is
     actually present in the live caval variant, read off the model rather
     than written down, so a variant that moves it cannot drift out of step. */
  function lowestRenalZ() {
    var z = null;
    VESSELS.forEach(function (v) {
      if (v.proc !== 'ivc' || !v.inflow || !/renal vein/i.test(v.name || '')) return;
      if (!drawable(v)) return;
      var caval = v.dense[0];
      if (z === null || caval[2] < z) z = caval[2];
    });
    return z;
  }

  /* a branch cut off by clot in the live pattern fills not at all, and
     neither does anything beyond it */
  function occluded(v) {
    return !!v.occluded && v.occluded.indexOf(ACTIVE_VARIANT[v.proc || ACTIVE_PROC]) >= 0;
  }

  function opacified(rootIds) {
    var ok = {};
    VESSELS.forEach(function (v) { if (drawable(v) && !occluded(v)) ok[v.id] = true; });
    var seen = {};
    var stack = rootIds.filter(function (id) { return ok[id]; });
    while (stack.length) {
      var id = stack.pop();
      if (seen[id]) continue;
      seen[id] = true;
      VESSELS.forEach(function (v) {
        if (v.parent === id && ok[v.id]) stack.push(v.id);
      });
    }
    return seen;
  }

  /* Catheter courses, built by stitching vessel centrelines together.
     Access is the right common femoral in every case. */
  function catheterPath(target) {
    function seg(id, from, to) {
      var v = BY_ID[id];
      if (!v) return [];
      var p = smooth(v.pts, 6);
      if (from > to) { p = p.slice().reverse(); var t = from; from = to; to = t; }
      return p.slice(Math.floor(from * (p.length - 1)), Math.ceil(to * (p.length - 1)) + 1);
    }
    var up = [].concat(
      seg('r_cfa', 1, 0), seg('r_eia', 1, 0), seg('r_cia', 1, 0)
    );

    if (target === 'left') {
      /* over the bifurcation to the contralateral side */
      return {
        guide: up.concat(seg('l_cia', 0, 1), seg('l_iia', 0, 1), seg('l_antdiv', 0, 0.55)),
        micro: seg('l_ua_desc', 0, 1).concat(seg('l_ua_trans', 0, 1), seg('l_ua_asc', 0, 0.18)),
        loop: false
      };
    }
    if (target === 'right') {
      /* Waltman loop: up into the distal aorta, reform, back down ipsilaterally */
      var apex = [[-4, -26, -4], [8, -22, 6], [14, -24, -6], [6, -28, -20], [-10, -29, -30]].map(tx);
      return {
        guide: up.concat(apex, seg('r_iia', 0, 1), seg('r_antdiv', 0, 0.55)),
        micro: seg('r_ua_desc', 0, 1).concat(seg('r_ua_trans', 0, 1), seg('r_ua_asc', 0, 0.18)),
        loop: true
      };
    }
    /* flush catheter in the distal aorta for the survey run */
    return { guide: up.concat([[-6, -26, -6], [-2, -26, 10], [1, -26, 26], [3, -26, 44]]), micro: null, loop: false };
  }

  /* ---------- injection runs ---------- */

  var RUNS = {
    aortogram: {
      proc: 'uae',
      label: 'Aortogram', short: 'AORTA',
      roots: ['aorta'], catheter: 'flush',
      fov: 470, center: tx([0, -26, -28]),
      caption: 'Flush aortogram, L3–L4. Survey run: iliac anatomy and ovarian artery size.'
    },
    pelvic: {
      proc: 'uae',
      label: 'Pelvic arteriogram', short: 'PELVIS',
      roots: ['l_cia', 'r_cia'], catheter: 'flush',
      fov: 360, center: tx([0, -26, -72]),
      caption: 'Both iliac systems. Sizes the uterine arteries and shows the fibroid blush.'
    },
    l_iia: {
      proc: 'uae',
      label: 'Left internal iliac', short: 'L-IIA',
      roots: ['l_iia'], catheter: 'left',
      fov: 300, center: tx([-17, -28, -80]),
      caption: 'Selective left hypogastric. Separate the anterior from the posterior division before you commit.'
    },
    r_iia: {
      proc: 'uae',
      label: 'Right internal iliac', short: 'R-IIA',
      roots: ['r_iia'], catheter: 'right',
      fov: 300, center: tx([17, -28, -80]),
      caption: 'Selective right hypogastric, reached with a Waltman loop from the right groin.'
    },
    l_ua: {
      proc: 'uae',
      label: 'Left uterine, selective', short: 'L-UA',
      roots: ['l_ua_desc'], catheter: 'left',
      fov: 190, center: tx([-12, -22, -92]),
      caption: 'Microcatheter in the transverse segment, distal to the cervicovaginal branch.'
    },
    r_ua: {
      proc: 'uae',
      label: 'Right uterine, selective', short: 'R-UA',
      roots: ['r_ua_desc'], catheter: 'right',
      fov: 190, center: tx([12, -22, -92]),
      caption: 'Right uterine run. Look for the tubal branch filling before you embolize.'
    },
    both_ua: {
      proc: 'uae',
      label: 'Both uterine arteries', short: 'BOTH',
      roots: ['l_ua_desc', 'r_ua_desc'], catheter: 'flush',
      fov: 220, center: tx([0, -22, -92]),
      caption: 'Both territories together — the crossover supply that makes unilateral embolization fail.'
    },

    /* ---------- prostatic artery embolization ---------- */
    pae_aorto: {
      proc: 'pae',
      label: 'Aortogram', short: 'AORTA',
      roots: ['aorta'], catheter: 'flush',
      fov: 470, center: tx([0, -26, -40]),
      caption: 'Flush aortogram. Iliac inflow and the tortuosity you will have to work through.'
    },
    pae_pelvic: {
      proc: 'pae',
      label: 'Pelvic arteriogram', short: 'PELVIS',
      roots: ['l_cia', 'r_cia'], catheter: 'flush',
      fov: 360, center: tx([0, -24, -92]),
      caption: 'Both iliac systems. Find the hypogastric divisions before hunting the prostatic origin.'
    },
    pae_l_iia: {
      proc: 'pae',
      label: 'Left internal iliac', short: 'L-IIA',
      roots: ['l_iia'], catheter: 'left',
      fov: 290, center: tx([-17, -26, -104]),
      caption: 'Selective left hypogastric in a steep ipsilateral oblique — the view that opens the prostatic origin.'
    },
    pae_r_iia: {
      proc: 'pae',
      label: 'Right internal iliac', short: 'R-IIA',
      roots: ['r_iia'], catheter: 'right',
      fov: 290, center: tx([17, -26, -104]),
      caption: 'Selective right hypogastric. Same trick, mirrored: oblique toward the side you are studying.'
    },
    pae_l_pa: {
      proc: 'pae',
      label: 'Left prostatic, selective', short: 'L-PA',
      roots: ['l_pa_trunk'], catheter: 'left',
      fov: 165, center: tx([-18, -13, -133]),
      caption: 'Microcatheter in the left prostatic artery, distal to the anastomoses.'
    },
    pae_r_pa: {
      proc: 'pae',
      label: 'Right prostatic, selective', short: 'R-PA',
      roots: ['r_pa_trunk'], catheter: 'right',
      fov: 165, center: tx([18, -13, -133]),
      caption: 'Right prostatic run. Check the rectal and penile connections before any particle goes in.'
    },
    pae_both_pa: {
      proc: 'pae',
      label: 'Both prostatic arteries', short: 'BOTH',
      roots: ['l_pa_trunk', 'r_pa_trunk'], catheter: 'flush',
      fov: 215, center: tx([0, -12, -138]),
      caption: 'Both sides together, with the intraprostatic crossover that makes one side look like it feeds the whole gland.'
    },

    /* ---------- IVC filter placement ---------- */
    ivc_cavogram: {
      proc: 'ivc', conc: 0.2,
      label: 'Cavogram', short: 'CAVA',
      roots: ['l_civ', 'r_civ'], catheter: 'flush',
      fov: 350, center: tx([3, -16, 86]),
      caption: 'Injected low and running cranially. The washout where the renal veins enter is the landmark everything else is measured from.'
    },
    ivc_iliac: {
      proc: 'ivc', conc: 0.2,
      label: 'Iliocaval confluence', short: 'ILIAC',
      roots: ['l_civ', 'r_civ'], catheter: 'flush',
      fov: 250, center: tx([2, -22, -14]),
      caption: 'The confluence, and the left common iliac vein crossing behind the right common iliac artery.'
    },
    ivc_landing: {
      proc: 'ivc', conc: 0.2,
      label: 'Landing zone', short: 'LANDING',
      roots: ['l_civ', 'r_civ'], catheter: 'flush',
      fov: 190, center: tx([5, -14, 104]),
      caption: 'Coned to the infrarenal cava. Measure the diameter here and read the lowest renal inflow off the same run.'
    },
    ivc_supra: {
      proc: 'ivc', conc: 0.2,
      label: 'Suprarenal cava', short: 'SUPRA',
      roots: ['l_civ', 'r_civ'], catheter: 'flush',
      fov: 300, center: tx([10, -11, 180]),
      caption: 'The cava above the renals, up to the hepatic veins. Where a suprarenal filter goes when the infrarenal cava is unusable.'
    },

    /* ---------- GI bleed embolization ---------- */
    gi_aorto: {
      proc: 'gi',
      label: 'Visceral aortogram', short: 'AORTA',
      roots: ['aorta'], catheter: 'flush',
      fov: 470, center: tx([-2, -8, 140]),
      caption: 'Survey of the three visceral origins. A lateral is what actually opens them; on an AP run they sit on the aorta.'
    },
    gi_celiac: {
      proc: 'gi',
      label: 'Celiac', short: 'CELIAC',
      roots: ['celiac'], catheter: 'flush',
      fov: 320, center: tx([-6, 0, 190]),
      caption: 'Left gastric, splenic and common hepatic. Where an upper GI bleed is found, and where a gastric ulcer is treated.'
    },
    gi_cha: {
      proc: 'gi',
      label: 'Common hepatic', short: 'CHA',
      roots: ['chepatic'], catheter: 'flush',
      fov: 210, center: tx([16, 4, 170]),
      caption: 'The gastroduodenal artery and its division from the proper hepatic. Coned for a duodenal bleed.'
    },
    gi_sma: {
      proc: 'gi',
      label: 'Superior mesenteric', short: 'SMA',
      roots: ['sma'], catheter: 'flush',
      fov: 310, center: tx([4, 8, 54]),
      caption: 'Jejunal and ileal branches, then the ileocolic, right colic and middle colic with the marginal artery joining them, from the caecum to the mid transverse colon.'
    },
    gi_ima: {
      proc: 'gi',
      label: 'Inferior mesenteric', short: 'IMA',
      roots: ['ima'], catheter: 'flush',
      fov: 320, center: tx([-20, -4, 18]),
      caption: 'Left colic, the sigmoid arteries and the superior rectal, with the marginal artery running up to the splenic flexure. Small vessel, easily passed over on a survey run.'
    },
    gi_super: {
      proc: 'gi',
      label: 'Superselective GDA', short: 'SUPER',
      roots: ['gda'], catheter: 'flush',
      fov: 190, center: tx([14, 2, 160]),
      caption: 'Microcatheter at the bleeding point. The run that has to show extravasation before anything is deployed.'
    },

    /* ---------- pulmonary embolism ---------- */
    pe_main: {
      proc: 'pe', conc: 0.24,
      label: 'Main pulmonary', short: 'MPA',
      roots: ['pa_main'], catheter: 'flush',
      fov: 380, center: tx([0, 0, 430]),
      caption: 'Pigtail in the main pulmonary artery. Both lungs at once: central filling defects, and lobes or segments that do not fill.'
    },
    pe_right: {
      proc: 'pe', conc: 0.24,
      label: 'Right pulmonary', short: 'RPA',
      roots: ['rpa'], catheter: 'flush',
      fov: 300, center: tx([34, 0, 430]),
      caption: 'Selective right pulmonary artery. The upper lobe trunk, the interlobar artery, and the middle and lower lobe branches.'
    },
    pe_left: {
      proc: 'pe', conc: 0.24,
      label: 'Left pulmonary', short: 'LPA',
      roots: ['lpa'], catheter: 'flush',
      fov: 300, center: tx([-34, -6, 430]),
      caption: 'Selective left pulmonary artery, arching over the left main bronchus to the upper lobe, lingula and lower lobe.'
    },

    /* ---------- splenic artery embolization ---------- */
    sae_celiac: {
      proc: 'sae',
      label: 'Celiac', short: 'CELIAC',
      roots: ['celiac'], catheter: 'flush',
      fov: 330, center: tx([-30, -2, 212]),
      caption: 'The whole celiac territory: confirms the splenic artery, its course along the pancreas, and the injury before going selective.'
    },
    sae_splenic: {
      proc: 'sae',
      label: 'Selective splenic', short: 'SPLENIC',
      roots: ['splenic'], catheter: 'flush',
      fov: 250, center: tx([-44, -8, 214]),
      caption: 'The splenic artery from origin to hilum. Find the dorsal pancreatic and great pancreatic origins: proximal embolization goes between them.'
    },
    sae_super: {
      proc: 'sae',
      label: 'Superselective lower pole', short: 'SUPER',
      roots: ['spl_inf'], catheter: 'flush',
      fov: 170, center: tx([-74, -18, 212]),
      caption: 'Microcatheter in the injured branch. The run that confirms the target before anything is deployed.'
    },

    /* ---------- Y90 radioembolization ---------- */
    y90_aorto: {
      proc: 'y90',
      label: 'Aortogram', short: 'AORTA',
      roots: ['aorta'], catheter: 'flush',
      fov: 480, center: tx([4, -6, 180]),
      caption: 'Flush aortogram above the celiac. Celiac and superior mesenteric origins, a replaced hepatic artery, and the liver and spleen staining late. A lateral opens the origins.'
    },
    y90_celiac: {
      proc: 'y90',
      label: 'Celiac', short: 'CELIAC',
      roots: ['celiac'], catheter: 'flush',
      fov: 390, center: tx([6, 4, 226]),
      caption: 'The map: left gastric, splenic and common hepatic, and whether both lobes fill from here. In a replaced right hepatic, the right lobe and its tumour are missing from this run.'
    },
    y90_cha: {
      proc: 'y90',
      label: 'Common hepatic', short: 'CHA',
      roots: ['chepatic'], catheter: 'flush',
      fov: 240, center: tx([22, 8, 202]),
      caption: 'Magnified common hepatic run: the gastroduodenal and right gastric origins, the two vessels most likely to carry spheres to the bowel.'
    },
    y90_pha: {
      proc: 'y90',
      label: 'Proper hepatic', short: 'PHA',
      roots: ['phepatic'], catheter: 'flush',
      fov: 280, center: tx([34, 8, 228]),
      caption: 'Both lobes from beyond the gastroduodenal. The right gastric often leaves here, so the position still has to be checked against it.'
    },
    y90_right: {
      proc: 'y90',
      label: 'Right hepatic', short: 'RHA',
      roots: ['rha'], catheter: 'flush',
      fov: 230, center: tx([64, 4, 238]),
      caption: 'Lobar position for a right-lobe tumour. The cystic artery leaves this trunk; a position beyond it spares the gallbladder.'
    },
    y90_left: {
      proc: 'y90',
      label: 'Left hepatic', short: 'LHA',
      roots: ['lha'], catheter: 'flush',
      fov: 220, center: tx([8, 26, 232]),
      caption: 'Left lobe and segment 4. The falciform artery can leave the middle hepatic and carry spheres to the anterior abdominal wall.'
    },
    y90_sma: {
      proc: 'y90',
      label: 'Superior mesenteric', short: 'SMA',
      roots: ['sma'], catheter: 'flush',
      fov: 340, center: tx([16, 0, 182]),
      caption: 'Run to find a replaced or accessory right hepatic. In a replaced right hepatic, the right lobe fills from here.'
    }
  };

  /* ---------- the GI case on a patient's anatomy ----------
     Same runs, same steps, same bleeding sources; the roots, fields of view
     and bleeding points move onto the patient's vessels. */
  /* The PE case on the patient: same runs, centred on this patient's lungs. */
  if (PATIENT_PE) {
    ['pe_main', 'pe_right', 'pe_left'].forEach(function (k) {
      var r = RUNS[k], pr = (PATIENT_PE.runs || {})[k];
      if (r && pr) { r.center = pr.center.slice(); r.fov = pr.fov; }
    });
    RUNS.pe_main.caption = 'Pigtail in this patient\u2019s main pulmonary artery. The right lung fills around a large filling defect ' +
      'at the bifurcation; the left pulmonary artery stops at its origin and the left lung stays dark.';
    RUNS.pe_left.caption = 'Selective left pulmonary artery. On this patient only a stump fills before the occlusion; after ' +
      'thrombectomy the left lung arteries (mirrored from the right) fill.';
  }

  /* The Y90 case on the patient: same runs and steps, rooted on this
     patient's arteries and centred on what each one fills. This patient has
     no proper hepatic artery, so the run that would sit in it sits just
     beyond the gastroduodenal, in the right hepatic. */
  if (PATIENT_Y90) {
    var YROOT = { y90_aorto: 'y_aorta', y90_celiac: 'y_celiac', y90_cha: 'y_chepatic', y90_pha: 'y_rha',
                  y90_right: 'y_rha_d', y90_left: 'y_lha', y90_sma: 'y_sma' };
    Object.keys(YROOT).forEach(function (k) {
      var r = RUNS[k], pr = (PATIENT_Y90.runs || {})[k];
      if (!r) return;
      r.roots = [YROOT[k]];
      r.total = Y90_RUN;
      if (pr) { r.center = pr.center.slice(); r.fov = pr.fov; }
    });
    RUNS.y90_pha.label = 'Beyond the GDA'; RUNS.y90_pha.short = 'RHA';
    RUNS.y90_right.label = 'Right hepatic, beyond cystic'; RUNS.y90_right.short = 'RHA-D';
    RUNS.y90_aorto.caption = 'Flush aortogram from the top of this patient\u2019s scan, just above the celiac. The celiac and superior mesenteric ' +
      'origins, the renals, then the liver, spleen and kidneys staining late. A lateral opens the origins.';
    RUNS.y90_celiac.caption = 'The map: left gastric, splenic and common hepatic. In this patient the common hepatic ends in a trifurcation ' +
      '(left hepatic, gastroduodenal, right hepatic). In a replaced right hepatic the right lobe, and any tumour in it, are missing from this run.';
    RUNS.y90_cha.caption = 'Magnified common hepatic run: the left hepatic leaving just before the gastroduodenal, the right gastric off the left ' +
      'hepatic, and the gastroduodenal itself. The vessels most likely to carry spheres to the bowel.';
    RUNS.y90_pha.caption = 'Microcatheter just beyond the gastroduodenal origin. This patient has no proper hepatic: the left hepatic has already ' +
      'left, so only the right lobe fills, with the cystic artery to the gallbladder.';
    RUNS.y90_right.caption = 'Lobar right position beyond the cystic origin: the right lobe without the gallbladder.';
    RUNS.y90_left.caption = 'Left hepatic: the lateral section and segment 4. The right gastric leaves its first centimetre and the falciform ' +
      'leaves the segment 4 branch, so the position has to be beyond both.';
    RUNS.y90_sma.caption = 'Superior mesenteric: no hepatic branch in this patient. In the replaced right hepatic variant the right lobe fills from here.';
  }

  if (PATIENT) {
    var PROOT = { gi_aorto: 'p_aorta', gi_celiac: 'p_celiac', gi_cha: 'p_cha', gi_sma: 'p_sma', gi_ima: 'p_ima' };
    Object.keys(PROOT).forEach(function (k) {
      var r = RUNS[k], pr = (PATIENT.runs || {})[k];
      if (!r) return;
      r.roots = [PROOT[k]];
      if (pr) { r.center = pr.center.slice(); r.fov = pr.fov; }
    });
    /* A flush aortogram spreads its bolus over every branch, so the veins it
       returns are fainter than after a selective injection. */
    RUNS.gi_aorto.venous = 0.5;
    /* With organs and portal return modelled, say what the late frames show. */
    if (VEINS.length) {
      var LATE = {
        gi_celiac: ' Keep filming: the spleen and liver blush, then the splenic vein carries contrast into the portal vein.',
        gi_cha: ' The liver blushes after the hepatic arteries; only the gastroduodenal territory returns, faintly, to the portal vein.',
        gi_sma: ' Film into the venous phase: the mesenteric veins gather into the SMV and fill the portal vein.',
        gi_ima: ' Late on, the inferior mesenteric vein climbs to the left of the aorta to the splenic vein.'
      };
      Object.keys(LATE).forEach(function (k) { if (RUNS[k]) RUNS[k].caption += LATE[k]; });
    }
    RUNS.gi_aorto.caption = 'Flush aortogram from just above the celiac. This patient\u2019s three visceral origins, the renals and the iliac inflow. A lateral is what opens the origins; on an AP run they sit on the aorta.';
    (PATIENT.bleeds || []).forEach(function (b) {
      var src = BLEED_SOURCES[b.n - 1];
      if (!src) return;
      src.feeder = b.feeder; src.runLabel = b.runLabel || src.runLabel;
      src.centerFinal = b.center.slice(); src.fov = b.fov;
    });
    var first = BLEED_SOURCES[0];
    RUNS.gi_super.roots = [first.feeder];
    RUNS.gi_super.label = first.runLabel;
    RUNS.gi_super.center = first.centerFinal.slice();
    RUNS.gi_super.fov = first.fov;
  }

  /* ---------- standard working projections ---------- */

  var PRESETS = [
    { proc: 'uae', id: 'ap',     name: 'AP pelvis',     lao: 0,   cra: 0,   note: 'Survey only. The internal iliac divisions overlap here.' },
    { proc: 'uae', id: 'lao30',  name: 'LAO 30',        lao: 30,  cra: 0,   note: 'Contralateral oblique for the RIGHT internal iliac. Opens a bifurcating trunk.' },
    { proc: 'uae', id: 'rao30',  name: 'RAO 30',        lao: -30, cra: 0,   note: 'Contralateral oblique for the LEFT internal iliac.' },
    { proc: 'uae', id: 'lao20c', name: 'LAO 20 CAU 10', lao: 20,  cra: -10, note: 'Ipsilateral view for a LEFT uterine artery arising high on the main trunk.' },
    { proc: 'uae', id: 'rao20c', name: 'RAO 20 CAU 10', lao: -20, cra: -10, note: 'Ipsilateral view for a RIGHT uterine artery arising high on the main trunk.' },
    { proc: 'uae', id: 'lao45',  name: 'LAO 45',        lao: 45,  cra: 0,   note: 'Steep oblique when the anterior division branches stay stacked at 30.' },
    { proc: 'uae', id: 'cra20',  name: 'AP CRA 20',     lao: 0,   cra: 20,  note: 'Opens the aortic bifurcation and the ovarian origins on a survey run.' },
    { proc: 'uae', id: 'lat',    name: 'Lateral',       lao: 90,  cra: 0,   note: 'Separates anterior from posterior division absolutely. Rarely used, always decisive.' },

    /* PAE works the opposite way round from UAE: you oblique TOWARD the
       side you are studying. The ipsilateral anterior oblique splays the
       anterior division and lifts the prostatic origin off the vesical and
       pudendal branches it otherwise sits on top of. */
    { proc: 'pae', id: 'pae_ap',    name: 'AP pelvis',     lao: 0,   cra: 0,   note: 'Survey. The prostatic origin is almost never open on an AP run — it sits on top of the vesical and pudendal branches.' },
    { proc: 'pae', id: 'pae_lao35', name: 'LAO 35',        lao: 35,  cra: 0,   note: 'Ipsilateral oblique for the LEFT prostatic artery. The workhorse projection: it opens the origin off the anterior division.' },
    { proc: 'pae', id: 'pae_rao35', name: 'RAO 35',        lao: -35, cra: 0,   note: 'Ipsilateral oblique for the RIGHT prostatic artery.' },
    { proc: 'pae', id: 'pae_lao55', name: 'LAO 55',        lao: 55,  cra: 0,   note: 'Steep left oblique when 35 leaves the origin still stacked on the pudendal.' },
    { proc: 'pae', id: 'pae_rao55', name: 'RAO 55',        lao: -55, cra: 0,   note: 'Steep right oblique, same purpose.' },
    { proc: 'pae', id: 'pae_laoc',  name: 'LAO 35 CAU 10', lao: 35,  cra: -10, note: 'A little caudal tilt separates the prostatic branches from the bladder base.' },
    { proc: 'pae', id: 'pae_lat',   name: 'Lateral',       lao: 90,  cra: 0,   note: 'Separates the anterior from the posterior prostatic branch, and shows how far behind the symphysis the gland sits.' },

    /* A cavogram is an AP study. The obliques are for the variants: a
       duplicated limb hides on the spine, and a retroaortic vein is a
       depth question an AP run cannot answer. */
    { proc: 'ivc', id: 'ivc_ap',    name: 'AP cavogram',   lao: 0,   cra: 0,   note: 'The standard projection. Renal inflow, caval diameter and the landing zone all read off this one run.' },
    { proc: 'ivc', id: 'ivc_lao15', name: 'LAO 15',        lao: 15,  cra: 0,   note: 'Lifts a duplicated or left-sided limb off the vertebral column, where an AP run superimposes it.' },
    { proc: 'ivc', id: 'ivc_rao15', name: 'RAO 15',        lao: -15, cra: 0,   note: 'Rolls the cava off the spine the other way, and opens the iliocaval confluence.' },
    { proc: 'ivc', id: 'ivc_cau10', name: 'AP CAU 10',     lao: 0,   cra: -10, note: 'Opens the confluence when the iliac veins are foreshortened on a straight AP.' },
    { proc: 'ivc', id: 'ivc_lat',   name: 'Lateral',       lao: 90,  cra: 0,   note: 'Settles whether a left renal vein runs in front of the aorta or behind it \u2014 the thing an AP cavogram cannot tell you.' },

    /* The visceral vessels leave the FRONT of the aorta, so a lateral is
       the projection that opens their origins. An AP aortogram stacks all
       three on the aortic shadow. */
    { proc: 'gi', id: 'gi_ap',    name: 'AP',            lao: 0,   cra: 0,   note: 'Standard for the branches once you are selective. Poor for the origins.' },
    { proc: 'gi', id: 'gi_lat',   name: 'Lateral',       lao: 90,  cra: 0,   note: 'The projection for the celiac and superior mesenteric origins. They arise anteriorly, so only a lateral lifts them off the aorta.' },
    { proc: 'gi', id: 'gi_rao20', name: 'RAO 20',        lao: -20, cra: 0,   note: 'Opens the gastroduodenal off the common hepatic and separates it from the proper hepatic.' },
    { proc: 'gi', id: 'gi_lao20', name: 'LAO 20',        lao: 20,  cra: 0,   note: 'Rolls the mesenteric branches off the spine when they overlie it.' },
    { proc: 'pe', id: 'pe_ap',      name: 'AP',            lao: 0,   cra: 0,   note: 'Survey. Central clot and lobar cut-offs read straight on; overlapping lower lobe branches may need an oblique.' },
    { proc: 'pe', id: 'pe_rao30',   name: 'RAO 30',        lao: -30, cra: 0,   note: 'Swings the lower lobe branches apart from each other and from the heart. Use Find best view for the branch you need.' },
    { proc: 'pe', id: 'pe_lao30',   name: 'LAO 30',        lao: 30,  cra: 0,   note: 'The opposite swing.' },
    { proc: 'pe', id: 'pe_cra15',   name: 'AP CRA 15',     lao: 0,   cra: 15,  note: 'Lowers anterior branches relative to posterior ones; separates the middle lobe and lingula from the lower lobes.' },
    { proc: 'sae', id: 'sae_ap',    name: 'AP',            lao: 0,   cra: 0,   note: 'Survey. The splenic artery runs left along the pancreas and its course is usually readable straight on.' },
    { proc: 'sae', id: 'sae_lao25', name: 'LAO 25',        lao: 25,  cra: 0,   note: 'Rolls the hilar branches apart when they stack. Use Find best view for the origin you need.' },
    { proc: 'sae', id: 'sae_rao25', name: 'RAO 25',        lao: -25, cra: 0,   note: 'The opposite swing, for the pancreatic branches off the proximal splenic artery.' },
    { proc: 'sae', id: 'sae_lat',   name: 'Lateral',       lao: 90,  cra: 0,   note: 'Opens the celiac origin off the front of the aorta.' },
    { proc: 'y90', id: 'y90_ap',    name: 'AP',            lao: 0,   cra: 0,   note: 'Survey. The gastroduodenal and right gastric origins often sit on the hepatic artery here; swing until they separate.' },
    { proc: 'y90', id: 'y90_rao30', name: 'RAO 30',        lao: -30, cra: 0,   note: 'Swings the hepatic artery and its branches one way. Use Find best view to see whether this or LAO opens the origin you need.' },
    { proc: 'y90', id: 'y90_lao30', name: 'LAO 30',        lao: 30,  cra: 0,   note: 'The opposite swing. One of the two obliques usually lifts the right gastric off the proper hepatic.' },
    { proc: 'y90', id: 'y90_cau20', name: 'AP CAU 20',     lao: 0,   cra: -20, note: 'Lifts anterior branches (falciform, segment 3) relative to posterior ones.' },
    { proc: 'y90', id: 'y90_lat',   name: 'Lateral',       lao: 90,  cra: 0,   note: 'Opens the celiac and superior mesenteric origins off the front of the aorta, and separates anterior from posterior segmental branches.' },
    { proc: 'gi', id: 'gi_cra15', name: 'AP CRA 15',     lao: 0,   cra: 15,  note: 'Opens the superior mesenteric trunk and its proximal branches where they foreshorten on a straight AP.' }
  ];

  var GROUPS = {
    aorta:   { name: 'Aorta',              tint: '#c9d6dc' },
    iliac:   { name: 'Iliac',              tint: '#a8c4d4' },
    ant:     { name: 'Anterior division',  tint: '#8fc8bd' },
    post:    { name: 'Posterior division', tint: '#b6a6cf' },
    uterine: { name: 'Uterine',            tint: '#f2e9d8' },
    ovarian: { name: 'Ovarian',            tint: '#e8a76b' },
    prostate:{ name: 'Prostatic',          tint: '#7fb0d8' },
    celiac:  { name: 'Celiac',             tint: '#d8a85f' },
    mesenteric:{ name: 'Mesenteric',       tint: '#8fbf7a' },
    cava:    { name: 'Cava / iliac vein',  tint: '#8ba3c9' },
    hepatic: { name: 'Hepatic',            tint: '#c98a6a' },
    pulmonary: { name: 'Pulmonary arterial', tint: '#8fa6d6' },
    renal:   { name: 'Renal / tributary',  tint: '#6f9f8e' },
    bladder: { name: 'Vesical',            tint: '#d4908f' },
    round:   { name: 'Round ligament',     tint: '#9fb5a0' },
    wall:    { name: 'Abdominal wall',     tint: '#c3d17a' }
  };

  global.UAEModel = {
    VESSELS: VESSELS, BY_ID: BY_ID, FIBROIDS: FIBROIDS, UTERUS: UTERUS,
    PROSTATE: PROSTATE,
    BONES: BONES, RUNS: RUNS, PRESETS: PRESETS, GROUPS: GROUPS,
    PROCEDURES: PROCEDURES, ORIGINS: ORIGINS, CAVA_VARIANTS: CAVA_VARIANTS,
    BLEED_SOURCES: BLEED_SOURCES, HEPATIC_VARIANTS: HEPATIC_VARIANTS, SPLENIC_INJURIES: SPLENIC_INJURIES, PE_PATTERNS: PE_PATTERNS,
    variantsFor: variantsFor,
    setProcedure: setProcedure, activeProc: activeProc,
    setOrigin: setOrigin, activeOrigin: activeOrigin,
    setVariant: setVariant, activeVariant: activeVariant,
    lowestRenalZ: lowestRenalZ,
    organ: organ, nodules: nodules, drawable: drawable, fedSides: fedSides,
    nodeFed: nodeFed,
    opacified: opacified, arrivals: arrivals, velocity: velocity,
    noduleArrival: noduleArrival,
    STAINS: STAINS, stainLive: stainLive, stainFed: stainFed, stainArrival: stainArrival,
    VEINS: VEINS, V_VEIN: V_VEIN, veinsLive: veinsLive, veinEntries: veinEntries, veinTime: veinTime,
    portalArrival: portalArrival, veinFlow: veinFlow, VEIN_FULL_LOAD: VEIN_FULL_LOAD,
    phases: phases, PATIENT_BONES: PATIENT_BONES, PATIENT_SOFT: PATIENT_SOFT,
    PATIENT_SKELETON: PATIENT_SKELETON, PATIENT_SOFT_BY: PATIENT_SOFT_BY,
    PATIENT_PE: PATIENT_PE ? PATIENT_PE.meta : null,
    PATIENT_Y90: PATIENT_Y90 ? PATIENT_Y90.meta : null, TUMOURS: TUMOURS, Y90_SEED: Y90_SEED,
    PATIENT: PATIENT ? PATIENT.meta : null,
    smooth: smooth, sub: sub, add: add, mul: mul, norm: norm, cross: cross, lerp3: lerp3
  };
})(window);
