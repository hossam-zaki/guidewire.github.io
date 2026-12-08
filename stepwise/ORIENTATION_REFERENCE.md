# Accepted angiogram orientation

## Update, 7 December 2026: wide aortograms intermittently read as PA

A reviewer, then the user, saw the GI visceral aortogram (and the Y90
aortogram) read as PA, "sometimes, not always", while R/L and ANT/POST were
labelled correctly; the celiac and later selective runs looked right.
Geometry, markers, LAO/RAO, the room view and the drag were all checked and
correct. The cause was two depth cues disagreeing, which makes a projection
image bistable (a Necker cube):

- **Magnification.** `gl.js` had the eye at the tube (`DETECTOR_SIDE = -1`),
  so posterior structures were magnified most and read as nearest. On a
  wide field this is large: tube-side versus detector-side perspective moves
  structures by 16.5% of the field on the GI aortogram (superior gluteals
  worst), 15.7% on Y90, 12.4% on the pelvic run, 4.4% on celiac, under 1%
  on CHA and superselective.
- **Drag.** `app.js` `DRAG_SENSE` makes the anterior surface follow the
  cursor, which reads anterior as nearest.

On selective runs the magnification is negligible and the drag wins (AP).
On the wide runs the magnification competes with it and the percept flips.

For comparison, AngioSim (angiosim.io) uses the same frame and tube-side
perspective but drags the other way (dragging right goes to LAO, so the
posterior surface follows the cursor): its two cues agree, on posterior.

Fix: keep the approved drag and make the magnification agree with it.
`gl.js` now uses `DETECTOR_SIDE = 1`, `DISPLAY_MIRROR = 0` (the eye at the
detector, anterior magnified most), which also matches `render.js` and
`room3d.js`. The orthographic layout, LAO/RAO, CRA/CAU, markers and drag
are unchanged. If either cue is ever changed, change the other with it.
(A first attempt the same day flattened the perspective instead; that only
weakened the conflict and the user still saw PA, so it was dropped.)

## Update, 4 December 2026: LAO and RAO corrected (user request)

The user confirmed that going RAO actually showed LAO. LAO now views from
the patient's left-anterior, as on a real C-arm: structures further back
(the spine) shift to the image right of structures in front, and RAO is the
reverse. The fix negates only the oblique angle in `gl.js` `_aim`,
`render.js` `makeCamera` and `viewscore.js` `axes`; keep the three in step.
AP, the anterior/posterior depth, and CRA/CAU are unchanged and remain as
accepted below.

A first attempt (artifact v41) negated both angles. That projects exactly as
if the anatomy were flipped front to back, the user saw anterior and
posterior swapped, and it was reverted. Do not negate the craniocaudal angle.

Because only the oblique label changed, the reference image below that was
accepted as **LAO 5 / CAU 22** is now reached at **RAO 5 / CAU 22**.

The middle rectal artery was also moved: it ended 27 mm behind the front of
the sacrum, which put the rectum inside the bone. It now ends on the rectal
wall, in front of the sacrum and behind the cervix and vagina.

`tests/orientation.test.js` pins the LAO/RAO direction and the anterior or
posterior course of the pelvic arteries.

### Same day: anterior read as posterior, and the room was a mirror image

- **Perspective.** The user reported that what should be posterior read as
  anterior. The angiogram's perspective eye sat in front of the patient, so
  anterior vessels were magnified most (inferior epigastrics 1.08x,
  superior gluteals 0.93x at AP). On a real C-arm the tube is under the
  table and posterior vessels magnify most. `gl.js` now uses
  `DETECTOR_SIDE = -1` (eye at the tube, behind the patient) with
  `DISPLAY_MIRROR = 1` (image read from the detector side). The layout is
  unchanged orthographically: patient left on the image right, LAO/RAO as
  above. Only the magnification flipped: superior gluteals 1.08x,
  inferior epigastrics 0.93x.
