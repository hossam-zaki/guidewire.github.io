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
eq("Wells score", w.score, 5.5); eq("Wells tier", w.details, "Moderate Probability (Score: 5.5)");

// PESI: 72yo male, cancer, HR 115, SBP 95 -> 72+10+30+20+30 = 162 Class V
let pe = run("PESI", {age: "72", male: true, cancer_pe: true, pulse: "115", systolic_bp: "95"});
eq("PESI score", pe.score, 162); eq("PESI class", pe.details, "Class V (Very High Risk)");
eq("sPESI", run("sPESI", {age: "85", cancer_pe: false, heart_failure: false, chronic_lung: false, pulse: "90", systolic_bp: "120", o2_sat: "95"}).score, 1);

// CHA2DS2-VASc: 76F, HTN, DM -> 2+1+1+1 = 5
eq("CHA2DS2-VASc", run("CHA₂DS₂-VASc", {age: "76", female: true, hypertension: true, diabetes: true}).score, 5);

// WIfI: grades only, no stage
let wf = run("WIfI Classification", {wifi_ulcer: "2 - Deep, bone exposed", wifi_gangrene: "1 - Digits only", wifi_foot_infection: "1 - Mild (skin/subcut)", wifi_ischemia_method: "Toe Pressure", wifi_toe_pressure: "2 - 30-39"});
eq("WIfI stage (W2 I2 fI1 = 4)", wf.score, 4);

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

