// Checks the compiled PE category engine (static/pe_category_engine.js, the
// app's PeCategoryEngine through dart2js) against the 2026 AHA/ACC Figure 2
// pathways. Run: node tests/pe_category.test.js
globalThis.window = globalThis.self = globalThis;
const path = require("path");
require(path.join(__dirname, "..", "static", "pe_category_engine.js"));

let fails = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")"));
}

// Answer the questions in order, the way the page does.
function run(steps) {
  let st = JSON.parse(globalThis.GWPeCategory("{}", "", "null"));
  for (const [f, v] of steps) st = JSON.parse(globalThis.GWPeCategory(JSON.stringify(st.inputs), f, JSON.stringify(v)));
  return st;
}
const label = (steps) => (run(steps).result || {}).label || null;
const sym = [["presentation", "symptomatic"], ["hemo", "normal"]];

eq("nothing answered", label([]), null);
eq("incidental is A", label([["presentation", "incidental"], ["hemo", "normal"]]), "A");
eq("score must be confirmed", run(sym).clotShown, false);
eq("low sPESI, subsegmental: B1", label([...sym, ["scoreConfirmed", true], ["subsegmental", true]]), "B1");
eq("low sPESI, larger vessels: B2", label([...sym, ["scoreConfirmed", true], ["subsegmental", false]]), "B2");
const elev = [...sym, ["cancer", true], ["scoreConfirmed", true]];
eq("C1", label([...elev, ["rv", "no"], ["biomarker", "no"], ["respiratory", 0]]), "C1");
eq("C2", label([...elev, ["rv", "yes"], ["biomarker", "no"], ["respiratory", 0]]), "C2");
eq("C3R", label([...elev, ["rv", "yes"], ["biomarker", "yes"], ["respiratory", 1]]), "C3R");
eq("pending range", label([...elev, ["rv", "pending"], ["biomarker", "no"], ["respiratory", 0]]), "C1–C2");
eq("both pending", label([...elev, ["rv", "pending"], ["biomarker", "pending"], ["respiratory", 0]]), "C");
eq("D1 needs respiratory", label([["presentation", "symptomatic"], ["hemo", "d1"]]), null);
eq("D2R at D threshold", label([["presentation", "symptomatic"], ["hemo", "d2"], ["respiratory", 2]]), "D2R");
eq("E2 below E threshold", label([["presentation", "symptomatic"], ["hemo", "e2"], ["respiratory", 2]]), "E2");
eq("SpO2 <90% rules out no compromise",
  label([...sym, ["spo2Under90", true], ["scoreConfirmed", true], ["rv", "no"], ["biomarker", "no"], ["respiratory", 0]]), "C1R");
eq("PESI waits for age", run([...sym, ["scoreType", "pesi"]]).scoreReady, false);
eq("PESI 90 is elevated", run([...sym, ["scoreType", "pesi"], ["age", 80], ["male", true]]).score.text, "90 · class III");
for (const next of [null, 121]) {
  const d = run([...sym, ["scoreType", "pesi"], ["age", 85], ["age", next]]);
  eq("age 85 then " + next + " no longer counts as over 80", [d.inputs.ageOver80, d.scoreReady], [false, false]);
}
const bova = [...sym, ["scoreType", "bova"], ["scoreConfirmed", true], ["subsegmental", false]];
eq("SBP exactly 100 alone in Bova stays B2", label([...bova, ["sbpExactly100", true]]), "B2");
eq("SBP 90–99 in Bova also counts in sPESI", run([...bova, ["sbp100", true]]).othersElevated.map((s) => s.name), ["sPESI"]);
eq("Bova RV fills the RV step", run([...sym, ["scoreType", "bova"], ["bovaRv", true]]).inputs.rv, "yes");
eq("Hestia elevates under sPESI", run([...sym, ["hestia2", true]]).othersElevated.map((s) => s.name), ["Hestia"]);

