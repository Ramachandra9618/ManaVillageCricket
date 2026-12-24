import { randomUUID } from 'crypto';
import type { AddressInfo } from 'net';
import { io, Socket } from 'socket.io-client';
import { API, createTestContext, login, RAMPUR_TG, resetData, TestContext, TestUser } from './harness';

/** Phase 5 acceptance criteria (PRD Phase 5): live viewing, push updates, reconnection, read-only spectators, sharing. */
describe('Live match viewer (integration)', () => {
  let ctx: TestContext;
  let url: string;
  let organiser: TestUser;
  let member: TestUser;
  let outsider: TestUser;
  let villageId: string;
  const teams: Record<string, { id: string; players: string[] }> = {};
  const sockets: Socket[] = [];

  async function team(name: string, prefix: string) {
    const id = (await ctx.http.post(`${API}/teams`).set(organiser.auth).send({ villageId, name }).expect(201)).body.id as string;
    const players: string[] = [];
    for (const suffix of ['Ajay', 'Bala']) {
      const p = await ctx.http.post(`${API}/villages/${villageId}/players`).set(organiser.auth).send({ displayName: `${prefix} ${suffix}`, confirmNotDuplicate: true }).expect(201);
      await ctx.http.post(`${API}/teams/${id}/players`).set(organiser.auth).send({ playerId: p.body.id }).expect(201);
      players.push(p.body.id);
    }
    return { id, players };
  }

  /** A 1-over, 2-a-side match; the organiser scores both sides. */
  async function startedMatch(visibility: 'PUBLIC' | 'PRIVATE' = 'PUBLIC') {
    const { lions, tigers } = teams;
    const res = await ctx.http
      .post(`${API}/matches`)
      .set(organiser.auth)
      .send({ teamAId: lions.id, teamBId: tigers.id, scheduledAt: new Date(Date.now() + 3_600_000).toISOString(), venue: 'Ground', overs: 1, playersPerSide: 2, visibility })
      .expect(201);
    const id = res.body.id as string;
    for (const [side, t] of [['A', lions], ['B', tigers]] as const) {
      await ctx.http.post(`${API}/matches/${id}/playing-xi`).set(organiser.auth).send({ side, playing: t.players, captainPlayerId: t.players[0], wicketKeeperPlayerId: t.players[1] }).expect(200);
      await ctx.http.post(`${API}/matches/${id}/scorers`).set(organiser.auth).send({ side, userId: organiser.id }).expect(200);
    }
    await ctx.http.post(`${API}/matches/${id}/toss`).set(organiser.auth).send({ wonBy: 'A', decision: 'BAT' }).expect(200);
    await ctx.http.post(`${API}/matches/${id}/start`).set(organiser.auth).expect(200);
    return { id, shareSlug: res.body.shareSlug as string };
  }

  const score = async (id: string, user?: TestUser) => {
    const r = ctx.http.get(`${API}/matches/${id}/score`);
    return (await (user ? r.set(user.auth) : r).expect(200)).body;
  };

  async function ball(id: string, runsBat: number) {
    const s = await score(id, organiser);
    const { lions, tigers } = teams;
    return ctx.http
      .post(`${API}/matches/${id}/innings/${s.live.inningsId}/balls`)
      .set(organiser.auth)
      .send({
        clientEventId: randomUUID(),
        expectedSeq: s.live.lastSeq,
        strikerId: s.live.striker?.playerId ?? lions.players[0],
        nonStrikerId: s.live.nonStriker?.playerId ?? lions.players[1],
        bowlerId: tigers.players[0],
        runsBat,
        extraType: 'NONE',
        extraRuns: 0,
      })
      .expect(200);
  }

  async function ticket(id: string, user?: TestUser, expect = 200) {
    const r = ctx.http.post(`${API}/matches/${id}/live-ticket`);
    return (await (user ? r.set(user.auth) : r).expect(expect)).body;
  }

  async function connect(): Promise<Socket> {
    const s = io(`${url}/live`, { transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(s);
    await new Promise<void>((resolve, reject) => {
      s.once('connect', () => resolve());
      s.once('connect_error', reject);
    });
    return s;
  }

  const join = (s: Socket, t: unknown) => s.timeout(2000).emitWithAck('match:join', { ticket: t }) as Promise<{ ok: boolean; matchId?: string; error?: string }>;

  /** Resolves with the next update, or null after `ms`. */
  const nextUpdate = (s: Socket, ms = 2000) =>
    new Promise<{ matchId: string; reason: string } | null>((resolve) => {
      const timer = setTimeout(() => {
        s.off('match:update', on);
        resolve(null);
      }, ms);
      const on = (u: { matchId: string; reason: string }) => {
        clearTimeout(timer);
        resolve(u);
      };
      s.once('match:update', on);
    });

  beforeAll(async () => {
    ctx = await createTestContext();
    await ctx.app.listen(0);
    url = `http://127.0.0.1:${(ctx.app.getHttpServer().address() as AddressInfo).port}`;
    await resetData(ctx.ds);
    organiser = await login(ctx, { name: 'Ravi Kumar' });
    member = await login(ctx, { name: 'Village Member' });
    outsider = await login(ctx, { name: 'Outside Person' });
    villageId = (await ctx.http.post(`${API}/villages`).set(organiser.auth).send(RAMPUR_TG).expect(201)).body.village.id;
    const m = await ctx.http.post(`${API}/villages/${villageId}/join`).set(member.auth).send({}).expect(201);
    await ctx.http.patch(`${API}/villages/${villageId}/members/${m.body.membershipId}`).set(organiser.auth).send({ action: 'APPROVE' }).expect(200);
    teams.lions = await team('Rampur Lions', 'Lion');
    teams.tigers = await team('Rampur Tigers', 'Tiger');
  });
  afterEach(() => {
    for (const s of sockets.splice(0)) s.disconnect();
  });
  afterAll(() => ctx.close());

  it('pushes every change to spectators, without a refresh (AC1, AC2)', async () => {
    const { id } = await startedMatch();
    const t = await ticket(id); // anonymous spectator
    expect(t).toMatchObject({ matchId: id, ticket: expect.any(String), expiresAt: expect.any(String) });
    const spectator = await connect();
    expect(await join(spectator, t.ticket)).toEqual({ ok: true, matchId: id });

    const pending = nextUpdate(spectator);
    await ball(id, 4);
    expect(await pending).toMatchObject({ matchId: id, reason: 'ball' });
    expect((await score(id)).innings[0]).toMatchObject({ runs: 4 });

    const undone = nextUpdate(spectator);
    const s = await score(id, organiser);
    await ctx.http.post(`${API}/matches/${id}/undo`).set(organiser.auth).send({ expectedSeq: s.live.lastSeq, reason: 'Wrong batter' }).expect(200);
    expect(await undone).toMatchObject({ reason: 'undo' });

    const paused = nextUpdate(spectator);
    await ctx.http.post(`${API}/matches/${id}/status`).set(organiser.auth).send({ action: 'INTERRUPT', reason: 'Rain' }).expect(200);
    expect(await paused).toMatchObject({ reason: 'status' });
    expect((await score(id)).status).toBe('INTERRUPTED');
  });

  it('sends nothing for refused writes, and only to viewers of that match', async () => {
    const a = await startedMatch();
    const b = await startedMatch();
    const spectator = await connect();
    expect((await join(spectator, (await ticket(a.id)).ticket)).ok).toBe(true);

    // A spectator cannot score (AC4): the API refuses, and nothing is broadcast.
    const quiet = nextUpdate(spectator, 800);
    const s = await score(a.id, organiser);
    await ctx.http
      .post(`${API}/matches/${a.id}/innings/${s.live.inningsId}/balls`)
      .set(outsider.auth)
      .send({ clientEventId: randomUUID(), strikerId: teams.lions.players[0], nonStrikerId: teams.lions.players[1], bowlerId: teams.tigers.players[0], runsBat: 6, extraType: 'NONE', extraRuns: 0 })
      .expect(403);
    await ball(b.id, 1); // another match
    expect(await quiet).toBeNull();
  });

  it('refuses forged, expired and malformed tickets', async () => {
    const { id } = await startedMatch();
    const { ticket: good } = await ticket(id);
    const [, exp, sig] = good.split('.');
    const s = await connect();
    for (const bad of [`${randomUUID()}.${exp}.${sig}`, `${id}.${Number(exp) + 3600}.${sig}`, `${id}.1000000000.${sig}`, 'nonsense', null]) {
      expect(await join(s, bad)).toEqual({ ok: false, error: 'INVALID_TICKET' });
    }
    await ctx.http.post(`${API}/matches/${randomUUID()}/live-ticket`).expect(404);
  });

  it('a reconnecting viewer joins again and gets the latest score (AC3)', async () => {
    const { id } = await startedMatch();
    const first = await connect();
    expect((await join(first, (await ticket(id)).ticket)).ok).toBe(true);
    first.disconnect(); // phone loses signal

    await ball(id, 2);
    await ball(id, 3);

    // Back online: a new connection is in no room until it joins again with a fresh ticket.
    const again = await connect();
    expect(await nextUpdate(again, 500)).toBeNull();
    expect((await join(again, (await ticket(id)).ticket)).ok).toBe(true);
    const caughtUp = await score(id);
    expect(caughtUp.innings[0]).toMatchObject({ runs: 5 });
    expect(caughtUp.live.recentBalls.map((b: { label: string }) => b.label)).toEqual(['2', '3']); // each ball once

    const pending = nextUpdate(again);
    await ball(id, 1);
    expect(await pending).toMatchObject({ reason: 'ball' });
  });

  it('private matches: only people who can see the match get a ticket or resolve its share link', async () => {
    const priv = await startedMatch('PRIVATE');
    await ticket(priv.id, undefined, 404);
    await ticket(priv.id, outsider, 404);
    expect((await ticket(priv.id, member)).matchId).toBe(priv.id); // a member of the village
    await ctx.http.get(`${API}/matches/share/${priv.shareSlug}`).expect(404);
    await ctx.http.get(`${API}/matches/share/${priv.shareSlug}`).set(outsider.auth).expect(404);
    expect((await ctx.http.get(`${API}/matches/share/${priv.shareSlug}`).set(member.auth).expect(200)).body).toEqual({ matchId: priv.id });
  });

  it('share links resolve public matches for anyone', async () => {
    const pub = await startedMatch();
    expect(pub.shareSlug).toMatch(/^[A-Za-z0-9_-]{10}$/);
    expect((await ctx.http.get(`${API}/matches/share/${pub.shareSlug}`).expect(200)).body).toEqual({ matchId: pub.id });
    expect((await ctx.http.get(`${API}/matches/${pub.id}`).expect(200)).body.shareSlug).toBe(pub.shareSlug);
    for (const bad of ['zzzzzzzzzz', 'x', '..%2F..', 'a'.repeat(40)]) await ctx.http.get(`${API}/matches/share/${bad}`).expect(404);
  });
});