- **Room view.** `room3d.js` stood the patient up by flipping y alone,
  which is a mirror: with her head on the viewer's left, the near side was
  labelled L, though a supine patient's near side is her right. The room now
  turns the anatomy 180 degrees about her long axis (`fy` negates x and y,
  the body group is scaled -1, -1, 1), the L/R tags swap, and the gantry's
  oblique is negated so LAO puts the detector over her left.
- **CRA/CAU (later the same day).** With LAO/RAO, the perspective and the
  room fixed, the user still saw anterior and posterior swapped. The
  remaining cause was the craniocaudal angle: a CAU image dropped anterior
  structures and raised posterior ones, the reverse of an outlet view, and
  disagreed with the room, which tilts the detector correctly. The
  craniocaudal angle is now negated as well (`gl.js` `_aim`, `render.js`
  `makeCamera`, `viewscore.js` `axes`). CAU 25 lifts anterior structures
  over the sacrum (outlet), CRA 25 lowers them (inlet). The v41 attempt
  negated both angles too, but with the perspective eye in front and the room
  still mirrored, which is why it read as anterior/posterior swapped then.
  In this model the uterine origin opens with a slight cranial tilt
  (LAO 20 CRA 10) rather than caudal; the presets are unchanged.
- **Drag direction (the actual anterior/posterior complaint).** Even with
  every projection correct, the user still saw posterior as anterior. The
  cue was the drag: the image is swung by dragging it, and the eye takes
  whatever moves with the cursor as the near (front) surface. Under v40's
  inverted angles, dragging right swung toward the real RAO and the
  anterior vessels followed the cursor; once the angles were corrected, the
  same drag made the posterior vessels follow it. `app.js` now maps a drag
  so the anterior surface follows the cursor (`DRAG_SENSE`): dragging right
  swings toward RAO, dragging up toward CAU, on both the anatomy and the
  procedure-mode angiograms. Pad, sliders, arrow keys and the room view's
  own drag are unchanged.

On 19 October 2026, after reverting the anatomy-audit changes, the user explicitly
confirmed: “This is the correct orientation I want. Study this.”

Use this restored rendering as the orientation baseline for subsequent work.
The user wants the patient to read as supine, with the image intensifier above
the patient, and the inferior epigastrics reading as anterior, coming toward
the detector/viewer. Preserve the current vessel movement and overlap as the
C-arm angles change.

## Observed reference view

- Pelvic arteriogram at **LAO 5 / CAU 22**.
- Grayscale; labels, colour and depth overlay off.
- Collaterals, fibroids, bone and uterus on.
- The iliac bifurcation is superior, external iliac/femoral vessels descend
  along the sides, uterine branches turn inward inferiorly, and the thin
  inferior epigastrics ascend from the external iliacs.

These angles identify the view inspected at acceptance; they are not a request
to change the application's default angles.

## Implementation baseline

- `js/model.js`: `ROLL_180 = 1`, `RX = -1`; authored points pass through
  `tx(p) = [p.x * 1.72 * RX, p.y * 1.5 * RX, p.z]`.
- `js/gl.js`: `DETECTOR_SIDE = -1`, `DISPLAY_MIRROR = 1` (since 4 December
  2026; previously 1 and 0); source camera uses
  `run.center - beamDirection * 750`, without an additional scene transform.
- `js/render.js`: existing projection signs and display mirroring match this
  accepted convention. The existing fallback remains orthographic.
- `js/room3d.js`: anatomy turned 180 degrees about the long axis for display
  (previously a y-only flip, `ROOM_FLIP_Y = -1`, which mirrored the patient).
- The existing depth overlay has its own Y-sign handling. Do not propagate
  that sign into the angiogram geometry as an automatic correction.

## Preserve during future work

Anatomical detail and grayscale realism changes must preserve this displayed
orientation. Do not introduce a shared coordinate transform, reverse the beam,
flip the image, or change angle signs merely to reconcile axis comments.
If a future change requires touching projection or pose, compare its rendered
result with this baseline at identical AP, RAO, LAO and cranial/caudal angles.
Any intended change to the accepted viewing convention needs an explicit visual
review with the user before replacing it.

The anatomy-audit implementation and its later orientation corrections were
rejected and reverted. They are not the reference implementation.
