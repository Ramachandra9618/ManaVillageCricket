// Phase 6: history and statistics (packages/shared-types "Phase 6: history and statistics").
// Only COMPLETED, PUBLIC matches count. Averages and rates are null when undefined.

DateTime? _date(dynamic v) => v == null ? null : DateTime.tryParse(v as String)?.toLocal();
double? _double(dynamic v) => v == null ? null : (v as num).toDouble();
int _int(dynamic v) => (v as num?)?.toInt() ?? 0;

/// A rate or average for display: two decimals, or "–" when undefined (e.g. never dismissed).
String formatRate(double? v, {int places = 2}) => v == null ? '–' : v.toStringAsFixed(places);

class BattingFigures {
  final int innings;
  final int notOuts;
  final int runs;
  final int balls;
  final double? average;
  final double? strikeRate;
  final int fours;
  final int sixes;
  final int fifties;
  final int hundreds;

  BattingFigures.fromJson(Map<String, dynamic> j)
      : innings = _int(j['innings']),
        notOuts = _int(j['notOuts']),
        runs = _int(j['runs']),
        balls = _int(j['balls']),
        average = _double(j['average']),
        strikeRate = _double(j['strikeRate']),
        fours = _int(j['fours']),
        sixes = _int(j['sixes']),
        fifties = _int(j['fifties']),
        hundreds = _int(j['hundreds']);
}

class BowlingFigures {
  final int innings;
  final int balls;
  final String overs;
  final int runs;
  final int wickets;
  final int maidens;
  final double? average;
  final double? economy;
  final double? strikeRate;

  BowlingFigures.fromJson(Map<String, dynamic> j)
      : innings = _int(j['innings']),
        balls = _int(j['balls']),
        overs = j['overs']?.toString() ?? '0',
        runs = _int(j['runs']),
        wickets = _int(j['wickets']),
        maidens = _int(j['maidens']),
        average = _double(j['average']),
        economy = _double(j['economy']),
        strikeRate = _double(j['strikeRate']);
}

class FieldingFigures {
  final int catches;
  final int runOuts;
  final int stumpings;

  FieldingFigures.fromJson(Map<String, dynamic> j)
      : catches = _int(j['catches']),
        runOuts = _int(j['runOuts']),
        stumpings = _int(j['stumpings']);
}

/// One counted match of a player.
class PlayerMatchPerformance {
  final String matchId;
  final String title;
  final DateTime? scheduledAt;
  final String teamName;
  final String opponentName;
  final String? result;

  /// W | L | T | NR
  final String outcome;
  final bool batted;
  final int runs;
  final int balls;
  final bool notOut;
  final String? dismissal;
  final int bowlBalls;
  final String bowlOvers;
  final int bowlRuns;
  final int wickets;
  final int catches;
  final int runOuts;
  final int stumpings;

  PlayerMatchPerformance.fromJson(Map<String, dynamic> j)
      : matchId = j['matchId'] as String,
        title = j['title'] as String? ?? '',
        scheduledAt = _date(j['scheduledAt']),
        teamName = j['teamName'] as String? ?? '',
        opponentName = j['opponentName'] as String? ?? '',
        result = j['result'] as String?,
        outcome = j['outcome'] as String? ?? 'NR',
        batted = j['batted'] as bool? ?? false,
        runs = _int(j['runs']),
        balls = _int(j['balls']),
        notOut = j['notOut'] as bool? ?? false,
        dismissal = j['dismissal'] as String?,
        bowlBalls = _int(j['bowlBalls']),
        bowlOvers = j['bowlOvers']?.toString() ?? '0',
        bowlRuns = _int(j['bowlRuns']),
        wickets = _int(j['wickets']),
        catches = _int(j['catches']),
        runOuts = _int(j['runOuts']),
        stumpings = _int(j['stumpings']);

  bool get bowled => bowlBalls > 0;

  /// "34* (21)", "12 (9)" or "DNB".
  String get battingText => batted ? '$runs${notOut ? '*' : ''} ($balls)' : 'DNB';

  /// "2/18 (3)" or empty when the player did not bowl.
  String get bowlingText => bowled ? '$wickets/$bowlRuns ($bowlOvers)' : '';
}

class BestBatting {
  final int runs;
  final bool notOut;
  final String matchId;
  final String text;
  BestBatting.fromJson(Map<String, dynamic> j)
      : runs = _int(j['runs']),
        notOut = j['notOut'] as bool? ?? false,
        matchId = j['matchId'] as String,
        text = j['text'] as String? ?? '';
}

