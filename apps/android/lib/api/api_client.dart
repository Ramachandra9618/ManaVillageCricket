import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'token_store.dart';

/// Error returned by the API: { statusCode, code, message, details? }.
class ApiException implements Exception {
  final int status;
  final String code;
  final String message;
  final dynamic details;

  ApiException(this.status, this.code, this.message, [this.details]);

  bool get isNetwork => code == 'NETWORK';

  /// Human-readable message, expanding field validation errors.
  String get userMessage {
    if (code == 'VALIDATION_FAILED' && details is List) {
      return (details as List)
          .expand((d) => (d['errors'] as List? ?? const []).map((e) => e.toString()))
          .join('. ');
    }
    return message;
  }

  @override
  String toString() => 'ApiException($status, $code, $message)';
}

/// HTTP client for the Mana Village Cricket API.
///
/// Holds the access token in memory and the refresh token in [TokenStore].
/// On a 401 it refreshes once (single-flight across concurrent calls) and retries.
class ApiClient {
  final String baseUrl;
  final http.Client _http;
  final TokenStore tokens;
  String? _accessToken;
  Future<bool>? _refreshing;

  /// Called when the session can no longer be refreshed (user must log in again).
  void Function()? onSessionExpired;

  ApiClient({required this.baseUrl, required this.tokens, http.Client? httpClient}) : _http = httpClient ?? http.Client();

  bool get hasAccessToken => _accessToken != null;

  Future<void> saveSession(Map<String, dynamic> tokenPair) async {
    _accessToken = tokenPair['accessToken'] as String;
    await tokens.writeRefreshToken(tokenPair['refreshToken'] as String);
  }

  Future<void> clearSession() async {
    _accessToken = null;
    await tokens.clear();
  }

  Future<dynamic> get(String path, {Map<String, Object?>? query}) => _send('GET', path, query: query);
  Future<dynamic> post(String path, [Object? body]) => _send('POST', path, body: body ?? const {});
  Future<dynamic> patch(String path, Object body) => _send('PATCH', path, body: body);
  Future<dynamic> put(String path, Object body) => _send('PUT', path, body: body);
  Future<dynamic> delete(String path) => _send('DELETE', path);

  Uri _uri(String path, Map<String, Object?>? query) {
    final q = <String, String>{};
    query?.forEach((k, v) {
      if (v != null && v.toString().isNotEmpty) q[k] = v.toString();
    });
    final uri = Uri.parse('$baseUrl/${path.replaceFirst(RegExp(r'^/'), '')}');
    return q.isEmpty ? uri : uri.replace(queryParameters: q);
  }

  Future<dynamic> _send(String method, String path, {Map<String, Object?>? query, Object? body, bool retried = false}) async {
    final request = http.Request(method, _uri(path, query))
      ..headers['accept'] = 'application/json'
      ..headers['content-type'] = 'application/json';
    if (_accessToken != null) request.headers['authorization'] = 'Bearer $_accessToken';
    if (body != null) request.body = jsonEncode(body);

    http.Response res;
    try {
      res = await http.Response.fromStream(await _http.send(request).timeout(const Duration(seconds: 20)));
    } on TimeoutException {
      throw ApiException(0, 'NETWORK', 'The server is taking too long to respond. Check your connection.');
    } catch (_) {
      throw ApiException(0, 'NETWORK', 'Could not reach the server. Check your internet connection.');
    }

    // Login calls answer 401 for bad credentials; authenticated auth calls (me, logout, pin) may refresh.
    final isAuthCall = path.startsWith('auth/') && !const {'auth/me', 'auth/logout', 'auth/pin'}.contains(path);
    if (res.statusCode == 401 && !retried && !isAuthCall && !_isWrongCredentials(res)) {
      if (await refresh()) return _send(method, path, query: query, body: body, retried: true);
      onSessionExpired?.call();
    }
    if (res.statusCode == 204 || res.body.isEmpty) return null;
    final decoded = jsonDecode(utf8.decode(res.bodyBytes));
    if (res.statusCode >= 400) {
      final map = decoded is Map<String, dynamic> ? decoded : <String, dynamic>{};
      throw ApiException(res.statusCode, map['code'] as String? ?? 'UNKNOWN', map['message'] as String? ?? 'Something went wrong', map['details']);
    }
    return decoded;
  }

  /// A wrong PIN (e.g. the current PIN when changing it) is a 401 that must not end the session.
  bool _isWrongCredentials(http.Response res) {
    try {
      final j = jsonDecode(utf8.decode(res.bodyBytes));
      return j is Map && j['code'] == 'INVALID_CREDENTIALS';
    } catch (_) {
      return false;
    }
  }

  /// Rotates tokens using the stored refresh token. Concurrent callers share one request.
  Future<bool> refresh() {
    return _refreshing ??= _doRefresh().whenComplete(() => _refreshing = null);
  }

  Future<bool> _doRefresh() async {
    final refreshToken = await tokens.readRefreshToken();
    if (refreshToken == null) return false;
    try {
      final res = await _http.post(
        _uri('auth/refresh', null),
        headers: {'content-type': 'application/json', 'accept': 'application/json'},
        body: jsonEncode({'refreshToken': refreshToken}),
      );
      if (res.statusCode == 200) {
        await saveSession(jsonDecode(res.body) as Map<String, dynamic>);
        return true;
      }
      if (res.statusCode == 401) await clearSession();
      return false;
    } catch (_) {
      return false;
    }
  }
}
