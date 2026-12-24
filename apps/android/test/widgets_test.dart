import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/repositories.dart';
import 'package:mana_village_cricket/api/token_store.dart';
import 'package:mana_village_cricket/screens/login_screen.dart';
import 'package:mana_village_cricket/screens/village_register_screen.dart';
import 'package:mana_village_cricket/state/session.dart';
import 'package:provider/provider.dart';

Widget harness(Widget child, ApiClient api) {
  final auth = AuthRepository(api);
  return MultiProvider(
    providers: [
      Provider.value(value: auth),
      Provider.value(value: VillageRepository(api)),
      Provider.value(value: PlayerRepository(api)),
      Provider.value(value: TeamRepository(api)),
      ChangeNotifierProvider(create: (_) => SessionController(auth)),
    ],
    child: MaterialApp(home: child),
  );
}

ApiClient scripted(http.Response Function(http.Request) handler) =>
    ApiClient(baseUrl: 'https://api.test', tokens: MemoryTokenStore(), httpClient: MockClient((r) async => handler(r)));

http.Response json(int s, Object b) => http.Response(jsonEncode(b), s);

const states = [
  {'code': 'TG', 'name': 'Telangana', 'type': 'STATE'},
  {'code': 'AP', 'name': 'Andhra Pradesh', 'type': 'STATE'},
];

/// Reference lists (GET /reference/...), or null for any other request.
http.Response? referenceData(http.Request req) {
  final p = req.url.path;
  if (p.endsWith('reference/states')) return json(200, states);
  if (p.endsWith('reference/states/TG/districts')) return json(200, [{'code': 514, 'name': 'Nalgonda'}, {'code': 696, 'name': 'Suryapet'}]);
  if (p.endsWith('reference/states/AP/districts')) return json(200, [{'code': 506, 'name': 'Guntur'}]);
  if (p.endsWith('reference/districts/514/mandals')) return json(200, [{'code': 4664, 'name': 'Miryalaguda'}, {'code': 4636, 'name': 'Nakrekal'}]);
  return null;
}

