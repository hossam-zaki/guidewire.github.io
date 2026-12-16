"""Short structured digests of new IR papers, written by Claude from the PubMed abstract only.

The digest fields and number check match the seminal digests imported from Prerounds (digest-v3):
every number in a digest must appear in the paper's title, journal, year or abstract. digest-v4 adds
four labels for the newsletter: a short headline (the subject line of an issue it leads), whether
the paper is about IR practice (papers from outside the IR journals are kept only if so), its
area, and the guidewIRe procedure guide it relates to, if any. A digest that
fails the check is retried once, telling the model which numbers were wrong, then dropped; the
paper then goes out as title, journal and link only. Papers without an abstract are not sent to
Claude at all.
"""
import json
import re

MODEL = "claude-haiku-5-5"
PROMPT_VERSION = "digest-v4"
PRICE_PER_MTOK = (0.10, 0.50)  # Haiku 5.5 input, output (USD), prompts up to 100K tokens

FIELDS = ["question", "design", "patients", "primary", "secondary", "caveats", "takeaway"]
CHECKED = FIELDS + ["headline"]  # text fields whose numbers must appear in the source

# Areas of IR, used to tag papers and to keep one area from filling an issue.
AREAS = ["Interventional oncology", "Portal hypertension and GI", "Arterial and aortic", "Venous and PE",
         "Neurointervention", "Embolization", "Drainage, biopsy and access", "Practice and safety"]

SYSTEM = (
    "You write short structured digests of medical papers for a weekly reading newsletter for trainees. "
    "Use only facts stated in the source text. Do not add numbers, results, names or later studies that "
    "are not in the source. If the source does not state something, return an empty string for that field. "
    "Plain sentences, no markdown, no em dashes, no hype. Each field is one or two short sentences. "
    "Caveats: only limitations the source itself states; if it states none, return an empty string. "
    "Never write that the source does not state something. "
    "Takeaway: one sentence of at most 25 words that a trainee should remember. "
    "Readers range from medical students to attendings: spell out each abbreviation the first time it "
    "appears in the digest. "
    "Also label the paper. headline: at most 9 words naming what was studied, not the result, in sentence "
    "case. ir_relevant: true if the paper is about interventional radiology practice, meaning image-guided "
    "percutaneous or endovascular procedures (including neurointervention and vascular intervention) or "
    "decisions about them; false if procedures are only mentioned in passing or it is mainly cardiac, "
    "surgical, drug or laboratory research. Structural heart and coronary procedures (valve replacement, "
    "left atrial appendage closure, coronary intervention) and open surgery are not IR. area: the one that "
    "fits best. guide: the id of the listed guidewIRe procedure guide that covers the same procedure (any "
    "device or variant of it), or an empty string if none does."
)

LABELS = ["headline", "ir_relevant", "area", "guide"]


def schema(guides: dict | None = None) -> dict:
    """The digest fields plus the labels. guides: {id: name} of guidewIRe procedure guides."""
    props = {f: {"type": "string"} for f in FIELDS}
    props.update(headline={"type": "string"}, ir_relevant={"type": "boolean"},
                 area={"type": "string", "enum": AREAS},
                 guide={"type": "string", "enum": [""] + sorted(guides or {})})
    return {"type": "object", "properties": props, "required": FIELDS + LABELS, "additionalProperties": False}


SCHEMA = schema()


def request_params(paper: dict, bad_numbers=None, guides: dict | None = None) -> dict:
    listed = "\n".join(f"{gid}: {name}" for gid, name in sorted((guides or {}).items())) or "(none)"
    user = (f"Title: {paper.get('title')}\nJournal: {paper.get('journal')} {paper.get('year') or ''}\n\n"
            f"Source text:\n{paper.get('abstract', '').strip()}\n\n"
            "Fill each field: question, design, patients, primary (main result), secondary (other results), "
            "caveats (limits the source itself states, else empty), takeaway (at most 25 words), and the labels "
            "headline, ir_relevant, area and guide.\n\nguidewIRe procedure guides (id: name):\n" + listed)
    if bad_numbers:
        user += ("\n\nA previous digest of this paper used numbers that do not appear in the source text: "
                 + ", ".join(bad_numbers) + ". Do not calculate, round or convert numbers. Use only numbers "
                 "written in the title or source text, exactly as written, or describe the result in words.")
    return {
        "model": MODEL,
        "max_tokens": 2000,
        "thinking": {"type": "disabled"},  # plain extraction; Haiku 5.5 allows this at its default effort
        "system": SYSTEM,
        "messages": [{"role": "user", "content": user}],
        "output_config": {"format": {"type": "json_schema", "schema": schema(guides)}},
    }


