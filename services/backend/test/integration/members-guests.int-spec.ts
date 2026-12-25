import { API, createTestContext, login, makeSuperAdmin, RAMPUR_TG, resetData, TestContext, TestUser } from './harness';

/** Members as players, new guests from the squad picker, and the platform admin adding a user to a village. */
describe('Members as players, new guests, admin village assignment (integration)', () => {
  let ctx: TestContext;
  let owner: TestUser;
  let villageId: string;

  async function member(name: string) {
    const u = await login(ctx, { name });
    const join = await ctx.http.post(`${API}/villages/${villageId}/join`).set(u.auth).send({}).expect(201);
    await ctx.http.patch(`${API}/villages/${villageId}/members/${join.body.membershipId}`).set(owner.auth).send({ action: 'APPROVE' }).expect(200);
    return u;
  }

  beforeAll(async () => {
    ctx = await createTestContext();
    await resetData(ctx.ds);
    owner = await login(ctx, { name: 'Ravi Kumar' });
    villageId = (await ctx.http.post(`${API}/villages`).set(owner.auth).send(RAMPUR_TG).expect(201)).body.village.id;
  });
  afterAll(() => ctx.close());

  describe('village admin adds a member as a player', () => {
    it('creates the profile linked to the member, named from their account, and shows it in the member list', async () => {
      const kishore = await member('Kishore Reddy');
      const before = (await ctx.http.get(`${API}/villages/${villageId}/members`).set(owner.auth).expect(200)).body.items;
      expect(before.find((x: { user: { id: string } }) => x.user.id === kishore.id).playerId).toBeNull();

      const p = await ctx.http.post(`${API}/villages/${villageId}/players`).set(owner.auth).send({ memberUserId: kishore.id }).expect(201);
      expect(p.body).toMatchObject({ displayName: 'Kishore Reddy', isLinked: true });
      const after = (await ctx.http.get(`${API}/villages/${villageId}/members`).set(owner.auth).expect(200)).body.items;
      expect(after.find((x: { user: { id: string } }) => x.user.id === kishore.id).playerId).toBe(p.body.id);
      // It is theirs: it shows under their own player profiles.
      expect((await ctx.http.get(`${API}/users/me/players`).set(kishore.auth).expect(200)).body.map((x: { id: string }) => x.id)).toContain(p.body.id);

      const again = await ctx.http.post(`${API}/villages/${villageId}/players`).set(owner.auth).send({ memberUserId: kishore.id }).expect(409);
      expect(again.body.code).toBe('PLAYER_EXISTS');
    });

    it('is for village admins only, and only for approved members', async () => {
      const siva = await member('Siva Prasad');
      const other = await member('Other Member');
      await ctx.http.post(`${API}/villages/${villageId}/players`).set(other.auth).send({ memberUserId: siva.id }).expect(403);
      const outsider = await login(ctx, { name: 'Not A Member' });
      await ctx.http.post(`${API}/villages/${villageId}/players`).set(owner.auth).send({ memberUserId: outsider.id }).expect(400);
      await ctx.http.post(`${API}/villages/${villageId}/players`).set(owner.auth).send({ memberUserId: siva.id, self: true }).expect(400);
    });
  });

  describe('new guest from the squad picker', () => {
    let matchId: string;
    let lionsId: string;

    beforeAll(async () => {
      const team = async (name: string) => {
        const id = (await ctx.http.post(`${API}/teams`).set(owner.auth).send({ villageId, name }).expect(201)).body.id as string;
        for (const n of ['One', 'Two']) {
          const p = await ctx.http.post(`${API}/villages/${villageId}/players`).set(owner.auth).send({ displayName: `${name.split(' ')[1]} ${n}`, confirmNotDuplicate: true }).expect(201);
          await ctx.http.post(`${API}/teams/${id}/players`).set(owner.auth).send({ playerId: p.body.id }).expect(201);
        }
        return id;
      };
      lionsId = await team('Rampur Lions');
      const tigersId = await team('Rampur Tigers');
      matchId = (
        await ctx.http
          .post(`${API}/matches`)
          .set(owner.auth)
          .send({ teamAId: lionsId, teamBId: tigersId, scheduledAt: new Date(Date.now() + 3_600_000).toISOString(), venue: 'School ground', overs: 2, playersPerSide: 3 })
          .expect(201)
      ).body.id;
    });

    it('adds someone with no profile and they can be picked as a guest', async () => {
      const guest = await ctx.http.post(`${API}/matches/${matchId}/guests`).set(owner.auth).send({ side: 'A', displayName: 'Ramesh Goud' }).expect(201);
      expect(guest.body).toMatchObject({ displayName: 'Ramesh Goud', isGuest: true, villageName: 'Rampur' });
      const squad = (await ctx.http.get(`${API}/matches/${matchId}/eligible-players`).query({ side: 'A' }).set(owner.auth).expect(200)).body.squad.map((p: { playerId: string }) => p.playerId);
      await ctx.http.post(`${API}/matches/${matchId}/playing-xi`).set(owner.auth).send({ side: 'A', playing: [...squad, guest.body.playerId] }).expect(200);
      const match = (await ctx.http.get(`${API}/matches/${matchId}`).set(owner.auth).expect(200)).body;
      expect(JSON.stringify(match)).toContain('Ramesh Goud');
      const rows = await ctx.ds.query(`SELECT is_guest FROM match_squads WHERE match_id = $1 AND player_id = $2`, [matchId, guest.body.playerId]);
      expect(rows[0].is_guest).toBe(true);
    });

    it('warns about similar names first, then adds on confirmation', async () => {
      const warn = await ctx.http.post(`${API}/matches/${matchId}/guests`).set(owner.auth).send({ side: 'B', displayName: 'Ramesh Goud' }).expect(409);
      expect(warn.body.code).toBe('PLAYER_POSSIBLE_DUPLICATE');
      expect(warn.body.details.candidates[0]).toMatchObject({ displayName: 'Ramesh Goud' });
      await ctx.http.post(`${API}/matches/${matchId}/guests`).set(owner.auth).send({ side: 'B', displayName: 'Ramesh Goud', confirmNotDuplicate: true }).expect(201);
    });

    it('is refused to people who cannot pick that squad', async () => {
      const stranger = await login(ctx, { name: 'Random Person' });
      await ctx.http.post(`${API}/matches/${matchId}/guests`).set(stranger.auth).send({ side: 'A', displayName: 'Sneaky Guest' }).expect(403);
    });
  });

  describe('platform admin adds a user with no village to a village', () => {
    let admin: TestUser;
    beforeAll(async () => {
      admin = await login(ctx, { name: 'Platform Admin' });
      await makeSuperAdmin(ctx, admin.id);
    });

    it('makes them an approved member, approving a pending request if there is one', async () => {
      const loner = await login(ctx, { name: 'Lonely Lakshman' });
      const res = await ctx.http.post(`${API}/admin/users/${loner.id}/memberships`).set(admin.auth).send({ villageId }).expect(201);
      expect(res.body).toMatchObject({ villageId, villageName: 'Rampur' });
      const mine = (await ctx.http.get(`${API}/users/me/villages`).set(loner.auth).expect(200)).body;
      expect(JSON.stringify(mine)).toContain('Rampur');
      const again = await ctx.http.post(`${API}/admin/users/${loner.id}/memberships`).set(admin.auth).send({ villageId }).expect(409);
      expect(again.body.code).toBe('MEMBERSHIP_EXISTS');

      const waiting = await login(ctx, { name: 'Waiting Venkat' });
      await ctx.http.post(`${API}/villages/${villageId}/join`).set(waiting.auth).send({}).expect(201);
      await ctx.http.post(`${API}/admin/users/${waiting.id}/memberships`).set(admin.auth).send({ villageId }).expect(201);
      const rows = await ctx.ds.query(`SELECT status FROM village_members WHERE user_id = $1`, [waiting.id]);
      expect(rows).toEqual([{ status: 'APPROVED' }]);

      const none = (await ctx.http.get(`${API}/admin/users`).query({ village: 'NONE', limit: 50 }).set(admin.auth).expect(200)).body.items.map((u: { fullName: string }) => u.fullName);
      expect(none).not.toContain('Lonely Lakshman');
    });

    it('is platform-admin only', async () => {
      const x = await login(ctx, { name: 'Somebody Else' });
      await ctx.http.post(`${API}/admin/users/${x.id}/memberships`).set(owner.auth).send({ villageId }).expect(403);
    });
  });
});