class BestBowling {
  final int wickets;
  final int runs;
  final String matchId;
  final String text;
  BestBowling.fromJson(Map<String, dynamic> j)
      : wickets = _int(j['wickets']),
        runs = _int(j['runs']),
        matchId = j['matchId'] as String,
        text = j['text'] as String? ?? '';
}

/// GET /players/:id/stats
class PlayerStats {
  final String playerId;
  final String displayName;
  final String villageId;
  final String villageName;
  final int matches;
  final BattingFigures batting;
  final BowlingFigures bowling;
  final FieldingFigures fielding;
  final BestBatting? bestBatting;
  final BestBowling? bestBowling;

  /// Latest counted matches, newest first.
  final List<PlayerMatchPerformance> history;

  PlayerStats.fromJson(Map<String, dynamic> j)
      : playerId = (j['player'] as Map<String, dynamic>)['id'] as String,
        displayName = (j['player'] as Map<String, dynamic>)['displayName'] as String? ?? '',
        villageId = (j['player'] as Map<String, dynamic>)['villageId'] as String? ?? '',
        villageName = (j['player'] as Map<String, dynamic>)['villageName'] as String? ?? '',
        matches = _int(j['matches']),
        batting = BattingFigures.fromJson(j['batting'] as Map<String, dynamic>),
        bowling = BowlingFigures.fromJson(j['bowling'] as Map<String, dynamic>),
        fielding = FieldingFigures.fromJson(j['fielding'] as Map<String, dynamic>),
        bestBatting = (j['best'] as Map<String, dynamic>?)?['batting'] == null ? null : BestBatting.fromJson(j['best']['batting'] as Map<String, dynamic>),
        bestBowling = (j['best'] as Map<String, dynamic>?)?['bowling'] == null ? null : BestBowling.fromJson(j['best']['bowling'] as Map<String, dynamic>),
        history = (j['history'] as List? ?? const []).map((e) => PlayerMatchPerformance.fromJson(e as Map<String, dynamic>)).toList();
}

const leaderboardCategories = <String, String>{
  'runs': 'Most runs',
  'wickets': 'Most wickets',
  'average': 'Batting average',
  'strikeRate': 'Strike rate',
  'economy': 'Economy',
  'sixes': 'Most sixes',
  'fours': 'Most fours',
  'allRounder': 'All-rounder',
};

/// Categories whose value is a rate (shown with two decimals); the rest are counts.
const rateCategories = {'average', 'strikeRate', 'economy'};

class LeaderboardEntry {
  final int rank;
  final String playerId;
  final String displayName;
  final String villageId;
  final String villageName;

  /// The ranked value: runs, wickets, average, strike rate, economy, sixes, fours or all-rounder points.
  final double value;
  final int matches;
  final int innings;
  final int runs;
  final int balls;
  final double? battingAverage;
  final double? strikeRate;
  final int fours;
  final int sixes;
  final String overs;
  final int bowlRuns;
  final int wickets;
  final double? economy;

  LeaderboardEntry.fromJson(Map<String, dynamic> j)
      : rank = _int(j['rank']),
        playerId = j['playerId'] as String,
        displayName = j['displayName'] as String? ?? '',
        villageId = j['villageId'] as String? ?? '',
        villageName = j['villageName'] as String? ?? '',
        value = _double(j['value']) ?? 0,
        matches = _int(j['matches']),
        innings = _int((j['batting'] as Map<String, dynamic>?)?['innings']),
        runs = _int((j['batting'] as Map<String, dynamic>?)?['runs']),
        balls = _int((j['batting'] as Map<String, dynamic>?)?['balls']),
        battingAverage = _double((j['batting'] as Map<String, dynamic>?)?['average']),
        strikeRate = _double((j['batting'] as Map<String, dynamic>?)?['strikeRate']),
        fours = _int((j['batting'] as Map<String, dynamic>?)?['fours']),
        sixes = _int((j['batting'] as Map<String, dynamic>?)?['sixes']),
        overs = (j['bowling'] as Map<String, dynamic>?)?['overs']?.toString() ?? '0',
        bowlRuns = _int((j['bowling'] as Map<String, dynamic>?)?['runs']),
        wickets = _int((j['bowling'] as Map<String, dynamic>?)?['wickets']),
        economy = _double((j['bowling'] as Map<String, dynamic>?)?['economy']);

  /// The ranked value for display in [category].
  String valueText(String category) => rateCategories.contains(category) ? value.toStringAsFixed(2) : (value == value.roundToDouble() ? value.toInt().toString() : value.toStringAsFixed(1));

