import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run the real NestJS API (against the *_test database) and the production Next.js build.
 * Prerequisite: `docker compose up -d postgres`.
 */
const API_PORT = 4100;
const WEB_PORT = 3100;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  globalSetup: './e2e/global-setup.ts',
  use: { baseURL: `http://localhost:${WEB_PORT}`, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: [
    {
      // Own output folder, so a running `nest start --watch` (dist/) is not disturbed.
      command: 'npx tsc -p tsconfig.build.json --outDir dist-e2e && node dist-e2e/main.js',
      cwd: '../../services/backend',
      url: `http://localhost:${API_PORT}/api/v1/health`,
      timeout: 180_000,
      reuseExistingServer: false,
      // Cooldown and rate limits are covered by backend integration tests; relaxed here so flows can log in repeatedly.
      env: { NODE_ENV: 'test', PORT: String(API_PORT), OTP_DEV_ECHO: 'true', RATE_LIMIT_ENABLED: 'false', OTP_RESEND_COOLDOWN_SECONDS: '0', OTP_MAX_SENDS_PER_HOUR: '100', CORS_ORIGINS: `http://localhost:${WEB_PORT}`, PHONE_VERIFICATION: 'none' },
    },
    {
      // Own build folder, so a running `next dev` (.next/) is not disturbed.
      command: `npx next build && npx next start -p ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}`,
      timeout: 300_000,
      reuseExistingServer: false,
      env: { BACKEND_URL: `http://localhost:${API_PORT}`, NEXT_PUBLIC_LIVE_URL: `http://localhost:${API_PORT}`, NEXT_DIST_DIR: '.next-e2e' },
    },
  ],
});
