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
// While apiKey is empty the form shows a "not connected yet" message instead
// of pretending to save anything.
window.GUIDEWIRE_SIGNUP = {
  apiKey: "AIzaSyDmFSAPj60vCgeuli1nqOvO6Imh5K6yYIk",
  projectId: "guidewire-d3be6",
  collection: "waitlist",
};
