/**
 * View transitions that know their type. Without types the router would cross-fade every search and
 * filter change too, so such a webview gets no page transitions at all.
 */
export const pageMotionSupported = (): boolean =>
  !!window.CSS?.supports?.('selector(:active-view-transition-type(a))');

/** A page transition (page-motion.ts) is running, or about to capture the new screen. */
export const pageMoving = (): boolean =>
  pageMotionSupported() &&
  document.documentElement.matches(
    ':active-view-transition-type(page-push, page-pop, page-tab, page-bottle)',
  );
