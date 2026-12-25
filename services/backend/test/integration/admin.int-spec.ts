import { API, createTestContext, lgd, login, makeSuperAdmin, nextPhone, RAMPUR_TG, resetData, TestContext, TestUser } from './harness';

describe('Platform Admin (integration)', () => {
  let ctx: TestContext;
  let admin: TestUser;
  let owner: TestUser;
  let user: TestUser;
  let rampurId: string;

  beforeAll(async () => {
    ctx = await createTestContext();
    await resetData(ctx.ds);
    admin = await login(ctx, { name: 'Platform Admin' });
    await makeSuperAdmin(ctx, admin.id);
    owner = await login(ctx, { name: 'Ravi Kumar' });
    user = await login(ctx, { name: 'Suresh Reddy' });
    rampurId = (await ctx.http.post(`${API}/villages`).set(owner.auth).send(RAMPUR_TG).expect(201)).body.village.id;
  });
  afterAll(() => ctx.close());

  it('denies every admin endpoint to non-admins (server-side permission checks)', async () => {
    for (const path of ['overview', 'users', 'villages', 'village-reviews', 'access-requests', 'audit-logs', 'settings']) {
      await ctx.http.get(`${API}/admin/${path}`).set(owner.auth).expect(403);
      await ctx.http.get(`${API}/admin/${path}`).expect(401);
    }
    await ctx.http.patch(`${API}/admin/users/${user.id}/status`).set(owner.auth).send({ status: 'SUSPENDED', reason: 'nope nope' }).expect(403);
  });

  it('exposes platform role on /auth/me and the overview', async () => {
    const me = await ctx.http.get(`${API}/auth/me`).set(admin.auth).expect(200);
    expect(me.body.isPlatformAdmin).toBe(true);
    expect(me.body.permissions).toEqual(expect.arrayContaining(['platform.villages.review', 'platform.users.manage']));
    const overview = await ctx.http.get(`${API}/admin/overview`).set(admin.auth).expect(200);
    expect(overview.body.villages.ACTIVE).toBe(1);
    expect(overview.body.users.total).toBe(3);
  });

  describe('duplicate review (AC10)', () => {
    it('approves a village submitted for review', async () => {
      const body = { ...RAMPUR_TG, name: 'Ramapuram', confirmNotDuplicate: true };
      const created = await ctx.http.post(`${API}/villages`).set(user.auth).send(body).expect(201);
      const id = created.body.village.id;

      const queue = await ctx.http.get(`${API}/admin/village-reviews`).set(admin.auth).expect(200);
      const item = queue.body.items.find((i: { village: { id: string } }) => i.village.id === id);
      expect(item.registeredBy.displayName).toBe('Suresh Reddy');
      expect(item.candidates[0].village.id).toBe(rampurId);

      await ctx.http.post(`${API}/admin/village-reviews/${id}/resolve`).set(admin.auth).send({ decision: 'APPROVE', note: 'Verified distinct village' }).expect(201);
      const detail = await ctx.http.get(`${API}/villages/${id}`).expect(200);
      expect(detail.body.status).toBe('ACTIVE');
      const [c] = await ctx.ds.query(`SELECT status FROM village_duplicate_candidates WHERE village_id = $1`, [id]);
      expect(c.status).toBe('NOT_DUPLICATE');
      await ctx.http.post(`${API}/admin/village-reviews/${id}/resolve`).set(admin.auth).send({ decision: 'APPROVE', note: 'again' }).expect(409);
    });

    it('rejects a village as a duplicate: closes it, revokes its admins, and points to the original', async () => {
      const created = await ctx.http.post(`${API}/villages`).set(user.auth).send({ ...RAMPUR_TG, name: 'Rampoor', confirmNotDuplicate: true }).expect(201);
      const id = created.body.village.id;
      await ctx.http.post(`${API}/admin/village-reviews/${id}/resolve`).set(admin.auth).send({ decision: 'REJECT_AS_DUPLICATE', note: 'Same as Rampur' }).expect(400);
      await ctx.http
        .post(`${API}/admin/village-reviews/${id}/resolve`)
        .set(admin.auth)
        .send({ decision: 'REJECT_AS_DUPLICATE', duplicateOfVillageId: rampurId, note: 'Same as Rampur' })
        .expect(201);

      const asCreator = await ctx.http.get(`${API}/villages/${id}`).set(user.auth).expect(200);
      expect(asCreator.body).toMatchObject({ status: 'REJECTED_DUPLICATE', duplicateOfVillageId: rampurId });
      expect(asCreator.body.viewer.adminRole).toBeNull();
      await ctx.http.get(`${API}/villages/${id}`).expect(404); // hidden from the public
      const [c] = await ctx.ds.query(`SELECT status FROM village_duplicate_candidates WHERE village_id = $1 AND candidate_village_id = $2`, [id, rampurId]);
      expect(c.status).toBe('CONFIRMED_DUPLICATE');

      // The creator can now join the original village instead.
      await ctx.http.post(`${API}/villages/${rampurId}/join`).set(user.auth).send({}).expect(201);
    });

    it('lists possible duplicates of an existing village', async () => {
      const res = await ctx.http.get(`${API}/villages/${rampurId}/duplicate-check`).set(admin.auth).expect(200);
      expect(res.body.map((c: { village: { name: string } }) => c.village.name)).toContain('Ramapuram');
      await ctx.http.get(`${API}/villages/${rampurId}/duplicate-check`).set(owner.auth).expect(403);
    });
  });

  describe('ownership disputes (AC10)', () => {
    it('transfers ownership after review; only the platform can do it', async () => {
      const claimant = await login(ctx, { name: 'Real Organiser' });
      const created = await ctx.http
        .post(`${API}/villages/${rampurId}/admin-access-request`)
        .set(claimant.auth)
        .send({ type: 'OWNERSHIP_DISPUTE', reason: 'I am the long-time organiser of Rampur cricket.' })
        .expect(201);

      const list = await ctx.http.get(`${API}/admin/access-requests`).query({ type: 'OWNERSHIP_DISPUTE', status: 'PENDING' }).set(admin.auth).expect(200);
      expect(list.body.items[0]).toMatchObject({ id: created.body.id, currentOwnerDisplayName: 'Ravi Kumar', requester: { displayName: 'Real Organiser' } });

      await ctx.http
        .post(`${API}/admin/access-requests/${created.body.id}/resolve`)
        .set(admin.auth)
        .send({ decision: 'TRANSFER_OWNERSHIP', note: 'Verified with gram panchayat', keepPreviousOwnerAsAdmin: true })
        .expect(201);

      const admins = await ctx.http.get(`${API}/villages/${rampurId}/admins`).expect(200);
      expect(admins.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ displayName: 'Real Organiser', role: 'OWNER' }),
          expect.objectContaining({ displayName: 'Ravi Kumar', role: 'ADMIN' }),
        ]),
      );
      const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM village_admins WHERE village_id = $1 AND role = 'OWNER' AND revoked_at IS NULL`, [rampurId]);
      expect(n).toBe(1);
      await ctx.http.post(`${API}/admin/access-requests/${created.body.id}/resolve`).set(admin.auth).send({ decision: 'REJECT', note: 'again' }).expect(409);
    });
  });

  describe('user and village management', () => {
    it('masks phone numbers and finds users by full phone', async () => {
      const res = await ctx.http.get(`${API}/admin/users`).query({ q: user.phone }).set(admin.auth).expect(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].phoneMasked).toMatch(/^\+91\*+\d{4}$/);
      expect(JSON.stringify(res.body)).not.toContain(user.phone);
    });

    it('lists each user’s villages and filters people who are in no village', async () => {
      await login(ctx, { name: 'Newcomer Only' });
      const all = await ctx.http.get(`${API}/admin/users`).query({ limit: 50 }).set(admin.auth).expect(200);
      const byName = (n: string) => all.body.items.find((u: { fullName: string }) => u.fullName === n);
      expect(byName('Ravi Kumar').villages).toContain('Rampur');
      expect(byName('Newcomer Only').villages).toEqual([]);
      expect(byName('Newcomer Only').createdAt).toBeTruthy();

      const names = async (village: string) =>
        (await ctx.http.get(`${API}/admin/users`).query({ village, limit: 50 }).set(admin.auth).expect(200)).body.items.map((u: { fullName: string }) => u.fullName);
      const none = await names('NONE');
      expect(none).toEqual(expect.arrayContaining(['Newcomer Only', 'Platform Admin']));
      expect(none).not.toContain('Ravi Kumar');
      const any = await names('ANY');
      expect(any).toContain('Ravi Kumar');
      expect(any).not.toContain('Newcomer Only');
      await ctx.http.get(`${API}/admin/users`).query({ village: 'MAYBE' }).set(admin.auth).expect(400);
    });

    it('suspending a user revokes sessions and blocks login; reactivation restores access', async () => {
      const victim = await login(ctx, { name: 'Bad Actor' });
      await ctx.http.patch(`${API}/admin/users/${admin.id}/status`).set(admin.auth).send({ status: 'SUSPENDED', reason: 'self test' }).expect(403);
      await ctx.http.patch(`${API}/admin/users/${victim.id}/status`).set(admin.auth).send({ status: 'SUSPENDED', reason: 'Spam registrations' }).expect(200);
      await ctx.http.get(`${API}/auth/me`).set(victim.auth).expect(401);
      await ctx.ds.query(`UPDATE otp_verifications SET created_at = now() - interval '1 minute' WHERE phone_e164 = $1`, [victim.phone]);
      await ctx.http.post(`${API}/auth/send-otp`).send({ phone: victim.phone }).expect(200);
      const blocked = await ctx.http.post(`${API}/auth/verify-otp`).send({ phone: victim.phone, code: ctx.sms.lastCode(victim.phone) }).expect(403);
      expect(blocked.body.code).toBe('ACCOUNT_SUSPENDED');

      await ctx.http.patch(`${API}/admin/users/${victim.id}/status`).set(admin.auth).send({ status: 'ACTIVE', reason: 'Appeal accepted' }).expect(200);
      await ctx.ds.query(`UPDATE otp_verifications SET created_at = now() - interval '1 minute' WHERE phone_e164 = $1`, [victim.phone]);
      await login(ctx, { phone: victim.phone, name: null });
    });

    it('suspends and reactivates a village; suspended villages refuse members', async () => {
      const joiner = await login(ctx, { name: 'Joiner' });
      await ctx.http.patch(`${API}/admin/villages/${rampurId}/status`).set(admin.auth).send({ action: 'SUSPEND', reason: 'Under investigation' }).expect(200);
      expect((await ctx.http.post(`${API}/villages/${rampurId}/join`).set(joiner.auth).send({}).expect(409)).body.code).toBe('VILLAGE_NOT_ACCEPTING_MEMBERS');
      await ctx.http.patch(`${API}/admin/villages/${rampurId}/status`).set(admin.auth).send({ action: 'SUSPEND', reason: 'twice over' }).expect(409);
      await ctx.http.patch(`${API}/admin/villages/${rampurId}/status`).set(admin.auth).send({ action: 'REACTIVATE', reason: 'Cleared' }).expect(200);
      await ctx.http.post(`${API}/villages/${rampurId}/join`).set(joiner.auth).send({}).expect(201);
    });

    it('edits identity fields with duplicate protection', async () => {
      const other = await ctx.http.post(`${API}/villages`).set(owner.auth).send({ ...RAMPUR_TG, name: 'Alwala' }).expect(201);
      const clash = await ctx.http.patch(`${API}/admin/villages/${other.body.village.id}`).set(admin.auth).send({ name: 'Rampur' }).expect(409);
      expect(clash.body.code).toBe('VILLAGE_EXACT_DUPLICATE');
      const renamed = await ctx.http.patch(`${API}/admin/villages/${other.body.village.id}`).set(admin.auth).send({ name: 'Alwal' }).expect(200);
      expect(renamed.body.name).toBe('Alwal');
      const [audit] = await ctx.ds.query(`SELECT metadata FROM audit_logs WHERE action = 'VILLAGE_IDENTITY_UPDATED' AND entity_id = $1`, [other.body.village.id]);
      expect(audit.metadata.name).toEqual({ from: 'Alwala', to: 'Alwal' });
    });

    it('moves a village to another district and mandal using the official lists', async () => {
      const village = await ctx.http.post(`${API}/villages`).set(owner.auth).send({ ...RAMPUR_TG, name: 'Yerraram' }).expect(201);
      const url = `${API}/admin/villages/${village.body.village.id}`;
      const target = lgd('TG', 'Suryapet', 'Kodad');
      // The location changes as a whole.
      expect((await ctx.http.patch(url).set(admin.auth).send({ mandalCode: target.mandalCode }).expect(400)).body.code).toBe('INVALID_LOCATION');
      // A mandal that is not in the district.
      await ctx.http.patch(url).set(admin.auth).send({ districtCode: target.districtCode, mandalCode: RAMPUR_TG.mandalCode }).expect(400);
      const moved = await ctx.http.patch(url).set(admin.auth).send({ districtCode: target.districtCode, mandalCode: target.mandalCode }).expect(200);
      expect(moved.body).toMatchObject({ districtCode: target.districtCode, district: 'Suryapet', mandalCode: target.mandalCode, mandal: 'Kodad' });
      const [row] = await ctx.ds.query(`SELECT district_key, mandal_key FROM villages WHERE id = $1`, [village.body.village.id]);
      expect(row).toEqual({ district_key: 'suryapet', mandal_key: 'kodad' });
    });
  });

  describe('settings and audit', () => {
    it('validates settings and the new GPS radius takes effect', async () => {
      await ctx.http.patch(`${API}/admin/settings/duplicate.gpsRadiusKm`).set(admin.auth).send({ value: 500 }).expect(400);
      await ctx.http.patch(`${API}/admin/settings/unknown.key`).set(admin.auth).send({ value: 1 }).expect(404);

      await ctx.http.post(`${API}/villages`).set(owner.auth).send({ name: 'Bommalaramaram', ...lgd('TG', 'Yadadri Bhuvanagiri', 'Bommalaramaram'), latitude: 17.5, longitude: 78.8 }).expect(201);
      const probe = { name: 'Bommalaramaram', ...lgd('TG', 'Medchal Malkajgiri', 'Shamirpet'), latitude: '17.53', longitude: '78.8' };
      // ~3.3 km apart: flagged with the default 5 km radius...
      expect((await ctx.http.get(`${API}/villages/duplicate-check`).query(probe).set(user.auth).expect(200)).body.result).toBe('POSSIBLE_DUPLICATE');
      const updated = await ctx.http.patch(`${API}/admin/settings/duplicate.gpsRadiusKm`).set(admin.auth).send({ value: 1 }).expect(200);
      expect(updated.body.value).toBe(1);
      // ...but not with a 1 km radius.
      expect((await ctx.http.get(`${API}/villages/duplicate-check`).query(probe).set(user.auth).expect(200)).body.result).toBe('NO_MATCH');
    });

    it('records important actions in the audit log, filterable by entity', async () => {
      const res = await ctx.http.get(`${API}/admin/audit-logs`).query({ entityType: 'village', entityId: rampurId, limit: 50 }).set(admin.auth).expect(200);
      const actions = res.body.items.map((i: { action: string }) => i.action);
      expect(actions).toEqual(
        expect.arrayContaining(['VILLAGE_REGISTERED', 'VILLAGE_OWNERSHIP_DISPUTE_REPORTED', 'VILLAGE_ACCESS_REQUEST_TRANSFER_OWNERSHIP', 'VILLAGE_SUSPENDED', 'VILLAGE_REACTIVATED']),
      );
      expect(res.body.items[0].actor).toHaveProperty('displayName');
    });
  });

  it('never returns phone numbers of other users through village endpoints', async () => {
    const res = await ctx.http.get(`${API}/villages/${rampurId}/members`).set(admin.auth).expect(200);
    expect(JSON.stringify(res.body)).not.toMatch(/\+\d{10,}/);
    expect(nextPhone()).toMatch(/^\+9197\d{8}$/);
  });
});
