// Checks for the web calculators. Run: node tests/calculators.test.js
//
// The scoring is the app's CalculatorEngine, compiled to static/calculator_engine.js
// by sync_from_app.py. These are published examples it must reproduce (most
// checked on MDCalc on 2026-12-05) and edge cases the site once got wrong. Every
// case answers all of a calculator's inputs, as the app requires before it scores.
// tests/calculators_vs_app.test.js checks the app's 300-case-per-calculator
// verification files too.
globalThis.window = globalThis.self = globalThis;
const path = require("path");
require(path.join(__dirname, "..", "static", "calculator_engine.js"));
require(path.join(__dirname, "..", "static", "calculators.js"));
const C = globalThis.GWCalculators, run = C.run;
C.setData(require(path.join(__dirname, "..", "static", "calculators.json")));
let fails = 0;
function eq(label, got, want) { const ok = got === want; if (!ok) fails++; console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")")); }
const score = (n, v) => run(n, v).score;

// ---- MELD family ----
const meld = (cr, bili, inr, dialysis = false) => ({creatinine: cr, bilirubin: bili, inr, dialysis});
eq("MELD MDCalc (Cr 2.1, bili 3.4, INR 1.8)", score("MELD", meld("2.1", "3.4", "1.8")), "25");
eq("MELD MDCalc mortality", run("MELD", meld("2.1", "3.4", "1.8")).text, "High severity. 3-month mortality 19.6%");
eq("MELD MDCalc (Cr 1.0, bili 13.3, INR 3.3)", score("MELD", meld("1.0", "13.3", "3.3")), "30");
eq("MELD floors at 6", score("MELD", meld("0.7", "0.5", "0.9")), "6");
eq("MELD dialysis -> Cr 4", score("MELD", meld("1.0", "1", "1", true)), String(Math.round(10 * (0.957 * Math.log(4) + 0.643))));
// 9.74 displays 10 and must use the 10-19 band (MDCalc: 10 points, 6.0%).
eq("MELD 9.74 shows 10", score("MELD", meld("0.9", "1.4", "1.2")), "10");
eq("MELD 10 uses the 10-19 band", run("MELD", meld("0.9", "1.4", "1.2")).text, "Moderate severity. 3-month mortality 6.0%");
eq("MELD needs dialysis answered", run("MELD", {creatinine: "1", bilirubin: "1", inr: "1"}).need.join(), "dialysis");

const na = (cr, bili, inr, sodium, dialysis = false) => ({creatinine: cr, bilirubin: bili, inr, sodium, dialysis});
eq("MELD-Na MDCalc (Na 130)", score("MELD-Na", na("2.1", "3.4", "1.8", "130")), "28");
eq("MELD-Na, MELD(i) <= 11 ignores Na", score("MELD-Na", na("1", "1", "1", "125")), "6");
eq("MELD-Na Cr 1.9 bili 4.2 INR 1.8 Na 130", score("MELD-Na", na("1.9", "4.2", "1.8", "130")), "28");
eq("MELD-Na Cr 3.5 bili 10 INR 2.5 Na 120", score("MELD-Na", na("3.5", "10", "2.5", "120")), "38");

const m3 = (sex, cr, bili, inr, sodium, alb, dialysis = false) => ({sex_at_birth: sex, creatinine: cr, bilirubin: bili, inr, sodium, serum_albumin: alb, dialysis});
eq("MELD 3.0 MDCalc (female)", score("MELD-3", m3("Female", "1.5", "4", "1.6", "131", "2.8")), "26");
eq("MELD 3.0 MDCalc survival", /85\.4%/.test(run("MELD-3", m3("Female", "1.5", "4", "1.6", "131", "2.8")).text), true);
eq("MELD 3.0 all normal male", score("MELD-3", m3("Male", "0.8", "0.6", "1.0", "140", "4.2")), "6");
eq("MELD 3.0 Cr capped at 3.0", score("MELD-3", m3("Male", "5", "2", "1.2", "135", "3")), score("MELD-3", m3("Male", "3", "2", "1.2", "135", "3")));
eq("MELD 3.0 dialysis -> 40", score("MELD-3", m3("Female", "1.2", "8", "2.3", "124", "2.0", true)), "40");

