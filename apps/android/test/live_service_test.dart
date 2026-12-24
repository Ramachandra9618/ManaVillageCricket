import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mana_village_cricket/api/live_service.dart';
import 'package:mana_village_cricket/state/live_refresher.dart';

/// A scripted Socket.IO client: the test decides when it connects, drops, and what the server answers.
class FakeSocket implements LiveSocket {
  final emits = <(String, Object)>[];
  dynamic Function(String event, Object data) reply = (event, data) => {'ok': true};
  void Function()? _onConnect;
  void Function()? _onDisconnect;
  final _handlers = <String, void Function(dynamic)>{};
  bool connectCalled = false;
  bool disposed = false;

  @override
  bool connected = false;

  @override
  void onConnect(void Function() handler) => _onConnect = handler;

  @override
  void onDisconnect(void Function() handler) => _onDisconnect = handler;

  @override
  void on(String event, void Function(dynamic data) handler) => _handlers[event] = handler;

  @override
  Future<dynamic> emitWithAck(String event, Object data) async {
    emits.add((event, data));
    return reply(event, data);
  }

  @override
  void connect() => connectCalled = true;

  @override
  void dispose() {
    disposed = true;
    connected = false;
  }

  void serverConnected() {
    connected = true;
    _onConnect?.call();
  }

  void serverDropped() {
    connected = false;
    _onDisconnect?.call();
  }

  void serverEmits(String event, Object data) => _handlers[event]?.call(data);

  List<Object> sent(String event) => emits.where((e) => e.$1 == event).map((e) => e.$2).toList();
}

/// Lets queued microtasks and zero-delay futures run.
Future<void> settle() => Future<void>.delayed(Duration.zero);

/// A [LiveUpdates] the test drives directly.
class FakeLive implements LiveUpdates {
  final ValueNotifier<LiveConnection> state = ValueNotifier(LiveConnection.offline);
  final _controllers = <String, StreamController<LiveEvent>>{};

  @override
  ValueListenable<LiveConnection> get connection => state;

  @override
  Stream<LiveEvent> watch(String matchId) => (_controllers[matchId] ??= StreamController<LiveEvent>.broadcast()).stream;

  void update(String matchId, [String reason = 'BALL']) => _controllers[matchId]?.add(LiveEvent(matchId, reason));

  @override
  void dispose() {}
}