const e1 = run([["presentation", "symptomatic"], ["hemo", "e1"], ["respiratory", 0]]).result;
eq("E1 advanced therapy reasonable", [e1.advanced.verdict, e1.advanced.level], ["Reasonable", 2]);
eq("E1 tags", e1.advanced.rows.map((r) => r.tag), ["Moderate · 2a · C-LD", "Moderate · 2a · C-LD/B-NR", "Moderate · 2a · B-NR"]);
const b = run([...sym, ["scoreConfirmed", true], ["subsegmental", false], ["rv", "yes"]]).result;
eq("B with abnormal RV is discordant", b.flags.map((f) => f.title), ["Discordant findings"]);

// Other findings (guideline 4.2.1, 4.3, 4.4)
const c3 = [...elev, ["rv", "yes"], ["biomarker", "yes"], ["respiratory", 0]];
const cit = run([...c3, ["clotInTransit", true]]).result.advanced;
eq("clot in transit makes C3 reasonable", [cit.verdict, cit.rows[0].tag], ["Reasonable (clot in transit)", "Moderate · 2a · C-LD"]);
eq("clot in transit outside C3–E2 is flagged", run([...elev, ["rv", "yes"], ["biomarker", "no"], ["respiratory", 0], ["clotInTransit", true]]).result.flags.map((f) => f.title), ["Clot in transit"]);
const preg = run([["presentation", "incidental"], ["hemo", "normal"], ["pregnant", true]]).result.baseline.map((r) => r.tag + " " + r.text);
eq("pregnancy swaps DOAC for LMWH/UFH", [preg.some((t) => t.includes("Oral: DOAC")), preg.some((t) => t.startsWith("Strong · 1 · C-LD Pregnancy: LMWH")), preg.some((t) => t.startsWith("Harm · 3 · C-LD Pregnancy: avoid"))], [false, true, true]);
eq("pregnancy is a Hestia item", run([...sym, ["pregnant", true]]).inputs.hestia[9], true);
const noAc = run([["presentation", "symptomatic"], ["hemo", "d1"], ["respiratory", 0], ["anticoagContraindicated", true]]).result.baseline.map((r) => r.text);
eq("cannot anticoagulate adds filter guidance", noAc.filter((t) => /filter/i.test(t)).length, 3);
eq("B1 gets the duplex line", run([...sym, ["scoreConfirmed", true], ["subsegmental", true]]).result.baseline.some((r) => r.text.startsWith("Leg duplex")), true);

// Hestia items that affect other steps (guideline Table 6, Figure 2)
const b2 = [...sym, ["scoreConfirmed", true], ["subsegmental", false]];
const rec = [...b2, ["recurrentOnAnticoag", true]];
eq("recurrent PE on anticoagulation is a Hestia item", [run(rec).peOnAnticoag, run(rec).othersElevated.map((s) => s.name)], [true, ["Hestia"]]);
eq("so a B2 becomes C1", label([...rec, ["rv", "no"], ["biomarker", "no"], ["respiratory", 0]]), "C1");
eq("and turning it off goes back to B2", label([...rec, ["recurrentOnAnticoag", false]]), "B2");
eq("oxygen for over 24 h meets R", label([...sym, ["hestia3", true], ["scoreConfirmed", true], ["rv", "no"], ["biomarker", "no"], ["respiratory", 0]]), "C1R");
for (const f of ["hestia3", "spo2Under90", "rr30"]) {
  const c = [...sym, ["cancer", true], ["scoreConfirmed", true], ["rv", "yes"], ["biomarker", "yes"], ["respiratory", 0], [f, true]];
  eq(f + " on, then off", [label(c), label([...c, [f, false]])], ["C3R", "C3"]);
}
const hit = run([...sym, ["hestia10", true], ["scoreConfirmed", true], ["rv", "yes"], ["biomarker", "yes"], ["respiratory", 0]]).result;
eq("history of HIT leaves out heparin", [...hit.baseline, ...hit.lab].map((r) => r.text).filter((t) => /LMWH|UFH/.test(t)).length, 1);
eq("history of HIT is flagged", hit.flags.map((f) => f.title), ["History of HIT"]);

