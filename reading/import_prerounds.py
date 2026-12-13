"""Build reading/data/seminal.json from the Prerounds project (../specialty-newsletter).

The IR seminal list was curated and checked there: every paper matched against OpenAlex or
PubMed, every digest generated from the PubMed abstract by Claude and number-checked (every
number in a digest appears in the abstract). This copies the IR part, in the core order, with
the saved digest and the "What came after" papers, so this repo has no dependency on that one.

Run again after the Prerounds IR list or its digests change:

    python3 reading/import_prerounds.py ../specialty-newsletter
"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "data" / "seminal.json"

# Our topic for each Prerounds tag, in the order topics appear on the page.
TOPICS = {
    "Liver cancer": ["HCC chemoembolization", "HCC TACE", "HCC staging", "HCC ablation", "HCC Y-90",
                     "HCC Y-90 vs TACE", "Y-90 radioembolization"],
    "Portal hypertension": ["TIPS", "TIPS ascites", "portal hypertension"],
    "Aorta and arteries": ["EVAR", "ruptured AAA", "PAD lesion classification", "CLI revascularization",
                           "CLTI revascularization", "drug-coated balloons", "paclitaxel safety"],
    "Veins and PE": ["PE thrombolysis", "PE management", "catheter-directed PE therapy", "DVT thrombolysis",
                     "IVC filters"],
    "Neuro": ["stroke thrombectomy", "late window stroke", "aneurysm coiling"],
    "Embolization": ["uterine fibroid embolization", "fibroid embolization", "prostate artery embolization"],
    "Procedures": ["cholecystostomy", "vertebral augmentation"],
    "Foundations": ["periprocedural anticoagulation"],
    "First descriptions": [],  # every technique paper: where each procedure started
}
TOPIC_OF = {tag: topic for topic, tags in TOPICS.items() for tag in tags}


def main(src: Path) -> None:
    proto = json.loads((src / "prototype" / "data" / "ir.json").read_text())
    adds = json.loads((src / "pipeline" / "data" / "core-additions" / "ir.json").read_text())
    digests = json.loads((src / "pipeline" / "data" / "core-digests.json").read_text())
    follow = json.loads((src / "pipeline" / "data" / "core-followups.json").read_text())["followups"]

    papers, seen = [], set()
    for section, items in (("seminal", proto["seminal"]), ("technique", proto["techniques"]),
                           ("seminal", adds["seminal"]), ("technique", adds["techniques"])):
        for p in items:
            pid = p.get("pmid") or p.get("doi")
            if not pid or pid in seen:
                continue
            seen.add(pid)
            if section == "seminal" and p["tag"] not in TOPIC_OF:
                raise SystemExit(f"No topic for tag {p['tag']!r}: add it to TOPICS")
            d = digests["digests"].get(p.get("pmid") or "")
            papers.append({
                "pmid": p.get("pmid"), "doi": p.get("doi"), "title": p["title"], "journal": p["journal"],
                "year": p["year"], "kind": p.get("kind") or ("Technique" if section == "technique" else ""),
                "section": section, "tag": p["tag"],
                "topic": "First descriptions" if section == "technique" else TOPIC_OF[p["tag"]],
                "why": p["why"], "verified": p.get("verified"),
                "digest": d["digest"] if d and d.get("status") == "ok" else None,
                "after": [{k: f[k] for k in ("title", "journal", "year", "pmid", "doi") if f.get(k)}
                          for f in (follow.get(p.get("pmid") or "", {}).get("items") or [])],
            })
    out = {
        "source": "Prerounds IR core list (specialty-newsletter), imported by reading/import_prerounds.py",
        "digest_model": digests["model"], "digest_prompt": digests["prompt_version"],
        "topics": list(TOPICS), "papers": papers,
    }
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(papers)} papers ({sum(1 for p in papers if p['digest'])} with digests) -> {OUT}")


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else HERE.parent.parent / "specialty-newsletter").resolve())
