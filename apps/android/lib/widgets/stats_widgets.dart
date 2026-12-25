import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../api/stats_models.dart';
import '../api/stats_repository.dart';
import 'common.dart';

/// Season filter options: all time, this year and last year.
List<int?> seasonOptions([DateTime? now]) {
  final year = (now ?? DateTime.now()).year;
  return [null, year, year - 1];
}

/// Chips to pick a season ("All", this year, last year).
class SeasonChips extends StatelessWidget {
  final int? selected;
  final ValueChanged<int?> onSelected;
  const SeasonChips({super.key, required this.selected, required this.onSelected});

  @override
  Widget build(BuildContext context) {
    return Wrap(spacing: 6, children: [
      for (final s in seasonOptions())
        ChoiceChip(
          key: Key('season-${s ?? 'all'}'),
          label: Text(s == null ? 'All' : '$s'),
          selected: selected == s,
          onSelected: (_) => onSelected(s),
        ),
    ]);
  }
}

/// A compact grid of labelled figures.
class StatGrid extends StatelessWidget {
  final List<(String, String)> items;
  const StatGrid(this.items, {super.key});

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (final (label, value) in items)
          SizedBox(
            width: 76,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(value, key: Key('stat-$label'), style: text.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
              Text(label, style: text.bodySmall),
            ]),
          ),
      ],
    );
  }
}

/// A titled card of figures.
class StatCard extends StatelessWidget {
  final String title;
  final List<(String, String)> items;
  final Widget? footer;
  const StatCard({super.key, required this.title, required this.items, this.footer});

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, style: Theme.of(context).textTheme.titleSmall),
          const SizedBox(height: 8),
          StatGrid(items),
          if (footer != null) ...[const SizedBox(height: 8), footer!],
        ]),
      ),
    );
  }
}

Color outcomeColor(String outcome) {
  switch (outcome) {
    case 'W':
      return Brand.ok;
    case 'L':
      return Brand.accent;
    default:
      return Brand.muted;
  }
}

/// A W / L / T / NR badge.
class OutcomeBadge extends StatelessWidget {
  final String outcome;
  const OutcomeBadge(this.outcome, {super.key});

  @override
  Widget build(BuildContext context) {
    final color = outcomeColor(outcome);
    return Container(
      width: 32,
      height: 28,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: color.withValues(alpha: 0.15), border: Border.all(color: color), borderRadius: BorderRadius.circular(8)),
      child: Text(outcome, style: TextStyle(color: color, fontWeight: FontWeight.w700, fontSize: 12)),
    );
  }
}

/// A leaderboard row; tapping opens the player's profile.
class LeaderboardTile extends StatelessWidget {
  final LeaderboardEntry entry;
  final String category;
  final bool showVillage;
  const LeaderboardTile({super.key, required this.entry, required this.category, this.showVillage = true});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return ListTile(
      key: Key('leader-${entry.playerId}'),
      contentPadding: const EdgeInsets.symmetric(horizontal: 8),
      leading: CircleAvatar(
        radius: 16,
        backgroundColor: entry.rank <= 3 ? scheme.primaryContainer : scheme.surfaceContainerHighest,
        child: Text('${entry.rank}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
      ),
      title: Text(entry.displayName),
      subtitle: Text([if (showVillage && entry.villageName.isNotEmpty) entry.villageName, entry.detailText(category)].join(' · ')),
      trailing: Text(entry.valueText(category), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
      onTap: () => context.push('/players/${entry.playerId}'),
    );
  }
}

/// "Top batters" / "Top bowlers" lists.
class LeadersCard extends StatelessWidget {
  final String title;
  final String category;
  final List<LeaderboardEntry> entries;
  final bool showVillage;
  const LeadersCard({super.key, required this.title, required this.category, required this.entries, this.showVillage = true});

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: Text(title, style: Theme.of(context).textTheme.titleSmall)),
          if (entries.isEmpty) const Padding(padding: EdgeInsets.fromLTRB(12, 8, 12, 4), child: Text('No figures yet.')),
          for (final e in entries) LeaderboardTile(entry: e, category: category, showVillage: showVillage),
        ]),
      ),
    );
  }
}

/// Loads data once (and again on [reload]); shows a spinner, an error with retry, or [builder].
abstract class _StatsLoaderState<W extends StatefulWidget, T> extends State<W> {
  T? data;
  String? error;
  bool loading = true;

  Future<T> fetch(StatsRepository repo);

  @override
  void initState() {
    super.initState();
    _fetch();
  }

  Future<void> reload() {
    setState(() {
      loading = true;
      error = null;
    });
    return _fetch();
  }

