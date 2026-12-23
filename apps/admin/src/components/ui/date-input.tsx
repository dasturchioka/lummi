'use client';

import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

const COPY = {
  ru: {
    months: 'Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь',
    weekdays: 'Пн Вт Ср Чт Пт Сб Вс',
    pick: 'Выберите дату',
    today: 'Сегодня',
    clear: 'Очистить',
    prev: 'Предыдущий месяц',
    next: 'Следующий месяц',
  },
  uz: {
    months: 'Yanvar Fevral Mart Aprel May Iyun Iyul Avgust Sentabr Oktabr Noyabr Dekabr',
    weekdays: 'Du Se Ch Pa Ju Sh Ya',
    pick: 'Sanani tanlang',
    today: 'Bugun',
    clear: 'Tozalash',
    prev: 'Oldingi oy',
    next: 'Keyingi oy',
  },
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (value: string) => new Date(`${value}T00:00:00Z`);
/** Today as the shop sees it. */
const tashkentToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date());

/** The 6 weeks, Monday first, that hold the month of `month` (`YYYY-MM`). */
export function monthDays(month: string): string[] {
  const first = utc(`${month}-01`);
  const lead = (first.getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) =>
    iso(new Date(first.getTime() + (i - lead) * 86_400_000)),
  );
}

