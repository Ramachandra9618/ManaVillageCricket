import { expect, Page, test } from '@playwright/test';
import { fillVillage, loginViaUi, newPhone, RUN } from './helpers';

test.describe.configure({ mode: 'serial' });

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

const owner = newPhone();
const village = `Kattangur ${RUN}`;
let matchUrl = '';

/** A 1-over, 2-a-side village match, set up and started through the API (setup is covered by matches.spec). */
async function startedMatch(page: Page, me: string) {
  await page.goto('/villages/new');
  await fillVillage(page, { name: village, state: 'Telangana', district: 'Nalgonda', mandal: 'Chityal' });
  await page.getByRole('button', { name: 'Register village' }).click();
  await expect(page.getByText('Village registered.')).toBeVisible();
  const villageId = page.url().split('/villages/')[1].split('?')[0];
  const team = async (name: string, players: string[]) => {
    const t = await call<{ id: string }>(page, 'POST', 'teams', { villageId, name });
    const ids: string[] = [];
    for (const n of players) {
      const p = await call<{ id: string }>(page, 'POST', `villages/${villageId}/players`, { displayName: n, confirmNotDuplicate: true });
      await call(page, 'POST', `teams/${t.id}/players`, { playerId: p.id });
      ids.push(p.id);
    }
    return { id: t.id, ids };
  };
  const a = await team(`${village} Lions`, ['Laxman Rao', 'Lingaiah Goud']);
  const b = await team(`${village} Tigers`, ['Tirupathi Rao', 'Tulasi Ram']);
  const m = await call<{ id: string }>(page, 'POST', 'matches', { teamAId: a.id, teamBId: b.id, scheduledAt: new Date(Date.now() + 3_600_000).toISOString(), venue: 'Ground', overs: 1, playersPerSide: 2 });
  for (const [side, t] of [['A', a], ['B', b]] as const) {
    await call(page, 'POST', `matches/${m.id}/playing-xi`, { side, playing: t.ids, captainPlayerId: t.ids[0], wicketKeeperPlayerId: t.ids[1] });
    await call(page, 'POST', `matches/${m.id}/scorers`, { side, userId: me });
  }
  await call(page, 'POST', `matches/${m.id}/toss`, { wonBy: 'A', decision: 'BAT' });
  await call(page, 'POST', `matches/${m.id}/start`);
  return m.id;
}

async function chooseOpeners(page: Page, striker: string, nonStriker: string, bowler: string) {
  await page.getByLabel('Striker', { exact: true }).selectOption({ label: striker });
  await page.getByLabel('Non-striker').selectOption({ label: nonStriker });
  await page.getByLabel('Opening bowler').selectOption({ label: `${bowler} · 0.0 ov, 0-0` });
}

const tap = (page: Page, runs: number) => page.getByRole('button', { name: `${runs} run${runs === 1 ? '' : 's'}`, exact: true }).click();
const bigScore = (page: Page) => page.getByTestId('big-score');

test('the batting scorer scores an innings: runs, a wide, undo and a correction', async ({ page }) => {
  await loginViaUi(page, owner, 'Kishan Reddy');
  const me = (await call<{ user: { id: string } }>(page, 'GET', 'auth/me')).user.id;
  const id = await startedMatch(page, me);
  matchUrl = `/matches/${id}`;

  await page.goto(matchUrl);
  await page.getByTestId('score-this-match').click();
  await expect(page.getByTestId('scoring')).toBeVisible();
  await expect(page.getByRole('button', { name: '4 runs' })).toBeDisabled(); // openers first
  await chooseOpeners(page, 'Laxman Rao', 'Lingaiah Goud', 'Tirupathi Rao');

  await tap(page, 4);
  await expect(bigScore(page)).toHaveText('4/0');
  // Undo it, then score it again.
  await page.getByRole('button', { name: 'Undo last ball' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Undo ball' }).click();
  await expect(bigScore(page)).toHaveText('0/0');
  await tap(page, 4);
  await tap(page, 1);
  await page.getByRole('group', { name: 'Ball type' }).getByRole('button', { name: 'Wide' }).click();
  await tap(page, 0);
  await expect(bigScore(page)).toHaveText('6/0'); // 4 + 1 + 1 wide
  await tap(page, 0);
  await tap(page, 2);

  // The 2 was really a leg-bye pair: correct it, with a reason.
  // Wides are not counted in the ball number: the 2 was the 4th legal ball.
  await page.getByRole('button', { name: /Correct ball 0\.4 \(2\)/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Runs were').selectOption({ label: 'Leg-byes' });
  await dialog.getByLabel('Runs', { exact: true }).selectOption('2');
  await dialog.getByLabel('Reason *').fill('They were leg-byes');
  await dialog.getByRole('button', { name: 'Save correction' }).click();
  await expect(page.getByText('Ball corrected.')).toBeVisible();
  await expect(bigScore(page)).toHaveText('8/0');

  await tap(page, 0);
  await tap(page, 6); // sixth legal ball (the wide did not count): innings over at 14, target 15
  await expect(page.getByText(/Tigers are batting|Openers and bowler/)).toBeVisible();
});

test('the other side then chases to a result; spectators see the score but cannot score', async ({ page, browser }) => {
  await loginViaUi(page, owner);
  await page.goto(`${matchUrl}/score`);
  await expect(page.getByRole('heading', { name: 'Openers and bowler' })).toBeVisible(); // same organiser scores both sides
  await chooseOpeners(page, 'Tirupathi Rao', 'Tulasi Ram', 'Laxman Rao');
  await tap(page, 6);
  await tap(page, 6);
  await tap(page, 4); // 16 ≥ 15
  await expect(page.getByText('The match is over.')).toBeVisible();

  // A spectator, not logged in.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(matchUrl);
  await expect(visitor.getByTestId('result')).toHaveText(`${village} Tigers won by 1 wicket`);
  await expect(visitor.getByTestId('innings-1')).toHaveText('14/0');
  await expect(visitor.getByTestId('innings-2')).toHaveText('16/0');
  await expect(visitor.getByTestId('score-this-match')).toHaveCount(0);

  await visitor.getByRole('link', { name: 'Full scorecard' }).click();
  const first = visitor.getByTestId('scorecard-innings-1');
  await expect(first.getByText('Laxman Rao')).toBeVisible();
  await first.getByText('Corrections (2)').click(); // the undo and the correction are both recorded
  await expect(first.getByText(/Ball undone/)).toBeVisible();
  await expect(first.getByText(/Ball corrected .* “They were leg-byes”/)).toBeVisible();
});
