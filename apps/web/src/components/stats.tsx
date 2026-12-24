'use client';

import type { LeaderboardCategory, LeaderboardEntry, PlayerStats, TeamStats, VillageStats } from '@mvc/shared-types';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { fmtDate } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export const dash = (v: number | null | undefined, places = 2) => (v === null || v === undefined ? '–' : Number.isInteger(v) ? String(v) : v.toFixed(places));
/** Rates always with two decimals (7.00, not 7). */
export const rate = (v: number | null | undefined) => (v === null || v === undefined ? '–' : v.toFixed(2));
const RATES: LeaderboardCategory[] = ['average', 'strikeRate', 'economy'];

export const CATEGORIES: Array<{ key: LeaderboardCategory; label: string; unit: string }> = [
  { key: 'runs', label: 'Most runs', unit: 'Runs' },
  { key: 'wickets', label: 'Most wickets', unit: 'Wkts' },
  { key: 'average', label: 'Best batting average', unit: 'Avg' },
  { key: 'strikeRate', label: 'Best strike rate', unit: 'SR' },
  { key: 'economy', label: 'Best economy', unit: 'Econ' },
  { key: 'sixes', label: 'Most sixes', unit: '6s' },
  { key: 'fours', label: 'Most fours', unit: '4s' },
  { key: 'allRounder', label: 'Best all-rounders', unit: 'Points' },
];

export function StatTile({ label, value, testId }: { label: string; value: React.ReactNode; testId?: string }) {
  return (
    <div className="stat-tile" data-testid={testId}>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </div>
  );
}

export function FormChips({ form }: { form: Array<'W' | 'L' | 'T' | 'NR'> }) {
  if (!form.length) return <span className="muted small">No results yet</span>;
  return (
    <span className="form-chips" aria-label={`Recent form, latest first: ${form.join(', ')}`} data-testid="form">
      {form.map((f, i) => (
        <span key={i} className={`form-chip ${f}`}>
          {f === 'NR' ? '–' : f}
        </span>
      ))}
    </span>
  );
}

