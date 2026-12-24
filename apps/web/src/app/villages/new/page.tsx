'use client';

import type { AccessRequestType, DuplicateCandidate, ExactDuplicateDetails, ExistingVillage, PossibleDuplicateDetails, RegisterVillageResponse } from '@mvc/shared-types';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { AccessRequestDialog } from '@/components/AccessRequestDialog';
import { Alert, ErrorText } from '@/components/ui';
import { emptyVillageForm, toVillagePayload, VillageFields, VillageFormValues } from '@/components/VillageFields';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const REASON_LABEL: Record<string, string> = {
  SAME_MANDAL: 'Same mandal',
  NEARBY_GPS: 'Nearby location',
  SIMILAR_NAME: 'Similar name',
  PHONETIC_MATCH: 'Sounds the same',
};

export default function RegisterVillage() {
  const router = useRouter();
  const { me } = useAuth();
  const [values, setValues] = useState<VillageFormValues>(emptyVillageForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<ExistingVillage | null>(null);
  const [candidates, setCandidates] = useState<DuplicateCandidate[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<RegisterVillageResponse>('villages', {
        method: 'POST',
        body: { ...toVillagePayload(values), confirmNotDuplicate: candidates !== null && confirmed },
      });
      router.push(`/villages/${res.village.id}?registered=${res.outcome}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'VILLAGE_EXACT_DUPLICATE') {
        setExisting((err.details as ExactDuplicateDetails).existingVillage);
        setCandidates(null);
      } else if (err instanceof ApiError && err.code === 'VILLAGE_POSSIBLE_DUPLICATE') {
        setCandidates((err.details as PossibleDuplicateDetails).candidates);
        setExisting(null);
        setConfirmed(false);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  const resetChecks = (v: VillageFormValues) => {
    setValues(v);
    setExisting(null);
    setCandidates(null);
    setConfirmed(false);
  };

  if (existing) return <ExistingVillagePanel village={existing} onBack={() => setExisting(null)} />;

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <h1>Register your village</h1>
      <p className="muted">
        Each real village is registered once. If your village already exists, you can join it instead. You&apos;ll become the admin of a village you
        register.
      </p>
      {me && !me.user.profileComplete && (
        <Alert kind="warn">
          Add your name in <Link href="/profile">your profile</Link> first.
        </Alert>
      )}
      <form className="card" onSubmit={submit}>
        <VillageFields values={values} onChange={resetChecks} />

        {candidates && (
          <div className="stack" data-testid="possible-duplicates" style={{ marginBottom: '1rem' }}>
            <Alert kind="warn">
              <strong>Is your village already registered?</strong> We found villages with similar names nearby. Please check them before continuing.
            </Alert>
            <ul className="list card">
              {candidates.map((c) => (
                <li key={c.village.id} className="row spread">
                  <div>
                    <strong>{c.village.name}</strong>
                    <div className="muted small">
                      {c.village.mandal} mandal, {c.village.district}, {c.village.stateName}
                      {c.distanceKm !== null && ` · ${c.distanceKm.toFixed(1)} km away`}
                    </div>
                    <div className="row" style={{ gap: '0.3rem', marginTop: '0.25rem' }}>
                      {c.reasons.map((r) => (
                        <span key={r} className="badge">
                          {REASON_LABEL[r] ?? r}
                        </span>
                      ))}
                    </div>
                  </div>
                  <Link className="btn btn-secondary btn-small" href={`/villages/${c.village.id}`} target="_blank">
                    This is my village
                  </Link>
                </li>
              ))}
            </ul>
            <label className="checkbox">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              None of these is my village. Submit it for verification by the platform team.
            </label>
          </div>
        )}

        <ErrorText error={error} />
        <button className="btn" disabled={busy || (candidates !== null && !confirmed)} style={{ marginTop: '0.75rem' }}>
          {busy ? 'Checking…' : candidates ? 'Submit for verification' : 'Register village'}
        </button>
      </form>
    </div>
  );
}

function ExistingVillagePanel({ village, onBack }: { village: ExistingVillage; onBack: () => void }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<AccessRequestType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="stack" style={{ maxWidth: 640 }} data-testid="existing-village">
      <h1>This village is already registered</h1>
      <Alert kind="info">To keep one identity per village, a second registration isn&apos;t allowed. You can join the existing village instead.</Alert>
      <div className="card">
        <h2>{village.name}</h2>
        <dl className="kv">
          <dt>State</dt>
          <dd>{village.stateName}</dd>
          <dt>District</dt>
          <dd>{village.district}</dd>
          <dt>Mandal</dt>
          <dd>{village.mandal}</dd>
          {village.gramPanchayat && (
            <>
              <dt>Gram Panchayat</dt>
              <dd>{village.gramPanchayat}</dd>
            </>
          )}
          <dt>Village admin</dt>
          <dd>{village.ownerDisplayName ?? '—'}</dd>
          <dt>Members</dt>
          <dd>{village.memberCount}</dd>
        </dl>
        {village.description && <p style={{ marginTop: '0.75rem' }}>{village.description}</p>}
      </div>
      <ErrorText error={error} />
      <div className="row">
        <button
          className="btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await api(`villages/${village.id}/join`, { method: 'POST', body: {} });
              router.push(`/villages/${village.id}`);
            } catch (e) {
              setError(errorMessage(e));
              setBusy(false);
            }
          }}
        >
          Request membership
        </button>
        <button className="btn btn-secondary" onClick={() => setDialog('ADMIN_ACCESS')}>
          Request admin access
        </button>
        <button className="btn btn-secondary" onClick={() => setDialog('OWNERSHIP_DISPUTE')}>
          Report ownership issue
        </button>
      </div>
      <div className="row">
        <Link href={`/villages/${village.id}`}>View village page</Link>
        <button className="btn btn-secondary btn-small" onClick={onBack}>
          Back to the form
        </button>
      </div>
      {dialog && <AccessRequestDialog villageId={village.id} type={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}
