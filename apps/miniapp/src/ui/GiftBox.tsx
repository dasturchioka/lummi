/**
 * The colourful gift box of the places that give something (referral, birthday, certificate): a
 * white box with a red ribbon and bow, drawn here so it is sharp at any size and costs no request.
 * The line `GiftIcon` stays where a gift is only named.
 */
export function GiftBox({ size = 40, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
      data-testid="gift-box"
    >
      <ellipse cx="60" cy="108" rx="46" ry="8" fill="#000" opacity="0.07" />
      {/* body */}
      <path d="M20 65.6 60 82v30L20 94Z" fill="#ebe8e4" />
      <path d="M60 82 100 65.6V94L60 112Z" fill="#d5d1cc" />
      <path d="M34 71.4 46 76.3v30.3L34 101.2Z" fill="#c81e26" />
      <path d="M74 76.3 86 71.4v29.8l-12 5.4Z" fill="#a3161d" />
      {/* lid */}
      <path d="M16 52 60 70v12L16 64Z" fill="#f4f2ef" />
      <path d="M60 70 104 52v12L60 82Z" fill="#dedad5" />
      <path d="M60 34 104 52 60 70 16 52Z" fill="#fff" stroke="#e2ded9" strokeWidth="1" />
      <path d="M34 59.4 78 41.4l10 4.1-42 18.8Z" fill="#dc2a31" />
      <path d="M32 45.5l10-4.1 44 18-10 4.1Z" fill="#dc2a31" />
      <path d="M34 59.4 46 64.3v12L34 71.4Z" fill="#c81e26" />
      <path d="M74 64.3 86 59.4v12l-12 4.9Z" fill="#a3161d" />
      {/* bow: tails, loops with their shade, the knot */}
      <path d="M58 50 34 58l8 1 2 7 18-13Z" fill="#b51b22" />
      <path d="m62 50 24 8-8 1-2 7-18-13Z" fill="#b51b22" />
      <path d="M60 49C50 20 22 20 24 36c2 13 22 17 36 13Z" fill="#dc2a31" />
      <path d="M60 49c10-29 38-29 36-13-2 13-22 17-36 13Z" fill="#dc2a31" />
      <path d="M54 46C46 30 32 28 32 36s12 12 22 10Z" fill="#8f1118" />
      <path d="M66 46c8-16 22-18 22-10s-12 12-22 10Z" fill="#8f1118" />
      <rect x="52" y="41" width="16" height="14" rx="6" fill="#e8343b" />
    </svg>
  );
}
