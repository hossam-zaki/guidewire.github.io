// The site scores every case in the app's verification files the way the app does.
//
//   node tests/calculators_vs_app.test.js ../IR-Essentials
//
// The app repo's calculator_verification/*.csv hold 300 cases per calculator:
// the inputs and what the app showed (app_* columns). This runs each through
// static/calculator_engine.js and the page's own glue in static/calculators.js,
// so it catches a stale compile or a broken handover between them. Run it after
// sync_from_app.py.
globalThis.window = globalThis.self = globalThis;
const fs = require("fs"), path = require("path");
require(path.join(__dirname, "..", "static", "calculator_engine.js"));
require(path.join(__dirname, "..", "static", "calculators.js"));
const C = globalThis.GWCalculators;
C.setData(require(path.join(__dirname, "..", "static", "calculators.json")));

const app = process.argv[2];
if (!app) { console.error("usage: node tests/calculators_vs_app.test.js <path to the app repo>"); process.exit(2); }
const DIR = path.resolve(app, "calculator_verification");

function parseCSV(t) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f); rows.push(row); row = []; f = ""; } else if (c !== "\r") f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [h, ...body] = rows.filter(r => r.length > 1);
  return body.map(r => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}
function inputs(s) {
  const o = {};
  s.split("; ").forEach(p => { const i = p.indexOf("="), v = p.slice(i + 1); o[p.slice(0, i)] = v === "true" ? true : v === "false" ? false : v; });
  return o;
}
const num = (a, b) => b !== undefined && Number(a) === Number(b);
const has = (s, part) => (s || "").includes(part);

// file -> [calculator, (csv row, site result) -> list of checks]
const FILES = {
  "MELD.csv": ["MELD", (r, o) => [num(o.score, r.app_score), has(o.text, " " + r["app_mortality %"] + "%")]],
  "MELD_Na.csv": ["MELD-Na", (r, o) => [num(o.score, r.app_score), has(o.text, " " + r["app_mortality %"] + "%")]],
  "MELD_3.csv": ["MELD-3", (r, o) => [num(o.score, r.app_score), has(o.text, " " + r["app_90-day survival %"] + "%")]],
  "Child_Pugh.csv": ["Child-Pugh", (r, o) => [num(o.score, r.app_score), o.details === r.app_class]],
  "Milan_Criteria.csv": ["Milan Criteria", (r, o) => [o.details === (r.app_within === "true" ? "WITHIN CRITERIA" : "OUTSIDE CRITERIA")]],
  "BCLC.csv": ["BCLC", (r, o) => [has(o.details, "Stage " + r.app_stage + " ")]],
  "SAAG.csv": ["SAAG", (r, o) => [num(o.score, r.app_SAAG), (o.text || "").toLowerCase().startsWith(r.app_gradient)]],
  "Villalta_Score.csv": ["Villalta Score", (r, o) => [num(o.score, r.app_score), o.details === r.app_severity]],
  "VCSS.csv": ["VCSS", (r, o) => [num(o.score, r.app_score)]],
  "Wells_Criteria_PE.csv": ["Wells' Criteria PE", (r, o) => [num(o.score, r.app_score), has(o.details, r["app_three-tier"]), has(o.text, "PE " + r["app_two-tier"])]],
  "BOVA_Score.csv": ["BOVA Score", (r, o) => /not applicable/i.test(r.app_stage) ? [o.details === "Not applicable"]
    : [num(o.score, r.app_score), has(o.details, "(Stage " + r.app_stage + ")")]],
  "PESI.csv": ["PESI", (r, o) => [num(o.score, r.app_score), has(o.details, "Class " + r.app_class + " ")]],
  "sPESI.csv": ["sPESI", (r, o) => [num(o.score, r.app_score), o.details === r.app_risk]],
  "WIfI_Classification.csv": ["WIfI Classification", (r, o) => [o.details === r.app_result]],
  "CHA_DS_VASc.csv": ["CHA₂DS₂-VASc", (r, o) => [num(o.score, r.app_score)]],
  "WOMAC.csv": ["WOMAC", (r, o) => [num(o.score, r.app_total), has(o.text, "(" + r.app_pain + "/20)"), has(o.text, "(" + r.app_stiffness + "/8)"), has(o.text, "(" + r.app_function + "/68)")]],
  "KOOS.csv": ["KOOS", (r, o) => [["symptoms", "Symptoms"], ["pain", "Pain"], ["ADL", "ADL"], ["sport/rec", "Sports/Rec"], ["QoL", "Quality of Life"]]
    .map(([k, label]) => has(o.text, "• " + label + ": " + r["app_" + k] + "%"))],
  "IPSS.csv": ["IPSS", (r, o) => [num(o.score, r.app_score), (o.text || "").startsWith(r.app_severity)]],
};

let total = 0, bad = 0;
const files = fs.readdirSync(DIR).filter(f => f.endsWith(".csv"));
const unknown = files.filter(f => !FILES[f]);
if (unknown.length) { console.log("FAIL  no check for", unknown.join(", ")); bad++; }
for (const f of files.filter(f => FILES[f])) {
  const [name, check] = FILES[f], rows = parseCSV(fs.readFileSync(path.join(DIR, f), "utf8"));
  let fails = 0;
  for (const r of rows) {
    const o = C.run(name, inputs(r.inputs));
    if (check(r, o).some(ok => !ok)) {
      if (fails++ < 3) console.log("    case " + r.case + ": " + r.inputs.slice(0, 200) + "\n      site: " + JSON.stringify(o).slice(0, 300));
    }
  }
  total += rows.length; bad += fails;
  console.log((fails ? "FAIL" : "ok  ") + "  " + name + ": " + (rows.length - fails) + "/" + rows.length);
}
console.log(bad ? "\n" + bad + " FAILED" : "\nall " + total + " cases match the app");
process.exit(bad ? 1 : 0);
