/** Visual identities generated from names: player avatars, team crests and village marks (no uploads yet). */
import type { BattingStyle, BowlingStyle, PlayerRole } from '@mvc/shared-types';
import { IconBall, IconBat, IconGloves, IconStar } from './icons';

// Deep, readable colours that work on light and dark backgrounds with white text.
const PALETTE = ['#1d7445', '#b5472b', '#2d5fa8', '#7a3ea0', '#0f7d80', '#a8731b', '#b1304f', '#4a6b1f', '#5b4fc4', '#8a4b2a'];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}
export const colorFor = (key: string) => PALETTE[hash(key) % PALETTE.length];

export function initials(name: string, max = 2) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, max).map((w) => [...w][0]) : [...(words[0] ?? '?')].slice(0, max);
  return letters.join('').toUpperCase();
}

type Size = 'sm' | 'md' | 'lg';
const sizeClass = (base: string, size: Size) => (size === 'md' ? base : `${base} ${base}-${size}`);

/** An API photo path (users/{id}/photo?v=...) as the website loads it, through the BFF. */
export const photoSrc = (path: string) => `/bff/${path.replace(/^\//, '')}`;

/** Round avatar: the person's photo when they added one, otherwise their initials. */
export function PlayerAvatar({ name, id, size = 'md', photoUrl }: { name: string; id?: string; size?: Size; photoUrl?: string | null }) {
  if (photoUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- small same-origin photo, already sized by the uploader
    return <img src={photoSrc(photoUrl)} alt="" className={sizeClass('avatar', size)} style={{ objectFit: 'cover', padding: 0 }} aria-hidden loading="lazy" />;
  }
  return (
    <span className={sizeClass('avatar', size)} style={{ background: colorFor(id ?? name) }} aria-hidden>
      {initials(name)}
    </span>
  );
}

export function TeamCrest({ name, id, size = 'md' }: { name: string; id?: string; size?: Size }) {
  const c = colorFor(id ?? name);
  return (
    <span className={sizeClass('crest', size)} style={{ background: `linear-gradient(160deg, ${c}, color-mix(in srgb, ${c} 60%, #000))` }} aria-hidden>
      {initials(name, 3)}
    </span>
  );
}

export function VillageMark({ name, id, size = 'md' }: { name: string; id?: string; size?: 'md' | 'lg' }) {
  return (
    <span className={size === 'lg' ? 'village-mark village-mark-lg' : 'village-mark'} style={{ background: colorFor(id ?? name) }} aria-hidden>
      {initials(name)}
    </span>
  );
}

export const ROLE_LABEL: Record<PlayerRole, string> = {
  BATTER: 'Batter',
  BOWLER: 'Bowler',
  ALL_ROUNDER: 'All-rounder',
  WICKET_KEEPER: 'Wicket-keeper',
};

export const BATTING_LABEL: Record<BattingStyle, string> = { RIGHT_HAND: 'Right-hand bat', LEFT_HAND: 'Left-hand bat' };

export const BOWLING_LABEL: Record<BowlingStyle, string> = {
  RIGHT_ARM_FAST: 'Right-arm fast',
  RIGHT_ARM_MEDIUM: 'Right-arm medium',
  RIGHT_ARM_OFF_SPIN: 'Right-arm off spin',
  RIGHT_ARM_LEG_SPIN: 'Right-arm leg spin',
  LEFT_ARM_FAST: 'Left-arm fast',
  LEFT_ARM_MEDIUM: 'Left-arm medium',
  LEFT_ARM_ORTHODOX: 'Left-arm orthodox spin',
  LEFT_ARM_WRIST_SPIN: 'Left-arm wrist spin',
};

export function RolePill({ role }: { role: PlayerRole }) {
  const Icon = role === 'BOWLER' ? IconBall : role === 'WICKET_KEEPER' ? IconGloves : role === 'ALL_ROUNDER' ? IconStar : IconBat;
  return (
    <span className="role-pill">
      <Icon /> {ROLE_LABEL[role]}
    </span>
  );
}
