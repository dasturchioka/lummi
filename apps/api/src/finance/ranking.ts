import type {
  MarketingMonth,
  MarketingMonthPick,
  RankingReport,
  RankingRow,
  RankingVerdict,
} from '@lummi/contracts';
import {
  and,
  campaignLinks,
  campaignOpens,
  customers,
  gte,
  inArray,
  isNotNull,
  lt,
  marketingCampaigns,
  marketingExpenses,
  notInArray,
  orders,
  sql,
  lte,
  type DbOrTx,
} from '@lummi/db';
import { formatLocalDate, parseLocalDate, tashkentDay, tashkentDayStart } from '@lummi/contracts';
import { readSettings } from '../settings/settings.service';
import type { TashkentRange } from '../reports/report-range';

/** Money counts once the payment is confirmed (ADR 0057): an order still waiting is no sale. */
const paidOrder = sql`exists (
  select 1 from order_events e where e.order_id = ${orders.id} and e.action = 'confirm_payment')`;

const DAY = 86_400_000;

const daysBetween = (from: string, to: string): number => {
  const a = parseLocalDate(from);
  const b = parseLocalDate(to);
  return (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / DAY;
};

export const verdictOf = (
  payback: number | null,
  t: { green: number; yellow: number },
): RankingVerdict =>
  payback === null ? 'none' : payback >= t.green ? 'green' : payback >= t.yellow ? 'yellow' : 'red';

/**
 * «Что работает лучше» (TZ Etap 2 §2.13 п. 4, ADR 0060): each campaign over a range of Tashkent
 * days. Spent = its expenses dated in the range. Clicks = customers who opened one of its links in
 * the range. New customers = those tied to it (`first_campaign_id`) whose first standing order fell
 * in the range; their revenue and profit are what their standing orders brought in the 30 and 90
 * days from that first order (turnover as in ADR 0057: items less the discount; profit the frozen
 * snapshot's). Payback = profit in 90 days ÷ spent. General marketing is in no campaign's row but
 * in the overall price of a customer. `counting` is true while fewer than 90 days have passed
 * since the campaign began (its start date, else the day it was made), as of `now`: the 90-day
 * payback is not final yet («ещё считается»).
 */
export async function marketingRanking(
  db: DbOrTx,
  range: TashkentRange,
  now: Date = new Date(),
): Promise<RankingReport> {
  const today = formatLocalDate(tashkentDay(now));
  const start = tashkentDayStart(range.from);
  const end = tashkentDayStart(range.to, 1);
  const s = await readSettings(db, ['finance.roi.green', 'finance.roi.yellow']);
  const thresholds = { green: s['finance.roi.green'], yellow: s['finance.roi.yellow'] };

  const campaigns = await db.select().from(marketingCampaigns);
  const spentRows = await db
    .select({
      campaignId: marketingExpenses.campaignId,
      sum: sql<number>`sum(${marketingExpenses.amount})::int`,
    })
    .from(marketingExpenses)
    .where(
      and(gte(marketingExpenses.spentOn, range.from), lte(marketingExpenses.spentOn, range.to)),
    )
    .groupBy(marketingExpenses.campaignId);
  const spent = new Map(spentRows.map((r) => [r.campaignId, r.sum]));
  const totalSpent = spentRows.reduce((a, r) => a + r.sum, 0);

  // every customer whose first standing order is in the range, with that order's time
  const firsts = await db
    .select({
      customerId: orders.customerId,
      firstAt: sql<Date>`min(${orders.createdAt})`.as('first_at'),
    })
    .from(orders)
    .where(and(sql`${orders.status} <> 'cancelled'`, paidOrder))
    .groupBy(orders.customerId)
    .having(
      and(
        sql`min(${orders.createdAt}) >= ${start.toISOString()}::timestamptz`,
        sql`min(${orders.createdAt}) < ${end.toISOString()}::timestamptz`,
      ),
    );
  const firstAt = new Map(firsts.map((f) => [f.customerId, new Date(f.firstAt)]));
  const ids = [...firstAt.keys()];
  const tied = ids.length
    ? await db
        .select({ id: customers.id, campaignId: customers.firstCampaignId })
        .from(customers)
        .where(inArray(customers.id, ids))
    : [];
  const campaignOf = new Map(tied.map((c) => [c.id, c.campaignId]));

  const bought = ids.length
    ? await db
        .select({
          customerId: orders.customerId,
          at: orders.createdAt,
          items: orders.itemsSubtotal,
          discount: orders.discountAmount,
          snapshot: orders.costs,
        })
        .from(orders)
        .where(
          and(
            inArray(orders.customerId, ids),
            notInArray(orders.status, ['cancelled', 'returned']),
            paidOrder,
          ),
        )
    : [];

  const clicks = await db
    .select({
      campaignId: campaignLinks.campaignId,
      n: sql<number>`count(distinct ${campaignOpens.customerId})::int`,
    })
    .from(campaignOpens)
    .innerJoin(campaignLinks, sql`${campaignLinks.id} = ${campaignOpens.linkId}`)
    .where(
      and(
        isNotNull(campaignLinks.campaignId),
        gte(campaignOpens.openedAt, start),
        lt(campaignOpens.openedAt, end),
      ),
    )
    .groupBy(campaignLinks.campaignId);
  const clickOf = new Map(clicks.map((c) => [c.campaignId, c.n]));

  const rows: RankingRow[] = campaigns.map((c) => {
    const mine = ids.filter((id) => campaignOf.get(id) === c.id);
    let revenue30 = 0;
    let revenue90 = 0;
    let profit30 = 0;
    let profit90 = 0;
    const mineSet = new Set(mine);
    for (const o of bought) {
      if (!mineSet.has(o.customerId)) continue;
      const age = o.at.getTime() - firstAt.get(o.customerId)!.getTime();
      const rev = o.items - o.discount;
      const prof = o.snapshot?.profit?.profit ?? 0;
      if (age < 30 * DAY) {
        revenue30 += rev;
        profit30 += prof;
      }
      if (age < 90 * DAY) {
        revenue90 += rev;
        profit90 += prof;
      }
    }
    const sp = spent.get(c.id) ?? 0;
    const clicksN = clickOf.get(c.id) ?? 0;
    const payback = sp > 0 ? profit90 / sp : null;
    return {
      campaignId: c.id,
      name: c.name,
      channel: c.channel,
      spent: sp,
      clicks: clicksN,
      newCustomers: mine.length,
      conversion: clicksN > 0 ? mine.length / clicksN : null,
      cac: mine.length > 0 && sp > 0 ? Math.round(sp / mine.length) : null,
      revenue30,
      revenue90,
      profit30,
      profit90,
      payback,
      verdict: verdictOf(payback, thresholds),
      counting: daysBetween(c.startsOn ?? formatLocalDate(tashkentDay(c.createdAt)), today) < 90,
    };
  });
  // a campaign with nothing in the range stays out; the best payback first, no payback last
  const shown = rows
    .filter((r) => r.spent > 0 || r.clicks > 0 || r.newCustomers > 0)
    .sort((a, b) => (b.payback ?? -Infinity) - (a.payback ?? -Infinity) || b.spent - a.spent);

  return {
    range,
    rows: shown,
    totalSpent,
    generalSpent: spent.get(null) ?? 0,
    newCustomers: ids.length,
    overallCac: ids.length > 0 && totalSpent > 0 ? Math.round(totalSpent / ids.length) : null,
    thresholds,
  };
}

const pick = (r: RankingRow): MarketingMonthPick => ({
  campaignId: r.campaignId,
  name: r.name,
  channel: r.channel,
  payback: r.payback!,
  verdict: r.verdict,
});

/**
 * The Home «Маркетинг за месяц» row (TZ Etap 2 §2.13 п. 6, ADR 0063): the ranking of the current
 * Tashkent month so far, boiled down. Spent and new customers are the ranking's totals (general
 * marketing and customers with no source included), so the price of a customer is the same as the
 * ranking's. Best and worst are the first and last campaign that has a payback (some spend); the
 * worst is left out when only one has.
 */
export async function marketingMonth(db: DbOrTx, now: Date): Promise<MarketingMonth> {
  const today = formatLocalDate(tashkentDay(now));
  const range = { from: `${today.slice(0, 7)}-01`, to: today };
  const report = await marketingRanking(db, range, now);
  const withPayback = report.rows.filter((r) => r.payback !== null);
  return {
    range,
    spent: report.totalSpent,
    newCustomers: report.newCustomers,
    overallCac: report.overallCac,
    best: withPayback.length > 0 ? pick(withPayback[0]!) : null,
    worst: withPayback.length > 1 ? pick(withPayback[withPayback.length - 1]!) : null,
  };
}
