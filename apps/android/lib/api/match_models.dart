// Phase 3 data models: matches and notifications (packages/shared-types, docs/api/openapi.json).

import 'models.dart';

DateTime? _date(dynamic v) => v == null ? null : DateTime.tryParse(v as String)?.toLocal();
String? _blank(String? s) => s == null || s.trim().isEmpty ? null : s.trim();

const matchStatusLabels = {
  'DRAFT': 'Awaiting opponent',
  'SCHEDULED': 'Scheduled',
  'TOSS_COMPLETED': 'Toss done',
  'LIVE': 'Live',
  'INNINGS_BREAK': 'Innings break',
  'COMPLETED': 'Completed',
  'ABANDONED': 'Abandoned',
  'CANCELLED': 'Cancelled',
  'INTERRUPTED': 'Interrupted',
};

const invitationStatusLabels = {
  'ACCEPTED': 'Accepted',
  'PENDING': 'Invitation pending',
  'DECLINED': 'Declined',
  'EXPIRED': 'Invitation expired',
};

String matchStatusLabel(String status) => matchStatusLabels[status] ?? status;

/// Match-level cricket rules (PRD §9.3).
class MatchRules {
  final int wideRuns;
  final int noBallRuns;
  final bool wideIsReball;
  final bool noBallIsReball;
  final bool freeHitOnNoBall;

  /// null = no limit.
  final int? maxOversPerBowler;
  final bool lastManStands;

  const MatchRules({
    this.wideRuns = 1,
    this.noBallRuns = 1,
    this.wideIsReball = true,
    this.noBallIsReball = true,
    this.freeHitOnNoBall = true,
    this.maxOversPerBowler,
    this.lastManStands = false,
  });

  factory MatchRules.fromJson(Map<String, dynamic>? j) {
    if (j == null) return const MatchRules();
    return MatchRules(
      wideRuns: (j['wideRuns'] as num?)?.toInt() ?? 1,
      noBallRuns: (j['noBallRuns'] as num?)?.toInt() ?? 1,
      wideIsReball: j['wideIsReball'] as bool? ?? true,
      noBallIsReball: j['noBallIsReball'] as bool? ?? true,
      freeHitOnNoBall: j['freeHitOnNoBall'] as bool? ?? true,
      maxOversPerBowler: (j['maxOversPerBowler'] as num?)?.toInt(),
      lastManStands: j['lastManStands'] as bool? ?? false,
    );
  }

  Map<String, dynamic> toJson() => {
        'wideRuns': wideRuns,
        'noBallRuns': noBallRuns,
        'wideIsReball': wideIsReball,
        'noBallIsReball': noBallIsReball,
        'freeHitOnNoBall': freeHitOnNoBall,
        'maxOversPerBowler': maxOversPerBowler,
        'lastManStands': lastManStands,
      };

  MatchRules copyWith({
    int? wideRuns,
    int? noBallRuns,
    bool? wideIsReball,
    bool? noBallIsReball,
    bool? freeHitOnNoBall,
    int? Function()? maxOversPerBowler,
    bool? lastManStands,
  }) =>
      MatchRules(
        wideRuns: wideRuns ?? this.wideRuns,
        noBallRuns: noBallRuns ?? this.noBallRuns,
        wideIsReball: wideIsReball ?? this.wideIsReball,
        noBallIsReball: noBallIsReball ?? this.noBallIsReball,
        freeHitOnNoBall: freeHitOnNoBall ?? this.freeHitOnNoBall,
        maxOversPerBowler: maxOversPerBowler != null ? maxOversPerBowler() : this.maxOversPerBowler,
        lastManStands: lastManStands ?? this.lastManStands,
      );

