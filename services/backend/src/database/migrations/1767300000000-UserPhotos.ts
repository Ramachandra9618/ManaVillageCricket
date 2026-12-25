import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Optional profile photos, kept in the database (the free hosting has no file storage). Apps shrink a photo to
 * about 320×320 before upload, so each is tens of kilobytes. users.profile_image_url holds the versioned API path
 * (users/{id}/photo?v=...) and is copied to the player profiles linked to that account.
 */
export class UserPhotos1767300000000 implements MigrationInterface {
  name = 'UserPhotos1767300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE user_photos (
        user_id uuid PRIMARY KEY REFERENCES users(id),
        mime varchar(20) NOT NULL,
        bytes bytea NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_user_photos_mime CHECK (mime IN ('image/jpeg','image/png','image/webp')),
        CONSTRAINT ck_user_photos_size CHECK (octet_length(bytes) <= 200000)
      )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`UPDATE players SET photo_url = NULL WHERE photo_url LIKE 'users/%'`);
    await q.query(`UPDATE users SET profile_image_url = NULL WHERE profile_image_url LIKE 'users/%'`);
    await q.query(`DROP TABLE user_photos`);
  }
}
