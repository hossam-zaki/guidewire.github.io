(function () {
  "use strict";

  // ---------- Analytics ----------
  // Sends a Google Analytics event when build.py added GA (GA_MEASUREMENT_ID);
  // otherwise does nothing. Never pass emails, names or other personal details.
  function track(name, params) {
    try {
      if (typeof window.gtag === "function") window.gtag("event", name, params || {});
    } catch (err) { /* analytics must never break the page */ }
  }

  // ---------- Email sign-up ----------
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

  async function saveSignup(email, source) {
    const cfg = window.GUIDEWIRE_SIGNUP || {};
    if (!cfg.apiKey || !cfg.projectId) {
      throw new Error("not-configured");
    }
    const url =
      "https://firestore.googleapis.com/v1/projects/" +
      encodeURIComponent(cfg.projectId) +
      "/databases/(default)/documents/" +
      encodeURIComponent(cfg.collection || "waitlist") +
      "?key=" +
      encodeURIComponent(cfg.apiKey);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fields: {
          email: { stringValue: email },
          source: { stringValue: source },
          createdAt: { timestampValue: new Date().toISOString() },
        },
      }),
    });
    if (!res.ok) throw new Error("http-" + res.status);
  }

  document.querySelectorAll("form[data-signup]").forEach(function (form) {
    const input = form.querySelector("input[type=email]");
    const button = form.querySelector("button");
    const status = form.querySelector(".signup-status");

    function setStatus(text, kind) {
      status.textContent = text;
      status.dataset.kind = kind || "";
    }

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      const email = input.value.trim().toLowerCase();
      if (!EMAIL_RE.test(email)) {
        setStatus("Enter a valid email address.", "error");
        input.focus();
        return;
      }
      button.disabled = true;
      setStatus("Saving…", "");
      try {
        await saveSignup(email, form.dataset.signup || "site");
        form.classList.add("is-done");
        input.value = "";
        setStatus("You're on the list. We'll be in touch.", "ok");
        // "method" is the form the sign-up came from: hero, footer, library or article:<slug>.
        track("sign_up", { method: form.dataset.signup || "site" });
      } catch (err) {
        if (err.message === "not-configured") {
          setStatus("Sign-ups aren't connected yet. Please check back soon.", "error");
        } else {
          setStatus("Something went wrong. Please try again.", "error");
        }
      } finally {
        button.disabled = false;
      }
    });
  });

  // ---------- guidewIRe Reads: newsletter sign-up and unsubscribe ----------
  // The form writes {email, lists, source, createdAt} to reading_signups; the confirm and
  // unsubscribe pages write {action, sub, token, createdAt} to reading_actions. Both are
  // create-only for the public (rules in config.js). reading/newsletter.py does the rest.
  function firestoreUrl(collection) {
    const cfg = window.GUIDEWIRE_SIGNUP || {};
    if (!cfg.apiKey || !cfg.projectId) throw new Error("not-configured");
    return "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(cfg.projectId) +
      "/databases/(default)/documents/" + encodeURIComponent(collection) + "?key=" + encodeURIComponent(cfg.apiKey);
  }

  async function postDoc(collection, fields) {
    const res = await fetch(firestoreUrl(collection), {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fields: fields }),
    });
    if (!res.ok) throw new Error("http-" + res.status);
  }

  document.querySelectorAll("form[data-newsletter]").forEach(function (form) {
    const input = form.querySelector("input[type=email]");
    const button = form.querySelector("button[type=submit]");
    const status = form.querySelector(".signup-status");
    function setStatus(text, kind) { status.textContent = text; status.dataset.kind = kind || ""; }
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      const email = input.value.trim().toLowerCase();
      const lists = Array.prototype.map.call(form.querySelectorAll("input[name=lists]:checked"), function (c) { return c.value; });
      if (!lists.length) { setStatus("Choose at least one: new papers or a seminal paper.", "error"); return; }
      if (!EMAIL_RE.test(email) || email.length > 253) { setStatus("Enter a valid email address.", "error"); input.focus(); return; }
      button.disabled = true;
      setStatus("Saving…", "");
      try {
        const cfg = window.GUIDEWIRE_SIGNUP || {};
        await postDoc(cfg.readingSignups || "reading_signups", {
          email: { stringValue: email },
          lists: { arrayValue: { values: lists.map(function (v) { return { stringValue: v }; }) } },
          source: { stringValue: form.dataset.newsletter || "reading" },
          createdAt: { timestampValue: new Date().toISOString() },
        });
        form.classList.add("is-done");
        input.value = "";
        setStatus("You're subscribed. Your first issue arrives Monday morning.", "ok");
        track("sign_up", { method: "newsletter:" + (form.dataset.newsletter || "reading") });
      } catch (err) {
        setStatus(err.message === "not-configured" ? "Sign-ups aren't connected yet. Please check back soon."
          : "Something went wrong. Please try again.", "error");
      } finally {
        button.disabled = false;
      }
    });
  });

  document.querySelectorAll("[data-reading-action]").forEach(async function (root) {
    const action = root.dataset.readingAction;
    const title = root.querySelector("[data-ra-title]");
    const lede = root.querySelector("[data-ra-lede]");
    const q = new URLSearchParams(location.search);
    const sub = q.get("s") || "", tok = q.get("t") || "";
    function show(t, l) { title.textContent = t; lede.textContent = l; }
    if (!/^[0-9a-f]{24}$/.test(sub) || !/^[0-9a-f]{32}$/.test(tok)) {
      show("That link doesn't look right", "Open the link straight from the email, or email team@guidewireapp.com and we'll sort it out.");
      return;
    }
    try {
      const cfg = window.GUIDEWIRE_SIGNUP || {};
      await postDoc(cfg.readingActions || "reading_actions", {
        action: { stringValue: action }, sub: { stringValue: sub }, token: { stringValue: tok },
        createdAt: { timestampValue: new Date().toISOString() },
      });
      if (action === "confirm") {
        show("You're subscribed", "Thanks for confirming. Your first issue of guidewIRe Reads arrives on Monday morning.");
        track("newsletter_confirm", {});
      } else {
        show("You're unsubscribed", "You won't get any more issues of guidewIRe Reads. Changed your mind? Sign up again on the reading list.");
        track("newsletter_unsubscribe", {});
      }
    } catch (err) {
      show("Something went wrong", "Please try the link again in a minute, or email team@guidewireapp.com.");
    }
  });

  // A "Full summary" link in the weekly email, or a paper in the site search, points at /reading/#p-<PMID>: open that paper's
  // summary (and the "Show N more" fold it may sit in), then scroll to it.
  function openPaperFromHash() {
    const m = /^#p-(\d+)$/.exec(location.hash);
    const item = m && document.getElementById("p-" + m[1]);
    if (!item) return;
    if (item.hidden) {  // a seminal paper filtered out by the topic chips or the page's search box
      const box = document.querySelector("[data-article-search]"), all = document.querySelector('[data-cat-chip="all"]');
      if (box) box.value = "";
      if (all) all.click();
    }
    const fold = item.closest("details");
    if (fold) fold.open = true;
    const more = item.querySelector("details.rd-more");
    if (more) more.open = true;
    item.classList.remove("rd-flash");
    void item.offsetWidth;  // restart the highlight when the same paper is opened again
    item.classList.add("rd-flash");
    item.scrollIntoView({ block: "start" });
  }
  openPaperFromHash();
  window.addEventListener("hashchange", openPaperFromHash);

  // ---------- Contributor / editor applications ----------
  async function saveDoc(collection, fields) {
    const cfg = window.GUIDEWIRE_SIGNUP || {};
    if (!cfg.apiKey || !cfg.projectId) throw new Error("not-configured");
    const doc = {};
    Object.keys(fields).forEach(function (k) {
      doc[k] = k === "createdAt" ? { timestampValue: fields[k] } : { stringValue: fields[k] };
    });
    const url = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(cfg.projectId) +
      "/databases/(default)/documents/" + encodeURIComponent(collection) + "?key=" + encodeURIComponent(cfg.apiKey);
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fields: doc }) });
    if (!res.ok) throw new Error("http-" + res.status);
  }

  document.querySelectorAll("form[data-apply]").forEach(function (form) {
    const status = form.querySelector(".signup-status");
    const button = form.querySelector("button[type=submit]");
    function setStatus(text, kind) { status.textContent = text; status.dataset.kind = kind || ""; }
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      const f = form.elements;
      const val = function (n) { return (f[n].value || "").trim(); };
      if (val("website")) { setStatus("Thanks! We'll be in touch.", "ok"); return; } // bot trap
      const required = ["name", "email", "training", "institution"];
      for (let i = 0; i < required.length; i++) {
        if (!val(required[i])) { setStatus("Please fill in every required field.", "error"); f[required[i]].focus(); return; }
      }
      const email = val("email").toLowerCase();
      if (!EMAIL_RE.test(email)) { setStatus("Enter a valid email address.", "error"); f.email.focus(); return; }
      const role = form.querySelector("input[name=role]:checked").value;
      // A topic claimed on the open topics board (static/topics.js) goes with the application.
      const topic = form.dataset.topic || "", topicTitle = form.dataset.topicTitle || "";
      if (topic && role === "editor") {
        setStatus("Claiming a topic means writing it. Choose \u201cWrite a guide\u201d or \u201cBoth\u201d, or remove the claim.", "error");
        return;
      }
      if (role !== "contributor" && val("training") !== "Attending") {
        setStatus("The editorial board is for IR attendings. Choose \u201cWrite a guide\u201d instead, or set your training level to Attending.", "error");
        f.training.focus(); return;
      }
      const link = val("link");
      if (link && !/^https?:\/\/\S+$/i.test(link)) { setStatus("Links should start with http:// or https://", "error"); f.link.focus(); return; }
      button.disabled = true;
      setStatus("Sending…", "");
      try {
        await saveDoc((window.GUIDEWIRE_SIGNUP || {}).applications || "applications", {
          role: role,
          name: val("name"), email: email, training: val("training"), institution: val("institution"),
          interests: val("interests"), link: link, message: val("message"),
          source: (topic ? "topic:" + topic : (new URLSearchParams(location.search).get("from") || "contribute")).slice(0, 120),
          createdAt: new Date().toISOString(),
        });
        form.reset();
        form.classList.add("is-done");
        setStatus(topicTitle ? "Thanks! We've got your claim for " + topicTitle + ". An editor will confirm it with you by email."
          : "Thanks! We've got your details and will be in touch.", "ok");
        track("contributor_application", topic ? { role: role, topic: topic } : { role: role });
      } catch (err) {
        setStatus(err.message === "not-configured" ? "Applications aren't connected yet. Please check back soon."
          : "Something went wrong. Please try again.", "error");
      } finally {
        button.disabled = false;
      }
    });
  });

  // ---------- Level switchers (landing demo + article pages) ----------
  function applyLevel(root, level) {
    root.querySelectorAll("[data-level-btn]").forEach(function (b) {
      const on = b.dataset.levelBtn === level;
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    root.querySelectorAll("[data-level]").forEach(function (el) {
      el.hidden = el.dataset.level !== level;
    });
  }

  document.querySelectorAll("[data-level-root]").forEach(function (root) {
    let saved = null;
    if (root.hasAttribute("data-level-remember")) {
      // A browser that blocks site storage throws here, which would stop the rest of this file.
      try { saved = localStorage.getItem("gw-level"); } catch (err) { /* not remembered */ }
    }
    if (saved && root.querySelector('[data-level-btn="' + saved + '"]')) {
      applyLevel(root, saved);
    }
    const tabs = Array.from(root.querySelectorAll("[data-level-btn]"));
    tabs.forEach(function (btn, i) {
      // Only the selected level is in the Tab order, so the arrow keys, Home and End reach the others.
      btn.addEventListener("keydown", function (ev) {
        const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[ev.key];
        if (to === undefined || ev.altKey || ev.ctrlKey || ev.metaKey) return;
        ev.preventDefault();
        const next = tabs[(to + tabs.length) % tabs.length];
        next.focus();
        next.click();
      });
      btn.addEventListener("click", function () {
        applyLevel(root, btn.dataset.levelBtn);
        if (root.hasAttribute("data-level-remember")) {
          try { localStorage.setItem("gw-level", btn.dataset.levelBtn); } catch (err) { /* not remembered */ }
          track("level_select", { level: btn.dataset.levelBtn });
        }
      });
    });
  });

  // Landing demo: cycle the example tabs until the visitor picks one.
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll("[data-level-rotate]").forEach(function (root) {
    if (reduceMotion) return;
    const btns = Array.from(root.querySelectorAll("[data-level-btn]"));
    const every = parseInt(root.dataset.levelRotate, 10) || 6000;
    let timer = null, paused = false, stopped = false, visible = false;
    function tick() {
      if (paused || stopped || !visible) return;
      const cur = btns.findIndex(function (b) { return b.getAttribute("aria-selected") === "true"; });
      applyLevel(root, btns[(cur + 1) % btns.length].dataset.levelBtn);
    }
    function start() { if (!timer && !stopped) timer = setInterval(tick, every); }
    btns.forEach(function (b) {
      b.addEventListener("click", function (ev) {
        if (ev.isTrusted) { stopped = true; clearInterval(timer); timer = null; }
      });
    });
    const tabs = root.querySelector('[role="tablist"]') || root;
    tabs.addEventListener("mouseenter", function () { paused = true; });
    tabs.addEventListener("mouseleave", function () { paused = false; });
    tabs.addEventListener("focusin", function () { paused = true; });
    tabs.addEventListener("focusout", function () { paused = false; });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        if (visible) start();
      }, { threshold: 0.3 }).observe(root);
    } else {
      visible = true; start();
    }
  });

  // ---------- Article library filter ----------
  const search = document.querySelector("[data-article-search]");
  const chips = document.querySelectorAll("[data-cat-chip]");
  const cards = document.querySelectorAll("[data-article-card]");
  const empty = document.querySelector("[data-article-empty]");
  let activeCat = "all";

  // Every typed word (or an equivalent: bleed = hemorrhage, see match.js) must be on the card,
  // in any order. Guide cards also carry their indications, so a condition finds its procedure.
  const M = window.GWMatch;

  // A guide found by its indications rather than its name says why, under its summary.
  function showWhy(card, words) {
    const box = card.querySelector("[data-card-why]");
    if (!box) return;
    let text = "", label = "";
    const name = M.norm((card.querySelector("h3") || {}).textContent || "");
    if (words.length && !card.hidden && !M.all(name, words)) {
      const hit = M.bestLine((card.dataset.ind || "").split("\n").filter(Boolean), words);
      if (hit) {
        label = "Indication";
        text = M.snippet(hit.line, words, 120);
      } else {
        const names = (card.dataset.terms || "").split("\n").filter(function (t) {
          const n = M.norm(t);
          return t && words.some(function (w) { return M.find(n, w) >= 0; });
        });
        if (names.length) { label = "Related term"; text = names.join(", "); }
      }
    }
    box.hidden = !text;
    box.innerHTML = text ? '<span class="why">' + label + ":</span> " + M.mark(text, words) : "";
  }

  function filter() {
    const raw = search ? search.value : "";
    const words = M ? M.parse(raw) : [];
    const q = raw.trim().toLowerCase();
    let shown = 0;
    cards.forEach(function (card) {
      const okCat = activeCat === "all" || card.dataset.cat === activeCat;
      if (M && card._norm === undefined) {
        card._norm = M.norm([card.dataset.search, card.dataset.terms].filter(Boolean).join("\n"));
        card._ind = M.norm(card.dataset.ind).split("\n").filter(Boolean);
      }
      const okQ = !q || (M ? M.guide(card._norm, card._ind, words) : card.dataset.search.indexOf(q) !== -1);
      card.hidden = !(okCat && okQ);
      if (!card.hidden) shown++;
      if (M) showWhy(card, words);
    });
    if (empty) empty.hidden = shown !== 0;
    // Supply Room: hide a category whose devices are all filtered out
    document.querySelectorAll("[data-supply-group]").forEach(function (g) {
      g.hidden = !g.querySelector("[data-article-card]:not([hidden])");
    });
  }

  if (search) search.addEventListener("input", filter);
  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      activeCat = chip.dataset.catChip;
      chips.forEach(function (c) {
        c.setAttribute("aria-pressed", c === chip ? "true" : "false");
      });
      filter();
    });
  });

  // ---------- Header and section menus (phones) ----------
  const menus = document.querySelectorAll("details.nav-menu, details.toc-menu");
  menus.forEach(function (m) {
    m.addEventListener("click", function (ev) { if (ev.target.closest("a")) m.open = false; });
  });
  document.addEventListener("click", function (ev) {
    menus.forEach(function (m) { if (m.open && !m.contains(ev.target)) m.open = false; });
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") menus.forEach(function (m) { m.open = false; });
  });

  // ---------- In-page jumps ----------
  // Figures load lazily, so images above a target can grow after a jump and push it down.
  // Re-align a few times while the page settles.
  document.addEventListener("click", function (ev) {
    const a = ev.target.closest('a[href^="#"]');
    if (!a || a.getAttribute("href").length < 2) return;
    const target = document.getElementById(decodeURIComponent(a.getAttribute("href").slice(1)));
    if (!target) return;
    let userMoved = false;
    const stop = function () { userMoved = true; };
    ["wheel", "touchstart", "keydown"].forEach(function (t) { window.addEventListener(t, stop, { once: true, passive: true }); });
    [500, 1000, 1600, 2400].forEach(function (ms) {
      setTimeout(function () {
        if (userMoved) return;
        const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
        if (Math.abs(target.getBoundingClientRect().top - margin) > 40) {
          target.scrollIntoView({ behavior: "auto", block: "start" });
        }
      }, ms);
    });
  });

  // ---------- Article table of contents highlight ----------
  const tocLinks = document.querySelectorAll(".toc a, .toc-menu-panel a");
  if (tocLinks.length && "IntersectionObserver" in window) {
    const map = new Map();
    tocLinks.forEach(function (a) {
      const sec = document.getElementById(a.getAttribute("href").slice(1));
      if (sec) map.set(sec, (map.get(sec) || []).concat(a));
    });
    const obs = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            tocLinks.forEach(function (l) { l.classList.remove("is-active"); });
            map.get(en.target).forEach(function (l) { l.classList.add("is-active"); });
          }
        });
      },
      { rootMargin: "-20% 0px -70% 0px" }
    );
    map.forEach(function (_, sec) { obs.observe(sec); });
  }
})();

