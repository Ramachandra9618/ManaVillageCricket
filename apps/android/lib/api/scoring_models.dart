// Phase 4 data models: live score and scorecard (packages/shared-types "Phase 4: live scoring", docs/api/openapi.json).

import 'match_models.dart';

int _int(dynamic v, [int fallback = 0]) => (v as num?)?.toInt() ?? fallback;
double _double(dynamic v) => (v as num?)?.toDouble() ?? 0;
double? _doubleOrNull(dynamic v) => (v as num?)?.toDouble();
List<Map<String, dynamic>> _list(dynamic v) => (v as List? ?? const []).cast<Map<String, dynamic>>();

const extraTypes = ['NONE', 'WIDE', 'NO_BALL', 'BYE', 'LEG_BYE'];

const extraTypeLabels = {'NONE': 'None', 'WIDE': 'Wide', 'NO_BALL': 'No-ball', 'BYE': 'Bye', 'LEG_BYE': 'Leg-bye'};

/// Wicket kinds a delivery can carry (TIMED_OUT is not a delivery wicket).
const wicketKinds = ['BOWLED', 'CAUGHT', 'LBW', 'RUN_OUT', 'STUMPED', 'HIT_WICKET', 'OBSTRUCTING_THE_FIELD', 'HIT_BALL_TWICE'];

const wicketKindLabels = {
  'BOWLED': 'Bowled',
  'CAUGHT': 'Caught',
  'LBW': 'LBW',
  'RUN_OUT': 'Run out',
  'STUMPED': 'Stumped',
  'HIT_WICKET': 'Hit wicket',
  'OBSTRUCTING_THE_FIELD': 'Obstructing the field',
  'HIT_BALL_TWICE': 'Hit the ball twice',
};

/// Laws applied by the server (services/backend/src/scoring/engine.ts).
const wicketsOnWide = ['STUMPED', 'RUN_OUT', 'HIT_WICKET', 'OBSTRUCTING_THE_FIELD'];
const wicketsOnNoBallOrFreeHit = ['RUN_OUT', 'OBSTRUCTING_THE_FIELD', 'HIT_BALL_TWICE'];
const wicketsWithByes = ['RUN_OUT', 'OBSTRUCTING_THE_FIELD'];

/// Only the striker can be out these ways; a run-out (or obstructing) can be at either end.
const strikerOnlyWickets = ['BOWLED', 'CAUGHT', 'LBW', 'STUMPED', 'HIT_WICKET', 'HIT_BALL_TWICE'];

/// No runs can be scored on these dismissals.
const noRunsWickets = ['BOWLED', 'CAUGHT', 'LBW', 'STUMPED', 'HIT_WICKET'];

/// Dismissals with a fielder (catcher, keeper, run-out fielder).
const fielderWickets = ['CAUGHT', 'RUN_OUT', 'STUMPED'];

/// The wicket kinds allowed for a ball of [extraType] (free hit: only run out and the like).
List<String> allowedWicketKinds(String extraType, {bool freeHit = false}) {
  if (extraType == 'WIDE') return wicketsOnWide;
  if (extraType == 'NO_BALL' || freeHit) return wicketsOnNoBallOrFreeHit;
  if (extraType == 'BYE' || extraType == 'LEG_BYE') return wicketsWithByes;
  return wicketKinds;
}

/// One event of an innings: a delivery or a retirement.
class BallView {
  final String id;
  final int seq;
  final int over;
  final int ballInOver;

  /// e.g. "4", "Wd", "Nb+4", "2lb", "W", "1+W", "Ret hurt".
  final String label;
  final int runs;
  final bool isLegal;
  final bool isWicket;
  final bool freeHit;
  final String? bowlerId;
  final String? strikerId;
  final bool corrected;
  final String? bowlerName;
  final String? strikerName;

  BallView.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        seq = _int(j['seq']),
        over = _int(j['over']),
        ballInOver = _int(j['ballInOver']),
        label = j['label'] as String? ?? '',
        runs = _int(j['runs']),
        isLegal = j['isLegal'] as bool? ?? true,
        isWicket = j['isWicket'] as bool? ?? false,
        freeHit = j['freeHit'] as bool? ?? false,
        bowlerId = j['bowlerId'] as String?,
        strikerId = j['strikerId'] as String?,
        corrected = j['corrected'] as bool? ?? false,
        bowlerName = j['bowlerName'] as String?,
        strikerName = j['strikerName'] as String?;

