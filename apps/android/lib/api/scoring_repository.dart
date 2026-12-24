import 'dart:math';

import 'api_client.dart';
import 'scoring_models.dart';

/// The score changed since the scorer last saw it (409 STALE_SCORE). Reload and try again.
class StaleScoreException extends ApiException {
  final int? lastSeq;
  StaleScoreException(ApiException e, this.lastSeq) : super(e.status, e.code, e.message, e.details);

  @override
  String get userMessage => 'The score changed; check and try again';
}

/// The user may not score (or correct) this innings now (403 SCORING_NOT_ALLOWED).
class ScoringNotAllowedException extends ApiException {
  ScoringNotAllowedException(ApiException e) : super(e.status, e.code, e.message, e.details);
}

/// The innings is already over (409 INNINGS_COMPLETE).
class InningsCompleteException extends ApiException {
  InningsCompleteException(ApiException e) : super(e.status, e.code, e.message, e.details);
}

/// The ball breaks a Law or a match rule (400 INVALID_DELIVERY); [message] says why.
class InvalidDeliveryException extends ApiException {
  InvalidDeliveryException(ApiException e) : super(e.status, e.code, e.message, e.details);
}

Never _mapScoringError(ApiException e) {
  switch (e.code) {
    case 'STALE_SCORE':
      final d = e.details;
      throw StaleScoreException(e, d is Map<String, dynamic> ? (d['lastSeq'] as num?)?.toInt() : null);
    case 'SCORING_NOT_ALLOWED':
      throw ScoringNotAllowedException(e);
    case 'INNINGS_COMPLETE':
      throw InningsCompleteException(e);
    case 'INVALID_DELIVERY':
      throw InvalidDeliveryException(e);
  }
  throw e;
}

final Random _random = Random.secure();

/// Random (version 4) UUID, e.g. "3b241101-e2bb-4255-8caf-4136c566a962".
String uuidV4([Random? random]) {
  final r = random ?? _random;
  final bytes = List<int>.generate(16, (_) => r.nextInt(256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}

/// Live scoring (Phase 4): score, scorecard, deliveries, retirements, undo, corrections and closing an innings.
/// Every write returns the new [ScoreState].
class ScoringRepository {
  final ApiClient api;

  /// Generates clientEventIds; replaceable in tests.
  final String Function() newEventId;

  ScoringRepository(this.api, {String Function()? newEventId}) : newEventId = newEventId ?? uuidV4;

  Future<ScoreState> _state(Future<dynamic> Function() call) async {
    try {
      return ScoreState.fromJson(await call() as Map<String, dynamic>);
    } on ApiException catch (e) {
      _mapScoringError(e);
    }
  }

  Future<ScoreState> getScore(String matchId) => _state(() => api.get('matches/$matchId/score'));

  Future<Scorecard> getScorecard(String matchId) async {
    try {
      return Scorecard.fromJson(await api.get('matches/$matchId/scorecard') as Map<String, dynamic>);
    } on ApiException catch (e) {
      _mapScoringError(e);
    }
  }

  /// Records one ball with a fresh clientEventId. Pass [expectedSeq] = `live.lastSeq`.
  /// Use the same [clientEventId] to retry a ball whose outcome is unknown.
  Future<ScoreState> recordDelivery(String matchId, String inningsId, DeliveryInput input, {required int expectedSeq, String? clientEventId}) =>
      _state(() => api.post('matches/$matchId/innings/$inningsId/balls', {
            'clientEventId': clientEventId ?? newEventId(),
            'expectedSeq': expectedSeq,
            ...input.toJson(),
          }));

  /// [kind]: RETIRED_HURT (may bat again) or RETIRED_OUT (a wicket).
  Future<ScoreState> retire(String matchId, String inningsId, {required String playerId, required String kind, required int expectedSeq}) =>
      _state(() => api.post('matches/$matchId/innings/$inningsId/retirements', {
            'clientEventId': newEventId(),
            'expectedSeq': expectedSeq,
            'playerId': playerId,
            'kind': kind,
          }));

  /// Undoes the latest event; [expectedSeq] is the `lastSeq` the user sees.
  Future<ScoreState> undo(String matchId, {required int expectedSeq, String? reason}) {
    final r = reason?.trim();
    return _state(() => api.post('matches/$matchId/undo', {'expectedSeq': expectedSeq, if (r != null && r.isNotEmpty) 'reason': r}));
  }

  Future<ScoreState> correct(String matchId, String eventId, CorrectionInput input) =>
      _state(() => api.post('matches/$matchId/balls/$eventId/corrections', input.toJson()));

  /// The controller closes the innings in progress early.
  Future<ScoreState> closeInnings(String matchId, String reason) =>
      _state(() => api.post('matches/$matchId/innings-transition', {'reason': reason.trim()}));
}
