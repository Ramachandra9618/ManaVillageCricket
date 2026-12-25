import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../api/models.dart';
import '../api/repositories.dart';
import '../widgets/common.dart';
import '../widgets/stats_widgets.dart';

/// A player's profile: role, styles, jersey, current teams, team history, statistics and match history.
class PlayerProfileScreen extends StatefulWidget {
  final String playerId;
  const PlayerProfileScreen({super.key, required this.playerId});

  @override
  State<PlayerProfileScreen> createState() => _PlayerProfileScreenState();
}

class _PlayerProfileScreenState extends State<PlayerProfileScreen> {
  PlayerDetail? _player;
  String? _error;

  /// Bumped on pull-to-refresh so the statistics reload too.
  int _statsVersion = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final p = await context.read<PlayerRepository>().get(widget.playerId);
      if (mounted) {
        setState(() {
          _player = p;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = _player;
    if (p == null) {
      return Scaffold(appBar: AppBar(), body: Center(child: _error != null ? ErrorBanner(_error) : const CircularProgressIndicator()));
    }
    final text = Theme.of(context).textTheme;
    final current = p.currentTeams;
    final past = p.pastTeams;

    return Scaffold(
      appBar: AppBar(
        title: Text(p.displayName),
        actions: [
          if (p.viewer?.canEdit == true)
            IconButton(
              key: const Key('editPlayer'),
              tooltip: 'Edit',
              icon: const Icon(Icons.edit),
              onPressed: () async {
                await context.push('/players/${p.id}/edit');
                _load();
              },
            ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () {
          setState(() => _statsVersion++);
          return _load();
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Row(children: [
              JerseyAvatar(number: p.jerseyNumber, name: p.displayName, photoUrl: p.photoUrl),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(p.displayName, style: text.titleLarge),
                  InkWell(
                    onTap: () => context.push('/villages/${p.village.id}'),
                    child: Text('${p.village.name} · ${p.village.mandal}, ${p.village.district}', style: text.bodyMedium),
                  ),
                ]),
              ),
            ]),
            const SizedBox(height: 8),
            Wrap(spacing: 6, children: [
              StatusChip(p.roleLabel, key: const Key('playerRoleChip'), color: Theme.of(context).colorScheme.primary),
              if (p.status == 'INACTIVE') const StatusChip('Inactive', color: Brand.muted),
              if (p.viewer?.isSelf == true) const StatusChip('You', color: Brand.ok),
            ]),
            ErrorBanner(_error),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  _row('Role', p.roleLabel),
                  _row('Batting', battingLabel(p.battingStyle)),
                  _row('Bowling', bowlingLabel(p.bowlingStyle)),
                  _row('Jersey number', p.jerseyNumber?.toString() ?? '—'),
                  if (p.dateOfBirthVisible) _row('Date of birth', p.dateOfBirth == null ? '—' : formatDate(DateTime.tryParse(p.dateOfBirth!))),
                  _row('Account', p.isLinked ? 'Linked to ${p.linkedUser?.displayName ?? 'a member'}' : 'Not linked'),
                ]),
              ),
            ),
            SectionHeader('Current teams (${current.length})'),
            if (current.isEmpty) const Text('Not in a team at the moment.'),
            ...current.map((t) => Card(
                  child: ListTile(
                    leading: const Icon(Icons.groups),
                    title: Text(t.teamName),
                    subtitle: Text([
                      if (t.jerseyNumber != null) 'Jersey #${t.jerseyNumber}',
                      if (t.joinedAt != null) 'Since ${formatDate(t.joinedAt)}',
                      if (t.teamStatus == 'INACTIVE') 'Team inactive',
                    ].join(' · ')),
                    trailing: t.isCaptain ? const CaptainBadge() : null,
                    onTap: () => context.push('/teams/${t.teamId}'),
                  ),
                )),
            if (past.isNotEmpty) ...[
              const SectionHeader('Team history'),
              ...past.map((t) => ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.history),
                    title: Text(t.teamName),
                    subtitle: Text('${formatDate(t.joinedAt)} – left ${formatDate(t.leftAt)}'),
                    onTap: () => context.push('/teams/${t.teamId}'),
                  )),
            ],
            PlayerStatsSection(key: ValueKey('playerStats-$_statsVersion'), playerId: p.id),
          ],
        ),
      ),
    );
  }

  Widget _row(String label, String value) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 120, child: Text(label, style: const TextStyle(fontWeight: FontWeight.w600))),
          Expanded(child: Text(value)),
        ]),
      );
}
