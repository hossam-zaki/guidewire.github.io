"""The newsletter's emails as HTML (email-safe tables, inline styles) and plain text."""
from html import escape as e

TEAL = "#3f8783"
INK = "#111111"
MUTED = "#5f5f5f"
LINE = "#e6e6e6"
NAME = "guidewIRe Reads"


def paper_url(p: dict) -> str:
    if p.get("pmid"):
        return f"https://pubmed.ncbi.nlm.nih.gov/{p['pmid']}/"
    return f"https://doi.org/{p['doi']}" if p.get("doi") else ""


def cite(p: dict) -> str:
    bits = [p.get("journal") or "", str(p.get("year") or "")]
    if p.get("kind") and p["kind"] not in ("Other", "Technique"):
        bits.append(p["kind"])
    return " · ".join(b for b in bits if b)


def _shell(preheader: str, body: str, footer: str) -> str:
    return f"""<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{NAME}</title></head>
<body style="margin:0;padding:0;background:#f4f4f2;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">{e(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f2;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;">
<tr><td style="padding:28px 32px 8px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
<div style="font-size:20px;font-weight:700;color:{INK};letter-spacing:-0.02em;">guidew<span style="color:{TEAL};">IR</span>e <span style="font-weight:500;color:{MUTED};">Reads</span></div>
</td></tr>
<tr><td style="padding:8px 32px 28px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:{INK};font-size:15px;line-height:1.55;">
{body}
</td></tr>
<tr><td style="padding:20px 32px 28px;border-top:1px solid {LINE};font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:{MUTED};font-size:12px;line-height:1.5;">
{footer}
</td></tr>
</table></td></tr></table></body></html>"""


def _footer(site: str, unsubscribe_url: str | None, postal: str) -> str:
    lines = ["For education only. Summaries restate each paper's PubMed abstract and can contain errors: read the paper before acting on it."]
    links = [f'<a href="{e(site)}/reading/" style="color:{MUTED};">Reading list</a>']
    if unsubscribe_url:
        links.append(f'<a href="{e(unsubscribe_url)}" style="color:{MUTED};">Unsubscribe</a>')
    links.append(f'<a href="{e(site)}/privacy/" style="color:{MUTED};">Privacy</a>')
    lines.append(" · ".join(links))
    if postal:
        lines.append(e(postal))
    return "<br>".join(lines)


def _text_footer(site: str, unsubscribe_url: str | None, postal: str) -> str:
    out = ["--", "For education only. Summaries restate each paper's PubMed abstract and can contain errors.",
           f"Reading list: {site}/reading/"]
    if unsubscribe_url:
        out.append(f"Unsubscribe: {unsubscribe_url}")
    if postal:
        out.append(postal)
    return "\n".join(out)


# ---------------------------------------------------------------- confirmation

def confirmation(site: str, confirm_url: str, lists: list, postal: str = "") -> tuple:
    what = {("new",): "new papers from JVIR and CVIR", ("seminal",): "one seminal IR paper",
            ("new", "seminal"): "new papers from JVIR and CVIR and one seminal IR paper"}[tuple(sorted(lists))]
    subject = f"Confirm your {NAME} subscription"
    body = f"""<p style="margin:0 0 16px;font-size:22px;font-weight:700;letter-spacing:-0.01em;">One click to confirm</p>
<p style="margin:0 0 20px;">You asked for {NAME}: every Monday, {e(what)}. Confirm this address and the first issue arrives next Monday.</p>
<p style="margin:0 0 24px;"><a href="{e(confirm_url)}" style="display:inline-block;background:{INK};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:999px;">Confirm my subscription</a></p>
<p style="margin:0;color:{MUTED};font-size:13px;">If you didn't sign up, ignore this email and you won't hear from us again.</p>"""
    text = (f"You asked for {NAME}: every Monday, {what}.\n\nConfirm your subscription:\n{confirm_url}\n\n"
            "If you didn't sign up, ignore this email and you won't hear from us again.\n\n"
            + _text_footer(site, None, postal))
    return subject, _shell("Confirm your subscription to get IR papers every Monday.", body,
                           _footer(site, None, postal)), text


# ---------------------------------------------------------------- weekly issue

def summary_url(site: str, p: dict) -> str:
    """The paper's entry on /reading/, which opens its full summary (static/site.js)."""
    return f"{site}/reading/#p-{p['pmid']}" if p.get("pmid") and p.get("digest") else ""


def _new_paper_html(p: dict, site: str) -> str:
    dg = p.get("digest") or {}
    take = dg.get("takeaway") or ""
    full = summary_url(site, p)
    return f"""<tr><td style="padding:14px 0;border-bottom:1px solid {LINE};">
<a href="{e(paper_url(p))}" style="color:{INK};text-decoration:none;font-weight:600;font-size:15px;">{e(p['title'])}</a>
<div style="color:{MUTED};font-size:12px;margin-top:3px;">{e(cite(p))}</div>
{f'<div style="margin-top:6px;font-size:14px;">{e(take)}</div>' if take else ''}
{f'<div style="margin-top:6px;font-size:13px;"><a href="{e(full)}" style="color:{TEAL};font-weight:600;text-decoration:none;">Full summary &rarr;</a></div>' if full else ''}
</td></tr>"""


