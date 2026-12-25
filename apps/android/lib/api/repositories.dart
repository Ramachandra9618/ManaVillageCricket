import 'dart:convert';

import 'api_client.dart';
import 'models.dart';

class OtpSent {
  final String phone;
  final int resendAfterSeconds;
  final String? devOtp;
  OtpSent(this.phone, this.resendAfterSeconds, this.devOtp);
}

class AuthRepository {
  final ApiClient api;
  AuthRepository(this.api);

  /// How the server verifies phone numbers: "none" (sign up with a PIN, admins issue PIN reset codes)
  /// or "sms" (OTP sign-up and forgot-PIN). Unknown values are treated as "sms".
  Future<String> phoneVerification() async {
    final j = await api.get('auth/options') as Map<String, dynamic>;
    return j['phoneVerification'] == 'none' ? 'none' : 'sms';
  }

  /// Sign-up without SMS ("none" mode): creates the account with its name and login PIN, and logs in.
  /// Errors: PHONE_REGISTERED (409), WEAK_PIN / VALIDATION_FAILED (400), PHONE_VERIFICATION_OFF (403, server in "sms" mode).
  Future<User> signUp({required String phone, required String fullName, required String pin}) async {
    final j = await api.post('auth/signup', {'phone': phone.trim(), 'fullName': fullName.trim(), 'pin': pin, 'deviceName': 'Android app'}) as Map<String, dynamic>;
    await api.saveSession(j);
    return User.fromJson(j['user'] as Map<String, dynamic>);
  }

  /// Forgot PIN without SMS: sets a new PIN with the 6-digit code from a village admin, and logs in.
  /// The server logs out the user's other devices. Errors: INVALID_CREDENTIALS (401), WEAK_PIN / VALIDATION_FAILED (400).
  Future<User> resetPinWithCode({required String phone, required String code, required String pin}) async {
    final j = await api.post('auth/reset-pin', {'phone': phone.trim(), 'code': code.trim(), 'pin': pin, 'deviceName': 'Android app'}) as Map<String, dynamic>;
    await api.saveSession(j);
    return User.fromJson(j['user'] as Map<String, dynamic>);
  }

  Future<OtpSent> sendOtp(String phone) async {
    final j = await api.post('auth/send-otp', {'phone': phone}) as Map<String, dynamic>;
    return OtpSent(j['phone'] as String, (j['resendAfterSeconds'] as num).toInt(), j['devOtp'] as String?);
  }

  /// Returns the logged-in user and whether the account was just created.
  Future<(User, bool)> verifyOtp(String phone, String code) async {
    final j = await api.post('auth/verify-otp', {'phone': phone, 'code': code, 'deviceName': 'Android app'}) as Map<String, dynamic>;
    await api.saveSession(j);
    return (User.fromJson(j['user'] as Map<String, dynamic>), j['isNewUser'] as bool);
  }

  /// Everyday login with mobile number + 4-digit PIN. Errors: INVALID_CREDENTIALS (401), PIN_LOCKED (429),
  /// ACCOUNT_SUSPENDED (403), VALIDATION_FAILED (400).
  Future<User> loginWithPin(String phone, String pin) async {
    final j = await api.post('auth/login-pin', {'phone': phone.trim(), 'pin': pin, 'deviceName': 'Android app'}) as Map<String, dynamic>;
    await api.saveSession(j);
    return User.fromJson(j['user'] as Map<String, dynamic>);
  }

  /// Creates or changes the login PIN. Changing needs [currentPin], except shortly after an OTP login (forgot PIN).
  /// Errors: WEAK_PIN, CURRENT_PIN_REQUIRED (400), INVALID_CREDENTIALS (401, wrong current PIN).
  /// After a change the server logs out the user's other devices.
  Future<void> setPin(String pin, {String? currentPin}) async {
    await api.post('auth/pin', {'pin': pin, if (currentPin != null && currentPin.isNotEmpty) 'currentPin': currentPin});
  }

