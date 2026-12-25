import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../api/models.dart';
import '../api/repositories.dart';
import '../widgets/common.dart';

/// Whether the viewer may add someone else to the village player list.
bool canAddOtherPlayers(VillageDetail v) {
  if (v.status != 'ACTIVE') return false;
  final viewer = v.viewer;
  if (viewer == null) return false;
  return viewer.canManage || (viewer.membershipStatus == 'APPROVED' && v.membersCanAddPlayers);
}

/// The village's shared player list with name search and a role filter.
class VillagePlayersScreen extends StatefulWidget {
  final String villageId;
  const VillagePlayersScreen({super.key, required this.villageId});

  @override
  State<VillagePlayersScreen> createState() => _VillagePlayersScreenState();
}

class _VillagePlayersScreenState extends State<VillagePlayersScreen> {
  final _q = TextEditingController();
  Timer? _debounce;
  String? _role;
  VillageDetail? _village;
  List<PlayerListItem>? _items;
  int _total = 0;
  String? _error;
  int _request = 0;

  @override
  void initState() {
    super.initState();
    context.read<VillageRepository>().get(widget.villageId).then((v) {
      if (mounted) setState(() => _village = v);
    }).catchError((_) {});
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
      final page = await context.read<PlayerRepository>().listForVillage(widget.villageId, q: _q.text, role: _role);
      if (mounted && id == _request) {
        setState(() {
          _items = page.items;
          _total = page.total;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted && id == _request) setState(() => _error = errorText(e));
    }
  }

  void _onSearch(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), _load);
  }

  @override
  Widget build(BuildContext context) {
    final v = _village;
    final canAdd = v != null && canAddOtherPlayers(v);
    return Scaffold(
      appBar: AppBar(title: Text(v == null ? 'Players' : '${v.name} players')),
      floatingActionButton: canAdd
          ? FloatingActionButton.extended(
              key: const Key('addPlayerFab'),
              icon: const Icon(Icons.person_add),
              label: const Text('Add player'),
              onPressed: () async {
                await context.push('/villages/${widget.villageId}/players/new');
                _load();
              },
            )
          : null,
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
          child: TextField(
            key: const Key('playerSearch'),
            controller: _q,
            onChanged: _onSearch,
            textInputAction: TextInputAction.search,
            decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search players by name'),
          ),
        ),
        SizedBox(
          height: 48,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            children: [
              for (final r in [null, ...playerRoles])
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(r == null ? 'All' : roleLabel(r)),
                    selected: _role == r,
                    onSelected: (_) {
                      setState(() => _role = r);
                      _load();
                    },
                  ),
                ),
            ],
          ),
        ),
        if (_error != null) Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: ErrorBanner(_error)),
        Expanded(child: _list()),
      ]),
    );
  }

  Widget _list() {
    final items = _items;
    if (items == null) return _error == null ? const Center(child: CircularProgressIndicator()) : const SizedBox.shrink();
    if (items.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(_q.text.trim().isEmpty && _role == null ? 'No players registered in this village yet.' : 'No players match your search.', textAlign: TextAlign.center),
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.builder(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 88),
        itemCount: items.length + 1,
        itemBuilder: (context, i) {
          if (i == 0) return Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Text('$_total player${_total == 1 ? '' : 's'}', style: Theme.of(context).textTheme.labelMedium));
          final p = items[i - 1];
          return Card(
            child: ListTile(
              leading: JerseyAvatar(number: p.jerseyNumber, name: p.displayName, photoUrl: p.photoUrl),
              title: Text(p.displayName),
              subtitle: Text(p.teams.isEmpty ? 'No team' : p.teams.map((t) => t.name).join(', ')),
              trailing: StatusChip(p.roleLabel),
              onTap: () async {
                await context.push('/players/${p.id}');
                _load();
              },
            ),
          );
        },
      ),
    );
  }
}
