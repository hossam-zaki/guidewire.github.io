'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
/* the patient-derived anatomy loads first, exactly as in index.html */
const read = files => files.map(f => fs.readFileSync(path.join(__dirname, '../js', f), 'utf8')).join('\n');
const source = read(['patient-gi.js', 'patient-gi-organs.js', 'patient-pe.js', 'patient-y90.js', 'model.js']);
/* the authored hepatic tree, which the Y90 patient replaces on the page */
const authoredY90 = read(['patient-gi.js', 'patient-gi-organs.js', 'patient-pe.js', 'model.js']);
function load(search) {
  const sandbox = { window: search ? { location: { search } } : {} };
  vm.runInNewContext(source, sandbox);
  return sandbox.window.UAEModel;
}
function loadAuthoredY90() {
  const sandbox = { window: {} };
  vm.runInNewContext(authoredY90, sandbox);
  return sandbox.window.UAEModel;
}
const M = load();
const distance = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
function pathDistance(p, points) {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], d = points[i].map((x, j) => x - a[j]);
    const denom = d.reduce((s, x) => s + x*x, 0);
    const t = Math.max(0, Math.min(1, d.reduce((s, x, j) => s + x*(p[j]-a[j]), 0) / (denom || 1)));
    best = Math.min(best, distance(p, a.map((x, j) => x + d[j]*t)));
  }
  return best;
}

test('all branches meet their final parent centerline, including after meander', () => {
  assert.equal(new Set(M.VESSELS.map(v => v.id)).size, M.VESSELS.length);
  for (const v of M.VESSELS) {
    assert.ok(v.dense.every(p => p.every(Number.isFinite)), v.id);
    assert.ok(v.len3 > 0, v.id);
    if (v.parent) {
      assert.ok(M.BY_ID[v.parent], v.id);
      assert.ok(pathDistance(v.dense[0], M.BY_ID[v.parent].dense) < 1e-6, v.id + ' disconnected');
    }
  }
});

test('selective uterine injections fill only the connected ipsilateral plexus', () => {
  for (const side of ['l', 'r']) {
    const open = M.opacified(M.RUNS[side + '_ua'].roots);
    const plexus = M.VESSELS.filter(v => v.fibroid && open[v.id]);
    assert.ok(plexus.length > 10);
    for (const v of plexus) {
      assert.equal(v.side.toLowerCase(), side);
      assert.ok(M.FIBROIDS.find(f => f.id === v.fibroid).supply.includes(v.side));
    }
    assert.ok(!open[(side === 'l' ? 'r' : 'l') + '_ua_asc']);
    assert.ok(!open[side + '_eia']);
  }
});

test('geometry is deterministic across reloads', () => {
  assert.equal(JSON.stringify(M.VESSELS), JSON.stringify(load().VESSELS));
});

test('each de Assis origin re-roots the prostatic artery and keeps the gland reachable', () => {
  const M = load();
  M.setProcedure('pae');
  const parentOf = {};
  for (const n of [1, 2, 3, 4, 5]) {
    M.setOrigin(n);
    assert.equal(M.activeOrigin(), n);
    for (const side of ['l', 'r']) {
      assert.equal(M.BY_ID[side + '_pa_trunk'].parent, side + '_pa_orig' + n);
      parentOf[side + n] = true;
    }
    // reachable from a flush aortogram, i.e. the chain to the aorta is intact
    const open = M.opacified(M.RUNS.pae_aorto.roots);
    assert.ok(open.l_pa_trunk, 'type ' + n + ': left trunk unreachable');
    assert.ok(open.r_pa_trunk, 'type ' + n + ': right trunk unreachable');
    assert.ok(open.l_pa_ant && open.r_pa_ant);
    // and exactly one origin variant is live per side
    const lit = Object.keys(open).filter(id => /_pa_orig\d$/.test(id)).sort();
    assert.deepEqual(lit, ['l_pa_orig' + n, 'r_pa_orig' + n]);
  }
  assert.equal(Object.keys(parentOf).length, 10);
});

test('the two procedures never share a vessel on screen', () => {
  const M = load();
  const uterineish = id => /_(ua_|arc\d|ovarian|ov_anast|roundlig|cervicovaginal)/.test(id);
  const prostatic = id => /_pa_/.test(id);

  M.setProcedure('uae');
  for (const key of Object.keys(M.RUNS).filter(k => M.RUNS[k].proc === 'uae')) {
    const open = Object.keys(M.opacified(M.RUNS[key].roots));
    assert.ok(!open.some(prostatic), key + ' leaked prostatic vessels');
  }

  M.setProcedure('pae');
  for (const key of Object.keys(M.RUNS).filter(k => M.RUNS[k].proc === 'pae')) {
    const open = Object.keys(M.opacified(M.RUNS[key].roots));
    assert.ok(!open.some(uterineish), key + ' leaked uterine vessels');
  }
});

test('the prostatic anastomoses land on the vessels they are named for', () => {
  const M = load();
  const end = id => M.BY_ID[id].dense[M.BY_ID[id].dense.length - 1];
  const near = (p, id) => pathDistance(p, M.BY_ID[id].dense);
  for (const s of ['l', 'r']) {
    assert.ok(near(end(s + '_pa_an_pud'), s + '_pudendal') < 4, s + ' pudendal anastomosis adrift');
    assert.ok(near(end(s + '_pa_an_rect'), s + '_midrectal') < 4, s + ' rectal anastomosis adrift');
    assert.ok(near(end(s + '_pa_an_ves'), s + '_supvesical') < 4, s + ' vesical anastomosis adrift');
  }
  // the crossover reaches the far side of the midline
  assert.ok(end('l_pa_an_cross')[0] * end('r_pa_an_cross')[0] < 0, 'crossover does not cross');
});

