import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../api/match_models.dart';
import '../api/match_repositories.dart';
import '../api/models.dart';
import '../widgets/common.dart';
import '../widgets/match_widgets.dart';

/// Pick one side's playing XI (in batting order), substitutes, captain and wicket-keeper.
/// Regulars come from the team squad; searching also finds guests from any village.
/// Pops `true` when the squad was saved.
class SquadPickerScreen extends StatefulWidget {
  final String matchId;
  final String side;
  const SquadPickerScreen({super.key, required this.matchId, required this.side});

  @override
  State<SquadPickerScreen> createState() => _SquadPickerScreenState();
}

const maxSubstitutes = 5;

class _SquadPickerScreenState extends State<SquadPickerScreen> {
  final _q = TextEditingController();
  Timer? _debounce;
  int _request = 0;

  MatchDetail? _match;
  List<EligiblePlayer> _regulars = const [];
  List<EligiblePlayer> _guests = const [];
  int _maxGuests = 2;

  /// Every player seen so far, so picked players stay known when the search changes.
  final _known = <String, EligiblePlayer>{};
  final _playing = <String>[];
  final _subs = <String>[];
  String? _captain;
  String? _keeper;

  bool _loading = true;
  bool _saving = false;
  String? _error;
  String? _notice;

  MatchRepository get _repo => context.read<MatchRepository>();

  @override
  void initState() {
    super.initState();
    _init();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _q.dispose();
    super.dispose();
  }

