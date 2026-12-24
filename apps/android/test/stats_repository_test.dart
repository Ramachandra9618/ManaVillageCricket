import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/match_repositories.dart';
import 'package:mana_village_cricket/api/stats_models.dart';
import 'package:mana_village_cricket/api/stats_repository.dart';
import 'package:mana_village_cricket/api/token_store.dart';

import 'stats_fixtures.dart';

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
    test('PlayerStats parses figures, best performances and history', () {
      final s = PlayerStats.fromJson(playerStatsJson() as Map<String, dynamic>);
      expect(s.playerId, 'p1');
      expect(s.villageName, 'Rampur');
      expect(s.matches, 2);
      expect(s.batting.runs, 57);
      expect(s.batting.average, 57.0);
      expect(s.batting.strikeRate, 142.5);
      expect(s.batting.fifties, 1);
      expect(s.bowling.overs, '2.0');
      expect(s.bowling.economy, 9.0); // an integer in JSON is still a double
      expect(s.bowling.average, isNull);
      expect(s.bowling.strikeRate, isNull);
      expect(s.fielding.runOuts, 1);
      expect(s.bestBatting!.text, '51*');
      expect(s.bestBatting!.notOut, isTrue);
      expect(s.bestBowling, isNull);
      expect(s.history.map((h) => h.matchId), ['m1', 'm0']);
      expect(s.history.first.outcome, 'W');
      expect(s.history.first.battingText, '51* (30)');
      expect(s.history.first.bowlingText, '0/18 (2.0)');
      expect(s.history.last.bowled, isFalse);
      expect(s.history.last.dismissal, 'c Raju b Venu');
      expect(s.history.first.scheduledAt, isNotNull);
    });

    test('null averages and rates are kept null and shown as "–"', () {
      final s = PlayerStats.fromJson(playerStatsJson(neverOut: true) as Map<String, dynamic>);
      expect(s.batting.average, isNull);
      expect(formatRate(s.batting.average), '–');
      expect(formatRate(s.batting.strikeRate), '142.50');
      expect(formatRate(null, places: 1), '–');
      final e = LeaderboardEntry.fromJson(leaderEntry(1, 'p1', 'Ravi', value: 12) as Map<String, dynamic>);
      expect(e.battingAverage, isNull);
      expect(e.economy, isNull);
      expect(e.detailText('runs'), contains('Avg –'));
    });

    test('a player with no counted matches has empty figures and no best', () {
      final s = PlayerStats.fromJson({
        ...playerStatsJson(matches: 0, history: const []),
        'best': {'batting': null, 'bowling': null},
      } as Map<String, dynamic>);
      expect(s.matches, 0);
      expect(s.bestBatting, isNull);
      expect(s.history, isEmpty);
    });

    test('TeamStats parses the record, form, totals and leaders', () {
      final t = TeamStats.fromJson(teamStatsJson() as Map<String, dynamic>);
      expect(t.teamName, 'Rampur Lions');
      expect((t.played, t.won, t.lost, t.tied, t.noResult), (5, 3, 1, 0, 1));
      expect(t.winPercent, 75.0);
      expect(t.form, ['W', 'L', 'NR', 'W', 'W']);
      expect(t.highestTotal!.text, '142/6 (10.0) v Kondapur Kings');
      expect(t.lowestTotal, isNull);
      expect(t.topBatters.single.displayName, 'Ravi Kumar');
      expect(t.topBowlers.single.wickets, 7);

      final empty = TeamStats.fromJson({...teamStatsJson(played: 0), 'winPercent': null, 'form': [], 'highestTotal': null} as Map<String, dynamic>);
      expect(empty.winPercent, isNull);
      expect(empty.form, isEmpty);
    });

    test('VillageStats parses totals and the inter-village record', () {
      final v = VillageStats.fromJson(villageStatsJson() as Map<String, dynamic>);
      expect(v.villageName, 'Rampur');
      expect((v.teams, v.players, v.matches, v.villageMatches), (2, 14, 6, 2));
      expect((v.interPlayed, v.interWon, v.interLost, v.interTiedOrNoResult), (4, 3, 1, 0));
      expect(v.topBatters, hasLength(1));
      expect(v.topBowlers, isEmpty);
    });

    test('Leaderboard values are shown as counts or rates by category', () {
      final b = Leaderboard.fromJson(leaderboardJson('economy', qualification: 'At least 12 balls bowled', items: [leaderEntry(1, 'p1', 'Ravi', value: 6, economy: 6)]) as Map<String, dynamic>);
      expect(b.qualification, 'At least 12 balls bowled');
      expect(b.items.single.valueText('economy'), '6.00');
      expect(b.items.single.valueText('runs'), '6');
      expect(LeaderboardEntry.fromJson(leaderEntry(1, 'p1', 'Ravi', value: 132.5) as Map<String, dynamic>).valueText('strikeRate'), '132.50');
      expect(Leaderboard.fromJson(leaderboardJson('runs') as Map<String, dynamic>).qualification, isNull);
    });
  });

  group('query building', () {
    test('player stats sends only the filters that are set', () async {
      final log = <http.Request>[];
      final repo = StatsRepository(client(log, (_) => json(200, playerStatsJson())));
      await repo.player('p1');
      expect(log.last.url.path, '/players/p1/stats');
      expect(log.last.url.queryParameters, isEmpty);
      await repo.player('p1', season: 2026, teamId: 't1', from: DateTime(2026, 1, 5), to: DateTime(2026, 12, 31));
      expect(log.last.url.queryParameters, {'season': '2026', 'teamId': 't1', 'from': '2026-01-05', 'to': '2026-12-31'});
    });

    test('team and village stats call their endpoints', () async {
      final log = <http.Request>[];
      final repo = StatsRepository(client(log, (r) => json(200, r.url.path.startsWith('/teams') ? teamStatsJson() : villageStatsJson())));
      await repo.team('t1');
      await repo.village('v1');
      expect(log.map((r) => r.url.path), ['/teams/t1/stats', '/villages/v1/stats']);
    });

    test('leaderboard sends the category and filters', () async {
      final log = <http.Request>[];
      final repo = StatsRepository(client(log, (_) => json(200, leaderboardJson('average', qualification: 'At least 3 innings'))));
      final b = await repo.leaderboard('average', villageId: 'v1', season: 2025, limit: 50);
      expect(log.single.url.path, '/leaderboards');
      expect(log.single.url.queryParameters, {'category': 'average', 'villageId': 'v1', 'season': '2025', 'limit': '50'});
      expect(b.qualification, 'At least 3 innings');
    });

    test('an unknown category is reported as an ApiException (400)', () async {
      final repo = StatsRepository(client([], (_) => json(400, {'statusCode': 400, 'code': 'VALIDATION_FAILED', 'message': 'category must be one of ...'})));
      await expectLater(repo.leaderboard('bogus'), throwsA(isA<ApiException>().having((e) => e.status, 'status', 400)));
    });

    test('match search adds q, playerId, matchType and the date range', () async {
      final log = <http.Request>[];
      final repo = MatchRepository(client(log, (_) => json(200, {'items': [], 'total': 0, 'page': 1, 'limit': 20})));
      await repo.list(when: 'RESULTS', q: '  Rampur ', playerId: 'p1', matchType: 'INTER_VILLAGE', from: DateTime(2026, 3, 1), to: DateTime(2026, 3, 9));
      expect(log.single.url.queryParameters, {
        'when': 'RESULTS',
        'q': 'Rampur',
        'playerId': 'p1',
        'matchType': 'INTER_VILLAGE',
        'from': '2026-03-01',
        'to': '2026-03-09',
        'page': '1',
        'limit': '20',
      });
    });

    test('ymd pads months and days', () {
      expect(ymd(DateTime(2026, 2, 3)), '2026-02-03');
      expect(ymd(null), isNull);
    });
  });
}
