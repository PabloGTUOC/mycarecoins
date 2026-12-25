import 'dart:async';
import 'dart:ui' show Locale, PlatformDispatcher;

import 'package:firebase_auth/firebase_auth.dart' as fb;
import 'package:flutter/foundation.dart';
import 'package:flutter_timezone/flutter_timezone.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../l10n/app_localizations.dart';
import '../l10n/server_errors.dart';
import '../services/api_client.dart';
import '../services/extensions_bridge.dart';
import '../services/purchase_service.dart';
import '../services/telemetry.dart';
import '../utils/json.dart';

/// App-wide state: Firebase auth session + `/api/me` payload + toast messages.
class AppState extends ChangeNotifier {
  final ApiClient api;
  Future<String> Function() _getTimeZone;

  AppState({
    ApiClient? api,
    Future<String> Function()? getTimeZone,
  })  : api = api ?? ApiClient(),
        _getTimeZone = getTimeZone ?? _defaultGetTimeZone {
    Telemetry.init(this.api);
  }

  static Future<String> _defaultGetTimeZone() async {
    final info = await FlutterTimezone.getLocalTimezone();
    return info.identifier;
  }

  @visibleForTesting
  set getTimeZoneForTesting(Future<String> Function() fn) => _getTimeZone = fn;

  fb.User? user;
  bool authReady = false;
  bool firebaseAvailable = true;

  Map<String, dynamic>? profile;
  List<dynamic> families = [];
  List<dynamic> actors = [];
  List<dynamic> pendingRequests = [];
  int? loginEventId;

  String success = '';
  String error = '';
  Future<void> Function()? errorRetry;
  Timer? _dismissTimer;

  /// The current localizations, kept up to date by the widget tree (see
  /// _ToastListener in main.dart). Lets context-less layers — auth actions,
  /// the API client, push — produce localized toasts. Null only before the
  /// first frame; callers fall back to English.
  AppLocalizations? l10n;

  Map<String, dynamic>? get family => families.isNotEmpty
      ? Map<String, dynamic>.from(families.first as Map)
      : null;

  int get familyId => toNum(family?['family_id']).toInt();
  int get coinBalance => toNum(family?['coin_balance']).toInt();
  bool get hasFamilies => families.isNotEmpty;

  bool get isCaregiver {
    final role =
        family?['role']?.toString() ?? profile?['role']?.toString() ?? '';
    return role.isEmpty || role == 'caregiver';
  }

  /// Backend user id (from /api/me), used to tell "my" tasks from others'.
  dynamic get userId => profile?['id'];

  /// Platform-level admin (users.platform_role). Gates the Admin entry in
  /// the profile screen only — every /api/admin call is re-checked
  /// server-side, so this is convenience, not authorization.
  bool get isPlatformAdmin => profile?['platform_role'] == 'admin';

  // ── Locale (user-selectable language, docs/i18n-plan.md) ────────

  static const String _localePrefKey = 'app_locale';

  /// Language codes the app actually ships, derived from the generated
  /// localizations (the app_*.arb files are the single source). Used to reject
  /// any stale or corrupt stored code so it never reaches the language picker.
  static Set<String> get supportedLanguageCodes =>
      AppLocalizations.supportedLocales.map((l) => l.languageCode).toSet();

  Locale? _locale;

  /// The user-chosen app language; null follows the device language.
  Locale? get locale => _locale;

  /// Reads the persisted language before runApp, validating it against the
  /// supported set so an unrecognized stored code falls back to the device
  /// locale instead of crashing the picker or shipping an untranslated UI.
  static Future<Locale?> loadPersistedLocale() async {
    final prefs = await SharedPreferences.getInstance();
    final code = prefs.getString(_localePrefKey);
    if (code != null && supportedLanguageCodes.contains(code)) {
      return Locale(code);
    }
    return null;
  }

  /// Sets the initial locale at construction time, before the first frame,
  /// without notifying (no listeners exist yet).
  void seedLocale(Locale? value) {
    _locale = value;
  }

  Future<void> setLocale(Locale? value) async {
    _locale = value;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    if (value == null) {
      await prefs.remove(_localePrefKey);
    } else {
      await prefs.setString(_localePrefKey, value.languageCode);
    }
    unawaited(ExtensionsBridge.setLanguage(value?.languageCode));
    unawaited(_syncLocale());
  }

  String? _lastSyncedLanguage;
  String? _lastSyncedTimeZone;
  Future<void>? _syncLocaleTask;
  Future<void>? _inFlightSync;

