// End-to-end check of finding a guide by the condition it treats, in jsdom (a browser DOM without
// layout or pixels). Builds the whole site with build.py from the placeholder guides in
// tests/fixtures/search/, then runs the real match.js, site.js and search.js on the built pages:
// the library search box and the site-wide search (⌘K / "/").
//
// Needs jsdom, which the repo doesn't install:  npm install --no-save jsdom
// then:                                         node tests/condition_search_dom.test.js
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
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "gw-search-")) + "/public";
execFileSync("python3", ["-c", [
  "import sys, contextlib, io",
  "from pathlib import Path",
  "sys.path.insert(0, sys.argv[1])",
  "import build",
  "build.ARTICLES_DIR = Path(sys.argv[1]) / 'tests' / 'fixtures' / 'search'",
  "build.OUT = Path(sys.argv[2]); build.ROOT = build.OUT.parent",
  "sys.argv = ['build.py']",
  "with contextlib.redirect_stdout(io.StringIO()): build.main()",
].join("\n"), ROOT, OUT]);

let fails = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")"));
}

// A built page with its scripts run in order, as a browser would (external tags stripped and
// the files evaluated by hand, since jsdom here loads nothing from disk).
function page(rel, scripts, extra) {
  const html = fs.readFileSync(path.join(OUT, rel), "utf8").replace(/<script[^>]*\bsrc=[^>]*><\/script>/g, "");
  const dom = new JSDOM(html, { runScripts: "outside-only", url: "https://guidewireapp.com/" + rel.replace(/index\.html$/, "") });
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.IntersectionObserver = class { observe() {} disconnect() {} };
  if (extra) extra(w);
  scripts.forEach((s) => w.eval(fs.readFileSync(path.join(OUT, "assets", s), "utf8")));
  return w;
}

// ---------- Library page ----------
const lib = page("articles/index.html", ["config.js", "match.js", "site.js"]);
const d = lib.document;
const box = d.querySelector("[data-article-search]");
function type(q) { box.value = q; box.dispatchEvent(new lib.Event("input")); }
function shown() { return [...d.querySelectorAll("[data-article-card]")].filter((c) => !c.hidden).map((c) => c.querySelector("h3").textContent); }
function why(name) {
  const card = [...d.querySelectorAll("[data-article-card]")].find((c) => c.querySelector("h3").textContent === name);
  const w = card.querySelector("[data-card-why]");
  return w.hidden ? null : w.innerHTML;
}

eq("all five guides at first", shown().length, 5);
eq("no reasons shown at first", [...d.querySelectorAll("[data-card-why]")].every((w) => w.hidden), true);
eq("placeholder names conditions", box.placeholder, "Search procedures or conditions, like fibroids or ascites");

type("gi bleed");
eq("'gi bleed' finds the guide whose indication says gastrointestinal hemorrhage", shown(), ["Placeholder Embolization Guide"]);
eq("and says why", why("Placeholder Embolization Guide"),
  '<span class="why">Indication:</span> Acute lower <mark>gastrointestinal</mark> <mark>hemorrhage</mark> with a positive CT angiogram');

type("hemoptysis");
eq("US spelling finds the British one", shown(), ["Placeholder Embolization Guide"]);
eq("reason marks the British spelling", /<mark>haemoptysis<\/mark>/.test(why("Placeholder Embolization Guide")), true);

type("ascites");
eq("'ascites' finds Paracentesis", shown(), ["Paracentesis"]);
eq("reason is the shortest matching indication", why("Paracentesis"),
  '<span class="why">Indication:</span> Diagnostic: new-onset <mark>ascites</mark>');

type("hcc");
eq("'hcc' finds TACE through 'hepatocellular carcinoma'", shown(), ["Transarterial Chemoembolization"]);
eq("reason shows the spelled-out indication", why("Transarterial Chemoembolization"),
  '<span class="why">Indication:</span> <mark>Hepatocellular carcinoma</mark> not suited to resection or ablation');

type("tace");
eq("'tace' finds TACE by name", shown(), ["Transarterial Chemoembolization"]);
eq("no reason when the name explains it", why("Transarterial Chemoembolization"), null);

type("postpartum bleeding");
eq("two words, both in one Student-level indication", shown(), ["Uterine Artery Embolization"]);
eq("reason is that indication", why("Uterine Artery Embolization"), '<span class="why">Indication:</span> <mark>Postpartum</mark> <mark>hemorrhage</mark>');

