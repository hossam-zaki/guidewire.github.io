// Checks the parts of "Suggest an edit" (static/edit.js) that don't need a page: what counts as a
// valid suggestion, the pacing between sends, the document saved to Firestore and the email fallback.
// Run: node tests/edit.test.js   (no packages needed)
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ctx = { console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "static", "edit.js"), "utf8"), ctx);
const E = ctx.GWEdit;

let fails = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")"));
}
const base = { section: "technique", suggestion: "Step 3 should mention the sheath size.", source: "", email: "" };
const field = (o) => { const r = E.validate(Object.assign({}, base, o)); return r.ok ? "ok" : r.field; };

// ---- validate
eq("a plain suggestion is fine", field({}), "ok");
eq("needs a section", field({ section: "" }), "section");
eq("needs a real suggestion", field({ suggestion: "  fix   " }), "suggestion");
eq("ten characters is enough", field({ suggestion: "0123456789" }), "ok");
eq("caps the length", field({ suggestion: "x".repeat(3001) }), "suggestion");
eq("3000 characters is allowed", field({ suggestion: "x".repeat(3000) }), "ok");
eq("three links are fine", field({ suggestion: "see https://a.org https://b.org www.c.org please" }), "ok");
eq("four links look like spam", field({ suggestion: "https://a.org https://b.org https://c.org http://d.org" }), "suggestion");
eq("links in the source count too", field({ source: "https://a.org https://b.org https://c.org https://d.org" }), "source");
eq("source can be long-ish", field({ source: "x".repeat(500) }), "ok");
eq("source is capped", field({ source: "x".repeat(501) }), "source");
eq("email is optional", field({ email: "   " }), "ok");
eq("a real email", field({ email: "reader@example.org" }), "ok");
eq("a broken email", field({ email: "reader@example" }), "email");
eq("validate message is for people", E.validate(Object.assign({}, base, { section: "" })).message, "Choose the section your suggestion is about.");

// ---- rateCheck
const now = 10 * 3600 * 1000;
eq("first send", E.rateCheck([], now).ok, true);
eq("nothing stored yet", E.rateCheck(null, now).ok, true);
eq("too soon after the last one", E.rateCheck([now - 10 * 1000], now).ok, false);
eq("30 seconds later is fine", E.rateCheck([now - 30 * 1000], now).ok, true);
const five = [1, 2, 3, 4, 5].map((m) => now - m * 60 * 1000);
eq("five in the last hour", E.rateCheck(five, now).ok, false);
eq("old sends drop off", E.rateCheck(five.map((t) => t - 3600 * 1000), now), { ok: true, times: [] });
eq("junk in storage is ignored", E.rateCheck(["x", null, now + 99999], now), { ok: true, times: [] });

// ---- payload: the document matches the Firestore rule's fields (see config.js)
const doc = E.payload({
  guide: "test-drainage", guideTitle: "Placeholder Drainage Guide", section: "technique", level: "student",
  quote: "  insert the\n  sheath ", suggestion: " Mention the 6 Fr sheath. ", source: " PMID 123 ", email: " Reader@Example.org ",
  from: "byline",
}, new Date("2026-12-31T04:00:00Z"));
eq("fields", Object.keys(doc.fields).sort(), ["createdAt", "email", "from", "guide", "guideTitle", "level", "quote", "section", "source", "suggestion"]);
eq("strings are trimmed", doc.fields.suggestion, { stringValue: "Mention the 6 Fr sheath." });
eq("quote whitespace collapsed", doc.fields.quote, { stringValue: "insert the sheath" });
eq("email lower-cased", doc.fields.email, { stringValue: "reader@example.org" });
eq("timestamp", doc.fields.createdAt, { timestampValue: "2026-12-31T04:00:00.000Z" });
eq("missing values are empty strings", E.payload({ guide: "g" }).fields.source, { stringValue: "" });
eq("long quote cut to 500", E.payload({ quote: "q".repeat(900) }).fields.quote.stringValue.length, 500);

