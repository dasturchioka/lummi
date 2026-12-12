import {
  addDays,
  formatLocalDate,
  parseLocalDate,
  promoGiftValue,
  tashkentDay,
  tashkentDayStart,
  type Discount,
  type FinanceCosts,
  type MoneyDebt,
  type MoneyFigures,
  type MoneyQuery,
  type OrderProfit,
} from '@lummi/contracts';
import {
  and,
  certificates,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  notInArray,
  orderEvents,
  orders,
  pointsLots,
  refunds,
  sql,
  uzumSales,
  type DbOrTx,
} from '@lummi/db';
import { isReportRange, roundedAverage, type TashkentRange } from '../reports/report-range';

/**
 * The owner's money (TZ Etap 2 §2.12, ADR 0057): the figures behind the Home «Деньги» block.
 *
 * - **Which orders:** Mini App orders whose payment was first confirmed on a day of the range
 *   (Tashkent), and that are not cancelled or returned now (a cancel or return takes the sale
 *   back, so it drops out on every day). It is the TZ's «считается в момент оплаты».
 * - **Turnover** = items − the order's one discount (points included) − the refunds sent for it;
 *   delivery is never in it. Uzum is its sales' revenue on the days they sold (voided left out).
 * - **Profit** = the frozen snapshot's profit (#77), which already takes free delivery, the
 *   commission, the tax and the ad per sale off; an order or sale without a snapshot is
 *   `uncosted`. The margin is over the costed ones' revenue.
 * - **Bonuses** = what the one discount took off, by its type (a gift code counts at its regular
 *   price, ADR 0039), as of the payment.
 *
 * Integer so'm; every sum is exact in code. Call it inside one read-only snapshot.
 */

/** The range of the same length right before `range`. */
export function previousRange(range: TashkentRange): TashkentRange {
  // Tashkent has no daylight saving, so the day starts are a whole number of days apart
  const length =
    Math.round(
      (tashkentDayStart(range.to).getTime() - tashkentDayStart(range.from).getTime()) / 86_400_000,
    ) + 1;
  const to = formatLocalDate(addDays(parseLocalDate(range.from), -1));
  const from = formatLocalDate(addDays(parseLocalDate(to), -(length - 1)));
  return { from, to };
}

/** The asked period as Tashkent days ending today, or null for a custom range that is not valid. */
export function moneyRange(q: MoneyQuery, now: Date): TashkentRange | null {
  const today = formatLocalDate(tashkentDay(now));
  let range: TashkentRange;
  if (q.period === 'today') range = { from: today, to: today };
  else if (q.period === '7d')
    range = { from: formatLocalDate(addDays(parseLocalDate(today), -6)), to: today };
  else if (q.period === 'month') range = { from: `${today.slice(0, 7)}-01`, to: today };
  else {
    if (!q.from || !q.to) return null;
    range = { from: q.from, to: q.to };
  }
  return isReportRange(range) ? range : null;
}

type Kind = 'certificates' | 'points' | 'friendGift' | 'promo' | 'upgrade';
const KIND: Record<Discount['type'], Kind> = {
  certificate: 'certificates',
  points: 'points',
  friend_gift: 'friendGift',
  promo_code: 'promo',
  birthday_coupon: 'promo',
  upgrade_right: 'upgrade',
};

const blank = () => ({ count: 0, amount: 0 });

interface OrderRow {
  /** The Tashkent day the payment was first confirmed. */
  day: string;
  net: number;
  discount: Discount | null;
  discountAmount: number;
  profit: OrderProfit | null;
  isNew: boolean;
}
interface UzumRow {
  day: string;
  revenue: number;
  profit: OrderProfit | null;
}

