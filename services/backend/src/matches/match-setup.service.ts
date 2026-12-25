import { normalizePhone } from '../auth/phone';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { Match, MatchOfficial, MatchScorer, MatchSquad, MatchTeam, MatchToss } from '../entities/match.entities';
import { Player } from '../entities/team.entities';
import { NotificationsService } from '../notifications/notifications.service';
import { VillagePolicy } from '../villages/village-policy.service';
import { EligiblePlayersQueryDto, NewGuestDto, SetOfficialsDto, SquadDto, TossDto } from './match.dto';
import { normalizePersonName, personPhoneticKey } from '../villages/identity/village-identity';
import { MatchAccess } from './match-access.service';
import { ScoringService } from '../scoring/scoring.service';
import { MatchesService } from './matches.service';


/** Why a user is suggested as scorer. */
type ScorerReason = 'CAPTAIN' | 'TEAM_OWNER' | 'MATCH_PLAYER' | 'GUEST_PLAYER' | 'TEAM_PLAYER' | 'VILLAGE_ADMIN' | 'MEMBER' | 'BY_PHONE';
const isUniqueViolation = (e: unknown, constraint: string) =>
  (e as { code?: string })?.code === '23505' && (e as { constraint?: string }).constraint === constraint;

/** Squads, scorers, officials, toss and start. Squads lock at the toss (approved rule). */
@Injectable()
export class MatchSetupService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly access: MatchAccess,
    private readonly matches: MatchesService,
    private readonly policy: VillagePolicy,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly scoring: ScoringService,
  ) {}

  /**
   * Replaces one side's squad: playing XI (in batting order), substitutes, captain and wicket-keeper.
   * Anyone not in the team's current squad is a guest; guests must be active players of some village.
   */
  async setSquad(matchId: string, auth: AuthContext, dto: SquadDto, meta: RequestMeta) {
    try {
      await this.dataSource.transaction(async (m) => {
        const ctx = await this.access.load(matchId, m, true);
        const viewer = await this.access.viewer(ctx, auth, m);
        this.access.assertCanManageSide(viewer, dto.side);
        const { match, sides } = ctx;
        if (!['DRAFT', 'SCHEDULED'].includes(match.status)) throw AppException.conflict(ErrorCode.MATCH_LOCKED, 'Squads are locked after the toss');
        const side = sides[dto.side];
        const other = sides[dto.side === 'A' ? 'B' : 'A'];
        const substitutes = dto.substitutes ?? [];

        if (dto.playing.length > match.playersPerSide) {
          throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, `A side has ${match.playersPerSide} players; ${dto.playing.length} were picked`);
        }
        const all = [...dto.playing, ...substitutes];
        if (new Set(all).size !== all.length) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'A player cannot be both playing and a substitute');
        for (const [field, id] of [['captain', dto.captainPlayerId], ['wicket-keeper', dto.wicketKeeperPlayerId]] as const) {
          if (id && !dto.playing.includes(id)) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, `The ${field} must be in the playing XI`);
        }

        const players = all.length ? await m.getRepository(Player).findBy({ id: In(all) }) : [];
        if (players.length !== all.length) throw AppException.notFound('Player');
        const inactive = players.find((p) => p.status !== 'ACTIVE');
        if (inactive) throw AppException.badRequest(ErrorCode.PLAYER_NOT_ELIGIBLE, `${inactive.displayName} is inactive`);
        const clash = await m.getRepository(MatchSquad).findOneBy({ matchTeamId: other.id, playerId: In(all) });
        if (clash) {
          const p = players.find((x) => x.id === clash.playerId)!;
          throw AppException.conflict(ErrorCode.PLAYER_NOT_ELIGIBLE, `${p.displayName} is already in ${other.teamName}'s squad`);
        }
        const teamSquad: Array<{ player_id: string }> = await m.query(`SELECT player_id FROM team_players WHERE team_id = $1 AND left_at IS NULL`, [side.teamId]);
        const regulars = new Set(teamSquad.map((r) => r.player_id));
        const guests = all.filter((id) => !regulars.has(id));
        if (guests.length > match.maxGuestsPerTeam) {
          throw AppException.badRequest(
            ErrorCode.PLAYER_NOT_ELIGIBLE,
            match.maxGuestsPerTeam === 0
              ? `Only players of ${side.teamName} can play in this match (no guests)`
              : `At most ${match.maxGuestsPerTeam} guest players per team; ${guests.length} picked`,
          );
        }

        await m.delete(MatchSquad, { matchTeamId: side.id });
        await m.getRepository(MatchSquad).insert([
          ...dto.playing.map((playerId, i) => ({ matchId, matchTeamId: side.id, playerId, role: 'PLAYING' as const, isGuest: !regulars.has(playerId), battingOrder: i + 1, addedBy: auth.user.id })),
          ...substitutes.map((playerId) => ({ matchId, matchTeamId: side.id, playerId, role: 'SUBSTITUTE' as const, isGuest: !regulars.has(playerId), battingOrder: null, addedBy: auth.user.id })),
        ]);
        await m.update(MatchTeam, { id: side.id }, {
          captainPlayerId: dto.captainPlayerId ?? null,
          wicketKeeperPlayerId: dto.wicketKeeperPlayerId ?? null,
        });
        await this.audit.log(
          {
            actorUserId: auth.user.id,
            action: 'MATCH_SQUAD_SET',
            entityType: 'match',
            entityId: matchId,
            metadata: { side: dto.side, playing: dto.playing, substitutes, guests, captain: dto.captainPlayerId ?? null, keeper: dto.wicketKeeperPlayerId ?? null },
            meta,
          },
          m,
        );
        // In a same-village match the organiser may pick the other team's squad: tell that team.
        if (!(await this.access.isTeamManager(auth, side.teamId, m))) {
          await this.notifications.notify(
            await this.access.teamContacts(side.teamId, false, m),
            { type: 'MATCH_SQUAD_SET', title: `Squad picked for ${side.teamName}`, body: `${match.title}: check it before the toss.`, link: `/matches/${matchId}`, entityType: 'match', entityId: matchId },
            auth.user.id,
            m,
          );
        }
      });
    } catch (e) {
      if (isUniqueViolation(e, 'uq_match_squads_player')) throw AppException.conflict(ErrorCode.PLAYER_NOT_ELIGIBLE, 'A player is already in the other squad');
      throw e;
    }
    return this.matches.get(matchId, auth);
  }

  /** One scorer per team (PRD §8.1): an approved member of that team's village. Same person may score both sides. */
  async assignScorer(matchId: string, auth: AuthContext, side: 'A' | 'B', userId: string, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const ctx = await this.access.load(matchId, m, true);
      this.access.assertCanManageSide(await this.access.viewer(ctx, auth, m), side);
      const { match, sides } = ctx;
      if (['COMPLETED', 'ABANDONED', 'CANCELLED'].includes(match.status)) throw AppException.conflict(ErrorCode.MATCH_LOCKED, `This match is ${match.status.toLowerCase()}`);
      const team = sides[side];
      // Anyone with an active account may score: a player of the team, its captain or owner, a village admin,
      // a guest player, or any other registered user (found by mobile number).
      const [scorer] = await m.query(`SELECT id FROM users WHERE id = $1 AND status = 'ACTIVE'`, [userId]);
      if (!scorer) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'The scorer must be a registered user with an active account');
      const existing = await m.getRepository(MatchScorer).findOneBy({ matchTeamId: team.id });
      if (existing?.userId === userId) return;
      if (existing) await m.update(MatchScorer, { id: existing.id }, { userId, assignedBy: auth.user.id, assignedAt: new Date() });
      else await m.getRepository(MatchScorer).insert({ matchTeamId: team.id, userId, assignedBy: auth.user.id });
      await this.audit.log({ actorUserId: auth.user.id, action: 'MATCH_SCORER_ASSIGNED', entityType: 'match', entityId: matchId, metadata: { side, userId, replaced: existing?.userId ?? null }, meta }, m);
      await this.notifications.notify(
        [userId],
        { type: 'MATCH_SCORER_ASSIGNED', title: `You are the scorer for ${team.teamName}`, body: `${match.title}. You can enter scores only while ${team.teamName} is batting.`, link: `/matches/${matchId}`, entityType: 'match', entityId: matchId },
        auth.user.id,
        m,
      );
    });
    return this.matches.get(matchId, auth);
  }

  /** Umpires and referee. They never get scoring permission (PRD §2.9). */
  async setOfficials(matchId: string, auth: AuthContext, dto: SetOfficialsDto, meta: RequestMeta) {
    const limits = { UMPIRE: 2, THIRD_UMPIRE: 1, REFEREE: 1 };
    for (const role of Object.keys(limits) as Array<keyof typeof limits>) {
      if (dto.officials.filter((o) => o.role === role).length > limits[role]) {
        throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, `At most ${limits[role]} ${role.toLowerCase().replace('_', ' ')}(s)`);
      }
    }
    await this.dataSource.transaction(async (m) => {
      const ctx = await this.access.load(matchId, m, true);
      this.access.assertCanControl(await this.access.viewer(ctx, auth, m));
      if (['COMPLETED', 'ABANDONED', 'CANCELLED'].includes(ctx.match.status)) throw AppException.conflict(ErrorCode.MATCH_LOCKED, 'This match is closed');
      const rows = [];
      for (const o of dto.officials) {
        let name = o.displayName;
        if (o.userId) {
          const [u] = await m.query(`SELECT full_name FROM users WHERE id = $1 AND status = 'ACTIVE'`, [o.userId]);
          if (!u) throw AppException.notFound('User');
          name = name ?? u.full_name ?? 'Unnamed user';
        }
        if (!name) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Give each official a name or a user');
        rows.push({ matchId, role: o.role, userId: o.userId ?? null, displayName: name });
      }
      await m.delete(MatchOfficial, { matchId });
      if (rows.length) await m.getRepository(MatchOfficial).insert(rows);
      await this.audit.log({ actorUserId: auth.user.id, action: 'MATCH_OFFICIALS_SET', entityType: 'match', entityId: matchId, metadata: { officials: rows.map((r) => ({ role: r.role, name: r.displayName })) }, meta }, m);
      await this.notifications.notify(
        rows.map((r) => r.userId),
        { type: 'MATCH_OFFICIAL_ASSIGNED', title: `You are an official for ${ctx.match.title}`, body: null, link: `/matches/${matchId}`, entityType: 'match', entityId: matchId },
        auth.user.id,
        m,
      );
    });
    return this.matches.get(matchId, auth);
  }

  /** The toss decides the first innings and locks both squads. It may be corrected until the match starts. */
  async toss(matchId: string, auth: AuthContext, dto: TossDto, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const ctx = await this.access.load(matchId, m, true);
      this.access.assertCanControl(await this.access.viewer(ctx, auth, m));
      const { match, sides } = ctx;
      const readiness = await this.matches.readiness(ctx, m);
      if (!readiness.canToss) {
        if (!['SCHEDULED', 'TOSS_COMPLETED'].includes(match.status)) throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, `The toss cannot be recorded for a ${match.status.toLowerCase()} match`);
        throw AppException.badRequest(ErrorCode.MATCH_NOT_READY, 'The match is not ready for the toss', { problems: readiness.problems.filter((p) => p.stage === 'TOSS') });
      }
      const winner = sides[dto.wonBy];
      const loser = sides[dto.wonBy === 'A' ? 'B' : 'A'];
      const battingFirst = dto.decision === 'BAT' ? winner : loser;
      const previous = await m.getRepository(MatchToss).findOneBy({ matchId });
      await m.getRepository(MatchToss).save({ matchId, wonByMatchTeamId: winner.id, decision: dto.decision, battingFirstMatchTeamId: battingFirst.id, recordedBy: auth.user.id });
      await m.update(Match, { id: matchId }, { status: 'TOSS_COMPLETED' });
      await this.audit.log(
        { actorUserId: auth.user.id, action: previous ? 'MATCH_TOSS_CORRECTED' : 'MATCH_TOSS_RECORDED', entityType: 'match', entityId: matchId, metadata: { wonBy: dto.wonBy, decision: dto.decision }, meta },
        m,
      );
      await this.notifications.notify(
        await this.matches.matchPeople(ctx, m),
        {
          type: 'MATCH_TOSS',
          title: `Toss: ${winner.teamName} won and chose to ${dto.decision === 'BAT' ? 'bat' : 'bowl'}`,
          body: `${match.title}. ${battingFirst.teamName} bat first.`,
          link: `/matches/${matchId}`,
          entityType: 'match',
          entityId: matchId,
        },
        auth.user.id,
        m,
      );
    });
    return this.matches.get(matchId, auth);
  }

  /** Validates the whole setup (PRD Phase 3, criterion 5) and puts the match live. Scoring starts in Phase 4. */
  async start(matchId: string, auth: AuthContext, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const ctx = await this.access.load(matchId, m, true);
      this.access.assertCanControl(await this.access.viewer(ctx, auth, m));
      const { match } = ctx;
      if (match.status !== 'TOSS_COMPLETED') {
        const readiness = await this.matches.readiness(ctx, m);
        if (match.status === 'SCHEDULED') throw AppException.badRequest(ErrorCode.MATCH_NOT_READY, 'Record the toss first', { problems: readiness.problems });
        throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, `A ${match.status.toLowerCase()} match cannot be started`);
      }
      const readiness = await this.matches.readiness(ctx, m);
      if (!readiness.canStart) throw AppException.badRequest(ErrorCode.MATCH_NOT_READY, 'The match is not ready to start', { problems: readiness.problems });
      await m.update(Match, { id: matchId }, { status: 'LIVE', startedAt: new Date() });
      await this.scoring.createFirstInnings(matchId, m);
      await this.audit.log({ actorUserId: auth.user.id, action: 'MATCH_STARTED', entityType: 'match', entityId: matchId, metadata: {}, meta }, m);
      await this.notifications.notify(
        await this.matches.matchPeople(ctx, m),
        { type: 'MATCH_STARTED', title: `${match.title} has started`, body: `${match.venue}`, link: `/matches/${matchId}`, entityType: 'match', entityId: matchId },
        auth.user.id,
        m,
      );
    });
    return this.matches.get(matchId, auth);
  }

  /**
   * Players for a side: the team's current squad, plus (with a name search) guest candidates from any
   * village. Each entry says whether the player is already in the other side's squad.
   */
  async eligiblePlayers(matchId: string, auth: AuthContext, q: EligiblePlayersQueryDto) {
    const ctx = await this.access.load(matchId);
    this.access.assertCanManageSide(await this.access.viewer(ctx, auth), q.side);
    const side = ctx.sides[q.side];
    const other = ctx.sides[q.side === 'A' ? 'B' : 'A'];
    const taken = new Set((await this.dataSource.getRepository(MatchSquad).findBy({ matchTeamId: other.id })).map((r) => r.playerId));
    const rows: Array<{ id: string; display_name: string; primary_role: string; jersey_number: number | null; village_id: string; village_name: string }> = await this.dataSource.query(
      `SELECT p.id, p.display_name, p.primary_role, COALESCE(tp.jersey_number, p.jersey_number) AS jersey_number, p.village_id, v.name AS village_name
         FROM team_players tp JOIN players p ON p.id = tp.player_id JOIN villages v ON v.id = p.village_id
        WHERE tp.team_id = $1 AND tp.left_at IS NULL AND p.status = 'ACTIVE' ORDER BY p.display_name`,
      [side.teamId],
    );
    const squadIds = new Set(rows.map((r) => r.id));
    let guests: typeof rows = [];
    if (q.q && q.q.length >= 2) {
      guests = await this.dataSource.query(
        `SELECT p.id, p.display_name, p.primary_role, p.jersey_number, p.village_id, v.name AS village_name
           FROM players p JOIN villages v ON v.id = p.village_id
          WHERE p.status = 'ACTIVE' AND v.status = 'ACTIVE' AND NOT (p.id = ANY($2))
            AND (p.name_normalized LIKE '%' || lower($1) || '%' OR similarity(p.name_normalized, lower($1)) > 0.35)
          ORDER BY (p.village_id = $3) DESC, similarity(p.name_normalized, lower($1)) DESC LIMIT 20`,
        [q.q, [...squadIds], side.villageId],
      );
    }
    const entry = (r: (typeof rows)[number], isGuest: boolean) => ({
      playerId: r.id,
      displayName: r.display_name,
      primaryRole: r.primary_role,
      jerseyNumber: r.jersey_number,
      isGuest,
      villageName: r.village_name,
      inOtherSquad: taken.has(r.id),
    });
    return { squad: rows.map((r) => entry(r, false)), guests: guests.map((r) => entry(r, true)), maxGuests: ctx.match.maxGuestsPerTeam };
  }

  /**
   * "New guest" in the squad picker: someone with no player profile anywhere. Whoever may pick this side's squad
   * adds them by name; they join the side's village player list (no account needed) and come back ready to pick,
   * counting as a guest. Similar names in that village are returned first so an existing profile is reused.
   */
  async addGuest(matchId: string, auth: AuthContext, dto: NewGuestDto, meta: RequestMeta) {
    return this.dataSource.transaction(async (m) => {
      const ctx = await this.access.load(matchId, m, true);
      this.access.assertCanManageSide(await this.access.viewer(ctx, auth, m), dto.side);
      if (!['DRAFT', 'SCHEDULED'].includes(ctx.match.status)) throw AppException.conflict(ErrorCode.MATCH_LOCKED, 'Squads are locked after the toss');
      if (ctx.match.maxGuestsPerTeam === 0) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'This match does not allow guest players');
      const side = ctx.sides[dto.side];
      const normalized = normalizePersonName(dto.displayName);
      const phonetic = personPhoneticKey(dto.displayName);
      const similar: Array<{ id: string; display_name: string; village_name: string }> = await m.query(
        `SELECT p.id, p.display_name, v.name AS village_name FROM players p JOIN villages v ON v.id = p.village_id
          WHERE p.village_id = $1 AND p.status = 'ACTIVE' AND (p.name_normalized = $2 OR p.name_phonetic = $3 OR similarity(p.name_normalized, $2) >= 0.6)
          ORDER BY similarity(p.name_normalized, $2) DESC LIMIT 5`,
        [side.villageId, normalized, phonetic],
      );
      if (similar.length && !dto.confirmNotDuplicate) {
        throw AppException.conflict(ErrorCode.PLAYER_POSSIBLE_DUPLICATE, 'Players with similar names already exist. Pick one of them, or confirm this is someone new.', {
          candidates: similar.map((s) => ({ playerId: s.id, displayName: s.display_name, villageName: s.village_name })),
        });
      }
      const saved = await m.getRepository(Player).save({
        villageId: side.villageId,
        userId: null,
        displayName: dto.displayName,
        nameNormalized: normalized,
        namePhonetic: phonetic,
        dateOfBirth: null,
        primaryRole: 'BATTER',
        battingStyle: null,
        bowlingStyle: null,
        jerseyNumber: null,
        status: 'ACTIVE',
        createdBy: auth.user.id,
      });
      await this.audit.log(
        { actorUserId: auth.user.id, action: 'PLAYER_CREATED', entityType: 'player', entityId: saved.id, metadata: { villageId: side.villageId, asGuestForMatch: matchId, side: dto.side }, meta },
        m,
      );
      const [village]: Array<{ name: string }> = await m.query(`SELECT name FROM villages WHERE id = $1`, [side.villageId]);
      return { playerId: saved.id, displayName: saved.displayName, primaryRole: saved.primaryRole, jerseyNumber: null, isGuest: true, villageName: village.name, inOtherSquad: false };
    });
  }

  /** Approved members of the side's village, for choosing the scorer. */
  /**
   * Suggested scorers for a side, most relevant first: the captain and team owner, players in this match's
   * squad (guests included), the team's other players, village admins, then village members. A mobile number
   * in `q` also finds any other registered user (names are never searched across all users).
   */
  async scorerCandidates(matchId: string, auth: AuthContext, side: 'A' | 'B', q?: string) {
    const ctx = await this.access.load(matchId);
    this.access.assertCanManageSide(await this.access.viewer(ctx, auth), side);
    const team = ctx.sides[side];
    const phone = q && /^[+\d][\d\s-]{8,}$/.test(q.trim()) ? (() => {
      try {
        return normalizePhone(q);
      } catch {
        return null;
      }
    })() : null;
    const rows: Array<{ id: string; full_name: string | null; reason: ScorerReason; village_name: string | null }> = await this.dataSource.query(
      `WITH c AS (
         SELECT p.user_id AS id, 0 AS prio, 'CAPTAIN' AS reason, NULL AS village_name FROM teams t JOIN players p ON p.id = t.captain_player_id WHERE t.id = $2 AND p.user_id IS NOT NULL
         UNION ALL SELECT t.owner_user_id, 1, 'TEAM_OWNER', NULL FROM teams t WHERE t.id = $2
         UNION ALL SELECT p.user_id, CASE WHEN p.village_id = $3 THEN 2 ELSE 3 END, CASE WHEN p.village_id = $3 THEN 'MATCH_PLAYER' ELSE 'GUEST_PLAYER' END, v.name
                     FROM match_squads s JOIN players p ON p.id = s.player_id JOIN villages v ON v.id = p.village_id WHERE s.match_team_id = $1 AND p.user_id IS NOT NULL
         UNION ALL SELECT p.user_id, 4, 'TEAM_PLAYER', NULL FROM team_players tp JOIN players p ON p.id = tp.player_id WHERE tp.team_id = $2 AND tp.left_at IS NULL AND p.user_id IS NOT NULL
         UNION ALL SELECT va.user_id, 5, 'VILLAGE_ADMIN', NULL FROM village_admins va WHERE va.village_id = $3 AND va.revoked_at IS NULL
         UNION ALL SELECT vm.user_id, 6, 'MEMBER', NULL FROM village_members vm WHERE vm.village_id = $3 AND vm.status = 'APPROVED'
         UNION ALL SELECT u.id, 7, 'BY_PHONE', NULL FROM users u WHERE $5::text IS NOT NULL AND u.phone_e164 = $5
       ), best AS (
         SELECT DISTINCT ON (c.id) c.id, c.prio, c.reason, c.village_name FROM c ORDER BY c.id, c.prio
       )
       SELECT u.id, u.full_name, best.reason, best.village_name FROM best JOIN users u ON u.id = best.id
        WHERE u.status = 'ACTIVE' AND ($5::text IS NULL OR u.phone_e164 = $5) AND ($4::text IS NULL OR u.full_name ILIKE '%' || $4 || '%')
        ORDER BY best.prio, u.full_name LIMIT 50`,
      [team.id, team.teamId, team.villageId, phone ? null : (q?.trim() || null), phone],
    );
    const label: Record<ScorerReason, (r: (typeof rows)[number]) => string> = {
      CAPTAIN: () => 'Captain',
      TEAM_OWNER: () => 'Team owner',
      MATCH_PLAYER: () => 'Playing in this match',
      GUEST_PLAYER: (r) => `Guest player from ${r.village_name}`,
      TEAM_PLAYER: () => 'Team player',
      VILLAGE_ADMIN: () => `${team.villageName} admin`,
      MEMBER: () => `Member of ${team.villageName}`,
      BY_PHONE: () => 'Found by mobile number',
    };
    return rows.map((r) => ({ userId: r.id, displayName: r.full_name ?? 'Unnamed user', reason: r.reason, label: label[r.reason](r) }));
  }

}
