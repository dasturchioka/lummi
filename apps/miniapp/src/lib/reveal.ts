/*
 * Content comes in as it is reached (DESIGN.md «Content on scroll»): each piece of a screen (a
 * heading, a banner, one card of a grid) waits unseen until a fifth of it is on screen, then rises
 * into place. The pieces are read from the rendered page, so a screen needs no markup for it.
 *
 * The hidden state is a paused animation, never a style: without this script nothing is hidden, and
 * a finished piece keeps no trace. Reduced motion never starts it.
 */
import { pageMoving } from './page-moving';

/** How much of a piece must be on screen (or, for a tall one, of the screen covered by it). */
const SHARE = 0.2;
const DURATION = 1100;
/** Pieces that arrive together follow each other. */
const STEP = 140;
const MAX_STEPS = 6;
/** Under the opening the name leaves first; the content follows it. */
const AFTER_NAME = 600;
/** What the floating tab bar covers at the bottom: a card behind it is not on screen yet. */
const TAB_BAR = 88;
/** A change this small (a hint, a counter) is no new content. */
const MIN_HEIGHT = 32;

/** One piece, however tall. */
const WHOLE = 'li, figure, img, svg, button, a, p, h1, h2, h3, form, .bg-card, [data-flakon-hero]';
/** Screens whose content has a choreography of its own. */
const OWN_MOTION = /^\/(dev\/)?(advisor|picker)$/;
const OURS = new Set(['screen-in', 'screen-fade', 'rise-in']);

const waiting = new Map<Element, Animation>();
const done = new WeakSet<Element>();
const visited = new Set<string>();
let io: IntersectionObserver | null = null;
let held = false;

function pieces(el: Element, out: HTMLElement[] = []): HTMLElement[] {
  if (!(el instanceof HTMLElement) || el.hasAttribute('data-chrome') || done.has(el)) return out;
  const { position, display } = getComputedStyle(el);
  if (display === 'none' || position === 'fixed' || position === 'sticky') return out;
  const whole = el.matches(WHOLE) || el.childElementCount === 0;
  const tall = el.offsetHeight > innerHeight * 0.5;
  if (!whole && (tall || display === 'contents' || el.querySelector('.sticky, [data-chrome]'))) {
    for (const child of el.children) pieces(child, out);
    return out;
  }
  // a skeleton is not content: what replaces it is
  if (el.offsetHeight === 0) return out;
  if (el.matches('[data-skeleton]') || el.querySelector('[data-skeleton]:not([data-flakon-hero])'))
    return out;
  // an element with an entrance of its own keeps it
  const own = el
    .getAnimations()
    .some((a) => a instanceof CSSAnimation && !OURS.has(a.animationName));
  if (!own) out.push(el);
  return out;
}

/** Inside a piece already shown, or in a part that stays put (a sticky header, the dock). */
function settled(node: HTMLElement): boolean {
  for (let up = node.parentElement; up && !up.matches('.screen-enter'); up = up.parentElement)
    if (done.has(up) || /sticky|fixed/.test(getComputedStyle(up).position)) return true;
  return false;
}

const inView = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < innerHeight;
};

function hold(els: HTMLElement[]) {
  for (const el of els) {
    done.add(el);
    const a = el.animate(
      [
        { opacity: 0, transform: 'translateY(28px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: DURATION, easing: 'cubic-bezier(0.25, 0.6, 0.3, 1)', fill: 'backwards' },
    );
    a.pause();
    waiting.set(el, a);
    if (!held) io?.observe(el);
  }
}

function watch() {
  io?.disconnect();
  for (const el of waiting.keys()) if (!el.isConnected) waiting.delete(el);
  const bottom = document.querySelector('[data-tabbar]') ? TAB_BAR : 0;
  io = new IntersectionObserver(
    (entries) => {
      let step = 0;
      for (const e of entries) {
        const enough =
          e.intersectionRatio >= SHARE || e.intersectionRect.height >= innerHeight * SHARE;
        // scrolled past in one flick: it is simply there on the way back
        const passed = !e.isIntersecting && e.boundingClientRect.bottom < 0;
        const a = waiting.get(e.target);
        if (!a || !(enough || passed)) continue;
        waiting.delete(e.target);
        io?.unobserve(e.target);
        if (passed) a.cancel();
        else {
          a.effect?.updateTiming({ delay: Math.min(step++, MAX_STEPS) * STEP });
          a.play();
        }
      }
    },
    { threshold: [0, 0.1, SHARE, 0.4, 0.6], rootMargin: `0px 0px -${bottom}px 0px` },
  );
  if (!held) for (const el of waiting.keys()) io.observe(el);
}

/** A screen has just been put up. */
function arrive(main: Element) {
  if (OWN_MOTION.test(location.pathname)) return;
  watch();
  const type = (t: string) =>
    pageMoving() && document.documentElement.matches(`:active-view-transition-type(${t})`);
  const all = [...main.children].flatMap((c) => pieces(c));
  const first = !visited.has(location.pathname);
  visited.add(location.pathname);
  // back: everything is where it was left. Deeper: the slide brings what is in view. A tab seen
  // before: only what is still below plays, a tab is opened too often for more.
  const still = type('page-pop') ? all : type('page-push') || !first ? all.filter(inView) : [];
  for (const el of still) done.add(el);
  hold(all.filter((el) => !done.has(el)));
}

export function startReveal(): void {
  const root = document.getElementById('root');
  if (!root || typeof IntersectionObserver === 'undefined' || !root.animate) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const html = document.documentElement;
  html.dataset.reveal = '';

  // under the opening the first screen waits; it plays as that lifts
  held = 'splash' in html.dataset;
  if (held)
    addEventListener(
      'lummi:lift',
      () =>
        setTimeout(() => {
          held = false;
          for (const el of waiting.keys()) io?.observe(el);
        }, AFTER_NAME),
      { once: true },
    );

  const up = root.querySelector('.screen-enter');
  if (up && held) arrive(up);

  new MutationObserver((changes) => {
    for (const { addedNodes } of changes)
      for (const node of addedNodes) {
        if (!(node instanceof HTMLElement) || !node.isConnected) continue;
        const main = node.matches('.screen-enter') ? node : node.querySelector('.screen-enter');
        if (main) {
          arrive(main);
          continue;
        }
        // content that arrives later; inside a piece already shown it is a change, not an arrival
        if (OWN_MOTION.test(location.pathname) || !node.closest('.screen-enter')) continue;
        if (node.offsetHeight >= MIN_HEIGHT && !settled(node)) hold(pieces(node));
      }
  }).observe(root, { childList: true, subtree: true });
}
