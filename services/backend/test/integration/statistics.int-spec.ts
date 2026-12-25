import { randomUUID } from 'crypto';
import { ScoringService } from '../../src/scoring/scoring.service';
import { API, createTestContext, login, makeSuperAdmin, RAMPUR_TG, resetData, TestContext, TestUser } from './harness';

/** Phase 6 acceptance criteria (PRD Phase 6): history, search, statistics from official records, corrections, links. */
describe('Match history and statistics (integration)', () => {
  let ctx: TestContext;
  let organiser: TestUser;
  let villageId: string;
  let lions: { id: string; players: string[] };
  let tigers: { id: string; players: string[] };
  const done: string[] = [];

  async function team(name: string, prefix: string) {
    const id = (await ctx.http.post(`${API}/teams`).set(organiser.auth).send({ villageId, name }).expect(201)).body.id as string;
    const players: string[] = [];
    for (const suffix of ['Arjun', 'Bhanu']) {
      const p = await ctx.http.post(`${API}/villages/${villageId}/players`).set(organiser.auth).send({ displayName: `${prefix} ${suffix}`, confirmNotDuplicate: true }).expect(201);
      await ctx.http.post(`${API}/teams/${id}/players`).set(organiser.auth).send({ playerId: p.body.id }).expect(201);
      players.push(p.body.id);
    }
    return { id, players };
  }

  /** 1 over, 2 a side (one wicket ends an innings). Lions bat first; the organiser scores both sides. */
  async function startedMatch(opts: Record<string, unknown> = {}) {
    const res = await ctx.http
      .post(`${API}/matches`)
      .set(organiser.auth)
      .send({ teamAId: lions.id, teamBId: tigers.id, scheduledAt: new Date(Date.now() + 3_600_000).toISOString(), venue: 'Tank bund ground', overs: 1, playersPerSide: 2, ...opts })
      .expect(201);
    const id = res.body.id as string;
    for (const [side, t] of [['A', lions], ['B', tigers]] as const) {
      await ctx.http.post(`${API}/matches/${id}/playing-xi`).set(organiser.auth).send({ side, playing: t.players, captainPlayerId: t.players[0], wicketKeeperPlayerId: t.players[1] }).expect(200);
      await ctx.http.post(`${API}/matches/${id}/scorers`).set(organiser.auth).send({ side, userId: organiser.id }).expect(200);
    }
    await ctx.http.post(`${API}/matches/${id}/toss`).set(organiser.auth).send({ wonBy: 'A', decision: 'BAT' }).expect(200);
    await ctx.http.post(`${API}/matches/${id}/start`).set(organiser.auth).expect(200);
    return id;
  }

  const score = async (id: string) => (await ctx.http.get(`${API}/matches/${id}/score`).set(organiser.auth).expect(200)).body;

  /** One ball: openers are the XI in order, the bowler the first of the other XI. A wicket is a catch by the keeper. */
  async function ball(id: string, runsBat: number | 'W') {
    const s = await score(id);
    const batting = s.live.battingSide === 'A' ? lions : tigers;
    const bowling = s.live.battingSide === 'A' ? tigers : lions;
    const striker = s.live.striker?.playerId ?? batting.players[0];
    return ctx.http
      .post(`${API}/matches/${id}/innings/${s.live.inningsId}/balls`)
      .set(organiser.auth)
      .send({
        clientEventId: randomUUID(),
        expectedSeq: s.live.lastSeq,
        strikerId: striker,
        nonStrikerId: s.live.nonStriker?.playerId ?? batting.players[1],
        bowlerId: bowling.players[0],
        runsBat: runsBat === 'W' ? 0 : runsBat,
        extraType: 'NONE',
        extraRuns: 0,
        ...(runsBat === 'W' ? { wicket: { kind: 'CAUGHT', dismissedPlayerId: striker, fielderId: bowling.players[1] } } : {}),
      })
      .expect(200);
  }

  const stats = async (playerId: string, query = '') => (await ctx.http.get(`${API}/players/${playerId}/stats${query}`).expect(200)).body;
  const board = async (query: string) => (await ctx.http.get(`${API}/leaderboards?${query}`).expect(200)).body;

  beforeAll(async () => {
    ctx = await createTestContext();
    await resetData(ctx.ds);
    organiser = await login(ctx, { name: 'Ravi Kumar' });
    villageId = (await ctx.http.post(`${API}/villages`).set(organiser.auth).send(RAMPUR_TG).expect(201)).body.village.id;
    lions = await team('Rampur Lions', 'Lion');
    tigers = await team('Rampur Tigers', 'Tiger');
  });
  afterAll(() => ctx.close());

  it('calculates player statistics from the official ball records of completed matches (AC3)', async () => {
    // Lions 11/1: Lion Arjun 4, 6, 1; Lion Bhanu caught by the Tigers keeper. Tigers chase 12 with two sixes.
    const id = await startedMatch({ title: 'Boxing Day Derby' });
    for (const r of [4, 6, 1, 'W'] as const) await ball(id, r);
    // Not counted while the match is still going.
    expect((await stats(lions.players[0])).batting.runs).toBe(0);
    for (const r of [6, 6]) await ball(id, r);
    expect((await score(id)).result.summary).toBe('Rampur Tigers won by 1 wicket');
    done.push(id);

    const arjun = await stats(lions.players[0]);
    expect(arjun).toMatchObject({
      player: { displayName: 'Lion Arjun', villageId },
      matches: 1,
      batting: { innings: 1, notOuts: 1, runs: 11, balls: 3, average: null, strikeRate: 366.67, fours: 1, sixes: 1 },
      bowling: { balls: 2, overs: '0.2', runs: 12, wickets: 0, economy: 36 },
      best: { batting: { runs: 11, notOut: true, text: '11*' } },
    });
    expect(arjun.history[0]).toMatchObject({ matchId: id, title: 'Boxing Day Derby', outcome: 'L', runs: 11, notOut: true, opponentName: 'Rampur Tigers' });
    const keeper = await stats(tigers.players[1]);
    expect(keeper.fielding).toEqual({ catches: 1, runOuts: 0, stumpings: 0 });
    const bowler = await stats(tigers.players[0]);
    expect(bowler).toMatchObject({ batting: { runs: 12, notOuts: 1 }, bowling: { wickets: 1, runs: 11, balls: 4 }, best: { bowling: { text: '1/11' } } });
    expect((await stats(lions.players[1])).batting).toMatchObject({ innings: 1, runs: 0, average: 0 });
  });

  it('recalculates statistics after corrections and after an undo that reopens a finished match (AC4)', async () => {
    const id = await startedMatch();
    await ball(id, 6);
    // The 6 was really a 2: corrected, with a reason.
    const s = await score(id);
    const six = s.live.recentBalls[0];
    await ctx.http
      .post(`${API}/matches/${id}/balls/${six.id}/corrections`)
      .set(organiser.auth)
      .send({ reason: 'Only two runs', runsBat: 2 })
      .expect(200);
    await ball(id, 'W');
    for (const r of [1, 4]) await ball(id, r); // Tigers chase 3
    done.push(id);
    expect((await stats(lions.players[0])).batting).toMatchObject({ innings: 2, runs: 13, sixes: 1, fours: 1 });

    // A wrong final ball: undo reopens the match, which no longer counts until it ends again.
    const end = await score(id);
    await ctx.http.post(`${API}/matches/${id}/undo`).set(organiser.auth).send({ expectedSeq: end.live.lastSeq, reason: 'It was a single' }).expect(200);
    expect((await stats(tigers.players[0])).matches).toBe(1);
    await ball(id, 1);
    await ball(id, 1);
    const t = await stats(tigers.players[0]);
    expect(t.matches).toBe(2);
    expect(t.batting.runs).toBe(12 + 2); // singles rotate the strike: one run each for the openers
  });

  it('leaderboards rank players, apply filters and publish rate-based rankings only for qualified players', async () => {
    const runs = await board('category=runs');
    expect(runs.items.map((i: { displayName: string; value: number }) => [i.displayName, i.value])).toEqual([
      ['Tiger Arjun', 14],
      ['Lion Arjun', 13],
      ['Tiger Bhanu', 1],
    ]);
    expect(runs.items[0]).toMatchObject({ rank: 1, villageId, matches: 2 });
    expect((await board('category=wickets')).items[0]).toMatchObject({ displayName: 'Tiger Arjun', value: 2 });
    expect((await board('category=sixes')).items.map((i: { displayName: string }) => i.displayName)).toEqual(['Tiger Arjun', 'Lion Arjun']);
    // Nobody has faced 30 balls or bowled 5 overs yet.
    const sr = await board('category=strikeRate');
    expect(sr).toMatchObject({ qualification: 'At least 30 balls faced', items: [] });
    expect((await board('category=economy')).items).toEqual([]);
    // Filters.
    expect((await board(`category=runs&teamId=${lions.id}`)).items.map((i: { displayName: string }) => i.displayName)).toEqual(['Lion Arjun']);
    expect((await board(`category=runs&season=${new Date().getFullYear()}`)).items).toHaveLength(3);
    expect((await board('category=runs&season=2001')).items).toEqual([]);
    expect((await board('category=runs&to=2001-01-01')).items).toEqual([]);
    await ctx.http.get(`${API}/leaderboards?category=bestHair`).expect(400);
  });

  it('team and village records come from the same official results', async () => {
    const t = (await ctx.http.get(`${API}/teams/${tigers.id}/stats`).expect(200)).body;
    expect(t).toMatchObject({ played: 2, won: 2, lost: 0, tied: 0, noResult: 0, winPercent: 100, form: ['W', 'W'] });
    expect(t.highestTotal).toMatchObject({ runs: 12, wickets: 0, opponent: 'Rampur Lions' });
    expect(t.topBatters[0]).toMatchObject({ displayName: 'Tiger Arjun', value: 14 });
    const l = (await ctx.http.get(`${API}/teams/${lions.id}/stats`).expect(200)).body;
    expect(l).toMatchObject({ played: 2, won: 0, lost: 2, winPercent: 0, form: ['L', 'L'] });
    expect(l.lowestTotal).toMatchObject({ runs: 2, wickets: 1 });

    const v = (await ctx.http.get(`${API}/villages/${villageId}/stats`).expect(200)).body;
    expect(v).toMatchObject({ teams: 2, players: 4, matches: 2, villageMatches: 2, interVillage: { played: 0, won: 0, lost: 0 } });
    expect(v.topBowlers[0]).toMatchObject({ displayName: 'Tiger Arjun' });
  });

  it('live and private matches are not counted; completed matches stay accessible (AC1)', async () => {
    const live = await startedMatch();
    await ball(live, 6);
    const priv = await startedMatch({ visibility: 'PRIVATE' });
    for (const r of [6, 'W', 6, 6] as const) await ball(priv, r);
    expect((await score(priv)).status).toBe('COMPLETED');
    expect((await stats(lions.players[0])).matches).toBe(2);
    expect((await ctx.http.get(`${API}/teams/${tigers.id}/stats`).expect(200)).body.played).toBe(2);

    for (const id of done) {
      expect((await ctx.http.get(`${API}/matches/${id}`).expect(200)).body.status).toBe('COMPLETED');
      const card = (await ctx.http.get(`${API}/matches/${id}/scorecard`).expect(200)).body;
      expect(card.innings).toHaveLength(2);
      expect(card.result.summary).toMatch(/won by/);
    }
  });

  it('match history can be searched by text, player, team, village, type and date (AC2)', async () => {
    const list = async (q: string) => (await ctx.http.get(`${API}/matches?${q}`).expect(200)).body;
    const results = await list('when=RESULTS');
    expect(results.total).toBe(2); // the private match is not listed publicly
    expect((await list('q=boxing day')).items.map((m: { id: string }) => m.id)).toEqual([done[0]]);
    expect((await list('q=tank bund&when=RESULTS')).total).toBe(2);
    expect((await list('q=Rampur Tig&when=RESULTS')).total).toBe(2);
    expect((await list('q=100%25')).total).toBe(0); // % is matched literally
    expect((await list(`playerId=${lions.players[0]}&when=RESULTS`)).total).toBe(2);
    expect((await list(`playerId=${randomUUID()}`)).total).toBe(0);
    expect((await list(`teamId=${lions.id}&villageId=${villageId}&matchType=SAME_VILLAGE&when=RESULTS`)).total).toBe(2);
    expect((await list('matchType=INTER_VILLAGE')).total).toBe(0);
    const today = new Date().toISOString().slice(0, 10);
    expect((await list(`from=${today}&when=RESULTS`)).total).toBe(2);
    expect((await list('to=2001-01-01')).total).toBe(0);
  });

  it('history stays linked after a player leaves the team and the team is renamed (AC5)', async () => {
    await ctx.http.delete(`${API}/teams/${lions.id}/players/${lions.players[0]}`).set(organiser.auth).expect(200);
    await ctx.http.patch(`${API}/teams/${lions.id}`).set(organiser.auth).send({ name: 'Rampur Super Lions' }).expect(200);
    const arjun = await stats(lions.players[0]);
    expect(arjun.batting.runs).toBe(13);
    expect(arjun.history.map((m: { teamName: string }) => m.teamName)).toEqual(['Rampur Lions', 'Rampur Lions']); // as they played
    expect((await board(`category=runs&teamId=${lions.id}`)).items[0]).toMatchObject({ displayName: 'Lion Arjun', value: 13 });
    await ctx.http.get(`${API}/players/${randomUUID()}/stats`).expect(404);
  });

  describe('platform admin deletes players and matches', () => {
    let admin: TestUser;
    beforeAll(async () => {
      admin = await login(ctx, { name: 'Platform Admin' });
      await makeSuperAdmin(ctx, admin.id);
    });

    it('only a platform admin can delete, with a reason', async () => {
      await ctx.http.delete(`${API}/admin/matches/${done[0]}`).set(organiser.auth).send({ reason: 'not mine' }).expect(403);
      await ctx.http.delete(`${API}/admin/players/${tigers.players[0]}`).set(organiser.auth).send({ reason: 'not mine' }).expect(403);
      await ctx.http.delete(`${API}/admin/matches/${done[0]}`).set(admin.auth).send({}).expect(400);
      await ctx.http.delete(`${API}/admin/matches/${randomUUID()}`).set(admin.auth).send({ reason: 'test data' }).expect(404);
    });

    it('removes a player who never played outright', async () => {
      const spare = await ctx.http.post(`${API}/villages/${villageId}/players`).set(organiser.auth).send({ displayName: 'Spare Sravan', confirmNotDuplicate: true }).expect(201);
      await ctx.http.post(`${API}/teams/${tigers.id}/players`).set(organiser.auth).send({ playerId: spare.body.id }).expect(201);
      const res = await ctx.http.delete(`${API}/admin/players/${spare.body.id}`).set(admin.auth).send({ reason: 'Test entry' }).expect(200);
      expect(res.body).toEqual({ deleted: true, keptForScorecards: false });
      expect((await ctx.ds.query(`SELECT count(*)::int n FROM players WHERE id = $1`, [spare.body.id]))[0].n).toBe(0);
      await ctx.http.get(`${API}/players/${spare.body.id}`).expect(404);
    });

    it('keeps a player who played as "Deleted player" on scorecards, without statistics or a profile', async () => {
      const bowler = tigers.players[0];
      const res = await ctx.http.delete(`${API}/admin/players/${bowler}`).set(admin.auth).send({ reason: 'Asked to be removed' }).expect(200);
      expect(res.body.keptForScorecards).toBe(true);
      await ctx.http.get(`${API}/players/${bowler}`).expect(404);
      await ctx.http.get(`${API}/players/${bowler}/stats`).expect(404);
      await ctx.http.delete(`${API}/admin/players/${bowler}`).set(admin.auth).send({ reason: 'again' }).expect(404);
      expect((await ctx.ds.query(`SELECT count(*)::int n FROM player_match_stats WHERE player_id = $1`, [bowler]))[0].n).toBe(0);
      expect(JSON.stringify((await ctx.http.get(`${API}/matches/${done[0]}/scorecard`).expect(200)).body)).toContain('Deleted player');
      const team = (await ctx.http.get(`${API}/teams/${tigers.id}`).expect(200)).body;
      expect(JSON.stringify(team)).not.toContain(bowler);
      const wickets = (await board('category=wickets')).items.map((i: { playerId: string }) => i.playerId);
      expect(wickets).not.toContain(bowler);
      // A later statistics rebuild must not bring them back.
      await ctx.app.get(ScoringService).rebuildStats(done[0]);
      expect((await ctx.ds.query(`SELECT count(*)::int n FROM player_match_stats WHERE player_id = $1`, [bowler]))[0].n).toBe(0);
    });

    it('deletes a completed match with its balls, result and statistics', async () => {
      const before = (await stats(lions.players[0])).matches;
      await ctx.http.delete(`${API}/admin/matches/${done[0]}`).set(admin.auth).send({ reason: 'Practice game' }).expect(204);
      await ctx.http.get(`${API}/matches/${done[0]}`).expect(404);
      for (const t of ['ball_events', 'innings', 'match_results', 'player_match_stats', 'match_teams', 'match_squads']) {
        expect((await ctx.ds.query(`SELECT count(*)::int n FROM ${t} WHERE match_id = $1`, [done[0]]))[0].n).toBe(0);
      }
      expect((await stats(lions.players[0])).matches).toBe(before - 1);
      const audit = await ctx.ds.query(`SELECT action FROM audit_logs WHERE action IN ('MATCH_DELETED', 'PLAYER_DELETED')`);
      expect(audit.map((a: { action: string }) => a.action).sort()).toEqual(['MATCH_DELETED', 'PLAYER_DELETED', 'PLAYER_DELETED']);
    });
  });
});
