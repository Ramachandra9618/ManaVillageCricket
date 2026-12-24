import { loadConfig } from './app-config';

const base = {
  DATABASE_URL: 'postgres://x@localhost/db',
  JWT_ACCESS_SECRET: 'dev-only-access-secret-change-me-please-0123456789',
  OTP_PEPPER: 'dev-only-otp-pepper-change-me-please-0123456789abcd',
};
const strong = 'k8Jx2nQ7vR4mZp1sT9wY3cF6hL0aB5dE';

describe('loadConfig', () => {
  it('loads development defaults', () => {
    const c = loadConfig({ ...base, NODE_ENV: 'development' });
    expect(c.otp).toMatchObject({ ttlSeconds: 300, resendCooldownSeconds: 30, maxSendsPerHour: 5, maxAttempts: 5 });
    expect(c.rateLimitEnabled).toBe(true);
  });

  it('requires secrets', () => {
    expect(() => loadConfig({ DATABASE_URL: 'x', NODE_ENV: 'development' })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('refuses unsafe production configuration', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', OTP_DEV_ECHO: 'true', RATE_LIMIT_ENABLED: 'false' })).toThrow(
      /JWT_ACCESS_SECRET[\s\S]*OTP_PEPPER[\s\S]*RATE_LIMIT_ENABLED[\s\S]*OTP_DEV_ECHO[\s\S]*SMS_PROVIDER=console/,
    );
  });

  it('still refuses the console SMS provider in production even with strong secrets', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', JWT_ACCESS_SECRET: strong, OTP_PEPPER: strong + 'x' })).toThrow(/SMS_PROVIDER=console/);
  });

  it('uses TEST_DATABASE_URL under NODE_ENV=test', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'test', TEST_DATABASE_URL: 'postgres://t/db_test' }).databaseUrl).toBe('postgres://t/db_test');
  });
});
