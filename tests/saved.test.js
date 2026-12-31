// Checks for Your guides' list logic (static/saved.js), with no page. Run: node tests/saved.test.js
globalThis.window = globalThis;
const path = require("path");
require(path.join(__dirname, "..", "static", "saved.js"));
const G = globalThis.GWGuides;
let fails = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")"));
}
const T = new Date(2026, 11, 27, 21, 0).getTime();  // Dec 27, 9 PM local
const H = 3600000, D = 24 * H;
const uae = { s: "uae", n: "Uterine Artery Embolization", c: "GU", k: "#CFAE55" };
const tips = { s: "tips", n: "TIPS", c: "Abdominal/GI", k: "#6E9B76" };
const slugs = (arr) => arr.map((x) => x.s);

// Stored data is whatever the browser has: never trust its shape.
eq("nothing stored", G.normalize(null), { saved: [], recent: [] });
eq("junk stored", G.normalize({ saved: "x", recent: [1, null, {}] }), { saved: [], recent: [] });
eq("one odd entry doesn't take the good ones with it",
  slugs(G.normalize({ saved: [{ s: "bad", n: { toString: null } }, { s: "b2", n: "B", t: { valueOf: null } }, { s: "uae", n: "U" }] }).saved), ["b2", "uae"]);
eq("bad slug dropped", G.normalize({ saved: [{ s: "../x", n: "X" }, { s: "<b>", n: "Y" }] }).saved, []);
eq("unnamed entry dropped", G.normalize({ saved: [{ s: "uae" }] }).saved, []);
eq("bad color dropped", G.normalize({ saved: [{ s: "uae", n: "U", k: "red;background:url(x)" }] }).saved[0].k, undefined);
eq("unknown section dropped", G.normalize({ recent: [{ s: "uae", n: "U", sec: "nope" }] }).recent[0].sec, undefined);
eq("duplicates kept once", slugs(G.normalize({ saved: [{ s: "a", n: "A" }, { s: "a", n: "A2" }] }).saved), ["a"]);

// Reading a guide.
let d = G.visit(null, uae, T);
eq("first visit is recently read", slugs(d.recent), ["uae"]);
eq("not saved by reading", d.saved, []);
d = G.visit(d, tips, T + H);
eq("newest first", slugs(d.recent), ["tips", "uae"]);
d = G.setSection(d, "uae", "technique", T + 2 * H);
eq("section recorded", d.recent[0].sec, "technique");
eq("reading on in an older tab moves it up", slugs(d.recent), ["uae", "tips"]);
d = G.visit(d, tips, T + 2 * H);
d = G.visit(d, uae, T + 3 * H);
eq("reopening moves it to the top", slugs(d.recent), ["uae", "tips"]);
eq("reopening keeps the place", d.recent[0].sec, "technique");
eq("section for an unread guide ignored", G.setSection(d, "nope", "technique", T).recent.length, 2);
eq("unknown section ignored", G.setSection(d, "uae", "nope", T).recent[0].sec, "technique");
let many = null;
for (let i = 0; i < 20; i++) many = G.visit(many, { s: "g" + i, n: "G" + i, c: "GU" }, T + i);
eq("recent list capped at 12", many.recent.length, 12);
eq("oldest falls off", many.recent[11].s, "g8");

// Saving.
d = G.toggleSave(d, tips, T + 4 * H);
eq("saved", G.isSaved(d, "tips"), true);
eq("save keeps the name", d.saved[0].n, "TIPS");
d = G.toggleSave(d, tips, T + 5 * H);
eq("pressing again unsaves", G.isSaved(d, "tips"), false);
d = G.toggleSave(G.toggleSave(d, tips, T), uae, T + H);
eq("newest save first", slugs(d.saved), ["uae", "tips"]);
eq("unsave", slugs(G.unsave(d, "uae").saved), ["tips"]);
eq("forget from recent leaves saved", [slugs(G.forget(d, "uae").recent), slugs(G.forget(d, "uae").saved)], [["tips"], ["uae", "tips"]]);
eq("clear recent leaves saved", [G.clearRecent(d).recent, slugs(G.clearRecent(d).saved)], [[], ["uae", "tips"]]);
const renamed = G.visit(d, { s: "uae", n: "Uterine Fibroid Embolization", c: "GU" }, T);
eq("visiting refreshes a saved guide's name", renamed.saved[0].n, "Uterine Fibroid Embolization");

