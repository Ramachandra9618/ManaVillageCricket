'use client';

import type { AdminUserDto, Paged, VillageSummary } from '@mvc/shared-types';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ErrorText, fmtDate, Pager } from '@/components/ui';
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
  const [adding, setAdding] = useState<AdminUserDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
      {notice && <Alert kind="ok">{notice}</Alert>}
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
                    {u.status === 'ACTIVE' && (
                      <button className="btn btn-small" aria-label={`Add ${u.fullName ?? 'user'} to a village`} onClick={() => setAdding(u)}>
                        Add to village
                      </button>
                    )}{' '}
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
      {adding && (
        <AddToVillage
          user={adding}
          onClose={() => setAdding(null)}
          onDone={async (msg) => {
            setAdding(null);
            setNotice(msg);
            await load();
          }}
        />
      )}
    </div>
  );
}

/** Pick a village and make the user an approved member of it. */
function AddToVillage({ user, onClose, onDone }: { user: AdminUserDto; onClose: () => void; onDone: (msg: string) => Promise<void> }) {
  const [q, setQ] = useState('');
  const [villages, setVillages] = useState<VillageSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      api<Paged<VillageSummary>>('admin/villages', { query: { q: q.trim() || undefined, status: 'ACTIVE', limit: 10 } })
        .then((r) => setVillages(r.items))
        .catch((e) => setError(errorMessage(e)));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  async function add(v: VillageSummary) {
    setBusy(true);
    setError(null);
    try {
      await api(`admin/users/${user.id}/memberships`, { method: 'POST', body: { villageId: v.id } });
      await onDone(`${user.fullName ?? 'The user'} is now a member of ${v.name}.`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="card dialog stack" role="dialog" aria-modal="true" aria-label={`Add ${user.fullName ?? 'user'} to a village`} onClick={(e) => e.stopPropagation()}>
        <h2>Add {user.fullName ?? 'this user'} to a village</h2>
        <p className="muted small" style={{ margin: 0 }}>
          They become an approved member straight away. A pending request of theirs for that village is approved.
        </p>
        <input aria-label="Search villages" placeholder="Village name" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <ErrorText error={error} />
        <ul className="list">
          {villages.map((v) => (
            <li key={v.id} className="row spread">
              <div>
                <strong>{v.name}</strong>
                <div className="muted small">
                  {v.mandal}, {v.district}
                </div>
              </div>
              <button className="btn btn-small" disabled={busy || !!user.villages?.includes(v.name)} onClick={() => add(v)}>
                {user.villages?.includes(v.name) ? 'Member' : 'Add'}
              </button>
            </li>
          ))}
          {villages.length === 0 && <li className="muted small">No villages found.</li>}
        </ul>
        <div>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
