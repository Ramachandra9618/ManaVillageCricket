import { NextRequest, NextResponse } from 'next/server';
import { API_BASE, forwardHeaders, isSameOrigin, jsonError, setSessionCookies, TokenPair } from '@/lib/server/bff';

/** Signs up with mobile number, name and PIN (no SMS) and stores the tokens in httpOnly cookies. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return jsonError(403, 'FORBIDDEN', 'Cross-origin request rejected');
  const { phone, fullName, pin } = (await req.json().catch(() => ({}))) as { phone?: string; fullName?: string; pin?: string };
  try {
    const upstream = await fetch(`${API_BASE}/auth/signup`, {
      method: 'POST',
      headers: forwardHeaders(req),
      body: JSON.stringify({ phone, fullName, pin, deviceName: 'Web browser' }),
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
