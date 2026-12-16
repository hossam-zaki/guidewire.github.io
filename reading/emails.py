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


# ---------------------------------------------------------------- weekly issue

DIGEST_ROWS = (("question", "Question"), ("design", "Design"), ("patients", "Patients"), ("primary", "Main result"),
               ("secondary", "Other results"), ("caveats", "Caveats"))


def summary_url(issue_url: str, p: dict) -> str:
    """The paper on its issue's web page, which opens its full summary (static/site.js)."""
    return f"{issue_url}#p-{p['pmid']}" if p.get("pmid") and p.get("digest") else ""


def _guide(p: dict, site: str, guides: dict) -> tuple:
    """(name, url) of the guidewIRe procedure guide the paper relates to, if any."""
    gid = (p.get("digest") or {}).get("guide") or ""
    if gid in (guides or {}):
        return guides[gid], f"{site}/articles/{gid.replace('_', '-').lower()}/"
    return None, None


def _meta(p: dict) -> str:
    """Journal · year · study type, and the area as a small label."""
    area = (p.get("digest") or {}).get("area") or ""
    return e(cite(p)) + (f' · <span style="color:{TEAL};">{e(area)}</span>' if area else "")


def _guide_link(p: dict, site: str, guides: dict) -> str:
    name, url = _guide(p, site, guides)
    return (f'<a href="{e(url)}" style="color:{TEAL};font-weight:600;text-decoration:none;">guidewIRe guide: {e(name)} &rarr;</a>'
            if url else "")


def _featured_html(p: dict, site: str, guides: dict) -> str:
    dg = p.get("digest") or {}
    rows = "".join(f'<p style="margin:0 0 8px;font-size:14px;"><strong>{label}.</strong> {e(dg[k])}</p>'
                   for k, label in DIGEST_ROWS if dg.get(k))
    take = (f'<p style="margin:12px 0 0;font-size:15px;"><strong style="color:{TEAL};">Remember.</strong> {e(dg["takeaway"])}</p>'
            if dg.get("takeaway") else "")
    guide = _guide_link(p, site, guides)
    return f"""<div style="background:#f6faf9;border:1px solid #d9ebe9;border-radius:12px;padding:18px 20px;">
<a href="{e(paper_url(p))}" style="color:{INK};text-decoration:none;font-weight:700;font-size:17px;line-height:1.35;">{e(p['title'])}</a>
<div style="color:{MUTED};font-size:12px;margin:4px 0 14px;">{_meta(p)}</div>
{rows}{take}
{f'<p style="margin:14px 0 0;font-size:13px;">{guide}</p>' if guide else ''}
</div>"""