  bool get isBoundary => label == '4' || label == '6' || label.endsWith('+4') || label.endsWith('+6');

  /// A delivery, not a retirement (only deliveries can be corrected).
  bool get isDelivery => bowlerId != null;

  /// "3.2" style position in the innings (over is 0-based).
  String get position => '$over.$ballInOver';
}

class LiveBatter {
  final String playerId;
  final String name;
  final int runs;
  final int balls;
  final int fours;
  final int sixes;

  LiveBatter.fromJson(Map<String, dynamic> j)
      : playerId = j['playerId'] as String,
        name = j['name'] as String? ?? '',
        runs = _int(j['runs']),
        balls = _int(j['balls']),
        fours = _int(j['fours']),
        sixes = _int(j['sixes']);
}

class LiveBowler {
  final String playerId;
  final String name;
  final String overs;
  final int maidens;
  final int runs;
  final int wickets;

  LiveBowler.fromJson(Map<String, dynamic> j)
      : playerId = j['playerId'] as String,
        name = j['name'] as String? ?? '',
        overs = j['overs'] as String? ?? '0',
        maidens = _int(j['maidens']),
        runs = _int(j['runs']),
        wickets = _int(j['wickets']);

  /// "2-0-14-1" (overs-maidens-runs-wickets).
  String get figures => '$overs-$maidens-$runs-$wickets';
}

class ScoringNeeds {
  final bool openers;
  final bool newBatter;
  final bool newBowler;
  ScoringNeeds.fromJson(Map<String, dynamic>? j)
      : openers = j?['openers'] as bool? ?? false,
        newBatter = j?['newBatter'] as bool? ?? false,
        newBowler = j?['newBowler'] as bool? ?? false;
}

/// The innings in progress (or the last one).
class LiveInnings {
  final String inningsId;
  final int number;
  final String battingSide;
  final String status;
  final int runs;
  final int wickets;
  final String overs;
  final int legalBalls;
  final int? target;
  final double runRate;
  final double? requiredRunRate;
  final int? runsNeeded;
  final int ballsRemaining;
  final bool freeHitNext;
  final ScoringNeeds needs;
  final LiveBatter? striker;
  final LiveBatter? nonStriker;
  final LiveBowler? bowler;
  final bool bowlerContinuing;
  final String? previousOverBowlerId;
  final List<BallView> recentBalls;
  final int lastSeq;

  LiveInnings.fromJson(Map<String, dynamic> j)
      : inningsId = j['inningsId'] as String,
        number = _int(j['number'], 1),
        battingSide = j['battingSide'] as String,
        status = j['status'] as String? ?? 'IN_PROGRESS',
        runs = _int(j['runs']),
        wickets = _int(j['wickets']),
        overs = j['overs'] as String? ?? '0',
        legalBalls = _int(j['legalBalls']),
        target = (j['target'] as num?)?.toInt(),
        runRate = _double(j['runRate']),
        requiredRunRate = _doubleOrNull(j['requiredRunRate']),
        runsNeeded = (j['runsNeeded'] as num?)?.toInt(),
        ballsRemaining = _int(j['ballsRemaining']),
        freeHitNext = j['freeHitNext'] as bool? ?? false,
        needs = ScoringNeeds.fromJson(j['needs'] as Map<String, dynamic>?),
        striker = j['striker'] == null ? null : LiveBatter.fromJson(j['striker'] as Map<String, dynamic>),
        nonStriker = j['nonStriker'] == null ? null : LiveBatter.fromJson(j['nonStriker'] as Map<String, dynamic>),
        bowler = j['bowler'] == null ? null : LiveBowler.fromJson(j['bowler'] as Map<String, dynamic>),
        bowlerContinuing = j['bowlerContinuing'] as bool? ?? false,
        previousOverBowlerId = j['previousOverBowlerId'] as String?,
        recentBalls = _list(j['recentBalls']).map(BallView.fromJson).toList(),
        lastSeq = _int(j['lastSeq']);

