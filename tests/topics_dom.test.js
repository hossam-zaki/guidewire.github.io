// End-to-end check of the open topics board in jsdom (a browser DOM without layout or pixels). Builds the
// whole site with build.py from the placeholder guides in tests/fixtures/cite/ and the placeholder topics in
// tests/fixtures/topics/, then runs the real config.js, site.js and topics.js on /contribute/: claim a
// topic, fill in the form and send it to a stand-in for Firestore.
//
// Needs jsdom, which the repo doesn't install:  npm install --no-save jsdom
// then:                                         node tests/topics_dom.test.js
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

const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "gw-topics-")) + "/public";
execFileSync("python3", ["-c", [
  "import sys, contextlib, io",
  "from pathlib import Path",
  "sys.path.insert(0, sys.argv[1])",
  "import build",
  "build.ARTICLES_DIR = Path(sys.argv[1]) / 'tests' / 'fixtures' / 'cite'",
  "build.TOPICS_FILE = Path(sys.argv[1]) / 'tests' / 'fixtures' / 'topics' / 'topics.json'",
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

// The built /contribute/ page with its scripts run. respond: the HTTP status the fake Firestore gives.
function open(query, respond) {
  const html = fs.readFileSync(path.join(OUT, "contribute", "index.html"), "utf8").replace(/<script[^>]*\bsrc=[^>]*><\/script>/g, "");
  const dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true, url: "https://guidewireapp.com/contribute/" + (query || "") });
  const w = dom.window;
  if (!w.matchMedia) w.matchMedia = () => ({ matches: false, addEventListener() {}, removeListener() {} });
  w.Element.prototype.scrollIntoView = function () { w.scrolled = (w.scrolled || 0) + 1; };
  w.sent = [];
  w.events = [];
  w.gtag = (kind, name, params) => w.events.push([name, params]);
  w.fetch = (url, opts) => { w.sent.push({ url, body: JSON.parse(opts.body) }); return Promise.resolve({ ok: respond === 200, status: respond }); };
  for (const f of ["config.js", "site.js", "topics.js"]) w.eval(fs.readFileSync(path.join(OUT, "assets", f), "utf8"));
  return w;
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const submit = async (w, form) => { form.dispatchEvent(new w.Event("submit", { cancelable: true })); await tick(); await tick(); };

(async () => {
  let w = open("?from=home-contributors", 200), d = w.document;
  const form = d.querySelector("form[data-apply]"), f = form.elements;
  const banner = d.querySelector("[data-apply-claim]"), status = form.querySelector(".signup-status");
  const claimBtn = d.querySelector('[data-topic-claim="test-open"]');
  eq("open topics have buttons, taken ones don't", Array.from(d.querySelectorAll("[data-topic-claim]")).map((b) => b.dataset.topicClaim),
    ["test-open", "test-open-two"]);
  eq("nothing claimed yet", banner.hidden, true);

  claimBtn.click();
  eq("claimed", [banner.hidden, banner.querySelector("[data-claim-title]").textContent, f.interests.value],
    [false, "Placeholder Open Topic", "Claim: Placeholder Open Topic"]);
  eq("address to share", w.location.search + w.location.hash, "?from=home-contributors&topic=test-open#apply");
  eq("cursor in Full name", d.activeElement === f.name, true);

  // editorial board only: a claim needs a writer
  d.querySelector('input[name=role][value="editor"]').checked = true;
  f.name.value = "Test Reader"; f.email.value = "Reader@Example.org"; f.training.value = "Attending"; f.institution.value = "Test University";
  await submit(w, form);
  eq("editor-only claim is stopped", [w.sent.length, /Claiming a topic means writing it/.test(status.textContent)], [0, true]);
  d.querySelector('input[name=role][value="both"]').checked = true;
  f.interests.value += "\nAlso happy to help with figures";
  await submit(w, form);
  eq("one application sent", w.sent.length, 1);
  eq("to the applications collection", /\/documents\/applications\?key=/.test(w.sent[0] && w.sent[0].url), true);
  const doc = w.sent[0].body.fields;
  eq("what was saved", [doc.role.stringValue, doc.source.stringValue, doc.interests.stringValue, doc.email.stringValue],
    ["both", "topic:test-open", "Claim: Placeholder Open Topic\nAlso happy to help with figures", "reader@example.org"]);
  eq("the same fields as before, nothing new", Object.keys(doc).sort(),
    ["createdAt", "email", "institution", "interests", "link", "message", "name", "role", "source", "training"]);
  eq("thanks names the topic", status.textContent, "Thanks! We've got your claim for Placeholder Open Topic. An editor will confirm it with you by email.");
  eq("form and claim cleared", [f.interests.value, banner.hidden, form.dataset.topic, claimBtn.textContent], ["", true, undefined, "Claim this topic"]);
  eq("analytics: topic id, never a name", w.events, [["topic_claim_start", { topic: "test-open" }], ["contributor_application", { role: "both", topic: "test-open" }]]);

  // an application with no claim is unchanged
  w = open("?from=home-contributors", 200); d = w.document;
  const F = d.querySelector("form[data-apply]");
  F.elements.name.value = "Test Reader"; F.elements.email.value = "reader@example.org"; F.elements.training.value = "Resident"; F.elements.institution.value = "Test U";
  await submit(w, F);
  eq("no claim: source from the link, as before", w.sent[0].body.fields.source.stringValue, "home-contributors");
  eq("no claim: usual thanks", F.querySelector(".signup-status").textContent, "Thanks! We've got your details and will be in touch.");

  // a shared claim link, then Remove
  w = open("?topic=test-open-two", 200); d = w.document;
  const G = d.querySelector("form[data-apply]");
  eq("claim link opens claimed", [G.dataset.topic, G.elements.interests.value], ["test-open-two", "Claim: Second Open Topic"]);
  d.querySelector("[data-claim-clear]").click();
  eq("Remove", [G.dataset.topic, G.elements.interests.value, d.querySelector("[data-apply-claim]").hidden, w.location.search], [undefined, "", true, ""]);

  // a taken topic in the address claims nothing
  w = open("?topic=test-drafting", 200);
  eq("taken topic ignored", w.document.querySelector("form[data-apply]").dataset.topic, undefined);

  console.log(fails ? `\n${fails} failed` : "\nall passed");
  process.exit(fails ? 1 : 0);
})();
