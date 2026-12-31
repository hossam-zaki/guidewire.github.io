// End-to-end check of "Suggest an edit" in jsdom (a browser DOM without layout or pixels). Builds
// the whole site with build.py from the placeholder guides in tests/fixtures/cite/, then runs the
// real edit.js on a built guide with a fake fetch, so nothing is ever sent anywhere.
//
// Needs jsdom, which the repo doesn't install:  npm install --no-save jsdom
// then:                                         node tests/edit_dom.test.js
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

function buildSite() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "gw-edit-")) + "/public";
  execFileSync("python3", ["-c", [
    "import sys, contextlib, io",
    "from pathlib import Path",
    "sys.path.insert(0, sys.argv[1])",
    "import build",
    "build.ARTICLES_DIR = Path(sys.argv[1]) / 'tests' / 'fixtures' / 'cite'",
    "build.OUT = Path(sys.argv[2]); build.ROOT = build.OUT.parent",
    "sys.argv = ['build.py']",
    "with contextlib.redirect_stdout(io.StringIO()): build.main()",
  ].join("\n"), ROOT, out]);
  return out;
}
const OUT = buildSite();

let fails = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")"));
}

// A built guide with config.js and edit.js run. respond: the HTTP status the fake Firestore gives.
function page(rel, respond) {
  const html = fs.readFileSync(path.join(OUT, rel), "utf8").replace(/<script[^>]*\bsrc=[^>]*><\/script>/g, "");
  const dom = new JSDOM(html, { runScripts: "outside-only", url: "https://guidewireapp.com/" + rel.replace(/index\.html$/, "") });
  const w = dom.window;
  w.sent = [];
  w.clock = 1767150000000;
  w.Date.now = () => w.clock;
  w.fetch = (url, opts) => { w.sent.push({ url, body: JSON.parse(opts.body) }); return Promise.resolve({ ok: respond === 200, status: respond }); };
  w.eval(fs.readFileSync(path.join(OUT, "assets", "config.js"), "utf8"));
  w.eval(fs.readFileSync(path.join(OUT, "assets", "edit.js"), "utf8"));
  return w;
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const isOpen = (dlg) => dlg.open || dlg.hasAttribute("open");

(async () => {
  let w = page("articles/test-drainage/index.html", 200);
  let d = w.document, scrolled = 0;
  w.Element.prototype.scrollIntoView = function () { scrolled++; };
  const btn = d.querySelector(".edit-btn"), endLink = d.querySelector('a[data-edit-open="end"]');
  const dlg = d.querySelector(".edit-dialog"), form = dlg.querySelector("form"), f = form.elements;
  const status = dlg.querySelector("[data-edit-status]");
  eq("byline button shown once the script runs", btn.hidden, false);
  eq("dialog starts closed", isOpen(dlg), false);
  eq("sections from the table of contents, then 'something else'",
    Array.from(f.section.options).map((o) => o.value),
    ["", "overview", "workup", "equipment", "technique", "post", "references", "other"]);
  eq("guide name in the form", dlg.querySelector("[data-edit-guide]").textContent, "Placeholder Drainage Guide");

  // reading level comes from the level switch
  d.querySelector('[data-level-btn="student"]').setAttribute("aria-selected", "false");
  d.querySelector('[data-level-btn="clinician"]').setAttribute("aria-selected", "true");
  btn.click();
  eq("opens from the byline", isOpen(dlg), true);
  eq("says which version", dlg.querySelector("[data-edit-level]").textContent, "Clinician");
  eq("section to pick first", d.activeElement === f.section, true);

  // validation
  w.clock += 10000;
  form.dispatchEvent(new w.Event("submit", { cancelable: true })); await tick();
  eq("needs a section", status.textContent, "Choose the section your suggestion is about.");
  eq("shown right under the field", [f.section.closest("label").nextElementSibling === status, d.activeElement === f.section,
    f.section.getAttribute("aria-describedby")], [true, true, "edit-status"]);
  f.section.value = "technique";
  f.suggestion.value = "Step two should say which sheath size to use.";
  f.email.value = "not-an-email";
  form.dispatchEvent(new w.Event("submit", { cancelable: true })); await tick();
  eq("bad email", [status.textContent, w.sent.length], ["Enter a valid email address, or leave it empty.", 0]);
  eq("moves to the next field with a problem", [f.email.closest("label").nextElementSibling === status, f.section.hasAttribute("aria-invalid"),
    f.email.getAttribute("aria-invalid"), scrolled > 1], [true, false, "true", true]);
  f.email.value = "Reader@Example.org";
  f.source.value = "PMID 123";

  // honeypot: saves nothing, but keeps the text and offers the email in case autofill filled it
  f.website.value = "spam";
  form.dispatchEvent(new w.Event("submit", { cancelable: true })); await tick();
  eq("bot trap saves nothing", [w.sent.length, dlg.querySelector("[data-edit-done]").hidden], [0, true]);
  eq("bot trap keeps the text and offers the email", [f.suggestion.value, status.querySelector("a").textContent],
    ["Step two should say which sheath size to use.", "Email it to us instead"]);

  // a real send
  w = page("articles/test-drainage/index.html", 200); d = w.document;
  let D = d.querySelector(".edit-dialog"), F = D.querySelector("form"), S = D.querySelector("[data-edit-status]");
  d.querySelector('a[data-edit-open="end"]').click();
  F.elements.section.value = "technique";
  F.elements.suggestion.value = "Step two should say which sheath size to use.";
  F.elements.source.value = "PMID 123";
  F.dispatchEvent(new w.Event("submit", { cancelable: true })); await tick();
  eq("too quick after opening", [S.textContent, w.sent.length], ["That was quick! Check your suggestion, then send it again.", 0]);
  F.dispatchEvent(new w.Event("submit", { cancelable: true })); await tick();
  eq("still too quick straight after", w.sent.length, 0);
  w.clock += 3000;
  F.dispatchEvent(new w.Event("submit", { cancelable: true })); await tick(); await tick();
  eq("one document sent", w.sent.length, 1);
  eq("to edit_suggestions", /\/documents\/edit_suggestions\?key=/.test(w.sent[0].url), true);
  const doc = w.sent[0].body.fields;
  eq("what was saved", [doc.guide.stringValue, doc.guideTitle.stringValue, doc.section.stringValue, doc.level.stringValue,
    doc.from.stringValue, doc.source.stringValue, doc.email.stringValue],
    ["test-drainage", "Placeholder Drainage Guide", "technique", "student", "end", "PMID 123", ""]);
  eq("thank-you shown, form cleared", [D.querySelector("[data-edit-done]").hidden, F.hidden, F.elements.suggestion.value], [false, true, ""]);
  eq("send time remembered", JSON.parse(w.localStorage.getItem("gw-edit-sent")).length, 1);

  // pacing: a second one straight away waits
  d.querySelector(".edit-btn").click();
  w.clock += 5000;
  F.elements.section.value = "overview";
  F.elements.suggestion.value = "Another suggestion, sent too soon.";
  F.dispatchEvent(new w.Event("submit", { cancelable: true })); await tick();
  eq("paced", [S.textContent, w.sent.length], ["You just sent one. Please wait half a minute before sending another.", 1]);
  D.querySelector("[data-edit-close]").click();
  eq("closes", isOpen(D), false);

  // selected text is quoted and picks its section
  w = page("articles/test-drainage/index.html", 200); d = w.document;
  D = d.querySelector(".edit-dialog"); F = D.querySelector("form");
  const li = d.querySelector('#post div[data-level="student"] li');
  const r = d.createRange(); r.selectNodeContents(li);
  w.getSelection().removeAllRanges(); w.getSelection().addRange(r);
  d.dispatchEvent(new w.Event("selectionchange"));
  d.querySelector(".edit-btn").click();
  eq("section picked from the selection", F.elements.section.value, "post");
  eq("quote shown", [D.querySelector("[data-edit-quote]").hidden, D.querySelector("[data-edit-quote-text]").textContent],
    [false, "\u201c" + li.textContent.trim() + "\u201d"]);
  D.querySelector("[data-edit-quote-remove]").click();
  eq("quote removable", D.querySelector("[data-edit-quote]").hidden, true);

  // saving fails (rule not published yet): offer the email instead
  w = page("articles/test-drainage/index.html", 403); d = w.document;
  D = d.querySelector(".edit-dialog"); F = D.querySelector("form"); S = D.querySelector("[data-edit-status]");
  d.querySelector(".edit-btn").click();
  w.clock += 10000;
  F.elements.section.value = "equipment";
  F.elements.suggestion.value = "Add the 0.035 wire to the list.";
  F.dispatchEvent(new w.Event("submit", { cancelable: true })); await tick(); await tick();
  const mail = S.querySelector("a");
  eq("failure keeps the text", [F.hidden, F.elements.suggestion.value], [false, "Add the 0.035 wire to the list."]);
  eq("failure offers email", mail && mail.textContent, "Email it to us instead");
  eq("email goes to the contact address", mail && mail.href.split("?")[0], "mailto:team@guidewireapp.com");
  eq("nothing remembered on failure", w.localStorage.getItem("gw-edit-sent"), null);

  // edited after it failed: the email and the copied text are the new version, in full when copied
  let copied = "";
  Object.defineProperty(w.navigator, "clipboard", { value: { writeText: (t) => { copied = t; return Promise.resolve(); } } });
  F.elements.suggestion.value = "z".repeat(3000);
  F.elements.source.value = "PMID 456";
  F.elements.section.value = "technique";
  const link = S.querySelector("a");
  link.addEventListener("click", (ev) => ev.preventDefault());
  link.click();
  eq("email carries changes made since it failed", [link.href.includes("zzz"), link.href.includes("PMID%20456"), link.href.includes("Technique")],
    [true, true, true]);
  S.querySelector(".edit-copy").click(); await tick();
  eq("full text copied", [copied.includes("z".repeat(3000)), copied.includes("Source: PMID 456")], [true, true]);

  // closed and reopened while the first is still sending: nothing newer can be typed, so nothing is lost
  w = page("articles/test-drainage/index.html", 200); d = w.document;
  D = d.querySelector(".edit-dialog"); F = D.querySelector("form"); S = D.querySelector("[data-edit-status]");
  let answer; w.fetch = (url, opts) => { w.sent.push(opts); return new Promise((r) => { answer = r; }); };
  d.querySelector(".edit-btn").click();
  w.clock += 10000;
  F.elements.section.value = "equipment";
  F.elements.suggestion.value = "Add the 0.035 wire to the list.";
  F.dispatchEvent(new w.Event("submit", { cancelable: true })); await tick();
  D.querySelector("[data-edit-close]").click();
  d.querySelector(".edit-btn").click();
  eq("locked while sending", [F.elements.suggestion.disabled, F.elements.suggestion.value, S.textContent],
    [true, "Add the 0.035 wire to the list.", "Sending\u2026"]);
  F.dispatchEvent(new w.Event("submit", { cancelable: true })); await tick();
  eq("not sent twice", w.sent.length, 1);
  answer({ ok: true, status: 200 }); await tick(); await tick();
  eq("then thanks, and the form is ready again", [D.querySelector("[data-edit-done]").hidden, F.elements.suggestion.disabled, F.elements.suggestion.value],
    [false, false, ""]);

  // no script: the end link is a plain link to the contribute page, and the byline button stays hidden
  const raw = fs.readFileSync(path.join(OUT, "articles/test-drainage/index.html"), "utf8");
  eq("byline button hidden without the script", /class="cite-btn edit-btn"[^>]*\bhidden>/.test(raw), true);
  eq("end link without the script", /<a href="\/contribute\/\?from=article:test-drainage" data-edit-open="end">/.test(raw), true);

  if (fails) { console.log(fails + " failed"); process.exit(1); }
  console.log("all passed");
})();
