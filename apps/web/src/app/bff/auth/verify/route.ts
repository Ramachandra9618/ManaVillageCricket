import { NextRequest, NextResponse } from 'next/server';
import { API_BASE, forwardHeaders, isSameOrigin, jsonError, setSessionCookies, TokenPair } from '@/lib/server/bff';

/** Verifies the OTP with the API and stores the tokens in httpOnly cookies. Tokens are not returned to the browser. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return jsonError(403, 'FORBIDDEN', 'Cross-origin request rejected');
  const { phone, code } = (await req.json().catch(() => ({}))) as { phone?: string; code?: string };
  try {
    const upstream = await fetch(`${API_BASE}/auth/verify-otp`, {
      method: 'POST',
      headers: forwardHeaders(req),
      body: JSON.stringify({ phone, code, deviceName: 'Web browser' }),
      cache: 'no-store',
    });
    const data = await upstream.json();
    if (!upstream.ok) return NextResponse.json(data, { status: upstream.status });
    const res = NextResponse.json({ user: data.user, isNewUser: data.isNewUser });
    setSessionCookies(res, data as TokenPair);
    return res;
  } catch {
    return jsonError(502, 'UPSTREAM_UNAVAILABLE', 'The server is unreachable. Please try again.');
  }
}
