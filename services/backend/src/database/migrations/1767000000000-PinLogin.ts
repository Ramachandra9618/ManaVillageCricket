import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Login with mobile number + PIN. Sign-up (and a forgotten PIN) still uses an OTP; afterwards the user logs in
 * with a 4-digit PIN, so SMS is needed only once. The PIN is stored as a salted scrypt hash. Repeated wrong
 * PINs lock PIN login for a while (OTP login keeps working). Sessions remember how they were opened, so a PIN
 * can be reset right after an OTP login.
 */
export class PinLogin1767000000000 implements MigrationInterface {
  name = 'PinLogin1767000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE users ADD COLUMN pin_hash varchar(200), ADD COLUMN pin_set_at timestamptz,
      ADD COLUMN pin_failed_attempts smallint NOT NULL DEFAULT 0, ADD COLUMN pin_locked_until timestamptz`);
    await q.query(`ALTER TABLE user_sessions ADD COLUMN auth_method varchar(10) NOT NULL DEFAULT 'OTP',
      ADD CONSTRAINT ck_user_sessions_auth_method CHECK (auth_method IN ('OTP', 'PIN'))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE user_sessions DROP CONSTRAINT ck_user_sessions_auth_method, DROP COLUMN auth_method`);
    await q.query(`ALTER TABLE users DROP COLUMN pin_locked_until, DROP COLUMN pin_failed_attempts, DROP COLUMN pin_set_at, DROP COLUMN pin_hash`);
  }
}
