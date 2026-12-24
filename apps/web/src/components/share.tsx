'use client';

import type { MatchDetail, ScoreState } from '@mvc/shared-types';
import { useEffect, useState } from 'react';
import { fmtMatchTime } from './matches';

/** The message shared on WhatsApp: teams with their scores, where the match stands, and the link. */
export function shareText(match: MatchDetail, score: ScoreState | null, url: string) {
  const [a, b] = match.teams;
  const scoreOf = (side: 'A' | 'B') => {
    const i = score?.innings.find((x) => x.battingSide === side && (x.status !== 'NOT_STARTED' || x.runs > 0));
    return i ? ` ${i.runs}/${i.wickets} (${i.overs} ov)` : '';
  };
  const where =
    score?.result?.summary ??
    ({ LIVE: 'Live now', INNINGS_BREAK: 'Innings break', INTERRUPTED: 'Play stopped', TOSS_COMPLETED: 'Starting soon' } as Record<string, string>)[match.status] ??
    `${fmtMatchTime(match.scheduledAt)} at ${match.venue}`;
  return `🏏 ${a.teamName}${scoreOf('A')} vs ${b.teamName}${scoreOf('B')}\n${where}\nFollow ball by ball: ${url}`;
}

/** Share card: WhatsApp, the phone's share sheet where available, and copy link. */
export function ShareMatch({ match, score }: { match: MatchDetail; score: ScoreState | null }) {
  const [origin, setOrigin] = useState('');
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setOrigin(window.location.origin);
    setCanShare(typeof navigator.share === 'function');
  }, []);
  if (!origin) return null;
  const url = `${origin}/m/${match.shareSlug}`;
  const text = shareText(match, score, url);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this link', url);
    }
  }

  return (
    <section className="card stack" data-testid="share-match">
      <h2>Share this match</h2>
      <p className="small muted" style={{ margin: 0 }}>
        {match.visibility === 'PRIVATE' ? 'Private match: only members of the two villages can open the link.' : 'Anyone with the link can follow the score live, without logging in.'}
      </p>
      <input className="share-link" readOnly value={url} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} />
      <div className="row">
        <a className="btn btn-whatsapp btn-small" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
          Share on WhatsApp
        </a>
        <button type="button" className="btn btn-secondary btn-small" onClick={copy}>
          {copied ? 'Link copied' : 'Copy link'}
        </button>
        {canShare && (
          <button type="button" className="btn btn-secondary btn-small" onClick={() => navigator.share({ title: match.title, text, url }).catch(() => undefined)}>
            More…
          </button>
        )}
      </div>
    </section>
  );
}