test('the cavogram is venous only, and the arterial runs stay arterial', () => {
  const M = load();
  const venous = id => M.BY_ID[id].proc === 'ivc';
  M.setProcedure('ivc');
  for (const key of Object.keys(M.RUNS).filter(k => M.RUNS[k].proc === 'ivc')) {
    const open = Object.keys(M.opacified(M.RUNS[key].roots));
    assert.ok(open.length > 5, key + ' lit almost nothing');
    for (const id of open) {
      assert.equal(M.BY_ID[id].proc, 'ivc', key + ' lit a non-venous vessel: ' + id);
    }
  }
  for (const proc of ['uae', 'pae']) {
    M.setProcedure(proc);
    for (const key of Object.keys(M.RUNS).filter(k => M.RUNS[k].proc === proc)) {
      const open = Object.keys(M.opacified(M.RUNS[key].roots));
      assert.ok(!open.some(venous), key + ' leaked venous vessels');
    }
  }
});

test('the landing level follows the caval variant and stays inside the cava', () => {
  const M = load();
  M.setProcedure('ivc');
  const infra = M.BY_ID.ivc_infra.dense;
  const renalSeg = M.BY_ID.ivc_renal.dense;
  const lo = infra[0][2], hi = renalSeg[renalSeg.length - 1][2];

  const seen = {};
  for (const v of M.CAVA_VARIANTS) {
    M.setVariant(v.n);
    const z = M.lowestRenalZ();
    assert.ok(z !== null, v.name + ': no renal vein found');
    assert.ok(z > lo && z < hi, v.name + ': renal level ' + z + ' outside the cava');
    seen[v.n] = z;
    // whatever the variant, the vein that sets the level is actually drawn
    const open = M.opacified(M.RUNS.ivc_cavogram.roots);
    const setter = M.VESSELS.filter(x => x.proc === 'ivc' && x.inflow &&
      /renal vein/i.test(x.name || '') && M.drawable(x) &&
      Math.abs(x.dense[0][2] - z) < 0.01);
    assert.equal(setter.length, 1, v.name + ': level is not set by exactly one vein');
    assert.ok(open[setter[0].id], v.name + ': the vein setting the level is not opacified');
  }
  // the variants that exist to move the level actually move it
  assert.ok(seen[2] < seen[1], 'retroaortic should enter lower than standard');
  assert.ok(seen[3] < seen[1], 'circumaortic posterior limb should enter lower');
  assert.ok(seen[4] < seen[1], 'an accessory right renal vein should enter lower');
});

test('inflow vessels are drawn but carry no contrast of their own', () => {
  const M = load();
  M.setProcedure('ivc');
  M.setVariant(1);
  const open = M.opacified(M.RUNS.ivc_cavogram.roots);
  const inflow = Object.keys(open).filter(id => M.BY_ID[id].inflow);
  assert.ok(inflow.length >= 3, 'expected several inflow tributaries lit');
  // every one of them hangs off the cava, which is what puts the defect in it
  for (const id of inflow) {
    const parent = M.BY_ID[id].parent;
    assert.ok(/^(ivc_|l_renalv)/.test(parent), id + ' does not arise from the cava');
  }
});

test('each bleeding source only shows on a run that feeds it', () => {
  const M = load();
  M.setProcedure('gi');
  const giRuns = Object.keys(M.RUNS).filter(k => M.RUNS[k].proc === 'gi');
  const seen = {};
  for (const src of M.BLEED_SOURCES) {
    M.setVariant(src.n);
    const live = M.nodules();
    assert.equal(live.length, 1, src.name + ': expected exactly one extravasation');
    const node = live[0];
    assert.equal(node.feeder, src.feeder);

    const shows = giRuns.filter(k => M.nodeFed(node, M.opacified(M.RUNS[k].roots)));
    // the aortogram sees everything, and the superselective run is re-rooted
    assert.ok(shows.includes('gi_aorto'), src.name + ': missing from the aortogram');
    assert.ok(shows.includes('gi_super'), src.name + ': missing from its own superselective run');
    // and it must NOT show on a territory that does not feed it
    seen[src.n] = shows;
  }
  // a sigmoid bleed is invisible on every celiac and SMA run, which is the lesson
  assert.ok(!seen[4].includes('gi_celiac'));
  assert.ok(!seen[4].includes('gi_sma'));
  // and an upper GI bleed is invisible on the inferior mesenteric
  assert.ok(!seen[1].includes('gi_ima'));
  assert.ok(!seen[2].includes('gi_ima'));
  // a right colic bleed is an SMA problem, not a celiac or IMA one
  assert.ok(seen[3].includes('gi_sma'));
  assert.ok(!seen[3].includes('gi_celiac') && !seen[3].includes('gi_ima'));
});

test('the arcades actually join the territories they are supposed to bridge', () => {
  const M = load();
  const end = id => M.BY_ID[id].dense[M.BY_ID[id].dense.length - 1];
  // pancreaticoduodenal arcade: celiac side meets SMA side
  assert.ok(distance(end('sup_pancduod'), end('inf_pancduod')) < 4,
    'the pancreaticoduodenal arcade does not meet');
  // marginal artery links the IMA territory back to the SMA's middle colic
  assert.ok(pathDistance(end('marginal'), M.BY_ID.mca_left.dense) < 4,
    'the marginal artery does not reach the middle colic');
  // and the two halves of the arcade come from different trunks
  const up = id => { let v = M.BY_ID[id]; while (v.parent) v = M.BY_ID[v.parent]; return v.id; };
  assert.equal(up('sup_pancduod'), 'aorta');
  assert.notEqual(M.BY_ID.sup_pancduod.parent, M.BY_ID.inf_pancduod.parent);
});

