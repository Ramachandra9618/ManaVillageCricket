import { MigrationInterface, QueryRunner } from 'typeorm';
import { districtKey, mandalKey } from '../../villages/identity/village-identity';
import snapshot from '../seeds/lgd-snapshot.json';

/**
 * Official districts and sub-districts (mandals / taluks / tehsils) from the Local Government Directory,
 * so village registration picks them from lists instead of free text. Villages store the LGD codes;
 * district/mandal names stay on the village row (display + identity keys) and come from these tables.
 * Snapshot: src/database/seeds/lgd-snapshot.json (see src/scripts/build-lgd-snapshot.ts).
 */
export class LgdAdminAreas1766500000000 implements MigrationInterface {
  name = 'LgdAdminAreas1766500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE lgd_districts (
        code integer PRIMARY KEY,
        state_code varchar(3) NOT NULL,
        name varchar(100) NOT NULL,
        name_key varchar(120) NOT NULL,
        is_active boolean NOT NULL DEFAULT true
      )`);
    await q.query(`CREATE INDEX ix_lgd_districts_state ON lgd_districts (state_code, name)`);

    await q.query(`
      CREATE TABLE lgd_subdistricts (
        code integer PRIMARY KEY,
        district_code integer NOT NULL REFERENCES lgd_districts(code),
        name varchar(100) NOT NULL,
        name_key varchar(120) NOT NULL,
        is_active boolean NOT NULL DEFAULT true
      )`);
    await q.query(`CREATE INDEX ix_lgd_subdistricts_district ON lgd_subdistricts (district_code, name)`);

    const districts = snapshot.districts as Array<[number, string, string]>;
    const subdistricts = snapshot.subdistricts as Array<[number, number, string]>;
    await q.query(
      `INSERT INTO lgd_districts (code, state_code, name, name_key)
       SELECT * FROM unnest($1::int[], $2::varchar[], $3::varchar[], $4::varchar[])`,
      [districts.map((d) => d[0]), districts.map((d) => d[1]), districts.map((d) => d[2]), districts.map((d) => districtKey(d[2]))],
    );
    await q.query(
      `INSERT INTO lgd_subdistricts (code, district_code, name, name_key)
       SELECT * FROM unnest($1::int[], $2::int[], $3::varchar[], $4::varchar[])`,
      [subdistricts.map((s) => s[0]), subdistricts.map((s) => s[1]), subdistricts.map((s) => s[2]), subdistricts.map((s) => mandalKey(s[2]))],
    );

    await q.query(`
      ALTER TABLE villages
        ADD COLUMN district_code integer REFERENCES lgd_districts(code),
        ADD COLUMN mandal_code integer REFERENCES lgd_subdistricts(code),
        ADD CONSTRAINT ck_villages_lgd_pair CHECK (mandal_code IS NULL OR district_code IS NOT NULL)`);
    await q.query(`CREATE INDEX ix_villages_mandal_code ON villages (mandal_code)`);

    // Link villages registered with free-text names when the names match the official ones.
    await q.query(`
      UPDATE villages v SET district_code = d.code
        FROM lgd_districts d WHERE d.state_code = v.state_code AND d.name_key = v.district_key`);
    await q.query(`
      UPDATE villages v SET mandal_code = s.code
        FROM lgd_subdistricts s WHERE s.district_code = v.district_code AND s.name_key = v.mandal_key`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE villages DROP CONSTRAINT ck_villages_lgd_pair, DROP COLUMN mandal_code, DROP COLUMN district_code`);
    await q.query(`DROP TABLE lgd_subdistricts`);
    await q.query(`DROP TABLE lgd_districts`);
  }
}
