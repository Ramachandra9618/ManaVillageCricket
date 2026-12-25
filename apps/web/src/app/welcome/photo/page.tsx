'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { ProfilePhotoPicker } from '@/components/ProfilePhoto';
import { useAuth } from '@/lib/auth';

/** Shown once after sign-up: an optional photo so teammates recognise you. Skip is always available. */
function WelcomePhoto() {
  const router = useRouter();
  const params = useSearchParams();
  const { me, loading } = useAuth();
  const raw = params.get('next');
  const next = raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/dashboard';
  if (!loading && !me) {
    router.replace('/login');
    return null;
  }
  const hasPhoto = !!me?.user.profileImageUrl;

  return (
    <div className="card stack" style={{ maxWidth: 460, margin: '1.5rem auto', textAlign: 'center' }}>
      <h1 style={{ fontSize: '1.5rem' }}>Add a photo?</h1>
      <p className="muted" style={{ margin: 0 }}>
        A photo helps teammates and scorers recognise you. It is optional, and you can add or change it later from your profile.
      </p>
      <ProfilePhotoPicker />
      <div className="row" style={{ justifyContent: 'center' }}>
        <button className={hasPhoto ? 'btn' : 'btn btn-secondary'} onClick={() => router.replace(next)}>
          {hasPhoto ? 'Continue' : 'Skip for now'}
        </button>
      </div>
    </div>
  );
}

export default function WelcomePhotoPage() {
  return (
    <Suspense>
      <WelcomePhoto />
    </Suspense>
  );
}
