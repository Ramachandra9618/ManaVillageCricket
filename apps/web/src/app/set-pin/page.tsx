'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useState } from 'react';
import { ErrorText } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
}

/** Create a login PIN after signing up with an OTP, or choose a new one after "Forgot PIN". */
function SetPinInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { reload } = useAuth();
  const reset = params.get('reset') === '1';
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (pin !== confirm) return setError('The two PINs do not match');
    setBusy(true);
    setError(null);
    try {
      await api('auth/pin', { method: 'POST', body: { pin } });
      await reload();
      router.replace(safeNext(params.get('next')));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 4);
  return (
    <div className="narrow stack" style={{ margin: '0 auto' }}>
      <h1>{reset ? 'Choose a new PIN' : 'Create your login PIN'}</h1>
      <form onSubmit={save} className="card">
        <p className="muted" style={{ marginTop: 0 }}>
          {reset
            ? 'Your new PIN replaces the old one, and your other devices are logged out.'
            : 'From now on you log in with your mobile number and this PIN. No code by SMS needed.'}{' '}
          Avoid easy PINs like 1111 or 1234.
        </p>
        <div className="field">
          <label htmlFor="new-pin">New 4-digit PIN</label>
          <input id="new-pin" className="otp-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={pin} onChange={(e) => setPin(digits(e.target.value))} required />
        </div>
        <div className="field" style={{ marginTop: '0.75rem' }}>
          <label htmlFor="confirm-pin">Confirm PIN</label>
          <input id="confirm-pin" className="otp-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={confirm} onChange={(e) => setConfirm(digits(e.target.value))} required />
        </div>
        <ErrorText error={error} />
        <button className="btn btn-block" disabled={busy || pin.length !== 4 || confirm.length !== 4} style={{ marginTop: '0.75rem' }}>
          {busy ? 'Saving…' : 'Save PIN'}
        </button>
      </form>
    </div>
  );
}

export default function SetPinPage() {
  return (
    <Suspense>
      <SetPinInner />
    </Suspense>
  );
}
