import { useEffect, useRef, useState } from 'react';
import { RefreshIcon } from '../ui/icons';
import { useAdvisorText } from './queries';
import './advisor.css';

/** «⋯» in the header: one action, «Новый разговор». Closes on a tap outside, on Escape and on the choice. */
export function Menu({ onReset, disabled }: { onReset: () => void; disabled: boolean }) {
  const a = useAdvisorText();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-label={a.menu}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        data-testid="advisor-menu"
        className="grid size-11 place-items-center rounded-pill text-ink transition-[background-color,scale] duration-150 hover:bg-field active:scale-95 active:bg-field"
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5.5" cy="12" r="1.5" />
          <circle cx="12" cy="12" r="1.5" />
          <circle cx="18.5" cy="12" r="1.5" />
        </svg>
      </button>
      {open ? (
        <div
          role="menu"
          className="advisor-menu absolute top-12 right-0 z-30 min-w-[210px] rounded-card bg-card p-1 shadow-[0_10px_30px_rgba(42,42,42,0.16),inset_0_0_0_1px_var(--c-line)]"
        >
          <button
            type="button"
            role="menuitem"
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              onReset();
            }}
            data-testid="advisor-reset"
            className="type-row flex min-h-11 w-full items-center gap-3 rounded-btn px-3 text-left text-ink transition-colors duration-150 enabled:active:bg-field disabled:text-muted"
          >
            <RefreshIcon size={18} />
            {a.reset}
          </button>
        </div>
      ) : null}
    </div>
  );
}