  /// Human summary, one rule per entry.
  List<String> get summary {
    String runs(int n) => '$n run${n == 1 ? '' : 's'}';
    final nb = [if (noBallIsReball) 're-bowled', if (freeHitOnNoBall) 'free hit'];
    return [
      'Wide: ${runs(wideRuns)}${wideIsReball ? ', re-bowled' : ''}',
      'No-ball: ${runs(noBallRuns)}${nb.isEmpty ? '' : ', ${nb.join(', ')}'}',
      maxOversPerBowler == null ? 'No over limit per bowler' : 'Max $maxOversPerBowler over${maxOversPerBowler == 1 ? '' : 's'} per bowler',
      if (lastManStands) 'Last man stands',
    ];
  }
}

/// Body of POST /matches.
class MatchInput {
  final String teamAId;
  final String teamBId;
  final DateTime scheduledAt;
  final String venue;
  final int overs;
  final String? title;
  final String? description;
  final int? playersPerSide;
  final int? maxGuestsPerTeam;
  final MatchRules? rules;
  final String? visibility;

  MatchInput({
    required this.teamAId,
    required this.teamBId,
    required this.scheduledAt,
    required this.venue,
    required this.overs,
    this.title,
    this.description,
    this.playersPerSide,
    this.maxGuestsPerTeam,
    this.rules,
    this.visibility,
  });

  Map<String, dynamic> toJson() => {
        'teamAId': teamAId,
        'teamBId': teamBId,
        'scheduledAt': scheduledAt.toUtc().toIso8601String(),
        'venue': venue.trim(),
        'overs': overs,
        if (_blank(title) != null) 'title': _blank(title),
        if (_blank(description) != null) 'description': _blank(description),
        'playersPerSide': ?playersPerSide,
        'maxGuestsPerTeam': ?maxGuestsPerTeam,
        if (rules != null) 'rules': rules!.toJson(),
        'visibility': ?visibility,
      };
}

/// A side in a match list item.
class MatchTeamRef {
  final String side;
  final String teamId;
  final String teamName;
  final String villageId;
  final String villageName;
  final String invitationStatus;

  MatchTeamRef.fromJson(Map<String, dynamic> j)
      : side = j['side'] as String,
        teamId = j['teamId'] as String,
        teamName = j['teamName'] as String,
        villageId = j['villageId'] as String? ?? '',
        villageName = j['villageName'] as String? ?? '',
        invitationStatus = j['invitationStatus'] as String? ?? 'ACCEPTED';
}

class MatchToss {
  final String wonBy;
  final String decision;
  final String? battingFirst;
  final DateTime? recordedAt;

  MatchToss.fromJson(Map<String, dynamic> j)
      : wonBy = j['wonBy'] as String,
        decision = j['decision'] as String,
        battingFirst = j['battingFirst'] as String?,
        recordedAt = _date(j['recordedAt']);
}

/// Item of GET /matches.
class MatchSummary {
  final String id;
  final String title;
  final String matchType;
  final String status;
  final String? statusReason;
  final DateTime? scheduledAt;
  final String venue;
  final int overs;
  final List<MatchTeamRef> teams;
  final MatchToss? toss;

  /// You manage the invited team and it has not answered yet.
  final bool awaitingMyResponse;

  MatchSummary.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        title = j['title'] as String? ?? '',
        matchType = j['matchType'] as String? ?? 'SAME_VILLAGE',
        status = j['status'] as String,
        statusReason = j['statusReason'] as String?,
        scheduledAt = _date(j['scheduledAt']),
        venue = j['venue'] as String? ?? '',
        overs = (j['overs'] as num?)?.toInt() ?? 0,
        teams = (j['teams'] as List? ?? const []).map((e) => MatchTeamRef.fromJson(e as Map<String, dynamic>)).toList(),
        toss = j['toss'] == null ? null : MatchToss.fromJson(j['toss'] as Map<String, dynamic>),
        awaitingMyResponse = j['awaitingMyResponse'] as bool? ?? false;

  bool get isInterVillage => matchType == 'INTER_VILLAGE';
  String get statusLabel => matchStatusLabel(status);
  String teamName(String side) => teams.where((t) => t.side == side).firstOrNull?.teamName ?? 'Team $side';
}

