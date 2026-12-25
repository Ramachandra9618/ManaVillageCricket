'use client';

import type { SendOtpResponse, SessionDto, UserDto } from '@mvc/shared-types';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useCallback, useEffect, useState } from 'react';
import { Alert, ErrorText, fmtDate } from '@/components/ui';
import { ProfilePhotoPicker } from '@/components/ProfilePhoto';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

function ProfileInner() {
  const { me, reload } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const welcome = params.get('welcome') === '1';
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sessions, setSessions] = useState<SessionDto[]>([]);
  // Changing the number needs an OTP to the new number, so it is offered only when the server sends SMS.
  const [smsVerification, setSmsVerification] = useState(false);
  useEffect(() => {
    api<{ phoneVerification: 'none' | 'sms' }>('auth/options')
      .then((o) => setSmsVerification(o.phoneVerification === 'sms'))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (me) {
      setFullName(me.user.fullName ?? '');
      setEmail(me.user.email ?? '');
    }
  }, [me]);

  const loadSessions = useCallback(async () => setSessions(await api<SessionDto[]>('users/me/sessions')), []);
  useEffect(() => {
    if (me) void loadSessions().catch(() => undefined);
  }, [me, loadSessions]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api<UserDto>('users/me', { method: 'PATCH', body: { fullName: fullName.trim(), email: email.trim() || null } });
      await reload();
      setSaved(true);
      const next = params.get('next');
      if (welcome) router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!me) return <p className="muted">Loading…</p>;

  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <h1>{welcome ? 'Welcome! Tell us your name' : 'Your profile'}</h1>
      {welcome && <Alert kind="info">Your name is shown to village admins and members. Your phone number is never shown to other users.</Alert>}
      <form className="card" onSubmit={save}>
        <div className="field">
          <label htmlFor="fullName">Full name</label>
          <input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={2} maxLength={100} autoComplete="name" />
        </div>
        <div className="field">
          <label htmlFor="email">
            Email <span className="hint">(optional)</span>
          </label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </div>
        <dl className="kv small" style={{ marginBottom: '0.9rem' }}>
          <dt>Mobile</dt>
          <dd>{me.user.phone}</dd>
          <dt>Member since</dt>
          <dd>{fmtDate(me.user.createdAt)}</dd>
        </dl>
        <ErrorText error={error} />
        {saved && <Alert kind="ok">Profile saved.</Alert>}
        <button className="btn" disabled={busy} style={{ marginTop: '0.75rem' }}>
          {busy ? 'Saving…' : welcome ? 'Save and continue' : 'Save profile'}
        </button>
      </form>

      {!welcome && (
        <>
          <section className="card stack">
            <h2>
              Profile photo <span className="hint">(optional)</span>
            </h2>
            <ProfilePhotoPicker compact />
          </section>
          <ChangePin onChanged={async () => (await reload(), await loadSessions())} />
          {smsVerification && <ChangePhone onChanged={reload} />}
          <section className="card">
            <h2>Logged-in devices</h2>
            <ul className="list">
              {sessions.map((s) => (
                <li key={s.id} className="row spread">
                  <div>
                    <strong>{s.deviceName ?? 'Unknown device'}</strong> {s.current && <span className="badge badge-ok">This device</span>}
                    <div className="muted small">Last active {fmtDate(s.lastUsedAt)}</div>
                  </div>
                  {!s.current && (
                    <button
                      className="btn btn-secondary btn-small"
                      onClick={async () => {
                        await api(`users/me/sessions/${s.id}`, { method: 'DELETE' });
                        await loadSessions();
                      }}
                    >
                      Log out device
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

/** Change the login PIN with the current one; a forgotten PIN is reset from the login page with an OTP. */
function ChangePin({ onChanged }: { onChanged: () => Promise<void> }) {
  const { me } = useAuth();
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasPin = !!me?.user.pinSet;
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 4);

  return (
    <section className="card" data-testid="change-pin">
      <h2>{hasPin ? 'Change PIN' : 'Create a login PIN'}</h2>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          setMsg(null);
          if (pin !== confirm) return setError('The two new PINs do not match');
          try {
            await api('auth/pin', { method: 'POST', body: { pin, ...(hasPin ? { currentPin: current } : {}) } });
            setMsg(hasPin ? 'PIN changed. Your other devices were logged out.' : 'PIN created. Log in with your mobile number and this PIN from now on.');
            setCurrent('');
            setPin('');
            setConfirm('');
            await onChanged();
          } catch (err) {
            setError(errorMessage(err));
          }
        }}
      >
        <div className="form-grid">
          {hasPin && (
            <div className="field">
              <label htmlFor="current-pin">Current PIN</label>
              <input id="current-pin" type="password" inputMode="numeric" autoComplete="current-password" maxLength={4} value={current} onChange={(e) => setCurrent(digits(e.target.value))} required />
            </div>
          )}
          <div className="field">
            <label htmlFor="pin-new">New PIN</label>
            <input id="pin-new" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={pin} onChange={(e) => setPin(digits(e.target.value))} required />
          </div>
          <div className="field">
            <label htmlFor="pin-confirm">Confirm new PIN</label>
            <input id="pin-confirm" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={confirm} onChange={(e) => setConfirm(digits(e.target.value))} required />
          </div>
        </div>
        {msg && <Alert kind="ok">{msg}</Alert>}
        <ErrorText error={error} />
        <div>
          <button className="btn" disabled={pin.length !== 4 || confirm.length !== 4 || (hasPin && current.length !== 4)}>
            {hasPin ? 'Change PIN' : 'Create PIN'}
          </button>
        </div>
      </form>
    </section>
  );
}

function ChangePhone({ onChanged }: { onChanged: () => Promise<void> }) {
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <section className="card">
      <h2>Change mobile number</h2>
      <p className="muted small">We&apos;ll send a code to the new number. Other devices will be logged out.</p>
      {msg && <Alert kind="ok">{msg}</Alert>}
      <ErrorText error={error} />
      {!sentTo ? (
        <form
          className="row"
          style={{ marginTop: '0.5rem' }}
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              const r = await api<SendOtpResponse>('users/me/phone/send-otp', { method: 'POST', body: { phone } });
              setSentTo(r.phone);
              setDevOtp(r.devOtp ?? null);
            } catch (err) {
              setError(errorMessage(err));
            }
          }}
        >
          <input aria-label="New mobile number" inputMode="tel" placeholder="New mobile number" value={phone} onChange={(e) => setPhone(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
          <button className="btn btn-secondary">Send code</button>
        </form>
      ) : (
        <form
          className="stack"
          style={{ marginTop: '0.5rem' }}
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              await api('users/me/phone/verify', { method: 'POST', body: { phone: sentTo, code } });
              setMsg(`Your number is now ${sentTo}.`);
              setSentTo(null);
              setCode('');
              await onChanged();
            } catch (err) {
              setError(errorMessage(err));
            }
          }}
        >
          {devOtp && <Alert kind="info">Development mode: code <span className="dev-otp">{devOtp}</span></Alert>}
          <input aria-label="Verification code" className="otp-input" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <div className="row">
            <button className="btn" disabled={code.length !== 6}>
              Confirm new number
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setSentTo(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export default function ProfilePage() {
  return (
    <Suspense>
      <ProfileInner />
    </Suspense>
  );
}
