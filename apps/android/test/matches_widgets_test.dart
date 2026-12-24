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
import 'package:mana_village_cricket/api/scoring_repository.dart';
import 'package:mana_village_cricket/api/token_store.dart';
import 'package:mana_village_cricket/screens/match_create_screen.dart';
import 'package:mana_village_cricket/screens/match_details_screen.dart';
import 'package:mana_village_cricket/screens/matches_screen.dart';
import 'package:mana_village_cricket/screens/notifications_screen.dart';
import 'package:mana_village_cricket/screens/squad_picker_screen.dart';
import 'package:mana_village_cricket/state/session.dart';
import 'package:provider/provider.dart';

import 'match_fixtures.dart';

http.Response json(int s, Object b) => http.Response(jsonEncode(b), s);

ApiClient scripted(http.Response Function(http.Request) handler) =>
    ApiClient(baseUrl: 'https://api.test', tokens: MemoryTokenStore(), httpClient: MockClient((r) async => handler(r)));

/// App providers and a router whose first page is [home]. Real notification and squad screens; other pages are placeholders.
Widget harness(Widget home, ApiClient api, {bool signedIn = true}) {
  final auth = AuthRepository(api);
  final session = SessionController(auth);
  if (signedIn) session.status = SessionStatus.signedIn;
  final router = GoRouter(routes: [
    GoRoute(path: '/', builder: (_, _) => home),
    GoRoute(path: '/matches/:id', builder: (_, s) => Scaffold(appBar: AppBar(), body: Text('match page ${s.pathParameters['id']}'))),
    GoRoute(path: '/matches/:id/squad/:side', builder: (_, s) => SquadPickerScreen(matchId: s.pathParameters['id']!, side: s.pathParameters['side']!)),
    GoRoute(path: '/notifications', builder: (_, _) => const NotificationsScreen()),
    GoRoute(path: '/players/:id', builder: (_, s) => Scaffold(body: Text('player page ${s.pathParameters['id']}'))),
  ]);
  return MultiProvider(
    providers: [
      Provider.value(value: auth),
      Provider.value(value: VillageRepository(api)),
      Provider.value(value: PlayerRepository(api)),
      Provider.value(value: TeamRepository(api)),
      Provider.value(value: StatsRepository(api)),
      Provider.value(value: MatchRepository(api)),
      Provider.value(value: NotificationRepository(api)),
      Provider.value(value: ScoringRepository(api)),
      ChangeNotifierProvider.value(value: session),
    ],
    child: MaterialApp.router(routerConfig: router),
  );
}

