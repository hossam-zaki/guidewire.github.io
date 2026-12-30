"""Checks for contributor pages (/contributors/) and the "Cite this guide" button.

Run: python3 -m unittest tests.test_contributors

Builds the whole site from the placeholder guides in tests/fixtures/contributors/ into a temporary
folder, so it needs no Firestore key. The names there are made-up test data, not real contributors.
"""
import contextlib
import html
import io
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

FIXTURES = ROOT / "tests" / "fixtures" / "contributors"


def guide(name: str, *authors: str) -> dict:
    return {"name": name, "slug": name.lower().replace(" ", "-"),
            "author": {f"author{i}": a for i, a in enumerate(authors, 1)}}


class People(unittest.TestCase):
    def test_one_person_however_spelled(self):
        people = build.contributors_of([guide("A", "Alex Trainee", "Morgan Faculty, MD"),
                                        guide("B", "Alex  Trainee", "morgan faculty, MD, FSIR"),
                                        guide("C", "Alex Trainee.", "Morgan Faculty, MD")])
        self.assertEqual([p["slug"] for p in people], ["alex-trainee", "morgan-faculty"])
        self.assertEqual([len(p["guides"]) for p in people], [3, 3])
        self.assertEqual(people[1]["full"], "Morgan Faculty, MD")  # the spelling most guides use

    def test_tie_goes_to_first_spelling(self):
        people = build.contributors_of([guide("A", "Morgan Faculty, MD, FSIR"), guide("B", "Morgan Faculty, MD")])
        self.assertEqual(people[0]["full"], "Morgan Faculty, MD, FSIR")
        self.assertEqual(people[0]["creds"], ["MD", "FSIR"])

    def test_named_twice_on_one_guide_counts_once(self):
        people = build.contributors_of([guide("A", "Alex Trainee", "Alex Trainee, MD")])
        self.assertEqual(len(people[0]["guides"]), 1)

    def test_empty_fields_skipped(self):
        self.assertEqual(build.contributors_of([guide("A", "", "  ")]), [])

    def test_slugs(self):
        self.assertEqual(build.contributor_slug("José Núñez-Test"), "jose-nunez-test")
        self.assertEqual(build.contributor_slug("O'Brien"), "o-brien")
        self.assertEqual(build.contributor_slug("李"), "contributor")

    def test_same_slug_two_people(self):
        people = build.contributors_of([guide("A", "Jo Smith"), guide("B", "Jo-Smith")])
        self.assertEqual([p["slug"] for p in people], ["jo-smith", "jo-smith-2"])

    def test_page_switched_off(self):
        old = set(build.CONTRIBUTOR_PAGES_OFF)
        build.CONTRIBUTOR_PAGES_OFF.add("Riley Resident")
        try:
            people = build.contributors_of([guide("A", "Riley  Resident, MD", "Alex Trainee")])
        finally:
            build.CONTRIBUTOR_PAGES_OFF.clear()
            build.CONTRIBUTOR_PAGES_OFF.update(old)
        self.assertEqual([p["slug"] for p in people], [None, "alex-trainee"])

    def test_surname_sort_key(self):
        self.assertEqual(build.surname("John Smith Jr."), "smith")
        self.assertEqual(build.surname("Sun Ho Ahn"), "ahn")

    def test_editor_match(self):
        old = list(build.EDITORS)
        build.EDITORS[:] = [("x", "Morgan Faculty, MD", "FSIR", "Placeholder University")]
        try:
            self.assertEqual(build.editor_entry("morgan  faculty")[3], "Placeholder University")
            self.assertIsNone(build.editor_entry("Alex Trainee"))
        finally:
            build.EDITORS[:] = old


class Byline(unittest.TestCase):
    def setUp(self):
        build.set_contributors(build.contributors_of([guide("A", "Alex Trainee", "Morgan Faculty, MD, FSIR")]))

    def tearDown(self):
        build.CONTRIBUTOR_SLUGS.clear()

    def test_names_link_to_pages(self):
        out = build.byline(["Alex Trainee", "Morgan Faculty, MD, FSIR", "Not Listed"])
        self.assertIn('<a href="/contributors/alex-trainee/">Alex Trainee</a>', out)
        self.assertIn('<a href="/contributors/morgan-faculty/">Morgan Faculty</a></strong><span class="cred">, MD, FSIR</span>', out)
        self.assertIn("<strong>Not Listed</strong>", out)

    def test_cite_button_carries_names_without_credentials(self):
        out = build.byline(["Alex Trainee", "Morgan Faculty, MD, FSIR"])
        data = re.search(r'data-cite="([^"]*)"', out).group(1)
        self.assertEqual(json.loads(html.unescape(data)), ["Alex Trainee", "Morgan Faculty"])
        self.assertIn("hidden>", out)  # shown by cite.js only
        self.assertIn("cite.js", out)

    def test_no_button_when_asked(self):
        self.assertNotIn("data-cite", build.byline(["Alex Trainee"], cite=False))


