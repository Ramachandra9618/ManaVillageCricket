import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../api/match_models.dart';
import '../api/match_repositories.dart';
import '../api/models.dart';
import '../api/repositories.dart';
import '../api/scoring_models.dart';
import '../api/live_service.dart';
import '../api/scoring_repository.dart';
import '../state/live_refresher.dart';
import '../widgets/common.dart';
import '../widgets/match_share.dart';
import '../widgets/match_widgets.dart';
import '../widgets/score_widgets.dart';
import 'match_edit_sheets.dart';

/// A match: status, teams and invitation, squads, scorers, toss, officials and rules.
/// The actions shown follow `viewer` (respond, pick squads, assign scorers, toss, start, status changes);
/// the server enforces every rule.
///
/// Kept up to date by live updates (refetching the details and score on each one), with polling as a fallback.
class MatchDetailsScreen extends StatefulWidget {
  final String matchId;
  const MatchDetailsScreen({super.key, required this.matchId});

  @override
  State<MatchDetailsScreen> createState() => _MatchDetailsScreenState();
}

class _MatchDetailsScreenState extends State<MatchDetailsScreen> {
  MatchDetail? _match;
  String? _error;
  bool _busy = false;
  ScoreState? _score;
  String? _scoreError;
  late final LiveUpdates _live = liveUpdatesOf(context);
  late final LiveRefresher _refresher;

  MatchRepository get _repo => context.read<MatchRepository>();

  /// Statuses in which the score is polled (every 10 s offline, 30 s while live updates are connected).
  static const _inPlay = ['LIVE', 'INNINGS_BREAK'];

  @override
  void initState() {
    super.initState();
    _refresher = LiveRefresher(
      live: _live,
      matchId: widget.matchId,
      shouldPoll: () => _inPlay.contains(_match?.status),
      // A live update may be any change (toss, squads, status, a ball): reload everything. A poll only needs the score.
      refresh: (cause) => cause == RefreshCause.poll ? _loadScore() : _load(),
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
      final m = await _repo.get(widget.matchId);
      if (mounted) {
        setState(() {
          _match = m;
          _error = null;
        });
        await _loadScore();
      }
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    }
  }

  static const _scoreStatuses = ['LIVE', 'INNINGS_BREAK', 'INTERRUPTED', 'COMPLETED'];

  /// Loads the score when the match has one.
  Future<void> _loadScore() async {
    final m = _match;
    if (m == null || !mounted) return;
    if (!_scoreStatuses.contains(m.status)) return;
    try {
      final s = await context.read<ScoringRepository>().getScore(widget.matchId);
      if (!mounted) return;
      setState(() {
        _score = s;
        _scoreError = null;
      });
      // The match moved on (innings break, result, interruption): refresh the match details too.
      if (s.status != m.status) {
        final fresh = await _repo.get(widget.matchId);
        if (mounted) setState(() => _match = fresh);
      }
    } catch (e) {
      if (mounted) setState(() => _scoreError = errorText(e));
    }
  }

  Future<void> _share(MatchDetail m, String link) async {
    try {
      await shareText(matchShareText(m, _score, link));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Could not open sharing: ${errorText(e)}')));
    }
  }

  Future<void> _copyLink(String link) async {
    await Clipboard.setData(ClipboardData(text: link));
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Link copied')));
  }

  Future<void> _openScoring() async {
    await context.push('/matches/${widget.matchId}/score');
    if (mounted) await _load();
  }

