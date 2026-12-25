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

/** The PIN every test user creates when signing up. */
export const TEST_PIN = '2580';

/**
 * Through the real UI. With a name: signs up (mobile number, name, PIN; the test servers run without SMS).
 * Without: logs in with the number and TEST_PIN.
 */
export async function loginViaUi(page: Page, phone: string, fullName?: string) {
  await page.goto(fullName ? '/login?mode=signup' : '/login');
  await page.waitForLoadState('networkidle');
  const submit = page.getByRole('button', { name: fullName ? 'Create account' : 'Log in', exact: true });
  // Retry until React has hydrated the controlled inputs (typing before hydration is discarded).
  await expect(async () => {
    await page.getByLabel('Mobile number').fill(phone);
    if (fullName) {
      await page.getByLabel('Full name').fill(fullName);
      await page.getByLabel('Choose a 4-digit PIN').fill(TEST_PIN);
      await page.getByLabel('Confirm PIN').fill(TEST_PIN);
    } else {
      await page.getByLabel('4-digit PIN', { exact: true }).fill(TEST_PIN);
    }
    await expect(submit).toBeEnabled({ timeout: 1000 });
  }).toPass();
  await submit.click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  if (fullName) {
    // New accounts are offered an optional photo first.
    await expect(page).toHaveURL(/\/welcome\/photo/);
    await page.getByRole('button', { name: 'Skip for now' }).click();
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
