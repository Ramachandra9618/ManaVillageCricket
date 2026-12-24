import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

/// Connection to the live updates server, as shown to the user.
enum LiveConnection { connecting, live, offline }

/// Something changed in a match: refetch the score (and the details where shown).
/// [reason] is the server's reason, or `rejoined` after a (re)connect, when updates may have been missed.
class LiveEvent {
  final String matchId;
  final String reason;
  const LiveEvent(this.matchId, this.reason);

  static const rejoined = 'rejoined';

  @override
  String toString() => 'LiveEvent($matchId, $reason)';
}

/// Live match updates (Phase 5). Screens [watch] a match while they show it and refetch on every event.
abstract class LiveUpdates {
  ValueListenable<LiveConnection> get connection;

  /// Events for [matchId]. The match is joined while the stream has listeners and left when the last one cancels.
  Stream<LiveEvent> watch(String matchId);

  void dispose();
}

/// Used when no live service is available: never connected, so screens fall back to polling.
class NoLiveUpdates implements LiveUpdates {
  @override
  final ValueListenable<LiveConnection> connection = ValueNotifier(LiveConnection.offline);

  @override
  Stream<LiveEvent> watch(String matchId) => const Stream.empty();

  @override
  void dispose() {}
}

/// The small part of a Socket.IO client the live service uses (replaced by a fake in tests).
abstract class LiveSocket {
  bool get connected;
  void onConnect(void Function() handler);
  void onDisconnect(void Function() handler);
  void on(String event, void Function(dynamic data) handler);

  /// Emits [event] and completes with the server's acknowledgement.
  Future<dynamic> emitWithAck(String event, Object data);
  void connect();
  void dispose();
}

/// [LiveSocket] on `socket_io_client` (Socket.IO v4), namespace `/live`, websocket transport only.
/// The client reconnects by itself with exponential backoff (1 s up to 30 s).
class SocketIoLiveSocket implements LiveSocket {
  final io.Socket _socket;

  SocketIoLiveSocket(String url)
      : _socket = io.io(
          url,
          io.OptionBuilder()
              .setTransports(['websocket'])
              .disableAutoConnect()
              .enableForceNew()
              .enableReconnection()
              .setReconnectionDelay(1000)
              .setReconnectionDelayMax(30000)
              .build(),
        );

  /// The live namespace on the origin of [apiBaseUrl]: `http://10.0.2.2:4000/api/v1` → `http://10.0.2.2:4000/live`.
  static String urlFor(String apiBaseUrl) => '${Uri.parse(apiBaseUrl).origin}/live';

  @override
  bool get connected => _socket.connected;

  @override
  void onConnect(void Function() handler) => _socket.onConnect((_) => handler());

  @override
  void onDisconnect(void Function() handler) {
    _socket.onDisconnect((_) => handler());
    _socket.onConnectError((_) => handler());
  }

  @override
  void on(String event, void Function(dynamic data) handler) => _socket.on(event, handler);

  @override
  Future<dynamic> emitWithAck(String event, Object data) {
    final done = Completer<dynamic>();
    _socket.emitWithAck(event, data, ack: ([dynamic reply]) {
      if (!done.isCompleted) done.complete(reply is List && reply.isNotEmpty ? reply.first : reply);
    });
    return done.future;
  }

  @override
  void connect() => _socket.connect();

  @override
  void dispose() => _socket.dispose();
}

/// [LiveUpdates] over Socket.IO.
///
/// Connects when the first match is watched. On every (re)connect it fetches a fresh ticket for each watched match,
/// joins again (Socket.IO forgets rooms on reconnect) and then emits [LiveEvent.rejoined] so screens refetch and
/// catch up on anything they missed. Disconnects a little while after the last match is unwatched.
class SocketLiveService implements LiveUpdates {
  final LiveSocket Function() _newSocket;

  /// A fresh join ticket for the match (`POST /matches/:id/live-ticket`).
  final Future<String> Function(String matchId) _ticket;
  final Duration ackTimeout;
  final Duration idleDisconnect;
  final Duration retryJoinAfter;

  SocketLiveService({
    required LiveSocket Function() socketFactory,
    required Future<String> Function(String matchId) ticket,
    this.ackTimeout = const Duration(seconds: 10),
    this.idleDisconnect = const Duration(seconds: 20),
    this.retryJoinAfter = const Duration(seconds: 5),
  })  : _newSocket = socketFactory,
        _ticket = ticket;