  Future<void> _act(Future<MatchDetail> Function() fn, String done) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final m = await fn();
      if (!mounted) return;
      setState(() => _match = m);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(done)));
      unawaited(_loadScore());
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = errorText(e));
      // The match may have moved on (e.g. invitation expired): refresh what is shown.
      if (e is MatchLockedException || e is InvitationClosedException || e is MatchNotReadyException) unawaited(_refreshQuietly());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _refreshQuietly() async {
    try {
      final m = await _repo.get(widget.matchId);
      if (mounted) setState(() => _match = m);
    } catch (_) {}
  }

  Future<void> _decline() async {
    final reason = await askText(
      context,
      title: 'Decline the invitation?',
      label: 'Reason',
      confirm: 'Decline',
      message: 'The organiser will see your reason and can invite another team.',
    );
    if (reason == null || !mounted) return;
    await _act(() => _repo.respond(widget.matchId, accept: false, note: reason), 'Invitation declined');
  }

  Future<void> _statusAction(String action) async {
    const labels = {'CANCEL': 'Cancel match', 'ABANDON': 'Abandon match', 'INTERRUPT': 'Interrupt match', 'RESUME': 'Resume match'};
    const done = {'CANCEL': 'Match cancelled', 'ABANDON': 'Match abandoned', 'INTERRUPT': 'Match interrupted', 'RESUME': 'Match resumed'};
    String? reason;
    if (action == 'RESUME') {
      final ok = await confirmDialog(context, title: 'Resume the match?', message: 'The match goes back to live.', confirm: 'Resume');
      if (!ok) return;
    } else {
      reason = await askText(context, title: '${labels[action]}?', label: 'Reason', confirm: labels[action]!, message: 'Everyone involved is notified with this reason.');
      if (reason == null) return;
    }
    if (!mounted) return;
    await _act(() => _repo.changeStatus(widget.matchId, action, reason: reason), done[action]!);
  }

  Future<void> _toss(MatchDetail m) async {
    final result = await showDialog<(String, String)>(context: context, builder: (_) => _TossDialog(match: m));
    if (result == null || !mounted) return;
    await _act(() => _repo.toss(widget.matchId, wonBy: result.$1, decision: result.$2), 'Toss recorded');
  }

  Future<void> _start() async {
    final ok = await confirmDialog(context, title: 'Start the match?', message: 'The match goes live. Scoring opens for the assigned scorers.', confirm: 'Start');
    if (!ok || !mounted) return;
    await _act(() => _repo.start(widget.matchId), 'Match started');
  }

  Future<void> _assignScorer(MatchTeamDetail side) async {
    final picked = await showModalBottomSheet<PersonRef>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _ScorerSheet(repo: _repo, matchId: widget.matchId, side: side),
    );
    if (picked == null || !mounted) return;
    await _act(() => _repo.assignScorer(widget.matchId, side.side, picked.id), '${picked.displayName} will score for ${side.teamName}');
  }

  Future<void> _pickSquad(String side) async {
    final changed = await context.push<bool>('/matches/${widget.matchId}/squad/$side');
    if (changed == true && mounted) await _load();
  }

  Future<void> _inviteAnother(MatchDetail m) async {
    final team = await showModalBottomSheet<TeamSummary>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => TeamSearchSheet(teams: context.read<TeamRepository>(), excludeIds: {m.side('A').teamId, m.side('B').teamId}),
    );
    if (team == null || !mounted) return;
    await _act(() => _repo.changeOpponent(widget.matchId, team.id), team.villageId == m.side('A').villageId ? 'Match scheduled with ${team.name}' : 'Invitation sent to ${team.name}');
  }

  Future<void> _edit(MatchDetail m) async {
    final changes = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => EditMatchSheet(match: m),
    );
    if (changes == null || changes.isEmpty || !mounted) return;
    await _act(() => _repo.update(widget.matchId, changes), 'Match updated');
  }

  Future<void> _officials(MatchDetail m) async {
    final officials = await showDialog<List<Map<String, dynamic>>>(context: context, builder: (_) => OfficialsDialog(match: m));
    if (officials == null || !mounted) return;
    await _act(() => _repo.setOfficials(widget.matchId, officials), 'Officials saved');
  }

  @override
  Widget build(BuildContext context) {
    final m = _match;
    if (m == null) {
      return Scaffold(appBar: AppBar(title: const Text('Match')), body: Center(child: _error != null ? Padding(padding: const EdgeInsets.all(16), child: ErrorBanner(_error)) : const CircularProgressIndicator()));
    }
    final v = m.viewer;
    final text = Theme.of(context).textTheme;
    final a = m.side('A');
    final b = m.side('B');
    final link = matchShareLink(m);
    return Scaffold(
      appBar: AppBar(
        title: Text(m.title.isNotEmpty ? m.title : '${a.teamName} vs ${b.teamName}'),
        actions: [
          if (link != null) ...[
            IconButton(key: const Key('copyMatchLink'), tooltip: 'Copy link', icon: const Icon(Icons.link), onPressed: () => _copyLink(link)),
            IconButton(key: const Key('shareMatch'), tooltip: 'Share', icon: const Icon(Icons.share), onPressed: () => _share(m, link)),
          ],
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
          children: [
            Row(children: [
              MatchStatusChip(m.status, key: const Key('matchStatus')),
              const SizedBox(width: 6),
              StatusChip(m.isInterVillage ? 'Inter-village' : 'Same village'),
              if (m.visibility == 'PRIVATE') ...[const SizedBox(width: 6), const StatusChip('Private')],
              if ([..._inPlay, 'INTERRUPTED'].contains(m.status)) ...[const Spacer(), LiveIndicator(connection: _live.connection)],
            ]),
            if (m.statusReason != null && m.statusReason!.isNotEmpty) Text('Reason: ${m.statusReason}'),
            const SizedBox(height: 8),
            Text('${a.teamName}  vs  ${b.teamName}', style: text.titleLarge),
            Text('${formatMatchTime(m.scheduledAt)} · ${m.venue}'),
            Text('${m.overs} overs · ${m.ballsPerOver} balls per over · ${m.playersPerSide} players per side · up to ${m.maxGuestsPerTeam} guest${m.maxGuestsPerTeam == 1 ? '' : 's'}'),
            Text('Organiser: ${m.organizer.displayName}', style: text.bodySmall),
            if (m.description != null && m.description!.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(m.description!)),
            if (m.isInterVillage) _invitation(b),
            ErrorBanner(_error),
            if (v?.canRespond == true) _respond(b),
            if (v?.canControl == true && m.isInterVillage && m.status == 'DRAFT' && ['DECLINED', 'EXPIRED'].contains(b.invitation.status)) _reinvite(m, b),
            if (_scoreStatuses.contains(m.status)) _scoreSection(m),
            if (m.toss != null) _tossResult(m),
            if (v?.canControl == true) _control(m),
            for (final side in m.teams) _sideCard(m, side),
            if (m.officials.isNotEmpty || (v?.canControl == true && !_closed(m))) ...[
              SectionHeader(
                'Officials',
                action: v?.canControl == true && !_closed(m)
                    ? TextButton.icon(
                        key: const Key('editOfficials'),
                        icon: const Icon(Icons.sports),
                        label: const Text('Umpires'),
                        onPressed: _busy ? null : () => _officials(m),
                      )
                    : null,
              ),
              if (m.officials.isEmpty) const Text('No umpires or referee recorded.'),
              ...m.officials.map((o) => Text('${officialRoleLabels[o.role] ?? o.role}: ${o.displayName}')),
            ],
            const SectionHeader('Rules'),
            Card(
              key: const Key('rulesSummary'),
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: m.rules.summary.map((r) => Text('• $r')).toList()),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _scoreSection(MatchDetail m) {
    final s = _score;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SizedBox(height: 8),
      if (s == null && _scoreError == null) const Center(child: Padding(padding: EdgeInsets.all(12), child: CircularProgressIndicator())),
      if (_scoreError != null) ErrorBanner(_scoreError, key: const Key('scoreError')),
      if (s != null) Scoreboard(score: s, teamName: (side) => m.side(side).teamName),
      if (s != null && s.canScore)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: FilledButton.icon(
            key: const Key('scoreMatch'),
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
            icon: const Icon(Icons.scoreboard),
            label: const Text('Score this match', style: TextStyle(fontSize: 18)),
            onPressed: _busy ? null : _openScoring,
          ),
        ),
      if (s != null && s.innings.isNotEmpty)
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            key: const Key('openScorecard'),
            icon: const Icon(Icons.table_chart_outlined),
            label: const Text('Scorecard'),
            onPressed: () => context.push('/matches/${widget.matchId}/scorecard'),
          ),
        ),
    ]);
  }

  Widget _invitation(MatchTeamDetail b) {
    final inv = b.invitation;
    final label = invitationStatusLabels[inv.status] ?? inv.status;
    final details = [
      if (inv.status == 'PENDING' && inv.expiresAt != null) 'answer by ${formatMatchTime(inv.expiresAt)}',
      if (inv.note != null && inv.note!.isNotEmpty) 'note: "${inv.note}"',
    ];
    return InfoBanner(
      '${b.teamName}: $label${details.isEmpty ? '' : ' (${details.join('; ')})'}',
      key: const Key('invitationState'),
      warning: inv.status != 'ACCEPTED',
    );
  }

  bool _closed(MatchDetail m) => ['COMPLETED', 'ABANDONED', 'CANCELLED'].contains(m.status);

  Widget _reinvite(MatchDetail m, MatchTeamDetail b) => Card(
        key: const Key('reinviteCard'),
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(b.invitation.status == 'EXPIRED' ? '${b.teamName} did not answer in time.' : '${b.teamName} declined the invitation.'),
            const Text('Invite another team, or cancel the match.'),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(
                child: FilledButton(
                  key: const Key('inviteAnotherTeam'),
                  style: FilledButton.styleFrom(minimumSize: const Size(0, 44)),
                  onPressed: _busy ? null : () => _inviteAnother(m),
                  child: const Text('Invite another team'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton(
                  key: const Key('reinviteCancel'),
                  onPressed: _busy ? null : () => _statusAction('CANCEL'),
                  child: const Text('Cancel match'),
                ),
              ),
            ]),
          ]),
        ),
      );

  Widget _respond(MatchTeamDetail b) {
    final accepted = b.invitation.status == 'ACCEPTED';
    return Card(
      key: const Key('respondCard'),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(accepted ? 'Your team has accepted. You can still withdraw before the toss.' : 'Your team ${b.teamName} is invited to this match.'),
          const SizedBox(height: 8),
          Row(children: [
            if (!accepted)
              Expanded(
                child: FilledButton(
                  key: const Key('acceptButton'),
                  onPressed: _busy ? null : () => _act(() => _repo.respond(widget.matchId, accept: true), 'Invitation accepted'),
                  child: const Text('Accept'),
                ),
              ),
            if (!accepted) const SizedBox(width: 8),
            Expanded(
              child: OutlinedButton(
                key: const Key('declineButton'),
                onPressed: _busy ? null : _decline,
                child: Text(accepted ? 'Withdraw' : 'Decline'),
              ),
            ),
          ]),
        ]),
      ),
    );
  }

  Widget _tossResult(MatchDetail m) {
    final t = m.toss!;
    final batting = m.side(t.battingFirst ?? (t.decision == 'BAT' ? t.wonBy : (t.wonBy == 'A' ? 'B' : 'A'))).teamName;
    return Card(
      key: const Key('tossResult'),
      child: ListTile(
        leading: const Icon(Icons.monetization_on_outlined),
        title: Text('${m.side(t.wonBy).teamName} won the toss and chose to ${t.decision == 'BAT' ? 'bat' : 'bowl'}'),
        subtitle: Text('$batting bat first'),
      ),
    );
  }

  Widget _control(MatchDetail m) {
    final r = m.readiness;
    final s = m.status;
    final preStart = ['DRAFT', 'SCHEDULED', 'TOSS_COMPLETED'].contains(s);
    final tossProblems = r.problems.where((p) => p.stage == 'TOSS').toList();
    final startProblems = r.problems.where((p) => p.stage == 'START').toList();
    Widget problem(ReadinessProblem p) => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(Icons.radio_button_unchecked, size: 18, color: Theme.of(context).colorScheme.error),
          const SizedBox(width: 6),
          Expanded(child: Text(p.message)),
        ]);
    return Card(
      key: const Key('controlCard'),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(child: Text('Match control', style: Theme.of(context).textTheme.titleMedium)),
            if (['DRAFT', 'SCHEDULED'].contains(s))
              TextButton.icon(key: const Key('editMatch'), icon: const Icon(Icons.edit), label: const Text('Edit match'), onPressed: _busy ? null : () => _edit(m)),
          ]),
          if (preStart) ...[
            const SizedBox(height: 8),
            if (r.problems.isEmpty)
              const Row(key: Key('readyAll'), children: [Icon(Icons.check_circle, color: Colors.green, size: 18), SizedBox(width: 6), Text('Everything is ready')])
            else
              Column(key: const Key('readinessList'), crossAxisAlignment: CrossAxisAlignment.start, children: [
                if (tossProblems.isNotEmpty) const Text('Before the toss:', style: TextStyle(fontWeight: FontWeight.w600)),
                ...tossProblems.map(problem),
                if (startProblems.isNotEmpty) const Text('Before the start:', style: TextStyle(fontWeight: FontWeight.w600)),
                ...startProblems.map(problem),
              ]),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(
                child: OutlinedButton.icon(
                  key: const Key('tossButton'),
                  icon: const Icon(Icons.monetization_on_outlined),
                  label: Text(m.toss == null ? 'Record toss' : 'Correct toss'),
                  onPressed: _busy || !r.canToss ? null : () => _toss(m),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: FilledButton.icon(
                  key: const Key('startButton'),
                  style: FilledButton.styleFrom(minimumSize: const Size(0, 44)),
                  icon: const Icon(Icons.play_arrow),
                  label: const Text('Start match'),
                  onPressed: _busy || !r.canStart ? null : _start,
                ),
              ),
            ]),
          ],
          const SizedBox(height: 4),
          Wrap(spacing: 8, children: [
            if (preStart) TextButton(key: const Key('cancelMatch'), onPressed: _busy ? null : () => _statusAction('CANCEL'), child: const Text('Cancel match')),
            if (['TOSS_COMPLETED', 'LIVE', 'INTERRUPTED'].contains(s))
              TextButton(key: const Key('abandonMatch'), onPressed: _busy ? null : () => _statusAction('ABANDON'), child: const Text('Abandon')),
            if (s == 'LIVE') TextButton(key: const Key('interruptMatch'), onPressed: _busy ? null : () => _statusAction('INTERRUPT'), child: const Text('Interrupt (rain, light…)')),
            if (s == 'INTERRUPTED') FilledButton.tonal(key: const Key('resumeMatch'), onPressed: _busy ? null : () => _statusAction('RESUME'), child: const Text('Resume')),
          ]),
        ]),
      ),
    );
  }

  Widget _sideCard(MatchDetail m, MatchTeamDetail side) {
    final text = Theme.of(context).textTheme;
    final canManage = m.viewer?.canManageSides.contains(side.side) ?? false;
    final squadOpen = ['DRAFT', 'SCHEDULED'].contains(m.status);
    final closed = ['COMPLETED', 'ABANDONED', 'CANCELLED'].contains(m.status);
    Widget entry(MatchSquadEntry e, {bool sub = false}) => ListTile(
          key: Key('squadEntry-${side.side}-${e.playerId}'),
          dense: true,
          contentPadding: EdgeInsets.zero,
          leading: CircleAvatar(radius: 14, child: Text(sub ? 'S' : '${e.battingOrder ?? ''}', style: const TextStyle(fontSize: 12))),
          title: Wrap(crossAxisAlignment: WrapCrossAlignment.center, spacing: 2, children: [
            Text(e.displayName),
            if (e.playerId == side.captainPlayerId) const TagBadge('C', tooltip: 'Captain'),
            if (e.playerId == side.wicketKeeperPlayerId) const TagBadge('WK', tooltip: 'Wicket-keeper'),
            if (e.isGuest) Padding(padding: const EdgeInsets.only(left: 4), child: GuestBadge(villageName: e.guestVillageName)),
          ]),
          subtitle: Text(roleLabel(e.primaryRole)),
          onTap: () => context.push('/players/${e.playerId}'),
        );
    return Card(
      key: Key('side-${side.side}'),
      margin: const EdgeInsets.only(top: 12),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(child: Text(side.teamName, style: text.titleMedium)),
            Text(side.villageName, style: text.bodySmall),
          ]),
          Text('Playing XI: ${side.playing.length}/${m.playersPerSide}', style: text.bodySmall),
          if (side.playing.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 6), child: Text('Squad not picked yet.')),
          ...side.playing.map((e) => entry(e)),
          if (side.substitutes.isNotEmpty) ...[
            Text('Substitutes', style: text.labelLarge),
            ...side.substitutes.map((e) => entry(e, sub: true)),
          ],
          Text('Scorer: ${side.scorer?.displayName ?? 'Not assigned'}', key: Key('scorer-${side.side}')),
          if (canManage && !closed) ...[
            const SizedBox(height: 8),
            Wrap(spacing: 8, runSpacing: 4, children: [
              OutlinedButton.icon(
                key: Key('pickSquad-${side.side}'),
                icon: const Icon(Icons.format_list_numbered),
                label: Text(side.playing.isEmpty ? 'Pick squad' : 'Edit squad'),
                onPressed: _busy || !squadOpen ? null : () => _pickSquad(side.side),
              ),
              OutlinedButton.icon(
                key: Key('assignScorer-${side.side}'),
                icon: const Icon(Icons.edit_note),
                label: Text(side.scorer == null ? 'Assign scorer' : 'Change scorer'),
                onPressed: _busy ? null : () => _assignScorer(side),
              ),
            ]),
            if (!squadOpen) Text('Squads are locked after the toss.', style: text.bodySmall),
          ],
        ]),
      ),
    );
  }
}

