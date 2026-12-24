import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../api/match_models.dart';
import '../api/match_repositories.dart';
import '../api/scoring_models.dart';
import '../api/scoring_repository.dart';
import '../state/live_refresher.dart';
import '../widgets/common.dart';
import '../widgets/match_widgets.dart';
import '../widgets/score_widgets.dart';
import 'scoring_dialogs.dart';

/// Ball-by-ball scoring for the scorer of the batting side.
///
/// The server replays the ball events and returns the new [ScoreState] after every action; this screen only
/// collects what happened on the ball. Positions (openers, a new batter, the bowler of a new over) are chosen
/// when `live.needs` asks for them and sent with the next ball. Every write sends `expectedSeq = live.lastSeq`.
///
/// Changes made elsewhere (the other scorer, a correction or status change by the organiser) arrive as live updates
/// (polling as a fallback); the new state replaces the screen only when the score actually changed, so the
/// scorer's choices for the next ball are kept across updates caused by their own balls.
class ScoringScreen extends StatefulWidget {
  final String matchId;
  const ScoringScreen({super.key, required this.matchId});

  @override
  State<ScoringScreen> createState() => _ScoringScreenState();
}

class _ScoringScreenState extends State<ScoringScreen> {
  ScoreState? _s;
  MatchDetail? _match;
  String? _error;
  bool _busy = false;
  bool _closedShown = false;

  // Positions chosen for the next ball.
  String? _strikerPick;
  String? _nonStrikerPick;
  String? _bowlerPick;

  // Extras toggles for the next ball.
  bool _wide = false;
  bool _noBall = false;
  bool _bye = false;
  bool _legBye = false;

  late final LiveRefresher _refresher;

  ScoringRepository get _repo => context.read<ScoringRepository>();

  @override
  void initState() {
    super.initState();
    _refresher = LiveRefresher(
      live: liveUpdatesOf(context),
      matchId: widget.matchId,
      shouldPoll: () => _s == null || ['LIVE', 'INNINGS_BREAK', 'INTERRUPTED'].contains(_s!.status),
      refresh: _liveRefresh,
    )..start();
    _load();
  }

  @override
  void dispose() {
    _refresher.dispose();
    super.dispose();
  }

  /// What identifies a score: when unchanged, a refetch leaves the screen (and the scorer's choices) as they are.
  static String _signature(ScoreState s) => [
        s.status,
        s.live?.inningsId,
        s.live?.lastSeq,
        s.live?.runs,
        s.live?.wickets,
        s.live?.legalBalls,
        s.canScore,
        s.canCorrect,
        s.canControl,
        for (final i in s.innings) '${i.id}:${i.status}:${i.runs}/${i.wickets}',
      ].join('|');

  /// Refetch after a live update, a poll or the app returning to the foreground.
  Future<void> _liveRefresh(RefreshCause cause) async {
    // A write in progress returns the new state itself.
    if (_busy || !mounted) return;
    final matches = context.read<MatchRepository>();
    final score = await _repo.getScore(widget.matchId);
    final detail = cause == RefreshCause.poll ? null : await matches.get(widget.matchId);
    if (!mounted || _busy) return;
    if (detail != null) setState(() => _match = detail);
    final current = _s;
    if (current == null || _signature(current) != _signature(score)) _apply(score);
  }

  Future<void> _load() async {
    try {
      final matches = context.read<MatchRepository>();
      final results = await Future.wait([_repo.getScore(widget.matchId), matches.get(widget.matchId)]);
      if (!mounted) return;
      setState(() => _match = results[1] as MatchDetail);
      _apply(results[0] as ScoreState);
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    }
  }

  String _team(String side) => _match?.side(side).teamName ?? 'Team $side';

  /// Shows the new state and clears the choices made for the previous ball.
  void _apply(ScoreState s) {
    setState(() {
      _s = s;
      _error = null;
      _strikerPick = null;
      _nonStrikerPick = null;
      _bowlerPick = null;
      _wide = _noBall = _bye = _legBye = false;
    });
    if (!s.canScore && !_closedShown) {
      _closedShown = true;
      WidgetsBinding.instance.addPostFrameCallback((_) => _scoringClosed());
    } else if (s.canScore) {
      _closedShown = false;
    }
  }

  String _closedMessage(ScoreState s) {
    if (s.status == 'COMPLETED') return 'The match is over.${s.result != null ? ' ${s.result!.summary}.' : ''}';
    if (s.status == 'INTERRUPTED') return 'Play is interrupted. Scoring continues when the organiser resumes the match.';
    if (s.status == 'INNINGS_BREAK') {
      final next = s.live?.battingSide;
      return 'The innings is over.${next != null ? " ${_team(next)}'s scorer scores the next innings." : ''}';
    }
    if (s.live != null && !s.live!.inProgress) return 'The innings is over.';
    return 'You cannot score this innings now.';
  }

