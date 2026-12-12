'use client';

import type { NotificationScenarioDto, NotificationsOverviewDto } from '@lummi/contracts';
import { fill, type Language } from '@lummi/i18n';
import { marketingMessages } from '@lummi/i18n/marketing';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Notice } from '@/components/ui/notice';
import { Textarea } from '@/components/ui/textarea';
import { browserApi } from '@/lib/api';
import { formatTashkent, num } from '@/lib/setting-copy';

/**
 * «Уведомления» (ADR 0054, TZ Etap 2 §2.8, §4): each scenario with its switch state, how many
 * messages went out, wait and were dropped, and for the four invitations the owner's own wording
 * in both languages. The switches and delays live on the settings page.
 */
export function NotificationsView({
  initial,
  language,
}: {
  initial: NotificationsOverviewDto;
  language: Language;
}) {
  const m = marketingMessages[language].marketing.admin;
  const [data, setData] = useState(initial);
  return (
    <>
      <PageHeader
        title={m.title}
        description={m.description}
        actions={
          <Button variant="outline" asChild className="max-sm:w-full">
            <Link href="/settings">{m.settingsLink}</Link>
          </Button>
        }
      />
      <p className="mb-1 text-sm text-muted-foreground">
        {fill(m.limits, {
          day: num(data.limitPerDay),
          week: num(data.limitPerWeek),
          from: String(data.quietFromHour),
          to: String(data.quietToHour),
        })}
      </p>
      <p className="mb-6 text-sm text-muted-foreground">
        {fill(m.optedOut, { n: num(data.optedOut) })}
      </p>
      <div className="grid gap-4">
        {data.scenarios.map((s) => (
          <ScenarioCard key={s.scenario} s={s} language={language} onChange={setData} />
        ))}
      </div>
    </>
  );
}

function ScenarioCard({
  s,
  language,
  onChange,
}: {
  s: NotificationScenarioDto;
  language: Language;
  onChange: (d: NotificationsOverviewDto) => void;
}) {
  const m = marketingMessages[language].marketing.admin;
  const [ru, setRu] = useState(s.textRu ?? '');
  const [uz, setUz] = useState(s.textUz ?? '');
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'failed'>('idle');

  const save = async () => {
    setState('busy');
    const res = await browserApi.notifications.setText({
      params: { scenario: s.scenario },
      body: { textRu: ru, textUz: uz },
    });
    if (res.status === 200) {
      onChange(res.body);
      setState('saved');
    } else setState('failed');
  };
  const reset = async () => {
    setState('busy');
    const res = await browserApi.notifications.resetText({ params: { scenario: s.scenario } });
    if (res.status === 200) {
      onChange(res.body);
      const fresh = res.body.scenarios.find((x) => x.scenario === s.scenario);
      setRu(fresh?.textRu ?? '');
      setUz(fresh?.textUz ?? '');
      setState('saved');
    } else setState('failed');
  };

  return (
    <Card className="p-4 sm:p-5" data-testid={`scenario-${s.scenario}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="font-semibold">{m.scenario[s.scenario]}</h2>
        <Badge tone={s.enabled ? 'sage' : 'neutral'}>{s.enabled ? m.on : m.off}</Badge>
        {s.enabledSince && (
          <span className="text-sm text-muted-foreground">
            {fill(m.since, { date: formatTashkent(s.enabledSince) })}
          </span>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(
          [
            [m.sent7d, s.sent7d],
            [m.sentTotal, s.sentTotal],
            [m.pending, s.pending],
            [m.dropped, s.dropped],
          ] as const
        ).map(([label, n]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-semibold tabular-nums">{num(n)}</dd>
          </div>
        ))}
      </dl>
      {s.editable && (
        <div className="mt-4 grid gap-3">
          <p className="text-sm text-muted-foreground">
            {s.custom ? m.custom : m.standard}. {m.textHint}
          </p>
          <Field id={`${s.scenario}-ru`} label={m.textRu}>
            <Textarea value={ru} onChange={(e) => setRu(e.target.value)} maxLength={600} />
          </Field>
          <Field id={`${s.scenario}-uz`} label={m.textUz}>
            <Textarea value={uz} onChange={(e) => setUz(e.target.value)} maxLength={600} />
          </Field>
          {state === 'failed' && <Notice title={m.failed} icon="alert" />}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={save}
              disabled={state === 'busy' || ru.trim().length < 3 || uz.trim().length < 3}
            >
              {m.save}
            </Button>
            {s.custom && (
              <Button variant="ghost" onClick={reset} disabled={state === 'busy'}>
                {m.reset}
              </Button>
            )}
            {state === 'saved' && <span className="text-sm text-muted-foreground">{m.saved}</span>}
          </div>
        </div>
      )}
    </Card>
  );
}
