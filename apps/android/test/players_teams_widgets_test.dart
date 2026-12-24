import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/repositories.dart';
import 'package:mana_village_cricket/api/stats_repository.dart';
import 'package:mana_village_cricket/api/token_store.dart';
import 'package:mana_village_cricket/screens/player_form_screen.dart';
import 'package:mana_village_cricket/screens/team_details_screen.dart';
import 'package:mana_village_cricket/state/session.dart';
import 'package:provider/provider.dart';

// Payloads follow the documented API contract (docs/api/API_CONTRACTS.md, packages/shared-types).

http.Response json(int s, Object b) => http.Response(jsonEncode(b), s);

ApiClient scripted(http.Response Function(http.Request) handler) =>
    ApiClient(baseUrl: 'https://api.test', tokens: MemoryTokenStore(), httpClient: MockClient((r) async => handler(r)));

/// App providers plus a router whose first page is [home]; other pages are named placeholders.
Widget routedHarness(Widget home, ApiClient api, {bool signedIn = false}) {
  final auth = AuthRepository(api);
  final session = SessionController(auth);
  if (signedIn) session.status = SessionStatus.signedIn;
  final router = GoRouter(routes: [
    GoRoute(path: '/', builder: (_, _) => home),
    GoRoute(path: '/players/:id', builder: (_, s) => Scaffold(body: Text('player page ${s.pathParameters['id']}'))),
    GoRoute(path: '/villages/:id', builder: (_, s) => Scaffold(body: Text('village page ${s.pathParameters['id']}'))),
  ]);
  return MultiProvider(
    providers: [
      Provider.value(value: auth),
      Provider.value(value: VillageRepository(api)),
      Provider.value(value: PlayerRepository(api)),
      Provider.value(value: TeamRepository(api)),
      Provider.value(value: StatsRepository(api)),
      ChangeNotifierProvider.value(value: session),
    ],
    child: MaterialApp.router(routerConfig: router),
  );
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

Map<String, Object?> player(String id, String name, {String role = 'BATTER', int? jersey}) => {
      'id': id,
      'villageId': 'v1',
      'displayName': name,
      'primaryRole': role,
      'battingStyle': 'RIGHT_HAND',
      'bowlingStyle': null,
      'jerseyNumber': jersey,
      'photoUrl': null,
      'status': 'ACTIVE',
      'isLinked': true,
      'createdAt': '2026-12-22T10:00:00Z',
    };

Map<String, Object?> squad(String id, String name, {bool captain = false, int? jersey}) =>
    {...player(id, name, jersey: jersey), 'joinedAt': '2026-12-22T10:00:00Z', 'leftAt': null, 'isCaptain': captain};

Map<String, Object?> team({required bool canManage, List<Map<String, Object?>>? players, String? captainId}) {
  final squadList = players ?? [squad('p1', 'Ravi Kumar', captain: true, jersey: 7), squad('p2', 'Suresh Reddy', jersey: 11)];
  final captain = squadList.where((p) => p['isCaptain'] == true).firstOrNull;
  return {
    'id': 't1',
    'villageId': 'v1',
    'villageName': 'Rampur',
    'villagePlace': {'mandal': 'Miryalaguda', 'district': 'Nalgonda', 'stateCode': 'TG'},
    'name': 'Rampur Lions',
    'description': null,
    'logoUrl': null,
    'status': 'ACTIVE',
    'owner': {'userId': 'u1', 'displayName': 'Ravi Kumar'},
    'captain': captain == null ? null : {'playerId': captain['id'], 'displayName': captain['displayName']},
    'playerCount': squadList.length,
    'createdAt': '2026-12-22T10:00:00Z',
    'village': village,
    'players': squadList,
    'formerPlayers': [
      {...squad('p5', 'Old Timer'), 'leftAt': '2026-12-23T10:00:00Z'},
    ],
    'viewer': {'canManage': canManage, 'isOwner': canManage},
  };
}

/// A tall screen so the whole form fits without scrolling.
void tallScreen(WidgetTester tester) {
  tester.view.physicalSize = const Size(800, 2000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

void main() {
  group('add player form', () {
    testWidgets('a possible duplicate needs "None of these is the same person" before resubmitting', (tester) async {
      tallScreen(tester);
      final bodies = <Map<String, dynamic>>[];
      await tester.pumpWidget(routedHarness(
        const PlayerFormScreen(villageId: 'v1'),
        scripted((req) {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          bodies.add(body);
          if (body['confirmNotDuplicate'] != true) {
            return json(409, {
              'statusCode': 409,
              'code': 'PLAYER_POSSIBLE_DUPLICATE',
              'message': 'Players with similar names are already in this village.',
              'details': {
                'candidates': [
                  {
                    'player': {'id': 'p2', 'displayName': 'Sreenivas Rao', 'primaryRole': 'BOWLER', 'status': 'ACTIVE', 'isLinked': false},
                    'score': 0.9,
                    'reasons': ['PHONETIC_MATCH'],
                  }
                ],
              },
            });
          }
          return json(201, {...player('p9', 'Srinivas Rao'), 'village': village, 'linkedUser': null, 'teams': [], 'viewer': {'canEdit': true, 'canManage': true, 'isSelf': false}});
        }),
      ));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('playerName')), 'Srinivas Rao');
      final scrollable = find.byType(Scrollable).first;
      await tester.scrollUntilVisible(find.byKey(const Key('savePlayerButton')), 200, scrollable: scrollable);
      await tester.tap(find.byKey(const Key('savePlayerButton')));
      await tester.pumpAndSettle();

      expect(bodies.single['displayName'], 'Srinivas Rao');
      expect(bodies.single.containsKey('confirmNotDuplicate'), isFalse);
      await tester.scrollUntilVisible(find.text('Sreenivas Rao'), 200, scrollable: scrollable);
      expect(find.byKey(const Key('possiblePlayerDuplicates')), findsOneWidget);
      expect(find.text('Sounds the same'), findsOneWidget);

      final save = find.widgetWithText(FilledButton, 'Add as a new player');
      await tester.scrollUntilVisible(save, 200, scrollable: scrollable);
      expect(tester.widget<FilledButton>(save).onPressed, isNull);

      await tester.tap(find.text('None of these is the same person'));
      await tester.pump();
      expect(tester.widget<FilledButton>(save).onPressed, isNotNull);
      await tester.tap(save);
      await tester.pumpAndSettle();

      expect(bodies.last['confirmNotDuplicate'], isTrue);
      expect(find.text('player page p9'), findsOneWidget);
    });

    testWidgets('PLAYER_EXISTS offers to open the existing profile', (tester) async {
      tallScreen(tester);
      await tester.pumpWidget(routedHarness(
        const PlayerFormScreen(villageId: 'v1', self: true),
        scripted((_) => json(409, {
              'statusCode': 409,
              'code': 'PLAYER_EXISTS',
              'message': 'You already have a player profile in this village',
              'details': {'existingPlayerId': 'p1'},
            })),
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('playerName')), findsNothing); // self registration uses the profile name
      await tester.scrollUntilVisible(find.byKey(const Key('savePlayerButton')), 200, scrollable: find.byType(Scrollable).first);
      await tester.tap(find.byKey(const Key('savePlayerButton')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('playerExists')), findsOneWidget);
      await tester.tap(find.text('Open my player profile'));
      await tester.pumpAndSettle();
      expect(find.text('player page p1'), findsOneWidget);
    });
  });

  group('team details', () {
    testWidgets('a viewer who cannot manage sees the squad and captain badge but no management actions', (tester) async {
      await tester.pumpWidget(routedHarness(const TeamDetailsScreen(teamId: 't1'), scripted((_) => json(200, team(canManage: false)))));
      await tester.pumpAndSettle();
      expect(find.text('Ravi Kumar'), findsOneWidget);
      expect(find.text('Suresh Reddy'), findsOneWidget);
      expect(find.text('#7'), findsOneWidget);
      expect(find.byKey(const Key('captainBadge')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('squad-p1')), matching: find.byKey(const Key('captainBadge'))), findsOneWidget);
      expect(find.byKey(const Key('addPlayersButton')), findsNothing);
      expect(find.byKey(const Key('squadMenu-p1')), findsNothing);
      expect(find.byKey(const Key('leaveTeamButton')), findsNothing);
      expect(find.text('Old Timer'), findsOneWidget); // former players keep their history
    });

    testWidgets('a manager can add players from the village list and make a captain', (tester) async {
      final requests = <http.Request>[];
      var current = team(canManage: true);
      await tester.pumpWidget(routedHarness(
        const TeamDetailsScreen(teamId: 't1'),
        scripted((req) {
          requests.add(req);
          final p = req.url.path;
          if (req.method == 'GET' && p == '/villages/v1/players') {
            return json(200, {
              'items': [
                {...player('p3', 'Mahesh Goud', role: 'BOWLER'), 'teams': []}
              ],
              'total': 1,
              'page': 1,
              'limit': 50,
            });
          }
          if (req.method == 'POST' && p == '/teams/t1/players') {
            current = team(canManage: true, players: [...(current['players'] as List).cast<Map<String, Object?>>(), squad('p3', 'Mahesh Goud')]);
          }
          if (req.method == 'PATCH' && p == '/teams/t1') {
            final id = (jsonDecode(req.body) as Map)['captainPlayerId'];
            current = team(
              canManage: true,
              players: (current['players'] as List).cast<Map<String, Object?>>().map((s) => {...s, 'isCaptain': s['id'] == id}).toList(),
            );
          }
          return json(200, current);
        }),
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('addPlayersButton')), findsOneWidget);

      await tester.tap(find.byKey(const Key('addPlayersButton')));
      await tester.pumpAndSettle();
      final listCall = requests.lastWhere((r) => r.url.path == '/villages/v1/players');
      expect(listCall.url.queryParameters['notInTeamId'], 't1');
      expect(find.text('Mahesh Goud'), findsOneWidget);
      await tester.tap(find.byKey(const Key('addPlayer-p3')));
      await tester.pumpAndSettle();
      final add = requests.lastWhere((r) => r.method == 'POST');
      expect(jsonDecode(add.body), {'playerId': 'p3'});
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('squad-p3')), findsOneWidget);

      await tester.tap(find.byKey(const Key('squadMenu-p2')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Make captain'));
      await tester.pumpAndSettle();
      expect(jsonDecode(requests.lastWhere((r) => r.method == 'PATCH').body), {'captainPlayerId': 'p2'});
      expect(find.descendant(of: find.byKey(const Key('squad-p2')), matching: find.byKey(const Key('captainBadge'))), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('squad-p1')), matching: find.byKey(const Key('captainBadge'))), findsNothing);
    });

    testWidgets('a player sees "Leave team" on their own squad entry', (tester) async {
      final requests = <http.Request>[];
      await tester.pumpWidget(routedHarness(
        const TeamDetailsScreen(teamId: 't1'),
        signedIn: true,
        scripted((req) {
          requests.add(req);
          if (req.url.path == '/users/me/players') {
            return json(200, [
              {...player('p2', 'Suresh Reddy'), 'teams': [{'id': 't1', 'name': 'Rampur Lions'}], 'village': {'id': 'v1', 'name': 'Rampur', 'mandal': 'Miryalaguda', 'district': 'Nalgonda'}}
            ]);
          }
          if (req.method == 'DELETE') return json(200, team(canManage: false, players: [squad('p1', 'Ravi Kumar', captain: true)]));
          return json(200, team(canManage: false));
        }),
      ));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.byKey(const Key('leaveTeamButton')), 200, scrollable: find.byType(Scrollable).first);
      await tester.tap(find.byKey(const Key('leaveTeamButton')));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Leave team'));
      await tester.pumpAndSettle();
      expect(requests.last.method, 'DELETE');
      expect(requests.last.url.path, '/teams/t1/players/p2');
      expect(find.byKey(const Key('leaveTeamButton')), findsNothing);
    });
  });
}
