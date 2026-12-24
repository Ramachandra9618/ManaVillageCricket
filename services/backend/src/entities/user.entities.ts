import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type UserStatus = 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
export type OtpPurpose = 'LOGIN' | 'CHANGE_PHONE';
export type ScopeType = 'PLATFORM' | 'VILLAGE' | 'TEAM' | 'MATCH' | 'TOURNAMENT';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) phoneE164: string;
  @Column({ type: 'varchar', nullable: true }) fullName: string | null;
  @Column({ type: 'citext', nullable: true }) email: string | null;
  @Column({ type: 'text', nullable: true }) profileImageUrl: string | null;
  @Column({ type: 'varchar' }) status: UserStatus;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) lastLoginAt: Date | null;
  @Column({ type: 'varchar', nullable: true, select: false }) pinHash: string | null;
  @Column({ type: 'timestamptz', nullable: true }) pinSetAt: Date | null;
  @Column({ type: 'smallint' }) pinFailedAttempts: number;
  @Column({ type: 'timestamptz', nullable: true }) pinLockedUntil: Date | null;
}

@Entity('otp_verifications')
export class OtpVerification {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) phoneE164: string;
  @Column({ type: 'varchar' }) purpose: OtpPurpose;
  @Column({ type: 'uuid', nullable: true }) userId: string | null;
  @Column({ type: 'char' }) codeHash: string;
  @Column({ type: 'timestamptz' }) expiresAt: Date;
  @Column({ type: 'int' }) attempts: number;
  @Column({ type: 'int' }) maxAttempts: number;
  @Column({ type: 'timestamptz', nullable: true }) consumedAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) invalidatedAt: Date | null;
  @Column({ type: 'varchar', nullable: true }) requestIp: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('user_sessions')
export class UserSession {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) userId: string;
  @ManyToOne(() => User) @JoinColumn({ name: 'user_id' }) user?: User;
  @Column({ type: 'char' }) refreshTokenHash: string;
  @Column({ type: 'char', nullable: true }) previousRefreshTokenHash: string | null;
  @Column({ type: 'varchar', nullable: true }) deviceName: string | null;
  @Column({ type: 'varchar', nullable: true }) userAgent: string | null;
  @Column({ type: 'varchar', nullable: true }) ip: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @Column({ type: 'timestamptz' }) lastUsedAt: Date;
  @Column({ type: 'timestamptz' }) expiresAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) revokedAt: Date | null;
  @Column({ type: 'varchar', nullable: true }) revokeReason: string | null;
  /** How the session was opened; a PIN can be reset only shortly after an OTP login. */
  @Column({ type: 'varchar' }) authMethod: 'OTP' | 'PIN';
}

@Entity('roles')
export class Role {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) code: string;
  @Column({ type: 'varchar' }) name: string;
  @Column({ type: 'varchar' }) scopeType: ScopeType;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('permissions')
export class Permission {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) code: string;
  @Column({ type: 'text' }) description: string;
}

@Entity('role_permissions')
export class RolePermission {
  @PrimaryColumn('uuid') roleId: string;
  @PrimaryColumn('uuid') permissionId: string;
}

@Entity('user_roles')
export class UserRole {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) userId: string;
  @Column({ type: 'uuid' }) roleId: string;
  @ManyToOne(() => Role) @JoinColumn({ name: 'role_id' }) role?: Role;
  @Column({ type: 'varchar' }) scopeType: ScopeType;
  @Column({ type: 'uuid', nullable: true }) scopeId: string | null;
  @Column({ type: 'uuid', nullable: true }) grantedBy: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) grantedAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) revokedAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) revokedBy: string | null;
}
