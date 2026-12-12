'use client';

import { CREDIT_LINK_FILTERS, type AdminCreditDto } from '@lummi/contracts';
import { formatDayMonth, formatTime, formatTiyin, plural, type Language } from '@lummi/i18n';
import { SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Pager } from '@/components/pager';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { Select } from '@/components/ui/select';
import type { AdminMessages } from '@/lib/i18n';
import { formatTashkent, num } from '@/lib/setting-copy';
import { TEXT_LINK } from '@/lib/ui-classes';
import { listHref } from '@/lib/list-page';
import { cn, fill } from '@/lib/utils';
import { MarkCreditDialog, UnmarkCreditDialog, type MarkResult } from './credit-mark-dialogs';
import { LinkCreditDialog } from './link-credit-dialog';

export type CreditFilters = { linked?: string; amount?: string; from?: string; to?: string };

type Props = {
  t: AdminMessages;
  language: Language;
  items: AdminCreditDto[];
  total: number;
  page: number;
  pageSize: number;
  filters: CreditFilters;
  /** The «Не для заказа» note's limit (the setting `payments.creditMarkNoteMaxLength`). */
  noteMax: number;
};

/** The credits (newest first) under their Tashkent day, `dd.mm.yyyy`. */
function groupByDay(items: AdminCreditDto[]) {
  const days: { key: string; items: AdminCreditDto[] }[] = [];
  for (const it of items) {
    const key = formatTashkent(it.occurredAt).slice(0, 10);
    const last = days.at(-1);
    if (last?.key === key) last.items.push(it);
    else days.push({ key, items: [it] });
  }
  return days;
}

/**
 * «Поступления» (#33): every Humo credit, newest first, with the order it paid, «Не привязано»,
 * or «Не для заказа» with who marked it, when and their note (#49). The amount is exact to the
 * tiyin; a credit with tiyin, or one to another card, says why it can never pay an order on its
 * own. A free credit offers «Привязать к заказу» and «Не для заказа»; a marked one «Вернуть в
 * поступления».
 */