test('the colic arteries form one continuous marginal arcade, caecum to rectum', () => {
  const M = load();
  const end = id => M.BY_ID[id].dense[M.BY_ID[id].dense.length - 1];
  const joins = [
    ['ic_ileal', 'sma_term'], ['ic_colic', 'rc_desc'], ['rc_asc', 'mca_right'],
    ['marginal_tc', 'mca_left'], ['marginal', 'mca_left'], ['lc_desc', 'sigmoid'],
    ['marginal_sig', 'sup_rectal']
  ];
  for (const [a, b] of joins) {
    assert.ok(pathDistance(end(a), M.BY_ID[b].dense) < 5, a + ' does not reach ' + b);
  }
  // SMA colics on one side of the splenic flexure, IMA colics on the other
  const up = id => { let v = M.BY_ID[id]; while (v.parent && v.parent !== 'sma' && v.parent !== 'ima') v = M.BY_ID[v.parent]; return v.parent; };
  for (const id of ['mid_colic', 'mca_right', 'mca_left', 'right_colic', 'rc_asc', 'ileocolic', 'ic_colic', 'appendicular'])
    assert.equal(up(id), 'sma', id);
  for (const id of ['left_colic', 'marginal', 'lc_desc', 'sigmoid', 'sigmoid2', 'sigmoid3', 'sup_rectal_r'])
    assert.equal(up(id), 'ima', id);
});

test('the colon sits where it should front to back', () => {
  const M = load();
  const midY = id => { const d = M.BY_ID[id].dense; return d[Math.floor(d.length / 2)][1]; };  /* + posterior */
  // the transverse colon hangs forward; ascending and descending are retroperitoneal
  assert.ok(midY('marginal_tc') < midY('rc_asc') - 10, 'transverse colon should be in front of the ascending colon');
  assert.ok(midY('marginal_tc') < midY('marginal') - 10, 'transverse colon should be in front of the descending colon');
  // every colic artery is in front of the aorta
  for (const id of ['mid_colic', 'right_colic', 'ileocolic', 'left_colic', 'sigmoid'])
    assert.ok(midY(id) < midY('aorta_visc'), id + ' behind the aorta');
  // the superior rectal runs behind the sigmoid loop, on the back of the rectum
  assert.ok(midY('sup_rectal_r') > midY('marginal_sig') + 10, 'superior rectal should be posterior to the sigmoid');
});

test('the visceral runs stay visceral', () => {
  const M = load();
  M.setProcedure('gi');
  for (const key of Object.keys(M.RUNS).filter(k => M.RUNS[k].proc === 'gi')) {
    const open = Object.keys(M.opacified(M.RUNS[key].roots));
    assert.ok(open.length > 3, key + ' lit almost nothing');
    for (const id of open) {
      const p = M.BY_ID[id].proc;
      assert.ok(p === 'gi' || !p, key + ' lit a non-visceral vessel: ' + id);
    }
  }
});

test('authored Y90 runs stay in the liver’s territory and its shared feeders', () => {
  const M = loadAuthoredY90();
  M.setProcedure('y90');
  for (const key of Object.keys(M.RUNS).filter(k => M.RUNS[k].proc === 'y90')) {
    const open = Object.keys(M.opacified(M.RUNS[key].roots));
    assert.ok(open.length > 0, key + ' lit nothing');
    for (const id of open) assert.ok(M.drawable(M.BY_ID[id]), key + ' lit a vessel Y90 does not draw: ' + id);
  }
});

test('authored hepatic variants move the right lobe and the tumour to the right trunk', () => {
  const M = loadAuthoredY90();
  M.setProcedure('y90');
  const h1 = M.FIBROIDS.find(f => f.id === 'h1');
  const fed = run => M.nodeFed(h1, M.opacified(M.RUNS[run].roots));
  M.setVariant(1);
  assert.ok(fed('y90_celiac') && fed('y90_right') && !fed('y90_sma'), 'conventional: tumour on the celiac, not the SMA');
  M.setVariant(2);
  assert.ok(fed('y90_sma') && !fed('y90_celiac') && fed('y90_right'), 'replaced RHA: tumour on the SMA only');
  assert.equal(M.BY_ID.cystic.parent, 'rha_repl', 'the cystic follows the replaced trunk');
  M.setVariant(3);
  assert.ok(M.opacified(['lgastric']).lha_lat, 'replaced LHA: the left lobe fills from the left gastric');
  assert.ok(!M.opacified(['phepatic']).lha_lat, 'replaced LHA: the proper hepatic no longer fills the left lobe');
  M.setVariant(1);
  assert.ok(M.opacified(['phepatic']).lha_lat && !M.opacified(['lgastric']).lha_lat);
});

test('authored hepatic trunks meet where their branches start, and sit right front to back', () => {
  const M = loadAuthoredY90();
  const end = id => M.BY_ID[id].dense[M.BY_ID[id].dense.length - 1];
  assert.ok(distance(end('rha'), end('rha_repl')) < 4, 'replaced and conventional right hepatic end apart');
  assert.ok(distance(end('lha'), end('lha_repl')) < 4, 'replaced and conventional left hepatic end apart');
  assert.ok(distance(end('rgastric'), end('lgastric')) < 8, 'right and left gastric do not meet on the lesser curve');
  const midY = id => { const d = M.BY_ID[id].dense; return d[Math.floor(d.length / 2)][1]; };  /* + posterior */
  assert.ok(midY('falciform') < midY('mha') - 10, 'falciform should run forward to the abdominal wall');
  assert.ok(midY('rha_post') > midY('rha_ant') + 15, 'posterior sector behind the anterior sector');
  assert.ok(midY('rha_repl') > midY('chepatic'), 'replaced RHA runs behind the hepatic artery and portal vein');
});

