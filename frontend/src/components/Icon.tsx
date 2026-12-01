/**
 * Shared inline SVG stroke icon set for Homelab.
 *
 * All icons share one grammar: 24×24 viewBox, no fill, 1.75px stroke,
 * round caps and joins, `currentColor`, decorative (aria-hidden) — the
 * visible text next to the icon is the accessible name; never ship one
 * without a label.
 *
 * Exported names:
 *   overview     panel-grid quadrant mark (Dashboard section)
 *   containers   Docker-style cube (Containers)
 *   marketplace  shopping bag (Marketplace)
 *   storage      database cylinder (Storage · docker-resources)
 *   domains      globe (Domains)
 *   backup       archive box (Backup)
 *   security     shield (Security)
 *   settings     adjustment sliders (Settings)
 *   menu         three-line hamburger (mobile Menu disclosure)
 *   close       diagonal cross (mobile nav close affordances)
 *   signout      door-with-arrow (Sign out)
 *   collapse     chevron left (rail collapse)
 *   expand       chevron right (rail expand)
 *   homelab      house-with-server-lines brand mark (also public/favicon.svg)
 *
 * Extend by adding a name to IconName and one entry to paths; keep the
 * grammar identical so the whole UI stays one stroke weight.
 */

import type { ReactNode } from 'react';

export type IconName =
  | 'overview'
  | 'containers'
  | 'marketplace'
  | 'storage'
  | 'domains'
  | 'backup'
  | 'security'
  | 'settings'
  | 'menu'
  | 'close'
  | 'signout'
  | 'collapse'
  | 'expand'
  | 'homelab';

const paths: Record<IconName, ReactNode> = {
  overview: (
    <>
      <rect x="3" y="3" width="7.5" height="8.5" rx="1" />
      <rect x="13.5" y="3" width="7.5" height="5" rx="1" />
      <rect x="13.5" y="10" width="7.5" height="11" rx="1" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1" />
    </>
  ),
  containers: (
    <>
      <path d="M20.5 8.25a1.5 1.5 0 0 0-.75-1.3l-7-4a1.5 1.5 0 0 0-1.5 0l-7 4A1.5 1.5 0 0 0 3.5 8.25v7.5a1.5 1.5 0 0 0 .75 1.3l7 4a1.5 1.5 0 0 0 1.5 0l7-4a1.5 1.5 0 0 0 .75-1.3Z" />
      <path d="m3.9 7.4 8.1 4.6 8.1-4.6" />
      <path d="M12 21.5V12" />
    </>
  ),
  marketplace: (
    <>
      <path d="M5.5 2.5h13L21 6v13.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19.5V6Z" />
      <path d="M3 6h18" />
      <path d="M16 10a4 4 0 0 1-8 0" />
    </>
  ),
  storage: (
    <>
      <ellipse cx="12" cy="5" rx="8" ry="3" />
      <path d="M4 5v6.5c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
      <path d="M4 11.5V19c0 1.66 3.58 3 8 3s8-1.34 8-3v-7.5" />
    </>
  ),
  domains: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a14 14 0 0 1 3.6 9A14 14 0 0 1 12 21a14 14 0 0 1-3.6-9A14 14 0 0 1 12 3Z" />
    </>
  ),
  backup: (
    <>
      <rect x="3" y="3" width="18" height="5" rx="1" />
      <path d="M5 8v11.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V8" />
      <path d="M10 12.5h4" />
    </>
  ),
  security: <path d="M12 22s8-3.75 8-10V5.2L12 2 4 5.2V12c0 6.25 8 10 8 10Z" />,
  settings: (
    <>
      <path d="M21 4h-7" />
      <path d="M10 4H3" />
      <path d="M21 12h-9" />
      <path d="M8 12H3" />
      <path d="M21 20h-5" />
      <path d="M12 20H3" />
      <path d="M14 2v4" />
      <path d="M8 10v4" />
      <path d="M16 18v4" />
    </>
  ),
  menu: (
    <>
      <path d="M4 6.5h16" />
      <path d="M4 12h16" />
      <path d="M4 17.5h16" />
    </>
  ),
  close: (
    <>
      <path d="m6 6 12 12" />
      <path d="m18 6-12 12" />
    </>
  ),
  signout: (
    <>
      <path d="M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3" />
      <path d="m16 17 5-5-5-5" />
      <path d="M21 12H9.5" />
    </>
  ),
  collapse: <path d="m14.5 6-6 6 6 6" />,
  expand: <path d="m9.5 6 6 6-6 6" />,
  homelab: (
    <>
      <path d="m4.5 11.5 7.5-6.5 7.5 6.5" />
      <path d="M6.5 10.75v8.75h11v-8.75" />
      <path d="M9.5 14h5" />
      <path d="M9.5 16.75h5" />
    </>
  ),
};

interface IconProps {
  name: IconName;
  /** Pixel edge length; defaults to 20 to match the rail rows. */
  size?: number;
  className?: string;
}

export default function Icon({ name, size = 20, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