// ---------- Overview video ----------
// Swap the still for Drive's player on click. Modified clicks still open the link in a new tab.
document.querySelectorAll("a[data-overview-video]").forEach(function (a) {
  "use strict";
  a.addEventListener("click", function (ev) {
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    ev.preventDefault();
    const box = document.createElement("div"), frame = document.createElement("iframe");
    box.className = "video";
    frame.src = "https://drive.google.com/file/d/" + a.dataset.overviewVideo + "/preview?autoplay=1";
    frame.title = a.dataset.title;
    frame.allow = "autoplay; fullscreen; encrypted-media; picture-in-picture";
    frame.allowFullscreen = true;
    box.appendChild(frame);
    a.replaceWith(box);
    frame.focus();
  });
});

// ---------- Figure lightbox ----------
// A figure in the Figures section, or a "Figure n" chip in the text, opens the figure full size.
(function () {
  "use strict";
  const figs = Array.prototype.slice.call(document.querySelectorAll(".figure[id^='figure-']"))
    .filter(function (f) { return f.querySelector("img, video"); });
  if (!figs.length) return;
  const box = document.createElement("div");
  box.className = "lightbox";
  box.hidden = true;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", "Figure");
  box.innerHTML = '<button type="button" class="lightbox-close" aria-label="Close">×</button>' +
    (figs.length > 1 ? '<button type="button" class="lightbox-nav" data-dir="-1" aria-label="Previous figure">‹</button>' +
      '<button type="button" class="lightbox-nav" data-dir="1" aria-label="Next figure">›</button>' : "") +
    "<figure></figure>";
  document.body.appendChild(box);
  const holder = box.querySelector("figure");
  let at = -1, lastFocus = null;

  function show(i) {
    at = (i + figs.length) % figs.length;
    const f = figs[at], media = f.querySelector("img, video").cloneNode(true);
    media.removeAttribute("loading");
    if (media.tagName === "VIDEO") { media.controls = true; media.autoplay = true; }
    holder.innerHTML = "";
    holder.appendChild(media);
    const cap = document.createElement("figcaption");
    cap.innerHTML = f.querySelector("figcaption").innerHTML;
    holder.appendChild(cap);
    box.setAttribute("aria-label", "Figure " + f.id.split("-")[1]);
  }
  function open(i) {
    lastFocus = document.activeElement;
    show(i);
    box.hidden = false;
    document.documentElement.style.overflow = "hidden";
    box.querySelector(".lightbox-close").focus();
  }
  function close() {
    box.hidden = true;
    holder.innerHTML = "";
    document.documentElement.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  document.addEventListener("click", function (e) {
    const t = e.target.closest("[data-fig]");
    if (!t || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const i = figs.findIndex(function (f) { return f.id === "figure-" + t.getAttribute("data-fig"); });
    if (i < 0) return;
    e.preventDefault();
    open(i);
  });
  box.addEventListener("click", function (e) {
    const nav = e.target.closest(".lightbox-nav");
    if (nav) show(at + Number(nav.getAttribute("data-dir")));
    else if (e.target === box || e.target.closest(".lightbox-close")) close();
  });
  document.addEventListener("keydown", function (e) {
    if (box.hidden) return;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowRight" && figs.length > 1) show(at + 1);
    else if (e.key === "ArrowLeft" && figs.length > 1) show(at - 1);
  });
})();
