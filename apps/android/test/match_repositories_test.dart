import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/match_models.dart';
import 'package:mana_village_cricket/api/match_repositories.dart';
import 'package:mana_village_cricket/api/token_store.dart';

import 'match_fixtures.dart';

ApiClient client(List<http.Request> log, http.Response Function(http.Request) handler) => ApiClient(
      baseUrl: 'https://api.test',
      tokens: MemoryTokenStore(),
      httpClient: MockClient((r) async {
        log.add(r);
        return handler(r);
      }),
    );

http.Response json(int s, Object b) => http.Response(jsonEncode(b), s);

void main() {
  group('parsing', () {
    test('MatchDetail parses teams, squads, readiness, viewer, toss and rules', () {
      final m = MatchDetail.fromJson(matchDetail(
        status: 'TOSS_COMPLETED',
        viewer: viewerJson(control: true, sides: ['A', 'B']),
        canStart: false,
        problems: [
          {'code': 'SCORER_MISSING', 'side': 'B', 'stage': 'START', 'message': 'Kondapur Kings needs a scorer'}
        ],
        teamA: matchTeam('A',
            playing: [squadEntry('p1', 'Ravi', order: 1), squadEntry('p9', 'Guest Guy', order: 2, guest: true, guestVillage: 'Nakrekal')],
            substitutes: [squadEntry('p3', 'Sub One')],
            captain: 'p1',
            keeper: 'p9',
            scorer: {'userId': 'u5', 'displayName': 'Scorer Sam'}),
        toss: {'wonBy': 'B', 'decision': 'BOWL', 'battingFirst': 'A', 'recordedAt': '2027-01-14T03:50:00.000Z'},
      ) as Map<String, dynamic>);
      expect(m.status, 'TOSS_COMPLETED');
      expect(m.isInterVillage, isTrue);
      expect(m.statusLabel, 'Toss done');
      expect(m.side('A').playing.map((e) => e.playerId), ['p1', 'p9']);
      expect(m.side('A').playing[1].isGuest, isTrue);
      expect(m.side('A').playing[1].guestVillageName, 'Nakrekal');
      expect(m.side('A').substitutes.single.battingOrder, isNull);
      expect(m.side('A').captainPlayerId, 'p1');
      expect(m.side('A').wicketKeeperPlayerId, 'p9');
      expect(m.side('A').scorer!.displayName, 'Scorer Sam');
      expect(m.side('B').scorer, isNull);
      expect(m.toss!.battingFirst, 'A');
      expect(m.readiness.canStart, isFalse);
      expect(m.readiness.problems.single.side, 'B');
      expect(m.readiness.problems.single.stage, 'START');
      expect(m.viewer!.canControl, isTrue);
      expect(m.viewer!.canManageSides, ['A', 'B']);
      expect(m.rules.maxOversPerBowler, 2);
      expect(m.officials.single.displayName, 'Venkat Rao');
      expect(m.organizer.displayName, 'Ravi Kumar');
    });

    test('MatchDetail for a signed-out viewer has no viewer', () {
      expect(MatchDetail.fromJson(matchDetail() as Map<String, dynamic>).viewer, isNull);
    });

    test('MatchSummary and NotificationPage parse list responses', () async {
      final log = <http.Request>[];
      final repo = MatchRepository(client(log, (_) => json(200, {'items': [matchSummary('m1', status: 'DRAFT', awaiting: true, invitation: 'PENDING')], 'total': 1, 'page': 1, 'limit': 20})));
      final page = await repo.list(when: 'ALL', mine: true);
      expect(log.single.url.path, '/matches');
      expect(log.single.url.queryParameters, {'when': 'ALL', 'mine': 'true', 'page': '1', 'limit': '20'});
      final m = page.items.single;
      expect(m.awaitingMyResponse, isTrue);
      expect(m.teams[1].invitationStatus, 'PENDING');
      expect(m.teamName('B'), 'Kondapur Kings');

      final nrepo = NotificationRepository(client(log, (_) => json(200, {'items': [notificationJson('n1'), notificationJson('n2', read: true, link: null)], 'total': 2, 'page': 1, 'limit': 30, 'unread': 1})));
      final n = await nrepo.list();
      expect(n.unread, 1);
      expect(n.items.first.read, isFalse);
      expect(n.items.first.matchLocation, '/matches/m1');
      expect(n.items.last.matchLocation, isNull);
    });
  });

  group('request bodies', () {
    test('create sends the match input with rules and UTC time', () async {
      final log = <http.Request>[];
      final repo = MatchRepository(client(log, (_) => json(201, matchDetail(status: 'DRAFT'))));
      await repo.create(MatchInput(
        teamAId: 't1',
        teamBId: 't2',
        scheduledAt: DateTime.utc(2027, 1, 14, 4),
        venue: ' ZP Ground ',
        overs: 10,
        title: '  ',
        playersPerSide: 11,
        maxGuestsPerTeam: 2,
        rules: const MatchRules(maxOversPerBowler: 2, lastManStands: true),
        visibility: 'PUBLIC',
      ));
      expect(log.single.method, 'POST');
      expect(log.single.url.path, '/matches');
      expect(jsonDecode(log.single.body), {
        'teamAId': 't1',
        'teamBId': 't2',
        'scheduledAt': '2027-01-14T04:00:00.000Z',
        'venue': 'ZP Ground',
        'overs': 10,
        'playersPerSide': 11,
        'maxGuestsPerTeam': 2,
        'rules': {'wideRuns': 1, 'noBallRuns': 1, 'wideIsReball': true, 'noBallIsReball': true, 'freeHitOnNoBall': true, 'maxOversPerBowler': 2, 'lastManStands': true},
        'visibility': 'PUBLIC',
      });
    });

    test('playing-xi, toss, respond, scorer and status bodies', () async {
      final log = <http.Request>[];
      final repo = MatchRepository(client(log, (_) => json(200, matchDetail())));
      await repo.setSquad('m1', SquadInput(side: 'A', playing: ['p1', 'p2'], substitutes: ['p3'], captainPlayerId: 'p1', wicketKeeperPlayerId: 'p2'));
      expect(log.last.url.path, '/matches/m1/playing-xi');
      expect(jsonDecode(log.last.body), {'side': 'A', 'playing': ['p1', 'p2'], 'substitutes': ['p3'], 'captainPlayerId': 'p1', 'wicketKeeperPlayerId': 'p2'});

      await repo.toss('m1', wonBy: 'B', decision: 'BOWL');
      expect(log.last.url.path, '/matches/m1/toss');
      expect(jsonDecode(log.last.body), {'wonBy': 'B', 'decision': 'BOWL'});

      await repo.respond('m1', accept: true);
      expect(log.last.url.path, '/matches/m1/respond');
      expect(jsonDecode(log.last.body), {'action': 'ACCEPT'});
      await repo.respond('m1', accept: false, note: ' Ground not available ');
      expect(jsonDecode(log.last.body), {'action': 'DECLINE', 'note': 'Ground not available'});

      await repo.assignScorer('m1', 'A', 'u5');
      expect(jsonDecode(log.last.body), {'side': 'A', 'userId': 'u5'});

      await repo.start('m1');
      expect(log.last.url.path, '/matches/m1/start');

      await repo.changeStatus('m1', 'CANCEL', reason: 'Rain');
      expect(jsonDecode(log.last.body), {'action': 'CANCEL', 'reason': 'Rain'});
      await repo.changeStatus('m1', 'RESUME');
      expect(jsonDecode(log.last.body), {'action': 'RESUME'});
    });

    test('eligible players and scorer candidates', () async {
      final log = <http.Request>[];
      final repo = MatchRepository(client(log, (r) {
        if (r.url.path.endsWith('eligible-players')) {
          return json(200, {
            'squad': [
              {'playerId': 'p1', 'displayName': 'Ravi', 'primaryRole': 'BATTER', 'jerseyNumber': 7, 'isGuest': false, 'villageName': 'Rampur', 'inOtherSquad': false}
            ],
            'guests': [
              {'playerId': 'p8', 'displayName': 'Gopal', 'primaryRole': 'BOWLER', 'jerseyNumber': null, 'isGuest': true, 'villageName': 'Nakrekal', 'inOtherSquad': true}
            ],
            'maxGuests': 2,
          });
        }
        return json(200, [
          {'userId': 'u5', 'displayName': 'Scorer Sam', 'reason': 'GUEST_PLAYER', 'label': 'Guest player from Kodad'}
        ]);
      }));
      final e = await repo.eligiblePlayers('m1', 'A', q: ' gop ');
      expect(log.last.url.queryParameters, {'side': 'A', 'q': 'gop'});
      expect(e.squad.single.jerseyNumber, 7);
      expect(e.guests.single.isGuest, isTrue);
      expect(e.guests.single.inOtherSquad, isTrue);
      final c = await repo.scorerCandidates('m1', 'B');
      expect(log.last.url.path, '/matches/m1/scorer-candidates');
      expect(c.single.id, 'u5');
      expect(c.single.label, 'Guest player from Kodad');
      expect(c.single.reason, 'GUEST_PLAYER');
      await repo.scorerCandidates('m1', 'B', q: ' 98765 43210 ');
      expect(log.last.url.queryParameters, {'side': 'B', 'q': '98765 43210'});
    });

    test('a new guest is added by name; similar names come back first', () async {
      final log = <http.Request>[];
      final repo = MatchRepository(client(log, (r) {
        final body = jsonDecode(r.body) as Map<String, dynamic>;
        if (body['confirmNotDuplicate'] != true) {
          return json(409, {'statusCode': 409, 'code': 'PLAYER_POSSIBLE_DUPLICATE', 'message': 'Similar', 'details': {'candidates': [{'playerId': 'p9', 'displayName': 'Ramesh Goud', 'villageName': 'Rampur'}]}});
        }
        return json(201, {'playerId': 'p10', 'displayName': 'Ramesh Goud', 'primaryRole': 'BATTER', 'jerseyNumber': null, 'isGuest': true, 'villageName': 'Rampur', 'inOtherSquad': false});
      }));
      final first = await repo.addGuest('m1', 'A', ' Ramesh Goud ');
      expect(first, isA<GuestSimilarNames>().having((g) => g.names, 'names', ['Ramesh Goud']));
      final second = await repo.addGuest('m1', 'A', 'Ramesh Goud', confirmNotDuplicate: true);
      expect(second, isA<GuestAdded>().having((g) => g.player.isGuest, 'isGuest', true));
      expect(log.map((r) => '${r.method} ${r.url.path}').toSet(), {'POST /matches/m1/guests'});
      expect(jsonDecode(log.first.body), {'side': 'A', 'displayName': 'Ramesh Goud'});
      expect(jsonDecode(log.last.body), {'side': 'A', 'displayName': 'Ramesh Goud', 'confirmNotDuplicate': true});
    });

    test('notifications: unread count and mark read', () async {
      final log = <http.Request>[];
      final repo = NotificationRepository(client(log, (r) => r.url.path.endsWith('unread-count') ? json(200, {'unread': 3}) : json(200, {'unread': 2})));
      expect(await repo.unreadCount(), 3);
      expect(await repo.markRead(['n1']), 2);
      expect(log.last.url.path, '/notifications/read');
      expect(jsonDecode(log.last.body), {'ids': ['n1']});
      await repo.markRead();
      expect(jsonDecode(log.last.body), <String, dynamic>{});
    });
  });

  group('error mapping', () {
    test('MATCH_NOT_READY carries the problems and lists them in the message', () async {
      final repo = MatchRepository(client([], (_) => json(400, {
            'statusCode': 400,
            'code': 'MATCH_NOT_READY',
            'message': 'The match is not ready for the toss',
            'details': {
              'problems': [
                {'code': 'SQUAD_INCOMPLETE', 'side': 'A', 'stage': 'TOSS', 'message': 'Rampur Lions needs 11 players (9 picked)'},
                {'code': 'KEEPER_MISSING', 'side': 'B', 'stage': 'TOSS', 'message': 'Kondapur Kings has no wicket-keeper'},
              ],
            },
          })));
      try {
        await repo.toss('m1', wonBy: 'A', decision: 'BAT');
        fail('expected an exception');
      } on MatchNotReadyException catch (e) {
        expect(e.code, 'MATCH_NOT_READY');
        expect(e.problems.map((p) => p.code), ['SQUAD_INCOMPLETE', 'KEEPER_MISSING']);
        expect(e.userMessage, contains('Rampur Lions needs 11 players (9 picked)'));
        expect(e.userMessage, contains('Kondapur Kings has no wicket-keeper'));
      }
    });

    test('INVITATION_CLOSED maps to a readable message by invitation status', () async {
      final repo = MatchRepository(client([], (_) => json(409, {
            'statusCode': 409,
            'code': 'INVITATION_CLOSED',
            'message': 'This invitation is expired',
            'details': {'invitationStatus': 'EXPIRED'},
          })));
      await expectLater(
        repo.respond('m1', accept: true),
        throwsA(isA<InvitationClosedException>()
            .having((e) => e.invitationStatus, 'invitationStatus', 'EXPIRED')
            .having((e) => e.userMessage, 'userMessage', contains('expired'))),
      );
    });

    test('MATCH_LOCKED is typed; other errors pass through unchanged', () async {
      var code = 'MATCH_LOCKED';
      final repo = MatchRepository(client([], (_) => json(409, {'statusCode': 409, 'code': code, 'message': 'Squads are locked after the toss'})));
      await expectLater(repo.setSquad('m1', SquadInput(side: 'A', playing: [])), throwsA(isA<MatchLockedException>()));
      code = 'FORBIDDEN';
      await expectLater(
        repo.setSquad('m1', SquadInput(side: 'A', playing: [])),
        throwsA(isA<ApiException>().having((e) => e.code, 'code', 'FORBIDDEN').having((e) => e is MatchLockedException, 'typed', isFalse)),
      );
    });
  });

  group('live and share links', () {
    test('liveTicket posts to /live-ticket; resolveShareSlug reads /matches/share/:slug; shareSlug is parsed', () async {
      final log = <http.Request>[];
      final repo = MatchRepository(client(log, (r) {
        if (r.url.path.endsWith('/live-ticket')) return json(200, {'matchId': 'm1', 'ticket': 'tkt', 'expiresAt': '2026-12-24T10:05:00.000Z'});
        return json(200, {'matchId': 'm1'});
      }));
      expect(await repo.liveTicket('m1'), 'tkt');
      expect(log.last.method, 'POST');
      expect(log.last.url.path, '/matches/m1/live-ticket');
      expect(await repo.resolveShareSlug('abc123'), 'm1');
      expect(log.last.method, 'GET');
      expect(log.last.url.path, '/matches/share/abc123');
      expect(MatchDetail.fromJson(matchDetail() as Map<String, dynamic>).shareSlug, 'abc123');
    });
  });
}
