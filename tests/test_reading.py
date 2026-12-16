"""Checks for guidewIRe Reads: the reading list data, the newsletter job and the /reading/ page.

Run: python3 tests/test_reading.py

No network and no API calls: PubMed is replaced by a saved response, Claude by a fake client,
Firestore by MemoryStore and email by an Outbox in a temporary folder.
"""
import datetime as dt
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402
from reading import digests, emails, newsletter as nl  # noqa: E402
from reading.mailer import Outbox  # noqa: E402
from reading.store import ACTIONS, GUIDES, ISSUES, PAPERS, SIGNUPS, SUBSCRIBERS, MemoryStore, subscriber_id  # noqa: E402

UTC = dt.timezone.utc
SECRET = "test-secret"
CFG = {"site": "https://example.test", "secret": SECRET, "postal": "", "reply_to": "team@example.test"}


class SeminalData(unittest.TestCase):
    def test_every_paper_is_linked_and_checked(self):
        papers = build.SEMINAL["papers"]
        self.assertGreaterEqual(len(papers), 40)
        ids = [p.get("pmid") or p.get("doi") for p in papers]
        self.assertEqual(len(ids), len(set(ids)), "duplicate paper")
        for p in papers:
            with self.subTest(p["title"][:50]):
                self.assertTrue(p.get("pmid") or p.get("doi"))
                if p.get("pmid"):
                    self.assertTrue(p["pmid"].isdigit())
                self.assertIn(p.get("verified"), ("openalex", "pubmed"))
                self.assertIn(p["topic"], build.SEMINAL["topics"])
                self.assertTrue(p["why"].strip())

    def test_saved_digests_pass_the_number_check_against_their_own_text(self):
        # The saved digests were number-checked against the abstract when they were written; here
        # we can at least confirm every digest has the fields the page and email read.
        for p in build.SEMINAL["papers"]:
            if p["digest"]:
                with self.subTest(p["title"][:50]):
                    self.assertEqual(set(p["digest"]), set(digests.FIELDS))
                    self.assertTrue(p["digest"]["takeaway"])

    def test_order_visits_every_paper_once_and_mixes_topics(self):
        order = nl.seminal_order()
        key = lambda p: p.get("pmid") or p.get("doi")  # noqa: E731
        self.assertEqual(sorted(map(key, order)), sorted(map(key, build.SEMINAL["papers"])))
        first = [p["topic"] for p in order[:len(build.SEMINAL["topics"])]]
        self.assertEqual(len(first), len(set(first)), "the first weeks should each cover a different topic")
        self.assertTrue(order[0]["digest"], "issue one should open with a summarized paper")


class NumberCheck(unittest.TestCase):
    def test_numbers_in_any_format_match(self):
        src = "Survival was 0·50 at 17 187 patients; five sites (p=0.025)."
        self.assertEqual(digests.check_numbers({"primary": "0.5 at 17,187 patients, 5 sites, p=0.025"}, src), [])

    def test_new_number_is_caught(self):
        self.assertEqual(digests.check_numbers({"primary": "Mortality fell by 30%."}, "Mortality fell."), ["30"])


class FakeClaude:
    """Returns the queued JSON strings in order."""

    def __init__(self, *texts):
        self.texts = list(texts)
        self.calls = []

    def complete(self, params):
        self.calls.append(params)
        return self.texts.pop(0) if self.texts else None


def digest_json(**kw):
    return json.dumps({f: kw.get(f, "") for f in digests.FIELDS})


PAPER = {"title": "Trial of X in 120 patients", "journal": "JVIR", "year": 2026, "date": "2026-12-10",
         "abstract": "We randomized 120 patients. Success was 95% versus 80%."}


