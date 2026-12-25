import { NextRequest, NextResponse } from 'next/server';

const PROTECTED = ['/set-pin', '/dashboard', '/profile', '/villages/new', '/admin', '/notifications', '/matches/new', '/welcome'];

/**
 * Redirects anonymous visitors away from signed-in pages. This is a UX convenience only:
 * every API call is authorised by the backend regardless.
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`)) && !req.cookies.get('mvc_rt')) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ['/set-pin', '/dashboard/:path*', '/profile/:path*', '/villages/new', '/admin/:path*', '/notifications', '/matches/new', '/welcome/:path*'] };
