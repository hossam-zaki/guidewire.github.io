# guidewIRe website

Marketing site for the guidewIRe app: a landing page with email sign-up, a
public library of every procedure guide built from the app's Firestore data, and
IR Stepwise, interactive procedure walkthroughs with simulated angiograms.

Live at https://guidewireapp.com/ (GitHub Pages; the old address,
https://hossamzaki.com/guidewire.github.io/, redirects there).

## How it deploys

`.github/workflows/deploy.yml` builds the site from Firestore and publishes it to
GitHub Pages. It runs on every push to `main`, nightly at 07:00 UTC (so procedure
edits made in Firestore show up the next day), and on demand from
**Actions → Deploy site → Run workflow**.

It needs one repository secret, `FIREBASE_SERVICE_ACCOUNT`: the full JSON of a
Firebase service-account key (Firebase console → Project settings → Service
accounts → Generate new private key). Never commit the key file itself.

## Tests

`.github/workflows/tests.yml` runs the tests on every pull request, with no secrets.
To run the Python ones yourself: `python3 -m unittest discover -s tests -t .`
It leaves out `tests/calculators_vs_app.test.js`, which needs the private app repo, so
run that by hand after a sync (see "Keeping in step with the app").

## Build locally

```bash
pip install -r requirements.txt
python3 build.py --firestore --cred ~/keys/guidewire-firebase.json
python3 -m http.server -d public 8080
```

`--firestore` reads the `procedures_test` collection (the one the app uses),
read-only. Procedures with no description or steps, or with `published: false`,
are skipped. Without `--firestore`, the build reads `articles/*.json` instead (not
included in this repo). `--base-path /guidewire.github.io` builds for the
GitHub Pages subfolder; the workflow sets it automatically, and it becomes empty
if you add a custom domain.

Figures stored as Google Drive links are shown inline, which needs each file
shared as "Anyone with the link".

A Google Drive link in a guide's `videos` is one of guidewIRe's own overview
films. It is featured at the top of the guide (YouTube links go in the Videos
section) and also needs "Anyone with the link".

## Files

- `build.py`: generates everything in `public/` (Python standard library, plus
  `firebase-admin` for `--firestore`)
- `static/`: CSS, JS, sign-up config, app screenshots (`static/screens/`, captured
  from the iOS simulator, iPhone 17 Pro Max, 9:41 status bar, resized to 786×1704)
- `assets/`: procedure icons, Supply Room icons, logo and app icon, copied from
  the app repo (see "Keeping in step with the app")
- `static/calculators.js`, `static/calculators.json`, `static/calculator_engine.js`:
  the calculators at `/calculators/`. The inputs (`calculators.json`) and the
  scoring (`calculator_engine.js`, the app's `CalculatorEngine` compiled to
  JavaScript) both come from the app through `sync_from_app.py`, so every score
  and every line of result text is the app's own. `calculators.js` only draws the
  form and results. Check them with `node tests/calculators.test.js`.
- `static/rehearse.js`: "Rehearse the steps" on every guide's Technique section. It
  covers the steps of the reading level on screen; the reader recalls each one, reveals it,
  and marks "Had it" or "Missed it", then can practice just the missed steps. The last
  full pass per guide and level is kept in the browser's localStorage
  (`gw-rehearse:<guide>:<level>`) and shown next time; nothing is sent anywhere. It only
  hides and shows the guide's own text. Check it with `node tests/rehearse.test.js` and
  `python3 tests/test_rehearse.py`; `tests/rehearse_dom.test.js` clicks through a whole pass on a
  built page (needs `npm install --no-save jsdom`, and skips without it).
- `static/topics.json`, `static/topics.js`: the open topics board at the top of
  `/contribute/` (`#topics`). It lists guides the team wants written next: ones open to
  claim, ones under way (claimed, drafting, in review, with the writer's name and due date
  if set) and ones now published. **To change it, edit `static/topics.json`** (its `_help`
  lines explain each field) and push to `main`; the build stops with a plain message if a
  field is wrong. A topic turns to published by itself once the guide named in its `guide`
  field is on the site. "Claim this topic" fills in the application form below the board
  ("Write a guide", and "Claim: <topic>" as the first line of the topics box), so a claim
  arrives in the same `applications` collection as any application, with `source` set to
  `topic:<id>`: no new collection or rule. Nobody is moved along automatically; once you
  confirm a claim by email, change that topic's `stage` (and add the writer's name only with
  their OK). `?topic=<id>` in a link opens the page with that topic claimed. Check it with
  `python3 -m unittest tests.test_topics` and `node tests/topics.test.js`;
  `tests/topics_dom.test.js` sends a claim through the real form on a built page (needs
  `npm install --no-save jsdom`, and skips without it).
