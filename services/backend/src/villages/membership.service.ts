import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { User } from '../entities/user.entities';
import { MembershipStatus, VillageAdmin, VillageMember } from '../entities/village.entities';
import { ListMembersQueryDto, MembershipAction } from './dto/village.dto';
import { VillagePolicy } from './village-policy.service';

/** Platform rule: maximum active admins (including the owner) per village. */
export const MAX_VILLAGE_ADMINS = 10;

const TRANSITIONS: Record<MembershipAction, { from: MembershipStatus[]; to: MembershipStatus }> = {
  APPROVE: { from: ['PENDING'], to: 'APPROVED' },
  REJECT: { from: ['PENDING'], to: 'REJECTED' },
  SUSPEND: { from: ['APPROVED'], to: 'SUSPENDED' },
  REINSTATE: { from: ['SUSPENDED'], to: 'APPROVED' },
};

const isUniqueViolation = (e: unknown, constraint: string) =>
  (e as { code?: string })?.code === '23505' && (e as { constraint?: string }).constraint === constraint;

@Injectable()
export class MembershipService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly policy: VillagePolicy,
    private readonly audit: AuditService,
  ) {}

  async join(villageId: string, auth: AuthContext, message: string | undefined, meta: RequestMeta) {
    if (!auth.user.fullName) {
      throw AppException.badRequest(ErrorCode.PROFILE_INCOMPLETE, 'Add your full name to your profile before joining a village');
    }
    const village = await this.policy.getVillageOrThrow(villageId);
    if (village.status !== 'ACTIVE') {
      throw AppException.conflict(
        ErrorCode.VILLAGE_NOT_ACCEPTING_MEMBERS,
        village.status === 'PENDING_REVIEW'
          ? 'This village is awaiting verification and cannot accept members yet'
          : 'This village is not accepting membership requests',
      );
    }
    const existing = await this.dataSource.getRepository(VillageMember).findOneBy({
      villageId,
      userId: auth.user.id,
      status: In(['PENDING', 'APPROVED', 'SUSPENDED']),
    });
    if (existing) {
      throw AppException.conflict(ErrorCode.MEMBERSHIP_EXISTS, `You already have a ${existing.status.toLowerCase()} membership`, {
        membershipId: existing.id,
        status: existing.status,
      });
    }
    try {
      return await this.dataSource.transaction(async (m) => {
        const membership = await m.getRepository(VillageMember).save({ villageId, userId: auth.user.id, status: 'PENDING', requestMessage: message ?? null });
        await this.audit.log({ actorUserId: auth.user.id, action: 'VILLAGE_MEMBERSHIP_REQUESTED', entityType: 'village', entityId: villageId, metadata: { membershipId: membership.id }, meta }, m);
        return this.toDto(membership, auth.user, null, true);
      });
    } catch (e) {
      if (isUniqueViolation(e, 'uq_village_members_open')) throw AppException.conflict(ErrorCode.MEMBERSHIP_EXISTS, 'You already have an open membership');
      throw e;
    }
  }

  async leave(villageId: string, auth: AuthContext, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const membership = await this.lockOpenMembership(m, villageId, auth.user.id);
      if (!membership || membership.status === 'SUSPENDED') {
        throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'You have no active membership to leave');
      }
      const role = await this.policy.adminRole(villageId, auth.user.id, m);
      if (role === 'OWNER') {
        throw AppException.conflict(ErrorCode.OWNER_CANNOT_LEAVE, 'The village owner cannot leave. Ownership must be transferred by a Platform Admin first.');
      }
      if (role === 'ADMIN') {
        await m.update(VillageAdmin, { villageId, userId: auth.user.id, revokedAt: IsNull() }, { revokedAt: new Date(), revokedBy: auth.user.id, revokeReason: 'LEFT_VILLAGE' });
      }
      const previous = membership.status;
      await m.update(VillageMember, { id: membership.id }, { status: 'LEFT', leftAt: new Date() });
      await this.audit.log(
        { actorUserId: auth.user.id, action: previous === 'PENDING' ? 'VILLAGE_MEMBERSHIP_CANCELLED' : 'VILLAGE_MEMBERSHIP_LEFT', entityType: 'village', entityId: villageId, metadata: { membershipId: membership.id, wasAdmin: role === 'ADMIN' }, meta },
        m,
      );
    });
  }

  async list(villageId: string, auth: AuthContext, query: ListMembersQueryDto) {
    await this.policy.getVillageOrThrow(villageId);
    const { isManager } = await this.policy.assertCanViewMembers(auth, villageId);
    const status = query.status ?? 'APPROVED';
    if (status !== 'APPROVED' && !isManager) throw AppException.forbidden('Only village admins can view membership requests');

    const [rows, total] = await this.dataSource.getRepository(VillageMember).findAndCount({
      where: { villageId, status },
      relations: { user: true },
      order: { requestedAt: status === 'PENDING' ? 'ASC' : 'DESC' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    const admins = await this.dataSource.getRepository(VillageAdmin).findBy({ villageId, revokedAt: IsNull(), userId: In(rows.map((r) => r.userId)) });
    const roleByUser = new Map(admins.map((a) => [a.userId, a.role]));
    // Each member's player profile in this village, if any (admins use it for "Add as player").
    const profiles: Array<{ id: string; user_id: string }> = rows.length
      ? await this.dataSource.query(`SELECT id, user_id FROM players WHERE village_id = $1 AND user_id = ANY($2) AND status <> 'DELETED'`, [villageId, rows.map((r) => r.userId)])
      : [];
    const playerByUser = new Map(profiles.map((p) => [p.user_id, p.id]));
    return {
      items: rows.map((r) => ({ ...this.toDto(r, r.user!, roleByUser.get(r.userId) ?? null, isManager), playerId: playerByUser.get(r.userId) ?? null })),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async decide(villageId: string, membershipId: string, action: MembershipAction, note: string | undefined, auth: AuthContext, meta: RequestMeta) {
    return this.dataSource.transaction(async (m) => {
      await this.policy.assertCanManage(auth, villageId, m);
      const membership = await m
        .getRepository(VillageMember)
        .createQueryBuilder('vm')
        .setLock('pessimistic_write')
        .where('vm.id = :membershipId AND vm.village_id = :villageId', { membershipId, villageId })
        .getOne();
      if (!membership) throw AppException.notFound('Membership');
      if (membership.userId === auth.user.id) throw AppException.forbidden('You cannot decide your own membership');

      const rule = TRANSITIONS[action];
      if (!rule.from.includes(membership.status)) {
        throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, `Cannot ${action.toLowerCase()} a ${membership.status.toLowerCase()} membership`);
      }
      if (action === 'APPROVE' || action === 'REINSTATE') {
        const village = await this.policy.getVillageOrThrow(villageId, m);
        if (village.status !== 'ACTIVE') throw AppException.conflict(ErrorCode.VILLAGE_NOT_ACCEPTING_MEMBERS, 'Village is not active');
      }
      if (action === 'SUSPEND' && (await this.policy.adminRole(villageId, membership.userId, m))) {
        throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'Remove admin rights before suspending this member');
      }

      await m.update(VillageMember, { id: membership.id }, { status: rule.to, decidedBy: auth.user.id, decidedAt: new Date(), decisionNote: note ?? null });
      await this.audit.log(
        { actorUserId: auth.user.id, action: `VILLAGE_MEMBERSHIP_${rule.to}`, entityType: 'village', entityId: villageId, metadata: { membershipId, memberUserId: membership.userId, from: membership.status, note }, meta },
        m,
      );
      const user = await m.getRepository(User).findOneByOrFail({ id: membership.userId });
      return this.toDto({ ...membership, status: rule.to, decidedAt: new Date(), decisionNote: note ?? null }, user, null, true);
    });
  }

  async listAdmins(villageId: string) {
    await this.policy.getVillageOrThrow(villageId);
    const rows = await this.dataSource.getRepository(VillageAdmin).find({
      where: { villageId, revokedAt: IsNull() },
      relations: { user: true },
      order: { grantedAt: 'ASC' },
    });
    return rows.map((a) => ({ userId: a.userId, displayName: a.user?.fullName ?? 'Unnamed user', role: a.role, grantedAt: a.grantedAt }));
  }

  /** Any village admin can promote an approved member to ADMIN (max MAX_VILLAGE_ADMINS). */
  async addAdmin(villageId: string, targetUserId: string, auth: AuthContext, meta: RequestMeta, manager?: EntityManager) {
    const run = async (m: EntityManager) => {
      await this.policy.assertCanManage(auth, villageId, m);
      const village = await this.policy.getVillageOrThrow(villageId, m);
      if (village.status === 'REJECTED_DUPLICATE') throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'Village is closed');
      if (!(await this.policy.isApprovedMember(villageId, targetUserId, m))) {
        throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Only approved village members can become admins');
      }
      if (await this.policy.adminRole(villageId, targetUserId, m)) {
        throw AppException.conflict(ErrorCode.CONFLICT, 'This member is already an admin');
      }
      // Serialise admin changes per village so the cap cannot be exceeded concurrently.
      await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`village-admins:${villageId}`]);
      const count = await m.getRepository(VillageAdmin).countBy({ villageId, revokedAt: IsNull() });
      if (count >= MAX_VILLAGE_ADMINS) {
        throw AppException.conflict(ErrorCode.CONFLICT, `A village can have at most ${MAX_VILLAGE_ADMINS} admins`);
      }
      await m.getRepository(VillageAdmin).save({ villageId, userId: targetUserId, role: 'ADMIN', grantedBy: auth.user.id });
      await this.audit.log({ actorUserId: auth.user.id, action: 'VILLAGE_ADMIN_ADDED', entityType: 'village', entityId: villageId, metadata: { userId: targetUserId }, meta }, m);
    };
    try {
      if (manager) await run(manager);
      else await this.dataSource.transaction(run);
    } catch (e) {
      if (isUniqueViolation(e, 'uq_village_admins_active')) throw AppException.conflict(ErrorCode.CONFLICT, 'This member is already an admin');
      throw e;
    }
    return this.listAdmins(villageId);
  }

  /** Only the owner or a Platform Admin can remove an ADMIN; admins may remove themselves. The owner cannot be removed here. */
  async removeAdmin(villageId: string, targetUserId: string, auth: AuthContext, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const self = targetUserId === auth.user.id;
      if (!self) await this.policy.assertOwnerOrPlatform(auth, villageId, m);
      const target = await m.getRepository(VillageAdmin).findOneBy({ villageId, userId: targetUserId, revokedAt: IsNull() });
      if (!target) throw AppException.notFound('Village admin');
      if (target.role === 'OWNER') {
        throw AppException.conflict(ErrorCode.LAST_ADMIN, 'The owner cannot be removed. Ownership changes go through a Platform Admin dispute review.');
      }
      await m.update(VillageAdmin, { id: target.id }, { revokedAt: new Date(), revokedBy: auth.user.id, revokeReason: self ? 'SELF_REMOVED' : 'REMOVED' });
      await this.audit.log({ actorUserId: auth.user.id, action: 'VILLAGE_ADMIN_REMOVED', entityType: 'village', entityId: villageId, metadata: { userId: targetUserId }, meta }, m);
    });
    return this.listAdmins(villageId);
  }

  /** Ensures the user is an APPROVED member (used when granting admin/ownership). */
  async ensureApprovedMember(m: EntityManager, villageId: string, userId: string, decidedBy: string, note: string) {
    const open = await this.lockOpenMembership(m, villageId, userId);
    if (open?.status === 'APPROVED') return;
    if (open) {
      await m.update(VillageMember, { id: open.id }, { status: 'APPROVED', decidedBy, decidedAt: new Date(), decisionNote: note });
    } else {
      await m.getRepository(VillageMember).save({ villageId, userId, status: 'APPROVED', decidedBy, decidedAt: new Date(), decisionNote: note });
    }
  }

  private lockOpenMembership(m: EntityManager, villageId: string, userId: string) {
    return m
      .getRepository(VillageMember)
      .createQueryBuilder('vm')
      .setLock('pessimistic_write')
      .where(`vm.village_id = :villageId AND vm.user_id = :userId AND vm.status IN ('PENDING','APPROVED','SUSPENDED')`, { villageId, userId })
      .getOne();
  }

  private toDto(r: VillageMember, user: Pick<User, 'id' | 'fullName'>, adminRole: string | null, includePrivate: boolean) {
    return {
      membershipId: r.id,
      user: { id: user.id, displayName: user.fullName ?? 'Unnamed user' },
      status: r.status,
      adminRole,
      requestedAt: r.requestedAt,
      decidedAt: r.decidedAt,
      ...(includePrivate ? { requestMessage: r.requestMessage, decisionNote: r.decisionNote } : {}),
    };
  }
}

