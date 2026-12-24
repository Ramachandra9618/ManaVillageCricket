import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { AccessRequestType, VillageAccessRequest, VillageAdmin } from '../entities/village.entities';
import { MembershipService } from './membership.service';
import { VillagePolicy } from './village-policy.service';
import { toVillageSummary } from './village.mapper';

export type PlatformAccessDecision = 'GRANT_ADMIN' | 'TRANSFER_OWNERSHIP' | 'REJECT';

const isUniqueViolation = (e: unknown, constraint: string) =>
  (e as { code?: string })?.code === '23505' && (e as { constraint?: string }).constraint === constraint;

/**
 * Admin-access requests (decided by village admins or Platform Admins) and
 * ownership disputes (decided only by Platform Admins).
 */
@Injectable()
export class AccessRequestsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly policy: VillagePolicy,
    private readonly membership: MembershipService,
    private readonly audit: AuditService,
  ) {}

  async create(villageId: string, auth: AuthContext, type: AccessRequestType, reason: string, meta: RequestMeta) {
    if (!auth.user.fullName) throw AppException.badRequest(ErrorCode.PROFILE_INCOMPLETE, 'Add your full name to your profile first');
    const village = await this.policy.getVillageOrThrow(villageId);
    if (village.status === 'REJECTED_DUPLICATE') throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'This village record is closed');
    const role = await this.policy.adminRole(villageId, auth.user.id);
    if (type === 'ADMIN_ACCESS' && role) throw AppException.conflict(ErrorCode.CONFLICT, 'You are already an admin of this village');
    if (type === 'OWNERSHIP_DISPUTE' && role === 'OWNER') throw AppException.conflict(ErrorCode.CONFLICT, 'You already own this village');
    try {
      return await this.dataSource.transaction(async (m) => {
        const req = await m.getRepository(VillageAccessRequest).save({ villageId, requesterUserId: auth.user.id, type, reason, status: 'PENDING' });
        await this.audit.log(
          { actorUserId: auth.user.id, action: type === 'ADMIN_ACCESS' ? 'VILLAGE_ADMIN_ACCESS_REQUESTED' : 'VILLAGE_OWNERSHIP_DISPUTE_REPORTED', entityType: 'village', entityId: villageId, metadata: { requestId: req.id }, meta },
          m,
        );
        return { id: req.id, villageId, type, status: req.status, reason: req.reason, createdAt: req.createdAt };
      });
    } catch (e) {
      if (isUniqueViolation(e, 'uq_var_pending')) throw AppException.conflict(ErrorCode.ACCESS_REQUEST_EXISTS, 'You already have a pending request of this type');
      throw e;
    }
  }

  /** Village admins see ADMIN_ACCESS requests only; ownership disputes go to Platform Admins. */
  async listForVillage(villageId: string, auth: AuthContext, status: string = 'PENDING') {
    const { platform } = await this.policy.assertCanManage(auth, villageId);
    const rows = await this.dataSource.getRepository(VillageAccessRequest).find({
      where: { villageId, status: status as VillageAccessRequest['status'], ...(platform ? {} : { type: 'ADMIN_ACCESS' as const }) },
      relations: { requester: true },
      order: { createdAt: 'ASC' },
      take: 100,
    });
    return rows.map((r) => this.toDto(r));
  }

  async decideByVillageAdmin(villageId: string, requestId: string, action: 'APPROVE' | 'REJECT', note: string | undefined, auth: AuthContext, meta: RequestMeta) {
    return this.dataSource.transaction(async (m) => {
      await this.policy.assertCanManage(auth, villageId, m);
      const req = await this.lockRequest(m, requestId);
      if (req.villageId !== villageId) throw AppException.notFound('Access request');
      if (req.type !== 'ADMIN_ACCESS' && !this.policy.isPlatformVillageManager(auth)) {
        throw AppException.forbidden('Ownership disputes are resolved by a Platform Admin');
      }
      if (req.requesterUserId === auth.user.id) throw AppException.forbidden('You cannot decide your own request');
      return this.applyDecision(m, req, action === 'APPROVE' ? 'GRANT_ADMIN' : 'REJECT', note, auth, meta, false);
    });
  }

  /** Platform Admin resolution of any request (including ownership transfer). */
  async resolveByPlatform(requestId: string, decision: PlatformAccessDecision, note: string | undefined, keepPreviousOwnerAsAdmin: boolean, auth: AuthContext, meta: RequestMeta) {
    return this.dataSource.transaction(async (m) => {
      const req = await this.lockRequest(m, requestId);
      return this.applyDecision(m, req, decision, note, auth, meta, keepPreviousOwnerAsAdmin);
    });
  }

  async listForPlatform(filters: { status?: string; type?: string; page: number; limit: number }) {
    const where = {
      ...(filters.status ? { status: filters.status as VillageAccessRequest['status'] } : {}),
      ...(filters.type ? { type: filters.type as AccessRequestType } : {}),
    };
    const [rows, total] = await this.dataSource.getRepository(VillageAccessRequest).findAndCount({
      where,
      relations: { requester: true, village: true },
      order: { createdAt: 'DESC' },
      skip: (filters.page - 1) * filters.limit,
      take: filters.limit,
    });
    const owners: Array<{ village_id: string; full_name: string | null }> = rows.length
      ? await this.dataSource.query(
          `SELECT va.village_id, u.full_name FROM village_admins va JOIN users u ON u.id = va.user_id
            WHERE va.role = 'OWNER' AND va.revoked_at IS NULL AND va.village_id = ANY($1)`,
          [rows.map((r) => r.villageId)],
        )
      : [];
    const ownerBy = new Map(owners.map((o) => [o.village_id, o.full_name]));
    return {
      items: rows.map((r) => ({ ...this.toDto(r), village: toVillageSummary(r.village!), currentOwnerDisplayName: ownerBy.get(r.villageId) ?? null })),
      total,
      page: filters.page,
      limit: filters.limit,
    };
  }

  private async applyDecision(
    m: EntityManager,
    req: VillageAccessRequest,
    decision: PlatformAccessDecision,
    note: string | undefined,
    auth: AuthContext,
    meta: RequestMeta,
    keepPreviousOwnerAsAdmin: boolean,
  ) {
    if (req.status !== 'PENDING') throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'This request has already been decided');
    const village = await this.policy.getVillageOrThrow(req.villageId, m);
    if (decision !== 'REJECT' && village.status === 'REJECTED_DUPLICATE') {
      throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'This village record is closed');
    }
    const admins = m.getRepository(VillageAdmin);
    const now = new Date();
    await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`village-admins:${req.villageId}`]);

    if (decision === 'GRANT_ADMIN') {
      await this.membership.ensureApprovedMember(m, req.villageId, req.requesterUserId, auth.user.id, 'Granted admin access');
      const existing = await admins.findOneBy({ villageId: req.villageId, userId: req.requesterUserId, revokedAt: IsNull() });
      if (!existing) await admins.save({ villageId: req.villageId, userId: req.requesterUserId, role: 'ADMIN', grantedBy: auth.user.id });
    }

    if (decision === 'TRANSFER_OWNERSHIP') {
      await this.membership.ensureApprovedMember(m, req.villageId, req.requesterUserId, auth.user.id, 'Ownership transferred by Platform Admin');
      const currentOwner = await admins.findOneBy({ villageId: req.villageId, role: 'OWNER', revokedAt: IsNull() });
      if (currentOwner && currentOwner.userId !== req.requesterUserId) {
        await admins.update({ id: currentOwner.id }, { revokedAt: now, revokedBy: auth.user.id, revokeReason: 'OWNERSHIP_TRANSFERRED' });
        if (keepPreviousOwnerAsAdmin) {
          await admins.save({ villageId: req.villageId, userId: currentOwner.userId, role: 'ADMIN', grantedBy: auth.user.id });
        }
      }
      const requesterRow = await admins.findOneBy({ villageId: req.villageId, userId: req.requesterUserId, revokedAt: IsNull() });
      if (requesterRow?.role !== 'OWNER') {
        if (requesterRow) await admins.update({ id: requesterRow.id }, { revokedAt: now, revokedBy: auth.user.id, revokeReason: 'PROMOTED_TO_OWNER' });
        await admins.save({ villageId: req.villageId, userId: req.requesterUserId, role: 'OWNER', grantedBy: auth.user.id });
      }
    }

    const approved = decision !== 'REJECT';
    await m.update(
      VillageAccessRequest,
      { id: req.id },
      {
        status: approved ? 'APPROVED' : 'REJECTED',
        resolution: decision === 'GRANT_ADMIN' ? 'GRANTED_ADMIN' : decision === 'TRANSFER_OWNERSHIP' ? 'TRANSFERRED_OWNERSHIP' : null,
        decidedBy: auth.user.id,
        decidedAt: now,
        decisionNote: note ?? null,
      },
    );
    await this.audit.log(
      {
        actorUserId: auth.user.id,
        action: `VILLAGE_ACCESS_REQUEST_${decision}`,
        entityType: 'village',
        entityId: req.villageId,
        metadata: { requestId: req.id, type: req.type, requesterUserId: req.requesterUserId, note, keepPreviousOwnerAsAdmin },
        meta,
      },
      m,
    );
    const updated = await m.getRepository(VillageAccessRequest).findOneOrFail({ where: { id: req.id }, relations: { requester: true } });
    return this.toDto(updated);
  }

  private async lockRequest(m: EntityManager, requestId: string) {
    const req = await m
      .getRepository(VillageAccessRequest)
      .createQueryBuilder('r')
      .setLock('pessimistic_write')
      .where('r.id = :requestId', { requestId })
      .getOne();
    if (!req) throw AppException.notFound('Access request');
    return req;
  }

  private toDto(r: VillageAccessRequest) {
    return {
      id: r.id,
      villageId: r.villageId,
      type: r.type,
      status: r.status,
      resolution: r.resolution,
      reason: r.reason,
      requester: { id: r.requesterUserId, displayName: r.requester?.fullName ?? 'Unnamed user' },
      decidedAt: r.decidedAt,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt,
    };
  }
}