  bool get inProgress => status != 'COMPLETED';

  /// Balls of the over being bowled (or of the last completed over, when a new one is about to start).
  List<BallView> get thisOver {
    if (recentBalls.isEmpty) return const [];
    final last = recentBalls.last.over;
    return recentBalls.where((b) => b.over == last).toList();
  }
}

class InningsTotal {
  final String id;
  final int number;
  final String battingSide;
  final String status;
  final int runs;
  final int wickets;
  final String overs;
  final int? target;
  final String? endReason;

  InningsTotal.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        number = _int(j['number'], 1),
        battingSide = j['battingSide'] as String,
        status = j['status'] as String? ?? 'IN_PROGRESS',
        runs = _int(j['runs']),
        wickets = _int(j['wickets']),
        overs = j['overs'] as String? ?? '0',
        target = (j['target'] as num?)?.toInt(),
        endReason = j['endReason'] as String?;

  String get score => '$runs/$wickets';
}

class MatchResult {
  final String resultType;
  final String? winnerSide;
  final int? margin;
  final String? marginType;
  final String summary;

  MatchResult.fromJson(Map<String, dynamic> j)
      : resultType = j['resultType'] as String? ?? 'NO_RESULT',
        winnerSide = j['winnerSide'] as String?,
        margin = (j['margin'] as num?)?.toInt(),
        marginType = j['marginType'] as String?,
        summary = j['summary'] as String? ?? '';
}

class ScoreViewer {
  final bool canScore;
  final bool canCorrect;
  final bool canControl;
  final List<String> scorerForSides;

  ScoreViewer.fromJson(Map<String, dynamic> j)
      : canScore = j['canScore'] as bool? ?? false,
        canCorrect = j['canCorrect'] as bool? ?? false,
        canControl = j['canControl'] as bool? ?? false,
        scorerForSides = (j['scorerForSides'] as List? ?? const []).cast<String>();
}

class BattingOption {
  final String playerId;
  final String name;

  /// BATTING | OUT | RETIRED_HURT | YET_TO_BAT
  final String status;
  BattingOption.fromJson(Map<String, dynamic> j)
      : playerId = j['playerId'] as String,
        name = j['name'] as String? ?? '',
        status = j['status'] as String? ?? 'YET_TO_BAT';

  bool get canComeIn => status == 'YET_TO_BAT' || status == 'RETIRED_HURT';
}

class BowlerOption {
  final String playerId;
  final String name;
  final String overs;
  final int runs;
  final int wickets;
  final bool canBowl;
  final String? reason;
  BowlerOption.fromJson(Map<String, dynamic> j)
      : playerId = j['playerId'] as String,
        name = j['name'] as String? ?? '',
        overs = j['overs'] as String? ?? '0',
        runs = _int(j['runs']),
        wickets = _int(j['wickets']),
        canBowl = j['canBowl'] as bool? ?? false,
        reason = j['reason'] as String?;
}

class FielderOption {
  final String playerId;
  final String name;
  final bool substitute;
  FielderOption.fromJson(Map<String, dynamic> j)
      : playerId = j['playerId'] as String,
        name = j['name'] as String? ?? '',
        substitute = j['substitute'] as bool? ?? false;
}

/// Lists for the scorer who can score now.
class ScoringOptions {
  final MatchRules rules;
  final int overs;
  final int ballsPerOver;
  final int playersPerSide;
  final List<BattingOption> batting;
  final List<BowlerOption> bowlers;
  final List<FielderOption> fielders;

  ScoringOptions.fromJson(Map<String, dynamic> j)
      : rules = MatchRules.fromJson(j['rules'] as Map<String, dynamic>?),
        overs = _int((j['rules'] as Map<String, dynamic>?)?['overs']),
        ballsPerOver = _int((j['rules'] as Map<String, dynamic>?)?['ballsPerOver'], 6),
        playersPerSide = _int((j['rules'] as Map<String, dynamic>?)?['playersPerSide'], 11),
        batting = _list(j['batting']).map(BattingOption.fromJson).toList(),
        bowlers = _list(j['bowlers']).map(BowlerOption.fromJson).toList(),
        fielders = _list(j['fielders']).map(FielderOption.fromJson).toList();
}

