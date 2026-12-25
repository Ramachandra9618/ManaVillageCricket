import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { Player } from '../entities/team.entities';
import { Village } from '../entities/village.entities';
import { normalizePersonName, personPhoneticKey } from '../villages/identity/village-identity';
import { toVillageSummary } from '../villages/village.mapper';
import { VillagePolicy } from '../villages/village-policy.service';
import { CreatePlayerDto, ListPlayersQueryDto, SearchPlayersQueryDto, UpdatePlayerDto } from './player.dto';

const isUniqueViolation = (e: unknown, constraint: string) =>
  (e as { code?: string })?.code === '23505' && (e as { constraint?: string }).constraint === constraint;

export type PlayerDuplicateReason = 'SAME_NAME' | 'PHONETIC_MATCH' | 'SIMILAR_NAME' | 'SAME_DATE_OF_BIRTH';

export interface PlayerDuplicateCandidate {
  player: { id: string; displayName: string; primaryRole: string; status: string; isLinked: boolean };
  score: number;
  reasons: PlayerDuplicateReason[];
}

/** Similarity (0-1) at which two names in the same village are worth a warning. */
const NAME_SIMILARITY = 0.5;

export function toPlayerSummary(p: Player) {
  return {
    id: p.id,
    villageId: p.villageId,
    displayName: p.displayName,
    primaryRole: p.primaryRole,
    battingStyle: p.battingStyle,
    bowlingStyle: p.bowlingStyle,
    jerseyNumber: p.jerseyNumber,
    photoUrl: p.photoUrl,
    status: p.status,
    isLinked: !!p.userId,
    createdAt: p.createdAt,
  };
}

