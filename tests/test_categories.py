"""The site files each guide under the same category as the app.

Run: python3 tests/test_categories.py

Categories come from the app's lib/constants/procedure_categories.dart, which
sync_from_app.py copies to static/categories.json.
"""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402
from tests.test_icons import GUIDES  # noqa: E402


class Categories(unittest.TestCase):
    def test_seven_categories_each_with_a_colour(self):
        self.assertEqual(len(build.CATEGORIES["all"]), 7)
        self.assertEqual(set(build.CATEGORY_COLORS), set(build.CATEGORIES["all"]))

    def test_every_guide_has_a_place(self):
        for name, _, _ in GUIDES:
            with self.subTest(name=name):
                self.assertIn(name, build.CATEGORIES["byProcedure"])
                self.assertIn(build.category_for(name, "Trauma"), build.CATEGORIES["all"])

    def test_older_firestore_categories_are_mapped(self):
        self.assertEqual(build.category_for("New guide", "Hepatobiliary"), "Abdominal/GI")
        self.assertEqual(build.category_for("New guide", "Hepatobiliary/Portal"), "Abdominal/GI")
        self.assertEqual(build.category_for("New guide", "GU/Pelvic"), "GU")
        self.assertEqual(build.category_for("New guide", "Venous"), "Venous")


if __name__ == "__main__":
    unittest.main(verbosity=1)
