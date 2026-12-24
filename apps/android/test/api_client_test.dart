import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/token_store.dart';

// These tests exercise the client's HTTP protocol handling (auth header, refresh, error envelope)
// with a scripted transport. Behaviour against the real backend is covered by live_backend_test.dart.

http.Response json(int status, Object body) => http.Response(jsonEncode(body), status, headers: {'content-type': 'application/json'});

Map<String, dynamic> tokenPair(String n) => {
      'accessToken': 'access-$n',
      'accessTokenExpiresIn': 900,
      'refreshToken': '00000000-0000-4000-8000-000000000000.refresh-$n',
      'refreshTokenExpiresAt': '2030-01-01T00:00:00Z',
    };

void main() {
  test('sends the bearer token and decodes JSON', () async {
    late http.Request seen;
    final client = ApiClient(
      baseUrl: 'https://api.test/api/v1',
      tokens: MemoryTokenStore(),
      httpClient: MockClient((req) async {
        seen = req;
        return json(200, {'ok': true});
      }),
    );
    await client.saveSession(tokenPair('1'));
    final res = await client.get('auth/me');
    expect(res, {'ok': true});
    expect(seen.headers['authorization'], 'Bearer access-1');
    expect(seen.url.toString(), 'https://api.test/api/v1/auth/me');
  });

  test('drops empty query parameters', () async {
    late Uri seen;
    final client = ApiClient(baseUrl: 'https://api.test/api/v1', tokens: MemoryTokenStore(), httpClient: MockClient((req) async {
      seen = req.url;
      return json(200, {});
    }));
    await client.get('villages', query: {'q': 'ram', 'stateCode': null, 'district': '', 'page': 1});
    expect(seen.queryParameters, {'q': 'ram', 'page': '1'});
  });

  test('parses the error envelope and validation details', () async {
    final client = ApiClient(baseUrl: 'https://api.test', tokens: MemoryTokenStore(), httpClient: MockClient((_) async {
      return json(400, {
        'statusCode': 400,
        'code': 'VALIDATION_FAILED',
        'message': 'Some fields are invalid',
        'details': [
          {'field': 'pinCode', 'errors': ['pinCode must be a 6-digit Indian PIN code']}
        ],
      });
    }));
    expect(
      () => client.post('villages', {}),
      throwsA(isA<ApiException>()
          .having((e) => e.code, 'code', 'VALIDATION_FAILED')
          .having((e) => e.userMessage, 'userMessage', 'pinCode must be a 6-digit Indian PIN code')),
    );
  });

  test('refreshes once on 401 and retries with the new token; concurrent calls share the refresh', () async {
    var refreshCalls = 0;
    final store = MemoryTokenStore();
    final client = ApiClient(
      baseUrl: 'https://api.test',
      tokens: store,
      httpClient: MockClient((req) async {
        if (req.url.path == '/auth/refresh') {
          refreshCalls++;
          await Future<void>.delayed(const Duration(milliseconds: 20));
          return json(200, tokenPair('2'));
        }
        return req.headers['authorization'] == 'Bearer access-2' ? json(200, {'path': req.url.path}) : json(401, {'code': 'UNAUTHENTICATED', 'message': 'expired'});
      }),
    );
    await client.saveSession(tokenPair('1'));
    final results = await Future.wait([client.get('a'), client.get('b'), client.get('c')]);
    expect(results.map((r) => r['path']), ['/a', '/b', '/c']);
    expect(refreshCalls, 1);
    expect(await store.readRefreshToken(), endsWith('refresh-2'));
  });

  test('clears the session and notifies when the refresh token is rejected', () async {
    final store = MemoryTokenStore();
    var expired = false;
    final client = ApiClient(
      baseUrl: 'https://api.test',
      tokens: store,
      httpClient: MockClient((req) async => req.url.path == '/auth/refresh'
          ? json(401, {'code': 'INVALID_REFRESH_TOKEN', 'message': 'Session expired'})
          : json(401, {'code': 'UNAUTHENTICATED', 'message': 'expired'})),
    )..onSessionExpired = () => expired = true;
    await client.saveSession(tokenPair('1'));
    await expectLater(client.get('auth/me'), throwsA(isA<ApiException>().having((e) => e.status, 'status', 401)));
    expect(expired, isTrue);
    expect(await store.readRefreshToken(), isNull);
  });

  test('does not try to refresh for OTP verification failures', () async {
    var refreshCalls = 0;
    final client = ApiClient(baseUrl: 'https://api.test', tokens: MemoryTokenStore(), httpClient: MockClient((req) async {
      if (req.url.path == '/auth/refresh') refreshCalls++;
      return json(401, {'code': 'OTP_INVALID', 'message': 'Incorrect OTP'});
    }));
    await expectLater(client.post('auth/verify-otp', {'phone': 'x', 'code': '000000'}), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'OTP_INVALID')));
    expect(refreshCalls, 0);
  });

  test('maps transport failures to a NETWORK error', () async {
    final client = ApiClient(baseUrl: 'https://api.test', tokens: MemoryTokenStore(), httpClient: MockClient((_) async => throw http.ClientException('offline')));
    await expectLater(client.get('villages'), throwsA(isA<ApiException>().having((e) => e.isNetwork, 'isNetwork', true)));
  });
}
