"""guidewIRe Reads: the weekly IR reading email. Run by .github/workflows/newsletter.yml every Monday.

    python -m reading.newsletter auto    --cred key.json   # what the workflow runs; does whatever is due
                                     [--part prepare|send]     # the workflow splits it to rebuild the site in between
    python -m reading.newsletter sync    --cred key.json   # sign-ups and unsubscribes
    python -m reading.newsletter refresh --cred key.json   # pull new IR papers (JVIR, CVIR, major journals), summarize them
    python -m reading.newsletter weekly  --cred key.json   # send this week's issue to everyone due one
    add --dry-run to read Firestore but write nothing and put emails in reading/outbox/ instead of sending

A sign-up on /reading/ subscribes that address straight away (no confirmation email); the next
Monday issue is its first. Every step is safe to repeat: a subscriber gets one issue per week,
however often the job runs.

Environment: NEWSLETTER_SECRET (signs unsubscribe links), RESEND_API_KEY and MAIL_FROM
(sending), ANTHROPIC_API_KEY (summaries; without it papers go out as title and link), NCBI_API_KEY
(optional), SITE_URL, MAIL_REPLY_TO, MAIL_POSTAL_ADDRESS.
"""
import argparse
import datetime as dt
import hashlib
import hmac
import json
import os
import sys
from pathlib import Path

from . import digests, emails, pubmed
from .store import (ACTIONS, GUIDES, ISSUES, PAPERS, SIGNUPS, SUBSCRIBERS, FirestoreStore, MemoryStore,
                    subscriber_id)

HERE = Path(__file__).resolve().parent
SEMINAL = json.loads((HERE / "data" / "seminal.json").read_text(encoding="utf-8"))
JOURNALS = json.loads((HERE / "data" / "journals.json").read_text(encoding="utf-8"))  # JVIR, CVIR: every paper
MAJOR = json.loads((HERE / "data" / "major_journals.json").read_text(encoding="utf-8"))  # other journals: IR papers only
META = "reading_meta"

SEND_WEEKDAY, SEND_HOUR_UTC = 0, 11   # Monday from 11:00 UTC; the schedule runs at 11:23 (6:23am in New York)
CATCH_UP_DAYS = 2                     # a run as late as Wednesday still sends a missed Monday issue
LOOKBACK_DAYS = 60                    # each pull rechecks two months: late-indexed papers and abstracts
                                      # that reach PubMed weeks after the paper still make an issue
NEW_FROM = "2026-12-15"               # papers before this went out under the old weekly-window rule
IN_EMAIL = 5                          # papers in an email: the paper of the week and 4 more; the rest on the web
PER_AREA = 1                          # one paper per area in an email, unless no other area has papers waiting
MAX_SUMMARIES = 120                   # Claude calls per run, at most (a normal week needs about 25):
                                      # a cap on cost if PubMed or a bug ever floods the pull
FINAL = ("ok", "failed_check")        # digest results that are never retried
KIND_RANK = {"RCT": 0, "Meta-analysis": 1, "Guideline": 2, "Cohort": 3, "Review": 4, "Other": 5}


def iso(t: dt.datetime) -> str:
    return t.astimezone(dt.timezone.utc).isoformat(timespec="seconds")


def parse(s) -> dt.datetime | None:
    if not s:
        return None
    t = dt.datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)


# ---------------------------------------------------------------- signed links

def token(secret: str, action: str, sid: str) -> str:
    return hmac.new(secret.encode(), f"{action}:{sid}".encode(), hashlib.sha256).hexdigest()[:32]


def link(site: str, secret: str, action: str, sid: str) -> str:
    page = {"confirm": "confirm", "unsubscribe": "unsubscribe"}[action]
    return f"{site}/reading/{page}/?s={sid}&t={token(secret, action, sid)}"


# ---------------------------------------------------------------- the seminal order

