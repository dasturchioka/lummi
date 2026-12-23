'use client';

import type { adminPickerSchema, adminPickerSessionSchema } from '@lummi/contracts';
import { fill, formatMoney, type Language } from '@lummi/i18n';
import { pickerAdminMessages } from '@lummi/i18n/picker-admin';
import { Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type { z } from 'zod';
import { SageThread } from '@/components/broadcasts/counts';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Notice } from '@/components/ui/notice';
import { Section } from '@/components/ui/section';
import { TBody, TD, TH, THead, TR, Table } from '@/components/ui/table';
import { browserApi } from '@/lib/api';
import type { AdminMessages } from '@/lib/i18n';
import { formatTashkent, num } from '@/lib/setting-copy';
import { cn } from '@/lib/utils';

export type AdminPickerDto = z.infer<typeof adminPickerSchema>;
type Session = z.infer<typeof adminPickerSessionSchema>;

const ENABLED_KEY = 'picker.enabled';

/** The share as «34 %»; «—» while there is no pick to count (null). */
export function shareText(share: number | null, none: string): string {
  return share === null ? none : `${Math.round(share * 100)} %`;
}

function Switch({
  checked,
  label,
  busy,
  onChange,
}: {
  checked: boolean;
  label: string;
  busy: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={busy}
      onClick={() => onChange(!checked)}
      className={cn(
        'inline-flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition-colors duration-150 ease-out disabled:opacity-60',
        checked ? 'bg-primary' : 'bg-stone',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'size-[22px] rounded-full bg-card transition-transform duration-150 ease-out motion-reduce:transition-none',
          checked && 'translate-x-5',
        )}
      />
    </button>
  );
}

function StatusCard({
  language,
  enabled,
  aiConfigured,
  onToggled,
}: {
  language: Language;
  enabled: boolean;
  aiConfigured: boolean;
  onToggled: (next: boolean) => void;
}) {
  const m = pickerAdminMessages[language].pickerAdmin.status;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // the same route and audit as the settings page: PUT /admin/settings/picker.enabled
  const toggle = async (next: boolean) => {
    setBusy(true);
    setMessage(null);
    const res = await browserApi.settings
      .update({ params: { key: ENABLED_KEY }, body: { value: next } })
      .catch(() => null);
    setBusy(false);
    if (res?.status === 200) {
      onToggled(res.body.value === true);
      setMessage(m.saved);
    } else {
      setMessage(res?.status === 403 ? m.forbidden : m.failed);
    }
  };
  return (
    <Section title={m.title}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <Badge tone={enabled ? 'sage' : 'neutral'}>{enabled ? m.on : m.off}</Badge>
          <p className="mt-2 max-w-[56ch] text-sm text-pretty text-muted-foreground">{m.hint}</p>
        </div>
        <Switch checked={enabled} label={m.switchLabel} busy={busy} onChange={toggle} />
      </div>
      <p role="status" className="mt-2 min-h-5 text-small text-muted-foreground">
        {busy ? m.saving : message}
      </p>
      {!aiConfigured && (
        <div className="mt-2">
          <Notice title={m.noAiTitle}>{m.noAi}</Notice>
        </div>
      )}
    </Section>
  );
}

function MoneyCard({ language, data }: { language: Language; data: AdminPickerDto }) {
  const m = pickerAdminMessages[language].pickerAdmin.money;
  const money = (n: number) => formatMoney(n, language);
  // OpenAI's own bill when we can read it, otherwise our estimate
  const spent = data.billed?.som ?? data.spentThisMonth;
  const ratio = data.monthlyBudget > 0 ? Math.min(1, spent / data.monthlyBudget) : 0;
  return (
    <Section title={m.title}>
      <p className="text-2xl font-semibold tabular-nums" data-testid="spent">
        {money(spent)}
      </p>
      <p className="mt-1 text-small text-muted-foreground">
        {m.thisMonth}
        {' · '}
        {data.monthlyBudget > 0 ? fill(m.of, { budget: money(data.monthlyBudget) }) : m.noBudget}
      </p>
      {data.monthlyBudget > 0 && <SageThread className="mt-4" value={ratio} label={m.progress} />}
      <p className="mt-3 text-small text-muted-foreground">
        {fill(m.calls, { n: num(data.callsThisMonth) })}
      </p>
      {data.budgetReached && data.monthlyBudget > 0 && (
        <div className="mt-4">
          <Notice title={m.reachedTitle}>{m.reached}</Notice>
        </div>
      )}
      <p className="mt-4 text-small text-pretty text-muted-foreground">
        {data.billed
          ? fill(m.billed, {
              usd: data.billed.usd.toFixed(2),
              estimate: money(data.spentThisMonth),
            })
          : m.estimate}
      </p>
      <p className="mt-2 text-small text-muted-foreground">
        {m.settings}{' '}
        <Link
          href="/settings"
          className="font-semibold text-foreground underline-offset-[3px] hover:underline"
        >
          {m.settingsLink}
        </Link>
      </p>
    </Section>
  );
}

