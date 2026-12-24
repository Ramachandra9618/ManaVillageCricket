import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthContext, CurrentAuth, OptionalAuth, ReqMeta, RequestMeta } from '../common/auth-context';
import { AddTeamPlayerDto, CreateTeamDto, CreateVillageTeamDto, ListTeamsQueryDto, SearchTeamsQueryDto, UpdateTeamDto, UpdateTeamPlayerDto } from './team.dto';
import { TeamsService } from './teams.service';

const Uuid = (name: string) => Param(name, ParseUUIDPipe);

@ApiTags('teams')
@Controller()
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Post('teams')
  @ApiBearerAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Create a team in your village. You become its owner.' })
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateTeamDto, @ReqMeta() meta: RequestMeta) {
    return this.teams.create(auth, dto, meta);
  }

  @Post('villages/:id/teams')
  @ApiBearerAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Same as POST /teams, with the village in the path' })
  createInVillage(@Uuid('id') villageId: string, @CurrentAuth() auth: AuthContext, @Body() dto: CreateVillageTeamDto, @ReqMeta() meta: RequestMeta) {
    return this.teams.create(auth, { ...dto, villageId }, meta);
  }

  @Get('teams')
  @OptionalAuth()
  @ApiOperation({ summary: 'Search teams (public)' })
  search(@Query() query: SearchTeamsQueryDto) {
    return this.teams.list(undefined, query);
  }

  @Get('villages/:id/teams')
  @OptionalAuth()
  @ApiOperation({ summary: "A village's teams (public)" })
  listForVillage(@Uuid('id') villageId: string, @Query() query: ListTeamsQueryDto) {
    return this.teams.list(villageId, query);
  }

  @Get('users/me/teams')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Teams you own or play for' })
  mine(@CurrentAuth() auth: AuthContext) {
    return this.teams.mine(auth.user.id);
  }

  @Get('teams/:id')
  @OptionalAuth()
  @ApiOperation({ summary: 'Team details with current squad and former players (public)' })
  get(@Uuid('id') id: string, @CurrentAuth() auth?: AuthContext) {
    return this.teams.get(id, auth);
  }

  @Patch('teams/:id')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a team: name, description, status, captain, owner (team owner or village admins)' })
  update(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: UpdateTeamDto, @ReqMeta() meta: RequestMeta) {
    return this.teams.update(id, auth, dto, meta);
  }

  @Post('teams/:id/players')
  @ApiBearerAuth()
  @ApiOperation({ summary: "Add a player from the team's village to the squad" })
  addPlayer(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: AddTeamPlayerDto, @ReqMeta() meta: RequestMeta) {
    return this.teams.addPlayer(id, auth, dto, meta);
  }

  @Patch('teams/:id/players/:playerId')
  @ApiBearerAuth()
  @ApiOperation({ summary: "Change a squad player's team jersey number" })
  updatePlayer(
    @Uuid('id') id: string,
    @Uuid('playerId') playerId: string,
    @CurrentAuth() auth: AuthContext,
    @Body() dto: UpdateTeamPlayerDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.teams.updatePlayer(id, playerId, auth, dto.jerseyNumber, meta);
  }

  @Delete('teams/:id/players/:playerId')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remove a player from the squad (history is kept). Players can also leave by themselves.' })
  removePlayer(@Uuid('id') id: string, @Uuid('playerId') playerId: string, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.teams.removePlayer(id, playerId, auth, meta);
  }
}
