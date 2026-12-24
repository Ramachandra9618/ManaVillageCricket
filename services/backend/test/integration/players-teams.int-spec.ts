import { API, createTestContext, lgd, login, makeSuperAdmin, RAMPUR_TG, resetData, TestContext, TestUser } from './harness';

/** Phase 2 acceptance criteria (PRD Phase 2) plus the permission rules around players and teams. */
describe('Players and teams (integration)', () => {
  let ctx: TestContext;
  let owner: TestUser; // village owner (admin)
  let member: TestUser; // approved member
  let member2: TestUser; // approved member
  let outsider: TestUser; // not a member
  let rampurId: string;
  let otherVillageId: string;

  beforeAll(async () => {
    ctx = await createTestContext();
    await resetData(ctx.ds);
    owner = await login(ctx, { name: 'Ravi Kumar' });
    member = await login(ctx, { name: 'Suresh Reddy' });
    member2 = await login(ctx, { name: 'Kiran Rao' });
    outsider = await login(ctx, { name: 'Outside Person' });
    rampurId = (await ctx.http.post(`${API}/villages`).set(owner.auth).send(RAMPUR_TG).expect(201)).body.village.id;
    for (const u of [member, member2]) {
      const m = await ctx.http.post(`${API}/villages/${rampurId}/join`).set(u.auth).send({}).expect(201);
      await ctx.http.patch(`${API}/villages/${rampurId}/members/${m.body.membershipId}`).set(owner.auth).send({ action: 'APPROVE' }).expect(200);
    }
    otherVillageId = (await ctx.http.post(`${API}/villages`).set(outsider.auth).send({ name: 'Lakshmipur', ...lgd('AP', 'Guntur', 'Tenali') }).expect(201)).body.village.id;
  });
  afterAll(() => ctx.close());

  const addPlayer = (user: TestUser, body: Record<string, unknown>, villageId = rampurId) =>
    ctx.http.post(`${API}/villages/${villageId}/players`).set(user.auth).send(body);
  const createTeam = (user: TestUser, name: string, villageId = rampurId) => ctx.http.post(`${API}/teams`).set(user.auth).send({ villageId, name });

  describe('player registration and the shared village player list', () => {
    let ravi: string;

    it('lets members register themselves, linked to their account', async () => {
      const res = await addPlayer(owner, { self: true, primaryRole: 'ALL_ROUNDER', battingStyle: 'RIGHT_HAND', bowlingStyle: 'RIGHT_ARM_MEDIUM', jerseyNumber: 7, dateOfBirth: '1995-06-01' }).expect(201);
      expect(res.body).toMatchObject({ displayName: 'Ravi Kumar', isLinked: true, primaryRole: 'ALL_ROUNDER', jerseyNumber: 7, status: 'ACTIVE', dateOfBirth: '1995-06-01' });
      expect(res.body.linkedUser).toEqual({ id: owner.id, displayName: 'Ravi Kumar' });
      ravi = res.body.id;
    });

    it('allows only one profile per account and village (AC5)', async () => {
      const res = await addPlayer(owner, { self: true, confirmNotDuplicate: true }).expect(409);
      expect(res.body.code).toBe('PLAYER_EXISTS');
      expect(res.body.details.existingPlayerId).toBe(ravi);
    });

    it('warns about similar names instead of silently creating duplicates (AC5)', async () => {
      // Same name typed differently, and a transliteration of it with the words swapped.
      for (const name of ['ravi  KUMAR', 'Kumar Ravi']) {
        const warn = await addPlayer(member, { displayName: name }).expect(409);
        expect(warn.body.code).toBe('PLAYER_POSSIBLE_DUPLICATE');
        expect(warn.body.details.candidates[0].player).toMatchObject({ id: ravi, displayName: 'Ravi Kumar', isLinked: true });
      }
      const srinivas = await addPlayer(owner, { displayName: 'Srinivas Goud' }).expect(201);
      const phonetic = await addPlayer(member, { displayName: 'Sreenivas Goud' }).expect(409);
      expect(phonetic.body.details.candidates[0]).toMatchObject({ player: { id: srinivas.body.id }, reasons: ['PHONETIC_MATCH'] });

      // A known, different date of birth means a different person: no warning.
      await addPlayer(owner, { displayName: 'Ravi Kumar', dateOfBirth: '2004-01-01' }).expect(201);
      // Confirmed despite the warning: created, never merged.
      const confirmed = await addPlayer(member, { displayName: 'Sreenivas Goud', confirmNotDuplicate: true }).expect(201);
      expect(confirmed.body.id).not.toBe(srinivas.body.id);
      const [audit] = await ctx.ds.query(`SELECT metadata FROM audit_logs WHERE action = 'PLAYER_CREATED' AND entity_id = $1`, [confirmed.body.id]);
      expect(audit.metadata.similarPlayersConfirmed).toEqual([srinivas.body.id]);
    });

    it('applies the village rule for members adding other players', async () => {
      await addPlayer(outsider, { displayName: 'Mahesh Yadav' }).expect(403);
      await addPlayer(member, { displayName: 'Mahesh Yadav' }).expect(201); // allowed by default
      await ctx.http.patch(`${API}/villages/${rampurId}`).set(owner.auth).send({ membersCanAddPlayers: false }).expect(200);
      expect((await addPlayer(member, { displayName: 'Naresh Babu' }).expect(403)).body.message).toMatch(/only admins/);
      await addPlayer(member, { self: true }).expect(201); // registering yourself is always allowed
      await addPlayer(owner, { displayName: 'Naresh Babu' }).expect(201); // admins always can
      await ctx.http.patch(`${API}/villages/${rampurId}`).set(member.auth).send({ membersCanAddPlayers: true }).expect(403);
      await ctx.http.patch(`${API}/villages/${rampurId}`).set(owner.auth).send({ membersCanAddPlayers: true }).expect(200);
    });

    it('validates input', async () => {
      await addPlayer(owner, { displayName: 'R' }).expect(400);
      await addPlayer(owner, { displayName: 'Ravi 123' }).expect(400);
      await addPlayer(owner, { displayName: 'Valid Name', primaryRole: 'CAPTAIN' }).expect(400);
      await addPlayer(owner, { displayName: 'Valid Name', dateOfBirth: '2999-01-01' }).expect(400);
      await addPlayer(owner, { displayName: 'Valid Name', jerseyNumber: 1000 }).expect(400);
      await addPlayer(owner, {}).expect(400); // a name is needed unless registering yourself
    });

    it('shows the list publicly, spelling-tolerant, and keeps dates of birth private', async () => {
      const list = await ctx.http.get(`${API}/villages/${rampurId}/players`).query({ q: 'sreenivas' }).expect(200);
      expect(list.body.items.map((p: { displayName: string }) => p.displayName)).toContain('Srinivas Goud');
      const pub = await ctx.http.get(`${API}/players/${ravi}`).expect(200);
      expect(pub.body.dateOfBirth).toBeUndefined();
      expect(pub.body.viewer).toBeNull();
      const asMember = await ctx.http.get(`${API}/players/${ravi}`).set(member.auth).expect(200);
      expect(asMember.body.dateOfBirth).toBeUndefined();
      expect(asMember.body.viewer).toMatchObject({ canEdit: false, canManage: false, isSelf: false });
      await ctx.http.get(`${API}/players`).expect(400); // a global search needs a name
      const global = await ctx.http.get(`${API}/players`).query({ q: 'ravi kumar' }).expect(200);
      expect(global.body.items[0].village).toMatchObject({ id: rampurId, name: 'Rampur' });
    });

    it('lets the player, village admins and the adder edit; only admins change status', async () => {
      await ctx.http.patch(`${API}/players/${ravi}`).set(owner.auth).send({ jerseyNumber: 10 }).expect(200);
      await ctx.http.patch(`${API}/players/${ravi}`).set(member.auth).send({ jerseyNumber: 99 }).expect(403);
      const mahesh = (await ctx.http.get(`${API}/villages/${rampurId}/players`).query({ q: 'Mahesh' })).body.items[0].id;
      await ctx.http.patch(`${API}/players/${mahesh}`).set(member.auth).send({ battingStyle: 'LEFT_HAND' }).expect(200); // member added him
      await ctx.http.patch(`${API}/players/${mahesh}`).set(member.auth).send({ status: 'INACTIVE' }).expect(403);
      await ctx.http.patch(`${API}/players/${mahesh}`).set(member2.auth).send({ battingStyle: 'RIGHT_HAND' }).expect(403);
      const renamed = await ctx.http.patch(`${API}/players/${mahesh}`).set(owner.auth).send({ displayName: 'Mahesh Kumar Yadav' }).expect(200);
      expect(renamed.body.displayName).toBe('Mahesh Kumar Yadav');
      const found = await ctx.http.get(`${API}/villages/${rampurId}/players`).query({ q: 'mahesh kumar' }).expect(200);
      expect(found.body.items[0].id).toBe(mahesh);
    });

    it('lets village admins link an unlinked profile to a member once they sign up', async () => {
      const kiranProfile = (await addPlayer(owner, { displayName: 'Kiran Rao' }).expect(201)).body.id;
      await ctx.http.post(`${API}/players/${kiranProfile}/link`).set(member.auth).send({ userId: member2.id }).expect(403);
      await ctx.http.post(`${API}/players/${kiranProfile}/link`).set(owner.auth).send({ userId: outsider.id }).expect(400); // not a member
      const linked = await ctx.http.post(`${API}/players/${kiranProfile}/link`).set(owner.auth).send({ userId: member2.id }).expect(201);
      expect(linked.body.linkedUser).toMatchObject({ id: member2.id });
      // Now Kiran can maintain his own profile, and cannot create a second one.
      await ctx.http.patch(`${API}/players/${kiranProfile}`).set(member2.auth).send({ primaryRole: 'BOWLER' }).expect(200);
      expect((await addPlayer(member2, { self: true }).expect(409)).body.code).toBe('PLAYER_EXISTS');
      const mine = await ctx.http.get(`${API}/users/me/players`).set(member2.auth).expect(200);
      expect(mine.body.map((p: { id: string }) => p.id)).toEqual([kiranProfile]);
    });
  });

  describe('teams', () => {
    let warriors: string;
    let kings: string;
    const playerId = async (name: string) => (await ctx.http.get(`${API}/villages/${rampurId}/players`).query({ q: name })).body.items[0].id as string;

    it('lets approved village members create teams and become the owner (AC1)', async () => {
      const res = await createTeam(member, 'Rampur Warriors').expect(201);
      expect(res.body).toMatchObject({ name: 'Rampur Warriors', status: 'ACTIVE', owner: { userId: member.id, displayName: 'Suresh Reddy' }, captain: null, players: [] });
      expect(res.body.viewer).toEqual({ canManage: true, isOwner: true });
      warriors = res.body.id;
      kings = (await createTeam(owner, 'Rampur Kings').expect(201)).body.id;

      await createTeam(outsider, 'Outsiders XI').expect(403);
      expect((await createTeam(owner, '  rampur   WARRIORS ').expect(409)).body.code).toBe('TEAM_NAME_TAKEN');
      await createTeam(outsider, 'Rampur Warriors', otherVillageId).expect(201); // names are unique per village only
    });

    it('builds squads only from the team\'s own village player list (AC2)', async () => {
      const ravi = await playerId('Ravi Kumar');
      const added = await ctx.http.post(`${API}/teams/${warriors}/players`).set(member.auth).send({ playerId: ravi, jerseyNumber: 18, makeCaptain: true }).expect(201);
      expect(added.body.players).toEqual([expect.objectContaining({ id: ravi, jerseyNumber: 18, isCaptain: true })]);
      expect(added.body.captain).toEqual({ playerId: ravi, displayName: 'Ravi Kumar' });

      const foreign = (await addPlayer(outsider, { self: true }, otherVillageId).expect(201)).body.id;
      expect((await ctx.http.post(`${API}/teams/${warriors}/players`).set(member.auth).send({ playerId: foreign }).expect(400)).body.code).toBe('PLAYER_NOT_ELIGIBLE');
      expect((await ctx.http.post(`${API}/teams/${warriors}/players`).set(member.auth).send({ playerId: ravi }).expect(409)).body.code).toBe('ALREADY_IN_TEAM');

      const mahesh = await playerId('Mahesh');
      await ctx.http.patch(`${API}/players/${mahesh}`).set(owner.auth).send({ status: 'INACTIVE' }).expect(200);
      expect((await ctx.http.post(`${API}/teams/${warriors}/players`).set(member.auth).send({ playerId: mahesh }).expect(400)).body.code).toBe('PLAYER_NOT_ELIGIBLE');

      // Squad selection lists only players not yet in the team.
      const available = await ctx.http.get(`${API}/villages/${rampurId}/players`).query({ notInTeamId: warriors, limit: 50 }).expect(200);
      expect(available.body.items.map((p: { id: string }) => p.id)).not.toContain(ravi);
    });

    it('lets one player belong to several teams (AC3)', async () => {
      const ravi = await playerId('Ravi Kumar');
      await ctx.http.post(`${API}/teams/${kings}/players`).set(owner.auth).send({ playerId: ravi }).expect(201);
      const profile = await ctx.http.get(`${API}/players/${ravi}`).expect(200);
      expect(profile.body.teams.map((t: { teamName: string }) => t.teamName).sort()).toEqual(['Rampur Kings', 'Rampur Warriors']);
      const list = await ctx.http.get(`${API}/villages/${rampurId}/players`).query({ q: 'Ravi Kumar' }).expect(200);
      expect(list.body.items.find((p: { id: string }) => p.id === ravi).teams).toHaveLength(2);
    });

    it('keeps the player and their history after leaving a team (AC4)', async () => {
      const ravi = await playerId('Ravi Kumar');
      const removed = await ctx.http.delete(`${API}/teams/${warriors}/players/${ravi}`).set(member.auth).expect(200);
      expect(removed.body.players).toEqual([]);
      expect(removed.body.captain).toBeNull(); // the captain left, so the team has none
      expect(removed.body.formerPlayers).toEqual([expect.objectContaining({ id: ravi, leftAt: expect.any(String) })]);

      const profile = await ctx.http.get(`${API}/players/${ravi}`).expect(200);
      expect(profile.body.status).toBe('ACTIVE');
      const warriorsSpell = profile.body.teams.find((t: { teamName: string }) => t.teamName === 'Rampur Warriors');
      expect(warriorsSpell.leftAt).not.toBeNull();

      // Rejoining starts a new spell; the old one stays in the history.
      await ctx.http.post(`${API}/teams/${warriors}/players`).set(member.auth).send({ playerId: ravi }).expect(201);
      const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM team_players WHERE team_id = $1 AND player_id = $2`, [warriors, ravi]);
      expect(n).toBe(2);
    });

    it('lets only the team owner and village admins manage a team; players may leave by themselves', async () => {
      const kiran = await playerId('Kiran Rao');
      await ctx.http.post(`${API}/teams/${warriors}/players`).set(member2.auth).send({ playerId: kiran }).expect(403);
      await ctx.http.patch(`${API}/teams/${warriors}`).set(member2.auth).send({ name: 'Hijacked' }).expect(403);
      await ctx.http.post(`${API}/teams/${warriors}/players`).set(owner.auth).send({ playerId: kiran }).expect(201); // village admin
      await ctx.http.delete(`${API}/teams/${warriors}/players/${kiran}`).set(member2.auth).expect(200); // Kiran leaves himself
      const admin = await login(ctx, { name: 'Platform Admin' });
      await makeSuperAdmin(ctx, admin.id); // permissions are read per request, so no new login is needed
      await ctx.http.patch(`${API}/teams/${warriors}`).set(admin.auth).send({ description: 'Checked by the platform team' }).expect(200);
    });

    it('requires the captain to be in the squad, and the owner to be a village member', async () => {
      const kiran = await playerId('Kiran Rao');
      expect((await ctx.http.patch(`${API}/teams/${warriors}`).set(member.auth).send({ captainPlayerId: kiran }).expect(400)).body.code).toBe('NOT_IN_TEAM');
      const ravi = await playerId('Ravi Kumar');
      const captained = await ctx.http.patch(`${API}/teams/${warriors}`).set(member.auth).send({ captainPlayerId: ravi }).expect(200);
      expect(captained.body.captain.playerId).toBe(ravi);
      await ctx.http.patch(`${API}/teams/${warriors}`).set(member.auth).send({ ownerUserId: outsider.id }).expect(400);
      const handed = await ctx.http.patch(`${API}/teams/${warriors}`).set(member.auth).send({ ownerUserId: member2.id }).expect(200);
      expect(handed.body.owner.userId).toBe(member2.id);
      expect(handed.body.viewer.canManage).toBe(false); // Suresh handed it over
      const [audit] = await ctx.ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE entity_id = $1 AND action = 'TEAM_OWNER_CHANGED'`, [warriors]);
      expect(audit.n).toBe(1);
    });

    it('lists teams publicly and shows each user their own teams', async () => {
      const list = await ctx.http.get(`${API}/villages/${rampurId}/teams`).expect(200);
      expect(list.body.items.map((t: { name: string }) => t.name)).toEqual(['Rampur Kings', 'Rampur Warriors']);
      expect(list.body.items[1]).toMatchObject({ villageName: 'Rampur', owner: { userId: member2.id }, playerCount: 1 });
      const search = await ctx.http.get(`${API}/teams`).query({ q: 'warriors' }).expect(200);
      expect(search.body.total).toBe(2); // Rampur's and Lakshmipur's
      const mine = await ctx.http.get(`${API}/users/me/teams`).set(owner.auth).expect(200);
      expect(mine.body.map((t: { name: string; isOwner: boolean }) => [t.name, t.isOwner])).toEqual([
        ['Rampur Kings', true],
        ['Rampur Warriors', false], // he plays for it
      ]);
      const village = await ctx.http.get(`${API}/villages/${rampurId}`).expect(200);
      expect(village.body).toMatchObject({ teamCount: 2, membersCanAddPlayers: true });
      expect(village.body.playerCount).toBeGreaterThan(5);
    });

    it('freezes the squad of an inactive team', async () => {
      await ctx.http.patch(`${API}/teams/${kings}`).set(owner.auth).send({ status: 'INACTIVE' }).expect(200);
      const naresh = await playerId('Naresh');
      expect((await ctx.http.post(`${API}/teams/${kings}/players`).set(owner.auth).send({ playerId: naresh }).expect(409)).body.code).toBe('INVALID_STATE_TRANSITION');
      const active = await ctx.http.get(`${API}/villages/${rampurId}/teams`).expect(200);
      expect(active.body.items.map((t: { name: string }) => t.name)).toEqual(['Rampur Warriors']);
      await ctx.http.patch(`${API}/teams/${kings}`).set(owner.auth).send({ status: 'ACTIVE' }).expect(200);
    });

    it('handles concurrent additions of the same player safely', async () => {
      const naresh = await playerId('Naresh');
      const results = await Promise.all([1, 2, 3].map(() => ctx.http.post(`${API}/teams/${kings}/players`).set(owner.auth).send({ playerId: naresh })));
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    });
  });

  it('reports public totals for the home page', async () => {
    const res = await ctx.http.get(`${API}/stats`).expect(200);
    expect(res.body).toEqual({ villages: 2, teams: 3, players: expect.any(Number) });
    expect(res.body.players).toBeGreaterThan(5);
  });

  it('does not allow players or teams in a village that is not active', async () => {
    const pending = await ctx.http
      .post(`${API}/villages`)
      .set(owner.auth)
      .send({ ...RAMPUR_TG, name: 'Ramapuram', confirmNotDuplicate: true })
      .expect(201);
    expect(pending.body.village.status).toBe('PENDING_REVIEW');
    expect((await createTeam(owner, 'Early Birds', pending.body.village.id).expect(409)).body.code).toBe('VILLAGE_NOT_ACTIVE');
    expect((await addPlayer(owner, { self: true }, pending.body.village.id).expect(409)).body.code).toBe('VILLAGE_NOT_ACTIVE');
  });
});
