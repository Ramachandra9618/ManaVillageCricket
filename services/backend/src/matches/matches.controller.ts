import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseInterceptors } from '@nestjs/common';
import { LiveUpdateInterceptor } from '../live/live-update.interceptor';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthContext, CurrentAuth, OptionalAuth, ReqMeta, RequestMeta } from '../common/auth-context';
import {
  AssignScorerDto,
  ChangeOpponentDto,
  CreateMatchDto,
  EligiblePlayersQueryDto,
  ListMatchesQueryDto,
  MatchStatusDto,
  RespondInvitationDto,
  SetOfficialsDto,
  SquadDto,
  TossDto,
  NewGuestDto,
  UpdateMatchDto,
} from './match.dto';
import { MatchSetupService } from './match-setup.service';
import { MatchesService } from './matches.service';

const Uuid = (name: string) => Param(name, ParseUUIDPipe);

@ApiTags('matches')
@Controller('matches')
@UseInterceptors(LiveUpdateInterceptor)
export class MatchesController {
  constructor(
    private readonly matches: MatchesService,
    private readonly setup: MatchSetupService,
  ) {}

  @Post()
  @ApiBearerAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Create a match. Same village: scheduled at once. Different villages: the opponent is invited.' })
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateMatchDto, @ReqMeta() meta: RequestMeta) {
    return this.matches.create(auth, dto, meta);
  }

  @Get()
  @OptionalAuth()
  @ApiOperation({ summary: 'Matches: public list, or yours with mine=true (includes drafts and invitations)' })
  list(@Query() query: ListMatchesQueryDto, @CurrentAuth() auth?: AuthContext) {
    return this.matches.list(query, auth);
  }

  @Get(':id')
  @OptionalAuth()
  @ApiOperation({ summary: 'Match details: teams, squads, scorers, toss, officials, readiness checklist, viewer permissions' })
  get(@Uuid('id') id: string, @CurrentAuth() auth?: AuthContext) {
    return this.matches.get(id, auth);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Edit details and terms before the toss. Changed terms re-open an inter-village invitation.' })
  update(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: UpdateMatchDto, @ReqMeta() meta: RequestMeta) {
    return this.matches.update(id, auth, dto, meta);
  }

  @Post(':id/respond')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Opponent's owner, captain or village admin accepts or declines (or withdraws before the toss)" })
  respond(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: RespondInvitationDto, @ReqMeta() meta: RequestMeta) {
    return this.matches.respond(id, auth, dto.action, dto.note, meta);
  }

  @Post(':id/opponent')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Invite a different opponent while the match is not accepted' })
  changeOpponent(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: ChangeOpponentDto, @ReqMeta() meta: RequestMeta) {
    return this.matches.changeOpponent(id, auth, dto.teamId, meta);
  }

  @Post(':id/playing-xi')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Set one side's playing XI (batting order), substitutes, captain and wicket-keeper" })
  squad(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: SquadDto, @ReqMeta() meta: RequestMeta) {
    return this.setup.setSquad(id, auth, dto, meta);
  }

  @Get(':id/eligible-players')
  @ApiBearerAuth()
  @ApiOperation({ summary: "A side's team squad, plus guest candidates from any village when q is given" })
  eligible(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Query() q: EligiblePlayersQueryDto) {
    return this.setup.eligiblePlayers(id, auth, q);
  }

  @Post(':id/guests')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Add someone with no player profile as a guest for one side (then pick them in the playing XI)' })
  addGuest(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: NewGuestDto, @ReqMeta() meta: RequestMeta) {
    return this.setup.addGuest(id, auth, dto, meta);
  }

  @Post(':id/scorers')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Assign a side's scorer (an approved member of that team's village)" })
  scorer(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: AssignScorerDto, @ReqMeta() meta: RequestMeta) {
    return this.setup.assignScorer(id, auth, dto.side, dto.userId, meta);
  }

  @Get(':id/scorer-candidates')
  @ApiBearerAuth()
  @ApiQuery({ name: 'side', enum: ['A', 'B'] })
  @ApiQuery({ name: 'q', required: false })
  @ApiOperation({ summary: 'Suggested scorers: captain, team owner, players (guests too), village admins and members; a mobile number in q finds any registered user' })
  scorerCandidates(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Query() q: EligiblePlayersQueryDto) {
    return this.setup.scorerCandidates(id, auth, q.side, q.q);
  }

  @Post(':id/officials')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Set umpires and referee (they never get scoring permission)' })
  officials(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: SetOfficialsDto, @ReqMeta() meta: RequestMeta) {
    return this.setup.setOfficials(id, auth, dto, meta);
  }

  @Post(':id/toss')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Record the toss (locks squads). Can be corrected until the match starts.' })
  toss(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: TossDto, @ReqMeta() meta: RequestMeta) {
    return this.setup.toss(id, auth, dto, meta);
  }

  @Post(':id/start')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Validate the setup and start the match (MATCH_NOT_READY lists what is missing)' })
  start(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.setup.start(id, auth, meta);
  }

  @Post(':id/status')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cancel, abandon, interrupt or resume the match' })
  status(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: MatchStatusDto, @ReqMeta() meta: RequestMeta) {
    return this.matches.changeStatus(id, auth, dto, meta);
  }
}
