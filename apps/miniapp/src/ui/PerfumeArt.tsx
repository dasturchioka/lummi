/**
 * The colourful flacon of the advisor's entry (Home, Catalog): a bottle with a scent cloud of fruit,
 * flower and leaf around it, drawn here so it is sharp at any size and costs no request. No brand's
 * bottle: our own shape.
 */
export function PerfumeArt({ size = 52, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
      data-testid="perfume-art"
    >
      <circle cx="60" cy="60" r="58" fill="#f6dfd3" />
      {/* leaf, flower, citrus */}
      <path d="M14 70C10 50 24 42 38 44c0 18-10 28-24 26Z" fill="#6f9a5c" />
      <path d="M18 66 34 49" stroke="#c6dcb4" strokeWidth="2.5" strokeLinecap="round" />
      <g fill="#e8607a">
        <circle cx="91" cy="37" r="9" />
        <circle cx="103" cy="45" r="9" />
        <circle cx="99" cy="59" r="9" />
        <circle cx="84" cy="59" r="9" />
        <circle cx="80" cy="45" r="9" />
      </g>
      <circle cx="91.5" cy="49" r="7" fill="#ffd25c" />
      <circle cx="94" cy="88" r="16" fill="#f59e2c" />
      <circle cx="94" cy="88" r="11.5" fill="#ffd27a" />
      <path d="M94 77v22M83 88h22M86 80l16 16M102 80 86 96" stroke="#f59e2c" strokeWidth="1.8" />
      {/* bottle */}
      <ellipse cx="54" cy="108" rx="30" ry="5" fill="#000" opacity="0.08" />
      <rect x="44" y="20" width="22" height="20" rx="4" fill="#2a2a2a" />
      <rect x="49" y="39" width="12" height="9" fill="#bdb3a3" />
      <rect x="28" y="46" width="54" height="60" rx="14" fill="#fff" />
      <path d="M32 68h46v22a12 12 0 0 1-12 12H44a12 12 0 0 1-12-12Z" fill="#f4b04a" />
      <path d="M32 68c8-5 15 4 23 0s15-4 23 0v5c-8-4-15-4-23 0s-15-5-23 0Z" fill="#ffd27a" />
      <rect x="36" y="53" width="6" height="42" rx="3" fill="#fff" opacity="0.75" />
      {/* sparkles */}
      <path d="M26 17c2 7 4 9 11 11-7 2-9 4-11 11-2-7-4-9-11-11 7-2 9-4 11-11Z" fill="#f59e2c" />
      <path d="M78 12c1 4 3 6 7 7-4 1-6 3-7 7-1-4-3-6-7-7 4-1 6-3 7-7Z" fill="#e8607a" />
    </svg>
  );
}