  Future<void> _fetch() async {
    try {
      final d = await fetch(context.read<StatsRepository>());
      if (mounted) setState(() => data = d);
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Widget status() {
    if (error != null) {
      return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        ErrorBanner('Statistics could not be loaded. $error'),
        TextButton.icon(key: const Key('statsRetry'), onPressed: reload, icon: const Icon(Icons.refresh), label: const Text('Try again')),
      ]);
    }
    return const Padding(padding: EdgeInsets.all(8), child: LinearProgressIndicator());
  }
}

/// Player profile statistics: season filter, batting / bowling / fielding cards, best figures and match history.
class PlayerStatsSection extends StatefulWidget {
  final String playerId;
  const PlayerStatsSection({super.key, required this.playerId});

  @override
  State<PlayerStatsSection> createState() => _PlayerStatsSectionState();
}

class _PlayerStatsSectionState extends _StatsLoaderState<PlayerStatsSection, PlayerStats> {
  int? _season;

  @override
  Future<PlayerStats> fetch(StatsRepository repo) => repo.player(widget.playerId, season: _season);

  @override
  Widget build(BuildContext context) {
    final s = data;
    return Column(key: const Key('playerStats'), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      SectionHeader('Statistics${s != null ? ' · ${s.matches} match${s.matches == 1 ? '' : 'es'}' : ''}'),
      SeasonChips(
        selected: _season,
        onSelected: (v) {
          if (v == _season) return;
          setState(() => _season = v);
          reload();
        },
      ),
      if (s == null || loading || error != null) status(),
      if (s != null && error == null) ..._figures(s),
    ]);
  }

  List<Widget> _figures(PlayerStats s) {
    final b = s.batting;
    final w = s.bowling;
    final f = s.fielding;
    if (s.matches == 0) {
      return [
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Text(_season == null ? 'No completed matches yet. Figures appear once a match is finished.' : 'No completed matches in $_season.'),
        ),
      ];
    }
    return [
      StatCard(
        key: const Key('battingStats'),
        title: 'Batting',
        items: [
          ('Innings', '${b.innings}'),
          ('Runs', '${b.runs}'),
          ('Balls', '${b.balls}'),
          ('Not outs', '${b.notOuts}'),
          ('Average', formatRate(b.average)),
          ('Strike rate', formatRate(b.strikeRate)),
          ('4s', '${b.fours}'),
          ('6s', '${b.sixes}'),
          ('50s', '${b.fifties}'),
          ('100s', '${b.hundreds}'),
        ],
        footer: s.bestBatting == null ? null : _best('Best batting', s.bestBatting!.text, s.bestBatting!.matchId, 'bestBatting'),
      ),
      StatCard(
        key: const Key('bowlingStats'),
        title: 'Bowling',
        items: [
          ('Innings', '${w.innings}'),
          ('Overs', w.overs),
          ('Wickets', '${w.wickets}'),
          ('Runs given', '${w.runs}'),
          ('Maidens', '${w.maidens}'),
          ('Bowl avg', formatRate(w.average)),
          ('Economy', formatRate(w.economy)),
          ('Bowl SR', formatRate(w.strikeRate, places: 1)),
        ],
        footer: s.bestBowling == null ? null : _best('Best bowling', s.bestBowling!.text, s.bestBowling!.matchId, 'bestBowling'),
      ),
      StatCard(
        key: const Key('fieldingStats'),
        title: 'Fielding',
        items: [('Catches', '${f.catches}'), ('Run outs', '${f.runOuts}'), ('Stumpings', '${f.stumpings}')],
      ),
      SectionHeader('Match history (${s.history.length})'),
      for (final h in s.history) _historyTile(h),
    ];
  }

  Widget _best(String label, String text, String matchId, String key) => InkWell(
        key: Key(key),
        onTap: () => context.push('/matches/$matchId'),
        child: Text('$label: $text', style: const TextStyle(fontWeight: FontWeight.w600)),
      );

  Widget _historyTile(PlayerMatchPerformance h) {
    final parts = [
      'Bat ${h.battingText}',
      if (h.bowled) 'Bowl ${h.bowlingText}',
      if (h.catches > 0) '${h.catches} ct',
      if (h.runOuts > 0) '${h.runOuts} ro',
      if (h.stumpings > 0) '${h.stumpings} st',
    ];
    return Card(
      key: Key('history-${h.matchId}'),
      child: ListTile(
        leading: OutcomeBadge(h.outcome),
        title: Text('${h.teamName} v ${h.opponentName}'),
        subtitle: Text([formatDate(h.scheduledAt), parts.join(' · '), if (h.result != null) h.result!].where((e) => e.isNotEmpty).join('\n')),
        isThreeLine: true,
        onTap: () => context.push('/matches/${h.matchId}'),
      ),
    );
  }
}