  @visibleForTesting
  Future<void>? get syncLocaleTask => _syncLocaleTask;

  /// Effective app language: the chosen one (if supported) or the resolved
  /// device system locale, falling back to 'en'. Always one of en/es/fr/de.
  String get effectiveLanguage {
    final chosen = _locale?.languageCode;
    if (chosen != null && supportedLanguageCodes.contains(chosen)) {
      return chosen;
    }
    for (final loc in PlatformDispatcher.instance.locales) {
      if (supportedLanguageCodes.contains(loc.languageCode)) {
        return loc.languageCode;
      }
    }
    final deviceLocale = PlatformDispatcher.instance.locale;
    if (supportedLanguageCodes.contains(deviceLocale.languageCode)) {
      return deviceLocale.languageCode;
    }
    return 'en';
  }

  Future<void> _syncLocale() {
    final task = _performSyncLocale();
    _syncLocaleTask = task;
    return task;
  }

  Future<void> _performSyncLocale() async {
    while (_inFlightSync != null) {
      try {
        await _inFlightSync;
      } catch (_) {}
    }
    final currentSync = _doSyncLocale();
    _inFlightSync = currentSync;
    try {
      await currentSync;
    } finally {
      if (_inFlightSync == currentSync) {
        _inFlightSync = null;
      }
    }
  }

  Future<void> _doSyncLocale() async {
    if (api.token.isEmpty && profile == null) return;
    try {
      final lang = effectiveLanguage;
      final tz = (await _getTimeZone()).trim();
      if (tz.isEmpty) return;

      final serverLang =
          _lastSyncedLanguage ?? profile?['language']?.toString();
      final serverTz = _lastSyncedTimeZone ??
          (profile?['timeZone'] ?? profile?['time_zone'])?.toString();

      if (lang == serverLang && tz == serverTz) {
        return;
      }

      await api.put('/api/me/locale', {
        'language': lang,
        'timeZone': tz,
      });

      _lastSyncedLanguage = lang;
      _lastSyncedTimeZone = tz;
      if (profile != null) {
        profile!['language'] = lang;
        profile!['timeZone'] = tz;
      }
    } catch (e) {
      debugPrint('Failed to sync locale: $e');
    }
  }

  void init() {
    if (!firebaseAvailable) {
      authReady = true;
      notifyListeners();
      return;
    }
    fb.FirebaseAuth.instance.idTokenChanges().listen((u) async {
      user = u;
      if (u != null) {
        api.token = await u.getIdToken() ?? '';
        if (!authReady) await fetchUserData();
      } else {
        api.token = '';
        loginEventId = null;
        _lastSyncedLanguage = null;
        _lastSyncedTimeZone = null;
        profile = null;
        families = [];
        actors = [];
        pendingRequests = [];
      }
      authReady = true;
      notifyListeners();
    });
  }

  /// True when the last `/api/me` attempt failed for a reason that is *not*
  /// the session being invalid — the network is down, or the backend is
  /// unwell. We therefore do not know whether this user has a family, and the
  /// UI must not guess: an empty `families` list then means "unknown", not
  /// "none". See `_AuthGate` in main.dart.
  bool meLoadFailed = false;

  /// True when we are signed in but have never learned who this user is.
  /// `families` is empty because the lookup failed, not because there are
  /// none — so the app must offer a retry, never the create-a-family wizard.
  bool get profileUnknown => meLoadFailed && profile == null;

  /// Whether an error means the session itself is no longer accepted, as
  /// opposed to the request merely failing. Only this warrants signing
  /// someone out; a flaky network must never do it.
  static bool isSessionRejected(Object error) =>
      error is ApiException &&
      (error.statusCode == 401 || error.statusCode == 403);

  Future<void> fetchUserData() async {
    try {
      final data = await api.get('/api/me');
      profile = (data['user'] as Map?)?.cast<String, dynamic>();
      families = (data['families'] as List?) ?? [];
      pendingRequests = (data['pendingRequests'] as List?) ?? [];
      actors = (data['actors'] as List?) ?? [];
      meLoadFailed = false;

      if (loginEventId == null) {
        final loginData = await api.post('/api/me/login-event');
        loginEventId = toNumOrNull(loginData['eventId'])?.toInt();
      }

      // Tie the RevenueCat identity to the backend user id so webhook
      // events carry it (plan Phase 4). Fire-and-forget: purchases must
      // never block login, and the service no-ops on web.
      PurchaseService.syncIdentity(profile?['id']?.toString());
      unawaited(ExtensionsBridge.refresh());
      unawaited(_syncLocale());
    } on ApiException catch (e) {
      if (isSessionRejected(e)) {
        // The backend rejected the session. Falling through would leave
        // `families` empty, and an empty family list sends the user to the
        // create-a-family wizard — telling someone whose session merely
        // expired that their household is gone. Sign out instead, so they
        // land on the login screen, which is the truthful thing to show.
        debugPrint('Session rejected by the backend ($e); signing out.');
        await logout();
        return;
      }
      meLoadFailed = true;
      debugPrint('Backend auth sync failed: $e');
    } catch (e) {
      meLoadFailed = true;
      debugPrint('Backend auth sync failed: $e');
    }
    notifyListeners();
  }