  final ValueNotifier<LiveConnection> _connection = ValueNotifier(LiveConnection.offline);
  final Map<String, StreamController<LiveEvent>> _watched = {};
  final Map<String, Timer> _retries = {};
  LiveSocket? _socket;
  Timer? _idle;
  bool _disposed = false;

  /// Increases on every connect, so a join that finishes after a reconnect does not report for the old connection.
  int _generation = 0;

  @override
  ValueListenable<LiveConnection> get connection => _connection;

  /// Matches currently watched (for tests and diagnostics).
  Set<String> get watchedMatches => _watched.keys.toSet();

  @override
  Stream<LiveEvent> watch(String matchId) {
    final id = matchId.toLowerCase();
    final existing = _watched[id];
    if (existing != null) return existing.stream;
    late final StreamController<LiveEvent> controller;
    controller = StreamController<LiveEvent>.broadcast(
      onListen: () {
        _watched[id] = controller;
        _idle?.cancel();
        _idle = null;
        final socket = _ensureSocket();
        if (socket != null && socket.connected) unawaited(_join(id, _generation));
      },
      onCancel: () {
        if (_watched[id] == controller) _watched.remove(id);
        _retries.remove(id)?.cancel();
        final socket = _socket;
        if (socket != null && socket.connected) unawaited(_leave(socket, id));
        if (_watched.isEmpty) {
          _idle?.cancel();
          _idle = Timer(idleDisconnect, _closeSocket);
        }
        unawaited(controller.close());
      },
    );
    _watched[id] = controller;
    return controller.stream;
  }

  LiveSocket? _ensureSocket() {
    if (_disposed) return null;
    final existing = _socket;
    if (existing != null) return existing;
    final socket = _socket = _newSocket();
    socket.onConnect(() {
      if (!identical(socket, _socket)) return;
      _generation++;
      _connection.value = LiveConnection.live;
      final gen = _generation;
      for (final e in _watched.entries.toList()) {
        if (e.value.hasListener) unawaited(_join(e.key, gen));
      }
    });
    socket.onDisconnect(() {
      if (!identical(socket, _socket)) return;
      _generation++; // joins still in flight belong to the lost connection
      _connection.value = LiveConnection.offline;
    });
    socket.on('match:update', (data) {
      if (!identical(socket, _socket) || data is! Map) return;
      final id = (data['matchId'] as String?)?.toLowerCase();
      final controller = id == null ? null : _watched[id];
      if (controller != null && !controller.isClosed) controller.add(LiveEvent(id!, data['reason'] as String? ?? 'update'));
    });
    _connection.value = LiveConnection.connecting;
    socket.connect();
    return socket;
  }

  Future<void> _join(String id, int gen) async {
    _retries.remove(id)?.cancel();
    bool ok;
    try {
      final ticket = await _ticket(id);
      final socket = _socket;
      if (socket == null || !socket.connected || gen != _generation || !_watched.containsKey(id)) return;
      final reply = await socket.emitWithAck('match:join', {'ticket': ticket}).timeout(ackTimeout);
      ok = reply is Map && reply['ok'] == true;
    } catch (_) {
      ok = false;
    }
    if (gen != _generation || _disposed) return;
    final controller = _watched[id];
    if (controller == null || controller.isClosed) return;
    if (ok) {
      // Tell the screen to refetch: it may have missed updates while not joined.
      controller.add(LiveEvent(id, LiveEvent.rejoined));
    } else {
      // Ticket or join failed (network, or ticket expired): try again while still connected.
      _retries[id] = Timer(retryJoinAfter, () {
        if (_socket?.connected == true && gen == _generation && _watched.containsKey(id)) unawaited(_join(id, gen));
      });
    }
  }

  Future<void> _leave(LiveSocket socket, String id) async {
    try {
      await socket.emitWithAck('match:leave', {'matchId': id}).timeout(ackTimeout);
    } catch (_) {}
  }

  void _closeSocket() {
    _idle = null;
    if (_watched.isNotEmpty) return;
    _socket?.dispose();
    _socket = null;
    _generation++;
    _connection.value = LiveConnection.offline;
  }

  @override
  void dispose() {
    _disposed = true;
    _idle?.cancel();
    for (final t in _retries.values) {
      t.cancel();
    }
    _retries.clear();
    _socket?.dispose();
    _socket = null;
    for (final c in _watched.values.toList()) {
      unawaited(c.close());
    }
    _watched.clear();
    _connection.value = LiveConnection.offline;
  }
}
