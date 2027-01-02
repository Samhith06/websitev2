import type { ReactNode } from 'react';
import type { GameSlug } from '@/lib/types';

/** Every picture in the games, drawn here so there is nothing to download. */

export function Gem() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path d="M18 12h28l12 15-26 29L6 27z" fill="#1f8bff" />
      <path d="M18 12 6 27h14z" fill="#8fd0ff" />
      <path d="M18 12h28L32 27z" fill="#c8e8ff" />
      <path d="M46 12l12 15H44z" fill="#5db4ff" />
      <path d="M20 27h24L32 56z" fill="#3a9dff" />
      <path d="M44 27h14L32 56z" fill="#0f5fc4" />
      <path d="M18 12l14 15H20z" fill="#a9dbff" />
      <path d="M46 12 32 27h12z" fill="#7cc4ff" />
    </svg>
  );
}

export function Mine() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path
        d="M32 5v54M5 32h54M13 13l38 38M51 13 13 51"
        stroke="#ff5c7a"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <circle cx="32" cy="32" r="19" fill="#ff5c7a" />
      <circle cx="32" cy="32" r="19" fill="none" stroke="#a32842" strokeWidth="4" />
      <circle cx="32" cy="32" r="7" fill="#5c1020" />
      <circle cx="25" cy="24" r="4.5" fill="#ffc2cd" />
    </svg>
  );
}

const CHICKEN = (
  <>
    <path
      d="M30 78v11M30 89l-6 3M30 89l6 3M46 79v10M46 89l-6 3M46 89l6 3"
      stroke="var(--legs, #f08a24)"
      strokeWidth="4"
      strokeLinecap="round"
      fill="none"
    />
    <path d="M14 50C4 44 3 34 6 28c5 6 10 8 16 10z" fill="#dfe5f0" />
    <path
      d="M12 54c0-13 11-19 24-19 9 0 14-4 16-11 2-9 9-14 17-14 10 0 17 8 17 18 0 6-2 10-4 15 0 23-15 38-38 38C25 81 12 71 12 54z"
      fill="#fff"
    />
    <path d="M14 60c5 12 16 17 30 17 20 0 34-11 38-30-1 21-16 34-38 34-16 0-28-7-30-21z" fill="#dfe5f0" />
    <path d="M28 50c9-6 24-4 28 5-5 11-23 12-28-5z" fill="#c9d2e2" />
    <path d="M58 13c-2-7 4-9 7-5 1-6 9-6 9 0 5-3 9 2 6 7-6-5-15-6-22-2z" fill="#ff3f5f" />
    <path d="M84 23l14 6-13 7z" fill="#ffb02e" stroke="#8a4a08" strokeWidth="2" strokeLinejoin="round" />
    <path d="M81 37c5 0 6 9 1 10-4 0-5-7-1-10z" fill="#ff3f5f" />
    <circle cx="75" cy="25" r="3.6" fill="#141821" />
    <circle cx="76.2" cy="23.8" r="1.2" fill="#fff" />
  </>
);

export function Chicken() {
  return (
    <svg viewBox="0 0 100 96" aria-hidden="true">
      {CHICKEN}
    </svg>
  );
}

const CAR_PAINT = [
  ['#ff5c7a', '#a32842'],
  ['#3ddc97', '#1b8659'],
  ['#ffd166', '#a8801f'],
  ['#9a63ff', '#5a2bb0'],
  ['#e6ebf5', '#8b97b1'],
];

/** Seen from above, driving down the screen. */
export function Car({ paint = 0 }: { paint?: number }) {
  const [body, roof] = CAR_PAINT[paint % CAR_PAINT.length];
  return (
    <svg viewBox="0 0 64 112" aria-hidden="true">
      <g fill="#07090e">
        <rect x="4" y="16" width="8" height="20" rx="3" />
        <rect x="52" y="16" width="8" height="20" rx="3" />
        <rect x="4" y="76" width="8" height="20" rx="3" />
        <rect x="52" y="76" width="8" height="20" rx="3" />
      </g>
      <rect x="8" y="3" width="48" height="106" rx="15" fill={body} />
      <rect x="14" y="30" width="36" height="54" rx="9" fill={roof} />
      <path d="M14 72h36l-4 14H18z" fill="#bfe3ff" />
      <path d="M17 27h30l3 9H14z" fill="#7fa9c9" />
      <rect x="13" y="102" width="11" height="6" rx="3" fill="#fff4c2" />
      <rect x="40" y="102" width="11" height="6" rx="3" fill="#fff4c2" />
    </svg>
  );
}

