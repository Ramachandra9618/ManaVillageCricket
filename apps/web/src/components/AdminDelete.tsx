'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ErrorText } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/** Platform admins only: permanently delete a match or player, with a reason kept in the audit log. */
export function AdminDeleteButton({ kind, id, name, after }: { kind: 'match' | 'player'; id: string; name: string; after: string }) {
  const { me } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!me?.isPlatformAdmin) return null;

  const warning =
    kind === 'match'
      ? `Permanently delete "${name}"? Its squads, balls, result and all player statistics from it are removed. This cannot be undone.`
      : `Permanently delete ${name}? They are removed from teams and their statistics are deleted. If they played matches, old scorecards show "Deleted player". This cannot be undone.`;

  async function remove() {
    if (!confirm(warning)) return;
    const reason = prompt('Reason for deleting (kept in the audit log):')?.trim();
    if (!reason) return;
    setBusy(true);
    setError(null);
    try {
      await api(`admin/${kind === 'match' ? 'matches' : 'players'}/${id}`, { method: 'DELETE', body: { reason } });
      router.replace(after);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-danger btn-small" disabled={busy} onClick={remove}>
        {busy ? 'Deleting…' : kind === 'match' ? 'Delete match' : 'Delete player'}
      </button>
      <ErrorText error={error} />
    </>
  );
}
