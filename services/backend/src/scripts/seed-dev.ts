/**
 * Sample data for local development: users, villages, members, pending requests and admins (Phase 1),
 * plus village players and teams with squads and captains (Phase 2), and sample matches (Phase 3).
 *
 *   npm run seed:dev -w services/backend
 *
 * Everything goes through the real services (validation, duplicate detection, audit log), exactly as if
 * the sample users had used the app. Sample users have phone numbers +91 90000 001xx; log in as any of
 * them with the dev OTP shown on the login screen. Each part runs once: running it again only adds parts
 * that are missing (e.g. players and teams on a database seeded before Phase 2). Refuses production.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { loadConfig } from '../config/app-config';
import { User } from '../entities/user.entities';
import { districtKey, mandalKey } from '../villages/identity/village-identity';
import { PlayerRole } from '../entities/team.entities';
import { Match } from '../entities/match.entities';
import { MatchSetupService } from '../matches/match-setup.service';
import { MatchesService } from '../matches/matches.service';
import { PlayersService } from '../players/players.service';
import { ScoringService } from '../scoring/scoring.service';
import { randomUUID } from 'crypto';
import { TeamsService } from '../teams/teams.service';
import { AccessRequestsService } from '../villages/access-requests.service';
import { MembershipService } from '../villages/membership.service';
import { VillagesService } from '../villages/villages.service';

const NAMES = [
  'Ravi Kumar', 'Suresh Reddy', 'Venkatesh Goud', 'Srinivas Rao', 'Mahesh Yadav', 'Ramesh Naidu',
  'Anil Kumar', 'Prasad Varma', 'Kiran Chowdary', 'Naresh Babu', 'Rajesh Patel', 'Sai Teja',
  'Harish Reddy', 'Praveen Kumar', 'Vamshi Krishna', 'Lokesh Naidu', 'Madhu Babu', 'Shiva Prasad',
  'Ganesh Rao', 'Arjun Reddy', 'Bharath Kumar', 'Chandu Yadav', 'Dinesh Goud', 'Eshwar Rao',
];
const phoneOf = (i: number) => `+9190000001${String(i).padStart(2, '0')}`;

/** owner/admin/members/pending are indexes into NAMES. */
const VILLAGES = [
  { name: 'Kothapalli', state: 'TG', district: 'Nalgonda', mandal: 'Nakrekal', gp: 'Kothapalli', pin: '508211', lat: 17.16, lng: 79.43, owner: 0, admin: 1, members: [2, 3, 4, 5], pending: [6, 7], about: 'Sunday tennis-ball league since 2015. Ground behind the ZP High School.' },
  { name: 'Mallepalle', state: 'TG', district: 'Nalgonda', mandal: 'Miryalaguda', gp: 'Mallepalle', pin: '508207', lat: 16.87, lng: 79.56, owner: 8, admin: 9, members: [10, 11], pending: [12], about: 'Two teams, practice every evening at the tank bund ground.' },
  { name: 'Ramannapet', state: 'TG', district: 'Yadadri Bhuvanagiri', mandal: 'Ramannapet', gp: 'Ramannapet', pin: '508113', lat: 17.29, lng: 79.09, owner: 13, admin: null, members: [14, 15, 16], pending: [], about: null },
  { name: 'Kodad', state: 'TG', district: 'Suryapet', mandal: 'Kodad', gp: null, pin: '508206', lat: 16.998, lng: 79.966, owner: 17, admin: null, members: [18], pending: [19, 20], about: 'Hosts the Sankranti cup every January.' },
  { name: 'Parkal', state: 'TG', district: 'Hanumakonda', mandal: 'Parkal', gp: 'Parkal', pin: '506164', lat: 18.2, lng: 79.7, owner: 21, admin: 22, members: [23], pending: [], about: null },
  { name: 'Kollipara', state: 'AP', district: 'Guntur', mandal: 'Kollipara', gp: 'Kollipara', pin: '522304', lat: 16.28, lng: 80.75, owner: 1, admin: null, members: [3, 5], pending: [0], about: 'Leather-ball cricket on the river-bank ground.' },
  { name: 'Peddapuram', state: 'AP', district: 'Kakinada', mandal: 'Peddapuram', gp: null, pin: '533437', lat: 17.08, lng: 82.14, owner: 4, admin: null, members: [], pending: [9], about: null },
  { name: 'Mantapampalle', state: 'AP', district: 'Y.S.R. Kadapa', mandal: 'Vontimitta', gp: 'Mantapampalle', pin: '516213', lat: 14.4, lng: 79.01, owner: 10, admin: null, members: [11, 12], pending: [], about: null },
];

