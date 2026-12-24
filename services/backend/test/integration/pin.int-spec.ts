import { API, createTestContext, login, nextPhone, resetData, TestContext } from './harness';

/** Sign up with an OTP once, then log in with mobile number + PIN. */
describe('PIN login (integration)', () => {
  let ctx: TestContext;
  const loginPin = (phone: string, pin: string, expect = 200) => ctx.http.post(`${API}/auth/login-pin`).send({ phone, pin }).expect(expect);

  beforeAll(async () => {
    ctx = await createTestContext({ OTP_RESEND_COOLDOWN_SECONDS: '0' }); // the same number logs in with an OTP more than once
    await resetData(ctx.ds);
  });
  afterAll(() => ctx.close());

  it('after an OTP sign-up the user sets a PIN, then logs in with mobile number + PIN (no SMS)', async () => {
    const u = await login(ctx, { name: 'Ravi Kumar' });
    expect((await ctx.http.get(`${API}/auth/me`).set(u.auth).expect(200)).body.user.pinSet).toBe(false);
    await ctx.http.post(`${API}/auth/pin`).set(u.auth).send({ pin: '2580' }).expect(200, { pinSet: true });
    expect((await ctx.http.get(`${API}/auth/me`).set(u.auth).expect(200)).body.user.pinSet).toBe(true);

    const sent = ctx.sms.sent.length;
    const res = await loginPin(u.phone.replace('+91', ''), '2580'); // without the country code too
    expect(res.body).toMatchObject({ accessToken: expect.any(String), refreshToken: expect.any(String), isNewUser: false, user: { id: u.id, pinSet: true } });
    expect(ctx.sms.sent.length).toBe(sent);
    await ctx.http.get(`${API}/auth/me`).set({ Authorization: `Bearer ${res.body.accessToken}` }).expect(200);
    const [row] = await ctx.ds.query(`SELECT pin_hash FROM users WHERE id = $1`, [u.id]);
    expect(row.pin_hash).toMatch(/^scrypt\$/);
    expect(row.pin_hash).not.toContain('2580');
    const [s] = await ctx.ds.query(`SELECT auth_method FROM user_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`, [u.id]);
    expect(s.auth_method).toBe('PIN');
  });

  it('refuses weak PINs and gives one answer for unknown numbers, missing PINs and wrong PINs', async () => {
    const u = await login(ctx);
    for (const pin of ['1111', '1234', '9876', '0123']) {
      expect((await ctx.http.post(`${API}/auth/pin`).set(u.auth).send({ pin }).expect(400)).body.code).toBe('WEAK_PIN');
    }
    await ctx.http.post(`${API}/auth/pin`).set(u.auth).send({ pin: '12a4' }).expect(400);
    const noPin = await loginPin(u.phone, '2580', 401);
    const unknown = await loginPin(nextPhone(), '2580', 401);
    await ctx.http.post(`${API}/auth/pin`).set(u.auth).send({ pin: '4826' }).expect(200);
    const wrong = await loginPin(u.phone, '4827', 401);
    for (const r of [noPin, unknown, wrong]) expect(r.body).toMatchObject({ code: 'INVALID_CREDENTIALS', message: noPin.body.message });
  });

  it('locks PIN login for 15 minutes after 5 wrong PINs; OTP login still works', async () => {
    const u = await login(ctx);
    await ctx.http.post(`${API}/auth/pin`).set(u.auth).send({ pin: '7391' }).expect(200);
    for (let i = 0; i < 5; i++) await loginPin(u.phone, '0000', 401);
    const locked = await loginPin(u.phone, '7391', 429); // even the right PIN
    expect(locked.body).toMatchObject({ code: 'PIN_LOCKED', details: { lockedUntil: expect.any(String) } });
    expect(locked.body.message).toMatch(/Try again in 15 minutes, or log in with an OTP/);
    await login(ctx, { phone: u.phone, name: null }); // OTP still works

    await ctx.ds.query(`UPDATE users SET pin_locked_until = now() - interval '1 second' WHERE id = $1`, [u.id]);
    await loginPin(u.phone, '7391');
    // A success resets the count: four more wrong PINs do not lock.
    for (let i = 0; i < 4; i++) await loginPin(u.phone, '0000', 401);
    await loginPin(u.phone, '7391');
  });

  it('changing the PIN needs the current PIN; a forgotten PIN is reset after an OTP login; other devices are signed out', async () => {
    const u = await login(ctx);
    await ctx.http.post(`${API}/auth/pin`).set(u.auth).send({ pin: '5172' }).expect(200);
    const pinSession = (await loginPin(u.phone, '5172')).body;
    const viaPin = { Authorization: `Bearer ${pinSession.accessToken}` };

    expect((await ctx.http.post(`${API}/auth/pin`).set(viaPin).send({ pin: '6283' }).expect(400)).body.code).toBe('CURRENT_PIN_REQUIRED');
    expect((await ctx.http.post(`${API}/auth/pin`).set(viaPin).send({ pin: '6283', currentPin: '9999' }).expect(401)).body.code).toBe('INVALID_CREDENTIALS');
    await ctx.http.post(`${API}/auth/pin`).set(viaPin).send({ pin: '6283', currentPin: '5172' }).expect(200);
    await loginPin(u.phone, '5172', 401);
    await loginPin(u.phone, '6283');
    // The first (OTP) session was signed out by the change; its refresh token no longer works.
    await ctx.http.post(`${API}/auth/refresh`).send({ refreshToken: u.refreshToken }).expect(401);

    // Forgot PIN: log in with an OTP, then set a new PIN without the old one.
    const again = await login(ctx, { phone: u.phone, name: null });
    await ctx.http.post(`${API}/auth/pin`).set(again.auth).send({ pin: '3947' }).expect(200);
    await loginPin(u.phone, '3947');
    // Only shortly after the OTP login.
    await ctx.ds.query(`UPDATE user_sessions SET created_at = now() - interval '16 minutes' WHERE id = (SELECT id FROM user_sessions WHERE user_id = $1 AND auth_method = 'OTP' ORDER BY created_at DESC LIMIT 1)`, [u.id]);
    expect((await ctx.http.post(`${API}/auth/pin`).set(again.auth).send({ pin: '4058' }).expect(400)).body.code).toBe('CURRENT_PIN_REQUIRED');

    const audit = await ctx.ds.query(`SELECT action FROM audit_logs WHERE actor_user_id = $1 AND action LIKE 'USER_PIN%' ORDER BY created_at`, [u.id]);
    expect(audit.map((a: { action: string }) => a.action)).toEqual(['USER_PIN_SET', 'USER_PIN_CHANGED', 'USER_PIN_CHANGED']);
  });

  it('when the SMS cannot be sent, says so and lets the user try again at once', async () => {
    const phone = nextPhone();
    ctx.sms.failNext = true;
    const r = await ctx.http.post(`${API}/auth/send-otp`).send({ phone }).expect(503);
    expect(r.body).toMatchObject({ code: 'SMS_UNAVAILABLE', message: 'We could not send the code right now. Please try again in a minute.' });
    // The unsent code is forgotten, so the resend wait (counted from the last code) does not apply.
    expect((await ctx.ds.query(`SELECT count(*)::int AS n FROM otp_verifications WHERE phone_e164 = $1`, [phone]))[0].n).toBe(0);
    await login(ctx, { phone });
  });

  it('suspended accounts cannot log in with a PIN', async () => {
    const u = await login(ctx);
    await ctx.http.post(`${API}/auth/pin`).set(u.auth).send({ pin: '8024' }).expect(200);
    await ctx.ds.query(`UPDATE users SET status = 'SUSPENDED' WHERE id = $1`, [u.id]);
    expect((await loginPin(u.phone, '8024', 403)).body.code).toBe('ACCOUNT_SUSPENDED');
  });
});
