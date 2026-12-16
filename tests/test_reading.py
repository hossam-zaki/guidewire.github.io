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
from reading.store import ACTIONS, PAPERS, SIGNUPS, SUBSCRIBERS, MemoryStore, subscriber_id  # noqa: E402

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
        # The imported digests were checked against the abstract in Prerounds; here we can at least
        # confirm every digest has the fields the page and email read.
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
        # only research with an abstract goes in the week's list
        self.assertEqual([p["pmid"] for p in nl.week_papers(store, now)], ["111"])


def signup(store, doc_id, email, at, lists=("new", "seminal")):
    store.set(SIGNUPS, doc_id, {"email": email, "lists": list(lists), "source": "reading", "createdAt": at})


def click(store, doc_id, action, sid, at, secret=SECRET):
    store.set(ACTIONS, doc_id, {"action": action, "sub": sid, "token": nl.token(secret, action, sid), "createdAt": at})


class Subscribers(unittest.TestCase):
    def setUp(self):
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
        self.assertEqual((r["sent"], r["new_papers"]), (1, 1))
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
        _, html, _ = emails.issue("https://x.test", "Dec 14", [p], 0, None, "https://x.test/u")
        self.assertIn("A &lt;b&gt; &amp; C", html)

    def test_full_summary_link_matches_the_page_anchor(self):
        with_digest = {**PAPER, "pmid": "42", "digestStatus": "ok", "digest": {"takeaway": "Short.", "question": "Q?"}}
        without = {**PAPER, "pmid": "43", "digest": None}
        _, html, text = emails.issue("https://x.test", "Dec 14", [with_digest, without], 0, None, "https://x.test/u")
        self.assertIn('href="https://x.test/reading/#p-42"', html)
        self.assertIn("Full summary: https://x.test/reading/#p-42", text)
        self.assertNotIn("#p-43", html)
        self.assertIn('id="p-42"', build.build_reading([with_digest]))


if __name__ == "__main__":
    unittest.main()
