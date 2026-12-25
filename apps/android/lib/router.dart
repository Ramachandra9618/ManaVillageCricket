import 'package:go_router/go_router.dart';

import 'screens/home_screen.dart';
import 'screens/profile_photo.dart';
import 'screens/leaderboards_screen.dart';
import 'screens/login_screen.dart';
import 'screens/match_create_screen.dart';
import 'screens/match_details_screen.dart';
import 'screens/matches_screen.dart';
import 'screens/membership_requests_screen.dart';
import 'screens/notifications_screen.dart';
import 'screens/otp_screen.dart';
import 'screens/player_form_screen.dart';
import 'screens/player_profile_screen.dart';
import 'screens/profile_screen.dart';
import 'screens/scorecard_screen.dart';
import 'screens/scoring_screen.dart';
import 'screens/set_pin_screen.dart';
import 'screens/splash_screen.dart';
import 'screens/squad_picker_screen.dart';
import 'screens/team_create_screen.dart';
import 'screens/team_details_screen.dart';
import 'screens/village_details_screen.dart';
import 'screens/village_players_screen.dart';
import 'screens/village_register_screen.dart';
import 'screens/village_search_screen.dart';
import 'state/session.dart';

GoRouter buildRouter(SessionController session) {
  return GoRouter(
    initialLocation: '/splash',
    refreshListenable: session,
    redirect: (context, state) {
      final loc = state.matchedLocation;
      final publicRoutes = {'/login', '/otp', '/villages', '/leaderboards'};
      // Villages, players and teams can be browsed without logging in; creating and editing needs a session.
      final isBrowse = loc.startsWith('/villages/') || loc.startsWith('/players/') || loc.startsWith('/teams/');
      // Match lists, match details and scorecards are public too; creating a match, picking squads and scoring need a session.
      final isMatchBrowse = loc == '/matches' || RegExp(r'^/matches/[^/]+(/scorecard)?$').hasMatch(loc);
      final isPublic = publicRoutes.contains(loc) ||
          (isBrowse && !loc.endsWith('/new') && !loc.endsWith('/edit') && !loc.endsWith('/requests')) ||
          (isMatchBrowse && loc != '/matches/new');
      switch (session.status) {
        case SessionStatus.unknown:
          return loc == '/splash' ? null : '/splash';
        case SessionStatus.signedOut:
          return isPublic ? null : '/login';
        case SessionStatus.signedIn:
          // First a login PIN (new users, "Forgot PIN", existing users without one), then the profile.
          if (session.needsPin) return loc == '/set-pin' ? null : '/set-pin';
          if (!session.profileComplete && loc != '/profile') return '/profile?welcome=1';
          if (session.offerPhoto) return loc == '/welcome/photo' ? null : '/welcome/photo';
          if (loc == '/splash' || loc == '/login' || loc == '/otp' || loc == '/set-pin') return '/home';
          return null;
      }
    },
    routes: [
      GoRoute(path: '/splash', builder: (_, _) => const SplashScreen()),
      GoRoute(path: '/login', builder: (_, _) => const LoginScreen()),
      GoRoute(
        path: '/otp',
        builder: (_, s) {
          final extra = s.extra as Map<String, Object?>? ?? const {};
          return OtpScreen(
            phone: extra['phone'] as String? ?? '',
            devOtp: extra['devOtp'] as String?,
            resendAfter: extra['resendAfter'] as int? ?? 30,
            forgot: extra['forgot'] as bool? ?? false,
          );
        },
      ),
      GoRoute(path: '/set-pin', builder: (_, _) => const SetPinScreen()),
      GoRoute(path: '/home', builder: (_, _) => const HomeScreen()),
      GoRoute(path: '/welcome/photo', builder: (_, _) => const WelcomePhotoScreen()),
      GoRoute(path: '/profile', builder: (_, s) => ProfileScreen(welcome: s.uri.queryParameters['welcome'] == '1')),
      GoRoute(path: '/villages', builder: (_, _) => const VillageSearchScreen()),
      GoRoute(path: '/villages/new', builder: (_, _) => const VillageRegisterScreen()),
      GoRoute(path: '/villages/:id', builder: (_, s) => VillageDetailsScreen(villageId: s.pathParameters['id']!)),
      GoRoute(path: '/villages/:id/requests', builder: (_, s) => MembershipRequestsScreen(villageId: s.pathParameters['id']!)),
      GoRoute(path: '/villages/:id/players', builder: (_, s) => VillagePlayersScreen(villageId: s.pathParameters['id']!)),
      GoRoute(
        path: '/villages/:id/players/new',
        builder: (_, s) => PlayerFormScreen(villageId: s.pathParameters['id']!, self: s.uri.queryParameters['self'] == '1'),
      ),
      GoRoute(path: '/villages/:id/teams/new', builder: (_, s) => TeamCreateScreen(villageId: s.pathParameters['id']!)),
      GoRoute(path: '/players/:id', builder: (_, s) => PlayerProfileScreen(playerId: s.pathParameters['id']!)),
      GoRoute(path: '/players/:id/edit', builder: (_, s) => PlayerFormScreen(playerId: s.pathParameters['id']!)),
      GoRoute(path: '/teams/:id', builder: (_, s) => TeamDetailsScreen(teamId: s.pathParameters['id']!)),
      GoRoute(
        path: '/matches',
        builder: (_, s) => MatchesScreen(
          teamId: s.uri.queryParameters['teamId'],
          teamName: s.uri.queryParameters['teamName'],
          mine: s.uri.queryParameters['mine'] == '1',
        ),
      ),
      GoRoute(path: '/matches/new', builder: (_, s) => MatchCreateScreen(teamId: s.uri.queryParameters['teamId'])),
      GoRoute(path: '/matches/:id', builder: (_, s) => MatchDetailsScreen(matchId: s.pathParameters['id']!)),
      GoRoute(
        path: '/matches/:id/squad/:side',
        builder: (_, s) => SquadPickerScreen(matchId: s.pathParameters['id']!, side: s.pathParameters['side']!),
      ),
      GoRoute(path: '/matches/:id/score', builder: (_, s) => ScoringScreen(matchId: s.pathParameters['id']!)),
      GoRoute(path: '/matches/:id/scorecard', builder: (_, s) => ScorecardScreen(matchId: s.pathParameters['id']!)),
      GoRoute(path: '/notifications', builder: (_, _) => const NotificationsScreen()),
      GoRoute(
        path: '/leaderboards',
        builder: (_, s) => LeaderboardsScreen(
          villageId: s.uri.queryParameters['villageId'],
          villageName: s.uri.queryParameters['villageName'],
          category: s.uri.queryParameters['category'] ?? 'runs',
        ),
      ),
    ],
  );
}