// ---- Liver: Child-Pugh, BCLC, Milan, SAAG ----
const cp = run("Child-Pugh", {bilirubin: "2.5", serum_albumin: "3.0", inr: "1.5", ascites: "Mild/Controlled", encephalopathy: "None"});
eq("Child-Pugh score", cp.score, "8"); eq("Child-Pugh class", cp.details, "Class B");
eq("Child-Pugh 15", score("Child-Pugh", {bilirubin: "4", serum_albumin: "2.5", inr: "2.5", ascites: "Moderate/Severe", encephalopathy: "Grade 3-4"}), "15");

const bclc = (n, size, ecog, extra) => run("BCLC", Object.assign({ecog, tumor_count: n, largest_tumor: size, bilirubin: "1", serum_albumin: "4", inr: "1.1",
  ascites: "None", encephalopathy: "None", vascular_invasion: false, metastasis: false}, extra || {})).details;
eq("BCLC single 1.5 cm ECOG 0", bclc("1", "1.5", "0"), "Stage 0 (Very Early)");
eq("BCLC MDCalc single 5 cm -> A", bclc("1", "5", "0"), "Stage A (Early)");
eq("BCLC 2 nodules 2.5 cm", bclc("2", "2.5", "0"), "Stage A (Early)");
eq("BCLC multinodular", bclc("5", "2", "0"), "Stage B (Intermediate)");
eq("BCLC MDCalc single 2.5 cm ECOG 1 -> C", bclc("1", "2.5", "1"), "Stage C (Advanced)");
eq("BCLC portal invasion", bclc("1", "2", "1", {vascular_invasion: true}), "Stage C (Advanced)");
eq("BCLC MDCalc Child-Pugh C -> D", bclc("1", "1.5", "1", {vascular_invasion: true, bilirubin: "4", serum_albumin: "2.5", inr: "2.5", ascites: "Moderate/Severe", encephalopathy: "Grade 3-4"}), "Stage D (Terminal)");

const milan = (n, size, vi = false, met = false) => run("Milan Criteria", {tumor_count: n, largest_tumor: size, vascular_invasion: vi, metastasis: met}).details;
eq("Milan 2 x 2.5 cm", milan("2", "2.5"), "WITHIN CRITERIA");
eq("Milan single 5 cm", milan("1", "5"), "WITHIN CRITERIA");
eq("Milan vascular invasion", milan("1", "2", true), "OUTSIDE CRITERIA");

eq("SAAG", run("SAAG", {serum_albumin: "3.2", ascites_albumin: "1.0"}).score, "2.2");
// 2.9 - 1.8 is 1.0999... in floating point; it shows as 1.1 and must read high.
const sg = run("SAAG", {serum_albumin: "2.9", ascites_albumin: "1.8"});
eq("SAAG 2.9-1.8 shows 1.1", sg.score, "1.1"); eq("SAAG 2.9-1.8 is high gradient", /^High gradient/.test(sg.text), true);
eq("SAAG 3.2-2.3 is low gradient", /^Low gradient/.test(run("SAAG", {serum_albumin: "3.2", ascites_albumin: "2.3"}).text), true);

// ---- Venous ----
const VIL = ["pain", "cramps", "heaviness", "paresthesia", "pruritus", "venous_edema", "skin_induration", "hyperpigmentation", "inflammation", "venous_ectasia", "pain_calf_compression"];
const LEVEL = ["None (0)", "Mild (1)", "Moderate (2)", "Severe (3)"];
const vil = (a, ulcers) => { const o = {active_ulcer_number: String(ulcers)}; VIL.forEach((k, i) => o[k] = LEVEL[a[i]]); return o; };
const v7 = [1, 1, 2, 1, 0, 1, 0, 1, 0, 0, 0];
eq("Villalta mild", score("Villalta Score", vil(v7, 0)), "7");
eq("Villalta mild class", run("Villalta Score", vil(v7, 0)).details, "Mild PTS");
eq("Villalta ulcer -> 15", score("Villalta Score", vil(v7, 1)), "15");
eq("Villalta MDCalc (pain mild, cramps moderate, ulcer)", run("Villalta Score", vil([1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0], 1)).details, "Severe PTS");