def seminal_order() -> list:
    """The list round-robin by topic, so consecutive weeks cover different areas of IR."""
    by_topic = {t: [p for p in SEMINAL["papers"] if p["topic"] == t] for t in SEMINAL["topics"]}
    out = []
    while any(by_topic.values()):
        for t in SEMINAL["topics"]:
            if by_topic[t]:
                out.append(by_topic[t].pop(0))
    return out


# ---------------------------------------------------------------- sign-ups and actions

def sync(store, now: dt.datetime, secret: str) -> dict:
    """Turn new sign-ups into active subscribers and apply unsubscribe clicks.

    Confirm clicks are still honoured for links sent before sign-ups became instant."""
    report = {"signups": 0, "confirmed": 0, "unsubscribed": 0, "bad_tokens": 0}
    subs = store.all(SUBSCRIBERS)
    for doc_id, s in sorted(store.all(SIGNUPS).items(), key=lambda kv: str(kv[1].get("createdAt"))):
        email = str(s.get("email") or "").strip().lower()
        at = parse(s.get("createdAt"))
        if "@" not in email or not at:
            continue
        sid = subscriber_id(email)
        cur = subs.get(sid) or {}
        if cur.get("lastSignupAt") and parse(cur["lastSignupAt"]) >= at:
            continue  # seen already
        lists = [x for x in (s.get("lists") or ["new", "seminal"]) if x in ("new", "seminal")] or ["new", "seminal"]
        upd = {"email": email, "lastSignupAt": iso(at), "lastSignupId": doc_id}
        if cur.get("status") != "active":  # an active subscriber signing up again changes nothing
            upd.update(status="active", lists=lists, subscribedAt=iso(at))
        upd.setdefault("createdAt", cur.get("createdAt") or iso(at))
        if not cur:
            upd.update(seminalNext=0, issues=0)
        store.set(SUBSCRIBERS, sid, upd)
        subs[sid] = {**cur, **upd}
        report["signups"] += 1

    for _, a in sorted(store.all(ACTIONS).items(), key=lambda kv: str(kv[1].get("createdAt"))):
        sid, action, at = str(a.get("sub") or ""), a.get("action"), parse(a.get("createdAt"))
        cur = subs.get(sid)
        if not cur or not at or action not in ("confirm", "unsubscribe"):
            continue
        if cur.get("lastActionAt") and parse(cur["lastActionAt"]) >= at:
            continue
        if not hmac.compare_digest(str(a.get("token") or ""), token(secret, action, sid)):
            report["bad_tokens"] += 1
            continue
        upd = {"lastActionAt": iso(at)}
        if cur.get("lastSignupAt") and parse(cur["lastSignupAt"]) > at:
            pass  # a click from before their latest sign-up: the sign-up wins
        elif action == "confirm" and cur.get("status") == "pending":
            upd.update(status="active", confirmedAt=iso(at))
            report["confirmed"] += 1
        elif action == "unsubscribe" and cur.get("status") != "unsubscribed":
            upd.update(status="unsubscribed", unsubscribedAt=iso(at))
            report["unsubscribed"] += 1
        store.set(SUBSCRIBERS, sid, upd)
        subs[sid] = {**cur, **upd}
    return report


# ---------------------------------------------------------------- new papers

def load_guides(store) -> dict:
    """{id: name} of the published guidewIRe procedure guides, for linking papers to them."""
    return {gid: g["name"] for gid, g in store.all(GUIDES).items()
            if isinstance(g.get("name"), str) and g["name"] and g.get("published") is not False}


def guide_url(site: str, gid: str) -> str:
    return f"{site}/articles/{gid.replace('_', '-').lower()}/"  # build.py's slugify


