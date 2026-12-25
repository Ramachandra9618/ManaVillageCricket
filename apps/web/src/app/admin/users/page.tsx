'use client';

import type { AdminUserDto, Paged } from '@mvc/shared-types';
import { useCallback, useEffect, useState } from 'react';
import { ErrorText, fmtDate, Pager } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ResetPinButton } from '@/components/ResetPin';

export default function AdminUsersPage() {
  const { me } = useAuth();
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const [village, setVillage] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<AdminUserDto> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Paged<AdminUserDto>>('admin/users', { query: { q: applied, village: village || undefined, page, limit: 25 } }));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [applied, village, page]);
  useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(u: AdminUserDto, status: 'ACTIVE' | 'SUSPENDED') {
    const reason = prompt(status === 'SUSPENDED' ? `Reason for suspending ${u.fullName ?? 'this user'}? (they will be logged out everywhere)` : 'Reason for reactivating?');
    if (!reason) return;
    setError(null);
    try {
      await api(`admin/users/${u.id}/status`, { method: 'PATCH', body: { status, reason } });
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="stack">
      <h1>Users</h1>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setApplied(q);
        }}
      >
        <input aria-label="Search users" placeholder="Name or full phone number" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 300 }} />
        <button className="btn btn-secondary">Search</button>
        <select
          aria-label="Village"
          value={village}
          onChange={(e) => {
            setPage(1);
            setVillage(e.target.value);
          }}
          style={{ maxWidth: 240 }}
        >
          <option value="">Everyone</option>
          <option value="NONE">Not in any village</option>
          <option value="ANY">In a village</option>
        </select>
      </form>
      <ErrorText error={error} />
      {data && <p className="muted small">{data.total} {data.total === 1 ? 'person' : 'people'}, newest sign-ups first</p>}
      {data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Phone</th>
                <th>Villages</th>
                <th>Status</th>
                <th>Roles</th>
                <th>Signed up</th>
                <th>Last login</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((u) => (
                <tr key={u.id}>
                  <td>{u.fullName ?? <span className="muted">(no name)</span>}</td>
                  <td className="small">{u.phoneMasked}</td>
                  <td className="small">{u.villages?.length ? u.villages.join(', ') : <span className="muted">None</span>}</td>
                  <td>
                    <span className={`badge ${u.status === 'ACTIVE' ? 'badge-ok' : 'badge-danger'}`}>{u.status}</span>
                  </td>
                  <td className="small">{u.roles.join(', ') || '—'}</td>
                  <td className="small">{fmtDate(u.createdAt)}</td>
                  <td className="small">{fmtDate(u.lastLoginAt)}</td>
                  <td>
                    {u.id !== me?.user.id && u.status === 'ACTIVE' && <ResetPinButton path={`admin/users/${u.id}/pin-reset`} name={u.fullName ?? 'this user'} />}{' '}
                    {u.id !== me?.user.id &&
                      (u.status === 'ACTIVE' ? (
                        <button className="btn btn-secondary btn-small" onClick={() => setStatus(u, 'SUSPENDED')}>
                          Suspend
                        </button>
                      ) : (
                        <button className="btn btn-secondary btn-small" onClick={() => setStatus(u, 'ACTIVE')}>
                          Reactivate
                        </button>
                      ))}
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