void main() {
  group('SocketLiveService', () {
    late List<FakeSocket> sockets;
    late List<String> ticketsFor;
    late SocketLiveService service;
    var ticketNo = 0;

    setUp(() {
      sockets = [];
      ticketsFor = [];
      service = SocketLiveService(
        socketFactory: () {
          final s = FakeSocket();
          sockets.add(s);
          return s;
        },
        ticket: (id) async {
          ticketsFor.add(id);
          return 'ticket-${++ticketNo}';
        },
        idleDisconnect: const Duration(milliseconds: 20),
        retryJoinAfter: const Duration(milliseconds: 20),
      );
    });

    tearDown(() => service.dispose());

    test('connects lazily, joins with a fresh ticket, and forwards only that match\'s updates', () async {
      expect(sockets, isEmpty);
      expect(service.connection.value, LiveConnection.offline);

      final events = <LiveEvent>[];
      final sub = service.watch('m1').listen(events.add);
      expect(sockets.single.connectCalled, isTrue);
      expect(service.connection.value, LiveConnection.connecting);

      sockets.single.serverConnected();
      await settle();
      expect(service.connection.value, LiveConnection.live);
      expect(ticketsFor, ['m1']);
      expect(sockets.single.sent('match:join'), [
        {'ticket': 'ticket-$ticketNo'}
      ]);
      expect(events.map((e) => e.reason), [LiveEvent.rejoined]); // refetch after joining

      sockets.single.serverEmits('match:update', {'matchId': 'm1', 'reason': 'BALL', 'at': '2026-12-24T10:00:00Z'});
      sockets.single.serverEmits('match:update', {'matchId': 'other', 'reason': 'BALL', 'at': '2026-12-24T10:00:00Z'});
      await settle();
      expect(events.map((e) => e.reason), [LiveEvent.rejoined, 'BALL']);
      await sub.cancel();
    });

    test('on every reconnect it fetches a new ticket, joins again and asks listeners to refetch', () async {
      final events = <LiveEvent>[];
      final sub = service.watch('m1').listen(events.add);
      final socket = sockets.single;
      socket.serverConnected();
      await settle();
      final firstTicket = (socket.sent('match:join').single as Map)['ticket'];

      socket.serverDropped();
      expect(service.connection.value, LiveConnection.offline);
      socket.serverConnected(); // socket.io reconnected by itself; the server forgot our rooms
      await settle();

      expect(service.connection.value, LiveConnection.live);
      expect(ticketsFor, ['m1', 'm1']);
      final joins = socket.sent('match:join');
      expect(joins, hasLength(2));
      expect((joins.last as Map)['ticket'], isNot(firstTicket));
      expect(events.where((e) => e.reason == LiveEvent.rejoined), hasLength(2));
      expect(sockets, hasLength(1)); // the same client reconnects
      await sub.cancel();
    });

    test('a refused join is retried while connected', () async {
      final events = <LiveEvent>[];
      final sub = service.watch('m1').listen(events.add);
      final socket = sockets.single;
      var refuse = true;
      socket.reply = (event, data) => event == 'match:join' ? (refuse ? {'ok': false, 'error': 'INVALID_TICKET'} : {'ok': true, 'matchId': 'm1'}) : {'ok': true};
      socket.serverConnected();
      await settle();
      expect(events, isEmpty);

      refuse = false;
      await Future<void>.delayed(const Duration(milliseconds: 60));
      expect(socket.sent('match:join'), hasLength(2));
      expect(events.map((e) => e.reason), [LiveEvent.rejoined]);

      await sub.cancel();
    });

    test('a ticket that arrives after the connection dropped is not used', () async {
      final slow = Completer<String>();
      final svc = SocketLiveService(socketFactory: () => sockets.first, ticket: (_) => slow.future);
      sockets.add(FakeSocket());
      final socket = sockets.first;
      final events = <LiveEvent>[];
      final sub = svc.watch('m2').listen(events.add);
      socket.serverConnected();
      socket.serverDropped();
      slow.complete('late');
      await settle();
      expect(socket.sent('match:join'), isEmpty);
      expect(events, isEmpty);
      await sub.cancel();
      svc.dispose();
    });

    test('several watchers share one join; the match is left after the last one and the socket closes when idle', () async {
      final a = service.watch('m1').listen((_) {});
      final b = service.watch('m1').listen((_) {});
      final socket = sockets.single;
      socket.serverConnected();
      await settle();
      expect(socket.sent('match:join'), hasLength(1));

      await a.cancel();
      expect(socket.sent('match:leave'), isEmpty);
      await b.cancel();
      await settle();
      expect(socket.sent('match:leave'), [
        {'matchId': 'm1'}
      ]);
      expect(service.watchedMatches, isEmpty);

      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(socket.disposed, isTrue);
      expect(service.connection.value, LiveConnection.offline);

      // Watching again opens a new connection.
      final c = service.watch('m1').listen((_) {});
      expect(sockets, hasLength(2));
      await c.cancel();
    });

    test('the socket URL is the API origin plus the /live namespace', () {
      expect(SocketIoLiveSocket.urlFor('http://10.0.2.2:4000/api/v1'), 'http://10.0.2.2:4000/live');
      expect(SocketIoLiveSocket.urlFor('https://api.example.com/api/v1'), 'https://api.example.com/live');
    });
  });

  group('LiveRefresher', () {
    TestWidgetsFlutterBinding.ensureInitialized();

    test('coalesces bursts: one fetch in flight plus exactly one more', () async {
      final live = FakeLive();
      final gates = <Completer<void>>[];
      final causes = <RefreshCause>[];
      final r = LiveRefresher(
        live: live,
        matchId: 'm1',
        refresh: (cause) {
          causes.add(cause);
          final c = Completer<void>();
          gates.add(c);
          return c.future;
        },
      )..start();

      for (var i = 0; i < 5; i++) {
        live.update('m1');
      }
      await settle();
      expect(causes, hasLength(1));
      gates.single.complete();
      await settle();
      expect(causes, [RefreshCause.update, RefreshCause.update]);
      live.update('m1');
      await settle();
      expect(causes, hasLength(2)); // still in flight: queued
      gates[1].complete();
      await settle();
      expect(causes, hasLength(3));
      gates[2].complete();
      await settle();
      expect(causes, hasLength(3));
      r.dispose();
    });

    test('polls every 10 s while offline and every 30 s while connected', () {
      final live = FakeLive();
      final r = LiveRefresher(live: live, matchId: 'm1', refresh: (_) async {})..start();
      expect(r.pollEvery, const Duration(seconds: 10));
      live.state.value = LiveConnection.live;
      expect(r.pollEvery, const Duration(seconds: 30));
      live.state.value = LiveConnection.connecting;
      expect(r.pollEvery, const Duration(seconds: 10));
      r.dispose();
    });

    test('a failing refresh does not stop later ones', () async {
      final live = FakeLive();
      var calls = 0;
      final r = LiveRefresher(
        live: live,
        matchId: 'm1',
        refresh: (_) async {
          calls++;
          throw Exception('offline');
        },
      )..start();
      live.update('m1');
      await settle();
      live.update('m1');
      await settle();
      expect(calls, 2);
      r.dispose();
    });
  });
}