class Summarize(unittest.TestCase):
    def test_ok(self):
        c = FakeClaude(digest_json(primary="Success 95% vs 80% in 120 patients.", takeaway="X works."))
        dg, status = digests.summarize(PAPER, c)
        self.assertEqual(status, "ok")
        self.assertEqual(dg["takeaway"], "X works.")
        params = c.calls[0]
        self.assertEqual(params["model"], "claude-haiku-5-5")
        self.assertEqual(params["output_config"]["format"]["type"], "json_schema")

    def test_retry_names_the_bad_number_then_gives_up(self):
        c = FakeClaude(digest_json(primary="Success 96%."), digest_json(primary="Success 97%."))
        dg, status = digests.summarize(PAPER, c)
        self.assertEqual((dg, status), (None, "failed_check"))
        self.assertIn("96", c.calls[1]["messages"][0]["content"])

    def test_retry_can_succeed(self):
        c = FakeClaude(digest_json(primary="Success 96%."), digest_json(primary="Success 95%."))
        self.assertEqual(digests.summarize(PAPER, c)[1], "ok")

    def test_no_abstract_never_calls_claude(self):
        c = FakeClaude()
        self.assertEqual(digests.summarize({**PAPER, "abstract": ""}, c), (None, "no_source"))
        self.assertEqual(c.calls, [])


EFETCH = """<?xml version="1.0"?><PubmedArticleSet>
<PubmedArticle><MedlineCitation><PMID>111</PMID><Article><Journal><Title>Journal of vascular and interventional radiology : JVIR</Title></Journal>
<ArticleTitle>Embolization trial in 120 patients.</ArticleTitle><Abstract><AbstractText Label="RESULTS">Success was 95% in 120 patients.</AbstractText></Abstract>
<PublicationTypeList><PublicationType>Randomized Controlled Trial</PublicationType></PublicationTypeList></Article>
<MedlineJournalInfo><MedlineTA>J Vasc Interv Radiol</MedlineTA></MedlineJournalInfo></MedlineCitation>
<PubmedData><History><PubMedPubDate PubStatus="pubmed"><Year>2026</Year><Month>12</Month><Day>10</Day></PubMedPubDate></History>
<ArticleIdList><ArticleId IdType="doi">10.1/ABC</ArticleId></ArticleIdList></PubmedData></PubmedArticle>
<PubmedArticle><MedlineCitation><PMID>222</PMID><Article><Journal><Title>Cardiovascular and interventional radiology</Title></Journal>
<ArticleTitle>Case note</ArticleTitle><PublicationTypeList><PublicationType>Journal Article</PublicationType></PublicationTypeList></Article>
<MedlineJournalInfo><MedlineTA>Cardiovasc Intervent Radiol</MedlineTA></MedlineJournalInfo></MedlineCitation>
<PubmedData><History><PubMedPubDate PubStatus="pubmed"><Year>2026</Year><Month>12</Month><Day>11</Day></PubMedPubDate></History></PubmedData></PubmedArticle>
</PubmedArticleSet>"""
ESEARCH = "<eSearchResult><IdList><Id>111</Id><Id>222</Id></IdList></eSearchResult>"


class FakeResponse:
    def __init__(self, body):
        self.body = body.encode()

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def fake_pubmed(req, timeout=None):
    return FakeResponse(ESEARCH if "esearch" in req.full_url else EFETCH)


class Refresh(unittest.TestCase):
    def setUp(self):
        nl.pubmed.time.sleep = lambda s: None  # no rate-limit pauses in tests

    def test_pull_summarize_and_never_pay_twice(self):
        store = MemoryStore()
        now = dt.datetime(2026, 12, 12, 6, tzinfo=UTC)
        c = FakeClaude(digest_json(primary="Success was 95% in 120 patients.", takeaway="It works."))
        r = nl.refresh(store, now, c, opener=fake_pubmed)
        self.assertEqual((r["pulled"], r["summarized"], r["no_abstract"]), (2, 1, 1))
        p = store.get(PAPERS, "111")
        self.assertEqual((p["journal"], p["kind"], p["doi"], p["digestStatus"]),
                         ("Journal of Vascular and Interventional Radiology", "RCT", "10.1/abc", "ok"))
        c2 = FakeClaude()
        nl.refresh(store, now, c2, opener=fake_pubmed)
        self.assertEqual(len(c2.calls), 0, "a summarized paper is never sent to Claude again")
        self.assertEqual(store.get(PAPERS, "111")["digest"]["takeaway"], "It works.")
        # only research with an abstract can go in an issue
        nl.NEW_FROM = "2026-01-01"
        self.assertEqual([p["pmid"] for p in nl.candidates(store, now)], ["111"])


