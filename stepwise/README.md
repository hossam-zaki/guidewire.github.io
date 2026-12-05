# IR Stepwise

Interactive procedure walkthroughs with simulated angiograms and a 3D C-arm
room, published at `/stepwise/` on the guidewIRe site.

## Where this came from

Copied from the `ir-stepwise` repo (`hossam-zaki/ir-stepwise`, commit `1ec381a`
plus the uncommitted work in that folder on 5 Dec 2026). The site repo is now
the home for the published version; `build.py` wraps `index.html` in the
guidewIRe header and serves `css/` and `js/` alongside it.

Changes made here, compared with `ir-stepwise`:

- **guidewIRe is the default style.** `css/app.css` now uses the guidewIRe
  palette (black, charcoal surfaces, white active states, muted teal) and SF
  type in its `:root` variables, and its end section adds the site header,
  the toolbar and rounded controls. The Google Fonts (IBM Plex Mono,
  Newsreader) are no longer loaded.
- **Selected-vessel highlight is white** instead of ivory in `js/render.js`
  and `js/room3d.js`.
- **Deep links.** `?proc=<id>` (uae, pae, ivc, gi, y90, sae, pe) opens that
  procedure, and switching procedure updates the address. Articles link here.
- **Room view proportions.** The patient figure in `js/skeleton.js` `body()`
  was too short for the true-scale spine, so the upper ribs sat around the
  head. The trunk now reaches T1 (shoulders at z ~610), the head and arms moved
  up to match, and the table and camera in `js/room3d.js` were lengthened and
  reframed. The bones themselves, and so the angiograms, are unchanged.
- **Header.** The original "IR STEPWISE" badge is replaced with a title block
  (`.sw-title`) under the site's floating header.

## Pulling in later ir-stepwise changes

Copy changed `js/` files over, except the ones edited here, which need
merging rather than overwriting: `css/app.css`, `index.html`, `js/app.js`,
`js/skeleton.js` (figure proportions), `js/room3d.js` (table, camera,
highlight) and `js/render.js` (highlight colour).

## Tests

`tests/` is kept from ir-stepwise. Run `node --test tests/model.test.js` (and
`orientation.test.js`, `viewscore.test.js`) from this folder.