// ---- Cases checked against MDCalc on 2026-12-05 (same inputs, same results) ----
const md = [
  ["MELD-3", {sex_at_birth:"Female",creatinine:"1.5",bilirubin:"3",inr:"1.5",sodium:"130",serum_albumin:"2.8",dialysis:false}, 25, /87\.7%/],
  ["MELD-3", {sex_at_birth:"Male",creatinine:"0.8",bilirubin:"0.6",inr:"1.0",sodium:"140",serum_albumin:"4.2",dialysis:false}, 6, /99\.5%/],
  ["MELD-3", {sex_at_birth:"Male",creatinine:"5",bilirubin:"2",inr:"1.2",sodium:"135",serum_albumin:"3",dialysis:false}, 24, /89\.5%/],
  ["MELD-3", {sex_at_birth:"Female",creatinine:"1.2",bilirubin:"8",inr:"2.3",sodium:"124",serum_albumin:"2.0",dialysis:true}, 40, /15\.4%/],
  ["MELD-3", {sex_at_birth:"Male",creatinine:"2.0",bilirubin:"1.5",inr:"1.4",sodium:"133",serum_albumin:"3.8",dialysis:false}, 22, /92\.5%/],
  ["MELD-Na", {creatinine:"1.9",bilirubin:"4.2",inr:"1.8",sodium:"130",dialysis:false}, 28],
  ["MELD-Na", {creatinine:"1",bilirubin:"1.2",inr:"1.1",sodium:"128",dialysis:false}, 8],
  ["MELD-Na", {creatinine:"3.5",bilirubin:"10",inr:"2.5",sodium:"120",dialysis:false}, 38],
  ["MELD-Na", {creatinine:"1.3",bilirubin:"2.1",inr:"1.3",sodium:"131",dialysis:true}, 28],
  ["MELD", {creatinine:"1.9",bilirubin:"4.2",inr:"1.8",dialysis:false}, 25],
  ["MELD", {creatinine:"1.0",bilirubin:"1.5",inr:"1.2",dialysis:true}, 23],
  ["Child-Pugh", {bilirubin:"1.5",serum_albumin:"3.8",inr:"1.2",ascites:"None",encephalopathy:"None"}, 5],
  ["Child-Pugh", {bilirubin:"2.5",serum_albumin:"3.0",inr:"1.5",ascites:"Mild/Controlled",encephalopathy:"None"}, 8],
  ["Child-Pugh", {bilirubin:"4",serum_albumin:"2.5",inr:"2.5",ascites:"Moderate/Severe",encephalopathy:"Grade 3-4"}, 15],
  ["Child-Pugh", {bilirubin:"2",serum_albumin:"3.5",inr:"1.7",ascites:"None",encephalopathy:"Grade 1-2"}, 9],
  ["BOVA Score", {systolic_bp:"120",elevated_troponin:false,rv_dysfunction:false,pulse:"90"}, 0],
  ["BOVA Score", {systolic_bp:"95",elevated_troponin:true,rv_dysfunction:false,pulse:"100"}, 4],
  ["BOVA Score", {systolic_bp:"95",elevated_troponin:true,rv_dysfunction:true,pulse:"115"}, 7],
  ["BOVA Score", {systolic_bp:"130",elevated_troponin:false,rv_dysfunction:true,pulse:"112"}, 3],
  ["PESI", {age:"45",male:false,cancer_pe:false,heart_failure:false,chronic_lung:false,pulse:"90",systolic_bp:"120",respiratory_rate:"16",temperature:"37",altered_mental:false,o2_sat:"97"}, 45],
  ["PESI", {age:"66",male:true,cancer_pe:false,heart_failure:true,chronic_lung:false,pulse:"100",systolic_bp:"110",respiratory_rate:"18",temperature:"36.5",altered_mental:false,o2_sat:"92"}, 86],
  ["PESI", {age:"58",male:false,cancer_pe:false,heart_failure:false,chronic_lung:true,pulse:"112",systolic_bp:"105",respiratory_rate:"32",temperature:"35.5",altered_mental:false,o2_sat:"88"}, 148],
  ["CHA₂DS₂-VASc", {age:"68",female:true,hypertension:true}, 3, /3\.2%.*4\.6%/s],
  ["CHA₂DS₂-VASc", {age:"50",female:false}, 0, /0\.2%.*0\.3%/s],
];
md.forEach(([n, v, score, re], k) => { const r = run(n, v); eq(`MDCalc ${n} #${k+1}`, r.score, score); if (re) eq(`MDCalc ${n} #${k+1} text`, re.test(r.text), true); });
const vilCase = (a, ul) => { const K = ["pain","cramps","heaviness","paresthesia","pruritus","venous_edema","skin_induration","hyperpigmentation","inflammation","venous_ectasia","pain_calf_compression"], O = ["None (0)","Mild (1)","Moderate (2)","Severe (3)"]; const o = {active_ulcer_number: String(ul)}; K.forEach((k, i) => o[k] = O[a[i]]); return o; };
eq("MDCalc Villalta mild", run("Villalta Score", vilCase([1,1,2,1,0,1,0,1,0,0,0], 0)).score, 7);
eq("MDCalc Villalta ulcer -> 15", run("Villalta Score", vilCase([1,1,2,1,0,1,0,1,0,0,0], 1)).score, 15);
const bclc = (n, s, ecog, extra) => run("BCLC", Object.assign({ecog, tumor_count:n, largest_tumor:s, bilirubin:"1", serum_albumin:"4", inr:"1.1", ascites:"None", encephalopathy:"None"}, extra || {})).details;
eq("MDCalc BCLC single 1.5cm ECOG0", bclc("1","1.5","0"), "Stage 0 (Very Early)");
eq("MDCalc BCLC 2 nodules 2.5cm", bclc("2","2.5","0"), "Stage A (Early)");
eq("MDCalc BCLC single 4cm -> A", bclc("1","4","0"), "Stage A (Early)");
eq("MDCalc BCLC multinodular", bclc("5","2","0"), "Stage B (Intermediate)");
eq("MDCalc BCLC portal invasion", bclc("1","2","1",{vascular_invasion:true}), "Stage C (Advanced)");
eq("MDCalc BCLC ECOG 1 -> C", bclc("1","1.5","1"), "Stage C (Advanced)");
eq("MDCalc BCLC Child-Pugh C -> D", run("BCLC", {ecog:"0",tumor_count:"1",largest_tumor:"1.5",bilirubin:"4",serum_albumin:"2.5",inr:"2.5",ascites:"Moderate/Severe",encephalopathy:"Grade 3-4"}).details, "Stage D (Terminal)");
eq("BOVA not applicable below SBP 90", run("BOVA Score", {systolic_bp:"85",elevated_troponin:true,rv_dysfunction:true,pulse:"120"}).details, "Not applicable");
// WIfI: all 64 stages as MDCalc returned them, except W0 I1 fI2 (not confirmed -> no stage)
const WIFI_MDCALC = {"W0 I0 fI0": 1, "W0 I0 fI1": 1, "W0 I0 fI2": 2, "W0 I0 fI3": 3, "W0 I1 fI0": 1, "W0 I1 fI1": 2, "W0 I1 fI2": 1, "W0 I1 fI3": 4, "W0 I2 fI0": 2, "W0 I2 fI1": 2, "W0 I2 fI2": 3, "W0 I2 fI3": 4, "W0 I3 fI0": 2, "W0 I3 fI1": 3, "W0 I3 fI2": 3, "W0 I3 fI3": 4, "W1 I0 fI0": 1, "W1 I0 fI1": 1, "W1 I0 fI2": 2, "W1 I0 fI3": 3, "W1 I1 fI0": 1, "W1 I1 fI1": 2, "W1 I1 fI2": 3, "W1 I1 fI3": 4, "W1 I2 fI0": 2, "W1 I2 fI1": 3, "W1 I2 fI2": 4, "W1 I2 fI3": 4, "W1 I3 fI0": 3, "W1 I3 fI1": 3, "W1 I3 fI2": 4, "W1 I3 fI3": 4, "W2 I0 fI0": 2, "W2 I0 fI1": 2, "W2 I0 fI2": 3, "W2 I0 fI3": 4, "W2 I1 fI0": 3, "W2 I1 fI1": 3, "W2 I1 fI2": 4, "W2 I1 fI3": 4, "W2 I2 fI0": 3, "W2 I2 fI1": 4, "W2 I2 fI2": 4, "W2 I2 fI3": 4, "W2 I3 fI0": 4, "W2 I3 fI1": 4, "W2 I3 fI2": 4, "W2 I3 fI3": 4, "W3 I0 fI0": 3, "W3 I0 fI1": 3, "W3 I0 fI2": 4, "W3 I0 fI3": 4, "W3 I1 fI0": 4, "W3 I1 fI1": 4, "W3 I1 fI2": 4, "W3 I1 fI3": 4, "W3 I2 fI0": 4, "W3 I2 fI1": 4, "W3 I2 fI2": 4, "W3 I2 fI3": 4, "W3 I3 fI0": 4, "W3 I3 fI1": 4, "W3 I3 fI2": 4, "W3 I3 fI3": 4};
const opt = (n) => `${n} - x`;
let wifiOk = 0;
for (const [k, st] of Object.entries(WIFI_MDCALC)) {
  const [w, i, f] = k.match(/\d/g).map(Number);
  const r = run("WIfI Classification", {wifi_ulcer: opt(w), wifi_gangrene: opt(0), wifi_foot_infection: opt(f), wifi_ischemia_method: "ABI", wifi_abi: opt(i)});
  const want = k === "W0 I1 fI2" ? undefined : st;
  if (r.score === want) wifiOk++; else eq("WIfI " + k, r.score, want);
}
eq("WIfI stages matching MDCalc (63 + 1 unconfirmed)", wifiOk, 64);

