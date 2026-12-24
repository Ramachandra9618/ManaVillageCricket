import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../api/models.dart';
import '../api/repositories.dart';
import '../widgets/common.dart';

/// Village Admin screen: pending membership requests and current members.
class MembershipRequestsScreen extends StatelessWidget {
  final String villageId;
  const MembershipRequestsScreen({super.key, required this.villageId});

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Manage members'),
          bottom: const TabBar(tabs: [Tab(text: 'Requests'), Tab(text: 'Members')]),
        ),
        body: TabBarView(children: [
          _MemberList(villageId: villageId, status: 'PENDING'),
          _MemberList(villageId: villageId, status: 'APPROVED'),
        ]),
      ),
    );
  }
}

class _MemberList extends StatefulWidget {
  final String villageId;
  final String status;
  const _MemberList({required this.villageId, required this.status});

  @override
  State<_MemberList> createState() => _MemberListState();
}

class _MemberListState extends State<_MemberList> {
  List<Member>? _items;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final page = await context.read<VillageRepository>().members(widget.villageId, status: widget.status);
      if (mounted) setState(() => _items = page.items);
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    }
  }

  Future<void> _decide(Member m, String action) async {
    try {
      await context.read<VillageRepository>().decide(widget.villageId, m.membershipId, action);
      await _load();
    } catch (e) {
      setState(() => _error = errorText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_items == null) return Center(child: _error != null ? ErrorBanner(_error) : const CircularProgressIndicator());
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          ErrorBanner(_error),
          if (_items!.isEmpty)
            Padding(padding: const EdgeInsets.all(24), child: Text(widget.status == 'PENDING' ? 'No pending requests.' : 'No members yet.', textAlign: TextAlign.center)),
          ..._items!.map((m) => Card(
                child: ListTile(
                  title: Row(children: [Flexible(child: Text(m.displayName)), const SizedBox(width: 6), roleChip(m.adminRole)]),
                  subtitle: Text([
                    if (m.requestedAt != null) 'Requested ${DateFormat.yMMMd().format(m.requestedAt!)}',
                    if (m.requestMessage != null) '“${m.requestMessage}”',
                  ].join('\n')),
                  isThreeLine: m.requestMessage != null,
                  trailing: widget.status == 'PENDING'
                      ? Wrap(spacing: 4, children: [
                          IconButton.filled(tooltip: 'Approve', icon: const Icon(Icons.check), onPressed: () => _decide(m, 'APPROVE')),
                          IconButton.outlined(tooltip: 'Reject', icon: const Icon(Icons.close), onPressed: () => _decide(m, 'REJECT')),
                        ])
                      : (m.adminRole == null
                          ? PopupMenuButton<String>(
                              onSelected: (a) => _decide(m, a),
                              itemBuilder: (_) => const [PopupMenuItem(value: 'SUSPEND', child: Text('Suspend member'))],
                            )
                          : null),
                ),
              )),
        ],
      ),
    );
  }
}
