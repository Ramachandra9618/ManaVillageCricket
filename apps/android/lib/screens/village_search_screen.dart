import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../api/models.dart';
import '../api/repositories.dart';
import '../widgets/common.dart';

class VillageSearchScreen extends StatefulWidget {
  const VillageSearchScreen({super.key});

  @override
  State<VillageSearchScreen> createState() => _VillageSearchScreenState();
}

class _VillageSearchScreenState extends State<VillageSearchScreen> {
  final _q = TextEditingController();
  String? _stateCode;
  List<StateRef> _states = const [];
  final List<VillageSummary> _items = [];
  int _page = 1;
  bool _hasMore = false;
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final repo = context.read<VillageRepository>();
    repo.states().then((s) => mounted ? setState(() => _states = s) : null).catchError((_) => null);
    _search();
  }

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  Future<void> _search({bool more = false}) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = more ? _page + 1 : 1;
      final res = await context.read<VillageRepository>().search(q: _q.text.trim(), stateCode: _stateCode, page: page);
      setState(() {
        if (!more) _items.clear();
        _items.addAll(res.items);
        _page = res.page;
        _hasMore = res.hasMore;
      });
    } catch (e) {
      setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Find a village'),
        actions: [
          IconButton(key: const Key('leaderboardsAction'), tooltip: 'Leaderboards', icon: const Icon(Icons.leaderboard), onPressed: () => context.push('/leaderboards')),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
              child: Column(children: [
                TextField(
                  controller: _q,
                  textInputAction: TextInputAction.search,
                  decoration: InputDecoration(
                    labelText: 'Village name',
                    helperText: 'Spelling variations are matched',
                    suffixIcon: IconButton(icon: const Icon(Icons.search), onPressed: () => _search()),
                  ),
                  onSubmitted: (_) => _search(),
                ),
                const SizedBox(height: 8),
                DropdownButtonFormField<String?>(
                  initialValue: _stateCode,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'State'),
                  items: [
                    const DropdownMenuItem(value: null, child: Text('All states')),
                    ..._states.map((s) => DropdownMenuItem(value: s.code, child: Text(s.name))),
                  ],
                  onChanged: (v) {
                    setState(() => _stateCode = v);
                    _search();
                  },
                ),
              ]),
            ),
            ErrorBanner(_error),
            Expanded(
              child: _items.isEmpty && !_loading
                  ? const Center(child: Text('No villages found.'))
                  : ListView.builder(
                      itemCount: _items.length + (_hasMore ? 1 : 0),
                      itemBuilder: (context, i) {
                        if (i == _items.length) {
                          return Padding(
                            padding: const EdgeInsets.all(12),
                            child: OutlinedButton(onPressed: _loading ? null : () => _search(more: true), child: const Text('Load more')),
                          );
                        }
                        final v = _items[i];
                        return ListTile(
                          title: Text(v.name),
                          subtitle: Text('${v.place} · ${v.memberCount} members'),
                          trailing: v.status == 'ACTIVE' ? const Icon(Icons.chevron_right) : StatusChip(villageStatusLabels[v.status] ?? v.status),
                          onTap: () => context.push('/villages/${v.id}'),
                        );
                      },
                    ),
            ),
            if (_loading) const LinearProgressIndicator(),
          ],
        ),
      ),
    );
  }
}
