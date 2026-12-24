import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 1: authentication, users, RBAC foundation, villages (identity, membership, admins,
 * registration history, duplicate candidates, access requests), audit log, settings.
 * See docs/architecture/DATABASE.md.
 */
export class Phase1Foundation1766400000000 implements MigrationInterface {
  name = 'Phase1Foundation1766400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
    await q.query(`CREATE EXTENSION IF NOT EXISTS fuzzystrmatch`);
    await q.query(`CREATE EXTENSION IF NOT EXISTS citext`);

    // ---------- Users & authentication ----------
    await q.query(String.raw`
      CREATE TABLE users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        phone_e164 varchar(16) NOT NULL,
        full_name varchar(100),
        email citext,
        profile_image_url text,
        status varchar(20) NOT NULL DEFAULT 'ACTIVE',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        last_login_at timestamptz,
        CONSTRAINT uq_users_phone UNIQUE (phone_e164),
        CONSTRAINT uq_users_email UNIQUE (email),
        CONSTRAINT ck_users_phone CHECK (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
        CONSTRAINT ck_users_status CHECK (status IN ('ACTIVE','SUSPENDED','DEACTIVATED'))
      )`);

    await q.query(`
      CREATE TABLE otp_verifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        phone_e164 varchar(16) NOT NULL,
        purpose varchar(20) NOT NULL,
        user_id uuid REFERENCES users(id),
        code_hash char(64) NOT NULL,
        expires_at timestamptz NOT NULL,
        attempts int NOT NULL DEFAULT 0,
        max_attempts int NOT NULL,
        consumed_at timestamptz,
        invalidated_at timestamptz,
        request_ip varchar(64),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_otp_purpose CHECK (purpose IN ('LOGIN','CHANGE_PHONE'))
      )`);
    await q.query(`CREATE INDEX ix_otp_phone_purpose_created ON otp_verifications (phone_e164, purpose, created_at DESC)`);

    await q.query(`
      CREATE TABLE user_sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id),
        refresh_token_hash char(64) NOT NULL,
        previous_refresh_token_hash char(64),
        device_name varchar(100),
        user_agent varchar(400),
        ip varchar(64),
        created_at timestamptz NOT NULL DEFAULT now(),
        last_used_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz,
        revoke_reason varchar(50)
      )`);
    await q.query(`CREATE INDEX ix_sessions_user_active ON user_sessions (user_id) WHERE revoked_at IS NULL`);

    // ---------- RBAC foundation ----------
    await q.query(`
      CREATE TABLE roles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(50) NOT NULL UNIQUE,
        name varchar(100) NOT NULL,
        scope_type varchar(20) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_roles_scope CHECK (scope_type IN ('PLATFORM','VILLAGE','TEAM','MATCH','TOURNAMENT'))
      )`);
    await q.query(`
      CREATE TABLE permissions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(80) NOT NULL UNIQUE,
        description text NOT NULL
      )`);
    await q.query(`
      CREATE TABLE role_permissions (
        role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
        PRIMARY KEY (role_id, permission_id)
      )`);
    await q.query(`
      CREATE TABLE user_roles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id),
        role_id uuid NOT NULL REFERENCES roles(id),
        scope_type varchar(20) NOT NULL,
        scope_id uuid,
        granted_by uuid REFERENCES users(id),
        granted_at timestamptz NOT NULL DEFAULT now(),
        revoked_at timestamptz,
        revoked_by uuid REFERENCES users(id),
        CONSTRAINT ck_user_roles_scope CHECK (scope_type IN ('PLATFORM','VILLAGE','TEAM','MATCH','TOURNAMENT'))
      )`);
    await q.query(`
      CREATE UNIQUE INDEX uq_user_roles_active ON user_roles
        (user_id, role_id, scope_type, COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid))
        WHERE revoked_at IS NULL`);