test('the splenic artery reaches the spleen and the gastroepiploic arcade closes', () => {
  const M = loadAuthoredY90();
  const end = id => M.BY_ID[id].dense[M.BY_ID[id].dense.length - 1];
  const spleen = M.STAINS.find(s => s.id === 'spleen');
  const cx = spleen.outline.reduce((a, p) => a + p[0], 0) / spleen.outline.length;
  const cz = spleen.outline.reduce((a, p) => a + p[2], 0) / spleen.outline.length;
  for (const id of ['spl_sup', 'spl_inf']) {
    const p = end(id);
    assert.ok(Math.hypot(p[0] - cx, p[2] - cz) < 45, id + ' does not reach the spleen');
  }
  assert.ok(distance(end('lgastroepip'), end('rgastroepip')) < 8, 'gastroepiploic arcade does not meet');
  // spleen is posterolateral on the left, the left lobe of the liver anterior
  const sy = spleen.outline[0][1], ly = M.STAINS.find(s => s.id === 'liver_l').outline[0][1];
  assert.ok(sy > ly + 20, 'spleen should sit behind the left lobe of the liver');
  assert.ok(cx > 60, 'spleen should be on the patient’s left');
});

test('authored liver stains lobe by lobe from whichever trunk feeds it', () => {
  const M = loadAuthoredY90();
  M.setProcedure('y90');
  const st = id => M.STAINS.find(s => s.id === id);
  const fed = (id, run) => M.stainFed(st(id), M.opacified(M.RUNS[run].roots));
  M.setVariant(1);
  assert.ok(fed('liver_r', 'y90_celiac') && fed('liver_l', 'y90_celiac') && fed('spleen', 'y90_celiac'));
  assert.ok(!fed('liver_r', 'y90_sma'));
  M.setVariant(2);
  assert.ok(!fed('liver_r', 'y90_celiac') && fed('liver_r', 'y90_sma') && fed('liver_l', 'y90_celiac'));
  M.setVariant(1);
});

test('splenic embolization: each injury shows on the runs that feed it', () => {
  const M = load();
  M.setProcedure('sae');
  for (const v of M.SPLENIC_INJURIES) {
    M.setVariant(v.n);
    const nod = M.nodules();
    assert.ok(nod.length > 0, v.name + ' has no lesion');
    for (const key of ['sae_celiac', 'sae_splenic', 'sae_super']) {
      const open = M.opacified(M.RUNS[key].roots);
      for (const f of nod) assert.ok(M.nodeFed(f, open), v.name + ' lesion missing from ' + key);
      for (const id of Object.keys(open)) assert.ok(M.drawable(M.BY_ID[id]), key + ' lit a vessel SAE does not draw: ' + id);
    }
  }
  // the proximal zone is bracketed by the two pancreatic branches, in that order along the trunk
  M.setVariant(1);
  const along = id => M.BY_ID[id].parentDistance;
  assert.equal(M.BY_ID.dorsal_panc.parent, 'splenic');
  assert.equal(M.BY_ID.panc_magna.parent, 'splenic');
  assert.ok(along('dorsal_panc') < along('panc_magna'), 'dorsal pancreatic should leave before the great pancreatic');
});

test('PE: clot patterns show filling defects, cut-offs and perfusion defects where they should', () => {
  const M = load();
  M.setProcedure('pe');
  const B = M.BY_ID;
  const open = () => M.opacified(M.RUNS.pe_main.roots);
  const side = s => Object.keys(B).filter(id => B[id].proc === 'pe' && B[id].patient && !B[id].clot && !B[id].generated && B[id].lobe && B[id].lobe[0] === s);
  const lungStains = () => M.STAINS.filter(st => M.stainLive(st) && st.organ === 'lung');
  // this patient: saddle embolus, left pulmonary artery occluded from its origin
  M.setVariant(1);
  let o = open();
  assert.ok(o.clot_saddle_r && o.clot_saddle_l, 'saddle defect missing');
  assert.ok(o.lpa && o.rpa && o.r_truncus && o.r_lower && o.r_middle, 'right lung and the left stump should fill');
  assert.ok(!side('l').some(id => o[id]), 'nothing beyond the left main clot should fill');
  assert.ok(side('r').filter(id => o[id]).length > 80, 'the right lung should fill');
  let st = lungStains();
  assert.ok(st.length >= 20, 'lung territories missing');
  assert.ok(st.filter(s => s.lobe[0] === 'l').every(s => !M.stainFed(s, o)), 'the left lung should not perfuse');
  assert.ok(st.filter(s => s.lobe[0] === 'r').every(s => M.stainFed(s, o)), 'the right lung should perfuse');
  // both lower lobes: basal branches cut off, and wedges of lower lobe unperfused
  M.setVariant(2);
  o = open();
  assert.ok(o.clot_rll && o.clot_lll && o.r_truncus && o.l_upper);
  const cut2 = Object.keys(B).filter(id => B[id].proc === 'pe' && (B[id].occluded || []).includes(2));
  assert.ok(cut2.length > 10 && cut2.every(id => !o[id]) && cut2.some(id => id[0] === 'r') && cut2.some(id => id[0] === 'l'));
  st = lungStains();
  for (const s of ['r', 'l']) {
    const lower = st.filter(x => x.lobe === s + '_lower');
    assert.ok(lower.some(x => !M.stainFed(x, o)) && lower.some(x => M.stainFed(x, o)), s + ' lower lobe should be partly perfused');
  }
  // right main: middle and lower lobes cut off, the upper lobe and the left lung fill
  M.setVariant(3);
  o = open();
  assert.ok(o.clot_rmain && !o.r_interlobar && !o.r_middle && !o.r_lower, 'right main occlusion should cut off the middle and lower lobes');
  assert.ok(o.r_truncus && o.l_lower && o.l_upper, 'the upper lobe and the left lung should still fill');
  assert.ok(lungStains().filter(x => x.lobe === 'r_middle').every(x => !M.stainFed(x, o)), 'middle lobe should not perfuse');
  // after treatment everything refills
  M.setVariant(4);
  o = open();
  assert.ok(!Object.keys(o).some(id => B[id].clot), 'no clot after treatment');
  assert.ok(side('l').every(id => o[id]) && side('r').every(id => o[id]), 'everything refills after treatment');
  assert.ok(lungStains().every(x => M.stainFed(x, o)), 'both lungs perfuse after treatment');
  for (const id of Object.keys(o)) assert.ok(B[id].proc === 'pe' || B[id].generated, 'pulmonary run lit ' + id);
  // clot is never sprouted from, and the pulmonary tree stays out of every other procedure
  assert.ok(!M.VESSELS.some(v => v.generated && B[v.parent] && B[v.parent].clot));
  M.setProcedure('uae');
  assert.ok(!Object.keys(M.opacified(M.RUNS.aortogram.roots)).some(id => B[id].proc === 'pe'));
  assert.ok(!M.STAINS.some(s => s.organ === 'lung' && M.stainLive(s)), 'lung territories live outside PE');
});

