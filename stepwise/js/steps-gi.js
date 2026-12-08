/* ------------------------------------------------------------------
   steps-gi.js — embolization for gastrointestinal bleeding

   Same shape as the other step sets. `view` jogs the viewer to a run and
   projection; `variant` swaps the bleeding source, so a step about a
   duodenal ulcer puts the extravasation where a duodenal ulcer puts it.
   ------------------------------------------------------------------ */

(function (global) {
  'use strict';

  var PHASES = [
    { id: 'workup',  name: 'Workup' },
    { id: 'access',  name: 'Access & survey' },
    { id: 'target',  name: 'Find the bleed' },
    { id: 'embo',    name: 'Embolize' },
    { id: 'after',   name: 'After' }
  ];

  var STEPS = [
    /* ---------------------------------------------------------- 1 */
    {
      phase: 'workup',
      title: 'Select the patient',
      view: { run: 'gi_aorto', lao: 0, cra: 0 },
      lede: 'Bleeding that endoscopy could not stop, or could not reach. The CT angiogram is what decides whether angiography is worth doing at all.',
      body: [
        'Upper GI bleeding goes to endoscopy first, and most of it stops there. Embolization is for the ulcer that rebleeds after endoscopic haemostasis, or the one that could not be controlled. Lower GI bleeding is the other way round: colonoscopy in an actively bleeding colon is often unhelpful, and CT angiography has become the first test.',
        'The CTA is not just a triage tool. It detects bleeding at roughly 0.3 mL per minute against something nearer 0.5 to 1.0 for catheter angiography, so a positive CTA both tells you there is something to find and tells you where to look. Going to the angiography suite on a positive CTA transforms the yield; going on suspicion alone frequently produces a negative study.',
        'The other half of the decision is the patient. This is often someone actively bleeding, and the case runs alongside resuscitation rather than after it. Agree with the team who is transfusing while you are working.'
      ],
      specs: [
        ['Upper GI', 'Endoscopy first · embolization for failed or recurrent haemostasis'],
        ['Lower GI', 'CT angiography first · then catheter angiography if positive'],
        ['CTA threshold', '~0.3 mL/min · catheter angiography nearer 0.5–1.0'],
        ['Take to angio', 'A positive CTA, and a recent one — bleeding is intermittent'],
        ['Alongside', 'Active resuscitation, transfusion, correction of coagulopathy'],
        ['This case', 'The arteries are a real patient\u2019s, segmented from a CT angiogram. Branches finer than the CTA resolved are extrapolated from them']
      ],
      pearl: 'The interval between CTA and angiogram matters more than almost anything else. Bleeding is intermittent, and a four-hour-old CTA is a different study from a forty-minute-old one.',
      pitfall: 'A negative angiogram after a positive CTA usually means the bleeding paused, not that the CTA was wrong. It does not mean you have excluded anything.'
    },

    /* ---------------------------------------------------------- 2 */
    {
      phase: 'workup',
      title: 'Read the CTA before you scrub',
      view: { run: 'gi_aorto', lao: 0, cra: 0 },
      lede: 'The scan names the vessel. Going in without having named it is how a case takes three hours.',
      body: [
        'Work out from the CTA which territory is bleeding and, if you can, which branch. Upper GI above the ligament of Treitz is celiac; small bowel and right colon to the mid transverse is superior mesenteric; distal transverse, descending, sigmoid and upper rectum is inferior mesenteric. A duodenal ulcer eroding posteriorly means the gastroduodenal artery; a right-sided diverticular bleed means a right colic or ileocolic branch.',
        'Note the origins as well as the target. Mesenteric origins are frequently stenotic in exactly the population that bleeds, and a tight celiac origin changes both the catheter you reach for and the route — a severely stenosed celiac may be reachable only retrogradely through the arcade from the superior mesenteric.'
      ],
      specs: [
        ['Above the ligament of Treitz', 'Celiac axis'],
        ['To mid transverse colon', 'Superior mesenteric'],
        ['Distal transverse to upper rectum', 'Inferior mesenteric'],
        ['SMA colic branches', 'Middle colic (right and left branches) · right colic · ileocolic, joined along the colon by the marginal artery'],
        ['IMA branches', 'Left colic · two to four sigmoid arteries · superior rectal, dividing behind the rectum'],
        ['Also note', 'Origin stenosis · replaced or accessory hepatic anatomy · prior surgery'],
        ['This patient', 'Conventional celiac: left gastric, splenic and common hepatic, the CHA dividing into gastroduodenal and proper hepatic · single renal arteries · IMA about 3 cm above the bifurcation'],
        ['Bring up', 'The CTA on a second monitor, at the same window, during the case']
      ],
      pearl: 'Keep the CTA on screen beside the live run. Matching the bleeding point to the same anatomy twice is far faster than searching for it once.',
      pitfall: 'Treating a GI bleed as one territory. The three vessels have overlapping watersheds, and the bleeding point frequently sits near a boundary.'
    },

    /* ---------------------------------------------------------- 3 */
    {
      phase: 'access',
      title: 'Gain arterial access',
      view: { run: 'gi_aorto', lao: 0, cra: 0 },
      lede: 'Femoral, a base catheter shaped for a forward-facing origin, and a microcatheter that will go a long way.',
      body: [
        'Common femoral access is standard. The visceral vessels leave the front of the aorta, so the base catheter is a forward-looking shape: a Cobra, a Sos, a Simmons for a steeply angled celiac. Whichever, it has to sit stably in the origin while a microcatheter is advanced several tens of centimetres beyond it.',
        'The microcatheter does the work. Superselective embolization is the whole technique in lower GI bleeding and most of it in upper, so the system has to reach a vasa recta, not just a named branch.'
      ],
      specs: [
        ['Access', 'Common femoral, 5–6 Fr sheath'],
        ['Base catheter', 'Cobra · Sos · Simmons for a steep or stenosed origin'],
        ['Microcatheter', '2.0–2.8 Fr, long enough to reach a vasa recta'],
        ['Have ready', 'Microcoils · a liquid agent · gelfoam · particles']
      ],
      pearl: 'Pick the base catheter from the CTA origin angle rather than from habit. A stable origin is most of superselective success.',
      pitfall: 'A base catheter that backs out every time the microcatheter advances will cost more time than any other single thing in the case.'
    },

    /* ---------------------------------------------------------- 4 */
    {
      phase: 'access',
      title: 'Run the visceral aortogram',
      view: { run: 'gi_aorto', lao: 90, cra: 0 },
      lede: 'In the lateral. The visceral vessels arise anteriorly, so an AP aortogram stacks them on the aorta.',
      body: [
        'The celiac axis and superior mesenteric artery come off the front of the aorta. On an AP run they project straight down the aortic shadow and their origins are unreadable; a lateral lifts them clear and shows the origin and any stenosis. This is the one projection that is genuinely different from everything else in the pelvis, and it is worth internalising.',
        'Use the aortogram for the road, not for the target. It confirms which vessels are patent, where they arise, and whether there is an origin stenosis to negotiate. The bleeding point itself comes from the selective run.'
      ],
      specs: [
        ['Projection', 'Lateral for the celiac and SMA origins'],
        ['Then', 'AP once you are selective in a branch'],
        ['Looking for', 'Patency · origin level · origin stenosis · variant hepatic anatomy'],
        ['Not looking for', 'The extravasation — that needs a selective run']
      ],
      pearl: 'If the celiac origin looks tight on the lateral, plan the retrograde route through the pancreaticoduodenal arcade before you need it.',
      pitfall: 'Running the aortogram AP, finding the origins unreadable, and concluding the vessel is occluded.'
    },

    /* ---------------------------------------------------------- 5 */
    {
      phase: 'target',
      title: 'Work the territory',
      view: { run: 'gi_celiac', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Selective runs in the territory the CTA pointed at, with enough contrast and a long enough run to catch an intermittent bleed.',
      body: [
        'Catheterize the territory and run it properly: a full-strength injection and a long acquisition, because the bleeding is intermittent and a short run can miss it. Watch into the venous phase — angiodysplasia announces itself as a vascular tuft with an early draining vein rather than as frank extravasation.',
        'The variant picker in the viewer moves the bleeding point between a duodenal ulcer, a gastric ulcer, a right colic and a sigmoid diverticular bleed, and a caecal angiodysplasia. Each one only opacifies on the runs that actually feed it. Work through them and notice that a sigmoid bleed is invisible on every celiac and superior mesenteric run you can do, which is exactly why the territory has to be chosen before the catheter goes anywhere.'
      ],
      specs: [
        ['Technique', 'Full-strength injection, long acquisition, watch the venous phase'],
        ['Phases', 'Arterial · parenchymal blush of the organs the run feeds · venous return, here the splenic vein, SMV and IMV filling the portal vein — scrub through them in the viewer'],
        ['Definite sign', 'Contrast extravasating and persisting outside the lumen'],
        ['Indirect signs', 'Pseudoaneurysm · vascular tuft with early draining vein · abrupt cut-off'],
        ['If negative', 'Go to the next territory before concluding anything'],
        ['Remember', 'Bleeding is intermittent; a negative run is a snapshot']
      ],
      pearl: 'Extravasation that persists into the late phase is real. A blush that washes out with the parenchyma is not.',
      pitfall: 'Stopping the acquisition at the arterial phase. Both angiodysplasia and slow extravasation declare themselves late.'
    },

    /* ---------------------------------------------------------- 6 */
    {
      phase: 'target',
      title: 'Superselect the bleeding vessel',
      view: { run: 'gi_super', lao: 0, cra: 0 },
      variant: 3,
      lede: 'As distal as the microcatheter will go. In the colon this is the difference between stopping a bleed and infarcting bowel.',
      body: [
        'Advance the microcatheter to the bleeding branch itself and re-run to confirm the extravasation is still there and still yours. In the colon, go to the vasa recta or the marginal artery at the level of the bleed — the colonic supply behaves like end arteries in a way the stomach’s does not, and the territory you devascularize is the territory you embolize.',
        'The stomach is the opposite case. Its collateral supply from the left gastric, right gastric, both gastroepiploics and the short gastrics is so rich that embolizing one feeder rarely causes ischaemia, which is why upper GI embolization can be more aggressive than lower.'
      ],
      specs: [
        ['Colon', 'Vasa recta or marginal artery at the level of the bleed'],
        ['Stomach', 'Rich collaterals — far more forgiving'],
        ['Confirm', 'Re-run from the microcatheter before anything is deployed'],
        ['If you cannot reach it', 'Reconsider rather than embolizing proximally into the colon']
      ],
      pearl: 'The re-run from the microcatheter is not a formality. Catheters move, and a bleeding point confirmed from the parent vessel is not confirmed from here.',
      pitfall: 'A proximal colonic embolization because the microcatheter would not advance. That trades a bleed for an infarct.'
    },

    /* ---------------------------------------------------------- 7 */
    {
      phase: 'embo',
      title: 'Close the back door',
      view: { run: 'gi_sma', lao: 0, cra: 0 },
      variant: 1,
      lede: 'A gastroduodenal artery has two ends. Coiling only the one you came in through moves the bleeding, it does not stop it.',
      body: [
        'The gastroduodenal artery is fed from the celiac above and the superior mesenteric below, through the pancreaticoduodenal arcade. Occlude it proximally and the arcade simply re-pressurises the bleeding point from the inferior pancreaticoduodenal, and the patient bleeds again with the easy route now closed.',
        'So embolize across the lesion: coils distal to the bleeding point first, then proximal, so the segment is isolated from both directions. The same reasoning applies anywhere there is an arcade, and the colon has one too — the marginal artery of Drummond runs the length of it linking the superior and inferior mesenteric territories.',
        'Switch to the superior mesenteric run and look at the arcade from the other side. If the gastroduodenal fills retrogradely from the inferior pancreaticoduodenal, that is the back door, and it is open.'
      ],
      specs: [
        ['Principle', 'Isolate the bleeding segment from both directions'],
        ['Order', 'Distal first, then proximal — the sandwich'],
        ['Upper GI arcade', 'Superior and inferior pancreaticoduodenal arteries'],
        ['Colonic arcade', 'Marginal artery of Drummond'],
        ['Check', 'An SMA run after a celiac-side embolization, for retrograde filling']
      ],
      pearl: 'Deploy the distal coil before the proximal one. Once the proximal end is closed you have lost access to the far side of the lesion.',
      pitfall: 'A proximal-only gastroduodenal embolization is the classic rebleed, and the second attempt is much harder because the front door is now shut.'
    },

    /* ---------------------------------------------------------- 8 */
    {
      phase: 'embo',
      title: 'Choose the agent',
      view: { run: 'gi_super', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Coils where you want a defined endpoint, a liquid agent where the patient is coagulopathic, particles rarely and never proximally in the colon.',
      body: [
        'Microcoils are the workhorse: controllable, visible, and they let you build the sandwich deliberately. Their weakness is that they need the patient’s own clotting to finish the job, which in a coagulopathic bleeding patient is precisely what is missing.',
        'Liquid agents work independently of coagulation and reach further distally, which is why glue has become common in exactly that situation. They are less forgiving: reflux goes where the liquid goes, and the window between an effective injection and a non-target one is narrow.',
        'Gelfoam is temporary and has a place where the vessel should recanalize. Particles penetrate distally, which is an advantage in the stomach and a liability in the colon, where small particles reach the end arteries and infarct the wall.'
      ],
      specs: [
        ['Microcoils', 'Defined endpoint, controllable · depend on the patient clotting'],
        ['Liquid (glue)', 'Works in coagulopathy, penetrates distally · unforgiving of reflux'],
        ['Gelfoam', 'Temporary, where recanalization is wanted'],
        ['Particles', 'Useful in the stomach · avoid proximally in the colon'],
        ['Never', 'Small particles into a colonic branch you cannot superselect']
      ],
      pearl: 'Pick the agent from the patient’s coagulation as much as from the vessel. A perfect coil pack in someone who cannot clot is an incomplete embolization.',
      pitfall: 'Reaching for particles in the colon because the microcatheter would not advance far enough for coils.'
    },

    /* ---------------------------------------------------------- 9 */
    {
      phase: 'embo',
      title: 'When there is no extravasation',
      view: { run: 'gi_cha', lao: -20, cra: 0 },
      variant: 1,
      lede: 'Common, and the right answer differs completely between the upper and lower gut.',
      body: [
        'Most GI bleeding is intermittent, so a negative angiogram after a positive CTA is unremarkable. In the upper gut, where endoscopy has already localized the lesion and the collateral supply is rich, empiric embolization of the artery feeding that lesion is accepted practice — a clipped duodenal ulcer that rebled is a reasonable gastroduodenal embolization even with nothing to see.',
        'In the colon it is not. Without extravasation there is no bleeding point to superselect, the supply behaves like end arteries, and empiric embolization of a territory risks infarcting bowel to treat a bleed you have not demonstrated. The answer there is to stop, keep the patient under observation, and re-image or repeat the angiogram if they bleed again.'
      ],
      specs: [
        ['Upper GI', 'Empiric embolization acceptable where endoscopy localized the lesion'],
        ['Lower GI', 'No extravasation, no embolization'],
        ['Instead', 'Observe, re-image, repeat the angiogram on rebleeding'],
        ['Consider', 'Provocative techniques only in selected, discussed cases']
      ],
      pearl: 'Writing down which vessel you would have embolized, and why you did not, makes the repeat study hours later much faster.',
      pitfall: 'Carrying the upper GI habit of empiric embolization into the colon. That is how a bleed becomes an infarct.'
    },

    /* ---------------------------------------------------------- 10 */
    {
      phase: 'after',
      title: 'Completion, and the complications',
      view: { run: 'gi_sma', lao: 0, cra: 0 },
      variant: 3,
      lede: 'Confirm the bleeding has stopped and the bowel beyond it has not been sacrificed with it.',
      body: [
        'Run the parent vessel again. You are confirming two things: that the extravasation has gone, and that the territory beyond the embolization still fills through its collaterals. In the colon, look specifically at the marginal artery, which is what keeps the segment alive.',
        'Technical success is high, around ninety per cent or better; clinical success — not rebleeding — is lower, in the seventies to eighties. Clinically significant bowel ischaemia after a properly superselective colonic embolization is uncommon, in the low single figures, but minor mucosal ischaemia is frequent and the complication is real.',
        'Hand over explicitly: which vessel was embolized, with what, and what to do if the patient bleeds again. A second embolization in an already-embolized territory is a different and harder procedure.'
      ],
      specs: [
        ['Confirm', 'Extravasation gone · collateral supply to the bowel preserved'],
        ['Technical success', '~90% or better'],
        ['Clinical success', '~70–80% — rebleeding is the common failure'],
        ['Ischaemia', 'Clinically significant infarction low single figures after superselective work'],
        ['Document', 'Vessel, agent, endpoint, and the plan for rebleeding']
      ],
      pitfall: 'New abdominal pain, fever or a rising lactate after a colonic embolization is ischaemia until proven otherwise, not post-embolization syndrome.'
    }
  ];

  STEPS.forEach(function (s, i) { s.n = i + 1; });

  global.GISteps = { PHASES: PHASES, STEPS: STEPS };
})(window);
