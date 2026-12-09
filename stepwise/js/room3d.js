/* ------------------------------------------------------------------
   room3d.js — the angio suite as a lit 3D scene

   The patient is supine: room vertical is her anterior, her long axis runs
   head to foot across the view, and the table sits behind her back. The
   gantry is what moves. Bone is drawn as a translucent shell so the
   arteries read through it, which is the whole point of the view.
   ------------------------------------------------------------------ */

(function (global) {
  'use strict';

  var M = global.UAEModel;

  /* True geometry is 750 mm source-to-isocentre, which at this scale leaves
     the pelvis a speck inside a huge gantry. The room view is a schematic,
     so the gantry is drawn closer in; the angiogram keeps the real SID. */
  var SOD = 530;
  var TABLE_Y = -126;
  var FLOOR_Y = -980;
  var DET_D = 250;   /* detector sits in close; the tube stays out at SOD */
  var ISO;           /* set once T is bound: the pelvis, where the beam crosses */

  /* The model frame is x = patient left, y = posterior, z = cranial. The
     room needs her supine with her front up, so the anatomy is turned 180
     degrees about her long axis: left goes to -x and anterior to +y. It
     used to flip y alone, which is a mirror, not a turn -- the room showed a
     mirror-image patient (her right side labelled L), and the C-arm swung
     to the wrong side for every oblique. The gantry and table are
     untouched. */
  function fy(p) { return [-p[0], -p[1], p[2]]; }

  var SHOW = {
    aorta: 1, cia: 1, eia: 1, iia: 1, antdiv: 1, postdiv: 1,
    ua_desc: 1, ua_trans: 1, ua_asc: 1, cervicovaginal: 1,
    ovarian: 1, siggluteal: 1, pudendal: 1, umbilical: 1, obturator: 1,
    ua_tubal: 1, ov_anast: 1, roundlig: 1, iea: 1,
    pa_orig1: 1, pa_orig2: 1, pa_orig3: 1, pa_orig4: 1, pa_orig5: 1,
    pa_trunk: 1, pa_ant: 1, pa_post: 1, pa_caps: 1, infves_m: 1,
    pa_an_pud: 1, pa_an_rect: 1, pa_an_ves: 1, pa_an_cross: 1,
    civ: 1, ivc_infra: 1, ivc_renal: 1, ivc_supra: 1, ivc_dup: 1,
    renalv: 1, renalv_retro: 1, renalv_circ_ant: 1, renalv_circ_post: 1,
    renalv_acc: 1, gonadal: 1, hepaticv: 1, lumbar1: 1, lumbar2: 1,
    /* visceral: the celiac and both mesenteric trees, down to the colic
       arcades, so a GI case has a patient with arteries in her */
    aorta_visc: 1, celiac: 1, lgastric: 1, splenic: 1, chepatic: 1, phepatic: 1,
    gda: 1, rgastroepip: 1, sup_pancduod: 1, inf_pancduod: 1,
    sma: 1, sma_term: 1, jejunal: 1, jejunal2: 1, jejunal3: 1, jejunal4: 1,
    ileal1: 1, ileal2: 1, mid_colic: 1, mca_right: 1, mca_left: 1, marginal_tc: 1,
    right_colic: 1, rc_asc: 1, rc_desc: 1, ileocolic: 1, ic_colic: 1,
    ic_cecal_ant: 1, ic_cecal_post: 1, appendicular: 1, ic_ileal: 1,
    ima: 1, left_colic: 1, marginal: 1, lc_desc: 1, sigmoid: 1, sigmoid2: 1,
    sigmoid3: 1, marginal_sig: 1, sup_rectal: 1, sup_rectal_r: 1, sup_rectal_l: 1,
    /* hepatic, for radioembolization */
    rha: 1, rha_repl: 1, rha_ant: 1, rha_post: 1, seg5: 1, seg6: 1, cystic: 1, rha_d: 1, lha_lat: 1,
    renal_l: 1, renal_r: 1, cia_l: 1, cia_r: 1, lgastric_lc: 1,
    lha: 1, lha_repl: 1, lha_lat: 1, seg3: 1, mha: 1, falciform: 1, rgastric: 1,
    lga_esoph: 1, dorsal_panc: 1, panc_magna: 1, spl_sup: 1, spl_inf: 1,
    short_gastric1: 1, short_gastric2: 1, lgastroepip: 1,
    /* pulmonary (keys are the id with any r_/l_ prefix removed) */
    pa_main: 1, rpa: 1, lpa: 1, truncus: 1, apical: 1, ant_seg: 1, post_seg: 1,
    interlobar: 1, middle: 1, lower: 1, sup_seg: 1, basal_ant: 1, basal_lat: 1,
    basal_post: 1, basal_med: 1, apicopost: 1, lingular: 1, basal_antmed: 1
  };

  /* veins are not arteries, and a room view that draws them the same red
     tells the trainee the wrong thing about what they are looking at */
  function vesselColour(grp) {
    if (grp === 'cava' || grp === 'renal') return 0x3f6f9e;
    if (grp === 'pulmonary') return 0x5a6fc0;   /* deoxygenated, like a vein */
    return 0xb0392f;
  }
  function base(id) { return id.replace(/^[lr]_/, ''); }

  function labelSprite(T, text, colour, px) {
    var pad = 10, f = 'bold ' + px + 'px "IBM Plex Mono", ui-monospace, monospace';
    var c = document.createElement('canvas');
    var x = c.getContext('2d');
    x.font = f;
    var w = Math.ceil(x.measureText(text).width) + pad * 2;
    var h = px + pad * 2;
    c.width = w * 2; c.height = h * 2;
    x = c.getContext('2d');
    x.scale(2, 2);
    x.fillStyle = 'rgba(8,12,14,0.8)';
    x.strokeStyle = 'rgba(140,160,170,0.5)';
    x.lineWidth = 1;
    x.beginPath();
    if (x.roundRect) x.roundRect(0.5, 0.5, w - 1, h - 1, 3); else x.rect(0.5, 0.5, w - 1, h - 1);
    x.fill(); x.stroke();
    x.font = f; x.fillStyle = colour;
    x.textBaseline = 'middle';
    x.fillText(text, pad, h / 2);
    var tex = new T.CanvasTexture(c);
    tex.anisotropy = 4;
    var sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set(w * 1.05, h * 1.05, 1);
    return sp;
  }

  /* letters painted on the patient, so laterality reads off the body
     itself rather than off a cube in the corner */
  function plainLabel(T, text, colour, px) {
    var f = 'bold ' + px + 'px "IBM Plex Mono", ui-monospace, monospace';
    var c = document.createElement('canvas');
    var x = c.getContext('2d');
    x.font = f;
    var w = Math.ceil(x.measureText(text).width) + 8, h = px + 8;
    c.width = w * 2; c.height = h * 2;
    x = c.getContext('2d');
    x.scale(2, 2);
    x.font = f; x.textBaseline = 'middle'; x.textAlign = 'center';
    x.fillStyle = 'rgba(10,14,16,0.55)';
    x.fillText(text, w / 2 + 1.5, h / 2 + 1.5);
    x.fillStyle = colour;
    x.fillText(text, w / 2, h / 2);
    var tex = new T.CanvasTexture(c);
    tex.anisotropy = 4;
    var sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set(w, h, 1);
    return sp;
  }

  function angleText(st) {
    var a = Math.round(st.lao || 0), b = Math.round(st.cra || 0), out = [];
    out.push(a < 0 ? 'RAO ' + (-a) + '\u00b0' : a > 0 ? 'LAO ' + a + '\u00b0' : 'AP');
    if (b) out.push((b > 0 ? 'CRA ' : 'CAU ') + Math.abs(b) + '\u00b0');
    return out.join('  ');
  }

  var T;

  function faceTexture(letter) {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var x = c.getContext('2d');
    x.fillStyle = '#16222a'; x.fillRect(0, 0, 128, 128);
    x.strokeStyle = '#3d5560'; x.lineWidth = 6; x.strokeRect(3, 3, 122, 122);
    x.fillStyle = '#e2eaed';
    x.font = 'bold 74px "IBM Plex Mono", ui-monospace, monospace';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(letter, 64, 68);
    return new T.CanvasTexture(c);
  }

  function Room(canvas) {
    T = global.THREE;
    if (!T) return null;
    if (!ISO) ISO = new T.Vector3(0, -40, -105);
    var renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false });
    } catch (e) {
      if (global.console) console.warn('Room view: WebGL threw on #' + canvas.id, e.message);
      return null;
    }
    if (!renderer || !renderer.getContext()) {
      /* Falling back silently made a missing 3D view impossible to tell from
         a drawing bug, so say which canvas could not take a context. */
      if (global.console) console.warn('Room view: no WebGL context on #' + canvas.id);
      return null;
    }

    this.renderer = renderer;
    this.canvas = canvas;
    renderer.setClearColor(0x080f12, 1);

    var scene = new T.Scene();
    this.scene = scene;
    this.camera = new T.PerspectiveCamera(30, 1.6, 20, 6000);

    scene.add(new T.AmbientLight(0xc6d6de, 1.05));
    var key = new T.DirectionalLight(0xffffff, 1.9);
    key.position.set(-700, 1100, 700);
    scene.add(key);
    var rim = new T.DirectionalLight(0x7fa6bc, 0.75);
    rim.position.set(900, 160, -700);
    scene.add(rim);

    /* ---- table ---- */
    var tableMat = new T.MeshStandardMaterial({
      color: 0x223640, roughness: 0.8, metalness: 0.15,
      transparent: true, opacity: 0.92
    });
    /* runs from past the feet (z -928) to past the head (z ~904) */
    var table = new T.Mesh(new T.BoxGeometry(430, 26, 2000), tableMat);
    table.position.set(0, TABLE_Y - 13, -40);
    scene.add(table);

    /* ---- the room: a floor to stand the gantry on ---- */
    var floor = new T.Mesh(new T.PlaneGeometry(6000, 6000),
      new T.MeshStandardMaterial({ color: 0x0c1418, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    scene.add(floor);

    var grid = new T.GridHelper(6000, 30, 0x24363f, 0x1a272e);
    grid.position.y = FLOOR_Y + 1;
    scene.add(grid);

    /* table pedestal, so the table is not floating */
    var ped = new T.MeshStandardMaterial({ color: 0x1b2a31, roughness: 0.8, metalness: 0.2 });
    var col = new T.Mesh(new T.BoxGeometry(220, TABLE_Y - 26 - FLOOR_Y, 300), ped);
    col.position.set(0, (TABLE_Y - 26 + FLOOR_Y) / 2, -480);
    scene.add(col);
    var foot = new T.Mesh(new T.BoxGeometry(420, 36, 560), ped);
    foot.position.set(0, FLOOR_Y + 18, -480);
    scene.add(foot);


    /* The skeleton and the body are authored in the model frame, where +X is
       her left and +Y posterior. Both go under one group scaled -1 in X and
       Y, the same half turn fy() gives the rest of the room anatomy. */
    var flipGroup = new T.Group();
    flipGroup.scale.set(-1, -1, 1);   /* the same half turn as fy(), not a mirror */
    scene.add(flipGroup);

    /* ---- the patient on the table ---- */
    var skinMat = new T.MeshStandardMaterial({
      color: 0xd8cdb8, transparent: true, opacity: 0.93,
      roughness: 0.95, metalness: 0.0, side: T.DoubleSide
    });
    global.UAESkeleton.body(T).forEach(function (part) {
      var m = new T.Mesh(part.g, skinMat);
      m.position.set(part.p[0], part.p[1], part.p[2]);
      flipGroup.add(m);
    });

    /* ---- bone, translucent so the vessels read through ---- */
    var boneMat = new T.MeshStandardMaterial({
      color: 0xe8eef2, transparent: true, opacity: 0.5,
      depthWrite: false, roughness: 0.55, metalness: 0.0, side: T.DoubleSide
    });
    function addBone(b, parent) {
      var m = new T.Mesh(b.geometry, boneMat);
      if (b.position) m.position.set(b.position[0], b.position[1], b.position[2]);
      if (b.rotation) m.rotation.set(b.rotation[0], b.rotation[1], b.rotation[2]);
      parent.add(m);
      return m;
    }
    global.UAESkeleton.common(T).forEach(function (b) { addBone(b, flipGroup); });

    /* Both pelvises are built once and the live one is shown, as the target
       organ is, so a procedure switch never has to rebuild the room. */
    this.pelvises = {};
    var pelvisHost = this.pelvises;
    ['uae', 'pae'].forEach(function (id) {
      var grp = new T.Group();
      global.UAESkeleton.pelvis(T, id).forEach(function (b) { addBone(b, grp); });
      pelvisHost[id] = grp;
      flipGroup.add(grp);
    });

    /* ---- the target organ and its nodules ---- */
    var self0 = this;
    var utMat = new T.MeshStandardMaterial({
      color: 0x8d5a55, transparent: true, opacity: 0.4,
      depthWrite: false, roughness: 0.75, side: T.DoubleSide
    });
    this.organs = {};
    [['uae', M.UTERUS], ['pae', M.PROSTATE]].forEach(function (pair) {
      var o = pair[1], up = [], ui = [], un = o.outline.length, k;
      for (k = 0; k < un; k++) {
        var p = fy(o.outline[k]);
        up.push(p[0], p[1] + o.depth / 2, p[2]);
      }
      for (k = 0; k < un; k++) {
        var p2 = fy(o.outline[k]);
        up.push(p2[0], p2[1] - o.depth / 2, p2[2]);
      }
      for (k = 1; k < un - 1; k++) ui.push(0, k + 1, k);
      for (k = 1; k < un - 1; k++) ui.push(un, un + k, un + k + 1);
      for (k = 0; k < un; k++) {
        var j2 = (k + 1) % un;
        ui.push(k, j2, un + k, j2, un + j2, un + k);
      }
      var g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(up, 3));
      g.setIndex(ui);
      g.computeVertexNormals();
      var mesh = new T.Mesh(g, utMat);
      self0.organs[pair[0]] = mesh;
      scene.add(mesh);
    });

    /* liver and spleen, as translucent organs, for the procedures that
       draw them */
    this.stainMeshes = (M.STAINS || []).map(function (st) {
      var up = [], ui = [], un = st.outline.length, k;
      for (k = 0; k < un; k++) { var a = fy(st.outline[k]); up.push(a[0], a[1] + st.depth / 2, a[2]); }
      for (k = 0; k < un; k++) { var b = fy(st.outline[k]); up.push(b[0], b[1] - st.depth / 2, b[2]); }
      for (k = 1; k < un - 1; k++) ui.push(0, k + 1, k);
      for (k = 1; k < un - 1; k++) ui.push(un, un + k, un + k + 1);
      for (k = 0; k < un; k++) {
        var j2 = (k + 1) % un;
        ui.push(k, j2, un + k, j2, un + j2, un + k);
      }
      var g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(up, 3));
      g.setIndex(ui);
      g.computeVertexNormals();
      var mesh = new T.Mesh(g, new T.MeshStandardMaterial({
        color: st.id === 'spleen' ? 0x6e2f3b : 0x7c4a30, transparent: true, opacity: 0.38,
        depthWrite: false, roughness: 0.8, side: T.DoubleSide
      }));
      mesh.userData.procs = st.procs;
      scene.add(mesh);
      return mesh;
    });

    var fibMat = new T.MeshStandardMaterial({
      color: 0x6f4a4a, transparent: true, opacity: 0.55, roughness: 0.9
    });
    this.nodules = [];
    M.FIBROIDS.forEach(function (f) {
      var m = new T.Mesh(new T.SphereGeometry(f.r, 20, 14), fibMat);
      var fc = fy(f.c); m.position.set(fc[0], fc[1], fc[2]);
      m.userData.proc = f.proc;
      self0.nodules.push(m);
      scene.add(m);
    });

    /* ---- arteries ---- */
    this.vessels = {};
    var self = this;
    M.VESSELS.forEach(function (v) {
      /* the Y90 patient's named arteries, under the same names with a y_ prefix */
      if (!SHOW[base(v.id)] && !(v.patient && v.proc === 'y90' && !v.generated && !v.grown && SHOW[v.id.replace(/^y_/, '')])) return;
      var pts = v.dense.filter(function (_, i) { return i % 2 === 0 || i === v.dense.length - 1; })
        .map(function (p) { var q = fy(p); return new T.Vector3(q[0], q[1], q[2]); });
      if (pts.length < 2) return;
      var curve = new T.CatmullRomCurve3(pts);
      var r = Math.max(0.9, (v.w[0] + v.w[1]) / 4);
      var g = new T.TubeGeometry(curve, Math.min(80, pts.length * 2), r, 9, false);
      var venous = (v.grp === 'cava' || v.grp === 'renal');
      var m = new T.Mesh(g, new T.MeshStandardMaterial({
        color: vesselColour(v.grp), roughness: 0.45, metalness: 0.05,
        emissive: venous ? 0x0a1a2a : 0x2a0a08, emissiveIntensity: 0.5
      }));
      m.userData.base = vesselColour(v.grp);
      m.userData.id = v.id;
      self.vessels[v.id] = m;
      scene.add(m);
    });

    /* ---- gantry ---- */
    var gantry = new T.Group();
    this.gantry = gantry;
    scene.add(gantry);

    var steel = new T.MeshStandardMaterial({ color: 0xb9c4ca, roughness: 0.45, metalness: 0.45 });

    this.arc = new T.Mesh(new T.TorusGeometry(SOD * 0.97, 30, 14, 72, Math.PI * 1.34), steel);
    gantry.add(this.arc);

    /* the detector rides a short boom off the arc, as it does on a real C */
    this.detBoom = new T.Mesh(new T.BoxGeometry(84, 84, 150), steel);
    gantry.add(this.detBoom);

    this.detPlate = new T.Mesh(new T.BoxGeometry(215, 215, 78),
      new T.MeshStandardMaterial({ color: 0x9aa7ae, roughness: 0.5, metalness: 0.35 }));
    gantry.add(this.detPlate);
    this.detGlow = new T.Mesh(new T.PlaneGeometry(190, 190),
      new T.MeshBasicMaterial({ color: 0xe8a76b, transparent: true, opacity: 0.14,
        side: T.DoubleSide, depthWrite: false }));
    gantry.add(this.detGlow);
    this.detEdge = new T.LineSegments(
      new T.EdgesGeometry(new T.PlaneGeometry(190, 190)),
      new T.LineBasicMaterial({ color: 0xe8a76b, transparent: true, opacity: 0.85 }));
    gantry.add(this.detEdge);

    this.tube = new T.Mesh(new T.BoxGeometry(150, 150, 112), steel);
    gantry.add(this.tube);
    this.srcDot = new T.Mesh(new T.SphereGeometry(11, 16, 12),
      new T.MeshBasicMaterial({ color: 0xf0a73c }));
    gantry.add(this.srcDot);

    this.rays = new T.LineSegments(new T.BufferGeometry(),
      new T.LineBasicMaterial({ color: 0xe8a76b, transparent: true, opacity: 0.42 }));
    gantry.add(this.rays);

    this.srcLabel = plainLabel(T, 'X-ray tube', '#dfe7ea', 30);
    this.detLabel = plainLabel(T, 'Detector (I/I)', '#e8a24b', 30);
    gantry.add(this.srcLabel);
    gantry.add(this.detLabel);

    /* ---- laterality, written on her rather than on a corner cube ---- */
    var lTag = plainLabel(T, 'L', '#e8eef2', 42);
    lTag.position.set(-168, 70, -46);
    scene.add(lTag);
    var rTag = plainLabel(T, 'R', '#e8eef2', 42);
    rTag.position.set(168, 70, -46);
    scene.add(rTag);

    /* ---- the working angles, pinned to the top-left corner ---- */
    this.hudScene = new T.Scene();
    this.hudCam = new T.OrthographicCamera(0, 1, 1, 0, -10, 10);
    this.hudText = null;
    this.hud = null;

    return this;
  }

  /* Place the camera so she reads as lying down: room vertical is +Y.
     The point the camera frames is NOT the isocentre -- framing has to take
     in the floor and the whole figure, while the gantry stays centred on
     the pelvis -- so this returns the isocentre rather than its own target. */
  Room.prototype._place = function (aspect) {
    var az = 54 * Math.PI / 180, el = 22 * Math.PI / 180;
    var d = 3350;
    var look = new T.Vector3(0, -170, -40);   /* mid-figure: feet z -928, head z ~904 */
    this.camera.position.set(
      look.x + Math.sin(az) * Math.cos(el) * d,
      look.y + Math.sin(el) * d,
      look.z + Math.cos(az) * Math.cos(el) * d
    );
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(look);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    return ISO.clone();
  };

  Room.prototype.draw = function (state) {
    var rect = this.canvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(160, Math.round(rect.width)), h = Math.max(110, Math.round(rect.height));
    var pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(pw, ph, false);

    var tgt = this._place(pw / ph);
    /* the C-arm travels along the table to whatever the run is centred on:
       the pelvis for a uterine case, the liver for Y90, the chest for PE */
    var runNow = M.RUNS[state.run];
    if (runNow && runNow.center) {
      var rc = fy(runNow.center);
      tgt = new T.Vector3(rc[0], rc[1], rc[2]);
    }

    /* gantry orientation from the working angles. The patient's left is -x
       here, so LAO swings the detector toward -x: the oblique is negated,
       as it is for the angiogram in gl.js _aim. */
    var a = -state.lao * Math.PI / 180, b = state.cra * Math.PI / 180;
    var ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    var DS = 1;   /* keep in step with gl.js DETECTOR_SIDE */
    var c = new T.Vector3(sa * cb * DS, ca * cb * DS, sb * DS);
    var r = new T.Vector3(ca * DS, -sa * DS, 0);
    var u = new T.Vector3().crossVectors(r, c).normalize();

    /* Real geometry is asymmetric: the detector rides close above the
       patient and the tube sits far below her. Drawing both at SOD made a
       symmetric toy, so carry the asymmetry here and let the arc span it. */
    var det = c.clone().multiplyScalar(DET_D).add(tgt);
    var src = c.clone().multiplyScalar(-SOD).add(tgt);

    /* stub boom from the arc in to the detector */
    this.detBoom.position.copy(c.clone().multiplyScalar((DET_D + SOD * 0.97) / 2).add(tgt));
    this.detBoom.lookAt(tgt);
    this.detBoom.scale.set(1, 1, (SOD * 0.97 - DET_D) / 150);

    this.detPlate.position.copy(det);
    this.detPlate.lookAt(tgt);
    this.detGlow.position.copy(det.clone().sub(c.clone().multiplyScalar(42)));
    this.detGlow.lookAt(tgt);
    this.detEdge.position.copy(this.detGlow.position);
    this.detEdge.quaternion.copy(this.detGlow.quaternion);
    this.tube.position.copy(src);
    this.tube.lookAt(tgt);
    this.tube.rotateX(Math.PI / 2);
    this.srcDot.position.copy(src);

    this.srcLabel.position.copy(src.clone()
      .add(u.clone().multiplyScalar(-96)).add(r.clone().multiplyScalar(36)));
    this.detLabel.position.copy(det.clone()
      .add(u.clone().multiplyScalar(104)).add(r.clone().multiplyScalar(26)));

    /* the C sits in the plane of the beam and the rotation axis */
    this.arc.position.copy(tgt);
    var mtx = new T.Matrix4().makeBasis(r.clone(), c.clone(), u.clone());
    this.arc.setRotationFromMatrix(mtx);
    this.arc.rotateZ(-0.56 * Math.PI);

    /* beam rays: the cone edges plus a few through the anatomy */
    var pos = [], half = 104;
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (s) {
      var corner = det.clone()
        .add(r.clone().multiplyScalar(half * s[0]))
        .add(u.clone().multiplyScalar(half * s[1]));
      pos.push(src.x, src.y, src.z, corner.x, corner.y, corner.z);
    });
    for (var i = -2; i <= 2; i++) {
      var p2 = det.clone().add(r.clone().multiplyScalar(i * half * 0.45));
      pos.push(src.x, src.y, src.z, p2.x, p2.y, p2.z);
    }
    this.rays.geometry.dispose();
    var rg = new T.BufferGeometry();
    rg.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    this.rays.geometry = rg;

    var self = this;
    /* only the live procedure's tree, and only the live prostatic origin */
    var proc = M.activeProc();
    Object.keys(this.organs).forEach(function (k) { self.organs[k].visible = (k === proc); });
    (this.stainMeshes || []).forEach(function (m) { m.visible = m.userData.procs.indexOf(proc) >= 0; });
    /* A procedure with no pelvis of its own -- IVC filter placement is not
       sex-specific -- falls back rather than showing none at all. The same
       fallback is in gl.js, so the two panels agree. */
    var pelvisKey = this.pelvises[proc] ? proc : 'uae';
    Object.keys(this.pelvises).forEach(function (k) { self.pelvises[k].visible = (k === pelvisKey); });
    this.nodules.forEach(function (m) { m.visible = m.userData.proc === proc; });
    Object.keys(this.vessels).forEach(function (id) {
      var m = self.vessels[id];
      m.visible = M.drawable(M.BY_ID[id]);
      var sel = state && state.selected === id;
      var hov = state && state.hover === id;
      m.material.color.setHex(sel ? 0xffffff : hov ? 0xe0786a : (m.userData.base || 0xb0392f));
      m.material.emissiveIntensity = (sel || hov) ? 1.2 : 0.5;
    });

    var rnd = this.renderer;
    rnd.setScissorTest(false);
    rnd.setViewport(0, 0, pw, ph);
    rnd.clear();
    rnd.render(this.scene, this.camera);

    /* working angles, top left */
    /* The readout is drawn in device pixels, so its size has to follow the
       canvas: a fixed 30px filled the small side panel end to end. */
    var hudPx = Math.max(11, Math.min(30, Math.round(ph * 0.058)));
    var txt = angleText(state) + '|' + hudPx;
    if (txt !== this.hudText) {
      if (this.hud) {
        this.hudScene.remove(this.hud);
        this.hud.material.map.dispose();
        this.hud.material.dispose();
      }
      this.hud = plainLabel(T, angleText(state), '#dfe7ea', hudPx);
      this.hudScene.add(this.hud);
      this.hudText = txt;
    }
    var hw = this.hud.scale.x, hh = this.hud.scale.y, pad = Math.round(ph * 0.03);
    this.hud.position.set(pad + hw / 2, ph - pad - hh / 2, 0);
    this.hudCam.right = pw; this.hudCam.top = ph;
    this.hudCam.updateProjectionMatrix();
    rnd.autoClear = false;
    rnd.clearDepth();
    rnd.render(this.hudScene, this.hudCam);
    rnd.autoClear = true;
  };

  global.UAERoom = {
    create: function (canvas) {
      try { return new Room(canvas); } catch (e) {
        if (global.console) console.warn('Room view unavailable:', e.message);
        return null;
      }
    }
  };
})(window);
