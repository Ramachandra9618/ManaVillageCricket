'use client';

import type { AccessRequestDto, MemberDto, Paged, VillageAdminDto, VillageDetail } from '@mvc/shared-types';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ErrorText, fmtDate, Pager, RoleBadge } from '@/components/ui';
import { toVillagePayload, VillageFields, villageFormValues, VillageFormValues } from '@/components/VillageFields';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ResetPinButton } from '@/components/ResetPin';

/** Village administration (village admins and Platform Admins): requests, members, admins, settings. */
type Tab = 'requests' | 'members' | 'admins' | 'access' | 'edit';

export function ManagePanel({ village, onChanged }: { village: VillageDetail; onChanged: () => Promise<void> }) {
  const [tab, setTab] = useState<Tab>('requests');
  const tabs: Array<[Tab, string]> = [
    ['requests', 'Membership requests'],
    ['members', 'Members'],
    ['admins', 'Admins'],
    ['access', 'Admin access requests'],
    ['edit', 'Edit details'],
  ];
  return (
    <section className="card stack" aria-label="Village administration">
      <h2>Manage village</h2>
      <div className="tabs" role="tablist">
        {tabs.map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'requests' && <MemberList village={village} status="PENDING" onChanged={onChanged} />}
      {tab === 'members' && <MemberList village={village} status="APPROVED" onChanged={onChanged} />}
      {tab === 'admins' && <AdminList village={village} onChanged={onChanged} />}
      {tab === 'access' && <AccessRequests village={village} onChanged={onChanged} />}
      {tab === 'edit' && <EditVillage village={village} onChanged={onChanged} />}
    </section>
  );
}