/** A ranked list of players (leaderboard, or a team's/village's leading players). */
export function LeaderTable({ items, category, compact }: { items: LeaderboardEntry[]; category: LeaderboardCategory; compact?: boolean }) {
  const unit = CATEGORIES.find((c) => c.key === category)!.unit;
  const bowling = category === 'wickets' || category === 'economy';
  return (
    <div className="table-wrap">
      <table className="leader-table">
        <thead>
          <tr>
            <th className="rank">#</th>
            <th>Player</th>
            {!compact && <th className="num">M</th>}
            {!compact && (bowling ? <th className="num">Overs</th> : <th className="num">Runs</th>)}
            <th className="num">{unit}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={e.playerId}>
              <td className="rank">{e.rank}</td>
              <td>
                <Link href={`/players/${e.playerId}`}>{e.displayName}</Link>
                {!compact && <div className="muted tiny">{e.villageName}</div>}
              </td>
              {!compact && <td className="num">{e.matches}</td>}
              {!compact && <td className="num">{bowling ? e.bowling.overs : e.batting.runs}</td>}
              <td className="num">
                <strong>{RATES.includes(category) ? rate(e.value) : e.value}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Career statistics and match-by-match record on a player's page. */
export function PlayerStatsSection({ playerId }: { playerId: string }) {
  const thisYear = new Date().getFullYear();
  const [season, setSeason] = useState<number | null>(null);
  const [stats, setStats] = useState<PlayerStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setStats(null);
    api<PlayerStats>(`players/${playerId}/stats`, { query: season ? { season } : {} })
      .then(setStats)
      .catch((e) => setError(errorMessage(e)));
  }, [playerId, season]);

  return (
    <section className="card stack" data-testid="player-stats">
      <div className="row spread">
        <h2>Statistics</h2>
        <div className="chip-row" role="group" aria-label="Season">
          {[null, thisYear, thisYear - 1].map((s) => (
            <button key={s ?? 'all'} type="button" className="chip" aria-pressed={season === s} onClick={() => setSeason(s)}>
              {s ?? 'Career'}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {!stats ? (
        <p className="muted">Loading…</p>
      ) : stats.matches === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          No completed matches {season ? `in ${season}` : 'yet'}. Statistics count completed public matches.
        </p>
      ) : (
        <>
          <h3 className="stat-heading">Batting</h3>
          <div className="stat-grid">
            <StatTile label="Matches" value={stats.matches} testId="stat-matches" />
            <StatTile label="Innings" value={stats.batting.innings} />
            <StatTile label="Runs" value={stats.batting.runs} testId="stat-runs" />
            <StatTile label="Highest" value={stats.best.batting?.text ?? '–'} testId="stat-highest" />
            <StatTile label="Average" value={rate(stats.batting.average)} testId="stat-average" />
            <StatTile label="Strike rate" value={rate(stats.batting.strikeRate)} />
            <StatTile label="4s / 6s" value={`${stats.batting.fours} / ${stats.batting.sixes}`} />
            <StatTile label="50s / 100s" value={`${stats.batting.fifties} / ${stats.batting.hundreds}`} />
          </div>
          <h3 className="stat-heading">Bowling</h3>
          <div className="stat-grid">
            <StatTile label="Overs" value={stats.bowling.overs} />
            <StatTile label="Wickets" value={stats.bowling.wickets} testId="stat-wickets" />
            <StatTile label="Runs conceded" value={stats.bowling.runs} />
            <StatTile label="Best" value={stats.best.bowling?.text ?? '–'} />
            <StatTile label="Average" value={rate(stats.bowling.average)} />
            <StatTile label="Economy" value={rate(stats.bowling.economy)} />
            <StatTile label="Maidens" value={stats.bowling.maidens} />
          </div>
          <h3 className="stat-heading">Fielding</h3>
          <div className="stat-grid">
            <StatTile label="Catches" value={stats.fielding.catches} testId="stat-catches" />
            <StatTile label="Run-outs" value={stats.fielding.runOuts} />
            <StatTile label="Stumpings" value={stats.fielding.stumpings} />
          </div>
          <h3 className="stat-heading">Match by match</h3>
          <div className="table-wrap">
            <table className="leader-table" data-testid="player-history">
              <thead>
                <tr>
                  <th>Match</th>
                  <th className="num">Batting</th>
                  <th className="num">Bowling</th>
                  <th className="num">Result</th>
                </tr>
              </thead>
              <tbody>
                {stats.history.map((h) => (
                  <tr key={h.matchId}>
                    <td>
                      <Link href={`/matches/${h.matchId}`}>
                        {h.teamName} vs {h.opponentName}
                      </Link>
                      <div className="muted tiny">{fmtDate(h.scheduledAt)}</div>
                    </td>
                    <td className="num">{h.batted ? `${h.runs}${h.notOut ? '*' : ''} (${h.balls})` : 'DNB'}</td>
                    <td className="num">{h.bowlBalls > 0 ? `${h.wickets}/${h.bowlRuns} (${h.bowlOvers})` : '–'}</td>
                    <td className="num">
                      <span className={`form-chip ${h.outcome}`} title={h.result ?? undefined}>
                        {h.outcome === 'NR' ? '–' : h.outcome}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/** Record, totals and leading players on a team's page. */
export function TeamStatsSection({ teamId }: { teamId: string }) {
  const [stats, setStats] = useState<TeamStats | null>(null);
  useEffect(() => {
    api<TeamStats>(`teams/${teamId}/stats`).then(setStats).catch(() => setStats(null));
  }, [teamId]);
  if (!stats) return null;
  const total = (t: TeamStats['highestTotal']) =>
    t ? (
      <Link href={`/matches/${t.matchId}`}>
        {t.runs}/{t.wickets} ({t.overs})
      </Link>
    ) : (
      '–'
    );
  return (
    <section className="card stack" data-testid="team-stats">
      <div className="row spread">
        <h2>Record</h2>
        <FormChips form={stats.form} />
      </div>
      <div className="stat-grid">
        <StatTile label="Played" value={stats.played} testId="team-played" />
        <StatTile label="Won" value={stats.won} testId="team-won" />
        <StatTile label="Lost" value={stats.lost} />
        <StatTile label="Tied / NR" value={`${stats.tied} / ${stats.noResult}`} />
        <StatTile label="Win %" value={dash(stats.winPercent, 1)} />
        <StatTile label="Highest" value={total(stats.highestTotal)} />
        <StatTile label="Lowest" value={total(stats.lowestTotal)} />
      </div>
      {(stats.topBatters.length > 0 || stats.topBowlers.length > 0) && (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
          <div>
            <h3 className="small muted">Top run scorers</h3>
            <LeaderTable items={stats.topBatters} category="runs" compact />
          </div>
          <div>
            <h3 className="small muted">Top wicket takers</h3>
            <LeaderTable items={stats.topBowlers} category="wickets" compact />
          </div>
        </div>
      )}
    </section>
  );
}

/** A village's record and leading players (village page, Stats tab). */
export function VillageStatsSection({ villageId }: { villageId: string }) {
  const [stats, setStats] = useState<VillageStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<VillageStats>(`villages/${villageId}/stats`).then(setStats).catch((e) => setError(errorMessage(e)));
  }, [villageId]);
  if (error) return <p className="error">{error}</p>;
  if (!stats) return <p className="muted">Loading…</p>;
  const iv = stats.interVillage;
  return (
    <div className="stack" data-testid="village-stats">
      <section className="card stack">
        <h2>Village record</h2>
        <div className="stat-grid">
          <StatTile label="Teams" value={stats.teams} />
          <StatTile label="Players" value={stats.players} />
          <StatTile label="Matches" value={stats.matches} testId="village-matches" />
          <StatTile label="Village matches" value={stats.villageMatches} />
          <StatTile label="vs other villages" value={`${iv.won}W ${iv.lost}L${iv.tiedOrNoResult ? ` ${iv.tiedOrNoResult}T/NR` : ''}`} testId="village-inter" />
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Completed public matches. Wins and losses count matches against other villages.
        </p>
      </section>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
        <section className="card stack">
          <h2>Top run scorers</h2>
          {stats.topBatters.length ? <LeaderTable items={stats.topBatters} category="runs" compact /> : <p className="muted">No runs yet.</p>}
        </section>
        <section className="card stack">
          <h2>Top wicket takers</h2>
          {stats.topBowlers.length ? <LeaderTable items={stats.topBowlers} category="wickets" compact /> : <p className="muted">No wickets yet.</p>}
        </section>
      </div>
      <Link href={`/leaderboards?villageId=${villageId}`} className="btn btn-secondary btn-small" style={{ alignSelf: 'flex-start' }}>
        Full {stats.village.name} leaderboards
      </Link>
    </div>
  );
}