async function main() {
  const config = loadConfig();
  if (config.nodeEnv === 'production') throw new Error('seed:dev must not run in production');
  const app = await NestFactory.createApplicationContext(AppModule.forRoot(config), { logger: ['error'] });
  try {
    const ds = app.get<DataSource>(getDataSourceToken());
    const villages = app.get(VillagesService);
    const membership = app.get(MembershipService);
    const access = app.get(AccessRequestsService);
    const meta: RequestMeta = { ip: null, userAgent: 'seed-dev' };

    if (!(await ds.getRepository(User).existsBy({ phoneE164: phoneOf(0) }))) {
      await seedVillages(app, ds, meta);
    } else {
      console.log('Sample villages are already present.');
    }
    const users = await Promise.all(NAMES.map((_, i) => ds.getRepository(User).findOneByOrFail({ phoneE164: phoneOf(i) })));
    if (await ds.query(`SELECT 1 FROM players WHERE user_id = $1`, [users[0].id]).then((r: unknown[]) => r.length > 0)) {
      console.log('Sample players and teams are already present.');
    } else {
      await seedPlayersAndTeams(app, ds, users, meta);
    }
    if (await ds.getRepository(Match).existsBy({ organizerUserId: users[0].id })) {
      console.log('Sample matches are already present.');
    } else {
      await seedMatches(app, ds, users, meta);
    }
    const [derby] = await ds.query(`SELECT id FROM matches WHERE title = 'Kothapalli Sunday Derby' AND status = 'LIVE'`);
    if (derby && !(await ds.query(`SELECT 1 FROM ball_events WHERE match_id = $1 LIMIT 1`, [derby.id])).length) {
      await seedScoring(app, users, derby.id, meta);
    }
  } finally {
    await app.close();
  }
}

type App = Awaited<ReturnType<typeof NestFactory.createApplicationContext>>;

