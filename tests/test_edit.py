"""Checks for "Suggest an edit" on guide pages (static/edit.js opens the form).

Run: python3 -m unittest tests.test_edit

Builds the whole site from the placeholder guides in tests/fixtures/cite/ into a temporary folder, so
it needs no Firestore key. The names there are made-up test data, not real contributors.
"""
import contextlib
import io
import re
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402

FIXTURES = ROOT / "tests" / "fixtures" / "cite"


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
        cls.guide = (out / "articles/test-drainage/index.html").read_text(encoding="utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_byline_button_hidden_until_the_script_runs(self):
        btn = re.search(r'<button type="button" class="cite-btn edit-btn"[^>]*>', self.guide).group(0)
        self.assertIn('data-edit-open="byline"', btn)
        self.assertIn(f'data-edit-contact="{build.CONTACT_EMAIL}"', btn)
        self.assertTrue(btn.endswith(" hidden>"))
        self.assertEqual(self.guide.count("/assets/edit.js?v="), 1)
        self.assertTrue((self.out / "assets" / "edit.js").exists())

    def test_end_of_guide_link_works_without_the_script(self):
        link = re.search(r'<a href="([^"]*)" data-edit-open="end">Suggest an edit</a>', self.guide)
        self.assertIsNotNone(link)
        self.assertEqual(link.group(1), "/contribute/?from=article:test-drainage")

    def test_sections_come_from_the_table_of_contents(self):
        """edit.js lists the sections from nav.toc; the Firestore rule must allow every one of them."""
        cfg = (ROOT / "static" / "config.js").read_text(encoding="utf-8")
        rule = cfg[cfg.index("match /edit_suggestions/{id}"):]
        allowed = set(re.findall(r"'(\w+)'", re.search(r"section in \[([^\]]*)\]", rule).group(1)))
        for f in (self.out / "articles").glob("*/index.html"):
            toc = re.search(r'<nav class="toc"[^>]*>(.*?)</nav>', f.read_text(encoding="utf-8"), re.S)
            if not toc:
                continue
            ids = set(re.findall(r'href="#([^"]+)"', toc.group(1)))
            self.assertTrue(ids, f)
            self.assertLessEqual(ids, allowed, f)

    def test_only_guides_get_it(self):
        for rel in ["index.html", "articles/index.html", "contribute/index.html", "privacy/index.html"]:
            self.assertNotIn("data-edit-open", (self.out / rel).read_text(encoding="utf-8"), rel)

    def test_privacy_page_explains_it(self):
        page = (self.out / "privacy/index.html").read_text(encoding="utf-8")
        self.assertIn("<h2>Suggested edits</h2>", page)

    def test_collection_configured(self):
        cfg = (ROOT / "static" / "config.js").read_text(encoding="utf-8")
        self.assertIn('editSuggestions: "edit_suggestions"', cfg)


class Subfolder(unittest.TestCase):
    def test_links_carry_the_base_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "public"
            saved = (build.ARTICLES_DIR, build.OUT, build.ROOT, list(sys.argv), build.BASE, list(build.PAGES))
            build.ARTICLES_DIR, build.OUT, build.ROOT = FIXTURES, out, out.parent
            sys.argv = ["build.py", "--base-path", "/guidewire.github.io"]
            try:
                with contextlib.redirect_stdout(io.StringIO()):
                    build.main()
            finally:
                build.ARTICLES_DIR, build.OUT, build.ROOT, sys.argv, build.BASE, pages = saved
                build.PAGES[:] = pages
            page = (out / "articles/test-drainage/index.html").read_text(encoding="utf-8")
            self.assertIn('src="/guidewire.github.io/assets/edit.js?v=', page)
            self.assertIn('href="/guidewire.github.io/contribute/?from=article:test-drainage" data-edit-open="end"', page)


if __name__ == "__main__":
    unittest.main()
