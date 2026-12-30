// End-to-end check of Name that device (/supply-room/quiz/) in jsdom (a browser DOM without
// layout or pixels). Builds the whole site with build.py from the placeholder devices in
// tests/fixtures/quiz/, then runs the real quiz.js on the built page and plays rounds.
//
// Needs jsdom, which the repo doesn't install:  npm install --no-save jsdom
// then:                                         node tests/quiz_dom.test.js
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
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "gw-quiz-")) + "/public";
execFileSync("python3", ["-c", [
  "import sys, contextlib, io",
  "from pathlib import Path",
  "sys.path.insert(0, sys.argv[1])",
  "import build",
  "build.ARTICLES_DIR = Path(sys.argv[1]) / 'tests' / 'fixtures' / 'search'",
  "build.SUPPLY_DIR = Path(sys.argv[1]) / 'tests' / 'fixtures' / 'quiz'",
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

const HTML = fs.readFileSync(path.join(OUT, "supply-room/quiz/index.html"), "utf8").replace(/<script[^>]*\bsrc=[^>]*><\/script>/g, "");
const DATA = JSON.parse(HTML.match(/data-quiz-data>([\s\S]*?)<\/script>/)[1]);

// The built page with its scripts run in order, as a browser would.
function open(query) {
  const dom = new JSDOM(HTML, { runScripts: "outside-only", url: "https://guidewireapp.com/supply-room/quiz/" + (query || "") });
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.IntersectionObserver = class { observe() {} disconnect() {} };
  w.scrolled = [];
  w.HTMLElement.prototype.scrollIntoView = function (o) { w.scrolled.push(this.className + " " + o.block); };
  ["config.js", "match.js", "site.js", "quiz.js"].forEach((s) => w.eval(fs.readFileSync(path.join(OUT, "assets", s), "utf8")));
  return w;
}

const byName = Object.fromEntries(DATA.map((q) => [q.name, q]));
const $ = (w, s) => w.document.querySelector(s);
const $$ = (w, s) => [...w.document.querySelectorAll(s)];
const steps = (w) => $$(w, ".quiz-step");
const photoDevice = (w) => DATA.find((q) => q.img === $(w, ".quiz-photo img").getAttribute("src"));
function answer(w, stepIndex, right) {
  const q = photoDevice(w);
  const want = stepIndex === 0 ? q.name : q.use;
  const buttons = [...steps(w)[stepIndex].querySelectorAll(".quiz-option")];
  const b = buttons.find((x) => (x.querySelector(".quiz-text").textContent === want) === right);
  b.click();
  return q;
}

// ---------- First question ----------
let w = open();
eq("starts on device 1 of 10", $(w, ".quiz-top span").textContent, "Device 1 of 10");
eq("focus left alone when the page opens", w.document.activeElement === w.document.body, true);
eq("one question shown first: the name", steps(w).length, 1);
eq("asks what the device is", $(w, ".quiz-ask").textContent, "What is this device?");
eq("four name choices", $$(w, ".quiz-step .quiz-option").length, 4);
eq("photo alt doesn't give the answer", $(w, ".quiz-photo img").alt.includes(photoDevice(w).name), false);
eq("photo credit shown", $(w, ".quiz-figure figcaption").textContent.startsWith("Image: " + photoDevice(w).credit), true);
eq("credit links to the image's source", $(w, ".quiz-figure figcaption a").href, photoDevice(w).src);
eq("no explanation before answering", $(w, ".quiz-explain"), null);

// Wrong name: the pick turns red, the answer green, all locked, use question appears.
let q = answer(w, 0, false);
let opts = $$(w, ".quiz-step")[0].querySelectorAll(".quiz-option");
eq("all name choices locked", [...opts].every((b) => b.disabled), true);
eq("one marked right", [...opts].filter((b) => b.classList.contains("is-right")).length, 1);
eq("one marked as the wrong pick", [...opts].filter((b) => b.classList.contains("is-wrong")).length, 1);
eq("verdict names the device", steps(w)[0].querySelector(".quiz-verdict").textContent, "Not quite. The answer is " + q.name + ".");
eq("use question follows", steps(w).length, 2);
eq("asks which description fits", steps(w)[1].querySelector(".quiz-ask").textContent, "Which description fits?");
eq("four use choices", steps(w)[1].querySelectorAll(".quiz-option").length, 4);
eq("focus moves to the use question, not a choice", w.document.activeElement === steps(w)[1].querySelector(".quiz-ask"), true);
eq("use question scrolled into view", w.scrolled, ["quiz-step nearest"]);

// Right use: explanation with link, subcategory and pearl (when the device has one).
answer(w, 1, true);
eq("use verdict", steps(w)[1].querySelector(".quiz-verdict").textContent, "Right. That's the one.");
eq("explanation links to the device page", $(w, ".quiz-explain h3 a").getAttribute("href"), q.url);
eq("explanation doesn't repeat the description just answered", $(w, ".quiz-explain").textContent.includes(q.use), false);
eq("pearl shown when the device has one", !!$(w, ".quiz-pearl"), !!q.pearl);
eq("next button", $(w, "[data-quiz-next]").textContent, "Next device");
eq("focus on next", w.document.activeElement === $(w, "[data-quiz-next]"), true);
eq("explanation scrolled into view", w.scrolled.pop(), "quiz-explain nearest");
eq("score waits for the next device", $(w, ".quiz-score").textContent, "0 of 0 right");
$(w, "[data-quiz-next]").click();
eq("focus moves to the next device's question", w.document.activeElement === $(w, ".quiz-ask"), true);
eq("device 2 of 10", $(w, ".quiz-top span").textContent, "Device 2 of 10");
eq("score after device 1", $(w, ".quiz-score").textContent, "1 of 2 right");
q = answer(w, 0, true);
eq("right name verdict", steps(w)[0].querySelector(".quiz-verdict").textContent, "Right. " + q.name + ".");
answer(w, 1, false);
eq("wrong use verdict gives the use", steps(w)[1].querySelector(".quiz-verdict").textContent, "Not quite. The answer is: " + q.use.replace(/[.!?]$/, "") + ".");

// ---------- A whole round, keyboard only ----------
w = open();
const seen = [];
function keyPress(win, key) { win.document.dispatchEvent(new win.KeyboardEvent("keydown", { key, bubbles: true })); }
for (let i = 0; i < 10; i++) {
  const dev = photoDevice(w);
  seen.push(dev.id);
  // Press the number of the right name, then the number of a wrong use on even devices.
  const nameIdx = [...steps(w)[0].querySelectorAll(".quiz-text")].findIndex((t) => t.textContent === dev.name);
  keyPress(w, String(nameIdx + 1));
  const useTexts = [...steps(w)[1].querySelectorAll(".quiz-text")].map((t) => t.textContent);
  const useIdx = i % 2 ? useTexts.indexOf(dev.use) : useTexts.findIndex((t) => t !== dev.use);
  keyPress(w, String(useIdx + 1));
  keyPress(w, "3");  // ignored once both are answered
  $(w, "[data-quiz-next]").click();
}
eq("ten different devices", new Set(seen).size, 10);
eq("round complete screen", $(w, ".quiz-done .eyebrow").textContent, "Round complete");
eq("score out of 20", $(w, ".quiz-done h2").textContent, "15 of 20");
eq("breakdown", $(w, ".quiz-done .lede").textContent, "You named 10 of 10 devices and matched 5 to their description.");
eq("five devices to look at again", $$(w, ".quiz-missed li").length, 5);
eq("missed list says which part", $(w, ".quiz-missed li .muted").textContent, " · missed the description");
eq("retry button counts them", $$(w, ".quiz-done .btn")[1].textContent, "Retry the 5 you missed");

// Retry the missed ones: a round of exactly those five.
const missedNames = $$(w, ".quiz-missed a").map((a) => a.textContent).sort();
$$(w, ".quiz-done .btn")[1].click();
eq("focus moves to the retry round's question", w.document.activeElement === $(w, ".quiz-ask"), true);
eq("retry round has five", $(w, ".quiz-top span").textContent, "Device 1 of 5");
const retried = [];
for (let i = 0; i < 5; i++) {
  retried.push(photoDevice(w).name);
  answer(w, 0, true); answer(w, 1, true);
  $(w, "[data-quiz-next]").click();
}
eq("retry round is the missed devices", retried.sort(), missedNames);
eq("perfect round", $(w, ".quiz-done h2").textContent, "10 of 10");
eq("no retry button when nothing missed", $$(w, ".quiz-done .btn").length, 1);
eq("no missed list", $(w, ".quiz-missed"), null);
$(w, ".quiz-done .btn").click();
eq("new round starts over", $(w, ".quiz-top span").textContent, "Device 1 of 10");

// ---------- Category chips ----------
w = open();
$(w, '[data-quiz-cat="Wires"]').click();
const wires = DATA.filter((x) => x.cat === "Wires").length;
eq("wires round holds every wire", $(w, ".quiz-top span").textContent, "Device 1 of " + wires);
eq("chip pressed", $(w, '[data-quiz-cat="Wires"]').getAttribute("aria-pressed"), "true");
eq("All released", $(w, '[data-quiz-cat="all"]').getAttribute("aria-pressed"), "false");
eq("address remembers the shelf", w.location.search, "?cat=Wires");
let allWires = true;
for (let i = 0; i < wires; i++) {
  allWires = allWires && photoDevice(w).cat === "Wires";
  answer(w, 0, true); answer(w, 1, true); $(w, "[data-quiz-next]").click();
}
eq("only wires asked", allWires, true);
$(w, '[data-quiz-cat="all"]').click();
eq("back to all clears the address", w.location.search, "");

w = open("?cat=Wires");
eq("link with ?cat= opens that shelf", photoDevice(w).cat, "Wires");
eq("its chip pressed", $(w, '[data-quiz-cat="Wires"]').getAttribute("aria-pressed"), "true");
w = open("?cat=Nonsense");
eq("unknown ?cat= falls back to all", $(w, '[data-quiz-cat="all"]').getAttribute("aria-pressed"), "true");

// ---------- Devices whose photo shows their name are never asked, only offered as wrong choices ----------
w = open();
const never = DATA.filter((x) => !x.ask).map((x) => x.name);
let askedNever = false, offeredNever = false;
for (let r = 0; r < 150; r++) {
  askedNever = askedNever || !photoDevice(w).ask;
  offeredNever = offeredNever || $$(w, ".quiz-text").some((t) => never.includes(t.textContent));
  $(w, '[data-quiz-cat="all"]').click();
}
eq("the test data has some", never.length > 0, true);
eq("never asked", askedNever, false);
eq("still offered as wrong choices", offeredNever, true);

// ---------- Keys don't fire while typing in the site search ----------
w = open();
const input = w.document.createElement("input");
w.document.body.appendChild(input);
input.dispatchEvent(new w.KeyboardEvent("keydown", { key: "1", bubbles: true }));
eq("typing a 1 in a box answers nothing", steps(w).length, 1);

// ---------- A held key answers one question, not the next one too ----------
w = open();
w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "1", bubbles: true }));
w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "1", bubbles: true, repeat: true }));
eq("held key leaves the use question open", [steps(w).length, $(w, ".quiz-explain")], [2, null]);

// ---------- Device text is shown as text, never as markup ----------
const evil = DATA.map((x, i) => i === 0 ? { ...x, name: "<img src=x onerror=alert(1)>Wire" } : x);
const html2 = HTML.replace(/(data-quiz-data>)[\s\S]*?(<\/script>)/, (m, a, b) => a + JSON.stringify(evil).replace(/<\//g, "<\\/") + b);
const dom2 = new JSDOM(html2, { runScripts: "outside-only", url: "https://guidewireapp.com/supply-room/quiz/" });
dom2.window.HTMLElement.prototype.scrollIntoView = function () {};
dom2.window.eval(fs.readFileSync(path.join(OUT, "assets", "quiz.js"), "utf8"));
let shownAsText = false;
for (let i = 0; i < 40 && !shownAsText; i++) {
  shownAsText = [...dom2.window.document.querySelectorAll(".quiz-text")].some((t) => t.textContent.startsWith("<img"));
  if (!shownAsText) { dom2.window.document.querySelector('[data-quiz-cat="all"]').click(); }
}
eq("a name with markup shows as plain text", shownAsText, true);
eq("and adds no image", dom2.window.document.querySelectorAll(".quiz-option img").length, 0);

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
