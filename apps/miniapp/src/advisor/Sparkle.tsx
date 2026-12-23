/**
 * The ✦ mark of the advisor: a four-point star with a small one beside it, filled with the colour
 * of the text around it. The only filled glyph in the app: it is a mark, not an icon.
 */
export function Sparkle({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M10.5 3c.8 5.2 3 7.5 8 8.5-5 1-7.2 3.3-8 8.5-.8-5.2-3-7.5-8-8.5 5-1 7.2-3.3 8-8.5z" />
      <path d="M19 2.5c.25 1.6.9 2.25 2.5 2.5-1.6.25-2.25.9-2.5 2.5-.25-1.6-.9-2.25-2.5-2.5 1.6-.25 2.25-.9 2.5-2.5z" />
    </svg>
  );
}
