import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/models.dart';
import 'package:mana_village_cricket/api/repositories.dart';
import 'package:mana_village_cricket/api/token_store.dart';
import 'package:image_picker/image_picker.dart';
import 'package:mana_village_cricket/main.dart';
import 'package:mana_village_cricket/screens/profile_photo.dart';

import 'stats_widgets_test.dart' show playerDetail;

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

Map<String, dynamic> userJson({bool pinSet = true, bool profileComplete = true, String? photo}) => {
      'profileImageUrl': photo,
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

  /// GET /auth/options answer ("none" or "sms"); null answers 404 like an older server.
  String? phoneVerification;

  /// "none" mode: whether the number already has an account (POST /auth/signup), and the admin's reset code.
  bool registered = true;
  String resetCode = '482913';
  final signupBodies = <Map<String, dynamic>>[];
  final resetBodies = <Map<String, dynamic>>[];

  /// The profile photo path, and the uploaded photos (base64).
  String? photo;
  final photoUploads = <String>[];

  /// Members who have a player profile in v1 (user id -> player id), and the "Add as player" requests.
  final playerOf = <String, String>{'u3': 'p3'};
  final playerBodies = <Map<String, dynamic>>[];

  FakeBackend({this.pinSet = true, this.profileComplete = true, this.isNewUser = false, this.signedIn = false});

  http.Response handle(http.Request req) {
    final p = req.url.path;
    paths.add('${req.method} $p');
    final body = req.body.isEmpty ? const <String, dynamic>{} : jsonDecode(req.body) as Map<String, dynamic>;
    switch (p) {
      case '/auth/options':
        if (phoneVerification == null) break;
        return json(200, {'phoneVerification': phoneVerification});
      case '/auth/signup':
        signupBodies.add(body);
        if (registered) {
          return json(409, {
            'statusCode': 409,
            'code': 'PHONE_REGISTERED',
            'message': 'This number is already registered. Log in with your PIN, or ask your village admin for a PIN reset code.',
          });
        }
        if (body['pin'] == '1111') return json(400, {'statusCode': 400, 'code': 'WEAK_PIN', 'message': 'This PIN is too easy to guess. Avoid repeated digits (1111) and runs (1234).'});
        registered = signedIn = pinSet = profileComplete = true;
        pin = body['pin'] as String;
        return json(201, tokens(user, isNewUser: true));
      case '/auth/reset-pin':
        resetBodies.add(body);
        if (body['code'] != resetCode) {
          return json(401, {
            'statusCode': 401,
            'code': 'INVALID_CREDENTIALS',
            'message': 'The mobile number or reset code is wrong, or the code has expired. Ask your village admin for a new code.',
          });
        }
        pin = body['pin'] as String;
        pinSet = signedIn = true;
        return json(200, tokens(user));
      case '/villages/v1/members':
        return json(200, {
          'items': [
            member('u1', 'Ravi Kumar', 'OWNER', playerOf['u1']),
            member('u2', 'Suresh Reddy', null, playerOf['u2']),
            member('u3', 'Anil Rao', 'ADMIN', playerOf['u3']),
          ],
          'total': 3,
          'page': 1,
          'limit': 50,
        });
      case '/users/me/photo':
        if (req.method == 'PUT') {
          photoUploads.add(body['image'] as String);
          photo = 'users/u1/photo?v=${photoUploads.length}';
        } else {
          photo = null;
        }
        return json(200, user);
      case '/villages/v1/players':
        playerBodies.add(body);
        final userId = body['memberUserId'] as String;
        playerOf[userId] = 'p-$userId';
        return json(201, {...playerDetail, 'id': 'p-$userId', 'displayName': 'Suresh Reddy', 'isLinked': true});
      case '/villages/v1/members/u2/pin-reset':
        return json(200, {'code': '482913', 'expiresAt': '2030-01-02T10:30:00Z', 'userId': 'u2', 'displayName': 'Suresh Reddy'});
      case '/villages/v1/members/u3/pin-reset':
        return json(403, {'statusCode': 403, 'code': 'FORBIDDEN', 'message': 'Only the village owner can reset the PIN of another admin.'});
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
          return json(401, {'statusCode': 401, 'code': 'INVALID_CREDENTIALS', 'message': 'Mobile number or PIN is incorrect. New here? Create an account. Forgot your PIN? Ask your village admin.'});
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

  Map<String, dynamic> get user => userJson(pinSet: pinSet, profileComplete: profileComplete, photo: photo);

  static Map<String, dynamic> member(String id, String name, String? role, [String? playerId]) => {
        'playerId': playerId,
        'membershipId': 'm-$id',
        'user': {'id': id, 'displayName': name},
        'status': 'APPROVED',
        'adminRole': role,
        'requestMessage': null,
        'requestedAt': '2026-01-01T00:00:00Z',
      };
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
      expect(find.text('Mobile number or PIN is incorrect. New here? Create an account. Forgot your PIN? Ask your village admin.'), findsOneWidget);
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

  group('no-SMS repository calls', () {
    late List<http.Request> log;
    ApiClient client(http.Response Function(http.Request) h) {
      log = [];
      return ApiClient(
        baseUrl: 'https://api.test',
        tokens: MemoryTokenStore(),
        httpClient: MockClient((r) async {
          log.add(r);
          return h(r);
        }),
      );
    }

    test('phoneVerification reads GET /auth/options; anything but "none" means SMS', () async {
      for (final (answer, expected) in [('none', 'none'), ('sms', 'sms'), ('other', 'sms')]) {
        final auth = AuthRepository(client((_) => json(200, {'phoneVerification': answer})));
        expect(await auth.phoneVerification(), expected);
        expect(log.single.method, 'GET');
        expect(log.single.url.path, '/auth/options');
      }
    });

    test('signUp posts number, name, PIN and device, saves the session and returns a complete user with a PIN', () async {
      final auth = AuthRepository(client((_) => json(201, tokens(userJson(), isNewUser: true))));
      final user = await auth.signUp(phone: ' 9876543210 ', fullName: ' Ravi Kumar ', pin: '2580');
      expect(log.single.method, 'POST');
      expect(log.single.url.path, '/auth/signup');
      expect(jsonDecode(log.single.body), {'phone': '9876543210', 'fullName': 'Ravi Kumar', 'pin': '2580', 'deviceName': 'Android app'});
      expect(user.profileComplete, isTrue);
      expect(user.pinSet, isTrue);
      expect(auth.api.hasAccessToken, isTrue);
      expect(await auth.api.tokens.readRefreshToken(), '00000000-0000-4000-8000-000000000000.secret');
    });

    test('signUp maps PHONE_REGISTERED, WEAK_PIN, VALIDATION_FAILED and PHONE_VERIFICATION_OFF', () async {
      for (final (status, code) in [(409, 'PHONE_REGISTERED'), (400, 'WEAK_PIN'), (400, 'VALIDATION_FAILED'), (403, 'PHONE_VERIFICATION_OFF')]) {
        final auth = AuthRepository(client((_) => json(status, {'statusCode': status, 'code': code, 'message': 'm'})));
        await expectLater(auth.signUp(phone: '9876543210', fullName: 'Ravi', pin: '2580'),
            throwsA(isA<ApiException>().having((e) => e.code, 'code', code).having((e) => e.status, 'status', status)));
        expect(auth.api.hasAccessToken, isFalse);
      }
    });

    test('resetPinWithCode posts number, code, new PIN and device, and saves the session', () async {
      final auth = AuthRepository(client((_) => json(200, tokens(userJson()))));
      await auth.resetPinWithCode(phone: '9876543210', code: ' 482913 ', pin: '3691');
      expect(log.single.url.path, '/auth/reset-pin');
      expect(jsonDecode(log.single.body), {'phone': '9876543210', 'code': '482913', 'pin': '3691', 'deviceName': 'Android app'});
      expect(auth.api.hasAccessToken, isTrue);
    });

    test('a wrong reset code is a 401 INVALID_CREDENTIALS without a refresh attempt; WEAK_PIN is mapped', () async {
      var expired = false;
      final api = client((_) => json(401, {'statusCode': 401, 'code': 'INVALID_CREDENTIALS', 'message': 'The mobile number or reset code is wrong'}));
      api.onSessionExpired = () => expired = true;
      await expectLater(AuthRepository(api).resetPinWithCode(phone: '9876543210', code: '000000', pin: '3691'),
          throwsA(isA<ApiException>().having((e) => e.code, 'code', 'INVALID_CREDENTIALS').having((e) => e.status, 'status', 401)));
      expect(log.map((r) => r.url.path), ['/auth/reset-pin']);
      expect(expired, isFalse);
      final weak = AuthRepository(client((_) => json(400, {'statusCode': 400, 'code': 'WEAK_PIN', 'message': 'm'})));
      await expectLater(weak.resetPinWithCode(phone: '9876543210', code: '482913', pin: '1111'), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'WEAK_PIN')));
    });

    test('issuePinReset posts to the member route and parses the code; a refusal keeps the server message', () async {
      final villages = VillageRepository(client((_) => json(200, {'code': '482913', 'expiresAt': '2030-01-02T10:30:00Z', 'userId': 'u2', 'displayName': 'Suresh Reddy'})));
      final r = await villages.issuePinReset('v1', 'u2');
      expect('${log.single.method} ${log.single.url.path}', 'POST /villages/v1/members/u2/pin-reset');
      expect(r.code, '482913');
      expect(r.userId, 'u2');
      expect(r.displayName, 'Suresh Reddy');
      expect(r.expiresAt, DateTime.utc(2030, 1, 2, 10, 30).toLocal());

      for (final (status, code) in [(403, 'FORBIDDEN'), (404, 'NOT_FOUND')]) {
        final denied = VillageRepository(client((_) => json(status, {'statusCode': status, 'code': code, 'message': 'You cannot reset your own PIN here.'})));
        await expectLater(denied.issuePinReset('v1', 'u1'),
            throwsA(isA<ApiException>().having((e) => e.status, 'status', status).having((e) => e.message, 'message', 'You cannot reset your own PIN here.')));
      }
    });
  });

  group('sign-up and forgot PIN without SMS', () {
    Future<void> fillNoSmsForm(WidgetTester tester, {String? name, String? code, required String pin, String? confirm}) async {
      await tester.enterText(find.byKey(const Key('phoneField')), '9876543210');
      if (name != null) await tester.enterText(find.byKey(const Key('signupNameField')), name);
      if (code != null) await tester.enterText(find.byKey(const Key('resetCodeField')), code);
      await tester.enterText(find.byKey(const Key('choosePinField')), pin);
      await tester.enterText(find.byKey(const Key('repeatPinField')), confirm ?? pin);
    }

    testWidgets('the login screen offers "Create an account" instead of OTP sign-up', (tester) async {
      final backend = await startApp(tester, FakeBackend()..phoneVerification = 'none');
      expect(find.text('New here? Create an account'), findsOneWidget);
      expect(find.text('New here? Sign up with OTP'), findsNothing);
      expect(find.text('Forgot PIN?'), findsOneWidget);
      expect(backend.paths, contains('GET /auth/options'));
    });

    testWidgets('create an account with name and PIN goes straight home', (tester) async {
      final backend = await startApp(tester, FakeBackend(pinSet: false, profileComplete: false)
        ..phoneVerification = 'none'
        ..registered = false);
      await tester.tap(find.text('New here? Create an account'));
      await tester.pumpAndSettle();
      expect(find.text('Create your account'), findsOneWidget);
      expect(find.text('Choose a 4-digit PIN'), findsOneWidget);

      await fillNoSmsForm(tester, name: 'Ravi Kumar', pin: '2580', confirm: '2581');
      await tester.tap(find.text('Create account'));
      await tester.pumpAndSettle();
      expect(find.text('The two PINs do not match'), findsOneWidget);
      expect(backend.signupBodies, isEmpty);

      await fillNoSmsForm(tester, name: 'Ravi Kumar', pin: '2580');
      await tester.tap(find.text('Create account'));
      await tester.pumpAndSettle();
      expect(backend.signupBodies.single, {'phone': '9876543210', 'fullName': 'Ravi Kumar', 'pin': '2580', 'deviceName': 'Android app'});
      // An optional photo is offered once; Skip goes home.
      expect(find.text('Add a photo?'), findsOneWidget);
      await tester.tap(find.byKey(const Key('photoSkip')));
      await tester.pumpAndSettle();
      expect(backend.photoUploads, isEmpty);
      expect(find.text('Mana Village Cricket'), findsOneWidget); // home: no create-PIN or profile step
      expect(find.text('Create your login PIN'), findsNothing);
      expect(find.text('Welcome!'), findsNothing);
      expect(backend.paths, isNot(contains('POST /auth/send-otp')));
    });

    testWidgets('after sign-up a photo can be added from the gallery, then Continue goes home; it can be removed from the profile', (tester) async {
      photoSource = (source) async => source == ImageSource.gallery ? [0xff, 0xd8, 0xff, 0xe0] : null;
      addTearDown(() => photoSource = pickShrunkPhoto);
      final backend = await startApp(tester, FakeBackend(pinSet: false, profileComplete: false)
        ..phoneVerification = 'none'
        ..registered = false);
      await tester.tap(find.text('New here? Create an account'));
      await tester.pumpAndSettle();
      await fillNoSmsForm(tester, name: 'Ravi Kumar', pin: '2580');
      await tester.tap(find.text('Create account'));
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('choosePhoto')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('photoGallery')));
      await tester.pumpAndSettle();
      expect(backend.photoUploads, [base64Encode([0xff, 0xd8, 0xff, 0xe0])]);
      expect(find.text('Change photo'), findsOneWidget);
      await tester.tap(find.byKey(const Key('photoContinue')));
      await tester.pumpAndSettle();
      expect(find.text('Mana Village Cricket'), findsOneWidget);

      GoRouter.of(tester.element(find.byType(Scaffold).first)).push('/profile');
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.byKey(const Key('removePhoto')), 200);
      await tester.tap(find.byKey(const Key('removePhoto')));
      await tester.pumpAndSettle();
      expect(backend.photo, isNull);
      expect(find.text('Add a photo'), findsOneWidget);
    });

    testWidgets('an already registered number shows the server explanation', (tester) async {
      await startApp(tester, FakeBackend()..phoneVerification = 'none');
      await tester.tap(find.text('New here? Create an account'));
      await tester.pumpAndSettle();
      await fillNoSmsForm(tester, name: 'Ravi Kumar', pin: '2580');
      await tester.tap(find.text('Create account'));
      await tester.pumpAndSettle();
      expect(find.text('This number is already registered. Log in with your PIN, or ask your village admin for a PIN reset code.'), findsOneWidget);
      expect(find.text('Create your account'), findsOneWidget);
      expect(fieldText(tester, 'choosePinField'), isEmpty);
    });

    testWidgets('a weak PIN at sign-up shows the server explanation', (tester) async {
      await startApp(tester, FakeBackend(pinSet: false)
        ..phoneVerification = 'none'
        ..registered = false);
      await tester.tap(find.text('New here? Create an account'));
      await tester.pumpAndSettle();
      await fillNoSmsForm(tester, name: 'Ravi Kumar', pin: '1111');
      await tester.tap(find.text('Create account'));
      await tester.pumpAndSettle();
      expect(find.text('This PIN is too easy to guess. Avoid repeated digits (1111) and runs (1234).'), findsOneWidget);
    });

    testWidgets('forgot PIN: the reset code from an admin and a new PIN log in and go home', (tester) async {
      final backend = await startApp(tester, FakeBackend()..phoneVerification = 'none');
      await tester.tap(find.text('Forgot PIN?'));
      await tester.pumpAndSettle();
      expect(find.text('Forgot your PIN?'), findsOneWidget);
      expect(find.textContaining('Ask your village admin to open your village'), findsOneWidget);
      expect(find.text('Reset code from your admin'), findsOneWidget);
      expect(find.text('Send code'), findsNothing);

      await fillNoSmsForm(tester, code: '482913', pin: '3691');
      await tester.tap(find.text('Set new PIN'));
      await tester.pumpAndSettle();
      expect(backend.resetBodies.single, {'phone': '9876543210', 'code': '482913', 'pin': '3691', 'deviceName': 'Android app'});
      expect(backend.pin, '3691');
      expect(find.text('Mana Village Cricket'), findsOneWidget);
      expect(find.text('Choose a new PIN'), findsNothing);
    });

    testWidgets('a wrong reset code shows the server message and stays on the screen', (tester) async {
      final backend = await startApp(tester, FakeBackend()..phoneVerification = 'none');
      await tester.tap(find.text('Forgot PIN?'));
      await tester.pumpAndSettle();
      await fillNoSmsForm(tester, code: '111111', pin: '3691');
      await tester.tap(find.text('Set new PIN'));
      await tester.pumpAndSettle();
      expect(find.text('The mobile number or reset code is wrong, or the code has expired. Ask your village admin for a new code.'), findsOneWidget);
      expect(find.text('Forgot your PIN?'), findsOneWidget);
      expect(backend.pin, '2580');
    });

    testWidgets('a 6-digit code is required before calling the API', (tester) async {
      final backend = await startApp(tester, FakeBackend()..phoneVerification = 'none');
      await tester.tap(find.text('Forgot PIN?'));
      await tester.pumpAndSettle();
      await fillNoSmsForm(tester, code: '123', pin: '3691');
      await tester.tap(find.text('Set new PIN'));
      await tester.pumpAndSettle();
      expect(find.text('Enter the 6-digit code'), findsOneWidget);
      expect(backend.resetBodies, isEmpty);
    });

    testWidgets('in "sms" mode sign-up and forgot PIN still use an OTP', (tester) async {
      final backend = await startApp(tester, FakeBackend(pinSet: false, isNewUser: true)..phoneVerification = 'sms');
      expect(find.text('New here? Create an account'), findsNothing);
      await tester.tap(find.text('Forgot PIN?'));
      await tester.pumpAndSettle();
      expect(find.text('Reset your PIN'), findsOneWidget);
      expect(find.byKey(const Key('resetCodeField')), findsNothing);
      await tester.tap(find.text('Already have a PIN? Log in'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('New here? Sign up with OTP'));
      await tester.pumpAndSettle();
      await enterOtp(tester);
      expect(find.text('Create your login PIN'), findsOneWidget);
      expect(backend.paths, containsAll(['POST /auth/send-otp', 'POST /auth/verify-otp']));
      expect(backend.signupBodies, isEmpty);
    });
  });

  group('village admin PIN reset', () {
    Future<FakeBackend> openMembers(WidgetTester tester) async {
      final backend = await startApp(tester, FakeBackend(signedIn: true));
      GoRouter.of(tester.element(find.byType(Scaffold).first)).push('/villages/v1/requests');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Members'));
      await tester.pumpAndSettle();
      return backend;
    }

    /// Opens a member's action menu (Add as player, Reset PIN, Suspend).
    Future<void> openMenu(WidgetTester tester, String userId) async {
      await tester.tap(find.byKey(Key('memberMenu-$userId')));
      await tester.pumpAndSettle();
    }

    testWidgets('Reset PIN shows the one-time code and how to pass it on; not offered for yourself or the owner', (tester) async {
      final backend = await openMembers(tester);
      await openMenu(tester, 'u1');
      expect(find.byKey(const Key('resetPin-u1')), findsNothing); // yourself, the owner
      await tester.tapAt(Offset.zero);
      await tester.pumpAndSettle();
      await openMenu(tester, 'u2');
      await tester.tap(find.byKey(const Key('resetPin-u2')));
      await tester.pumpAndSettle();
      expect(backend.paths, contains('POST /villages/v1/members/u2/pin-reset'));
      expect(find.text('PIN reset code for Suresh Reddy'), findsOneWidget);
      expect(find.text('482913'), findsOneWidget);
      expect(find.textContaining('Tell Suresh Reddy this code, in person or by phone.'), findsOneWidget);
      expect(find.textContaining('It works once and expires'), findsOneWidget);
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      expect(find.text('PIN reset code for Suresh Reddy'), findsNothing);
    });

    testWidgets('a refused reset shows the server explanation', (tester) async {
      await openMembers(tester);
      await openMenu(tester, 'u3');
      await tester.tap(find.byKey(const Key('resetPin-u3')));
      await tester.pumpAndSettle();
      expect(find.text('Only the village owner can reset the PIN of another admin.'), findsOneWidget);
      expect(find.byType(AlertDialog), findsNothing);
    });

    testWidgets('Add as player makes a member a player linked to their account; members who are players show a badge', (tester) async {
      final backend = await openMembers(tester);
      expect(find.text('Player'), findsOneWidget); // Anil Rao already is
      await openMenu(tester, 'u3');
      expect(find.byKey(const Key('addAsPlayer-u3')), findsNothing);
      await tester.tapAt(Offset.zero);
      await tester.pumpAndSettle();

      await openMenu(tester, 'u2');
      await tester.tap(find.byKey(const Key('addAsPlayer-u2')));
      await tester.pumpAndSettle();
      expect(backend.playerBodies.single, {'memberUserId': 'u2'});
      expect(find.text('Suresh Reddy is now a player.'), findsOneWidget);
      expect(find.text('Player'), findsNWidgets(2));
    });

    test('PinResetCode parses the API payload into local time', () {
      final r = PinResetCode.fromJson({'code': '000123', 'expiresAt': '2030-01-02T10:30:00Z', 'userId': 'u2', 'displayName': 'Suresh'});
      expect(r.code, '000123');
      expect(r.expiresAt.isUtc, isFalse);
    });
  });
}
