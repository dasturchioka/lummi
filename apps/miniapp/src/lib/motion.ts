import type { AnyRouter } from '@tanstack/react-router';
import { startPageMotion } from './page-motion';
import { pageMotionSupported } from './page-moving';
import { startReveal } from './reveal';

/** Page transitions and content on scroll, in one chunk fetched while the opening plays. */
export function startMotion(router: AnyRouter): void {
  startReveal();
  if (pageMotionSupported()) startPageMotion(router);
}
