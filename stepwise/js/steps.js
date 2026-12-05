/* ------------------------------------------------------------------
   steps.js — the procedure, written for someone who will be scrubbed in

   Each step can carry a `view`, which jogs the angiographic viewer to the
   run and projection that matches what is being described.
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
      view: { run: 'pelvic', lao: 0, cra: 0 },
      lede: 'Symptomatic fibroids with imaging that matches the symptoms, and a patient who has heard the alternatives.',
      body: [
        'The durable indication is a symptomatic leiomyomatous uterus: heavy menstrual bleeding, bulk symptoms, pelvic pressure or pain. Adenomyosis responds too, though less completely and with a higher reintervention rate, so it is worth naming separately in the consent conversation rather than folding it in.',
        'Contrast-enhanced pelvic MRI is the study that decides the case. It counts and sizes the fibroids, places them (submucosal, intramural, subserosal, pedunculated), confirms they enhance, and separates fibroid from adenomyosis. A non-enhancing fibroid is already infarcted and will not respond. A large hyperintense mass on T2 with restricted diffusion in an older patient is the one you stop for.'
      ],
      specs: [
        ['Indication', 'Symptomatic fibroids · adenomyosis · pre-op devascularization'],
        ['Imaging', 'Contrast-enhanced pelvic MRI within ~6 months'],
        ['Absolute contraindication', 'Pregnancy · active pelvic infection · suspected gynaecologic malignancy'],
        ['Relative', 'Pedunculated subserosal with stalk <2 cm · desire for future fertility']
      ],
      pearl: 'A pedunculated subserosal fibroid on a narrow stalk can detach into the peritoneum after infarction. Measure the stalk on MRI and say the number out loud.',
      pitfall: 'Leiomyosarcoma is rare but it is the miss that ends careers. Rapid growth, an older patient, or an atypical MRI buys a gynaecologic oncology opinion before anything else happens.'
    },

    /* ---------------------------------------------------------- 2 */
    {
      phase: 'workup',
      title: 'Consent and set up the day',
      view: { run: 'pelvic', lao: -15, cra: 0 },
      lede: 'The conversation that matters is about pain, ovarian reserve, and the chance of needing something else later.',
      body: [
        'Post-embolization syndrome is not a complication, it is the expected course, and saying so beforehand converts a frightening night into an anticipated one. Cramping, low-grade fever, nausea and malaise peak at 24 to 48 hours. Build the pain plan before the patient is on the table rather than after.',
        'Amenorrhoea from diminished ovarian reserve is age-dependent and small under 45, appreciably higher above it. Fertility after UAE is possible but the evidence is weaker than for myomectomy, which is why a patient actively trying to conceive deserves a frank comparison rather than a reassurance.'
      ],
      specs: [
        ['Labs', 'CBC · creatinine · coagulation · β-hCG'],
        ['Gynaecology', 'Current cervical screening · endometrial biopsy if bleeding is atypical or risk factors are present'],
        ['Pain plan', 'NSAID preload · scheduled NSAID + opioid PRN · antiemetic · consider superior hypogastric block'],
        ['Setup', 'Foley catheter · antibiotics per institutional practice (not universal)']
      ],
      pearl: 'A superior hypogastric nerve block placed before embolization meaningfully reduces opioid requirement and is quick once you have done a few.',
      pitfall: 'Quoting a single symptom-improvement figure without the reintervention rate is an incomplete consent. Around one in five patients needs a further intervention within five years.'
    },

    /* ---------------------------------------------------------- 3 */
    {
      phase: 'access',
      title: 'Gain arterial access',
      lede: 'Right common femoral under ultrasound, over the lower third of the femoral head.',
      view: { run: 'pelvic', lao: 0, cra: 0 },
      body: [
        'Ultrasound-guided micropuncture of the right common femoral artery, exchanged to a 5 French sheath. Puncturing over the lower third of the femoral head gives you something to compress against at the end, and keeps you below the inguinal ligament where a retroperitoneal bleed would hide.',
        'From a right groin the contralateral uterine artery is a simple reach across the aortic bifurcation, and the ipsilateral side is the one that costs you a manoeuvre. Left radial is a reasonable alternative that gets the patient sitting up immediately, at the cost of a 125 to 150 cm catheter and a longer reach.'
      ],
      specs: [
        ['Access', 'Right CFA \u00b7 ultrasound-guided \u00b7 5 F sheath'],
        ['Landmark', 'Lower third of the femoral head, below the inguinal ligament'],
        ['Alternative', 'Left radial \u2014 earlier ambulation, longer reach']
      ],
      pearl: 'Do the contralateral (left) uterine artery first while you are learning the anatomy, then earn the right side.'
    },

    /* ---------------------------------------------------------- 4 */
    {
      phase: 'access',
      title: 'Run the pelvic arteriogram',
      lede: 'One survey run tells you uterine artery size, fibroid blush, and whether the ovarian arteries are in the game.',
      view: { run: 'pelvic', lao: 0, cra: 0 },
      body: [
        'A pigtail at L3 to L4 gives you the whole field at once. What you are reading for is the calibre and tortuosity of both uterine arteries, the extent and symmetry of the fibroid blush, and anything that looks like a hypertrophied ovarian artery descending into the pelvis.',
        'Enlarged ovarian arteries on the survey run change the plan. They predict collateral supply, they predict clinical failure if ignored, and they are far easier to find now than after both uterine arteries are occluded and the field has gone quiet.'
      ],
      specs: [
        ['Catheter', 'Pigtail at L3–L4'],
        ['Reading for', 'Uterine artery calibre · blush extent and symmetry · ovarian artery hypertrophy'],
        ['Optional', 'AP cranial 20° opens the aortic bifurcation and the ovarian origins']
      ],
      pearl: 'Normal ovarian arteries are barely visible on a pelvic run. If you can see one easily, it is hypertrophied, and it is supplying something.'
    },

    /* ---------------------------------------------------------- 5 */
    {
      phase: 'target',
      title: 'Catheterize the internal iliac',
      lede: 'Cross the bifurcation to the left side, then open the hypogastric bifurcation with an oblique before committing.',
      view: { run: 'l_iia', lao: -30, cra: 0 },
      body: [
        'From a right groin, a reverse-curve catheter over the aortic bifurcation reaches the left common iliac, then drops into the left internal iliac. A forward-facing curve crosses the bifurcation just as easily but will cost you a Waltman loop when you come back for the other side.',
        'On a straight AP the anterior and posterior divisions sit on top of each other and you cannot tell which trunk you are in. Oblique before you advance. The anterior division runs anteroinferiorly toward the pelvic floor; the posterior division heads posterolaterally toward the greater sciatic foramen, and the superior gluteal artery is its unmistakable large branch.'
      ],
      specs: [
        ['Catheter', 'Roberts uterine (RUC) · RIM · Cobra with Waltman loop'],
        ['Projection', 'Contralateral anterior oblique 20–30° opens a bifurcating hypogastric trunk'],
        ['Confirm', 'Anterior division runs anteroinferior · posterior division gives the superior gluteal']
      ],
      pearl: 'If you can see the superior gluteal artery filling, you are in or refluxing into the posterior division. Back out and re-select before anything else.',
      pitfall: 'Embolizing from the main hypogastric trunk, or with the catheter proximal to the posterior division, is how buttock claudication and gluteal skin necrosis happen.'
    },

    /* ---------------------------------------------------------- 6 */
    {
      phase: 'target',
      title: 'Select the uterine artery',
      lede: 'Find the origin, then get the microcatheter past the cervicovaginal branch into the transverse segment.',
      view: { run: 'l_ua', lao: -20, cra: -10 },
      body: [
        'The uterine artery is usually the first or second branch of the anterior division. Its angiographic signature is a medial and inferior course into the base of the broad ligament, then a characteristic hairpin where it turns medially toward the cervix — crossing over the ureter at roughly the level of the ischial spine — before ascending along the lateral wall of the uterus. In a fibroid uterus the ascending segment is unmistakably corkscrewed.',
        'There is no single correct obliquity, and this is where trainees get stuck looking for one. When the internal iliac divides into two clear trunks, a contralateral anterior oblique of about 20 to 30 degrees separates the origin. When the uterine artery comes off higher on the main trunk, the ipsilateral anterior oblique is the view that lays it out. Take one of each if the first does not answer the question; it is cheaper than fishing blind.',
        'Advance a 2.4 to 2.8 French microcatheter coaxially into the transverse or proximal ascending segment, distal to the cervicovaginal branch. Spasm is common and will fool you into thinking you have reached a dead end; 100 to 200 micrograms of intra-arterial nitroglycerin usually reopens the conversation.'
      ],
      specs: [
        ['Microcatheter', '2.4–2.8 F, coaxial'],
        ['Park it', 'Transverse or proximal ascending segment, distal to the cervicovaginal branch'],
        ['Oblique — split trunk', 'Contralateral anterior oblique 20–30°'],
        ['Oblique — high origin', 'Ipsilateral anterior oblique'],
        ['Spasm', 'Nitroglycerin 100–200 µg IA · avoid repeated probing']
      ],
      pearl: 'The corkscrew ascending segment is the confirmation you are in the right vessel. The obturator artery, its usual impostor, runs laterally to the obturator canal and stays straight.',
      pitfall: 'A microcatheter parked proximal to the cervicovaginal branch sends particles to the cervix and upper vagina. Identify that branch explicitly on every side, every case.'
    },

    /* ---------------------------------------------------------- 7 */
    {
      phase: 'target',
      title: 'Find the danger anastomoses',
      lede: 'Before any particle moves, know where flow could carry it that you do not want it to go.',
      view: { run: 'l_ua', lao: -20, cra: -10, danger: true, collaterals: true },
      body: [
        'The utero-ovarian anastomosis is the one with a classification attached because it changes both what you do and what you tell the patient. Razavi type I is an ovarian connection to the intramural uterine artery proximal to the fibroid supply, subdivided by whether reflux toward the ovary is seen (Ib) or not (Ia). Type II is ovarian supply going directly to the fibroid, independent of the uterine artery — the pattern associated with clinical failure. Type III is continuous flow toward the ovary on the selective uterine run, which is the pattern that puts ovarian function at risk if you embolize through it.',
        'The round ligament artery, the artery of Sampson, arises from the inferior epigastric and reaches the uterine cornu. It can re-supply a fundal fibroid, and it can take your particles the other way, to the groin and labia. Vaginal, vesical and middle rectal branches round out the list; all are reasons to be distal, slow and deliberate.'
      ],
      specs: [
        ['Razavi Ia', 'Ovarian → intramural UA, no reflux toward ovary'],
        ['Razavi Ib', 'Same connection, reflux toward the ovary visible'],
        ['Razavi II', 'Ovarian supplies the fibroid directly — failure risk'],
        ['Razavi III', 'Continuous flow toward the ovary — ovarian failure risk'],
        ['Also watch', 'Round ligament (inferior epigastric) · vaginal · vesical · middle rectal']
      ],
      pearl: 'Slow the injection rate right down on the pre-embolization run. A brisk hand injection forces contrast across anastomoses that carry no meaningful flow at rest and makes the anatomy look worse than it is.',
      pitfall: 'A type III pattern found after you have started embolizing is a different problem from one found before. This run is not optional.'
    },

    /* ---------------------------------------------------------- 8 */
    {
      phase: 'embo',
      title: 'Embolize to the pruned-tree endpoint',
      lede: 'Stasis in the fibroid vessels with the main uterine artery still flowing. Not an occluded ostium.',
      view: { run: 'l_ua', lao: -20, cra: -10 },
      body: [
        'Tris-acryl gelatin microspheres at 500 to 700 microns are the workhorse, stepping up to 700 to 900 microns if flow is still brisk. Polyvinyl alcohol at 355 to 500 microns is an alternative. Gelfoam is temporary and belongs to postpartum haemorrhage rather than fibroid work, where you want the infarction to be permanent.',
        'Inject dilute, slow, and under fluoroscopy, in small aliquots, watching the column rather than the syringe. The endpoint is a pruned tree: the fibroid vessels no longer fill, the perifibroid plexus is gone, and the main uterine artery shows sluggish but still antegrade flow — classically described as contrast standing for about five heartbeats. You are not trying to occlude the uterine artery itself.',
        'Over-embolization past this point does not improve fibroid infarction. It increases the dose delivered to normal myometrium, raises the risk of reflux into the branches you spent the last ten minutes identifying, and is the mechanism behind the worst complications of the procedure.'
      ],
      specs: [
        ['First choice', 'Tris-acryl gelatin microspheres 500–700 µm'],
        ['Step up', '700–900 µm if flow remains brisk'],
        ['Alternative', 'PVA 355–500 µm'],
        ['Not here', 'Gelfoam — temporary, belongs to PPH'],
        ['Endpoint', 'Pruned tree · fibroid vessels static · main UA antegrade, ~5-beat stasis'],
        ['Technique', 'Dilute · small aliquots · continuous fluoroscopy · never against resistance']
      ],
      pearl: 'When flow slows, stop and wait rather than pushing. The column needs a moment to declare itself, and most reflux happens in the aliquot injected after the endpoint was already reached.',
      pitfall: 'Injecting against resistance refluxes particles around the microcatheter and back into the anterior division. If it will not go easily, it should not go.'
    },

    /* ---------------------------------------------------------- 9 */
    {
      phase: 'embo',
      title: 'Cross to the other side',
      lede: 'Both uterine arteries, every time. The crossover supply is what makes unilateral embolization fail.',
      view: { run: 'r_ua', lao: 20, cra: -10 },
      body: [
        'From a right groin the right internal iliac is the awkward one, because the catheter has to come back on itself. A reverse curve — RUC, RIM, Simmons — reforms over the bifurcation, which is a short manoeuvre. A forward-facing Cobra has to be pushed up into the distal aorta until the tip prolapses into a Waltman loop, then withdrawn until it points caudally on the side it came from. Either way you then repeat the sequence: oblique, identify the anterior division, find the cervicovaginal branch, park distal to it. From a radial approach there is no loop at all, which is the single biggest technical argument for the wrist.',
        'Bilateral treatment is not a preference. The uterus has a rich midline crossover through the arcuate arteries, and a unilaterally embolized uterus simply recruits from the other side. Unilateral UAE has a markedly higher failure rate and should only ever be the result of an artery that genuinely could not be catheterized, documented as such.'
      ],
      specs: [
        ['Technique', 'Reform a reverse curve over the bifurcation, or form a Waltman loop'],
        ['Projection', 'Mirror what worked on the first side — but confirm, anatomy is often asymmetric'],
        ['Non-negotiable', 'Bilateral embolization. Crossover via the arcuates defeats one-sided treatment.']
      ],
      pearl: 'Note the obliquity that worked on the first side, then verify rather than assume on the second. Uterine artery origins are frequently asymmetric in the same patient.'
    },

    /* ---------------------------------------------------------- 10 */
    {
      phase: 'embo',
      title: 'Completion run and the ovarian question',
      lede: 'Repeat the survey. Residual blush after bilateral embolization means someone else is feeding it.',
      view: { run: 'aortogram', lao: 0, cra: 20, collaterals: true },
      body: [
        'A repeat pelvic arteriogram or aortogram after both sides are done answers one question: is anything still enhancing? Persistent fibroid blush with both uterine arteries appropriately embolized points to ovarian or round ligament collateral supply.',
        'Whether to embolize the ovarian artery is a genuine judgement call rather than a protocol. It can rescue a case that would otherwise fail, and it carries a real risk of ovarian failure. The considerations are the patient’s age, her fertility intentions, how dominant the ovarian supply actually is, and whether she consented to this possibility before the procedure. If that conversation did not happen beforehand, the right answer is usually to stop and have it afterwards.'
      ],
      specs: [
        ['Completion', 'Repeat pelvic run or aortogram'],
        ['Residual blush', 'Think ovarian artery · round ligament artery · incomplete embolization'],
        ['Ovarian embolization', 'Case-by-case · weigh against ovarian failure · needs prior consent']
      ],
      pearl: 'If the ovarian arteries looked hypertrophied on the opening survey run, you already knew this was coming. That is the whole reason the first run is worth the contrast.'
    },

    /* ---------------------------------------------------------- 11 */
    {
      phase: 'after',
      title: 'Close and manage the first 48 hours',
      view: { run: 'both_ua', lao: 0, cra: 0 },
      lede: 'The procedure ends at the groin. The treatment continues through a predictable and unpleasant two days.',
      body: [
        'Close with a device or manual compression per your usual practice. The more consequential work is the analgesia plan: scheduled NSAIDs are the backbone because the pain is prostaglandin-mediated, with opioids layered on for breakthrough and an antiemetic standing by.',
        'Post-embolization syndrome — cramping pelvic pain, low-grade fever, nausea, malaise — peaks at 24 to 48 hours and can persist up to a week. It is expected. What is not expected is fever that climbs after day three, worsening rather than improving pain, or purulent discharge, and the patient needs to know that distinction before she leaves, in writing.',
        'Disposition varies by practice between same-day discharge with a robust oral regimen and a 23-hour observation stay. Either is defensible; what matters is that someone is reachable overnight.'
      ],
      specs: [
        ['Analgesia', 'Scheduled NSAID · opioid PRN · antiemetic'],
        ['Expected', 'Cramping · low-grade fever · nausea · malaise, peaking 24–48 h'],
        ['Call us', 'Fever rising after day 3 · escalating pain · purulent discharge'],
        ['Follow-up', 'Clinic at 1–2 weeks · MRI at 3–6 months']
      ],
      pearl: 'Give the warning signs on paper. A patient at home at 2 a.m. cannot distinguish expected post-embolization syndrome from endometritis by memory alone.'
    },

    /* ---------------------------------------------------------- 12 */
    {
      phase: 'after',
      title: 'Know the complications cold',
      view: { run: 'pelvic', lao: -20, cra: -10, danger: true, collaterals: true },
      lede: 'Most are predictable from the anatomy you just worked through.',
      body: [
        'Fibroid expulsion is the complication peculiar to this procedure. An infarcted submucosal fibroid can slough transcervically, producing prolonged discharge, cramping and sometimes a partially delivered mass that needs hysteroscopic removal. Warn submucosal patients specifically.',
        'Infection is the one that escalates. Endometritis after UAE sits on top of necrotic tissue, and an infected infarcted fibroid — pyomyoma — can drive sepsis and force a hysterectomy, which is the outcome the patient came to you to avoid. It is rare, and it is the reason escalating pain and late fever are never dismissed over the phone.',
        'The nontarget injuries map directly onto the branches from step seven: buttock claudication from gluteal reflux, labial or vulvar injury from the internal pudendal, bladder and vaginal wall ischaemia from vesical and vaginal branches. Each one is an argument for being distal to the cervicovaginal branch and stopping at the pruned tree.'
      ],
      specs: [
        ['Expected', 'Post-embolization syndrome'],
        ['Common', 'Fibroid expulsion / prolonged discharge · transient amenorrhoea'],
        ['Serious', 'Endometritis · pyomyoma → sepsis → hysterectomy'],
        ['Ovarian', 'Diminished reserve · permanent amenorrhoea, age-dependent'],
        ['Nontarget', 'Buttock claudication · labial or vulvar injury · bladder and vaginal wall ischaemia'],
        ['Durability', '~85–90% symptom improvement · 40–60% volume reduction at 6 months · ~20% reintervention by 5 years']
      ],
      pitfall: 'Escalating pain after day three is not post-embolization syndrome. Treat it as infection until imaging and bloods say otherwise.'
    }
  ];

  STEPS.forEach(function (s, i) { s.n = i + 1; });

  global.UAESteps = { PHASES: PHASES, STEPS: STEPS };
})(window);