def refresh(store, now: dt.datetime, client=None, days: int = LOOKBACK_DAYS, opener=None) -> dict:
    """Pull the last `days` of IR papers from PubMed and summarize the ones that need it: everything
    in JVIR and CVIR ("core"), and papers in the major journals that name an IR procedure ("major",
    kept only if Claude judges them to be about IR practice)."""
    start = (now - dt.timedelta(days=days)).date().isoformat()
    end = now.date().isoformat()
    kw = {"opener": opener} if opener else {}
    core, skipped = pubmed.pull_new(JOURNALS, start, end, **kw)
    major, skipped2 = pubmed.pull_topic(MAJOR["journals"], MAJOR["terms"], start, end, MAJOR.get("exclude_title", ()), **kw)
    for k, v in skipped2.items():
        skipped[k] = skipped.get(k, 0) + v
    tier = {j["name"]: j.get("tier", 2) for j in MAJOR["journals"]}
    guides = load_guides(store)
    report = {"pulled": len({p["pmid"] for p in core + major}), "core": len(core), "major": 0, "skipped": skipped, "summarized": 0,
              "failed_check": 0, "no_abstract": 0, "errors": 0}
    known = store.all(PAPERS)
    core_ids = {p["pmid"] for p in core}
    calls = 0
    # Newest first: if the cap is reached, what waits is the oldest papers, not this week's.
    for p in sorted(core + [m for m in major if m["pmid"] not in core_ids], key=lambda p: p.get("date") or "", reverse=True):
        old = known.get(p["pmid"]) or {}
        doc = {k: p[k] for k in ("pmid", "title", "journal", "date", "year", "doi", "kind", "abstract")}
        doc["title"] = doc["title"] or "(untitled)"
        doc["source"] = "core" if p["pmid"] in core_ids else "major"
        doc["tier"] = 0 if doc["source"] == "core" else tier.get(doc["journal"], 2)
        doc["pulledAt"] = old.get("pulledAt") or iso(now)
        status = old.get("digestStatus")
        if status not in FINAL and client is not None and doc["abstract"] and calls < MAX_SUMMARIES:
            calls += 1
            dg, status = digests.summarize(doc, client, guides)
            doc.update(digest=dg, digestStatus=status, digestModel=digests.MODEL, digestPrompt=digests.PROMPT_VERSION)
            report[{"ok": "summarized", "failed_check": "failed_check", "no_source": "no_abstract", "error": "errors"}[status]] += 1
        elif status not in FINAL:
            doc["digestStatus"] = "no_source" if not doc["abstract"] else "pending"
            report["no_abstract"] += not doc["abstract"]
        store.set(PAPERS, p["pmid"], doc)
        if doc["source"] == "major" and relevant({**old, **doc}):
            report["major"] += 1
    if calls >= MAX_SUMMARIES:
        report["capped"] = True  # the rest stay pending and are summarized next week
    if client is not None and hasattr(client, "cost_usd"):
        report["claude_cost_usd"] = round(client.cost_usd(), 5)
    return report


def relevant(p: dict) -> bool:
    """Every JVIR/CVIR paper; a major-journal paper only once Claude has judged it IR."""
    return p.get("source", "core") == "core" or (p.get("digest") or {}).get("ir_relevant") is True


def rank(p: dict) -> tuple:
    """Most useful first: study type, then the bigger journals, then papers with a summary, then newest."""
    return (KIND_RANK.get(p.get("kind"), 9), p.get("tier", 0) if p.get("tier") != 0 else 1.5,
            p.get("digestStatus") != "ok", "".join(chr(0x10FFFF - ord(c)) for c in (p.get("date") or "")))


def candidates(store, now: dt.datetime) -> list:
    """Papers that can go in this week's issue, best first: IR research with an abstract that entered
    PubMed in the last LOOKBACK_DAYS (and since NEW_FROM) and has not been in an issue. A paper goes
    out once, in the first issue after it reaches PubMed with its abstract; nothing is re-sent to fill
    a quiet week. A summary that failed for a passing reason (status error/pending) waits a week."""
    since = max(NEW_FROM, (now - dt.timedelta(days=LOOKBACK_DAYS)).date().isoformat())
    out = [p for p in store.all(PAPERS).values()
           if not p.get("issue") and (p.get("date") or "") >= since and p.get("abstract") and relevant(p)
           and p.get("digestStatus") in FINAL]
    return sorted(out, key=rank)


