// Live scoring payloads following the documented API contract (docs/api/API_CONTRACTS.md "Live scoring (Phase 4)", packages/shared-types).

Map<String, Object?> ballJson(String id, int seq, String label,
        {int over = 0, int ball = 1, int runs = 0, bool legal = true, bool wicket = false, bool corrected = false, String? bowlerId = 'q1'}) =>
    {
      'id': id,
      'seq': seq,
      'over': over,
      'ballInOver': ball,
      'label': label,
      'runs': runs,
      'isLegal': legal,
      'isWicket': wicket,
      'freeHit': false,
      'bowlerId': bowlerId,
      'strikerId': 'p1',
      'corrected': corrected,
      'bowlerName': bowlerId == null ? null : 'Mahesh',
      'strikerName': 'Ravi',
    };

Map<String, Object?> batterJson(String id, String name, {int runs = 0, int balls = 0}) =>
    {'playerId': id, 'name': name, 'runs': runs, 'balls': balls, 'fours': 0, 'sixes': 0};

Map<String, Object?> liveJson({
  String inningsId = 'i1',
  int number = 1,
  String battingSide = 'A',
  String status = 'IN_PROGRESS',
  int runs = 54,
  int wickets = 3,
  String overs = '6.2',
  int? target,
  double? requiredRunRate,
  int? runsNeeded,
  int ballsRemaining = 22,
  bool freeHit = false,
  bool openers = false,
  bool newBatter = false,
  bool newBowler = false,
  Map<String, Object?>? striker,
  Map<String, Object?>? nonStriker,
  bool noStriker = false,
  bool noNonStriker = false,
  bool noBowler = false,
  List<Map<String, Object?>>? recentBalls,
  int lastSeq = 40,
}) =>
    {
      'inningsId': inningsId,
      'number': number,
      'battingSide': battingSide,
      'status': status,
      'runs': runs,
      'wickets': wickets,
      'overs': overs,
      'legalBalls': 38,
      'target': target,
      'runRate': 8.53,
      'requiredRunRate': requiredRunRate,
      'runsNeeded': runsNeeded,
      'ballsRemaining': ballsRemaining,
      'freeHitNext': freeHit,
      'needs': {'openers': openers, 'newBatter': newBatter, 'newBowler': newBowler},
      'striker': noStriker ? null : (striker ?? batterJson('p1', 'Ravi', runs: 23, balls: 15)),
      'nonStriker': noNonStriker ? null : (nonStriker ?? batterJson('p2', 'Suresh', runs: 8, balls: 9)),
      'bowler': noBowler ? null : {'playerId': 'q1', 'name': 'Mahesh', 'overs': '1.2', 'maidens': 0, 'runs': 14, 'wickets': 1},
      'bowlerContinuing': !newBowler,
      'previousOverBowlerId': 'q2',
      'recentBalls': recentBalls ??
          [
            ballJson('b1', 39, '4', over: 6, ball: 1, runs: 4),
            ballJson('b2', 40, 'W', over: 6, ball: 2, wicket: true, corrected: true),
          ],
      'lastSeq': lastSeq,
    };

Map<String, Object?> scoringOptionsJson({bool lastManStands = false}) => {
      'rules': {
        'wideRuns': 1,
        'noBallRuns': 1,
        'wideIsReball': true,
        'noBallIsReball': true,
        'freeHitOnNoBall': true,
        'maxOversPerBowler': 2,
        'lastManStands': lastManStands,
        'overs': 10,
        'ballsPerOver': 6,
        'playersPerSide': 11,
      },
      'batting': [
        {'playerId': 'p1', 'name': 'Ravi', 'status': 'YET_TO_BAT'},
        {'playerId': 'p2', 'name': 'Suresh', 'status': 'YET_TO_BAT'},
        {'playerId': 'p3', 'name': 'Kiran', 'status': 'YET_TO_BAT'},
        {'playerId': 'p4', 'name': 'Old Out', 'status': 'OUT'},
      ],
      'bowlers': [
        {'playerId': 'q1', 'name': 'Mahesh', 'overs': '0', 'runs': 0, 'wickets': 0, 'canBowl': true, 'reason': null},
        {'playerId': 'q2', 'name': 'Naresh', 'overs': '1', 'runs': 6, 'wickets': 0, 'canBowl': false, 'reason': 'Bowled the last over'},
      ],
      'fielders': [
        {'playerId': 'q1', 'name': 'Mahesh', 'substitute': false},
        {'playerId': 'q2', 'name': 'Naresh', 'substitute': false},
        {'playerId': 'q9', 'name': 'Sub Sam', 'substitute': true},
      ],
    };

