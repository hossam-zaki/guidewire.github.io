/* ------------------------------------------------------------------
   steps-pae.js — prostatic artery embolization

   Same shape as steps.js: each step can carry a `view`, which jogs the
   angiographic viewer to the run and projection being described. Where a
   step turns on the origin anatomy it also carries an `origin`, which
   re-roots the prostatic artery onto that de Assis type.
   ------------------------------------------------------------------ */

(function (global) {
  'use strict';

  var PHASES = [
    { id: 'workup',  name: 'Workup' },
    { id: 'access',  name: 'Access & survey' },
    { id: 'target',  name: 'Target' },
    { id: 'embo',    name: 'Embolize' },
    { id: 'after',   name: 'After' }
  ];

  var STEPS = [
    /* ---------------------------------------------------------- 1 */
    {
      phase: 'workup',
      title: 'Select the patient',
      view: { run: 'pae_pelvic', lao: 0, cra: 0 },
      lede: 'Lower urinary tract symptoms from benign prostatic obstruction, in a man who has run out of patience with medical therapy or cannot have surgery.',
      body: [
        'The indication is symptomatic benign prostatic hyperplasia: an IPSS above 18 or so, bothered by it, after a fair trial of an alpha blocker with or without a 5-alpha reductase inhibitor. The other large group is the man who is not a surgical candidate — anticoagulated, frail, cardiac — or who wants to keep antegrade ejaculation, which TURP frequently costs him.',
        'Size the gland and look at its shape before you commit. MRI or CT gives volume, and volume sets expectation: PAE works across a wide range but the best symptomatic responses tend to come from larger glands. A median lobe with intravesical protrusion is not a contraindication and often does well. What you are also looking for on that scan is the thing that changes the plan entirely — a cancer.',
        'Retention is its own conversation. Catheter-dependent men can be treated and a good fraction come off the catheter, but the timeline is weeks, not days, and that has to be said out loud before anything is booked.'
      ],
      specs: [
        ['Indication', 'Moderate-to-severe LUTS from BPO · IPSS >18 · failed or declined medical therapy'],
        ['Also', 'Unfit for surgery · anticoagulated · wishes to preserve ejaculation · refractory haematuria of prostatic origin'],
        ['Imaging', 'MRI or CT for volume, median lobe, and to exclude malignancy'],
        ['Workup', 'PSA · uroflowmetry and post-void residual · IPSS and quality-of-life score'],
        ['Contraindication', 'Prostate cancer as the cause of symptoms · active UTI · severe atherosclerosis preventing catheterization']
      ],
      pearl: 'Baseline IPSS and quality-of-life score, written down. Without the number at the start there is no honest way to tell him later whether it worked.',
      pitfall: 'LUTS is not automatically BPH. Get the PSA and the imaging first — treating obstruction that is actually a tumour is the miss here.'
    },

    /* ---------------------------------------------------------- 2 */
    {
      phase: 'workup',
      title: 'Consent and set up the day',
      view: { run: 'pae_pelvic', lao: 20, cra: 0 },
      lede: 'The honest conversation is about how long it takes to work, what it does to ejaculation, and the small but real nontarget risks.',
      body: [
        'Set the time course. Flow improves over weeks to a few months, not overnight, and a proportion of men feel worse for the first week while the gland infarcts. Post-embolization syndrome — pelvic pain, dysuria, urinary frequency, sometimes low-grade fever — is common and self-limiting, and is much easier to tolerate when it was predicted.',
        'Compare it to the alternative plainly. TURP gives a bigger objective improvement in flow and a lower reintervention rate; PAE gives a shorter recovery, no anaesthetic, no bleeding risk to speak of, and preserves antegrade ejaculation in most men. Retrograde ejaculation is the single thing that sends many men to PAE in the first place, so do not oversell it as zero risk — it is lower, not nil.',
        'Antibiotic prophylaxis and a short course afterwards is usual practice, as is an alpha blocker and an anti-inflammatory for the first week. Anticoagulation rarely needs to stop for a radial or small-bore femoral puncture.'
      ],
      specs: [
        ['Expected benefit', 'IPSS fall of ~10–12 points · benefit builds over 1–3 months'],
        ['Reintervention', 'Roughly 15–20% by 3–5 years, higher than TURP'],
        ['Ejaculation', 'Antegrade preserved in the large majority — the usual reason a man chooses PAE'],
        ['Expect afterwards', 'Post-embolization syndrome in a third or more · dysuria · frequency · transient haematuria or haematospermia'],
        ['Day of', 'Prophylactic antibiotic · alpha blocker · NSAID · day case']
      ],
      pearl: 'Warn him about haematospermia explicitly. It is harmless, it can last weeks, and it frightens men who were not told.',
      pitfall: 'Promising a result by next week guarantees a disappointed patient at the two-week call. The honest number is one to three months.'
    },

    /* ---------------------------------------------------------- 3 */
    {
      phase: 'access',
      title: 'Gain arterial access',
      view: { run: 'pae_aorto', lao: 0, cra: 0 },
      lede: 'Radial reaches both sides from one puncture, which is why so many prostate operators have moved to it.',
      body: [
        'PAE is a bilateral procedure through a pelvis that is often heavily diseased and tortuous. From the left radial the catheter reaches both internal iliacs without having to form and re-form a loop, and the patient sits up and goes home. Femoral access is perfectly workable, but reaching the ipsilateral internal iliac from the groin means a Waltman loop or a reverse-curve catheter, and doing that twice adds time.',
        'Whichever route, the working combination is the same: a base catheter parked in the internal iliac or the anterior division, and a microcatheter that does the real work. The microcatheter has to be small and trackable, because the prostatic artery is 1 to 2 mm and frequently leaves its parent at an acute angle.'
      ],
      specs: [
        ['Access', 'Left radial, 5–6 Fr sheath · or femoral with a reverse-curve catheter'],
        ['Base catheter', 'Long 4–5 Fr (radial) · Roberts or Waltman loop (femoral)'],
        ['Microcatheter', '2.0–2.4 Fr, with a shapeable or pre-shaped tip'],
        ['Wire', '0.014–0.018 in steerable microwire']
      ],
      pearl: 'A 150 cm base catheter and a 150 cm microcatheter will not reach the far side from the radial. Check the working lengths against each other before you open anything.',
      pitfall: 'Radial spasm and a long case go together. Give the cocktail at the start rather than when the catheter stops moving.'
    },

    /* ---------------------------------------------------------- 4 */
    {
      phase: 'access',
      title: 'Run the pelvic arteriogram',
      view: { run: 'pae_pelvic', lao: 0, cra: 0 },
      lede: 'The survey run is for the road, not for the target. The prostatic artery is almost never visible on it.',
      body: [
        'A pelvic arteriogram tells you about inflow, atherosclerotic disease and the level of each internal iliac bifurcation. What it will not tell you is where the prostatic artery is: on an AP projection the anterior division branches stack on top of one another, and a 1.5 mm vessel leaving at an acute angle disappears into that pile.',
        'So treat this run as orientation. Note how high each hypogastric divides, whether the anterior division is diseased at its origin, and whether there is obvious tortuosity that will cost you catheter support later. Then go selective and oblique, because that is where the answer is.'
      ],
      specs: [
        ['Run', 'Pelvic arteriogram, AP'],
        ['Looking for', 'Iliac inflow · level of the hypogastric bifurcation · atherosclerotic disease'],
        ['Not looking for', 'The prostatic artery — it is not resolvable here'],
        ['Next', 'Selective internal iliac in a steep ipsilateral oblique']
      ],
      pearl: 'Cone-beam CT at this stage, if you have it, answers in one acquisition what several selective runs will otherwise take. It is the single biggest time saver in PAE.',
      pitfall: 'Hunting the prostatic artery on an AP run wastes contrast and radiation. Oblique first, then look.'
    },

    /* ---------------------------------------------------------- 5 */
    {
      phase: 'target',
      title: 'Catheterize the internal iliac',
      view: { run: 'pae_l_iia', lao: 35, cra: 0 },
      lede: 'Oblique toward the side you are studying. This is the opposite of what the uterine case taught you.',
      body: [
        'In UAE the useful projection is the contralateral oblique, which opens a bifurcating hypogastric trunk. In PAE it is the other way round: a 25 to 55 degree ipsilateral anterior oblique is what splays the anterior division and lifts the prostatic origin clear of the vesical and pudendal branches it otherwise sits on top of. Studying the left prostatic artery means LAO; studying the right means RAO.',
        'Park the base catheter in the anterior division and run it in that oblique. What you want to see is the anterior division spread out as a fan rather than a bundle, with each branch leaving at a visibly separate point. If it still looks stacked at 35, go steeper. A small caudal tilt added to the oblique separates the prostatic branches from the bladder base.'
      ],
      specs: [
        ['Run', 'Selective internal iliac / anterior division'],
        ['Projection', 'Ipsilateral anterior oblique 25–55° — LAO for the left, RAO for the right'],
        ['Adjunct', '10° caudal to separate prostatic from vesical branches'],
        ['Goal', 'Every anterior division branch leaving at a separately visible point']
      ],
      pearl: 'If 35 degrees leaves the origin stacked on the pudendal, do not settle — go to 55. The whole case depends on seeing where that vessel leaves.',
      pitfall: 'Obliquing the wrong way, by habit from uterine work, closes the origin instead of opening it and sends you hunting a vessel that was there all along.'
    },

    /* ---------------------------------------------------------- 6 */
    {
      phase: 'target',
      title: 'Find the prostatic artery',
      view: { run: 'pae_l_iia', lao: 35, cra: 0 },
      origin: 4,
      lede: 'There are five places it comes from. Knowing the list by name is the difference between a two-hour case and a four-hour one.',
      body: [
        'De Assis and colleagues classified prostatic artery origins angiographically across 286 pelvic sides, and that classification is the working map. Type IV, from the internal pudendal, is the single commonest at around 31%. Type I, a common trunk with the superior vesical off the anterior division, is close behind at around 29%. Type III from the obturator accounts for about 19%, Type II directly off the anterior division below the vesical origin about 15%, and Type V — accessory pudendal, gluteal-pudendal trunk, middle rectal — the remaining 7% or so.',
        'Work the list rather than wandering. If the vessel is not off the anterior division trunk, follow the pudendal down and look back up at it; if it is not there, check the obturator. The origin picker in the viewer re-roots the artery onto each type in turn, which is worth doing a few times until the shapes are familiar, because on a real run you are recognising a shape, not reading a label.',
        'Two features identify it once you are close. It is a small vessel, usually 1 to 2 mm, and it heads inferomedially toward the midline rather than laterally or posteriorly. And when you inject it, the gland blushes — a corkscrew vessel running into a dense, symmetric, midline opacification is the prostatic artery and almost nothing else is.'
      ],
      specs: [
        ['Type I', 'Common trunk with the superior vesical artery, off the anterior division · ~29%'],
        ['Type II', 'Anterior division, below the vesical origin · ~15%'],
        ['Type III', 'From the obturator artery · ~19%'],
        ['Type IV', 'From the internal pudendal artery · ~31%'],
        ['Type V', 'Accessory pudendal or gluteal-pudendal trunk · ~7%'],
        ['Calibre', '1–2 mm, heading inferomedially toward the gland']
      ],
      pearl: 'Bilateral origins are frequently different types in the same man. Finding a Type IV on the left tells you very little about where the right one will be.',
      pitfall: 'The obturator artery is the classic impostor: similar calibre, similar origin, but it runs anterolaterally to the obturator canal rather than inferomedially to the gland. Follow it to where it ends before you embolize it.'
    },

    /* ---------------------------------------------------------- 7 */
    {
      phase: 'target',
      title: 'Find the danger anastomoses',
      view: { run: 'pae_l_pa', lao: 35, cra: 0 },
      lede: 'Every prostatic artery talks to something you do not want to embolize. Find the connections before the first particle goes in.',
      body: [
        'The prostate sits in the middle of a richly connected pelvis, and the posterolateral branch in particular carries anastomoses in several directions. The one that matters most is to the internal pudendal and its penile branches: particles that reach it risk erectile dysfunction and, at worst, penile or glans ischaemia. Next is the connection to the middle and inferior rectal supply, which buys rectal wall ischaemia and bleeding. The vesical connections give bladder base ischaemia and haematuria, and the intraprostatic crossover to the opposite side explains why one injection can appear to feed the whole gland.',
        'The response to a visible anastomosis is to get distal to it, not to accept it. Advance the microcatheter past the connection and re-run. If the vessel is too short or too angled to get past, coil embolization of the branch leading away from the prostate protects the territory and lets you inject safely — the same reasoning as protective coiling anywhere else.',
        'Run each side at full strength and look specifically. These vessels are small, and a gentle injection that opacifies the gland nicely can completely fail to show a connection that a brisker one would.'
      ],
      specs: [
        ['To the pudendal', 'Penile branches — erectile dysfunction, glans ischaemia'],
        ['To the rectum', 'Middle and inferior rectal — rectal wall ischaemia, bleeding'],
        ['To the bladder', 'Superior and inferior vesical — bladder base ischaemia, haematuria'],
        ['Crossover', 'Intraprostatic, to the contralateral gland'],
        ['Response', 'Advance distal to it · or protective coil the branch leading away']
      ],
      pearl: 'A blush that includes the bladder base or the rectal wall is not a good prostatic run. It is a warning that the catheter is proximal to something.',
      pitfall: 'Non-target embolization in PAE is usually not dramatic on the table. It shows up days later as rectal pain or penile symptoms, by which point nothing can be undone.'
    },

    /* ---------------------------------------------------------- 8 */
    {
      phase: 'embo',
      title: 'Embolize to the endpoint',
      view: { run: 'pae_l_pa', lao: 35, cra: 0 },
      lede: 'Slow, dilute, and stop at stasis in the prostatic branches — not at stasis in the trunk.',
      body: [
        'Position the microcatheter in the prostatic artery distal to any anastomosis, ideally beyond the division into anterolateral and posterolateral branches if the anatomy allows selective treatment of each. The anterolateral branch feeds the transition zone, which is the adenoma, and is the branch that matters most for symptoms.',
        'Inject dilute particles slowly under fluoroscopic control, watching the rate at which contrast clears. The endpoint is near-stasis within the prostatic branches with preserved flow in the parent vessel — the "pruned tree" idea from uterine work applies, but the margin for error is smaller because the territories next door are rectum and penis.',
        'Particle size is a real decision. Smaller spheres penetrate further into the adenoma and give a more complete infarct, but they also pass more readily through any anastomosis. Most operators work in the 100 to 300 micron range, with some using 300 to 500 where the anastomotic anatomy looks unfavourable.'
      ],
      specs: [
        ['Agent', 'Spherical particles, commonly 100–300 µm · 300–500 µm where anastomoses are a concern'],
        ['Dilution', 'Dilute and inject slowly under fluoroscopy'],
        ['Target', 'Anterolateral branch first — the transition zone adenoma'],
        ['Endpoint', 'Near-stasis in the prostatic branches with the parent vessel still flowing'],
        ['Avoid', 'Stasis in the trunk, which means reflux is next']
      ],
      pearl: 'Watch the contrast clear between injections rather than counting syringes. The rate of washout is what tells you how close to the endpoint you are.',
      pitfall: 'Pushing to complete stasis in the trunk is how particles end up in the pudendal. Stop while the parent vessel still moves.'
    },

    /* ---------------------------------------------------------- 9 */
    {
      phase: 'embo',
      title: 'Cross to the other side',
      view: { run: 'pae_r_pa', lao: -35, cra: 0 },
      origin: 1,
      lede: 'Bilateral treatment is what produces durable benefit, and the second side is usually a different anatomy problem from the first.',
      body: [
        'Unilateral PAE works less well and does not last as well. Unless the second side is genuinely inaccessible, treat it. The origin on the second side is frequently a different de Assis type from the first, so start the search fresh rather than assuming symmetry — and remember to oblique the other way, since ipsilateral now means the opposite direction.',
        'The crossover anastomosis complicates the picture. After a good first side, the contralateral run can show a gland that already looks partly devascularized, which tempts you to do less. Treat the second side on its own merits: the crossover filled the gland with contrast, it did not deliver particles to it.'
      ],
      specs: [
        ['Goal', 'Bilateral treatment wherever the anatomy allows'],
        ['Expect', 'A different de Assis origin from the first side'],
        ['Projection', 'Ipsilateral oblique again — now the other way'],
        ['Caution', 'Crossover makes the second gland look pre-treated when it is not']
      ],
      pearl: 'Note the first side’s origin type out loud for the record. When he comes back in five years for a reintervention, that single line saves an hour.',
      pitfall: 'Settling for one side because the second is awkward is the commonest reason a technically clean PAE fails to help.'
    },

    /* ---------------------------------------------------------- 10 */
    {
      phase: 'embo',
      title: 'Completion run and what it should show',
      view: { run: 'pae_both_pa', lao: 0, cra: 0 },
      lede: 'Both glands devascularized, both parent vessels intact, nothing opacifying that should not be.',
      body: [
        'The completion run is a check on two things. First, that the prostatic branches have gone — the dense midline blush should be substantially reduced on both sides. Second, and more important, that nothing adjacent has been damaged: no new rectal blush, no bladder base staining, no loss of the pudendal or obturator beyond what was there at the start.',
        'Document the origin types and the final appearance. PAE has a meaningful reintervention rate, and the man in front of you may well be back; what you write now is what the next operator has to work with.'
      ],
      specs: [
        ['Confirm', 'Reduced prostatic blush bilaterally'],
        ['Confirm', 'Parent vessels — pudendal, obturator, vesical — unchanged'],
        ['Confirm', 'No new rectal or bladder base opacification'],
        ['Document', 'De Assis type for each side · particle size · endpoint']
      ],
      pearl: 'Photograph the origin anatomy on each side, not just the completion. The shape of that take-off is the most useful thing in the report.',
      pitfall: 'A completion run that is only centred on the gland can miss a new rectal blush at the edge of the field. Pull the field out before you finish.'
    },

    /* ---------------------------------------------------------- 11 */
    {
      phase: 'after',
      title: 'Close and manage the first week',
      view: { run: 'pae_pelvic', lao: 0, cra: 0 },
      lede: 'Most of what happens in the first week is expected, uncomfortable, and self-limiting. The job is telling it apart from what is not.',
      body: [
        'Post-embolization syndrome is the norm rather than the exception: pelvic or perineal discomfort, dysuria, frequency and urgency, sometimes a low-grade temperature, settling over several days. An NSAID, an alpha blocker and reassurance cover most of it. Haematuria and haematospermia are common and harmless, and both can persist for weeks.',
        'Acute retention in the first days is the complication that brings men back. It is usually transient oedema and responds to a short period of catheterization, but it needs to be available as a plan rather than improvised at two in the morning. Escalating pain, a rising temperature, or rectal bleeding are different — those need examination and imaging, not reassurance.',
        'Symptomatic benefit builds over weeks. Review at one and three months with a repeat IPSS, against the baseline you wrote down at the start.'
      ],
      specs: [
        ['Expected', 'Pelvic or perineal pain · dysuria · frequency · low-grade fever · haematuria · haematospermia'],
        ['Cover with', 'NSAID · alpha blocker · short antibiotic course by local protocol'],
        ['Plan for', 'Transient acute retention — have a catheter pathway agreed'],
        ['Review', 'IPSS and quality-of-life score at 1 and 3 months against baseline'],
        ['Escalate', 'Rising fever · severe or worsening pain · rectal bleeding']
      ],
      pearl: 'Give him a number to call and a written line about what is normal. It converts a frightening week into an expected one.',
      pitfall: 'Attributing day-five rectal pain to post-embolization syndrome. Rectal ischaemia presents exactly like that and needs looking at.'
    },

    /* ---------------------------------------------------------- 12 */
    {
      phase: 'after',
      title: 'Know the complications cold',
      view: { run: 'pae_l_pa', lao: 35, cra: 0 },
      lede: 'The serious ones are all nontarget, all preventable at the table, and all present late.',
      body: [
        'PAE is a safe procedure with a low rate of major complications, and essentially all of the serious ones come from particles going somewhere other than the prostate. Rectal ischaemia, bladder wall ischaemia and penile or glans ischaemia are the three to be able to recite, and each maps directly onto an anastomosis you could have seen on the pre-embolization run.',
        'The minor ones are common and worth quoting honestly: transient retention, urinary tract infection, self-limiting haematuria and haematospermia, and access site problems that are mostly trivial with radial access. Set against that, the durability conversation is about a reintervention rate that is real and higher than surgery.'
      ],
      specs: [
        ['Common', 'Post-embolization syndrome · transient retention · UTI · haematuria · haematospermia'],
        ['Serious', 'Rectal ischaemia and ulceration · bladder wall ischaemia · penile or glans ischaemia'],
        ['Mechanism', 'Nontarget embolization through an anastomosis, every time'],
        ['Prevention', 'Pre-embolization run at strength · get distal · protective coils where you cannot'],
        ['Durability', 'IPSS fall ~10–12 points · benefit over 1–3 months · ~15–20% reintervention by 3–5 years']
      ],
      pitfall: 'Every serious PAE complication is a nontarget one, and the decision that caused it was made before the first particle. The pre-embolization run is the safety step, not the completion run.'
    }
  ];

  STEPS.forEach(function (s, i) { s.n = i + 1; });

  global.PAESteps = { PHASES: PHASES, STEPS: STEPS };
})(window);
