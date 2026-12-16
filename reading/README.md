# guidewIRe Reads

The IR reading list at `/reading/` and the weekly email that goes with it. Every Monday a
subscriber gets either or both of:

- **New papers:** research from JVIR and CVIR that reached PubMed in the last 7 days (letters,
  comments and errata left out), each with a one-line takeaway. Up to 8 in the email; the rest are
  on the site.
- **A seminal paper:** one paper from the list every IR should know, with why it matters, a short
  summary and the two most-cited papers that came after it. Each subscriber works through the
  whole list (43 papers) in the same order, a different area of IR each week.

It's the IR-only version of Prerounds (`~/Projects/specialty-newsletter`), rebuilt to fit this
site: no server, Firestore for storage, GitHub Actions for the schedule, Resend for email.

## How it fits together

```
/reading/ form   ──create──▶ reading_signups ─┐
unsubscribe page ──create──▶ reading_actions ─┤
                                              ▼
            .github/workflows/newsletter.yml, Monday 11:00 UTC (backup try 12:30)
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
- GitHub sometimes delays or drops scheduled runs. Hence the 12:30 backup, and a run as late as
  Wednesday (a manual "auto" run from the Actions tab, say) still sends a missed Monday issue.

| File | What it is |
| --- | --- |
| `newsletter.py` | The job: `auto`, `sync`, `refresh`, `weekly`, all with `--dry-run`. |
| `digests.py` | Claude Haiku 5.5 summaries from the abstract, with the number check (every number must appear in the abstract; retried once, then dropped). Same prompt as Prerounds (digest-v3). |
| `pubmed.py` | PubMed E-utilities pull, copied from Prerounds. |
| `emails.py`, `mailer.py` | Email HTML and text; Resend or a local outbox folder. |
| `store.py` | Firestore (Admin SDK) or an in-memory store for tests and dry runs. |
| `data/seminal.json` | The seminal list with saved digests and "what came after". Made by `import_prerounds.py`. |
| `data/journals.json` | JVIR and CVIR with their ISSNs (checked against the NLM Catalog in Prerounds). |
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

Costs: Claude is about $0.0004 a paper (31 papers for $0.012 on Dec 13), so under $0.10 a month.
Resend is free at this size. GitHub Actions minutes are free for a public repo.

## Run it locally

```bash
python3 tests/test_reading.py                                             # no network, no API calls
python3 -m reading.newsletter auto --dry-run --cred ~/keys/guidewire-firebase.json   # reads Firestore, writes nothing
python3 -m reading.newsletter weekly --dry-run --cred ~/keys/guidewire-firebase.json --now 2026-12-14T11:30:00Z
```

Dry-run emails land in `reading/outbox/` (ignored by git). With `ANTHROPIC_API_KEY` set,
`refresh` and `weekly` call Claude even in a dry run (a fraction of a cent).

To update the seminal list after changing it in Prerounds:
`python3 reading/import_prerounds.py ../specialty-newsletter`. To add a paper here directly, add an
entry to `data/seminal.json` with a PMID checked against PubMed; leave `digest` null rather than
writing one by hand.

## Known limits

- Only JVIR and CVIR, about 6 to 10 research papers a week. More journals (e.g. JNIS, Radiology's
  IR papers) go in `data/journals.json` with their ISSNs.
- The seminal list is Prerounds' first pass and still needs review by an IR attending; 5 of the 43
  have no summary (no abstract in PubMed, or the summary failed the number check).
- Unsubscribe links open a page rather than unsubscribing in one click from the mail client's
  button (RFC 8058 needs a server that accepts a POST). Gmail and Yahoo require that only for
  senders of 5,000+ emails a day.
- GitHub turns off scheduled workflows in a repo with no commits for 60 days; the nightly site
  build doesn't count. Re-enable it from the Actions tab if that happens.
