/* ------------------------------------------------------------------
   steps-pe.js — catheter-directed treatment of pulmonary embolism

   Same shape as the other step sets. `view` jogs the viewer to a run and
   projection; `variant` swaps the clot pattern: saddle, both lower lobes,
   an occlusive right main embolus, or the completion study after
   treatment.

   Sources for the evidence and doses below:
     Transcatheter directed interventions in pulmonary embolism: recent
       evidence, guidelines and challenges (PMC13802811)
     Catheter-directed thrombolysis vs mechanical thrombectomy in
       intermediate/high-risk PE: meta-analysis (PMC13751712)
     Pulmonary artery catheter-directed thrombolysis for intermediate-high
       risk PE (PMC5427756)
     Ultrasound-facilitated CDT duration cohort (PMC13604241)
     Percutaneous PE thrombectomy and thrombolysis: technical tips
       (PMC5986568)
   ------------------------------------------------------------------ */

(function (global) {
  'use strict';

  var PHASES = [
    { id: 'workup',  name: 'Workup' },
    { id: 'access',  name: 'Access' },
    { id: 'assess',  name: 'Pressures & angiography' },
    { id: 'treat',   name: 'Treat' },
    { id: 'after',   name: 'After' }
  ];

  var STEPS = [
    /* ---------------------------------------------------------- 1 */
    {
      phase: 'workup',
      title: 'Stratify the risk',
      view: { run: 'pe_main', lao: 0, cra: 0 },
      variant: 1,
      lede: 'The treatment follows the risk category, not the size of the clot on the CT.',
      body: [
        'High-risk pulmonary embolism is the patient with haemodynamic instability. Intermediate-high risk is a normotensive patient with both right ventricular dysfunction on imaging and a raised troponin; intermediate-low has one or neither; low risk has none. Everyone is anticoagulated. Systemic thrombolysis is the standard for high-risk disease without a contraindication.',
        'Catheter-directed therapy is aimed at the patients in between: high-risk patients who cannot have or have failed systemic lysis, and intermediate-high-risk patients who deteriorate on anticoagulation. Most intermediate-high-risk patients start with anticoagulation and close monitoring. A pulmonary embolism response team makes this decision together.'
      ],
      specs: [
        ['High risk', 'Haemodynamic instability'],
        ['Intermediate-high', 'RV dysfunction on imaging and raised troponin, normotensive'],
        ['Catheter therapy for', 'High risk with lysis contraindicated or failed · intermediate-high risk that deteriorates'],
        ['Everyone', 'Anticoagulation'],
        ['Decided by', 'A pulmonary embolism response team']
      ],
      pearl: 'The size of the clot on the CT is not the indication. The right ventricle and the haemodynamics are.',
      pitfall: 'Taking a stable intermediate-low-risk patient to the lab because the CT looks dramatic.'
    },

    /* ---------------------------------------------------------- 2 */
    {
      phase: 'workup',
      title: 'Lysis or no lysis',
      view: { run: 'pe_main', lao: 0, cra: 0 },
      variant: 1,
      lede: 'The bleeding risk decides between thrombolysis through a catheter and pulling the clot out.',
      body: [
        'Catheter-directed thrombolysis delivers a small fraction of the systemic dose straight into the clot. It still carries bleeding risk, and the usual contraindications to thrombolysis apply: recent intracranial haemorrhage or stroke, active bleeding, and recent major surgery or trauma among them.',
        'Mechanical thrombectomy removes clot without a lytic, which makes it the route when lysis is contraindicated, and it unloads the right ventricle on the table. In a meta-analysis of more than twenty thousand patients the two approaches did not differ in mortality or major bleeding; the randomised PEERLESS trial favoured thrombectomy over catheter-directed lysis on a hierarchical composite, without a difference in mortality or major bleeding.'
      ],
      specs: [
        ['Catheter lysis', 'Low-dose alteplase into the clot · lytic contraindications still apply'],
        ['Thrombectomy', 'No lytic · immediate debulking · large-bore venous access'],
        ['Head to head', 'No difference in mortality or major bleeding in pooled data'],
        ['PEERLESS', 'Favoured thrombectomy on a composite endpoint']
      ],
      pearl: 'Decide the device before you puncture. Thrombectomy needs a large-bore sheath; catheter lysis does not.',
      pitfall: 'Choosing lysis in a patient with a contraindication because the catheter dose is small. Small is not zero.'
    },

    /* ---------------------------------------------------------- 3 */
    {
      phase: 'access',
      title: 'Venous access',
      view: { run: 'pe_main', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Ultrasound-guided, usually the common femoral vein, sized for the device.',
      body: [
        'The common femoral vein is the usual route; the internal jugular is the alternative, and is preferred when the iliac veins or cava are full of clot, because a catheter dragged through residual deep vein thrombosis can send more of it to the lungs. Puncture under ultrasound, once, and in the vein you mean to use.',
        'Lysis catheters go through ordinary sheaths, one per side when both lungs are treated. Aspiration thrombectomy needs a large-bore sheath, and a closure plan for it.'
      ],
      specs: [
        ['Route', 'Common femoral vein · internal jugular if the iliac veins or cava are thrombosed'],
        ['Guidance', 'Ultrasound, single wall'],
        ['Sheath', 'Standard for lysis catheters · large bore for thrombectomy'],
        ['Check', 'Iliac veins and cava for thrombus before going up through them']
      ],
      pearl: 'If the patient is anticoagulated or about to be lysed, a clean single-wall venous puncture is worth the extra minute.',
      pitfall: 'Pushing a large-bore sheath up through an iliac vein full of thrombus.'
    },

    /* ---------------------------------------------------------- 4 */
    {
      phase: 'access',
      title: 'Cross the right heart',
      view: { run: 'pe_main', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Right atrium, tricuspid valve, right ventricular outflow, main pulmonary artery.',
      body: [
        'A balloon-tipped or pigtail catheter is steered from the right atrium across the tricuspid valve and up the right ventricular outflow tract into the main pulmonary artery. A balloon-tipped catheter floats with the flow and is less likely to pass through the chordae; a pigtail needs a wire and more care.',
        'Expect ectopy as the catheter crosses the right ventricle, and keep the crossing short in a patient whose right ventricle is already failing.'
      ],
      specs: [
        ['Route', 'RA → tricuspid valve → RV outflow → main pulmonary artery'],
        ['Catheter', 'Balloon-tipped flotation, or pigtail over a wire'],
        ['Watch for', 'Ventricular ectopy · passage through the chordae']
      ],
      pearl: 'A catheter that will not follow the outflow tract often goes once the balloon is inflated and the patient takes a breath.',
      pitfall: 'Torquing a stiff catheter round a dilated, failing right ventricle.'
    },

    /* ---------------------------------------------------------- 5 */
    {
      phase: 'assess',
      title: 'Measure the pressures',
      view: { run: 'pe_main', lao: 0, cra: 0 },
      variant: 1,
      lede: 'The baseline that the endpoint is measured against.',
      body: [
        'Record pulmonary artery systolic, diastolic and mean pressures, and the right ventricular pressure on the way through. The fall in mean pulmonary artery pressure is the most direct on-table measure that treatment is working.',
        'In series of catheter-directed lysis, mean pulmonary artery pressure has fallen by roughly a fifth to a quarter at 48 hours.'
      ],
      specs: [
        ['Record', 'PA systolic, diastolic and mean · RV pressure'],
        ['Endpoint', 'Fall in mean PA pressure'],
        ['Reported after lysis', 'Mean PA pressure about 19–25% lower at 48 hours']
      ],
      pearl: 'Write the numbers down before anything is injected or deployed. They are the comparison for everything after.',
      pitfall: 'Measuring only after the angiogram, when contrast load and agitation have already changed them.'
    },

    /* ---------------------------------------------------------- 6 */
    {
      phase: 'assess',
      title: 'The pulmonary angiogram',
      view: { run: 'pe_main', lao: 0, cra: 0 },
      variant: 1,
      lede: 'Filling defects and cut-offs. The CT has already made the diagnosis; this is for targeting.',
      body: [
        'Acute clot shows as a filling defect with contrast flowing round it, or as an abrupt cut-off with the territory beyond it unfilled. A saddle embolus straddles the bifurcation into both pulmonary arteries. Switch through the clot patterns in the picker and watch which lobes stop filling.',
        'Play the run rather than reading the filled image. After the arteries the lung blushes in the capillary phase, and the territory beyond an occluding clot stays dark: a wedge-shaped perfusion defect that is often easier to see than the cut-off itself.',
        'The diagnosis was made on the CT pulmonary angiogram, so the catheter angiogram only has to show where to put the device. Keep the contrast and the run count down in a patient whose right ventricle is failing; selective runs of each side are often enough.'
      ],
      specs: [
        ['Filling defect', 'Clot with a rim of contrast around it'],
        ['Cut-off', 'Abrupt end to a branch, territory beyond unfilled'],
        ['Perfusion defect', 'The capillary blush missing beyond the clot'],
        ['Runs', 'Main pulmonary, or selective right and left'],
        ['Contrast', 'As little as targeting needs'],
        ['This patient', 'Saddle embolus astride the bifurcation and down the right pulmonary artery, contrast running round it · left pulmonary artery occluded from its origin, left lung unperfused · collapsed left upper lobe, heart and mediastinum shifted left'],
        ['This case', 'The right pulmonary arteries, the clot, the bones, lung lobes and airway are a real patient\u2019s, from a CT pulmonary angiogram. The left arteries were not opacified, so they are the right ones mirrored into this patient\u2019s left chest; branches finer than the CT resolved are extrapolated']
      ],
      pearl: 'Compare the lower lobes side by side. A lobe that is simply missing is easier to overlook than a defect.',
      pitfall: 'A large-volume, high-rate main pulmonary injection into a failing right ventricle.'
    },

    /* ---------------------------------------------------------- 7 */
    {
      phase: 'treat',
      title: 'Catheter-directed thrombolysis',
      view: { run: 'pe_right', lao: 0, cra: 0 },
      variant: 2,
      lede: 'An infusion catheter through the clot in each affected lobe, and a low-dose infusion.',
      body: [
        'Place a multi-side-hole infusion catheter so its infusing segment lies within the clot, in the main or lobar artery; with bilateral disease, one catheter per side. Alteplase is the usual agent, infused at roughly 0.5 to 1 mg per hour per catheter. Regimens differ: one trial gave 1 mg per hour per catheter for five hours and then 0.5 mg per hour for ten, and the OPTALYSE trial compared totals of 8 to 24 mg over 2 to 6 hours without finding a dose-dependent effect.',
        'The patient is monitored in a high-dependency setting during the infusion, and the catheters come out once the infusion and any repeat measurement are complete.'
      ],
      specs: [
        ['Catheter', 'Multi-side-hole infusion catheter within the clot · one per side if bilateral'],
        ['Agent', 'Alteplase'],
        ['Rate', 'About 0.5–1 mg/h per catheter'],
        ['Totals studied', 'OPTALYSE: 8–24 mg over 2–6 h, no dose-dependent effect'],
        ['Monitor', 'High-dependency care for the infusion']
      ],
      pearl: 'Put the infusing length through the clot, not in front of it. Lytic delivered upstream of a cut-off simply washes into the open lobes.',
      pitfall: 'Leaving the infusion running long after the haemodynamics have settled. Longer infusions have not clearly added benefit.'
    },

    /* ---------------------------------------------------------- 8 */
    {
      phase: 'treat',
      title: 'Mechanical thrombectomy',
      view: { run: 'pe_main', lao: 0, cra: 0 },
      variant: 3,
      lede: 'A large-bore catheter into the clot, and the clot out of the patient.',
      body: [
        'Advance the thrombectomy catheter over a wire into the largest burden of clot, usually the main or lobar artery, and aspirate. The aim is to debulk enough to unload the right ventricle, not to clean every segmental branch; remeasure the pressures as you go.',
        'It is the option when lysis is contraindicated, and it can be combined with a short lytic infusion afterwards when clot remains and the bleeding risk allows. Blood loss through the aspiration system is the thing to keep an eye on in a small or anaemic patient.'
      ],
      specs: [
        ['Target', 'Main or lobar clot · debulk, not every segment'],
        ['Track', 'Pressures during the procedure'],
        ['Watch', 'Blood loss through the aspiration system'],
        ['When', 'Lysis contraindicated · immediate unloading needed']
      ],
      pearl: 'Watch the pressure trace, not just the angiogram. A falling mean PA pressure is the sign you have done enough.',
      pitfall: 'Chasing segmental clot with a large-bore catheter after the central burden is gone.'
    },

    /* ---------------------------------------------------------- 9 */
    {
      phase: 'after',
      title: 'Completion',
      view: { run: 'pe_main', lao: 0, cra: 0 },
      variant: 4,
      lede: 'Pressures again, a completion run, and anticoagulation.',
      body: [
        'Repeat the pressure measurement and a completion angiogram: the central defects gone and the lobes that were cut off filling again. Then the anticoagulation continues; the procedure treats the acute right ventricular strain, not the disease.',
        'Follow the patient up, including for persisting breathlessness months later, which raises the question of chronic thromboembolic disease.'
      ],
      specs: [
        ['Confirm', 'Lower mean PA pressure · cut-off lobes refilling and blushing again'],
        ['Then', 'Ongoing anticoagulation'],
        ['Follow up', 'Persisting breathlessness: consider chronic thromboembolic disease']
      ],
      pitfall: 'Treating a good completion angiogram as the end of the episode.'
    },

    /* ---------------------------------------------------------- 10 */
    {
      phase: 'after',
      title: 'Complications and the evidence',
      view: { run: 'pe_main', lao: 0, cra: 0 },
      variant: 2,
      lede: 'Consistent short-term haemodynamic gains; a mortality benefit not yet shown.',
      body: [
        'The complications are bleeding, at the access site and elsewhere with lysis; arrhythmia while crossing the right heart; and, rarely, pulmonary artery injury. Large-bore access adds its own vascular and blood-loss risks.',
        'The evidence is still settling. Catheter-directed therapy improves short-term haemodynamics and right ventricular measures consistently, but a reduction in mortality has not been established. HI-PEITHO reported fewer PE-related deaths, decompensations or recurrences with catheter therapy plus anticoagulation than with anticoagulation alone, while CANARY found no difference in RV/LV ratio at three months. Current guidance keeps catheter therapy mainly for the patients who deteriorate.'
      ],
      specs: [
        ['Complications', 'Bleeding · arrhythmia · access complications · rarely PA injury'],
        ['Shown', 'Short-term haemodynamic and RV improvement'],
        ['Not shown', 'A clear mortality benefit'],
        ['Trials', 'HI-PEITHO favoured catheter therapy · CANARY no RV/LV difference at 3 months']
      ],
      pitfall: 'Quoting a mortality benefit to the patient that the trials have not yet shown.'
    }
  ];

  STEPS.forEach(function (s, i) { s.n = i + 1; });

  global.PESteps = { PHASES: PHASES, STEPS: STEPS };
})(window);
