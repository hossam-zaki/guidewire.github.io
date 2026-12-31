"""Checks for the case prep sheet (/articles/<slug>/prep/, build_prep() in build.py).

Run: python3 tests/test_prep.py   (the checks that read page structure need beautifulsoup4 and skip without it)

Builds the whole site from the placeholder guides in tests/fixtures/ into a temporary folder,
then reads the prep sheets and guide pages back.
"""
import json
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402

try:
    from bs4 import BeautifulSoup
except ImportError:  # pragma: no cover
    BeautifulSoup = None

FIXTURES = ROOT / "tests" / "fixtures"
PERI = json.loads((ROOT / "static" / "periprocedural.json").read_text(encoding="utf-8"))


class RenderList(unittest.TestCase):
    def test_no_boxes_without_check(self):
        self.assertNotIn("pc-box", build.render_list(["Labs: CBC", "Consent"]))

    def test_boxes_skip_labels_and_callouts(self):
        html = build.render_list(["Labs: CBC", "Medications:", "Hold warfarin", "Pearl: ask about allergies",
                                  "Imaging\n- MRI\n- Ultrasound"], "pc-check", check="workup-hy")
        self.assertEqual(html.count('class="pc-box"'), 3)
        ids = re.findall(r'data-check="(workup-hy-[0-9a-f]{8})"', html)
        self.assertEqual(len(set(ids)), 3)
        self.assertIn('<li class="list-label">Medications:</li>', html)
        self.assertIn('<li data-grouped class="callout callout-pearl"><strong>Pearl:</strong>', html)
        # the box is the item's first child, so prep.js can find the item it belongs to
        self.assertIn('<li data-grouped><input type="checkbox" class="pc-box" autocomplete="off" data-check="' + ids[1] + '"', html)

    def test_ids_follow_the_text_not_the_position(self):
        ids = lambda items: re.findall(r'data-check="([^"]+)"', build.render_list(items, check="equipment"))
        before, after = ids(["Sheath", "Snare"]), ids(["Microwire", "Sheath", "Snare (15 mm)"])
        self.assertEqual(after[1], before[0])      # moved, same item: its tick stays with it
        self.assertNotIn(before[1], after)         # edited: its tick is dropped
        self.assertNotEqual(ids(["Access:", "Sheath"]), ids(["Closure:", "Sheath"]))  # same words, other heading
        self.assertEqual(len(set(ids(["Gauze", "Gauze"]))), 2)  # the same line twice still gets two ids

    def test_label_is_escaped_and_whole(self):
        html = build.render_list(['Check "INR" < 1.5\n- repeat if on warfarin'], check="x")
        self.assertIn('aria-label="Check &quot;INR&quot; &lt; 1.5 - repeat if on warfarin"', html)


def peri_words(name):
    """The summary without the spans that keep a range on one line, so wording can be compared."""
    return re.sub(r'<span class="nb">(.*?)</span>', r"\1", build.peri_summary(name))