/// A player in a match squad (playing XI or substitute).
class MatchSquadEntry {
  final String playerId;
  final String displayName;
  final String primaryRole;
  final int? jerseyNumber;
  final bool isGuest;

  /// Set for guests from another village.
  final String? guestVillageName;
  final int? battingOrder;

  MatchSquadEntry.fromJson(Map<String, dynamic> j)
      : playerId = j['playerId'] as String,
        displayName = j['displayName'] as String,
        primaryRole = j['primaryRole'] as String? ?? '',
        jerseyNumber = (j['jerseyNumber'] as num?)?.toInt(),
        isGuest = j['isGuest'] as bool? ?? false,
        guestVillageName = j['guestVillageName'] as String?,
        battingOrder = (j['battingOrder'] as num?)?.toInt();
}

class MatchInvitation {
  final String status;
  final DateTime? expiresAt;
  final DateTime? respondedAt;
  final String? note;

  MatchInvitation.fromJson(Map<String, dynamic>? j)
      : status = j?['status'] as String? ?? 'ACCEPTED',
        expiresAt = _date(j?['expiresAt']),
        respondedAt = _date(j?['respondedAt']),
        note = j?['note'] as String?;
}

class MatchTeamDetail {
  final String side;
  final String teamId;
  final String teamName;
  final String villageId;
  final String villageName;
  final MatchInvitation invitation;
  final String? captainPlayerId;
  final String? wicketKeeperPlayerId;
  final List<MatchSquadEntry> playing;
  final List<MatchSquadEntry> substitutes;
  final PersonRef? scorer;

  MatchTeamDetail.fromJson(Map<String, dynamic> j)
      : side = j['side'] as String,
        teamId = j['teamId'] as String,
        teamName = j['teamName'] as String,
        villageId = j['villageId'] as String? ?? '',
        villageName = j['villageName'] as String? ?? '',
        invitation = MatchInvitation.fromJson(j['invitation'] as Map<String, dynamic>?),
        captainPlayerId = j['captainPlayerId'] as String?,
        wicketKeeperPlayerId = j['wicketKeeperPlayerId'] as String?,
        playing = (j['playing'] as List? ?? const []).map((e) => MatchSquadEntry.fromJson(e as Map<String, dynamic>)).toList(),
        substitutes = (j['substitutes'] as List? ?? const []).map((e) => MatchSquadEntry.fromJson(e as Map<String, dynamic>)).toList(),
        scorer = j['scorer'] == null
            ? null
            : PersonRef((j['scorer'] as Map<String, dynamic>)['userId'] as String, (j['scorer'] as Map<String, dynamic>)['displayName'] as String);
}

class ReadinessProblem {
  final String code;
  final String? side;
  final String stage;
  final String message;

  ReadinessProblem.fromJson(Map<String, dynamic> j)
      : code = j['code'] as String,
        side = j['side'] as String?,
        stage = j['stage'] as String? ?? 'TOSS',
        message = j['message'] as String? ?? j['code'] as String;
}

class MatchReadiness {
  final bool canToss;
  final bool canStart;
  final List<ReadinessProblem> problems;

  MatchReadiness.fromJson(Map<String, dynamic>? j)
      : canToss = j?['canToss'] as bool? ?? false,
        canStart = j?['canStart'] as bool? ?? false,
        problems = (j?['problems'] as List? ?? const []).map((e) => ReadinessProblem.fromJson(e as Map<String, dynamic>)).toList();
}

/// What the current user may do with the match.
class MatchViewer {
  final bool isOrganizer;
  final bool canControl;
  final List<String> canManageSides;
  final bool canRespond;
  final List<String> scorerForSides;

  MatchViewer.fromJson(Map<String, dynamic> j)
      : isOrganizer = j['isOrganizer'] as bool? ?? false,
        canControl = j['canControl'] as bool? ?? false,
        canManageSides = (j['canManageSides'] as List? ?? const []).cast<String>(),
        canRespond = j['canRespond'] as bool? ?? false,
        scorerForSides = (j['scorerForSides'] as List? ?? const []).cast<String>();
}