  Future<Me> me() async => Me.fromJson(await api.get('auth/me') as Map<String, dynamic>);

  /// Sets or replaces the optional profile photo ([bytes]: an already shrunk JPEG/PNG/WebP).
  Future<User> setPhoto(List<int> bytes) async => User.fromJson(await api.put('users/me/photo', {'image': base64Encode(bytes)}) as Map<String, dynamic>);

  Future<User> removePhoto() async => User.fromJson(await api.delete('users/me/photo') as Map<String, dynamic>);

  Future<User> updateProfile({required String fullName, String? email}) async {
    final j = await api.patch('users/me', {'fullName': fullName.trim(), 'email': (email == null || email.trim().isEmpty) ? null : email.trim()});
    return User.fromJson(j as Map<String, dynamic>);
  }

  Future<void> logout() async {
    try {
      await api.post('auth/logout');
    } finally {
      await api.clearSession();
    }
  }
}

/// Result of attempting to register a village.
sealed class RegisterResult {}

class Registered extends RegisterResult {
  final VillageDetail village;
  final bool submittedForReview;
  Registered(this.village, this.submittedForReview);
}

class ExactDuplicate extends RegisterResult {
  final ExistingVillage existing;
  ExactDuplicate(this.existing);
}

class PossibleDuplicates extends RegisterResult {
  final List<DuplicateCandidate> candidates;
  PossibleDuplicates(this.candidates);
}

class VillageRepository {
  final ApiClient api;
  VillageRepository(this.api);
  List<StateRef>? _states;

  Future<List<StateRef>> states() async {
    return _states ??= ((await api.get('reference/states')) as List).map((e) => StateRef.fromJson(e as Map<String, dynamic>)).toList();
  }

  final _areas = <String, List<AdminArea>>{};

  Future<List<AdminArea>> _adminAreas(String path) async {
    return _areas[path] ??= ((await api.get(path)) as List).map((e) => AdminArea.fromJson(e as Map<String, dynamic>)).toList();
  }

  /// Districts of a state, sorted by name.
  Future<List<AdminArea>> districts(String stateCode) => _adminAreas('reference/states/$stateCode/districts');

  /// Mandals / taluks / tehsils of a district, sorted by name.
  Future<List<AdminArea>> mandals(int districtCode) => _adminAreas('reference/districts/$districtCode/mandals');

  Future<Paged<VillageSummary>> search({String? q, String? stateCode, String? district, String? mandal, int page = 1}) async {
    final j = await api.get('villages', query: {'q': q, 'stateCode': stateCode, 'district': district, 'mandal': mandal, 'page': page, 'limit': 20});
    return Paged.fromJson(j as Map<String, dynamic>, VillageSummary.fromJson);
  }

  Future<VillageDetail> get(String id) async => VillageDetail.fromJson(await api.get('villages/$id') as Map<String, dynamic>);

  Future<List<MyVillage>> mine() async => ((await api.get('users/me/villages')) as List).map((e) => MyVillage.fromJson(e as Map<String, dynamic>)).toList();

  /// Registers a village, translating duplicate conflicts into typed results.
  Future<RegisterResult> register(VillageInput input, {bool confirmNotDuplicate = false}) async {
    try {
      final j = await api.post('villages', input.toJson(confirmNotDuplicate: confirmNotDuplicate)) as Map<String, dynamic>;
      return Registered(VillageDetail.fromJson(j['village'] as Map<String, dynamic>), j['outcome'] == 'SUBMITTED_FOR_REVIEW');
    } on ApiException catch (e) {
      if (e.code == 'VILLAGE_EXACT_DUPLICATE') {
        return ExactDuplicate(ExistingVillage.fromJson((e.details as Map<String, dynamic>)['existingVillage'] as Map<String, dynamic>));
      }
      if (e.code == 'VILLAGE_POSSIBLE_DUPLICATE') {
        final list = (e.details as Map<String, dynamic>)['candidates'] as List;
        return PossibleDuplicates(list.map((c) => DuplicateCandidate.fromJson(c as Map<String, dynamic>)).toList());
      }
      rethrow;
    }
  }

