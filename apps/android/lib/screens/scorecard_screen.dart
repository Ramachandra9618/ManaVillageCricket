import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../api/scoring_models.dart';
import '../api/scoring_repository.dart';
import '../state/live_refresher.dart';
import '../widgets/common.dart';
import '../widgets/score_widgets.dart';

String _num(double? v, [int digits = 2]) => v == null ? '-' : v.toStringAsFixed(digits);

/// Full scorecard, recalculated by the server from the ball events: per innings batting, extras, total,
/// did not bat, fall of wickets, bowling, every ball (corrected ones flagged) and the correction history.
/// Refetched on every live update, polled as a fallback until the match has a result.
class ScorecardScreen extends StatefulWidget {
  final String matchId;
  const ScorecardScreen({super.key, required this.matchId});

  @override
  State<ScorecardScreen> createState() => _ScorecardScreenState();
}

class _ScorecardScreenState extends State<ScorecardScreen> {
  Scorecard? _card;
  String? _error;
  late final LiveRefresher _refresher;

  @override
  void initState() {
    super.initState();
    _refresher = LiveRefresher(
      live: liveUpdatesOf(context),
      matchId: widget.matchId,
      shouldPoll: () => _card?.resultSummary == null,
      refresh: (_) => _load(),
    )..start();
    _load();
  }

  @override
  void dispose() {
    _refresher.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final c = await context.read<ScoringRepository>().getScorecard(widget.matchId);
      if (mounted) {
        setState(() {
          _card = c;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = _card;
    if (c == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Scorecard')),
        body: Center(child: _error != null ? Padding(padding: const EdgeInsets.all(16), child: ErrorBanner(_error)) : const CircularProgressIndicator()),
      );
    }
    if (c.innings.isEmpty) {
      return Scaffold(appBar: AppBar(title: const Text('Scorecard')), body: const Center(child: Text('No innings yet.')));
    }
    return DefaultTabController(
      length: c.innings.length,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Scorecard'),
          bottom: TabBar(tabs: [for (final i in c.innings) Tab(key: Key('inningsTab-${i.number}'), text: '${i.battingTeamName} ${i.runs}/${i.wickets}')]),
        ),
        body: Column(children: [
          if (c.resultSummary != null)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              color: Theme.of(context).colorScheme.secondaryContainer,
              child: Text(c.resultSummary!, key: const Key('scorecardResult'), style: const TextStyle(fontWeight: FontWeight.w700)),
            ),
          ErrorBanner(_error),
          Expanded(
            child: TabBarView(children: [for (final i in c.innings) RefreshIndicator(onRefresh: _load, child: _InningsCard(innings: i))]),
          ),
        ]),
      ),
    );
  }
}

class _InningsCard extends StatelessWidget {
  final ScorecardInnings innings;
  const _InningsCard({required this.innings});

