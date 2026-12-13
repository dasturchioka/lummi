import type { ReactNode } from 'react';

/**
 * The little pictures of the type chips: one flacon shape per type, in the brandbook colours only
 * (Milk, Stone, Graphite, Sage). Each fills the chip's round slot with its own ground, so it reads
 * the same on a white chip, on the selected Graphite one and in the dark theme.
 */
const MILK = '#f5f2ec';
const STONE = '#cfc6b8';
const GRAPHITE = '#2a2a2a';
const SAGE = '#9aa592';

function Art({ ground, children }: { ground: string; children: ReactNode }) {
  return (
    <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
      <circle cx="15" cy="15" r="15" fill={ground} />
      {children}
    </svg>
  );
}

export const TYPE_ART = {
  // three flacons together
  all: (
    <Art ground={STONE}>
      <rect x="5.5" y="13" width="7" height="11" rx="2" fill={SAGE} />
      <rect x="7.5" y="10" width="3" height="3" fill={GRAPHITE} />
      <rect x="17.5" y="14" width="7" height="10" rx="3.5" fill="#fff" />
      <rect x="19.5" y="11" width="3" height="3" fill={GRAPHITE} />
      <rect x="11" y="10" width="8" height="15" rx="2" fill={MILK} />
      <path d="M11 18h8v5a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2Z" fill={GRAPHITE} />
      <rect x="13" y="6" width="4" height="4" rx="1" fill={GRAPHITE} />
    </Art>
  ),
  // square shoulders
  homme: (
    <Art ground={SAGE}>
      <rect x="11.5" y="4.5" width="7" height="5.5" rx="1" fill={GRAPHITE} />
      <rect x="7.5" y="10" width="15" height="15.5" rx="2.5" fill={MILK} />
      <path d="M9 17h12v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 9 22.5Z" fill={GRAPHITE} />
      <rect x="10" y="11.5" width="1.6" height="9" rx=".8" fill="#fff" />
    </Art>
  ),
  // a round flacon with a bow
  femme: (
    <Art ground={STONE}>
      <circle cx="15" cy="18" r="8.5" fill="#fff" />
      <path d="M8 18.5c4-2 5 2 8 .5s4-1.500 6-.5a7 7 0 0 1-14 0Z" fill={SAGE} />
      <rect x="13" y="7.5" width="4" height="3" fill={GRAPHITE} />
      <path
        d="M15 7C11 2.500 8 5 9 7s4 1.500 6 0ZM15 7c4-4.500 7-2 6 0s-4 1.500-6 0Z"
        fill={GRAPHITE}
      />
    </Art>
  ),
  // the two side by side
  unisex: (
    <Art ground={SAGE}>
      <rect x="6" y="11" width="10" height="14" rx="2" fill={MILK} />
      <rect x="8.500" y="7" width="5" height="4" rx="1" fill={GRAPHITE} />
      <circle cx="19.500" cy="19" r="6" fill="#fff" />
      <path d="M14 19.500h11a5.500 5.500 0 0 1-11 0Z" fill={STONE} />
      <rect x="18" y="10" width="3" height="3.500" rx="1" fill={GRAPHITE} />
    </Art>
  ),
  // a box with a ribbon
  sets: (
    <Art ground={STONE}>
      <rect x="7" y="13" width="16" height="11.500" rx="1.500" fill={MILK} />
      <rect x="6" y="10" width="18" height="4.500" rx="1" fill="#fff" />
      <rect x="13.500" y="10" width="3" height="14.500" fill={SAGE} />
      <path d="M15 10c-4-5-8-2-5 0Zm0 0c4-5 8-2 5 0Z" fill={SAGE} />
    </Art>
  ),
};
