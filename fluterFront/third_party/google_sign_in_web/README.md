# google_sign_in_web (no-op)

`fluterFront/pubspec.yaml` points `google_sign_in_web` here with `dependency_overrides`.
iOS and Android keep the real `google_sign_in` (native account picker). On the web the real
plugin loads Google's sign-in script on page load, before anyone chooses to sign in with
Google, which sends the visitor's IP address and Google cookies to Google (GDPR). The web
app does not need it: `AppState.loginWithGoogle` uses `FirebaseAuth.signInWithPopup` on web.

If the web app ever needs `GoogleSignIn` itself, remove the override and load the script
only after the user picks "Continue with Google".