  Future<void> _init() async {
    try {
      final m = await _repo.get(widget.matchId);
      final side = m.side(widget.side);
      for (final e in [...side.playing, ...side.substitutes]) {
        _known[e.playerId] = EligiblePlayer.fromSquad(e, side.villageName);
      }
      final ordered = [...side.playing]..sort((x, y) => (x.battingOrder ?? 99).compareTo(y.battingOrder ?? 99));
      setState(() {
        _match = m;
        _maxGuests = m.maxGuestsPerTeam;
        _playing.addAll(ordered.map((e) => e.playerId));
        _subs.addAll(side.substitutes.map((e) => e.playerId));
        _captain = side.captainPlayerId;
        _keeper = side.wicketKeeperPlayerId;
      });
      await _search();
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _search() async {
    final id = ++_request;
    try {
      final r = await _repo.eligiblePlayers(widget.matchId, widget.side, q: _q.text);
      if (!mounted || id != _request) return;
      setState(() {
        _regulars = r.squad;
        _guests = r.guests;
        _maxGuests = r.maxGuests;
        for (final p in [...r.squad, ...r.guests]) {
          _known[p.playerId] = p;
        }
        _error = null;
      });
    } catch (e) {
      if (mounted && id == _request) setState(() => _error = errorText(e));
    }
  }

  bool _addingGuest = false;

  /// Someone not registered anywhere: created in this team's village and picked at once as a guest.
  Future<void> _addNewGuest({bool confirmNotDuplicate = false}) async {
    final name = _q.text.trim();
    setState(() => _addingGuest = true);
    try {
      final r = await _repo.addGuest(widget.matchId, widget.side, name, confirmNotDuplicate: confirmNotDuplicate);
      if (!mounted) return;
      switch (r) {
        case GuestAdded(:final player):
          setState(() {
            _known[player.playerId] = player;
            _guests = [player, ..._guests];
            (_playing.length < _perSide ? _playing : _subs).add(player.playerId);
            _notice = '$name added as a guest.';
            _error = null;
          });
        case GuestSimilarNames(:final names):
          final ok = await confirmDialog(
            context,
            title: 'Similar names already here',
            message: '${names.join(', ')}\n\nIf it is the same person, cancel and pick them from the list. Otherwise add $name as someone new.',
            confirm: 'Add as new guest',
          );
          if (ok && mounted) return _addNewGuest(confirmNotDuplicate: true);
      }
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _addingGuest = false);
    }
  }

  int get _perSide => _match?.playersPerSide ?? 11;
  int get _guestCount => [..._playing, ..._subs].where((id) => _known[id]?.isGuest ?? false).length;

  /// Returns why [p] cannot be added, or null.
  String? _blocked(EligiblePlayer p, {required bool asSub, bool moving = false}) {
    if (p.inOtherSquad) return '${p.displayName} is already in the other side';
    if (asSub && _subs.length >= maxSubstitutes) return 'At most $maxSubstitutes substitutes';
    if (!asSub && _playing.length >= _perSide) return 'The playing XI is full ($_perSide players). Remove someone first.';
    if (p.isGuest && !moving && _guestCount >= _maxGuests) {
      return _maxGuests == 0 ? 'No guest players are allowed in this match' : 'At most $_maxGuests guest player${_maxGuests == 1 ? '' : 's'} per team';
    }
    return null;
  }

  void _toggle(EligiblePlayer p, {required bool asSub}) {
    final id = p.playerId;
    final inList = asSub ? _subs.contains(id) : _playing.contains(id);
    setState(() {
      _notice = null;
      if (inList) {
        _remove(id);
        return;
      }
      // Moving between XI and substitutes keeps the guest count unchanged.
      final moving = asSub ? _playing.contains(id) : _subs.contains(id);
      final why = _blocked(p, asSub: asSub, moving: moving);
      if (why != null) {
        _notice = why;
        return;
      }
      if (moving) _remove(id);
      (asSub ? _subs : _playing).add(id);
    });
  }

  void _remove(String id) {
    _playing.remove(id);
    _subs.remove(id);
    if (_captain == id) _captain = null;
    if (_keeper == id) _keeper = null;
  }

  void _move(String id, int delta) {
    final i = _playing.indexOf(id);
    final j = i + delta;
    if (i < 0 || j < 0 || j >= _playing.length) return;
    setState(() {
      _playing
        ..removeAt(i)
        ..insert(j, id);
    });
  }

  Future<void> _save() async {
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await _repo.setSquad(
        widget.matchId,
        SquadInput(side: widget.side, playing: List.of(_playing), substitutes: List.of(_subs), captainPlayerId: _captain, wicketKeeperPlayerId: _keeper),
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Squad saved')));
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final m = _match;
    final text = Theme.of(context).textTheme;
    if (m == null) {
      return Scaffold(appBar: AppBar(title: const Text('Pick squad')), body: Center(child: _loading ? const CircularProgressIndicator() : ErrorBanner(_error)));
    }
    final side = m.side(widget.side);
    final full = _playing.length == _perSide;
    return Scaffold(
      appBar: AppBar(title: Text('Squad · ${side.teamName}')),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: FilledButton(
            key: const Key('saveSquad'),
            onPressed: _saving ? null : _save,
            child: _saving ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Save squad'),
          ),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          Text(
            'Playing XI ${_playing.length}/$_perSide',
            key: const Key('xiCount'),
            style: text.titleMedium?.copyWith(color: full ? Colors.green : null),
          ),
          Text('Guests $_guestCount/$_maxGuests · Substitutes ${_subs.length}/$maxSubstitutes', key: const Key('guestCount'), style: text.bodySmall),
          if (!full) Text('The XI must have exactly $_perSide players before the toss. You can save it partly filled.', style: text.bodySmall),
          if (_playing.isNotEmpty && (_captain == null || _keeper == null))
            Text('Choose a captain (C) and a wicket-keeper (WK) from the XI using the menu.', style: text.bodySmall),
          if (_notice != null) InfoBanner(_notice!, key: const Key('squadNotice'), warning: true),
          ErrorBanner(_error),
          ..._playing.indexed.map((e) => _xiTile(e.$1, _known[e.$2]!)),
          if (_subs.isNotEmpty) ...[
            const SectionHeader('Substitutes'),
            ..._subs.map((id) => _pickedSubTile(_known[id]!)),
          ],
          const SectionHeader('Add players'),
          TextField(
            key: const Key('squadSearch'),
            controller: _q,
            onChanged: (_) {
              _debounce?.cancel();
              _debounce = Timer(const Duration(milliseconds: 350), _search);
            },
            decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search team players, or any player as a guest'),
          ),
          const SizedBox(height: 8),
          Text('${side.teamName} squad', style: text.labelLarge),
          if (_regulars.isEmpty) const Padding(padding: EdgeInsets.all(8), child: Text('No team players match.')),
          ..._regulars.map(_candidateTile),
          if (_q.text.trim().isNotEmpty) ...[
            const SizedBox(height: 8),
            Text('Guests (players from outside the team)', style: text.labelLarge),
            if (_guests.isEmpty) const Padding(padding: EdgeInsets.all(8), child: Text('No other players match.')),
            ..._guests.map(_candidateTile),
            if (_q.text.trim().length >= 2 && _maxGuests > 0 && _guestCount < _maxGuests)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: OutlinedButton.icon(
                  key: const Key('newGuest'),
                  icon: const Icon(Icons.person_add_alt_1),
                  label: Text('Add “${_q.text.trim()}” as a new guest'),
                  onPressed: _addingGuest ? null : () => _addNewGuest(),
                ),
              ),
          ] else
            Padding(padding: const EdgeInsets.only(top: 8), child: Text('Search by name to add a guest player.', style: text.bodySmall)),
        ],
      ),
    );
  }

  Widget _badges(EligiblePlayer p) => Wrap(crossAxisAlignment: WrapCrossAlignment.center, spacing: 2, children: [
        Text(p.displayName),
        if (_captain == p.playerId) const TagBadge('C', tooltip: 'Captain'),
        if (_keeper == p.playerId) const TagBadge('WK', tooltip: 'Wicket-keeper'),
        if (p.isGuest) Padding(padding: const EdgeInsets.only(left: 4), child: GuestBadge(key: Key('guestBadge-${p.playerId}'), villageName: p.villageName)),
      ]);

  Widget _xiTile(int index, EligiblePlayer p) => Card(
        key: Key('xi-${p.playerId}'),
        child: ListTile(
          leading: CircleAvatar(child: Text('${index + 1}')),
          title: _badges(p),
          subtitle: Text(roleLabel(p.primaryRole)),
          trailing: PopupMenuButton<String>(
            key: Key('xiMenu-${p.playerId}'),
            onSelected: (a) {
              switch (a) {
                case 'captain':
                  setState(() => _captain = p.playerId);
                case 'keeper':
                  setState(() => _keeper = p.playerId);
                case 'up':
                  _move(p.playerId, -1);
                case 'down':
                  _move(p.playerId, 1);
                case 'sub':
                  _toggle(p, asSub: true);
                case 'remove':
                  setState(() => _remove(p.playerId));
              }
            },
            itemBuilder: (_) => [
              if (_captain != p.playerId) const PopupMenuItem(value: 'captain', child: Text('Make captain')),
              if (_keeper != p.playerId) const PopupMenuItem(value: 'keeper', child: Text('Make wicket-keeper')),
              if (index > 0) const PopupMenuItem(value: 'up', child: Text('Move up the order')),
              if (index < _playing.length - 1) const PopupMenuItem(value: 'down', child: Text('Move down the order')),
              const PopupMenuItem(value: 'sub', child: Text('Make substitute')),
              const PopupMenuItem(value: 'remove', child: Text('Remove')),
            ],
          ),
        ),
      );

  Widget _pickedSubTile(EligiblePlayer p) => ListTile(
        key: Key('sub-${p.playerId}'),
        leading: const CircleAvatar(child: Text('S')),
        title: _badges(p),
        trailing: IconButton(tooltip: 'Remove', icon: const Icon(Icons.close), onPressed: () => setState(() => _remove(p.playerId))),
      );

  Widget _candidateTile(EligiblePlayer p) {
    final inXi = _playing.contains(p.playerId);
    final inSubs = _subs.contains(p.playerId);
    final disabled = p.inOtherSquad;
    return ListTile(
      key: Key('candidate-${p.playerId}'),
      enabled: !disabled,
      leading: JerseyAvatar(number: p.jerseyNumber, name: p.displayName),
      title: _badges(p),
      subtitle: Text(disabled ? 'Already in the other side' : [roleLabel(p.primaryRole), if (p.isGuest) p.villageName].join(' · ')),
      trailing: disabled
          ? null
          : Row(mainAxisSize: MainAxisSize.min, children: [
              FilterChip(
                key: Key('addXi-${p.playerId}'),
                label: const Text('XI'),
                selected: inXi,
                onSelected: (_) => _toggle(p, asSub: false),
              ),
              const SizedBox(width: 4),
              FilterChip(
                key: Key('addSub-${p.playerId}'),
                label: const Text('Sub'),
                selected: inSubs,
                onSelected: (_) => _toggle(p, asSub: true),
              ),
            ]),
    );
  }
}
