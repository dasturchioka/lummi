'use client';

import type { MoneyFigures, MoneyPeriod, MoneyReport } from '@lummi/contracts';
import { fill, formatMoney, type Language } from '@lummi/i18n';
import { financeMessages } from '@lummi/i18n/finance';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { browserApi } from '@/lib/api';
import { change } from '@/lib/home-format';
import { cn } from '@/lib/utils';

const NBSP = String.fromCharCode(0xa0);
const PERIODS: MoneyPeriod[] = ['today', '7d', 'month', 'custom'];

/** `0,086` as `8,6 %`: one decimal, a comma, a non-breaking space before the sign. */
function percent(share: number | null): string {
  if (share === null) return '—';
  return `${(Math.round(share * 1000) / 10).toString().replace('.', ',')}${NBSP}%`;
}

/**
 * The owner's «Деньги» (TZ Etap 2 §2.12 А, ADR 0057): turnover, profit, orders and what was given
 * away as bonuses for a period, each against the same-length period before it, then what is owed
 * to customers now. The server computes every figure; this only shows them.
 */
export function MoneyBlock({ language }: { language: Language }) {
  const m = financeMessages[language].finance.money;
  const [period, setPeriod] = useState<MoneyPeriod>('today');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [report, setReport] = useState<MoneyReport | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'range'>('loading');

  const load = useCallback(async (p: MoneyPeriod, f: string, t: string) => {
    if (p === 'custom' && (!f || !t || f > t)) {
      setState('range');
      return;
    }
    setState('loading');
    try {
      const res = await browserApi.finance.money({
        query: p === 'custom' ? { period: p, from: f, to: t } : { period: p },
      });
      if (res.status === 200) {
        setReport(res.body);
        setState('ready');
      } else setState(res.status === 400 ? 'range' : 'error');
    } catch {
      setState('error');
    }
  }, []);

  useEffect(() => {
    if (period !== 'custom') void load(period, '', '');
  }, [period, load]);

  const money = (n: number) => formatMoney(n, language);
  const delta = (now: number | null, before: number | null): string => {
    const d = change(now, before);
    return d ? fill(m.vsPrevious, { delta: d }) : m.noBase;
  };

  const cur = report?.current;
  const prev = report?.previous;

  return (
    <section aria-label={m.title} className="mb-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[15px] uppercase tracking-[0.2em]">{m.title}</h2>
        <div role="group" aria-label={m.title} className="flex flex-wrap gap-1.5">
          {PERIODS.map((p) => (
            <Button
              key={p}
              size="sm"
              variant={period === p ? 'default' : 'outline'}
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
            >
              {m.periods[p]}
            </Button>
          ))}
        </div>
      </div>

      {period === 'custom' && (
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <label className="text-[13px] text-muted-foreground">
            {m.from}
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-[13px] text-muted-foreground">
            {m.to}
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <Button size="sm" onClick={() => void load('custom', from, to)}>
            {m.apply}
          </Button>
        </div>
      )}

      {state === 'range' && (
        <p role="alert" className="text-[14px] text-muted-foreground">
          {m.invalidRange}
        </p>
      )}
      {state === 'error' && (
        <p role="alert" className="flex items-center gap-3 text-[14px]">
          {m.error}
          <Button size="sm" variant="outline" onClick={() => void load(period, from, to)}>
            {m.retry}
          </Button>
        </p>
      )}
      {state === 'loading' && !report && (
        <p className="text-[14px] text-muted-foreground">{m.loading}</p>
      )}

      {report && cur && prev && (
        <div className={cn('transition-opacity', state === 'loading' && 'opacity-60')}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Figure
              label={m.turnover}
              value={money(cur.turnover.total)}
              note={fill(m.turnoverSplit, {
                miniapp: money(cur.turnover.miniapp),
                uzum: money(cur.turnover.uzum),
              })}
              delta={delta(cur.turnover.total, prev.turnover.total)}
            />
            <Figure
              label={m.profit}
              value={money(cur.profit.total)}
              note={[
                fill(m.margin, { margin: percent(cur.profit.margin) }),
                cur.profit.uncosted > 0
                  ? fill(m.uncosted, { n: String(cur.profit.uncosted) })
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              delta={delta(cur.profit.total, prev.profit.total)}
            />
            <Figure
              label={m.orders}
              value={String(cur.orders.count)}
              note={fill(m.ordersSplit, {
                new: String(cur.orders.new),
                repeat: String(cur.orders.repeat),
                average: cur.orders.averageCheck === null ? '—' : money(cur.orders.averageCheck),
              })}
              delta={delta(cur.orders.count, prev.orders.count)}
            />
            <Figure
              label={m.bonuses}
              value={money(cur.bonuses.total)}
              note={fill(m.bonusesShare, { share: percent(cur.bonuses.share) })}
              delta={delta(cur.bonuses.total, prev.bonuses.total)}
            />
          </div>

          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <Card className="p-4">
              <h3 className="mb-2 text-[13px] text-muted-foreground">{m.bonusesFrom}</h3>
              <BonusRows figures={cur} language={language} />
            </Card>
            <Card className="p-4">
              <h3 className="mb-2 text-[13px] text-muted-foreground">
                {m.debt} · {m.asOfNow}
              </h3>
              <dl className="space-y-2 text-[14px]">
                <Row
                  label={m.pointsBalance}
                  value={money(report.debt.points.balance)}
                  note={fill(m.pointsExpiring, {
                    amount: money(report.debt.points.expiringIn30Days),
                  })}
                />
                <Row
                  label={m.pointsComing}
                  value={money(report.debt.points.coming)}
                  note={m.pointsComingNote}
                />
                <Row
                  label={m.certificatesActive}
                  value={fill(m.certificatesLine, {
                    n: String(report.debt.certificates.active),
                    amount: money(report.debt.certificates.amount),
                  })}
                  note={fill(m.certificatesExpiring, {
                    n: String(report.debt.certificates.expiringIn7Days),
                  })}
                />
              </dl>
            </Card>
          </div>
        </div>
      )}
    </section>
  );
}

function Figure({
  label,
  value,
  note,
  delta,
}: {
  label: string;
  value: string;
  note: string;
  delta: string;
}) {
  return (
    <Card className="p-4">
      <div className="text-[13px] text-muted-foreground">{label}</div>
      <div className="mt-1 font-semibold text-[22px] tabular-nums">{value}</div>
      <div className="mt-1 text-[13px] text-muted-foreground">{note}</div>
      <div className="mt-0.5 text-[13px] text-sage">{delta}</div>
    </Card>
  );
}

function Row({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <dt>{label}</dt>
        <dd className="font-semibold tabular-nums">{value}</dd>
      </div>
      <div className="text-[13px] text-muted-foreground">{note}</div>
    </div>
  );
}

function BonusRows({ figures, language }: { figures: MoneyFigures; language: Language }) {
  const m = financeMessages[language].finance.money;
  const b = figures.bonuses;
  const rows: { key: string; label: string; count: string; amount: number }[] = [
    {
      key: 'certificates',
      label: m.certificates,
      count: fill(m.pieces, { n: String(b.certificates.count) }),
      amount: b.certificates.amount,
    },
    {
      key: 'points',
      label: m.points,
      count: fill(m.orderCount, { n: String(b.points.count) }),
      amount: b.points.amount,
    },
    {
      key: 'friendGift',
      label: m.friendGift,
      count: fill(m.pieces, { n: String(b.friendGift.count) }),
      amount: b.friendGift.amount,
    },
    {
      key: 'promo',
      label: m.promo,
      count: fill(m.orderCount, { n: String(b.promo.count) }),
      amount: b.promo.amount,
    },
    {
      key: 'upgrade',
      label: m.upgrade,
      count: fill(m.orderCount, { n: String(b.upgrade.count) }),
      amount: b.upgrade.amount,
    },
  ];
  return (
    <ul className="space-y-1.5 text-[14px]">
      {rows.map((r) => (
        <li key={r.key} className="flex items-baseline justify-between gap-3">
          <span>{r.label}</span>
          <span className="shrink-0 tabular-nums text-muted-foreground">
            {r.count} ·{' '}
            <span className="font-semibold text-foreground">{formatMoney(r.amount, language)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
