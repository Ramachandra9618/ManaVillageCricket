import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../api/match_models.dart';
import '../api/match_repositories.dart';
import '../state/session.dart';
import '../widgets/common.dart';
import '../widgets/match_widgets.dart';

/// Search and filters applied to every tab of the matches list.
class MatchFilter {
  /// Text: title, team, village or venue.
  final String q;

  /// SAME_VILLAGE | INTER_VILLAGE, or null for both.
  final String? matchType;
  final DateTimeRange? dates;
  const MatchFilter({this.q = '', this.matchType, this.dates});

  MatchFilter copyWith({String? q, String? Function()? matchType, DateTimeRange? Function()? dates}) =>
      MatchFilter(q: q ?? this.q, matchType: matchType != null ? matchType() : this.matchType, dates: dates != null ? dates() : this.dates);

  bool get isEmpty => q.isEmpty && matchType == null && dates == null;

  @override
  bool operator ==(Object other) => other is MatchFilter && other.q == q && other.matchType == matchType && other.dates == dates;

  @override
  int get hashCode => Object.hash(q, matchType, dates);
}

/// Matches in tabs: Upcoming, Live, Results and (signed in) My matches, searchable by text, type and dates.
/// With [teamId], only that team's matches are listed.
class MatchesScreen extends StatefulWidget {
  final String? teamId;
  final String? teamName;

  /// Open on "My matches" (e.g. from an invitation).
  final bool mine;
  const MatchesScreen({super.key, this.teamId, this.teamName, this.mine = false});

  /// Delay after the last keystroke before searching.
  static const searchDelay = Duration(milliseconds: 400);

  @override
  State<MatchesScreen> createState() => _MatchesScreenState();
}

class _MatchesScreenState extends State<MatchesScreen> {
  final _search = TextEditingController();
  Timer? _debounce;
  MatchFilter _filter = const MatchFilter();

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _onSearchChanged(String text) {
    setState(() {}); // shows or hides the clear button
    _debounce?.cancel();
    _debounce = Timer(MatchesScreen.searchDelay, () {
      if (mounted) setState(() => _filter = _filter.copyWith(q: text.trim()));
    });
  }

  void _clearSearch() {
    _debounce?.cancel();
    _search.clear();
    setState(() => _filter = _filter.copyWith(q: ''));
  }

  Future<void> _pickDates() async {
    final now = DateTime.now();
    final picked = await showDateRangePicker(
      context: context,
      firstDate: DateTime(2020),
      lastDate: DateTime(now.year + 2, 12, 31),
      initialDateRange: _filter.dates,
      helpText: 'Matches between',
    );
    if (picked != null && mounted) setState(() => _filter = _filter.copyWith(dates: () => picked));
  }

