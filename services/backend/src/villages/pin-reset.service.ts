import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { hashResetCode, newResetCode, RESET_CODE_TTL_HOURS } from '../auth/pin';
import { AppException } from '../common/app-exception';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { User } from '../entities/user.entities';
import { RbacService } from '../rbac/rbac.service';
import { VillagePolicy } from './village-policy.service';

export interface IssuedResetCode {
  code: string;
  expiresAt: string;
  userId: string;
  displayName: string;
}

/**
 * Forgotten PIN without SMS: an admin issues a one-time code and tells the person (in person or by phone).
 *
 * Who may reset whom, so nobody can take over someone above them:
 *  - a village admin: ordinary members of their village;
 *  - the village owner: members and admins;
 *  - a platform admin: anyone, including owners and other platform admins.
 * Your own PIN is changed on your profile page instead.
 */
@Injectable()
export class PinResetService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly policy: VillagePolicy,
    private readonly rbac: RbacService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** From a village's member list. */
  async issueForVillageMember(villageId: string, targetUserId: string, auth: AuthContext, meta: RequestMeta): Promise<IssuedResetCode> {
    const { role, platform } = await this.policy.assertCanManage(auth, villageId);
    const targetRole = await this.policy.adminRole(villageId, targetUserId);
    if (!targetRole && !(await this.policy.isApprovedMember(villageId, targetUserId))) {
      throw AppException.notFound('Member');
    }
    if (!platform) {
      if (targetUserId === auth.user.id) throw AppException.forbidden('Change your own PIN on your profile page');
      if ((await this.rbac.platformRoles(targetUserId)).length) throw AppException.forbidden("Only a platform admin can reset a platform admin's PIN");
      if (targetRole === 'OWNER') throw AppException.forbidden("Only a platform admin can reset the village owner's PIN");
      if (targetRole === 'ADMIN' && role !== 'OWNER') throw AppException.forbidden("Only the village owner can reset another admin's PIN");
    }
    return this.issue(targetUserId, auth, meta, villageId);
  }

  /** From the platform admin's user list (permission checked by the controller). */
  async issueByPlatform(targetUserId: string, auth: AuthContext, meta: RequestMeta): Promise<IssuedResetCode> {
    if (targetUserId === auth.user.id) throw AppException.forbidden('Change your own PIN on your profile page');
    return this.issue(targetUserId, auth, meta, null);
  }

  private async issue(targetUserId: string, auth: AuthContext, meta: RequestMeta, villageId: string | null): Promise<IssuedResetCode> {
    const user = await this.dataSource.getRepository(User).findOneBy({ id: targetUserId });
    if (!user) throw AppException.notFound('User');
    if (user.status !== 'ACTIVE') throw AppException.forbidden('This account is suspended');
    const code = newResetCode();
    const expiresAt = new Date(Date.now() + RESET_CODE_TTL_HOURS * 3_600_000);
    await this.dataSource.transaction(async (m) => {
      // Only the newest code works.
      await m.query(`UPDATE pin_reset_codes SET invalidated_at = now() WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL`, [user.id]);
      await m.query(`INSERT INTO pin_reset_codes (user_id, code_hash, issued_by, village_id, expires_at) VALUES ($1, $2, $3, $4, $5)`, [
        user.id,
        hashResetCode(user.id, code, this.config.otp.pepper),
        auth.user.id,
        villageId,
        expiresAt,
      ]);
      await this.audit.log(
        { actorUserId: auth.user.id, action: 'USER_PIN_RESET_CODE_ISSUED', entityType: 'user', entityId: user.id, metadata: { villageId }, meta },
        m,
      );
    });
    return { code, expiresAt: expiresAt.toISOString(), userId: user.id, displayName: user.fullName ?? 'Unnamed user' };
  }
}
