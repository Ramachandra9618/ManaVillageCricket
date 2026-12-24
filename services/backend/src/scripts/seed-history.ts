/**
 * Plays complete sample matches ball by ball, so match history, statistics and leaderboards have data
 * (development only).
 *
 *   npm run seed:history -w services/backend -- Gollapalle Dargipalle
 *
 * For each named village with at least two teams (see seed:squad): 3 village matches between its first two
 * teams. With two villages: 2 inter-village matches between their first teams as well (the second village's
 * owner accepts). Each match is 6 overs, 8 a side, scored through the real scoring service by the village
 * owners; outcomes come from a fixed random sequence, so runs are repeatable. Afterwards the match dates are
 * moved into the past weeks so the history reads naturally. Refuses production.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { getDataSourceToken } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { loadConfig } from '../config/app-config';
import { User } from '../entities/user.entities';
import { MatchSetupService } from '../matches/match-setup.service';
import { MatchesService } from '../matches/matches.service';
import { ScoringService } from '../scoring/scoring.service';

const PER_SIDE = 8;
const OVERS = 6;

/** Small deterministic generator (mulberry32). */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Outcome = number | 'W' | 'WD' | 'NB';
const TABLE: Array<[Outcome, number]> = [[0, 30], [1, 30], [2, 10], [3, 2], [4, 12], [6, 6], ['W', 7], ['WD', 2], ['NB', 1]];
const TOTAL = TABLE.reduce((n, [, w]) => n + w, 0);

