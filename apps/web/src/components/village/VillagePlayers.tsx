'use client';

import type { Paged, PlayerListItem, PlayerRole, VillageDetail } from '@mvc/shared-types';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { IconPlus, IconSearch, IconUsers, IconVerified } from '@/components/icons';
import { PlayerAvatar, ROLE_LABEL, RolePill } from '@/components/identity';
import { PlayerForm } from '@/components/players/PlayerForm';
import { Dialog, ErrorText, Pager } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export function VillagePlayers({ village, onChanged }: { village: VillageDetail; onChanged: () => void }) {
  const { me } = useAuth();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [role, setRole] = useState<PlayerRole | ''>('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<PlayerListItem> | null>(null);
  const [myPlayerId, setMyPlayerId] = useState<string | null | undefined>(undefined);
  const [dialog, setDialog] = useState<'self' | 'other' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const v = village.viewer;
  const isMember = v?.membershipStatus === 'APPROVED';
  const isAdmin = !!v?.canManage;
  const active = village.status === 'ACTIVE';
  const canAddOthers = active && (isAdmin || (isMember && village.membersCanAddPlayers));

  const load = useCallback(async () => {
    try {
      setData(await api<Paged<PlayerListItem>>(`villages/${village.id}/players`, { query: { q: q.trim() || undefined, role: role || undefined, page, limit: 24 } }));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [village.id, q, role, page]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    if (!me) return setMyPlayerId(null);
    api<PlayerListItem[]>('users/me/players')
      .then((mine) => setMyPlayerId(mine.find((p) => p.villageId === village.id)?.id ?? null))
      .catch(() => setMyPlayerId(null));
  }, [me, village.id]);

  return (
    <div className="stack">
      <div className="section-head">
        <div>
          <h2>Players</h2>
          <p className="muted small" style={{ margin: 0 }}>
            The village&apos;s shared player list. Every team in {village.name} picks its squad from here.
          </p>
        </div>
        <div className="row">
          {active && isMember && myPlayerId === null && (
            <button className="btn btn-secondary" onClick={() => setDialog('self')}>
              Register myself as a player
            </button>
          )}
          {myPlayerId && (
            <Link className="btn btn-secondary" href={`/players/${myPlayerId}`}>
              My player profile
            </Link>
          )}
          {canAddOthers && (
            <button className="btn" onClick={() => setDialog('other')}>
              <IconPlus /> Add player
            </button>
          )}
        </div>
      </div>

      <div className="row">
        <div className="search-bar" style={{ flex: '1 1 280px' }}>
          <IconSearch />
          <input
            aria-label="Search players"
            placeholder="Search by name (spelling variations are matched)"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <select
          aria-label="Filter by role"
          value={role}
          onChange={(e) => {
            setRole(e.target.value as PlayerRole | '');
            setPage(1);
          }}
          style={{ width: 'auto', borderRadius: 999 }}
        >
          <option value="">All roles</option>
          {Object.entries(ROLE_LABEL).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <ErrorText error={error} />
      {!data ? (
        <p className="muted">Loading…</p>
      ) : data.items.length === 0 ? (
        <div className="card empty">
          <IconUsers />
          <p style={{ margin: 0 }}>{q || role ? 'No players match.' : 'No players yet.'}</p>
        </div>
      ) : (
        <ul className="squad-list" data-testid="village-players">
          {data.items.map((p) => (
            <li key={p.id}>
              <PlayerAvatar name={p.displayName} id={p.id} photoUrl={p.photoUrl} />
              <div className="grow">
                <Link href={`/players/${p.id}`} className="name" style={{ color: 'inherit', textDecoration: 'none', fontWeight: 700 }}>
                  {p.displayName} {p.isLinked && <IconVerified width={15} height={15} aria-label="Has an account" style={{ color: 'var(--primary)', verticalAlign: -2 }} />}
                </Link>
                <div>
                  <RolePill role={p.primaryRole} />
                </div>
                {p.teams.length > 0 && (
                  <div className="chips">
                    {p.teams.map((t) => (
                      <Link key={t.id} href={`/teams/${t.id}`} className="chip">
                        {t.name}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
              {p.jerseyNumber !== null && <span className="jersey">{p.jerseyNumber}</span>}
            </li>
          ))}
        </ul>
      )}
      {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />}

      {dialog && (
        <Dialog title={dialog === 'self' ? 'Register as a player' : 'Add a player'} onClose={() => setDialog(null)}>
          <PlayerForm
            villageId={village.id}
            self={dialog === 'self'}
            defaultName={dialog === 'self' ? (me?.user.fullName ?? '') : ''}
            canSeePrivate
            onCancel={() => setDialog(null)}
            onSaved={(p) => {
              setDialog(null);
              onChanged();
              router.push(`/players/${p.id}?added=1`);
            }}
          />
        </Dialog>
      )}
    </div>
  );
}
