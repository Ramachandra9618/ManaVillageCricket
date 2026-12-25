'use client';

import type { MyVillage, PlayerListItem, TeamSummary } from '@mvc/shared-types';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { IconCalendar, IconPin, IconPlus, IconSearch, IconShield, IconUsers } from '@/components/icons';
import { PlayerAvatar, RolePill, TeamCrest, VillageMark } from '@/components/identity';
import { MatchList } from '@/components/matches';
import { Alert, MembershipBadge, RoleBadge, VillageStatusBadge } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function Dashboard() {
  const { me } = useAuth();
  const [villages, setVillages] = useState<MyVillage[] | null>(null);
  const [teams, setTeams] = useState<TeamSummary[] | null>(null);
  const [players, setPlayers] = useState<PlayerListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<MyVillage[]>('users/me/villages').then(setVillages).catch((e) => setError(errorMessage(e)));
    api<TeamSummary[]>('users/me/teams').then(setTeams).catch(() => setTeams([]));
    api<PlayerListItem[]>('users/me/players').then(setPlayers).catch(() => setPlayers([]));
  }, []);

  return (
    <div className="stack-lg">
      <section className="banner">
        <div className="banner-main">
          {me && <PlayerAvatar name={me.user.fullName ?? '?'} id={me.user.id} size="lg" photoUrl={me.user.profileImageUrl} />}
          <div>
            <h1>Namaste{me?.user.fullName ? `, ${me.user.fullName.split(' ')[0]}` : ''}</h1>
            <div className="meta">Your villages, teams and player profiles in one place.</div>
          </div>
          <div className="banner-actions">
            <Link href="/villages" className="btn btn-secondary">
              <IconSearch /> Find a village
            </Link>
            <Link href="/villages/new" className="btn btn-accent">
              <IconPlus /> Register a village
            </Link>
          </div>
        </div>
        <div className="banner-stats">
          <div>
            <strong>{villages?.filter((v) => v.membershipStatus === 'APPROVED').length ?? '–'}</strong>
            <span>Villages</span>
          </div>
          <div>
            <strong>{teams?.length ?? '–'}</strong>
            <span>Teams</span>
          </div>
          <div>
            <strong>{players?.length ?? '–'}</strong>
            <span>Player profiles</span>
          </div>
        </div>
      </section>

      {me && !me.user.profileComplete && (
        <Alert kind="warn">
          Add your name in <Link href="/profile">your profile</Link> before registering or joining a village.
        </Alert>
      )}
      {error && <Alert kind="error">{error}</Alert>}

      <section>
        <div className="section-head">
          <h2>My upcoming matches</h2>
          <Link href="/matches/new" className="btn btn-secondary btn-small" prefetch={false}>
            <IconPlus /> Create match
          </Link>
        </div>
        <MatchList
          query={{ mine: true, when: 'UPCOMING', limit: 6 }}
          testId="my-matches"
          empty={
            <>
              <IconCalendar />
              <p style={{ margin: 0 }}>No upcoming matches. Invitations from other villages will show here too.</p>
            </>
          }
        />
      </section>

      <section>
        <div className="section-head">
          <h2>My villages</h2>
        </div>
        {villages === null ? (
          <p className="muted">Loading…</p>
        ) : villages.length === 0 ? (
          <div className="card empty">
            <IconPin />
            <p style={{ margin: 0 }}>You haven&apos;t joined a village yet.</p>
            <p className="small">Search for your village and request membership. If it isn&apos;t registered yet, register it and become its admin.</p>
          </div>
        ) : (
          <div className="grid">
            {villages.map((v) => (
              <Link key={v.village.id} href={`/villages/${v.village.id}`} className="card card-link">
                <div className="card-title">
                  <VillageMark name={v.village.name} id={v.village.id} />
                  <div style={{ flex: 1 }}>
                    <div className="row spread">
                      <h3>{v.village.name}</h3>
                      <RoleBadge role={v.adminRole} />
                    </div>
                    <div className="muted small">
                      {v.village.mandal}, {v.village.district}, {v.village.stateName}
                    </div>
                  </div>
                </div>
                <div className="row" style={{ marginTop: '0.7rem' }}>
                  {v.membershipStatus && <MembershipBadge status={v.membershipStatus} />}
                  {v.village.status !== 'ACTIVE' && <VillageStatusBadge status={v.village.status} />}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="section-head">
          <h2>My teams</h2>
          <Link href="/teams" className="btn btn-secondary btn-small">
            Browse teams
          </Link>
        </div>
        {teams === null ? (
          <p className="muted">Loading…</p>
        ) : teams.length === 0 ? (
          <div className="card empty">
            <IconShield />
            <p style={{ margin: 0 }}>You don&apos;t own or play for a team yet.</p>
            <p className="small">Open one of your villages and create a team from its Teams tab.</p>
          </div>
        ) : (
          <div className="grid" data-testid="my-teams">
            {teams.map((t) => (
              <Link key={t.id} href={`/teams/${t.id}`} className="card card-link">
                <div className="card-title">
                  <TeamCrest name={t.name} id={t.id} />
                  <div style={{ flex: 1 }}>
                    <div className="row spread">
                      <h3>{t.name}</h3>
                      {t.isOwner && <span className="badge badge-gold">Owner</span>}
                    </div>
                    <div className="muted small">{t.villageName}</div>
                  </div>
                </div>
                <div className="chips" style={{ marginTop: '0.7rem' }}>
                  <span className="chip">{t.playerCount === 1 ? '1 player' : `${t.playerCount} players`}</span>
                  {t.captain && <span className="chip">Captain: {t.captain.displayName}</span>}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="section-head">
          <h2>My player profiles</h2>
        </div>
        {players === null ? (
          <p className="muted">Loading…</p>
        ) : players.length === 0 ? (
          <div className="card empty">
            <IconUsers />
            <p style={{ margin: 0 }}>No player profile yet.</p>
            <p className="small">In a village you belong to, open the Players tab and choose “Register myself as a player”.</p>
          </div>
        ) : (
          <div className="grid">
            {players.map((p) => (
              <Link key={p.id} href={`/players/${p.id}`} className="card card-link">
                <div className="card-title">
                  <PlayerAvatar name={p.displayName} id={p.id} photoUrl={p.photoUrl} />
                  <div>
                    <h3>{p.displayName}</h3>
                    <div className="muted small">{p.village?.name}</div>
                  </div>
                </div>
                <div style={{ marginTop: '0.5rem' }}>
                  <RolePill role={p.primaryRole} />
                </div>
                {p.teams.length > 0 && (
                  <div className="chips">
                    {p.teams.map((t) => (
                      <span key={t.id} className="chip">
                        {t.name}
                      </span>
                    ))}
                  </div>
                )}
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
