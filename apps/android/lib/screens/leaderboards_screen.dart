import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../api/models.dart';
import '../api/repositories.dart';
import '../api/stats_models.dart';
import '../api/stats_repository.dart';
import '../state/session.dart';
import '../widgets/common.dart';
import '../widgets/stats_widgets.dart';

/// Leaderboards by category, optionally for one village and one season. Entries open the player's profile.
class LeaderboardsScreen extends StatefulWidget {
  final String? villageId;
  final String? villageName;
  final String category;
  const LeaderboardsScreen({super.key, this.villageId, this.villageName, this.category = 'runs'});

  @override
  State<LeaderboardsScreen> createState() => _LeaderboardsScreenState();
}

class _LeaderboardsScreenState extends State<LeaderboardsScreen> {
  late String _category = leaderboardCategories.containsKey(widget.category) ? widget.category : 'runs';
  late String? _villageId = widget.villageId;
  int? _season;

  /// Village filter choices: the village the screen was opened for plus the viewer's villages.
  late final Map<String, String> _villages = {if (widget.villageId != null) widget.villageId!: widget.villageName ?? 'This village'};

  Leaderboard? _board;
  String? _error;
  bool _loading = true;
  int _request = 0;

  @override
  void initState() {
    super.initState();
    _load();
    _loadMyVillages();
  }

  Future<void> _loadMyVillages() async {
    if (context.read<SessionController>().status != SessionStatus.signedIn) return;
    try {
      final List<MyVillage> mine = await context.read<VillageRepository>().mine();
      if (!mounted) return;
      setState(() {
        for (final v in mine.where((v) => v.membershipStatus == 'APPROVED' || v.adminRole != null)) {
          _villages.putIfAbsent(v.village.id, () => v.village.name);
        }
      });
    } catch (_) {
      // Only used for the village filter; the leaderboard still shows.
    }
  }

  Future<void> _load() async {
    final id = ++_request;
    try {
      final b = await context.read<StatsRepository>().leaderboard(_category, villageId: _villageId, season: _season, limit: 50);
      if (mounted && id == _request) {
        setState(() {
          _board = b;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted && id == _request) setState(() => _error = errorText(e));
    } finally {
      if (mounted && id == _request) setState(() => _loading = false);
    }
  }

  void _change(VoidCallback fn) {
    setState(() {
      fn();
      _loading = true;
    });
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final b = _board;
    return Scaffold(
      appBar: AppBar(title: const Text('Leaderboards')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(12),
          children: [
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(children: [
                for (final c in leaderboardCategories.entries)
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(
                      key: Key('category-${c.key}'),
                      label: Text(c.value),
                      selected: _category == c.key,
                      onSelected: (_) {
                        if (_category != c.key) _change(() => _category = c.key);
                      },
                    ),
                  ),
              ]),
            ),
            const SizedBox(height: 8),
            Wrap(spacing: 12, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
              DropdownButton<String?>(
                key: const Key('villageFilter'),
                value: _villageId,
                items: [
                  const DropdownMenuItem<String?>(value: null, child: Text('All villages')),
                  for (final v in _villages.entries) DropdownMenuItem<String?>(value: v.key, child: Text(v.value)),
                ],
                onChanged: (v) {
                  if (v != _villageId) _change(() => _villageId = v);
                },
              ),
              SeasonChips(
                selected: _season,
                onSelected: (s) {
                  if (s != _season) _change(() => _season = s);
                },
              ),
            ]),
            if (b?.qualification != null) InfoBanner('Qualification: ${b!.qualification}', key: const Key('qualification')),
            ErrorBanner(_error),
            if (_loading) const Padding(padding: EdgeInsets.all(8), child: LinearProgressIndicator()),
            if (b != null && _error == null) ...[
              if (b.items.isEmpty)
                const Padding(
                  padding: EdgeInsets.all(24),
                  child: Text('No players qualify yet. Only completed, public matches count.', textAlign: TextAlign.center),
                ),
              for (final e in b.items) Card(child: LeaderboardTile(entry: e, category: b.category)),
            ],
          ],
        ),
      ),
    );
  }
}
