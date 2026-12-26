/* ------------------------------------------------------------------
   app.js — UI wiring for both modes
   ------------------------------------------------------------------ */

(function () {
  'use strict';

  var M = window.UAEModel;
  var R = window.UAERender;
  var STEPSETS = { uae: window.UAESteps, pae: window.PAESteps,
                   ivc: window.IVCSteps, gi: window.GISteps,
                   y90: window.Y90Steps, sae: window.SAESteps,
                   pe: window.PESteps };
  var S = STEPSETS.uae;

  var $ = function (id) { return document.getElementById(id); };

  var state = {
    mode: 'procedure',
    proc: 'uae',
    origin: 4,
    variant: 1,
    filterZ: 90,
    deployed: false,
    time: -1,          /* seconds into the run; -1 is the filled still */
    imaging: 'dsa',    /* dsa | unsub | roadmap */
    step: 0,
    /* viewer */
    run: 'pelvic',
    lao: -20,
    cra: -10,
    selected: null,
    hover: null,
    depth: false,
    labels: false,
    allLabels: false,
    bone: true,
    uterus: true,
    blush: true,
    danger: false,
    collaterals: true,
    color: false,
    foreshorten: false
  };

  var hits = [];

  /* +1: dragging an angiogram moves its anterior surface with the cursor */
  var DRAG_SENSE = 1;

  /* ================= PROCEDURE ================= */

  function buildRail() {
    var rail = $('rail');
    rail.innerHTML = '';
    S.PHASES.forEach(function (ph) {
      var steps = S.STEPS.filter(function (s) { return s.phase === ph.id; });
      if (!steps.length) return;
      var wrap = document.createElement('div');
      wrap.className = 'rail-phase';
      var h = document.createElement('span');
      h.className = 'eyebrow';
      h.textContent = ph.name;
      wrap.appendChild(h);
      steps.forEach(function (s) {
        var b = document.createElement('button');
        b.className = 'rail-item';
        b.dataset.step = s.n - 1;
        b.innerHTML = '<span class="num">' + String(s.n).padStart(2, '0') + '</span>' +
                      '<span class="t"></span>';
        b.querySelector('.t').textContent = s.title;
        b.addEventListener('click', function () { goStep(s.n - 1); });
        wrap.appendChild(b);
      });
      rail.appendChild(wrap);
    });
  }

  function renderStep() {
    var s = S.STEPS[state.step];
    var el = $('step');
    var phase = S.PHASES.find(function (p) { return p.id === s.phase; });

    var html = '';

    html += '<div class="progress">';
    S.STEPS.forEach(function (_, i) {
      html += '<i class="' + (i <= state.step ? 'on' : '') + '"></i>';
    });
    html += '</div>';

    html += '<div class="step-head">';
    html += '<div class="step-meta"><span class="n">' + String(s.n).padStart(2, '0') + '</span>' +
            '<span class="eyebrow">' + esc(phase.name) + '</span></div>';
    html += '<h2>' + esc(s.title) + '</h2>';
    html += '<p class="lede">' + esc(s.lede) + '</p>';
    html += '</div>';

    html += '<div class="step-body">';
    s.body.forEach(function (p) { html += '<p>' + esc(p) + '</p>'; });
    html += '</div>';

    if (s.specs && s.specs.length) {
      html += '<div class="specs"><dl>';
      s.specs.forEach(function (row) {
        html += '<div class="row"><dt>' + esc(row[0]) + '</dt><dd>' + esc(row[1]) + '</dd></div>';
      });
      html += '</dl></div>';
    }

    if (s.pearl) {
      html += '<div class="note pearl"><span class="tag">Pearl</span><p>' + esc(s.pearl) + '</p></div>';
    }
    if (s.pitfall) {
      html += '<div class="note pitfall"><span class="tag">Pitfall</span><p>' + esc(s.pitfall) + '</p></div>';
    }

    if (s.view) {
      var run = M.RUNS[s.view.run];
      html += '<button class="viewlink" id="viewlink">' +
              '<span class="arrow">&rarr;</span> See it: ' +
              esc(run.label) + ', ' + esc(R.angleText(s.view.lao, s.view.cra)) +
              '</button>';
    }

    html += '<nav class="stepnav">';
    html += '<button id="prevStep"' + (state.step === 0 ? ' disabled' : '') + '>&larr; Previous</button>';
    html += '<button id="nextStep"' + (state.step === S.STEPS.length - 1 ? ' disabled' : '') + '>Next &rarr;</button>';
    html += '</nav>';

    el.innerHTML = html;

    var prev = $('prevStep'), next = $('nextStep'), vl = $('viewlink');
    if (prev) prev.addEventListener('click', function () { goStep(state.step - 1); });
    if (next) next.addEventListener('click', function () { goStep(state.step + 1); });
    if (vl) vl.addEventListener('click', function () { openView(s.view); });

    document.querySelectorAll('.rail-item').forEach(function (b) {
      var on = +b.dataset.step === state.step;
      b.setAttribute('aria-current', on ? 'true' : 'false');
    });
  }

  var scopeState = null;

  function reduced() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    catch (e) { return false; }
  }

  function buildScopeState() {
    var st = S.STEPS[state.step];
    var v = st.view || { run: M.PROCEDURES[state.proc].defaultRun, lao: 0, cra: 0 };
    /* a step that teaches one de Assis origin re-roots the artery onto it */
    if (st.origin) state.origin = M.setOrigin(st.origin);
    if (st.variant) state.variant = M.setVariant(st.variant);
    scopeState = {
      run: v.run, lao: v.lao, cra: v.cra,
      selected: null,
    hover: null,
    depth: false, labels: false, allLabels: false,
      bone: true, uterus: true, blush: true,
      danger: !!v.danger, collaterals: v.collaterals != null ? v.collaterals : true,
      color: false, foreshorten: false, depth: false
    };
    var run = M.RUNS[v.run];
    $('scopeCap').textContent = R.angleText(v.lao, v.cra) + '  \u00b7  ' + run.label;
  }

  function paintScope() {
    if (state.mode !== 'procedure' || !scopeState) return;
    if (!scopeGL && !scopeGLFailed && window.UAEGL && window.THREE) {
      scopeGL = window.UAEGL.create($('scopeGL'));
      scopeGLFailed = !scopeGL;
    }
    if (scopeGL) {
      try {
        scopeGL.draw(scopeState);
        R.drawOverlay($('scopeCanvas'), scopeState, scopeGL);
      } catch (e) {
        console.warn('Procedure angiogram: falling back to Canvas:', e.message);
        scopeGL = null;
        scopeGLFailed = true;
      }
    }
    $('scopeGL').hidden = !scopeGL;
    if (!scopeGL) R.draw($('scopeCanvas'), scopeState);
    paintRoom($('scopeRoom'), scopeRoom3d, scopeState);
  }

  function goStep(i) {
    state.step = Math.max(0, Math.min(S.STEPS.length - 1, i));
    renderStep();
    buildScopeState();
    requestAnimationFrame(paintScope);
    var top = document.querySelector('.proc');
    if (top && window.scrollY > top.offsetTop) window.scrollTo({ top: top.offsetTop - 8, behavior: 'smooth' });
  }

  function openView(v) {
    state.run = v.run;
    state.lao = v.lao;
    state.cra = v.cra;
    if (v.danger != null) state.danger = v.danger;
    if (v.collaterals != null) state.collaterals = v.collaterals;
    state.selected = null;
    setMode('anatomy');
    syncControls();
    paint();
  }

  /* ================= ANATOMY ================= */

  var TOGGLES = [
    { key: 'labels',      name: 'Labels' },
    { key: 'allLabels',   name: 'All labels' },
    { key: 'danger',      name: 'Danger', danger: true },
    { key: 'collaterals', name: 'Collaterals' },
    { key: 'blush',       name: 'Fibroids' },
    { key: 'bone',        name: 'Bone' },
    { key: 'uterus',      name: 'Uterus' },
    { key: 'color',       name: 'Colour' },
    { key: 'depth',       name: 'Depth to II' },
    { key: 'foreshorten', name: 'Foreshortening' }
  ];

  function buildRunbar() {
    var bar = $('runbar');
    bar.querySelectorAll('[data-run]').forEach(function (b) { b.remove(); });
    Object.keys(M.RUNS).filter(function (k) {
      return M.RUNS[k].proc === state.proc;
    }).forEach(function (k) {
      var b = document.createElement('button');
      b.className = 'chip';
      b.dataset.run = k;
      b.textContent = M.RUNS[k].label;
      b.addEventListener('click', function () {
        state.run = k;
        state.selected = null;
        syncControls();
        inject();
      });
      bar.appendChild(b);
    });
  }

  function buildPresets() {
    var box = $('presets');
    box.innerHTML = '';
    M.PRESETS.filter(function (p) {
      return p.proc === state.proc;
    }).forEach(function (p) {
      var b = document.createElement('button');
      b.className = 'chip preset';
      b.dataset.preset = p.id;
      b.title = p.note;
      b.innerHTML = '<span class="pname"></span><span class="pang">' +
                    esc(R.angleText(p.lao, p.cra)) + '</span>';
      b.querySelector('.pname').textContent = p.name;
      b.addEventListener('click', function () {
        state.lao = p.lao; state.cra = p.cra;
        syncControls(); paint();
      });
      box.appendChild(b);
    });
  }

  function buildToggles() {
    var box = $('toggles');
    TOGGLES.forEach(function (t) {
      var b = document.createElement('button');
      b.className = 'chip' + (t.danger ? ' danger' : '');
      b.dataset.toggle = t.key;
      b.textContent = t.name;
      b.addEventListener('click', function () {
        state[t.key] = !state[t.key];
        if (t.key === 'danger' && state.danger) state.collaterals = true;
        syncControls(); paint();
      });
      box.appendChild(b);
    });
  }

  /* the overlay pushes each territory away from grey, so the legend has to
     show the same pushed colour or the swatches will not match the image */
  function overlayColour(hex) {
    var t = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16) / 255; });
    var m = (t[0] + t[1] + t[2]) / 3 || 1;
    return 'rgb(' + t.map(function (x) {
      return Math.round(Math.max(0, Math.min(1, 0.55 + (x / m - 1) * 1.4)) * 255);
    }).join(',') + ')';
  }

  /* Both PAE and IVC have an anatomical variant that changes the case;
     one picker serves whichever procedure is live. */
  function variantList() {
    if (state.proc === 'pae') return M.ORIGINS;
    return M.variantsFor(state.proc);
  }

  /* The Y90 patient's tumours are drawn at random on each load. Say where
     they are, and offer a fresh case: a new seed in the address, so a case
     can also be shared. */
  function tumourNote() {
    var t = M.TUMOURS.map(function (f) {
      return '<li>' + esc(f.where.charAt(0).toUpperCase() + f.where.slice(1)) + ', ' + Math.round(f.r * 2) + ' mm</li>';
    }).join('');
    return '<span class="hcclist"><b>Tumours in this case</b><ul>' + t + '</ul>' +
      '<button class="chip" id="hccNew" type="button">New tumours</button></span>';
  }
  function newTumours() {
    try {
      var url = new URL(location.href);
      url.searchParams.set('proc', 'y90');
      url.searchParams.set('hcc', String(1 + Math.floor(Math.random() * 999999)));
      location.href = url.toString();
    } catch (err) { location.reload(); }
  }

  function buildVariants() {
    var box = $('origins'), list = variantList();
    box.innerHTML = '';
    box.className = 'grid5' + (state.proc === 'pae' ? '' : ' wide');
    if (!list) return;
    list.forEach(function (o) {
      var b = document.createElement('button');
      b.className = 'chip';
      b.dataset.origin = o.n;
      b.textContent = o.roman || o.name;
      b.title = (o.name || '') + ' \u00b7 ' + o.freq;
      b.addEventListener('click', function () {
        if (state.proc === 'pae') state.origin = M.setOrigin(o.n);
        else state.variant = M.setVariant(o.n);
        state.selected = null;
        syncControls();
        paint();
        paintScope();
      });
      box.appendChild(b);
    });
  }

  function trackProc() {
    // Google Analytics, when build.py added it: which walkthrough is open.
    if (typeof window.gtag === 'function') window.gtag('event', 'stepwise_open', { procedure: state.proc });
  }

  /* Swapping procedure swaps the model's filter, the step set and
     everything built from either. The renderers are left alone: they ask
     the model what is drawable on each pass. */
  function setProc(p) {
    if (!M.PROCEDURES[p] || p === state.proc) return;
    state.proc = M.setProcedure(p);
    S = STEPSETS[p] || STEPSETS.uae;
    state.step = 0;
    state.run = M.PROCEDURES[p].defaultRun;
    state.selected = null;
    state.hover = null;
    state.lao = 0;
    state.cra = 0;

    document.querySelectorAll('[data-proc]').forEach(function (b) {
      var on = b.dataset.proc === p;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $('procTitle').textContent = M.PROCEDURES[p].name;
    document.title = M.PROCEDURES[p].name + ' \u00b7 IR Stepwise \u00b7 guidewIRe';
    // Keep the address shareable: ?proc=<id> opens this procedure directly.
    try {
      var url = new URL(location.href);
      url.searchParams.set('proc', p);
      history.replaceState(null, '', url);
    } catch (err) { /* ignore */ }
    $('footLine').textContent = 'IR Stepwise \u2014 ' +
      M.PROCEDURES[p].name.toLowerCase() + '. Educational model only.';
    var fn = $('footNote');
    if (fn) {
      if (!fn.dataset.base) fn.dataset.base = fn.textContent;
      fn.textContent = (p === 'gi' && M.PATIENT) ?
        'The GI arteries are segmented from one patient\u2019s CT angiogram, with branches finer than the scan resolved extrapolated from them. ' +
        'Bleeding sites, contrast timing and collaterals are simulated for teaching and must not be used for clinical decisions.' :
        (p === 'y90' && M.PATIENT_Y90) ?
        'The aorta, celiac, hepatic, superior mesenteric and renal arteries, the liver, spleen, kidneys and bones are segmented from one patient\u2019s CT angiogram. ' +
        'The intrahepatic branches, the cystic, right gastric and falciform arteries, and the liver above the top of the scan are extrapolated; ' +
        'the replaced hepatic variants and the tumours (placed at random on each load) are teaching additions. Not for clinical decisions.' :
        (p === 'pe' && M.PATIENT_PE) ?
        'The right pulmonary arteries, the clot, bones and lungs are segmented from one patient\u2019s CT pulmonary angiogram; the left arteries, ' +
        'not opacified on that scan, are mirrored from the right, and branches finer than the scan resolved are extrapolated. ' +
        'Clot patterns other than this patient\u2019s, contrast timing and perfusion are simulated for teaching and must not be used for clinical decisions.' :
        fn.dataset.base;
    }

    state.deployed = false;
    state.filterZ = 90;
    if (drill) drillEnd(false);
    stopPlay();
    state.time = -1;
    buildRail();
    buildRunbar();
    buildPresets();
    buildVariants();
    renderStep();
    buildScopeState();
    syncControls();
    paint();
    paintScope();
  }

  function buildLegend() {
    var box = $('legend');
    Object.keys(M.GROUPS).forEach(function (k) {
      var g = M.GROUPS[k];
      var s = document.createElement('span');
      s.innerHTML = '<i style="background:' + overlayColour(g.tint) + '"></i>';
      s.appendChild(document.createTextNode(g.name));
      box.appendChild(s);
    });
  }

  function syncControls() {
    document.querySelectorAll('[data-run]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.run === state.run);
    });
    document.querySelectorAll('[data-toggle]').forEach(function (b) {
      b.setAttribute('aria-pressed', state[b.dataset.toggle] ? 'true' : 'false');
    });
    /* the organ and blush toggles name what they show in this procedure */
    var ORGAN = { uae: 'Uterus', pae: 'Prostate', ivc: 'Organs', gi: 'Spleen', y90: 'Liver', sae: 'Spleen', pe: 'Lungs' };
    var BLUSH = { uae: 'Fibroids', pae: 'Adenomas', ivc: 'Blush', gi: 'Bleed', y90: 'Tumour', sae: 'Injury', pe: 'Blush' };
    var ot = document.querySelector('[data-toggle="uterus"]'), bt = document.querySelector('[data-toggle="blush"]');
    if (M.STAINS.some(function (st) { return st.parenchyma; })) ORGAN.gi = 'Organs';
    if (ot) ot.textContent = ORGAN[state.proc] || 'Organ';
    if (bt) bt.textContent = BLUSH[state.proc] || 'Blush';
    document.querySelectorAll('[data-preset]').forEach(function (b) {
      var p = M.PRESETS.find(function (x) { return x.id === b.dataset.preset; });
      b.classList.toggle('on', !!p && Math.abs(p.lao - state.lao) < 1 &&
        Math.abs(p.cra - state.cra) < 1);
    });

    $('laoRange').value = Math.round(state.lao);
    $('craRange').value = Math.round(state.cra);
    $('laoOut').textContent = state.lao === 0 ? 'AP' :
      (state.lao > 0 ? 'LAO ' + Math.round(state.lao) : 'RAO ' + Math.round(-state.lao));
    $('craOut').textContent = state.cra === 0 ? '0' :
      (state.cra > 0 ? 'CRA ' + Math.round(state.cra) : 'CAU ' + Math.round(-state.cra));
    $('readout').textContent = R.angleText(state.lao, state.cra);

    $('puck').style.left = ((state.lao + 90) / 180 * 100) + '%';
    $('puck').style.top = ((1 - (state.cra + 40) / 80) * 100) + '%';

    var list = variantList();
    $('originBlock').hidden = !list;
    if (list) {
      var cur = state.proc === 'pae' ? state.origin : state.variant;
      var o = list.find(function (x) { return x.n === cur; }) || list[0];
      $('originTitle').textContent = state.proc === 'pae' ? 'Prostatic origin'
        : state.proc === 'gi' ? 'Bleeding source'
        : state.proc === 'y90' ? 'Hepatic anatomy'
        : state.proc === 'sae' ? 'Splenic injury'
        : state.proc === 'pe' ? 'Clot pattern' : 'Caval variant';
      $('originOut').textContent = o.roman || o.name;
      document.querySelectorAll('[data-origin]').forEach(function (b) {
        b.classList.toggle('on', +b.dataset.origin === cur);
      });
      $('originNote').innerHTML = '<b>' +
        (state.proc === 'pae' ? 'de Assis ' + o.roman : esc(o.name)) +
        ' \u00b7 ' + o.freq + '</b>' + esc(o.detail || o.name) + (/[.!?]$/.test(o.detail || o.name) ? '' : '.') +
        (state.proc === 'y90' && M.PATIENT_Y90 && M.TUMOURS ? tumourNote() : '');
      var nb = $('hccNew');
      if (nb) nb.onclick = newTumours;
    }

    var isIvc = state.proc === 'ivc';
    $('filterBlock').hidden = !isIvc;
    if (isIvc) {
      var renal = M.lowestRenalZ();
      var apex = state.filterZ + 22;
      var clear = Math.round(renal - apex);
      $('filterRange').value = Math.round(state.filterZ);
      $('filterLevel').textContent = state.deployed ? (clear >= 0 ? clear + ' mm below' : 'too high') : '\u2014';
      $('deployBtn').setAttribute('aria-pressed', state.deployed ? 'true' : 'false');
      $('deployBtn').classList.toggle('on', state.deployed);
      $('deployBtn').textContent = state.deployed ? 'Retrieve' : 'Deploy filter';
      $('filterOut').textContent = !state.deployed ? 'Not deployed'
        : (clear >= 0 ? 'Infrarenal' : 'Too high');
      $('filterNote').innerHTML = !state.deployed
        ? 'Read the lowest renal inflow off the cavogram, then set the level so the apex sits below it.'
        : (clear >= 0
            ? '<b>Apex ' + clear + ' mm below the lowest renal inflow</b>Infrarenal, which is where a filter belongs unless there is a reason it cannot be.'
            : '<b>Apex above the lowest renal inflow</b>A filter sitting across or above the renal veins risks renal vein thrombosis. Drop it, or commit to a suprarenal position deliberately.');
    }

    $('caption').textContent = M.RUNS[state.run].caption;
    $('legendBlock').hidden = !state.color && !state.depth;
    $('legendTitle').textContent = state.depth ? 'Distance to II' : 'Territory';
    $('legend').hidden = !!state.depth;
    $('depthLegend').hidden = !state.depth;

    renderVinfo();
    renderForeshorten();
    var canDrill = V && drillPool().length > 0;
    $('drillBtn').disabled = !canDrill;
    $('drillBtn').title = canDrill ? 'Find the view yourself, then check it against the best one'
      : 'No origin to drill on in this procedure';
    if ($('pbScrub')) syncPlaybar();
  }

  /* ---------- view quality ----------

     Scores the origin the operator is trying to open, on the run on
     screen: laid out, take-off angle open, and nothing else opacified
     projecting across it. The overlapping vessels are named, because
     "what is in the way" is the thing that tells you which way to swing. */

  var V = window.UAEView;

  function vqTarget() {
    if (drill) return M.BY_ID[drill.target];
    var v = state.selected ? M.BY_ID[state.selected] : null;
    if (v && Array.isArray(v.dense) && v.parent && M.BY_ID[v.parent]) return v;
    return V.defaultTarget(state);
  }

  function originName(v) {
    var n = v.name.split('—')[0].trim().replace(/ artery$/, '');
    var side = /^(left|right)\b/i.test(n) ? '' :
      v.side === 'L' ? 'left ' : v.side === 'R' ? 'right ' : '';
    var s = side + n.charAt(0).toLowerCase() + n.slice(1);
    return s + (v.inflow ? ' inflow' : ' origin');
  }

  function cap1(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function scoreColour(s) {
    return s >= 75 ? 'var(--accent)' : (s >= 45 ? '#c9b98f' : 'var(--danger)');
  }

  function overlapNames(e, n, linked) {
    return e.overlaps.slice(0, n).map(function (o) {
      var nm = shortName(M.BY_ID[o.id]);
      nm = nm.charAt(0).toLowerCase() + nm.slice(1);
      return linked ? '<span class="vqv" data-vid="' + esc(o.id) + '">' + esc(nm) + '</span>' : nm;
    });
  }

  var vqHtml = '';
  function setNote(html) {
    if (html === vqHtml) return;   /* leave the hover target in place */
    vqHtml = html;
    $('vqNote').innerHTML = html;
  }

  function renderForeshorten() {
    if (!V) return;
    var v = vqTarget();
    $('vqBtns').hidden = !!drill;
    if (!v) { $('fsOut').textContent = '—'; setNote(''); return; }

    if (drill && drill.phase === 'aim') {
      $('fsLabel').textContent = 'View quality';
      $('fsOut').textContent = '?';
      $('fsBar').style.width = '0%';
      setNote('Hidden until you lock the angle.');
      return;
    }

    var e = V.score(v, state.run, Math.round(state.lao), Math.round(state.cra));
    $('fsLabel').textContent = cap1(originName(v));
    $('bestBtn').disabled = !e || !e.filled;
    if (!e || !e.filled) {
      $('fsOut').textContent = '—';
      $('fsBar').style.width = '0%';
      setNote('Not filled on this run. Pick a run that opacifies it.');
      return;
    }
    $('fsOut').textContent = e.score;
    $('fsBar').style.width = e.score + '%';
    $('fsBar').style.background = scoreColour(e.score);

    var bits = ['Laid out ' + Math.round(e.fs * 100) + '%'];
    if (e.open < 0.7) bits.push('take-off collapsed');
    var names = overlapNames(e, 3, true);
    bits.push(names.length ? 'overlap: ' + names.join(', ') : 'clear of overlap');
    setNote(bits.join(' · '));
  }

  /* swing the gantry rather than jump, so the change of view reads */
  var swing = 0;
  function animateTo(lao, cra, done) {
    if (swing) cancelAnimationFrame(swing);
    if (reduced()) {
      state.lao = lao; state.cra = cra; syncControls(); paint();
      if (done) done();
      return;
    }
    var from = { lao: state.lao, cra: state.cra }, t0 = 0;
    var dur = 300 + 8 * Math.max(Math.abs(lao - from.lao), Math.abs(cra - from.cra));
    function f(now) {
      if (!t0) t0 = now;
      var k = Math.min(1, (now - t0) / dur);
      k = k * k * (3 - 2 * k);
      state.lao = from.lao + (lao - from.lao) * k;
      state.cra = from.cra + (cra - from.cra) * k;
      if (k >= 1) { state.lao = lao; state.cra = cra; }
      syncControls(); paint();
      if (k < 1) swing = requestAnimationFrame(f);
      else { swing = 0; if (done) done(); }
    }
    swing = requestAnimationFrame(f);
  }

  function wireViewQuality() {
    $('bestBtn').addEventListener('click', function () {
      var v = vqTarget();
      if (!v) return;
      var b = V.best(v, state.run);
      if (b && b.result) animateTo(b.lao, b.cra);
    });
    $('drillBtn').addEventListener('click', drillStart);
    var note = $('vqNote');
    note.addEventListener('mouseover', function (e) {
      var t = e.target.closest('[data-vid]');
      var id = t ? t.dataset.vid : null;
      if (id === state.hover) return;
      state.hover = id;
      paint();
    });
    note.addEventListener('mouseleave', function () {
      if (!state.hover) return;
      state.hover = null;
      paint();
    });
  }

  /* ---------- angle drill ----------

     Start from AP with labels off, find the view yourself, lock it, then
     prove you know what you were looking at. The score and the best view
     only appear once the angle is committed, so the bar cannot be used as
     a hot-and-cold guide. */

  var DRILL_TARGETS = {
    uae: ['l_ua_desc', 'r_ua_desc'],
    pae: ['l_pa_trunk', 'r_pa_trunk'],
    gi: ['gda', 'lgastric', 'right_colic', 'sigmoid', 'ileocolic'],
    y90: M.PATIENT_Y90 ? ['y_gda', 'y_rgastric', 'y_cystic'] : ['gda', 'rgastric', 'cystic'],
    sae: ['dorsal_panc', 'panc_magna', 'lgastroepip'],
    pe: ['r_truncus', 'r_middle', 'l_lingular']
  };
  var DRILL_ROUNDS = 3;
  var drill = null;

  function drillPool() {
    return (DRILL_TARGETS[state.proc] || []).filter(function (id) {
      var v = M.BY_ID[id];
      return v && M.drawable(v) && V.runFor(v, state.proc);
    });
  }

  function drillStart() {
    var pool = drillPool();
    if (!pool.length) return;
    var order = [], last = null;
    while (order.length < DRILL_ROUNDS) {
      var deck = pool.slice().sort(function () { return Math.random() - 0.5; });
      deck.forEach(function (id) {
        if (order.length < DRILL_ROUNDS && (id !== last || pool.length === 1)) {
          order.push(id); last = id;
        }
      });
    }
    drill = {
      order: order, round: 0, results: [],
      saved: { run: state.run, lao: state.lao, cra: state.cra, labels: state.labels,
               allLabels: state.allLabels, color: state.color, selected: state.selected }
    };
    stopPlay();
    state.time = -1;
    drillRound();
  }

  function drillRound() {
    var v = M.BY_ID[drill.order[drill.round]];
    drill.target = v.id;
    drill.phase = 'aim';
    drill.user = drill.userScore = drill.best = drill.pick = null;
    state.run = V.runFor(v, state.proc);
    state.lao = 0; state.cra = 0;
    state.labels = false; state.allLabels = false; state.color = false;
    state.selected = null; state.hover = null;
    syncControls(); paint();
    renderDrill();
  }

  function drillLock() {
    var v = M.BY_ID[drill.target];
    if (swing) { cancelAnimationFrame(swing); swing = 0; }
    state.lao = Math.round(state.lao); state.cra = Math.round(state.cra);
    drill.user = { lao: state.lao, cra: state.cra };
    drill.userScore = V.score(v, state.run, state.lao, state.cra);
    drill.best = V.best(v, state.run);
    drill.phase = 'identify';
    syncControls(); paint();
    renderDrill();
  }

  /* clicking any segment of the target counts: the transverse segment of a
     uterine artery is still the uterine artery */
  function isTarget(id) {
    var t = M.BY_ID[drill.target], base = t.name.split('—')[0].trim();
    var v = M.BY_ID[id];
    if (!v) return false;
    if (v.name.split('—')[0].trim().indexOf(base) !== 0) return false;
    for (var i = 0; v && i < 5; i++) {
      if (v.id === t.id) return true;
      v = M.BY_ID[v.parent];
    }
    return false;
  }

  function drillPick(id) {
    drill.pick = id;
    drill.correct = !!id && isTarget(id);
    drill.phase = 'reveal';
    drill.results.push({ target: drill.target, score: drill.userScore.score,
                         best: drill.best.result.score, correct: drill.correct });
    state.selected = drill.target;
    syncControls(); paint();
    renderDrill();
  }

  function drillNext() {
    drill.round++;
    if (drill.round >= drill.order.length) {
      drill.phase = 'done';
      state.selected = null;
      syncControls(); paint();
      renderDrill();
      return;
    }
    drillRound();
  }

  function drillEnd(restore) {
    if (!drill) return;
    var s = drill.saved;
    drill = null;
    $('drill').hidden = true;
    if (restore) {
      state.run = s.run; state.lao = s.lao; state.cra = s.cra;
      state.labels = s.labels; state.allLabels = s.allLabels; state.color = s.color;
      state.selected = s.selected;
      syncControls(); paint();
    } else {
      renderForeshorten();
    }
  }

  function angleWords(l, c) { return R.angleText(Math.round(l), Math.round(c)); }

  /* what the operator should take away, worked out from this round's
     geometry rather than recited */
  function teaching() {
    var u = drill.user, b = drill.best, e = drill.userScore;
    var dl = b.lao - u.lao, dc = b.cra - u.cra, out = [];
    if (Math.abs(dl) < 5 && Math.abs(dc) < 5) {
      out.push('You were within 5° of the best view.');
    } else {
      var parts = [];
      if (Math.abs(dl) >= 5) parts.push(Math.abs(dl) + '° more ' + (dl > 0 ? 'LAO' : 'RAO'));
      if (Math.abs(dc) >= 5) parts.push(Math.abs(dc) + '° more ' + (dc > 0 ? 'cranial' : 'caudal'));
      out.push('The best view was ' + parts.join(' and ') + ' than yours.');
    }
    var names = overlapNames(e, 2, false);
    if (names.length) out.push('At your angle the ' + names.join(' and the ') + ' projected across the origin.');
    else if (e.fs < 0.75) out.push('At your angle the origin was foreshortened toward the beam.');
    else if (e.open < 0.7) out.push('At your angle the take-off was collapsed onto its parent.');
    var bn = overlapNames(b.result, 1, false);
    out.push(bn.length ? 'Even at the best angle the ' + bn[0] + ' stays close, so expect to work around it.'
                       : 'At the best angle nothing opacified crosses the origin.');
    return out.join(' ');
  }

  function renderDrill() {
    var box = $('drill');
    box.hidden = !drill;
    if (!drill) return;
    var v = M.BY_ID[drill.target];
    var head = '<div class="drillhead"><span class="eyebrow">Angle drill</span>' +
      (drill.phase === 'done' ? '' : '<span class="drillround">' + (drill.round + 1) + ' / ' + drill.order.length + '</span>') +
      '</div>';
    var html = head, btns = '';

    if (drill.phase === 'aim') {
      html += '<p>Lay out the <b>' + esc(originName(v)) + '</b> on the ' +
        esc(M.RUNS[state.run].label.toLowerCase()) + ' run. Drag the image or use the pad. Labels and the score stay hidden until you lock.</p>';
      btns = '<button class="chip on" data-drill="lock">Lock angle</button>' +
             '<button class="chip" data-drill="quit">Quit</button>';
    } else if (drill.phase === 'identify') {
      html += '<p>Locked at <b>' + esc(angleWords(drill.user.lao, drill.user.cra)) +
        '</b>. Now click the <b>' + esc(originName(v).replace(/ (origin|inflow)$/, '')) + '</b> on the image.</p>';
      btns = '<button class="chip" data-drill="skip">I can’t find it</button>';
    } else if (drill.phase === 'reveal') {
      var e = drill.userScore, b = drill.best;
      var picked = drill.pick ? M.BY_ID[drill.pick] : null;
      html += '<dl class="drillscore">' +
        '<div><dt>Your view</dt><dd>' + esc(angleWords(drill.user.lao, drill.user.cra)) +
          '<b style="color:' + scoreColour(e.score) + '">' + e.score + '</b></dd></div>' +
        '<div><dt>Best view</dt><dd>' + esc(angleWords(b.lao, b.cra)) +
          '<b style="color:' + scoreColour(b.result.score) + '">' + b.result.score + '</b></dd></div>' +
        '</dl>';
      html += '<p class="drillid ' + (drill.correct ? 'ok' : 'bad') + '">' +
        (drill.correct ? '✓ Correct vessel.'
          : picked ? '✗ That was the ' + esc(shortName(picked).toLowerCase()) + '. The target is highlighted.'
          : '✗ Not identified. The target is highlighted.') + '</p>';
      html += '<p class="drillteach">' + esc(teaching()) + '</p>';
      btns = '<button class="chip" data-drill="best">Show best view</button>' +
             '<button class="chip on" data-drill="next">' +
             (drill.round + 1 >= drill.order.length ? 'Finish' : 'Next round →') + '</button>';
    } else {
      var n = drill.results.length, sum = 0, bsum = 0, ok = 0;
      drill.results.forEach(function (r) { sum += r.score; bsum += r.best; if (r.correct) ok++; });
      html += '<dl class="drillscore">' +
        '<div><dt>Mean view score</dt><dd><b style="color:' + scoreColour(sum / n) + '">' + Math.round(sum / n) +
          '</b><span class="of">best possible ' + Math.round(bsum / n) + '</span></dd></div>' +
        '<div><dt>Identified</dt><dd><b>' + ok + ' / ' + n + '</b></dd></div></dl>';
      btns = '<button class="chip on" data-drill="again">Go again</button>' +
             '<button class="chip" data-drill="quit">Exit drill</button>';
    }
    box.innerHTML = html + '<div class="drillbtns">' + btns + '</div>';
  }

  function wireDrill() {
    $('drill').addEventListener('click', function (e) {
      var b = e.target.closest('[data-drill]');
      if (!b || !drill) return;
      var a = b.dataset.drill;
      if (a === 'lock') drillLock();
      else if (a === 'skip') drillPick(null);
      else if (a === 'next') drillNext();
      else if (a === 'quit') drillEnd(true);
      else if (a === 'again') { var s = drill.saved; drillStart(); drill.saved = s; }
      else if (a === 'best') {
        animateTo(drill.best.lao, drill.best.cra);
      }
    });
  }

  function touchFirst() {
    try { return window.matchMedia('(hover: none)').matches; } catch (e) { return false; }
  }

  function shortName(v) {
    return v.name.split('—')[0].trim().replace(/ artery$/, '');
  }

  /* Pinned label: the name of the vessel you tapped, held on the image at
     the tap point. Touch screens have no hover, so without it a tap showed
     nothing on the image. It goes when the selection or the view changes. */
  var pin = null;
  function pinFresh() {
    return pin && pin.id === state.selected && pin.lao === state.lao &&
      pin.cra === state.cra && pin.run === state.run && state.mode === 'anatomy';
  }
  function showPin() {
    var tip = $('vtip');
    if (!pinFresh()) { pin = null; tip.hidden = true; tip.classList.remove('pinned'); return; }
    tip.textContent = pin.name;
    tip.classList.add('pinned');
    tip.hidden = false;
    var w = $('fluoro').getBoundingClientRect().width;
    var tw = tip.offsetWidth || 120;
    tip.style.left = Math.max(4, Math.min(w - tw - 4, pin.x - tw / 2)) + 'px';
    tip.style.top = (pin.y > 44 ? pin.y - 36 : pin.y + 18) + 'px';
  }

  /* The Selected card sits under the C-arm section in the side panel, and
     under the image whenever the panel stacks below the viewer, so the
     details are right there after a tap. */
  function placeSelected() {
    var stacked = window.matchMedia('(max-width: 1000px)').matches;
    var blk = $('selBlock');
    if (stacked) {
      if (blk.parentNode !== $('selSlot')) $('selSlot').appendChild(blk);
      return;
    }
    /* Beside the image: right under the C-arm section. */
    var carm = $('readout').closest('.block');
    if (carm.nextElementSibling !== blk) carm.parentNode.insertBefore(blk, carm.nextElementSibling);
  }

  /* When the card is under the image (phones, foldables), bring it fully on
     screen after a tap: only as far as needed, and not again once it shows. */
  function revealSelected() {
    var blk = $('selBlock');
    if (!state.selected || blk.parentNode !== $('selSlot')) return;
    var r = blk.getBoundingClientRect();
    var over = r.bottom - window.innerHeight + 12;
    if (over <= 0) return;
    var smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollBy({ top: Math.min(over, Math.max(0, r.top - 90)), behavior: smooth ? 'smooth' : 'auto' });
  }

  function renderVinfo() {
    var box = $('vinfo');
    if (!pinFresh()) showPin();
    if (!state.selected) {
      box.innerHTML = '<p class="empty">' + (touchFirst() ? 'Tap' : 'Click') + ' a vessel in the image, or any fibroid, to identify it.</p>';
      return;
    }
    if (state.selected.indexOf('fib:') === 0) {
      var f = M.FIBROIDS.find(function (x) { return x.id === state.selected.slice(4); });
      if (!f) return;
      box.innerHTML = '<h3 class="vname">' + esc(f.kind) + (f.proc === 'uae' || f.proc === 'pae' ? ' fibroid' : '') + '</h3>' +
        '<div class="vmeta">' + Math.round(f.r * 2) + ' mm · blush</div>' +
        '<p class="vnote">' + esc(f.note) + '</p>';
      return;
    }
    var v = M.BY_ID[state.selected];
    if (!v) { box.innerHTML = '<p class="empty">—</p>'; return; }
    var side = v.side === 'L' ? 'Left' : v.side === 'R' ? 'Right' : 'Midline';
    var grp = M.GROUPS[v.grp] ? M.GROUPS[v.grp].name : '';
    var html = '<h3 class="vname">' + esc(v.name) + '</h3>';
    html += '<div class="vmeta">' + esc(side) + ' · ' + esc(grp) +
            ' · ' + v.w[0].toFixed(1) + '–' + v.w[1].toFixed(1) + ' mm</div>';
    if (v.danger) html += '<span class="vdanger">Nontarget risk</span>';
    html += '<p class="vnote">' + esc(v.note || 'No specific embolization caveat.') + '</p>';
    box.innerHTML = html;
  }

  var glr = null;
  var scopeGL = null, scopeGLFailed = false;

  var room3d = null, scopeRoom3d = null;

  function initRooms() {
    if (!window.UAERoom || !window.THREE) return;
    room3d = window.UAERoom.create($('roomCanvas'));
    scopeRoom3d = window.UAERoom.create($('scopeRoom'));
  }

  function paintRoom(canvas, inst, st) {
    if (inst) { try { inst.draw(st); return; } catch (e) { /* fall through */ } }
    R.drawRoom(canvas, st);
  }

  function initGL() {
    var c = $('fluoroGL');
    if (!c || !window.UAEGL || !window.THREE) return;
    glr = window.UAEGL.create(c);
    if (!glr) { c.hidden = true; return; }
    $('fluoro').style.background = 'transparent';
  }

  /* ---------- contrast run playback ----------

     A run is a clock. The renderer turns the clock into opacification
     along every vessel; this just owns the clock, the controls, and when
     a run ends. Frames are counted at four per second, a typical pelvic
     DSA rate, though playback itself is continuous so it reads as flow. */

  var FPS_ACQ = 4;
  var play = { raf: 0, last: 0 };

  var lenCache = { key: null, value: 0 };
  function runLength() {
    var key = state.run + '|' + state.proc + '|' + M.activeVariant() + '|' + M.activeOrigin();
    if (lenCache.key === key) return lenCache.value;
    lenCache.key = key;
    lenCache.value = runLengthUncached();
    return lenCache.value;
  }

  function runLengthUncached() {
    var run = M.RUNS[state.run];
    var start = M.arrivals(run.roots), end = 0;
    Object.keys(start).forEach(function (id) {
      var v = M.BY_ID[id];
      end = Math.max(end, start[id] + v.len3 / M.velocity(v));
    });
    /* time for the last vessel to wash out; a bleed is watched for longer,
       because persisting extravasation is the finding. Where the run has a
       parenchymal and venous phase, it is filmed until those have cleared. */
    var tail = end + (state.proc === 'gi' ? 5.5 : 3.8);
    /* a run with a fixed filming time (the Y90 patient's) is that long */
    if (run.total) return run.total;
    var ph = phaseInfo();
    return ph ? Math.max(tail, ph.end) : tail;
  }

  /* the phases of the current run, or null where the model has none */
  var phaseCache = { key: null, value: null };
  function phaseInfo() {
    if (!M.phases || !M.veinsLive) return null;
    if (state.proc !== 'gi' && !(state.proc === 'pe' && M.PATIENT_PE) && !(state.proc === 'y90' && M.PATIENT_Y90)) return null;
    var key = state.run + '|' + state.proc + '|' + M.activeVariant() + '|' + M.activeOrigin();
    if (phaseCache.key !== key) {
      phaseCache.key = key;
      var ph = M.phases(M.RUNS[state.run].roots);
      phaseCache.value = ph.parenchymal === null && ph.venous === null ? null : ph;
    }
    return phaseCache.value;
  }
  function phaseName(t) {
    var ph = phaseInfo();
    if (!ph || t < 0) return '';
    if (ph.venous !== null && t >= ph.venous) return 'Venous';
    if (ph.parenchymal !== null && t >= ph.parenchymal) return 'Parenchymal';
    return 'Arterial';
  }

  function syncPlaybar() {
    var len = runLength(), filled = state.time < 0;
    var scrub = $('pbScrub');
    scrub.value = filled ? 1000 : Math.round(1000 * Math.min(1, state.time / len));
    $('pbPlay').innerHTML = play.raf ? '&#10073;&#10073;' : '&#9654;';
    $('pbPlay').setAttribute('aria-label', play.raf ? 'Pause' : 'Play');
    var fr = Math.min(Math.ceil(len * FPS_ACQ), Math.floor(Math.max(0, state.time) * FPS_ACQ) + 1);
    var pn = filled ? '' : phaseName(state.time);
    $('pbRead').textContent = filled ? 'Filled' :
      state.time.toFixed(1) + ' s \u00b7 F ' + fr + '/' + Math.ceil(len * FPS_ACQ) +
      (pn ? ' \u00b7 ' + pn : '');
    $('pbRead').classList.toggle('phased', !!phaseInfo());
    $('pbFilled').classList.toggle('on', filled);
    $('pbFilled').setAttribute('aria-pressed', filled ? 'true' : 'false');
  }

  function stopPlay() {
    if (play.raf) cancelAnimationFrame(play.raf);
    play.raf = 0;
  }

  function tick(now) {
    var dt = Math.min(0.1, (now - (play.last || now)) / 1000);
    play.last = now;
    state.time += dt;
    var len = runLength();
    if (state.time >= len) {
      /* Back to the filled still at the end. The washout is there to scrub
         to, but the default image should be the diagnostic one. */
      state.time = -1;
      stopPlay();
      syncPlaybar();
      paint();
      return;
    }
    syncPlaybar();
    paint();
    play.raf = requestAnimationFrame(tick);
  }

  function startPlay(from) {
    stopPlay();
    state.time = from;
    play.last = 0;
    play.raf = requestAnimationFrame(tick);
    syncPlaybar();
  }

  /* what picking a run does: inject it, unless the user prefers no motion */
  function inject() {
    if (reduced()) { state.time = -1; syncPlaybar(); paint(); return; }
    startPlay(0);
  }

  function wirePlaybar() {
    $('pbReplay').addEventListener('click', function () { startPlay(0); });
    $('pbPlay').addEventListener('click', function () {
      if (play.raf) { stopPlay(); syncPlaybar(); return; }
      var from = state.time < 0 || state.time >= runLength() - 0.05 ? 0 : state.time;
      startPlay(from);
    });
    function step(dir) {
      stopPlay();
      var base = state.time < 0 ? runLength() : state.time;
      state.time = Math.max(0, Math.min(runLength(), base + dir / FPS_ACQ));
      syncPlaybar(); paint();
    }
    $('pbBack').addEventListener('click', function () { step(-1); });
    $('pbFwd').addEventListener('click', function () { step(1); });
    $('pbScrub').addEventListener('input', function () {
      stopPlay();
      state.time = runLength() * (+this.value / 1000);
      syncPlaybar(); paint();
    });
    document.querySelectorAll('[data-imaging]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.imaging = b.dataset.imaging;
        document.querySelectorAll('[data-imaging]').forEach(function (x) {
          var on = x === b;
          x.classList.toggle('on', on);
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        paint();
      });
    });
    $('pbFilled').addEventListener('click', function () {
      stopPlay();
      state.time = -1;
      syncPlaybar(); paint();
    });
  }

  function paint() {
    if (glr) {
      try {
        glr.draw(state);
        hits = R.drawOverlay($('fluoro'), state, glr).hits;
      } catch (e) {
        if (window.console) console.warn('GL draw failed, falling back:', e.message);
        glr = null;
        $('fluoroGL').hidden = true;
        $('fluoro').style.background = '';
        hits = R.draw($('fluoro'), state).hits;
      }
    } else {
      hits = R.draw($('fluoro'), state).hits;
    }
    paintRoom($('roomCanvas'), room3d, state);
    renderForeshorten();
  }

  /* ---------- canvas interaction ---------- */

  function setupCanvas() {
    var cv = $('fluoro');
    var drag = null;
    var moved = 0;

    cv.addEventListener('pointerdown', function (e) {
      cv.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, lao: state.lao, cra: state.cra };
      moved = 0;
      state.hover = null;
      $('vtip').hidden = true;
      cv.classList.add('dragging');
      $('hint').classList.add('gone');
    });

    cv.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      moved = Math.max(moved, Math.hypot(dx, dy));
      /* Dragging turns the patient under your hand: the anterior surface
         follows the cursor, the way it does when you grab and rotate a
         real object. With the angles named for the detector, that means
         dragging right swings toward RAO and dragging up toward CAU. The
         other way round made the posterior vessels follow the cursor, and
         the eye read them as the front. */
      state.lao = clamp(drag.lao - dx * DRAG_SENSE * 0.45, -90, 90);
      state.cra = clamp(drag.cra + dy * DRAG_SENSE * 0.3, -40, 40);
      syncControls();
      paint();
    });

    function end(e) {
      if (!drag) return;
      cv.classList.remove('dragging');
      if (moved < 5) pick(e);
      drag = null;
    }
    var hoverRaf = null;
    cv.addEventListener('pointermove', function (e) {
      if (drag) return;
      if (drill && drill.phase !== 'reveal' && drill.phase !== 'done') {
        $('vtip').hidden = true;
        cv.style.cursor = drill.phase === 'identify' ? 'crosshair' : '';
        return;
      }
      var r = cv.getBoundingClientRect();
      var x = e.clientX - r.left, y = e.clientY - r.top;
      var best = null, bd = 1e9;
      hits.forEach(function (hh) {
        if (hh.kind !== 'vessel') return;
        var d = Math.hypot(hh.x - x, hh.y - y);
        if (d < hh.r + 6 && d < bd) { bd = d; best = hh; }
      });
      var id = best ? best.data.id : null;
      cv.style.cursor = id ? 'pointer' : '';
      var tip = $('vtip');
      if (id) {
        tip.textContent = best.data.name;
        tip.hidden = false;
        var tw = tip.offsetWidth || 120;
        tip.style.left = Math.max(4, Math.min(r.width - tw - 4, x + 14)) + 'px';
        tip.style.top = Math.max(4, y - 28) + 'px';
        tip.classList.remove('pinned');
      } else {
        showPin();
      }
      if (id === state.hover) return;
      state.hover = id;
      if (hoverRaf) cancelAnimationFrame(hoverRaf);
      hoverRaf = requestAnimationFrame(function () { hoverRaf = null; paint(); });
    });
    cv.addEventListener('pointerleave', function () {
      showPin();
      cv.style.cursor = '';
      if (state.hover) { state.hover = null; paint(); }
    });

    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', function () { drag = null; cv.classList.remove('dragging'); });

    function pick(e) {
      var r = cv.getBoundingClientRect();
      var x = e.clientX - r.left, y = e.clientY - r.top;
      var best = null, bd = 1e9;
      hits.forEach(function (h) {
        var d = Math.hypot(h.x - x, h.y - y);
        var tol = h.r + 7;
        if (d < tol && d < bd) { bd = d; best = h; }
      });
      if (drill && drill.phase === 'aim') return;   /* no peeking at names */
      if (drill && drill.phase === 'identify') {
        drillPick(best && best.kind === 'vessel' ? best.data.id : null);
        return;
      }
      if (!best) { state.selected = null; }
      else if (best.kind === 'fibroid') { state.selected = 'fib:' + best.data.id; }
      else { state.selected = best.data.id; }
      pin = best ? {
        id: state.selected, x: x, y: y, lao: state.lao, cra: state.cra, run: state.run,
        name: best.kind === 'fibroid'
          ? best.data.kind + (best.data.proc === 'uae' || best.data.proc === 'pae' ? ' fibroid' : '')
          : best.data.name
      } : null;
      syncControls();
      paint();
      showPin();
      revealSelected();
    }

    /* angle pad */
    var pad = $('pad');
    var padDrag = false;
    function padSet(e) {
      var r = pad.getBoundingClientRect();
      var fx = clamp((e.clientX - r.left) / r.width, 0, 1);
      var fy = clamp((e.clientY - r.top) / r.height, 0, 1);
      state.lao = Math.round(fx * 180 - 90);
      state.cra = Math.round((1 - fy) * 80 - 40);
      syncControls();
      paint();
    }
    pad.addEventListener('pointerdown', function (e) {
      padDrag = true; pad.setPointerCapture(e.pointerId); padSet(e);
    });
    pad.addEventListener('pointermove', function (e) { if (padDrag) padSet(e); });
    pad.addEventListener('pointerup', function () { padDrag = false; });
    pad.addEventListener('pointercancel', function () { padDrag = false; });

    $('laoRange').addEventListener('input', function (e) {
      state.lao = +e.target.value; syncControls(); paint();
    });
    $('craRange').addEventListener('input', function (e) {
      state.cra = +e.target.value; syncControls(); paint();
    });

    function rotatable(el, get, set, after, sense) {
      sense = sense || 1;
      var d = null;
      el.addEventListener('pointerdown', function (e) {
        el.setPointerCapture(e.pointerId);
        d = { x: e.clientX, y: e.clientY, lao: get().lao, cra: get().cra };
        el.classList.add('dragging');
      });
      el.addEventListener('pointermove', function (e) {
        if (!d) return;
        set(clamp(d.lao + (e.clientX - d.x) * sense * 0.45, -90, 90),
            clamp(d.cra - (e.clientY - d.y) * sense * 0.3, -40, 40));
        after();
      });
      function stop() { d = null; el.classList.remove('dragging'); }
      el.addEventListener('pointerup', stop);
      el.addEventListener('pointercancel', stop);
    }

    rotatable($('roomCanvas'), function () { return state; },
      function (a, b) { state.lao = a; state.cra = b; },
      function () { syncControls(); paint(); });

    /* the procedure-mode angiogram turns the same way as the main one */
    rotatable($('scopeCanvas'), function () { return scopeState; },
      function (a, b) { scopeState.lao = a; scopeState.cra = b; },
      function () {
        $('scopeCap').textContent = R.angleText(scopeState.lao, scopeState.cra) +
          '  \u00b7  ' + M.RUNS[scopeState.run].label;
        paintScope();
      }, -DRAG_SENSE);

    rotatable($('scopeRoom'), function () { return scopeState; },
      function (a, b) { scopeState.lao = a; scopeState.cra = b; },
      function () {
        $('scopeCap').textContent = R.angleText(scopeState.lao, scopeState.cra) +
          '  \u00b7  ' + M.RUNS[scopeState.run].label;
        paintScope();
      });

    $('scopeOpen').addEventListener('click', function () {
      state.run = scopeState.run; state.lao = scopeState.lao; state.cra = scopeState.cra;
      state.danger = scopeState.danger; state.collaterals = scopeState.collaterals;
      setMode('anatomy'); syncControls(); paint();
    });

    var rt = null;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () {
        if (state.mode === 'anatomy') paint(); else paintScope();
      }, 120);
    });
  }

  /* ---------- modes ---------- */

  function setMode(m) {
    state.mode = m;
    $('mode-procedure').hidden = m !== 'procedure';
    $('mode-anatomy').hidden = m !== 'anatomy';
    document.querySelectorAll('[data-mode]').forEach(function (b) {
      var on = b.dataset.mode === m;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (m === 'anatomy') requestAnimationFrame(paint);
    else requestAnimationFrame(paintScope);
    try { location.hash = m === 'anatomy' ? 'anatomy' : ''; } catch (err) { /* ignore */ }
  }

  /* ---------- helpers ---------- */

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ---------- boot ---------- */

  function start() {
    initGL();
    initRooms();
    buildRail();
    renderStep();
    buildRunbar();
    buildPresets();
    buildToggles();
    buildVariants();
    wirePlaybar();
    syncPlaybar();
    wireViewQuality();
    wireDrill();
    buildLegend();
    setupCanvas();
    placeSelected();
    if (touchFirst()) $('hint').innerHTML = 'Drag to swing the C-arm &middot; tap a vessel to name it';
    try { window.matchMedia('(max-width: 1000px)').addEventListener('change', placeSelected); }
    catch (err) { window.addEventListener('resize', placeSelected); }
    window.addEventListener('resize', showPin);
    syncControls();

    document.querySelectorAll('[data-mode]').forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.dataset.mode); });
    });
    document.querySelectorAll('[data-proc]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.proc === state.proc) return;
        setProc(b.dataset.proc);
        trackProc();
      });
    });
    $('filterRange').addEventListener('input', function () {
      state.filterZ = +this.value;
      syncControls();
      paint();
    });
    $('deployBtn').addEventListener('click', function () {
      state.deployed = !state.deployed;
      syncControls();
      paint();
    });

    document.addEventListener('keydown', function (e) {
      if (e.target.matches('input, textarea')) return;
      if (state.mode === 'procedure') {
        if (e.key === 'ArrowRight') { goStep(state.step + 1); }
        if (e.key === 'ArrowLeft') { goStep(state.step - 1); }
      } else {
        var k = e.shiftKey ? 10 : 2;
        if (e.key === 'ArrowRight') { state.lao = clamp(state.lao + k, -90, 90); syncControls(); paint(); }
        if (e.key === 'ArrowLeft')  { state.lao = clamp(state.lao - k, -90, 90); syncControls(); paint(); }
        if (e.key === 'ArrowUp')    { state.cra = clamp(state.cra + k, -40, 40); syncControls(); paint(); }
        if (e.key === 'ArrowDown')  { state.cra = clamp(state.cra - k, -40, 40); syncControls(); paint(); }
      }
    });

    buildScopeState();
    // Deep link from guidewIRe articles: ?proc=pae opens that walkthrough.
    var wanted = null;
    try { wanted = new URLSearchParams(location.search).get('proc'); } catch (err) { /* ignore */ }
    if (wanted && M.PROCEDURES[wanted]) setProc(wanted);
    trackProc();
    if ((location.hash || '').replace('#', '') === 'anatomy') setMode('anatomy');
    else setMode('procedure');
    requestAnimationFrame(paintScope);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
