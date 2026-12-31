// Case prep sheet (/articles/<slug>/prep/, built by build_prep() in build.py).
//
// - Tick boxes on "Before the case" and "Equipment": ticking an item (its box or its text)
//   greys it out. Ticks are kept in this browser's localStorage under gw-prep:<slug> for the
//   rest of the day, so a reload keeps them and tomorrow's case starts clean. Nothing leaves
//   the device.
// - Reading level: the sheet opens at High Yield; a level picked here is remembered under
//   gw-prep-level (separate from the full guide's gw-level). site.js switches the level.
// - "Print or save as PDF" opens the browser's print dialog; prep.css lays out the paper copy.
(function () {
  "use strict";

  var LEVEL_KEY = "gw-prep-level";

  // Local calendar day, e.g. "2026-12-26": ticks from an earlier day are dropped.
  function today(now) {
    var d = now || new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function readTicks(storage, slug, day) {
    try {
      var raw = storage.getItem("gw-prep:" + slug);
      if (!raw) return [];
      var v = JSON.parse(raw);
      if (!v || v.d !== day || !Array.isArray(v.c)) {
        storage.removeItem("gw-prep:" + slug);
        return [];
      }
      return v.c.filter(function (x) { return typeof x === "string"; });
    } catch (err) {
      return [];
    }
  }

  function writeTicks(storage, slug, day, ids) {
    try {
      if (ids.length) storage.setItem("gw-prep:" + slug, JSON.stringify({ d: day, c: ids }));
      else storage.removeItem("gw-prep:" + slug);
      return true;
    } catch (err) { return false; }  // private mode or full storage: ticks just aren't kept
  }

  // Other guides' ticks from earlier days go too, not only when their sheet is next opened.
  function sweep(storage, day) {
    try {
      var keys = [];
      for (var i = 0; i < storage.length; i++) keys.push(storage.key(i));
      keys.forEach(function (k) { if (k && k.indexOf("gw-prep:") === 0) readTicks(storage, k.slice(8), day); });
    } catch (err) { /* storage blocked */ }
  }

  function canStore(storage) {
    try {
      storage.setItem("gw-prep-test", "1");
      var ok = storage.getItem("gw-prep-test") === "1";
      storage.removeItem("gw-prep-test");
      return ok;
    } catch (err) { return false; }
  }

  // The list item that owns a tick box: the nearest <li> whose own first child is the box.
  function itemFor(el, root) {
    for (var n = el; n && n !== root; n = n.parentElement) {
      if (n.tagName === "LI" && n.firstElementChild && n.firstElementChild.classList.contains("pc-box")) return n;
    }
    return null;
  }

  // clock: returns the current Date (the tests pass their own).
  function init(root, storage, clock) {
    clock = clock || function () { return new Date(); };
    var slug = root.getAttribute("data-prep");
    var day = today(clock());
    var boxes = Array.prototype.slice.call(root.querySelectorAll(".pc-box"));
    var mine = boxes.map(function (b) { return b.getAttribute("data-check"); });
    var clear = root.querySelector("[data-pc-clear]");
    var note = root.querySelector("[data-pc-keep]");
    var kept = note ? note.textContent : "";
    var keeps = canStore(storage);
    sweep(storage, day);

    // Ticks stored by another tab that has a newer or older version of this sheet: kept, not shown.
    var others = [];

    // Shows which items are ticked, and returns their ids.
    function show() {
      var ids = [];
      boxes.forEach(function (b) {
        var li = itemFor(b, root);
        if (li) li.classList.toggle("pc-done", b.checked);
        if (b.checked) ids.push(b.getAttribute("data-check"));
      });
      if (clear) clear.hidden = ids.length === 0;
      return ids;
    }

    function sync() {
      keeps = writeTicks(storage, slug, day, show().concat(others)) && canStore(storage);
      tell();
    }

    function tell() {
      if (note) note.textContent = keeps ? kept : "This browser isn't storing ticks, so they go when you leave or reload this page.";
    }

    // Takes what other tabs have stored since, except for the box just changed here, then saves.
    function changed(box) {
      if (keeps) restore(box);
      sync();
    }

    // A sheet left open past midnight starts clean too, keeping only the box just ticked (if any).
    function newDay(keep) {
      var d = today(clock());
      if (d === day) return false;
      day = d;
      others = [];
      boxes.forEach(function (b) { if (b !== keep) b.checked = false; });
      return true;
    }

    // Shows what is stored. Never writes: two tabs answering each other's writes could go on forever.
    function restore(except) {
      var saved = readTicks(storage, slug, day);
      others = saved.filter(function (id) { return mine.indexOf(id) === -1; });
      boxes.forEach(function (b, i) { if (b !== except) b.checked = saved.indexOf(mine[i]) !== -1; });
      show();
    }
    restore();
    tell();

    root.addEventListener("change", function (ev) {
      if (ev.target && ev.target.classList && ev.target.classList.contains("pc-box")) {
        if (newDay(ev.target)) ev.target.checked = true;  // yesterday's tick tapped today: ticked for today
        changed(ev.target);
      }
    });
    // Tapping an item's text ticks it too, except on a link (a Supply Room device) or the box itself.
    root.addEventListener("click", function (ev) {
      var t = ev.target;
      if (!t || !t.closest || t.closest("a, input, button")) return;
      var li = itemFor(t, root);
      if (!li) return;
      var box = li.firstElementChild;
      box.checked = newDay(null) || !box.checked;
      changed(box);
    });
    if (clear) {
      clear.addEventListener("click", function () {
        others = [];
        boxes.forEach(function (b) { b.checked = false; });
        sync();
      });
    }

    if (typeof window !== "undefined" && window.addEventListener) {
      // The same sheet in another tab: show its ticks here, so neither tab overwrites the other's.
      window.addEventListener("storage", function (ev) {
        if (ev.key !== "gw-prep:" + slug && ev.key !== null) return;
        newDay(null);
        restore();
      });
      // Coming back with Back: the page may have been kept in memory, or reloaded with the browser's
      // own remembered ticks put back after this script ran. What's stored wins either way.
      window.addEventListener("pageshow", function () { newDay(null); if (keeps) restore(); });
      window.addEventListener("beforeprint", function () { if (newDay(null)) restore(); });
      // Left on screen past midnight: clear yesterday's ticks without waiting for a tap.
      if (window.setInterval) window.setInterval(function () { if (newDay(null)) restore(); }, 30000);
    }
    if (typeof document !== "undefined" && document.addEventListener) {
      document.addEventListener("visibilitychange", function () { if (!document.hidden && newDay(null)) restore(); });
    }

    var print = root.querySelector("[data-pc-print]");
    if (print) print.addEventListener("click", function () { window.print(); });

    // Reading level: restore this page's own choice, then remember new ones.
    var btns = Array.prototype.slice.call(root.querySelectorAll("[data-level-btn]"));
    var level = null;
    try { level = storage.getItem(LEVEL_KEY); } catch (err) { /* ignore */ }
    btns.forEach(function (b) {
      if (level && b.getAttribute("data-level-btn") === level && b.getAttribute("aria-selected") !== "true") b.click();
    });
    btns.forEach(function (b) {
      b.addEventListener("click", function () {
        try { storage.setItem(LEVEL_KEY, b.getAttribute("data-level-btn")); } catch (err) { /* ignore */ }
      });
    });
  }

  var api = { today: today, readTicks: readTicks, writeTicks: writeTicks, itemFor: itemFor, init: init };
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof document !== "undefined" && typeof window !== "undefined" && document.querySelector) {
    var root = document.querySelector("[data-prep]");
    var store = null;
    try { store = window.localStorage; } catch (err) { /* storage blocked */ }
    if (root) init(root, store || { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} });
  }
})();