def _new_paper_html(p: dict, site: str, page: str, guides: dict) -> str:
    dg = p.get("digest") or {}
    take = dg.get("takeaway") or ""
    full = summary_url(page, p)
    links = " &nbsp;·&nbsp; ".join(x for x in (
        f'<a href="{e(full)}" style="color:{TEAL};font-weight:600;text-decoration:none;">Full summary &rarr;</a>' if full else "",
        _guide_link(p, site, guides)) if x)
    return f"""<tr><td style="padding:14px 0;border-bottom:1px solid {LINE};">
<a href="{e(paper_url(p))}" style="color:{INK};text-decoration:none;font-weight:600;font-size:15px;">{e(p['title'])}</a>
<div style="color:{MUTED};font-size:12px;margin-top:3px;">{_meta(p)}</div>
{f'<div style="margin-top:6px;font-size:14px;">{e(take)}</div>' if take else ''}
{f'<div style="margin-top:6px;font-size:13px;">{links}</div>' if links else ''}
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


def _plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def issue(site: str, date_label: str, page: str, featured: dict | None, papers: list | None, more: int,
          seminal: dict | None, unsubscribe_url: str, postal: str = "", guides: dict | None = None,
          earlier: list | None = None) -> tuple:
    """(subject, html, text) of one subscriber's issue. featured and papers are None for a subscriber
    who gets only the seminal paper; page is the issue's web page. earlier: papers from recent weeks
    that were only on the web, filling a light week's email."""
    guides = guides or {}
    earlier = earlier or []
    parts = [f'<p style="margin:0 0 4px;font-size:13px;color:{MUTED};">{e(date_label)} &nbsp;·&nbsp; '
             f'<a href="{e(page)}" style="color:{MUTED};">View on the web</a></p>']
    text = [f"{NAME} · {date_label}", f"On the web: {page}", ""]
    news = papers is not None
    total = (1 if featured else 0) + len(papers or []) + more
    if news and featured:
        parts.append(_section("Paper of the week", "The most important new paper in IR, summarized from its abstract."))
        parts.append(_featured_html(featured, site, guides))
        dg = featured.get("digest") or {}
        text += ["PAPER OF THE WEEK", featured["title"], cite(featured), paper_url(featured)]
        text += [f"{label}: {dg[k]}" for k, label in DIGEST_ROWS if dg.get(k)]
        if dg.get("takeaway"):
            text.append(f"Remember: {dg['takeaway']}")
        name, url = _guide(featured, site, guides)
        if url:
            text.append(f"guidewIRe guide: {name}: {url}")
        text.append("")
    if news and papers:
        parts.append(_section("Also new", "From JVIR, CVIR and IR research in the major journals. One line each; the full summaries are on the web."))
        parts.append('<table role="presentation" width="100%" cellpadding="0" cellspacing="0">'
                     + "".join(_new_paper_html(p, site, page, guides) for p in papers) + "</table>")
        text.append("ALSO NEW")
        for p in papers:
            text.append(f"- {p['title']} ({cite(p)})\n  {paper_url(p)}")
            if (p.get("digest") or {}).get("takeaway"):
                text.append(f"  {p['digest']['takeaway']}")
            if summary_url(page, p):
                text.append(f"  Full summary: {summary_url(page, p)}")
        text.append("")
    if news and earlier:
        intro = ("A quiet week for new research, so here are" if not featured and not papers else "A light week, so here are also")
        parts.append(_section("From recent weeks", f"{intro} papers from the last two months that were on the web but not in an email."))
        parts.append('<table role="presentation" width="100%" cellpadding="0" cellspacing="0">'
                     + "".join(_new_paper_html(p, site, page, guides) for p in earlier) + "</table>")
        text.append("FROM RECENT WEEKS")
        for p in earlier:
            text.append(f"- {p['title']} ({cite(p)})\n  {paper_url(p)}")
            if (p.get("digest") or {}).get("takeaway"):
                text.append(f"  {p['digest']['takeaway']}")
            if summary_url(page, p):
                text.append(f"  Full summary: {summary_url(page, p)}")
        text.append("")
    if news and more:
        parts.append(f'<p style="margin:14px 0 0;font-size:14px;"><a href="{e(page)}#more" style="color:{TEAL};font-weight:600;">'
                     f'{_plural(more, "more paper")} this week on the web &rarr;</a></p>')
        text += [f"{_plural(more, 'more paper')} this week: {page}#more", ""]
    if news and not total and not earlier:
        parts.append(_section("New in IR", ""))
        parts.append('<p style="margin:4px 0 0;font-size:14px;">A quiet week: no new IR research reached PubMed with an abstract. '
                     'We never pad an issue with papers you\'ve already had, so this week it\'s just the classic below.</p>')
        text += ["NEW IN IR", "A quiet week: no new IR research reached PubMed with an abstract.", ""]
    if seminal:
        parts.append(_section("Seminal paper", "From the list every IR should know."))
        parts.append(_seminal_html(seminal))
        text += ["SEMINAL PAPER", seminal["title"], cite(seminal), paper_url(seminal), f"Why it matters: {seminal['why']}"]
        dg = seminal.get("digest") or {}
        for k, label in (("question", "Question"), ("design", "Design"), ("primary", "Main result"), ("takeaway", "Remember")):
            if dg.get(k):
                text.append(f"{label}: {dg[k]}")
        text.append("")
    lead = ((featured.get("digest") or {}).get("headline") or featured["title"]) if news and featured else ""
    if lead:
        rest = len(papers or []) + len(earlier)  # what's in this email, not the web page
        subject = f"{lead}" + (f", plus {rest} more" if rest else "")
    elif news and earlier:
        lead = (earlier[0].get("digest") or {}).get("headline") or earlier[0]["title"]
        subject = f"{lead}" + (f", plus {len(earlier) - 1} more from recent weeks" if len(earlier) > 1 else "")
    elif seminal:
        subject = f"A classic: {seminal.get('tag') or seminal['title']}"
    else:
        subject = "This week in IR"
    subject = f"{NAME} · {date_label}: {subject}"
    preheader = (((featured.get("digest") or {}).get("takeaway") or featured["title"]) if news and featured
                 else seminal["title"] if seminal else NAME)
    return subject, _shell(preheader, "\n".join(parts), _footer(site, unsubscribe_url, postal)), \
        "\n".join(text + [_text_footer(site, unsubscribe_url, postal)])
