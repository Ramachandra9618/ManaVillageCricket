'use client';

import type { SettingDto } from '@mvc/shared-types';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ErrorText, fmtDate } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export default function SettingsPage() {
  const [settings, setSettings] = useState<SettingDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setSettings(await api<SettingDto[]>('admin/settings'));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <h1>Platform settings</h1>
      <Alert kind="info">Duplicate-detection thresholds should be validated against real village data before production. Changes apply immediately and are audited.</Alert>
      <ErrorText error={error} />
      {settings?.map((s) => <SettingRow key={s.key} s={s} onSaved={load} />)}
    </div>
  );
}

function SettingRow({ s, onSaved }: { s: SettingDto; onSaved: () => Promise<void> }) {
  const [value, setValue] = useState(String(s.value));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="card"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        setSaved(false);
        try {
          await api(`admin/settings/${encodeURIComponent(s.key)}`, { method: 'PATCH', body: { value: Number(value) } });
          setSaved(true);
          await onSaved();
        } catch (err) {
          setError(errorMessage(err));
        }
      }}
    >
      <label htmlFor={s.key}>
        <code>{s.key}</code>
      </label>
      <div className="hint" style={{ marginBottom: '0.5rem' }}>
        {s.description} · last updated {fmtDate(s.updatedAt)}
      </div>
      <div className="row">
        <input id={s.key} type="number" step="any" value={value} onChange={(e) => setValue(e.target.value)} style={{ maxWidth: 160 }} />
        <button className="btn btn-secondary">Save</button>
      </div>
      <ErrorText error={error} />
      {saved && <Alert kind="ok">Saved.</Alert>}
    </form>
  );
}
