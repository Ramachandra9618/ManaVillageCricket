import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 4: ball-by-ball scoring. Ball events are an append-only log; the score is always recalculated
 * from the ACTIVE events (src/scoring/engine.ts). Undo and corrections never delete or overwrite an
 * event: they change its status and record who did it and why (PRD §8.6).
 */
export class Phase4Scoring1766800000000 implements MigrationInterface {
  name = 'Phase4Scoring1766800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE innings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        match_id uuid NOT NULL REFERENCES matches(id),
        number smallint NOT NULL,
        batting_match_team_id uuid NOT NULL REFERENCES match_teams(id),
        bowling_match_team_id uuid NOT NULL REFERENCES match_teams(id),
        status varchar(20) NOT NULL DEFAULT 'NOT_STARTED',
        target integer,
        end_reason varchar(20),
        -- Cached from the engine after every change, for lists and the spectator view.
        runs integer NOT NULL DEFAULT 0,
        wickets smallint NOT NULL DEFAULT 0,
        legal_balls smallint NOT NULL DEFAULT 0,
        last_seq integer NOT NULL DEFAULT 0,
        started_at timestamptz,
        ended_at timestamptz,
        CONSTRAINT uq_innings_number UNIQUE (match_id, number),
        CONSTRAINT ck_innings_number CHECK (number IN (1, 2)),
        CONSTRAINT ck_innings_status CHECK (status IN ('NOT_STARTED','IN_PROGRESS','COMPLETED')),
        CONSTRAINT ck_innings_end CHECK (end_reason IS NULL OR end_reason IN ('ALL_OUT','OVERS_COMPLETE','TARGET_REACHED','CLOSED','ABANDONED'))
      )`);

    await q.query(`
      CREATE TABLE ball_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        match_id uuid NOT NULL REFERENCES matches(id),
        innings_id uuid NOT NULL REFERENCES innings(id),
        seq integer NOT NULL,
        client_event_id uuid NOT NULL,
        event_type varchar(20) NOT NULL,
        status varchar(20) NOT NULL DEFAULT 'ACTIVE',
        striker_id uuid REFERENCES players(id),
        non_striker_id uuid REFERENCES players(id),
        bowler_id uuid REFERENCES players(id),
        runs_bat smallint NOT NULL DEFAULT 0,
        extra_type varchar(10) NOT NULL DEFAULT 'NONE',
        extra_runs smallint NOT NULL DEFAULT 0,
        penalty_runs smallint NOT NULL DEFAULT 0,
        wicket_kind varchar(30),
        dismissed_player_id uuid REFERENCES players(id),
        fielder_id uuid REFERENCES players(id),
        replaces_event_id uuid REFERENCES ball_events(id),
        scorer_user_id uuid NOT NULL REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_ball_events_type CHECK (event_type IN ('DELIVERY','RETIREMENT')),
        CONSTRAINT ck_ball_events_status CHECK (status IN ('ACTIVE','SUPERSEDED','UNDONE')),
        CONSTRAINT ck_ball_events_extra CHECK (extra_type IN ('NONE','WIDE','NO_BALL','BYE','LEG_BYE')),
        CONSTRAINT ck_ball_events_runs CHECK (runs_bat BETWEEN 0 AND 7 AND extra_runs BETWEEN 0 AND 7 AND penalty_runs BETWEEN 0 AND 5),
        -- Idempotency: the same submission (client event id) is stored once (PRD §8.5).
        CONSTRAINT uq_ball_events_client UNIQUE (innings_id, client_event_id)
      )`);
    // One active event per position in the innings; a correction replaces the event at the same seq.
    await q.query(`CREATE UNIQUE INDEX uq_ball_events_active_seq ON ball_events (innings_id, seq) WHERE status = 'ACTIVE'`);
    await q.query(`CREATE INDEX ix_ball_events_innings ON ball_events (innings_id, seq)`);

    // Append-only: only the status of an event may change (ACTIVE -> SUPERSEDED / UNDONE); no deletes.
    await q.query(`
      CREATE FUNCTION ball_events_append_only() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'ball_events is append-only'; END IF;
        IF (to_jsonb(NEW) - 'status') <> (to_jsonb(OLD) - 'status') OR OLD.status <> 'ACTIVE' THEN
          RAISE EXCEPTION 'ball events cannot be changed; record a correction instead';
        END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql`);
    await q.query(`CREATE TRIGGER trg_ball_events_append_only BEFORE UPDATE OR DELETE ON ball_events FOR EACH ROW EXECUTE FUNCTION ball_events_append_only()`);

    await q.query(`
      CREATE TABLE ball_event_corrections (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        innings_id uuid NOT NULL REFERENCES innings(id),
        original_event_id uuid NOT NULL REFERENCES ball_events(id),
        replacement_event_id uuid REFERENCES ball_events(id),
        action varchar(10) NOT NULL,
        reason varchar(500),
        corrected_by uuid NOT NULL REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_corrections_action CHECK (action IN ('UNDO','CORRECT'))
      )`);
    await q.query(`CREATE INDEX ix_corrections_innings ON ball_event_corrections (innings_id, created_at)`);

    await q.query(`
      CREATE TABLE match_results (
        match_id uuid PRIMARY KEY REFERENCES matches(id),
        result_type varchar(20) NOT NULL,
        winner_match_team_id uuid REFERENCES match_teams(id),
        margin smallint,
        margin_type varchar(10),
        summary varchar(200) NOT NULL,
        decided_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_results_type CHECK (result_type IN ('WIN','TIE','NO_RESULT')),
        CONSTRAINT ck_results_margin CHECK (margin_type IS NULL OR margin_type IN ('RUNS','WICKETS'))
      )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE match_results`);
    await q.query(`DROP TABLE ball_event_corrections`);
    await q.query(`DROP TRIGGER trg_ball_events_append_only ON ball_events`);
    await q.query(`DROP FUNCTION ball_events_append_only()`);
    await q.query(`DROP TABLE ball_events`);
    await q.query(`DROP TABLE innings`);
  }
}