const vcss = {pain: "Mild (1)", varicose_veins: "None (0)", venous_edema: "None (0)", hyperpigmentation: "None (0)",
  inflammation: "None (0)", skin_induration: "None (0)", compressive_therapy: "Not used (0)"};
eq("VCSS 3 ulcers", score("VCSS", Object.assign({}, vcss, {active_ulcer_number: "3", active_ulcer_duration: ">1 year, not healed (3)", active_ulcer_size: ">6cm (3)"})), "10");
eq("VCSS no ulcer ignores duration/size", score("VCSS", Object.assign({}, vcss, {active_ulcer_number: "0"})), "1");
eq("VCSS waits for every item", run("VCSS", {pain: "Mild (1)"}).score, undefined);

// ---- Pulmonary ----
const wells = (o) => Object.assign({dvt_signs_symptoms: false, pe_likely_diagnosis: false, pulse: "80", immobilization_surgery_pe: false, previous_pe_dvt: false, hemoptysis: false, cancer_pe: false}, o);
const w = run("Wells' Criteria PE", wells({dvt_signs_symptoms: true, pulse: "110", hemoptysis: true}));
eq("Wells score", w.score, "5.5"); eq("Wells tier", w.details, "Moderate Probability (Score: 5.5)");
eq("Wells two-tier", /PE likely \(>4\)/.test(w.text), true);
eq("Wells 4.5", score("Wells' Criteria PE", wells({dvt_signs_symptoms: true, pulse: "105"})), "4.5");

const bova = (sbp, trop, rv, hr) => ({systolic_bp: sbp, elevated_troponin: trop, rv_dysfunction: rv, pulse: hr});
eq("BOVA 0", score("BOVA Score", bova("120", false, false, "90")), "0");
eq("BOVA 4", score("BOVA Score", bova("95", true, false, "100")), "4");
eq("BOVA 7", score("BOVA Score", bova("95", true, true, "115")), "7");
eq("BOVA stage III", run("BOVA Score", bova("95", true, true, "115")).details, "High Risk (Stage III)");
eq("BOVA not applicable below SBP 90", run("BOVA Score", bova("85", true, true, "120")).details, "Not applicable");

const pesi = (o) => Object.assign({age: "45", male: false, cancer_pe: false, heart_failure: false, chronic_lung: false, pulse: "90", systolic_bp: "120",
  respiratory_rate: "16", temperature: "37", altered_mental: false, o2_sat: "97"}, o);
eq("PESI 45", score("PESI", pesi({})), "45");
eq("PESI 86", score("PESI", pesi({age: "66", male: true, heart_failure: true, pulse: "100", systolic_bp: "110", respiratory_rate: "18", temperature: "36.5", o2_sat: "92"})), "86");
eq("PESI 148", score("PESI", pesi({age: "58", chronic_lung: true, pulse: "112", systolic_bp: "105", respiratory_rate: "32", temperature: "35.5", o2_sat: "88"})), "148");
eq("PESI class V", run("PESI", pesi({age: "72", male: true, cancer_pe: true, pulse: "115", systolic_bp: "95"})).details, "Class V (Very High Risk)");
eq("sPESI age >80", score("sPESI", {age: "85", cancer_pe: false, heart_failure: false, chronic_lung: false, pulse: "90", systolic_bp: "120", o2_sat: "95"}), "1");

