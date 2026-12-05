# guidewIRe website

Marketing site for the guidewIRe app: a landing page with email sign-up, a
public library of every procedure guide built from the app's Firestore data, and
IR Stepwise, interactive procedure walkthroughs with simulated angiograms.

Live at https://hossamzaki.com/guidewire.github.io/ (GitHub Pages, under the custom domain
on the hossam-zaki user site).

## How it deploys

`.github/workflows/deploy.yml` builds the site from Firestore and publishes it to
GitHub Pages. It runs on every push to `main`, nightly at 07:00 UTC (so procedure
edits made in Firestore show up the next day), and on demand from
**Actions → Deploy site → Run workflow**.

It needs one repository secret, `FIREBASE_SERVICE_ACCOUNT`: the full JSON of a
Firebase service-account key (Firebase console → Project settings → Service
accounts → Generate new private key). Never commit the key file itself.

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

## Files

- `build.py`: generates everything in `public/` (Python standard library, plus
  `firebase-admin` for `--firestore`)
- `static/`: CSS, JS, sign-up config, app screenshots (`static/screens/`, captured
  from the iOS simulator, iPhone 16, 9:41 status bar)
- `assets/`: procedure icons, logo and app icon, copied from the app repo
- `static/calculators.js` + `static/calculators.json`: the calculators at
  `/calculators/`. Inputs come from the app's `calculators_page.dart`; the
  formulas carry the same corrections as the app (MELD 3.0, MELD-Na, BOVA, VCSS,
  WIfI, questionnaires). Check them with `node tests/calculators.test.js`.
- Supply Room pages at `/supply-room/` are built from the Firestore
  `supply_room` collection (98 items), with category icons in `assets/supply/`.
  Manufacturer product photos are not republished.
- `stepwise/`: IR Stepwise, the interactive walkthroughs published at
  `/stepwise/`. This repo is its only home (see `stepwise/README.md`). Articles with a matching walkthrough
  link to it via `STEPWISE_PROCS` in `build.py`.

## Email sign-ups

The forms write to the Firestore collection `waitlist` in `guidewire-d3be6`,
using the public Firebase Web API key in `static/config.js`. A Firestore security
rule (shown in that file) lets anyone add an email but nobody read or change the
list. View sign-ups in the Firebase console under Firestore → `waitlist`.
