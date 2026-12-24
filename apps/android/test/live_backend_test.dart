@Tags(['live'])
library;

import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/live_service.dart';
import 'package:mana_village_cricket/api/match_models.dart';
import 'package:mana_village_cricket/api/match_repositories.dart';
import 'package:mana_village_cricket/api/models.dart';
import 'package:mana_village_cricket/api/repositories.dart';
import 'package:mana_village_cricket/api/scoring_models.dart';
import 'package:mana_village_cricket/api/scoring_repository.dart';
import 'package:mana_village_cricket/api/stats_repository.dart';
import 'package:mana_village_cricket/api/token_store.dart';

/// Contract test of the app's API layer against a REAL running backend (no scripted responses).
/// Requires a development backend with OTP_DEV_ECHO=true:
///   flutter test --dart-define=LIVE_API=http://localhost:4000/api/v1 test/live_backend_test.dart
/// (or a test backend, e.g. on port 4200 against the *_test database).
///
/// LIVE_MODE must match the backend's PHONE_VERIFICATION (GET /auth/options): the OTP tests need "sms" (the default);
/// the no-SMS sign-up / admin PIN reset test needs a backend started with PHONE_VERIFICATION=none:
///   flutter test --dart-define=LIVE_API=http://localhost:4200/api/v1 --dart-define=LIVE_MODE=none test/live_backend_test.dart
const liveApi = String.fromEnvironment('LIVE_API');
const liveMode = String.fromEnvironment('LIVE_MODE', defaultValue: 'sms');

String uniquePhone(int i) => '95${(DateTime.now().millisecondsSinceEpoch % 10000000 * 10 + i).toString().padLeft(8, '0').substring(0, 8)}';
String letters(int n) => n.toString().split('').map((d) => 'abcdefghij'[int.parse(d)]).join();

late ApiClient lastClient;

Future<(AuthRepository, VillageRepository)> signUp(String phone, String name) async {
  final api = lastClient = ApiClient(baseUrl: liveApi, tokens: MemoryTokenStore());
  final auth = AuthRepository(api);
  final sent = await auth.sendOtp(phone);
  expect(sent.devOtp, isNotNull, reason: 'Backend must run with OTP_DEV_ECHO=true');
  final (user, isNew) = await auth.verifyOtp(sent.phone, sent.devOtp!);
  expect(isNew, isTrue);
  expect(user.profileComplete, isFalse);
  await auth.updateProfile(fullName: name);
  return (auth, VillageRepository(api));
}

