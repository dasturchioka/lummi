import { Link } from '@tanstack/react-router';
import { advisorMessages } from '@lummi/i18n/advisor';
import { usePrefs } from '../lib/prefs';
import { useAdvisor } from './queries';
import { Sparkle } from './Sparkle';

/**
 * The floating ✦ on Home and in the catalog: opens the advisor chat. Nothing while the advisor is
 * off, still loading or failed to load: the button never shows an error of its own. Always
 * Graphite with a Sage star, whichever theme, like the tab bar it floats above. It sits clear of the
 * tab bar and of the 520 px column's edge on a wide window.
 */
export default function AdvisorFab() {
  const { language } = usePrefs();
  const { data } = useAdvisor();
  if (!data?.enabled) return null;
  return (
    <Link
      to="/advisor"
      aria-label={advisorMessages[language].advisor.fab}
      data-testid="advisor-fab"
      className="fixed z-30 grid size-14 place-items-center rounded-pill bg-bar text-sage shadow-[0_8px_24px_rgba(42,42,42,0.22),inset_0_0_0_1px_rgba(154,165,146,0.4)] transition-[scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.94] motion-safe:animate-[fade-in_0.24s_ease-out]"
      style={{
        right: 'max(16px, calc((100vw - 520px) / 2 + 16px), var(--safe-r, 0px))',
        bottom: 'calc(var(--tabbar-h) + var(--tabbar-inset) + var(--safe-b, 0px) + 16px)',
      }}
    >
      <Sparkle size={26} />
    </Link>
  );
}
