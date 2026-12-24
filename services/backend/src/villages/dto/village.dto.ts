import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { STATE_CODES } from '../../reference/indian-states';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);
const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : value);
const PLACE = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .,'()&/-]*$/u;
const PLACE_MSG = 'may contain letters, numbers, spaces and . , \' ( ) & / -';

/** Identity of a village: used for registration and duplicate checks. */
export class VillageIdentityDto {
  @ApiProperty({ example: 'Rampur' })
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  @Matches(PLACE, { message: `name ${PLACE_MSG}` })
  name: string;

  @ApiProperty({ example: 'TG', description: 'State/UT code from GET /reference/states' })
  @Transform(upper)
  @IsIn(STATE_CODES, { message: 'stateCode must be a valid Indian state/UT code' })
  stateCode: string;

  @ApiProperty({ example: 514, description: 'LGD district code from GET /reference/states/{stateCode}/districts' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  districtCode: number;

  @ApiProperty({ example: 4664, description: 'LGD mandal / taluk / tehsil code from GET /reference/districts/{districtCode}/mandals' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  mandalCode: number;

  @ApiPropertyOptional({ example: 17.0575, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  latitude?: number | null;

  @ApiPropertyOptional({ example: 79.5866, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  longitude?: number | null;
}

export class DuplicateCheckQueryDto extends VillageIdentityDto {}

export class VillageDescriptiveFieldsDto {
  @ApiPropertyOptional({ example: 'Rampur', nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  gramPanchayat?: string | null;

  @ApiPropertyOptional({ example: '508207', nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @Matches(/^[1-9][0-9]{5}$/, { message: 'pinCode must be a 6-digit Indian PIN code' })
  pinCode?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'HTTPS image URL (file uploads arrive in Phase 2)' })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(1000)
  imageUrl?: string | null;
}

export class CreateVillageDto extends IntersectionType(VillageIdentityDto, VillageDescriptiveFieldsDto) {
  @ApiPropertyOptional({ default: true, description: 'Approved members may add other players to the village player list' })
  @IsOptional()
  @IsBoolean()
  membersCanAddPlayers?: boolean;

  @ApiPropertyOptional({
    default: false,
    description: 'Set true after reviewing possible-duplicate warnings to submit the village for Platform Admin review',
  })
  @IsOptional()
  @IsBoolean()
  confirmNotDuplicate?: boolean;
}

/**
 * PATCH /villages/:id. Village admins may change descriptive fields and GPS.
 * Identity fields (name/state/district/mandal) require platform permission.
 */
export class UpdateVillageDto extends VillageDescriptiveFieldsDto {
  @ApiPropertyOptional({ description: 'Village rule: approved members may add other players (not only themselves)' })
  @IsOptional()
  @IsBoolean()
  membersCanAddPlayers?: boolean;

  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(2, 120) @Matches(PLACE, { message: `name ${PLACE_MSG}` })
  name?: string;

  @ApiPropertyOptional() @IsOptional() @Transform(upper) @IsIn(STATE_CODES)
  stateCode?: string;

  @ApiPropertyOptional({ description: 'LGD district code. Changing the state, district or mandal requires all three.' })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  districtCode?: number;

  @ApiPropertyOptional({ description: 'LGD mandal code' }) @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  mandalCode?: number;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_, v) => v !== null) @Type(() => Number) @IsLatitude()
  latitude?: number | null;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_, v) => v !== null) @Type(() => Number) @IsLongitude()
  longitude?: number | null;
}

export class PaginationQueryDto {
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, maximum: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50)
  limit: number = 20;
}

export class ListVillagesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search by village name (spelling-tolerant)' })
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120)
  q?: string;

  @ApiPropertyOptional() @IsOptional() @Transform(upper) @IsIn(STATE_CODES)
  stateCode?: string;

  @ApiPropertyOptional({ description: 'LGD district code' }) @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  districtCode?: number;

  @ApiPropertyOptional({ description: 'LGD mandal code' }) @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  mandalCode?: number;

  @ApiPropertyOptional({ description: 'District name (also matches villages registered before the LGD lists)' })
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100)
  district?: string;

  @ApiPropertyOptional({ description: 'Mandal name' }) @IsOptional() @Transform(trim) @IsString() @MaxLength(100)
  mandal?: string;
}

export class JoinVillageDto {
  @ApiPropertyOptional({ example: 'I play for the Sunday team' })
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500)
  message?: string;
}

export const MEMBERSHIP_ACTIONS = ['APPROVE', 'REJECT', 'SUSPEND', 'REINSTATE'] as const;
export type MembershipAction = (typeof MEMBERSHIP_ACTIONS)[number];

export class MembershipDecisionDto {
  @ApiProperty({ enum: MEMBERSHIP_ACTIONS })
  @IsIn(MEMBERSHIP_ACTIONS)
  action: MembershipAction;

  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(500)
  note?: string;
}

export class ListMembersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'LEFT'], default: 'APPROVED' })
  @IsOptional()
  @IsIn(['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'LEFT'])
  status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'LEFT';
}

export class AddVillageAdminDto {
  @ApiProperty({ description: 'User id of an approved village member' })
  @IsUUID()
  userId: string;
}

export const ACCESS_REQUEST_TYPES = ['ADMIN_ACCESS', 'OWNERSHIP_DISPUTE'] as const;

export class CreateAccessRequestDto {
  @ApiProperty({ enum: ACCESS_REQUEST_TYPES })
  @IsIn(ACCESS_REQUEST_TYPES)
  type: (typeof ACCESS_REQUEST_TYPES)[number];

  @ApiProperty({ example: 'I organise the village cricket club and was the original organiser.' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @Length(10, 1000)
  reason: string;
}

export class AccessRequestDecisionDto {
  @ApiProperty({ enum: ['APPROVE', 'REJECT'] })
  @IsIn(['APPROVE', 'REJECT'])
  action: 'APPROVE' | 'REJECT';

  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(500)
  note?: string;
}
