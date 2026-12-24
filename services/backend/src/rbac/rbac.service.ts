import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { Role, UserRole } from '../entities/user.entities';

export const PERMISSIONS = {
  USERS_MANAGE: 'platform.users.manage',
  VILLAGES_MANAGE: 'platform.villages.manage',
  VILLAGES_REVIEW: 'platform.villages.review',
  AUDIT_READ: 'platform.audit.read',
  SETTINGS_MANAGE: 'platform.settings.manage',
} as const;

/** Platform-scope roles and permissions (contextual roles live in their domain tables). */
@Injectable()
export class RbacService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async platformPermissions(userId: string): Promise<string[]> {
    const rows: Array<{ code: string }> = await this.dataSource.query(
      `SELECT DISTINCT p.code
         FROM user_roles ur
         JOIN role_permissions rp ON rp.role_id = ur.role_id
         JOIN permissions p ON p.id = rp.permission_id
        WHERE ur.user_id = $1 AND ur.scope_type = 'PLATFORM' AND ur.revoked_at IS NULL
        ORDER BY p.code`,
      [userId],
    );
    return rows.map((r) => r.code);
  }

  async platformRoles(userId: string): Promise<string[]> {
    const rows: Array<{ code: string }> = await this.dataSource.query(
      `SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id = $1 AND ur.scope_type = 'PLATFORM' AND ur.revoked_at IS NULL`,
      [userId],
    );
    return rows.map((r) => r.code);
  }

  /** Grants a platform role (idempotent). Used by the bootstrap script and tests. */
  async grantPlatformRole(userId: string, roleCode: string, grantedBy: string | null, manager?: EntityManager) {
    const m = manager ?? this.dataSource.manager;
    const role = await m.getRepository(Role).findOneByOrFail({ code: roleCode });
    const existing = await m.getRepository(UserRole).findOne({
      where: { userId, roleId: role.id, scopeType: 'PLATFORM', revokedAt: IsNull() },
    });
    if (existing) return existing;
    return m.getRepository(UserRole).save({ userId, roleId: role.id, scopeType: 'PLATFORM', scopeId: null, grantedBy });
  }
}
