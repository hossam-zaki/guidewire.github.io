# guidewIRe Reads

The IR reading list at `/reading/` and the weekly email that goes with it, for everyone from
medical students to attendings. Every Monday morning a subscriber gets either or both of:

- **New papers.** The week's new IR research: everything in JVIR and CVIR, plus IR papers from 31
  major journals (NEJM, Lancet, JAMA, Radiology, J Hepatol, Stroke, JNIS, J Vasc Surg and more;
  `data/major_journals.json`). The strongest study of the week is the **paper of the week**, with
  its full summary in the email; 4 more follow with a one-line takeaway, an area label, a
  link to the full summary and, where one exists, the matching guidewIRe procedure guide. The rest
  are on the issue's web page.
- **A seminal paper.** One paper from the list every IR should know (54 papers), with why it
  matters, a short summary and the two most-cited papers that came after it. Each subscriber
  works through the whole list in the same order, a different area of IR each week.

Every issue also has its own page, `/reading/issues/<Monday's date>/`, listed at `/reading/issues/`.

No server: Firestore for storage, GitHub Actions for the schedule, Resend for email, Claude Haiku
for summaries.

### What goes in an issue

- **Every paper once.** A paper goes in the first issue after it reaches PubMed with its abstract,
  and is marked with that issue. Nothing is re-sent, so a quiet week is a short issue (or just the
  seminal paper, with a line saying so), never a rerun.
- **Five in the email, the rest on the web.** Every new paper goes on the issue's page; the email
  carries the paper of the week and 4 more. In a light week the empty slots go to the best papers
  from the last two months that were on a page but never in an email, under "From recent weeks".
  A paper is in at most one email.
- **Two months of lookback.** Each Monday's pull covers the last 60 days, so a paper indexed late,
  or whose abstract reaches PubMed weeks after the paper, still makes an issue.
- **Only IR.** Major-journal papers are found by IR terms in the title or abstract, with structural
  heart and coronary titles excluded in the search, and then kept only if Claude judges the paper
  to be about IR practice (`ir_relevant`). A cancer drug trial that mentions embolization in
  passing doesn't make it.
- **Best first.** RCTs, then meta-analyses, guidelines, cohorts, reviews; within a type, the big
  general and specialty journals (tier 1), then JVIR/CVIR, then the rest; then papers with a
  summary; then newest. The paper of the week is the top paper with a summary.
- **Spread out.** No area (oncology, neuro, venous and PE, ...) takes more than 1 of the 5 papers in
  an email while papers from other areas are waiting.
- JVIR and CVIR put out 4 to 16 research papers a week with abstracts (median 10, June to December
  2026); the major journals add roughly 5 to 10 IR papers after filtering.

## How it fits together

```
/reading/ form   ──create──▶ reading_signups ─┐
unsubscribe page ──create──▶ reading_actions ─┤
                                              ▼
            .github/workflows/newsletter.yml, Monday 11:17 UTC (backups Mon 12:47 and 17:17, Tue and Wed 11:17)
              │ 1. sync: sign-ups -> reading_subscribers (active at once), signed clicks -> unsubscribed
              │ 2. PubMed pull (last 10 days) -> Claude summaries (new papers only) -> reading_papers
              │ 3. starts deploy.yml and waits, so /reading/ has this week's papers
              │ 4. one issue per active subscriber
              ▼
            Resend ──▶ inbox            reading_papers ──▶ site build ──▶ /reading/
```

- The public can only *create* documents in `reading_signups` and `reading_actions` (rules in
  `static/config.js`). Nobody but the job can read who signed up.
- Sign-up is single opt-in: there is no confirmation email, so a sign-up is active straight away
  and its first issue is the next Monday's. (The confirm page and the `confirm` action still work
  for links sent before this changed.)
- Unsubscribe links carry an HMAC of the subscriber id (`NEWSLETTER_SECRET`), so nobody can
  unsubscribe someone else. A forged click is counted and ignored.
- Every step is idempotent: issue ids are the Monday's date, and each subscriber records the last
  issue sent, so a late, doubled or re-run job never sends twice.
- GitHub sometimes delays or drops scheduled runs (on Dec 21, 2026 both Monday tries failed to
  start). Hence the backup tries through Wednesday 11:17 UTC, all off the hour, when GitHub is busiest: a run as late as Wednesday, scheduled
  or a manual "auto" run from the Actions tab, still sends a missed Monday issue, and once it is
  out every later try does nothing.

