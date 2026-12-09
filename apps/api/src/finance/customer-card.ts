import type { CustomerCard } from '@lummi/contracts';
import {
  and,
  customers,
  eq,
  inArray,
  notInArray,
  orderEvents,
  orders,
  referrals,
  refunds,
  sql,
  type DbOrTx,
} from '@lummi/db';

/**
 * The owner's part of a customer's card (TZ Etap 2 §2.12 В, ADR 0062): what the customer bought and
 * what the shop earned on them. It counts the same orders as the Home «Деньги» (ADR 0057): Mini App
 * orders whose payment was confirmed and that are not cancelled or returned now; a purchase is the
 * items less the order's one discount (points included) less the refunds sent for it, never
 * delivery; the profit is the frozen cost snapshot's (#77), and an order without one is counted
 * apart, not guessed. Integer so'm, exact in code.
 */
const DAY_MS = 86_400_000;

export interface PaidOrderFigures {
  /** The first confirmed payment. */
  paidAt: Date;
  items: number;
  discountAmount: number;
  refunded: number;
  /** The snapshot's profit, or null for an order without one. */
  profit: number | null;
}

export type CustomerFinance = NonNullable<CustomerCard['finance']>;

/** `windowDays` back from `now`, by the day of payment (the same rolling window the tier uses). */
export function customerFinance(
  rows: readonly PaidOrderFigures[],
  now: Date,
  windowDays: number,
): CustomerFinance {
  const since = now.getTime() - windowDays * DAY_MS;
  let allTime = 0;
  let lastWindow = 0;
  let profit = 0;
  let costed = 0;
  for (const o of rows) {
    const bought = o.items - o.discountAmount - o.refunded;
    allTime += bought;
    if (o.paidAt.getTime() > since && o.paidAt.getTime() <= now.getTime()) lastWindow += bought;
    if (o.profit === null) continue;
    profit += o.profit;
    costed += 1;
  }
  return {
    purchases: { allTime, lastWindow, windowDays, orders: rows.length },
    profit: { total: profit, costedOrders: costed, uncostedOrders: rows.length - costed },
  };
}

/** The customer's paid, standing orders (the input of `customerFinance`), oldest first. */
export async function paidOrdersOf(db: DbOrTx, customerId: number): Promise<PaidOrderFigures[]> {
  const paidAt =
    sql<Date | null>`(select min(ev.created_at) from ${orderEvents} ev where ev.order_id = "orders"."id" and ev.action = 'confirm_payment')`.mapWith(
      orderEvents.createdAt,
    );
  const rows = await db
    .select({
      id: orders.id,
      paidAt,
      items: orders.itemsSubtotal,
      discountAmount: orders.discountAmount,
      snapshot: orders.costs,
    })
    .from(orders)
    .where(
      and(
        eq(orders.customerId, customerId),
        notInArray(orders.status, ['cancelled', 'returned']),
        sql`${paidAt} is not null`,
      ),
    )
    .orderBy(orders.id);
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
  return rows.map((r) => ({
    // the filter above keeps only orders with a payment event
    paidAt: r.paidAt!,
    items: r.items,
    discountAmount: r.discountAmount,
    refunded: refunded.get(r.id) ?? 0,
    profit: r.snapshot?.profit?.profit ?? null,
  }));
}

/** Who invited the customer and how many friends they brought, for every staff member. */
export async function referralOf(
  db: DbOrTx,
  customerId: number,
): Promise<CustomerCard['referral']> {
  const [by] = await db
    .select({
      id: customers.id,
      first: customers.firstName,
      last: customers.lastName,
      username: customers.username,
    })
    .from(referrals)
    .innerJoin(customers, eq(customers.id, referrals.inviterId))
    .where(eq(referrals.inviteeId, customerId));
  const [count] = await db
    .select({
      invited: sql<number>`count(*)::int`,
      withOrder: sql<number>`count(*) filter (where exists (
        select 1 from orders o where o.customer_id = ${referrals.inviteeId} and o.status <> 'cancelled'
      ))::int`,
    })
    .from(referrals)
    .where(eq(referrals.inviterId, customerId));
  const name = by
    ? [by.first, by.last].filter(Boolean).join(' ') || (by.username ? `@${by.username}` : '')
    : '';
  return {
    invitedBy: by ? { id: by.id, name } : null,
    invited: count?.invited ?? 0,
    invitedWithOrder: count?.withOrder ?? 0,
  };
}
