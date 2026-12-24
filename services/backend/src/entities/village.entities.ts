import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  ValueTransformer,
} from 'typeorm';
import { User } from './user.entities';

export type VillageStatus = 'PENDING_REVIEW' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED_DUPLICATE';
export type VillageAdminRole = 'OWNER' | 'ADMIN';
export type MembershipStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'LEFT';
export type RegistrationOutcome =
  | 'CREATED'
  | 'BLOCKED_EXACT_DUPLICATE'
  | 'WARNED_POSSIBLE_DUPLICATE'
  | 'SUBMITTED_FOR_REVIEW';
export type CandidateStatus = 'OPEN' | 'CONFIRMED_DUPLICATE' | 'NOT_DUPLICATE';
export type AccessRequestType = 'ADMIN_ACCESS' | 'OWNERSHIP_DISPUTE';
export type AccessRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type AccessRequestResolution = 'GRANTED_ADMIN' | 'TRANSFERRED_OWNERSHIP';

/** Statuses that occupy a village identity (and therefore block exact duplicates). */
export const LIVE_VILLAGE_STATUSES: VillageStatus[] = ['PENDING_REVIEW', 'ACTIVE', 'SUSPENDED'];

const numeric: ValueTransformer = {
  to: (v: number | null | undefined) => v,
  from: (v: string | null) => (v === null || v === undefined ? null : Number(v)),
};

@Entity('villages')
export class Village {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) name: string;
  @Column({ type: 'varchar' }) nameNormalized: string;
  @Column({ type: 'varchar' }) nameKey: string;
  @Column({ type: 'varchar' }) namePhonetic: string;
  @Column({ type: 'varchar' }) stateCode: string;
  @Column({ type: 'varchar' }) district: string;
  @Column({ type: 'varchar' }) districtKey: string;
  @Column({ type: 'varchar' }) mandal: string;
  @Column({ type: 'varchar' }) mandalKey: string;
  /** LGD codes (lgd_districts / lgd_subdistricts). NULL only for villages registered before the LGD lists. */
  @Column({ type: 'int', nullable: true }) districtCode: number | null;
  @Column({ type: 'int', nullable: true }) mandalCode: number | null;
  @Column({ type: 'varchar', nullable: true }) gramPanchayat: string | null;
  /** Village rule: approved members may add other players (not only themselves) to the village player list. */
  @Column({ type: 'boolean', default: true }) membersCanAddPlayers: boolean;
  @Column({ type: 'char', nullable: true }) pinCode: string | null;
  @Column({ type: 'numeric', nullable: true, transformer: numeric }) latitude: number | null;
  @Column({ type: 'numeric', nullable: true, transformer: numeric }) longitude: number | null;
  @Column({ type: 'varchar', nullable: true }) description: string | null;
  @Column({ type: 'text', nullable: true }) imageUrl: string | null;
  @Column({ type: 'varchar' }) status: VillageStatus;
  @Column({ type: 'varchar', nullable: true }) statusReason: string | null;
  @Column({ type: 'uuid', nullable: true }) duplicateOfVillageId: string | null;
  @Column({ type: 'uuid' }) createdByUserId: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

@Entity('village_admins')
export class VillageAdmin {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) villageId: string;
  @Column({ type: 'uuid' }) userId: string;
  @ManyToOne(() => User) @JoinColumn({ name: 'user_id' }) user?: User;
  @Column({ type: 'varchar' }) role: VillageAdminRole;
  @Column({ type: 'uuid', nullable: true }) grantedBy: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) grantedAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) revokedAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) revokedBy: string | null;
  @Column({ type: 'varchar', nullable: true }) revokeReason: string | null;
}

