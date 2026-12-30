/* Name that device: the Supply Room photo quiz at /supply-room/quiz/.

   Each question shows one device photo and asks two things: what the device is (four names)
   and which description fits (four, "use" in the data). The devices, photos and descriptions come from the
   Supply Room data, written into the page by build.py (build_supply_quiz), so the quiz never
   says anything the Supply Room pages don't.

   Wrong choices are picked so the photo is a fair test: names come from the same shelf first
   (a catheter photo gets catheter names) but never a sibling that only differs by a size or a
   number (Simmons 1 / Simmons 2), and descriptions come from other kinds of device. Each device also
   lists the ones whose name or description would be right for it too (notName, notUse, from the
   QUIZ_ lists in build.py); those are never offered as wrong. Nothing is saved. */
(function () {
  "use strict";

  var G = typeof window !== "undefined" ? window : globalThis;
  var ROUND = 10;

  function shuffle(list, rand) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1)), t = a[i];
      a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function key(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  function stem(name) { return key(name).split(" ")[0]; }

  // Take up to n items from the tiers in order, shuffling within each tier, skipping repeats of keyOf.
  function pick(tiers, n, keyOf, taken, rand) {
    var out = [];
    tiers.forEach(function (tier) {
      shuffle(tier, rand).forEach(function (q) {
        var k = keyOf(q);
        if (out.length < n && !taken[k]) { taken[k] = true; out.push(q); }
      });
    });
    return out;
  }

  function allowed(list, x) { return !list || list.indexOf(x.id) < 0; }

  // Three wrong names for item q: same category and another subcategory first, then the same
  // subcategory, then other categories. Names sharing the first word with the answer (Amplatz
  // Extra Stiff / Amplatz Super Stiff) go last, since a photo rarely tells them apart.
  function nameChoices(q, all, rand) {
    rand = rand || Math.random;
    var others = all.filter(function (x) { return x.id !== q.id && key(x.name) !== key(q.name) && allowed(q.notName, x); });
    var fair = others.filter(function (x) { return stem(x.name) !== stem(q.name); });
    var close = others.filter(function (x) { return stem(x.name) === stem(q.name); });
    var tiers = [
      fair.filter(function (x) { return x.cat === q.cat && x.sub !== q.sub; }),
      fair.filter(function (x) { return x.cat === q.cat && x.sub === q.sub; }),
      fair.filter(function (x) { return x.cat !== q.cat; }),
      close
    ];
    var taken = {}; taken[key(q.name)] = true;
    var wrong = pick(tiers, 3, function (x) { return key(x.name); }, taken, rand);
    return shuffle([q].concat(wrong), rand).map(function (x) { return { text: x.name, right: x === q }; });
  }

  // Three wrong descriptions for item q, from devices of another subcategory (same category first, so
  // the choices sound alike), never one that reads the same as the right answer.
  function useChoices(q, all, rand) {
    rand = rand || Math.random;
    var others = all.filter(function (x) { return x.id !== q.id && x.use && key(x.use) !== key(q.use) && allowed(q.notUse, x); });
    var tiers = [
      others.filter(function (x) { return x.cat === q.cat && x.sub !== q.sub; }),
      others.filter(function (x) { return x.cat !== q.cat; })
    ];
    var taken = {}; taken[key(q.use)] = true;
    var wrong = pick(tiers, 3, function (x) { return key(x.use); }, taken, rand);
    return shuffle([q].concat(wrong), rand).map(function (x) { return { text: x.use, right: x === q }; });
  }

  // The devices in one round: up to ROUND from the pool, in random order.
  function round(pool, rand) { return shuffle(pool, rand || Math.random).slice(0, ROUND); }

  G.GWQuiz = { shuffle: shuffle, nameChoices: nameChoices, useChoices: useChoices, round: round, ROUND: ROUND };

  if (typeof document === "undefined") return;
  var host = document.querySelector("[data-quiz]");
  var dataTag = document.querySelector("[data-quiz-data]");
  if (!host || !dataTag) return;
  var ALL = JSON.parse(dataTag.textContent || "[]");
  var card = host.querySelector("[data-quiz-card]");
  var chips = host.querySelectorAll("[data-quiz-cat]");
  var cat = "all", qs = [], at = 0, step = "name", answers = [], keys = [];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  // Devices with ask false (their photo shows their name) are only wrong choices, never asked.
  function pool() { return ALL.filter(function (q) { return q.ask !== false && (cat === "all" || q.cat === cat); }); }
  function score() { return answers.reduce(function (s, a) { return s + (a.name ? 1 : 0) + (a.use ? 1 : 0); }, 0); }

  function setCat(c) {
    cat = c;
    chips.forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-quiz-cat") === c)); });
    try {
      var u = new URL(location.href);
      if (c === "all") u.searchParams.delete("cat"); else u.searchParams.set("cat", c);
      history.replaceState(null, "", u.pathname + u.search + u.hash);
    } catch (err) { /* an old browser keeps the address as it was */ }
  }

  // byUser: started from a button on the card, which is about to go, so focus moves to the question.
  function start(list, byUser) {
    qs = list; at = 0; answers = [];
    show();
    if (byUser) focusAsk(card);
  }

  // One set of four choices. onPick gets whether the pick was right.
  function choices(label, opts, onPick) {
    var box = el("div", "quiz-step");
    var h = el("h2", "quiz-ask", label);
    h.tabIndex = -1;  // takes focus when its question appears (focusAsk)
    var list = el("div", "quiz-options");
    var buttons = opts.map(function (o, i) {
      var b = el("button", "quiz-option");
      b.type = "button";
      b.appendChild(el("span", "quiz-key", String(i + 1)));
      b.appendChild(el("span", "quiz-text", o.text));
      b.addEventListener("click", function () {
        buttons.forEach(function (x, j) {
          x.disabled = true;
          if (opts[j].right) { x.classList.add("is-right"); x.setAttribute("aria-label", opts[j].text + ", the right answer"); }
        });
        if (!o.right) { b.classList.add("is-wrong"); b.setAttribute("aria-label", o.text + ", your answer"); }
        keys = [];
        onPick(o.right);
      });
      list.appendChild(b);
      return b;
    });
    box.appendChild(h);
    box.appendChild(list);
    keys = buttons;
    return box;
  }

  // Scroll just enough to show what was added below, so the keys never answer a question off screen.
  function reveal(box) {
    var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (box.scrollIntoView) box.scrollIntoView({ block: "nearest", behavior: calm ? "instant" : "smooth" });
  }

  function verdict(ok, text) {
    var p = el("p", "quiz-verdict " + (ok ? "is-right" : "is-wrong"));
    p.appendChild(el("strong", null, ok ? "Right. " : "Not quite. "));
    p.appendChild(document.createTextNode(text));
    return p;
  }

  function show() {
    var q = qs[at];
    card.textContent = "";
    var top = el("div", "quiz-top");
    top.appendChild(el("span", null, "Device " + (at + 1) + " of " + qs.length));
    top.appendChild(el("span", "quiz-score", score() + " of " + (at * 2) + " right"));
    card.appendChild(top);

    var fig = el("figure", "quiz-figure");
    var frame = el("div", "supply-photo lg quiz-photo");
    var img = el("img");
    img.src = q.img;
    img.alt = "A device from the Supply Room. Which one is it?";
    img.decoding = "async";
    frame.appendChild(img);
    fig.appendChild(frame);
    var cap = el("figcaption", null, "Image: " + q.credit + " · ");
    var src = el("a", null, q.site);
    src.href = q.src; src.rel = "noopener nofollow"; src.target = "_blank";
    cap.appendChild(src);
    fig.appendChild(cap);
    card.appendChild(fig);
    if (qs[at + 1]) { var next = new Image(); next.src = qs[at + 1].img; }

    var a = { id: q.id, name: false, use: false };
    answers.push(a);
    step = "name";
    var nameStep = choices("What is this device?", nameChoices(q, ALL), function (ok) {
      a.name = ok;
      nameStep.appendChild(verdict(ok, ok ? q.name + "." : "The answer is " + q.name + "."));
      step = "use";
      var useStep = choices("Which description fits?", useChoices(q, ALL), function (ok2) {
        a.use = ok2;
        useStep.appendChild(verdict(ok2, ok2 ? "That's the one." : "The answer is: " + q.use.replace(/[.!?]$/, "") + "."));
        explain(q);
      });
      card.appendChild(useStep);
      focusAsk(useStep);
      reveal(useStep);
    });
    card.appendChild(nameStep);
  }

  // Focus goes to the question, not its first choice: a focus ring there reads as a hint.
  function focusAsk(box) {
    var h = box.querySelector(".quiz-ask");
    if (h) h.focus({ preventScroll: true });
  }

  function explain(q) {
    step = "next";
    var box = el("div", "quiz-explain");
    var h = el("h3");
    var link = el("a", null, q.name);
    link.href = q.url;
    h.appendChild(link);
    if (q.sub) h.appendChild(el("span", "quiz-sub", q.sub));
    box.appendChild(h);
    // Usually the subtitle is the answer just shown, so it isn't repeated.
    if (q.about && !key(q.about).endsWith(key(q.use))) box.appendChild(el("p", null, q.about));
    if (q.pearl) {
      var pearl = el("p", "quiz-pearl");
      pearl.appendChild(el("strong", null, "Pearl: "));
      pearl.appendChild(document.createTextNode(q.pearl));
      box.appendChild(pearl);
    }
    var row = el("div", "quiz-actions");
    var last = at === qs.length - 1;
    var next = el("button", "btn", last ? "See your score" : "Next device");
    next.type = "button";
    next.setAttribute("data-quiz-next", "");
    next.addEventListener("click", function () {
      if (last) { finish(); } else { at++; show(); focusAsk(card); }
      card.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    var more = el("a", "btn btn-ghost", "Read about it");
    more.href = q.url;
    row.appendChild(next);
    row.appendChild(more);
    box.appendChild(row);
    card.appendChild(box);
    next.focus({ preventScroll: true });
    reveal(box);
  }

  function finish() {
    step = "done";
    card.textContent = "";
    var total = qs.length * 2, s = score();
    var named = answers.filter(function (x) { return x.name; }).length;
    var used = answers.filter(function (x) { return x.use; }).length;
    var missed = qs.filter(function (q, i) { return !answers[i].name || !answers[i].use; });
    var box = el("div", "quiz-done");
    box.appendChild(el("p", "eyebrow", "Round complete"));
    box.appendChild(el("h2", null, s + " of " + total));
    box.appendChild(el("p", "lede", "You named " + named + " of " + qs.length + " devices and matched " + used + " to their description."));
    if (missed.length) {
      box.appendChild(el("h3", "quiz-missed-head", "Worth another look"));
      var ul = el("ul", "quiz-missed");
      missed.forEach(function (q) {
        var i = qs.indexOf(q), li = el("li");
        var link = el("a", null, q.name);
        link.href = q.url;
        li.appendChild(link);
        var what = !answers[i].name && !answers[i].use ? "name and description" : !answers[i].name ? "name" : "description";
        li.appendChild(el("span", "muted", " · missed the " + what));
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    var row = el("div", "quiz-actions");
    var again = el("button", "btn", "New round");
    again.type = "button";
    again.addEventListener("click", function () { start(round(pool()), true); });
    row.appendChild(again);
    if (missed.length) {
      var retry = el("button", "btn btn-ghost", "Retry the " + (missed.length === 1 ? "one" : missed.length) + " you missed");
      retry.type = "button";
      retry.addEventListener("click", function () { start(shuffle(missed, Math.random), true); });
      row.appendChild(retry);
    }
    box.appendChild(row);
    card.appendChild(box);
    again.focus({ preventScroll: true });
  }

  chips.forEach(function (b) {
    b.addEventListener("click", function () {
      setCat(b.getAttribute("data-quiz-cat"));
      start(round(pool()));
    });
  });

  // 1 to 4 answer the question on screen; Enter moves on once both are answered.
  document.addEventListener("keydown", function (ev) {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.repeat) return;  // a held key would answer the next question too
    var t = ev.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (document.querySelector(".gw-search:not([hidden]), dialog[open]")) return;
    var n = parseInt(ev.key, 10);
    if (n >= 1 && n <= 4 && keys[n - 1] && !keys[n - 1].disabled) {
      ev.preventDefault();
      keys[n - 1].click();
    }
  });

  var want = null;
  try { want = new URL(location.href).searchParams.get("cat"); } catch (err) { /* no ?cat= */ }
  var known = Array.prototype.some.call(chips, function (b) { return b.getAttribute("data-quiz-cat") === want; });
  setCat(want && known ? want : "all");
  start(round(pool()));
})();
