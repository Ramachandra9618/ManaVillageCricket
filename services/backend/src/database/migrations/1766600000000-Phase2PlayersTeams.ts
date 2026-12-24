import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 2: the shared village player database, teams, and team squads.
 * A player is registered once per village and can be in several teams of that village. Leaving a team
 * closes the squad row (left_at) instead of deleting it, so history is kept.
 * See docs/architecture/DATABASE.md.
 */
export class Phase2PlayersTeams1766600000000 implements MigrationInterface {
  name = 'Phase2PlayersTeams1766600000000';

  public async up(q: QueryRunner): Promise<void> {
    // Village rule (PRD §5.2): may approved members add other players, or only themselves?
    await q.query(`ALTER TABLE villages ADD COLUMN members_can_add_players boolean NOT NULL DEFAULT true`);

    await q.query(`
      CREATE TABLE players (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        village_id uuid NOT NULL REFERENCES villages(id),
        user_id uuid REFERENCES users(id),
        display_name varchar(100) NOT NULL,
        name_normalized varchar(120) NOT NULL,
        name_phonetic varchar(120) NOT NULL,
        date_of_birth date,
        primary_role varchar(20) NOT NULL DEFAULT 'BATTER',
        batting_style varchar(20),
        bowling_style varchar(30),
        jersey_number smallint,
        photo_url text,
        status varchar(20) NOT NULL DEFAULT 'ACTIVE',
        created_by uuid NOT NULL REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_players_role CHECK (primary_role IN ('BATTER','BOWLER','ALL_ROUNDER','WICKET_KEEPER')),
        CONSTRAINT ck_players_batting CHECK (batting_style IS NULL OR batting_style IN ('RIGHT_HAND','LEFT_HAND')),
        CONSTRAINT ck_players_bowling CHECK (bowling_style IS NULL OR bowling_style IN (
          'RIGHT_ARM_FAST','RIGHT_ARM_MEDIUM','RIGHT_ARM_OFF_SPIN','RIGHT_ARM_LEG_SPIN',
          'LEFT_ARM_FAST','LEFT_ARM_MEDIUM','LEFT_ARM_ORTHODOX','LEFT_ARM_WRIST_SPIN')),
        CONSTRAINT ck_players_jersey CHECK (jersey_number IS NULL OR jersey_number BETWEEN 0 AND 999),
        CONSTRAINT ck_players_status CHECK (status IN ('ACTIVE','INACTIVE')),
        CONSTRAINT ck_players_dob CHECK (date_of_birth IS NULL OR date_of_birth >= '1900-01-01')
      )`);
    // A user has at most one player profile per village (the verified-identity duplicate rule).
    await q.query(`CREATE UNIQUE INDEX uq_players_village_user ON players (village_id, user_id) WHERE user_id IS NOT NULL`);
    await q.query(`CREATE INDEX ix_players_village ON players (village_id, status, display_name)`);
    await q.query(`CREATE INDEX ix_players_user ON players (user_id) WHERE user_id IS NOT NULL`);
    await q.query(`CREATE INDEX ix_players_name_trgm ON players USING gin (name_normalized gin_trgm_ops)`);
    await q.query(`CREATE INDEX ix_players_phonetic_trgm ON players USING gin (name_phonetic gin_trgm_ops)`);

    await q.query(`
      CREATE TABLE teams (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        village_id uuid NOT NULL REFERENCES villages(id),
        name varchar(60) NOT NULL,
        name_key varchar(80) NOT NULL,
        description varchar(1000),
        logo_url text,
        owner_user_id uuid NOT NULL REFERENCES users(id),
        captain_player_id uuid REFERENCES players(id),
        status varchar(20) NOT NULL DEFAULT 'ACTIVE',
        created_by uuid NOT NULL REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_teams_status CHECK (status IN ('ACTIVE','INACTIVE')),
        CONSTRAINT ck_teams_name_key CHECK (name_key <> '')
      )`);
    // "Rampur Warriors" and "rampur  warriors" are the same team name within a village.
    await q.query(`CREATE UNIQUE INDEX uq_teams_village_name ON teams (village_id, name_key)`);
    await q.query(`CREATE INDEX ix_teams_owner ON teams (owner_user_id)`);

    await q.query(`
      CREATE TABLE team_players (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        team_id uuid NOT NULL REFERENCES teams(id),
        player_id uuid NOT NULL REFERENCES players(id),
        jersey_number smallint,
        joined_at timestamptz NOT NULL DEFAULT now(),
        added_by uuid NOT NULL REFERENCES users(id),
        left_at timestamptz,
        removed_by uuid REFERENCES users(id),
        CONSTRAINT ck_team_players_jersey CHECK (jersey_number IS NULL OR jersey_number BETWEEN 0 AND 999),
        CONSTRAINT ck_team_players_left CHECK (left_at IS NULL OR left_at >= joined_at)
      )`);
    // One current squad row per player and team; earlier rows (left_at set) are the history.
    await q.query(`CREATE UNIQUE INDEX uq_team_players_current ON team_players (team_id, player_id) WHERE left_at IS NULL`);
    await q.query(`CREATE INDEX ix_team_players_player ON team_players (player_id)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE team_players`);
    await q.query(`DROP TABLE teams`);
    await q.query(`DROP TABLE players`);
    await q.query(`ALTER TABLE villages DROP COLUMN members_can_add_players`);
  }
}
