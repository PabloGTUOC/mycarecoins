import 'package:flutter_web_plugins/flutter_web_plugins.dart';
import 'package:google_sign_in_platform_interface/google_sign_in_platform_interface.dart';

/// Web stand-in for google_sign_in. The real web plugin starts loading
/// https://accounts.google.com/gsi/client the moment the app boots, which hands
/// every visitor's IP address (and Google cookies) to Google before they have
/// chosen to sign in with it. The web app never calls `GoogleSignIn`: it signs
/// in with `FirebaseAuth.signInWithPopup` (AppState.loginWithGoogle). Every
/// method therefore keeps the platform interface's UnimplementedError, so a
/// future web call to GoogleSignIn fails loudly instead of silently.
class GoogleSignInNoopPlugin extends GoogleSignInPlatform {
  static void registerWith(Registrar registrar) {
    GoogleSignInPlatform.instance = GoogleSignInNoopPlugin();
  }
}
