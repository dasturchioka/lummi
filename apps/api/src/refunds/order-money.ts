import {
  formatLocalDate,
  tashkentDay,
  type AdminOrderDto,
  type OrderStatus,
} from '@lummi/contracts';
import {
  asc,
  credits,
  eq,
  loyaltyEntries,
  loyaltyLots,
  orders,
  refunds,
  sql,
  staff,
  type DbOrTx,
  type OrderRow,
} from '@lummi/db';

/**
 * A paid order that ended here owes its money back (ADR 0006): a cancel after payment, or the
 * whole order returned. Until the refunds cover it, staff are reminded to send it.
 */
const ENDED: readonly OrderStatus[] = ['cancelled', 'returned'];

/**
 * What an order's Refunds sent back, whole so'm, 0 with none: a subquery for a select over
 * `orders` (not aliased), one value per order row. The page's money and the list's «Возврат N сум»
 * both read it. The outer row is named in full: drizzle leaves a lone table's columns unqualified,
 * and a bare `id` in here would be the refund's own.
 */
export const refundedSum = () =>
  sql<number>`(select coalesce(sum(rf.amount), 0) from ${refunds} rf where rf.order_id = "orders"."id")`.mapWith(
    Number,
  );

/**
 * The cashback this order earned and the customer already spent, taken back with the order
 * (TZ 2.4): the lot was granted for the order, arrived, then was voided by the return, and its
 * spends are what no claw-back could reach. 0 for an order that earned nothing or whose points
 * were never spent. A subquery for a select over `orders` (not aliased), like `refundedSum`.
 */
export const heldBackSum = () =>
  sql<number>`(select coalesce(-sum(e.amount), 0) from ${loyaltyEntries} e join ${loyaltyLots} l on l.id = e.lot_id where l.order_id = "orders"."id" and l.kind = 'cashback' and l.accrued_at is not null and l.voided_at is not null and e.kind in ('spend', 'refund_spend'))`.mapWith(
    Number,
  );

/**
 * The order owes money back (`orderMoney`'s `owed` above 0): it ended cancelled or returned, a
 * Credit paid it, and its Refunds sent back less than that Credit in whole so'm. A condition for
 * a select over `orders` (not aliased): the orders list's `refund_owed` filter and the admin
 * Home's «Возврат денег» queue (#48) read it.
 */
export const refundOwed = () =>
  sql`("orders"."status" in (${sql.join(
    ENDED.map((s) => sql`${s}`),
    sql`, `,
  )}) and "orders"."credit_id" is not null and (select c.amount_tiyin / 100 from ${credits} c where c.id = "orders"."credit_id") > ${refundedSum()} + ${heldBackSum()})`;

/** Where an order's money stands against its Refunds (the page's `money`). */
export type OrderMoney = AdminOrderDto['money'];

/**
 * What paid the order and what its Refunds sent back. Paid is the Credit linked when the payment
 * was confirmed (money on the card is ground truth, ADR 0012), in whole so'm: a credit of another
 * amount that staff linked with a reason is what came in, and what may go back. Null while unpaid.
 */
export async function orderMoney(db: DbOrTx, order: OrderRow): Promise<OrderMoney> {
  const [{ refunded, heldBack } = { refunded: 0, heldBack: 0 }] = await db
    .select({ refunded: refundedSum(), heldBack: heldBackSum() })
    .from(orders)
    .where(eq(orders.id, order.id));
  if (order.creditId === null)
    return { paid: null, paidOn: null, refunded, heldBack: 0, refundable: 0, owed: 0 };
  const [credit] = await db
    .select({ amountTiyin: credits.amountTiyin, occurredAt: credits.occurredAt })
    .from(credits)
    .where(eq(credits.id, order.creditId));
  if (!credit) throw new Error(`order ${order.number}: its credit is gone`);
  const paid = Math.floor(credit.amountTiyin / 100);
  // held back only while the order has ended: before that, nothing was taken from the points
  const held = ENDED.includes(order.status) ? Math.min(heldBack, Math.max(0, paid - refunded)) : 0;
  const refundable = Math.max(0, paid - refunded - held);
  return {
    paid,
    paidOn: formatLocalDate(tashkentDay(credit.occurredAt)),
    refunded,
    heldBack: held,
    refundable,
    owed: ENDED.includes(order.status) ? refundable : 0,
  };
}

/** The order's Refunds, oldest first, with the name of who recorded each (null once removed). */
export async function refundsOf(db: DbOrTx, orderId: number): Promise<AdminOrderDto['refunds']> {
  const rows = await db
    .select({ r: refunds, name: staff.name })
    .from(refunds)
    .leftJoin(staff, eq(staff.id, refunds.staffId))
    .where(eq(refunds.orderId, orderId))
    .orderBy(asc(refunds.id));
  return rows.map(({ r, name }) => ({
    id: r.id,
    amount: r.amount,
    date: r.refundedOn,
    reason: r.reason,
    by: { id: r.staffId, name },
    at: r.createdAt.toISOString(),
  }));
}