/// GET /matches/:id/score (also returned by every scoring action).
class ScoreState {
  final String matchId;
  final String status;
  final String? statusReason;
  final List<InningsTotal> innings;
  final LiveInnings? live;
  final MatchResult? result;
  final ScoreViewer? viewer;
  final ScoringOptions? scoring;

  ScoreState.fromJson(Map<String, dynamic> j)
      : matchId = j['matchId'] as String,
        status = j['status'] as String,
        statusReason = j['statusReason'] as String?,
        innings = _list(j['innings']).map(InningsTotal.fromJson).toList(),
        live = j['live'] == null ? null : LiveInnings.fromJson(j['live'] as Map<String, dynamic>),
        result = j['result'] == null ? null : MatchResult.fromJson(j['result'] as Map<String, dynamic>),
        viewer = j['viewer'] == null ? null : ScoreViewer.fromJson(j['viewer'] as Map<String, dynamic>),
        scoring = j['scoring'] == null ? null : ScoringOptions.fromJson(j['scoring'] as Map<String, dynamic>);

  bool get canScore => viewer?.canScore ?? false;
  bool get canCorrect => viewer?.canCorrect ?? false;
  bool get canControl => viewer?.canControl ?? false;
}

/// A wicket on a delivery.
class WicketInput {
  final String kind;
  final String dismissedPlayerId;
  final String? fielderId;
  const WicketInput({required this.kind, required this.dismissedPlayerId, this.fielderId});

  Map<String, dynamic> toJson() => {'kind': kind, 'dismissedPlayerId': dismissedPlayerId, if (fielderId != null) 'fielderId': fielderId};
}

/// Body of POST /matches/:id/innings/:inningsId/balls (clientEventId and expectedSeq are added by the repository).
class DeliveryInput {
  final String strikerId;
  final String? nonStrikerId;
  final String bowlerId;
  final int runsBat;
  final String extraType;
  final int extraRuns;
  final WicketInput? wicket;

  const DeliveryInput({
    required this.strikerId,
    required this.nonStrikerId,
    required this.bowlerId,
    this.runsBat = 0,
    this.extraType = 'NONE',
    this.extraRuns = 0,
    this.wicket,
  });

  Map<String, dynamic> toJson() => {
        'strikerId': strikerId,
        'nonStrikerId': nonStrikerId,
        'bowlerId': bowlerId,
        'runsBat': runsBat,
        'extraType': extraType,
        'extraRuns': extraRuns,
        if (wicket != null) 'wicket': wicket!.toJson(),
      };
}

/// Body of POST /matches/:id/balls/:eventId/corrections (only the fields that change, plus the reason).
class CorrectionInput {
  final String reason;
  final int? runsBat;
  final String? extraType;
  final int? extraRuns;
  final String? wicketKind;
  final String? fielderId;
  const CorrectionInput({required this.reason, this.runsBat, this.extraType, this.extraRuns, this.wicketKind, this.fielderId});

  Map<String, dynamic> toJson() => {
        'reason': reason.trim(),
        'runsBat': ?runsBat,
        'extraType': ?extraType,
        'extraRuns': ?extraRuns,
        'wicketKind': ?wicketKind,
        'fielderId': ?fielderId,
      };
}

// ---------- Scorecard ----------

class BattingLine {
  final String playerId;
  final String name;
  final String dismissal;
  final bool out;
  final int runs;
  final int balls;
  final int fours;
  final int sixes;
  final double? strikeRate;
  BattingLine.fromJson(Map<String, dynamic> j)
      : playerId = j['playerId'] as String,
        name = j['name'] as String? ?? '',
        dismissal = j['dismissal'] as String? ?? '',
        out = j['out'] as bool? ?? false,
        runs = _int(j['runs']),
        balls = _int(j['balls']),
        fours = _int(j['fours']),
        sixes = _int(j['sixes']),
        strikeRate = _doubleOrNull(j['strikeRate']);
}