function StatsCard({ language, data }: { language: Language; data: AdminPickerDto }) {
  const m = pickerAdminMessages[language].pickerAdmin.stats;
  const cells = [
    { label: m.sessions, value: num(data.sessions30d) },
    { label: m.bought, value: num(data.bought30d) },
    { label: m.share, value: shareText(data.boughtShare, m.none) },
  ];
  return (
    <Section title={m.title}>
      <dl className="grid grid-cols-3 gap-3">
        {cells.map((c) => (
          <div key={c.label} className="flex min-w-0 flex-col-reverse justify-end">
            <dt className="text-[13px] leading-snug text-muted-foreground">{c.label}</dt>
            <dd className="mb-1 text-2xl font-semibold tabular-nums">{c.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-small text-muted-foreground">{m.shareNote}</p>
    </Section>
  );
}

export function answerChips(a: Session['answers'], language: Language): string[] {
  const m = pickerAdminMessages[language].pickerAdmin.answers;
  return [
    m.audience[a.audience],
    m.season[a.season],
    ...a.tastes.map((x) => m.taste[x]),
    m.intensity[a.intensity],
    m.budget[a.budget],
  ];
}

function HistoryRow({ s, language }: { s: Session; language: Language }) {
  const h = pickerAdminMessages[language].pickerAdmin.history;
  return (
    <TR>
      <TD className="whitespace-nowrap">{formatTashkent(s.createdAt)}</TD>
      <TD>
        <Link
          href={`/customers/${s.customerId}`}
          className="font-semibold underline-offset-[3px] hover:underline"
        >
          {s.customerName || fill(h.unnamed, { id: String(s.customerId) })}
        </Link>
      </TD>
      <TD>
        <ul className="flex min-w-[15rem] flex-wrap gap-1 py-1">
          {answerChips(s.answers, language).map((c, i) => (
            <li
              key={i}
              className="inline-flex h-6 items-center rounded-full bg-field px-2.5 text-xs font-medium whitespace-nowrap"
            >
              {c}
            </li>
          ))}
        </ul>
      </TD>
      <TD className="max-w-[16rem] min-w-[10rem] break-words text-pretty">
        {s.question ?? <span className="text-muted-foreground">{h.noQuestion}</span>}
      </TD>
      <TD className="text-center">{s.refinements}</TD>
      <TD className="whitespace-nowrap">{s.aiUsed ? h.aiYes : h.aiNo}</TD>
      <TD className="min-w-[10rem]">
        {s.picks.length === 0 ? (
          <span className="text-muted-foreground">{h.noPicks}</span>
        ) : (
          s.picks.map((p) => p.name).join(', ')
        )}
      </TD>
      <TD>{s.bought && <Badge tone="sage">{h.bought}</Badge>}</TD>
    </TR>
  );
}

function History({
  language,
  items,
  hasMore,
  loading,
  failed,
  onMore,
}: {
  language: Language;
  items: Session[];
  hasMore: boolean;
  loading: boolean;
  failed: boolean;
  onMore: () => void;
}) {
  const h = pickerAdminMessages[language].pickerAdmin.history;
  const c = h.columns;
  if (items.length === 0)
    return (
      <EmptyState title={h.empty} icon={Sparkles}>
        {h.emptyHint}
      </EmptyState>
    );
  return (
    <Card className="overflow-hidden">
      <Table className="min-w-[60rem]">
        <THead>
          <TR>
            {[
              c.date,
              c.customer,
              c.answers,
              c.question,
              c.refinements,
              c.ai,
              c.picks,
              c.bought,
            ].map((x) => (
              <TH key={x}>{x}</TH>
            ))}
          </TR>
        </THead>
        <TBody>
          {items.map((s) => (
            <HistoryRow key={s.id} s={s} language={language} />
          ))}
        </TBody>
      </Table>
      {(hasMore || failed) && (
        <div className="flex flex-col items-center gap-2 border-t border-border p-4">
          {failed && <p className="text-small text-muted-foreground">{h.error}</p>}
          {hasMore && (
            <Button variant="outline" onClick={onMore} loading={loading}>
              {h.more}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

/**
 * «AI-подбор» (ADR 0066, owner only): the switch (the `picker.enabled` setting), the month's AI
 * spend against the budget, the 30-day share of picks with a purchase, and the history with
 * «Показать ещё» on the server's cursor.
 */
export function PickerView({
  t,
  language,
  initial,
  pageSize,
}: {
  t: AdminMessages;
  language: Language;
  initial: AdminPickerDto;
  /** The page size the server loaded the first page with; «Показать ещё» asks for the same. */
  pageSize: number;
}) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [items, setItems] = useState(initial.history);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const more = async () => {
    if (!cursor) return;
    setLoading(true);
    setFailed(false);
    const res = await browserApi.adminPicker
      .get({ query: { cursor, limit: pageSize } })
      .catch(() => null);
    setLoading(false);
    if (res?.status === 200) {
      setItems((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        return [...prev, ...res.body.history.filter((s) => !seen.has(s.id))];
      });
      setCursor(res.body.nextCursor);
    } else setFailed(true);
  };

  const p = pickerAdminMessages[language].pickerAdmin;
  return (
    <>
      <PageHeader title={t.nav.picker} description={p.description} />
      <div className="grid gap-4 lg:grid-cols-2">
        <StatusCard
          language={language}
          enabled={enabled}
          aiConfigured={initial.aiConfigured}
          onToggled={setEnabled}
        />
        <StatsCard language={language} data={initial} />
        <div className="lg:col-span-2">
          <MoneyCard language={language} data={initial} />
        </div>
      </div>
      <h2 className="mt-8 mb-3 font-display text-[13px] leading-[1.35] tracking-[0.2em] uppercase">
        {p.history.title}
      </h2>
      <History
        language={language}
        items={items}
        hasMore={cursor !== null}
        loading={loading}
        failed={failed}
        onMore={more}
      />
    </>
  );
}
