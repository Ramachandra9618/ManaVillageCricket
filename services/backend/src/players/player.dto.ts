import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { BATTING_STYLES, BOWLING_STYLES, PLAYER_ROLES } from '../entities/team.entities';
import { PaginationQueryDto } from '../villages/dto/village.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);
const emptyToNull = ({ value }: { value: unknown }) => (value === '' ? null : value);
// Letters (any script), spaces, and . ' - (initials such as "V. Ravi", names such as "D'Souza").
const PERSON = /^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u;
const PERSON_MSG = "displayName may contain letters, spaces and . ' -";

class PlayerFieldsDto {
  @ApiPropertyOptional({ enum: PLAYER_ROLES, default: 'BATTER' })
  @IsOptional()
  @IsIn(PLAYER_ROLES)
  primaryRole?: (typeof PLAYER_ROLES)[number];

  @ApiPropertyOptional({ enum: BATTING_STYLES, nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsIn(BATTING_STYLES)
  battingStyle?: (typeof BATTING_STYLES)[number] | null;

  @ApiPropertyOptional({ enum: BOWLING_STYLES, nullable: true, description: 'null = does not bowl' })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsIn(BOWLING_STYLES)
  bowlingStyle?: (typeof BOWLING_STYLES)[number] | null;

  @ApiPropertyOptional({ example: 7, nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(999)
  jerseyNumber?: number | null;

  @ApiPropertyOptional({ example: '1998-04-15', nullable: true, description: 'Private: shown only to village admins and the player' })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dateOfBirth must be YYYY-MM-DD' })
  dateOfBirth?: string | null;
}

export class CreatePlayerDto extends PlayerFieldsDto {
  @ApiProperty({ description: 'Village whose player list the player joins' })
  @IsUUID()
  villageId: string;

  @ApiPropertyOptional({ default: false, description: 'Register yourself (linked to your account). Otherwise displayName is required.' })
  @IsOptional()
  @IsBoolean()
  self?: boolean;

  @ApiPropertyOptional({ description: "Village admins: an approved member's user id; creates their player profile linked to their account (name from their profile)" })
  @IsOptional() @IsUUID()
  memberUserId?: string;

  @ApiPropertyOptional({ example: 'Ravi Kumar', description: 'Required unless self=true (then your profile name is used)' })
  @ValidateIf((o: CreatePlayerDto) => (!o.self && !o.memberUserId) || o.displayName !== undefined)
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  @Matches(PERSON, { message: PERSON_MSG })
  displayName?: string;

  @ApiPropertyOptional({ default: false, description: 'Set true after reviewing possible-duplicate warnings' })
  @IsOptional()
  @IsBoolean()
  confirmNotDuplicate?: boolean;
}

/** POST /villages/:id/players: same as POST /players with the village in the path. */
export class CreateVillagePlayerDto extends PlayerFieldsDto {
  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean()
  self?: boolean;

  @ApiPropertyOptional({ description: "Village admins: an approved member's user id; creates their player profile linked to their account (name from their profile)" })
  @IsOptional() @IsUUID()
  memberUserId?: string;

  @ApiPropertyOptional({ example: 'Ravi Kumar' })
  @ValidateIf((o: CreateVillagePlayerDto) => (!o.self && !o.memberUserId) || o.displayName !== undefined)
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  @Matches(PERSON, { message: PERSON_MSG })
  displayName?: string;

  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean()
  confirmNotDuplicate?: boolean;
}

export class UpdatePlayerDto extends PlayerFieldsDto {
  @ApiPropertyOptional({ example: 'Ravi Kumar' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  @Matches(PERSON, { message: PERSON_MSG })
  displayName?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'], description: 'Village admins only. Inactive players cannot be added to teams.' })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: 'ACTIVE' | 'INACTIVE';
}

export class LinkPlayerDto {
  @ApiProperty({ description: 'An approved member of the village who has no player profile there yet' })
  @IsUUID()
  userId: string;
}

export class ListPlayersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Spelling-tolerant name search' })
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE', 'ALL'], default: 'ACTIVE' })
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE', 'ALL'])
  status?: 'ACTIVE' | 'INACTIVE' | 'ALL';

  @ApiPropertyOptional({ enum: PLAYER_ROLES }) @IsOptional() @IsIn(PLAYER_ROLES)
  role?: (typeof PLAYER_ROLES)[number];

  @ApiPropertyOptional({ description: 'Exclude players currently in this team (for squad selection)' })
  @IsOptional() @IsUUID()
  notInTeamId?: string;
}

export class SearchPlayersQueryDto extends ListPlayersQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID()
  villageId?: string;
}