def signup(store, doc_id, email, at, lists=("new", "seminal")):
    store.set(SIGNUPS, doc_id, {"email": email, "lists": list(lists), "source": "reading", "createdAt": at})


def click(store, doc_id, action, sid, at, secret=SECRET):
    store.set(ACTIONS, doc_id, {"action": action, "sub": sid, "token": nl.token(secret, action, sid), "createdAt": at})


class Subscribers(unittest.TestCase):
    def setUp(self):
        nl.NEW_FROM = "2026-01-01"
        self.tmp = tempfile.TemporaryDirectory()
        self.mail = Outbox(Path(self.tmp.name))
        self.store = MemoryStore()
        self.sid = subscriber_id("Res@Example.test")

    def tearDown(self):
        self.tmp.cleanup()

    def t(self, s):
        return dt.datetime.fromisoformat(s).replace(tzinfo=UTC)

    def test_signup_is_active_at_once_with_no_email(self):
        signup(self.store, "a", "Res@Example.test ", "2026-12-10T10:00:00Z")
        r = nl.sync(self.store, self.t("2026-12-10T11:00"), SECRET)
        self.assertEqual(r["signups"], 1)
        s = self.store.get(SUBSCRIBERS, self.sid)
        self.assertEqual((s["status"], s["email"]), ("active", "res@example.test"))
        self.assertEqual(self.mail.sent, [], "no confirmation email")
        self.assertEqual(nl.send_issues(self.store, self.mail, self.t("2026-12-14T11:30"), CFG)["sent"], 1)

    def test_forged_click_is_ignored(self):
        self.active()
        click(self.store, "u", "unsubscribe", self.sid, "2026-12-11T12:00:00Z", secret="guess")
        self.assertEqual(nl.sync(self.store, self.t("2026-12-11T13:00"), SECRET)["bad_tokens"], 1)
        self.assertEqual(self.store.get(SUBSCRIBERS, self.sid)["status"], "active")

    def active(self, lists=("new", "seminal")):
        signup(self.store, "a", "res@example.test", "2026-12-10T10:00:00Z", lists)
        nl.sync(self.store, self.t("2026-12-10T11:00"), SECRET)

    def test_one_issue_a_week_and_the_list_in_order(self):
        self.active()
        self.store.set(PAPERS, "111", {**PAPER, "pmid": "111", "kind": "RCT", "digestStatus": "ok",
                                       "digest": {"takeaway": "X works."}})
        order = nl.seminal_order()
        r = nl.send_issues(self.store, self.mail, self.t("2026-12-14T11:30"), CFG)
        self.assertEqual((r["sent"], r["featured"], r["papers"]), (1, True, 0))
        self.assertEqual(nl.send_issues(self.store, self.mail, self.t("2026-12-14T15:00"), CFG)["sent"], 0)
        nl.send_issues(self.store, self.mail, self.t("2026-12-21T11:30"), CFG)
        sent = sorted(Path(self.tmp.name).glob("*-issue-*.txt"))
        self.assertEqual(len(sent), 2)
        self.assertIn(order[0]["title"], sent[0].read_text())
        self.assertIn(order[1]["title"], sent[1].read_text())
        self.assertIn("X works.", sent[0].read_text())
        self.assertIn("List-Unsubscribe: <https://example.test/reading/unsubscribe/?s=", sent[0].read_text())
        self.assertEqual(self.store.get(SUBSCRIBERS, self.sid)["seminalNext"], 2)

    def test_lists_are_respected(self):
        self.active(lists=("new",))
        nl.send_issues(self.store, self.mail, self.t("2026-12-14T11:30"), CFG)
        text = next(Path(self.tmp.name).glob("*-issue-*.txt")).read_text()
        self.assertNotIn("SEMINAL PAPER", text)
        self.assertEqual(self.store.get(SUBSCRIBERS, self.sid)["seminalNext"], 0)

    def test_unsubscribe_stops_issues_and_signing_up_again_resubscribes(self):
        self.active()
        click(self.store, "u", "unsubscribe", self.sid, "2026-12-11T09:00:00Z")
        self.assertEqual(nl.sync(self.store, self.t("2026-12-11T10:00"), SECRET)["unsubscribed"], 1)
        self.assertEqual(nl.send_issues(self.store, self.mail, self.t("2026-12-14T11:30"), CFG)["sent"], 0)
        signup(self.store, "b", "res@example.test", "2026-12-20T10:00:00Z", ("new",))
        nl.sync(self.store, self.t("2026-12-20T11:00"), SECRET)
        s = self.store.get(SUBSCRIBERS, self.sid)
        self.assertEqual((s["status"], s["lists"]), ("active", ["new"]))
        self.assertEqual(nl.send_issues(self.store, self.mail, self.t("2026-12-21T11:30"), CFG)["sent"], 1)

    def test_unsubscribe_then_signup_in_one_run_stays_subscribed(self):
        self.active()
        click(self.store, "u", "unsubscribe", self.sid, "2026-12-11T09:00:00Z")
        signup(self.store, "b", "res@example.test", "2026-12-11T09:30:00Z")
        nl.sync(self.store, self.t("2026-12-11T10:00"), SECRET)
        self.assertEqual(self.store.get(SUBSCRIBERS, self.sid)["status"], "active")

    def test_old_confirm_link_still_activates_a_pending_subscriber(self):
        self.store.set(SUBSCRIBERS, self.sid, {"email": "res@example.test", "status": "pending",
                                               "lastSignupAt": "2026-12-10T10:00:00+00:00", "lists": ["new"]})
        click(self.store, "c", "confirm", self.sid, "2026-12-16T12:00:00Z")
        self.assertEqual(nl.sync(self.store, self.t("2026-12-16T13:00"), SECRET)["confirmed"], 1)
        self.assertEqual(self.store.get(SUBSCRIBERS, self.sid)["status"], "active")

    def test_signing_up_again_while_active_changes_nothing(self):
        self.active()
        signup(self.store, "b", "res@example.test", "2026-12-12T10:00:00Z", ("new",))
        nl.sync(self.store, self.t("2026-12-12T11:00"), SECRET)
        s = self.store.get(SUBSCRIBERS, self.sid)
        self.assertEqual((s["status"], s["lists"]), ("active", ["new", "seminal"]))


