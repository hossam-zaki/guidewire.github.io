/* guidewIRe: 2026 AHA/ACC acute PE clinical category calculator.

   All the logic (which steps show, the severity scores, the A–E category and
   every recommendation) is the app's PeCategoryEngine, compiled to
   pe_category_engine.js by sync_from_app.py. Each answer is handed to
   GWPeCategory(inputs, field, value), which applies it through the app's own
   linked setters and returns the whole screen as JSON. This file only draws
   that screen. */
(function () {
  "use strict";

  // Mount the flow into a host element: GWPeFlow.mount(host). The host holds
  // [data-pe-form], [data-pe-result] and optionally a [data-pe-reset] button.
  function mount(root) {
  var form = root.querySelector("[data-pe-form]");
  var out = root.querySelector("[data-pe-result]");
  var inputs = {};
  var st = null;
  var hadResult = false;
  var ageText = null; // age box text, kept as typed when it isn't just the age

  var SEV = { A: "#8c8a85", B: "#8c8a85", C: "#7fafcb", D: "#be9a5e", E: "#a75d55" };
  var KEYS = ["A", "B1", "B2", "C1", "C2", "C3", "D1", "D2", "E1", "E2"];
  var COR_TONE = { "1": "s", "2a": "m", "2b": "w" };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function apply(field, value) {
    if (!field || field === "ageOver80") ageText = null;
    st = JSON.parse(window.GWPeCategory(JSON.stringify(inputs), field || "", JSON.stringify(value === undefined ? null : value)));
    inputs = st.inputs;
    render();
  }

  // ---------- form ----------

  function section(title, body, foot) {
    return '<fieldset class="pe-sec" tabindex="-1"><legend>' + esc(title) + "</legend>" + body +
      (foot ? '<p class="pe-foot">' + foot + "</p>" : "") + "</fieldset>";
  }

  function seg(field, value, options) {
    return '<div class="segmented pe-seg" role="radiogroup">' + options.map(function (o) {
      var on = value === o[0];
      return '<button type="button" role="radio" aria-checked="' + on + '" aria-selected="' + on + '" data-f="' + field +
        '" data-v=\'' + esc(JSON.stringify(o[0])) + "'>" + esc(o[1]) + "</button>";
    }).join("") + "</div>";
  }

  function choice(field, value, current, title, opts) {
    opts = opts || {};
    var on = current === value;
    return '<button type="button" class="pe-choice" role="radio" aria-checked="' + on + '"' + (opts.disabled ? " disabled" : "") +
      ' data-f="' + field + '" data-v=\'' + esc(JSON.stringify(value)) + "'>" +
      '<span class="pe-radio" aria-hidden="true"></span><span class="pe-choice-body"><b>' + esc(title) + "</b>" +
      (opts.detail ? "<small>" + esc(opts.detail) + "</small>" : "") +
      (opts.tags ? '<span class="pe-tags">' + opts.tags.map(function (t) { return "<i>" + esc(t) + "</i>"; }).join("") + "</span>" : "") +
      "</span></button>";
  }

  function toggle(field, title, pts) {
    var id = "pe-" + field;
    return '<label class="pe-row" for="' + id + '"><span>' + esc(title) + (pts ? "<small>" + esc(pts) + "</small>" : "") + "</span>" +
      '<input class="pe-sw" type="checkbox" id="' + id + '" data-f="' + field + '"' + (inputs[field] ? " checked" : "") + "></label>";
  }

  function hestia(n, title) {
    var id = "pe-hestia" + n, on = n === 4 ? st.peOnAnticoag : (inputs.hestia || [])[n];
    return '<label class="pe-row" for="' + id + '"><span>' + esc(title) + "</span>" +
      '<input class="pe-sw" type="checkbox" id="' + id + '" data-f="hestia' + n + '"' + (on ? " checked" : "") + "></label>";
  }

  var HESTIA = ["Hemodynamically unstable", "Thrombolysis or embolectomy necessary", "Active bleeding or high bleeding risk",
    "Needs O₂ >24 h to keep SpO₂ >90%", "PE diagnosed during anticoagulation", "Severe pain needing IV analgesia >24 h",
    "Medical or social reason for admission >24 h", "Creatinine clearance <30 mL/min", "Severe liver impairment", "Pregnant",
    "History of heparin-induced thrombocytopenia"];

  function scoreItems() {
    switch (inputs.scoreType) {
      case "pesi":
        return '<label class="pe-row" for="pe-age"><span>Age<small>Years; adds 1 point per year</small></span>' +
          '<input class="calc-input pe-age" id="pe-age" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="—" data-f="age" value="' +
          esc(ageText != null ? ageText : inputs.age) + '"' + (ageText != null && inputs.age == null && ageText.trim() ? ' aria-invalid="true"' : "") + '></label>' +
          toggle("male", "Male", "+10") + toggle("cancer", "Cancer", "+30") + toggle("heartFailure", "Heart failure", "+10") +
          toggle("chronicLung", "Chronic lung disease", "+10") + toggle("hr110", "Heart rate ≥110", "+20") +
          toggle("sbp100", "Systolic BP <100", "+30") + toggle("rr30", "Respiratory rate ≥30", "+20") +
          toggle("tempUnder36", "Temperature <36 °C", "+20") + toggle("alteredMental", "Altered mental status", "+60") +
          toggle("spo2Under90", "SpO₂ <90%", "+20");
      case "hestia":
        return HESTIA.map(function (t, n) { return hestia(n, t); }).join("");
      case "bova":
        return toggle("sbp100", "Systolic BP 90–99", "+2") + toggle("sbpExactly100", "Systolic BP exactly 100", "+2") +
          toggle("bovaTroponin", "Troponin elevated", "+2") +
          toggle("bovaRv", "RV dysfunction", "+2") + toggle("hr110", "Heart rate ≥110", "+1");
      default:
        return toggle("ageOver80", "Age over 80") + toggle("cancer", "Cancer") +
          toggle("chronicCardiopulmonary", "Chronic heart or lung disease") + toggle("hr110", "Heart rate ≥110") +
          toggle("sbp100", "Systolic BP <100") + toggle("spo2Under90", "SpO₂ <90%");
    }
  }

  function renderForm() {
    var html = section("Presentation",
      seg("presentation", inputs.presentation, [["symptomatic", "Symptomatic"], ["incidental", "Incidental"]]),
      "Incidental: found on imaging done for another reason, with no symptoms.");

    if (inputs.presentation) {
      html += section("Hemodynamics",
        '<div class="pe-choices">' +
        choice("hemo", "normal", inputs.hemo, "Normotensive, well perfused") +
        choice("hemo", "d1", inputs.hemo, "Transient hypotension, perfusion intact", { tags: ["SBP <90 or fall >40 mm Hg", "Lasts <15 min or fluid-responsive"] }) +
        choice("hemo", "d2", inputs.hemo, "Hypoperfusion or end-organ dysfunction attributable to PE", {
          detail: "Normotensive shock, with or without transient hypotension. Consider other causes of a raised lactate, AKI, oliguria or altered mentation.",
          tags: ["Lactate >2", "AKI", "UO <0.5 mL/kg/h", "Altered mentation", "CI <2.2"] }) +
        choice("hemo", "e1", inputs.hemo, "Persistent hypotension with cardiogenic shock", { tags: ["Recurrent or persistent", "SCAI stage C"] }) +
        choice("hemo", "e2", inputs.hemo, "Refractory shock or prolonged arrest", { tags: ["SCAI stage D–E", "Arrest, no ROSC after 30 min"] }) +
        "</div>",
        "Any one marker counts as hypoperfusion; so do a MAP &lt;60 mm Hg or a rising shock stage.");
    }

    if (st.scoreShown) {
      var s = st.score, others = st.othersElevated;
      html += section("Severity score",
        seg("scoreType", inputs.scoreType, [["spesi", "sPESI"], ["pesi", "PESI"], ["hestia", "Hestia"], ["bova", "Bova"]]) +
        '<div class="pe-rows">' + scoreItems() + "</div>" +
        '<div class="pe-score"><span>' + esc(s.name) + '</span><b class="' + (s.elevated ? "up" : "") + '">' +
        esc(s.ready ? s.text + " · " + (s.elevated ? "elevated" : "low") : s.text) + "</b></div>" +
        (others.length ? '<p class="pe-foot">' + esc(others.map(function (o) { return o.name + " " + o.text; }).join(" and ")) + " " +
          (others.length > 1 ? "are" : "is") + " elevated, so the severity score counts as elevated (the most severe score applies).</p>" : "") +
        (inputs.scoreConfirmed ? "" : '<button type="button" class="btn pe-continue" data-f="scoreConfirmed" data-v="true"' +
          (st.scoreReady ? "" : " disabled") + ">" + (st.scoreReady ? "Continue" : "Enter age to continue") + "</button>"),
        "Elevated means sPESI ≥1, PESI &gt;85 (class III–V), any positive Hestia item, or Bova &gt;4. Items shared between scores stay in sync.");
    }

    if (st.rvShown) {
      var ans = [["yes", "Yes"], ["no", "No"], ["pending", "Pending"]];
      html += section("RV and biomarkers",
        '<div class="pe-q"><span>RV dysfunction</span>' + seg("rv", inputs.rv, ans) + "</div>" +
        '<div class="pe-q"><span>Troponin or BNP elevated</span>' + seg("biomarker", inputs.biomarker, ans) + "</div>",
        "Echo is preferred (guideline Table 4): RV/LV &gt;0.9, RV end-diastolic diameter ≥30 mm (parasternal) or basal ≥41 mm (apical), TAPSE ≤17 mm or TDI S′ ≤9.5 cm/s. On CT, report the measured RV/LV ratio. Biomarker cutoffs follow your local assay. Pending gives a range until results return.");
    }

    if (st.clotShown) {
      html += section("Clot", seg("subsegmental", inputs.subsegmental, [[true, "Subsegmental only"], [false, "Larger vessels"]]),
        "Separates B1 from B2.");
    }

    if (st.respShown) {
      var imp = st.respiratoryImplied, r = st.respiratoryLevel;
      html += section("Respiratory",
        '<div class="pe-choices">' +
        choice("respiratory", 0, r, "No compromise", { disabled: imp, detail: imp ? "Not available: SpO₂ <90%, RR ≥30 or an oxygen need was entered" : "" }) +
        choice("respiratory", 1, r, "Hypoxemia, tachypnea or oxygen need", { tags: ["SpO₂ <90%", "RR ≥30", "Any supplemental O₂"] }) +
        choice("respiratory", 2, r, "High oxygen need", { tags: [">6 L/min nasal cannula", "Nonrebreather"] }) +
        choice("respiratory", 3, r, "Respiratory failure", { tags: ["Hypoxemic or ventilatory", "Needs NIV or invasive ventilation"] }) +
        "</div>",
        "Each level is the “R” threshold for C, D and E, in that order.");
    }

    if (st.otherShown) {
      html += section("Other findings",
        '<div class="pe-rows">' +
        toggle("clotInTransit", "Clot in transit", "Free-floating clot in the right atrium or ventricle") +
        '<label class="pe-row" for="pe-pregnant"><span>Pregnant<small>Also a Hestia item</small></span>' +
        '<input class="pe-sw" type="checkbox" id="pe-pregnant" data-f="pregnant"' + ((inputs.hestia || [])[9] ? " checked" : "") + "></label>" +
        '<label class="pe-row" for="pe-hitHistory"><span>History of heparin-induced thrombocytopenia<small>Also a Hestia item</small></span>' +
        '<input class="pe-sw" type="checkbox" id="pe-hitHistory" data-f="hitHistory"' + ((inputs.hestia || [])[10] ? " checked" : "") + "></label>" +
        '<label class="pe-row" for="pe-liver"><span>Severe liver impairment<small>Also a Hestia item</small></span>' +
        '<input class="pe-sw" type="checkbox" id="pe-liver" data-f="hestia8"' + ((inputs.hestia || [])[8] ? " checked" : "") + "></label>" +
        toggle("anticoagContraindicated", "Anticoagulation contraindicated") +
        toggle("recurrentOnAnticoag", "Recurrent PE despite therapeutic anticoagulation") +
        "</div>",
        "Optional. Each adds or swaps recommendations: clot in transit (C3–E2), IVC filters, and anticoagulant choice in pregnancy, after HIT or in severe liver impairment. These three and recurrent PE each count as a positive Hestia item, so they can move a B to C.");
    }

    form.innerHTML = html;
  }

  // ---------- result ----------

  function rec(r, sub) {
    var tone = r.against ? "no" : (COR_TONE[r.cor] || "n");
    return '<li class="' + (r.against ? "against" : "") + '"><span>' + esc(r.text) + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</span>" +
      (r.tag ? '<em class="pe-cor" data-tone="' + tone + '">' + esc(r.tag) + "</em>" : "") + "</li>";
  }

  function renderResult() {
    var r = st.result;
    if (!r) {
      out.innerHTML = '<div class="pe-empty"><p class="pe-eyebrow">2026 AHA/ACC category</p><p>Answer the questions to see the category and its recommendations.</p></div>';
      return;
    }
    var color = SEV[r.group], sub = parseInt(r.key.slice(1), 10) || 0, hi = r.pendingHigh;
    var ladder = KEYS.map(function (q) {
      var lit = q === r.key || (hi && q[0] === "C" && +q[1] >= sub && +q[1] <= hi);
      return '<i class="' + (lit ? "on" : "") + '">' + q + "</i>";
    }).join("");
    var a = r.advanced;
    var meter = [0, 1, 2].map(function (n) { return '<i class="' + (n < a.level ? "on" : "") + '"></i>'; }).join("");
    var notes = r.flags.map(function (f) { return '<div class="pe-note flag"><b>' + esc(f.title) + ".</b> " + esc(f.body) + "</div>"; }).join("") +
      r.notes.map(function (n) { return '<div class="pe-note">' + esc(n) + "</div>"; }).join("");

    out.innerHTML =
      '<div class="pe-head" style="--sev:' + color + '">' +
        '<p class="pe-eyebrow">2026 AHA/ACC category</p>' +
        '<p class="pe-code">' + esc(r.label) + "</p>" +
        "<h2>" + esc(r.name) + "</h2><p>" + esc(r.definition) + "</p>" +
        '<div class="pe-ladder">' + ladder + '</div><div class="pe-scale"><span>Lower risk</span><span>Higher risk</span></div>' +
      "</div>" + notes +
      '<div class="pe-card"><h3>Advanced therapy</h3>' +
        '<div class="pe-verdict"><b>' + esc(a.verdict) + '</b>' + (a.level ? '<span class="pe-meter" style="--sev:' + color + '">' + meter + "<small>" +
          ["Weak", "Moderate", "Strong"][a.level - 1] + "</small></span>" : "") + "</div>" +
        '<ul class="pe-recs">' + a.rows.map(function (x) {
          return rec(x, x.text === "Systemic thrombolysis" && !x.against ? "If bleeding risk is acceptable" : "");
        }).join("") + "</ul>" +
        '<p class="pe-foot">' + esc(a.detail) + "</p>" +
        '<h4>Setting</h4><ul class="pe-recs">' + rec(r.setting) + "</ul>" +
        (r.lab.length ? '<h4>If going to the lab</h4><ul class="pe-recs">' + r.lab.map(function (x) { return rec(x); }).join("") + "</ul>" : "") +
      "</div>" +
      '<div class="pe-card"><h3>What would change the category</h3><ul class="pe-changes">' +
        (r.changes.length ? r.changes.map(function (c) { return "<li><b>" + esc(c.finding) + "</b><span>" + esc(c.effect) + "</span></li>"; }).join("")
          : "<li><b>Highest category</b><span>No higher tier.</span></li>") +
      "</ul></div>" +
      '<details class="pe-card pe-base"><summary><b>' + esc(r.baselineTitle) + "</b><small>" + r.baseline.length +
        ' recommendations, with class and evidence level</small></summary><ul class="pe-recs">' +
        r.baseline.map(function (x) { return rec(x); }).join("") + "</ul></details>" +
      '<button type="button" class="btn btn-ghost pe-copy" data-pe-copy>Copy note summary</button>' +
      '<p class="pe-status" data-pe-status aria-live="polite"></p>';
  }

  // Every answer redraws the form, so the age box gets its cursor back. That
  // needs type="text": number inputs don't report where the cursor is.
  function render() {
    var active = document.activeElement, focusId = active && active.id, caret = null, button = null;
    if (active && !focusId && form.contains(active) && active.dataset.f) button = [active.dataset.f, active.dataset.v];
    if (focusId === "pe-age") { try { caret = active.selectionStart; } catch (e) { caret = null; } }
    renderForm();
    renderResult();
    if (focusId) {
      var el = document.getElementById(focusId);
      if (el) { el.focus({ preventScroll: true }); if (caret != null) { try { el.setSelectionRange(caret, caret); } catch (e) { /* not a text box */ } } }
    }
    if (button) focusButton(button[0], button[1]);
    var has = !!st.result;
    if (has && !hadResult && root.offsetParent && window.matchMedia("(max-width: 900px)").matches) {
      out.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    }
    hadResult = has;
  }

  // Keyboard focus goes back to the button that was pressed. Continue is gone
  // by then, so focus moves to the next step as a whole. Moving it to an answer
  // would let a held Enter key choose that answer.
  function focusButton(field, value) {
    var el = [].slice.call(form.querySelectorAll("button[data-f]")).filter(function (b) {
      return b.dataset.f === field && b.dataset.v === value;
    })[0];
    if (!el && field === "scoreConfirmed") {
      var next = form.querySelector('[data-f="rv"], [data-f="subsegmental"]');
      el = next && next.closest("fieldset");
    }
    // In A and B the respiratory step goes away once it says "No compromise".
    if (!el && field === "respiratory") {
      var other = document.getElementById("pe-clotInTransit");
      el = other && other.closest("fieldset");
    }
    if (el) el.focus({ preventScroll: true });
  }

  // ---------- events ----------

  root.addEventListener("click", function (e) {
    var t = e.target.closest("button");
    if (!t || t.disabled) return;
    if (t.hasAttribute("data-pe-copy")) {
      var status = root.querySelector("[data-pe-status]");
      navigator.clipboard.writeText(st.result.summary).then(function () { status.textContent = "Note summary copied"; },
        function () { status.textContent = "Copy is blocked here. " + st.result.summary; });
      return;
    }
    if (t.hasAttribute("data-pe-reset")) { inputs = {}; hadResult = false; apply(""); root.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    if (t.dataset.f) apply(t.dataset.f, JSON.parse(t.dataset.v));
  });
  root.addEventListener("change", function (e) {
    var t = e.target;
    if (t.type === "checkbox" && t.dataset.f) apply(t.dataset.f, t.checked);
  });
  root.addEventListener("input", function (e) {
    var t = e.target;
    if (t.dataset.f !== "age") return;
    // Text like "8.5" or "-85" stays in the box and asks for an age. Dropping
    // the other characters, or cutting it short, would score a different age.
    var typed = t.value, whole = /^\s*\d{0,9}\s*$/.test(typed), digits = typed.trim();
    ageText = whole && typed === digits ? null : typed;
    apply("age", whole && digits !== "" ? parseInt(digits, 10) : null);
  });

  apply("");
  }

  window.GWPeFlow = { mount: mount };
  var page = document.querySelector("[data-pe]");
  if (page) mount(page);
})();
