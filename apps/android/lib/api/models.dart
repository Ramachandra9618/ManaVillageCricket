// Data models matching the API contract (packages/shared-types, docs/api/openapi.json).

DateTime? _date(dynamic v) => v == null ? null : DateTime.tryParse(v as String)?.toLocal();
double? _double(dynamic v) => v == null ? null : (v as num).toDouble();

class User {
  final String id;
  final String phone;
  final String? fullName;
  final String? email;
  final String status;
  final bool profileComplete;

  /// Whether the account has a login PIN (mobile number + PIN login).
  final bool pinSet;
  final DateTime? createdAt;

  /// Optional profile photo: an API path (users/{id}/photo?v=...), see [apiPhotoUrl].
  final String? profileImageUrl;

  User({required this.id, required this.phone, this.fullName, this.email, required this.status, required this.profileComplete, this.pinSet = false, this.createdAt, this.profileImageUrl});

  User withPinSet() => User(id: id, phone: phone, fullName: fullName, email: email, status: status, profileComplete: profileComplete, pinSet: true, createdAt: createdAt, profileImageUrl: profileImageUrl);

  factory User.fromJson(Map<String, dynamic> j) => User(
        id: j['id'] as String,
        phone: j['phone'] as String,
        fullName: j['fullName'] as String?,
        email: j['email'] as String?,
        status: j['status'] as String,
        profileComplete: j['profileComplete'] as bool? ?? false,
        pinSet: j['pinSet'] as bool? ?? false,
        createdAt: _date(j['createdAt']),
        profileImageUrl: j['profileImageUrl'] as String?,
      );
}

class Me {
  final User user;
  final bool isPlatformAdmin;
  final List<String> permissions;

  Me({required this.user, required this.isPlatformAdmin, required this.permissions});

  factory Me.fromJson(Map<String, dynamic> j) => Me(
        user: User.fromJson(j['user'] as Map<String, dynamic>),
        isPlatformAdmin: j['isPlatformAdmin'] as bool? ?? false,
        permissions: (j['permissions'] as List? ?? const []).cast<String>(),
      );
}

class StateRef {
  final String code;
  final String name;
  StateRef(this.code, this.name);
  factory StateRef.fromJson(Map<String, dynamic> j) => StateRef(j['code'] as String, j['name'] as String);
}

/// A district or a mandal / taluk / tehsil from the Local Government Directory (LGD).
class AdminArea {
  final int code;
  final String name;
  AdminArea(this.code, this.name);
  factory AdminArea.fromJson(Map<String, dynamic> j) => AdminArea(j['code'] as int, j['name'] as String);
}

class VillageSummary {
  final String id;
  final String name;
  final String stateCode;
  final String stateName;
  final String district;
  final String mandal;
  final String? gramPanchayat;
  final String? pinCode;
  final String status;
  final int memberCount;

  VillageSummary({
    required this.id,
    required this.name,
    required this.stateCode,
    required this.stateName,
    required this.district,
    required this.mandal,
    this.gramPanchayat,
    this.pinCode,
    required this.status,
    this.memberCount = 0,
  });

  String get place => '$mandal mandal, $district, $stateName';

  factory VillageSummary.fromJson(Map<String, dynamic> j) => VillageSummary(
        id: j['id'] as String,
        name: j['name'] as String,
        stateCode: j['stateCode'] as String,
        stateName: j['stateName'] as String? ?? j['stateCode'] as String,
        district: j['district'] as String,
        mandal: j['mandal'] as String,
        gramPanchayat: j['gramPanchayat'] as String?,
        pinCode: j['pinCode'] as String?,
        status: j['status'] as String,
        memberCount: (j['memberCount'] as num?)?.toInt() ?? 0,
      );
}