| File | What it is |
| --- | --- |
| `newsletter.py` | The job: `auto`, `sync`, `refresh`, `weekly`, all with `--dry-run`. |
| `digests.py` | Claude Haiku 5.5 summaries from the abstract, with the number check (every number must appear in the abstract; retried once, then dropped), plus a headline, IR relevance, area and related guide (digest-v4). |
| `pubmed.py` | PubMed E-utilities: the JVIR/CVIR pull by ISSN and the major-journal pull by IR terms. |
| `add_seminal.py` | Adds papers to the seminal list: record from PubMed, summary and "why" from the abstract (number-checked), "after" from OpenAlex. |
| `emails.py`, `mailer.py` | Email HTML and text; Resend or a local outbox folder. |
| `store.py` | Firestore (Admin SDK) or an in-memory store for tests and dry runs. |
| `data/seminal.json` | The seminal list with saved summaries and "what came after". |
| `data/journals.json` | JVIR and CVIR with their ISSNs (checked against the NLM Catalog). |
| `data/major_journals.json` | The 31 other journals (PubMed abbreviations, tier), the IR search terms and the excluded title terms. |
| `data/recent.json` | A snapshot of new papers (Dec 13, 2026) for local builds without Firestore. |

## Launch checklist

Nothing sends until these are done; until then the weekly job logs a notice and exits.

1. **Firestore rules.** Paste the `reading_signups` and `reading_actions` rules from
   `static/config.js` into Firebase console → Firestore → Rules, next to the existing ones, and
   publish. Without them the form says "Something went wrong".
2. **Resend.** Create an account, add and verify a sending domain (e.g. guidewireapp.com: a few
   DNS records), create an API key. Free tier: 3,000 emails a month, 100 a day.
3. **GitHub secrets and variables** (Settings → Secrets and variables → Actions):
   `NEWSLETTER_SECRET` (`python3 -c "import secrets; print(secrets.token_hex(32))"`),
   `RESEND_API_KEY`, `ANTHROPIC_API_KEY`, optionally `NCBI_API_KEY`; variable `MAIL_FROM`
   (e.g. `guidewIRe Reads <reads@guidewireapp.com>`), optionally `MAIL_POSTAL_ADDRESS`.
4. **Try it:** Actions → Newsletter → Run workflow with dry run on. The emails it would send come
   back as an artifact. Then sign up yourself on `/reading/` and run `weekly` once with dry run
   off.

Costs: Claude is about $0.0004 a paper, and each paper is summarized once, the week it first
appears (the 60-day lookback re-reads PubMed, not Claude). A normal week is about 10 JVIR/CVIR
papers and 10 to 16 major-journal candidates: roughly 25 calls, about 1 cent a week or 5 cents a
month. The first run after this change summarizes the backlog since Dec 15 once (well under 10
cents). `MAX_SUMMARIES` caps a run at 120 calls (about 5 cents) whatever PubMed returns; anything
left waits for the next week. Resend is free at this size. GitHub Actions minutes are free for a
public repo.

## Run it locally

```bash
python3 tests/test_reading.py                                             # no network, no API calls
python3 -m reading.newsletter auto --dry-run --cred ~/keys/guidewire-firebase.json   # reads Firestore, writes nothing
python3 -m reading.newsletter weekly --dry-run --cred ~/keys/guidewire-firebase.json --now 2026-12-14T11:30:00Z
```

Dry-run emails land in `reading/outbox/` (ignored by git). With `ANTHROPIC_API_KEY` set,
`refresh` and `weekly` call Claude even in a dry run (a fraction of a cent).

To add seminal papers, add a line to `ADD` in `add_seminal.py` (a PMID checked against PubMed, a
short tag, the topic and the study type) and run `python -m reading.add_seminal` with
`ANTHROPIC_API_KEY` set. It never writes a summary or a "why" by hand: both come from the abstract
and pass the number check, or are left out.

## Known limits

- The seminal list needs review by an IR attending, the 11 papers added in December 2026
  (`review: pending`) first. 5 papers have no summary (no abstract in PubMed, or the summary
  failed the number check).
- Relevance, area and guide labels are Claude's judgment from the abstract; an odd one can slip
  through. Adjust `terms` and `exclude_title` in `data/major_journals.json` if a kind of paper keeps
  getting in or left out.
- Unsubscribe links open a page rather than unsubscribing in one click from the mail client's
  button (RFC 8058 needs a server that accepts a POST). Gmail and Yahoo require that only for
  senders of 5,000+ emails a day.
- GitHub turns off scheduled workflows in a repo with no commits for 60 days; the nightly site
  build doesn't count. Re-enable it from the Actions tab if that happens.
