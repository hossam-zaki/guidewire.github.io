#!/usr/bin/env python3
"""Build the guidewIRe marketing site + article library.

Reads every procedure in ../articles/*.json and writes a static site to
public/:

    public/index.html                    landing page with email sign-up
    public/articles/index.html           searchable article library
    public/articles/<slug>/index.html    one page per procedure
    public/assets/...                    css, js, logo, icons, figures

Usage:
    python3 build.py              # from articles/*.json
    python3 build.py --firestore  # straight from Firestore (needs gcloud login)
    python3 -m http.server -d public 8080   # preview (without --base-path)

No dependencies beyond the Python standard library. The output is plain
static files, so it can be hosted anywhere (Firebase Hosting, Netlify,
GitHub Pages, ...).
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import shutil
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
ROOT = HERE
ARTICLES_DIR = ROOT / "articles"          # optional local fallback (no --firestore)
ICONS_DIR = ROOT / "assets" / "icons"     # procedure icons, synced from the app (sync_from_app.py)
ICON_MANIFEST = ICONS_DIR / "icons.json"  # the app's ProcedureIcons tables
LOGO = ROOT / "assets" / "logo.png"
APP_ICON = ROOT / "assets" / "app-icon.png"
STATIC = HERE / "static"
OUT = HERE / "public"
SUPPLY_DIR = ROOT / "supply_room"     # optional local fallback for the Supply Room (no --firestore)
SUPPLY_ICONS = ROOT / "assets" / "supply"
# Device photos and where each came from, copied from the app by sync_from_app.py
# (the app's assets/images/supply_room/). Keyed by Firestore doc id.
SUPPLY_PHOTOS = ROOT / "assets" / "supply-photos"
SUPPLY_PHOTO_SOURCES = (json.loads((SUPPLY_PHOTOS / "sources.json").read_text(encoding="utf-8"))
                        if (SUPPLY_PHOTOS / "sources.json").exists() else {})
SUPPLY_COLLECTION = "supply_room"      # lib/services/supply_service.dart
# Category icon files as in lib/constants/supply_room_icons.dart; order as in
# SupplyCategory._getCategorySortOrder (lib/models/supply_item.dart).
SUPPLY_CATEGORIES = [
    ("Wires", "Wires"), ("Catheters", "Catheters"), ("Balloons", "Balloons"), ("Sheaths", "Sheaths"),
    ("Needles", "Needles"), ("Lines / Drains", "Lines_Drains"), ("Embolics", "Embolics"),
    ("Thrombectomy / Retrieval", "Thrombectomy_Retrieval"), ("Stents", "Stents"),
    ("Closure / Access Adjuncts", "Closure_Devices"), ("Imaging", "Imaging"),
]

STEPWISE = ROOT / "stepwise"  # IR Stepwise interactive walkthrough (copied from the ir-stepwise repo)

# IR Stepwise procedure id -> article slugs (Firestore doc ids) that link to it.
STEPWISE_PROCS = {
    "uae": ("Uterine Artery Embolization", ["uae"]),
    "pae": ("Prostate Artery Embolization", ["pae"]),
    "ivc": ("IVC Filter Placement", ["ivc-filter-placement"]),
    "sae": ("Splenic Artery Embolization", ["splenic-embolization"]),
    "pe":  ("Pulmonary Embolism Intervention", ["pe-cdt", "pe-flowtriever", "pe-indigo"]),
    "gi":  ("GI Bleed Embolization", []),
    "y90": ("Y90 Radioembolization", []),
}
STEPWISE_FOR = {slug: proc for proc, (_, slugs) in STEPWISE_PROCS.items() for slug in slugs}

# Guidelines page (SIR and CIRSE side by side): data restated from the society tables,
# each value with its source table. Guides link to the matching procedures by name.
PERI = json.loads((STATIC / "periprocedural.json").read_text(encoding="utf-8"))
READING = ROOT / "reading"  # guidewIRe Reads: the IR reading list and weekly email (reading/README.md)
SEMINAL = json.loads((READING / "data" / "seminal.json").read_text(encoding="utf-8"))
READING_PAPERS = "reading_papers"  # new IR papers with digests, written by reading/newsletter.py
READING_ISSUES = "reading_issues"  # one per weekly issue: which papers it carried
READING_RECENT = READING / "data" / "recent.json"  # local snapshot used without --firestore
READING_DAYS = 30  # how far back the page lists new papers
READING_SHOWN = 10  # new papers shown before "Show more"

BASE = ""  # URL prefix when the site is served from a subfolder, e.g. "/guidewire.github.io"

SITE_NAME = "guidewIRe"
SITE_URL = "https://guidewireapp.com"  # for sitemap.xml and robots.txt
FIREBASE_PROJECT = "guidewire-d3be6"
FIREBASE_COLLECTION = "procedures_test"  # same collection lib/services/procedure_service.dart reads

# Google Analytics 4 measurement ID ("G-..."), from the Firebase project's Web app
# (see "Analytics" in README.md). Public, like the Web API key in static/config.js.
# Leave it empty to build the site without analytics.
GA_MEASUREMENT_ID = "G-D619NYV2P1"

# Shown on /privacy/ for deletion requests. While empty, the page asks people to
# reply to any email they've had from guidewIRe instead.
CONTACT_EMAIL = "team@guidewireapp.com"
PRIVACY_UPDATED = "January 1, 2027"  # change when the privacy page's content changes

# Mirrors AppTheme.getProcedureCategoryColor in lib/theme/app_theme.dart.
CATEGORY_COLORS = {
    "Cardiovascular": "#BF6F64",  # lightened from #B5574B for 4.5:1 contrast on cards
    "Abdominal/GI": "#6E9B76",
    "GU": "#CFAE55",
    "MSK": "#C47A45",
    "Endocrine": "#C07A93",
    "Pulmonary": "#7FAFCB",
    "Venous": "#6D86B3",  # lightened from #4F6A99 for 4.5:1 contrast on cards
}
NEUTRAL = "#8C8A85"

# The app's seven guide categories and where each guide goes
# (lib/constants/procedure_categories.dart, copied by sync_from_app.py).
CATEGORIES = json.loads((STATIC / "categories.json").read_text(encoding="utf-8"))


def category_for(name: str, category: str) -> str:
    """One of the seven categories, as the app's ProcedureCategories.resolve."""
    by_name = CATEGORIES["byProcedure"].get(name.strip())
    if by_name:
        return by_name
    if category in CATEGORIES["all"]:
        return category
    return CATEGORIES["fromOld"].get(category, CATEGORIES["all"][0])


def category_rank(category: str) -> int:
    return CATEGORIES["all"].index(category) if category in CATEGORIES["all"] else len(CATEGORIES["all"])


LEVELS = [
    ("hy", "High Yield", "The essentials, fast"),
    ("student", "Student", "Why each step matters"),
    ("clinician", "Clinician", "Decision points and nuance"),
]

e = html.escape


# ---------------------------------------------------------------- helpers

def slugify(stem: str) -> str:
    return stem.replace("_", "-").lower()


def cat_color(cat: str) -> str:
    return CATEGORY_COLORS.get(cat, NEUTRAL)


CREDENTIALS = {"MD", "DO", "MBBS", "MBChB", "PhD", "MS", "MSc", "MPH", "MBA", "FSIR", "FCIRSE", "RPVI", "FACR", "EBIR"}


CITE_ICON = ('<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" '
             'stroke-width="1.4" stroke-linecap="round"><path d="M3 4.5h10M3 8h10M3 11.5h6"/></svg>')
EDIT_ICON = ('<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" '
             'stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 3l2.5 2.5L6 12.5H3.5V10z"/></svg>')


def split_name(full: str) -> tuple[str, list[str]]:
    """'Mihir Patel, MD, FSIR' -> ('Mihir Patel', ['MD', 'FSIR'])."""
    words = full.split()
    n = len(words)
    while n > 1 and words[n - 1].strip(",.") in CREDENTIALS:
        n -= 1
    return " ".join(words[:n]).rstrip(","), [w.strip(",.") for w in words[n:]]


def byline(authors: list[str]) -> str:
    """'Name, MD, FSIR · Name, MD': the same format for every article, credentials muted.

    Ends with the "Cite this guide" button (static/cite.js). It carries the names without credentials
    and takes the guide's title and address from the page it's on (its h1 and canonical link), so it
    rides in the byline and the guide template needs no new line. "Suggest an edit" (static/edit.js)
    sits beside it the same way and takes its sections from the page's table of contents."""
    parts = []
    for full in authors:
        name, creds = split_name(full)
        parts.append(f'<span class="author"><strong>{e(name)}</strong>'
                     + (f'<span class="cred">, {e(", ".join(creds))}</span>' if creds else "") + "</span>")
    data = json.dumps([split_name(x)[0] for x in authors], ensure_ascii=False)
    return ('<span class="sep" aria-hidden="true"> · </span>'.join(parts)
            + f' <button type="button" class="cite-btn" data-cite="{e(data)}" aria-expanded="false" hidden>'
              f'{CITE_ICON}Cite this guide</button><script src="{asset("cite.js")}" defer></script>'
            + edit_button("byline"))


def edit_button(where: str) -> str:
    """The "Suggest an edit" button in a guide's byline (static/edit.js opens the form). Hidden until the
    script runs. data-edit-contact is where the form offers to send the suggestion by email if saving fails."""
    return (f' <button type="button" class="cite-btn edit-btn" data-edit-open="{e(where)}" '
            f'data-edit-contact="{e(CONTACT_EMAIL)}" hidden>{EDIT_ICON}Suggest an edit</button>'
            f'<script src="{asset("edit.js")}" defer></script>')


def authors_of(a: dict) -> list[str]:
    return [a[k] for k in sorted(a, key=lambda k: int(re.sub(r"\D", "", k) or 0)) if a[k]]


_icons_cache: dict | None = None


def _icon_tables() -> dict:
    global _icons_cache
    if _icons_cache is None:
        _icons_cache = json.loads(ICON_MANIFEST.read_text(encoding="utf-8"))
    return _icons_cache


def _icon_key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def icon_file(a: dict) -> str | None:
    """The icon file for a guide, chosen as the app's ProcedureIcons.pathFor does:
    the guide's own drawing if its name has one (guides that share an iconName,
    such as the PE guides), else its iconName, ignoring case and underscores."""
    t = _icon_tables()
    name = (a.get("name") or "").lower()
    for match, key in t["byProcedureName"]:
        if match in name:
            return t["icons"][key]
    icon = a.get("iconName") or ""
    if icon in t["icons"]:
        return t["icons"][icon]
    by_key = {_icon_key(k): f for k, f in t["icons"].items()}
    by_key.update({k: t["icons"][v] for k, v in t["aliases"].items()})
    return by_key.get(_icon_key(icon)) if icon else None


def _versioned(url: str, path: Path) -> str:
    """Add the file's content hash, so browsers drop a cached old icon when the file changes."""
    return f"{url}?v={hashlib.sha1(path.read_bytes()).hexdigest()[:8]}"


def icon_tile(a: dict, color: str, large: bool = False) -> str:
    cls = "cat-icon lg" if large else "cat-icon"
    # Same fallback as the app: a medical-bag icon when a procedure has no SVG.
    fname = icon_file(a)
    url = (_versioned(f"/assets/icons/{fname}", ICONS_DIR / fname) if fname
           else _versioned("/assets/medkit.svg", STATIC / "medkit.svg"))
    style = f"--c:{color};--icon:url('{e(url)}')"
    return f'<span class="{cls}" style="{style}" aria-hidden="true"><span></span></span>'


def inline(text: str) -> str:
    """Escape text and bold a short leading 'Label:' if present."""
    m = re.match(r"^([^:\n]{2,48}):\s+(.+)$", text, re.S)
    if m and not re.search(r"https?$", m.group(1)):
        return f"<strong>{e(m.group(1))}:</strong> {e(m.group(2))}"
    return e(text)


BULLETS = ("- ", "• ", "– ")
CALLOUTS = {"Warning": "warn", "Caution": "warn", "Pitfall": "warn", "Pearl": "pearl", "Tip": "pearl", "Note": "note"}


def callout_attr(text: str) -> str:
    """' class="callout callout-…"' for an item that starts with Warning:, Pearl:, Note: and the like."""
    m = re.match(r"(\w+):\s", text)
    kind = CALLOUTS.get(m.group(1).capitalize()) if m else None
    return f' class="callout callout-{kind}"' if kind else ""


def render_item(text: str) -> str:
    """One list item. Lines starting with '- ' become a nested list; '  - ' (indented) nests one level deeper."""
    lines = [l.rstrip() for l in text.strip().split("\n") if l.strip()]
    head, subs, paras = [], [], []  # subs: [text, [child texts]]
    for line in lines:
        stripped = line.lstrip()
        if stripped.startswith(BULLETS):
            t = stripped[2:].strip()
            if len(line) - len(stripped) >= 2 and subs:
                subs[-1][1].append(t)
            else:
                subs.append([t, []])
        elif subs:
            if subs[-1][1]:
                subs[-1][1][-1] += " " + stripped
            else:
                subs[-1][0] += " " + stripped
        elif head:
            paras.append(stripped)
        else:
            head.append(stripped)
    out = inline(head[0]) if head else ""
    for p in paras:  # a 'Warning: …' line under an item gets its own box; other lines are a line break
        cls = callout_attr(p)
        out += f"<div{cls}>{inline(p)}</div>" if cls else f"<br>{inline(p)}"
    if subs:
        out += "<ul>" + "".join(
            f"<li{callout_attr(t)}>{inline(t)}"
            + ("<ul>" + "".join(f"<li{callout_attr(k)}>{inline(k)}</li>" for k in kids) + "</ul>" if kids else "")
            + "</li>" for t, kids in subs) + "</ul>"
    return f"<li{callout_attr(head[0]) if head else ''}>{out}</li>"


def render_list(items: list, cls: str = "", ordered: bool = False, check: str = "") -> str:
    """A guide's list. With check (the case prep sheet), each item but a label or callout gets a tick box
    whose data-check is check plus a hash of the item's heading and text, for static/prep.js: if the guide is edited
    during the day, a saved tick can't move to a different item."""
    if not items:
        return '<p class="muted">Not specified.</p>'
    tag = "ol" if ordered else "ul"
    c = f' class="{cls}"' if cls else ""
    out, grouped, ids, heading = [], False, [], ""
    for i in items:
        t = str(i).strip()
        if "\n" not in t and t.endswith(":"):
            # e.g. 'Delayed complications:' or 'Location-specific considerations:': a label, not a step,
            # with the items after it indented beneath it
            out.append(f'<li class="list-label">{inline(t)}</li>')
            grouped, heading = True, t
        else:
            li = render_item(t)
            if check and t and not callout_attr(t.splitlines()[0]):  # a Pearl: or Warning: is advice, not a to-do
                key = hashlib.sha1(f"{heading}\n{t}".encode("utf-8")).hexdigest()[:8]
                ids.append(key)
                key += f"-{ids.count(key)}" if ids.count(key) > 1 else ""  # the same line twice in one list
                box = (f'<input type="checkbox" class="pc-box" autocomplete="off" data-check="{e(check)}-{key}" '
                       f'aria-label="{e(plain(t, 2000))}">')
                li = re.sub(r"^<li([^>]*)>", lambda m: f"<li{m.group(1)}>{box}", li, count=1)
            out.append(li.replace("<li", '<li data-grouped', 1) if grouped else li)
    return f"<{tag}{c}>" + "".join(out) + f"</{tag}>"


BAD_CITATIONS: list[str] = []  # citations pointing past the reference list, reported after the build


def link_citations(html_text: str, refs: list, where: str) -> str:
    """Turn [n] and "Reference n" in rendered text into links to #ref-n.

    Only text between tags is touched. The link's title previews the reference.
    Numbers outside the reference list are left as plain text and reported.
    """
    def title(n: int) -> str:
        return e(plain(str(refs[n - 1].get("pub", "")), 160))

    ref_word = re.compile(r"\b(Reference|Ref\.)\s+(\d{1,3})\b")

    def text_part(t: str) -> str:
        t = re.sub(r"\[(\d{1,3})\]", lambda m: one_br(m), t)
        return ref_word.sub(lambda m: one_word(m), t)

    def one_br(m: re.Match) -> str:
        n = int(m.group(1))
        if 1 <= n <= len(refs):
            return f'<a class="cite" href="#ref-{n}" title="{title(n)}">[{n}]</a>'
        BAD_CITATIONS.append(f"{where}: [{n}] (only {len(refs)} references)")
        return m.group(0)

    def one_word(m: re.Match) -> str:
        n = int(m.group(2))
        if 1 <= n <= len(refs):
            return f'<a class="cite" href="#ref-{n}" title="{title(n)}">{m.group(1)} {n}</a>'
        BAD_CITATIONS.append(f"{where}: {m.group(0)} (only {len(refs)} references)")
        return m.group(0)

    # split into tags and text; only rewrite text outside tags (and outside existing links)
    out, in_link = [], False
    for part in re.split(r"(<[^>]+>)", html_text):
        if part.startswith("<"):
            if re.match(r"<a[\s>]", part): in_link = True
            elif part.startswith("</a"): in_link = False
            out.append(part)
        else:
            out.append(part if in_link else text_part(part))
    return "".join(out)


def is_subheading(line: str) -> bool:
    """A short line of its own with no closing punctuation or citation, e.g. 'Risk stratification'."""
    return len(line) <= 60 and not re.search(r"[.:;!?,\])]$", line) and "[" not in line


def render_paragraphs(text: str, headings: bool = False) -> str:
    out = []
    for p in re.split(r"\n\s*\n|\n", text or ""):
        p = p.strip()
        if p:
            out.append(f'<h3 class="sub">{e(p)}</h3>' if headings and is_subheading(p) else f"<p>{e(p)}</p>")
    return "".join(out)


def plain(text: str, n: int = 180) -> str:
    t = re.sub(r"\s+", " ", text or "").strip()
    return t if len(t) <= n else t[: n - 1].rsplit(" ", 1)[0] + "…"


def drive_image(url: str) -> str | None:
    """Turn a Google Drive share link into a direct image URL (file must be link-shared)."""
    m = re.search(r"drive\.google\.com/(?:file/d/|open\?id=|uc\?id=)([\w-]{20,})", url or "")
    return f"https://drive.google.com/thumbnail?id={m.group(1)}&sz=w1600" if m else None


