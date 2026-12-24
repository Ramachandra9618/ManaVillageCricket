import 'api_client.dart';
import 'stats_models.dart';

/// A date as the API's YYYY-MM-DD query value.
String? ymd(DateTime? d) =>
    d == null ? null : '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// Phase 6 statistics. All endpoints are public; only completed, public matches count.
class StatsRepository {
  final ApiClient api;
  StatsRepository(this.api);

  /// GET /players/:id/stats. [season] is a calendar year; [from]/[to] are inclusive dates.
  Future<PlayerStats> player(String id, {int? season, String? teamId, DateTime? from, DateTime? to}) async {
    final j = await api.get('players/$id/stats', query: {'season': season, 'teamId': teamId, 'from': ymd(from), 'to': ymd(to)});
    return PlayerStats.fromJson(j as Map<String, dynamic>);
  }

  Future<TeamStats> team(String id) async => TeamStats.fromJson(await api.get('teams/$id/stats') as Map<String, dynamic>);

  Future<VillageStats> village(String id) async => VillageStats.fromJson(await api.get('villages/$id/stats') as Map<String, dynamic>);

  /// GET /leaderboards. [category]: one of [leaderboardCategories].
  Future<Leaderboard> leaderboard(String category, {String? villageId, String? teamId, int? season, DateTime? from, DateTime? to, int? limit}) async {
    final j = await api.get('leaderboards', query: {
      'category': category,
      'villageId': villageId,
      'teamId': teamId,
      'season': season,
      'from': ymd(from),
      'to': ymd(to),
      'limit': limit,
    });
    return Leaderboard.fromJson(j as Map<String, dynamic>);
  }
}
