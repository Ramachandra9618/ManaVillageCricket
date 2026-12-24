import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/match_repositories.dart';
import 'package:mana_village_cricket/api/repositories.dart';
import 'package:mana_village_cricket/api/stats_repository.dart';
import 'package:mana_village_cricket/api/token_store.dart';
import 'package:mana_village_cricket/screens/leaderboards_screen.dart';
import 'package:mana_village_cricket/screens/matches_screen.dart';
import 'package:mana_village_cricket/screens/player_profile_screen.dart';
import 'package:mana_village_cricket/screens/team_details_screen.dart';
import 'package:mana_village_cricket/state/session.dart';
import 'package:mana_village_cricket/widgets/stats_widgets.dart';
import 'package:provider/provider.dart';

import 'match_fixtures.dart';
import 'stats_fixtures.dart';

http.Response json(int s, Object b) => http.Response(jsonEncode(b), s);

/// Records every request and answers with [handler].
ApiClient scripted(List<http.Request> log, http.Response Function(http.Request) handler) => ApiClient(
      baseUrl: 'https://api.test',
      tokens: MemoryTokenStore(),
      httpClient: MockClient((r) async {
        log.add(r);
        return handler(r);
      }),
    );

/// App providers and a router whose first page is [home]; other pages are named placeholders.
Widget harness(Widget home, ApiClient api, {bool signedIn = false}) {
  final auth = AuthRepository(api);
  final session = SessionController(auth);
  if (signedIn) session.status = SessionStatus.signedIn;
  Widget page(String name) => Scaffold(appBar: AppBar(), body: Text(name));
  final router = GoRouter(routes: [
    GoRoute(path: '/', builder: (_, _) => home),
    GoRoute(path: '/players/:id', builder: (_, s) => page('player page ${s.pathParameters['id']}')),
    GoRoute(path: '/matches/:id', builder: (_, s) => page('match page ${s.pathParameters['id']}')),
    GoRoute(path: '/teams/:id', builder: (_, s) => page('team page ${s.pathParameters['id']}')),
    GoRoute(path: '/villages/:id', builder: (_, s) => page('village page ${s.pathParameters['id']}')),
    GoRoute(path: '/leaderboards', builder: (_, s) => page('leaderboards ${s.uri.query}')),
  ]);
  return MultiProvider(
    providers: [
      Provider.value(value: auth),
      Provider.value(value: VillageRepository(api)),
      Provider.value(value: PlayerRepository(api)),
      Provider.value(value: TeamRepository(api)),
      Provider.value(value: MatchRepository(api)),
      Provider.value(value: StatsRepository(api)),
      ChangeNotifierProvider.value(value: session),
    ],
    child: MaterialApp.router(routerConfig: router),
  );
}

