// "Rehearse the steps" on guide pages: cover a guide's Technique steps, recall each one,
// reveal it, and mark whether you had it. The result is kept in this browser only
// (localStorage "gw-rehearse:<guide>:<level>") and shown the next time; nothing is sent anywhere.
// The steps themselves are the guide's own text: this adds no content.
// Pure helpers are on window.GWRehearse for tests/rehearse.test.js.
(function (root) {
  "use strict";

  const KEY = "gw-rehearse:";

  function storageKey(guide, level) {
    return KEY + guide + ":" + level;
  }

  // results: one entry per step, true (had it), false (missed it) or null (not marked yet).
  // numbers: each entry's step number on the page (defaults to 1, 2, 3, ...), so a pass over
  // only the missed steps still names them by their real numbers.
  function score(results, numbers) {
    const missed = [];
    let had = 0, marked = 0;
    results.forEach(function (r, i) {
      if (r === true) { had++; marked++; }
      else if (r === false) { missed.push(numbers ? numbers[i] : i + 1); marked++; }
    });
    return { had: had, total: results.length, marked: marked, missed: missed, done: marked === results.length };
  }

  function listNumbers(nums) {
    if (nums.length === 1) return String(nums[0]);
    return nums.slice(0, -1).join(", ") + " and " + nums[nums.length - 1];
  }

  function summaryText(s) {
    if (!s.total) return "";
    if (s.total === 1) return s.missed.length ? "You missed it. Review step " + s.missed[0] + "." : "You had it.";
    if (!s.missed.length) return s.total === 2 ? "You had both steps." : "You had all " + s.total + " steps.";
    return "You had " + s.had + " of " + s.total + " steps. Review step" +
      (s.missed.length === 1 ? " " : "s ") + listNumbers(s.missed) + ".";
  }

  function progressText(shown, s) {
    if (shown < s.total) return shown + " of " + s.total + (s.total === 1 ? " step shown" : " steps shown");
    if (!s.done && s.total === 1) return "Mark it to see your score.";
    if (!s.done) return "All " + s.total + " shown. Mark each one to see your score.";
    return summaryText(s);
  }

  // rec: {had, total, at}. "Last time: 9 of 12 steps (Dec 22)".
  function lastText(rec) {
    if (!rec || typeof rec.had !== "number" || typeof rec.total !== "number" || !rec.total) return "";
    let when = "";
    try {
      when = " (" + new Date(rec.at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ")";
    } catch (err) { /* no date */ }
    if (when === " (Invalid Date)") when = "";
    return "Last time: " + rec.had + " of " + rec.total + " steps" + when;
  }

  function load(key) {
    try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (err) { return null; }
  }
  function save(key, rec) {
    try { localStorage.setItem(key, JSON.stringify(rec)); } catch (err) { /* private mode: skip */ }
  }

  // The missed steps of the last pass, if the guide's list still has as many steps as then.
  function missedOf(rec, total) {
    if (!rec || rec.total !== total || !Array.isArray(rec.missed)) return [];
    return rec.missed.filter(function (n) { return Number.isInteger(n) && n >= 1 && n <= total; });
  }

  // A step's text for screen readers, with a pause where the page starts a new line or sub-item.
  function spoken(node) {
    let out = "";
    (function walk(n) {
      if (n.nodeType === 3) { out += n.nodeValue; return; }
      const brk = /^(LI|DIV|BR|UL|OL|P)$/.test(n.tagName);
      if (brk) out += "\n";
      Array.from(n.childNodes).forEach(walk);
      if (brk) out += "\n";
    })(node);
    return out.split("\n").map(function (t) { return t.replace(/\s+/g, " ").trim(); }).filter(Boolean)
      .map(function (t, i, all) { return i < all.length - 1 && !/[.,:;!?]$/.test(t) ? t + ";" : t; }).join(" ");
  }

  root.GWRehearse = { storageKey: storageKey, score: score, summaryText: summaryText,
    progressText: progressText, lastText: lastText, missedOf: missedOf };

  if (typeof document === "undefined" || !document.querySelectorAll) return;

  document.querySelectorAll("[data-rehearse]").forEach(function (bar) {
    const section = bar.closest("section");
    const guide = bar.dataset.guide || "";
    const startBtn = bar.querySelector("[data-rh-start]");
    const nextBtn = bar.querySelector("[data-rh-next]");
    const stopBtn = bar.querySelector("[data-rh-stop]");
    const status = bar.querySelector("[data-rh-status]");
    const say = bar.querySelector("[data-rh-say]");  // reads a shown step to screen readers
    const idle = bar.querySelector("[data-rh-idle]");
    const live = bar.querySelector("[data-rh-live]");
    const missedBtn = bar.querySelector("[data-rh-missed]");
    const paused = {};  // level -> an unfinished pass left by switching level
    let items = [], numbers = [], results = [], level = "", fullPass = true, finished = false, since = 0, offeredAt = 0;

    function currentList() {
      const box = section.querySelector("[data-level]:not([hidden])");
      return box ? box.querySelector("ol.steps") : null;
    }
    function currentLevel() {
      const box = section.querySelector("[data-level]:not([hidden])");
      return box ? box.dataset.level : "";
    }
    function stepsOf(ol) {
      return Array.from(ol.children).filter(function (li) {
        return li.tagName === "LI" && !li.classList.contains("list-label");
      });
    }

    function offerMissed(nums) {
      missedBtn.hidden = !nums.length;
      missedBtn.dataset.missed = nums.join(",");
    }

    // Shown only for a level whose steps are listed; says how the last pass went.
    function refreshIdle() {
      const ol = currentList();
      bar.hidden = !ol || stepsOf(ol).length < 2;
      const rec = load(storageKey(guide, currentLevel()));
      offeredAt = rec ? rec.at : 0;
      offerMissed(ol ? missedOf(rec, stepsOf(ol).length) : []);
      const last = lastText(rec);
      status.textContent = last || "Cover the steps and recall each one before you reveal it.";
    }

    function wrap(li) {
      if (li.querySelector(":scope > .rh-body")) return;
      const body = document.createElement("div");
      body.className = "rh-body";
      while (li.firstChild) body.appendChild(li.firstChild);
      li.appendChild(body);
    }

    function clear() {
      items.forEach(function (li) {
        li.classList.remove("rh-covered");
        li.removeAttribute("data-rh");
        li.querySelectorAll(":scope > .rh-cover, :scope > .rh-grade").forEach(function (n) { n.remove(); });
      });
      items = []; numbers = []; results = []; finished = false;
      if (say) say.textContent = "";
      section.classList.remove("is-rehearsing");
      idle.hidden = false; live.hidden = true;
    }

    function update() {
      const shown = items.filter(function (li) { return !li.classList.contains("rh-covered"); }).length;
      const s = score(results, numbers);
      status.textContent = progressText(shown, s);
      nextBtn.hidden = shown >= items.length;
      if (s.done) finish(s);
    }

    function finish(s) {
      const key = storageKey(guide, level);
      if (fullPass) {
        offeredAt = Date.now();
        save(key, { had: s.had, total: s.total, at: offeredAt, missed: s.missed });
      }
      else {  // practice: the score stays that of the full pass, only what's left to practice changes
        const rec = load(key);
        // since: the full pass this practice came from. A newer one, from another tab, keeps its own list.
        if (rec && rec.at === since) { rec.missed = s.missed; save(key, rec); }
      }
      live.hidden = true; idle.hidden = false;
      startBtn.textContent = "Rehearse again";
      offerMissed(s.missed);
      section.classList.remove("is-rehearsing");
      status.textContent = summaryText(s);
      if (say) say.textContent = "";
      // Go to the score once, when the last step is marked. Changing a mark afterwards updates
      // the score but leaves the reader at the step they're on.
      if (!finished) status.focus();
      finished = true;
    }

    function grade(i, had) {
      results[i] = had;
      const li = items[i];
      li.dataset.rh = had ? "had" : "missed";
      li.querySelectorAll(":scope > .rh-grade button").forEach(function (b) {
        b.setAttribute("aria-pressed", String((b.dataset.g === "1") === had));
      });
      update();
    }

    // Moves keyboard and screen reader focus to a shown step, whose text is then read out.
    function focusStep(li) {
      li.tabIndex = -1;
      li.focus({ preventScroll: true });
    }

    function reveal(i) {
      const li = items[i];
      if (!li || !li.classList.contains("rh-covered")) return;
      li.classList.remove("rh-covered");
      const cover = li.querySelector(":scope > .rh-cover");
      if (cover) cover.remove();
      const g = document.createElement("div");
      g.className = "rh-grade";
      g.innerHTML = '<span>Did you have it?</span>' +
        '<button type="button" class="chip" data-g="1" aria-pressed="false">Had it</button>' +
        '<button type="button" class="chip" data-g="0" aria-pressed="false">Missed it</button>';
      g.querySelectorAll("button").forEach(function (b) {
        b.addEventListener("click", function () { grade(i, b.dataset.g === "1"); });
      });
      li.appendChild(g);
      update();
    }

    function start(only) {
      const ol = currentList();
      if (!ol) return;
      const steps = stepsOf(ol);
      clear();
      level = currentLevel();
      fullPass = !only;
      since = offeredAt;
      section.classList.add("is-rehearsing");
      steps.forEach(function (li, i) {
        wrap(li);
        if (only && only.indexOf(i + 1) === -1) return;
        items.push(li);
        numbers.push(i + 1);
      });
      results = items.map(function () { return null; });
      items.forEach(function (li, i) {
        const n = numbers[i];
        li.classList.add("rh-covered");
        const cover = document.createElement("button");
        cover.type = "button";
        cover.className = "rh-cover";
        cover.textContent = "Step " + n + ": recall it, then tap to show";
        cover.addEventListener("click", function () { reveal(i); focusStep(li); });  // the cover is gone now
        li.insertBefore(cover, li.firstChild);
      });
      idle.hidden = true; live.hidden = false;
      missedBtn.hidden = true;
      update();
      nextBtn.focus();
    }

    startBtn.addEventListener("click", function () { start(null); });
    missedBtn.addEventListener("click", function (ev) {
      const nums = (ev.currentTarget.dataset.missed || "").split(",").filter(Boolean).map(Number);
      if (nums.length) start(nums);
    });
    nextBtn.addEventListener("click", function () {
      const i = items.findIndex(function (li) { return li.classList.contains("rh-covered"); });
      if (i !== -1) {
        reveal(i);
        // Focus stays on this button so it can be pressed again; a screen reader hears the step.
        // After the last step the button is gone, so go to that step instead.
        if (nextBtn.hidden) focusStep(items[i]);
        else if (say) say.textContent = "Step " + numbers[i] + ": " + spoken(items[i].querySelector(":scope > .rh-body"));
        if (items[i].scrollIntoView) {
          const still = root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches;
          items[i].scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
        }
      }
    });
    stopBtn.addEventListener("click", function () {
      clear();
      startBtn.textContent = "Rehearse the steps";
      refreshIdle();
      startBtn.focus();
    });
    // Switching reading level shows other steps. An unfinished pass is set aside and carries on when
    // the reader comes back to its level; otherwise that level's last result shows.
    // Tapping the level already on screen changes nothing, so the pass carries on.
    document.querySelectorAll("[data-level-btn]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (items.length && currentLevel() === level) return;
        if (items.length && !finished) {
          paused[level] = { items: items, numbers: numbers, results: results, fullPass: fullPass, since: since };
          items = [];
        }
        clear();
        startBtn.textContent = "Rehearse the steps";
        refreshIdle();
        const back = paused[currentLevel()];
        if (!back) return;
        delete paused[currentLevel()];
        items = back.items; numbers = back.numbers; results = back.results; fullPass = back.fullPass; since = back.since;
        level = currentLevel();
        section.classList.add("is-rehearsing");
        idle.hidden = true; live.hidden = false; missedBtn.hidden = true;
        update();
      });
    });

    refreshIdle();
  });
})(typeof window !== "undefined" ? window : globalThis);
