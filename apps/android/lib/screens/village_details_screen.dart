import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../api/models.dart';
import '../api/repositories.dart';
import '../state/session.dart';
import '../widgets/common.dart';
import '../widgets/stats_widgets.dart';
import 'village_players_screen.dart' show canAddOtherPlayers;

/// Bottom sheet to request admin access or report an ownership issue.
Future<void> showAccessRequestSheet(BuildContext context, String villageId, String type) {
  final reason = TextEditingController();
  final title = type == 'ADMIN_ACCESS' ? 'Request admin access' : 'Report ownership issue';
  final hint = type == 'ADMIN_ACCESS'
      ? 'Explain your role in the village cricket community.'
      : 'Explain why the current owner should not manage this village. A Platform Admin reviews this privately.';
  return showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    builder: (sheetContext) {
      String? error;
      bool busy = false;
      return StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(ctx).viewInsets.bottom + 16),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(title, style: Theme.of(ctx).textTheme.titleLarge),
            const SizedBox(height: 12),
            TextField(controller: reason, maxLines: 4, maxLength: 1000, decoration: InputDecoration(labelText: 'Reason', helperText: hint, helperMaxLines: 3)),
            ErrorBanner(error),
            FilledButton(
              onPressed: busy
                  ? null
                  : () async {
                      if (reason.text.trim().length < 10) return setSheet(() => error = 'Please write at least 10 characters.');
                      setSheet(() => busy = true);
                      try {
                        await context.read<VillageRepository>().requestAccess(villageId, type, reason.text.trim());
                        if (sheetContext.mounted) Navigator.pop(sheetContext);
                        if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Submitted.')));
                      } catch (e) {
                        setSheet(() {
                          error = errorText(e);
                          busy = false;
                        });
                      }
                    },
              child: const Text('Submit'),
            ),
          ]),
        ),
      );
    },
  );
}

class VillageDetailsScreen extends StatefulWidget {
  final String villageId;
  const VillageDetailsScreen({super.key, required this.villageId});

  @override
  State<VillageDetailsScreen> createState() => _VillageDetailsScreenState();
}

class _VillageDetailsScreenState extends State<VillageDetailsScreen> {
  VillageDetail? _village;
  List<TeamSummary>? _teams;

  /// The viewer's own player profile in this village, if any.
  PlayerListItem? _myPlayer;
  String? _error;
  bool _busy = false;

