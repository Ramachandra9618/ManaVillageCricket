import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { normalizePhone } from '../auth/phone';
import { TokenService } from '../auth/token.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { User } from '../entities/user.entities';
import { AuditLog, Village, VillageAdmin, VillageDuplicateCandidate, VillageMember } from '../entities/village.entities';
import { RbacService } from '../rbac/rbac.service';
import { toAdminUserDto } from '../users/user.mapper';
import { normalizeVillageName } from '../villages/identity/village-identity';
import { toVillageDetail, toVillageSummary } from '../villages/village.mapper';
import { VillagesService } from '../villages/villages.service';
import { AdminUsersQueryDto, AdminVillagesQueryDto, AuditLogsQueryDto } from './dto/admin.dto';

/** (user_id, village_id) for every village a user owns, administers or is an approved member of; rejected duplicates excluded. */
const USER_VILLAGES_SQL = `
  SELECT x.user_id, x.village_id FROM (
    SELECT user_id, village_id FROM village_admins WHERE revoked_at IS NULL
    UNION SELECT user_id, village_id FROM village_members WHERE status = 'APPROVED'
  ) x JOIN villages vv ON vv.id = x.village_id AND vv.status <> 'REJECTED_DUPLICATE'`;

@Injectable()
export class AdminService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly villages: VillagesService,
    private readonly tokens: TokenService,
    private readonly rbac: RbacService,
    private readonly audit: AuditService,
  ) {}

  async overview() {
    const [users]: Array<Record<string, string>> = await this.dataSource.query(
      `SELECT count(*) AS total,
              count(*) FILTER (WHERE status = 'ACTIVE') AS active,
              count(*) FILTER (WHERE status = 'SUSPENDED') AS suspended,
              count(*) FILTER (WHERE created_at > now() - interval '7 days') AS new_last_7_days
         FROM users`,
    );
    const villageRows: Array<{ status: string; n: string }> = await this.dataSource.query(`SELECT status, count(*) AS n FROM villages GROUP BY status`);
    const [queues]: Array<Record<string, string>> = await this.dataSource.query(
      `SELECT (SELECT count(*) FROM villages WHERE status = 'PENDING_REVIEW') AS pending_reviews,
              (SELECT count(*) FROM village_access_requests WHERE status = 'PENDING' AND type = 'OWNERSHIP_DISPUTE') AS open_disputes,
              (SELECT count(*) FROM village_access_requests WHERE status = 'PENDING' AND type = 'ADMIN_ACCESS') AS pending_admin_requests,
              (SELECT count(*) FROM village_registration_requests WHERE outcome = 'BLOCKED_EXACT_DUPLICATE' AND created_at > now() - interval '7 days') AS blocked_duplicates_last_7_days,
              (SELECT count(*) FROM villages WHERE created_at > now() - interval '7 days') AS villages_last_7_days`,
    );
    return {
      users: { total: +users.total, active: +users.active, suspended: +users.suspended, newLast7Days: +users.new_last_7_days },
      villages: Object.fromEntries(villageRows.map((r) => [r.status, Number(r.n)])),
      queues: {
        pendingVillageReviews: +queues.pending_reviews,
        openOwnershipDisputes: +queues.open_disputes,
        pendingAdminAccessRequests: +queues.pending_admin_requests,
        blockedDuplicatesLast7Days: +queues.blocked_duplicates_last_7_days,
        villagesRegisteredLast7Days: +queues.villages_last_7_days,
      },
    };
  }

  async listUsers(query: AdminUsersQueryDto) {
    const qb = this.dataSource.getRepository(User).createQueryBuilder('u');
    if (query.status) qb.andWhere('u.status = :status', { status: query.status });
    if (query.q) {
      let phone: string | null = null;
      try {
        phone = /\d{6,}/.test(query.q) ? normalizePhone(query.q) : null;
      } catch {
        phone = null;
      }
      if (phone) qb.andWhere('u.phone_e164 = :phone', { phone });
      else qb.andWhere('u.full_name ILIKE :name', { name: `%${query.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` });
    }
    if (query.village) qb.andWhere(`${query.village === 'NONE' ? 'NOT ' : ''}EXISTS (SELECT 1 FROM (${USER_VILLAGES_SQL}) uv WHERE uv.user_id = u.id)`);
    const [rows, total] = await qb.orderBy('u.created_at', 'DESC').skip((query.page - 1) * query.limit).take(query.limit).getManyAndCount();
    const roles = await Promise.all(rows.map((u) => this.rbac.platformRoles(u.id)));
    const villageRows: Array<{ user_id: string; name: string }> = rows.length
      ? await this.dataSource.query(`SELECT uv.user_id, v.name FROM (${USER_VILLAGES_SQL}) uv JOIN villages v ON v.id = uv.village_id WHERE uv.user_id = ANY($1) ORDER BY v.name`, [rows.map((u) => u.id)])
      : [];
    const villagesOf = (id: string) => villageRows.filter((r) => r.user_id === id).map((r) => r.name);
    return { items: rows.map((u, i) => ({ ...toAdminUserDto(u, roles[i]), villages: villagesOf(u.id) })), total, page: query.page, limit: query.limit };
  }

  async setUserStatus(userId: string, status: 'ACTIVE' | 'SUSPENDED', reason: string, auth: AuthContext, meta: RequestMeta) {
    if (userId === auth.user.id) throw AppException.forbidden('You cannot change your own account status');
    return this.dataSource.transaction(async (m) => {
      const user = await m.getRepository(User).findOneBy({ id: userId });
      if (!user) throw AppException.notFound('User');
      if (user.status === status) return toAdminUserDto(user);
      const from = user.status;
      user.status = status;
      await m.save(user);
      if (status === 'SUSPENDED') await this.tokens.revokeAllForUser(userId, 'ACCOUNT_SUSPENDED', m);
      await this.audit.log({ actorUserId: auth.user.id, action: status === 'SUSPENDED' ? 'USER_SUSPENDED' : 'USER_REACTIVATED', entityType: 'user', entityId: userId, metadata: { from, reason }, meta }, m);
      return toAdminUserDto(user);
    });
  }

  listVillages(query: AdminVillagesQueryDto) {
    const params: unknown[] = [];
    const where: string[] = [];
    if (query.status) {
      params.push(query.status);
      where.push(`v.status = $${params.length}`);
    }
    if (query.q) {
      params.push(normalizeVillageName(query.q));
      where.push(`v.name_normalized LIKE '%' || $${params.length} || '%'`);
    }
    return this.villages.pagedVillages(where, params, 'v.created_at DESC', query.page, query.limit);
  }

  async setVillageStatus(villageId: string, action: 'SUSPEND' | 'REACTIVATE', reason: string, auth: AuthContext, meta: RequestMeta) {
    return this.dataSource.transaction(async (m) => {
      const village = await m.getRepository(Village).createQueryBuilder('v').setLock('pessimistic_write').where('v.id = :villageId', { villageId }).getOne();
      if (!village) throw AppException.notFound('Village');
      const allowed = action === 'SUSPEND' ? ['ACTIVE', 'PENDING_REVIEW'] : ['SUSPENDED'];
      if (!allowed.includes(village.status)) {
        throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, `Cannot ${action.toLowerCase()} a ${village.status} village`);
      }
      const from = village.status;
      village.status = action === 'SUSPEND' ? 'SUSPENDED' : 'ACTIVE';
      village.statusReason = action === 'SUSPEND' ? reason : null;
      await m.save(village);
      await this.audit.log({ actorUserId: auth.user.id, action: action === 'SUSPEND' ? 'VILLAGE_SUSPENDED' : 'VILLAGE_REACTIVATED', entityType: 'village', entityId: villageId, metadata: { from, reason }, meta }, m);
      return toVillageDetail(village);
    });
  }

  /**
   * Puts a user into a village as an approved member (for people who signed up but never joined one).
   * A pending request of theirs for that village is approved; otherwise a new approved membership is created.
   */
  async addUserToVillage(userId: string, villageId: string, auth: AuthContext, meta: RequestMeta) {
    return this.dataSource.transaction(async (m) => {
      const user = await m.getRepository(User).findOneBy({ id: userId });
      if (!user) throw AppException.notFound('User');
      if (user.status !== 'ACTIVE') throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'Reactivate this user first');
      const village = await m.getRepository(Village).findOneBy({ id: villageId });
      if (!village) throw AppException.notFound('Village');
      if (!['ACTIVE', 'PENDING_REVIEW'].includes(village.status)) throw AppException.conflict(ErrorCode.VILLAGE_NOT_ACCEPTING_MEMBERS, `${village.name} is not accepting members`);
      await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`membership:${villageId}:${userId}`]);
      const open = await m.getRepository(VillageMember).findOne({ where: { villageId, userId, status: In(['PENDING', 'APPROVED', 'SUSPENDED']) } });
      if (open?.status === 'APPROVED') throw AppException.conflict(ErrorCode.MEMBERSHIP_EXISTS, `${user.fullName ?? 'This user'} is already a member of ${village.name}`);
      if (open?.status === 'SUSPENDED') throw AppException.conflict(ErrorCode.MEMBERSHIP_EXISTS, `${user.fullName ?? 'This user'} is suspended in ${village.name}; reactivate them from the village's member list`);
      const now = new Date();
      const decision = { status: 'APPROVED' as const, decidedBy: auth.user.id, decidedAt: now, decisionNote: 'Added by a platform admin' };
      const membership = open ? (await m.update(VillageMember, { id: open.id }, decision), open.id) : (await m.getRepository(VillageMember).save({ villageId, userId, requestMessage: null, ...decision })).id;
      await this.audit.log(
        { actorUserId: auth.user.id, action: 'VILLAGE_MEMBERSHIP_APPROVED', entityType: 'village', entityId: villageId, metadata: { membershipId: membership, memberUserId: userId, by: 'PLATFORM_ADMIN', hadPendingRequest: !!open }, meta },
        m,
      );
      return { membershipId: membership, villageId, villageName: village.name };
    });
  }

  /**
   * Permanently deletes a match in any status with everything recorded for it (squads, scorers, toss, balls, result
   * and player statistics). Leaderboards and career figures drop it at once because they read player_match_stats.
   */
  async deleteMatch(matchId: string, reason: string, auth: AuthContext, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const [match]: Array<{ id: string; title: string; status: string }> = await m.query(`SELECT id, title, status FROM matches WHERE id = $1 FOR UPDATE`, [matchId]);
      if (!match) throw AppException.notFound('Match');
      const sides = `SELECT id FROM match_teams WHERE match_id = $1`;
      // Lets the ball_events append-only trigger allow this one match's balls to go, until the transaction ends.
      await m.query(`SELECT set_config('mvc.admin_delete_match', $1, true)`, [matchId]);
      await m.query(`DELETE FROM player_match_stats WHERE match_id = $1`, [matchId]);
      await m.query(`DELETE FROM match_results WHERE match_id = $1`, [matchId]);
      await m.query(`DELETE FROM ball_event_corrections WHERE innings_id IN (SELECT id FROM innings WHERE match_id = $1)`, [matchId]);
      await m.query(`DELETE FROM ball_events WHERE match_id = $1`, [matchId]);
      await m.query(`DELETE FROM match_tosses WHERE match_id = $1`, [matchId]);
      await m.query(`DELETE FROM innings WHERE match_id = $1`, [matchId]);
      await m.query(`DELETE FROM match_scorers WHERE match_team_id IN (${sides})`, [matchId]);
      await m.query(`DELETE FROM match_squads WHERE match_id = $1`, [matchId]);
      await m.query(`DELETE FROM match_officials WHERE match_id = $1`, [matchId]);
      await m.query(`DELETE FROM match_teams WHERE match_id = $1`, [matchId]);
      await m.query(`DELETE FROM notifications WHERE entity_type = 'match' AND entity_id = $1`, [matchId]);
      await m.query(`DELETE FROM matches WHERE id = $1`, [matchId]);
      await this.audit.log({ actorUserId: auth.user.id, action: 'MATCH_DELETED', entityType: 'match', entityId: matchId, metadata: { title: match.title, status: match.status, reason }, meta }, m);
    });
  }

  /**
   * Deletes any player. One who never appeared in a match is removed outright. One who did stays as an anonymous
   * "Deleted player" (status DELETED) so old scorecards keep their balls; their statistics are removed and they are
   * hidden from every list, team and profile.
   */
  async deletePlayer(playerId: string, reason: string, auth: AuthContext, meta: RequestMeta) {
    return this.dataSource.transaction(async (m) => {
      const [player]: Array<{ id: string; display_name: string; village_id: string; status: string }> = await m.query(
        `SELECT id, display_name, village_id, status FROM players WHERE id = $1 FOR UPDATE`,
        [playerId],
      );
      if (!player || player.status === 'DELETED') throw AppException.notFound('Player');
      const [{ played }]: Array<{ played: boolean }> = await m.query(
        `SELECT EXISTS (SELECT 1 FROM match_squads WHERE player_id = $1)
             OR EXISTS (SELECT 1 FROM match_teams WHERE captain_player_id = $1 OR wicket_keeper_player_id = $1)
             OR EXISTS (SELECT 1 FROM ball_events WHERE $1 IN (striker_id, non_striker_id, bowler_id, dismissed_player_id, fielder_id))
             OR EXISTS (SELECT 1 FROM player_match_stats WHERE player_id = $1) AS played`,
        [playerId],
      );
      await m.query(`UPDATE teams SET captain_player_id = NULL WHERE captain_player_id = $1`, [playerId]);
      await m.query(`DELETE FROM team_players WHERE player_id = $1`, [playerId]);
      if (played) {
        await m.query(`DELETE FROM player_match_stats WHERE player_id = $1`, [playerId]);
        await m.query(
          `UPDATE players SET status = 'DELETED', display_name = 'Deleted player', name_normalized = 'deleted player', name_phonetic = '',
                  user_id = NULL, date_of_birth = NULL, jersey_number = NULL, photo_url = NULL, batting_style = NULL, bowling_style = NULL, updated_at = now()
            WHERE id = $1`,
          [playerId],
        );
      } else {
        await m.query(`DELETE FROM players WHERE id = $1`, [playerId]);
      }
      await this.audit.log(
        { actorUserId: auth.user.id, action: 'PLAYER_DELETED', entityType: 'player', entityId: playerId, metadata: { name: player.display_name, villageId: player.village_id, keptForScorecards: played, reason }, meta },
        m,
      );
      return { deleted: true, keptForScorecards: played };
    });
  }

  /** PENDING_REVIEW villages with their duplicate candidates and registration context. */
  async listReviews(page: number, limit: number) {
    const [villages, total] = await this.dataSource.getRepository(Village).findAndCount({
      where: { status: 'PENDING_REVIEW' },
      order: { createdAt: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const ids = villages.map((v) => v.id);
    const candidates = ids.length
      ? await this.dataSource.getRepository(VillageDuplicateCandidate).find({ where: { villageId: In(ids) }, relations: { candidateVillage: true }, order: { score: 'DESC' } })
      : [];
    const creators = ids.length ? await this.dataSource.getRepository(User).findBy({ id: In(villages.map((v) => v.createdByUserId)) }) : [];
    const creatorBy = new Map(creators.map((u) => [u.id, u.fullName]));
    return {
      items: villages.map((v) => ({
        village: toVillageDetail(v),
        registeredBy: { id: v.createdByUserId, displayName: creatorBy.get(v.createdByUserId) ?? 'Unnamed user' },
        candidates: candidates
          .filter((c) => c.villageId === v.id)
          .map((c) => ({
            id: c.id,
            village: toVillageSummary(c.candidateVillage!),
            score: c.score,
            reasons: c.reasons,
            distanceKm: c.distanceKm,
            status: c.status,
          })),
      })),
      total,
      page,
      limit,
    };
  }

  async resolveReview(
    villageId: string,
    decision: 'APPROVE' | 'REJECT_AS_DUPLICATE',
    duplicateOfVillageId: string | undefined,
    note: string,
    auth: AuthContext,
    meta: RequestMeta,
  ) {
    return this.dataSource.transaction(async (m) => {
      const village = await m.getRepository(Village).createQueryBuilder('v').setLock('pessimistic_write').where('v.id = :villageId', { villageId }).getOne();
      if (!village) throw AppException.notFound('Village');
      if (village.status !== 'PENDING_REVIEW') throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'Village is not awaiting review');
      const now = new Date();
      const candidates = m.getRepository(VillageDuplicateCandidate);

      if (decision === 'APPROVE') {
        village.status = 'ACTIVE';
        village.statusReason = null;
        await m.save(village);
        await candidates.update({ villageId, status: 'OPEN' }, { status: 'NOT_DUPLICATE', resolvedBy: auth.user.id, resolvedAt: now, resolutionNote: note });
      } else {
        if (!duplicateOfVillageId || duplicateOfVillageId === villageId) {
          throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'duplicateOfVillageId must reference the original village');
        }
        const original = await m.getRepository(Village).findOneBy({ id: duplicateOfVillageId });
        if (!original || !['ACTIVE', 'SUSPENDED', 'PENDING_REVIEW'].includes(original.status)) {
          throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'The original village must be an existing live village');
        }
        village.status = 'REJECTED_DUPLICATE';
        village.duplicateOfVillageId = duplicateOfVillageId;
        village.statusReason = `Duplicate of ${original.name}`;
        await m.save(village);
        await m.update(VillageAdmin, { villageId, revokedAt: IsNull() }, { revokedAt: now, revokedBy: auth.user.id, revokeReason: 'VILLAGE_REJECTED_DUPLICATE' });
        await m.query(`UPDATE village_members SET status = 'LEFT', left_at = now() WHERE village_id = $1 AND status IN ('PENDING','APPROVED','SUSPENDED')`, [villageId]);
        await candidates.update({ villageId, status: 'OPEN' }, { status: 'NOT_DUPLICATE', resolvedBy: auth.user.id, resolvedAt: now, resolutionNote: note });
        const existing = await candidates.findOneBy({ villageId, candidateVillageId: duplicateOfVillageId });
        if (existing) {
          await candidates.update({ id: existing.id }, { status: 'CONFIRMED_DUPLICATE', resolvedBy: auth.user.id, resolvedAt: now, resolutionNote: note });
        } else {
          await candidates.save({ villageId, candidateVillageId: duplicateOfVillageId, score: 1, reasons: ['ADMIN_DECISION'], status: 'CONFIRMED_DUPLICATE', resolvedBy: auth.user.id, resolvedAt: now, resolutionNote: note });
        }
      }
      await this.audit.log(
        { actorUserId: auth.user.id, action: decision === 'APPROVE' ? 'VILLAGE_REVIEW_APPROVED' : 'VILLAGE_REVIEW_REJECTED_DUPLICATE', entityType: 'village', entityId: villageId, metadata: { duplicateOfVillageId, note }, meta },
        m,
      );
      return toVillageDetail(village);
    });
  }

  async auditLogs(query: AuditLogsQueryDto) {
    const qb = this.dataSource.getRepository(AuditLog).createQueryBuilder('a');
    if (query.action) qb.andWhere('a.action = :action', { action: query.action });
    if (query.entityType) qb.andWhere('a.entity_type = :entityType', { entityType: query.entityType });
    if (query.entityId) qb.andWhere('a.entity_id = :entityId', { entityId: query.entityId });
    if (query.actorUserId) qb.andWhere('a.actor_user_id = :actor', { actor: query.actorUserId });
    const [rows, total] = await qb.orderBy('a.id', 'DESC').skip((query.page - 1) * query.limit).take(query.limit).getManyAndCount();
    const actorIds = [...new Set(rows.map((r) => r.actorUserId).filter((x): x is string => !!x))];
    const actors = actorIds.length ? await this.dataSource.getRepository(User).findBy({ id: In(actorIds) }) : [];
    const actorBy = new Map(actors.map((u) => [u.id, u.fullName]));
    return {
      items: rows.map((r) => ({
        id: r.id,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        actor: r.actorUserId ? { id: r.actorUserId, displayName: actorBy.get(r.actorUserId) ?? 'Unnamed user' } : null,
        metadata: r.metadata,
        ip: r.ip,
        createdAt: r.createdAt,
      })),
      total,
      page: query.page,
      limit: query.limit,
    };
  }
}