void tallScreen(WidgetTester tester) {
  tester.view.physicalSize = const Size(900, 3200);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

const village = {
  'id': 'v1',
  'name': 'Rampur',
  'stateCode': 'TG',
  'stateName': 'Telangana',
  'district': 'Nalgonda',
  'mandal': 'Miryalaguda',
  'status': 'ACTIVE',
};

const playerDetail = {
  'id': 'p1',
  'villageId': 'v1',
  'displayName': 'Ravi Kumar',
  'primaryRole': 'BATTER',
  'battingStyle': 'RIGHT_HAND',
  'bowlingStyle': null,
  'jerseyNumber': 7,
  'photoUrl': null,
  'status': 'ACTIVE',
  'isLinked': false,
  'createdAt': '2026-12-22T10:00:00Z',
  'village': village,
  'linkedUser': null,
  'teams': [],
  'viewer': null,
};

const teamDetail = {
  'id': 't1',
  'villageId': 'v1',
  'villageName': 'Rampur',
  'villagePlace': {'mandal': 'Miryalaguda', 'district': 'Nalgonda', 'stateCode': 'TG'},
  'name': 'Rampur Lions',
  'description': null,
  'logoUrl': null,
  'status': 'ACTIVE',
  'owner': {'userId': 'u1', 'displayName': 'Ravi Kumar'},
  'captain': null,
  'playerCount': 0,
  'createdAt': '2026-12-22T10:00:00Z',
  'village': village,
  'players': [],
  'formerPlayers': [],
  'viewer': {'canManage': false, 'isOwner': false},
};

String statText(WidgetTester tester, Finder within, String label) =>
    tester.widget<Text>(find.descendant(of: within, matching: find.byKey(Key('stat-$label')))).data!;

void main() {
  group('player statistics', () {
    testWidgets('shows batting, bowling and fielding figures with "–" for undefined averages; history opens the match', (tester) async {
      tallScreen(tester);
      final log = <http.Request>[];
      await tester.pumpWidget(harness(
        const PlayerProfileScreen(playerId: 'p1'),
        scripted(log, (r) => json(200, r.url.path == '/players/p1/stats' ? playerStatsJson(neverOut: true) : playerDetail)),
      ));
      await tester.pumpAndSettle();

      final batting = find.byKey(const Key('battingStats'));
      final bowling = find.byKey(const Key('bowlingStats'));
      expect(statText(tester, batting, 'Runs'), '57');
      expect(statText(tester, batting, 'Average'), '–'); // never dismissed
      expect(statText(tester, batting, 'Strike rate'), '142.50');
      expect(statText(tester, bowling, 'Overs'), '2.0');
      expect(statText(tester, bowling, 'Bowl avg'), '–');
      expect(statText(tester, bowling, 'Economy'), '9.00');
      expect(statText(tester, find.byKey(const Key('fieldingStats')), 'Run outs'), '1');
      expect(find.text('Best batting: 51*'), findsOneWidget);
      expect(find.textContaining('Best bowling'), findsNothing);
      expect(find.textContaining('Statistics · 2 matches'), findsOneWidget);

      expect(find.byKey(const Key('history-m1')), findsOneWidget);
      expect(find.byKey(const Key('history-m0')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('history-m1')), matching: find.text('W')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('history-m1')), matching: find.textContaining('Bat 51* (30) · Bowl 0/18 (2.0) · 1 ct')), findsOneWidget);
      // Newest first, as the server sends them.
      expect(tester.getTopLeft(find.byKey(const Key('history-m1'))).dy, lessThan(tester.getTopLeft(find.byKey(const Key('history-m0'))).dy));

      await tester.tap(find.byKey(const Key('history-m1')));
      await tester.pumpAndSettle();
      expect(find.text('match page m1'), findsOneWidget);
    });

    testWidgets('the season chips refetch with the season', (tester) async {
      tallScreen(tester);
      final log = <http.Request>[];
      await tester.pumpWidget(harness(
        const PlayerProfileScreen(playerId: 'p1'),
        scripted(log, (r) {
          if (r.url.path != '/players/p1/stats') return json(200, playerDetail);
          return json(200, r.url.queryParameters.containsKey('season') ? playerStatsJson(matches: 0, history: const []) : playerStatsJson());
        }),
      ));
      await tester.pumpAndSettle();
      final year = DateTime.now().year;
      expect(log.where((r) => r.url.path == '/players/p1/stats').single.url.queryParameters, isEmpty);

      await tester.tap(find.byKey(Key('season-${year - 1}')));
      await tester.pumpAndSettle();
      expect(log.last.url.path, '/players/p1/stats');
      expect(log.last.url.queryParameters, {'season': '${year - 1}'});
      expect(find.text('No completed matches in ${year - 1}.'), findsOneWidget);
      expect(find.byKey(const Key('battingStats')), findsNothing);

      await tester.tap(find.byKey(const Key('season-all')));
      await tester.pumpAndSettle();
      expect(log.last.url.queryParameters, isEmpty);
      expect(find.byKey(const Key('battingStats')), findsOneWidget);
    });

    testWidgets('a stats failure does not hide the profile and can be retried', (tester) async {
      tallScreen(tester);
      var fail = true;
      await tester.pumpWidget(harness(
        const PlayerProfileScreen(playerId: 'p1'),
        scripted([], (r) {
          if (r.url.path != '/players/p1/stats') return json(200, playerDetail);
          return fail ? json(500, {'statusCode': 500, 'code': 'INTERNAL', 'message': 'Server error'}) : json(200, playerStatsJson());
        }),
      ));
      await tester.pumpAndSettle();
      expect(find.text('Ravi Kumar'), findsWidgets);
      expect(find.textContaining('Statistics could not be loaded'), findsOneWidget);
      fail = false;
      await tester.tap(find.byKey(const Key('statsRetry')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('battingStats')), findsOneWidget);
    });
  });

  group('team statistics', () {
    testWidgets('shows the record, win %, form, totals and leaders', (tester) async {
      tallScreen(tester);
      await tester.pumpWidget(harness(
        const TeamDetailsScreen(teamId: 't1'),
        scripted([], (r) => json(200, r.url.path == '/teams/t1/stats' ? teamStatsJson() : teamDetail)),
      ));
      await tester.pumpAndSettle();
      final record = find.byKey(const Key('teamRecord'));
      expect(statText(tester, record, 'Played'), '5');
      expect(statText(tester, record, 'Won'), '3');
      expect(statText(tester, record, 'Lost'), '1');
      expect(statText(tester, record, 'No result'), '1');
      expect(statText(tester, record, 'Win %'), '75.0');
      final form = find.byKey(const Key('teamForm'));
      expect(find.descendant(of: form, matching: find.text('W')), findsNWidgets(3));
      expect(find.descendant(of: form, matching: find.text('L')), findsOneWidget);
      expect(find.descendant(of: form, matching: find.text('NR')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('highestTotal')), matching: find.text('142/6 (10.0) v Kondapur Kings')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('lowestTotal')), matching: find.text('–')), findsOneWidget);
      expect(find.text('Top batters'), findsOneWidget);
      expect(find.text('Top bowlers'), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('leader-p2')), matching: find.text('7')), findsOneWidget);

      await tester.tap(find.byKey(const Key('leader-p1')));
      await tester.pumpAndSettle();
      expect(find.text('player page p1'), findsOneWidget);
    });

    testWidgets('a team without completed matches says so', (tester) async {
      tallScreen(tester);
      await tester.pumpWidget(harness(
        const TeamDetailsScreen(teamId: 't1'),
        scripted([], (r) => json(
              200,
              r.url.path == '/teams/t1/stats'
                  ? {...teamStatsJson(played: 0), 'won': 0, 'lost': 0, 'noResult': 0, 'winPercent': null, 'form': [], 'highestTotal': null, 'topBatters': [], 'topBowlers': []}
                  : teamDetail,
            )),
      ));
      await tester.pumpAndSettle();
      expect(find.text('No completed matches yet.'), findsOneWidget);
      expect(find.byKey(const Key('teamRecord')), findsNothing);
    });
  });

  testWidgets('village statistics: matches, inter-village record, leaders and a link to the village leaderboards', (tester) async {
    tallScreen(tester);
    final log = <http.Request>[];
    await tester.pumpWidget(harness(
      const Scaffold(body: SingleChildScrollView(child: VillageStatsSection(villageId: 'v1', villageName: 'Rampur'))),
      scripted(log, (_) => json(200, villageStatsJson())),
    ));
    await tester.pumpAndSettle();
    expect(log.single.url.path, '/villages/v1/stats');
    final record = find.byKey(const Key('villageRecord'));
    expect(statText(tester, record, 'Matches'), '6');
    expect(statText(tester, record, 'Inter-village'), '4');
    expect(statText(tester, record, 'Won'), '3');
    expect(statText(tester, record, 'Lost'), '1');
    expect(find.byKey(const Key('leader-p1')), findsOneWidget);
    expect(find.text('No figures yet.'), findsOneWidget); // no bowlers yet
    await tester.tap(find.byKey(const Key('villageLeaderboardsButton')));
    await tester.pumpAndSettle();
    expect(find.text('leaderboards villageId=v1&villageName=Rampur'), findsOneWidget);
  });

  group('leaderboards', () {
    testWidgets('switching category refetches; the qualification text is shown when given; entries open the player', (tester) async {
      tallScreen(tester);
      final log = <http.Request>[];
      await tester.pumpWidget(harness(
        const LeaderboardsScreen(),
        scripted(log, (r) {
          final c = r.url.queryParameters['category']!;
          return json(200, c == 'average' ? leaderboardJson('average', qualification: 'At least 3 innings', items: [leaderEntry(1, 'p2', 'Suresh Reddy', value: 44.5, average: 44.5)]) : leaderboardJson(c));
        }),
      ));
      await tester.pumpAndSettle();
      expect(log.single.url.path, '/leaderboards');
      expect(log.single.url.queryParameters['category'], 'runs');
      expect(find.byKey(const Key('qualification')), findsNothing);
      expect(find.byKey(const Key('leader-p1')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('leader-p1')), matching: find.text('120')), findsOneWidget);

      await tester.tap(find.byKey(const Key('category-average')));
      await tester.pumpAndSettle();
      expect(log, hasLength(2));
      expect(log.last.url.queryParameters['category'], 'average');
      expect(find.text('Qualification: At least 3 innings'), findsOneWidget);
      expect(find.byKey(const Key('leader-p1')), findsNothing);
      expect(find.descendant(of: find.byKey(const Key('leader-p2')), matching: find.text('44.50')), findsOneWidget);

      await tester.tap(find.byKey(Key('season-${DateTime.now().year}')));
      await tester.pumpAndSettle();
      expect(log.last.url.queryParameters, {'category': 'average', 'season': '${DateTime.now().year}', 'limit': '50'});

      await tester.tap(find.byKey(const Key('leader-p2')));
      await tester.pumpAndSettle();
      expect(find.text('player page p2'), findsOneWidget);
    });

    testWidgets('opened for a village: filters by it and can switch to all villages', (tester) async {
      tallScreen(tester);
      final log = <http.Request>[];
      await tester.pumpWidget(harness(
        const LeaderboardsScreen(villageId: 'v1', villageName: 'Rampur'),
        scripted(log, (r) => json(200, leaderboardJson(r.url.queryParameters['category']!, items: const []))),
      ));
      await tester.pumpAndSettle();
      expect(log.single.url.queryParameters['villageId'], 'v1');
      expect(find.text('Rampur'), findsOneWidget);
      expect(find.textContaining('No players qualify yet'), findsOneWidget);

      await tester.tap(find.byKey(const Key('villageFilter')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('All villages').last);
      await tester.pumpAndSettle();
      expect(log.last.url.queryParameters.containsKey('villageId'), isFalse);
    });

    testWidgets('an error is shown', (tester) async {
      await tester.pumpWidget(harness(
        const LeaderboardsScreen(),
        scripted([], (_) => json(400, {'statusCode': 400, 'code': 'VALIDATION_FAILED', 'message': 'Unknown category'})),
      ));
      await tester.pumpAndSettle();
      expect(find.text('Unknown category'), findsOneWidget);
    });
  });

  group('match search', () {
    Map<String, Object?> page(List<Map<String, Object?>> items) => {'items': items, 'total': items.length, 'page': 1, 'limit': 20};

    testWidgets('typing is debounced into one request with q; type filter and clearing refetch', (tester) async {
      tallScreen(tester);
      final log = <http.Request>[];
      await tester.pumpWidget(harness(
        const MatchesScreen(),
        scripted(log, (r) => json(200, page(r.url.queryParameters['q'] == 'Kondapur' ? [matchSummary('m7', status: 'COMPLETED')] : [matchSummary('m1')]))),
      ));
      await tester.pumpAndSettle();
      expect(log.single.url.queryParameters, {'when': 'UPCOMING', 'page': '1', 'limit': '20'});
      expect(find.byKey(const Key('match-m1')), findsOneWidget);

      await tester.enterText(find.byKey(const Key('matchSearch')), 'Kond');
      await tester.pump(const Duration(milliseconds: 200));
      await tester.enterText(find.byKey(const Key('matchSearch')), 'Kondapur ');
      await tester.pump(const Duration(milliseconds: 200));
      expect(log, hasLength(1)); // still waiting for the typing to stop
      await tester.pump(MatchesScreen.searchDelay);
      await tester.pumpAndSettle();
      expect(log, hasLength(2));
      expect(log.last.url.queryParameters, {'when': 'UPCOMING', 'q': 'Kondapur', 'page': '1', 'limit': '20'});
      expect(find.byKey(const Key('match-m7')), findsOneWidget);
      expect(find.byKey(const Key('match-m1')), findsNothing);

      await tester.tap(find.byKey(const Key('type-INTER_VILLAGE')));
      await tester.pumpAndSettle();
      expect(log.last.url.queryParameters, {'when': 'UPCOMING', 'q': 'Kondapur', 'matchType': 'INTER_VILLAGE', 'page': '1', 'limit': '20'});

      await tester.tap(find.byKey(const Key('clearSearch')));
      await tester.pumpAndSettle();
      expect(log.last.url.queryParameters, {'when': 'UPCOMING', 'matchType': 'INTER_VILLAGE', 'page': '1', 'limit': '20'});
      expect(find.byKey(const Key('match-m1')), findsOneWidget);

      // The Results tab searches with the same filters; completed matches open in the match centre.
      await tester.enterText(find.byKey(const Key('matchSearch')), 'Kondapur');
      await tester.pump(MatchesScreen.searchDelay);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('tab-Results')));
      await tester.pumpAndSettle();
      final results = log.lastWhere((r) => r.url.queryParameters['when'] == 'RESULTS');
      expect(results.url.queryParameters['q'], 'Kondapur');
      expect(results.url.queryParameters['matchType'], 'INTER_VILLAGE');
      await tester.tap(find.byKey(const Key('match-m7')));
      await tester.pumpAndSettle();
      expect(find.text('match page m7'), findsOneWidget);
    });

    testWidgets('no results for a search says so', (tester) async {
      await tester.pumpWidget(harness(const MatchesScreen(), scripted([], (r) => json(200, page(r.url.queryParameters.containsKey('q') ? [] : [matchSummary('m1')])))));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('matchSearch')), 'zzz');
      await tester.pump(MatchesScreen.searchDelay);
      await tester.pumpAndSettle();
      expect(find.text('No matches match your search.'), findsOneWidget);
    });

    testWidgets('the leaderboards action opens the leaderboards', (tester) async {
      await tester.pumpWidget(harness(const MatchesScreen(), scripted([], (_) => json(200, page(const [])))));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('leaderboardsAction')));
      await tester.pumpAndSettle();
      expect(find.textContaining('leaderboards'), findsOneWidget);
    });
  });
}
