// End-to-end check of "Rehearse the steps" on a built guide page, in jsdom (a browser DOM
// without layout or pixels). Builds the page with build.py from a long test guide, runs the
// page's real site.js and rehearse.js, and clicks through a full pass.
//
// Needs jsdom, which the repo doesn't install:  npm install --no-save jsdom
// then:                                         node tests/rehearse_dom.test.js
// Without jsdom it prints a note and exits 0, so CI that installs nothing still passes.
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");
let JSDOM;
try { ({ JSDOM } = require("jsdom")); } catch (err) {
  console.log("skipped: jsdom not installed (npm install --no-save jsdom)");
  process.exit(0);
}
const ROOT = path.join(__dirname, "..");

// A test guide shaped like the longest real ones: 22 Clinician steps with a group label,
// nested bullets, a warning and a pearl. The text is placeholder, not clinical content.
const long = ["Preparation:"];
for (let i = 1; i <= 22; i++) {
  if (i === 6) long.push("Warning: Placeholder warning step " + i + ".");
  else if (i === 12) long.push("Pearl: Placeholder pearl step " + i + ".");
  else if (i % 5 === 0) long.push("Placeholder step " + i + " with sub-points.\n- First sub-point.\n- Second sub-point.");
  else long.push("Placeholder step " + i + ", long enough to wrap onto a second line on a phone screen.");
}
const guide = {
  name: "Test Guide", category: "MSK", slug: "test-guide", _stem: "test-guide", iconName: "", author: {},
  equipment: [], figures: [], videos: [], references: [],
  hy: { description: "Test.", steps: ["One.", "Two.", "Three."] },
  student: { steps: ["Only step."] },
  clinician: { steps: long },
};
const html = execFileSync("python3", ["-c",
  "import json,sys; sys.path.insert(0, sys.argv[1]); import build; print(build.build_article(json.loads(sys.argv[2]), {}))",
  ROOT, JSON.stringify(guide)], { encoding: "utf8" }).replace(/<script[^>]*\bsrc=[^>]*><\/script>/g, "");

const dom = new JSDOM(html, { runScripts: "outside-only", url: "https://guidewireapp.com/articles/test-guide/" });
const w = dom.window, d = w.document;
w.matchMedia = () => ({ matches: false, addEventListener() {} });
w.IntersectionObserver = class { observe() {} };
w.Element.prototype.scrollIntoView = function () {};
for (const f of ["site.js", "rehearse.js"]) w.eval(fs.readFileSync(path.join(ROOT, "static", f), "utf8"));

let fails = 0;
const ok = (label, cond) => { if (!cond) fails++; console.log((cond ? "ok  " : "FAIL") + "  " + label); };
const bar = d.querySelector("[data-rehearse]");
const q = (s) => bar.querySelector(s);
const status = () => q("[data-rh-status]").textContent;
const sec = d.getElementById("technique");
const steps = () => Array.from(sec.querySelector("[data-level]:not([hidden]) ol.steps").children)
  .filter((li) => !li.classList.contains("list-label"));
const text = (el) => el.textContent.replace(/\s+/g, " ").trim();
const pick = (lvl) => d.querySelector(`[data-level-btn="${lvl}"]`).click();

// Student level has one step: no bar.
pick("student");
ok("no bar for a one-step level", bar.hidden);

pick("clinician");
ok("bar shown for 22 steps", !bar.hidden);
ok("idle prompt", status() === "Cover the steps and recall each one before you reveal it.");
const before = text(sec.querySelector('[data-level="clinician"]'));

q("[data-rh-start]").click();
const s = steps();
ok("22 steps covered", s.length === 22 && s.every((li) => li.classList.contains("rh-covered")));
ok("group label left visible", !sec.querySelector('[data-level="clinician"] li.list-label.rh-covered'));
ok("cover names step 12", s[11].querySelector(".rh-cover").textContent === "Step 12: recall it, then tap to show");
ok("starts at 0 of 22", status() === "0 of 22 steps shown");

q("[data-rh-next]").click();
ok("next shows step 1 with grade chips", !s[0].classList.contains("rh-covered") && s[0].querySelectorAll(".rh-grade button").length === 2);
ok("the shown step is read out, focus stays on the button", q("[data-rh-say]").textContent.startsWith("Step 1: ") && !/Did you have it/.test(q("[data-rh-say]").textContent) && d.activeElement === q("[data-rh-next]"));
s[9].querySelector(".rh-cover").click();
ok("tapping a cover moves focus to its step", d.activeElement === s[9]);
ok("tapping a cover shows that step", !s[9].classList.contains("rh-covered"));
ok("nested bullets come back", s[9].querySelectorAll("ul li").length === 2);
ok("progress 2 of 22", status() === "2 of 22 steps shown");
pick("clinician");
ok("tapping the current level keeps the pass going", status() === "2 of 22 steps shown" && s[2].classList.contains("rh-covered"));
for (let i = 0; i < 25; i++) q("[data-rh-next]").click();
ok("next button gone once all shown", q("[data-rh-next]").hidden);
ok("focus goes to the last step when the button goes", d.activeElement === s[21]);
ok("asks to mark", status() === "All 22 shown. Mark each one to see your score.");