  Future<void> join(String villageId, {String? message}) => api.post('villages/$villageId/join', {if (message != null && message.isNotEmpty) 'message': message});
  Future<void> leave(String villageId) => api.post('villages/$villageId/leave');

  Future<void> requestAccess(String villageId, String type, String reason) =>
      api.post('villages/$villageId/admin-access-request', {'type': type, 'reason': reason});

  Future<Paged<Member>> members(String villageId, {String status = 'APPROVED', int page = 1}) async {
    final j = await api.get('villages/$villageId/members', query: {'status': status, 'page': page, 'limit': 50});
    return Paged.fromJson(j as Map<String, dynamic>, Member.fromJson);
  }

  Future<void> decide(String villageId, String membershipId, String action) =>
      api.patch('villages/$villageId/members/$membershipId', {'action': action});

  /// Village admin: a one-time code a member uses to set a new PIN ("Forgot PIN?" without SMS).
  /// Admins reset ordinary members; the owner also admins. Errors: 403 (not allowed, with the reason), 404.
  Future<PinResetCode> issuePinReset(String villageId, String userId) async =>
      PinResetCode.fromJson(await api.post('villages/$villageId/members/$userId/pin-reset') as Map<String, dynamic>);
}

// ---------- Phase 2: players and teams ----------

/// Result of attempting to add a player to a village's player list.
sealed class CreatePlayerResult {}

class PlayerCreated extends CreatePlayerResult {
  final PlayerDetail player;
  PlayerCreated(this.player);
}

/// Players with similar names exist: show them and resubmit with confirmNotDuplicate.
class PlayerPossibleDuplicates extends CreatePlayerResult {
  final List<PlayerDuplicateCandidate> candidates;
  PlayerPossibleDuplicates(this.candidates);
}

/// The account already has a player profile in this village.
class PlayerAlreadyExists extends CreatePlayerResult {
  final String? existingPlayerId;
  final String message;
  PlayerAlreadyExists(this.existingPlayerId, this.message);
}

class PlayerRepository {
  final ApiClient api;
  PlayerRepository(this.api);

  /// The village's player list (max 50 per page). [notInTeamId] leaves out the current squad of that team.
  Future<Paged<PlayerListItem>> listForVillage(String villageId, {String? q, String? role, String? notInTeamId, int page = 1, int limit = 50}) async {
    final j = await api.get('villages/$villageId/players', query: {'q': q?.trim(), 'role': role, 'notInTeamId': notInTeamId, 'page': page, 'limit': limit});
    return Paged.fromJson(j as Map<String, dynamic>, PlayerListItem.fromJson);
  }

  Future<PlayerDetail> get(String id) async => PlayerDetail.fromJson(await api.get('players/$id') as Map<String, dynamic>);

  /// Adds a player (or yourself, with `input.self`), translating duplicate conflicts into typed results.
  Future<CreatePlayerResult> create(String villageId, PlayerInput input, {bool confirmNotDuplicate = false}) =>
      _create(villageId, input.toCreateJson(confirmNotDuplicate: confirmNotDuplicate));

  /// Village admins: an approved member's player profile, linked to their account and named from it.
  Future<CreatePlayerResult> addMember(String villageId, String userId, {bool confirmNotDuplicate = false}) =>
      _create(villageId, {'memberUserId': userId, if (confirmNotDuplicate) 'confirmNotDuplicate': true});