/// Who won the toss and what they chose.
class _TossDialog extends StatefulWidget {
  final MatchDetail match;
  const _TossDialog({required this.match});

  @override
  State<_TossDialog> createState() => _TossDialogState();
}

class _TossDialogState extends State<_TossDialog> {
  late String? _wonBy = widget.match.toss?.wonBy;
  late String? _decision = widget.match.toss?.decision;

  @override
  Widget build(BuildContext context) {
    final m = widget.match;
    return AlertDialog(
      title: const Text('Record the toss'),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Who won the toss?'),
        const SizedBox(height: 6),
        Wrap(spacing: 8, children: [
          for (final s in ['A', 'B'])
            ChoiceChip(key: Key('tossWon-$s'), label: Text(m.side(s).teamName), selected: _wonBy == s, onSelected: (_) => setState(() => _wonBy = s)),
        ]),
        const SizedBox(height: 12),
        const Text('They chose to'),
        const SizedBox(height: 6),
        Wrap(spacing: 8, children: [
          ChoiceChip(key: const Key('tossBat'), label: const Text('Bat'), selected: _decision == 'BAT', onSelected: (_) => setState(() => _decision = 'BAT')),
          ChoiceChip(key: const Key('tossBowl'), label: const Text('Bowl'), selected: _decision == 'BOWL', onSelected: (_) => setState(() => _decision = 'BOWL')),
        ]),
        const SizedBox(height: 8),
        Text('Squads lock once the toss is recorded.', style: Theme.of(context).textTheme.bodySmall),
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        TextButton(
          key: const Key('tossSave'),
          onPressed: _wonBy == null || _decision == null ? null : () => Navigator.pop(context, (_wonBy!, _decision!)),
          child: const Text('Save toss'),
        ),
      ],
    );
  }
}

