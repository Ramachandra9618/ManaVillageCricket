import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:provider/provider.dart';

import '../api/live_service.dart';

/// The app's [LiveUpdates], or [NoLiveUpdates] (polling only) when none is provided.
LiveUpdates liveUpdatesOf(BuildContext context) {
  try {
    return Provider.of<LiveUpdates>(context, listen: false);
  } on ProviderNotFoundException {
    return _noLive;
  }
}

final LiveUpdates _noLive = NoLiveUpdates();

/// Why a screen is asked to refetch.
enum RefreshCause { update, poll, resume }

/// Keeps one match screen up to date: refetches on every live update (and after a rejoin), polls as a fallback
/// ([offlineEvery] while not connected, [liveEvery] while connected) and refetches when the app comes back
/// to the foreground. Bursts are coalesced: while a fetch runs, further triggers schedule exactly one more.
class LiveRefresher {
  final LiveUpdates live;
  final String matchId;

  /// Fetches and shows the new state. [cause] is [RefreshCause.update] if any coalesced trigger was an update.
  final Future<void> Function(RefreshCause cause) refresh;

  /// Whether the fallback poll should run now (e.g. only while the match is in play).
  final bool Function() shouldPoll;
  final Duration offlineEvery;
  final Duration liveEvery;

  LiveRefresher({
    required this.live,
    required this.matchId,
    required this.refresh,
    bool Function()? shouldPoll,
    this.offlineEvery = const Duration(seconds: 10),
    this.liveEvery = const Duration(seconds: 30),
  }) : shouldPoll = shouldPoll ?? _always;

  static bool _always() => true;

  StreamSubscription<LiveEvent>? _sub;
  AppLifecycleListener? _lifecycle;
  Timer? _poll;
  bool _running = false;
  bool _disposed = false;
  RefreshCause? _pending;

  /// Starts listening; does not fetch (the screen does its first load itself).
  void start() {
    _sub = live.watch(matchId).listen((_) => trigger(RefreshCause.update));
    live.connection.addListener(_reschedule);
    _lifecycle = AppLifecycleListener(onResume: () => trigger(RefreshCause.resume));
    _reschedule();
  }

  /// The poll interval for the current connection state.
  Duration get pollEvery => live.connection.value == LiveConnection.live ? liveEvery : offlineEvery;

  /// Restarts the fallback poll (after the connection state or the match status changed).
  void _reschedule() {
    if (_disposed) return;
    _poll?.cancel();
    _poll = Timer.periodic(pollEvery, (_) {
      if (shouldPoll()) trigger(RefreshCause.poll);
    });
  }

  /// Refetches now, or once more after the fetch in flight.
  void trigger(RefreshCause cause) {
    if (_disposed) return;
    if (_running) {
      _pending = _pending == RefreshCause.update || cause == RefreshCause.update ? RefreshCause.update : cause;
      return;
    }
    unawaited(_run(cause));
  }

  Future<void> _run(RefreshCause cause) async {
    _running = true;
    try {
      await refresh(cause);
    } catch (_) {
      // The screen shows its own errors; the next update or poll tries again.
    } finally {
      _running = false;
    }
    final next = _pending;
    _pending = null;
    if (next != null && !_disposed) unawaited(_run(next));
  }

  void dispose() {
    _disposed = true;
    _poll?.cancel();
    _lifecycle?.dispose();
    live.connection.removeListener(_reschedule);
    unawaited(_sub?.cancel());
  }
}
