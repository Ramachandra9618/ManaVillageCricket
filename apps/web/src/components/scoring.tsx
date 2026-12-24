'use client';

import type { BallView, MatchDetail, ScoreState } from '@mvc/shared-types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { LiveState, useLiveMatch } from '@/lib/live';

const IN_PLAY = ['LIVE', 'INNINGS_BREAK', 'INTERRUPTED'];
const FINISHED = ['COMPLETED', 'CANCELLED', 'ABANDONED'];
/** Live-update reasons that change only the score, not the match details. */
export const SCORE_ONLY = ['ball', 'retire', 'undo', 'correct'];

/**
 * The live score. Pushed over Socket.IO (Phase 5): each change triggers a refetch, and bursts are merged so at
 * most one request is in flight plus one queued. Polling stays as a fallback: every 10 s while the live
 * connection is down, every 30 s while it is up. `onChange(reason)` lets the page react to other changes.
 */
export function useScore(matchId: string, status: string, onChange?: (reason: string) => void) {
  const [score, setScore] = useState<ScoreState | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const load = useCallback((): Promise<void> => {
    if (inflight.current) {
      again.current = true;
      return inflight.current;
    }
    const run = async () => {
      do {
        again.current = false;
        await api<ScoreState>(`matches/${matchId}/score`).then(setScore).catch(() => undefined);
      } while (again.current);
    };
    inflight.current = run().finally(() => {
      inflight.current = null;
    });
    return inflight.current;
  }, [matchId]);
  const changed = useRef(onChange);
  changed.current = onChange;
  const live = useLiveMatch(matchId, !!status && !FINISHED.includes(status), (reason) => {
    void load();
    changed.current?.(reason);
  });

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!IN_PLAY.includes(status)) return;
    const t = setInterval(() => void load(), live === 'live' ? 30_000 : 10_000);
    return () => clearInterval(t);
  }, [load, status, live]);
  return { score, reload: load, setScore, live };
}

/** "● Live updates" while updates are pushed; "Reconnecting…" while the connection is down. */
export function LiveIndicator({ state }: { state: LiveState }) {
  if (state === 'off') return null;
  if (state === 'live')
    return (
      <span className="live-pill" data-testid="live-indicator" data-state="live" title="Updates appear instantly">
        <span className="live-dot" aria-hidden /> Live updates
      </span>
    );
  return (
    <span className="live-pill live-pill-off" data-testid="live-indicator" data-state={state} title="Trying to reconnect; the score still refreshes every 10 seconds">
      {state === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
    </span>
  );
}

export function BallChip({ b }: { b: BallView }) {
  const cls = b.isWicket ? 'wkt' : !b.isLegal || /b|lb|Wd|Nb/.test(b.label) ? 'extra' : b.label === '4' ? 'four' : b.label === '6' ? 'six' : '';
  return (
    <span className={`ball ${cls}${b.corrected ? ' corrected' : ''}`} title={`${b.over}.${b.ballInOver}${b.bowlerName ? ` · ${b.bowlerName}` : ''}${b.corrected ? ' · corrected' : ''}${b.freeHit ? ' · free hit' : ''}`}>
      {b.label}
    </span>
  );
}

/** Recent balls with a separator between overs. */
export function RecentBalls({ balls }: { balls: BallView[] }) {
  const out: React.ReactNode[] = [];
  balls.forEach((b, i) => {
    if (i > 0 && b.over !== balls[i - 1].over && b.isLegal) out.push(<span key={`sep-${b.id}`} className="over-sep">|</span>);
    out.push(<BallChip key={b.id} b={b} />);
  });
  return <div className="ball-chips" data-testid="recent-balls">{out}</div>;
}

/** Scoreboard card for the match centre. */
export function Scoreboard({ match, score }: { match: MatchDetail; score: ScoreState }) {
  const team = (side: 'A' | 'B') => match.teams[side === 'A' ? 0 : 1];
  const live = score.live;
  return (
    <section className="card stack" data-testid="scoreboard">
      <div className="row spread">
        <h2>Score</h2>
        {score.status === 'INTERRUPTED' && <span className="badge badge-warn">Interrupted{score.statusReason ? `: ${score.statusReason}` : ''}</span>}
        {score.status === 'INNINGS_BREAK' && <span className="badge badge-info">Innings break</span>}
      </div>
      {score.result && <div className="result-banner" data-testid="result">{score.result.summary}</div>}
      <div>
        {score.innings.map((i) => (
          <div key={i.id} className={`scoreline${live?.inningsId === i.id && i.status === 'IN_PROGRESS' ? ' batting' : ''}`}>
            <span className="team">{team(i.battingSide).teamName}</span>
            <span>
              <span className="runs" data-testid={`innings-${i.number}`}>
                {i.status === 'NOT_STARTED' ? 'Yet to bat' : `${i.runs}/${i.wickets}`}
              </span>{' '}
              {i.status !== 'NOT_STARTED' && <span className="ov">({i.overs} ov)</span>}
            </span>
          </div>
        ))}
      </div>
      {live && live.status !== 'COMPLETED' && score.status !== 'COMPLETED' && (
        <>
          <div className="score-meta">
            {live.status === 'IN_PROGRESS' && (
              <span>
                Run rate <strong>{live.runRate.toFixed(2)}</strong>
              </span>
            )}
            {live.target !== null && (
              <>
                <span>
                  Target <strong>{live.target}</strong>
                </span>
                <span data-testid="equation">
                  Need <strong>{live.runsNeeded}</strong> off <strong>{live.ballsRemaining}</strong> balls
                </span>
                {live.requiredRunRate !== null && (
                  <span>
                    Req. rate <strong>{live.requiredRunRate.toFixed(2)}</strong>
                  </span>
                )}
              </>
            )}
            {live.freeHitNext && <span className="badge badge-live">Free hit</span>}
          </div>
          {(live.striker || live.nonStriker || live.bowler) && (
            <div className="crease">
              <span className="h">Batter</span>
              <span className="h">R</span>
              <span className="h">B</span>
              <span className="h">4s/6s</span>
              {[live.striker, live.nonStriker].map(
                (b, i) =>
                  b && (
                    <FragmentRow key={b.playerId} cells={[`${b.name}${i === 0 ? ' *' : ''}`, b.runs, b.balls, `${b.fours}/${b.sixes}`]} />
                  ),
              )}
              {live.bowler && (
                <>
                  <span className="h" style={{ marginTop: '0.4rem' }}>Bowler</span>
                  <span className="h" style={{ marginTop: '0.4rem' }}>O</span>
                  <span className="h" style={{ marginTop: '0.4rem' }}>R</span>
                  <span className="h" style={{ marginTop: '0.4rem' }}>W</span>
                  <FragmentRow cells={[live.bowler.name, live.bowler.overs, live.bowler.runs, live.bowler.wickets]} />
                </>
              )}
            </div>
          )}
        </>
      )}
      {live && live.recentBalls.length > 0 && <RecentBalls balls={live.recentBalls} />}
    </section>
  );
}

function FragmentRow({ cells }: { cells: Array<string | number> }) {
  return (
    <>
      {cells.map((c, i) => (
        <span key={i} style={i === 0 ? { fontWeight: 600 } : undefined}>
          {c}
        </span>
      ))}
    </>
  );
}
