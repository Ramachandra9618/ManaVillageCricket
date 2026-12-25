import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppException } from '../common/app-exception';
import { LeaderboardCategory, LeaderboardQueryDto, StatsFilterDto } from './statistics.dto';

/**
 * Minimum qualification before rate-based rankings are published (PRD §12.3). Village matches are short
 * (often 6-10 overs), so the bars are lower than in professional cricket.
 */
export const QUALIFY = {
  average: { innings: 3, dismissals: 1, text: 'At least 3 innings and 1 dismissal' },
  strikeRate: { balls: 30, text: 'At least 30 balls faced' },
  economy: { balls: 30, text: 'At least 30 balls (5 overs) bowled' },
  allRounder: { runs: 30, wickets: 2, text: 'At least 30 runs and 2 wickets; points = runs + 20 per wicket' },
} as const;

/** Which matches count: finished with a result (or no result), and public. */
const COUNTED = `m.status = 'COMPLETED' AND m.visibility = 'PUBLIC'`;

interface Totals {
  matches: number;
  innings: number;
  not_outs: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  bowl_innings: number;
  bowl_balls: number;
  bowl_runs: number;
  wickets: number;
  maidens: number;
  catches: number;
  run_outs: number;
  stumpings: number;
}

const TOTALS_SQL = `
  count(*)::int AS matches,
  count(*) FILTER (WHERE s.batted)::int AS innings,
  count(*) FILTER (WHERE s.batted AND NOT s.out)::int AS not_outs,
  coalesce(sum(s.bat_runs), 0)::int AS runs,
  coalesce(sum(s.bat_balls), 0)::int AS balls,
  coalesce(sum(s.fours), 0)::int AS fours,
  coalesce(sum(s.sixes), 0)::int AS sixes,
  count(*) FILTER (WHERE s.bat_runs >= 50 AND s.bat_runs < 100)::int AS fifties,
  count(*) FILTER (WHERE s.bat_runs >= 100)::int AS hundreds,
  count(*) FILTER (WHERE s.bowl_balls > 0)::int AS bowl_innings,
  coalesce(sum(s.bowl_balls), 0)::int AS bowl_balls,
  coalesce(sum(s.bowl_runs), 0)::int AS bowl_runs,
  coalesce(sum(s.bowl_wickets), 0)::int AS wickets,
  coalesce(sum(s.maidens), 0)::int AS maidens,
  coalesce(sum(s.catches), 0)::int AS catches,
  coalesce(sum(s.run_outs), 0)::int AS run_outs,
  coalesce(sum(s.stumpings), 0)::int AS stumpings`;

const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;
const overs = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;

/** Career figures from summed rows. Averages and rates are null when undefined (no dismissals, no balls). */
export function careerFigures(t: Totals) {
  const dismissals = t.innings - t.not_outs;
  return {
    matches: t.matches,
    batting: {
      innings: t.innings,
      notOuts: t.not_outs,
      runs: t.runs,
      balls: t.balls,
      average: dismissals > 0 ? round(t.runs / dismissals) : null,
      strikeRate: t.balls > 0 ? round((t.runs * 100) / t.balls) : null,
      fours: t.fours,
      sixes: t.sixes,
      fifties: t.fifties,
      hundreds: t.hundreds,
    },
    bowling: {
      innings: t.bowl_innings,
      balls: t.bowl_balls,
      overs: overs(t.bowl_balls),
      runs: t.bowl_runs,
      wickets: t.wickets,
      maidens: t.maidens,
      average: t.wickets > 0 ? round(t.bowl_runs / t.wickets) : null,
      economy: t.bowl_balls > 0 ? round((t.bowl_runs * 6) / t.bowl_balls) : null,
      strikeRate: t.wickets > 0 ? round(t.bowl_balls / t.wickets, 1) : null,
    },
    fielding: { catches: t.catches, runOuts: t.run_outs, stumpings: t.stumpings },
  };
}

