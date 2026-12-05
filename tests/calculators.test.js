// Reference checks for the web calculators. Run: node tests/calculators.test.js
globalThis.window = globalThis;
require(require("path").join(__dirname, "..", "static", "calculators.js"));
const C = globalThis.GWCalculators, run = C.run;
let fails = 0;
function eq(label, got, want) { const ok = got === want; if (!ok) fails++; console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")")); }

// MELD (original): Cr 1.9, bili 4.2, INR 1.8 -> 10*(0.6143+0.5425+0.6583+0.643) = 24.58 -> 25
eq("MELD", run("MELD", {creatinine: "1.9", bilirubin: "4.2", inr: "1.8"}).score, 25);
eq("MELD floors at 6", run("MELD", {creatinine: "0.7", bilirubin: "0.5", inr: "0.9"}).score, 6);
eq("MELD dialysis -> Cr 4", run("MELD", {creatinine: "1.0", bilirubin: "1", inr: "1", dialysis: true}).score, Math.round(10*(0.957*Math.log(4)+0.643)));

// MELD-Na: MELD(i) <= 11 -> sodium ignored
eq("MELD-Na, MELD<=11 ignores Na", run("MELD-Na", {creatinine: "1", bilirubin: "1", inr: "1", sodium: "125"}).score, 6);
// MELD(i) = 23.9 (rounded to tenth = 23.9), Na 130: 23.9 + 1.32*7 - 0.033*23.9*7 = 23.9+9.24-5.52 = 27.6 -> 28
eq("MELD-Na with Na 130", run("MELD-Na", {creatinine: "1.9", bilirubin: "4.2", inr: "1.8", sodium: "130"}).score, 28);

// MELD 3.0, hand-computed from Kim 2021 equation:
// female, bili 3, Na 130, INR 1.5, Cr 1.5, Alb 2.8
(function () {
  const lb = Math.log(3), lc = Math.log(1.5);
  const v = 1.33 + 4.56*lb + 0.82*7 - 0.24*7*lb + 9.09*Math.log(1.5) + 11.14*lc + 1.85*0.7 - 1.83*0.7*lc + 6;
  eq("MELD 3.0 female example (" + v.toFixed(2) + ")", run("MELD-3", {creatinine: "1.5", bilirubin: "3", inr: "1.5", sodium: "130", serum_albumin: "2.8", sex_at_birth: "Female"}).score, Math.round(v));
})();
eq("MELD 3.0 needs sodium", !!run("MELD-3", {creatinine: "1.5", bilirubin: "3", inr: "1.5", serum_albumin: "2.8", sex_at_birth: "Female"}).need, true);
// Cr capped at 3.0: Cr 5 and Cr 3 give the same score
eq("MELD 3.0 Cr cap 3.0", run("MELD-3", {creatinine: "5", bilirubin: "2", inr: "1.2", sodium: "135", serum_albumin: "3", sex_at_birth: "Male"}).score,
   run("MELD-3", {creatinine: "3", bilirubin: "2", inr: "1.2", sodium: "135", serum_albumin: "3", sex_at_birth: "Male"}).score);
// All-normal male: everything at floor: 0+0+0-0+0+0+0-0+6 = 6
eq("MELD 3.0 all normal male", run("MELD-3", {creatinine: "0.8", bilirubin: "0.6", inr: "1.0", sodium: "140", serum_albumin: "4.2", sex_at_birth: "Male"}).score, 6);

// Child-Pugh: bili 2.5 (2), alb 3.0 (2), INR 1.5 (1), mild ascites (2), none (1) = 8 Class B
let cp = run("Child-Pugh", {bilirubin: "2.5", serum_albumin: "3.0", inr: "1.5", ascites: "Mild/Controlled", encephalopathy: "None"});
eq("Child-Pugh score", cp.score, 8); eq("Child-Pugh class", cp.details, "Class B");

// BOVA: SBP 95 (+2), troponin (+2), RV dysfunction no, HR 115 (+1) = 5 -> Stage III
let b = run("BOVA Score", {systolic_bp: "95", elevated_troponin: true, rv_dysfunction: false, pulse: "115"});
eq("BOVA score", b.score, 5); eq("BOVA stage", b.details, "High Risk (Stage III)");
eq("BOVA text has published risk", /29%/.test(b.text), true);

