// Checks for the shared word matching (static/match.js). Run: node tests/match.test.js
globalThis.window = globalThis.self = globalThis;
const path = require("path");
require(path.join(__dirname, "..", "static", "match.js"));
const M = globalThis.GWMatch;
let fails = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")"));
}
const has = (text, q) => M.all(M.norm(text), M.parse(q));

// Parsing
eq("empty query has no words", M.parse("   "), []);
eq("punctuation splits words", M.parse("GI, bleed!").length, 2);
eq("unknown word stays itself", M.parse("ascites"), [["ascites"]]);
eq("known word brings its group", M.parse("bleed")[0].includes("hemorrhage"), true);
eq("case and accents ignored", M.parse("HÉMOPTYSIS"), [["hemoptysis", "haemoptysis"]]);
eq("hyphenated word kept whole", M.parse("end-stage")[0], ["end-stage"]);

// Matching
eq("every word must match", has("acute lower gastrointestinal hemorrhage", "gi bleed"), true);
eq("words in any order", has("acute lower gastrointestinal hemorrhage", "hemorrhage lower"), true);
eq("one missing word fails", has("acute lower gastrointestinal hemorrhage", "gi bleed knee"), false);
eq("abbreviation finds the phrase", has("hepatocellular carcinoma, BCLC B", "hcc"), true);
eq("phrase found from abbreviation text", has("TACE for HCC", "chemoembolization"), true);
eq("British spelling", has("massive haemoptysis", "hemoptysis"), true);
eq("organ adjective", has("renal biopsy", "kidney"), true);
eq("partial word still matches as before", has("paracentesis", "paracen"), true);
eq("empty query matches everything", has("anything", ""), true);
eq("short word must start a word", has("positive CT angiogram", "gi"), false);
eq("an abbreviation only matches as its own word: pe, pelvic", has("pelvic venous disease", "pe"), false);
eq("gi, given", has("given active bleeding", "gi bleed"), false);
eq("abbreviation next to punctuation", has("intermediate-risk (PE)", "pe"), true);
eq("abbreviation not marked inside a word", M.mark("Persistent PE", M.parse("pe")), "Persistent <mark>PE</mark>");
eq("other short words still match as a prefix", has("pelvic venous disease", "pel"), true);
eq("longer word still matches inside a word", has("chemoembolization", "embol"), true);
eq("short word not marked inside a word", M.mark("CT angiogram for GI bleeding", M.parse("gi")), "CT angiogram for <mark>GI</mark> bleeding");
eq("no false equivalence: fibroid is not ascites", has("symptomatic fibroids", "ascites"), false);

eq("equivalent not matched inside another word: kidney, adrenal", has("adrenal vein sampling", "kidney"), false);
eq("nor when typed: renal, adrenal", has("adrenal vein sampling", "renal"), false);
eq("equivalent not matched inside another word: hepatic, delivery", has("coil delivery system", "hepatic"), false);
eq("liver, delivery", has("coil delivery system", "liver"), false);
eq("adrenal still finds itself", has("adrenal vein sampling", "adrenal"), true);
eq("typed word still matches inside a longer one", has("transarterial chemoembolization", "embolization"), true);
eq("not marked inside another word", M.mark("Adrenal and renal", M.parse("kidney")), "Adrenal and <mark>renal</mark>");

// Groups: one word belongs to one group only, so a word's meaning never depends on list order.
const seen = {};
let dup = [];
M.GROUPS.forEach((g) => g.forEach((w) => { if (seen[w]) dup.push(w); seen[w] = 1; }));
eq("no word in two groups", dup, []);
eq("every group word is lower case", M.GROUPS.flat().filter((w) => w !== w.toLowerCase()), []);

// A guide's own text plus its indications
const ind = ["may be preferred for luminal gi malignancies", "high bleeding risk"];
eq("words from two indications don't add up", M.guide("pe thrombectomy", ind, M.parse("gi bleed")), false);
eq("both words in one indication", M.guide("test guide", ["lower gastrointestinal hemorrhage"], M.parse("gi bleed")), true);
eq("one word in the guide's text, one in an indication", M.guide("hemorrhoidal artery embolization abdominal/gi", ind, M.parse("gi bleed")), true);
eq("no indications: the text alone decides", [M.guide("coil", undefined, M.parse("coil")), M.guide("coil", undefined, M.parse("stent"))], [true, false]);

// Best line
const lines = ["Symptomatic fibroids: heavy menstrual bleeding", "Adenomyosis", "Postpartum hemorrhage"];
eq("best line has most words", M.bestLine(lines, M.parse("postpartum bleed")).line, "Postpartum hemorrhage");
eq("ties go to the shorter line", M.bestLine(["Massive bleeding after biopsy", "Acute bleeding"], M.parse("bleeding")).line, "Acute bleeding");
eq("no hit gives null", M.bestLine(lines, M.parse("knee")), null);
eq("no lines gives null", M.bestLine(undefined, M.parse("knee")), null);

// Snippet
const long = "Patients who have already had two failed attempts at conservative management and now present with acute lower gastrointestinal hemorrhage on CT angiography";
const sn = M.snippet(long, M.parse("hemorrhage"), 60);
eq("snippet keeps the matched word", sn.includes("hemorrhage"), true);
eq("snippet marks a cut start", sn.startsWith("…"), true);
eq("snippet stays near its length", sn.length <= 64, true);
eq("short line unchanged", M.snippet("Adenomyosis", M.parse("adeno"), 60), "Adenomyosis");
eq("match at the start keeps the start", M.snippet(long, M.parse("patients"), 60).startsWith("Patients"), true);

// Marking
eq("marks the equivalent that matched", M.mark("Postpartum hemorrhage", M.parse("bleed")), "Postpartum <mark>hemorrhage</mark>");
eq("keeps original case", M.mark("HCC", M.parse("hcc")), "<mark>HCC</mark>");
eq("escapes text", M.mark("<b>bleed</b>", M.parse("bleed")), "&lt;b&gt;<mark>bleed</mark>&lt;/b&gt;");
eq("never marks inside an entity", M.mark("a & b", M.parse("amp")), "a &amp; b");
eq("accented text marked in place", M.mark("Hémorragie hemorrhage", M.parse("hemorrhage")), "Hémorragie <mark>hemorrhage</mark>");
eq("longest equivalent wins", M.mark("pulmonary embolism", M.parse("pe")), "<mark>pulmonary embolism</mark>");
eq("one-letter words not marked", M.mark("a b c", M.parse("b")), "a b c");

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
