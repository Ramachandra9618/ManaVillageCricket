import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseInterceptors } from '@nestjs/common';
import { LiveUpdateInterceptor } from '../live/live-update.interceptor';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthContext, CurrentAuth, OptionalAuth, ReqMeta, RequestMeta } from '../common/auth-context';
import { CloseInningsDto, CorrectionDto, DeliveryDto, RetirementDto, UndoDto } from './scoring.dto';
import { ScoringService } from './scoring.service';

const Uuid = (name: string) => Param(name, ParseUUIDPipe);

@ApiTags('scoring')
@Controller('matches')
@UseInterceptors(LiveUpdateInterceptor)
export class ScoringController {
  constructor(private readonly scoring: ScoringService) {}

  @Get(':id/score')
  @OptionalAuth()
  @ApiOperation({ summary: 'Live score: innings totals, current batters and bowler, recent balls, result; scoring options for the scorer' })
  score(@Uuid('id') id: string, @CurrentAuth() auth?: AuthContext) {
    return this.scoring.score(id, auth);
  }

  @Get(':id/scorecard')
  @OptionalAuth()
  @ApiOperation({ summary: 'Full scorecard from the ball events: batting, bowling, extras, fall of wickets, balls, corrections' })
  scorecard(@Uuid('id') id: string, @CurrentAuth() auth?: AuthContext) {
    return this.scoring.scorecard(id, auth);
  }

  @Post(':id/innings/:inningsId/balls')
  @HttpCode(200)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: "Record a delivery. Only the batting side's assigned scorer; idempotent on clientEventId." })
  ball(@Uuid('id') id: string, @Uuid('inningsId') inningsId: string, @CurrentAuth() auth: AuthContext, @Body() dto: DeliveryDto, @ReqMeta() meta: RequestMeta) {
    return this.scoring.recordDelivery(id, inningsId, auth, dto, meta);
  }

  @Post(':id/innings/:inningsId/retirements')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'A batter retires hurt (may return) or retires out (a wicket)' })
  retire(@Uuid('id') id: string, @Uuid('inningsId') inningsId: string, @CurrentAuth() auth: AuthContext, @Body() dto: RetirementDto, @ReqMeta() meta: RequestMeta) {
    return this.scoring.recordRetirement(id, inningsId, auth, dto, meta);
  }

  @Post(':id/undo')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Undo the latest ball (batting scorer or organiser). The ball stays in the history as UNDONE.' })
  undo(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: UndoDto, @ReqMeta() meta: RequestMeta) {
    return this.scoring.undo(id, auth, dto.expectedSeq, dto.reason, meta);
  }

  @Post(':id/balls/:eventId/corrections')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Correct a ball of the innings in progress, with a reason. The original is kept as SUPERSEDED.' })
  correct(@Uuid('id') id: string, @Uuid('eventId') eventId: string, @CurrentAuth() auth: AuthContext, @Body() dto: CorrectionDto, @ReqMeta() meta: RequestMeta) {
    return this.scoring.correct(id, eventId, auth, dto, meta);
  }

  @Post(':id/innings-transition')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Organiser closes the innings in progress early (first innings: sets the target; second: no result)' })
  close(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: CloseInningsDto, @ReqMeta() meta: RequestMeta) {
    return this.scoring.closeInnings(id, auth, dto.reason, meta);
  }
}
