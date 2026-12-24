import { expect, test } from '@playwright/test';
import { loginViaUi, newPhone } from './helpers';

test('login and dashboard work on a mobile viewport without horizontal scrolling', async ({ page }) => {
  await loginViaUi(page, newPhone(), 'Kiran Rao');
  await expect(page.getByRole('heading', { name: /Namaste, Kiran/ })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
