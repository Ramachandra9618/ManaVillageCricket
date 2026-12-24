import { expect, Page, test } from '@playwright/test';
import { fillVillage, loginViaUi, newPhone, RUN } from './helpers';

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

interface Live {
  inningsId: string;
  lastSeq: number;
  battingSide: 'A' | 'B';
  striker: { playerId: string } | null;
  nonStriker: { playerId: string } | null;
}

const village = `Suryapet ${RUN}`;

test('a completed match feeds player, team and village statistics, leaderboards and match search', async ({ page }) => {
  await loginViaUi(page, newPhone(), 'Kishan Reddy');
  const me = (await call<{ user: { id: string } }>(page, 'GET', 'auth/me')).user.id;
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
  const a = await team(`${village} Cobras`, ['Chandra Mohan', 'Chiranjeevi Rao']);
  const b = await team(`${village} Falcons`, ['Fakruddin Shaik', 'Farooq Ahmed']);
  const m = await call<{ id: string }>(page, 'POST', 'matches', {
    teamAId: a.id,
    teamBId: b.id,
    scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
    venue: 'Gandhi Park ground',
    overs: 1,
    playersPerSide: 2,
    title: `Christmas Cup ${RUN}`,
  });
  for (const [side, t] of [['A', a], ['B', b]] as const) {
    await call(page, 'POST', `matches/${m.id}/playing-xi`, { side, playing: t.ids, captainPlayerId: t.ids[0], wicketKeeperPlayerId: t.ids[1] });
    await call(page, 'POST', `matches/${m.id}/scorers`, { side, userId: me });
  }
  await call(page, 'POST', `matches/${m.id}/toss`, { wonBy: 'A', decision: 'BAT' });
  await call(page, 'POST', `matches/${m.id}/start`);

  // Cobras 10/1 (Chandra 4, 6, a dot, then caught by the Falcons keeper); Falcons chase 11 with 6, 6.
  const ball = async (runs: number | 'W') => {
    const live = (await call<{ live: Live }>(page, 'GET', `matches/${m.id}/score`)).live;
    const [bat, bowl] = live.battingSide === 'A' ? [a, b] : [b, a];
    const striker = live.striker?.playerId ?? bat.ids[0];
    await call(page, 'POST', `matches/${m.id}/innings/${live.inningsId}/balls`, {
      clientEventId: crypto.randomUUID(),
      expectedSeq: live.lastSeq,
      strikerId: striker,
      nonStrikerId: live.nonStriker?.playerId ?? bat.ids[1],
      bowlerId: bowl.ids[0],
      runsBat: runs === 'W' ? 0 : runs,
      extraType: 'NONE',
      extraRuns: 0,
      ...(runs === 'W' ? { wicket: { kind: 'CAUGHT', dismissedPlayerId: striker, fielderId: bowl.ids[1] } } : {}),
    });
  };
  for (const r of [4, 6, 0, 'W', 6, 6] as const) await ball(r);

  // Player page: career figures and the match in the record.
  await page.goto(`/players/${a.ids[0]}`);
  const stats = page.getByTestId('player-stats');
  await expect(stats.getByTestId('stat-runs')).toContainText('10');
  await expect(stats.getByTestId('stat-highest')).toContainText('10');
  await expect(stats.getByTestId('stat-matches')).toContainText('1');
  await expect(page.getByTestId('player-history')).toContainText(`${village} Cobras vs ${village} Falcons`);
  await expect(page.getByTestId('player-history')).toContainText('10 (4)');
  await page.goto(`/players/${b.ids[1]}`);
  await expect(page.getByTestId('player-stats').getByTestId('stat-catches')).toContainText('1');

  // Team record.
  await page.goto(`/teams/${b.id}`);
  await expect(page.getByTestId('team-stats').getByTestId('team-won')).toContainText('1');
  await expect(page.getByTestId('team-stats').getByTestId('form')).toHaveAccessibleName('Recent form, latest first: W');

  // Village stats tab, then its leaderboards.
  await page.goto(`/villages/${villageId}?tab=stats`);
  await expect(page.getByTestId('village-stats').getByTestId('village-matches')).toContainText('1');
  await page.getByRole('link', { name: `Full ${village} leaderboards` }).click();
  const board = page.getByTestId('leaderboard');
  await expect(board.getByRole('row').nth(1)).toContainText('Fakruddin Shaik');
  await expect(board.getByRole('row').nth(1)).toContainText('12');
  await page.getByRole('button', { name: 'Best strike rate' }).click();
  await expect(page.getByTestId('qualification')).toHaveText('Qualification: At least 30 balls faced.');
  await expect(board.getByText('Nobody qualifies yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Most wickets' }).click();
  await expect(board.getByRole('row').nth(1)).toContainText('Fakruddin Shaik');

  // Match history search.
  await page.goto('/matches?tab=RESULTS');
  await page.getByLabel('Search').fill(`Christmas Cup ${RUN}`);
  const list = page.getByTestId('match-list');
  await expect(list.getByRole('link')).toHaveCount(1);
  await expect(list).toContainText(`${village} Falcons won by 1 wicket`);
  await page.getByLabel('Type').selectOption('INTER_VILLAGE');
  await expect(page.getByText('No matches match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByLabel('Search')).toHaveValue('');
});
