import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 3: match setup (same-village and inter-village), squads with guests, one scorer per team,
 * officials, toss, status, and in-app notifications. Ball-by-ball scoring tables arrive in Phase 4.
 * See docs/architecture/DATABASE.md and docs/architecture/MATCHES.md.
 */
export class Phase3Matches1766700000000 implements MigrationInterface {
  name = 'Phase3Matches1766700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE matches (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        title varchar(120) NOT NULL,
        match_type varchar(20) NOT NULL,
        organizer_user_id uuid NOT NULL REFERENCES users(id),
        scheduled_at timestamptz NOT NULL,
        venue varchar(160) NOT NULL,
        description varchar(1000),
        overs smallint NOT NULL,
        balls_per_over smallint NOT NULL DEFAULT 6,
        players_per_side smallint NOT NULL DEFAULT 11,
        max_guests_per_team smallint NOT NULL DEFAULT 2,
        rules jsonb NOT NULL,
        visibility varchar(20) NOT NULL DEFAULT 'PUBLIC',
        status varchar(20) NOT NULL DEFAULT 'DRAFT',
        status_reason varchar(500),
        share_slug varchar(16) NOT NULL,
        started_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_matches_share_slug UNIQUE (share_slug),
        CONSTRAINT ck_matches_type CHECK (match_type IN ('SAME_VILLAGE','INTER_VILLAGE')),
        CONSTRAINT ck_matches_overs CHECK (overs BETWEEN 1 AND 50),
        CONSTRAINT ck_matches_balls CHECK (balls_per_over BETWEEN 4 AND 8),
        CONSTRAINT ck_matches_players CHECK (players_per_side BETWEEN 2 AND 15),
        CONSTRAINT ck_matches_guests CHECK (max_guests_per_team BETWEEN 0 AND 4),
        CONSTRAINT ck_matches_visibility CHECK (visibility IN ('PUBLIC','PRIVATE')),
        CONSTRAINT ck_matches_status CHECK (status IN
          ('DRAFT','SCHEDULED','TOSS_COMPLETED','LIVE','INNINGS_BREAK','COMPLETED','ABANDONED','CANCELLED','INTERRUPTED'))
      )`);
    await q.query(`CREATE INDEX ix_matches_status_time ON matches (status, scheduled_at)`);
    await q.query(`CREATE INDEX ix_matches_organizer ON matches (organizer_user_id)`);

    // Two rows per match: side A (the organiser's team) and side B. Team and village names are
    // snapshotted so historical matches read correctly after a rename.
    await q.query(`
      CREATE TABLE match_teams (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        match_id uuid NOT NULL REFERENCES matches(id),
        side char(1) NOT NULL,
        team_id uuid NOT NULL REFERENCES teams(id),
        village_id uuid NOT NULL REFERENCES villages(id),
        team_name varchar(60) NOT NULL,
        village_name varchar(120) NOT NULL,
        invitation_status varchar(20) NOT NULL,
        invitation_expires_at timestamptz,
        responded_by uuid REFERENCES users(id),
        responded_at timestamptz,
        response_note varchar(500),
        captain_player_id uuid REFERENCES players(id),
        wicket_keeper_player_id uuid REFERENCES players(id),
        CONSTRAINT uq_match_teams_side UNIQUE (match_id, side),
        CONSTRAINT uq_match_teams_team UNIQUE (match_id, team_id),
        CONSTRAINT ck_match_teams_side CHECK (side IN ('A','B')),
        CONSTRAINT ck_match_teams_invitation CHECK (invitation_status IN ('ACCEPTED','PENDING','DECLINED','EXPIRED'))
      )`);
    await q.query(`CREATE INDEX ix_match_teams_team ON match_teams (team_id)`);
    await q.query(`CREATE INDEX ix_match_teams_village ON match_teams (village_id)`);

    await q.query(`
      CREATE TABLE match_squads (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        match_id uuid NOT NULL REFERENCES matches(id),
        match_team_id uuid NOT NULL REFERENCES match_teams(id),
        player_id uuid NOT NULL REFERENCES players(id),
        role varchar(20) NOT NULL,
        is_guest boolean NOT NULL DEFAULT false,
        batting_order smallint,
        added_by uuid NOT NULL REFERENCES users(id),
        CONSTRAINT ck_match_squads_role CHECK (role IN ('PLAYING','SUBSTITUTE')),
        -- A player plays for one side only in a match.
        CONSTRAINT uq_match_squads_player UNIQUE (match_id, player_id)
      )`);
    await q.query(`CREATE INDEX ix_match_squads_team ON match_squads (match_team_id)`);

    await q.query(`
      CREATE TABLE match_scorers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        match_team_id uuid NOT NULL REFERENCES match_teams(id),
        user_id uuid NOT NULL REFERENCES users(id),
        assigned_by uuid NOT NULL REFERENCES users(id),
        assigned_at timestamptz NOT NULL DEFAULT now(),
        -- Exactly one scorer per team in a match (PRD §8.1).
        CONSTRAINT uq_match_scorers_team UNIQUE (match_team_id)
      )`);
    await q.query(`CREATE INDEX ix_match_scorers_user ON match_scorers (user_id)`);

    // Umpires and referees; they may have no account. Never a scoring permission (PRD §2.9).
    await q.query(`
      CREATE TABLE match_officials (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        match_id uuid NOT NULL REFERENCES matches(id),
        role varchar(20) NOT NULL,
        user_id uuid REFERENCES users(id),
        display_name varchar(100) NOT NULL,
        CONSTRAINT ck_match_officials_role CHECK (role IN ('UMPIRE','THIRD_UMPIRE','REFEREE'))
      )`);
    await q.query(`CREATE INDEX ix_match_officials_match ON match_officials (match_id)`);

    await q.query(`
      CREATE TABLE match_tosses (
        match_id uuid PRIMARY KEY REFERENCES matches(id),
        won_by_match_team_id uuid NOT NULL REFERENCES match_teams(id),
        decision varchar(10) NOT NULL,
        batting_first_match_team_id uuid NOT NULL REFERENCES match_teams(id),
        recorded_by uuid NOT NULL REFERENCES users(id),
        recorded_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_match_tosses_decision CHECK (decision IN ('BAT','BOWL'))
      )`);

    await q.query(`
      CREATE TABLE notifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id),
        type varchar(40) NOT NULL,
        title varchar(160) NOT NULL,
        body varchar(500),
        link varchar(300),
        entity_type varchar(40),
        entity_id uuid,
        read_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX ix_notifications_user ON notifications (user_id, created_at DESC)`);
    await q.query(`CREATE INDEX ix_notifications_unread ON notifications (user_id) WHERE read_at IS NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ['notifications', 'match_tosses', 'match_officials', 'match_scorers', 'match_squads', 'match_teams', 'matches']) {
      await q.query(`DROP TABLE ${t}`);
    }
  }
}
