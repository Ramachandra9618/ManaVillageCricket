'use client';

import type { MatchSummary, Paged } from '@mvc/shared-types';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { IconCalendar, IconPlus } from '@/components/icons';
import { MatchCard } from '@/components/matches';
import { Alert, Pager } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type Tab = 'UPCOMING' | 'LIVE' | 'RESULTS' | 'MINE';

function MatchesInner() {
  const { me } = useAuth();
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = (search.get('tab') as Tab | null) ?? 'UPCOMING';
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<MatchSummary> | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Search and filters (Phase 6): text is debounced; the rest apply at once.
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [matchType, setMatchType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [text]);
  const filtered = !!(q || matchType || from || to);

  const load = useCallback(async () => {
    setData(null);
    try {
      setError(null);
      const filters = { ...(q ? { q } : {}), ...(matchType ? { matchType } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) };
      const query = tab === 'MINE' ? { mine: true, when: 'ALL', page, limit: 24, ...filters } : { when: tab, page, limit: 24, ...filters };
      setData(await api<Paged<MatchSummary>>('matches', { query }));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [tab, page, q, matchType, from, to]);
  useEffect(() => {
    void load();
  }, [load]);

  const tabs: Array<[Tab, string]> = [
    ['UPCOMING', 'Upcoming'],
    ['LIVE', 'Live'],
    ['RESULTS', 'Results'],
    ...(me ? ([['MINE', 'My matches']] as Array<[Tab, string]>) : []),
  ];

  return (
    <div className="stack">
      <div className="row spread">
        <div>
          <div className="eyebrow">Matches</div>
          <h1>Village cricket fixtures</h1>
          <p className="muted" style={{ margin: 0 }}>
            Friendly matches inside a village, and challenges between villages.
          </p>
        </div>
        {me && (
          <Link href="/matches/new" className="btn btn-accent" prefetch={false}>
            <IconPlus /> Create match
          </Link>
        )}
      </div>
      <nav className="tabs page-tabs" aria-label="Match lists">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            className={tab === key ? 'active' : ''}
            aria-current={tab === key ? 'page' : undefined}
            onClick={() => {
              setPage(1);
              router.replace(key === 'UPCOMING' ? pathname : `${pathname}?tab=${key}`, { scroll: false });
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <form className="filter-bar" role="search" onSubmit={(e) => e.preventDefault()}>
        <div className="field">
          <label htmlFor="mq">Search</label>
          <input id="mq" type="search" placeholder="Team, village, venue or title" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="mtype">Type</label>
          <select id="mtype" value={matchType} onChange={(e) => (setMatchType(e.target.value), setPage(1))}>
            <option value="">All matches</option>
            <option value="SAME_VILLAGE">Village matches</option>
            <option value="INTER_VILLAGE">Inter-village</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="mfrom">From</label>
          <input id="mfrom" type="date" value={from} onChange={(e) => (setFrom(e.target.value), setPage(1))} />
        </div>
        <div className="field">
          <label htmlFor="mto">To</label>
          <input id="mto" type="date" value={to} onChange={(e) => (setTo(e.target.value), setPage(1))} />
        </div>
        {filtered && (
          <button type="button" className="btn btn-secondary btn-small" onClick={() => (setText(''), setQ(''), setMatchType(''), setFrom(''), setTo(''), setPage(1))}>
            Clear
          </button>
        )}
      </form>
      {error && <Alert kind="error">{error}</Alert>}
      {!data ? (
        <p className="muted">Loading…</p>
      ) : data.items.length === 0 ? (
        <div className="card empty">
          <IconCalendar />
          <p style={{ margin: 0 }}>
            {filtered ? 'No matches match these filters.' : tab === 'LIVE' ? 'No matches are being played right now.' : tab === 'RESULTS' ? 'No finished matches yet.' : tab === 'MINE' ? 'You have no matches yet.' : 'No upcoming matches.'}
          </p>
          {me && tab !== 'RESULTS' && (
            <Link href="/matches/new" className="btn" style={{ marginTop: '0.75rem' }} prefetch={false}>
              Create a match
            </Link>
          )}
        </div>
      ) : (
        <div className="grid" data-testid="match-list">
          {data.items.map((m) => (
            <MatchCard key={m.id} m={m} />
          ))}
        </div>
      )}
      {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />}
    </div>
  );
}

export default function MatchesPage() {
  return (
    <Suspense>
      <MatchesInner />
    </Suspense>
  );
}
