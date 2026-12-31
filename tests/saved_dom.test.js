// End-to-end check of Your guides in jsdom (a browser DOM without layout or pixels). Builds the
// whole site with build.py from the placeholder guides in tests/fixtures/saved/, then runs the
// real site.js and saved.js on the built pages: save a guide, read down to a section, and find it
// on the Articles page and the home page with a link back to that section.
//
// Needs jsdom, which the repo doesn't install:  npm install --no-save jsdom
// then:                                         node tests/saved_dom.test.js
// Without jsdom it prints a note and exits 0, so CI that installs nothing still passes.
const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFileSync } = require("child_process");
let JSDOM;
try { ({ JSDOM } = require("jsdom")); } catch (err) {
  console.log("skipped: jsdom not installed (npm install --no-save jsdom)");
  process.exit(0);
}
const ROOT = path.join(__dirname, "..");

function buildSite(basePath) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "gw-saved-")) + "/public";
  execFileSync("python3", ["-c", [
    "import sys, contextlib, io",
    "from pathlib import Path",
    "sys.path.insert(0, sys.argv[1])",
    "import build",
    "build.ARTICLES_DIR = Path(sys.argv[1]) / 'tests' / 'fixtures' / 'saved'",
    "build.OUT = Path(sys.argv[2]); build.ROOT = build.OUT.parent",
    "sys.argv = ['build.py'] + (['--base-path', sys.argv[3]] if sys.argv[3] else [])",
    "with contextlib.redirect_stdout(io.StringIO()): build.main()",
  ].join("\n"), ROOT, out, basePath || ""]);
  return out;
}
const OUT = buildSite("");

let fails = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")"));
}

