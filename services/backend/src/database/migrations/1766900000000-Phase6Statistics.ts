import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 6: statistics. One row per player per match, recalculated from the ACTIVE ball events after every
 * scoring change (so undo and corrections are always reflected). Career figures, team and village summaries
 * and leaderboards are sums over these rows; only COMPLETED, PUBLIC matches count (src/statistics).
 */
export class Phase6Statistics1766900000000 implements MigrationInterface {
  name = 'Phase6Statistics1766900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE player_match_stats (
        match_id uuid NOT NULL REFERENCES matches(id),
        player_id uuid NOT NULL REFERENCES players(id),
        match_team_id uuid NOT NULL REFERENCES match_teams(id),
        team_id uuid NOT NULL REFERENCES teams(id),
        -- Batting
        batted boolean NOT NULL DEFAULT false,
        bat_runs smallint NOT NULL DEFAULT 0,
        bat_balls smallint NOT NULL DEFAULT 0,
        fours smallint NOT NULL DEFAULT 0,
        sixes smallint NOT NULL DEFAULT 0,
        out boolean NOT NULL DEFAULT false,
        dismissal varchar(30),
        -- Bowling
        bowl_balls smallint NOT NULL DEFAULT 0,
        bowl_runs smallint NOT NULL DEFAULT 0,
        bowl_wickets smallint NOT NULL DEFAULT 0,
        maidens smallint NOT NULL DEFAULT 0,
        wides smallint NOT NULL DEFAULT 0,
        no_balls smallint NOT NULL DEFAULT 0,
        -- Fielding
        catches smallint NOT NULL DEFAULT 0,
        run_outs smallint NOT NULL DEFAULT 0,
        stumpings smallint NOT NULL DEFAULT 0,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (match_id, player_id)
      )`);
    await q.query(`CREATE INDEX ix_pms_player ON player_match_stats (player_id)`);
    await q.query(`CREATE INDEX ix_pms_team ON player_match_stats (team_id)`);
    // Match search by date and text.
    await q.query(`CREATE INDEX ix_matches_scheduled ON matches (scheduled_at DESC)`);
    await q.query(`CREATE INDEX ix_match_squads_player ON match_squads (player_id)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX ix_match_squads_player`);
    await q.query(`DROP INDEX ix_matches_scheduled`);
    await q.query(`DROP TABLE player_match_stats`);
  }
}