Map<String, Object?> scoreJson({
  String status = 'LIVE',
  Map<String, Object?>? live,
  bool noLive = false,
  bool canScore = false,
  bool canCorrect = false,
  bool canControl = false,
  Map<String, Object?>? result,
  List<Map<String, Object?>>? innings,
  bool lastManStands = false,
}) =>
    {
      'matchId': 'm1',
      'status': status,
      'statusReason': null,
      'innings': innings ??
          [
            {'id': 'i1', 'number': 1, 'battingSide': 'A', 'status': 'IN_PROGRESS', 'runs': 54, 'wickets': 3, 'overs': '6.2', 'target': null, 'endReason': null},
          ],
      'live': noLive ? null : (live ?? liveJson()),
      'result': result,
      'viewer': {'canScore': canScore, 'canCorrect': canCorrect, 'canControl': canControl, 'scorerForSides': canScore ? ['A'] : <String>[]},
      'scoring': canScore ? scoringOptionsJson(lastManStands: lastManStands) : null,
    };

Map<String, Object?> scorecardJson() => {
      'matchId': 'm1',
      'status': 'COMPLETED',
      'result': {'summary': 'Rampur Lions won by 12 runs', 'resultType': 'WIN'},
      'innings': [
        {
          'id': 'i1',
          'number': 1,
          'battingSide': 'A',
          'battingTeamName': 'Rampur Lions',
          'status': 'COMPLETED',
          'endReason': 'OVERS_COMPLETE',
          'target': null,
          'runs': 54,
          'wickets': 3,
          'overs': '10.0',
          'runRate': 5.4,
          'extras': {'wides': 4, 'noBalls': 1, 'byes': 1, 'legByes': 2, 'total': 8},
          'batting': [
            {'playerId': 'p1', 'name': 'Ravi', 'dismissal': 'c Naresh b Mahesh', 'out': true, 'runs': 23, 'balls': 15, 'fours': 3, 'sixes': 1, 'strikeRate': 153.33},
            {'playerId': 'p2', 'name': 'Suresh', 'dismissal': 'not out', 'out': false, 'runs': 8, 'balls': 9, 'fours': 0, 'sixes': 0, 'strikeRate': 88.89},
          ],
          'didNotBat': [
            {'playerId': 'p3', 'name': 'Kiran'}
          ],
          'bowling': [
            {'playerId': 'q1', 'name': 'Mahesh', 'overs': '2.0', 'maidens': 0, 'runs': 14, 'wickets': 1, 'economy': 7.0, 'wides': 2, 'noBalls': 1},
          ],
          'fallOfWickets': [
            {'wicket': 1, 'runs': 35, 'overs': '4.3', 'playerId': 'p1', 'name': 'Ravi'}
          ],
          'balls': [ballJson('b1', 1, '4', runs: 4), ballJson('b2', 2, 'W', ball: 2, wicket: true, corrected: true)],
          'corrections': [
            {'action': 'CORRECT', 'seq': 2, 'reason': 'Wrong fielder', 'by': 'Scorer Sam', 'at': '2027-01-14T05:00:00.000Z'},
            {'action': 'UNDO', 'seq': 3, 'reason': null, 'by': 'Scorer Sam', 'at': '2027-01-14T05:01:00.000Z'},
          ],
        },
      ],
    };
