'use client';

import type { MembershipStatus, VillageStatus } from '@mvc/shared-types';
import { ReactNode } from 'react';

export function Alert({ kind = 'info', children, role }: { kind?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode; role?: string }) {
  return (
    <div className={`alert alert-${kind}`} role={role ?? (kind === 'error' ? 'alert' : 'status')}>
      {children}
    </div>
  );
}

export function ErrorText({ error }: { error: string | null }) {
  return error ? <Alert kind="error">{error}</Alert> : null;
}

const VILLAGE_STATUS: Record<VillageStatus, [string, string]> = {
  ACTIVE: ['Active', 'badge-ok'],
  PENDING_REVIEW: ['Awaiting verification', 'badge-warn'],
  SUSPENDED: ['Suspended', 'badge-danger'],
  REJECTED_DUPLICATE: ['Duplicate (closed)', 'badge-danger'],
};

export function VillageStatusBadge({ status }: { status: VillageStatus }) {
  const [label, cls] = VILLAGE_STATUS[status];
  return <span className={`badge ${cls}`}>{label}</span>;
}

const MEMBERSHIP_STATUS: Record<MembershipStatus, [string, string]> = {
  APPROVED: ['Member', 'badge-ok'],
  PENDING: ['Request pending', 'badge-warn'],
  REJECTED: ['Request rejected', 'badge-danger'],
  SUSPENDED: ['Suspended', 'badge-danger'],
  LEFT: ['Left', ''],
};

export function MembershipBadge({ status }: { status: MembershipStatus }) {
  const [label, cls] = MEMBERSHIP_STATUS[status];
  return <span className={`badge ${cls}`}>{label}</span>;
}

export function RoleBadge({ role }: { role: 'OWNER' | 'ADMIN' | null }) {
  if (!role) return null;
  return <span className="badge badge-info">{role === 'OWNER' ? 'Owner' : 'Admin'}</span>;
}

export function Pager({ page, limit, total, onPage }: { page: number; limit: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <div className="row" style={{ justifyContent: 'center' }}>
      <button className="btn btn-secondary btn-small" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span className="muted small">
        Page {page} of {pages}
      </span>
      <button className="btn btn-secondary btn-small" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </div>
  );
}

export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="card dialog stack" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

/** "1 member", "3 members" */
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const place = (v: { district: string; mandal: string; stateName: string }) => `${v.mandal} mandal, ${v.district} district, ${v.stateName}`;
