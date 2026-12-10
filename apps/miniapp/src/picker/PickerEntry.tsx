import { Link } from '@tanstack/react-router';
import { ChevronIcon } from '../ui/icons-core';
import { BottleIcon } from '../ui/icons';
import { usePickerText, useMyPicker } from './queries';

/**
 * «Подобрать аромат» on Home (`card`: a white card under the search) and in the catalog (`row`: a
 * slimmer line above the filters). Nothing while the picker is off, still loading or failed to
 * load: the entry never shows an error of its own.
 */
export function PickerEntry({ variant }: { variant: 'card' | 'row' }) {
  const t = usePickerText();
  const { data } = useMyPicker();
  if (!data?.enabled) return null;
  const card = variant === 'card';
  return (
    <Link
      to="/picker"
      data-testid={`picker-entry-${variant}`}
      className={`flex min-h-14 items-center gap-3 rounded-card bg-card px-4 text-ink transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.99] ${
        card ? 'py-3.5' : 'py-2.5'
      }`}
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-pill bg-block text-ink">
        <BottleIcon size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="type-row block font-semibold text-balance">{t.entry.title}</span>
        {card ? <span className="type-small mt-0.5 block text-muted">{t.entry.sub}</span> : null}
      </span>
      <ChevronIcon size={18} />
    </Link>
  );
}
