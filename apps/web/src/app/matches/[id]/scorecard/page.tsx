'use client';

import type { MatchDetail, Scorecard } from '@mvc/shared-types';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { LiveIndicator, RecentBalls } from '@/components/scoring';
import { Alert, fmtDate } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useLiveMatch } from '@/lib/live';

const END_REASON: Record<string, string> = {
  ALL_OUT: 'all out',
  OVERS_COMPLETE: 'overs complete',
  TARGET_REACHED: 'target reached',
  CLOSED: 'innings closed',
};

export default function ScorecardPage() {
  const { id } = useParams<{ id: string }>();
  const [card, setCard] = useState<Scorecard | null>(null);
  const [match, setMatch] = useState<MatchDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      Promise.all([api<Scorecard>(`matches/${id}/scorecard`), api<MatchDetail>(`matches/${id}`)])
        .then(([c, m]) => (setCard(c), setMatch(m)))
        .catch((e) => setError(errorMessage(e))),
    [id],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const live = useLiveMatch(id, !!match && !['COMPLETED', 'CANCELLED', 'ABANDONED'].includes(match.status), () => void load());

  if (!card || !match) return error ? <Alert kind="error">{error}</Alert> : <p className="muted">Loading…</p>;

  return (
    <div className="stack">
      <div>
        <Link href={`/matches/${id}`}>← {match.title}</Link>
        <div className="row" style={{ marginTop: '0.4rem' }}>
          <h1 style={{ margin: 0 }}>Scorecard</h1>
          <LiveIndicator state={live} />
        </div>
        <p className="muted" style={{ margin: 0 }}>
          {match.teams[0].teamName} vs {match.teams[1].teamName} · {match.venue} · {fmtDate(match.scheduledAt)}
        </p>
      </div>
      {card.result && <div className="result-banner">{card.result.summary}</div>}
      {card.innings.length === 0 && <div className="card empty">No balls have been bowled yet.</div>}

      {card.innings.map((inn) => (
        <section key={inn.id} className="card stack" data-testid={`scorecard-innings-${inn.number}`}>
          <div className="row spread">
            <h2>
              {inn.battingTeamName} <span className="muted small">{inn.number === 1 ? '1st innings' : '2nd innings'}</span>
            </h2>
            <strong style={{ fontSize: '1.3rem' }}>
              {inn.runs}/{inn.wickets} <span className="muted small">({inn.overs} ov{inn.endReason ? `, ${END_REASON[inn.endReason] ?? inn.endReason}` : ''})</span>
            </strong>
          </div>
          {inn.target !== null && <p className="muted small" style={{ margin: 0 }}>Target {inn.target}</p>}

          <div className="table-wrap">
            <table className="scorecard-table">
              <thead>
                <tr>
                  <th>Batter</th>
                  <th />
                  <th className="num">R</th>
                  <th className="num">B</th>
                  <th className="num">4s</th>
                  <th className="num">6s</th>
                  <th className="num">SR</th>
                </tr>
              </thead>
              <tbody>
                {inn.batting.map((b) => (
                  <tr key={b.playerId}>
                    <td>
                      <Link href={`/players/${b.playerId}`}>{b.name}</Link>
                    </td>
                    <td className="dismissal">{b.dismissal}</td>
                    <td className="num">
                      <strong>{b.runs}</strong>
                    </td>
                    <td className="num">{b.balls}</td>
                    <td className="num">{b.fours}</td>
                    <td className="num">{b.sixes}</td>
                    <td className="num">{b.strikeRate?.toFixed(1) ?? '—'}</td>
                  </tr>
                ))}
                <tr>
                  <td>Extras</td>
                  <td className="dismissal">
                    (w {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes})
                  </td>
                  <td className="num">{inn.extras.total}</td>
                  <td colSpan={4} />
                </tr>
                <tr>
                  <td>
                    <strong>Total</strong>
                  </td>
                  <td className="dismissal">
                    {inn.wickets} wickets, {inn.overs} overs, run rate {inn.runRate.toFixed(2)}
                  </td>
                  <td className="num">
                    <strong>{inn.runs}</strong>
                  </td>
                  <td colSpan={4} />
                </tr>
              </tbody>
            </table>
          </div>
          {inn.didNotBat.length > 0 && (
            <p className="small" style={{ margin: 0 }}>
              <span className="muted">Did not bat: </span>
              {inn.didNotBat.map((p) => p.name).join(', ')}
            </p>
          )}
          {inn.fallOfWickets.length > 0 && (
            <p className="small" style={{ margin: 0 }}>
              <span className="muted">Fall of wickets: </span>
              {inn.fallOfWickets.map((f) => `${f.runs}-${f.wicket} (${f.name}, ${f.overs})`).join(', ')}
            </p>
          )}

          <div className="table-wrap">
            <table className="scorecard-table">
              <thead>
                <tr>
                  <th>Bowler</th>
                  <th className="num">O</th>
                  <th className="num">M</th>
                  <th className="num">R</th>
                  <th className="num">W</th>
                  <th className="num">Econ</th>
                  <th className="num">Wd</th>
                  <th className="num">Nb</th>
                </tr>
              </thead>
              <tbody>
                {inn.bowling.map((b) => (
                  <tr key={b.playerId}>
                    <td>
                      <Link href={`/players/${b.playerId}`}>{b.name}</Link>
                    </td>
                    <td className="num">{b.overs}</td>
                    <td className="num">{b.maidens}</td>
                    <td className="num">{b.runs}</td>
                    <td className="num">
                      <strong>{b.wickets}</strong>
                    </td>
                    <td className="num">{b.economy?.toFixed(2) ?? '—'}</td>
                    <td className="num">{b.wides}</td>
                    <td className="num">{b.noBalls}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {inn.balls.length > 0 && (
            <details>
              <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Ball by ball</summary>
              <div style={{ marginTop: '0.6rem' }}>
                <RecentBalls balls={inn.balls} />
              </div>
            </details>
          )}
          {inn.corrections.length > 0 && (
            <details data-testid={`corrections-${inn.number}`}>
              <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Corrections ({inn.corrections.length})</summary>
              <ul className="small" style={{ margin: '0.5rem 0 0', paddingLeft: '1.1rem' }}>
                {inn.corrections.map((c, i) => (
                  <li key={i}>
                    {c.action === 'UNDO' ? 'Ball undone' : 'Ball corrected'} (#{c.seq}) by {c.by}, {fmtDate(c.at)}
                    {c.reason ? `: “${c.reason}”` : ''}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      ))}
    </div>
  );
}