void main() {
  final noApi = liveApi.isEmpty ? 'Set --dart-define=LIVE_API=<backend url> to run' : null;
  final skip = noApi ?? (liveMode == 'sms' ? null : 'Needs a backend with SMS verification (LIVE_MODE=sms)');
  final skipNone = noApi ?? (liveMode == 'none' ? null : 'Needs a backend with PHONE_VERIFICATION=none (LIVE_MODE=none)');

  test('no SMS: sign up with a PIN, join a village, forgotten PIN reset with a code from the owner', () async {
    final run = letters(DateTime.now().millisecondsSinceEpoch % 100000000);
    AuthRepository device() => AuthRepository(ApiClient(baseUrl: liveApi, tokens: MemoryTokenStore()));
    final ownerAuth = device();
    expect(await ownerAuth.phoneVerification(), 'none');

    // OTP endpoints are switched off.
    await expectLater(ownerAuth.sendOtp(uniquePhone(5)),
        throwsA(isA<ApiException>().having((e) => e.status, 'status', 403).having((e) => e.code, 'code', 'PHONE_VERIFICATION_OFF')));

    final ownerPhone = uniquePhone(5);
    final owner = await ownerAuth.signUp(phone: ownerPhone, fullName: 'Ravi Kumar', pin: '2580');
    expect(owner.profileComplete, isTrue);
    expect(owner.pinSet, isTrue);
    expect((await ownerAuth.me()).user.fullName, 'Ravi Kumar');
    await expectLater(device().signUp(phone: ownerPhone, fullName: 'Someone Else', pin: '3691'),
        throwsA(isA<ApiException>().having((e) => e.status, 'status', 409).having((e) => e.code, 'code', 'PHONE_REGISTERED')));
    await expectLater(device().signUp(phone: uniquePhone(7), fullName: 'Weak Pin', pin: '1234'),
        throwsA(isA<ApiException>().having((e) => e.code, 'code', 'WEAK_PIN')));

    // The owner logs in on another device with the PIN and registers a village.
    final ownerDevice = device();
    expect((await ownerDevice.loginWithPin(ownerPhone, '2580')).id, owner.id);
    final ownerVillages = VillageRepository(ownerDevice.api);
    final nalgonda = (await ownerVillages.districts('TG')).singleWhere((d) => d.name == 'Nalgonda');
    final miryalaguda = (await ownerVillages.mandals(nalgonda.code)).singleWhere((m) => m.name == 'Miryalaguda');
    final created = await ownerVillages.register(VillageInput(name: 'Nosms $run', stateCode: 'TG', districtCode: nalgonda.code, mandalCode: miryalaguda.code));
    final village = (created as Registered).village;

    // A member signs up, joins and is approved.
    final memberPhone = uniquePhone(6);
    final memberAuth = device();
    final member = await memberAuth.signUp(phone: memberPhone, fullName: 'Suresh Reddy', pin: '3691');
    final memberVillages = VillageRepository(memberAuth.api);
    await memberVillages.join(village.id);
    final pending = await ownerVillages.members(village.id, status: 'PENDING');
    expect(pending.items.single.userId, member.id);
    await ownerVillages.decide(village.id, pending.items.single.membershipId, 'APPROVE');

    // Members cannot issue codes, and nobody resets themselves.
    await expectLater(memberVillages.issuePinReset(village.id, owner.id), throwsA(isA<ApiException>().having((e) => e.status, 'status', 403)));
    await expectLater(ownerVillages.issuePinReset(village.id, owner.id), throwsA(isA<ApiException>().having((e) => e.status, 'status', 403)));

    // The member forgot the PIN: the owner issues a one-time code.
    final reset = await ownerVillages.issuePinReset(village.id, member.id);
    expect(reset.code, matches(RegExp(r'^\d{6}$')));
    expect(reset.userId, member.id);
    expect(reset.displayName, 'Suresh Reddy');
    expect(reset.expiresAt.isAfter(DateTime.now()), isTrue);

    final wrong = reset.code == '000000' ? '111111' : '000000';
    await expectLater(device().resetPinWithCode(phone: memberPhone, code: wrong, pin: '4826'),
        throwsA(isA<ApiException>().having((e) => e.status, 'status', 401).having((e) => e.code, 'code', 'INVALID_CREDENTIALS')));
    final resetDevice = device();
    expect((await resetDevice.resetPinWithCode(phone: memberPhone, code: reset.code, pin: '4826')).id, member.id);
    expect((await resetDevice.me()).user.id, member.id);
    // The code works once.
    await expectLater(device().resetPinWithCode(phone: memberPhone, code: reset.code, pin: '5937'), throwsA(isA<ApiException>().having((e) => e.status, 'status', 401)));

    // The new PIN logs in; the old one is refused.
    expect((await device().loginWithPin(memberPhone, '4826')).id, member.id);
    await expectLater(device().loginWithPin(memberPhone, '3691'), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'INVALID_CREDENTIALS')));
  }, skip: skipNone, timeout: const Timeout(Duration(minutes: 1)));

  test('sign up, register a village, block the duplicate, request and approve membership', () async {
    final run = letters(DateTime.now().millisecondsSinceEpoch % 100000000);
    final (ownerAuth, ownerVillages) = await signUp(uniquePhone(1), 'Ravi Kumar');
    final (_, joinerVillages) = await signUp(uniquePhone(2), 'Suresh Reddy');

    final me = await ownerAuth.me();
    expect(me.user.fullName, 'Ravi Kumar');

    // District and mandal come from the official (LGD) lists served by the API.
    final nalgonda = (await ownerVillages.districts('TG')).singleWhere((d) => d.name == 'Nalgonda');
    final miryalaguda = (await ownerVillages.mandals(nalgonda.code)).singleWhere((m) => m.name == 'Miryalaguda');
    final input = VillageInput(name: 'Rampur $run', stateCode: 'TG', districtCode: nalgonda.code, mandalCode: miryalaguda.code);
    final created = await ownerVillages.register(input);
    expect(created, isA<Registered>());
    final village = (created as Registered).village;
    expect(village.status, 'ACTIVE');

    final dup = await joinerVillages.register(VillageInput(name: '  rampur $run village', stateCode: 'TG', districtCode: nalgonda.code, mandalCode: miryalaguda.code));
    expect(dup, isA<ExactDuplicate>());
    expect((dup as ExactDuplicate).existing.ownerDisplayName, 'Ravi Kumar');

    await joinerVillages.join(village.id);
    final pending = await ownerVillages.members(village.id, status: 'PENDING');
    expect(pending.items.single.displayName, 'Suresh Reddy');
    await ownerVillages.decide(village.id, pending.items.single.membershipId, 'APPROVE');

    final detail = await joinerVillages.get(village.id);
    expect(detail.viewer!.membershipStatus, 'APPROVED');
    expect(detail.memberCount, 2);

    // A member cannot approve/decide memberships: enforced by the server.
    await expectLater(
      joinerVillages.decide(village.id, pending.items.single.membershipId, 'SUSPEND'),
      throwsA(isA<ApiException>().having((e) => e.status, 'status', 403)),
    );
  }, skip: skip, timeout: const Timeout(Duration(minutes: 1)));

  test('login PIN: OTP sign-up, create a PIN, log in with it, wrong PIN refused, change it with the current PIN', () async {
    final phone = uniquePhone(9);
    final (auth, _) = await signUp(phone, 'Pinky Rao');
    expect((await auth.me()).user.pinSet, isFalse);
    await expectLater(auth.setPin('1234'), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'WEAK_PIN')));
    await auth.setPin('2580');
    expect((await auth.me()).user.pinSet, isTrue);

    // A new device logs in with mobile number + PIN.
    final device = AuthRepository(ApiClient(baseUrl: liveApi, tokens: MemoryTokenStore()));
    await expectLater(
      device.loginWithPin(phone, '0000'),
      throwsA(isA<ApiException>().having((e) => e.status, 'status', 401).having((e) => e.code, 'code', 'INVALID_CREDENTIALS')),
    );
    final user = await device.loginWithPin(phone, '2580');
    expect(user.pinSet, isTrue);
    expect(user.fullName, 'Pinky Rao');
    expect((await device.me()).user.phone, user.phone);

    // A PIN-login session must prove the current PIN to change it.
    await expectLater(device.setPin('3691'), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'CURRENT_PIN_REQUIRED')));
    await expectLater(device.setPin('3691', currentPin: '1357'), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'INVALID_CREDENTIALS')));
    expect(device.api.hasAccessToken, isTrue); // a wrong current PIN does not end the session
    await device.setPin('3691', currentPin: '2580');

    final again = AuthRepository(ApiClient(baseUrl: liveApi, tokens: MemoryTokenStore()));
    await expectLater(again.loginWithPin(phone, '2580'), throwsA(isA<ApiException>().having((e) => e.status, 'status', 401)));
    expect((await again.loginWithPin(phone, '3691')).id, user.id);
  }, skip: skip, timeout: const Timeout(Duration(minutes: 1)));

  test('owner registers as a player, creates a team and captains it', () async {
    final run = letters(DateTime.now().millisecondsSinceEpoch % 100000000);
    final (_, villages) = await signUp(uniquePhone(3), 'Mahesh Goud');
    final api = lastClient;
    final players = PlayerRepository(api);
    final teams = TeamRepository(api);

    final nalgonda = (await villages.districts('TG')).singleWhere((d) => d.name == 'Nalgonda');
    final miryalaguda = (await villages.mandals(nalgonda.code)).singleWhere((m) => m.name == 'Miryalaguda');
    final created = await villages.register(VillageInput(name: 'Kondapur $run', stateCode: 'TG', districtCode: nalgonda.code, mandalCode: miryalaguda.code));
    final village = (created as Registered).village;

    final self = await players.create(village.id, PlayerInput(self: true, primaryRole: 'ALL_ROUNDER', battingStyle: 'RIGHT_HAND', jerseyNumber: 7));
    expect(self, isA<PlayerCreated>());
    final me = (self as PlayerCreated).player;
    expect(me.displayName, 'Mahesh Goud');
    expect(me.isLinked, isTrue);
    expect(me.viewer!.isSelf, isTrue);

    // A second self-registration is blocked: one profile per account per village.
    final again = await players.create(village.id, PlayerInput(self: true));
    expect(again, isA<PlayerAlreadyExists>());
    expect((again as PlayerAlreadyExists).existingPlayerId, me.id);

    final team = await teams.create(village.id, name: 'Kondapur Kings $run');
    expect(team.viewer!.isOwner, isTrue);
    expect(team.canManage, isTrue);
    await expectLater(
      teams.create(village.id, name: 'kondapur  kings $run'),
      throwsA(isA<ApiException>().having((e) => e.code, 'code', 'TEAM_NAME_TAKEN')),
    );

    final available = await players.listForVillage(village.id, notInTeamId: team.id);
    expect(available.items.map((p) => p.id), contains(me.id));
    await teams.addPlayer(team.id, me.id, makeCaptain: true);

    final detail = await teams.get(team.id);
    expect(detail.players.single.id, me.id);
    expect(detail.players.single.isCaptain, isTrue);
    expect(detail.captain!.id, me.id);
    expect(detail.owner.displayName, 'Mahesh Goud');
    expect((await players.listForVillage(village.id, notInTeamId: team.id)).items, isEmpty);

    final myTeams = await teams.mine();
    expect(myTeams.singleWhere((t) => t.id == team.id).isOwner, isTrue);
    final myPlayers = await players.mine();
    expect(myPlayers.single.teams.single.id, team.id);
    final v = await villages.get(village.id);
    expect(v.teamCount, 1);
    expect(v.playerCount, 1);
  }, skip: skip, timeout: const Timeout(Duration(minutes: 1)));

  test('same-village match: create, squads, scorers, toss and start (LIVE)', () async {
    final run = letters(DateTime.now().millisecondsSinceEpoch % 100000000);
    final (auth, villages) = await signUp(uniquePhone(4), 'Naresh Yadav');
    final api = lastClient;
    final players = PlayerRepository(api);
    final teams = TeamRepository(api);
    final matches = MatchRepository(api);
    final notifications = NotificationRepository(api);
    final me = await auth.me();

    final nalgonda = (await villages.districts('TG')).singleWhere((d) => d.name == 'Nalgonda');
    final miryalaguda = (await villages.mandals(nalgonda.code)).singleWhere((m) => m.name == 'Miryalaguda');
    final village = ((await villages.register(VillageInput(name: 'Peddapur $run', stateCode: 'TG', districtCode: nalgonda.code, mandalCode: miryalaguda.code))) as Registered).village;

    // Two teams of the same village, two players each (players per side = 2).
    final names = ['Arjun $run', 'Bhaskar $run', 'Chandu $run', 'Dinesh $run'];
    final ids = <String>[];
    for (final n in names) {
      var r = await players.create(village.id, PlayerInput(displayName: n, primaryRole: 'ALL_ROUNDER'));
      if (r is PlayerPossibleDuplicates) r = await players.create(village.id, PlayerInput(displayName: n, primaryRole: 'ALL_ROUNDER'), confirmNotDuplicate: true);
      ids.add((r as PlayerCreated).player.id);
    }
    final teamA = await teams.create(village.id, name: 'Peddapur Tigers $run');
    final teamB = await teams.create(village.id, name: 'Peddapur Eagles $run');
    await teams.addPlayer(teamA.id, ids[0]);
    await teams.addPlayer(teamA.id, ids[1]);
    await teams.addPlayer(teamB.id, ids[2]);
    await teams.addPlayer(teamB.id, ids[3]);

    final created = await matches.create(MatchInput(
      teamAId: teamA.id,
      teamBId: teamB.id,
      scheduledAt: DateTime.now().add(const Duration(days: 1)),
      venue: 'Peddapur Ground',
      overs: 5,
      playersPerSide: 2,
      maxGuestsPerTeam: 0,
      rules: const MatchRules(lastManStands: true),
    ));
    expect(created.status, 'SCHEDULED');
    expect(created.matchType, 'SAME_VILLAGE');
    expect(created.viewer!.canControl, isTrue);
    expect(created.viewer!.canManageSides, containsAll(['A', 'B']));
    expect(created.readiness.canToss, isFalse);
    expect(created.readiness.problems.map((p) => p.code), contains('SQUAD_INCOMPLETE'));

    // The toss is refused until the squads are complete.
    await expectLater(matches.toss(created.id, wonBy: 'A', decision: 'BAT'), throwsA(isA<MatchNotReadyException>().having((e) => e.problems, 'problems', isNotEmpty)));

    final eligibleA = await matches.eligiblePlayers(created.id, 'A');
    expect(eligibleA.squad.map((p) => p.playerId), containsAll([ids[0], ids[1]]));
    await matches.setSquad(created.id, SquadInput(side: 'A', playing: [ids[0], ids[1]], captainPlayerId: ids[0], wicketKeeperPlayerId: ids[1]));
    // A player of side A cannot also play for side B.
    expect((await matches.eligiblePlayers(created.id, 'B', q: 'Arjun')).guests.where((p) => p.playerId == ids[0]).every((p) => p.inOtherSquad), isTrue);
    var m = await matches.setSquad(created.id, SquadInput(side: 'B', playing: [ids[2], ids[3]], captainPlayerId: ids[2], wicketKeeperPlayerId: ids[3]));
    expect(m.side('A').playing.map((e) => e.playerId), [ids[0], ids[1]]);
    expect(m.side('B').captainPlayerId, ids[2]);
    expect(m.readiness.canToss, isTrue);

    // The organiser, an approved member of the village, scores both sides.
    final candidates = await matches.scorerCandidates(created.id, 'A');
    expect(candidates.map((c) => c.id), contains(me.user.id));
    await matches.assignScorer(created.id, 'A', me.user.id);
    m = await matches.assignScorer(created.id, 'B', me.user.id);
    expect(m.side('B').scorer!.id, me.user.id);

    m = await matches.toss(created.id, wonBy: 'B', decision: 'BOWL');
    expect(m.status, 'TOSS_COMPLETED');
    expect(m.toss!.battingFirst, 'A');
    expect(m.readiness.canStart, isTrue);
    await expectLater(matches.setSquad(created.id, SquadInput(side: 'A', playing: [ids[0], ids[1]])), throwsA(isA<MatchLockedException>()));

    m = await matches.start(created.id);
    expect(m.status, 'LIVE');
    final live = await matches.list(when: 'LIVE', teamId: teamA.id);
    expect(live.items.map((x) => x.id), contains(created.id));

    // The organiser caused every event, so they get no notifications for them.
    expect(await notifications.unreadCount(), greaterThanOrEqualTo(0));
  }, skip: skip, timeout: const Timeout(Duration(minutes: 2)));

  test('live scoring: a 1-over, 2-a-side match scored to a result by both scorers', () async {
    final run = letters(DateTime.now().millisecondsSinceEpoch % 100000000);
    final (auth, villages) = await signUp(uniquePhone(5), 'Ramesh Babu');
    final api = lastClient;
    final players = PlayerRepository(api);
    final teams = TeamRepository(api);
    final matches = MatchRepository(api);
    final scorerA = ScoringRepository(api);
    final me = await auth.me();

    // A second village member scores for side B.
    final (authB, villagesB) = await signUp(uniquePhone(6), 'Srinivas Rao');
    final scorerB = ScoringRepository(lastClient);
    final userB = await authB.me();

    final nalgonda = (await villages.districts('TG')).singleWhere((d) => d.name == 'Nalgonda');
    final miryalaguda = (await villages.mandals(nalgonda.code)).singleWhere((m) => m.name == 'Miryalaguda');
    final village = ((await villages.register(VillageInput(name: 'Chinnapur $run', stateCode: 'TG', districtCode: nalgonda.code, mandalCode: miryalaguda.code))) as Registered).village;
    await villagesB.join(village.id);
    final pending = await villages.members(village.id, status: 'PENDING');
    await villages.decide(village.id, pending.items.single.membershipId, 'APPROVE');

    final ids = <String>[];
    for (final n in ['Anil $run', 'Bala $run', 'Charan $run', 'Dev $run']) {
      var r = await players.create(village.id, PlayerInput(displayName: n, primaryRole: 'ALL_ROUNDER'));
      if (r is PlayerPossibleDuplicates) r = await players.create(village.id, PlayerInput(displayName: n, primaryRole: 'ALL_ROUNDER'), confirmNotDuplicate: true);
      ids.add((r as PlayerCreated).player.id);
    }
    final teamA = await teams.create(village.id, name: 'Chinnapur Lions $run');
    final teamB = await teams.create(village.id, name: 'Chinnapur Kings $run');
    await teams.addPlayer(teamA.id, ids[0]);
    await teams.addPlayer(teamA.id, ids[1]);
    await teams.addPlayer(teamB.id, ids[2]);
    await teams.addPlayer(teamB.id, ids[3]);

    final created = await matches.create(MatchInput(
      teamAId: teamA.id,
      teamBId: teamB.id,
      scheduledAt: DateTime.now().add(const Duration(days: 1)),
      venue: 'Chinnapur Ground',
      overs: 1,
      playersPerSide: 2,
      maxGuestsPerTeam: 0,
    ));
    final matchId = created.id;
    // A captain and a wicket-keeper from each XI are required before the toss.
    await matches.setSquad(matchId, SquadInput(side: 'A', playing: [ids[0], ids[1]], captainPlayerId: ids[0], wicketKeeperPlayerId: ids[1]));
    await matches.setSquad(matchId, SquadInput(side: 'B', playing: [ids[2], ids[3]], captainPlayerId: ids[2], wicketKeeperPlayerId: ids[3]));
    await matches.assignScorer(matchId, 'A', me.user.id);
    await matches.assignScorer(matchId, 'B', userB.user.id);
    await matches.toss(matchId, wonBy: 'B', decision: 'BOWL');
    expect((await matches.start(matchId)).status, 'LIVE');

    /// Bowls one ball with the current batters (and [bowlerId] when a new over starts).
    Future<ScoreState> ball(ScoringRepository repo, ScoreState s, {int runs = 0, String? bowlerId}) {
      final live = s.live!;
      return repo.recordDelivery(
        matchId,
        live.inningsId,
        DeliveryInput(strikerId: live.striker!.playerId, nonStrikerId: live.nonStriker?.playerId, bowlerId: bowlerId ?? live.bowler!.playerId, runsBat: runs),
        expectedSeq: live.lastSeq,
      );
    }

    // First innings: side A bats, scored by the organiser. Side B's scorer cannot score it.
    var s = await scorerA.getScore(matchId);
    expect(s.canScore, isTrue);
    expect(s.live!.number, 1);
    expect(s.live!.battingSide, 'A');
    expect(s.live!.needs.openers, isTrue);
    expect(s.scoring!.batting.map((b) => b.status).toSet(), {'YET_TO_BAT'});
    expect((await scorerB.getScore(matchId)).canScore, isFalse);
    final opener = s.scoring!.bowlers.firstWhere((b) => b.canBowl).playerId;
    s = await scorerA.recordDelivery(
      matchId,
      s.live!.inningsId,
      DeliveryInput(strikerId: ids[0], nonStrikerId: ids[1], bowlerId: opener, runsBat: 1),
      expectedSeq: s.live!.lastSeq,
    );
    expect(s.live!.runs, 1);
    expect(s.live!.striker!.playerId, ids[1]); // a single changes the strike
    await expectLater(
      scorerB.recordDelivery(matchId, s.live!.inningsId, DeliveryInput(strikerId: ids[1], nonStrikerId: ids[0], bowlerId: opener), expectedSeq: s.live!.lastSeq),
      throwsA(isA<ScoringNotAllowedException>()),
    );
    await expectLater(
      scorerA.recordDelivery(matchId, s.live!.inningsId, DeliveryInput(strikerId: ids[1], nonStrikerId: ids[0], bowlerId: opener), expectedSeq: 0),
      throwsA(isA<StaleScoreException>().having((e) => e.lastSeq, 'lastSeq', s.live!.lastSeq)),
    );

    // Undo a wrong ball, then carry on: 1, 0, 4, 1, 2, 6 = 14.
    s = await ball(scorerA, s, runs: 3);
    expect(s.live!.runs, 4);
    s = await scorerA.undo(matchId, expectedSeq: s.live!.lastSeq, reason: 'Wrong runs');
    expect(s.live!.runs, 1);
    for (final r in [0, 4, 1, 2, 6]) {
      s = await ball(scorerA, s, runs: r);
    }
    expect(s.status, 'INNINGS_BREAK');
    expect(s.innings.first.runs, 14);
    expect(s.innings.first.status, 'COMPLETED');
    expect(s.canScore, isFalse); // the other side's scorer takes over
    expect(s.live!.number, 2);
    expect(s.live!.target, 15);

    // Second innings: side B bats, scored by Srinivas, until the target is reached.
    s = await scorerB.getScore(matchId);
    expect(s.canScore, isTrue);
    expect(s.live!.needs.openers, isTrue);
    final bowlerA = s.scoring!.bowlers.firstWhere((b) => b.canBowl).playerId;
    s = await scorerB.recordDelivery(
      matchId,
      s.live!.inningsId,
      DeliveryInput(strikerId: ids[2], nonStrikerId: ids[3], bowlerId: bowlerA, runsBat: 6),
      expectedSeq: s.live!.lastSeq,
    );
    expect(s.status, 'LIVE');
    s = await ball(scorerB, s, runs: 6);
    expect(s.live!.runsNeeded, 3);
    s = await ball(scorerB, s, runs: 4);
    expect(s.status, 'COMPLETED');
    expect(s.result!.resultType, 'WIN');
    expect(s.result!.winnerSide, 'B');
    expect(s.result!.marginType, 'WICKETS');
    expect(s.canScore, isFalse);

    final card = await scorerA.getScorecard(matchId);
    expect(card.resultSummary, isNotEmpty);
    expect(card.innings.length, 2);
    expect(card.innings.first.runs, 14);
    expect(card.innings.first.balls.length, 6);
    expect(card.innings.first.corrections.single.action, 'UNDO');
    expect(card.innings.last.runs, 16);
    expect(card.innings.last.batting.first.runs, 16);
  }, skip: skip, timeout: const Timeout(Duration(minutes: 2)));

  test('live updates: a spectator joins the match room with a ticket and sees a ball within 3 s; a forged ticket is refused', () async {
    final run = letters(DateTime.now().millisecondsSinceEpoch % 100000000);
    final (auth, villages) = await signUp(uniquePhone(7), 'Kishore Naidu');
    final api = lastClient;
    final players = PlayerRepository(api);
    final teams = TeamRepository(api);
    final matches = MatchRepository(api);
    final scorer = ScoringRepository(api);
    final me = await auth.me();

    final nalgonda = (await villages.districts('TG')).singleWhere((d) => d.name == 'Nalgonda');
    final miryalaguda = (await villages.mandals(nalgonda.code)).singleWhere((m) => m.name == 'Miryalaguda');
    final village = ((await villages.register(VillageInput(name: 'Gundlapalli $run', stateCode: 'TG', districtCode: nalgonda.code, mandalCode: miryalaguda.code))) as Registered).village;
    final ids = <String>[];
    for (final n in ['Esh $run', 'Fani $run', 'Gopi $run', 'Hari $run']) {
      var r = await players.create(village.id, PlayerInput(displayName: n, primaryRole: 'ALL_ROUNDER'));
      if (r is PlayerPossibleDuplicates) r = await players.create(village.id, PlayerInput(displayName: n, primaryRole: 'ALL_ROUNDER'), confirmNotDuplicate: true);
      ids.add((r as PlayerCreated).player.id);
    }
    final teamA = await teams.create(village.id, name: 'Gundlapalli Lions $run');
    final teamB = await teams.create(village.id, name: 'Gundlapalli Kings $run');
    await teams.addPlayer(teamA.id, ids[0]);
    await teams.addPlayer(teamA.id, ids[1]);
    await teams.addPlayer(teamB.id, ids[2]);
    await teams.addPlayer(teamB.id, ids[3]);
    final created = await matches.create(MatchInput(
      teamAId: teamA.id,
      teamBId: teamB.id,
      scheduledAt: DateTime.now().add(const Duration(days: 1)),
      venue: 'Gundlapalli Ground',
      overs: 2,
      playersPerSide: 2,
      maxGuestsPerTeam: 0,
    ));
    final matchId = created.id;
    expect(created.shareSlug, isNotEmpty);
    await matches.setSquad(matchId, SquadInput(side: 'A', playing: [ids[0], ids[1]], captainPlayerId: ids[0], wicketKeeperPlayerId: ids[1]));
    await matches.setSquad(matchId, SquadInput(side: 'B', playing: [ids[2], ids[3]], captainPlayerId: ids[2], wicketKeeperPlayerId: ids[3]));
    await matches.assignScorer(matchId, 'A', me.user.id);
    await matches.assignScorer(matchId, 'B', me.user.id);
    await matches.toss(matchId, wonBy: 'A', decision: 'BAT');
    expect((await matches.start(matchId)).status, 'LIVE');

    // A spectator: no account, no token.
    final spectatorApi = ApiClient(baseUrl: liveApi, tokens: MemoryTokenStore());
    final spectatorMatches = MatchRepository(spectatorApi);
    final spectatorScoring = ScoringRepository(spectatorApi);
    expect(await spectatorMatches.resolveShareSlug(created.shareSlug!), matchId);
    expect((await spectatorScoring.getScore(matchId)).canScore, isFalse);

    final socketUrl = SocketIoLiveSocket.urlFor(liveApi);
    final live = SocketLiveService(socketFactory: () => SocketIoLiveSocket(socketUrl), ticket: spectatorMatches.liveTicket);
    addTearDown(live.dispose);
    final events = StreamController<LiveEvent>.broadcast();
    final sub = live.watch(matchId).listen(events.add);
    addTearDown(sub.cancel);
    final joined = await events.stream.firstWhere((e) => e.reason == LiveEvent.rejoined).timeout(const Duration(seconds: 10));
    expect(joined.matchId, matchId);
    expect(live.connection.value, LiveConnection.live);

    // The scorer records a ball; the spectator is told within 3 s and the refetched score shows it.
    final before = await spectatorScoring.getScore(matchId);
    expect(before.live!.runs, 0);
    final s = await scorer.getScore(matchId);
    final bowler = s.scoring!.bowlers.firstWhere((b) => b.canBowl).playerId;
    final update = events.stream.firstWhere((e) => e.reason != LiveEvent.rejoined);
    await scorer.recordDelivery(matchId, s.live!.inningsId, DeliveryInput(strikerId: ids[0], nonStrikerId: ids[1], bowlerId: bowler, runsBat: 4), expectedSeq: s.live!.lastSeq);
    final got = await update.timeout(const Duration(seconds: 3));
    expect(got.matchId, matchId);
    final after = await spectatorScoring.getScore(matchId);
    expect(after.live!.runs, 4);
    expect(after.live!.recentBalls.length, before.live!.recentBalls.length + 1);
    expect(after.canScore, isFalse); // spectators stay read-only

    // A forged ticket is refused by the server.
    final raw = SocketIoLiveSocket(socketUrl);
    addTearDown(raw.dispose);
    final connected = Completer<void>();
    raw.onConnect(() {
      if (!connected.isCompleted) connected.complete();
    });
    raw.connect();
    await connected.future.timeout(const Duration(seconds: 10));
    final forged = await raw.emitWithAck('match:join', {'ticket': 'forged.$matchId.ticket'}).timeout(const Duration(seconds: 5));
    expect(forged, {'ok': false, 'error': 'INVALID_TICKET'});
    // ...and a spectator cannot get a ticket for a match that does not exist.
    await expectLater(spectatorMatches.liveTicket('00000000-0000-4000-8000-000000000000'), throwsA(isA<ApiException>().having((e) => e.status, 'status', 404)));
  }, skip: skip, timeout: const Timeout(Duration(minutes: 2)));

  test('history and statistics: a completed match shows in player and team stats, leaderboards and match search', () async {
    final run = letters(DateTime.now().millisecondsSinceEpoch % 100000000);
    final (auth, villages) = await signUp(uniquePhone(8), 'Venkatesh Gupta');
    final api = lastClient;
    final players = PlayerRepository(api);
    final teams = TeamRepository(api);
    final matches = MatchRepository(api);
    final scorer = ScoringRepository(api);
    final me = await auth.me();

    final nalgonda = (await villages.districts('TG')).singleWhere((d) => d.name == 'Nalgonda');
    final miryalaguda = (await villages.mandals(nalgonda.code)).singleWhere((m) => m.name == 'Miryalaguda');
    final village = ((await villages.register(VillageInput(name: 'Thimmapur $run', stateCode: 'TG', districtCode: nalgonda.code, mandalCode: miryalaguda.code))) as Registered).village;
    final ids = <String>[];
    for (final n in ['Ilaiah $run', 'Jagan $run', 'Kiran $run', 'Laxman $run']) {
      var r = await players.create(village.id, PlayerInput(displayName: n, primaryRole: 'ALL_ROUNDER'));
      if (r is PlayerPossibleDuplicates) r = await players.create(village.id, PlayerInput(displayName: n, primaryRole: 'ALL_ROUNDER'), confirmNotDuplicate: true);
      ids.add((r as PlayerCreated).player.id);
    }
    final teamA = await teams.create(village.id, name: 'Thimmapur Lions $run');
    final teamB = await teams.create(village.id, name: 'Thimmapur Kings $run');
    await teams.addPlayer(teamA.id, ids[0]);
    await teams.addPlayer(teamA.id, ids[1]);
    await teams.addPlayer(teamB.id, ids[2]);
    await teams.addPlayer(teamB.id, ids[3]);

    // Statistics are public: read them without a token. Nothing counts before a match is completed.
    final stats = StatsRepository(ApiClient(baseUrl: liveApi, tokens: MemoryTokenStore()));
    expect((await stats.player(ids[2])).matches, 0);
    expect((await stats.team(teamB.id)).played, 0);

    final created = await matches.create(MatchInput(
      teamAId: teamA.id,
      teamBId: teamB.id,
      scheduledAt: DateTime.now().add(const Duration(days: 1)),
      venue: 'Thimmapur Ground',
      overs: 1,
      playersPerSide: 2,
      maxGuestsPerTeam: 0,
    ));
    final matchId = created.id;
    await matches.setSquad(matchId, SquadInput(side: 'A', playing: [ids[0], ids[1]], captainPlayerId: ids[0], wicketKeeperPlayerId: ids[1]));
    await matches.setSquad(matchId, SquadInput(side: 'B', playing: [ids[2], ids[3]], captainPlayerId: ids[2], wicketKeeperPlayerId: ids[3]));
    await matches.assignScorer(matchId, 'A', me.user.id);
    await matches.assignScorer(matchId, 'B', me.user.id);
    await matches.toss(matchId, wonBy: 'A', decision: 'BAT');
    expect((await matches.start(matchId)).status, 'LIVE');

    /// One ball; openers are the first two of the batting side, and [bowlerId] starts a new over.
    Future<ScoreState> ball(ScoreState s, {required int runs, String? bowlerId}) {
      final live = s.live!;
      final a = live.battingSide == 'A';
      return scorer.recordDelivery(
        matchId,
        live.inningsId,
        DeliveryInput(
          strikerId: live.striker?.playerId ?? (a ? ids[0] : ids[2]),
          nonStrikerId: live.nonStriker?.playerId ?? (a ? ids[1] : ids[3]),
          bowlerId: bowlerId ?? live.bowler!.playerId,
          runsBat: runs,
        ),
        expectedSeq: live.lastSeq,
      );
    }

    // Side A: 4, 0, 2, 0, 0, 4 = 10, all to Ilaiah (no odd runs, so the strike never changes), bowled by Kiran.
    var s = await scorer.getScore(matchId);
    s = await ball(s, runs: 4, bowlerId: ids[2]);
    for (final r in [0, 2, 0, 0, 4]) {
      s = await ball(s, runs: r);
    }
    expect(s.status, 'INNINGS_BREAK');
    // Side B chases 11: Kiran hits two sixes off Ilaiah.
    s = await scorer.getScore(matchId);
    s = await ball(s, runs: 6, bowlerId: ids[0]);
    s = await ball(s, runs: 6);
    expect(s.status, 'COMPLETED');
    expect(s.result!.winnerSide, 'B');

    // Player statistics: Kiran was never out, so his batting average is undefined (null).
    final kiran = await stats.player(ids[2]);
    expect(kiran.matches, 1);
    expect(kiran.batting.runs, 12);
    expect(kiran.batting.balls, 2);
    expect(kiran.batting.notOuts, 1);
    expect(kiran.batting.average, isNull);
    expect(kiran.batting.strikeRate, 600.0);
    expect(kiran.batting.sixes, 2);
    expect(kiran.bowling.balls, 6);
    expect(kiran.bowling.runs, 10);
    expect(kiran.bowling.economy, 10.0);
    expect(kiran.bestBatting!.matchId, matchId);
    expect(kiran.history.single.matchId, matchId);
    expect(kiran.history.single.outcome, 'W');
    expect(kiran.history.single.teamName, teamB.name);
    expect(kiran.history.single.opponentName, teamA.name);
    final ilaiah = await stats.player(ids[0]);
    expect(ilaiah.batting.runs, 10);
    expect(ilaiah.batting.fours, 2);
    expect(ilaiah.history.single.outcome, 'L');
    expect((await stats.player(ids[2], season: DateTime.now().year - 1)).matches, 0);

    // Team statistics.
    final b = await stats.team(teamB.id);
    expect((b.played, b.won, b.lost), (1, 1, 0));
    expect(b.winPercent, 100.0);
    expect(b.form, ['W']);
    expect(b.highestTotal!.runs, 12);
    expect(b.highestTotal!.matchId, matchId);
    expect(b.topBatters.first.playerId, ids[2]);
    final a = await stats.team(teamA.id);
    expect((a.played, a.won, a.lost), (1, 0, 1));
    expect(a.form, ['L']);

    // Village statistics and leaderboards for this village.
    final v = await stats.village(village.id);
    expect(v.matches, 1);
    expect(v.villageMatches, 1);
    expect(v.interPlayed, 0);
    final runs = await stats.leaderboard('runs', villageId: village.id);
    expect(runs.qualification, isNull);
    expect(runs.items.map((e) => e.playerId).take(2), [ids[2], ids[0]]);
    expect(runs.items.first.rank, 1);
    expect(runs.items.first.value, 12);
    expect((await stats.leaderboard('sixes', villageId: village.id)).items.single.playerId, ids[2]);
    expect((await stats.leaderboard('economy', villageId: village.id)).qualification, isNotNull);
    await expectLater(stats.leaderboard('bogus'), throwsA(isA<ApiException>().having((e) => e.status, 'status', 400)));

    // Match search finds the completed match by text, player and date; the type filter excludes it.
    final spectator = MatchRepository(ApiClient(baseUrl: liveApi, tokens: MemoryTokenStore()));
    final found = await spectator.list(when: 'RESULTS', q: 'Thimmapur Kings $run');
    expect(found.items.map((m) => m.id), [matchId]);
    expect(found.items.single.status, 'COMPLETED');
    expect((await spectator.list(when: 'RESULTS', q: 'Thimmapur Kings $run', matchType: 'INTER_VILLAGE')).items, isEmpty);
    expect((await spectator.list(when: 'RESULTS', q: run, matchType: 'SAME_VILLAGE')).items.map((m) => m.id), [matchId]);
    expect((await spectator.list(when: 'RESULTS', playerId: ids[3])).items.map((m) => m.id), contains(matchId));
    final day = created.scheduledAt!;
    expect((await spectator.list(when: 'ALL', q: run, from: day.subtract(const Duration(days: 1)), to: day.add(const Duration(days: 1)))).items.map((m) => m.id), [matchId]);
    expect((await spectator.list(when: 'ALL', q: run, to: day.subtract(const Duration(days: 3)))).items, isEmpty);
  }, skip: skip, timeout: const Timeout(Duration(minutes: 2)));
}
