import { expect, Page, test } from '@playwright/test';
import { fillVillage, loginViaUi, newPhone, RUN } from './helpers';

test.describe.configure({ mode: 'serial' });

/** Calls the API through the web app's own BFF, as the signed-in user (used only for repetitive setup). */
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

async function registerVillage(page: Page, name: string, mandal: string) {
  await page.goto('/villages/new');
  await fillVillage(page, { name, state: 'Telangana', district: 'Nalgonda', mandal });
  await page.getByRole('button', { name: 'Register village' }).click();
  await expect(page.getByText('Village registered.')).toBeVisible();
  return page.url().split('/villages/')[1].split('?')[0];
}

/** A team with the given players (added by the village owner). */
async function teamWithPlayers(page: Page, villageId: string, team: string, players: string[]) {
  const t = await call<{ id: string }>(page, 'POST', 'teams', { villageId, name: team });
  for (const name of players) {
    const p = await call<{ id: string }>(page, 'POST', `villages/${villageId}/players`, { displayName: name, confirmNotDuplicate: true });
    await call(page, 'POST', `teams/${t.id}/players`, { playerId: p.id });
  }
  return t.id;
}

const owner = newPhone();
const rival = newPhone();
const village = `Chandampet ${RUN}`;
const rivalVillage = `Nidamanur ${RUN}`;
let warriors = '';
let rivals = '';

test('a village organiser creates a match between two of its teams and runs the whole setup', async ({ page }) => {
  await loginViaUi(page, owner, 'Mallesh Goud');
  const villageId = await registerVillage(page, village, 'Nakrekal');
  warriors = await teamWithPlayers(page, villageId, `${village} Warriors`, ['Anand Rao', 'Bala Krishna', 'Chinna Rao']);
  await teamWithPlayers(page, villageId, `${village} Kings`, ['Dasaradh Reddy', 'Eshwar Goud', 'Gopal Naik']);

  await page.goto(`/matches/new?teamId=${warriors}`);
  await expect(page.getByLabel('Your team *')).toHaveValue(warriors);
  await page.getByLabel('Opponent *').fill(`${village} Kings`);
  await page.getByTestId('opponent-results').getByRole('button', { name: `Choose ${village} Kings` }).click();
  await expect(page.getByText('the match is scheduled straight away')).toBeVisible();
  await page.getByLabel('Venue *').fill('Panchayat Ground');
  await page.getByRole('group', { name: 'Overs per side' }).getByRole('button', { name: '5', exact: true }).click();
  await page.getByLabel('Players per side').selectOption('2');
  await page.getByRole('button', { name: 'Create match' }).click();
  await expect(page.getByText('Match scheduled. Pick both squads')).toBeVisible();
  await expect(page.getByTestId('checklist')).toContainText('Toss recorded');

  // Both squads, by the organiser.
  for (const [side, first, second] of [
    ['A', 'Anand Rao', 'Bala Krishna'],
    ['B', 'Dasaradh Reddy', 'Eshwar Goud'],
  ]) {
    await page.getByTestId(`side-${side}`).getByRole('button', { name: 'Pick squad' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('group', { name: `${first} selection` }).getByRole('button', { name: 'XI' }).click();
    await dialog.getByRole('group', { name: `${second} selection` }).getByRole('button', { name: 'XI' }).click();
    await expect(dialog.getByTestId('xi-count')).toHaveText('XI: 2/2');
    await dialog.getByLabel('Captain').selectOption({ label: first });
    await dialog.getByLabel('Wicket-keeper').selectOption({ label: second });
    await dialog.getByRole('button', { name: 'Save squad' }).click();
    await expect(page.getByText('Squad saved.')).toBeVisible();
    await page.getByTestId(`side-${side}`).getByRole('button', { name: 'Assign scorer' }).click();
    // Options read "Name · why suggested", e.g. "Mallesh Goud · Team owner".
    const scorer = page.getByRole('dialog').getByLabel('Scorer', { exact: true });
    await expect(scorer.locator('option', { hasText: 'Mallesh Goud ·' })).toHaveCount(1);
    await scorer.selectOption((await scorer.locator('option', { hasText: 'Mallesh Goud ·' }).getAttribute('value'))!);
    await page.getByRole('dialog').getByRole('button', { name: 'Assign scorer' }).click();
    await expect(page.getByText('Scorer assigned.')).toBeVisible();
  }

  await page.getByLabel('Won by').selectOption({ label: `${village} Kings` });
  await page.getByRole('group', { name: 'Toss decision' }).getByRole('button', { name: 'Bowl first' }).click();
  await page.getByRole('button', { name: 'Record toss' }).click();
  await expect(page.getByTestId('toss-result')).toHaveText(`${village} Kings won the toss and chose to bowl. ${village} Warriors bat first.`);
  await expect(page.getByTestId('side-A').getByRole('button', { name: 'Pick squad' })).toHaveCount(0); // squads locked

  await page.getByRole('button', { name: 'Start match' }).click();
  await expect(page.getByText('The match is live.', { exact: true })).toBeVisible();
  await expect(page.locator('.banner .badge-live')).toBeVisible();
});

test('a team from another village is invited, is notified, and accepts', async ({ page, browser }) => {
  // The rival village and its team.
  const rivalPage = await (await browser.newContext()).newPage();
  await loginViaUi(rivalPage, rival, 'Narsimha Yadav');
  const rivalId = await registerVillage(rivalPage, rivalVillage, 'Narketpally');
  rivals = await teamWithPlayers(rivalPage, rivalId, `${rivalVillage} Royals`, ['Hanuman Goud', 'Ilaiah Kumar']);

  // The organiser challenges them.
  await loginViaUi(page, owner);
  await page.goto(`/matches/new?teamId=${warriors}`);
  await page.getByLabel('Opponent *').fill(`${rivalVillage} Royals`);
  await page.getByTestId('opponent-results').getByRole('button', { name: `Choose ${rivalVillage} Royals` }).click();
  await expect(page.getByText('they will be invited and must accept')).toBeVisible();
  await page.getByLabel('Venue *').fill('Mandal Sports Ground');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(`Invitation sent to ${rivalVillage} Royals`)).toBeVisible();
  const matchUrl = page.url().split('?')[0];

  // The rival sees the bell, opens the notification and accepts.
  await rivalPage.goto('/dashboard');
  await expect(rivalPage.getByRole('link', { name: /Notifications, 1 unread/ })).toBeVisible();
  await rivalPage.getByRole('link', { name: /Notifications/ }).click();
  await rivalPage.getByTestId('notifications').getByText(`challenge ${rivalVillage} Royals`).click();
  await rivalPage.waitForURL(matchUrl);
  await rivalPage.getByRole('button', { name: 'Accept match' }).click();
  await expect(rivalPage.getByText('Match accepted.')).toBeVisible();
  // They manage only their own side.
  await expect(rivalPage.getByTestId('side-B').getByRole('button', { name: 'Pick squad' })).toBeVisible();
  await expect(rivalPage.getByTestId('side-A').getByRole('button', { name: 'Pick squad' })).toHaveCount(0);

  // The organiser was told.
  await page.goto('/notifications');
  await expect(page.getByTestId('notifications').getByText(`${rivalVillage} Royals accepted`)).toBeVisible();
  await page.goto(matchUrl);
  await expect(page.locator('.banner').getByText('Scheduled')).toBeVisible();
});