class BowlingLine {
  final String playerId;
  final String name;
  final String overs;
  final int maidens;
  final int runs;
  final int wickets;
  final double? economy;
  final int wides;
  final int noBalls;
  BowlingLine.fromJson(Map<String, dynamic> j)
      : playerId = j['playerId'] as String,
        name = j['name'] as String? ?? '',
        overs = j['overs'] as String? ?? '0',
        maidens = _int(j['maidens']),
        runs = _int(j['runs']),
        wickets = _int(j['wickets']),
        economy = _doubleOrNull(j['economy']),
        wides = _int(j['wides']),
        noBalls = _int(j['noBalls']);
}

class Extras {
  final int wides;
  final int noBalls;
  final int byes;
  final int legByes;
  final int total;
  Extras.fromJson(Map<String, dynamic>? j)
      : wides = _int(j?['wides']),
        noBalls = _int(j?['noBalls']),
        byes = _int(j?['byes']),
        legByes = _int(j?['legByes']),
        total = _int(j?['total']);

  /// "8 (b 1, lb 2, w 4, nb 1)"
  String get text => '$total (b $byes, lb $legByes, w $wides, nb $noBalls)';
}

class FallOfWicket {
  final int wicket;
  final int runs;
  final String overs;
  final String playerId;
  final String name;
  FallOfWicket.fromJson(Map<String, dynamic> j)
      : wicket = _int(j['wicket']),
        runs = _int(j['runs']),
        overs = j['overs'] as String? ?? '',
        playerId = j['playerId'] as String? ?? '',
        name = j['name'] as String? ?? '';

  /// "2-35 (Ravi, 4.3 ov)"
  String get text => '$wicket-$runs ($name, $overs ov)';
}

class CorrectionRecord {
  /// UNDO | CORRECT
  final String action;
  final int seq;
  final String? reason;
  final String by;
  final DateTime? at;
  CorrectionRecord.fromJson(Map<String, dynamic> j)
      : action = j['action'] as String? ?? 'CORRECT',
        seq = _int(j['seq']),
        reason = j['reason'] as String?,
        by = j['by'] as String? ?? '',
        at = j['at'] == null ? null : DateTime.tryParse(j['at'] as String)?.toLocal();
}

class ScorecardInnings {
  final String id;
  final int number;
  final String battingSide;
  final String battingTeamName;
  final String status;
  final String? endReason;
  final int? target;
  final int runs;
  final int wickets;
  final String overs;
  final double runRate;
  final Extras extras;
  final List<BattingLine> batting;
  final List<({String playerId, String name})> didNotBat;
  final List<BowlingLine> bowling;
  final List<FallOfWicket> fallOfWickets;
  final List<BallView> balls;
  final List<CorrectionRecord> corrections;

  ScorecardInnings.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        number = _int(j['number'], 1),
        battingSide = j['battingSide'] as String,
        battingTeamName = j['battingTeamName'] as String? ?? '',
        status = j['status'] as String? ?? 'IN_PROGRESS',
        endReason = j['endReason'] as String?,
        target = (j['target'] as num?)?.toInt(),
        runs = _int(j['runs']),
        wickets = _int(j['wickets']),
        overs = j['overs'] as String? ?? '0',
        runRate = _double(j['runRate']),
        extras = Extras.fromJson(j['extras'] as Map<String, dynamic>?),
        batting = _list(j['batting']).map(BattingLine.fromJson).toList(),
        didNotBat = _list(j['didNotBat']).map((e) => (playerId: e['playerId'] as String, name: e['name'] as String? ?? '')).toList(),
        bowling = _list(j['bowling']).map(BowlingLine.fromJson).toList(),
        fallOfWickets = _list(j['fallOfWickets']).map(FallOfWicket.fromJson).toList(),
        balls = _list(j['balls']).map(BallView.fromJson).toList(),
        corrections = _list(j['corrections']).map(CorrectionRecord.fromJson).toList();
}

/// GET /matches/:id/scorecard
class Scorecard {
  final String matchId;
  final String status;
  final String? resultSummary;
  final String? resultType;
  final List<ScorecardInnings> innings;

  Scorecard.fromJson(Map<String, dynamic> j)
      : matchId = j['matchId'] as String,
        status = j['status'] as String,
        resultSummary = (j['result'] as Map<String, dynamic>?)?['summary'] as String?,
        resultType = (j['result'] as Map<String, dynamic>?)?['resultType'] as String?,
        innings = _list(j['innings']).map(ScorecardInnings.fromJson).toList();
}
