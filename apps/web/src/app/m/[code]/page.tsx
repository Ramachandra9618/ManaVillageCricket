import { cookies, headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { API_BASE, AT, clientIpHeaders } from '@/lib/server/bff';

export const dynamic = 'force-dynamic';

/**
 * Share links: /m/<shareSlug> → the match page. Public matches open for anyone; private ones only for people
 * who can see them (the visitor's session is used when there is one).
 */
export default async function ShareLinkPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const token = (await cookies()).get(AT)?.value;
  const xff = (await headers()).get('x-forwarded-for');
  let matchId: string | null = null;
  try {
    const res = await fetch(`${API_BASE}/matches/share/${encodeURIComponent(code)}`, {
      headers: { accept: 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(xff ? { 'x-forwarded-for': xff } : {}), ...clientIpHeaders(xff?.split(',')[0]?.trim()) },
      cache: 'no-store',
    });
    if (res.ok) matchId = ((await res.json()) as { matchId: string }).matchId;
  } catch {
    // The API is unreachable: fall through to the message below.
  }
  if (matchId) redirect(`/matches/${matchId}`);

  return (
    <div className="stack" style={{ maxWidth: 560 }}>
      <h1>Match not found</h1>
      <div className="card stack">
        <p style={{ margin: 0 }}>This link doesn&apos;t lead to a match you can see. The match may be private to its two villages, or the link may be mistyped.</p>
        <div className="row">
          {!token && (
            <Link className="btn btn-small" href={`/login?next=${encodeURIComponent(`/m/${code}`)}`} prefetch={false}>
              Log in and try again
            </Link>
          )}
          <Link className="btn btn-secondary btn-small" href="/matches">
            Browse matches
          </Link>
        </div>
      </div>
    </div>
  );
}
