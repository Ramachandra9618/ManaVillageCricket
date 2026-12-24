import { API, createTestContext, lgd, login, RAMPUR_TG, resetData, TestContext, TestUser } from './harness';

describe('Village registration, identity & membership (integration)', () => {
  let ctx: TestContext;
  let owner: TestUser;
  let other: TestUser;
  let rampurId: string;

  beforeAll(async () => {
    ctx = await createTestContext();
    await resetData(ctx.ds);
    owner = await login(ctx, { name: 'Ravi Kumar' });
    other = await login(ctx, { name: 'Suresh Reddy' });
  });
  afterAll(() => ctx.close());

  const register = (user: TestUser, body: Record<string, unknown>) => ctx.http.post(`${API}/villages`).set(user.auth).send(body);

  describe('reference lists (LGD)', () => {
    it('lists the districts of a state and the mandals of a district, publicly and cacheably', async () => {
      const districts = await ctx.http.get(`${API}/reference/states/tg/districts`).expect(200);
      expect(districts.headers['cache-control']).toContain('max-age');
      expect(districts.body).toHaveLength(33); // Telangana after the 2016 and 2019 reorganisations
      expect(districts.body).toContainEqual({ code: RAMPUR_TG.districtCode, name: 'Nalgonda' });
      const names = districts.body.map((d: { name: string }) => d.name);
      expect(names).toEqual([...names].sort());

      const mandals = await ctx.http.get(`${API}/reference/districts/${RAMPUR_TG.districtCode}/mandals`).expect(200);
      expect(mandals.body).toContainEqual({ code: RAMPUR_TG.mandalCode, name: 'Miryalaguda' });
      expect(mandals.body.length).toBeGreaterThan(20);
    });

    it('rejects unknown states and districts', async () => {
      expect((await ctx.http.get(`${API}/reference/states/XX/districts`).expect(404)).body.code).toBe('NOT_FOUND');
      await ctx.http.get(`${API}/reference/districts/99999999/mandals`).expect(404);
      await ctx.http.get(`${API}/reference/districts/abc/mandals`).expect(400);
    });
  });

  describe('registration', () => {
    it('requires authentication and a completed profile', async () => {
      await ctx.http.post(`${API}/villages`).send(RAMPUR_TG).expect(401);
      const nameless = await login(ctx, { name: null });
      const res = await register(nameless, RAMPUR_TG).expect(400);
      expect(res.body.code).toBe('PROFILE_INCOMPLETE');
    });

    it('validates input (state code, PIN, GPS pair, unknown fields)', async () => {
      expect((await register(owner, { ...RAMPUR_TG, stateCode: 'XX' }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      await register(owner, { ...RAMPUR_TG, pinCode: '012345' }).expect(400);
      await register(owner, { ...RAMPUR_TG, latitude: 17.1 }).expect(400);
      await register(owner, { ...RAMPUR_TG, latitude: 95, longitude: 79 }).expect(400);
      await register(owner, { ...RAMPUR_TG, status: 'ACTIVE' }).expect(400);
      await register(owner, { ...RAMPUR_TG, name: 'R' }).expect(400);
      await register(owner, { name: 'Rampur', stateCode: 'TG', district: 'Nalgonda', mandal: 'Miryalaguda' }).expect(400); // free text is no longer accepted
    });

    it('accepts only a district of the chosen state and a mandal of the chosen district', async () => {
      const guntur = lgd('AP', 'Guntur', 'Tenali');
      // District from another state.
      const wrongState = await register(owner, { ...RAMPUR_TG, districtCode: guntur.districtCode, mandalCode: guntur.mandalCode }).expect(400);
      expect(wrongState.body.code).toBe('INVALID_LOCATION');
      // Mandal from another district of the same state.
      const kodad = lgd('TG', 'Suryapet', 'Kodad');
      expect((await register(owner, { ...RAMPUR_TG, mandalCode: kodad.mandalCode }).expect(400)).body.code).toBe('INVALID_LOCATION');
      // Codes that do not exist.
      expect((await register(owner, { ...RAMPUR_TG, mandalCode: 99999999 }).expect(400)).body.code).toBe('INVALID_LOCATION');
      const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM villages`);
      expect(n).toBe(0);
    });

    it('registers a genuine new village; the creator becomes owner and approved member (AC2, AC3)', async () => {
      const res = await register(owner, { ...RAMPUR_TG, pinCode: '508207', gramPanchayat: 'Rampur GP' }).expect(201);
      expect(res.body.outcome).toBe('CREATED');
      expect(res.body.village).toMatchObject({
        name: 'Rampur',
        stateCode: 'TG',
        stateName: 'Telangana',
        districtCode: RAMPUR_TG.districtCode,
        district: 'Nalgonda', // official names come from the LGD lists
        mandalCode: RAMPUR_TG.mandalCode,
        mandal: 'Miryalaguda',
        status: 'ACTIVE',
      });
      rampurId = res.body.village.id;

      const detail = await ctx.http.get(`${API}/villages/${rampurId}`).set(owner.auth).expect(200);
      expect(detail.body.viewer).toMatchObject({ adminRole: 'OWNER', membershipStatus: 'APPROVED', canManage: true });
      expect(detail.body.admins).toEqual([{ userId: owner.id, displayName: 'Ravi Kumar', role: 'OWNER' }]);
      expect(detail.body.memberCount).toBe(1);

      const [req] = await ctx.ds.query(`SELECT outcome FROM village_registration_requests WHERE village_id = $1`, [rampurId]);
      expect(req.outcome).toBe('CREATED');
      const [audit] = await ctx.ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'VILLAGE_REGISTERED' AND entity_id = $1`, [rampurId]);
      expect(audit.n).toBe(1);
    });

    it('blocks an exact duplicate (same normalised name + location) and shows the existing village (AC4, AC7)', async () => {
      const res = await register(other, { ...RAMPUR_TG, name: '  RAMPUR village ', stateCode: 'tg' }).expect(409);
      expect(res.body.code).toBe('VILLAGE_EXACT_DUPLICATE');
      expect(res.body.details.existingVillage).toMatchObject({
        id: rampurId,
        name: 'Rampur',
        stateName: 'Telangana',
        district: 'Nalgonda',
        mandal: 'Miryalaguda',
        ownerDisplayName: 'Ravi Kumar',
        memberCount: 1,
      });
      expect(res.body.details.actions).toEqual(['REQUEST_MEMBERSHIP', 'REQUEST_ADMIN_ACCESS', 'REPORT_OWNERSHIP_ISSUE']);
      // Never leak private contact details.
      expect(JSON.stringify(res.body)).not.toContain(owner.phone);
      expect(JSON.stringify(res.body)).not.toMatch(/\+91/);

      const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM villages WHERE name_key = 'rampur' AND state_code = 'TG' AND district_key = 'nalgonda'`);
      expect(n).toBe(1);
      const [req] = await ctx.ds.query(`SELECT outcome, matched_village_id FROM village_registration_requests WHERE requested_by = $1`, [other.id]);
      expect(req).toEqual({ outcome: 'BLOCKED_EXACT_DUPLICATE', matched_village_id: rampurId });
    });

    it('allows the same name in a different state or district (AC5)', async () => {
      const ap = await register(other, { name: 'Rampur', ...lgd('AP', 'Guntur', 'Tenali') }).expect(201);
      expect(ap.body.village.status).toBe('ACTIVE');
      const otherDistrict = await register(other, { name: 'Rampur', ...lgd('TG', 'Suryapet', 'Kodad') }).expect(201);
      expect(otherDistrict.body.outcome).toBe('CREATED');
    });

    it('warns on similar spellings in the same mandal instead of rejecting, then accepts for review on confirmation (AC6)', async () => {
      const base = lgd('TG', 'Nalgonda', 'Nakrekal');
      await register(owner, { name: 'Kothapalli', ...base }).expect(201);

      const warn = await register(other, { name: 'Kotapalli', ...base }).expect(409);
      expect(warn.body.code).toBe('VILLAGE_POSSIBLE_DUPLICATE');
      expect(warn.body.details.candidates[0].village.name).toBe('Kothapalli');
      expect(warn.body.details.candidates[0].reasons).toEqual(expect.arrayContaining(['PHONETIC_MATCH', 'SAME_MANDAL']));

      const confirmed = await register(other, { name: 'Kotapalli', ...base, confirmNotDuplicate: true }).expect(201);
      expect(confirmed.body.outcome).toBe('SUBMITTED_FOR_REVIEW');
      expect(confirmed.body.village.status).toBe('PENDING_REVIEW');
      const candidates = await ctx.ds.query(`SELECT status, reasons FROM village_duplicate_candidates WHERE village_id = $1`, [confirmed.body.village.id]);
      expect(candidates).toHaveLength(1);
      expect(candidates[0].status).toBe('OPEN');

      const history = await ctx.ds.query(`SELECT outcome FROM village_registration_requests WHERE requested_by = $1 AND name_key = 'kotapalli' ORDER BY created_at`, [other.id]);
      expect(history.map((h: { outcome: string }) => h.outcome)).toEqual(['WARNED_POSSIBLE_DUPLICATE', 'SUBMITTED_FOR_REVIEW']);
    });

    it('warns for Rampur vs Ramapuram in the same mandal', async () => {
      const res = await register(other, { ...RAMPUR_TG, name: 'Ramapuram' }).expect(409);
      expect(res.body.code).toBe('VILLAGE_POSSIBLE_DUPLICATE');
      expect(res.body.details.candidates[0].village.id).toBe(rampurId);
    });

    it('does not warn for a clearly different name in the same mandal', async () => {
      const res = await register(other, { ...RAMPUR_TG, name: 'Venkatadripalem' }).expect(201);
      expect(res.body.outcome).toBe('CREATED');
    });

    it('uses GPS proximity as supporting evidence across administrative boundaries, never on its own', async () => {
      await register(owner, { name: 'Chityal', ...lgd('TG', 'Nalgonda', 'Chityal'), latitude: 17.2335, longitude: 79.1322 }).expect(201);

      // Similar name ~1.5 km away but filed under a different (new) district: warning.
      const near = await register(other, { name: 'Chityala', ...lgd('TG', 'Yadadri Bhuvanagiri', 'Ramannapet'), latitude: 17.245, longitude: 79.14 }).expect(409);
      expect(near.body.details.candidates[0].reasons).toEqual(expect.arrayContaining(['NEARBY_GPS']));
      expect(near.body.details.candidates[0].distanceKm).toBeLessThan(5);

      // Same similar name far away (~100 km): no warning.
      const far = await register(other, { name: 'Chityala', ...lgd('TG', 'Hanumakonda', 'Parkal'), latitude: 18.2, longitude: 79.7 }).expect(201);
      expect(far.body.outcome).toBe('CREATED');

      // Very close but a completely different name: GPS alone never flags.
      const different = await register(other, { name: 'Gundrampalle', ...lgd('TG', 'Nalgonda', 'Narketpally'), latitude: 17.234, longitude: 79.133 }).expect(201);
      expect(different.body.outcome).toBe('CREATED');
    });

    it('duplicate-check endpoint reports EXACT / POSSIBLE / NO_MATCH without writing', async () => {
      const q = (params: Record<string, string | number>) => ctx.http.get(`${API}/villages/duplicate-check`).query(params).set(other.auth).expect(200);
      expect((await q(RAMPUR_TG)).body.result).toBe('EXACT_DUPLICATE');
      expect((await q({ ...RAMPUR_TG, name: 'Ramapuram' })).body.result).toBe('POSSIBLE_DUPLICATE');
      expect((await q({ ...RAMPUR_TG, name: 'Sreenivasanagar' })).body.result).toBe('NO_MATCH');
      const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM village_registration_requests WHERE name_key = 'sreenivasanagar'`);
      expect(n).toBe(0);
    });

    it('lets exactly one of several concurrent identical registrations succeed', async () => {
      const users = await Promise.all([1, 2, 3, 4, 5].map((i) => login(ctx, { name: `Racer ${'abcde'[i - 1]}` })));
      const body = { name: 'Peddapuram', ...lgd('AP', 'Kakinada', 'Peddapuram') };
      const results = await Promise.all(users.map((u) => register(u, body)));
      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([201, 409, 409, 409, 409]);
      results.filter((r) => r.status === 409).forEach((r) => expect(r.body.code).toBe('VILLAGE_EXACT_DUPLICATE'));
      const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM villages WHERE name_key = 'peddapuram'`);
      expect(n).toBe(1);
    });
  });

  describe('search and public details', () => {
    it('is public and tolerant of spelling variations', async () => {
      const res = await ctx.http.get(`${API}/villages`).query({ q: 'kotapali' }).expect(200);
      expect(res.body.items.map((v: { name: string }) => v.name)).toEqual(expect.arrayContaining(['Kothapalli']));
      const byState = await ctx.http.get(`${API}/villages`).query({ stateCode: 'AP', limit: 50 }).expect(200);
      expect(byState.body.items.every((v: { stateCode: string }) => v.stateCode === 'AP')).toBe(true);
      const byMandal = await ctx.http.get(`${API}/villages`).query({ districtCode: RAMPUR_TG.districtCode, mandalCode: RAMPUR_TG.mandalCode }).expect(200);
      expect(byMandal.body.items.length).toBeGreaterThan(0);
      expect(byMandal.body.items.every((v: { mandal: string }) => v.mandal === 'Miryalaguda')).toBe(true);
      const detail = await ctx.http.get(`${API}/villages/${rampurId}`).expect(200);
      expect(detail.body.viewer).toBeNull();
      expect(detail.body.name).toBe('Rampur');
      await ctx.http.get(`${API}/villages/not-a-uuid`).expect(400);
      await ctx.http.get(`${API}/villages/00000000-0000-4000-8000-000000000000`).expect(404);
    });

    it('lists the states reference data', async () => {
      const res = await ctx.http.get(`${API}/reference/states`).expect(200);
      expect(res.body).toHaveLength(36);
    });
  });

  describe('membership (AC8)', () => {
    let membershipId: string;

    it('lets a user request membership once', async () => {
      const res = await ctx.http.post(`${API}/villages/${rampurId}/join`).set(other.auth).send({ message: 'I play on Sundays' }).expect(201);
      expect(res.body.status).toBe('PENDING');
      membershipId = res.body.membershipId;
      const again = await ctx.http.post(`${API}/villages/${rampurId}/join`).set(other.auth).send({}).expect(409);
      expect(again.body.code).toBe('MEMBERSHIP_EXISTS');
      const mine = await ctx.http.get(`${API}/users/me/villages`).set(other.auth).expect(200);
      expect(mine.body.find((v: { village: { id: string } }) => v.village.id === rampurId).membershipStatus).toBe('PENDING');
    });

    it('only village admins can see and decide pending requests', async () => {
      await ctx.http.get(`${API}/villages/${rampurId}/members`).query({ status: 'PENDING' }).set(other.auth).expect(403);
      const pending = await ctx.http.get(`${API}/villages/${rampurId}/members`).query({ status: 'PENDING' }).set(owner.auth).expect(200);
      expect(pending.body.items).toHaveLength(1);
      expect(pending.body.items[0]).toMatchObject({ membershipId, requestMessage: 'I play on Sundays', user: { displayName: 'Suresh Reddy' } });
      expect(JSON.stringify(pending.body)).not.toContain(other.phone);

      await ctx.http.patch(`${API}/villages/${rampurId}/members/${membershipId}`).set(other.auth).send({ action: 'APPROVE' }).expect(403);
      const approved = await ctx.http.patch(`${API}/villages/${rampurId}/members/${membershipId}`).set(owner.auth).send({ action: 'APPROVE', note: 'Welcome' }).expect(200);
      expect(approved.body.status).toBe('APPROVED');
      const invalid = await ctx.http.patch(`${API}/villages/${rampurId}/members/${membershipId}`).set(owner.auth).send({ action: 'REJECT' }).expect(409);
      expect(invalid.body.code).toBe('INVALID_STATE_TRANSITION');

      const members = await ctx.http.get(`${API}/villages/${rampurId}/members`).set(other.auth).expect(200);
      expect(members.body.items.map((m: { user: { displayName: string } }) => m.user.displayName).sort()).toEqual(['Ravi Kumar', 'Suresh Reddy']);
      expect(members.body.items[0].requestMessage).toBeUndefined(); // private fields only for admins
    });

    it('rejects membership requests for villages awaiting review', async () => {
      const [pending] = await ctx.ds.query(`SELECT id FROM villages WHERE status = 'PENDING_REVIEW' LIMIT 1`);
      const res = await ctx.http.post(`${API}/villages/${pending.id}/join`).set(owner.auth).send({}).expect(409);
      expect(res.body.code).toBe('VILLAGE_NOT_ACCEPTING_MEMBERS');
    });

    it('owner cannot leave; members can leave and re-request (history kept)', async () => {
      expect((await ctx.http.post(`${API}/villages/${rampurId}/leave`).set(owner.auth).expect(409)).body.code).toBe('OWNER_CANNOT_LEAVE');
      await ctx.http.post(`${API}/villages/${rampurId}/leave`).set(other.auth).expect(204);
      await ctx.http.post(`${API}/villages/${rampurId}/join`).set(other.auth).send({}).expect(201);
      const rows = await ctx.ds.query(`SELECT status FROM village_members WHERE village_id = $1 AND user_id = $2 ORDER BY requested_at`, [rampurId, other.id]);
      expect(rows.map((r: { status: string }) => r.status)).toEqual(['LEFT', 'PENDING']);
      const [open] = await ctx.ds.query(`SELECT id FROM village_members WHERE village_id = $1 AND user_id = $2 AND status = 'PENDING'`, [rampurId, other.id]);
      await ctx.http.patch(`${API}/villages/${rampurId}/members/${open.id}`).set(owner.auth).send({ action: 'APPROVE' }).expect(200);
    });
  });

  describe('authorisation of village edits (AC9)', () => {
    it('non-admins cannot edit; admins edit descriptive fields; identity fields need a Platform Admin', async () => {
      const outsider = await login(ctx, { name: 'Outsider' });
      expect((await ctx.http.patch(`${API}/villages/${rampurId}`).set(outsider.auth).send({ description: 'hacked' }).expect(403)).body.code).toBe('FORBIDDEN');
      await ctx.http.patch(`${API}/villages/${rampurId}`).set(other.auth).send({ description: 'member edit' }).expect(403);
      await ctx.http.patch(`${API}/villages/${rampurId}`).send({ description: 'anon' }).expect(401);

      const ok = await ctx.http.patch(`${API}/villages/${rampurId}`).set(owner.auth).send({ description: 'Cricket every Sunday', latitude: 16.87, longitude: 79.56 }).expect(200);
      expect(ok.body).toMatchObject({ description: 'Cricket every Sunday', latitude: 16.87, longitude: 79.56 });
      await ctx.http.patch(`${API}/villages/${rampurId}`).set(owner.auth).send({ name: 'Rampur Kalan' }).expect(403);

      const [audit] = await ctx.ds.query(`SELECT metadata FROM audit_logs WHERE action = 'VILLAGE_UPDATED' AND entity_id = $1`, [rampurId]);
      expect(audit.metadata.description).toEqual({ from: null, to: 'Cricket every Sunday' });
    });
  });

  describe('village admins and access requests', () => {
    it('admins can promote approved members only; only the owner can remove admins; the owner cannot be removed', async () => {
      const outsider = await login(ctx, { name: 'Not Member' });
      await ctx.http.post(`${API}/villages/${rampurId}/admins`).set(owner.auth).send({ userId: outsider.id }).expect(400);
      await ctx.http.post(`${API}/villages/${rampurId}/admins`).set(other.auth).send({ userId: other.id }).expect(403);
      const admins = await ctx.http.post(`${API}/villages/${rampurId}/admins`).set(owner.auth).send({ userId: other.id }).expect(201);
      expect(admins.body.map((a: { role: string }) => a.role).sort()).toEqual(['ADMIN', 'OWNER']);

      // An ADMIN cannot remove the owner, nor take over ownership.
      await ctx.http.delete(`${API}/villages/${rampurId}/admins/${owner.id}`).set(other.auth).expect(403);
      expect((await ctx.http.delete(`${API}/villages/${rampurId}/admins/${owner.id}`).set(owner.auth).expect(409)).body.code).toBe('LAST_ADMIN');
      await ctx.http.delete(`${API}/villages/${rampurId}/admins/${other.id}`).set(owner.auth).expect(200);
    });

    it('admin-access requests go to village admins; ownership disputes are hidden from them', async () => {
      const requester = await login(ctx, { name: 'Kiran Rao' });
      const disputer = await login(ctx, { name: 'Mahesh Goud' });
      const access = await ctx.http
        .post(`${API}/villages/${rampurId}/admin-access-request`)
        .set(requester.auth)
        .send({ type: 'ADMIN_ACCESS', reason: 'I organise the weekend tournament.' })
        .expect(201);
      await ctx.http.post(`${API}/villages/${rampurId}/admin-access-request`).set(requester.auth).send({ type: 'ADMIN_ACCESS', reason: 'Second request again' }).expect(409);
      await ctx.http
        .post(`${API}/villages/${rampurId}/admin-access-request`)
        .set(disputer.auth)
        .send({ type: 'OWNERSHIP_DISPUTE', reason: 'This village was registered by someone outside the village.' })
        .expect(201);

      const visible = await ctx.http.get(`${API}/villages/${rampurId}/access-requests`).set(owner.auth).expect(200);
      expect(visible.body.map((r: { type: string }) => r.type)).toEqual(['ADMIN_ACCESS']);
      await ctx.http.get(`${API}/villages/${rampurId}/access-requests`).set(requester.auth).expect(403);

      await ctx.http.patch(`${API}/villages/${rampurId}/access-requests/${access.body.id}`).set(owner.auth).send({ action: 'APPROVE' }).expect(200);
      const detail = await ctx.http.get(`${API}/villages/${rampurId}`).set(requester.auth).expect(200);
      expect(detail.body.viewer).toMatchObject({ adminRole: 'ADMIN', membershipStatus: 'APPROVED' });

      const [dispute] = await ctx.ds.query(`SELECT id FROM village_access_requests WHERE type = 'OWNERSHIP_DISPUTE' AND village_id = $1`, [rampurId]);
      await ctx.http.patch(`${API}/villages/${rampurId}/access-requests/${dispute.id}`).set(owner.auth).send({ action: 'REJECT' }).expect(403);
    });
  });
});
