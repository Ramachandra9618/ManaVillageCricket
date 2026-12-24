'use client';

import type { AdminOverview } from '@mvc/shared-types';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export default function AdminOverviewPage() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<AdminOverview>('admin/overview').then(setData).catch((e) => setError(errorMessage(e)));
  }, []);
  if (error) return <Alert kind="error">{error}</Alert>;
  if (!data) return <p className="muted">Loading…</p>;

  const tile = (label: string, value: number, href?: string) => (
    <div className="card">
      <div className="muted small">{label}</div>
      <div className="stat">{value}</div>
      {href && value > 0 && <Link href={href}>Review →</Link>}
    </div>
  );

  return (
    <div className="stack">
      <h1>Platform overview</h1>
      <h2>Work queues</h2>
      <div className="grid">
        {tile('Villages awaiting duplicate review', data.queues.pendingVillageReviews, '/admin/reviews')}
        {tile('Open ownership disputes', data.queues.openOwnershipDisputes, '/admin/disputes')}
        {tile('Pending admin-access requests', data.queues.pendingAdminAccessRequests, '/admin/disputes')}
      </div>
      <h2>Activity (last 7 days)</h2>
      <div className="grid">
        {tile('New users', data.users.newLast7Days)}
        {tile('Villages registered', data.queues.villagesRegisteredLast7Days)}
        {tile('Duplicate registrations blocked', data.queues.blockedDuplicatesLast7Days)}
      </div>
      <h2>Totals</h2>
      <div className="grid">
        {tile('Users', data.users.total)}
        {tile('Suspended users', data.users.suspended)}
        {tile('Active villages', data.villages.ACTIVE ?? 0)}
        {tile('Suspended villages', data.villages.SUSPENDED ?? 0)}
      </div>
    </div>
  );
}
