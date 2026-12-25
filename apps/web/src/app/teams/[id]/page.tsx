'use client';

import { TeamStatsSection } from '@/components/stats';
import type { MemberDto, Paged, PlayerListItem, SquadPlayer, TeamDetail } from '@mvc/shared-types';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useCallback, useEffect, useState } from 'react';
import { IconCalendar, IconEdit, IconPin, IconPlus, IconSearch, IconStar, IconUsers, IconX } from '@/components/icons';
import { MatchList } from '@/components/matches';
import { PlayerAvatar, RolePill, TeamCrest } from '@/components/identity';
import { Alert, Dialog, ErrorText, fmtDate } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function TeamPageInner() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const { me, loading: authLoading } = useAuth();
  const [team, setTeam] = useState<TeamDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'add' | 'edit' | null>(null);
  // The viewer's own player profiles, so a player can leave a squad by themselves.
  const [myPlayerIds, setMyPlayerIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!me) return setMyPlayerIds(new Set());
    api<PlayerListItem[]>('users/me/players')
      .then((mine) => setMyPlayerIds(new Set(mine.map((p) => p.id))))
      .catch(() => undefined);
  }, [me]);

  const load = useCallback(async () => {
    try {
      setTeam(await api<TeamDetail>(`teams/${id}`));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);
  useEffect(() => {
    if (!authLoading) void load();
  }, [authLoading, load, me]);

  async function run(fn: () => Promise<TeamDetail>) {
    setError(null);
    try {
      setTeam(await fn());
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (!team) return error ? <Alert kind="error">{error}</Alert> : <p className="muted">Loading…</p>;
  const canManage = !!team.viewer?.canManage;
  const active = team.status === 'ACTIVE';

  return (
    <div className="stack">
      {search.get('created') && <Alert kind="ok">Team created. You are its owner. Add players from your village to build the squad.</Alert>}
      {!active && <Alert kind="warn">This team is inactive. Its squad is frozen until it is reactivated.</Alert>}

      <section className="banner">
        <div className="banner-main">
          <TeamCrest name={team.name} id={team.id} size="lg" />
          <div style={{ minWidth: 0 }}>
            <h1>{team.name}</h1>
            <div className="meta">
              <span>
                <IconPin /> <Link href={`/villages/${team.villageId}?tab=teams`}>{team.villageName}</Link> · {team.village.mandal}, {team.village.district}
              </span>
            </div>
            <div className="banner-badges">
              {team.viewer?.isOwner && <span className="badge badge-gold">Your team</span>}
              {!active && <span className="badge badge-danger">Inactive</span>}
            </div>
          </div>
          {canManage && (
            <div className="banner-actions">
              {active && (
                <button className="btn btn-accent" onClick={() => setDialog('add')}>
                  <IconPlus /> Add players
                </button>
              )}
              <button className="btn btn-secondary" onClick={() => setDialog('edit')}>
                <IconEdit /> Edit team
              </button>
            </div>
          )}
        </div>
        <div className="banner-stats">
          <div>
            <strong data-testid="squad-size">{team.players.length}</strong>
            <span>Players</span>
          </div>
          <div>
            <strong style={{ fontSize: '1rem', paddingTop: '0.3rem' }}>{team.captain?.displayName ?? '—'}</strong>
            <span>Captain</span>
          </div>
          <div>
            <strong style={{ fontSize: '1rem', paddingTop: '0.3rem' }}>{team.owner.displayName}</strong>
            <span>Owner</span>
          </div>
        </div>
      </section>

      <ErrorText error={error} />

      <div className="split">
        <section className="stack">
          <div className="section-head">
            <h2>Squad</h2>
            {canManage && <span className="muted small">Tap ★ to make a player captain.</span>}
          </div>
          {team.players.length === 0 ? (
            <div className="card empty">
              <IconUsers />
              <p style={{ margin: 0 }}>No players in the squad yet.</p>
              {canManage && active && (
                <button className="btn" style={{ marginTop: '0.75rem' }} onClick={() => setDialog('add')}>
                  <IconPlus /> Add players
                </button>
              )}
            </div>
          ) : (
            <ul className="squad-list" data-testid="squad">
              {team.players.map((p) => (
                <SquadRow
                  key={p.id}
                  p={p}
                  canManage={canManage}
                  isMe={myPlayerIds.has(p.id)}
                  onCaptain={() => run(() => api<TeamDetail>(`teams/${team.id}`, { method: 'PATCH', body: { captainPlayerId: p.isCaptain ? null : p.id } }))}
                  onRemove={(self) => {
                    if (confirm(self ? `Leave ${team.name}?` : `Remove ${p.displayName} from ${team.name}? Their history with the team is kept.`)) {
                      void run(() => api<TeamDetail>(`teams/${team.id}/players/${p.id}`, { method: 'DELETE' }));
                    }
                  }}
                />
              ))}
            </ul>
          )}

          {team.formerPlayers.length > 0 && (
            <details className="card">
              <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Former players ({team.formerPlayers.length})</summary>
              <ul className="list" style={{ marginTop: '0.5rem' }}>
                {team.formerPlayers.map((p) => (
                  <li key={`${p.id}-${p.joinedAt}`} className="row spread">
                    <Link href={`/players/${p.id}`}>{p.displayName}</Link>
                    <span className="muted small">
                      {fmtDay(p.joinedAt)} – {fmtDay(p.leftAt!)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <aside className="card stack">
          <h2>About the team</h2>
          {team.description ? <p>{team.description}</p> : <p className="muted">No description yet.</p>}
          <dl className="kv">
            <dt>Village</dt>
            <dd>
              <Link href={`/villages/${team.villageId}`}>{team.villageName}</Link>
            </dd>
            <dt>Owner</dt>
            <dd>{team.owner.displayName}</dd>
            <dt>Created</dt>
            <dd>{fmtDate(team.createdAt)}</dd>
          </dl>
        </aside>
      </div>

      <TeamStatsSection teamId={team.id} />

      <section>
        <div className="section-head">
          <h2>Matches</h2>
          {(canManage || (!!team.captain && myPlayerIds.has(team.captain.playerId))) && active && (
            <Link href={`/matches/new?teamId=${team.id}`} className="btn btn-accent btn-small" prefetch={false}>
              <IconPlus /> Create match
            </Link>
          )}
        </div>
        <MatchList
          query={{ teamId: team.id, when: 'ALL', limit: 6 }}
          testId="team-matches"
          empty={
            <>
              <IconCalendar />
              <p style={{ margin: 0 }}>No matches yet.</p>
            </>
          }
        />
      </section>

      {dialog === 'add' && <AddPlayersDialog team={team} onChanged={setTeam} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && <EditTeamDialog team={team} onSaved={(t) => (setTeam(t), setDialog(null))} onClose={() => setDialog(null)} />}
    </div>
  );
}

function SquadRow({ p, canManage, isMe, onCaptain, onRemove }: { p: SquadPlayer; canManage: boolean; isMe: boolean; onCaptain: () => void; onRemove: (self: boolean) => void }) {
  return (
    <li className={p.isCaptain ? 'is-captain' : undefined}>
      <span className="jersey">{p.jerseyNumber ?? '–'}</span>
      <PlayerAvatar name={p.displayName} id={p.id} size="sm" photoUrl={p.photoUrl} />
      <div className="grow">
        <Link href={`/players/${p.id}`} style={{ color: 'inherit', textDecoration: 'none', fontWeight: 700 }}>
          {p.displayName}
        </Link>{' '}
        {p.isCaptain && (
          <span className="captain-mark" title="Captain" aria-label="Captain">
            C
          </span>
        )}
        <div>
          <RolePill role={p.primaryRole} />
        </div>
      </div>
      <div className="actions">
        {canManage && (
          <button className="btn btn-secondary btn-icon" title={p.isCaptain ? 'Remove as captain' : 'Make captain'} aria-label={p.isCaptain ? `Remove ${p.displayName} as captain` : `Make ${p.displayName} captain`} onClick={onCaptain}>
            <IconStar width={16} height={16} style={p.isCaptain ? { fill: 'var(--gold)', color: 'var(--gold)' } : undefined} />
          </button>
        )}
        {(canManage || isMe) && (
          <button className="btn btn-secondary btn-icon" title={isMe && !canManage ? 'Leave team' : 'Remove from squad'} aria-label={isMe && !canManage ? 'Leave team' : `Remove ${p.displayName} from the squad`} onClick={() => onRemove(isMe && !canManage)}>
            <IconX width={16} height={16} />
          </button>
        )}
      </div>
    </li>
  );
}

function AddPlayersDialog({ team, onChanged, onClose }: { team: TeamDetail; onChanged: (t: TeamDetail) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<PlayerListItem[] | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const page = await api<Paged<PlayerListItem>>(`villages/${team.villageId}/players`, { query: { notInTeamId: team.id, q: q.trim() || undefined, limit: 50 } });
      setItems(page.items);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [team.villageId, team.id, q]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 200);
    return () => clearTimeout(t);
  }, [load]);

  async function add(p: PlayerListItem) {
    setError(null);
    try {
      onChanged(await api<TeamDetail>(`teams/${team.id}/players`, { method: 'POST', body: { playerId: p.id } }));
      setAdded((a) => [...a, p.displayName]);
      setItems((list) => list?.filter((x) => x.id !== p.id) ?? null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <Dialog title={`Add players to ${team.name}`} onClose={onClose}>
      <p className="muted small" style={{ margin: 0 }}>
        From the {team.villageName} player list. Missing someone? Add them on the{' '}
        <Link href={`/villages/${team.villageId}?tab=players`}>village&apos;s Players tab</Link> first.
      </p>
      <div className="search-bar">
        <IconSearch />
        <input aria-label="Search village players" placeholder="Search players" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </div>
      {added.length > 0 && <Alert kind="ok">Added: {added.join(', ')}</Alert>}
      <ErrorText error={error} />
      {!items ? (
        <p className="muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="muted">{q ? 'No matching players.' : 'Everyone on the village list is already in this team.'}</p>
      ) : (
        <ul className="list" data-testid="available-players" style={{ maxHeight: '45vh', overflowY: 'auto' }}>
          {items.map((p) => (
            <li key={p.id} className="row spread">
              <div className="player-tile">
                <PlayerAvatar name={p.displayName} id={p.id} size="sm" photoUrl={p.photoUrl} />
                <div>
                  <div className="name">{p.displayName}</div>
                  <RolePill role={p.primaryRole} />
                </div>
              </div>
              <button className="btn btn-small" onClick={() => add(p)} aria-label={`Add ${p.displayName}`}>
                <IconPlus /> Add
              </button>
            </li>
          ))}
        </ul>
      )}
      <button className="btn btn-secondary" onClick={onClose}>
        Done
      </button>
    </Dialog>
  );
}

function EditTeamDialog({ team, onSaved, onClose }: { team: TeamDetail; onSaved: (t: TeamDetail) => void; onClose: () => void }) {
  const [name, setName] = useState(team.name);
  const [description, setDescription] = useState(team.description ?? '');
  const [status, setStatus] = useState(team.status);
  const [owner, setOwner] = useState(team.owner.userId);
  const [members, setMembers] = useState<MemberDto[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Paged<MemberDto>>(`villages/${team.villageId}/members`, { query: { status: 'APPROVED', limit: 50 } })
      .then((p) => setMembers(p.items))
      .catch(() => undefined);
  }, [team.villageId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (owner !== team.owner.userId && !confirm('Hand this team to another member? You may lose the ability to manage it.')) return;
    try {
      onSaved(
        await api<TeamDetail>(`teams/${team.id}`, {
          method: 'PATCH',
          body: { name: name.trim(), description: description.trim() || null, status, ...(owner !== team.owner.userId ? { ownerUserId: owner } : {}) },
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Dialog title="Edit team" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="e-name">Team name *</label>
          <input id="e-name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} />
        </div>
        <div className="field">
          <label htmlFor="e-desc">About the team</label>
          <textarea id="e-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
        </div>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="e-status">Status</label>
            <select id="e-status" value={status} onChange={(e) => setStatus(e.target.value as TeamDetail['status'])}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive (squad frozen)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="e-owner">Team owner</label>
            <select id="e-owner" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value={team.owner.userId}>{team.owner.displayName}</option>
              {members
                .filter((m) => m.user.id !== team.owner.userId)
                .map((m) => (
                  <option key={m.user.id} value={m.user.id}>
                    {m.user.displayName}
                  </option>
                ))}
            </select>
          </div>
        </div>
        <ErrorText error={error} />
        <div className="row" style={{ marginTop: '0.75rem' }}>
          <button className="btn">Save</button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export default function TeamPage() {
  return (
    <Suspense>
      <TeamPageInner />
    </Suspense>
  );
}