/// Team record, highest/lowest totals and leading players.
class TeamStatsSection extends StatefulWidget {
  final String teamId;
  const TeamStatsSection({super.key, required this.teamId});

  @override
  State<TeamStatsSection> createState() => _TeamStatsSectionState();
}

class _TeamStatsSectionState extends _StatsLoaderState<TeamStatsSection, TeamStats> {
  @override
  Future<TeamStats> fetch(StatsRepository repo) => repo.team(widget.teamId);

  @override
  Widget build(BuildContext context) {
    final s = data;
    return Column(key: const Key('teamStats'), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionHeader('Record'),
      if (s == null || error != null) status() else if (s.played == 0) const Text('No completed matches yet.') else ..._record(s),
    ]);
  }

  List<Widget> _record(TeamStats s) => [
        StatCard(
          key: const Key('teamRecord'),
          title: 'Results',
          items: [
            ('Played', '${s.played}'),
            ('Won', '${s.won}'),
            ('Lost', '${s.lost}'),
            ('Tied', '${s.tied}'),
            ('No result', '${s.noResult}'),
            ('Win %', formatRate(s.winPercent, places: 1)),
          ],
          footer: s.form.isEmpty
              ? null
              : Row(key: const Key('teamForm'), children: [
                  const Text('Form  ', style: TextStyle(fontWeight: FontWeight.w600)),
                  for (final o in s.form) Padding(padding: const EdgeInsets.only(right: 4), child: OutcomeBadge(o)),
                ]),
        ),
        Card(
          child: Column(children: [
            ListTile(
              key: const Key('highestTotal'),
              leading: const Icon(Icons.trending_up),
              title: const Text('Highest total'),
              subtitle: Text(s.highestTotal?.text ?? '–'),
              onTap: s.highestTotal == null ? null : () => context.push('/matches/${s.highestTotal!.matchId}'),
            ),
            ListTile(
              key: const Key('lowestTotal'),
              leading: const Icon(Icons.trending_down),
              title: const Text('Lowest total'),
              subtitle: Text(s.lowestTotal?.text ?? '–'),
              onTap: s.lowestTotal == null ? null : () => context.push('/matches/${s.lowestTotal!.matchId}'),
            ),
          ]),
        ),
        LeadersCard(title: 'Top batters', category: 'runs', entries: s.topBatters, showVillage: false),
        LeadersCard(title: 'Top bowlers', category: 'wickets', entries: s.topBowlers, showVillage: false),
      ];
}

/// Village totals, inter-village record and leading players.
class VillageStatsSection extends StatefulWidget {
  final String villageId;
  final String villageName;
  const VillageStatsSection({super.key, required this.villageId, required this.villageName});

  @override
  State<VillageStatsSection> createState() => _VillageStatsSectionState();
}

class _VillageStatsSectionState extends _StatsLoaderState<VillageStatsSection, VillageStats> {
  @override
  Future<VillageStats> fetch(StatsRepository repo) => repo.village(widget.villageId);

  @override
  Widget build(BuildContext context) {
    final s = data;
    return Column(key: const Key('villageStats'), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      SectionHeader(
        'Statistics',
        action: TextButton.icon(
          key: const Key('villageLeaderboardsButton'),
          icon: const Icon(Icons.leaderboard),
          label: const Text('Leaderboards'),
          onPressed: () => context.push(Uri(path: '/leaderboards', queryParameters: {'villageId': widget.villageId, 'villageName': widget.villageName}).toString()),
        ),
      ),
      if (s == null || error != null)
        status()
      else ...[
        StatCard(
          key: const Key('villageRecord'),
          title: 'Matches',
          items: [
            ('Matches', '${s.matches}'),
            ('In village', '${s.villageMatches}'),
            ('Inter-village', '${s.interPlayed}'),
            ('Won', '${s.interWon}'),
            ('Lost', '${s.interLost}'),
            ('Tied / NR', '${s.interTiedOrNoResult}'),
          ],
          footer: Text('Won and lost count inter-village matches. ${s.teams} team${s.teams == 1 ? '' : 's'}, ${s.players} player${s.players == 1 ? '' : 's'}.'),
        ),
        LeadersCard(title: 'Top batters', category: 'runs', entries: s.topBatters, showVillage: false),
        LeadersCard(title: 'Top bowlers', category: 'wickets', entries: s.topBowlers, showVillage: false),
      ],
    ]);
  }
}
