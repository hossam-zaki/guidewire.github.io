/* ------------------------------------------------------------------
   steps-ivc.js — inferior vena cava filter placement

   Same shape as the other step sets. A step can carry a `view`, which
   jogs the viewer to a run and projection, and a `variant`, which swaps
   the caval anatomy to the one being described.
   ------------------------------------------------------------------ */

(function (global) {
  'use strict';

  var PHASES = [
    { id: 'workup',  name: 'Workup' },
    { id: 'access',  name: 'Access & cavogram' },
    { id: 'target',  name: 'Read the cava' },
    { id: 'deploy',  name: 'Deploy' },
    { id: 'after',   name: 'After' }
  ];

  var STEPS = [
    /* ---------------------------------------------------------- 1 */
    {
      phase: 'workup',
      title: 'Select the patient',
      view: { run: 'ivc_cavogram', lao: 0, cra: 0 },
      lede: 'Venous thromboembolism in someone who cannot be anticoagulated. That is the indication, and the list of others is shorter than it used to be.',
      body: [
        'The solid indication is acute VTE with an absolute contraindication to anticoagulation — active bleeding, recent intracranial haemorrhage, a planned operation that cannot wait — or documented recurrent PE despite adequate anticoagulation. Outside that, the evidence has steadily narrowed what a filter is for.',
        'PREPIC showed filters trade pulmonary emboli for deep vein thromboses with no mortality benefit, and PREPIC2 found no reduction in recurrent PE at three months when a retrievable filter was added to anticoagulation in high-risk patients. Prophylactic placement in trauma, bariatric surgery or immobility is not supported by trial evidence, however reasonable it feels at the bedside.',
        'So the question to answer before booking the case is not whether this patient has a clot. It is whether anticoagulation is genuinely impossible, and for how long.'
      ],
      specs: [
        ['Indication', 'Acute VTE with absolute contraindication to anticoagulation'],
        ['Indication', 'Recurrent PE despite therapeutic anticoagulation'],
        ['Weak', 'Prophylaxis in trauma, bariatric or immobile patients — not trial-supported'],
        ['Evidence', 'PREPIC: fewer PE, more DVT, no mortality difference · PREPIC2: no PE reduction added to anticoagulation'],
        ['Decide now', 'Permanent or retrievable, and if retrievable, when it comes out']
      ],
      pearl: 'Write the expected retrieval date in the report on the day you place it. A filter without a removal plan tends not to get one later.',
      pitfall: 'A filter is not a treatment for clot. If anticoagulation becomes possible, it still needs to start — the filter does not replace it.'
    },

    /* ---------------------------------------------------------- 2 */
    {
      phase: 'workup',
      title: 'Consent, and own the retrieval',
      view: { run: 'ivc_cavogram', lao: 0, cra: 0 },
      lede: 'The complications that matter are the ones that accrue with time in place, which makes retrieval part of the consent rather than a separate conversation.',
      body: [
        'Historical retrieval rates for retrievable filters have been poor — frequently well under half — and the FDA issued safety communications specifically because devices were being left in long past the point of benefit. Penetration, fracture, migration and caval thrombosis all become more likely the longer a filter stays, and a tilted or embedded filter becomes progressively harder to get out.',
        'Say all of that at consent, and attach a mechanism: who is following this patient, who decides the contraindication has resolved, and which clinic brings them back. The device is the easy part.'
      ],
      specs: [
        ['Discuss', 'Why a filter now, and what would make it removable'],
        ['Discuss', 'Caval thrombosis · penetration · fracture · migration · tilt'],
        ['Mechanism', 'Named follow-up, a review date, and a clinic that owns it'],
        ['Reality', 'Retrieval rates have historically been poor — the plan is what fixes that']
      ],
      pearl: 'The single most useful thing you can do for this patient happens after the procedure: a tracked review date.',
      pitfall: 'Calling a device "retrievable" in the consent conversation without a retrieval plan makes a promise the service may not keep.'
    },

    /* ---------------------------------------------------------- 3 */
    {
      phase: 'access',
      title: 'Gain venous access',
      view: { run: 'ivc_iliac', lao: 0, cra: 0 },
      lede: 'Jugular or femoral, decided by where the clot is and which way the device is designed to be loaded.',
      body: [
        'Right internal jugular and right common femoral are both standard. The choice is usually made by the thrombus: you do not want to pass a sheath through clot, so extensive iliofemoral or caval thrombus pushes you to a jugular approach. The right-sided route from either end is straighter than the left.',
        'Ultrasound for the puncture, then a sheath sized to the device. Filters are direction-specific — a femoral-loaded device is not the same as a jugular-loaded one — so confirm the kit matches the access before anything is opened.'
      ],
      specs: [
        ['Access', 'Right internal jugular or right common femoral vein'],
        ['Decided by', 'Where the thrombus is — do not cross clot with the sheath'],
        ['Kit', 'Device loaded for the access route you actually used'],
        ['Technique', 'Ultrasound-guided puncture, sheath to device specification']
      ],
      pearl: 'The right-sided approach from either end gives the straightest line to the infrarenal cava, which matters for how the filter sits.',
      pitfall: 'Loading a femoral device from the jugular is a kit error that only becomes obvious at deployment. Check before you open the pack.'
    },

    /* ---------------------------------------------------------- 4 */
    {
      phase: 'access',
      title: 'Run the cavogram',
      view: { run: 'ivc_cavogram', lao: 0, cra: 0 },
      lede: 'One run, injected low, answers every question the deployment depends on.',
      body: [
        'Put a pigtail at the iliocaval confluence or in the low cava and inject briskly. The column runs cranially, and where unopacified blood enters from the renal veins it washes the contrast out — that inflow defect is the landmark the whole case is measured against. It is visible on the run itself, which is why a cavogram and not a plain fluoroscopic estimate is the standard of care.',
        'Four things come off this one acquisition: the diameter of the infrarenal cava, the level of the lowest renal inflow, any anatomical variant, and whether there is thrombus sitting in the landing zone. Get all four before moving on.'
      ],
      specs: [
        ['Catheter', 'Pigtail at the confluence or low cava'],
        ['Projection', 'AP. Oblique only to resolve a variant'],
        ['Read', 'Caval diameter · lowest renal inflow · variants · thrombus in the landing zone'],
        ['Landmark', 'The renal washout defect, not a vertebral level']
      ],
      pearl: 'Inject hard enough to opacify fully. A lazy injection produces a washout that is hard to localise, which is the one thing this run exists to show.',
      pitfall: 'Coning too high hides an accessory or retroaortic vein entering low — exactly the anatomy that would have changed your landing zone.'
    },

    /* ---------------------------------------------------------- 5 */
    {
      phase: 'target',
      title: 'Measure the cava',
      view: { run: 'ivc_landing', lao: 0, cra: 0 },
      lede: 'Diameter decides whether a standard filter is appropriate at all.',
      body: [
        'Most filters are rated to roughly 28 to 30 mm. A cava wider than that — megacava — is outside the rated range, and a standard device can migrate. The options are a device specifically rated for a large cava, or bilateral iliac vein filters instead.',
        'Measure on the cavogram with correction for magnification, not by eye. And look at the landing zone itself while you are there: thrombus sitting where the filter legs would engage is a reason to move up, not a detail to work around.'
      ],
      specs: [
        ['Standard range', 'Most devices rated to ~28–30 mm'],
        ['Megacava', 'Wider than that — large-calibre device, or bilateral iliac filters'],
        ['Also check', 'Thrombus in the landing zone · caval anomaly'],
        ['Measure', 'From the cavogram, corrected for magnification']
      ],
      pearl: 'Measuring against a known marker rather than trusting the stated field of view removes the magnification argument entirely.',
      pitfall: 'Deploying a standard filter into a megacava is a migration waiting to happen, and the fix is much harder than the measurement.'
    },

    /* ---------------------------------------------------------- 6 */
    {
      phase: 'target',
      title: 'Find the lowest renal vein',
      view: { run: 'ivc_landing', lao: 0, cra: 0 },
      variant: 4,
      lede: 'Not the obvious renal vein. The lowest one.',
      body: [
        'The filter goes below the lowest renal inflow so that if the cava thromboses above the filter, the renal veins still have an outflow. The right renal vein is normally the lower of the two, but "normally" is doing a lot of work in that sentence.',
        'Accessory renal veins are present in something like a tenth of people, and an accessory right renal vein entering below the main one drops the landing zone by a vertebral level or more. A retroaortic left renal vein enters one to two levels lower than a preaortic one. A circumaortic left renal vein has two limbs, and it is the posterior, lower one that sets the level — not the obvious anterior limb your eye goes to first.',
        'The variant picker in the viewer swaps between these. Watch where the inflow defect moves, because that is the only thing that actually decides the level.'
      ],
      specs: [
        ['Rule', 'Below the lowest renal inflow, whichever vein that is'],
        ['Accessory renal vein', '~10% — commonly right-sided and lower'],
        ['Retroaortic LRV', '~2–3% — enters one to two levels lower'],
        ['Circumaortic LRV', '~2–8% — the posterior limb is the lower one'],
        ['Why', 'Preserves renal outflow if the cava thromboses above the filter']
      ],
      pearl: 'Read the level off the washout, never off the vertebral body. Renal vein level and vertebral level are correlated, not equivalent.',
      pitfall: 'Seeing one clear renal inflow and stopping. The question is always whether anything enters below it.'
    },

    /* ---------------------------------------------------------- 7 */
    {
      phase: 'deploy',
      title: 'Choose the level and deploy',
      view: { run: 'ivc_landing', lao: 0, cra: 0 },
      lede: 'Apex just below the lowest renal inflow, legs in a clean segment of cava, device coaxial.',
      body: [
        'Set the filter so the apex sits immediately below the lowest renal inflow and the legs engage a clean, parallel segment of cava. Use the slider in the viewer to move it and watch the readout: it measures the apex against the lowest renal vein for whichever variant is active, and tells you when it is sitting too high.',
        'Keep the device coaxial. A tilted filter is less effective at trapping clot, and tilt is the single commonest reason a retrieval attempt fails later — the hook ends up against the caval wall and endothelialises there.',
        'Suprarenal placement is a deliberate decision, not a slip. The reasons are thrombus extending to or above the renal veins, pregnancy, ovarian vein thrombus, or an infrarenal cava that cannot be used. If you are going suprarenal, say so in the report and say why.'
      ],
      specs: [
        ['Target', 'Apex immediately below the lowest renal inflow'],
        ['Legs', 'A clean, parallel caval segment, clear of thrombus'],
        ['Coaxial', 'Tilt reduces efficacy and is the main cause of failed retrieval'],
        ['Suprarenal if', 'Thrombus to the renal veins · pregnancy · ovarian vein thrombus · unusable infrarenal cava'],
        ['Record', 'Level, device, and the reason for anything non-standard']
      ],
      pearl: 'A filter a few millimetres lower than ideal is a far smaller problem than one sitting across the renal veins. When in doubt, go down.',
      pitfall: 'Deploying from a sheath that is not coaxial builds tilt into the device from the start. Straighten before you release, not after.'
    },

    /* ---------------------------------------------------------- 8 */
    {
      phase: 'deploy',
      title: 'Confirm the position',
      view: { run: 'ivc_landing', lao: 0, cra: 0 },
      lede: 'A completion run, a documented level, and an honest note about tilt.',
      body: [
        'Repeat the cavogram after deployment. Confirm the apex is below the lowest renal inflow, that the legs have engaged, that the device is reasonably coaxial, and that the cava is still flowing around it. Note any tilt now rather than discovering it at retrieval.',
        'Document the level against the renal inflow and the device used. The person attempting retrieval in three months has only your report to work from.'
      ],
      specs: [
        ['Confirm', 'Apex below the lowest renal inflow'],
        ['Confirm', 'Legs engaged · device coaxial · cava flowing'],
        ['Record', 'Device type and size · level relative to the renal veins · any tilt'],
        ['Record', 'Planned retrieval window']
      ],
      pearl: 'Photograph the deployed filter against the renal inflow on the completion run. That single image is what makes retrieval planning straightforward.',
      pitfall: 'Recording a vertebral level alone. If the filter is high, the next operator needs to know high relative to what.'
    },

    /* ---------------------------------------------------------- 9 */
    {
      phase: 'after',
      title: 'Retrieve it, and know the complications',
      view: { run: 'ivc_cavogram', lao: 0, cra: 0 },
      lede: 'Almost every filter complication is a function of how long it has been in.',
      body: [
        'Bring the patient back as soon as anticoagulation is possible or the thromboembolic risk has passed. Retrieval is a jugular approach, a snare on the hook, and a sheath advanced to collapse the legs. The things that make it hard are tilt, an embedded hook, and time — and advanced techniques exist for all three, but they are a worse day than a timely routine retrieval.',
        'The complications to be able to recite are caval thrombosis, strut penetration through the caval wall into adjacent structures, fracture with embolization of a fragment, migration, and recurrent DVT. Penetration and fracture are both strongly time-dependent, which is the argument for the review date you wrote on day one.'
      ],
      specs: [
        ['Retrieve when', 'Anticoagulation is possible, or the risk period has passed'],
        ['Technique', 'Jugular access · snare the hook · sheath to collapse the legs'],
        ['Hard when', 'Tilted · hook embedded · long dwell time'],
        ['Complications', 'Caval thrombosis · strut penetration · fracture and embolization · migration · recurrent DVT'],
        ['Time-dependent', 'Penetration and fracture both rise with dwell time']
      ],
      pitfall: 'Treating retrieval as optional. The device was placed for a temporary problem, and leaving it converts a solved problem into a permanent one.'
    }
  ];

  STEPS.forEach(function (s, i) { s.n = i + 1; });

  global.IVCSteps = { PHASES: PHASES, STEPS: STEPS };
})(window);