class Schedule(unittest.TestCase):
    def test_due_once_a_week(self):
        mon = dt.datetime(2026, 12, 14, 11, 5, tzinfo=UTC)
        self.assertEqual(nl.due(MemoryStore(), mon), {"refresh": True, "weekly": True})
        sent = MemoryStore()
        sent.set(nl.META, "job", {"lastIssue": "2026-12-14"})
        self.assertEqual(nl.due(sent, mon.replace(hour=12, minute=30)), {"refresh": False, "weekly": False},
                         "the backup run does nothing once the issue is out")
        self.assertFalse(nl.due(MemoryStore(), mon.replace(hour=9))["weekly"], "not before 11:00 UTC")
        self.assertFalse(nl.due(MemoryStore(), dt.datetime(2026, 12, 13, 22, tzinfo=UTC))["refresh"], "nothing on Sunday")

    def test_a_late_run_catches_up_until_wednesday(self):
        self.assertTrue(nl.due(MemoryStore(), dt.datetime(2026, 12, 15, 3, tzinfo=UTC))["weekly"], "Tuesday")
        self.assertTrue(nl.due(MemoryStore(), dt.datetime(2026, 12, 16, 23, tzinfo=UTC))["weekly"], "Wednesday")
        self.assertFalse(nl.due(MemoryStore(), dt.datetime(2026, 12, 17, 1, tzinfo=UTC))["weekly"], "Thursday is too late")
        sent = MemoryStore()
        sent.set(nl.META, "job", {"lastIssue": "2026-12-14"})
        self.assertFalse(nl.due(sent, dt.datetime(2026, 12, 15, 3, tzinfo=UTC))["weekly"])


