import {
  addDays,
  formatLocalDate,
  parseLocalDate,
  promoGiftValue,
  tashkentDay,
  tashkentDayStart,
  type Discount,
  type MoneyDebt,
  type MoneyFigures,
  type MoneyQuery,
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

export async function moneyFigures(db: DbOrTx, range: TashkentRange): Promise<MoneyFigures> {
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
    miniapp += o.items - o.discountAmount - (refunded.get(o.id) ?? 0);
    if (o.isNew) isNewCount += 1;
    if (o.discount) {
      const b = bonus[KIND[o.discount.type]];
      b.count += 1;
      b.amount += o.discountAmount + promoGiftValue(o.discount);
    }
    const p = o.snapshot?.profit ?? null;
    if (p) {
      profitSum += p.profit;
      profitRevenue += p.revenue;
    } else uncosted += 1;
  }

  const uzum = await db
    .select({ revenue: uzumSales.revenue, costs: uzumSales.costs })
    .from(uzumSales)
    .where(
      and(
        gte(uzumSales.soldOn, range.from),
        lte(uzumSales.soldOn, range.to),
        isNull(uzumSales.voidedAt),
      ),
    );
  let uzumTurnover = 0;
  for (const s of uzum) {
    uzumTurnover += s.revenue;
    const p = s.costs.profit;
    if (p) {
      profitSum += p.profit;
      profitRevenue += p.revenue;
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
