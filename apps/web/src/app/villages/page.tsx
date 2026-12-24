'use client';

import type { Paged, VillageSummary } from '@mvc/shared-types';
import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Pager, plural, VillageStatusBadge } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { VillageMark } from '@/components/identity';
import { useDistricts, useMandals, useStates } from '@/lib/useStates';

export default function VillageSearch() {
  const { me } = useAuth();
  const states = useStates();
  const [filters, setFilters] = useState({ q: '', stateCode: '', districtCode: '', mandalCode: '' });
  const [applied, setApplied] = useState({ q: '', stateCode: '', district: '', mandal: '' });
  const districts = useDistricts(filters.stateCode);
  const mandals = useMandals(filters.districtCode);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<VillageSummary> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await api<Paged<VillageSummary>>('villages', { query: { ...applied, page, limit: 20 } }));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [applied, page]);

  useEffect(() => {
    void load();
  }, [load]);

  function submit(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    // Filter by official names, which also finds villages registered before the LGD lists existed.
    const nameOf = (items: Array<{ code: number; name: string }>, code: string) => items.find((i) => String(i.code) === code)?.name ?? '';
    setApplied({ q: filters.q, stateCode: filters.stateCode, district: nameOf(districts.items, filters.districtCode), mandal: nameOf(mandals.items, filters.mandalCode) });
  }

  return (
    <div className="stack">
      <div className="row spread">
        <div>
          <div className="eyebrow">Villages</div>
          <h1>Find your village</h1>
          <p className="muted" style={{ margin: 0 }}>
            Search by name, or narrow down by state, district and mandal.
          </p>
        </div>
        {me && (
          <Link href="/villages/new" className="btn">
            Register a village
          </Link>
        )}
      </div>
      <form className="card" onSubmit={submit} role="search">
        <div className="form-grid">
          <div className="field">
            <label htmlFor="q">Village name</label>
            <input id="q" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="e.g. Kothapalli" />
            <div className="hint">Spelling variations are matched (Kotapalli finds Kothapalli).</div>
          </div>
          <div className="field">
            <label htmlFor="state">State</label>
            <select id="state" value={filters.stateCode} onChange={(e) => setFilters({ ...filters, stateCode: e.target.value, districtCode: '', mandalCode: '' })}>
              <option value="">All states</option>
              {states.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="district">District</label>
            <select
              id="district"
              value={filters.districtCode}
              disabled={!filters.stateCode}
              onChange={(e) => setFilters({ ...filters, districtCode: e.target.value, mandalCode: '' })}
            >
              <option value="">{filters.stateCode ? 'All districts' : 'Select a state first'}</option>
              {districts.items.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="mandal">Mandal / Taluk</label>
            <select id="mandal" value={filters.mandalCode} disabled={!filters.districtCode} onChange={(e) => setFilters({ ...filters, mandalCode: e.target.value })}>
              <option value="">{filters.districtCode ? 'All mandals' : 'Select a district first'}</option>
              {mandals.items.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button className="btn">Search</button>
      </form>

      {error && <Alert kind="error">{error}</Alert>}
      {data && (
        <>
          <p className="muted small">{data.total === 1 ? '1 village' : `${data.total} villages`}</p>
          {data.items.length === 0 ? (
            <div className="card">
              <p>No villages found.</p>
              {me && (
                <p className="small">
                  Can&apos;t find yours? <Link href="/villages/new">Register it</Link>.
                </p>
              )}
            </div>
          ) : (
            <div className="grid" data-testid="village-results">
              {data.items.map((v) => (
                <Link key={v.id} href={`/villages/${v.id}`} className="card card-link">
                  <div className="card-title">
                    <VillageMark name={v.name} id={v.id} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="row spread">
                        <h3>{v.name}</h3>
                        {v.status !== 'ACTIVE' && <VillageStatusBadge status={v.status} />}
                      </div>
                      <div className="muted small">
                        {v.mandal} mandal · {v.district} · {v.stateName}
                      </div>
                    </div>
                  </div>
                  <div className="chips" style={{ marginTop: '0.7rem' }}>
                    <span className="chip">{plural(v.memberCount ?? 0, 'member')}</span>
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