class VillageAdminRef {
  final String userId;
  final String displayName;
  final String role;
  VillageAdminRef(this.userId, this.displayName, this.role);
  factory VillageAdminRef.fromJson(Map<String, dynamic> j) => VillageAdminRef(j['userId'] as String, j['displayName'] as String, j['role'] as String);
}

class AccessRequestRef {
  final String id;
  final String type;
  final String status;
  AccessRequestRef(this.id, this.type, this.status);
  factory AccessRequestRef.fromJson(Map<String, dynamic> j) => AccessRequestRef(j['id'] as String, j['type'] as String, j['status'] as String);
}

class Viewer {
  final String? membershipId;
  final String? membershipStatus;
  final String? adminRole;
  final bool canManage;
  final List<AccessRequestRef> accessRequests;

  Viewer({this.membershipId, this.membershipStatus, this.adminRole, required this.canManage, required this.accessRequests});

  bool hasPending(String type) => accessRequests.any((r) => r.type == type && r.status == 'PENDING');

  factory Viewer.fromJson(Map<String, dynamic> j) => Viewer(
        membershipId: j['membershipId'] as String?,
        membershipStatus: j['membershipStatus'] as String?,
        adminRole: j['adminRole'] as String?,
        canManage: j['canManage'] as bool? ?? false,
        accessRequests: (j['accessRequests'] as List? ?? const []).map((e) => AccessRequestRef.fromJson(e as Map<String, dynamic>)).toList(),
      );
}

class VillageDetail extends VillageSummary {
  final double? latitude;
  final double? longitude;
  final String? description;
  final String? statusReason;
  final String? duplicateOfVillageId;
  final List<VillageAdminRef> admins;
  final Viewer? viewer;
  final int teamCount;
  final int playerCount;

  /// Village rule: approved members may add other players, not only themselves.
  final bool membersCanAddPlayers;

  VillageDetail({
    required super.id,
    required super.name,
    required super.stateCode,
    required super.stateName,
    required super.district,
    required super.mandal,
    super.gramPanchayat,
    super.pinCode,
    required super.status,
    super.memberCount,
    this.latitude,
    this.longitude,
    this.description,
    this.statusReason,
    this.duplicateOfVillageId,
    required this.admins,
    this.viewer,
    this.teamCount = 0,
    this.playerCount = 0,
    this.membersCanAddPlayers = false,
  });

  factory VillageDetail.fromJson(Map<String, dynamic> j) {
    final s = VillageSummary.fromJson(j);
    return VillageDetail(
      id: s.id,
      name: s.name,
      stateCode: s.stateCode,
      stateName: s.stateName,
      district: s.district,
      mandal: s.mandal,
      gramPanchayat: s.gramPanchayat,
      pinCode: s.pinCode,
      status: s.status,
      memberCount: s.memberCount,
      latitude: _double(j['latitude']),
      longitude: _double(j['longitude']),
      description: j['description'] as String?,
      statusReason: j['statusReason'] as String?,
      duplicateOfVillageId: j['duplicateOfVillageId'] as String?,
      admins: (j['admins'] as List? ?? const []).map((e) => VillageAdminRef.fromJson(e as Map<String, dynamic>)).toList(),
      viewer: j['viewer'] == null ? null : Viewer.fromJson(j['viewer'] as Map<String, dynamic>),
      teamCount: (j['teamCount'] as num?)?.toInt() ?? 0,
      playerCount: (j['playerCount'] as num?)?.toInt() ?? 0,
      membersCanAddPlayers: j['membersCanAddPlayers'] as bool? ?? false,
    );
  }
}

class ExistingVillage extends VillageSummary {
  final String? ownerDisplayName;
  final String? description;

  ExistingVillage({
    required super.id,
    required super.name,
    required super.stateCode,
    required super.stateName,
    required super.district,
    required super.mandal,
    super.gramPanchayat,
    super.pinCode,
    required super.status,
    super.memberCount,
    this.ownerDisplayName,
    this.description,
  });