async function main() {
  const names = process.argv.slice(2);
  if (!names.length) throw new Error('Usage: npm run seed:history -w services/backend -- <village> [<other village>]');
  const config = loadConfig();
  if (config.nodeEnv === 'production') throw new Error('seed:history must not run in production');
  const app = await NestFactory.createApplicationContext(AppModule.forRoot(config), { logger: ['error'] });
  const ds = app.get<DataSource>(getDataSourceToken());
  const matches = app.get(MatchesService);
  const setup = app.get(MatchSetupService);
  const scoring = app.get(ScoringService);
  const meta: RequestMeta = { ip: null, userAgent: 'seed-history' };
  const random = rng(20261225);
  const played: string[] = [];

  try {
    const villages = [];
    for (const name of names) {
      const [v] = await ds.query(`SELECT id, name, created_by_user_id FROM villages WHERE lower(name) = lower($1) AND status = 'ACTIVE'`, [name]);
      if (!v) throw new Error(`No active village called ${name}`);
      const teams: Array<{ id: string; name: string }> = await ds.query(`SELECT id, name FROM teams WHERE village_id = $1 AND status = 'ACTIVE' ORDER BY created_at LIMIT 2`, [v.id]);
      if (teams.length < 2) throw new Error(`${name} needs two teams: run seed:squad first`);
      const owner = await ds.getRepository(User).findOneByOrFail({ id: v.created_by_user_id });
      villages.push({ ...v, teams, as: { user: owner, sessionId: 'seed-history', permissions: [] } as AuthContext });
    }
    const squad = async (teamId: string): Promise<string[]> =>
      (await ds.query(`SELECT player_id FROM team_players WHERE team_id = $1 AND left_at IS NULL ORDER BY joined_at`, [teamId])).map((r: { player_id: string }) => r.player_id);

    /** Sets up, tosses, starts and plays a match to its result. */
    async function playMatch(a: { id: string; name: string }, b: { id: string; name: string }, organiser: AuthContext, other: AuthContext | null, title: string) {
      const scheduledAt = new Date(Date.now() + 3 * 3_600_000).toISOString();
      const m = await matches.create(organiser, { teamAId: a.id, teamBId: b.id, scheduledAt, venue: 'Village ground', overs: OVERS, playersPerSide: PER_SIDE, title }, meta);
      if (other) await matches.respond(m.id, other, 'ACCEPT', undefined, meta);
      const squadA = await squad(a.id);
      const playingA = squadA.slice(0, PER_SIDE);
      const playingB = (await squad(b.id)).filter((p) => !playingA.includes(p)).slice(0, PER_SIDE);
      const sideB = other ?? organiser;
      await setup.setSquad(m.id, organiser, { side: 'A', playing: playingA, captainPlayerId: playingA[0], wicketKeeperPlayerId: playingA[1] }, meta);
      await setup.setSquad(m.id, sideB, { side: 'B', playing: playingB, captainPlayerId: playingB[0], wicketKeeperPlayerId: playingB[1] }, meta);
      await setup.assignScorer(m.id, organiser, 'A', organiser.user.id, meta);
      await setup.assignScorer(m.id, sideB, 'B', sideB.user.id, meta);
      await setup.toss(m.id, organiser, { wonBy: random() < 0.5 ? 'A' : 'B', decision: random() < 0.5 ? 'BAT' : 'BOWL' }, meta);
      await setup.start(m.id, organiser, meta);

      for (let guard = 0; guard < 400; guard++) {
        const s = await scoring.score(m.id, organiser);
        if (s.status === 'COMPLETED') break;
        const scorer = s.live!.battingSide === 'A' ? organiser : sideB;
        const view = await scoring.score(m.id, scorer);
        const live = view.live!;
        const yet = (view.scoring?.batting ?? []).filter((x) => x.status === 'YET_TO_BAT').map((x) => x.playerId);
        const striker = live.striker?.playerId ?? yet.shift()!;
        const nonStriker = live.nonStriker?.playerId ?? yet.shift() ?? null;
        const bowlers = view.scoring!.bowlers.filter((x) => x.canBowl);
        const bowler = live.bowlerContinuing && live.bowler ? live.bowler.playerId : bowlers[Math.floor(random() * bowlers.length)].playerId;
        const fielders = (live.battingSide === 'A' ? playingB : playingA).filter((p) => p !== bowler);
        let pick = random() * TOTAL;
        let outcome: Outcome = 0;
        for (const [o, w] of TABLE) if ((pick -= w) < 0) {
          outcome = o;
          break;
        }
        if (live.freeHitNext && outcome === 'W') outcome = 1;
        const kindRoll = random();
        const wicket =
          outcome === 'W'
            ? kindRoll < 0.45
              ? { kind: 'CAUGHT' as const, dismissedPlayerId: striker, fielderId: random() < 0.15 ? bowler : fielders[Math.floor(random() * fielders.length)] }
              : kindRoll < 0.75
                ? { kind: 'BOWLED' as const, dismissedPlayerId: striker, fielderId: null }
                : kindRoll < 0.88
                  ? { kind: 'LBW' as const, dismissedPlayerId: striker, fielderId: null }
                  : { kind: 'RUN_OUT' as const, dismissedPlayerId: striker, fielderId: fielders[Math.floor(random() * fielders.length)] }
            : null;
        await scoring.recordDelivery(
          m.id,
          live.inningsId,
          scorer,
          {
            clientEventId: randomUUID(),
            strikerId: striker,
            nonStrikerId: nonStriker,
            bowlerId: bowler,
            runsBat: typeof outcome === 'number' ? outcome : outcome === 'NB' ? Math.floor(random() * 3) : 0,
            extraType: outcome === 'WD' ? 'WIDE' : outcome === 'NB' ? 'NO_BALL' : 'NONE',
            extraRuns: 0,
            wicket,
          },
          meta,
        );
      }
      const end = await scoring.score(m.id, organiser);
      played.push(m.id);
      console.log(`  ${title}: ${end.result?.summary ?? end.status}`);
    }

    for (const v of villages) {
      for (let i = 1; i <= 3; i++) await playMatch(v.teams[0], v.teams[1], v.as, null, `${v.name} League, match ${i}`);
    }
    if (villages.length === 2) {
      const [x, y] = villages;
      for (let i = 1; i <= 2; i++) await playMatch(x.teams[0], y.teams[0], x.as, y.as, `${x.name} vs ${y.name} Trophy, game ${i}`);
    }

    // Spread the history over the past weeks, oldest first (dev data only).
    for (const [i, id] of played.entries()) {
      const daysAgo = (played.length - i) * 4;
      await ds.query(
        `UPDATE matches SET scheduled_at = now() - make_interval(days => $2), started_at = now() - make_interval(days => $2) WHERE id = $1`,
        [id, daysAgo],
      );
    }
    console.log(`Played ${played.length} matches.`);
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
