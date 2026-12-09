import { loyaltyTables, type FinanceReport, type LoyaltyRow } from '@lummi/contracts';
import { fill, formatMoney, type Language } from '@lummi/i18n';
import { financeMessages } from '@lummi/i18n/finance';
import { Download } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TBody, TD, TH, THead, TR, Table } from '@/components/ui/table';
import type { AdminMessages } from '@/lib/i18n';
import { HowCounted, ReportRange, ReportTabs } from './report-chrome';

const HEADING = 'font-display text-[13px] leading-[1.35] tracking-[0.2em] uppercase';
const NBSP = String.fromCharCode(0xa0);

/** `0,612` as `61,2 %`; «—» when there is nothing to divide by. */
function percent(share: number | null): string {
  if (share === null) return '—';
  return `${(Math.round(share * 1000) / 10).toString().replace('.', ',')}${NBSP}%`;
}

/** `2026-12-10` as `10.12.2026`. */
const dayLabel = (day: string) => day.split('-').reverse().join('.');

type Totals = FinanceReport['totals'];

/**
 * The owner's «Финансы» (TZ Etap 2 §2.12 Б, ADR 0065): the Home «Деньги» figures for every day of
 * a range, what the sales cost part by part, the bonuses given and the customers. It only lays out
 * what the API computed (`moneyDays`); the Excel file has the same tables.
 */
