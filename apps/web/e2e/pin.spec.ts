import { expect, Page, test } from '@playwright/test';
import { loginViaUi, newPhone, TEST_PIN } from './helpers';

async function pinLogin(page: Page, phone: string, pin: string) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await expect(async () => {
    await page.getByLabel('Mobile number').fill(phone);
    await page.getByLabel('4-digit PIN').fill(pin);
    await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeEnabled({ timeout: 1000 });
  }).toPass();
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
}

async function logOut(page: Page) {
  await page.context().clearCookies();
}

test('sign up with OTP and create a PIN; log in with mobile + PIN; forgot PIN; change PIN', async ({ page }) => {
  const phone = newPhone();
  // Sign up: OTP, then "Create your login PIN" (weak PINs refused), then the profile.
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Sign up with OTP' }).click();
  await expect(page.getByRole('heading', { name: 'Sign up' })).toBeVisible();
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill((await page.getByTestId('dev-otp').textContent())!.trim());
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Create your login PIN' })).toBeVisible();
  await page.getByLabel('New 4-digit PIN').fill('1234');
  await page.getByLabel('Confirm PIN').fill('1234');
  await page.getByRole('button', { name: 'Save PIN' }).click();
  await expect(page.getByText('Choose a PIN that is not a sequence like 1234')).toBeVisible();
  await page.getByLabel('New 4-digit PIN').fill(TEST_PIN);
  await page.getByLabel('Confirm PIN').fill(TEST_PIN);
  await page.getByRole('button', { name: 'Save PIN' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome! Tell us your name' })).toBeVisible();
  await page.getByLabel('Full name').fill('Pinky Reddy');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  // Everyday login: mobile number + PIN, no SMS. A wrong PIN is refused.
  await logOut(page);
  await pinLogin(page, phone, '9999');
  await expect(page.getByText('Mobile number or PIN is incorrect.')).toBeVisible();
  await pinLogin(page, phone.replace('+91', ''), TEST_PIN);
  await expect(page).toHaveURL(/\/dashboard/);

  // Forgot PIN: OTP, then choose a new PIN.
  await logOut(page);
  await page.goto('/login');
  await page.getByRole('button', { name: 'Forgot PIN?' }).click();
  await expect(page.getByRole('heading', { name: 'Reset your PIN' })).toBeVisible();
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill((await page.getByTestId('dev-otp').textContent())!.trim());
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Choose a new PIN' })).toBeVisible();
  await page.getByLabel('New 4-digit PIN').fill('4826');
  await page.getByLabel('Confirm PIN').fill('4826');
  await page.getByRole('button', { name: 'Save PIN' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await logOut(page);
  await pinLogin(page, phone, '4826');
  await expect(page).toHaveURL(/\/dashboard/);

  // Change PIN on the profile page, with the current PIN.
  await page.goto('/profile');
  const card = page.getByTestId('change-pin');
  await card.getByLabel('Current PIN').fill('4826');
  await card.getByLabel('New PIN', { exact: true }).fill('7391');
  await card.getByLabel('Confirm new PIN').fill('7391');
  await card.getByRole('button', { name: 'Change PIN' }).click();
  await expect(card.getByText('PIN changed.')).toBeVisible();
  await logOut(page);
  await pinLogin(page, phone, '7391');
  await expect(page).toHaveURL(/\/dashboard/);
});

test('the test helper still signs up through OTP and lands on the dashboard', async ({ page }) => {
  await loginViaUi(page, newPhone(), 'Helper Check');
  await expect(page).toHaveURL(/\/dashboard/);
});
