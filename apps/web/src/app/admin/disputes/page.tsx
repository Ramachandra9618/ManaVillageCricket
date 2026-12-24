'use client';

import type { AccessRequestDto, Paged } from '@mvc/shared-types';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ErrorText, fmtDate, Pager } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export default function DisputesPage() {
  const [type, setType] = useState<'OWNERSHIP_DISPUTE' | 'ADMIN_ACCESS' | ''>('OWNERSHIP_DISPUTE');
  const [status, setStatus] = useState('PENDING');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<AccessRequestDto> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Paged<AccessRequestDto>>('admin/access-requests', { query: { type, status, page, limit: 20 } }));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [type, status, page]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="stack">
      <h1>Ownership disputes &amp; admin access</h1>
      <div className="row">
        <select aria-label="Type" value={type} onChange={(e) => { setType(e.target.value as typeof type); setPage(1); }} style={{ width: 'auto' }}>
          <option value="OWNERSHIP_DISPUTE">Ownership disputes</option>
          <option value="ADMIN_ACCESS">Admin access requests</option>
          <option value="">All</option>
        </select>
        <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} style={{ width: 'auto' }}>
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </div>
      <ErrorText error={error} />
      {data?.items.length === 0 && <Alert kind="ok">No requests.</Alert>}
      {data?.items.map((r) => <RequestCard key={r.id} r={r} onDone={load} />)}
      {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />}
    </div>
  );
}

function RequestCard({ r, onDone }: { r: AccessRequestDto; onDone: () => Promise<void> }) {
  const [note, setNote] = useState('');
  const [keepOwner, setKeepOwner] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function resolve(decision: 'GRANT_ADMIN' | 'TRANSFER_OWNERSHIP' | 'REJECT') {
    if (decision === 'TRANSFER_OWNERSHIP' && !confirm(`Transfer ownership of ${r.village?.name} to ${r.requester.displayName}?`)) return;
    setError(null);
    try {
      await api(`admin/access-requests/${r.id}/resolve`, { method: 'POST', body: { decision, note, keepPreviousOwnerAsAdmin: keepOwner } });
      await onDone();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <section className="card stack" data-testid="access-request">
      <div>
        <span className="badge">{r.type === 'OWNERSHIP_DISPUTE' ? 'Ownership dispute' : 'Admin access'}</span>{' '}
        <span className="badge">{r.status}</span>
        <h2 style={{ margin: '0.4rem 0 0' }}>{r.village && <Link href={`/villages/${r.villageId}`}>{r.village.name}</Link>}</h2>
        {r.village && (
          <div className="muted small">
            {r.village.mandal}, {r.village.district}, {r.village.stateName} · Current owner: {r.currentOwnerDisplayName ?? '—'}
          </div>
        )}
      </div>
      <p>
        <strong>{r.requester.displayName}</strong> on {fmtDate(r.createdAt)}: “{r.reason}”
      </p>
      {r.status === 'PENDING' ? (
        <>
          <div>
            <label htmlFor={`n-${r.id}`}>Decision note</label>
            <input id={`n-${r.id}`} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {r.type === 'OWNERSHIP_DISPUTE' && (
            <label className="checkbox small">
              <input type="checkbox" checked={keepOwner} onChange={(e) => setKeepOwner(e.target.checked)} /> When transferring, keep the previous owner as an admin
            </label>
          )}
          <ErrorText error={error} />
          <div className="row">
            {r.type === 'OWNERSHIP_DISPUTE' && (
              <button className="btn" disabled={note.trim().length < 3} onClick={() => resolve('TRANSFER_OWNERSHIP')}>
                Transfer ownership
              </button>
            )}
            <button className={r.type === 'OWNERSHIP_DISPUTE' ? 'btn btn-secondary' : 'btn'} disabled={note.trim().length < 3} onClick={() => resolve('GRANT_ADMIN')}>
              Grant admin
            </button>
            <button className="btn btn-secondary" disabled={note.trim().length < 3} onClick={() => resolve('REJECT')}>
              Reject
            </button>
          </div>
        </>
      ) : (
        <p className="muted small">
          Decided {fmtDate(r.decidedAt)} {r.resolution ? `(${r.resolution})` : ''} {r.decisionNote ? `: ${r.decisionNote}` : ''}
        </p>
      )}
    </section>
  );
}