  @override
  Widget build(BuildContext context) {
    final i = innings;
    final text = Theme.of(context).textTheme;
    const bold = TextStyle(fontWeight: FontWeight.w600);
    TableRow row(List<String> cells, {TextStyle? style, LocalKey? key}) => TableRow(
          key: key,
          children: [
            for (var k = 0; k < cells.length; k++)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 4, horizontal: 2),
                child: Text(cells[k], textAlign: k == 0 ? TextAlign.left : TextAlign.right, style: style),
              ),
          ],
        );
    const numCols = {1: IntrinsicColumnWidth(), 2: IntrinsicColumnWidth(), 3: IntrinsicColumnWidth(), 4: IntrinsicColumnWidth(), 5: IntrinsicColumnWidth()};
    return ListView(
      key: Key('innings-${i.number}'),
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 32),
      children: [
        Text(
          '${i.battingTeamName} ${i.runs}/${i.wickets} (${i.overs} ov)',
          style: text.titleLarge,
        ),
        Text(
          [
            'RR ${_num(i.runRate)}',
            if (i.target != null) 'Target ${i.target}',
            if (i.status == 'COMPLETED' && i.endReason != null) inningsEndLabels[i.endReason] ?? i.endReason!,
            if (i.status == 'IN_PROGRESS') 'in progress',
          ].join(' · '),
          style: text.bodySmall,
        ),
        const SectionHeader('Batting'),
        Table(
          key: Key('battingTable-${i.number}'),
          columnWidths: {0: const FlexColumnWidth(), ...numCols},
          children: [
            row(['Batter', 'R', 'B', '4s', '6s', 'SR'], style: bold),
            for (final b in i.batting)
              TableRow(key: ValueKey('batting-${b.playerId}'), children: [
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(b.name, style: b.out ? null : bold),
                    Text(b.dismissal, style: text.bodySmall),
                  ]),
                ),
                for (final v in ['${b.runs}', '${b.balls}', '${b.fours}', '${b.sixes}', _num(b.strikeRate, 1)])
                  Padding(padding: const EdgeInsets.symmetric(vertical: 4, horizontal: 4), child: Text(v, textAlign: TextAlign.right)),
              ]),
          ],
        ),
        const Divider(),
        Text('Extras: ${i.extras.text}', key: Key('extras-${i.number}')),
        Text('Total: ${i.runs}/${i.wickets} (${i.overs} ov)', style: bold),
        if (i.didNotBat.isNotEmpty) Text('Did not bat: ${i.didNotBat.map((p) => p.name).join(', ')}', key: Key('didNotBat-${i.number}')),
        if (i.fallOfWickets.isNotEmpty) ...[
          const SectionHeader('Fall of wickets'),
          Text(i.fallOfWickets.map((f) => f.text).join(', '), key: Key('fow-${i.number}')),
        ],
        const SectionHeader('Bowling'),
        Table(
          key: Key('bowlingTable-${i.number}'),
          columnWidths: {0: const FlexColumnWidth(), ...numCols, 6: const IntrinsicColumnWidth(), 7: const IntrinsicColumnWidth()},
          children: [
            row(['Bowler', 'O', 'M', 'R', 'W', 'Econ', 'Wd', 'Nb'], style: bold),
            for (final b in i.bowling)
              row([b.name, b.overs, '${b.maidens}', '${b.runs}', '${b.wickets}', _num(b.economy), '${b.wides}', '${b.noBalls}'], key: ValueKey('bowling-${b.playerId}')),
          ],
        ),
        const SectionHeader('Ball by ball'),
        if (i.balls.isEmpty) const Text('No balls yet'),
        for (final b in i.balls)
          ListTile(
            key: Key('ballRow-${b.id}'),
            dense: true,
            contentPadding: EdgeInsets.zero,
            leading: BallChip(b),
            title: Text('${b.position}  ${b.bowlerName ?? ''}${b.bowlerName != null ? ' to ' : ''}${b.strikerName ?? ''}'),
            trailing: b.corrected ? const Text('corrected', style: TextStyle(color: Colors.orange, fontWeight: FontWeight.w600)) : null,
          ),
        if (i.corrections.isNotEmpty) ...[
          const SectionHeader('Corrections'),
          for (final c in i.corrections)
            ListTile(
              key: Key('correction-${c.seq}-${c.at?.millisecondsSinceEpoch}'),
              dense: true,
              contentPadding: EdgeInsets.zero,
              leading: Icon(c.action == 'UNDO' ? Icons.undo : Icons.edit_note),
              title: Text('${c.action == 'UNDO' ? 'Undone' : 'Corrected'}: ball #${c.seq}${c.reason != null && c.reason!.isNotEmpty ? ' (${c.reason})' : ''}'),
              subtitle: Text('${c.by}${c.at != null ? ' · ${DateFormat('d MMM, h:mm a').format(c.at!)}' : ''}'),
            ),
        ],
      ],
    );
  }
}
