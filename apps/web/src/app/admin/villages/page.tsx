'use client';

import type { Paged, VillageSummary } from '@mvc/shared-types';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ErrorText, fmtDate, Pager, VillageStatusBadge } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export default function AdminVillagesPage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [applied, setApplied] = useState({ q: '', status: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<VillageSummary> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Paged<VillageSummary>>('admin/villages', { query: { ...applied, page, limit: 25 } }));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [applied, page]);
  useEffect(() => {
    void load();
  }, [load]);

  async function setVillageStatus(v: VillageSummary, action: 'SUSPEND' | 'REACTIVATE') {
    const reason = prompt(action === 'SUSPEND' ? `Reason for suspending ${v.name}?` : `Reason for reactivating ${v.name}?`);
    if (!reason) return;
    setError(null);
    try {
      await api(`admin/villages/${v.id}/status`, { method: 'PATCH', body: { action, reason } });
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="stack">
      <h1>Villages</h1>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setApplied({ q, status });
        }}
      >
        <input aria-label="Search" placeholder="Village name" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 260 }} />
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 'auto' }}>
          <option value="">Any status</option>
          <option value="ACTIVE">Active</option>
          <option value="PENDING_REVIEW">Awaiting verification</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="REJECTED_DUPLICATE">Rejected duplicate</option>
        </select>
        <button className="btn btn-secondary">Filter</button>
      </form>
      <ErrorText error={error} />
      {data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Village</th>
                <th>Location</th>
                <th>Members</th>
                <th>Status</th>
                <th>Registered</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((v) => (
                <tr key={v.id}>
                  <td>
                    <Link href={`/villages/${v.id}`}>{v.name}</Link>
                  </td>
                  <td className="small">
                    {v.mandal}, {v.district}, {v.stateCode}
                  </td>
                  <td>{v.memberCount}</td>
                  <td>
                    <VillageStatusBadge status={v.status} />
                  </td>
                  <td className="small">{fmtDate(v.createdAt)}</td>
                  <td>
                    {(v.status === 'ACTIVE' || v.status === 'PENDING_REVIEW') && (
                      <button className="btn btn-secondary btn-small" onClick={() => setVillageStatus(v, 'SUSPEND')}>
                        Suspend
                      </button>
                    )}
                    {v.status === 'SUSPENDED' && (
                      <button className="btn btn-secondary btn-small" onClick={() => setVillageStatus(v, 'REACTIVATE')}>
                        Reactivate
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />}
    </div>
  );
}
