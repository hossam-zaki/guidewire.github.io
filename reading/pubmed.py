"""PubMed E-utilities: abstracts for known papers (efetch) and the weekly pull of new papers
(esearch + efetch). Standard library only.

NCBI allows 3 requests a second without an API key and 10 with one (env NCBI_API_KEY).
Only papers with a PMID can be fetched; the rest go out as title and link only.
"""
import datetime as dt
import os
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/"
EFETCH = EUTILS + "efetch.fcgi"
ESEARCH = EUTILS + "esearch.fcgi"
BATCH = 200

# Publication types that are never "new papers". Filtered in the query and again after fetching.
EXCLUDE_TYPES = ["Letter", "Comment", "Editorial", "Erratum", "Published Erratum", "News",
                 "Retraction of Publication", "Retracted Publication", "Expression of Concern", "Biography"]

MONTHS = {m: i for i, m in enumerate("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(), 1)}


def _text(el):
    return " ".join("".join(el.itertext()).split()) if el is not None else ""


def _abstract(art):
    parts = []
    for at in art.findall("MedlineCitation/Article/Abstract/AbstractText"):
        text = _text(at)
        if not text:
            continue
        label = at.get("Label")
        parts.append(f"{label}: {text}" if label else text)
    return "\n".join(parts)


def _date(el):
    """ISO date from a PubMed date element (Year/Month/Day, month as number or name)."""
    if el is None or not el.findtext("Year"):
        return None
    y = int(el.findtext("Year"))
    m = el.findtext("Month") or "1"
    m = int(m) if m.isdigit() else MONTHS.get(m[:3], 1)
    day = el.findtext("Day") or "1"
    try:
        return dt.date(y, m, int(day) if day.isdigit() else 1).isoformat()
    except ValueError:
        return None


def kind_from(pubtypes, title):
    """Study type from PubMed's publication types. New records often aren't indexed yet (only
    "Journal Article"), so fall back to the title for trials, meta-analyses and guidelines."""
    pt = set(pubtypes)
    if pt & {"Practice Guideline", "Guideline"}:
        return "Guideline"
    if pt & {"Meta-Analysis", "Systematic Review"}:
        return "Meta-analysis"
    if "Randomized Controlled Trial" in pt:
        return "RCT"
    if "Observational Study" in pt:
        return "Cohort"
    if "Review" in pt:
        return "Review"
    t = (title or "").lower()
    if re.search(r"meta-analy|systematic review", t):
        return "Meta-analysis"
    if re.search(r"randomi[sz]ed", t) and "trial" in t:
        return "RCT"
    if re.search(r"\bguideline", t):
        return "Guideline"
    if re.search(r"cohort|registry|retrospective|prospective", t):
        return "Cohort"
    return "Other"


def parse_articles(xml_text):
    """Every PubmedArticle in an efetch response as a dict: pmid, title, journal, date (the day it
    entered PubMed), year, doi, pubtypes, kind, abstract (empty string if none)."""
    out = []
    for art in ET.fromstring(xml_text).iter("PubmedArticle"):
        pmid = (art.findtext("MedlineCitation/PMID") or "").strip()
        a = art.find("MedlineCitation/Article")
        if not pmid or a is None:
            continue
        title = _text(a.find("ArticleTitle")).rstrip(".")
        pubtypes = [_text(p) for p in a.findall("PublicationTypeList/PublicationType")]
        doi = next((_text(x) for x in art.findall("PubmedData/ArticleIdList/ArticleId") if x.get("IdType") == "doi"), "") \
            or next((_text(x) for x in a.findall("ELocationID") if x.get("EIdType") == "doi"), "")
        entrez = next((_date(x) for x in art.findall("PubmedData/History/PubMedPubDate") if x.get("PubStatus") == "pubmed"), None)
        date = entrez or _date(a.find("ArticleDate")) or _date(a.find("Journal/JournalIssue/PubDate"))
        out.append({
            "pmid": pmid, "title": title, "journal": _text(a.find("Journal/Title")),
            "abbr": art.findtext("MedlineCitation/MedlineJournalInfo/MedlineTA") or "",
            "date": date, "year": int(date[:4]) if date else None, "doi": doi.lower() or None,
            "pubtypes": pubtypes, "kind": kind_from(pubtypes, title), "abstract": _abstract(art),
        })
    return out


def parse_efetch(xml_text):
    """Return {pmid: abstract} from an efetch XML response. Structured abstracts keep their labels."""
    return {a["pmid"]: a["abstract"] for a in parse_articles(xml_text) if a["abstract"]}


def _get(url, params, opener, api_key):
    q = dict(params, tool="guidewire-reading")
    if api_key:
        q["api_key"] = api_key
    req = urllib.request.Request(url, data=urllib.parse.urlencode(q).encode(),
                                 headers={"User-Agent": "guidewire-reading/1.0"})
    with opener(req, timeout=60) as r:
        body = r.read().decode("utf-8")
    time.sleep(0.11 if api_key else 0.34)
    return body


def efetch_articles(pmids, api_key=None, opener=urllib.request.urlopen):
    api_key = api_key or os.environ.get("NCBI_API_KEY")
    pmids = [p for p in dict.fromkeys(str(p) for p in pmids) if p.isdigit()]
    out = []
    for i in range(0, len(pmids), BATCH):
        out += parse_articles(_get(EFETCH, {"db": "pubmed", "id": ",".join(pmids[i:i + BATCH]), "retmode": "xml"},
                                   opener, api_key))
    return out


def fetch_abstracts(pmids, api_key=None, opener=urllib.request.urlopen):
    return {a["pmid"]: a["abstract"] for a in efetch_articles(pmids, api_key, opener) if a["abstract"]}


def journal_query(journals, start, end):
    """esearch term: the specialty's core journals, entered PubMed between start and end, no letters etc.
    journals: dicts with "issn" (matched by ISSN, the reliable way) or plain names (matched by [jour])."""
    terms = []
    for j in journals:
        if isinstance(j, dict) and j.get("issn"):
            terms += [f'"{i}"[is]' for i in j["issn"]]
        else:
            terms.append(f'"{j["name"] if isinstance(j, dict) else j}"[jour]')
    js = " OR ".join(terms)
    excl = " OR ".join(f'"{t}"[pt]' for t in EXCLUDE_TYPES)
    return f'({js}) AND ("{start.replace("-", "/")}"[edat] : "{end.replace("-", "/")}"[edat]) NOT ({excl})'


def search(term, api_key=None, opener=urllib.request.urlopen, retmax=500):
    api_key = api_key or os.environ.get("NCBI_API_KEY")
    xml = _get(ESEARCH, {"db": "pubmed", "term": term, "retmax": retmax}, opener, api_key)
    return [e.text for e in ET.fromstring(xml).iter("Id") if e.text]


def display_name(article, journals):
    """Our name for the article's journal (PubMed writes some as "Kidney international")."""
    for j in journals:
        if isinstance(j, dict):
            if j.get("abbr") and j["abbr"] == article.get("abbr"):
                return j["name"]
            if j["name"].lower() == article["journal"].lower():
                return j["name"]
        elif j.lower() == article["journal"].lower():
            return j
    return article["journal"]


def topic_query(journals, terms, start, end, exclude_title=()):
    """esearch term: papers in `journals` (by PubMed title abbreviation, [ta]) whose title or abstract
    names one of `terms`, entered PubMed between start and end, with an abstract, no letters, case
    reports etc. Used for IR papers published outside the IR journals."""
    js = " OR ".join(f'"{j["abbr"]}"[ta]' for j in journals)
    ts = " OR ".join(f"{t}[tiab]" if "*" in t else f'"{t}"[tiab]' for t in terms)
    excl = " OR ".join([f'"{t}"[pt]' for t in EXCLUDE_TYPES + ["Case Reports"]] + [f'"{t}"[ti]' for t in exclude_title])
    return (f'({js}) AND ({ts}) AND hasabstract AND ("{start.replace("-", "/")}"[edat] : '
            f'"{end.replace("-", "/")}"[edat]) NOT ({excl})')


def _pull(term, journals, start, end, api_key, opener, exclude=EXCLUDE_TYPES):
    pmids = search(term, api_key, opener)
    papers, skipped = [], {}
    for a in efetch_articles(pmids, api_key, opener):
        a["journal"] = display_name(a, journals)
        reason = None
        if set(a["pubtypes"]) & set(exclude):
            reason = "letter, comment or erratum"
        elif not a["date"] or not (start <= a["date"] <= end):
            reason = "outside dates"
        if reason:
            skipped[reason] = skipped.get(reason, 0) + 1
        else:
            papers.append(a)
    return papers, skipped


def pull_new(journals, start, end, api_key=None, opener=urllib.request.urlopen):
    """New papers from a specialty's core journals. Returns (papers, skipped {reason: count}).
    Papers with no abstract yet are returned too: some journals (Gut, JBJS) send the abstract to
    PubMed weeks later, and the weekly pull checks them again."""
    return _pull(journal_query(journals, start, end), journals, start, end, api_key, opener)


def pull_topic(journals, terms, start, end, exclude_title=(), api_key=None, opener=urllib.request.urlopen):
    """Papers on a topic (any of `terms`) from other journals. Returns (papers, skipped)."""
    return _pull(topic_query(journals, terms, start, end, exclude_title), journals, start, end, api_key, opener,
                 exclude=EXCLUDE_TYPES + ["Case Reports"])
