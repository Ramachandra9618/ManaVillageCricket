import { expect, Page, test, WebSocketRoute } from '@playwright/test';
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
const village = `Nakrekal ${RUN}`;

/** A 2-over, 2-a-side village match, started through the API; the organiser scores both sides. */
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
  const a = await team(`${village} Eagles`, ['Eshwar Rao', 'Ekanath Goud']);
  const b = await team(`${village} Hawks`, ['Hanumanth Rao', 'Harinath Yadav']);
  const m = await call<{ id: string; shareSlug: string }>(page, 'POST', 'matches', { teamAId: a.id, teamBId: b.id, scheduledAt: new Date(Date.now() + 3_600_000).toISOString(), venue: 'Tank bund ground', overs: 2, playersPerSide: 2 });
  for (const [side, t] of [['A', a], ['B', b]] as const) {
    await call(page, 'POST', `matches/${m.id}/playing-xi`, { side, playing: t.ids, captainPlayerId: t.ids[0], wicketKeeperPlayerId: t.ids[1] });
    await call(page, 'POST', `matches/${m.id}/scorers`, { side, userId: me });
  }
  await call(page, 'POST', `matches/${m.id}/toss`, { wonBy: 'A', decision: 'BAT' });
  return m;
}

const tap = (page: Page, runs: number) => page.getByRole('button', { name: `${runs} run${runs === 1 ? '' : 's'}`, exact: true }).click();
/** Faster than the 10 s polling fallback (and the 30 s poll while connected): only a push can make it. */
const PUSH = { timeout: 3_000 };

test('spectators see each ball instantly, catch up after reconnecting, and can share the match', async ({ page, browser }) => {
  await loginViaUi(page, owner, 'Kishan Reddy');
  const me = (await call<{ user: { id: string } }>(page, 'GET', 'auth/me')).user.id;
  const m = await startedMatch(page, me);

  // A spectator who is not logged in opens the match before it starts.
  const context = await browser.newContext();
  // The spectator's live connection goes through Playwright, so the test can cut it like a lost signal.
  let signal = true;
  const sockets: WebSocketRoute[] = [];
  await context.routeWebSocket(/\/socket\.io\//, (ws) => {
    if (!signal) return void ws.close();
    ws.connectToServer();
    sockets.push(ws);
  });
  const visitor = await context.newPage();
  await visitor.goto(`/matches/${m.id}`);
  await expect(visitor.getByTestId('live-indicator')).toHaveText('Live updates');
  await expect(visitor.getByTestId('live-indicator')).toHaveAttribute('data-state', 'live');

  // The organiser starts the match: the spectator's page changes status without a refresh.
  await call(page, 'POST', `matches/${m.id}/start`);
  await expect(visitor.getByTestId('scoreboard')).toBeVisible(PUSH);

  await page.goto(`/matches/${m.id}/score`);
  await page.getByLabel('Striker', { exact: true }).selectOption({ label: 'Eshwar Rao' });
  await page.getByLabel('Non-striker').selectOption({ label: 'Ekanath Goud' });
  await page.getByLabel('Opening bowler').selectOption({ label: 'Hanumanth Rao · 0.0 ov, 0-0' });
  await tap(page, 4);
  await expect(visitor.getByTestId('innings-1')).toHaveText('4/0', PUSH);
  await tap(page, 1);
  await expect(visitor.getByTestId('innings-1')).toHaveText('5/0', PUSH);
  await expect(visitor.getByTestId('recent-balls')).toContainText('4');

  // The spectator loses signal; two balls are bowled meanwhile; back online, the page catches up.
  signal = false;
  for (const ws of sockets.splice(0)) await ws.close();
  await expect(visitor.getByTestId('live-indicator')).toHaveText(/Reconnecting/);
  await tap(page, 6);
  await tap(page, 2);
  await expect(page.getByTestId('big-score')).toHaveText('13/0');
  signal = true; // the next reconnect attempt (at most 10 s away) gets through
  await expect(visitor.getByTestId('live-indicator')).toHaveText('Live updates', { timeout: 15_000 });
  await expect(visitor.getByTestId('innings-1')).toHaveText('13/0');
  // Each ball once, in order.
  await expect(visitor.getByTestId('recent-balls')).toHaveText(/^4\s*1\s*6\s*2$/);

  // Sharing: the WhatsApp message carries the score and the short link; the link opens the match.
  const share = visitor.getByTestId('share-match');
  await expect(share.getByLabel('Share link')).toHaveValue(new RegExp(`/m/${m.shareSlug}$`));
  const href = await share.getByRole('link', { name: 'Share on WhatsApp' }).getAttribute('href');
  const message = decodeURIComponent(href!.split('?text=')[1]);
  expect(message).toContain(`${village} Eagles 13/0 (0.4 ov) vs ${village} Hawks`);
  expect(message).toContain('Live now');
  expect(message).toContain(`/m/${m.shareSlug}`);

  const friend = await (await browser.newContext()).newPage();
  await friend.goto(`/m/${m.shareSlug}`);
  await expect(friend).toHaveURL(new RegExp(`/matches/${m.id}$`));
  await expect(friend.getByTestId('innings-1')).toHaveText('13/0');
  // A spectator gets no scoring controls.
  await expect(friend.getByTestId('score-this-match')).toHaveCount(0);

  await friend.goto('/m/doesNotExist');
  await expect(friend.getByRole('heading', { name: 'Match not found' })).toBeVisible();
});
