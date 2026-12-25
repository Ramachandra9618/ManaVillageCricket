'use client';

import { useRef, useState } from 'react';
import { ErrorText } from '@/components/ui';
import { PlayerAvatar } from '@/components/identity';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/** Photos are cropped to a centred square and shrunk to this size before upload (about 20–40 KB as JPEG). */
const SIZE = 320;

/** Reads an image file, crops the centre square, shrinks it and re-encodes as JPEG (which also drops location data). */
export async function shrinkPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('This file could not be opened as a photo'));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(SIZE, side);
    const g = canvas.getContext('2d')!;
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Add, change or remove your own profile photo. Optional everywhere. */
export function ProfilePhotoPicker({ onSaved, compact = false }: { onSaved?: () => void; compact?: boolean }) {
  const { me, reload } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!me) return null;
  const photo = me.user.profileImageUrl;

  async function choose(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await api('users/me/photo', { method: 'PUT', body: { image: await shrinkPhoto(file) } });
      await reload();
      onSaved?.();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api('users/me/photo', { method: 'DELETE' });
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ alignItems: compact ? 'flex-start' : 'center', gap: '0.75rem' }} data-testid="profile-photo">
      <PlayerAvatar name={me.user.fullName ?? '?'} id={me.user.id} size="lg" photoUrl={photo} />
      <input ref={input} type="file" accept="image/*" hidden aria-label="Choose a photo" onChange={(e) => choose(e.target.files?.[0])} />
      <div className="row" style={{ justifyContent: compact ? 'flex-start' : 'center' }}>
        <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Saving…' : photo ? 'Change photo' : 'Add a photo'}
        </button>
        {photo && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={remove}>
            Remove
          </button>
        )}
      </div>
      <ErrorText error={error} />
    </div>
  );
}
