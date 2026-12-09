/* ------------------------------------------------------------------
   gl.js — the angiogram, rendered the way the image actually forms

   Three passes, after the architecture a real fluoro pipeline uses:

     1. Every opacified vessel is a closed tube mesh. Rendering it with
        additive blending and a per-fragment sign from gl_FrontFacing
        accumulates (exit - entry) along each ray, which is the path
        length through contrast at that pixel. Bone and soft tissue get
        their own buffers.
     2. The composite shader turns those path lengths into transmission
        by Beer-Lambert with a separate mu per material, then adds the
        things that stop a real detector from being ideal: veiling
        glare, quantum noise that scales with signal, focal-spot
        penumbra on the contrast column, and a much wider blur on bone
        and soft tissue, which after an imperfect mask subtraction
        survive as a low-frequency ghost rather than as edges.
     3. Window, level and gamma map that to the display.

   Geometry is cone-beam from a point source at a real source-to-image
   distance, so magnification grows with distance from the detector.

   Depths are offset by each mesh's distance from the source before they are
   summed. For a closed surface the signs cancel, so a constant offset
   leaves the thickness unchanged while keeping the accumulated values
   near zero, where half-float precision is good.
   ------------------------------------------------------------------ */

(function (global) {
  'use strict';

  var M = global.UAEModel;

  var SID = 1050;   /* source to image, mm */
  var SOD = 750;    /* source to isocentre, mm */

  /* linear attenuation, per mm. Iodine is the real thing; bone and soft
     tissue are scaled down to what survives an imperfect mask subtraction. */
  /* Where the perspective eye sits. In this model frame (y = posterior,
     after ROLL_180) the camera sits at o - c * SOD, so
       +1  eye at the DETECTOR, in front of the patient: anterior vessels
           magnify most.
       -1  eye at the TUBE, behind the patient: posterior vessels magnify
           most, as on a real C-arm. Needs DISPLAY_MIRROR to keep her left
           on the image right.
     The image has two depth cues, and they have to agree or the picture
     flips between AP and PA from one look to the next (a Necker cube):
     magnification, which says the bigger side is nearer, and the drag,
     where the eye takes whatever follows the cursor as the near surface.
     app.js DRAG_SENSE makes the anterior surface follow the cursor, so the
     magnification must favour anterior too: +1. With -1 (December 2026
     to this change) the two cues disagreed. On tight selective runs the
     magnification is too small to matter and the drag won, so they read
     AP; on the wide visceral, Y90 and pelvic aortograms the superior
     gluteals and the back of the pelvis swell by up to 16% of the field,
     the magnification won, and the run intermittently read PA. Flipping
     either cue alone fixes it; this one keeps the drag the user approved. */
  var DETECTOR_SIDE = 1;

  /* Reads the image from the detector side rather than from the tube,
     which puts the patient's left back on the image right. Needed only
     with DETECTOR_SIDE -1. */
  var DISPLAY_MIRROR = 0;

  var EYE_DIST = SOD;

  var MU_IODINE = 0.46;      /* undiluted contrast column, selective injection */
  var MU_BONE   = 0.0024;    /* what survives an imperfect mask */
  var PATIENT_BONE_DENSITY = 3.2;
  var MU_SOFT   = 0.0005;

  /* ---------- small vector helpers ---------- */
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function nrm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function rotAxis(v, k, t) {
    var c = Math.cos(t), s = Math.sin(t), kv = dot(k, v);
    return [v[0] * c + (k[1] * v[2] - k[2] * v[1]) * s + k[0] * kv * (1 - c),
            v[1] * c + (k[2] * v[0] - k[0] * v[2]) * s + k[1] * kv * (1 - c),
            v[2] * c + (k[0] * v[1] - k[1] * v[0]) * s + k[2] * kv * (1 - c)];
  }

  /* ---------- a closed, tapering tube around a centreline ---------- */
  function tubeRings(pts, radii, seg) {
    var N = pts.length, i, j;
    var tan = [], nor = [], bin = [];
    for (i = 0; i < N; i++) {
      var a = pts[Math.max(0, i - 1)], b = pts[Math.min(N - 1, i + 1)];
      var t = sub(b, a);
      if (Math.hypot(t[0], t[1], t[2]) < 1e-6) t = [0, 0, 1];
      tan.push(nrm(t));
    }
    var up = Math.abs(tan[0][2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    nor[0] = nrm(cross(tan[0], up));
    bin[0] = nrm(cross(tan[0], nor[0]));
    for (i = 1; i < N; i++) {
      var v = cross(tan[i - 1], tan[i]);
      var n = nor[i - 1];
      if (Math.hypot(v[0], v[1], v[2]) > 1e-7) {
        var ang = Math.acos(Math.max(-1, Math.min(1, dot(tan[i - 1], tan[i]))));
        n = rotAxis(n, nrm(v), ang);
      }
      var d = dot(n, tan[i]);
      n = nrm([n[0] - tan[i][0] * d, n[1] - tan[i][1] * d, n[2] - tan[i][2] * d]);
      nor[i] = n;
      bin[i] = nrm(cross(tan[i], n));
    }

    var pos = [];
    for (i = 0; i < N; i++) {
      for (j = 0; j <= seg; j++) {
        var th = j / seg * Math.PI * 2;
        var c = Math.cos(th), s = Math.sin(th), r = radii[i];
        pos.push(pts[i][0] + (nor[i][0] * c + bin[i][0] * s) * r,
                 pts[i][1] + (nor[i][1] * c + bin[i][1] * s) * r,
                 pts[i][2] + (nor[i][2] * c + bin[i][2] * s) * r);
      }
    }
    return pos;
  }

  function tubeGeometry(T, pts, radii, seg) {
    var N = pts.length, i, j;
    var pos = tubeRings(pts, radii, seg), idx = [];
    for (i = 0; i < N - 1; i++) {
      for (j = 0; j < seg; j++) {
        var a0 = i * (seg + 1) + j, b0 = a0 + 1, c0 = a0 + seg + 1, d0 = c0 + 1;
        idx.push(a0, b0, c0, b0, d0, c0);
      }
    }
    /* caps, so the surface is closed and the signs cancel */
    var ca = pos.length / 3;
    pos.push(pts[0][0], pts[0][1], pts[0][2]);
    for (j = 0; j < seg; j++) idx.push(ca, j + 1, j);
    var cb = pos.length / 3;
    pos.push(pts[N - 1][0], pts[N - 1][1], pts[N - 1][2]);
    var base = (N - 1) * (seg + 1);
    for (j = 0; j < seg; j++) idx.push(cb, base + j, base + j + 1);

    /* distance along the centreline at every vertex, so the bolus front can
       advance smoothly ALONG a vessel instead of whole vessels popping in */
    var along = [], acc = 0;
    for (i = 0; i < N; i++) {
      if (i) acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1],
                               pts[i][2] - pts[i - 1][2]);
      for (j = 0; j <= seg; j++) along.push(acc);
    }
    along.push(0, acc);                       /* the two caps */

    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('aAlong', new T.Float32BufferAttribute(along, 1));
    g.setAttribute('aArrive', new T.Float32BufferAttribute(new Float32Array(along.length), 1));
    g.setIndex(idx);
    return g;
  }

  /* The same tube cut into closed pieces between the given point indices.
     Adjacent pieces share their boundary ring exactly, so their caps cancel
     and the pieces sum to the whole tube. Used for veins: a long thick tube
     whose fill varies along it reads its path length badly far from the
     mesh's reference depth, and a vein that fills from a junction partway
     along has to change from empty to full exactly at a cut. */
  function tubePieces(T, pts, radii, seg, cuts) {
    var N = pts.length, all = tubeRings(pts, radii, seg), out = [];
    var along = [0];
    for (var i = 1; i < N; i++) {
      along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1],
                                           pts[i][2] - pts[i - 1][2]));
    }
    var ks = cuts.filter(function (k) { return k > 0 && k < N - 1; });
    ks = [0].concat(ks, [N - 1]).sort(function (a, b) { return a - b; })
      .filter(function (k, i, a) { return i === 0 || k !== a[i - 1]; });
    for (var p = 0; p < ks.length - 1; p++) {
      var i0 = ks[p], i1 = ks[p + 1], n = i1 - i0 + 1, j, r;
      var pos = all.slice(i0 * (seg + 1) * 3, (i1 + 1) * (seg + 1) * 3), idx = [], al = [];
      for (r = 0; r < n - 1; r++) {
        for (j = 0; j < seg; j++) {
          var a0 = r * (seg + 1) + j, b0 = a0 + 1, c0 = a0 + seg + 1, d0 = c0 + 1;
          idx.push(a0, b0, c0, b0, d0, c0);
        }
      }
      var ca = pos.length / 3;
      pos.push(pts[i0][0], pts[i0][1], pts[i0][2]);
      for (j = 0; j < seg; j++) idx.push(ca, j + 1, j);
      var cb = pos.length / 3;
      pos.push(pts[i1][0], pts[i1][1], pts[i1][2]);
      var base = (n - 1) * (seg + 1);
      for (j = 0; j < seg; j++) idx.push(cb, base + j, base + j + 1);
      for (r = 0; r < n; r++) for (j = 0; j <= seg; j++) al.push(along[i0 + r]);
      al.push(along[i0], along[i1]);
      var g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('aAlong', new T.Float32BufferAttribute(al, 1));
      g.setAttribute('aArrive', new T.Float32BufferAttribute(new Float32Array(al.length), 1));
      g.setIndex(idx);
      out.push({ geometry: g, s0: along[i0], s1: along[i1] });
    }
    return out;
  }

  /* a closed prism from a flat polygon, for the bony plates */
  function prismGeometry(T, poly, thick) {
    var n = poly.length, i;
    var e1 = sub(poly[1], poly[0]), e2 = sub(poly[2], poly[0]);
    var nv = nrm(cross(e1, e2));
    var pos = [], idx = [];
    for (i = 0; i < n; i++) {
      pos.push(poly[i][0] + nv[0] * thick / 2, poly[i][1] + nv[1] * thick / 2, poly[i][2] + nv[2] * thick / 2);
    }
    for (i = 0; i < n; i++) {
      pos.push(poly[i][0] - nv[0] * thick / 2, poly[i][1] - nv[1] * thick / 2, poly[i][2] - nv[2] * thick / 2);
    }
    for (i = 1; i < n - 1; i++) idx.push(0, i, i + 1);
    for (i = 1; i < n - 1; i++) idx.push(n, n + i + 1, n + i);
    for (i = 0; i < n; i++) {
      var j = (i + 1) % n;
      idx.push(i, n + i, j, j, n + i, n + j);
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return g;
  }

  /* A closed mesh from patient-gi-organs.js (tools/patient_gi/meshes.py
     encode()): vertices are per-axis deltas in half-millimetres, in the order
     the faces first use them; each face index is (high-water mark - index),
     so 0 means the next new vertex. */
  function decodeMesh(T, m) {
    var pos = new Float32Array(m.nv * 3), x = 0, y = 0, z = 0, i;
    for (i = 0; i < m.nv; i++) {
      x += m.v[i * 3]; y += m.v[i * 3 + 1]; z += m.v[i * 3 + 2];
      pos[i * 3] = x * 0.5; pos[i * 3 + 1] = y * 0.5; pos[i * 3 + 2] = z * 0.5;
    }
    var idx = new (m.nv > 65535 ? Uint32Array : Uint16Array)(m.f.length), hwm = 0;
    for (i = 0; i < m.f.length; i++) idx[i] = m.f[i] === 0 ? hwm++ : hwm - m.f[i];
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('aArrive', new T.Float32BufferAttribute(new Float32Array(m.nv), 1));
    g.setIndex(new T.BufferAttribute(idx, 1));
    return g;
  }

  var THICK_VERT = [
    'attribute float aArrive;',
    'varying vec3 vView;',
    'varying float vArrive;',
    'void main(){',
    '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
    '  vView = mv.xyz;',
    '  vArrive = aArrive;',
    '  gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');

  /* Sign by facing, with a local offset so the sums stay near zero. */
  var THICK_FRAG = [
    'varying vec3 vView;',
    'varying float vArrive;',
    'uniform float uOffset;',
    'uniform float uScale;',
    'uniform vec3  uTint;',
    'uniform float uTime;',
    'uniform float uKind;',
    'uniform float uDur;',
    /* Concentration at this point, at this moment. uTime < 0 is the filled
       still every vessel shows when nothing is playing. uKind picks the
       curve: 1 an artery (fast rise, hold, washout), 2 a tumour blush (later
       and slower, the capillary phase), 3 extravasation, which arrives and
       then KEEPS accumulating after the arteries have cleared -- the sign
       that separates a bleed from a blush. 4 is an organ's parenchymal
       (capillary) phase, which builds after its arteries have filled and
       outlasts them (uDur seconds from its arrival to clearing); 5 is a
       draining vein, which fills last and fainter.
       The filled still is the arterial phase: the parenchyma shows only as a
       faint haze in it, and the veins not at all. */
    'float conc(){',
    '  if (uKind < 0.5) return 1.0;',
    '  if (uTime < 0.0) return uKind > 4.5 ? 0.0 : uKind > 3.5 ? 0.3 : 1.0;',
    '  float t = uTime - vArrive;',
    '  if (uKind < 1.5) return smoothstep(0.0, 0.32, t) * (1.0 - smoothstep(1.8, 3.6, t));',
    '  if (uKind < 2.5) return smoothstep(0.35, 1.6, t) * (1.0 - smoothstep(3.4, 6.2, t));',
    '  if (uKind < 3.5) return smoothstep(0.25, 2.8, t);',
    '  if (uKind < 4.5) return smoothstep(0.1, 0.26 * uDur, t) * (1.0 - smoothstep(0.35 * uDur, uDur, t));',
    '  return smoothstep(0.0, 1.5, t) * (1.0 - smoothstep(3.0, 7.5, t));',
    '}',
    'void main(){',
    '  float s = gl_FrontFacing ? -1.0 : 1.0;',
    // Interpolate position, then measure distance. Interpolating vertex
    // distances produces a faceted thickness profile on long triangles.
    '  float d = s * (length(vView) - uOffset) * uScale * conc();',
    /* R is path length; the rest carry tint weighted by it, so the composite
       can recover a per-pixel mean territory colour by dividing through */
    '  gl_FragColor = vec4(d, d * uTint.r, d * uTint.g, d * uTint.b);',
    '}'
  ].join('\n');

  var COMP_VERT = [
    'varying vec2 vUv;',
    'uniform float uMirror;',
    'void main(){',
    '  vUv = vec2(mix(uv.x, 1.0 - uv.x, uMirror), uv.y);',
    '  gl_Position = vec4(position.xy, 0.0, 1.0);',
    '}'
  ].join('\n');

  var COMP_FRAG = [
    'varying vec2 vUv;',
    'uniform sampler2D tIodine;',
    'uniform sampler2D tBone;',
    'uniform sampler2D tSoft;',
    'uniform vec3  uMu;',
    'uniform float uVeil;',
    'uniform float uNoise;',
    'uniform float uSoftI;',
    'uniform float uSoftB;',
    'uniform float uWhite;',
    'uniform float uBlack;',
    'uniform float uGamma;',
    'uniform float uSeed;',
    'uniform vec2  uTexel;',
    'uniform float uColourOn;',
    'uniform float uMode;',
    'uniform vec2 uField;',
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float noise(vec2 p){',
    '  vec2 i = floor(p), f = fract(p);',
    '  f = f*f*(3.0-2.0*f);',
    '  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),',
    '             mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);',
    '}',
    'float iodAt(vec2 uv){ return max(texture2D(tIodine, uv).r, 0.0); }',
    'float backAt(vec2 uv){',
    '  return uMu.y * max(texture2D(tBone, uv).r, 0.0)',
    '       + uMu.z * max(texture2D(tSoft, uv).r, 0.0);',
    '}',
    // One ring of taps. The contrast column gets a tight ring, standing in
    // for focal-spot penumbra and detector MTF; bone and soft tissue get a
    // wide one, because what survives an imperfect mask subtraction is a
    // low-frequency ghost, not an edge. Sharing one kernel between them is
    // what left the femoral heads as hard bright discs.
    'float ringIod(vec2 uv, float r){',
    '  float s = iodAt(uv);',
    '  for (int i = 0; i < 8; i++) {',
    '    float a = float(i) * 0.785398;',
    '    vec2 d = vec2(cos(a), sin(a)) * uTexel;',
    '    s += iodAt(uv + d * (r * 0.5)) * 0.72 + iodAt(uv + d * r) * 0.34;',
    '  }',
    '  return s / 9.48;',
    '}',
    'float ringBack(vec2 uv, float r){',
    '  float s = backAt(uv);',
    '  for (int i = 0; i < 8; i++) {',
    '    float a = float(i) * 0.785398;',
    '    vec2 d = vec2(cos(a), sin(a)) * uTexel;',
    '    s += backAt(uv + d * r) + backAt(uv + d * (r * 2.1));',
    '  }',
    '  return s / 17.0;',
    '}',
    'void main(){',
    '  vec4 iod = texture2D(tIodine, vUv);',
    '  float ti = ringIod(vUv, uSoftI);',
    '  float tauI = uMu.x * ti;',
    // DSA cancels most stationary anatomy. A small shifted mask leaves
    // paired light/dark residuals, rather than opaque silhouettes of bones.
    '  float back = ringBack(vUv, uSoftB);',
    '  float mask = ringBack(vUv + uTexel * vec2(1.6, -0.9), uSoftB);',
    // uMode 0 is DSA: the mask subtracts nearly all of the stationary
    // anatomy and leaves a faint misregistration edge. 1 is the unsubtracted
    // acquisition, bone and soft tissue at full strength. 2 is a roadmap:
    // the opacified tree, white, over live fluoroscopy.
    '  float tauB = uMode < 0.5 ? back * 0.05 + (back - mask) * 0.55 : 0.28 + back * 2.6;',
    '  float t = (uMode > 1.5 ? 0.0 : tauI) + tauB;',
    '  float T = exp(-max(t, 0.0));',
    '  T = (T + uVeil) / (1.0 + uVeil);',
    '  float v = clamp((T - uBlack) / max(uWhite - uBlack, 1e-4), 0.0, 1.0);',
    '  v = pow(v, uGamma);',
    '  if (uMode > 1.5) {',
    // fluoro is darker and lower contrast than a DSA frame; the opacified
    // vessels are laid over it as a bright mask, the way a roadmap is built
    '    v = 0.18 + v * 0.42;',
    '    v = mix(v, 0.97, clamp(1.0 - exp(-tauI * 0.9), 0.0, 1.0));',
    '  }',
    '  vec3 col = vec3(v);',
    '  if (uColourOn > 0.5 && ti > 0.002) {',
    // Tinting the greyscale fails here: an opacified vessel is near black,
    // and hue is invisible at that luminance. Colour mode is an analysis
    // overlay instead: rebuild the field WITHOUT contrast, then lay vivid
    // territory colour over it with the contrast column as the alpha.
    '    float Tb = exp(-max(tauB, 0.0));',
    '    Tb = (Tb + uVeil) / (1.0 + uVeil);',
    '    float vb = pow(clamp((Tb - uBlack) / max(uWhite - uBlack, 1e-4), 0.0, 1.0), uGamma);',
    '    vec3 tnt = clamp(vec3(iod.g, iod.b, iod.a) / max(iod.r, 1e-4), 0.0, 1.0);',
    '    float m = max((tnt.r + tnt.g + tnt.b) / 3.0, 0.001);',
    // push each territory away from grey so the hues actually separate
    '    vec3 sat = clamp(vec3(0.55) + (tnt / m - vec3(1.0)) * 1.4, vec3(0.0), vec3(1.0));',
    '    float a = clamp(1.0 - exp(-tauI * 1.2), 0.0, 0.95);',
    '    col = mix(vec3(vb), sat, a);',
    '  }',
    // Low-amplitude mask mottling and detector grain at separate scales.
    // Keep the seed stable when inspecting a still image.
    '  vec2 field = (vUv - 0.5) * uField;',
    '  float tissue = (noise(field * 0.028 + 31.7)-0.5)*0.014',
    '               + (noise(field * 0.085 + 9.2)-0.5)*0.005;',
    '  vec2 pixel = vUv / uTexel;',
    '  float n = (hash(pixel + uSeed) + hash(pixel * 1.37 + 17.3 + uSeed) - 1.0);',
    '  float grain = n * uNoise + (noise(pixel * 0.43)-0.5)*uNoise*0.45;',
    '  float edge = smoothstep(0.25, 0.72, length(vUv - 0.5));',
    '  col += tissue + grain * sqrt(1.0 + tauI * 0.3) - edge * 0.035;',
    '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  function Renderer(canvas) {
    var T = global.THREE;
    if (!T) return null;
    var renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false,
                                       premultipliedAlpha: false });
    } catch (e) {
      if (global.console) console.warn('Angiogram: WebGL threw on #' + canvas.id, e.message);
      return null;
    }
    if (!renderer || !renderer.getContext()) {
      if (global.console) console.warn('Angiogram: no WebGL context on #' + canvas.id);
      return null;
    }

    this.T = T;
    this.renderer = renderer;
    this.canvas = canvas;
    // 16-bit accumulation loses the small entry/exit difference for fine
    // vessels. Prefer 32-bit where both rendering AND blending support it.
    var gl = renderer.getContext();
    this.targetType = gl.getExtension('EXT_color_buffer_float') &&
      gl.getExtension('EXT_float_blend') ? T.FloatType : T.HalfFloatType;
    renderer.setClearColor(0x000000, 0);

    this.scenes = { iodine: new T.Scene(), bone: new T.Scene(), soft: new T.Scene() };
    this.camera = new T.PerspectiveCamera(20, 1, 10, 4000);

    this.mats = {
      iodine: this._thickMat(1),
      bone: this._thickMat(1),
      soft: this._thickMat(1),
      blush: this._thickMat(0.005, groupTint('uterine'), 2),
      /* Extravasation is pooled contrast that has left the vessel, not a
         tumour blush seen through tissue, so it is an order denser than
         the blush material it sits beside. */
      extrav: this._thickMat(0.045, groupTint('celiac'), 3)
    };

    this.rt = {};
    this.quadScene = new T.Scene();
    this.quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.comp = new T.ShaderMaterial({
      vertexShader: COMP_VERT, fragmentShader: COMP_FRAG,
      depthTest: false, depthWrite: false,
      uniforms: {
        tIodine: { value: null }, tBone: { value: null }, tSoft: { value: null },
        uMu: { value: new T.Vector3(MU_IODINE, MU_BONE, MU_SOFT) },
        /* The veil used to be 0.10, which put a floor under black: with that
           window even an infinitely dense column could not render darker
           than about 47/255, so every vessel read as translucent grey. */
        uVeil: { value: 0.025 }, uNoise: { value: 0.022 },
        uSoftI: { value: 1.35 }, uSoftB: { value: 5.0 },
        uWhite: { value: 1.30 }, uBlack: { value: 0.0 }, uGamma: { value: 1.0 },
        uMode: { value: 0 },
        uSeed: { value: 0 }, uTexel: { value: new T.Vector2(1 / 800, 1 / 800) },
        uColourOn: { value: 0 },
        uField: { value: new T.Vector2(360, 360) },
        uMirror: { value: DISPLAY_MIRROR }
      }
    });
    var q = new T.PlaneGeometry(2, 2);
    this.quadScene.add(new T.Mesh(q, this.comp));

    this.vessels = {};
    this._buildStatic();
    this._buildVessels();
    // A local reference distance also protects the half-float fallback.
    // Its signed contribution cancels on every closed mesh.
    Object.keys(this.scenes).forEach(function (key) {
      this.scenes[key].traverse(function (mesh) {
        if (!mesh.isMesh) return;
        mesh.geometry.computeBoundingSphere();
        var center = new T.Vector3();
        mesh.onBeforeRender = function (renderer, scene, camera, geometry, material) {
          center.copy(geometry.boundingSphere.center).applyMatrix4(mesh.matrixWorld)
            .applyMatrix4(camera.matrixWorldInverse);
          material.uniforms.uOffset.value = center.length();
          material.uniformsNeedUpdate = true;
        };
      });
    }, this);
    return this;
  }

  Renderer.prototype._thickMat = function (scale, tint, kind, dur) {
    var T = this.T;
    var mat = new T.ShaderMaterial({
      vertexShader: THICK_VERT, fragmentShader: THICK_FRAG,
      uniforms: {
        uTime: { value: -1 }, uKind: { value: kind || 0 }, uDur: { value: dur || 8.5 },
        uOffset: { value: EYE_DIST }, uScale: { value: scale },
        uTint: { value: new T.Vector3(tint ? tint[0] : 1, tint ? tint[1] : 1, tint ? tint[2] : 1) }
      },
      side: T.DoubleSide, depthTest: false, depthWrite: false,
      blending: T.CustomBlending, blendEquation: T.AddEquation,
      blendSrc: T.OneFactor, blendDst: T.OneFactor,
      blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor
    });
    /* everything timed shares one clock, set once per frame in draw() */
    if (kind) (this._timed = this._timed || []).push(mat);
    return mat;
  };

  function groupTint(grp) {
    var g = M.GROUPS[grp];
    if (!g) return [1, 1, 1];
    var h = g.tint;
    return [parseInt(h.slice(1, 3), 16) / 255,
            parseInt(h.slice(3, 5), 16) / 255,
            parseInt(h.slice(5, 7), 16) / 255];
  }

  /* How wide the imaging chain smears a point, in display pixels. A vessel
     narrower than this cannot deliver its full contrast: the same iodine is
     spread over the wider footprint, so the peak darkens less. The thickness
     buffer does not know that -- it integrates 0.4 mm of contrast and draws
     it as a crisp sub-pixel line, which is why the distal branches read as
     wires on a wide field and not as the haze a real run shows. */
  var PSF_PX = 2.3;

  function resolved(widthMm, pxPerMm) {
    var wpx = widthMm * pxPerMm;
    return wpx / Math.sqrt(wpx * wpx + PSF_PX * PSF_PX);
  }

  /* How much of the caval column a vein's worth of unopacified blood
     displaces where it enters. Negative, because the thickness pass is
     additive: an inflow vessel subtracts path length instead of adding it,
     which outside the cava clamps to nothing and inside it reads as the
     washout defect a cavogram actually shows. Set by eye rather than from
     first principles: a fully opacified cava is dark enough that removing
     only its own share of the column leaves the defect invisible. */
  var INFLOW_MU = -1.15;

  Renderer.prototype._groupMat = function (grp, hover, vis, inflow) {
    var q = Math.max(1, Math.min(12, Math.round((vis === undefined ? 1 : vis) * 12)));
    var key = (hover ? 'h:' : 'n:') + (inflow ? 'i:' : '') + grp + ':' + q;
    if (!this._gm) this._gm = {};
    if (!this._gm[key]) {
      var scale = (hover ? 0.45 : 1) * (q / 12) * (inflow ? INFLOW_MU : 1);
      this._gm[key] = this._thickMat(scale, groupTint(grp), 1);
    }
    return this._gm[key];
  };

  function fhash(n, k) { var h = Math.sin(n * k) * 43758.5453; return h - Math.floor(h); }

  Renderer.prototype._buildStatic = function () {
    var T = this.T, self = this;

    /* The same skeleton the room view draws, so the two panels cannot
       disagree about where a bone is. Every part is a closed mesh, which
       is what the thickness pass needs to read a path length from it. */
    var SK = global.UAESkeleton;
    this.skCommon = new T.Group();
    (SK ? SK.common(T) : []).forEach(function (b) {
      self.skCommon.add(new T.Mesh(b.geometry, self.mats.bone));
    });
    this.scenes.bone.add(this.skCommon);

    /* The GI patient's own skeleton, segmented from the same CT as its
       arteries. It replaces the authored bones in that case only. */
    /* Denser than the authored bones: these are whole segmented bones, and
       the native image should show the spine, ribs and pelvis the way a
       plain film does. In DSA nearly all of it is subtracted anyway. */
    var patientBone = this._thickMat(PATIENT_BONE_DENSITY);
    var skel = M.PATIENT_SKELETON || { gi: M.PATIENT_BONES || [] };
    var softBy = M.PATIENT_SOFT_BY || { gi: M.PATIENT_SOFT || [] };
    this.patientBones = {}; this.patientSoft = {}; this.patientBody = {};
    Object.keys(skel).forEach(function (proc) {
      var g = new T.Group();
      skel[proc].forEach(function (b) { g.add(new T.Mesh(decodeMesh(T, b.mesh), patientBone)); });
      g.visible = false;
      self.patientBones[proc] = g;
      self.scenes.bone.add(g);
    });
    Object.keys(softBy).forEach(function (proc) {
      var g = new T.Group();
      softBy[proc].forEach(function (o) {
        g.add(new T.Mesh(decodeMesh(T, o.mesh), o.soft === 1 ? self.mats.soft : self._thickMat(o.soft)));
        /* a case that brings its own body outline replaces the authored one */
        if (o.id === 'body') self.patientBody[proc] = true;
      });
      g.visible = false;
      self.patientSoft[proc] = g;
      self.scenes.soft.add(g);
    });

    /* Both pelvises are built once and the live one is shown, as the organs
       are. Only one may be visible at a time: the thickness pass sums every
       mesh it is given, so two pelvises on screen would read as twice the
       bone rather than as the wrong one. */
    this.pelvises = {};
    ['uae', 'pae'].forEach(function (id) {
      var grp = new T.Group();
      (SK ? SK.pelvis(T, id) : []).forEach(function (b) {
        grp.add(new T.Mesh(b.geometry, self.mats.bone));
      });
      self.pelvises[id] = grp;
      self.scenes.bone.add(grp);
    });

    /* soft tissue: the body as a whole, plus the uterus */
    var body = new T.Mesh(new T.SphereGeometry(1, 28, 20), this.mats.soft);
    body.scale.set(275, 175, 420);
    body.position.set(0, -42, -40);
    this.scenes.soft.add(body);
    this.authoredBody = [body];

    /* the chest: a soft-tissue barrel with the lungs as air inside it, so a
       native pulmonary run reads as a chest, mediastinum dense between two
       lucent lungs */
    var chest = new T.Mesh(new T.SphereGeometry(1, 28, 20), this.mats.soft);
    chest.scale.set(150, 110, 160);
    chest.position.set(0, 0, 500);
    this.scenes.soft.add(chest);
    this.authoredBody.push(chest);
    var lungMat = this._thickMat(-0.8);
    [-1, 1].forEach(function (sx) {
      var lung = new T.Mesh(new T.SphereGeometry(1, 24, 18), lungMat);
      lung.scale.set(52, 70, 140);
      lung.position.set(sx * 68, 8, 470);
      self.scenes.soft.add(lung);
      self.authoredBody.push(lung);
    });

    /* Both organs are built once and the live one is shown, so switching
       procedure never has to rebuild a scene. */
    this.organs = {};
    [['uae', M.UTERUS], ['pae', M.PROSTATE]].forEach(function (pair) {
      var m = new T.Mesh(prismGeometry(T, pair[1].outline, pair[1].depth), self.mats.soft);
      self.organs[pair[0]] = m;
      self.scenes.soft.add(m);
    });

    /* Liver and spleen: a soft-tissue slab for the native image, and a
       faint parenchymal stain in the iodine pass that arrives after its
       feeding arteries and washes out with them. That stain is what draws
       the organ's outline on a real hepatic or celiac run. */
    var softMats = {};
    this.stains = (M.STAINS || []).map(function (st) {
      var g;
      if (st.mesh) {
        /* a segmented organ territory: its real shape, so the stain is
           densest where the organ is thickest along the beam */
        g = decodeMesh(T, st.mesh);
      } else {
        g = prismGeometry(T, st.outline, st.depth);
        g.setAttribute('aArrive', new T.Float32BufferAttribute(
          new Float32Array(g.attributes.position.count), 1));
      }
      var sm = st.soft === undefined || st.soft === 1 ? self.mats.soft :
        (softMats[st.soft] = softMats[st.soft] || self._thickMat(st.soft));
      var soft = new T.Mesh(g, sm);
      self.scenes.soft.add(soft);
      var stain = new T.Mesh(g, self._thickMat(st.scale, groupTint(st.tint), st.parenchyma ? 4 : 2, st.dur));
      self.scenes.iodine.add(stain);
      /* the liver's second, portal-venous stain needs its own arrival times */
      var portal = null;
      if (st.portal) {
        var pg = decodeMesh(T, st.mesh);
        portal = new T.Mesh(pg, self._thickMat(st.scale * st.portal, groupTint(st.tint), 4, st.dur));
        portal.visible = false;
        self.scenes.iodine.add(portal);
      }
      return { st: st, soft: soft, stain: stain, portal: portal };
    });

    /* Draining veins (portal venous phase): tubes like the arteries, filled
       per vertex from where contrast enters them. */
    this.veins = (M.VEINS || []).map(function (v) {
      var radii = v.dw.map(function (d) { return Math.max(0.3, d * 0.5); });
      /* cut where other veins join, and every ten points (~30 mm) */
      var cuts = [];
      v.links.forEach(function (l) {
        for (var k = 0; k < v.along.length; k++) if (Math.abs(v.along[k] - l.at) < 0.01) cuts.push(k);
      });
      for (var k = 10; k < v.pts.length - 4; k += 10) cuts.push(k);
      var mat = self._thickMat(v.scale, groupTint('cava'), 5);
      var pieces = tubePieces(T, v.pts, radii, v.dw[0] > 6 ? 16 : 10, cuts).map(function (pc) {
        var m = new T.Mesh(pc.geometry, mat);
        m.visible = false;
        self.scenes.iodine.add(m);
        return { mesh: m, s0: pc.s0, s1: pc.s1 };
      });
      return { v: v, mat: mat, pieces: pieces };
    });

    this.fibroids = M.FIBROIDS.map(function (f, fi) {
      var grp = new T.Group();
      /* A handful of fat overlapping spheres stacks into a dark disc with a
         hard rim. Tumour blush is a mottled cloud that fades out, so use
         many small ones instead and weight them toward the centre, which
         thins the edge without a falloff the thickness pass cannot express. */
      for (var i = 0; i < 72; i++) {
        var h1 = fhash(fi * 97 + i, 127.1);
        var h2 = fhash(fi * 97 + i, 311.7);
        var h3 = fhash(fi * 97 + i, 74.7);
        var h4 = fhash(fi * 97 + i, 219.3);
        var rr = f.r * (0.22 + h3 * 0.20);
        var sg = new T.SphereGeometry(rr, 16, 12);
        sg.setAttribute('aArrive', new T.Float32BufferAttribute(
          new Float32Array(sg.attributes.position.count), 1));
        var sh = new T.Mesh(sg, f.dense ? self.mats.extrav : self.mats.blush);
        var ang = h1 * Math.PI * 2, el = Math.asin(h2 * 2.0 - 1.0);
        var off = (f.r - rr * 0.65) * Math.pow(h4, 0.34);
        sh.position.set(Math.cos(ang) * Math.cos(el) * off,
                        Math.sin(el) * off * 0.78,
                        Math.sin(ang) * Math.cos(el) * off);
        grp.add(sh);
      }
      grp.position.set(f.c[0], f.c[1], f.c[2]);
      grp.userData.node = f;
      self.scenes.iodine.add(grp);
      return grp;
    });
  };

  Renderer.prototype._buildVessels = function () {
    var T = this.T, self = this;
    M.VESSELS.forEach(function (v) {
      var n = v.dense.length;
      var radii = v.dense.map(function (_, i) {
        var t = i / (n - 1);
        var d = v.denseW ? v.denseW[i] : v.w[0] + (v.w[1] - v.w[0]) * t;
        // Do not pinch every named segment at its origin: that introduces
        // artificial stenoses where a continuous artery changes its name.
        if (v.terminal && t > 0.74) d *= Math.max(0.06, 1 - (t - 0.74) / 0.26);
        d *= 1 + 0.035 * Math.sin(t * 7.5) + 0.02 * Math.sin(t * 17.0);
        return Math.max(0.025, d * 0.5);
      });
      var seg = v.w[0] < 1.5 ? 6 : v.w[0] < 4 ? 10 : 16;
      var mesh = new T.Mesh(tubeGeometry(T, v.dense, radii, seg),
        self._groupMat(v.grp, false, 1, v.inflow));
      mesh.visible = false;
      mesh.userData.id = v.id;
      self.vessels[v.id] = mesh;
      self.scenes.iodine.add(mesh);
    });
  };

  Renderer.prototype._targets = function (w, h) {
    var T = this.T;
    if (this.rt.w === w && this.rt.h === h) return;
    ['iodine', 'bone', 'soft'].forEach(function (k) {
      if (this.rt[k]) this.rt[k].dispose();
    }, this);
    var opt = {
      type: this.targetType, format: T.RGBAFormat,
      // Nearest is supported for float targets without float-linear. The
      // composite performs its own point-spread filtering.
      minFilter: T.NearestFilter, magFilter: T.NearestFilter,
      depthBuffer: false, stencilBuffer: false
    };
    this.rt.iodine = new T.WebGLRenderTarget(w, h, opt);
    this.rt.bone = new T.WebGLRenderTarget(w, h, opt);
    this.rt.soft = new T.WebGLRenderTarget(w, h, opt);
    this.rt.w = w; this.rt.h = h;
  };

  /* place the source and aim it, from the gantry angles */
  Renderer.prototype._aim = function (state, run, aspect) {
    /* Angles name where the DETECTOR is: LAO over the patient's left-anterior,
       CRA tilted toward her head. The model frame has x = patient left and
       y = posterior (ROLL_180), and these formulas predate the roll, so both
       angles are negated here: without that, LAO was drawn from the right
       and a CAU image rose anterior structures the wrong way (posterior read
       as anterior). With DETECTOR_SIDE -1 the camera is the tube, so for
       LAO CRA it sits right-posterior-caudal. Keep render.js makeCamera,
       viewscore.js axes and room3d.js in step. */
    var a = -state.lao * Math.PI / 180, b = -state.cra * Math.PI / 180;
    var ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    var c = [sa * cb * DETECTOR_SIDE, ca * cb * DETECTOR_SIDE, sb * DETECTOR_SIDE];
    var r = [ca * DETECTOR_SIDE, -sa * DETECTOR_SIDE, 0];
    var u = [r[1] * c[2] - r[2] * c[1], r[2] * c[0] - r[0] * c[2], r[0] * c[1] - r[1] * c[0]];
    var o = run.center;

    this.camera.position.set(o[0] - c[0] * EYE_DIST, o[1] - c[1] * EYE_DIST, o[2] - c[2] * EYE_DIST);
    this.camera.up.set(u[0], u[1], u[2]);
    this.camera.lookAt(o[0], o[1], o[2]);
    this.camera.fov = 2 * Math.atan((run.fov / Math.min(1, aspect) / 2) / EYE_DIST) * 180 / Math.PI;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  };

  Renderer.prototype.draw = function (state) {
    var T = this.T, self = this;
    var run = M.RUNS[state.run];
    var rect = this.canvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(320, Math.round(rect.width)), h = Math.max(320, Math.round(rect.height));
    var pw = Math.round(w * dpr), ph = Math.round(h * dpr);

    this.renderer.setPixelRatio(1);
    this.renderer.setSize(pw, ph, false);
    this._targets(pw, ph);
    this._aim(state, run, pw / ph);

    var open = M.opacified(run.roots);
    /* display pixels per mm at this field of view, which is what decides
       whether a branch is resolved at all */
    var pxPerMm = Math.min(w, h) / run.fov;
    Object.keys(this.vessels).forEach(function (id) {
      var v = M.BY_ID[id];
      var on = !!open[id];
      if (v.fibroid && !state.blush) on = false;
      if (on && !state.collaterals && (v.grp === 'round' || v.grp === 'ovarian')) on = false;
      var m = self.vessels[id];
      m.visible = on;
      /* weighted toward the distal calibre, since that is the end that
         falls below resolution first */
      var wEff = 0.35 * v.w[0] + 0.65 * v.w[1];
      /* the vessel under the cursor carries less contrast, so it reads
         lucent against the rest of the tree */
      m.material = self._groupMat(v.grp, state.hover === id,
        resolved(wEff, pxPerMm), v.inflow);
    });
    var proc = M.activeProc();
    var live = {};
    M.nodules().forEach(function (f) { live[f.id] = true; });
    this.fibroids.forEach(function (m) {
      var f = m.userData.node;
      m.visible = !!state.blush && !!live[f.id] && M.nodeFed(f, open);
    });
    Object.keys(this.organs).forEach(function (k) {
      self.organs[k].visible = (k === proc);
    }, this);
    (this.stains || []).forEach(function (o) {
      var live = M.stainLive(o.st);
      o.soft.visible = live;
      o.stain.visible = live && !!state.uterus && M.stainFed(o.st, open);
    });
    /* IVC filter placement is not sex-specific and has no pelvis of its
       own; fall back rather than showing none at all. */
    var pb = this.patientBones[proc];
    var ownBones = !!pb && pb.children.length > 0;
    var pelvisKey = this.pelvises[proc] ? proc : 'uae';
    Object.keys(this.pelvises).forEach(function (k) {
      self.pelvises[k].visible = !ownBones && (k === pelvisKey);
    }, this);
    this.skCommon.visible = !ownBones;
    Object.keys(this.patientBones).forEach(function (k) { self.patientBones[k].visible = (k === proc) && ownBones; });
    Object.keys(this.patientSoft).forEach(function (k) { self.patientSoft[k].visible = (k === proc); });
    var ownBody = !!this.patientBody[proc];
    this.authoredBody.forEach(function (m) { m.visible = !ownBody; });
    /* Transit times depend on where the catheter is, so they are rebuilt
       whenever the run, the procedure or the anatomical variant changes,
       and never per frame: playback only moves the clock. */
    var sig = state.run + '|' + M.activeProc() + '|' + M.activeVariant() + '|' +
              M.activeOrigin() + '|' + run.roots.join(',');
    if (sig !== this._arrSig) {
      this._arrSig = sig;
      var start = M.arrivals(run.roots);
      Object.keys(this.vessels).forEach(function (id) {
        var g = self.vessels[id].geometry;
        var al = g.getAttribute('aAlong'), ar = g.getAttribute('aArrive');
        if (!al || !ar) return;
        var t0 = start[id], vel = M.velocity(M.BY_ID[id]), a = al.array, out = ar.array;
        for (var k = 0; k < out.length; k++) out[k] = t0 === undefined ? 1e4 : t0 + a[k] / vel;
        ar.needsUpdate = true;
      });
      (this.stains || []).forEach(function (o) {
        var t = M.stainArrival(o.st, start);
        var ar = o.stain.geometry.getAttribute('aArrive');
        ar.array.fill(t === null ? 1e4 : t);
        ar.needsUpdate = true;
        /* a run filmed for a fixed time: the stain has to rise and clear
           within what is left of it */
        if (o.st.dur && run.total && t !== null) {
          o.stain.material.uniforms.uDur.value = Math.max(1.6, Math.min(o.st.dur, run.total - t + 0.3));
        }
      });
      var flow = M.veinFlow ? M.veinFlow(run.roots) : { entries: {}, load: {} };
      var ent = flow.entries;
      var pa = M.portalArrival ? M.portalArrival(ent) : null;
      (this.stains || []).forEach(function (o) {
        if (!o.portal) return;
        o.portalFed = pa !== null;
        var ar = o.portal.geometry.getAttribute('aArrive');
        ar.array.fill(pa === null ? 1e4 : pa);
        ar.needsUpdate = true;
      });
      (this.veins || []).forEach(function (o) {
        var e = ent[o.v.id] || [];
        o.fed = e.length > 0;
        o.mat.uniforms.uScale.value = o.v.scale * (run.venous || 1) *
          Math.max(0.08, Math.min(1, (flow.load[o.v.id] || 0) / M.VEIN_FULL_LOAD));
        o.pieces.forEach(function (pc) {
          var g = pc.mesh.geometry, al = g.getAttribute('aAlong').array, out = g.getAttribute('aArrive').array;
          pc.fed = false;
          for (var k = 0; k < out.length; k++) {
            /* read each piece from its own interior, so a junction at its
               boundary fills this piece wholly or not at all */
            var t = M.veinTime(e, Math.max(pc.s0 + 0.02, Math.min(pc.s1 - 0.02, al[k])));
            out[k] = isFinite(t) ? t : 1e4;
            if (isFinite(t)) pc.fed = true;
          }
          g.getAttribute('aArrive').needsUpdate = true;
        });
      });
      this.fibroids.forEach(function (grp) {
        var t = M.noduleArrival(grp.userData.node, start);
        var tv = t === null ? 1e4 : t;
        grp.children.forEach(function (sh) {
          var ar = sh.geometry.getAttribute('aArrive');
          if (ar) { ar.array.fill(tv); ar.needsUpdate = true; }
        });
      });
    }
    (this.veins || []).forEach(function (o) {
      o.pieces.forEach(function (pc) { pc.mesh.visible = !!o.fed && !!pc.fed && M.veinsLive(); });
    });
    /* the portal hepatogram belongs to the run, not to the arterial still */
    var playing = typeof state.time === 'number' && state.time >= 0;
    (this.stains || []).forEach(function (o) {
      if (o.portal) o.portal.visible = playing && M.stainLive(o.st) && !!state.uterus && !!o.portalFed;
    });
    var clock = (typeof state.time === 'number') ? state.time : -1;
    (this._timed || []).forEach(function (m) { m.uniforms.uTime.value = clock; });

    this.scenes.bone.visible = !!state.bone;
    this.scenes.soft.visible = true;

    var rnd = this.renderer;
    rnd.autoClear = true;
    rnd.setRenderTarget(this.rt.iodine); rnd.clear(); rnd.render(this.scenes.iodine, this.camera);
    rnd.setRenderTarget(this.rt.bone);   rnd.clear();
    if (state.bone) rnd.render(this.scenes.bone, this.camera);
    rnd.setRenderTarget(this.rt.soft);   rnd.clear();
    if (state.uterus) rnd.render(this.scenes.soft, this.camera);
    rnd.setRenderTarget(null);

    var u = this.comp.uniforms;
    u.tIodine.value = this.rt.iodine.texture;
    u.tBone.value = this.rt.bone.texture;
    u.tSoft.value = this.rt.soft.texture;
    u.uTexel.value.set(1 / pw, 1 / ph);
    u.uSeed.value = 19.0;
    u.uSoftI.value = 1.35 * dpr;
    u.uSoftB.value = 5.0 * dpr;
    u.uField.value.set(run.fov * Math.max(1, pw / ph), run.fov * Math.max(1, ph / pw));
    u.uColourOn.value = state.color ? 1 : 0;
    u.uMode.value = state.imaging === 'unsub' ? 1 : state.imaging === 'roadmap' ? 2 : 0;
    /* A cavogram's contrast is diluted into high caval flow. At arterial
       concentration the cava saturates black and the renal washout -- the
       one thing that run is for -- vanishes into it. */
    u.uMu.value.x = MU_IODINE * (run.conc || 1);
    rnd.render(this.quadScene, this.quadCam);

    return { camera: this.camera, w: w, h: h };
  };

  /* project a model point to overlay pixels, for labels and hit-testing */
  Renderer.prototype.project = function (p, w, h) {
    var T = this.T;
    var v = new T.Vector3(p[0], p[1], p[2]).project(this.camera);
    var sx = (v.x * 0.5 + 0.5) * w;
    if (DISPLAY_MIRROR) sx = w - sx;
    return [sx, (-v.y * 0.5 + 0.5) * h, v.z];
  };

  global.UAEGL = {
    create: function (canvas) {
      try { return new Renderer(canvas); } catch (e) {
        if (global.console) console.warn('WebGL renderer unavailable:', e.message);
        return null;
      }
    },
    SID: SID, SOD: SOD
  };
})(window);
