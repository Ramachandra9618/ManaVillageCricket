import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/auth-context';
import { LeaderboardQueryDto, StatsFilterDto } from './statistics.dto';
import { StatisticsService } from './statistics.service';

/** Phase 6. Public: statistics count only completed, public matches. */
@ApiTags('statistics')
@Controller()
export class StatisticsController {
  constructor(private readonly stats: StatisticsService) {}

  @Get('players/:id/stats')
  @Public()
  @ApiOperation({ summary: 'Career batting, bowling and fielding figures, best performances and match-by-match record' })
  player(@Param('id', ParseUUIDPipe) id: string, @Query() f: StatsFilterDto) {
    return this.stats.player(id, f);
  }

  @Get('teams/:id/stats')
  @Public()
  @ApiOperation({ summary: 'Team record (won/lost/tied/no result, form), highest and lowest totals, leading players' })
  team(@Param('id', ParseUUIDPipe) id: string) {
    return this.stats.team(id);
  }

  @Get('villages/:id/stats')
  @Public()
  @ApiOperation({ summary: 'Village record (inter-village wins and losses), totals and leading players' })
  village(@Param('id', ParseUUIDPipe) id: string) {
    return this.stats.village(id);
  }

  @Get('leaderboards')
  @Public()
  @ApiOperation({ summary: 'Leaderboard by category with filters; rate-based categories need a minimum qualification' })
  leaderboard(@Query() q: LeaderboardQueryDto) {
    return this.stats.leaderboard(q);
  }
}