  /// Bumped on pull-to-refresh so the statistics reload too.
  int _statsVersion = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final v = await context.read<VillageRepository>().get(widget.villageId);
      if (mounted) setState(() => _village = v);
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    }
    if (mounted) await _loadTeamsAndPlayer();
  }

  /// Teams of the village and the viewer's own player profile. Failures here do not hide the village.
  Future<void> _loadTeamsAndPlayer() async {
    final teams = context.read<TeamRepository>();
    final players = context.read<PlayerRepository>();
    final signedIn = context.read<SessionController>().status == SessionStatus.signedIn;
    try {
      final page = await teams.listForVillage(widget.villageId);
      if (mounted) setState(() => _teams = page.items);
    } catch (_) {
      if (mounted) setState(() => _teams = const []);
    }
    if (!signedIn || _village?.viewer?.membershipStatus != 'APPROVED') return;
    try {
      final mine = await players.mine();
      if (mounted) setState(() => _myPlayer = mine.where((p) => p.villageId == widget.villageId).firstOrNull);
    } catch (_) {
      // Without it the "Register myself" action still works: the server answers PLAYER_EXISTS.
    }
  }

  Future<void> _go(String location) async {
    await context.push(location);
    if (mounted) _load();
  }

  List<Widget> _teamsAndPlayers(VillageDetail v, bool signedIn) {
    final approved = signedIn && v.viewer?.membershipStatus == 'APPROVED';
    final active = v.status == 'ACTIVE';
    final teams = _teams;
    return [
      SectionHeader(
        'Teams (${v.teamCount})',
        key: const Key('teamsHeader'),
        action: approved && active
            ? TextButton.icon(
                key: const Key('createTeamButton'),
                icon: const Icon(Icons.add),
                label: const Text('Create team'),
                onPressed: () => _go('/villages/${v.id}/teams/new'),
              )
            : null,
      ),
      if (teams == null)
        const Padding(padding: EdgeInsets.all(8), child: LinearProgressIndicator())
      else if (teams.isEmpty)
        Text(approved && active ? 'No teams yet. Create the first one!' : 'No teams yet.')
      else
        ...teams.map((t) => Card(
              child: ListTile(
                leading: const Icon(Icons.groups),
                title: Text(t.name),
                subtitle: Text('${t.playerCount} player${t.playerCount == 1 ? '' : 's'}${t.captain != null ? ' · Captain: ${t.captain!.displayName}' : ''}'),
                trailing: t.status == 'INACTIVE' ? const StatusChip('Inactive', color: Brand.muted) : const Icon(Icons.chevron_right),
                onTap: () => _go('/teams/${t.id}'),
              ),
            )),
      SectionHeader(
        'Players (${v.playerCount})',
        key: const Key('playersHeader'),
        action: TextButton(key: const Key('viewPlayersButton'), onPressed: () => _go('/villages/${v.id}/players'), child: const Text('View all')),
      ),
      Wrap(spacing: 8, runSpacing: 8, children: [
        if (approved && active && _myPlayer == null)
          FilledButton.tonalIcon(
            key: const Key('registerSelfButton'),
            icon: const Icon(Icons.sports_cricket),
            label: const Text('Register myself as a player'),
            onPressed: () => _go('/villages/${v.id}/players/new?self=1'),
          ),
        if (_myPlayer != null)
          OutlinedButton.icon(
            key: const Key('myPlayerButton'),
            icon: const Icon(Icons.person),
            label: const Text('My player profile'),
            onPressed: () => _go('/players/${_myPlayer!.id}'),
          ),
        if (signedIn && canAddOtherPlayers(v))
          OutlinedButton.icon(
            key: const Key('addPlayerButton'),
            icon: const Icon(Icons.person_add),
            label: const Text('Add player'),
            onPressed: () => _go('/villages/${v.id}/players/new'),
          ),
      ]),
      if (!active && v.status != 'REJECTED_DUPLICATE') const Padding(padding: EdgeInsets.only(top: 8), child: Text('Players and teams can be added once the village is active.')),
      VillageStatsSection(key: ValueKey('villageStats-$_statsVersion'), villageId: v.id, villageName: v.name),
      const Divider(height: 32),
    ];
  }

  Future<void> _act(Future<void> Function() fn, String done) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await fn();
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(done)));
      await _load();
    } catch (e) {
      setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final signedIn = context.watch<SessionController>().status == SessionStatus.signedIn;
    final v = _village;
    if (v == null) {
      return Scaffold(appBar: AppBar(), body: Center(child: _error != null ? ErrorBanner(_error) : const CircularProgressIndicator()));
    }
    final viewer = v.viewer;
    final repo = context.read<VillageRepository>();
    final status = viewer?.membershipStatus;
    final canJoin = v.status == 'ACTIVE' && (status == null || status == 'LEFT' || status == 'REJECTED');

    return Scaffold(
      appBar: AppBar(title: Text(v.name)),
      body: RefreshIndicator(
        onRefresh: () {
          setState(() => _statsVersion++);
          return _load();
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (v.status == 'PENDING_REVIEW') const InfoBanner('This village is awaiting verification by the platform team. Members can join once it is approved.', warning: true),
            if (v.status == 'SUSPENDED') ErrorBanner('This village is suspended${v.statusReason != null ? ': ${v.statusReason}' : ''}.'),
            if (v.status == 'REJECTED_DUPLICATE') const ErrorBanner('This registration was closed as a duplicate of another village.'),
            Text(v.place, style: Theme.of(context).textTheme.bodyLarge),
            const SizedBox(height: 8),
            Wrap(spacing: 6, children: [
              StatusChip(villageStatusLabels[v.status] ?? v.status),
              if (status != null && status != 'LEFT') StatusChip(membershipLabels[status] ?? status, key: const Key('membershipChip')),
              roleChip(viewer?.adminRole),
            ]),
            ErrorBanner(_error),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  if (v.gramPanchayat != null) Text('Gram Panchayat: ${v.gramPanchayat}'),
                  if (v.pinCode != null) Text('PIN code: ${v.pinCode}'),
                  if (v.latitude != null) Text('GPS: ${v.latitude}, ${v.longitude}'),
                  Text('Members: ${v.memberCount}', key: const Key('memberCount')),
                  if (v.description != null) ...[const SizedBox(height: 8), Text(v.description!)],
                ]),
              ),
            ),
            const SizedBox(height: 8),
            Text('Village admins', style: Theme.of(context).textTheme.titleMedium),
            ...v.admins.map((a) => ListTile(dense: true, contentPadding: EdgeInsets.zero, leading: const Icon(Icons.verified_user), title: Text(a.displayName), trailing: roleChip(a.role))),
            if (v.status != 'REJECTED_DUPLICATE') ..._teamsAndPlayers(v, signedIn) else const Divider(),
            if (!signedIn)
              FilledButton(onPressed: () => context.push('/login'), child: const Text('Log in to join this village'))
            else ...[
              if (status == 'PENDING') const Text('Your request is waiting for a village admin.'),
              if (canJoin)
                FilledButton(
                  onPressed: _busy ? null : () => _act(() => repo.join(v.id), 'Membership requested'),
                  child: const Text('Request membership'),
                ),
              if ((status == 'PENDING' || status == 'APPROVED') && viewer?.adminRole != 'OWNER')
                OutlinedButton(
                  onPressed: _busy ? null : () => _act(() => repo.leave(v.id), status == 'PENDING' ? 'Request cancelled' : 'You left the village'),
                  child: Text(status == 'PENDING' ? 'Cancel request' : 'Leave village'),
                ),
              if (viewer?.canManage == true && v.status != 'REJECTED_DUPLICATE') ...[
                const SizedBox(height: 8),
                FilledButton.tonalIcon(
                  icon: const Icon(Icons.how_to_reg),
                  label: const Text('Membership requests & members'),
                  onPressed: () async {
                    await context.push('/villages/${v.id}/requests');
                    _load();
                  },
                ),
              ],
              if (v.status != 'REJECTED_DUPLICATE') ...[
                const SizedBox(height: 8),
                Wrap(spacing: 8, children: [
                  if (viewer?.adminRole == null && !(viewer?.hasPending('ADMIN_ACCESS') ?? false))
                    TextButton(onPressed: () => showAccessRequestSheet(context, v.id, 'ADMIN_ACCESS').then((_) => _load()), child: const Text('Request admin access')),
                  if (viewer?.adminRole != 'OWNER' && !(viewer?.hasPending('OWNERSHIP_DISPUTE') ?? false))
                    TextButton(onPressed: () => showAccessRequestSheet(context, v.id, 'OWNERSHIP_DISPUTE').then((_) => _load()), child: const Text('Report ownership issue')),
                ]),
              ],
            ],
          ],
        ),
      ),
    );
  }
}