def drive_id(url: str) -> str | None:
    """The file ID in a Google Drive link. Videos on Drive are guidewIRe's own procedure overviews."""
    m = re.match(r"https://drive\.google\.com/(?:file/d/|open\?id=|uc\?id=)([\w-]{20,})", url or "")
    return m.group(1) if m else None


def overview_video(v: dict) -> str:
    """Featured overview video. site.js swaps the still for Drive's player on click, so nothing heavy
    loads until then; without JavaScript the link opens the video on Drive."""
    vid = drive_id(v["url"])
    title = v.get("title") or "Procedure overview"
    sub = f' · {e(v["subtitle"])}' if v.get("subtitle") else ""
    return (f'<figure class="overview-video"><a class="video" href="https://drive.google.com/file/d/{vid}/view" '
            f'data-overview-video="{vid}" data-title="{e(title)}" aria-label="Play the overview video: {e(title)}" '
            f'rel="noopener" target="_blank">'
            f'<img src="https://drive.google.com/thumbnail?id={vid}&amp;sz=w1600" alt="" width="1600" height="900" '
            f'decoding="async" referrerpolicy="no-referrer"><span class="play" aria-hidden="true"></span></a>'
            f'<figcaption><strong>Watch the overview</strong>{sub}</figcaption></figure>')


def load_local() -> list[tuple[str, dict]]:
    return [(p.stem, json.loads(p.read_text(encoding="utf-8"))) for p in sorted(ARTICLES_DIR.glob("*.json"))]


def load_firestore(collection: str, cred_path: str | None = None) -> list[tuple[str, dict]]:
    """Read every procedure document straight from Firestore (Admin SDK, read-only).

    Auth: --cred path/to/service-account.json, GOOGLE_APPLICATION_CREDENTIALS,
    or `gcloud auth application-default login`.
    """
    import firebase_admin
    from firebase_admin import firestore

    if not firebase_admin._apps:
        if cred_path:
            from firebase_admin import credentials
            firebase_admin.initialize_app(credentials.Certificate(cred_path), {"projectId": FIREBASE_PROJECT})
        else:
            firebase_admin.initialize_app(options={"projectId": FIREBASE_PROJECT})
    return [(snap.id, snap.to_dict() or {}) for snap in firestore.client().collection(collection).stream()]


def youtube_id(url: str) -> str | None:
    m = re.search(r"(?:v=|youtu\.be/|embed/|shorts/)([\w-]{11})", url)
    return m.group(1) if m else None


# ---------------------------------------------------------------- layout

def asset(name: str) -> str:
    """URL for a static asset with a content hash, so browsers refetch it after changes."""
    digest = hashlib.sha1((STATIC / name).read_bytes()).hexdigest()[:8]
    return f"/assets/{name}?v={digest}"


def site_header(path: str) -> str:
    """The floating guidewIRe header, shared by every page including IR Stepwise."""
    cur = lambda prefix: ' aria-current="page"' if path.startswith(prefix) else ""
    signup = "#signup" if not path.startswith("/stepwise") else "/#signup"
    links = "".join(f'<a href="{href}"{cur(href)}>{label}</a>' for href, label in (
        ("/articles/", "Articles"), ("/stepwise/", "IR Stepwise"),
        ("/calculators/", "Calculators"), ("/guidelines/", "Guidelines"),
        ("/supply-room/", "Supply Room"), ("/reading/", "Reading")))
    # Phones get the links in a menu (a <details>, so it works on IR Stepwise too, without site.js).
    return f"""<header class="site-header">
  <a class="brand" href="/"><img src="/assets/logo.png" alt="" width="30" height="23"><span>guidew<b>IR</b>e</span></a>
  <nav class="nav site-nav" aria-label="Main">
    {links}
    <a class="nav-cta" href="{signup}">Get updates</a>
  </nav>
  <button type="button" class="search-btn" data-search-open aria-label="Search guidewIRe" aria-keyshortcuts="Meta+K Control+K">
    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.75" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m13 13 4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
    <span class="search-btn-label">Search</span><kbd>⌘K</kbd>
  </button>
  <details class="nav-menu">
    <summary aria-label="Menu"><span class="nav-menu-icon"></span></summary>
    <nav class="nav-menu-panel" aria-label="Main">{links}</nav>
  </details>
</header>
"""


def analytics_tag() -> str:
    """Google Analytics 4 for <head>, or nothing while GA_MEASUREMENT_ID is empty.

    gtag.js loads only off localhost, so previewing a local build doesn't count as a
    visit. Page views, scrolls and outbound clicks are recorded by GA4 itself; site.js
    adds sign-up, contributor-application and reading-level events through window.gtag;
    calculators.js and stepwise/js/app.js add which calculator or walkthrough is opened."""
    mid = GA_MEASUREMENT_ID.strip()
    if not mid:
        return ""
    if not re.fullmatch(r"G-[A-Z0-9]+", mid):
        raise SystemExit(f"GA_MEASUREMENT_ID should look like G-XXXXXXXXXX, not {mid!r}")
    return f"""<script>
(function () {{
  if (/^(localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0|\\[::1\\])$/.test(location.hostname)) return;
  var s = document.createElement("script");
  s.async = true;
  s.src = "https://www.googletagmanager.com/gtag/js?id={mid}";
  document.head.appendChild(s);
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () {{ window.dataLayer.push(arguments); }};
  window.gtag("js", new Date());
  window.gtag("config", "{mid}");
}})();
</script>
"""


def json_ld(data: dict | None) -> str:
    """Structured data for search engines (schema.org), so Google can show a guide as an article."""
    if not data:
        return ""
    body = json.dumps({"@context": "https://schema.org", **data}, ensure_ascii=False).replace("</", "<\\/")
    return f'<script type="application/ld+json">{body}</script>'


def head(title: str, description: str, path: str, jsonld: dict | None = None) -> str:
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{e(title)}</title>
<meta name="description" content="{e(description)}">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(description)}">
<meta property="og:type" content="{'article' if path.startswith('/articles/') and path != '/articles/' else 'website'}">
<meta property="og:url" content="{SITE_URL}{BASE}{e(path)}">
<meta property="og:site_name" content="{SITE_NAME}">
<meta property="og:image" content="{SITE_URL}{BASE}/assets/app-icon.png">
<meta name="twitter:card" content="summary">
<link rel="canonical" href="{SITE_URL}{BASE}{e(path)}">
{json_ld(jsonld)}
<meta name="theme-color" content="#000000">
<link rel="icon" type="image/png" href="/assets/app-icon.png">
<link rel="apple-touch-icon" href="/assets/app-icon.png">
<link rel="stylesheet" href="{asset('style.css')}">
{analytics_tag()}</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
{site_header(path)}<main id="main" tabindex="-1">
"""


FOOT = f"""</main>
<footer class="site-footer">
  <div class="wrap">
    <p><strong style="color:var(--text)">guidewIRe</strong> is an educational reference for medical students and residents learning interventional radiology. Content is for education only and is not a substitute for clinical judgment or institutional protocols.</p>
    <p>© {date.today().year} guidewIRe · <a href="/articles/">Articles</a> · <a href="/reading/">Reading list</a> · <a href="/contribute/">Contribute</a> · <a href="/privacy/">Privacy</a></p>
  </div>
</footer>
<script src="{asset('config.js')}"></script>
<script src="{asset('match.js')}"></script>
<script src="{asset('site.js')}"></script>
<script src="{asset('search.js')}" defer></script>
</body>
</html>
"""


def signup_form(source: str, button: str = "Get updates", form_id: str = "signup") -> str:
    return f"""<form class="signup" data-signup="{e(source)}" id="{form_id}" novalidate>
  <div class="signup-row">
    <input id="{form_id}-email" aria-label="Email address" type="email" name="email" placeholder="you@hospital.org" autocomplete="email" required>
    <button class="btn" type="submit">{e(button)}</button>
  </div>
  <p class="signup-status" role="status" aria-live="polite"></p>
</form>"""


def indication_lines(a: dict) -> list[str]:
    """Every indication of a guide, from all three reading levels, as short plain lines for search:
    nested bullets become lines of their own, 'Absolute:'-style labels are dropped, repeats kept once.
    This is what lets someone find a guide by the problem it treats ("hemoptysis") and not only its name."""
    out, seen = [], set()
    for lvl, _, _ in LEVELS:
        for item in (a.get(lvl) or {}).get("indications") or []:
            for line in str(item).split("\n"):
                t = line.strip()
                if t.startswith(BULLETS):
                    t = t[2:].strip()
                if not t or (t.endswith(":") and len(t) <= 60):
                    continue
                t = plain(t, len(t))  # whole, however long: a condition named at the end still counts
                key = re.sub(r"[^a-z0-9]+", " ", t.lower()).strip()
                if key and key not in seen:
                    seen.add(key)
                    out.append(t)
    return out


# Several guides share one Guidelines procedure (all catheter-directed thrombolysis and thrombectomy is
# one entry), so some of its search terms name a different guide's procedure, device or organ.
# Those are left out here: "Indigo" shouldn't find the FlowTriever guide.
NOT_THIS_GUIDE = {
    "Kidney Biopsy": {"liver biopsy"},
    "Peripheral Artery Disease": {"aortoiliac", "visceral"},
    "Aortoiliac Disease": {"visceral"},
    "PE Catheter-Directed Thrombolysis": {"thrombectomy", "FlowTriever", "Indigo", "DVT"},
    "PE Thrombectomy: Inari FlowTriever": {"CDT", "lysis", "Indigo", "EKOS", "DVT"},
    "PE Thrombectomy: Penumbra Indigo": {"CDT", "lysis", "FlowTriever", "EKOS", "DVT"},
    "Acute Deep Venous Thrombosis": {"FlowTriever", "Indigo", "PE"},
}


def guide_terms(a: dict) -> list[str]:
    """Other names for a guide's procedure (TACE, PEG, ascites, BPH), from the search terms of the
    Guidelines procedures it links to in static/periprocedural.json."""
    procs = {p["id"]: p for p in PERI["procedures"]}
    skip = NOT_THIS_GUIDE.get(a["name"], set())
    out: list[str] = []
    for pid in PERI["guides"].get(a["name"]) or []:
        for t in procs.get(pid, {}).get("terms", []):
            if t not in out and t not in skip:
                out.append(t)
    return out


def article_card(a: dict, findable: bool = False) -> str:
    """A guide's card. findable (the library page, which has a search box): the card also carries the
    guide's indications (data-ind) and other names (data-terms), which site.js searches along with
    data-search and quotes to say why a guide matched."""
    color = cat_color(a["category"])
    search = " ".join([a["name"], a["category"], a["hy"].get("description", ""), *authors_of(a["author"])]).lower()
    why_src = card_why = ""
    if findable:
        lines, terms = indication_lines(a), guide_terms(a)
        why_src = (f' data-ind="{e(chr(10).join(lines))}"' if lines else "") + (f' data-terms="{e(chr(10).join(terms))}"' if terms else "")
        card_why = '\n  <p class="card-why" data-card-why hidden></p>'
    return f"""<a class="card" href="/articles/{a['slug']}/" data-article-card data-cat="{e(a['category'])}" data-search="{e(search)}"{why_src} style="--c:{color}">
  <div class="card-top">{icon_tile(a, color)}<span class="tag">{e(a['category'])}</span></div>
  <h3>{e(a['name'])}</h3>
  <p>{e(plain(a['hy'].get('description', ''), 220))}</p>{card_why}
  <div class="card-meta">{len(a['references'])} references · 3 reading levels{' · <span class="interactive">Interactive walkthrough</span>' if a['slug'] in STEPWISE_FOR else ''}</div>
</a>"""


def your_guides(prune: bool = False) -> str:
    """'Your guides' (static/saved.js): the guides this browser saved and recently read, each linking
    back to the section the reader reached. Filled in from localStorage and hidden while empty, so a
    first visit looks exactly as before. prune: the page lists every guide (the Articles page), so the
    script can drop saved guides that no longer exist."""
    return f"""<div class="your-guides-root" id="your-guides" data-your-guides{' data-yg-prune' if prune else ''}>
  <p class="visually-hidden" role="status" aria-live="polite" data-yg-status></p>
  <section class="your-guides" data-yg-box aria-labelledby="yg-title" hidden>
    <div class="yg-head">
      <h2 id="yg-title">Your guides</h2>
      <p class="muted">Kept in this browser only. Nothing is sent to us.</p>
    </div>
    <div class="yg-group" data-yg-saved-group hidden>
      <h3>Saved</h3>
      <ul class="yg-list" data-yg-saved></ul>
    </div>
    <div class="yg-group" data-yg-recent-group hidden>
      <div class="yg-group-head"><h3>Recently read</h3><button type="button" class="yg-clear" data-yg-clear>Clear</button></div>
      <p class="muted yg-note" data-yg-recent-note hidden>The guides you read recently are all in Saved.</p>
      <ul class="yg-list" data-yg-recent></ul>
    </div>
  </section>
</div>
<script src="{asset('saved.js')}" defer></script>"""


SAVE_ICON = ('<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M4 2.5h8v11l-4-2.8-4 2.8z" '
             'stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>')


def save_button(a: dict, color: str, where: str = "bar") -> str:
    """The Save button on a guide (static/saved.js), which also records the guide as recently read and
    where the reader got to. where="bar": in the sticky reading-level bar, in reach wherever the reader
    is, with the script tag. where="head": under the guide's title, shown on phones instead, where the
    bar has no room for it. Both are hidden until the script runs, so they never show where it can't work."""
    attrs = (f'data-guide-save data-guide="{e(a["slug"])}" data-name="{e(a["name"])}" data-cat="{e(a["category"])}" '
             f'data-color="{e(color)}" aria-pressed="false" title="Save this guide to Your guides" hidden')
    label = f'{SAVE_ICON}<span data-save-label>Save guide</span>'
    if where == "head":
        return f'<button type="button" class="chip guide-save guide-save-head" {attrs}>{label}</button>'
    return f"""<span class="muted guide-save-hint" data-guide-save-hint hidden>Find it under <a href="/articles/#your-guides">Your guides</a>.</span>
    <button type="button" class="chip guide-save guide-save-bar" {attrs}>{label}</button>
    <script src="{asset('saved.js')}" defer></script>"""


# ---------------------------------------------------------------- pages

# Mirrors lib/pages/meet_the_team_page.dart in the app; photos live in static/team/.
FOUNDERS = [
    ("hossam_zaki", "Hossam Zaki, MD", "Co-Founder", "Duke IR/DR"),
    ("faisal_al_qawasmi", "Faisal Al-Qawasmi, MD", "Co-Founder", "Mallinckrodt Institute of Radiology IR/DR"),
    ("layth_alkhani", "Layth Alkhani", "Co-Founder", "Northwestern University Feinberg School of Medicine"),
]
EDITORS = [
    ("osman_ahmed", "Osman Ahmed, MD", "FSIR FCIRSE", "JVI, University of Utah"),
    ("sun_ho_ahn", "Sun Ho Ahn, MD", "FSIR", "Brown University"),
    ("justin_mcwilliams", "Justin McWilliams, MD", "FSIR", "UCLA"),
    ("marwan_moussa", "Marwan Moussa, MD", "", "BIDMC"),
    ("stephanie_kim", "Stephanie Kim, MD, PhD", "", "Mallinckrodt Institute of Radiology"),
    ("matthew_ramsey", "Matthew Ramsey, MD", "", "Mayo Clinic Jacksonville"),
    ("michael_tanious", "Michael Tanious, MD", "", "UIHealth"),
    ("patrick_tran", "Patrick Tran, MD", "", "University of Chicago"),
]


