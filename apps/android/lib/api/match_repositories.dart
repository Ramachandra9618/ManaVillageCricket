import 'api_client.dart';
import 'match_models.dart';
import 'models.dart';
import 'stats_repository.dart' show ymd;

/// Toss or start was refused: [problems] lists what is missing (same shape as `readiness.problems`).
class MatchNotReadyException extends ApiException {
  final List<ReadinessProblem> problems;
  MatchNotReadyException(ApiException e, this.problems) : super(e.status, e.code, e.message, e.details);

  @override
  String get userMessage => problems.isEmpty ? message : '$message:\n${problems.map((p) => '• ${p.message}').join('\n')}';
}

/// The invitation was already answered, declined or has expired.
class InvitationClosedException extends ApiException {
  final String? invitationStatus;
  InvitationClosedException(ApiException e, this.invitationStatus) : super(e.status, e.code, e.message, e.details);

  @override
  String get userMessage {
    switch (invitationStatus) {
      case 'EXPIRED':
        return 'This invitation has expired. The organiser can invite another team.';
      case 'DECLINED':
        return 'This invitation was already declined.';
      case 'ACCEPTED':
        return 'This invitation was already accepted.';
      default:
        return message;
    }
  }
}

/// Squads and details are locked after the toss, or the match is closed.
class MatchLockedException extends ApiException {
  MatchLockedException(ApiException e) : super(e.status, e.code, e.message, e.details);

  @override
  String get userMessage => '$message. Changes are no longer possible at this stage.';
}

/// Turns Phase 3 error codes into typed exceptions with readable messages.
Never _mapError(ApiException e) {
  final details = e.details is Map<String, dynamic> ? e.details as Map<String, dynamic> : const <String, dynamic>{};
  switch (e.code) {
    case 'MATCH_NOT_READY':
      final list = details['problems'] as List? ?? const [];
      throw MatchNotReadyException(e, list.map((p) => ReadinessProblem.fromJson(p as Map<String, dynamic>)).toList());
    case 'INVITATION_CLOSED':
      throw InvitationClosedException(e, details['invitationStatus'] as String?);
    case 'MATCH_LOCKED':
      throw MatchLockedException(e);
  }
  throw e;
}

class MatchRepository {
  final ApiClient api;
  MatchRepository(this.api);

  Future<T> _guard<T>(Future<T> Function() fn) async {
    try {
      return await fn();
    } on ApiException catch (e) {
      _mapError(e);
    }
  }

  Future<MatchDetail> _detail(Future<dynamic> call) => _guard(() async => MatchDetail.fromJson(await call as Map<String, dynamic>));

  /// GET /matches. [when]: UPCOMING | LIVE | RESULTS | ALL. [mine] includes drafts and invitations.
  /// Search: [q] matches title, team, village or venue; [matchType] SAME_VILLAGE | INTER_VILLAGE; [from]/[to] are inclusive dates.
  Future<Paged<MatchSummary>> list({
    String? when,
    String? teamId,
    String? villageId,
    bool mine = false,
    String? q,
    String? playerId,
    String? matchType,
    DateTime? from,
    DateTime? to,
    int page = 1,
    int limit = 20,
  }) async {
    final j = await api.get('matches', query: {
      'when': when,
      'teamId': teamId,
      'villageId': villageId,
      if (mine) 'mine': 'true',
      'q': q?.trim(),
      'playerId': playerId,
      'matchType': matchType,
      'from': ymd(from),
      'to': ymd(to),
      'page': page,
      'limit': limit,
    });
    return Paged.fromJson(j as Map<String, dynamic>, MatchSummary.fromJson);
  }

  Future<MatchDetail> get(String id) => _detail(api.get('matches/$id'));

  Future<MatchDetail> create(MatchInput input) => _detail(api.post('matches', input.toJson()));

  /// Side B accepts or declines (with a reason) the invitation.
  Future<MatchDetail> respond(String id, {required bool accept, String? note}) {
    final n = note?.trim();
    return _detail(api.post('matches/$id/respond', {'action': accept ? 'ACCEPT' : 'DECLINE', if (n != null && n.isNotEmpty) 'note': n}));
  }

  /// PATCH /matches/:id with only the changed fields (title, scheduledAt, venue, overs, playersPerSide, maxGuestsPerTeam, ...).
  Future<MatchDetail> update(String id, Map<String, dynamic> changes) => _detail(api.patch('matches/$id', changes));

  /// Replaces the officials. Each entry: `{role: UMPIRE | THIRD_UMPIRE | REFEREE, displayName}`.
  Future<MatchDetail> setOfficials(String id, List<Map<String, dynamic>> officials) => _detail(api.post('matches/$id/officials', {'officials': officials}));

