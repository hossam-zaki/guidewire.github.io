/* guidewIRe calculators for the web.

   Inputs (labels, options, help text, which calculator needs which input) come
   from calculators.json, extracted from the app's lib/pages/calculators_page.dart.
   The formulas below are ports of that file, with these corrections, which the
   app now carries too:

   - MELD 3.0: the published equation (Kim et al., Gastroenterology 2021), with
     sodium as an input and the paper's bounds.
   - MELD-Na: the sodium term only applies when MELD > 11 (OPTN/UNOS 2016).
   - BOVA: the published stage risks (Bova et al., Eur Respir J 2014).
   - VCSS: three or more ulcers score 3, and ulcer duration has its fourth
     grade (revised VCSS, Vasquez et al. 2010).
   - WIfI: W, I and fI grades plus the SVS clinical stage (Mills et al. 2014),
     as tabulated in the 2019 Global Vascular Guidelines.
   - SAAG is compared after rounding to the displayed 0.1 g/dL, and MELD /
     MELD-Na mortality bands use the displayed (rounded) score.
   - Questionnaires (WOMAC, KOOS, IPSS, VCSS) need every item answered instead
     of counting blanks as zero. */
(function () {
  "use strict";

  var root = typeof document !== "undefined" ? document.querySelector("[data-calculators]") : null;
  var DATA = null;
  var state = { cat: 0, selected: {}, values: {} };

  // ---------- value helpers ----------
  function num(k) {
    var v = state.values[k];
    if (v === undefined || v === null || v === "") return null;
    var n = parseFloat(v);
    return isFinite(n) ? n : null;
  }
  function bool(k) { var v = state.values[k]; return v === true || v === false ? v : null; }
  function dd(k) { var v = state.values[k]; return v ? v : null; }
  function paren(k) {                 // "(n)" score inside a dropdown option, or null if unanswered
    var v = dd(k); if (!v) return null;
    var m = /\((\d+)\)/.exec(v); return m ? parseInt(m[1], 10) : 0;
  }
  function lead(k) {                  // leading digit, for "2 - Deep, bone exposed"
    var v = dd(k); if (!v) return null;
    var n = parseInt(v.charAt(0), 10); return isFinite(n) ? n : null;
  }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function need(keys) {
    var missing = keys.filter(function (k) {
      var v = state.values[k]; return v === undefined || v === null || v === "";
    });
    return missing.length ? { need: missing } : null;
  }
  function sumAll(keys) {
    var miss = need(keys); if (miss) return miss;
    return { total: keys.reduce(function (s, k) { return s + paren(k); }, 0) };
  }
  function meldBand(s) {
    return s < 10 ? "Low severity. 3-month mortality ~2%"
      : s < 20 ? "Moderate severity. 3-month mortality ~6%"
      : s < 30 ? "High severity. 3-month mortality ~20%"
      : s < 40 ? "Very high severity. 3-month mortality ~53%"
      : "Very high severity. 3-month mortality ~71%";
  }

  // ---------- calculators ----------
  var CALC = {
    "MELD": {
      src: "Kamath et al., Hepatology 2001; OPTN creatinine cap 4.0 and dialysis rule.",
      run: function () {
        var miss = need(["creatinine", "bilirubin", "inr"]); if (miss) return miss;
        var cr = (bool("dialysis") === true || num("creatinine") > 4) ? 4 : num("creatinine");
        cr = Math.max(1, cr);
        var bili = Math.max(1, num("bilirubin")), inr = Math.max(1, num("inr"));
        var m = clamp(10 * (0.957 * Math.log(cr) + 0.378 * Math.log(bili) + 1.120 * Math.log(inr) + 0.643), 6, 40);
        m = Math.round(m);   // band on the displayed score, so a shown 10 never reads "~2%"
        return { score: m, details: "MELD Score", text: meldBand(m) };
      }
    },
    "MELD-Na": {
      src: "OPTN/UNOS MELD-Na (2016): sodium term applied only when MELD > 11; Na bounded 125–137.",
      run: function () {
        var miss = need(["creatinine", "bilirubin", "inr", "sodium"]); if (miss) return miss;
        var cr = (bool("dialysis") === true || num("creatinine") > 4) ? 4 : num("creatinine");
        cr = Math.max(1, cr);
        var bili = Math.max(1, num("bilirubin")), inr = Math.max(1, num("inr"));
        var meldI = Math.round((0.957 * Math.log(cr) + 0.378 * Math.log(bili) + 1.120 * Math.log(inr) + 0.643) * 10) / 10 * 10;
        var na = clamp(num("sodium"), 125, 137);
        var m = meldI > 11 ? meldI + 1.32 * (137 - na) - 0.033 * meldI * (137 - na) : meldI;
        m = clamp(m, 6, 40);
        m = Math.round(m);
        return { score: m, details: "MELD-Na Score", text: meldBand(m) };
      }
    },
    "MELD-3": {
      src: "Kim et al., Gastroenterology 2021 (MELD 3.0). Bounds: bilirubin, INR, creatinine ≥1.0; creatinine ≤3.0 (3.0 on dialysis, per OPTN); Na 125–137; albumin 1.5–3.5. Score range 6–40 as used by OPTN.",
      run: function () {
        var miss = need(["creatinine", "bilirubin", "inr", "sodium", "serum_albumin", "sex_at_birth"]); if (miss) return miss;
        var cr = bool("dialysis") === true ? 3 : clamp(num("creatinine"), 1, 3);
        var bili = Math.max(1, num("bilirubin")), inr = Math.max(1, num("inr"));
        var na = clamp(num("sodium"), 125, 137), alb = clamp(num("serum_albumin"), 1.5, 3.5);
        var lb = Math.log(bili), lc = Math.log(cr);
        var m = (dd("sex_at_birth") === "Female" ? 1.33 : 0)
          + 4.56 * lb + 0.82 * (137 - na) - 0.24 * (137 - na) * lb
          + 9.09 * Math.log(inr) + 11.14 * lc
          + 1.85 * (3.5 - alb) - 1.83 * (3.5 - alb) * lc + 6;
        m = clamp(Math.round(m), 6, 40);
        var surv = 100 * Math.pow(0.946, Math.exp(0.17698 * m - 3.56));
        return { score: m, details: "MELD 3.0 Score (Kim et al. 2021)",
                 text: "Estimated 90-day survival: " + surv.toFixed(1) + "%" };
      }
    },
    "Child-Pugh": {
      src: "Pugh et al., Br J Surg 1973.",
      run: childPugh
    },
    "Milan Criteria": {
      src: "Mazzaferro et al., N Engl J Med 1996.",
      run: function () {
        var miss = need(["tumor_count", "largest_tumor"]); if (miss) return miss;
        var n = num("tumor_count"), size = num("largest_tumor"), within = false, t;
        if (bool("vascular_invasion") === true || bool("metastasis") === true) {
          t = "Outside Milan Criteria (vascular invasion or metastasis)";
        } else if (n === 1 && size <= 5) { within = true; t = "Within Milan Criteria (single tumor ≤5cm)"; }
        else if (n <= 3 && size <= 3) { within = true; t = "Within Milan Criteria (≤3 tumors, each ≤3cm)"; }
        else t = "Outside Milan Criteria (tumor burden exceeds limits)";
        return { details: within ? "WITHIN CRITERIA" : "OUTSIDE CRITERIA", text: t };
      }
    },
    "BCLC": {
      src: "BCLC 2022 (Reig et al., J Hepatol 2022): a single tumor of any size is at least Stage A; ECOG 1-2 is Stage C.",
      run: function () {
        var cp = childPugh();
        var miss = need(["ecog", "tumor_count", "largest_tumor"]);
        if (miss || cp.need) return { need: (miss ? miss.need : []).concat(cp.need || []) };
        var ecog = parseInt(dd("ecog"), 10) || 0, n = num("tumor_count"), size = num("largest_tumor"), stage, tx;
        var spread = bool("metastasis") === true || bool("vascular_invasion") === true;
        if (ecog > 2 || cp.details === "Class C") { stage = "Stage D (Terminal)"; tx = "Best supportive care"; }
        else if (spread || ecog >= 1) { stage = "Stage C (Advanced)"; tx = "Systemic therapy (e.g., atezolizumab-bevacizumab, durvalumab-tremelimumab, sorafenib, lenvatinib)"; }
        else if (n === 1 && size <= 2) { stage = "Stage 0 (Very Early)"; tx = "Ablation or resection; transplant if not a candidate for either"; }
        else if (n === 1 || (n <= 3 && size <= 3)) { stage = "Stage A (Early)"; tx = "Resection, ablation, or transplant"; }
        else { stage = "Stage B (Intermediate)"; tx = "TACE (transarterial chemoembolization), or transplant within extended criteria"; }
        if (cp.details === "Class B" && stage !== "Stage D (Terminal)") tx += ". Child-Pugh B: liver function is borderline; individualize.";
        return { details: stage, text: tx };
      }
    },
    "SAAG": {
      src: "Runyon et al., Ann Intern Med 1992.",
      run: function () {
        var miss = need(["serum_albumin", "ascites_albumin"]); if (miss) return miss;
        // Round to the displayed 0.1 before comparing: 2.9 - 1.8 is 1.0999... in floating point.
        var d = (num("serum_albumin") - num("ascites_albumin")) * 10;
        var s = (d < 0 ? -Math.round(-d) : Math.round(d)) / 10;   // half away from zero, as Dart rounds
        return { details: "SAAG: " + s.toFixed(1) + " g/dL",
                 text: s >= 1.1
                   ? "High gradient (≥1.1): Portal hypertension likely\nCauses: Cirrhosis, CHF, Budd-Chiari, portal vein thrombosis"
                   : "Low gradient (<1.1): Portal hypertension unlikely\nCauses: Peritoneal carcinomatosis, TB peritonitis, nephrotic syndrome" };
      }
    },
    "VCSS": {
      src: "Revised Venous Clinical Severity Score (Vasquez et al., J Vasc Surg 2010).",
      run: function () {
        var keys = ["pain", "varicose_veins", "venous_edema", "hyperpigmentation", "inflammation",
                    "skin_induration", "active_ulcer_number", "compressive_therapy"];
        var miss = need(keys); if (miss) return miss;
        var ulcers = num("active_ulcer_number");
        if (ulcers > 0) { miss = need(["active_ulcer_duration", "active_ulcer_size"]); if (miss) return miss; }
        var s = ["pain", "varicose_veins", "venous_edema", "hyperpigmentation", "inflammation",
                 "skin_induration", "compressive_therapy"].reduce(function (a, k) { return a + paren(k); }, 0);
        s += ulcers >= 3 ? 3 : ulcers === 2 ? 2 : ulcers >= 1 ? 1 : 0;
        if (ulcers > 0) s += paren("active_ulcer_duration") + paren("active_ulcer_size");
        var t = s <= 3 ? "Mild venous disease" : s <= 7 ? "Moderate venous disease"
          : s <= 15 ? "Severe venous disease" : "Very severe venous disease";
        return { score: s, details: "VCSS Score", text: t };
      }
    },
    "Villalta Score": {
      src: "Villalta et al., Haemostasis 1994; ISTH definition of PTS (Kahn et al. 2009).",
      run: function () {
        var keys = ["pain", "cramps", "heaviness", "paresthesia", "pruritus", "venous_edema", "skin_induration",
                    "hyperpigmentation", "venous_ectasia", "inflammation", "pain_calf_compression"];
        var s = 0, valid = 0;
        keys.forEach(function (k) { var v = paren(k); if (v !== null) { s += v; valid++; } });
        if (valid < 6) return { need: keys.filter(function (k) { return paren(k) === null; }), min: "at least 6 of 11 items" };
        var ulcer = (num("active_ulcer_number") || 0) > 0, sev, t;
        if (ulcer) { s = Math.max(s, 15); sev = "Severe PTS"; t = "Venous ulcer present - severe post-thrombotic syndrome (scored as at least 15)"; }
        else if (s <= 4) { sev = "No PTS"; t = "No post-thrombotic syndrome"; }
        else if (s <= 9) { sev = "Mild PTS"; t = "Mild post-thrombotic syndrome"; }
        else if (s <= 14) { sev = "Moderate PTS"; t = "Moderate post-thrombotic syndrome"; }
        else { sev = "Severe PTS"; t = "Severe post-thrombotic syndrome"; }
        return { score: s, details: sev, text: t };
      }
    },
    "Wells' Criteria PE": {
      src: "Wells et al., Thromb Haemost 2000 (three-tier model).",
      run: function () {
        var s = 0, answered = 0;
        [["dvt_signs_symptoms", 3], ["pe_likely_diagnosis", 3], ["immobilization_surgery_pe", 1.5],
         ["previous_pe_dvt", 1.5], ["hemoptysis", 1], ["cancer_pe", 1]].forEach(function (p) {
          var v = bool(p[0]); if (v !== null) { answered++; if (v) s += p[1]; }
        });
        var hr = num("pulse"); if (hr !== null) { answered++; if (hr > 100) s += 1.5; }
        if (answered < 4) return { need: ["dvt_signs_symptoms", "pe_likely_diagnosis", "pulse", "immobilization_surgery_pe",
                                          "previous_pe_dvt", "hemoptysis", "cancer_pe"].filter(function (k) { return state.values[k] === undefined || state.values[k] === null || state.values[k] === ""; }),
                                   min: "at least 4 of 7 items" };
        var lvl, t;
        if (s > 6) { lvl = "High Probability"; t = "PE likely (score >6). Prevalence ~67%. Recommend CT-PA."; }
        else if (s >= 2) { lvl = "Moderate Probability"; t = "PE possible (score 2-6). Prevalence ~21%. Consider D-dimer or CT-PA."; }
        else { lvl = "Low Probability"; t = "PE unlikely (score <2). Prevalence ~2%. D-dimer to rule out."; }
        return { score: s, details: lvl + " (Score: " + s + ")", text: t };
      }
    },
    "BOVA Score": {
      src: "Bova et al., Eur Respir J 2014: 30-day PE-related complications and PE-related mortality by stage.",
      run: function () {
        var s = 0, answered = 0, sbp = num("systolic_bp"), hr = num("pulse");
        if (sbp !== null && sbp < 90) return { details: "Not applicable", text: "BOVA is for normotensive patients with confirmed PE (systolic BP >=90). A systolic BP <90 is high-risk (massive) PE." };
        if (sbp !== null) { answered++; if (sbp >= 90 && sbp <= 100) s += 2; }
        [["elevated_troponin", 2], ["rv_dysfunction", 2]].forEach(function (p) {
          var v = bool(p[0]); if (v !== null) { answered++; if (v) s += p[1]; }
        });
        if (hr !== null) { answered++; if (hr >= 110) s += 1; }
        if (answered < 3) return { need: ["systolic_bp", "elevated_troponin", "rv_dysfunction", "pulse"].filter(function (k) { return state.values[k] === undefined || state.values[k] === null || state.values[k] === ""; }), min: "at least 3 of 4 items" };
        var lvl, t;
        if (s > 4) { lvl = "High Risk (Stage III)"; t = "30-day PE-related complications ~29%; PE-related mortality ~16%. Consider ICU-level monitoring."; }
        else if (s >= 3) { lvl = "Intermediate Risk (Stage II)"; t = "30-day PE-related complications ~11%; PE-related mortality ~5%. Monitor closely."; }
        else { lvl = "Low Risk (Stage I)"; t = "30-day PE-related complications ~4%; PE-related mortality ~2% (Bova et al. 2014)."; }
        return { score: s, details: lvl, text: t };
      }
    },
    "PESI": {
      src: "Aujesky et al., Am J Respir Crit Care Med 2005.",
      run: function () {
        var miss = need(["age"]); if (miss) return miss;
        var s = Math.round(num("age"));
        if (bool("male") === true) s += 10;
        if (bool("cancer_pe") === true) s += 30;
        if (bool("heart_failure") === true) s += 10;
        if (bool("chronic_lung") === true) s += 10;
        var hr = num("pulse"), sbp = num("systolic_bp"), rr = num("respiratory_rate"), t = num("temperature"), o2 = num("o2_sat");
        if (hr !== null && hr >= 110) s += 20;
        if (sbp !== null && sbp < 100) s += 30;
        if (rr !== null && rr >= 30) s += 20;
        if (t !== null && t < 36) s += 20;
        if (bool("altered_mental") === true) s += 60;
        if (o2 !== null && o2 < 90) s += 20;
        var c = s <= 65 ? ["Class I (Very Low Risk)", "30-day mortality: 0-1.6%"]
          : s <= 85 ? ["Class II (Low Risk)", "30-day mortality: 1.7-3.5%"]
          : s <= 105 ? ["Class III (Intermediate Risk)", "30-day mortality: 3.2-7.1%"]
          : s <= 125 ? ["Class IV (High Risk)", "30-day mortality: 4.0-11.4%"]
          : ["Class V (Very High Risk)", "30-day mortality: 10-24.5%"];
        return { score: s, details: c[0], text: c[1] };
      }
    },
    "sPESI": {
      src: "Jiménez et al., Arch Intern Med 2010.",
      run: function () {
        var s = 0, n = 0, age = num("age"), hr = num("pulse"), sbp = num("systolic_bp"), o2 = num("o2_sat");
        if (age !== null) { n++; if (age > 80) s++; }
        if (bool("cancer_pe") !== null) { n++; if (bool("cancer_pe")) s++; }
        if (bool("heart_failure") !== null || bool("chronic_lung") !== null) { n++; if (bool("heart_failure") || bool("chronic_lung")) s++; }
        if (hr !== null) { n++; if (hr >= 110) s++; }
        if (sbp !== null) { n++; if (sbp < 100) s++; }
        if (o2 !== null) { n++; if (o2 < 90) s++; }
        if (n < 3) return { need: ["age", "cancer_pe", "heart_failure", "chronic_lung", "pulse", "systolic_bp", "o2_sat"].filter(function (k) { return state.values[k] === undefined || state.values[k] === null || state.values[k] === ""; }), min: "at least 3 of 6 items" };
        return { score: s, details: s === 0 ? "Low Risk" : "High Risk",
                 text: s === 0 ? "Low risk. 30-day mortality: 1.0%. Consider outpatient treatment."
                               : "High risk. 30-day mortality: 10.9%. Inpatient treatment recommended." };
      }
    },
    "WIfI Classification": {
      src: "SVS WIfI classification (Mills et al., J Vasc Surg 2014); clinical stages as tabulated in the 2019 Global Vascular Guidelines, cross-checked against MDCalc. Wound grade is the higher of the ulcer and gangrene grades.",
      run: function () {
        var miss = need(["wifi_ulcer", "wifi_gangrene", "wifi_foot_infection", "wifi_ischemia_method"]); if (miss) return miss;
        var methodKey = { "ABI": "wifi_abi", "Ankle Systolic Pressure": "wifi_ankle_pressure", "Toe Pressure": "wifi_toe_pressure" }[dd("wifi_ischemia_method")];
        miss = need([methodKey]); if (miss) return miss;
        var u = lead("wifi_ulcer"), g = lead("wifi_gangrene"), w = Math.max(u, g), i = lead(methodKey), fi = lead("wifi_foot_infection");
        var stage = WIFI_STAGE[w][i][fi];
        var risk = { 1: "very low", 2: "low", 3: "moderate", 4: "high" };
        var wound = u === g ? "U" + u + "/G" + g : u > g ? "U" + u + ">G" + g : "G" + g + ">U" + u;
        var method = { "ABI": "ABI", "Ankle Systolic Pressure": "Ankle Pressure", "Toe Pressure": "Toe Pressure" }[dd("wifi_ischemia_method")];
        var where = "Wound " + w + " (" + wound + "), Ischemia " + i + " by " + method + ", foot Infection " + fi + ".";
        if (stage === null) return { details: "W" + w + " - I" + i + " - fI" + fi, text: where + "\nClinical stage not confirmed for this combination; check the SVS WIfI table." };
        return { score: stage, details: "Clinical stage " + stage + " | W" + w + " - I" + i + " - fI" + fi,
                 text: where + "\nEstimated 1-year amputation risk: " + risk[stage] + ". Stage 5 (unsalvageable foot) is a clinical judgment, not scored here." };
      }
    },
    "CHA₂DS₂-VASc": {
      src: "Lip et al., Chest 2010; annual risks from Friberg et al., Eur Heart J 2012.",
      run: function () {
        var miss = need(["age"]); if (miss) return miss;
        var age = num("age"), s = 0, parts = [];
        if (bool("chf")) { s += 1; parts.push("CHF (+1)"); }
        if (bool("hypertension")) { s += 1; parts.push("HTN (+1)"); }
        if (age >= 75) { s += 2; parts.push("Age ≥75 (+2)"); } else if (age >= 65) { s += 1; parts.push("Age 65-74 (+1)"); }
        if (bool("diabetes")) { s += 1; parts.push("DM (+1)"); }
        if (bool("stroke_tia")) { s += 2; parts.push("Stroke/TIA (+2)"); }
        if (bool("vascular_disease")) { s += 1; parts.push("Vascular disease (+1)"); }
        if (bool("female")) { s += 1; parts.push("Female (+1)"); }
        var rates = [[0.2, 0.3], [0.6, 0.9], [2.2, 2.9], [3.2, 4.6], [4.8, 6.7], [7.2, 10.0], [9.7, 13.6], [11.2, 15.7], [10.8, 15.2], [12.2, 17.4]][s];
        var head = s === 0 ? "Low risk for ischemic stroke and thromboembolism."
          : s === 1 ? "Intermediate risk for ischemic stroke and thromboembolism."
          : "High risk of ischemic stroke and thromboembolism.";
        var tail = s === 0 ? "Anticoagulation rather not required." : s === 1 ? "Consider anticoagulation." : "Anticoagulation recommended.";
        return { score: s, details: parts.length ? parts.join(", ") : "No risk factors",
                 text: head + "\nIschemic stroke: " + rates[0] + "% | Thromboembolism: " + rates[1].toFixed(1).replace(/\.0$/, ".0") + "%\n" + tail };
      }
    },
    "WOMAC": {
      src: "Bellamy et al., J Rheumatol 1988 (Likert 3.1, 0–4 per item).",
      run: function () {
        var st = ["stiffness_morning", "stiffness_later"],
            pa = ["pain_walking", "pain_stairs", "pain_night", "pain_rest", "pain_standing"],
            fn = ["function_descending_stairs", "function_ascending_stairs", "function_rising_sitting", "function_standing",
                  "function_bending", "function_walking_flat", "function_getting_car", "function_shopping", "function_putting_socks",
                  "function_rising_bed", "function_taking_socks", "function_lying_bed", "function_getting_bath", "function_sitting",
                  "function_getting_toilet", "function_light_domestic", "function_heavy_domestic"];
        var miss = need(st.concat(pa, fn)); if (miss) return miss;
        var S = sumAll(st).total, P = sumAll(pa).total, F = sumAll(fn).total, T = S + P + F;
        var pct = function (raw, max) { return Math.round((max - raw) / max * 100); };
        var t = T <= 24 ? "Minimal disability" : T <= 48 ? "Mild disability" : T <= 72 ? "Moderate disability" : "Severe disability";
        return { score: T, details: "WOMAC Total: " + T + "/96 (" + pct(T, 96) + "% function)",
                 text: t + "\n\nSubscale Scores (normalized 0-100, higher = better):\n• Stiffness: " + pct(S, 8) + "% (" + S + "/8)\n• Pain: " +
                       pct(P, 20) + "% (" + P + "/20)\n• Physical Function: " + pct(F, 68) + "% (" + F + "/68)" };
      }
    },
    "KOOS": {
      src: "Roos et al., J Orthop Sports Phys Ther 1998. KOOS₅ = mean of the five subscales.",
      run: function () {
        var sy = ["koos_symptoms_swelling", "koos_symptoms_grinding", "koos_symptoms_catching", "koos_symptoms_straighten",
                  "koos_symptoms_bend", "stiffness_morning", "stiffness_later"],
            pa = ["koos_pain_frequency", "koos_pain_twisting", "koos_pain_straightening", "koos_pain_bending",
                  "pain_walking", "pain_stairs", "pain_night", "pain_rest", "pain_standing"],
            ad = ["function_descending_stairs", "function_ascending_stairs", "function_rising_sitting", "function_standing",
                  "function_bending", "function_walking_flat", "function_getting_car", "function_shopping", "function_putting_socks",
                  "function_rising_bed", "function_taking_socks", "function_lying_bed", "function_getting_bath", "function_sitting",
                  "function_getting_toilet", "function_light_domestic", "function_heavy_domestic"],
            sp = ["koos_sports_squatting", "koos_sports_running", "koos_sports_jumping", "koos_sports_twisting", "koos_sports_kneeling"],
            ql = ["koos_qol_awareness", "koos_qol_lifestyle", "koos_qol_confidence", "koos_qol_difficulty"];
        var miss = need(sy.concat(pa, ad, sp, ql)); if (miss) return miss;
        var sc = function (keys) { var raw = sumAll(keys).total, max = keys.length * 4; return [Math.round(100 - raw * 100 / max), raw, max]; };
        var S = sc(sy), P = sc(pa), A = sc(ad), SP = sc(sp), Q = sc(ql);
        var k5 = Math.round((S[0] + P[0] + A[0] + SP[0] + Q[0]) / 5);
        var t = k5 >= 90 ? "Normal/Excellent knee function" : k5 >= 75 ? "Good knee function, mild problems"
          : k5 >= 50 ? "Moderate knee problems" : k5 >= 25 ? "Severe knee problems" : "Extreme knee problems";
        var line = function (n, x) { return "• " + n + ": " + x[0] + "% (" + x[1] + "/" + x[2] + ")"; };
        return { score: k5, details: "KOOS₅: " + k5 + "% (average of 5 subscales)",
                 text: t + "\n\nKOOS Subscales (0-100, higher = better):\n" +
                       [line("Symptoms", S), line("Pain", P), line("ADL", A), line("Sports/Rec", SP), line("Quality of Life", Q)].join("\n") };
      }
    },
    "IPSS": {
      src: "Barry et al., J Urol 1992 (AUA Symptom Index / IPSS).",
      run: function () {
        var keys = ["ipss_q1_urinary_frequency", "ipss_q2_nocturia", "ipss_q3_weak_stream", "ipss_q4_hesitancy",
                    "ipss_q5_incomplete_emptying", "ipss_q6_straining", "ipss_q7_urgency"];
        var r = sumAll(keys); if (r.need) return r;
        var s = r.total;
        return { score: s, details: dd("ipss_qol") ? "IPSS: " + s + ", QoL: " + paren("ipss_qol") : "IPSS: " + s,
                 text: s <= 7 ? "Mild symptoms" : s <= 19 ? "Moderate symptoms" : "Severe symptoms" };
      }
    }
  };

  // SVS WIfI clinical stage by [W][I][fI]. null = not confirmed (W0 I1 fI2 is
  // absent from the guideline table, and MDCalc's value is out of line with its neighbours).
  var WIFI_STAGE = [[[1, 1, 2, 3], [1, 2, null, 4], [2, 2, 3, 4], [2, 3, 3, 4]], [[1, 1, 2, 3], [1, 2, 3, 4], [2, 3, 4, 4], [3, 3, 4, 4]], [[2, 2, 3, 4], [3, 3, 4, 4], [3, 4, 4, 4], [4, 4, 4, 4]], [[3, 3, 4, 4], [4, 4, 4, 4], [4, 4, 4, 4], [4, 4, 4, 4]]];

  function childPugh() {
    var miss = need(["bilirubin", "serum_albumin", "inr", "ascites", "encephalopathy"]); if (miss) return miss;
    var b = num("bilirubin"), a = num("serum_albumin"), inr = num("inr"), asc = dd("ascites"), enc = dd("encephalopathy");
    var s = (b < 2 ? 1 : b <= 3 ? 2 : 3) + (a > 3.5 ? 1 : a >= 2.8 ? 2 : 3) + (inr < 1.7 ? 1 : inr <= 2.3 ? 2 : 3)
      + (asc === "None" ? 1 : asc === "Mild/Controlled" ? 2 : 3) + (enc === "None" ? 1 : enc === "Grade 1-2" ? 2 : 3);
    var c = s <= 6 ? ["Class A", "1-year survival: 100%. 2-year survival: 85%"]
      : s <= 9 ? ["Class B", "1-year survival: 81%. 2-year survival: 57%"]
      : ["Class C", "1-year survival: 45%. 2-year survival: 35%"];
    return { score: s, details: c[0], text: c[1] };
  }

  // Test hook: run one calculator on a set of input values, outside the page.
  (typeof window !== "undefined" ? window : globalThis).GWCalculators = {
    names: Object.keys(CALC),
    run: function (name, values) { state.values = values || {}; return CALC[name].run(); }
  };
  if (!root) return;

  // ---------- rendering ----------
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function cat() { return DATA.categories[state.cat]; }
  function fieldDef(k) { return (DATA.fields[cat().name] || []).filter(function (f) { return f.key === k; })[0]; }
  function selectedList() { return cat().calculators.filter(function (c) { return state.selected[c]; }); }
  function inputsFor(calcs, which) {
    var set = {};
    calcs.forEach(function (c) { ((which === "opt" ? DATA.optional : DATA.required)[c] || []).forEach(function (k) { set[k] = true; }); });
    return set;
  }
  function usedBy(k) {
    return selectedList().filter(function (c) {
      return (DATA.required[c] || []).indexOf(k) >= 0 || (DATA.optional[c] || []).indexOf(k) >= 0;
    });
  }
  function wifiHidden(k) {
    if (["wifi_abi", "wifi_ankle_pressure", "wifi_toe_pressure"].indexOf(k) < 0) return false;
    var m = dd("wifi_ischemia_method");
    return !m || ({ "ABI": "wifi_abi", "Ankle Systolic Pressure": "wifi_ankle_pressure", "Toe Pressure": "wifi_toe_pressure" }[m] !== k);
  }

  function renderField(f) {
    var v = state.values[f.key], id = "f-" + f.key, html = "";
    var info = f.infoText ? '<details class="calc-info"><summary>About this</summary><p>' + esc(f.infoText).replace(/\n/g, "<br>") + "</p></details>" : "";
    if (f.type === "number") {
      html = '<input class="calc-input" id="' + id + '" type="number" inputmode="decimal" step="any" placeholder="Enter value" data-key="' + f.key + '" value="' + (v == null ? "" : esc(v)) + '">';
    } else if (f.type === "yesNo") {
      html = '<div class="yesno" role="group" aria-label="' + esc(f.label) + '">' +
        '<button type="button" data-key="' + f.key + '" data-bool="true" aria-pressed="' + (v === true) + '">Yes</button>' +
        '<button type="button" data-key="' + f.key + '" data-bool="false" aria-pressed="' + (v === false) + '">No</button></div>';
    } else {
      html = '<select class="calc-input" id="' + id + '" data-key="' + f.key + '"><option value="">Select</option>' +
        f.options.map(function (o) { return '<option' + (v === o ? " selected" : "") + ">" + esc(o) + "</option>"; }).join("") + "</select>";
    }
    var users = usedBy(f.key);
    return '<div class="calc-field"><label for="' + id + '">' + esc(f.label) + "</label>" + html + info +
      (users.length > 1 ? '<span class="used-by">Used by: ' + users.map(esc).join(", ") + "</span>" : "") + "</div>";
  }

  function renderFields() {
    var calcs = selectedList(), host = root.querySelector("[data-calc-fields]");
    if (!calcs.length) { host.innerHTML = '<p class="calc-empty">Select one or more calculators above. Inputs they share are asked once.</p>'; return; }
    var req = inputsFor(calcs, "req"), opt = inputsFor(calcs, "opt");
    var all = (DATA.fields[cat().name] || []).filter(function (f) { return (req[f.key] || opt[f.key]) && !wifiHidden(f.key); });
    function group(list) {
      var sections = {}, order = [];
      list.forEach(function (f) { var s = f.section || ""; if (!(s in sections)) { sections[s] = []; order.push(s); } sections[s].push(f); });
      order.sort(function (a, b) { return a === "" ? -1 : b === "" ? 1 : a.localeCompare(b); });
      return order.map(function (s) {
        return (s ? '<h3 class="calc-section">' + esc(s) + "</h3>" : "") + '<div class="calc-grid">' + sections[s].map(renderField).join("") + "</div>";
      }).join("");
    }
    var reqF = all.filter(function (f) { return req[f.key]; }), optF = all.filter(function (f) { return !req[f.key] && opt[f.key]; });
    host.innerHTML = group(reqF) + (optF.length ? '<details class="calc-optional"><summary>Optional inputs</summary>' + group(optF) + "</details>" : "");
  }

  function renderResults() {
    var calcs = selectedList(), host = root.querySelector("[data-calc-results]");
    if (!calcs.length) { host.innerHTML = ""; return; }
    host.innerHTML = calcs.map(function (name) {
      var r = CALC[name].run(), body;
      if (r.need) {
        var labels = r.need.map(function (k) { var f = fieldDef(k); return f ? f.label : k; });
        body = '<p class="calc-need">' + (r.min ? "Needs " + r.min + ". " : "") + "Still needed: " + labels.slice(0, 6).map(esc).join(", ") +
               (labels.length > 6 ? " and " + (labels.length - 6) + " more" : "") + ".</p>";
      } else {
        body = (r.score !== undefined ? '<div class="calc-score">' + esc(r.score) + "</div>" : "") +
               '<div class="calc-detail">' + esc(r.details || "") + "</div>" +
               '<p class="calc-text">' + esc(r.text || "").replace(/\n/g, "<br>") + "</p>";
      }
      return '<article class="calc-result' + (r.need ? " pending" : "") + '" style="--c:' + cat().color + '"><h3>' + esc(name) + "</h3>" + body +
             '<p class="calc-src">' + esc(CALC[name].src) + "</p></article>";
    }).join("");
  }

  function render() {
    var c = cat();
    root.querySelectorAll("[data-cat-tab]").forEach(function (b, i) { b.setAttribute("aria-selected", i === state.cat ? "true" : "false"); });
    root.querySelector("[data-calc-picks]").innerHTML = c.calculators.map(function (n) {
      return '<button type="button" class="calc-pick" data-pick="' + esc(n) + '" aria-pressed="' + (!!state.selected[n]) + '" style="--c:' + c.color + '">' + esc(n) + "</button>";
    }).join("");
    renderFields(); renderResults();
  }

  function start(data) {
    DATA = data;
    var tabs = root.querySelector("[data-calc-tabs]");
    tabs.innerHTML = DATA.categories.map(function (c, i) {
      return '<button type="button" role="tab" data-cat-tab="' + i + '" style="--c:' + c.color + '">' + esc(c.name) + "</button>";
    }).join("");
    var params = new URLSearchParams(location.search), want = params.get("calc");
    DATA.categories.forEach(function (c, i) { if (want && c.calculators.indexOf(want) >= 0) { state.cat = i; state.selected[want] = true; } });
    if (!want) { var ci = parseInt(params.get("group"), 10); if (ci >= 0 && ci < DATA.categories.length) state.cat = ci; }

    root.addEventListener("click", function (e) {
      var t = e.target.closest("button"); if (!t) return;
      if (t.dataset.catTab !== undefined) { state.cat = +t.dataset.catTab; state.selected = {}; render(); }
      else if (t.dataset.pick) { state.selected[t.dataset.pick] = !state.selected[t.dataset.pick]; render(); }
      else if (t.dataset.bool) { var k = t.dataset.key, v = t.dataset.bool === "true"; state.values[k] = state.values[k] === v ? null : v; renderFields(); renderResults(); }
      else if (t.hasAttribute("data-calc-clear")) { state.values = {}; renderFields(); renderResults(); }
    });
    root.addEventListener("input", function (e) {
      var k = e.target.dataset && e.target.dataset.key; if (!k) return;
      state.values[k] = e.target.value;
      if (k === "wifi_ischemia_method") renderFields();
      renderResults();
    });
    render();
  }

  fetch(root.getAttribute("data-calculators")).then(function (r) { return r.json(); }).then(start).catch(function () {
    root.querySelector("[data-calc-fields]").innerHTML = '<p class="calc-empty">The calculators could not load. Please refresh the page.</p>';
  });
})();
