// Checks for how Name that device picks its choices (static/quiz.js). Run: node tests/quiz.test.js
// The devices here are placeholders written for these checks, not Supply Room content.
globalThis.window = globalThis.self = globalThis;
const path = require("path");
require(path.join(__dirname, "..", "static", "quiz.js"));
const Q = globalThis.GWQuiz;
let fails = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")"));
}

// A seeded random, so a failure can be replayed.
function seeded(seed) {  // mulberry32
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const d = (id, name, cat, sub, use) => ({ id, name, cat, sub, use });
const ALL = [
  d("glide", "Glidewire", "Wires", "Hydrophilic", "Crossing tight stenoses"),
  d("bent", "Bentson", "Wires", "Access", "Safe first access"),
  d("ass", "Amplatz Super Stiff", "Wires", "Stiff", "Delivering stiff devices"),
  d("aes", "Amplatz Extra Stiff", "Wires", "Stiff", "Support for exchanges"),
  d("rosen", "Rosen", "Wires", "Stiff", "Exchanges with a curled tip"),
  d("cobra", "Cobra", "Catheters", "Selective", "Selecting visceral branches"),
  d("sim1", "Simmons 1", "Catheters", "Reverse curve", "Downward branches, narrow aorta"),
  d("sim2", "Simmons 2", "Catheters", "Reverse curve", "Downward branches, wide aorta"),
  d("pig", "Pigtail catheter", "Catheters", "Flush", "Power injection for aortograms"),
  d("pro", "Progreat", "Catheters", "Microcatheter", "Superselective embolization"),
  d("coil", "Detachable coils", "Embolics", "Coils", "Precise vessel occlusion"),
  d("same", "Pushable coils", "Embolics", "Coils", "Precise vessel occlusion"),  // same use text as Detachable coils
  d("seal", "Angio-Seal", "Closure", "Plug", "Closing a femoral arteriotomy"),
];
const byId = Object.fromEntries(ALL.map((x) => [x.id, x]));
const right = (opts) => opts.filter((o) => o.right);
const texts = (opts) => opts.map((o) => o.text);
const unique = (a) => new Set(a).size === a.length;

let ok = { four: true, oneRight: true, rightText: true, unique: true, noSibling: true, sameShelf: true,
           useFour: true, useOneRight: true, useUnique: true, useNoSameSub: true, useNotRightText: true };
for (let seed = 1; seed <= 400; seed++) {
  for (const q of ALL) {
    const rand = seeded(seed * 31 + q.id.length);
    const n = Q.nameChoices(q, ALL, rand);
    ok.four = ok.four && n.length === 4;
    ok.oneRight = ok.oneRight && right(n).length === 1;
    ok.rightText = ok.rightText && right(n)[0].text === q.name;
    ok.unique = ok.unique && unique(texts(n));
    const wrong = n.filter((o) => !o.right).map((o) => ALL.find((x) => x.name === o.text));
    // Plenty of other devices here, so no wrong name shares the answer's first word.
    ok.noSibling = ok.noSibling && wrong.every((x) => x.name.split(" ")[0].toLowerCase() !== q.name.split(" ")[0].toLowerCase());
    // Wires and catheters have three fair others on their own shelf: all wrong names come from it.
    if (q.cat === "Catheters" || (q.cat === "Wires" && !q.name.startsWith("Amplatz")))
      ok.sameShelf = ok.sameShelf && wrong.every((x) => x.cat === q.cat);

    const u = Q.useChoices(q, ALL, rand);
    ok.useFour = ok.useFour && u.length === 4;
    ok.useOneRight = ok.useOneRight && right(u).length === 1 && right(u)[0].text === q.use;
    ok.useUnique = ok.useUnique && unique(texts(u).map((t) => t.toLowerCase()));
    const wrongUse = u.filter((o) => !o.right).map((o) => ALL.find((x) => x.use === o.text && x.id !== q.id));
    ok.useNoSameSub = ok.useNoSameSub && wrongUse.every((x) => !(x.cat === q.cat && x.sub === q.sub));
    ok.useNotRightText = ok.useNotRightText && texts(u).filter((t) => t.toLowerCase() === q.use.toLowerCase()).length === 1;
  }
}
eq("name: four choices", ok.four, true);
eq("name: exactly one right", ok.oneRight, true);
eq("name: the right one is the device's name", ok.rightText, true);
eq("name: no repeated choice", ok.unique, true);
eq("name: no look-alike sibling (Simmons 1 / Simmons 2)", ok.noSibling, true);
eq("name: wrong names from the same shelf when it has enough", ok.sameShelf, true);
eq("use: four choices", ok.useFour, true);
eq("use: exactly one right, the device's own use", ok.useOneRight, true);
eq("use: no repeated choice", ok.useUnique, true);
eq("use: no wrong use from the same subcategory", ok.useNoSameSub, true);
eq("use: a device with the same use text never shows as wrong", ok.useNotRightText, true);

// Detachable coils: Pushable coils reads the same, so it is never offered as a wrong use.
const coilUses = new Set();
for (let s = 1; s <= 200; s++) Q.useChoices(byId.coil, ALL, seeded(s)).forEach((o) => coilUses.add(o.text));
eq("same-text use offered only as the right answer", [...coilUses].filter((t) => t === "Precise vessel occlusion").length, 1);

// Amplatz Super Stiff: Amplatz Extra Stiff is a last resort, so it never shows with this many devices.
let sawSibling = false;
for (let s = 1; s <= 200; s++) sawSibling = sawSibling || texts(Q.nameChoices(byId.ass, ALL, seeded(s))).includes("Amplatz Extra Stiff");
eq("Amplatz Extra Stiff never offered for Amplatz Super Stiff", sawSibling, false);

// A tiny pool still works: the sibling is used rather than leaving a gap.
const tiny = [byId.ass, byId.aes];
const t = Q.nameChoices(byId.ass, tiny, seeded(3));
eq("tiny pool: right answer plus the only other device", texts(t).sort(), ["Amplatz Extra Stiff", "Amplatz Super Stiff"]);
eq("one device alone: just the answer", texts(Q.nameChoices(byId.ass, [byId.ass], seeded(3))), ["Amplatz Super Stiff"]);

// Devices whose name or use would also be right (notName, notUse) are never offered as wrong.
const listed = { ...byId.cobra, notName: ["pig", "pro"], notUse: ["sim1", "pig"] };
const pool = ALL.map((x) => (x.id === "cobra" ? listed : x));
const gotNames = new Set(), gotUses = new Set();
let full = true;
for (let s = 1; s <= 400; s++) {
  const n = Q.nameChoices(listed, pool, seeded(s)), u = Q.useChoices(listed, pool, seeded(s));
  full = full && n.length === 4 && u.length === 4;
  texts(n).forEach((x) => gotNames.add(x)); texts(u).forEach((x) => gotUses.add(x));
}
eq("notName never offered", ["Pigtail catheter", "Progreat"].filter((x) => gotNames.has(x)), []);
eq("notUse never offered", [byId.sim1.use, byId.pig.use].filter((x) => gotUses.has(x)), []);
eq("still four choices", full, true);

// Rounds
const r = Q.round(ALL, seeded(9));
eq("round holds ten", r.length, Q.ROUND);
eq("round has no repeats", unique(r.map((x) => x.id)), true);
eq("short pool: round is the whole pool", Q.round(ALL.slice(0, 4), seeded(9)).length, 4);
eq("round leaves the pool as it was", ALL[0].id, "glide");

// Over many rounds every device turns up first sometimes (the shuffle reaches every position).
const firsts = new Set();
for (let s = 1; s <= 600; s++) firsts.add(Q.round(ALL, seeded(s))[0].id);
eq("every device can open a round", firsts.size, ALL.length);

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
