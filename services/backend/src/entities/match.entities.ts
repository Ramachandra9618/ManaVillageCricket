import { Column, CreateDateColumn, Entity, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export const MATCH_STATUSES = ['DRAFT', 'SCHEDULED', 'TOSS_COMPLETED', 'LIVE', 'INNINGS_BREAK', 'COMPLETED', 'ABANDONED', 'CANCELLED', 'INTERRUPTED'] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];
export type MatchType = 'SAME_VILLAGE' | 'INTER_VILLAGE';
export type MatchSide = 'A' | 'B';
export type InvitationStatus = 'ACCEPTED' | 'PENDING' | 'DECLINED' | 'EXPIRED';
export type SquadRole = 'PLAYING' | 'SUBSTITUTE';
export const OFFICIAL_ROLES = ['UMPIRE', 'THIRD_UMPIRE', 'REFEREE'] as const;
export type OfficialRole = (typeof OFFICIAL_ROLES)[number];

/**
 * Match-level cricket rules (PRD §9.3: local tennis-ball cricket does not all follow the same rules).
 * Phase 4's scoring engine reads these; Phase 3 stores and validates them.
 */
export interface MatchRules {
  /** Penalty runs for a wide. */
  wideRuns: number;
  /** Penalty runs for a no-ball. */
  noBallRuns: number;
  /** A wide does not count as a ball of the over. */
  wideIsReball: boolean;
  /** A no-ball does not count as a ball of the over. */
  noBallIsReball: boolean;
  /** The delivery after a no-ball is a free hit. */
  freeHitOnNoBall: boolean;
  /** Maximum overs one bowler may bowl; null = no limit. */
  maxOversPerBowler: number | null;
  /** The last batter may continue alone when all partners are out. */
  lastManStands: boolean;
}

export const DEFAULT_RULES: MatchRules = {
  wideRuns: 1,
  noBallRuns: 1,
  wideIsReball: true,
  noBallIsReball: true,
  freeHitOnNoBall: true,
  maxOversPerBowler: null,
  lastManStands: false,
};

@Entity('matches')
export class Match {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) title: string;
  @Column({ type: 'varchar' }) matchType: MatchType;
  @Column({ type: 'uuid' }) organizerUserId: string;
  @Column({ type: 'timestamptz' }) scheduledAt: Date;
  @Column({ type: 'varchar' }) venue: string;
  @Column({ type: 'varchar', nullable: true }) description: string | null;
  @Column({ type: 'smallint' }) overs: number;
  @Column({ type: 'smallint' }) ballsPerOver: number;
  @Column({ type: 'smallint' }) playersPerSide: number;
  @Column({ type: 'smallint' }) maxGuestsPerTeam: number;
  @Column({ type: 'jsonb' }) rules: MatchRules;
  @Column({ type: 'varchar' }) visibility: 'PUBLIC' | 'PRIVATE';
  @Column({ type: 'varchar' }) status: MatchStatus;
  @Column({ type: 'varchar', nullable: true }) statusReason: string | null;
  @Column({ type: 'varchar' }) shareSlug: string;
  @Column({ type: 'timestamptz', nullable: true }) startedAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

@Entity('match_teams')
export class MatchTeam {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) matchId: string;
  @Column({ type: 'char' }) side: MatchSide;
  @Column({ type: 'uuid' }) teamId: string;
  @Column({ type: 'uuid' }) villageId: string;
  @Column({ type: 'varchar' }) teamName: string;
  @Column({ type: 'varchar' }) villageName: string;
  @Column({ type: 'varchar' }) invitationStatus: InvitationStatus;
  @Column({ type: 'timestamptz', nullable: true }) invitationExpiresAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) respondedBy: string | null;
  @Column({ type: 'timestamptz', nullable: true }) respondedAt: Date | null;
  @Column({ type: 'varchar', nullable: true }) responseNote: string | null;
  @Column({ type: 'uuid', nullable: true }) captainPlayerId: string | null;
  @Column({ type: 'uuid', nullable: true }) wicketKeeperPlayerId: string | null;
}

@Entity('match_squads')
export class MatchSquad {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) matchId: string;
  @Column({ type: 'uuid' }) matchTeamId: string;
  @Column({ type: 'uuid' }) playerId: string;
  @Column({ type: 'varchar' }) role: SquadRole;
  @Column({ type: 'boolean' }) isGuest: boolean;
  @Column({ type: 'smallint', nullable: true }) battingOrder: number | null;
  @Column({ type: 'uuid' }) addedBy: string;
}

@Entity('match_scorers')
export class MatchScorer {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) matchTeamId: string;
  @Column({ type: 'uuid' }) userId: string;
  @Column({ type: 'uuid' }) assignedBy: string;
  @CreateDateColumn({ type: 'timestamptz' }) assignedAt: Date;
}

@Entity('match_officials')
export class MatchOfficial {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) matchId: string;
  @Column({ type: 'varchar' }) role: OfficialRole;
  @Column({ type: 'uuid', nullable: true }) userId: string | null;
  @Column({ type: 'varchar' }) displayName: string;
}

@Entity('match_tosses')
export class MatchToss {
  @PrimaryColumn('uuid') matchId: string;
  @Column({ type: 'uuid' }) wonByMatchTeamId: string;
  @Column({ type: 'varchar' }) decision: 'BAT' | 'BOWL';
  @Column({ type: 'uuid' }) battingFirstMatchTeamId: string;
  @Column({ type: 'uuid' }) recordedBy: string;
  @CreateDateColumn({ type: 'timestamptz' }) recordedAt: Date;
}

@Entity('notifications')
export class Notification {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) userId: string;
  @Column({ type: 'varchar' }) type: string;
  @Column({ type: 'varchar' }) title: string;
  @Column({ type: 'varchar', nullable: true }) body: string | null;
  @Column({ type: 'varchar', nullable: true }) link: string | null;
  @Column({ type: 'varchar', nullable: true }) entityType: string | null;
  @Column({ type: 'uuid', nullable: true }) entityId: string | null;
  @Column({ type: 'timestamptz', nullable: true }) readAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}
