import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { DEFAULT_RULES, Match, MatchOfficial, MatchScorer, MatchSide, MatchSquad, MatchStatus, MatchTeam, MatchToss } from '../entities/match.entities';
import { Player } from '../entities/team.entities';
import { NotificationsService } from '../notifications/notifications.service';
import { VillagePolicy } from '../villages/village-policy.service';
import { CreateMatchDto, ListMatchesQueryDto, MatchStatusDto, UpdateMatchDto } from './match.dto';
import { MatchAccess, MatchContext, MatchViewer } from './match-access.service';

const HOUR = 3_600_000;

/**
 * Keeps only the properties that were sent. Validated DTO instances declare every field, so a rule the
 * client left out is present as `undefined` and would otherwise wipe out the default when spread.
 */
const definedOnly = <T extends object>(o: T | undefined): Partial<T> =>
  Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) as Partial<T>;
/** Inter-village invitations close 48 h before the start (approved rule), and never later than 1 h before. */
export function invitationExpiry(scheduledAt: Date, now = new Date()): Date {
  const latest = scheduledAt.getTime() - HOUR;
  return new Date(Math.min(latest, Math.max(scheduledAt.getTime() - 48 * HOUR, now.getTime() + 24 * HOUR)));
}

/** Fields whose change needs the opponent's renewed acceptance in an inter-village match. */
const TERMS = ['scheduledAt', 'venue', 'overs', 'ballsPerOver', 'playersPerSide', 'maxGuestsPerTeam', 'rules'] as const;

const UPCOMING: MatchStatus[] = ['SCHEDULED', 'TOSS_COMPLETED'];
const IN_PLAY: MatchStatus[] = ['LIVE', 'INNINGS_BREAK', 'INTERRUPTED'];
const FINISHED: MatchStatus[] = ['COMPLETED', 'ABANDONED', 'CANCELLED'];

const STATUS_TRANSITIONS: Record<MatchStatusDto['action'], { from: MatchStatus[]; to: MatchStatus; reasonRequired: boolean; verb: string }> = {
  CANCEL: { from: ['DRAFT', 'SCHEDULED', 'TOSS_COMPLETED'], to: 'CANCELLED', reasonRequired: true, verb: 'cancelled' },
  ABANDON: { from: ['TOSS_COMPLETED', 'LIVE', 'INNINGS_BREAK', 'INTERRUPTED'], to: 'ABANDONED', reasonRequired: true, verb: 'abandoned' },
  INTERRUPT: { from: ['LIVE', 'INNINGS_BREAK'], to: 'INTERRUPTED', reasonRequired: true, verb: 'interrupted' },
  RESUME: { from: ['INTERRUPTED'], to: 'LIVE', reasonRequired: false, verb: 'resumed' },
};

export interface ReadinessProblem {
  code: string;
  side?: MatchSide;
  stage: 'TOSS' | 'START';
  message: string;
}

