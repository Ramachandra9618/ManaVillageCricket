'use client';

import type { SendOtpResponse, UserDto } from '@mvc/shared-types';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useEffect, useState } from 'react';
import { Alert, ErrorText } from '@/components/ui';
import { api, ApiError, errorMessage, loginWithPin, verifyOtp } from '@/lib/api';
import { useAuth } from '@/lib/auth';

function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
}

/**
 * Everyday login is mobile number + PIN. An OTP is used to sign up and to reset a forgotten PIN; after an OTP the
 * user creates their PIN (/set-pin), then completes their profile if it is new.
 */
function LoginFlow() {
  const router = useRouter();
  const params = useSearchParams();
  const { reload } = useAuth();
  const [mode, setMode] = useState<'pin' | 'otp'>(params.get('mode') === 'otp' || params.get('mode') === 'forgot' ? 'otp' : 'pin');
  const [forgot, setForgot] = useState(params.get('mode') === 'forgot');
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [normalized, setNormalized] = useState('');
  const [code, setCode] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const switchTo = (next: 'pin' | 'otp', isForgot = false) => {
    setMode(next);
    setForgot(isForgot);
    setStep('phone');
    setError(null);
    setCode('');
    setPin('');
  };

  /** Where to go after logging in: create a PIN first if needed, then the profile for new users. */
  function proceed(user: UserDto, mustSetPin: boolean) {
    const next = safeNext(params.get('next'));
    const afterPin = user.profileComplete ? next : `/profile?welcome=1&next=${encodeURIComponent(next)}`;
    router.replace(mustSetPin ? `/set-pin?${forgot ? 'reset=1&' : ''}next=${encodeURIComponent(afterPin)}` : afterPin);
  }

  async function pinLogin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await loginWithPin(phone, pin);
      await reload();
      proceed(res.user, false);
    } catch (err) {
      setError(errorMessage(err));
      setPin('');
    } finally {
      setBusy(false);
    }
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
      proceed(res.user, forgot || !res.user.pinSet);
    } catch (err) {
      setError(errorMessage(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  const phoneField = (hint: string) => (
    <div className="field">
      <label htmlFor="phone">Mobile number</label>
      <input id="phone" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} required />
      <div className="hint">{hint}</div>
    </div>
  );

  if (mode === 'pin') {
    return (
      <div className="narrow stack" style={{ margin: '0 auto' }}>
        <h1>Log in</h1>
        <form onSubmit={pinLogin} className="card">
          {phoneField('Numbers without a country code are treated as Indian (+91).')}
          <div className="field" style={{ marginTop: '0.75rem' }}>
            <label htmlFor="pin">4-digit PIN</label>
            <input
              id="pin"
              className="otp-input"
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              required
            />
          </div>
          <ErrorText error={error} />
          <button className="btn btn-block" disabled={busy || phone.trim().length < 8 || pin.length !== 4} style={{ marginTop: '0.75rem' }}>
            {busy ? 'Logging in…' : 'Log in'}
          </button>
          <div className="row spread" style={{ marginTop: '0.75rem' }}>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => switchTo('otp', true)}>
              Forgot PIN?
            </button>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => switchTo('otp')}>
              New here? Sign up with OTP
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="narrow stack" style={{ margin: '0 auto' }}>
      <h1>{step === 'code' ? 'Enter the code' : forgot ? 'Reset your PIN' : 'Sign up'}</h1>
      {step === 'phone' ? (
        <form onSubmit={sendOtp} className="card">
          {phoneField(
            forgot
              ? "We'll send a 6-digit code by SMS. After verifying, you'll choose a new PIN."
              : "We'll send a 6-digit code by SMS to verify your number. Then you'll create a 4-digit PIN for logging in.",
          )}
          <ErrorText error={error} />
          <button className="btn btn-block" disabled={busy || phone.trim().length < 8} style={{ marginTop: '0.75rem' }}>
            {busy ? 'Sending…' : 'Send code'}
          </button>
          <button type="button" className="btn btn-secondary btn-block" style={{ marginTop: '0.5rem' }} onClick={() => switchTo('pin')}>
            Already have a PIN? Log in
          </button>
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
            <input
              id="code"
              className="otp-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              required
            />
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
