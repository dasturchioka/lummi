import { customers, eq, type DbOrTx, type OrderRow } from '@lummi/db';
import { readSettings } from '../settings/settings.service';
import { grantLot, revokeGrant } from './ledger';

const DAY_MS = 86_400_000;

/**
 * Cashback on «Доставлен» (TZ 2.4, ADR 0049): the customer's tier share of the items after the
 * discount, without delivery, floored to a whole so'm. The points wait `accrualDelayDays` (time
 * for a return) and then live `lifetimeDays`. Nothing while the Club is off; one grant per order,
 * so a repeated delivery hook grants nothing twice. Returns the points granted.
 */
export async function grantCashback(tx: DbOrTx, order: OrderRow, now: Date): Promise<number> {
  const s = await readSettings(tx, [
    'loyalty.enabled',
    'loyalty.cashbackPercents',
    'loyalty.accrualDelayDays',
    'loyalty.lifetimeDays',
  ]);
  if (!s['loyalty.enabled']) return 0;
  const [customer] = await tx
    .select({ tier: customers.loyaltyTier })
    .from(customers)
    .where(eq(customers.id, order.customerId));
  const percents = s['loyalty.cashbackPercents'];
  const percent = percents[Math.min(customer?.tier ?? 0, percents.length - 1)] ?? 0;
  const base = order.itemsSubtotal - order.discountAmount;
  const amount = Math.floor((base * percent) / 100);
  if (amount <= 0) return 0;
  const availableAt = new Date(now.getTime() + s['loyalty.accrualDelayDays'] * DAY_MS);
  const lotId = await grantLot(tx, {
    customerId: order.customerId,
    kind: 'cashback',
    amount,
    availableAt,
    expiresAt: new Date(availableAt.getTime() + s['loyalty.lifetimeDays'] * DAY_MS),
    orderId: order.id,
    now,
  });
  return lotId === null ? 0 : amount;
}

/** A returned order takes its cashback away (before it arrives: gone; after: what is unspent). */
export function revokeCashback(tx: DbOrTx, orderId: number, now: Date): Promise<number> {
  return revokeGrant(tx, orderId, 'cashback', now);
}
