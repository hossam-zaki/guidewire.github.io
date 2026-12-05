/* ------------------------------------------------------------------
   steps-y90.js — yttrium-90 radioembolization

   Same shape as the other step sets. `view` jogs the viewer to a run and
   projection; `variant` swaps the hepatic arterial anatomy, so a step
   about a replaced right hepatic puts the right lobe on the SMA.

   Sources for the numbers below:
     Gaba RC. Planning arteriography for Y90 radioembolization.
       Semin Intervent Radiol 2015 (PMC4640921)
     AAPM Medical Physics Practice Guideline 14.a: Y90 microsphere
       radioembolization (PMC10860558)
     Tong AK et al. Y90 hepatic radioembolization: clinical review and
       current techniques (PMC5258157)
     Riaz A, Salem R et al. Side effects of Y90 radioembolization
       (PMC4114299)
   ------------------------------------------------------------------ */

(function (global) {
  'use strict';

  var PHASES = [
    { id: 'workup',  name: 'Workup' },
    { id: 'map',     name: 'Mapping' },
    { id: 'protect', name: 'Protect the bowel' },
    { id: 'shunt',   name: 'MAA & shunt' },
    { id: 'treat',   name: 'Treat' },
    { id: 'after',   name: 'After' }
  ];

  var STEPS = [
    /* ---------------------------------------------------------- 1 */
    {
      phase: 'workup',
      title: 'Select the patient',
      view: { run: 'y90_celiac', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Liver-dominant disease, a liver that can take the radiation, and anatomy that can be made safe.',
      body: [
        'Radioembolization treats liver-dominant malignancy: hepatocellular carcinoma, and metastases when the liver is where the disease lives. The spheres lodge in the arterial bed downstream of the catheter, so the treatment is only as selective as the position the catheter can reach.',
        'Two things decide whether it is safe. The liver has to tolerate its share of radiation: bilirubin, synthetic function and how much liver is being treated all matter, and whole-liver treatment, a raised bilirubin and repeat treatment are recognised risk factors for radioembolization-induced liver disease. And the mapping study has to show that nothing will go where it should not: to the lungs through shunting, or to the bowel through an extrahepatic branch.'
      ],
      specs: [
        ['Treats', 'Hepatocellular carcinoma · liver-dominant metastases'],
        ['Liver reserve', 'Bilirubin and synthetic function · how much liver is treated'],
        ['Decided at mapping', 'Lung shunt fraction · extrahepatic flow that cannot be corrected'],
        ['REILD risk factors', 'Whole-liver treatment · raised bilirubin · higher activity · repeat treatment']
      ],
      pearl: 'Treat as selectively as the anatomy allows. A segmental position puts more dose into the tumour and less into the liver around it.',
      pitfall: 'Whole-liver treatment in one session in a patient with marginal reserve is the classic route to radioembolization-induced liver disease.'
    },

    /* ---------------------------------------------------------- 2 */
    {
      phase: 'workup',
      title: 'Read the CT or MR first',
      view: { run: 'y90_celiac', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Know the tumour’s segments and the arterial anatomy before the catheter goes in.',
      body: [
        'The arterial phase answers most of the planning questions in advance: which segments the tumour occupies, how much liver is involved, and whether the hepatic arteries follow the conventional pattern or one of the replaced variants. With good cross-sectional imaging an aortogram and a routine SMA run are usually unnecessary, because the anatomy is already known.',
        'Variants matter more here than almost anywhere else, because a replaced artery is a separate territory that has to be mapped, shunt-tested and treated on its own terms. A replaced right hepatic from the superior mesenteric is the commonest, in roughly one patient in ten; a replaced left hepatic from the left gastric is less common.'
      ],
      specs: [
        ['From the scan', 'Tumour segments · liver volume · arterial variants'],
        ['Replaced RHA', 'From the SMA · roughly 6–15% across series'],
        ['Replaced LHA', 'From the left gastric · roughly 1–11% across series'],
        ['Often unnecessary', 'Aortogram and SMA run, when CT or MR has shown the anatomy']
      ],
      pearl: 'Write down which artery feeds which segment of tumour before you scrub. The mapping run is then a confirmation, not a search.',
      pitfall: 'A right-lobe tumour that does not fill on the celiac run is not avascular until you have looked at the SMA.'
    },

    /* ---------------------------------------------------------- 3 */
    {
      phase: 'map',
      title: 'Map the hepatic arteries',
      view: { run: 'y90_celiac', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Find every vessel that leaves the liver’s arterial tree and goes somewhere else.',
      body: [
        'The mapping angiogram has three jobs: define the hepatic and tumour vasculature, find the extrahepatic vessels that could carry spheres away from the liver, and set up the shunt study. The order matters: diagnostic angiography first, then any embolization of nontarget vessels, and the macroaggregated albumin injection always last.',
        'The vessels to account for are the gastroduodenal, the right gastric, the falciform, the cystic, an accessory left gastric arising from the left hepatic, and occasionally the right inferior phrenic. Each one is a route for radiation to the stomach, duodenum, gallbladder, abdominal wall or diaphragm.'
      ],
      specs: [
        ['Order', 'Diagnostic angiography → nontarget embolization → MAA last'],
        ['At-risk vessels', 'Gastroduodenal · right gastric · falciform · cystic · accessory left gastric · right inferior phrenic'],
        ['Runs', 'Celiac → common hepatic (magnified) → proper or lobar hepatic']
      ],
      pearl: 'Run each injection long enough to see late filling. A small gastric branch often declares itself only in the later frames.',
      pitfall: 'Mapping from the celiac alone and calling it done. The small vessels that cause ulcers are seen on the magnified selective runs.'
    },

    /* ---------------------------------------------------------- 4 */
    {
      phase: 'map',
      title: 'When the right lobe is missing',
      view: { run: 'y90_celiac', lao: 0, cra: 0 },
      variant: 2,
      lede: 'A replaced right hepatic comes off the SMA. The celiac run looks complete, and the tumour is not on it.',
      body: [
        'In this variant the right hepatic arises from the superior mesenteric and runs up behind the pancreatic head and portal vein to the porta. The celiac and common hepatic runs show the left lobe, the gastroduodenal and the right gastric, and simply no right lobe. Switch to the SMA run and the right lobe fills, tumour and all.',
        'That changes the case. The right lobe is now a separate territory with its own catheter position, its own share of the MAA, and its own treatment. The variant picker in the viewer swaps the anatomy; try the celiac and SMA runs in each and watch where the tumour blush appears.'
      ],
      specs: [
        ['Replaced RHA', 'From the SMA · behind the pancreatic head and portal vein'],
        ['Replaced LHA', 'From the left gastric · through the fissure for the ligamentum venosum'],
        ['Consequence', 'Separate territory: map, shunt-test and treat it separately'],
        ['MAA', 'Split between the feeding arteries when the anatomy is aberrant']
      ],
      pearl: 'A replaced left hepatic puts your catheter in a gastric artery. Go well beyond the gastric branches before anything is injected.',
      pitfall: 'Reading a missing right lobe as a hypovascular one.'
    },

    /* ---------------------------------------------------------- 5 */
    {
      phase: 'protect',
      title: 'Find the gastroduodenal and the right gastric',
      view: { run: 'y90_cha', lao: 0, cra: 0 },
      variant: 1,
      lede: 'The two vessels most likely to put spheres in the bowel.',
      body: [
        'The gastroduodenal leaves the common hepatic and runs down behind the duodenum; the right gastric is small, variable in origin, and runs left along the lesser curve. Spheres in either reach the stomach or duodenum, where radiation ulceration is painful, slow to heal and occasionally needs surgery.',
        'A magnified common hepatic run is what defines the right gastric’s origin. It may come off the proper hepatic, the left hepatic, the common hepatic or the gastroduodenal, and on an AP run it often sits on top of the hepatic artery. Swing the gantry until it separates, then use the angle drill to practise finding it.'
      ],
      specs: [
        ['Gastroduodenal', 'From the common hepatic · behind the duodenum'],
        ['Right gastric', 'Proper, left or common hepatic origin · along the lesser curve'],
        ['How', 'Magnified common hepatic run · oblique until the origin separates'],
        ['Risk if missed', 'Gastric or duodenal radiation ulceration (under 5%)']
      ],
      pearl: 'The right gastric is often too small to see filling forward. Look for it in the late frames as a thin vessel heading left along the lesser curve.',
      pitfall: 'Placing the catheter for treatment just distal to the gastroduodenal origin. Reflux at delivery sends spheres straight back into it.'
    },

    /* ---------------------------------------------------------- 6 */
    {
      phase: 'protect',
      title: 'Coil, or position beyond',
      view: { run: 'y90_pha', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Routine coiling of the gastroduodenal is no longer standard. Position is the first line of protection.',
      body: [
        'Coiling the gastroduodenal and right gastric used to be done in almost every case. It is no longer systematic: if the treatment position can be placed well beyond a nontarget vessel, that vessel is protected without being occluded. Embolization is kept for the vessels that cannot be avoided, for positions close to their origins, for resin spheres, which are given in larger volume, and for left-lobe treatment, where the right gastric so often arises.',
        'The cystic artery usually comes off the right hepatic. Protecting it with a coil is feasible but not routine, because clinically significant cholecystitis is uncommon; if the treatment position is proximal to the cystic origin, some operators give a course of antibiotics. The falciform artery, from the middle or left hepatic, is the other vessel worth naming: it carries spheres to the abdominal wall.'
      ],
      specs: [
        ['Default', 'Treatment position beyond the nontarget vessel'],
        ['Embolize when', 'It cannot be avoided · position near its origin · resin · left-lobe treatment'],
        ['Cystic', 'Protection feasible but not routine · antibiotics if treating proximal to it'],
        ['Falciform', 'From the middle or left hepatic · to the anterior abdominal wall']
      ],
      pearl: 'If you coil, coil at the mapping study, not on treatment day. Collateral pathways that open after the coils need to be seen before the spheres go in.',
      pitfall: 'A coil that is not right at the origin leaves a stump, and a stump next to the treatment position is a reflux target.'
    },

    /* ---------------------------------------------------------- 7 */
    {
      phase: 'shunt',
      title: 'Inject the MAA',
      view: { run: 'y90_right', lao: 0, cra: 0 },
      variant: 1,
      lede: 'From exactly where you will treat, as the last thing you do.',
      body: [
        'Technetium-99m macroaggregated albumin is a surrogate for the spheres. It is injected from the intended treatment position, beyond the nontarget vessels and far enough from branch points that reflux is unlikely, so that its distribution predicts where the yttrium will go. In aberrant anatomy the dose is split between the arteries that will be treated.',
        'It is always the last step of the mapping study, after any coiling, so that what it shows is the anatomy you will actually treat. The catheters come out and imaging follows promptly.'
      ],
      specs: [
        ['Agent', 'Tc-99m macroaggregated albumin'],
        ['Position', 'The intended treatment position · beyond nontarget vessels · away from branch points'],
        ['Order', 'Always last'],
        ['Aberrant anatomy', 'Split between the feeding arteries']
      ],
      pearl: 'Record the catheter position exactly: which vessel, how far from which branch, on which frame. Treatment day has to reproduce it.',
      pitfall: 'Injecting the MAA from a lobar position and then treating segmentally, or the other way round. The shunt and the dose estimate then describe a different treatment.'
    },

    /* ---------------------------------------------------------- 8 */
    {
      phase: 'shunt',
      title: 'Read the lung shunt and the scan',
      view: { run: 'y90_right', lao: 0, cra: 0 },
      variant: 1,
      lede: 'How much goes to the lungs, and whether anything went to the bowel.',
      body: [
        'Tumours with arteriovenous shunting send part of the injected particles straight through the liver to the lungs. The lung shunt fraction is lung counts over lung plus liver counts. It sets a ceiling on the activity that can be given, because the lungs tolerate only a limited absorbed dose before radiation pneumonitis becomes a risk.',
        'SPECT/CT also shows extrahepatic deposition: activity in the stomach, duodenum or abdominal wall means a vessel was missed, and it has to be found and dealt with before treatment. A very high shunt does not always end the plan; reducing the shunt first, for example with chemoembolization, has been reported to bring it down.'
      ],
      specs: [
        ['Lung shunt fraction', 'Lung counts / (lung + liver counts)'],
        ['Lung dose limit', 'Resin: mean under ~20 Gy · glass: under ~30 Gy per treatment'],
        ['Very high shunt', 'Often precludes treatment; shunt reduction is an option'],
        ['Extrahepatic uptake', 'Find the vessel before treating']
      ],
      pearl: 'Read the SPECT/CT yourself. A small focus in the stomach wall is easy to dismiss and expensive to miss.',
      pitfall: 'Treating with uptake in the bowel unexplained.'
    },

    /* ---------------------------------------------------------- 9 */
    {
      phase: 'treat',
      title: 'Choose the device and the dose',
      view: { run: 'y90_right', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Glass and resin are different devices with different dosimetry. Their dose numbers are not interchangeable.',
      body: [
        'Glass microspheres are 20 to 30 micrometres with about 2500 Bq per sphere, so relatively few spheres are given; dosimetry is MIRD-based, averaging the dose across the treated territory. Resin microspheres are 20 to 60 micrometres with about 50 Bq per sphere, so many more are given, with more embolic effect; dosimetry is by body surface area or the partition model, which separates tumour, normal liver and lung.',
        'Tumour response tracks absorbed dose. For hepatocellular carcinoma, response has been associated with tumour doses above about 120 Gy with resin and above about 205 Gy with glass, while normal liver dose is kept well below that. Segmental delivery is what makes a high tumour dose possible without overdosing the liver around it.'
      ],
      specs: [
        ['Glass', '20–30 µm · ~2500 Bq/sphere · MIRD single compartment'],
        ['Resin', '20–60 µm · ~50 Bq/sphere · BSA or partition model'],
        ['HCC response', 'Resin: tumour dose over ~120 Gy · glass: over ~205 Gy'],
        ['Normal liver', 'Kept far lower · the limit is what caps lobar treatment']
      ],
      pearl: 'The partition model is worth the effort when tumour and normal liver take up the MAA very differently; the body surface area method ignores that difference.',
      pitfall: 'Quoting a glass dose threshold for a resin treatment, or the reverse.'
    },

    /* ---------------------------------------------------------- 10 */
    {
      phase: 'treat',
      title: 'Treatment day',
      view: { run: 'y90_right', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Reproduce the MAA position, deliver slowly, and image what you gave.',
      body: [
        'Put the microcatheter back exactly where the MAA was injected and confirm the run looks the same: same vessel, same distance from the branch points, no new collateral. Deliver according to the device’s method, watching for stasis and reflux, and stop if either appears.',
        'Image afterwards to confirm where the spheres went: bremsstrahlung SPECT or yttrium-90 PET. The post-treatment scan is the dosimetry that actually happened, and it is the reference for the next decision.'
      ],
      specs: [
        ['Position', 'Identical to the MAA position'],
        ['Watch for', 'Stasis · reflux · a change in the run since mapping'],
        ['Afterwards', 'Bremsstrahlung SPECT or Y90 PET to confirm distribution']
      ],
      pearl: 'If the run on treatment day does not match the mapping run, stop and work out why before delivering anything.',
      pitfall: 'Pushing on against stasis with resin spheres. Reflux at the end of a delivery is the classic route to nontarget embolization.'
    },

    /* ---------------------------------------------------------- 11 */
    {
      phase: 'after',
      title: 'Know the complications',
      view: { run: 'y90_pha', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Most are predictable from the map you just made.',
      body: [
        'Post-radioembolization syndrome (fatigue, nausea, abdominal pain) is common and usually self-limiting. Radioembolization-induced liver disease is uncommon but serious, and tracks the risk factors from the first step: how much liver was treated, how much activity, and the liver’s reserve.',
        'The rest map onto the vessels from the mapping study. Gastric and duodenal ulceration come from the gastroduodenal and right gastric, cholecystitis from the cystic, abdominal wall pain from the falciform, and radiation pneumonitis from the lung shunt. With standard dosimetry and careful mapping, each is uncommon.'
      ],
      specs: [
        ['Post-embolization syndrome', '~20–70%'],
        ['REILD', '~0–4%'],
        ['GI ulceration', 'Under ~5%'],
        ['Biliary, incl. cholecystitis', 'Under ~10% overall; cholecystitis rare'],
        ['Radiation pneumonitis', 'Under ~1% with standard dosimetry']
      ],
      pearl: 'New epigastric pain weeks after treatment is an ulcer until proven otherwise, and it needs endoscopy rather than reassurance.',
      pitfall: 'Attributing rising bilirubin and ascites to tumour progression without considering REILD.'
    }
  ];

  STEPS.forEach(function (s, i) { s.n = i + 1; });

  global.Y90Steps = { PHASES: PHASES, STEPS: STEPS };
})(window);
