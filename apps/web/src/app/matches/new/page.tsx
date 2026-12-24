'use client';

import type { MatchDetail, MatchRules, MyVillage, Paged, PlayerListItem, TeamSummary } from '@mvc/shared-types';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useEffect, useMemo, useState } from 'react';
import { IconSearch } from '@/components/icons';
import { TeamCrest } from '@/components/identity';
import { Alert, ErrorText } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

const OVER_CHOICES = [5, 6, 10, 15, 20];

/** Next Sunday, 9:00 local time, as a datetime-local value. */
function defaultStart() {
  const d = new Date();
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7));
  d.setHours(9, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`;
}

/** Teams the user can organise a match for: owned, captained, or of a village they administer. */
async function loadMyTeams(): Promise<TeamSummary[]> {
  const [mine, players, villages] = await Promise.all([
    api<TeamSummary[]>('users/me/teams'),
    api<PlayerListItem[]>('users/me/players'),
    api<MyVillage[]>('users/me/villages'),
  ]);
  const myPlayers = new Set(players.map((p) => p.id));
  const teams = new Map<string, TeamSummary>();
  for (const t of mine) if (t.isOwner || (t.captain && myPlayers.has(t.captain.playerId))) teams.set(t.id, t);
  for (const v of villages.filter((x) => x.adminRole && x.village.status === 'ACTIVE')) {
    const page = await api<Paged<TeamSummary>>(`villages/${v.village.id}/teams`, { query: { limit: 50 } });
    for (const t of page.items) teams.set(t.id, t);
  }
  return [...teams.values()].filter((t) => t.status === 'ACTIVE').sort((a, b) => a.name.localeCompare(b.name));
}

function NewMatchInner() {
  const router = useRouter();
  const search = useSearchParams();
  const [myTeams, setMyTeams] = useState<TeamSummary[] | null>(null);
  const [teamA, setTeamA] = useState(search.get('teamId') ?? '');
  const [opponent, setOpponent] = useState<TeamSummary | null>(null);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<TeamSummary[]>([]);
  const [scheduledAt, setScheduledAt] = useState(defaultStart);
  const [venue, setVenue] = useState('');
  const [overs, setOvers] = useState(10);
  const [customOvers, setCustomOvers] = useState(false);
  const [playersPerSide, setPlayersPerSide] = useState(11);
  const [maxGuests, setMaxGuests] = useState(2);
  const [title, setTitle] = useState('');
  const [visibility, setVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PUBLIC');
  const [rules, setRules] = useState<MatchRules>({ wideRuns: 1, noBallRuns: 1, wideIsReball: true, noBallIsReball: true, freeHitOnNoBall: true, maxOversPerBowler: null, lastManStands: false });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadMyTeams()
      .then((t) => {
        setMyTeams(t);
        setTeamA((cur) => (cur && t.some((x) => x.id === cur) ? cur : (t[0]?.id ?? '')));
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  useEffect(() => {
    if (q.trim().length < 2) return setResults([]);
    const t = setTimeout(() => {
      api<Paged<TeamSummary>>('teams', { query: { q: q.trim(), limit: 12 } })
        .then((p) => setResults(p.items.filter((x) => x.id !== teamA)))
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, teamA]);

  const mine = useMemo(() => myTeams?.find((t) => t.id === teamA) ?? null, [myTeams, teamA]);
  const sameVillage = !!mine && !!opponent && mine.villageId === opponent.villageId;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!mine || !opponent) return setError('Choose your team and an opponent');
    setBusy(true);
    setError(null);
    try {
      const match = await api<MatchDetail>('matches', {
        method: 'POST',
        body: {
          teamAId: mine.id,
          teamBId: opponent.id,
          scheduledAt: new Date(scheduledAt).toISOString(),
          venue: venue.trim(),
          overs,
          playersPerSide,
          maxGuestsPerTeam: maxGuests,
          visibility,
          rules,
          ...(title.trim() ? { title: title.trim() } : {}),
        },
      });
      router.push(`/matches/${match.id}?created=1`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  if (myTeams && myTeams.length === 0) {
    return (
      <div className="stack" style={{ maxWidth: 680 }}>
        <h1>Create a match</h1>
        <Alert kind="info">
          You can create a match for a team you own or captain, or for teams of a village you administer. Create a team from your village&apos;s Teams tab first.
        </Alert>
      </div>
    );
  }

  return (
    <form className="stack" style={{ maxWidth: 820 }} onSubmit={submit}>
      <div>
        <div className="eyebrow">New match</div>
        <h1>Create a match</h1>
      </div>

      <section className="card stack">
        <h2>Teams</h2>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="m-team">Your team *</label>
            <select id="m-team" value={teamA} onChange={(e) => setTeamA(e.target.value)} required disabled={!myTeams}>
              {!myTeams && <option>Loading…</option>}
              {myTeams?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.villageName})
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="m-opp">Opponent *</label>
            {opponent ? (
              <div className="row spread card" style={{ padding: '0.5rem 0.7rem', boxShadow: 'none' }}>
                <div className="card-title">
                  <TeamCrest name={opponent.name} id={opponent.id} size="sm" />
                  <div>
                    <strong>{opponent.name}</strong>
                    <div className="muted tiny">{opponent.villageName}</div>
                  </div>
                </div>
                <button type="button" className="btn btn-secondary btn-small" onClick={() => setOpponent(null)}>
                  Change
                </button>
              </div>
            ) : (
              <div className="search-bar" style={{ boxShadow: 'none' }}>
                <IconSearch />
                <input id="m-opp" placeholder="Search teams by name" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
              </div>
            )}
          </div>
        </div>
        {!opponent && results.length > 0 && (
          <ul className="list" data-testid="opponent-results">
            {results.map((t) => (
              <li key={t.id} className="row spread">
                <div className="card-title">
                  <TeamCrest name={t.name} id={t.id} size="sm" />
                  <div>
                    <strong>{t.name}</strong>
                    <div className="muted tiny">
                      {t.villageName} · {t.villagePlace.mandal}, {t.villagePlace.district}
                    </div>
                  </div>
                </div>
                <button type="button" className="btn btn-secondary btn-small" onClick={() => (setOpponent(t), setQ(''))} aria-label={`Choose ${t.name}`}>
                  Choose
                </button>
              </li>
            ))}
          </ul>
        )}
        {mine && opponent && (
          <Alert kind={sameVillage ? 'ok' : 'info'}>
            {sameVillage
              ? `Both teams are from ${mine.villageName}: the match is scheduled straight away, and you can set up both teams.`
              : `${opponent.name} is from ${opponent.villageName}: they will be invited and must accept. Each team picks its own players and scorer.`}
          </Alert>
        )}
      </section>

      <section className="card stack">
        <h2>When and where</h2>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="m-when">Date and time *</label>
            <input id="m-when" type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="m-venue">Venue *</label>
            <input id="m-venue" value={venue} onChange={(e) => setVenue(e.target.value)} required minLength={2} maxLength={160} placeholder="e.g. ZP High School Ground" />
          </div>
          <div className="field">
            <label htmlFor="m-title">Match title</label>
            <input id="m-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={mine && opponent ? `${mine.name} vs ${opponent.name}` : 'Optional'} />
          </div>
        </div>
      </section>

      <section className="card stack">
        <h2>Format</h2>
        <div className="field">
          <span className="label" style={{ fontWeight: 600, fontSize: '0.9rem', display: 'block', marginBottom: '0.35rem' }}>
            Overs per side *
          </span>
          <div className="chip-choices" role="group" aria-label="Overs per side">
            {OVER_CHOICES.map((o) => (
              <button type="button" key={o} className={!customOvers && overs === o ? 'on' : ''} onClick={() => (setCustomOvers(false), setOvers(o))}>
                {o}
              </button>
            ))}
            <button type="button" className={customOvers ? 'on' : ''} onClick={() => setCustomOvers(true)}>
              Custom
            </button>
          </div>
          {customOvers && (
            <input aria-label="Custom overs" type="number" min={1} max={50} value={overs} onChange={(e) => setOvers(Number(e.target.value))} style={{ maxWidth: 140, marginTop: '0.5rem' }} />
          )}
        </div>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="m-pps">Players per side</label>
            <select id="m-pps" value={playersPerSide} onChange={(e) => setPlayersPerSide(Number(e.target.value))}>
              {Array.from({ length: 14 }, (_, i) => i + 2).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="m-guests">Guest players per team</label>
            <select id="m-guests" value={maxGuests} onChange={(e) => setMaxGuests(Number(e.target.value))}>
              {[0, 1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'No guests' : n}
                </option>
              ))}
            </select>
            <div className="hint">Registered players from outside the team. Shown as &quot;Guest&quot;.</div>
          </div>
          <div className="field">
            <label htmlFor="m-vis">Who can see it</label>
            <select id="m-vis" value={visibility} onChange={(e) => setVisibility(e.target.value as 'PUBLIC' | 'PRIVATE')}>
              <option value="PUBLIC">Everyone</option>
              <option value="PRIVATE">Members of both villages</option>
            </select>
          </div>
        </div>
        <details>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Local rules</summary>
          <div className="form-grid" style={{ marginTop: '0.75rem' }}>
            <div className="field">
              <label htmlFor="r-wide">Runs for a wide</label>
              <select id="r-wide" value={rules.wideRuns} onChange={(e) => setRules({ ...rules, wideRuns: Number(e.target.value) })}>
                {[0, 1, 2].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="r-nb">Runs for a no-ball</label>
              <select id="r-nb" value={rules.noBallRuns} onChange={(e) => setRules({ ...rules, noBallRuns: Number(e.target.value) })}>
                {[0, 1, 2].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="r-max">Max overs per bowler</label>
              <select id="r-max" value={rules.maxOversPerBowler ?? ''} onChange={(e) => setRules({ ...rules, maxOversPerBowler: e.target.value ? Number(e.target.value) : null })}>
                <option value="">No limit</option>
                {Array.from({ length: Math.max(1, overs) }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {(
            [
              ['wideIsReball', 'A wide is bowled again'],
              ['noBallIsReball', 'A no-ball is bowled again'],
              ['freeHitOnNoBall', 'Free hit after a no-ball'],
              ['lastManStands', 'Last man stands (the last batter can bat alone)'],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="checkbox">
              <input type="checkbox" checked={rules[k]} onChange={(e) => setRules({ ...rules, [k]: e.target.checked })} /> {label}
            </label>
          ))}
        </details>
      </section>

      <ErrorText error={error} />
      <div className="row">
        <button className="btn btn-accent" disabled={busy || !mine || !opponent}>
          {busy ? 'Creating…' : sameVillage || !opponent ? 'Create match' : 'Send invitation'}
        </button>
      </div>
    </form>
  );
}

export default function NewMatchPage() {
  return (
    <Suspense>
      <NewMatchInner />
    </Suspense>
  );
}