function shift(month: string, by: number) {
  const d = utc(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return iso(d).slice(0, 7);
}

export function useLanguage() {
  const [language, setLanguage] = React.useState<'ru' | 'uz'>('ru');
  React.useEffect(() => {
    if (document.documentElement.lang === 'uz') setLanguage('uz');
  }, []);
  return language;
}

/** A native popover under `button` (above it when there is no room), kept inside the window. */
function showUnder(el: HTMLDivElement | null, button: HTMLElement) {
  if (!el?.showPopover) return false;
  el.showPopover();
  const at = button.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = el;
  el.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - w - 8))}px`;
  const below = at.bottom + 6;
  el.style.top = `${below + h > window.innerHeight - 8 ? Math.max(8, at.top - h - 6) : below}px`;
  return true;
}

/** Escape closes an open grid only: caught on `window`, before a dialog around it hears it. */
function useEscape(popover: React.RefObject<HTMLDivElement | null>) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = popover.current;
      if (e.key !== 'Escape' || !el || !isOpen(el)) return;
      e.preventDefault();
      e.stopPropagation();
      el.hidePopover?.();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [popover]);
}

export function isOpen(el: Element) {
  try {
    return el.matches(':popover-open');
  } catch {
    return false; // no popover support (tests)
  }
}

const POPOVER =
  'fixed inset-auto m-0 w-[304px] rounded-card border border-border-strong bg-card p-3 text-foreground';
const NAV = 'grid size-9 cursor-pointer place-items-center rounded-full bg-field';

/** One month of days; `from`..`to` are drawn as picked (the same day twice for a single date). */
function Month({
  language,
  month,
  onMonth,
  from,
  to,
  allowed,
  onPick,
}: {
  language: 'ru' | 'uz';
  /** `YYYY-MM`; empty until the popover is first opened. */
  month: string;
  onMonth: (month: string) => void;
  from: string;
  to: string;
  allowed: (day: string) => boolean;
  onPick: (day: string) => void;
}) {
  const t = COPY[language];
  const shown = month || '2000-01';
  const today = tashkentToday();
  return (
    <>
      <div className="flex items-center justify-between">
        <button
          type="button"
          className={NAV}
          aria-label={t.prev}
          onClick={() => onMonth(shift(shown, -1))}
        >
          <ChevronLeft className="size-4" strokeWidth={1.5} aria-hidden />
        </button>
        <p aria-live="polite" className="text-[15px] font-semibold">
          {t.months.split(' ')[Number(shown.slice(5)) - 1]} {shown.slice(0, 4)}
        </p>
        <button
          type="button"
          className={NAV}
          aria-label={t.next}
          onClick={() => onMonth(shift(shown, 1))}
        >
          <ChevronRight className="size-4" strokeWidth={1.5} aria-hidden />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-7 text-center">
        {t.weekdays.split(' ').map((d) => (
          <span key={d} className="py-1.5 text-xs font-medium text-muted-foreground">
            {d}
          </span>
        ))}
        {month &&
          monthDays(shown).map((day) => {
            const edge = day === from || day === to;
            const between = from !== '' && to !== '' && day > from && day < to;
            return (
              <button
                key={day}
                type="button"
                disabled={!allowed(day)}
                aria-pressed={edge || between}
                aria-current={day === today ? 'date' : undefined}
                aria-label={day.split('-').reverse().join('.')}
                onClick={() => onPick(day)}
                className={cn(
                  'mx-auto grid size-9 cursor-pointer place-items-center rounded-full text-sm tabular-nums transition-colors duration-150 hover:bg-field disabled:cursor-not-allowed disabled:text-faint',
                  !day.startsWith(shown) && 'text-muted-foreground',
                  day === today && 'shadow-[inset_0_0_0_1.5px_var(--sage)]',
                  between && 'bg-field',
                  edge && 'bg-primary font-semibold text-primary-foreground hover:bg-primary',
                )}
              >
                {Number(day.slice(8))}
              </button>
            );
          })}
      </div>
    </>
  );
}

/**
 * The panel's date field: a button showing the day and our own month grid, in place of the
 * browser's calendar. A real (visually hidden) date input keeps the value, so `name`, `required`,
 * `value`/`defaultValue` and `onChange` work as on any input; a picked day is written into it and
 * reaches React as its own change event. The grid is a native popover: above dialogs, closed by
 * Escape or a tap outside.
 */
export function DateInput({
  className,
  onChange,
  ref,
  id,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  'aria-label': label,
  ...props
}: React.ComponentProps<'input'>) {
  const valueId = React.useId();
  const input = React.useRef<HTMLInputElement>(null);
  const popover = React.useRef<HTMLDivElement>(null);
  const [typed, setTyped] = React.useState(String(props.defaultValue ?? ''));
  const value = props.value !== undefined ? String(props.value) : typed;
  const [month, setMonth] = React.useState('');
  const language = useLanguage();
  const t = COPY[language];
  // the node is the truth: a form library writes into it, and a new default (a reset link) must
  // replace what was picked
  const seenDefault = React.useRef(props.defaultValue);
  React.useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    if (seenDefault.current !== props.defaultValue) {
      seenDefault.current = props.defaultValue;
      el.value = String(props.defaultValue ?? '');
    }
    if (el.value !== typed) setTyped(el.value);
  });
  useEscape(popover);
  const attach = (node: HTMLInputElement | null) => {
    input.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };
  const min = props.min === undefined ? '' : String(props.min);
  const max = props.max === undefined ? '' : String(props.max);
  const allowed = (day: string) => (!min || day >= min) && (!max || day <= max);

  const open = (button: HTMLElement) => {
    setMonth((value || tashkentToday()).slice(0, 7));
    showUnder(popover.current, button);
  };

  const pick = (day: string) => {
    const el = input.current;
    if (!el) return;
    // the native setter, so React sees the change and calls onChange
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, day);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    popover.current?.hidePopover?.();
  };

  const today = tashkentToday();

  return (
    <span className="relative block min-w-0">
      <button
        type="button"
        id={id}
        aria-label={label}
        aria-describedby={describedBy ? `${valueId} ${describedBy}` : valueId}
        aria-invalid={invalid}
        disabled={props.disabled}
        aria-haspopup="dialog"
        onClick={(e) => open(e.currentTarget)}
        className={cn(
          'flex h-11 w-full min-w-36 cursor-pointer items-center justify-between gap-2 rounded-button bg-field px-3.5 text-[15px] whitespace-nowrap text-foreground tabular-nums',
          'shadow-[inset_0_0_0_1px_var(--hairline-strong)] transition-shadow duration-150 enabled:hover:shadow-[inset_0_0_0_1px_var(--ink-faint)]',
          'disabled:cursor-not-allowed disabled:text-faint',
          !value && 'text-muted-foreground',
          className,
        )}
      >
        <span id={valueId}>{value ? value.split('-').reverse().join('.') : t.pick}</span>
        <CalendarDays className="size-[18px] shrink-0" strokeWidth={1.5} aria-hidden />
      </button>
      <input
        {...props}
        ref={attach}
        type="date"
        tabIndex={-1}
        onChange={(e) => {
          setTyped(e.target.value);
          onChange?.(e);
        }}
        className="pointer-events-none absolute bottom-0 left-0 h-px w-px opacity-0"
      />
      <div
        ref={popover}
        popover="auto"
        role="dialog"
        aria-label={t.pick}
        // a press inside the grid must not reach a wrapping <label> and reopen it
        onClick={(e) => e.preventDefault()}
        className={POPOVER}
      >
        <Month
          language={language}
          month={month}
          onMonth={setMonth}
          from={value}
          to={value}
          allowed={allowed}
          onPick={pick}
        />
        <div className="mt-2 flex justify-between border-t border-border pt-2 text-sm font-semibold">
          <button
            type="button"
            className="cursor-pointer px-2 py-1 disabled:text-faint"
            disabled={!allowed(today)}
            onClick={() => pick(today)}
          >
            {t.today}
          </button>
          {value && !props.required && (
            <button
              type="button"
              className="cursor-pointer px-2 py-1 text-muted-foreground"
              onClick={() => pick('')}
            >
              {t.clear}
            </button>
          )}
        </div>
      </div>
    </span>
  );
}

const short = (day: string) => `${day.slice(8)}.${day.slice(5, 7)}`;

/**
 * A period as one pill, «01.12 — 10.12 ×»: it opens one calendar, the first tap takes the start,
 * the second the end (in either order) and closes it. The cross drops the period.
 */
export function DateRange({
  from,
  to,
  placeholder,
  onChange,
}: {
  from: string;
  to: string;
  placeholder: string;
  /** Both days, or two empty strings when the period is dropped. */
  onChange: (from: string, to: string) => void;
}) {
  const popover = React.useRef<HTMLDivElement>(null);
  const language = useLanguage();
  const t = COPY[language];
  const [month, setMonth] = React.useState('');
  const [start, setStart] = React.useState('');
  const picked = from !== '' && to !== '';
  useEscape(popover);

  const pick = (day: string) => {
    if (!start) return setStart(day);
    onChange(...((day < start ? [day, start] : [start, day]) as [string, string]));
    popover.current?.hidePopover?.();
  };

  return (
    <div
      className={cn(
        'flex h-10 items-center rounded-full text-sm tabular-nums',
        picked ? 'bg-primary font-semibold text-primary-foreground' : 'bg-field font-medium',
      )}
    >
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={(e) => {
          setStart('');
          setMonth((from || tashkentToday()).slice(0, 7));
          showUnder(popover.current, e.currentTarget);
        }}
        className={cn(
          'flex h-full cursor-pointer items-center gap-2 rounded-full pl-4 whitespace-nowrap',
          picked ? 'pr-1' : 'pr-4',
        )}
      >
        <CalendarDays className="size-4" strokeWidth={1.5} aria-hidden />
        {picked ? `${short(from)} — ${short(to)}` : placeholder}
      </button>
      {picked && (
        <button
          type="button"
          aria-label={t.clear}
          onClick={() => onChange('', '')}
          className="mr-1 grid size-8 cursor-pointer place-items-center rounded-full"
        >
          <X className="size-4" strokeWidth={1.5} aria-hidden />
        </button>
      )}
      <div ref={popover} popover="auto" role="dialog" aria-label={t.pick} className={POPOVER}>
        <Month
          language={language}
          month={month}
          onMonth={setMonth}
          from={start || from}
          to={start || to}
          allowed={() => true}
          onPick={pick}
        />
      </div>
    </div>
  );
}
