import { randomUUID } from 'crypto';
import { API, createTestContext, login, RAMPUR_TG, resetData, TestContext, TestUser } from './harness';

/** Phase 4 acceptance criteria (PRD Phase 4): scoring permission, idempotency, corrections, rules. */
describe('Live scoring (integration)', () => {
  let ctx: TestContext;
  let organiser: TestUser; // village owner, organises the match
  let scorerA: TestUser; // scorer for the Warriors (bat first)
  let scorerB: TestUser; // scorer for the Kings
  let outsider: TestUser;
  let villageId: string;
  let warriors: string[];
  let kings: string[];
  let matchId: string;

  const letters = (n: number) => String(n).padStart(2, '0').replace(/\d/g, (d) => 'abcdefghij'[Number(d)]);

  async function team(name: string, prefix: string, n: number) {
    const t = (await ctx.http.post(`${API}/teams`).set(organiser.auth).send({ villageId, name }).expect(201)).body.id as string;
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const p = await ctx.http.post(`${API}/villages/${villageId}/players`).set(organiser.auth).send({ displayName: `${prefix} ${letters(i)}`, confirmNotDuplicate: true }).expect(201);
      await ctx.http.post(`${API}/teams/${t}/players`).set(organiser.auth).send({ playerId: p.body.id }).expect(201);
      ids.push(p.body.id);
    }
    return { id: t, players: ids };
  }

  /** A same-village match, fully set up and started. Warriors bat first. */
  async function startedMatch(opts: Record<string, unknown> = {}) {
    const res = await ctx.http
      .post(`${API}/matches`)
      .set(organiser.auth)
      .send({ teamAId: teamIds.warriors, teamBId: teamIds.kings, scheduledAt: new Date(Date.now() + 3_600_000).toISOString(), venue: 'Ground', overs: 1, playersPerSide: 3, ...opts })
      .expect(201);
    const id = res.body.id as string;
    for (const [side, ids] of [['A', warriors], ['B', kings]] as const) {
      await ctx.http.post(`${API}/matches/${id}/playing-xi`).set(organiser.auth).send({ side, playing: ids, captainPlayerId: ids[0], wicketKeeperPlayerId: ids[1] }).expect(200);
    }
    await ctx.http.post(`${API}/matches/${id}/scorers`).set(organiser.auth).send({ side: 'A', userId: scorerA.id }).expect(200);
    await ctx.http.post(`${API}/matches/${id}/scorers`).set(organiser.auth).send({ side: 'B', userId: scorerB.id }).expect(200);
    await ctx.http.post(`${API}/matches/${id}/toss`).set(organiser.auth).send({ wonBy: 'B', decision: 'BOWL' }).expect(200);
    await ctx.http.post(`${API}/matches/${id}/start`).set(organiser.auth).expect(200);
    return id;
  }

  const score = async (user?: TestUser, id = matchId) => {
    const r = ctx.http.get(`${API}/matches/${id}/score`);
    return (await (user ? r.set(user.auth) : r).expect(200)).body;
  };

  /** Records a delivery as `user`, picking batters/bowler from the live state like a scoring app would. */
  async function ball(user: TestUser, body: Record<string, unknown> = {}, id = matchId, expect = 200) {
    const s = await score(user, id);
    const live = s.live;
    const yet = (s.scoring?.batting ?? []).filter((b: { status: string }) => b.status === 'YET_TO_BAT' || b.status === 'RETIRED_HURT').map((b: { playerId: string }) => b.playerId);
    const striker = live?.striker?.playerId ?? yet.shift();
    const nonStriker = live?.nonStriker?.playerId ?? yet.shift() ?? null;
    const bowler = live?.bowlerContinuing ? live.bowler.playerId : (s.scoring?.bowlers ?? []).find((b: { canBowl: boolean }) => b.canBowl)?.playerId;
    return ctx.http
      .post(`${API}/matches/${id}/innings/${live.inningsId}/balls`)
      .set(user.auth)
      .send({ clientEventId: randomUUID(), strikerId: striker, nonStrikerId: nonStriker, bowlerId: bowler, runsBat: 0, extraType: 'NONE', extraRuns: 0, ...body })
      .expect(expect);
  }

  const teamIds: Record<string, string> = {};

  beforeAll(async () => {
    ctx = await createTestContext();
    await resetData(ctx.ds);
    organiser = await login(ctx, { name: 'Ravi Kumar' });
    scorerA = await login(ctx, { name: 'Scorer Anand' });
    scorerB = await login(ctx, { name: 'Scorer Bhaskar' });
    outsider = await login(ctx, { name: 'Outside Person' });
    villageId = (await ctx.http.post(`${API}/villages`).set(organiser.auth).send(RAMPUR_TG).expect(201)).body.village.id;
    for (const u of [scorerA, scorerB]) {
      const m = await ctx.http.post(`${API}/villages/${villageId}/join`).set(u.auth).send({}).expect(201);
      await ctx.http.patch(`${API}/villages/${villageId}/members/${m.body.membershipId}`).set(organiser.auth).send({ action: 'APPROVE' }).expect(200);
    }
    const w = await team('Rampur Warriors', 'Warrior', 3);
    const k = await team('Rampur Kings', 'King', 3);
    teamIds.warriors = w.id;
    teamIds.kings = k.id;
    warriors = w.players;
    kings = k.players;
    matchId = await startedMatch();
  });
  afterAll(() => ctx.close());

  it('creates the first innings at the start; only the batting side\'s scorer may score (AC1, AC2)', async () => {
    const s = await score(scorerA);
    expect(s).toMatchObject({ status: 'LIVE', innings: [{ number: 1, battingSide: 'A', status: 'NOT_STARTED' }] });
    expect(s.viewer).toMatchObject({ canScore: true });
    expect(s.live.needs).toMatchObject({ openers: true });
    expect(s.scoring.bowlers.map((b: { playerId: string }) => b.playerId)).toEqual(kings);

    const asB = await score(scorerB);
    expect(asB.viewer.canScore).toBe(false);
    expect(asB.scoring).toBeNull();
    const body = { clientEventId: randomUUID(), strikerId: warriors[0], nonStrikerId: warriors[1], bowlerId: kings[0], runsBat: 1, extraType: 'NONE', extraRuns: 0 };
    for (const user of [scorerB, outsider, organiser]) {
      const r = await ctx.http.post(`${API}/matches/${matchId}/innings/${s.live.inningsId}/balls`).set(user.auth).send(body).expect(403);
      expect(r.body.code).toBe('SCORING_NOT_ALLOWED');
    }
    await ctx.http.post(`${API}/matches/${matchId}/innings/${s.live.inningsId}/balls`).send(body).expect(401);
    // Public viewers see the score but cannot score.
    expect((await score()).viewer).toBeNull();
  });

  it('records a ball exactly once, however often it is sent (AC4)', async () => {
    const s = await score(scorerA);
    const body = { clientEventId: randomUUID(), strikerId: warriors[0], nonStrikerId: warriors[1], bowlerId: kings[0], runsBat: 1, extraType: 'NONE', extraRuns: 0 };
    const url = `${API}/matches/${matchId}/innings/${s.live.inningsId}/balls`;
    const results = await Promise.all([1, 2, 3].map(() => ctx.http.post(url).set(scorerA.auth).send(body)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM ball_events WHERE client_event_id = $1`, [body.clientEventId]);
    expect(n).toBe(1);
    const after = await score(scorerA);
    expect(after.live).toMatchObject({ runs: 1, overs: '0.1', lastSeq: 1 });
    expect(after.live.striker.playerId).toBe(warriors[1]); // they ran one
    // A scorer working from an old screen is stopped.
    const stale = await ctx.http.post(url).set(scorerA.auth).send({ ...body, clientEventId: randomUUID(), expectedSeq: 0 }).expect(409);
    expect(stale.body).toMatchObject({ code: 'STALE_SCORE', details: { lastSeq: 1 } });
  });

  it('validates deliveries against the laws and the match rules', async () => {
    const s = await score(scorerA);
    const url = `${API}/matches/${matchId}/innings/${s.live.inningsId}/balls`;
    const base = { strikerId: warriors[1], nonStrikerId: warriors[0], bowlerId: kings[0], runsBat: 0, extraType: 'NONE', extraRuns: 0 };
    const bad = async (patch: Record<string, unknown>, message: RegExp) => {
      const r = await ctx.http.post(url).set(scorerA.auth).send({ ...base, clientEventId: randomUUID(), ...patch }).expect(400);
      expect(r.body.code).toBe('INVALID_DELIVERY');
      expect(r.body.message).toMatch(message);
    };
    await bad({ bowlerId: kings[1] }, /is bowling this over/);
    await bad({ bowlerId: warriors[2] }, /fielding XI/);
    await bad({ strikerId: warriors[2] }, /still batting/);
    await bad({ extraType: 'WIDE', runsBat: 1 }, /no runs off the bat/);
    await bad({ extraType: 'WIDE', wicket: { kind: 'BOWLED', dismissedPlayerId: warriors[1] } }, /Off a wide/);
    await bad({ wicket: { kind: 'CAUGHT', dismissedPlayerId: warriors[1] } }, /Who took the catch/);
    await bad({ wicket: { kind: 'BOWLED', dismissedPlayerId: warriors[0] } }, /Only the striker/);
    await bad({ runsBat: 2, wicket: { kind: 'LBW', dismissedPlayerId: warriors[1] } }, /No runs/);
  });

  it('applies the match rules to wides and no-balls, and the free hit', async () => {
    await ball(scorerA, { extraType: 'WIDE' }); // 1 penalty run, re-bowled
    await ball(scorerA, { extraType: 'NO_BALL', runsBat: 4 }); // 1 + 4, re-bowled, next is a free hit
    const s = await score(scorerA);
    expect(s.live).toMatchObject({ runs: 7, overs: '0.1', freeHitNext: true });
    // A batter cannot be bowled off a free hit.
    const r = await ball(scorerA, { wicket: { kind: 'BOWLED', dismissedPlayerId: s.live.striker.playerId } }, matchId, 400);
    expect(r.body.message).toMatch(/free hit/);
    const [{ penalty }] = await ctx.ds.query(`SELECT sum(penalty_runs)::int AS penalty FROM ball_events WHERE match_id = $1`, [matchId]);
    expect(penalty).toBe(2);
  });

  it('corrects a ball with a reason, keeps the original, and recalculates (AC5)', async () => {
    const before = await score(scorerA);
    const noBall = (await ctx.ds.query(`SELECT id FROM ball_events WHERE match_id = $1 AND extra_type = 'NO_BALL' AND status = 'ACTIVE'`, [matchId]))[0].id;
    await ctx.http.post(`${API}/matches/${matchId}/balls/${noBall}/corrections`).set(scorerA.auth).send({ runsBat: 6 }).expect(400); // reason required
    await ctx.http.post(`${API}/matches/${matchId}/balls/${noBall}/corrections`).set(scorerA.auth).send({ reason: 'Was legal', extraType: 'NONE' }).expect(400); // legality cannot change
    await ctx.http.post(`${API}/matches/${matchId}/balls/${noBall}/corrections`).set(scorerB.auth).send({ reason: 'Six, not four', runsBat: 6 }).expect(403);
    const fixed = await ctx.http.post(`${API}/matches/${matchId}/balls/${noBall}/corrections`).set(scorerA.auth).send({ reason: 'Six, not four', runsBat: 6 }).expect(200);
    expect(fixed.body.live.runs).toBe(before.live.runs + 2);

    const rows = await ctx.ds.query(`SELECT status, runs_bat FROM ball_events WHERE match_id = $1 AND extra_type = 'NO_BALL' ORDER BY created_at`, [matchId]);
    expect(rows).toEqual([{ status: 'SUPERSEDED', runs_bat: 4 }, { status: 'ACTIVE', runs_bat: 6 }]);
    const card = await ctx.http.get(`${API}/matches/${matchId}/scorecard`).expect(200);
    expect(card.body.innings[0].corrections).toEqual([expect.objectContaining({ action: 'CORRECT', reason: 'Six, not four', by: 'Scorer Anand' })]);
    expect(card.body.innings[0].balls.find((b: { label: string }) => b.label === 'Nb+6').corrected).toBe(true);
    const [audit] = await ctx.ds.query(`SELECT metadata FROM audit_logs WHERE action = 'SCORE_CORRECTED' AND entity_id = $1`, [matchId]);
    expect(audit.metadata).toMatchObject({ from: { runsBat: 4 }, to: { runsBat: 6 }, reason: 'Six, not four' });
    // History cannot be rewritten in the database either.
    await expect(ctx.ds.query(`UPDATE ball_events SET runs_bat = 0 WHERE id = $1`, [noBall])).rejects.toThrow(/cannot be changed/);
    await expect(ctx.ds.query(`DELETE FROM ball_events WHERE id = $1`, [noBall])).rejects.toThrow(/append-only/);
  });

  it('undoes the latest ball (kept in the history as UNDONE)', async () => {
    const s = await score(scorerA);
    await ball(scorerA, { runsBat: 2 });
    const after = await score(scorerA);
    expect(after.live.runs).toBe(s.live.runs + 2);
    await ctx.http.post(`${API}/matches/${matchId}/undo`).set(scorerA.auth).send({ expectedSeq: s.live.lastSeq }).expect(409); // stale
    await ctx.http.post(`${API}/matches/${matchId}/undo`).set(outsider.auth).send({ expectedSeq: after.live.lastSeq }).expect(403);
    const undone = await ctx.http.post(`${API}/matches/${matchId}/undo`).set(scorerA.auth).send({ expectedSeq: after.live.lastSeq, reason: 'Wrong button' }).expect(200);
    expect(undone.body.live).toMatchObject({ runs: s.live.runs, lastSeq: s.live.lastSeq });
    const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM ball_events WHERE match_id = $1 AND status = 'UNDONE'`, [matchId]);
    expect(n).toBe(1);
  });

  it('blocks scoring while play is interrupted', async () => {
    await ctx.http.post(`${API}/matches/${matchId}/status`).set(organiser.auth).send({ action: 'INTERRUPT', reason: 'Rain' }).expect(200);
    const r = await ball(scorerA, { runsBat: 1 }, matchId, 409);
    expect(r.body.message).toMatch(/interrupted/);
    await ctx.http.post(`${API}/matches/${matchId}/status`).set(organiser.auth).send({ action: 'RESUME' }).expect(200);
  });

  it('ends the first innings after the overs, sets the target, and hands scoring to the other scorer (AC3)', async () => {
    let s = await score(scorerA);
    while (s.innings[0].status !== 'COMPLETED') {
      await ball(scorerA, { runsBat: 1 });
      s = await score(scorerA);
    }
    expect(s).toMatchObject({ status: 'INNINGS_BREAK', innings: [{ status: 'COMPLETED', endReason: 'OVERS_COMPLETE', overs: '1.0' }, { number: 2, battingSide: 'B', status: 'NOT_STARTED' }] });
    const target = s.innings[0].runs + 1;
    expect(s.innings[1].target).toBe(target);
    expect(s.viewer.canScore).toBe(false); // the Warriors' scorer is now read-only
    const asB = await score(scorerB);
    expect(asB.viewer.canScore).toBe(true);
    expect(asB.live).toMatchObject({ number: 2, target, runsNeeded: target, ballsRemaining: 6 });
    const n = (await ctx.http.get(`${API}/notifications`).set(organiser.auth).expect(200)).body.items.map((x: { type: string }) => x.type);
    expect(n).toContain('MATCH_INNINGS_BREAK');
    // Scoring the second innings puts the match back to live; the Warriors scorer is refused.
    const refused = await ctx.http
      .post(`${API}/matches/${matchId}/innings/${asB.live.inningsId}/balls`)
      .set(scorerA.auth)
      .send({ clientEventId: randomUUID(), strikerId: kings[0], nonStrikerId: kings[1], bowlerId: warriors[0], runsBat: 1, extraType: 'NONE', extraRuns: 0 })
      .expect(403);
    expect(refused.body.code).toBe('SCORING_NOT_ALLOWED');
    await ball(scorerB, { runsBat: 1 });
    expect((await score(scorerB)).status).toBe('LIVE');
  });

  it('finishes with the result when the target is reached; an undo re-opens it', async () => {
    let s = await score(scorerB);
    while (s.status !== 'COMPLETED') {
      await ball(scorerB, { runsBat: 6 });
      s = await score(scorerB);
    }
    expect(s.result).toMatchObject({ resultType: 'WIN', winnerSide: 'B', marginType: 'WICKETS', margin: 2, summary: 'Rampur Kings won by 2 wickets' });
    expect(s.innings[1]).toMatchObject({ status: 'COMPLETED', endReason: 'TARGET_REACHED' });
    const n = (await ctx.http.get(`${API}/notifications`).set(organiser.auth).expect(200)).body.items[0];
    expect(n).toMatchObject({ type: 'MATCH_RESULT', title: expect.stringContaining('Rampur Kings won by 2 wickets') });
    // The winning hit was a mistake: undo re-opens the chase and removes the result.
    const undone = await ctx.http.post(`${API}/matches/${matchId}/undo`).set(scorerB.auth).send({ expectedSeq: s.innings[1] && (await score(scorerB)).live.lastSeq }).expect(200);
    expect(undone.body).toMatchObject({ status: 'LIVE', result: null });
    await ball(scorerB, { runsBat: 6 });
    expect((await score(scorerB)).status).toBe('COMPLETED');
  });

  it('builds the full scorecard from the ball events', async () => {
    const card = (await ctx.http.get(`${API}/matches/${matchId}/scorecard`).expect(200)).body;
    expect(card.result.summary).toBe('Rampur Kings won by 2 wickets');
    const first = card.innings[0];
    expect(first.batting.length).toBeGreaterThanOrEqual(2);
    expect(first.bowling[0]).toMatchObject({ playerId: kings[0], overs: '1.0' });
    expect(first.extras).toMatchObject({ wides: 1, noBalls: 1 });
    const totalBat = first.batting.reduce((a: number, b: { runs: number }) => a + b.runs, 0);
    expect(totalBat + first.extras.total).toBe(first.runs);
    expect(card.innings[1].didNotBat.length + card.innings[1].batting.length).toBe(3);
  });

  it('handles wickets, all out, retirements and an organiser closing the innings', async () => {
    const m2 = await startedMatch({ title: 'Second match' });
    // Retired hurt: not a wicket; the batter can come back.
    let s = await score(scorerA, m2);
    await ball(scorerA, { runsBat: 0 }, m2);
    s = await score(scorerA, m2);
    const hurt = s.live.nonStriker.playerId;
    await ctx.http
      .post(`${API}/matches/${m2}/innings/${s.live.inningsId}/retirements`)
      .set(scorerA.auth)
      .send({ clientEventId: randomUUID(), playerId: hurt, kind: 'RETIRED_HURT' })
      .expect(200);
    s = await score(scorerA, m2);
    expect(s.live).toMatchObject({ wickets: 0, needs: { newBatter: true } });
    // Bowled, then caught: 3-a-side is all out after 2 wickets.
    await ball(scorerA, { wicket: { kind: 'BOWLED', dismissedPlayerId: s.live.striker.playerId } }, m2);
    s = await score(scorerA, m2);
    expect(s.live.needs.newBatter).toBe(true);
    await ball(scorerA, { wicket: { kind: 'CAUGHT', dismissedPlayerId: (await score(scorerA, m2)).live.striker?.playerId ?? warriors[2], fielderId: kings[2] } }, m2);
    s = await score(scorerA, m2);
    expect(s.innings[0]).toMatchObject({ status: 'COMPLETED', endReason: 'ALL_OUT', wickets: 2 });
    // The organiser closes the second innings early: no result.
    await ball(scorerB, { runsBat: 0 }, m2); // a dot ball: the target is only 1
    await ctx.http.post(`${API}/matches/${m2}/innings-transition`).set(scorerB.auth).send({ reason: 'Bad light' }).expect(403);
    const closed = await ctx.http.post(`${API}/matches/${m2}/innings-transition`).set(organiser.auth).send({ reason: 'Bad light' }).expect(200);
    expect(closed.body).toMatchObject({ status: 'COMPLETED', result: { resultType: 'NO_RESULT', summary: 'No result (Bad light)' } });
  });

  it('applies local rules: no wide penalty, wides count as balls, no free hit', async () => {
    const m3 = await startedMatch({ title: 'Local rules', rules: { wideRuns: 0, wideIsReball: false, freeHitOnNoBall: false } });
    await ball(scorerA, { extraType: 'WIDE' }, m3);
    await ball(scorerA, { extraType: 'NO_BALL' }, m3);
    const s = await score(scorerA, m3);
    expect(s.live).toMatchObject({ runs: 1, overs: '0.1', freeHitNext: false });
  });
});
