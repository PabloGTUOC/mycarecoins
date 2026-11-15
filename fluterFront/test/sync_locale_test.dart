import 'dart:ui' show Locale;

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:carecoins_flutter/services/api_client.dart';
import 'package:carecoins_flutter/services/extensions_bridge.dart';
import 'package:carecoins_flutter/state/app_state.dart';

/// Fake API client recording PUT /api/me/locale calls and returning
/// mock user profiles for AppState tests (LG-4).
class _FakeSyncLocaleApi extends ApiClient {
  Map<String, dynamic> userProfile;
  final List<Map<String, dynamic>> putCalls = [];
  bool shouldFailPut = false;

  _FakeSyncLocaleApi({this.userProfile = const {'id': 1}});

  @override
  Future<dynamic> get(String path) async {
    if (path == '/api/me') {
      return {
        'user': Map<String, dynamic>.from(userProfile),
        'families': [],
        'actors': [],
      };
    }
    return {};
  }

  @override
  Future<dynamic> post(String path, [Object? body]) async {
    return {'eventId': 123};
  }

  @override
  Future<dynamic> put(String path, Object? body) async {
    if (path == '/api/me/locale') {
      if (shouldFailPut) {
        throw ApiException(ApiErrorKind.network);
      }
      final payload = Map<String, dynamic>.from(body as Map);
      putCalls.add(payload);
      return payload;
    }
    return {};
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(ExtensionsBridge.channel, (call) async => null);
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(ExtensionsBridge.channel, null);
  });

  group('AppState locale and time zone sync (LG-4)', () {
    test('sends once after fetchUserData, not again when unchanged, again after language change', () async {
      final api = _FakeSyncLocaleApi(userProfile: {'id': 1});
      final app = AppState(
        api: api,
        getTimeZone: () async => 'Europe/Madrid',
      )..seedLocale(const Locale('es'));

      // 1. Sends once after successful fetchUserData.
      await app.fetchUserData();
      await pumpEventQueue();

      expect(api.putCalls.length, 1);
      expect(api.putCalls.first, {
        'language': 'es',
        'timeZone': 'Europe/Madrid',
      });

      // 2. Does not send again when nothing changed.
      await app.fetchUserData();
      await pumpEventQueue();

      expect(api.putCalls.length, 1);

      // 3. Sends again after a language change.
      await app.setLocale(const Locale('fr'));
      await pumpEventQueue();

      expect(api.putCalls.length, 2);
      expect(api.putCalls.last, {
        'language': 'fr',
        'timeZone': 'Europe/Madrid',
      });
    });

    test('skips sync when server profile already has matching language and timeZone', () async {
      final api = _FakeSyncLocaleApi(userProfile: {
        'id': 1,
        'language': 'de',
        'timeZone': 'Europe/Berlin',
      });
      final app = AppState(
        api: api,
        getTimeZone: () async => 'Europe/Berlin',
      )..seedLocale(const Locale('de'));

      await app.fetchUserData();
      await pumpEventQueue();

      expect(api.putCalls, isEmpty);
    });

    test('sync failure logs with debugPrint, never blocks UI or sets error, and retries on next trigger', () async {
      final api = _FakeSyncLocaleApi(userProfile: {'id': 1})..shouldFailPut = true;
      final debugLogs = <String>[];
      final originalDebugPrint = debugPrint;
      debugPrint = (String? message, {int? wrapWidth}) {
        if (message != null) debugLogs.add(message);
      };

      final app = AppState(
        api: api,
        getTimeZone: () async => 'Europe/Madrid',
      )..seedLocale(const Locale('es'));

      try {
        await app.fetchUserData();
        await pumpEventQueue();

        // Failed PUT: logged, no app error set, no exception thrown out
        expect(api.putCalls, isEmpty);
        expect(app.error, isEmpty);
        expect(debugLogs.any((log) => log.contains('Failed to sync locale')), isTrue);

        // Next trigger retries
        api.shouldFailPut = false;
        await app.setLocale(const Locale('fr'));
        await pumpEventQueue();

        expect(api.putCalls.length, 1);
        expect(api.putCalls.first, {
          'language': 'fr',
          'timeZone': 'Europe/Madrid',
        });
      } finally {
        debugPrint = originalDebugPrint;
      }
    });

    test('effectiveLanguage resolves supported languages and falls back gracefully', () {
      final app = AppState();

      // Explicit supported language
      app.seedLocale(const Locale('fr'));
      expect(app.effectiveLanguage, 'fr');

      app.seedLocale(const Locale('es'));
      expect(app.effectiveLanguage, 'es');

      // Null locale resolves to system language or fallback 'en'
      app.seedLocale(null);
      expect(['en', 'es', 'fr', 'de'].contains(app.effectiveLanguage), isTrue);
    });
  });
}
