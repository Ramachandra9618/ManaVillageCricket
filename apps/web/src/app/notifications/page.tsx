'use client';

import type { NotificationDto, Paged } from '@mvc/shared-types';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { IconBell } from '@/components/icons';
import { Alert, fmtDate, Pager } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export default function NotificationsPage() {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<(Paged<NotificationDto> & { unread: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Paged<NotificationDto> & { unread: number }>('notifications', { query: { page, limit: 20 } }));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [page]);
  useEffect(() => {
    void load();
  }, [load]);

  async function open(n: NotificationDto) {
    if (!n.read) await api('notifications/read', { method: 'POST', body: { ids: [n.id] } }).catch(() => undefined);
    if (n.link?.startsWith('/')) router.push(n.link);
    else void load();
  }

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <div className="row spread">
        <div>
          <div className="eyebrow">Notifications</div>
          <h1>What&apos;s new</h1>
        </div>
        {data && data.unread > 0 && (
          <button
            className="btn btn-secondary btn-small"
            onClick={async () => {
              await api('notifications/read', { method: 'POST', body: {} });
              await load();
            }}
          >
            Mark all as read
          </button>
        )}
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {!data ? (
        <p className="muted">Loading…</p>
      ) : data.items.length === 0 ? (
        <div className="card empty">
          <IconBell />
          <p style={{ margin: 0 }}>No notifications yet. Match invitations and updates will appear here.</p>
        </div>
      ) : (
        <div className="card" data-testid="notifications" style={{ padding: '0.4rem 0.8rem' }}>
          {data.items.map((n) => (
            <a
              key={n.id}
              href={n.link ?? '#'}
              className={`notif${n.read ? '' : ' unread'}`}
              onClick={(e) => {
                e.preventDefault();
                void open(n);
              }}
            >
              <span className={`dot${n.read ? ' read' : ''}`} aria-hidden />
              <span style={{ flex: 1 }}>
                <strong>{n.title}</strong>
                {n.body && <span className="small" style={{ display: 'block' }}>{n.body}</span>}
                <span className="muted tiny">{fmtDate(n.createdAt)}</span>
              </span>
            </a>
          ))}
        </div>
      )}
      {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />}
    </div>
  );
}