export function CreditsList({
  t,
  language,
  items,
  total,
  page,
  pageSize,
  filters,
  noteMax,
}: Props) {
  const c = t.credits;
  const f = c.filters;
  const router = useRouter();
  const [linking, setLinking] = useState<AdminCreditDto | null>(null);
  const [marking, setMarking] = useState<AdminCreditDto | null>(null);
  const [unmarking, setUnmarking] = useState<AdminCreditDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const active = [filters.linked, filters.amount, filters.from, filters.to].filter(Boolean).length;
  const [open, setOpen] = useState(active > 0);
  const hidden = !open && 'max-sm:hidden';
  const badRange = Boolean(filters.from && filters.to && filters.from > filters.to);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => listHref('/credits', filters, p);
  const today = formatTashkent(new Date().toISOString()).slice(0, 10);
  const yesterday = formatTashkent(new Date(Date.now() - 86_400_000).toISOString()).slice(0, 10);
  // A day's sum is shown only when all of it is on this page: no filter hides a row, and the
  // day is not cut by the previous or the next page.
  const filtered = Boolean(filters.linked || filters.amount);
  const days = groupByDay(items).map((day, i, all) => ({
    ...day,
    label:
      day.key === today
        ? c.today
        : day.key === yesterday
          ? c.yesterday
          : day.key.endsWith(today.slice(-4))
            ? formatDayMonth(day.items[0]!.occurredAt, language)
            : day.key,
    total:
      filtered || (i === 0 && page > 1) || (i === all.length - 1 && page < pages)
        ? null
        : day.items.reduce((sum, it) => sum + it.amountTiyin, 0),
  }));

  const amount = (it: AdminCreditDto) => (
    <span className="text-[17px] font-semibold whitespace-nowrap text-income tabular-nums">
      +{formatTiyin(it.amountTiyin, language)}
    </span>
  );
  /** Why this credit cannot pay an order by itself, if it cannot. */
  const caveat = (it: AdminCreditDto) =>
    [!it.onShopCard && c.otherCard, it.amountSom === null && c.withTiyin].filter((x): x is string =>
      Boolean(x),
    );
  /** The order it paid, «Не для заказа», or «Не привязано». */
  const status = (it: AdminCreditDto) =>
    it.order ? (
      <Link href={`/orders/${it.order.number}`} className={cn(TEXT_LINK, 'whitespace-nowrap')}>
        {fill(c.order, { number: String(it.order.number) })}
      </Link>
    ) : it.notForOrder ? (
      <Badge>{c.notForOrder}</Badge>
    ) : (
      <Badge>{c.unlinked}</Badge>
    );
  /** Who marked it «Не для заказа» and when, then their note. */
  const markInfo = (it: AdminCreditDto) =>
    it.notForOrder && (
      <div className="grid gap-0.5 text-small" data-credit-mark={it.id}>
        <p className="text-muted-foreground tabular-nums">
          {fill(c.markedBy, {
            name: it.notForOrder.by.name ?? t.audit.actors.unknownStaff,
            at: formatTashkent(it.notForOrder.at),
          })}
        </p>
        {it.notForOrder.note && (
          <p className="[overflow-wrap:anywhere] whitespace-pre-line">{it.notForOrder.note}</p>
        )}
      </div>
    );
  /**
   * A free credit: «Привязать к заказу» (outline) and the quieter «Не для заказа». A marked one:
   * «Вернуть в поступления». Left-aligned with the row's content; they wrap on a narrow row.
   */
  const actions = (it: AdminCreditDto) => {
    if (it.order) return null;
    const start = (dialog: (credit: AdminCreditDto) => void) => () => {
      setNotice(null);
      dialog(it);
    };
    return (
      <div className="flex flex-wrap gap-2 justify-self-start">
        {it.notForOrder ? (
          <Button
            variant="outline"
            size="sm"
            onClick={start(setUnmarking)}
            data-unmark-credit={it.id}
          >
            {c.unmarkAction}
          </Button>
        ) : (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={start(setLinking)}
              data-link-credit={it.id}
            >
              {c.linkAction}
            </Button>
            <Button variant="ghost" size="sm" onClick={start(setMarking)} data-mark-credit={it.id}>
              {c.markAction}
            </Button>
          </>
        )}
      </div>
    );
  };
  /** A mark or an unmark ended: close its dialog, say how it went, and reload the list. */
  const closeAndReload = (result: MarkResult) => {
    setMarking(null);
    setUnmarking(null);
    setNotice(
      { marked: c.marked, unmarked: c.unmarked, taken: c.markTaken, changed: c.markChanged }[
        result
      ],
    );
    router.refresh();
  };
  /** Why it cannot pay an order by itself, as chips: another card, tiyin in the amount. */
  const chips = (it: AdminCreditDto) => {
    const why = caveat(it);
    return why.length === 0 ? null : (
      <div className="flex flex-wrap gap-1.5">
        {why.map((x) => (
          <Badge key={x}>{x}</Badge>
        ))}
      </div>
    );
  };

  return (
    <>
      <PageHeader
        title={c.title}
        description={c.description}
        actions={
          <Link href="/orders" className={TEXT_LINK}>
            {c.toOrders}
          </Link>
        }
      />

      <Card className="mb-4 p-4 lg:p-5">
        <form
          method="get"
          action="/credits"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] lg:items-end"
        >
          <div className="flex gap-2 sm:hidden">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              aria-expanded={open}
              aria-controls="c-linked c-amount c-from c-to"
              onClick={() => setOpen((v) => !v)}
            >
              <SlidersHorizontal strokeWidth={1.5} aria-hidden />
              {f.toggle}
              {active > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-xs text-primary-foreground tabular-nums">
                  {active}
                </span>
              )}
            </Button>
            {active > 0 && (
              <Button asChild variant="outline" className="flex-1">
                <Link href="/credits">{f.reset}</Link>
              </Button>
            )}
          </div>
          <Field id="c-linked" label={f.linked} className={cn(hidden)}>
            <Select name="linked" defaultValue={filters.linked ?? 'all'}>
              {CREDIT_LINK_FILTERS.map((l) => (
                <option key={l} value={l}>
                  {c.link[l]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="c-amount" label={f.amount} className={cn(hidden)}>
            <Input
              name="amount"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={filters.amount ?? ''}
              placeholder="149 000"
            />
          </Field>
          <Field id="c-from" label={f.from} className={cn(hidden)}>
            <Input type="date" name="from" defaultValue={filters.from ?? ''} />
          </Field>
          <Field id="c-to" label={f.to} className={cn(hidden)}>
            <Input type="date" name="to" defaultValue={filters.to ?? ''} />
          </Field>
          <div className={cn('flex gap-2 sm:col-span-2 lg:col-span-1 lg:justify-end', hidden)}>
            <Button type="submit" className="max-sm:flex-1">
              {f.apply}
            </Button>
            {active > 0 && (
              <Button asChild variant="outline" className="max-sm:hidden">
                <Link href="/credits">{f.reset}</Link>
              </Button>
            )}
          </div>
        </form>
        {badRange && <Notice title={t.orders.badRange} className="mt-3" />}
      </Card>

      {notice !== null && <Notice title={notice} className="mb-4" />}

      {items.length === 0 ? (
        <EmptyState
          title={active > 0 ? c.emptyFiltered : c.empty}
          action={
            active > 0 ? (
              <Button asChild variant="outline">
                <Link href="/credits">{f.reset}</Link>
              </Button>
            ) : undefined
          }
        >
          {active > 0 ? c.emptyFilteredText : c.emptyText}
        </EmptyState>
      ) : (
        <Card className="@container">
          <p className="border-b border-border px-4 py-3 text-small text-muted-foreground tabular-nums @xl:px-5">
            {fill(plural(language, total, c.total), { total: num(total) })}
          </p>
          {days.map((day) => (
            <section key={day.key} data-day={day.key}>
              <h2 className="flex items-baseline justify-between gap-3 border-y border-border bg-field px-4 py-2 text-small @xl:px-5">
                <span className="font-semibold">{day.label}</span>
                {day.total !== null && (
                  <span className="font-semibold whitespace-nowrap text-income tabular-nums">
                    +{formatTiyin(day.total, language)}
                  </span>
                )}
              </h2>
              <ul className="divide-y divide-border">
                {day.items.map((it) => (
                  <li
                    key={it.id}
                    data-credit={it.id}
                    className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 px-4 py-3 @xl:px-5 @3xl:grid-cols-[3rem_minmax(0,1fr)_minmax(0,22rem)_10rem] @3xl:gap-x-5"
                  >
                    <time
                      dateTime={it.occurredAt}
                      className="pt-0.5 text-muted-foreground tabular-nums"
                    >
                      {formatTime(it.occurredAt)}
                    </time>
                    <div className="min-w-0">
                      <p className="[overflow-wrap:anywhere]">{it.counterparty ?? it.cardMask}</p>
                      {it.counterparty && (
                        <p className="text-small text-muted-foreground tabular-nums">
                          {it.cardMask}
                        </p>
                      )}
                      <div className="mt-1 empty:hidden">{chips(it)}</div>
                    </div>
                    <div className="text-right @3xl:col-start-4 @3xl:row-start-1">{amount(it)}</div>
                    <div className="col-span-2 col-start-2 grid justify-items-start gap-1.5 @3xl:col-span-1 @3xl:col-start-3 @3xl:row-start-1">
                      {status(it)}
                      {markInfo(it)}
                      {actions(it)}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </Card>
      )}

      {linking && (
        <LinkCreditDialog
          key={linking.id}
          credit={linking}
          t={t}
          language={language}
          onOpenChange={(open) => !open && setLinking(null)}
          onLinked={(number) => {
            setLinking(null);
            setNotice(fill(c.linked, { number: String(number) }));
            router.refresh();
          }}
        />
      )}

      {marking && (
        <MarkCreditDialog
          key={marking.id}
          credit={marking}
          noteMax={noteMax}
          t={t}
          language={language}
          onOpenChange={(open) => !open && setMarking(null)}
          onDone={closeAndReload}
        />
      )}

      {unmarking && (
        <UnmarkCreditDialog
          key={unmarking.id}
          credit={unmarking}
          t={t}
          language={language}
          onOpenChange={(open) => !open && setUnmarking(null)}
          onDone={closeAndReload}
        />
      )}

      <Pager
        page={page}
        pages={pages}
        href={href}
        labels={{
          prev: t.orders.prev,
          next: t.orders.next,
          page: fill(t.orders.page, { page: num(page), pages: num(pages) }),
        }}
      />
    </>
  );
}