def pick(cands: list) -> tuple:
    """(paper of the week, the other papers in the email, the rest). The paper of the week is the
    best-ranked paper with a summary. The email then takes the next best, at most PER_AREA from one
    area while papers from other areas are waiting; everything else goes on the issue's web page."""
    featured = next((p for p in cands if p.get("digestStatus") == "ok"), None)
    rest = [p for p in cands if p is not featured]
    listed, counts = [], {}
    if featured:
        a = (featured.get("digest") or {}).get("area") or ""
        counts[a] = 1
    room = IN_EMAIL - (1 if featured else 0)
    for p in rest:  # first pass: spread across areas
        a = (p.get("digest") or {}).get("area") or ""
        if len(listed) < room and (not a or counts.get(a, 0) < PER_AREA):
            listed.append(p)
            counts[a] = counts.get(a, 0) + 1
    for p in rest:  # second pass: fill any room left
        if len(listed) < room and p not in listed:
            listed.append(p)
    listed.sort(key=lambda p: rest.index(p))
    more = [p for p in rest if p not in listed]
    return featured, listed, more


def issue_id(now: dt.datetime) -> str:
    """The Monday of this week: one issue per subscriber per id."""
    return (now.date() - dt.timedelta(days=now.weekday())).isoformat()


def earlier_candidates(store, now: dt.datetime) -> list:
    """Papers from recent issues that were only on the web page, never in an email, best first.
    A light week's email is filled up from these, so nobody gets a paper twice and no slot sits empty."""
    since = max(NEW_FROM, (now - dt.timedelta(days=LOOKBACK_DAYS)).date().isoformat())
    out = [p for p in store.all(PAPERS).values()
           if p.get("issue") and not p.get("emailed") and (p.get("date") or "") >= since and relevant(p)
           and p.get("digestStatus") == "ok"]
    return sorted(out, key=rank)


def prepare_issue(store, now: dt.datetime) -> dict:
    """Decide this week's issue once, before the site is rebuilt and the email goes out: choose its
    papers and mark them as sent in it. Running it again in the same week returns the same issue.

    Every new paper goes on the issue's page (issue=<id>); the ones in the email are also marked
    emailed=<id>. If fewer than IN_EMAIL new papers made the email, the room left goes to the best
    papers from recent weeks that were only on the web ("earlier")."""
    iid = issue_id(now)
    have = store.get(ISSUES, iid)
    if have:
        return have
    featured, listed, more = pick(candidates(store, now))
    room = IN_EMAIL - (1 if featured else 0) - len(listed)
    used = {(p.get("digest") or {}).get("area") for p in ([featured] if featured else []) + listed}
    back = earlier_candidates(store, now)
    earlier = []
    for p in back:  # areas not yet in the email first, then the best of the rest
        a = (p.get("digest") or {}).get("area")
        if len(earlier) < room and a not in used:
            earlier.append(p)
            used.add(a)
    earlier += [p for p in back if p not in earlier][:max(room - len(earlier), 0)]
    earlier.sort(key=back.index)
    doc = {"id": iid, "createdAt": iso(now), "featured": featured["pmid"] if featured else None,
           "papers": [p["pmid"] for p in listed], "more": [p["pmid"] for p in more],
           "earlier": [p["pmid"] for p in earlier]}
    for p in ([featured] if featured else []) + listed:
        store.set(PAPERS, p["pmid"], {"issue": iid, "emailed": iid})
    for p in more:
        store.set(PAPERS, p["pmid"], {"issue": iid})
    for p in earlier:
        store.set(PAPERS, p["pmid"], {"emailed": iid})
    store.set(ISSUES, iid, doc)
    return doc


def issue_papers(store, issue: dict) -> tuple:
    papers = store.all(PAPERS)
    get = lambda ids: [papers[i] for i in ids if i in papers]
    featured = papers.get(issue.get("featured") or "")
    return featured, get(issue.get("papers") or []), get(issue.get("more") or []), get(issue.get("earlier") or [])


