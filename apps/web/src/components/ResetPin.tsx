'use client';

import { useState } from 'react';
import { Dialog, ErrorText, fmtDate } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

interface IssuedResetCode {
  code: string;
  expiresAt: string;
  displayName: string;
}

/**
 * "Reset PIN" for someone who forgot theirs: the server issues a one-time code (24 hours) that the admin tells the
 * person in person or by phone. The person enters it on the login page under "Forgot PIN?".
 */
export function ResetPinButton({ path, name }: { path: string; name: string }) {
  const [issued, setIssued] = useState<IssuedResetCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function issue() {
    setBusy(true);
    setError(null);
    try {
      setIssued(await api<IssuedResetCode>(path, { method: 'POST' }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className="btn btn-secondary btn-small" disabled={busy} onClick={issue} aria-label={`Reset PIN for ${name}`}>
        Reset PIN
      </button>
      {error && (
        <Dialog title="Could not reset the PIN" onClose={() => setError(null)}>
          <ErrorText error={error} />
        </Dialog>
      )}
      {issued && (
        <Dialog title={`PIN reset code for ${issued.displayName}`} onClose={() => setIssued(null)}>
          <p style={{ margin: 0 }}>Tell {issued.displayName} this code, in person or by phone:</p>
          <p className="reset-code" data-testid="reset-code">
            {issued.code}
          </p>
          <ul className="small muted" style={{ margin: 0, paddingLeft: '1.1rem' }}>
            <li>
              They open the login page, tap <strong>Forgot PIN?</strong>, and enter their mobile number, this code and a new PIN.
            </li>
            <li>It works once and expires {fmtDate(issued.expiresAt)}. A new code replaces this one.</li>
            <li>Only give it to the person themselves. It lets them into the account.</li>
          </ul>
          <button className="btn" onClick={() => setIssued(null)}>
            Done
          </button>
        </Dialog>
      )}
    </>
  );
}