test('PE anatomy (patient): right longer, left arching back, lower lobes posterior, both lungs in their own hemithorax', () => {
  const M = load();
  M.setProcedure('pe');
  const B = M.BY_ID, end = id => B[id].dense[B[id].dense.length - 1];
  const mid = id => { const d = B[id].dense; return d[Math.floor(d.length / 2)]; };
  assert.ok(M.PATIENT_PE && B.pa_main.patient, 'patient-pe.js did not load');
  assert.ok(B.rpa.len3 > B.lpa.len3, 'right pulmonary artery longer than the left');
  assert.ok(mid('lpa')[1] > mid('pa_main')[1] + 10, 'left pulmonary artery should arch posteriorly');
  assert.ok(end('rpa')[0] < end('lpa')[0] - 60, 'right and left pulmonary arteries on the correct sides');
  const lobe = l => M.VESSELS.filter(v => v.patient && v.lobe === l && !v.clot);
  const meanY = vs => { const p = vs.flatMap(v => v.dense); return p.reduce((s, q) => s + q[1], 0) / p.length; };
  const meanZ = vs => { const p = vs.flatMap(v => v.dense); return p.reduce((s, q) => s + q[2], 0) / p.length; };
  assert.ok(meanY(lobe('r_lower')) > meanY(lobe('r_middle')) + 15, 'right lower lobe behind the middle lobe');
  assert.ok(meanZ(lobe('r_upper')) > meanZ(lobe('r_lower')) + 20, 'right upper lobe above the lower lobe');
  assert.ok(meanY(lobe('l_lower')) > meanY(lobe('l_upper')) + 15, 'left lower lobe behind the upper lobe');
  // every patient artery stays on its own side: the right ones right of the
  // bifurcation, the left ones (this heart and mediastinum sit well to the
  // left, and the left lower lobe wraps behind them) left of the right hilum
  const bx = B.pa_main.dense[B.pa_main.dense.length - 1][0], rh = end('rpa')[0];
  for (const v of M.VESSELS.filter(v => v.patient && v.proc === 'pe' && v.lobe))
    assert.ok(v.lobe[0] === 'r' ? v.dense.every(p => p[0] < bx + 5) : v.dense.every(p => p[0] > rh + 15), v.id + ' crosses the midline');
});

/* ---------- the GI case on the patient's anatomy ---------- */

test('the GI case draws the patient and nothing else, and no other case draws the patient', () => {
  const M = load();
  assert.ok(M.PATIENT, 'patient-gi.js did not load');
  M.setProcedure('gi');
  const pv = M.VESSELS.filter(v => v.patient && v.proc === 'gi');
  assert.ok(pv.length > 100);
  assert.ok(pv.every(v => M.drawable(v)));
  assert.equal(M.VESSELS.filter(v => !(v.patient && v.proc === 'gi') && M.drawable(v)).length, 0);
  for (const proc of ['uae', 'pae', 'ivc', 'y90', 'sae', 'pe']) {
    M.setProcedure(proc);
    assert.equal(M.VESSELS.filter(v => v.patient && v.proc === 'gi' && M.drawable(v)).length, 0, proc);
  }
  // the PE case draws only its own patient's pulmonary arteries
  M.setProcedure('pe');
  assert.ok(M.VESSELS.filter(v => v.patient && v.proc === 'pe' && M.drawable(v)).length > 150);
  assert.ok(!M.VESSELS.some(v => v.grp === 'pulmonary' && !v.patient && !v.generated && M.drawable(v)), 'authored pulmonary arteries still drawn');
  M.setProcedure('gi');
  for (const organ of ['liver', 'spleen']) {
    const st = M.STAINS.filter(s => s.organ === organ && s.procs.includes('gi'));
    assert.ok(st.length && st.every(s => s.patient && s.parenchyma && s.mesh && M.stainLive(s)), organ);
  }
  assert.ok(!M.STAINS.filter(s => !s.patient).some(s => M.stainLive(s)), 'an authored organ stain is still live in GI');
});

test('the patient tree is anatomically ordered', () => {
  const M = load();
  const B = M.BY_ID, o = id => B[id].dense[0], e = id => B[id].dense[B[id].dense.length - 1];
  const up = id => { let v = B[id]; while (v.parent && v.parent !== 'p_aorta') v = B[v.parent]; return v.id; };
  // origins top to bottom: celiac, SMA, renals, IMA, then the bifurcation
  assert.ok(o('p_celiac')[2] > o('p_sma')[2], 'celiac above SMA');
  assert.ok(o('p_sma')[2] > o('p_ima')[2], 'SMA above IMA');
  for (const r of ['p_renal_l', 'p_renal_r']) assert.ok(o(r)[2] < o('p_celiac')[2] && o(r)[2] > o('p_ima')[2], r);
  assert.ok(o('p_ima')[2] > e('p_aorta')[2], 'IMA above the bifurcation');
  // celiac and SMA run forward off the aorta; the splenic goes left, the common hepatic right
  assert.ok(e('p_celiac')[1] < o('p_celiac')[1] - 10, 'celiac runs anteriorly');
  assert.ok(B.p_sma.dense[30][1] < o('p_sma')[1], 'SMA runs anteriorly');
  assert.ok(e('p_splenic')[0] > o('p_splenic')[0] + 30, 'splenic to the patient left');
  assert.ok(e('p_cha')[0] < o('p_cha')[0] - 15, 'common hepatic to the patient right');
  assert.ok(e('p_gda')[2] < o('p_gda')[2] - 20, 'gastroduodenal descends');
  // territories hang off the right trunks
  for (const id of ['p_lgastric', 'p_cha', 'p_gda', 'p_pha', 'p_rha', 'p_lha', 'p_splenic', 'p_rgea', 'p_lgea'])
    assert.equal(up(id), 'p_celiac', id);
  for (const id of ['p_ipda', 'p_mid_colic', 'p_right_colic', 'p_ileocolic', 'p_mca_l'])
    assert.equal(up(id), 'p_sma', id);
  for (const id of ['p_left_colic', 'p_marginal', 'p_sigmoid', 'p_sup_rectal'])
    assert.equal(up(id), 'p_ima', id);
});

