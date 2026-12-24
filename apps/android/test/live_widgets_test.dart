import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/live_service.dart';
import 'package:mana_village_cricket/api/match_models.dart';
import 'package:mana_village_cricket/api/match_repositories.dart';
import 'package:mana_village_cricket/api/repositories.dart';
import 'package:mana_village_cricket/api/scoring_models.dart';
import 'package:mana_village_cricket/api/scoring_repository.dart';
import 'package:mana_village_cricket/api/token_store.dart';
import 'package:mana_village_cricket/screens/match_details_screen.dart';
import 'package:mana_village_cricket/screens/scorecard_screen.dart';
import 'package:mana_village_cricket/screens/scoring_screen.dart';
import 'package:mana_village_cricket/state/session.dart';
import 'package:mana_village_cricket/widgets/match_share.dart';
import 'package:mana_village_cricket/widgets/match_widgets.dart';
import 'package:provider/provider.dart';

import 'live_service_test.dart' show FakeLive;
import 'match_fixtures.dart';
import 'scoring_fixtures.dart';

http.Response json(int s, Object b) => http.Response(jsonEncode(b), s);

/// A scripted backend counting reads; [gate], when set, holds the score responses until completed.
class Backend {
  Map<String, Object?> detail = matchDetail(status: 'LIVE', viewer: viewerJson());
  Map<String, Object?> score = scoreJson();
  final requests = <http.Request>[];
  Completer<void>? gate;

  int reads(String path) => requests.where((r) => r.method == 'GET' && r.url.path == path).length;
  int get scoreReads => reads('/matches/m1/score');
  int get detailReads => reads('/matches/m1');
  int get cardReads => reads('/matches/m1/scorecard');

  ApiClient client() => ApiClient(
        baseUrl: 'https://api.test',
        tokens: MemoryTokenStore(),
        httpClient: MockClient((r) async {
          requests.add(r);
          if (r.url.path == '/matches/m1/score') {
            if (gate != null) await gate!.future;
            return json(200, score);
          }
          if (r.url.path == '/matches/m1/scorecard') return json(200, scorecardJson());
          if (r.method == 'GET') return json(200, detail);
          return json(200, score);
        }),
      );
}