  factory ExistingVillage.fromJson(Map<String, dynamic> j) {
    final s = VillageSummary.fromJson(j);
    return ExistingVillage(
      id: s.id,
      name: s.name,
      stateCode: s.stateCode,
      stateName: s.stateName,
      district: s.district,
      mandal: s.mandal,
      gramPanchayat: s.gramPanchayat,
      pinCode: s.pinCode,
      status: s.status,
      memberCount: s.memberCount,
      ownerDisplayName: j['ownerDisplayName'] as String?,
      description: j['description'] as String?,
    );
  }
}

class DuplicateCandidate {
  final VillageSummary village;
  final double score;
  final List<String> reasons;
  final double? distanceKm;

  DuplicateCandidate({required this.village, required this.score, required this.reasons, this.distanceKm});

  factory DuplicateCandidate.fromJson(Map<String, dynamic> j) => DuplicateCandidate(
        village: VillageSummary.fromJson(j['village'] as Map<String, dynamic>),
        score: (j['score'] as num).toDouble(),
        reasons: (j['reasons'] as List).cast<String>(),
        distanceKm: _double(j['distanceKm']),
      );
}

class MyVillage {
  final VillageSummary village;
  final String? membershipStatus;
  final String? adminRole;

  MyVillage({required this.village, this.membershipStatus, this.adminRole});

  factory MyVillage.fromJson(Map<String, dynamic> j) => MyVillage(
        village: VillageSummary.fromJson(j['village'] as Map<String, dynamic>),
        membershipStatus: j['membershipStatus'] as String?,
        adminRole: j['adminRole'] as String?,
      );
}

class Member {
  final String membershipId;
  final String userId;
  final String displayName;
  final String status;
  final String? adminRole;
  final String? requestMessage;
  final DateTime? requestedAt;

  /// Their player profile in this village, if any.
  final String? playerId;

  Member({required this.membershipId, required this.userId, required this.displayName, required this.status, this.adminRole, this.requestMessage, this.requestedAt, this.playerId});

  factory Member.fromJson(Map<String, dynamic> j) => Member(
        membershipId: j['membershipId'] as String,
        userId: (j['user'] as Map<String, dynamic>)['id'] as String,
        displayName: (j['user'] as Map<String, dynamic>)['displayName'] as String,
        status: j['status'] as String,
        adminRole: j['adminRole'] as String?,
        requestMessage: j['requestMessage'] as String?,
        requestedAt: _date(j['requestedAt']),
        playerId: j['playerId'] as String?,
      );
}

class Paged<T> {
  final List<T> items;
  final int total;
  final int page;
  final int limit;

  Paged(this.items, this.total, this.page, this.limit);

  bool get hasMore => page * limit < total;

  factory Paged.fromJson(Map<String, dynamic> j, T Function(Map<String, dynamic>) item) => Paged(
        (j['items'] as List).map((e) => item(e as Map<String, dynamic>)).toList(),
        (j['total'] as num).toInt(),
        (j['page'] as num).toInt(),
        (j['limit'] as num).toInt(),
      );
}

/// Input for registering a village.
class VillageInput {
  final String name;
  final String stateCode;
  final int districtCode;
  final int mandalCode;
  final String? gramPanchayat;
  final String? pinCode;
  final double? latitude;
  final double? longitude;
  final String? description;

  VillageInput({
    required this.name,
    required this.stateCode,
    required this.districtCode,
    required this.mandalCode,
    this.gramPanchayat,
    this.pinCode,
    this.latitude,
    this.longitude,
    this.description,
  });

  Map<String, Object?> toJson({bool confirmNotDuplicate = false}) => {
        'name': name.trim(),
        'stateCode': stateCode,
        'districtCode': districtCode,
        'mandalCode': mandalCode,
        'gramPanchayat': _blankToNull(gramPanchayat),
        'pinCode': _blankToNull(pinCode),
        'latitude': latitude,
        'longitude': longitude,
        'description': _blankToNull(description),
        if (confirmNotDuplicate) 'confirmNotDuplicate': true,
      };

