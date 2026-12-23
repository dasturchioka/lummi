import type { AnyRouter } from '@tanstack/react-router';
import { TABS } from '../ui/TabBar';

/*
 * Page transitions (DESIGN.md «Page transitions»), on the browser's View Transitions. The router
 * asks `pageMotion` for the kind of move just before it changes the screen; the kind becomes a view
 * transition type, and page-motion.css animates by it:
 *
 * - `page-push` / `page-pop`: deeper slides in from the right, back slides out to it;
 * - `page-tab`: between tabs, a quick fade (it happens too often for movement);
 * - `page-bottle`: a fragrance opened from its card, or closed back to it: the bottle travels.
 *
 * A webview without view transition types keeps the block-by-block entrance of `Screen` alone.
 * Loaded after the first screen (main.tsx), so it weighs nothing on the opening.
 */

/** The longest page transition, ms: what replaces the screen's content must wait for it. */
export const PAGE_MS = 360;
const NAME = 'flakon';

interface Place {
  pathname: string;
  state: { __TSR_index?: number };
}
export type PageMove = 'page-push' | 'page-pop' | 'page-tab';

const TAB_PATHS: string[] = TABS.map((t) => t.to);
/** The advisor page has its own opening (it grows out of its button). */
const OWN_MOTION = /\/advisor$/;

export function moveBetween(from: Place | undefined, to: Place): PageMove | null {
  // the first screen, and a filter or a search typed into the same screen
  if (!from || from.pathname === to.pathname) return null;
  if (OWN_MOTION.test(from.pathname) || OWN_MOTION.test(to.pathname)) return null;
  if (TAB_PATHS.includes(from.pathname) && TAB_PATHS.includes(to.pathname)) return 'page-tab';
  const step = (to.state.__TSR_index ?? 0) - (from.state.__TSR_index ?? 0);
  if (step < 0) return 'page-pop';
  // a tab reached without history behind it (a deep link's back) is still the way out
  if (step === 0 && TAB_PATHS.includes(to.pathname)) return 'page-pop';
  return 'page-push';
}

const slugOf = (path: string) => /^\/p\/([^/]+)$/.exec(path)?.[1];
let tapY = 0;
let named: HTMLElement[] = [];
/** The fragrance travelling, and where the new screen shows it. */
let travelling: { slug: string; at: 'hero' | 'card' } | null = null;
/** The tapped card's photo, already in memory: the product page starts from it, not from a blank. */
let carried: { slug: string; src: string } | null = null;

export const carriedPhoto = (slug: string): string | undefined =>
  carried?.slug === slug ? carried.src : undefined;

function find(slug: string, at: 'hero' | 'card'): HTMLElement | null {
  const inView = [
    ...document.querySelectorAll<HTMLElement>(`[data-flakon-${at}="${CSS.escape(slug)}"]`),
  ].filter((el) => {
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 && r.bottom > 40 && r.top < innerHeight - 40 && r.right > 0 && r.left < innerWidth
    );
  });
  // the same fragrance may be in two rails: the one nearest the finger
  const far = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return Math.abs((r.top + r.bottom) / 2 - tapY);
  };
  return inView.sort((a, b) => far(a) - far(b))[0] ?? null;
}

function name(el: HTMLElement) {
  el.style.viewTransitionName = NAME;
  named.push(el);
}
function unname() {
  for (const el of named) el.style.viewTransitionName = '';
  named = [];
}

/** The router's `defaultViewTransition` types: called while the old screen is still up. */
export function pageMotion(info: { fromLocation?: Place; toLocation: Place }): string[] | false {
  unname();
  travelling = null;
  const { fromLocation: from, toLocation: to } = info;
  const move = moveBetween(from, to);
  if (!move || !from) return false;

  const opened = slugOf(to.pathname);
  const closed = slugOf(from.pathname);
  const slug = move === 'page-push' ? opened : move === 'page-pop' ? closed : undefined;
  if (!slug) return [move];
  const old = find(slug, move === 'page-push' ? 'card' : 'hero');
  if (move === 'page-push') {
    const src = old?.querySelector('img')?.currentSrc;
    carried = src ? { slug, src } : null;
  }
  if (!old) return [move];
  name(old);
  travelling = { slug, at: move === 'page-push' ? 'hero' : 'card' };
  return ['page-bottle', move];
}

export function startPageMotion(router: AnyRouter): void {
  router.update({ ...router.options, defaultViewTransition: { types: pageMotion } });
  addEventListener('pointerdown', (e) => (tapY = e.clientY), { capture: true, passive: true });
  // the bottle is named on the new screen once that is up and scrolled to its place
  router.subscribe('onRendered', () => {
    if (!travelling) return;
    unname();
    const el = find(travelling.slug, travelling.at);
    travelling = null;
    if (el) name(el);
  });
}