@Injectable()
export class PlayersService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly policy: VillagePolicy,
    private readonly audit: AuditService,
  ) {}

  /**
   * Adds a player to a village's shared player list (PRD §5.2):
   *  - yourself (self=true), linked to your account, if you are an approved member;
   *  - anyone, if you are a village admin, or an approved member and the village allows members to add players.
   * Duplicates: a user can have only one profile per village (hard rule); similar names are warned about and
   * need confirmNotDuplicate=true. Profiles are never merged automatically.
   */
  async create(auth: AuthContext, dto: CreatePlayerDto, meta: RequestMeta) {
    if (!auth.user.fullName) throw AppException.badRequest(ErrorCode.PROFILE_INCOMPLETE, 'Add your full name to your profile first');
    const village = await this.policy.getVillageOrThrow(dto.villageId);
    this.assertVillageActive(village);
    const isAdmin = await this.isVillageManager(auth, village.id);
    const isMember = await this.policy.isApprovedMember(village.id, auth.user.id);

    // Whose account the new profile is linked to: yourself, an approved member (village admins only), or nobody.
    let linkedUserId: string | null = null;
    let memberName: string | null = null;
    if (dto.self && dto.memberUserId) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Use either self or memberUserId');
    if (dto.self) {
      if (!isMember) throw AppException.forbidden('Join the village before registering as one of its players');
      const existing = await this.dataSource.getRepository(Player).findOneBy({ villageId: village.id, userId: auth.user.id });
      if (existing) {
        throw AppException.conflict(ErrorCode.PLAYER_EXISTS, 'You already have a player profile in this village', { existingPlayerId: existing.id });
      }
      linkedUserId = auth.user.id;
    } else if (dto.memberUserId) {
      if (!isAdmin) throw AppException.forbidden('Only village admins can add a member as a player');
      if (!(await this.policy.isApprovedMember(village.id, dto.memberUserId))) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'This person is not an approved member of the village');
      const existing = await this.dataSource.getRepository(Player).findOneBy({ villageId: village.id, userId: dto.memberUserId });
      if (existing && existing.status !== 'DELETED') {
        throw AppException.conflict(ErrorCode.PLAYER_EXISTS, 'This member already has a player profile in this village', { existingPlayerId: existing.id });
      }
      const [member]: Array<{ full_name: string | null }> = await this.dataSource.query(`SELECT full_name FROM users WHERE id = $1 AND status = 'ACTIVE'`, [dto.memberUserId]);
      memberName = dto.displayName ?? member?.full_name ?? null;
      if (!memberName) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'This member has no name yet; type their name');
      linkedUserId = dto.memberUserId;
    } else if (!isAdmin && !(isMember && village.membersCanAddPlayers)) {
      throw AppException.forbidden(isMember ? 'In this village only admins can add other players' : 'Only village members can add players');
    }
    this.assertPlausibleDob(dto.dateOfBirth);

    const displayName = memberName ?? dto.displayName ?? auth.user.fullName;
    const [linked]: Array<{ profile_image_url: string | null }> = linkedUserId ? await this.dataSource.query(`SELECT profile_image_url FROM users WHERE id = $1`, [linkedUserId]) : [];
    const linkedPhoto = linked?.profile_image_url ?? null;
    const candidates = await this.findCandidates(village.id, displayName, dto.dateOfBirth ?? null);
    if (candidates.length && !dto.confirmNotDuplicate) {
      throw AppException.conflict(
        ErrorCode.PLAYER_POSSIBLE_DUPLICATE,
        'Players with similar names are already in this village. Check them before adding a new profile.',
        { candidates },
      );
    }

    try {
      const player = await this.dataSource.transaction(async (m) => {
        const saved = await m.getRepository(Player).save({
          villageId: village.id,
          userId: linkedUserId,
          photoUrl: linkedPhoto,
          displayName,
          nameNormalized: normalizePersonName(displayName),
          namePhonetic: personPhoneticKey(displayName),
          dateOfBirth: dto.dateOfBirth ?? null,
          primaryRole: dto.primaryRole ?? 'BATTER',
          battingStyle: dto.battingStyle ?? null,
          bowlingStyle: dto.bowlingStyle ?? null,
          jerseyNumber: dto.jerseyNumber ?? null,
          status: 'ACTIVE',
          createdBy: auth.user.id,
        });
        await this.audit.log(
          {
            actorUserId: auth.user.id,
            action: 'PLAYER_CREATED',
            entityType: 'player',
            entityId: saved.id,
            metadata: { villageId: village.id, self: !!dto.self, forMember: dto.memberUserId ?? null, similarPlayersConfirmed: candidates.map((c) => c.player.id) },
            meta,
          },
          m,
        );
        return saved;
      });
      return this.get(player.id, auth);
    } catch (e) {
      if (isUniqueViolation(e, 'uq_players_village_user')) {
        throw AppException.conflict(ErrorCode.PLAYER_EXISTS, 'You already have a player profile in this village');
      }
      throw e;
    }
  }

  /** Similar names in the same village. A different known date of birth rules a candidate out. */
  async findCandidates(villageId: string, displayName: string, dateOfBirth: string | null, excludePlayerId?: string): Promise<PlayerDuplicateCandidate[]> {
    const normalized = normalizePersonName(displayName);
    const phonetic = personPhoneticKey(displayName);
    const rows: Array<{
      id: string;
      display_name: string;
      primary_role: string;
      status: string;
      linked: boolean;
      dob: string | null;
      score: number;
      same_name: boolean;
      same_phonetic: boolean;
    }> = await this.dataSource.query(
      `SELECT p.id, p.display_name, p.primary_role, p.status, p.user_id IS NOT NULL AS linked,
              to_char(p.date_of_birth, 'YYYY-MM-DD') AS dob,
              GREATEST(similarity(p.name_normalized, $2), similarity(p.name_phonetic, $3))::float AS score,
              p.name_normalized = $2 AS same_name, p.name_phonetic = $3 AS same_phonetic
         FROM players p
        WHERE p.village_id = $1 AND p.status <> 'DELETED' AND ($4::uuid IS NULL OR p.id <> $4)
          AND (p.name_phonetic = $3 OR similarity(p.name_normalized, $2) >= $5 OR similarity(p.name_phonetic, $3) >= $5)
        ORDER BY score DESC, p.display_name
        LIMIT 10`,
      [villageId, normalized, phonetic, excludePlayerId ?? null, NAME_SIMILARITY],
    );
    return rows
      .filter((r) => !(dateOfBirth && r.dob && r.dob !== dateOfBirth))
      .slice(0, 5)
      .map((r) => {
        const reasons: PlayerDuplicateReason[] = [r.same_name ? 'SAME_NAME' : r.same_phonetic ? 'PHONETIC_MATCH' : 'SIMILAR_NAME'];
        if (dateOfBirth && r.dob === dateOfBirth) reasons.push('SAME_DATE_OF_BIRTH');
        return {
          player: { id: r.id, displayName: r.display_name, primaryRole: r.primary_role, status: r.status, isLinked: r.linked },
          score: Math.round((r.same_name || r.same_phonetic ? 1 : r.score) * 1000) / 1000,
          reasons,
        };
      });
  }

  async list(villageId: string | undefined, query: SearchPlayersQueryDto | ListPlayersQueryDto) {
    const params: unknown[] = [];
    const where: string[] = [];
    const add = (sql: (n: number) => string, value: unknown) => {
      params.push(value);
      where.push(sql(params.length));
    };
    const village = villageId ?? (query as SearchPlayersQueryDto).villageId;
    if (village) add((n) => `p.village_id = $${n}`, village);
    else if (!query.q || query.q.length < 2) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Search players by name (q) or choose a village');
    }
    const status = query.status ?? 'ACTIVE';
    if (status !== 'ALL') add((n) => `p.status = $${n}`, status);
    else where.push(`p.status <> 'DELETED'`);
    if (query.role) add((n) => `p.primary_role = $${n}`, query.role);
    if (query.notInTeamId) {
      add((n) => `NOT EXISTS (SELECT 1 FROM team_players tp WHERE tp.player_id = p.id AND tp.team_id = $${n} AND tp.left_at IS NULL)`, query.notInTeamId);
    }
    let order = 'p.display_name ASC';
    if (query.q) {
      params.push(normalizePersonName(query.q), personPhoneticKey(query.q));
      const a = params.length - 1;
      const b = params.length;
      where.push(`(p.name_normalized LIKE '%' || $${a} || '%' OR p.name_phonetic % $${b} OR p.name_normalized % $${a})`);
      order = `GREATEST(similarity(p.name_normalized, $${a}), similarity(p.name_phonetic, $${b})) DESC, p.display_name ASC`;
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [{ total }]: Array<{ total: string }> = await this.dataSource.query(`SELECT count(*) AS total FROM players p ${whereSql}`, params);
    const ids: Array<{ id: string }> = await this.dataSource.query(
      `SELECT p.id FROM players p ${whereSql} ORDER BY ${order} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.limit, (query.page - 1) * query.limit],
    );
    const players = ids.length ? await this.dataSource.getRepository(Player).findBy({ id: In(ids.map((r) => r.id)) }) : [];
    const byId = new Map(players.map((p) => [p.id, p]));
    const teams = await this.currentTeams(ids.map((r) => r.id));
    const villages = village ? new Map<string, Village>() : await this.villagesById(players.map((p) => p.villageId));
    return {
      items: ids.map(({ id }) => {
        const p = byId.get(id)!;
        const v = villages.get(p.villageId);
        return { ...toPlayerSummary(p), teams: teams.get(id) ?? [], ...(v ? { village: { id: v.id, name: v.name, mandal: v.mandal, district: v.district } } : {}) };
      }),
      total: Number(total),
      page: query.page,
      limit: query.limit,
    };
  }

  async get(playerId: string, auth?: AuthContext) {
    const player = await this.getOrThrow(playerId);
    const village = await this.policy.getVillageOrThrow(player.villageId);
    const viewer = await this.viewer(player, auth);
    const [linkedUser] = player.userId
      ? await this.dataSource.query(`SELECT id, full_name FROM users WHERE id = $1`, [player.userId])
      : [];
    const teams: Array<{ team_id: string; name: string; status: string; jersey_number: number | null; joined_at: Date; left_at: Date | null; is_captain: boolean }> =
      await this.dataSource.query(
        `SELECT t.id AS team_id, t.name, t.status, tp.jersey_number, tp.joined_at, tp.left_at,
                (tp.left_at IS NULL AND t.captain_player_id = tp.player_id) AS is_captain
           FROM team_players tp JOIN teams t ON t.id = tp.team_id
          WHERE tp.player_id = $1 ORDER BY tp.left_at IS NOT NULL, tp.joined_at DESC`,
        [playerId],
      );
    return {
      ...toPlayerSummary(player),
      village: toVillageSummary(village),
      linkedUser: linkedUser ? { id: linkedUser.id as string, displayName: (linkedUser.full_name as string | null) ?? 'Unnamed user' } : null,
      dateOfBirth: viewer.canSeePrivate ? player.dateOfBirth : undefined,
      teams: teams.map((t) => ({
        teamId: t.team_id,
        teamName: t.name,
        teamStatus: t.status,
        jerseyNumber: t.jersey_number,
        joinedAt: t.joined_at,
        leftAt: t.left_at,
        isCaptain: t.is_captain,
      })),
      viewer: auth ? { canEdit: viewer.canEdit, canManage: viewer.isManager, isSelf: viewer.isSelf } : null,
    };
  }

  async update(playerId: string, auth: AuthContext, dto: UpdatePlayerDto, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const player = await m.getRepository(Player).createQueryBuilder('p').setLock('pessimistic_write').where('p.id = :playerId', { playerId }).getOne();
      if (!player) throw AppException.notFound('Player');
      const viewer = await this.viewer(player, auth, m);
      if (!viewer.canEdit) throw AppException.forbidden('Only village admins, the player, or whoever added this player can edit it');
      if (dto.status !== undefined && !viewer.isManager) throw AppException.forbidden('Only village admins can activate or deactivate players');
      this.assertPlausibleDob(dto.dateOfBirth);

      const before = toPlayerSummary(player);
      const beforeDob = player.dateOfBirth;
      for (const key of ['displayName', 'primaryRole', 'battingStyle', 'bowlingStyle', 'jerseyNumber', 'dateOfBirth', 'status'] as const) {
        if (dto[key] !== undefined) (player as unknown as Record<string, unknown>)[key] = dto[key];
      }
      if (dto.displayName !== undefined) {
        player.nameNormalized = normalizePersonName(player.displayName);
        player.namePhonetic = personPhoneticKey(player.displayName);
      }
      await m.getRepository(Player).save(player);
      const after = toPlayerSummary(player);
      const diff: Record<string, unknown> = Object.fromEntries(
        Object.keys(after)
          .filter((k) => JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify((after as Record<string, unknown>)[k]))
          .map((k) => [k, { from: (before as Record<string, unknown>)[k], to: (after as Record<string, unknown>)[k] }]),
      );
      if (beforeDob !== player.dateOfBirth) diff.dateOfBirth = 'changed'; // the value itself is private
      await this.audit.log({ actorUserId: auth.user.id, action: 'PLAYER_UPDATED', entityType: 'player', entityId: playerId, metadata: diff, meta }, m);
    });
    return this.get(playerId, auth);
  }

  /** Village admin links an unlinked profile to an approved member's account (e.g. after they sign up). */
  async link(playerId: string, auth: AuthContext, userId: string, meta: RequestMeta) {
    try {
      await this.dataSource.transaction(async (m) => {
        const player = await m.getRepository(Player).createQueryBuilder('p').setLock('pessimistic_write').where('p.id = :playerId', { playerId }).getOne();
        if (!player) throw AppException.notFound('Player');
        await this.policy.assertCanManage(auth, player.villageId, m);
        if (player.userId) throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'This player is already linked to an account');
        if (!(await this.policy.isApprovedMember(player.villageId, userId, m))) {
          throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Only an approved member of the village can be linked');
        }
        const existing = await m.getRepository(Player).findOneBy({ villageId: player.villageId, userId });
        if (existing) {
          throw AppException.conflict(ErrorCode.PLAYER_EXISTS, 'That member already has a player profile in this village', { existingPlayerId: existing.id });
        }
        // The account's profile photo, if any, shows on the player profile too.
        await m.query(`UPDATE players SET user_id = $2, photo_url = COALESCE((SELECT profile_image_url FROM users WHERE id = $2), photo_url), updated_at = now() WHERE id = $1`, [playerId, userId]);
        await this.audit.log({ actorUserId: auth.user.id, action: 'PLAYER_LINKED', entityType: 'player', entityId: playerId, metadata: { userId }, meta }, m);
      });
    } catch (e) {
      if (isUniqueViolation(e, 'uq_players_village_user')) throw AppException.conflict(ErrorCode.PLAYER_EXISTS, 'That member already has a player profile in this village');
      throw e;
    }
    return this.get(playerId, auth);
  }

  async unlink(playerId: string, auth: AuthContext, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const player = await m.getRepository(Player).createQueryBuilder('p').setLock('pessimistic_write').where('p.id = :playerId', { playerId }).getOne();
      if (!player) throw AppException.notFound('Player');
      await this.policy.assertCanManage(auth, player.villageId, m);
      if (!player.userId) throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'This player is not linked to an account');
      await m.query(`UPDATE players SET user_id = NULL, photo_url = CASE WHEN photo_url LIKE 'users/%' THEN NULL ELSE photo_url END, updated_at = now() WHERE id = $1`, [playerId]);
      await this.audit.log({ actorUserId: auth.user.id, action: 'PLAYER_UNLINKED', entityType: 'player', entityId: playerId, metadata: { userId: player.userId }, meta }, m);
    });
    return this.get(playerId, auth);
  }

  /** The current user's own player profiles (one per village at most). */
  async mine(userId: string) {
    const players = await this.dataSource.getRepository(Player).find({ where: { userId }, order: { createdAt: 'ASC' } });
    const villages = await this.villagesById(players.map((p) => p.villageId));
    const teams = await this.currentTeams(players.map((p) => p.id));
    return players.map((p) => {
      const v = villages.get(p.villageId)!;
      return { ...toPlayerSummary(p), village: { id: v.id, name: v.name, mandal: v.mandal, district: v.district }, teams: teams.get(p.id) ?? [] };
    });
  }

  async getOrThrow(playerId: string, manager?: EntityManager): Promise<Player> {
    const player = await (manager ?? this.dataSource.manager).getRepository(Player).findOneBy({ id: playerId });
    if (!player || player.status === 'DELETED') throw AppException.notFound('Player');
    return player;
  }

  private async viewer(player: Player, auth: AuthContext | undefined, manager?: EntityManager) {
    if (!auth) return { isManager: false, isSelf: false, canEdit: false, canSeePrivate: false };
    const isManager = await this.isVillageManager(auth, player.villageId, manager);
    const isSelf = player.userId === auth.user.id;
    // Whoever added an unlinked player may keep its details up to date while they are still a member.
    const isCreator =
      !player.userId && player.createdBy === auth.user.id && (await this.policy.isApprovedMember(player.villageId, auth.user.id, manager));
    return { isManager, isSelf, canEdit: isManager || isSelf || isCreator, canSeePrivate: isManager || isSelf };
  }

  private async isVillageManager(auth: AuthContext, villageId: string, manager?: EntityManager) {
    return this.policy.isPlatformVillageManager(auth) || !!(await this.policy.adminRole(villageId, auth.user.id, manager));
  }

  private async currentTeams(playerIds: string[]): Promise<Map<string, Array<{ id: string; name: string }>>> {
    if (!playerIds.length) return new Map();
    const rows: Array<{ player_id: string; id: string; name: string }> = await this.dataSource.query(
      `SELECT tp.player_id, t.id, t.name FROM team_players tp JOIN teams t ON t.id = tp.team_id
        WHERE tp.player_id = ANY($1) AND tp.left_at IS NULL AND t.status = 'ACTIVE' ORDER BY t.name`,
      [playerIds],
    );
    const map = new Map<string, Array<{ id: string; name: string }>>();
    for (const r of rows) map.set(r.player_id, [...(map.get(r.player_id) ?? []), { id: r.id, name: r.name }]);
    return map;
  }

  private async villagesById(ids: string[]): Promise<Map<string, Village>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const villages = await this.dataSource.getRepository(Village).findBy({ id: In(unique) });
    return new Map(villages.map((v) => [v.id, v]));
  }

  private assertVillageActive(village: Village) {
    if (village.status !== 'ACTIVE') {
      throw AppException.conflict(ErrorCode.VILLAGE_NOT_ACTIVE, 'Players and teams can be added once the village is active');
    }
  }

  private assertPlausibleDob(dob: string | null | undefined) {
    if (dob && (dob < '1900-01-01' || dob > new Date().toISOString().slice(0, 10))) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, 'dateOfBirth must be between 1900 and today');
    }
  }
}
