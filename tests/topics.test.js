// Checks for static/topics.js, the "Claim this topic" buttons on the open topics board (/contribute/).
// Run: node tests/topics.test.js   (no packages needed)
//
// Part one tests the text helpers. Part two runs the whole script against a small stand-in for the
// page (just the elements and calls topics.js uses), so the claim, switch, remove and reset steps are
// checked without a browser. tests/topics_dom.test.js does the same on the built page in jsdom, with
// site.js sending the form.
const path = require("path");
const fs = require("fs");
const T = require(path.join(__dirname, "..", "static", "topics.js"));

let fails = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + label + ": " + JSON.stringify(got) + (ok ? "" : " (want " + JSON.stringify(want) + ")"));
}

// ---------- text helpers ----------
eq("claim into an empty box", T.withClaim("", "Y90 Radioembolization", ""), "Claim: Y90 Radioembolization");
eq("claim keeps what the reader typed, under it", T.withClaim("TIPS, pediatric IR", "Y90 Radioembolization", ""),
  "Claim: Y90 Radioembolization\nTIPS, pediatric IR");
eq("switching topics replaces the claim line", T.withClaim("Claim: Y90 Radioembolization\nTIPS", "GI Bleed Embolization", "Y90 Radioembolization"),
  "Claim: GI Bleed Embolization\nTIPS");
eq("claiming the same topic twice adds one line", T.withClaim("Claim: Y90 Radioembolization\nTIPS", "Y90 Radioembolization", "Y90 Radioembolization"),
  "Claim: Y90 Radioembolization\nTIPS");
eq("a claim line the reader moved down is still replaced", T.withClaim("TIPS\nClaim: Y90 Radioembolization", "GI Bleed Embolization", "Y90 Radioembolization"),
  "Claim: GI Bleed Embolization\nTIPS");
eq("remove takes out only the claim line", T.withoutClaim("Claim: Y90 Radioembolization\nTIPS\nY90 dosimetry", "Y90 Radioembolization"),
  "TIPS\nY90 dosimetry");
eq("remove with nothing claimed keeps the text", T.withoutClaim("  TIPS", ""), "TIPS");
eq("a line that only mentions the topic stays", T.withoutClaim("I'd like to claim: Y90 Radioembolization later", "Y90 Radioembolization"),
  "I'd like to claim: Y90 Radioembolization later");
eq("topic from the address", T.topicFromQuery("?from=home&topic=y90", ["y90", "gi-bleed"]), "y90");
eq("unknown topic in the address is ignored", T.topicFromQuery("?topic=tips", ["y90"]), "");
eq("taken topic in the address is ignored", T.topicFromQuery("?topic=drafting-one", ["y90"]), "");
eq("no topic in the address", T.topicFromQuery("", ["y90"]), "");
eq("claim line fits the form's 1000 characters with a 120-character title", (T.PREFIX + "x".repeat(120)).length <= 1000, true);

