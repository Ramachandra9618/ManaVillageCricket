'use client';

import type { ApiErrorBody } from '@mvc/shared-types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

function readCookie(name: string): string | null {
  const match = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

/** True when the browser holds a (possibly expired) session. */
export const hasSession = () => typeof document !== 'undefined' && readCookie('mvc_exp') !== null;

let refreshing: Promise<boolean> | null = null;

/** Single-flight token refresh shared by all concurrent requests in this tab. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= fetch('/bff/auth/refresh', { method: 'POST', headers: { 'content-type': 'application/json' } })
    .then((r) => r.ok || r.status === 409)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

function accessTokenExpiring(): boolean {
  const exp = Number(readCookie('mvc_exp'));
  return !!exp && Date.now() > exp - 10_000;
}

type Options = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; query?: Record<string, string | number | boolean | undefined | null> };

/** Calls the API through the BFF (/bff/*). Refreshes the session transparently once on 401. */
export async function api<T>(path: string, opts: Options = {}): Promise<T> {
  const qs = opts.query
    ? '?' +
      new URLSearchParams(
        Object.entries(opts.query)
          .filter(([, v]) => v !== undefined && v !== null && v !== '')
          .map(([k, v]) => [k, String(v)]),
      ).toString()
    : '';
  const url = `/bff/${path.replace(/^\//, '')}${qs === '?' ? '' : qs}`;

  if (hasSession() && accessTokenExpiring()) await refreshSession();

  const send = () =>
    fetch(url, {
      method: opts.method ?? 'GET',
      headers: { 'content-type': 'application/json' },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      cache: 'no-store',
    });

  let res = await send();
  if (res.status === 401 && hasSession() && (await refreshSession())) res = await send();
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data as Partial<ApiErrorBody>;
    throw new ApiError(res.status, err.code ?? 'UNKNOWN', err.message ?? 'Something went wrong', err.details);
  }
  return data as T;
}

export async function verifyOtp(phone: string, code: string) {
  const res = await fetch('/bff/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, code }) });
  const data = await res.json();
  if (!res.ok) throw new ApiError(res.status, data.code, data.message, data.details);
  return data as { user: import('@mvc/shared-types').UserDto; isNewUser: boolean };
}

export async function loginWithPin(phone: string, pin: string) {
  const res = await fetch('/bff/auth/login-pin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, pin }) });
  const data = await res.json();
  if (!res.ok) throw new ApiError(res.status, data.code, data.message, data.details);
  return data as { user: import('@mvc/shared-types').UserDto; isNewUser: boolean };
}

async function sessionCall(path: string, body: unknown) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new ApiError(res.status, data.code, data.message, data.details);
  return data as { user: import('@mvc/shared-types').UserDto; isNewUser: boolean };
}

/** Sign up without SMS (servers with phoneVerification "none"). */
export const signupWithPin = (phone: string, fullName: string, pin: string) => sessionCall('/bff/auth/signup', { phone, fullName, pin });

/** Forgotten PIN: the one-time code from a village admin, and a new PIN. */
export const resetPinWithCode = (phone: string, code: string, pin: string) => sessionCall('/bff/auth/reset-pin', { phone, code, pin });

export async function logout() {
  await fetch('/bff/auth/logout', { method: 'POST' });
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'VALIDATION_FAILED' && Array.isArray(e.details)) {
      return (e.details as Array<{ errors: string[] }>).flatMap((d) => d.errors).join('. ');
    }
    return e.message;
  }
  return 'Something went wrong. Please try again.';
}
