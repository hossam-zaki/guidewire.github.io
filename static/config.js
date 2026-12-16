// Email sign-up settings for the guidewIRe website.
//
// Sign-ups are written to Firestore through its REST API, one document per
// email, in the collection named below. Two things are needed before it works:
//
//   1. apiKey: the *Web* API key of the Firebase project
//      (Firebase console -> Project settings -> General -> Your apps -> Web app).
//      Firebase web keys are meant to be public; access is governed by the
//      security rules below, not by the key.
//
//   2. A Firestore rule that lets anyone create (but never read) a sign-up:
//
//        match /waitlist/{id} {
//          allow create: if request.resource.data.keys().hasOnly(['email', 'source', 'createdAt'])
//                        && request.resource.data.email is string
//                        && request.resource.data.email.size() < 254
//                        && request.resource.data.email.matches('^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$');
//          allow read, update, delete: if false;
//        }
//
// The contribute page (/contribute/) writes to the `applications` collection and
// needs this rule too, in the same `match /databases/{database}/documents` block:
//
//    // Contributor / editor applications from /contribute/ on the website: create-only.
//    match /applications/{id} {
//      allow create: if request.resource.data.keys().hasOnly(['role', 'name', 'email', 'training', 'institution', 'interests', 'link', 'message', 'source', 'createdAt'])
//                    && request.resource.data.keys().hasAll(['role', 'name', 'email', 'training', 'institution', 'interests', 'link', 'message', 'source', 'createdAt'])
//                    && request.resource.data.role in ['contributor', 'editor', 'both']
//                    && request.resource.data.training in ['Medical student', 'Resident', 'Fellow', 'Attending', 'Other']
//                    && (request.resource.data.role == 'contributor' || request.resource.data.training == 'Attending')
//                    && request.resource.data.name is string && request.resource.data.name.size() > 0 && request.resource.data.name.size() <= 120
//                    && request.resource.data.email is string && request.resource.data.email.size() < 254
//                    && request.resource.data.email.matches('^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$')
//                    && request.resource.data.institution is string && request.resource.data.institution.size() > 0 && request.resource.data.institution.size() <= 200
//                    && request.resource.data.interests is string && request.resource.data.interests.size() <= 1000
//                    && request.resource.data.link is string && request.resource.data.link.size() <= 500
//                    && request.resource.data.message is string && request.resource.data.message.size() <= 2000
//                    && request.resource.data.source is string && request.resource.data.source.size() <= 120
//                    && request.resource.data.createdAt is timestamp;
//      allow read, update, delete: if false;
//    }
//
// guidewIRe Reads (/reading/, reading/newsletter.py) needs two more rules in the same block. The
// public can only add a sign-up or an unsubscribe click (or a confirm click from an older email); only the newsletter job (Admin SDK,
// which ignores these rules) reads them. reading_subscribers, reading_papers and reading_meta get
// no rule at all, so the public can't read or write them.
//
//    match /reading_signups/{id} {
//      allow create: if request.resource.data.keys().hasOnly(['email', 'lists', 'source', 'createdAt'])
//                    && request.resource.data.keys().hasAll(['email', 'lists', 'source', 'createdAt'])
//                    && request.resource.data.email is string && request.resource.data.email.size() < 254
//                    && request.resource.data.email.matches('^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$')
//                    && request.resource.data.lists is list && request.resource.data.lists.size() > 0
//                    && request.resource.data.lists.size() <= 2
//                    && request.resource.data.lists.hasOnly(['new', 'seminal'])
//                    && request.resource.data.source is string && request.resource.data.source.size() <= 60
//                    && request.resource.data.createdAt is timestamp;
//      allow read, update, delete: if false;
//    }
//    match /reading_actions/{id} {
//      allow create: if request.resource.data.keys().hasOnly(['action', 'sub', 'token', 'createdAt'])
//                    && request.resource.data.keys().hasAll(['action', 'sub', 'token', 'createdAt'])
//                    && request.resource.data.action in ['confirm', 'unsubscribe']
//                    && request.resource.data.sub is string && request.resource.data.sub.matches('^[0-9a-f]{24}$')
//                    && request.resource.data.token is string && request.resource.data.token.matches('^[0-9a-f]{32}$')
//                    && request.resource.data.createdAt is timestamp;
//      allow read, update, delete: if false;
//    }
//
// While apiKey is empty the form shows a "not connected yet" message instead
// of pretending to save anything.
window.GUIDEWIRE_SIGNUP = {
  apiKey: "AIzaSyDmFSAPj60vCgeuli1nqOvO6Imh5K6yYIk",
  projectId: "guidewire-d3be6",
  collection: "waitlist",
  applications: "applications",
  readingSignups: "reading_signups",
  readingActions: "reading_actions",
};