    // ---------- Villages ----------
    await q.query(`
      CREATE TABLE villages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar(120) NOT NULL,
        name_normalized varchar(160) NOT NULL,
        name_key varchar(160) NOT NULL,
        name_phonetic varchar(160) NOT NULL,
        state_code varchar(3) NOT NULL,
        district varchar(100) NOT NULL,
        district_key varchar(120) NOT NULL,
        mandal varchar(100) NOT NULL,
        mandal_key varchar(120) NOT NULL,
        gram_panchayat varchar(120),
        pin_code char(6),
        latitude numeric(9,6),
        longitude numeric(9,6),
        description varchar(2000),
        image_url text,
        status varchar(20) NOT NULL,
        status_reason varchar(500),
        duplicate_of_village_id uuid REFERENCES villages(id),
        created_by_user_id uuid NOT NULL REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_villages_status CHECK (status IN ('PENDING_REVIEW','ACTIVE','SUSPENDED','REJECTED_DUPLICATE')),
        CONSTRAINT ck_villages_gps_pair CHECK ((latitude IS NULL) = (longitude IS NULL)),
        CONSTRAINT ck_villages_lat CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
        CONSTRAINT ck_villages_lng CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
        CONSTRAINT ck_villages_pin CHECK (pin_code IS NULL OR pin_code ~ '^[1-9][0-9]{5}$'),
        CONSTRAINT ck_villages_keys CHECK (name_key <> '' AND district_key <> '' AND mandal_key <> '')
      )`);
    // Level 1 duplicate guard: one live village per normalized identity (race-safe).
    await q.query(`
      CREATE UNIQUE INDEX uq_villages_identity ON villages (name_key, state_code, district_key, mandal_key)
        WHERE status IN ('PENDING_REVIEW','ACTIVE','SUSPENDED')`);
    await q.query(`CREATE INDEX ix_villages_admin_area ON villages (state_code, district_key, mandal_key)`);
    await q.query(`CREATE INDEX ix_villages_name_trgm ON villages USING gin (name_normalized gin_trgm_ops)`);
    await q.query(`CREATE INDEX ix_villages_phonetic_trgm ON villages USING gin (name_phonetic gin_trgm_ops)`);
    await q.query(`CREATE INDEX ix_villages_geo ON villages (latitude, longitude) WHERE latitude IS NOT NULL`);
    await q.query(`CREATE INDEX ix_villages_status_created ON villages (status, created_at DESC)`);

    await q.query(`
      CREATE TABLE village_admins (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        village_id uuid NOT NULL REFERENCES villages(id),
        user_id uuid NOT NULL REFERENCES users(id),
        role varchar(10) NOT NULL,
        granted_by uuid REFERENCES users(id),
        granted_at timestamptz NOT NULL DEFAULT now(),
        revoked_at timestamptz,
        revoked_by uuid REFERENCES users(id),
        revoke_reason varchar(200),
        CONSTRAINT ck_village_admins_role CHECK (role IN ('OWNER','ADMIN'))
      )`);
    await q.query(`CREATE UNIQUE INDEX uq_village_admins_active ON village_admins (village_id, user_id) WHERE revoked_at IS NULL`);
    await q.query(`CREATE UNIQUE INDEX uq_village_owner_active ON village_admins (village_id) WHERE revoked_at IS NULL AND role = 'OWNER'`);
    await q.query(`CREATE INDEX ix_village_admins_user ON village_admins (user_id) WHERE revoked_at IS NULL`);

    await q.query(`
      CREATE TABLE village_members (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        village_id uuid NOT NULL REFERENCES villages(id),
        user_id uuid NOT NULL REFERENCES users(id),
        status varchar(10) NOT NULL,
        request_message varchar(500),
        requested_at timestamptz NOT NULL DEFAULT now(),
        decided_by uuid REFERENCES users(id),
        decided_at timestamptz,
        decision_note varchar(500),
        left_at timestamptz,
        CONSTRAINT ck_village_members_status CHECK (status IN ('PENDING','APPROVED','REJECTED','SUSPENDED','LEFT'))
      )`);
    await q.query(`
      CREATE UNIQUE INDEX uq_village_members_open ON village_members (village_id, user_id)
        WHERE status IN ('PENDING','APPROVED','SUSPENDED')`);
    await q.query(`CREATE INDEX ix_village_members_village_status ON village_members (village_id, status)`);
    await q.query(`CREATE INDEX ix_village_members_user ON village_members (user_id)`);

    await q.query(`
      CREATE TABLE village_registration_requests (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        requested_by uuid NOT NULL REFERENCES users(id),
        submitted_payload jsonb NOT NULL,
        name_key varchar(160) NOT NULL,
        state_code varchar(3) NOT NULL,
        district_key varchar(120) NOT NULL,
        mandal_key varchar(120) NOT NULL,
        outcome varchar(30) NOT NULL,
        village_id uuid REFERENCES villages(id),
        matched_village_id uuid REFERENCES villages(id),
        candidate_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
        user_confirmed boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_vrr_outcome CHECK (outcome IN ('CREATED','BLOCKED_EXACT_DUPLICATE','WARNED_POSSIBLE_DUPLICATE','SUBMITTED_FOR_REVIEW'))
      )`);
    await q.query(`CREATE INDEX ix_vrr_requested_by ON village_registration_requests (requested_by, created_at DESC)`);
    await q.query(`CREATE INDEX ix_vrr_village ON village_registration_requests (village_id)`);

