'use client';

import type { HolidayBody, HolidayDto } from '@lummi/contracts';
import { fill, formatCalendarDate, formatMoney, type Language } from '@lummi/i18n';
import { holidaysMessages } from '@lummi/i18n/holidays';
import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { browserApi } from '@/lib/api';
import { num } from '@/lib/setting-copy';
import { useSyncedState } from '@/lib/use-synced-state';

type Draft = {
  name: string;
  startsOn: string;
  endsOn: string;
  audience: HolidayBody['audience'];
  audienceDays: string;
  audienceType: '' | NonNullable<HolidayBody['audienceType']>;
  benefit: HolidayBody['benefit'];
  value: string;
  maxDiscount: string;
  minOrderTotal: string;
  textRu: string;
  textUz: string;
};

const EMPTY: Draft = {
  name: '',
  startsOn: '',
  endsOn: '',
  audience: 'all',
  audienceDays: '30',
  audienceType: '',
  benefit: 'percent',
  value: '10',
  maxDiscount: '',
  minOrderTotal: '',
  textRu: '',
  textUz: '',
};

const draftOf = (h: HolidayDto): Draft => ({
  name: h.name,
  startsOn: h.startsOn,
  endsOn: h.endsOn,
  audience: h.audience,
  audienceDays: String(h.audienceDays ?? 30),
  audienceType: h.audienceType ?? '',
  benefit: h.benefit,
  value: String(h.value),
  maxDiscount: h.maxDiscount === null ? '' : String(h.maxDiscount),
  minOrderTotal: h.minOrderTotal === null ? '' : String(h.minOrderTotal),
  textRu: h.textRu,
  textUz: h.textUz,
});

const intOrNull = (s: string) => (s.trim() === '' ? null : Number(s));

const bodyOf = (d: Draft): HolidayBody => ({
  name: d.name,
  startsOn: d.startsOn,
  endsOn: d.endsOn,
  audience: d.audience,
  audienceDays: d.audience === 'all' ? null : Number(d.audienceDays),
  audienceType: d.audienceType === '' ? null : d.audienceType,
  benefit: d.benefit,
  value: Number(d.value),
  maxDiscount: d.benefit === 'percent' ? intOrNull(d.maxDiscount) : null,
  minOrderTotal: intOrNull(d.minOrderTotal),
  textRu: d.textRu,
  textUz: d.textUz,
});

/**
 * «Праздники» (TZ Etap 2 §2.6, ADR 0056): the campaigns with what their personal codes did, and a
 * form for a new one. A draft can be edited, deleted and launched (once); a launched one is the
 * record of the codes it gave.
 */
export function HolidaysView({ initial, language }: { initial: HolidayDto[]; language: Language }) {
  const m = holidaysMessages[language].holidays;
  const [items, setItems] = useSyncedState(initial);
  const [editing, setEditing] = useState<{ id: number | null; draft: Draft } | null>(null);

  const reload = async () => {
    const res = await browserApi.holidays.list();
    if (res.status === 200) setItems(res.body.items);
  };

  return (
    <>
      <PageHeader
        title={m.title}
        description={m.description}
        actions={
          <Button
            className="max-sm:w-full"
            onClick={() => setEditing({ id: null, draft: EMPTY })}
            disabled={editing !== null}
          >
            {m.create}
          </Button>
        }
      />
      {editing && (
        <HolidayForm
          language={language}
          initial={editing}
          onDone={async () => {
            setEditing(null);
            await reload();
          }}
          onCancel={() => setEditing(null)}
        />
      )}
      {items.length === 0 && !editing && <p className="text-muted-foreground">{m.empty}</p>}
      <div className="mt-4 grid gap-4">
        {items.map((h) => (
          <HolidayCard
            key={h.id}
            h={h}
            language={language}
            onEdit={() => setEditing({ id: h.id, draft: draftOf(h) })}
            onChanged={reload}
          />
        ))}
      </div>
    </>
  );
}

