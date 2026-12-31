// Checks for the case prep sheet's script (static/prep.js). Run: node tests/prep.test.js
//
// No browser or jsdom is needed: a small stand-in DOM below models the markup build_prep() writes
// (a list item whose first child is its tick box, labels without one, a Supply Room link, the level
// tabs, Print and Clear ticks) and a stand-in localStorage, then clicks through the page.
"use strict";
const path = require("path");
const P = require(path.join(__dirname, "..", "static", "prep.js"));

let fails = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + label + (ok ? "" : ": " + JSON.stringify(got) + " (want " + JSON.stringify(want) + ")"));
}

// ---------- stand-in DOM ----------
class El {
  constructor(tag, attrs, kids) {
    this.tagName = tag.toUpperCase();
    this.attrs = Object.assign({}, attrs || {});
    this.children = [];
    this.parentElement = null;
    this.listeners = {};
    this.checked = false;
    this.hidden = "hidden" in this.attrs;
    const self = this;
    this.classList = {
      contains: (c) => (self.attrs.class || "").split(/\s+/).includes(c),
      toggle: (c, on) => {
        const set = new Set((self.attrs.class || "").split(/\s+/).filter(Boolean));
        if (on === undefined ? !set.has(c) : on) set.add(c); else set.delete(c);
        self.attrs.class = [...set].join(" ");
      },
    };
    (kids || []).forEach((k) => this.append(k));
  }
  append(k) { k.parentElement = this; this.children.push(k); return this; }
  get firstElementChild() { return this.children[0] || null; }
  getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; }
  setAttribute(n, v) { this.attrs[n] = String(v); }
  hasAttribute(n) { return n in this.attrs; }
  matches(sel) {
    return sel.split(",").map((s) => s.trim()).some((s) => {
      if (s.startsWith(".")) return this.classList.contains(s.slice(1));
      if (s.startsWith("[")) return this.hasAttribute(s.slice(1, -1));
      return this.tagName === s.toUpperCase();
    });
  }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelectorAll(sel) { return this.all().filter((e) => e.matches(sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest(sel) { for (let n = this; n; n = n.parentElement) if (n.matches(sel)) return n; return null; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  dispatch(type, target) {
    const ev = { type: type, target: target || this };
    for (let n = ev.target; n; n = n.parentElement) (n.listeners[type] || []).forEach((fn) => fn(ev));
  }
  click() {
    if (this.tagName === "INPUT") { this.checked = !this.checked; this.dispatch("click"); this.dispatch("change"); }
    else this.dispatch("click");
  }
}
const h = (tag, attrs, ...kids) => new El(tag, attrs, kids);
const box = (id) => h("input", { type: "checkbox", class: "pc-box", "data-check": id });

function page() {
  const items = {
    labs: h("li", {}, box("workup-hy-1"), h("strong", {})),
    imaging: h("li", {}, box("workup-hy-2"), h("ul", {}, h("li", {}))),
    label: h("li", { class: "list-label" }),
    pearl: h("li", { class: "callout callout-pearl" }, h("strong", {})),
    sheath: h("li", {}, box("equipment-1"), h("a", { class: "device-link", href: "/supply-room/x/" })),
    student: h("li", {}, box("workup-student-1")),
  };
  const btn = (k, on) => h("button", { "data-level-btn": k, "aria-selected": on ? "true" : "false" });
  const levels = [btn("hy", true), btn("student"), btn("clinician")];
  const print = h("button", { "data-pc-print": "" });
  const clear = h("button", { "data-pc-clear": "", hidden: "" });
  const root = h("div", { "data-prep": "uae", "data-level-root": "" },
    h("div", {}, ...levels, print, clear),
    h("ul", { class: "pc-check" }, items.labs, items.imaging, items.label, items.pearl),
    h("ul", { class: "pc-check pc-equip" }, items.sheath),
    h("div", { "data-level": "student" }, h("ul", { class: "pc-check" }, items.student)));
  // What site.js does for [data-level-root] (registered first, as site.js loads before prep.js).
  levels.forEach((b) => b.addEventListener("click", () => levels.forEach((x) => x.setAttribute("aria-selected", x === b ? "true" : "false"))));
  return { root, items, levels, print, clear, box: (k) => items[k].firstElementChild };
}

function storage() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

const DAY1 = new Date(2026, 11, 26, 7, 30);
const DAY2 = new Date(2026, 11, 27, 6, 0);
const saved = (s) => JSON.parse(s.getItem("gw-prep:uae") || "null");

// ---------- pure helpers ----------
eq("today() is the local calendar day", P.today(DAY1), "2026-12-26");
eq("today() pads month and day", P.today(new Date(2027, 0, 5)), "2027-01-05");
{
  const s = storage();
  P.writeTicks(s, "uae", "2026-12-26", ["a", "b"]);
  eq("ticks read back the same day", P.readTicks(s, "uae", "2026-12-26"), ["a", "b"]);
  eq("ticks from an earlier day are dropped", P.readTicks(s, "uae", "2026-12-27"), []);
  eq("...and removed from storage", s.getItem("gw-prep:uae"), null);
  s.setItem("gw-prep:uae", "{not json");
  eq("corrupt storage gives no ticks", P.readTicks(s, "uae", "2026-12-26"), []);
  P.writeTicks(s, "uae", "2026-12-26", []);
  eq("no ticks leaves nothing stored", s.getItem("gw-prep:uae"), null);
}

// ---------- click-through ----------
{
  const s = storage();
  const pg = page();
  P.init(pg.root, s, () => DAY1);
  eq("fresh page: nothing ticked", pg.root.querySelectorAll(".pc-box").filter((b) => b.checked).length, 0);
  eq("fresh page: Clear ticks hidden", pg.clear.hidden, true);
  eq("fresh page: nothing stored", s.getItem("gw-prep:uae"), null);

  pg.box("labs").click();
  eq("ticking a box marks its item done", pg.items.labs.classList.contains("pc-done"), true);
  eq("ticking a box stores it for today", saved(s), { d: "2026-12-26", c: ["workup-hy-1"] });
  eq("Clear ticks appears", pg.clear.hidden, false);

  pg.items.imaging.children[1].dispatch("click", pg.items.imaging.children[1].children[0]);
  eq("tapping a sub-bullet ticks its item", pg.box("imaging").checked, true);
  pg.items.labs.children[1].dispatch("click", pg.items.labs.children[1]);
  eq("tapping an item's text unticks it", pg.box("labs").checked, false);
  eq("...and it is no longer marked done", pg.items.labs.classList.contains("pc-done"), false);

  pg.items.sheath.children[1].dispatch("click", pg.items.sheath.children[1]);
  eq("tapping a Supply Room link doesn't tick", pg.box("sheath").checked, false);
  pg.items.label.dispatch("click");
  pg.items.pearl.children[0].dispatch("click", pg.items.pearl.children[0]);
  eq("labels and Pearl callouts have no tick", saved(s).c, ["workup-hy-2"]);

  pg.box("sheath").click();
  pg.box("student").click();
  eq("ticks on any level are kept", saved(s).c, ["workup-hy-2", "equipment-1", "workup-student-1"]);

  // reload the same day
  const pg2 = page();
  P.init(pg2.root, s, () => new Date(2026, 11, 26, 21, 0));
  eq("reload the same day restores ticks", ["labs", "imaging", "sheath", "student"].map((k) => pg2.box(k).checked), [false, true, true, true]);
  eq("restored items are marked done", pg2.items.imaging.classList.contains("pc-done"), true);
  eq("Clear ticks shows after reload", pg2.clear.hidden, false);

  pg2.clear.click();
  eq("Clear ticks unticks everything", pg2.root.querySelectorAll(".pc-box").some((b) => b.checked), false);
  eq("Clear ticks empties storage", s.getItem("gw-prep:uae"), null);
  eq("Clear ticks hides itself", pg2.clear.hidden, true);

  // ticks don't carry over to tomorrow
  pg2.box("labs").click();
  const pg3 = page();
  P.init(pg3.root, s, () => DAY2);
  eq("next day starts clean", pg3.root.querySelectorAll(".pc-box").some((b) => b.checked), false);
  eq("next day: yesterday's ticks deleted", s.getItem("gw-prep:uae"), null);

  // another guide's ticks are separate
  s.setItem("gw-prep:pae", JSON.stringify({ d: "2026-12-27", c: ["workup-hy-1"] }));
  const pg4 = page();
  P.init(pg4.root, s, () => DAY2);
  eq("another guide's ticks don't show here", pg4.box("labs").checked, false);
}

// ---------- a sheet left open past midnight ----------
{
  const s = storage();
  const pg = page();
  let now = DAY1;
  P.init(pg.root, s, () => now);
  pg.box("labs").click();
  pg.box("imaging").click();
  now = DAY2;
  pg.box("sheath").click();
  eq("after midnight, yesterday's ticks go and the new one stays", ["labs", "imaging", "sheath"].map((k) => pg.box(k).checked), [false, false, true]);
  eq("...stored under the new day", saved(s), { d: "2026-12-27", c: ["equipment-1"] });
}
{
  const s = storage();
  const pg = page();
  let now = DAY1;
  P.init(pg.root, s, () => now);
  pg.box("labs").click();
  now = DAY2;
  pg.items.labs.children[1].dispatch("click", pg.items.labs.children[1]);
  eq("tapping yesterday's ticked item ticks it for today", saved(s), { d: "2026-12-27", c: ["workup-hy-1"] });
}

// ---------- two tabs, and printing after midnight ----------
{
  const s = storage();
  const tab = () => {
    const on = {};
    let tick = null;
    global.window = { addEventListener: (t, fn) => { (on[t] = on[t] || []).push(fn); }, setInterval: (fn) => { tick = fn; } };
    const pg = page();
    let now = DAY1;
    P.init(pg.root, s, () => now);
    delete global.window;
    return { pg, wait: () => tick(), fire: (t, ev) => on[t].forEach((fn) => fn(ev || {})), at: (d) => { now = d; } };
  };
  const a = tab(), b = tab();
  a.pg.box("labs").click();
  b.fire("storage", { key: "gw-prep:uae" });
  eq("a tick in one tab shows in the other", b.pg.box("labs").checked, true);
  b.pg.box("sheath").click();
  eq("ticking in the second tab keeps the first tab's tick", saved(s).c, ["workup-hy-1", "equipment-1"]);
  s.setItem("gw-prep:uae", JSON.stringify({ d: "2026-12-26", c: ["workup-hy-1", "equipment-1", "equipment-new"] }));
  b.fire("storage", { key: "gw-prep:uae" });
  eq("a tick on an item only the other tab has is left alone", saved(s).c, ["workup-hy-1", "equipment-1", "equipment-new"]);
  let writes = 0;
  const set = s.setItem;
  s.setItem = (k, v) => { writes++; set(k, v); };
  b.fire("storage", { key: "gw-prep:uae" });
  s.setItem = set;
  eq("showing another tab's ticks writes nothing back", writes, 0);
  s.setItem("gw-prep:uae", JSON.stringify({ d: "2026-12-26", c: ["workup-hy-1", "equipment-1", "workup-hy-2"] }));  // not announced yet
  b.pg.box("student").click();
  eq("ticking keeps a tick another tab has just stored", saved(s).c, ["workup-hy-1", "workup-hy-2", "equipment-1", "workup-student-1"]);
  b.pg.box("imaging").checked = true;
  s.setItem("gw-prep:uae", JSON.stringify({ d: "2026-12-26", c: ["workup-hy-1", "equipment-1"] }));
  b.fire("pageshow", { persisted: false });
  eq("ticks the browser put back on its own give way to what's stored", ["labs", "imaging", "sheath"].map((k) => b.pg.box(k).checked), [true, false, true]);
  b.fire("storage", { key: "gw-level" });
  eq("other keys are ignored", b.pg.box("sheath").checked, true);
  a.wait();
  eq("the clock check changes nothing the same day", a.pg.box("labs").checked, true);
  a.at(DAY2);
  a.wait();
  eq("left on screen past midnight, the ticks clear by themselves", a.pg.root.querySelectorAll(".pc-box").some((x) => x.checked), false);
  b.at(DAY2);
  b.fire("beforeprint");
  eq("printing after midnight prints a clean sheet", b.pg.root.querySelectorAll(".pc-box").some((x) => x.checked), false);
}

// ---------- old ticks, and a browser that can't store them ----------
{
  const s = storage();
  Object.defineProperty(s, "length", { get: () => s.m.size });
  s.key = (i) => [...s.m.keys()][i];
  s.setItem("gw-prep:dvt", JSON.stringify({ d: "2026-12-20", c: ["equipment-1"] }));
  s.setItem("gw-prep:gae", JSON.stringify({ d: "2026-12-26", c: ["equipment-1"] }));
  P.init(page().root, s, () => DAY1);
  eq("other guides' old ticks are deleted, today's stay", [...s.m.keys()], ["gw-prep:gae"]);
}
{
  const s = storage();
  const pg = page();
  const note = h("p", { "data-pc-keep": "" });
  note.textContent = "Ticks stay on this device until the end of the day.";
  pg.root.append(note);
  P.init(pg.root, s, () => DAY1);
  pg.box("labs").click();
  eq("the note stands while ticks are stored", note.textContent.startsWith("Ticks stay"), true);
  s.setItem = () => { throw new Error("full"); };
  pg.box("sheath").click();
  eq("a tick that can't be stored says so", note.textContent.startsWith("This browser isn't storing ticks"), true);
  pg.box("imaging").click();
  eq("...and ticks still work on the page", ["labs", "sheath", "imaging"].map((k) => pg.box(k).checked), [true, true, true]);
}

// ---------- level and print ----------
{
  const s = storage();
  const pg = page();
  P.init(pg.root, s, () => DAY1);
  eq("opens at High Yield with nothing stored", pg.levels.map((b) => b.getAttribute("aria-selected")), ["true", "false", "false"]);
  pg.levels[2].click();
  eq("picking a level remembers it for prep sheets", s.getItem("gw-prep-level"), "clinician");
  eq("the full guide's level key is untouched", s.getItem("gw-level"), null);

  const pg2 = page();
  P.init(pg2.root, s, () => DAY1);
  eq("next prep sheet opens at the remembered level", pg2.levels.map((b) => b.getAttribute("aria-selected")), ["false", "false", "true"]);

  s.setItem("gw-prep-level", "nonsense");
  const pg3 = page();
  P.init(pg3.root, s, () => DAY1);
  eq("an unknown stored level is ignored", pg3.levels[0].getAttribute("aria-selected"), "true");

  let printed = 0;
  global.window = { print: () => { printed++; } };
  pg3.print.click();
  eq("Print or save as PDF opens the print dialog", printed, 1);
  delete global.window;
}

// ---------- storage that throws (private browsing) ----------
{
  const bad = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
  const pg = page();
  let ok = true;
  try { P.init(pg.root, bad, () => DAY1); pg.box("labs").click(); pg.levels[1].click(); } catch (err) { ok = false; }
  eq("blocked storage: page still works", ok && pg.box("labs").checked, true);
}

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
