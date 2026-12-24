import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { AppException } from '../common/app-exception';
import type { AuthContext } from '../common/auth-context';
import { Match, MatchSide, MatchTeam } from '../entities/match.entities';
import { Team } from '../entities/team.entities';
import { VillagePolicy } from '../villages/village-policy.service';

export interface MatchContext {
  match: Match;
  sides: Record<MatchSide, MatchTeam>;
}

export interface MatchViewer {
  isOrganizer: boolean;
  /** Organiser, village admins of side A's village, platform managers: details, toss, start, status. */
  canControl: boolean;
  /** Sides whose squad and scorer this user may set. */
  canManageSides: MatchSide[];
  /** Side B managers of a pending (or accepted, before the toss) inter-village invitation. */
  canRespond: boolean;
  /** Sides this user is the assigned scorer for. */
  scorerForSides: MatchSide[];
}

/**
 * Who may do what in a match (approved rules, see docs/architecture/MATCHES.md):
 *  - team manager = team owner, the captain's account, a village admin of the team's village, or a platform manager;
 *  - same-village match: the organiser runs everything; each team's own managers may still edit their side;
 *  - inter-village match: each side is managed only by its own team's managers; the opponent accepts.
 */
@Injectable()
export class MatchAccess {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly policy: VillagePolicy,
  ) {}

  async load(matchId: string, manager?: EntityManager, lock = false): Promise<MatchContext> {
    const m = manager ?? this.dataSource.manager;
    const qb = m.getRepository(Match).createQueryBuilder('m').where('m.id = :matchId', { matchId });
    if (lock) qb.setLock('pessimistic_write');
    const match = await qb.getOne();
    if (!match) throw AppException.notFound('Match');
    const rows = await m.getRepository(MatchTeam).findBy({ matchId });
    const sides = Object.fromEntries(rows.map((r) => [r.side, r])) as Record<MatchSide, MatchTeam>;
    return { match, sides };
  }

  /** Owner, captain's account, village admin of the team's village, or platform manager. */
  async isTeamManager(auth: AuthContext | undefined, teamId: string, manager?: EntityManager): Promise<boolean> {
    if (!auth) return false;
    if (this.policy.isPlatformVillageManager(auth)) return true;
    const m = manager ?? this.dataSource.manager;
    const [row]: Array<{ owner: string; captain_user: string | null; village_id: string }> = await m.query(
      `SELECT t.owner_user_id AS owner, p.user_id AS captain_user, t.village_id
         FROM teams t LEFT JOIN players p ON p.id = t.captain_player_id WHERE t.id = $1`,
      [teamId],
    );
    if (!row) return false;
    if (row.owner === auth.user.id || row.captain_user === auth.user.id) return true;
    return !!(await this.policy.adminRole(row.village_id, auth.user.id, m));
  }

  async viewer(ctx: MatchContext, auth: AuthContext | undefined, manager?: EntityManager): Promise<MatchViewer | null> {
    if (!auth) return null;
    const m = manager ?? this.dataSource.manager;
    const { match, sides } = ctx;
    const isOrganizer = match.organizerUserId === auth.user.id;
    const canControl =
      isOrganizer || this.policy.isPlatformVillageManager(auth) || !!(await this.policy.adminRole(sides.A.villageId, auth.user.id, m));
    const managesA = await this.isTeamManager(auth, sides.A.teamId, m);
    const managesB = await this.isTeamManager(auth, sides.B.teamId, m);
    const canManageSides: MatchSide[] = [];
    if (match.matchType === 'SAME_VILLAGE') {
      if (canControl || managesA) canManageSides.push('A');
      if (canControl || managesB) canManageSides.push('B');
    } else {
      if (canControl || managesA) canManageSides.push('A');
      if (managesB && sides.B.invitationStatus === 'ACCEPTED') canManageSides.push('B');
    }
    const canRespond =
      match.matchType === 'INTER_VILLAGE' &&
      managesB &&
      (sides.B.invitationStatus === 'PENDING' || (sides.B.invitationStatus === 'ACCEPTED' && ['DRAFT', 'SCHEDULED'].includes(match.status)));
    const scorers: Array<{ side: MatchSide }> = await m.query(
      `SELECT mt.side FROM match_scorers s JOIN match_teams mt ON mt.id = s.match_team_id WHERE mt.match_id = $1 AND s.user_id = $2 ORDER BY mt.side`,
      [match.id, auth.user.id],
    );
    return { isOrganizer, canControl, canManageSides, canRespond, scorerForSides: scorers.map((s) => s.side) };
  }

  /**
   * Drafts (pending invitations) are visible only to people involved with either team; private matches
   * also to members of either village. Everything else is public. Invisible matches are reported as 404.
   */
  async assertCanView(ctx: MatchContext, auth: AuthContext | undefined, viewer: MatchViewer | null) {
    const { match, sides } = ctx;
    if (match.status !== 'DRAFT' && match.visibility === 'PUBLIC') return;
    if (viewer && (viewer.canControl || viewer.canRespond || viewer.canManageSides.length || viewer.scorerForSides.length)) return;
    if (auth && (await this.isTeamManager(auth, sides.B.teamId))) return; // e.g. after declining
    if (match.status !== 'DRAFT' && auth) {
      for (const side of [sides.A, sides.B]) if (await this.policy.isApprovedMember(side.villageId, auth.user.id)) return;
    }
    throw AppException.notFound('Match');
  }

  assertCanControl(viewer: MatchViewer | null) {
    if (!viewer?.canControl) throw AppException.forbidden('Only the match organiser or the village admins can do this');
  }

  assertCanManageSide(viewer: MatchViewer | null, side: MatchSide) {
    if (!viewer?.canManageSides.includes(side)) throw AppException.forbidden(`You cannot manage side ${side} of this match`);
  }

  /** People to tell about a team's matches: owner and captain's account; optionally its village admins. */
  async teamContacts(teamId: string, withVillageAdmins = false, manager?: EntityManager): Promise<string[]> {
    const m = manager ?? this.dataSource.manager;
    const rows: Array<{ user_id: string }> = await m.query(
      `SELECT t.owner_user_id AS user_id FROM teams t WHERE t.id = $1
       UNION SELECT p.user_id FROM teams t JOIN players p ON p.id = t.captain_player_id WHERE t.id = $1 AND p.user_id IS NOT NULL
       ${withVillageAdmins ? `UNION SELECT va.user_id FROM teams t JOIN village_admins va ON va.village_id = t.village_id AND va.revoked_at IS NULL WHERE t.id = $1` : ''}`,
      [teamId],
    );
    return rows.map((r) => r.user_id);
  }

  async getActiveTeam(teamId: string, manager?: EntityManager): Promise<Team & { villageName: string; villageStatus: string }> {
    const m = manager ?? this.dataSource.manager;
    const team = await m.getRepository(Team).findOneBy({ id: teamId });
    if (!team) throw AppException.notFound('Team');
    const [village]: Array<{ name: string; status: string }> = await m.query(`SELECT name, status FROM villages WHERE id = $1`, [team.villageId]);
    return Object.assign(team, { villageName: village.name, villageStatus: village.status });
  }
}