test('the patient arcades join the territories they bridge', () => {
  const M = load();
  const e = id => M.BY_ID[id].dense[M.BY_ID[id].dense.length - 1];
  const joins = [['p_spda', 'p_ipda'], ['p_rgea', 'p_lgea'], ['p_marginal', 'p_mca_l'],
                 ['p_rc_asc', 'p_mca_r'], ['p_rc_desc', 'p_ic_colic'], ['p_ic_ileal', 'p_sma']];
  for (const [a, b] of joins) {
    const d = Math.min(distance(e(a), e(b)), pathDistance(e(a), M.BY_ID[b].dense));
    assert.ok(d < 5, a + ' does not reach ' + b + ' (' + d.toFixed(1) + ' mm)');
  }
});

test('every patient bleeding point sits on the territory that feeds it', () => {
  const M = load();
  M.setProcedure('gi');
  for (const src of M.BLEED_SOURCES) {
    M.setVariant(src.n);
    const node = M.nodules()[0];
    assert.ok(node.feeder.startsWith('p_'), src.name);
    /* on the feeder or one of its own branches, which a superselective
       injection of the feeder fills */
    const fed = Object.keys(M.opacified([node.feeder])).filter(id => !M.BY_ID[id].generated);
    const d = Math.min(...fed.map(id => pathDistance(node.c, M.BY_ID[id].dense)));
    assert.ok(d < 15, src.name + ': ' + d.toFixed(1) + ' mm from its territory');
    assert.equal(M.RUNS.gi_super.roots.length, 1);
    assert.equal(M.RUNS.gi_super.roots[0], node.feeder);
  }
});

/* ---------- patient organs, bones and portal return (patient-gi-organs.js) ---------- */

/* the same decoding gl.js does */
function decodeMesh(m) {
  const pos = [];
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < m.nv; i++) {
    x += m.v[i * 3]; y += m.v[i * 3 + 1]; z += m.v[i * 3 + 2];
    pos.push([x / 2, y / 2, z / 2]);
  }
  const idx = [];
  let hwm = 0;
  for (const c of m.f) idx.push(c === 0 ? hwm++ : hwm - c);
  return { pos, idx };
}

test('every organ and bone mesh is closed and wound outward', () => {
  const M = load();
  const meshes = M.STAINS.filter(s => s.mesh).map(s => [s.id, s.mesh])
    .concat(M.PATIENT_BONES.map(b => [b.id, b.mesh]));
  assert.ok(meshes.length >= 2);
  for (const [id, m] of meshes) {
    const { pos, idx } = decodeMesh(m);
    assert.equal(idx.length, m.nf * 3, id);
    assert.ok(idx.every(i => i >= 0 && i < pos.length), id + ': index out of range');
    /* closed: every edge is used once in each direction */
    const edges = new Map();
    let vol = 0;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        const k = p + ',' + q;
        edges.set(k, (edges.get(k) || 0) + 1);
      }
      const A = pos[a], B = pos[b], C = pos[c];
      vol += (A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) +
              A[2] * (B[0] * C[1] - B[1] * C[0])) / 6;
    }
    let open = 0;
    for (const [k, n] of edges) {
      const [p, q] = k.split(',');
      if (n !== 1 || edges.get(q + ',' + p) !== 1) open++;
    }
    assert.equal(open, 0, id + ': ' + open + ' unmatched edges');
    assert.ok(vol > 0, id + ': inside out');
  }
});

test('the patient organs sit where the patient arteries feed them', () => {
  const M = load();
  M.setProcedure('gi');
  for (const st of M.STAINS.filter(s => s.parenchyma)) {
    const { pos } = decodeMesh(st.mesh);
    const c = [0, 1, 2].map(k => pos.reduce((s, p) => s + p[k], 0) / pos.length);
    const r = Math.max(...pos.map(p => distance(p, c)));
    /* each territory has at least one feeding artery, or that artery's own
       branches, reaching into it */
    const tree = id => [id].concat(...M.VESSELS.filter(v => v.parent === id).map(v => tree(v.id)));
    const d = Math.min(...st.feeders.flatMap(tree).map(id => pathDistance(c, M.BY_ID[id].dense)));
    /* a territory can be in more than one piece (a stretch of stomach wall
       either side of a fold), so its centroid can sit off the organ */
    assert.ok(d < r + 25, st.id + ': feeders ' + d.toFixed(0) + ' mm from an organ of radius ' + r.toFixed(0));
  }
});