def issue_url(site: str, iid: str) -> str:
    return f"{site}/reading/issues/{iid}/"


def send_issues(store, mailer, now: dt.datetime, cfg: dict) -> dict:
    issue = prepare_issue(store, now)
    iid = issue["id"]
    featured, listed, more, earlier = issue_papers(store, issue)
    guides = load_guides(store)
    order = seminal_order()
    label = f"{dt.date.fromisoformat(iid):%b} {dt.date.fromisoformat(iid).day}"
    report = {"issue": iid, "sent": 0, "featured": bool(featured), "papers": len(listed), "more": len(more),
              "earlier": len(earlier)}
    for sid, s in sorted(store.all(SUBSCRIBERS).items()):
        if s.get("status") != "active" or s.get("lastIssue") == iid:
            continue
        lists = s.get("lists") or ["new", "seminal"]
        k = int(s.get("seminalNext") or 0)
        sem = order[k % len(order)] if "seminal" in lists else None
        unsub = link(cfg["site"], cfg["secret"], "unsubscribe", sid)
        news = "new" in lists
        subject, html, text = emails.issue(
            cfg["site"], label, issue_url(cfg["site"], iid), featured if news else None, listed if news else None,
            len(more) if news else 0, sem, unsub, cfg["postal"], guides=guides, earlier=earlier if news else None)
        headers = {"List-Unsubscribe": f"<{unsub}>" + (f", <mailto:{cfg['reply_to']}?subject=unsubscribe>" if cfg.get("reply_to") else "")}
        mailer.send(s["email"], subject, html, text, "issue", headers)
        store.set(SUBSCRIBERS, sid, {"lastIssue": iid, "lastIssueAt": iso(now), "issues": int(s.get("issues") or 0) + 1,
                                     "seminalNext": k + 1 if sem else k})
        report["sent"] += 1
    return report


# ---------------------------------------------------------------- running it

def due(store, now: dt.datetime) -> dict:
    """What `auto` should do at this time, from the job's own record of its last runs.

    Once a week: from Monday 11:00 UTC, if this week's issue hasn't gone out, pull the week's papers
    and send it. A run that comes late (GitHub sometimes delays or drops scheduled runs) still
    sends it, up to CATCH_UP_DAYS after Monday."""
    meta = store.get(META, "job") or {}
    days_in = (now.weekday() - SEND_WEEKDAY) % 7
    in_window = (days_in == 0 and now.hour >= SEND_HOUR_UTC) or 0 < days_in <= CATCH_UP_DAYS
    send = in_window and meta.get("lastIssue") != issue_id(now)
    return {"refresh": send, "weekly": send}


