import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/repositories.dart';
import 'package:mana_village_cricket/api/token_store.dart';
import 'package:mana_village_cricket/main.dart';

// Payloads follow the API contract: POST /auth/login-pin, POST /auth/pin, `user.pinSet`.

http.Response json(int s, Object b) => http.Response(jsonEncode(b), s);

Map<String, dynamic> tokens(Map<String, dynamic> user, {bool isNewUser = false}) => {
      'accessToken': 'access',
      'accessTokenExpiresIn': 900,
      'refreshToken': '00000000-0000-4000-8000-000000000000.secret',
      'refreshTokenExpiresAt': '2030-01-01T00:00:00Z',
      'isNewUser': isNewUser,
      'user': user,
    };

Map<String, dynamic> userJson({bool pinSet = true, bool profileComplete = true}) => {
      'id': 'u1',
      'phone': '+919876543210',
      'fullName': profileComplete ? 'Ravi Kumar' : null,
      'email': null,
      'status': 'ACTIVE',
      'profileComplete': profileComplete,
      'pinSet': pinSet,
    };

/// A small stateful stand-in for the auth endpoints (plus the empty lists the home screen loads).
class FakeBackend {
  bool pinSet;
  bool profileComplete;
  bool isNewUser;
  bool locked = false;
  bool signedIn;
  String pin = '2580';
  final pinBodies = <Map<String, dynamic>>[];
  final paths = <String>[];

  FakeBackend({this.pinSet = true, this.profileComplete = true, this.isNewUser = false, this.signedIn = false});

  http.Response handle(http.Request req) {
    final p = req.url.path;
    paths.add('${req.method} $p');
    final body = req.body.isEmpty ? const <String, dynamic>{} : jsonDecode(req.body) as Map<String, dynamic>;
    switch (p) {
      case '/auth/refresh':
        return signedIn ? json(200, tokens(user)) : json(401, {'code': 'INVALID_REFRESH_TOKEN', 'message': 'Session expired'});
      case '/auth/login-pin':
        if (locked) {
          return json(429, {
            'statusCode': 429,
            'code': 'PIN_LOCKED',
            'message': 'Too many wrong PINs. Try again in 15 minutes, or log in with an OTP.',
            'details': {'lockedUntil': '2030-01-01T00:00:00Z'},
          });
        }
        if (!pinSet || body['pin'] != pin) {
          return json(401, {'statusCode': 401, 'code': 'INVALID_CREDENTIALS', 'message': 'Mobile number or PIN is incorrect. New here, or no PIN yet? Continue with OTP.'});
        }
        signedIn = true;
        return json(200, tokens(user));
      case '/auth/send-otp':
        return json(200, {'phone': '+919876543210', 'resendAfterSeconds': 30, 'devOtp': null});
      case '/auth/verify-otp':
        signedIn = true;
        return json(200, tokens(user, isNewUser: isNewUser));
      case '/auth/me':
        return json(200, {'user': user, 'platformRoles': [], 'permissions': [], 'isPlatformAdmin': false});
      case '/auth/pin':
        pinBodies.add(body);
        final newPin = body['pin'] as String;
        if (newPin == '1111' || newPin == '1234') {
          return json(400, {'statusCode': 400, 'code': 'WEAK_PIN', 'message': 'This PIN is too easy to guess. Avoid repeated digits (1111) and runs (1234).'});
        }
        if (pinSet && body['currentPin'] != null && body['currentPin'] != pin) {
          return json(401, {'statusCode': 401, 'code': 'INVALID_CREDENTIALS', 'message': 'Your current PIN is incorrect'});
        }
        pin = newPin;
        pinSet = true;
        return json(200, {'pinSet': true});
      case '/users/me':
        profileComplete = true;
        return json(200, user);
      case '/matches':
        return json(200, {'items': [], 'total': 0, 'page': 1, 'limit': 5});
    }
    if (p.startsWith('/users/me/')) return json(200, []);
    if (p.startsWith('/notifications')) return json(200, {'items': [], 'total': 0, 'page': 1, 'limit': 20, 'unread': 0});
    return json(404, {'statusCode': 404, 'code': 'NOT_FOUND', 'message': 'Not found'});
  }

  Map<String, dynamic> get user => userJson(pinSet: pinSet, profileComplete: profileComplete);
}