# ---------------------------------------------------------------- number check

_NUM = re.compile(r"\d*\.\d+|\d+")
_GROUP_SEP = re.compile(r"(?<=\d)[,    ](?=\d{3}(?!\d))")  # 17 187 / 17,187 -> 17187
_WORDS = {w: str(i) for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen "
    "sixteen seventeen eighteen nineteen twenty".split())}
_WORDS.update({"thirty": "30", "forty": "40", "fifty": "50", "sixty": "60", "seventy": "70",
               "eighty": "80", "ninety": "90", "hundred": "100"})
_WORD_RE = re.compile(r"\b(" + "|".join(_WORDS) + r")\b", re.I)


def _canon(n: str) -> str:
    if "." in n:
        n = n.rstrip("0").rstrip(".")
    whole, dot, frac = n.partition(".")
    return (whole.lstrip("0") or "0") + dot + frac


def numbers(text: str, words: bool = False) -> set:
    t = (text or "").replace("·", ".")  # Lancet-style middle-dot decimals
    t = _GROUP_SEP.sub("", t)
    found = {_canon(n) for n in _NUM.findall(t)}
    if words:
        found |= {_WORDS[w.lower()] for w in _WORD_RE.findall(t)}
    return found


def check_source(paper: dict) -> str:
    return "\n".join(str(x) for x in (paper.get("title"), paper.get("journal"), paper.get("year"),
                                      paper.get("date"), paper.get("abstract")) if x)


def check_numbers(digest: dict, source: str) -> list:
    """Numbers in the digest that do not appear in the source."""
    src = numbers(source, words=True)
    found = set()
    for f in CHECKED:
        found |= numbers(digest.get(f, ""))
    return sorted(found - src, key=lambda n: (len(n), n))


# ---------------------------------------------------------------- calling Claude

class Claude:
    """One Messages API call per paper. Needs ANTHROPIC_API_KEY (pip install anthropic)."""

    def __init__(self):
        import anthropic
        self.client = anthropic.Anthropic()
        self.usage = {"input_tokens": 0, "output_tokens": 0}

    def complete(self, params: dict):
        """The model's JSON text, or None when the call fails or is cut off."""
        import anthropic
        try:
            msg = self.client.messages.create(**params)
        except (anthropic.APIConnectionError, anthropic.APIStatusError) as e:
            print(f"  Claude error: {type(e).__name__}: {str(e)[:200]}")
            return None
        self.usage["input_tokens"] += msg.usage.input_tokens or 0
        self.usage["output_tokens"] += msg.usage.output_tokens or 0
        if msg.stop_reason in ("refusal", "max_tokens"):
            return None
        return next((b.text for b in msg.content if b.type == "text"), None)

    def cost_usd(self) -> float:
        return (self.usage["input_tokens"] * PRICE_PER_MTOK[0] + self.usage["output_tokens"] * PRICE_PER_MTOK[1]) / 1e6


def summarize(paper: dict, client, guides: dict | None = None) -> tuple:
    """(digest or None, status). Status: ok, failed_check, no_source or error. The digest holds the
    FIELDS plus headline, ir_relevant, area and guide."""
    if not (paper.get("abstract") or "").strip():
        return None, "no_source"
    bad = None
    for _ in range(2):
        text = client.complete(request_params(paper, bad, guides))
        if text is None:
            return None, "error"
        try:
            dg = json.loads(text)
        except ValueError:
            bad = None
            continue
        if not isinstance(dg, dict):
            continue
        bad = check_numbers(dg, check_source(paper))
        if not bad:
            out = {f: (dg.get(f) or "").strip() for f in FIELDS}
            out["headline"] = (dg.get("headline") or "").strip().rstrip(".")
            out["ir_relevant"] = dg.get("ir_relevant") is True
            out["area"] = dg.get("area") if dg.get("area") in AREAS else ""
            out["guide"] = dg.get("guide") if dg.get("guide") in (guides or {}) else ""
            return out, "ok"
    return None, "failed_check"