// A built page with site.js and saved.js run as a browser would. The script tags stay in the page
// (saved.js reads its own tag to find the base path); the files are evaluated by hand, since jsdom
// here loads nothing from disk. storage: the previous page's localStorage, to carry it across pages.
function open(out, rel, url, storage, opts) {
  opts = opts || {};
  const html = fs.readFileSync(path.join(out, rel), "utf8");
  const dom = new JSDOM(html, { url, runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  Object.entries(storage || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
  if (opts.blockStorage) {
    Object.defineProperty(w, "localStorage", { get() { throw new w.DOMException("blocked", "SecurityError"); } });
  }
  if (opts.now) w.Date.now = () => opts.now;
  for (const f of ["site.js", "saved.js"]) {
    w.eval(fs.readFileSync(path.join(ROOT, "static", f), "utf8"));
  }
  return w;
}
function stored(w) {
  const out = {};
  for (let i = 0; i < w.localStorage.length; i++) out[w.localStorage.key(i)] = w.localStorage.getItem(w.localStorage.key(i));
  return out;
}
function data(w) { return JSON.parse(w.localStorage.getItem("gw-guides") || "{}"); }
const rows = (w, which) => Array.from(w.document.querySelectorAll(`[data-yg-${which}] .yg-item`)).map((li) => ({
  name: li.querySelector(".yg-name").textContent,
  meta: (li.querySelector(".yg-meta") || {}).textContent || "",
  href: li.querySelector("a").getAttribute("href"),
}));
// jsdom has no layout, so give each section a position as if the page were scrolled to it.
function scrollTo(w, id) {
  const ids = Array.from(w.document.querySelectorAll("article.prose > section[id]")).map((s) => s.id);
  const at = ids.indexOf(id);
  ids.forEach((sid, i) => {
    w.document.getElementById(sid).getBoundingClientRect = () => ({ top: (i - at) * 600 + 40 });
  });
  w.dispatchEvent(new w.Event("scroll"));
}
const pause = () => new Promise((r) => setTimeout(r, 1700));  // longer than BACK_PAUSE and a link's glide
const flush = (w) => new Promise((r) => w.requestAnimationFrame(() => setTimeout(r, 0)));
const NOW = new Date(2026, 11, 27, 21, 0).getTime();

(async () => {
  // ---- a first visit looks as before
  let home = open(OUT, "index.html", "http://localhost/", {}, { now: NOW });
  eq("home: panel hidden on a first visit", home.document.querySelector("[data-yg-box]").hidden, true);
  let lib = open(OUT, "articles/index.html", "http://localhost/articles/", {}, { now: NOW });
  eq("library: panel hidden on a first visit", lib.document.querySelector("[data-yg-box]").hidden, true);

  // ---- a guide opened yesterday and left at the top
  let g = open(OUT, "articles/test-msk-guide/index.html", "http://localhost/articles/test-msk-guide/", {}, { now: NOW - 86400000 });
  let carry = stored(g);

  // ---- a guide page
  g = open(OUT, "articles/test-venous-guide/index.html", "http://localhost/articles/test-venous-guide/", carry, { now: NOW });
  const btn = g.document.querySelector("[data-guide-save]");
  eq("guide: Save button shown", btn.hidden, false);
  eq("guide: not saved yet", [btn.getAttribute("aria-pressed"), btn.textContent.trim()], ["false", "Save guide"]);
  eq("guide: reading it records it", data(g).recent[0] && [data(g).recent[0].s, data(g).recent[0].n, data(g).recent[0].c], ["test-venous-guide", "Test Venous Guide", "Venous"]);
  eq("guide: no place recorded on load", data(g).recent[0].sec, undefined);
  const both = Array.from(g.document.querySelectorAll("[data-guide-save]"));
  eq("guide: two buttons (bar, and under the title for phones), both shown", both.map((b) => b.hidden), [false, false]);
  btn.click();
  eq("guide: saved", [btn.getAttribute("aria-pressed"), btn.textContent.trim()], ["true", "Saved"]);
  eq("guide: the other button agrees", [both[1].getAttribute("aria-pressed"), both[1].textContent.trim()], ["true", "Saved"]);
  both[1].click();
  eq("guide: either button unsaves", [btn.getAttribute("aria-pressed"), data(g).saved.length], ["false", 0]);
  both[1].click();
  eq("guide: and saves again", [btn.getAttribute("aria-pressed"), data(g).saved.length], ["true", 1]);
  eq("guide: hint points to Your guides", g.document.querySelector("[data-guide-save-hint]").hidden, false);
  eq("guide: hint link", g.document.querySelector("[data-guide-save-hint] a").getAttribute("href"), "/articles/#your-guides");
  scrollTo(g, "workup"); await flush(g);
  eq("guide: place follows scrolling", data(g).recent[0].sec, "workup");
  scrollTo(g, "technique"); await flush(g);
  eq("guide: further down", data(g).recent[0].sec, "technique");
  scrollTo(g, "workup"); await flush(g); scrollTo(g, "overview"); await flush(g); await pause();
  eq("guide: scrolling back up to the title keeps the place", data(g).recent[0].sec, "technique");
  scrollTo(g, "equipment"); await flush(g); await pause();
  eq("guide: staying at an earlier section moves it there", data(g).recent[0].sec, "equipment");
  g.localStorage.setItem("gw-guides", JSON.stringify({ saved: data(g).saved, recent: data(g).recent.slice(1) }));
  g.dispatchEvent(new g.StorageEvent("storage", { key: "gw-guides" }));
  scrollTo(g, "technique"); await flush(g);
  eq("guide: reading on in an old tab puts it back on the list", [data(g).recent[0].s, data(g).recent[0].sec], ["test-venous-guide", "technique"]);
  g.location.hash = "#post";
  g.dispatchEvent(new g.HashChangeEvent("hashchange"));
  eq("guide: section link from the contents counts", data(g).recent[0].sec, "post");
  scrollTo(g, "references"); await flush(g);
  eq("guide: sections passed on the way there don't", data(g).recent[0].sec, "post");
  scrollTo(g, "equipment"); await flush(g); await pause(); await pause();
  eq("guide: going elsewhere right after a link counts once settled", data(g).recent[0].sec, "equipment");
  scrollTo(g, "workup"); await flush(g);
  const kept = data(g).recent;
  g.localStorage.setItem("gw-guides", JSON.stringify({ saved: data(g).saved, recent: [] }));
  g.dispatchEvent(new g.StorageEvent("storage", { key: "gw-guides" }));
  await pause();
  eq("guide: Clear in another tab stays cleared without scrolling", data(g).recent, []);
  g.localStorage.setItem("gw-guides", JSON.stringify({ saved: data(g).saved, recent: kept }));
  scrollTo(g, "technique");
  g.dispatchEvent(new g.HashChangeEvent("hashchange"));
  g.localStorage.setItem("gw-guides", JSON.stringify({ saved: data(g).saved, recent: [] }));
  g.dispatchEvent(new g.StorageEvent("storage", { key: "gw-guides" }));
  await pause(); await pause();
  eq("guide: Clear just after a section link stays cleared", data(g).recent, []);
  g.localStorage.setItem("gw-guides", JSON.stringify({ saved: data(g).saved, recent: kept }));
  // a phone on its side: a section link stops its heading 160px down, below a third of the screen
  const tall = g.innerHeight;
  g.innerHeight = 390;
  const gcs = g.getComputedStyle;
  g.getComputedStyle = (el) => (el.id === "overview" ? { scrollMarginTop: "160px" } : gcs.call(g, el));
  ["overview", "workup", "equipment"].forEach((id, i) => { g.document.getElementById(id).getBoundingClientRect = () => ({ top: 160 + (i - 1) * 600 }); });
  g.dispatchEvent(new g.Event("scroll")); await flush(g); await pause();
  eq("guide: short screen records the section the link went to", data(g).recent[0].sec, "workup");
  g.innerHeight = tall;
  g.getComputedStyle = gcs;
  scrollTo(g, "technique"); await flush(g);
  carry = stored(g);

  // ---- the only guide read is also saved: its history can still be cleared
  lib = open(OUT, "articles/index.html", "http://localhost/articles/", { "gw-guides": JSON.stringify({ saved: data(g).saved, recent: [data(g).recent[0]] }) }, { now: NOW });
  eq("library: Clear offered when every recent guide is saved", [lib.document.querySelector("[data-yg-recent-group]").hidden, lib.document.querySelector("[data-yg-recent-note]").hidden, rows(lib, "recent").length], [false, false, 0]);
  lib.document.querySelector("[data-yg-clear]").click();
  eq("library: and it clears that history", [data(lib).recent.length, data(lib).saved.length, lib.document.querySelector("[data-yg-recent-group]").hidden], [0, 1, true]);

  lib = open(OUT, "articles/index.html", "http://localhost/articles/", { "gw-guides": JSON.stringify({ saved: [Object.assign({}, data(g).saved[0], { sec: "technique" })], recent: [] }) }, { now: NOW });
  eq("library: Clear also offered while only a saved guide's place is kept", lib.document.querySelector("[data-yg-recent-group]").hidden, false);
  lib.document.querySelector("[data-yg-clear]").click();
  eq("library: and it forgets that place", [data(lib).saved[0].sec, lib.document.querySelector("[data-yg-recent-group]").hidden], [undefined, true]);

  // ---- reading levels by keyboard
  const kb = open(OUT, "articles/test-gu-guide/index.html", "http://localhost/articles/test-gu-guide/", {}, { now: NOW });
  const lv = (k) => kb.document.querySelector(`[data-level-btn="${k}"]`);
  const press = (key) => { kb.document.activeElement.dispatchEvent(new kb.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); return kb.document.activeElement.dataset.levelBtn + " " + kb.document.activeElement.getAttribute("aria-selected"); };
  lv("student").focus();
  eq("levels: arrow keys, Home and End switch level", [press("ArrowRight"), press("ArrowRight"), press("ArrowLeft"), press("Home")], ["clinician true", "hy true", "clinician true", "hy true"]);

  // ---- storage full: nothing is kept, so nothing says it was
  const full = open(OUT, "articles/test-gu-guide/index.html", "http://localhost/articles/test-gu-guide/", {}, { now: NOW });
  full.Storage.prototype.setItem = () => { throw new full.DOMException("full", "QuotaExceededError"); };
  full.document.querySelector("[data-guide-save]").click();
  eq("guide: button's tooltip follows", [btn.title, full.document.querySelector("[data-guide-save]").title], ["Remove this guide from Your guides", "Save this guide to Your guides"]);
  eq("guide: a save that didn't stick isn't announced", [full.document.querySelector("[data-guide-save]").getAttribute("aria-pressed"), full.document.querySelector("[data-guide-save-hint]").hidden], ["false", true]);

  // ---- saved or removed in another tab: the button follows
  const other = JSON.parse(JSON.stringify(data(g)));
  const tab = open(OUT, "articles/test-gu-guide/index.html", "http://localhost/articles/test-gu-guide/", carry, { now: NOW });
  const tabBtn = tab.document.querySelector("[data-guide-save]");
  const fromOtherTab = (saved) => {
    tab.localStorage.setItem("gw-guides", JSON.stringify(Object.assign({}, other, { saved })));
    tab.dispatchEvent(new tab.StorageEvent("storage", { key: "gw-guides" }));
    return [tabBtn.getAttribute("aria-pressed"), tabBtn.textContent.trim()];
  };
  eq("guide: saved in another tab shows here", fromOtherTab([{ s: "test-gu-guide", n: "Test Genitourinary Guide", c: "GU", t: NOW }]), ["true", "Saved"]);
  eq("guide: removed in another tab shows here", fromOtherTab([]), ["false", "Save guide"]);

  // ---- another guide, read but not saved
  g = open(OUT, "articles/test-gu-guide/index.html", "http://localhost/articles/test-gu-guide/", carry, { now: NOW + 60000 });
  scrollTo(g, "equipment"); await flush(g);
  carry = stored(g);
  eq("storage: three read, one saved", [data(g).recent.length, data(g).saved.length], [3, 1]);

  // ---- the Articles page
  lib = open(OUT, "articles/index.html", "http://localhost/articles/", carry, { now: NOW + 120000 });
  eq("library: panel shown", lib.document.querySelector("[data-yg-box]").hidden, false);
  eq("library: saved row", rows(lib, "saved"), [{ name: "Test Venous Guide", meta: "Continue at Technique · Today", href: "/articles/test-venous-guide/#technique" }]);
  eq("library: recently read, saved guide not repeated", rows(lib, "recent"), [
    { name: "Test Genitourinary Guide", meta: "Continue at Equipment · Today", href: "/articles/test-gu-guide/#equipment" },
    { name: "Test Musculoskeletal Guide", meta: "Yesterday", href: "/articles/test-msk-guide/" },
  ]);
  eq("library: category color carried", lib.document.querySelector("[data-yg-saved] .yg-item").style.getPropertyValue("--c").toLowerCase(), "#6d86b3");
  eq("library: library search still sees every card", lib.document.querySelectorAll("[data-article-card]").length, 4);
  const box = lib.document.querySelector("[data-article-search]");
  box.value = "venous"; box.dispatchEvent(new lib.Event("input"));
  eq("library: search filters cards, not Your guides", [lib.document.querySelectorAll("[data-article-card]:not([hidden])").length, rows(lib, "saved").length], [1, 1]);

  // another tab changes the lists: focus stays on the same guide
  const link = lib.document.querySelector("[data-yg-recent] .yg-link");
  link.focus();
  lib.dispatchEvent(new lib.StorageEvent("storage", { key: "gw-guides" }));
  eq("library: focus survives an update from another tab", [lib.document.activeElement !== link, lib.document.activeElement.getAttribute("href")], [true, link.getAttribute("href")]);

  // a removal the browser can't store changes nothing and says so
  const put = lib.Storage.prototype.setItem;
  lib.Storage.prototype.setItem = () => { throw new lib.DOMException("full", "QuotaExceededError"); };
  lib.document.querySelector("[data-yg-recent] .yg-remove").click();
  const said = lib.document.querySelector("[data-yg-status]").textContent;
  lib.document.querySelector("[data-yg-clear]").click();
  lib.Storage.prototype.setItem = put;
  eq("library: failed removal and Clear aren't announced as done", [rows(lib, "recent").length, said, lib.document.querySelector("[data-yg-status]").textContent], [2, "That didn't work: this browser isn't storing changes.", "That didn't work: this browser isn't storing changes."]);

  // remove one recent, then clear the rest
  lib.document.querySelector("[data-yg-recent] .yg-remove").click();
  eq("library: focus goes to the next guide in that list, on its link", [lib.document.activeElement.className, lib.document.activeElement.getAttribute("href").split("#")[0]], ["yg-link", "/articles/test-msk-guide/"]);
  eq("library: removed from recent", rows(lib, "recent").map((r) => r.name), ["Test Musculoskeletal Guide"]);
  eq("library: removal announced", lib.document.querySelector("[data-yg-status]").textContent, "Removed from recently read: Test Genitourinary Guide.");
  lib.document.querySelector("[data-yg-clear]").click();
  eq("library: clear empties recent", [rows(lib, "recent").length, lib.document.querySelector("[data-yg-recent-group]").hidden], [0, true]);
  eq("library: clear keeps saved", rows(lib, "saved").length, 1);
  eq("library: clearing history also clears the saved guide's place", rows(lib, "saved")[0].meta, "");
  carry = stored(lib);

  // ---- the home page
  home = open(OUT, "index.html", "http://localhost/", carry, { now: NOW });
  eq("home: panel shown", home.document.querySelector("[data-yg-box]").hidden, false);
  eq("home: saved guide listed", rows(home, "saved").map((r) => r.href), ["/articles/test-venous-guide/"]);
  home.document.querySelector("[data-yg-saved] .yg-remove").click();
  eq("home: last one removed hides the panel", home.document.querySelector("[data-yg-box]").hidden, true);
  eq("home: focus stays at the panel's place", home.document.activeElement === home.document.querySelector("[data-your-guides]"), true);
  eq("home: removal announced outside the hidden panel", home.document.querySelector("[data-yg-status]").textContent, "Removed Test Venous Guide from saved.");

  // ---- a saved guide that was taken down disappears on the Articles page
  const ghost = JSON.stringify({ saved: [{ s: "retired-guide", n: "Old Guide", c: "GU", t: NOW }], recent: [] });
  lib = open(OUT, "articles/index.html", "http://localhost/articles/", { "gw-guides": ghost }, { now: NOW });
  eq("library: guide no longer published is dropped", [lib.document.querySelector("[data-yg-box]").hidden, data(lib).saved], [true, []]);
  home = open(OUT, "index.html", "http://localhost/", { "gw-guides": ghost }, { now: NOW });
  eq("home: can't tell, so it keeps it", rows(home, "saved").length, 1);

  // ---- hostile stored text stays text
  const evil = JSON.stringify({ saved: [{ s: "test-gu-guide", n: "<img src=x onerror=alert(1)>", c: "GU", t: NOW }] });
  home = open(OUT, "index.html", "http://localhost/", { "gw-guides": evil }, { now: NOW });
  eq("home: stored names shown as text", [home.document.querySelector(".yg-name").textContent, home.document.querySelectorAll(".your-guides img").length], ["<img src=x onerror=alert(1)>", 0]);

  // ---- storage blocked (some private modes): nothing appears, nothing breaks
  g = open(OUT, "articles/test-venous-guide/index.html", "http://localhost/articles/test-venous-guide/", {}, { blockStorage: true });
  eq("blocked storage: no Save button", Array.from(g.document.querySelectorAll("[data-guide-save]")).map((b) => b.hidden), [true, true]);
  g.document.querySelector('[data-level-btn="clinician"]').click();
  eq("blocked storage: reading level still switches", g.document.querySelector('[data-level-btn="clinician"]').getAttribute("aria-selected"), "true");
  lib = open(OUT, "articles/index.html", "http://localhost/articles/", {}, { blockStorage: true });
  eq("blocked storage: no panel", lib.document.querySelector("[data-yg-box]").hidden, true);

  // ---- served from a subfolder (the old GitHub Pages address)
  const SUB = buildSite("/guidewire.github.io");
  g = open(SUB, "articles/test-gu-guide/index.html", "http://localhost/guidewire.github.io/articles/test-gu-guide/", {}, { now: NOW });
  g.document.querySelector("[data-guide-save]").click();
  carry = stored(g);
  lib = open(SUB, "articles/index.html", "http://localhost/guidewire.github.io/articles/", carry, { now: NOW });
  eq("subfolder: links keep the base path", rows(lib, "saved").map((r) => r.href), ["/guidewire.github.io/articles/test-gu-guide/"]);

  console.log(fails ? `\n${fails} failed` : "\nall passed");
  process.exit(fails ? 1 : 0);
})();
