'use client';

import type { MarketingMonth, MarketingMonthPick } from '@lummi/contracts';
import { fill, formatMoney, type Language } from '@lummi/i18n';
import { financeMessages } from '@lummi/i18n/finance';
import { marketingSpendMessages } from '@lummi/i18n/marketing-spend';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { browserApi } from '@/lib/api';
import { useVisiblePoll } from '@/lib/use-visible-poll';

/**
 * The owner's «Маркетинг за месяц» (TZ Etap 2 §2.13 п. 6, ADR 0063): what the month so far has
 * cost, how many new customers it brought, the average price of one (general marketing included)
 * and the best and worst campaign by payback. The server computes it from the same ranking as
 * «Что работает лучше»; this only shows it.
 */
export function MarketingMonthRow({ language }: { language: Language }) {
  const m = financeMessages[language].finance.marketingMonth;
  const channel = marketingSpendMessages[language].marketingSpend.channel;
  const [month, setMonth] = useState<MarketingMonth | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  /** `quiet` is the timed refresh: a failure keeps what is shown. */
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState('loading');
    try {
      const res = await browserApi.finance.marketingMonth();
      if (res.status === 200) {
        setMonth(res.body);
        setState('ready');
      } else if (!quiet) setState('error');
    } catch {
      if (!quiet) setState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useVisiblePoll(() => load(true));

  const money = (n: number) => formatMoney(n, language);
  const pick = (p: MarketingMonthPick | null) =>
    p === null
      ? { value: m.none, note: '' }
      : {
          value: p.name,
          note: `${channel[p.channel as keyof typeof channel] ?? p.channel} · ${fill(m.payback, {
            payback: String(Math.round(p.payback * 10) / 10).replace('.', ','),
          })}`,
        };

  return (
    <section aria-label={m.title} className="mb-6" data-testid="marketing-month">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-[15px] uppercase tracking-[0.2em]">{m.title}</h2>
        <Link
          href="/marketing-spend"
          className="text-[13px] text-muted-foreground underline-offset-2 hover:underline"
        >
          {m.more}
        </Link>
      </div>
      {state === 'loading' && !month && (
        <p className="text-[14px] text-muted-foreground">{m.loading}</p>
      )}
      {state === 'error' && (
        <p role="alert" className="flex items-center gap-3 text-[14px]">
          {m.error}
          <Button size="sm" variant="outline" onClick={() => void load()}>
            {m.retry}
          </Button>
        </p>
      )}
      {month && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Cell label={m.spent} value={money(month.spent)} />
          <Cell label={m.newCustomers} value={String(month.newCustomers)} />
          <Cell
            label={m.cac}
            value={month.overallCac === null ? '—' : money(month.overallCac)}
            hint={m.cacNote}
          />
          <Cell label={m.best} {...pick(month.best)} />
          <Cell label={m.worst} {...pick(month.worst)} />
        </div>
      )}
    </section>
  );
}

function Cell({
  label,
  value,
  note,
  hint,
}: {
  label: string;
  value: string;
  note?: string;
  /** How the figure is counted, on hover. */
  hint?: string;
}) {
  return (
    <Card className="p-4" title={hint}>
      <div className="text-[13px] text-muted-foreground">{label}</div>
      <div className="mt-1 font-semibold text-[18px] tabular-nums break-words">{value}</div>
      {note ? <div className="mt-1 text-[13px] text-muted-foreground">{note}</div> : null}
    </Card>
  );
}
