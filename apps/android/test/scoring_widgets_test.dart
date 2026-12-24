import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/match_repositories.dart';
import 'package:mana_village_cricket/api/repositories.dart';
import 'package:mana_village_cricket/api/scoring_repository.dart';
import 'package:mana_village_cricket/api/token_store.dart';
import 'package:mana_village_cricket/screens/match_details_screen.dart';
import 'package:mana_village_cricket/screens/scorecard_screen.dart';
import 'package:mana_village_cricket/screens/scoring_screen.dart';
import 'package:mana_village_cricket/state/session.dart';
import 'package:provider/provider.dart';

import 'match_fixtures.dart';
import 'scoring_fixtures.dart';

http.Response json(int s, Object b) => http.Response(jsonEncode(b), s);

/// A scripted backend: GET /matches/m1 and /score serve [detail] and [score]; writes are logged and answered by [onWrite].
class FakeBackend {
  Map<String, Object?> detail = matchDetail(status: 'LIVE', viewer: viewerJson(sides: ['A']));
  Map<String, Object?> score = scoreJson();
  http.Response Function(http.Request)? onWrite;
  final requests = <http.Request>[];

  List<http.Request> get writes => requests.where((r) => r.method == 'POST').toList();
  int get scoreReads => requests.where((r) => r.method == 'GET' && r.url.path == '/matches/m1/score').length;

  ApiClient client() => ApiClient(
        baseUrl: 'https://api.test',
        tokens: MemoryTokenStore(),
        httpClient: MockClient((r) async {
          requests.add(r);
          if (r.method == 'GET') {
            if (r.url.path == '/matches/m1/score') return json(200, score);
            if (r.url.path == '/matches/m1/scorecard') return json(200, scorecardJson());
            return json(200, detail);
          }
          return onWrite != null ? onWrite!(r) : json(200, score);
        }),
      );
}

Widget harness(FakeBackend backend, String initial) {
  final api = backend.client();
  final auth = AuthRepository(api);
  final session = SessionController(auth)..status = SessionStatus.signedIn;
  final router = GoRouter(initialLocation: initial, routes: [
    GoRoute(path: '/matches/:id', builder: (_, s) => MatchDetailsScreen(matchId: s.pathParameters['id']!)),
    GoRoute(path: '/matches/:id/score', builder: (_, s) => ScoringScreen(matchId: s.pathParameters['id']!)),
    GoRoute(path: '/matches/:id/scorecard', builder: (_, s) => ScorecardScreen(matchId: s.pathParameters['id']!)),
  ]);
  return MultiProvider(
    providers: [
      Provider.value(value: auth),
      Provider.value(value: TeamRepository(api)),
      Provider.value(value: MatchRepository(api)),
      Provider.value(value: NotificationRepository(api)),
      Provider.value(value: ScoringRepository(api)),
      ChangeNotifierProvider.value(value: session),
    ],
    child: MaterialApp.router(routerConfig: router),
  );
}