@Entity('village_members')
export class VillageMember {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) villageId: string;
  @ManyToOne(() => Village) @JoinColumn({ name: 'village_id' }) village?: Village;
  @Column({ type: 'uuid' }) userId: string;
  @ManyToOne(() => User) @JoinColumn({ name: 'user_id' }) user?: User;
  @Column({ type: 'varchar' }) status: MembershipStatus;
  @Column({ type: 'varchar', nullable: true }) requestMessage: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) requestedAt: Date;
  @Column({ type: 'uuid', nullable: true }) decidedBy: string | null;
  @Column({ type: 'timestamptz', nullable: true }) decidedAt: Date | null;
  @Column({ type: 'varchar', nullable: true }) decisionNote: string | null;
  @Column({ type: 'timestamptz', nullable: true }) leftAt: Date | null;
}

@Entity('village_registration_requests')
export class VillageRegistrationRequest {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) requestedBy: string;
  @Column({ type: 'jsonb' }) submittedPayload: Record<string, unknown>;
  @Column({ type: 'varchar' }) nameKey: string;
  @Column({ type: 'varchar' }) stateCode: string;
  @Column({ type: 'varchar' }) districtKey: string;
  @Column({ type: 'varchar' }) mandalKey: string;
  @Column({ type: 'varchar' }) outcome: RegistrationOutcome;
  @Column({ type: 'uuid', nullable: true }) villageId: string | null;
  @Column({ type: 'uuid', nullable: true }) matchedVillageId: string | null;
  @Column({ type: 'jsonb' }) candidateSnapshot: unknown[];
  @Column({ type: 'boolean' }) userConfirmed: boolean;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('village_duplicate_candidates')
export class VillageDuplicateCandidate {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) villageId: string;
  @Column({ type: 'uuid' }) candidateVillageId: string;
  @ManyToOne(() => Village) @JoinColumn({ name: 'candidate_village_id' }) candidateVillage?: Village;
  @Column({ type: 'uuid', nullable: true }) registrationRequestId: string | null;
  @Column({ type: 'numeric', transformer: numeric }) score: number;
  @Column({ type: 'text', array: true }) reasons: string[];
  @Column({ type: 'numeric', nullable: true, transformer: numeric }) distanceKm: number | null;
  @Column({ type: 'varchar' }) status: CandidateStatus;
  @Column({ type: 'uuid', nullable: true }) resolvedBy: string | null;
  @Column({ type: 'timestamptz', nullable: true }) resolvedAt: Date | null;
  @Column({ type: 'varchar', nullable: true }) resolutionNote: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('village_access_requests')
export class VillageAccessRequest {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) villageId: string;
  @ManyToOne(() => Village) @JoinColumn({ name: 'village_id' }) village?: Village;
  @Column({ type: 'uuid' }) requesterUserId: string;
  @ManyToOne(() => User) @JoinColumn({ name: 'requester_user_id' }) requester?: User;
  @Column({ type: 'varchar' }) type: AccessRequestType;
  @Column({ type: 'varchar' }) reason: string;
  @Column({ type: 'varchar' }) status: AccessRequestStatus;
  @Column({ type: 'varchar', nullable: true }) resolution: AccessRequestResolution | null;
  @Column({ type: 'uuid', nullable: true }) decidedBy: string | null;
  @Column({ type: 'timestamptz', nullable: true }) decidedAt: Date | null;
  @Column({ type: 'varchar', nullable: true }) decisionNote: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' }) id: string;
  @Column({ type: 'uuid', nullable: true }) actorUserId: string | null;
  @Column({ type: 'varchar' }) action: string;
  @Column({ type: 'varchar' }) entityType: string;
  @Column({ type: 'varchar', nullable: true }) entityId: string | null;
  @Column({ type: 'jsonb' }) metadata: Record<string, unknown>;
  @Column({ type: 'varchar', nullable: true }) ip: string | null;
  @Column({ type: 'varchar', nullable: true }) userAgent: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('application_settings')
export class ApplicationSetting {
  @PrimaryColumn({ type: 'varchar' }) key: string;
  @Column({ type: 'jsonb' }) value: unknown;
  @Column({ type: 'text' }) description: string;
  @Column({ type: 'uuid', nullable: true }) updatedBy: string | null;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}
