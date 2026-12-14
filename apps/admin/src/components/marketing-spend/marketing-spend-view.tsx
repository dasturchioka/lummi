'use client';

import {
  EXPENSE_TYPES,
  MARKETING_CHANNELS,
  type Campaign,
  type CampaignBody,
  type ExpenseType,
} from '@lummi/contracts';
import { fill, formatCalendarDate, formatMoney, type Language } from '@lummi/i18n';
import { marketingSpendMessages } from '@lummi/i18n/marketing-spend';
import { formatLocalDate, tashkentDay, type Expense } from '@lummi/contracts';
import type { RankingReport } from '@lummi/contracts';
import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { Select } from '@/components/ui/select';
import { boxSetsOf, type BoxSet } from '@/lib/box-sets';
import { browserApi } from '@/lib/api';
import { useSyncedState } from '@/lib/use-synced-state';

type Ref = { id: number; code: string };
type Draft = {
  name: string;
  channel: CampaignBody['channel'];
  startsOn: string;
  endsOn: string;
  plannedBudget: string;
  promoCodeId: string;
  linkIds: number[];
  comment: string;
  archived: boolean;
};
const EMPTY: Draft = {
  name: '',
  channel: 'blogger',
  startsOn: '',
  endsOn: '',
  plannedBudget: '',
  promoCodeId: '',
  linkIds: [],
  comment: '',
  archived: false,
};
const draftOf = (c: Campaign): Draft => ({
  name: c.name,
  channel: c.channel,
  startsOn: c.startsOn ?? '',
  endsOn: c.endsOn ?? '',
  plannedBudget: String(c.plannedBudget),
  promoCodeId: c.promoCodeId === null ? '' : String(c.promoCodeId),
  linkIds: c.links.map((l) => l.id),
  comment: c.comment ?? '',
  archived: c.archived,
});
const bodyOf = (d: Draft): CampaignBody => ({
  name: d.name.trim(),
  channel: d.channel,
  startsOn: d.startsOn || null,
  endsOn: d.endsOn || null,
  plannedBudget: Number(d.plannedBudget || 0),
  promoCodeId: d.promoCodeId === '' ? null : Number(d.promoCodeId),
  linkIds: d.linkIds,
  comment: d.comment.trim() || null,
  archived: d.archived,
});
// the Tashkent calendar day: between 00:00 and 05:00 there the UTC date is still yesterday
const today = () => formatLocalDate(tashkentDay(new Date()));

/**
 * «Маркетинговые расходы» (TZ Etap 2 §2.13, ADR 0059): campaigns with a budget and how much of it
 * is spent, the expense list, and the gift to a blogger that takes bottles out of the stock.
 */
