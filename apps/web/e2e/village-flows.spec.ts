import { expect, test } from '@playwright/test';
import { fillVillage, grantSuperAdmin, loginViaUi, newPhone, RUN } from './helpers';

test.describe.configure({ mode: 'serial' });

const village = { name: `Rampur ${RUN}`, state: 'Telangana', district: 'Nalgonda', mandal: 'Miryalaguda' };
const ownerPhone = newPhone();
const joinerPhone = newPhone();

test('anonymous users are sent to login for protected pages', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  await page.goto('/villages/new');
  await expect(page).toHaveURL(/\/login/);
});

test('a new user signs up with OTP, completes the profile and registers a village (becomes owner)', async ({ page }) => {
  await loginViaUi(page, ownerPhone, 'Ravi Kumar');
  await expect(page.getByRole('heading', { name: /Namaste, Ravi/ })).toBeVisible();

  await page.getByRole('link', { name: 'Register a village' }).first().click();
  await fillVillage(page, village);
  await page.getByRole('button', { name: 'Register village' }).click();

  await expect(page.getByText('Village registered. You are its owner and first member.')).toBeVisible();
  await expect(page.getByRole('heading', { name: village.name })).toBeVisible();
  await expect(page.getByTestId('member-count')).toHaveText('1');
  await expect(page.getByRole('button', { name: 'Manage' })).toBeVisible(); // admin tools tab

  // Tokens are httpOnly: not readable from page JavaScript.
  const cookies = await page.evaluate(() => document.cookie);
  expect(cookies).not.toContain('mvc_rt');
  expect(cookies).not.toContain('mvc_at');
});

test('district and mandal are chosen from the official lists, each narrowed by the choice above it', async ({ page }) => {
  await loginViaUi(page, ownerPhone);
  await page.goto('/villages/new');
  await page.waitForLoadState('networkidle');
  const district = page.getByLabel('District *');
  const mandal = page.getByLabel('Mandal / Taluk *');
  await expect(district).toBeDisabled();
  await expect(mandal).toBeDisabled();

  await page.getByLabel('State *').selectOption({ label: 'Telangana' });
  await district.selectOption({ label: 'Nalgonda' });
  await expect(mandal.getByRole('option', { name: 'Miryalaguda' })).toHaveCount(1);
  await expect(mandal.getByRole('option', { name: 'Tenali' })).toHaveCount(0); // a Guntur (Andhra Pradesh) mandal
  await mandal.selectOption({ label: 'Miryalaguda' });

  // Changing the state clears the district and mandal.
  await page.getByLabel('State *').selectOption({ label: 'Andhra Pradesh' });
  await expect(district).toHaveValue('');
  await expect(mandal).toHaveValue('');
  await expect(mandal).toBeDisabled();
  await expect(district.getByRole('option', { name: 'Guntur' })).toHaveCount(1);
  await expect(district.getByRole('option', { name: 'Nalgonda' })).toHaveCount(0);
});

test('a duplicate registration is blocked, shows the existing village, and lets the user request membership', async ({ page }) => {
  await loginViaUi(page, joinerPhone, 'Suresh Reddy');
  await page.goto('/villages/new');
  // Same village, name typed differently.
  await fillVillage(page, { ...village, name: `  ${village.name.toUpperCase()} village` });
  await page.getByRole('button', { name: 'Register village' }).click();

  const panel = page.getByTestId('existing-village');
  await expect(panel.getByRole('heading', { name: 'This village is already registered' })).toBeVisible();
  await expect(panel.getByText('Ravi Kumar')).toBeVisible();
  await expect(panel).not.toContainText(ownerPhone);

  await panel.getByRole('button', { name: 'Request membership' }).click();
  await expect(page.getByText('Request pending')).toBeVisible();
});

test('the village owner approves the membership request', async ({ page }) => {
  await loginViaUi(page, ownerPhone);
  await page.getByRole('link', { name: new RegExp(village.name) }).click();
  await page.waitForURL(/\/villages\/[0-9a-f-]{36}/);
  await expect(page.getByRole('heading', { name: village.name })).toBeVisible();
  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('tab', { name: 'Membership requests' }).click();
  const pending = page.getByTestId('members-pending');
  await expect(pending.getByText('Suresh Reddy')).toBeVisible();
  await pending.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByTestId('member-count')).toHaveText('2');
});

test('members cannot manage the village; the UI hides admin tools and the API refuses edits', async ({ page }) => {
  await loginViaUi(page, joinerPhone);
  await page.getByRole('link', { name: new RegExp(village.name) }).click();
  await page.waitForURL(/\/villages\/[0-9a-f-]{36}/);
  await expect(page.getByRole('heading', { name: village.name })).toBeVisible();
  await expect(page.getByText('Member', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage' })).toHaveCount(0);
  await expect(page.getByLabel('Village administration')).toHaveCount(0);

  const villageId = page.url().split('/villages/')[1].split('?')[0];
  const status = await page.evaluate(async (id) => {
    const r = await fetch(`/bff/villages/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ description: 'hijack' }) });
    return r.status;
  }, villageId);
  expect(status).toBe(403);
});

test('similar spellings produce a warning that can be confirmed for review; a platform admin approves it', async ({ page, browser }) => {
  const mandal = 'Nakrekal';
  await loginViaUi(page, ownerPhone);
  await page.goto('/villages/new');
  await fillVillage(page, { name: 'Kothapalli', state: 'Telangana', district: 'Nalgonda', mandal });
  await page.getByRole('button', { name: 'Register village' }).click();
  await expect(page.getByText('Village registered.')).toBeVisible();

  await page.goto('/villages/new');
  await fillVillage(page, { name: 'Kotapalli', state: 'Telangana', district: 'Nalgonda', mandal });
  await page.getByRole('button', { name: 'Register village' }).click();
  const warning = page.getByTestId('possible-duplicates');
  await expect(warning.getByText('Is your village already registered?')).toBeVisible();
  await expect(warning.getByText('Kothapalli')).toBeVisible();
  const submit = page.getByRole('button', { name: 'Submit for verification' });
  await expect(submit).toBeDisabled();
  await warning.getByLabel(/None of these is my village/).check();
  await submit.click();
  await expect(page.getByText(/submitted for verification/)).toBeVisible();

  // Platform admin reviews it.
  const adminPhone = newPhone();
  const adminPage = await (await browser.newContext()).newPage();
  await loginViaUi(adminPage, adminPhone, 'Platform Admin');
  grantSuperAdmin(adminPhone);
  await adminPage.goto('/admin/reviews');
  const card = adminPage.getByTestId('review-card').filter({ hasText: 'Kotapalli' });
  await expect(card.getByText('Kothapalli')).toBeVisible();
  await card.getByLabel('Decision note').fill('Verified as a separate hamlet');
  await card.getByRole('button', { name: 'Approve as a distinct village' }).click();
  await expect(card).toHaveCount(0);
});

test('non-admins cannot open the admin dashboard', async ({ page }) => {
  await loginViaUi(page, joinerPhone);
  await page.goto('/admin');
  await expect(page.getByText('You need Platform Admin access to view this page.')).toBeVisible();
});

test('public village search tolerates spelling variations', async ({ page }) => {
  await page.goto('/villages');
  await page.getByLabel('Village name').fill('kotapali');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByTestId('village-results').getByText('Kothapalli').first()).toBeVisible();
});
