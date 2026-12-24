'use client';

import type { BallView, DeliveryInput, ExtraType, MatchDetail, ScoreState, WicketKind } from '@mvc/shared-types';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BallChip } from '@/components/scoring';
import { Alert, Dialog, ErrorText } from '@/components/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useLiveMatch } from '@/lib/live';

const WICKET_LABEL: Record<WicketKind, string> = {
  BOWLED: 'Bowled',
  CAUGHT: 'Caught',
  LBW: 'LBW',
  RUN_OUT: 'Run out',
  STUMPED: 'Stumped',
  HIT_WICKET: 'Hit wicket',
  OBSTRUCTING_THE_FIELD: 'Obstructing the field',
  HIT_BALL_TWICE: 'Hit the ball twice',
};
const ALL_WICKETS = Object.keys(WICKET_LABEL) as WicketKind[];
const ON_WIDE: WicketKind[] = ['STUMPED', 'RUN_OUT', 'HIT_WICKET', 'OBSTRUCTING_THE_FIELD'];
const ON_NO_BALL: WicketKind[] = ['RUN_OUT', 'OBSTRUCTING_THE_FIELD', 'HIT_BALL_TWICE'];
const ON_BYES: WicketKind[] = ['RUN_OUT', 'OBSTRUCTING_THE_FIELD'];
const STRIKER_ONLY: WicketKind[] = ['BOWLED', 'CAUGHT', 'LBW', 'STUMPED', 'HIT_WICKET', 'HIT_BALL_TWICE'];
const EXTRAS: Array<[ExtraType, string]> = [
  ['NONE', 'Normal'],
  ['WIDE', 'Wide'],
  ['NO_BALL', 'No-ball'],
  ['BYE', 'Bye'],
  ['LEG_BYE', 'Leg-bye'],
];

/** Wicket kinds possible on this ball (mirrors the server's checks so the scorer only sees valid choices). */
function wicketKinds(extra: ExtraType, freeHit: boolean): WicketKind[] {
  if (extra === 'WIDE') return ON_WIDE;
  if (extra === 'BYE' || extra === 'LEG_BYE') return ON_BYES;
  if (extra === 'NO_BALL' || freeHit) return ON_NO_BALL;
  return ALL_WICKETS;
}

