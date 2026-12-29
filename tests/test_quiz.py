"""Checks for Name that device, the Supply Room photo quiz at /supply-room/quiz/.

Run: python3 -m unittest tests.test_quiz

Builds the whole site from the placeholder devices in tests/fixtures/quiz/ (and the placeholder
guides in tests/fixtures/search/) into a temporary folder, so it needs no Firestore key. The
fixture text is test data written for these checks, not Supply Room content.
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

FIXTURES = ROOT / "tests" / "fixtures" / "quiz"


def item(sid: str) -> dict:
    d = json.loads((FIXTURES / f"{sid}.json").read_text(encoding="utf-8"))
    for k in ("indications", "clinicalPearls", "sizes", "alternateNames", "tags"):
        d.setdefault(k, [])
    d["_id"] = sid
    return d


class QuizText(unittest.TestCase):
    def test_markdown_and_citations_dropped(self):
        self.assertEqual(build.quiz_text("Selecting **renal** branches [3]"), "Selecting renal branches")
        self.assertEqual(build.quiz_text("Embolization [2, 4]"), "Embolization")

    def test_label_colon_dropped(self):
        self.assertEqual(build.quiz_text("Indications:"), "Indications")

    def test_long_text_shortened_on_a_word(self):
        t = build.quiz_text("word " * 60, 40)
        self.assertLessEqual(len(t), 40)
        self.assertTrue(t.endswith("…"))


class QuizUse(unittest.TestCase):
    def test_first_indication(self):
        self.assertEqual(build.quiz_use(item("rosen")), "Exchanges where a curled tip protects the vessel")

    def test_subtitle_when_no_indication(self):
        it = item("rosen")
        it["indications"] = []
        self.assertEqual(build.quiz_use(it), "J-tipped exchange wire")

    def test_subtitle_when_indication_too_long(self):
        it = item("rosen")
        it["indications"] = ["very long " * 30]
        self.assertEqual(build.quiz_use(it), "J-tipped exchange wire")

    def test_maker_before_a_bullet_dropped(self):
        it = item("rosen")
        it["indications"], it["subtitle"] = [], "SomeMaker • Resorbable beads"
        self.assertEqual(build.quiz_use(it), "Resorbable beads")

    def test_description_sentence_last(self):
        it = item("rosen")
        it["indications"], it["subtitle"] = [], ""
        it["description"] = "A stiff wire with a J tip. It is used for exchanges."
        self.assertEqual(build.quiz_use(it), "A stiff wire with a J tip.")

    def test_nothing_to_say(self):
        it = item("rosen")
        it["indications"], it["subtitle"] = [], ""
        self.assertEqual(build.quiz_use(it), "")


class QuizItems(unittest.TestCase):
    def setUp(self):
        self.items = [item(p.stem) for p in sorted(FIXTURES.glob("*.json")) if p.stem != "retired_device"]
        self.qs = build.quiz_items(self.items)
        self.ids = [q["id"] for q in self.qs]

    def test_needs_a_photo(self):
        self.assertNotIn("gelfoam", self.ids)  # no photo in assets/supply-photos
        for q in self.qs:
            self.assertTrue((ROOT / "assets" / "supply-photos" / q["img"].split("/")[-1].split("?")[0]).exists())

    def test_imaging_concepts_left_out(self):
        self.assertNotIn("flow_stasis", self.ids)

    def test_needs_a_use(self):
        no_use = item("rosen")
        no_use["indications"], no_use["subtitle"] = [], ""
        self.assertNotIn("rosen", [q["id"] for q in build.quiz_items([no_use])])

    def test_ordered_by_supply_room_shelf(self):
        order = [c for c, _ in build.SUPPLY_CATEGORIES]
        ranks = [order.index(q["cat"]) for q in self.qs]
        self.assertEqual(ranks, sorted(ranks))

    def test_every_field_filled(self):
        for q in self.qs:
            for k in ("id", "name", "cat", "use", "img", "url", "credit", "site", "src"):
                with self.subTest(device=q["id"], field=k):
                    self.assertTrue(q[k])


class QuizDontAsk(unittest.TestCase):
    """Devices whose photo shows their name are kept as wrong choices but never asked."""

    def test_flag(self):
        qs = {q["id"]: q["ask"] for q in build.quiz_items([item("simmons_1"), item("angioseal"), item("rosen")])}
        self.assertEqual(qs, {"simmons_1": False, "angioseal": False, "rosen": True})

    def test_no_photo_is_asked_twice(self):
        photos = ROOT / "assets" / "supply-photos"
        seen = {}
        for sid, src in build.SUPPLY_PHOTO_SOURCES.items():
            if sid not in build.QUIZ_DONT_ASK and (photos / src["image"]).exists():
                seen.setdefault((photos / src["image"]).read_bytes(), []).append(sid)
        self.assertEqual([ids for ids in seen.values() if len(ids) > 1], [])

    def test_count_leaves_them_out(self):
        self.assertEqual(build.quiz_count([item("simmons_1"), item("rosen"), item("bentson")]), 2)

    def test_listed_ids_are_supply_room_devices(self):
        photos = {p.stem for p in (ROOT / "assets" / "supply-photos").iterdir()}
        self.assertEqual(build.QUIZ_DONT_ASK - photos, set())


class QuizOverlaps(unittest.TestCase):
    """Choices that would also be right are listed on each device, so quiz.js never offers them as wrong."""

    def device(self, sid: str, **changes) -> dict:
        it = item("viabahn")  # any item with a photo will do; quiz_items() looks the photo up by _id
        it.update({"_id": sid, "name": sid, "indications": [], "subtitle": f"use of {sid}"}, **changes)
        return it

    def lists(self, *items) -> dict:
        return {q["id"]: q for q in build.quiz_items(list(items))}

    def test_names_that_fit_the_same_photo(self):
        q = self.lists(self.device("covered_stent"), self.device("viabahn"), self.device("rosen"))
        self.assertEqual(q["covered_stent"]["notName"], ["viabahn"])
        self.assertEqual(q["viabahn"]["notName"], ["covered_stent"])
        self.assertEqual(q["rosen"]["notName"], [])

    def test_uses_true_of_each_other(self):
        q = self.lists(self.device("perclose"), self.device("flow_stasis"), self.device("rosen"))
        self.assertEqual(q["perclose"]["notUse"], ["flow_stasis"])
        self.assertEqual(q["rosen"]["notUse"], [])

    def test_general_use_is_never_wrong(self):
        q = self.lists(self.device("roadrunner"), self.device("cobra"), self.device("rosen"))
        self.assertCountEqual(q["rosen"]["notUse"], ["cobra", "roadrunner"])

    def test_own_later_indication_is_not_wrong(self):
        q = self.lists(self.device("angioseal", indications=["Selecting **veins**"]),
                       self.device("rosen", indications=["Exchanges", "Selecting veins [2]"]))
        self.assertEqual(q["rosen"]["notUse"], ["angioseal"])
        self.assertEqual(q["angioseal"]["notUse"], [])

    def test_no_device_overlaps_itself(self):
        for sid in {x for g in build.QUIZ_SAME_USE + build.QUIZ_SAME_NAME for x in g}:
            self.assertNotIn(sid, build.quiz_overlaps(sid, build.QUIZ_SAME_USE) | build.quiz_overlaps(sid, build.QUIZ_SAME_NAME))

    def test_listed_ids_are_supply_room_devices(self):
        photos = {p.stem for p in (ROOT / "assets" / "supply-photos").iterdir()}
        listed = build.QUIZ_GENERAL_USE | {x for g in build.QUIZ_SAME_USE + build.QUIZ_SAME_NAME for x in g}
        self.assertEqual(listed - photos, set())


class QuizPage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls.tmp.name) / "public"
        saved = (build.ARTICLES_DIR, build.SUPPLY_DIR, build.OUT, build.BASE, sys.argv, build.ROOT, build.PAGES[:])
        build.ARTICLES_DIR, build.SUPPLY_DIR = ROOT / "tests" / "fixtures" / "search", FIXTURES
        build.OUT, sys.argv, build.ROOT = cls.out, ["build.py"], Path(cls.tmp.name)
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                build.main()
        finally:
            build.ARTICLES_DIR, build.SUPPLY_DIR, build.OUT, build.BASE, sys.argv, build.ROOT = saved[:6]
            build.PAGES[:] = saved[6]
        cls.html = (cls.out / "supply-room" / "quiz" / "index.html").read_text(encoding="utf-8")
        m = re.search(r"<script type=\"application/json\" data-quiz-data>(.*?)</script>", cls.html, re.S)
        cls.data = json.loads(m.group(1))

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_page_built_with_its_script(self):
        self.assertIn("/assets/quiz.js?v=", self.html)
        self.assertTrue((self.out / "assets" / "quiz.js").exists())

    def test_inactive_device_left_out(self):
        self.assertNotIn("retired_device", [q["id"] for q in self.data])
        self.assertFalse((self.out / "supply-room" / "retired_device").exists())

    def test_every_photo_and_page_exists(self):
        for q in self.data:
            with self.subTest(device=q["id"]):
                self.assertTrue((self.out / q["img"].lstrip("/").split("?")[0]).exists())
                self.assertTrue((self.out / q["url"].lstrip("/") / "index.html").exists())

    def test_category_chips_need_four_devices(self):
        chips = re.findall(r'data-quiz-cat="([^"]+)"', self.html)
        self.assertEqual(chips[0], "all")
        counts = {}
        for q in (q for q in self.data if q["ask"]):
            counts[q["cat"]] = counts.get(q["cat"], 0) + 1
        self.assertEqual(set(chips[1:]), {c for c, n in counts.items() if n >= 4})

    def test_supply_room_links_to_quiz(self):
        html = (self.out / "supply-room" / "index.html").read_text(encoding="utf-8")
        self.assertIn('href="/supply-room/quiz/"', html)
        asked = sum(q["ask"] for q in self.data)
        self.assertLess(asked, len(self.data))
        self.assertIn(f"A photo quiz on {asked} devices", html)

    def test_in_search_and_sitemap(self):
        idx = json.loads((self.out / "assets" / "search.json").read_text(encoding="utf-8"))
        self.assertIn("/supply-room/quiz/", [x["u"] for x in idx])
        self.assertIn("/supply-room/quiz/", (self.out / "sitemap.xml").read_text(encoding="utf-8"))

    def test_data_cannot_close_its_script_tag(self):
        it = item("rosen")
        it["subtitle"] = "</script><b>x</b>"
        page = build.build_supply_quiz([it])
        data = page.split("data-quiz-data>", 1)[1].split("</script>", 1)[0]
        self.assertEqual(json.loads(data)[0]["about"], "</script><b>x</b>")


class QuizIdClash(unittest.TestCase):
    def test_item_named_quiz_stops_the_build(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "supply"
            src.mkdir()
            (src / "quiz.json").write_text(json.dumps({"name": "Quiz", "category": "Wires"}), encoding="utf-8")
            saved = (build.ARTICLES_DIR, build.SUPPLY_DIR, build.OUT, build.BASE, sys.argv, build.ROOT, build.PAGES[:])
            build.ARTICLES_DIR, build.SUPPLY_DIR = ROOT / "tests" / "fixtures" / "search", src
            build.OUT, sys.argv, build.ROOT = Path(tmp) / "public", ["build.py"], Path(tmp)
            try:
                with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(SystemExit):
                    build.main()
            finally:
                build.ARTICLES_DIR, build.SUPPLY_DIR, build.OUT, build.BASE, sys.argv, build.ROOT = saved[:6]
                build.PAGES[:] = saved[6]


if __name__ == "__main__":
    unittest.main()
