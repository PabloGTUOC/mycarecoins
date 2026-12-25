import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:carecoins_flutter/l10n/app_localizations.dart';
import 'package:carecoins_flutter/screens/onboarding_screen.dart';
import 'package:carecoins_flutter/services/api_client.dart';
import 'package:carecoins_flutter/state/app_state.dart';
import 'package:carecoins_flutter/widgets/ui.dart';

class _FakeInvitesApiClient extends ApiClient {
  final Map<String, dynamic> invitesResponse;

  _FakeInvitesApiClient(this.invitesResponse);

  @override
  Future<dynamic> get(String path) async {
    if (path == '/api/me/invites') return invitesResponse;
    return {};
  }
}

void main() {
  Future<void> pumpOnboarding(
    WidgetTester tester,
    Map<String, dynamic> invitesResponse,
  ) async {
    final app = AppState(api: _FakeInvitesApiClient(invitesResponse))
      ..profile = {
        'id': 1,
        'display_name': 'Alice',
        'email': 'alice@example.com',
      };

    await tester.pumpWidget(ChangeNotifierProvider<AppState>.value(
      value: app,
      child: const MaterialApp(
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        home: OnboardingScreen(),
      ),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets(
    'shows email confirmation card and both buttons when emailVerified is false',
    (tester) async {
      await pumpOnboarding(tester, {'invites': [], 'emailVerified': false});

      expect(find.text('Confirm your email'), findsOneWidget);
      expect(find.textContaining('alice@example.com'), findsOneWidget);
      expect(
        find.widgetWithText(VButton, 'Send the link again'),
        findsOneWidget,
      );
      expect(
        find.widgetWithText(VButton, "I've confirmed"),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'hides email confirmation card when emailVerified is missing',
    (tester) async {
      await pumpOnboarding(tester, {'invites': []});

      expect(find.text('Confirm your email'), findsNothing);
      expect(
        find.widgetWithText(VButton, 'Send the link again'),
        findsNothing,
      );
      expect(
        find.widgetWithText(VButton, "I've confirmed"),
        findsNothing,
      );
    },
  );
}
