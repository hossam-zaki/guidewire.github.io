"""Sending email: Resend's HTTP API in production, files in a folder otherwise. Standard library only."""
import json
import re
import urllib.error
import urllib.request
from pathlib import Path


class Outbox:
    """Writes each email to outbox/<n>-<kind>-<to>.html (and .txt) instead of sending it."""

    def __init__(self, folder: Path):
        self.folder = Path(folder)
        self.folder.mkdir(parents=True, exist_ok=True)
        self.sent = []

    def send(self, to: str, subject: str, html: str, text: str, kind: str, headers: dict | None = None) -> None:
        stem = f"{len(self.sent) + 1:03d}-{kind}-{re.sub(r'[^A-Za-z0-9@._-]', '_', to)}"
        (self.folder / f"{stem}.html").write_text(html, encoding="utf-8")
        (self.folder / f"{stem}.txt").write_text(f"To: {to}\nSubject: {subject}\n"
                                                 + "".join(f"{k}: {v}\n" for k, v in (headers or {}).items())
                                                 + "\n" + text, encoding="utf-8")
        self.sent.append({"to": to, "subject": subject, "kind": kind})


class Resend:
    """https://resend.com/docs/api-reference/emails/send-email"""

    URL = "https://api.resend.com/emails"

    def __init__(self, api_key: str, sender: str, reply_to: str | None = None):
        self.api_key, self.sender, self.reply_to = api_key, sender, reply_to
        self.sent = []

    def send(self, to: str, subject: str, html: str, text: str, kind: str, headers: dict | None = None) -> None:
        body = {"from": self.sender, "to": [to], "subject": subject, "html": html, "text": text,
                "headers": headers or {}, "tags": [{"name": "kind", "value": kind}]}
        if self.reply_to:
            body["reply_to"] = self.reply_to
        req = urllib.request.Request(self.URL, data=json.dumps(body).encode(), method="POST", headers={
            "Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json",
            "User-Agent": "guidewire-reading/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                r.read()
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"Resend refused the email ({e.code}): {e.read().decode()[:300]}") from None
        self.sent.append({"to": to, "subject": subject, "kind": kind})


class Preview:
    """Sends only the first email to one address, marked as a preview. For trying a new design on
    real data: the run around it is a dry run, so nothing is saved and no subscriber gets anything."""

    def __init__(self, inner, to: str):
        self.inner, self.to = inner, to
        self.sent = []

    def send(self, to: str, subject: str, html: str, text: str, kind: str, headers: dict | None = None) -> None:
        if self.sent:
            return
        self.inner.send(self.to, f"[Preview] {subject}", html, text, kind)
        self.sent.append({"to": self.to, "subject": subject, "kind": kind})
