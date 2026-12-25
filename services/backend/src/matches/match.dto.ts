import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { OFFICIAL_ROLES } from '../entities/match.entities';
import { PaginationQueryDto } from '../villages/dto/village.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);
const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : value);

/** All optional: unspecified rules keep their defaults (see DEFAULT_RULES). */
export class MatchRulesDto {
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @IsInt() @Min(0) @Max(5)
  wideRuns?: number;

  @ApiPropertyOptional({ default: 1 }) @IsOptional() @IsInt() @Min(0) @Max(5)
  noBallRuns?: number;

  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean()
  wideIsReball?: boolean;

  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean()
  noBallIsReball?: boolean;

  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean()
  freeHitOnNoBall?: boolean;

  @ApiPropertyOptional({ nullable: true, description: 'null = no limit' })
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() @Min(1) @Max(50)
  maxOversPerBowler?: number | null;

  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean()
  lastManStands?: boolean;
}

export class CreateMatchDto {
  @ApiProperty({ description: 'Your team (side A): one you own or captain, or of a village you administer' })
  @IsUUID()
  teamAId: string;

  @ApiProperty({ description: 'The opponent (side B). Same village: scheduled immediately; another village: invited.' })
  @IsUUID()
  teamBId: string;

  @ApiProperty({ example: '2027-01-14T09:30:00+05:30' }) @IsISO8601({ strict: true })
  scheduledAt: string;

  @ApiProperty({ example: 'ZP High School Ground' }) @Transform(trim) @IsString() @Length(2, 160)
  venue: string;

  @ApiProperty({ example: 10, description: '5, 6, 10, 15, 20 or any custom number of overs (1-50)' })
  @Type(() => Number) @IsInt() @Min(1) @Max(50)
  overs: number;

  @ApiPropertyOptional({ example: 'Sankranti Friendly', description: 'Defaults to "Team A vs Team B"' })
  @IsOptional() @Transform(trim) @IsString() @Length(3, 120)
  title?: string;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Transform(emptyToNull) @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(1000)
  description?: string | null;

  @ApiPropertyOptional({ default: 6 }) @IsOptional() @Type(() => Number) @IsInt() @Min(4) @Max(8)
  ballsPerOver?: number;

  @ApiPropertyOptional({ default: 11, description: 'Playing XI size; village matches often play 8 or 9 a side' })
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(15)
  playersPerSide?: number;

  @ApiPropertyOptional({ default: 2, description: 'Guest players (not in the team squad) allowed per team' })
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(4)
  maxGuestsPerTeam?: number;

  @ApiPropertyOptional({ type: MatchRulesDto }) @IsOptional() @ValidateNested() @Type(() => MatchRulesDto)
  rules?: MatchRulesDto;

  @ApiPropertyOptional({ enum: ['PUBLIC', 'PRIVATE'], default: 'PUBLIC' }) @IsOptional() @IsIn(['PUBLIC', 'PRIVATE'])
  visibility?: 'PUBLIC' | 'PRIVATE';
}

/** Teams cannot be changed by PATCH (see POST /matches/:id/opponent); everything else is optional. */
export class UpdateMatchDto extends PartialType(OmitType(CreateMatchDto, ['teamAId', 'teamBId'] as const)) {}

export class RespondInvitationDto {
  @ApiProperty({ enum: ['ACCEPT', 'DECLINE'] }) @IsIn(['ACCEPT', 'DECLINE'])
  action: 'ACCEPT' | 'DECLINE';

  @ApiPropertyOptional({ description: 'Reason (recommended when declining)' }) @IsOptional() @Transform(trim) @IsString() @MaxLength(500)
  note?: string;
}

export class ChangeOpponentDto {
  @ApiProperty({ description: 'A new opponent team, after the previous one declined or did not answer' }) @IsUUID()
  teamId: string;
}

export class SquadDto {
  @ApiProperty({ enum: ['A', 'B'] }) @IsIn(['A', 'B'])
  side: 'A' | 'B';

  @ApiProperty({ type: [String], description: 'Playing XI in batting order (exactly playersPerSide before the toss)' })
  @IsArray() @ArrayMaxSize(15) @ArrayUnique() @IsUUID('all', { each: true })
  playing: string[];

  @ApiPropertyOptional({ type: [String], default: [] })
  @IsOptional() @IsArray() @ArrayMaxSize(5) @ArrayUnique() @IsUUID('all', { each: true })
  substitutes?: string[];

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID()
  captainPlayerId?: string | null;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID()
  wicketKeeperPlayerId?: string | null;
}

