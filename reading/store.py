"""Where the newsletter keeps its data: Firestore in production, a dict in tests and dry runs.

Collections (all in the guidewire-d3be6 project):

  reading_signups      written by the website form; create-only for the public, never read by it
  reading_actions      written by the confirm and unsubscribe pages; create-only for the public
  reading_subscribers  one per email (id = subscriber_id(email)); written only by the job
  reading_papers       new IR papers with their digests (id = PMID); written only by the job,
                       read by the site build
  reading_issues       one per weekly issue (id = its Monday's date): which papers it carries;
                       written only by the job, read by the site build for the issue pages
  procedures_test      the app's procedure guides (read only), so papers can link to a guide
"""
import hashlib

SIGNUPS = "reading_signups"
ACTIONS = "reading_actions"
SUBSCRIBERS = "reading_subscribers"
PAPERS = "reading_papers"
ISSUES = "reading_issues"
GUIDES = "procedures_test"


def subscriber_id(email: str) -> str:
    return hashlib.sha256(email.strip().lower().encode()).hexdigest()[:24]


class MemoryStore:
    """Same interface as FirestoreStore, held in memory. For tests and --dry-run on a copy."""

    def __init__(self, data: dict | None = None):
        self.data = {k: dict(v) for k, v in (data or {}).items()}

    def all(self, col: str) -> dict:
        return {k: dict(v) for k, v in self.data.get(col, {}).items()}

    def get(self, col: str, doc_id: str):
        d = self.data.get(col, {}).get(doc_id)
        return dict(d) if d is not None else None

    def set(self, col: str, doc_id: str, fields: dict, merge: bool = True) -> None:
        cur = self.data.setdefault(col, {})
        cur[doc_id] = {**(cur.get(doc_id, {}) if merge else {}), **fields}


class FirestoreStore:
    """Firestore through the Admin SDK (service account; security rules don't apply to it)."""

    def __init__(self, cred_path: str | None = None, project: str = "guidewire-d3be6"):
        import firebase_admin
        from firebase_admin import credentials, firestore
        if not firebase_admin._apps:
            cred = credentials.Certificate(cred_path) if cred_path else credentials.ApplicationDefault()
            firebase_admin.initialize_app(cred, {"projectId": project})
        self.db = firestore.client()

    @staticmethod
    def _plain(d: dict) -> dict:
        # Firestore timestamps come back as datetimes; the job works in ISO strings.
        return {k: (v.isoformat() if hasattr(v, "isoformat") else v) for k, v in d.items()}

    def all(self, col: str) -> dict:
        return {doc.id: self._plain(doc.to_dict()) for doc in self.db.collection(col).stream()}

    def get(self, col: str, doc_id: str):
        snap = self.db.collection(col).document(doc_id).get()
        return self._plain(snap.to_dict()) if snap.exists else None

    def set(self, col: str, doc_id: str, fields: dict, merge: bool = True) -> None:
        self.db.collection(col).document(doc_id).set(fields, merge=merge)
