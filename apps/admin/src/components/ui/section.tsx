import * as React from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const headingClass = 'font-display text-[13px] leading-[1.35] tracking-[0.2em] uppercase';

/**
 * A card per part of a form, headed in the DESIGN.md Section role (Tenor caps, 13 px). An
 * optional small control (a RU / UZ switch) sits at the right end of the heading's line.
 */
export function Section({
  title,
  action,
  icon,
  className,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  /** A 1.5 px line icon on a small Stone disc before the title (the empty-state disc, scaled down). */
  icon?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const heading = icon ? (
    <div className="flex items-center gap-3">
      <span
        aria-hidden
        className="grid size-9 shrink-0 place-items-center rounded-full bg-stone text-foreground [&>svg]:size-[18px]"
      >
        {icon}
      </span>
      <h2 className={headingClass}>{title}</h2>
    </div>
  ) : (
    <h2 className={headingClass}>{title}</h2>
  );
  return (
    <Card className={cn('grid scroll-mt-24 content-start gap-5 p-4 sm:p-6', className)}>
      {action ? (
        <div className="flex min-h-8 items-center justify-between gap-3">
          {heading}
          {action}
        </div>
      ) : (
        heading
      )}
      {children}
    </Card>
  );
}
