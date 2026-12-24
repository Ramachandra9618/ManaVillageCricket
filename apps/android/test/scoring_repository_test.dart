import 'dart:convert';
import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mana_village_cricket/api/api_client.dart';
import 'package:mana_village_cricket/api/scoring_models.dart';
import 'package:mana_village_cricket/api/scoring_repository.dart';
import 'package:mana_village_cricket/api/token_store.dart';

import 'scoring_fixtures.dart';

ApiClient client(List<http.Request> log, http.Response Function(http.Request) handler) => ApiClient(
      baseUrl: 'https://api.test',
      tokens: MemoryTokenStore(),
      httpClient: MockClient((r) async {
        log.add(r);
        return handler(r);
      }),
    );

http.Response json(int s, Object b) => http.Response(jsonEncode(b), s);

final uuidV4Pattern = RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');

const delivery = DeliveryInput(strikerId: 'p1', nonStrikerId: 'p2', bowlerId: 'q1', runsBat: 4);

void main() {
  group('parsing', () {
    test('ScoreState parses innings, live innings, batters, bowler, balls, viewer and scoring options', () {
      final s = ScoreState.fromJson(scoreJson(
        canScore: true,
        canCorrect: true,
        live: liveJson(target: 120, requiredRunRate: 7.5, runsNeeded: 66, freeHit: true, newBowler: true),
        result: {'resultType': 'WIN', 'winnerSide': 'A', 'margin': 12, 'marginType': 'RUNS', 'summary': 'Rampur Lions won by 12 runs'},
      ) as Map<String, dynamic>);
      expect(s.status, 'LIVE');
      expect(s.innings.single.score, '54/3');
      expect(s.innings.single.overs, '6.2');
      final live = s.live!;
      expect(live.inningsId, 'i1');
      expect(live.target, 120);
      expect(live.requiredRunRate, 7.5);
      expect(live.runsNeeded, 66);
      expect(live.freeHitNext, isTrue);
      expect(live.needs.newBowler, isTrue);
      expect(live.needs.openers, isFalse);
      expect(live.striker!.name, 'Ravi');
      expect(live.striker!.runs, 23);
      expect(live.bowler!.figures, '1.2-0-14-1');
      expect(live.lastSeq, 40);
      expect(live.recentBalls.map((b) => b.label), ['4', 'W']);
      expect(live.recentBalls.first.isBoundary, isTrue);
      expect(live.recentBalls.last.corrected, isTrue);
      expect(live.recentBalls.last.position, '6.2');
      expect(live.thisOver.length, 2);
      expect(s.result!.summary, 'Rampur Lions won by 12 runs');
      expect(s.result!.marginType, 'RUNS');
      expect(s.canScore, isTrue);
      expect(s.canCorrect, isTrue);
      expect(s.canControl, isFalse);
      final o = s.scoring!;
      expect(o.overs, 10);
      expect(o.rules.maxOversPerBowler, 2);
      expect(o.batting.where((b) => b.canComeIn).map((b) => b.playerId), ['p1', 'p2', 'p3']);
      expect(o.bowlers[1].canBowl, isFalse);
      expect(o.bowlers[1].reason, 'Bowled the last over');
      expect(o.fielders.last.substitute, isTrue);
    });

    test('ScoreState without live innings, viewer or scoring options', () {
      final j = scoreJson(noLive: true, innings: [])..['viewer'] = null;
      final s = ScoreState.fromJson(j as Map<String, dynamic>);
      expect(s.live, isNull);
      expect(s.viewer, isNull);
      expect(s.scoring, isNull);
      expect(s.canScore, isFalse);
    });

    test('Scorecard parses batting, extras, did not bat, bowling, fall of wickets, balls and corrections', () {
      final c = Scorecard.fromJson(scorecardJson() as Map<String, dynamic>);
      expect(c.resultSummary, 'Rampur Lions won by 12 runs');
      final i = c.innings.single;
      expect(i.battingTeamName, 'Rampur Lions');
      expect(i.endReason, 'OVERS_COMPLETE');
      expect(i.batting.first.dismissal, 'c Naresh b Mahesh');
      expect(i.batting.first.strikeRate, closeTo(153.33, 0.01));
      expect(i.batting.last.out, isFalse);
      expect(i.extras.text, '8 (b 1, lb 2, w 4, nb 1)');
      expect(i.didNotBat.single.name, 'Kiran');
      expect(i.bowling.single.economy, 7.0);
      expect(i.fallOfWickets.single.text, '1-35 (Ravi, 4.3 ov)');
      expect(i.balls.last.corrected, isTrue);
      expect(i.corrections.map((c) => c.action), ['CORRECT', 'UNDO']);
      expect(i.corrections.first.by, 'Scorer Sam');
      expect(i.corrections.first.at, isNotNull);
    });

    test('allowed wicket kinds follow the ball type', () {
      expect(allowedWicketKinds('WIDE'), ['STUMPED', 'RUN_OUT', 'HIT_WICKET', 'OBSTRUCTING_THE_FIELD']);
      expect(allowedWicketKinds('NO_BALL'), ['RUN_OUT', 'OBSTRUCTING_THE_FIELD', 'HIT_BALL_TWICE']);
      expect(allowedWicketKinds('NONE', freeHit: true), ['RUN_OUT', 'OBSTRUCTING_THE_FIELD', 'HIT_BALL_TWICE']);
      expect(allowedWicketKinds('NONE'), wicketKinds);
      expect(allowedWicketKinds('LEG_BYE'), ['RUN_OUT', 'OBSTRUCTING_THE_FIELD']);
    });
  });

  group('uuidV4', () {
    test('is a version 4, RFC 4122 UUID and unique per call', () {
      final ids = List.generate(200, (_) => uuidV4());
      for (final id in ids) {
        expect(id, matches(uuidV4Pattern));
      }
      expect(ids.toSet().length, ids.length);
      expect(uuidV4(Random(1)), uuidV4(Random(1))); // deterministic with a seeded generator
    });
  });

  group('ScoringRepository', () {
    test('getScore and getScorecard call the documented paths', () async {
      final log = <http.Request>[];
      final repo = ScoringRepository(client(log, (r) => json(200, r.url.path.endsWith('/scorecard') ? scorecardJson() : scoreJson())));
      final s = await repo.getScore('m1');
      final c = await repo.getScorecard('m1');
      expect(s.live!.runs, 54);
      expect(c.innings.single.runs, 54);
      expect(log.map((r) => '${r.method} ${r.url.path}'), ['GET /matches/m1/score', 'GET /matches/m1/scorecard']);
    });

    test('recordDelivery sends a fresh UUID v4 clientEventId, expectedSeq and the ball', () async {
      final log = <http.Request>[];
      final repo = ScoringRepository(client(log, (_) => json(200, scoreJson(canScore: true))));
      await repo.recordDelivery('m1', 'i1', delivery, expectedSeq: 40);
      await repo.recordDelivery('m1', 'i1', const DeliveryInput(
        strikerId: 'p1',
        nonStrikerId: null,
        bowlerId: 'q1',
        extraType: 'WIDE',
        extraRuns: 1,
        wicket: WicketInput(kind: 'STUMPED', dismissedPlayerId: 'p1', fielderId: 'q2'),
      ), expectedSeq: 41);
      expect(log.first.method, 'POST');
      expect(log.first.url.path, '/matches/m1/innings/i1/balls');
      final first = jsonDecode(log.first.body) as Map<String, dynamic>;
      final second = jsonDecode(log.last.body) as Map<String, dynamic>;
      expect(first['clientEventId'], matches(uuidV4Pattern));
      expect(second['clientEventId'], matches(uuidV4Pattern));
      expect(first['clientEventId'], isNot(second['clientEventId']));
      first.remove('clientEventId');
      expect(first, {'expectedSeq': 40, 'strikerId': 'p1', 'nonStrikerId': 'p2', 'bowlerId': 'q1', 'runsBat': 4, 'extraType': 'NONE', 'extraRuns': 0});
      expect(second['nonStrikerId'], isNull);
      expect(second.containsKey('nonStrikerId'), isTrue); // sent as null for a lone batter
      expect(second['wicket'], {'kind': 'STUMPED', 'dismissedPlayerId': 'p1', 'fielderId': 'q2'});
    });

    test('a retried ball can reuse its clientEventId', () async {
      final log = <http.Request>[];
      final repo = ScoringRepository(client(log, (_) => json(200, scoreJson())));
      await repo.recordDelivery('m1', 'i1', delivery, expectedSeq: 40, clientEventId: 'same-id');
      expect((jsonDecode(log.single.body) as Map)['clientEventId'], 'same-id');
    });

    test('retire, undo, correct and close innings send the documented bodies', () async {
      final log = <http.Request>[];
      final repo = ScoringRepository(client(log, (_) => json(200, scoreJson())), newEventId: () => 'e-1');
      await repo.retire('m1', 'i1', playerId: 'p2', kind: 'RETIRED_HURT', expectedSeq: 7);
      await repo.undo('m1', expectedSeq: 8);
      await repo.undo('m1', expectedSeq: 8, reason: '  wrong batter ');
      await repo.correct('m1', 'b2', const CorrectionInput(reason: ' Was a leg-bye ', extraType: 'LEG_BYE', extraRuns: 1, runsBat: 0));
      await repo.closeInnings('m1', ' Bad light ');
      expect(log.map((r) => r.url.path), [
        '/matches/m1/innings/i1/retirements',
        '/matches/m1/undo',
        '/matches/m1/undo',
        '/matches/m1/balls/b2/corrections',
        '/matches/m1/innings-transition',
      ]);
      final bodies = log.map((r) => jsonDecode(r.body)).toList();
      expect(bodies[0], {'clientEventId': 'e-1', 'expectedSeq': 7, 'playerId': 'p2', 'kind': 'RETIRED_HURT'});
      expect(bodies[1], {'expectedSeq': 8});
      expect(bodies[2], {'expectedSeq': 8, 'reason': 'wrong batter'});
      expect(bodies[3], {'reason': 'Was a leg-bye', 'runsBat': 0, 'extraType': 'LEG_BYE', 'extraRuns': 1});
      expect(bodies[4], {'reason': 'Bad light'});
    });

    Future<Object> errorOf(String code, int status, {Object? details, String message = 'msg'}) async {
      final repo = ScoringRepository(client([], (_) => json(status, {'statusCode': status, 'code': code, 'message': message, 'details': details})));
      try {
        await repo.recordDelivery('m1', 'i1', delivery, expectedSeq: 1);
      } catch (e) {
        return e;
      }
      fail('no error');
    }

    test('maps STALE_SCORE (with lastSeq), SCORING_NOT_ALLOWED, INNINGS_COMPLETE and INVALID_DELIVERY', () async {
      final stale = await errorOf('STALE_SCORE', 409, details: {'lastSeq': 42});
      expect(stale, isA<StaleScoreException>().having((e) => e.lastSeq, 'lastSeq', 42));
      expect((stale as StaleScoreException).userMessage, 'The score changed; check and try again');
      expect(await errorOf('SCORING_NOT_ALLOWED', 403), isA<ScoringNotAllowedException>());
      expect(await errorOf('INNINGS_COMPLETE', 409), isA<InningsCompleteException>());
      final invalid = await errorOf('INVALID_DELIVERY', 400, message: 'A wide has no runs off the bat; record runs run as extra runs');
      expect(invalid, isA<InvalidDeliveryException>());
      expect((invalid as ApiException).userMessage, 'A wide has no runs off the bat; record runs run as extra runs');
      final other = await errorOf('FORBIDDEN', 403);
      expect(other, isA<ApiException>());
      expect(other, isNot(isA<ScoringNotAllowedException>()));
    });
  });
}
