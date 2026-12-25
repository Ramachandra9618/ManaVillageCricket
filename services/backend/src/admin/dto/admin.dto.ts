import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, MaxLength, ValidateIf } from 'class-validator';
import { PaginationQueryDto } from '../../villages/dto/village.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class AdminUsersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Name (partial) or full phone number' })
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'] })
  @IsOptional() @IsIn(['ACTIVE', 'SUSPENDED', 'DEACTIVATED'])
  status?: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';

  @ApiPropertyOptional({ enum: ['NONE', 'ANY'], description: 'NONE: owns, admins or belongs to no village' })
  @IsOptional() @IsIn(['NONE', 'ANY'])
  village?: 'NONE' | 'ANY';
}

export class AdminUserStatusDto {
  @ApiProperty({ enum: ['ACTIVE', 'SUSPENDED'] })
  @IsIn(['ACTIVE', 'SUSPENDED'])
  status: 'ACTIVE' | 'SUSPENDED';

  @ApiProperty() @Transform(trim) @IsString() @Length(5, 500)
  reason: string;
}

export class AdminVillagesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ enum: ['PENDING_REVIEW', 'ACTIVE', 'SUSPENDED', 'REJECTED_DUPLICATE'] })
  @IsOptional() @IsIn(['PENDING_REVIEW', 'ACTIVE', 'SUSPENDED', 'REJECTED_DUPLICATE'])
  status?: string;
}

export class AdminAddToVillageDto {
  @ApiProperty() @IsUUID()
  villageId: string;
}

export class AdminDeleteDto {
  @ApiProperty({ description: 'Why it is being deleted (kept in the audit log)' }) @Transform(trim) @IsString() @Length(3, 500)
  reason: string;
}

export class AdminVillageStatusDto {
  @ApiProperty({ enum: ['SUSPEND', 'REACTIVATE'] })
  @IsIn(['SUSPEND', 'REACTIVATE'])
  action: 'SUSPEND' | 'REACTIVATE';

  @ApiProperty() @Transform(trim) @IsString() @Length(5, 500)
  reason: string;
}

export class ResolveVillageReviewDto {
  @ApiProperty({ enum: ['APPROVE', 'REJECT_AS_DUPLICATE'] })
  @IsIn(['APPROVE', 'REJECT_AS_DUPLICATE'])
  decision: 'APPROVE' | 'REJECT_AS_DUPLICATE';

  @ApiPropertyOptional({ description: 'Required for REJECT_AS_DUPLICATE: the original village' })
  @ValidateIf((o) => o.decision === 'REJECT_AS_DUPLICATE')
  @IsUUID()
  duplicateOfVillageId?: string;

  @ApiProperty() @Transform(trim) @IsString() @Length(3, 500)
  note: string;
}

export class AdminAccessRequestsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] })
  @IsOptional() @IsIn(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'])
  status?: string;

  @ApiPropertyOptional({ enum: ['ADMIN_ACCESS', 'OWNERSHIP_DISPUTE'] })
  @IsOptional() @IsIn(['ADMIN_ACCESS', 'OWNERSHIP_DISPUTE'])
  type?: string;
}

export class ResolveAccessRequestDto {
  @ApiProperty({ enum: ['GRANT_ADMIN', 'TRANSFER_OWNERSHIP', 'REJECT'] })
  @IsIn(['GRANT_ADMIN', 'TRANSFER_OWNERSHIP', 'REJECT'])
  decision: 'GRANT_ADMIN' | 'TRANSFER_OWNERSHIP' | 'REJECT';

  @ApiProperty() @Transform(trim) @IsString() @Length(3, 500)
  note: string;

  @ApiPropertyOptional({ default: false, description: 'TRANSFER_OWNERSHIP: keep the previous owner as an ADMIN' })
  @IsOptional() @IsBoolean()
  keepPreviousOwnerAsAdmin?: boolean;
}

export class AuditLogsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80)
  action?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50)
  entityType?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64)
  entityId?: string;

  @ApiPropertyOptional() @IsOptional() @IsUUID()
  actorUserId?: string;
}

export class UpdateSettingDto {
  @ApiProperty({ example: 0.45 })
  @Type(() => Number)
  @IsNumber()
  value: number;
}

