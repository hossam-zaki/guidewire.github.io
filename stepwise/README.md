# IR Stepwise

Interactive procedure walkthroughs with simulated angiograms and a 3D C-arm
room, published at `/stepwise/` on the guidewIRe site.

## History

IR Stepwise started in its own repo (`ir-stepwise`), which has been retired:
this folder is now the only place it is developed. It was brought in on
5 Dec 2026 from that repo's last state (commit `1ec381a` plus its uncommitted
work), then changed here:

- **guidewIRe is the default style.** `css/app.css` uses the guidewIRe
  palette (black, charcoal surfaces, white active states, muted teal) and SF
  type in its `:root` variables, and its end section adds the site header,
  the toolbar and rounded controls. The Google Fonts (IBM Plex Mono,
  Newsreader) were dropped.
- **Selected-vessel highlight is white** instead of ivory in `js/render.js`
  and `js/room3d.js`.
- **Deep links.** `?proc=<id>` (uae, pae, ivc, gi, y90, sae, pe) opens that
  procedure, and switching procedure updates the address. Articles link here.
- **Room view proportions.** The patient figure in `js/skeleton.js` `body()`
  was too short for the true-scale spine, so the upper ribs sat around the
  head. The trunk now reaches T1 (shoulders at z ~610), the head and arms moved
  up to match, and the table and camera in `js/room3d.js` were lengthened and
  reframed. The bones themselves, and so the angiograms, are unchanged.
- **Header.** The original "IR STEPWISE" badge became a title block
  (`.sw-title`) under the site's floating header.

## Working on it

Edit the files here, then from the repo root:

```bash
python3 build.py --firestore --cred ~/keys/guidewire-firebase.json
python3 -m http.server -d public 8080   # open http://localhost:8080/stepwise/
```

`build.py` wraps `index.html` (the part between `<!--PAGE-->` markers) in the
guidewIRe header and copies `css/` and `js/` alongside it. Pushing to `main`
deploys.

`RENDERING.md` and `ORIENTATION_REFERENCE.md` record the angiogram rendering
and the accepted C-arm orientation conventions; keep them current when
changing anatomy or projection code.

## Patient-derived GI anatomy

The GI bleed module draws a real patient's arteries, segmented from a CT
angiogram, when `js/patient-gi.js` is loaded before `js/model.js` (it is, in
`index.html`). Vessels whose ends the CTA could not resolve are extended with
extrapolated branches. How it was made, what is patient and what is
extrapolated, and how to regenerate it are in
[`tools/patient_gi/README.md`](tools/patient_gi/README.md). `tools/` is not
copied to the site.

## Patient-derived Y90 anatomy

The Y90 module draws a second patient's CT angiogram when `js/patient-y90.js`
is loaded before `js/model.js`: the celiac, hepatic, splenic, gastric,
superior mesenteric and renal arteries, the liver by arterial territory, the
spleen, kidneys and bones. The intrahepatic branches, the cystic, right
gastric and falciform arteries and the liver above the top of the scan are
extrapolated; the replaced hepatic variants are teaching additions on this
patient; and one to three hepatocellular carcinomas are placed at random in
the liver on each load (`?hcc=<number>` repeats a case). Details and how to
regenerate it are in [`tools/patient_y90/README.md`](tools/patient_y90/README.md).

## Tests

Run `node --test tests/model.test.js` (and
`orientation.test.js`, `viewscore.test.js`) from this folder. The tests load
`js/patient-gi.js`, `js/patient-pe.js` and `js/patient-y90.js` first, as the
page does; the authored Y90 tests load the model without the Y90 patient.
