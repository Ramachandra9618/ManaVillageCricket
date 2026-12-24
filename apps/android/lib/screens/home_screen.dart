import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../api/match_models.dart';
import '../api/match_repositories.dart';
import '../api/models.dart';
import '../api/repositories.dart';
import '../state/session.dart';
import '../widgets/common.dart';
import '../widgets/match_widgets.dart';
import 'notifications_screen.dart';

/// Home dashboard: the user's villages and quick actions.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late Future<List<MyVillage>> _future;
  late Future<List<TeamSummary>> _teams;
  late Future<List<PlayerListItem>> _players;
  late Future<List<MatchSummary>> _matches;
  final _bell = GlobalKey<NotificationBellState>();

  @override
  void initState() {
    super.initState();
    _fetch();
  }

  void _fetch() {
    _future = context.read<VillageRepository>().mine();
    _teams = context.read<TeamRepository>().mine();
    _players = context.read<PlayerRepository>().mine();
    _matches = context.read<MatchRepository>().list(mine: true, when: 'UPCOMING', limit: 5).then((p) => p.items);
  }

  Future<void> _reload() async {
    setState(_fetch);
    _bell.currentState?.refresh();
    await Future.wait([_future, _teams, _players, _matches].map((f) => f.then((_) {}, onError: (_) {})));
  }

  Future<void> _open(String location) async {
    await context.push(location);
    _reload();
  }

  Widget _loading() => const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()));

  Widget _myTeams() => FutureBuilder<List<TeamSummary>>(
        future: _teams,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return _loading();
          if (snap.hasError) return ErrorBanner(errorText(snap.error!));
          final list = snap.data!;
          if (list.isEmpty) {
            return const Card(
              child: Padding(
                padding: EdgeInsets.all(16),
                child: Text('You are not in a team yet. Open your village to create a team or ask a team owner to add you.'),
              ),
            );
          }
          return Column(
            key: const Key('myTeams'),
            children: list
                .map((t) => Card(
                      child: ListTile(
                        leading: const Icon(Icons.groups),
                        title: Text(t.name),
                        subtitle: Text('${t.villageName} · ${t.playerCount} player${t.playerCount == 1 ? '' : 's'}${t.captain != null ? ' · Captain: ${t.captain!.displayName}' : ''}'),
                        trailing: t.isOwner == true ? const StatusChip('Owner', color: Colors.blue) : null,
                        onTap: () => _open('/teams/${t.id}'),
                      ),
                    ))
                .toList(),
          );
        },
      );

  Widget _myMatches() => FutureBuilder<List<MatchSummary>>(
        future: _matches,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return _loading();
          if (snap.hasError) return ErrorBanner(errorText(snap.error!));
          final list = [...snap.data!]..sort((a, b) => (b.awaitingMyResponse ? 1 : 0) - (a.awaitingMyResponse ? 1 : 0));
          if (list.isEmpty) {
            return const Card(child: Padding(padding: EdgeInsets.all(16), child: Text('No upcoming matches for your teams.')));
          }
          return Column(key: const Key('myMatches'), children: list.map((m) => MatchCard(match: m, onTap: () => _open('/matches/${m.id}'))).toList());
        },
      );

  Widget _myPlayers() => FutureBuilder<List<PlayerListItem>>(
        future: _players,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return _loading();
          if (snap.hasError) return ErrorBanner(errorText(snap.error!));
          final list = snap.data!;
          if (list.isEmpty) {
            return const Card(
              child: Padding(
                padding: EdgeInsets.all(16),
                child: Text('No player profile yet. Open a village you are a member of and tap "Register myself as a player".'),
              ),
            );
          }
          return Column(
            key: const Key('myPlayers'),
            children: list
                .map((p) => Card(
                      child: ListTile(
                        leading: JerseyAvatar(number: p.jerseyNumber, name: p.displayName),
                        title: Text(p.village?.name ?? p.displayName),
                        subtitle: Text([p.roleLabel, if (p.teams.isNotEmpty) p.teams.map((t) => t.name).join(', ') else 'No team'].join(' · ')),
                        onTap: () => _open('/players/${p.id}'),
                      ),
                    ))
                .toList(),
          );
        },
      );

  @override
  Widget build(BuildContext context) {
    final me = context.watch<SessionController>().me;
    final firstName = (me?.user.fullName ?? '').split(' ').first;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Mana Village Cricket'),
        actions: [NotificationBell(key: _bell), IconButton(tooltip: 'Profile & settings', icon: const Icon(Icons.account_circle), onPressed: () => context.push('/profile'))],
      ),
      floatingActionButton: FloatingActionButton.extended(
        icon: const Icon(Icons.add_location_alt),
        label: const Text('Register village'),
        onPressed: () async {
          await context.push('/villages/new');
          _reload();
        },
      ),
      body: RefreshIndicator(
        onRefresh: _reload,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text('Namaste${firstName.isEmpty ? '' : ', $firstName'}', style: Theme.of(context).textTheme.headlineSmall),
            const SizedBox(height: 12),
            Row(children: [
              Expanded(
                child: OutlinedButton.icon(
                  icon: const Icon(Icons.search),
                  label: const Text('Find a village'),
                  onPressed: () async {
                    await context.push('/villages');
                    _reload();
                  },
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton.icon(
                  key: const Key('homeLeaderboards'),
                  icon: const Icon(Icons.leaderboard),
                  label: const Text('Leaderboards'),
                  onPressed: () => context.push('/leaderboards'),
                ),
              ),
            ]),
            const SizedBox(height: 20),
            Text('Matches', style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(
                child: OutlinedButton.icon(
                  key: const Key('homeMatches'),
                  icon: const Icon(Icons.sports_cricket),
                  label: const Text('All matches'),
                  onPressed: () => _open('/matches'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: FilledButton.icon(
                  key: const Key('homeCreateMatch'),
                  style: FilledButton.styleFrom(minimumSize: const Size(0, 44)),
                  icon: const Icon(Icons.add),
                  label: const Text('Create match'),
                  onPressed: () => _open('/matches/new'),
                ),
              ),
            ]),
            _myMatches(),
            const SizedBox(height: 20),
            Text('My villages', style: Theme.of(context).textTheme.titleMedium),
            FutureBuilder<List<MyVillage>>(
              future: _future,
              builder: (context, snap) {
                if (snap.connectionState != ConnectionState.done) return const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()));
                if (snap.hasError) return ErrorBanner(errorText(snap.error!));
                final list = snap.data!;
                if (list.isEmpty) {
                  return const Card(
                    child: Padding(
                      padding: EdgeInsets.all(16),
                      child: Text("You haven't joined a village yet. Search for your village and request membership, or register it if it isn't listed."),
                    ),
                  );
                }
                return Column(
                  children: list
                      .map((v) => Card(
                            child: ListTile(
                              title: Text(v.village.name),
                              subtitle: Text('${v.village.mandal}, ${v.village.district}, ${v.village.stateName}'),
                              trailing: Wrap(spacing: 4, children: [
                                roleChip(v.adminRole),
                                if (v.membershipStatus != null && v.adminRole == null) StatusChip(membershipLabels[v.membershipStatus] ?? v.membershipStatus!),
                              ]),
                              onTap: () async {
                                await context.push('/villages/${v.village.id}');
                                _reload();
                              },
                            ),
                          ))
                      .toList(),
                );
              },
            ),
            const SizedBox(height: 20),
            Text('My teams', style: Theme.of(context).textTheme.titleMedium),
            _myTeams(),
            const SizedBox(height: 20),
            Text('My player profiles', style: Theme.of(context).textTheme.titleMedium),
            _myPlayers(),
          ],
        ),
      ),
    );
  }
}