  static String? _blankToNull(String? s) => s == null || s.trim().isEmpty ? null : s.trim();
}

// ---------- Phase 2: players and teams ----------

const playerRoles = ['BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKET_KEEPER'];
const battingStyles = ['RIGHT_HAND', 'LEFT_HAND'];
const bowlingStyles = [
  'RIGHT_ARM_FAST',
  'RIGHT_ARM_MEDIUM',
  'RIGHT_ARM_OFF_SPIN',
  'RIGHT_ARM_LEG_SPIN',
  'LEFT_ARM_FAST',
  'LEFT_ARM_MEDIUM',
  'LEFT_ARM_ORTHODOX',
  'LEFT_ARM_WRIST_SPIN',
];

const playerRoleLabels = {
  'BATTER': 'Batter',
  'BOWLER': 'Bowler',
  'ALL_ROUNDER': 'All-rounder',
  'WICKET_KEEPER': 'Wicket-keeper',
};

const battingStyleLabels = {
  'RIGHT_HAND': 'Right-hand bat',
  'LEFT_HAND': 'Left-hand bat',
};

const bowlingStyleLabels = {
  'RIGHT_ARM_FAST': 'Right-arm fast',
  'RIGHT_ARM_MEDIUM': 'Right-arm medium',
  'RIGHT_ARM_OFF_SPIN': 'Right-arm off spin',
  'RIGHT_ARM_LEG_SPIN': 'Right-arm leg spin',
  'LEFT_ARM_FAST': 'Left-arm fast',
  'LEFT_ARM_MEDIUM': 'Left-arm medium',
  'LEFT_ARM_ORTHODOX': 'Left-arm orthodox spin',
  'LEFT_ARM_WRIST_SPIN': 'Left-arm wrist spin',
};

const playerDuplicateReasonLabels = {
  'SAME_NAME': 'Same name',
  'PHONETIC_MATCH': 'Sounds the same',
  'SIMILAR_NAME': 'Similar name',
  'SAME_DATE_OF_BIRTH': 'Same date of birth',
};

String roleLabel(String role) => playerRoleLabels[role] ?? role;
String battingLabel(String? style) => style == null ? 'Not specified' : battingStyleLabels[style] ?? style;

/// A null bowling style means the player does not bowl.
String bowlingLabel(String? style) => style == null ? "Doesn't bowl" : bowlingStyleLabels[style] ?? style;

String? _blank(String? s) => s == null || s.trim().isEmpty ? null : s.trim();

/// Fields shared by every player response (PlayerSummary).
class PlayerSummary {
  final String id;
  final String villageId;
  final String displayName;
  final String primaryRole;
  final String? battingStyle;

  /// null = does not bowl.
  final String? bowlingStyle;
  final int? jerseyNumber;
  final String? photoUrl;
  final String status;

  /// Linked to a user account (the player's own).
  final bool isLinked;
  final DateTime? createdAt;

  PlayerSummary.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        villageId = j['villageId'] as String,
        displayName = j['displayName'] as String,
        primaryRole = j['primaryRole'] as String? ?? 'BATTER',
        battingStyle = j['battingStyle'] as String?,
        bowlingStyle = j['bowlingStyle'] as String?,
        jerseyNumber = (j['jerseyNumber'] as num?)?.toInt(),
        photoUrl = j['photoUrl'] as String?,
        status = j['status'] as String? ?? 'ACTIVE',
        isLinked = j['isLinked'] as bool? ?? false,
        createdAt = _date(j['createdAt']);

  String get roleLabel => playerRoleLabels[primaryRole] ?? primaryRole;
}

class TeamRef {
  final String id;
  final String name;
  TeamRef(this.id, this.name);
  factory TeamRef.fromJson(Map<String, dynamic> j) => TeamRef(j['id'] as String, j['name'] as String);
}