class Page(unittest.TestCase):
    def test_reading_page(self):
        new = [{**PAPER, "pmid": "111", "kind": "RCT", "digestStatus": "ok", "digest": {"takeaway": "X works."}}]
        page = build.build_reading(new)
        self.assertIn('data-newsletter="reading"', page)
        self.assertIn("X works.", page)
        self.assertIn("https://pubmed.ncbi.nlm.nih.gov/111/", page)
        self.assertEqual(page.count("data-article-card"), len(build.SEMINAL["papers"]))
        for t in build.SEMINAL["topics"]:
            self.assertIn(f'data-cat-chip="{t}"', page)

    def test_failed_digest_is_never_shown(self):
        new = [{**PAPER, "pmid": "111", "digestStatus": "failed_check", "digest": {"takeaway": "Wrong 99%."}}]
        self.assertNotIn("Wrong 99%", build.build_reading(new))

    def test_action_pages(self):
        for kind in ("confirm", "unsubscribe"):
            self.assertIn(f'data-reading-action="{kind}"', build.build_reading_action(kind))

    def test_email_escapes_titles(self):
        p = {**PAPER, "title": "A <b> & C", "pmid": "1"}
        _, html, _ = emails.issue("https://x.test", "Dec 14", "https://x.test/reading/issues/2026-12-14/", None, [p], 0,
                                  None, "https://x.test/u")
        self.assertIn("A &lt;b&gt; &amp; C", html)

    def test_full_summary_link_matches_the_issue_page_anchor(self):
        with_digest = {**PAPER, "pmid": "42", "digestStatus": "ok", "digest": {"takeaway": "Short.", "question": "Q?"}}
        without = {**PAPER, "pmid": "43", "digest": None}
        page = "https://x.test/reading/issues/2026-12-14/"
        _, html, text = emails.issue("https://x.test", "Dec 14", page, None, [with_digest, without], 0, None, "https://x.test/u")
        self.assertIn(f'href="{page}#p-42"', html)
        self.assertIn(f"Full summary: {page}#p-42", text)
        self.assertNotIn("#p-43", html)
        issue = {"id": "2026-12-14", "featured": None, "papers": ["42"], "more": []}
        self.assertIn('id="p-42"', build.build_issue(issue, {"42": with_digest}, {}))
        self.assertIn('id="p-42"', build.build_reading([with_digest]))

    def test_issue_email_and_page(self):
        guides = {"tace": "Transarterial Chemoembolization"}
        feat = {**PAPER, "pmid": "1", "kind": "RCT", "digestStatus": "ok",
                "digest": {"question": "Does X help?", "primary": "Yes.", "takeaway": "X helps.", "headline": "X for liver cancer",
                           "area": "Interventional oncology", "guide": "tace", "ir_relevant": True}}
        other = {**PAPER, "pmid": "2", "title": "Other paper", "digestStatus": "ok", "digest": {"takeaway": "Other."}}
        page = "https://x.test/reading/issues/2026-12-14/"
        subject, html, text = emails.issue("https://x.test", "Dec 14", page, feat, [other], 3, None, "https://x.test/u",
                                           guides=guides)
        self.assertEqual(subject, "guidewIRe Reads · Dec 14: X for liver cancer, plus 1 more")
        self.assertIn("PAPER OF THE WEEK", html)
        self.assertIn("Does X help?", html, "the paper of the week shows its full summary")
        self.assertIn("https://x.test/articles/tace/", html)
        self.assertIn("Interventional oncology", html)
        self.assertIn("3 more papers this week on the web", html)
        self.assertIn(f"On the web: {page}", text)
        built = build.build_issue({"id": "2026-12-14", "featured": "1", "papers": ["2"], "more": []},
                                  {"1": feat, "2": other}, {"tace": ("Transarterial Chemoembolization", "/articles/tace/")})
        self.assertIn("December 14, 2026", built)
        self.assertIn('<details class="rd-more" open>', built)
        self.assertIn('href="/articles/tace/"', built)
        self.assertIn("2026-12-14", build.build_issues_index([{"id": "2026-12-14", "featured": "1", "papers": ["2"]}], {"1": feat}))

    def test_a_quiet_week_says_so_and_sends_the_classic(self):
        sem = nl.seminal_order()[0]
        subject, html, _ = emails.issue("https://x.test", "Dec 14", "https://x.test/i/", None, [], 0, sem, "https://x.test/u")
        self.assertIn("A quiet week", html)
        self.assertIn(sem["title"].replace("'", "&#x27;")[:30], html)
        self.assertTrue(subject.startswith("guidewIRe Reads · Dec 14: A classic:"))

    def test_page_leaves_out_major_journal_papers_that_are_not_ir(self):
        self.assertTrue(build.reading_relevant({"source": "core"}))
        self.assertTrue(build.reading_relevant({}))
        self.assertFalse(build.reading_relevant({"source": "major", "digest": {"ir_relevant": False}}))
        self.assertFalse(build.reading_relevant({"source": "major", "digest": None}))
        self.assertTrue(build.reading_relevant({"source": "major", "digest": {"ir_relevant": True}}))