class PeriSummary(unittest.TestCase):
    def test_ranges_stay_on_one_line(self):
        html = build.peri_summary("Adrenal Vein Sampling")
        for r in ("2.0-3.0", "1.5-1.8"):
            self.assertIn(f'<span class="nb">{r}</span>', html)

    def test_every_linked_guide_shows_verified_sir_values(self):
        procs = {p["id"]: p for p in PERI["procedures"]}
        for guide, ids in PERI["guides"].items():
            with self.subTest(guide=guide):
                html = peri_words(guide)
                self.assertEqual(html.count('class="pc-peri-proc"'), len(ids))
                for i in ids:
                    p = procs[i]
                    risk = PERI["risk"].get(p["bleeding"]["risk"]) or PERI["risk"]["unclassified"]
                    self.assertIn(build.e(risk["label"]), html)
                    self.assertIn(f'href="/guidelines/?p={i}"', html)
                    self.assertIn("SIR 2019 Table 3", html)
                    if p["antibiotics"].get("first"):
                        self.assertIn(build.e(p["antibiotics"]["first"]), html)

    def test_uae_values(self):
        html = peri_words("Uterine Artery Embolization")
        self.assertIn("Low bleeding risk", html)
        self.assertIn("Transfuse if under 20 x10^9/L.", html)
        self.assertIn("<dt>Antibiotics</dt><dd>Recommended. First choice: Cefazolin 1-2 g IV.", html)

    def test_antibiotics_say_what_the_guidelines_page_says(self):
        # Regimens, allergy line and note, word for word: an allergy drug alone would read as the whole plan.
        procs = {p["id"]: p for p in PERI["procedures"]}
        for name, ids in PERI["guides"].items():
            html = peri_words(name)
            for a in (procs[i]["antibiotics"] for i in ids):
                for text in [*a.get("other", []), a.get("allergy", ""), a.get("note", "")]:
                    self.assertIn(build.e(text), html, name)
        html = peri_words("Acute Deep Venous Thrombosis")
        self.assertIn("No routine prophylaxis. Vancomycin if penicillin-allergic. "
                      "Cefazolin 1-2 g IV can be given to high-risk patients.", html)

    def test_both_threshold_sets_when_sir_does_not_name_the_procedure(self):
        name = next(n for n, ids in build.PERI["guides"].items() for p in build.PERI["procedures"]
                    if p["id"] in ids and p["bleeding"]["risk"] == "unclassified")
        html = peri_words(name)
        self.assertIn("<dt>If low risk</dt><dd>INR: correct to within 2.0-3.0. Platelets: transfuse if under 20 x10^9/L.</dd>", html)
        self.assertIn("<dt>If high risk</dt><dd>INR: correct to within 1.5-1.8. Platelets: transfuse if under 50 x10^9/L.</dd>", html)

    def test_chronic_liver_disease_thresholds(self):
        html = peri_words("Liver Ablation")
        self.assertIn("<dt>Chronic liver disease</dt><dd>INR: Under 2.5. Platelets: Over 30 x10^9/L. "
                      "Fibrinogen: Over 100 mg/dL. Thresholds are expert opinion. (SIR 2019 Table 4)</dd>", html)
        low = peri_words("Uterine Artery Embolization")
        self.assertIn("INR: Not applicable. Platelets: Over 20 x10^9/L.", low)
        self.assertNotIn("Under 2.5", low)

    def test_unverified_thresholds_are_left_out(self):
        peri = json.loads(json.dumps(build.PERI))
        peri["risk"]["low"]["verified"] = False
        with mock.patch.object(build, "PERI", peri):
            html = peri_words("Uterine Artery Embolization")
        self.assertIn("Low bleeding risk", html)
        self.assertNotIn("<dt>INR</dt>", html)
        self.assertNotIn("<dt>Platelets</dt>", html)

    def test_blank_item_does_not_break_the_list(self):
        html = build.render_list(["Labs", "  ", "Imaging"], "pc-check", check="workup-hy")
        self.assertEqual(html.count('class="pc-box"'), 2)

    def test_unverified_values_are_left_out(self):
        saved = json.loads(json.dumps(build.PERI))
        try:
            p = next(x for x in build.PERI["procedures"] if x["id"] == "uae")
            p["antibiotics"]["verified"] = False
            html = peri_words("Uterine Artery Embolization")
            self.assertNotIn("Antibiotics", html)
            p["bleeding"]["verified"] = False
            self.assertIn("isn't matched", peri_words("Uterine Artery Embolization"))
        finally:
            build.PERI.clear()
            build.PERI.update(saved)

    def test_unlinked_guide_points_to_guidelines_page(self):
        html = peri_words("No Such Guide")
        self.assertIn('href="/guidelines/"', html)
        self.assertNotIn("pc-peri-proc", html)


NEEDS_BS4 = unittest.skipIf(BeautifulSoup is None, "beautifulsoup4 not installed")


