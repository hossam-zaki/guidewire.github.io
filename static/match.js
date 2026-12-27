/* Word matching shared by the site search (search.js) and the library and Supply Room
   filters (site.js), so both find a guide by the problem it treats, not only its name.

   A query matches when every word is found somewhere in the text. A word also matches its
   common equivalents (bleed = hemorrhage, GI = gastrointestinal, HCC = hepatocellular
   carcinoma, and so on), so someone typing the words they'd say on the wards still finds
   the guide whose indications are written out in full. */
(function () {
  "use strict";

  var G = typeof window !== "undefined" ? window : globalThis;

  function norm(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  // Each line is one group of interchangeable words. Only plain equivalents belong here:
  // spellings, abbreviations and organ adjectives, never a guess at a related condition.
  var GROUPS = [
    "bleed|bleeding|bleeds|hemorrhage|haemorrhage|hemorrhagic|haemorrhagic",
    "gi|gastrointestinal",
    "hcc|hepatocellular carcinoma",
    "pe|pulmonary embolism|pulmonary embolus",
    "dvt|deep vein thrombosis|deep venous thrombosis",
    "bph|benign prostatic hyperplasia|benign prostatic hypertrophy",
    "luts|lower urinary tract symptoms",
    "oa|osteoarthritis",
    "esrd|end-stage renal disease|end stage renal disease|end-stage kidney disease",
    "pad|peripheral artery disease|peripheral arterial disease",
    "cli|clti|critical limb ischemia|chronic limb-threatening ischemia",
    "aaa|abdominal aortic aneurysm",
    "tips|transjugular intrahepatic portosystemic shunt",
    "tace|chemoembolization|chemoembolisation",
    "uae|uterine artery embolization",
    "pae|prostate artery embolization|prostatic artery embolization",
    "gae|genicular artery embolization",
    "ivc|inferior vena cava",
    "hemoptysis|haemoptysis",
    "hematuria|haematuria",
    "ischemia|ischaemia|ischemic|ischaemic",
    "edema|oedema",
    "tumor|tumour|tumors|tumours",
    "fibroid|fibroids|leiomyoma|leiomyomas",
    "varix|varices|variceal",
    "clot|clots|thrombus|thrombosis",
    "embolization|embolisation",
    "kidney|kidneys|renal",
    "liver|hepatic",
    "lung|lungs|pulmonary",
    "stomach|gastric",
    "bile|biliary",
    "uterus|uterine",
    "prostate|prostatic",
    "spleen|splenic",
    "artery|arteries|arterial",
    "vein|veins|venous",
  ].map(function (g) { return g.split("|"); });

  var BY_WORD = {};
  GROUPS.forEach(function (g) {
    g.forEach(function (w) { BY_WORD[w] = g; });
  });

  // Query text -> one list of alternatives per word. Only a single typed word is looked up, so
  // "hcc" also finds "hepatocellular carcinoma", while those two words typed out are matched as typed.
  function parse(q) {
    return norm(q).split(/[^a-z0-9-]+/).map(function (w) { return w.replace(/^-+|-+$/g, ""); })
      .filter(Boolean).map(function (w) { return BY_WORD[w] || [w]; });
  }

  // Where a word's best alternative is found in the text: -1 when none is. Longer words match
  // anywhere, as the search always has; a word of three letters or fewer ("gi", "pe", "ivc") only
  // at the start of a word, so "gi" doesn't match the middle of "angiogram".
  function startsWord(text, at) { return at === 0 || !/[a-z0-9]/.test(text.charAt(at - 1)); }

  function indexIn(text, w) {
    var at = text.indexOf(w);
    if (w.length > 3) return at;
    while (at > 0 && !startsWord(text, at)) at = text.indexOf(w, at + 1);
    return at;
  }

  function find(text, alts) {
    var best = -1;
    for (var i = 0; i < alts.length; i++) {
      var at = indexIn(text, alts[i]);
      if (at >= 0 && (best < 0 || at < best)) best = at;
    }
    return best;
  }

  // True when every query word (or an equivalent) is in the text. Text should be norm()ed.
  function all(text, words) {
    for (var i = 0; i < words.length; i++) if (find(text, words[i]) < 0) return false;
    return true;
  }

  // The line that best explains a match: the most query words found, then the shortest.
  // Returns {line, hits} or null when no line holds any of the words.
  function bestLine(lines, words) {
    var best = null;
    (lines || []).forEach(function (line) {
      var n = norm(line), hits = 0;
      words.forEach(function (w) { if (find(n, w) >= 0) hits++; });
      if (hits && (!best || hits > best.hits || (hits === best.hits && line.length < best.line.length))) {
        best = { line: line, hits: hits };
      }
    });
    return best;
  }

  // Every alternative of every word, longest first, for highlighting.
  function terms(words) {
    var out = [];
    words.forEach(function (alts) { alts.forEach(function (a) { if (a.length > 1 && out.indexOf(a) < 0) out.push(a); }); });
    return out.sort(function (a, b) { return b.length - a.length; });
  }

  // A line cut to about n characters around its first match, so the matched words stay in view
  // on a one-line result.
  function snippet(line, words, n) {
    line = String(line || "");
    n = n || 110;
    if (line.length <= n) return line;
    var plain = norm(line), first = -1;
    words.forEach(function (w) { var at = find(plain, w); if (at >= 0 && (first < 0 || at < first)) first = at; });
    var start = first > 40 ? line.lastIndexOf(" ", first - 25) + 1 : 0;
    var end = start + n >= line.length ? line.length : line.lastIndexOf(" ", start + n);
    if (end <= start) end = Math.min(line.length, start + n);
    return (start > 0 ? "…" : "") + line.slice(start, end).trim() + (end < line.length ? "…" : "");
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }

  // Escaped text with the query words (and their equivalents) wrapped in <mark>, in one pass so a
  // word never matches inside a tag added for another. Matching ignores accents, as the search does.
  function mark(text, words) {
    text = String(text || "");
    var pats = terms(words).map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); });
    if (!pats.length) return esc(text);
    var plain = norm(text);
    if (plain.length !== text.length) plain = text.toLowerCase();  // a rare character that norm() resizes: match as typed
    var re = new RegExp(pats.join("|"), "g"), out = "", last = 0, m;
    while ((m = re.exec(plain))) {
      if (!m[0].length) { re.lastIndex++; continue; }
      if (m[0].length <= 3 && !startsWord(plain, m.index)) { re.lastIndex = m.index + 1; continue; }
      out += esc(text.slice(last, m.index)) + "<mark>" + esc(text.slice(m.index, m.index + m[0].length)) + "</mark>";
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }

  G.GWMatch = { norm: norm, parse: parse, find: find, all: all, bestLine: bestLine, snippet: snippet, mark: mark, esc: esc, GROUPS: GROUPS };
})();