export default function ScoringPage() {
  const { id } = useParams<{ id: string }>();
  const [match, setMatch] = useState<MatchDetail | null>(null);
  const [score, setScore] = useState<ScoreState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [extra, setExtra] = useState<ExtraType>('NONE');
  const [noBallByes, setNoBallByes] = useState(false);
  // Choices for empty places: openers, an incoming batter, the bowler of a new over.
  const [pick, setPick] = useState<{ striker: string; nonStriker: string; bowler: string }>({ striker: '', nonStriker: '', bowler: '' });
  const [dialog, setDialog] = useState<'wicket' | 'retire' | 'undo' | 'close' | { correct: BallView } | null>(null);
  // Batters and bowler of the last ball sent, to pre-fill the empty places after an undo.
  const [lastUsed, setLastUsed] = useState<{ striker: string; nonStriker: string; bowler: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [m, s] = await Promise.all([api<MatchDetail>(`matches/${id}`), api<ScoreState>(`matches/${id}/score`)]);
      setMatch(m);
      setScore(s);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);
  // Changes from elsewhere (the organiser undoing a ball, an interruption) arrive live. A refetch that overlaps
  // this screen's own request is dropped: it may predate the ball just sent.
  const sends = useRef(0);
  const refresh = useCallback(async () => {
    const before = sends.current;
    try {
      const [m, s] = await Promise.all([api<MatchDetail>(`matches/${id}`), api<ScoreState>(`matches/${id}/score`)]);
      if (sends.current !== before) return;
      setMatch(m);
      setScore(s);
    } catch {
      // The next update or the next ball sent brings the screen up to date.
    }
  }, [id]);
  useLiveMatch(id, !!match && !['COMPLETED', 'CANCELLED', 'ABANDONED'].includes(match.status), () => void refresh());

  const live = score?.live ?? null;
  const opts = score?.scoring ?? null;
  const striker = live?.striker?.playerId ?? pick.striker;
  const nonStriker = live?.nonStriker?.playerId ?? pick.nonStriker;
  const bowler = live?.bowlerContinuing && live.bowler ? live.bowler.playerId : pick.bowler;
  const available = useMemo(() => (opts?.batting ?? []).filter((b) => b.status === 'YET_TO_BAT' || b.status === 'RETIRED_HURT'), [opts]);
  // Last man stands: a lone batter may bat without a partner when nobody is left to come in.
  const loneAllowed = !!opts?.rules.lastManStands && !live?.nonStriker && available.filter((b) => b.playerId !== striker).length === 0;
  const ready = !!striker && (!!nonStriker || loneAllowed) && !!bowler && striker !== nonStriker;

  function apply(s: ScoreState, message?: string, keepPicks?: { striker: string; nonStriker: string; bowler: string } | null) {
    setScore(s);
    setPick(keepPicks ?? { striker: '', nonStriker: '', bowler: '' });
    setExtra('NONE');
    setNoBallByes(false);
    setDialog(null);
    setNotice(message ?? null);
  }

  async function send(fn: () => Promise<ScoreState>, message?: string, keepPicks?: { striker: string; nonStriker: string; bowler: string } | null) {
    setBusy(true);
    setError(null);
    sends.current++;
    try {
      apply(await fn(), message, keepPicks);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'STALE_SCORE') {
        await load();
        setError('The score changed on another device. Check the screen and try again.');
      } else {
        setError(errorMessage(e));
      }
    } finally {
      sends.current++;
      setBusy(false);
    }
  }

  function deliver(runs: number, wicket?: DeliveryInput['wicket'], wicketRuns?: number) {
    if (!live || !ready) return;
    const r = wicketRuns ?? runs;
    const isExtraRuns = extra === 'WIDE' || extra === 'BYE' || extra === 'LEG_BYE' || (extra === 'NO_BALL' && noBallByes);
    const body: DeliveryInput = {
      clientEventId: crypto.randomUUID(),
      expectedSeq: live.lastSeq,
      strikerId: striker,
      nonStrikerId: nonStriker || null,
      bowlerId: bowler,
      runsBat: isExtraRuns ? 0 : r,
      extraType: extra,
      extraRuns: isExtraRuns ? r : 0,
      wicket: wicket ?? null,
    };
    setLastUsed({ striker, nonStriker, bowler });
    void send(() => api<ScoreState>(`matches/${id}/innings/${live.inningsId}/balls`, { method: 'POST', body }));
  }

  if (!score || !match) return error ? <Alert kind="error">{error}</Alert> : <p className="muted">Loading…</p>;
  const team = (side: 'A' | 'B') => match.teams[side === 'A' ? 0 : 1];

  if (!score.viewer?.canScore) {
    return (
      <div className="stack" style={{ maxWidth: 640 }}>
        <h1>Scoring</h1>
        {score.result ? <div className="result-banner">{score.result.summary}</div> : null}
        <Alert kind="info">
          {score.status === 'COMPLETED'
            ? 'The match is over.'
            : live
              ? `${team(live.battingSide).teamName} are batting: only their scorer can enter the score now.`
              : 'Scoring is not open for you right now.'}
        </Alert>
        {score.viewer?.canCorrect && score.status !== 'COMPLETED' && live && (
          <button className="btn btn-secondary" onClick={() => setDialog('undo')}>
            Undo the last ball
          </button>
        )}
        <Link href={`/matches/${id}`} className="btn btn-secondary">
          Back to the match
        </Link>
        {dialog === 'undo' && live && <UndoDialog onClose={() => setDialog(null)} onConfirm={(reason) => send(() => api(`matches/${id}/undo`, { method: 'POST', body: { expectedSeq: live.lastSeq, reason } }), 'Last ball undone.')} />}
      </div>
    );
  }

  const l = live!;
  const batting = team(l.battingSide);
  const thisOver = l.recentBalls.filter((b) => b.over === Math.floor(l.legalBalls / (opts?.rules.ballsPerOver ?? 6)) || (!b.isLegal && b.over === Math.floor(l.legalBalls / (opts?.rules.ballsPerOver ?? 6))));
  const name = (pid: string) => opts?.batting.find((b) => b.playerId === pid)?.name ?? opts?.bowlers.find((b) => b.playerId === pid)?.name ?? '';

  return (
    <div className="stack" style={{ maxWidth: 720, margin: '0 auto' }} data-testid="scoring">
      <div className="row spread">
        <Link href={`/matches/${id}`}>← {match.title}</Link>
        <span className="badge badge-live">Scoring: {batting.teamName}</span>
      </div>

      <section className="card stack">
        <div className="row spread" style={{ alignItems: 'flex-end' }}>
          <div>
            <div className="muted small">
              {batting.teamName} · {l.number === 1 ? '1st' : '2nd'} innings
            </div>
            <div className="big-score" data-testid="big-score">
              {l.runs}/{l.wickets}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="big-score" style={{ fontSize: '1.6rem' }}>{l.overs}</div>
            <div className="muted small">overs</div>
          </div>
        </div>
        <div className="score-meta">
          <span>
            RR <strong>{l.runRate.toFixed(2)}</strong>
          </span>
          {l.target !== null && (
            <span>
              Need <strong>{l.runsNeeded}</strong> off <strong>{l.ballsRemaining}</strong>
            </span>
          )}
          {l.striker && (
            <span>
              {l.striker.name}* <strong>{l.striker.runs}</strong> ({l.striker.balls})
            </span>
          )}
          {l.nonStriker && (
            <span>
              {l.nonStriker.name} <strong>{l.nonStriker.runs}</strong> ({l.nonStriker.balls})
            </span>
          )}
          {l.bowler && (
            <span>
              {l.bowler.name} {l.bowler.wickets}-{l.bowler.runs} ({l.bowler.overs})
            </span>
          )}
        </div>
        {thisOver.length > 0 && (
          <div className="row" style={{ gap: '0.4rem' }}>
            <span className="muted small">This over:</span>
            <div className="ball-chips">
              {thisOver.map((b) => (
                <BallChip key={b.id} b={b} />
              ))}
            </div>
          </div>
        )}
      </section>

      {notice && <Alert kind="ok">{notice}</Alert>}
      <ErrorText error={error} />
      {l.freeHitNext && <div className="free-hit">FREE HIT</div>}

      {/* Empty places: openers, incoming batter, new bowler */}
      {(!l.striker || (!l.nonStriker && !loneAllowed) || !l.bowlerContinuing) && opts && (
        <section className="card stack" data-testid="setup">
          <h2>{l.needs.openers ? 'Openers and bowler' : 'Before the next ball'}</h2>
          <div className="form-grid">
            {!l.striker && (
              <div className="field">
                <label htmlFor="pick-striker">{l.needs.openers ? 'Striker' : 'New batter (on strike)'}</label>
                <select id="pick-striker" value={pick.striker} onChange={(e) => setPick({ ...pick, striker: e.target.value })}>
                  <option value="">Choose</option>
                  {available
                    .filter((b) => b.playerId !== pick.nonStriker)
                    .map((b) => (
                      <option key={b.playerId} value={b.playerId}>
                        {b.name}
                        {b.status === 'RETIRED_HURT' ? ' (retired hurt)' : ''}
                      </option>
                    ))}
                </select>
              </div>
            )}
            {!l.nonStriker && !loneAllowed && (
              <div className="field">
                <label htmlFor="pick-non">{l.needs.openers ? 'Non-striker' : 'New batter (non-striker)'}</label>
                <select id="pick-non" value={pick.nonStriker} onChange={(e) => setPick({ ...pick, nonStriker: e.target.value })}>
                  <option value="">Choose</option>
                  {available
                    .filter((b) => b.playerId !== pick.striker)
                    .map((b) => (
                      <option key={b.playerId} value={b.playerId}>
                        {b.name}
                        {b.status === 'RETIRED_HURT' ? ' (retired hurt)' : ''}
                      </option>
                    ))}
                </select>
              </div>
            )}
            {!l.bowlerContinuing && (
              <div className="field">
                <label htmlFor="pick-bowler">{l.needs.openers ? 'Opening bowler' : 'Bowler for this over'}</label>
                <select id="pick-bowler" value={pick.bowler} onChange={(e) => setPick({ ...pick, bowler: e.target.value })}>
                  <option value="">Choose</option>
                  {opts.bowlers.map((b) => (
                    <option key={b.playerId} value={b.playerId} disabled={!b.canBowl}>
                      {b.name} · {b.overs} ov, {b.wickets}-{b.runs}
                      {b.reason ? ` (${b.reason.toLowerCase()})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          {loneAllowed && <p className="small muted" style={{ margin: 0 }}>Last man stands: {name(striker)} bats alone.</p>}
        </section>
      )}

      <section className="card stack">
        <div className="extras-bar" role="group" aria-label="Ball type">
          {EXTRAS.map(([k, label]) => (
            // Disabled while a ball is saving: its completion resets the ball type, which would lose a choice made meanwhile.
            <button key={k} type="button" className={extra === k ? 'on' : ''} disabled={busy} onClick={() => (setExtra(k), setNoBallByes(false))} aria-pressed={extra === k}>
              {label}
            </button>
          ))}
        </div>
        {extra === 'NO_BALL' && (
          <label className="checkbox small">
            <input type="checkbox" checked={noBallByes} onChange={(e) => setNoBallByes(e.target.checked)} /> Runs were byes (not off the bat)
          </label>
        )}
        <p className="muted small" style={{ margin: 0 }}>
          {extra === 'NONE' && 'Runs off the bat.'}
          {extra === 'WIDE' && `Wide: ${opts?.rules.wideRuns ?? 1} penalty run added automatically. Tap the runs they ran (0 if none).`}
          {extra === 'NO_BALL' && `No-ball: ${opts?.rules.noBallRuns ?? 1} penalty run added automatically. Tap the runs ${noBallByes ? 'run as byes' : 'off the bat'}.`}
          {(extra === 'BYE' || extra === 'LEG_BYE') && `${extra === 'BYE' ? 'Byes' : 'Leg-byes'}: tap the runs they ran.`}
        </p>
        <div className="keypad" aria-label="Runs">
          {[0, 1, 2, 3, 4, 5, 6].map((r) => (
            <button
              key={r}
              type="button"
              className={r === 4 ? 'four' : r === 6 ? 'six' : ''}
              disabled={busy || !ready || ((extra === 'BYE' || extra === 'LEG_BYE') && r === 0)}
              onClick={() => deliver(r)}
              aria-label={`${r} run${r === 1 ? '' : 's'}`}
            >
              {r}
            </button>
          ))}
          <button type="button" className="wicket" disabled={busy || !ready} onClick={() => setDialog('wicket')}>
            Out
          </button>
        </div>
        {!ready && <p className="small muted" style={{ margin: 0 }}>Choose the batters and the bowler above to start scoring.</p>}
      </section>

      <section className="row">
        <button className="btn btn-secondary btn-small" disabled={busy || l.lastSeq === 0} onClick={() => setDialog('undo')}>
          Undo last ball
        </button>
        <button className="btn btn-secondary btn-small" disabled={busy || (!l.striker && !l.nonStriker)} onClick={() => setDialog('retire')}>
          Retire a batter
        </button>
        {score.viewer.canControl && (
          <button className="btn btn-secondary btn-small" disabled={busy || l.lastSeq === 0} onClick={() => setDialog('close')}>
            Close innings
          </button>
        )}
      </section>

      {l.recentBalls.some((b) => b.strikerId && b.bowlerId) && (
        <section className="card stack">
          <h3>Correct a ball</h3>
          <p className="muted small" style={{ margin: 0 }}>
            Tap a ball of this innings to correct its runs, extras or dismissal type. The original stays in the record.
          </p>
          <div className="ball-chips">
            {l.recentBalls
              .filter((b) => b.bowlerId)
              .map((b) => (
                <button key={b.id} type="button" onClick={() => setDialog({ correct: b })} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }} aria-label={`Correct ball ${b.over}.${b.ballInOver} (${b.label})`}>
                  <BallChip b={b} />
                </button>
              ))}
          </div>
        </section>
      )}

      {dialog === 'wicket' && opts && (
        <WicketDialog
          kinds={wicketKinds(extra, l.freeHitNext)}
          striker={{ id: striker, name: name(striker) }}
          nonStriker={nonStriker ? { id: nonStriker, name: name(nonStriker) } : null}
          bowlerId={bowler}
          fielders={opts.fielders}
          extra={extra}
          onClose={() => setDialog(null)}
          onConfirm={(w, runs) => deliver(runs, w, runs)}
        />
      )}
      {dialog === 'retire' && (
        <RetireDialog
          batters={[l.striker, l.nonStriker].filter((b): b is NonNullable<typeof b> => !!b)}
          onClose={() => setDialog(null)}
          onConfirm={(playerId, kind) =>
            send(() => api(`matches/${id}/innings/${l.inningsId}/retirements`, { method: 'POST', body: { clientEventId: crypto.randomUUID(), expectedSeq: l.lastSeq, playerId, kind } }), 'Retirement recorded.')
          }
        />
      )}
      {dialog === 'undo' && (
        <UndoDialog onClose={() => setDialog(null)} onConfirm={(reason) => send(() => api(`matches/${id}/undo`, { method: 'POST', body: { expectedSeq: l.lastSeq, reason } }), 'Last ball undone.', lastUsed)} />
      )}
      {dialog === 'close' && (
        <ReasonOnly
          title="Close this innings"
          hint={l.number === 1 ? 'The other team will chase this score.' : 'The match will end with no result.'}
          confirm="Close innings"
          onClose={() => setDialog(null)}
          onConfirm={(reason) => send(() => api(`matches/${id}/innings-transition`, { method: 'POST', body: { reason } }), 'Innings closed.')}
        />
      )}
      {dialog && typeof dialog === 'object' && 'correct' in dialog && (
        <CorrectDialog
          ball={dialog.correct}
          fielders={opts?.fielders ?? []}
          onClose={() => setDialog(null)}
          onConfirm={(body) => send(() => api(`matches/${id}/balls/${dialog.correct.id}/corrections`, { method: 'POST', body }), 'Ball corrected. The original is kept in the record.')}
        />
      )}
    </div>
  );
}

function WicketDialog({
  kinds,
  striker,
  nonStriker,
  bowlerId,
  fielders,
  extra,
  onClose,
  onConfirm,
}: {
  kinds: WicketKind[];
  striker: { id: string; name: string };
  nonStriker: { id: string; name: string } | null;
  bowlerId: string;
  fielders: Array<{ playerId: string; name: string; substitute: boolean }>;
  extra: ExtraType;
  onClose: () => void;
  onConfirm: (w: NonNullable<DeliveryInput['wicket']>, runs: number) => void;
}) {
  const [kind, setKind] = useState<WicketKind>(kinds[0]);
  const [out, setOut] = useState(striker.id);
  const [fielder, setFielder] = useState('');
  const [runs, setRuns] = useState(0);
  const strikerOnly = STRIKER_ONLY.includes(kind);
  const needsFielder = kind === 'CAUGHT';
  const canHaveFielder = ['CAUGHT', 'RUN_OUT', 'STUMPED'].includes(kind);
  const canRun = kind === 'RUN_OUT' || kind === 'OBSTRUCTING_THE_FIELD';
  return (
    <Dialog title="Wicket" onClose={onClose}>
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          onConfirm({ kind, dismissedPlayerId: strikerOnly ? striker.id : out, fielderId: canHaveFielder && fielder ? fielder : null }, canRun ? runs : extra === 'WIDE' ? 0 : 0);
        }}
      >
        <div className="field">
          <label htmlFor="w-kind">How out</label>
          <select id="w-kind" value={kind} onChange={(e) => setKind(e.target.value as WicketKind)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {WICKET_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
        {!strikerOnly && nonStriker && (
          <div className="field">
            <label htmlFor="w-out">Who is out</label>
            <select id="w-out" value={out} onChange={(e) => setOut(e.target.value)}>
              <option value={striker.id}>{striker.name} (striker)</option>
              <option value={nonStriker.id}>{nonStriker.name} (non-striker)</option>
            </select>
          </div>
        )}
        {canHaveFielder && (
          <div className="field">
            <label htmlFor="w-fielder">{kind === 'CAUGHT' ? 'Caught by' : kind === 'STUMPED' ? 'Wicket-keeper' : 'Fielder'}</label>
            <select id="w-fielder" value={fielder} onChange={(e) => setFielder(e.target.value)} required={needsFielder}>
              <option value="">{needsFielder ? 'Choose' : 'Not recorded'}</option>
              {fielders.map((f) => (
                <option key={f.playerId} value={f.playerId}>
                  {f.name}
                  {f.playerId === bowlerId ? ' (bowler: caught and bowled)' : f.substitute ? ' (substitute)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}
        {canRun && (
          <div className="field">
            <label htmlFor="w-runs">Runs completed before the run-out</label>
            <select id="w-runs" value={runs} onChange={(e) => setRuns(Number(e.target.value))}>
              {[0, 1, 2, 3].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </div>
        )}
        <div className="row">
          <button className="btn btn-danger">Record wicket</button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function RetireDialog({ batters, onClose, onConfirm }: { batters: Array<{ playerId: string; name: string }>; onClose: () => void; onConfirm: (playerId: string, kind: 'RETIRED_HURT' | 'RETIRED_OUT') => void }) {
  const [playerId, setPlayerId] = useState(batters[0]?.playerId ?? '');
  const [kind, setKind] = useState<'RETIRED_HURT' | 'RETIRED_OUT'>('RETIRED_HURT');
  return (
    <Dialog title="Retire a batter" onClose={onClose}>
      <div className="field">
        <label htmlFor="r-who">Batter</label>
        <select id="r-who" value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
          {batters.map((b) => (
            <option key={b.playerId} value={b.playerId}>
              {b.name}
            </option>
          ))}
        </select>
      </div>
      <div className="segmented" role="group" aria-label="Retirement">
        <button type="button" className={kind === 'RETIRED_HURT' ? 'on' : ''} onClick={() => setKind('RETIRED_HURT')}>
          Retired hurt (can return)
        </button>
        <button type="button" className={kind === 'RETIRED_OUT' ? 'on' : ''} onClick={() => setKind('RETIRED_OUT')}>
          Retired out
        </button>
      </div>
      <div className="row">
        <button className="btn" onClick={() => onConfirm(playerId, kind)}>
          Confirm
        </button>
        <button className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

function UndoDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: (reason?: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <Dialog title="Undo the last ball?" onClose={onClose}>
      <p className="small muted" style={{ margin: 0 }}>
        The ball stays in the record as undone.
      </p>
      <div className="field">
        <label htmlFor="undo-reason">Reason (optional)</label>
        <input id="undo-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </div>
      <div className="row">
        <button className="btn btn-danger" onClick={() => onConfirm(reason.trim() || undefined)}>
          Undo ball
        </button>
        <button className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

function ReasonOnly({ title, hint, confirm, onClose, onConfirm }: { title: string; hint: string; confirm: string; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="small muted" style={{ margin: 0 }}>
        {hint}
      </p>
      <div className="field">
        <label htmlFor="ro-reason">Reason</label>
        <input id="ro-reason" value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={500} />
      </div>
      <div className="row">
        <button className="btn btn-danger" disabled={reason.trim().length < 3} onClick={() => onConfirm(reason.trim())}>
          {confirm}
        </button>
        <button className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

/** Correct runs / extras / dismissal type of a ball. Legality and who was out cannot change (undo instead). */
function CorrectDialog({ ball, fielders, onClose, onConfirm }: { ball: BallView; fielders: Array<{ playerId: string; name: string }>; onClose: () => void; onConfirm: (body: Record<string, unknown>) => void }) {
  const legal = ball.isLegal;
  const [extraType, setExtraType] = useState<ExtraType>(legal ? 'NONE' : ball.label.startsWith('Wd') ? 'WIDE' : 'NO_BALL');
  const [runs, setRuns] = useState(0);
  const [fielder, setFielder] = useState('');
  const [reason, setReason] = useState('');
  const options: Array<[ExtraType, string]> = legal
    ? [
        ['NONE', 'Off the bat'],
        ['BYE', 'Byes'],
        ['LEG_BYE', 'Leg-byes'],
      ]
    : [
        ['WIDE', 'Wide'],
        ['NO_BALL', 'No-ball (off the bat)'],
      ];
  const isExtra = extraType === 'BYE' || extraType === 'LEG_BYE' || extraType === 'WIDE';
  return (
    <Dialog title={`Correct ball ${ball.over}.${ball.ballInOver} (${ball.label})`} onClose={onClose}>
      <div className="field">
        <label htmlFor="c-type">Runs were</label>
        <select id="c-type" value={extraType} onChange={(e) => setExtraType(e.target.value as ExtraType)}>
          {options.map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="c-runs">Runs</label>
        <select id="c-runs" value={runs} onChange={(e) => setRuns(Number(e.target.value))}>
          {[0, 1, 2, 3, 4, 5, 6].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </div>
      {ball.isWicket && (
        <div className="field">
          <label htmlFor="c-fielder">Fielder (catch / run-out / stumping)</label>
          <select id="c-fielder" value={fielder} onChange={(e) => setFielder(e.target.value)}>
            <option value="">Keep as recorded</option>
            {fielders.map((f) => (
              <option key={f.playerId} value={f.playerId}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor="c-reason">Reason *</label>
        <input id="c-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. It was a leg-bye, not off the bat" maxLength={500} />
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        To change who batted or bowled, whether the ball was legal, or who was out, undo the balls instead.
      </p>
      <div className="row">
        <button
          className="btn"
          disabled={reason.trim().length < 3}
          onClick={() =>
            onConfirm({ reason: reason.trim(), extraType, runsBat: isExtra ? 0 : runs, extraRuns: isExtra ? runs : 0, ...(fielder ? { fielderId: fielder } : {}) })
          }
        >
          Save correction
        </button>
        <button className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}
