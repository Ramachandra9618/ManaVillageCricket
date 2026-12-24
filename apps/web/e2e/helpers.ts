import { execSync } from 'child_process';
import { join } from 'path';
import { expect, Page } from '@playwright/test';

const toLetters = (n: number) => String(n).replace(/\d/g, (d) => 'abcdefghij'[Number(d)]);

/** Unique per test run, for names that must not collide within a run. */
export const RUN = toLetters(Date.now() % 1_000_000_000);

let counter = 0;
export function newPhone(): string {
  counter += 1;
  return `96${String((Date.now() % 10_000_000) * 10 + counter).padStart(8, '0').slice(-8)}`;
}

/** Logs in through the real UI. In test/dev mode the API echoes the OTP, which the page displays. */
/** The PIN every test user creates after signing up. */
export const TEST_PIN = '2580';

/** Signs up or logs in with an OTP; a new user then creates their PIN (and, with fullName, completes the profile). */
export async function loginViaUi(page: Page, phone: string, fullName?: string) {
  await page.goto('/login?mode=otp');
  await page.waitForLoadState('networkidle');
  // Retry until React has hydrated the controlled input (typing before hydration is discarded).
  await expect(async () => {
    await page.getByLabel('Mobile number').fill(phone);
    await expect(page.getByRole('button', { name: 'Send code' })).toBeEnabled({ timeout: 1000 });
  }).toPass();
  await page.getByRole('button', { name: 'Send code' }).click();
  const otp = (await page.getByTestId('dev-otp').textContent())!.trim();
  await page.getByLabel('6-digit code').fill(otp);
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  if (new URL(page.url()).pathname === '/set-pin') {
    await page.getByLabel('New 4-digit PIN').fill(TEST_PIN);
    await page.getByLabel('Confirm PIN').fill(TEST_PIN);
    await page.getByRole('button', { name: 'Save PIN' }).click();
    await page.waitForURL((url) => url.pathname !== '/set-pin');
  }
  if (fullName) {
    await expect(page.getByRole('heading', { name: 'Welcome! Tell us your name' })).toBeVisible();
    await page.getByLabel('Full name').fill(fullName);
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  }
}

export async function fillVillage(page: Page, v: { name: string; state: string; district: string; mandal: string }) {
  await page.waitForLoadState('networkidle');
  await page.getByLabel('State *').selectOption({ label: v.state });
  // The district and mandal lists load after the parent is chosen; selectOption waits for the option.
  await page.getByLabel('District *').selectOption({ label: v.district });
  await page.getByLabel('Mandal / Taluk *').selectOption({ label: v.mandal });
  await page.getByLabel('Village name *').fill(v.name);
}

/** Grants SUPER_ADMIN using the same CLI an operator would use. */
export function grantSuperAdmin(phone: string) {
  execSync(`npm run admin:grant -- +91${phone}`, {
    cwd: join(__dirname, '../../../services/backend'),
    env: { ...process.env, NODE_ENV: 'test' },
    stdio: 'ignore',
  });
}
