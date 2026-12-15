'use client';

import type { StaffDto } from '@lummi/contracts';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/prefs-switches';
import { SignOutButton } from '@/components/sign-out-button';
import type { AdminMessages } from '@/lib/i18n';
import type { Theme } from '@/lib/theme';
import { GROUP_ICONS, isCurrent, navFor, type NavItem } from '@/lib/nav';
import { cn } from '@/lib/utils';

type GroupKey = keyof typeof GROUP_ICONS;

/**
 * The panel menu: sections grouped by job in collapsible groups, the active one in a Graphite
 * fill (as a selected chip in the Mini App). Captioned groups are plain rows. One group is open at a time: the one that owns the
 * current page opens by itself, and opening another closes it. Sections a later ticket has not built yet stay listed in Muted Ink with a «скоро»
 * tag and are not links, so the panel's shape is clear from day one (a hover title alone would
 * say nothing on touch).
 */
export function PanelNav({
  role,
  t,
  onNavigate,
}: {
  role: StaffDto['role'];
  t: AdminMessages;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const ref = useRef<HTMLElement>(null);
  const groups = navFor(role);
  const current = groups.find((g) => !g.caption && g.items.some((i) => isCurrent(i, pathname)))
    ?.key as GroupKey | undefined;
  const [open, setOpen] = useState<GroupKey | null>(current ?? null);
  // moving to another group's page opens that group (state adjusted during render, not in an effect)
  const [seen, setSeen] = useState(current);
  if (seen !== current) {
    setSeen(current);
    setOpen(current ?? null);
  }
  // an open group can overflow a short phone: keep the current section in view
  useEffect(() => {
    ref.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [pathname]);

  // 40 px rows in the sheet, 36 px in the desktop sidebar
  const row =
    'flex h-10 w-full items-center gap-2.5 rounded-button px-3 text-sm select-none lg:h-9';

  const caption =
    'px-3 pb-1 text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase';

  const item = (entry: NavItem) => {
    const { key, icon: Icon, href } = entry;
    const label = t.nav[key];
    const icon = <Icon className="size-[18px] shrink-0" strokeWidth={1.5} aria-hidden />;
    if (!href) {
      return (
        <li key={key}>
          <span
            aria-disabled="true"
            title={t.nav.soon}
            className={cn(row, 'cursor-default text-muted-foreground')}
          >
            {icon}
            <span className="min-w-0 truncate">{label}</span>
            <span className="ml-auto shrink-0 text-xs text-muted-foreground">{t.nav.soonTag}</span>
          </span>
        </li>
      );
    }
    const active = isCurrent(entry, pathname);
    return (
      <li key={key}>
        <Link
          href={href}
          onClick={onNavigate}
          aria-current={active ? 'page' : undefined}
          className={cn(
            row,
            'font-medium transition-colors duration-150',
            active
              ? 'bg-primary font-semibold text-primary-foreground'
              : 'text-foreground hover:bg-field active:bg-field',
          )}
        >
          {icon}
          <span className="min-w-0 truncate">{label}</span>
        </Link>
      </li>
    );
  };

  return (
    <nav ref={ref} aria-label={t.nav.label} className="grid gap-0.5">
      {groups.map((group, index) => {
        const { key, items } = group;
        const gap = index > 0 && 'mt-4';
        if (group.caption) {
          return (
            <div key={key} className={cn(gap)}>
              <p className={caption}>{t.nav.groups[key]}</p>
              <ul className="grid gap-0.5">{items.map(item)}</ul>
            </div>
          );
        }
        const id = `nav-group-${key}`;
        const groupKey = key as GroupKey;
        const Icon = GROUP_ICONS[groupKey];
        const isOpen = open === groupKey;
        return (
          <div key={key} className={cn(group.heading && gap)}>
            {group.heading && <p className={caption}>{t.nav.groups[group.heading]}</p>}
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={id}
              onClick={() => setOpen(isOpen ? null : groupKey)}
              className={cn(
                row,
                'cursor-pointer font-medium transition-colors duration-150 hover:bg-field active:bg-field',
              )}
            >
              <Icon className="size-[18px] shrink-0" strokeWidth={1.5} aria-hidden />
              <span className="min-w-0 truncate">{t.nav.groups[key]}</span>
              <ChevronDown
                className={cn(
                  'ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-200',
                  isOpen && 'rotate-180',
                )}
                strokeWidth={1.5}
                aria-hidden
              />
            </button>
            <div
              id={id}
              inert={!isOpen}
              className={cn(
                'grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none',
                isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
              )}
            >
              <div className="overflow-hidden">
                <ul className="my-1 ml-[21px] grid gap-0.5 border-l border-border pl-2">
                  {items.map(item)}
                </ul>
              </div>
            </div>
          </div>
        );
      })}
    </nav>
  );
}

/**
 * The scrolling menu with the account pinned under it. The hairline above the account appears
 * only while menu items scroll underneath it.
 */
export function NavScroller({
  children,
  footer,
  className,
  footerClassName,
}: {
  children: React.ReactNode;
  footer: React.ReactNode;
  className?: string;
  footerClassName?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [under, setUnder] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setUnder(el.scrollHeight - el.scrollTop - el.clientHeight > 1);
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, []);
  return (
    <>
      <div ref={ref} className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain', className)}>
        {children}
      </div>
      <div
        className={cn(
          'border-t pt-3 transition-colors duration-150',
          under ? 'border-border' : 'border-transparent',
          footerClassName,
        )}
      >
        {footer}
      </div>
    </>
  );
}

/** Who is signed in, the theme and sign-out: the foot of the sidebar and of the menu sheet. */
export function PanelAccount({
  member,
  theme,
  t,
}: {
  member: StaffDto;
  theme: Theme;
  t: AdminMessages;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 pl-3">
      <Avatar name={member.name} photo={member.photo} />
      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate text-sm font-semibold" title={member.name}>
          {member.name}
        </p>
        <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
          {t.roles[member.role]}
        </p>
      </div>
      <div className="-mr-1 flex shrink-0 items-center">
        <ThemeToggle theme={theme} labels={t.theme} />
        <SignOutButton label={t.nav.signOut} />
      </div>
    </div>
  );
}

/** The wordmark home link; 14 px tall (105 px wide, above the 80 px minimum) beside RU/UZ. */
export function HomeLogo({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      href="/"
      onClick={onNavigate}
      className="inline-flex h-11 shrink-0 items-center rounded-button px-3"
      aria-label="LUMMI."
    >
      <Logo className="h-3.5" />
    </Link>
  );
}
