import { NextRequest } from 'next/server';
import { API_BASE, AT, forwardHeaders, isSameOrigin, jsonError, relay } from '@/lib/server/bff';

/** Endpoints that return tokens may only be called through the dedicated /bff/auth/* routes. */
const BLOCKED = new Set(['auth/verify-otp', 'auth/refresh', 'auth/logout']);

async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const joined = path.join('/');
  if (BLOCKED.has(joined)) return jsonError(404, 'NOT_FOUND', 'Not found');
  if (req.method !== 'GET' && !isSameOrigin(req)) return jsonError(403, 'FORBIDDEN', 'Cross-origin request rejected');

  const url = `${API_BASE}/${path.map(encodeURIComponent).join('/')}${req.nextUrl.search}`;
  // A DELETE may carry a body too (the platform admin's reason for deleting).
  const body = req.method === 'GET' ? undefined : await req.text();
  try {
    const upstream = await fetch(url, {
      method: req.method,
      headers: forwardHeaders(req, req.cookies.get(AT)?.value),
      body: body || undefined,
      cache: 'no-store',
    });
    return relay(upstream);
  } catch {
    return jsonError(502, 'UPSTREAM_UNAVAILABLE', 'The server is unreachable. Please try again.');
  }
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const PUT = proxy;
