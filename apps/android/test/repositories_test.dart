import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/models.dart';
import 'package:mana_village_cricket/api/repositories.dart';
import 'package:mana_village_cricket/api/token_store.dart';

// Response payloads below follow the documented API contract (docs/api/openapi.json, packages/shared-types).

final existingVillage = {
  'id': '6f1c2c1e-1111-4a6b-9b1e-000000000001',
  'name': 'Rampur',
  'stateCode': 'TG',
  'stateName': 'Telangana',
  'district': 'Nalgonda',
  'mandal': 'Miryalaguda',
  'gramPanchayat': null,
  'pinCode': '508207',
  'status': 'ACTIVE',
  'createdAt': '2026-12-22T10:00:00.000Z',
  'description': null,
  'ownerDisplayName': 'Ravi Kumar',
  'memberCount': 12,
};

VillageRepository repoReturning(int status, Object body) => VillageRepository(ApiClient(
      baseUrl: 'https://api.test',
      tokens: MemoryTokenStore(),
      httpClient: MockClient((_) async => http.Response(jsonEncode(body), status)),
    ));

final input = VillageInput(name: ' Rampur ', stateCode: 'TG', districtCode: 514, mandalCode: 4664, pinCode: '');

void main() {
  test('VillageInput serialises trimmed values and nulls for blanks', () {
    expect(input.toJson(), {
      'name': 'Rampur',
      'stateCode': 'TG',
      'districtCode': 514,
      'mandalCode': 4664,
      'gramPanchayat': null,
      'pinCode': null,
      'latitude': null,
      'longitude': null,
      'description': null,
    });
    expect(input.toJson(confirmNotDuplicate: true)['confirmNotDuplicate'], isTrue);
  });

  test('register maps VILLAGE_EXACT_DUPLICATE to ExactDuplicate with the existing village', () async {
    final result = await repoReturning(409, {
      'statusCode': 409,
      'code': 'VILLAGE_EXACT_DUPLICATE',
      'message': 'This village is already registered.',
      'details': {'registrationRequestId': 'r1', 'existingVillage': existingVillage, 'actions': ['REQUEST_MEMBERSHIP']},
    }).register(input);
    expect(result, isA<ExactDuplicate>());
    final existing = (result as ExactDuplicate).existing;
    expect(existing.name, 'Rampur');
    expect(existing.ownerDisplayName, 'Ravi Kumar');
    expect(existing.memberCount, 12);
  });

  test('register maps VILLAGE_POSSIBLE_DUPLICATE to candidates', () async {
    final result = await repoReturning(409, {
      'statusCode': 409,
      'code': 'VILLAGE_POSSIBLE_DUPLICATE',
      'message': 'Villages with similar names exist nearby.',
      'details': {
        'registrationRequestId': 'r2',
        'candidates': [
          {'village': existingVillage, 'score': 0.95, 'reasons': ['PHONETIC_MATCH', 'SAME_MANDAL'], 'distanceKm': null},
        ],
      },
    }).register(input);
    final candidates = (result as PossibleDuplicates).candidates;
    expect(candidates.single.reasons, ['PHONETIC_MATCH', 'SAME_MANDAL']);
    expect(candidates.single.score, 0.95);
  });

  test('register returns Registered and the review flag', () async {
    final detail = {...existingVillage, 'status': 'PENDING_REVIEW', 'latitude': 17.05, 'longitude': 79.58, 'admins': [], 'viewer': null, 'memberCount': 1};
    final result = await repoReturning(201, {'village': detail, 'outcome': 'SUBMITTED_FOR_REVIEW', 'candidates': []}).register(input, confirmNotDuplicate: true);
    expect(result, isA<Registered>());
    expect((result as Registered).submittedForReview, isTrue);
    expect(result.village.latitude, 17.05);
  });

  test('other API errors are rethrown', () async {
    expect(
      () => repoReturning(400, {'statusCode': 400, 'code': 'PROFILE_INCOMPLETE', 'message': 'Add your full name'}).register(input),
      throwsA(isA<ApiException>().having((e) => e.code, 'code', 'PROFILE_INCOMPLETE')),
    );
  });

  test('VillageDetail parses viewer and admins', () {
    final v = VillageDetail.fromJson({
      ...existingVillage,
      'latitude': '17.1',
      'longitude': null,
      'admins': [
        {'userId': 'u1', 'displayName': 'Ravi Kumar', 'role': 'OWNER'}
      ],
      'viewer': {
        'membershipId': 'm1',
        'membershipStatus': 'PENDING',
        'adminRole': null,
        'canManage': false,
        'isPlatformAdmin': false,
        'accessRequests': [
          {'id': 'a1', 'type': 'ADMIN_ACCESS', 'status': 'PENDING', 'createdAt': '2026-12-22T10:00:00Z'}
        ],
      },
    }..['latitude'] = 17.1);
    expect(v.admins.single.role, 'OWNER');
    expect(v.viewer!.membershipStatus, 'PENDING');
    expect(v.viewer!.hasPending('ADMIN_ACCESS'), isTrue);
    expect(v.viewer!.hasPending('OWNERSHIP_DISPUTE'), isFalse);
  });

  group('players and teams', () {
    final playerJson = {
      'id': 'p1',
      'villageId': 'v1',
      'displayName': 'Ravi Kumar',
      'primaryRole': 'ALL_ROUNDER',
      'battingStyle': 'RIGHT_HAND',
      'bowlingStyle': null,
      'jerseyNumber': 7,
      'photoUrl': null,
      'status': 'ACTIVE',
      'isLinked': true,
      'createdAt': '2026-12-22T10:00:00.000Z',
    };
    final playerDetail = {
      ...playerJson,
      'village': existingVillage,
      'linkedUser': {'id': 'u1', 'displayName': 'Ravi Kumar'},
      'dateOfBirth': '1998-04-15',
      'teams': [
        {'teamId': 't1', 'teamName': 'Rampur Lions', 'teamStatus': 'ACTIVE', 'jerseyNumber': 10, 'joinedAt': '2026-12-22T10:00:00Z', 'leftAt': null, 'isCaptain': true},
        {'teamId': 't2', 'teamName': 'Old Boys', 'teamStatus': 'ACTIVE', 'jerseyNumber': null, 'joinedAt': '2026-01-01T10:00:00Z', 'leftAt': '2026-06-01T10:00:00Z', 'isCaptain': false},
      ],
      'viewer': {'canEdit': true, 'canManage': false, 'isSelf': true},
    };

    ApiClient client(http.Response Function(http.Request) h, [List<http.Request>? log]) => ApiClient(
          baseUrl: 'https://api.test',
          tokens: MemoryTokenStore(),
          httpClient: MockClient((r) async {
            log?.add(r);
            return h(r);
          }),
        );

    test('PlayerInput create body leaves out empty values; update body sends nulls', () {
      final self = PlayerInput(self: true, primaryRole: 'BOWLER', bowlingStyle: 'RIGHT_ARM_OFF_SPIN');
      expect(self.toCreateJson(), {'self': true, 'primaryRole': 'BOWLER', 'bowlingStyle': 'RIGHT_ARM_OFF_SPIN'});
      final other = PlayerInput(displayName: '  Suresh  ', jerseyNumber: 0, dateOfBirth: '2000-01-02');
      expect(other.toCreateJson(confirmNotDuplicate: true), {
        'displayName': 'Suresh',
        'primaryRole': 'BATTER',
        'jerseyNumber': 0,
        'dateOfBirth': '2000-01-02',
        'confirmNotDuplicate': true,
      });
      expect(other.toUpdateJson(), {
        'displayName': 'Suresh',
        'primaryRole': 'BATTER',
        'battingStyle': null,
        'bowlingStyle': null,
        'jerseyNumber': 0,
        'dateOfBirth': '2000-01-02',
      });
      expect(other.toUpdateJson(includeDateOfBirth: false).containsKey('dateOfBirth'), isFalse);
    });

    test('labels are human readable', () {
      expect(roleLabel('ALL_ROUNDER'), 'All-rounder');
      expect(bowlingLabel('RIGHT_ARM_OFF_SPIN'), 'Right-arm off spin');
      expect(bowlingLabel(null), "Doesn't bowl");
      expect(battingLabel('LEFT_HAND'), 'Left-hand bat');
    });

    test('PlayerDetail parses teams, history, viewer and private date of birth', () {
      final p = PlayerDetail.fromJson(playerDetail);
      expect(p.roleLabel, 'All-rounder');
      expect(p.bowlingStyle, isNull);
      expect(p.currentTeams.single.isCaptain, isTrue);
      expect(p.pastTeams.single.teamName, 'Old Boys');
      expect(p.viewer!.isSelf, isTrue);
      expect(p.dateOfBirthVisible, isTrue);
      expect(PlayerDetail.fromJson({...playerDetail}..remove('dateOfBirth')).dateOfBirthVisible, isFalse);
    });

    test('create posts to the village and returns PlayerCreated', () async {
      final log = <http.Request>[];
      final repo = PlayerRepository(client((_) => http.Response(jsonEncode(playerDetail), 201), log));
      final r = await repo.create('v1', PlayerInput(self: true));
      expect(r, isA<PlayerCreated>());
      expect(log.single.url.path, '/villages/v1/players');
      expect(jsonDecode(log.single.body), {'self': true, 'primaryRole': 'BATTER'});
    });

    test('create maps PLAYER_POSSIBLE_DUPLICATE to candidates', () async {
      final repo = PlayerRepository(client((_) => http.Response(
          jsonEncode({
            'statusCode': 409,
            'code': 'PLAYER_POSSIBLE_DUPLICATE',
            'message': 'Similar players',
            'details': {
              'candidates': [
                {'player': {'id': 'p2', 'displayName': 'Sreenivas', 'primaryRole': 'BOWLER', 'status': 'ACTIVE', 'isLinked': false}, 'score': 0.9, 'reasons': ['PHONETIC_MATCH']},
              ],
            },
          }),
          409)));
      final r = await repo.create('v1', PlayerInput(displayName: 'Srinivas'));
      final c = (r as PlayerPossibleDuplicates).candidates.single;
      expect(c.playerId, 'p2');
      expect(c.displayName, 'Sreenivas');
      expect(c.reasons, ['PHONETIC_MATCH']);
    });

    test('create maps PLAYER_EXISTS to PlayerAlreadyExists with the existing id', () async {
      final repo = PlayerRepository(client((_) => http.Response(
          jsonEncode({'statusCode': 409, 'code': 'PLAYER_EXISTS', 'message': 'You already have a player profile in this village', 'details': {'existingPlayerId': 'p1'}}), 409)));
      final r = await repo.create('v1', PlayerInput(self: true));
      expect((r as PlayerAlreadyExists).existingPlayerId, 'p1');
    });

    test('village player list sends filters and parses team names', () async {
      final log = <http.Request>[];
      final repo = PlayerRepository(client(
          (_) => http.Response(jsonEncode({'items': [{...playerJson, 'teams': [{'id': 't1', 'name': 'Rampur Lions'}]}], 'total': 1, 'page': 1, 'limit': 50}), 200), log));
      final page = await repo.listForVillage('v1', notInTeamId: 't9', q: 'ra');
      expect(log.single.url.queryParameters, {'q': 'ra', 'notInTeamId': 't9', 'page': '1', 'limit': '50'});
      expect(page.items.single.teams.single.name, 'Rampur Lions');
    });

    final teamDetail = {
      'id': 't1',
      'villageId': 'v1',
      'villageName': 'Rampur',
      'villagePlace': {'mandal': 'Miryalaguda', 'district': 'Nalgonda', 'stateCode': 'TG'},
      'name': 'Rampur Lions',
      'description': null,
      'logoUrl': null,
      'status': 'ACTIVE',
      'owner': {'userId': 'u1', 'displayName': 'Ravi Kumar'},
      'captain': {'playerId': 'p1', 'displayName': 'Ravi Kumar'},
      'playerCount': 1,
      'createdAt': '2026-12-22T10:00:00Z',
      'village': existingVillage,
      'players': [
        {...playerJson, 'jerseyNumber': 10, 'joinedAt': '2026-12-22T10:00:00Z', 'leftAt': null, 'isCaptain': true},
      ],
      'formerPlayers': [
        {...playerJson, 'id': 'p3', 'displayName': 'Old Timer', 'joinedAt': '2026-01-01T10:00:00Z', 'leftAt': '2026-06-01T10:00:00Z', 'isCaptain': false},
      ],
      'viewer': {'canManage': true, 'isOwner': true},
    };

    test('TeamDetail parses squad, captain, former players and viewer', () {
      final t = TeamDetail.fromJson(teamDetail);
      expect(t.captain!.displayName, 'Ravi Kumar');
      expect(t.players.single.isCaptain, isTrue);
      expect(t.players.single.jerseyNumber, 10);
      expect(t.formerPlayers.single.leftAt, isNotNull);
      expect(t.canManage, isTrue);
      expect(t.villageMandal, 'Miryalaguda');
    });

    test('team create reports TEAM_NAME_TAKEN with a friendly message', () async {
      final repo = TeamRepository(client((_) => http.Response(jsonEncode({'statusCode': 409, 'code': 'TEAM_NAME_TAKEN', 'message': 'taken'}), 409)));
      await expectLater(
        repo.create('v1', name: ' Rampur Lions '),
        throwsA(isA<ApiException>().having((e) => e.code, 'code', 'TEAM_NAME_TAKEN').having((e) => e.message, 'message', contains('"Rampur Lions"'))),
      );
    });

    test('squad calls use the documented paths and bodies', () async {
      final log = <http.Request>[];
      final repo = TeamRepository(client((_) => http.Response(jsonEncode(teamDetail), 200), log));
      await repo.addPlayer('t1', 'p1', makeCaptain: true);
      await repo.setCaptain('t1', null);
      await repo.removePlayer('t1', 'p1');
      expect(log.map((r) => '${r.method} ${r.url.path}'), ['POST /teams/t1/players', 'PATCH /teams/t1', 'DELETE /teams/t1/players/p1']);
      expect(jsonDecode(log[0].body), {'playerId': 'p1', 'makeCaptain': true});
      expect(jsonDecode(log[1].body), {'captainPlayerId': null});
    });

    test('my teams carries isOwner', () async {
      final repo = TeamRepository(client((_) => http.Response(jsonEncode([{...teamDetail, 'isOwner': true}]), 200)));
      expect((await repo.mine()).single.isOwner, isTrue);
    });

    test('VillageDetail parses Phase 2 counts and the members-can-add rule', () {
      final v = VillageDetail.fromJson({...existingVillage, 'admins': [], 'viewer': null, 'teamCount': 3, 'playerCount': 21, 'membersCanAddPlayers': true});
      expect(v.teamCount, 3);
      expect(v.playerCount, 21);
      expect(v.membersCanAddPlayers, isTrue);
    });
  });
}
