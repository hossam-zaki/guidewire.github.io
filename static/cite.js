// "Cite this guide" (guide pages) and "Copy all citations" (contributor pages).
//
// A guide's byline carries a button with the authors' names (no credentials); the title and address
// come from the page itself (its h1 and canonical link). A contributor page carries every one of its
// guides in data-cite-all. Citations are AMA style for a web page, dated the day they're copied:
//   Asokan K, Patel M. Transarterial Chemoembolization. guidewIRe. Accessed December 30, 2026. https://...
// The buttons stay hidden until this script runs, so a page without it shows no dead button.
(function () {
  var G = typeof window !== "undefined" ? window : globalThis;

  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
                "October", "November", "December"];
  // Lower-case words that belong to the surname: "Kim van der Berg" -> "van der Berg K".
  var PARTICLES = ["da", "de", "del", "della", "der", "di", "dos", "du", "la", "le", "van", "von", "ten", "ter"];
  var SUFFIX = /^(jr|sr|ii|iii|iv)\.?$/i;

  // "Sun Ho Ahn" -> "Ahn SH"; "Jean-Paul Martin" -> "Martin J-P"; "John Smith Jr." -> "Smith J Jr".
  // The last word is taken as the surname, so a two-word surname written with a space ("Maria Garcia
  // Reyes") comes out as "Reyes MG". The panel shows the text so it can be checked before use.
  function amaName(name) {
    // A quoted nickname isn't part of the citation: John “Fritz” Angle -> "Angle J".
    var words = String(name || "").replace(/["“”][^"“”]*["“”]/g, " ").replace(/,/g, " ").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return "";
    var suffix = "";
    if (words.length > 2 && SUFFIX.test(words[words.length - 1])) suffix = " " + words.pop().replace(/\.$/, "");
    if (words.length === 1) return words[0] + suffix;
    var last = [words.pop()];
    while (words.length > 1 && PARTICLES.indexOf(words[words.length - 1]) >= 0) last.unshift(words.pop());
    var initials = words.map(function (w) {
      return w.split("-").filter(Boolean).map(function (part) { return part.charAt(0).toUpperCase(); }).join("-");
    }).join("");
    return last.join(" ") + " " + initials + suffix;
  }

  // AMA lists up to 6 authors; with more, the first 3 and "et al".
  function amaAuthors(names) {
    var list = (names || []).map(amaName).filter(Boolean);
    if (list.length > 6) list = list.slice(0, 3).concat(["et al"]);
    return list.join(", ");
  }

  function accessed(d) {
    return MONTHS[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear();
  }

  function sentence(s) {
    s = String(s || "").trim();
    return /[.?!]$/.test(s) ? s : s + ".";
  }

  // c: {a: [names], t: title, u: address}
  function citation(c, d) {
    var parts = [];
    var who = amaAuthors(c.a);
    if (who) parts.push(sentence(who));
    parts.push(sentence(c.t));
    parts.push("guidewIRe.");
    parts.push("Accessed " + accessed(d || new Date()) + ".");
    parts.push(c.u);
    return parts.join(" ");
  }

  G.GWCite = { amaName: amaName, amaAuthors: amaAuthors, citation: citation, accessed: accessed };

  if (typeof document === "undefined") return;

  // Copy text; on a page where the clipboard is blocked, select the text so the reader can copy it.
  function copy(text, status, selectEl, done) {
    function fallback() {
      if (selectEl && G.getSelection) {
        var r = document.createRange();
        r.selectNodeContents(selectEl);
        var sel = G.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      }
      status.textContent = "Copying is blocked here. The text is selected: press Ctrl+C or ⌘C to copy it.";
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { status.textContent = done || "Copied. Paste it into your CV or reference list."; }, fallback);
    } else {
      fallback();
    }
  }

  // ---------- guide page: the button in the byline ----------
  var n = 0;
  Array.prototype.forEach.call(document.querySelectorAll("[data-cite]"), function (btn) {
    var names;
    try { names = JSON.parse(btn.getAttribute("data-cite")); } catch (err) { return; }
    var h1 = document.querySelector("h1"), canon = document.querySelector('link[rel="canonical"]');
    if (!h1 || !canon) return;
    var line = btn.closest("p") || btn.parentNode;
    var id = "cite-panel" + (n++ || "");
    var panel = document.createElement("div");
    panel.className = "cite-panel";
    panel.id = id;
    panel.hidden = true;
    panel.innerHTML = '<p class="cite-text" data-cite-text></p>'
      + '<div class="cite-row"><button type="button" class="chip cite-copy" data-cite-copy>Copy citation</button>'
      + '<span class="muted">AMA style. Check the names before you use it.</span></div>'
      + '<p class="cite-status" role="status" aria-live="polite" data-cite-status></p>';
    line.parentNode.insertBefore(panel, line.nextSibling);
    var textEl = panel.querySelector("[data-cite-text]"), status = panel.querySelector("[data-cite-status]");
    btn.setAttribute("aria-controls", id);
    btn.hidden = false;

    function current() {
      return citation({ a: names, t: h1.textContent, u: canon.href }, new Date());
    }
    btn.addEventListener("click", function () {
      var open = panel.hidden;
      panel.hidden = !open;
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        textEl.textContent = current();
        status.textContent = "";
        copy(textEl.textContent, status, textEl);
      }
    });
    panel.querySelector("[data-cite-copy]").addEventListener("click", function () {
      textEl.textContent = current();
      copy(textEl.textContent, status, textEl);
    });
  });

  // ---------- contributor page: every guide's citation, and one button for all ----------
  Array.prototype.forEach.call(document.querySelectorAll("[data-cite-all]"), function (box) {
    var guides;
    try { guides = JSON.parse(box.getAttribute("data-cite-all")); } catch (err) { return; }
    if (!guides.length) return;
    var list = box.querySelector("[data-cite-list]"), status = box.querySelector("[data-cite-status]");
    // Written again on each copy, so a page left open past midnight doesn't copy yesterday's date.
    function write() {
      var today = new Date(), lines = guides.map(function (g) { return citation(g, today); });
      list.textContent = "";
      lines.forEach(function (t) {
        var li = document.createElement("li");
        li.textContent = t;
        list.appendChild(li);
      });
      return lines;
    }
    write();
    box.hidden = false;
    box.querySelector("[data-cite-copy-all]").addEventListener("click", function () {
      var lines = write();
      copy(lines.join("\n"), status, list, lines.length === 1 ? null
        : "Copied all " + lines.length + " citations, one per line.");
    });
  });
})();