// Regressions from the Dec 2026 MDCalc comparison.
// SAAG 2.9 - 1.8 is 1.0999... in floating point; it shows as 1.1 and must read high.
let sg = run("SAAG", {serum_albumin: "2.9", ascites_albumin: "1.8"});
eq("SAAG 2.9-1.8 shows 1.1", sg.details, "SAAG: 1.1 g/dL"); eq("SAAG 2.9-1.8 is high gradient", /^High gradient/.test(sg.text), true);
eq("SAAG 3.2-2.3 is low gradient", /^Low gradient/.test(run("SAAG", {serum_albumin: "3.2", ascites_albumin: "2.3"}).text), true);
// MELD 9.74 displays 10 and must use the 10-19 band (MDCalc: 10 points, 6.0%).
let ml = run("MELD", {creatinine: "0.9", bilirubin: "1.4", inr: "1.2"});
eq("MELD 9.74 shows 10", ml.score, 10); eq("MELD 10 uses the 10-19 band", /~6%/.test(ml.text), true);
// MDCalc cases: Cr 1.5 bili 2.5 INR 1.6 -> MELD 19; + Na 130 -> MELD-Na 24.
eq("MELD MDCalc case", run("MELD", {creatinine: "1.5", bilirubin: "2.5", inr: "1.6"}).score, 19);
eq("MELD-Na MDCalc case", run("MELD-Na", {creatinine: "1.5", bilirubin: "2.5", inr: "1.6", sodium: "130"}).score, 24);
// Wells half points stay as 4.5.
eq("Wells 4.5", run("Wells' Criteria PE", {dvt_signs_symptoms: true, pe_likely_diagnosis: false, pulse: "105", immobilization_surgery_pe: false, previous_pe_dvt: false, hemoptysis: false, cancer_pe: false}).score, 4.5);

console.log(fails ? "\n" + fails + " FAILED" : "\nall passed (" + C.names.length + " calculators loaded)");
process.exit(fails ? 1 : 0);