export function FinanceReportView({
  t,
  language,
  data,
  asked,
  invalid,
}: {
  t: AdminMessages;
  language: Language;
  data: FinanceReport;
  /** The range the URL asked for, empty for the default one. */
  asked: { from?: string; to?: string };
  /** The asked range was refused; `data` is the default range. */
  invalid: boolean;
}) {
  const r = t.reports;
  const f = financeMessages[language].finance.report;
  const c = f.columns;
  const money = (n: number) => formatMoney(n, language);
  const exportHref = `/api/admin/finance/report/export?${new URLSearchParams({
    from: data.from,
    to: data.to,
    lang: language,
  })}`;
  const rows = [
    ...data.days.map((d) => ({
      key: d.day,
      label: dayLabel(d.day),
      figures: d.figures,
      costs: d.costs,
      newBonuses: d.newCustomerBonuses,
    })),
  ];
  const total = {
    key: 'total',
    label: f.total,
    figures: data.totals,
    costs: data.totalCosts,
    newBonuses: data.totalNewCustomerBonuses,
  };

  return (
    <>
      <PageHeader
        title={r.title}
        description={f.description}
        actions={
          <Button asChild variant="outline">
            <a href={exportHref} download>
              <Download strokeWidth={1.5} aria-hidden />
              {r.export}
            </a>
          </Button>
        }
      />
      <ReportTabs r={r} current="finance" asked={asked} />
      <ReportRange r={r} page="finance" range={data} asked={asked} invalid={invalid} />

      {data.days.length === 0 ? (
        <div className="grid gap-4 lg:gap-6">
          <EmptyState title={f.empty}>{f.emptyText}</EmptyState>
          {/* points burn and certificates end without a payment: they are still the period's */}
          <LoyaltySections data={data} language={language} />
        </div>
      ) : (
        <div className="grid gap-4 lg:gap-6">
          <HowCounted r={r}>
            {f.how.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </HowCounted>
          <Section title={f.salesTitle} note={uncosted(f.uncosted, data.totals)}>
            <Table>
              <THead>
                <TR>
                  <TH>{f.day}</TH>
                  <TH className="text-right">{c.orders}</TH>
                  <TH className="text-right">{c.turnover}</TH>
                  <TH className="text-right">{c.goods}</TH>
                  <TH className="text-right">{c.freeDelivery}</TH>
                  <TH className="text-right">{c.commission}</TH>
                  <TH className="text-right">{c.tax}</TH>
                  <TH className="text-right">{c.ad}</TH>
                  <TH className="text-right">{c.profit}</TH>
                  <TH className="text-right">{c.margin}</TH>
                </TR>
              </THead>
              <TBody>
                {[...rows, total].map((x) => (
                  <TR key={x.key} className={x.key === 'total' ? 'font-semibold' : undefined}>
                    <TD>{x.label}</TD>
                    <TD className="text-right">{x.figures.orders.count}</TD>
                    <TD className="text-right">{money(x.figures.turnover.total)}</TD>
                    <TD className="text-right">{money(x.costs.goods)}</TD>
                    <TD className="text-right">{money(x.costs.freeDelivery)}</TD>
                    <TD className="text-right">{money(x.costs.commission)}</TD>
                    <TD className="text-right">{money(x.costs.tax)}</TD>
                    <TD className="text-right">{money(x.costs.ad)}</TD>
                    <TD className="text-right">{money(x.figures.profit.total)}</TD>
                    <TD className="text-right">{percent(x.figures.profit.margin)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Section>

          <Section title={f.bonusesTitle}>
            <Table>
              <THead>
                <TR>
                  <TH>{f.day}</TH>
                  <TH className="text-right">{c.certificates}</TH>
                  <TH className="text-right">{c.points}</TH>
                  <TH className="text-right">{c.friendGift}</TH>
                  <TH className="text-right">{c.promo}</TH>
                  <TH className="text-right">{c.upgrade}</TH>
                  <TH className="text-right">{c.bonusesTotal}</TH>
                  <TH className="text-right">{c.bonusesShare}</TH>
                </TR>
              </THead>
              <TBody>
                {[...rows, total].map((x) => {
                  const b = x.figures.bonuses;
                  return (
                    <TR key={x.key} className={x.key === 'total' ? 'font-semibold' : undefined}>
                      <TD>{x.label}</TD>
                      <TD className="text-right">{money(b.certificates.amount)}</TD>
                      <TD className="text-right">{money(b.points.amount)}</TD>
                      <TD className="text-right">{money(b.friendGift.amount)}</TD>
                      <TD className="text-right">{money(b.promo.amount)}</TD>
                      <TD className="text-right">{money(b.upgrade.amount)}</TD>
                      <TD className="text-right">{money(b.total)}</TD>
                      <TD className="text-right">{percent(b.share)}</TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </Section>

          <Section
            title={f.customersTitle}
            note={
              <>
                {f.newCustomerCost}:{' '}
                <strong>{data.newCustomerCost === null ? '—' : money(data.newCustomerCost)}</strong>{' '}
                ({f.newCustomerCostNote})
              </>
            }
          >
            <Table>
              <THead>
                <TR>
                  <TH>{f.day}</TH>
                  <TH className="text-right">{c.newCustomers}</TH>
                  <TH className="text-right">{c.repeatCustomers}</TH>
                  <TH className="text-right">{c.newCustomerBonuses}</TH>
                </TR>
              </THead>
              <TBody>
                {[...rows, total].map((x) => (
                  <TR key={x.key} className={x.key === 'total' ? 'font-semibold' : undefined}>
                    <TD>{x.label}</TD>
                    <TD className="text-right">{x.figures.orders.new}</TD>
                    <TD className="text-right">{x.figures.orders.repeat}</TD>
                    <TD className="text-right">{money(x.newBonuses)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <h3 className="px-5 pt-4 pb-1 text-small font-medium">{f.tiersTitle}</h3>
            <dl className="grid gap-1 px-5 pb-4 text-small">
              {data.tiers.map((tier) => (
                <div key={tier.key ?? 'none'} className="flex justify-between gap-3">
                  <dt>{(language === 'uz' ? tier.nameUz : tier.nameRu) ?? f.noTier}</dt>
                  <dd className="tabular-nums">{tier.count}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <LoyaltySections data={data} language={language} />
        </div>
      )}
    </>
  );
}

/** «Баллы», «Сертификаты», «Рефералы» (ADR 0061): label/value tables, then the top inviters. */
function LoyaltySections({ data, language }: { data: FinanceReport; language: Language }) {
  const l = financeMessages[language].finance.report.loyalty;
  const tables = loyaltyTables(data, l);
  const value = (r: LoyaltyRow) =>
    r.value === null
      ? '—'
      : r.kind === 'money'
        ? formatMoney(r.value, language)
        : r.kind === 'share'
          ? percent(r.value)
          : String(r.value);
  const kv = (rows: LoyaltyRow[]) => (
    <dl className="grid gap-1 px-5 pb-4 text-small">
      {rows.map((r) => (
        <div key={r.label} className="flex justify-between gap-3">
          <dt>{r.label}</dt>
          <dd className="tabular-nums">{value(r)}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <>
      <Section title={l.pointsTitle} note={l.pointsHow}>
        {kv(tables.points)}
      </Section>
      <Section title={l.certificatesTitle}>{kv(tables.certificates)}</Section>
      <Section title={l.referralsTitle}>
        {kv(tables.referrals)}
        {data.referrals.topInviters.length > 0 && (
          <>
            <h3 className="px-5 pb-1 text-small font-medium">{l.topInviters}</h3>
            <Table>
              <THead>
                <TR>
                  <TH>{l.inviter}</TH>
                  <TH className="text-right">{l.opens}</TH>
                  <TH className="text-right">{l.friends}</TH>
                  <TH className="text-right">{l.pointsGiven}</TH>
                  <TH className="text-right">{l.revenue}</TH>
                  <TH className="text-right">{l.profit}</TH>
                </TR>
              </THead>
              <TBody>
                {data.referrals.topInviters.map((i) => (
                  <TR key={i.inviterId}>
                    <TD>{i.username ? `${i.name} (@${i.username})` : i.name}</TD>
                    <TD className="text-right">{i.opens}</TD>
                    <TD className="text-right">{i.friends}</TD>
                    <TD className="text-right">{formatMoney(i.pointsGiven, language)}</TD>
                    <TD className="text-right">{formatMoney(i.revenue, language)}</TD>
                    <TD className="text-right">{formatMoney(i.profit, language)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </>
        )}
      </Section>
    </>
  );
}

function uncosted(text: string, totals: Totals): string | undefined {
  const n = totals.profit.uncosted;
  return n > 0 ? fill(text, { n: String(n) }) : undefined;
}

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="overflow-hidden">
      <h2 className={`${HEADING} px-5 pt-4 pb-2`}>{title}</h2>
      {note && <p className="px-5 pb-2 text-small text-muted-foreground">{note}</p>}
      {children}
    </Card>
  );
}