class PlayerVillageRef {
  final String id;
  final String name;
  final String mandal;
  final String district;
  PlayerVillageRef(this.id, this.name, this.mandal, this.district);
  factory PlayerVillageRef.fromJson(Map<String, dynamic> j) =>
      PlayerVillageRef(j['id'] as String, j['name'] as String, j['mandal'] as String? ?? '', j['district'] as String? ?? '');
}

/// Item of GET /villages/:id/players, GET /players and GET /users/me/players.
class PlayerListItem extends PlayerSummary {
  final List<TeamRef> teams;

  /// Present in cross-village lists (search, my players).
  final PlayerVillageRef? village;

  PlayerListItem.fromJson(super.j)
      : teams = (j['teams'] as List? ?? const []).map((e) => TeamRef.fromJson(e as Map<String, dynamic>)).toList(),
        village = j['village'] == null ? null : PlayerVillageRef.fromJson(j['village'] as Map<String, dynamic>),
        super.fromJson();
}

/// A player's squad entry in a team, current or past (PlayerDetail.teams).
class PlayerTeamEntry {
  final String teamId;
  final String teamName;
  final String teamStatus;
  final int? jerseyNumber;
  final DateTime? joinedAt;
  final DateTime? leftAt;
  final bool isCaptain;

  PlayerTeamEntry({required this.teamId, required this.teamName, this.teamStatus = 'ACTIVE', this.jerseyNumber, this.joinedAt, this.leftAt, this.isCaptain = false});

  bool get isCurrent => leftAt == null;

  factory PlayerTeamEntry.fromJson(Map<String, dynamic> j) => PlayerTeamEntry(
        teamId: j['teamId'] as String,
        teamName: j['teamName'] as String,
        teamStatus: j['teamStatus'] as String? ?? 'ACTIVE',
        jerseyNumber: (j['jerseyNumber'] as num?)?.toInt(),
        joinedAt: _date(j['joinedAt']),
        leftAt: _date(j['leftAt']),
        isCaptain: j['isCaptain'] as bool? ?? false,
      );
}

class PlayerViewer {
  final bool canEdit;
  final bool canManage;
  final bool isSelf;
  PlayerViewer({required this.canEdit, required this.canManage, required this.isSelf});
  factory PlayerViewer.fromJson(Map<String, dynamic> j) =>
      PlayerViewer(canEdit: j['canEdit'] as bool? ?? false, canManage: j['canManage'] as bool? ?? false, isSelf: j['isSelf'] as bool? ?? false);
}

class PersonRef {
  final String id;
  final String displayName;
  PersonRef(this.id, this.displayName);
}

/// GET /matches/:id/scorer-candidates: a suggested scorer and why ("Captain", "Guest player from Kodad",
/// "Found by mobile number"). Anyone with an active account can score.
class ScorerCandidate extends PersonRef {
  final String reason;
  final String label;
  ScorerCandidate(super.id, super.displayName, {this.reason = '', this.label = ''});

  factory ScorerCandidate.fromJson(Map<String, dynamic> j) =>
      ScorerCandidate(j['userId'] as String, j['displayName'] as String, reason: j['reason'] as String? ?? '', label: j['label'] as String? ?? '');
}

/// GET /players/:id.
class PlayerDetail extends PlayerSummary {
  final VillageSummary village;
  final PersonRef? linkedUser;

  /// YYYY-MM-DD. Private: only sent to village admins and the player.
  final String? dateOfBirth;

  /// Whether the server sent the date of birth (it is left out for other viewers).
  final bool dateOfBirthVisible;
  final List<PlayerTeamEntry> teams;
  final PlayerViewer? viewer;

