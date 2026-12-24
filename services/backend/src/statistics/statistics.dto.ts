import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsOptional, IsUUID, Max, Min } from 'class-validator';

/** Filters shared by player statistics and leaderboards (PRD §12.3). Tournament filter arrives with Phase 7. */
export class StatsFilterDto {
  @ApiPropertyOptional({ description: "Players of this village (the player's own village)" }) @IsOptional() @IsUUID()
  villageId?: string;

  @ApiPropertyOptional({ description: 'Only matches played for this team' }) @IsOptional() @IsUUID()
  teamId?: string;

  @ApiPropertyOptional({ description: 'Calendar year of the match (India time), e.g. 2026' })
  @IsOptional() @Type(() => Number) @IsInt() @Min(2000) @Max(2100)
  season?: number;

  @ApiPropertyOptional({ example: '2026-01-01', description: 'Matches on or after this date' }) @IsOptional() @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Matches on or before this date' }) @IsOptional() @IsISO8601()
  to?: string;
}

export const LEADERBOARDS = ['runs', 'wickets', 'average', 'strikeRate', 'economy', 'sixes', 'fours', 'allRounder'] as const;
export type LeaderboardCategory = (typeof LEADERBOARDS)[number];

export class LeaderboardQueryDto extends StatsFilterDto {
  @ApiProperty({ enum: LEADERBOARDS }) @IsIn(LEADERBOARDS)
  category: LeaderboardCategory;

  @ApiPropertyOptional({ default: 20, maximum: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50)
  limit: number = 20;
}