export function MarketingSpendView(props: {
  language: Language;
  initialCampaigns: Campaign[];
  initialExpenses: { items: Expense[]; total: number };
  links: Ref[];
  promos: Ref[];
  fragrances: { id: number; name: string }[];
  sets?: BoxSet[];
}) {
  const { language } = props;
  const m = marketingSpendMessages[language].marketingSpend;
  const [campaigns, setCampaigns] = useSyncedState(props.initialCampaigns);
  const [expenses, setExpenses] = useSyncedState(props.initialExpenses);
  const [editing, setEditing] = useState<{ id: number | null; draft: Draft } | null>(null);
  const money = (n: number) => formatMoney(n, language);

  const reload = async () => {
    const [c, e] = await Promise.all([
      browserApi.marketing.campaigns(),
      browserApi.marketing.expenses({ query: {} }),
    ]);
    if (c.status === 200) setCampaigns(c.body.items);
    if (e.status === 200) setExpenses(e.body);
  };

  return (
    <>
      <PageHeader
        title={m.title}
        description={m.description}
        actions={
          <Button
            className="max-sm:w-full"
            disabled={editing !== null}
            onClick={() => setEditing({ id: null, draft: EMPTY })}
          >
            {m.newCampaign}
          </Button>
        }
      />
      <RankingBlock language={language} />
      {editing && (
        <CampaignForm
          {...props}
          initial={editing}
          onCancel={() => setEditing(null)}
          onDone={async () => {
            setEditing(null);
            await reload();
          }}
        />
      )}
      <h2 className="mt-6 mb-2 text-lg font-medium">{m.campaigns}</h2>
      {campaigns.length === 0 && <p className="text-muted-foreground">{m.noCampaigns}</p>}
      <div className="grid gap-3">
        {campaigns.map((c) => (
          <Card key={c.id} className="flex flex-wrap items-center gap-3 p-4" data-testid="campaign">
            <div className="min-w-0 flex-1">
              <div className="font-medium">
                {c.name} <Badge>{m.channel[c.channel]}</Badge>{' '}
                {c.origin && <Badge>{m.origin[c.origin]}</Badge>}
                {c.archived && <Badge>{m.archived}</Badge>}
              </div>
              <div className="text-sm text-muted-foreground">
                {c.startsOn && c.endsOn
                  ? `${formatCalendarDate(c.startsOn, language)} — ${formatCalendarDate(c.endsOn, language)} · `
                  : ''}
                {c.plannedBudget > 0
                  ? fill(m.spentOf, { spent: money(c.spent), budget: money(c.plannedBudget) })
                  : fill(m.noBudget, { spent: money(c.spent) })}
              </div>
            </div>
            <Button
              variant="outline"
              onClick={() => setEditing({ id: c.id, draft: draftOf(c) })}
              disabled={editing !== null}
            >
              {m.edit}
            </Button>
          </Card>
        ))}
      </div>
      <ExpenseSection
        {...props}
        campaigns={campaigns.filter((c) => !c.archived)}
        expenses={expenses}
        onChanged={reload}
      />
      <GiftSection {...props} campaigns={campaigns.filter((c) => !c.archived)} onChanged={reload} />
    </>
  );
}

