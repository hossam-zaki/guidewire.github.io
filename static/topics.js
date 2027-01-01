// Open topics board on /contribute/ (build.py build_topics_board; the list is static/topics.json).
//
// "Claim this topic" fills in the application form below the board: it picks "Write a guide",
// puts "Claim: <topic>" on the first line of the topics box and shows which topic is being
// claimed. The claim is sent with the rest of the form by site.js, to the same `applications`
// collection, with source "topic:<id>" (form.dataset.topic). Nothing else is saved or sent.
//
// Without this script each button is a plain link to /contribute/?topic=<id>#apply, and the
// reader types the topic themselves. ?topic=<id> in the address claims that topic on load,
// so a claim link can be shared.
(function () {
  "use strict";

  const PREFIX = "Claim: ";

  // The topics box with the claim line for `title` first, and any earlier claim line taken out.
  function withClaim(interests, title, previousTitle) {
    const rest = withoutClaim(interests || "", previousTitle);
    const cleaned = withoutClaim(rest, title);
    return PREFIX + title + (cleaned ? "\n" + cleaned : "");
  }

  // The topics box without the claim line for `title` (and no blank lines left at its start).
  function withoutClaim(interests, title) {
    if (!title) return (interests || "").replace(/^\s+/, "");
    const line = PREFIX + title;
    return (interests || "").split("\n").filter(function (l) { return l.trim() !== line; }).join("\n").replace(/^\s+/, "");
  }

  // The topic id from a query string, if the board lists it as open to claim.
  function topicFromQuery(search, openIds) {
    let id = "";
    try { id = new URLSearchParams(search || "").get("topic") || ""; } catch (err) { return ""; }
    return openIds.indexOf(id) >= 0 ? id : "";
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { withClaim: withClaim, withoutClaim: withoutClaim, topicFromQuery: topicFromQuery, PREFIX: PREFIX };
  }
  if (typeof document === "undefined") return;

  function track(name, params) {
    try { if (typeof window.gtag === "function") window.gtag("event", name, params || {}); } catch (err) { /* never break the page */ }
  }

  const form = document.querySelector("form[data-apply]");
  const buttons = Array.prototype.slice.call(document.querySelectorAll("[data-topic-claim]"));
  if (!form || !buttons.length) return;
  const banner = form.querySelector("[data-apply-claim]");
  const bannerTitle = form.querySelector("[data-claim-title]");
  const interests = form.elements.interests;
  const openIds = buttons.map(function (b) { return b.dataset.topicClaim; });

  function titleOf(id) {
    const b = buttons.filter(function (x) { return x.dataset.topicClaim === id; })[0];
    return b ? b.dataset.topicTitle : "";
  }

  function markButtons(id) {
    buttons.forEach(function (b) {
      const on = b.dataset.topicClaim === id;
      b.textContent = on ? "Claiming this topic" : "Claim this topic";
      b.classList.toggle("is-claimed", on);
      if (on) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
  }

  function setAddress(id) {
    try {
      const params = new URLSearchParams(location.search);
      if (id) params.set("topic", id); else params.delete("topic");
      const q = params.toString();
      history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + (id ? "#apply" : ""));
    } catch (err) { /* the address just doesn't change */ }
  }

  function claim(id, opts) {
    const title = titleOf(id);
    if (!title) return;
    const previous = form.dataset.topicTitle || "";
    form.dataset.topic = id;
    form.dataset.topicTitle = title;
    const writer = form.querySelector('input[name=role][value="contributor"]');
    const role = form.querySelector("input[name=role]:checked");
    if (writer && (!role || role.value === "editor")) writer.checked = true;  // "Both" still writes, so it stays
    interests.value = withClaim(interests.value, title, previous);
    bannerTitle.textContent = title;
    banner.hidden = false;
    markButtons(id);
    setAddress(id);
    if (!opts || !opts.quiet) {
      track("topic_claim_start", { topic: id });
      form.scrollIntoView({ block: "start" });
      const name = form.elements.name;
      if (name && !name.value) name.focus({ preventScroll: true }); else banner.focus && banner.focus({ preventScroll: true });
    }
  }

  function unclaim(keepText) {
    const title = form.dataset.topicTitle || "";
    delete form.dataset.topic;
    delete form.dataset.topicTitle;
    if (!keepText) interests.value = withoutClaim(interests.value, title);
    banner.hidden = true;
    markButtons("");
    setAddress("");
  }

  banner.tabIndex = -1;
  buttons.forEach(function (b) {
    b.addEventListener("click", function (ev) {
      ev.preventDefault();
      claim(b.dataset.topicClaim);
    });
  });
  form.querySelector("[data-claim-clear]").addEventListener("click", function () {
    unclaim(false);
    interests.focus();
  });
  // site.js resets the form after a claim is sent; the claim goes with it.
  form.addEventListener("reset", function () { unclaim(true); });

  const fromAddress = topicFromQuery(location.search, openIds);
  if (fromAddress) claim(fromAddress, { quiet: true });
})();
