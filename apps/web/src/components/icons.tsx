/** Small inline icon set (stroke icons, 24px grid, currentColor). */
import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function Icon({ children, ...props }: IconProps & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props}>
      {children}
    </svg>
  );
}

export const IconSearch = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </Icon>
);
export const IconPin = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </Icon>
);
export const IconUsers = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" />
    <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.7 3 2.5 3.5 5.2" />
  </Icon>
);
export const IconShield = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.3 7.5 9.5 4.4-1.2 7.5-4.9 7.5-9.5V6z" />
  </Icon>
);
export const IconBat = (p: IconProps) => (
  <Icon {...p}>
    <path d="m14.5 4.5 5 5-9.8 9.8a2 2 0 0 1-2.8 0l-2.2-2.2a2 2 0 0 1 0-2.8z" />
    <path d="M17 7l3.5-3.5" />
    <circle cx="5.5" cy="5.5" r="2" />
  </Icon>
);
export const IconBall = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M7.5 4.2c2.5 2.2 4 5 4 7.8s-1.5 5.6-4 7.8M16.5 4.2c-2.5 2.2-4 5-4 7.8s1.5 5.6 4 7.8" />
  </Icon>
);
export const IconGloves = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7 11V6a1.5 1.5 0 0 1 3 0v4M10 10V4.5a1.5 1.5 0 0 1 3 0V10M13 10V5.5a1.5 1.5 0 0 1 3 0V12" />
    <path d="M16 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5A6.5 6.5 0 0 1 5 14.5V12a1.5 1.5 0 0 1 2-1.4" />
  </Icon>
);
export const IconStar = (p: IconProps) => (
  <Icon {...p}>
    <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
  </Icon>
);
export const IconPlus = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
export const IconCheck = (p: IconProps) => (
  <Icon {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Icon>
);
export const IconVerified = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 2.8 14.4 5l3.2-.4.6 3.2 2.8 1.6-1.3 3 1.3 3-2.8 1.6-.6 3.2-3.2-.4L12 21.2 9.6 19l-3.2.4-.6-3.2L3 14.6l1.3-3L3 8.4l2.8-1.6.6-3.2 3.2.4z" />
    <path d="m8.8 12.2 2.2 2.2 4.2-4.4" />
  </Icon>
);
export const IconX = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);
export const IconMenu = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Icon>
);
export const IconTrophy = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 4h8v5a4 4 0 0 1-8 0z" />
    <path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M9.5 17h5" />
  </Icon>
);
export const IconCalendar = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3.5" y="5" width="17" height="15" rx="2" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </Icon>
);
export const IconEdit = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" />
  </Icon>
);
export const IconBell = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9" />
    <path d="M10 20a2.2 2.2 0 0 0 4 0" />
  </Icon>
);
export const IconArrowUp = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Icon>
);
export const IconArrowDown = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 5v14M6 13l6 6 6-6" />
  </Icon>
);
export const IconArrowRight = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);

/** Brand mark: a cricket ball with its seam. */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden>
      <circle cx="20" cy="20" r="18" fill="#c8102e" />
      <circle cx="20" cy="20" r="18" fill="url(#shine)" />
      <path d="M11.5 6.5c4.6 3.7 7.2 8.4 7.2 13.5s-2.6 9.8-7.2 13.5M28.5 6.5c-4.6 3.7-7.2 8.4-7.2 13.5s2.6 9.8 7.2 13.5" stroke="#fff" strokeWidth="1.6" fill="none" strokeDasharray="2 2.2" />
      <defs>
        <radialGradient id="shine" cx="0.32" cy="0.28" r="0.75">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="1" stopColor="#000" stopOpacity="0.15" />
        </radialGradient>
      </defs>
    </svg>
  );
}

/** Hero illustration: stumps, bat and ball on a pitch. */
export function HeroArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 300" className={className} aria-hidden>
      <ellipse cx="160" cy="262" rx="150" ry="26" fill="#000" opacity="0.18" />
      <path d="M90 268 120 40h80l30 228z" fill="#d9c28c" opacity="0.9" />
      <path d="M118 70h84M104 190h112" stroke="#fff" strokeWidth="4" opacity="0.8" />
      {[140, 160, 180].map((x) => (
        <rect key={x} x={x - 4} y="96" width="8" height="96" rx="3" fill="#f4ead2" stroke="#8a6a2f" strokeWidth="2" />
      ))}
      <rect x="134" y="90" width="24" height="6" rx="3" fill="#8a6a2f" />
      <rect x="162" y="90" width="24" height="6" rx="3" fill="#8a6a2f" />
      <g transform="rotate(-32 236 150)">
        <rect x="226" y="60" width="20" height="130" rx="8" fill="#e9c98f" stroke="#8a6a2f" strokeWidth="2.5" />
        <rect x="231" y="18" width="10" height="48" rx="4" fill="#2b2b2b" />
      </g>
      <circle cx="84" cy="150" r="20" fill="#c8102e" />
      <path d="M72 136c5 4 7.5 9 7.5 14s-2.5 10-7.5 14M96 136c-5 4-7.5 9-7.5 14s2.5 10 7.5 14" stroke="#fff" strokeWidth="1.8" fill="none" strokeDasharray="2.5 2.5" />
    </svg>
  );
}