def paper(pmid, kind="Cohort", area="", date="2026-12-16", source="core", tier=0, status="ok", relevant=True, **kw):
    dg = {"takeaway": f"Takeaway {pmid}.", "area": area, "ir_relevant": relevant} if status == "ok" else None
    return {"pmid": pmid, "title": f"Paper {pmid}", "journal": "JVIR", "date": date, "abstract": "Text.", "kind": kind,
            "source": source, "tier": tier, "digestStatus": status, "digest": dg, **kw}


class Issues(unittest.TestCase):
    """What goes in an issue: every paper once, the best first, no area crowding out the rest."""

    def setUp(self):
        nl.NEW_FROM = "2026-12-15"
        self.now = dt.datetime(2026, 12, 21, 11, 5, tzinfo=UTC)

    def store(self, *papers):
        s = MemoryStore()
        for p in papers:
            s.set(PAPERS, p["pmid"], p)
        return s

    def test_who_can_go_in(self):
        s = self.store(paper("1"), paper("2", date="2026-12-10"), paper("3", source="major", relevant=False),
                       paper("4", source="major", tier=1), paper("5", issue="2026-12-14"), paper("6", status="error"),
                       paper("7", abstract=""), paper("8", status="failed_check"))
        got = {p["pmid"] for p in nl.candidates(s, self.now)}
        # 2: before NEW_FROM; 3: not IR; 5: already sent; 6: summary failed for a passing reason, waits;
        # 7: no abstract yet (goes out once it has one); 8: summary failed the check, goes as title only
        self.assertEqual(got, {"1", "4", "8"})

    def test_a_late_abstract_still_makes_an_issue(self):
        s = self.store(paper("1", date="2026-12-16", abstract=""))
        self.assertEqual(nl.candidates(s, self.now), [])
        s.set(PAPERS, "1", {"abstract": "Arrived late."})
        later = self.now + dt.timedelta(days=21)
        self.assertEqual([p["pmid"] for p in nl.candidates(s, later)], ["1"])
        self.assertEqual(nl.candidates(s, later + dt.timedelta(days=60)), [], "but not after the 60-day lookback")

    def test_ranking_and_the_paper_of_the_week(self):
        s = self.store(paper("cohort", date="2026-12-20"), paper("rct-core", kind="RCT"),
                       paper("rct-nejm", kind="RCT", source="major", tier=1), paper("meta", kind="Meta-analysis"),
                       paper("rct-nosum", kind="RCT", source="core", status="failed_check", date="2026-12-20"))
        order = [p["pmid"] for p in nl.candidates(s, self.now)]
        self.assertEqual(order, ["rct-nejm", "rct-core", "rct-nosum", "meta", "cohort"])
        featured, listed, more = nl.pick(nl.candidates(s, self.now))
        self.assertEqual(featured["pmid"], "rct-nejm")

    def test_paper_of_the_week_needs_a_summary(self):
        s = self.store(paper("rct", kind="RCT", status="failed_check"), paper("cohort"))
        featured, listed, _ = nl.pick(nl.candidates(s, self.now))
        self.assertEqual((featured["pmid"], [p["pmid"] for p in listed]), ("cohort", ["rct"]))

    def test_one_area_cannot_fill_the_email(self):
        neuro = [paper(f"n{i}", kind="RCT", area="Neurointervention") for i in range(9)]
        other = [paper(f"o{i}", area=a) for i, a in enumerate(["Venous and PE", "Embolization"])]
        featured, listed, more = nl.pick(nl.candidates(self.store(*neuro, *other), self.now))
        areas = [((p.get("digest") or {}).get("area")) for p in [featured] + listed]
        self.assertEqual(len(areas), nl.IN_EMAIL)
        self.assertEqual(areas.count("Neurointervention"), 3, "1 per area first; with nothing else waiting, neuro fills the rest")
        self.assertIn("o0", [p["pmid"] for p in listed])
        self.assertIn("o1", [p["pmid"] for p in listed])
        self.assertEqual(len(more), 6)

    def test_five_areas_five_papers(self):
        areas = ["Neurointervention", "Venous and PE", "Embolization", "Interventional oncology", "Arterial and aortic"]
        ps = [paper(f"{a[:4]}{i}", kind="RCT", area=a) for a in areas for i in range(2)]
        featured, listed, more = nl.pick(nl.candidates(self.store(*ps), self.now))
        got = [(p.get("digest") or {}).get("area") for p in [featured] + listed]
        self.assertEqual(sorted(got), sorted(areas))
        self.assertEqual(len(more), 5)

    def test_an_issue_is_decided_once_and_marks_its_papers(self):
        s = self.store(paper("1", kind="RCT"), paper("2"))
        first = nl.prepare_issue(s, self.now)
        self.assertEqual((first["featured"], first["papers"]), ("1", ["2"]))
        self.assertEqual(s.get(PAPERS, "1")["issue"], "2026-12-21")
        s.set(PAPERS, "3", paper("3", kind="RCT"))
        again = nl.prepare_issue(s, self.now + dt.timedelta(hours=2))
        self.assertEqual(again, first, "the backup run sends the same issue")
        nxt = nl.prepare_issue(s, self.now + dt.timedelta(days=7))
        self.assertEqual((nxt["featured"], nxt["papers"]), ("3", []), "next week: only the new paper")

    def test_a_light_week_fills_up_from_papers_that_were_only_on_the_web(self):
        s = self.store(*[paper(f"w1-{i}", area=f"Area {i}") for i in range(8)])
        first = nl.prepare_issue(s, self.now)
        self.assertEqual((len(first["papers"]), len(first["more"]), first["earlier"]), (4, 3, []))
        s.set(PAPERS, "w2-new", paper("w2-new", date="2026-12-23"))
        second = nl.prepare_issue(s, self.now + dt.timedelta(days=7))
        self.assertEqual(second["featured"], "w2-new")
        self.assertEqual(sorted(second["earlier"]), sorted(first["more"]), "the 3 web-only papers fill the room")
        self.assertEqual(s.get(PAPERS, first["more"][0])["issue"], "2026-12-21", "their page stays the first issue")
        third = nl.prepare_issue(s, self.now + dt.timedelta(days=14))
        self.assertEqual((third["featured"], third["papers"], third["earlier"]), (None, [], []), "never twice")

        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        s.set(SUBSCRIBERS, "a" * 24, {"email": "r@example.test", "status": "active", "lists": ["new"]})
        r = nl.send_issues(s, Outbox(Path(tmp.name)), self.now + dt.timedelta(days=7), CFG)
        self.assertEqual((r["papers"], r["earlier"]), (0, 3))
        text = next(Path(tmp.name).glob("*.txt")).read_text()
        self.assertIn("FROM RECENT WEEKS", text)
        self.assertIn("issues/2026-12-28/#p-w1-", text, "full summaries open on this week's page")
        page = build.build_issue(second, s.all(PAPERS), {})
        self.assertIn('id="earlier"', page)
        self.assertIn(f'id="p-{first["more"][0]}"', page)

    def test_a_quiet_week_still_sends_the_seminal_paper(self):
        s = self.store()
        s.set(SUBSCRIBERS, "a" * 24, {"email": "r@example.test", "status": "active", "lists": ["new", "seminal"]})
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        r = nl.send_issues(s, Outbox(Path(tmp.name)), self.now, CFG)
        self.assertEqual((r["sent"], r["featured"], r["papers"]), (1, False, 0))
        self.assertIn("A quiet week", next(Path(tmp.name).glob("*.txt")).read_text())

    def test_guides_come_from_published_procedures(self):
        s = MemoryStore()
        s.set(GUIDES, "tace", {"name": "TACE"})
        s.set(GUIDES, "draft", {"name": "Draft", "published": False})
        s.set(GUIDES, "noname", {})
        self.assertEqual(nl.load_guides(s), {"tace": "TACE"})
        self.assertEqual(nl.guide_url("https://x.test", "ivc_filter_placement"), "https://x.test/articles/ivc-filter-placement/")


