import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import {
  Village,
  VillageAccessRequest,
  VillageAdmin,
  VillageDuplicateCandidate,
  VillageMember,
  VillageRegistrationRequest,
  VillageStatus,
} from '../entities/village.entities';
import { ReferenceService } from '../reference/reference.service';
import { CreateVillageDto, DuplicateCheckQueryDto, ListVillagesQueryDto, UpdateVillageDto } from './dto/village.dto';
import { computeIdentity, districtKey, mandalKey, normalizeVillageName, phoneticKey } from './identity/village-identity';
import { DuplicateCandidate, VillageDuplicateService } from './village-duplicate.service';
import { EXISTING_VILLAGE_ACTIONS, toVillageDetail, toVillageSummary } from './village.mapper';
import { VillagePolicy } from './village-policy.service';

const IDENTITY_FIELDS = ['name', 'stateCode', 'districtCode', 'mandalCode'] as const;
const PUBLIC_STATUSES: VillageStatus[] = ['ACTIVE', 'PENDING_REVIEW'];

const isIdentityViolation = (e: unknown) =>
  (e as { code?: string })?.code === '23505' && (e as { constraint?: string }).constraint === 'uq_villages_identity';

@Injectable()
export class VillagesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly duplicates: VillageDuplicateService,
    private readonly policy: VillagePolicy,
    private readonly audit: AuditService,
    private readonly reference: ReferenceService,
  ) {}

  /** Pre-submission check used by the registration screens. Never writes. */
  async duplicateCheck(dto: DuplicateCheckQueryDto) {
    this.assertGpsPair(dto);
    const location = await this.reference.resolveLocation(dto.stateCode, dto.districtCode, dto.mandalCode);
    const identity = computeIdentity({ name: dto.name, ...location });
    const exactId = await this.duplicates.findExact(identity, dto.stateCode);
    if (exactId) {
      return { result: 'EXACT_DUPLICATE' as const, existingVillage: await this.existingVillagePayload(exactId), candidates: [] };
    }
    const candidates = await this.duplicates.findCandidates({ identity, stateCode: dto.stateCode, latitude: dto.latitude, longitude: dto.longitude });
    return { result: candidates.length ? ('POSSIBLE_DUPLICATE' as const) : ('NO_MATCH' as const), existingVillage: null, candidates };
  }

  /** Registration with Level 1-4 duplicate handling. See DUPLICATE_DETECTION.md §4. */
  async register(auth: AuthContext, dto: CreateVillageDto, meta: RequestMeta) {
    if (!auth.user.fullName) {
      throw AppException.badRequest(ErrorCode.PROFILE_INCOMPLETE, 'Add your full name to your profile before registering a village');
    }
    this.assertGpsPair(dto);
    const location = await this.reference.resolveLocation(dto.stateCode, dto.districtCode, dto.mandalCode);
    const identity = computeIdentity({ name: dto.name, ...location });
    const payload = { ...dto } as Record<string, unknown>;
    const requestBase = {
      requestedBy: auth.user.id,
      submittedPayload: payload,
      nameKey: identity.nameKey,
      stateCode: dto.stateCode,
      districtKey: identity.districtKey,
      mandalKey: identity.mandalKey,
      userConfirmed: !!dto.confirmNotDuplicate,
    };

    // Level 1: exact identity.
    const exactId = await this.duplicates.findExact(identity, dto.stateCode);
    if (exactId) return this.rejectExact(auth, exactId, requestBase, meta);

    // Levels 2 + 3: similar names in the same mandal or nearby.
    const candidates = await this.duplicates.findCandidates({ identity, stateCode: dto.stateCode, latitude: dto.latitude, longitude: dto.longitude });
    if (candidates.length && !dto.confirmNotDuplicate) {
      const request = await this.dataSource.getRepository(VillageRegistrationRequest).save({
        ...requestBase,
        outcome: 'WARNED_POSSIBLE_DUPLICATE',
        candidateSnapshot: candidates,
      });
      throw AppException.conflict(
        ErrorCode.VILLAGE_POSSIBLE_DUPLICATE,
        'Villages with similar names exist nearby. Check whether one of them is your village, or confirm to submit for review.',
        { registrationRequestId: request.id, candidates },
      );
    }

    // Level 4: confirmed despite warnings -> created as PENDING_REVIEW for the Platform Admin.
    const status: VillageStatus = candidates.length ? 'PENDING_REVIEW' : 'ACTIVE';
    try {
      const village = await this.dataSource.transaction(async (m) => {
        const village = await m.getRepository(Village).save({
          name: dto.name,
          ...identity,
          stateCode: dto.stateCode,
          ...location,
          gramPanchayat: dto.gramPanchayat ?? null,
          pinCode: dto.pinCode ?? null,
          latitude: dto.latitude ?? null,
          longitude: dto.longitude ?? null,
          description: dto.description ?? null,
          imageUrl: dto.imageUrl ?? null,
          membersCanAddPlayers: dto.membersCanAddPlayers ?? true,
          status,
          statusReason: candidates.length ? 'Possible duplicate: awaiting platform review' : null,
          createdByUserId: auth.user.id,
        });
        await m.getRepository(VillageAdmin).save({ villageId: village.id, userId: auth.user.id, role: 'OWNER', grantedBy: auth.user.id });
        await m.getRepository(VillageMember).save({
          villageId: village.id,
          userId: auth.user.id,
          status: 'APPROVED',
          decidedBy: auth.user.id,
          decidedAt: new Date(),
          decisionNote: 'Village creator',
        });
        const request = await m.getRepository(VillageRegistrationRequest).save({
          ...requestBase,
          outcome: candidates.length ? 'SUBMITTED_FOR_REVIEW' : 'CREATED',
          villageId: village.id,
          candidateSnapshot: candidates,
        });
        if (candidates.length) {
          await m.getRepository(VillageDuplicateCandidate).save(
            candidates.map((c) => ({
              villageId: village.id,
              candidateVillageId: c.village.id,
              registrationRequestId: request.id,
              score: c.score,
              reasons: c.reasons,
              distanceKm: c.distanceKm,
              status: 'OPEN' as const,
            })),
          );
        }
        await this.audit.log(
          {
            actorUserId: auth.user.id,
            action: 'VILLAGE_REGISTERED',
            entityType: 'village',
            entityId: village.id,
            metadata: { status, name: village.name, stateCode: village.stateCode, candidateCount: candidates.length },
            meta,
          },
          m,
        );
        return village;
      });
      return {
        village: toVillageDetail(village),
        outcome: candidates.length ? ('SUBMITTED_FOR_REVIEW' as const) : ('CREATED' as const),
        candidates,
      };
    } catch (e) {
      // A concurrent registration of the same identity won the race: report it as an exact duplicate.
      if (isIdentityViolation(e)) {
        const winner = await this.duplicates.findExact(identity, dto.stateCode);
        if (winner) return this.rejectExact(auth, winner, requestBase, meta);
      }
      throw e;
    }
  }

  private async rejectExact(auth: AuthContext, existingId: string, requestBase: Partial<VillageRegistrationRequest>, meta: RequestMeta): Promise<never> {
    const request = await this.dataSource.getRepository(VillageRegistrationRequest).save({
      ...requestBase,
      outcome: 'BLOCKED_EXACT_DUPLICATE',
      matchedVillageId: existingId,
      candidateSnapshot: [],
    });
    await this.audit.log({
      actorUserId: auth.user.id,
      action: 'VILLAGE_REGISTRATION_BLOCKED_DUPLICATE',
      entityType: 'village',
      entityId: existingId,
      metadata: { registrationRequestId: request.id },
      meta,
    });
    throw AppException.conflict(ErrorCode.VILLAGE_EXACT_DUPLICATE, 'This village is already registered.', {
      registrationRequestId: request.id,
      existingVillage: await this.existingVillagePayload(existingId),
      actions: EXISTING_VILLAGE_ACTIONS,
    });
  }

  /** Public details of an existing village, plus the owner's display name (never phone/email). */
  private async existingVillagePayload(villageId: string) {
    const village = await this.policy.getVillageOrThrow(villageId);
    const [owner]: Array<{ full_name: string | null }> = await this.dataSource.query(
      `SELECT u.full_name FROM village_admins va JOIN users u ON u.id = va.user_id
        WHERE va.village_id = $1 AND va.role = 'OWNER' AND va.revoked_at IS NULL`,
      [villageId],
    );
    const memberCount = await this.memberCount(villageId);
    return { ...toVillageSummary(village), description: village.description, ownerDisplayName: owner?.full_name ?? null, memberCount };
  }

  async list(query: ListVillagesQueryDto) {
    const params: unknown[] = [PUBLIC_STATUSES];
    const where: string[] = [`v.status = ANY($1)`];
    let order = 'v.name ASC';
    if (query.q) {
      const qNorm = normalizeVillageName(query.q);
      const qPhon = phoneticKey(query.q);
      params.push(qNorm, qPhon);
      const a = params.length - 1;
      const b = params.length;
      where.push(`(v.name_normalized LIKE '%' || $${a} || '%' OR v.name_phonetic % $${b} OR v.name_normalized % $${a})`);
      order = `GREATEST(similarity(v.name_normalized, $${a}), similarity(v.name_phonetic, $${b})) DESC, v.name ASC`;
    }
    if (query.stateCode) {
      params.push(query.stateCode);
      where.push(`v.state_code = $${params.length}`);
    }
    if (query.districtCode) {
      params.push(query.districtCode);
      where.push(`v.district_code = $${params.length}`);
    }
    if (query.mandalCode) {
      params.push(query.mandalCode);
      where.push(`v.mandal_code = $${params.length}`);
    }
    if (query.district) {
      params.push(districtKey(query.district));
      where.push(`v.district_key = $${params.length}`);
    }
    if (query.mandal) {
      params.push(mandalKey(query.mandal));
      where.push(`v.mandal_key = $${params.length}`);
    }
    return this.pagedVillages(where, params, order, query.page, query.limit);
  }

  /** Shared paging query (also used by the admin village list). */
  async pagedVillages(where: string[], params: unknown[], order: string, page: number, limit: number) {
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [{ total }]: Array<{ total: string }> = await this.dataSource.query(`SELECT count(*) AS total FROM villages v ${whereSql}`, params);
    const ids: Array<{ id: string }> = await this.dataSource.query(
      `SELECT v.id FROM villages v ${whereSql} ORDER BY ${order} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit],
    );
    const villages = ids.length ? await this.dataSource.getRepository(Village).findBy({ id: In(ids.map((r) => r.id)) }) : [];
    const byId = new Map(villages.map((v) => [v.id, v]));
    const counts = await this.memberCounts(ids.map((r) => r.id));
    return {
      items: ids.map((r) => ({ ...toVillageSummary(byId.get(r.id)!), memberCount: counts.get(r.id) ?? 0 })),
      total: Number(total),
      page,
      limit,
    };
  }

  async getDetail(villageId: string, auth: AuthContext | undefined) {
    const village = await this.policy.getVillageOrThrow(villageId);
    const isPlatform = this.policy.isPlatformVillageManager(auth);
    const viewerAdminRole = auth ? await this.policy.adminRole(villageId, auth.user.id) : null;
    if (village.status === 'REJECTED_DUPLICATE' && !isPlatform && !viewerAdminRole && village.createdByUserId !== auth?.user.id) {
      throw AppException.notFound('Village');
    }

    const admins: Array<{ user_id: string; full_name: string | null; role: string }> = await this.dataSource.query(
      `SELECT va.user_id, u.full_name, va.role FROM village_admins va JOIN users u ON u.id = va.user_id
        WHERE va.village_id = $1 AND va.revoked_at IS NULL ORDER BY va.role DESC, va.granted_at`,
      [villageId],
    );

    let viewer = null;
    if (auth) {
      const membership = await this.dataSource.getRepository(VillageMember).findOne({
        where: { villageId, userId: auth.user.id },
        order: { requestedAt: 'DESC' },
      });
      const accessRequests = await this.dataSource.getRepository(VillageAccessRequest).find({
        where: { villageId, requesterUserId: auth.user.id },
        order: { createdAt: 'DESC' },
        take: 5,
      });
      viewer = {
        membershipId: membership?.id ?? null,
        membershipStatus: membership?.status ?? null,
        adminRole: viewerAdminRole,
        canManage: !!viewerAdminRole || isPlatform,
        isPlatformAdmin: isPlatform,
        accessRequests: accessRequests.map((r) => ({ id: r.id, type: r.type, status: r.status, createdAt: r.createdAt })),
      };
    }

    return {
      ...toVillageDetail(village),
      memberCount: await this.memberCount(villageId),
      ...(await this.teamAndPlayerCounts(villageId)),
      admins: admins.map((a) => ({ userId: a.user_id, displayName: a.full_name ?? 'Unnamed user', role: a.role })),
      viewer,
    };
  }

  async update(villageId: string, auth: AuthContext, dto: UpdateVillageDto, meta: RequestMeta) {
    const changesIdentity = IDENTITY_FIELDS.some((f) => dto[f] !== undefined);
    if (changesIdentity && !this.policy.isPlatformVillageManager(auth)) {
      throw AppException.forbidden('Village name and location can only be changed by a Platform Admin');
    }
    const changesLocation = dto.stateCode !== undefined || dto.districtCode !== undefined || dto.mandalCode !== undefined;
    if (changesLocation && (dto.districtCode === undefined || dto.mandalCode === undefined)) {
      throw AppException.badRequest(ErrorCode.INVALID_LOCATION, 'Changing the location needs the district and the mandal');
    }
    try {
      await this.dataSource.transaction(async (m) => {
        await this.policy.assertCanManage(auth, villageId, m);
        const village = await m.getRepository(Village).createQueryBuilder('v').setLock('pessimistic_write').where('v.id = :villageId', { villageId }).getOne();
        if (!village) throw AppException.notFound('Village');
        if (village.status === 'REJECTED_DUPLICATE') {
          throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'A village rejected as a duplicate cannot be edited');
        }

        const before = toVillageDetail(village);
        const next = { ...village };
        for (const key of ['gramPanchayat', 'pinCode', 'description', 'imageUrl', 'latitude', 'longitude', 'membersCanAddPlayers', ...IDENTITY_FIELDS] as const) {
          if (dto[key] !== undefined) (next as Record<string, unknown>)[key] = dto[key];
        }
        this.assertGpsPair(next);
        if (changesLocation) {
          Object.assign(next, await this.reference.resolveLocation(next.stateCode, dto.districtCode!, dto.mandalCode!, m));
        }
        if (changesIdentity) {
          const identity = computeIdentity(next);
          const exactId = await this.duplicates.findExact(identity, next.stateCode, village.id, m);
          if (exactId) {
            throw AppException.conflict(ErrorCode.VILLAGE_EXACT_DUPLICATE, 'Another village already has this name and location.', {
              existingVillage: await this.existingVillagePayload(exactId),
            });
          }
          Object.assign(next, identity);
        }
        await m.getRepository(Village).save(next);
        const after = toVillageDetail(next as Village);
        const diff = Object.fromEntries(
          Object.keys(after)
            .filter((k) => k !== 'updatedAt' && JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify((after as Record<string, unknown>)[k]))
            .map((k) => [k, { from: (before as Record<string, unknown>)[k], to: (after as Record<string, unknown>)[k] }]),
        );
        await this.audit.log(
          { actorUserId: auth.user.id, action: changesIdentity ? 'VILLAGE_IDENTITY_UPDATED' : 'VILLAGE_UPDATED', entityType: 'village', entityId: villageId, metadata: diff, meta },
          m,
        );
      });
    } catch (e) {
      if (isIdentityViolation(e)) throw AppException.conflict(ErrorCode.VILLAGE_EXACT_DUPLICATE, 'Another village already has this name and location.');
      throw e;
    }
    return this.getDetail(villageId, auth);
  }

  /** Candidate list for an existing village (Platform Admin review tooling). */
  async candidatesForExisting(villageId: string): Promise<DuplicateCandidate[]> {
    const v = await this.policy.getVillageOrThrow(villageId);
    return this.duplicates.findCandidates({
      identity: { nameNormalized: v.nameNormalized, nameKey: v.nameKey, namePhonetic: v.namePhonetic, districtKey: v.districtKey, mandalKey: v.mandalKey },
      stateCode: v.stateCode,
      latitude: v.latitude,
      longitude: v.longitude,
      excludeVillageId: v.id,
    });
  }

  private async teamAndPlayerCounts(villageId: string): Promise<{ teamCount: number; playerCount: number }> {
    const [row]: Array<{ teams: number; players: number }> = await this.dataSource.query(
      `SELECT (SELECT count(*)::int FROM teams WHERE village_id = $1 AND status = 'ACTIVE') AS teams,
              (SELECT count(*)::int FROM players WHERE village_id = $1 AND status = 'ACTIVE') AS players`,
      [villageId],
    );
    return { teamCount: row.teams, playerCount: row.players };
  }

  async memberCount(villageId: string, manager?: EntityManager): Promise<number> {
    return (manager ?? this.dataSource.manager).getRepository(VillageMember).countBy({ villageId, status: 'APPROVED' });
  }

  private async memberCounts(ids: string[]): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows: Array<{ village_id: string; n: string }> = await this.dataSource.query(
      `SELECT village_id, count(*) AS n FROM village_members WHERE status = 'APPROVED' AND village_id = ANY($1) GROUP BY village_id`,
      [ids],
    );
    return new Map(rows.map((r) => [r.village_id, Number(r.n)]));
  }

  private assertGpsPair(v: { latitude?: number | null; longitude?: number | null }) {
    if ((v.latitude == null) !== (v.longitude == null)) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, 'Provide both latitude and longitude, or neither');
    }
  }
}