def build_index(articles: list[dict]) -> str:
    def shot(name: str, alt: str, cls: str = "") -> str:
        """An iPhone frame around a real simulator screenshot (static/screens/)."""
        src = asset(f"screens/{name}.jpg")
        return (f'<div class="device {cls}"><img src="{src}" alt="{e(alt)}" '
                f'width="786" height="1704" loading="lazy" decoding="async"></div>')

    cards = "".join(article_card(a) for a in articles[:6])

    # Contributors across all articles, deduplicated, in first-seen order.
    contributors: dict[str, list[str]] = {}
    for a in articles:
        for name in authors_of(a["author"]):
            contributors.setdefault(name, []).append(a["name"])
    contrib_html = "".join(
        f"<li>{e(n)}<br><span>{e(', '.join(dict.fromkeys(arts)))}</span></li>" for n, arts in contributors.items()
    )

    def person(slug: str, name: str, role: str, where: str) -> str:
        return (f'<li class="person"><img src="/assets/team/{slug}.jpg" alt="{e(name)}" width="160" height="160" '
                f'loading="lazy" decoding="async"><strong>{e(name)}</strong>'
                f'{f"<span class=role>{e(role)}</span>" if role else ""}<span>{e(where)}</span></li>')

    founders_html = "".join(person(*p) for p in FOUNDERS)
    editors_html = "".join(person(*p) for p in EDITORS)

    n = len(articles)
    cats = len({a["category"] for a in articles})
    return (
        head(f"{SITE_NAME}: interventional radiology, step by step",
             "guidewIRe is an interventional radiology reference for medical students and residents: procedure guides at three levels of depth, equipment lists, calculators, and a procedure log.",
             "/", {"@type": "WebSite", "name": SITE_NAME, "url": f"{SITE_URL}{BASE}/",
                  "description": "Interventional radiology procedure guides for medical students and residents."})
        + f"""
<section class="hero">
  <div class="wrap hero-grid">
    <div>
      <h1 class="rise d1">Interventional radiology, <span class="accent">step by step.</span></h1>
      <p class="lede rise d2">guidewIRe is a pocket reference for IR. Procedure guides written at three levels of depth, the equipment you'll be handed, the calculators you'll need, and a log for every case you scrub.</p>
      <div class="hero-actions rise d3">
        <a class="btn btn-lg" href="/articles/">Read the {n} guides</a>
        <a class="btn btn-ghost btn-lg" href="/stepwise/">Try IR Stepwise</a>
      </div>
      <p class="hero-links rise d3"><a href="/calculators/">Calculators</a><a href="/supply-room/">Supply Room</a><a href="/guidelines/">Guidelines</a><a href="/reading/">Reading list</a></p>
      <div class="hero-signup rise d3"><p class="hero-signup-label">New guides and the weekly IR reading list, by email.</p>{signup_form("hero")}</div>
    </div>
    <div class="hero-device rise d2">{shot("procedures", "The IR Procedures list in the guidewIRe app").replace('loading="lazy"', 'loading="eager" fetchpriority="high"')}</div>
  </div>
</section>

<section class="block library-first" id="library">
  <div class="wrap">
    <div class="split-cta">
      <div class="section-head" style="margin:0">
        <p class="eyebrow">Free to read online</p>
        <h2>Start with the article library.</h2>
        <p>{n} procedure guides across {cats} organ systems, each at High Yield, Student and Clinician depth, with figures, videos and references.</p>
      </div>
      <a class="btn btn-ghost" href="/articles/">Browse all articles →</a>
    </div>
    {your_guides()}
    <div class="cards">{cards}</div>
  </div>
</section>

<section class="block" id="features">
  <div class="wrap">
    <div class="section-head center">
      <p class="eyebrow">Three reading levels</p>
      <h2>Read it the way you need it today.</h2>
      <p>Every guide is written three times. High Yield gets you through a pimp question, Student explains the why, and Clinician covers the decision points. One tap switches levels.</p>
    </div>
    <div data-level-root data-level-rotate="10000">
      <div class="segmented center-x" role="tablist" aria-label="Example section">
        <button type="button" role="tab" data-level-btn="technique" aria-selected="true">Technique</button>
        <button type="button" role="tab" data-level-btn="post" aria-selected="false">Post-procedure care</button>
      </div>
      <div class="trio" data-level="technique">
        <figure>{shot("tech-hy", "Genicular Artery Embolization technique at the High Yield level: 9 steps with an angiogram figure")}<figcaption><strong>High Yield · 9 steps</strong>Access, angiogram, embolize, close</figcaption></figure>
        <figure>{shot("tech-student", "Genicular Artery Embolization technique at the Student level: 19 steps")}<figcaption><strong>Student · 19 steps</strong>Sedation, sheath size, backup access</figcaption></figure>
        <figure>{shot("tech-clinician", "Genicular Artery Embolization technique at the Clinician level: 22 steps with access-strategy decision points")}<figcaption><strong>Clinician · 22 steps</strong>Access strategy and when to deviate</figcaption></figure>
      </div>
      <div class="trio" data-level="post" hidden>
        <figure>{shot("post-hy", "Genicular Artery Embolization post-procedural care at the High Yield level")}<figcaption><strong>High Yield</strong>Hemostasis, discharge, follow-up</figcaption></figure>
        <figure>{shot("post-student", "Genicular Artery Embolization post-procedural care at the Student level")}<figcaption><strong>Student</strong>Recovery and activity limits</figcaption></figure>
        <figure>{shot("post-clinician", "Genicular Artery Embolization post-procedural care at the Clinician level, with KOOS and WOMAC follow-up")}<figcaption><strong>Clinician</strong>What to watch for, outcome scores</figcaption></figure>
      </div>
    </div>
  </div>
</section>

<section class="block" id="stepwise">
  <div class="wrap">
    <div class="split-cta">
      <div class="section-head" style="margin:0">
        <p class="eyebrow">IR Stepwise</p>
        <h2>Scrub in before you scrub in.</h2>
        <p>Walk through a procedure one step at a time. Every step shows a simulated angiogram and where the C-arm sits, and the anatomy viewer lets you swing the gantry, replay the contrast run and tap any vessel to name it.</p>
      </div>
      <a class="btn" href="/stepwise/">Open IR Stepwise →</a>
    </div>
    <a class="wide-shot" href="/stepwise/"><img src="/assets/screens/stepwise.jpg" alt="IR Stepwise: a uterine artery embolization step beside its simulated angiogram and C-arm position" width="1600" height="1000" loading="lazy" decoding="async"></a>
    <div class="chips sw-procs">{"".join(f'<a class="chip" href="/stepwise/?proc={k}">{e(v[0])}</a>' for k, v in STEPWISE_PROCS.items())}</div>
  </div>
</section>

<section class="block">
  <div class="wrap showcase">
    <div class="showcase-text">
      <p class="eyebrow">Supply Room</p>
      <h2>Know the wire before it's handed to you.</h2>
      <p>Wires, catheters, sheaths, balloons, embolics, and thrombectomy devices, organized the way an IR supply room is. Learn what each one is for, so the names called out mid-case make sense.</p>
      <p><a class="btn btn-ghost" href="/supply-room/">Browse the Supply Room →</a></p>
    </div>
    {shot("supplies", "The Supply Room screen, with categories for wires, catheters, balloons, sheaths, needles, drains, embolics, and thrombectomy devices")}
  </div>
</section>

<section class="block">
  <div class="wrap showcase flip">
    <div class="showcase-text">
      <p class="eyebrow">Calculators</p>
      <h2>Scores in seconds, grouped by system.</h2>
      <p>MELD, Child-Pugh, BCLC, Milan, and more, sorted by organ system. Pick several at once and guidewIRe asks for each lab value only once, showing which scores use it.</p>
      <p><a class="btn btn-ghost" href="/calculators/">Open the calculators →</a></p>
    </div>
    {shot("calculators", "The Calculators screen with MELD and Child-Pugh selected and shared lab inputs")}
  </div>
</section>

<section class="block">
  <div class="wrap showcase">
    <div class="showcase-text">
      <p class="eyebrow">Case log</p>
      <h2>Every case you scrub, in one place.</h2>
      <p>Log procedures and consults with your role and date. Your home screen maps your experience across organ systems, so you can see where your training is deep and where it's thin.</p>
    </div>
    <div class="duo">{shot("home", "The Home screen showing logged cases mapped across organ systems")}{shot("logs", "The Logs screen with a procedure breakdown and logged cases")}</div>
  </div>
</section>

<section class="block">
  <div class="wrap">
    <div class="section-head">
      <p class="eyebrow">Contributors</p>
      <h2>Written by trainees. Reviewed by IR faculty.</h2>
    </div>
    <ul class="authors">{contrib_html}</ul>
    <a class="contribute-link" href="/contribute/?from=home-contributors#topics">Want to write a guide? See the open topics →</a>
  </div>
</section>

<section class="block" id="team">
  <div class="wrap">
    <div class="section-head center">
      <p class="eyebrow">Founders</p>
      <h2>Built by people who needed it.</h2>
    </div>
    <ul class="people founders">{founders_html}</ul>
  </div>
</section>

<section class="block" id="editors">
  <div class="wrap">
    <div class="section-head center">
      <p class="eyebrow">Editorial Review Board</p>
      <h2>Reviewed by IR faculty.</h2>
    </div>
    <ul class="people editors">{editors_html}</ul>
    <p style="text-align:center"><a class="contribute-link" href="/contribute/?from=home-editors">Interested in reviewing? →</a></p>
  </div>
</section>

<section class="block">
  <div class="wrap">
    <div class="closing">
      <h2>Get updates.</h2>
      {signup_form("footer", form_id="signup-footer")}
    </div>
  </div>
</section>
"""
        + FOOT
    )


def build_library(articles: list[dict]) -> str:
    cats = sorted({a["category"] for a in articles}, key=category_rank)
    chips = '<button class="chip" type="button" data-cat-chip="all" aria-pressed="true">All</button>' + "".join(
        f'<button class="chip" type="button" data-cat-chip="{e(c)}" aria-pressed="false">{e(c)}</button>' for c in cats
    )
    cards = "".join(article_card(a, findable=True) for a in articles)
    return (
        head(f"Articles · {SITE_NAME}",
             "Free interventional radiology procedure guides for medical students and residents, at High Yield, Student, and Clinician depth.",
             "/articles/")
        + f"""
<div class="wrap">
  <div class="page-head">
    <p class="eyebrow">Article library</p>
    <h1>Procedure guides</h1>
    <p class="lede">{len(articles)} interventional radiology procedures, each written at three levels of depth. The same content as the app, free to read here.</p>
  </div>
  {your_guides(prune=True)}
  <div class="toolbar">
    <input class="search" type="search" placeholder="Search procedures or conditions, like fibroids or ascites" aria-label="Search guides by procedure or condition" data-article-search>
  </div>
  <div class="chips" style="margin-bottom:28px">{chips}</div>
  <div class="cards">{cards}</div>
  <p class="empty" data-article-empty hidden>No procedures match that search yet.</p>
  <div class="closing" style="margin-top:72px">
    <h2>Want new guides as they're published?</h2>
    {signup_form("library", form_id="signup")}
  </div>
</div>
"""
        + FOOT
    )


def stepwise_callout(slug: str) -> str:
    proc = STEPWISE_FOR.get(slug)
    if not proc:
        return ""
    name = STEPWISE_PROCS[proc][0]
    return f"""<a class="stepwise-cta" href="/stepwise/?proc={proc}">
      <span class="sw-badge" aria-hidden="true">IR</span>
      <span><strong>Step through it in IR Stepwise</strong>
      <span class="muted">An interactive walkthrough of {e(name)}, with simulated angiograms and C-arm positioning.</span></span>
      <span class="sw-arrow" aria-hidden="true">→</span>
    </a>"""


DOI_LINK = '<a href="https://doi.org/{q}" rel="noopener" target="_blank">doi:{t}</a>'


def render_reference(pub: str, doi) -> str:
    """A citation as HTML. If the text already prints its DOI ("doi: 10.x", "https://doi.org/10.x",
    "doi:https://doi.org/10.x"), that spot becomes the link; otherwise the link is added at the end.
    The app needs the DOI in the text to make it tappable, so the data keeps it."""
    doi = (doi or "").strip().rstrip(".")
    if not doi:
        return e(pub)
    link = DOI_LINK.format(q=e(doi), t=e(doi))
    m = re.search(r"(?:doi:\s*)?(?:https?://(?:dx\.)?doi\.org/)?" + re.escape(doi), pub, re.I)
    if m:
        return e(pub[:m.start()]) + link + e(pub[m.end():])
    return f"{e(pub)} {link}"


def peri_callout(name: str) -> str:
    """Link from a guide to its bleeding risk, blood thinner and antibiotic guidance."""
    ids = PERI["guides"].get(name) or []
    procs = {p["id"]: p for p in PERI["procedures"]}
    links = [procs[i] for i in ids if i in procs and procs[i]["bleeding"].get("verified")]
    if not links:
        return ""
    items = "".join(f'<li><a href="/guidelines/?p={e(p["id"])}">{e(p["name"])}</a></li>' for p in links)
    return f"""<aside class="peri-cta">
      <strong>Guidelines</strong>
      <span class="muted">Bleeding risk, blood thinner holds and antibiotic prophylaxis from the SIR and CIRSE guidelines.</span>
      <ul>{items}</ul>
    </aside>"""


def rehearse_bar(slug: str) -> str:
    """'Rehearse the steps' above a guide's Technique steps (static/rehearse.js): cover the steps,
    recall each one, reveal it and mark whether you had it. Hidden until the script runs, and
    for a reading level with fewer than two steps."""
    return f"""<div class="rehearse" data-rehearse data-guide="{e(slug)}" hidden>
      <p class="rh-status muted" data-rh-status role="status" aria-live="polite" tabindex="-1"></p>
      <p class="rh-say" data-rh-say aria-live="polite"></p>
      <div class="rh-actions" data-rh-idle>
        <button type="button" class="chip rh-primary" data-rh-start>Rehearse the steps</button>
        <button type="button" class="chip" data-rh-missed hidden>Practice the missed steps</button>
      </div>
      <div class="rh-actions" data-rh-live hidden>
        <button type="button" class="chip rh-primary" data-rh-next>Show next step</button>
        <button type="button" class="chip" data-rh-stop>Stop and show all</button>
      </div>
    </div>"""


FIG_MENTION = re.compile(r"\((?:[Ss]ee )?[Ff]ig(?:ure)?s?\.?\s*(\d+(?:\s*(?:,|&|and)\s*\d+)*)\)")


def link_figures(html_text: str, thumbs: dict) -> str:
    """Turn '(Figure 2)' and '(See Figure 1 & 2)' in the text into chips that open the figure."""
    def chip(n: int) -> str:
        img = f'<img src="{e(thumbs[n])}" alt="" loading="lazy" referrerpolicy="no-referrer">' if thumbs[n] else ""
        return f'<a class="fig-ref" href="#figure-{n}" data-fig="{n}">{img}Figure {n}</a>'

    def sub(m: re.Match) -> str:
        nums = [int(x) for x in re.findall(r"\d+", m.group(1))]
        if not all(n in thumbs for n in nums):
            return m.group(0)
        return " ".join(chip(n) for n in nums)

    return "".join(part if part.startswith("<") else FIG_MENTION.sub(sub, part)
                   for part in re.split(r"(<[^>]+>)", html_text))


def build_article(a: dict, figure_files: dict) -> str:
    color = cat_color(a["category"])
    authors = authors_of(a["author"])
    toc_items = [("overview", "Overview"), ("workup", "Pre-procedural workup"), ("equipment", "Equipment"),
                 ("technique", "Technique"), ("post", "Post-procedural care")]
    if a.get("figures"):
        toc_items.append(("figures", "Figures"))
    clips = [v for v in a.get("videos", []) if isinstance(v, dict) and v.get("url")]
    overviews = "".join(overview_video(v) for v in clips if drive_id(v["url"]))
    clips = [v for v in clips if not drive_id(v["url"])]
    if clips:
        toc_items.append(("videos", "Videos"))
    toc_items.append(("references", "References"))
    toc = "".join(f'<a href="#{i}">{t}</a>' for i, t in toc_items)
    toc_menu = ('<details class="toc-menu"><summary aria-label="Jump to section"><span class="toc-menu-icon"></span></summary>'
                f'<nav class="toc-menu-panel" aria-label="Sections">{toc}</nav></details>')

    def by_level(fn) -> str:
        return "".join(
            f'<div data-level="{k}"{"" if k == "student" else " hidden"}>{fn(a.get(k) or {})}</div>'
            for k, _, _ in LEVELS
        )

    overview = by_level(lambda L: render_paragraphs(L.get("description", ""), headings=True)
                        + '<h3 class="ind">Indications</h3>' + render_list(L.get("indications", []))
                        + '<h3 class="contra">Contraindications</h3>' + render_list(L.get("contraindications", [])))
    workup = by_level(lambda L: render_list(L.get("prepNotes", [])))
    technique = by_level(lambda L: render_list(L.get("steps", []), "steps", ordered=True))
    post = by_level(lambda L: render_list(L.get("postProceduralCare", []))
                    + "<h3>Complications</h3>" + render_list(L.get("complications", [])))
    equipment = (
        link_devices('<ul class="equip">' + "".join(render_item(str(x)) for x in a.get("equipment", [])) + "</ul>")
        if a.get("equipment") else '<p class="muted">Not specified.</p>'
    )

    figures, thumbs = "", {}  # thumbs: figure number -> small image for the "(Figure n)" chips in the text
    for i, f in enumerate(a.get("figures", []), 1):
        src = figure_files.get(i) or drive_image(f.get("url", ""))
        cap = f.get("caption", "")
        alt = e(plain(cap, 120))
        if src and src.endswith(".mp4"):
            poster = figure_files.get(f"{i}-poster", "")
            thumbs[i] = poster
            media = (f'<video src="{e(src)}" poster="{e(poster)}" autoplay muted loop playsinline preload="metadata" '
                     f'aria-label="{alt}"></video>')
        elif src:
            thumbs[i] = src
            media = f'<img src="{e(src)}" alt="{alt}" loading="lazy" decoding="async" referrerpolicy="no-referrer">'
        if src:
            figures += (f'<figure class="figure" id="figure-{i}"><button type="button" class="figure-media" data-fig="{i}" '
                        f'aria-label="Enlarge figure {i}">{media}</button>'
                        f'<figcaption><strong>Figure {i}.</strong> {e(cap)}</figcaption></figure>')
        elif f.get("url"):
            thumbs[i] = ""
            figures += f'<figure class="figure" id="figure-{i}"><figcaption><strong>Figure {i}.</strong> {e(cap)} <a href="{e(f["url"])}" rel="noopener" target="_blank">View figure</a></figcaption></figure>'

    videos = ""
    for v in clips:
        vid = youtube_id(v.get("url", ""))
        if vid:
            label = v.get("title") or "Procedure video"
            videos += (f'<figure class="video-item"><div class="video"><iframe src="https://www.youtube-nocookie.com/embed/{vid}" '
                       f'title="{e(label)}" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></div>'
                       + (f'<figcaption><strong>{e(v["title"])}</strong>{(" · " + e(v["channel"])) if v.get("channel") else ""}</figcaption>' if v.get("title") else "")
                       + '</figure>')
        elif v.get("url"):
            videos += f'<p><a href="{e(v["url"])}" rel="noopener" target="_blank">{e(v.get("title") or v["url"])}</a></p>'

    refs = ""
    for ri, r in enumerate(a.get("references", []), 1):
        refs += f'<li id="ref-{ri}">{render_reference(r.get("pub", ""), r.get("doi"))}</li>'

    level_btns = "".join(
        f'<button type="button" role="tab" data-level-btn="{k}" aria-selected="{"true" if k == "student" else "false"}">{label}</button>'
        for k, label, _ in LEVELS
    )

    sections = f"""
<section id="overview"><h2>Overview</h2>{overviews}{overview}</section>
<section id="workup"><h2>Pre-procedural workup</h2>{workup}</section>
<section id="equipment"><h2>Equipment</h2>{equipment}</section>
<section id="technique"><h2>Technique</h2>{rehearse_bar(a["slug"])}{technique}</section>
<section id="post"><h2>Post-procedural care</h2>{post}</section>
{f'<section id="figures"><h2>Figures</h2><div class="figure-grid">{figures}</div></section>' if figures else ''}
{f'<section id="videos"><h2>Videos</h2><div class="video-grid">{videos}</div></section>' if videos else ''}
<section id="references"><h2>References</h2><ol class="refs">{refs}</ol></section>
<!--/BODY-->
<div class="article-cta">
  <h3>Take this guide into the hospital.</h3>
  <p class="muted" style="margin:6px 0 0">guidewIRe puts every procedure, the Supply Room, calculators, and your case log on your phone.</p>
  {signup_form("article:" + a['slug'], form_id="signup")}
</div>
<p class="muted" style="margin-top:32px">Spot something to improve? <a href="/contribute/?from=article:{e(a['slug'])}" data-edit-open="end">Suggest an edit</a>. Want to write the next guide? <a href="/contribute/?from=article:{e(a['slug'])}#topics">See the open topics →</a></p>
<p class="disclaimer">For educational purposes only. Not a substitute for clinical judgment or institutional protocols.</p>
"""
    # Link [n] and "Reference n" in the body (not inside the reference list itself) to #ref-n.
    body, rest = sections.split('<section id="references">', 1)
    body = link_figures(body, thumbs)
    sections = link_citations(body, a.get("references", []), a["slug"]) + '<section id="references">' + rest

    return (
        head(f"{a['name']} · {SITE_NAME}", plain(a["hy"].get("description", ""), 160), f"/articles/{a['slug']}/", {
            "@type": "MedicalWebPage",
            "name": a["name"],
            "headline": a["name"],
            "description": plain(a["hy"].get("description", ""), 300),
            "url": f"{SITE_URL}{BASE}/articles/{a['slug']}/",
            "about": {"@type": "MedicalProcedure", "name": a["name"]},
            "audience": {"@type": "MedicalAudience", "audienceType": "Medical students and residents"},
            "author": [{"@type": "Person", "name": n} for n in authors],
            "publisher": {"@type": "Organization", "name": SITE_NAME, "url": SITE_URL,
                          "logo": f"{SITE_URL}{BASE}/assets/app-icon.png"},
            "inLanguage": "en",
            "citation": [plain(r.get("pub", ""), 300) for r in a.get("references", [])][:50],
        })
        + f"""
<div data-level-root data-level-remember>
<div class="wrap">
  <div class="article-head" style="--c:{color}">
    <div class="crumbs"><a href="/articles/">Articles</a> / {e(a['category'])}</div>
    <div class="article-title">
      {icon_tile(a, color, large=True)}
      <div><div class="tag">{e(a['category'])}</div><h1 style="font-size:clamp(32px,4.4vw,48px)">{e(a['name'])}</h1></div>
    </div>
    <p class="byline">By {byline(authors)}</p>
    {prep_callout(a['slug'])}
    {stepwise_callout(a['slug'])}
    {peri_callout(a['name'])}
    {save_button(a, color, "head")}
  </div>
</div>
<div class="level-bar">
  <div class="wrap" style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">
    <div class="segmented" role="tablist" aria-label="Reading level">{level_btns}</div>
    <span class="muted level-hint">Switch depth anytime. Your choice is remembered.</span>
    {save_button(a, color)}
    {toc_menu}
  </div>
</div>
<div class="wrap article-grid">
  <nav class="toc" aria-label="On this page">{toc}</nav>
  <article class="prose">{sections}</article>
</div>
</div>
<script src="{asset('rehearse.js')}" defer></script>
"""
        + FOOT
    )