let sixty = null;
for (let i = 0; i < 80; i++) sixty = G.toggleSave(sixty, { s: "g" + i, n: "G" + i, c: "GU" }, T + i);
eq("saving many guides never drops an old one", [sixty.saved.length, G.isSaved(sixty, "g0")], [80, true]);

// A saved guide's place outlasts the recent list.
let far = G.setSection(G.visit(null, uae, T), "uae", "technique", T);
far = G.toggleSave(far, uae, T);
for (let i = 0; i < 12; i++) far = G.visit(far, { s: "g" + i, n: "G" + i, c: "GU" }, T + i);
eq("saved guide has left the recent list", far.recent.some((x) => x.s === "uae"), false);
eq("...but keeps its place", G.view(far, T).saved[0].sec, "technique");
eq("...also when reopened", G.visit(far, uae, T).recent[0].sec, "technique");
eq("Clear forgets the place too", G.view(G.clearRecent(far), T).saved[0].sec, "");

// What the panel shows.
let v = G.view(d, T + 6 * H);
eq("saved guides listed", slugs(v.saved), ["uae", "tips"]);
eq("saved guide shows its place", v.saved[0].sec, "technique");
eq("a saved guide isn't also under recent", slugs(v.recent), []);
eq("overview is not a place to continue", G.view(G.setSection(d, "tips", "overview", T), T).saved[1].sec, "");
const d2 = G.visit(G.visit(null, tips, T - 2 * D), uae, T);
v = G.view(d2, T);
eq("recent shows when", v.recent.map((x) => x.when), ["Today", "2 days ago"]);
eq("never-opened saved guide has no when", G.view(G.toggleSave(null, uae, T), T).saved[0].when, "");
let lots = null;
for (let i = 0; i < 10; i++) lots = G.visit(lots, { s: "g" + i, n: "G" + i, c: "GU" }, T + i);
eq("panel shows 6 recent", G.view(lots, T).recent.length, 6);

// Days, by the calendar and not by 24-hour blocks.
eq("same day", G.ago(T - 20 * H, T), "Today");
eq("late last night is yesterday", G.ago(new Date(2026, 11, 26, 23, 30).getTime(), new Date(2026, 11, 27, 0, 30).getTime()), "Yesterday");
eq("3 days", G.ago(T - 3 * D, T), "3 days ago");
eq("10 days", G.ago(T - 10 * D, T), "Last week");
eq("3 weeks", G.ago(T - 21 * D, T), "3 weeks ago");
eq("old", G.ago(T - 90 * D, T), "A while ago");
eq("no time", G.ago(0, T), "");

// Dropping guides that no longer exist (the Articles page knows every guide).
const p = G.prune(G.toggleSave(G.visit(null, { s: "gone", n: "Gone", c: "GU" }, T), uae, T),
  { uae: { n: "UAE (renamed)", c: "GU", k: "#CFAE55" } });
eq("deleted guide dropped from recent", p.recent, []);
eq("existing guide kept and renamed", [slugs(p.saved), p.saved[0].n], [["uae"], "UAE (renamed)"]);

const fresh = G.toggleSave(null, { s: "new-guide", n: "New", c: "GU" }, T);
eq("an older copy of the page doesn't drop a guide saved since", slugs(G.prune(fresh, { uae: { n: "UAE" } }, T - D).saved), ["new-guide"]);
eq("a newer page without it does", G.prune(fresh, { uae: { n: "UAE" } }, T + D).saved, []);

// Links.
eq("link to the place", G.href("", { s: "uae", sec: "technique" }), "/articles/uae/#technique");
eq("link with base path", G.href("/guidewire.github.io", { s: "uae", sec: "" }), "/guidewire.github.io/articles/uae/");

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
