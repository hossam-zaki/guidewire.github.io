"""The site picks the same icon for each guide as the app.

Run: python3 tests/test_icons.py

Expected files follow the app's ProcedureIcons.pathFor (lib/constants/
procedure_icons.dart), whose tables sync_from_app.py copies to
assets/icons/icons.json.
"""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402

# (guide name, iconName in Firestore, icon file the app shows)
GUIDES = [
    ("Acute Deep Venous Thrombosis", "DVT", "DVT.svg"),
    ("Adrenal Vein Sampling", "Adrenal_Vein", "Adrenal_Vein.svg"),
    ("Aortoiliac Disease", "PAD", "PAD.svg"),
    ("Biliary Drainage", "Biliary_Drain", "Biliary_Drain.svg"),
    ("Dialysis Interventions", "Dialysis", "Dialysis_Interventions.svg"),
    ("Gastrostomy Tube Placement", "G_Tube", "Stomach_Gastrostomy.svg"),
    ("Percutaneous Transesophageal Gastrostomy", "G_Tube", "Stomach_Gastrostomy.svg"),
    ("Genicular Artery Embolization", "GAE", "GAE.svg"),
    ("Hemorrhoid Artery Embolization", "GI_System", "HAE.svg"),
    ("Splenic Artery Embolization", "GI_System", "GI_System.svg"),
    ("Inferior Vena Cava (IVC) Filter Placement", "IVC_Filter", "IVC_Filter.svg"),
    ("Inferior Vena Cava (IVC) Filter Removal", "IVC_Filter", "IVC_Filter.svg"),
    ("Kidney Biopsy", "Kidney_Biopsy", "Kidney_Biopsy.svg"),
    ("Liver Ablation", "Liver_Ablation", "Liver_Ablation.svg"),
    ("PE Catheter-Directed Thrombolysis", "PE", "PE_Thrombolysis.svg"),
    ("PE Systemic Thrombolysis", "PE", "PE_Thrombolysis.svg"),
    ("PE Thrombectomy: Inari FlowTriever", "PE", "PE_Thrombectomy.svg"),
    ("PE Thrombectomy: Penumbra Indigo", "PE", "PE_Thrombectomy.svg"),
    ("Paracentesis", "Paracentesis", "Paracentesis.svg"),
    ("Peripheral Arterial Disease", "PAD", "PAD.svg"),
    ("Prostate Artery Embolization", "PAE", "PAE.svg"),
    ("Transarterial Chemoembolization", "TACE_TARE", "TACE_TARE.svg"),
    ("Uterine Artery Embolization", "UAE", "UAE.svg"),
]


class IconChoice(unittest.TestCase):
    def test_every_guide_gets_the_apps_icon(self):
        for name, icon, want in GUIDES:
            with self.subTest(name=name):
                self.assertEqual(build.icon_file({"name": name, "iconName": icon}), want)

    def test_other_spellings_seen_in_firestore(self):
        for icon, want in [("hae", "HAE.svg"), ("liver_ablation", "Liver_Ablation.svg"),
                           ("kidney_biopsy", "Kidney_Biopsy.svg"), ("dialysis", "Dialysis_Interventions.svg"),
                           ("IVC_filter", "IVC_Filter.svg"), ("IVC", "IVC_Filter.svg"),
                           ("TACE", "TACE_TARE.svg"), ("Aortoiliac", "PAD.svg"),
                           ("splenic_embolization", "GI_System.svg"), ("paracentesis", "Paracentesis.svg")]:
            with self.subTest(icon=icon):
                self.assertEqual(build.icon_file({"name": "", "iconName": icon}), want)

    def test_unknown_icon_falls_back(self):
        self.assertIsNone(build.icon_file({"name": "Something new", "iconName": "medical_services"}))
        self.assertIsNone(build.icon_file({"name": "Something new", "iconName": ""}))
        self.assertIn("/assets/medkit.svg", build.icon_tile({"name": "x", "iconName": ""}, "#fff"))

    def test_icon_files_exist_and_carry_the_tint(self):
        for fname in build._icon_tables()["icons"].values():
            with self.subTest(fname=fname):
                svg = (build.ICONS_DIR / fname).read_text(encoding="utf-8")
                self.assertIn('filter="url(#gw-tint)"', svg)


if __name__ == "__main__":
    unittest.main(verbosity=1)
