import { Controller, Get, Header } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Public } from './common/auth-context';

@ApiTags('stats')
@Controller('stats')
export class StatsController {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @Public()
  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({ summary: 'Platform totals for the public home page: active villages, teams and players' })
  async stats(): Promise<{ villages: number; teams: number; players: number }> {
    const [row] = await this.dataSource.query(
      `SELECT (SELECT count(*)::int FROM villages WHERE status = 'ACTIVE') AS villages,
              (SELECT count(*)::int FROM teams t JOIN villages v ON v.id = t.village_id WHERE t.status = 'ACTIVE' AND v.status = 'ACTIVE') AS teams,
              (SELECT count(*)::int FROM players p JOIN villages v ON v.id = p.village_id WHERE p.status = 'ACTIVE' AND v.status = 'ACTIVE') AS players`,
    );
    return row;
  }
}
