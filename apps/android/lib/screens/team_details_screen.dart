import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../api/models.dart';
import '../api/repositories.dart';
import '../state/session.dart';
import '../widgets/common.dart';
import '../widgets/stats_widgets.dart';

/// A team: owner, captain, current squad, former players, and its record and statistics.
/// Team managers (owner, village admins) can add and remove players and pick the captain;
/// a player can leave the team themselves.
class TeamDetailsScreen extends StatefulWidget {
  final String teamId;
  const TeamDetailsScreen({super.key, required this.teamId});

  @override
  State<TeamDetailsScreen> createState() => _TeamDetailsScreenState();
}

class _TeamDetailsScreenState extends State<TeamDetailsScreen> {
  TeamDetail? _team;
  String? _error;
  bool _busy = false;

  /// Bumped on pull-to-refresh so the statistics reload too.
  int _statsVersion = 0;

  /// The viewer's own player profile ids (to offer "Leave team" on their own squad entry).
  Set<String> _myPlayerIds = const {};

  @override
  void initState() {
    super.initState();
    _load();
    _loadMine();
  }

  Future<void> _load() async {
    try {
      final t = await context.read<TeamRepository>().get(widget.teamId);
      if (mounted) {
        setState(() {
          _team = t;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    }
  }

  Future<void> _loadMine() async {
    if (context.read<SessionController>().status != SessionStatus.signedIn) return;
    try {
      final mine = await context.read<PlayerRepository>().mine();
      if (mounted) setState(() => _myPlayerIds = mine.map((p) => p.id).toSet());
    } catch (_) {
      // Only used to show "Leave team"; the team itself still shows.
    }
  }

  Future<void> _act(Future<TeamDetail?> Function() fn, String done) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final t = await fn();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(done)));
      if (t != null) {
        setState(() => _team = t);
      } else {
        await _load();
      }
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _remove(SquadPlayer p, {required bool self}) async {
    final ok = await confirmDialog(
      context,
      title: self ? 'Leave team?' : 'Remove ${p.displayName}?',
      message: self
          ? 'You will no longer be in the squad of ${_team!.name}. Your past membership stays in your team history.'
          : '${p.displayName} will move to former players. Their history with the team is kept.',
      confirm: self ? 'Leave team' : 'Remove',
    );
    if (!ok || !mounted) return;
    await _act(() => context.read<TeamRepository>().removePlayer(widget.teamId, p.id), self ? 'You left the team' : '${p.displayName} removed from the squad');
  }

  Future<void> _openAddPlayers() async {
    final t = _team!;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _AddPlayersSheet(
        team: t,
        players: context.read<PlayerRepository>(),
        teams: context.read<TeamRepository>(),
        onChanged: (updated) {
          if (mounted) setState(() => _team = updated);
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = _team;
    if (t == null) {
      return Scaffold(appBar: AppBar(), body: Center(child: _error != null ? ErrorBanner(_error) : const CircularProgressIndicator()));
    }
    final text = Theme.of(context).textTheme;
    final canManage = t.canManage;
    final mySquadEntry = t.players.where((p) => _myPlayerIds.contains(p.id)).firstOrNull;

    return Scaffold(
      appBar: AppBar(title: Text(t.name)),
      floatingActionButton: canManage && t.status == 'ACTIVE'
          ? FloatingActionButton.extended(
              key: const Key('addPlayersButton'),
              icon: const Icon(Icons.group_add),
              label: const Text('Add players'),
              onPressed: _busy ? null : _openAddPlayers,
            )
          : null,
      body: RefreshIndicator(
        onRefresh: () {
          setState(() => _statsVersion++);
          return _load();
        },
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 88),
          children: [
            InkWell(
              onTap: () => context.push('/villages/${t.villageId}'),
              child: Text('${t.villageName}${t.villageMandal != null ? ' · ${t.villageMandal}, ${t.villageDistrict}' : ''}', style: text.bodyLarge),
            ),
            const SizedBox(height: 8),
            Wrap(spacing: 6, children: [
              if (t.status == 'INACTIVE') const StatusChip('Inactive', color: Brand.muted),
              if (t.viewer?.isOwner == true) const StatusChip('You own this team', color: Brand.gold),
              if (canManage && t.viewer?.isOwner != true) const StatusChip('You can manage', color: Brand.ok),
            ]),
            ErrorBanner(_error),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Owner: ${t.owner.displayName}', key: const Key('teamOwner')),
                  Text('Captain: ${t.captain?.displayName ?? 'Not chosen yet'}', key: const Key('teamCaptain')),
                  Text('Squad: ${t.players.length} player${t.players.length == 1 ? '' : 's'}'),
                  if (t.description != null) ...[const SizedBox(height: 8), Text(t.description!)],
                ]),
              ),
            ),
            Row(children: [
              Expanded(
                child: OutlinedButton.icon(
                  key: const Key('teamMatchesButton'),
                  icon: const Icon(Icons.sports_cricket),
                  label: const Text('Matches'),
                  onPressed: () => context.push(Uri(path: '/matches', queryParameters: {'teamId': t.id, 'teamName': t.name}).toString()),
                ),
              ),
              if (canManage && t.status == 'ACTIVE') ...[
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton.icon(
                    key: const Key('teamCreateMatchButton'),
                    icon: const Icon(Icons.add),
                    label: const Text('Create match'),
                    onPressed: () => context.push('/matches/new?teamId=${t.id}'),
                  ),
                ),
              ],
            ]),
            SectionHeader('Squad (${t.players.length})'),
            if (t.players.isEmpty)
              Text(canManage ? 'No players yet. Use "Add players" to pick them from the village player list.' : 'No players in the squad yet.'),
            ...t.players.map((p) => _squadTile(t, p, isMine: _myPlayerIds.contains(p.id))),
            if (mySquadEntry != null) ...[
              const SizedBox(height: 8),
              OutlinedButton.icon(
                key: const Key('leaveTeamButton'),
                icon: const Icon(Icons.logout),
                label: const Text('Leave team'),
                onPressed: _busy ? null : () => _remove(mySquadEntry, self: true),
              ),
            ],
            if (t.formerPlayers.isNotEmpty) ...[
              SectionHeader('Former players (${t.formerPlayers.length})'),
              ...t.formerPlayers.map((p) => ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.history),
                    title: Text(p.displayName),
                    subtitle: Text('${formatDate(p.joinedAt)} – left ${formatDate(p.leftAt)}'),
                    onTap: () => context.push('/players/${p.id}'),
                  )),
            ],
            TeamStatsSection(key: ValueKey('teamStats-$_statsVersion'), teamId: t.id),
          ],
        ),
      ),
    );
  }

  Widget _squadTile(TeamDetail t, SquadPlayer p, {required bool isMine}) {
    final repo = context.read<TeamRepository>();
    return Card(
      key: Key('squad-${p.id}'),
      child: ListTile(
        leading: JerseyAvatar(number: p.jerseyNumber, name: p.displayName, photoUrl: p.photoUrl),
        title: Row(children: [
          Flexible(child: Text(p.displayName, overflow: TextOverflow.ellipsis)),
          if (isMine) ...[const SizedBox(width: 6), const StatusChip('You')],
        ]),
        subtitle: Text([p.roleLabel, if (p.jerseyNumber != null) 'Jersey #${p.jerseyNumber}'].join(' · ')),
        trailing: Row(mainAxisSize: MainAxisSize.min, children: [
          if (p.isCaptain) const CaptainBadge(key: Key('captainBadge')),
          if (t.canManage)
            PopupMenuButton<String>(
              key: Key('squadMenu-${p.id}'),
              enabled: !_busy,
              onSelected: (action) {
                switch (action) {
                  case 'captain':
                    _act(() => repo.setCaptain(t.id, p.id), '${p.displayName} is now captain');
                  case 'uncaptain':
                    _act(() => repo.setCaptain(t.id, null), 'Captain cleared');
                  case 'remove':
                    _remove(p, self: false);
                }
              },
              itemBuilder: (_) => [
                if (!p.isCaptain) const PopupMenuItem(value: 'captain', child: Text('Make captain')),
                if (p.isCaptain) const PopupMenuItem(value: 'uncaptain', child: Text('Remove as captain')),
                const PopupMenuItem(value: 'remove', child: Text('Remove from team')),
              ],
            ),
        ]),
        onTap: () => context.push('/players/${p.id}'),
      ),
    );
  }
}

