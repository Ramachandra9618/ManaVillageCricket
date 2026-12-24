import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../api/models.dart';
import '../api/repositories.dart';
import '../state/session.dart';
import '../widgets/common.dart';

/// Shows a PIN reset code issued for a member, with instructions to pass it on in person.
Future<void> showPinResetCodeDialog(BuildContext context, PinResetCode r) {
  final expires = DateFormat.yMMMd().add_jm().format(r.expiresAt);
  return showDialog<void>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text('PIN reset code for ${r.displayName}'),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SelectableText(
          r.code,
          key: const Key('pinResetCode'),
          textAlign: TextAlign.center,
          style: Theme.of(ctx).textTheme.displaySmall?.copyWith(fontWeight: FontWeight.bold, letterSpacing: 6),
        ),
        const SizedBox(height: 16),
        Text(
          'Tell ${r.displayName} this code, in person or by phone. They tap Forgot PIN? on the login screen and enter their number, '
          'this code and a new PIN. It works once and expires $expires. Only give it to the person themselves.',
        ),
      ]),
      actions: [FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('Done'))],
    ),
  );
}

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

  /// Village admin: issue a one-time PIN reset code for a member who forgot their PIN.
  Future<void> _resetPin(Member m) async {
    setState(() => _error = null);
    try {
      final r = await context.read<VillageRepository>().issuePinReset(widget.villageId, m.userId);
      if (mounted) await showPinResetCodeDialog(context, r);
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
    final myId = context.watch<SessionController>().me?.user.id;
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
                      : Row(mainAxisSize: MainAxisSize.min, children: [
                          // Nobody resets their own PIN or the owner's here; the server explains any other refusal.
                          if (m.userId != myId && m.adminRole != 'OWNER')
                            TextButton(key: Key('resetPin-${m.userId}'), onPressed: () => _resetPin(m), child: const Text('Reset PIN')),
                          if (m.adminRole == null)
                            PopupMenuButton<String>(
                              onSelected: (a) => _decide(m, a),
                              itemBuilder: (_) => const [PopupMenuItem(value: 'SUSPEND', child: Text('Suspend member'))],
                            ),
                        ]),
                ),
              )),
        ],
      ),
    );
  }
}
