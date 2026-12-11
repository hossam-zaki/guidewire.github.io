"""Checks for the periprocedural guidance data (static/periprocedural.json).

Run: python3 tests/test_periprocedural.py

Every value shown on the page, SIR or CIRSE, must name the society table it came
from and be marked verified against the published paper. Guides must link to procedures that exist.
"""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402

DATA = json.loads((ROOT / "static" / "periprocedural.json").read_text(encoding="utf-8"))
RAW = (ROOT / "static" / "periprocedural.json").read_text(encoding="utf-8")
RISKS = {"low", "high", "unclassified"}
ROUTINE = {"yes", "no", "conditional", "no-consensus", "not-addressed"}


class Sources(unittest.TestCase):
    def test_sources_have_citation_and_doi(self):
        for key, s in DATA["sources"].items():
            with self.subTest(key=key):
                for f in ("short", "title", "cite", "doi"):
                    self.assertTrue(s.get(f), f)
                self.assertTrue(s["doi"].startswith("10."))

    def check_src(self, item, where):
        self.assertIn("src", item, where)
        self.assertIn(item["src"]["doc"], DATA["sources"], where)
        self.assertTrue(item["src"].get("loc"), where)

    def test_every_value_is_sourced_and_verified(self):
        for p in DATA["procedures"]:
            with self.subTest(proc=p["id"]):
                self.assertIn(p["bleeding"]["risk"], RISKS)
                self.check_src(p["bleeding"], p["id"])
                self.assertIs(p["bleeding"]["verified"], True)
                self.assertIn(p["antibiotics"]["routine"], ROUTINE)
                self.check_src(p["antibiotics"], p["id"])
                self.assertIs(p["antibiotics"]["verified"], True)
                self.assertTrue(p["antibiotics"]["summary"])
        for d in DATA["drugs"]:
            with self.subTest(drug=d["id"]):
                self.check_src(d, d["id"])
                self.assertIs(d["verified"], True)
                for lvl in ("low", "high"):
                    self.assertTrue(d[lvl]["hold"])
                    self.assertTrue(d[lvl]["restart"])
        for lvl in ("low", "high"):
            self.check_src(DATA["risk"][lvl], lvl)
        self.check_src(DATA["liver"], "liver")

    def test_cirse_values_sourced_and_verified(self):
        self.assertEqual(DATA["cirse"]["status"], "verified")
        self.assertIs(DATA["cirse"]["verified"], True)
        for p in DATA["procedures"]:
            with self.subTest(proc=p["id"]):
                c = p["cirse"]
                self.assertIn(c["risk"], RISKS)
                self.check_src(c, p["id"])
                self.assertEqual(c["src"]["doc"], "cirse2021")
                self.assertIs(c["verified"], True)
        for d in DATA["drugs"]:
            if "cirse" not in d:
                continue
            with self.subTest(drug=d["id"]):
                c = d["cirse"]
                self.check_src(c, d["id"])
                self.assertIs(c["verified"], True)
                for lvl in ("low", "high"):
                    self.assertTrue(c[lvl]["hold"])
                    self.assertTrue(c[lvl]["restart"])

    def test_cirse_spot_values(self):
        procs = {p["id"]: p["cirse"]["risk"] for p in DATA["procedures"]}
        drugs = {d["id"]: d.get("cirse") for d in DATA["drugs"]}
        for i in ("uae", "pae", "tace", "varicocele", "paracentesis", "tj-liver-bx"):
            self.assertEqual(procs[i], "low", i)
        for i in ("tips", "organ-bx", "lp", "gtube", "ablation-liver", "endograft"):
            self.assertEqual(procs[i], "high", i)
        self.assertEqual(procs["cdt"], "unclassified")
        self.assertIn("1.5", DATA["cirse"]["risk"]["high"]["inr"])
        self.assertIn("50", DATA["cirse"]["risk"]["high"]["platelets"])
        self.assertIn("20", DATA["cirse"]["risk"]["low"]["platelets"])
        self.assertIn("3-4 days", drugs["edoxaban"]["high"]["hold"])
        self.assertIn("48-72", drugs["apixaban"]["high"]["restart"])
        self.assertIn("5 days", drugs["warfarin"]["high"]["hold"])
        self.assertIsNone(drugs["clopidogrel"])  # CIRSE 2021 covers anticoagulants only


class Shape(unittest.TestCase):
    def test_ids_unique(self):
        for key in ("procedures", "drugs"):
            ids = [x["id"] for x in DATA[key]]
            self.assertEqual(len(ids), len(set(ids)), key)

    def test_guides_point_at_real_procedures(self):
        procs = {p["id"] for p in DATA["procedures"]}
        for name, ids in DATA["guides"].items():
            with self.subTest(guide=name):
                self.assertIn(name, build.CATEGORIES["byProcedure"])
                self.assertTrue(ids)
                for i in ids:
                    self.assertIn(i, procs)

    def test_no_em_dashes(self):
        self.assertNotIn("—", RAW)

    def test_spot_values_from_the_tables(self):
        procs = {p["id"]: p for p in DATA["procedures"]}
        drugs = {d["id"]: d for d in DATA["drugs"]}
        self.assertEqual(procs["paracentesis"]["bleeding"]["risk"], "low")
        self.assertEqual(procs["tips"]["bleeding"]["risk"], "high")
        self.assertEqual(procs["organ-bx"]["bleeding"]["risk"], "high")
        self.assertEqual(procs["ivcf-place"]["bleeding"]["risk"], "low")
        self.assertEqual(procs["uae"]["bleeding"]["risk"], "low")
        self.assertEqual(procs["pae"]["bleeding"]["risk"], "low")
        self.assertEqual(procs["avs"]["bleeding"]["risk"], "unclassified")
        self.assertEqual(procs["tips"]["antibiotics"]["routine"], "yes")
        self.assertEqual(procs["ivcf-place"]["antibiotics"]["routine"], "no")
        self.assertIn("1.5-1.8", DATA["risk"]["high"]["inr"])
        self.assertIn("50", DATA["risk"]["high"]["platelets"])
        self.assertIn("20", DATA["risk"]["low"]["platelets"])
        self.assertIn("5 days", drugs["clopidogrel"]["high"]["hold"])
        self.assertIn("7 days", drugs["prasugrel"]["high"]["hold"])
        self.assertIn("1.8", drugs["warfarin"]["high"]["hold"])
        self.assertEqual(drugs["apixaban"]["low"]["hold"], "Continue.")


class Pages(unittest.TestCase):
    def test_page_builds(self):
        page = build.build_periprocedural()
        self.assertIn('data-peri="/assets/periprocedural.json"', page)
        self.assertIn("periprocedural.js?v=", page)
        self.assertIn("doi.org/10.1016/j.jvir.2019.04.017", page)

    def test_guide_callout(self):
        html = build.peri_callout("Uterine Artery Embolization")
        self.assertIn("/guidelines/?p=uae", html)
        self.assertEqual(build.peri_callout("A guide with no mapping"), "")

    def test_nav_link(self):
        self.assertIn('href="/guidelines/"', build.site_header("/"))


if __name__ == "__main__":
    unittest.main()
