"""Add papers to the seminal list, reading/data/seminal.json.

    python -m reading.add_seminal            # adds the papers in ADD that aren't on the list (needs ANTHROPIC_API_KEY)
    python -m reading.add_seminal --after    # refetches "What came after" for every paper added here

The papers are chosen by hand in ADD below: a PMID, a short tag, the topic it belongs to and, where
PubMed doesn't index the study type yet, the type. Everything else comes from a source, never from
memory: title, journal, year and DOI from PubMed; the summary and the "why it matters" line from the
abstract, written by Claude and number-checked like every other summary (a line that names a number
the abstract doesn't is retried once, then dropped); "What came after" from OpenAlex, the two most
cited later papers that cite it. Each paper is marked review: "pending" until an IR attending has
read it; the page and email don't show that mark.

Papers already on the list are left as they are; to rebuild one, delete it from the file first.
"""
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

from . import digests, pubmed

HERE = Path(__file__).resolve().parent
LIST = HERE / "data" / "seminal.json"

ADD = [
    # pmid, tag, topic, kind (None: from PubMed)
    ("26898852", "stroke thrombectomy, pooled trials", "Neuro", "Meta-analysis"),
    ("36762865", "large-core stroke thrombectomy", "Neuro", "RCT"),
    ("20505173", "carotid stenting", "Neuro", "RCT"),
    ("33166497", "Y-90 personalized dosimetry", "Liver cancer", "RCT"),
    ("39798579", "TACE with immunotherapy", "Liver cancer", "RCT"),
    ("29503247", "microwave vs radiofrequency ablation", "Liver cancer", "RCT"),
    ("39848272", "ablation vs resection, colorectal metastases", "Liver cancer", "RCT"),
    ("39470698", "PE mechanical thrombectomy", "Veins and PE", "RCT"),
    ("25251616", "varicose vein treatments", "Veins and PE", "RCT"),
    ("23171095", "EVAR long-term", "Aorta and arteries", "RCT"),
    ("32813949", "dialysis fistula drug-coated balloons", "Procedures", "RCT"),
]

WHY_SYSTEM = (
    "You write one line for a reading list of papers every interventional radiologist should know. "
    "Use only facts stated in the source text. Do not add numbers, results, names, dates or later studies "
    "that are not in the source, and do not say how the paper changed practice or guidelines. "
    "Plain words, no markdown, no em dashes, no hype."
)
WHY_SCHEMA = {"type": "object", "properties": {"why": {"type": "string"}}, "required": ["why"], "additionalProperties": False}


def why_line(paper: dict, client) -> str:
    """One or two sentences on what the paper tested and found, from the abstract, number-checked."""
    bad = None
    for _ in range(2):
        user = (f"Title: {paper['title']}\nJournal: {paper['journal']} {paper['year']}\n\nSource text:\n{paper['abstract']}\n\n"
                "why: at most 35 words saying what question this paper answered for interventional radiology and what it "
                "found, so a trainee knows why it is worth reading.")
        if bad:
            user += "\n\nA previous answer used numbers not in the source: " + ", ".join(bad) + ". Use only numbers written in the source."
        text = client.complete({"model": digests.MODEL, "max_tokens": 400, "thinking": {"type": "disabled"},
                                "system": WHY_SYSTEM, "messages": [{"role": "user", "content": user}],
                                "output_config": {"format": {"type": "json_schema", "schema": WHY_SCHEMA}}})
        if text is None:
            return ""
        why = (json.loads(text).get("why") or "").strip()
        bad = digests.check_numbers({"primary": why},
                                    digests.check_source(paper))
        if not bad:
            return why
    return ""


def openalex_after(doi: str, year: int) -> list:
    """The two most-cited later papers citing this one, from OpenAlex."""
    if not doi:
        return []
    get = lambda url: json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "guidewire-reading/1.0"}), timeout=60))
    try:
        work = get("https://api.openalex.org/works/doi:" + urllib.parse.quote(doi))
        wid = work["id"].rsplit("/", 1)[-1]
        res = get(f"https://api.openalex.org/works?filter=cites:{wid},type:article&sort=cited_by_count:desc&per-page=15")["results"]
    except Exception as err:
        print(f"  OpenAlex: {err}")
        return []
    out, seen = [], set()
    for w in res:
        title = (w.get("title") or w.get("display_name") or "").strip()
        key = title.lower()[:60]
        if not title or key in seen or re.search(r"statistics|update: a report|global burden", title, re.I):
            continue  # yearly statistics reports cite everything; the same guideline is often listed twice
        seen.add(key)
        if len(out) == 2:
            break
        ids = w.get("ids") or {}
        a = {"title": w.get("title") or w.get("display_name"), "journal": ((w.get("primary_location") or {}).get("source") or {}).get("display_name"),
             "year": w.get("publication_year"),
             "pmid": (ids.get("pmid") or "").rsplit("/", 1)[-1] or None, "doi": (w.get("doi") or "").replace("https://doi.org/", "") or None}
        out.append({k: v for k, v in a.items() if v})
    return out


def main() -> None:
    data = json.loads(LIST.read_text(encoding="utf-8"))
    on_list = {p.get("pmid") for p in data["papers"]}
    if "--after" in sys.argv:
        mine = {a[0] for a in ADD}
        for p in data["papers"]:
            if p.get("pmid") in mine:
                p["after"] = openalex_after(p.get("doi"), p.get("year"))
    todo = [a for a in ADD if a[0] not in on_list]
    records = {r["pmid"]: r for r in pubmed.efetch_articles([a[0] for a in todo])} if todo else {}
    client = digests.Claude() if todo else None
    for pmid, tag, topic, kind in todo:
        if topic not in data["topics"]:
            sys.exit(f"{pmid}: unknown topic {topic!r}; topics are {data['topics']}")
        r = records.get(pmid)
        if not r or not r["abstract"]:
            sys.exit(f"{pmid}: not found in PubMed or no abstract")
        p = {"pmid": pmid, "doi": r["doi"], "title": r["title"], "journal": r["abbr"] or r["journal"], "year": r["year"],
             "kind": kind or r["kind"], "section": "seminal", "tag": tag, "topic": topic, "verified": "pubmed",
             "review": "pending", "abstract": r["abstract"]}
        dg, status = digests.summarize(p, client)
        p["digest"] = {f: dg[f] for f in digests.FIELDS} if dg else None
        p["why"] = why_line(p, client) or (dg or {}).get("takeaway") or ""
        p["after"] = openalex_after(p["doi"], p["year"])
        del p["abstract"]
        print(f"{pmid} {status:12s} why={'ok' if p['why'] else '--'} after={len(p['after'])} | {p['title'][:70]}")
        data["papers"].append(p)
    LIST.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(todo)} added; the list has {len(data['papers'])} papers.")
    if client:
        print(f"Claude cost: ${client.cost_usd():.4f}")


if __name__ == "__main__":
    main()