  Widget _filters() {
    final f = _filter;
    final dates = f.dates;
    final fmt = DateFormat('d MMM yyyy');
    const types = <(String?, String)>[(null, 'All types'), ('SAME_VILLAGE', 'Same village'), ('INTER_VILLAGE', 'Inter-village')];
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
        child: TextField(
          key: const Key('matchSearch'),
          controller: _search,
          onChanged: _onSearchChanged,
          textInputAction: TextInputAction.search,
          decoration: InputDecoration(
            isDense: true,
            prefixIcon: const Icon(Icons.search),
            hintText: 'Search team, village, venue or title',
            suffixIcon: _search.text.isEmpty
                ? null
                : IconButton(key: const Key('clearSearch'), tooltip: 'Clear', icon: const Icon(Icons.clear), onPressed: _clearSearch),
          ),
        ),
      ),
      SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        child: Row(children: [
          for (final (type, label) in types)
            Padding(
              padding: const EdgeInsets.only(right: 6),
              child: ChoiceChip(
                key: Key('type-${type ?? 'all'}'),
                label: Text(label),
                selected: f.matchType == type,
                onSelected: (_) => setState(() => _filter = f.copyWith(matchType: () => type)),
              ),
            ),
          if (dates == null)
            ActionChip(key: const Key('dateFilter'), avatar: const Icon(Icons.date_range, size: 18), label: const Text('Any date'), onPressed: _pickDates)
          else
            InputChip(
              key: const Key('dateFilter'),
              avatar: const Icon(Icons.date_range, size: 18),
              label: Text('${fmt.format(dates.start)} – ${fmt.format(dates.end)}'),
              onPressed: _pickDates,
              onDeleted: () => setState(() => _filter = f.copyWith(dates: () => null)),
            ),
        ]),
      ),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final signedIn = context.watch<SessionController>().status == SessionStatus.signedIn;
    final teamId = widget.teamId;
    final showMine = signedIn && teamId == null;
    final tabs = <(String, String?, bool)>[
      ('Upcoming', 'UPCOMING', false),
      ('Live', 'LIVE', false),
      ('Results', 'RESULTS', false),
      if (showMine) ('My matches', 'ALL', true),
    ];
    return DefaultTabController(
      length: tabs.length,
      initialIndex: widget.mine && showMine ? tabs.length - 1 : 0,
      child: Scaffold(
        appBar: AppBar(
          title: Text(widget.teamName != null ? 'Matches · ${widget.teamName}' : 'Matches'),
          actions: [
            IconButton(key: const Key('leaderboardsAction'), tooltip: 'Leaderboards', icon: const Icon(Icons.leaderboard), onPressed: () => context.push('/leaderboards')),
          ],
          bottom: TabBar(isScrollable: tabs.length > 3, tabs: [for (final t in tabs) Tab(key: Key('tab-${t.$1}'), text: t.$1)]),
        ),
        floatingActionButton: signedIn
            ? FloatingActionButton.extended(
                key: const Key('createMatchButton'),
                icon: const Icon(Icons.add),
                label: const Text('Create match'),
                onPressed: () => context.push(teamId != null ? '/matches/new?teamId=$teamId' : '/matches/new'),
              )
            : null,
        body: Column(children: [
          _filters(),
          Expanded(child: TabBarView(children: [for (final t in tabs) _MatchList(when: t.$2, mine: t.$3, teamId: teamId, filter: _filter)])),
        ]),
      ),
    );
  }
}

class _MatchList extends StatefulWidget {
  final String? when;
  final bool mine;
  final String? teamId;
  final MatchFilter filter;
  const _MatchList({required this.when, required this.mine, this.teamId, required this.filter});

  @override
  State<_MatchList> createState() => _MatchListState();
}

class _MatchListState extends State<_MatchList> with AutomaticKeepAliveClientMixin {
  final _items = <MatchSummary>[];
  bool _loading = true;
  bool _hasMore = false;
  int _page = 1;
  String? _error;
  int _request = 0;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    _load(reset: true);
  }

  @override
  void didUpdateWidget(covariant _MatchList old) {
    super.didUpdateWidget(old);
    if (old.filter != widget.filter) _load(reset: true);
  }

  Future<void> _load({bool reset = false}) async {
    if (reset) _page = 1;
    final id = ++_request;
    if (mounted) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    final f = widget.filter;
    try {
      final p = await context.read<MatchRepository>().list(
            when: widget.when,
            mine: widget.mine,
            teamId: widget.teamId,
            q: f.q.isEmpty ? null : f.q,
            matchType: f.matchType,
            from: f.dates?.start,
            to: f.dates?.end,
            page: _page,
          );
      if (!mounted || id != _request) return;
      setState(() {
        if (reset) _items.clear();
        _items.addAll(p.items);
        _hasMore = p.hasMore;
        _page = p.page + 1;
      });
    } catch (e) {
      if (mounted && id == _request) setState(() => _error = errorText(e));
    } finally {
      if (mounted && id == _request) setState(() => _loading = false);
    }
  }

  Future<void> _open(MatchSummary m) async {
    await context.push('/matches/${m.id}');
    if (mounted) _load(reset: true);
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final awaiting = _items.where((m) => m.awaitingMyResponse).toList();
    final others = _items.where((m) => !m.awaitingMyResponse).toList();
    return RefreshIndicator(
      onRefresh: () => _load(reset: true),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 88),
        children: [
          ErrorBanner(_error),
          if (!_loading && _items.isEmpty && _error == null)
            Padding(
              padding: const EdgeInsets.all(24),
              child: Text(
                !widget.filter.isEmpty
                    ? 'No matches match your search.'
                    : widget.mine
                        ? 'No matches involving your teams yet.'
                        : 'No matches here yet.',
                textAlign: TextAlign.center,
              ),
            ),
          ...awaiting.map((m) => MatchCard(match: m, onTap: () => _open(m))),
          ...others.map((m) => MatchCard(match: m, onTap: () => _open(m))),
          if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
          if (!_loading && _hasMore) TextButton(onPressed: _load, child: const Text('Load more')),
        ],
      ),
    );
  }
}
