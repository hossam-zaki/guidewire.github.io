"""Checks for Your guides' markup: the Save button on guides and the panel on the home and Articles pages.

Run: python3 -m unittest tests.test_saved

Builds the whole site from the placeholder guides in tests/fixtures/saved/ into a temporary folder,
so it needs no Firestore key. The behaviour itself is checked in tests/saved.test.js and
tests/saved_dom.test.js.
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

FIXTURES = ROOT / "tests" / "fixtures" / "saved"


def build_site(base_path: str = "") -> Path:
    out = Path(tempfile.mkdtemp(prefix="gw-saved-")) / "public"
    saved = (build.ARTICLES_DIR, build.OUT, build.ROOT, build.BASE, sys.argv, list(build.PAGES))
    try:
        build.ARTICLES_DIR, build.OUT, build.ROOT = FIXTURES, out, out.parent
        sys.argv = ["build.py"] + (["--base-path", base_path] if base_path else [])
        build.PAGES.clear()
        with contextlib.redirect_stdout(io.StringIO()):
            build.main()
    finally:
        build.ARTICLES_DIR, build.OUT, build.ROOT, build.BASE, sys.argv, pages = saved
        build.PAGES[:] = pages
    return out


class YourGuides(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = build_site()
        cls.home = (cls.out / "index.html").read_text(encoding="utf-8")
        cls.library = (cls.out / "articles" / "index.html").read_text(encoding="utf-8")
        cls.guide = (cls.out / "articles" / "test-venous-guide" / "index.html").read_text(encoding="utf-8")
        cls.privacy = (cls.out / "privacy" / "index.html").read_text(encoding="utf-8")

    def test_panel_hidden_until_the_script_fills_it(self):
        for page in (self.home, self.library):
            box = re.search(r"<section class=\"your-guides\"[^>]*>", page).group(0)
            self.assertIn(" hidden", box)

    def test_library_prunes_home_does_not(self):
        self.assertIn('id="your-guides" data-your-guides data-yg-prune', self.library)
        self.assertIn('data-your-guides>', self.home)
        self.assertNotIn("data-yg-prune", self.home)

    def test_panel_above_the_card_grid(self):
        for page in (self.home, self.library):
            self.assertLess(page.index("data-your-guides"), page.index('<div class="cards">'))

    def test_library_panel_above_search(self):
        self.assertLess(self.library.index("data-your-guides"), self.library.index("data-article-search"))

    def test_status_line_outside_the_hidden_box(self):
        root = self.library[self.library.index("data-your-guides"):]
        self.assertLess(root.index("data-yg-status"), root.index("data-yg-box"))

    def test_save_buttons(self):
        btns = re.findall(r"<button[^>]*data-guide-save[^>]*>", self.guide)
        self.assertEqual(len(btns), 2)  # sticky bar, and under the title for phones
        for btn in btns:
            self.assertIn('data-guide="test-venous-guide"', btn)
            self.assertIn('data-name="Test Venous Guide"', btn)
            self.assertIn('data-cat="Venous"', btn)
            self.assertIn(f'data-color="{build.CATEGORY_COLORS["Venous"]}"', btn)
            self.assertIn('aria-pressed="false"', btn)
            self.assertIn(" hidden", btn)  # shown by saved.js only where storage works

    def test_one_in_the_sticky_level_bar_one_in_the_head(self):
        head = self.guide[self.guide.index('<div class="article-head"'):self.guide.index('<div class="level-bar">')]
        bar = self.guide[self.guide.index('<div class="level-bar">'):self.guide.index('<div class="wrap article-grid">')]
        self.assertIn("guide-save-head", head)
        self.assertIn("guide-save-bar", bar)
        self.assertIn("data-guide-save-hint", bar)

    def test_script_once_per_page_and_versioned(self):
        for page in (self.home, self.library, self.guide):
            tags = re.findall(r'<script src="/assets/saved\.js\?v=[0-9a-f]{8}" defer></script>', page)
            self.assertEqual(len(tags), 1)
        self.assertTrue((self.out / "assets" / "saved.js").exists())

    def test_names_escaped_in_attributes(self):
        a = json.loads((FIXTURES / "test-gu-guide.json").read_text(encoding="utf-8"))
        a.update(slug="x", name='Quote " and <tag>', category="GU")
        html = build.save_button(a, "#CFAE55") + build.save_button(a, "#CFAE55", "head")
        self.assertEqual(html.count('data-name="Quote &quot; and &lt;tag&gt;"'), 2)

    def test_privacy_page_says_what_is_kept(self):
        self.assertIn("Saved and recently read guides", self.privacy)
        self.assertIn("we never receive your lists or your progress", self.privacy)
        self.assertIn("Clear button under Your guides empties the recently read list", self.privacy)
        self.assertIn("Saved guides stay until you remove them", self.privacy)
        self.assertIn(build.PRIVACY_UPDATED, self.privacy)

    def test_other_pages_untouched(self):
        for rel in ("calculators", "guidelines", "privacy", "contribute"):
            page = (self.out / rel / "index.html").read_text(encoding="utf-8")
            self.assertNotIn("saved.js", page)


class SubfolderBuild(unittest.TestCase):
    def test_links_get_the_base_path(self):
        out = build_site("/guidewire.github.io")
        guide = (out / "articles" / "test-gu-guide" / "index.html").read_text(encoding="utf-8")
        self.assertIn('href="/guidewire.github.io/articles/#your-guides"', guide)
        self.assertIn('src="/guidewire.github.io/assets/saved.js?v=', guide)


if __name__ == "__main__":
    unittest.main()
