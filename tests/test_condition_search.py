"""Checks for finding a guide by the condition it treats (indications and other names in search).

Run: python3 -m unittest tests.test_condition_search

Builds the whole site from the placeholder guides in tests/fixtures/search/ into a temporary
folder, so it needs no Firestore key. The fixture text is test data, not guide content.
"""
import contextlib
import io
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402

FIXTURES = ROOT / "tests" / "fixtures" / "search"


def fixture(name: str) -> dict:
    a = json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))
    a.setdefault("slug", name)
    return a


class IndicationLines(unittest.TestCase):
    def test_all_levels_once_each(self):
        lines = build.indication_lines(fixture("uae"))
        self.assertEqual(lines, ["Symptomatic fibroids: heavy menstrual bleeding or bulk symptoms",
                                 "Adenomyosis", "Postpartum hemorrhage"])

    def test_labels_dropped(self):
        lines = build.indication_lines(fixture("test-embolization"))
        self.assertNotIn("Absolute:", lines)
        self.assertEqual(len(lines), 2)

    def test_no_indications(self):
        self.assertEqual(build.indication_lines(fixture("test-no-indications")), [])

    def test_long_lines_kept_whole(self):
        a = fixture("paracentesis")
        a["hy"]["indications"] = ["word " * 80 + "lastcondition"]
        self.assertTrue(build.indication_lines(a)[0].endswith("lastcondition"))

    def test_every_line_kept(self):
        a = fixture("paracentesis")
        a["hy"]["indications"] = [f"Indication {i}" for i in range(60)]
        for lvl in ("student", "clinician"):
            a[lvl]["indications"] = []
        self.assertEqual(len(build.indication_lines(a)), 60)


class GuideTerms(unittest.TestCase):
    def test_terms_from_guidelines_data(self):
        self.assertIn("fibroid", build.guide_terms(fixture("uae")))
        self.assertIn("ascites", build.guide_terms(fixture("paracentesis")))
        self.assertIn("TACE", build.guide_terms(fixture("tace")))

    def test_every_mapped_guide_has_terms(self):
        # Every guide named in periprocedural.json gets at least one other name.
        for name in build.PERI["guides"]:
            with self.subTest(guide=name):
                self.assertTrue(build.guide_terms({"name": name}))

    def test_shared_terms_stay_with_their_own_guide(self):
        terms = lambda name: build.guide_terms({"name": name})
        self.assertNotIn("liver biopsy", terms("Kidney Biopsy"))
        self.assertIn("kidney biopsy", terms("Kidney Biopsy"))
        self.assertEqual([n for n in build.PERI["guides"] if "Indigo" in terms(n)], ["PE Thrombectomy: Penumbra Indigo"])
        self.assertEqual([n for n in build.PERI["guides"] if "FlowTriever" in terms(n)], ["PE Thrombectomy: Inari FlowTriever"])

    def test_left_out_terms_exist(self):
        # A renamed guide or term would silently switch its exclusion off.
        procs = {p["id"]: p for p in build.PERI["procedures"]}
        for name, skip in build.NOT_THIS_GUIDE.items():
            have = {t for i in build.PERI["guides"][name] for t in procs[i]["terms"]}
            self.assertLessEqual(skip, have, name)

    def test_unmapped_guide(self):
        self.assertEqual(build.guide_terms(fixture("test-embolization")), [])

    def test_no_repeats(self):
        for name in build.PERI["guides"]:
            terms = build.guide_terms({"name": name})
            self.assertEqual(len(terms), len(set(terms)), name)


class Card(unittest.TestCase):
    def card(self, name, findable=True):
        return build.article_card(fixture(name), findable=findable)

    def test_card_carries_indications_and_terms(self):
        html = self.card("uae")
        self.assertIn('data-ind="Symptomatic fibroids', html)
        self.assertIn("Postpartum hemorrhage", re.search(r'data-ind="([^"]*)"', html).group(1))
        self.assertIn("data-terms=", html)
        self.assertIn('<p class="card-why" data-card-why hidden></p>', html)

    def test_indications_not_repeated_in_data_search(self):
        self.assertNotIn("postpartum", re.search(r'data-search="([^"]*)"', self.card("uae")).group(1))

    def test_homepage_card_unchanged(self):
        # The homepage cards have no search box, so they carry nothing extra.
        html = self.card("uae", findable=False)
        self.assertNotIn("data-ind=", html)
        self.assertNotIn("data-card-why", html)

    def test_card_without_indications(self):
        html = self.card("test-no-indications")
        self.assertNotIn("data-ind=", html)
        self.assertNotIn("data-terms=", html)

    def test_escaped(self):
        a = fixture("test-no-indications")
        a["hy"]["indications"] = ['Pain "rated" <8/10> & worse']
        html = build.article_card(a, findable=True)
        self.assertIn('data-ind="Pain &quot;rated&quot; &lt;8/10&gt; &amp; worse"', html)


class FullBuild(unittest.TestCase):
    """Build the site from the fixtures and check what search.js and site.js are given."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls.tmp.name) / "public"
        saved = (build.ARTICLES_DIR, build.OUT, build.BASE, sys.argv, build.ROOT, build.PAGES[:])
        # ROOT only shortens the "Built … ->" line at the end of the build.
        build.ARTICLES_DIR, build.OUT, sys.argv, build.ROOT = FIXTURES, cls.out, ["build.py"], Path(cls.tmp.name)
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                build.main()
        finally:
            build.ARTICLES_DIR, build.OUT, build.BASE, sys.argv, build.ROOT = saved[:5]
            build.PAGES[:] = saved[5]
        cls.index = json.loads((cls.out / "assets" / "search.json").read_text(encoding="utf-8"))

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def guide(self, name):
        return next(x for x in self.index if x["k"] == "Guide" and x["t"] == name)

    def test_index_has_indications_and_terms(self):
        uae = self.guide("Uterine Artery Embolization")
        self.assertIn("Postpartum hemorrhage", uae["i"])
        self.assertIn("fibroid", uae["a"])

    def test_index_leaves_out_empty_fields(self):
        g = self.guide("Placeholder Guide Without Indications")
        self.assertNotIn("i", g)
        self.assertNotIn("a", g)

    def test_index_has_the_whole_summary(self):
        # The result shows a short line, but a word further on still finds the guide, as in the library.
        g = self.guide("Placeholder Guide Without Indications")
        self.assertNotIn("zebrafish", g["d"])
        self.assertIn("zebrafish", g["s"])

    def test_index_size_reasonable(self):
        # Indications add a little to the file every visitor downloads on first search.
        self.assertLess((self.out / "assets" / "search.json").stat().st_size, 400_000)

    def test_match_js_loads_before_its_users(self):
        pages = [self.out / "index.html", self.out / "articles" / "index.html",
                 self.out / "articles" / "uae" / "index.html", self.out / "supply-room" / "index.html",
                 self.out / "stepwise" / "index.html"]
        for p in pages:
            if not p.exists():
                continue
            html = p.read_text(encoding="utf-8")
            with self.subTest(page=str(p.relative_to(self.out))):
                m = html.find("/assets/match.js")
                self.assertGreater(m, 0)
                self.assertLess(m, html.find("/assets/search.js"))
                if "/assets/site.js" in html:
                    self.assertLess(m, html.find("/assets/site.js"))
        self.assertTrue((self.out / "assets" / "match.js").exists())

    def test_library_placeholder_names_conditions(self):
        html = (self.out / "articles" / "index.html").read_text(encoding="utf-8")
        self.assertIn("Search procedures or conditions", html)


if __name__ == "__main__":
    unittest.main()