async function seedVillages(app: App, ds: DataSource, meta: RequestMeta) {
  {
    const villages = app.get(VillagesService);
    const membership = app.get(MembershipService);
    const access = app.get(AccessRequestsService);
    const users = await ds.getRepository(User).save(NAMES.map((fullName, i) => ({ phoneE164: phoneOf(i), fullName, status: 'ACTIVE' as const })));
    const as = (i: number): AuthContext => ({ user: users[i], sessionId: 'seed-dev', permissions: [] });

    const lgd = async (state: string, district: string, mandal: string) => {
      const [row] = await ds.query(
        `SELECT d.code AS district_code, s.code AS mandal_code FROM lgd_districts d JOIN lgd_subdistricts s ON s.district_code = d.code
          WHERE d.state_code = $1 AND d.name_key = $2 AND s.name_key = $3`,
        [state, districtKey(district), mandalKey(mandal)],
      );
      if (!row) throw new Error(`No LGD mandal ${mandal}, ${district}, ${state}`);
      return { stateCode: state, districtCode: row.district_code as number, mandalCode: row.mandal_code as number };
    };

    const ids: Record<string, string> = {};
    for (const v of VILLAGES) {
      const { village } = await villages.register(
        as(v.owner),
        { name: v.name, ...(await lgd(v.state, v.district, v.mandal)), gramPanchayat: v.gp, pinCode: v.pin, latitude: v.lat, longitude: v.lng, description: v.about },
        meta,
      );
      ids[v.name] = village.id;
      for (const m of [...v.members, ...(v.admin !== null ? [v.admin] : [])]) {
        const request = await membership.join(village.id, as(m), undefined, meta);
        await membership.decide(village.id, request.membershipId, 'APPROVE', 'Plays for the village team', as(v.owner), meta);
      }
      if (v.admin !== null) await membership.addAdmin(village.id, users[v.admin].id, as(v.owner), meta);
      for (const p of v.pending) await membership.join(village.id, as(p), 'I play every Sunday, please add me', meta);
      console.log(`  ${v.name} (${v.mandal}, ${v.district}, ${v.state})`);
    }

    // A similar spelling in the same mandal, confirmed by its creator: goes to the Platform Admin review queue.
    await villages.register(
      as(5),
      { name: 'Kotapalli', ...(await lgd('TG', 'Nalgonda', 'Nakrekal')), confirmNotDuplicate: true },
      meta,
    );
    console.log('  Kotapalli (possible duplicate of Kothapalli, awaiting platform review)');

    // Requests for village admins and the platform team to decide.
    await access.create(ids.Mallepalle, as(12), 'ADMIN_ACCESS', 'I organise the under-19 team and keep the score books.', meta);
    await access.create(ids.Ramannapet, as(16), 'OWNERSHIP_DISPUTE', 'I registered our club with the district association; the current owner left the village.', meta);

    // Give villages registered by real accounts something to approve.
    const others: Array<{ id: string; name: string }> = await ds.query(
      `SELECT v.id, v.name FROM villages v WHERE v.status = 'ACTIVE' AND NOT (v.created_by_user_id = ANY($1))`,
      [users.map((u) => u.id)],
    );
    for (const v of others) {
      for (const p of [19, 20, 23]) await membership.join(v.id, as(p), 'Would like to join the village team', meta);
      console.log(`  3 membership requests for your village ${v.name}`);
    }

    console.log(`Seeded ${users.length} users and ${VILLAGES.length + 1} villages. Sample logins: ${phoneOf(0)} (${NAMES[0]}) ... ${phoneOf(NAMES.length - 1)}`);
  }
}

/** Players who are not on the platform themselves, added to the list by the village owner. */
const EXTRA_PLAYERS = ['Raju Goud', 'Bhaskar Reddy', 'Pavan Kalyan', 'Jagadeesh Rao', 'Yadagiri Yadav', 'Mallesh Kumar'];
const ROLES: PlayerRole[] = ['BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKET_KEEPER', 'BATTER', 'BOWLER', 'ALL_ROUNDER'];
const BOWLING = ['RIGHT_ARM_MEDIUM', 'RIGHT_ARM_OFF_SPIN', 'LEFT_ARM_ORTHODOX', 'RIGHT_ARM_FAST', 'RIGHT_ARM_LEG_SPIN'] as const;

/** Team names and owners (indexes into NAMES) per village; the first team gets every player, the second a mix. */
const TEAMS: Record<string, Array<{ name: string; owner: number }>> = {
  Kothapalli: [
    { name: 'Kothapalli Warriors', owner: 0 },
    { name: 'Kothapalli Kings', owner: 2 },
  ],
  Mallepalle: [{ name: 'Mallepalle Strikers', owner: 8 }],
  Ramannapet: [{ name: 'Ramannapet Royals', owner: 13 }],
  Parkal: [{ name: 'Parkal Panthers', owner: 21 }],
  Kollipara: [{ name: 'Kollipara Challengers', owner: 1 }],
  Mantapampalle: [{ name: 'Mantapampalle Mavericks', owner: 10 }],
};

