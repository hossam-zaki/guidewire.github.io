// "Suggest an edit" on guide pages.
//
// A reader picks the section, writes what should change and, if they like, a source and an email
// for a reply. The suggestion is saved to the Firestore collection `edit_suggestions` (create-only
// for the public; the rule is in config.js) for the editors to review. Nothing on the page changes.
//
// Entry points: the "Suggest an edit" button in the byline (hidden until this script runs) and the
// "Suggest an edit" link at the end of the guide (a plain link to /contribute/ without the script).
// If the reader has just selected some text in the guide, the form quotes it and picks its section.
//
// Spam: a hidden honeypot field (saves nothing), a minimum time between opening the form and sending, a cap on links,
// and at most one suggestion every 30 seconds and five an hour from the same browser. These stop
// form-filling bots, not someone writing to Firestore directly; the Firestore rule caps the size of
// every field, and Firebase App Check would be the next step if spam ever gets through.
//
// If saving fails (offline, or the Firestore rule isn't in place yet), the form offers the same text
// as an email to the address in the button's data-edit-contact, so nothing the reader wrote is lost.
(function () {
  var G = typeof window !== "undefined" ? window : globalThis;

  var LIMITS = {
    suggestionMin: 10, suggestion: 3000, source: 500, quote: 500, email: 253,
    links: 3, gapMs: 30 * 1000, perHour: 5, minOpenMs: 3000, mail: 1900, sendMs: 20 * 1000,
  };
  var EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  var STORE = "gw-edit-sent";

  function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }

  // The first max characters, without cutting an emoji in half (half of one can't be sent or put in a link).
  function cut(s, max) {
    s = String(s == null ? "" : s);
    return s.slice(0, max).replace(/[\ud800-\udbff]$/, "");
  }

  function countLinks(text) {
    var m = String(text || "").match(/(https?:\/\/|www\.)\S+/gi);
    return m ? m.length : 0;
  }

  // f: {section, suggestion, source, email}. Returns {ok: true} or {ok: false, field, message}.
  function validate(f) {
    if (!f.section) return { ok: false, field: "section", message: "Choose the section your suggestion is about." };
    var s = String(f.suggestion || "").trim();
    if (s.length < LIMITS.suggestionMin) {
      return { ok: false, field: "suggestion", message: "Say what should change, in a sentence or two." };
    }
    if (s.length > LIMITS.suggestion) {
      return { ok: false, field: "suggestion", message: "Please keep it under " + LIMITS.suggestion + " characters." };
    }
    if (countLinks(s) > LIMITS.links) {
      return { ok: false, field: "suggestion", message: "Please include no more than " + LIMITS.links + " links." };
    }
    if (String(f.source || "").trim().length > LIMITS.source) {
      return { ok: false, field: "source", message: "Please keep the source under " + LIMITS.source + " characters." };
    }
    if (countLinks(s) + countLinks(f.source) > LIMITS.links) {
      return { ok: false, field: "source", message: "Please include no more than " + LIMITS.links + " links in total." };
    }
    var email = String(f.email || "").trim();
    if (email && (email.length > LIMITS.email || !EMAIL_RE.test(email))) {
      return { ok: false, field: "email", message: "Enter a valid email address, or leave it empty." };
    }
    return { ok: true };
  }

  // times: when this browser last sent suggestions (ms). Returns {ok, times} with old entries dropped,
  // or {ok: false, message} when the reader should wait.
  function rateCheck(times, now) {
    var recent = (Array.isArray(times) ? times : []).filter(function (t) {
      return typeof t === "number" && t <= now && now - t < 3600 * 1000;
    });
    var last = recent.length ? Math.max.apply(null, recent) : null;
    if (last !== null && now - last < LIMITS.gapMs) {
      return { ok: false, times: recent, message: "You just sent one. Please wait half a minute before sending another." };
    }
    if (recent.length >= LIMITS.perHour) {
      return { ok: false, times: recent, message: "Thanks for all the suggestions! Please send the rest a little later, or email us." };
    }
    return { ok: true, times: recent };
  }

  // d: {guide, guideTitle, section, level, quote, suggestion, source, email, from}; at: Date.
  // The document the Firestore REST API expects. Field names match the rule in config.js.
  function payload(d, at) {
    var str = function (v, max) { return { stringValue: cut(String(v == null ? "" : v).trim(), max) }; };
    return {
      fields: {
        guide: str(d.guide, 120),
        guideTitle: str(d.guideTitle, 200),
        section: str(d.section, 40),
        level: str(d.level, 20),
        quote: str(clean(d.quote), LIMITS.quote),
        suggestion: str(d.suggestion, LIMITS.suggestion),
        source: str(d.source, LIMITS.source),
        email: str(String(d.email || "").toLowerCase(), LIMITS.email),
        from: str(d.from, 40),
        createdAt: { timestampValue: (at || new Date()).toISOString() },
      },
    };
  }

  // The same suggestion as plain text, for the email offered when saving fails.
  function mailText(d) {
    var lines = ["Suggested edit for " + d.guideTitle + (d.url ? " (" + d.url + ")" : ""),
      "Section: " + (d.sectionLabel || d.section), "Reading level: " + (d.levelLabel || d.level)];
    if (d.quote) lines.push("About this text: \u201c" + clean(d.quote) + "\u201d");
    if (String(d.source || "").trim()) lines.push("Source: " + String(d.source).trim());
    lines.push("", String(d.suggestion || "").trim());
    return lines.join("\n");
  }

  // Mail apps limit how long a link can be, and a symbol such as ≥ takes nine characters in one. So the
  // finished link is what's measured, and an email that had to be cut says so.
  function mailto(contact, d) {
    var start = "mailto:" + contact + "?subject=" + encodeURIComponent("Suggested edit: " + d.guideTitle) + "&body=";
    var text = mailText(d), link = start + encodeURIComponent(text);
    if (link.length <= LIMITS.mail) return link;
    var end = encodeURIComponent("\u2026\n\n[Cut short here. Please paste the full text from the form.]");
    var lo = 0, hi = text.length; // the longest start of the text that still fits
    while (lo < hi) {
      var mid = Math.ceil((lo + hi) / 2);
      if ((start + encodeURIComponent(cut(text, mid)) + end).length <= LIMITS.mail) lo = mid; else hi = mid - 1;
    }
    return start + encodeURIComponent(cut(text, lo)) + end;
  }

  G.GWEdit = { LIMITS: LIMITS, validate: validate, rateCheck: rateCheck, payload: payload, mailto: mailto,
               mailText: mailText, countLinks: countLinks };

  if (typeof document === "undefined") return;

  var h1 = document.querySelector("h1"), canon = document.querySelector('link[rel="canonical"]');
  var openers = document.querySelectorAll("[data-edit-open]");
  var tocLinks = document.querySelectorAll("nav.toc a[href^='#']");
  if (!h1 || !canon || !openers.length || !tocLinks.length) return;
  var slugMatch = /\/articles\/([^\/]+)\/?$/.exec(new URL(canon.href).pathname);
  if (!slugMatch) return;
  var guide = decodeURIComponent(slugMatch[1]);
  var title = clean(h1.textContent);
  var contact = "";
  Array.prototype.forEach.call(openers, function (el) { contact = contact || el.getAttribute("data-edit-contact") || ""; });

  function track(name, params) {
    try { if (typeof G.gtag === "function") G.gtag("event", name, params || {}); } catch (err) { /* never break the page */ }
  }
  function readTimes() {
    try { return JSON.parse(localStorage.getItem(STORE) || "[]"); } catch (err) { return []; }
  }
  function writeTimes(times) {
    try { localStorage.setItem(STORE, JSON.stringify(times)); } catch (err) { /* private mode */ }
  }

  // ---- the dialog
  var dialog = document.createElement("dialog");
  dialog.className = "edit-dialog";
  dialog.setAttribute("aria-labelledby", "edit-title");
  dialog.innerHTML =
    '<form class="edit-form" novalidate data-edit-form>'
    + '<div class="edit-head"><h2 id="edit-title">Suggest an edit</h2>'
    + '<button type="button" class="edit-close" data-edit-close aria-label="Close">\u00d7</button></div>'
    + '<p class="muted edit-intro"><span data-edit-guide></span>, <span data-edit-level></span> version. '
    + "The guidewIRe editors review every suggestion. Nothing on the page changes until they do. "
    + "Please don\u2019t include patient details.</p>"
    + '<label>Section<select class="calc-input" name="section" required>'
    + '<option value="" disabled selected>Choose a section</option></select></label>'
    + '<div class="edit-quote" data-edit-quote hidden><div class="edit-quote-head"><span>About this text</span>'
    + '<button type="button" class="edit-quote-remove" data-edit-quote-remove>Remove</button></div>'
    + "<blockquote data-edit-quote-text></blockquote></div>"
    + '<label>What should change?<textarea class="calc-input" name="suggestion" rows="5" maxlength="' + LIMITS.suggestion
    + '" required placeholder="What\u2019s wrong or missing, and how would you change it?"></textarea></label>'
    + '<label><span>Source <span class="muted">(optional)</span></span><input class="calc-input" name="source" maxlength="' + LIMITS.source
    + '" placeholder="DOI, PubMed ID, guideline or link"></label>'
    + '<label><span>Email <span class="muted">(optional, if you\u2019d like a reply)</span></span><input class="calc-input" name="email" '
    + 'type="email" autocomplete="email" maxlength="' + LIMITS.email + '"></label>'
    + '<input class="apply-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">'
    + '<p class="signup-status" id="edit-status" role="status" aria-live="polite" data-edit-status></p>'
    + '<div class="edit-actions"><button class="btn" type="submit">Send suggestion</button>'
    + '<button type="button" class="btn btn-ghost" data-edit-close>Cancel</button></div>'
    + "</form>"
    + '<div class="edit-done" data-edit-done hidden><h2 tabindex="-1" data-edit-done-title>Thanks, it\u2019s with the editors</h2>'
    + '<p class="muted" data-edit-done-text></p>'
    + '<button type="button" class="btn btn-ghost" data-edit-close>Close</button></div>';
  document.body.appendChild(dialog);

  var form = dialog.querySelector("[data-edit-form]"), f = form.elements;
  var select = f.section, status = dialog.querySelector("[data-edit-status]");
  var quoteBox = dialog.querySelector("[data-edit-quote]"), quoteText = dialog.querySelector("[data-edit-quote-text]");
  var done = dialog.querySelector("[data-edit-done]");
  dialog.querySelector("[data-edit-guide]").textContent = title;

  var labels = {};
  Array.prototype.forEach.call(tocLinks, function (a) {
    var id = a.getAttribute("href").slice(1);
    if (!id || labels[id]) return;
    labels[id] = clean(a.textContent);
    var o = document.createElement("option");
    o.value = id;
    o.textContent = labels[id];
    select.appendChild(o);
  });
  labels.other = "Something else, or the whole guide";
  var other = document.createElement("option");
  other.value = "other";
  other.textContent = labels.other;
  select.appendChild(other);

  // ---- remember the last text the reader selected in the guide, and which section it was in
  var picked = null, quote = "";
  function sectionOf(node) {
    var el = node && (node.nodeType === 1 ? node : node.parentNode);
    if (el && el.closest && el.closest(".rehearse, .rh-cover, .rh-grade")) return ""; // a tool's own words, not the guide's
    var sec = el && el.closest ? el.closest("article.prose section[id]") : null;
    return sec && labels[sec.id] ? sec.id : "";
  }
  document.addEventListener("selectionchange", function () {
    var sel = G.getSelection && G.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    if (dialog.contains(sel.anchorNode)) return;
    var text = clean(sel.toString());
    var section = sectionOf(sel.anchorNode);
    if (text && section) picked = { text: cut(text, LIMITS.quote), section: section, at: Date.now() };
  });

  // Messages show beside what they're about: right under the field, or above the buttons when there's no
  // field. The form is taller than a phone's screen, so each one is also scrolled into view.
  var actions = form.querySelector(".edit-actions"), flagged = null;
  function setStatus(text, kind, field) {
    if (flagged) { flagged.removeAttribute("aria-invalid"); flagged.removeAttribute("aria-describedby"); flagged = null; }
    var before = field ? field.closest("label").nextSibling : actions;
    if (before !== status && status.nextSibling !== before) form.insertBefore(status, before);
    status.textContent = text;
    status.dataset.kind = kind || "";
    if (field) {
      flagged = field;
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", status.id);
      field.focus();
    }
    if (text) showStatus();
  }
  function showStatus() { if (status.scrollIntoView) status.scrollIntoView({ block: "nearest" }); }
  function showQuote(text) {
    quote = text || "";
    quoteText.textContent = quote ? "\u201c" + quote + "\u201d" : "";
    quoteBox.hidden = !quote;
  }
  function currentLevel() {
    var b = document.querySelector('[data-level-btn][aria-selected="true"]');
    return b ? { id: b.getAttribute("data-level-btn"), label: clean(b.textContent) } : { id: "", label: "" };
  }

  var opener = null, openedAt = 0, from = "", sending = false;
  // While a suggestion is on its way the form can't be changed, so a reply never clears newer text.
  function setSending(on) {
    sending = on;
    Array.prototype.forEach.call(form.querySelectorAll("select, textarea, input, button[type=submit], [data-edit-quote-remove]"),
      function (el) { el.disabled = on; });
  }
  function open(ev) {
    if (ev) ev.preventDefault();
    opener = ev && ev.currentTarget;
    from = (opener && opener.getAttribute("data-edit-open")) || "";
    var lvl = currentLevel();
    dialog.querySelector("[data-edit-level]").textContent = lvl.label || "this";
    form.hidden = false;
    done.hidden = true;
    if (!sending && !status.querySelector("a")) setStatus(""); // keep a "couldn’t send" note the reader may have missed
    if (sending) {
      // Still sending the last one: show it as it is.
    } else if (picked && Date.now() - picked.at < 2 * 60 * 1000) {
      showQuote(picked.text);
      select.value = picked.section;
      picked = null;
    } else if (!f.suggestion.value) {
      showQuote("");
    }
    openedAt = Date.now();
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    document.documentElement.classList.add("edit-open");
    (sending ? dialog.querySelector("[data-edit-close]") : select.value ? f.suggestion : select).focus();
    track("edit_suggestion_open", { from: from });
  }
  function close() {
    if (typeof dialog.close === "function" && dialog.open) dialog.close();
    else dialog.removeAttribute("open");
    document.documentElement.classList.remove("edit-open");
    if (opener && opener.focus) opener.focus();
  }
  dialog.addEventListener("close", function () {
    document.documentElement.classList.remove("edit-open");
    if (opener && opener.focus && document.activeElement === document.body) opener.focus();
  });
  dialog.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && typeof dialog.showModal !== "function") { e.preventDefault(); close(); }
  });
  Array.prototype.forEach.call(dialog.querySelectorAll("[data-edit-close]"), function (b) { b.addEventListener("click", close); });
  dialog.querySelector("[data-edit-quote-remove]").addEventListener("click", function () { showQuote(""); f.suggestion.focus(); });

  Array.prototype.forEach.call(openers, function (el) {
    el.addEventListener("click", open);
    el.hidden = false;
  });

  async function save(doc) {
    var cfg = G.GUIDEWIRE_SIGNUP || {};
    if (!cfg.apiKey || !cfg.projectId) throw new Error("not-configured");
    var url = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(cfg.projectId)
      + "/databases/(default)/documents/" + encodeURIComponent(cfg.editSuggestions || "edit_suggestions")
      + "?key=" + encodeURIComponent(cfg.apiKey);
    // Give up after a while, so a stalled connection ends in the email offer rather than "Sending" forever.
    var stop = typeof AbortController === "function" ? new AbortController() : null;
    var timer = stop && setTimeout(function () { stop.abort(); }, LIMITS.sendMs);
    var res;
    try {
      res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc),
                               signal: stop ? stop.signal : undefined });
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (!res.ok) throw new Error("http-" + res.status);
  }

  function finish(withEmail) {
    form.reset();
    showQuote("");
    setStatus("");
    form.hidden = true;
    done.hidden = false;
    dialog.querySelector("[data-edit-done-text]").textContent = withEmail
      ? "We\u2019ll write back if we have a question or when the guide is updated."
      : "If it checks out, it goes into the next update of the guide.";
    if (dialog.open || dialog.hasAttribute("open")) dialog.querySelector("[data-edit-done-title]").focus();
  }

  function formData() {
    return {
      guide: guide, guideTitle: title, section: select.value, level: currentLevel().id, quote: quote,
      suggestion: f.suggestion.value, source: f.source.value, email: f.email.value.trim(), from: from,
    };
  }

  // Saving failed: say so, and offer the same text as an email or to copy. The form keeps what the reader
  // wrote, and both are made again when used, so they carry any changes since.
  function offerEmail() {
    setStatus("", "error");
    var say = function (text) { status.appendChild(document.createTextNode(text)); };
    say("We couldn\u2019t send it just now. ");
    if (!contact) { say("Please try again in a moment."); return; }
    var mail = function () {
      var d = formData();
      d.url = canon.href;
      d.sectionLabel = labels[d.section];
      d.levelLabel = currentLevel().label;
      return d;
    };
    var a = document.createElement("a");
    a.href = mailto(contact, mail());
    a.textContent = "Email it to us instead";
    a.addEventListener("click", function () { a.href = mailto(contact, mail()); });
    status.appendChild(a);
    say(", ");
    var b = document.createElement("button");
    b.type = "button";
    b.className = "edit-copy";
    b.textContent = "copy the full text";
    status.appendChild(b);
    say(", or try again in a moment.");
    showStatus();
    var note = document.createElement("span");
    status.appendChild(note);
    var failed = function () { note.textContent = " Copying is blocked here, so please copy it from the box above."; };
    b.addEventListener("click", function () {
      if (!navigator.clipboard || !navigator.clipboard.writeText) { failed(); return; }
      navigator.clipboard.writeText(mailText(mail())).then(function () { note.textContent = " Copied."; }, failed);
    });
  }

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    if (sending) return;
    var data = formData();
    var check = validate(data);
    if (!check.ok) { setStatus(check.message, "error", f[check.field]); return; }
    if (Date.now() - openedAt < LIMITS.minOpenMs) {
      setStatus("That was quick! Check your suggestion, then send it again.", "error");
      return;
    }
    // Bot trap: save nothing. Autofill could fill it for a real reader, so they get the email offer, not a thank-you.
    if (String(f.website.value || "").trim()) { offerEmail(); return; }
    var rate = rateCheck(readTimes(), Date.now());
    if (!rate.ok) { setStatus(rate.message, "error"); return; }
    setSending(true);
    setStatus("Sending\u2026", "");
    try {
      await save(payload(data, new Date()));
      writeTimes(rate.times.concat([Date.now()]));
      setSending(false);
      finish(!!data.email);
      track("edit_suggestion", { section: data.section, level: data.level });
    } catch (err) {
      setSending(false);
      // The button lost focus while it was locked; give it back, for keyboard and screen reader users.
      if (dialog.open || dialog.hasAttribute("open")) form.querySelector("button[type=submit]").focus({ preventScroll: true });
      offerEmail();
    }
  });
})();
