import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/token_store.dart';
import 'package:mana_village_cricket/main.dart';

http.Response json(int s, Object b) => http.Response(jsonEncode(b), s);

void main() {
  testWidgets('without a stored session the app goes from splash to login', (tester) async {
    final api = ApiClient(baseUrl: 'https://api.test', tokens: MemoryTokenStore(), httpClient: MockClient((_) async => json(401, {'code': 'UNAUTHENTICATED', 'message': 'x'})));
    await tester.pumpWidget(ManaVillageCricketApp(api: api));
    expect(find.text('Mana Village Cricket'), findsOneWidget); // splash
    await tester.pumpAndSettle();
    expect(find.text('Enter your mobile number'), findsOneWidget);
    expect(find.byKey(const Key('pinField')), findsOneWidget); // everyday login is mobile number + PIN
  });

  testWidgets('a restored session with an incomplete profile is sent to profile completion', (tester) async {
    final store = MemoryTokenStore();
    await store.writeRefreshToken('00000000-0000-4000-8000-000000000000.secret');
    final api = ApiClient(
      baseUrl: 'https://api.test',
      tokens: store,
      httpClient: MockClient((req) async {
        if (req.url.path == '/auth/refresh') {
          return json(200, {'accessToken': 'a', 'accessTokenExpiresIn': 900, 'refreshToken': '00000000-0000-4000-8000-000000000000.next', 'refreshTokenExpiresAt': '2030-01-01T00:00:00Z'});
        }
        if (req.url.path == '/auth/me') {
          return json(200, {
            'user': {'id': 'u1', 'phone': '+919876543210', 'fullName': null, 'email': null, 'status': 'ACTIVE', 'profileComplete': false, 'pinSet': true},
            'platformRoles': [],
            'permissions': [],
            'isPlatformAdmin': false,
          });
        }
        return json(404, {'code': 'NOT_FOUND', 'message': 'x'});
      }),
    );
    await tester.pumpWidget(ManaVillageCricketApp(api: api));
    await tester.pumpAndSettle();
    expect(find.text('Welcome!'), findsOneWidget);
    expect(find.text('Save and continue'), findsOneWidget);
  });
}
