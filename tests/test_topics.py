"""Checks for the open topics board on /contribute/ (build.py build_topics_board, static/topics.js).

Run: python3 -m unittest tests.test_topics

Builds the whole site from the placeholder guides in tests/fixtures/cite/ with the placeholder topics in
tests/fixtures/topics/, so it needs no Firestore key. The names there are made-up test data.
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

GUIDES = ROOT / "tests" / "fixtures" / "cite"
TOPICS = ROOT / "tests" / "fixtures" / "topics" / "topics.json"


def build_site(out: Path, topics: Path = TOPICS, base: str = "") -> None:
    saved = (build.ARTICLES_DIR, build.OUT, build.ROOT, build.TOPICS_FILE, list(sys.argv), build.BASE, list(build.PAGES))
    build.ARTICLES_DIR, build.OUT, build.ROOT, build.TOPICS_FILE = GUIDES, out, out.parent, topics
    sys.argv = ["build.py"] + (["--base-path", base] if base else [])
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            build.main()
    finally:
        build.ARTICLES_DIR, build.OUT, build.ROOT, build.TOPICS_FILE, sys.argv, build.BASE, pages = saved
        build.PAGES[:] = pages


class Board(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls.tmp.name) / "public"
        build_site(cls.out)
        cls.page = (cls.out / "contribute/index.html").read_text(encoding="utf-8")
        cls.board = cls.page[cls.page.index('<section class="topics"'):cls.page.index("</section>", cls.page.index('<section class="topics"'))]

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def card(self, tid):
        m = re.search(rf'<li class="topic-card" id="topic-{tid}".*?</li>', self.board, re.S)
        return m.group(0) if m else ""

    def test_board_sits_above_the_form(self):
        self.assertLess(self.page.index('id="topics"'), self.page.index('<form class="apply" id="apply"'))
        self.assertIn('<h2 class="apply-title">Apply to write or review</h2>', self.page)

    def test_open_topics_have_a_claim_link_that_works_without_the_script(self):
        card = self.card("test-open")
        self.assertIn("<h4>Placeholder Open Topic</h4>", card)
        self.assertIn('href="/contribute/?topic=test-open#apply" data-topic-claim="test-open" data-topic-title="Placeholder Open Topic">Claim this topic</a>', card)
        self.assertIn("Finish by Mar 1, 2027", card)
        self.assertIn('<a href="/stepwise/?proc=y90">IR Stepwise walkthrough</a>', card)
        self.assertIn("--c:#6D86B3", card)  # Venous
        two = self.card("test-open-two")
        self.assertNotIn("topic-meta", two)  # no walkthrough, no date: no empty line
        self.assertNotIn("<p></p>", two)

    def test_topics_under_way_show_their_stage_writer_and_date(self):
        row = re.search(r'<li class="topic-row" id="topic-test-drafting".*?</ol>.*?</li>', self.board, re.S).group(0)
        self.assertIn("<strong>Placeholder Drafting Topic</strong>", row)
        self.assertIn('<span class="topic-who">Test Writer</span>', row)
        self.assertIn('<span class="topic-due">Due Feb 15, 2027</span>', row)
        self.assertIn('aria-label="Stage: Drafting"', row)
        self.assertIn('<li class="ts-step is-done">Claimed</li><li class="ts-step is-now" aria-current="step">Drafting</li>'
                      '<li class="ts-step">In review</li><li class="ts-step">Published</li>', row)
        self.assertNotIn("data-topic-claim", row)
        self.assertIn('aria-label="Stage: In review"', self.board)

    def test_a_topic_whose_guide_is_built_is_published_under_the_guides_own_name(self):
        self.assertIn('<h3 class="topic-group">Published</h3>', self.board)
        self.assertIn('<li id="topic-test-published"><a href="/articles/test-drainage/">Placeholder Drainage Guide</a> '
                      '<span class="muted">by Test Author</span></li>', self.board)
        self.assertNotIn("Old Title For The Drainage Guide", self.board)
        self.assertNotIn("Due Dec 1, 2026", self.board)

    def test_the_legend_marks_no_stage(self):
        legend = re.search(r'<ol class="topic-meter" aria-label="How a guide moves">.*?</ol>', self.board).group(0)
        self.assertNotIn("is-now", legend)
        self.assertNotIn("aria-current", legend)

    def test_script_only_on_the_contribute_page(self):
        self.assertEqual(self.page.count("/assets/topics.js?v="), 1)
        self.assertTrue((self.out / "assets" / "topics.js").exists())
        for rel in ["index.html", "articles/index.html", "articles/test-drainage/index.html", "privacy/index.html"]:
            self.assertNotIn("topics.js", (self.out / rel).read_text(encoding="utf-8"), rel)

    def test_links_to_the_board(self):
        home = (self.out / "index.html").read_text(encoding="utf-8")
        self.assertIn('href="/contribute/?from=home-contributors#topics">Want to write a guide? See the open topics', home)
        guide = (self.out / "articles/test-drainage/index.html").read_text(encoding="utf-8")
        self.assertIn('Want to write the next guide? <a href="/contribute/?from=article:test-drainage#topics">See the open topics', guide)

    def test_site_search_finds_topics_still_wanted(self):
        idx = json.loads((self.out / "assets/search.json").read_text(encoding="utf-8"))
        entry = [x for x in idx if x["t"] == "Open topics"]
        self.assertEqual(len(entry), 1)
        entry = entry[0]
        self.assertEqual(entry["u"], "/contribute/#topics")
        self.assertEqual(entry["d"], "Guides waiting for a writer: 2 open to claim")
        self.assertIn("Placeholder Open Topic", entry["s"])
        self.assertIn("Placeholder Drafting Topic", entry["s"])
        self.assertNotIn("Old Title For The Drainage Guide", entry["s"])

    def test_privacy_page_mentions_claims(self):
        privacy = (self.out / "privacy/index.html").read_text(encoding="utf-8")
        self.assertIn("If you claim a topic from the open topics board, the topic is saved with your application.", privacy)
        self.assertIn("The board shows a writer's name only after that writer has agreed.", privacy)


class SubfolderAndEmpty(unittest.TestCase):
    def test_subfolder_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "public"
            build_site(out, base="/guidewire.github.io")
            page = (out / "contribute/index.html").read_text(encoding="utf-8")
            self.assertIn('href="/guidewire.github.io/contribute/?topic=test-open#apply"', page)
            self.assertIn('href="/guidewire.github.io/stepwise/?proc=y90"', page)
            self.assertIn('href="/guidewire.github.io/articles/test-drainage/"', page)

    def test_no_topics_file_leaves_the_page_as_it_was(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "public"
            build_site(out, topics=Path(tmp) / "missing.json")
            page = (out / "contribute/index.html").read_text(encoding="utf-8")
            self.assertNotIn('id="topics"', page)
            self.assertNotIn("topics.js", page)
            self.assertNotIn("apply-title", page)
            idx = json.loads((out / "assets/search.json").read_text(encoding="utf-8"))
            self.assertFalse([x for x in idx if x["t"] == "Open topics"])

    def test_nothing_open_says_so(self):
        html = build.build_topics_board([{"id": "a", "title": "A", "category": "GU", "stage": "review", "due": "",
                                          "writers": [], "guide": "", "stepwise": "", "note": ""}], [])
        self.assertIn("Every topic is taken right now. Suggest one in the form below.", html)
        self.assertNotIn("data-topic-claim", html)


class Checks(unittest.TestCase):
    def load(self, topics):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "topics.json"
            p.write_text(json.dumps({"topics": topics}), encoding="utf-8")
            return build.load_topics(p)

    def ok(self, **over):
        t = {"id": "good", "title": "Good", "category": "GU", "stage": "open"}
        t.update(over)
        return t

    def test_the_real_list_loads(self):
        topics = build.load_topics()
        self.assertTrue(topics)
        for t in topics:
            self.assertEqual(t["stage"], "open", t["id"])  # only the editors move a topic on, once a claim is confirmed
            if t["stepwise"]:
                self.assertIn(t["stepwise"], build.STEPWISE_PROCS)

    def test_missing_fields_get_defaults(self):
        t = self.load([{"id": "x", "title": " X ", "category": "GU"}])[0]
        self.assertEqual(t, {"id": "x", "title": "X", "category": "GU", "stage": "open", "due": "", "writers": [],
                             "guide": "", "stepwise": "", "note": ""})

    def test_guide_ids_match_built_slugs(self):
        self.assertEqual(self.load([self.ok(guide="Test_Drainage")])[0]["guide"], "test-drainage")

    def test_bad_input_stops_the_build(self):
        bad = [
            (self.ok(id="Has Spaces"), "lower-case"),
            (self.ok(id="x" * 61), "60 at most"),
            (self.ok(title=""), "title"),
            (self.ok(category="Neuro"), "category"),
            (self.ok(stage="published"), "automatic"),
            (self.ok(due="March 1"), "due"),
            (self.ok(writers="Someone"), "writers"),
            (self.ok(stepwise="tips"), "stepwise"),
            (self.ok(colour="red"), "unknown field"),
        ]
        for topic, words in bad:
            with self.subTest(topic=topic):
                with self.assertRaises(SystemExit) as cm:
                    self.load([topic])
                self.assertIn(words, str(cm.exception))
        with self.assertRaises(SystemExit) as cm:
            self.load([self.ok(), self.ok()])
        self.assertIn("used twice", str(cm.exception))

    def test_claims_fit_the_applications_rule(self):
        """site.js sends source 'topic:<id>' and topics.js puts 'Claim: <title>' in interests; the rule caps them at 120 and 1000."""
        cfg = (ROOT / "static" / "config.js").read_text(encoding="utf-8")
        rule = cfg[cfg.index("match /applications/{id}"):]
        self.assertIn("request.resource.data.source.size() <= 120", rule)
        self.assertIn("request.resource.data.interests.size() <= 1000", rule)
        self.assertLessEqual(len("topic:" + "x" * 60), 120)
        self.assertLessEqual(len("Claim: " + "x" * 120), 1000)
        js = (ROOT / "static" / "site.js").read_text(encoding="utf-8")
        self.assertIn('"topic:" + topic', js)


if __name__ == "__main__":
    unittest.main()
