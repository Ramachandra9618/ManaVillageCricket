'use client';

import type { Paged, VillageReviewItem } from '@mvc/shared-types';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ErrorText, fmtDate, Pager } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export default function ReviewsPage() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<VillageReviewItem> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await api<Paged<VillageReviewItem>>('admin/village-reviews', { query: { page, limit: 10 } }));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [page]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="stack">
      <h1>Duplicate review</h1>
      <p className="muted">Villages registered despite a possible-duplicate warning. Approve genuine villages, or close duplicates and point users to the original.</p>
      <ErrorText error={error} />
      {data?.items.length === 0 && <Alert kind="ok">Nothing to review.</Alert>}
      {data?.items.map((item) => <ReviewCard key={item.village.id} item={item} onDone={load} />)}
      {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />}
    </div>
  );
}

function ReviewCard({ item, onDone }: { item: VillageReviewItem; onDone: () => Promise<void> }) {
  const [note, setNote] = useState('');
  const [original, setOriginal] = useState(item.candidates[0]?.village.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const v = item.village;

  async function resolve(decision: 'APPROVE' | 'REJECT_AS_DUPLICATE') {
    setError(null);
    try {
      await api(`admin/village-reviews/${v.id}/resolve`, {
        method: 'POST',
        body: { decision, note, ...(decision === 'REJECT_AS_DUPLICATE' ? { duplicateOfVillageId: original } : {}) },
      });
      await onDone();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <section className="card stack" data-testid="review-card">
      <div className="row spread">
        <div>
          <h2 style={{ marginBottom: 0 }}>
            <Link href={`/villages/${v.id}`}>{v.name}</Link>
          </h2>
          <div className="muted small">
            {v.mandal} mandal, {v.district}, {v.stateName}
            {v.latitude !== null && ` · ${v.latitude}, ${v.longitude}`}
          </div>
          <div className="muted small">
            Registered by {item.registeredBy.displayName} on {fmtDate(v.createdAt)}
          </div>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Possible original</th>
              <th>Location</th>
              <th>Score</th>
              <th>Reasons</th>
            </tr>
          </thead>
          <tbody>
            {item.candidates.map((c) => (
              <tr key={c.id}>
                <td>
                  <label className="checkbox">
                    <input type="radio" name={`orig-${v.id}`} checked={original === c.village.id} onChange={() => setOriginal(c.village.id)} />
                    <Link href={`/villages/${c.village.id}`}>{c.village.name}</Link>
                  </label>
                </td>
                <td className="small">
                  {c.village.mandal}, {c.village.district}
                  {c.distanceKm !== null && ` · ${c.distanceKm} km`}
                </td>
                <td>{Math.round(c.score * 100)}%</td>
                <td className="small">{c.reasons.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <label htmlFor={`note-${v.id}`}>Decision note</label>
        <input id={`note-${v.id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Confirmed with gram panchayat" />
      </div>
      <ErrorText error={error} />
      <div className="row">
        <button className="btn" disabled={note.trim().length < 3} onClick={() => resolve('APPROVE')}>
          Approve as a distinct village
        </button>
        <button className="btn btn-danger" disabled={note.trim().length < 3 || !original} onClick={() => resolve('REJECT_AS_DUPLICATE')}>
          Reject as duplicate of selected
        </button>
      </div>
    </section>
  );
}
