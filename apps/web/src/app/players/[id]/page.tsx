'use client';

import { PlayerStatsSection } from '@/components/stats';
import type { MemberDto, Paged, PlayerDetail } from '@mvc/shared-types';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { IconEdit, IconPin, IconShield, IconVerified } from '@/components/icons';
import { BATTING_LABEL, BOWLING_LABEL, PlayerAvatar, ROLE_LABEL } from '@/components/identity';
import { PlayerForm } from '@/components/players/PlayerForm';
import { Alert, Dialog, ErrorText } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { AdminDeleteButton } from '@/components/AdminDelete';
import { useAuth } from '@/lib/auth';

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function age(dob: string) {
  const d = new Date(dob);
  const now = new Date();
  return now.getFullYear() - d.getFullYear() - (now < new Date(now.getFullYear(), d.getMonth(), d.getDate()) ? 1 : 0);
}

function PlayerPageInner() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const { me, loading: authLoading } = useAuth();
  const [player, setPlayer] = useState<PlayerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(search.get('added') ? 'Player added to the village list.' : null);
  const [dialog, setDialog] = useState<'edit' | 'link' | null>(null);

  const load = useCallback(async () => {
    try {
      setPlayer(await api<PlayerDetail>(`players/${id}`));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);
  useEffect(() => {
    if (!authLoading) void load();
  }, [authLoading, load, me]);

  async function run(fn: () => Promise<PlayerDetail>, ok: string) {
    setError(null);
    try {
      setPlayer(await fn());
      setNotice(ok);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (!player) return error ? <Alert kind="error">{error}</Alert> : <p className="muted">Loading…</p>;
  const current = player.teams.filter((t) => !t.leftAt);
  const past = player.teams.filter((t) => t.leftAt);
  const canManage = !!player.viewer?.canManage;

  return (
    <div className="stack">
      {notice && <Alert kind="ok">{notice}</Alert>}
      {player.status === 'INACTIVE' && <Alert kind="warn">This player is inactive and cannot be picked for teams.</Alert>}

      <section className="banner">
        <div className="banner-main">
          <PlayerAvatar name={player.displayName} id={player.id} size="lg" photoUrl={player.photoUrl} />
          <div style={{ minWidth: 0 }}>
            <h1>
              {player.displayName} {player.isLinked && <IconVerified width={22} height={22} aria-label="Has an account" style={{ verticalAlign: -3, color: '#7fe0a6' }} />}
            </h1>
            <div className="meta">
              <span>
                <IconPin /> <Link href={`/villages/${player.village.id}?tab=players`}>{player.village.name}</Link> · {player.village.mandal}, {player.village.district}
              </span>
            </div>
            <div className="banner-badges">
              <span className="badge">{ROLE_LABEL[player.primaryRole]}</span>
              {player.viewer?.isSelf && <span className="badge badge-gold">You</span>}
              {current.some((t) => t.isCaptain) && <span className="badge badge-gold">Captain</span>}
            </div>
          </div>
          {(player.viewer?.canEdit || canManage || me?.isPlatformAdmin) && (
            <div className="banner-actions">
              {player.viewer?.canEdit && (
                <button className="btn btn-secondary" onClick={() => setDialog('edit')}>
                  <IconEdit /> Edit player
                </button>
              )}
              <AdminDeleteButton kind="player" id={player.id} name={player.displayName} after={`/villages/${player.village.id}?tab=players`} />
            </div>
          )}
        </div>
        <div className="banner-stats">
          <div>
            <strong>{player.jerseyNumber ?? '–'}</strong>
            <span>Jersey</span>
          </div>
          <div>
            <strong>{current.length}</strong>
            <span>Teams</span>
          </div>
          {player.dateOfBirth && (
            <div>
              <strong>{age(player.dateOfBirth)}</strong>
              <span>Age</span>
            </div>
          )}
        </div>
      </section>

      <ErrorText error={error} />

      <PlayerStatsSection playerId={player.id} />

      <div className="split">
        <div className="stack">
          <section className="card stack">
            <h2>Teams</h2>
            {player.teams.length === 0 ? (
              <p className="muted">Not in any team yet.</p>
            ) : (
              <ul className="timeline">
                {[...current, ...past].map((t) => (
                  <li key={`${t.teamId}-${t.joinedAt}`} className={t.leftAt ? 'past' : undefined}>
                    <div className="row" style={{ gap: '0.5rem' }}>
                      <Link href={`/teams/${t.teamId}`} style={{ fontWeight: 700 }}>
                        {t.teamName}
                      </Link>
                      {t.isCaptain && <span className="badge badge-gold">Captain</span>}
                      {t.jerseyNumber !== null && <span className="chip">#{t.jerseyNumber}</span>}
                      {t.teamStatus === 'INACTIVE' && <span className="badge">Team inactive</span>}
                    </div>
                    <div className="muted small">{t.leftAt ? `${fmtDay(t.joinedAt)} – ${fmtDay(t.leftAt)}` : `Since ${fmtDay(t.joinedAt)}`}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="card">
            <h2>Statistics</h2>
            <p className="muted small" style={{ margin: 0 }}>
              Runs, wickets and averages appear here once matches are scored on the platform.
            </p>
          </section>
        </div>

        <aside className="stack">
          <section className="card">
            <h2>Profile</h2>
            <dl className="kv">
              <dt>Role</dt>
              <dd>{ROLE_LABEL[player.primaryRole]}</dd>
              <dt>Batting</dt>
              <dd>{player.battingStyle ? BATTING_LABEL[player.battingStyle] : '—'}</dd>
              <dt>Bowling</dt>
              <dd>{player.bowlingStyle ? BOWLING_LABEL[player.bowlingStyle] : 'Doesn’t bowl'}</dd>
              {player.dateOfBirth !== undefined && (
                <>
                  <dt>Date of birth</dt>
                  <dd>
                    {player.dateOfBirth ? fmtDay(player.dateOfBirth) : '—'} <span className="muted tiny">(private)</span>
                  </dd>
                </>
              )}
              <dt>Account</dt>
              <dd>{player.linkedUser ? `Linked to ${player.linkedUser.displayName}` : 'No account linked'}</dd>
            </dl>
          </section>
          {canManage && (
            <section className="card stack">
              <h2>Village admin</h2>
              <div className="row">
                {player.isLinked ? (
                  <button
                    className="btn btn-secondary btn-small"
                    onClick={() => confirm('Unlink this profile from its account?') && void run(() => api<PlayerDetail>(`players/${player.id}/link`, { method: 'DELETE' }), 'Account unlinked.')}
                  >
                    Unlink account
                  </button>
                ) : (
                  <button className="btn btn-secondary btn-small" onClick={() => setDialog('link')}>
                    Link to a member
                  </button>
                )}
                <button
                  className="btn btn-secondary btn-small"
                  onClick={() =>
                    void run(
                      () => api<PlayerDetail>(`players/${player.id}`, { method: 'PATCH', body: { status: player.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' } }),
                      player.status === 'ACTIVE' ? 'Player deactivated.' : 'Player reactivated.',
                    )
                  }
                >
                  {player.status === 'ACTIVE' ? 'Deactivate' : 'Reactivate'}
                </button>
              </div>
              <p className="muted tiny" style={{ margin: 0 }}>
                <IconShield width={12} height={12} style={{ verticalAlign: -1 }} /> Profiles are never deleted, so match history stays intact.
              </p>
            </section>
          )}
        </aside>
      </div>

      {dialog === 'edit' && (
        <Dialog title="Edit player" onClose={() => setDialog(null)}>
          <PlayerForm
            villageId={player.villageId}
            player={player}
            canSeePrivate={player.dateOfBirth !== undefined}
            onCancel={() => setDialog(null)}
            onSaved={(p) => {
              setPlayer(p);
              setDialog(null);
              setNotice('Player updated.');
            }}
          />
        </Dialog>
      )}
      {dialog === 'link' && (
        <LinkDialog
          player={player}
          onClose={() => setDialog(null)}
          onLinked={(p) => {
            setPlayer(p);
            setDialog(null);
            setNotice('Profile linked to the member’s account.');
          }}
        />
      )}
    </div>
  );
}

function LinkDialog({ player, onClose, onLinked }: { player: PlayerDetail; onClose: () => void; onLinked: (p: PlayerDetail) => void }) {
  const [members, setMembers] = useState<MemberDto[] | null>(null);
  const [userId, setUserId] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Paged<MemberDto>>(`villages/${player.villageId}/members`, { query: { status: 'APPROVED', limit: 50 } })
      .then((p) => setMembers(p.items))
      .catch((e) => setError(errorMessage(e)));
  }, [player.villageId]);

  return (
    <Dialog title={`Link ${player.displayName} to a member`} onClose={onClose}>
      <p className="muted small" style={{ margin: 0 }}>
        Use this when the player has joined the village with their own account. They can then keep their profile up to date themselves.
      </p>
      <div className="field">
        <label htmlFor="link-user">Member</label>
        <select id="link-user" value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">{members ? 'Choose a member' : 'Loading…'}</option>
          {members?.map((m) => (
            <option key={m.user.id} value={m.user.id}>
              {m.user.displayName}
            </option>
          ))}
        </select>
      </div>
      <ErrorText error={error} />
      <div className="row">
        <button
          className="btn"
          disabled={!userId}
          onClick={async () => {
            setError(null);
            try {
              onLinked(await api<PlayerDetail>(`players/${player.id}/link`, { method: 'POST', body: { userId } }));
            } catch (e) {
              setError(errorMessage(e));
            }
          }}
        >
          Link account
        </button>
        <button className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

export default function PlayerPage() {
  return (
    <Suspense>
      <PlayerPageInner />
    </Suspense>
  );
}
