/**
 * Fills existing villages with players and two teams, so matches can be created and scored (development only).
 *
 *   npm run seed:squad -w services/backend -- Gollapalle Dargipalle
 *
 * For each named ACTIVE village: adds players (as the village owner) until it has 20, then creates two teams
 * of 12 if the village has fewer than two: the first 12 players and the last 12, so 4 play for both. Each
 * team has a captain. Runs through the real services (validation, audit log); running again adds only what
 * is missing. Refuses production.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { loadConfig } from '../config/app-config';
import { User } from '../entities/user.entities';
import { PlayerRole } from '../entities/team.entities';
import { PlayersService } from '../players/players.service';
import { TeamsService } from '../teams/teams.service';

const TARGET = 20;
const FIRST = ['Narsimha', 'Yadagiri', 'Sammaiah', 'Komuraiah', 'Ilaiah', 'Mallaiah', 'Ramulu', 'Balraj', 'Sathish', 'Upender',
  'Krishna', 'Rajireddy', 'Venu', 'Sridhar', 'Nagaraju', 'Srikanth', 'Ashok', 'Raghu', 'Prabhakar', 'Sudheer',
  'Anjaneyulu', 'Bhanu', 'Chinna', 'Devender', 'Gopal', 'Jangaiah', 'Laxmaiah', 'Mogili', 'Pochaiah', 'Shankar'];
const LAST = ['Goud', 'Reddy', 'Yadav', 'Rao', 'Naik', 'Chary', 'Mudiraj', 'Kumar'];
const ROLES: PlayerRole[] = ['BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKET_KEEPER', 'BATTER', 'BOWLER', 'ALL_ROUNDER', 'BATTER'];
const BOWLING = ['RIGHT_ARM_MEDIUM', 'RIGHT_ARM_OFF_SPIN', 'LEFT_ARM_ORTHODOX', 'RIGHT_ARM_FAST', 'RIGHT_ARM_LEG_SPIN'] as const;
const TEAM_SUFFIXES = [['Warriors', 'Strikers'], ['Kings', 'Challengers'], ['Lions', 'Tigers'], ['Royals', 'Panthers']];

async function main() {
  const names = process.argv.slice(2);
  if (!names.length) throw new Error('Usage: npm run seed:squad -w services/backend -- <village name> [<village name> ...]');
  const config = loadConfig();
  if (config.nodeEnv === 'production') throw new Error('seed:squad must not run in production');
  const app = await NestFactory.createApplicationContext(AppModule.forRoot(config), { logger: ['error'] });
  try {
    const ds = app.get<DataSource>(getDataSourceToken());
    const players = app.get(PlayersService);
    const teams = app.get(TeamsService);
    const meta: RequestMeta = { ip: null, userAgent: 'seed-squad' };

    for (const [n, name] of names.entries()) {
      const found: Array<{ id: string; created_by_user_id: string }> = await ds.query(
        `SELECT id, created_by_user_id FROM villages WHERE lower(name) = lower($1) AND status = 'ACTIVE'`,
        [name],
      );
      if (found.length !== 1) {
        console.log(`  ${name}: skipped (${found.length ? 'several active villages have this name' : 'no active village with this name'})`);
        continue;
      }
      const village = found[0];
      const owner = await ds.getRepository(User).findOneByOrFail({ id: village.created_by_user_id });
      const as: AuthContext = { user: owner, sessionId: 'seed-squad', permissions: [] };

      const existing: Array<{ id: string }> = await ds.query(
        `SELECT id FROM players WHERE village_id = $1 AND status = 'ACTIVE' ORDER BY created_at`,
        [village.id],
      );
      const ids = existing.map((p) => p.id);
      for (let k = ids.length; k < TARGET; k++) {
        const role = ROLES[(k + n) % ROLES.length];
        const p = await players.create(
          as,
          {
            villageId: village.id,
            displayName: `${FIRST[(k + n * 7) % FIRST.length]} ${LAST[(k + n) % LAST.length]}`,
            primaryRole: role,
            battingStyle: (k + n) % 4 === 1 ? 'LEFT_HAND' : 'RIGHT_HAND',
            bowlingStyle: role === 'BATTER' ? null : BOWLING[k % BOWLING.length],
            jerseyNumber: k + 1,
            confirmNotDuplicate: true,
          },
          meta,
        );
        ids.push(p.id);
      }
      const added = ids.length - existing.length;

      const [{ count }] = await ds.query(`SELECT count(*)::int AS count FROM teams WHERE village_id = $1 AND status = 'ACTIVE'`, [village.id]);
      const suffixes = TEAM_SUFFIXES[n % TEAM_SUFFIXES.length];
      const created: string[] = [];
      for (let t = count; t < 2; t++) {
        const teamName = `${name} ${suffixes[t]}`;
        const team = await teams.create(as, { villageId: village.id, name: teamName, description: null }, meta);
        const squad = t === 0 ? ids.slice(0, 12) : ids.slice(-12);
        for (const [k, playerId] of squad.entries()) {
          await teams.addPlayer(team.id, as, { playerId, makeCaptain: k === 0 }, meta);
        }
        created.push(teamName);
      }
      console.log(`  ${name}: ${ids.length} players (${added} added)${created.length ? `, teams created: ${created.join(', ')}` : ', already has 2 teams'}`);
    }
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
