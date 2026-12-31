// Your guides: save a guide and pick up where you left off.
//
// On a guide page, the Save button keeps the guide in a list, and reading a guide records it as
// recently read along with the section the reader reached. The Articles page and the home page
// show both lists under "Your guides", with a link straight back to that section.
//
// Everything stays in this browser's localStorage ("gw-guides"). Nothing is sent anywhere, and a
// browser that blocks storage simply never shows the button or the panel.
//
// The pure functions are on window.GWGuides so tests/saved.test.js can check them without a page.
(function () {
  "use strict";
  var KEY = "gw-guides";
  var MAX_SAVED = 1000, MAX_RECENT = 12, SHOW_RECENT = 6;  // MAX_SAVED only guards against junk data
  var SECTIONS = {
    overview: "Overview", workup: "Pre-procedural workup", equipment: "Equipment", technique: "Technique",
    post: "Post-procedural care", figures: "Figures", videos: "Videos", references: "References"
  };
  var SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
  var COLOR = /^#[0-9a-fA-F]{3,8}$/;
  var DAY = 86400000;
  var JUMP = 1200;  // ms a section link may take to glide there
  var BACK_PAUSE = 1500;  // ms at an earlier section before it becomes the reader's place

  // Text or a number as text, anything else as "": converting an odd object can throw, and one bad
  // entry must not take the good ones with it.
  function text(v) { return typeof v === "string" || typeof v === "number" ? String(v) : ""; }

  function clean(x) {
    if (!x || typeof x !== "object" || !SLUG.test(text(x.s))) return null;
    var out = { s: text(x.s), n: text(x.n).slice(0, 200), c: text(x.c).slice(0, 60), t: Number(text(x.t)) || 0 };
    if (COLOR.test(text(x.k))) out.k = text(x.k);
    if (typeof x.sec === "string" && Object.prototype.hasOwnProperty.call(SECTIONS, x.sec)) out.sec = x.sec;
    return out.n ? out : null;
  }

  function list(arr, max) {
    var seen = {}, out = [];
    (Array.isArray(arr) ? arr : []).forEach(function (x) {
      var g = clean(x);
      if (g && !seen[g.s]) { seen[g.s] = true; out.push(g); }
    });
    return out.slice(0, max);
  }

  // Whatever is stored (or nothing, or junk) -> { saved: [...], recent: [...] }, newest first.
  function normalize(d) {
    d = d && typeof d === "object" ? d : {};
    return { saved: list(d.saved, MAX_SAVED), recent: list(d.recent, MAX_RECENT) };
  }

  function guideOf(g) {
    var out = { s: g.s, n: g.n, c: g.c || "" };
    if (g.k) out.k = g.k;
    return out;
  }

  function without(arr, slug) { return arr.filter(function (x) { return x.s !== slug; }); }
  function find(arr, slug) { for (var i = 0; i < arr.length; i++) if (arr[i].s === slug) return arr[i]; return null; }

  // Opening a guide moves it to the top of the recent list. The section it was left at is kept
  // until the reader scrolls, so opening it and closing it again doesn't lose their place.
  function visit(d, g, now) {
    d = normalize(d);
    var prev = find(d.recent, g.s);
    var entry = guideOf(g);
    entry.t = now;
    var s = find(d.saved, g.s);
    if (prev && prev.sec) entry.sec = prev.sec;
    else if (s && s.sec) entry.sec = s.sec;
    d.recent = [entry].concat(without(d.recent, g.s)).slice(0, MAX_RECENT);
    if (s) { s.n = entry.n; s.c = entry.c; if (entry.k) s.k = entry.k; if (entry.sec) s.sec = entry.sec; }  // keep a renamed guide's name current
    return d;
  }

  // A saved guide keeps its own copy of the place, so it outlasts the short recent list.
  function setSection(d, slug, sec, now) {
    d = normalize(d);
    if (!Object.prototype.hasOwnProperty.call(SECTIONS, sec)) return d;
    var r = find(d.recent, slug), s = find(d.saved, slug);
    if (r) {
      r.sec = sec; r.t = now;
      d.recent = [r].concat(without(d.recent, slug));  // being read now, perhaps in an older tab
    }
    if (s) s.sec = sec;
    return d;
  }

  function isSaved(d, slug) { return !!find(normalize(d).saved, slug); }

  function toggleSave(d, g, now) {
    d = normalize(d);
    if (find(d.saved, g.s)) {
      d.saved = without(d.saved, g.s);
    } else {
      var entry = guideOf(g);
      entry.t = now;
      var r = find(d.recent, g.s);
      if (r && r.sec) entry.sec = r.sec;
      d.saved = [entry].concat(d.saved).slice(0, MAX_SAVED);
    }
    return d;
  }

  function unsave(d, slug) { d = normalize(d); d.saved = without(d.saved, slug); return d; }
  function forget(d, slug) { d = normalize(d); d.recent = without(d.recent, slug); return d; }
  function clearRecent(d) { d = normalize(d); d.recent = []; d.saved.forEach(function (x) { delete x.sec; }); return d; }

  // Drop guides that no longer exist and refresh names and categories from the page's own cards.
  // asOf: when that page was made. A guide added to the lists after that may just be newer than an
  // old copy of the page, so it stays.
  function prune(d, guides, asOf) {
    d = normalize(d);
    function fix(arr) {
      return arr.filter(function (x) { return guides[x.s] || (asOf && x.t > asOf); }).map(function (x) {
        var g = guides[x.s];
        if (!g) return x;
        x.n = g.n || x.n; x.c = g.c || x.c;
        if (g.k) x.k = g.k;
        return x;
      });
    }
    d.saved = fix(d.saved);
    d.recent = fix(d.recent);
    return d;
  }

  function startOfDay(t) { var x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); }

  function ago(t, now) {
    if (!t) return "";
    var days = Math.round((startOfDay(now) - startOfDay(t)) / DAY);
    if (days <= 0) return "Today";
    if (days === 1) return "Yesterday";
    if (days < 7) return days + " days ago";
    if (days < 14) return "Last week";
    if (days < 60) return Math.floor(days / 7) + " weeks ago";
    return "A while ago";
  }

  // What the panel shows: saved guides (with the reader's place, if they have one) and the
  // other recently read guides. A guide never appears twice.
  function view(d, now) {
    d = normalize(d);
    function place(r) {
      return r && r.sec && r.sec !== "overview" ? r.sec : "";
    }
    var saved = d.saved.map(function (x) {
      var r = find(d.recent, x.s);
      return { s: x.s, n: x.n, c: x.c, k: x.k, sec: place(r) || place(x), when: r ? ago(r.t, now) : "" };
    });
    var recent = d.recent.filter(function (r) { return !find(d.saved, r.s); }).slice(0, SHOW_RECENT).map(function (r) {
      return { s: r.s, n: r.n, c: r.c, k: r.k, sec: place(r), when: ago(r.t, now) };
    });
    return { saved: saved, recent: recent };
  }

  function href(base, x) { return base + "/articles/" + x.s + "/" + (x.sec ? "#" + x.sec : ""); }

  var api = {
    KEY: KEY, SECTIONS: SECTIONS, normalize: normalize, visit: visit, setSection: setSection, isSaved: isSaved,
    toggleSave: toggleSave, unsave: unsave, forget: forget, clearRecent: clearRecent, prune: prune, ago: ago,
    view: view, href: href
  };
  if (typeof window !== "undefined") window.GWGuides = api;
  if (typeof document === "undefined" || !document.querySelector) return;

  // ---------------------------------------------------------------- the page

  var store = null;
  try {
    store = window.localStorage;
    store.setItem("gw-test", "1");
    store.removeItem("gw-test");
  } catch (err) {
    // Full, or blocked? If there are lists to read, show them so something can be removed.
    try { if (!store.getItem(KEY)) store = null; } catch (err2) { store = null; }
  }
  if (!store) return;  // private mode with storage blocked: no button, no panel

  function load() {
    try { return normalize(JSON.parse(store.getItem(KEY) || "{}")); } catch (err) { return normalize({}); }
  }
  function save(d) {
    try { store.setItem(KEY, JSON.stringify(normalize(d))); return true; } catch (err) { return false; }  // full
  }
  var base = "";
  var me = document.currentScript || document.querySelector('script[src*="/assets/saved.js"]');
  if (me && me.src) base = me.src.split("/assets/")[0].replace(location.origin, "");

  function now() { return Date.now(); }

  // ---- guide page: Save button, recently read, where the reader got to

  // Two buttons on a guide: one in the sticky bar, one under the title for phones. Same guide.
  var btns = Array.prototype.slice.call(document.querySelectorAll("[data-guide-save]"));
  var btn = btns[0];
  if (btn && SLUG.test(btn.dataset.guide || "")) {
    var guide = { s: btn.dataset.guide, n: btn.dataset.name || "", c: btn.dataset.cat || "" };
    if (COLOR.test(btn.dataset.color || "")) guide.k = btn.dataset.color;
    var hint = document.querySelector("[data-guide-save-hint]");
    save(visit(load(), guide, now()));

    var paint = function () {
      var on = isSaved(load(), guide.s);
      btns.forEach(function (b) {
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.title = on ? "Remove this guide from Your guides" : "Save this guide to Your guides";
        var label = b.querySelector("[data-save-label]");
        if (label) label.textContent = on ? "Saved" : "Save guide";
      });
    };
    paint();
    btns.forEach(function (b) {
      b.hidden = false;
      b.addEventListener("click", function () {
        var d = toggleSave(load(), guide, now());
        save(d);
        paint();
        if (hint) hint.hidden = !isSaved(load(), guide.s);  // from storage: a full one keeps nothing
      });
    });
    var last = "";  // the section seen at the last scroll
    // Saved or removed in another tab, or back from the back-forward cache: show what's stored now.
    var refresh = function () {
      clearTimeout(settle);  // a place about to be recorded must not undo a Clear
      if (jumping) {  // nor the end of a section link's glide: let it finish without recording
        clearTimeout(jumping);
        jumping = setTimeout(function () { jumping = 0; }, JUMP);
      }
      paint();
      if (hint && !isSaved(load(), guide.s)) hint.hidden = true;
      last = "";  // the lists may have changed: look at the section again on the next scroll
    };
    window.addEventListener("storage", function (ev) { if (ev.key === KEY || ev.key === null) refresh(); });
    window.addEventListener("pageshow", function (ev) { if (ev.persisted) refresh(); });

    // The section being read is the last one whose heading has passed a line a third of the way
    // down the screen, or just under where section links stop (below the sticky header and reading-level bar). Recorded only once the
    // reader scrolls or follows a section link, never on load. Going further is recorded at once;
    // going back only after a pause there, and never for the top of the page, so scrolling up to
    // the title (where phones have the Save button) doesn't lose the place.
    var sections = Array.prototype.slice.call(document.querySelectorAll("article.prose > section[id]")).filter(function (s) {
      return Object.prototype.hasOwnProperty.call(SECTIONS, s.id);
    });
    var pending = false, settle = 0, jumping = 0;
    var place = function () {
      var d = load(), x = find(d.recent, guide.s) || find(d.saved, guide.s);
      return (x && x.sec) || "";
    };
    var record = function (sec) {
      clearTimeout(settle);
      var d = load();
      if (d.recent.length && d.recent[0].s === guide.s && d.recent[0].sec === sec) return;
      // Pushed off the recent list by other guides, or cleared in another tab: it's being read again.
      if (!find(d.recent, guide.s)) d = visit(d, guide, now());
      save(setSection(d, guide.s, sec, now()));
    };
    var order = function (id) { return sections.findIndex(function (s) { return s.id === id; }); };
    var scrolledTo = function (sec) {
      if (jumping || sec === last) return;
      last = sec;
      clearTimeout(settle);
      if (order(sec) <= 0) return;
      if (order(sec) >= order(place())) record(sec);
      else settle = setTimeout(function () { record(sec); }, BACK_PAUSE);
    };
    var measure = function () {
      pending = false;
      // On a short screen (a phone on its side) a third is above where a section link stops, so
      // the line is never higher than that stop.
      var stop = sections[0] ? parseFloat(getComputedStyle(sections[0]).scrollMarginTop) || 0 : 0;
      var line = Math.max(window.innerHeight / 3, stop + 8), sec = null;
      for (var i = 0; i < sections.length; i++) {
        if (sections[i].getBoundingClientRect().top <= line) sec = sections[i].id; else break;
      }
      scrolledTo(sec);
    };
    window.addEventListener("scroll", function () {
      if (!pending) { pending = true; (window.requestAnimationFrame || setTimeout)(measure); }
    }, { passive: true });
    window.addEventListener("hashchange", function () {
      var id = decodeURIComponent(location.hash.slice(1));
      if (Object.prototype.hasOwnProperty.call(SECTIONS, id)) {
        record(id);
        last = id;
        // The page may glide past other sections on its way there: they don't count.
        clearTimeout(jumping);
        jumping = setTimeout(function () { jumping = 0; measure(); }, JUMP);  // then see where they are
      }
    });
  }

  // ---- Articles page and home page: the Your guides panel

  // [data-your-guides] holds a status line for screen readers and the panel itself ([data-yg-box]),
  // which stays hidden while both lists are empty.
  document.querySelectorAll("[data-your-guides]").forEach(function (root) {
    var panel = root.querySelector("[data-yg-box]");
    var status = root.querySelector("[data-yg-status]");
    var savedList = panel.querySelector("[data-yg-saved]");
    var recentList = panel.querySelector("[data-yg-recent]");
    var savedGroup = panel.querySelector("[data-yg-saved-group]");
    var recentGroup = panel.querySelector("[data-yg-recent-group]");
    var recentNote = panel.querySelector("[data-yg-recent-note]");
    var clearBtn = panel.querySelector("[data-yg-clear]");

    // On the Articles page every guide has a card, so stale entries can be dropped.
    if (root.hasAttribute("data-yg-prune")) {
      var known = {};
      document.querySelectorAll("[data-article-card]").forEach(function (card) {
        var m = (card.getAttribute("href") || "").match(/\/articles\/([a-z0-9-]+)\/$/);
        if (!m) return;
        var h3 = card.querySelector("h3"), tag = card.querySelector(".tag");
        var col = (card.getAttribute("style") || "").match(/--c:\s*(#[0-9a-fA-F]{3,8})/);
        known[m[1]] = { n: h3 ? h3.textContent.trim() : "", c: tag ? tag.textContent.trim() : "", k: col ? col[1] : "" };
      });
      if (Object.keys(known).length) save(prune(load(), known, Date.parse(document.lastModified)));
    }

    function row(x, kind) {
      var li = document.createElement("li");
      li.className = "yg-item";
      li.dataset.key = kind + ":" + x.s;
      if (x.k) li.style.setProperty("--c", x.k);
      var a = document.createElement("a");
      a.className = "yg-link";
      a.href = href(base, x);
      var tag = document.createElement("span");
      tag.className = "yg-tag";
      tag.textContent = x.c;
      var name = document.createElement("span");
      name.className = "yg-name";
      name.textContent = x.n;
      var meta = document.createElement("span");
      meta.className = "yg-meta";
      var bits = [];
      if (x.sec) bits.push("Continue at " + SECTIONS[x.sec]);
      if (x.when) bits.push(x.when);
      meta.textContent = bits.join(" · ");
      var sub = document.createElement("span");
      sub.className = "yg-sub";
      sub.appendChild(tag);
      if (meta.textContent) sub.appendChild(meta);
      a.appendChild(name); a.appendChild(sub);
      li.appendChild(a);
      var rm = document.createElement("button");
      rm.type = "button";
      rm.className = "yg-remove";
      rm.setAttribute("aria-label", (kind === "saved" ? "Remove from saved: " : "Remove from recently read: ") + x.n);
      rm.title = kind === "saved" ? "Remove from saved" : "Remove from recently read";
      rm.textContent = "×";
      rm.addEventListener("click", function () {
        var at = Array.prototype.indexOf.call(li.parentElement.children, li);
        if (!save(kind === "saved" ? unsave(load(), x.s) : forget(load(), x.s))) { say(FAILED); return; }
        say((kind === "saved" ? "Removed " : "Removed from recently read: ") + x.n + (kind === "saved" ? " from saved." : "."));
        render(kind, at);
      });
      li.appendChild(rm);
      return li;
    }

    var FAILED = "That didn't work: this browser isn't storing changes.";
    function say(text) { if (status) status.textContent = text; }

    // Where focus goes when the row or button that had it is gone: the next guide's link in the same
    // list, else any guide, else the panel's place. Never a remove button, so pressing Enter twice
    // can't remove two guides.
    function refocus(kind, at) {
      var same = (kind === "saved" ? savedList : recentList).querySelectorAll(".yg-link");
      var to = panel.hidden ? null : same[Math.min(at, same.length - 1)] || panel.querySelector(".yg-link");
      if (!to) { to = root; root.tabIndex = -1; }
      to.focus({ preventScroll: to === root });
    }

    function render(kind, at) {
      var d = load(), v = view(d, now());
      savedList.textContent = "";
      recentList.textContent = "";
      v.saved.forEach(function (x) { savedList.appendChild(row(x, "saved")); });
      v.recent.forEach(function (x) { recentList.appendChild(row(x, "recent")); });
      savedGroup.hidden = !v.saved.length;
      // Saved guides aren't repeated here, but Clear must stay in reach while any history is kept.
      recentGroup.hidden = !d.recent.length && !d.saved.some(function (x) { return x.sec; });
      if (recentNote) recentNote.hidden = v.recent.length > 0;
      panel.hidden = !v.saved.length && !v.recent.length;
      if (kind) refocus(kind, at);
    }

    if (clearBtn) clearBtn.addEventListener("click", function () {
      if (!save(clearRecent(load()))) { say(FAILED); return; }
      say("Cleared recently read guides.");
      render("recent", 0);
    });
    render();
    // Another tab saved or read a guide: keep this page's panel current, and keyboard focus where it was.
    window.addEventListener("storage", function (ev) {
      if (ev.key !== KEY && ev.key !== null) return;
      var el = document.activeElement, li = el && panel.contains(el) ? el.closest(".yg-item") : null;
      var key = li && li.dataset.key, tag = el && el.tagName;
      render();
      if (!key) return;
      Array.prototype.forEach.call(panel.querySelectorAll(".yg-item"), function (n) {
        if (n.dataset.key === key) n.querySelector(tag === "BUTTON" ? "button" : "a").focus({ preventScroll: true });
      });
    });
    window.addEventListener("pageshow", function (ev) { if (ev.persisted) render(); });
  });
})();
