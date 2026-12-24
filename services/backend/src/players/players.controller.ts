import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthContext, CurrentAuth, OptionalAuth, ReqMeta, RequestMeta } from '../common/auth-context';
import { CreatePlayerDto, CreateVillagePlayerDto, LinkPlayerDto, ListPlayersQueryDto, SearchPlayersQueryDto, UpdatePlayerDto } from './player.dto';
import { PlayersService } from './players.service';

const Uuid = (name: string) => Param(name, ParseUUIDPipe);

@ApiTags('players')
@Controller()
export class PlayersController {
  constructor(private readonly players: PlayersService) {}

  @Post('players')
  @ApiBearerAuth()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: "Add a player to a village's player list (yourself with self=true, or another player if allowed)" })
  @ApiConflictResponse({ description: 'PLAYER_EXISTS (you already have a profile) or PLAYER_POSSIBLE_DUPLICATE (confirm with confirmNotDuplicate=true)' })
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreatePlayerDto, @ReqMeta() meta: RequestMeta) {
    return this.players.create(auth, dto, meta);
  }

  @Post('villages/:id/players')
  @ApiBearerAuth()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Same as POST /players, with the village in the path' })
  createInVillage(@Uuid('id') villageId: string, @CurrentAuth() auth: AuthContext, @Body() dto: CreateVillagePlayerDto, @ReqMeta() meta: RequestMeta) {
    return this.players.create(auth, { ...dto, villageId }, meta);
  }

  @Get('players')
  @OptionalAuth()
  @ApiOperation({ summary: 'Search players (public). Needs villageId or a name (q).' })
  search(@Query() query: SearchPlayersQueryDto) {
    return this.players.list(undefined, query);
  }

  @Get('villages/:id/players')
  @OptionalAuth()
  @ApiOperation({ summary: "A village's shared player list (public)" })
  listForVillage(@Uuid('id') villageId: string, @Query() query: ListPlayersQueryDto) {
    return this.players.list(villageId, query);
  }

  @Get('users/me/players')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Your own player profiles (one per village at most)' })
  mine(@CurrentAuth() auth: AuthContext) {
    return this.players.mine(auth.user.id);
  }

  @Get('players/:id')
  @OptionalAuth()
  @ApiOperation({ summary: 'Player profile with team history (public; date of birth only for village admins and the player)' })
  get(@Uuid('id') id: string, @CurrentAuth() auth?: AuthContext) {
    return this.players.get(id, auth);
  }

  @Patch('players/:id')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Edit a player (village admins, the player, or whoever added an unlinked player). Status: admins only.' })
  update(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: UpdatePlayerDto, @ReqMeta() meta: RequestMeta) {
    return this.players.update(id, auth, dto, meta);
  }

  @Post('players/:id/link')
  @ApiBearerAuth()
  @ApiOperation({ summary: "Village admin: link a player profile to an approved member's account" })
  link(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: LinkPlayerDto, @ReqMeta() meta: RequestMeta) {
    return this.players.link(id, auth, dto.userId, meta);
  }

  @Delete('players/:id/link')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Village admin: unlink a player profile from its account' })
  unlink(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.players.unlink(id, auth, meta);
  }
}
