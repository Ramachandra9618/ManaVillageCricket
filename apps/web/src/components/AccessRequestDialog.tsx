'use client';

import type { AccessRequestType } from '@mvc/shared-types';
import { useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { Alert, Dialog, ErrorText } from './ui';

const COPY: Record<AccessRequestType, { title: string; hint: string; submit: string }> = {
  ADMIN_ACCESS: {
    title: 'Request admin access',
    hint: 'Explain your role in the village cricket community. The village admins will review your request.',
    submit: 'Send request',
  },
  OWNERSHIP_DISPUTE: {
    title: 'Report an ownership issue',
    hint: 'Tell us why the current owner should not manage this village. A Platform Admin will review this privately.',
    submit: 'Submit report',
  },
};

export function AccessRequestDialog({ villageId, type, onClose, onDone }: { villageId: string; type: AccessRequestType; onClose: () => void; onDone?: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const copy = COPY[type];

  return (
    <Dialog title={copy.title} onClose={onClose}>
      {done ? (
        <>
          <Alert kind="ok">Submitted. You&apos;ll see the status on the village page.</Alert>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </>
      ) : (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await api(`villages/${villageId}/admin-access-request`, { method: 'POST', body: { type, reason } });
              setDone(true);
              onDone?.();
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <div>
            <label htmlFor="reason">Reason</label>
            <textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} maxLength={1000} required />
            <div className="hint">{copy.hint}</div>
          </div>
          <ErrorText error={error} />
          <div className="row">
            <button className="btn" disabled={busy || reason.trim().length < 10}>
              {copy.submit}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