def build_site(tmp: str, articles: Path) -> Path:
    out = Path(tmp) / "public"
    saved = (build.ARTICLES_DIR, build.OUT, build.ROOT, list(sys.argv), build.BASE, list(build.PAGES))
    build.ARTICLES_DIR, build.OUT, build.ROOT = articles, out, out.parent
    sys.argv = ["build.py"]
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            build.main()
    finally:
        build.ARTICLES_DIR, build.OUT, build.ROOT, sys.argv, build.BASE, pages = saved
        build.PAGES[:] = pages
        build.CONTRIBUTOR_SLUGS.clear()
    return out


class NoPages(unittest.TestCase):
    def test_index_exists_with_nobody_listed(self):
        """The footer and home page link to /contributors/ even when no one has a page."""
        off = {"Alex Trainee", "Riley Resident", "Morgan Faculty"}
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as src:
            shutil.copy(FIXTURES / "test-drainage.json", src)
            with mock.patch.object(build, "CONTRIBUTOR_PAGES_OFF", off):
                out = build_site(tmp, Path(src))
            self.assertTrue((out / "contributors" / "index.html").is_file())
            self.assertEqual([p.name for p in (out / "contributors").iterdir()], ["index.html"])


class BuiltSite(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = build_site(cls.tmp.name, FIXTURES)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def read(self, rel: str) -> str:
        return (self.out / rel).read_text(encoding="utf-8")

    def test_a_page_per_person(self):
        pages = sorted(p.name for p in (self.out / "contributors").iterdir() if p.is_dir())
        self.assertIn("alex-trainee", pages)
        self.assertIn("jose-nunez-test", pages)
        self.assertNotIn("hidden-author", pages)  # only on an unpublished guide
        self.assertEqual(len(pages), 11)

    def test_person_page_lists_their_guides_only(self):
        page = self.read("contributors/riley-resident/index.html")
        self.assertIn("Placeholder Drainage Guide", page)
        self.assertIn("Placeholder Guide With Eight Authors", page)
        self.assertNotIn("Placeholder Biopsy Guide", page)
        self.assertIn("Contributor to 2 guidewIRe procedure guides.", page)
        data = json.loads(html.unescape(re.search(r'data-cite-all="([^"]*)"', page).group(1)))
        self.assertEqual([g["t"] for g in data], ["Placeholder Drainage Guide", "Placeholder Guide With Eight Authors"])
        self.assertEqual(data[0]["u"], "https://guidewireapp.com/articles/test-drainage/")
        self.assertEqual(data[0]["a"], ["Alex Trainee", "Riley Resident", "Morgan Faculty"])

    def test_one_guide_wording(self):
        page = self.read("contributors/casey-one/index.html")
        self.assertIn("Contributor to 1 guidewIRe procedure guide.", page)
        self.assertIn("Copy citation<", page)

    def test_no_claims_beyond_the_guides(self):
        page = self.read("contributors/morgan-faculty/index.html")
        self.assertNotIn("Editorial Review Board", page)  # not a board member in this data
        self.assertNotIn("<img", page.split("<main", 1)[1].split("</main>", 1)[0])

    def test_index_lists_everyone_by_surname(self):
        page = self.read("contributors/index.html")
        names = re.findall(r'<a href="/contributors/[^"]+/">([^<]+)', page)
        self.assertEqual(names[0], "Morgan Faculty")
        self.assertEqual(names[-1], "Drew Two")
        self.assertEqual(len(names), 11)

    def test_guide_byline_links_and_cite(self):
        page = self.read("articles/test-biopsy/index.html")
        self.assertIn('<a href="/contributors/jose-nunez-test/">José Núñez-Test</a>', page)
        self.assertIn('class="cite-btn"', page)
        self.assertIn('rel="canonical" href="https://guidewireapp.com/articles/test-biopsy/"', page)

    def test_home_one_line_per_person(self):
        page = self.read("index.html")
        authors = re.search(r'<ul class="authors">(.*?)</ul>', page).group(1)
        self.assertEqual(authors.count("Alex Trainee"), 1)
        self.assertEqual(authors.count("Morgan Faculty"), 1)
        self.assertIn('href="/contributors/"', page)

    def test_footer_link_and_sitemap(self):
        self.assertIn('<a href="/contributors/">Contributors</a>', self.read("privacy/index.html"))
        sitemap = self.read("sitemap.xml")
        self.assertIn("/contributors/</loc>", sitemap)
        self.assertIn("/contributors/alex-trainee/</loc>", sitemap)


if __name__ == "__main__":
    unittest.main()
