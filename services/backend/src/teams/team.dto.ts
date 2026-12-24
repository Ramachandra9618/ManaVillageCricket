import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { PaginationQueryDto } from '../villages/dto/village.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);
const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : value);
const TEAM_NAME = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .'&-]*$/u;
const TEAM_NAME_MSG = "name may contain letters, numbers, spaces and . ' & -";

class TeamFieldsDto {
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Transform(emptyToNull) @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(1000)
  description?: string | null;
}

export class CreateTeamDto extends TeamFieldsDto {
  @ApiProperty() @IsUUID()
  villageId: string;

  @ApiProperty({ example: 'Rampur Warriors' })
  @Transform(trim) @IsString() @Length(2, 60) @Matches(TEAM_NAME, { message: TEAM_NAME_MSG })
  name: string;
}

export class CreateVillageTeamDto extends TeamFieldsDto {
  @ApiProperty({ example: 'Rampur Warriors' })
  @Transform(trim) @IsString() @Length(2, 60) @Matches(TEAM_NAME, { message: TEAM_NAME_MSG })
  name: string;
}

export class UpdateTeamDto extends TeamFieldsDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(2, 60) @Matches(TEAM_NAME, { message: TEAM_NAME_MSG })
  name?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE'])
  status?: 'ACTIVE' | 'INACTIVE';

  @ApiPropertyOptional({ nullable: true, description: 'Must be a current squad player; null clears the captain' })
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID()
  captainPlayerId?: string | null;

  @ApiPropertyOptional({ description: 'Hand the team to another approved village member (team owner or village admin)' })
  @IsOptional() @IsUUID()
  ownerUserId?: string;
}

export class AddTeamPlayerDto {
  @ApiProperty() @IsUUID()
  playerId: string;

  @ApiPropertyOptional({ nullable: true, description: 'Team-specific jersey number; defaults to the player\'s own' })
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_, v) => v !== null) @Type(() => Number) @IsInt() @Min(0) @Max(999)
  jerseyNumber?: number | null;

  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean()
  makeCaptain?: boolean;
}

export class UpdateTeamPlayerDto {
  @ApiProperty({ nullable: true }) @Transform(emptyToNull) @ValidateIf((_, v) => v !== null) @Type(() => Number) @IsInt() @Min(0) @Max(999)
  jerseyNumber: number | null;
}

export class ListTeamsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(60)
  q?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE', 'ALL'], default: 'ACTIVE' }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE', 'ALL'])
  status?: 'ACTIVE' | 'INACTIVE' | 'ALL';
}

export class SearchTeamsQueryDto extends ListTeamsQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID()
  villageId?: string;
}