  // ── Auth actions ────────────────────────────────────────────────

  Future<void> login(String email, String password) async {
    clearMessages();
    try {
      final cred = await fb.FirebaseAuth.instance
          .signInWithEmailAndPassword(email: email, password: password);
      await _afterSignIn(cred.user!);
      setSuccess(l10n?.toastLoggedIn ?? 'Logged in successfully!');
    } catch (e) {
      setError(_authMessage(e));
      rethrow;
    }
  }

  Future<void> register(String email, String password) async {
    clearMessages();
    try {
      final cred = await fb.FirebaseAuth.instance
          .createUserWithEmailAndPassword(email: email, password: password);
      try {
        await cred.user!.sendEmailVerification();
      } catch (e) {
        debugPrint('Failed to send verification email: $e');
      }
      await _afterSignIn(cred.user!);
      setSuccess(l10n?.toastAccountCreatedVerify(email) ??
          'Account created. We sent a confirmation link to $email.');
    } catch (e) {
      setError(_authMessage(e));
      rethrow;
    }
  }

  Future<void> resendVerificationEmail() async {
    final currentUser = user ?? fb.FirebaseAuth.instance.currentUser;
    if (currentUser == null) return;
    clearMessages();
    try {
      await currentUser.sendEmailVerification();
      final email = currentUser.email ?? '';
      setSuccess(l10n?.toastVerificationSent(email) ??
          'We sent a new confirmation link to $email.');
    } catch (e) {
      setError(_authMessage(e));
    }
  }

  Future<bool> refreshEmailVerified() async {
    final currentUser = user ?? fb.FirebaseAuth.instance.currentUser;
    if (currentUser == null) return false;
    try {
      await currentUser.reload();
      final refreshed = fb.FirebaseAuth.instance.currentUser;
      user = refreshed;
      if (refreshed != null && refreshed.emailVerified) {
        api.token = await refreshed.getIdToken(true) ?? '';
        notifyListeners();
        return true;
      }
      return false;
    } catch (e) {
      debugPrint('Failed to refresh email verification status: $e');
      return false;
    }
  }

  Future<void> loginWithGoogle() async {
    clearMessages();
    try {
      fb.UserCredential cred;
      if (kIsWeb) {
        cred = await fb.FirebaseAuth.instance
            .signInWithPopup(fb.GoogleAuthProvider());
      } else {
        final googleUser = await GoogleSignIn().signIn();
        if (googleUser == null) return; // user cancelled
        final googleAuth = await googleUser.authentication;
        cred = await fb.FirebaseAuth.instance.signInWithCredential(
          fb.GoogleAuthProvider.credential(
            idToken: googleAuth.idToken,
            accessToken: googleAuth.accessToken,
          ),
        );
      }
      await _afterSignIn(cred.user!);
      setSuccess(
          l10n?.toastLoggedInGoogle ?? 'Logged in with Google successfully!');
    } catch (e) {
      setError(_authMessage(e));
      rethrow;
    }
  }

  Future<void> resetPassword(String email) async {
    clearMessages();
    try {
      await fb.FirebaseAuth.instance
          .sendPasswordResetEmail(email: email.trim());
      setSuccess(l10n?.toastResetEmailSent(email.trim()) ??
          'Password reset email sent to ${email.trim()}.');
    } catch (e) {
      setError(_authMessage(e));
    }
  }

  Future<void> _afterSignIn(fb.User u) async {
    user = u;
    api.token = await u.getIdToken() ?? '';
    await fetchUserData();
  }

