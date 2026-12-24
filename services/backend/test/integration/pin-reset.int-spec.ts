import { API, createTestContext, makeSuperAdmin, nextPhone, RAMPUR_TG, resetData, TestContext } from './harness';

interface Account {
  id: string;
  phone: string;
  auth: { Authorization: string };
  refreshToken: string;
}

/** PHONE_VERIFICATION=none: sign up with number + name + PIN; a forgotten PIN is reset with a code from an admin. */
describe('Sign-up without SMS and admin PIN resets (integration)', () => {
  let ctx: TestContext;
  let villageId: string;
  let owner: Account;
  let admin: Account;
  let admin2: Account;
  let member: Account;
  let outsider: Account;

  async function signup(name: string, pin = '2580'): Promise<Account> {
    const phone = nextPhone();
    const r = await ctx.http.post(`${API}/auth/signup`).send({ phone, fullName: name, pin }).expect(201);
    return { id: r.body.user.id, phone, auth: { Authorization: `Bearer ${r.body.accessToken}` }, refreshToken: r.body.refreshToken };
  }
  const loginPin = (phone: string, pin: string, expect = 200) => ctx.http.post(`${API}/auth/login-pin`).send({ phone, pin }).expect(expect);
  const issue = (by: Account, target: Account, expect = 200) => ctx.http.post(`${API}/villages/${villageId}/members/${target.id}/pin-reset`).set(by.auth).expect(expect);
  const redeem = (phone: string, code: string, pin: string, expect = 200) => ctx.http.post(`${API}/auth/reset-pin`).send({ phone, code, pin }).expect(expect);

  async function joinVillage(u: Account) {
    const m = await ctx.http.post(`${API}/villages/${villageId}/join`).set(u.auth).send({}).expect(201);
    await ctx.http.patch(`${API}/villages/${villageId}/members/${m.body.membershipId}`).set(owner.auth).send({ action: 'APPROVE' }).expect(200);
  }

  beforeAll(async () => {
    ctx = await createTestContext({ PHONE_VERIFICATION: 'none' });
    await resetData(ctx.ds);
    owner = await signup('Village Owner');
    villageId = (await ctx.http.post(`${API}/villages`).set(owner.auth).send(RAMPUR_TG).expect(201)).body.village.id;
    admin = await signup('Village Admin');
    admin2 = await signup('Second Admin');
    member = await signup('Plain Member');
    outsider = await signup('Outside Person');
    for (const u of [admin, admin2, member]) await joinVillage(u);
    for (const u of [admin, admin2]) await ctx.http.post(`${API}/villages/${villageId}/admins`).set(owner.auth).send({ userId: u.id }).expect(201);
  });
  afterAll(() => ctx.close());

  it('signs up with number, name and PIN; no SMS routes; a registered number cannot be claimed', async () => {
    expect((await ctx.http.get(`${API}/auth/options`).expect(200)).body).toEqual({ phoneVerification: 'none' });
    expect((await ctx.http.post(`${API}/auth/send-otp`).send({ phone: nextPhone() }).expect(403)).body.code).toBe('PHONE_VERIFICATION_OFF');
    expect(ctx.sms.sent).toHaveLength(0);

    const me = (await ctx.http.get(`${API}/auth/me`).set(member.auth).expect(200)).body.user;
    expect(me).toMatchObject({ fullName: 'Plain Member', profileComplete: true, pinSet: true });
    await loginPin(member.phone, '2580');

    expect((await ctx.http.post(`${API}/auth/signup`).send({ phone: member.phone, fullName: 'Someone Else', pin: '4826' }).expect(409)).body.code).toBe('PHONE_REGISTERED');
    // An account made earlier without a PIN (e.g. by OTP) cannot be claimed by signing up either.
    const old = nextPhone();
    await ctx.ds.query(`INSERT INTO users (phone_e164, status) VALUES ($1, 'ACTIVE')`, [old]);
    expect((await ctx.http.post(`${API}/auth/signup`).send({ phone: old, fullName: 'Claimer', pin: '4826' }).expect(409)).body.code).toBe('PHONE_REGISTERED');
    expect((await ctx.http.post(`${API}/auth/signup`).send({ phone: nextPhone(), fullName: 'Weak Pin', pin: '1234' }).expect(400)).body.code).toBe('WEAK_PIN');
    await ctx.http.post(`${API}/auth/signup`).send({ phone: nextPhone(), fullName: 'R2D2', pin: '4826' }).expect(400);
    // Changing the number needs SMS, which is off.
    expect((await ctx.http.post(`${API}/users/me/phone/send-otp`).set(member.auth).send({ phone: nextPhone() }).expect(403)).body.code).toBe('PHONE_VERIFICATION_OFF');
  });

  it('a village admin gives a forgetful member a one-time code; the member sets a new PIN with it', async () => {
    const issued = (await issue(admin, member)).body;
    expect(issued).toMatchObject({ code: expect.stringMatching(/^\d{6}$/), userId: member.id, displayName: 'Plain Member', expiresAt: expect.any(String) });
    expect(new Date(issued.expiresAt).getTime() - Date.now()).toBeGreaterThan(23 * 3_600_000);

    const r = await redeem(member.phone, issued.code, '4826');
    expect(r.body).toMatchObject({ accessToken: expect.any(String), user: { id: member.id, pinSet: true } });
    await loginPin(member.phone, '2580', 401);
    await loginPin(member.phone, '4826');
    // Old devices are signed out; the code works only once.
    await ctx.http.post(`${API}/auth/refresh`).send({ refreshToken: member.refreshToken }).expect(401);
    await redeem(member.phone, issued.code, '5937', 401);
    member = { ...member, auth: { Authorization: `Bearer ${r.body.accessToken}` }, refreshToken: r.body.refreshToken };
  });

  it('wrong codes: 5 tries cancel the code; only the newest code works; codes fit only their own account', async () => {
    const first = (await issue(admin, member)).body.code;
    const second = (await issue(admin, member)).body.code;
    if (first !== second) await redeem(member.phone, first, '5937', 401); // replaced by the newer code
    expect((await redeem(outsider.phone, second, '5937', 401)).body.code).toBe('INVALID_CREDENTIALS'); // another account

    const wrong = second === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await redeem(member.phone, wrong, '5937', 401);
    await redeem(member.phone, second, '5937', 401); // cancelled after 5 wrong tries
    const third = (await issue(admin, member)).body.code;
    await ctx.ds.query(`UPDATE pin_reset_codes SET expires_at = now() - interval '1 minute' WHERE used_at IS NULL AND invalidated_at IS NULL`);
    await redeem(member.phone, third, '5937', 401); // expired
    expect((await redeem(member.phone, '12345', '5937', 400)).body.code).toBe('VALIDATION_FAILED');
  });

  it('who may reset whom: nobody can take over someone above them', async () => {
    await issue(member, admin, 403); // not an admin
    await issue(admin, owner, 403); // the owner: platform admin only
    await issue(admin, admin2, 403); // another admin: the owner only
    await issue(admin, admin, 403); // yourself: change it on your profile
    await issue(admin, outsider, 404); // not in this village
    await issue(owner, admin2); // the owner may reset admins
    await issue(owner, owner, 403);

    const platform = await signup('Platform Admin');
    await makeSuperAdmin(ctx, platform.id);
    await issue(admin, platform, 404); // not a member, and above them anyway
    const code = (await ctx.http.post(`${API}/admin/users/${owner.id}/pin-reset`).set(platform.auth).expect(201)).body.code;
    await redeem(owner.phone, code, '6153');
    await loginPin(owner.phone, '6153');
    await ctx.http.post(`${API}/admin/users/${owner.id}/pin-reset`).set(member.auth).expect(403);

    const audit = await ctx.ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'USER_PIN_RESET_CODE_ISSUED'`);
    expect(audit[0].n).toBeGreaterThanOrEqual(6);
  });
});