test('a run goes arterial, then parenchymal, then venous', () => {
  const M = load();
  M.setProcedure('gi');
  const ph = M.phases(M.RUNS.gi_celiac.roots);
  assert.ok(ph.parenchymal > 1.5, 'parenchymal phase starts before the arteries have filled');
  assert.ok(ph.venous > ph.parenchymal, 'veins before the parenchyma');
  assert.ok(ph.end > ph.venous + 4);
  /* contrast reaches the porta after it enters the splenic vein */
  const ent = M.veinEntries(M.RUNS.gi_celiac.roots);
  const spl = Math.min(...ent.v_splenic.map(e => e.t));
  assert.ok(M.portalArrival(ent) > spl);
  /* the SMA returns through the SMV; the IMA through the IMV, not the SMV */
  const sma = M.veinEntries(M.RUNS.gi_sma.roots), ima = M.veinEntries(M.RUNS.gi_ima.roots);
  assert.ok(sma.v_smv.length && sma.v_portal.length);
  assert.ok(ima.v_imv.length && !ima.v_smv.length);
  /* no veins outside the patient GI case */
  M.setProcedure('uae');
  assert.equal(Object.keys(M.veinEntries(['l_iia'])).length, 0);
});

test('veins are listed upstream first and carry what drains into them', () => {
  const M = load();
  M.setProcedure('gi');
  const seen = new Set();
  for (const v of M.VEINS) {
    for (const l of v.links) assert.ok(seen.has(l.src), v.id + ' is listed before ' + l.src);
    assert.ok(v.pts.length === v.dw.length && v.len > 5, v.id);
    seen.add(v.id);
  }
  /* a hepatic injection returns only the gastroduodenal territory: a faint portal vein */
  const cel = M.veinFlow(M.RUNS.gi_celiac.roots).load.v_portal;
  const cha = M.veinFlow(M.RUNS.gi_cha.roots).load.v_portal || 0;
  assert.ok(cel > 2 * cha, 'celiac ' + cel + ' vs CHA ' + cha);
});

/* ---------- the Y90 case on the patient's anatomy ---------- */

test('Y90: the case draws its patient and nothing else, and no other case draws it', () => {
  const M = load();
  assert.ok(M.PATIENT_Y90, 'patient-y90.js did not load');
  M.setProcedure('y90'); M.setVariant(1);
  const yv = M.VESSELS.filter(v => v.patient && v.proc === 'y90');
  assert.ok(yv.length > 200);
  assert.equal(M.VESSELS.filter(v => !(v.patient && v.proc === 'y90') && M.drawable(v)).length, 0, 'authored or other-patient vessels drawn in Y90');
  for (const proc of ['uae', 'pae', 'ivc', 'gi', 'sae', 'pe']) {
    M.setProcedure(proc);
    assert.equal(yv.filter(v => M.drawable(v)).length, 0, proc);
    assert.ok(!M.STAINS.some(s => s.procs.includes('y90') && s.patient && M.stainLive(s)), proc + ' shows the Y90 liver');
  }
  M.setProcedure('y90');
  assert.ok(!M.STAINS.filter(s => !s.patient).some(s => M.stainLive(s)), 'an authored stain is still live in Y90');
  assert.ok(M.PATIENT_SKELETON.y90.length > 5, 'the Y90 patient brings its own bones');
});

test('Y90: every run lights only Y90 vessels, and the lobar runs stay in their lobe', () => {
  const M = load();
  M.setProcedure('y90'); M.setVariant(1);
  const fed = run => M.STAINS.filter(s => M.stainLive(s) && M.stainFed(s, M.opacified(M.RUNS[run].roots))).map(s => s.id);
  for (const key of Object.keys(M.RUNS).filter(k => M.RUNS[k].proc === 'y90')) {
    const open = Object.keys(M.opacified(M.RUNS[key].roots));
    assert.ok(open.length > 10, key + ' lit almost nothing');
    for (const id of open) assert.ok(M.drawable(M.BY_ID[id]), key + ' lit a vessel Y90 does not draw: ' + id);
  }
  const liver = M.STAINS.filter(s => s.organ === 'liver' && s.procs.includes('y90')).map(s => s.id);
  assert.ok(liver.length >= 4);
  const cel = fed('y90_celiac'), right = fed('y90_right'), left = fed('y90_left');
  assert.ok(liver.every(id => cel.includes(id)) && cel.includes('o_spleen'), 'the celiac run stains the whole liver and the spleen');
  assert.ok(right.length && left.length && !right.some(id => left.includes(id)), 'the right and left runs overlap');
  assert.ok(right.every(id => /rha/.test(id)) && left.every(id => /lha|mha/.test(id)));
  assert.ok(!fed('y90_sma').some(id => liver.includes(id)), 'conventional anatomy: no liver on the SMA run');
  assert.ok(fed('y90_aorto').includes('o_kidney_l') && fed('y90_aorto').includes('o_kidney_r'));
  // beyond the cystic origin the gallbladder artery is no longer filled
  assert.ok(M.opacified(M.RUNS.y90_pha.roots).y_cystic && !M.opacified(M.RUNS.y90_right.roots).y_cystic);
});

test('Y90: the variants re-root the lobes onto this patient’s SMA and left gastric', () => {
  const M = load();
  M.setProcedure('y90');
  const lit = (roots, id) => !!M.opacified(roots)[id];
  M.setVariant(2);
  assert.ok(lit(['y_sma'], 'y_rha_d') && !lit(['y_celiac'], 'y_rha_d'), 'replaced RHA: right lobe on the SMA only');
  assert.equal(M.BY_ID.y_cystic.parent, 'y_rha_repl', 'the cystic follows the replaced trunk');
  assert.ok(lit(['y_chepatic'], 'y_lha_lat'), 'the left lobe stays on the common hepatic');
  M.setVariant(3);
  assert.ok(lit(['y_lgastric'], 'y_lha_lat') && !lit(['y_chepatic'], 'y_lha_lat'), 'replaced LHA: left lobe through the left gastric');
  assert.ok(lit(['y_chepatic'], 'y_rha_d'));
  M.setVariant(1);
  assert.ok(lit(['y_chepatic'], 'y_lha_lat') && lit(['y_chepatic'], 'y_rha_d') && !lit(['y_lgastric'], 'y_lha_lat'));
  const end = id => { const d = M.BY_ID[id].dense; return d[d.length - 1]; };
  assert.ok(distance(end('y_rha'), end('y_rha_repl')) < 3, 'replaced and native right hepatic end apart');
  assert.ok(distance(end('y_lha'), end('y_lha_repl')) < 3, 'replaced and native left hepatic end apart');
});