void tallScreen(WidgetTester tester) {
  tester.view.physicalSize = const Size(900, 2400);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

bool enabled(WidgetTester tester, Key key) {
  final w = tester.widget(find.byKey(key));
  if (w is ButtonStyleButton) return w.onPressed != null;
  throw StateError('not a button: $w');
}

Future<void> pick(WidgetTester tester, Key dropdown, Finder item) async {
  await tester.tap(find.byKey(dropdown));
  await tester.pumpAndSettle();
  await tester.tap(item.last);
  await tester.pumpAndSettle();
}

Map<String, dynamic> lastBody(FakeBackend b) => jsonDecode(b.writes.last.body) as Map<String, dynamic>;

/// The first ball of an innings: nobody at the crease yet.
Map<String, Object?> openersLive() => liveJson(
      openers: true,
      runs: 0,
      wickets: 0,
      overs: '0.0',
      noStriker: true,
      noNonStriker: true,
      noBowler: true,
      recentBalls: [],
      lastSeq: 0,
    );

void main() {
  group('match page scoreboard', () {
    testWidgets('shows the live score; "Score this match" only for the scorer who can score now', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()..score = scoreJson(live: liveJson(number: 2, battingSide: 'B', target: 101, runsNeeded: 47, ballsRemaining: 22, requiredRunRate: 12.82));
      await tester.pumpWidget(harness(backend, '/matches/m1'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('scoreboard')), findsOneWidget);
      expect(find.text('Rampur Lions 54/3 (6.2)'), findsOneWidget);
      expect(find.text('Ravi *'), findsOneWidget);
      expect(find.text('23 (15)'), findsOneWidget);
      expect(find.text('Suresh'), findsOneWidget);
      expect(find.text('1.2-0-14-1'), findsOneWidget);
      expect(find.text('Need 47 runs off 22 balls'), findsOneWidget);
      expect(find.textContaining('Req RR 12.82'), findsOneWidget);
      expect(find.byKey(const Key('corrected-b2')), findsOneWidget);
      expect(find.byKey(const Key('openScorecard')), findsOneWidget);
      expect(find.byKey(const Key('scoreMatch')), findsNothing);

      backend.score = scoreJson(canScore: true);
      await tester.pump(const Duration(seconds: 10));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('scoreMatch')), findsOneWidget);
      await tester.tap(find.byKey(const Key('scoreMatch')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('runs-1')), findsOneWidget);
    });

    testWidgets('refreshes the score every 10 seconds while live', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend();
      await tester.pumpWidget(harness(backend, '/matches/m1'));
      await tester.pumpAndSettle();
      final reads = backend.scoreReads;
      backend.score = scoreJson(live: liveJson(runs: 60));
      await tester.pump(const Duration(seconds: 10));
      await tester.pumpAndSettle();
      expect(backend.scoreReads, reads + 1);
      expect(find.text('Rampur Lions 54/3 (6.2)'), findsOneWidget); // innings list is from `innings`
      expect(find.byKey(const Key('scoreboard')), findsOneWidget);
    });

    testWidgets('a completed match shows the result and no score button', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()
        ..detail = matchDetail(status: 'COMPLETED', viewer: viewerJson(sides: ['A']))
        ..score = scoreJson(
          status: 'COMPLETED',
          live: liveJson(status: 'COMPLETED'),
          result: {'resultType': 'WIN', 'winnerSide': 'A', 'margin': 12, 'marginType': 'RUNS', 'summary': 'Rampur Lions won by 12 runs'},
        );
      await tester.pumpWidget(harness(backend, '/matches/m1'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('resultSummary')), findsOneWidget);
      expect(find.text('Rampur Lions won by 12 runs'), findsOneWidget);
      expect(find.byKey(const Key('scoreMatch')), findsNothing);
      expect(find.byKey(const Key('striker')), findsNothing); // no batters once the innings is over
    });
  });

  group('scoring screen', () {
    testWidgets('openers and the opening bowler must be chosen before the run buttons work', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()..score = scoreJson(canScore: true, live: openersLive());
      await tester.pumpWidget(harness(backend, '/matches/m1/score'));
      await tester.pumpAndSettle();
      expect(find.text('Choose the openers and the opening bowler'), findsOneWidget);
      expect(enabled(tester, const Key('runs-1')), isFalse);
      expect(enabled(tester, const Key('wicketButton')), isFalse);
      expect(enabled(tester, const Key('undoButton')), isFalse); // nothing to undo yet

      await pick(tester, const Key('pickStriker'), find.text('Ravi'));
      await pick(tester, const Key('pickNonStriker'), find.text('Suresh'));
      expect(enabled(tester, const Key('runs-1')), isFalse);
      await tester.tap(find.byKey(const Key('pickBowler')));
      await tester.pumpAndSettle();
      expect(find.text('Naresh: Bowled the last over'), findsWidgets); // disabled, with the reason
      expect(find.text('Old Out'), findsNothing);
      await tester.tap(find.byKey(const Key('bowlerOption-q1')).last);
      await tester.pumpAndSettle();
      expect(enabled(tester, const Key('runs-1')), isTrue);

      await tester.tap(find.byKey(const Key('runs-1')));
      await tester.pumpAndSettle();
      final post = backend.writes.single;
      expect(post.url.path, '/matches/m1/innings/i1/balls');
      final body = lastBody(backend);
      expect(body['clientEventId'], matches(RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')));
      body.remove('clientEventId');
      expect(body, {'expectedSeq': 0, 'strikerId': 'p1', 'nonStrikerId': 'p2', 'bowlerId': 'q1', 'runsBat': 1, 'extraType': 'NONE', 'extraRuns': 0});
    });

    testWidgets('a new bowler is chosen at the start of an over; batters at the crease are kept', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()..score = scoreJson(canScore: true, live: liveJson(newBowler: true));
      await tester.pumpWidget(harness(backend, '/matches/m1/score'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('pickStriker')), findsNothing);
      expect(enabled(tester, const Key('runs-4')), isFalse);
      await tester.tap(find.byKey(const Key('pickBowler')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('bowlerOption-q1')).last);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('extra-NO_BALL')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('runs-4')));
      await tester.pumpAndSettle();
      final body = lastBody(backend);
      expect(body['strikerId'], 'p1');
      expect(body['nonStrikerId'], 'p2');
      expect(body['bowlerId'], 'q1');
      expect(body['extraType'], 'NO_BALL');
      expect(body['runsBat'], 4);
      expect(body['extraRuns'], 0);
    });

    testWidgets('a new batter fills the empty place', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()..score = scoreJson(canScore: true, live: liveJson(newBatter: true, noStriker: true));
      await tester.pumpWidget(harness(backend, '/matches/m1/score'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('pickNonStriker')), findsNothing);
      expect(enabled(tester, const Key('runs-0')), isFalse);
      await pick(tester, const Key('pickStriker'), find.text('Kiran'));
      await tester.tap(find.byKey(const Key('extra-LEG_BYE')));
      await tester.pump();
      expect(enabled(tester, const Key('runs-0')), isFalse); // leg-byes need runs
      await tester.tap(find.byKey(const Key('runs-2')));
      await tester.pumpAndSettle();
      final body = lastBody(backend);
      expect(body['strikerId'], 'p3');
      expect(body['nonStrikerId'], 'p2');
      expect(body['bowlerId'], 'q1');
      expect(body['extraType'], 'LEG_BYE');
      expect(body['runsBat'], 0);
      expect(body['extraRuns'], 2);
    });

    testWidgets('on a wide the wicket dialog offers only stumped, run out, hit wicket and obstructing', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()..score = scoreJson(canScore: true);
      await tester.pumpWidget(harness(backend, '/matches/m1/score'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('extra-WIDE')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('wicketButton')));
      await tester.pumpAndSettle();
      for (final k in ['STUMPED', 'RUN_OUT', 'HIT_WICKET', 'OBSTRUCTING_THE_FIELD']) {
        expect(find.byKey(Key('wicketKind-$k')), findsOneWidget);
      }
      for (final k in ['BOWLED', 'CAUGHT', 'LBW', 'HIT_BALL_TWICE']) {
        expect(find.byKey(Key('wicketKind-$k')), findsNothing);
      }
      // Run out of the non-striker, one run completed.
      await tester.tap(find.byKey(const Key('wicketKind-RUN_OUT')));
      await tester.pumpAndSettle();
      await tester.tap(find.descendant(of: find.byKey(const Key('wicketWho')), matching: find.text('Suresh')));
      await tester.pumpAndSettle();
      await pick(tester, const Key('wicketRuns'), find.text('1'));
      await pick(tester, const Key('wicketFielder'), find.text('Sub Sam (sub)'));
      await tester.tap(find.byKey(const Key('wicketConfirm')));
      await tester.pumpAndSettle();
      final body = lastBody(backend);
      expect(body['extraType'], 'WIDE');
      expect(body['runsBat'], 0);
      expect(body['extraRuns'], 1);
      expect(body['wicket'], {'kind': 'RUN_OUT', 'dismissedPlayerId': 'p2', 'fielderId': 'q9'});
    });

    testWidgets('caught needs a catcher; a free hit allows only run-outs', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()..score = scoreJson(canScore: true);
      await tester.pumpWidget(harness(backend, '/matches/m1/score'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('freeHitBanner')), findsNothing);
      await tester.tap(find.byKey(const Key('wicketButton')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('wicketKind-CAUGHT')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('wicketWho')), findsNothing); // only the striker can be caught
      expect(enabled(tester, const Key('wicketConfirm')), isFalse);
      await pick(tester, const Key('wicketFielder'), find.text('Naresh'));
      expect(enabled(tester, const Key('wicketConfirm')), isTrue);
      await tester.tap(find.byKey(const Key('wicketConfirm')));
      await tester.pumpAndSettle();
      expect(lastBody(backend)['wicket'], {'kind': 'CAUGHT', 'dismissedPlayerId': 'p1', 'fielderId': 'q2'});
    });

    testWidgets('shows the free-hit banner and restricts wickets on a free hit', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()..score = scoreJson(canScore: true, live: liveJson(freeHit: true));
      await tester.pumpWidget(harness(backend, '/matches/m1/score'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('freeHitBanner')), findsOneWidget);
      await tester.tap(find.byKey(const Key('wicketButton')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('wicketKind-BOWLED')), findsNothing);
      expect(find.byKey(const Key('wicketKind-RUN_OUT')), findsOneWidget);
    });

    testWidgets('undo asks first and sends expectedSeq', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()..score = scoreJson(canScore: true);
      await tester.pumpWidget(harness(backend, '/matches/m1/score'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('undoButton')));
      await tester.pumpAndSettle();
      expect(find.text('Undo the last ball?'), findsOneWidget);
      await tester.tap(find.widgetWithText(FilledButton, 'Undo'));
      await tester.pumpAndSettle();
      expect(backend.writes.single.url.path, '/matches/m1/undo');
      expect(lastBody(backend), {'expectedSeq': 40});
    });

    testWidgets('STALE_SCORE reloads the score and asks the scorer to check', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()
        ..score = scoreJson(canScore: true)
        ..onWrite = (_) => json(409, {'statusCode': 409, 'code': 'STALE_SCORE', 'message': 'stale', 'details': {'lastSeq': 41}});
      await tester.pumpWidget(harness(backend, '/matches/m1/score'));
      await tester.pumpAndSettle();
      final reads = backend.scoreReads;
      backend.score = scoreJson(canScore: true, live: liveJson(runs: 58, lastSeq: 41));
      await tester.tap(find.byKey(const Key('runs-4')));
      await tester.pumpAndSettle();
      expect(backend.scoreReads, reads + 1);
      expect(find.text('The score changed; check and try again'), findsOneWidget);
      expect(find.text('Rampur Lions 58/3 (6.2)'), findsOneWidget);
      expect(enabled(tester, const Key('runs-4')), isTrue);
    });

    testWidgets('an invalid ball shows the server message', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()
        ..score = scoreJson(canScore: true)
        ..onWrite = (_) => json(400, {'statusCode': 400, 'code': 'INVALID_DELIVERY', 'message': 'Mahesh has bowled the maximum of 2 overs'});
      await tester.pumpWidget(harness(backend, '/matches/m1/score'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('runs-2')));
      await tester.pumpAndSettle();
      expect(find.text('Mahesh has bowled the maximum of 2 overs'), findsOneWidget);
    });

    testWidgets('when the innings ends the scorer is told and goes back to the match', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()..score = scoreJson(canScore: true);
      backend.onWrite = (_) => json(200, scoreJson(status: 'INNINGS_BREAK', canCorrect: true, live: liveJson(number: 2, inningsId: 'i2', battingSide: 'B', openers: true, lastSeq: 0)));
      await tester.pumpWidget(harness(backend, '/matches/m1/score'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('runs-6')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('scoringClosed')), findsOneWidget);
      expect(find.textContaining("Kondapur Kings's scorer scores the next innings"), findsOneWidget);
      expect(find.byKey(const Key('closedUndo')), findsNothing); // innings 2 has no balls yet
      backend.detail = matchDetail(status: 'INNINGS_BREAK', viewer: viewerJson(sides: ['A']));
      backend.score = scoreJson(status: 'INNINGS_BREAK');
      await tester.tap(find.byKey(const Key('backToMatch')));
      await tester.pumpAndSettle();
      expect(find.byType(MatchDetailsScreen), findsOneWidget);
    });

    testWidgets('the overflow menu offers correct and close innings by permission; a correction sends only the changes', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()..score = scoreJson(canScore: true, canCorrect: true, canControl: true);
      await tester.pumpWidget(harness(backend, '/matches/m1/score'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('scoringMenu')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('menuRetire')), findsOneWidget);
      expect(find.byKey(const Key('menuClose')), findsOneWidget);
      await tester.tap(find.byKey(const Key('menuCorrect')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('correctBall-b1')));
      await tester.pumpAndSettle();
      expect(enabled(tester, const Key('correctConfirm')), isFalse);
      await pick(tester, const Key('correctExtraType'), find.text('Leg-bye'));
      await pick(tester, const Key('correctRunsBat'), find.text('0'));
      await pick(tester, const Key('correctExtraRuns'), find.text('4'));
      await tester.enterText(find.byKey(const Key('correctReason')), 'Off the pad');
      await tester.pump();
      await tester.tap(find.byKey(const Key('correctConfirm')));
      await tester.pumpAndSettle();
      expect(backend.writes.single.url.path, '/matches/m1/balls/b1/corrections');
      expect(lastBody(backend), {'reason': 'Off the pad', 'runsBat': 0, 'extraType': 'LEG_BYE', 'extraRuns': 4});
    });

    testWidgets('retire a batter', (tester) async {
      tallScreen(tester);
      final backend = FakeBackend()..score = scoreJson(canScore: true);
      await tester.pumpWidget(harness(backend, '/matches/m1/score'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('scoringMenu')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('menuCorrect')), findsNothing);
      expect(find.byKey(const Key('menuClose')), findsNothing);
      await tester.tap(find.byKey(const Key('menuRetire')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('retirePlayer-p2')));
      await tester.tap(find.text('Retired out'));
      await tester.pump();
      await tester.tap(find.byKey(const Key('retireConfirm')));
      await tester.pumpAndSettle();
      expect(backend.writes.single.url.path, '/matches/m1/innings/i1/retirements');
      final body = lastBody(backend);
      expect(body['playerId'], 'p2');
      expect(body['kind'], 'RETIRED_OUT');
      expect(body['expectedSeq'], 40);
    });
  });

  testWidgets('scorecard: batting with dismissals, extras, did not bat, fall of wickets, bowling, balls and corrections', (tester) async {
    tallScreen(tester);
    final backend = FakeBackend();
    await tester.pumpWidget(harness(backend, '/matches/m1/scorecard'));
    await tester.pumpAndSettle();
    expect(find.text('Rampur Lions won by 12 runs'), findsOneWidget);
    expect(find.text('c Naresh b Mahesh'), findsOneWidget);
    expect(find.text('Extras: 8 (b 1, lb 2, w 4, nb 1)'), findsOneWidget);
    expect(find.text('Did not bat: Kiran'), findsOneWidget);
    expect(find.text('1-35 (Ravi, 4.3 ov)'), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('bowlingTable-1')), matching: find.text('Mahesh')), findsOneWidget);
    expect(find.text('7.00'), findsOneWidget);
    await tester.scrollUntilVisible(find.byKey(const Key('ballRow-b2')), 200, scrollable: find.byType(Scrollable).last);
    expect(find.descendant(of: find.byKey(const Key('ballRow-b2')), matching: find.text('corrected')), findsOneWidget);
    await tester.scrollUntilVisible(find.textContaining('Corrected: ball #2 (Wrong fielder)'), 200, scrollable: find.byType(Scrollable).last);
    expect(find.textContaining('Undone: ball #3'), findsOneWidget);
  });
}