  PlayerDetail.fromJson(super.j)
      : village = VillageSummary.fromJson(j['village'] as Map<String, dynamic>),
        linkedUser = j['linkedUser'] == null
            ? null
            : PersonRef((j['linkedUser'] as Map<String, dynamic>)['id'] as String, (j['linkedUser'] as Map<String, dynamic>)['displayName'] as String),
        dateOfBirth = j['dateOfBirth'] as String?,
        dateOfBirthVisible = j.containsKey('dateOfBirth'),
        teams = (j['teams'] as List? ?? const []).map((e) => PlayerTeamEntry.fromJson(e as Map<String, dynamic>)).toList(),
        viewer = j['viewer'] == null ? null : PlayerViewer.fromJson(j['viewer'] as Map<String, dynamic>),
        super.fromJson();

  List<PlayerTeamEntry> get currentTeams => teams.where((t) => t.isCurrent).toList();
  List<PlayerTeamEntry> get pastTeams => teams.where((t) => !t.isCurrent).toList();
}

/// An existing player with a similar name (409 PLAYER_POSSIBLE_DUPLICATE).
class PlayerDuplicateCandidate {
  final String playerId;
  final String displayName;
  final String primaryRole;
  final String status;
  final bool isLinked;
  final double score;
  final List<String> reasons;

  PlayerDuplicateCandidate({
    required this.playerId,
    required this.displayName,
    required this.primaryRole,
    this.status = 'ACTIVE',
    this.isLinked = false,
    required this.score,
    required this.reasons,
  });

  factory PlayerDuplicateCandidate.fromJson(Map<String, dynamic> j) {
    final p = j['player'] as Map<String, dynamic>;
    return PlayerDuplicateCandidate(
      playerId: p['id'] as String,
      displayName: p['displayName'] as String,
      primaryRole: p['primaryRole'] as String? ?? 'BATTER',
      status: p['status'] as String? ?? 'ACTIVE',
      isLinked: p['isLinked'] as bool? ?? false,
      score: (j['score'] as num?)?.toDouble() ?? 0,
      reasons: (j['reasons'] as List? ?? const []).cast<String>(),
    );
  }
}

/// Input for creating (POST /villages/:id/players) or updating (PATCH /players/:id) a player.
class PlayerInput {
  /// Register yourself (linked to your account); the name then comes from your profile.
  final bool self;
  final String? displayName;
  final String primaryRole;
  final String? battingStyle;

  /// null = does not bowl.
  final String? bowlingStyle;
  final int? jerseyNumber;

  /// YYYY-MM-DD.
  final String? dateOfBirth;

  PlayerInput({this.self = false, this.displayName, this.primaryRole = 'BATTER', this.battingStyle, this.bowlingStyle, this.jerseyNumber, this.dateOfBirth});

  /// Body for creating a player: empty optional values are left out (the server stores them as null).
  Map<String, Object?> toCreateJson({bool confirmNotDuplicate = false}) => {
        if (self) 'self': true,
        if (_blank(displayName) != null) 'displayName': _blank(displayName),
        'primaryRole': primaryRole,
        if (battingStyle != null) 'battingStyle': battingStyle,
        if (bowlingStyle != null) 'bowlingStyle': bowlingStyle,
        if (jerseyNumber != null) 'jerseyNumber': jerseyNumber,
        if (_blank(dateOfBirth) != null) 'dateOfBirth': _blank(dateOfBirth),
        if (confirmNotDuplicate) 'confirmNotDuplicate': true,
      };

  /// Body for updating a player: nulls are sent so that a cleared value is cleared on the server.
  /// The date of birth is only sent when the viewer could see it ([includeDateOfBirth]), so a hidden value is never wiped.
  Map<String, Object?> toUpdateJson({bool includeDateOfBirth = true}) => {
        if (_blank(displayName) != null) 'displayName': _blank(displayName),
        'primaryRole': primaryRole,
        'battingStyle': battingStyle,
        'bowlingStyle': bowlingStyle,
        'jerseyNumber': jerseyNumber,
        if (includeDateOfBirth) 'dateOfBirth': _blank(dateOfBirth),
      };
}