const officialRoleLabels = {'UMPIRE': 'Umpire', 'THIRD_UMPIRE': 'Third umpire', 'REFEREE': 'Referee'};

class MatchOfficial {
  final String role;
  final String displayName;
  final String? userId;
  MatchOfficial.fromJson(Map<String, dynamic> j)
      : role = j['role'] as String,
        displayName = j['displayName'] as String? ?? '',
        userId = j['userId'] as String?;
}

/// GET /matches/:id (also returned by every match action).
class MatchDetail {
  final String id;
  final String title;
  final String matchType;
  final String status;
  final String? statusReason;
  final DateTime? scheduledAt;
  final String venue;
  final int overs;
  final String? description;
  final int ballsPerOver;
  final int playersPerSide;
  final int maxGuestsPerTeam;
  final MatchRules rules;
  final String visibility;

  /// Public share link slug: `{WEB_BASE_URL}/m/{shareSlug}`.
  final String? shareSlug;
  final DateTime? startedAt;
  final PersonRef organizer;
  final List<MatchTeamDetail> teams;
  final MatchToss? toss;
  final List<MatchOfficial> officials;
  final MatchReadiness readiness;
  final MatchViewer? viewer;

  MatchDetail.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        title = j['title'] as String? ?? '',
        matchType = j['matchType'] as String? ?? 'SAME_VILLAGE',
        status = j['status'] as String,
        statusReason = j['statusReason'] as String?,
        scheduledAt = _date(j['scheduledAt']),
        venue = j['venue'] as String? ?? '',
        overs = (j['overs'] as num?)?.toInt() ?? 0,
        description = j['description'] as String?,
        ballsPerOver = (j['ballsPerOver'] as num?)?.toInt() ?? 6,
        playersPerSide = (j['playersPerSide'] as num?)?.toInt() ?? 11,
        maxGuestsPerTeam = (j['maxGuestsPerTeam'] as num?)?.toInt() ?? 2,
        rules = MatchRules.fromJson(j['rules'] as Map<String, dynamic>?),
        visibility = j['visibility'] as String? ?? 'PUBLIC',
        shareSlug = j['shareSlug'] as String?,
        startedAt = _date(j['startedAt']),
        organizer = PersonRef(
          (j['organizer'] as Map<String, dynamic>?)?['userId'] as String? ?? '',
          (j['organizer'] as Map<String, dynamic>?)?['displayName'] as String? ?? '',
        ),
        teams = (j['teams'] as List).map((e) => MatchTeamDetail.fromJson(e as Map<String, dynamic>)).toList(),
        toss = j['toss'] == null ? null : MatchToss.fromJson(j['toss'] as Map<String, dynamic>),
        officials = (j['officials'] as List? ?? const []).map((e) => MatchOfficial.fromJson(e as Map<String, dynamic>)).toList(),
        readiness = MatchReadiness.fromJson(j['readiness'] as Map<String, dynamic>?),
        viewer = j['viewer'] == null ? null : MatchViewer.fromJson(j['viewer'] as Map<String, dynamic>);

  bool get isInterVillage => matchType == 'INTER_VILLAGE';
  String get statusLabel => matchStatusLabel(status);
  MatchTeamDetail side(String s) => teams.firstWhere((t) => t.side == s);
}

/// Entry of GET /matches/:id/eligible-players (`squad[]` regulars and `guests[]`).
class EligiblePlayer {
  final String playerId;
  final String displayName;
  final String primaryRole;
  final int? jerseyNumber;
  final bool isGuest;
  final String villageName;

  /// Already in the other side's squad of this match (cannot be picked).
  final bool inOtherSquad;

  EligiblePlayer({
    required this.playerId,
    required this.displayName,
    this.primaryRole = '',
    this.jerseyNumber,
    this.isGuest = false,
    this.villageName = '',
    this.inOtherSquad = false,
  });