- `static/edit.js`: "Suggest an edit" on every guide, a button in the byline (beside
  "Cite this guide") and a link at the end of the guide. A reader picks the section (from
  the guide's table of contents), says what should change, and can add a source and an
  email for a reply; text they selected in the guide just before is quoted and picks the
  section. Each suggestion is saved to the Firestore collection `edit_suggestions`, which
  is create-only for the public (rule in `static/config.js`), so read them in the Firebase
  console; nothing on the page changes. Spam guards: a hidden honeypot field (nothing is saved, and the form offers the email instead), at least 3
  seconds between opening and sending, at most 3 links, and one send per 30 seconds and five
  an hour per browser (`gw-edit-sent` in localStorage). If saving fails (including before
  the rule is published) the form offers the same text as an email to `CONTACT_EMAIL`.
  Check it with `node tests/edit.test.js` and `python3 -m unittest tests.test_edit`;
  `tests/edit_dom.test.js` runs the form on a built page with a fake Firestore (needs
  `npm install --no-save jsdom`, and skips without it).
- Supply Room pages at `/supply-room/` are built from the Firestore
  `supply_room` collection (98 items), with category icons in `assets/supply/`.
  Device photos (`assets/supply-photos/`, copied from the app by
  `sync_from_app.py`) show on the cards and item pages; each item page credits
  the image's owner and links to the page it came from (`sources.json`).
- Name that device at `/supply-room/quiz/`: a photo quiz built from the same Supply
  Room data. Each question shows a device photo and asks its name, then which
  description fits, with four choices each; up to ten devices a round, by shelf or all together
  (`?cat=Wires` opens one shelf). Only devices with a photo and a line describing them
  are asked; Imaging is left out, and so are the devices in `QUIZ_DONT_ASK` (`build.py`), mostly
  because the photo shows their name; those are only offered as wrong choices. The description is the device's subtitle, else its
  first indication. The `QUIZ_` lists in `build.py` name the devices whose name or description would also
  be right for another (Viabahn for Covered Stent), so they're never its wrong choices;
  check them when a Supply Room device is added. `build_supply_quiz()` in `build.py` writes the data into the page and
  `static/quiz.js` runs it; nothing is saved. Check it with `python3 -m unittest
  tests.test_quiz`, `node tests/quiz.test.js` and `node tests/quiz_dom.test.js`
  (jsdom, placeholder devices in `tests/fixtures/quiz/`).
- Search by condition: the library search box and the site-wide search (⌘K) also
  match each guide's indications, from all three reading levels, and the other
  names its Guidelines procedures list in `static/periprocedural.json` (TACE,
  ascites, BPH). A guide found that way shows the indication that matched.
  `static/match.js` holds the word matching both use, including a short list of
  plain equivalents (bleed = hemorrhage, GI = gastrointestinal, HCC =
  hepatocellular carcinoma). Add to that list only spellings, abbreviations and
  organ adjectives. Check it with `node tests/match.test.js` and
  `python3 -m unittest tests.test_condition_search`; `tests/condition_search_dom.test.js`
  runs the real pages in jsdom (`npm install --no-save jsdom` first).
- `stepwise/`: IR Stepwise, the interactive walkthroughs published at
  `/stepwise/`. This repo is its only home (see `stepwise/README.md`). Articles with a matching walkthrough
  link to it via `STEPWISE_PROCS` in `build.py`.
- Case prep sheets at `/articles/<guide>/prep/` (`build_prep()` in `build.py`,
  `static/prep.css`, `static/prep.js`), linked from the top of every guide: one page
  to get ready for a case, with tick boxes for the workup and equipment, the
  guide's SIR bleeding risk, lab thresholds and antibiotics from
  `static/periprocedural.json` (verified values only; blood thinner holds and CIRSE
  stay on `/guidelines/`), the steps, aftercare and complications, and lines for
  notes when printed. It opens at High Yield. Ticks are kept in the browser's
  localStorage (`gw-prep:<guide>`) until the end of that day and the level choice
  under `gw-prep-level`; nothing is sent anywhere. The pages are `noindex` and left
  out of the sitemap, since each is a view of its guide. Check them with
  `python3 tests/test_prep.py` (builds from the placeholder guides in
  `tests/fixtures/`) and `node tests/prep.test.js`.

## Keeping in step with the app

The app ([IR-Essentials](https://github.com/hossam-zaki/IR-Essentials)) is the
source of truth for icons, guide categories and calculators. Guide text comes from the same
Firestore collection, so content edits show up on the next build without any
change here. After changing icons or calculators in the app, run, with both
repos checked out side by side and the Dart SDK installed (it comes with
Flutter):

```bash
python3 sync_from_app.py ../IR-Essentials
python3 tests/test_icons.py
python3 tests/test_categories.py
node tests/calculators.test.js
node tests/calculators_vs_app.test.js ../IR-Essentials
```

`sync_from_app.py`:

- copies the app's procedure icons into `assets/icons/` (and deletes ones the
  app dropped) and the Supply Room icons into `assets/supply/`;
- writes `assets/icons/icons.json` from the app's
  `lib/constants/procedure_icons.dart`, so `build.py` picks the same icon for
  each guide as the app does, including the per-procedure overrides (the PE
  procedures, HAE) and alias spellings. Each copied icon gets a small SVG filter
  that keeps its white highlights see-through under the site's CSS-mask tint,
  matching the app's colour filter;
- writes `static/categories.json` from the app's
  `lib/constants/procedure_categories.dart`: the seven guide categories
  (Cardiovascular, Abdominal/GI, GU, MSK, Endocrine, Pulmonary, Venous) and
  which guide goes in which. Firestore still holds older, finer categories;
  `build.py` maps them the same way the app does;
- writes `static/calculators.json` (categories, inputs, labels, options, help
  text) from the app's `lib/pages/calculators_page.dart` and
  `lib/utils/calculator_engine.dart`;
- compiles `lib/utils/calculator_engine.dart` with `dart compile js` into
  `static/calculator_engine.js`. The build doesn't need Dart: the compiled file
  is committed.

`tests/test_icons.py` checks every guide's icon against the app's choice.
`tests/calculators.test.js` checks published examples (most confirmed on
MDCalc), and `tests/calculators_vs_app.test.js` runs every case in the app's
`calculator_verification/` files through the site's page code. Commit the
result, then retake the `static/screens/` shots if the app's look changed.

## guidewIRe Reads (/reading/)

The IR reading list (43 seminal papers, plus new JVIR and CVIR papers) and a weekly email of
both, sent by `.github/workflows/newsletter.yml`. Code, data and the launch checklist are in
[`reading/README.md`](reading/README.md). Check it with `python3 tests/test_reading.py`.

## Your guides (saved and recently read)

Every guide has a Save button (in the sticky reading-level bar, and under the
title on phones). The home and Articles pages show a "Your guides" panel with the
saved guides and the last six read, each linking back to the section the reader
reached ("Continue at Technique"). It all lives in `static/saved.js` and the
browser's localStorage (`gw-guides`); nothing is sent anywhere, and the privacy
page says so. With storage blocked, neither the button nor the panel appears.
Check it with `python3 -m unittest tests.test_saved`, `node tests/saved.test.js`
and, with jsdom installed (`npm install --no-save jsdom`),
`node tests/saved_dom.test.js`.

## Email sign-ups

The forms write to the Firestore collection `waitlist` in `guidewire-d3be6`,
using the public Firebase Web API key in `static/config.js`. A Firestore security
rule (shown in that file) lets anyone add an email but nobody read or change the
list. View sign-ups in the Firebase console under Firestore → `waitlist`.

## Analytics

Visitor numbers come from Google Analytics 4, through the same Firebase project
(`guidewire-d3be6`), so the app's analytics can land in the same place once it
ships. Every page, IR Stepwise included, gets the tag from `analytics_tag()` in
`build.py`; it's off while `GA_MEASUREMENT_ID` there is empty.

To turn it on:

1. Firebase console → Project settings → **Integrations** → Google Analytics →
   Enable (create a new Analytics account or link an existing one).
2. Project settings → General → Your apps → the Web app → SDK setup and
   configuration → Config. Copy `measurementId` (it looks like `G-XXXXXXXXXX`).
3. Paste it into `GA_MEASUREMENT_ID` in `build.py` and push to `main`.
4. To give someone access, open https://analytics.google.com → Admin →
   Property access management → **+** → add their Google account as Viewer
   (or Analyst).

What gets recorded:

- page views, visitors, countries, devices and where people came from (GA4's
  own enhanced measurement, which also counts scrolls and outbound clicks);
- `sign_up` when an email sign-up saves, with `method` set to the form it came
  from (`hero`, `footer`, `library`, or `article:<slug>`);
- `contributor_application` when the /contribute/ form saves, with its `role` (and the
  `topic` id when it claims one from the open topics board), and `topic_claim_start` when
  someone presses Claim this topic, with the `topic` id;
- `edit_suggestion_open` when a guide's Suggest an edit form opens, with `from` (`byline` or
  `end`), and `edit_suggestion` when one saves, with its `section` and `level` (never the text);
- `calculator_open` with the `calculator` picked (never the inputs or the score);
- `stepwise_open` with the IR Stepwise `procedure` opened (`uae`, `pae`, ...);
- `level_select` with the reading `level` picked on a guide (`hy`, `student`,
  `clinician`).

GA4 counts these events straight away, but shows their details in reports only
once each is registered: Admin → Custom definitions → Create custom dimension,
scope **Event**, with the event parameter `calculator`, `procedure`, `level`,
`method`, `role` or `topic`. It fills in from that day on, not for earlier visits.

No emails or names are ever sent to Analytics. Visits from `localhost` aren't
counted, so local builds don't skew the numbers. Where to look: **Reports →
Realtime** for who is on the site now, **Engagement → Pages and screens** for
the most-visited guides, **Acquisition → Traffic acquisition** for where
visitors came from. In Admin → Events, mark `sign_up` as a key event to see the
sign-up rate.
