# Angiogram rendering

The user-approved viewing convention is recorded in
[ORIENTATION_REFERENCE.md](ORIENTATION_REFERENCE.md). Preserve it during further
anatomy and rendering work.

The app renders a synthetic, static contrast-filled arterial tree. The main
viewer and procedure preview now share the WebGL pipeline in `js/gl.js`, with
`js/render.js` retained as the Canvas fallback and annotation layer.

## Realism changes

- Added connected, asymmetric perifibroid feeders and finer branches. These
  inherit the existing fibroid supply assignments and selective injection tree.
- Reattached branch origins to the final parent centerlines after procedural
  meandering. Removed the artificial narrowing at every named segment boundary.
- Compute ray distance per fragment, use 32-bit accumulation when supported,
  and use a local reference distance for each closed mesh. This reduces numerical
  errors when subtracting entry and exit depths, including on the half-float path.
- Use a faint shifted-mask residual for background anatomy, softer diffuse blush,
  grayscale mottling and stable detector grain. Blur scales with device pixel ratio.
- Removed the page-wide scanline overlay. Labels default to off in both views;
  identification and teaching overlays remain available in the anatomy viewer.
- Tightened and recentered the uterine injection fields so the target anatomy
  occupies more of the image, especially in the small procedure preview.

The [AngioView viewer](https://angioview.com/) informed the visual comparison.
The perifibroid network is an illustrative approximation of the appearance
shown in [Figure 4 of this UAE review](https://pmc.ncbi.nlm.nih.gov/articles/PMC3036525/).
No reference images, patient data, or source code from those sites were copied.

## Verification

Run `node --test tests/model.test.js` for connectivity, selective supply and
deterministic geometry. Run `python3 devserver.py` and open
`http://localhost:8731/tests/render-smoke.html` for browser GPU checks across all
seven injections at AP, RAO 30 and lateral projections. It also checks stable
redraws, the Fibroids toggle, colour overlay, half-float rendering and the Canvas
fallback. The smoke page reports its results directly on screen.

`node build-artifact.js` updates the existing artifact wrapper; CSS and JS still
need to be published alongside it as described by that script.

## Remaining limits

This improves rendering and vascular detail; it does not validate the anatomy.
The main vessels still use hand-authored centerlines, the fibroid network is
procedural, and injection visibility is a tree traversal. There is no contrast
arrival/washout, catheter-motion simulation, or embolization-dependent perfusion.
The existing orientation conventions and clinical lesson text were not audited
as part of this rendering change.

For a later fidelity pass, prioritize clinician-reviewed centerlines traced from
appropriately licensed/de-identified UAE reference runs, then add contrast
transport and separate pre-/post-embolization perfusion states. Adding more
blur or grain alone will not solve those remaining geometry and timing limits.
