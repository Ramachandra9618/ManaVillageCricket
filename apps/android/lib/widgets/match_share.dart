import 'package:share_plus/share_plus.dart';

import '../api/match_models.dart';
import '../api/scoring_models.dart';
import '../config.dart';
import 'match_widgets.dart';

/// Public link to the match on the website: `{WEB_BASE_URL}/m/{shareSlug}`, or null when the match has no slug.
String? matchShareLink(MatchDetail m, {String webBaseUrl = AppConfig.webBaseUrl}) {
  final slug = m.shareSlug;
  if (slug == null || slug.isEmpty) return null;
  return '${webBaseUrl.replaceFirst(RegExp(r'/+$'), '')}/m/$slug';
}

/// Share message, e.g. "Rampur Lions 86/3 (9.2 ov) vs Kondapur Kings · Live — watch live: https://…/m/abc123".
/// Uses the current score when there is one, otherwise the teams and the scheduled time.
String matchShareText(MatchDetail m, ScoreState? score, String link) {
  final a = m.side('A');
  final b = m.side('B');
  final innings = score?.innings ?? const <InningsTotal>[];
  String team(MatchTeamDetail t) {
    final batted = innings.where((i) => i.battingSide == t.side).toList();
    if (batted.isEmpty) return t.teamName;
    final i = batted.last;
    return '${t.teamName} ${i.runs}/${i.wickets} (${i.overs} ov)';
  }

  final String state;
  if (score == null || innings.isEmpty) {
    final when = formatMatchTime(m.scheduledAt);
    state = [if (when.isNotEmpty) when, if (m.venue.isNotEmpty) m.venue, if (!['DRAFT', 'SCHEDULED'].contains(m.status)) m.statusLabel].join(' · ');
  } else if (score.result != null) {
    state = score.result!.summary;
  } else {
    final live = score.live;
    if (live != null && live.inProgress && live.target != null && (live.runsNeeded ?? 0) > 0) {
      state = '${m.side(live.battingSide).teamName} need ${live.runsNeeded} off ${live.ballsRemaining} ball${live.ballsRemaining == 1 ? '' : 's'}';
    } else {
      state = matchStatusLabel(score.status);
    }
  }
  final closed = ['COMPLETED', 'ABANDONED', 'CANCELLED'].contains(score?.status ?? m.status);
  return '${team(a)} vs ${team(b)}${state.isEmpty ? '' : ' · $state'} — ${closed ? 'scorecard' : 'watch live'}: $link';
}

/// Opens the system share sheet; replaceable in tests.
Future<void> Function(String text) shareText = (text) async {
  await SharePlus.instance.share(ShareParams(text: text));
};