/** Every counted order and Uzum sale of the range, each with its Tashkent day. */
async function loadMoney(
  db: DbOrTx,
  range: TashkentRange,
): Promise<{ orders: OrderRow[]; uzum: UzumRow[] }> {
  const start = tashkentDayStart(range.from);
  const end = tashkentDayStart(range.to, 1);

  const paid = db
    .select({
      orderId: orderEvents.orderId,
      at: sql<Date>`min(${orderEvents.createdAt})`.as('at'),
    })
    .from(orderEvents)
    .where(eq(orderEvents.action, 'confirm_payment'))
    .groupBy(orderEvents.orderId)
    .as('paid');

  const rows = await db
    .select({
      id: orders.id,
      day: sql<string>`to_char(${paid.at} at time zone 'Asia/Tashkent', 'YYYY-MM-DD')`,
      items: orders.itemsSubtotal,
      discountAmount: orders.discountAmount,
      discount: orders.discount,
      snapshot: orders.costs,
      isNew: sql<boolean>`not exists (
        select 1 from orders p
        where p.customer_id = ${orders.customerId} and p.id < ${orders.id} and p.status <> 'cancelled'
      )`,
    })
    .from(orders)
    .innerJoin(paid, eq(paid.orderId, orders.id))
    .where(
      and(
        sql`${paid.at} >= ${start.toISOString()}::timestamptz`,
        sql`${paid.at} < ${end.toISOString()}::timestamptz`,
        notInArray(orders.status, ['cancelled', 'returned']),
      ),
    );

  const refunded = new Map<number, number>();
  if (rows.length > 0) {
    const sums = await db
      .select({ orderId: refunds.orderId, amount: sql<number>`sum(${refunds.amount})::int` })
      .from(refunds)
      .where(
        inArray(
          refunds.orderId,
          rows.map((r) => r.id),
        ),
      )
      .groupBy(refunds.orderId);
    for (const s of sums) refunded.set(s.orderId, s.amount);
  }

  const uzum = await db
    .select({ day: uzumSales.soldOn, revenue: uzumSales.revenue, costs: uzumSales.costs })
    .from(uzumSales)
    .where(
      and(
        gte(uzumSales.soldOn, range.from),
        lte(uzumSales.soldOn, range.to),
        isNull(uzumSales.voidedAt),
      ),
    );

  return {
    orders: rows.map((o) => ({
      day: o.day,
      net: o.items - o.discountAmount - (refunded.get(o.id) ?? 0),
      discount: o.discount,
      discountAmount: o.discountAmount,
      profit: o.snapshot?.profit ?? null,
      isNew: o.isNew,
    })),
    uzum: uzum.map((s) => ({ day: s.day, revenue: s.revenue, profit: s.costs.profit })),
  };
}

/** The figures of some orders and Uzum sales (a whole range, or one of its days). */
function figuresOf(rows: OrderRow[], uzum: UzumRow[]): MoneyFigures {
  const bonus: Record<Kind, { count: number; amount: number }> = {
    certificates: blank(),
    points: blank(),
    friendGift: blank(),
    promo: blank(),
    upgrade: blank(),
  };
  let miniapp = 0;
  let isNewCount = 0;
  let profitSum = 0;
  let profitRevenue = 0;
  let uncosted = 0;
  for (const o of rows) {
    miniapp += o.net;
    if (o.isNew) isNewCount += 1;
    if (o.discount) {
      const b = bonus[KIND[o.discount.type]];
      b.count += 1;
      b.amount += o.discountAmount + promoGiftValue(o.discount);
    }
    if (o.profit) {
      profitSum += o.profit.profit;
      profitRevenue += o.profit.revenue;
    } else uncosted += 1;
  }
  let uzumTurnover = 0;
  for (const s of uzum) {
    uzumTurnover += s.revenue;
    if (s.profit) {
      profitSum += s.profit.profit;
      profitRevenue += s.profit.revenue;
    } else uncosted += 1;
  }

  const total = miniapp + uzumTurnover;
  const given = Object.values(bonus).reduce((sum, b) => sum + b.amount, 0);
  return {
    turnover: { total, miniapp, uzum: uzumTurnover },
    profit: {
      total: profitSum,
      margin: profitRevenue > 0 ? profitSum / profitRevenue : null,
      uncosted,
    },
    orders: {
      count: rows.length,
      new: isNewCount,
      repeat: rows.length - isNewCount,
      averageCheck: roundedAverage(miniapp, rows.length),
    },
    bonuses: {
      total: given,
      share: total > 0 ? given / total : null,
      ...bonus,
    },
  };
}

export async function moneyFigures(db: DbOrTx, range: TashkentRange): Promise<MoneyFigures> {
  const { orders: rows, uzum } = await loadMoney(db, range);
  return figuresOf(rows, uzum);
}

/**
 * What the costed sales cost besides the profit, part by part (TZ Etap 2 §2.12 Б «Продажи и
 * прибыль»): their goods (a gift sample with them), the delivery the shop pays (mailer + the BTS
 * charge − what the customer paid for delivery), the commission (online payment or Uzum), the tax
 * and the ad per sale. Sales without a snapshot are not in it, as in the profit.
 */
