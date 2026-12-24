import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppException } from '../common/app-exception';
import { AuthContext, CurrentAuth, OptionalAuth } from '../common/auth-context';
import { MatchAccess } from '../matches/match-access.service';
import { LiveService } from './live.service';

const SLUG = /^[A-Za-z0-9_-]{4,16}$/;

@ApiTags('live')
@Controller('matches')
export class LiveController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly access: MatchAccess,
    private readonly live: LiveService,
  ) {}

  @Post(':id/live-ticket')
  @HttpCode(200)
  @OptionalAuth()
  @ApiOperation({ summary: 'A 5-minute ticket to join the match on the /live Socket.IO namespace (anyone who can view the match)' })
  async ticket(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth?: AuthContext) {
    await this.assertCanView(id, auth);
    return { matchId: id, ...this.live.issueTicket(id) };
  }

  @Get('share/:slug')
  @OptionalAuth()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Resolve a share link (/m/:slug) to its match. Private matches resolve only for people who can view them.' })
  async resolveShare(@Param('slug') slug: string, @CurrentAuth() auth?: AuthContext) {
    if (!SLUG.test(slug)) throw AppException.notFound('Match');
    const [row]: Array<{ id: string }> = await this.dataSource.query(`SELECT id FROM matches WHERE share_slug = $1`, [slug]);
    if (!row) throw AppException.notFound('Match');
    await this.assertCanView(row.id, auth);
    return { matchId: row.id };
  }

  private async assertCanView(matchId: string, auth?: AuthContext) {
    const ctx = await this.access.load(matchId);
    await this.access.assertCanView(ctx, auth, await this.access.viewer(ctx, auth));
  }
}