// ---- Arterial ----
const chads = (o) => Object.assign({age: "50", female: false, chf: false, hypertension: false, diabetes: false, stroke_tia: false, vascular_disease: false}, o);
eq("CHA2DS2-VASc 76F HTN DM", score("CHA₂DS₂-VASc", chads({age: "76", female: true, hypertension: true, diabetes: true})), "5");
eq("CHA2DS2-VASc 68F HTN", score("CHA₂DS₂-VASc", chads({age: "68", female: true, hypertension: true})), "3");
eq("CHA2DS2-VASc 68F HTN risks", /3\.2%.*4\.6%/s.test(run("CHA₂DS₂-VASc", chads({age: "68", female: true, hypertension: true})).text), true);
eq("CHA2DS2-VASc 0", score("CHA₂DS₂-VASc", chads({})), "0");

const wifi = (u, g, i, f, method = "ABI") => run("WIfI Classification", {wifi_ulcer: u + " - x", wifi_gangrene: g + " - x", wifi_foot_infection: f + " - x",
  wifi_ischemia_method: method, [{"ABI": "wifi_abi", "Toe Pressure": "wifi_toe_pressure"}[method]]: i + " - x"});
eq("WIfI MDCalc W0 I0 fI3", wifi(0, 0, 0, 3).details, "W0 - I0 - fI3, Stage 3");
eq("WIfI MDCalc W2 I2 fI2", wifi(2, 0, 2, 2).details, "W2 - I2 - fI2, Stage 4");
eq("WIfI wound = worse of ulcer and gangrene", wifi(0, 2, 2, 1, "Toe Pressure").details, "W2 - I2 - fI1, Stage 4");
eq("WIfI waits for the method's measurement", run("WIfI Classification", {wifi_ulcer: "0 - x", wifi_gangrene: "0 - x", wifi_foot_infection: "0 - x", wifi_ischemia_method: "ABI"}).need.join(), "wifi_abi");
// The SVS table (all 64 cells as MDCalc returned them, except W0 I1 fI2, where
// MDCalc shows 1 while labelling it moderate risk; the SVS table and the app give 3).
const WIFI = [[[1, 1, 2, 3], [1, 2, 3, 4], [2, 2, 3, 4], [2, 3, 3, 4]], [[1, 1, 2, 3], [1, 2, 3, 4], [2, 3, 4, 4], [3, 3, 4, 4]],
              [[2, 2, 3, 4], [3, 3, 4, 4], [3, 4, 4, 4], [4, 4, 4, 4]], [[3, 3, 4, 4], [4, 4, 4, 4], [4, 4, 4, 4], [4, 4, 4, 4]]];
let wifiOk = 0;
for (let wd = 0; wd < 4; wd++) for (let i = 0; i < 4; i++) for (let f = 0; f < 4; f++) {
  const got = wifi(wd, 0, i, f).score; if (got === String(WIFI[wd][i][f])) wifiOk++; else eq(`WIfI W${wd} I${i} fI${f}`, got, String(WIFI[wd][i][f]));
}
eq("WIfI stages (64 cells)", wifiOk, 64);

// ---- Questionnaires ----
const IPSS = ["ipss_q1_urinary_frequency", "ipss_q2_nocturia", "ipss_q3_weak_stream", "ipss_q4_intermittency", "ipss_q5_incomplete_emptying", "ipss_q6_straining", "ipss_q7_urgency"];
const ipss = {}; IPSS.forEach(k => ipss[k] = "x (3)");
const ip = run("IPSS", ipss); eq("IPSS all 3s", ip.score, "21"); eq("IPSS band", ip.text, "Severe symptoms");
eq("IPSS blank needs answers", run("IPSS", {}).need.length, 7);
eq("KOOS blank needs answers", run("KOOS", {}).score, undefined);
eq("WOMAC blank needs answers", run("WOMAC", {}).score, undefined);

console.log(fails ? "\n" + fails + " FAILED" : "\nall passed (" + C.names.length + " calculators)");
process.exit(fails ? 1 : 0);
