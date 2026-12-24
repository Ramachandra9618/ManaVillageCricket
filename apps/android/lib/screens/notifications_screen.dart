import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../api/match_models.dart';
import '../api/match_repositories.dart';
import '../widgets/common.dart';

/// Bell icon with the unread count; opens the notifications screen.
class NotificationBell extends StatefulWidget {
  const NotificationBell({super.key});

  @override
  State<NotificationBell> createState() => NotificationBellState();
}

class NotificationBellState extends State<NotificationBell> {
  int _unread = 0;

  @override
  void initState() {
    super.initState();
    refresh();
  }

  /// Reloads the unread count (failures keep the last value).
  Future<void> refresh() async {
    try {
      final n = await context.read<NotificationRepository>().unreadCount();
      if (mounted) setState(() => _unread = n);
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    return IconButton(
      key: const Key('notificationBell'),
      tooltip: _unread > 0 ? 'Notifications ($_unread unread)' : 'Notifications',
      icon: Badge(
        key: const Key('unreadBadge'),
        isLabelVisible: _unread > 0,
        label: Text(_unread > 99 ? '99+' : '$_unread'),
        child: const Icon(Icons.notifications_outlined),
      ),
      onPressed: () async {
        await context.push('/notifications');
        refresh();
      },
    );
  }
}

/// The user's notifications, newest first. Tapping one marks it read and opens its match.
class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  final _items = <AppNotification>[];
  int _unread = 0;
  int _page = 1;
  bool _hasMore = false;
  bool _loading = true;
  String? _error;

  NotificationRepository get _repo => context.read<NotificationRepository>();

  @override
  void initState() {
    super.initState();
    _load(reset: true);
  }

  Future<void> _load({bool reset = false}) async {
    if (reset) _page = 1;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final p = await _repo.list(page: _page);
      if (!mounted) return;
      setState(() {
        if (reset) _items.clear();
        _items.addAll(p.items);
        _unread = p.unread;
        _hasMore = p.hasMore;
        _page = p.page + 1;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _open(AppNotification n) async {
    if (!n.read) {
      try {
        final left = await _repo.markRead([n.id]);
        if (!mounted) return;
        setState(() {
          final i = _items.indexWhere((x) => x.id == n.id);
          if (i >= 0) _items[i] = n.markedRead();
          _unread = left;
        });
      } catch (e) {
        if (mounted) setState(() => _error = errorText(e));
      }
    }
    final target = n.matchLocation;
    if (target != null && mounted) await context.push(target);
  }

  Future<void> _markAll() async {
    try {
      final left = await _repo.markRead();
      if (!mounted) return;
      setState(() {
        for (var i = 0; i < _items.length; i++) {
          _items[i] = _items[i].markedRead();
        }
        _unread = left;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    }
  }

  String _when(DateTime? d) {
    if (d == null) return '';
    final diff = DateTime.now().difference(d);
    if (diff.inMinutes < 1) return 'just now';
    if (diff.inHours < 1) return '${diff.inMinutes} min ago';
    if (diff.inDays < 1) return '${diff.inHours} h ago';
    return DateFormat('d MMM, h:mm a').format(d);
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(_unread > 0 ? 'Notifications ($_unread)' : 'Notifications'),
        actions: [
          TextButton(key: const Key('markAllRead'), onPressed: _unread == 0 ? null : _markAll, child: const Text('Mark all read')),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => _load(reset: true),
        child: ListView(
          children: [
            if (_error != null) Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: ErrorBanner(_error)),
            if (!_loading && _items.isEmpty && _error == null) const Padding(padding: EdgeInsets.all(32), child: Center(child: Text('No notifications yet.'))),
            ..._items.map((n) => ListTile(
                  key: Key('notification-${n.id}'),
                  tileColor: n.read ? null : scheme.primaryContainer.withValues(alpha: 0.35),
                  leading: Icon(n.read ? Icons.notifications_none : Icons.notifications_active, color: n.read ? null : scheme.primary),
                  title: Text(n.title, style: TextStyle(fontWeight: n.read ? FontWeight.normal : FontWeight.w700)),
                  subtitle: Text([if (n.body != null && n.body!.isNotEmpty) n.body!, _when(n.createdAt)].join('\n')),
                  isThreeLine: n.body != null && n.body!.isNotEmpty,
                  onTap: () => _open(n),
                )),
            if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
            if (!_loading && _hasMore) TextButton(onPressed: _load, child: const Text('Load more')),
          ],
        ),
      ),
    );
  }
}