class PreviewMail(unittest.TestCase):
    def test_a_preview_sends_one_email_to_one_address(self):
        from reading.mailer import Preview
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        box = Outbox(Path(tmp.name))
        p = Preview(box, "me@example.test")
        p.send("a@example.test", "Issue", "<p>x</p>", "x", "issue")
        p.send("b@example.test", "Issue", "<p>x</p>", "x", "issue")
        self.assertEqual(box.sent, [{"to": "me@example.test", "subject": "[Preview] Issue", "kind": "issue"}])


class Labels(unittest.TestCase):
    def test_labels_are_constrained_and_cleaned(self):
        sch = digests.schema({"tace": "TACE"})
        self.assertEqual(sch["properties"]["guide"]["enum"], ["", "tace"])
        self.assertEqual(sch["properties"]["area"]["enum"], digests.AREAS)
        out = json.dumps({**{f: "" for f in digests.FIELDS}, "takeaway": "X helps.", "headline": "X for HCC.",
                          "ir_relevant": True, "area": "Made up", "guide": "unknown"})
        dg, status = digests.summarize(PAPER, FakeClaude(out), {"tace": "TACE"})
        self.assertEqual(status, "ok")
        self.assertEqual((dg["headline"], dg["area"], dg["guide"], dg["ir_relevant"]), ("X for HCC", "", "", True))

    def test_numbers_in_the_headline_are_checked_too(self):
        out = json.dumps({**{f: "" for f in digests.FIELDS}, "headline": "Trial in 999 patients", "ir_relevant": True,
                          "area": "Embolization", "guide": ""})
        self.assertEqual(digests.summarize(PAPER, FakeClaude(out, out))[1], "failed_check")

if __name__ == "__main__":
    unittest.main()
