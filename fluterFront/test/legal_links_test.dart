import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:carecoins_flutter/l10n/app_localizations.dart';
import 'package:carecoins_flutter/screens/login_screen.dart';
import 'package:carecoins_flutter/state/app_state.dart';
import 'package:carecoins_flutter/theme/app_theme.dart';
import 'package:carecoins_flutter/utils/legal_links.dart';

/// Both stores require a reachable privacy policy, and Apple requires the
/// privacy policy *and* the terms of use to be reachable from inside the app
/// when it sells subscriptions (Guideline 3.1.2). These guard the two ways that
/// silently breaks: a malformed URL, or a language where the links are missing.
void main() {
  group('legal document URLs', () {
    test('are absolute https URLs', () {
      for (final url in [kPrivacyPolicyUrl, kTermsOfUseUrl]) {
        final uri = Uri.tryParse(url);
        expect(uri, isNotNull, reason: '$url must parse');
        expect(uri!.isAbsolute, isTrue, reason: '$url must be absolute');
        expect(uri.scheme, 'https',
            reason: 'app stores reject plaintext links; $url must be https');
        expect(uri.host, isNotEmpty);
      }
    });

    test('point at two different documents', () {
      expect(kPrivacyPolicyUrl, isNot(kTermsOfUseUrl));
    });

    test('match the paths nginx.conf serves', () {
      // fluterFront/nginx.conf maps these exact extensionless paths to the
      // pages in web/. A change here without a change there is a 404.
      expect(Uri.parse(kPrivacyPolicyUrl).path, '/privacy');
      expect(Uri.parse(kTermsOfUseUrl).path, '/terms');
    });
  });

  group('localizedLegalUrl', () {
    test('returns original URL for en', () {
      expect(
        localizedLegalUrl('https://mycarecoins.app/terms', 'en'),
        'https://mycarecoins.app/terms',
      );
      expect(
        localizedLegalUrl('https://mycarecoins.app/privacy', 'en'),
        'https://mycarecoins.app/privacy',
      );
    });

    test('inserts language prefix for es, fr, de', () {
      expect(
        localizedLegalUrl('https://mycarecoins.app/terms', 'es'),
        'https://mycarecoins.app/es/terms',
      );
      expect(
        localizedLegalUrl('https://mycarecoins.app/privacy', 'fr'),
        'https://mycarecoins.app/fr/privacy',
      );
      expect(
        localizedLegalUrl('https://mycarecoins.app/terms', 'de'),
        'https://mycarecoins.app/de/terms',
      );
    });

    test('returns original URL for unknown languages', () {
      expect(
        localizedLegalUrl('https://mycarecoins.app/terms', 'ja'),
        'https://mycarecoins.app/terms',
      );
      expect(
        localizedLegalUrl('https://mycarecoins.app/terms', 'it'),
        'https://mycarecoins.app/terms',
      );
    });

    test('preserves query parameters', () {
      expect(
        localizedLegalUrl('https://mycarecoins.app/terms?tab=1&ref=login', 'es'),
        'https://mycarecoins.app/es/terms?tab=1&ref=login',
      );
    });

    test('preserves explicit port', () {
      expect(
        localizedLegalUrl('https://mycarecoins.app:8080/privacy', 'es'),
        'https://mycarecoins.app:8080/es/privacy',
      );
      expect(
        localizedLegalUrl('http://localhost:3000/terms?tab=1', 'fr'),
        'http://localhost:3000/fr/terms?tab=1',
      );
    });
  });

  testWidgets('both links are labelled in every shipped language',
      (tester) async {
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

      for (final label in [l.legalTitle, l.legalPrivacyPolicy, l.legalTerms]) {
        expect(label.trim(), isNotEmpty,
            reason: 'empty legal label in ${locale.languageCode}');
      }
      expect(l.legalPrivacyPolicy, isNot(l.legalTerms),
          reason: 'the two links must be distinguishable in '
              '${locale.languageCode}');
      // The failure message has to name the document the user should open.
      expect(l.legalOpenFailed(kPrivacyPolicyUrl), contains(kPrivacyPolicyUrl));
    }
  });

  group('LoginScreen legal acceptance notice', () {
    Widget buildLoginScreen({
      required Locale locale,
      TextScaler textScaler = TextScaler.noScaling,
    }) {
      return ChangeNotifierProvider<AppState>.value(
        value: AppState(),
        child: MaterialApp(
          locale: locale,
          theme: buildAppTheme(),
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: Builder(
            builder: (context) {
              final mq = MediaQuery.of(context);
              return MediaQuery(
                data: mq.copyWith(textScaler: textScaler),
                child: const LoginScreen(),
              );
            },
          ),
        ),
      );
    }

    testWidgets('shows notice and link texts in English', (tester) async {
      await tester.pumpWidget(buildLoginScreen(locale: const Locale('en')));
      await tester.pumpAndSettle();

      expect(
        find.textContaining('Terms of use', findRichText: true),
        findsOneWidget,
      );
      expect(
        find.textContaining('Privacy policy', findRichText: true),
        findsOneWidget,
      );
      expect(
        find.textContaining('By continuing, you accept the', findRichText: true),
        findsOneWidget,
      );
      // The privacy policy is information, not something users accept.
      expect(
        find.textContaining('confirm you have read the', findRichText: true),
        findsOneWidget,
      );

      final richText = tester.widget<RichText>(
        find.textContaining('By continuing, you accept the', findRichText: true),
      );
      final spans = <TextSpan>[];
      richText.text.visitChildren((span) {
        if (span is TextSpan) spans.add(span);
        return true;
      });

      final termsSpan = spans.firstWhere((s) => s.text == 'Terms of use');
      expect(termsSpan.recognizer, isA<TapGestureRecognizer>());
      expect(termsSpan.semanticsLabel, 'Terms of use');

      final privacySpan = spans.firstWhere((s) => s.text == 'Privacy policy');
      expect(privacySpan.recognizer, isA<TapGestureRecognizer>());
      expect(privacySpan.semanticsLabel, 'Privacy policy');
    });

    testWidgets('shows notice and link texts in Spanish', (tester) async {
      await tester.pumpWidget(buildLoginScreen(locale: const Locale('es')));
      await tester.pumpAndSettle();

      expect(
        find.textContaining('Términos de uso', findRichText: true),
        findsOneWidget,
      );
      expect(
        find.textContaining('Política de privacidad', findRichText: true),
        findsOneWidget,
      );
      expect(
        find.textContaining('Al continuar, aceptas los', findRichText: true),
        findsOneWidget,
      );

      final richText = tester.widget<RichText>(
        find.textContaining('Al continuar, aceptas los', findRichText: true),
      );
      final spans = <TextSpan>[];
      richText.text.visitChildren((span) {
        if (span is TextSpan) spans.add(span);
        return true;
      });

      final termsSpan = spans.firstWhere((s) => s.text == 'Términos de uso');
      expect(termsSpan.recognizer, isA<TapGestureRecognizer>());
      expect(termsSpan.semanticsLabel, 'Términos de uso');

      final privacySpan = spans.firstWhere((s) => s.text == 'Política de privacidad');
      expect(privacySpan.recognizer, isA<TapGestureRecognizer>());
      expect(privacySpan.semanticsLabel, 'Política de privacidad');
    });

    testWidgets('pumping at 360x740 with 1.3x text scale raises no overflow',
        (tester) async {
      tester.view.physicalSize = const Size(360, 740);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      for (final locale in [const Locale('en'), const Locale('es')]) {
        await tester.pumpWidget(buildLoginScreen(
          locale: locale,
          textScaler: const TextScaler.linear(1.3),
        ));
        await tester.pumpAndSettle();

        expect(tester.takeException(), isNull,
            reason: 'no overflow at 1.3x text scale for ${locale.languageCode}');
      }
    });
  });
}
