'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { BrandLogo, IconBell, IconMenu, IconX } from './icons';
import { PlayerAvatar } from './identity';

export function TopBar() {
  const { me, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  useEffect(() => setOpen(false), [pathname]);
  // Unread count for the bell: on navigation and every minute while the page is open.
  useEffect(() => {
    if (!me) return setUnread(0);
    const load = () => api<{ unread: number }>('notifications/unread-count').then((r) => setUnread(r.unread)).catch(() => undefined);
    void load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [me, pathname]);
  const signOut = async () => {
    await logout();
    router.push('/login');
  };

  const links: Array<[string, string]> = [
    ['/matches', 'Matches'],
    ['/villages', 'Villages'],
    ['/teams', 'Teams'],
    ['/leaderboards', 'Leaderboards'],
    ...(me ? ([['/dashboard', 'My cricket']] as Array<[string, string]>) : []),
    ...(me?.isPlatformAdmin ? ([['/admin', 'Admin']] as Array<[string, string]>) : []),
  ];
  const isActive = (href: string) => pathname === href || (pathname.startsWith(`${href}/`) && !(href === '/villages' && pathname === '/villages/new'));
  const renderLinks = () =>
    links.map(([href, label]) => (
      <Link key={href} href={href} className={isActive(href) ? 'active' : undefined}>
        {label}
      </Link>
    ));

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href={me ? '/dashboard' : '/'} className="brand">
          <BrandLogo className="brand-logo" />
          <span>
            Mana Village Cricket
            <small>Every village. Every match.</small>
          </span>
        </Link>
        <nav className="nav" aria-label="Main">
          {renderLinks()}
        </nav>
        <div className="header-user">
          {loading ? null : me ? (
            <>
              <Link href="/notifications" className="bell" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} prefetch={false}>
                <IconBell />
                {unread > 0 && <span className="count">{unread > 99 ? '99+' : unread}</span>}
              </Link>
              <Link href="/profile" className="user-chip" title="Your profile">
                <PlayerAvatar name={me.user.fullName ?? '?'} id={me.user.id} size="sm" photoUrl={me.user.profileImageUrl} />
                <span className="user-name">{me.user.fullName ?? 'Complete profile'}</span>
              </Link>
              <button className="btn btn-ghost-light btn-small logout" onClick={signOut}>
                Log out
              </button>
            </>
          ) : (
            <Link href="/login" className="btn btn-accent btn-small">
              Log in
            </Link>
          )}
        </div>
        <button className="menu-toggle" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <IconX width={20} height={20} /> : <IconMenu width={20} height={20} />}
        </button>
      </div>
      <nav className="mobile-nav" aria-label="Mobile" hidden={!open}>
        {renderLinks()}
        {me && (
          <Link href="/villages/new" prefetch={false}>
            Register a village
          </Link>
        )}
        {me && (
          <button className="mobile-logout" onClick={signOut}>
            Log out
          </button>
        )}
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div>
          <strong style={{ color: 'var(--on-pitch)' }}>Mana Village Cricket</strong>
          <div>One verified home for every village&apos;s cricket.</div>
        </div>
        <div className="footer-links">
          <Link href="/villages">Villages</Link>
          <Link href="/teams">Teams</Link>
          <Link href="/leaderboards">Leaderboards</Link>
          {/* No prefetch: while logged out it would cache the login redirect for this signed-in page. */}
          <Link href="/villages/new" prefetch={false}>
            Register your village
          </Link>
        </div>
      </div>
    </footer>
  );
}