  Future<CreatePlayerResult> _create(String villageId, Map<String, dynamic> body) async {
    try {
      final j = await api.post('villages/$villageId/players', body);
      return PlayerCreated(PlayerDetail.fromJson(j as Map<String, dynamic>));
    } on ApiException catch (e) {
      final details = e.details is Map<String, dynamic> ? e.details as Map<String, dynamic> : const <String, dynamic>{};
      if (e.code == 'PLAYER_POSSIBLE_DUPLICATE') {
        final list = details['candidates'] as List? ?? const [];
        return PlayerPossibleDuplicates(list.map((c) => PlayerDuplicateCandidate.fromJson(c as Map<String, dynamic>)).toList());
      }
      if (e.code == 'PLAYER_EXISTS') return PlayerAlreadyExists(details['existingPlayerId'] as String?, e.message);
      rethrow;
    }
  }

  Future<PlayerDetail> update(String id, PlayerInput input, {bool includeDateOfBirth = true}) async =>
      PlayerDetail.fromJson(await api.patch('players/$id', input.toUpdateJson(includeDateOfBirth: includeDateOfBirth)) as Map<String, dynamic>);

  /// Your own player profiles (at most one per village).
  Future<List<PlayerListItem>> mine() async => ((await api.get('users/me/players')) as List).map((e) => PlayerListItem.fromJson(e as Map<String, dynamic>)).toList();
}

class TeamRepository {
  final ApiClient api;
  TeamRepository(this.api);

  Future<Paged<TeamSummary>> listForVillage(String villageId, {String? q, int page = 1, int limit = 50}) async {
    final j = await api.get('villages/$villageId/teams', query: {'q': q?.trim(), 'page': page, 'limit': limit});
    return Paged.fromJson(j as Map<String, dynamic>, TeamSummary.fromJson);
  }

  /// GET /teams: active teams of any village, by name.
  Future<Paged<TeamSummary>> search({String? q, String? villageId, int page = 1, int limit = 20}) async {
    final j = await api.get('teams', query: {'q': q?.trim(), 'villageId': villageId, 'status': 'ACTIVE', 'page': page, 'limit': limit});
    return Paged.fromJson(j as Map<String, dynamic>, TeamSummary.fromJson);
  }

  Future<TeamDetail> get(String id) async => TeamDetail.fromJson(await api.get('teams/$id') as Map<String, dynamic>);

  /// Creates a team in the village; the current user becomes its owner.
  /// A taken name is reported as an [ApiException] with code TEAM_NAME_TAKEN and a friendly message.
  Future<TeamDetail> create(String villageId, {required String name, String? description}) async {
    final desc = description?.trim();
    try {
      final j = await api.post('villages/$villageId/teams', {'name': name.trim(), if (desc != null && desc.isNotEmpty) 'description': desc});
      return TeamDetail.fromJson(j as Map<String, dynamic>);
    } on ApiException catch (e) {
      if (e.code == 'TEAM_NAME_TAKEN') {
        throw ApiException(e.status, e.code, 'This village already has a team called "${name.trim()}". Please choose another name.', e.details);
      }
      rethrow;
    }
  }

  Future<TeamDetail> addPlayer(String teamId, String playerId, {int? jerseyNumber, bool makeCaptain = false}) async {
    final j = await api.post('teams/$teamId/players', {'playerId': playerId, 'jerseyNumber': ?jerseyNumber, if (makeCaptain) 'makeCaptain': true});
    return TeamDetail.fromJson(j as Map<String, dynamic>);
  }

  /// Removes a player from the squad (history is kept). A player may also remove themselves (leave the team).
  Future<TeamDetail?> removePlayer(String teamId, String playerId) async {
    final j = await api.delete('teams/$teamId/players/$playerId');
    return j == null ? null : TeamDetail.fromJson(j as Map<String, dynamic>);
  }

  /// Sets the captain (a current squad player), or clears it with null.
  Future<TeamDetail> setCaptain(String teamId, String? playerId) async =>
      TeamDetail.fromJson(await api.patch('teams/$teamId', {'captainPlayerId': playerId}) as Map<String, dynamic>);

  /// Teams you own or play for.
  Future<List<TeamSummary>> mine() async => ((await api.get('users/me/teams')) as List).map((e) => TeamSummary.fromJson(e as Map<String, dynamic>)).toList();
}
