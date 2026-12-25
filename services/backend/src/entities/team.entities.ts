import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export const PLAYER_ROLES = ['BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKET_KEEPER'] as const;
export const BATTING_STYLES = ['RIGHT_HAND', 'LEFT_HAND'] as const;
export const BOWLING_STYLES = [
  'RIGHT_ARM_FAST',
  'RIGHT_ARM_MEDIUM',
  'RIGHT_ARM_OFF_SPIN',
  'RIGHT_ARM_LEG_SPIN',
  'LEFT_ARM_FAST',
  'LEFT_ARM_MEDIUM',
  'LEFT_ARM_ORTHODOX',
  'LEFT_ARM_WRIST_SPIN',
] as const;
export type PlayerRole = (typeof PLAYER_ROLES)[number];
export type BattingStyle = (typeof BATTING_STYLES)[number];
export type BowlingStyle = (typeof BOWLING_STYLES)[number];
export type ActiveStatus = 'ACTIVE' | 'INACTIVE';

/** A cricketer in a village's shared player database. Linked to a user account when the player has one. */
@Entity('players')
export class Player {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) villageId: string;
  @Column({ type: 'uuid', nullable: true }) userId: string | null;
  @Column({ type: 'varchar' }) displayName: string;
  @Column({ type: 'varchar' }) nameNormalized: string;
  @Column({ type: 'varchar' }) namePhonetic: string;
  /** ISO date (YYYY-MM-DD). Visible only to village admins and the player. */
  @Column({ type: 'date', nullable: true }) dateOfBirth: string | null;
  @Column({ type: 'varchar' }) primaryRole: PlayerRole;
  @Column({ type: 'varchar', nullable: true }) battingStyle: BattingStyle | null;
  @Column({ type: 'varchar', nullable: true }) bowlingStyle: BowlingStyle | null;
  @Column({ type: 'smallint', nullable: true }) jerseyNumber: number | null;
  @Column({ type: 'text', nullable: true }) photoUrl: string | null;
  @Column({ type: 'varchar' }) status: ActiveStatus | 'DELETED';
  @Column({ type: 'uuid' }) createdBy: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

@Entity('teams')
export class Team {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) villageId: string;
  @Column({ type: 'varchar' }) name: string;
  @Column({ type: 'varchar' }) nameKey: string;
  @Column({ type: 'varchar', nullable: true }) description: string | null;
  @Column({ type: 'text', nullable: true }) logoUrl: string | null;
  @Column({ type: 'uuid' }) ownerUserId: string;
  @Column({ type: 'uuid', nullable: true }) captainPlayerId: string | null;
  @Column({ type: 'varchar' }) status: ActiveStatus;
  @Column({ type: 'uuid' }) createdBy: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** Squad membership. Rows are closed (leftAt), never deleted, so team history is preserved. */
@Entity('team_players')
export class TeamPlayer {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) teamId: string;
  @Column({ type: 'uuid' }) playerId: string;
  @Column({ type: 'smallint', nullable: true }) jerseyNumber: number | null;
  @CreateDateColumn({ type: 'timestamptz' }) joinedAt: Date;
  @Column({ type: 'uuid' }) addedBy: string;
  @Column({ type: 'timestamptz', nullable: true }) leftAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) removedBy: string | null;
}