Future<FakeBackend> startApp(WidgetTester tester, FakeBackend backend) async {
  final store = MemoryTokenStore();
  if (backend.signedIn) await store.writeRefreshToken('00000000-0000-4000-8000-000000000000.secret');
  final api = ApiClient(baseUrl: 'https://api.test', tokens: store, httpClient: MockClient((r) async => backend.handle(r)));
  await tester.pumpWidget(ManaVillageCricketApp(api: api));
  await tester.pumpAndSettle();
  return backend;
}

Future<void> enterOtp(WidgetTester tester) async {
  await tester.enterText(find.byKey(const Key('phoneField')), '9876543210');
  await tester.tap(find.text('Send code'));
  await tester.pumpAndSettle();
  await tester.enterText(find.byKey(const Key('otpField')), '123456');
  await tester.pumpAndSettle();
}

Future<void> choosePin(WidgetTester tester, String pin, [String? confirm]) async {
  await tester.enterText(find.byKey(const Key('newPinField')), pin);
  await tester.enterText(find.byKey(const Key('confirmPinField')), confirm ?? pin);
  await tester.pump();
  await tester.tap(find.text('Save PIN'));
  await tester.pumpAndSettle();
}

String fieldText(WidgetTester tester, String key) =>
    tester.widget<EditableText>(find.descendant(of: find.byKey(Key(key)), matching: find.byType(EditableText))).controller.text;

