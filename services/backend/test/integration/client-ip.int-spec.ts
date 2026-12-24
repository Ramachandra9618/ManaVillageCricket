import { API, createTestContext, nextPhone, resetData, TestContext } from './harness';

/** Hosting the website separately (Vercel): its server passes each visitor's IP, trusted only with the shared secret. */
describe('Visitor IP from the website server (integration)', () => {
  const SECRET = 's'.repeat(40);
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext({ BFF_SHARED_SECRET: SECRET });
    await resetData(ctx.ds);
  });
  afterAll(() => ctx.close());

  const lastIp = async () => (await ctx.ds.query(`SELECT ip FROM audit_logs WHERE action = 'AUTH_OTP_SENT' ORDER BY id DESC LIMIT 1`))[0].ip as string;

  it('uses the stated visitor IP only when the secret matches', async () => {
    await ctx.http.post(`${API}/auth/send-otp`).set({ 'x-mvc-client-ip': '203.0.113.7', 'x-mvc-bff-secret': SECRET }).send({ phone: nextPhone() }).expect(200);
    expect(await lastIp()).toBe('203.0.113.7');

    await ctx.http.post(`${API}/auth/send-otp`).set({ 'x-mvc-client-ip': '198.51.100.9', 'x-mvc-bff-secret': 'wrong' + SECRET.slice(5) }).send({ phone: nextPhone() }).expect(200);
    expect(await lastIp()).not.toBe('198.51.100.9');

    await ctx.http.post(`${API}/auth/send-otp`).set({ 'x-mvc-client-ip': 'not-an-ip', 'x-mvc-bff-secret': SECRET }).send({ phone: nextPhone() }).expect(200);
    expect(await lastIp()).not.toBe('not-an-ip');
  });

  it('answers the liveness check without the database', async () => {
    expect((await ctx.http.get(`${API}/health/live`).expect(200)).body).toEqual({ status: 'ok' });
  });
});