function MemberList({ village, status, onChanged }: { village: VillageDetail; status: 'PENDING' | 'APPROVED'; onChanged: () => Promise<void> }) {
  const { me } = useAuth();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<MemberDto> | null>(null);
  const [showSuspended, setShowSuspended] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const effective = status === 'APPROVED' && showSuspended ? 'SUSPENDED' : status;

  const load = useCallback(async () => {
    setData(await api<Paged<MemberDto>>(`villages/${village.id}/members`, { query: { status: effective, page, limit: 20 } }));
  }, [village.id, effective, page]);
  useEffect(() => {
    void load().catch((e) => setError(errorMessage(e)));
  }, [load]);

  async function decide(m: MemberDto, action: 'APPROVE' | 'REJECT' | 'SUSPEND' | 'REINSTATE') {
    setError(null);
    try {
      await api(`villages/${village.id}/members/${m.membershipId}`, { method: 'PATCH', body: { action } });
      await load();
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function promote(m: MemberDto) {
    setError(null);
    try {
      await api(`villages/${village.id}/admins`, { method: 'POST', body: { userId: m.user.id } });
      await load();
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function addAsPlayer(m: MemberDto, confirmNotDuplicate = false) {
    setError(null);
    try {
      await api(`villages/${village.id}/players`, { method: 'POST', body: { memberUserId: m.user.id, ...(confirmNotDuplicate ? { confirmNotDuplicate } : {}) } });
      await load();
      await onChanged();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PLAYER_POSSIBLE_DUPLICATE') {
        const names = ((e.details as { candidates?: Array<{ player: { displayName: string } }> })?.candidates ?? []).map((c) => c.player.displayName).join(', ');
        if (confirm(`Players with similar names are already in ${village.name}: ${names}.\n\nIf one of them is ${m.user.displayName}, cancel and ask an admin to link it instead. Add ${m.user.displayName} as a new player?`)) {
          return addAsPlayer(m, true);
        }
        return;
      }
      setError(errorMessage(e));
    }
  }

  return (
    <div className="stack">
      {status === 'APPROVED' && (
        <label className="checkbox small">
          <input type="checkbox" checked={showSuspended} onChange={(e) => setShowSuspended(e.target.checked)} /> Show suspended members
        </label>
      )}
      <ErrorText error={error} />
      {!data ? (
        <p className="muted">Loading…</p>
      ) : data.items.length === 0 ? (
        <p className="muted">{status === 'PENDING' ? 'No pending requests.' : 'No members to show.'}</p>
      ) : (
        <ul className="list" data-testid={`members-${effective.toLowerCase()}`}>
          {data.items.map((m) => (
            <li key={m.membershipId} className="row spread">
              <div>
                <strong>{m.user.displayName}</strong> <RoleBadge role={m.adminRole} />{' '}
                {m.playerId && (
                  <Link href={`/players/${m.playerId}`} className="badge badge-ok">
                    Player
                  </Link>
                )}
                <div className="muted small">
                  {status === 'PENDING' ? `Requested ${fmtDate(m.requestedAt)}` : `Since ${fmtDate(m.decidedAt ?? m.requestedAt)}`}
                </div>
                {m.requestMessage && <div className="small">“{m.requestMessage}”</div>}
              </div>
              <div className="row">
                {effective === 'PENDING' && (
                  <>
                    <button className="btn btn-small" onClick={() => decide(m, 'APPROVE')}>
                      Approve
                    </button>
                    <button className="btn btn-secondary btn-small" onClick={() => decide(m, 'REJECT')}>
                      Reject
                    </button>
                  </>
                )}
                {effective === 'APPROVED' && !m.playerId && (
                  <button className="btn btn-small" aria-label={`Add ${m.user.displayName} as a player`} onClick={() => addAsPlayer(m)}>
                    Add as player
                  </button>
                )}
                {effective === 'APPROVED' && m.user.id !== me?.user.id && <ResetPinButton path={`villages/${village.id}/members/${m.user.id}/pin-reset`} name={m.user.displayName} />}
                {effective === 'APPROVED' && !m.adminRole && (
                  <>
                    <button className="btn btn-secondary btn-small" onClick={() => promote(m)}>
                      Make admin
                    </button>
                    <button className="btn btn-secondary btn-small" onClick={() => decide(m, 'SUSPEND')}>
                      Suspend
                    </button>
                  </>
                )}
                {effective === 'SUSPENDED' && (
                  <button className="btn btn-secondary btn-small" onClick={() => decide(m, 'REINSTATE')}>
                    Reinstate
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />}
    </div>
  );
}

function AdminList({ village, onChanged }: { village: VillageDetail; onChanged: () => Promise<void> }) {
  const { me } = useAuth();
  const [admins, setAdmins] = useState<VillageAdminDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => setAdmins(await api<VillageAdminDto[]>(`villages/${village.id}/admins`)), [village.id]);
  useEffect(() => {
    void load();
  }, [load]);
  const canRemove = village.viewer?.adminRole === 'OWNER' || village.viewer?.isPlatformAdmin;

  return (
    <div className="stack">
      <p className="muted small">Promote approved members from the Members tab. Only the owner can remove admins. Ownership changes are handled by the platform team.</p>
      <ErrorText error={error} />
      <ul className="list">
        {admins.map((a) => (
          <li key={a.userId} className="row spread">
            <span>
              {a.displayName} <RoleBadge role={a.role} />
            </span>
            {a.role === 'ADMIN' && (canRemove || a.userId === me?.user.id) && (
              <button
                className="btn btn-secondary btn-small"
                onClick={async () => {
                  setError(null);
                  try {
                    await api(`villages/${village.id}/admins/${a.userId}`, { method: 'DELETE' });
                    await load();
                    await onChanged();
                  } catch (e) {
                    setError(errorMessage(e));
                  }
                }}
              >
                {a.userId === me?.user.id ? 'Step down' : 'Remove admin'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AccessRequests({ village, onChanged }: { village: VillageDetail; onChanged: () => Promise<void> }) {
  const [items, setItems] = useState<AccessRequestDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => setItems(await api<AccessRequestDto[]>(`villages/${village.id}/access-requests`)), [village.id]);
  useEffect(() => {
    void load().catch((e) => setError(errorMessage(e)));
  }, [load]);

  async function decide(r: AccessRequestDto, action: 'APPROVE' | 'REJECT') {
    setError(null);
    try {
      await api(`villages/${village.id}/access-requests/${r.id}`, { method: 'PATCH', body: { action } });
      await load();
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="stack">
      <ErrorText error={error} />
      {!items ? (
        <p className="muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="muted">No pending admin access requests.</p>
      ) : (
        <ul className="list">
          {items.map((r) => (
            <li key={r.id} className="row spread">
              <div>
                <strong>{r.requester.displayName}</strong> <span className="badge">{r.type === 'ADMIN_ACCESS' ? 'Admin access' : 'Ownership dispute'}</span>
                <div className="small">“{r.reason}”</div>
                <div className="muted small">{fmtDate(r.createdAt)}</div>
              </div>
              {r.type === 'ADMIN_ACCESS' && (
                <div className="row">
                  <button className="btn btn-small" onClick={() => decide(r, 'APPROVE')}>
                    Grant admin
                  </button>
                  <button className="btn btn-secondary btn-small" onClick={() => decide(r, 'REJECT')}>
                    Reject
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function EditVillage({ village, onChanged }: { village: VillageDetail; onChanged: () => Promise<void> }) {
  const isPlatform = !!village.viewer?.isPlatformAdmin;
  const [values, setValues] = useState<VillageFormValues>(() => villageFormValues(village));
  const [membersCanAddPlayers, setMembersCanAddPlayers] = useState(village.membersCanAddPlayers);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        setSaved(false);
        try {
          const payload = { ...toVillagePayload(values, isPlatform), membersCanAddPlayers };
          await api(isPlatform ? `admin/villages/${village.id}` : `villages/${village.id}`, { method: 'PATCH', body: payload });
          setSaved(true);
          await onChanged();
        } catch (err) {
          setError(errorMessage(err));
        }
      }}
    >
      <VillageFields values={values} onChange={setValues} identityEditable={isPlatform} current={village} />
      <fieldset className="card" style={{ boxShadow: 'none', margin: '0 0 1rem' }}>
        <legend className="small" style={{ fontWeight: 700, padding: '0 0.3rem' }}>
          Village rules
        </legend>
        <label className="checkbox">
          <input type="checkbox" checked={membersCanAddPlayers} onChange={(e) => setMembersCanAddPlayers(e.target.checked)} />
          <span>
            Members can add other players to the village player list
            <span className="hint" style={{ display: 'block' }}>
              When off, only village admins can add players. Members can always register themselves.
            </span>
          </span>
        </label>
      </fieldset>
      <ErrorText error={error} />
      {saved && <Alert kind="ok">Saved.</Alert>}
      <button className="btn" style={{ marginTop: '0.75rem' }}>
        Save changes
      </button>
    </form>
  );
}