  /// Supporting figures for [category], e.g. "120 runs · 5 inns · SR 132.50".
  String detailText(String category) {
    final m = '$matches match${matches == 1 ? '' : 'es'}';
    switch (category) {
      case 'wickets':
      case 'economy':
        return '$m · $wickets wkts · $overs ov · Econ ${formatRate(economy)}';
      case 'allRounder':
        return '$m · $runs runs · $wickets wkts';
      default:
        return '$m · $runs runs ($balls) · Avg ${formatRate(battingAverage)} · SR ${formatRate(strikeRate)}';
    }
  }
}

/// GET /leaderboards
class Leaderboard {
  final String category;

  /// Minimum qualification for rate-based rankings, e.g. "At least 30 balls faced".
  final String? qualification;
  final List<LeaderboardEntry> items;

  Leaderboard.fromJson(Map<String, dynamic> j)
      : category = j['category'] as String,
        qualification = j['qualification'] as String?,
        items = (j['items'] as List? ?? const []).map((e) => LeaderboardEntry.fromJson(e as Map<String, dynamic>)).toList();
}

class TeamTotal {
  final int runs;
  final int wickets;
  final String overs;
  final String matchId;
  final String opponent;

  TeamTotal.fromJson(Map<String, dynamic> j)
      : runs = _int(j['runs']),
        wickets = _int(j['wickets']),
        overs = j['overs']?.toString() ?? '0',
        matchId = j['matchId'] as String,
        opponent = j['opponent'] as String? ?? '';

  /// "142/6 (20) v Kondapur Kings"
  String get text => '$runs/$wickets ($overs) v $opponent';
}

List<LeaderboardEntry> _entries(dynamic v) => (v as List? ?? const []).map((e) => LeaderboardEntry.fromJson(e as Map<String, dynamic>)).toList();

/// GET /teams/:id/stats
class TeamStats {
  final String teamId;
  final String teamName;
  final int played;
  final int won;
  final int lost;
  final int tied;
  final int noResult;

  /// Of matches with a result.
  final double? winPercent;

  /// Latest first, up to 5: W | L | T | NR.
  final List<String> form;
  final TeamTotal? highestTotal;
  final TeamTotal? lowestTotal;
  final List<LeaderboardEntry> topBatters;
  final List<LeaderboardEntry> topBowlers;

  TeamStats.fromJson(Map<String, dynamic> j)
      : teamId = (j['team'] as Map<String, dynamic>)['id'] as String,
        teamName = (j['team'] as Map<String, dynamic>)['name'] as String? ?? '',
        played = (j['played'] as num).toInt(),
        won = _int(j['won']),
        lost = _int(j['lost']),
        tied = _int(j['tied']),
        noResult = _int(j['noResult']),
        winPercent = _double(j['winPercent']),
        form = (j['form'] as List? ?? const []).cast<String>(),
        highestTotal = j['highestTotal'] == null ? null : TeamTotal.fromJson(j['highestTotal'] as Map<String, dynamic>),
        lowestTotal = j['lowestTotal'] == null ? null : TeamTotal.fromJson(j['lowestTotal'] as Map<String, dynamic>),
        topBatters = _entries(j['topBatters']),
        topBowlers = _entries(j['topBowlers']);
}

/// GET /villages/:id/stats
class VillageStats {
  final String villageId;
  final String villageName;
  final int teams;
  final int players;
  final int matches;
  final int villageMatches;
  final int interPlayed;
  final int interWon;
  final int interLost;
  final int interTiedOrNoResult;
  final List<LeaderboardEntry> topBatters;
  final List<LeaderboardEntry> topBowlers;

  VillageStats.fromJson(Map<String, dynamic> j)
      : villageId = (j['village'] as Map<String, dynamic>)['id'] as String,
        villageName = (j['village'] as Map<String, dynamic>)['name'] as String? ?? '',
        teams = _int(j['teams']),
        players = _int(j['players']),
        matches = (j['matches'] as num).toInt(),
        villageMatches = _int(j['villageMatches']),
        interPlayed = _int((j['interVillage'] as Map<String, dynamic>?)?['played']),
        interWon = _int((j['interVillage'] as Map<String, dynamic>?)?['won']),
        interLost = _int((j['interVillage'] as Map<String, dynamic>?)?['lost']),
        interTiedOrNoResult = _int((j['interVillage'] as Map<String, dynamic>?)?['tiedOrNoResult']),
        topBatters = _entries(j['topBatters']),
        topBowlers = _entries(j['topBowlers']);
}