test('Y90: this patient’s hepatic anatomy is where it should be', () => {
  const M = load();
  const B = M.BY_ID, o = id => B[id].dense[0], e = id => B[id].dense[B[id].dense.length - 1];
  const mid = id => B[id].dense[Math.floor(B[id].dense.length / 2)];
  assert.ok(o('y_celiac')[2] > o('y_sma')[2], 'celiac above the SMA');
  assert.ok(o('y_sma')[2] > o('y_renal_l')[2] && o('y_sma')[2] > o('y_renal_r')[2], 'SMA above the renals');
  assert.ok(e('y_celiac')[1] < o('y_celiac')[1] - 8, 'the celiac runs forward');
  assert.ok(e('y_splenic')[0] > o('y_splenic')[0] + 40, 'splenic to the patient left');
  assert.ok(e('y_chepatic')[0] < o('y_chepatic')[0] - 15, 'common hepatic to the patient right');
  // the trifurcation: the left hepatic leaves the common hepatic before the gastroduodenal
  assert.ok(B.y_lha.parentDistance < B.y_gda.parentDistance, 'left hepatic should leave before the GDA');
  assert.equal(B.y_rha.parent, 'y_chepatic');
  assert.ok(e('y_gda')[2] < o('y_gda')[2] - 15, 'the GDA descends');
  assert.ok(distance(e('y_rgastric'), e('y_lgastric_lc')) < 8, 'right and left gastric do not meet on the lesser curve');
  assert.ok(mid('y_falciform')[1] < mid('y_mha')[1] - 10, 'the falciform runs forward to the abdominal wall');
  assert.ok(mid('y_rha_repl')[1] > o('y_chepatic')[1] - 5, 'the replaced RHA runs behind the hepatic artery');
  // the cystic ends on the gallbladder, the renals in their kidneys
  const soft = M.PATIENT_SOFT_BY.y90.find(s => s.id === 'gallbladder');
  const gb = decodeMesh(soft.mesh).pos, gc = [0, 1, 2].map(k => gb.reduce((s, p) => s + p[k], 0) / gb.length);
  assert.ok(distance(e('y_cystic'), gc) < 40, 'cystic does not reach the gallbladder');
  for (const side of ['l', 'r']) {
    const k = M.STAINS.find(s => s.id === 'o_kidney_' + side), P = decodeMesh(k.mesh).pos;
    const kc = [0, 1, 2].map(j => P.reduce((s, p) => s + p[j], 0) / P.length);
    assert.ok(distance(e('y_renal_' + side), kc) < 60, side + ' renal artery does not reach its kidney');
  }
});

test('Y90: the tumours are random per seed, inside the liver and fed by a hepatic artery', () => {
  const a = load('?hcc=42'), b = load('?hcc=42'), c = load('?hcc=4242');
  const sig = M_ => JSON.stringify(M_.TUMOURS.map(t => [t.c, t.r.toFixed(2)]));
  assert.equal(sig(a), sig(b), 'the same seed should give the same case');
  const seen = new Set([sig(a), sig(c)]);
  for (let k = 1; k <= 12; k++) seen.add(sig(load('?hcc=' + (k * 7919))));
  assert.ok(seen.size >= 10, 'tumours hardly change between seeds');
  for (let k = 1; k <= 25; k++) {
    const M = load('?hcc=' + (k * 104729));
    M.setProcedure('y90'); M.setVariant(1);
    const T = M.nodules();
    assert.ok(T.length >= 1 && T.length <= 3, 'tumour count ' + T.length);
    assert.equal(T[0].lobe, 'right', 'the first tumour is in the right lobe');
    for (let i = 0; i < T.length; i++) {
      const t = T[i];
      assert.ok(t.r >= 7 && t.r <= 22, 'radius ' + t.r);
      for (let j = 0; j < i; j++) assert.ok(distance(t.c, T[j].c) > t.r + T[j].r, 'tumours overlap');
      // inside its lobe's liver: the territory mesh that holds it
      const terr = M.STAINS.filter(s => s.organ === 'liver' && s.procs.includes('y90'));
      const inside = terr.some(s => { const P = decodeMesh(s.mesh).pos; const lo = [0, 1, 2].map(q => Math.min(...P.map(p => p[q]))), hi = [0, 1, 2].map(q => Math.max(...P.map(p => p[q]))); return t.c.every((x, q) => x > lo[q] && x < hi[q]); });
      assert.ok(inside, t.id + ' outside the liver');
      const open = run => M.opacified(M.RUNS[run].roots);
      assert.ok(M.nodeFed(t, open('y90_celiac')) && M.nodeFed(t, open('y90_cha')), t.id + ' not on the celiac or common hepatic run');
      assert.ok(M.nodeFed(t, open(t.lobe === 'right' ? 'y90_right' : 'y90_left')), t.id + ' not on its lobar run');
      assert.ok(!M.nodeFed(t, open(t.lobe === 'right' ? 'y90_left' : 'y90_right')), t.id + ' on the other lobe’s run');
      assert.ok(!M.nodeFed(t, open('y90_sma')));
      assert.ok(M.VESSELS.some(v => v.fibroid === t.id), t.id + ' has no tumour vessels');
    }
    M.setVariant(2);
    assert.ok(M.nodeFed(T[0], M.opacified(M.RUNS.y90_sma.roots)), 'replaced RHA: the right-lobe tumour moves to the SMA run');
    M.setVariant(1);
  }
});
