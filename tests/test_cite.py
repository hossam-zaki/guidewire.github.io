"""Checks for the "Cite this guide" button in each guide's byline (static/cite.js writes the citation).

Run: python3 -m unittest tests.test_cite

Builds the whole site from the placeholder guides in tests/fixtures/cite/ into a temporary folder, so
it needs no Firestore key. The names there are made-up test data, not real contributors.
"""
import contextlib
import html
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

FIXTURES = ROOT / "tests" / "fixtures" / "cite"


class Byline(unittest.TestCase):
    def test_split_name(self):
        self.assertEqual(build.split_name("Morgan Faculty, MD, FSIR"), ("Morgan Faculty", ["MD", "FSIR"]))
        self.assertEqual(build.split_name("Alex  Trainee"), ("Alex Trainee", []))

    def test_names_and_credentials(self):
        out = build.byline(["Alex Trainee", "Morgan Faculty, MD, FSIR"])
        self.assertIn('<strong>Alex Trainee</strong></span>', out)
        self.assertIn('<strong>Morgan Faculty</strong><span class="cred">, MD, FSIR</span>', out)

    def test_cite_button_carries_names_without_credentials(self):
        out = build.byline(["Alex Trainee", "Morgan Faculty, MD, FSIR"])
        data = re.search(r'data-cite="([^"]*)"', out).group(1)
        self.assertEqual(json.loads(html.unescape(data)), ["Alex Trainee", "Morgan Faculty"])
        self.assertIn("hidden>", out)  # shown by cite.js only
        self.assertIn("cite.js", out)


class BuiltSite(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        out = Path(cls.tmp.name) / "public"
        saved = (build.ARTICLES_DIR, build.OUT, build.ROOT, list(sys.argv), build.BASE, list(build.PAGES))
        build.ARTICLES_DIR, build.OUT, build.ROOT = FIXTURES, out, out.parent
        sys.argv = ["build.py"]
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                build.main()
        finally:
            build.ARTICLES_DIR, build.OUT, build.ROOT, sys.argv, build.BASE, pages = saved
            build.PAGES[:] = pages
        cls.out = out

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_guide_has_the_button_and_address(self):
        page = (self.out / "articles/test-biopsy/index.html").read_text(encoding="utf-8")
        self.assertIn('class="cite-btn"', page)
        self.assertIn('rel="canonical" href="https://guidewireapp.com/articles/test-biopsy/"', page)

    def test_no_pages_about_people(self):
        """Hossam decided on 2026-12-30 not to publish contributor pages."""
        self.assertFalse((self.out / "contributors").exists())
        for f in self.out.rglob("*.html"):
            self.assertNotIn("/contributors/", f.read_text(encoding="utf-8"), f)
        self.assertNotIn("/contributors/", (self.out / "sitemap.xml").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