function CampaignForm({
  language,
  links,
  promos,
  initial,
  onDone,
  onCancel,
}: {
  language: Language;
  links: Ref[];
  promos: Ref[];
  initial: { id: number | null; draft: Draft };
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const f = marketingSpendMessages[language].marketingSpend.form;
  const m = marketingSpendMessages[language].marketingSpend;
  const [d, setD] = useState(initial.draft);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setState('busy');
    const body = bodyOf(d);
    const res =
      initial.id === null
        ? await browserApi.marketing.createCampaign({ body })
        : await browserApi.marketing.updateCampaign({ params: { id: initial.id }, body });
    if (res.status === 200 || res.status === 201) await onDone();
    else setState('failed');
  };
  return (
    <Card className="mt-4 grid gap-4 p-4 sm:p-5" data-testid="campaign-form">
      <Field id="mc-name" label={f.name}>
        <Input value={d.name} onChange={(e) => set('name', e.target.value)} maxLength={120} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-4">
        <Field id="mc-channel" label={f.channel}>
          <Select
            value={d.channel}
            onChange={(e) => set('channel', e.target.value as Draft['channel'])}
          >
            {MARKETING_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {m.channel[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="mc-from" label={f.startsOn}>
          <Input type="date" value={d.startsOn} onChange={(e) => set('startsOn', e.target.value)} />
        </Field>
        <Field id="mc-to" label={f.endsOn}>
          <Input type="date" value={d.endsOn} onChange={(e) => set('endsOn', e.target.value)} />
        </Field>
        <Field id="mc-budget" label={f.plannedBudget}>
          <Input
            inputMode="numeric"
            value={d.plannedBudget}
            onChange={(e) => set('plannedBudget', e.target.value.replace(/\D/g, ''))}
          />
        </Field>
      </div>
      <Field id="mc-promo" label={f.promoCode}>
        <Select value={d.promoCodeId} onChange={(e) => set('promoCodeId', e.target.value)}>
          <option value="">{f.noPromo}</option>
          {promos.map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.code}
            </option>
          ))}
        </Select>
      </Field>
      {links.length > 0 && (
        <fieldset className="grid gap-1">
          <legend className="mb-1 text-sm font-medium">{f.links}</legend>
          <div className="flex flex-wrap gap-3">
            {links.map((l) => (
              <label key={l.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={d.linkIds.includes(l.id)}
                  onChange={(e) =>
                    set(
                      'linkIds',
                      e.target.checked ? [...d.linkIds, l.id] : d.linkIds.filter((x) => x !== l.id),
                    )
                  }
                />
                {l.code}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Field id="mc-comment" label={f.comment}>
        <Input
          value={d.comment}
          onChange={(e) => set('comment', e.target.value)}
          maxLength={1000}
        />
      </Field>
      {initial.id !== null && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={d.archived}
            onChange={(e) => set('archived', e.target.checked)}
          />
          {f.archived}
        </label>
      )}
      {state === 'failed' && <Notice title={f.failed} icon="alert" />}
      <div className="flex gap-2">
        <Button onClick={save} disabled={state === 'busy' || d.name.trim() === ''}>
          {f.save}
        </Button>
        <Button variant="outline" onClick={onCancel}>
          {f.cancel}
        </Button>
      </div>
    </Card>
  );
}

function ExpenseSection({
  language,
  campaigns,
  expenses,
  onChanged,
}: {
  language: Language;
  campaigns: Campaign[];
  expenses: { items: Expense[]; total: number };
  onChanged: () => Promise<void>;
}) {
  const m = marketingSpendMessages[language].marketingSpend;
  const e = m.expense;
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [campaign, setCampaign] = useState('');
  const [type, setType] = useState<ExpenseType>('ads');
  const [comment, setComment] = useState('');
  const [failed, setFailed] = useState(false);
  const money = (n: number) => formatMoney(n, language);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    setFailed(false);
    const res = await browserApi.marketing.createExpense({
      body: {
        spentOn: date,
        amount: Number(amount),
        campaignId: campaign === '' ? null : Number(campaign),
        type,
        comment: comment.trim() || null,
      },
    });
    if (res.status === 201) {
      setAmount('');
      setComment('');
      await onChanged();
    } else setFailed(true);
    setBusy(false);
  };
  return (
    <>
      <h2 className="mt-8 mb-2 text-lg font-medium">{m.expenses}</h2>
      <Card className="grid gap-4 p-4 sm:p-5" data-testid="expense-form">
        <div className="grid gap-4 sm:grid-cols-4">
          <Field id="ex-date" label={e.date}>
            <Input type="date" value={date} onChange={(x) => setDate(x.target.value)} />
          </Field>
          <Field id="ex-amount" label={e.amount}>
            <Input
              inputMode="numeric"
              value={amount}
              onChange={(x) => setAmount(x.target.value.replace(/\D/g, ''))}
            />
          </Field>
          <Field id="ex-campaign" label={e.campaign}>
            <Select value={campaign} onChange={(x) => setCampaign(x.target.value)}>
              <option value="">{m.general}</option>
              {campaigns.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="ex-type" label={e.type}>
            <Select value={type} onChange={(x) => setType(x.target.value as ExpenseType)}>
              {EXPENSE_TYPES.filter((t) => t !== 'blogger_gift').map((t) => (
                <option key={t} value={t}>
                  {e.types[t]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field id="ex-comment" label={e.comment}>
          <Input value={comment} onChange={(x) => setComment(x.target.value)} maxLength={500} />
        </Field>
        {failed && <Notice title={e.failed} icon="alert" />}
        <div>
          <Button onClick={add} disabled={busy || !(Number(amount) >= 1)}>
            {e.add}
          </Button>
        </div>
      </Card>
      {expenses.items.length === 0 ? (
        <p className="mt-3 text-muted-foreground">{m.noExpenses}</p>
      ) : (
        <div className="mt-3 grid gap-2">
          <p className="text-sm font-medium" data-testid="expense-total">
            {fill(m.total, { total: money(expenses.total) })}
          </p>
          {expenses.items.map((x) => (
            <Card
              key={x.id}
              className="flex flex-wrap items-center gap-3 p-3"
              data-testid="expense"
            >
              <div className="min-w-0 flex-1 text-sm">
                <span className="font-medium">{money(x.amount)}</span> · {e.types[x.type]} ·{' '}
                {x.campaignName ?? m.general} · {formatCalendarDate(x.spentOn, language)}
                {x.gift && (
                  <div className="text-muted-foreground">
                    {x.gift
                      .map((g) =>
                        fill(m.gift.lines, { name: g.name, ml: String(g.ml), qty: String(g.qty) }),
                      )
                      .join(', ')}
                  </div>
                )}
                {x.comment && <div className="text-muted-foreground">{x.comment}</div>}
              </div>
              {x.type !== 'blogger_gift' && (
                <Button
                  variant="outline"
                  onClick={async () => {
                    await browserApi.marketing.deleteExpense({ params: { id: x.id } });
                    await onChanged();
                  }}
                >
                  {e.delete}
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function GiftSection({
  language,
  campaigns,
  fragrances,
  sets: initialSets = [],
  onChanged,
}: {
  language: Language;
  campaigns: Campaign[];
  fragrances: { id: number; name: string }[];
  sets?: BoxSet[];
  onChanged: () => Promise<void>;
}) {
  const m = marketingSpendMessages[language].marketingSpend;
  const g = m.gift;
  const [sets, setSets] = useSyncedState(initialSets);
  // a fragrance's id, or `set:<key>`
  const [item, setItem] = useState(fragrances[0] ? String(fragrances[0].id) : '');
  const setKey = item.startsWith('set:') ? item.slice(4) : null;
  const [ml, setMl] = useState<'10' | '30' | '50'>('30');
  const [qty, setQty] = useState('1');
  const [campaign, setCampaign] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed' | 'short'>('idle');
  const give = async () => {
    setState('busy');
    const res = await browserApi.marketing.gift({
      body: {
        spentOn: today(),
        campaignId: campaign === '' ? null : Number(campaign),
        items: [
          setKey === null
            ? { fragranceId: Number(item), ml: Number(ml) as 10 | 30 | 50, qty: Number(qty) }
            : { setKey, qty: Number(qty) },
        ],
        comment: null,
      },
    });
    if (res.status === 201) {
      setQty('1');
      await onChanged();
      // the set's count on the shelf is in the list's label
      if (setKey !== null) {
        const list = await browserApi.sets.list();
        if (list.status === 200) setSets(boxSetsOf(list.body, language));
      }
      setState('done');
    } else setState(res.status === 409 && res.body.code === 'stock_short' ? 'short' : 'failed');
  };
  return (
    <>
      <h2 className="mt-8 mb-1 text-lg font-medium">{g.title}</h2>
      <p className="mb-2 text-sm text-muted-foreground">{g.hint}</p>
      <Card className="grid gap-4 p-4 sm:p-5" data-testid="gift-form">
        <div className="grid gap-4 sm:grid-cols-4">
          <Field id="gf-fragrance" label={g.fragrance}>
            <Select value={item} onChange={(x) => setItem(x.target.value)}>
              {sets.map((s) => (
                <option key={s.key} value={`set:${s.key}`}>
                  {fill(g.setOption, { name: s.name, n: String(s.available) })}
                </option>
              ))}
              {fragrances.map((f) => (
                <option key={f.id} value={String(f.id)}>
                  {f.name}
                </option>
              ))}
            </Select>
          </Field>
          {/* a set has its own vials: nothing to choose */}
          {setKey === null && (
            <Field id="gf-ml" label={g.ml}>
              <Select value={ml} onChange={(x) => setMl(x.target.value as '10' | '30' | '50')}>
                <option value="10">10</option>
                <option value="30">30</option>
                <option value="50">50</option>
              </Select>
            </Field>
          )}
          <Field id="gf-qty" label={g.qty}>
            <Input
              inputMode="numeric"
              value={qty}
              onChange={(x) => setQty(x.target.value.replace(/\D/g, ''))}
            />
          </Field>
          <Field id="gf-campaign" label={m.expense.campaign}>
            <Select value={campaign} onChange={(x) => setCampaign(x.target.value)}>
              <option value="">{m.general}</option>
              {campaigns.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {state === 'failed' && <Notice title={g.failed} icon="alert" />}
        {state === 'short' && (
          <Notice title={setKey === null ? g.short : g.shortSet} icon="alert" />
        )}
        {state === 'done' && (
          <p role="status" className="text-sm font-medium">
            {g.done}
          </p>
        )}
        <div>
          <Button onClick={give} disabled={state === 'busy' || item === '' || !(Number(qty) >= 1)}>
            {g.give}
          </Button>
        </div>
      </Card>
    </>
  );
}

const VERDICT_CLASS = {
  green: 'bg-sage/30',
  yellow: 'bg-stone/60',
  red: 'bg-alert-wash',
  none: 'bg-muted',
} as const;

const iso = (d: Date) => formatLocalDate(tashkentDay(d));

/** «Что работает лучше» (TZ Etap 2 §2.13 п. 4, ADR 0060): campaigns by payback over a range. */
function RankingBlock({ language }: { language: Language }) {
  const r = marketingSpendMessages[language].marketingSpend.ranking;
  const [from, setFrom] = useState(() => iso(new Date(Date.now() - 29 * 86_400_000)));
  const [to, setTo] = useState(() => iso(new Date()));
  const [report, setReport] = useState<RankingReport | null>(null);
  const [failed, setFailed] = useState(false);
  const money = (n: number) => formatMoney(n, language);
  const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);

  useEffect(() => {
    let live = true;
    void browserApi.finance.marketingRanking({ query: { from, to } }).then((res) => {
      if (!live) return;
      setFailed(res.status !== 200);
      if (res.status === 200) setReport(res.body);
    });
    return () => {
      live = false;
    };
  }, [from, to]);

  return (
    <section className="mt-6" data-testid="ranking">
      <h2 className="mb-1 text-lg font-medium">{r.title}</h2>
      {report && (
        <p className="mb-3 text-sm text-muted-foreground">
          {fill(r.hint, {
            green: String(report.thresholds.green).replace('.', ','),
            yellow: String(report.thresholds.yellow).replace('.', ','),
          })}
        </p>
      )}
      <div className="mb-3 flex flex-wrap items-end gap-4">
        <div className="grid max-w-md flex-1 gap-4 sm:grid-cols-2">
          <Field id="rk-from" label={r.from}>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field id="rk-to" label={r.to}>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        {/* the same range and language as the list; a file, so a plain download link */}
        <Button asChild variant="outline">
          <a
            href={`/api/admin/finance/marketing-ranking/export?${new URLSearchParams({ from, to, lang: language })}`}
            download
            data-testid="ranking-export"
          >
            <Download strokeWidth={1.5} aria-hidden />
            {r.export}
          </a>
        </Button>
      </div>
      {failed && <Notice title={r.loadFailed} icon="alert" />}
      {report && report.rows.length === 0 && !failed && (
        <p className="text-muted-foreground">{r.empty}</p>
      )}
      {report && report.rows.length > 0 && (
        <div className="grid gap-2">
          {report.rows.map((x) => (
            <Card key={x.campaignId} className="grid gap-2 p-4" data-testid="ranking-row">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{x.name}</span>
                <span
                  className={`rounded-button px-2 py-0.5 text-xs ${VERDICT_CLASS[x.verdict]}`}
                  data-testid="ranking-verdict"
                >
                  {r.verdict[x.verdict]}
                  {x.payback !== null &&
                    ` · ${String(Math.round(x.payback * 10) / 10).replace('.', ',')}×`}
                </span>
                {x.counting && (
                  <span className="text-xs text-muted-foreground" data-testid="ranking-counting">
                    {r.counting}
                  </span>
                )}
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                {(
                  [
                    [r.spent, money(x.spent)],
                    [r.clicks, String(x.clicks)],
                    [r.newCustomers, String(x.newCustomers)],
                    [r.conversion, pct(x.conversion)],
                    [r.cac, x.cac === null ? '—' : money(x.cac)],
                    [r.profit30, money(x.profit30)],
                    [r.profit90, money(x.profit90)],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          ))}
        </div>
      )}
      {report && (
        <p className="mt-2 text-sm text-muted-foreground" data-testid="ranking-overall">
          {fill(r.overall, {
            total: money(report.totalSpent),
            general: money(report.generalSpent),
            customers: String(report.newCustomers),
            cac: report.overallCac === null ? '—' : money(report.overallCac),
          })}
        </p>
      )}
    </section>
  );
}