function costsOf(rows: OrderRow[], uzum: UzumRow[]): FinanceCosts {
  const costs: FinanceCosts = { goods: 0, freeDelivery: 0, commission: 0, tax: 0, ad: 0 };
  for (const p of [...rows.map((o) => o.profit), ...uzum.map((s) => s.profit)]) {
    if (!p) continue;
    costs.goods += p.goods + p.giftSample;
    costs.freeDelivery += p.mailer + p.btsCharge - p.deliveryPaid;
    costs.commission += p.commission;
    costs.tax += p.tax;
    costs.ad += p.adPerSale;
  }
  return costs;
}

/** What new customers' first orders took off in bonuses: the «price of a customer» bonus part. */
function newCustomerBonusesOf(rows: OrderRow[]): number {
  let sum = 0;
  for (const o of rows)
    if (o.isNew && o.discount) sum += o.discountAmount + promoGiftValue(o.discount);
  return sum;
}

/**
 * The same figures for every day of the range that had a payment or an Uzum sale, and for the
 * whole range, from one load (the «Финансы» report, TZ Etap 2 §2.12 Б). Days are Tashkent
 * `YYYY-MM-DD`, oldest first; a day with nothing is left out.
 */
export async function moneyDays(
  db: DbOrTx,
  range: TashkentRange,
): Promise<{
  days: Array<{
    day: string;
    figures: MoneyFigures;
    costs: FinanceCosts;
    newCustomerBonuses: number;
  }>;
  totals: MoneyFigures;
  totalCosts: FinanceCosts;
  totalNewCustomerBonuses: number;
}> {
  const { orders: rows, uzum } = await loadMoney(db, range);
  const days = [...new Set([...rows.map((o) => o.day), ...uzum.map((s) => s.day)])].sort();
  return {
    days: days.map((day) => {
      const dayRows = rows.filter((o) => o.day === day);
      const dayUzum = uzum.filter((s) => s.day === day);
      return {
        day,
        figures: figuresOf(dayRows, dayUzum),
        costs: costsOf(dayRows, dayUzum),
        newCustomerBonuses: newCustomerBonusesOf(dayRows),
      };
    }),
    totals: figuresOf(rows, uzum),
    totalCosts: costsOf(rows, uzum),
    totalNewCustomerBonuses: newCustomerBonusesOf(rows),
  };
}

/** What the shop owes its customers now: points on accounts, points coming, live certificates. */
export async function moneyDebt(db: DbOrTx, now: Date): Promise<MoneyDebt> {
  const in30 = new Date(now.getTime() + 30 * 86_400_000);
  const in7 = new Date(now.getTime() + 7 * 86_400_000);
  const [p] = await db
    .select({
      balance: sql<number>`coalesce(sum(${pointsLots.remaining}) filter (where ${pointsLots.availableAt} <= ${now.toISOString()}::timestamptz and ${pointsLots.expiresAt} > ${now.toISOString()}::timestamptz), 0)::int`,
      expiring: sql<number>`coalesce(sum(${pointsLots.remaining}) filter (where ${pointsLots.availableAt} <= ${now.toISOString()}::timestamptz and ${pointsLots.expiresAt} > ${now.toISOString()}::timestamptz and ${pointsLots.expiresAt} <= ${in30.toISOString()}::timestamptz), 0)::int`,
      coming: sql<number>`coalesce(sum(${pointsLots.remaining}) filter (where ${pointsLots.availableAt} > ${now.toISOString()}::timestamptz), 0)::int`,
    })
    .from(pointsLots)
    .where(gt(pointsLots.remaining, 0));
  const [c] = await db
    .select({
      active: sql<number>`count(*)::int`,
      amount: sql<number>`coalesce(sum(${certificates.amount}), 0)::int`,
      expiring: sql<number>`count(*) filter (where ${certificates.expiresAt} <= ${in7.toISOString()}::timestamptz)::int`,
    })
    .from(certificates)
    .where(
      and(
        isNull(certificates.usedByOrderId),
        isNull(certificates.closedAt),
        gt(certificates.expiresAt, now),
      ),
    );
  return {
    points: {
      balance: p?.balance ?? 0,
      expiringIn30Days: p?.expiring ?? 0,
      coming: p?.coming ?? 0,
    },
    certificates: {
      active: c?.active ?? 0,
      amount: c?.amount ?? 0,
      expiringIn7Days: c?.expiring ?? 0,
    },
  };
}
