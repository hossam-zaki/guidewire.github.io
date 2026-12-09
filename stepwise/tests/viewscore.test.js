'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function load() {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  for (const f of ['patient-gi.js', 'patient-gi-organs.js', 'patient-pe.js', 'patient-y90.js', 'model.js', 'viewscore.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f), 'utf8'), sandbox);
  }
  return { M: sandbox.window.UAEModel, V: sandbox.window.UAEView };
}
const { M, V } = load();

test('scores stay in range and are deterministic', () => {
  M.setProcedure('uae');
  const v = M.BY_ID.l_ua_desc;
  for (const [l, c] of [[0, 0], [-30, -10], [45, 20], [-60, 35]]) {
    const a = V.score(v, 'l_iia', l, c), b = V.score(v, 'l_iia', l, c);
    assert.ok(a.score >= 0 && a.score <= 100, `${l},${c}`);
    assert.deepEqual(a, b);
  }
});

test('the best view beats AP and is inside the reachable range', () => {
  for (const [proc, id] of [['uae', 'l_ua_desc'], ['uae', 'r_ua_desc'], ['pae', 'l_pa_trunk']]) {
    M.setProcedure(proc);
    const v = M.BY_ID[id], run = V.runFor(v, proc);
    const best = V.best(v, run), ap = V.score(v, run, 0, 0);
    assert.ok(best.result.score >= ap.score, id);
    assert.ok(Math.abs(best.lao) <= V.REACH.lao && Math.abs(best.cra) <= V.REACH.cra, id);
  }
});

test('overlap names real opacified vessels, never the target or its own origin', () => {
  M.setProcedure('uae');
  const v = M.BY_ID.l_ua_desc, open = M.opacified(M.RUNS.l_iia.roots);
  const e = V.score(v, 'l_iia', 0, 0);
  assert.ok(e.overlaps.length > 0, 'AP should stack something on the uterine origin');
  for (const o of e.overlaps) {
    assert.ok(open[o.id], o.id + ' is not on this run');
    assert.notEqual(o.id, v.id);
    assert.notEqual(o.id, v.parent);
  }
});

test('a target the run does not fill is reported as unfilled', () => {
  M.setProcedure('uae');
  assert.equal(V.score(M.BY_ID.l_ua_desc, 'r_iia', 0, 0).filled, false);
  assert.equal(V.score(M.BY_ID.l_ua_desc, 'l_iia', 0, 0).filled, true);
});

test('runFor picks the narrowest run that shows the origin', () => {
  M.setProcedure('uae');
  assert.equal(V.runFor(M.BY_ID.l_ua_desc, 'uae'), 'l_iia');
  M.setProcedure('gi');
  const run = V.runFor(M.BY_ID.p_gda, 'gi');
  const open = M.opacified(M.RUNS[run].roots);
  assert.ok(open.p_gda && open[M.BY_ID.p_gda.parent]);
});
