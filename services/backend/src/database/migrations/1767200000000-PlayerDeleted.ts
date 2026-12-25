import { MigrationInterface, QueryRunner } from 'typeorm';

const appendOnly = (allowAdminDelete: boolean) => `
  CREATE OR REPLACE FUNCTION ball_events_append_only() RETURNS trigger AS $$
  BEGIN
    IF TG_OP = 'DELETE' THEN
      ${allowAdminDelete ? `-- Only a platform admin deleting a whole match sets this, for its own transaction.
      IF current_setting('mvc.admin_delete_match', true) = OLD.match_id::text THEN RETURN OLD; END IF;\n      ` : ''}RAISE EXCEPTION 'ball_events is append-only';
    END IF;
    IF (to_jsonb(NEW) - 'status') <> (to_jsonb(OLD) - 'status') OR OLD.status <> 'ACTIVE' THEN
      RAISE EXCEPTION 'ball events cannot be changed; record a correction instead';
    END IF;
    RETURN NEW;
  END $$ LANGUAGE plpgsql`;

/**
 * Platform admins can delete anything:
 * - Any player. One who never appeared in a match is removed outright; one who did stays as an anonymous
 *   "Deleted player" row (status DELETED) so old scorecards keep their ball-by-ball history.
 * - Any match. Ball events stay append-only for scoring; only the admin match deletion may remove a match's balls.
 */
export class PlayerDeleted1767200000000 implements MigrationInterface {
  name = 'PlayerDeleted1767200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE players DROP CONSTRAINT ck_players_status`);
    await q.query(`ALTER TABLE players ADD CONSTRAINT ck_players_status CHECK (status IN ('ACTIVE','INACTIVE','DELETED'))`);
    await q.query(appendOnly(true));
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(appendOnly(false));
    await q.query(`UPDATE players SET status = 'INACTIVE' WHERE status = 'DELETED'`);
    await q.query(`ALTER TABLE players DROP CONSTRAINT ck_players_status`);
    await q.query(`ALTER TABLE players ADD CONSTRAINT ck_players_status CHECK (status IN ('ACTIVE','INACTIVE'))`);
  }
}
