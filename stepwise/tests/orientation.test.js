'use strict';
/* LAO/RAO and the anterior/posterior anatomy, pinned.

   LAO puts the detector over the patient's left-anterior, so structures
   further back (the spine) shift to the image right of structures in
   front; RAO is the reverse. CRA tilts it toward the head, so posterior
   structures rise up the image (inlet); CAU is the reverse, and anterior
   structures ride up (outlet). The model frame is x = patient left,
   y = posterior, z = cranial. */
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const sandbox = { window: {} };
vm.createContext(sandbox);
for (const f of ['patient-gi.js', 'patient-gi-organs.js', 'patient-pe.js', 'patient-y90.js', 'model.js', 'render.js', 'viewscore.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f), 'utf8'), sandbox);
}
const M = sandbox.window.UAEModel, R = sandbox.window.UAERender, V = sandbox.window.UAEView;

const FRONT = [0, -40, -80], BACK = [0, 40, -80];   /* same height, 80 mm apart */
const LEFT = [50, 0, -80], RIGHT = [-50, 0, -80];

function cam(lao, cra) { return R.makeCamera(lao, cra, 300, [0, 0, -80], 600, 600); }

test('LAO moves posterior structures to the image right, RAO to the left', () => {
  const shift = l => { const c = cam(l, 0); return c.project(BACK)[0] - c.project(FRONT)[0]; };
  assert.ok(shift(30) > 20, 'LAO 30');
  assert.ok(shift(-30) < -20, 'RAO 30');
  assert.ok(shift(60) > shift(30), 'steeper LAO shifts further');
  assert.ok(Math.abs(shift(0)) < 1e-6, 'AP has no shift');
});

test('CAU lifts anterior structures (outlet), CRA lowers them (inlet)', () => {
  const rise = c => { const k = cam(0, c); return k.project(BACK)[1] - k.project(FRONT)[1]; };  /* + when anterior is higher */
  assert.ok(rise(-25) > 20, 'CAU 25: anterior above posterior');
  assert.ok(rise(25) < -20, 'CRA 25: anterior below posterior');
  assert.ok(Math.abs(rise(0)) < 1e-6, 'AP has no vertical shift');
});

test('patient left stays on the image right at AP and in either oblique', () => {
  for (const l of [0, 30, -30]) {
    const c = cam(l, 0);
    assert.ok(c.project(LEFT)[0] > c.project(RIGHT)[0], `at ${l}`);
  }
});

test('a left lateral (LAO 90) puts anterior on the image left', () => {
  const c = cam(90, 0);
  assert.ok(c.project(FRONT)[0] < c.project(BACK)[0]);
});

test('the view scorer projects exactly like the renderer', () => {
  for (const [l, c] of [[30, 0], [-35, 10], [0, -25], [55, 20]]) {
    const k = R.makeCamera(l, c, 300, [0, 0, 0], 600, 600), ax = V.axes(l, c);
    const p = [17, -23, 41], q = k.project(p);
    const x = (q[0] - 300) / k.scale, y = (300 - q[1]) / k.scale;
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    assert.ok(Math.abs(x - dot(p, ax.r)) < 1e-6, `r at ${l},${c}`);
    assert.ok(Math.abs(y - dot(p, ax.u)) < 1e-6, `u at ${l},${c}`);
  }
});

/* ---------- anatomy: which arteries run forward and which run back ---------- */

const ant = (v, mm = 25) => {
  const d = v.dense; let acc = 0, b = d[d.length - 1];
  for (let i = 1; i < d.length; i++) {
    acc += Math.hypot(d[i][0] - d[i - 1][0], d[i][1] - d[i - 1][1], d[i][2] - d[i - 1][2]);
    if (acc >= mm) { b = d[i]; break; }
  }
  const w = [b[0] - d[0][0], b[1] - d[0][1], b[2] - d[0][2]];
  return -w[1] / Math.hypot(...w);              /* + anterior, - posterior */
};
const end = id => M.BY_ID[id].dense[M.BY_ID[id].dense.length - 1];
/* the anterior sacral surface, from skeleton.js: the front of the extruded
   sacrum, which comes forward as it descends */
const sacralFront = z => 71 + 0.22 * Math.max(-110, z + 14);

test('anterior structures sit in front of posterior ones', () => {
  M.setProcedure('uae');
  const y = id => M.BY_ID[id].dense[Math.floor(M.BY_ID[id].dense.length / 2)][1];
  assert.ok(y('l_iea') < y('aorta') && y('r_iea') < y('aorta'), 'abdominal wall in front of the aorta');
  M.setProcedure('gi');
  assert.ok(y('sma') < y('aorta'), 'SMA in front of the aorta');
  assert.ok(y('p_sma') < y('p_aorta'), 'patient SMA in front of the patient aorta');
});

test('pelvic arteries leave in the right anteroposterior direction', () => {
  const FORWARD = ['eia', 'antdiv', 'obturator', 'umbilical', 'supvesical', 'ua_desc', 'iea'];
  const BACKWARD = ['iia', 'postdiv', 'siggluteal', 'infgluteal', 'pudendal'];
  M.setProcedure('uae');
  for (const s of ['l', 'r']) {
    for (const k of FORWARD) assert.ok(ant(M.BY_ID[`${s}_${k}`]) > 0.15, `${s}_${k} should run anteriorly`);
    for (const k of BACKWARD) assert.ok(ant(M.BY_ID[`${s}_${k}`]) < -0.15, `${s}_${k} should run posteriorly`);
    assert.ok(ant(M.BY_ID[`${s}_midrectal`]) < 0.15, `${s}_midrectal heads for the rectum, not forward`);
  }
  M.setProcedure('pae');
  for (const s of ['l', 'r']) {
    for (const n of [1, 2, 3, 4, 5]) assert.ok(ant(M.BY_ID[`${s}_pa_orig${n}`]) > 0.15, `${s}_pa_orig${n}`);
  }
});

test('front-to-back order at the pelvic floor', () => {
  M.setProcedure('uae');
  for (const s of ['l', 'r']) {
    const rect = end(`${s}_midrectal`), cervix = end(`${s}_ua_trans`);
    const vag = end(`${s}_infvesical`), bladder = end(`${s}_supvesical`), sac = end(`${s}_latsacral`);
    assert.ok(rect[1] < sacralFront(rect[2]) - 3, `${s}: rectum must sit in front of the sacrum`);
    assert.ok(rect[1] > cervix[1] && rect[1] > vag[1], `${s}: rectum behind cervix and vagina`);
    assert.ok(bladder[1] < cervix[1], `${s}: bladder in front of the cervix`);
    assert.ok(Math.abs(sac[1] - sacralFront(sac[2])) < 10, `${s}: lateral sacral lies on the sacrum`);
  }
  M.setProcedure('pae');
  for (const s of ['l', 'r']) {
    assert.ok(end(`${s}_midrectal`)[1] > end(`${s}_pa_post`)[1], `${s}: rectum behind the prostate`);
    assert.ok(end(`${s}_pa_ant`)[1] < end(`${s}_pa_post`)[1], `${s}: anterolateral branch in front of posterolateral`);
  }
});

/* ---------- straight obliques the literature agrees on ---------- */

test('origins open in the obliques the literature uses', () => {
  const score = (proc, id, run, l) => { M.setProcedure(proc); return V.score(M.BY_ID[id], run, l, 0).score; };
  /* contralateral oblique for the internal iliac origin */
  assert.ok(score('uae', 'l_iia', 'pelvic', -30) > score('uae', 'l_iia', 'pelvic', 30) + 15);
  assert.ok(score('uae', 'r_iia', 'pelvic', 30) > score('uae', 'r_iia', 'pelvic', -30) + 15);
  /* ipsilateral oblique separates the divisions (pelvic trauma literature) */
  assert.ok(score('uae', 'l_postdiv', 'l_iia', 30) > score('uae', 'l_postdiv', 'l_iia', -30) + 30);
  assert.ok(score('uae', 'r_postdiv', 'r_iia', -30) > score('uae', 'r_postdiv', 'r_iia', 30) + 30);
  /* lateral for the celiac origin */
  assert.ok(score('y90', 'celiac', 'y90_aorto', 90) > score('y90', 'celiac', 'y90_aorto', 0) + 30);
  /* the patient's own celiac and SMA: a lateral lays the origins out across
     the detector far better than an AP (their scores also carry this
     patient's crowded upper abdomen, so compare how laid out they are) */
  const fsAt = (id, l) => { M.setProcedure('gi'); return V.score(M.BY_ID[id], 'gi_aorto', l, 0).fs; };
  for (const id of ['p_celiac', 'p_sma']) assert.ok(fsAt(id, 90) > fsAt(id, 0) + 0.1, id + ' lateral');
  /* ipsilateral 35 for the commonest prostatic origin (de Assis IV) */
  M.setProcedure('pae'); M.setOrigin(4);
  assert.ok(score('pae', 'l_pa_orig4', 'pae_l_iia', 35) > 70);
  assert.ok(score('pae', 'l_pa_orig4', 'pae_l_iia', 35) > score('pae', 'l_pa_orig4', 'pae_l_iia', -35) + 30);
});
