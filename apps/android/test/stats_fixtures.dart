// Phase 6 statistics payloads following packages/shared-types "Phase 6: history and statistics".

Map<String, Object?> leaderEntry(int rank, String id, String name, {num value = 0, int runs = 0, int wickets = 0, num? average, num? strikeRate, num? economy}) => {
      'rank': rank,
      'playerId': id,
      'displayName': name,
      'villageId': 'v1',
      'villageName': 'Rampur',
      'value': value,
      'matches': 3,
      'batting': {'innings': 3, 'runs': runs, 'balls': 40, 'average': average, 'strikeRate': strikeRate, 'fours': 4, 'sixes': 2},
      'bowling': {'overs': '6.0', 'runs': 40, 'wickets': wickets, 'economy': economy},
    };

Map<String, Object?> playerStatsJson({int matches = 2, bool neverOut = false, List<Map<String, Object?>>? history}) => {
      'player': {'id': 'p1', 'displayName': 'Ravi Kumar', 'villageId': 'v1', 'villageName': 'Rampur', 'status': 'ACTIVE'},
      'matches': matches,
      'batting': {
        'innings': 2,
        'notOuts': neverOut ? 2 : 1,
        'runs': 57,
        'balls': 40,
        'average': neverOut ? null : 57.0,
        'strikeRate': 142.5,
        'fours': 6,
        'sixes': 2,
        'fifties': 1,
        'hundreds': 0,
      },
      'bowling': {'innings': 1, 'balls': 12, 'overs': '2.0', 'runs': 18, 'wickets': 0, 'maidens': 0, 'average': null, 'economy': 9, 'strikeRate': null},
      'fielding': {'catches': 1, 'runOuts': 1, 'stumpings': 0},
      'best': {
        'batting': {'runs': 51, 'notOut': true, 'matchId': 'm1', 'text': '51*'},
        'bowling': null,
      },
      'history': history ??
          [
            {
              'matchId': 'm1',
              'title': 'Rampur Lions vs Kondapur Kings',
              'scheduledAt': '2026-12-20T04:00:00.000Z',
              'teamName': 'Rampur Lions',
              'opponentName': 'Kondapur Kings',
              'result': 'Rampur Lions won by 12 runs',
              'outcome': 'W',
              'batted': true,
              'runs': 51,
              'balls': 30,
              'notOut': true,
              'dismissal': null,
              'bowlBalls': 12,
              'bowlOvers': '2.0',
              'bowlRuns': 18,
              'wickets': 0,
              'catches': 1,
              'runOuts': 0,
              'stumpings': 0,
            },
            {
              'matchId': 'm0',
              'title': 'Rampur Lions vs Peddapur Tigers',
              'scheduledAt': '2026-12-10T04:00:00.000Z',
              'teamName': 'Rampur Lions',
              'opponentName': 'Peddapur Tigers',
              'result': 'Peddapur Tigers won by 3 wickets',
              'outcome': 'L',
              'batted': true,
              'runs': 6,
              'balls': 10,
              'notOut': false,
              'dismissal': 'c Raju b Venu',
              'bowlBalls': 0,
              'bowlOvers': '0.0',
              'bowlRuns': 0,
              'wickets': 0,
              'catches': 0,
              'runOuts': 1,
              'stumpings': 0,
            },
          ],
    };

Map<String, Object?> teamStatsJson({int played = 5}) => {
      'team': {'id': 't1', 'name': 'Rampur Lions', 'villageId': 'v1', 'villageName': 'Rampur'},
      'played': played,
      'won': 3,
      'lost': 1,
      'tied': 0,
      'noResult': 1,
      'winPercent': 75.0,
      'form': ['W', 'L', 'NR', 'W', 'W'],
      'highestTotal': {'runs': 142, 'wickets': 6, 'overs': '10.0', 'matchId': 'm1', 'opponent': 'Kondapur Kings'},
      'lowestTotal': null,
      'topBatters': [leaderEntry(1, 'p1', 'Ravi Kumar', value: 120, runs: 120)],
      'topBowlers': [leaderEntry(1, 'p2', 'Suresh Reddy', value: 7, wickets: 7)],
    };

Map<String, Object?> villageStatsJson() => {
      'village': {'id': 'v1', 'name': 'Rampur'},
      'teams': 2,
      'players': 14,
      'matches': 6,
      'villageMatches': 2,
      'interVillage': {'played': 4, 'won': 3, 'lost': 1, 'tiedOrNoResult': 0},
      'topBatters': [leaderEntry(1, 'p1', 'Ravi Kumar', value: 120, runs: 120)],
      'topBowlers': <Object>[],
    };

Map<String, Object?> leaderboardJson(String category, {String? qualification, List<Map<String, Object?>>? items}) => {
      'category': category,
      'qualification': qualification,
      'items': items ?? [leaderEntry(1, 'p1', 'Ravi Kumar', value: 120, runs: 120), leaderEntry(2, 'p2', 'Suresh Reddy', value: 88, runs: 88)],
    };