type("lvp");
eq("a Guidelines search term finds the guide", shown(), ["Paracentesis"]);
eq("reason names the other name", why("Paracentesis"), '<span class="why">Related term:</span> <mark>LVP</mark>');

type("uterine");
eq("name search unchanged", shown(), ["Uterine Artery Embolization"]);
eq("name search shows no reason", why("Uterine Artery Embolization"), null);

type("ascites knee");
eq("every word must match", shown(), []);
eq("empty message shown", d.querySelector("[data-article-empty]").hidden, false);

type("bleeding");
const chip = d.querySelector('[data-cat-chip]:not([data-cat-chip="all"])');
const before = shown();
chip.click();
eq("category chip still narrows a condition search", shown().every((n) => before.includes(n)), true);
d.querySelector('[data-cat-chip="all"]').click();

type("");
eq("clearing shows every guide again", shown().length, 5);
eq("clearing hides every reason", [...d.querySelectorAll("[data-card-why]")].every((w) => w.hidden), true);

type("<img src=x onerror=alert(1)>");
eq("typed markup is never inserted", d.querySelector("img[src=x]"), null);

// ---------- Reading list (same filter, no reason lines) ----------
const rd = page("reading/index.html", ["config.js", "match.js", "site.js"]);
const rbox = rd.document.querySelector("[data-article-search]");
const papers = () => [...rd.document.querySelectorAll("[data-article-card]")].filter((c) => !c.hidden).length;
const allPapers = papers();
rbox.value = "tips"; rbox.dispatchEvent(new rd.Event("input"));
eq("reading list search still filters", papers() > 0 && papers() < allPapers, true);
rbox.value = ""; rbox.dispatchEvent(new rd.Event("input"));
eq("reading list search clears", papers(), allPapers);

// ---------- Site-wide search (⌘K) ----------
const json = fs.readFileSync(path.join(OUT, "assets", "search.json"), "utf8");
const home = page("index.html", ["config.js", "match.js", "site.js", "search.js"], (w) => {
  w.fetch = () => Promise.resolve({ json: () => Promise.resolve(JSON.parse(json)) });
});
const hd = home.document;
async function search(q) {
  hd.dispatchEvent(new home.KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
  if (hd.querySelector(".gw-search").hidden) hd.dispatchEvent(new home.KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 0));
  const input = hd.querySelector(".gw-search input");
  input.value = q;
  input.dispatchEvent(new home.Event("input"));
  const rows = [...hd.querySelectorAll(".gw-search-list a")].map((a) => ({
    t: a.querySelector(".t").textContent, k: a.querySelector(".k").textContent, d: a.querySelector(".d").innerHTML }));
  hd.dispatchEvent(new home.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  return rows;
}

(async () => {
  let r = await search("postpartum bleed");
  eq("site search: first result", r[0] && r[0].t, "Uterine Artery Embolization");
  eq("site search: reason line", r[0] && r[0].d, '<span class="why">Indication:</span> <mark>Postpartum</mark> <mark>hemorrhage</mark>');

  r = await search("ascites");
  eq("site search: ascites finds Paracentesis first", r[0] && r[0].t, "Paracentesis");

  r = await search("fibroid");
  const uae = r.find((x) => x.t === "Uterine Artery Embolization");
  eq("site search: fibroid finds UAE", !!uae, true);
  eq("site search: fibroid reason is its indication", uae && uae.d,
    '<span class="why">Indication:</span> Symptomatic <mark>fibroids</mark>: heavy menstrual bleeding or bulk symptoms');

  r = await search("uterine");
  const byName = r.find((x) => x.t === "Uterine Artery Embolization");
  eq("site search: name match keeps the summary line", byName && byName.d, "Placeholder summary for the condition search tests.");

  r = await search("gi bleed");
  eq("site search: 'gi bleed' lists the Guidelines entry named for it, then the guide", r.slice(0, 2).map((x) => x.t),
    ["GI bleeding embolization", "Placeholder Embolization Guide"]);
  eq("site search: papers come after the site's own pages", r.findIndex((x) => / paper$/.test(x.k)) >= 2, true);

  r = await search("zebrafish");
  eq("site search: a word late in the summary finds the guide", r.map((x) => x.t), ["Placeholder Guide Without Indications"]);

  r = await search("ascites knee");
  eq("site search: nothing for words that don't meet", r.length, 0);

  console.log(fails ? fails + " failed" : "all passed");
  fs.rmSync(path.dirname(OUT), { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})();