async function seedPlayersAndTeams(app: App, ds: DataSource, users: User[], meta: RequestMeta) {
  const players = app.get(PlayersService);
  const teams = app.get(TeamsService);
  const as = (i: number): AuthContext => ({ user: users[i], sessionId: 'seed-dev', permissions: [] });
  let playerCount = 0;
  let teamCount = 0;
  for (const [n, v] of VILLAGES.entries()) {
    const [village] = await ds.query(`SELECT id FROM villages WHERE name = $1 AND created_by_user_id = $2`, [v.name, users[v.owner].id]);
    if (!village) continue;
    const people = [v.owner, ...(v.admin !== null ? [v.admin] : []), ...v.members];
    const ids: string[] = [];
    for (const [k, i] of people.entries()) {
      const p = await players.create(
        as(i),
        {
          villageId: village.id,
          self: true,
          primaryRole: ROLES[(k + n) % ROLES.length],
          battingStyle: (k + n) % 4 === 1 ? 'LEFT_HAND' : 'RIGHT_HAND',
          bowlingStyle: ROLES[(k + n) % ROLES.length] === 'BATTER' ? null : BOWLING[(k + n) % BOWLING.length],
          jerseyNumber: [7, 10, 18, 45, 99, 3, 11, 23][(k + n) % 8],
        },
        meta,
      );
      ids.push(p.id);
    }
    // Unlinked profiles; similar names elsewhere in the same village are confirmed on purpose.
    for (const [k, name] of EXTRA_PLAYERS.slice(0, 2 + (n % 4)).entries()) {
      const p = await players.create(
        as(v.owner),
        { villageId: village.id, displayName: name, primaryRole: ROLES[(k + 2) % ROLES.length], battingStyle: 'RIGHT_HAND', confirmNotDuplicate: true },
        meta,
      );
      ids.push(p.id);
    }
    playerCount += ids.length;

    for (const [t, spec] of (TEAMS[v.name] ?? []).entries()) {
      if (!people.includes(spec.owner)) continue;
      const team = await teams.create(as(spec.owner), { villageId: village.id, name: spec.name, description: t === 0 ? `The first XI of ${v.name}.` : null }, meta);
      // First team: everyone. Second team: every other player, so several players are in both.
      const squad = t === 0 ? ids : ids.filter((_, k) => k % 2 === 0);
      for (const [k, playerId] of squad.entries()) {
        await teams.addPlayer(team.id, as(spec.owner), { playerId, makeCaptain: k === (t === 0 ? 1 : 0) }, meta);
      }
      teamCount++;
    }
    console.log(`  ${v.name}: ${ids.length} players, ${(TEAMS[v.name] ?? []).length} team(s)`);
  }
  console.log(`Seeded ${playerCount} players and ${teamCount} teams.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * A live village match, a scheduled inter-village match, and an invitation waiting for
 * Ravi Kumar (+91 90000 00100, owner of Kothapalli Warriors) to accept.
 */
async function seedMatches(app: App, ds: DataSource, users: User[], meta: RequestMeta) {
  const matches = app.get(MatchesService);
  const setup = app.get(MatchSetupService);
  const as = (i: number): AuthContext => ({ user: users[i], sessionId: 'seed-dev', permissions: [] });
  const teamId = async (name: string) => {
    const [t] = await ds.query(`SELECT id FROM teams WHERE name = $1`, [name]);
    if (!t) throw new Error(`Team ${name} not found; run the players and teams part first`);
    return t.id as string;
  };
  const squadOf = async (id: string) =>
    (await ds.query(`SELECT player_id FROM team_players WHERE team_id = $1 AND left_at IS NULL ORDER BY joined_at`, [id])).map((r: { player_id: string }) => r.player_id) as string[];
  const day = (d: number, hour = 9) => {
    const t = new Date();
    t.setDate(t.getDate() + d);
    t.setHours(hour, 0, 0, 0);
    return t.toISOString();
  };

  // 1. Same village, set up completely and started: Kothapalli Warriors vs Kothapalli Kings.
  const warriors = await teamId('Kothapalli Warriors');
  const kings = await teamId('Kothapalli Kings');
  const live = await matches.create(
    as(0),
    { teamAId: warriors, teamBId: kings, scheduledAt: new Date(Date.now() + 10 * 60_000).toISOString(), venue: 'ZP High School Ground, Kothapalli', overs: 10, playersPerSide: 4, title: 'Kothapalli Sunday Derby' },
    meta,
  );
  const kingsSquad = await squadOf(kings);
  const warriorsOnly = (await squadOf(warriors)).filter((p) => !kingsSquad.includes(p));
  const xi = async (side: 'A' | 'B', ids: string[]) =>
    setup.setSquad(live.id, as(0), { side, playing: ids.slice(0, 4), captainPlayerId: ids[0], wicketKeeperPlayerId: ids[1] }, meta);
  await xi('A', warriorsOnly);
  await xi('B', kingsSquad);
  await setup.assignScorer(live.id, as(0), 'A', users[0].id, meta);
  await setup.assignScorer(live.id, as(0), 'B', users[2].id, meta);
  await setup.setOfficials(live.id, as(0), { officials: [{ role: 'UMPIRE', displayName: 'Narayana Swamy' }] }, meta);
  await setup.toss(live.id, as(0), { wonBy: 'B', decision: 'BOWL' }, meta);
  await setup.start(live.id, as(0), meta);
  console.log('  Kothapalli Sunday Derby: live');

  // 2. Inter-village, accepted and scheduled: Ramannapet Royals vs Parkal Panthers.
  const royals = await teamId('Ramannapet Royals');
  const panthers = await teamId('Parkal Panthers');
  const scheduled = await matches.create(as(13), { teamAId: royals, teamBId: panthers, scheduledAt: day(5, 8), venue: 'Ramannapet Mini Stadium', overs: 15, playersPerSide: 5 }, meta);
  await matches.respond(scheduled.id, as(21), 'ACCEPT', undefined, meta);
  console.log('  Ramannapet Royals vs Parkal Panthers: scheduled');

  // 3. Inter-village invitation waiting for Kothapalli Warriors (Ravi Kumar) to respond.
  const strikers = await teamId('Mallepalle Strikers');
  await matches.create(
    as(8),
    { teamAId: strikers, teamBId: warriors, scheduledAt: day(8, 15), venue: 'Mallepalle Tank Bund Ground', overs: 12, playersPerSide: 6, title: 'Sankranti Challenge Cup' },
    meta,
  );
  console.log('  Sankranti Challenge Cup: invitation waiting for Kothapalli Warriors');
}

/** Plays the first 2.4 overs of the live derby through the scoring service, as the batting side's scorer. */
async function seedScoring(app: App, users: User[], matchId: string, meta: RequestMeta) {
  const scoring = app.get(ScoringService);
  const scorer: AuthContext = { user: users[0], sessionId: 'seed-dev', permissions: [] };
  // Runs off the bat, or an extra / wicket marker.
  const script: Array<number | 'WD' | 'NB' | 'LB' | 'W'> = [1, 0, 4, 'WD', 2, 0, 6, 1, 'W', 0, 4, 1, 'NB', 3, 0, 1];
  for (const step of script) {
    const s = await scoring.score(matchId, scorer);
    const live = s.live!;
    const yet = (s.scoring?.batting ?? []).filter((b) => b.status === 'YET_TO_BAT').map((b) => b.playerId);
    const striker = live.striker?.playerId ?? yet.shift()!;
    const nonStriker = live.nonStriker?.playerId ?? yet.shift() ?? null;
    const bowler = live.bowlerContinuing && live.bowler ? live.bowler.playerId : s.scoring!.bowlers.find((b) => b.canBowl)!.playerId;
    await scoring.recordDelivery(
      matchId,
      live.inningsId,
      scorer,
      {
        clientEventId: randomUUID(),
        strikerId: striker,
        nonStrikerId: nonStriker,
        bowlerId: bowler,
        runsBat: typeof step === 'number' ? step : step === 'NB' ? 1 : 0,
        extraType: step === 'WD' ? 'WIDE' : step === 'NB' ? 'NO_BALL' : step === 'LB' ? 'LEG_BYE' : 'NONE',
        extraRuns: step === 'LB' ? 1 : 0,
        wicket: step === 'W' ? { kind: 'BOWLED', dismissedPlayerId: striker, fielderId: null } : null,
      },
      meta,
    );
  }
  const s = await scoring.score(matchId, scorer);
  console.log(`  Kothapalli Sunday Derby: ${s.live!.runs}/${s.live!.wickets} after ${s.live!.overs} overs`);
}
