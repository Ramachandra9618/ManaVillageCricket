import { Column, CreateDateColumn, Entity, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import type { ExtraType, RetirementKind, WicketKind } from '../scoring/engine';

export type InningsStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
export type InningsEndReason = 'ALL_OUT' | 'OVERS_COMPLETE' | 'TARGET_REACHED' | 'CLOSED' | 'ABANDONED';

@Entity('innings')
export class Innings {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) matchId: string;
  @Column({ type: 'smallint' }) number: 1 | 2;
  @Column({ type: 'uuid' }) battingMatchTeamId: string;
  @Column({ type: 'uuid' }) bowlingMatchTeamId: string;
  @Column({ type: 'varchar' }) status: InningsStatus;
  @Column({ type: 'int', nullable: true }) target: number | null;
  @Column({ type: 'varchar', nullable: true }) endReason: InningsEndReason | null;
  @Column({ type: 'int' }) runs: number;
  @Column({ type: 'smallint' }) wickets: number;
  @Column({ type: 'smallint' }) legalBalls: number;
  @Column({ type: 'int' }) lastSeq: number;
  @Column({ type: 'timestamptz', nullable: true }) startedAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) endedAt: Date | null;
}

/** Append-only (database trigger): only `status` can change, from ACTIVE to SUPERSEDED or UNDONE. */
@Entity('ball_events')
export class BallEvent {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) matchId: string;
  @Column({ type: 'uuid' }) inningsId: string;
  @Column({ type: 'int' }) seq: number;
  @Column({ type: 'uuid' }) clientEventId: string;
  @Column({ type: 'varchar' }) eventType: 'DELIVERY' | 'RETIREMENT';
  @Column({ type: 'varchar' }) status: 'ACTIVE' | 'SUPERSEDED' | 'UNDONE';
  @Column({ type: 'uuid', nullable: true }) strikerId: string | null;
  @Column({ type: 'uuid', nullable: true }) nonStrikerId: string | null;
  @Column({ type: 'uuid', nullable: true }) bowlerId: string | null;
  @Column({ type: 'smallint' }) runsBat: number;
  @Column({ type: 'varchar' }) extraType: ExtraType;
  @Column({ type: 'smallint' }) extraRuns: number;
  @Column({ type: 'smallint' }) penaltyRuns: number;
  /** A WicketKind for deliveries; RETIRED_HURT / RETIRED_OUT for retirements. */
  @Column({ type: 'varchar', nullable: true }) wicketKind: WicketKind | RetirementKind | null;
  @Column({ type: 'uuid', nullable: true }) dismissedPlayerId: string | null;
  @Column({ type: 'uuid', nullable: true }) fielderId: string | null;
  @Column({ type: 'uuid', nullable: true }) replacesEventId: string | null;
  @Column({ type: 'uuid' }) scorerUserId: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('ball_event_corrections')
export class BallEventCorrection {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) inningsId: string;
  @Column({ type: 'uuid' }) originalEventId: string;
  @Column({ type: 'uuid', nullable: true }) replacementEventId: string | null;
  @Column({ type: 'varchar' }) action: 'UNDO' | 'CORRECT';
  @Column({ type: 'varchar', nullable: true }) reason: string | null;
  @Column({ type: 'uuid' }) correctedBy: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('match_results')
export class MatchResultRow {
  @PrimaryColumn('uuid') matchId: string;
  @Column({ type: 'varchar' }) resultType: 'WIN' | 'TIE' | 'NO_RESULT';
  @Column({ type: 'uuid', nullable: true }) winnerMatchTeamId: string | null;
  @Column({ type: 'smallint', nullable: true }) margin: number | null;
  @Column({ type: 'varchar', nullable: true }) marginType: 'RUNS' | 'WICKETS' | null;
  @Column({ type: 'varchar' }) summary: string;
  @CreateDateColumn({ type: 'timestamptz' }) decidedAt: Date;
}
