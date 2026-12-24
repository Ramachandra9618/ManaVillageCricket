'use client';

import type { Paged, PlatformStats, TeamSummary, VillageSummary } from '@mvc/shared-types';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { HeroArt, IconArrowRight, IconCalendar, IconPin, IconShield, IconTrophy, IconUsers } from '@/components/icons';
import { TeamCrest, VillageMark } from '@/components/identity';
import { MatchList } from '@/components/matches';
import { plural } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function Home() {
  const { me } = useAuth();
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [villages, setVillages] = useState<VillageSummary[] | null>(null);
  const [teams, setTeams] = useState<TeamSummary[] | null>(null);

  useEffect(() => {
    api<PlatformStats>('stats').then(setStats).catch(() => undefined);
    api<Paged<VillageSummary>>('villages', { query: { limit: 6 } }).then((p) => setVillages(p.items)).catch(() => setVillages([]));
    api<Paged<TeamSummary>>('teams', { query: { limit: 6 } }).then((p) => setTeams(p.items)).catch(() => setTeams([]));
  }, []);

  return (
    <div className="stack-lg">
      <section className="hero bleed">
        <div className="hero-inner">
          <div>
            <div className="eyebrow" style={{ color: '#ffd36b' }}>Village cricket, organised</div>
            <h1>
              Cricket for every <em>village</em>.
            </h1>
            <p className="lead">
              Give your village one verified home, keep a shared list of its players, build your teams, and soon play and score matches against
              neighbouring villages, ball by ball.
            </p>
            <div className="row">
              <Link href="/villages" className="btn btn-accent">
                Find your village <IconArrowRight />
              </Link>
              {me ? (
                <Link href="/dashboard" prefetch={false} className="btn btn-secondary">
                  Go to My cricket
                </Link>
              ) : (
                <Link href="/login" className="btn btn-secondary">
                  Log in with mobile number
                </Link>
              )}
            </div>
            <div className="stat-strip" aria-label="Platform totals">
              <div>
                <strong>{stats?.villages ?? '–'}</strong>
                <span>Villages</span>
              </div>
              <div>
                <strong>{stats?.teams ?? '–'}</strong>
                <span>Teams</span>
              </div>
              <div>
                <strong>{stats?.players ?? '–'}</strong>
                <span>Players</span>
              </div>
            </div>
          </div>
          <HeroArt className="hero-art" />
        </div>
      </section>

      <section>
        <div className="eyebrow">How it works</div>
        <h2 style={{ marginBottom: '1.6rem' }}>From your village ground to the scorecard</h2>
        <div className="steps">
          <div className="card step">
            <IconPin />
            <h3>Register your village</h3>
            <p className="muted small">Pick your state, district and mandal from the official lists. Each real village is registered once, so your records stay together.</p>
          </div>
          <div className="card step">
            <IconUsers />
            <h3>Add players and build teams</h3>
            <p className="muted small">Keep one shared list of your village&apos;s cricketers. Make as many teams as you like, with captains and squads.</p>
          </div>
          <div className="card step">
            <IconCalendar />
            <h3>Play matches</h3>
            <p className="muted small">Friendly matches inside the village, or challenges to neighbouring villages, who accept before the match is on.</p>
          </div>
          <div className="card step">
            <IconTrophy />
            <h3>
              Live scores and stats <span className="soon">Coming soon</span>
            </h3>
            <p className="muted small">Ball-by-ball scoring by each team&apos;s scorer, scorecards, player statistics and tournaments.</p>
          </div>
        </div>
      </section>

      <section>
        <div className="section-head">
          <div>
            <div className="eyebrow">Fixtures</div>
            <h2>Upcoming matches</h2>
          </div>
          <Link href="/matches" className="btn btn-secondary btn-small">
            All matches <IconArrowRight />
          </Link>
        </div>
        <MatchList
          query={{ when: 'UPCOMING', limit: 6 }}
          empty={
            <>
              <IconCalendar />
              <p style={{ margin: 0 }}>No upcoming matches. Team owners and captains can create one.</p>
            </>
          }
        />
      </section>

      <section>
        <div className="section-head">
          <div>
            <div className="eyebrow">Villages</div>
            <h2>Villages playing on Mana Village Cricket</h2>
          </div>
          <Link href="/villages" className="btn btn-secondary btn-small">
            All villages <IconArrowRight />
          </Link>
        </div>
        {villages && villages.length === 0 ? (
          <div className="card empty">No villages yet. Be the first to register yours.</div>
        ) : (
          <div className="grid">
            {(villages ?? []).map((v) => (
              <Link key={v.id} href={`/villages/${v.id}`} className="card card-link">
                <div className="card-title">
                  <VillageMark name={v.name} id={v.id} />
                  <div>
                    <h3>{v.name}</h3>
                    <div className="muted small">
                      {v.mandal}, {v.district}
                    </div>
                  </div>
                </div>
                <div className="chips" style={{ marginTop: '0.7rem' }}>
                  <span className="chip">{v.stateName}</span>
                  <span className="chip">{plural(v.memberCount ?? 0, 'member')}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="section-head">
          <div>
            <div className="eyebrow">Teams</div>
            <h2>Teams</h2>
          </div>
          <Link href="/teams" className="btn btn-secondary btn-small">
            All teams <IconArrowRight />
          </Link>
        </div>
        {teams && teams.length === 0 ? (
          <div className="card empty">
            <IconShield />
            <div>No teams yet. Members of a village can create the first one.</div>
          </div>
        ) : (
          <div className="grid">
            {(teams ?? []).map((t) => (
              <Link key={t.id} href={`/teams/${t.id}`} className="card card-link">
                <div className="card-title">
                  <TeamCrest name={t.name} id={t.id} />
                  <div>
                    <h3>{t.name}</h3>
                    <div className="muted small">{t.villageName}</div>
                  </div>
                </div>
                <div className="chips" style={{ marginTop: '0.7rem' }}>
                  <span className="chip">{plural(t.playerCount, 'player')}</span>
                  {t.captain && <span className="chip">Captain: {t.captain.displayName}</span>}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="cta-band">
        <div>
          <h2>Is your village on the map yet?</h2>
          <p className="muted" style={{ margin: 0 }}>
            Registering takes two minutes. You become the village admin and can invite everyone else.
          </p>
        </div>
        <Link href={me ? '/villages/new' : '/login?next=/villages/new'} prefetch={false} className="btn btn-accent">
          Register your village
        </Link>
      </section>
    </div>
  );
}