/// Approved members of the side's village, to choose the scorer.
class _ScorerSheet extends StatefulWidget {
  final MatchRepository repo;
  final String matchId;
  final MatchTeamDetail side;
  const _ScorerSheet({required this.repo, required this.matchId, required this.side});

  @override
  State<_ScorerSheet> createState() => _ScorerSheetState();
}

class _ScorerSheetState extends State<_ScorerSheet> {
  final _q = TextEditingController();
  Timer? _debounce;
  List<ScorerCandidate>? _items;
  String? _error;
  int _request = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _q.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final id = ++_request;
    try {
      final list = await widget.repo.scorerCandidates(widget.matchId, widget.side.side, q: _q.text);
      if (mounted && id == _request) {
        setState(() {
          _items = list;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted && id == _request) setState(() => _error = errorText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final items = _items;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.7,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
            child: Text('Scorer for ${widget.side.teamName}', style: Theme.of(context).textTheme.titleLarge),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Text('Anyone with an account can score: a team player, the captain, a village admin, a guest player, or someone else found by their mobile number.'),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: TextField(
              key: const Key('scorerSearch'),
              controller: _q,
              onChanged: (_) {
                _debounce?.cancel();
                _debounce = Timer(const Duration(milliseconds: 350), _load);
              },
              keyboardType: TextInputType.text,
              decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search by name or mobile number'),
            ),
          ),
          if (_error != null) Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: ErrorBanner(_error)),
          Expanded(
            child: items == null
                ? (_error == null ? const Center(child: CircularProgressIndicator()) : const SizedBox.shrink())
                : items.isEmpty
                    ? const Center(child: Text('Nobody found. Try their mobile number.'))
                    : ListView(
                        children: items
                            .map((u) => ListTile(
                                  key: Key('scorerCandidate-${u.id}'),
                                  leading: const Icon(Icons.person_outline),
                                  title: Text(u.displayName),
                                  subtitle: u.label.isEmpty ? null : Text(u.label),
                                  trailing: widget.side.scorer?.id == u.id ? const Icon(Icons.check) : null,
                                  onTap: () => Navigator.pop(context, u),
                                ))
                            .toList(),
                      ),
          ),
        ]),
      ),
    );
  }
}

/// "● Live" while live updates are connected, otherwise "Connecting…" / "Reconnecting…" (polling meanwhile).
class LiveIndicator extends StatelessWidget {
  final ValueListenable<LiveConnection> connection;
  const LiveIndicator({super.key, required this.connection});

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<LiveConnection>(
      valueListenable: connection,
      builder: (context, state, _) {
        final small = Theme.of(context).textTheme.labelMedium;
        switch (state) {
          case LiveConnection.live:
            return Text('● Live', key: const Key('liveIndicator'), style: small?.copyWith(color: Colors.green.shade700, fontWeight: FontWeight.w700));
          case LiveConnection.connecting:
            return Text('Connecting…', key: const Key('liveIndicator'), style: small?.copyWith(color: Theme.of(context).hintColor));
          case LiveConnection.offline:
            return Text('Reconnecting…', key: const Key('liveIndicator'), style: small?.copyWith(color: Colors.orange.shade800));
        }
      },
    );
  }
}