// ---------- the whole script on a stand-in page ----------
function el(tag, attrs) {
  const node = {
    tagName: tag, dataset: {}, attrs: {}, hidden: false, value: "", checked: false, textContent: "", listeners: {},
    classList: { set: new Set(), toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); }, contains(c) { return this.set.has(c); } },
    setAttribute(k, v) { this.attrs[k] = String(v); }, removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    fire(type) { let stopped = false; (this.listeners[type] || []).forEach((fn) => fn({ preventDefault() { stopped = true; } })); return stopped; },
    focus() { page.focused = this; }, scrollIntoView() { page.scrolled++; },
  };
  Object.assign(node, attrs || {});
  return node;
}
const page = { focused: null, scrolled: 0, events: [], address: "" };
function setup(search) {
  page.focused = null; page.scrolled = 0; page.events = []; page.address = "";
  const buttons = [
    Object.assign(el("a"), { dataset: { topicClaim: "y90", topicTitle: "Y90 Radioembolization" } }),
    Object.assign(el("a"), { dataset: { topicClaim: "gi-bleed", topicTitle: "GI Bleed Embolization" } }),
  ];
  const banner = el("div", { hidden: true }), title = el("strong"), clear = el("button");
  const roles = ["contributor", "editor", "both"].map((v) => el("input", { value: v, checked: v === "contributor" }));
  const interests = el("textarea"), name = el("input");
  const form = el("form", { elements: { interests, name } });
  form.querySelector = (sel) => ({
    "[data-apply-claim]": banner, "[data-claim-title]": title, "[data-claim-clear]": clear,
    'input[name=role][value="contributor"]': roles[0], "input[name=role]:checked": roles.find((r) => r.checked) || null,
  })[sel];
  const doc = {
    querySelector: (sel) => (sel === "form[data-apply]" ? form : null),
    querySelectorAll: (sel) => (sel === "[data-topic-claim]" ? buttons : []),
  };
  const win = { gtag: (kind, name, params) => page.events.push([name, params]) };
  const loc = { search: search || "", pathname: "/contribute/" };
  const hist = { replaceState: (s, t, url) => { page.address = url; loc.search = url.includes("?") ? "?" + url.split("?")[1].split("#")[0] : ""; } };
  const src = fs.readFileSync(path.join(__dirname, "..", "static", "topics.js"), "utf8");
  new Function("document", "window", "location", "history", "module", src)(doc, win, loc, hist, undefined);
  return { buttons, banner, title, clear, roles, interests, name, form };
}

let p = setup("?from=home-contributors");
eq("nothing claimed on load", [p.banner.hidden, p.form.dataset.topic], [true, undefined]);
p.roles[0].checked = false; p.roles[1].checked = true;  // reader had picked the editorial board
p.interests.value = "TIPS";
eq("click is handled by the script, not followed", p.buttons[0].fire("click"), true);
eq("claim is recorded on the form for site.js", [p.form.dataset.topic, p.form.dataset.topicTitle], ["y90", "Y90 Radioembolization"]);
eq("topics box gets the claim line first", p.interests.value, "Claim: Y90 Radioembolization\nTIPS");
eq("switches to Write a guide", p.roles[0].checked, true);
eq("banner says what is claimed", [p.banner.hidden, p.title.textContent], [false, "Y90 Radioembolization"]);
eq("button shows it", [p.buttons[0].textContent, p.buttons[0].classList.contains("is-claimed"), p.buttons[0].attrs["aria-current"],
  p.buttons[1].textContent], ["Claiming this topic", true, "true", "Claim this topic"]);
eq("address can be shared", page.address, "/contribute/?from=home-contributors&topic=y90#apply");
eq("scrolls to the form and puts the cursor in Full name", [page.scrolled, page.focused === p.name], [1, true]);
eq("counted in analytics with the topic id only", page.events, [["topic_claim_start", { topic: "y90" }]]);

p.buttons[1].fire("click");
eq("switching topics", [p.form.dataset.topic, p.interests.value, p.buttons[0].textContent, p.buttons[1].textContent],
  ["gi-bleed", "Claim: GI Bleed Embolization\nTIPS", "Claim this topic", "Claiming this topic"]);

p.clear.fire("click");
eq("Remove clears the claim and its line", [p.form.dataset.topic, p.banner.hidden, p.interests.value, page.address],
  [undefined, true, "TIPS", "/contribute/?from=home-contributors"]);
eq("cursor goes to the topics box", page.focused === p.interests, true);

p = setup("");
p.roles[0].checked = false; p.roles[2].checked = true;  // "Both" still writes
p.buttons[0].fire("click");
eq("Both stays chosen", [p.roles[0].checked, p.roles[2].checked], [false, true]);
p.form.fire("reset");
eq("a sent form drops the claim", [p.form.dataset.topic, p.banner.hidden, p.buttons[0].textContent], [undefined, true, "Claim this topic"]);

p = setup("?topic=gi-bleed");
eq("a claim link opens with the topic claimed", [p.form.dataset.topic, p.interests.value, p.banner.hidden], ["gi-bleed", "Claim: GI Bleed Embolization", false]);
eq("without scrolling or counting a click", [page.scrolled, page.events.length], [0, 0]);

p = setup("?topic=not-on-the-board");
eq("a topic that isn't open is ignored", [p.form.dataset.topic, p.banner.hidden], [undefined, true]);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
