'use client';

import type { Paged, TeamDetail, TeamSummary, VillageDetail } from '@mvc/shared-types';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { IconPlus, IconShield } from '@/components/icons';
import { TeamCrest } from '@/components/identity';
import { Dialog, ErrorText } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export function VillageTeams({ village }: { village: VillageDetail }) {
  const [teams, setTeams] = useState<TeamSummary[] | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isMember = village.viewer?.membershipStatus === 'APPROVED';
  const canCreate = isMember && village.status === 'ACTIVE';

  const load = useCallback(async () => {
    try {
      const page = await api<Paged<TeamSummary>>(`villages/${village.id}/teams`, { query: { status: showInactive ? 'ALL' : 'ACTIVE', limit: 50 } });
      setTeams(page.items);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [village.id, showInactive]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="stack">
      <div className="section-head">
        <div>
          <h2>Teams</h2>
          <p className="muted small" style={{ margin: 0 }}>
            A village can have many teams. Squads are picked from the village player list.
          </p>
        </div>
        <div className="row">
          <label className="checkbox small" style={{ margin: 0 }}>
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive
          </label>
          {canCreate && (
            <button className="btn" onClick={() => setCreating(true)}>
              <IconPlus /> Create team
            </button>
          )}
        </div>
      </div>
      <ErrorText error={error} />
      {teams === null ? (
        <p className="muted">Loading…</p>
      ) : teams.length === 0 ? (
        <div className="card empty">
          <IconShield />
          <p style={{ margin: 0 }}>No teams yet.</p>
          {canCreate ? <p className="small">Create the first team. You&apos;ll be its owner and can pick its players.</p> : !isMember && <p className="small">Members of the village can create teams.</p>}
        </div>
      ) : (
        <div className="grid" data-testid="village-teams">
          {teams.map((t) => (
            <Link key={t.id} href={`/teams/${t.id}`} className="card card-link">
              <div className="card-title">
                <TeamCrest name={t.name} id={t.id} />
                <div>
                  <h3>{t.name}</h3>
                  <div className="muted small">Owner: {t.owner.displayName}</div>
                </div>
              </div>
              <div className="chips" style={{ marginTop: '0.7rem' }}>
                <span className="chip">{t.playerCount === 1 ? '1 player' : `${t.playerCount} players`}</span>
                {t.captain && <span className="chip">Captain: {t.captain.displayName}</span>}
                {t.status === 'INACTIVE' && <span className="badge">Inactive</span>}
              </div>
            </Link>
          ))}
        </div>
      )}
      {creating && <CreateTeamDialog villageId={village.id} onClose={() => setCreating(false)} />}
    </div>
  );
}

function CreateTeamDialog({ villageId, onClose }: { villageId: string; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const team = await api<TeamDetail>(`villages/${villageId}/teams`, { method: 'POST', body: { name: name.trim(), description: description.trim() || null } });
      router.push(`/teams/${team.id}?created=1`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Dialog title="Create a team" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="t-name">Team name *</label>
          <input id="t-name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} placeholder="e.g. Rampur Warriors" autoFocus />
        </div>
        <div className="field">
          <label htmlFor="t-desc">About the team</label>
          <textarea id="t-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
        </div>
        <ErrorText error={error} />
        <div className="row" style={{ marginTop: '0.75rem' }}>
          <button className="btn" disabled={busy}>
            {busy ? 'Creating…' : 'Create team'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
