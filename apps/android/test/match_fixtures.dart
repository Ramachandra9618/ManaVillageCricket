// Match payloads following the documented API contract (docs/api/API_CONTRACTS.md "Matches (Phase 3)", packages/shared-types).

Map<String, Object?> squadEntry(String id, String name, {int? order, bool guest = false, String? guestVillage, String role = 'BATTER'}) => {
      'playerId': id,
      'displayName': name,
      'primaryRole': role,
      'jerseyNumber': null,
      'isGuest': guest,
      'guestVillageName': guestVillage,
      'battingOrder': order,
    };

Map<String, Object?> matchTeam(
  String side, {
  String invitation = 'ACCEPTED',
  String? note,
  List<Map<String, Object?>> playing = const [],
  List<Map<String, Object?>> substitutes = const [],
  String? captain,
  String? keeper,
  Map<String, Object?>? scorer,
}) =>
    {
      'side': side,
      'teamId': side == 'A' ? 't1' : 't2',
      'teamName': side == 'A' ? 'Rampur Lions' : 'Kondapur Kings',
      'villageId': side == 'A' ? 'v1' : 'v2',
      'villageName': side == 'A' ? 'Rampur' : 'Kondapur',
      'invitation': {'status': invitation, 'expiresAt': invitation == 'PENDING' ? '2027-01-12T09:30:00.000Z' : null, 'respondedAt': null, 'note': note},
      'captainPlayerId': captain,
      'wicketKeeperPlayerId': keeper,
      'playing': playing,
      'substitutes': substitutes,
      'scorer': scorer,
    };

Map<String, Object?> matchDetail({
  String id = 'm1',
  String status = 'SCHEDULED',
  String matchType = 'INTER_VILLAGE',
  Map<String, Object?>? viewer,
  bool canToss = false,
  bool canStart = false,
  List<Map<String, Object?>> problems = const [],
  Map<String, Object?>? teamA,
  Map<String, Object?>? teamB,
  Map<String, Object?>? toss,
  int playersPerSide = 11,
  int maxGuests = 2,
}) =>
    {
      'id': id,
      'title': 'Rampur Lions vs Kondapur Kings',
      'matchType': matchType,
      'status': status,
      'statusReason': null,
      'scheduledAt': '2027-01-14T04:00:00.000Z',
      'venue': 'ZP High School Ground',
      'overs': 10,
      'description': null,
      'ballsPerOver': 6,
      'playersPerSide': playersPerSide,
      'maxGuestsPerTeam': maxGuests,
      'rules': {'wideRuns': 1, 'noBallRuns': 1, 'wideIsReball': true, 'noBallIsReball': true, 'freeHitOnNoBall': true, 'maxOversPerBowler': 2, 'lastManStands': false},
      'visibility': 'PUBLIC',
      'shareSlug': 'abc123',
      'startedAt': null,
      'createdAt': '2026-12-24T10:00:00.000Z',
      'organizer': {'userId': 'u1', 'displayName': 'Ravi Kumar'},
      'teams': [teamA ?? matchTeam('A'), teamB ?? matchTeam('B')],
      'toss': toss,
      'officials': [
        {'role': 'UMPIRE', 'displayName': 'Venkat Rao', 'userId': null}
      ],
      'readiness': {'canToss': canToss, 'canStart': canStart, 'problems': problems},
      'viewer': viewer,
    };

Map<String, Object?> viewerJson({bool organizer = false, bool control = false, List<String> sides = const [], bool respond = false}) => {
      'isOrganizer': organizer,
      'canControl': control,
      'canManageSides': sides,
      'canRespond': respond,
      'scorerForSides': <String>[],
    };

Map<String, Object?> matchSummary(String id, {String status = 'SCHEDULED', bool awaiting = false, String invitation = 'ACCEPTED'}) => {
      'id': id,
      'title': 'Match $id',
      'matchType': 'INTER_VILLAGE',
      'status': status,
      'statusReason': null,
      'scheduledAt': '2027-01-14T04:00:00.000Z',
      'venue': 'ZP High School Ground',
      'overs': 10,
      'teams': [
        {'side': 'A', 'teamId': 't1', 'teamName': 'Rampur Lions', 'villageId': 'v1', 'villageName': 'Rampur', 'invitationStatus': 'ACCEPTED'},
        {'side': 'B', 'teamId': 't2', 'teamName': 'Kondapur Kings', 'villageId': 'v2', 'villageName': 'Kondapur', 'invitationStatus': invitation},
      ],
      'toss': null,
      'awaitingMyResponse': awaiting,
    };

Map<String, Object?> notificationJson(String id, {bool read = false, String? link = '/matches/m1'}) => {
      'id': id,
      'type': 'MATCH_INVITATION',
      'title': 'Rampur Lions invited Kondapur Kings',
      'body': 'Accept or decline before 12 Jan.',
      'link': link,
      'entityType': 'match',
      'entityId': 'm1',
      'read': read,
      'createdAt': '2026-12-24T10:00:00.000Z',
    };
