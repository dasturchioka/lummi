'use client';

import { useId, useState } from 'react';
import { cn } from '@/lib/utils';

export type Tab = { id: string; label: string; content: React.ReactNode };

/** The popup's tabs. Every panel stays mounted, so what it loaded and opened survives a switch. */
export function OrderTabs({ tabs, initial }: { tabs: Tab[]; initial: string }) {
  const [active, setActive] = useState(initial);
  const base = useId();
  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = tabs.findIndex((x) => x.id === active);
    const next = tabs[(i + step + tabs.length) % tabs.length]!;
    setActive(next.id);
    document.getElementById(`${base}tab-${next.id}`)?.focus();
  };
  return (
    <div className="grid min-w-0 content-start gap-3">
      <div role="tablist" onKeyDown={move} className="flex gap-1 rounded-card bg-card p-1">
        {tabs.map((x) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            id={`${base}tab-${x.id}`}
            aria-selected={x.id === active}
            aria-controls={`${base}panel-${x.id}`}
            tabIndex={x.id === active ? 0 : -1}
            onClick={() => setActive(x.id)}
            className={cn(
              'min-h-10 flex-1 cursor-pointer rounded-button px-2 text-sm font-semibold transition-colors duration-150',
              x.id === active
                ? 'bg-field text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {x.label}
          </button>
        ))}
      </div>
      {tabs.map((x) => (
        <div
          key={x.id}
          role="tabpanel"
          id={`${base}panel-${x.id}`}
          aria-labelledby={`${base}tab-${x.id}`}
          hidden={x.id !== active}
          className={cn('gap-3', x.id === active && 'grid')}
        >
          {x.content}
        </div>
      ))}
    </div>
  );
}