/// Item of GET /villages/:id/teams, GET /teams and GET /users/me/teams.
class TeamSummary {
  final String id;
  final String villageId;
  final String villageName;
  final String? villageMandal;
  final String? villageDistrict;
  final String name;
  final String? description;
  final String? logoUrl;
  final String status;

  /// The team owner (a user account).
  final PersonRef owner;

  /// The captain (a player id and name), if one is set.
  final PersonRef? captain;
  final int playerCount;
  final DateTime? createdAt;

  /// Only in GET /users/me/teams.
  final bool? isOwner;

  TeamSummary.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        villageId = j['villageId'] as String,
        villageName = j['villageName'] as String? ?? '',
        villageMandal = (j['villagePlace'] as Map<String, dynamic>?)?['mandal'] as String?,
        villageDistrict = (j['villagePlace'] as Map<String, dynamic>?)?['district'] as String?,
        name = j['name'] as String,
        description = j['description'] as String?,
        logoUrl = j['logoUrl'] as String?,
        status = j['status'] as String? ?? 'ACTIVE',
        owner = PersonRef((j['owner'] as Map<String, dynamic>)['userId'] as String, (j['owner'] as Map<String, dynamic>)['displayName'] as String),
        captain = j['captain'] == null
            ? null
            : PersonRef((j['captain'] as Map<String, dynamic>)['playerId'] as String, (j['captain'] as Map<String, dynamic>)['displayName'] as String),
        playerCount = (j['playerCount'] as num?)?.toInt() ?? 0,
        createdAt = _date(j['createdAt']),
        isOwner = j['isOwner'] as bool?;
}

/// A player in a team's squad (current, or former with [leftAt]).
class SquadPlayer extends PlayerSummary {
  final DateTime? joinedAt;
  final DateTime? leftAt;
  final bool isCaptain;

  SquadPlayer.fromJson(super.j)
      : joinedAt = _date(j['joinedAt']),
        leftAt = _date(j['leftAt']),
        isCaptain = j['isCaptain'] as bool? ?? false,
        super.fromJson();
}

class TeamViewer {
  final bool canManage;
  final bool isOwner;
  TeamViewer({required this.canManage, required this.isOwner});
  factory TeamViewer.fromJson(Map<String, dynamic> j) => TeamViewer(canManage: j['canManage'] as bool? ?? false, isOwner: j['isOwner'] as bool? ?? false);
}

/// GET /teams/:id.
class TeamDetail extends TeamSummary {
  final VillageSummary village;
  final List<SquadPlayer> players;
  final List<SquadPlayer> formerPlayers;
  final TeamViewer? viewer;

  TeamDetail.fromJson(super.j)
      : village = VillageSummary.fromJson(j['village'] as Map<String, dynamic>),
        players = (j['players'] as List? ?? const []).map((e) => SquadPlayer.fromJson(e as Map<String, dynamic>)).toList(),
        formerPlayers = (j['formerPlayers'] as List? ?? const []).map((e) => SquadPlayer.fromJson(e as Map<String, dynamic>)).toList(),
        viewer = j['viewer'] == null ? null : TeamViewer.fromJson(j['viewer'] as Map<String, dynamic>),
        super.fromJson();

  bool get canManage => viewer?.canManage ?? false;
}

/// A one-time PIN reset code issued by a village admin (POST /villages/:id/members/:userId/pin-reset).
class PinResetCode {
  final String code;
  final DateTime expiresAt;
  final String userId;
  final String displayName;

  PinResetCode({required this.code, required this.expiresAt, required this.userId, required this.displayName});

  factory PinResetCode.fromJson(Map<String, dynamic> j) => PinResetCode(
        code: j['code'] as String,
        expiresAt: _date(j['expiresAt'])!,
        userId: j['userId'] as String,
        displayName: j['displayName'] as String,
      );
}
