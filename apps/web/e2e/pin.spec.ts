import { expect, Page, test } from '@playwright/test';
import { fillVillage, loginViaUi, newPhone, RUN, TEST_PIN } from './helpers';

async function call<T>(page: Page, method: string, path: string, body?: unknown): Promise<T> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const r = await fetch(`/bff/${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      const json = await r.json();
      if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(json)}`);
      return json;
    },
    { method, path, body },
  ) as Promise<T>;
}

/** A real 40×24 PNG (solid green), so the browser can decode, crop and re-encode it. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAACgAAAAYCAIAAAAH5iiXAAAAKElEQVR4nGOQLXEdEMQwavGoxaMWj1o8avGoxaMWj1o8avGoxcPHYgAuECKuKkR4agAAAABJRU5ErkJggg==',
  'base64',
);

async function pinLogin(page: Page, phone: string, pin: string) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await expect(async () => {
    await page.getByLabel('Mobile number').fill(phone);
    await page.getByLabel('4-digit PIN', { exact: true }).fill(pin);
    await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeEnabled({ timeout: 1000 });
  }).toPass();
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
}

test('create an account with number, name and PIN (no SMS); log in with the PIN; change the PIN', async ({ page }) => {
  const phone = newPhone();
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByLabel('Full name').fill('Pinky Reddy');
  await page.getByLabel('Choose a 4-digit PIN').fill('1234');
  await page.getByLabel('Confirm PIN').fill('1234');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Choose a PIN that is not a sequence like 1234')).toBeVisible();
  await page.getByLabel('Choose a 4-digit PIN').fill(TEST_PIN);
  await page.getByLabel('Confirm PIN').fill(TEST_PIN);
  await page.getByRole('button', { name: 'Create account' }).click();

  // Next: an optional photo. Add one (a real image, shrunk in the browser), then continue.
  await expect(page.getByRole('heading', { name: 'Add a photo?' })).toBeVisible();
  await page.getByLabel('Choose a photo').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
  const avatar = page.getByTestId('profile-photo').locator('img');
  await expect(avatar).toBeVisible();
  expect(await avatar.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.locator('.user-chip img')).toBeVisible();

  // The number is taken now.
  await page.context().clearCookies();
  await page.goto('/login?mode=signup');
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByLabel('Full name').fill('Someone Else');
  await page.getByLabel('Choose a 4-digit PIN').fill('4826');
  await page.getByLabel('Confirm PIN').fill('4826');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('This number is already registered.')).toBeVisible();

  // Everyday login; a wrong PIN is refused.
  await pinLogin(page, phone, '9999');
  await expect(page.getByText('Mobile number or PIN is incorrect.')).toBeVisible();
  await pinLogin(page, phone.replace('+91', ''), TEST_PIN);
  await expect(page).toHaveURL(/\/dashboard/);

  // Change the PIN on the profile page; changing the number needs SMS, so it is not offered. The photo can be removed there.
  await page.goto('/profile');
  await page.getByTestId('profile-photo').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('profile-photo').getByRole('button', { name: 'Add a photo' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Change mobile number' })).toHaveCount(0);
  const card = page.getByTestId('change-pin');
  await card.getByLabel('Current PIN').fill(TEST_PIN);
  await card.getByLabel('New PIN', { exact: true }).fill('7391');
  await card.getByLabel('Confirm new PIN').fill('7391');
  await card.getByRole('button', { name: 'Change PIN' }).click();
  await expect(card.getByText('PIN changed.')).toBeVisible();
  await page.context().clearCookies();
  await pinLogin(page, phone, '7391');
  await expect(page).toHaveURL(/\/dashboard/);
});

test('forgot PIN: the village admin gives a one-time code, the member sets a new PIN with it', async ({ page, browser }) => {
  // The owner registers a village; a member joins and is approved.
  const ownerPhone = newPhone();
  await loginViaUi(page, ownerPhone, 'Owner Ramulu');
  await page.goto('/villages/new');
  await fillVillage(page, { name: `Bhongir ${RUN}`, state: 'Telangana', district: 'Nalgonda', mandal: 'Chityal' });
  await page.getByRole('button', { name: 'Register village' }).click();
  await expect(page.getByText('Village registered.')).toBeVisible();
  const villageId = page.url().split('/villages/')[1].split('?')[0];

  const memberPhone = newPhone();
  const member = await (await browser.newContext()).newPage();
  await loginViaUi(member, memberPhone, 'Forgetful Mallesh');
  const join = await call<{ membershipId: string }>(member, 'POST', `villages/${villageId}/join`, {});
  await call(page, 'PATCH', `villages/${villageId}/members/${join.membershipId}`, { action: 'APPROVE' });

  // The member forgets their PIN and is logged out.
  await member.context().clearCookies();
  await member.goto('/login');
  await member.getByRole('button', { name: 'Forgot PIN?' }).click();
  await expect(member.getByRole('heading', { name: 'Forgot your PIN?' })).toBeVisible();
  await expect(member.getByText('Ask your village admin')).toBeVisible();

  // The owner taps "Reset PIN" next to the member and reads out the code.
  await page.goto(`/villages/${villageId}?tab=manage`);
  await page.getByRole('tab', { name: 'Members', exact: true }).click();
  await page.getByRole('button', { name: 'Reset PIN for Forgetful Mallesh' }).click();
  const code = (await page.getByTestId('reset-code').textContent())!.trim();
  expect(code).toMatch(/^\d{6}$/);
  await page.getByRole('button', { name: 'Done' }).click();
  // Nobody can reset their own PIN this way.
  await expect(page.getByRole('button', { name: 'Reset PIN for Owner Ramulu' })).toHaveCount(0);

  // A wrong code is refused; the right one sets the new PIN and logs in.
  await member.getByLabel('Mobile number').fill(memberPhone);
  await member.getByLabel('Reset code from your admin').fill(code === '000000' ? '111111' : '000000');
  await member.getByLabel('New 4-digit PIN').fill('4826');
  await member.getByLabel('Confirm PIN').fill('4826');
  await member.getByRole('button', { name: 'Set new PIN' }).click();
  await expect(member.getByText('The mobile number or reset code is wrong')).toBeVisible();
  await member.getByLabel('Reset code from your admin').fill(code);
  await member.getByLabel('New 4-digit PIN').fill('4826');
  await member.getByLabel('Confirm PIN').fill('4826');
  await member.getByRole('button', { name: 'Set new PIN' }).click();
  await expect(member).toHaveURL(/\/dashboard/);

  await member.context().clearCookies();
  await pinLogin(member, memberPhone, '4826');
  await expect(member).toHaveURL(/\/dashboard/);
});
