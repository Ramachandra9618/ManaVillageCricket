import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Forgotten PIN without SMS: a village admin (or a platform admin) issues a one-time reset code, tells the person,
 * and the person sets a new PIN with it. Codes are stored as an HMAC, expire after 24 hours, and are cancelled
 * after 5 wrong tries or when a newer code is issued.
 */
export class PinResetCodes1767100000000 implements MigrationInterface {
  name = 'PinResetCodes1767100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE pin_reset_codes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id),
        code_hash char(64) NOT NULL,
        issued_by uuid NOT NULL REFERENCES users(id),
        village_id uuid REFERENCES villages(id),
        attempts smallint NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        used_at timestamptz,
        invalidated_at timestamptz
      )`);
    await q.query(`CREATE INDEX ix_pin_reset_codes_user ON pin_reset_codes (user_id, created_at DESC)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE pin_reset_codes`);
  }
}
