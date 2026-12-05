/* ------------------------------------------------------------------
   steps-sae.js — splenic artery embolization

   Same shape as the other step sets. `view` jogs the viewer to a run and
   projection; `variant` swaps the injury: a focal pseudoaneurysm, active
   extravasation, a multifocal injury, or an elective splenic artery
   aneurysm.

   Sources for the evidence summarised below:
     Splenic artery embolization for trauma: a narrative review
       (PMC11703699)
     Update: splenic artery embolization in blunt abdominal trauma
       (PMC7056344)
     Distal embolization versus combined embolization techniques for
       blunt splenic injuries (PMC5707046)
     Proximal vs distal splenic embolisation for focal distal arterial
       injuries (PubMed 34142762)
   ------------------------------------------------------------------ */

(function (global) {
  'use strict';

  var PHASES = [
    { id: 'workup',  name: 'Workup' },
    { id: 'access',  name: 'Access & survey' },
    { id: 'decide',  name: 'Find & decide' },
    { id: 'embo',    name: 'Embolize' },
    { id: 'after',   name: 'After' }
  ];

  var STEPS = [
    /* ---------------------------------------------------------- 1 */
    {
      phase: 'workup',
      title: 'Select the patient',
      view: { run: 'sae_celiac', lao: 0, cra: 0 },
      variant: 2,
      lede: 'Embolization supports nonoperative management of the spleen. It does not replace a laparotomy for a patient who is not responding.',
      body: [
        'Most blunt splenic injuries in stable patients are managed without surgery, and embolization raises the rate at which that succeeds when the CT shows a vascular injury: active extravasation, a pseudoaneurysm, or a high-grade parenchymal injury. The patient who is haemodynamically unstable and not responding to resuscitation belongs in theatre.',
        'The decision is made with the trauma team, and it is made on the CT before anyone is on the table: whether there is a vascular injury, where it is, and how much of the spleen it involves.'
      ],
      specs: [
        ['Good candidates', 'Stable or responding · CT vascular injury · high-grade injury under nonoperative management'],
        ['CT vascular injury', 'Active extravasation · pseudoaneurysm'],
        ['Not for', 'The unstable non-responder: that is a surgical bleed'],
        ['Decided with', 'The trauma team, on the CT']
      ],
      pearl: 'A pseudoaneurysm on CT is a reason to embolize even when the patient looks well; it is the lesion that ruptures later.',
      pitfall: 'Taking an unstable patient to angiography because the suite is closer than theatre.'
    },

    /* ---------------------------------------------------------- 2 */
    {
      phase: 'workup',
      title: 'Read the CT',
      view: { run: 'sae_celiac', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Grade, vascular injury, and how many territories are involved.',
      body: [
        'The injury grade describes the parenchyma; the angiographer needs the vascular findings on top of it. Active extravasation is contrast spreading into the parenchyma or peritoneum and growing on the delayed phase. A pseudoaneurysm is a round collection that matches the arterial pool and does not grow on delayed images.',
        'Then decide how focal it is. A single focus in one pole is a different procedure from injury scattered across both poles, and that distinction, more than the grade, decides between a distal and a proximal embolization.'
      ],
      specs: [
        ['Extravasation', 'Grows and changes shape on the delayed phase'],
        ['Pseudoaneurysm', 'Round, matches the arterial pool, stable on delay'],
        ['Focal or multifocal', 'One territory or several: this decides the technique'],
        ['Also note', 'Haemoperitoneum · other solid organ injury · splenic artery course']
      ],
      pearl: 'Put the CT up beside the angiogram. A pseudoaneurysm that does not fill on the celiac run often appears on the selective one.',
      pitfall: 'Calling a CT blush active bleeding when it is a contained pseudoaneurysm, or the other way round.'
    },

    /* ---------------------------------------------------------- 3 */
    {
      phase: 'access',
      title: 'Access and the celiac run',
      view: { run: 'sae_celiac', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Femoral or radial, a catheter in the celiac, and a run that shows the whole splenic artery.',
      body: [
        'Engage the celiac with a forward-facing or reverse-curve catheter and run it long. The splenic artery runs left along the upper border of the pancreas, characteristically tortuous, to the hilum, where it divides into polar branches. The injury is usually seen on this run or the selective one.',
        'Note the collaterals now, because they are what keeps the spleen alive after a proximal embolization: the short gastrics to the fundus, the left gastroepiploic along the greater curve, and the pancreatic branches off the main trunk.'
      ],
      specs: [
        ['Catheter', 'Cobra · Simmons · reverse curve for a steep celiac'],
        ['Run', 'Celiac, long acquisition into the parenchymal phase'],
        ['Collaterals', 'Short gastrics · left gastroepiploic · pancreatic branches']
      ],
      pearl: 'A tortuous splenic artery straightens if you advance a stiff wire first; the microcatheter then tracks with much less effort.',
      pitfall: 'Stopping the run before the parenchymal phase. Extravasation and a small pseudoaneurysm can both declare themselves late.'
    },

    /* ---------------------------------------------------------- 4 */
    {
      phase: 'decide',
      title: 'Find the landmarks on the splenic run',
      view: { run: 'sae_splenic', lao: 0, cra: 0 },
      variant: 3,
      lede: 'The dorsal pancreatic and the great pancreatic bracket the proximal embolization zone.',
      body: [
        'On the selective splenic run, find the dorsal pancreatic artery leaving the proximal trunk and the great pancreatic artery further along it. A proximal embolization goes in the main splenic artery between them: distal to the dorsal pancreatic, so the pancreatic collaterals stay open, and proximal to the great pancreatic, so the spleen can still refill through them.',
        'Then find the injury and the branch that feeds it. The angle drill in this procedure practises finding both pancreatic origins.'
      ],
      specs: [
        ['Dorsal pancreatic', 'From the proximal splenic artery · stay distal to it'],
        ['Great pancreatic', 'Along the body of the pancreas · stay proximal to it'],
        ['Proximal zone', 'Main splenic artery between the two'],
        ['Then', 'Identify the injured branch for a distal approach']
      ],
      pearl: 'If the splenic artery is very tortuous, choose a straight segment within the zone. A plug or coils sit far better there.',
      pitfall: 'Embolizing at the celiac end of the splenic artery, proximal to the dorsal pancreatic, which closes the pancreatic collateral route as well.'
    },

    /* ---------------------------------------------------------- 5 */
    {
      phase: 'decide',
      title: 'Proximal, distal, or both',
      view: { run: 'sae_splenic', lao: 0, cra: 0 },
      variant: 3,
      lede: 'There is no single right answer, but there is a sensible default for each pattern of injury.',
      body: [
        'Proximal embolization lowers the perfusion pressure across the whole spleen while collaterals keep it alive. It is quick, it treats every territory at once, and it is favoured for multifocal or large-territory injury and for the less stable patient. Distal embolization goes to the injured branch itself and is suited to a focal, angiographically clear lesion; it infarcts a segment, but it treats the lesion directly.',
        'The comparative evidence is mostly retrospective. Pooled data show similar rates of serious infarction and infection needing splenectomy, with more segmental infarcts after distal embolization; one meta-analysis found fewer severe complications with proximal embolization. Combining proximal and distal embolization has been associated with less rebleeding than distal alone, at the cost of more infarcts and abscesses in one series.'
      ],
      specs: [
        ['Proximal', 'Multifocal or large-territory injury · less stable patient'],
        ['Distal', 'Focal, angiographically clear injury'],
        ['Combined', 'Less rebleeding than distal alone · more infarcts in one series'],
        ['Evidence', 'Mostly retrospective; no clear winner overall']
      ],
      pearl: 'Switch between the four injuries in the picker and decide for each before reading on.',
      pitfall: 'Chasing every focus of a shattered spleen distally while the patient drifts. That is the case proximal embolization is for.'
    },

    /* ---------------------------------------------------------- 6 */
    {
      phase: 'embo',
      title: 'Proximal embolization',
      view: { run: 'sae_splenic', lao: 0, cra: 0 },
      variant: 3,
      lede: 'A plug or coils in the main splenic artery, between the pancreatic branches.',
      body: [
        'Size the device to the artery in the chosen segment and deploy it so it sits squarely in the trunk. A vascular plug gives a quick, controlled occlusion in a single device; coils need a stable scaffold and more of them. The aim is to reduce flow, not to devascularise the spleen.',
        'Run again from the celiac. The trunk should be occluded at the chosen point, and the spleen should still opacify late through its collaterals. That late filling is what you want to see.'
      ],
      specs: [
        ['Devices', 'Vascular plug · coils'],
        ['Where', 'Between the dorsal and great pancreatic arteries'],
        ['Check', 'Celiac run: trunk occluded, spleen refilling through collaterals']
      ],
      pearl: 'A plug in a straight, appropriately sized segment is one device and one run. Measure before you open it.',
      pitfall: 'A device that migrates into the hilum converts a proximal embolization into an uncontrolled distal one.'
    },

    /* ---------------------------------------------------------- 7 */
    {
      phase: 'embo',
      title: 'Distal embolization',
      view: { run: 'sae_super', lao: 0, cra: 0 },
      variant: 1,
      lede: 'A microcatheter into the injured branch, and the lesion treated where it is.',
      body: [
        'Advance a microcatheter into the branch that feeds the injury and confirm the target on a superselective run. For a pseudoaneurysm, close the branch across the neck, distal then proximal, so it cannot refill from beyond. For extravasation, occlude the bleeding branch; a temporary agent is an option where the vessel should recanalise.',
        'Accept the segmental infarct that follows. It is the price of treating the lesion directly, and it is usually clinically quiet.'
      ],
      specs: [
        ['Catheter', 'Microcatheter into the injured branch'],
        ['Pseudoaneurysm', 'Close across the neck, distal then proximal'],
        ['Extravasation', 'Coils, or a temporary agent such as gelfoam'],
        ['Expected', 'A segmental infarct in that territory']
      ],
      pearl: 'Switch between the pseudoaneurysm and the extravasation in the picker: the superselective run follows the injured branch.',
      pitfall: 'Coiling only proximal to a pseudoaneurysm. It refills from the far side of the branch.'
    },

    /* ---------------------------------------------------------- 8 */
    {
      phase: 'embo',
      title: 'The splenic artery aneurysm',
      view: { run: 'sae_splenic', lao: 0, cra: 0 },
      variant: 4,
      lede: 'Not trauma: an elective exclusion of a true aneurysm.',
      body: [
        'Splenic artery aneurysms are the commonest visceral aneurysms. Usual reasons to treat are symptoms, growth, a size of around two centimetres or more, and pregnancy or plans for it, because rupture in pregnancy carries a high mortality.',
        'The aim is to exclude the sac. On a mid-trunk aneurysm that means closing the artery on both sides of it, distal then proximal, or packing the sac; a covered stent can preserve the artery when the anatomy allows. The spleen survives on the same collaterals that make proximal trauma embolization work.'
      ],
      specs: [
        ['Usual reasons to treat', 'Symptoms · growth · around 2 cm or more · pregnancy or planned pregnancy'],
        ['Options', 'Coils across the neck (outflow then inflow) · sac packing · covered stent'],
        ['Spleen', 'Survives on collaterals after trunk occlusion']
      ],
      pearl: 'Close the outflow first. Closing the inflow first and losing access leaves the aneurysm filling backwards.',
      pitfall: 'Treating a true aneurysm with inflow coils alone; collateral backfilling keeps the sac pressurised.'
    },

    /* ---------------------------------------------------------- 9 */
    {
      phase: 'after',
      title: 'Completion and complications',
      view: { run: 'sae_celiac', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Confirm the lesion is gone and the spleen is still perfused, then watch for the late problems.',
      body: [
        'Finish with a celiac run: the injury excluded, no new extravasation, and the spleen still opacifying, directly or through collaterals.',
        'The complications to know are splenic infarction (more often segmental after distal embolization), abscess, rebleeding, and failure of nonoperative management that ends in splenectomy. New fever, left upper quadrant pain or a falling haemoglobin after embolization need repeat imaging, not reassurance.'
      ],
      specs: [
        ['Confirm', 'Lesion excluded · no new extravasation · spleen perfused'],
        ['Complications', 'Infarction · abscess · rebleeding · splenectomy for failure'],
        ['Watch for', 'Fever · LUQ pain · falling haemoglobin']
      ],
      pitfall: 'Treating fever after embolization as the expected post-embolization course without imaging for an abscess.'
    }
  ];

  STEPS.forEach(function (s, i) { s.n = i + 1; });

  global.SAESteps = { PHASES: PHASES, STEPS: STEPS };
})(window);