/// Picker of village players who are not in the team yet, with name search.
class _AddPlayersSheet extends StatefulWidget {
  final TeamDetail team;
  final PlayerRepository players;
  final TeamRepository teams;
  final void Function(TeamDetail) onChanged;
  const _AddPlayersSheet({required this.team, required this.players, required this.teams, required this.onChanged});

  @override
  State<_AddPlayersSheet> createState() => _AddPlayersSheetState();
}

class _AddPlayersSheetState extends State<_AddPlayersSheet> {
  final _q = TextEditingController();
  Timer? _debounce;
  List<PlayerListItem>? _items;
  String? _error;
  final _adding = <String>{};
  final _added = <String>[];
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
      final page = await widget.players.listForVillage(widget.team.villageId, q: _q.text, notInTeamId: widget.team.id, limit: 50);
      if (mounted && id == _request) {
        setState(() {
          _items = page.items;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted && id == _request) setState(() => _error = errorText(e));
    }
  }

  Future<void> _add(PlayerListItem p) async {
    setState(() {
      _adding.add(p.id);
      _error = null;
    });
    try {
      final team = await widget.teams.addPlayer(widget.team.id, p.id);
      widget.onChanged(team);
      if (!mounted) return;
      setState(() {
        _items = _items?.where((i) => i.id != p.id).toList();
        _added.add(p.displayName);
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _adding.remove(p.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final items = _items;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.8,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 8, 0),
            child: Row(children: [
              Expanded(child: Text('Add players to ${widget.team.name}', style: Theme.of(context).textTheme.titleLarge)),
              TextButton(onPressed: () => Navigator.pop(context), child: const Text('Done')),
            ]),
          ),
          const Padding(
            padding: EdgeInsets.symmetric(horizontal: 16),
            child: Text('Players come from the village player list. Players already in the squad are not shown.'),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: TextField(
              key: const Key('addPlayerSearch'),
              controller: _q,
              onChanged: (_) {
                _debounce?.cancel();
                _debounce = Timer(const Duration(milliseconds: 350), _load);
              },
              decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search village players'),
            ),
          ),
          if (_added.isNotEmpty) Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: InfoBanner('Added: ${_added.join(', ')}')),
          if (_error != null) Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: ErrorBanner(_error)),
          Expanded(
            child: items == null
                ? (_error == null ? const Center(child: CircularProgressIndicator()) : const SizedBox.shrink())
                : items.isEmpty
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Text(
                            _q.text.trim().isEmpty ? 'Every active village player is already in this team, or none are registered yet.' : 'No players match your search.',
                            textAlign: TextAlign.center,
                          ),
                        ),
                      )
                    : ListView(
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                        children: items
                            .map((p) => ListTile(
                                  key: Key('candidate-${p.id}'),
                                  leading: JerseyAvatar(number: p.jerseyNumber, name: p.displayName, photoUrl: p.photoUrl),
                                  title: Text(p.displayName),
                                  subtitle: Text([p.roleLabel, if (p.teams.isNotEmpty) p.teams.map((t) => t.name).join(', ')].join(' · ')),
                                  trailing: _adding.contains(p.id)
                                      ? const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 2))
                                      : IconButton.filledTonal(
                                          key: Key('addPlayer-${p.id}'),
                                          tooltip: 'Add ${p.displayName}',
                                          icon: const Icon(Icons.add),
                                          onPressed: () => _add(p),
                                        ),
                                ))
                            .toList(),
                      ),
          ),
        ]),
      ),
    );
  }
}
