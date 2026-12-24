'use client';

import type { BattingStyle, BowlingStyle, PlayerDetail, PlayerDuplicateCandidate, PlayerRole } from '@mvc/shared-types';
import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { BATTING_LABEL, BOWLING_LABEL, PlayerAvatar, ROLE_LABEL } from '@/components/identity';
import { Alert, ErrorText } from '@/components/ui';
import { api, ApiError, errorMessage } from '@/lib/api';

const REASON_LABEL: Record<PlayerDuplicateCandidate['reasons'][number], string> = {
  SAME_NAME: 'Same name',
  PHONETIC_MATCH: 'Sounds the same',
  SIMILAR_NAME: 'Similar name',
  SAME_DATE_OF_BIRTH: 'Same date of birth',
};

interface Values {
  displayName: string;
  primaryRole: PlayerRole;
  battingStyle: BattingStyle | '';
  bowlingStyle: BowlingStyle | '';
  jerseyNumber: string;
  dateOfBirth: string;
}

const fromPlayer = (p?: PlayerDetail, name = ''): Values => ({
  displayName: p?.displayName ?? name,
  primaryRole: p?.primaryRole ?? 'BATTER',
  battingStyle: p?.battingStyle ?? '',
  bowlingStyle: p?.bowlingStyle ?? '',
  jerseyNumber: p?.jerseyNumber?.toString() ?? '',
  dateOfBirth: p?.dateOfBirth ?? '',
});

/**
 * Add a player to a village (another player, or yourself with `self`), or edit one (`player`).
 * When similar players already exist, shows them and asks for explicit confirmation.
 */
export function PlayerForm({
  villageId,
  player,
  self = false,
  defaultName,
  canSeePrivate = true,
  onSaved,
  onCancel,
}: {
  villageId: string;
  player?: PlayerDetail;
  self?: boolean;
  defaultName?: string;
  canSeePrivate?: boolean;
  onSaved: (p: PlayerDetail) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<Values>(() => fromPlayer(player, defaultName));
  const [candidates, setCandidates] = useState<PlayerDuplicateCandidate[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [existingId, setExistingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Values) => (e: { target: { value: string } }) => {
    setValues({ ...values, [k]: e.target.value });
    if (k === 'displayName' || k === 'dateOfBirth') {
      setCandidates(null);
      setConfirmed(false);
    }
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      displayName: values.displayName.trim(),
      primaryRole: values.primaryRole,
      battingStyle: values.battingStyle || null,
      bowlingStyle: values.bowlingStyle || null,
      jerseyNumber: values.jerseyNumber === '' ? null : Number(values.jerseyNumber),
      ...(canSeePrivate ? { dateOfBirth: values.dateOfBirth || null } : {}),
    };
    try {
      const saved = player
        ? await api<PlayerDetail>(`players/${player.id}`, { method: 'PATCH', body })
        : await api<PlayerDetail>(`villages/${villageId}/players`, { method: 'POST', body: { ...body, self, confirmNotDuplicate: candidates !== null && confirmed } });
      onSaved(saved);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PLAYER_POSSIBLE_DUPLICATE') {
        setCandidates((err.details as { candidates: PlayerDuplicateCandidate[] }).candidates);
        setConfirmed(false);
      } else if (err instanceof ApiError && err.code === 'PLAYER_EXISTS') {
        setExistingId((err.details as { existingPlayerId?: string } | undefined)?.existingPlayerId ?? null);
        setError(err.message);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="p-name">Player name *</label>
          <input id="p-name" value={values.displayName} onChange={set('displayName')} required minLength={2} maxLength={100} autoFocus={!self} />
        </div>
        <div className="field">
          <label htmlFor="p-role">Playing role</label>
          <select id="p-role" value={values.primaryRole} onChange={set('primaryRole')}>
            {Object.entries(ROLE_LABEL).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="p-bat">Batting</label>
          <select id="p-bat" value={values.battingStyle} onChange={set('battingStyle')}>
            <option value="">Not set</option>
            {Object.entries(BATTING_LABEL).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="p-bowl">Bowling</label>
          <select id="p-bowl" value={values.bowlingStyle} onChange={set('bowlingStyle')}>
            <option value="">Doesn&apos;t bowl</option>
            {Object.entries(BOWLING_LABEL).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="p-jersey">Jersey number</label>
          <input id="p-jersey" type="number" min={0} max={999} inputMode="numeric" value={values.jerseyNumber} onChange={set('jerseyNumber')} />
        </div>
        {canSeePrivate && (
          <div className="field">
            <label htmlFor="p-dob">Date of birth</label>
            <input id="p-dob" type="date" max={new Date().toISOString().slice(0, 10)} value={values.dateOfBirth} onChange={set('dateOfBirth')} />
            <div className="hint">Optional and private: only village admins and the player see it. It helps tell players with the same name apart.</div>
          </div>
        )}
      </div>

      {candidates && (
        <div className="stack" data-testid="possible-duplicate-players" style={{ marginBottom: '1rem' }}>
          <Alert kind="warn">
            <strong>Is this player already on the list?</strong> We found players with similar names in this village. Please check before adding a new profile.
          </Alert>
          <ul className="list card">
            {candidates.map((c) => (
              <li key={c.player.id} className="row spread">
                <div className="player-tile">
                  <PlayerAvatar name={c.player.displayName} id={c.player.id} size="sm" />
                  <div>
                    <div className="name">{c.player.displayName}</div>
                    <div className="chips">
                      <span className="chip">{ROLE_LABEL[c.player.primaryRole]}</span>
                      {c.player.isLinked && <span className="chip">Has an account</span>}
                      {c.reasons.map((r) => (
                        <span key={r} className="chip">
                          {REASON_LABEL[r]}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <Link className="btn btn-secondary btn-small" href={`/players/${c.player.id}`} target="_blank">
                  View
                </Link>
              </li>
            ))}
          </ul>
          <label className="checkbox">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            None of these is the same person. Add a new player.
          </label>
        </div>
      )}

      <ErrorText error={error} />
      {existingId && (
        <p className="small">
          <Link href={`/players/${existingId}`}>Open your existing player profile</Link>
        </p>
      )}
      <div className="row" style={{ marginTop: '0.75rem' }}>
        <button className="btn" disabled={busy || (candidates !== null && !confirmed)}>
          {busy ? 'Saving…' : player ? 'Save changes' : candidates ? 'Add anyway' : self ? 'Register me as a player' : 'Add player'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