def config_from_env(dry_run: bool) -> dict:
    secret = os.environ.get("NEWSLETTER_SECRET", "")
    if not secret:
        if not dry_run:
            sys.exit("Set NEWSLETTER_SECRET: it signs the unsubscribe links.")
        secret = "dry-run-secret"
    return {"site": os.environ.get("SITE_URL", "https://guidewireapp.com").rstrip("/"),
            "secret": secret, "postal": os.environ.get("MAIL_POSTAL_ADDRESS", ""),
            "reply_to": os.environ.get("MAIL_REPLY_TO", "team@guidewireapp.com")}


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(description="guidewIRe Reads, the weekly IR reading email.")
    ap.add_argument("step", choices=["auto", "sync", "refresh", "weekly"])
    ap.add_argument("--cred", help="Firebase service-account key JSON")
    ap.add_argument("--dry-run", action="store_true", help="read Firestore, write nothing, emails to --outbox")
    ap.add_argument("--outbox", default=str(HERE / "outbox"))
    ap.add_argument("--now", help="pretend time, ISO 8601 (for trying the schedule)")
    ap.add_argument("--preview-to", metavar="EMAIL",
                    help="dry run, but send one issue to EMAIL as if a new subscriber, marked [Preview] "
                         "(with --dry-run too: write it to the outbox instead)")
    ap.add_argument("--new-from", metavar="DATE",
                    help="dry runs only: consider papers from DATE (YYYY-MM-DD) instead of NEW_FROM")
    ap.add_argument("--part", choices=["all", "prepare", "send"], default="all",
                    help="prepare: sign-ups and papers only; send: sign-ups and the issue only")
    args = ap.parse_args(argv)
    local_preview = args.preview_to and args.dry_run  # with --dry-run, the preview goes to the outbox
    if args.preview_to:
        args.dry_run = True
    if args.new_from:
        if not args.dry_run:
            sys.exit("--new-from is for dry runs and previews only.")
        global NEW_FROM
        NEW_FROM = args.new_from

    from .mailer import Outbox, Preview, Resend
    now = parse(args.now) if args.now else dt.datetime.now(dt.timezone.utc)
    cfg = config_from_env(args.dry_run)
    live = FirestoreStore(args.cred)
    if args.dry_run:
        store = MemoryStore({c: live.all(c) for c in (SIGNUPS, ACTIONS, SUBSCRIBERS, PAPERS, ISSUES, GUIDES, META)})
        if args.preview_to:  # one stand-in subscriber who gets both lists and hasn't had this issue
            store = MemoryStore({**{c: store.all(c) for c in (PAPERS, ISSUES, GUIDES, META)},
                                 SUBSCRIBERS: {"preview": {"email": args.preview_to, "status": "active",
                                                           "lists": ["new", "seminal"]}}})
        mailer = Outbox(Path(args.outbox))
        if args.preview_to and not local_preview:
            if not (os.environ.get("RESEND_API_KEY") and os.environ.get("MAIL_FROM")):
                sys.exit("Set RESEND_API_KEY and MAIL_FROM to send a preview.")
            mailer = Preview(Resend(os.environ["RESEND_API_KEY"], os.environ["MAIL_FROM"], cfg["reply_to"]),
                             args.preview_to)
    else:
        store = live
        if not (os.environ.get("RESEND_API_KEY") and os.environ.get("MAIL_FROM")):
            sys.exit("Set RESEND_API_KEY and MAIL_FROM to send, or use --dry-run.")
        mailer = Resend(os.environ["RESEND_API_KEY"], os.environ["MAIL_FROM"], cfg["reply_to"])

    todo = due(store, now) if args.step == "auto" else {"refresh": args.step in ("refresh", "weekly"),
                                                        "weekly": args.step == "weekly"}
    print(f"{iso(now)} step={args.step} dry_run={args.dry_run} due={todo}")
    print("sync:", sync(store, now, cfg["secret"]))
    if args.part == "prepare" and os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as out:
            out.write(f"send={'true' if todo['weekly'] else 'false'}\n")
    if todo["refresh"] and args.part != "send":
        client = digests.Claude() if os.environ.get("ANTHROPIC_API_KEY") else None
        if client is None:
            print("No ANTHROPIC_API_KEY: papers are saved without summaries.")
        print("refresh:", refresh(store, now, client))
        store.set(META, "job", {"lastRefresh": iso(now)})
    if todo["weekly"] and args.part != "send":
        issue = prepare_issue(store, now)  # decided now, so the site rebuild can show it before it's sent
        print("issue:", {k: (len(v) if isinstance(v, list) else v) for k, v in issue.items()})
    if todo["weekly"] and args.part != "prepare":
        print("weekly:", send_issues(store, mailer, now, cfg))
        store.set(META, "job", {"lastIssue": issue_id(now), "lastIssueAt": iso(now)})
    if args.dry_run:
        print(f"Dry run: {len(mailer.sent)} email(s) {'sent as a preview' if args.preview_to and not local_preview else 'written to ' + args.outbox}; nothing saved.")


if __name__ == "__main__":
    main()
