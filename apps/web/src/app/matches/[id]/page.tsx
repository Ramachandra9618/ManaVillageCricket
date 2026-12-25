'use client';

import type { EligiblePlayer, MatchDetail, ScorerCandidate, MatchSide, MatchSquadEntry, MatchTeamDetail, Paged, TeamSummary } from '@mvc/shared-types';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useCallback, useEffect, useState } from 'react';
import { IconArrowDown, IconArrowUp, IconCalendar, IconCheck, IconEdit, IconPin, IconSearch, IconUsers, IconX } from '@/components/icons';
import { RolePill, TeamCrest } from '@/components/identity';
import { fmtMatchTime, MatchStatusBadge } from '@/components/matches';
import { LiveIndicator, Scoreboard, SCORE_ONLY, useScore } from '@/components/scoring';
import { ShareMatch } from '@/components/share';
import { Alert, Dialog, ErrorText, fmtDate } from '@/components/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { AdminDeleteButton } from '@/components/AdminDelete';
import { useAuth } from '@/lib/auth';

type DialogState =
  | { kind: 'squad'; side: MatchSide }
  | { kind: 'scorer'; side: MatchSide }
  | { kind: 'officials' }
  | { kind: 'edit' }
  | { kind: 'opponent' }
  | { kind: 'decline' }
  | { kind: 'status'; action: 'CANCEL' | 'ABANDON' | 'INTERRUPT' }
  | null;

/** Error text, including the readiness problems the server lists for MATCH_NOT_READY. */
function explain(e: unknown) {
  if (e instanceof ApiError && e.code === 'MATCH_NOT_READY') {
    const problems = (e.details as { problems?: Array<{ message: string }> } | undefined)?.problems ?? [];
    return `${e.message}: ${problems.map((p) => p.message).join('; ')}`;
  }
  return errorMessage(e);
}