void main() {
  testWidgets('login validates the phone number before calling the API', (tester) async {
    var calls = 0;
    await tester.pumpWidget(harness(const LoginScreen(), scripted((r) {
      if (r.url.path != '/auth/options') calls++;
      return json(200, {});
    })));
    await tester.pumpAndSettle(); // GET /auth/options: no phoneVerification, so the SMS flows
    await tester.tap(find.text('New here? Sign up with OTP'));
    await tester.pump();
    await tester.enterText(find.byKey(const Key('phoneField')), '12345');
    await tester.tap(find.text('Send code'));
    await tester.pump();
    expect(find.text('Enter a valid mobile number'), findsOneWidget);
    expect(calls, 0);
  });

  testWidgets('login shows the API error message (e.g. cooldown)', (tester) async {
    await tester.pumpWidget(harness(const LoginScreen(), scripted((_) => json(429, {'statusCode': 429, 'code': 'OTP_COOLDOWN', 'message': 'Please wait before requesting another OTP'}))));
    await tester.pumpAndSettle(); // GET /auth/options fails too: falls back to the SMS flows
    await tester.tap(find.text('New here? Sign up with OTP'));
    await tester.pump();
    await tester.enterText(find.byKey(const Key('phoneField')), '9876543210');
    await tester.tap(find.text('Send code'));
    await tester.pumpAndSettle();
    expect(find.text('Please wait before requesting another OTP'), findsOneWidget);
  });

  Future<void> fillRegistration(WidgetTester tester) async {
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('villageState')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Telangana').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('villageDistrict')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Nalgonda').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('villageMandal')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Miryalaguda').last);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byKey(const Key('villageName')));
    await tester.enterText(find.byKey(const Key('villageName')), 'Rampur');
    await tester.scrollUntilVisible(find.byKey(const Key('registerButton')), 200, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.byKey(const Key('registerButton')));
    await tester.pumpAndSettle();
  }

  testWidgets('district and mandal lists follow the chosen state and district', (tester) async {
    await tester.pumpWidget(harness(const VillageRegisterScreen(), scripted((req) => referenceData(req) ?? json(404, {'code': 'NOT_FOUND', 'message': 'x'}))));
    await tester.pumpAndSettle();
    expect(find.text('Select a state first'), findsOneWidget);
    expect(find.text('Select a district first'), findsOneWidget);
    // Location first, narrowing down to the village: state, district, mandal, gram panchayat, then the village name.
    final order = ['villageState', 'villageDistrict', 'villageMandal', 'villageGp', 'villageName'].map((k) => tester.getTopLeft(find.byKey(Key(k))).dy).toList();
    expect(order, [...order]..sort());

    await tester.tap(find.byKey(const Key('villageState')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Telangana').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('villageDistrict')));
    await tester.pumpAndSettle();
    expect(find.text('Suryapet'), findsWidgets);
    expect(find.text('Guntur'), findsNothing);
    await tester.tap(find.text('Nalgonda').last);
    await tester.pumpAndSettle();
    expect(find.text('Select mandal'), findsOneWidget);

    // Another state clears the district and mandal and offers that state's districts.
    await tester.tap(find.byKey(const Key('villageState')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Andhra Pradesh').last);
    await tester.pumpAndSettle();
    expect(find.text('Nalgonda'), findsNothing);
    expect(find.text('Select district'), findsOneWidget);
    expect(find.text('Select a district first'), findsOneWidget);
  });

  testWidgets('an exact duplicate shows the existing village and membership options', (tester) async {
    await tester.pumpWidget(harness(const VillageRegisterScreen(), scripted((req) {
      final ref = referenceData(req);
      if (ref != null) return ref;
      return json(409, {
        'statusCode': 409,
        'code': 'VILLAGE_EXACT_DUPLICATE',
        'message': 'This village is already registered.',
        'details': {
          'existingVillage': {
            'id': 'v1',
            'name': 'Rampur',
            'stateCode': 'TG',
            'stateName': 'Telangana',
            'district': 'Nalgonda',
            'mandal': 'Miryalaguda',
            'status': 'ACTIVE',
            'ownerDisplayName': 'Ravi Kumar',
            'memberCount': 4,
          },
          'actions': ['REQUEST_MEMBERSHIP', 'REQUEST_ADMIN_ACCESS', 'REPORT_OWNERSHIP_ISSUE'],
        },
      });
    })));
    await fillRegistration(tester);
    expect(find.byKey(const Key('existingVillage')), findsOneWidget);
    expect(find.text('Village admin: Ravi Kumar'), findsOneWidget);
    expect(find.text('Request membership'), findsOneWidget);
    expect(find.text('Request admin access'), findsOneWidget);
    expect(find.text('Report ownership issue'), findsOneWidget);
  });

  testWidgets('a possible duplicate requires explicit confirmation before submitting for review', (tester) async {
    final bodies = <Map<String, dynamic>>[];
    await tester.pumpWidget(harness(const VillageRegisterScreen(), scripted((req) {
      final ref = referenceData(req);
      if (ref != null) return ref;
      bodies.add(jsonDecode(req.body) as Map<String, dynamic>);
      return json(409, {
        'statusCode': 409,
        'code': 'VILLAGE_POSSIBLE_DUPLICATE',
        'message': 'Similar villages exist',
        'details': {
          'candidates': [
            {
              'village': {'id': 'v2', 'name': 'Ramapuram', 'stateCode': 'TG', 'stateName': 'Telangana', 'district': 'Nalgonda', 'mandal': 'Miryalaguda', 'status': 'ACTIVE'},
              'score': 0.8,
              'reasons': ['SIMILAR_NAME', 'SAME_MANDAL'],
              'distanceKm': null,
            }
          ],
        },
      });
    })));
    await fillRegistration(tester);
    await tester.scrollUntilVisible(find.text('Ramapuram'), 200, scrollable: find.byType(Scrollable).first);
    expect(find.byKey(const Key('possibleDuplicates')), findsOneWidget);
    final submit = find.widgetWithText(FilledButton, 'Submit for verification');
    final scrollable = find.byType(Scrollable).first;
    await tester.scrollUntilVisible(submit, 200, scrollable: scrollable);
    expect(tester.widget<FilledButton>(submit).onPressed, isNull);

    await tester.scrollUntilVisible(find.byKey(const Key('confirmNotDuplicate')), -100, scrollable: scrollable);
    await tester.tap(find.byKey(const Key('confirmNotDuplicate')));
    await tester.pump();
    await tester.scrollUntilVisible(submit, 200, scrollable: scrollable);
    expect(tester.widget<FilledButton>(submit).onPressed, isNotNull);
    await tester.tap(submit);
    await tester.pumpAndSettle();
    expect(bodies.last['confirmNotDuplicate'], isTrue);
    expect(bodies.last['districtCode'], 514);
    expect(bodies.last['mandalCode'], 4664);
  });
}
