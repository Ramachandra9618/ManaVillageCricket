import 'package:flutter/material.dart';

import '../theme.dart';
import '../api/scoring_models.dart';

String _rate(double? r) => r == null ? '-' : r.toStringAsFixed(2);

const inningsEndLabels = {
  'ALL_OUT': 'all out',
  'OVERS_COMPLETE': 'overs complete',
  'TARGET_REACHED': 'target reached',
  'CLOSED': 'innings closed',
};

/// One ball as a small round chip: wickets in red, boundaries in green, corrected balls marked with a dot.
class BallChip extends StatelessWidget {
  final BallView ball;
  final double size;
  const BallChip(this.ball, {super.key, this.size = 34});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final (bg, fg) = ball.isWicket
        ? (Brand.accent, Colors.white)
        : ball.isBoundary
            ? (Brand.pitch700, Colors.white)
            : !ball.isLegal
                ? (scheme.tertiaryContainer, scheme.onTertiaryContainer)
                : (scheme.surfaceContainerHighest, scheme.onSurface);
    final chip = Container(
      key: Key('ball-${ball.id}'),
      constraints: BoxConstraints(minWidth: size, minHeight: size),
      padding: const EdgeInsets.symmetric(horizontal: 6),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(size / 2)),
      // Sized to the label (at least [size]), centred.
      child: Align(widthFactor: 1, heightFactor: 1, child: Text(ball.label, style: TextStyle(color: fg, fontWeight: FontWeight.w700, fontSize: 12))),
    );
    if (!ball.corrected) return Tooltip(message: _tooltip, child: chip);
    return Tooltip(
      message: '$_tooltip (corrected)',
      child: Stack(clipBehavior: Clip.none, children: [
        chip,
        Positioned(
          right: -2,
          top: -2,
          child: Container(
            key: Key('corrected-${ball.id}'),
            width: 10,
            height: 10,
            decoration: BoxDecoration(color: Colors.orange, shape: BoxShape.circle, border: Border.all(color: scheme.surface, width: 1.5)),
          ),
        ),
      ]),
    );
  }

  String get _tooltip => [ball.position, if (ball.bowlerName != null) '${ball.bowlerName} to ${ball.strikerName ?? '?'}'].join(' · ');
}

/// A row of ball chips.
class BallStrip extends StatelessWidget {
  final List<BallView> balls;
  const BallStrip(this.balls, {super.key});

  @override
  Widget build(BuildContext context) {
    if (balls.isEmpty) return const Text('No balls yet');
    return Wrap(spacing: 6, runSpacing: 6, children: balls.map((b) => BallChip(b)).toList());
  }
}

/// Live scoreboard: innings totals, batters, bowler, run rates, target, recent balls and the result.
class Scoreboard extends StatelessWidget {
  final ScoreState score;
  final String Function(String side) teamName;

  /// Compact (scoring screen): leaves out the innings list and shows only this over.
  final bool compact;
  const Scoreboard({super.key, required this.score, required this.teamName, this.compact = false});

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final live = score.live;
    final result = score.result;
    return Card(
      key: const Key('scoreboard'),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (result != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(result.summary, key: const Key('resultSummary'), style: text.titleMedium?.copyWith(color: Colors.green.shade700, fontWeight: FontWeight.w700)),
            ),
          if (!compact)
            for (final i in score.innings)
              Padding(
                key: Key('inningsTotal-${i.number}'),
                padding: const EdgeInsets.only(bottom: 2),
                child: Text(
                  '${teamName(i.battingSide)} ${i.score} (${i.overs})${i.status == 'COMPLETED' && i.endReason != null ? ' · ${inningsEndLabels[i.endReason] ?? i.endReason!.toLowerCase().replaceAll('_', ' ')}' : ''}',
                  style: live?.inningsId == i.id && i.status != 'COMPLETED' ? text.titleLarge : text.titleMedium,
                ),
              ),
          if (score.status == 'INNINGS_BREAK') const Text('Innings break', key: Key('inningsBreak')),
          if (score.status == 'INTERRUPTED') Text('Play interrupted${score.statusReason != null ? ': ${score.statusReason}' : ''}', key: const Key('interrupted')),
          if (live != null) ..._live(context, live),
        ]),
      ),
    );
  }

  List<Widget> _live(BuildContext context, LiveInnings live) {
    final text = Theme.of(context).textTheme;
    final showPlayers = live.inProgress;
    Widget batter(LiveBatter? b, bool striker) => b == null
        ? const SizedBox.shrink()
        : Row(key: Key(striker ? 'striker' : 'nonStriker'), children: [
            Expanded(child: Text('${b.name}${striker ? ' *' : ''}', style: striker ? const TextStyle(fontWeight: FontWeight.w600) : null)),
            Text('${b.runs} (${b.balls})'),
          ]);
    return [
      if (compact)
        Text('${teamName(live.battingSide)} ${live.runs}/${live.wickets} (${live.overs})', key: const Key('miniScore'), style: text.titleLarge),
      const SizedBox(height: 4),
      Text(
        [
          'RR ${_rate(live.runRate)}',
          if (live.target != null) 'Target ${live.target}',
          if (live.requiredRunRate != null) 'Req RR ${_rate(live.requiredRunRate)}',
        ].join(' · '),
        key: const Key('runRates'),
        style: text.bodySmall,
      ),
      if (live.target != null && live.runsNeeded != null && live.runsNeeded! > 0 && live.inProgress)
        Text(
          'Need ${live.runsNeeded} run${live.runsNeeded == 1 ? '' : 's'} off ${live.ballsRemaining} ball${live.ballsRemaining == 1 ? '' : 's'}',
          key: const Key('needLine'),
          style: const TextStyle(fontWeight: FontWeight.w600),
        ),
      if (showPlayers && (live.striker != null || live.nonStriker != null)) ...[
        const Divider(),
        batter(live.striker, true),
        batter(live.nonStriker, false),
      ],
      if (showPlayers && live.bowler != null)
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Row(key: const Key('bowlerLine'), children: [
            Expanded(child: Text('${live.bowler!.name} (bowling)')),
            Text(live.bowler!.figures),
          ]),
        ),
      if (live.recentBalls.isNotEmpty) ...[
        const Divider(),
        Text(compact ? 'This over' : 'Recent balls', style: text.labelMedium),
        const SizedBox(height: 4),
        BallStrip(compact ? live.thisOver : live.recentBalls.length > 12 ? live.recentBalls.sublist(live.recentBalls.length - 12) : live.recentBalls),
      ],
    ];
  }
}