Widget harness(Backend backend, String initial, FakeLive live) {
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
      Provider<LiveUpdates>.value(value: live),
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

void main() {
  group('match centre', () {
    testWidgets('refetches the details and score on every live update', (tester) async {
      tallScreen(tester);
      final backend = Backend();
      final live = FakeLive()..state.value = LiveConnection.live;
      await tester.pumpWidget(harness(backend, '/matches/m1', live));
      await tester.pumpAndSettle();
      expect(find.text('Rampur Lions 54/3 (6.2)'), findsOneWidget);
      final scoreReads = backend.scoreReads;
      final detailReads = backend.detailReads;

      backend.score = scoreJson(innings: [
        {'id': 'i1', 'number': 1, 'battingSide': 'A', 'status': 'IN_PROGRESS', 'runs': 58, 'wickets': 3, 'overs': '6.3', 'target': null, 'endReason': null},
      ]);
      live.update('m1');
      await tester.pumpAndSettle();
      expect(backend.scoreReads, scoreReads + 1);
      expect(backend.detailReads, detailReads + 1);
      expect(find.text('Rampur Lions 58/3 (6.3)'), findsOneWidget);
    });

    testWidgets('a burst of updates while a fetch is in flight leads to exactly one more fetch', (tester) async {
      tallScreen(tester);
      final backend = Backend();
      final live = FakeLive()..state.value = LiveConnection.live;
      await tester.pumpWidget(harness(backend, '/matches/m1', live));
      await tester.pumpAndSettle();
      final reads = backend.scoreReads;

      backend.gate = Completer<void>();
      for (var i = 0; i < 6; i++) {
        live.update('m1');
        await tester.pump();
      }
      expect(backend.scoreReads, reads + 1); // only the first is in flight
      final gate = backend.gate!;
      backend.gate = null;
      gate.complete();
      await tester.pumpAndSettle();
      expect(backend.scoreReads, reads + 2);
    });

    testWidgets('polls every 30 s while connected and every 10 s while offline', (tester) async {
      tallScreen(tester);
      final backend = Backend();
      final live = FakeLive()..state.value = LiveConnection.live;
      await tester.pumpWidget(harness(backend, '/matches/m1', live));
      await tester.pumpAndSettle();
      final reads = backend.scoreReads;
      await tester.pump(const Duration(seconds: 10));
      await tester.pumpAndSettle();
      expect(backend.scoreReads, reads);
      await tester.pump(const Duration(seconds: 20));
      await tester.pumpAndSettle();
      expect(backend.scoreReads, reads + 1);

      live.state.value = LiveConnection.offline;
      await tester.pump(const Duration(seconds: 10));
      await tester.pumpAndSettle();
      expect(backend.scoreReads, reads + 2);
    });

    testWidgets('refetches when the app returns to the foreground', (tester) async {
      tallScreen(tester);
      final backend = Backend();
      final live = FakeLive()..state.value = LiveConnection.live;
      await tester.pumpWidget(harness(backend, '/matches/m1', live));
      await tester.pumpAndSettle();
      final reads = backend.scoreReads;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(backend.scoreReads, reads + 1);
    });

    testWidgets('the indicator shows Live, Connecting… and Reconnecting…; none before the match starts', (tester) async {
      tallScreen(tester);
      final backend = Backend();
      final live = FakeLive()..state.value = LiveConnection.connecting;
      await tester.pumpWidget(harness(backend, '/matches/m1', live));
      await tester.pumpAndSettle();
      expect(find.text('Connecting…'), findsOneWidget);
      live.state.value = LiveConnection.live;
      await tester.pump();
      expect(find.text('● Live'), findsOneWidget);
      expect((tester.widget<Text>(find.byKey(const Key('liveIndicator'))).style?.color), Colors.green.shade700);
      live.state.value = LiveConnection.offline;
      await tester.pump();
      expect(find.text('Reconnecting…'), findsOneWidget);

      // A scheduled match has no indicator; a live update that starts it brings it in.
      backend.detail = matchDetail(status: 'SCHEDULED', viewer: viewerJson());
      live.state.value = LiveConnection.live;
      live.update('m1', 'STATUS');
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('liveIndicator')), findsNothing);
      backend.detail = matchDetail(status: 'LIVE', viewer: viewerJson());
      live.update('m1', 'START');
      await tester.pumpAndSettle();
      expect(find.text('● Live'), findsOneWidget);
    });

    testWidgets('a spectator sees no scoring or control actions, but can share and copy the link', (tester) async {
      tallScreen(tester);
      final backend = Backend()..detail = matchDetail(status: 'LIVE', viewer: null);
      final live = FakeLive()..state.value = LiveConnection.live;
      final shared = <String>[];
      final original = shareText;
      shareText = (t) async => shared.add(t);
      addTearDown(() => shareText = original);
      String? clipboard;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') clipboard = (call.arguments as Map)['text'] as String;
        return null;
      });
      addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));

      await tester.pumpWidget(harness(backend, '/matches/m1', live));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('scoreMatch')), findsNothing);
      expect(find.byKey(const Key('controlCard')), findsNothing);

      await tester.tap(find.byKey(const Key('shareMatch')));
      await tester.pumpAndSettle();
      expect(shared.single, 'Rampur Lions 54/3 (6.2 ov) vs Kondapur Kings · Live — watch live: http://localhost:3000/m/abc123');

      await tester.tap(find.byKey(const Key('copyMatchLink')));
      await tester.pumpAndSettle();
      expect(clipboard, 'http://localhost:3000/m/abc123');
      expect(find.text('Link copied'), findsOneWidget);
    });
  });

  group('share text', () {
    MatchDetail detail(String status) => MatchDetail.fromJson(matchDetail(status: status));
    ScoreState score(Map<String, Object?> j) => ScoreState.fromJson(j);
    const link = 'https://mvc.example/m/abc123';

    test('the link is WEB_BASE_URL/m/shareSlug', () {
      expect(matchShareLink(detail('LIVE'), webBaseUrl: 'https://mvc.example/'), link);
      expect(matchShareLink(MatchDetail.fromJson({...matchDetail(), 'shareSlug': null})), isNull);
    });

    test('before the start: teams, time and venue', () {
      final m = detail('SCHEDULED');
      expect(matchShareText(m, null, link), 'Rampur Lions vs Kondapur Kings · ${formatMatchTime(m.scheduledAt)} · ZP High School Ground — watch live: $link');
    });

    test('a chase shows both totals and what is needed', () {
      final s = score(scoreJson(
        live: liveJson(number: 2, battingSide: 'B', target: 101, runsNeeded: 47, ballsRemaining: 22),
        innings: [
          {'id': 'i1', 'number': 1, 'battingSide': 'A', 'status': 'COMPLETED', 'runs': 100, 'wickets': 7, 'overs': '10.0', 'target': null, 'endReason': 'OVERS'},
          {'id': 'i2', 'number': 2, 'battingSide': 'B', 'status': 'IN_PROGRESS', 'runs': 54, 'wickets': 3, 'overs': '6.2', 'target': 101, 'endReason': null},
        ],
      ));
      expect(matchShareText(detail('LIVE'), s, link),
          'Rampur Lions 100/7 (10.0 ov) vs Kondapur Kings 54/3 (6.2 ov) · Kondapur Kings need 47 off 22 balls — watch live: $link');
    });

    test('a finished match shows the result and links to the scorecard', () {
      final s = score(scoreJson(
        status: 'COMPLETED',
        live: liveJson(status: 'COMPLETED'),
        result: {'resultType': 'WIN', 'winnerSide': 'A', 'margin': 12, 'marginType': 'RUNS', 'summary': 'Rampur Lions won by 12 runs'},
      ));
      expect(matchShareText(detail('COMPLETED'), s, link), 'Rampur Lions 54/3 (6.2 ov) vs Kondapur Kings · Rampur Lions won by 12 runs — scorecard: $link');
    });
  });

  testWidgets('scorecard refetches on a live update', (tester) async {
    tallScreen(tester);
    final backend = Backend();
    final live = FakeLive()..state.value = LiveConnection.live;
    await tester.pumpWidget(harness(backend, '/matches/m1/scorecard', live));
    await tester.pumpAndSettle();
    expect(backend.cardReads, 1);
    live.update('m1');
    await tester.pumpAndSettle();
    expect(backend.cardReads, 2);
  });

  group('scoring screen', () {
    testWidgets('keeps the next-ball choices on an update that changed nothing, and shows a changed score', (tester) async {
      tallScreen(tester);
      final backend = Backend()
        ..detail = matchDetail(status: 'LIVE', viewer: viewerJson(sides: ['A']))
        ..score = scoreJson(canScore: true, live: liveJson(newBowler: true));
      final live = FakeLive()..state.value = LiveConnection.live;
      await tester.pumpWidget(harness(backend, '/matches/m1/score', live));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('pickBowler')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('bowlerOption-q1')).last);
      await tester.pumpAndSettle();
      expect(enabled(tester, const Key('runs-4')), isTrue);

      // Our own ball (or anything that did not change the score) comes back as an update.
      final reads = backend.scoreReads;
      live.update('m1');
      await tester.pumpAndSettle();
      expect(backend.scoreReads, reads + 1);
      expect(enabled(tester, const Key('runs-4')), isTrue); // the bowler choice is kept

      // The organiser corrected a ball elsewhere: the new state is shown and the choice starts again.
      backend.score = scoreJson(canScore: true, live: liveJson(newBowler: true, lastSeq: 41, runs: 55));
      live.update('m1', 'CORRECTION');
      await tester.pumpAndSettle();
      expect(enabled(tester, const Key('runs-4')), isFalse);
    });

    testWidgets('an innings closed elsewhere closes scoring for this scorer', (tester) async {
      tallScreen(tester);
      final backend = Backend()
        ..detail = matchDetail(status: 'LIVE', viewer: viewerJson(sides: ['A']))
        ..score = scoreJson(canScore: true);
      final live = FakeLive()..state.value = LiveConnection.live;
      await tester.pumpWidget(harness(backend, '/matches/m1/score', live));
      await tester.pumpAndSettle();
      backend.score = scoreJson(status: 'INNINGS_BREAK', live: liveJson(number: 2, battingSide: 'B', target: 55));
      live.update('m1', 'INNINGS_CLOSED');
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('scoringClosed')), findsOneWidget);
    });
  });
}
