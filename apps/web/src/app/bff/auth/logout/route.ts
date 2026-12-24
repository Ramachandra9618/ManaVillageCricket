import { NextRequest, NextResponse } from 'next/server';
import { API_BASE, AT, clearSessionCookies, forwardHeaders, isSameOrigin, jsonError } from '@/lib/server/bff';

/** Revokes the server session (best effort) and always clears the cookies. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return jsonError(403, 'FORBIDDEN', 'Cross-origin request rejected');
  const accessToken = req.cookies.get(AT)?.value;
  if (accessToken) {
    await fetch(`${API_BASE}/auth/logout`, { method: 'POST', headers: forwardHeaders(req, accessToken), cache: 'no-store' }).catch(() => undefined);
  }
  const res = new NextResponse(null, { status: 204 });
  clearSessionCookies(res);
  return res;
}
