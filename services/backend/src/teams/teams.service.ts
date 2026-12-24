import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { Player, Team, TeamPlayer } from '../entities/team.entities';
import { Village } from '../entities/village.entities';
import { toPlayerSummary } from '../players/players.service';
import { normalizePersonName } from '../villages/identity/village-identity';
import { toVillageSummary } from '../villages/village.mapper';
import { VillagePolicy } from '../villages/village-policy.service';
import { AddTeamPlayerDto, CreateTeamDto, ListTeamsQueryDto, SearchTeamsQueryDto, UpdateTeamDto } from './team.dto';

const isUniqueViolation = (e: unknown, constraint: string) =>
  (e as { code?: string })?.code === '23505' && (e as { constraint?: string }).constraint === constraint;

/** "Rampur  Warriors" and "rampur warriors" are the same name. */
const teamNameKey = (name: string) => normalizePersonName(name).replace(/\s+/g, '');

@Injectable()
export class TeamsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly policy: VillagePolicy,
    private readonly audit: AuditService,
  ) {}

  /** Any approved member of an active village can create a team and becomes its owner (PRD §6.1). */
  async create(auth: AuthContext, dto: CreateTeamDto, meta: RequestMeta) {
    if (!auth.user.fullName) throw AppException.badRequest(ErrorCode.PROFILE_INCOMPLETE, 'Add your full name to your profile first');
    const village = await this.policy.getVillageOrThrow(dto.villageId);
    if (village.status !== 'ACTIVE') throw AppException.conflict(ErrorCode.VILLAGE_NOT_ACTIVE, 'Teams can be created once the village is active');
    if (!(await this.policy.isApprovedMember(village.id, auth.user.id))) throw AppException.forbidden('Only village members can create teams');
    try {
      const team = await this.dataSource.transaction(async (m) => {
        const saved = await m.getRepository(Team).save({
          villageId: village.id,
          name: dto.name,
          nameKey: teamNameKey(dto.name),
          description: dto.description ?? null,
          ownerUserId: auth.user.id,
          captainPlayerId: null,
          status: 'ACTIVE',
          createdBy: auth.user.id,
        });
        await this.audit.log({ actorUserId: auth.user.id, action: 'TEAM_CREATED', entityType: 'team', entityId: saved.id, metadata: { villageId: village.id, name: saved.name }, meta }, m);
        return saved;
      });
      return this.get(team.id, auth);
    } catch (e) {
      if (isUniqueViolation(e, 'uq_teams_village_name')) throw this.nameTaken();
      throw e;
    }
  }

  async list(villageId: string | undefined, query: SearchTeamsQueryDto | ListTeamsQueryDto) {
    const params: unknown[] = [];
    const where: string[] = [];
    const add = (sql: (n: number) => string, value: unknown) => {
      params.push(value);
      where.push(sql(params.length));
    };
    const village = villageId ?? (query as SearchTeamsQueryDto).villageId;
    if (village) add((n) => `t.village_id = $${n}`, village);
    const status = query.status ?? 'ACTIVE';
    if (status !== 'ALL') add((n) => `t.status = $${n}`, status);
    if (query.q) add((n) => `(t.name_key LIKE '%' || $${n} || '%' OR similarity(t.name_key, $${n}) > 0.3)`, teamNameKey(query.q));
    // Only teams of villages people can see.
    where.push(`v.status IN ('ACTIVE','PENDING_REVIEW','SUSPENDED')`);
    const whereSql = `WHERE ${where.join(' AND ')}`;
    const from = `FROM teams t JOIN villages v ON v.id = t.village_id`;
    const [{ total }]: Array<{ total: string }> = await this.dataSource.query(`SELECT count(*) AS total ${from} ${whereSql}`, params);
    const ids: Array<{ id: string }> = await this.dataSource.query(
      `SELECT t.id ${from} ${whereSql} ORDER BY t.name LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.limit, (query.page - 1) * query.limit],
    );
    return { items: await this.summaries(ids.map((r) => r.id)), total: Number(total), page: query.page, limit: query.limit };
  }

  async get(teamId: string, auth?: AuthContext) {
    const team = await this.getOrThrow(teamId);
    const [summary] = await this.summaries([teamId]);
    const village = await this.policy.getVillageOrThrow(team.villageId);
    const rows = await this.dataSource.getRepository(TeamPlayer).find({ where: { teamId }, order: { joinedAt: 'ASC' } });
    const players = rows.length ? await this.dataSource.getRepository(Player).findBy({ id: In([...new Set(rows.map((r) => r.playerId))]) }) : [];
    const byId = new Map(players.map((p) => [p.id, p]));
    const squad = (r: TeamPlayer) => ({
      ...toPlayerSummary(byId.get(r.playerId)!),
      // The squad entry's own jersey number overrides the player's default.
      jerseyNumber: r.jerseyNumber ?? byId.get(r.playerId)!.jerseyNumber,
      joinedAt: r.joinedAt,
      leftAt: r.leftAt,
      isCaptain: !r.leftAt && team.captainPlayerId === r.playerId,
    });
    const viewer = auth ? await this.viewer(team, auth) : null;
    return {
      ...summary,
      village: toVillageSummary(village),
      players: rows.filter((r) => !r.leftAt).map(squad),
      formerPlayers: rows.filter((r) => r.leftAt).map(squad).reverse(),
      viewer: viewer && { canManage: viewer.canManage, isOwner: viewer.isOwner },
    };
  }

  async update(teamId: string, auth: AuthContext, dto: UpdateTeamDto, meta: RequestMeta) {
    try {
      await this.dataSource.transaction(async (m) => {
        const team = await this.lockTeam(teamId, m);
        await this.assertCanManage(team, auth, m);
        const changes: Record<string, { from: unknown; to: unknown }> = {};
        const change = <K extends keyof Team>(key: K, value: Team[K]) => {
          if (team[key] !== value) changes[key] = { from: team[key], to: value };
          team[key] = value;
        };
        if (dto.name !== undefined) {
          change('name', dto.name);
          team.nameKey = teamNameKey(dto.name);
        }
        if (dto.description !== undefined) change('description', dto.description);
        if (dto.status !== undefined) change('status', dto.status);
        if (dto.captainPlayerId !== undefined) {
          if (dto.captainPlayerId !== null) await this.assertCurrentSquadPlayer(team, dto.captainPlayerId, m);
          change('captainPlayerId', dto.captainPlayerId);
        }
        if (dto.ownerUserId !== undefined && dto.ownerUserId !== team.ownerUserId) {
          if (!(await this.policy.isApprovedMember(team.villageId, dto.ownerUserId, m))) {
            throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'The new owner must be an approved member of the village');
          }
          change('ownerUserId', dto.ownerUserId);
        }
        await m.getRepository(Team).save(team);
        if (Object.keys(changes).length) {
          const action = changes.captainPlayerId && Object.keys(changes).length === 1 ? 'TEAM_CAPTAIN_CHANGED' : changes.ownerUserId ? 'TEAM_OWNER_CHANGED' : 'TEAM_UPDATED';
          await this.audit.log({ actorUserId: auth.user.id, action, entityType: 'team', entityId: teamId, metadata: changes, meta }, m);
        }
      });
    } catch (e) {
      if (isUniqueViolation(e, 'uq_teams_village_name')) throw this.nameTaken();
      throw e;
    }
    return this.get(teamId, auth);
  }

  /** Team players come from the team's own village player list (PRD §6.3). */
  async addPlayer(teamId: string, auth: AuthContext, dto: AddTeamPlayerDto, meta: RequestMeta) {
    try {
      await this.dataSource.transaction(async (m) => {
        const team = await this.lockTeam(teamId, m);
        await this.assertCanManage(team, auth, m);
        if (team.status !== 'ACTIVE') throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'Reactivate the team before changing its squad');
        const player = await m.getRepository(Player).findOneBy({ id: dto.playerId });
        if (!player) throw AppException.notFound('Player');
        if (player.villageId !== team.villageId) {
          throw AppException.badRequest(ErrorCode.PLAYER_NOT_ELIGIBLE, "Only players from the team's village can join its squad");
        }
        if (player.status !== 'ACTIVE') throw AppException.badRequest(ErrorCode.PLAYER_NOT_ELIGIBLE, 'This player is inactive');
        if (await m.getRepository(TeamPlayer).existsBy({ teamId, playerId: player.id, leftAt: IsNull() })) throw this.alreadyInTeam();
        await m.getRepository(TeamPlayer).save({ teamId, playerId: player.id, jerseyNumber: dto.jerseyNumber ?? null, addedBy: auth.user.id });
        if (dto.makeCaptain) await m.update(Team, { id: teamId }, { captainPlayerId: player.id });
        await this.audit.log(
          { actorUserId: auth.user.id, action: 'TEAM_PLAYER_ADDED', entityType: 'team', entityId: teamId, metadata: { playerId: player.id, captain: !!dto.makeCaptain }, meta },
          m,
        );
      });
    } catch (e) {
      if (isUniqueViolation(e, 'uq_team_players_current')) throw this.alreadyInTeam();
      throw e;
    }
    return this.get(teamId, auth);
  }

  async updatePlayer(teamId: string, playerId: string, auth: AuthContext, jerseyNumber: number | null, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const team = await this.lockTeam(teamId, m);
      await this.assertCanManage(team, auth, m);
      const row = await m.getRepository(TeamPlayer).findOneBy({ teamId, playerId, leftAt: IsNull() });
      if (!row) throw this.notInTeam();
      await m.update(TeamPlayer, { id: row.id }, { jerseyNumber });
      await this.audit.log({ actorUserId: auth.user.id, action: 'TEAM_PLAYER_UPDATED', entityType: 'team', entityId: teamId, metadata: { playerId, jerseyNumber }, meta }, m);
    });
    return this.get(teamId, auth);
  }

  /**
   * Removes a player from the squad: the row is closed, never deleted, so the player's history with the
   * team stays (PRD §5.3). The team's managers can remove anyone; a player can also leave by themselves.
   */
  async removePlayer(teamId: string, playerId: string, auth: AuthContext, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const team = await this.lockTeam(teamId, m);
      const player = await m.getRepository(Player).findOneBy({ id: playerId });
      const isSelf = !!player?.userId && player.userId === auth.user.id;
      if (!isSelf) await this.assertCanManage(team, auth, m);
      const row = await m.getRepository(TeamPlayer).findOneBy({ teamId, playerId, leftAt: IsNull() });
      if (!row) throw this.notInTeam();
      await m.update(TeamPlayer, { id: row.id }, { leftAt: new Date(), removedBy: auth.user.id });
      if (team.captainPlayerId === playerId) await m.update(Team, { id: teamId }, { captainPlayerId: null });
      await this.audit.log(
        { actorUserId: auth.user.id, action: 'TEAM_PLAYER_REMOVED', entityType: 'team', entityId: teamId, metadata: { playerId, left: isSelf, wasCaptain: team.captainPlayerId === playerId }, meta },
        m,
      );
    });
    return this.get(teamId, auth);
  }

  /** Teams the user owns, and teams their player profiles play for. */
  async mine(userId: string) {
    const rows: Array<{ id: string; owns: boolean }> = await this.dataSource.query(
      `SELECT t.id, bool_or(t.owner_user_id = $1) AS owns FROM teams t
         LEFT JOIN team_players tp ON tp.team_id = t.id AND tp.left_at IS NULL
         LEFT JOIN players p ON p.id = tp.player_id
        WHERE t.owner_user_id = $1 OR p.user_id = $1
        GROUP BY t.id, t.name ORDER BY t.name`,
      [userId],
    );
    const summaries = await this.summaries(rows.map((r) => r.id));
    return summaries.map((s, i) => ({ ...s, isOwner: rows[i].owns }));
  }

  async getOrThrow(teamId: string, manager?: EntityManager): Promise<Team> {
    const team = await (manager ?? this.dataSource.manager).getRepository(Team).findOneBy({ id: teamId });
    if (!team) throw AppException.notFound('Team');
    return team;
  }

  /** Team list entries: owner and captain names, squad size and village, in the order of `ids`. */
  private async summaries(ids: string[]) {
    if (!ids.length) return [];
    const rows: Array<{
      id: string;
      village_id: string;
      name: string;
      description: string | null;
      logo_url: string | null;
      status: string;
      created_at: Date;
      owner_id: string;
      owner_name: string | null;
      captain_id: string | null;
      captain_name: string | null;
      player_count: number;
    }> = await this.dataSource.query(
      `SELECT t.id, t.village_id, t.name, t.description, t.logo_url, t.status, t.created_at,
              o.id AS owner_id, o.full_name AS owner_name, c.id AS captain_id, c.display_name AS captain_name,
              (SELECT count(*)::int FROM team_players tp WHERE tp.team_id = t.id AND tp.left_at IS NULL) AS player_count
         FROM teams t JOIN users o ON o.id = t.owner_user_id LEFT JOIN players c ON c.id = t.captain_player_id
        WHERE t.id = ANY($1)`,
      [ids],
    );
    const villages = await this.dataSource.getRepository(Village).findBy({ id: In([...new Set(rows.map((r) => r.village_id))]) });
    const villageById = new Map(villages.map((v) => [v.id, v]));
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => {
      const r = byId.get(id)!;
      const v = villageById.get(r.village_id)!;
      return {
        id: r.id,
        villageId: r.village_id,
        villageName: v.name,
        villagePlace: { mandal: v.mandal, district: v.district, stateCode: v.stateCode },
        name: r.name,
        description: r.description,
        logoUrl: r.logo_url,
        status: r.status as 'ACTIVE' | 'INACTIVE',
        owner: { userId: r.owner_id, displayName: r.owner_name ?? 'Unnamed user' },
        captain: r.captain_id ? { playerId: r.captain_id, displayName: r.captain_name! } : null,
        playerCount: r.player_count,
        createdAt: r.created_at,
      };
    });
  }

  private async viewer(team: Team, auth: AuthContext, manager?: EntityManager) {
    const isOwner = team.ownerUserId === auth.user.id;
    const isVillageManager = this.policy.isPlatformVillageManager(auth) || !!(await this.policy.adminRole(team.villageId, auth.user.id, manager));
    return { isOwner, canManage: isOwner || isVillageManager };
  }

  /** Team owner, village admins of the team's village, or a platform village manager. */
  private async assertCanManage(team: Team, auth: AuthContext, manager?: EntityManager) {
    if (!(await this.viewer(team, auth, manager)).canManage) throw AppException.forbidden('Only the team owner or village admins can manage this team');
  }

  private async assertCurrentSquadPlayer(team: Team, playerId: string, m: EntityManager) {
    if (!(await m.getRepository(TeamPlayer).existsBy({ teamId: team.id, playerId, leftAt: IsNull() }))) {
      throw AppException.badRequest(ErrorCode.NOT_IN_TEAM, 'The captain must be a current player of the team');
    }
  }

  private async lockTeam(teamId: string, m: EntityManager): Promise<Team> {
    const team = await m.getRepository(Team).createQueryBuilder('t').setLock('pessimistic_write').where('t.id = :teamId', { teamId }).getOne();
    if (!team) throw AppException.notFound('Team');
    return team;
  }

  private nameTaken() {
    return AppException.conflict(ErrorCode.TEAM_NAME_TAKEN, 'This village already has a team with that name');
  }

  private alreadyInTeam() {
    return AppException.conflict(ErrorCode.ALREADY_IN_TEAM, 'This player is already in the team');
  }

  private notInTeam() {
    return AppException.conflict(ErrorCode.NOT_IN_TEAM, 'This player is not in the team');
  }
}