def _seminal_html(p: dict) -> str:
    dg = p.get("digest") or {}
    rows = [(label, dg.get(k)) for k, label in (("question", "Question"), ("design", "Design"),
                                                ("primary", "Main result"), ("takeaway", "Remember"))]
    detail = "".join(f'<p style="margin:0 0 8px;font-size:14px;"><strong>{label}.</strong> {e(v)}</p>'
                     for label, v in rows if v)
    after = ""
    if p.get("after"):
        items = "".join(f'<li style="margin:0 0 4px;"><a href="{e(paper_url(a))}" style="color:{TEAL};">{e(a["title"])}</a>'
                        f' <span style="color:{MUTED};">({e(a.get("journal") or "")} {e(str(a.get("year") or ""))})</span></li>'
                        for a in p["after"])
        after = (f'<p style="margin:14px 0 6px;font-size:13px;font-weight:600;color:{MUTED};">WHAT CAME AFTER</p>'
                 f'<ul style="margin:0;padding-left:18px;font-size:13px;">{items}</ul>')
    return f"""<div style="background:#f6faf9;border:1px solid #d9ebe9;border-radius:12px;padding:18px 20px;">
<a href="{e(paper_url(p))}" style="color:{INK};text-decoration:none;font-weight:700;font-size:16px;">{e(p['title'])}</a>
<div style="color:{MUTED};font-size:12px;margin:3px 0 12px;">{e(cite(p))} · {e(p.get('tag') or '')}</div>
<p style="margin:0 0 12px;font-size:14px;"><strong>Why it matters.</strong> {e(p['why'])}</p>
{detail}{after}
</div>"""


def _section(title: str, sub: str) -> str:
    return (f'<p style="margin:26px 0 2px;font-size:12px;font-weight:700;letter-spacing:0.08em;color:{TEAL};">{e(title.upper())}</p>'
            f'<p style="margin:0 0 6px;color:{MUTED};font-size:13px;">{e(sub)}</p>')


def issue(site: str, date_label: str, new_papers: list, more: int, seminal: dict | None,
          unsubscribe_url: str, postal: str = "", seminal_number: int | None = None, seminal_total: int | None = None) -> tuple:
    parts, text = [], [f"{NAME} · {date_label}", ""]
    if new_papers is not None:
        parts.append(_section("New in IR this week", "From JVIR and CVIR, the last 7 days in PubMed. The one-line summaries restate each abstract."))
        if new_papers:
            parts.append('<table role="presentation" width="100%" cellpadding="0" cellspacing="0">'
                         + "".join(_new_paper_html(p, site) for p in new_papers) + "</table>")
            if more:
                parts.append(f'<p style="margin:12px 0 0;font-size:14px;"><a href="{e(site)}/reading/#new" style="color:{TEAL};">{more} more on the reading list</a></p>')
        else:
            parts.append('<p style="margin:8px 0 0;font-size:14px;">No new research papers this week.</p>')
        text.append("NEW IN IR THIS WEEK")
        for p in new_papers:
            text.append(f"- {p['title']} ({cite(p)})\n  {paper_url(p)}")
            if (p.get("digest") or {}).get("takeaway"):
                text.append(f"  {p['digest']['takeaway']}")
            if summary_url(site, p):
                text.append(f"  Full summary: {summary_url(site, p)}")
        if more:
            text.append(f"{more} more: {site}/reading/#new")
        text.append("")
    if seminal:
        n = f"Paper {seminal_number} of {seminal_total} on the list every IR should know." if seminal_number else "From the list every IR should know."
        parts.append(_section("Seminal paper", n))
        parts.append(_seminal_html(seminal))
        text += ["SEMINAL PAPER", seminal["title"], cite(seminal), paper_url(seminal), f"Why it matters: {seminal['why']}"]
        dg = seminal.get("digest") or {}
        for k, label in (("question", "Question"), ("design", "Design"), ("primary", "Main result"), ("takeaway", "Remember")):
            if dg.get(k):
                text.append(f"{label}: {dg[k]}")
        text.append("")
    bits = []
    if new_papers:
        bits.append(f"{len(new_papers) + more} new paper{'s' if len(new_papers) + more != 1 else ''}")
    if seminal:
        bits.append(f"a classic: {seminal.get('tag') or 'seminal paper'}")
    subject = f"{NAME} · {date_label}" + (f": {' and '.join(bits)}" if bits else "")
    preheader = (new_papers[0]["title"] if new_papers else seminal["title"] if seminal else NAME)
    return subject, _shell(preheader, "\n".join(parts), _footer(site, unsubscribe_url, postal)), \
        "\n".join(text + [_text_footer(site, unsubscribe_url, postal)])
