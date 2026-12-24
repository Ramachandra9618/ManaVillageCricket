import { randomUUID } from 'crypto';
import { API, createTestContext, lgd, login, makeSuperAdmin, RAMPUR_TG, resetData, TestContext, TestUser } from './harness';

/** Phase 3 acceptance criteria (PRD Phase 3) and the approved match rules (docs/architecture/MATCHES.md). */
describe('Matches (integration)', () => {
  let ctx: TestContext;
  let rampurAdmin: TestUser; // Rampur village owner, owner of Rampur Kings
  let warriorsOwner: TestUser; // member, owner of Rampur Warriors
  let kingsCaptain: TestUser; // member, captain of Rampur Kings (linked player)
  let plainMember: TestUser; // member, no team role
  let lakshOwner: TestUser; // Lakshmipur owner, owner of Lakshmipur Challengers
  let lakshMember: TestUser; // Lakshmipur member, no team role
  let rampurId: string;
  let lakshId: string;
  const team: Record<string, string> = {};
  const squad: Record<string, string[]> = {};

  const letters = (n: number) => String(n).padStart(2, '0').replace(/\d/g, (d) => 'abcdefghij'[Number(d)]);
  const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

  async function joinApproved(user: TestUser, villageId: string, admin: TestUser) {
    const m = await ctx.http.post(`${API}/villages/${villageId}/join`).set(user.auth).send({}).expect(201);
    await ctx.http.patch(`${API}/villages/${villageId}/members/${m.body.membershipId}`).set(admin.auth).send({ action: 'APPROVE' }).expect(200);
  }
  async function makeTeam(owner: TestUser, villageId: string, name: string, admin: TestUser, players: number, prefix: string) {
    const t = (await ctx.http.post(`${API}/teams`).set(owner.auth).send({ villageId, name }).expect(201)).body.id as string;
    const ids: string[] = [];
    for (let i = 0; i < players; i++) {
      const p = await ctx.http.post(`${API}/villages/${villageId}/players`).set(admin.auth).send({ displayName: `${prefix} ${letters(i)}`, confirmNotDuplicate: true }).expect(201);
      await ctx.http.post(`${API}/teams/${t}/players`).set(admin.auth).send({ playerId: p.body.id }).expect(201);
      ids.push(p.body.id);
    }
    return { id: t, players: ids };
  }

  beforeAll(async () => {
    ctx = await createTestContext();
    await resetData(ctx.ds);
    rampurAdmin = await login(ctx, { name: 'Ravi Kumar' });
    warriorsOwner = await login(ctx, { name: 'Suresh Reddy' });
    kingsCaptain = await login(ctx, { name: 'Kiran Rao' });
    plainMember = await login(ctx, { name: 'Plain Member' });
    lakshOwner = await login(ctx, { name: 'Lakshman Varma' });
    lakshMember = await login(ctx, { name: 'Laksh Member' });
    rampurId = (await ctx.http.post(`${API}/villages`).set(rampurAdmin.auth).send(RAMPUR_TG).expect(201)).body.village.id;
    lakshId = (await ctx.http.post(`${API}/villages`).set(lakshOwner.auth).send({ name: 'Lakshmipur', ...lgd('AP', 'Guntur', 'Tenali') }).expect(201)).body.village.id;
    for (const u of [warriorsOwner, kingsCaptain, plainMember]) await joinApproved(u, rampurId, rampurAdmin);
    await joinApproved(lakshMember, lakshId, lakshOwner);

    const w = await makeTeam(warriorsOwner, rampurId, 'Rampur Warriors', rampurAdmin, 6, 'Warrior');
    const k = await makeTeam(rampurAdmin, rampurId, 'Rampur Kings', rampurAdmin, 6, 'King');
    const c = await makeTeam(lakshOwner, lakshId, 'Lakshmipur Challengers', lakshOwner, 6, 'Challenger');
    team.warriors = w.id;
    team.kings = k.id;
    team.challengers = c.id;
    squad.warriors = w.players;
    squad.kings = k.players;
    squad.challengers = c.players;
    // Kiran captains the Kings through his own player profile.
    const kiran = (await ctx.http.post(`${API}/villages/${rampurId}/players`).set(kingsCaptain.auth).send({ self: true }).expect(201)).body.id;
    await ctx.http.post(`${API}/teams/${team.kings}/players`).set(rampurAdmin.auth).send({ playerId: kiran, makeCaptain: true }).expect(201);
    squad.kings.push(kiran);
  });
  afterAll(() => ctx.close());

  const create = (user: TestUser, body: Record<string, unknown>) => ctx.http.post(`${API}/matches`).set(user.auth).send(body);
  const notificationsOf = async (user: TestUser) => (await ctx.http.get(`${API}/notifications`).set(user.auth).expect(200)).body;
  const base = { scheduledAt: inHours(72), venue: 'ZP High School Ground', overs: 10, playersPerSide: 5 };

  describe('same-village match (AC1): the organiser runs everything', () => {
    let matchId: string;

    it('lets the owner or captain of either team (or a village admin) create it; it is scheduled at once', async () => {
      await create(plainMember, { ...base, teamAId: team.warriors, teamBId: team.kings }).expect(403);
      const res = await create(warriorsOwner, { ...base, teamAId: team.warriors, teamBId: team.kings }).expect(201);
      expect(res.body).toMatchObject({ title: 'Rampur Warriors vs Rampur Kings', matchType: 'SAME_VILLAGE', status: 'SCHEDULED', overs: 10, playersPerSide: 5, maxGuestsPerTeam: 2 });
      expect(res.body.teams.map((t: { invitation: { status: string } }) => t.invitation.status)).toEqual(['ACCEPTED', 'ACCEPTED']);
      expect(res.body.viewer).toMatchObject({ isOrganizer: true, canControl: true, canManageSides: ['A', 'B'] });
      expect(res.body.rules).toMatchObject({ wideRuns: 1, noBallRuns: 1, freeHitOnNoBall: true });
      matchId = res.body.id;
      // The Kings' owner and captain are told.
      const n = await notificationsOf(kingsCaptain);
      expect(n.items[0]).toMatchObject({ type: 'MATCH_SCHEDULED', link: `/matches/${matchId}`, read: false });
      // The Kings' captain may create one too (owner or captain of either team).
      await create(kingsCaptain, { ...base, teamAId: team.kings, teamBId: team.warriors }).expect(201);
    });

    it('validates the setup before the toss (AC5)', async () => {
      const toss = await ctx.http.post(`${API}/matches/${matchId}/toss`).set(warriorsOwner.auth).send({ wonBy: 'A', decision: 'BAT' }).expect(400);
      expect(toss.body.code).toBe('MATCH_NOT_READY');
      expect(toss.body.details.problems.map((p: { code: string }) => p.code)).toEqual(expect.arrayContaining(['SQUAD_INCOMPLETE', 'CAPTAIN_MISSING', 'KEEPER_MISSING']));
    });

    it('lets the organiser pick both squads (with a guest) and tells the other team; validates squads', async () => {
      const url = `${API}/matches/${matchId}/playing-xi`;
      const w = squad.warriors;
      // Too many players, captain outside the XI, a player in both squads.
      await ctx.http.post(url).set(warriorsOwner.auth).send({ side: 'A', playing: w.slice(0, 6) }).expect(400);
      await ctx.http.post(url).set(warriorsOwner.auth).send({ side: 'A', playing: w.slice(0, 5), captainPlayerId: w[5] }).expect(400);
      await ctx.http.post(url).set(plainMember.auth).send({ side: 'A', playing: w.slice(0, 5) }).expect(403);

      const a = await ctx.http.post(url).set(warriorsOwner.auth).send({ side: 'A', playing: w.slice(0, 5), substitutes: [w[5]], captainPlayerId: w[0], wicketKeeperPlayerId: w[1] }).expect(200);
      expect(a.body.teams[0].playing.map((p: { playerId: string }) => p.playerId)).toEqual(w.slice(0, 5));
      expect(a.body.teams[0].playing[0].battingOrder).toBe(1);

      const k = squad.kings;
      expect((await ctx.http.post(url).set(warriorsOwner.auth).send({ side: 'B', playing: [w[0], ...k.slice(0, 4)] }).expect(409)).body.code).toBe('PLAYER_NOT_ELIGIBLE');
      // A guest from Lakshmipur in the Kings XI, picked by the Warriors' owner (the organiser).
      const guest = squad.challengers[0];
      const b = await ctx.http.post(url).set(warriorsOwner.auth).send({ side: 'B', playing: [...k.slice(0, 4), guest], captainPlayerId: k[0], wicketKeeperPlayerId: guest }).expect(200);
      expect(b.body.teams[1].playing.find((p: { playerId: string }) => p.playerId === guest)).toMatchObject({ isGuest: true, guestVillageName: 'Lakshmipur' });
      expect((await notificationsOf(kingsCaptain)).items.map((n: { type: string }) => n.type)).toContain('MATCH_SQUAD_SET');

      // The Kings' captain may still correct his own side before the toss, but not the Warriors'.
      await ctx.http.post(url).set(kingsCaptain.auth).send({ side: 'B', playing: k.slice(0, 5), captainPlayerId: k[6], wicketKeeperPlayerId: k[1] }).expect(400); // captain not in XI
      await ctx.http.post(url).set(kingsCaptain.auth).send({ side: 'B', playing: [...k.slice(0, 4), k[6]], captainPlayerId: k[6], wicketKeeperPlayerId: k[1] }).expect(200);
      await ctx.http.post(url).set(kingsCaptain.auth).send({ side: 'A', playing: w.slice(0, 5) }).expect(403);
    });

    it('enforces the guest limit', async () => {
      await ctx.http.patch(`${API}/matches/${matchId}`).set(warriorsOwner.auth).send({ maxGuestsPerTeam: 1 }).expect(200);
      const two = [squad.challengers[1], squad.challengers[2]];
      const res = await ctx.http
        .post(`${API}/matches/${matchId}/playing-xi`)
        .set(warriorsOwner.auth)
        .send({ side: 'A', playing: [...squad.warriors.slice(0, 3), ...two], captainPlayerId: squad.warriors[0], wicketKeeperPlayerId: squad.warriors[1] })
        .expect(400);
      expect(res.body.message).toMatch(/At most 1 guest/);
      const eligible = await ctx.http.get(`${API}/matches/${matchId}/eligible-players`).query({ side: 'A', q: 'challenger' }).set(warriorsOwner.auth).expect(200);
      expect(eligible.body.squad).toHaveLength(6);
      expect(eligible.body.guests.length).toBeGreaterThan(0);
      expect(eligible.body.guests.find((g: { playerId: string }) => g.playerId === squad.challengers[0]).inOtherSquad).toBe(false);
    });

    it('allows one scorer per team (AC3); the organiser may score both sides of a village match', async () => {
      const url = `${API}/matches/${matchId}/scorers`;
      await ctx.http.post(url).set(warriorsOwner.auth).send({ side: 'A', userId: randomUUID() }).expect(400); // no such user
      await ctx.http.post(url).set(warriorsOwner.auth).send({ side: 'A', userId: lakshMember.id }).expect(200); // any registered user, e.g. from another village
      await ctx.http.post(url).set(warriorsOwner.auth).send({ side: 'A', userId: plainMember.id }).expect(200);
      await ctx.http.post(url).set(warriorsOwner.auth).send({ side: 'A', userId: warriorsOwner.id }).expect(200); // replaces
      const both = await ctx.http.post(url).set(warriorsOwner.auth).send({ side: 'B', userId: warriorsOwner.id }).expect(200);
      expect(both.body.teams.map((t: { scorer: { userId: string } }) => t.scorer.userId)).toEqual([warriorsOwner.id, warriorsOwner.id]);
      const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM match_scorers s JOIN match_teams t ON t.id = s.match_team_id WHERE t.match_id = $1`, [matchId]);
      expect(n).toBe(2);
      expect(both.body.viewer.scorerForSides).toEqual(['A', 'B']);
      const candidates = await ctx.http.get(`${API}/matches/${matchId}/scorer-candidates`).query({ side: 'A' }).set(warriorsOwner.auth).expect(200);
      expect(candidates.body.map((c: { userId: string }) => c.userId)).toContain(plainMember.id);
      expect(candidates.body).toContainEqual({ userId: plainMember.id, displayName: 'Plain Member', reason: 'MEMBER', label: expect.stringMatching(/^Member of /) });
      expect(candidates.body.find((c: { userId: string }) => c.userId === warriorsOwner.id).reason).toBe('TEAM_OWNER');
      expect(candidates.body.map((c: { userId: string }) => c.userId)).not.toContain(lakshMember.id); // not suggested
      // Anyone else is found by mobile number (never by name across all users).
      const byName = await ctx.http.get(`${API}/matches/${matchId}/scorer-candidates`).query({ side: 'A', q: 'Laksh' }).set(warriorsOwner.auth).expect(200);
      expect(byName.body).toEqual([]);
      const byPhone = await ctx.http.get(`${API}/matches/${matchId}/scorer-candidates`).query({ side: 'A', q: lakshMember.phone }).set(warriorsOwner.auth).expect(200);
      expect(byPhone.body).toEqual([{ userId: lakshMember.id, displayName: 'Laksh Member', reason: 'BY_PHONE', label: 'Found by mobile number' }]);
    });

    it('records umpires without giving them any match permissions', async () => {
      const url = `${API}/matches/${matchId}/officials`;
      await ctx.http.post(url).set(kingsCaptain.auth).send({ officials: [{ role: 'UMPIRE', displayName: 'Umpire One' }] }).expect(403);
      await ctx.http.post(url).set(warriorsOwner.auth).send({ officials: [{ role: 'UMPIRE', displayName: 'A' }, { role: 'UMPIRE', displayName: 'B' }, { role: 'UMPIRE', displayName: 'C' }] }).expect(400);
      const res = await ctx.http.post(url).set(warriorsOwner.auth).send({ officials: [{ role: 'UMPIRE', displayName: 'Narayana Swamy' }, { role: 'UMPIRE', userId: lakshMember.id }] }).expect(200);
      expect(res.body.officials.map((o: { displayName: string }) => o.displayName).sort()).toEqual(['Laksh Member', 'Narayana Swamy']);
      const asUmpire = await ctx.http.get(`${API}/matches/${matchId}`).set(lakshMember.auth).expect(200);
      expect(asUmpire.body.viewer).toMatchObject({ canControl: false, canManageSides: [], scorerForSides: [] });
    });

    it('records the toss (AC4), locks the squads, and starts after a final check (AC5)', async () => {
      const toss = await ctx.http.post(`${API}/matches/${matchId}/toss`).set(warriorsOwner.auth).send({ wonBy: 'B', decision: 'BOWL' }).expect(200);
      expect(toss.body.status).toBe('TOSS_COMPLETED');
      expect(toss.body.toss).toMatchObject({ wonBy: 'B', decision: 'BOWL', battingFirst: 'A' });
      expect((await notificationsOf(kingsCaptain)).items[0].title).toBe('Toss: Rampur Kings won and chose to bowl');

      expect((await ctx.http.post(`${API}/matches/${matchId}/playing-xi`).set(kingsCaptain.auth).send({ side: 'B', playing: squad.kings.slice(0, 5) }).expect(409)).body.code).toBe('MATCH_LOCKED');
      expect((await ctx.http.patch(`${API}/matches/${matchId}`).set(warriorsOwner.auth).send({ overs: 12 }).expect(409)).body.code).toBe('MATCH_LOCKED');

      // The toss can be corrected until the start.
      const fixed = await ctx.http.post(`${API}/matches/${matchId}/toss`).set(warriorsOwner.auth).send({ wonBy: 'B', decision: 'BAT' }).expect(200);
      expect(fixed.body.toss.battingFirst).toBe('B');
      await ctx.http.post(`${API}/matches/${matchId}/start`).set(kingsCaptain.auth).expect(403);
      const live = await ctx.http.post(`${API}/matches/${matchId}/start`).set(warriorsOwner.auth).expect(200);
      expect(live.body).toMatchObject({ status: 'LIVE', readiness: { problems: [] } });
      expect(live.body.startedAt).not.toBeNull();
      await ctx.http.post(`${API}/matches/${matchId}/toss`).set(warriorsOwner.auth).send({ wonBy: 'A', decision: 'BAT' }).expect(409);
      const actions = await ctx.ds.query(`SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY id`, [matchId]);
      expect(actions.map((a: { action: string }) => a.action)).toEqual(
        expect.arrayContaining(['MATCH_CREATED', 'MATCH_SQUAD_SET', 'MATCH_SCORER_ASSIGNED', 'MATCH_TOSS_RECORDED', 'MATCH_TOSS_CORRECTED', 'MATCH_STARTED']),
      );
    });

    it('refuses to start without a scorer for each side', async () => {
      const m = (await create(rampurAdmin, { ...base, teamAId: team.kings, teamBId: team.warriors, playersPerSide: 2 }).expect(201)).body.id;
      const xi = (side: string, ids: string[]) =>
        ctx.http.post(`${API}/matches/${m}/playing-xi`).set(rampurAdmin.auth).send({ side, playing: ids, captainPlayerId: ids[0], wicketKeeperPlayerId: ids[1] }).expect(200);
      await xi('A', squad.kings.slice(0, 2));
      await xi('B', squad.warriors.slice(0, 2));
      await ctx.http.post(`${API}/matches/${m}/scorers`).set(rampurAdmin.auth).send({ side: 'A', userId: kingsCaptain.id }).expect(200);
      await ctx.http.post(`${API}/matches/${m}/toss`).set(rampurAdmin.auth).send({ wonBy: 'A', decision: 'BAT' }).expect(200);
      const res = await ctx.http.post(`${API}/matches/${m}/start`).set(rampurAdmin.auth).expect(400);
      expect(res.body.details.problems).toEqual([expect.objectContaining({ code: 'SCORER_MISSING', side: 'B' })]);
    });

    it('handles interruptions, abandonment and cancellation with reasons', async () => {
      const url = `${API}/matches/${matchId}/status`;
      await ctx.http.post(url).set(warriorsOwner.auth).send({ action: 'INTERRUPT' }).expect(400); // reason needed
      expect((await ctx.http.post(url).set(warriorsOwner.auth).send({ action: 'INTERRUPT', reason: 'Rain' }).expect(200)).body.status).toBe('INTERRUPTED');
      expect((await ctx.http.post(url).set(warriorsOwner.auth).send({ action: 'RESUME' }).expect(200)).body.status).toBe('LIVE');
      await ctx.http.post(url).set(warriorsOwner.auth).send({ action: 'CANCEL', reason: 'x' }).expect(409); // a live match is abandoned, not cancelled
      const done = await ctx.http.post(url).set(warriorsOwner.auth).send({ action: 'ABANDON', reason: 'Bad light' }).expect(200);
      expect(done.body).toMatchObject({ status: 'ABANDONED', statusReason: 'Bad light' });
    });
  });

  describe('inter-village match (AC2): the opponent accepts', () => {
    let matchId: string;

    it('creates it as a draft invitation from the organiser\'s own team', async () => {
      await create(warriorsOwner, { ...base, teamAId: team.challengers, teamBId: team.warriors }).expect(403); // not his team
      await create(warriorsOwner, { ...base, scheduledAt: inHours(1.5), teamAId: team.warriors, teamBId: team.challengers }).expect(400); // too soon to respond
      const res = await create(warriorsOwner, { ...base, teamAId: team.warriors, teamBId: team.challengers }).expect(201);
      expect(res.body).toMatchObject({ matchType: 'INTER_VILLAGE', status: 'DRAFT' });
      expect(res.body.teams[1].invitation.status).toBe('PENDING');
      expect(new Date(res.body.teams[1].invitation.expiresAt).getTime()).toBeLessThanOrEqual(Date.now() + 25 * 3_600_000); // 48 h before a start 72 h away
      expect(res.body.viewer.canManageSides).toEqual(['A']);
      matchId = res.body.id;
      const n = await notificationsOf(lakshOwner);
      expect(n.items[0]).toMatchObject({ type: 'MATCH_INVITATION', title: 'Rampur Warriors (Rampur) challenge Lakshmipur Challengers' });
      expect(n.unread).toBeGreaterThan(0);
    });

    it('keeps drafts out of public view but shows them to the invited team', async () => {
      await ctx.http.get(`${API}/matches/${matchId}`).expect(404);
      await ctx.http.get(`${API}/matches/${matchId}`).set(lakshMember.auth).expect(404);
      const asOpponent = await ctx.http.get(`${API}/matches/${matchId}`).set(lakshOwner.auth).expect(200);
      expect(asOpponent.body.viewer).toMatchObject({ canRespond: true, canManageSides: [], canControl: false });
      const pub = await ctx.http.get(`${API}/matches`).query({ when: 'UPCOMING' }).expect(200);
      expect(pub.body.items.map((m: { id: string }) => m.id)).not.toContain(matchId);
      const mine = await ctx.http.get(`${API}/matches`).query({ mine: true, when: 'UPCOMING' }).set(lakshOwner.auth).expect(200);
      expect(mine.body.items.find((m: { id: string }) => m.id === matchId)).toMatchObject({ awaitingMyResponse: true });
    });

    it('lets only the opponent\'s owner, captain or village admins respond; side B is theirs alone', async () => {
      await ctx.http.post(`${API}/matches/${matchId}/respond`).set(lakshMember.auth).send({ action: 'ACCEPT' }).expect(403);
      await ctx.http.post(`${API}/matches/${matchId}/respond`).set(warriorsOwner.auth).send({ action: 'ACCEPT' }).expect(403);
      await ctx.http.post(`${API}/matches/${matchId}/playing-xi`).set(lakshOwner.auth).send({ side: 'B', playing: squad.challengers.slice(0, 5) }).expect(403); // accept first
      const accepted = await ctx.http.post(`${API}/matches/${matchId}/respond`).set(lakshOwner.auth).send({ action: 'ACCEPT' }).expect(200);
      expect(accepted.body).toMatchObject({ status: 'SCHEDULED', teams: [{ invitation: { status: 'ACCEPTED' } }, { invitation: { status: 'ACCEPTED' } }] });
      expect((await notificationsOf(warriorsOwner)).items[0]).toMatchObject({ type: 'MATCH_ACCEPTED' });

      const c = squad.challengers;
      await ctx.http.post(`${API}/matches/${matchId}/playing-xi`).set(warriorsOwner.auth).send({ side: 'B', playing: c.slice(0, 5) }).expect(403); // organiser cannot pick their XI
      await ctx.http.post(`${API}/matches/${matchId}/playing-xi`).set(lakshOwner.auth).send({ side: 'B', playing: c.slice(0, 5), captainPlayerId: c[0], wicketKeeperPlayerId: c[1] }).expect(200);
      await ctx.http.post(`${API}/matches/${matchId}/scorers`).set(warriorsOwner.auth).send({ side: 'B', userId: lakshMember.id }).expect(403);
      await ctx.http.post(`${API}/matches/${matchId}/scorers`).set(lakshOwner.auth).send({ side: 'B', userId: lakshMember.id }).expect(200);
    });

    it('re-opens the invitation when the terms change, and keeps it closed for simple edits', async () => {
      await ctx.http.patch(`${API}/matches/${matchId}`).set(warriorsOwner.auth).send({ title: 'Sankranti Challenge' }).expect(200);
      expect((await ctx.http.get(`${API}/matches/${matchId}`).set(warriorsOwner.auth)).body.status).toBe('SCHEDULED');
      const changed = await ctx.http.patch(`${API}/matches/${matchId}`).set(warriorsOwner.auth).send({ overs: 12 }).expect(200);
      expect(changed.body).toMatchObject({ status: 'DRAFT', overs: 12, teams: [{}, { invitation: { status: 'PENDING' } }] });
      expect((await notificationsOf(lakshOwner)).items[0].title).toBe('Sankranti Challenge changed: please confirm again');
      // Their squad survives; they confirm again.
      const again = await ctx.http.post(`${API}/matches/${matchId}/respond`).set(lakshOwner.auth).send({ action: 'ACCEPT' }).expect(200);
      expect(again.body.status).toBe('SCHEDULED');
      expect(again.body.teams[1].playing).toHaveLength(5);
    });

    it('lets only one of two simultaneous responses through', async () => {
      const m = (await create(warriorsOwner, { ...base, teamAId: team.warriors, teamBId: team.challengers }).expect(201)).body.id;
      const results = await Promise.all([
        ctx.http.post(`${API}/matches/${m}/respond`).set(lakshOwner.auth).send({ action: 'ACCEPT' }),
        ctx.http.post(`${API}/matches/${m}/respond`).set(lakshOwner.auth).send({ action: 'ACCEPT' }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    });

    it('after a decline, the organiser can invite another team (here, a team of the same village)', async () => {
      const m = (await create(warriorsOwner, { ...base, teamAId: team.warriors, teamBId: team.challengers }).expect(201)).body.id;
      const declined = await ctx.http.post(`${API}/matches/${m}/respond`).set(lakshOwner.auth).send({ action: 'DECLINE', note: 'Busy with harvest' }).expect(200);
      expect(declined.body).toMatchObject({ status: 'DRAFT', teams: [{}, { invitation: { status: 'DECLINED', note: 'Busy with harvest' } }] });
      expect((await notificationsOf(warriorsOwner)).items[0]).toMatchObject({ type: 'MATCH_DECLINED', body: 'Busy with harvest' });
      await ctx.http.post(`${API}/matches/${m}/respond`).set(lakshOwner.auth).send({ action: 'ACCEPT' }).expect(409);
      const swapped = await ctx.http.post(`${API}/matches/${m}/opponent`).set(warriorsOwner.auth).send({ teamId: team.kings }).expect(200);
      expect(swapped.body).toMatchObject({ matchType: 'SAME_VILLAGE', status: 'SCHEDULED', title: 'Rampur Warriors vs Rampur Kings' });
    });

    it('expires unanswered invitations and tells the organiser', async () => {
      const m = (await create(warriorsOwner, { ...base, teamAId: team.warriors, teamBId: team.challengers }).expect(201)).body.id;
      await ctx.ds.query(`UPDATE match_teams SET invitation_expires_at = now() - interval '1 minute' WHERE match_id = $1 AND side = 'B'`, [m]);
      const res = await ctx.http.post(`${API}/matches/${m}/respond`).set(lakshOwner.auth).send({ action: 'ACCEPT' }).expect(409);
      expect(res.body).toMatchObject({ code: 'INVITATION_CLOSED', details: { invitationStatus: 'EXPIRED' } });
      expect((await notificationsOf(warriorsOwner)).items[0].type).toBe('MATCH_INVITATION_EXPIRED');
      // Cancelling a draft needs a reason.
      await ctx.http.post(`${API}/matches/${m}/status`).set(warriorsOwner.auth).send({ action: 'CANCEL' }).expect(400);
      expect((await ctx.http.post(`${API}/matches/${m}/status`).set(warriorsOwner.auth).send({ action: 'CANCEL', reason: 'No opponent' }).expect(200)).body.status).toBe('CANCELLED');
    });

    it('lets the accepted opponent withdraw before the toss, which clears their side', async () => {
      const w = await ctx.http.post(`${API}/matches/${matchId}/respond`).set(lakshOwner.auth).send({ action: 'DECLINE', note: 'Players unavailable' }).expect(200);
      expect(w.body).toMatchObject({ status: 'DRAFT', teams: [{}, { invitation: { status: 'DECLINED' }, playing: [], scorer: null }] });
    });
  });

  describe('visibility, lists and notifications', () => {
    it('hides private matches from people outside both villages', async () => {
      const m = (await create(warriorsOwner, { ...base, teamAId: team.warriors, teamBId: team.kings, visibility: 'PRIVATE' }).expect(201)).body.id;
      await ctx.http.get(`${API}/matches/${m}`).expect(404);
      await ctx.http.get(`${API}/matches/${m}`).set(lakshMember.auth).expect(404);
      await ctx.http.get(`${API}/matches/${m}`).set(plainMember.auth).expect(200); // Rampur member
      const pub = await ctx.http.get(`${API}/matches`).query({ villageId: rampurId, limit: 50 }).expect(200);
      expect(pub.body.items.map((x: { id: string }) => x.id)).not.toContain(m);
    });

    it('filters public lists by team and status', async () => {
      const upcoming = await ctx.http.get(`${API}/matches`).query({ teamId: team.kings, when: 'UPCOMING', limit: 50 }).expect(200);
      expect(upcoming.body.items.length).toBeGreaterThan(0);
      expect(upcoming.body.items.every((m: { status: string; teams: Array<{ teamId: string }> }) => ['SCHEDULED', 'TOSS_COMPLETED'].includes(m.status) && m.teams.some((t) => t.teamId === team.kings))).toBe(true);
      const results = await ctx.http.get(`${API}/matches`).query({ when: 'RESULTS', limit: 50 }).expect(200);
      expect(results.body.items.map((m: { status: string }) => m.status)).toEqual(expect.arrayContaining(['ABANDONED', 'CANCELLED']));
      await ctx.http.get(`${API}/matches`).query({ mine: true }).expect(401);
    });

    it('marks notifications as read, and only your own', async () => {
      const n = await notificationsOf(lakshOwner);
      const first = n.items[0].id;
      const other = (await notificationsOf(warriorsOwner)).items[0].id;
      await ctx.http.post(`${API}/notifications/read`).set(lakshOwner.auth).send({ ids: [other] }).expect(404);
      const after = await ctx.http.post(`${API}/notifications/read`).set(lakshOwner.auth).send({ ids: [first] }).expect(200);
      expect(after.body.unread).toBe(n.unread - 1);
      await ctx.http.post(`${API}/notifications/read`).set(lakshOwner.auth).send({}).expect(200);
      expect((await ctx.http.get(`${API}/notifications/unread-count`).set(lakshOwner.auth).expect(200)).body).toEqual({ unread: 0 });
    });

    it('lets a platform admin control any match', async () => {
      const admin = await login(ctx, { name: 'Platform Admin' });
      await makeSuperAdmin(ctx, admin.id);
      const m = (await create(rampurAdmin, { ...base, teamAId: team.kings, teamBId: team.warriors }).expect(201)).body.id;
      const res = await ctx.http.post(`${API}/matches/${m}/status`).set(admin.auth).send({ action: 'CANCEL', reason: 'Duplicate fixture' }).expect(200);
      expect(res.body.status).toBe('CANCELLED');
    });
  });
});
