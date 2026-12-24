'use client';

import { VillageStatsSection } from '@/components/stats';
import type { AccessRequestType, VillageDetail } from '@mvc/shared-types';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { AccessRequestDialog } from '@/components/AccessRequestDialog';
import { IconCalendar, IconPin } from '@/components/icons';
import { MatchList } from '@/components/matches';
import { VillageMark } from '@/components/identity';
import { Alert, ErrorText, fmtDate, MembershipBadge, RoleBadge, VillageStatusBadge } from '@/components/ui';
import { ManagePanel } from '@/components/village/ManageVillage';
import { VillagePlayers } from '@/components/village/VillagePlayers';
import { VillageTeams } from '@/components/village/VillageTeams';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type Tab = 'overview' | 'matches' | 'teams' | 'players' | 'stats' | 'manage';

function VillagePageInner() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { me, loading: authLoading } = useAuth();
  const [village, setVillage] = useState<VillageDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<AccessRequestType | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setVillage(await api<VillageDetail>(`villages/${id}`));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    if (!authLoading) void load();
  }, [authLoading, load, me]);

  async function act(fn: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(success);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!village) return error ? <Alert kind="error">{error}</Alert> : <p className="muted">Loading…</p>;

  const v = village.viewer;
  const registered = search.get('registered');
  const canManage = !!v?.canManage && village.status !== 'REJECTED_DUPLICATE';
  const requested = search.get('tab') as Tab | null;
  const tab: Tab = requested && (requested !== 'manage' || canManage) ? requested : 'overview';
  const setTab = (t: Tab) => router.replace(t === 'overview' ? pathname : `${pathname}?tab=${t}`, { scroll: false });
  const canJoin = village.status === 'ACTIVE' && (!v?.membershipStatus || v.membershipStatus === 'LEFT' || v.membershipStatus === 'REJECTED');
  const pendingAccess = v?.accessRequests.filter((r) => r.status === 'PENDING') ?? [];

  const tabs: Array<[Tab, string, number | null]> = [
    ['overview', 'Overview', null],
    ['matches', 'Matches', null],
    ['teams', 'Teams', village.teamCount],
    ['players', 'Players', village.playerCount],
    ['stats', 'Stats', null],
    ...(canManage ? ([['manage', 'Manage', null]] as Array<[Tab, string, number | null]>) : []),
  ];

  return (
    <div className="stack">
      {registered === 'CREATED' && <Alert kind="ok">Village registered. You are its owner and first member.</Alert>}
      {registered === 'SUBMITTED_FOR_REVIEW' && (
        <Alert kind="warn">Village submitted for verification because similar villages exist nearby. A Platform Admin will review it; members can join once it is approved.</Alert>
      )}
      {village.status === 'PENDING_REVIEW' && !registered && <Alert kind="warn">This village is awaiting verification by the platform team.</Alert>}
      {village.status === 'SUSPENDED' && <Alert kind="error">This village is suspended{village.statusReason ? `: ${village.statusReason}` : ''}.</Alert>}
      {village.status === 'REJECTED_DUPLICATE' && (
        <Alert kind="error">
          This registration was closed as a duplicate.{' '}
          {village.duplicateOfVillageId && <Link href={`/villages/${village.duplicateOfVillageId}`}>Go to the original village</Link>}
        </Alert>
      )}

      <section className="banner">
        <div className="banner-main">
          <VillageMark name={village.name} id={village.id} size="lg" />
          <div style={{ minWidth: 0 }}>
            <h1>{village.name}</h1>
            <div className="meta">
              <span>
                <IconPin /> {village.mandal} mandal · {village.district} district · {village.stateName}
              </span>
            </div>
            <div className="banner-badges">
              <VillageStatusBadge status={village.status} />
              {v?.membershipStatus && v.membershipStatus !== 'LEFT' && <MembershipBadge status={v.membershipStatus} />}
              <RoleBadge role={v?.adminRole ?? null} />
            </div>
          </div>
          <div className="banner-actions">
            {me && canJoin && (
              <button className="btn btn-accent" disabled={busy} onClick={() => act(() => api(`villages/${id}/join`, { method: 'POST', body: {} }), 'Membership requested.')}>
                Request membership
              </button>
            )}
            {!me && (
              <Link className="btn btn-accent" href={`/login?next=/villages/${village.id}`}>
                Log in to join
              </Link>
            )}
          </div>
        </div>
        <div className="banner-stats">
          <div>
            <strong data-testid="member-count">{village.memberCount}</strong>
            <span>Members</span>
          </div>
          <div>
            <strong>{village.teamCount}</strong>
            <span>Teams</span>
          </div>
          <div>
            <strong>{village.playerCount}</strong>
            <span>Players</span>
          </div>
        </div>
      </section>

      {notice && <Alert kind="ok">{notice}</Alert>}
      <ErrorText error={error} />

      <nav className="tabs page-tabs" aria-label="Village sections">
        {tabs.map(([key, label, count]) => (
          <button key={key} className={tab === key ? 'active' : ''} aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key)}>
            {label} {count !== null && <span className="count">{count}</span>}
          </button>
        ))}
      </nav>

      {tab === 'overview' && (
        <div className="split">
          <section className="card stack">
            <h2>About</h2>
            {village.description ? <p>{village.description}</p> : <p className="muted">No description yet.</p>}
            <dl className="kv">
              {village.gramPanchayat && (
                <>
                  <dt>Gram Panchayat</dt>
                  <dd>{village.gramPanchayat}</dd>
                </>
              )}
              <dt>Mandal</dt>
              <dd>{village.mandal}</dd>
              <dt>District</dt>
              <dd>{village.district}</dd>
              <dt>State</dt>
              <dd>{village.stateName}</dd>
              {village.pinCode && (
                <>
                  <dt>PIN code</dt>
                  <dd>{village.pinCode}</dd>
                </>
              )}
              {village.latitude !== null && (
                <>
                  <dt>Location</dt>
                  <dd>
                    <a href={`https://www.openstreetmap.org/?mlat=${village.latitude}&mlon=${village.longitude}#map=14/${village.latitude}/${village.longitude}`} target="_blank" rel="noreferrer">
                      View on map
                    </a>
                  </dd>
                </>
              )}
              <dt>Registered</dt>
              <dd>{fmtDate(village.createdAt)}</dd>
            </dl>
          </section>

          <div className="stack">
            <section className="card stack">
              <h2>Your membership</h2>
              {!me ? (
                <p>
                  <Link href={`/login?next=/villages/${village.id}`}>Log in</Link> to join this village.
                </p>
              ) : (
                <>
                  {v?.membershipStatus === 'APPROVED' && (
                    <p className="small" data-testid="membership-summary">
                      {v.adminRole === 'OWNER'
                        ? 'You are the owner of this village and a member.'
                        : v.adminRole === 'ADMIN'
                          ? 'You are an admin of this village and a member.'
                          : 'You are a member of this village.'}
                    </p>
                  )}
                  {v?.membershipStatus === 'PENDING' && <p className="muted small">Your request is waiting for a village admin.</p>}
                  {!v?.membershipStatus || v.membershipStatus === 'LEFT' || v.membershipStatus === 'REJECTED' ? (
                    <p className="muted small">Join to create teams and register as a player.</p>
                  ) : null}
                  {pendingAccess.map((r) => (
                    <p key={r.id} className="small">
                      <span className="badge badge-warn">Pending</span> {r.type === 'ADMIN_ACCESS' ? 'Admin access request' : 'Ownership report'} sent {fmtDate(r.createdAt)}
                    </p>
                  ))}
                  {(v?.membershipStatus === 'PENDING' || v?.membershipStatus === 'APPROVED') && v?.adminRole !== 'OWNER' && (
                    <div className="row">
                      <button
                        className="btn btn-secondary btn-small"
                        disabled={busy}
                        onClick={() => {
                          if (confirm(v?.membershipStatus === 'PENDING' ? 'Cancel your membership request?' : 'Leave this village?')) {
                            void act(() => api(`villages/${id}/leave`, { method: 'POST' }), v?.membershipStatus === 'PENDING' ? 'Request cancelled.' : 'You left the village.');
                          }
                        }}
                      >
                        {v?.membershipStatus === 'PENDING' ? 'Cancel request' : 'Leave village'}
                      </button>
                    </div>
                  )}
                  {village.status !== 'REJECTED_DUPLICATE' && (
                    <div className="row">
                      {!v?.adminRole && !pendingAccess.some((r) => r.type === 'ADMIN_ACCESS') && (
                        <button className="btn btn-secondary btn-small" onClick={() => setDialog('ADMIN_ACCESS')}>
                          Request admin access
                        </button>
                      )}
                      {v?.adminRole !== 'OWNER' && !pendingAccess.some((r) => r.type === 'OWNERSHIP_DISPUTE') && (
                        <button className="btn btn-secondary btn-small" onClick={() => setDialog('OWNERSHIP_DISPUTE')}>
                          Report ownership issue
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>

            <section className="card">
              <h2>Village admins</h2>
              <ul className="list">
                {village.admins.map((a) => (
                  <li key={a.userId} className="row spread">
                    {a.displayName} <RoleBadge role={a.role} />
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}

      {tab === 'matches' && (
        <div className="stack">
          <div className="section-head">
            <h2>Matches</h2>
            {v?.membershipStatus === 'APPROVED' && (
              <Link href="/matches/new" className="btn btn-accent btn-small" prefetch={false}>
                Create match
              </Link>
            )}
          </div>
          <MatchList
            query={{ villageId: village.id, when: 'ALL', limit: 24 }}
            empty={
              <>
                <IconCalendar />
                <p style={{ margin: 0 }}>No matches yet.</p>
              </>
            }
          />
        </div>
      )}
      {tab === 'teams' && <VillageTeams village={village} />}
      {tab === 'stats' && <VillageStatsSection villageId={village.id} />}
      {tab === 'players' && <VillagePlayers village={village} onChanged={() => void load()} />}
      {tab === 'manage' && canManage && <ManagePanel village={village} onChanged={load} />}

      {dialog && <AccessRequestDialog villageId={village.id} type={dialog} onClose={() => setDialog(null)} onDone={load} />}
    </div>
  );
}

export default function VillagePage() {
  return (
    <Suspense>
      <VillagePageInner />
    </Suspense>
  );
}
