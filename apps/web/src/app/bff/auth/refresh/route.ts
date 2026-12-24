import { NextRequest, NextResponse } from 'next/server';
import { API_BASE, clearSessionCookies, forwardHeaders, isSameOrigin, jsonError, RT, setSessionCookies } from '@/lib/server/bff';

/** Rotates the refresh token. 409 REFRESH_RACE means another tab already refreshed: the browser has the new cookies. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return jsonError(403, 'FORBIDDEN', 'Cross-origin request rejected');
  const refreshToken = req.cookies.get(RT)?.value;
  if (!refreshToken) return jsonError(401, 'UNAUTHENTICATED', 'Not logged in');
  try {
    const upstream = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: forwardHeaders(req),
      body: JSON.stringify({ refreshToken }),
      cache: 'no-store',
    });
    const data = await upstream.json();
    if (upstream.status === 409) return NextResponse.json(data, { status: 409 });
    if (!upstream.ok) {
      const res = NextResponse.json(data, { status: 401 });
      clearSessionCookies(res);
      return res;
    }
    const res = NextResponse.json({ ok: true });
    setSessionCookies(res, data);
    return res;
  } catch {
    return jsonError(502, 'UPSTREAM_UNAVAILABLE', 'The server is unreachable. Please try again.');
  }
}