export class AssignScorerDto {
  @ApiProperty({ enum: ['A', 'B'] }) @IsIn(['A', 'B'])
  side: 'A' | 'B';

  @ApiProperty({ description: "An approved member of the team's village" }) @IsUUID()
  userId: string;
}

export class OfficialDto {
  @ApiProperty({ enum: OFFICIAL_ROLES }) @IsIn(OFFICIAL_ROLES)
  role: (typeof OFFICIAL_ROLES)[number];

  @ApiPropertyOptional({ description: 'Platform user, if the official has an account' }) @IsOptional() @IsUUID()
  userId?: string;

  @ApiPropertyOptional({ description: 'Name, required when there is no userId' }) @IsOptional() @Transform(trim) @IsString() @Length(2, 100)
  displayName?: string;
}

export class SetOfficialsDto {
  @ApiProperty({ type: [OfficialDto] }) @IsArray() @ArrayMaxSize(4) @ValidateNested({ each: true }) @Type(() => OfficialDto)
  officials: OfficialDto[];
}

export class TossDto {
  @ApiProperty({ enum: ['A', 'B'] }) @IsIn(['A', 'B'])
  wonBy: 'A' | 'B';

  @ApiProperty({ enum: ['BAT', 'BOWL'] }) @IsIn(['BAT', 'BOWL'])
  decision: 'BAT' | 'BOWL';
}

export const STATUS_ACTIONS = ['CANCEL', 'ABANDON', 'INTERRUPT', 'RESUME'] as const;
export class MatchStatusDto {
  @ApiProperty({ enum: STATUS_ACTIONS }) @IsIn(STATUS_ACTIONS)
  action: (typeof STATUS_ACTIONS)[number];

  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(500)
  reason?: string;
}

export class ListMatchesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ['UPCOMING', 'LIVE', 'RESULTS', 'ALL'], default: 'ALL' })
  @IsOptional() @IsIn(['UPCOMING', 'LIVE', 'RESULTS', 'ALL'])
  when?: 'UPCOMING' | 'LIVE' | 'RESULTS' | 'ALL';

  @ApiPropertyOptional() @IsOptional() @IsUUID()
  villageId?: string;

  @ApiPropertyOptional() @IsOptional() @IsUUID()
  teamId?: string;

  @ApiPropertyOptional({ description: 'Matches in which this player was in a playing XI' }) @IsOptional() @IsUUID()
  playerId?: string;

  @ApiPropertyOptional({ description: 'Text search: match title, team, village or venue' }) @IsOptional() @Transform(trim) @IsString() @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ example: '2026-01-01', description: 'Matches on or after this date' }) @IsOptional() @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Matches on or before this date' }) @IsOptional() @IsISO8601()
  to?: string;

  @ApiPropertyOptional({ enum: ['SAME_VILLAGE', 'INTER_VILLAGE'] }) @IsOptional() @IsIn(['SAME_VILLAGE', 'INTER_VILLAGE'])
  matchType?: 'SAME_VILLAGE' | 'INTER_VILLAGE';

  @ApiPropertyOptional({ description: 'Only matches you organise, manage a side of, or score (needs login). Includes drafts and invitations.' })
  @IsOptional() @Transform(({ value }) => value === true || value === 'true') @IsBoolean()
  mine?: boolean;
}

export class EligiblePlayersQueryDto {
  @ApiProperty({ enum: ['A', 'B'] }) @IsIn(['A', 'B'])
  side: 'A' | 'B';

  @ApiPropertyOptional({ description: 'Name search; also finds guest players from other villages' })
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100)
  q?: string;
}

export class NewGuestDto {
  @ApiProperty({ enum: ['A', 'B'] }) @IsIn(['A', 'B'])
  side: 'A' | 'B';

  @ApiProperty({ example: 'Ramesh Goud', description: 'Name of someone with no player profile yet' })
  @Transform(trim) @IsString() @Length(2, 100)
  @Matches(/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u, { message: "displayName may contain letters, spaces and . ' -" })
  displayName: string;

  @ApiPropertyOptional({ default: false, description: 'Set true after checking the similar names returned with PLAYER_POSSIBLE_DUPLICATE' })
  @IsOptional() @IsBoolean()
  confirmNotDuplicate?: boolean;
}
