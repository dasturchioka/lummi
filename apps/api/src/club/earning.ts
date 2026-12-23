import {
  and,
  eq,
  gte,
  isNotNull,
  settings,
  orderEvents,
  orders,
  pointsEntries,
  pointsLots,
  customers,
  sql,
  type DbOrTx,
} from '@lummi/db';
import { readSettings } from '../settings/settings.service';
import { pointsEarned } from './club-math';

/**
 * The Club percent an order placed now earns (ADR 0050), frozen on the order: the percent of the
 * tier the customer holds, or of the first tier for a first order (TZ §2.4: «с первого заказа»).
 * Null while the Club is off, so an order placed before the launch earns nothing, ever.
 */
export async function clubPercentFor(tx: DbOrTx, customerId: number): Promise<number | null> {
  const s = await readSettings(tx, ['club.enabled', 'club.tiers']);
  if (!s['club.enabled']) return null;
  const [c] = await tx
    .select({ tier: customers.clubTier })
    .from(customers)
    .where(eq(customers.id, customerId));
  const held = s['club.tiers'].find((t) => t.key === c?.tier) ?? s['club.tiers'][0]!;
  return held.percent;
}

/** One tick's cap; the next tick takes the rest. */
const BATCH = 200;

/**
 * Opens the purchase lot of each order delivered since the Club launched (ADR 0050; TZ §2.4): the
 * points are the frozen percent of the goods after discounts (never delivery), arrive
 * `club.pointsDelayDays` after «Доставлен» and live `club.pointsTtlDays` from then. The lot is
 * opened at delivery, so the customer sees them as «скоро придут» at once. An order earns once (a
 * unique index on its purchase lot), so a repeated or concurrent tick writes nothing twice.
 * Returns how many lots it opened.
 */
export async function openPurchaseLots(tx: DbOrTx): Promise<number> {
  const s = await readSettings(tx, ['club.enabled', 'club.pointsDelayDays', 'club.pointsTtlDays']);
  if (!s['club.enabled']) return 0;
  const [launch] = await tx
    .select({ at: settings.updatedAt })
    .from(settings)
    .where(eq(settings.key, 'club.enabled'));
  if (!launch) return 0;

  // the latest delivery of each delivered order, after the launch moment
  const due = await tx
    .select({
      id: orders.id,
      customerId: orders.customerId,
      percent: orders.clubPercent,
      goods: sql<number>`${orders.itemsSubtotal} - ${orders.discountAmount}`,
      deliveredAt: orderEvents.createdAt,
    })
    .from(orders)
    .innerJoin(
      orderEvents,
      and(
        eq(orderEvents.orderId, orders.id),
        eq(orderEvents.toStatus, 'delivered'),
        sql`${orderEvents.id} = (select max(e.id) from order_events e where e.order_id = ${orders.id} and e.to_status = 'delivered')`,
      ),
    )
    .where(
      and(
        eq(orders.status, 'delivered'),
        isNotNull(orders.clubPercent),
        gte(orderEvents.createdAt, launch.at),
        // an order earning under 1 so'm is never selected, or enough of them would fill the batch for good
        sql`(${orders.itemsSubtotal} - ${orders.discountAmount}) * ${orders.clubPercent} / 100 >= 1`,
        sql`not exists (select 1 from points_lots l where l.order_id = ${orders.id} and l.kind = 'purchase')`,
      ),
    )
    .limit(BATCH);

  let opened = 0;
  for (const o of due) {
    // a return may commit between the read above and the insert below: take the order's row, and
    // let a returned order earn nothing (its clawback would find no lot to take back)
    const [live] = await tx
      .select({ status: orders.status })
      .from(orders)
      .where(eq(orders.id, o.id))
      .for('update');
    if (live?.status !== 'delivered') continue;
    const amount = pointsEarned(o.goods, o.percent!);
    if (amount <= 0) continue;
    const availableAt = new Date(o.deliveredAt.getTime() + s['club.pointsDelayDays'] * 86_400_000);
    const expiresAt = new Date(availableAt.getTime() + s['club.pointsTtlDays'] * 86_400_000);
    const [lot] = await tx
      .insert(pointsLots)
      .values({
        customerId: o.customerId,
        kind: 'purchase',
        amount,
        remaining: amount,
        percent: o.percent,
        orderId: o.id,
        availableAt,
        expiresAt,
      })
      .onConflictDoNothing()
      .returning({ id: pointsLots.id });
    if (!lot) continue;
    await tx.insert(pointsEntries).values({
      customerId: o.customerId,
      kind: 'earn',
      delta: amount,
      lotId: lot.id,
      orderId: o.id,
      reason: 'purchase',
      actorType: 'system',
    });
    opened += 1;
  }
  return opened;
}