    await q.query(`
      CREATE TABLE village_duplicate_candidates (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        village_id uuid NOT NULL REFERENCES villages(id),
        candidate_village_id uuid NOT NULL REFERENCES villages(id),
        registration_request_id uuid REFERENCES village_registration_requests(id),
        score numeric(4,3) NOT NULL,
        reasons text[] NOT NULL,
        distance_km numeric(8,3),
        status varchar(25) NOT NULL DEFAULT 'OPEN',
        resolved_by uuid REFERENCES users(id),
        resolved_at timestamptz,
        resolution_note varchar(500),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_vdc_pair UNIQUE (village_id, candidate_village_id),
        CONSTRAINT ck_vdc_not_self CHECK (village_id <> candidate_village_id),
        CONSTRAINT ck_vdc_status CHECK (status IN ('OPEN','CONFIRMED_DUPLICATE','NOT_DUPLICATE'))
      )`);
    await q.query(`CREATE INDEX ix_vdc_status ON village_duplicate_candidates (status)`);

    await q.query(`
      CREATE TABLE village_access_requests (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        village_id uuid NOT NULL REFERENCES villages(id),
        requester_user_id uuid NOT NULL REFERENCES users(id),
        type varchar(20) NOT NULL,
        reason varchar(1000) NOT NULL,
        status varchar(10) NOT NULL DEFAULT 'PENDING',
        resolution varchar(30),
        decided_by uuid REFERENCES users(id),
        decided_at timestamptz,
        decision_note varchar(500),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_var_type CHECK (type IN ('ADMIN_ACCESS','OWNERSHIP_DISPUTE')),
        CONSTRAINT ck_var_status CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
        CONSTRAINT ck_var_resolution CHECK (resolution IS NULL OR resolution IN ('GRANTED_ADMIN','TRANSFERRED_OWNERSHIP'))
      )`);
    await q.query(`
      CREATE UNIQUE INDEX uq_var_pending ON village_access_requests (village_id, requester_user_id, type)
        WHERE status = 'PENDING'`);
    await q.query(`CREATE INDEX ix_var_status_type ON village_access_requests (status, type, created_at DESC)`);

    // ---------- Platform ----------
    await q.query(`
      CREATE TABLE audit_logs (
        id bigserial PRIMARY KEY,
        actor_user_id uuid REFERENCES users(id),
        action varchar(80) NOT NULL,
        entity_type varchar(50) NOT NULL,
        entity_id varchar(64),
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        ip varchar(64),
        user_agent varchar(400),
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX ix_audit_entity ON audit_logs (entity_type, entity_id)`);
    await q.query(`CREATE INDEX ix_audit_actor ON audit_logs (actor_user_id)`);
    await q.query(`CREATE INDEX ix_audit_created ON audit_logs (created_at DESC)`);
    await q.query(`CREATE INDEX ix_audit_action ON audit_logs (action)`);
    await q.query(`
      CREATE FUNCTION audit_logs_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'audit_logs is append-only';
      END;
      $$`);
    await q.query(`
      CREATE TRIGGER trg_audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
        FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only()`);

    await q.query(`
      CREATE TABLE application_settings (
        key varchar(80) PRIMARY KEY,
        value jsonb NOT NULL,
        description text NOT NULL,
        updated_by uuid REFERENCES users(id),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);

    // ---------- Reference data ----------
    await q.query(`INSERT INTO roles (code, name, scope_type) VALUES ('SUPER_ADMIN', 'Platform Super Admin', 'PLATFORM')`);
    await q.query(`
      INSERT INTO permissions (code, description) VALUES
        ('platform.users.manage', 'View, suspend and reactivate user accounts'),
        ('platform.villages.manage', 'View all villages, edit identity fields, suspend and reactivate villages'),
        ('platform.villages.review', 'Resolve duplicate registrations and ownership disputes'),
        ('platform.audit.read', 'Read audit logs'),
        ('platform.settings.manage', 'Manage platform settings')`);
    await q.query(`
      INSERT INTO role_permissions (role_id, permission_id)
        SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.code = 'SUPER_ADMIN'`);
    await q.query(`
      INSERT INTO application_settings (key, value, description) VALUES
        ('duplicate.nameSimilarityThreshold', '0.45', 'Minimum name similarity score (0-1) for a possible-duplicate warning'),
        ('duplicate.gpsRadiusKm', '5', 'Radius in km within which villages with similar names are flagged as possible duplicates')`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const table of [
      'application_settings',
      'audit_logs',
      'village_access_requests',
      'village_duplicate_candidates',
      'village_registration_requests',
      'village_members',
      'village_admins',
      'villages',
      'user_roles',
      'role_permissions',
      'permissions',
      'roles',
      'user_sessions',
      'otp_verifications',
      'users',
    ]) {
      await q.query(`DROP TABLE IF EXISTS ${table}`);
    }
    await q.query(`DROP FUNCTION IF EXISTS audit_logs_append_only()`);
  }
}
