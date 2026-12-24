import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'api/api_client.dart';
import 'api/live_service.dart';
import 'api/match_repositories.dart';
import 'api/repositories.dart';
import 'api/scoring_repository.dart';
import 'api/stats_repository.dart';
import 'api/token_store.dart';
import 'config.dart';
import 'router.dart';
import 'state/session.dart';

void main() {
  final api = ApiClient(baseUrl: AppConfig.apiBaseUrl, tokens: SecureTokenStore());
  runApp(ManaVillageCricketApp(api: api));
}

class ManaVillageCricketApp extends StatefulWidget {
  final ApiClient api;
  const ManaVillageCricketApp({super.key, required this.api});

  @override
  State<ManaVillageCricketApp> createState() => _ManaVillageCricketAppState();
}

class _ManaVillageCricketAppState extends State<ManaVillageCricketApp> {
  late final AuthRepository auth = AuthRepository(widget.api);
  late final VillageRepository villages = VillageRepository(widget.api);
  late final PlayerRepository players = PlayerRepository(widget.api);
  late final TeamRepository teams = TeamRepository(widget.api);
  late final MatchRepository matches = MatchRepository(widget.api);
  late final NotificationRepository notifications = NotificationRepository(widget.api);
  late final ScoringRepository scoring = ScoringRepository(widget.api);
  late final StatsRepository stats = StatsRepository(widget.api);
  late final SessionController session = SessionController(auth);
  late final router = buildRouter(session);

  /// Live match updates over Socket.IO; connects only while a match screen is open.
  late final LiveUpdates live = SocketLiveService(
    socketFactory: () => SocketIoLiveSocket(SocketIoLiveSocket.urlFor(widget.api.baseUrl)),
    ticket: matches.liveTicket,
  );

  @override
  void dispose() {
    live.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        Provider.value(value: auth),
        Provider.value(value: villages),
        Provider.value(value: players),
        Provider.value(value: teams),
        Provider.value(value: matches),
        Provider.value(value: notifications),
        Provider.value(value: scoring),
        Provider.value(value: stats),
        Provider<LiveUpdates>.value(value: live),
        ChangeNotifierProvider.value(value: session),
      ],
      child: MaterialApp.router(
        title: 'Mana Village Cricket',
        debugShowCheckedModeBanner: false,
        theme: appTheme(Brightness.light),
        darkTheme: appTheme(Brightness.dark),
        routerConfig: router,
      ),
    );
  }
}

ThemeData appTheme(Brightness brightness) {
  final scheme = ColorScheme.fromSeed(seedColor: const Color(0xFF1F6F43), brightness: brightness);
  return ThemeData(
    colorScheme: scheme,
    useMaterial3: true,
    inputDecorationTheme: const InputDecorationTheme(border: OutlineInputBorder()),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48))),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size(0, 44))),
  );
}