@Injectable()
export class MatchesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly access: MatchAccess,
    private readonly policy: VillagePolicy,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Same village: the organiser must manage one of the two teams (owner, captain, village admin); the
   * match is scheduled at once. Different villages: the organiser's own team is side A and side B is invited.
   */
  async create(auth: AuthContext, dto: CreateMatchDto, meta: RequestMeta) {
    if (!auth.user.fullName) throw AppException.badRequest(ErrorCode.PROFILE_INCOMPLETE, 'Add your full name to your profile first');
    if (dto.teamAId === dto.teamBId) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'A team cannot play itself');
    const [teamA, teamB] = [await this.access.getActiveTeam(dto.teamAId), await this.access.getActiveTeam(dto.teamBId)];
    for (const t of [teamA, teamB]) this.assertTeamAvailable(t);
    const sameVillage = teamA.villageId === teamB.villageId;
    const managesA = await this.access.isTeamManager(auth, teamA.id);
    if (sameVillage ? !(managesA || (await this.access.isTeamManager(auth, teamB.id))) : !managesA) {
      throw AppException.forbidden(
        sameVillage
          ? 'Only a village admin, or the owner or captain of one of these teams, can create this match'
          : 'Create the match for a team you own or captain (or of a village you administer)',
      );
    }
    const scheduledAt = this.parseFuture(dto.scheduledAt);
    if (!sameVillage && invitationExpiry(scheduledAt).getTime() < Date.now() + HOUR) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Schedule a match against another village at least 2 hours ahead, so they can respond');
    }

    const match = await this.dataSource.transaction(async (m) => {
      const saved = await m.getRepository(Match).save({
        title: dto.title ?? `${teamA.name} vs ${teamB.name}`,
        matchType: sameVillage ? 'SAME_VILLAGE' : 'INTER_VILLAGE',
        organizerUserId: auth.user.id,
        scheduledAt,
        venue: dto.venue,
        description: dto.description ?? null,
        overs: dto.overs,
        ballsPerOver: dto.ballsPerOver ?? 6,
        playersPerSide: dto.playersPerSide ?? 11,
        maxGuestsPerTeam: dto.maxGuestsPerTeam ?? 2,
        rules: { ...DEFAULT_RULES, ...definedOnly(dto.rules) },
        visibility: dto.visibility ?? 'PUBLIC',
        status: sameVillage ? 'SCHEDULED' : 'DRAFT',
        shareSlug: randomBytes(8).toString('base64url').slice(0, 10),
      });
      const side = (s: MatchSide, t: typeof teamA, invitation: 'ACCEPTED' | 'PENDING') =>
        m.getRepository(MatchTeam).save({
          matchId: saved.id,
          side: s,
          teamId: t.id,
          villageId: t.villageId,
          teamName: t.name,
          villageName: t.villageName,
          invitationStatus: invitation,
          invitationExpiresAt: invitation === 'PENDING' ? invitationExpiry(scheduledAt) : null,
          respondedBy: invitation === 'ACCEPTED' ? auth.user.id : null,
          respondedAt: invitation === 'ACCEPTED' ? new Date() : null,
        });
      await side('A', teamA, 'ACCEPTED');
      await side('B', teamB, sameVillage ? 'ACCEPTED' : 'PENDING');
      await this.audit.log(
        {
          actorUserId: auth.user.id,
          action: 'MATCH_CREATED',
          entityType: 'match',
          entityId: saved.id,
          metadata: { matchType: saved.matchType, teamAId: teamA.id, teamBId: teamB.id, scheduledAt: saved.scheduledAt },
          meta,
        },
        m,
      );
      const when = this.fmtWhen(scheduledAt);
      if (sameVillage) {
        await this.notifications.notify(
          [...(await this.access.teamContacts(teamA.id, false, m)), ...(await this.access.teamContacts(teamB.id, false, m))],
          { type: 'MATCH_SCHEDULED', title: `Match scheduled: ${saved.title}`, body: `${when} at ${saved.venue}`, link: `/matches/${saved.id}`, entityType: 'match', entityId: saved.id },
          auth.user.id,
          m,
        );
      } else {
        await this.notifications.notify(
          await this.access.teamContacts(teamB.id, true, m),
          {
            type: 'MATCH_INVITATION',
            title: `${teamA.name} (${teamA.villageName}) challenge ${teamB.name}`,
            body: `${when} at ${saved.venue}, ${saved.overs} overs. Accept or decline the invitation.`,
            link: `/matches/${saved.id}`,
            entityType: 'match',
            entityId: saved.id,
          },
          auth.user.id,
          m,
        );
      }
      return saved;
    });
    return this.get(match.id, auth);
  }

  /** Opponent (side B of an inter-village match) accepts, declines, or withdraws before the toss. */
  async respond(matchId: string, auth: AuthContext, action: 'ACCEPT' | 'DECLINE', note: string | undefined, meta: RequestMeta) {
    await this.expireInvitations(matchId);
    await this.dataSource.transaction(async (m) => {
      const ctx = await this.access.load(matchId, m, true);
      const { match, sides } = ctx;
      if (match.matchType !== 'INTER_VILLAGE') throw AppException.conflict(ErrorCode.INVITATION_CLOSED, 'Matches within a village need no acceptance');
      if (!(await this.access.isTeamManager(auth, sides.B.teamId, m))) {
        throw AppException.forbidden(`Only the owner, captain or village admins of ${sides.B.teamName} can respond`);
      }
      const b = sides.B;
      const withdrawing = b.invitationStatus === 'ACCEPTED' && action === 'DECLINE';
      if (b.invitationStatus !== 'PENDING' && !(withdrawing && ['DRAFT', 'SCHEDULED'].includes(match.status))) {
        throw AppException.conflict(ErrorCode.INVITATION_CLOSED, `This invitation is ${b.invitationStatus.toLowerCase()}`, { invitationStatus: b.invitationStatus });
      }
      if (['CANCELLED', 'ABANDONED', 'COMPLETED'].includes(match.status)) throw AppException.conflict(ErrorCode.INVITATION_CLOSED, `This match is ${match.status.toLowerCase()}`);
      if (action === 'ACCEPT') this.assertTeamAvailable(await this.access.getActiveTeam(b.teamId, m));

      await m.update(MatchTeam, { id: b.id }, {
        invitationStatus: action === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED',
        respondedBy: auth.user.id,
        respondedAt: new Date(),
        responseNote: note ?? null,
      });
      if (withdrawing) await this.clearSide(m, b);
      await m.update(Match, { id: match.id }, { status: action === 'ACCEPT' ? 'SCHEDULED' : 'DRAFT' });
      const verb = action === 'ACCEPT' ? 'accepted' : withdrawing ? 'withdrew from' : 'declined';
      await this.audit.log(
        { actorUserId: auth.user.id, action: action === 'ACCEPT' ? 'MATCH_INVITATION_ACCEPTED' : withdrawing ? 'MATCH_WITHDRAWN' : 'MATCH_INVITATION_DECLINED', entityType: 'match', entityId: match.id, metadata: { side: 'B', teamId: b.teamId, note: note ?? null }, meta },
        m,
      );
      await this.notifications.notify(
        [match.organizerUserId, ...(await this.access.teamContacts(sides.A.teamId, false, m))],
        {
          type: action === 'ACCEPT' ? 'MATCH_ACCEPTED' : 'MATCH_DECLINED',
          title: `${b.teamName} ${verb} ${match.title}`,
          body: action === 'ACCEPT' ? `The match is on: ${this.fmtWhen(match.scheduledAt)} at ${match.venue}.` : (note ?? 'Choose another opponent or cancel the match.'),
          link: `/matches/${match.id}`,
          entityType: 'match',
          entityId: match.id,
        },
        auth.user.id,
        m,
      );
    });
    return this.get(matchId, auth);
  }

  /** After a decline or expiry (or while still pending), the organiser invites a different team. */
  async changeOpponent(matchId: string, auth: AuthContext, teamId: string, meta: RequestMeta) {
    await this.expireInvitations(matchId);
    await this.dataSource.transaction(async (m) => {
      const ctx = await this.access.load(matchId, m, true);
      this.access.assertCanControl(await this.access.viewer(ctx, auth, m));
      const { match, sides } = ctx;
      if (match.status !== 'DRAFT' || sides.B.invitationStatus === 'ACCEPTED') {
        throw AppException.conflict(ErrorCode.MATCH_LOCKED, 'The opponent can only be changed while the match is not yet accepted');
      }
      const team = await this.access.getActiveTeam(teamId, m);
      this.assertTeamAvailable(team);
      if (team.id === sides.A.teamId) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'A team cannot play itself');
      const sameVillage = team.villageId === sides.A.villageId;
      if (sameVillage && !(await this.access.isTeamManager(auth, sides.A.teamId, m)) && !(await this.access.isTeamManager(auth, team.id, m))) {
        throw AppException.forbidden('You cannot schedule a match between these teams');
      }
      if (!sameVillage && invitationExpiry(match.scheduledAt).getTime() < Date.now() + HOUR) {
        throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Reschedule the match first: it is too soon for a new opponent to respond');
      }
      await this.clearSide(m, sides.B);
      await m.update(MatchTeam, { id: sides.B.id }, {
        teamId: team.id,
        villageId: team.villageId,
        teamName: team.name,
        villageName: team.villageName,
        invitationStatus: sameVillage ? 'ACCEPTED' : 'PENDING',
        invitationExpiresAt: sameVillage ? null : invitationExpiry(match.scheduledAt),
        respondedBy: sameVillage ? auth.user.id : null,
        respondedAt: sameVillage ? new Date() : null,
        responseNote: null,
      });
      const title = match.title === `${sides.A.teamName} vs ${sides.B.teamName}` ? `${sides.A.teamName} vs ${team.name}` : match.title;
      await m.update(Match, { id: match.id }, { matchType: sameVillage ? 'SAME_VILLAGE' : 'INTER_VILLAGE', status: sameVillage ? 'SCHEDULED' : 'DRAFT', title });
      await this.audit.log({ actorUserId: auth.user.id, action: 'MATCH_OPPONENT_CHANGED', entityType: 'match', entityId: match.id, metadata: { from: sides.B.teamId, to: team.id }, meta }, m);
      await this.notifications.notify(
        await this.access.teamContacts(team.id, !sameVillage, m),
        {
          type: sameVillage ? 'MATCH_SCHEDULED' : 'MATCH_INVITATION',
          title: sameVillage ? `Match scheduled: ${title}` : `${sides.A.teamName} (${sides.A.villageName}) challenge ${team.name}`,
          body: `${this.fmtWhen(match.scheduledAt)} at ${match.venue}, ${match.overs} overs.`,
          link: `/matches/${match.id}`,
          entityType: 'match',
          entityId: match.id,
        },
        auth.user.id,
        m,
      );
    });
    return this.get(matchId, auth);
  }

  /** Details and terms, before the toss. Changing the terms of an accepted inter-village match re-opens the invitation. */
  async update(matchId: string, auth: AuthContext, dto: UpdateMatchDto, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const ctx = await this.access.load(matchId, m, true);
      this.access.assertCanControl(await this.access.viewer(ctx, auth, m));
      const { match, sides } = ctx;
      if (!['DRAFT', 'SCHEDULED'].includes(match.status)) throw AppException.conflict(ErrorCode.MATCH_LOCKED, 'Match details are locked after the toss');

      const next: Partial<Match> = {};
      if (dto.title !== undefined) next.title = dto.title;
      if (dto.description !== undefined) next.description = dto.description;
      if (dto.visibility !== undefined) next.visibility = dto.visibility;
      if (dto.venue !== undefined) next.venue = dto.venue;
      if (dto.scheduledAt !== undefined) next.scheduledAt = this.parseFuture(dto.scheduledAt);
      if (dto.overs !== undefined) next.overs = dto.overs;
      if (dto.ballsPerOver !== undefined) next.ballsPerOver = dto.ballsPerOver;
      if (dto.playersPerSide !== undefined) next.playersPerSide = dto.playersPerSide;
      if (dto.maxGuestsPerTeam !== undefined) next.maxGuestsPerTeam = dto.maxGuestsPerTeam;
      if (dto.rules !== undefined) next.rules = { ...match.rules, ...definedOnly(dto.rules) };

      const changed = Object.fromEntries(
        Object.entries(next)
          .filter(([k, v]) => JSON.stringify((match as unknown as Record<string, unknown>)[k]) !== JSON.stringify(v))
          .map(([k, v]) => [k, { from: (match as unknown as Record<string, unknown>)[k], to: v }]),
      );
      if (!Object.keys(changed).length) return;
      const termsChanged = TERMS.some((t) => t in changed);
      const reopen = match.matchType === 'INTER_VILLAGE' && termsChanged && sides.B.invitationStatus !== 'DECLINED';
      const scheduledAt = next.scheduledAt ?? match.scheduledAt;
      if (reopen && invitationExpiry(scheduledAt).getTime() < Date.now() + HOUR) {
        throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Too close to the start for the opponent to confirm the change; choose a later time');
      }
      await m.update(Match, { id: match.id }, { ...next, ...(reopen ? { status: 'DRAFT' as const } : {}) });
      if (reopen) {
        await m.update(MatchTeam, { id: sides.B.id }, { invitationStatus: 'PENDING', invitationExpiresAt: invitationExpiry(scheduledAt), respondedBy: null, respondedAt: null });
      }
      await this.audit.log({ actorUserId: auth.user.id, action: 'MATCH_UPDATED', entityType: 'match', entityId: match.id, metadata: { ...changed, reopenedInvitation: reopen }, meta }, m);
      if (termsChanged) {
        await this.notifications.notify(
          [...(await this.access.teamContacts(sides.A.teamId, false, m)), ...(await this.access.teamContacts(sides.B.teamId, reopen, m))],
          {
            type: reopen ? 'MATCH_INVITATION' : 'MATCH_UPDATED',
            title: reopen ? `${match.title} changed: please confirm again` : `${match.title} was updated`,
            body: `${this.fmtWhen(scheduledAt)} at ${next.venue ?? match.venue}, ${next.overs ?? match.overs} overs.`,
            link: `/matches/${match.id}`,
            entityType: 'match',
            entityId: match.id,
          },
          auth.user.id,
          m,
        );
      }
    });
    return this.get(matchId, auth);
  }

  async changeStatus(matchId: string, auth: AuthContext, dto: MatchStatusDto, meta: RequestMeta) {
    const rule = STATUS_TRANSITIONS[dto.action];
    if (rule.reasonRequired && !dto.reason) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Give a reason');
    await this.dataSource.transaction(async (m) => {
      const ctx = await this.access.load(matchId, m, true);
      this.access.assertCanControl(await this.access.viewer(ctx, auth, m));
      const { match } = ctx;
      if (!rule.from.includes(match.status)) {
        throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, `A ${match.status.toLowerCase().replace('_', ' ')} match cannot be ${rule.verb}`);
      }
      // Resuming during the innings break (no ball of the second innings yet) returns to the break.
      let to = rule.to;
      if (dto.action === 'RESUME') {
        const [second]: Array<{ last_seq: number }> = await m.query(`SELECT last_seq FROM innings WHERE match_id = $1 AND number = 2`, [match.id]);
        if (second && second.last_seq === 0) to = 'INNINGS_BREAK';
      }
      await m.update(Match, { id: match.id }, { status: to, statusReason: dto.reason ?? null });
      await this.audit.log({ actorUserId: auth.user.id, action: `MATCH_${rule.to}`, entityType: 'match', entityId: match.id, metadata: { from: match.status, reason: dto.reason ?? null }, meta }, m);
      await this.notifications.notify(
        [...(await this.matchPeople(ctx, m))],
        { type: `MATCH_${rule.to}`, title: `${match.title} was ${rule.verb}`, body: dto.reason ?? null, link: `/matches/${match.id}`, entityType: 'match', entityId: match.id },
        auth.user.id,
        m,
      );
    });
    return this.get(matchId, auth);
  }

  async list(query: ListMatchesQueryDto, auth?: AuthContext) {
    await this.expireInvitations();
    const params: unknown[] = [];
    const where: string[] = [];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const when = query.when ?? 'ALL';
    if (when === 'UPCOMING') where.push(`m.status = ANY(${p(query.mine ? ['DRAFT', ...UPCOMING] : UPCOMING)})`);
    if (when === 'LIVE') where.push(`m.status = ANY(${p(IN_PLAY)})`);
    if (when === 'RESULTS') where.push(`m.status = ANY(${p(FINISHED)})`);
    if (query.villageId) where.push(`EXISTS (SELECT 1 FROM match_teams x WHERE x.match_id = m.id AND x.village_id = ${p(query.villageId)})`);
    if (query.teamId) where.push(`EXISTS (SELECT 1 FROM match_teams x WHERE x.match_id = m.id AND x.team_id = ${p(query.teamId)})`);
    if (query.playerId) where.push(`EXISTS (SELECT 1 FROM match_squads x WHERE x.match_id = m.id AND x.player_id = ${p(query.playerId)} AND x.role = 'PLAYING')`);
    if (query.from) where.push(`m.scheduled_at >= ${p(query.from)}::date`);
    if (query.to) where.push(`m.scheduled_at < (${p(query.to)}::date + 1)`);
    if (query.matchType) where.push(`m.match_type = ${p(query.matchType)}`);
    if (query.q) {
      const like = p(`%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      where.push(`(m.title ILIKE ${like} OR m.venue ILIKE ${like} OR EXISTS (SELECT 1 FROM match_teams x WHERE x.match_id = m.id AND (x.team_name ILIKE ${like} OR x.village_name ILIKE ${like})))`);
    }
    if (query.mine) {
      if (!auth) throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHENTICATED, 'Log in to see your matches');
      const me = p(auth.user.id);
      where.push(`(m.organizer_user_id = ${me} OR EXISTS (
        SELECT 1 FROM match_teams x JOIN teams t ON t.id = x.team_id LEFT JOIN players c ON c.id = t.captain_player_id
         WHERE x.match_id = m.id AND (t.owner_user_id = ${me} OR c.user_id = ${me}
           OR EXISTS (SELECT 1 FROM village_admins va WHERE va.village_id = x.village_id AND va.user_id = ${me} AND va.revoked_at IS NULL)
           OR EXISTS (SELECT 1 FROM match_scorers s WHERE s.match_team_id = x.id AND s.user_id = ${me}))))`);
    } else {
      where.push(`m.status <> 'DRAFT' AND m.visibility = 'PUBLIC'`);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const order = when === 'RESULTS' ? 'm.scheduled_at DESC' : when === 'ALL' ? 'm.scheduled_at DESC' : 'm.scheduled_at ASC';
    const [{ total }]: Array<{ total: string }> = await this.dataSource.query(`SELECT count(*) AS total FROM matches m ${whereSql}`, params);
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `SELECT m.id FROM matches m ${whereSql} ORDER BY ${order} LIMIT ${p(query.limit)} OFFSET ${p((query.page - 1) * query.limit)}`,
      params,
    );
    return { items: await this.summaries(rows.map((r) => r.id), auth), total: Number(total), page: query.page, limit: query.limit };
  }

  async get(matchId: string, auth?: AuthContext) {
    await this.expireInvitations(matchId);
    const ctx = await this.access.load(matchId);
    const viewer = await this.access.viewer(ctx, auth);
    await this.access.assertCanView(ctx, auth, viewer);
    return this.detail(ctx, viewer);
  }

  /** Setup checks before the toss and before the start (PRD Phase 3, acceptance criterion 5). */
  async readiness(ctx: MatchContext, manager?: EntityManager): Promise<{ canToss: boolean; canStart: boolean; problems: ReadinessProblem[] }> {
    const m = manager ?? this.dataSource.manager;
    const { match, sides } = ctx;
    const problems: ReadinessProblem[] = [];
    if (sides.B.invitationStatus !== 'ACCEPTED') {
      problems.push({ code: 'OPPONENT_NOT_ACCEPTED', side: 'B', stage: 'TOSS', message: `${sides.B.teamName} has not accepted the match` });
    }
    for (const s of [sides.A, sides.B]) {
      const squad = await m.getRepository(MatchSquad).findBy({ matchTeamId: s.id });
      const playing = squad.filter((r) => r.role === 'PLAYING');
      if (playing.length !== match.playersPerSide) {
        problems.push({ code: 'SQUAD_INCOMPLETE', side: s.side, stage: 'TOSS', message: `${s.teamName}: ${playing.length} of ${match.playersPerSide} players picked` });
      }
      const guests = squad.filter((r) => r.isGuest).length;
      if (guests > match.maxGuestsPerTeam) {
        problems.push({ code: 'TOO_MANY_GUESTS', side: s.side, stage: 'TOSS', message: `${s.teamName}: ${guests} guests, the limit is ${match.maxGuestsPerTeam}` });
      }
      const ids = new Set(playing.map((r) => r.playerId));
      if (!s.captainPlayerId || !ids.has(s.captainPlayerId)) problems.push({ code: 'CAPTAIN_MISSING', side: s.side, stage: 'TOSS', message: `${s.teamName}: choose a captain from the playing XI` });
      if (!s.wicketKeeperPlayerId || !ids.has(s.wicketKeeperPlayerId)) {
        problems.push({ code: 'KEEPER_MISSING', side: s.side, stage: 'TOSS', message: `${s.teamName}: choose a wicket-keeper from the playing XI` });
      }
      if (!(await m.getRepository(MatchScorer).existsBy({ matchTeamId: s.id }))) {
        problems.push({ code: 'SCORER_MISSING', side: s.side, stage: 'START', message: `${s.teamName}: assign a scorer` });
      }
    }
    if (!(await m.getRepository(MatchToss).existsBy({ matchId: match.id }))) problems.push({ code: 'TOSS_MISSING', stage: 'START', message: 'Record the toss' });
    const tossBlocked = problems.some((p) => p.stage === 'TOSS');
    return {
      canToss: ['SCHEDULED', 'TOSS_COMPLETED'].includes(match.status) && !tossBlocked,
      canStart: match.status === 'TOSS_COMPLETED' && problems.length === 0,
      problems,
    };
  }

  /** Marks pending invitations past their deadline as EXPIRED and tells the organiser. */
  async expireInvitations(matchId?: string) {
    const result: unknown[] = await this.dataSource.query(
      `UPDATE match_teams SET invitation_status = 'EXPIRED'
        WHERE invitation_status = 'PENDING' AND invitation_expires_at < now() ${matchId ? 'AND match_id = $1' : ''}
        RETURNING match_id, team_name`,
      matchId ? [matchId] : [],
    );
    // TypeORM returns [rows, affectedCount] for UPDATE ... RETURNING on PostgreSQL.
    const expired = (Array.isArray(result[0]) ? result[0] : result) as Array<{ match_id: string; team_name: string }>;
    for (const e of expired) {
      const match = await this.dataSource.getRepository(Match).findOneBy({ id: e.match_id });
      if (match) {
        await this.notifications.notify(
          [match.organizerUserId],
          { type: 'MATCH_INVITATION_EXPIRED', title: `${e.team_name} did not answer in time`, body: `Invite another team for ${match.title}, or cancel it.`, link: `/matches/${match.id}`, entityType: 'match', entityId: match.id },
          null,
        );
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------

  async detail(ctx: MatchContext, viewer: MatchViewer | null) {
    const { match, sides } = ctx;
    const [organizer] = await this.dataSource.query(`SELECT full_name FROM users WHERE id = $1`, [match.organizerUserId]);
    const squads = await this.dataSource.getRepository(MatchSquad).find({ where: { matchId: match.id }, order: { battingOrder: 'ASC' } });
    const players = squads.length ? await this.dataSource.getRepository(Player).findBy({ id: In(squads.map((s) => s.playerId)) }) : [];
    const playerById = new Map(players.map((p) => [p.id, p]));
    const villageNames = new Map<string, string>(
      (
        await this.dataSource.query(`SELECT id, name FROM villages WHERE id = ANY($1)`, [[...new Set(players.map((p) => p.villageId))]])
      ).map((v: { id: string; name: string }) => [v.id, v.name]),
    );
    const scorers: Array<{ match_team_id: string; user_id: string; full_name: string | null }> = await this.dataSource.query(
      `SELECT s.match_team_id, s.user_id, u.full_name FROM match_scorers s JOIN users u ON u.id = s.user_id WHERE s.match_team_id = ANY($1)`,
      [[sides.A.id, sides.B.id]],
    );
    const toss = await this.dataSource.getRepository(MatchToss).findOneBy({ matchId: match.id });
    const officials = await this.dataSource.getRepository(MatchOfficial).find({ where: { matchId: match.id }, order: { role: 'ASC' } });
    const sideOf = (matchTeamId: string): MatchSide => (sides.A.id === matchTeamId ? 'A' : 'B');
    const squadEntry = (s: MatchSquad) => {
      const p = playerById.get(s.playerId)!;
      return {
        playerId: p.id,
        displayName: p.displayName,
        primaryRole: p.primaryRole,
        jerseyNumber: p.jerseyNumber,
        isGuest: s.isGuest,
        guestVillageName: s.isGuest && p.villageId !== (sides.A.id === s.matchTeamId ? sides.A.villageId : sides.B.villageId) ? (villageNames.get(p.villageId) ?? null) : null,
        battingOrder: s.battingOrder,
      };
    };
    const team = (t: MatchTeam) => {
      const scorer = scorers.find((s) => s.match_team_id === t.id);
      return {
        side: t.side,
        teamId: t.teamId,
        teamName: t.teamName,
        villageId: t.villageId,
        villageName: t.villageName,
        invitation: { status: t.invitationStatus, expiresAt: t.invitationExpiresAt, respondedAt: t.respondedAt, note: t.responseNote },
        captainPlayerId: t.captainPlayerId,
        wicketKeeperPlayerId: t.wicketKeeperPlayerId,
        playing: squads.filter((s) => s.matchTeamId === t.id && s.role === 'PLAYING').map(squadEntry),
        substitutes: squads.filter((s) => s.matchTeamId === t.id && s.role === 'SUBSTITUTE').map(squadEntry),
        scorer: scorer ? { userId: scorer.user_id, displayName: scorer.full_name ?? 'Unnamed user' } : null,
      };
    };
    return {
      ...this.summaryFields(match),
      description: match.description,
      ballsPerOver: match.ballsPerOver,
      playersPerSide: match.playersPerSide,
      maxGuestsPerTeam: match.maxGuestsPerTeam,
      rules: match.rules,
      visibility: match.visibility,
      shareSlug: match.shareSlug,
      startedAt: match.startedAt,
      createdAt: match.createdAt,
      organizer: { userId: match.organizerUserId, displayName: (organizer?.full_name as string | null) ?? 'Unnamed user' },
      teams: [team(sides.A), team(sides.B)],
      toss: toss ? { wonBy: sideOf(toss.wonByMatchTeamId), decision: toss.decision, battingFirst: sideOf(toss.battingFirstMatchTeamId), recordedAt: toss.recordedAt } : null,
      officials: officials.map((o) => ({ role: o.role, displayName: o.displayName, userId: o.userId })),
      readiness: await this.readiness(ctx),
      viewer,
    };
  }

  private summaryFields(match: Match) {
    return {
      id: match.id,
      title: match.title,
      matchType: match.matchType,
      status: match.status,
      statusReason: match.statusReason,
      scheduledAt: match.scheduledAt,
      venue: match.venue,
      overs: match.overs,
    };
  }

  private async summaries(ids: string[], auth?: AuthContext) {
    if (!ids.length) return [];
    const matches = await this.dataSource.getRepository(Match).findBy({ id: In(ids) });
    const teams = await this.dataSource.getRepository(MatchTeam).findBy({ matchId: In(ids) });
    const toss = await this.dataSource.getRepository(MatchToss).findBy({ matchId: In(ids) });
    // Cached innings totals and results (Phase 4), so cards can show the score.
    const innings: Array<{ match_id: string; batting_match_team_id: string; runs: number; wickets: number; legal_balls: number; status: string }> = await this.dataSource.query(
      `SELECT match_id, batting_match_team_id, runs, wickets, legal_balls, status FROM innings WHERE match_id = ANY($1) AND status <> 'NOT_STARTED' ORDER BY number`,
      [ids],
    );
    const results: Array<{ match_id: string; summary: string }> = await this.dataSource.query(`SELECT match_id, summary FROM match_results WHERE match_id = ANY($1)`, [ids]);
    const byId = new Map(matches.map((m) => [m.id, m]));
    const out = [];
    for (const id of ids) {
      const match = byId.get(id)!;
      const sides = teams.filter((t) => t.matchId === id).sort((a, b) => a.side.localeCompare(b.side));
      const t = toss.find((x) => x.matchId === id);
      const b = sides.find((s) => s.side === 'B')!;
      out.push({
        ...this.summaryFields(match),
        teams: sides.map((s) => ({ side: s.side, teamId: s.teamId, teamName: s.teamName, villageId: s.villageId, villageName: s.villageName, invitationStatus: s.invitationStatus })),
        toss: t ? { wonBy: t.wonByMatchTeamId === sides[0].id ? 'A' : 'B', decision: t.decision } : null,
        awaitingMyResponse: !!auth && match.matchType === 'INTER_VILLAGE' && b.invitationStatus === 'PENDING' && (await this.access.isTeamManager(auth, b.teamId)),
        scores: innings
          .filter((i) => i.match_id === id)
          .map((i) => ({
            side: (i.batting_match_team_id === sides[0].id ? 'A' : 'B') as MatchSide,
            runs: i.runs,
            wickets: i.wickets,
            overs: `${Math.floor(i.legal_balls / match.ballsPerOver)}.${i.legal_balls % match.ballsPerOver}`,
          })),
        resultSummary: results.find((r) => r.match_id === id)?.summary ?? null,
      });
    }
    return out;
  }

  /** Removes a side's squad, scorer, captain and keeper (opponent changed or withdrew). */
  private async clearSide(m: EntityManager, side: MatchTeam) {
    await m.delete(MatchSquad, { matchTeamId: side.id });
    await m.delete(MatchScorer, { matchTeamId: side.id });
    await m.update(MatchTeam, { id: side.id }, { captainPlayerId: null, wicketKeeperPlayerId: null });
  }

  /** Organiser, both teams' contacts and both scorers. */
  async matchPeople(ctx: MatchContext, m: EntityManager): Promise<string[]> {
    const scorers: Array<{ user_id: string }> = await m.query(`SELECT user_id FROM match_scorers WHERE match_team_id = ANY($1)`, [[ctx.sides.A.id, ctx.sides.B.id]]);
    return [
      ctx.match.organizerUserId,
      ...(await this.access.teamContacts(ctx.sides.A.teamId, false, m)),
      ...(ctx.sides.B.invitationStatus === 'ACCEPTED' ? await this.access.teamContacts(ctx.sides.B.teamId, false, m) : []),
      ...scorers.map((s) => s.user_id),
    ];
  }

  private assertTeamAvailable(t: { name: string; status: string; villageStatus: string }) {
    if (t.status !== 'ACTIVE' || t.villageStatus !== 'ACTIVE') {
      throw AppException.conflict(ErrorCode.TEAM_NOT_AVAILABLE, `${t.name} cannot play: ${t.status !== 'ACTIVE' ? 'the team is inactive' : 'its village is not active'}`);
    }
  }

  private parseFuture(iso: string): Date {
    const d = new Date(iso);
    if (d.getTime() < Date.now() - 5 * 60_000) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'The match must be scheduled in the future');
    if (d.getTime() > Date.now() + 366 * 24 * HOUR) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Schedule the match within the next year');
    return d;
  }

  private fmtWhen(d: Date) {
    return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }
}