class BuiltSite(unittest.TestCase):
    """A full build from tests/fixtures/ (uae: linked to the guidelines; test-unmapped: not linked)."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix=".prep-test-", dir=ROOT))  # build prints OUT relative to the repo
        cls.saved = (build.OUT, build.ARTICLES_DIR, list(build.PAGES), sys.argv)
        build.OUT, build.ARTICLES_DIR = cls.tmp / "public", FIXTURES
        build.PAGES.clear()
        sys.argv = ["build.py"]
        build.main()

    @classmethod
    def tearDownClass(cls):
        build.OUT, build.ARTICLES_DIR, pages, sys.argv = cls.saved
        build.PAGES[:] = pages
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def html(self, rel):
        return (build.OUT / rel / "index.html").read_text(encoding="utf-8")

    def page(self, rel):
        return BeautifulSoup(self.html(rel), "html.parser")

    def test_guide_links_to_its_prep_sheet(self):
        for slug in ("uae", "test-unmapped"):
            # stepwise-cta: the guide's print styles hide this card
            self.assertIn(f'<a class="stepwise-cta prep-cta" href="/articles/{slug}/prep/">', self.html(f"articles/{slug}"))

    def test_prep_sheet_head_and_assets(self):
        html = self.html("articles/uae/prep")
        self.assertIn('<meta name="robots" content="noindex">', html)
        sheets = re.findall(r'<link rel="stylesheet" href="([^"?]+)', html)
        self.assertEqual(sheets, ["/assets/style.css", "/assets/prep.css"])  # prep.css must come last
        self.assertRegex(html, r'<script src="/assets/prep\.js\?v=[0-9a-f]{8}" defer></script>')
        self.assertTrue((build.OUT / "assets" / "prep.js").exists())
        self.assertTrue((build.OUT / "assets" / "prep.css").exists())

    def test_tick_box_ids(self):
        ids = re.findall(r'class="pc-box" autocomplete="off" data-check="([^"]+)"', self.html("articles/uae/prep"))
        self.assertEqual(len(ids), len(set(ids)), "tick box ids must be unique on the page")
        # 3 workup to-dos per level (a label and a Pearl get none) and 3 equipment items (one label)
        for prefix in ("workup-hy-", "workup-student-", "workup-clinician-", "equipment-"):
            self.assertEqual(len([i for i in ids if i.startswith(prefix)]), 3, prefix)

    @NEEDS_BS4
    def test_prep_sheet_controls(self):
        s = self.page("articles/uae/prep")
        self.assertEqual(s.h1.get_text(strip=True), "Uterine Artery Embolization")
        # the markup tests/prep.test.js models
        root = s.select_one("[data-prep]")
        self.assertEqual(root["data-prep"], "uae")
        self.assertIsNotNone(root.select_one("button[data-pc-print]"))
        self.assertTrue(root.select_one("button[data-pc-clear]").has_attr("hidden"))
        self.assertEqual(len(root.select("[data-level-btn]")), 3)

    @NEEDS_BS4
    def test_sections_in_order(self):
        s = self.page("articles/uae/prep")
        heads = [h.get_text(strip=True) for h in s.select(".pc-grid > section > h2")]
        self.assertEqual(heads, ["Indications", "Contraindications", "Before the case", "Guidelines: labs and antibiotics",
                                 "Equipment", "Steps", "After the case", "Watch for", "Notes"])

    @NEEDS_BS4
    def test_opens_at_high_yield(self):
        s = self.page("articles/uae/prep")
        root = s.select_one("[data-prep]")
        self.assertTrue(root.has_attr("data-level-root"))
        self.assertFalse(root.has_attr("data-level-remember"))  # the full guide's level choice isn't applied here
        self.assertEqual(s.select_one('[data-level-btn][aria-selected="true"]')["data-level-btn"], "hy")
        for sec in s.select(".pc-grid > section"):
            levels = sec.find_all(attrs={"data-level": True}, recursive=False)
            if levels:
                self.assertEqual([d["data-level"] for d in levels], ["hy", "student", "clinician"])
                self.assertEqual([d.has_attr("hidden") for d in levels], [False, True, True])

    @NEEDS_BS4
    def test_content_comes_from_the_level(self):
        s = self.page("articles/uae/prep")
        self.assertIn("HY indication one", s.select_one('.pc-grid [data-level="hy"]').get_text())
        self.assertIn("Clinician indication one", s.select_one('.pc-grid [data-level="clinician"]').get_text())

    @NEEDS_BS4
    def test_tick_boxes_lead_their_item(self):
        s = self.page("articles/uae/prep")
        for b in s.select(".pc-box"):
            self.assertIs(b.parent.contents[0], b)
            self.assertTrue(b.get("aria-label"))
        self.assertEqual(len(s.select("ol.steps .pc-box")), 0)

    @NEEDS_BS4
    def test_guidelines_box(self):
        s = self.page("articles/uae/prep")
        peri = s.select_one(".pc-peri")
        self.assertIn("Low bleeding risk", peri.get_text())
        self.assertEqual(peri.select_one(".pc-src a")["href"], "/guidelines/?p=uae")
        u = self.page("articles/test-unmapped/prep")
        self.assertEqual(u.select_one(".pc-peri a")["href"], "/guidelines/")

    @NEEDS_BS4
    def test_empty_lists_say_so(self):
        u = self.page("articles/test-unmapped/prep")
        secs = {h.get_text(strip=True): h.parent for h in u.select(".pc-grid > section > h2")}
        self.assertIn("Not specified.", secs["Equipment"].get_text())
        self.assertIn("Not specified.", secs["Before the case"].select_one('[data-level="hy"]').get_text())

    def test_citations_link_to_the_full_guide(self):
        self.assertIn('<a class="cite" href="/articles/uae/#ref-1"', self.html("articles/uae/prep"))
        self.assertNotIn('href="#ref-', self.html("articles/uae/prep"))
        self.assertEqual(build.BAD_CITATIONS, [])

    def test_kept_out_of_sitemap_and_search(self):
        sitemap = (build.OUT / "sitemap.xml").read_text(encoding="utf-8")
        self.assertIn("/articles/uae/</loc>", sitemap)
        self.assertNotIn("/prep/", sitemap)
        search = (build.OUT / "assets" / "search.json").read_text(encoding="utf-8")
        self.assertNotIn("/prep/", search)

    def test_base_path_prefixes_links(self):
        saved = build.BASE
        try:
            build.BASE = "/guidewire.github.io"
            a = json.loads((FIXTURES / "uae.json").read_text(encoding="utf-8"))
            a.update(slug="uae", category="GU")
            out = build.OUT / "base-test" / "index.html"
            out.parent.mkdir(parents=True)
            build.write(out, build.build_prep(a))
            html = out.read_text(encoding="utf-8")
            self.assertIn('href="/guidewire.github.io/articles/uae/"', html)
            self.assertIn('src="/guidewire.github.io/assets/prep.js?v=', html)
            self.assertIn("guidewireapp.com/guidewire.github.io/articles/uae/", html)
        finally:
            build.BASE = saved
            build.PAGES[:] = [p for p in build.PAGES if "base-test" not in p]


if __name__ == "__main__":
    unittest.main(verbosity=2)
