import { expect, test } from '@playwright/test';
import { fillVillage, loginViaUi, newPhone, RUN } from './helpers';

test.describe.configure({ mode: 'serial' });

const ownerPhone = newPhone();
const villageName = `Yerraram ${RUN}`;
let villagePath = '';

test('a village owner registers as a player, adds another, and a similar name is flagged', async ({ page }) => {
  await loginViaUi(page, ownerPhone, 'Venkatesh Goud');
  await page.goto('/villages/new');
  await fillVillage(page, { name: villageName, state: 'Telangana', district: 'Nalgonda', mandal: 'Nakrekal' });
  await page.getByRole('button', { name: 'Register village' }).click();
  await expect(page.getByText('Village registered.')).toBeVisible();
  villagePath = new URL(page.url()).pathname;

  await page.getByRole('button', { name: /^Players/ }).click();
  await page.getByRole('button', { name: 'Register myself as a player' }).click();
  await expect(page.getByLabel('Player name *')).toHaveValue('Venkatesh Goud');
  await page.getByLabel('Playing role').selectOption({ label: 'All-rounder' });
  await page.getByLabel('Jersey number').fill('7');
  await page.getByRole('button', { name: 'Register me as a player' }).click();
  await expect(page.getByText('Player added to the village list.')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Venkatesh Goud/ })).toBeVisible();

  // Another player, then the same name spelled differently.
  await page.goto(`${villagePath}?tab=players`);
  for (const [name, expectWarning] of [
    ['Srinivas Rao', false],
    ['Sreenivas Rao', true],
  ] as const) {
    await page.getByRole('button', { name: 'Add player' }).click();
    await page.getByLabel('Player name *').fill(name);
    await page.getByRole('button', { name: 'Add player' }).last().click();
    if (expectWarning) {
      const warning = page.getByTestId('possible-duplicate-players');
      await expect(warning.getByText('Srinivas Rao')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add anyway' })).toBeDisabled();
      await page.getByRole('button', { name: 'Cancel' }).click();
    } else {
      await expect(page.getByText('Player added to the village list.')).toBeVisible();
      await page.goto(`${villagePath}?tab=players`);
    }
  }
  await expect(page.getByTestId('village-players').getByText('Srinivas Rao')).toBeVisible();
  await expect(page.getByTestId('village-players').getByText('Sreenivas Rao')).toHaveCount(0);
});

test('the owner creates a team, picks the squad and names a captain; the team is public', async ({ page, browser }) => {
  await loginViaUi(page, ownerPhone);
  await page.goto(`${villagePath}?tab=teams`);
  await page.getByRole('button', { name: 'Create team' }).click();
  await page.getByLabel('Team name *').fill(`${villageName} Warriors`);
  await page.getByRole('button', { name: 'Create team' }).last().click();
  await expect(page.getByText('Team created. You are its owner.')).toBeVisible();

  await page.getByRole('button', { name: 'Add players' }).first().click();
  const available = page.getByTestId('available-players');
  await available.getByRole('button', { name: 'Add Venkatesh Goud' }).click();
  await available.getByRole('button', { name: 'Add Srinivas Rao' }).click();
  await expect(page.getByText('Added: Venkatesh Goud, Srinivas Rao')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();

  const squad = page.getByTestId('squad');
  await expect(squad.getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: 'Make Srinivas Rao captain' }).click();
  await expect(squad.getByLabel('Captain', { exact: true })).toHaveCount(1);
  await expect(page.locator('.banner-stats')).toContainText('Srinivas Rao');
  const teamUrl = page.url().split('?')[0];

  // Anyone can view the team, but without the management tools.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(teamUrl);
  await expect(visitor.getByRole('heading', { name: `${villageName} Warriors` })).toBeVisible();
  await expect(visitor.getByTestId('squad').getByRole('listitem')).toHaveCount(2);
  await expect(visitor.getByRole('button', { name: 'Add players' })).toHaveCount(0);
  await expect(visitor.getByRole('button', { name: /captain/ })).toHaveCount(0);

  // Removing a player keeps them in the team's history.
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Remove Srinivas Rao from the squad' }).click();
  await expect(squad.getByRole('listitem')).toHaveCount(1);
  await page.getByText(/Former players \(1\)/).click();
  await expect(page.getByRole('link', { name: 'Srinivas Rao' })).toBeVisible();
});

test('the dashboard shows the user’s teams and player profile', async ({ page }) => {
  await loginViaUi(page, ownerPhone);
  await page.goto('/dashboard');
  await expect(page.getByTestId('my-teams').getByText(`${villageName} Warriors`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'My player profiles' })).toBeVisible();
});