@Injectable()
export class StatisticsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** WHERE parts for the shared filters, over player_match_stats s / matches m / players pl. */
  private scope(f: StatsFilterDto, params: unknown[]): string[] {
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const where = [COUNTED];
    if (f.villageId) where.push(`pl.village_id = ${p(f.villageId)}`);
    if (f.teamId) where.push(`s.team_id = ${p(f.teamId)}`);
    if (f.season) where.push(`extract(year FROM m.scheduled_at AT TIME ZONE 'Asia/Kolkata') = ${p(f.season)}`);
    if (f.from) where.push(`m.scheduled_at >= ${p(f.from)}::date`);
    if (f.to) where.push(`m.scheduled_at < (${p(f.to)}::date + 1)`);
    return where;
  }

  /** Career statistics and match-by-match performances of one player (PRD §5.4, §12.1). */
  async player(playerId: string, f: StatsFilterDto) {
    const [player]: Array<{ id: string; display_name: string; village_id: string; village_name: string; status: string }> = await this.dataSource.query(
      `SELECT pl.id, pl.display_name, pl.village_id, v.name AS village_name, pl.status FROM players pl JOIN villages v ON v.id = pl.village_id WHERE pl.id = $1 AND pl.status <> 'DELETED'`,
      [playerId],
    );
    if (!player) throw AppException.notFound('Player');
    const params: unknown[] = [];
    const where = [...this.scope({ ...f, villageId: undefined }, params), `s.player_id = $${params.push(playerId)}`].join(' AND ');
    const from = `FROM player_match_stats s JOIN matches m ON m.id = s.match_id JOIN players pl ON pl.id = s.player_id WHERE ${where}`;
    const [totals]: Totals[] = await this.dataSource.query(`SELECT ${TOTALS_SQL} ${from}`, params);
    const [hs] = await this.dataSource.query(`SELECT s.bat_runs AS runs, NOT s.out AS "notOut", s.match_id AS "matchId" ${from} AND s.batted ORDER BY s.bat_runs DESC, s.out ASC, m.scheduled_at LIMIT 1`, params);
    const [bb] = await this.dataSource.query(
      `SELECT s.bowl_wickets AS wickets, s.bowl_runs AS runs, s.match_id AS "matchId" ${from} AND s.bowl_balls > 0 ORDER BY s.bowl_wickets DESC, s.bowl_runs ASC, m.scheduled_at LIMIT 1`,
      params,
    );
    const recent = await this.dataSource.query(
      `SELECT m.id AS "matchId", m.title, m.scheduled_at AS "scheduledAt", mt.team_name AS "teamName", opp.team_name AS "opponentName",
              r.summary AS result,
              CASE WHEN r.winner_match_team_id = s.match_team_id THEN 'W' WHEN r.result_type = 'WIN' THEN 'L' WHEN r.result_type = 'TIE' THEN 'T' ELSE 'NR' END AS outcome,
              s.batted, s.bat_runs AS runs, s.bat_balls AS balls, NOT s.out AS "notOut", s.dismissal,
              s.bowl_balls AS "bowlBalls", s.bowl_runs AS "bowlRuns", s.bowl_wickets AS wickets,
              s.catches, s.run_outs AS "runOuts", s.stumpings
         ${from.replace('WHERE', `JOIN match_teams mt ON mt.id = s.match_team_id
         JOIN match_teams opp ON opp.match_id = s.match_id AND opp.id <> s.match_team_id
         LEFT JOIN match_results r ON r.match_id = s.match_id WHERE`)}
        ORDER BY m.scheduled_at DESC LIMIT 20`,
      params,
    );
    return {
      player: { id: player.id, displayName: player.display_name, villageId: player.village_id, villageName: player.village_name, status: player.status },
      ...careerFigures(totals),
      best: {
        batting: hs ? { runs: hs.runs, notOut: hs.notOut, matchId: hs.matchId, text: `${hs.runs}${hs.notOut ? '*' : ''}` } : null,
        bowling: bb ? { wickets: bb.wickets, runs: bb.runs, matchId: bb.matchId, text: `${bb.wickets}/${bb.runs}` } : null,
      },
      history: recent.map((r: Record<string, unknown>) => ({ ...r, bowlOvers: overs(r.bowlBalls as number) })),
    };
  }

  /** Leaderboards (PRD §12.2) with qualification for rate-based rankings. */
  async leaderboard(q: LeaderboardQueryDto) {
    const params: unknown[] = [];
    const where = this.scope(q, params).join(' AND ');
    const dismissals = `(count(*) FILTER (WHERE s.batted AND s.out))`;
    const def: Record<LeaderboardCategory, { value: string; having: string; order: string; qualification: string | null }> = {
      runs: { value: 'sum(s.bat_runs)', having: 'sum(s.bat_runs) > 0', order: 'DESC', qualification: null },
      wickets: { value: 'sum(s.bowl_wickets)', having: 'sum(s.bowl_wickets) > 0', order: 'DESC', qualification: null },
      sixes: { value: 'sum(s.sixes)', having: 'sum(s.sixes) > 0', order: 'DESC', qualification: null },
      fours: { value: 'sum(s.fours)', having: 'sum(s.fours) > 0', order: 'DESC', qualification: null },
      average: {
        value: `round(sum(s.bat_runs)::numeric / nullif(${dismissals}, 0), 2)`,
        having: `count(*) FILTER (WHERE s.batted) >= ${QUALIFY.average.innings} AND ${dismissals} >= ${QUALIFY.average.dismissals}`,
        order: 'DESC',
        qualification: QUALIFY.average.text,
      },
      strikeRate: {
        value: 'round(sum(s.bat_runs) * 100.0 / nullif(sum(s.bat_balls), 0), 2)',
        having: `sum(s.bat_balls) >= ${QUALIFY.strikeRate.balls}`,
        order: 'DESC',
        qualification: QUALIFY.strikeRate.text,
      },
      economy: {
        value: 'round(sum(s.bowl_runs) * 6.0 / nullif(sum(s.bowl_balls), 0), 2)',
        having: `sum(s.bowl_balls) >= ${QUALIFY.economy.balls}`,
        order: 'ASC',
        qualification: QUALIFY.economy.text,
      },
      allRounder: {
        value: 'sum(s.bat_runs) + 20 * sum(s.bowl_wickets)',
        having: `sum(s.bat_runs) >= ${QUALIFY.allRounder.runs} AND sum(s.bowl_wickets) >= ${QUALIFY.allRounder.wickets}`,
        order: 'DESC',
        qualification: QUALIFY.allRounder.text,
      },
    };
    const d = def[q.category];
    const rows: Array<Totals & { player_id: string; display_name: string; village_id: string; village_name: string; value: string; rank: string }> = await this.dataSource.query(
      `SELECT s.player_id, pl.display_name, pl.village_id, v.name AS village_name, ${d.value} AS value,
              rank() OVER (ORDER BY ${d.value} ${d.order}) AS rank, ${TOTALS_SQL}
         FROM player_match_stats s JOIN matches m ON m.id = s.match_id JOIN players pl ON pl.id = s.player_id JOIN villages v ON v.id = pl.village_id
        WHERE ${where}
        GROUP BY s.player_id, pl.display_name, pl.village_id, v.name
       HAVING ${d.having}
        ORDER BY value ${d.order}, pl.display_name
        LIMIT $${params.push(q.limit)}`,
      params,
    );
    return {
      category: q.category,
      qualification: d.qualification,
      items: rows.map((r) => {
        const c = careerFigures(r);
        return {
          rank: Number(r.rank),
          playerId: r.player_id,
          displayName: r.display_name,
          villageId: r.village_id,
          villageName: r.village_name,
          value: Number(r.value),
          matches: c.matches,
          batting: { innings: c.batting.innings, runs: c.batting.runs, balls: c.batting.balls, average: c.batting.average, strikeRate: c.batting.strikeRate, fours: c.batting.fours, sixes: c.batting.sixes },
          bowling: { overs: c.bowling.overs, runs: c.bowling.runs, wickets: c.bowling.wickets, economy: c.bowling.economy },
        };
      }),
    };
  }

  /** Results, totals and leading players of a team (counted matches only). */
  async team(teamId: string) {
    const [team] = await this.dataSource.query(`SELECT t.id, t.name, t.village_id, v.name AS village_name FROM teams t JOIN villages v ON v.id = t.village_id WHERE t.id = $1`, [teamId]);
    if (!team) throw AppException.notFound('Team');
    const results: Array<{ match_id: string; outcome: 'W' | 'L' | 'T' | 'NR' }> = await this.dataSource.query(
      `SELECT m.id AS match_id,
              CASE WHEN r.winner_match_team_id = mt.id THEN 'W' WHEN r.result_type = 'WIN' THEN 'L' WHEN r.result_type = 'TIE' THEN 'T' ELSE 'NR' END AS outcome
         FROM match_teams mt JOIN matches m ON m.id = mt.match_id LEFT JOIN match_results r ON r.match_id = m.id
        WHERE mt.team_id = $1 AND ${COUNTED} ORDER BY m.scheduled_at DESC`,
      [teamId],
    );
    const count = (o: string) => results.filter((r) => r.outcome === o).length;
    const totals = (dir: 'DESC' | 'ASC') =>
      this.dataSource.query(
        `SELECT i.runs, i.wickets, i.legal_balls, m.id AS "matchId", m.balls_per_over AS bpo, opp.team_name AS opponent
           FROM innings i JOIN match_teams mt ON mt.id = i.batting_match_team_id JOIN matches m ON m.id = i.match_id
           JOIN match_teams opp ON opp.match_id = m.id AND opp.id <> mt.id
          WHERE mt.team_id = $1 AND i.status = 'COMPLETED' AND i.legal_balls > 0 AND ${COUNTED}
          ORDER BY i.runs ${dir}, i.wickets ${dir === 'DESC' ? 'ASC' : 'DESC'} LIMIT 1`,
        [teamId],
      );
    const total = (rows: Array<{ runs: number; wickets: number; legal_balls: number; bpo: number; matchId: string; opponent: string }>) => {
      const r = rows[0];
      return r ? { runs: r.runs, wickets: r.wickets, overs: `${Math.floor(r.legal_balls / r.bpo)}.${r.legal_balls % r.bpo}`, matchId: r.matchId, opponent: r.opponent } : null;
    };
    const played = results.length;
    const won = count('W');
    return {
      team: { id: team.id, name: team.name, villageId: team.village_id, villageName: team.village_name },
      played,
      won,
      lost: count('L'),
      tied: count('T'),
      noResult: count('NR'),
      winPercent: played - count('NR') > 0 ? round((won * 100) / (played - count('NR')), 1) : null,
      form: results.slice(0, 5).map((r) => r.outcome),
      highestTotal: total(await totals('DESC')),
      lowestTotal: total(await totals('ASC')),
      topBatters: (await this.leaderboard({ category: 'runs', teamId, limit: 3 })).items,
      topBowlers: (await this.leaderboard({ category: 'wickets', teamId, limit: 3 })).items,
    };
  }

  /** A village's record: its teams' results (inter-village matches decide wins and losses) and its leading players. */
  async village(villageId: string) {
    const [village] = await this.dataSource.query(
      `SELECT v.id, v.name,
              (SELECT count(*)::int FROM teams t WHERE t.village_id = v.id AND t.status = 'ACTIVE') AS teams,
              (SELECT count(*)::int FROM players p WHERE p.village_id = v.id AND p.status = 'ACTIVE') AS players
         FROM villages v WHERE v.id = $1`,
      [villageId],
    );
    if (!village) throw AppException.notFound('Village');
    const [rec] = await this.dataSource.query(
      `SELECT count(DISTINCT m.id)::int AS matches,
              count(DISTINCT m.id) FILTER (WHERE m.match_type = 'SAME_VILLAGE')::int AS village_matches,
              count(DISTINCT m.id) FILTER (WHERE m.match_type = 'INTER_VILLAGE')::int AS inter_village,
              count(DISTINCT m.id) FILTER (WHERE m.match_type = 'INTER_VILLAGE' AND r.winner_match_team_id = mt.id)::int AS won,
              count(DISTINCT m.id) FILTER (WHERE m.match_type = 'INTER_VILLAGE' AND r.result_type = 'WIN' AND r.winner_match_team_id <> mt.id)::int AS lost,
              count(DISTINCT m.id) FILTER (WHERE m.match_type = 'INTER_VILLAGE' AND r.result_type IN ('TIE', 'NO_RESULT'))::int AS other
         FROM match_teams mt JOIN matches m ON m.id = mt.match_id LEFT JOIN match_results r ON r.match_id = m.id
        WHERE mt.village_id = $1 AND ${COUNTED}`,
      [villageId],
    );
    return {
      village: { id: village.id, name: village.name },
      teams: village.teams,
      players: village.players,
      matches: rec.matches,
      villageMatches: rec.village_matches,
      interVillage: { played: rec.inter_village, won: rec.won, lost: rec.lost, tiedOrNoResult: rec.other },
      topBatters: (await this.leaderboard({ category: 'runs', villageId, limit: 5 })).items,
      topBowlers: (await this.leaderboard({ category: 'wickets', villageId, limit: 5 })).items,
    };
  }
}