  Future<MatchDetail> changeOpponent(String id, String teamId) => _detail(api.post('matches/$id/opponent', {'teamId': teamId}));

  Future<MatchDetail> setSquad(String id, SquadInput input) => _detail(api.post('matches/$id/playing-xi', input.toJson()));

  /// The side's team squad, plus guest candidates from any village when [q] is given.
  Future<EligiblePlayers> eligiblePlayers(String id, String side, {String? q}) => _guard(() async {
        final j = await api.get('matches/$id/eligible-players', query: {'side': side, 'q': q?.trim()});
        return EligiblePlayers.fromJson(j as Map<String, dynamic>);
      });

  /// Someone with no player profile, added by name as a guest for [side]. Similar names in that team's village
  /// come back as [GuestSimilarNames] first; repeat with [confirmNotDuplicate] once checked.
  Future<NewGuestResult> addGuest(String id, String side, String displayName, {bool confirmNotDuplicate = false}) async {
    try {
      final j = await api.post('matches/$id/guests', {'side': side, 'displayName': displayName.trim(), if (confirmNotDuplicate) 'confirmNotDuplicate': true});
      return GuestAdded(EligiblePlayer.fromJson(j as Map<String, dynamic>));
    } on ApiException catch (e) {
      if (e.code == 'PLAYER_POSSIBLE_DUPLICATE') {
        final list = (e.details is Map ? (e.details as Map)['candidates'] as List? : null) ?? const [];
        return GuestSimilarNames(list.map((c) => (c as Map)['displayName'] as String).toList());
      }
      _mapError(e);
    }
  }

  /// Suggested scorers; [q] is a name, or a mobile number to find any registered user.
  Future<List<ScorerCandidate>> scorerCandidates(String id, String side, {String? q}) => _guard(() async {
        final j = await api.get('matches/$id/scorer-candidates', query: {'side': side, 'q': q?.trim()});
        return (j as List).map((e) => ScorerCandidate.fromJson(e as Map<String, dynamic>)).toList();
      });

  Future<MatchDetail> assignScorer(String id, String side, String userId) => _detail(api.post('matches/$id/scorers', {'side': side, 'userId': userId}));

  Future<MatchDetail> toss(String id, {required String wonBy, required String decision}) =>
      _detail(api.post('matches/$id/toss', {'wonBy': wonBy, 'decision': decision}));

  Future<MatchDetail> start(String id) => _detail(api.post('matches/$id/start'));

  /// [action]: CANCEL | ABANDON | INTERRUPT | RESUME. A reason is required except for RESUME.
  Future<MatchDetail> changeStatus(String id, String action, {String? reason}) {
    final r = reason?.trim();
    return _detail(api.post('matches/$id/status', {'action': action, if (r != null && r.isNotEmpty) 'reason': r}));
  }

  /// A short-lived ticket to join the match's live updates (anyone who can view the match; 404 otherwise).
  Future<String> liveTicket(String id) async => ((await api.post('matches/$id/live-ticket')) as Map<String, dynamic>)['ticket'] as String;

  /// Resolves a share link slug (`/m/{slug}`) to the match id (404 if unknown or not visible).
  Future<String> resolveShareSlug(String slug) async => ((await api.get('matches/share/${Uri.encodeComponent(slug)}')) as Map<String, dynamic>)['matchId'] as String;
}

class NotificationRepository {
  final ApiClient api;
  NotificationRepository(this.api);

  Future<NotificationPage> list({bool unreadOnly = false, int page = 1, int limit = 30}) async {
    final j = await api.get('notifications', query: {if (unreadOnly) 'unread': 'true', 'page': page, 'limit': limit});
    return NotificationPage.fromJson(j as Map<String, dynamic>);
  }

  Future<int> unreadCount() async => ((await api.get('notifications/unread-count') as Map<String, dynamic>)['unread'] as num).toInt();

  /// Marks [ids] as read, or every notification when [ids] is null. Returns the remaining unread count.
  Future<int> markRead([List<String>? ids]) async {
    final j = await api.post('notifications/read', {'ids': ?ids});
    return j is Map<String, dynamic> ? (j['unread'] as num?)?.toInt() ?? 0 : 0;
  }
}

/// Result of adding a brand-new guest from the squad picker.
sealed class NewGuestResult {}

class GuestAdded extends NewGuestResult {
  final EligiblePlayer player;
  GuestAdded(this.player);
}

/// Players with similar names already exist in that team's village.
class GuestSimilarNames extends NewGuestResult {
  final List<String> names;
  GuestSimilarNames(this.names);
}
