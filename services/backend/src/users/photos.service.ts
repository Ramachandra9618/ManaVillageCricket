import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { User } from '../entities/user.entities';
import { decodePhoto } from './photo';
import { toUserDto } from './user.mapper';

/** Optional profile photos, stored in the database and shown on the person's linked player profiles too. */
@Injectable()
export class PhotosService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async set(auth: AuthContext, image: string, meta: RequestMeta) {
    let photo: ReturnType<typeof decodePhoto>;
    try {
      photo = decodePhoto(image);
    } catch (e) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, (e as Error).message);
    }
    const url = `users/${auth.user.id}/photo?v=${Date.now()}`;
    await this.dataSource.transaction(async (m) => {
      await m.query(
        `INSERT INTO user_photos (user_id, mime, bytes, updated_at) VALUES ($1, $2, $3, now())
         ON CONFLICT (user_id) DO UPDATE SET mime = EXCLUDED.mime, bytes = EXCLUDED.bytes, updated_at = now()`,
        [auth.user.id, photo.mime, photo.bytes],
      );
      await m.update(User, { id: auth.user.id }, { profileImageUrl: url });
      await m.query(`UPDATE players SET photo_url = $2, updated_at = now() WHERE user_id = $1`, [auth.user.id, url]);
      await this.audit.log({ actorUserId: auth.user.id, action: 'USER_PHOTO_SET', entityType: 'user', entityId: auth.user.id, metadata: { bytes: photo.bytes.length, mime: photo.mime }, meta }, m);
    });
    auth.user.profileImageUrl = url;
    return toUserDto(auth.user);
  }

  async remove(auth: AuthContext, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      await m.query(`DELETE FROM user_photos WHERE user_id = $1`, [auth.user.id]);
      await m.update(User, { id: auth.user.id }, { profileImageUrl: null });
      await m.query(`UPDATE players SET photo_url = NULL, updated_at = now() WHERE user_id = $1 AND photo_url LIKE 'users/%'`, [auth.user.id]);
      await this.audit.log({ actorUserId: auth.user.id, action: 'USER_PHOTO_REMOVED', entityType: 'user', entityId: auth.user.id, metadata: {}, meta }, m);
    });
    auth.user.profileImageUrl = null;
    return toUserDto(auth.user);
  }

  async get(userId: string): Promise<{ mime: string; bytes: Buffer }> {
    const [row]: Array<{ mime: string; bytes: Buffer }> = await this.dataSource.query(
      `SELECT p.mime, p.bytes FROM user_photos p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1 AND u.status = 'ACTIVE'`,
      [userId],
    );
    if (!row) throw AppException.notFound('Photo');
    return row;
  }
}
