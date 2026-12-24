import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { AppException } from '../common/app-exception';
import type { AuthContext } from '../common/auth-context';
import { Village, VillageAdmin, VillageAdminRole, VillageMember } from '../entities/village.entities';
import { PERMISSIONS } from '../rbac/rbac.service';

/**
 * Server-side authorisation rules for village operations. Every write path calls one of
 * these checks; the UI hiding buttons is never relied upon.
 */
@Injectable()
export class VillagePolicy {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  isPlatformVillageManager(auth: AuthContext | undefined): boolean {
    return !!auth?.permissions.includes(PERMISSIONS.VILLAGES_MANAGE);
  }

  async adminRole(villageId: string, userId: string, manager?: EntityManager): Promise<VillageAdminRole | null> {
    const m = manager ?? this.dataSource.manager;
    const row = await m.getRepository(VillageAdmin).findOneBy({ villageId, userId, revokedAt: IsNull() });
    return row?.role ?? null;
  }

  async isApprovedMember(villageId: string, userId: string, manager?: EntityManager): Promise<boolean> {
    const m = manager ?? this.dataSource.manager;
    return m.getRepository(VillageMember).existsBy({ villageId, userId, status: 'APPROVED' });
  }

  async getVillageOrThrow(villageId: string, manager?: EntityManager): Promise<Village> {
    const m = manager ?? this.dataSource.manager;
    const village = await m.getRepository(Village).findOneBy({ id: villageId });
    if (!village) throw AppException.notFound('Village');
    return village;
  }

  /** Village admin (owner or admin) of this village, or a platform village manager. */
  async assertCanManage(auth: AuthContext, villageId: string, manager?: EntityManager): Promise<{ role: VillageAdminRole | null; platform: boolean }> {
    const platform = this.isPlatformVillageManager(auth);
    const role = await this.adminRole(villageId, auth.user.id, manager);
    if (!role && !platform) throw AppException.forbidden('Only village admins can do this');
    return { role, platform };
  }

  /** Only the village owner or a platform village manager. */
  async assertOwnerOrPlatform(auth: AuthContext, villageId: string, manager?: EntityManager) {
    const platform = this.isPlatformVillageManager(auth);
    const role = await this.adminRole(villageId, auth.user.id, manager);
    if (role !== 'OWNER' && !platform) throw AppException.forbidden('Only the village owner can do this');
    return { role, platform };
  }

  /** Members (approved), admins and platform managers can see the member list. */
  async assertCanViewMembers(auth: AuthContext, villageId: string): Promise<{ isManager: boolean }> {
    const platform = this.isPlatformVillageManager(auth);
    const role = await this.adminRole(villageId, auth.user.id);
    if (platform || role) return { isManager: true };
    if (await this.isApprovedMember(villageId, auth.user.id)) return { isManager: false };
    throw AppException.forbidden('Only village members can view the member list');
  }
}