void tallScreen(WidgetTester tester) {
  tester.view.physicalSize = const Size(900, 3000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

bool enabled(WidgetTester tester, Key key) {
  final w = tester.widget(find.byKey(key));
  if (w is ButtonStyleButton) return w.onPressed != null;
  throw StateError('not a button: $w');
}

void main() {
  group('match details', () {
    testWidgets('Accept / Decline appear only when the viewer can respond', (tester) async {
      tallScreen(tester);
      await tester.pumpWidget(harness(
        const MatchDetailsScreen(matchId: 'm1'),
        scripted((_) => json(200, matchDetail(status: 'DRAFT', teamB: matchTeam('B', invitation: 'PENDING'), viewer: viewerJson(organizer: true, control: true, sides: ['A'])))),
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('invitationState')), findsOneWidget);
      expect(find.textContaining('Invitation pending'), findsOneWidget);
      expect(find.byKey(const Key('acceptButton')), findsNothing);
      expect(find.byKey(const Key('declineButton')), findsNothing);
      expect(find.byKey(const Key('pickSquad-A')), findsOneWidget);
      expect(find.byKey(const Key('pickSquad-B')), findsNothing);
    });

    testWidgets('the invited side accepts, or declines with a reason', (tester) async {
      tallScreen(tester);
      final requests = <http.Request>[];
      var accepted = false;
      await tester.pumpWidget(harness(
        const MatchDetailsScreen(matchId: 'm1'),
        scripted((req) {
          requests.add(req);
          if (req.method == 'POST' && (jsonDecode(req.body) as Map)['action'] == 'ACCEPT') accepted = true;
          return json(200, matchDetail(
            status: accepted ? 'SCHEDULED' : 'DRAFT',
            teamB: matchTeam('B', invitation: accepted ? 'ACCEPTED' : 'PENDING'),
            viewer: viewerJson(respond: true, sides: accepted ? ['B'] : []),
          ));
        }),
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('acceptButton')), findsOneWidget);
      expect(find.byKey(const Key('pickSquad-B')), findsNothing);

      await tester.tap(find.byKey(const Key('declineButton')));
      await tester.pumpAndSettle();
      expect(tester.widget<FilledButton>(find.byKey(const Key('reasonConfirm'))).onPressed, isNull); // a reason is needed
      await tester.enterText(find.byKey(const Key('reasonField')), 'Ground not available');
      await tester.pump();
      await tester.tap(find.byKey(const Key('reasonConfirm')));
      await tester.pumpAndSettle();
      expect(requests.last.url.path, '/matches/m1/respond');
      expect(jsonDecode(requests.last.body), {'action': 'DECLINE', 'note': 'Ground not available'});

      await tester.tap(find.byKey(const Key('acceptButton')));
      await tester.pumpAndSettle();
      expect(jsonDecode(requests.last.body), {'action': 'ACCEPT'});
      expect(find.byKey(const Key('acceptButton')), findsNothing);
      expect(find.text('Withdraw'), findsOneWidget);
      expect(find.byKey(const Key('pickSquad-B')), findsOneWidget);
    });

    testWidgets('toss and start buttons follow readiness; the checklist lists the problems', (tester) async {
      tallScreen(tester);
      final requests = <http.Request>[];
      var tossed = false;
      await tester.pumpWidget(harness(
        const MatchDetailsScreen(matchId: 'm1'),
        scripted((req) {
          requests.add(req);
          if (req.url.path.endsWith('/toss')) tossed = true;
          if (req.url.path.endsWith('/start')) {
            return json(400, {
              'statusCode': 400,
              'code': 'MATCH_NOT_READY',
              'message': 'The match is not ready to start',
              'details': {
                'problems': [
                  {'code': 'SCORER_MISSING', 'side': 'B', 'stage': 'START', 'message': 'Kondapur Kings needs a scorer'}
                ],
              },
            });
          }
          return json(200, matchDetail(
            status: tossed ? 'TOSS_COMPLETED' : 'SCHEDULED',
            viewer: viewerJson(organizer: true, control: true, sides: ['A', 'B']),
            canToss: true,
            canStart: tossed,
            toss: tossed ? {'wonBy': 'B', 'decision': 'BOWL', 'battingFirst': 'A', 'recordedAt': '2027-01-14T03:50:00.000Z'} : null,
            problems: [
              if (!tossed) {'code': 'TOSS_MISSING', 'stage': 'START', 'message': 'Record the toss'},
              {'code': 'SCORER_MISSING', 'side': 'B', 'stage': 'START', 'message': 'Kondapur Kings needs a scorer'},
            ],
          ));
        }),
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('readinessList')), findsOneWidget);
      expect(find.text('Record the toss'), findsOneWidget);
      expect(find.text('Kondapur Kings needs a scorer'), findsOneWidget);
      expect(enabled(tester, const Key('tossButton')), isTrue);
      expect(enabled(tester, const Key('startButton')), isFalse);
      expect(find.byKey(const Key('cancelMatch')), findsOneWidget);
      expect(find.byKey(const Key('interruptMatch')), findsNothing);

      await tester.tap(find.byKey(const Key('tossButton')));
      await tester.pumpAndSettle();
      expect(tester.widget<TextButton>(find.byKey(const Key('tossSave'))).onPressed, isNull);
      await tester.tap(find.byKey(const Key('tossWon-B')));
      await tester.tap(find.byKey(const Key('tossBowl')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('tossSave')));
      await tester.pumpAndSettle();
      expect(requests.last.url.path, '/matches/m1/toss');
      expect(jsonDecode(requests.last.body), {'wonBy': 'B', 'decision': 'BOWL'});
      expect(find.byKey(const Key('tossResult')), findsOneWidget);
      expect(find.text('Kondapur Kings won the toss and chose to bowl'), findsOneWidget);
      expect(find.text('Rampur Lions bat first'), findsOneWidget);
      expect(enabled(tester, const Key('startButton')), isTrue);
      expect(find.byKey(const Key('pickSquad-A')), findsOneWidget);
      expect(enabled(tester, const Key('pickSquad-A')), isFalse); // squads lock at the toss

      // The server still refuses: the problems are shown readably.
      await tester.tap(find.byKey(const Key('startButton')));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Start'));
      await tester.pumpAndSettle();
      expect(find.textContaining('The match is not ready to start'), findsOneWidget);
      expect(find.textContaining('• Kondapur Kings needs a scorer'), findsOneWidget);
    });

    testWidgets('squads show batting order, captain, keeper and guests with their village', (tester) async {
      tallScreen(tester);
      await tester.pumpWidget(harness(
        const MatchDetailsScreen(matchId: 'm1'),
        scripted((_) => json(200, matchDetail(
              teamA: matchTeam('A',
                  playing: [squadEntry('p1', 'Ravi Kumar', order: 1), squadEntry('p9', 'Gopal', order: 2, guest: true, guestVillage: 'Nakrekal')],
                  captain: 'p1',
                  keeper: 'p9',
                  scorer: {'userId': 'u5', 'displayName': 'Scorer Sam'}),
            ))),
        signedIn: false,
      ));
      await tester.pumpAndSettle();
      final p1 = find.byKey(const Key('squadEntry-A-p1'));
      final p9 = find.byKey(const Key('squadEntry-A-p9'));
      expect(find.descendant(of: p1, matching: find.text('C')), findsOneWidget);
      expect(find.descendant(of: p9, matching: find.text('WK')), findsOneWidget);
      expect(find.descendant(of: p9, matching: find.text('Guest · Nakrekal')), findsOneWidget);
      expect(find.text('Scorer: Scorer Sam'), findsOneWidget);
      expect(find.byKey(const Key('controlCard')), findsNothing);
      expect(find.byKey(const Key('pickSquad-A')), findsNothing);
      expect(find.text('Umpire: Venkat Rao'), findsOneWidget);
    });

    testWidgets('a locked match shows the server message', (tester) async {
      tallScreen(tester);
      await tester.pumpWidget(harness(
        const MatchDetailsScreen(matchId: 'm1'),
        scripted((req) {
          if (req.method == 'POST') return json(409, {'statusCode': 409, 'code': 'MATCH_LOCKED', 'message': 'This match is cancelled'});
          return json(200, matchDetail(viewer: viewerJson(control: true, sides: ['A', 'B'])));
        }),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('cancelMatch')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('reasonField')), 'Rain');
      await tester.pump();
      await tester.tap(find.byKey(const Key('reasonConfirm')));
      await tester.pumpAndSettle();
      expect(find.textContaining('This match is cancelled. Changes are no longer possible'), findsOneWidget);
    });
  });

  group('squad picker', () {
    Map<String, Object?> eligible(String id, String name, {bool guest = false, bool other = false, String village = 'Rampur'}) =>
        {'playerId': id, 'displayName': name, 'primaryRole': 'BATTER', 'jerseyNumber': null, 'isGuest': guest, 'villageName': village, 'inOtherSquad': other};

    testWidgets('enforces players per side and the guest limit, marks guests and disables players of the other side', (tester) async {
      tallScreen(tester);
      final requests = <http.Request>[];
      bool? saved;
      await tester.pumpWidget(harness(
        Builder(builder: (context) => Scaffold(body: TextButton(onPressed: () async => saved = await context.push<bool>('/matches/m1/squad/A'), child: const Text('open')))),
        scripted((req) {
          requests.add(req);
          final p = req.url.path;
          if (p.endsWith('eligible-players')) {
            final q = req.url.queryParameters['q'];
            return json(200, {
              'squad': [eligible('p1', 'Ravi Kumar'), eligible('p2', 'Suresh Reddy'), eligible('p3', 'Mahesh Goud'), eligible('p4', 'Kiran', other: true)],
              'guests': q == null ? [] : [eligible('g1', 'Gopal', guest: true, village: 'Nakrekal'), eligible('g2', 'Ganesh', guest: true, village: 'Nakrekal')],
              'maxGuests': 1,
            });
          }
          return json(200, matchDetail(playersPerSide: 3, maxGuests: 1, viewer: viewerJson(control: true, sides: ['A', 'B'])));
        }),
      ));
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('xiCount')), findsOneWidget);
      expect(find.text('Playing XI 0/3'), findsOneWidget);

      // A player already in the other side cannot be picked.
      expect(tester.widget<ListTile>(find.byKey(const Key('candidate-p4'))).enabled, isFalse);
      expect(find.byKey(const Key('addXi-p4')), findsNothing);

      await tester.tap(find.byKey(const Key('addXi-p1')));
      await tester.tap(find.byKey(const Key('addXi-p2')));
      await tester.pump();
      expect(find.text('Playing XI 2/3'), findsOneWidget);

      // Search finds guests from other villages; they are marked as guests.
      await tester.enterText(find.byKey(const Key('squadSearch')), 'g');
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('guestBadge-g1')), findsOneWidget);
      expect(find.text('Guest · Nakrekal'), findsNWidgets(2));
      await tester.tap(find.byKey(const Key('addXi-g1')));
      await tester.pump();
      expect(find.text('Playing XI 3/3'), findsOneWidget);
      expect(find.byKey(const Key('xi-g1')), findsOneWidget);

      // The XI is full.
      await tester.tap(find.byKey(const Key('addXi-p3')));
      await tester.pump();
      expect(find.byKey(const Key('squadNotice')), findsOneWidget);
      expect(find.textContaining('The playing XI is full (3 players)'), findsOneWidget);
      expect(find.byKey(const Key('xi-p3')), findsNothing);

      // Guest limit 1 also applies to substitutes.
      await tester.tap(find.byKey(const Key('addSub-g2')));
      await tester.pump();
      expect(find.textContaining('At most 1 guest player per team'), findsOneWidget);
      expect(find.byKey(const Key('sub-g2')), findsNothing);
      await tester.tap(find.byKey(const Key('addSub-p3')));
      await tester.pump();
      expect(find.byKey(const Key('sub-p3')), findsOneWidget);

      // Captain, keeper and batting order via the menu.
      await tester.tap(find.byKey(const Key('xiMenu-p2')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Make captain'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('xiMenu-g1')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Make wicket-keeper'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('xiMenu-p2')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Move up the order'));
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('saveSquad')));
      await tester.pumpAndSettle();
      final save = requests.lastWhere((r) => r.method == 'POST');
      expect(save.url.path, '/matches/m1/playing-xi');
      expect(jsonDecode(save.body), {
        'side': 'A',
        'playing': ['p2', 'p1', 'g1'],
        'substitutes': ['p3'],
        'captainPlayerId': 'p2',
        'wicketKeeperPlayerId': 'g1',
      });
      expect(saved, isTrue);
      expect(find.text('open'), findsOneWidget);
    });
  });

  group('matches list', () {
    testWidgets('"My matches" highlights invitations awaiting my response', (tester) async {
      tallScreen(tester);
      final requests = <http.Request>[];
      await tester.pumpWidget(harness(
        const MatchesScreen(mine: true),
        scripted((req) {
          requests.add(req);
          final mine = req.url.queryParameters['mine'] == 'true';
          return json(200, {
            'items': mine ? [matchSummary('m1'), matchSummary('m2', status: 'DRAFT', awaiting: true, invitation: 'PENDING')] : [matchSummary('m3')],
            'total': mine ? 2 : 1,
            'page': 1,
            'limit': 20,
          });
        }),
      ));
      await tester.pumpAndSettle();
      final mineCall = requests.firstWhere((r) => r.url.queryParameters['mine'] == 'true');
      expect(mineCall.url.queryParameters['when'], 'ALL');
      expect(find.byKey(const Key('awaiting-m2')), findsOneWidget);
      expect(find.text('Invitation — respond'), findsOneWidget);
      expect(find.byKey(const Key('awaiting-m1')), findsNothing);
      // Invitations are listed first.
      expect(tester.getTopLeft(find.byKey(const Key('match-m2'))).dy, lessThan(tester.getTopLeft(find.byKey(const Key('match-m1'))).dy));
      await tester.tap(find.byKey(const Key('match-m2')));
      await tester.pumpAndSettle();
      expect(find.text('match page m2'), findsOneWidget);
    });

    testWidgets('signed out: public tabs only, no create button', (tester) async {
      await tester.pumpWidget(harness(
        const MatchesScreen(),
        scripted((req) => json(200, {'items': [matchSummary('m3', status: 'LIVE')], 'total': 1, 'page': 1, 'limit': 20})),
        signedIn: false,
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('tab-My matches')), findsNothing);
      expect(find.byKey(const Key('createMatchButton')), findsNothing);
      expect(find.byKey(const Key('match-m3')), findsOneWidget);
    });
  });

  group('create match', () {
    Map<String, Object?> teamJson(String id, String name, String villageId, String villageName) => {
          'id': id,
          'villageId': villageId,
          'villageName': villageName,
          'name': name,
          'status': 'ACTIVE',
          'owner': {'userId': 'u1', 'displayName': 'Ravi Kumar'},
          'captain': null,
          'playerCount': 11,
          'isOwner': true,
        };

    testWidgets('another village means an invitation; the server error (notice period) is shown', (tester) async {
      tallScreen(tester);
      final requests = <http.Request>[];
      await tester.pumpWidget(harness(
        const MatchCreateScreen(teamId: 't1'),
        scripted((req) {
          requests.add(req);
          final p = req.url.path;
          if (p == '/users/me/teams') return json(200, [teamJson('t1', 'Rampur Lions', 'v1', 'Rampur')]);
          if (p == '/teams') {
            return json(200, {
              'items': [teamJson('t1', 'Rampur Lions', 'v1', 'Rampur'), teamJson('t2', 'Kondapur Kings', 'v2', 'Kondapur')],
              'total': 2,
              'page': 1,
              'limit': 20,
            });
          }
          return json(400, {'statusCode': 400, 'code': 'VALIDATION_FAILED', 'message': 'Inter-village matches need at least 2 hours notice'});
        }),
      ));
      await tester.pumpAndSettle();
      expect(find.text('Rampur Lions · Rampur'), findsOneWidget); // preselected

      await tester.enterText(find.byKey(const Key('opponentSearch')), 'ko');
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pumpAndSettle();
      expect(requests.last.url.queryParameters['q'], 'ko');
      expect(find.byKey(const Key('opponent-t1')), findsNothing); // your own team is not offered
      await tester.tap(find.byKey(const Key('opponent-t2')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('selectedOpponent')), findsOneWidget);
      expect(find.textContaining('they will get an invitation'), findsOneWidget);
      expect(find.text('Send invitation'), findsOneWidget);

      await tester.tap(find.byKey(const Key('pickDate')));
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.edit_outlined));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).last, '01/14/2027');
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('pickTime')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('venueField')), 'ZP Ground');
      await tester.tap(find.byKey(const Key('overs-20')));
      await tester.tap(find.byKey(const Key('createMatchSubmit')));
      await tester.pumpAndSettle();

      final post = requests.lastWhere((r) => r.method == 'POST');
      final body = jsonDecode(post.body) as Map<String, dynamic>;
      expect(body['teamAId'], 't1');
      expect(body['teamBId'], 't2');
      expect(body['overs'], 20);
      expect(body['playersPerSide'], 11);
      expect(body['maxGuestsPerTeam'], 2);
      expect(body['venue'], 'ZP Ground');
      expect(DateTime.parse(body['scheduledAt'] as String).toLocal(), DateTime(2027, 1, 14, 9));
      expect((body['rules'] as Map)['maxOversPerBowler'], isNull);
      expect(find.text('Inter-village matches need at least 2 hours notice'), findsOneWidget);
    });
  });

  group('match management', () {
    Map<String, Object?> teamJson(String id, String name, String villageId, String villageName) => {
          'id': id,
          'villageId': villageId,
          'villageName': villageName,
          'name': name,
          'status': 'ACTIVE',
          'owner': {'userId': 'u1', 'displayName': 'Ravi Kumar'},
          'captain': null,
          'playerCount': 11,
        };

    Future<void> show(WidgetTester tester, Map<String, Object?> detail) async {
      await tester.pumpWidget(harness(const MatchDetailsScreen(matchId: 'm1'), scripted((_) => json(200, detail))));
      await tester.pumpAndSettle();
    }

    testWidgets('"Invite another team" shows only to a controller of a DRAFT whose invitation was declined or expired', (tester) async {
      tallScreen(tester);
      final control = viewerJson(organizer: true, control: true, sides: ['A']);
      await show(tester, matchDetail(status: 'DRAFT', teamB: matchTeam('B', invitation: 'PENDING'), viewer: control));
      expect(find.byKey(const Key('reinviteCard')), findsNothing);
      await show(tester, matchDetail(status: 'DRAFT', teamB: matchTeam('B', invitation: 'DECLINED'), viewer: viewerJson(sides: ['A'])));
      expect(find.byKey(const Key('reinviteCard')), findsNothing);
      await show(tester, matchDetail(status: 'DRAFT', teamB: matchTeam('B', invitation: 'EXPIRED'), viewer: control));
      expect(find.byKey(const Key('reinviteCard')), findsOneWidget);
      expect(find.byKey(const Key('reinviteCancel')), findsOneWidget);
      expect(find.text('Kondapur Kings did not answer in time.'), findsOneWidget);
    });

    testWidgets('inviting another team searches teams and posts the opponent', (tester) async {
      tallScreen(tester);
      final requests = <http.Request>[];
      var invited = false;
      await tester.pumpWidget(harness(
        const MatchDetailsScreen(matchId: 'm1'),
        scripted((req) {
          requests.add(req);
          if (req.url.path == '/teams') {
            return json(200, {
              'items': [teamJson('t2', 'Kondapur Kings', 'v2', 'Kondapur'), teamJson('t3', 'Nakrekal Stars', 'v3', 'Nakrekal')],
              'total': 2,
              'page': 1,
              'limit': 20,
            });
          }
          if (req.url.path.endsWith('/opponent')) invited = true;
          return json(200, matchDetail(status: 'DRAFT', teamB: matchTeam('B', invitation: invited ? 'PENDING' : 'DECLINED', note: 'Busy'), viewer: viewerJson(organizer: true, control: true, sides: ['A'])));
        }),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('inviteAnotherTeam')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('teamSearch')), 'na');
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pumpAndSettle();
      expect(requests.last.url.queryParameters['q'], 'na');
      expect(find.byKey(const Key('teamResult-t2')), findsNothing); // the current opponent is not offered again
      await tester.tap(find.byKey(const Key('teamResult-t3')));
      await tester.pumpAndSettle();
      final post = requests.lastWhere((r) => r.method == 'POST');
      expect(post.url.path, '/matches/m1/opponent');
      expect(jsonDecode(post.body), {'teamId': 't3'});
      expect(find.byKey(const Key('reinviteCard')), findsNothing);
    });

    testWidgets('"Edit match" is offered before the toss only; changing terms warns that the opponent must accept again', (tester) async {
      tallScreen(tester);
      await show(tester, matchDetail(status: 'TOSS_COMPLETED', viewer: viewerJson(control: true, sides: ['A', 'B'])));
      expect(find.byKey(const Key('editMatch')), findsNothing);
      await show(tester, matchDetail(status: 'SCHEDULED', viewer: viewerJson(sides: ['A'])));
      expect(find.byKey(const Key('editMatch')), findsNothing);

      final requests = <http.Request>[];
      await tester.pumpWidget(harness(
        const MatchDetailsScreen(matchId: 'm1'),
        scripted((req) {
          requests.add(req);
          return json(200, matchDetail(status: 'SCHEDULED', viewer: viewerJson(organizer: true, control: true, sides: ['A'])));
        }),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('editMatch')));
      await tester.pumpAndSettle();
      expect(tester.widget<FilledButton>(find.byKey(const Key('saveMatchEdit'))).onPressed, isNull); // nothing changed yet

      await tester.enterText(find.byKey(const Key('editTitle')), 'Sankranti Cup');
      await tester.pump();
      expect(find.byKey(const Key('reacceptWarning')), findsNothing); // the title is not a term
      await tester.enterText(find.byKey(const Key('editVenue')), 'Kondapur Ground');
      await tester.enterText(find.byKey(const Key('editPlayers')), '9');
      await tester.pump();
      expect(find.byKey(const Key('reacceptWarning')), findsOneWidget);
      expect(find.textContaining('Kondapur Kings will have to accept again'), findsOneWidget);

      await tester.tap(find.byKey(const Key('saveMatchEdit')));
      await tester.pumpAndSettle();
      final patch = requests.lastWhere((r) => r.method == 'PATCH');
      expect(patch.url.path, '/matches/m1');
      expect(jsonDecode(patch.body), {'title': 'Sankranti Cup', 'venue': 'Kondapur Ground', 'playersPerSide': 9});
    });

    testWidgets('no re-accept warning for a same-village match', (tester) async {
      tallScreen(tester);
      await show(tester, matchDetail(status: 'SCHEDULED', matchType: 'SAME_VILLAGE', viewer: viewerJson(control: true, sides: ['A', 'B'])));
      await tester.tap(find.byKey(const Key('editMatch')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('editOvers')), '20');
      await tester.pump();
      expect(tester.widget<FilledButton>(find.byKey(const Key('saveMatchEdit'))).onPressed, isNotNull);
      expect(find.byKey(const Key('reacceptWarning')), findsNothing);
    });

    testWidgets('"Umpires" saves named officials and leaves out empty names', (tester) async {
      tallScreen(tester);
      await show(tester, matchDetail(status: 'CANCELLED', viewer: viewerJson(control: true, sides: ['A', 'B'])));
      expect(find.byKey(const Key('editOfficials')), findsNothing);
      await show(tester, matchDetail(status: 'LIVE', viewer: viewerJson(sides: ['A'])));
      expect(find.byKey(const Key('editOfficials')), findsNothing);

      final requests = <http.Request>[];
      await tester.pumpWidget(harness(
        const MatchDetailsScreen(matchId: 'm1'),
        scripted((req) {
          requests.add(req);
          return json(200, matchDetail(status: 'LIVE', viewer: viewerJson(control: true, sides: ['A', 'B'])));
        }),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('editOfficials')));
      await tester.pumpAndSettle();
      expect(find.widgetWithText(TextField, 'Venkat Rao'), findsOneWidget); // prefilled
      await tester.enterText(find.byKey(const Key('umpire2')), ' Srinu ');
      await tester.tap(find.byKey(const Key('saveOfficials')));
      await tester.pumpAndSettle();
      final post = requests.lastWhere((r) => r.method == 'POST');
      expect(post.url.path, '/matches/m1/officials');
      expect(jsonDecode(post.body), {
        'officials': [
          {'role': 'UMPIRE', 'displayName': 'Venkat Rao'},
          {'role': 'UMPIRE', 'displayName': 'Srinu'},
        ],
      });
    });
  });

  group('notifications', () {
    testWidgets('the bell shows the unread count; tapping a notification marks it read and opens the match', (tester) async {
      final requests = <http.Request>[];
      var unread = 2;
      await tester.pumpWidget(harness(
        Scaffold(appBar: AppBar(actions: const [NotificationBell()])),
        scripted((req) {
          requests.add(req);
          final p = req.url.path;
          if (p == '/notifications/unread-count') return json(200, {'unread': unread});
          if (p == '/notifications/read') {
            final ids = (jsonDecode(req.body) as Map)['ids'] as List?;
            unread = ids == null ? 0 : unread - ids.length;
            return json(200, {'unread': unread});
          }
          return json(200, {
            'items': [notificationJson('n1'), notificationJson('n2', link: '/matches/m2'), notificationJson('n3', read: true, link: null)],
            'total': 3,
            'page': 1,
            'limit': 30,
            'unread': unread,
          });
        }),
      ));
      await tester.pumpAndSettle();
      expect(find.descendant(of: find.byKey(const Key('unreadBadge')), matching: find.text('2')), findsOneWidget);

      await tester.tap(find.byKey(const Key('notificationBell')));
      await tester.pumpAndSettle();
      expect(find.text('Notifications (2)'), findsOneWidget);
      await tester.tap(find.byKey(const Key('notification-n1')));
      await tester.pumpAndSettle();
      final read = requests.lastWhere((r) => r.url.path == '/notifications/read');
      expect(jsonDecode(read.body), {'ids': ['n1']});
      expect(find.text('match page m1'), findsOneWidget);

      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('Notifications (1)'), findsOneWidget);
      await tester.tap(find.byKey(const Key('markAllRead')));
      await tester.pumpAndSettle();
      expect(jsonDecode(requests.lastWhere((r) => r.url.path == '/notifications/read').body), <String, dynamic>{});
      expect(find.text('Notifications'), findsOneWidget);

      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.descendant(of: find.byKey(const Key('unreadBadge')), matching: find.text('0')), findsNothing);
      expect(tester.widget<Badge>(find.byKey(const Key('unreadBadge'))).isLabelVisible, isFalse);
    });
  });
}