  Future<void> logout() async {
    clearMessages();
    try {
      if (api.token.isNotEmpty) {
        await api.post('/api/me/logout-event', {'eventId': loginEventId});
      }
    } catch (e) {
      debugPrint('Failed to safely track backend logout: $e');
    }
    try {
      if (api.token.isNotEmpty) {
        await api.delete('/api/me/device-keys');
      }
    } catch (e) {
      debugPrint('Failed to revoke device keys on logout: $e');
    }
    await ExtensionsBridge.clear();
    await PurchaseService.logOut();
    api.token = '';
    loginEventId = null;
    _lastSyncedLanguage = null;
    _lastSyncedTimeZone = null;
    await fb.FirebaseAuth.instance.signOut();
  }

  String _authMessage(Object e) {
    final l = l10n;
    if (l == null) {
      return e is fb.FirebaseAuthException ? (e.message ?? e.code) : e.toString();
    }
    if (e is fb.FirebaseAuthException) {
      switch (e.code) {
        case 'invalid-credential':
        case 'invalid-login-credentials':
        case 'wrong-password':
        case 'user-not-found':
          return l.errAuthInvalidCredentials;
        case 'email-already-in-use':
          return l.errAuthEmailInUse;
        case 'invalid-email':
          return l.errAuthInvalidEmail;
        case 'weak-password':
          return l.errAuthWeakPassword;
        case 'too-many-requests':
          return l.errAuthTooManyRequests;
        case 'network-request-failed':
          return l.errNetwork;
        default:
          return l.errAuthGeneric;
      }
    }
    return l.errAuthGeneric;
  }

  /// Public wrapper on the error localizer, for surfaces that cannot rely on
  /// the toast: a modal bottom sheet draws over the SnackBar, so those must
  /// render the same text inline instead.
  String errorTextFor(Object e) => _localizeError(e);

  /// Turns any thrown error into a display string, localizing the API client's
  /// categorized failures; backend-authored messages pass through unchanged.
  String _localizeError(Object e) {
    final l = l10n;
    if (e is ApiException) {
      if ((e.statusCode ?? 0) >= 500) {
        return l?.errServerTrouble ?? e.toString();
      }
      if (e.errorCode != null && l != null) {
        final localized = localizeServerError(
            l, e.errorCode!, e.errorParams ?? const {});
        if (localized != null) return localized;
      }
      if (e.serverMessage != null) return e.serverMessage!;
      if (l == null) return e.toString();
      switch (e.kind) {
        case ApiErrorKind.timeout:
          return l.errTimeout;
        case ApiErrorKind.network:
          return l.errNetwork;
        case ApiErrorKind.requestFailed:
          return l.errRequestFailed(e.statusCode ?? 0);
        case ApiErrorKind.uploadTimeout:
          return l.errUploadTimeout;
        case ApiErrorKind.uploadFailed:
          return l.errUploadFailed(e.statusCode ?? 0);
        case ApiErrorKind.server:
          return l.errServerTrouble;
      }
    }
    return e.toString();
  }

  // ── Toast messages (mirrors setSuccess / setError / runAction) ──

  static bool _isRetryable(Object error) {
    if (error is TimeoutException) return true;
    if (error is ApiException) {
      if (error.kind == ApiErrorKind.timeout ||
          error.kind == ApiErrorKind.network ||
          error.kind == ApiErrorKind.uploadTimeout) {
        return true;
      }
      final code = error.statusCode;
      if (code != null && (code >= 500 || code == 408 || code == 429)) {
        return true;
      }
      return false;
    }
    return false;
  }

  Future<bool> runAction(Future<void> Function() fn,
      [String? okMessage]) async {
    clearMessages();
    try {
      await fn();
      if (okMessage != null) setSuccess(okMessage);
      return true;
    } catch (e) {
      final retry = _isRetryable(e)
          ? () => runAction(fn, okMessage).then((_) {})
          : null;
      setError(_localizeError(e), retry: retry);
      return false;
    }
  }

  void setSuccess(String message) {
    success = message;
    error = '';
    errorRetry = null;
    _dismissTimer?.cancel();
    _dismissTimer = Timer(const Duration(milliseconds: 3500), () {
      success = '';
      notifyListeners();
    });
    notifyListeners();
  }

  void setError(String message, {Future<void> Function()? retry}) {
    error = message;
    errorRetry = retry;
    success = '';
    _dismissTimer?.cancel();
    _dismissTimer = Timer(const Duration(seconds: 10), () {
      error = '';
      errorRetry = null;
      notifyListeners();
    });
    notifyListeners();
  }

  void clearMessages() {
    success = '';
    error = '';
    errorRetry = null;
    _dismissTimer?.cancel();
    notifyListeners();
  }

  @override
  void dispose() {
    _dismissTimer?.cancel();
    super.dispose();
  }
}