def build_stepwise() -> str:
    """Wrap IR Stepwise's page body in the guidewIRe header, with versioned assets."""
    src = (STEPWISE / "index.html").read_text(encoding="utf-8")
    body = re.search(r"<!--PAGE-->(.*?)<!--/PAGE-->", src, re.S).group(1)

    def ver(rel: str) -> str:
        return hashlib.sha1((STEPWISE / rel).read_bytes()).hexdigest()[:8]

    scripts = []
    for src_url in re.findall(r'<script src="([^"]+)"></script>', src):
        if src_url.startswith(("http://", "https://")):
            scripts.append(f'<script src="{src_url}"></script>')
        else:
            scripts.append(f'<script src="/stepwise/{src_url}?v={ver(src_url)}"></script>')

    desc = ("IR Stepwise: interactive interventional radiology walkthroughs with simulated "
            "angiograms and C-arm positioning, from guidewIRe.")
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>IR Stepwise · guidewIRe</title>
<meta name="description" content="{e(desc)}">
<meta property="og:title" content="IR Stepwise · guidewIRe">
<meta property="og:description" content="{e(desc)}">
<meta name="theme-color" content="#000000">
<link rel="icon" type="image/png" href="/assets/app-icon.png">
<link rel="apple-touch-icon" href="/assets/app-icon.png">
<link rel="stylesheet" href="/stepwise/css/app.css?v={ver('css/app.css')}">
{analytics_tag()}</head>
<body>
{site_header("/stepwise/")}{body.strip()}

{chr(10).join(scripts)}
<script src="{asset('match.js')}" defer></script>
<script src="{asset('search.js')}" defer></script>
</body>
</html>
"""


# ---------------------------------------------------------------- supply room

# Names in an article's equipment list that point to a Supply Room page, besides each item's own name.
DEVICE_TERMS = {
    "Micropuncture": "micropuncture_kit", "micropuncture": "micropuncture_kit", "Cobra": "cobra", "Rosen": "rosen",
    "Bentson": "bentson", "Glidewire": "glidewire", "Progreat": "progreat", "Renegade": "renegade", "Direxion": "direxion",
    "Simmons 1": "simmons_1", "Simmons 2": "simmons_2", "Simmons 3": "simmons_3", "SOS Omni": "sos_omni",
    "Embosphere": "embospheres", "PVA": "pva", "Gelfoam": "gelfoam", "AngioJet": "angiojet", "Indigo": "indigo",
    "Lightning": "indigo", "CAT 16": "indigo", "CAT 12": "indigo", "FlowTriever": "flowtriever", "Fogarty": "fogarty",
    "Viabahn": "viabahn", "Fluency": "covered_stent", "Roadrunner": "roadrunner", "pigtail catheter": "pigtail",
    "Pigtail catheter": "pigtail", "Dawson-Mueller": "pigtail_drain", "snare": "snare", "Snare": "snare",
    "peel-away sheath": "peel_away", "Peel-away sheath": "peel_away",
}
SUPPLY_NAMES: list[tuple[str, str]] = []  # (term, id), longest first; filled in main() once the Supply Room is read


def set_supply_names(items: list[dict]) -> None:
    ids = {it["_id"] for it in items}
    generic = {"advance", "stride", "pilot", "ultrasound", "angiography", "fluoro_basics", "flow_stasis"}
    terms = {it["name"]: it["_id"] for it in items if it["_id"] not in generic and it.get("name")}
    terms.update({t: i for t, i in DEVICE_TERMS.items() if i in ids})
    SUPPLY_NAMES[:] = sorted(terms.items(), key=lambda kv: -len(kv[0]))


def link_devices(html_text: str) -> str:
    """Link device names in rendered text (outside tags and links) to their Supply Room page."""
    if not SUPPLY_NAMES:
        return html_text
    pat = re.compile(r"(?<![\w-])(" + "|".join(re.escape(e(t)) for t, _ in SUPPLY_NAMES) + r")(?![\w-])")
    ids = {e(t): i for t, i in SUPPLY_NAMES}
    out, in_link = [], False
    for part in re.split(r"(<[^>]+>)", html_text):
        if part.startswith("<"):
            in_link = True if re.match(r"<a[\s>]", part) else False if part.startswith("</a") else in_link
            out.append(part)
        else:
            out.append(part if in_link else pat.sub(
                lambda m: f'<a class="device-link" href="/supply-room/{ids[m.group(1)]}/">{m.group(1)}</a>', part))
    return "".join(out)


def supply_slug(cat: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", cat.lower()).strip("-")


def supply_icon(cat: str, large: bool = False) -> str:
    fname = dict(SUPPLY_CATEGORIES).get(cat)
    svg = SUPPLY_ICONS / f"{fname}.svg" if fname else None
    url = (_versioned(f"/assets/supply/{fname}.svg", svg) if svg and svg.exists()
           else _versioned("/assets/medkit.svg", STATIC / "medkit.svg"))
    cls = "cat-icon lg" if large else "cat-icon"
    return f'<span class="{cls}" style="--c:var(--teal);--icon:url(\'{e(url)}\')" aria-hidden="true"><span></span></span>'


def supply_groups(items: list[dict]) -> list[tuple[str, list[dict]]]:
    by = {}
    for it in items:
        by.setdefault(it.get("category") or "Other", []).append(it)
    order = [c for c, _ in SUPPLY_CATEGORIES if c in by] + sorted(c for c in by if c not in dict(SUPPLY_CATEGORIES))
    return [(c, sorted(by[c], key=lambda x: (x.get("subcategory") or "", x.get("sortOrder", 0), x.get("name", "")))) for c in order]


def supply_photo(it: dict) -> dict | None:
    photo = SUPPLY_PHOTO_SOURCES.get(it.get("_id", ""))
    return photo if photo and (SUPPLY_PHOTOS / photo["image"]).exists() else None


def supply_photo_url(photo: dict) -> str:
    return _versioned(f"/assets/supply-photos/{photo['image']}", SUPPLY_PHOTOS / photo["image"])


def supply_card(it: dict) -> str:
    spec = " · ".join(x for x in [it.get("manufacturer"), ", ".join(it.get("sizes", [])[:4])] if x)
    search = " ".join([it.get("name", ""), it.get("subtitle", ""), it.get("subcategory", ""), it.get("manufacturer", "") or "",
                       it.get("brandName", "") or "", *it.get("alternateNames", []), *it.get("tags", [])]).lower()
    photo = supply_photo(it)
    img = (f'<div class="supply-photo"><img src="{e(supply_photo_url(photo))}" alt="" loading="lazy" decoding="async"></div>'
           if photo else "")
    return f"""<a class="card supply-card" href="/supply-room/{e(it['_id'])}/" data-article-card data-cat="{e(it.get('category', ''))}" data-search="{e(search)}">
  {img}<span class="tag" style="--c:var(--teal)">{e(it.get('subcategory', ''))}</span>
  <h3>{e(it.get('name', ''))}</h3>
  <p>{e(it.get('subtitle') or plain(it.get('description', ''), 120))}</p>
  <div class="card-meta">{e(spec)}</div>
</a>"""


def build_supply_index(items: list[dict]) -> str:
    groups = supply_groups(items)
    chips = '<button class="chip" type="button" data-cat-chip="all" aria-pressed="true">All</button>' + "".join(
        f'<button class="chip" type="button" data-cat-chip="{e(c)}" aria-pressed="false">{e(c)}</button>' for c, _ in groups)
    tiles = "".join(f'<a class="supply-tile" href="#{supply_slug(c)}">{supply_icon(c)}<span><strong>{e(c)}</strong>'
                    f'<small>{len(its)} items</small></span></a>' for c, its in groups)
    sections = "".join(f"""<section class="supply-group" id="{supply_slug(c)}" data-supply-group>
  <h2>{supply_icon(c)}{e(c)}</h2>
  <div class="cards">{''.join(supply_card(it) for it in its)}</div>
</section>""" for c, its in groups)
    return (head(f"Supply Room · {SITE_NAME}",
                 "The IR supply room explained: wires, catheters, sheaths, balloons, embolics and more, with sizes, uses and clinical pearls.",
                 "/supply-room/")
            + f"""
<div class="wrap">
  <div class="page-head">
    <p class="eyebrow">Supply Room</p>
    <h1>Know the device before it's handed to you</h1>
    <p class="lede">{len(items)} devices across {len(groups)} categories, organized the way an IR supply room is: what each one is, the sizes it comes in, and the pearls that matter mid-case.</p>
  </div>
  {quiz_promo(items)}
  <div class="supply-tiles">{tiles}</div>
  <div class="toolbar">
    <input class="search" type="search" placeholder="Search devices, brands, sizes" aria-label="Search the Supply Room" data-article-search>
  </div>
  <div class="chips" style="margin-bottom:28px">{chips}</div>
  {sections}
  <p class="empty" data-article-empty hidden>No devices match that search.</p>
  <p class="disclaimer" style="margin-top:48px">Educational reference. Product names and trademarks belong to their manufacturers; always follow the device's instructions for use. Device images belong to their manufacturers; each device's page credits and links to the image's source.</p>
