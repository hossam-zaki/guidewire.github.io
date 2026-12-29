// Site-wide search: the Search button in the header, or ⌘K / Ctrl+K / "/" anywhere.
// Self-contained (its own styles) so it also works on IR Stepwise, which doesn't load style.css or site.js.
// The index is /assets/search.json, written by build.py (write_search_index).
(function () {
  "use strict";
  var base = (document.currentScript && document.currentScript.src.split("/assets/")[0].replace(location.origin, "")) || "";
  var index = null, loading = null, results = [], active = 0, lastFocus = null;

  var css = "" +
    ".search-btn{display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 10px 0 12px;margin-left:8px;border:1px solid #333;border-radius:999px;background:#141414;color:#9e9e9e;font:inherit;font-size:14px;cursor:pointer;flex:none}" +
    ".search-btn:hover{color:#fff;border-color:#4a4a4a}" +
    ".search-btn kbd{font:600 11px/1 ui-sans-serif,system-ui,-apple-system,sans-serif;padding:4px 6px;border-radius:6px;background:#262626;color:#bdbdbd}" +
    "@media (max-width:900px){.search-btn{margin-left:auto;padding:0;width:38px;justify-content:center}.search-btn-label,.search-btn kbd{display:none}}" +
    ".gw-search{position:fixed;inset:0;z-index:1000;display:flex;align-items:flex-start;justify-content:center;padding:12vh 16px 16px;background:rgba(0,0,0,.6);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}" +
    ".gw-search[hidden]{display:none}" +
    ".gw-search-panel{width:100%;max-width:640px;max-height:70vh;display:flex;flex-direction:column;background:#1c1c1c;border:1px solid #333;border-radius:16px;box-shadow:0 24px 80px rgba(0,0,0,.6);overflow:hidden;font-family:inherit}" +
    ".gw-search-row{display:flex;align-items:center;gap:10px;padding:0 16px;border-bottom:1px solid #2c2c2c;color:#9e9e9e}" +
    ".gw-search-row input{flex:1;min-width:0;height:56px;border:0;outline:0;background:transparent;color:#fff;font:inherit;font-size:17px}" +
    ".gw-search-row kbd{font:600 11px/1 ui-sans-serif,system-ui,sans-serif;padding:4px 6px;border-radius:6px;background:#2c2c2c;color:#bdbdbd}" +
    ".gw-search-list{list-style:none;margin:0;padding:6px;overflow:auto}" +
    ".gw-search-list a{display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:10px 12px;border-radius:10px;color:#fff;text-decoration:none}" +
    ".gw-search-list a .t{font-weight:600;font-size:15px}" +
    ".gw-search-list a .k{grid-row:1/3;grid-column:2;align-self:center;font-size:12px;color:#9e9e9e;padding:3px 8px;border-radius:999px;background:#262626;white-space:nowrap}" +
    ".gw-search-list a .d{font-size:13px;color:#9e9e9e;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    ".gw-search-list a[aria-selected=true]{background:#2c2c2c}" +
    ".gw-search-list mark{background:none;color:#7cc4bf}" +
    ".gw-search-list .why{color:#bdbdbd;font-weight:600}" +
    ".gw-search-empty{padding:22px 18px;color:#9e9e9e;font-size:14px}" +
    ".gw-search-foot{display:flex;gap:16px;padding:10px 16px;border-top:1px solid #2c2c2c;color:#7a7a7a;font-size:12px}";
  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  var wrap = document.createElement("div");
  wrap.className = "gw-search";
  wrap.hidden = true;
  wrap.innerHTML =
    '<div class="gw-search-panel" role="dialog" aria-modal="true" aria-label="Search guidewIRe">' +
    '<div class="gw-search-row"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.75" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m13 13 4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
    '<input type="search" placeholder="Search guides, conditions, devices, papers, calculators" aria-label="Search" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="gw-search-list" aria-autocomplete="list"><kbd>esc</kbd></div>' +
    '<ul class="gw-search-list" id="gw-search-list" role="listbox"></ul>' +
    '<div class="gw-search-foot"><span>↑↓ to move</span><span>↵ to open</span><span>esc to close</span></div></div>';
  document.body.appendChild(wrap);
  var input = wrap.querySelector("input"), list = wrap.querySelector("ul");

  // Word matching, equivalents (bleed = hemorrhage) and highlighting live in match.js, shared with site.js.
  var M = window.GWMatch;
  var esc = M.esc, norm = M.norm;

  function load() {
    if (!loading) {
      loading = fetch(base + "/assets/search.json").then(function (r) { return r.json(); }).then(function (data) {
        index = data.map(function (x) {
          return Object.assign({ nt: norm(x.t), ns: norm(x.t + " " + x.d + " " + x.s + " " + (x.a || []).join(" ")),
                                 ni: norm((x.i || []).join(" \n ")) }, x);
        });
      }).catch(function () { index = []; });
    }
    return loading;
  }

  // words: one list of equivalent spellings per typed word (GWMatch.parse). A guide's indications
  // count as much as its summary, so "hemoptysis" finds the guide that treats it.
  function score(x, words) {
    var total = 0;
    for (var i = 0; i < words.length; i++) {
      var w = words[i], at = M.find(x.nt, w);
      if (at === 0) total += 12;
      else if (at > 0) total += x.nt.charAt(at - 1) === " " ? 9 : 5;
      else if (M.find(x.ns, w) >= 0 || M.find(x.ni, w) >= 0) total += 2;
      else return null;
    }
    return total + (x.k === "Guide" ? 2 : 0) - x.t.length / 100;
  }

  // Why a guide matched, when its name alone doesn't explain it: the indication holding the most
  // query words, else its other names that matched (TACE, ascites). Null when the name explains it.
  function why(x, words) {
    if (x.k !== "Guide" || M.all(x.nt, words)) return null;
    var hit = M.bestLine(x.i, words);
    if (hit) return { label: "Indication", text: M.snippet(hit.line, words, 96) };
    var names = (x.a || []).filter(function (t) { var n = norm(t); return words.some(function (w) { return M.find(n, w) >= 0; }); });
    return names.length ? { label: "Related term", text: names.join(", ") } : null;
  }

  function draw() {
    var words = M.parse(input.value);
    if (!index) { list.innerHTML = '<li class="gw-search-empty">Loading…</li>'; return; }
    if (!words.length) {
      results = index.filter(function (x) { return x.k === "Guide"; }).slice(0, 8);
    } else {
      var found = index.map(function (x) { return [score(x, words), x]; })
        .filter(function (p) { return p[0] !== null; })
        .sort(function (a, b) { return b[0] - a[0]; })
        .map(function (p) { return p[1]; });
      // The site's own pages first, then papers, whose long titles would otherwise outrank the guides.
      var isPaper = function (x) { return / paper$/.test(x.k); };
      results = found.filter(function (x) { return !isPaper(x); }).slice(0, 12).concat(found.filter(isPaper).slice(0, 12));
    }
    active = 0;
    if (!results.length) {
      list.innerHTML = '<li class="gw-search-empty">Nothing found for “' + esc(input.value.trim()) + '”.</li>';
      return;
    }
    list.innerHTML = results.map(function (x, i) {
      var w = why(x, words);
      var d = w ? '<span class="d"><span class="why">' + esc(w.label) + ":</span> " + M.mark(w.text, words) + "</span>"
        : '<span class="d">' + esc(x.d || "") + "</span>";
      return '<li><a id="gw-r' + i + '" role="option" href="' + esc(base + x.u) + '" aria-selected="' + (i === 0) + '">' +
        '<span class="t">' + M.mark(x.t, words) + '</span><span class="k">' + esc(x.k) + '</span>' + d + "</a></li>";
    }).join("");
    input.setAttribute("aria-activedescendant", "gw-r0");
  }

  function move(d) {
    if (!results.length) return;
    var links = list.querySelectorAll("a");
    links[active].setAttribute("aria-selected", "false");
    active = (active + d + results.length) % results.length;
    links[active].setAttribute("aria-selected", "true");
    links[active].scrollIntoView({ block: "nearest" });
    input.setAttribute("aria-activedescendant", "gw-r" + active);
  }

  function open() {
    if (!wrap.hidden) return;
    lastFocus = document.activeElement;
    wrap.hidden = false;
    document.documentElement.style.overflow = "hidden";
    input.value = "";
    draw();
    input.focus();
    load().then(draw);
    if (typeof window.gtag === "function") window.gtag("event", "search_open");
  }

  function close() {
    wrap.hidden = true;
    document.documentElement.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  input.addEventListener("input", draw);
  input.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter" && results[active]) { e.preventDefault(); go(base + results[active].u); }
  });
  // A paper on the page already open only changes the hash: close the search and jump to it.
  function go(url) {
    var u = new URL(url, location.href);
    if (u.hash && u.pathname === location.pathname && u.search === location.search) {
      close();
      if (u.hash === location.hash) window.dispatchEvent(new Event("hashchange"));
      else location.hash = u.hash;
    } else location.href = u.href;
  }
  list.addEventListener("click", function (e) {
    var a = e.target.closest("a");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(a.href);
  });
  wrap.addEventListener("mousedown", function (e) { if (e.target === wrap) close(); });
  list.addEventListener("mousemove", function (e) {
    var a = e.target.closest("a");
    if (!a) return;
    var i = Array.prototype.indexOf.call(list.querySelectorAll("a"), a);
    if (i !== active) move(i - active);
  });
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-search-open]")) { e.preventDefault(); open(); }
  });
  document.addEventListener("keydown", function (e) {
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) { e.preventDefault(); wrap.hidden ? open() : close(); }
    else if (e.key === "/" && !typing && wrap.hidden) { e.preventDefault(); open(); }
    else if (e.key === "Escape" && !wrap.hidden) { e.preventDefault(); close(); }
  });

  // Show Ctrl K instead of ⌘K off Apple devices.
  if (!/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) {
    document.querySelectorAll(".search-btn kbd").forEach(function (k) { k.textContent = "Ctrl K"; });
  }
})();
