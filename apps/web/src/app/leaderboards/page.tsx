'use client';

import type { Leaderboard, LeaderboardCategory, Paged, VillageSummary } from '@mvc/shared-types';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { CATEGORIES, LeaderTable } from '@/components/stats';
import { Alert } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

function LeaderboardsInner() {
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const category = (search.get('category') as LeaderboardCategory | null) ?? 'runs';
  const villageId = search.get('villageId') ?? '';
  const season = search.get('season') ?? '';
  const from = search.get('from') ?? '';
  const to = search.get('to') ?? '';
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [villages, setVillages] = useState<VillageSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const thisYear = new Date().getFullYear();

  /** Filters live in the URL, so a leaderboard can be shared. */
  const set = (changes: Record<string, string>) => {
    const p = new URLSearchParams(search.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    router.replace(`${pathname}${p.size ? `?${p}` : ''}`, { scroll: false });
  };

  useEffect(() => {
    api<Paged<VillageSummary>>('villages', { query: { limit: 50 } })
      .then((p) => setVillages(p.items))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setBoard(null);
    setError(null);
    api<Leaderboard>('leaderboards', { query: { category, limit: 25, ...(villageId ? { villageId } : {}), ...(season ? { season } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) } })
      .then(setBoard)
      .catch((e) => setError(errorMessage(e)));
  }, [category, villageId, season, from, to]);

  const current = CATEGORIES.find((c) => c.key === category) ?? CATEGORIES[0];

  return (
    <div className="stack">
      <div>
        <div className="eyebrow">Statistics</div>
        <h1>Leaderboards</h1>
        <p className="muted" style={{ margin: 0 }}>
          Calculated from the ball-by-ball records of completed public matches.
        </p>
      </div>

      <div className="chip-row" role="group" aria-label="Leaderboard">
        {CATEGORIES.map((c) => (
          <button key={c.key} type="button" className="chip" aria-pressed={c.key === category} onClick={() => set({ category: c.key === 'runs' ? '' : c.key })}>
            {c.label}
          </button>
        ))}
      </div>

      <form className="filter-bar" onSubmit={(e) => e.preventDefault()}>
        <div className="field">
          <label htmlFor="lb-village">Village</label>
          <select id="lb-village" value={villageId} onChange={(e) => set({ villageId: e.target.value })}>
            <option value="">All villages</option>
            {villageId && !villages.some((v) => v.id === villageId) && <option value={villageId}>This village</option>}
            {villages.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="lb-season">Season</label>
          <select id="lb-season" value={season} onChange={(e) => set({ season: e.target.value })}>
            <option value="">All seasons</option>
            {[thisYear, thisYear - 1, thisYear - 2].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="lb-from">From</label>
          <input id="lb-from" type="date" value={from} onChange={(e) => set({ from: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="lb-to">To</label>
          <input id="lb-to" type="date" value={to} onChange={(e) => set({ to: e.target.value })} />
        </div>
      </form>

      <section className="card stack" data-testid="leaderboard">
        <h2>{current.label}</h2>
        {board?.qualification && (
          <p className="muted small" style={{ margin: 0 }} data-testid="qualification">
            Qualification: {board.qualification}.
          </p>
        )}
        {error && <Alert kind="error">{error}</Alert>}
        {!board ? (
          <p className="muted">Loading…</p>
        ) : board.items.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            {board.qualification ? 'Nobody qualifies yet.' : 'No completed matches for these filters yet.'}
          </p>
        ) : (
          <LeaderTable items={board.items} category={board.category} />
        )}
      </section>
    </div>
  );
}

export default function LeaderboardsPage() {
  return (
    <Suspense>
      <LeaderboardsInner />
    </Suspense>
  );
}
