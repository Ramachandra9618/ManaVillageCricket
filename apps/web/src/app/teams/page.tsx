'use client';

import type { Paged, TeamSummary } from '@mvc/shared-types';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { IconSearch, IconShield } from '@/components/icons';
import { TeamCrest } from '@/components/identity';
import { Alert, Pager } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export default function TeamsPage() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<TeamSummary> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await api<Paged<TeamSummary>>('teams', { query: { q: q.trim() || undefined, page, limit: 24 } }));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [q, page]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="stack">
      <div>
        <div className="eyebrow">Teams</div>
        <h1>Find a team</h1>
        <p className="muted">Every team belongs to a village. To create one, open your village and go to its Teams tab.</p>
      </div>
      <div className="search-bar" role="search">
        <IconSearch />
        <input
          aria-label="Search teams"
          placeholder="Search teams by name"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {data && (
        <>
          <p className="muted small">{data.total === 1 ? '1 team' : `${data.total} teams`}</p>
          {data.items.length === 0 ? (
            <div className="card empty">
              <IconShield />
              <p style={{ margin: 0 }}>No teams found.</p>
            </div>
          ) : (
            <div className="grid">
              {data.items.map((t) => (
                <Link key={t.id} href={`/teams/${t.id}`} className="card card-link">
                  <div className="card-title">
                    <TeamCrest name={t.name} id={t.id} />
                    <div>
                      <h3>{t.name}</h3>
                      <div className="muted small">
                        {t.villageName} · {t.villagePlace.mandal}, {t.villagePlace.district}
                      </div>
                    </div>
                  </div>
                  <div className="chips" style={{ marginTop: '0.7rem' }}>
                    <span className="chip">{t.playerCount === 1 ? '1 player' : `${t.playerCount} players`}</span>
                    {t.captain && <span className="chip">Captain: {t.captain.displayName}</span>}
                  </div>
                </Link>
              ))}
            </div>
          )}
          <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />
        </>
      )}
    </div>
  );
}
