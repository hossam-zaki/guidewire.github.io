// End-to-end check of contributor pages and "Cite this guide" in jsdom (a browser DOM without layout
// or pixels). Builds the whole site with build.py from the placeholder guides in
// tests/fixtures/contributors/, then runs the real cite.js on a built guide and contributor page.
//
// Needs jsdom, which the repo doesn't install:  npm install --no-save jsdom
// then:                                         node tests/cite_dom.test.js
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

function buildSite(base) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "gw-cite-")) + "/public";
  execFileSync("python3", ["-c", [
    "import sys, contextlib, io",
    "from pathlib import Path",
    "sys.path.insert(0, sys.argv[1])",
    "import build",
    "build.ARTICLES_DIR = Path(sys.argv[1]) / 'tests' / 'fixtures' / 'contributors'",
    "build.OUT = Path(sys.argv[2]); build.ROOT = build.OUT.parent",
    "sys.argv = ['build.py'] + (['--base-path', sys.argv[3]] if sys.argv[3] else [])",
    "with contextlib.redirect_stdout(io.StringIO()): build.main()",
  ].join("\n"), ROOT, out, base || ""]);
  return out;
}
const OUT = buildSite("");

let fails = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")"));
}

// A built page with cite.js run, and a clipboard that records what was written (or refuses).
function page(out, rel, clipboard) {
  const html = fs.readFileSync(path.join(out, rel), "utf8").replace(/<script[^>]*\bsrc=[^>]*><\/script>/g, "");
  const dom = new JSDOM(html, { runScripts: "outside-only", url: "https://guidewireapp.com/" + rel.replace(/index\.html$/, "") });
  const w = dom.window;
  w.copied = [];
  Object.defineProperty(w.navigator, "clipboard", { value: clipboard === "blocked"
    ? { writeText: () => Promise.reject(new Error("blocked")) }
    : { writeText: (t) => { w.copied.push(t); return Promise.resolve(); } } });
  w.eval(fs.readFileSync(path.join(out, "assets", "cite.js"), "utf8"));
  return w;
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const today = (() => {
  const d = new Date(), m = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return m[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear();
})();

(async () => {
  // ---- guide page
  let w = page(OUT, "articles/test-drainage/index.html");
  let d = w.document, btn = d.querySelector(".cite-btn");
  eq("button shown once the script runs", btn.hidden, false);
  eq("names link to pages", [...d.querySelectorAll(".byline .author a")].map((a) => a.getAttribute("href")),
     ["/contributors/alex-trainee/", "/contributors/riley-resident/", "/contributors/morgan-faculty/"]);
  const panel = d.getElementById(btn.getAttribute("aria-controls"));
  eq("panel starts closed", [panel.hidden, btn.getAttribute("aria-expanded")], [true, "false"]);
  eq("panel sits right under the byline", panel.previousElementSibling.className, "byline");
  btn.click(); await tick();
  const want = "Trainee A, Resident R, Faculty M. Placeholder Drainage Guide. guidewIRe. Accessed " + today + ". https://guidewireapp.com/articles/test-drainage/";
  eq("open shows the citation", panel.querySelector(".cite-text").textContent, want);
  eq("open copies it", w.copied, [want]);
  eq("says it copied", panel.querySelector(".cite-status").textContent, "Copied. Paste it into your CV or reference list.");
  eq("expanded", btn.getAttribute("aria-expanded"), "true");
  panel.querySelector("[data-cite-copy]").click(); await tick();
  eq("copy button copies again", w.copied.length, 2);
  btn.click(); await tick();
  eq("second click closes without copying", [panel.hidden, w.copied.length, btn.getAttribute("aria-expanded")], [true, 2, "false"]);

  // eight authors: et al
  w = page(OUT, "articles/test-many-authors/index.html");
  w.document.querySelector(".cite-btn").click(); await tick();
  eq("more than six authors", w.copied[0].split(". ")[0], "Trainee A, Resident R, One C, et al");

  // particles, accents, credentials dropped
  w = page(OUT, "articles/test-biopsy/index.html");
  w.document.querySelector(".cite-btn").click(); await tick();
  eq("particles and accents", w.copied[0].split(". ")[0], "Fellow SH, van der Placeholder J-L, Núñez-Test J");

  // clipboard blocked: the text is selected instead
  w = page(OUT, "articles/test-drainage/index.html", "blocked");
  w.document.querySelector(".cite-btn").click(); await tick(); await tick();
  eq("blocked clipboard: tells the reader", w.document.querySelector(".cite-status").textContent.startsWith("Copying is blocked here."), true);
  eq("blocked clipboard: text selected", w.getSelection().toString().startsWith("Trainee A"), true);

  // ---- contributor page
  w = page(OUT, "contributors/alex-trainee/index.html");
  d = w.document;
  const box = d.querySelector("[data-cite-all]");
  eq("citations section shown", box.hidden, false);
  const items = [...box.querySelectorAll(".cite-list li")].map((li) => li.textContent);
  eq("one citation per guide", items.length, 3);
  eq("first citation", items[0], want);
  d.querySelector("[data-cite-copy-all]").click(); await tick();
  eq("copy all: one per line", w.copied, [items.join("\n")]);
  eq("copy all: says how many", d.querySelector(".cite-all .cite-status").textContent, "Copied all 3 citations, one per line.");
  eq("guide cards listed", [...d.querySelectorAll(".cards .card h3")].map((h) => h.textContent),
     ["Placeholder Drainage Guide", "Placeholder Embolization Guide", "Placeholder Guide With Eight Authors"]);

  // page left open past midnight: copying uses the new date, in the list too
  w.eval("var RealDate = Date; Date = function () { return new RealDate(2030, 0, 2); };");
  d.querySelector("[data-cite-copy-all]").click(); await tick();
  eq("copy all: dated the day it's copied", w.copied[1].split("Accessed January 2, 2030.").length - 1, 3);
  eq("copy all: list matches what was copied", [...box.querySelectorAll(".cite-list li")].map((li) => li.textContent).join("\n"), w.copied[1]);

  // ---- no script: nothing to press
  const raw = fs.readFileSync(path.join(OUT, "articles/test-drainage/index.html"), "utf8");
  eq("button hidden without the script", /class="cite-btn"[^>]*\bhidden>/.test(raw), true);

  // ---- built under a subfolder (GitHub Pages project site): links and cited address carry it
  const SUB = buildSite("/guidewire.github.io");
  const sub = fs.readFileSync(path.join(SUB, "articles/test-drainage/index.html"), "utf8");
  eq("subfolder: byline link", sub.includes('href="/guidewire.github.io/contributors/alex-trainee/"'), true);
  const subPerson = fs.readFileSync(path.join(SUB, "contributors/alex-trainee/index.html"), "utf8");
  eq("subfolder: cited address", subPerson.includes("https://guidewireapp.com/guidewire.github.io/articles/test-drainage/"), true);

  if (fails) { console.log(fails + " failed"); process.exit(1); }
  console.log("all passed");
})();