  /// Scoring is no longer open to this user: say why, offer to undo the last ball, and go back to the match.
  Future<void> _scoringClosed() async {
    final s = _s;
    if (s == null || !mounted) return;
    final canUndo = s.canCorrect && (s.live?.lastSeq ?? 0) > 0 && s.status != 'INTERRUPTED';
    final undo = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        key: const Key('scoringClosed'),
        title: const Text('Scoring closed'),
        content: Text(_closedMessage(s)),
        actions: [
          if (canUndo) TextButton(key: const Key('closedUndo'), onPressed: () => Navigator.pop(ctx, true), child: const Text('Undo last ball')),
          FilledButton(key: const Key('backToMatch'), onPressed: () => Navigator.pop(ctx, false), child: const Text('Back to match')),
        ],
      ),
    );
    if (!mounted) return;
    if (undo == true) {
      await _undo(confirm: false);
    } else if (context.canPop()) {
      context.pop();
    } else {
      context.go('/matches/${widget.matchId}');
    }
  }

  /// Runs a scoring action; on STALE_SCORE reloads the score and asks the scorer to check.
  Future<void> _run(Future<ScoreState> Function() fn, {String? done}) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final s = await fn();
      if (!mounted) return;
      _apply(s);
      if (done != null) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(done), duration: const Duration(seconds: 2)));
    } on StaleScoreException catch (e) {
      await _reload();
      if (mounted) setState(() => _error = e.userMessage);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.userMessage);
      // Lost connection or a state change: show what the server has now (a retried ball is never recorded twice).
      if (e.isNetwork || e is InningsCompleteException || e is ScoringNotAllowedException || e.status == 409) await _reload(keepError: true);
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _reload({bool keepError = false}) async {
    try {
      final s = await _repo.getScore(widget.matchId);
      if (!mounted) return;
      final err = _error;
      _apply(s);
      if (keepError) setState(() => _error = err);
    } catch (_) {}
  }

  // ---------- The next ball ----------

  LiveInnings? get _live => _s?.live;
  ScoringOptions? get _opts => _s?.scoring;

  String? get _strikerId => _live?.striker?.playerId ?? _strikerPick;
  String? get _nonStrikerId => _live?.nonStriker?.playerId ?? _nonStrikerPick;

  bool get _needStriker => _live != null && _live!.striker == null && (_live!.needs.openers || _live!.needs.newBatter);
  bool get _needNonStriker => _live != null && _live!.nonStriker == null && (_live!.needs.openers || _live!.needs.newBatter);
  bool get _needBowler => _live != null && (_live!.needs.openers || _live!.needs.newBowler);

  String? get _bowlerId => _needBowler ? _bowlerPick : _live?.bowler?.playerId;

  List<BattingOption> get _incoming => (_opts?.batting ?? const []).where((b) => b.canComeIn).toList();

  /// The non-striker may be left empty only for a lone last batter (last man stands).
  bool get _nonStrikerOptional {
    final others = _incoming.where((b) => b.playerId != _strikerId).length;
    return (_opts?.rules.lastManStands ?? false) && others == 0;
  }

  bool get _positionsReady =>
      _strikerId != null && _bowlerId != null && (_nonStrikerId != null || (_needNonStriker && _nonStrikerOptional) || (!_needNonStriker && _live?.nonStriker == null));

  bool get _canBowl => !_busy && _s != null && _s!.canScore && _live != null && _positionsReady;

  String get _extraType => _wide ? 'WIDE' : _noBall ? 'NO_BALL' : _bye ? 'BYE' : _legBye ? 'LEG_BYE' : 'NONE';

  DeliveryInput _delivery(int runs, [WicketInput? wicket]) {
    final ext = _extraType;
    final byes = _bye || _legBye;
    return DeliveryInput(
      strikerId: _strikerId!,
      nonStrikerId: _nonStrikerId,
      bowlerId: _bowlerId!,
      extraType: ext,
      // Off the bat, unless it is a wide or byes / leg-byes (also byes off a no-ball).
      runsBat: _wide || byes ? 0 : runs,
      extraRuns: _wide || byes ? runs : 0,
      wicket: wicket,
    );
  }

  Future<void> _ball(int runs, [WicketInput? wicket]) {
    final live = _live!;
    final input = _delivery(runs, wicket);
    return _run(() => _repo.recordDelivery(widget.matchId, live.inningsId, input, expectedSeq: live.lastSeq));
  }

  Future<void> _moreRuns() async {
    final runs = await showDialog<int>(
      context: context,
      builder: (ctx) => SimpleDialog(
        title: const Text('More runs'),
        children: [
          for (final r in const [5, 7])
            SimpleDialogOption(key: Key('runs-$r'), onPressed: () => Navigator.pop(ctx, r), child: Text('$r runs', style: const TextStyle(fontSize: 18))),
        ],
      ),
    );
    if (runs != null && mounted) await _ball(runs);
  }

  Future<void> _wicket() async {
    final live = _live!;
    final striker = live.striker ?? _pickedBatter(_strikerPick);
    if (striker == null) return;
    final choice = await showDialog<WicketChoice>(
      context: context,
      builder: (_) => WicketDialog(
        extraType: _extraType,
        freeHit: live.freeHitNext,
        striker: striker,
        nonStriker: live.nonStriker ?? _pickedBatter(_nonStrikerPick),
        fielders: _opts?.fielders ?? const [],
      ),
    );
    if (choice != null && mounted) await _ball(choice.runs, choice.wicket);
  }

  /// A batter chosen in the dropdowns, as a 0-run line for the dialogs.
  LiveBatter? _pickedBatter(String? id) {
    if (id == null) return null;
    final b = _opts?.batting.where((x) => x.playerId == id).firstOrNull;
    return b == null ? null : LiveBatter.fromJson({'playerId': b.playerId, 'name': b.name});
  }

  // ---------- Undo, retire, correct, close ----------

  Future<void> _undo({bool confirm = true}) async {
    final live = _live;
    if (live == null || live.lastSeq < 1) return;
    if (confirm) {
      final last = live.recentBalls.isNotEmpty ? live.recentBalls.last : null;
      final ok = await confirmDialog(
        context,
        title: 'Undo the last ball?',
        message: last == null ? 'The latest event is removed from the score (it stays in the history).' : 'Ball ${last.position} (${last.label}) is removed from the score. It stays in the history.',
        confirm: 'Undo',
      );
      if (!ok || !mounted) return;
    }
    await _run(() => _repo.undo(widget.matchId, expectedSeq: live.lastSeq), done: 'Last ball undone');
  }

  Future<void> _retire() async {
    final live = _live;
    if (live == null) return;
    final batters = [?live.striker, ?live.nonStriker];
    if (batters.isEmpty) return;
    final choice = await showDialog<RetireChoice>(context: context, builder: (_) => RetireDialog(batters: batters));
    if (choice == null || !mounted) return;
    await _run(
      () => _repo.retire(widget.matchId, live.inningsId, playerId: choice.playerId, kind: choice.kind, expectedSeq: live.lastSeq),
      done: choice.kind == 'RETIRED_HURT' ? 'Retired hurt' : 'Retired out',
    );
  }

  Future<void> _correct() async {
    final live = _live;
    if (live == null) return;
    final balls = live.recentBalls.where((b) => b.isDelivery).toList().reversed.toList();
    if (balls.isEmpty) {
      setState(() => _error = 'No balls to correct in this innings yet.');
      return;
    }
    final ball = await showModalBottomSheet<BallView>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (ctx) => ListView(shrinkWrap: true, children: [
        const ListTile(title: Text('Which ball?'), subtitle: Text('Balls of the innings in progress')),
        for (final b in balls)
          ListTile(
            key: Key('correctBall-${b.id}'),
            leading: BallChip(b),
            title: Text('${b.position} · ${b.bowlerName ?? ''} to ${b.strikerName ?? ''}'),
            trailing: b.corrected ? const Text('corrected') : null,
            onTap: () => Navigator.pop(ctx, b),
          ),
      ]),
    );
    if (ball == null || !mounted) return;
    final input = await showDialog<CorrectionInput>(context: context, builder: (_) => CorrectionDialog(ball: ball, fielders: _opts?.fielders ?? const []));
    if (input == null || !mounted) return;
    await _run(() => _repo.correct(widget.matchId, ball.id, input), done: 'Ball ${ball.position} corrected');
  }

  Future<void> _closeInnings() async {
    final reason = await askText(
      context,
      title: 'Close the innings?',
      label: 'Reason',
      confirm: 'Close innings',
      message: 'First innings: the target is set from the current score. Second innings: the match ends with no result.',
    );
    if (reason == null || !mounted) return;
    await _run(() => _repo.closeInnings(widget.matchId, reason), done: 'Innings closed');
  }

  // ---------- UI ----------

  @override
  Widget build(BuildContext context) {
    final s = _s;
    final live = s?.live;
    return Scaffold(
      appBar: AppBar(
        title: Text(live != null ? '${_team(live.battingSide)} batting' : 'Scoring'),
        actions: [
          if (s != null)
            PopupMenuButton<String>(
              key: const Key('scoringMenu'),
              enabled: !_busy,
              onSelected: (v) {
                switch (v) {
                  case 'retire':
                    _retire();
                  case 'correct':
                    _correct();
                  case 'close':
                    _closeInnings();
                  case 'scorecard':
                    context.push('/matches/${widget.matchId}/scorecard');
                }
              },
              itemBuilder: (_) => [
                if (s.canScore && live != null && (live.striker != null || live.nonStriker != null))
                  const PopupMenuItem(key: Key('menuRetire'), value: 'retire', child: Text('Retire batter')),
                if (s.canCorrect && live != null) const PopupMenuItem(key: Key('menuCorrect'), value: 'correct', child: Text('Correct a ball')),
                if (s.canControl && live != null && live.inProgress) const PopupMenuItem(key: Key('menuClose'), value: 'close', child: Text('Close innings')),
                const PopupMenuItem(key: Key('menuScorecard'), value: 'scorecard', child: Text('Scorecard')),
              ],
            ),
        ],
      ),
      body: s == null
          ? Center(child: _error != null ? Padding(padding: const EdgeInsets.all(16), child: ErrorBanner(_error)) : const CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _reload,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(12, 8, 12, 32),
                children: [
                  Scoreboard(score: s, teamName: _team, compact: true),
                  if (live != null && live.freeHitNext)
                    Container(
                      key: const Key('freeHitBanner'),
                      margin: const EdgeInsets.only(top: 8),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(color: Colors.amber.shade600, borderRadius: BorderRadius.circular(8)),
                      child: const Text('FREE HIT: the batter can only be run out', textAlign: TextAlign.center, style: TextStyle(fontWeight: FontWeight.w800, color: Colors.black)),
                    ),
                  ErrorBanner(_error, key: const Key('scoringError')),
                  if (live != null && s.canScore) ...[
                    _positions(live),
                    const SizedBox(height: 8),
                    _extras(),
                    const SizedBox(height: 8),
                    _runButtons(),
                    const SizedBox(height: 8),
                    OutlinedButton.icon(
                      key: const Key('undoButton'),
                      icon: const Icon(Icons.undo),
                      label: const Text('Undo last ball'),
                      onPressed: _busy || live.lastSeq < 1 ? null : _undo,
                    ),
                  ],
                  if (_busy) const Padding(padding: EdgeInsets.only(top: 8), child: LinearProgressIndicator()),
                ],
              ),
            ),
    );
  }

  /// Choices the server needs before the next ball: openers, a new batter, the bowler of a new over.
  Widget _positions(LiveInnings live) {
    final needs = live.needs;
    if (!_needStriker && !_needNonStriker && !_needBowler) return const SizedBox.shrink();
    final incoming = _incoming;
    DropdownMenuItem<String> batterItem(BattingOption b) =>
        DropdownMenuItem(value: b.playerId, child: Text(b.status == 'RETIRED_HURT' ? '${b.name} (retired hurt)' : b.name));
    return Card(
      // A new key per state resets the dropdowns after every ball.
      key: ValueKey('positions-${live.inningsId}-${live.lastSeq}'),
      color: Theme.of(context).colorScheme.secondaryContainer,
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(
            needs.openers
                ? 'Choose the openers and the opening bowler'
                : [if (_needStriker || _needNonStriker) 'New batter', if (_needBowler) 'Bowler for the new over'].join(' · '),
            key: const Key('positionsTitle'),
            style: Theme.of(context).textTheme.titleSmall,
          ),
          if (_needStriker) ...[
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              key: const Key('pickStriker'),
              initialValue: _strikerPick,
              isExpanded: true,
              decoration: InputDecoration(labelText: needs.openers ? 'Striker' : 'New batter (on strike)'),
              items: [for (final b in incoming.where((b) => b.playerId != _nonStrikerPick)) batterItem(b)],
              onChanged: (v) => setState(() => _strikerPick = v),
            ),
          ],
          if (_needNonStriker) ...[
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              key: const Key('pickNonStriker'),
              initialValue: _nonStrikerPick,
              isExpanded: true,
              decoration: InputDecoration(labelText: needs.openers ? 'Non-striker' : 'New batter (non-striker)', helperText: _nonStrikerOptional ? 'Last man stands: may be left empty' : null),
              items: [for (final b in incoming.where((b) => b.playerId != _strikerPick)) batterItem(b)],
              onChanged: (v) => setState(() => _nonStrikerPick = v),
            ),
          ],
          if (_needBowler) ...[
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              key: const Key('pickBowler'),
              initialValue: _bowlerPick,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Bowler'),
              items: [
                for (final b in _opts?.bowlers ?? const <BowlerOption>[])
                  DropdownMenuItem(
                    value: b.playerId,
                    enabled: b.canBowl,
                    child: Text(
                      b.canBowl ? '${b.name}  (${b.overs}-${b.runs}-${b.wickets})' : '${b.name}: ${b.reason ?? 'cannot bowl'}',
                      key: Key('bowlerOption-${b.playerId}'),
                      style: b.canBowl ? null : TextStyle(color: Theme.of(context).disabledColor),
                    ),
                  ),
              ],
              onChanged: (v) => setState(() => _bowlerPick = v),
            ),
          ],
        ]),
      ),
    );
  }

  Widget _extras() {
    final rules = _opts?.rules ?? const MatchRules();
    final hint = _wide
        ? 'Runs = runs run off the wide (${rules.wideRuns} penalty added automatically)'
        : _noBall
            ? (_bye || _legBye ? 'Runs = byes off the no-ball' : 'Runs = runs off the bat (${rules.noBallRuns} penalty added automatically)')
            : _bye || _legBye
                ? 'Runs = ${_bye ? 'byes' : 'leg-byes'} run'
                : 'Runs off the bat';
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Wrap(spacing: 6, runSpacing: 4, children: [
        FilterChip(
          key: const Key('extra-WIDE'),
          label: const Text('Wide'),
          selected: _wide,
          onSelected: _busy ? null : (v) => setState(() {
            _wide = v;
            if (v) _noBall = _bye = _legBye = false;
          }),
        ),
        FilterChip(
          key: const Key('extra-NO_BALL'),
          label: const Text('No-ball'),
          selected: _noBall,
          onSelected: _busy ? null : (v) => setState(() {
            _noBall = v;
            if (v) _wide = false;
          }),
        ),
        FilterChip(
          key: const Key('extra-BYE'),
          label: const Text('Bye'),
          selected: _bye,
          onSelected: _busy ? null : (v) => setState(() {
            _bye = v;
            if (v) _wide = _legBye = false;
          }),
        ),
        FilterChip(
          key: const Key('extra-LEG_BYE'),
          label: const Text('Leg-bye'),
          selected: _legBye,
          onSelected: _busy ? null : (v) => setState(() {
            _legBye = v;
            if (v) _wide = _bye = false;
          }),
        ),
      ]),
      Text(hint, key: const Key('runsHint'), style: Theme.of(context).textTheme.bodySmall),
    ]);
  }

  Widget _runButtons() {
    final ok = _canBowl;
    // Byes and leg-byes need at least one run (unless off a no-ball).
    final zeroOk = ok && !((_bye || _legBye) && !_noBall);
    Widget runButton(int r) {
      final boundary = r == 4 || r == 6;
      final onPressed = (r == 0 ? zeroOk : ok) ? () => _ball(r) : null;
      final child = Text('$r', style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700));
      const size = Size(0, 64);
      return Expanded(
        child: Padding(
          padding: const EdgeInsets.all(3),
          child: boundary
              ? FilledButton(key: Key('runs-$r'), style: FilledButton.styleFrom(minimumSize: size), onPressed: onPressed, child: child)
              : FilledButton.tonal(key: Key('runs-$r'), style: FilledButton.styleFrom(minimumSize: size), onPressed: onPressed, child: child),
        ),
      );
    }

    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (!_positionsReady) const Text('Choose the players above to start scoring.', key: Key('choosePlayersHint')),
      Row(children: [runButton(0), runButton(1), runButton(2)]),
      Row(children: [runButton(3), runButton(4), runButton(6)]),
      Row(children: [
        Expanded(
          child: Padding(
            padding: const EdgeInsets.all(3),
            child: OutlinedButton(
              key: const Key('runsMore'),
              style: OutlinedButton.styleFrom(minimumSize: const Size(0, 56)),
              onPressed: ok ? _moreRuns : null,
              child: const Text('5 / 7', style: TextStyle(fontSize: 18)),
            ),
          ),
        ),
        Expanded(
          flex: 2,
          child: Padding(
            padding: const EdgeInsets.all(3),
            child: FilledButton(
              key: const Key('wicketButton'),
              style: FilledButton.styleFrom(minimumSize: const Size(0, 56), backgroundColor: Colors.red.shade700, foregroundColor: Colors.white),
              onPressed: ok ? _wicket : null,
              child: const Text('WICKET', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            ),
          ),
        ),
      ]),
    ]);
  }
}
