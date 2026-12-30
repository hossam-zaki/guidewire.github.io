// Checks for the citation text (static/cite.js). Run: node tests/cite.test.js
globalThis.window = globalThis.self = globalThis;
const path = require("path");
require(path.join(__dirname, "..", "static", "cite.js"));
const C = globalThis.GWCite;
let fails = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")"));
}

// Names (AMA: surname, then initials with no periods)
eq("two words", C.amaName("Alex Trainee"), "Trainee A");
eq("middle name", C.amaName("Sun Ho Ahn"), "Ahn SH");
eq("hyphenated given name", C.amaName("Jean-Luc Picard"), "Picard J-L");
eq("hyphenated surname", C.amaName("Faisal Al-Qawasmi"), "Al-Qawasmi F");
eq("particle kept with surname", C.amaName("Jean-Luc van der Placeholder"), "van der Placeholder J-L");
eq("suffix after initials", C.amaName("John Smith Jr."), "Smith J Jr");
eq("roman numeral suffix", C.amaName("John Smith III"), "Smith J III");
eq("one word", C.amaName("Cher"), "Cher");
eq("accents kept", C.amaName("José Núñez-Test"), "Núñez-Test J");
eq("extra spaces and stray comma", C.amaName("  Alex   Trainee, "), "Trainee A");
eq("lower-case given name", C.amaName("alex trainee"), "trainee A");
eq("empty", C.amaName(""), "");
eq("curly-quoted nickname left out", C.amaName("Alex “Sam” Faculty"), "Faculty A");
eq("straight-quoted nickname left out", C.amaName('Alex "Sam" Faculty'), "Faculty A");
eq("apostrophe in a surname kept", C.amaName("Alex O’Placeholder"), "O’Placeholder A");

// Author lists
eq("up to six listed", C.amaAuthors(["A One", "B Two", "C Three", "D Four", "E Five", "F Six"]),
   "One A, Two B, Three C, Four D, Five E, Six F");
eq("more than six: first three, et al", C.amaAuthors(["A One", "B Two", "C Three", "D Four", "E Five", "F Six", "G Seven"]),
   "One A, Two B, Three C, et al");
eq("blank names dropped", C.amaAuthors(["A One", "", "B Two"]), "One A, Two B");

// Whole citation
const d = new Date(2026, 11, 30);
eq("accessed date", C.accessed(d), "December 30, 2026");
eq("citation", C.citation({ a: ["Alex Trainee", "Morgan Faculty"], t: "Placeholder Drainage Guide", u: "https://guidewireapp.com/articles/test-drainage/" }, d),
   "Trainee A, Faculty M. Placeholder Drainage Guide. guidewIRe. Accessed December 30, 2026. https://guidewireapp.com/articles/test-drainage/");
eq("title ending in ? keeps it", C.citation({ a: ["A One"], t: "Why embolize?", u: "u" }, d),
   "One A. Why embolize? guidewIRe. Accessed December 30, 2026. u");
eq("no authors starts with the title", C.citation({ a: [], t: "Title", u: "u" }, d),
   "Title. guidewIRe. Accessed December 30, 2026. u");
eq("et al ends with a period", C.citation({ a: ["A One", "B Two", "C Three", "D Four", "E Five", "F Six", "G Seven"], t: "T", u: "u" }, d),
   "One A, Two B, Three C, et al. T. guidewIRe. Accessed December 30, 2026. u");

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
