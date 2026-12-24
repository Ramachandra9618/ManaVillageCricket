import { API, createTestContext, login, nextPhone, resetData, TestContext } from './harness';

describe('Authentication & user accounts (integration)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
    await resetData(ctx.ds);
  });
  afterAll(() => ctx.close());

  describe('OTP', () => {
    it('rejects invalid phone numbers', async () => {
      const res = await ctx.http.post(`${API}/auth/send-otp`).send({ phone: '12345' }).expect(400);
      expect(res.body.code).toBe('INVALID_PHONE');
    });

    it('normalises Indian numbers without country code and stores only a hash of the OTP', async () => {
      const res = await ctx.http.post(`${API}/auth/send-otp`).send({ phone: '98480 22338' }).expect(200);
      expect(res.body.phone).toBe('+919848022338');
      expect(res.body.devOtp).toBeUndefined(); // dev echo disabled in tests
      const code = ctx.sms.lastCode('+919848022338');
      const [row] = await ctx.ds.query(`SELECT code_hash FROM otp_verifications WHERE phone_e164 = '+919848022338'`);
      expect(row.code_hash).toHaveLength(64);
      expect(row.code_hash).not.toContain(code);
    });

    it('accepts international numbers', async () => {
      const res = await ctx.http.post(`${API}/auth/send-otp`).send({ phone: '+44 7911 123456' }).expect(200);
      expect(res.body.phone).toBe('+447911123456');
    });

    it('enforces a resend cooldown', async () => {
      const phone = nextPhone();
      await ctx.http.post(`${API}/auth/send-otp`).send({ phone }).expect(200);
      const res = await ctx.http.post(`${API}/auth/send-otp`).send({ phone }).expect(429);
      expect(res.body.code).toBe('OTP_COOLDOWN');
      expect(res.body.details.retryAfterSeconds).toBeGreaterThan(0);
    });

    it('enforces an hourly quota per phone', async () => {
      const phone = nextPhone();
      // Five earlier sends, each outside the cooldown window.
      for (let i = 1; i <= 5; i++) {
        await ctx.ds.query(
          `INSERT INTO otp_verifications (phone_e164, purpose, code_hash, expires_at, max_attempts, created_at, invalidated_at)
           VALUES ($1, 'LOGIN', repeat('0', 64), now(), 5, now() - ($2 || ' minutes')::interval, now())`,
          [phone, String(i * 5)],
        );
      }
      const res = await ctx.http.post(`${API}/auth/send-otp`).send({ phone }).expect(429);
      expect(res.body.code).toBe('OTP_QUOTA_EXCEEDED');
    });

    it('rejects a wrong code, counts attempts, and burns the OTP after the limit', async () => {
      const phone = nextPhone();
      await ctx.http.post(`${API}/auth/send-otp`).send({ phone }).expect(200);
      const good = ctx.sms.lastCode(phone);
      const bad = good === '000000' ? '111111' : '000000';

      const first = await ctx.http.post(`${API}/auth/verify-otp`).send({ phone, code: bad }).expect(401);
      expect(first.body.code).toBe('OTP_INVALID');
      expect(first.body.details.remainingAttempts).toBe(4);
      for (let i = 0; i < 3; i++) await ctx.http.post(`${API}/auth/verify-otp`).send({ phone, code: bad }).expect(401);
      const last = await ctx.http.post(`${API}/auth/verify-otp`).send({ phone, code: bad }).expect(401);
      expect(last.body.code).toBe('OTP_ATTEMPTS_EXCEEDED');

      // Even the correct code no longer works.
      const after = await ctx.http.post(`${API}/auth/verify-otp`).send({ phone, code: good }).expect(401);
      expect(after.body.code).toBe('OTP_INVALID');
    });

    it('rejects an expired OTP', async () => {
      const phone = nextPhone();
      await ctx.http.post(`${API}/auth/send-otp`).send({ phone }).expect(200);
      await ctx.ds.query(`UPDATE otp_verifications SET expires_at = now() - interval '1 second' WHERE phone_e164 = $1`, [phone]);
      const res = await ctx.http.post(`${API}/auth/verify-otp`).send({ phone, code: ctx.sms.lastCode(phone) }).expect(401);
      expect(res.body.code).toBe('OTP_EXPIRED');
    });

    it('an OTP can be used only once', async () => {
      const phone = nextPhone();
      await ctx.http.post(`${API}/auth/send-otp`).send({ phone }).expect(200);
      const code = ctx.sms.lastCode(phone);
      await ctx.http.post(`${API}/auth/verify-otp`).send({ phone, code }).expect(200);
      await ctx.http.post(`${API}/auth/verify-otp`).send({ phone, code }).expect(401);
    });

    it('validates request bodies', async () => {
      const res = await ctx.http.post(`${API}/auth/verify-otp`).send({ phone: nextPhone(), code: '12ab', extra: 1 }).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('registration, login and sessions', () => {
    it('registers a new user on first login and logs in the same user afterwards (AC1)', async () => {
      const phone = nextPhone();
      await ctx.http.post(`${API}/auth/send-otp`).send({ phone }).expect(200);
      const first = await ctx.http.post(`${API}/auth/verify-otp`).send({ phone, code: ctx.sms.lastCode(phone), deviceName: 'Test phone' }).expect(200);
      expect(first.body.isNewUser).toBe(true);
      expect(first.body.user.profileComplete).toBe(false);
      expect(first.body.accessToken).toBeTruthy();
      expect(first.body.refreshToken).toMatch(/^[0-9a-f-]{36}\./);

      await ctx.ds.query(`UPDATE otp_verifications SET created_at = now() - interval '1 minute' WHERE phone_e164 = $1`, [phone]);
      await ctx.http.post(`${API}/auth/send-otp`).send({ phone }).expect(200);
      const second = await ctx.http.post(`${API}/auth/verify-otp`).send({ phone, code: ctx.sms.lastCode(phone) }).expect(200);
      expect(second.body.isNewUser).toBe(false);
      expect(second.body.user.id).toBe(first.body.user.id);

      const actions = await ctx.ds.query(`SELECT action FROM audit_logs WHERE actor_user_id = $1 ORDER BY id`, [first.body.user.id]);
      expect(actions.map((a: { action: string }) => a.action)).toEqual(['USER_REGISTERED', 'AUTH_LOGIN_SUCCESS', 'AUTH_LOGIN_SUCCESS']);
    });

    it('protects /auth/me and returns the profile with a valid token', async () => {
      await ctx.http.get(`${API}/auth/me`).expect(401);
      await ctx.http.get(`${API}/auth/me`).set({ Authorization: 'Bearer not-a-jwt' }).expect(401);
      const user = await login(ctx, { name: 'Ravi Kumar' });
      const me = await ctx.http.get(`${API}/auth/me`).set(user.auth).expect(200);
      expect(me.body.user).toMatchObject({ id: user.id, phone: user.phone, fullName: 'Ravi Kumar', profileComplete: true });
      expect(me.body.isPlatformAdmin).toBe(false);
      expect(me.body.permissions).toEqual([]);
    });

    it('rotates refresh tokens and revokes the session when an old token is replayed', async () => {
      const user = await login(ctx);
      const r1 = await ctx.http.post(`${API}/auth/refresh`).send({ refreshToken: user.refreshToken }).expect(200);
      expect(r1.body.refreshToken).not.toBe(user.refreshToken);
      await ctx.http.get(`${API}/auth/me`).set({ Authorization: `Bearer ${r1.body.accessToken}` }).expect(200);

      // Immediate replay (two tabs refreshing at once) is a race: refused without revoking the session.
      const race = await ctx.http.post(`${API}/auth/refresh`).send({ refreshToken: user.refreshToken }).expect(409);
      expect(race.body.code).toBe('REFRESH_RACE');
      await ctx.http.get(`${API}/auth/me`).set({ Authorization: `Bearer ${r1.body.accessToken}` }).expect(200);

      // A later replay of the rotated token = theft signal -> whole session revoked.
      await ctx.ds.query(`UPDATE user_sessions SET last_used_at = now() - interval '1 minute' WHERE user_id = $1`, [user.id]);
      const replay = await ctx.http.post(`${API}/auth/refresh`).send({ refreshToken: user.refreshToken }).expect(401);
      expect(replay.body.code).toBe('INVALID_REFRESH_TOKEN');
      await ctx.http.post(`${API}/auth/refresh`).send({ refreshToken: r1.body.refreshToken }).expect(401);
      await ctx.http.get(`${API}/auth/me`).set({ Authorization: `Bearer ${r1.body.accessToken}` }).expect(401);
      const [audit] = await ctx.ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'AUTH_REFRESH_REUSE_DETECTED' AND actor_user_id = $1`, [user.id]);
      expect(audit.n).toBe(1);
    });

    it('rejects malformed refresh tokens', async () => {
      await ctx.http.post(`${API}/auth/refresh`).send({ refreshToken: 'x'.repeat(60) }).expect(401);
    });

    it('logout revokes the session immediately', async () => {
      const user = await login(ctx);
      await ctx.http.post(`${API}/auth/logout`).set(user.auth).expect(204);
      await ctx.http.get(`${API}/auth/me`).set(user.auth).expect(401);
      await ctx.http.post(`${API}/auth/refresh`).send({ refreshToken: user.refreshToken }).expect(401);
    });

    it('lists sessions and can revoke another device', async () => {
      const phone = nextPhone();
      const deviceA = await login(ctx, { phone });
      await ctx.ds.query(`UPDATE otp_verifications SET created_at = now() - interval '1 minute' WHERE phone_e164 = $1`, [phone]);
      const deviceB = await login(ctx, { phone, name: null });
      const list = await ctx.http.get(`${API}/users/me/sessions`).set(deviceA.auth).expect(200);
      expect(list.body).toHaveLength(2);
      const other = list.body.find((s: { current: boolean }) => !s.current);
      await ctx.http.delete(`${API}/users/me/sessions/${other.id}`).set(deviceA.auth).expect(204);
      await ctx.http.get(`${API}/auth/me`).set(deviceB.auth).expect(401);
      await ctx.http.get(`${API}/auth/me`).set(deviceA.auth).expect(200);
    });
  });

  describe('profile', () => {
    it('validates and updates the profile; email must be unique', async () => {
      const a = await login(ctx, { name: null });
      const b = await login(ctx, { name: null });
      await ctx.http.patch(`${API}/users/me`).set(a.auth).send({ fullName: 'X' }).expect(400);
      await ctx.http.patch(`${API}/users/me`).set(a.auth).send({ fullName: '<script>' }).expect(400);
      await ctx.http.patch(`${API}/users/me`).set(a.auth).send({ email: 'not-an-email' }).expect(400);
      const ok = await ctx.http.patch(`${API}/users/me`).set(a.auth).send({ fullName: 'Suresh Reddy', email: 'Suresh@Example.com' }).expect(200);
      expect(ok.body).toMatchObject({ fullName: 'Suresh Reddy', email: 'suresh@example.com', profileComplete: true });
      const dup = await ctx.http.patch(`${API}/users/me`).set(b.auth).send({ email: 'suresh@example.com' }).expect(409);
      expect(dup.body.code).toBe('EMAIL_IN_USE');
      // Mass-assignment protection: unknown fields are rejected.
      await ctx.http.patch(`${API}/users/me`).set(a.auth).send({ status: 'ACTIVE' }).expect(400);
    });

    it('changes phone number with an OTP sent to the new number (account recovery path)', async () => {
      const user = await login(ctx);
      const taken = await login(ctx);
      const conflict = await ctx.http.post(`${API}/users/me/phone/send-otp`).set(user.auth).send({ phone: taken.phone }).expect(409);
      expect(conflict.body.code).toBe('PHONE_IN_USE');

      const newPhone = nextPhone();
      await ctx.http.post(`${API}/users/me/phone/send-otp`).set(user.auth).send({ phone: newPhone }).expect(200);
      await ctx.http.post(`${API}/users/me/phone/verify`).set(user.auth).send({ phone: newPhone, code: '000000' === ctx.sms.lastCode(newPhone) ? '111111' : '000000' }).expect(401);
      const res = await ctx.http.post(`${API}/users/me/phone/verify`).set(user.auth).send({ phone: newPhone, code: ctx.sms.lastCode(newPhone) }).expect(200);
      expect(res.body.phone).toBe(newPhone);

      // Logging in with the new number reaches the same account.
      const again = await login(ctx, { phone: newPhone, name: null });
      expect(again.id).toBe(user.id);
    });
  });

  describe('rate limiting', () => {
    it('throttles OTP requests per IP (10/min on send-otp)', async () => {
      const limited = await createTestContext({ RATE_LIMIT_ENABLED: 'true' });
      try {
        const statuses: number[] = [];
        for (let i = 0; i < 11; i++) {
          const res = await limited.http.post(`${API}/auth/send-otp`).send({ phone: nextPhone() });
          statuses.push(res.status);
          if (res.status === 429) expect(res.body.code).toBe('RATE_LIMITED');
        }
        expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
        expect(statuses[10]).toBe(429);
      } finally {
        await limited.close();
      }
    });
  });

  describe('audit log integrity', () => {
    it('is append-only at the database level', async () => {
      await expect(ctx.ds.query(`UPDATE audit_logs SET action = 'TAMPERED'`)).rejects.toThrow(/append-only/);
      await expect(ctx.ds.query(`DELETE FROM audit_logs`)).rejects.toThrow(/append-only/);
    });
  });
});
