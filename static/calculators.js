/* guidewIRe calculators for the web.

   The page asks for the inputs in calculators.json and scores them with
   calculator_engine.js. Both come from the app (IR-Essentials) through
   sync_from_app.py: calculators.json is read from lib/pages/calculators_page.dart
   and lib/utils/calculator_engine.dart, and calculator_engine.js is that same
   CalculatorEngine compiled to JavaScript with dart2js. So the site shows the
   numbers and wording the app shows, and a change to a calculator lands here
   by running the sync. This file only draws the form and the results. */
(function () {
  "use strict";

  var root = typeof document !== "undefined" ? document.querySelector("[data-calculators]") : null;
  var DATA = null;
  var state = { cat: 0, selected: {}, values: {}, pe: false };

  // The 2026 AHA/ACC PE clinical category is a step-by-step flow, not a
  // shared-input score, so picking it swaps the form for the flow
  // (pe_category.js, the app's PeCategoryEngine compiled to JavaScript).
  var PE_CATEGORY = "Pulmonary", PE_NAME = "PE Clinical Category", peMounted = false;

  // Sources shown under each result.
  var SRC = {
    "MELD": "Kamath et al., Hepatology 2001; OPTN creatinine cap 4.0 and dialysis rule. Mortality bands: Wiesner et al., Gastroenterology 2003.",
    "MELD-Na": "OPTN/UNOS MELD-Na (2016): sodium term applied only when MELD > 11; Na bounded 125–137. Mortality bands: Wiesner et al., Gastroenterology 2003.",
    "MELD-3": "Kim et al., Gastroenterology 2021 (MELD 3.0). Bounds: bilirubin, INR, creatinine ≥1.0; creatinine ≤3.0 (3.0 on dialysis, per OPTN); Na 125–137; albumin 1.5–3.5. Score range 6–40 as used by OPTN.",
    "Child-Pugh": "Pugh et al., Br J Surg 1973.",
    "Milan Criteria": "Mazzaferro et al., N Engl J Med 1996.",
    "BCLC": "BCLC 2022 (Reig et al., J Hepatol 2022): a single tumor of any size is at least Stage A; ECOG 1-2 is Stage C.",
    "SAAG": "Runyon et al., Ann Intern Med 1992.",
    "VCSS": "Revised Venous Clinical Severity Score (Vasquez et al., J Vasc Surg 2010).",
    "Villalta Score": "Villalta et al., Haemostasis 1994; ISTH definition of PTS (Kahn et al. 2009).",
    "Wells' Criteria PE": "Wells et al., Thromb Haemost 2000 (three-tier and two-tier models).",
    "BOVA Score": "Bova et al., Eur Respir J 2014.",
    "PESI": "Aujesky et al., Am J Respir Crit Care Med 2005.",
    "sPESI": "Jiménez et al., Arch Intern Med 2010.",
    "WIfI Classification": "SVS WIfI classification (Mills et al., J Vasc Surg 2014), clinical stages cross-checked against MDCalc. Wound grade is the higher of the ulcer and gangrene grades.",
    "CHA₂DS₂-VASc": "Lip et al., Chest 2010; annual risks from Friberg et al., Eur Heart J 2012.",
    "WOMAC": "Bellamy et al., J Rheumatol 1988 (Likert 3.1, 0–4 per item).",
    "KOOS": "Roos et al., J Orthop Sports Phys Ther 1998. KOOS₅ = mean of the five subscales.",
    "IPSS": "Barry et al., J Urol 1992 (AUA Symptom Index / IPSS)."
  };

  var ISCHEMIA_KEY = { "ABI": "wifi_abi", "Ankle Systolic Pressure": "wifi_ankle_pressure", "Toe Pressure": "wifi_toe_pressure" };
  function blank(v) { return v === undefined || v === null || v === ""; }
  // The ischemia inputs the chosen WIfI method doesn't use (all three until one is chosen).
  function wifiHidden(k) {
    if (["wifi_abi", "wifi_ankle_pressure", "wifi_toe_pressure"].indexOf(k) < 0) return false;
    return ISCHEMIA_KEY[state.values.wifi_ischemia_method] !== k;
  }

  // Score one calculator with the app's engine. Returns {score, details, text},
  // or {need: [keys]} when required inputs are still blank.
  function score(name) {
    var engine = (typeof window !== "undefined" ? window : globalThis).GWEngine;
    var r = JSON.parse(engine(name, JSON.stringify(state.values)));
    if (r.ok) return { score: r.score === null ? undefined : r.score, details: r.details || "", text: r.text || "" };
    var req = DATA ? DATA.required[name] || [] : [];
    return { need: req.filter(function (k) { return blank(state.values[k]) && !wifiHidden(k); }) };
  }

  // Test hook: run one calculator on a set of input values, outside the page.
  // setData(calculators.json) lets results list the inputs still needed.
  (typeof window !== "undefined" ? window : globalThis).GWCalculators = {
    names: Object.keys(SRC),
    setData: function (d) { DATA = d; },
    run: function (name, values) { state.values = values || {}; return score(name); }
  };

  if (!root) return;

  // ---------- rendering ----------
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function cat() { return DATA.categories[state.cat]; }
  function fieldDef(k) { return (DATA.fields[cat().name] || []).filter(function (f) { return f.key === k; })[0]; }
  function selectedList() { return cat().calculators.filter(function (c) { return state.selected[c]; }); }
  function inputsFor(calcs, which) {
    var set = {};
    calcs.forEach(function (c) { ((which === "opt" ? DATA.optional : DATA.required)[c] || []).forEach(function (k) { set[k] = true; }); });
    return set;
  }
  function usedBy(k) {
    return selectedList().filter(function (c) {
      return (DATA.required[c] || []).indexOf(k) >= 0 || (DATA.optional[c] || []).indexOf(k) >= 0;
    });
  }
  function renderField(f) {
    var v = state.values[f.key], id = "f-" + f.key, html = "";
    var info = f.infoText ? '<details class="calc-info"><summary>About this</summary><p>' + esc(f.infoText).replace(/\n/g, "<br>") + "</p></details>" : "";
    if (f.type === "number") {
      html = '<input class="calc-input" id="' + id + '" type="number" inputmode="decimal" step="any" placeholder="Enter value" data-key="' + f.key + '" value="' + (v == null ? "" : esc(v)) + '">';
    } else if (f.type === "yesNo") {
      html = '<div class="yesno" role="group" aria-label="' + esc(f.label) + '">' +
        '<button type="button" data-key="' + f.key + '" data-bool="true" aria-pressed="' + (v === true) + '">Yes</button>' +
        '<button type="button" data-key="' + f.key + '" data-bool="false" aria-pressed="' + (v === false) + '">No</button></div>';
    } else {
      html = '<select class="calc-input" id="' + id + '" data-key="' + f.key + '"><option value="">Select</option>' +
        f.options.map(function (o) { return '<option' + (v === o ? " selected" : "") + ">" + esc(o) + "</option>"; }).join("") + "</select>";
    }
    var users = usedBy(f.key);
    return '<div class="calc-field"><label for="' + id + '">' + esc(f.label) + "</label>" + html + info +
      (users.length > 1 ? '<span class="used-by">Used by: ' + users.map(esc).join(", ") + "</span>" : "") + "</div>";
  }

  function renderFields() {
    var calcs = selectedList(), host = root.querySelector("[data-calc-fields]");
    if (!calcs.length) { host.innerHTML = '<p class="calc-empty">Select one or more calculators above. Inputs they share are asked once.</p>'; return; }
    var req = inputsFor(calcs, "req"), opt = inputsFor(calcs, "opt");
    var all = (DATA.fields[cat().name] || []).filter(function (f) { return (req[f.key] || opt[f.key]) && !wifiHidden(f.key); });
    function group(list) {
      var sections = {}, order = [];
      list.forEach(function (f) { var s = f.section || ""; if (!(s in sections)) { sections[s] = []; order.push(s); } sections[s].push(f); });
      order.sort(function (a, b) { return a === "" ? -1 : b === "" ? 1 : a.localeCompare(b); });
      return order.map(function (s) {
        return (s ? '<h3 class="calc-section">' + esc(s) + "</h3>" : "") + '<div class="calc-grid">' + sections[s].map(renderField).join("") + "</div>";
      }).join("");
    }
    var reqF = all.filter(function (f) { return req[f.key]; }), optF = all.filter(function (f) { return !req[f.key] && opt[f.key]; });
    host.innerHTML = group(reqF) + (optF.length ? '<details class="calc-optional"><summary>Optional inputs</summary>' + group(optF) + "</details>" : "");
  }

  function renderResults() {
    var calcs = selectedList(), host = root.querySelector("[data-calc-results]");
    if (!calcs.length) { host.innerHTML = ""; return; }
    host.innerHTML = calcs.map(function (name) {
      var r = score(name), body;
      if (r.need) {
        var labels = r.need.map(function (k) { var f = fieldDef(k); return f ? f.label : k; });
        body = '<p class="calc-need">' + (labels.length ? "Still needed: " + labels.slice(0, 6).map(esc).join(", ") +
               (labels.length > 6 ? " and " + (labels.length - 6) + " more" : "") + "." : "Check the values entered.") + "</p>";
      } else {
        body = (r.score !== undefined ? '<div class="calc-score">' + esc(r.score) + "</div>" : "") +
               '<div class="calc-detail">' + esc(r.details || "") + "</div>" +
               '<p class="calc-text">' + esc(r.text || "").replace(/\n/g, "<br>") + "</p>";
      }
      return '<article class="calc-result' + (r.need ? " pending" : "") + '" style="--c:' + cat().color + '"><h3>' + esc(name) + "</h3>" + body +
             '<p class="calc-src">' + esc(SRC[name] || "") + "</p></article>";
    }).join("");
  }

  function render() {
    var c = cat();
    root.querySelectorAll("[data-cat-tab]").forEach(function (b, i) { b.setAttribute("aria-selected", i === state.cat ? "true" : "false"); });
    root.querySelector("[data-calc-picks]").innerHTML = c.calculators.map(function (n) {
      return '<button type="button" class="calc-pick" data-pick="' + esc(n) + '" aria-pressed="' + (!state.pe && !!state.selected[n]) + '" style="--c:' + c.color + '">' + esc(n) + "</button>";
    }).join("") + (c.name === PE_CATEGORY ? '<button type="button" class="calc-pick calc-pick-pe" data-pe-pick aria-pressed="' + state.pe +
      '" style="--c:' + c.color + '">' + PE_NAME + ' <em>New</em></button>' : "");
    root.querySelector(".calc-layout").hidden = state.pe;
    var host = root.querySelector("[data-pe-host]");
    if (host) {
      host.hidden = !state.pe;
      if (state.pe && !peMounted && window.GWPeFlow) { window.GWPeFlow.mount(host); peMounted = true; }
    }
    renderFields(); renderResults();
  }

  // Counts which calculator is opened, never what is entered or the score.
  function trackOpen(name) {
    if (typeof window.gtag === "function") window.gtag("event", "calculator_open", { calculator: name });
  }

  function start(data) {
    DATA = data;
    var tabs = root.querySelector("[data-calc-tabs]");
    tabs.innerHTML = DATA.categories.map(function (c, i) {
      return '<button type="button" role="tab" data-cat-tab="' + i + '" style="--c:' + c.color + '">' + esc(c.name) + "</button>";
    }).join("");
    var params = new URLSearchParams(location.search), want = params.get("calc");
    DATA.categories.forEach(function (c, i) { if (want && c.calculators.indexOf(want) >= 0) { state.cat = i; state.selected[want] = true; trackOpen(want); } });
    if (!want) { var ci = parseInt(params.get("group"), 10); if (ci >= 0 && ci < DATA.categories.length) state.cat = ci; }

    function openPe(scroll) {
      if (!state.pe) trackOpen("PE category");
      DATA.categories.forEach(function (c, i) { if (c.name === PE_CATEGORY) state.cat = i; });
      state.pe = true; state.selected = {};
      render();
      var pick = root.querySelector("[data-pe-pick]");
      if (scroll) root.querySelector("[data-calc-tabs]").scrollIntoView({ behavior: "smooth", block: "start" });
      pick.classList.remove("flash"); void pick.offsetWidth; pick.classList.add("flash");
    }
    if (params.get("calc") === "pe-category") openPe(false);

    root.addEventListener("click", function (e) {
      var card = e.target.closest("[data-pe-open]");
      if (card) { e.preventDefault(); history.replaceState(null, "", "?calc=pe-category"); openPe(true); return; }
      var t = e.target.closest("button"); if (!t) return;
      if (t.dataset.catTab !== undefined) { state.cat = +t.dataset.catTab; state.selected = {}; state.pe = false; render(); }
      else if (t.hasAttribute("data-pe-pick")) { state.pe = !state.pe; state.selected = {}; if (state.pe) trackOpen("PE category"); render(); }
      else if (t.dataset.pick) { state.pe = false; state.selected[t.dataset.pick] = !state.selected[t.dataset.pick]; if (state.selected[t.dataset.pick]) trackOpen(t.dataset.pick); render(); }
      else if (t.dataset.bool) { var k = t.dataset.key, v = t.dataset.bool === "true"; state.values[k] = state.values[k] === v ? null : v; renderFields(); renderResults(); }
      else if (t.hasAttribute("data-calc-clear")) { state.values = {}; renderFields(); renderResults(); }
    });
    root.addEventListener("input", function (e) {
      var k = e.target.dataset && e.target.dataset.key; if (!k) return;
      state.values[k] = e.target.value;
      if (k === "wifi_ischemia_method") renderFields();
      renderResults();
    });
    render();
  }

  fetch(root.getAttribute("data-calculators")).then(function (r) { return r.json(); }).then(start).catch(function () {
    root.querySelector("[data-calc-fields]").innerHTML = '<p class="calc-empty">The calculators could not load. Please refresh the page.</p>';
  });
})();
