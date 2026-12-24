"""Checks that guide pages carry "Rehearse the steps" (static/rehearse.js).

Run: python3 tests/test_rehearse.py
"""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402

GUIDE = {
    "name": "Test Procedure", "category": "Venous", "slug": "test-procedure", "_stem": "test-procedure",
    "iconName": "", "author": {}, "equipment": [], "figures": [], "videos": [], "references": [],
    "hy": {"description": "A test guide.", "steps": ["Access the vein.", "Place the sheath.", "Close."]},
    "student": {"steps": ["Steps:", "Access the vein.", "Pearl: Use ultrasound."]},
    "clinician": {},
}


class RehearseOnGuides(unittest.TestCase):
    def setUp(self):
        self.page = build.build_article(dict(GUIDE), {})

    def test_bar_sits_in_technique_before_the_steps(self):
        tech = self.page.split('<section id="technique">', 1)[1].split("</section>", 1)[0]
        self.assertIn('data-rehearse data-guide="test-procedure" hidden', tech)
        self.assertLess(tech.index("data-rehearse"), tech.index('<ol class="steps">'))

    def test_script_loaded_once(self):
        self.assertEqual(self.page.count("/assets/rehearse.js?v="), 1)

    def test_controls_present(self):
        for hook in ("data-rh-start", "data-rh-next", "data-rh-stop", "data-rh-missed", "data-rh-status"):
            self.assertIn(hook, self.page)

    def test_steps_unchanged(self):
        # The feature only covers the guide's own steps in the browser; the HTML list is as before.
        self.assertIn(build.render_list(GUIDE["hy"]["steps"], "steps", ordered=True), self.page)


if __name__ == "__main__":
    unittest.main()