  EligiblePlayer.fromJson(Map<String, dynamic> j)
      : playerId = j['playerId'] as String,
        displayName = j['displayName'] as String,
        primaryRole = j['primaryRole'] as String? ?? '',
        jerseyNumber = (j['jerseyNumber'] as num?)?.toInt(),
        isGuest = j['isGuest'] as bool? ?? false,
        villageName = j['villageName'] as String? ?? '',
        inOtherSquad = j['inOtherSquad'] as bool? ?? false;

  /// A player already in the saved match squad (kept in the picker even when not listed).
  EligiblePlayer.fromSquad(MatchSquadEntry e, String teamVillageName)
      : playerId = e.playerId,
        displayName = e.displayName,
        primaryRole = e.primaryRole,
        jerseyNumber = e.jerseyNumber,
        isGuest = e.isGuest,
        villageName = e.guestVillageName ?? teamVillageName,
        inOtherSquad = false;
}

class EligiblePlayers {
  final List<EligiblePlayer> squad;
  final List<EligiblePlayer> guests;
  final int maxGuests;

  EligiblePlayers.fromJson(Map<String, dynamic> j)
      : squad = (j['squad'] as List? ?? const []).map((e) => EligiblePlayer.fromJson(e as Map<String, dynamic>)).toList(),
        guests = (j['guests'] as List? ?? const []).map((e) => EligiblePlayer.fromJson(e as Map<String, dynamic>)).toList(),
        maxGuests = (j['maxGuests'] as num?)?.toInt() ?? 2;
}

/// Body of POST /matches/:id/playing-xi.
class SquadInput {
  final String side;
  final List<String> playing;
  final List<String> substitutes;
  final String? captainPlayerId;
  final String? wicketKeeperPlayerId;

  SquadInput({required this.side, required this.playing, this.substitutes = const [], this.captainPlayerId, this.wicketKeeperPlayerId});

  Map<String, dynamic> toJson() => {
        'side': side,
        'playing': playing,
        'substitutes': substitutes,
        'captainPlayerId': captainPlayerId,
        'wicketKeeperPlayerId': wicketKeeperPlayerId,
      };
}

/// An in-app notification (GET /notifications).
class AppNotification {
  final String id;
  final String type;
  final String title;
  final String? body;
  final String? link;
  final String? entityType;
  final String? entityId;
  final bool read;
  final DateTime? createdAt;

  AppNotification({required this.id, required this.type, required this.title, this.body, this.link, this.entityType, this.entityId, required this.read, this.createdAt});

  factory AppNotification.fromJson(Map<String, dynamic> j) => AppNotification(
        id: j['id'] as String,
        type: j['type'] as String? ?? '',
        title: j['title'] as String? ?? '',
        body: j['body'] as String?,
        link: j['link'] as String?,
        entityType: j['entityType'] as String?,
        entityId: j['entityId'] as String?,
        read: j['read'] as bool? ?? false,
        createdAt: _date(j['createdAt']),
      );

  AppNotification markedRead() =>
      AppNotification(id: id, type: type, title: title, body: body, link: link, entityType: entityType, entityId: entityId, read: true, createdAt: createdAt);

  /// The in-app location to open, when the link points at a match (`/matches/<id>`).
  String? get matchLocation {
    final l = link;
    if (l == null) return null;
    final m = RegExp(r'^/matches/([0-9A-Za-z-]+)/?$').firstMatch(l);
    return m == null ? null : '/matches/${m.group(1)}';
  }
}

class NotificationPage extends Paged<AppNotification> {
  final int unread;
  NotificationPage(super.items, super.total, super.page, super.limit, this.unread);

  factory NotificationPage.fromJson(Map<String, dynamic> j) {
    final p = Paged.fromJson(j, AppNotification.fromJson);
    return NotificationPage(p.items, p.total, p.page, p.limit, (j['unread'] as num?)?.toInt() ?? 0);
  }
}
