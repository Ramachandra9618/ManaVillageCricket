'use client';

import type { AuditLogDto, Paged } from '@mvc/shared-types';
import { useCallback, useEffect, useState } from 'react';
import { ErrorText, fmtDate, Pager } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export default function AuditPage() {
  const [filters, setFilters] = useState({ action: '', entityType: '', entityId: '' });
  const [applied, setApplied] = useState(filters);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<AuditLogDto> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Paged<AuditLogDto>>('admin/audit-logs', { query: { ...applied, page, limit: 50 } }));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [applied, page]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="stack">
      <h1>Audit log</h1>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setApplied(filters);
        }}
      >
        <input aria-label="Action" placeholder="Action (e.g. VILLAGE_REGISTERED)" value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value.trim().toUpperCase() })} style={{ maxWidth: 280 }} />
        <input aria-label="Entity type" placeholder="Entity type (village, user…)" value={filters.entityType} onChange={(e) => setFilters({ ...filters, entityType: e.target.value.trim() })} style={{ maxWidth: 200 }} />
        <input aria-label="Entity id" placeholder="Entity id" value={filters.entityId} onChange={(e) => setFilters({ ...filters, entityId: e.target.value.trim() })} style={{ maxWidth: 300 }} />
        <button className="btn btn-secondary">Filter</button>
      </form>
      <ErrorText error={error} />
      {data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Action</th>
                <th>Actor</th>
                <th>Entity</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id}>
                  <td className="small" style={{ whiteSpace: 'nowrap' }}>
                    {fmtDate(a.createdAt)}
                  </td>
                  <td className="small">
                    <code>{a.action}</code>
                  </td>
                  <td className="small">{a.actor?.displayName ?? 'System / anonymous'}</td>
                  <td className="small">
                    {a.entityType}
                    {a.entityId && <div className="muted">{a.entityId}</div>}
                  </td>
                  <td className="small">
                    <code style={{ wordBreak: 'break-word' }}>{Object.keys(a.metadata).length ? JSON.stringify(a.metadata) : ''}</code>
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