const e2 = [["presentation", "symptomatic"], ["hemo", "e2"], ["respiratory", 0]];
const drugs = (steps) => { const r = run(steps).result; return [...r.baseline, ...r.lab].map((x) => x.text).filter((x) => /LMWH|UFH|DOAC over/.test(x)).length; };
eq("no drug advice when anticoagulation is contraindicated", [drugs(e2) > 0, drugs([...e2, ["anticoagContraindicated", true]])], [true, 0]);
eq("HIT can be entered in E2", drugs([...e2, ["hitHistory", true]]), 1);
const moved = run([...b2, ["hitHistory", true]]);
eq("other findings stay when one hides the result", [moved.result, moved.otherShown], [null, true]);

const c1 = [...elev, ["rv", "no"], ["biomarker", "no"], ["respiratory", 0]];
eq("contraindicated: not anticoagulation alone", run([...c1, ["anticoagContraindicated", true]]).result.advanced.verdict, "Cannot anticoagulate: an IVC filter can be useful");
eq("Hestia instability is flagged", run([...c1, ["hestia0", true]]).result.flags.map((f) => f.title), ["Recheck the hemodynamics"]);

const setting = (steps) => run(steps).result.setting.text;
const pert = "Review with the PERT before outpatient care";
eq("B with RR 30 or more is flagged", [setting([["age", 40], ...b2]), setting([["age", 40], ["rr30", true], ...b2]), run([["age", 40], ["rr30", true], ...b2]).result.flags.map((f) => f.title)], ["Outpatient treatment for selected patients", pert, ["Respiratory findings"]]);
eq("no outpatient care when anticoagulation is contraindicated", setting([...b2, ["anticoagContraindicated", true]]), pert);
eq("note keeps the bleeding condition", [run(e2), run(c1)].map((s) => s.result.summary.includes("if bleeding risk is acceptable")), [true, false]);

const toB2 = run([...sym, ["cancer", true], ["scoreConfirmed", true], ["rv", "no"], ["biomarker", "no"], ["respiratory", 3], ["cancer", false], ["scoreConfirmed", true], ["subsegmental", false]]);
eq("respiratory failure still counts when a C becomes a B", [toB2.result.label, toB2.result.setting.text, toB2.result.flags.map((f) => f.title), toB2.respShown], ["B2", pert, ["Respiratory findings"], true]);
eq("no outpatient care with clot in transit", setting([...b2, ["clotInTransit", true]]), pert);

const ams = run([["age", 20], ["alteredMental", true], ...b2]).result;
eq("altered mental status in B is flagged", [ams.label, ams.setting.text, ams.flags.map((f) => f.title)], ["B2", pert, ["Recheck the hemodynamics"]]);

const inc = [["cancer", true], ["presentation", "incidental"]];
const aFlag = run([...sym, ...inc]).result;
eq("a score answered before switching to incidental is flagged", [aFlag.label, aFlag.setting.text, aFlag.flags.map((f) => f.title)], ["A", pert, ["Check before outpatient care"]]);
eq("the note says anticoagulation isn't possible", run([...b2, ["anticoagContraindicated", true]]).result.summary.includes("Cannot anticoagulate"), true);

eq("opening another score needs Continue again", run([...b2, ["scoreType", "hestia"]]).result, null);
const liver = run([...sym, ["hestia8", true], ["presentation", "incidental"]]).result;
eq("severe liver impairment leaves out the DOAC line", [liver.baseline.some((r) => r.text.includes("DOAC")), liver.flags.some((f) => f.title === "Severe liver impairment")], [false, true]);
eq("note keeps the condition on embolectomy in E2", run(e2).result.summary.includes("without mechanical support"), true);

const liverE2 = run([...e2, ["hestia8", true]]);
eq("liver impairment is flagged outside A too", [liverE2.result.flags.map((f) => f.title), liverE2.result.summary.includes("severe liver impairment")], [["Severe liver impairment"], true]);
eq("liver impairment keeps Other findings open when it moves B to C", run([...b2, ["hestia8", true]]).otherShown, true);

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
