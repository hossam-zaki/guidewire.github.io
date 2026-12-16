"""guidewIRe Reads: the weekly IR reading email. Run by .github/workflows/newsletter.yml every Monday.

    python -m reading.newsletter auto    --cred key.json   # what the workflow runs; does whatever is due
                                     [--part prepare|send]     # the workflow splits it to rebuild the site in between
    python -m reading.newsletter sync    --cred key.json   # sign-ups and unsubscribes
    python -m reading.newsletter refresh --cred key.json   # pull new JVIR/CVIR papers, summarize them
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
from .store import ACTIONS, PAPERS, SIGNUPS, SUBSCRIBERS, FirestoreStore, MemoryStore, subscriber_id

HERE = Path(__file__).resolve().parent
SEMINAL = json.loads((HERE / "data" / "seminal.json").read_text(encoding="utf-8"))
JOURNALS = json.loads((HERE / "data" / "journals.json").read_text(encoding="utf-8"))
META = "reading_meta"

SEND_WEEKDAY, SEND_HOUR_UTC = 0, 11   # Monday 11:00 UTC: 6am in New York (7am in summer)
CATCH_UP_DAYS = 2                     # a run as late as Wednesday still sends a missed Monday issue
PULL_DAYS = 10                        # look back far enough to catch abstracts that arrive late
ISSUE_DAYS = 7
MAX_NEW = 8                           # new papers listed in an email; the rest are on the site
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

def refresh(store, now: dt.datetime, client=None, days: int = PULL_DAYS, opener=None) -> dict:
    """Pull the last `days` of JVIR and CVIR from PubMed and summarize papers that need it."""
    start = (now - dt.timedelta(days=days)).date().isoformat()
    end = now.date().isoformat()
    kw = {"opener": opener} if opener else {}
    papers, skipped = pubmed.pull_new(JOURNALS, start, end, **kw)
    report = {"pulled": len(papers), "skipped": skipped, "summarized": 0, "failed_check": 0, "no_abstract": 0, "errors": 0}
    known = store.all(PAPERS)
    for p in papers:
        old = known.get(p["pmid"]) or {}
        doc = {k: p[k] for k in ("pmid", "title", "journal", "date", "year", "doi", "kind", "abstract")}
        doc["title"] = doc["title"] or "(untitled)"
        doc["pulledAt"] = old.get("pulledAt") or iso(now)
        status = old.get("digestStatus")
        if status not in FINAL and client is not None:
            dg, status = digests.summarize(doc, client)
            doc.update(digest=dg, digestStatus=status, digestModel=digests.MODEL, digestPrompt=digests.PROMPT_VERSION)
            report[{"ok": "summarized", "failed_check": "failed_check", "no_source": "no_abstract", "error": "errors"}[status]] += 1
        elif status not in FINAL:
            doc.setdefault("digestStatus", "no_source" if not doc["abstract"] else "pending")
        store.set(PAPERS, p["pmid"], doc)
    if client is not None and hasattr(client, "cost_usd"):
        report["claude_cost_usd"] = round(client.cost_usd(), 5)
    return report


def week_papers(store, now: dt.datetime) -> list:
    """Research papers that entered PubMed in the last ISSUE_DAYS days, most useful first."""
    since = (now - dt.timedelta(days=ISSUE_DAYS)).date().isoformat()
    ps = [p for p in store.all(PAPERS).values() if (p.get("date") or "") >= since and p.get("abstract")]
    ps.sort(key=lambda p: p.get("date") or "", reverse=True)  # newest first within each kind (stable sort)
    ps.sort(key=lambda p: (KIND_RANK.get(p.get("kind"), 9), p.get("digestStatus") != "ok"))
    return ps


# ---------------------------------------------------------------- the weekly issue

def issue_id(now: dt.datetime) -> str:
    """The Monday of this week: one issue per subscriber per id."""
    return (now.date() - dt.timedelta(days=now.weekday())).isoformat()


def send_issues(store, mailer, now: dt.datetime, cfg: dict) -> dict:
    iid = issue_id(now)
    new = week_papers(store, now)
    order = seminal_order()
    label = f"{now:%b} {now.day}"
    report = {"issue": iid, "sent": 0, "new_papers": len(new)}
    for sid, s in sorted(store.all(SUBSCRIBERS).items()):
        if s.get("status") != "active" or s.get("lastIssue") == iid:
            continue
        lists = s.get("lists") or ["new", "seminal"]
        k = int(s.get("seminalNext") or 0)
        sem = order[k % len(order)] if "seminal" in lists else None
        unsub = link(cfg["site"], cfg["secret"], "unsubscribe", sid)
        subject, html, text = emails.issue(
            cfg["site"], label, new[:MAX_NEW] if "new" in lists else None, max(0, len(new) - MAX_NEW) if "new" in lists else 0,
            sem, unsub, cfg["postal"], seminal_number=(k % len(order)) + 1, seminal_total=len(order))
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
    ap.add_argument("--part", choices=["all", "prepare", "send"], default="all",
                    help="prepare: sign-ups and papers only; send: sign-ups and the issue only")
    args = ap.parse_args(argv)

    from .mailer import Outbox, Resend
    now = parse(args.now) if args.now else dt.datetime.now(dt.timezone.utc)
    cfg = config_from_env(args.dry_run)
    live = FirestoreStore(args.cred)
    if args.dry_run:
        store = MemoryStore({c: live.all(c) for c in (SIGNUPS, ACTIONS, SUBSCRIBERS, PAPERS, META)})
        mailer = Outbox(Path(args.outbox))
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
    if todo["weekly"] and args.part != "prepare":
        print("weekly:", send_issues(store, mailer, now, cfg))
        store.set(META, "job", {"lastIssue": issue_id(now), "lastIssueAt": iso(now)})
    if args.dry_run:
        print(f"Dry run: {len(mailer.sent)} email(s) written to {args.outbox}; nothing saved.")


if __name__ == "__main__":
    main()