void main() {
  group('AuthRepository PIN calls', () {
    late List<http.Request> log;
    AuthRepository repo(http.Response Function(http.Request) h) {
      log = [];
      return AuthRepository(ApiClient(
        baseUrl: 'https://api.test',
        tokens: MemoryTokenStore(),
        httpClient: MockClient((r) async {
          log.add(r);
          return h(r);
        }),
      ));
    }

    test('loginWithPin posts phone, PIN and device, saves the session and parses pinSet', () async {
      final auth = repo((_) => json(200, tokens(userJson())));
      final user = await auth.loginWithPin(' 9876543210 ', '2580');
      expect(log.single.url.path, '/auth/login-pin');
      expect(jsonDecode(log.single.body), {'phone': '9876543210', 'pin': '2580', 'deviceName': 'Android app'});
      expect(user.pinSet, isTrue);
      expect(auth.api.hasAccessToken, isTrue);
      expect(await auth.api.tokens.readRefreshToken(), '00000000-0000-4000-8000-000000000000.secret');
    });

    test('a user without pinSet in the payload has no PIN', () async {
      final auth = repo((_) => json(200, tokens({...userJson()}..remove('pinSet'))));
      expect((await auth.loginWithPin('9876543210', '2580')).pinSet, isFalse);
    });

    test('loginWithPin maps INVALID_CREDENTIALS, PIN_LOCKED and ACCOUNT_SUSPENDED without refreshing', () async {
      for (final (status, code) in [(401, 'INVALID_CREDENTIALS'), (429, 'PIN_LOCKED'), (403, 'ACCOUNT_SUSPENDED')]) {
        final auth = repo((_) => json(status, {'statusCode': status, 'code': code, 'message': 'm', 'details': {'lockedUntil': '2030-01-01T00:00:00Z'}}));
        await expectLater(auth.loginWithPin('9876543210', '0000'), throwsA(isA<ApiException>().having((e) => e.code, 'code', code).having((e) => e.status, 'status', status)));
        expect(log.map((r) => r.url.path), ['/auth/login-pin']);
      }
    });

    test('setPin sends only the PIN for a first PIN or a reset, and currentPin when changing', () async {
      final auth = repo((_) => json(200, {'pinSet': true}));
      await auth.setPin('2580');
      await auth.setPin('3691', currentPin: '2580');
      expect(log.map((r) => '${r.method} ${r.url.path}'), ['POST /auth/pin', 'POST /auth/pin']);
      expect(jsonDecode(log[0].body), {'pin': '2580'});
      expect(jsonDecode(log[1].body), {'pin': '3691', 'currentPin': '2580'});
    });

    test('setPin maps WEAK_PIN and CURRENT_PIN_REQUIRED; a wrong current PIN does not end the session', () async {
      for (final code in ['WEAK_PIN', 'CURRENT_PIN_REQUIRED']) {
        final auth = repo((_) => json(400, {'statusCode': 400, 'code': code, 'message': 'm'}));
        await expectLater(auth.setPin('1111'), throwsA(isA<ApiException>().having((e) => e.code, 'code', code)));
      }
      var expired = false;
      final auth = repo((r) => json(401, {'statusCode': 401, 'code': 'INVALID_CREDENTIALS', 'message': 'Your current PIN is incorrect'}));
      auth.api.onSessionExpired = () => expired = true;
      await expectLater(auth.setPin('3691', currentPin: '0000'), throwsA(isA<ApiException>().having((e) => e.message, 'message', 'Your current PIN is incorrect')));
      expect(log.map((r) => r.url.path), ['/auth/pin']); // no refresh attempt
      expect(expired, isFalse);
    });
  });

  group('PIN login and OTP sign-up', () {
    testWidgets('mobile number + PIN logs in and goes home', (tester) async {
      final backend = await startApp(tester, FakeBackend());
      expect(find.text('Log in'), findsWidgets);
      await tester.enterText(find.byKey(const Key('phoneField')), '9876543210');
      await tester.enterText(find.byKey(const Key('pinField')), '2580');
      await tester.tap(find.widgetWithText(FilledButton, 'Log in'));
      await tester.pumpAndSettle();
      expect(find.text('Mana Village Cricket'), findsOneWidget); // home
      expect(backend.paths, contains('POST /auth/login-pin'));
      expect(backend.paths, isNot(contains('POST /auth/send-otp')));
    });

    testWidgets('a wrong PIN shows the server message and clears the PIN', (tester) async {
      await startApp(tester, FakeBackend());
      await tester.enterText(find.byKey(const Key('phoneField')), '9876543210');
      await tester.enterText(find.byKey(const Key('pinField')), '1357');
      await tester.tap(find.widgetWithText(FilledButton, 'Log in'));
      await tester.pumpAndSettle();
      expect(find.text('Mobile number or PIN is incorrect. New here, or no PIN yet? Continue with OTP.'), findsOneWidget);
      expect(fieldText(tester, 'pinField'), isEmpty);
      expect(find.byKey(const Key('useOtpButton')), findsNothing);
    });

    testWidgets('PIN validation: a 4-digit PIN is required before calling the API', (tester) async {
      final backend = await startApp(tester, FakeBackend());
      await tester.enterText(find.byKey(const Key('phoneField')), '9876543210');
      await tester.enterText(find.byKey(const Key('pinField')), '12');
      await tester.tap(find.widgetWithText(FilledButton, 'Log in'));
      await tester.pumpAndSettle();
      expect(find.text('Enter your 4-digit PIN'), findsOneWidget);
      expect(backend.paths, isNot(contains('POST /auth/login-pin')));
    });

    testWidgets('a locked PIN offers OTP login, which logs in without a new PIN', (tester) async {
      final backend = await startApp(tester, FakeBackend()..locked = true);
      await tester.enterText(find.byKey(const Key('phoneField')), '9876543210');
      await tester.enterText(find.byKey(const Key('pinField')), '2580');
      await tester.tap(find.widgetWithText(FilledButton, 'Log in'));
      await tester.pumpAndSettle();
      expect(find.text('Too many wrong PINs. Try again in 15 minutes, or log in with an OTP.'), findsOneWidget);
      await tester.tap(find.byKey(const Key('useOtpButton')));
      await tester.pumpAndSettle();
      expect(find.text('Log in with OTP'), findsOneWidget);
      expect(find.byKey(const Key('pinField')), findsNothing);
      expect(fieldText(tester, 'phoneField'), '9876543210'); // number kept
      await tester.tap(find.text('Send code'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('otpField')), '123456');
      await tester.pumpAndSettle();
      expect(find.text('Mana Village Cricket'), findsOneWidget); // home: the account already has a PIN
      expect(backend.pinBodies, isEmpty);
    });

    testWidgets('sign up with OTP, then create a PIN, then complete the profile', (tester) async {
      final backend = await startApp(tester, FakeBackend(pinSet: false, profileComplete: false, isNewUser: true));
      await tester.tap(find.text('New here? Sign up with OTP'));
      await tester.pumpAndSettle();
      expect(find.text('Sign up'), findsOneWidget);
      await enterOtp(tester);
      expect(find.text('Create your login PIN'), findsOneWidget);

      await choosePin(tester, '2580', '2581');
      expect(find.text('The two PINs do not match'), findsOneWidget);
      expect(backend.pinBodies, isEmpty);

      await choosePin(tester, '2580');
      expect(backend.pinBodies.single, {'pin': '2580'});
      expect(find.text('Welcome!'), findsOneWidget); // profile completion
      await tester.enterText(find.byKey(const Key('nameField')), 'Ravi Kumar');
      await tester.tap(find.text('Save and continue'));
      await tester.pumpAndSettle();
      expect(find.text('Mana Village Cricket'), findsOneWidget);
    });

    testWidgets('a weak PIN shows the server explanation and stays on the screen', (tester) async {
      final backend = await startApp(tester, FakeBackend(pinSet: false, isNewUser: true));
      await tester.tap(find.text('New here? Sign up with OTP'));
      await tester.pumpAndSettle();
      await enterOtp(tester);
      await choosePin(tester, '1111');
      expect(find.text('This PIN is too easy to guess. Avoid repeated digits (1111) and runs (1234).'), findsOneWidget);
      expect(find.text('Create your login PIN'), findsOneWidget);
      expect(backend.pinSet, isFalse);
    });

    testWidgets('forgot PIN: OTP, then choose a new PIN without the old one, then home', (tester) async {
      final backend = await startApp(tester, FakeBackend());
      await tester.tap(find.text('Forgot PIN?'));
      await tester.pumpAndSettle();
      expect(find.text('Reset your PIN'), findsOneWidget);
      await enterOtp(tester);
      expect(find.text('Choose a new PIN'), findsOneWidget);
      expect(find.text('Not now'), findsNothing);
      await choosePin(tester, '3691');
      expect(backend.pinBodies.single, {'pin': '3691'});
      expect(backend.pin, '3691');
      expect(find.text('Mana Village Cricket'), findsOneWidget);
    });

    testWidgets('the router sends a signed-in user without a PIN to create one; "Not now" lets them through', (tester) async {
      await startApp(tester, FakeBackend(pinSet: false, signedIn: true));
      expect(find.text('Create your login PIN'), findsOneWidget);
      await tester.tap(find.text('Not now'));
      await tester.pumpAndSettle();
      expect(find.text('Mana Village Cricket'), findsOneWidget);
    });

    testWidgets('a restored session with a PIN goes straight home', (tester) async {
      await startApp(tester, FakeBackend(signedIn: true));
      expect(find.text('Create your login PIN'), findsNothing);
      expect(find.text('Mana Village Cricket'), findsOneWidget);
    });
  });

  group('profile PIN settings', () {
    Future<void> openProfile(WidgetTester tester) async {
      await tester.tap(find.byTooltip('Profile & settings'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.byKey(const Key('savePinButton')), 200, scrollable: find.byType(Scrollable).first);
    }

    testWidgets('change PIN needs the current PIN and reports other devices were logged out', (tester) async {
      final backend = await startApp(tester, FakeBackend(signedIn: true));
      await openProfile(tester);
      expect(find.text('Change PIN'), findsWidgets);
      await tester.enterText(find.byKey(const Key('currentPinField')), '0000');
      await tester.enterText(find.byKey(const Key('profileNewPinField')), '3691');
      await tester.enterText(find.byKey(const Key('profileConfirmPinField')), '3691');
      await tester.pump();
      await tester.tap(find.byKey(const Key('savePinButton')));
      await tester.pumpAndSettle();
      expect(find.text('Your current PIN is incorrect'), findsOneWidget);
      expect(find.text('Profile & settings'), findsOneWidget); // still signed in

      await tester.enterText(find.byKey(const Key('currentPinField')), '2580');
      await tester.enterText(find.byKey(const Key('profileNewPinField')), '3691');
      await tester.enterText(find.byKey(const Key('profileConfirmPinField')), '3691');
      await tester.pump();
      await tester.tap(find.byKey(const Key('savePinButton')));
      await tester.pumpAndSettle();
      expect(find.text('PIN changed. Your other devices were logged out.'), findsOneWidget);
      expect(backend.pinBodies.last, {'pin': '3691', 'currentPin': '2580'});
      expect(backend.pin, '3691');
    });

    testWidgets('an account without a PIN can create one from the profile', (tester) async {
      final backend = await startApp(tester, FakeBackend(pinSet: false, signedIn: true));
      await tester.tap(find.text('Not now'));
      await tester.pumpAndSettle();
      await openProfile(tester);
      expect(find.text('Create a login PIN'), findsOneWidget);
      expect(find.byKey(const Key('currentPinField')), findsNothing);
      await tester.enterText(find.byKey(const Key('profileNewPinField')), '2580');
      await tester.enterText(find.byKey(const Key('profileConfirmPinField')), '2580');
      await tester.pump();
      await tester.tap(find.byKey(const Key('savePinButton')));
      await tester.pumpAndSettle();
      expect(backend.pinBodies.single, {'pin': '2580'});
      expect(find.text('PIN created. Log in with your mobile number and this PIN from now on.'), findsOneWidget);
      expect(find.text('Change PIN'), findsWidgets);
    });
  });
}