</div>
""" + FOOT)


def quiz_promo(items: list[dict]) -> str:
    """The way into Name that device from the Supply Room page (none if the quiz isn't built)."""
    n = quiz_count(items)
    if n < 4:
        return ""
    return f"""<a class="pe-promo quiz-promo" href="/supply-room/{QUIZ_PATH}/">
    <span class="pe-promo-mark" aria-hidden="true">?</span>
    <span class="pe-promo-text"><b>Name that device <em>New</em></b><span>A photo quiz on {n} devices: name each one, then pick the description that fits.</span></span>
    <span class="pe-promo-go" aria-hidden="true">→</span>
  </a>"""


def build_supply_item(it: dict, items: list[dict]) -> str:
    specs = [("Manufacturer", it.get("manufacturer")), ("Also made by", it.get("altManufacturers")),
             ("Brand", it.get("brandName")), ("Model", it.get("modelNumber")), ("Sizes", it.get("sizes")),
             ("Lengths", it.get("lengths")), ("Diameters", it.get("diameters")), ("Material", it.get("material")),
             ("Coating", it.get("coating")), ("Tip", it.get("tipConfiguration")), ("Also called", it.get("alternateNames"))]
    rows = "".join(f"<div><dt>{k}</dt><dd>{e(', '.join(v) if isinstance(v, list) else str(v))}</dd></div>" for k, v in specs if v)
    lists = [("indications", "Indications"), ("contraindications", "Contraindications"), ("compatibleWith", "Compatible with"),
             ("clinicalPearls", "Clinical pearls"), ("techniqueTips", "Technique tips"), ("warnings", "Warnings"), ("notes", "Notes")]
    blocks = "".join(f'<section><h2>{label}</h2>{render_list(it.get(key, []))}</section>' for key, label in lists if it.get(key))
    cat = it.get("category", "")
    related = [x for x in items if x.get("category") == cat and x["_id"] != it["_id"]][:6]
    rel = "".join(supply_card(x) for x in related)
    photo = supply_photo(it)
    figure = (f"""<figure class="supply-figure">
    <div class="supply-photo lg"><img src="{e(supply_photo_url(photo))}" alt="{e(it.get('name', ''))}" decoding="async"></div>
    <figcaption>Image: {e(photo['credit'])} · <a href="{e(photo['sourceUrl'])}" rel="noopener nofollow" target="_blank">{e(photo['sourceSite'])}</a></figcaption>
  </figure>""" if photo else "")
    return (head(f"{it.get('name', '')} · Supply Room · {SITE_NAME}", plain(it.get("description", "") or it.get("subtitle", ""), 160),
                 "/supply-room/")
            + f"""
<div class="wrap">
  <div class="article-head">
    <div class="crumbs"><a href="/supply-room/">Supply Room</a> / <a href="/supply-room/#{supply_slug(cat)}">{e(cat)}</a></div>
    <div class="article-title">
      {supply_icon(cat, large=True)}
      <div><div class="tag" style="--c:var(--teal)">{e(it.get('subcategory', ''))}</div><h1 style="font-size:clamp(30px,4.2vw,46px)">{e(it.get('name', ''))}</h1></div>
    </div>
    {f'<p class="lede">{e(it.get("subtitle"))}</p>' if it.get("subtitle") else ''}
  </div>
  {figure}
  <article class="prose supply-prose">
    {f'<section><h2>Overview</h2>{render_paragraphs(it.get("description", ""))}</section>' if it.get("description") else ''}
    {f'<section><h2>Specs</h2><dl class="specs-list">{rows}</dl></section>' if rows else ''}
    {blocks}
    <p class="disclaimer">Educational reference. Product names and trademarks belong to their manufacturers; always follow the device's instructions for use.</p>
  </article>
  {f'<section class="block" style="padding-top:40px"><h2 style="margin-bottom:24px">More {e(cat.lower())}</h2><div class="cards">{rel}</div></section>' if rel else ''}
</div>
""" + FOOT)


# ---------------------------------------------------------------- Name that device (Supply Room quiz)

# Imaging holds ultrasound, fluoroscopy and flow concepts, not devices someone hands you.
QUIZ_SKIP_CATEGORIES = {"Imaging"}
QUIZ_PATH = "quiz"  # /supply-room/quiz/; main() checks no Supply Room item uses this id

# Devices the quiz never asks about. They stay in as other devices' wrong choices.
QUIZ_DONT_ASK = {
    # The photo shows the device's name, or its short name.
    "headhunter", "mikaelsson", "mpa", "rim", "simmons_1", "simmons_2", "simmons_3",        # catheters
    "picc",                                                                                 # lines (hub reads PowerPICC)
    "lava", "obsidio", "onyx", "sakura_beads",                                              # embolics
    "angiojet", "indigo",                                                                   # thrombectomy
    "angioseal", "flow_stasis", "perclose", "starclose",                                    # closure
    # Its photo is the SOS Omni's, which is asked; one picture can't have two right names.
    "sos",
    # Its Supply Room text says "Moveable core design", which Medtronic's Wholey page doesn't mention.
    # Take it off this list once someone has checked it.
    "wholey",
}

# Wrong choices that would also be right. These lists only ever take a wrong choice away: they
# never change an answer or add text. Ids are Supply Room ids; one that doesn't exist is ignored.

# Devices whose description ("use" in the quiz data) is too general to be wrong for a neighbor ("Versatile all-purpose wire",
# "Workhorse PTA balloon", "Calcified lesions"). It can be the answer, never a wrong choice.
QUIZ_GENERAL_USE = {
    "bmw", "glidewire_advantage", "magic_torque", "roadrunner", "v18_control",              # wires
    "cobra", "headhunter", "mikaelsson", "mpa", "rim", "sos_omni",                          # catheters
    "advance", "charger", "conquest", "cutting_balloon", "mustang", "powerflex", "sterling",  # balloons
    "long_sheath", "micropuncture_kit", "standard_sheath", "valve_controlled",              # sheaths
    "pigtail_drain", "lava", "pushable_coils",                                              # drains, embolics
    "clottriever", "flowtriever", "indigo",                                                 # thrombectomy
    "balloon_expandable", "covered_stent", "self_expanding_peripheral",                     # stents
    "rosch_uchida", "tips_stent",  # TIPS: balloons, sheaths, needles and bare stents are all used in one
}
# Devices whose descriptions are true of each other.
QUIZ_SAME_USE = [
    {"amplatz_extra_stiff", "amplatz_super_stiff", "lunderquist", "rosen", "bentson", "glidewire_advantage"},
    {"glidewire", "roadrunner", "astato", "bmw", "fielder", "nitrex", "pilot", "runthrough", "sv5", "v18_control"},
    {"glidewire_advantage", "astato", "fielder", "nitrex", "pilot"},
    {"glidewire", "rosen", "wholey"},
    {"cobra", "headhunter", "mikaelsson", "mpa", "rim", "simmons_1", "simmons_2", "simmons_3", "sos", "sos_omni"},
    {"omni_flush", "pigtail", "simmons_1", "simmons_2", "simmons_3", "sos"},
    {"large_bore", "long_sheath", "valve_controlled"},
    {"peel_away", "large_bore"},
    {"peel_away", "picc", "temp_dialysis", "tunneled_cvc"},
    {"chiba", "micropuncture_kit"},
    {"pigtail_drain", "nephrostomy", "biliary_drain"},
    {"abscess_drain", "nephrostomy"},
    {"embospheres", "sakura_beads"},
    {"embospheres", "obsidio"},
    {"biliary_drain", "balloon_expandable", "bare_metal_stent", "covered_stent", "self_expanding_peripheral", "viabahn"},
    {"biliary_drain", "chiba"},
    {"balloon_expandable", "bare_metal_stent", "self_expanding_peripheral", "tips_stent"},
    {"covered_stent", "rosch_uchida", "tips_stent", "viabahn"},
    {"dcb", "self_expanding_peripheral", "balloon_expandable"},  # the pictured self-expanding stent, Zilver PTX, is drug-coated; some balloon-expandable ones are too
    {"bmw", "runthrough", "bentson", "rosen", "magic_torque"},  # all described as workhorse wires
    {"glidewire", "magic_torque"},  # Magic Torque has a hydrophilic coating too
    {"fogarty", "snare"},
    {"flow_stasis", "perclose"},
]
# Devices whose names fit each other's photo: a kind of device and an example of it, or two kinds
# the photo can't tell apart.
QUIZ_SAME_NAME = [
    {"balloon_expandable", "bare_metal_stent", "self_expanding_peripheral"},
    {"balloon_expandable", "covered_stent"},
    {"covered_stent", "self_expanding_peripheral", "tips_stent", "viabahn"},
    {"large_bore", "long_sheath", "standard_sheath", "valve_controlled"},
    {"long_sheath", "steerable_sheath"},
    {"large_bore", "peel_away"},
    {"peel_away", "standard_sheath"},  # a peel-away is an introducer sheath too
    {"abscess_drain", "biliary_drain", "nephrostomy", "pigtail_drain"},
    {"detachable_coils", "pushable_coils"},
    {"simmons_1", "simmons_2", "simmons_3", "sos", "sos_omni"},
]


def quiz_overlaps(sid: str, groups: list[set]) -> set:
    """The other ids that share a group with this one."""
    return {x for g in groups if sid in g for x in g} - {sid}


def quiz_text(t, n: int = 160) -> str:
    """A list entry or subtitle as one plain line: no Markdown marks, citation numbers or trailing colon."""
    t = re.sub(r"\[\d+(?:[,–-]\s*\d+)*\]", "", str(t or ""))
    t = re.sub(r"[*_`]+", "", t)
    return plain(t, n).strip().rstrip(":").strip()


def quiz_use(it: dict) -> str:
    """One line describing the device, for "Which description fits?": its subtitle, else its first indication,
    else its description's first sentence. A maker's name before a bullet ("CrannMed • Resorbable alginate")
    is dropped: it would name the product."""
    subtitle = quiz_text(str(it.get("subtitle") or "").split(" • ", 1)[-1], 140)
    if subtitle:
        return subtitle
    first = next((quiz_text(x, 140) for x in it.get("indications", []) if quiz_text(x, 140)), "")
    if first:
        return first
    sentence = re.split(r"(?<=[.!?])\s", quiz_text(it.get("description"), 1000), maxsplit=1)[0]
    return quiz_text(sentence, 140)


def quiz_items(items: list[dict]) -> list[dict]:
    """The devices in the quiz: every active item with a photo and a line describing it. Those with
    "ask" false (QUIZ_DONT_ASK) are only ever wrong choices for the others."""
    out, indications = [], {}
    for it in items:
        photo = supply_photo(it)
        if not photo or (it.get("category") or "Other") in QUIZ_SKIP_CATEGORIES or not quiz_use(it):
            continue
        out.append({
            "id": it["_id"], "ask": it["_id"] not in QUIZ_DONT_ASK, "name": quiz_text(it.get("name"), 80), "cat": it.get("category") or "Other",
            "sub": quiz_text(it.get("subcategory"), 60), "use": quiz_use(it),
            "about": quiz_text(it.get("subtitle"), 160),
            "pearl": next((quiz_text(x, 220) for x in it.get("clinicalPearls", []) if quiz_text(x, 220)), ""),
            "img": BASE + supply_photo_url(photo), "url": f"{BASE}/supply-room/{it['_id']}/",
            "credit": photo["credit"], "site": photo["sourceSite"], "src": photo["sourceUrl"],
        })
        indications[it["_id"]] = {quiz_text(x, 400).lower() for x in it.get("indications", [])}
    for q in out:
        # Another device's description is no wrong choice if it's one of this device's own indications.
        not_use = quiz_overlaps(q["id"], QUIZ_SAME_USE) | {
            x["id"] for x in out if x is not q and (x["id"] in QUIZ_GENERAL_USE or x["use"].lower() in indications[q["id"]])}
        not_name = quiz_overlaps(q["id"], QUIZ_SAME_NAME)
        q["notUse"] = [x["id"] for x in out if x["id"] in not_use]
        q["notName"] = [x["id"] for x in out if x["id"] in not_name]
    order = [c for c, _ in SUPPLY_CATEGORIES]
    return sorted(out, key=lambda q: (order.index(q["cat"]) if q["cat"] in order else len(order), q["name"]))


def quiz_count(items: list[dict]) -> int:
    """How many devices the quiz asks about."""
    return sum(q["ask"] for q in quiz_items(items))


def build_supply_quiz(items: list[dict]) -> str:
    qs = quiz_items(items)
    asked = [q for q in qs if q["ask"]]
    cats = [c for c, _ in supply_groups([{"category": q["cat"]} for q in asked])]
    counts = {c: sum(q["cat"] == c for q in asked) for c in cats}
    # A category gets its own button once there are four devices to ask about.
    chips = '<button class="chip" type="button" data-quiz-cat="all" aria-pressed="true">All devices</button>' + "".join(
        f'<button class="chip" type="button" data-quiz-cat="{e(c)}" aria-pressed="false">{e(c)}</button>'
        for c in cats if counts[c] >= 4)
    data = json.dumps(qs, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    return (head(f"Name that device · Supply Room · {SITE_NAME}",
                 "A photo quiz on the IR supply room: name each wire, catheter, sheath, balloon and embolic, then pick the description that fits.",
                 f"/supply-room/{QUIZ_PATH}/")
            + f"""
<div class="wrap quiz-wrap" data-quiz>
  <div class="page-head">
    <div class="crumbs"><a href="/supply-room/">Supply Room</a> / Name that device</div>
    <p class="eyebrow">Supply Room quiz</p>
    <h1>Name that device</h1>
    <p class="lede">You see the photo. Name the device, then pick the description that fits. Up to ten devices a round, drawn from {len(asked)} in the Supply Room.</p>
  </div>
  <div class="chips quiz-chips" role="group" aria-label="Which devices">{chips}</div>
  <section class="quiz-card" data-quiz-card aria-live="polite">
    <noscript><p class="muted">The quiz needs JavaScript. Every device is also in the <a href="/supply-room/">Supply Room</a>.</p></noscript>
  </section>
  <p class="disclaimer" style="margin-top:40px">Educational reference. Product names and trademarks belong to their manufacturers. Device images belong to their manufacturers; each question credits and links to the image's source.</p>
</div>
<script type="application/json" data-quiz-data>{data}</script>
<script src="{asset('quiz.js')}" defer></script>
""" + FOOT)


# ---------------------------------------------------------------- calculators

def build_calculators() -> str:
    return (head(f"Calculators · {SITE_NAME}",
                 "IR calculators: MELD, MELD-Na, MELD 3.0, Child-Pugh, BCLC, Milan, SAAG, Villalta, VCSS, Wells, BOVA, PESI, sPESI, the 2026 AHA/ACC PE clinical category, WIfI, CHA2DS2-VASc, WOMAC, KOOS and IPSS.",
                 "/calculators/")
            + f"""
<div class="wrap" data-calculators="/assets/calculators.json">
  <div class="page-head">
    <p class="eyebrow">Calculators</p>
    <h1>Scores in seconds</h1>
    <p class="lede">Pick the scores you need. Inputs they share are asked once, and every result updates as you type and names its source.</p>
  </div>
  <a class="pe-promo" href="/calculators/?calc=pe-category" data-pe-open>
    <span class="pe-promo-mark">A–E</span>
    <span class="pe-promo-text"><b>PE clinical category <em>New</em></b><span>2026 AHA/ACC acute pulmonary embolism guideline: place a patient in categories A–E and see the recommendations for each.</span></span>
    <span class="pe-promo-go" aria-hidden="true">→</span>
  </a>
  <div class="calc-tabs" role="tablist" aria-label="Organ system" data-calc-tabs></div>
  <div class="calc-picks" data-calc-picks></div>
  <div class="calc-layout">
    <form class="calc-form" onsubmit="return false" autocomplete="off">
      <div data-calc-fields></div>
      <button type="button" class="btn btn-ghost calc-clear" data-calc-clear>Clear inputs</button>
    </form>
    <div class="calc-results" data-calc-results aria-live="polite"></div>
  </div>
  {pe_category_host()}
  <p class="disclaimer" style="margin-top:48px">For education only. Check every result against the source and your institution's protocols before acting on it.</p>
</div>
<script src="{asset('calculator_engine.js')}" defer></script>
<script src="{asset('pe_category_engine.js')}" defer></script>
<script src="{asset('pe_category.js')}" defer></script>
<script src="{asset('calculators.js')}" defer></script>
""" + FOOT)


# ---------------------------------------------------------------- PE category

PE_SUBGROUPS = [
    ("A", "#8c8a85", "Subclinical", "Incidental and asymptomatic."),
    ("B1", "#8c8a85", "Symptomatic, low severity", "Subsegmental, single or multiple."),
    ("B2", "#8c8a85", "Symptomatic, low severity", "Non-subsegmental."),
    ("C1", "#7fafcb", "Symptomatic, elevated severity", "Normal RV and biomarkers."),
    ("C2", "#7fafcb", "Symptomatic, elevated severity", "Abnormal RV or biomarker."),
    ("C3", "#7fafcb", "Symptomatic, elevated severity", "Abnormal RV and biomarker."),
    ("D1", "#be9a5e", "Incipient cardiopulmonary failure", "Transient hypotension without hypoperfusion."),
    ("D2", "#be9a5e", "Incipient cardiopulmonary failure", "Hypoperfusion or end-organ dysfunction (normotensive shock)."),
    ("E1", "#a75d55", "Cardiopulmonary failure", "Recurrent or persistent hypotension with cardiogenic shock."),
    ("E2", "#a75d55", "Cardiopulmonary failure", "Refractory cardiogenic shock or arrest without ROSC after 30 min."),
]
PE_R = [
    ("C", "#7fafcb", "SpO₂ &lt;90%, RR ≥30 or need for supplemental O₂"),
    ("D", "#be9a5e", "&gt;6 L/min nasal cannula or nonrebreather"),
    ("E", "#a75d55", "Hypoxemic or ventilatory respiratory failure (noninvasive or invasive positive-pressure ventilation)"),
]


def pe_category_host() -> str:
    """The 2026 AHA/ACC acute PE category flow, shown in the Calculators page when
    "PE Clinical Category" is picked in the Pulmonary tab. Logic: the app's
    PeCategoryEngine compiled to pe_category_engine.js; pe_category.js draws it."""
    sub = "".join(f'<tr><td><i style="--sev:{c}">{k}</i></td><td><small>{e(n)}</small>{e(d)}</td></tr>'
                  for k, c, n, d in PE_SUBGROUPS)
    rr = "".join(f'<tr><td><i style="--sev:{c}">{k}</i></td><td>{d}</td></tr>' for k, c, d in PE_R)
    return f"""<section class="pe-host" data-pe-host hidden aria-label="PE clinical category">
    <div class="pe-intro">
      <p>Answer a few questions to place a patient in the 2026 AHA/ACC guideline's A–E clinical categories, with the recommendations for each.</p>
      <p class="pe-intro-links"><a href="https://doi.org/10.1161/CIR.0000000000001415" rel="noopener" target="_blank">Read the guideline ↗</a>
        <button type="button" class="pe-link" data-pe-reset>Start over</button></p>
    </div>
    <div class="calc-layout pe-layout">
      <form class="pe-form" data-pe-form onsubmit="return false" autocomplete="off"></form>
      <div class="pe-result" data-pe-result aria-live="polite"></div>
    </div>
    <details class="pe-ref">
      <summary>Reference and sources</summary>
      <p>Ten subgroups from subclinical (A) to cardiopulmonary failure (E). Adding “R” to C, D or E gives 17 possible labels.</p>
      <h3>Subgroups</h3>
      <table>{sub}</table>
      <h3>Add “R” when</h3>
      <table>{rr}</table>
      <p class="muted">Elevated severity score: PESI &gt;85 (class III–V), sPESI ≥1, Hestia ≥1 or Bova &gt;4. Transient hypotension: SBP &lt;90 mm Hg or a fall &gt;40 mm Hg lasting under 15 minutes or responding to IV fluids.</p>
      <p class="muted">Category definitions follow the guideline's Figure 2; recommendations, classes of recommendation (COR) and levels of evidence (LOE) follow its recommendation tables (sections 3.2, 4.1–4.4 and 5.1) and Figure 3, restated in our own words. When findings conflict, the category follows the most severe indicator, as the guideline directs. The categories rest largely on expert opinion and are not yet validated. Not affiliated with or endorsed by the AHA or ACC.</p>
      <p class="muted">Source: Creager MA, et al. 2026 AHA/ACC/ACCP/ACEP/CHEST/SCAI/SHM/SIR/SVM/SVN Guideline for the Evaluation and Management of Acute Pulmonary Embolism in Adults. <a href="https://doi.org/10.1161/CIR.0000000000001415" rel="noopener" target="_blank">Circulation 2026;153:e977–e1051</a> · <a href="https://doi.org/10.1016/j.jacc.2025.11.005" rel="noopener" target="_blank">JACC 2026;87:1626–1710</a>.</p>
    </details>
  </section>"""


# ---------------------------------------------------------------- periprocedural

def build_periprocedural() -> str:
    src = PERI["sources"]
    cites = "".join(f'<li>{e(s["cite"])}. <a href="https://doi.org/{e(s["doi"])}" rel="noopener" target="_blank">doi:{e(s["doi"])}</a></li>'
                    for s in src.values())
    return (head(f"Guidelines · {SITE_NAME}",
                 "Bleeding risk, anticoagulant and antiplatelet holds, and antibiotic prophylaxis for IR procedures, from the SIR and CIRSE guidelines.",
                 "/guidelines/")
            + f"""
<div class="wrap" data-peri="/assets/periprocedural.json">
  <div class="page-head">
    <p class="eyebrow">Guidelines</p>
    <h1>Before the procedure</h1>
    <p class="lede">Look up a procedure or a blood thinner. See the bleeding risk category, lab thresholds, when to hold and restart, and antibiotic prophylaxis from SIR and CIRSE side by side, each with its source table.</p>
  </div>
  <div class="segmented" role="tablist" aria-label="Search by">
    <button type="button" role="tab" data-peri-mode="proc" aria-selected="true">By procedure</button>
    <button type="button" role="tab" data-peri-mode="drug" aria-selected="false">By medication</button>
  </div>
  <div class="peri-layout">
    <div class="peri-side">
      <input class="search peri-search" type="search" data-peri-search aria-label="Search" autocomplete="off">
      <div class="peri-items" data-peri-list></div>
    </div>
    <div class="peri-detail" data-peri-detail aria-live="polite"></div>
  </div>
  <section class="peri-sources">
    <h2>Sources</h2>
    <p class="muted">Restated in our own words from the society documents. Read the original tables before acting.</p>
    <ul>{cites}</ul>
  </section>
  <p class="disclaimer" style="margin-top:32px">For education only. These are general recommendations for adults that assume no other bleeding problem. Patient factors, urgency and your institution's protocols can change the right answer. Check the source and discuss with the team before acting.</p>
</div>
<script src="{asset('periprocedural.js')}" defer></script>
""" + FOOT)


# ---------------------------------------------------------------- case prep sheet (/articles/<slug>/prep/)

PREP_ICON = ('<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" '
             'stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="14" height="17" rx="2"/>'
             '<path d="M9 4V3h6v1"/><path d="m8.5 12 2 2 4-4"/><path d="M8.5 17.5h7"/></svg>')

ABX_ROUTINE = {"yes": "Recommended", "no": "Not routinely", "conditional": "In some patients",
               "no-consensus": "No consensus", "not-addressed": "Not addressed"}  # as static/periprocedural.js


def prep_callout(slug: str) -> str:
    """Link from a guide to its case prep sheet. Uses the IR Stepwise link's look, which print hides."""
    return f"""<a class="stepwise-cta prep-cta" href="/articles/{e(slug)}/prep/">
      <span class="sw-badge" aria-hidden="true">{PREP_ICON}</span>
      <span><strong>Prep for the case</strong>
      <span class="muted">A printable checklist: workup, guideline labs and antibiotics, equipment, steps and aftercare. Print it or tick it off on your phone.</span></span>
      <span class="sw-arrow" aria-hidden="true">→</span>
    </a>"""


def liver_rows(risk: str) -> list[tuple[str, str]]:
    """The chronic liver disease thresholds for a bleeding risk, as the Guidelines page words them
    (both risks when SIR doesn't name the procedure). They differ from the general ones, so a printed
    sheet has to show them too."""
    lv = PERI["liver"]
    if not lv.get("verified"):
        return []
    def text(k):
        return f"INR: {lv[k]['inr']} Platelets: {lv[k]['platelets']} Fibrinogen: {lv[k]['fibrinogen']}"
    if risk in ("low", "high"):
        out = text(risk)
    else:
        out = f"Low risk: {text('low')} High risk: {text('high')}"
    return [(lv["label"], f"{out} {lv['note']} ({PERI['sources'][lv['src']['doc']]['short']} {lv['src']['loc']})")]


def keep_ranges(html: str) -> str:
    """Stops a range such as 2.0-3.0 wrapping at its hyphen, as static/periprocedural.js does. Takes escaped text."""
    return re.sub(r"\d+(?:\.\d+)?-\d+(?:\.\d+)?", r'<span class="nb">\g<0></span>', html)


def peri_summary(name: str) -> str:
    """Bleeding risk, lab thresholds and antibiotic prophylaxis (SIR) for the procedures a guide links to.
    Only values marked verified are shown; blood thinner holds and CIRSE stay on the Guidelines page."""
    ids = PERI["guides"].get(name) or []
    procs = {p["id"]: p for p in PERI["procedures"]}
    src = PERI["sources"]
    blocks = []
    for i in ids:
        p = procs.get(i)
        if not p or not p["bleeding"].get("verified"):
            continue
        b = p["bleeding"]
        r = PERI["risk"].get(b["risk"]) or PERI["risk"]["unclassified"]
        rows = [("Bleeding risk", r["label"])]
        # The thresholds carry their own flag. "Not named" has no numbers and says to use one of the others.
        if r.get("verified") or not (r.get("inr") or r.get("platelets")):
            rows += [("Labs", r.get("screening", "")), ("INR", r.get("inr", "")), ("Platelets", r.get("platelets", ""))]
        if b["risk"] not in ("low", "high"):  # SIR doesn't name it: both sets, as on the Guidelines page
            for k in ("low", "high"):
                t = PERI["risk"][k]
                if t.get("verified"):
                    rows.append((f"If {k} risk", f"INR: {t['inr'][0].lower() + t['inr'][1:]} "
                                                 f"Platelets: {t['platelets'][0].lower() + t['platelets'][1:]}"))
        rows += liver_rows(b["risk"])
        if b.get("note"):
            rows.append(("Note", b["note"]))
        a = p.get("antibiotics") or {}
        cites = [f'{src[b["src"]["doc"]]["short"]} {b["src"]["loc"]}']
        if a.get("verified"):
            summary = a.get("summary", "")
            word = ABX_ROUTINE.get(a.get("routine"), "")
            text = word + "." if summary.rstrip(".").lower() in ("yes", "no") else summary
            if a.get("first"):
                text += f" First choice: {a['first']}."
            # As on the Guidelines page: the listed regimens, then the allergy line and the note, word for word.
            after = " ".join(x for x in (a.get("allergy"), a.get("note")) if x)
            if a.get("other"):
                rows += [("Antibiotics", text.strip()), ("Other options" if a.get("first") else "Options", "; ".join(a["other"])),
                         ("Allergy and notes", after)]
            else:
                rows.append(("Antibiotics", f"{text} {after}".strip()))
            cites.append(f'{src[a["src"]["doc"]]["short"]} {a["src"]["loc"]}')
        dl = "".join(f"<dt>{e(k)}</dt><dd>{keep_ranges(e(v))}</dd>" for k, v in rows if v)
        blocks.append(f"""<div class="pc-peri-proc">
        <p class="pc-peri-name">{e(p["name"])}</p>
        <dl class="pc-dl">{dl}</dl>
        <p class="pc-src">{e("; ".join(cites))}. <a href="/guidelines/?p={e(p["id"])}">Blood thinner holds and CIRSE 2021</a></p>
      </div>""")
    if not blocks:
        return ('<p class="muted">This guide isn\'t matched to the SIR and CIRSE tables yet. '
                '<a href="/guidelines/">Look up the procedure on the Guidelines page</a> for its bleeding risk, '
                'blood thinner holds and antibiotics.</p>')
    return "".join(blocks)


def build_prep(a: dict) -> str:
    """One page to prepare for a case from a guide: tick-box workup and equipment, guideline labs and
    antibiotics, the steps, aftercare and what to watch for. Opens at High Yield (static/prep.js
    remembers another choice), prints on white, and is kept out of search engines and the sitemap."""
    slug, color = a["slug"], cat_color(a["category"])

    def by_level(fn) -> str:
        return "".join(f'<div data-level="{k}"{"" if k == "hy" else " hidden"}>{fn(k, a.get(k) or {})}</div>'
                       for k, _, _ in LEVELS)

    level_btns = "".join(
        f'<button type="button" role="tab" data-level-btn="{k}" aria-selected="{"true" if k == "hy" else "false"}">{label}</button>'
        for k, label, _ in LEVELS)
    equipment = (link_devices(render_list([str(x) for x in a["equipment"]], "pc-check pc-equip", check="equipment"))
                 if a.get("equipment") else '<p class="muted">Not specified.</p>')
    level_names = "".join(f'<span data-level="{k}"{"" if k == "hy" else " hidden"}>{label}</span>' for k, label, _ in LEVELS)
    who = ", ".join(authors_of(a["author"]))
    page = head(f"Case prep: {a['name']} · {SITE_NAME}",
                f"A case prep checklist for {a['name']}: workup, labs, antibiotics, equipment and steps.",
                f"/articles/{slug}/prep/")
    style = f'<link rel="stylesheet" href="{asset("style.css")}">'
    page = page.replace(style, f'{style}\n<link rel="stylesheet" href="{asset("prep.css")}">\n<meta name="robots" content="noindex">', 1)
    grid = f"""
    <section class="pc-half"><h2 class="ind">Indications</h2>{by_level(lambda k, L: render_list(L.get("indications", [])))}</section>
    <section class="pc-half"><h2 class="contra">Contraindications</h2>{by_level(lambda k, L: render_list(L.get("contraindications", [])))}</section>
    <section><h2>Before the case</h2>{by_level(lambda k, L: render_list(L.get("prepNotes", []), "pc-check", check=f"workup-{k}"))}</section>
    <section class="pc-peri"><h2>Guidelines: labs and antibiotics</h2>{peri_summary(a["name"])}</section>
    <section><h2>Equipment</h2>{equipment}</section>
    <section><h2>Steps</h2>{by_level(lambda k, L: render_list(L.get("steps", []), "steps", ordered=True))}</section>
    <section class="pc-half"><h2>After the case</h2>{by_level(lambda k, L: render_list(L.get("postProceduralCare", [])))}</section>
    <section class="pc-half"><h2>Watch for</h2>{by_level(lambda k, L: render_list(L.get("complications", [])))}</section>
"""
    # [n] and "Reference n" link to the full guide's reference list; problems are reported from the guide itself.
    seen = len(BAD_CITATIONS)
    grid = link_citations(grid, a.get("references", []), slug).replace('href="#ref-', f'href="/articles/{slug}/#ref-')
    del BAD_CITATIONS[seen:]
    return (page + f"""
<div class="pc" data-prep="{e(slug)}" data-level-root>
<div class="wrap">
  <div class="pc-bar">
    <a class="pc-back" href="/articles/{e(slug)}/">← Full guide</a>
    <div class="segmented" role="tablist" aria-label="Reading level">{level_btns}</div>
    <div class="pc-actions">
      <button type="button" class="chip pc-print" data-pc-print>Print or save as PDF</button>
      <button type="button" class="chip" data-pc-clear hidden>Clear ticks</button>
    </div>
  </div>
  <header class="pc-head" style="--c:{color}">
    <p class="eyebrow">Case prep sheet</p>
    <h1>{e(a['name'])}</h1>
    <p class="muted">{e(a['category'])}{(" · From the guidewIRe guide by " + e(who)) if who else ""}</p>
    <p class="muted pc-level">Reading level: {level_names}</p>
    <p class="muted pc-keep" data-pc-keep>Ticks stay on this device until the end of the day.</p>
  </header>
  <div class="pc-grid prose">{grid}    <section class="pc-notes"><h2>Notes</h2><div class="pc-lines" aria-hidden="true"></div></section>
  </div>
  <p class="disclaimer pc-foot">From guidewIRe: {e(SITE_URL.split("//", 1)[1] + BASE)}/articles/{e(slug)}/. For education only. Not a substitute for clinical judgment, the attending's plan or your institution's protocols. Guideline values are general recommendations for adults; check the source tables before acting.</p>
</div>
</div>
<script src="{asset('prep.js')}" defer></script>
""" + FOOT)


# ---------------------------------------------------------------- guidewIRe Reads (/reading/)

def paper_link(p: dict) -> str:
    if p.get("pmid"):
        return f"https://pubmed.ncbi.nlm.nih.gov/{p['pmid']}/"
    return f"https://doi.org/{p['doi']}" if p.get("doi") else ""


def paper_links(p: dict) -> str:
    out = []
    if p.get("pmid"):
        out.append(f'<a href="https://pubmed.ncbi.nlm.nih.gov/{e(p["pmid"])}/" rel="noopener" target="_blank">PubMed</a>')
    if p.get("doi"):
        out.append(f'<a href="https://doi.org/{e(p["doi"])}" rel="noopener" target="_blank">DOI</a>')
    return " · ".join(out)


DIGEST_ROWS = (("question", "Question"), ("design", "Design"), ("patients", "Patients"),
               ("primary", "Main result"), ("secondary", "Other results"), ("caveats", "Limits"))


def reading_item(p: dict, guides: dict, open_summary: bool = False) -> str:
    """One new paper: journal, date, title, takeaway, a folded summary and its guidewIRe guide.
    guides: {guide id: (name, url)} for the guides this build publishes."""
    dg = p.get("digest") if p.get("digestStatus") == "ok" else None
    take = f'<p class="rd-take">{e(dg["takeaway"])}</p>' if dg and dg.get("takeaway") else ""
    kind = f'<span class="rd-kind">{e(p["kind"])}</span>' if p.get("kind") not in (None, "", "Other") else ""
    area = f'<span class="rd-area">{e(dg["area"])}</span>' if dg and dg.get("area") else ""
    when = date.fromisoformat(p["date"]).strftime("%b %d, %Y").replace(" 0", " ") if p.get("date") else ""
    anchor = f' id="p-{e(str(p["pmid"]))}"' if p.get("pmid") else ""
    g = guides.get((dg or {}).get("guide") or "")
    guide = f'<p class="rd-guide"><a href="{e(g[1])}">guidewIRe guide: {e(g[0])} →</a></p>' if g else ""
    details = digest_details(dg)
    if open_summary and details:
        details = details.replace('<details class="rd-more">', '<details class="rd-more" open>', 1)
    return f"""<li class="rd-new"{anchor}>
  <div class="rd-meta">{kind}{area}<span>{e(p.get('journal') or '')}</span><span>{e(when)}</span></div>
  <a class="rd-title" href="{e(paper_link(p))}" rel="noopener" target="_blank">{e(p['title'])}</a>
  {take}{details}{guide}
</li>"""


def digest_details(dg: dict | None, after: list | None = None) -> str:
    if not dg and not after:
        return ""
    rows = "".join(f"<dt>{label}</dt><dd>{e(dg[k])}</dd>" for k, label in DIGEST_ROWS if dg and dg.get(k))
    later = ""
    if after:
        later = "<p class=\"rd-after-h\">What came after</p><ul class=\"rd-after\">" + "".join(
            f'<li><a href="{e(paper_link(a))}" rel="noopener" target="_blank">{e(a["title"])}</a> '
            f'<span class="muted">{e(a.get("journal") or "")} {e(str(a.get("year") or ""))}</span></li>' for a in after) + "</ul>"
    label = "Summary" if dg else "What came after"
    return f'<details class="rd-more"><summary>{label}</summary>{f"<dl>{rows}</dl>" if rows else ""}{later}</details>'


def reading_signup() -> str:
    return """<form class="signup rd-signup" data-newsletter="reading" id="subscribe" novalidate>
  <fieldset class="rd-lists">
    <legend class="muted">Every Monday, send me</legend>
    <label class="rd-check"><input type="checkbox" name="lists" value="new" checked><span><strong>New papers</strong>The week's IR research from JVIR, CVIR and the major journals, led by the paper of the week.</span></label>
    <label class="rd-check"><input type="checkbox" name="lists" value="seminal" checked><span><strong>A seminal paper</strong>One paper every IR should know, with why it matters and what came after.</span></label>
  </fieldset>
  <div class="signup-row">
    <input id="subscribe-email" aria-label="Email address" type="email" name="email" placeholder="you@hospital.org" autocomplete="email" required>
    <button class="btn" type="submit">Subscribe</button>
  </div>
  <p class="signup-status" role="status" aria-live="polite"></p>
  <p class="rd-fine">Free. One email every Monday. Unsubscribe from any issue.</p>
</form>"""


def build_reading(new_papers: list[dict], issues: list[dict] | None = None, guides: dict | None = None) -> str:
    seminal = SEMINAL["papers"]
    topics = [t for t in SEMINAL["topics"] if any(p["topic"] == t for p in seminal)]
    guides = guides or {}
    issues = issues or []
    new_ids = {str(p.get("pmid")) for p in new_papers}  # a paper in both lists keeps one #p-<PMID> anchor

    def new_item(p: dict) -> str:
        return reading_item(p, guides)

    def seminal_card(p: dict) -> str:
        search = " ".join([p["title"], p["journal"], p["tag"], p["topic"], p["why"]]).lower()
        kind = p["kind"] if p["kind"] not in ("Other", "") else ""
        return f"""<article class="rd-paper"{f' id="p-{e(str(p["pmid"]))}"' if p.get("pmid") and str(p["pmid"]) not in new_ids else ''} data-article-card data-cat="{e(p['topic'])}" data-search="{e(search)}">
  <div class="rd-meta"><span class="rd-tag">{e(p['tag'])}</span>{f'<span class="rd-kind">{e(kind)}</span>' if kind else ''}</div>
  <h3><a href="{e(paper_link(p))}" rel="noopener" target="_blank">{e(p['title'])}</a></h3>
  <p class="rd-cite">{e(p['journal'])}, {p['year']} · {paper_links(p)}</p>
  <p class="rd-why">{e(p['why'])}</p>
  {f'<p class="rd-take"><span>Remember</span> {e(p["digest"]["takeaway"])}</p>' if p.get("digest") and p["digest"].get("takeaway") else ''}
  {digest_details(p.get("digest"), p.get("after"))}
</article>"""

    groups = "".join(
        f'<section class="rd-group" data-supply-group><h3 class="rd-group-h">{e(t)}</h3>'
        f'<div class="rd-grid">{"".join(seminal_card(p) for p in seminal if p["topic"] == t)}</div></section>'
        for t in topics)
    chips = '<button class="chip" type="button" data-cat-chip="all" aria-pressed="true">All</button>' + "".join(
        f'<button class="chip" type="button" data-cat-chip="{e(t)}" aria-pressed="false">{e(t)}</button>' for t in topics)
    shown, rest = new_papers[:READING_SHOWN], new_papers[READING_SHOWN:]
    new_list = ("<ol class=\"rd-new-list\">" + "".join(new_item(p) for p in shown) + "</ol>"
                + (f'<details class="rd-rest"><summary class="btn btn-ghost">Show {len(rest)} more</summary>'
                   f'<ol class="rd-new-list">{"".join(new_item(p) for p in rest)}</ol></details>' if rest else "")) \
        if new_papers else '<p class="empty">No new papers in the last month yet. Check back after the next update.</p>'
    journals = " and ".join(j["name"] for j in json.loads((READING / "data" / "journals.json").read_text(encoding="utf-8")))
    n_major = len(json.loads((READING / "data" / "major_journals.json").read_text(encoding="utf-8"))["journals"])
    latest = (f'<p class="rd-issues-link"><a class="btn btn-ghost" href="/reading/issues/{e(issues[0]["id"])}/">Read the latest issue</a> '
              f'<a href="/reading/issues/">All past issues →</a></p>') if issues else ""

    return (head(f"Reading · {SITE_NAME}",
                 "The seminal papers every interventional radiologist should know, and the week's new IR research from JVIR, CVIR and the major journals. Get both by email every Monday.",
                 "/reading/")
            + f"""
<div class="wrap">
  <div class="page-head rd-head">
    <div>
      <p class="eyebrow">guidewIRe Reads</p>
      <h1>The IR reading list</h1>
      <p class="lede">The papers that shaped interventional radiology, and what's new this week. Get one seminal paper and the week's new research in your inbox every Monday.</p>
    </div>
    {reading_signup()}
  </div>

  <section class="rd-section" id="new">
    <div class="section-head">
      <p class="eyebrow">New</p>
      <h2>New in IR</h2>
      <p>Research from the {e(journals)}, and IR research from {n_major} major journals such as NEJM, the Lancet, JAMA, Radiology and the Journal of Hepatology, that reached PubMed in the last {READING_DAYS} days. Newest first; letters, comments and errata are left out.</p>
    </div>
    {latest}
    {new_list}
  </section>

  <section class="rd-section" id="seminal">
    <div class="section-head">
      <p class="eyebrow">Seminal papers</p>
      <h2>Papers every IR should know</h2>
      <p>{len(seminal)} trials, guidelines and first descriptions behind everyday IR practice. Subscribers get one a week, a different area each time, until they've read the whole list.</p>
    </div>
    <div class="toolbar"><input class="search" type="search" placeholder="Search papers" aria-label="Search papers" data-article-search></div>
    <div class="chips" style="margin-bottom:28px">{chips}</div>
    {groups}
    <p class="empty" data-article-empty hidden>No papers match.</p>
  </section>

  <section class="rd-section rd-how">
    <h2>How this list is made</h2>
    <p>Every paper links to its PubMed record or DOI, and every citation was checked against PubMed or OpenAlex. No title, result or number here was written from memory.</p>
    <p>New papers come from PubMed every week: everything in JVIR and CVIR, and papers in {n_major} major journals whose title or abstract names an IR procedure. A paper from a major journal is kept only if it's about IR practice, not, say, a cardiac or drug trial that mentions a catheter in passing. Each issue carries the papers that haven't been in an issue before, so nothing is sent twice. The email leads with the strongest study of the week and four more, ranked by study type (trials and meta-analyses first), then journal, then newest, one paper per area when there are enough areas to go round; every other paper is on the issue's page. In a light week, the email fills up with papers from recent weeks that were only on the web. The search looks back two months, so a paper whose abstract reaches PubMed late still makes an issue.</p>
    <p>The summaries are written by Claude, an AI model, from the paper's PubMed abstract only, and are checked by software: every number in a summary must appear in the abstract, or the summary is thrown away. Claude also tags each paper's area and the guidewIRe procedure guide it relates to. Summaries can still miss nuance or contain errors, so read the paper before relying on it. "What came after" lists the two most-cited later papers that cite each classic, from OpenAlex.</p>
    <p class="muted">Think a paper is missing? <a href="/contribute/">Tell us</a>.</p>
  </section>
  <p class="disclaimer">For education only. Not a substitute for clinical judgment or institutional protocols.</p>
</div>
""" + FOOT)


def issue_label(iid: str) -> str:
    d = date.fromisoformat(iid)
    return f"{d:%B} {d.day}, {d.year}"


def build_issue(issue: dict, papers: dict, guides: dict) -> str:
    """One weekly issue on the web: what the email's 'View on the web' and 'Full summary' links open.
    The seminal paper differs by subscriber, so the page carries only the new papers."""
    iid = issue["id"]
    featured = papers.get(issue.get("featured") or "")
    listed = [papers[i] for i in issue.get("papers") or [] if i in papers]
    more = [papers[i] for i in issue.get("more") or [] if i in papers]
    earlier = [papers[i] for i in issue.get("earlier") or [] if i in papers]
    parts = []
    if featured:
        parts.append(f'<section class="rd-section" id="featured"><div class="section-head"><p class="eyebrow">Paper of the week</p></div>'
                     f'<ol class="rd-new-list rd-featured">{reading_item(featured, guides, open_summary=True)}</ol></section>')
    if listed:
        parts.append(f'<section class="rd-section" id="papers"><div class="section-head"><p class="eyebrow">Also new</p></div>'
                     f'<ol class="rd-new-list">{"".join(reading_item(p, guides) for p in listed)}</ol></section>')
    if earlier:
        parts.append(f'<section class="rd-section" id="earlier"><div class="section-head"><p class="eyebrow">From recent weeks</p>'
                     f'<p>Papers from earlier issues that were on the web but not in an email, sent this week to fill the room.</p></div>'
                     f'<ol class="rd-new-list">{"".join(reading_item(p, guides) for p in earlier)}</ol></section>')
    if more:
        parts.append(f'<section class="rd-section" id="more"><div class="section-head"><p class="eyebrow">More this week</p>'
                     f'<p>Papers that didn\'t fit in the email.</p></div>'
                     f'<ol class="rd-new-list">{"".join(reading_item(p, guides) for p in more)}</ol></section>')
    if not (featured or listed or more):
        parts.insert(0, '<p class="empty">A quiet week: no new IR research reached PubMed with an abstract. Subscribers got their seminal paper.</p>')
    n = (1 if featured else 0) + len(listed) + len(more)
    desc = (f"{(featured.get('digest') or {}).get('headline') or featured['title']}, and {n - 1} more new IR papers." if featured
            else "The week's new interventional radiology research.")
    return (head(f"guidewIRe Reads · {issue_label(iid)} · {SITE_NAME}", desc, f"/reading/issues/{iid}/")
            + f"""
<div class="wrap">
  <div class="page-head rd-head">
    <div>
      <div class="crumbs"><a href="/reading/">Reading</a> / <a href="/reading/issues/">Issues</a></div>
      <p class="eyebrow">guidewIRe Reads</p>
      <h1>{e(issue_label(iid))}</h1>
      <p class="lede">{n} new paper{'' if n == 1 else 's'} in interventional radiology this week. Subscribers also got one paper from the <a href="/reading/#seminal">list every IR should know</a>.</p>
    </div>
    {reading_signup()}
  </div>
  {"".join(parts)}
  <p class="disclaimer">Summaries are written by Claude from each paper's PubMed abstract and checked so every number matches it. They can contain errors: read the paper before acting on it. For education only.</p>
</div>
""" + FOOT)


def build_issues_index(issues: list[dict], papers: dict) -> str:
    rows = []
    for it in issues:
        f = papers.get(it.get("featured") or "")
        n = (1 if f else 0) + len(it.get("papers") or []) + len(it.get("more") or [])
        lead = ((f.get("digest") or {}).get("headline") or f["title"]) if f else "A quiet week"
        rows.append(f'<li class="rd-new"><div class="rd-meta"><span>{e(issue_label(it["id"]))}</span><span>{n} paper{"" if n == 1 else "s"}</span></div>'
                    f'<a class="rd-title" href="/reading/issues/{e(it["id"])}/">{e(lead)}</a></li>')
    body = f'<ol class="rd-new-list">{"".join(rows)}</ol>' if rows else '<p class="empty">The first issue is on its way.</p>'
    return (head(f"guidewIRe Reads issues · {SITE_NAME}", "Every weekly issue of guidewIRe Reads, the IR reading email.", "/reading/issues/")
            + f"""
<div class="wrap">
  <div class="page-head rd-head">
    <div>
      <div class="crumbs"><a href="/reading/">Reading</a></div>
      <p class="eyebrow">guidewIRe Reads</p>
      <h1>Past issues</h1>
      <p class="lede">Every Monday's new IR papers, with their summaries.</p>
    </div>
    {reading_signup()}
  </div>
  <section class="rd-section">{body}</section>
</div>
""" + FOOT)


def build_reading_action(kind: str) -> str:
    """The landing page for a link in a guidewIRe Reads email: confirm or unsubscribe."""
    title, lede = {
        "confirm": ("Confirming your subscription", "One moment while we confirm your email address."),
        "unsubscribe": ("Unsubscribing", "One moment while we take you off the list."),
    }[kind]
    return (head(f"{title} · {SITE_NAME}", "guidewIRe Reads, the weekly IR reading email.", f"/reading/{kind}/")
            + f"""
<div class="wrap"><div class="page-head" data-reading-action="{kind}">
  <p class="eyebrow">guidewIRe Reads</p>
  <h1 data-ra-title>{e(title)}</h1>
  <p class="lede" data-ra-lede>{e(lede)}</p>
  <p style="margin-top:28px"><a class="btn btn-ghost" href="/reading/">Back to the reading list</a></p>
</div></div>
""" + FOOT)


def reading_relevant(p: dict) -> bool:
    """Every JVIR/CVIR paper; a major-journal paper only if Claude judged it to be about IR practice
    (reading/newsletter.py relevant())."""
    return p.get("source", "core") == "core" or (p.get("digest") or {}).get("ir_relevant") is True


def load_reading(firestore_cred: str | None, use_firestore: bool) -> tuple[list[dict], dict, list[dict]]:
    """(new papers for /reading/, newest first; every paper by PMID; issues, newest first), from
    Firestore (written by the newsletter job) or, for a local build, the snapshot in reading/data/."""
    papers, issues = [], []
    if use_firestore:
        try:
            papers = [d for _, d in load_firestore(READING_PAPERS, firestore_cred)]
            issues = [d for _, d in load_firestore(READING_ISSUES, firestore_cred)]
        except Exception as err:  # the reading list must never break the site build
            print(f"Could not read the reading list from Firestore: {err}")
    if not papers and READING_RECENT.exists():
        papers = json.loads(READING_RECENT.read_text(encoding="utf-8"))
    papers = [p for p in papers if p.get("title") and reading_relevant(p)]
    by_id = {str(p["pmid"]): p for p in papers if p.get("pmid")}
    issues = sorted((i for i in issues if i.get("id")), key=lambda i: i["id"], reverse=True)
    # "New" means the last READING_DAYS days. A local build has only the snapshot, so it counts
    # back from the snapshot's newest paper instead of from today.
    end = date.today() if use_firestore else max((date.fromisoformat(p["date"]) for p in papers if p.get("date")),
                                                  default=date.today())
    since = (end - timedelta(days=READING_DAYS)).isoformat()
    keep = [p for p in papers if (p.get("date") or "") >= since and p.get("abstract")]
    return sorted(keep, key=lambda p: (p.get("date") or "", p.get("pmid") or ""), reverse=True), by_id, issues


TRAINING_LEVELS = ["Medical student", "Resident", "Fellow", "Attending", "Other"]

# Open topics board on /contribute/: guides the team wants written next (static/topics.json, edited by hand).
TOPICS_FILE = STATIC / "topics.json"
TOPIC_STAGES = [("claimed", "Claimed"), ("drafting", "Drafting"), ("review", "In review"), ("published", "Published")]
TOPIC_FIELDS = {"id", "title", "category", "stage", "due", "writers", "guide", "stepwise", "note"}


def load_topics(path: Path | None = None) -> list[dict]:
    """The board's topics, checked so a typo in topics.json stops the build instead of showing a broken board."""
    path = path or TOPICS_FILE
    if not path.exists():
        return []
    raw = json.loads(path.read_text(encoding="utf-8")).get("topics", [])
    topics, seen = [], set()
    for i, t in enumerate(raw):
        where = f"{path.name} topic {i + 1}"
        if not isinstance(t, dict):
            raise SystemExit(f"{where}: each topic must be an object")
        extra = set(t) - TOPIC_FIELDS
        if extra:
            raise SystemExit(f"{where}: unknown field(s) {', '.join(sorted(extra))}")
        tid = str(t.get("id", ""))
        # "topic:<id>" goes in the application's source, which the Firestore rule caps at 120 characters
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,59}", tid):
            raise SystemExit(f"{where}: id '{tid}' must be lower-case letters, digits and hyphens (60 at most)")
        if tid in seen:
            raise SystemExit(f"{where}: id '{tid}' is used twice")
        seen.add(tid)
        title = str(t.get("title", "")).strip()
        if not title or len(title) > 120:
            raise SystemExit(f"{where} ({tid}): title is missing or longer than 120 characters")
        category = t.get("category", "")
        if category not in CATEGORIES["all"]:
            raise SystemExit(f"{where} ({tid}): category '{category}' isn't one of {', '.join(CATEGORIES['all'])}")
        stage = t.get("stage", "open")
        if stage not in ("open", "claimed", "drafting", "review"):
            raise SystemExit(f"{where} ({tid}): stage '{stage}' must be open, claimed, drafting or review "
                             "(published is automatic once the guide is on the site)")
        due = str(t.get("due", "") or "")
        if due:
            try:
                date.fromisoformat(due)
            except ValueError:
                raise SystemExit(f"{where} ({tid}): due '{due}' must be a date like 2027-03-01, or empty")
        writers = t.get("writers", [])
        if not isinstance(writers, list) or not all(isinstance(w, str) and w.strip() for w in writers):
            raise SystemExit(f"{where} ({tid}): writers must be a list of names")
        stepwise = t.get("stepwise", "") or ""
        if stepwise and stepwise not in STEPWISE_PROCS:
            raise SystemExit(f"{where} ({tid}): stepwise '{stepwise}' isn't an IR Stepwise walkthrough ({', '.join(STEPWISE_PROCS)})")
        topics.append({"id": tid, "title": title, "category": category, "stage": stage, "due": due,
                       "writers": [w.strip() for w in writers], "guide": slugify(str(t.get("guide", "") or "")),
                       "stepwise": stepwise, "note": str(t.get("note", "") or "").strip()})
    return topics


def topic_stage(t: dict, built: set) -> str:
    """A topic whose guide is on the site is published, whatever topics.json still says."""
    return "published" if t["guide"] and t["guide"] in built else t["stage"]


def short_date(iso: str) -> str:
    return date.fromisoformat(iso).strftime("%b %d, %Y").replace(" 0", " ")


def topic_stage_meter(stage: str | None) -> str:
    """Four steps, claimed to published, with the topic's own step marked (none marked for the legend)."""
    keys = [k for k, _ in TOPIC_STAGES]
    at = keys.index(stage) if stage else -1
    steps = []
    for i, (_, label) in enumerate(TOPIC_STAGES):
        cls = "ts-step" + (" is-done" if i < at else "") + (" is-now" if i == at else "")
        current = ' aria-current="step"' if i == at else ""
        steps.append(f'<li class="{cls}"{current}>{e(label)}</li>')
    name = f"Stage: {dict(TOPIC_STAGES)[stage]}" if stage else "How a guide moves"
    return f'<ol class="topic-meter" aria-label="{e(name)}">{"".join(steps)}</ol>'


def build_topics_board(topics: list[dict], articles: list[dict]) -> str:
    """The open topics board at the top of /contribute/: topics to claim, guides under way, and ones now published."""
    if not topics:
        return ""
    built = {a["slug"]: a for a in articles}
    open_, going, done = [], [], []
    for t in topics:
        stage = topic_stage(t, built)
        (open_ if stage == "open" else done if stage == "published" else going).append((t, stage))

    def tag(t):
        return f'<span class="tag">{e(t["category"])}</span>'

    def walkthrough(t):
        if not t["stepwise"]:
            return ""
        return f'<a href="/stepwise/?proc={e(t["stepwise"])}">IR Stepwise walkthrough</a>'

    cards = []
    for t, _ in open_:
        meta = [m for m in (walkthrough(t), f'Finish by {e(short_date(t["due"]))}' if t["due"] else "") if m]
        cards.append(f"""<li class="topic-card" id="topic-{e(t['id'])}" style="--c:{cat_color(t['category'])}">
        {tag(t)}
        <h4>{e(t['title'])}</h4>
        {f'<p>{e(t["note"])}</p>' if t['note'] else ''}
        {f'<p class="topic-meta">{" · ".join(meta)}</p>' if meta else ''}
        <a class="btn topic-claim" href="/contribute/?topic={e(t['id'])}#apply" data-topic-claim="{e(t['id'])}" data-topic-title="{e(t['title'])}">Claim this topic</a>
      </li>""")
    open_html = (f'<ul class="topic-cards">{"".join(cards)}</ul>' if cards else
                 '<p class="muted topic-empty">Every topic is taken right now. Suggest one in the form below.</p>')

    rows = []
    for t, stage in going:
        who = f'<span class="topic-who">{e(", ".join(t["writers"]))}</span>' if t["writers"] else ""
        due = f'<span class="topic-due">Due {e(short_date(t["due"]))}</span>' if t["due"] else ""
        rows.append(f"""<li class="topic-row" id="topic-{e(t['id'])}" style="--c:{cat_color(t['category'])}">
        <div class="topic-row-main">{tag(t)}<strong>{e(t['title'])}</strong>{who}</div>
        {topic_stage_meter(stage)}
        {due}
      </li>""")
    going_html = f"""
    <h3 class="topic-group">In progress</h3>
    <ul class="topic-rows">{"".join(rows)}</ul>""" if rows else ""

    links = []
    for t, _ in done:
        by = f' <span class="muted">by {e(", ".join(t["writers"]))}</span>' if t["writers"] else ""
        links.append(f'<li id="topic-{e(t["id"])}"><a href="/articles/{e(t["guide"])}/">{e(built[t["guide"]]["name"])}</a>{by}</li>')
    links = "".join(links)
    done_html = f"""
    <h3 class="topic-group">Published</h3>
    <ul class="topic-done">{links}</ul>""" if links else ""

    return f"""
  <section class="topics" id="topics" aria-labelledby="topics-h">
    <div class="topics-head">
      <h2 id="topics-h">Open topics</h2>
      <p class="muted">Guides we'd like written next. Claim one and you'll draft it with a faculty reviewer. An editor confirms each claim with you by email, then the guide moves through these stages on this board:</p>
      {topic_stage_meter(None)}
    </div>
    <h3 class="topic-group">Waiting for a writer</h3>
    {open_html}{going_html}{done_html}
  </section>"""


def build_contribute(topics: list[dict] | None = None, articles: list[dict] | None = None) -> str:
    opts = "".join(f'<option value="{e(t)}">{e(t)}</option>' for t in TRAINING_LEVELS)
    board = build_topics_board(topics or [], articles or [])
    return (head(f"Contribute · {SITE_NAME}",
                 "Write a guidewIRe procedure guide or join the editorial review board.",
                 "/contribute/")
            + f"""
<div class="wrap">
  <div class="page-head">
    <p class="eyebrow">Contribute</p>
    <h1>Help build guidewIRe</h1>
    <p class="lede">Every guide is written by trainees and reviewed by IR faculty. Tell us how you'd like to help and we'll be in touch.</p>
  </div>{board}
  <form class="apply" id="apply" data-apply novalidate>
    {'<h2 class="apply-title">Apply to write or review</h2>' if board else ''}
    <div class="apply-claim" data-apply-claim hidden>
      <span>Claiming <strong data-claim-title></strong></span>
      <button type="button" class="apply-claim-clear" data-claim-clear>Remove</button>
    </div>
    <fieldset class="apply-roles">
      <legend>I'd like to</legend>
      <label class="apply-role"><input type="radio" name="role" value="contributor" checked><span><strong>Write a guide</strong>Draft or co-write a procedure guide with a faculty reviewer.</span></label>
      <label class="apply-role"><input type="radio" name="role" value="editor"><span><strong>Join the editorial board</strong>For IR attendings: review guides for accuracy before they publish.</span></label>
      <label class="apply-role"><input type="radio" name="role" value="both"><span><strong>Both</strong>For IR attendings who want to write and review.</span></label>
    </fieldset>
    <div class="apply-grid">
      <label>Full name<input class="calc-input" name="name" autocomplete="name" maxlength="120" required></label>
      <label>Email<input class="calc-input" name="email" type="email" autocomplete="email" maxlength="253" required></label>
      <label>Training level<select class="calc-input" name="training" required><option value="" disabled selected>Choose one</option>{opts}</select></label>
      <label>Institution<input class="calc-input" name="institution" autocomplete="organization" maxlength="200" required></label>
    </div>
    <label>Procedures or topics you'd like to work on<textarea class="calc-input" name="interests" rows="3" maxlength="1000" placeholder="e.g. TIPS, Y90, pediatric IR"></textarea></label>
    <label>CV, LinkedIn or Doximity link <span class="muted">(optional)</span><input class="calc-input" name="link" type="url" maxlength="500" placeholder="https://"></label>
    <label>Anything else? <span class="muted">(optional)</span><textarea class="calc-input" name="message" rows="3" maxlength="2000"></textarea></label>
    <input class="apply-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button class="btn" type="submit">Send</button>
    <p class="signup-status" role="status" aria-live="polite"></p>
  </form>
</div>
""" + (f'<script src="{asset("topics.js")}" defer></script>' if board else "") + FOOT)


def build_privacy() -> str:
    """What the site collects, in plain language. The analytics section appears only
    while GA_MEASUREMENT_ID is set, so the page always matches what the site does."""
    contact = (f'email <a href="mailto:{e(CONTACT_EMAIL)}">{e(CONTACT_EMAIL)}</a>' if CONTACT_EMAIL
               else "reply to any email you've had from us")
    analytics = ""
    if GA_MEASUREMENT_ID.strip():
        analytics = """
  <section>
    <h2>Visitor statistics</h2>
    <p>We use Google Analytics to count visits: which pages are read, which calculators, walkthroughs and reading levels are opened, roughly where visitors are (country or city), what device and browser they use, and how they found the site. It sets cookies in your browser to tell new visits from returning ones. We never send it your email, your name or anything you type into a form, and we only look at the totals.</p>
    <p>Google processes this data under its own policies: see <a href="https://policies.google.com/technologies/partner-sites">how Google uses information from sites that use its services</a>. To opt out, block cookies for this site or install Google's <a href="https://tools.google.com/dlpage/gaoptout">Analytics opt-out add-on</a>.</p>
  </section>"""
    return (head(f"Privacy · {SITE_NAME}", "What the guidewIRe website collects and why.", "/privacy/")
            + f"""
<div class="wrap">
  <div class="page-head">
    <p class="eyebrow">Privacy</p>
    <h1>What we collect</h1>
    <p class="lede">guidewIRe is a free educational site run by a small team of physicians and trainees. You can read everything here without an account.</p>
  </div>
  <article class="prose">
  <section>
    <h2>Email sign-ups</h2>
    <p>If you sign up for updates, we store your email address, which form you used and when. We use it only to tell you about guidewIRe, such as the app's launch. It's kept in our Google Firebase database, which only the guidewIRe team can read.</p>
  </section>
  <section>
    <h2>guidewIRe Reads</h2>
    <p>If you subscribe to the weekly reading email on the <a href="/reading/">reading list</a>, we store your email address, what you chose to get (new papers, a seminal paper or both), when you signed up, and which issues we've sent you, so you get each seminal paper once and in order. We send it through Resend, an email delivery service, which receives your address and the email in order to deliver it. Every issue has an unsubscribe link; once you use it we stop sending and keep only a record that you unsubscribed, so we don't email you again.</p>
  </section>
  <section>
    <h2>Suggested edits</h2>
    <p>If you suggest an edit to a guide, we store the guide, the section and reading level you picked, any text you selected, your suggestion and source, your email if you gave one, and when you sent it, in the same database. The guidewIRe editors use it to review the guide and, if you left an email, to reply to you. This browser also remembers when you sent suggestions in the last hour, so it can pace repeat sends; that stays on your device. Google Analytics counts when the form is opened and sent, with the section and reading level, but never what you write.</p>
  </section>
  <section>
    <h2>Contributor applications</h2>
    <p>If you apply to write or review guides, we store what you enter on that form (name, email, training level, institution, interests, an optional link and message) in the same database, and use it to reply to you about contributing. If you claim a topic from the open topics board, the topic is saved with your application. The board shows a writer's name only after that writer has agreed.</p>
  </section>{analytics}
  <section>
    <h2>Saved and recently read guides</h2>
    <p>When you save a guide or read one, this browser remembers it, along with the section you reached, so the Articles page can show it under Your guides. The site keeps a few other small things in the same place, such as your preferred reading level. All of it stays in your browser's local storage: we never receive your lists or your progress.</p>
    <p>The Clear button under Your guides empties the recently read list, including the section you reached in each guide. Saved guides stay until you remove them there or the guide is taken off the site, and clearing your browsing data removes everything.</p>
  </section>
  <section>
    <h2>Content from other sites</h2>
    <p>Some guides include YouTube videos (in YouTube's privacy-enhanced mode) and figures and overview videos hosted on Google Drive, and IR Stepwise loads a 3D graphics library from Cloudflare's CDN. Those services receive a request from your browser when that content loads.</p>
  </section>
  <section>
    <h2>Your choices</h2>
    <p>We don't sell your information. To see or delete what you've sent us, or to stop getting updates, {contact} and we'll take care of it.</p>
    <p class="muted">Last updated {e(PRIVACY_UPDATED)}.</p>
  </section>
  </article>
</div>
""" + FOOT)


def build_404() -> str:
    return (head(f"Page not found · {SITE_NAME}", "This page doesn't exist.", "/404")
            + """
<div class="wrap"><div class="page-head">
  <p class="eyebrow">404</p>
  <h1>Page not found</h1>
  <p class="lede">That page doesn't exist, or it has moved.</p>
  <p style="margin-top:28px"><a class="btn" href="/">Go home</a> <a class="btn btn-ghost" href="/articles/">Browse articles</a></p>
</div></div>
""" + FOOT)


def write(path: Path, page: str) -> None:
    """Write a page, prefixing root-relative URLs with BASE for subfolder hosting."""
    # "Get updates" jumps to this page's sign-up form; pages without one send it to the home page's.
    if 'id="signup"' not in page:
        page = page.replace('class="nav-cta" href="#signup"', 'class="nav-cta" href="/#signup"')
    if BASE:
        page = re.sub(r'((?:href|src|data-calculators|data-peri)=")/(?!/)', rf"\1{BASE}/", page)
        page = page.replace("url('/assets/", f"url('{BASE}/assets/")
    path.write_text(page, encoding="utf-8")
    if path.name == "index.html":
        PAGES.append("/" + path.parent.relative_to(OUT).as_posix().strip(".") + ("/" if path.parent != OUT else ""))


RETIRED = {"pe-systemic-lysis": "pe-cdt"}  # retired guide -> where its old link goes
PAGES: list[str] = []  # every index.html written, for sitemap.xml


def write_search_index(articles: list[dict], supply: list[dict], new_papers: list[dict]) -> None:
    """assets/search.json for the site-wide search (static/search.js): one entry per page worth finding."""
    idx = []
    for a in articles:
        entry = {"t": a["name"], "k": "Guide", "u": f"/articles/{a['slug']}/", "d": plain(a["hy"].get("description", ""), 110),
                 # d is the short line shown; s has the whole summary, so this finds what the library search finds
                 "s": " ".join([a["category"], *authors_of(a["author"]), plain(a["hy"].get("description", ""), 10_000)])}
        # Indications (i) and other names (a) let search.js find a guide by the problem it treats and say why it matched.
        if indication_lines(a):
            entry["i"] = indication_lines(a)
        if guide_terms(a):
            entry["a"] = guide_terms(a)
        idx.append(entry)
    for it in supply:
        idx.append({"t": it.get("name", ""), "k": "Supply Room", "u": f"/supply-room/{it['_id']}/",
                    "d": it.get("subtitle") or plain(it.get("description", ""), 110),
                    "s": " ".join([it.get("subcategory", ""), it.get("manufacturer") or "", it.get("brandName") or "",
                                   *it.get("alternateNames", []), *it.get("tags", [])])})
    for pr in PERI.get("procedures", []):
        idx.append({"t": pr["name"], "k": "Guidelines", "u": f"/guidelines/?p={pr['id']}",
                    "d": "Bleeding risk, anticoagulant holds and antibiotic prophylaxis", "s": " ".join(pr.get("terms", []))})
    calcs = json.loads((STATIC / "calculators.json").read_text(encoding="utf-8"))
    for c in calcs.get("categories", []):
        for name in c.get("calculators", []):
            idx.append({"t": name, "k": "Calculator", "u": f"/calculators/?calc={quote(name)}", "d": f"{c['name']} calculator", "s": ""})
    idx.append({"t": "PE category (2026 AHA/ACC A–E)", "k": "Calculator", "u": "/calculators/?calc=pe-category",
                "d": "Classify acute pulmonary embolism", "s": "pulmonary embolism risk category"})
    # Papers open at their entry on the reading list (#p-<PMID>, see openPaperFromHash in site.js).
    seen = set()
    for kind, papers in (("Seminal paper", SEMINAL["papers"]), ("New paper", new_papers)):
        for p in papers:
            pmid = str(p.get("pmid") or "")
            if not pmid or pmid in seen:
                continue
            seen.add(pmid)
            dg = p.get("digest") or {}
            if kind == "New paper" and p.get("digestStatus") != "ok":
                dg = {}
            year = p.get("year") or (p.get("date") or "")[:4]
            idx.append({"t": p["title"], "k": kind, "u": f"/reading/#p-{pmid}", "d": f"{p.get('journal') or ''}, {year}".strip(", "),
                        "s": " ".join(x for x in [p.get("tag"), p.get("topic"), p.get("why"), dg.get("area"), dg.get("headline"),
                                                  dg.get("takeaway")] if x)})
    if quiz_count(supply) >= 4:
        idx.append({"t": "Name that device", "k": "Supply Room", "u": f"/supply-room/{QUIZ_PATH}/",
                    "d": "Photo quiz: name the device and pick its description", "s": "quiz test yourself devices supply room"})
    built = {a["slug"] for a in articles}
    wanted = [t for t in load_topics() if topic_stage(t, built) != "published"]
    if wanted:
        n_open = sum(t["stage"] == "open" for t in wanted)
        idx.append({"t": "Open topics", "k": "Page", "u": "/contribute/#topics",
                    "d": f"Guides waiting for a writer: {n_open} open to claim" if n_open else "Guides being written now",
                    "s": " ".join(["write a guide claim topic contribute", *(t["title"] for t in wanted)])})
    for u, t, d in (("/stepwise/", "IR Stepwise", "Interactive procedure walkthroughs"), ("/reading/", "Reading list", "Seminal IR papers and new research"),
                    ("/contribute/", "Contribute", "Write or review a guide")):
        idx.append({"t": t, "k": "Page", "u": u, "d": d, "s": ""})
    (OUT / "assets" / "search.json").write_text(json.dumps(idx, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def write_sitemap() -> None:
    # Case prep sheets are a view of their guide (noindex), so they stay out of the sitemap.
    urls = sorted({p.replace("//", "/") for p in PAGES if not p.endswith("/prep/")}, key=lambda u: (u.count("/"), u))
    (OUT / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "".join(f"  <url><loc>{SITE_URL}{BASE}{u}</loc><lastmod>{date.today().isoformat()}</lastmod></url>\n" for u in urls)
        + "</urlset>\n", encoding="utf-8")
    (OUT / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {SITE_URL}{BASE}/sitemap.xml\n", encoding="utf-8")


# ---------------------------------------------------------------- main

def main() -> None:
    parser = argparse.ArgumentParser(description="Build the guidewIRe website.")
    parser.add_argument("--firestore", action="store_true",
                        help=f"read procedures from Firestore ({FIREBASE_COLLECTION}) instead of articles/*.json")
    parser.add_argument("--collection", default=FIREBASE_COLLECTION)
    parser.add_argument("--base-path", default="",
                        help="serve from a subfolder, e.g. /guidewire.github.io (GitHub Pages project site)")
    parser.add_argument("--cred", default=None,
                        help="Firebase service-account key JSON (keep it outside the repo)")
    args = parser.parse_args()
    global BASE
    BASE = "/" + args.base_path.strip("/") if args.base_path.strip("/") else ""

    source = load_firestore(args.collection, args.cred) if args.firestore else load_local()
    if args.firestore:
        supply_src = load_firestore(SUPPLY_COLLECTION, args.cred)
    else:
        supply_src = [(p.stem, json.loads(p.read_text(encoding="utf-8"))) for p in sorted(SUPPLY_DIR.glob("*.json"))] if SUPPLY_DIR.is_dir() else []
    supply = []
    for sid, d in supply_src:
        if not isinstance(d, dict) or not d.get("name") or d.get("isActive") is False:
            continue
        d = {k: (v if not hasattr(v, "isoformat") else v.isoformat()) for k, v in d.items()}
        for k in ("sizes", "lengths", "diameters", "alternateNames", "altManufacturers", "tags", "indications",
                  "contraindications", "compatibleWith", "clinicalPearls", "techniqueTips", "warnings", "notes"):
            if not isinstance(d.get(k), list):
                d[k] = []
        d["_id"] = re.sub(r"[^A-Za-z0-9_-]", "-", sid)
        supply.append(d)
    print(f"Read {len(supply)} Supply Room items")
    set_supply_names(supply)
    print(f"Read {len(source)} procedures from " + (f"Firestore/{args.collection}" if args.firestore else "articles/"))

    articles = []
    skipped = []
    for stem, data in sorted(source, key=lambda x: x[0]):
        if not isinstance(data, dict):
            continue
        # Normalize: Firestore documents don't always carry every field.
        for k, default in (("name", ""), ("category", ""), ("iconName", ""), ("author", {}),
                           ("equipment", []), ("figures", []), ("videos", []), ("references", [])):
            if not isinstance(data.get(k), type(default)):
                data[k] = default
        for lvl, _, _ in LEVELS:
            if not isinstance(data.get(lvl), dict):
                data[lvl] = {}
        data["category"] = category_for(data["name"], data["category"])
        has_content = any(data[lvl].get("description") or data[lvl].get("steps") for lvl, _, _ in LEVELS)
        if not data["name"] or not has_content or data.get("published") is False:
            skipped.append(stem)
            continue
        data["slug"] = slugify(stem)
        data["_stem"] = stem
        articles.append(data)
    # Group by category, then name — same feel as the app's procedure list.
    articles.sort(key=lambda a: (category_rank(a["category"]), a["name"]))

    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "assets" / "icons").mkdir(parents=True)

    for f in STATIC.iterdir():
        if f.is_dir():
            shutil.copytree(f, OUT / "assets" / f.name)
        else:
            shutil.copy2(f, OUT / "assets" / f.name)
    shutil.copy2(LOGO, OUT / "assets" / "logo.png")
    if APP_ICON.exists():
        shutil.copy2(APP_ICON, OUT / "assets" / "app-icon.png")
    for a in articles:
        fname = icon_file(a)
        if fname:
            shutil.copy2(ICONS_DIR / fname, OUT / "assets" / "icons" / fname)

    write(OUT / "index.html", build_index(articles))
    (OUT / "articles").mkdir()
    write(OUT / "articles" / "index.html", build_library(articles))
    write(OUT / "404.html", build_404())
    if SUPPLY_ICONS.is_dir():
        shutil.copytree(SUPPLY_ICONS, OUT / "assets" / "supply")
    if SUPPLY_PHOTOS.is_dir():
        shutil.copytree(SUPPLY_PHOTOS, OUT / "assets" / "supply-photos", ignore=shutil.ignore_patterns("sources.json"))
    if supply:
        (OUT / "supply-room").mkdir()
        write(OUT / "supply-room" / "index.html", build_supply_index(supply))
        for it in supply:
            (OUT / "supply-room" / it["_id"]).mkdir()
            write(OUT / "supply-room" / it["_id"] / "index.html", build_supply_item(it, supply))
        if any(it["_id"] == QUIZ_PATH for it in supply):
            raise SystemExit(f"A Supply Room item has the id '{QUIZ_PATH}', which the quiz page uses; rename QUIZ_PATH in build.py.")
        if quiz_count(supply) >= 4:
            (OUT / "supply-room" / QUIZ_PATH).mkdir()
            write(OUT / "supply-room" / QUIZ_PATH / "index.html", build_supply_quiz(supply))
    (OUT / "calculators").mkdir()
    write(OUT / "calculators" / "index.html", build_calculators())
    (OUT / "guidelines").mkdir()
    write(OUT / "guidelines" / "index.html", build_periprocedural())
    reading_new, reading_by_id, reading_issues = load_reading(args.cred, args.firestore)
    guides = {a["_stem"]: (a["name"], f"/articles/{a['slug']}/") for a in articles}
    print(f"Reading list: {len(SEMINAL['papers'])} seminal papers, {len(reading_new)} new papers, {len(reading_issues)} issues")
    pages = [("", build_reading(reading_new, reading_issues, guides)), ("confirm", build_reading_action("confirm")),
             ("unsubscribe", build_reading_action("unsubscribe")), ("issues", build_issues_index(reading_issues, reading_by_id))]
    pages += [(f"issues/{it['id']}", build_issue(it, reading_by_id, guides)) for it in reading_issues]
    for sub, page in pages:
        (OUT / "reading" / sub).mkdir(parents=True, exist_ok=True)
        write(OUT / "reading" / sub / "index.html", page)
    (OUT / "contribute").mkdir()
    topics = load_topics()
    write(OUT / "contribute" / "index.html", build_contribute(topics, articles))
    (OUT / "privacy").mkdir()
    write(OUT / "privacy" / "index.html", build_privacy())
    if (STEPWISE / "index.html").exists():
        (OUT / "stepwise").mkdir()
        for sub in ("css", "js"):
            shutil.copytree(STEPWISE / sub, OUT / "stepwise" / sub)
        write(OUT / "stepwise" / "index.html", build_stepwise())
    (OUT / ".nojekyll").write_text("")  # serve files as-is on GitHub Pages

    for a in articles:
        # Local figures live in articles/<stem>_figures/figureN.(webp|png|jpg|mp4), matching figure order;
        # a video's still frame is figureN-poster.webp. They replace the Drive link of the same figure.
        figure_files: dict = {}
        fig_dir = ARTICLES_DIR / f"{a['_stem']}_figures"
        dest = OUT / "articles" / a["slug"]
        dest.mkdir(parents=True)
        if fig_dir.is_dir():
            for img in fig_dir.iterdir():
                m = re.match(r"figure(\d+)(-poster)?\.(png|jpe?g|webp|gif|mp4)$", img.name, re.I)
                if m:
                    shutil.copy2(img, dest / img.name)
                    figure_files[f"{m.group(1)}-poster" if m.group(2) else int(m.group(1))] = img.name
        write(dest / "index.html", build_article(a, figure_files))
        (dest / "prep").mkdir()
        write(dest / "prep" / "index.html", build_prep(a))

    # Retired guides: old links land on the guide that replaced them (not listed in the sitemap).
    for old, new in RETIRED.items():
        if not (OUT / "articles" / old).exists() and (OUT / "articles" / new).exists():
            (OUT / "articles" / old).mkdir(parents=True)
            url = f"{BASE}/articles/{new}/"
            (OUT / "articles" / old / "index.html").write_text(
                f'<!doctype html><meta charset="utf-8"><title>Moved</title><link rel="canonical" href="{SITE_URL}{url}">'
                f'<meta name="robots" content="noindex"><meta http-equiv="refresh" content="0; url={url}">'
                f'<p>This guide has moved to <a href="{url}">{url}</a>.</p>', encoding="utf-8")
    write_search_index(articles, supply, reading_new)
    write_sitemap()
    print(f"Built {len(articles)} articles -> {OUT.relative_to(ROOT)}" + (f" (base path {BASE})" if BASE else ""))
    if skipped:
        print(f"Skipped {len(skipped)} without content or unpublished: {', '.join(skipped)}")
    if BAD_CITATIONS:
        print(f"{len(BAD_CITATIONS)} citation(s) point past the reference list:")
        for b in dict.fromkeys(BAD_CITATIONS):
            print("   ", b)


if __name__ == "__main__":
    main()