const miss = [3, 6, 12, 20];
s.forEach((li, i) => li.querySelector(`.rh-grade [data-g="${miss.includes(i + 1) ? 0 : 1}"]`).click());
ok("score names missed steps", status() === "You had 18 of 22 steps. Review steps 3, 6, 12 and 20.");
ok("nothing left for screen readers once scored", q("[data-rh-say]").textContent === "");
ok("missed steps tinted", s[2].dataset.rh === "missed" && s[0].dataset.rh === "had");
const rec = JSON.parse(w.localStorage.getItem("gw-rehearse:test-guide:clinician"));
ok("full pass saved", rec.had === 18 && rec.total === 22 && typeof rec.at === "number");
ok("start becomes Rehearse again", q("[data-rh-start]").textContent === "Rehearse again");
ok("missed-steps button offered", !q("[data-rh-missed]").hidden);

// Changing a mark after the score is shown updates it without pulling focus (and the page) to the bar.
let jumps = 0;
q("[data-rh-status]").addEventListener("focus", () => jumps++);
s[2].querySelector('.rh-grade [data-g="1"]').focus();  // as a real click does
s[2].querySelector('.rh-grade [data-g="1"]').click();
ok("changed mark updates the score", status() === "You had 19 of 22 steps. Review steps 6, 12 and 20.");
ok("changed mark doesn't move the reader", jumps === 0);
s[2].querySelector('.rh-grade [data-g="0"]').click();

// Warning and Pearl labels keep their color: a rule that sets it must still match them.
const colorRules = fs.readFileSync(path.join(ROOT, "static", "style.css"), "utf8")
  .match(/[^{}]+(?=\{ color: var\(--c-call\); \})/g).map((r) => r.trim());
ok("callout labels keep their color", [5, 11].every((i) => {
  const label = s[i].querySelector("strong");
  return label && colorRules.some((r) => label.matches(r));
}));

q("[data-rh-missed]").click();
const covered = steps().filter((li) => li.classList.contains("rh-covered"));
ok("only the 4 missed are covered", covered.length === 4);
ok("they keep their numbers", covered.map((li) => li.querySelector(".rh-cover").textContent.split(":")[0]).join() === "Step 3,Step 6,Step 12,Step 20");
for (let i = 0; i < 4; i++) q("[data-rh-next]").click();
covered.forEach((li, i) => li.querySelector(`.rh-grade [data-g="${i === 2 ? 0 : 1}"]`).click());
ok("finishing a new pass goes to the score", jumps === 1);
ok("missed pass score", status() === "You had 3 of 4 steps. Review step 12.");
ok("missed pass doesn't replace the full score", JSON.parse(w.localStorage.getItem("gw-rehearse:test-guide:clinician")).total === 22);

q("[data-rh-start]").click();
q("[data-rh-stop]").click();
ok("stop shows every step, no controls left", steps().every((li) => !li.classList.contains("rh-covered") && !li.querySelector(".rh-cover, .rh-grade")));
ok("guide text unchanged", text(sec.querySelector('[data-level="clinician"]')) === before);
ok("last result shown on return", /^Last time: 18 of 22 steps \(\w{3} \d{1,2}\)$/.test(status()));

ok("the steps still missed are offered again", !q("[data-rh-missed]").hidden && q("[data-rh-missed]").dataset.missed === "12");
q("[data-rh-missed]").click();
q("[data-rh-stop]").click();
ok("also after stopping the practice", !q("[data-rh-missed]").hidden);

q("[data-rh-missed]").click();
const recKey = "gw-rehearse:test-guide:clinician";
w.localStorage.setItem(recKey, JSON.stringify({ had: 20, total: 22, at: 5, missed: [4, 6] }));  // another tab's newer pass
q("[data-rh-next]").click();
steps()[11].querySelector('.rh-grade [data-g="1"]').click();
ok("an older practice doesn't touch a newer pass", JSON.parse(w.localStorage.getItem(recKey)).missed.join() === "4,6");

q("[data-rh-start]").click();
q("[data-rh-next]").click();
steps()[0].querySelector('.rh-grade [data-g="1"]').click();
pick("hy");
ok("switching level shows the other level's bar", !q("[data-rh-idle]").hidden && q("[data-rh-live]").hidden);
ok("other level has no saved result", status().startsWith("Cover the steps") && q("[data-rh-missed]").hidden);
pick("clinician");
ok("coming back carries on the pass", status() === "1 of 22 steps shown" && steps()[0].dataset.rh === "had" && !q("[data-rh-live]").hidden);
for (let i = 0; i < 9; i++) q("[data-rh-next]").click();
ok("sub-items are read with pauses", /;|[.:] /.test(q("[data-rh-say]").textContent) && !/[a-z][A-Z]/.test(q("[data-rh-say]").textContent));
console.log("      " + q("[data-rh-say]").textContent);
q("[data-rh-stop]").click();
ok("stop still restores the text", text(sec.querySelector('[data-level="clinician"]')) === before);

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