// The rule in config.js lists the same fields and sections.
const cfg = fs.readFileSync(path.join(__dirname, "..", "static", "config.js"), "utf8");
const rule = cfg.slice(cfg.indexOf("match /edit_suggestions/{id}"));
const keys = JSON.parse(rule.match(/hasOnly\((\[[^\]]*\])\)/)[1].replace(/'/g, '"'));
eq("rule fields match the document", keys.slice().sort(), Object.keys(doc.fields).sort());
const sections = JSON.parse(rule.match(/section in (\[[^\]]*\])/)[1].replace(/'/g, '"'));
eq("rule sections", sections, ["overview", "workup", "equipment", "technique", "post", "figures", "videos", "references", "other"]);
const froms = JSON.parse(rule.match(/from in (\[[^\]]*\])/)[1].replace(/'/g, '"'));
eq("rule entry points", froms, ["byline", "end", ""]);
eq("rule limits match the form", [/quote\.size\(\) <= (\d+)/, /suggestion\.trim\(\)\.size\(\) >= (\d+)/, /suggestion\.size\(\) <= (\d+)/, /source\.size\(\) <= (\d+)/]
  .map((re) => Number(rule.match(re)[1])), [E.LIMITS.quote, E.LIMITS.suggestionMin, E.LIMITS.suggestion, E.LIMITS.source]);

// ---- mailto fallback
const m = E.mailto("team@guidewireapp.com", {
  guideTitle: "Placeholder Drainage Guide", url: "https://guidewireapp.com/articles/test-drainage/", section: "technique",
  sectionLabel: "Technique", level: "student", levelLabel: "Student", quote: "insert the sheath",
  suggestion: "Mention the 6 Fr sheath & dilator.", source: "PMID 123",
});
eq("mailto address", m.split("?")[0], "mailto:team@guidewireapp.com");
const q = new URLSearchParams(m.split("?")[1]);
eq("mailto subject", q.get("subject"), "Suggested edit: Placeholder Drainage Guide");
eq("mailto body", q.get("body").split("\n"), [
  "Suggested edit for Placeholder Drainage Guide (https://guidewireapp.com/articles/test-drainage/)",
  "Section: Technique", "Reading level: Student", "About this text: \u201cinsert the sheath\u201d", "Source: PMID 123", "",
  "Mention the 6 Fr sheath & dilator."]);
const long = E.mailto("a@b.co", { guideTitle: "T", section: "other", suggestion: "y".repeat(5000) });
const longBody = new URLSearchParams(long.split("?")[1]).get("body");
eq("long mail link fits", long.length <= 1900, true);
const symbols = E.mailto("a@b.co", { guideTitle: "T", section: "other", suggestion: "\u2265 5 mm, \u03b2 40\u00b0. ".repeat(100) });
eq("symbols count at their size in the link", [symbols.length <= 1900, symbols.length > 1800], [true, true]);
eq("a short one isn't cut", E.mailto("a@b.co", { guideTitle: "T", section: "other", suggestion: "Short one." }).includes("Cut%20short"), false);
eq("long mail says it was cut", longBody.endsWith("[Cut short here. Please paste the full text from the form.]"), true);
const longDraft = { guideTitle: "T", section: "other", suggestion: "y".repeat(3000), source: "PMID 123" };
eq("full text keeps everything", [E.mailText(longDraft).includes("y".repeat(3000)), E.mailText(longDraft).includes("PMID 123")], [true, true]);

// An emoji sitting right on the cut is dropped whole: half of one makes encodeURIComponent throw.
let cutMail = "";
for (let i = 1300; i < 1900; i++) {
  try { cutMail = E.mailto("a@b.co", { guideTitle: "T", section: "other", suggestion: "y".repeat(i) + "\u{1F600}".repeat(60) }); }
  catch (err) { cutMail = "threw at " + i; break; }
}
eq("emoji on the mail cut", cutMail.startsWith("mailto:a@b.co?"), true);
const cutDoc = E.payload({ guide: "g", quote: "y".repeat(499) + "\u{1F600}" }, new Date(0)).fields.quote.stringValue;
eq("emoji on the quote cut", cutDoc, "y".repeat(499));

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
