import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:carecoins_flutter/l10n/app_localizations.dart';
import 'package:carecoins_flutter/screens/profile_screen.dart';
import 'package:carecoins_flutter/services/api_client.dart';
import 'package:carecoins_flutter/state/app_state.dart';
import 'package:carecoins_flutter/theme/app_theme.dart';
import 'package:carecoins_flutter/widgets/ui.dart';

class _FakeExportApi extends ApiClient {
  @override
  Future<dynamic> get(String path) async {
    if (path.startsWith('/api/me/notification-preferences')) {
      return <String, dynamic>{};
    }
    if (path.startsWith('/api/families/') &&
        path.contains('/deletion-requests')) {
      return {'deletionRequests': []};
    }
    if (path.startsWith('/api/me/ledger')) {
      return {'ledger': []};
    }
    return {};
  }

  @override
  Future<dynamic> post(String path, [Object? body]) async {
    if (path == '/api/me/export-link') {
      return {'path': '/api/export/test-token', 'expiresInSeconds': 600};
    }
    return {'success': true};
  }
}

Widget _buildProfileScreen({
  required AppState app,
  Locale locale = const Locale('en'),
}) {
  return ChangeNotifierProvider<AppState>.value(
    value: app,
    child: MaterialApp(
      locale: locale,
      theme: buildAppTheme(),
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
      home: const Scaffold(body: ProfileScreen()),
    ),
  );
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({
      'tour.seen.welcome': true,
      'tour.seen.daily': true,
      'tour.seen.dashboard': true,
      'tour.seen.activities': true,
      'tour.seen.profile': true,
      'tour.seen.checklist-dismissed': true,
    });
  });

  group('EX1: Download my data in Me tab', () {
    testWidgets('shows outline Download my data button and hint above Log out',
        (tester) async {
      tester.view.physicalSize = const Size(500, 2600);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      final app = AppState(api: _FakeExportApi())
        ..families = [
          {
            'family_id': 10,
            'name': 'Home',
            'role': 'member',
            'alias': 'Sam',
            'coin_balance': 50,
          }
        ]
        ..profile = {
          'id': 2,
          'display_name': 'Sam',
          'email': 'sam@example.com',
        };

      await tester.pumpWidget(_buildProfileScreen(app: app));
      await tester.pumpAndSettle();

      final accountCard = find.widgetWithText(VCard, 'Account settings');
      expect(accountCard, findsOneWidget);

      final exportBtn = find.descendant(
        of: accountCard,
        matching: find.widgetWithText(OutlinedButton, 'Download my data'),
      );
      expect(exportBtn, findsOneWidget);

      final hint = find.descendant(
        of: accountCard,
        matching:
            find.text('A file with everything CareCoins stores about you.'),
      );
      expect(hint, findsOneWidget);

      final logoutBtn = find.descendant(
        of: accountCard,
        matching: find.widgetWithText(OutlinedButton, 'Log out'),
      );
      expect(logoutBtn, findsOneWidget);

      expect(
        tester.getTopLeft(exportBtn).dy,
        lessThan(tester.getTopLeft(logoutBtn).dy),
        reason: 'Download my data must appear above Log out',
      );
      expect(
        tester.getTopLeft(hint).dy,
        greaterThan(tester.getTopLeft(exportBtn).dy),
        reason: 'Hint text must appear under Download my data',
      );
    });

    testWidgets('export strings are localized in all four languages and error names no URL',
        (tester) async {
      final seenLabels = <String>{};
      for (final locale in AppLocalizations.supportedLocales) {
        late AppLocalizations l;
        await tester.pumpWidget(MaterialApp(
          locale: locale,
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: Builder(builder: (context) {
            l = AppLocalizations.of(context);
            return const SizedBox();
          }),
        ));
        await tester.pumpAndSettle();

        for (final text in [
          l.exportDataBtn,
          l.exportDataHint,
          l.toastExportStarted,
          l.exportOpenFailed,
          l.srvErrExportLinkInvalid,
          l.srvErrExportTooMany,
        ]) {
          expect(text.trim(), isNotEmpty,
              reason: 'empty export string in ${locale.languageCode}');
        }
        expect(l.exportOpenFailed, isNot(contains('http')),
            reason: 'exportOpenFailed must not include a URL');
        expect(l.exportOpenFailed, isNot(contains('/api/')),
            reason: 'exportOpenFailed must not include a path');
        seenLabels.add(l.exportDataBtn);
      }

      expect(seenLabels.length, AppLocalizations.supportedLocales.length);
    });
  });
}