function MatchPageInner() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const { me, loading: authLoading } = useAuth();
  const [match, setMatch] = useState<MatchDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setMatch(await api<MatchDetail>(`matches/${id}`));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);
  useEffect(() => {
    if (!authLoading) void load();
  }, [authLoading, load, me]);
  // Live updates: the score refetches itself; anything else (toss, squads, status) reloads the match details.
  const { score, live } = useScore(id, match?.status ?? '', (reason) => {
    if (!SCORE_ONLY.includes(reason)) void load();
  });
  // Scoring moves the match on (innings break, result): keep the details in step with the score.
  useEffect(() => {
    if (score && match && score.status !== match.status) void load();
  }, [score, match, load]);

  async function run(fn: () => Promise<MatchDetail>, ok?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setMatch(await fn());
      if (ok) setNotice(ok);
      setDialog(null);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  if (!match) return error ? <Alert kind="error">{error}</Alert> : <p className="muted">Loading…</p>;
  const [a, b] = match.teams;
  const v = match.viewer;
  const beforeToss = ['DRAFT', 'SCHEDULED'].includes(match.status);
  const closed = ['COMPLETED', 'ABANDONED', 'CANCELLED'].includes(match.status);
  const sideTeam = (s: MatchSide) => (s === 'A' ? a : b);
  const tossWinner = match.toss ? sideTeam(match.toss.wonBy) : null;
  const battingFirst = match.toss ? sideTeam(match.toss.battingFirst) : null;
  const involved = !!v && (v.canControl || v.canManageSides.length > 0 || v.canRespond);

  return (
    <div className="stack">
      {search.get('created') && (
        <Alert kind="ok">
          {match.matchType === 'SAME_VILLAGE' ? 'Match scheduled. Pick both squads, assign scorers, then record the toss.' : `Invitation sent to ${b.teamName}. You will be notified when they respond.`}
        </Alert>
      )}
      {notice && <Alert kind="ok">{notice}</Alert>}
      <ErrorText error={error} />

      <section className="banner">
        <div className="row spread" style={{ marginBottom: '1rem' }}>
          <div className="banner-badges" style={{ marginTop: 0 }}>
            <MatchStatusBadge status={match.status} />
            <span className="badge">{match.matchType === 'SAME_VILLAGE' ? 'Village match' : 'Inter-village'}</span>
            <LiveIndicator state={live} />
            {match.visibility === 'PRIVATE' && <span className="badge">Private</span>}
          </div>
          <span className="meta">{match.overs} overs · {match.playersPerSide} a side</span>
        </div>
        <h1 style={{ textAlign: 'center', fontSize: '1.15rem', color: 'var(--on-pitch-muted)', fontWeight: 700 }}>{match.title}</h1>
        <div className="match-hero">
          {[a, b].map((t, i) => (
            <div key={t.side} className="side" style={{ order: i === 0 ? 0 : 2 }}>
              <TeamCrest name={t.teamName} id={t.teamId} size="lg" />
              <h2>{t.teamName}</h2>
              <Link href={`/teams/${t.teamId}`}>{t.villageName}</Link>
            </div>
          ))}
          <span className="vs" style={{ order: 1 }}>
            VS
          </span>
        </div>
        <div className="meta" style={{ justifyContent: 'center', marginTop: '1rem' }}>
          <span>
            <IconCalendar /> {fmtMatchTime(match.scheduledAt)}
          </span>
          <span>
            <IconPin /> {match.venue}
          </span>
        </div>
        {match.toss && (
          <p style={{ textAlign: 'center', margin: '0.8rem 0 0', color: '#fff', fontWeight: 600 }} data-testid="toss-result">
            {tossWinner!.teamName} won the toss and chose to {match.toss.decision === 'BAT' ? 'bat' : 'bowl'}. {battingFirst!.teamName} bat first.
          </p>
        )}
        {match.statusReason && closed && <p style={{ textAlign: 'center', margin: '0.6rem 0 0', color: 'var(--on-pitch-muted)' }}>Reason: {match.statusReason}</p>}
        {me?.isPlatformAdmin && (
          <div className="row" style={{ justifyContent: 'center', marginTop: '0.9rem' }}>
            <AdminDeleteButton kind="match" id={match.id} name={match.title} after="/matches" />
          </div>
        )}
      </section>

      {/* Invitation states */}
      {b.invitation.status === 'PENDING' && (
        <Alert kind="warn">
          <strong>Waiting for {b.teamName} to accept.</strong>{' '}
          {b.invitation.expiresAt && <>The invitation closes {fmtDate(b.invitation.expiresAt)}.</>}
          {v?.canRespond && (
            <div className="row" style={{ marginTop: '0.6rem' }}>
              <button className="btn" disabled={busy} onClick={() => run(() => api(`matches/${id}/respond`, { method: 'POST', body: { action: 'ACCEPT' } }), 'Match accepted. Pick your squad and scorer.')}>
                <IconCheck /> Accept match
              </button>
              <button className="btn btn-secondary" onClick={() => setDialog({ kind: 'decline' })}>
                Decline
              </button>
            </div>
          )}
        </Alert>
      )}
      {(b.invitation.status === 'DECLINED' || b.invitation.status === 'EXPIRED') && match.status === 'DRAFT' && (
        <Alert kind="error">
          {b.teamName} {b.invitation.status === 'DECLINED' ? `declined${b.invitation.note ? `: “${b.invitation.note}”` : '.'}` : 'did not answer in time.'}
          {v?.canControl && (
            <div className="row" style={{ marginTop: '0.6rem' }}>
              <button className="btn btn-small" onClick={() => setDialog({ kind: 'opponent' })}>
                Invite another team
              </button>
              <button className="btn btn-secondary btn-small" onClick={() => setDialog({ kind: 'status', action: 'CANCEL' })}>
                Cancel match
              </button>
            </div>
          )}
        </Alert>
      )}

      {score?.viewer?.canScore && (
        <Link href={`/matches/${id}/score`} className="btn btn-accent btn-block" prefetch={false} data-testid="score-this-match">
          Score this match
        </Link>
      )}

      <div className="split">
        <div className="stack">
          {score && score.innings.length > 0 && ['LIVE', 'INNINGS_BREAK', 'INTERRUPTED', 'COMPLETED'].includes(match.status) && (
            <>
              <Scoreboard match={match} score={score} />
              <Link href={`/matches/${id}/scorecard`} className="btn btn-secondary btn-small" style={{ alignSelf: 'flex-start' }}>
                Full scorecard
              </Link>
            </>
          )}
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
            {[a, b].map((t) => (
              <SquadCard
                key={t.side}
                team={t}
                match={match}
                canManage={!!v?.canManageSides.includes(t.side)}
                onPick={() => setDialog({ kind: 'squad', side: t.side })}
                onScorer={() => setDialog({ kind: 'scorer', side: t.side })}
              />
            ))}
          </div>
          <section className="card">
            <h2>Match details</h2>
            <dl className="kv">
              <dt>Format</dt>
              <dd>
                {match.overs} overs, {match.ballsPerOver} balls an over, {match.playersPerSide} a side
              </dd>
              <dt>Guests</dt>
              <dd>{match.maxGuestsPerTeam === 0 ? 'Not allowed' : `Up to ${match.maxGuestsPerTeam} per team`}</dd>
              <dt>Wides / no-balls</dt>
              <dd>
                {match.rules.wideRuns} run{match.rules.wideRuns === 1 ? '' : 's'} / {match.rules.noBallRuns} run{match.rules.noBallRuns === 1 ? '' : 's'}
                {match.rules.wideIsReball && match.rules.noBallIsReball ? ', both bowled again' : ''}
              </dd>
              <dt>Other rules</dt>
              <dd>
                {[
                  match.rules.freeHitOnNoBall && 'Free hit after a no-ball',
                  match.rules.maxOversPerBowler ? `Max ${match.rules.maxOversPerBowler} overs per bowler` : 'No bowling limit',
                  match.rules.lastManStands && 'Last man stands',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </dd>
              <dt>Umpires</dt>
              <dd>{match.officials.length ? match.officials.map((o) => `${o.displayName}${o.role !== 'UMPIRE' ? ` (${o.role === 'REFEREE' ? 'referee' : 'third umpire'})` : ''}`).join(', ') : '—'}</dd>
              <dt>Organiser</dt>
              <dd>{match.organizer.displayName}</dd>
            </dl>
            {match.description && <p style={{ marginTop: '0.75rem' }}>{match.description}</p>}
            {v?.canControl && !closed && (
              <div className="row" style={{ marginTop: '0.8rem' }}>
                {beforeToss && (
                  <button className="btn btn-secondary btn-small" onClick={() => setDialog({ kind: 'edit' })}>
                    <IconEdit /> Edit match
                  </button>
                )}
                <button className="btn btn-secondary btn-small" onClick={() => setDialog({ kind: 'officials' })}>
                  Umpires
                </button>
              </div>
            )}
          </section>
        </div>

        <aside className="stack">
          {match.status !== 'DRAFT' && <ShareMatch match={match} score={score} />}
          {(involved || match.status === 'LIVE') && (
            <SetupPanel match={match} busy={busy} onRun={run} onStatus={(action) => setDialog({ kind: 'status', action })} />
          )}
          {!me && (
            <section className="card">
              <p className="small" style={{ margin: 0 }}>
                <Link href={`/login?next=/matches/${id}`}>Log in</Link> to manage your team&apos;s side of this match.
              </p>
            </section>
          )}
        </aside>
      </div>

      {dialog?.kind === 'squad' && <SquadDialog match={match} side={dialog.side} onClose={() => setDialog(null)} onSaved={(m) => (setMatch(m), setDialog(null), setNotice('Squad saved.'))} />}
      {dialog?.kind === 'scorer' && <ScorerDialog match={match} side={dialog.side} onClose={() => setDialog(null)} onSaved={(m) => (setMatch(m), setDialog(null), setNotice('Scorer assigned.'))} />}
      {dialog?.kind === 'officials' && <OfficialsDialog match={match} onClose={() => setDialog(null)} onSaved={(m) => (setMatch(m), setDialog(null), setNotice('Umpires saved.'))} />}
      {dialog?.kind === 'edit' && <EditMatchDialog match={match} onClose={() => setDialog(null)} onSaved={(m) => (setMatch(m), setDialog(null), setNotice('Match updated.'))} />}
      {dialog?.kind === 'opponent' && <OpponentDialog match={match} onClose={() => setDialog(null)} onSaved={(m) => (setMatch(m), setDialog(null), setNotice('New opponent invited.'))} />}
      {dialog?.kind === 'decline' && (
        <ReasonDialog
          title={b.invitation.status === 'ACCEPTED' ? 'Withdraw from the match' : 'Decline the match'}
          label="Reason (shown to the organiser)"
          confirm={b.invitation.status === 'ACCEPTED' ? 'Withdraw' : 'Decline'}
          required={false}
          onClose={() => setDialog(null)}
          onConfirm={(reason) => run(() => api(`matches/${id}/respond`, { method: 'POST', body: { action: 'DECLINE', note: reason || undefined } }), 'Response sent.')}
        />
      )}
      {dialog?.kind === 'status' && (
        <ReasonDialog
          title={{ CANCEL: 'Cancel the match', ABANDON: 'Abandon the match', INTERRUPT: 'Interrupt the match' }[dialog.action]}
          label="Reason"
          confirm={{ CANCEL: 'Cancel match', ABANDON: 'Abandon match', INTERRUPT: 'Interrupt' }[dialog.action]}
          required
          onClose={() => setDialog(null)}
          onConfirm={(reason) => run(() => api(`matches/${id}/status`, { method: 'POST', body: { action: dialog.action, reason } }))}
        />
      )}
    </div>
  );
}

function SquadCard({ team, match, canManage, onPick, onScorer }: { team: MatchTeamDetail; match: MatchDetail; canManage: boolean; onPick: () => void; onScorer: () => void }) {
  const editable = canManage && ['DRAFT', 'SCHEDULED'].includes(match.status);
  const row = (p: MatchSquadEntry, n?: number) => (
    <li key={p.playerId} className="row" style={{ gap: '0.5rem', padding: '0.3rem 0', flexWrap: 'nowrap' }}>
      {n !== undefined && <span className="muted tiny" style={{ width: '1.2rem', textAlign: 'right' }}>{n}</span>}
      <Link href={`/players/${p.playerId}`} style={{ color: 'inherit', textDecoration: 'none', fontWeight: 600, flex: 1, minWidth: 0 }}>
        {p.displayName}
      </Link>
      {team.captainPlayerId === p.playerId && <span className="captain-mark" title="Captain" aria-label="Captain">C</span>}
      {team.wicketKeeperPlayerId === p.playerId && <span className="badge" title="Wicket-keeper">WK</span>}
      {p.isGuest && <span className="badge badge-gold" title={p.guestVillageName ? `Guest from ${p.guestVillageName}` : 'Guest'}>Guest</span>}
    </li>
  );
  return (
    <section className="card stack" data-testid={`side-${team.side}`}>
      <div className="card-title">
        <TeamCrest name={team.teamName} id={team.teamId} size="sm" />
        <div>
          <h3>{team.teamName}</h3>
          <div className="muted tiny">
            {team.villageName} · {team.playing.length}/{match.playersPerSide} picked
          </div>
        </div>
      </div>
      {team.playing.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          {team.invitation.status === 'ACCEPTED' ? 'Squad not picked yet.' : 'Squad is picked after the invitation is accepted.'}
        </p>
      ) : (
        <ol className="list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {team.playing.map((p, i) => row(p, i + 1))}
        </ol>
      )}
      {team.substitutes.length > 0 && (
        <div className="small">
          <span className="muted">Substitutes: </span>
          {team.substitutes.map((s) => s.displayName).join(', ')}
        </div>
      )}
      <div className="small">
        <span className="muted">Scorer: </span>
        {team.scorer?.displayName ?? '—'}
      </div>
      {canManage && (
        <div className="row">
          {editable && (
            <button className="btn btn-small" onClick={onPick}>
              <IconUsers /> Pick squad
            </button>
          )}
          {!['COMPLETED', 'ABANDONED', 'CANCELLED'].includes(match.status) && (
            <button className="btn btn-secondary btn-small" onClick={onScorer}>
              {team.scorer ? 'Change scorer' : 'Assign scorer'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function SetupPanel({
  match,
  busy,
  onRun,
  onStatus,
}: {
  match: MatchDetail;
  busy: boolean;
  onRun: (fn: () => Promise<MatchDetail>, ok?: string) => Promise<void>;
  onStatus: (action: 'CANCEL' | 'ABANDON' | 'INTERRUPT') => void;
}) {
  const v = match.viewer;
  const [wonBy, setWonBy] = useState<MatchSide>(match.toss?.wonBy ?? 'A');
  const [decision, setDecision] = useState<'BAT' | 'BOWL'>(match.toss?.decision ?? 'BAT');
  const [a, b] = match.teams;
  const problems = match.readiness.problems;
  const steps: Array<[string, boolean]> = [
    ['Opponent accepted', !problems.some((p) => p.code === 'OPPONENT_NOT_ACCEPTED')],
    [`${a.teamName}: XI, captain and keeper`, !problems.some((p) => p.side === 'A' && p.stage === 'TOSS')],
    [`${b.teamName}: XI, captain and keeper`, !problems.some((p) => p.side === 'B' && p.stage === 'TOSS')],
    ['Scorer for each team', !problems.some((p) => p.code === 'SCORER_MISSING')],
    ['Toss recorded', !!match.toss],
  ];
  const s = match.status;

  return (
    <section className="card stack" data-testid="setup-panel">
      <h2>{['LIVE', 'INTERRUPTED', 'COMPLETED', 'ABANDONED', 'CANCELLED'].includes(s) ? 'Match control' : 'Match setup'}</h2>
      {['DRAFT', 'SCHEDULED', 'TOSS_COMPLETED'].includes(s) && (
        <ul className="checklist" data-testid="checklist">
          {steps.map(([label, done]) => (
            <li key={label} className={done ? 'ok' : 'todo'}>
              {done ? <IconCheck /> : <IconX />} <span>{label}</span>
            </li>
          ))}
        </ul>
      )}
      {problems.length > 0 && ['SCHEDULED', 'TOSS_COMPLETED'].includes(s) && (
        <details>
          <summary className="small" style={{ cursor: 'pointer' }}>
            What&apos;s missing ({problems.length})
          </summary>
          <ul className="small" style={{ margin: '0.4rem 0 0', paddingLeft: '1.1rem' }}>
            {problems.map((p) => (
              <li key={`${p.code}-${p.side ?? ''}`}>{p.message}</li>
            ))}
          </ul>
        </details>
      )}

      {v?.canControl && ['SCHEDULED', 'TOSS_COMPLETED'].includes(s) && (
        <div className="stack" style={{ borderTop: '1px solid var(--border)', paddingTop: '0.8rem' }}>
          <h3>{match.toss ? 'Correct the toss' : 'Toss'}</h3>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="toss-won">Won by</label>
            <select id="toss-won" value={wonBy} onChange={(e) => setWonBy(e.target.value as MatchSide)}>
              <option value="A">{a.teamName}</option>
              <option value="B">{b.teamName}</option>
            </select>
          </div>
          <div className="segmented" role="group" aria-label="Toss decision">
            <button type="button" className={decision === 'BAT' ? 'on' : ''} onClick={() => setDecision('BAT')}>
              Bat first
            </button>
            <button type="button" className={decision === 'BOWL' ? 'on' : ''} onClick={() => setDecision('BOWL')}>
              Bowl first
            </button>
          </div>
          <button
            className="btn"
            disabled={busy || !match.readiness.canToss}
            title={match.readiness.canToss ? undefined : 'Complete both squads first'}
            onClick={() => onRun(() => api(`matches/${match.id}/toss`, { method: 'POST', body: { wonBy, decision } }), 'Toss recorded. Squads are now locked.')}
          >
            Record toss
          </button>
        </div>
      )}

      {v?.canControl && s === 'TOSS_COMPLETED' && (
        <button className="btn btn-accent" disabled={busy || !match.readiness.canStart} onClick={() => onRun(() => api(`matches/${match.id}/start`, { method: 'POST' }), 'The match is live.')}>
          Start match
        </button>
      )}
      {['LIVE', 'INNINGS_BREAK'].includes(s) && (
        <p className="small muted" style={{ margin: 0 }}>
          Only the scorer of the batting team can enter the score. Everyone else sees it update here.
        </p>
      )}

      {v?.canControl && (
        <div className="row">
          {['DRAFT', 'SCHEDULED', 'TOSS_COMPLETED'].includes(s) && (
            <button className="btn btn-secondary btn-small" onClick={() => onStatus('CANCEL')}>
              Cancel match
            </button>
          )}
          {['LIVE', 'INNINGS_BREAK'].includes(s) && (
            <button className="btn btn-secondary btn-small" onClick={() => onStatus('INTERRUPT')}>
              Interrupt
            </button>
          )}
          {s === 'INTERRUPTED' && (
            <button className="btn btn-small" disabled={busy} onClick={() => onRun(() => api(`matches/${match.id}/status`, { method: 'POST', body: { action: 'RESUME' } }), 'Play resumed.')}>
              Resume
            </button>
          )}
          {['TOSS_COMPLETED', 'LIVE', 'INNINGS_BREAK', 'INTERRUPTED'].includes(s) && (
            <button className="btn btn-secondary btn-small" onClick={() => onStatus('ABANDON')}>
              Abandon
            </button>
          )}
        </div>
      )}
      {v?.canRespond && b.invitation.status === 'ACCEPTED' && ['DRAFT', 'SCHEDULED'].includes(s) && (
        <WithdrawButton matchId={match.id} onRun={onRun} />
      )}
      {v && v.scorerForSides.length > 0 && (
        <p className="small muted" style={{ margin: 0 }}>
          You are the scorer for {v.scorerForSides.map((x) => (x === 'A' ? a : b).teamName).join(' and ')}.
        </p>
      )}
    </section>
  );
}

function WithdrawButton({ matchId, onRun }: { matchId: string; onRun: (fn: () => Promise<MatchDetail>, ok?: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn btn-secondary btn-small" onClick={() => setOpen(true)}>
        Withdraw your team
      </button>
      {open && (
        <ReasonDialog
          title="Withdraw from the match"
          label="Reason (shown to the organiser)"
          confirm="Withdraw"
          required={false}
          onClose={() => setOpen(false)}
          onConfirm={(reason) => onRun(() => api(`matches/${matchId}/respond`, { method: 'POST', body: { action: 'DECLINE', note: reason || undefined } }), 'You withdrew from the match.')}
        />
      )}
    </>
  );
}

function SquadDialog({ match, side, onClose, onSaved }: { match: MatchDetail; side: MatchSide; onClose: () => void; onSaved: (m: MatchDetail) => void }) {
  const team = match.teams[side === 'A' ? 0 : 1];
  const [squad, setSquad] = useState<EligiblePlayer[] | null>(null);
  const [q, setQ] = useState('');
  const [guests, setGuests] = useState<EligiblePlayer[]>([]);
  const [known, setKnown] = useState<Map<string, { name: string; isGuest: boolean; village: string }>>(
    () => new Map([...team.playing, ...team.substitutes].map((p) => [p.playerId, { name: p.displayName, isGuest: p.isGuest, village: p.guestVillageName ?? team.villageName }])),
  );
  const [playing, setPlaying] = useState<string[]>(team.playing.map((p) => p.playerId));
  const [subs, setSubs] = useState<string[]>(team.substitutes.map((p) => p.playerId));
  const [captain, setCaptain] = useState(team.captainPlayerId ?? '');
  const [keeper, setKeeper] = useState(team.wicketKeeperPlayerId ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const remember = (list: EligiblePlayer[]) =>
    setKnown((k) => {
      const next = new Map(k);
      for (const p of list) next.set(p.playerId, { name: p.displayName, isGuest: p.isGuest, village: p.villageName });
      return next;
    });

  useEffect(() => {
    api<{ squad: EligiblePlayer[] }>(`matches/${match.id}/eligible-players`, { query: { side } })
      .then((r) => (setSquad(r.squad), remember(r.squad)))
      .catch((e) => setError(errorMessage(e)));
  }, [match.id, side]);
  useEffect(() => {
    if (q.trim().length < 2) return setGuests([]);
    const t = setTimeout(() => {
      api<{ guests: EligiblePlayer[] }>(`matches/${match.id}/eligible-players`, { query: { side, q: q.trim() } })
        .then((r) => (setGuests(r.guests), remember(r.guests)))
        .catch(() => setGuests([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, match.id, side]);

  const guestCount = [...playing, ...subs].filter((id) => known.get(id)?.isGuest).length;
  const setRole = (id: string, role: 'XI' | 'SUB' | 'OUT') => {
    setPlaying((p) => (role === 'XI' ? (p.includes(id) ? p : [...p, id]) : p.filter((x) => x !== id)));
    setSubs((s) => (role === 'SUB' ? (s.includes(id) ? s : [...s, id]) : s.filter((x) => x !== id)));
    if (role !== 'XI') {
      if (captain === id) setCaptain('');
      if (keeper === id) setKeeper('');
    }
  };
  const move = (i: number, d: -1 | 1) =>
    setPlaying((p) => {
      const next = [...p];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });

  const roleOf = (id: string) => (playing.includes(id) ? 'XI' : subs.includes(id) ? 'SUB' : 'OUT');
  const pickRow = (p: EligiblePlayer) => {
    const role = roleOf(p.playerId);
    const full = playing.length >= match.playersPerSide && role !== 'XI';
    const guestFull = p.isGuest && role === 'OUT' && guestCount >= match.maxGuestsPerTeam;
    return (
      <li key={p.playerId} className="pick-row">
        <div style={{ minWidth: 0 }}>
          <strong>{p.displayName}</strong> {p.isGuest && <span className="badge badge-gold">Guest · {p.villageName}</span>}
          <div>
            <RolePill role={p.primaryRole} />
            {p.inOtherSquad && <span className="muted tiny"> · in the other squad</span>}
          </div>
        </div>
        <div className="segmented" role="group" aria-label={`${p.displayName} selection`}>
          <button type="button" className={role === 'XI' ? 'on' : ''} disabled={p.inOtherSquad || full || guestFull} onClick={() => setRole(p.playerId, 'XI')}>
            XI
          </button>
          <button type="button" className={role === 'SUB' ? 'on' : ''} disabled={p.inOtherSquad || (subs.length >= 5 && role !== 'SUB') || guestFull} onClick={() => setRole(p.playerId, 'SUB')}>
            Sub
          </button>
          <button type="button" className={role === 'OUT' ? 'on' : ''} onClick={() => setRole(p.playerId, 'OUT')}>
            Out
          </button>
        </div>
      </li>
    );
  };

  /** Someone with no player profile: created in this team's village and picked straight away as a guest. */
  async function addNewGuest(confirmNotDuplicate = false) {
    const displayName = q.trim();
    setBusy(true);
    setError(null);
    try {
      const p = await api<EligiblePlayer>(`matches/${match.id}/guests`, { method: 'POST', body: { side, displayName, ...(confirmNotDuplicate ? { confirmNotDuplicate } : {}) } });
      remember([p]);
      setGuests((g) => [p, ...g]);
      setRole(p.playerId, playing.length < match.playersPerSide ? 'XI' : 'SUB');
      setQ('');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PLAYER_POSSIBLE_DUPLICATE') {
        const names = ((err.details as { candidates?: Array<{ displayName: string }> })?.candidates ?? []).map((c) => c.displayName).join(', ');
        setBusy(false);
        if (confirm(`Already in ${team.villageName}: ${names}.\n\nIf it's the same person, cancel and pick them from the search results. Add ${displayName} as someone new?`)) {
          return addNewGuest(true);
        }
        return;
      }
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(
        await api<MatchDetail>(`matches/${match.id}/playing-xi`, {
          method: 'POST',
          body: { side, playing, substitutes: subs, captainPlayerId: captain || null, wicketKeeperPlayerId: keeper || null },
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <form className="card dialog dialog-wide stack" role="dialog" aria-modal="true" aria-label={`Pick squad for ${team.teamName}`} onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h2>Pick squad: {team.teamName}</h2>
        <p className="muted small" style={{ margin: 0 }}>
          Choose {match.playersPerSide} players for the XI (in batting order), up to 5 substitutes
          {match.maxGuestsPerTeam > 0 ? `, and up to ${match.maxGuestsPerTeam} guest${match.maxGuestsPerTeam === 1 ? '' : 's'}` : ''}.
        </p>
        <div className="row spread">
          <strong data-testid="xi-count">
            XI: {playing.length}/{match.playersPerSide}
          </strong>
          <span className="muted small">
            Substitutes {subs.length}/5 · Guests {guestCount}/{match.maxGuestsPerTeam}
          </span>
        </div>

        <div className="split" style={{ gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr)' }}>
          <div className="stack">
            <h3>{team.teamName} players</h3>
            {!squad ? <p className="muted">Loading…</p> : squad.length === 0 ? <p className="muted small">The team has no players yet.</p> : <ul className="list" style={{ maxHeight: '38vh', overflowY: 'auto' }}>{squad.map(pickRow)}</ul>}
            {match.maxGuestsPerTeam > 0 && (
              <>
                <h3>Add a guest</h3>
                <div className="search-bar" style={{ boxShadow: 'none' }}>
                  <IconSearch />
                  <input aria-label="Search guest players" placeholder="Search registered players by name" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                {guests.length > 0 && <ul className="list">{guests.map(pickRow)}</ul>}
                {q.trim().length >= 2 && guestCount < match.maxGuestsPerTeam && (
                  <div className="row small" style={{ gap: '0.5rem' }}>
                    <span className="muted">Not registered anywhere?</span>
                    <button type="button" className="btn btn-secondary btn-small" disabled={busy} onClick={() => addNewGuest()}>
                      Add “{q.trim()}” as a new guest
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
          <div className="stack">
            <h3>Batting order</h3>
            {playing.length === 0 ? (
              <p className="muted small">Pick players for the XI.</p>
            ) : (
              <ol className="order-list" data-testid="batting-order">
                {playing.map((id, i) => (
                  <li key={id}>
                    <span className="num">{i + 1}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>{known.get(id)?.name ?? '…'}</span>
                    <button type="button" className="btn btn-secondary btn-icon" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                      <IconArrowUp width={14} height={14} />
                    </button>
                    <button type="button" className="btn btn-secondary btn-icon" disabled={i === playing.length - 1} onClick={() => move(i, 1)} aria-label="Move down">
                      <IconArrowDown width={14} height={14} />
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <div className="field">
              <label htmlFor="sq-captain">Captain</label>
              <select id="sq-captain" value={captain} onChange={(e) => setCaptain(e.target.value)}>
                <option value="">Choose from the XI</option>
                {playing.map((id) => (
                  <option key={id} value={id}>
                    {known.get(id)?.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sq-keeper">Wicket-keeper</label>
              <select id="sq-keeper" value={keeper} onChange={(e) => setKeeper(e.target.value)}>
                <option value="">Choose from the XI</option>
                {playing.map((id) => (
                  <option key={id} value={id}>
                    {known.get(id)?.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <ErrorText error={error} />
        <div className="row">
          <button className="btn" disabled={busy}>
            {busy ? 'Saving…' : 'Save squad'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

function ScorerDialog({ match, side, onClose, onSaved }: { match: MatchDetail; side: MatchSide; onClose: () => void; onSaved: (m: MatchDetail) => void }) {
  const team = match.teams[side === 'A' ? 0 : 1];
  const [people, setPeople] = useState<ScorerCandidate[] | null>(null);
  const [userId, setUserId] = useState(team.scorer?.userId ?? '');
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      api<ScorerCandidate[]>(`matches/${match.id}/scorer-candidates`, { query: { side, ...(q.trim() ? { q: q.trim() } : {}) } })
        .then((list) => {
          setPeople(list);
          // A search for one mobile number picks that person straight away.
          if (list.length === 1 && list[0].reason === 'BY_PHONE') setUserId(list[0].userId);
        })
        .catch((e) => setError(errorMessage(e)));
    }, 300);
    return () => clearTimeout(t);
  }, [match.id, side, q]);
  const current = team.scorer && !people?.some((p) => p.userId === team.scorer!.userId) ? team.scorer : null;
  return (
    <Dialog title={`Scorer for ${team.teamName}`} onClose={onClose}>
      <p className="muted small" style={{ margin: 0 }}>
        The scorer enters runs and wickets only while {team.teamName} is batting. It can be anyone with an account: a player of the team, the captain, a village admin,
        a guest player, or someone else found by their mobile number.
      </p>
      <div className="field">
        <label htmlFor="scorer-q">Search by name or mobile number</label>
        <input id="scorer-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Ravi, or 98765 43210" />
      </div>
      <div className="field">
        <label htmlFor="scorer">Scorer</label>
        <select id="scorer" value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">{!people ? 'Loading…' : people.length ? 'Choose a person' : 'Nobody found: try their mobile number'}</option>
          {current && <option value={current.userId}>{current.displayName} (current scorer)</option>}
          {people?.map((p) => (
            <option key={p.userId} value={p.userId}>
              {p.displayName} · {p.label}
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
              onSaved(await api<MatchDetail>(`matches/${match.id}/scorers`, { method: 'POST', body: { side, userId } }));
            } catch (e) {
              setError(errorMessage(e));
            }
          }}
        >
          Assign scorer
        </button>
        <button className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

function OfficialsDialog({ match, onClose, onSaved }: { match: MatchDetail; onClose: () => void; onSaved: (m: MatchDetail) => void }) {
  const umpires = match.officials.filter((o) => o.role === 'UMPIRE');
  const [u1, setU1] = useState(umpires[0]?.displayName ?? '');
  const [u2, setU2] = useState(umpires[1]?.displayName ?? '');
  const [ref, setRef] = useState(match.officials.find((o) => o.role === 'REFEREE')?.displayName ?? '');
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog title="Umpires" onClose={onClose}>
      <p className="muted small" style={{ margin: 0 }}>
        Umpires are recorded for the scorecard. They cannot enter or change scores.
      </p>
      {[
        ['Umpire 1', u1, setU1],
        ['Umpire 2', u2, setU2],
        ['Referee', ref, setRef],
      ].map(([label, value, set]) => (
        <div className="field" key={label as string}>
          <label htmlFor={`off-${label}`}>{label as string}</label>
          <input id={`off-${label}`} value={value as string} onChange={(e) => (set as (v: string) => void)(e.target.value)} maxLength={100} />
        </div>
      ))}
      <ErrorText error={error} />
      <div className="row">
        <button
          className="btn"
          onClick={async () => {
            setError(null);
            const officials = [
              ...[u1, u2].filter((n) => n.trim()).map((n) => ({ role: 'UMPIRE', displayName: n.trim() })),
              ...(ref.trim() ? [{ role: 'REFEREE', displayName: ref.trim() }] : []),
            ];
            try {
              onSaved(await api<MatchDetail>(`matches/${match.id}/officials`, { method: 'POST', body: { officials } }));
            } catch (e) {
              setError(errorMessage(e));
            }
          }}
        >
          Save
        </button>
        <button className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

function EditMatchDialog({ match, onClose, onSaved }: { match: MatchDetail; onClose: () => void; onSaved: (m: MatchDetail) => void }) {
  const local = (iso: string) => {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const [title, setTitle] = useState(match.title);
  const [when, setWhen] = useState(local(match.scheduledAt));
  const [venue, setVenue] = useState(match.venue);
  const [overs, setOvers] = useState(match.overs);
  const [pps, setPps] = useState(match.playersPerSide);
  const [guests, setGuests] = useState(match.maxGuestsPerTeam);
  const [error, setError] = useState<string | null>(null);
  const termsChanged =
    match.matchType === 'INTER_VILLAGE' &&
    match.teams[1].invitation.status === 'ACCEPTED' &&
    (new Date(when).toISOString() !== new Date(match.scheduledAt).toISOString() || venue !== match.venue || overs !== match.overs || pps !== match.playersPerSide || guests !== match.maxGuestsPerTeam);

  return (
    <Dialog title="Edit match" onClose={onClose}>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="ed-title">Title</label>
          <input id="ed-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor="ed-when">Date and time</label>
          <input id="ed-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ed-venue">Venue</label>
          <input id="ed-venue" value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={160} />
        </div>
        <div className="field">
          <label htmlFor="ed-overs">Overs</label>
          <input id="ed-overs" type="number" min={1} max={50} value={overs} onChange={(e) => setOvers(Number(e.target.value))} />
        </div>
        <div className="field">
          <label htmlFor="ed-pps">Players per side</label>
          <input id="ed-pps" type="number" min={2} max={15} value={pps} onChange={(e) => setPps(Number(e.target.value))} />
        </div>
        <div className="field">
          <label htmlFor="ed-guests">Guests per team</label>
          <input id="ed-guests" type="number" min={0} max={4} value={guests} onChange={(e) => setGuests(Number(e.target.value))} />
        </div>
      </div>
      {termsChanged && <Alert kind="warn">{match.teams[1].teamName} will have to accept the match again after this change.</Alert>}
      <ErrorText error={error} />
      <div className="row">
        <button
          className="btn"
          onClick={async () => {
            setError(null);
            try {
              onSaved(
                await api<MatchDetail>(`matches/${match.id}`, {
                  method: 'PATCH',
                  body: { title, scheduledAt: new Date(when).toISOString(), venue, overs, playersPerSide: pps, maxGuestsPerTeam: guests },
                }),
              );
            } catch (e) {
              setError(errorMessage(e));
            }
          }}
        >
          Save changes
        </button>
        <button className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

function OpponentDialog({ match, onClose, onSaved }: { match: MatchDetail; onClose: () => void; onSaved: (m: MatchDetail) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<TeamSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return setResults([]);
    const t = setTimeout(() => {
      api<Paged<TeamSummary>>('teams', { query: { q: q.trim(), limit: 10 } })
        .then((p) => setResults(p.items.filter((x) => x.id !== match.teams[0].teamId && x.id !== match.teams[1].teamId)))
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, match.teams]);
  return (
    <Dialog title="Invite another team" onClose={onClose}>
      <div className="search-bar" style={{ boxShadow: 'none' }}>
        <IconSearch />
        <input aria-label="Search teams" placeholder="Search teams by name" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </div>
      <ul className="list">
        {results.map((t) => (
          <li key={t.id} className="row spread">
            <span>
              <strong>{t.name}</strong> <span className="muted small">{t.villageName}</span>
            </span>
            <button
              className="btn btn-small"
              onClick={async () => {
                setError(null);
                try {
                  onSaved(await api<MatchDetail>(`matches/${match.id}/opponent`, { method: 'POST', body: { teamId: t.id } }));
                } catch (e) {
                  setError(errorMessage(e));
                }
              }}
            >
              Invite
            </button>
          </li>
        ))}
      </ul>
      <ErrorText error={error} />
      <button className="btn btn-secondary" onClick={onClose}>
        Cancel
      </button>
    </Dialog>
  );
}

function ReasonDialog({
  title,
  label,
  confirm,
  required,
  onClose,
  onConfirm,
}: {
  title: string;
  label: string;
  confirm: string;
  required: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}) {
  const [reason, setReason] = useState('');
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void onConfirm(reason.trim());
        }}
      >
        <div className="field">
          <label htmlFor="reason">{label}</label>
          <input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} required={required} maxLength={500} autoFocus />
        </div>
        <div className="row">
          <button className="btn btn-danger">{confirm}</button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Back
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export default function MatchPage() {
  return (
    <Suspense>
      <MatchPageInner />
    </Suspense>
  );
}
