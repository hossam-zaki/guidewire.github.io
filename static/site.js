(function () {
  "use strict";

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
    const saved = root.hasAttribute("data-level-remember")
      ? localStorage.getItem("gw-level")
      : null;
    if (saved && root.querySelector('[data-level-btn="' + saved + '"]')) {
      applyLevel(root, saved);
    }
    root.querySelectorAll("[data-level-btn]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        applyLevel(root, btn.dataset.levelBtn);
        if (root.hasAttribute("data-level-remember")) {
          localStorage.setItem("gw-level", btn.dataset.levelBtn);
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

  function filter() {
    const q = (search ? search.value : "").trim().toLowerCase();
    let shown = 0;
    cards.forEach(function (card) {
      const okCat = activeCat === "all" || card.dataset.cat === activeCat;
      const okQ = !q || card.dataset.search.indexOf(q) !== -1;
      card.hidden = !(okCat && okQ);
      if (!card.hidden) shown++;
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

  // ---------- Article table of contents highlight ----------
  const tocLinks = document.querySelectorAll(".toc a");
  if (tocLinks.length && "IntersectionObserver" in window) {
    const map = new Map();
    tocLinks.forEach(function (a) {
      const sec = document.getElementById(a.getAttribute("href").slice(1));
      if (sec) map.set(sec, a);
    });
    const obs = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            tocLinks.forEach(function (l) { l.classList.remove("is-active"); });
            map.get(en.target).classList.add("is-active");
          }
        });
      },
      { rootMargin: "-20% 0px -70% 0px" }
    );
    map.forEach(function (_, sec) { obs.observe(sec); });
  }
})();
