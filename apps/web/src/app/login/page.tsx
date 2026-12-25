'use client';

import type { SendOtpResponse, UserDto } from '@mvc/shared-types';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useEffect, useState } from 'react';
import { Alert, ErrorText } from '@/components/ui';
import { api, ApiError, errorMessage, loginWithPin, resetPinWithCode, signupWithPin, verifyOtp } from '@/lib/api';
import { useAuth } from '@/lib/auth';

function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
}

type Mode = 'pin' | 'signup' | 'forgot';
const digits = (v: string, n: number) => v.replace(/\D/g, '').slice(0, n);

/**
 * Everyday login is mobile number + PIN. How people sign up and recover a forgotten PIN depends on the server:
 *  - phoneVerification "none": sign up with number, name and PIN; a forgotten PIN is reset with a one-time code
 *    from a village admin;
 *  - "sms": sign up and reset with an OTP by SMS, then create the PIN (/set-pin).
 */
function LoginFlow() {
  const router = useRouter();
  const params = useSearchParams();
  const { reload } = useAuth();
  const initial = params.get('mode');
  const [mode, setMode] = useState<Mode>(initial === 'otp' || initial === 'signup' ? 'signup' : initial === 'forgot' ? 'forgot' : 'pin');
  const [verification, setVerification] = useState<'none' | 'sms' | null>(null);
  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // SMS mode only.
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [normalized, setNormalized] = useState('');
  const [code, setCode] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    api<{ phoneVerification: 'none' | 'sms' }>('auth/options')
      .then((o) => setVerification(o.phoneVerification))
      .catch(() => setVerification('sms'));
  }, []);
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const switchTo = (next: Mode) => {
    setMode(next);
    setStep('phone');
    setError(null);
    setCode('');
    setPin('');
    setConfirm('');
    setResetCode('');
  };

  /** Where to go after logging in: in SMS mode create a PIN first if needed, then the profile for new users. */
  function proceed(user: UserDto, mustSetPin: boolean) {
    const next = safeNext(params.get('next'));
    // New accounts are offered an (optional) photo next; everyone else goes straight on.
    const afterPin = !user.profileComplete
      ? `/profile?welcome=1&next=${encodeURIComponent(next)}`
      : mode === 'signup'
        ? `/welcome/photo?next=${encodeURIComponent(next)}`
        : next;
    router.replace(mustSetPin ? `/set-pin?${mode === 'forgot' ? 'reset=1&' : ''}next=${encodeURIComponent(afterPin)}` : afterPin);
  }

  async function run(fn: () => Promise<{ user: UserDto }>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      await reload();
      proceed(res.user, false);
    } catch (err) {
      setError(errorMessage(err));
      setPin('');
      setConfirm('');
    } finally {
      setBusy(false);
    }
  }

  function withNewPin(e: FormEvent, fn: () => Promise<{ user: UserDto }>) {
    e.preventDefault();
    if (pin !== confirm) return setError('The two PINs do not match');
    void run(fn);
  }

  async function sendOtp(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<SendOtpResponse>('auth/send-otp', { method: 'POST', body: { phone: step === 'code' ? normalized : phone } });
      setNormalized(res.phone);
      setDevOtp(res.devOtp ?? null);
      setCooldown(res.resendAfterSeconds);
      setStep('code');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'OTP_COOLDOWN') {
        setCooldown((err.details as { retryAfterSeconds: number }).retryAfterSeconds);
      }
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await verifyOtp(normalized, code);
      await reload();
      proceed(res.user, mode === 'forgot' || !res.user.pinSet);
    } catch (err) {
      setError(errorMessage(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  const phoneField = (hint?: string) => (
    <div className="field">
      <label htmlFor="phone">Mobile number</label>
      <input id="phone" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} required />
      <div className="hint">{hint ?? 'Numbers without a country code are treated as Indian (+91).'}</div>
    </div>
  );
  const pinFields = (label = 'New 4-digit PIN') => (
    <>
      <div className="field" style={{ marginTop: '0.75rem' }}>
        <label htmlFor="new-pin">{label}</label>
        <input id="new-pin" className="otp-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={pin} onChange={(e) => setPin(digits(e.target.value, 4))} required />
        <div className="hint">Avoid easy PINs like 1111 or 1234.</div>
      </div>
      <div className="field" style={{ marginTop: '0.75rem' }}>
        <label htmlFor="confirm-pin">Confirm PIN</label>
        <input id="confirm-pin" className="otp-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={confirm} onChange={(e) => setConfirm(digits(e.target.value, 4))} required />
      </div>
    </>
  );
  const backToLogin = (
    <button type="button" className="btn btn-secondary btn-block" style={{ marginTop: '0.5rem' }} onClick={() => switchTo('pin')}>
      Already have a PIN? Log in
    </button>
  );

  if (mode === 'pin') {
    return (
      <div className="narrow stack" style={{ margin: '0 auto' }}>
        <h1>Log in</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => loginWithPin(phone, pin));
          }}
          className="card"
        >
          {phoneField()}
          <div className="field" style={{ marginTop: '0.75rem' }}>
            <label htmlFor="pin">4-digit PIN</label>
            <input id="pin" className="otp-input" type="password" inputMode="numeric" autoComplete="current-password" maxLength={4} value={pin} onChange={(e) => setPin(digits(e.target.value, 4))} required />
          </div>
          <ErrorText error={error} />
          <button className="btn btn-block" disabled={busy || phone.trim().length < 8 || pin.length !== 4} style={{ marginTop: '0.75rem' }}>
            {busy ? 'Logging in…' : 'Log in'}
          </button>
          <div className="row spread" style={{ marginTop: '0.75rem' }}>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => switchTo('forgot')}>
              Forgot PIN?
            </button>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => switchTo('signup')}>
              {verification === 'sms' ? 'New here? Sign up with OTP' : 'New here? Create an account'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (!verification) return <p className="muted">Loading…</p>;

  // ---------- No SMS: sign up with a PIN; reset a forgotten PIN with a code from a village admin ----------
  if (verification === 'none') {
    if (mode === 'signup') {
      return (
        <div className="narrow stack" style={{ margin: '0 auto' }}>
          <h1>Create your account</h1>
          <form onSubmit={(e) => withNewPin(e, () => signupWithPin(phone, fullName, pin))} className="card">
            {phoneField('You log in with this number and your PIN. Numbers without a country code are treated as Indian (+91).')}
            <div className="field" style={{ marginTop: '0.75rem' }}>
              <label htmlFor="full-name">Full name</label>
              <input id="full-name" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={2} maxLength={100} />
            </div>
            {pinFields('Choose a 4-digit PIN')}
            <ErrorText error={error} />
            <button className="btn btn-block" disabled={busy || phone.trim().length < 8 || fullName.trim().length < 2 || pin.length !== 4 || confirm.length !== 4} style={{ marginTop: '0.75rem' }}>
              {busy ? 'Creating…' : 'Create account'}
            </button>
            {backToLogin}
          </form>
        </div>
      );
    }
    return (
      <div className="narrow stack" style={{ margin: '0 auto' }}>
        <h1>Forgot your PIN?</h1>
        <Alert kind="info">
          Ask your <strong>village admin</strong> to open your village → Manage → Members and tap <strong>Reset PIN</strong> next to your name. They will give you a
          6-digit code. Enter it here with a new PIN.
        </Alert>
        <form onSubmit={(e) => withNewPin(e, () => resetPinWithCode(phone, resetCode, pin))} className="card">
          {phoneField()}
          <div className="field" style={{ marginTop: '0.75rem' }}>
            <label htmlFor="reset-code">Reset code from your admin</label>
            <input id="reset-code" className="otp-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={resetCode} onChange={(e) => setResetCode(digits(e.target.value, 6))} required />
          </div>
          {pinFields()}
          <ErrorText error={error} />
          <button className="btn btn-block" disabled={busy || phone.trim().length < 8 || resetCode.length !== 6 || pin.length !== 4 || confirm.length !== 4} style={{ marginTop: '0.75rem' }}>
            {busy ? 'Saving…' : 'Set new PIN'}
          </button>
          {backToLogin}
        </form>
      </div>
    );
  }

  // ---------- SMS: OTP for sign-up and a forgotten PIN ----------
  return (
    <div className="narrow stack" style={{ margin: '0 auto' }}>
      <h1>{step === 'code' ? 'Enter the code' : mode === 'forgot' ? 'Reset your PIN' : 'Sign up'}</h1>
      {step === 'phone' ? (
        <form onSubmit={sendOtp} className="card">
          {phoneField(
            mode === 'forgot'
              ? "We'll send a 6-digit code by SMS. After verifying, you'll choose a new PIN."
              : "We'll send a 6-digit code by SMS to verify your number. Then you'll create a 4-digit PIN for logging in.",
          )}
          <ErrorText error={error} />
          <button className="btn btn-block" disabled={busy || phone.trim().length < 8} style={{ marginTop: '0.75rem' }}>
            {busy ? 'Sending…' : 'Send code'}
          </button>
          {backToLogin}
        </form>
      ) : (
        <form onSubmit={verify} className="card">
          <p className="muted">
            Code sent to <strong>{normalized}</strong>.{' '}
            <button
              type="button"
              className="btn btn-secondary btn-small"
              onClick={() => {
                setStep('phone');
                setError(null);
              }}
            >
              Change number
            </button>
          </p>
          {devOtp && (
            <Alert kind="info">
              Development mode: your code is <span className="dev-otp" data-testid="dev-otp">{devOtp}</span>
            </Alert>
          )}
          <div className="field" style={{ marginTop: '0.75rem' }}>
            <label htmlFor="code">6-digit code</label>
            <input id="code" className="otp-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(digits(e.target.value, 6))} required />
          </div>
          <ErrorText error={error} />
          <button className="btn btn-block" disabled={busy || code.length !== 6} style={{ marginTop: '0.75rem' }}>
            {busy ? 'Verifying…' : 'Verify and continue'}
          </button>
          <button type="button" className="btn btn-secondary btn-block" style={{ marginTop: '0.5rem' }} disabled={busy || cooldown > 0} onClick={() => sendOtp()}>
            {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
          </button>
        </form>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginFlow />
    </Suspense>
  );
}