// VCSS: 3 ulcers -> 3 points
const vcssBase = {pain: "Mild (1)", varicose_veins: "None (0)", venous_edema: "None (0)", hyperpigmentation: "None (0)",
  inflammation: "None (0)", skin_induration: "None (0)", compressive_therapy: "Not used (0)"};
eq("VCSS 3 ulcers", run("VCSS", Object.assign({}, vcssBase, {active_ulcer_number: "3", active_ulcer_duration: ">1 year, not healed (3)", active_ulcer_size: ">6cm (3)"})).score, 1 + 3 + 3 + 3);
eq("VCSS no ulcer ignores duration/size", run("VCSS", Object.assign({}, vcssBase, {active_ulcer_number: "0"})).score, 1);
eq("VCSS blank items not scored", !!run("VCSS", {pain: "Mild (1)"}).need, true);

// Wells PE: DVT signs (3) + HR 110 (1.5) + hemoptysis (1) + no others = 5.5 moderate
let w = run("Wells' Criteria PE", {dvt_signs_symptoms: true, pe_likely_diagnosis: false, pulse: "110", hemoptysis: true});
eq("Wells score", w.score, 5.5); eq("Wells tier", w.details, "Moderate Probability");

// PESI: 72yo male, cancer, HR 115, SBP 95 -> 72+10+30+20+30 = 162 Class V
let pe = run("PESI", {age: "72", male: true, cancer_pe: true, pulse: "115", systolic_bp: "95"});
eq("PESI score", pe.score, 162); eq("PESI class", pe.details, "Class V (Very High Risk)");
eq("sPESI", run("sPESI", {age: "85", cancer_pe: false, heart_failure: false, chronic_lung: false, pulse: "90", systolic_bp: "120", o2_sat: "95"}).score, 1);

// CHA2DS2-VASc: 76F, HTN, DM -> 2+1+1+1 = 5
eq("CHA2DS2-VASc", run("CHA₂DS₂-VASc", {age: "76", female: true, hypertension: true, diabetes: true}).score, 5);

// WIfI: grades only, no stage
let wf = run("WIfI Classification", {wifi_ulcer: "2 - Deep, bone exposed", wifi_gangrene: "1 - Digits only", wifi_foot_infection: "1 - Mild (skin/subcut)", wifi_ischemia_method: "Toe Pressure", wifi_toe_pressure: "2 - 30-39"});
eq("WIfI grades", wf.details, "W2 · I2 · fI1"); eq("WIfI has no invented stage", /Stage \d/.test(wf.details + wf.text), false);

// Questionnaires: blank -> needs answers, not "Excellent"
eq("KOOS blank needs answers", !!run("KOOS", {}).need, true);
eq("WOMAC blank needs answers", !!run("WOMAC", {}).need, true);
eq("IPSS blank needs answers", !!run("IPSS", {}).need, true);
const ipss = {}; ["ipss_q1_urinary_frequency","ipss_q2_nocturia","ipss_q3_weak_stream","ipss_q4_hesitancy","ipss_q5_incomplete_emptying","ipss_q6_straining","ipss_q7_urgency"].forEach(k => ipss[k] = "x (3)");
let ip = run("IPSS", ipss); eq("IPSS all 3s", ip.score, 21); eq("IPSS band", ip.text, "Severe symptoms");

// SAAG, Milan, BCLC, Villalta smoke
eq("SAAG", run("SAAG", {serum_albumin: "3.2", ascites_albumin: "1.0"}).details, "SAAG: 2.2 g/dL");
eq("Milan", run("Milan Criteria", {tumor_count: "2", largest_tumor: "2.5"}).details, "WITHIN CRITERIA");
eq("BCLC", run("BCLC", {ecog: "0", tumor_count: "1", largest_tumor: "1.5", bilirubin: "1", serum_albumin: "4", inr: "1.1", ascites: "None", encephalopathy: "None"}).details, "Stage 0 (Very Early)");
const vil = {}; ["pain","cramps","heaviness","paresthesia","pruritus","venous_edema"].forEach(k => vil[k] = "Mild (1)");
eq("Villalta 6 mild", run("Villalta Score", vil).details, "Mild PTS");

console.log(fails ? "\n" + fails + " FAILED" : "\nall passed (" + C.names.length + " calculators loaded)");
process.exit(fails ? 1 : 0);
