'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReactNode } from 'react';
import { Alert } from '@/components/ui';
import { useAuth } from '@/lib/auth';

const LINKS: Array<[string, string]> = [
  ['/admin', 'Overview'],
  ['/admin/reviews', 'Duplicate review'],
  ['/admin/disputes', 'Disputes & access'],
  ['/admin/villages', 'Villages'],
  ['/admin/users', 'Users'],
  ['/admin/audit', 'Audit log'],
  ['/admin/settings', 'Settings'],
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  const pathname = usePathname();
  if (loading) return <p className="muted">Loading…</p>;
  // UI gate only; every admin API is permission-checked by the backend.
  if (!me?.isPlatformAdmin) return <Alert kind="error">You need Platform Admin access to view this page.</Alert>;
  return (
    <div className="stack">
      <nav className="tabs" aria-label="Admin">
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} className={pathname === href ? 'active' : ''} aria-current={pathname === href ? 'page' : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
