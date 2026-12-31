// Checks for the periprocedural lookup. Run: node tests/periprocedural.test.js
globalThis.window = globalThis.self = globalThis;
const path = require("path");
require(path.join(__dirname, "..", "static", "periprocedural.js"));
const P = globalThis.GWPeri;
const DATA = require(path.join(__dirname, "..", "static", "periprocedural.json"));
let fails = 0;
function eq(label, got, want) { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")")); }
const ids = (list) => list.map((x) => x.id);

eq("empty query lists every procedure", P.search(DATA.procedures, "").length, DATA.procedures.length);
eq("TIPS first for 'tips'", ids(P.search(DATA.procedures, "tips"))[0], "tips");
eq("brand name finds the drug", ids(P.search(DATA.drugs, "eliquis")), ["apixaban"]);
eq("Xarelto finds rivaroxaban", ids(P.search(DATA.drugs, "xarelto")), ["rivaroxaban"]);
eq("search terms find a procedure", ids(P.search(DATA.procedures, "flowtriever")), ["cdt"]);
eq("case and accents ignored", ids(P.search(DATA.drugs, "LOVENOX")), ["lmwh"]);
eq("all words must match", P.search(DATA.procedures, "port zzz").length, 0);
eq("high risk procedure gives one answer", P.guidance(DATA, "tips", "apixaban").map((g) => g.risk), ["high"]);
eq("low risk: apixaban continued", P.guidance(DATA, "paracentesis", "apixaban")[0].hold, "Continue.");
eq("unclassified gives both", P.guidance(DATA, "avs", "clopidogrel").map((g) => g.risk), ["low", "high"]);
eq("reversal carried", P.guidance(DATA, "organ-bx", "dabigatran")[0].reversal, "Idarucizumab, if the procedure is urgent.");
eq("CIRSE: UAE is low risk", P.guidance(DATA, "uae", "apixaban", "cirse").map((g) => g.risk), ["low"]);
eq("CIRSE: TIPS apixaban restart", P.guidance(DATA, "tips", "apixaban", "cirse")[0].restart, "48-72 h after.");
eq("CIRSE: no antiplatelet guidance", P.guidance(DATA, "tips", "clopidogrel", "cirse"), null);
eq("CIRSE: unclassified gives both", P.guidance(DATA, "cdt", "warfarin", "cirse").length, 2);
eq("unknown ids give null", P.guidance(DATA, "nope", "apixaban"), null);
eq("every threshold on one line is named, units kept",
  P.labLine([["INR", DATA.risk.low.inr], ["Platelets", DATA.risk.low.platelets]]),
  "INR: correct to within 2.0-3.0. Platelets: transfuse if under 20 x10^9/L.");
eq("CIRSE line keeps g/L", P.labLine([["INR", DATA.cirse.risk.low.inr], ["Hb", DATA.cirse.risk.low.hb]]),
  "INR: under 2.0 if on a vitamin K antagonist. Hb: over 70 g/L if asymptomatic.");
eq("ranges stay on one line", P.keepRanges("within 2.0-3.0. Stop 4-6 h, 24-48 h, 1.5-3 g"),
  'within <span class="nb">2.0-3.0</span>. Stop <span class="nb">4-6</span> h, <span class="nb">24-48</span> h, <span class="nb">1.5-3</span> g');

// Unverified values must never be returned.
const copy = JSON.parse(JSON.stringify(DATA));
copy.drugs.find((d) => d.id === "warfarin").verified = false;
copy.procedures.find((p) => p.id === "tips").bleeding.verified = false;
eq("unverified drug hidden from search", ids(P.search(copy.drugs, "warfarin")), []);
eq("unverified procedure hidden from search", ids(P.search(copy.procedures, "tips")).includes("tips"), false);
eq("unverified drug gives no guidance", P.guidance(copy, "paracentesis", "warfarin"), null);

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