/** The lobby tiles: a colour, a darker plate for the name, and a picture. */
export const LOBBY_ART: Record<GameSlug, { colour: string; plate: string; box: string; art: ReactNode }> = {
  mines: {
    colour: '#1f8bff',
    plate: '#0f4fa8',
    box: '0 0 64 64',
    art: (
      <>
        <path d="M18 12h28l12 15-26 29L6 27z" fill="#8fd0ff" />
        <path d="M18 12h28L32 27z" fill="#e3f3ff" />
        <path d="M20 27h24L32 56z" fill="#fff" />
        <path d="M44 27h14L32 56z" fill="#5db4ff" />
      </>
    ),
  },
  chicken: { colour: '#f58a2c', plate: '#9c4712', box: '0 0 100 96', art: CHICKEN },
  dice: {
    colour: '#9a63ff',
    plate: '#5a2bb0',
    box: '0 0 64 64',
    art: (
      <>
        <rect x="10" y="10" width="44" height="44" rx="11" fill="#fff" />
        <g fill="#5a2bb0">
          <circle cx="22" cy="22" r="4.5" />
          <circle cx="42" cy="22" r="4.5" />
          <circle cx="32" cy="32" r="4.5" />
          <circle cx="22" cy="42" r="4.5" />
          <circle cx="42" cy="42" r="4.5" />
        </g>
      </>
    ),
  },
  limbo: {
    colour: '#f0569b',
    plate: '#99255c',
    box: '0 0 64 64',
    art: (
      <>
        <path d="M8 52 26 34l10 8 18-24" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M40 12h18v18z" fill="#fff" />
      </>
    ),
  },
  wheel: {
    colour: '#2bbd84',
    plate: '#11694a',
    box: '0 0 64 64',
    art: (
      <>
        <circle cx="32" cy="34" r="24" fill="#fff" />
        <path d="M32 34V10a24 24 0 0 1 21 12zM32 34l21 12a24 24 0 0 1-21 12zM32 34 11 46a24 24 0 0 1 0-24z" fill="#157a56" />
        <circle cx="32" cy="34" r="7" fill="#ffd166" />
        <path d="M26 3h12l-6 11z" fill="#ffd166" />
      </>
    ),
  },
  keno: {
    colour: '#e0ab22',
    plate: '#7d5c08',
    box: '0 0 64 64',
    art: (
      <>
        <g fill="#fff">
          <rect x="8" y="8" width="21" height="21" rx="6" />
          <rect x="35" y="35" width="21" height="21" rx="6" />
        </g>
        <g fill="#5c4506">
          <rect x="35" y="8" width="21" height="21" rx="6" />
          <rect x="8" y="35" width="21" height="21" rx="6" />
        </g>
      </>
    ),
  },
  blackjack: {
    colour: '#4a6a9c',
    plate: '#1f3354',
    box: '0 0 64 64',
    art: (
      <>
        <rect x="8" y="12" width="28" height="40" rx="5" fill="#cfd9ea" transform="rotate(-10 22 32)" />
        <rect x="26" y="12" width="28" height="40" rx="5" fill="#fff" transform="rotate(8 40 32)" />
        <path d="M41 22c5 6 9 8 8 13-1 4-6 4-7 1l1 6h-5l2-6c-2 3-7 2-7-2 0-5 5-6 8-12z" fill="#141821" />
      </>
    ),
  },
  baccarat: {
    colour: '#dc4560',
    plate: '#8d1f35',
    box: '0 0 64 64',
    art: (
      <>
        <rect x="8" y="12" width="28" height="40" rx="5" fill="#f5d6dc" transform="rotate(-10 22 32)" />
        <rect x="26" y="12" width="28" height="40" rx="5" fill="#fff" transform="rotate(8 40 32)" />
        <path d="M41 21l8 11-9 12-8-12z" fill="#e0314f" />
      </>
    ),
  },
};