function HolidayForm({
  language,
  initial,
  onDone,
  onCancel,
}: {
  language: Language;
  initial: { id: number | null; draft: Draft };
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const m = holidaysMessages[language].holidays;
  const f = m.form;
  const [d, setD] = useState(initial.draft);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [reach, setReach] = useState<{ total: number; reachable: number } | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  // the audience as it is now, so the owner sees how many get a code before launching
  useEffect(() => {
    const days = Number(d.audienceDays);
    if (d.audience !== 'all' && !(days >= 1)) return;
    let live = true;
    void browserApi.holidays
      .audience({
        query: {
          audience: d.audience,
          ...(d.audience !== 'all' ? { audienceDays: days } : {}),
          ...(d.audienceType !== '' ? { audienceType: d.audienceType } : {}),
        },
      })
      .then((res) => live && res.status === 200 && setReach(res.body));
    return () => {
      live = false;
    };
  }, [d.audience, d.audienceDays, d.audienceType]);

  const save = async () => {
    setState('busy');
    const body = bodyOf(d);
    const res =
      initial.id === null
        ? await browserApi.holidays.create({ body })
        : await browserApi.holidays.update({ params: { id: initial.id }, body });
    if (res.status === 200 || res.status === 201) await onDone();
    else setState('failed');
  };

  const ready =
    d.name.trim().length >= 2 &&
    d.startsOn !== '' &&
    d.endsOn >= d.startsOn &&
    Number(d.value) >= 1 &&
    d.textRu.trim().length >= 3 &&
    d.textUz.trim().length >= 3;

  return (
    <Card className="grid gap-4 p-4 sm:p-5" data-testid="holiday-form">
      <Field id="h-name" label={f.name}>
        <Input value={d.name} onChange={(e) => set('name', e.target.value)} maxLength={80} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="h-from" label={f.startsOn}>
          <Input type="date" value={d.startsOn} onChange={(e) => set('startsOn', e.target.value)} />
        </Field>
        <Field id="h-to" label={f.endsOn}>
          <Input type="date" value={d.endsOn} onChange={(e) => set('endsOn', e.target.value)} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="h-aud" label={f.audience}>
          <Select
            value={d.audience}
            onChange={(e) => set('audience', e.target.value as Draft['audience'])}
          >
            <option value="all">{f.audienceAll}</option>
            <option value="bought">{f.audienceBought}</option>
            <option value="not_bought">{f.audienceNotBought}</option>
          </Select>
        </Field>
        {d.audience !== 'all' && (
          <Field id="h-days" label={f.days}>
            <Input
              inputMode="numeric"
              value={d.audienceDays}
              onChange={(e) => set('audienceDays', e.target.value.replace(/\D/g, ''))}
            />
          </Field>
        )}
        <Field id="h-type" label={f.type} hint={f.typeHint}>
          <Select
            value={d.audienceType}
            onChange={(e) => set('audienceType', e.target.value as Draft['audienceType'])}
          >
            <option value="">{f.typeAny}</option>
            <option value="homme">{f.typeHomme}</option>
            <option value="femme">{f.typeFemme}</option>
            <option value="unisex">{f.typeUnisex}</option>
          </Select>
        </Field>
      </div>
      {reach && (
        <p className="text-sm text-muted-foreground" data-testid="holiday-audience">
          {fill(m.audienceNow, { total: num(reach.total), reachable: num(reach.reachable) })}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-4">
        <Field id="h-benefit" label={f.benefit}>
          <Select
            value={d.benefit}
            onChange={(e) => set('benefit', e.target.value as Draft['benefit'])}
          >
            <option value="percent">{f.benefitPercent}</option>
            <option value="fixed">{f.benefitFixed}</option>
          </Select>
        </Field>
        <Field id="h-value" label={f.value}>
          <Input
            inputMode="numeric"
            value={d.value}
            onChange={(e) => set('value', e.target.value.replace(/\D/g, ''))}
          />
        </Field>
        {d.benefit === 'percent' && (
          <Field id="h-max" label={f.maxDiscount}>
            <Input
              inputMode="numeric"
              value={d.maxDiscount}
              onChange={(e) => set('maxDiscount', e.target.value.replace(/\D/g, ''))}
            />
          </Field>
        )}
        <Field id="h-min" label={f.minOrderTotal}>
          <Input
            inputMode="numeric"
            value={d.minOrderTotal}
            onChange={(e) => set('minOrderTotal', e.target.value.replace(/\D/g, ''))}
          />
        </Field>
      </div>
      <Field id="h-ru" label={f.textRu} hint={f.textHint}>
        <Textarea
          value={d.textRu}
          onChange={(e) => set('textRu', e.target.value)}
          maxLength={600}
        />
      </Field>
      <Field id="h-uz" label={f.textUz}>
        <Textarea
          value={d.textUz}
          onChange={(e) => set('textUz', e.target.value)}
          maxLength={600}
        />
      </Field>
      {state === 'failed' && <Notice title={f.failed} icon="alert" />}
      <div className="flex flex-wrap gap-2">
        <Button onClick={save} disabled={!ready || state === 'busy'}>
          {f.save}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={state === 'busy'}>
          {f.cancel}
        </Button>
      </div>
    </Card>
  );
}

function HolidayCard({
  h,
  language,
  onEdit,
  onChanged,
}: {
  h: HolidayDto;
  language: Language;
  onEdit: () => void;
  onChanged: () => Promise<void>;
}) {
  const m = holidaysMessages[language].holidays;
  const [ask, setAsk] = useState<'launch' | 'remove' | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');

  const run = async (what: 'launch' | 'remove') => {
    setState('busy');
    const res =
      what === 'launch'
        ? await browserApi.holidays.launch({ params: { id: h.id } })
        : await browserApi.holidays.remove({ params: { id: h.id } });
    if (res.status === 200) {
      setAsk(null);
      setState('idle');
      await onChanged();
    } else setState('failed');
  };

  const value =
    h.benefit === 'fixed'
      ? fill(m.benefitLine.fixed, { value: formatMoney(h.value, language) })
      : h.maxDiscount !== null
        ? fill(m.benefitLine.percentMax, {
            value: String(h.value),
            max: formatMoney(h.maxDiscount, language),
          })
        : fill(m.benefitLine.percent, { value: String(h.value) });

  return (
    <Card className="p-4 sm:p-5" data-testid={`holiday-${h.id}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="font-semibold">{h.name}</h2>
        <Badge tone={h.status === 'running' ? 'sage' : 'neutral'}>{m.status[h.status]}</Badge>
        <span className="text-sm text-muted-foreground">
          {fill(m.period, {
            from: formatCalendarDate(h.startsOn, language),
            to: formatCalendarDate(h.endsOn, language),
          })}{' '}
          · {value}
        </span>
      </div>
      {h.status !== 'draft' && (
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-6">
          {(
            [
              [m.stats.codes, num(h.stats.codes)],
              [m.stats.sent, num(h.stats.sent)],
              [m.stats.waiting, num(h.stats.waiting)],
              [m.stats.dropped, num(h.stats.dropped)],
              [m.stats.used, num(h.stats.used)],
              [m.stats.discount, formatMoney(h.stats.discount, language)],
            ] as const
          ).map(([label, v]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {h.status === 'draft' && (
        <div className="mt-4 grid gap-3">
          {ask && (
            <Notice title={ask === 'launch' ? m.launchConfirm : m.removeConfirm} icon="alert" />
          )}
          {state === 'failed' && <Notice title={m.launchFailed} icon="alert" />}
          <div className="flex flex-wrap gap-2">
            {ask ? (
              <>
                <Button onClick={() => run(ask)} disabled={state === 'busy'}>
                  {ask === 'launch' ? m.launch : m.remove}
                </Button>
                <Button variant="ghost" onClick={() => setAsk(null)} disabled={state === 'busy'}>
                  {m.form.cancel}
                </Button>
              </>
            ) : (
              <>
                <Button onClick={() => setAsk('launch')}>{m.launch}</Button>
                <Button variant="outline" onClick={onEdit}>
                  {m.edit}
                </Button>
                <Button variant="ghost" onClick={() => setAsk('remove')}>
                  {m.remove}
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
