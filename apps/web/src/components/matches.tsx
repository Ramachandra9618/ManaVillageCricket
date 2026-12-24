'use client';

import type { MatchStatus, MatchSummary, Paged } from '@mvc/shared-types';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { IconCalendar, IconPin } from './icons';
import { TeamCrest } from './identity';

const STATUS: Record<MatchStatus, [string, string]> = {
  DRAFT: ['Awaiting opponent', 'badge-warn'],
  SCHEDULED: ['Scheduled', 'badge-info'],
  TOSS_COMPLETED: ['Toss done', 'badge-info'],
  LIVE: ['Live', 'badge-live'],
  INNINGS_BREAK: ['Innings break', 'badge-live'],
  INTERRUPTED: ['Interrupted', 'badge-warn'],
  COMPLETED: ['Completed', 'badge-ok'],
  ABANDONED: ['Abandoned', 'badge-danger'],
  CANCELLED: ['Cancelled', 'badge-danger'],
};

export function MatchStatusBadge({ status }: { status: MatchStatus }) {
  const [label, cls] = STATUS[status];
  return <span className={`badge ${cls}`}>{status === 'LIVE' && <span className="live-dot" aria-hidden />} {label}</span>;
}

export const fmtMatchTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function MatchCard({ m }: { m: MatchSummary }) {
  const [a, b] = m.teams;
  const scoreOf = (side: 'A' | 'B') => {
    const s = m.scores?.find((x) => x.side === side);
    return s ? `${s.runs}/${s.wickets} (${s.overs})` : null;
  };
  return (
    <Link href={`/matches/${m.id}`} className={`card card-link match-card${m.awaitingMyResponse ? ' needs-response' : ''}`}>
      <div className="row spread" style={{ marginBottom: '0.7rem' }}>
        <MatchStatusBadge status={m.status} />
        <span className="muted tiny">{m.matchType === 'SAME_VILLAGE' ? 'Village match' : 'Inter-village'} · {m.overs} overs</span>
      </div>
      <div className="versus">
        <div className="versus-team">
          <TeamCrest name={a.teamName} id={a.teamId} size="sm" />
          <div style={{ flex: 1 }}>
            <strong>{a.teamName}</strong>
            <div className="muted tiny">{a.villageName}</div>
          </div>
          {scoreOf('A') && <strong className="card-score">{scoreOf('A')}</strong>}
        </div>
        <span className="vs">vs</span>
        <div className="versus-team">
          <TeamCrest name={b.teamName} id={b.teamId} size="sm" />
          <div style={{ flex: 1 }}>
            <strong>{b.teamName}</strong>
            <div className="muted tiny">
              {b.villageName}
              {b.invitationStatus !== 'ACCEPTED' && ` · ${b.invitationStatus === 'PENDING' ? 'invited' : b.invitationStatus.toLowerCase()}`}
            </div>
          </div>
          {scoreOf('B') && <strong className="card-score">{scoreOf('B')}</strong>}
        </div>
      </div>
      <div className="match-meta muted small">
        <span>
          <IconCalendar /> {fmtMatchTime(m.scheduledAt)}
        </span>
        <span>
          <IconPin /> {m.venue}
        </span>
      </div>
      {m.resultSummary && <div className="small" style={{ marginTop: '0.5rem', fontWeight: 700, color: 'var(--gold-text)' }}>{m.resultSummary}</div>}
      {m.awaitingMyResponse && <div className="badge badge-gold" style={{ marginTop: '0.6rem' }}>Invitation: please respond</div>}
    </Link>
  );
}

/** A grid of matches from GET /matches with the given filters. */
export function MatchList({ query, empty, testId }: { query: Record<string, string | number | boolean>; empty: React.ReactNode; testId?: string }) {
  const [items, setItems] = useState<MatchSummary[] | null>(null);
  const key = JSON.stringify(query);
  useEffect(() => {
    api<Paged<MatchSummary>>('matches', { query: JSON.parse(key) })
      .then((p) => setItems(p.items))
      .catch(() => setItems([]));
  }, [key]);
  if (items === null) return <p className="muted">Loading…</p>;
  if (items.length === 0) return <div className="card empty">{empty}</div>;
  return (
    <div className="grid" data-testid={testId}>
      {items.map((m) => (
        <MatchCard key={m.id} m={m} />
      ))}
    </div>
  );
}
