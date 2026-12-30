// Checks for "Rehearse the steps" (static/rehearse.js). Run: node tests/rehearse.test.js
globalThis.window = globalThis.self = globalThis;
const path = require("path");
require(path.join(__dirname, "..", "static", "rehearse.js"));
const R = globalThis.GWRehearse;
let fails = 0;
function eq(label, got, want) { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")")); }

eq("key per guide and level", R.storageKey("uae", "hy"), "gw-rehearse:uae:hy");

const s = R.score([true, false, null, true, false]);
eq("counts had", s.had, 2);
eq("missed are step numbers", s.missed, [2, 5]);
eq("not done while a step is unmarked", s.done, false);
eq("done once all are marked", R.score([true, false]).done, true);
eq("missed-only pass keeps the page's numbers", R.score([false, true, false], [3, 7, 10]).missed, [3, 10]);

eq("all had", R.summaryText(R.score([true, true, true])), "You had all 3 steps.");
eq("one missed", R.summaryText(R.score([true, false, true])), "You had 2 of 3 steps. Review step 2.");
eq("several missed", R.summaryText(R.score([false, true, false, false], [3, 5, 7, 10])),
  "You had 1 of 4 steps. Review steps 3, 7 and 10.");

eq("progress while revealing", R.progressText(2, R.score([true, null, null])), "2 of 3 steps shown");
eq("progress when shown but unmarked", R.progressText(3, R.score([true, null, false])),
  "All 3 shown. Mark each one to see your score.");
eq("progress at the end is the score", R.progressText(2, R.score([true, true])), "You had both steps.");

eq("one step, had", R.summaryText(R.score([true], [12])), "You had it.");
eq("one step, missed", R.summaryText(R.score([false], [12])), "You missed it. Review step 12.");
eq("one step, covered", R.progressText(0, R.score([null], [12])), "0 of 1 step shown");
eq("one step, shown but unmarked", R.progressText(1, R.score([null], [12])), "Mark it to see your score.");

eq("last time with date", R.lastText({ had: 9, total: 12, at: Date.UTC(2026, 11, 22, 15) }), "Last time: 9 of 12 steps (Dec 22)");
eq("last time without a date", R.lastText({ had: 3, total: 4 }), "Last time: 3 of 4 steps");
eq("nothing saved", R.lastText(null), "");
eq("bad record ignored", R.lastText({ had: "x", total: 4 }), "");

eq("missed steps offered again", R.missedOf({ had: 2, total: 4, missed: [2, 4] }, 4), [2, 4]);
eq("not once the guide's list has changed length", R.missedOf({ had: 2, total: 4, missed: [2, 4] }, 5), []);
eq("results saved before this offer nothing", R.missedOf({ had: 2, total: 4 }, 4), []);
eq("junk step numbers ignored", R.missedOf({ had: 2, total: 4, missed: [0, "x", 3, 9] }, 4), [3]);

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
