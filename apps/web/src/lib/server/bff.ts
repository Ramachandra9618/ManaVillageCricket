import { NextRequest, NextResponse } from 'next/server';

/**
 * Backend-for-Frontend helpers. Tokens never reach browser JavaScript:
 *  - mvc_at  (httpOnly) access token, expires with the JWT
 *  - mvc_rt  (httpOnly) refresh token
 *  - mvc_exp (readable) access-token expiry epoch ms + "logged in" hint for the client
 */
export const BACKEND_URL = (process.env.BACKEND_URL ?? 'http://localhost:4000').replace(/\/$/, '');
export const API_BASE = `${BACKEND_URL}/api/v1`;
export const AT = 'mvc_at';
export const RT = 'mvc_rt';
export const EXP = 'mvc_exp';

const secure = process.env.NODE_ENV === 'production';

export interface TokenPair {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

export function setSessionCookies(res: NextResponse, t: TokenPair) {
  const accessExpires = new Date(Date.now() + t.accessTokenExpiresIn * 1000);
  const refreshExpires = new Date(t.refreshTokenExpiresAt);
  const base = { secure, sameSite: 'strict' as const, path: '/' };
  res.cookies.set(AT, t.accessToken, { ...base, httpOnly: true, expires: accessExpires });
  res.cookies.set(RT, t.refreshToken, { ...base, httpOnly: true, expires: refreshExpires });
  res.cookies.set(EXP, String(accessExpires.getTime()), { ...base, httpOnly: false, expires: refreshExpires });
}

export function clearSessionCookies(res: NextResponse) {
  for (const name of [AT, RT, EXP]) res.cookies.set(name, '', { path: '/', expires: new Date(0) });
}

const BFF_SHARED_SECRET = process.env.BFF_SHARED_SECRET;

/**
 * When the website and API are hosted apart (website on Vercel), the API sees this server's IP for every visitor.
 * With the shared secret, the visitor's IP is passed along so rate limits and the audit log stay per visitor.
 */
export function clientIpHeaders(clientIp: string | null | undefined): Record<string, string> {
  return BFF_SHARED_SECRET && clientIp ? { 'x-mvc-client-ip': clientIp, 'x-mvc-bff-secret': BFF_SHARED_SECRET } : {};
}

/** Headers forwarded to the API: client IP (for rate limiting/audit) and user agent. */
export function forwardHeaders(req: NextRequest, accessToken?: string): HeadersInit {
  const xff = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return {
    'content-type': 'application/json',
    accept: 'application/json',
    ...(xff ? { 'x-forwarded-for': xff } : {}),
    ...clientIpHeaders(xff),
    ...(req.headers.get('user-agent') ? { 'user-agent': req.headers.get('user-agent')! } : {}),
    ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
  };
}

/**
 * CSRF defence for state-changing requests: cookies are SameSite=Strict, and we additionally
 * require the Origin (or Referer) to match this host.
 */
export function isSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin') ?? req.headers.get('referer');
  if (!origin) return false;
  try {
    return new URL(origin).host === req.headers.get('host');
  } catch {
    return false;
  }
}

export function jsonError(status: number, code: string, message: string) {
  return NextResponse.json({ statusCode: status, code, message }, { status });
}

/** Copies an upstream API response (status + JSON body, or an image byte for byte) into a NextResponse. */
export async function relay(upstream: Response): Promise<NextResponse> {
  if (upstream.status === 204) return new NextResponse(null, { status: 204 });
  const type = upstream.headers.get('content-type') ?? '';
  if (type.startsWith('image/')) {
    // Profile photos: versioned URLs, so the API's long cache lifetime is safe to pass on.
    return new NextResponse(await upstream.arrayBuffer(), {
      status: upstream.status,
      headers: { 'content-type': type, 'cache-control': upstream.headers.get('cache-control') ?? 'no-store', 'x-content-type-options': 'nosniff' },
    });
  }
  const text = await upstream.text();
  return new NextResponse(text, {
    status: upstream.status,
    headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' },
  });
}
