/* guidewIRe guidelines lookup: bleeding risk, anticoagulant holds and
   antibiotic prophylaxis by procedure or by medication, from SIR and CIRSE.

   The data is static/periprocedural.json. Every value there is restated from a
   society guideline and carries the table it came from ("src") and whether it
   was checked against the published paper ("verified"). This file only searches
   that data and draws it. Values that aren't verified are never shown. */
(function () {
  "use strict";

  var G = typeof window !== "undefined" ? window : globalThis;
  var root = typeof document !== "undefined" ? document.querySelector("[data-peri]") : null;

  function norm(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  }

  function shown(item) { return !!(item && item.verified === true); }

  // Rank items for a query: name starts > a word starts > name contains > a search term matches.
  function search(items, q) {
    var n = norm(q);
    var list = items.filter(function (it) { return shown(it.bleeding || it); });
    if (!n) return list.slice();
    var words = n.split(" ");
    var scored = [];
    list.forEach(function (it) {
      var name = norm(it.name), hay = name + " " + norm((it.terms || []).join(" ")) + " " + norm(it["class"] || "");
      if (!words.every(function (w) { return hay.indexOf(w) >= 0; })) return;
      var s = name.indexOf(n) === 0 ? 0 : (" " + name).indexOf(" " + n) >= 0 ? 1 : name.indexOf(n) >= 0 ? 2 : 3;
      scored.push([s, it]);
    });
    scored.sort(function (a, b) { return a[0] - b[0] || a[1].name.localeCompare(b[1].name); });
    return scored.map(function (x) { return x[1]; });
  }

  function byId(items, id) {
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
    return null;
  }

  // One society's view of a procedure or drug: SIR lives at the top level of each
  // item, CIRSE under "cirse".
  function part(item, soc) {
    if (!item) return null;
    if (soc === "cirse") return item.cirse || null;
    return item.bleeding || item;
  }

  // What to do with one medication for one procedure, by one society (default SIR).
  // For a procedure the society doesn't classify, both categories come back so the
  // reader can pick.
  function guidance(data, procId, drugId, soc) {
    var p = byId(data.procedures, procId), d = byId(data.drugs, drugId);
    if (!p || !d || !shown(p.bleeding) || !shown(d)) return null;
    var pb = soc === "cirse" ? p.cirse : p.bleeding, dd = soc === "cirse" ? d.cirse : d;
    if (!shown(pb) || !shown(dd)) return null;
    var levels = pb.risk === "low" || pb.risk === "high" ? [pb.risk] : ["low", "high"];
    return levels.map(function (lvl) {
      return { risk: lvl, hold: dd[lvl].hold, restart: dd[lvl].restart, reversal: dd.reversal || "", note: dd.note || "" };
    });
  }

  /* Several lab thresholds on one line, each named. Only the first letter is
     lowered, so units such as x10^9/L keep their capitals. */
  function labLine(pairs) {
    return pairs.map(function (p) { return p[0] + ": " + p[1].charAt(0).toLowerCase() + p[1].slice(1); }).join(" ");
  }

  /* A range such as 2.0-3.0 must not wrap at its hyphen: half a range misreads. Takes escaped text. */
  function keepRanges(html) {
    return html.replace(/\d+(?:\.\d+)?-\d+(?:\.\d+)?/g, '<span class="nb">$&</span>');
  }

  G.GWPeri = { norm: norm, search: search, byId: byId, guidance: guidance, part: part, labLine: labLine, keepRanges: keepRanges };

  if (!root) return;

  var DATA = null;
  var state = { mode: "proc", q: "", id: null, drug: "" };
  var el = function (sel) { return root.querySelector(sel); };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function source(src) {
    if (!src) return "";
    var s = DATA.sources[src.doc];
    if (!s) return "";
    return '<p class="peri-src">Source: <a href="https://doi.org/' + esc(s.doi) + '" target="_blank" rel="noopener">' +
      esc(s.short) + "</a>, " + esc(src.loc) + ". " + esc(s.cite) + ".</p>";
  }

  function txt(s) { return keepRanges(esc(s)); }

  function row(label, text) {
    return text ? '<div class="peri-row"><dt>' + esc(label) + "</dt><dd>" + txt(text) + "</dd></div>" : "";
  }

  var ROUTINE = {
    "yes": ["Recommended", "pos"], "no": ["Not routinely", "neutral"], "conditional": ["In some patients", "warn"],
    "no-consensus": ["No consensus", "warn"], "not-addressed": ["Not addressed", "neutral"]
  };

  function soc(name) { return '<p class="peri-soc">' + esc(name) + "</p>"; }

  function cirseBleeding(p) {
    var c = p.cirse, C = DATA.cirse;
    if (!shown(c) || !shown(C)) return "";
    var r = C.risk[c.risk] || C.risk.unclassified;
    var lv = function (k) { var x = C.risk[k]; return labLine([["INR", x.inr], ["Platelets", x.platelets], ["Hb", x.hb]]); };
    var body = c.risk === "unclassified" ?
      row("If low risk", lv("low")) + row("If moderate or high", lv("high")) :
      row("INR", r.inr) + row("Platelets", r.platelets) + row("Hb", r.hb);
    return '<div class="peri-col">' + soc("CIRSE 2021") +
      '<p><span class="peri-badge" data-risk="' + esc(c.risk) + '">' + esc(r.label) + "</span></p>" +
      '<dl class="peri-dl">' + row("Labs", C.screening) + body + "</dl>" +
      (c.note ? '<p class="peri-note">' + txt(c.note) + "</p>" : "") + source(c.src) + source(C.screeningSrc) + "</div>";
  }

  function bleedingCard(p) {
    var b = p.bleeding, r = DATA.risk[b.risk] || DATA.risk.unclassified;
    var body = '<dl class="peri-dl">' + row("Labs", r.screening) + row("INR", r.inr) + row("Platelets", r.platelets) + "</dl>";
    if (b.risk === "unclassified") {
      body = '<dl class="peri-dl">' +
        row("If low risk", labLine([["INR", DATA.risk.low.inr], ["Platelets", DATA.risk.low.platelets]])) +
        row("If high risk", labLine([["INR", DATA.risk.high.inr], ["Platelets", DATA.risk.high.platelets]])) + "</dl>";
    }
    var lv = DATA.liver;
    var liver = shown(lv) ? '<details class="peri-more"><summary>Chronic liver disease thresholds</summary><dl class="peri-dl">' +
      row("Low risk", "INR: " + lv.low.inr + " Platelets: " + lv.low.platelets + " Fibrinogen: " + lv.low.fibrinogen) +
      row("High risk", "INR: " + lv.high.inr + " Platelets: " + lv.high.platelets + " Fibrinogen: " + lv.high.fibrinogen) +
      "</dl><p class=\"muted peri-note\">" + txt(lv.note) + "</p>" + source(lv.src) + "</details>" : "";
    return '<section class="peri-card"><h3>Bleeding risk</h3><div class="peri-two">' +
      '<div class="peri-col">' + soc("SIR 2019") + '<p><span class="peri-badge" data-risk="' + esc(b.risk) + '">' + esc(r.label) + "</span></p>" +
      body + (b.note ? '<p class="peri-note">' + txt(b.note) + "</p>" : "") + liver + source(b.src) + "</div>" +
      cirseBleeding(p) + "</div></section>";
  }

  function drugOptions() {
    var groups = {}, order = [];
    DATA.drugs.filter(shown).forEach(function (d) {
      var g = d["class"].split(" (")[0];
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(d);
    });
    return '<option value="">Choose a medication</option>' + order.map(function (g) {
      return '<optgroup label="' + esc(g) + '">' + groups[g].map(function (d) {
        return '<option value="' + esc(d.id) + '"' + (state.drug === d.id ? " selected" : "") + ">" + esc(d.name) +
          (d.terms.length ? " (" + esc(d.terms.slice(0, 2).join(", ")) + ")" : "") + "</option>";
      }).join("") + "</optgroup>";
    }).join("");
  }

  function holds(g) {
    return g.map(function (x) {
      var lbl = x.risk === "low" ? "low" : "high";
      return '<dl class="peri-dl">' + (g.length > 1 ? '<div class="peri-row"><dt></dt><dd class="peri-sub">If ' + lbl + " bleeding risk</dd></div>" : "") +
        row("Before", x.hold) + row("Restart", x.restart) + "</dl>";
    }).join("");
  }

  function drugAnswer(p) {
    if (!state.drug) return "";
    var g = guidance(DATA, p.id, state.drug), d = byId(DATA.drugs, state.drug);
    if (!g) return "";
    var sir = '<div class="peri-col">' + soc("SIR 2019") + holds(g) +
      (d.reversal ? '<p class="peri-note">Reversal: ' + txt(d.reversal) + "</p>" : "") +
      (d.note ? '<p class="peri-note">' + txt(d.note) + "</p>" : "") + source(d.src) + "</div>";
    var cg = guidance(DATA, p.id, state.drug, "cirse"), c = d.cirse;
    var cirse = '<div class="peri-col">' + soc("CIRSE 2021") + (cg ? holds(cg) +
      (c.reversal ? '<p class="peri-note">Reversal: ' + txt(c.reversal) + "</p>" : "") +
      (c.note ? '<p class="peri-note">' + txt(c.note) + "</p>" : "") + source(c.src) + source(c.reversalSrc) :
      '<p class="peri-note">' + txt(DATA.cirse.noDrug) + "</p>") + "</div>";
    return '<div class="peri-two">' + sir + cirse + "</div>";
  }

  function drugCard(p) {
    return '<section class="peri-card"><h3>Blood thinners</h3>' +
      '<label class="peri-label" for="peri-drug">Is the patient taking one?</label>' +
      '<select id="peri-drug" class="calc-input" data-peri-drug>' + drugOptions() + "</select>" +
      '<div data-peri-drug-out aria-live="polite">' + drugAnswer(p) + "</div></section>";
  }

  function abxCard(p) {
    var a = p.antibiotics;
    if (!shown(a)) return "";
    var r = ROUTINE[a.routine] || ["", "neutral"];
    var list = a.other && a.other.length ? '<ul class="peri-list">' + a.other.map(function (o) { return "<li>" + txt(o) + "</li>"; }).join("") + "</ul>" : "";
    return '<section class="peri-card"><h3>Antibiotic prophylaxis <span class="peri-badge" data-tone="' + r[1] + '">' + esc(r[0]) + "</span></h3>" +
      '<p class="peri-lead">' + txt(a.summary) + "</p>" +
      (a.first ? '<dl class="peri-dl">' + row("First choice", a.first) + "</dl>" : "") +
      (list ? '<p class="peri-label">' + (a.first ? "Other options" : "Options") + "</p>" + list : "") +
      (a.allergy ? '<p class="peri-note">' + txt(a.allergy) + "</p>" : "") +
      (a.note ? '<p class="peri-note">' + txt(a.note) + "</p>" : "") + source(a.src) + "</section>";
  }

  function procDetail(p) {
    return '<h2 class="peri-title">' + esc(p.name) + "</h2>" + bleedingCard(p) + drugCard(p) + abxCard(p);
  }

  function drugDetail(d) {
    var col = function (x, labels, lvl) {
      return '<div class="peri-col"><p><span class="peri-badge" data-risk="' + lvl + '">' + esc(labels[lvl].label) + "</span></p>" +
        '<dl class="peri-dl">' + row("Before", x[lvl].hold) + row("Restart", x[lvl].restart) + "</dl></div>";
    };
    var c = d.cirse;
    var sir = '<section class="peri-card"><h3>SIR 2019</h3><div class="peri-two">' + col(d, DATA.risk, "low") + col(d, DATA.risk, "high") + "</div>" +
      (d.reversal ? '<p class="peri-note">Reversal: ' + txt(d.reversal) + "</p>" : "") +
      (d.note ? '<p class="peri-note">' + txt(d.note) + "</p>" : "") + source(d.src) + "</section>";
    var cirse = '<section class="peri-card"><h3>CIRSE 2021</h3>' + (shown(c) ?
      '<div class="peri-two">' + col(c, DATA.cirse.risk, "low") + col(c, DATA.cirse.risk, "high") + "</div>" +
      (c.reversal ? '<p class="peri-note">Reversal: ' + txt(c.reversal) + "</p>" : "") +
      (c.note ? '<p class="peri-note">' + txt(c.note) + "</p>" : "") + source(c.src) + source(c.reversalSrc) :
      '<p class="peri-note">' + txt(DATA.cirse.noDrug) + "</p>") + "</section>";
    return '<h2 class="peri-title">' + esc(d.name) + '</h2><p class="muted">' + esc(d["class"]) +
      (d.terms.length ? " · " + esc(d.terms.join(", ")) : "") + "</p>" + sir + cirse +
      '<p class="peri-note">Pick a procedure to see its bleeding risk category.</p>';
  }

  function items() { return state.mode === "proc" ? DATA.procedures : DATA.drugs; }

  function drawList() {
    var found = search(items(), state.q);
    var group = function (it) { return state.mode === "proc" ? it.bleeding.risk : it["class"].split(" (")[0]; };
    var html = "", last = null;
    found.forEach(function (it) {
      var g = group(it);
      if (g !== last && !state.q) {
        html += '<p class="peri-group">' + esc(state.mode === "proc" ? (DATA.risk[g] || {}).label || g : g) + "</p>";
        last = g;
      }
      html += '<button type="button" class="peri-item" data-id="' + esc(it.id) + '"' + (it.id === state.id ? ' aria-current="true"' : "") + ">" + esc(it.name) + "</button>";
    });
    el("[data-peri-list]").innerHTML = html || '<p class="empty">Nothing matches. Try another word.</p>';
  }

  function drawDetail() {
    var it = state.id ? byId(items(), state.id) : null;
    el("[data-peri-detail]").innerHTML = it ? (state.mode === "proc" ? procDetail(it) : drugDetail(it)) :
      '<p class="muted peri-empty">' + (state.mode === "proc" ? "Pick a procedure to see its bleeding risk, blood thinner holds and antibiotics." : "Pick a medication to see when to hold and restart it.") + "</p>";
  }

  function syncUrl() {
    var q = state.id ? "?" + (state.mode === "proc" ? "p" : "d") + "=" + encodeURIComponent(state.id) + (state.mode === "proc" && state.drug ? "&d=" + encodeURIComponent(state.drug) : "") : "";
    history.replaceState(null, "", location.pathname + q);
  }

  function setMode(mode) {
    state.mode = mode; state.id = null; state.q = "";
    el("[data-peri-search]").value = "";
    el("[data-peri-search]").placeholder = mode === "proc" ? "Search procedures, e.g. TIPS, port, biopsy" : "Search medications, e.g. Eliquis, heparin";
    root.querySelectorAll("[data-peri-mode]").forEach(function (b) { b.setAttribute("aria-selected", String(b.getAttribute("data-peri-mode") === mode)); });
    drawList(); drawDetail(); syncUrl();
  }

  function start(data) {
    DATA = data;
    var params = new URLSearchParams(location.search);
    root.querySelectorAll("[data-peri-mode]").forEach(function (b) {
      b.addEventListener("click", function () { setMode(b.getAttribute("data-peri-mode")); });
    });
    el("[data-peri-search]").addEventListener("input", function (ev) { state.q = ev.target.value; drawList(); });
    el("[data-peri-list]").addEventListener("click", function (ev) {
      var b = ev.target.closest(".peri-item");
      if (!b) return;
      state.id = b.getAttribute("data-id");
      drawList(); drawDetail(); syncUrl();
      if (window.matchMedia("(max-width: 900px)").matches) el("[data-peri-detail]").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    el("[data-peri-detail]").addEventListener("change", function (ev) {
      if (!ev.target.matches("[data-peri-drug]")) return;
      state.drug = ev.target.value;
      el("[data-peri-drug-out]").innerHTML = drugAnswer(byId(DATA.procedures, state.id));
      syncUrl();
    });
    var p = params.get("p"), d = params.get("d");
    if (p && byId(DATA.procedures, p)) { setMode("proc"); state.id = p; if (d && byId(DATA.drugs, d)) state.drug = d; }
    else if (d && byId(DATA.drugs, d)) { setMode("drug"); state.id = d; }
    else setMode("proc");
    drawList(); drawDetail(); syncUrl();
  }

  fetch(root.getAttribute("data-peri")).then(function (r) { return r.json(); }).then(start).catch(function () {
    el("[data-peri-detail]").innerHTML = '<p class="empty">The guidance didn\'t load. Refresh the page to try again.</p>';
  });
})();
